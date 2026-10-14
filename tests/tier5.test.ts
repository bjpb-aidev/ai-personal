import { beforeEach, describe, expect, it } from 'vitest';
import request from 'supertest';
import type { Express } from 'express';
import { Db } from '../server/db.ts';
import { createApp } from '../server/app.ts';
import { SimulatedMentor } from '../server/mentor/simulated.ts';
import { runRetention } from '../server/retention.ts';

process.env.PLANNER_TODAY = '2026-10-13';
let app: Express, db: Db;
beforeEach(() => { db = new Db(':memory:'); app = createApp(db, new SimulatedMentor()); });
const post = (url: string, body: object = {}) => request(app).post(url).send(body);
const put = (url: string, body: object = {}) => request(app).put(url).send(body);

async function day() {
  await put('/api/days/2026-10-13/outcome', { outcome: 'Agreed feedback list' });
  const a = (await post('/api/actions', { description: 'Prepare agenda', planFor: 'day', priority: 'A' })).body.id;
  const b = (await post('/api/actions', { description: 'Update risk register', planFor: 'day', priority: 'B' })).body.id;
  const c = (await post('/api/actions', { description: 'Clear newsletters', planFor: 'day', priority: 'C' })).body.id;
  await post(`/api/actions/${a}/status`, { status: 'Completed' });
  return { a, b, c };
}

describe('US-033 daily review', () => {
  it('lists open tasks, applies chosen statuses, saves one review per day, and carries the lesson to tomorrow', async () => {
    const { b, c } = await day();
    let r = (await request(app).get('/api/days/2026-10-13/review')).body;
    expect(r).toMatchObject({ completed: 1, total: 3, review: null });
    expect(r.open.map((t: { id: string }) => t.id)).toEqual([b, c]);
    expect((await put('/api/days/2026-10-13/review', {})).body.errors.comparison).toBeDefined();
    await put('/api/days/2026-10-13/review', { comparison: 'Review held', lesson: 'Book admin into a slot', statuses: { [b]: 'Rescheduled', [c]: 'Removed' } });
    expect((await request(app).get(`/api/actions/${b}`)).body).toMatchObject({ status: 'Rescheduled', rescheduledDate: '2026-10-14', rescheduleCount: 1 });
    expect((await request(app).get(`/api/actions/${c}`)).body.status).toBe('Removed');
    await put('/api/days/2026-10-13/review', { comparison: 'Edited', lesson: 'Book admin into a slot' });
    expect(Number(db.get<{ n: number }>('SELECT COUNT(*) AS n FROM daily_review')!.n)).toBe(1);
    r = (await request(app).get('/api/days/2026-10-13/review')).body;
    expect(r.review).toMatchObject({ comparison: 'Edited', lesson: 'Book admin into a slot' });
    expect((await request(app).get('/api/days/2026-10-14')).body.yesterdayLesson).toBe('Book admin into a slot');
    expect((await request(app).get('/api/days/2026-10-13')).body.reviewed).toBe(true);
  });
});

describe('US-034 weekly review and US-036 monthly reflection', () => {
  it('weekly review shows context, saves once and feeds the next week', async () => {
    const role = (await post('/api/roles', { name: 'Lead' })).body.id;
    await post('/api/big-rocks', { weekStart: '2026-10-12', roleId: role, title: 'Specs', result: 'Signed off' });
    await post('/api/deposits', { newPersonName: 'Mei', description: 'Dinner', date: '2026-10-17' });
    const ctx = (await request(app).get('/api/weeks/2026-10-12/review')).body;
    expect(ctx).toMatchObject({ deposits: { kept: 0, total: 1 }, renewal: { done: 0, total: 0 }, review: null });
    expect(ctx.bigRocks[0]).toMatchObject({ title: 'Specs', status: 'Planned' });
    expect((await put('/api/weeks/2026-10-12/review', {})).body.errors.advanced).toBeDefined();
    await put('/api/weeks/2026-10-12/review', { advanced: 'Mostly', changes: 'Protect Friday mornings' });
    await put('/api/weeks/2026-10-12/review', { advanced: 'Mostly, yes', changes: 'Protect Friday mornings' });
    expect(Number(db.get<{ n: number }>('SELECT COUNT(*) AS n FROM weekly_review')!.n)).toBe(1);
    expect((await request(app).get('/api/weeks/2026-10-19')).body.lastWeekChanges).toBe('Protect Friday mornings');
  });
  it('monthly reflection requires adjustments and shows them on next month', async () => {
    expect((await put('/api/months/2026-10/reflection', {})).body.errors.adjustments).toBe('Record the adjustments for November.');
    await put('/api/months/2026-10/reflection', { reflection: 'Good month', adjustments: 'Fewer meetings on Mondays' });
    expect((await request(app).get('/api/months/2026-10/reflection')).body.reflection).toMatchObject({ adjustments: 'Fewer meetings on Mondays' });
    expect((await request(app).get('/api/months/2026-11')).body.previousAdjustments).toBe('Fewer meetings on Mondays');
  });
});

describe('US-035 goal review', () => {
  it('records the review and updates the status for Pause, Close and Continue', async () => {
    const role = (await post('/api/roles', { name: 'Lead' })).body.id;
    const g = (await post('/api/goals', { roleId: role, outcome: 'Launch pilot' })).body.id;
    expect(Object.keys((await post(`/api/goals/${g}/reviews`, {})).body.errors)).toEqual(['assessment', 'decision']);
    await post(`/api/goals/${g}/reviews`, { assessment: 'On hold for budget', decision: 'Pause' });
    expect((await request(app).get(`/api/goals/${g}`)).body.goal.status).toBe('Paused');
    await post(`/api/goals/${g}/reviews`, { assessment: 'Back on', decision: 'Continue' });
    const detail = (await request(app).get(`/api/goals/${g}`)).body;
    expect(detail.goal.status).toBe('Active');
    expect(detail.reviews.map((r: { decision: string }) => r.decision).sort()).toEqual(['Continue', 'Pause']);
  });
});

describe('US-037 indicators', () => {
  it('calculates completed and scheduled ratios and lists items rescheduled 3 or more times', async () => {
    expect((await request(app).get('/api/indicators')).body.hasData).toBe(false);
    const role = (await post('/api/roles', { name: 'Lead' })).body.id;
    const b1 = (await post('/api/big-rocks', { weekStart: '2026-10-12', roleId: role, title: 'A', result: 'x' })).body.id;
    await post('/api/big-rocks', { weekStart: '2026-10-12', roleId: role, title: 'B', result: 'y' });
    await request(app).patch(`/api/big-rocks/${b1}`).send({ status: 'Completed' });
    await post('/api/calendar', { title: 'A', category: 'Big Rock', date: '2026-10-14', start: '09:00', end: '10:00', bigRockId: b1 });
    const { b } = await day();
    for (const d of ['2026-10-14', '2026-10-15', '2026-10-16']) await post(`/api/actions/${b}/status`, { status: 'Rescheduled', date: d });
    const ind = (await request(app).get('/api/indicators')).body;
    expect(ind.week).toMatchObject({ total: 2, completed: 1, scheduled: 1 });
    expect(ind.deferred).toEqual([expect.objectContaining({ description: 'Update risk register', count: 3, nextDate: '2026-10-16' })]);
  });
});

describe('US-003 retention', () => {
  const at = (iso: string) => () => new Date(iso);
  it('deletes records created more than 7 years ago, keeps newer ones, and is safe to re-run', async () => {
    db.now = at('2019-10-14T10:00:00Z'); await post('/api/values', { name: 'Old' });
    db.now = at('2019-10-16T10:00:00Z'); await post('/api/values', { name: 'Newer' });
    db.now = at('2026-10-15T08:00:00Z');
    const first = runRetention(db);
    expect(first.counts.value).toBe(1);
    expect((await request(app).get('/api/values')).body.map((v: { name: string }) => v.name)).toEqual(['Newer']);
    expect(runRetention(db).counts).toEqual({});
    const runs = db.all<{ deleted_counts: string }>('SELECT deleted_counts FROM retention_run');
    expect(runs).toHaveLength(2);
    expect(runs[0].deleted_counts).not.toContain('Old'); // summaries hold counts only
  });
  it('keeps an old parent while a younger child still references it (D-035 default), then deletes it after', async () => {
    db.now = at('2019-01-01T00:00:00Z');
    await request(app).get('/api/me'); // creates the planner user, dated 2019
    const role = (await post('/api/roles', { name: 'Old role' })).body.id;
    db.now = at('2025-01-01T00:00:00Z');
    await post('/api/goals', { roleId: role, outcome: 'Young goal' });
    db.now = at('2026-10-15T00:00:00Z');
    runRetention(db);
    expect((await request(app).get('/api/roles')).body).toHaveLength(1);
    db.now = at('2032-06-01T00:00:00Z');
    runRetention(db);
    expect((await request(app).get('/api/roles')).body).toHaveLength(0);
    expect(Number(db.get<{ n: number }>('SELECT COUNT(*) AS n FROM planner_user')!.n)).toBe(1);
  });
});

describe('US-038 / US-039 evidence', () => {
  it('is calculated from current records', async () => {
    await post('/api/concerns', { concern: 'Budget', inInfluence: 'no' });
    await post('/api/concerns', { concern: 'Vendor', inInfluence: 'yes', action: 'Ask' });
    const e = (await request(app).get('/api/evidence')).body;
    expect(e.concerns.mine).toHaveLength(1);
    expect(e.concerns.notMine).toHaveLength(1);
    expect(e.bigRocks).toEqual({ total: 0, completed: 0, scheduled: 0 });
  });
});
