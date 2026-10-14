// M3 — Native calendar (F15). Entries are never written to external calendars (US-018-AC09).
// Overlaps are checked against native entries and read-only external events after every change (F17).
import type { Db, Row } from '../db.ts';
import { Check, NotFoundError, text } from '../http.ts';
import { ENTRY_CATEGORY } from '../../shared/domain.ts';
import type { CalendarEntry } from '../../shared/domain.ts';
import { isDate, isTime, shortDate } from '../../shared/dates.ts';
import { itemsBetween, overlapPairs, overlapsWith, syncConflicts } from '../calendars/conflicts.ts';

const toEntry = (r: Row): CalendarEntry => ({
  id: r.id as string, title: r.title as string, date: (r.start_at as string).slice(0, 10),
  start: (r.start_at as string).slice(11, 16), end: (r.end_at as string).slice(11, 16),
  category: r.entry_category as CalendarEntry['category'], bigRockId: r.big_rock_id as string | null, actionId: r.action_id as string | null,
  depositId: r.emotional_bank_account_deposit_id as string | null, renewalId: r.renewal_commitment_id as string | null,
  voicePlanId: r.voice_development_plan_id as string | null, overlaps: false
});

export function listEntries(db: Db, from: string, to: string) {
  if (!isDate(from) || !isDate(to)) throw new NotFoundError('Period');
  const hit = new Set(overlapPairs(itemsBetween(db, from, to)).flat().map(i => i.id));
  return db.all<Row>(`SELECT * FROM calendar_entry WHERE start_at >= ? AND start_at < ? ORDER BY start_at`, `${from}T00:00`, `${to}T24:00`)
    .map(r => ({ ...toEntry(r), overlaps: hit.has(r.id as string) }));
}

export function getEntry(db: Db, id: string) {
  const r = db.get('SELECT * FROM calendar_entry WHERE id = ?', id);
  if (!r) throw new NotFoundError('Calendar entry');
  return toEntry(r);
}

const LINKS = [
  ['bigRockId', 'big_rock_id', 'big_rock', 'Choose a Big Rock.'],
  ['actionId', 'action_id', 'action', 'Choose a task.'],
  ['depositId', 'emotional_bank_account_deposit_id', 'emotional_bank_account_deposit', 'Choose a planned deposit.'],
  ['renewalId', 'renewal_commitment_id', 'renewal_commitment', 'Choose a renewal activity.'],
  ['voicePlanId', 'voice_development_plan_id', 'voice_development_plan', 'Choose a development plan.']
] as const;

function entryValues(db: Db, body: Row) {
  const title = text(body.title);
  const c = new Check()
    .require('title', title, 'Enter a title.')
    .require('category', body.category, 'Choose a category.').oneOf('category', body.category, ENTRY_CATEGORY, 'Choose a category.');
  if (!isDate(body.date)) c.fail('date', 'Choose the date.');
  if (!isTime(body.start)) c.fail('start', 'Enter the start time.');
  if (!isTime(body.end)) c.fail('end', 'Enter the end time.');
  else if (isTime(body.start) && body.end <= body.start) c.fail('end', 'End time must be after the start time.');
  const links: Row = {};
  for (const [field, col, table, msg] of LINKS) {
    const v = text(body[field]);
    if (v && !db.get(`SELECT id FROM ${table} WHERE id = ?`, v)) c.fail(field, msg);
    links[col] = v;
  }
  c.done();
  return { title, entry_category: body.category, start_at: `${body.date}T${body.start}`, end_at: `${body.date}T${body.end}`, ...links };
}

const when = (e: { start_at: string; end_at: string }) => `${shortDate(e.start_at.slice(0, 10))} ${e.start_at.slice(11, 16)}–${e.end_at.slice(11, 16)}`;

function afterChange(db: Db, id: string, dates: string[]) {
  const sorted = [...dates].sort();
  syncConflicts(db, sorted[0], sorted[sorted.length - 1]);
  return { id, overlaps: overlapsWith(db, id) };
}

export function createEntry(db: Db, body: Row) {
  const { id, date } = db.tx(() => {
    const v = entryValues(db, body);
    const newId = db.insert('calendar_entry', v);
    db.audit('Calendar change', `“${v.title}” added on ${when(v)}`, 'F15');
    return { id: newId, date: v.start_at.slice(0, 10) };
  });
  return afterChange(db, id, [date]);
}

/**
 * Edit an entry from the form, or move/resize it from the grid (how = moved | resized | restored).
 * Grid moves send only date/start/end; the other fields are kept.
 */
export function updateEntry(db: Db, id: string, body: Row) {
  const { dates } = db.tx(() => {
    const cur = getEntry(db, id);
    const how = body.how === 'moved' || body.how === 'resized' || body.how === 'restored' ? body.how : 'edited';
    const merged = how === 'edited' ? body : {
      title: cur.title, category: cur.category, bigRockId: cur.bigRockId, actionId: cur.actionId, depositId: cur.depositId,
      renewalId: cur.renewalId, voicePlanId: cur.voicePlanId, date: body.date, start: body.start, end: body.end
    };
    const v = entryValues(db, merged);
    db.update('calendar_entry', id, v);
    db.audit('Calendar change', how === 'edited' ? `“${v.title}” edited: ${when(v)}` : `“${v.title}” ${how} to ${when(v)}`, 'F15');
    return { dates: [cur.date, v.start_at.slice(0, 10)] };
  });
  return afterChange(db, id, dates);
}
