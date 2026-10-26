// Carry-forward of unfinished tasks (owner request, 26 Oct 2026).
import { beforeEach, describe, expect, it } from 'vitest';
import request from 'supertest';
import type { Express } from 'express';
import { Db } from '../server/db.ts';
import { createApp } from '../server/app.ts';
import { SimulatedMentor } from '../server/mentor/simulated.ts';

process.env.PLANNER_TODAY = '2026-10-13';
let app: Express, db: Db;
beforeEach(() => { db = new Db(':memory:'); app = createApp(db, new SimulatedMentor()); });
const post = (url: string, body: object = {}) => request(app).post(url).send(body);
const dayPlan = (date: string) => request(app).put(`/api/days/${date}/outcome`).send({ outcome: 'Agreed feedback list' });
const task = async (date: string, body: object = {}) => (await post('/api/actions', { description: 'Draft summary', planFor: 'day', date, priority: 'A', ...body })).body.id as string;
const day = async (date: string) => (await request(app).get(`/api/days/${date}`)).body;
/** Plans a day and adds tasks while it is "today", then moves the plan back to an earlier date. */
async function earlierDay(date: string, tasks: object[]) {
  await dayPlan('2026-10-13');
  const ids = [];
  for (const t of tasks) ids.push(await task('2026-10-13', t));
  db.run("UPDATE daily_plan SET plan_date = ? WHERE plan_date = '2026-10-13'", date);
  return ids;
}

describe('Carry-forward of unfinished tasks', () => {
  it('offers open tasks from earlier days on today, but not finished, delegated or removed ones', async () => {
    const [open, wip, done, gone] = await earlierDay('2026-10-09', [{ description: 'Open' }, { description: 'Under way' }, { description: 'Done' }, { description: 'Gone' }]);
    await post(`/api/actions/${wip}/status`, { status: 'In progress' });
    await post(`/api/actions/${done}/status`, { status: 'Completed' });
    await post(`/api/actions/${gone}/status`, { status: 'Removed' });
    const d = await day('2026-10-13');
    expect(d.carried.map((t: { id: string }) => t.id).sort()).toEqual([open, wip].sort());
    expect(d.carried.find((t: { id: string }) => t.id === open)).toMatchObject({ priority: 'A', dailyPlanDate: '2026-10-09', carryCount: 0 });
  });

  it('adds a carried task to today with its priority and status, and the earlier day shows it as carried forward', async () => {
    const [a, b] = await earlierDay('2026-10-12', [{ description: 'Draft summary', priority: 'A' }, { description: 'Review deck', priority: 'B' }]);
    await post(`/api/actions/${b}/status`, { status: 'In progress' });
    expect((await post(`/api/days/2026-10-13/pull/${a}`)).body.errors).toEqual({ planFor: 'Set the main outcome for this day first.' });
    await dayPlan('2026-10-13');
    expect((await post(`/api/days/2026-10-13/pull/${a}`)).body).toMatchObject({ dailyPlanDate: '2026-10-13', status: 'Not started', priority: 'A', carryCount: 1, firstPlannedDate: '2026-10-12' });
    expect((await post(`/api/days/2026-10-13/pull/${b}`)).body).toMatchObject({ status: 'In progress', priority: 'B' });
    const today = await day('2026-10-13');
    expect(today.carried).toHaveLength(0);
    expect(today.tasks.map((t: { id: string }) => t.id)).toEqual([a, b]);
    const earlier = await day('2026-10-12');
    expect(earlier.tasks).toHaveLength(0);
    expect(earlier.carriedOut).toEqual([expect.objectContaining({ id: a, toDate: '2026-10-13' }), expect.objectContaining({ id: b, toDate: '2026-10-13' })]);
    const review = (await request(app).get('/api/days/2026-10-12/review')).body;
    expect(review).toMatchObject({ total: 2, completed: 0 });
    const trail = db.all<{ description: string }>("SELECT description FROM audit_record WHERE description LIKE '%carried forward%'").map(r => r.description);
    expect(trail).toContain('“Draft summary” carried forward from Mon 12 Oct to Tue 13 Oct');
  });

  it('counts each carry and records the day it was first planned for', async () => {
    const at = (d: string) => { process.env.PLANNER_TODAY = d; };
    at('2026-10-10'); await dayPlan('2026-10-10'); const a = await task('2026-10-10');
    for (const d of ['2026-10-11', '2026-10-12', '2026-10-13']) { at(d); await dayPlan(d); await post(`/api/days/${d}/pull/${a}`); }
    at('2026-10-13');
    expect((await request(app).get(`/api/actions/${a}`)).body).toMatchObject({ carryCount: 3, firstPlannedDate: '2026-10-10', dailyPlanDate: '2026-10-13' });
    expect((await day('2026-10-11')).carriedOut).toEqual([expect.objectContaining({ id: a, toDate: '2026-10-12' })]);
    const trail = db.all<{ description: string }>("SELECT description FROM audit_record WHERE description LIKE '%carried forward%' ORDER BY rowid").map(x => x.description);
    expect(trail).toHaveLength(3);
    expect(trail[2]).toContain('(3rd time)');
  });

  it('keeps past days read-only and only carries unfinished tasks', async () => {
    const [a, b] = await earlierDay('2026-10-12', [{}, { description: 'Done' }]);
    expect((await post(`/api/days/2026-10-12/pull/${a}`)).body.errors).toEqual({ date: 'Past days are read-only.' });
    await post(`/api/actions/${b}/status`, { status: 'Completed' });
    await dayPlan('2026-10-13');
    expect((await post(`/api/days/2026-10-13/pull/${b}`)).body.errors).toEqual({ status: 'Only unfinished tasks can be carried forward.' });
    expect((await day('2026-10-12')).carried).toEqual([]);
  });

  it('previews today’s open tasks on a day planned ahead, without pulling in other future days', async () => {
    await dayPlan('2026-10-13'); const a = await task('2026-10-13');
    await dayPlan('2026-10-14'); const b = await task('2026-10-14', { description: 'Tomorrow task' });
    expect((await day('2026-10-15')).carried.map((t: { id: string }) => t.id)).toEqual([a]);
    expect((await day('2026-10-14')).carried.map((t: { id: string }) => t.id)).toEqual([a]);
    expect(b).toBeTruthy();
  });

  it('leaves unchosen open tasks open in the daily review so they carry forward', async () => {
    await dayPlan('2026-10-13'); const a = await task('2026-10-13');
    await request(app).put('/api/days/2026-10-13/review').send({ comparison: 'Partly done', statuses: { [a]: '' } });
    process.env.PLANNER_TODAY = '2026-10-14';
    expect((await day('2026-10-14')).carried.map((t: { id: string }) => t.id)).toEqual([a]);
    process.env.PLANNER_TODAY = '2026-10-13';
  });
});
