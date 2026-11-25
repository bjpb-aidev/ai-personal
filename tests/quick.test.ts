// Quick add on Today (owner request, 25 Nov 2026): one line becomes a task; a capital A/B/C at the start sets the priority.
import { beforeEach, describe, expect, it } from 'vitest';
import request from 'supertest';
import type { Express } from 'express';
import { Db } from '../server/db.ts';
import { createApp } from '../server/app.ts';
import { SimulatedMentor } from '../server/mentor/simulated.ts';
import { parseQuickTask } from '../server/services/planning.ts';

process.env.PLANNER_TODAY = '2026-10-13';
let app: Express, db: Db;
beforeEach(() => { db = new Db(':memory:'); app = createApp(db, new SimulatedMentor()); });
const quick = (text: string, date = '2026-10-13') => request(app).post(`/api/days/${date}/quick-task`).send({ text });
const tasks = async (date = '2026-10-13') => (await request(app).get(`/api/days/${date}`)).body.tasks as { description: string; priority: string; sequence: number }[];

describe('Quick add', () => {
  it('reads the priority letter and number, and leaves ordinary text alone', () => {
    expect(parseQuickTask('A Call vendor')).toEqual({ description: 'Call vendor', priority: 'A', sequence: null });
    expect(parseQuickTask('B2 Draft memo')).toEqual({ description: 'Draft memo', priority: 'B', sequence: 2 });
    expect(parseQuickTask('C3. Tidy inbox')).toEqual({ description: 'Tidy inbox', priority: 'C', sequence: 3 });
    expect(parseQuickTask('a call with Sam')).toEqual({ description: 'a call with Sam', priority: 'B', sequence: null });
    expect(parseQuickTask('Apples for the team')).toEqual({ description: 'Apples for the team', priority: 'B', sequence: null });
    expect(parseQuickTask('  Book room  ')).toEqual({ description: 'Book room', priority: 'B', sequence: null });
  });

  it('starts the day’s plan if needed and adds each task at the end of its priority group', async () => {
    expect((await quick('A Call vendor')).body).toMatchObject({ priority: 'A', sequence: 1 });
    expect((await quick('A Send agenda')).body).toMatchObject({ priority: 'A', sequence: 2 });
    expect((await quick('Book room')).body).toMatchObject({ priority: 'B', sequence: 1 });
    expect((await quick('C5 Tidy inbox')).body).toMatchObject({ priority: 'C', sequence: 5 });
    expect((await tasks()).map(t => `${t.priority}${t.sequence} ${t.description}`)).toEqual(['A1 Call vendor', 'A2 Send agenda', 'B1 Book room', 'C5 Tidy inbox']);
    const day = (await request(app).get('/api/days/2026-10-13')).body;
    expect(day.plan.outcome || '').toBe('');
    const audit = (await request(app).get('/api/audit')).body.rows.map((r: { what: string }) => r.what);
    expect(audit.some((w: string) => w.includes('started from quick add'))).toBe(true);
  });

  it('needs text, and keeps past days read-only', async () => {
    expect((await quick('   ')).body.errors.text).toBe('Type the task first.');
    expect((await quick('A Late task', '2026-10-12')).body.errors.date).toBe('Past days are read-only.');
    expect(await tasks('2026-10-12')).toEqual([]);
  });

  it('plans ahead on a future day', async () => {
    await quick('A Prepare slides', '2026-10-15');
    expect((await tasks('2026-10-15')).map(t => t.description)).toEqual(['Prepare slides']);
  });
});
