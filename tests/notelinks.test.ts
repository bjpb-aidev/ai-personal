// Note links (owner request, 27 Oct 2026): several links per note to tasks, Big Rocks, goals, roles and values.
import { beforeEach, describe, expect, it } from 'vitest';
import request from 'supertest';
import { DatabaseSync } from 'node:sqlite';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { Express } from 'express';
import { Db, MIGRATIONS } from '../server/db.ts';
import { createApp } from '../server/app.ts';
import { SimulatedMentor } from '../server/mentor/simulated.ts';
import { weekStartOf } from '../shared/dates.ts';

process.env.PLANNER_TODAY = '2026-10-13';
let app: Express, db: Db;
beforeEach(() => { db = new Db(':memory:'); app = createApp(db, new SimulatedMentor()); });
const post = (url: string, body: object = {}) => request(app).post(url).send(body);
const day = async () => (await request(app).get('/api/days/2026-10-13')).body;

async function setup() {
  await request(app).put('/api/days/2026-10-13/outcome').send({ outcome: 'Agreed list' });
  const task = (await post('/api/actions', { description: 'Prepare agenda', planFor: 'day', date: '2026-10-13', priority: 'A' })).body.id;
  const value = (await post('/api/values', { name: 'Integrity' })).body.id;
  const role = (await post('/api/roles', { name: 'Program manager' })).body.id;
  const goal = (await post('/api/goals', { outcome: 'Ship the pilot', roleId: role })).body.id;
  const rock = (await post('/api/big-rocks', { title: 'Pilot review', result: 'Signed off', roleId: role, goalId: goal, weekStart: weekStartOf('2026-10-13') })).body.id;
  return { task, value, role, goal, rock };
}

describe('Note links', () => {
  it('links one note to a task, Big Rock, goal, role and value, and replaces links on edit', async () => {
    const x = await setup();
    const id = (await post('/api/notes', { text: 'Chose honesty over speed', date: '2026-10-13',
      links: [`value:${x.value}`, `action:${x.task}`, `goal:${x.goal}`, `role:${x.role}`, `bigrock:${x.rock}`, `value:${x.value}`] })).body.id;
    let n = (await day()).notes[0];
    expect(n.links.map((l: { kindLabel: string; label: string }) => `${l.kindLabel}: ${l.label}`)).toEqual([
      'Task: Prepare agenda', 'Big Rock: Pilot review', 'Goal: Ship the pilot', 'Role: Program manager', 'Value: Integrity']);
    expect(n.linkLabel).toBe('Task: Prepare agenda · Big Rock: Pilot review · Goal: Ship the pilot · Role: Program manager · Value: Integrity');
    await request(app).put(`/api/notes/${id}`).send({ text: 'Chose honesty', links: [`value:${x.value}`] });
    n = (await day()).notes[0];
    expect(n.links).toEqual([expect.objectContaining({ key: `value:${x.value}`, label: 'Integrity' })]);
    expect(db.all('SELECT * FROM daily_note_link WHERE daily_note_id = ?', id)).toHaveLength(1);
  });

  it('saves a note without links, and rejects links that don\'t exist', async () => {
    await setup();
    expect((await post('/api/notes', { text: 'x', links: [] })).status).toBe(200);
    expect((await post('/api/notes', { text: 'x', links: ['value:nope'] })).body.errors.link).toContain('no longer exists');
    expect((await post('/api/notes', { text: 'x', links: ['planet:1'] })).body.errors.link).toContain('no longer exists');
  });

  it('captures a one-line note on a day with no plan yet, then links it later', async () => {
    const id = (await post('/api/notes', { text: 'Call the venue', date: '2026-10-13' })).body.id;
    expect((await day()).notes).toEqual([expect.objectContaining({ id, text: 'Call the venue', links: [], linkLabel: '' })]);
    const x = await setup();
    await request(app).put(`/api/notes/${id}`).send({ text: 'Call the venue', links: [`action:${x.task}`] });
    expect((await day()).notes[0].linkLabel).toBe('Task: Prepare agenda');
    expect((await post('/api/notes', { text: '  ' })).body.errors.text).toBe('Enter the note.');
  });

  it('keeps existing task and Big Rock links when an older database is upgraded', () => {
    const file = join(mkdtempSync(join(tmpdir(), 'mc-')), 'old.db');
    const raw = new DatabaseSync(file);
    raw.exec('PRAGMA foreign_keys = ON;');
    const upto = MIGRATIONS.findIndex(m => m.includes('CREATE TABLE daily_note_link'));
    for (let v = 0; v < upto; v++) { raw.exec(MIGRATIONS[v]); raw.exec(`PRAGMA user_version = ${v + 1}`); }
    const a = "'2026-10-01T00:00:00Z', 'u', '2026-10-01T00:00:00Z', 'u'";
    raw.exec(`INSERT INTO daily_plan VALUES ('dp', '2026-10-13', 'x', NULL, ${a});
      INSERT INTO action (id, description, daily_plan_id, priority_class, sequence_number, created_at, created_by, updated_at, updated_by) VALUES ('a1', 'Old task', 'dp', 'A', 1, ${a});
      INSERT INTO daily_note (id, note_text, action_id, note_date, created_at, created_by, updated_at, updated_by) VALUES ('n1', 'Old note', 'a1', '2026-10-13', ${a});`);
    raw.close();
    const upgraded = new Db(file);
    const note = createApp(upgraded, new SimulatedMentor()) && upgraded.all<{ action_id: string }>('SELECT action_id FROM daily_note_link WHERE daily_note_id = ?', 'n1');
    expect(note).toEqual([{ action_id: 'a1' }]);
    expect(upgraded.all('PRAGMA foreign_key_check')).toEqual([]);
    expect(upgraded.get<{ note_text: string }>('SELECT note_text FROM daily_note WHERE id = ?', 'n1')!.note_text).toBe('Old note');
  });

  it('turns each task’s Big Rock into a link when an older database is upgraded', () => {
    const file = join(mkdtempSync(join(tmpdir(), 'mc-')), 'old2.db');
    const raw = new DatabaseSync(file);
    raw.exec('PRAGMA foreign_keys = ON;');
    const upto = MIGRATIONS.findIndex(m => m.includes('CREATE TABLE action_link'));
    for (let v = 0; v < upto; v++) { raw.exec(MIGRATIONS[v]); raw.exec(`PRAGMA user_version = ${v + 1}`); }
    const a = "'2026-10-01T00:00:00Z', 'u', '2026-10-01T00:00:00Z', 'u'";
    raw.exec(`INSERT INTO role (id, name, is_active, created_at, created_by, updated_at, updated_by) VALUES ('r', 'PM', 1, ${a});
      INSERT INTO weekly_plan (id, week_start, created_at, created_by, updated_at, updated_by) VALUES ('w', '2026-10-12', ${a});
      INSERT INTO big_rock (id, weekly_plan_id, role_id, title, intended_result, status, created_at, created_by, updated_at, updated_by) VALUES ('b', 'w', 'r', 'Rock', 'Done', 'Planned', ${a});
      INSERT INTO daily_plan VALUES ('dp', '2026-10-13', 'x', NULL, ${a});
      INSERT INTO action (id, description, daily_plan_id, priority_class, sequence_number, big_rock_id, created_at, created_by, updated_at, updated_by) VALUES ('a1', 'Old task', 'dp', 'A', 1, 'b', ${a});`);
    raw.close();
    const upgraded = new Db(file);
    expect(upgraded.all('SELECT action_id, big_rock_id FROM action_link')).toEqual([{ action_id: 'a1', big_rock_id: 'b' }]);
    expect(upgraded.all('PRAGMA foreign_key_check')).toEqual([]);
  });
});

describe('Task links', () => {
  it('links a task to several Big Rocks, goals, roles and values, keeping the first Big Rock on the task', async () => {
    const x = await setup();
    const id = (await post('/api/actions', { description: 'Reply to ClickUp', planFor: 'day', date: '2026-10-13', priority: 'A',
      links: [`value:${x.value}`, `bigrock:${x.rock}`, `goal:${x.goal}`] })).body.id;
    let a = (await request(app).get(`/api/actions/${id}`)).body;
    expect(a.links.map((l: { kindLabel: string; label: string }) => `${l.kindLabel}: ${l.label}`)).toEqual(['Big Rock: Pilot review', 'Goal: Ship the pilot', 'Value: Integrity']);
    expect(a).toMatchObject({ bigRockId: x.rock, bigRockTitle: 'Pilot review' });
    await request(app).put(`/api/actions/${id}`).send({ description: 'Reply to ClickUp', planFor: 'day', date: '2026-10-13', priority: 'A', sequence: 2, links: [`role:${x.role}`] });
    a = (await request(app).get(`/api/actions/${id}`)).body;
    expect(a.links.map((l: { key: string }) => l.key)).toEqual([`role:${x.role}`]);
    expect(a.bigRockId).toBeNull();
    expect((await post('/api/actions', { description: 'y', planFor: 'day', date: '2026-10-13', priority: 'B', links: [`action:${id}`] })).body.errors.link).toContain('no longer exists');
    // links are optional for tasks; older callers can still send bigRockId
    const b = (await post('/api/actions', { description: 'z', planFor: 'day', date: '2026-10-13', priority: 'B', bigRockId: x.rock })).body.id;
    expect((await request(app).get(`/api/actions/${b}`)).body.links).toEqual([expect.objectContaining({ key: `bigrock:${x.rock}` })]);
  });

  it('counts the tasks and notes linked to each value for the Values tab', async () => {
    const x = await setup();
    await post('/api/actions', { description: 'Tell the client', planFor: 'day', date: '2026-10-13', priority: 'B', links: [`value:${x.value}`] });
    await post('/api/notes', { text: 'Owned the delay', date: '2026-10-13', links: [`value:${x.value}`, `action:${x.task}`] });
    const v = (await request(app).get('/api/values')).body.find((y: { id: string }) => y.id === x.value);
    expect(v).toMatchObject({ name: 'Integrity', linkedTasks: 1, linkedNotes: 1 });
  });
});
