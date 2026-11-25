// Month view (owner request, 27 Oct 2026): focus, priorities with progress from linked work, time booked, richer grid.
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
const summary = async () => (await request(app).get('/api/months/2026-10/summary')).body;

describe('Month view', () => {
  it('saves and clears the monthly focus', async () => {
    expect((await summary()).focus).toBeNull();
    await request(app).put('/api/months/2026-10/focus').send({ focus: '  Pilot first, family evenings protected  ' });
    expect((await summary()).focus).toBe('Pilot first, family evenings protected');
    expect((await request(app).put('/api/months/2026-10/focus').send({ focus: 'x'.repeat(501) })).body.errors.focus).toContain('500');
    await request(app).put('/api/months/2026-10/focus').send({ focus: '' });
    expect((await summary()).focus).toBeNull();
  });

  it('measures each goal’s progress from tasks and Big Rocks linked to it this month', async () => {
    const role = (await post('/api/roles', { name: 'PM' })).body.id;
    const goal = (await post('/api/goals', { outcome: 'Ship the pilot', roleId: role })).body.id;
    const idle = (await post('/api/goals', { outcome: 'Learn Rust', roleId: role })).body.id;
    const rock = (await post('/api/big-rocks', { title: 'Pilot review', result: 'Signed off', roleId: role, goalId: goal, weekStart: '2026-10-12' })).body.id;
    await request(app).put('/api/days/2026-10-13/outcome').send({ outcome: 'x' });
    const t1 = (await post('/api/actions', { description: 'Direct', planFor: 'day', date: '2026-10-13', priority: 'A', links: [`goal:${goal}`] })).body.id;
    await post('/api/actions', { description: 'Through rock', planFor: 'day', date: '2026-10-13', priority: 'A', links: [`bigrock:${rock}`] });
    const gone = (await post('/api/actions', { description: 'Dropped', planFor: 'day', date: '2026-10-13', priority: 'B', links: [`goal:${goal}`] })).body.id;
    await post(`/api/actions/${t1}/status`, { status: 'Completed' });
    await post(`/api/actions/${gone}/status`, { status: 'Removed' });
    const s = await summary();
    expect(s.priorities[0]).toMatchObject({ id: goal, done: 1, total: 3, percent: 33 }); // 2 tasks + 1 Big Rock; removed task ignored
    expect(s.priorities.find((p: { id: string }) => p.id === idle)).toMatchObject({ total: 0, percent: null });
  });

  it('adds up hours booked by category and role, with external hours apart', async () => {
    const role = (await post('/api/roles', { name: 'PM' })).body.id;
    const rock = (await post('/api/big-rocks', { title: 'Pilot review', result: 'Signed off', roleId: role, weekStart: '2026-10-12' })).body.id;
    await post('/api/calendar', { title: 'Review', date: '2026-10-14', start: '09:00', end: '10:30', category: 'Big Rock', bigRockId: rock });
    await post('/api/calendar', { title: 'Gym', date: '2026-10-15', start: '18:00', end: '19:00', category: 'Renewal activity' });
    const t = (await summary()).time;
    expect(t).toMatchObject({ ownHours: 2.5, externalHours: 0 });
    expect(t.byCategory).toEqual([{ category: 'Big Rock', cat: 'bigrock', hours: 1.5 }, { category: 'Renewal activity', cat: 'renewal', hours: 1 }]);
    expect(t.byRole).toEqual([{ role: 'PM', hours: 1.5 }, { role: 'No role', hours: 1 }]);
  });

  it('gives each grid item a category and each planned day its task count', async () => {
    await request(app).put('/api/days/2026-10-13/outcome').send({ outcome: 'x' });
    const a = (await post('/api/actions', { description: 'A', planFor: 'day', date: '2026-10-13', priority: 'A' })).body.id;
    await post('/api/actions', { description: 'B', planFor: 'day', date: '2026-10-13', priority: 'B' });
    await post(`/api/actions/${a}/status`, { status: 'Completed' });
    await post('/api/calendar', { title: 'Focus', date: '2026-10-13', start: '09:00', end: '10:00', category: 'Focused work' });
    const d = (await request(app).get('/api/months/2026-10/calendar')).body.days['2026-10-13'];
    expect(d.tasks).toEqual({ done: 1, total: 2 });
    expect(d.items).toEqual([expect.objectContaining({ cat: 'focus', title: 'Focus', time: '09:00', end: '10:00', src: 'compass' })]);
  });
});
