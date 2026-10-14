// M3 — Native calendar (F15). Entries are never written to external calendars (US-018-AC09).
// Overlap detection here covers native entries only; external events and ScheduleConflict records arrive with Tier 3 (F16, F17).
import type { Db, Row } from '../db.ts';
import { Check, NotFoundError, text } from '../http.ts';
import { ENTRY_CATEGORY } from '../../shared/domain.ts';
import type { CalendarEntry } from '../../shared/domain.ts';
import { isDate, isTime, shortDate } from '../../shared/dates.ts';

const toEntry = (r: Row): CalendarEntry => ({
  id: r.id as string, title: r.title as string, date: (r.start_at as string).slice(0, 10),
  start: (r.start_at as string).slice(11, 16), end: (r.end_at as string).slice(11, 16),
  category: r.entry_category as CalendarEntry['category'], bigRockId: r.big_rock_id as string | null, actionId: r.action_id as string | null, overlaps: false
});

/** Native entries that overlap the given one (same day, intervals intersect). */
function overlapping(db: Db, id: string, startAt: string, endAt: string) {
  return db.all<Row>(`SELECT id, title FROM calendar_entry WHERE id <> ? AND start_at < ? AND end_at > ?`, id, endAt, startAt);
}

export function listEntries(db: Db, from: string, to: string) {
  if (!isDate(from) || !isDate(to)) throw new NotFoundError('Period');
  const rows = db.all<Row>(`SELECT * FROM calendar_entry WHERE start_at >= ? AND start_at < ? ORDER BY start_at`, `${from}T00:00`, `${to}T24:00`);
  return rows.map(r => ({ ...toEntry(r), overlaps: rows.some(o => o.id !== r.id && (o.start_at as string) < (r.end_at as string) && (o.end_at as string) > (r.start_at as string)) }));
}

export function getEntry(db: Db, id: string) {
  const r = db.get('SELECT * FROM calendar_entry WHERE id = ?', id);
  if (!r) throw new NotFoundError('Calendar entry');
  return toEntry(r);
}

function entryValues(db: Db, body: Row) {
  const title = text(body.title);
  const c = new Check()
    .require('title', title, 'Enter a title.')
    .require('category', body.category, 'Choose a category.').oneOf('category', body.category, ENTRY_CATEGORY, 'Choose a category.');
  if (!isDate(body.date)) c.fail('date', 'Choose the date.');
  if (!isTime(body.start)) c.fail('start', 'Enter the start time.');
  if (!isTime(body.end)) c.fail('end', 'Enter the end time.');
  else if (isTime(body.start) && body.end <= body.start) c.fail('end', 'End time must be after the start time.');
  if (text(body.bigRockId) && !db.get('SELECT id FROM big_rock WHERE id = ?', body.bigRockId)) c.fail('bigRockId', 'Choose a Big Rock.');
  if (text(body.actionId) && !db.get('SELECT id FROM action WHERE id = ?', body.actionId)) c.fail('actionId', 'Choose a task.');
  c.done();
  return {
    title, entry_category: body.category, start_at: `${body.date}T${body.start}`, end_at: `${body.date}T${body.end}`,
    big_rock_id: text(body.bigRockId), action_id: text(body.actionId)
  };
}

const when = (e: { start_at: string; end_at: string }) => `${shortDate(e.start_at.slice(0, 10))} ${e.start_at.slice(11, 16)}–${e.end_at.slice(11, 16)}`;

export function createEntry(db: Db, body: Row) {
  return db.tx(() => {
    const v = entryValues(db, body);
    const id = db.insert('calendar_entry', v);
    db.audit('Calendar change', `“${v.title}” added on ${when(v)}`, 'F15');
    return { id, overlaps: overlapping(db, id, v.start_at, v.end_at).map(o => o.title as string) };
  });
}

/**
 * Edit an entry from the form, or move/resize it from the grid (how = moved | resized | restored).
 * Grid moves send only date/start/end; the other fields are kept.
 */
export function updateEntry(db: Db, id: string, body: Row) {
  return db.tx(() => {
    const cur = getEntry(db, id);
    const how = body.how === 'moved' || body.how === 'resized' || body.how === 'restored' ? body.how : 'edited';
    const merged = how === 'edited' ? body : { title: cur.title, category: cur.category, bigRockId: cur.bigRockId, actionId: cur.actionId, date: body.date, start: body.start, end: body.end };
    const v = entryValues(db, merged);
    db.update('calendar_entry', id, v);
    db.audit('Calendar change', how === 'edited' ? `“${v.title}” edited: ${when(v)}` : `“${v.title}” ${how} to ${when(v)}`, 'F15');
    return { id, overlaps: overlapping(db, id, v.start_at, v.end_at).map(o => o.title as string) };
  });
}
