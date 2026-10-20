// Notebook (owner request, 20 Oct 2026): coloured tabs holding typed pages or handwritten draft pages on lined, grid,
// dotted or blank paper. Unlike planner records, notebook pages and tabs can be deleted by the user (exception to D-032).
import type { Db, Row } from '../db.ts';
import { Check, NotFoundError, text } from '../http.ts';

/** Tab colours, in the Evergreen & Stone family; each works with white tab text in light and dark themes. */
export const TAB_COLORS = ['#1E4D45', '#2F6B5F', '#2F6690', '#5B4B8A', '#A8261D', '#B4652B', '#8A6D1F', '#6A5D52'] as const;
const KINDS = ['Typed', 'Draft'] as const;
const PAPERS = ['Lined', 'Grid', 'Dotted', 'Blank'] as const;
const MAX_BODY = 200_000, MAX_STROKES = 2_000_000;

export interface PageSummary { id: string; tabId: string; title: string; kind: (typeof KINDS)[number]; paper: (typeof PAPERS)[number]; updatedAt: string }
export interface Tab { id: string; title: string; color: string; pages: PageSummary[] }

const toSummary = (r: Row): PageSummary => ({ id: r.id as string, tabId: r.tab_id as string, title: r.title as string, kind: r.kind as PageSummary['kind'], paper: r.paper as PageSummary['paper'], updatedAt: r.updated_at as string });

export function listNotebook(db: Db): Tab[] {
  const pages = db.all<Row>('SELECT id, tab_id, title, kind, paper, updated_at FROM notebook_page ORDER BY sort_order, created_at').map(toSummary);
  return db.all<Row>('SELECT * FROM notebook_tab ORDER BY sort_order, created_at').map(t => ({
    id: t.id as string, title: t.title as string, color: t.color as string, pages: pages.filter(p => p.tabId === t.id)
  }));
}

const next = (db: Db, table: string, where = '', ...p: unknown[]) => Number(db.get<Row>(`SELECT COALESCE(MAX(sort_order), 0) + 1 AS n FROM ${table} ${where}`, ...p)!.n);

export function saveTab(db: Db, body: Row, id?: string) {
  const title = text(body.title);
  const c = new Check().require('title', title, 'Name the tab.');
  if (title && title.length > 40) c.fail('title', 'Keep the tab name under 40 characters.');
  c.require('color', body.color, 'Choose a colour.').oneOf('color', body.color, TAB_COLORS, 'Choose one of the colours.');
  c.done();
  return db.tx(() => {
    if (id) {
      if (!db.get('SELECT id FROM notebook_tab WHERE id = ?', id)) throw new NotFoundError('Tab');
      db.update('notebook_tab', id, { title, color: body.color });
      db.audit('Notebook change', `Tab “${title}” renamed or recoloured`, 'Notebook');
      return id;
    }
    const newId = db.insert('notebook_tab', { title, color: body.color, sort_order: next(db, 'notebook_tab') });
    db.audit('Notebook change', `Tab “${title}” added`, 'Notebook');
    return newId;
  });
}

/** Move a tab one place left (-1) or right (+1). */
export function moveTab(db: Db, id: string, dir: number) {
  db.tx(() => {
    const tabs = db.all<Row>('SELECT id FROM notebook_tab ORDER BY sort_order, created_at').map(r => r.id as string);
    const i = tabs.indexOf(id);
    if (i < 0) throw new NotFoundError('Tab');
    const j = i + (dir < 0 ? -1 : 1);
    if (j < 0 || j >= tabs.length) return;
    [tabs[i], tabs[j]] = [tabs[j], tabs[i]];
    tabs.forEach((t, k) => db.update('notebook_tab', t, { sort_order: k + 1 }));
  });
}

export function deleteTab(db: Db, id: string) {
  db.tx(() => {
    const tab = db.get<Row>('SELECT title FROM notebook_tab WHERE id = ?', id);
    if (!tab) throw new NotFoundError('Tab');
    const pages = Number(db.get<Row>('SELECT COUNT(*) AS n FROM notebook_page WHERE tab_id = ?', id)!.n);
    db.run('DELETE FROM notebook_page WHERE tab_id = ?', id);
    db.run('DELETE FROM notebook_tab WHERE id = ?', id);
    db.audit('Notebook change', `Tab “${tab.title}” deleted with ${pages} page${pages === 1 ? '' : 's'}`, 'Notebook');
  });
}

export function createPage(db: Db, tabId: string, body: Row) {
  const title = text(body.title) ?? 'Untitled page';
  const c = new Check()
    .require('kind', body.kind, 'Choose Typed or Draft.').oneOf('kind', body.kind, KINDS, 'Choose Typed or Draft.')
    .require('paper', body.paper, 'Choose the paper.').oneOf('paper', body.paper, PAPERS, 'Choose the paper.');
  if (title.length > 80) c.fail('title', 'Keep the title under 80 characters.');
  c.done();
  return db.tx(() => {
    if (!db.get('SELECT id FROM notebook_tab WHERE id = ?', tabId)) throw new NotFoundError('Tab');
    const newId = db.insert('notebook_page', { tab_id: tabId, title, kind: body.kind, paper: body.paper, sort_order: next(db, 'notebook_page', 'WHERE tab_id = ?', tabId) });
    db.audit('Notebook change', `${body.kind} page “${title}” added`, 'Notebook');
    return newId;
  });
}

export function getPage(db: Db, id: string) {
  const r = db.get<Row>('SELECT * FROM notebook_page WHERE id = ?', id);
  if (!r) throw new NotFoundError('Page');
  return { ...toSummary(r), body: r.body as string, strokes: JSON.parse(r.strokes as string) as unknown[] };
}

/** Partial update: title, paper, body (typed pages), strokes (draft pages) or tabId (move to another tab). */
export function updatePage(db: Db, id: string, body: Row) {
  const c = new Check();
  const values: Row = {};
  if (body.title !== undefined) { const t = text(body.title) ?? 'Untitled page'; if (t.length > 80) c.fail('title', 'Keep the title under 80 characters.'); values.title = t; }
  if (body.paper !== undefined) { c.oneOf('paper', body.paper, PAPERS, 'Choose the paper.'); values.paper = body.paper; }
  if (body.body !== undefined) { const s = String(body.body ?? ''); if (s.length > MAX_BODY) c.fail('body', 'This page is full. Continue on a new page.'); values.body = s; }
  if (body.strokes !== undefined) {
    const ok = Array.isArray(body.strokes) && body.strokes.every(s => s && typeof s === 'object' && Array.isArray((s as Row).points));
    const json = JSON.stringify(body.strokes ?? []);
    if (!ok) c.fail('strokes', 'The drawing could not be read.'); else if (json.length > MAX_STROKES) c.fail('strokes', 'This page is full. Continue on a new page.');
    values.strokes = json;
  }
  if (body.tabId !== undefined && !db.get('SELECT id FROM notebook_tab WHERE id = ?', body.tabId)) c.fail('tabId', 'Choose a tab.');
  c.done();
  return db.tx(() => {
    const page = db.get<Row>('SELECT title, tab_id FROM notebook_page WHERE id = ?', id);
    if (!page) throw new NotFoundError('Page');
    // Autosaved text and drawing aren't audited, or the trail would fill with keystrokes; moving a page is.
    if (body.tabId !== undefined && body.tabId !== page.tab_id) {
      values.tab_id = body.tabId; values.sort_order = next(db, 'notebook_page', 'WHERE tab_id = ?', body.tabId);
      const to = db.get<Row>('SELECT title FROM notebook_tab WHERE id = ?', body.tabId)!;
      db.audit('Notebook change', `Page “${values.title ?? page.title}” moved to tab “${to.title}”`, 'Notebook');
    }
    if (Object.keys(values).length) db.update('notebook_page', id, values);
    return { updatedAt: db.stamp() };
  });
}

export function deletePage(db: Db, id: string) {
  db.tx(() => {
    const page = db.get<Row>('SELECT title FROM notebook_page WHERE id = ?', id);
    if (!page) throw new NotFoundError('Page');
    db.run('DELETE FROM notebook_page WHERE id = ?', id);
    db.audit('Notebook change', `Page “${page.title}” deleted`, 'Notebook');
  });
}
