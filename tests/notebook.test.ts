import { beforeEach, describe, expect, it } from 'vitest';
import request from 'supertest';
import type { Express } from 'express';
import { DatabaseSync } from 'node:sqlite';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Db, MIGRATIONS } from '../server/db.ts';
import { createApp } from '../server/app.ts';
import { SimulatedMentor } from '../server/mentor/simulated.ts';
import { getPage, purgeDeleted } from '../server/services/notebook.ts';

let app: Express, db: Db;
beforeEach(() => { db = new Db(':memory:'); app = createApp(db, new SimulatedMentor()); });
const post = (url: string, body: object = {}) => request(app).post(url).send(body);
const get = async (url = '/api/notebook') => (await request(app).get(url)).body;
const SPRUCE = '#1E4D45', RED = '#A8261D';
type T = { id: string; title: string; color: string; pages: { id: string; name: string; title: string; preview: string }[] };
const trail = () => db.all<{ description: string }>("SELECT description FROM audit_record WHERE feature = 'Notebook' ORDER BY at, rowid").map(r => r.description);

describe('Notebook tabs', () => {
  it('always has a tab: “Notes” is added the first time the notebook opens', async () => {
    const nb = await get();
    expect(nb.tabs.map((t: T) => [t.title, t.color])).toEqual([['Notes', SPRUCE]]);
    expect(nb.colors).toHaveLength(8);
    expect(nb.deletedCount).toBe(0);
    await get();
    expect((await get()).tabs).toHaveLength(1);
    expect(trail()).toEqual(['Tab “Notes” added']);
  });
  it('adds tabs with a name and one of the palette colours, in order', async () => {
    expect((await post('/api/notebook/tabs', { title: '', color: '#123456' })).body.errors).toMatchObject({ title: 'Name the tab.', color: 'Choose one of the colours.' });
    await post('/api/notebook/tabs', { title: 'Ideas', color: SPRUCE });
    await post('/api/notebook/tabs', { title: 'Meetings', color: RED });
    expect((await get()).tabs.map((t: T) => [t.title, t.color])).toEqual([['Ideas', SPRUCE], ['Meetings', RED]]);
  });
  it('renames, recolours and reorders a tab', async () => {
    await post('/api/notebook/tabs', { title: 'A', color: SPRUCE });
    const b = (await post('/api/notebook/tabs', { title: 'B', color: SPRUCE })).body.id;
    await request(app).put(`/api/notebook/tabs/${b}`).send({ title: 'Journal', color: RED });
    await post(`/api/notebook/tabs/${b}/move`, { dir: -1 });
    expect((await get()).tabs.map((t: T) => t.title)).toEqual(['Journal', 'A']);
    expect(trail()).toContain('Tab “Journal” renamed or recoloured');
  });
  it('deleting a tab moves its pages to the tab you choose', async () => {
    const a = (await post('/api/notebook/tabs', { title: 'A', color: SPRUCE })).body.id;
    const b = (await post('/api/notebook/tabs', { title: 'B', color: RED })).body.id;
    await post(`/api/notebook/tabs/${a}/pages`, { title: 'Kept' });
    expect((await request(app).delete(`/api/notebook/tabs/${a}?moveTo=nope`)).body.errors.moveTo).toBeDefined();
    expect((await request(app).delete(`/api/notebook/tabs/${a}?moveTo=${b}`)).body).toMatchObject({ movedTo: b, pages: 1 });
    const nb = await get();
    expect(nb.tabs.map((t: T) => [t.title, t.pages.map(p => p.name)])).toEqual([['B', ['Kept']]]);
    expect(trail()).toContain('Tab “A” deleted; 1 page moved to tab “B”');
  });
  it('deleting a tab without a destination puts its pages in Recently deleted, remembering the tab', async () => {
    const a = (await post('/api/notebook/tabs', { title: 'Old', color: SPRUCE })).body.id;
    await post('/api/notebook/tabs', { title: 'Keep', color: RED });
    const page = (await post(`/api/notebook/tabs/${a}/pages`, { title: 'Draft idea' })).body.id;
    await request(app).delete(`/api/notebook/tabs/${a}`);
    const nb = await get();
    expect(nb.tabs.map((t: T) => [t.title, t.pages.length])).toEqual([['Keep', 0]]);
    expect(nb.deletedCount).toBe(1);
    expect((await get('/api/notebook/deleted'))[0]).toMatchObject({ id: page, name: 'Draft idea', from: 'Old' });
    expect(trail()).toContain('Tab “Old” deleted; 1 page put in Recently deleted');
    await post(`/api/notebook/deleted/${page}/restore`);
    expect((await get()).tabs[0].pages.map((p: T['pages'][number]) => p.id)).toEqual([page]);
  });
  it('keeps at least one tab', async () => {
    const only = (await get()).tabs[0].id;
    const res = await request(app).delete(`/api/notebook/tabs/${only}`);
    expect(res.status).toBe(409);
    expect(res.body.message).toMatch(/at least one tab/);
  });
});

describe('Notebook pages', () => {
  it('creates a page in one step: untitled, on lined paper, one empty line, in the first tab', async () => {
    const id = (await post('/api/notebook/pages')).body.id;
    expect(await get(`/api/notebook/pages/${id}`)).toMatchObject({ title: '', name: 'Untitled page', paper: 'Lined', body: '', sketches: 0,
      blocks: [{ type: 'text', text: '' }] });
    expect((await post('/api/notebook/pages', { paper: 'Hex' })).body.errors).toMatchObject({ paper: expect.any(String) });
  });
  it('names a page by its first line until it has a title, with a preview of what follows', async () => {
    const id = (await post('/api/notebook/pages')).body.id;
    await request(app).patch(`/api/notebook/pages/${id}`).send({ body: '\n  Book notes: Deep Work  \nRule 1 work deeply\nRule 2 embrace boredom' });
    let p = (await get()).tabs[0].pages[0];
    expect(p).toMatchObject({ title: '', name: 'Book notes: Deep Work', preview: 'Rule 1 work deeply Rule 2 embrace boredom' });
    await request(app).patch(`/api/notebook/pages/${id}`).send({ title: 'Deep Work' });
    p = (await get()).tabs[0].pages[0];
    expect(p).toMatchObject({ title: 'Deep Work', name: 'Deep Work', preview: expect.stringMatching(/^Book notes: Deep Work Rule 1/) });
    await request(app).patch(`/api/notebook/pages/${id}`).send({ title: '  ' });
    expect((await get()).tabs[0].pages[0].name).toBe('Book notes: Deep Work');
  });
  it('lists the most recently edited page first', async () => {
    let t = 0;
    db.now = () => new Date(Date.UTC(2026, 11, 2, 9, 0, t++));
    const a = (await post('/api/notebook/pages', { title: 'First' })).body.id;
    await post('/api/notebook/pages', { title: 'Second' });
    expect((await get()).tabs[0].pages.map((p: T['pages'][number]) => p.name)).toEqual(['Second', 'First']);
    await request(app).patch(`/api/notebook/pages/${a}`).send({ body: 'edited' });
    expect((await get()).tabs[0].pages.map((p: T['pages'][number]) => p.name)).toEqual(['First', 'Second']);
  });
  it('filters pages by title or text across tabs', async () => {
    await get(); // opens the notebook, adding “Notes” first
    const other = (await post('/api/notebook/tabs', { title: 'Work', color: RED })).body.id;
    const x = (await post('/api/notebook/pages', { title: 'Garden plan' })).body.id;
    const y = (await post(`/api/notebook/tabs/${other}/pages`, {})).body.id;
    await request(app).patch(`/api/notebook/pages/${y}`).send({ body: 'Vendor call\nAsk about the 50% garden discount' });
    await post('/api/notebook/pages', { title: 'Unrelated' });
    const nb = await get('/api/notebook?q=garden');
    expect(nb.tabs.map((t: T) => t.pages.map(p => p.id))).toEqual([[x], [y]]);
    expect((await get('/api/notebook?q=50%25')).tabs.flatMap((t: T) => t.pages.map(p => p.id))).toEqual([y]);
  });
  it('saves text, paper and title, and moves a page to another tab', async () => {
    const a = (await get()).tabs[0].id;
    const b = (await post('/api/notebook/tabs', { title: 'B', color: RED })).body.id;
    const page = (await post(`/api/notebook/tabs/${a}/pages`, { title: 'Book notes' })).body.id;
    await request(app).patch(`/api/notebook/pages/${page}`).send({ body: 'First thoughts\nSecond line', paper: 'Grid' });
    expect(await get(`/api/notebook/pages/${page}`)).toMatchObject({ title: 'Book notes', paper: 'Grid', body: 'First thoughts\nSecond line',
      blocks: [{ type: 'text', text: 'First thoughts\nSecond line' }] });
    await request(app).patch(`/api/notebook/pages/${page}`).send({ tabId: b });
    expect((await get()).tabs.map((t: T) => t.pages.length)).toEqual([0, 1]);
    expect(trail()).toContain('Page “Book notes” moved to tab “B”');
  });
});

describe('Sketches between lines', () => {
  const strokes = [{ color: '#18201D', width: 3.5, points: [[10, 10, 0.5], [20, 30, 0.6]] }];
  const patch = (id: string, body: object) => request(app).patch(`/api/notebook/pages/${id}`).send(body);

  it('keeps text and sketch boxes in order; the text names, previews and finds the page', async () => {
    const id = (await post('/api/notebook/pages')).body.id;
    const blocks = [
      { type: 'text', text: 'Garden layout\nBeds along the south fence' },
      { type: 'sketch', id: 's1', height: 520, strokes },
      { type: 'text', text: 'Compost in the corner' }
    ];
    expect((await patch(id, { blocks })).status).toBe(200);
    expect(await get(`/api/notebook/pages/${id}`)).toMatchObject({ blocks, body: 'Garden layout\nBeds along the south fence\nCompost in the corner', sketches: 1 });
    expect((await get()).tabs[0].pages[0]).toMatchObject({ name: 'Garden layout', preview: 'Beds along the south fence Compost in the corner', sketches: 1 });
    const hits = (await get('/api/search?q=compost')).groups.find((g: { type: string }) => g.type === 'notebook').hits;
    expect(hits[0].title).toBe('Garden layout');
  });
  it('tidies blocks: joins neighbouring text, keeps a line to type on after the last drawing, and keeps heights in range', async () => {
    const id = (await post('/api/notebook/pages')).body.id;
    await patch(id, { blocks: [{ type: 'text', text: 'a' }, { type: 'text', text: 'b' }, { type: 'sketch', id: 'x', height: 5, strokes: [] },
      { type: 'sketch', id: 'y', height: 99_999, strokes: [] }] });
    expect((await get(`/api/notebook/pages/${id}`)).blocks).toEqual([
      { type: 'text', text: 'a\nb' }, { type: 'sketch', id: 'x', height: 120, strokes: [] }, { type: 'sketch', id: 'y', height: 20000, strokes: [] }, { type: 'text', text: '' }]);
  });
  it('refuses blocks it can’t read, and a text-only save that would drop drawings', async () => {
    const id = (await post('/api/notebook/pages')).body.id;
    for (const blocks of ['x', [{ type: 'picture' }], [{ type: 'sketch', id: 'a b', height: 300, strokes: [] }], [{ type: 'sketch', id: 's', height: 300, strokes: 'bad' }],
      [{ type: 'sketch', id: 's', height: 300, strokes: [] }, { type: 'sketch', id: 's', height: 300, strokes: [] }]]) {
      expect((await patch(id, { blocks })).body.errors?.blocks).toBe('The page could not be read.');
    }
    await patch(id, { blocks: [{ type: 'sketch', id: 's1', height: 300, strokes }] });
    expect((await patch(id, { body: 'only text' })).body.errors.body).toMatch(/has drawings/);
    expect((await get(`/api/notebook/pages/${id}`)).sketches).toBe(1);
  });
  it('a page that is only a drawing is named by its title, or “Untitled page”', async () => {
    const id = (await post('/api/notebook/pages')).body.id;
    await patch(id, { blocks: [{ type: 'sketch', id: 's1', height: 300, strokes }] });
    expect((await get()).tabs[0].pages[0]).toMatchObject({ name: 'Untitled page', preview: '', sketches: 1 });
    await patch(id, { title: 'Floor plan' });
    expect((await get()).tabs[0].pages[0].name).toBe('Floor plan');
  });
});

describe('Recently deleted', () => {
  it('deleting a page puts it in Recently deleted, out of the list, search and editing, until restored', async () => {
    const id = (await post('/api/notebook/pages')).body.id;
    await request(app).patch(`/api/notebook/pages/${id}`).send({ body: 'Quarterly offsite ideas' });
    await request(app).delete(`/api/notebook/pages/${id}`);
    const nb = await get();
    expect(nb.tabs[0].pages).toHaveLength(0);
    expect(nb.deletedCount).toBe(1);
    expect((await request(app).get(`/api/notebook/pages/${id}`)).status).toBe(404);
    expect((await request(app).patch(`/api/notebook/pages/${id}`).send({ body: 'x' })).status).toBe(404);
    const found = (await get('/api/search?q=offsite')).groups.find((g: { type: string }) => g.type === 'notebook');
    expect(found).toBeUndefined();
    expect((await get('/api/notebook/deleted'))[0]).toMatchObject({ id, name: 'Quarterly offsite ideas', from: 'Notes' });
    expect((await post(`/api/notebook/deleted/${id}/restore`)).body.tabId).toBe(nb.tabs[0].id);
    expect((await get()).tabs[0].pages[0]).toMatchObject({ id, name: 'Quarterly offsite ideas' });
    expect(trail()).toEqual(expect.arrayContaining(['Page “Quarterly offsite ideas” put in Recently deleted', 'Page “Quarterly offsite ideas” restored to tab “Notes”']));
  });
  it('a deleted page can be deleted for good; a live page can’t be erased that way', async () => {
    const id = (await post('/api/notebook/pages', { title: 'Scratch' })).body.id;
    expect((await request(app).delete(`/api/notebook/deleted/${id}`)).status).toBe(404);
    await request(app).delete(`/api/notebook/pages/${id}`);
    expect((await request(app).delete(`/api/notebook/deleted/${id}`)).status).toBe(200);
    expect(await get('/api/notebook/deleted')).toEqual([]);
    expect(Number(db.get<{ n: number }>('SELECT COUNT(*) AS n FROM notebook_page')!.n)).toBe(0);
    expect(trail()).toContain('Page “Scratch” deleted for good');
  });
  it('pages are deleted for good after 30 days in Recently deleted', async () => {
    db.now = () => new Date('2026-11-01T09:00:00Z');
    const old = (await post('/api/notebook/pages', { title: 'Old' })).body.id;
    await request(app).delete(`/api/notebook/pages/${old}`);
    db.now = () => new Date('2026-11-20T09:00:00Z');
    const recent = (await post('/api/notebook/pages', { title: 'Recent' })).body.id;
    await request(app).delete(`/api/notebook/pages/${recent}`);
    expect((await get('/api/notebook/deleted')).find((p: { id: string }) => p.id === old).goesOn).toBe('2026-12-01T09:00:00.000Z');
    expect(purgeDeleted(db, new Date('2026-12-01T08:59:00Z'))).toBe(0);
    db.now = () => new Date('2026-12-02T09:00:00Z');
    expect((await get('/api/notebook/deleted')).map((p: { id: string }) => p.id)).toEqual([recent]);
    expect(trail()).toContain('1 page deleted for good after 30 days in Recently deleted');
  });
});

describe('Upgrading an existing notebook', () => {
  it('keeps existing titled pages and needs no default tab when tabs exist', async () => {
    const tab = (await post('/api/notebook/tabs', { title: 'Ideas', color: RED })).body.id;
    await post(`/api/notebook/tabs/${tab}/pages`, { title: 'Book notes', paper: 'Lined' });
    const nb = await get();
    expect(nb.tabs.map((t: T) => [t.title, t.pages.map(p => p.name)])).toEqual([['Ideas', ['Book notes']]]);
  });
  it('turns typed pages into text and drawings into a sketch box, keeping titles, paper and strokes', () => {
    // A database as it was before sketches moved into pages, with one typed page and one drawing.
    const dir = mkdtempSync(join(tmpdir(), 'compass-'));
    const file = join(dir, 'old.db');
    const raw = new DatabaseSync(file);
    MIGRATIONS.slice(0, -1).forEach(m => raw.exec(m));
    raw.exec(`PRAGMA user_version = ${MIGRATIONS.length - 1}`);
    const at = '2026-11-01T09:00:00.000Z', audit = `'${at}', 'User', '${at}', 'User'`;
    const ink = JSON.stringify([{ color: '#A8261D', width: 2, points: [[5, 5, 0.5]] }]);
    raw.exec(`INSERT INTO notebook_tab VALUES ('t1', 'Ideas', '#1E4D45', 1, ${audit});
      INSERT INTO notebook_page (id, tab_id, title, kind, paper, body, strokes, sort_order, created_at, created_by, updated_at, updated_by)
        VALUES ('p1', 't1', 'Book notes', 'Typed', 'Grid', 'Line one\nLine two', '[]', 1, ${audit}),
               ('p2', 't1', 'Steering sketch', 'Draft', 'Dotted', '', '${ink}', 2, ${audit});`);
    raw.close();
    const upgraded = new Db(file);
    try {
      const page = (id: string) => getPage(upgraded, id);
      expect(page('p1')).toMatchObject({ name: 'Book notes', paper: 'Grid', body: 'Line one\nLine two', sketches: 0, blocks: [{ type: 'text', text: 'Line one\nLine two' }] });
      const drawing = page('p2');
      expect(drawing).toMatchObject({ name: 'Steering sketch', paper: 'Dotted', sketches: 1 });
      expect(drawing.blocks).toEqual([{ type: 'sketch', id: expect.stringMatching(/^[0-9a-f]{16}$/), height: 1414, strokes: JSON.parse(ink) }, { type: 'text', text: '' }]);
      expect(upgraded.all<{ kind: string }>('SELECT DISTINCT kind FROM notebook_page')).toEqual([{ kind: 'Typed' }]);
    } finally { upgraded.close(); rmSync(dir, { recursive: true, force: true }); }
  });
});
