// Search everything, review nudges and the "Plan your week" steps (owner request, 25 Nov 2026).
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import request from 'supertest';
import type { Express } from 'express';
import { Db } from '../server/db.ts';
import { createApp } from '../server/app.ts';
import { SimulatedMentor } from '../server/mentor/simulated.ts';
import { snippet } from '../server/services/search.ts';

let app: Express, db: Db;
beforeEach(() => { process.env.PLANNER_TODAY = '2026-10-13'; delete process.env.PLANNER_NOW; db = new Db(':memory:'); app = createApp(db, new SimulatedMentor()); });
afterEach(() => { process.env.PLANNER_TODAY = '2026-10-13'; delete process.env.PLANNER_NOW; });
const post = (url: string, body: object = {}) => request(app).post(url).send(body);
const put = (url: string, body: object = {}) => request(app).put(url).send(body);
const find = async (q: string) => (await request(app).get(`/api/search?q=${encodeURIComponent(q)}`)).body;
const kinds = async () => ((await request(app).get('/api/nudges')).body as { kind: string; href: string }[]);

describe('Search everything', () => {
  it('finds a word across tasks, notes, Notebook pages, quotes, reviews, goals, values, Big Rocks, entries and people', async () => {
    await put('/api/days/2026-10-13/outcome', { outcome: 'Vendor decision' });
    await post('/api/actions', { description: 'Call the vendor about pricing', planFor: 'day', priority: 'A' });
    await post('/api/notes', { text: 'Chose vendor B', reason: 'Better support', date: '2026-10-13' });
    const tab = (await post('/api/notebook/tabs', { title: 'Ideas', color: '#1E4D45' })).body.id;
    const page = (await post(`/api/notebook/tabs/${tab}/pages`, { title: 'Meeting notes', kind: 'Typed', paper: 'Lined' })).body.id;
    await request(app).patch(`/api/notebook/pages/${page}`).send({ body: 'Long notes. The vendor shortlist is A, B and C.' });
    await post('/api/quotes', { date: '2026-10-13', text: 'Choose your vendor like a friend', author: 'Anon' });
    await put('/api/days/2026-10-13/review', { comparison: 'Done', lesson: 'Ask the vendor for references earlier' });
    const role = (await post('/api/roles', { name: 'Lead' })).body.id;
    const goal = (await post('/api/goals', { outcome: 'Pick a vendor by November', roleId: role })).body.id;
    await post('/api/values', { name: 'Fairness', meaning: 'Treat every vendor the same' });
    await post('/api/big-rocks', { weekStart: '2026-10-12', roleId: role, title: 'Vendor shortlist', result: 'Three names' });
    await post('/api/calendar', { title: 'Vendor demo', date: '2026-10-14', start: '10:00', end: '11:00', category: 'Focused work' });
    await post('/api/people', { name: 'Priya Vendor-Liaison' });

    const r = await find('VENDOR');
    expect(r.q).toBe('VENDOR');
    expect(r.groups.map((g: { type: string }) => g.type)).toEqual(['task', 'note', 'notebook', 'quote', 'daily-review', 'goal', 'value', 'bigrock', 'entry', 'person']);
    const by = (t: string) => r.groups.find((g: { type: string }) => g.type === t).hits[0];
    expect(by('task')).toMatchObject({ title: 'Call the vendor about pricing', href: '#today?date=2026-10-13' });
    expect(by('note')).toMatchObject({ title: 'Chose vendor B', href: '#today?date=2026-10-13' });
    expect(by('notebook')).toMatchObject({ title: 'Meeting notes', href: `#notebook?tab=${tab}&page=${page}` });
    expect(by('notebook').snippet).toContain('vendor shortlist');
    expect(by('quote')).toMatchObject({ snippet: '— Anon', href: '#today?date=2026-10-13' });
    expect(by('daily-review')).toMatchObject({ snippet: 'Ask the vendor for references earlier', href: '#review-day?date=2026-10-13' });
    expect(by('goal')).toMatchObject({ title: 'Pick a vendor by November', href: `#goal?id=${goal}` });
    expect(by('value')).toMatchObject({ title: 'Fairness', snippet: 'Treat every vendor the same', href: '#values' });
    expect(by('bigrock')).toMatchObject({ href: '#week?date=2026-10-12' });
    expect(by('entry')).toMatchObject({ title: 'Vendor demo', href: '#calendar?date=2026-10-12' });
    expect(by('person').href).toMatch(/^#person\?id=/);
  });

  it('treats % and _ as ordinary characters, needs 2 characters and finds nothing gracefully', async () => {
    await put('/api/days/2026-10-13/outcome', { outcome: 'x' });
    await post('/api/actions', { description: 'Cut costs 50% this quarter', planFor: 'day', priority: 'B' });
    await post('/api/actions', { description: 'Cut costs 505 ways', planFor: 'day', priority: 'B' });
    expect((await find('50%')).groups[0].hits.map((h: { title: string }) => h.title)).toEqual(['Cut costs 50% this quarter']);
    expect((await find('_')).total ?? 0).toBe(0);
    expect((await request(app).get('/api/search?q=a')).body.errors.q).toBe('Type at least 2 characters.');
    expect(await find('nothing like this')).toEqual({ q: 'nothing like this', total: 0, groups: [] });
  });

  it('shortens long text around the match', () => {
    const s = snippet(`${'start '.repeat(40)}the vendor said yes ${'end '.repeat(40)}`, 'vendor')!;
    expect(s.length).toBeLessThanOrEqual(142);
    expect(s).toContain('vendor said yes');
    expect(s.startsWith('…') && s.endsWith('…')).toBe(true);
  });
});

describe('Nudges', () => {
  it('asks for today’s review in the evening, and stops once it’s saved', async () => {
    await put('/api/days/2026-10-13/outcome', { outcome: 'x' });
    process.env.PLANNER_NOW = '09:00';
    expect((await kinds()).map(k => k.kind)).not.toContain('review-day');
    process.env.PLANNER_NOW = '18:30';
    expect((await kinds()).map(k => k.kind)).toContain('review-day');
    await put('/api/days/2026-10-13/review', { comparison: 'Done' });
    expect((await kinds()).map(k => k.kind)).not.toContain('review-day');
  });

  it('mentions a missed review for yesterday', async () => {
    process.env.PLANNER_TODAY = '2026-10-12';
    await put('/api/days/2026-10-12/outcome', { outcome: 'Monday outcome' });
    process.env.PLANNER_TODAY = '2026-10-13';
    expect((await kinds()).find(k => k.kind === 'missed-review')?.href).toBe('#review-day?date=2026-10-12');
    await put('/api/days/2026-10-12/review', { comparison: 'Late but done' });
    expect((await kinds()).map(k => k.kind)).not.toContain('missed-review');
  });

  it('asks to plan the week on its first two days and next week on the last day, until confirmed', async () => {
    expect((await kinds()).find(k => k.kind === 'plan-week')?.href).toBe('#plan-week?date=2026-10-12');       // Tuesday
    process.env.PLANNER_TODAY = '2026-10-14';                                                                    // Wednesday
    expect((await kinds()).map(k => k.kind)).not.toContain('plan-week');
    process.env.PLANNER_TODAY = '2026-10-18';                                                                    // Sunday
    expect((await kinds()).find(k => k.kind === 'plan-week')?.href).toBe('#plan-week?date=2026-10-19');
    await post('/api/weeks/2026-10-19/confirm');
    expect((await kinds()).map(k => k.kind)).not.toContain('plan-week');
  });

  it('asks for the monthly reflection at the end and start of a month', async () => {
    process.env.PLANNER_TODAY = '2026-10-30';
    expect((await kinds()).find(k => k.kind === 'reflect-month')?.href).toBe('#review-month?date=2026-10-01');
    process.env.PLANNER_TODAY = '2026-11-02';
    expect((await kinds()).find(k => k.kind === 'reflect-month')?.href).toBe('#review-month?date=2026-10-01');
    await put('/api/months/2026-10/reflection', { reflection: 'Good', adjustments: 'Fewer meetings' });
    expect((await kinds()).map(k => k.kind)).not.toContain('reflect-month');
    process.env.PLANNER_TODAY = '2026-10-15';
    expect((await kinds()).map(k => k.kind)).not.toContain('reflect-month');
  });
});

describe('Plan your week steps', () => {
  it('reports last week’s review, focus, Big Rocks scheduled and confirmation', async () => {
    const w = async () => (await request(app).get('/api/weeks/2026-10-19/planning')).body;
    expect(await w()).toEqual({ weekStart: '2026-10-19', lastWeek: '2026-10-12', lastWeekReviewed: false, focus: null, bigRocks: { total: 0, scheduled: 0 }, confirmed: false });
    await put('/api/weeks/2026-10-12/review', { advanced: 'Mostly' });
    await put('/api/weeks/2026-10-19/focus', { focus: 'Ship the pilot' });
    const role = (await post('/api/roles', { name: 'Lead' })).body.id;
    const rock = (await post('/api/big-rocks', { weekStart: '2026-10-19', roleId: role, title: 'Pilot review', result: 'Signed off' })).body.id;
    await post('/api/big-rocks', { weekStart: '2026-10-19', roleId: role, title: 'Budget', result: 'Agreed' });
    await post('/api/calendar', { title: 'Pilot review', date: '2026-10-20', start: '09:00', end: '10:00', category: 'Big Rock', bigRockId: rock });
    await post('/api/weeks/2026-10-19/confirm');
    expect(await w()).toMatchObject({ lastWeekReviewed: true, focus: 'Ship the pilot', bigRocks: { total: 2, scheduled: 1 }, confirmed: true });
  });
});
