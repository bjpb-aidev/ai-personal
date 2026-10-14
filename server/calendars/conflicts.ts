// F17 — rules-based overlap detection (D-015: overlaps only). Two commitments overlap when one starts before the other ends and
// ends after the other starts; touching edges don't overlap. Overlaps between two external events aren't recorded (US-021-AC02).
import type { Db, Row } from '../db.ts';
import { shortDate } from '../../shared/dates.ts';

export interface Item { id: string; kind: 'entry' | 'ext'; title: string; startAt: string; endAt: string; source?: string; bigRockId?: string | null }

/** Native entries and current external events (all-day events excluded) that intersect [from, to]. */
export function itemsBetween(db: Db, from: string, to: string): Item[] {
  const a = `${from}T00:00`, b = `${to}T24:00`;
  const entries = db.all<Row>(`SELECT id, title, start_at, end_at, big_rock_id FROM calendar_entry WHERE start_at < ? AND end_at > ?`, b, a)
    .map(r => ({ id: r.id as string, kind: 'entry' as const, title: r.title as string, startAt: r.start_at as string, endAt: r.end_at as string, bigRockId: r.big_rock_id as string | null }));
  const ext = db.all<Row>(`SELECT e.id, e.title, e.start_at, e.end_at, c.provider FROM external_calendar_event e JOIN external_calendar_connection c ON c.id = e.connection_id
      WHERE e.is_current = 1 AND c.connection_status <> 'Disconnected' AND e.start_at < ? AND e.end_at > ? AND NOT (substr(e.start_at, 12) = '00:00' AND substr(e.end_at, 12) = '00:00')`, b, a)
    .map(r => ({ id: r.id as string, kind: 'ext' as const, title: (r.title as string) || 'Busy', startAt: r.start_at as string, endAt: r.end_at as string, source: r.provider as string }));
  return [...entries, ...ext];
}

export const overlaps = (x: Item, y: Item) => x.startAt < y.endAt && y.startAt < x.endAt && !(x.kind === 'ext' && y.kind === 'ext');

export function overlapPairs(items: Item[]): [Item, Item][] {
  const sorted = [...items].sort((x, y) => x.startAt.localeCompare(y.startAt));
  const pairs: [Item, Item][] = [];
  for (let i = 0; i < sorted.length; i++)
    for (let j = i + 1; j < sorted.length && sorted[j].startAt < sorted[i].endAt; j++)
      if (overlaps(sorted[i], sorted[j])) pairs.push([sorted[i], sorted[j]]);
  return pairs;
}

const label = (i: Item) => `“${i.title}”${i.source ? ` (${i.source === 'Microsoft Outlook' ? 'Outlook' : 'Google'})` : ''}`;
const keyOf = (x: Item, y: Item) => [x.id, y.id].sort().join('|');

/**
 * Bring ScheduleConflict records in line with the current overlaps in [from, to]: record new overlaps (audited as
 * "Conflict detected", F17) and resolve open conflicts that no longer overlap anywhere (US-021-AC06).
 */
export function syncConflicts(db: Db, from: string, to: string) {
  db.tx(() => {
    const pairs = overlapPairs(itemsBetween(db, from, to));
    const current = new Set(pairs.map(([x, y]) => keyOf(x, y)));
    for (const [x, y] of pairs) {
      const key = keyOf(x, y);
      if (db.get(`SELECT id FROM schedule_conflict WHERE pair_key = ? AND conflict_status = 'Open'`, key)) continue;
      const id = db.insert('schedule_conflict', { conflict_type: 'Overlap', detected_at: db.stamp(), conflict_status: 'Open', pair_key: key }, 'Planner');
      for (const p of [x, y]) db.insert('conflict_participant', {
        schedule_conflict_id: id, calendar_entry_id: p.kind === 'entry' ? p.id : null,
        external_calendar_event_id: p.kind === 'ext' ? p.id : null, big_rock_id: p.bigRockId ?? null
      }, 'Planner');
      db.audit('Conflict detected', `${label(x)} overlaps ${label(y)} on ${shortDate(x.startAt.slice(0, 10) > y.startAt.slice(0, 10) ? x.startAt.slice(0, 10) : y.startAt.slice(0, 10))}`, 'F17', 'Planner');
    }
    // Resolve open conflicts whose pair no longer overlaps (checked globally, not only inside the window).
    for (const c of db.all<Row>(`SELECT id, pair_key FROM schedule_conflict WHERE conflict_status = 'Open'`)) {
      if (current.has(c.pair_key as string)) continue;
      const [a, b] = (c.pair_key as string).split('|').map(id => findItem(db, id));
      if (a && b && overlaps(a, b)) continue;
      db.update('schedule_conflict', c.id as string, { conflict_status: 'Resolved' }, 'Planner');
      // A pending AI adjustment for this conflict closes: the user resolved it themselves (US-023-AC04).
      for (const r of db.all<Row>(`SELECT id, suggested_adjustment FROM adjustment_recommendation WHERE schedule_conflict_id = ? AND user_decision IS NULL AND closed_reason IS NULL`, c.id)) {
        db.update('adjustment_recommendation', r.id as string, { closed_reason: 'Moved by you' });
        db.audit('AI suggestion', `Overlap resolved by your own change; suggestion not used (${r.suggested_adjustment})`, 'F19');
      }
    }
  });
}

function findItem(db: Db, id: string): Item | null {
  const e = db.get<Row>('SELECT id, title, start_at, end_at FROM calendar_entry WHERE id = ?', id);
  if (e) return { id, kind: 'entry', title: e.title as string, startAt: e.start_at as string, endAt: e.end_at as string };
  const x = db.get<Row>(`SELECT e.id, e.title, e.start_at, e.end_at FROM external_calendar_event e JOIN external_calendar_connection c ON c.id = e.connection_id
      WHERE e.id = ? AND e.is_current = 1 AND c.connection_status <> 'Disconnected'`, id);
  return x ? { id, kind: 'ext', title: x.title as string, startAt: x.start_at as string, endAt: x.end_at as string } : null;
}

/** Titles (with source) of everything that overlaps one native entry, for the move/save toast (US-021-AC05). */
export function overlapsWith(db: Db, entryId: string): string[] {
  const e = findItem(db, entryId);
  if (!e) return [];
  const day = e.startAt.slice(0, 10);
  return itemsBetween(db, day, e.endAt.slice(0, 10)).filter(o => o.id !== e.id && overlaps(e, o)).map(o => o.source ? `${o.title} (${o.source === 'Microsoft Outlook' ? 'Outlook' : 'Google'}, read-only)` : o.title);
}

/** Open conflict count, for the Calendar legend. */
export const openConflictCount = (db: Db) => Number(db.get<Row>(`SELECT COUNT(*) AS n FROM schedule_conflict WHERE conflict_status = 'Open'`)!.n);
