import { beforeEach, describe, expect, it } from 'vitest';
import request from 'supertest';
import type { Express } from 'express';
import { Db } from '../server/db.ts';
import { createApp } from '../server/app.ts';
import { SimulatedMentor } from '../server/mentor/simulated.ts';
import type { MentorProvider } from '../server/mentor/provider.ts';
import type { SuggestionCard } from '../shared/domain.ts';

process.env.PLANNER_TODAY = '2026-10-13';
let app: Express, db: Db;
const make = (provider: MentorProvider = new SimulatedMentor()) => { db = new Db(':memory:'); app = createApp(db, provider); };
beforeEach(() => make());

const post = (url: string, body: object = {}) => request(app).post(url).send(body);
const pending = async (): Promise<SuggestionCard[]> => (await request(app).get('/api/mentor/pending')).body.cards;
async function dayWithTasks() {
  await request(app).put('/api/days/2026-10-13/outcome').send({ outcome: 'Agreed feedback list' });
  const vendor = (await post('/api/actions', { description: 'Reply to the vendor about API limits', planFor: 'day', priority: 'B' })).body.id;
  const news = (await post('/api/actions', { description: 'Clear the newsletter backlog', planFor: 'day', priority: 'C' })).body.id;
  return { vendor, news };
}

describe('US-014 Time Matrix suggestions', () => {
  it('suggests a quadrant with a reason; the AI never writes the user placement', async () => {
    const { vendor } = await dayWithTasks();
    const cards = (await pending()).filter(c => c.kind === 'quadrant');
    const card = cards.find(c => c.itemId === vendor)!;
    expect(card).toMatchObject({ suggestedQuadrant: 'III', principle: 'Habit 3 · Time Matrix' });
    expect(card.why).toMatch(/Not placed yet/);
    expect((await request(app).get(`/api/actions/${vendor}`)).body.quadrant).toBeNull();
    expect((await request(app).get('/api/audit?type=AI%20suggestion')).body.rows.some((r: { by: string; feature: string }) => r.by === 'AI mentor' && r.feature === 'F11')).toBe(true);
  });
  it('Accept, Change and Dismiss each record the response and clear the card', async () => {
    const { vendor, news } = await dayWithTasks();
    await pending();
    await post(`/api/suggestions/quadrant/Action/${vendor}`, { response: 'Accepted' });
    expect((await request(app).get(`/api/actions/${vendor}`)).body.quadrant).toBe('III');
    expect((await post(`/api/suggestions/quadrant/Action/${news}`, { response: 'Changed' })).body.errors.quadrant).toBeDefined();
    await post(`/api/suggestions/quadrant/Action/${news}`, { response: 'Changed', quadrant: 'II' });
    expect((await request(app).get(`/api/actions/${news}`)).body.quadrant).toBe('II');
    expect((await pending()).filter(c => c.kind === 'quadrant')).toHaveLength(0);
    const rows = (await request(app).get('/api/audit?type=AI%20suggestion')).body.rows.map((r: { what: string; by: string }) => `${r.by}: ${r.what}`);
    expect(rows).toEqual(expect.arrayContaining([expect.stringMatching(/^Bernard: .*— Accepted$/), expect.stringMatching(/^Bernard: .*— changed to II$/)]));
  });
  it('no card when the suggestion equals the user placement', async () => {
    await request(app).put('/api/days/2026-10-13/outcome').send({ outcome: 'x' });
    await post('/api/actions', { description: 'Reply to the vendor', planFor: 'day', priority: 'B', quadrant: 'III' });
    expect((await pending()).filter(c => c.kind === 'quadrant')).toHaveLength(0);
  });
});

describe('US-012 plan feasibility', () => {
  it('suggests items to delegate or decline once per week; responses record disposition and audit', async () => {
    await dayWithTasks();
    await request(app).put('/api/weeks/2026-10-12/focus').send({ focus: 'Specs approved' });
    const cards = (await pending()).filter(c => c.kind === 'feasibility');
    expect(cards.map(c => c.what).sort()).toEqual(['Decline: Clear the newsletter backlog', 'Delegate: Reply to the vendor about API limits']);
    await pending(); // second load does not duplicate
    expect(Number(db.get<{ n: number }>('SELECT COUNT(*) AS n FROM plan_adjustment_item')!.n)).toBe(2);
    const [del, dec] = [cards.find(c => c.disposition === 'Delegate')!, cards.find(c => c.disposition === 'Decline')!];
    expect((await post(`/api/suggestions/feasibility/${del.id}`, { response: 'Accepted' })).body).toMatchObject({ disposition: 'Delegate' });
    await post(`/api/suggestions/feasibility/${dec.id}`, { response: 'Ignored' });
    const week = (await request(app).get('/api/weeks/2026-10-12')).body;
    expect(week.planItems.map((i: { response: string; disposition: string | null }) => [i.response, i.disposition])).toEqual([['Accepted', 'Delegate'], ['Ignored', null]]);
    expect((await pending()).filter(c => c.kind === 'feasibility')).toHaveLength(0);
    // the task itself is unchanged until the user acts on the decision (US-012-AC06)
    expect((await request(app).get(`/api/actions/${del.itemId}`)).body.status).toBe('Not started');
  });
  it('a delegation created from a Delegate decision is linked to the item; user choices are "Your choice"', async () => {
    const { vendor, news } = await dayWithTasks();
    await request(app).put('/api/weeks/2026-10-12/focus').send({ focus: 'x' });
    const del = (await pending()).find(c => c.kind === 'feasibility' && c.disposition === 'Delegate')!;
    await post(`/api/suggestions/feasibility/${del.id}`, { response: 'Accepted' });
    await post('/api/delegations', { newOwnerName: 'Daniel Lim', result: 'Vendor answered', actionId: vendor, planAdjustmentItemId: del.id });
    await post('/api/plan-items', { weekStart: '2026-10-12', item: `Action:${news}`, disposition: 'Defer' });
    const items = (await request(app).get('/api/weeks/2026-10-12')).body.planItems;
    expect(items.find((i: { id: string }) => i.id === del.id).delegationId).toBeTruthy();
    expect(items.find((i: { suggestedByAI: boolean }) => !i.suggestedByAI)).toMatchObject({ label: 'Clear the newsletter backlog', disposition: 'Defer' });
  });
});

describe('US-022 / US-023 conflict adjustments', () => {
  async function overlap() {
    const rock = (await post('/api/calendar', { title: 'UI mockup review', category: 'Big Rock', date: '2026-10-13', start: '09:00', end: '10:30' })).body.id;
    const lunch = (await post('/api/calendar', { title: 'Vendor call', category: 'Personal commitment', date: '2026-10-13', start: '10:00', end: '10:30' })).body.id;
    return { rock, lunch };
  }
  it('suggests moving the entry that is not the Big Rock to the nearest free slot, without changing anything', async () => {
    const { lunch } = await overlap();
    const card = (await pending()).find(c => c.kind === 'adjustment')!;
    expect(card).toMatchObject({ what: 'Move “Vendor call” to 10:30–11:00', entryId: lunch, principle: 'Put First Things First' });
    expect(card.tradeOff).toMatch(/Keeps the full 30 minutes/);
    expect((await request(app).get(`/api/calendar/${lunch}`)).body.start).toBe('10:00');
    expect((await request(app).get('/api/audit?type=AI%20suggestion')).body.rows[0]).toMatchObject({ feature: 'F18', by: 'AI mentor' });
  });
  it('Accept applies the times and resolves the conflict', async () => {
    const { lunch } = await overlap();
    const card = (await pending()).find(c => c.kind === 'adjustment')!;
    await post(`/api/suggestions/adjustment/${card.id}`, { decision: 'Accepted' });
    expect((await request(app).get(`/api/calendar/${lunch}`)).body).toMatchObject({ start: '10:30', end: '11:00' });
    expect((await request(app).get('/api/calendar/conflicts')).body.open).toBe(0);
    expect((await post(`/api/suggestions/adjustment/${card.id}`, { decision: 'Rejected' })).status).toBe(400); // already decided
  });
  it('Change applies the revised times; Dismiss leaves the plan unchanged', async () => {
    const { lunch } = await overlap();
    const card = (await pending()).find(c => c.kind === 'adjustment')!;
    expect((await post(`/api/suggestions/adjustment/${card.id}/revise`, { start: '11:00', end: '10:00' })).body.errors.end).toBe('End time must be after the start time.');
    await post(`/api/suggestions/adjustment/${card.id}/revise`, { start: '14:00', end: '14:30', reason: 'After lunch suits the vendor' });
    expect((await request(app).get(`/api/calendar/${lunch}`)).body.start).toBe('14:00');
    expect(db.get<{ user_decision: string; revised_adjustment: string }>('SELECT user_decision, revised_adjustment FROM adjustment_recommendation')).toMatchObject({ user_decision: 'Revised', revised_adjustment: expect.stringContaining('After lunch') });
    await request(app).put(`/api/calendar/${lunch}`).send({ how: 'moved', date: '2026-10-13', start: '10:00', end: '10:30' });
    const again = (await pending()).find(c => c.kind === 'adjustment')!;
    await post(`/api/suggestions/adjustment/${again.id}`, { decision: 'Rejected' });
    expect((await request(app).get(`/api/calendar/${lunch}`)).body.start).toBe('10:00');
    expect((await request(app).get('/api/calendar/conflicts')).body.open).toBe(1);
  });
  it('moving the entry yourself closes the suggestion as not used', async () => {
    const { lunch } = await overlap();
    await pending();
    await request(app).put(`/api/calendar/${lunch}`).send({ how: 'moved', date: '2026-10-13', start: '16:00', end: '16:30' });
    expect((await pending()).filter(c => c.kind === 'adjustment')).toHaveLength(0);
    expect((await request(app).get('/api/audit?q=suggestion%20not%20used')).body.total).toBe(1);
  });
});

describe('mentor failure', () => {
  it('pending still answers with existing cards and an error message', async () => {
    const broken = new SimulatedMentor();
    broken.quadrants = async () => { throw new Error('down'); };
    make(broken);
    await dayWithTasks();
    const res = (await request(app).get('/api/mentor/pending')).body;
    expect(res.error).toMatch(/didn’t respond/);
    expect(res.cards).toEqual([]);
  });
});
