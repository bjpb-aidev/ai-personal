import { beforeEach, describe, expect, it } from 'vitest';
import request from 'supertest';
import type { Express } from 'express';
import { Db } from '../server/db.ts';
import { createApp } from '../server/app.ts';
import { SimulatedMentor } from '../server/mentor/simulated.ts';
import { runRetention } from '../server/retention.ts';

let app: Express, db: Db;
beforeEach(() => { db = new Db(':memory:'); app = createApp(db, new SimulatedMentor()); });
const day = async (date: string) => (await request(app).get(`/api/days/${date}/quotes`)).body;
const save = (date: string, text: string, author?: string) => request(app).post('/api/quotes').send({ date, text, author });

describe('Daily quote', () => {
  it('saves a quote on a day and shows it on the same day in later years, but not earlier years or other days', async () => {
    expect((await save('2026-10-22', '  ')).body.errors).toMatchObject({ text: 'Type the quote.' });
    await save('2026-10-22', 'First things first.', 'Stephen R. Covey');
    expect((await day('2026-10-22')).quotes).toEqual([expect.objectContaining({ year: 2026, monthDay: '10-22', text: 'First things first.', author: 'Stephen R. Covey' })]);
    expect((await day('2027-10-22')).quotes.map((q: { year: number }) => q.year)).toEqual([2026]);
    expect((await day('2030-10-22')).quotes).toHaveLength(1);
    expect((await day('2025-10-22')).quotes).toEqual([]);
    expect((await day('2027-10-23')).quotes).toEqual([]);
  });

  it('keeps one quote per day per year: saving again replaces it, and a new year adds its own, newest first', async () => {
    const a = (await save('2026-10-22', 'Draft')).body.id;
    const again = (await save('2026-10-22', 'Final', 'Seneca')).body.id;
    expect(again).toBe(a);
    await save('2027-10-22', 'Next year');
    const quotes = (await day('2027-10-22')).quotes;
    expect(quotes.map((q: { year: number; text: string }) => [q.year, q.text])).toEqual([[2027, 'Next year'], [2026, 'Final']]);
    const trail = db.all<{ description: string }>("SELECT description FROM audit_record WHERE feature = 'Daily quote'").map(r => r.description);
    expect(trail).toEqual(['Quote added for 22 Oct 2026', 'Quote added for 22 Oct 2027']);
  });

  it('edits and deletes a quote, on any day including past ones', async () => {
    const id = (await save('2020-01-05', 'Old words')).body.id;
    expect((await request(app).put(`/api/quotes/${id}`).send({ text: 'Better words', author: '' })).status).toBe(200);
    expect((await day('2026-01-05')).quotes[0]).toMatchObject({ text: 'Better words', author: null });
    expect((await request(app).delete(`/api/quotes/${id}`)).status).toBe(200);
    expect((await day('2026-01-05')).quotes).toEqual([]);
    expect((await request(app).put(`/api/quotes/${id}`).send({ text: 'x' })).status).toBe(404);
  });

  it('shows 29 February quotes on 28 February outside leap years', async () => {
    await save('2028-02-29', 'Leap day');
    await save('2028-02-28', 'Eve');
    expect((await day('2029-02-28')).quotes.map((q: { text: string }) => q.text)).toEqual(['Eve', 'Leap day']);
    expect((await day('2032-02-28')).quotes.map((q: { text: string }) => q.text)).toEqual(['Eve']);
    expect((await day('2032-02-29')).quotes.map((q: { text: string }) => q.text)).toEqual(['Leap day']);
  });

  it('is never removed by the 7-year retention run', async () => {
    db.now = () => new Date('2018-03-01T00:00:00Z');
    await save('2018-03-01', 'Still here');
    db.now = () => new Date('2026-10-22T00:00:00Z');
    runRetention(db);
    expect((await day('2026-03-01')).quotes).toHaveLength(1);
  });
});
