// Planner gaps: Daily Tracker, handwritten day pages and the monthly calendar grid (owner request, 20 Oct 2026).
import type { Db, Row } from '../db.ts';
import { Check, NotFoundError, text } from '../http.ts';
import { addDays, addMonths, isDate, monthLabel, toMin, weekStartOf } from '../../shared/dates.ts';
import { ENTRY_CATEGORY } from '../../shared/domain.ts';
import { plannerUser } from '../context.ts';
import { ensureOverview } from './planning.ts';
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
/** src shades the item by where it comes from (25 Nov 2026): Outlook blue, Google orange, My Compass green. */
export interface GridItem { kind: string; cat: string; title: string; time?: string; end?: string; readOnly?: boolean; src: 'outlook' | 'google' | 'compass' }
export interface GridDay { items: GridItem[]; outcome: string | null; reviewed: boolean; ink: boolean; tasks: { done: number; total: number } }

/** Category key for the month view's colour dots and filters (owner request, 27 Oct 2026). */
const ENTRY_CAT: Record<string, string> = { 'Big Rock': 'bigrock', 'Focused work': 'focus', 'Relationship activity': 'relationship', 'Renewal activity': 'renewal', 'Personal commitment': 'personal' };

/** Everything dated in the month, grouped by day, for the 7-column month view. */
export function monthGrid(db: Db, month: string) {
  if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(month)) throw new NotFoundError('Month');
  const from = `${month}-01`, to = addDays(addMonths(from, 1), -1);
  const days: Record<string, GridDay> = {};
  const day = (d: string) => (days[d] ??= { items: [], outcome: null, reviewed: false, ink: false, tasks: { done: 0, total: 0 } });
  for (const p of db.all<Row>(`SELECT d.plan_date, d.main_outcome, EXISTS (SELECT 1 FROM daily_review r WHERE r.daily_plan_id = d.id) AS reviewed,
      (SELECT COUNT(*) FROM action a WHERE a.daily_plan_id = d.id AND a.status NOT IN ('Removed')) AS total,
      (SELECT COUNT(*) FROM action a WHERE a.daily_plan_id = d.id AND a.status = 'Completed') AS done
      FROM daily_plan d WHERE d.plan_date BETWEEN ? AND ?`, from, to))
    Object.assign(day(p.plan_date as string), { outcome: (p.main_outcome as string) || null, reviewed: !!p.reviewed, tasks: { done: Number(p.done), total: Number(p.total) } });
  for (const i of db.all<Row>(`SELECT i.item_type, i.description, i.item_date FROM monthly_item i JOIN monthly_overview m ON m.id = i.monthly_overview_id
      WHERE m.month = ? AND i.item_date IS NOT NULL`, month))
    day(i.item_date as string).items.push({ kind: i.item_type as string, cat: i.item_type === 'Milestone' ? 'milestone' : 'commitment', title: i.description as string, src: 'compass' });
  for (const e of listEntries(db, from, to)) day(e.date).items.push({ kind: e.category, cat: ENTRY_CAT[e.category] ?? 'focus', title: e.title, time: e.start, end: e.end, src: 'compass' });
  for (const x of listExternal(db, from, to)) day(x.date).items.push({ kind: `External (${x.source})`, cat: 'external', title: x.title, time: x.allDay ? undefined : x.start, end: x.allDay ? undefined : x.end, readOnly: true, src: x.source === 'Microsoft Outlook' ? 'outlook' : 'google' });
  for (const d of depositsBetween(db, from, to)) day(d.date).items.push({ kind: 'Deposit', cat: 'deposit', title: `${d.personName}: ${d.description}`, src: 'compass' });
  for (const r of db.all<Row>(`SELECT planned_date, planned_time, activity FROM renewal_commitment WHERE planned_date BETWEEN ? AND ?`, from, to))
    day(r.planned_date as string).items.push({ kind: 'Renewal activity', cat: 'renewal', title: r.activity as string, time: (r.planned_time as string) ?? undefined, src: 'compass' });
  for (const k of db.all<Row>('SELECT page_date FROM ink_page WHERE page_date BETWEEN ? AND ? AND strokes <> ?', from, to, '[]')) day(k.page_date as string).ink = true;
  for (const d of Object.values(days)) d.items.sort((a, b) => (a.time ?? '').localeCompare(b.time ?? ''));
  return { month, days };
}

// ---------- Month summary: focus, top priorities with progress, time booked (owner request, 27 Oct 2026) ----------
const minutes = (start: string, end: string) => { const s = toMin(start), e = toMin(end === '24:00' ? '23:59' : end) + (end === '24:00' ? 1 : 0); return e > s ? e - s : 0; };

export function monthSummary(db: Db, month: string) {
  if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(month)) throw new NotFoundError('Month');
  const from = `${month}-01`, to = addDays(addMonths(from, 1), -1);
  const ov = db.get<Row>('SELECT monthly_focus FROM monthly_overview WHERE month = ?', month);
  const weekFrom = weekStartOf(from, plannerUser(db).weekStartDay);

  // Progress of each active goal from the work linked to it this month: tasks (directly, or through a Big Rock of the goal)
  // and the goal's Big Rocks in weeks that touch the month. Removed tasks and dropped Big Rocks don't count.
  const goals = db.all<Row>(`SELECT g.id, g.desired_outcome, r.name AS role FROM goal g JOIN role r ON r.id = g.role_id WHERE g.status = 'Active' ORDER BY g.created_at`);
  const priorities = goals.map(g => {
    const tasks = db.get<Row>(`SELECT COUNT(*) AS total, SUM(a.status = 'Completed') AS done FROM action a
        LEFT JOIN daily_plan d ON d.id = a.daily_plan_id LEFT JOIN monthly_overview m ON m.id = a.monthly_overview_id
        WHERE a.status <> 'Removed' AND (d.plan_date BETWEEN ? AND ? OR m.month = ?) AND (
          EXISTS (SELECT 1 FROM action_link l WHERE l.action_id = a.id AND l.goal_id = ?)
          OR EXISTS (SELECT 1 FROM action_link l JOIN big_rock b ON b.id = l.big_rock_id WHERE l.action_id = a.id AND b.goal_id = ?)
          OR EXISTS (SELECT 1 FROM big_rock b WHERE b.id = a.big_rock_id AND b.goal_id = ?))`, from, to, month, g.id, g.id, g.id)!;
    const rocks = db.get<Row>(`SELECT COUNT(*) AS total, SUM(b.status = 'Completed') AS done FROM big_rock b JOIN weekly_plan w ON w.id = b.weekly_plan_id
        WHERE b.goal_id = ? AND b.status <> 'Dropped' AND w.week_start BETWEEN ? AND ?`, g.id, weekFrom, to)!;
    const total = Number(tasks.total) + Number(rocks.total), done = Number(tasks.done ?? 0) + Number(rocks.done ?? 0);
    return { id: g.id as string, outcome: g.desired_outcome as string, role: g.role as string, done, total, percent: total ? Math.round(done / total * 100) : null };
  }).sort((a, b) => b.total - a.total);
  const outcomes = db.all<Row>(`SELECT i.id, i.description, r.name AS role FROM monthly_item i JOIN monthly_overview m ON m.id = i.monthly_overview_id
      LEFT JOIN role r ON r.id = i.role_id WHERE m.month = ? AND i.item_type = 'Monthly outcome' ORDER BY i.created_at`, month)
    .map(o => ({ id: o.id as string, description: o.description as string, role: (o.role as string) ?? null }));

  // Time booked: hours in your own calendar by category, external hours separately, and native hours by role.
  const byCat = new Map<string, number>(); const byRole = new Map<string, number>();
  const roleOf = db.raw.prepare(`SELECT COALESCE(
      (SELECT b.role_id FROM big_rock b WHERE b.id = e.big_rock_id),
      (SELECT b.role_id FROM action a JOIN big_rock b ON b.id = a.big_rock_id WHERE a.id = e.action_id),
      (SELECT COALESCE(l.role_id, g.role_id, b.role_id) FROM action_link l LEFT JOIN goal g ON g.id = l.goal_id LEFT JOIN big_rock b ON b.id = l.big_rock_id
         WHERE l.action_id = e.action_id AND COALESCE(l.role_id, g.role_id, b.role_id) IS NOT NULL ORDER BY l.created_at LIMIT 1)) AS role_id
      FROM calendar_entry e WHERE e.id = ?`);
  const roleName = new Map(db.all<Row>('SELECT id, name FROM role').map(r => [r.id as string, r.name as string]));
  for (const e of listEntries(db, from, to)) {
    const m = minutes(e.start, e.end); if (!m) continue;
    byCat.set(e.category, (byCat.get(e.category) ?? 0) + m);
    const rid = (roleOf.get(e.id) as Row | undefined)?.role_id as string | null;
    const name = rid ? roleName.get(rid) ?? 'No role' : 'No role';
    byRole.set(name, (byRole.get(name) ?? 0) + m);
  }
  let external = 0;
  for (const x of listExternal(db, from, to)) if (!x.allDay && x.date >= from && x.date <= to) external += minutes(x.start, x.end);
  const hrs = (m: number) => Math.round(m / 6) / 10;
  const own = [...byCat.values()].reduce((a, b) => a + b, 0);
  return {
    month, focus: (ov?.monthly_focus as string | null) ?? null, priorities, outcomes,
    time: {
      ownHours: hrs(own), externalHours: hrs(external),
      byCategory: ENTRY_CATEGORY.map(c => ({ category: c, cat: ENTRY_CAT[c], hours: hrs(byCat.get(c) ?? 0) })).filter(x => x.hours > 0),
      byRole: [...byRole.entries()].map(([role, m]) => ({ role, hours: hrs(m) })).sort((a, b) => (a.role === 'No role' ? 1 : 0) - (b.role === 'No role' ? 1 : 0) || b.hours - a.hours)
    }
  };
}

/** The month's focus statement; empty clears it. */
export function saveMonthFocus(db: Db, month: string, body: Row) {
  if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(month)) throw new NotFoundError('Month');
  const focus = text(body.focus);
  if (focus && focus.length > 500) new Check().fail('focus', 'Keep the focus under 500 characters.').done();
  return db.tx(() => {
    db.update('monthly_overview', ensureOverview(db, month), { monthly_focus: focus });
    db.audit('Plan change', focus ? `Focus for ${monthLabel(month)} set` : `Focus for ${monthLabel(month)} cleared`, 'F06');
    return { focus };
  });
}
