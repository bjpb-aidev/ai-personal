import { beforeEach, describe, expect, it } from 'vitest';
import request from 'supertest';
import type { Express } from 'express';
import { Db } from '../server/db.ts';
import { createApp } from '../server/app.ts';
import { SimulatedMentor } from '../server/mentor/simulated.ts';

process.env.PLANNER_TODAY = '2026-10-13';
let app: Express, db: Db;
beforeEach(() => { db = new Db(':memory:'); app = createApp(db, new SimulatedMentor()); });
const post = (url: string, body: object) => request(app).post(url).send(body);
const dayPlan = (date: string) => request(app).put(`/api/days/${date}/outcome`).send({ outcome: 'Agreed feedback list' });
const task = async (date: string, body: object = {}) => (await post('/api/actions', { description: 'Prepare agenda', planFor: 'day', date, priority: 'A', ...body })).body.id as string;
const day = async (date: string) => (await request(app).get(`/api/days/${date}`)).body;

describe('Editing daily notes and decisions', () => {
  it('edits the text, reason, owner, follow-up and link, and keeps the note on its day', async () => {
    await dayPlan('2026-10-13');
    const a = await task('2026-10-13'), b = await task('2026-10-13', { description: 'Book room' });
    const id = (await post('/api/notes', { text: 'Decided X', link: `action:${a}`, date: '2026-10-13' })).body.id;
    expect((await request(app).put(`/api/notes/${id}`).send({ text: '', link: '' })).body.errors).toMatchObject({ text: 'Enter the note.', link: expect.any(String) });
    await request(app).put(`/api/notes/${id}`).send({ text: 'Decided Y', reason: 'Cheaper', owner: 'Alex', followUp: '2026-10-20', link: `action:${b}` });
    expect((await day('2026-10-13')).notes).toEqual([expect.objectContaining({ text: 'Decided Y', reason: 'Cheaper', owner: 'Alex', followUp: '2026-10-20', linkLabel: 'Task: Book room' })]);
    expect((await request(app).put('/api/notes/nope').send({ text: 'x', link: `action:${a}` })).status).toBe(404);
  });
  it('keeps notes on past days read-only', async () => {
    await dayPlan('2026-10-14');
    const a = await task('2026-10-14');
    const id = (await post('/api/notes', { text: 'Old', link: `action:${a}`, date: '2026-10-14' })).body.id;
    db.run("UPDATE daily_note SET note_date = '2026-10-12' WHERE id = ?", id);
    expect((await request(app).put(`/api/notes/${id}`).send({ text: 'New', link: `action:${a}` })).body.errors).toEqual({ date: 'Past days are read-only.' });
  });
});

describe('Time Matrix placement from Today', () => {
  it('adds a task straight into a quadrant, moves it, and takes it out, with an audit record each time', async () => {
    await dayPlan('2026-10-13');
    const id = await task('2026-10-13', { quadrant: 'II' });
    expect((await day('2026-10-13')).tasks[0].quadrant).toBe('II');
    await request(app).put(`/api/actions/${id}/quadrant`).send({ quadrant: 'I' });
    expect((await day('2026-10-13')).tasks[0].quadrant).toBe('I');
    expect((await request(app).put(`/api/actions/${id}/quadrant`).send({ quadrant: 'V' })).body.errors.quadrant).toBe('Choose a quadrant.');
    await request(app).put(`/api/actions/${id}/quadrant`).send({ quadrant: null });
    expect((await day('2026-10-13')).tasks[0].quadrant).toBeNull();
    const trail = db.all<{ description: string }>("SELECT description FROM audit_record WHERE record_type = 'Placement change' ORDER BY at").map(r => r.description);
    expect(trail).toEqual(['“Prepare agenda” placed in quadrant I', '“Prepare agenda” taken out of the Time Matrix']);
  });
  it('keeps past days read-only', async () => {
    await dayPlan('2026-10-14');
    const id = await task('2026-10-14');
    db.run("UPDATE daily_plan SET plan_date = '2026-10-12' WHERE plan_date = '2026-10-14'");
    expect((await request(app).put(`/api/actions/${id}/quadrant`).send({ quadrant: 'II' })).body.errors).toEqual({ date: 'Past days are read-only.' });
  });
});
