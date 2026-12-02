// Notebook (owner request, 20 Oct 2026): coloured tabs holding typed pages or handwritten draft pages on lined, grid,
// dotted or blank paper. Unlike planner records, notebook pages and tabs can be deleted by the user (exception to D-032).
// Simpler notebook (owner request, 2 Dec 2026): there is always at least one tab; pages are created in one step and named
// by their first line until renamed; the list shows the most recently edited first; deleted pages wait 30 days in
// Recently deleted; deleting a tab moves its pages to another tab or to Recently deleted.
import type { Db, Row } from '../db.ts';
import { Check, NotFoundError, ValidationError, text } from '../http.ts';

/** Tab colours, in the Evergreen & Stone family; each works with white tab text in light and dark themes. */
export const TAB_COLORS = ['#1E4D45', '#2F6B5F', '#2F6690', '#5B4B8A', '#A8261D', '#B4652B', '#8A6D1F', '#6A5D52'] as const;
const PAPERS = ['Lined', 'Grid', 'Dotted', 'Blank'] as const;
const MAX_BODY = 200_000, MAX_BLOCKS_JSON = 2_400_000, MAX_BLOCKS = 300;
/** Sketch box height in sketch units (the box is 1000 units wide). */
export const SKETCH_MIN = 120, SKETCH_MAX = 20_000, SKETCH_DEFAULT = 400;
export const DEFAULT_TAB = 'Notes';
export const KEEP_DELETED_DAYS = 30;

// Sketches in pages (owner request, 2 Dec 2026): a page is a list of blocks, text with sketch boxes between lines.
export type Point = [number, number, number];
export interface Stroke { color: string; width: number; points: Point[] }
export const IMAGE_WIDTHS = [25, 50, 75, 100] as const;
export type Block = { type: 'text'; text: string } | { type: 'sketch'; id: string; height: number; strokes: Stroke[] }
  | { type: 'image'; id: string; imageId: string; width: (typeof IMAGE_WIDTHS)[number]; alt: string };
// Images in pages (owner request, 2 Dec 2026): PNG, JPEG, GIF or WebP up to 10 MB each, recognised by their content.
export const IMAGE_TYPES = ['image/png', 'image/jpeg', 'image/gif', 'image/webp'] as const;
export const MAX_IMAGE_BYTES = 10 * 1024 * 1024;

export interface PageSummary {
  id: string; tabId: string; title: string; name: string; preview: string; sketches: number; images: number;
  paper: (typeof PAPERS)[number]; updatedAt: string;
}
export interface Tab { id: string; title: string; color: string; pages: PageSummary[] }

/** Lines of a typed page that hold text, trimmed. */
const lines = (body: string) => body.split('\n').map(l => l.trim()).filter(Boolean);
const clip = (s: string, n: number) => (s.length > n ? `${s.slice(0, n - 1).trimEnd()}…` : s);

/** The name shown for a page: its own title, else its first line of text, else "Untitled page". */
export function pageName(r: Row) {
  const own = (r.title as string | null)?.trim();
  if (own) return own;
  const first = lines((r.body as string) ?? '')[0];
  return first ? clip(first, 80) : 'Untitled page';
}
/** A one-line preview: the first text after whatever names the page. */
function pagePreview(r: Row) {
  const ls = lines((r.body as string) ?? '');
  const rest = (r.title as string | null)?.trim() ? ls : ls.slice(1);
  return clip(rest.join(' '), 120);
}

const toSummary = (r: Row): PageSummary => ({
  id: r.id as string, tabId: r.tab_id as string, title: (r.title as string) ?? '', name: pageName(r), preview: pagePreview(r),
  sketches: Number(r.sketches ?? 0), images: Number(r.images ?? 0), paper: r.paper as PageSummary['paper'], updatedAt: r.updated_at as string
});
const SKETCHES = `(SELECT COUNT(*) FROM json_each(blocks) WHERE json_extract(value, '$.type') = 'sketch') AS sketches,
  (SELECT COUNT(*) FROM json_each(blocks) WHERE json_extract(value, '$.type') = 'image') AS images`;

/** The page's text, for names, previews and search: text blocks joined by new lines. */
const textOf = (blocks: Block[]) => blocks.filter(b => b.type === 'text').map(b => (b as { text: string }).text).join('\n');

/** Check and tidy blocks: valid shapes, neighbouring text blocks joined, and always a text block at the end to type in. */
export function cleanBlocks(input: unknown, c: Check): Block[] {
  if (!Array.isArray(input) || input.length > MAX_BLOCKS) { c.fail('blocks', 'The page could not be read.'); return []; }
  const out: Block[] = [];
  const ids = new Set<string>();
  for (const b of input as Row[]) {
    if (b?.type === 'text' && typeof b.text === 'string') {
      const last = out[out.length - 1];
      if (last?.type === 'text') last.text = `${last.text}\n${b.text}`; else out.push({ type: 'text', text: b.text });
    } else if (b?.type === 'sketch' && typeof b.id === 'string' && /^[\w-]{1,40}$/.test(b.id) && !ids.has(b.id)
      && Array.isArray(b.strokes) && b.strokes.every(s => s && typeof s === 'object' && Array.isArray((s as Row).points))) {
      ids.add(b.id);
      const h = Math.round(Number(b.height));
      out.push({ type: 'sketch', id: b.id, height: Number.isFinite(h) ? Math.min(SKETCH_MAX, Math.max(SKETCH_MIN, h)) : SKETCH_DEFAULT, strokes: b.strokes as Stroke[] });
    } else if (b?.type === 'image' && typeof b.id === 'string' && /^[\w-]{1,40}$/.test(b.id) && !ids.has(b.id) && typeof b.imageId === 'string'
      && (IMAGE_WIDTHS as readonly number[]).includes(Number(b.width))) {
      ids.add(b.id);
      out.push({ type: 'image', id: b.id, imageId: b.imageId, width: Number(b.width) as (typeof IMAGE_WIDTHS)[number],
        alt: clip(typeof b.alt === 'string' ? b.alt.trim() : '', 200) });
    } else { c.fail('blocks', 'The page could not be read.'); return []; }
  }
  if (out[out.length - 1]?.type !== 'text') out.push({ type: 'text', text: '' });
  if (textOf(out).length > MAX_BODY || JSON.stringify(out).length > MAX_BLOCKS_JSON) c.fail('blocks', 'This page is full. Continue on a new page.');
  return out;
}

/** A notebook always has a tab to write in: "Notes" is added the first time it's needed. */
export function ensureTab(db: Db): string {
  return db.tx(() => {
    const first = db.get<Row>('SELECT id FROM notebook_tab ORDER BY sort_order, created_at LIMIT 1');
    if (first) return first.id as string;
    const id = db.insert('notebook_tab', { title: DEFAULT_TAB, color: TAB_COLORS[0], sort_order: 1 });
    db.audit('Notebook change', `Tab “${DEFAULT_TAB}” added`, 'Notebook');
    return id;
  });
}

/** Tabs with their pages, most recently edited first. With q, only pages whose title or text contains q. */
export function listNotebook(db: Db, q?: unknown) {
  ensureTab(db);
  const find = typeof q === 'string' ? q.trim() : '';
  const like = `%${find.replace(/[\\%_]/g, m => `\\${m}`)}%`;
  const pages = db.all<Row>(`SELECT id, tab_id, title, paper, updated_at, substr(body, 1, 2000) AS body, ${SKETCHES} FROM notebook_page
      WHERE deleted_at IS NULL ${find ? "AND (title LIKE ? ESCAPE '\\' OR body LIKE ? ESCAPE '\\')" : ''}
      ORDER BY updated_at DESC, created_at DESC`, ...(find ? [like, like] : [])).map(toSummary);
  const tabs: Tab[] = db.all<Row>('SELECT * FROM notebook_tab ORDER BY sort_order, created_at').map(t => ({
    id: t.id as string, title: t.title as string, color: t.color as string, pages: pages.filter(p => p.tabId === t.id)
  }));
  const deletedCount = Number(db.get<Row>('SELECT COUNT(*) AS n FROM notebook_page WHERE deleted_at IS NOT NULL')!.n);
  return { tabs, deletedCount };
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

/**
 * Delete a tab. Its pages are never deleted with it: they move to the tab named by moveTo, or, without moveTo, go to
 * Recently deleted (kept under another tab, remembering this tab's name). The last tab can't be deleted.
 */
export function deleteTab(db: Db, id: string, moveTo?: unknown) {
  return db.tx(() => {
    const tab = db.get<Row>('SELECT title FROM notebook_tab WHERE id = ?', id);
    if (!tab) throw new NotFoundError('Tab');
    let others = db.all<Row>('SELECT id, title FROM notebook_tab WHERE id <> ? ORDER BY sort_order, created_at', id);
    let fresh: string | null = null;
    if (!others.length) {
      // The notebook always has a tab: deleting the only one leaves a new, empty one in its place.
      if (moveTo) throw new ValidationError({ moveTo: 'This is your only tab, so its pages can only go to Recently deleted.' });
      fresh = db.insert('notebook_tab', { title: DEFAULT_TAB, color: TAB_COLORS[0], sort_order: next(db, 'notebook_tab', '') });
      others = [{ id: fresh, title: DEFAULT_TAB }];
    }
    const target = typeof moveTo === 'string' && moveTo ? others.find(o => o.id === moveTo) : undefined;
    if (moveTo && !target) throw new ValidationError({ moveTo: 'Choose a tab to move the pages to.' });
    const live = Number(db.get<Row>('SELECT COUNT(*) AS n FROM notebook_page WHERE tab_id = ? AND deleted_at IS NULL', id)!.n);
    const home = (target ?? others[0]).id as string;
    const at = db.stamp();
    let order = next(db, 'notebook_page', 'WHERE tab_id = ?', home);
    for (const p of db.all<Row>('SELECT id, deleted_at FROM notebook_page WHERE tab_id = ? ORDER BY sort_order, created_at', id)) {
      // Pages already in Recently deleted stay there; they just need a tab that still exists.
      const values: Row = { tab_id: home, sort_order: order++ };
      if (p.deleted_at) values.deleted_from = tab.title;
      else if (!target) Object.assign(values, { deleted_at: at, deleted_from: tab.title });
      db.run(`UPDATE notebook_page SET ${Object.keys(values).map(k => `${k} = ?`).join(', ')} WHERE id = ?`, ...Object.values(values), p.id);
    }
    const n = `${live} page${live === 1 ? '' : 's'}`;
    db.run('DELETE FROM notebook_tab WHERE id = ?', id);
    db.audit('Notebook change', `Tab “${tab.title}” deleted; ${target ? `${n} moved to tab “${target.title}”` : `${n} put in Recently deleted`}${fresh ? `; new empty tab “${DEFAULT_TAB}” added` : ''}`, 'Notebook');
    return { ok: true, movedTo: target ? home : null, pages: live, newTab: fresh };
  });
}

/** Create a page in one step: untitled, on lined paper unless another paper is given, with one empty line to type on. */
export function createPage(db: Db, tabId: string | null, body: Row) {
  const title = text(body.title) ?? '';
  const paper = body.paper ?? 'Lined';
  const c = new Check().oneOf('paper', paper, PAPERS, 'Choose the paper.');
  if (title.length > 80) c.fail('title', 'Keep the title under 80 characters.');
  c.done();
  return db.tx(() => {
    const tab = tabId ?? ensureTab(db);
    if (!db.get('SELECT id FROM notebook_tab WHERE id = ?', tab)) throw new NotFoundError('Tab');
    const blocks: Block[] = [{ type: 'text', text: '' }];
    const newId = db.insert('notebook_page', { tab_id: tab, title, kind: 'Typed', paper, blocks: JSON.stringify(blocks), sort_order: next(db, 'notebook_page', 'WHERE tab_id = ?', tab) });
    db.audit('Notebook change', `Page “${title || 'Untitled'}” added`, 'Notebook');
    return newId;
  });
}

const livePage = (db: Db, id: string) => {
  const r = db.get<Row>(`SELECT *, ${SKETCHES} FROM notebook_page WHERE id = ? AND deleted_at IS NULL`, id);
  if (!r) throw new NotFoundError('Page');
  return r;
};

export function getPage(db: Db, id: string) {
  const r = livePage(db, id);
  return { ...toSummary(r), body: r.body as string, blocks: JSON.parse(r.blocks as string) as Block[] };
}

/**
 * Partial update: title, paper, blocks (the page's text and sketch boxes), or tabId (move to another tab).
 * body is a shorthand for a page of text only: it replaces the page's text when the page has no sketches.
 */
export function updatePage(db: Db, id: string, body: Row) {
  const c = new Check();
  const values: Row = {};
  if (body.title !== undefined) { const t = text(body.title) ?? ''; if (t.length > 80) c.fail('title', 'Keep the title under 80 characters.'); values.title = t; }
  if (body.paper !== undefined) { c.oneOf('paper', body.paper, PAPERS, 'Choose the paper.'); values.paper = body.paper; }
  let blocks: Block[] | null = null;
  if (body.blocks !== undefined) blocks = cleanBlocks(body.blocks, c);
  else if (body.body !== undefined) blocks = cleanBlocks([{ type: 'text', text: String(body.body ?? '') }], c);
  if (body.tabId !== undefined && !db.get('SELECT id FROM notebook_tab WHERE id = ?', body.tabId)) c.fail('tabId', 'Choose a tab.');
  c.done();
  return db.tx(() => {
    const page = livePage(db, id);
    if (blocks) {
      if (body.blocks === undefined && (Number(page.sketches) || Number(page.images))) throw new ValidationError({ body: 'This page has drawings or images. Save its blocks instead.' });
      // Every image on the page must have been added to this page.
      for (const b of blocks) if (b.type === 'image' && !db.get('SELECT id FROM notebook_image WHERE id = ? AND page_id = ?', b.imageId, id)) {
        throw new ValidationError({ blocks: 'An image on this page couldn’t be found. Add it again.' });
      }
      values.blocks = JSON.stringify(blocks); values.body = textOf(blocks);
    }
    // Autosaved text and drawing aren't audited, or the trail would fill with keystrokes; moving a page is.
    if (body.tabId !== undefined && body.tabId !== page.tab_id) {
      values.tab_id = body.tabId; values.sort_order = next(db, 'notebook_page', 'WHERE tab_id = ?', body.tabId);
      const to = db.get<Row>('SELECT title FROM notebook_tab WHERE id = ?', body.tabId)!;
      db.audit('Notebook change', `Page “${pageName({ ...page, ...values })}” moved to tab “${to.title}”`, 'Notebook');
    }
    if (Object.keys(values).length) db.update('notebook_page', id, values);
    return { updatedAt: db.stamp() };
  });
}

/** Delete puts a page in Recently deleted; it can be restored for 30 days. */
export function deletePage(db: Db, id: string) {
  db.tx(() => {
    const page = livePage(db, id);
    db.run('UPDATE notebook_page SET deleted_at = ?, deleted_from = NULL WHERE id = ?', db.stamp(), id);
    db.audit('Notebook change', `Page “${pageName(page)}” put in Recently deleted`, 'Notebook');
  });
}

const deletedPage = (db: Db, id: string) => {
  const r = db.get<Row>('SELECT * FROM notebook_page WHERE id = ? AND deleted_at IS NOT NULL', id);
  if (!r) throw new NotFoundError('Deleted page');
  return r;
};

/** Pages in Recently deleted, newest first, with the date each will be deleted for good. Overdue pages go first. */
export function listDeleted(db: Db) {
  purgeDeleted(db);
  return db.all<Row>(`SELECT p.*, t.title AS tab, (SELECT COUNT(*) FROM json_each(p.blocks) WHERE json_extract(value, '$.type') = 'sketch') AS sketches FROM notebook_page p JOIN notebook_tab t ON t.id = p.tab_id
      WHERE p.deleted_at IS NOT NULL ORDER BY p.deleted_at DESC`).map(r => ({
    id: r.id as string, name: pageName(r), sketches: Number(r.sketches), deletedAt: r.deleted_at as string,
    from: (r.deleted_from as string | null) ?? (r.tab as string),
    goesOn: new Date(Date.parse(r.deleted_at as string) + KEEP_DELETED_DAYS * 86_400_000).toISOString()
  }));
}

/** Restore a page to its tab (or, if that tab was deleted, to the tab it waited under). */
export function restorePage(db: Db, id: string) {
  return db.tx(() => {
    const page = deletedPage(db, id);
    const tab = db.get<Row>('SELECT title FROM notebook_tab WHERE id = ?', page.tab_id)!;
    // Keep updated_at: restoring isn't editing, so the page returns to its old place in the list.
    db.run('UPDATE notebook_page SET deleted_at = NULL, deleted_from = NULL WHERE id = ?', id);
    db.audit('Notebook change', `Page “${pageName(page)}” restored to tab “${tab.title}”`, 'Notebook');
    return { tabId: page.tab_id as string };
  });
}

/** Delete a page in Recently deleted for good. */
export function erasePage(db: Db, id: string) {
  db.tx(() => {
    const page = deletedPage(db, id);
    db.run('DELETE FROM notebook_image WHERE page_id = ?', id);
    db.run('DELETE FROM notebook_page WHERE id = ?', id);
    db.audit('Notebook change', `Page “${pageName(page)}” deleted for good`, 'Notebook');
  });
}

/**
 * Pages that have been in Recently deleted for 30 days are deleted for good, with their images. Images taken off a page
 * more than a day ago (so Undo still works) are deleted too. Safe to run any time.
 */
export function purgeDeleted(db: Db, now = db.now()) {
  const cutoff = new Date(now.getTime() - KEEP_DELETED_DAYS * 86_400_000).toISOString();
  const dayAgo = new Date(now.getTime() - 86_400_000).toISOString();
  return db.tx(() => {
    const due = 'SELECT id FROM notebook_page WHERE deleted_at IS NOT NULL AND deleted_at < ?';
    db.run(`DELETE FROM notebook_image WHERE page_id IN (${due})`, cutoff);
    const n = Number(db.run(`DELETE FROM notebook_page WHERE id IN (${due})`, cutoff).changes);
    if (n) db.audit('Notebook change', `${n} page${n === 1 ? '' : 's'} deleted for good after ${KEEP_DELETED_DAYS} days in Recently deleted`, 'Notebook', 'Planner');
    const loose = Number(db.run(`DELETE FROM notebook_image WHERE updated_at < ? AND NOT EXISTS (SELECT 1 FROM notebook_page p, json_each(p.blocks) j
        WHERE p.id = notebook_image.page_id AND json_extract(j.value, '$.imageId') = notebook_image.id)`, dayAgo).changes);
    if (loose) db.audit('Notebook change', `${loose} image${loose === 1 ? '' : 's'} removed from pages deleted for good`, 'Notebook', 'Planner');
    return n;
  });
}

// ---------- Images ----------
/** What a file really is, from its first bytes (never from its name or the type the browser claims). */
export function sniffImage(data: Uint8Array): (typeof IMAGE_TYPES)[number] | null {
  const at = (i: number, ...bytes: number[]) => bytes.every((b, k) => data[i + k] === b);
  if (at(0, 0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a)) return 'image/png';
  if (at(0, 0xff, 0xd8, 0xff)) return 'image/jpeg';
  if (at(0, 0x47, 0x49, 0x46, 0x38) && (data[4] === 0x37 || data[4] === 0x39) && data[5] === 0x61) return 'image/gif';
  if (at(0, 0x52, 0x49, 0x46, 0x46) && at(8, 0x57, 0x45, 0x42, 0x50)) return 'image/webp';
  return null;
}

/** Add an image to a page. The page's blocks say where it shows; until then it's kept for a day, then removed. */
export function addImage(db: Db, pageId: string, data: unknown, name: unknown) {
  if (!(data instanceof Uint8Array) || !data.length) throw new ValidationError({ image: 'Choose a PNG, JPEG, GIF or WebP picture.' });
  if (data.length > MAX_IMAGE_BYTES) throw new ValidationError({ image: 'This picture is over 10 MB. Choose a smaller one.' });
  const mime = sniffImage(data);
  if (!mime) throw new ValidationError({ image: 'This file isn’t a picture My Compass can show. Use PNG, JPEG, GIF or WebP.' });
  const label = clip((typeof name === 'string' ? name : '').trim().replace(/[\\/]/g, ' ') || 'Image', 120);
  return db.tx(() => {
    const page = livePage(db, pageId);
    const id = db.insert('notebook_image', { page_id: pageId, name: label, mime, bytes: data.length, data });
    db.audit('Notebook change', `Image “${label}” added to page “${pageName(page)}”`, 'Notebook');
    return { id, name: label, mime, bytes: data.length };
  });
}

/** An image's bytes and type, for showing it. */
export function readImage(db: Db, id: string) {
  const r = db.get<Row>('SELECT mime, name, data FROM notebook_image WHERE id = ?', id);
  if (!r) throw new NotFoundError('Image');
  return { mime: r.mime as string, name: r.name as string, data: r.data as Uint8Array };
}
