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
const put = (url: string, body: object = {}) => request(app).put(url).send(body);

describe('US-040 paging through dates', () => {
  it('past days are read-only for planning; future days can be planned ahead', async () => {
    expect((await put('/api/days/2026-10-12/outcome', { outcome: 'Too late' })).body.errors.date).toBe('Past days are read-only.');
    expect((await post('/api/actions', { description: 'x', planFor: 'day', date: '2026-10-12', priority: 'A' })).body.errors.date).toBeDefined();
    expect((await post('/api/notes', { text: 'x', link: 'action:none', date: '2026-10-12' })).body.errors.date).toBeDefined();
    expect((await put('/api/days/2026-10-20/outcome', { outcome: 'Plan ahead' })).status).toBe(200);
    expect((await post('/api/actions', { description: 'Prepare', planFor: 'day', date: '2026-10-20', priority: 'A' })).status).toBe(200);
    expect((await request(app).get('/api/days/2026-10-20')).body.tasks[0].description).toBe('Prepare');
  });
  it('the daily review of a past day can still be saved', async () => {
    db.run(`INSERT INTO daily_plan (id, plan_date, main_outcome, created_at, created_by, updated_at, updated_by) VALUES ('p1', '2026-10-12', 'Ship', 'x', 'User', 'x', 'User')`);
    expect((await put('/api/days/2026-10-12/review', { comparison: 'Shipped' })).status).toBe(200);
  });
});

describe('Daily tracker', () => {
  it('records yes/no, number and text values per day, validates them, and clears on empty', async () => {
    expect((await post('/api/trackers', {})).body.errors).toMatchObject({ name: expect.any(String), kind: expect.any(String) });
    const walk = (await post('/api/trackers', { name: 'Walked outside', kind: 'Yes/No' })).body.id;
    const sleep = (await post('/api/trackers', { name: 'Sleep', kind: 'Number', unit: 'hours' })).body.id;
    const mood = (await post('/api/trackers', { name: 'Mood', kind: 'Text' })).body.id;
    expect((await put(`/api/days/2026-10-13/trackers/${walk}`, { value: 'Maybe' })).body.errors.value).toBe('Choose Yes or No.');
    expect((await put(`/api/days/2026-10-13/trackers/${sleep}`, { value: 'lots' })).body.errors.value).toBe('Enter a number.');
    await put(`/api/days/2026-10-13/trackers/${walk}`, { value: 'Yes' });
    await put(`/api/days/2026-10-13/trackers/${sleep}`, { value: '7.5' });
    await put(`/api/days/2026-10-13/trackers/${mood}`, { value: 'Calm' });
    let day = (await request(app).get('/api/days/2026-10-13/trackers')).body;
    expect(day.map((t: { name: string; value: string }) => [t.name, t.value])).toEqual([['Walked outside', 'Yes'], ['Sleep', '7.5'], ['Mood', 'Calm']]);
    await put(`/api/days/2026-10-13/trackers/${mood}`, { value: '' });
    day = (await request(app).get('/api/days/2026-10-13/trackers')).body;
    expect(day.find((t: { name: string }) => t.name === 'Mood').value).toBeNull();
    expect((await put(`/api/days/2026-10-10/trackers/${walk}`, { value: 'Yes' })).body.errors.date).toBe('Past days are read-only.');
  });
  it('archived trackers leave Today but keep the days that have values', async () => {
    const walk = (await post('/api/trackers', { name: 'Walk', kind: 'Yes/No' })).body.id;
    await put(`/api/days/2026-10-13/trackers/${walk}`, { value: 'Yes' });
    await put(`/api/trackers/${walk}`, { name: 'Walk', active: false });
    expect((await request(app).get('/api/days/2026-10-13/trackers')).body).toHaveLength(1);
    expect((await request(app).get('/api/days/2026-10-14/trackers')).body).toHaveLength(0);
  });
});

describe('Handwritten page', () => {
  it('saves and returns strokes per day, rejects malformed data and past days', async () => {
    const strokes = [{ color: '#18201D', width: 3.5, points: [[100, 100, 0.5], [140, 120, 0.6]] }];
    expect((await put('/api/days/2026-10-13/ink', { strokes: 'nope' })).body.errors.strokes).toBeDefined();
    await put('/api/days/2026-10-13/ink', { strokes });
    expect((await request(app).get('/api/days/2026-10-13/ink')).body.strokes).toEqual(strokes);
    expect((await request(app).get('/api/days/2026-10-14/ink')).body.strokes).toEqual([]);
    expect((await put('/api/days/2026-10-12/ink', { strokes })).body.errors.date).toBe('Past days are read-only.');
  });
});

describe('Monthly calendar grid', () => {
  it('groups the month’s dated records by day with outcome, review and ink markers', async () => {
    await put('/api/days/2026-10-13/outcome', { outcome: 'Feedback list' });
    await post('/api/calendar', { title: 'Review', category: 'Big Rock', date: '2026-10-13', start: '09:00', end: '10:00' });
    await post('/api/monthly-items', { month: '2026-10', type: 'Milestone', description: 'UI spec approved', date: '2026-10-23' });
    await post('/api/deposits', { newPersonName: 'Mei', description: 'Dinner', date: '2026-10-17' });
    await put('/api/days/2026-10-13/ink', { strokes: [{ color: '#000', width: 2, points: [[1, 1, 0.5]] }] });
    const g = (await request(app).get('/api/months/2026-10/calendar')).body.days;
    expect(g['2026-10-13']).toMatchObject({ outcome: 'Feedback list', ink: true, items: [{ kind: 'Big Rock', title: 'Review', time: '09:00' }] });
    expect(g['2026-10-23'].items[0]).toMatchObject({ kind: 'Milestone', title: 'UI spec approved' });
    expect(g['2026-10-17'].items[0]).toMatchObject({ kind: 'Deposit', title: 'Mei: Dinner' });
  });
});
