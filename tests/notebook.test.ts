import { beforeEach, describe, expect, it } from 'vitest';
import request from 'supertest';
import type { Express } from 'express';
import { Db } from '../server/db.ts';
import { createApp } from '../server/app.ts';
import { SimulatedMentor } from '../server/mentor/simulated.ts';

let app: Express, db: Db;
beforeEach(() => { db = new Db(':memory:'); app = createApp(db, new SimulatedMentor()); });
const post = (url: string, body: object = {}) => request(app).post(url).send(body);
const SPRUCE = '#1E4D45', RED = '#A8261D';

describe('Notebook tabs', () => {
  it('adds tabs with a name and one of the palette colours, in order', async () => {
    expect((await post('/api/notebook/tabs', { title: '', color: '#123456' })).body.errors).toMatchObject({ title: 'Name the tab.', color: 'Choose one of the colours.' });
    await post('/api/notebook/tabs', { title: 'Ideas', color: SPRUCE });
    await post('/api/notebook/tabs', { title: 'Meetings', color: RED });
    const nb = (await request(app).get('/api/notebook')).body;
    expect(nb.tabs.map((t: { title: string; color: string }) => [t.title, t.color])).toEqual([['Ideas', SPRUCE], ['Meetings', RED]]);
    expect(nb.colors).toHaveLength(8);
  });
  it('renames, recolours, reorders and deletes a tab with its pages', async () => {
    const a = (await post('/api/notebook/tabs', { title: 'A', color: SPRUCE })).body.id;
    const b = (await post('/api/notebook/tabs', { title: 'B', color: SPRUCE })).body.id;
    await request(app).put(`/api/notebook/tabs/${b}`).send({ title: 'Journal', color: RED });
    await post(`/api/notebook/tabs/${b}/move`, { dir: -1 });
    let tabs = (await request(app).get('/api/notebook')).body.tabs;
    expect(tabs.map((t: { title: string }) => t.title)).toEqual(['Journal', 'A']);
    await post(`/api/notebook/tabs/${a}/pages`, { kind: 'Typed', paper: 'Lined' });
    expect((await request(app).delete(`/api/notebook/tabs/${a}`)).status).toBe(200);
    tabs = (await request(app).get('/api/notebook')).body.tabs;
    expect(tabs).toHaveLength(1);
    expect(Number(db.get<{ n: number }>('SELECT COUNT(*) AS n FROM notebook_page')!.n)).toBe(0);
    const trail = db.all<{ description: string }>("SELECT description FROM audit_record WHERE feature = 'Notebook' ORDER BY at").map(r => r.description);
    expect(trail).toContain('Tab “A” deleted with 1 page');
    expect(trail).toContain('Tab “Journal” renamed or recoloured');
  });
});

describe('Notebook pages', () => {
  it('creates typed and draft pages on any paper, and saves text, paper, strokes and title', async () => {
    const tab = (await post('/api/notebook/tabs', { title: 'Ideas', color: SPRUCE })).body.id;
    expect((await post(`/api/notebook/tabs/${tab}/pages`, { kind: 'Sketch', paper: 'Hex' })).body.errors).toMatchObject({ kind: expect.any(String), paper: expect.any(String) });
    const typed = (await post(`/api/notebook/tabs/${tab}/pages`, { title: 'Book notes', kind: 'Typed', paper: 'Lined' })).body.id;
    const draft = (await post(`/api/notebook/tabs/${tab}/pages`, { kind: 'Draft', paper: 'Dotted' })).body.id;
    await request(app).patch(`/api/notebook/pages/${typed}`).send({ body: 'First thoughts\nSecond line', paper: 'Grid' });
    const strokes = [{ color: '#18201D', width: 3.5, points: [[10, 10, 0.5], [20, 30, 0.6]] }];
    await request(app).patch(`/api/notebook/pages/${draft}`).send({ strokes, title: 'Sketch' });
    expect((await request(app).get(`/api/notebook/pages/${typed}`)).body).toMatchObject({ title: 'Book notes', kind: 'Typed', paper: 'Grid', body: 'First thoughts\nSecond line' });
    expect((await request(app).get(`/api/notebook/pages/${draft}`)).body).toMatchObject({ title: 'Sketch', kind: 'Draft', paper: 'Dotted', strokes });
    expect((await request(app).get('/api/notebook')).body.tabs[0].pages.map((p: { title: string }) => p.title)).toEqual(['Book notes', 'Sketch']);
    expect((await request(app).patch(`/api/notebook/pages/${draft}`).send({ strokes: 'bad' })).body.errors.strokes).toBeDefined();
  });
  it('moves a page to another tab and deletes a page', async () => {
    const a = (await post('/api/notebook/tabs', { title: 'A', color: SPRUCE })).body.id;
    const b = (await post('/api/notebook/tabs', { title: 'B', color: RED })).body.id;
    const page = (await post(`/api/notebook/tabs/${a}/pages`, { kind: 'Typed', paper: 'Blank' })).body.id;
    await request(app).patch(`/api/notebook/pages/${page}`).send({ tabId: b });
    let tabs = (await request(app).get('/api/notebook')).body.tabs;
    expect(tabs.map((t: { pages: unknown[] }) => t.pages.length)).toEqual([0, 1]);
    await request(app).delete(`/api/notebook/pages/${page}`);
    tabs = (await request(app).get('/api/notebook')).body.tabs;
    expect(tabs[1].pages).toHaveLength(0);
    expect((await request(app).get(`/api/notebook/pages/${page}`)).status).toBe(404);
  });
});
