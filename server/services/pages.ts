// Planner gaps: Daily Tracker, handwritten day pages and the monthly calendar grid (owner request, 20 Oct 2026).
import type { Db, Row } from '../db.ts';
import { Check, NotFoundError, text } from '../http.ts';
import { addDays, addMonths, isDate } from '../../shared/dates.ts';
import { listEntries } from './calendar.ts';
import { listExternal } from '../calendars/service.ts';
import { depositsBetween } from './relationships.ts';

// ---------- Daily Tracker ----------
const KINDS = ['Yes/No', 'Number', 'Text'] as const;
export interface Tracker { id: string; name: string; kind: (typeof KINDS)[number]; unit: string | null; active: boolean }
const toTracker = (r: Row): Tracker => ({ id: r.id as string, name: r.name as string, kind: r.kind as Tracker['kind'], unit: r.unit as string | null, active: !!r.is_active });

export const listTrackers = (db: Db) => db.all('SELECT * FROM tracker ORDER BY is_active DESC, sort_order, created_at').map(toTracker);

export function saveTracker(db: Db, body: Row, id?: string) {
  const name = text(body.name);
  const c = new Check().require('name', name, 'Name what you want to track.');
  if (!id || body.kind !== undefined) c.require('kind', body.kind, 'Choose how to record it.').oneOf('kind', body.kind, KINDS, 'Choose how to record it.');
  c.done();
  return db.tx(() => {
    if (id) {
      if (!db.get('SELECT id FROM tracker WHERE id = ?', id)) throw new NotFoundError('Tracker');
      const values: Row = { name, unit: text(body.unit) };
      if (body.active !== undefined) values.is_active = body.active ? 1 : 0;
      db.update('tracker', id, values);
      return id;
    }
    const next = Number(db.get<Row>('SELECT COALESCE(MAX(sort_order), 0) + 1 AS n FROM tracker')!.n);
    return db.insert('tracker', { name, kind: body.kind, unit: text(body.unit), sort_order: next, is_active: 1 });
  });
}

/** The active trackers with this day's values (and any inactive tracker that has a value that day, so history stays visible). */
export function trackersForDay(db: Db, date: string) {
  if (!isDate(date)) throw new NotFoundError('Day');
  const values = new Map(db.all<Row>('SELECT tracker_id, value FROM tracker_entry WHERE entry_date = ?', date).map(r => [r.tracker_id as string, r.value as string]));
  return listTrackers(db).filter(t => t.active || values.has(t.id)).map(t => ({ ...t, value: values.get(t.id) ?? null }));
}

/** Record (or clear, with an empty value) one tracker's value for a day. */
export function setTrackerValue(db: Db, date: string, trackerId: string, body: Row) {
  const t = db.get<Row>('SELECT * FROM tracker WHERE id = ?', trackerId);
  if (!t) throw new NotFoundError('Tracker');
  const raw = body.value === null || body.value === undefined ? '' : String(body.value).trim();
  const c = new Check();
  if (!isDate(date)) c.fail('value', 'Choose the day.');
  if (raw && t.kind === 'Yes/No' && raw !== 'Yes' && raw !== 'No') c.fail('value', 'Choose Yes or No.');
  if (raw && t.kind === 'Number' && !Number.isFinite(Number(raw))) c.fail('value', 'Enter a number.');
  if (raw.length > 200) c.fail('value', 'Keep it under 200 characters.');
  c.done();
  return db.tx(() => {
    const cur = db.get<Row>('SELECT id FROM tracker_entry WHERE tracker_id = ? AND entry_date = ?', trackerId, date);
    if (!raw) { if (cur) db.run('DELETE FROM tracker_entry WHERE id = ?', cur.id); return; }
    if (cur) db.update('tracker_entry', cur.id as string, { value: raw });
    else db.insert('tracker_entry', { tracker_id: trackerId, entry_date: date, value: raw });
  });
}

// ---------- Handwritten page ----------
const MAX_INK_BYTES = 2_000_000;
export function getInk(db: Db, date: string) {
  if (!isDate(date)) throw new NotFoundError('Day');
  const r = db.get<Row>('SELECT strokes, updated_at FROM ink_page WHERE page_date = ?', date);
  return { date, strokes: r ? JSON.parse(r.strokes as string) : [], savedAt: (r?.updated_at as string) ?? null };
}

/** Strokes: [{ color, width, points: [[x, y, pressure], ...] }] in page coordinates (1000 wide). */
export function saveInk(db: Db, date: string, body: Row) {
  const strokes = body.strokes;
  const c = new Check();
  if (!isDate(date)) c.fail('strokes', 'Choose the day.');
  if (!Array.isArray(strokes) || !strokes.every(s => s && typeof s === 'object' && Array.isArray((s as Row).points))) c.fail('strokes', 'The page could not be read.');
  const json = JSON.stringify(strokes ?? []);
  if (json.length > MAX_INK_BYTES) c.fail('strokes', 'This page is full. Clear some writing or continue on another day.');
  c.done();
  return db.tx(() => {
    const cur = db.get<Row>('SELECT id FROM ink_page WHERE page_date = ?', date);
    if (cur) db.update('ink_page', cur.id as string, { strokes: json });
    else db.insert('ink_page', { page_date: date, strokes: json });
  });
}

// ---------- Monthly calendar grid ----------
/** Everything dated in the month, grouped by day, for the 7-column month view. */
export function monthGrid(db: Db, month: string) {
  if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(month)) throw new NotFoundError('Month');
  const from = `${month}-01`, to = addDays(addMonths(from, 1), -1);
  const days: Record<string, { items: { kind: string; title: string; time?: string }[]; outcome: string | null; reviewed: boolean; ink: boolean }> = {};
  const day = (d: string) => (days[d] ??= { items: [], outcome: null, reviewed: false, ink: false });
  for (const p of db.all<Row>(`SELECT d.plan_date, d.main_outcome, EXISTS (SELECT 1 FROM daily_review r WHERE r.daily_plan_id = d.id) AS reviewed
      FROM daily_plan d WHERE d.plan_date BETWEEN ? AND ?`, from, to)) Object.assign(day(p.plan_date as string), { outcome: (p.main_outcome as string) || null, reviewed: !!p.reviewed });
  for (const i of db.all<Row>(`SELECT i.item_type, i.description, i.item_date FROM monthly_item i JOIN monthly_overview m ON m.id = i.monthly_overview_id
      WHERE m.month = ? AND i.item_date IS NOT NULL`, month)) day(i.item_date as string).items.push({ kind: i.item_type as string, title: i.description as string });
  for (const e of listEntries(db, from, to)) day(e.date).items.push({ kind: e.category === 'Big Rock' ? 'Big Rock' : 'Entry', title: e.title, time: e.start });
  for (const x of listExternal(db, from, to)) day(x.date).items.push({ kind: 'External', title: x.title, time: x.allDay ? undefined : x.start });
  for (const d of depositsBetween(db, from, to)) day(d.date).items.push({ kind: 'Deposit', title: `${d.personName}: ${d.description}` });
  for (const r of db.all<Row>(`SELECT planned_date, planned_time, activity FROM renewal_commitment WHERE planned_date BETWEEN ? AND ?`, from, to))
    day(r.planned_date as string).items.push({ kind: 'Renewal', title: r.activity as string, time: (r.planned_time as string) ?? undefined });
  for (const k of db.all<Row>('SELECT page_date FROM ink_page WHERE page_date BETWEEN ? AND ? AND strokes <> ?', from, to, '[]')) day(k.page_date as string).ink = true;
  for (const d of Object.values(days)) d.items.sort((a, b) => (a.time ?? '').localeCompare(b.time ?? ''));
  return { month, days };
}
