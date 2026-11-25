import { beforeEach, describe, expect, it } from 'vitest';
import request from 'supertest';
import type { Express } from 'express';
import { Db } from '../server/db.ts';
import { createApp } from '../server/app.ts';
import { SimulatedMentor } from '../server/mentor/simulated.ts';

process.env.PLANNER_TODAY = '2026-10-13'; // Tuesday; week starts Monday 12 Oct
let app: Express;
let db: Db;

beforeEach(() => {
  db = new Db(':memory:');
  app = createApp(db, new SimulatedMentor());
});

const post = (url: string, body: object) => request(app).post(url).send(body);
async function role(name = 'Team leader') { return (await post('/api/roles', { name })).body.id as string; }
async function goal(roleId: string) { return (await post('/api/goals', { roleId, outcome: 'Team estimates within 20%' })).body.id as string; }
async function dayPlan(date = '2026-10-13') { await request(app).put(`/api/days/${date}/outcome`).send({ outcome: 'Agreed feedback list' }); }
async function task(body: object = {}) { return (await post('/api/actions', { description: 'Prepare agenda', planFor: 'day', date: '2026-10-13', priority: 'A', ...body })).body.id as string; }

describe('US-001 / session', () => {
  it('reports today, week start and month in the user time zone', async () => {
    const me = (await request(app).get('/api/me')).body;
    expect(me).toMatchObject({ today: '2026-10-13', weekStart: '2026-10-12', month: '2026-10', timeZone: 'Asia/Singapore', mentorProvider: 'simulated' });
  });
  it('unknown API route is a 404, not a blank response', async () => {
    expect((await request(app).get('/api/nope')).status).toBe(404);
  });
});

describe('US-004 values', () => {
  it('requires a value name and saves nothing when empty', async () => {
    const res = await post('/api/values', { name: '  ' });
    expect(res.status).toBe(400);
    expect(res.body.errors.name).toBe('Enter the value.');
    expect((await request(app).get('/api/values')).body).toHaveLength(0);
  });
  it('stores optional fields as null', async () => {
    await post('/api/values', { name: 'Integrity', meaning: '' });
    expect((await request(app).get('/api/values')).body[0]).toMatchObject({ name: 'Integrity', meaning: null, behaviour: null });
  });
});

describe('US-005 mission versions', () => {
  it('creates a new current version, keeps the old one and audits it', async () => {
    await post('/api/mission', { text: 'v1' });
    await post('/api/mission', { text: 'v2' });
    const m = (await request(app).get('/api/mission')).body;
    expect(m.current).toMatchObject({ version: 2, isCurrent: true, text: 'v2' });
    expect(m.earlier.map((x: { version: number }) => x.version)).toEqual([1]);
    expect(m.nextVersion).toBe(3);
    const audit = (await request(app).get('/api/audit')).body.rows;
    expect(audit[0].what).toBe('Mission statement version 2 saved; version 1 kept');
    expect(audit[0]).toMatchObject({ feature: 'F02', by: 'Bernard', actor: 'User' });
  });
  it('requires the statement', async () => {
    expect((await post('/api/mission', { text: '' })).body.errors.text).toBeDefined();
  });
});

describe('US-007 roles', () => {
  it('blocks marking a role inactive while it has active goals (D-011)', async () => {
    const r = await role(); await goal(r);
    const res = await post(`/api/roles/${r}/deactivate`, {});
    expect(res.status).toBe(409);
    expect(res.body.message).toMatch(/1 active goal/);
    expect((await request(app).get('/api/roles')).body[0].isActive).toBe(true);
  });
  it('marks a role inactive and keeps its goals linked; inactive roles are refused for new goals', async () => {
    const r = await role(); const g = await goal(r);
    await request(app).put(`/api/goals/${g}`).send({ roleId: r, outcome: 'Team estimates within 20%', status: 'Closed' });
    expect((await post(`/api/roles/${r}/deactivate`, {})).status).toBe(200);
    expect((await request(app).get(`/api/goals/${g}`)).body.goal.roleId).toBe(r);
    expect((await post('/api/goals', { roleId: r, outcome: 'x' })).body.errors.roleId).toBe('Choose the role this goal serves.');
  });
  it('creates important people inline and links them', async () => {
    await post('/api/roles', { name: 'Partner & family', newPeople: ['Mei Lin', ' '] });
    expect((await request(app).get('/api/roles')).body[0].people.map((p: { name: string }) => p.name)).toEqual(['Mei Lin']);
  });
});

describe('US-009 / US-041 month and quick capture', () => {
  it('requires a role for a monthly outcome', async () => {
    const res = await post('/api/monthly-items', { month: '2026-10', type: 'Monthly outcome', description: 'Ride 120 km' });
    expect(res.body.errors.roleId).toBe('Choose the role this outcome serves.');
  });
  it('captures to the current month with description only, one overview per month', async () => {
    const res = await post('/api/capture', { description: 'Book bike service' });
    expect(res.body).toMatchObject({ month: '2026-10', label: 'October 2026' });
    await post('/api/capture', { description: 'Second' });
    const m = (await request(app).get('/api/months/2026-10')).body;
    expect(m.master).toHaveLength(2);
    expect(m.master[0]).toMatchObject({ captured: true, priority: null, sequence: null, status: 'Not started' });
    expect(Number(db.get<{ n: number }>('SELECT COUNT(*) AS n FROM monthly_overview')!.n)).toBe(1);
  });
  it('rejects an empty capture', async () => {
    expect((await post('/api/capture', { description: '' })).body.errors.description).toBe('Enter what needs doing.');
  });
});

describe('US-010 / US-011 week and Big Rocks', () => {
  it('creates the weekly plan as Draft on first save and shows the mission', async () => {
    await post('/api/mission', { text: 'My mission' });
    await request(app).put('/api/weeks/2026-10-12/focus').send({ focus: 'Specs approved' });
    const w = (await request(app).get('/api/weeks/2026-10-12')).body;
    expect(w.plan).toMatchObject({ status: 'Draft', focus: 'Specs approved' });
    expect(w.mission).toBe('My mission');
  });
  it('requires role and result; a new Big Rock is Planned and Unscheduled until an entry links it', async () => {
    const r = await role();
    expect(Object.keys((await post('/api/big-rocks', { weekStart: '2026-10-12' })).body.errors)).toEqual(expect.arrayContaining(['title', 'result', 'roleId']));
    const id = (await post('/api/big-rocks', { weekStart: '2026-10-12', roleId: r, title: 'Coach Alex', result: 'Alex owns estimates' })).body.id;
    let w = (await request(app).get('/api/weeks/2026-10-12')).body;
    expect(w.bigRocks[0]).toMatchObject({ status: 'Planned', scheduled: false });
    await post('/api/calendar', { title: 'Coach', category: 'Big Rock', date: '2026-10-14', start: '11:00', end: '12:00', bigRockId: id });
    w = (await request(app).get('/api/weeks/2026-10-12')).body;
    expect(w.bigRocks[0].scheduled).toBe(true);
  });
});

describe('US-013 / US-016 day, tasks and status', () => {
  it('needs the main outcome before tasks; priority required for a day task; ordered A1, A2, B1', async () => {
    expect((await post('/api/actions', { description: 'x', planFor: 'day', priority: 'A' })).body.errors.planFor).toBeDefined();
    await dayPlan();
    expect((await post('/api/actions', { description: 'x', planFor: 'day' })).body.errors.priority).toBe('Choose the priority.');
    await task({ description: 'B one', priority: 'B', sequence: 1 });
    await task({ description: 'A two', priority: 'A', sequence: 2 });
    await task({ description: 'A one', priority: 'A', sequence: 1 });
    const d = (await request(app).get('/api/days/2026-10-13')).body;
    expect(d.tasks.map((t: { description: string }) => t.description)).toEqual(['A one', 'A two', 'B one']);
    expect(d.tasks[0].status).toBe('Not started');
  });
  it('reschedule needs a date, delegate needs an owner; history counts reschedules; audit written', async () => {
    await dayPlan(); const id = await task();
    expect((await post(`/api/actions/${id}/status`, { status: 'Rescheduled' })).body.errors.date).toBe('Enter the new date.');
    expect((await post(`/api/actions/${id}/status`, { status: 'Delegated' })).body.errors.ownerId).toBe('Choose who owns it.');
    await post(`/api/actions/${id}/status`, { status: 'Rescheduled', date: '2026-10-14' });
    const a = (await post(`/api/actions/${id}/status`, { status: 'Rescheduled', date: '2026-10-15' })).body;
    expect(a).toMatchObject({ status: 'Rescheduled', rescheduledDate: '2026-10-15', rescheduleCount: 2 });
    const d = (await post(`/api/actions/${id}/status`, { status: 'Delegated', newOwnerName: 'Daniel Lim' })).body;
    expect(d).toMatchObject({ status: 'Delegated', delegatedOwnerName: 'Daniel Lim' });
    const audit = (await request(app).get('/api/audit?type=Status%20change')).body;
    expect(audit.total).toBe(3);
    expect(audit.rows.some((r: { what: string }) => r.what.includes('(2nd time)'))).toBe(true);
  });
  it('shows a task rescheduled to a later day as carried over there, and pulls it in', async () => {
    await dayPlan(); const id = await task();
    await post(`/api/actions/${id}/status`, { status: 'Rescheduled', date: '2026-10-14' });
    await dayPlan('2026-10-14');
    let d = (await request(app).get('/api/days/2026-10-14')).body;
    expect(d.carried.map((t: { id: string }) => t.id)).toEqual([id]);
    await post(`/api/days/2026-10-14/pull/${id}`, {});
    d = (await request(app).get('/api/days/2026-10-14')).body;
    expect(d.carried).toHaveLength(0);
    expect(d.tasks[0]).toMatchObject({ id, status: 'Not started', rescheduleCount: 1 });
  });
  it('organises a captured task onto today with a priority and Big Rock', async () => {
    await dayPlan();
    const { id } = (await post('/api/capture', { description: 'Ask Priya about budget' })).body;
    const bad = await request(app).put(`/api/actions/${id}`).send({ description: 'Ask Priya about budget', planFor: 'day', date: '2026-10-13' });
    expect(bad.body.errors.priority).toBeDefined();
    await request(app).put(`/api/actions/${id}`).send({ description: 'Ask Priya about budget', planFor: 'day', date: '2026-10-13', priority: 'B', sequence: 2 });
    const d = (await request(app).get('/api/days/2026-10-13')).body;
    expect(d.tasks[0]).toMatchObject({ id, priority: 'B', sequence: 2, captured: false });
  });
});

describe('US-017 notes', () => {
  it('requires the note text; links are optional (25 Nov 2026)', async () => {
    const res = await post('/api/notes', { text: '' });
    expect(Object.keys(res.body.errors)).toEqual(['text']);
  });
  it('links a note to a task', async () => {
    await dayPlan(); const id = await task();
    await post('/api/notes', { text: 'Decided X', owner: 'Alex', link: `action:${id}`, date: '2026-10-13' });
    expect((await request(app).get('/api/days/2026-10-13')).body.notes[0]).toMatchObject({ text: 'Decided X', owner: 'Alex', linkLabel: 'Task: Prepare agenda' });
  });
});

describe('US-018 calendar', () => {
  it('validates end after start', async () => {
    const res = await post('/api/calendar', { title: 'x', category: 'Focused work', date: '2026-10-15', start: '10:00', end: '09:30' });
    expect(res.body.errors.end).toBe('End time must be after the start time.');
  });
  it('moves an entry, reports overlaps and audits the change', async () => {
    const a = (await post('/api/calendar', { title: 'Review', category: 'Big Rock', date: '2026-10-13', start: '09:00', end: '10:30' })).body.id;
    await post('/api/calendar', { title: 'Lunch', category: 'Relationship activity', date: '2026-10-13', start: '12:30', end: '13:30' });
    const res = await request(app).put(`/api/calendar/${a}`).send({ how: 'moved', date: '2026-10-13', start: '12:00', end: '13:30' });
    expect(res.body.overlaps).toEqual(['Lunch']);
    const list = (await request(app).get('/api/calendar?from=2026-10-12&to=2026-10-18')).body;
    expect(list.every((e: { overlaps: boolean }) => e.overlaps)).toBe(true);
    expect((await request(app).get('/api/audit?type=Calendar%20change')).body.rows[0].what).toBe('“Review” moved to Tue 13 Oct 12:00–13:30');
    expect((await request(app).get('/api/audit?type=Conflict%20detected')).body.rows[0].what).toBe('“Review” overlaps “Lunch” on Tue 13 Oct');
  });
  it('lists a task’s work sessions (D-044)', async () => {
    await dayPlan(); const id = await task();
    await post('/api/calendar', { title: 'Prepare agenda', category: 'Focused work', date: '2026-10-13', start: '14:00', end: '15:00', actionId: id });
    await post('/api/calendar', { title: 'Prepare agenda', category: 'Focused work', date: '2026-10-14', start: '09:00', end: '09:30', actionId: id });
    expect((await request(app).get(`/api/actions/${id}`)).body.sessions).toHaveLength(2);
  });
});

describe('US-002 audit trail', () => {
  it('pages at 25, filters by type and lists only existing types', async () => {
    for (let i = 0; i < 30; i++) await post('/api/mission', { text: `v${i}` });
    const p1 = (await request(app).get('/api/audit')).body;
    expect(p1).toMatchObject({ total: 30, page: 1, pageSize: 25 });
    expect(p1.rows).toHaveLength(25);
    expect(p1.types).toEqual(['Version saved']);
    expect((await request(app).get('/api/audit?page=2')).body.rows).toHaveLength(5);
    expect((await request(app).get('/api/audit?q=version%2012%20saved')).body.total).toBe(1);
  });
});

describe('Mentor (simulated, D-046)', () => {
  it('asks a clarifying question first, then suggests with a principle; records turns and decision without changing the plan', async () => {
    await dayPlan(); await task({ description: 'Reply to the vendor' });
    const c1 = (await post('/api/mentor/conversations', { type: 'Commitment alignment', about: 'Reply to the vendor', message: 'Should I do this now?' })).body;
    expect(c1.turns.map((t: { kind: string }) => t.kind)).toEqual(['Message', 'Clarifying question']);
    const c2 = (await post(`/api/mentor/conversations/${c1.id}/turns`, { message: 'It is due Friday' })).body;
    const last = c2.turns[c2.turns.length - 1];
    expect(last.kind).toBe('Suggestion');
    expect(last.principle).toMatch(/Habit 3/);
    const before = (await request(app).get('/api/days/2026-10-13')).body.tasks;
    const c3 = (await post(`/api/mentor/conversations/${c1.id}/decision`, { decision: 'Postpone' })).body;
    expect(c3.decision).toBe('Postpone');
    expect((await request(app).get('/api/days/2026-10-13')).body.tasks).toEqual(before);
    const audit = (await request(app).get('/api/audit?type=Mentor%20interaction')).body.rows;
    expect(audit.some((r: { by: string }) => r.by === 'AI mentor')).toBe(true);
  });
});
