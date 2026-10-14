// F16 — read-only external calendars via secret iCal links (D-038 decision, 14 Oct 2026). Events are retrieved when Calendar
// or Today opens or planning starts; there is no background refresh (D-014). Nothing is ever written to the provider.
import type { Db, Row } from '../db.ts';
import { Check, NotFoundError, text } from '../http.ts';
import { plannerUser, today } from '../context.ts';
import { decrypt, encrypt } from '../secrets.ts';
import { FeedError, parseIcs } from './ics.ts';
import type { Fetcher } from './ics.ts';
import { syncConflicts, itemsBetween, overlapPairs } from './conflicts.ts';
import { PROVIDER } from '../../shared/domain.ts';
import type { Connection, ExternalEvent, Provider } from '../../shared/domain.ts';
import { addDays, isDate } from '../../shared/dates.ts';

/** Retrieval window around today. */
export const WINDOW = { before: 14, after: 56 };
/** Opening several pages in a row shouldn't hit the provider each time. */
const MIN_INTERVAL_MS = 2 * 60_000;
const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

const toConnection = (r: Row): Connection => ({
  id: r.id as string, provider: r.provider as Provider, account: r.account_identifier as string, calendarName: r.calendar_name as string | null,
  status: r.connection_status as Connection['status'], lastRefreshedAt: r.last_refreshed_at as string | null, lastError: r.last_error as string | null,
  hasCredential: !!r.credential, eventCount: Number(r.events ?? 0)
});

export const listConnections = (db: Db) => db.all<Row>(`SELECT c.*, (SELECT COUNT(*) FROM external_calendar_event e WHERE e.connection_id = c.id AND e.is_current = 1) AS events
    FROM external_calendar_connection c ORDER BY c.created_at`).map(toConnection);

function window(db: Db) {
  const t = today(db);
  return { from: addDays(t, -WINDOW.before), to: addDays(t, WINDOW.after) };
}
const instant = (d: string) => new Date(d + 'T00:00:00Z');

function validate(db: Db, body: Row, id?: string) {
  const c = new Check()
    .require('provider', body.provider, 'Choose the provider.').oneOf('provider', body.provider, PROVIDER, 'Choose Google Calendar or Microsoft Outlook.');
  const account = text(body.account);
  if (!account || !EMAIL.test(account)) c.fail('account', 'Enter the calendar account’s email address.');
  const url = text(body.url);
  const existing = id ? db.get<Row>('SELECT credential FROM external_calendar_connection WHERE id = ?', id) : undefined;
  if (id && !existing) throw new NotFoundError('Connection');
  if (!url && !existing?.credential) c.fail('url', 'Paste the calendar’s secret address in iCal format.');
  else if (url && !/^(https|webcal):\/\/\S+$/i.test(url)) c.fail('url', 'The secret address starts with https:// or webcal://.');
  c.done();
  return { provider: body.provider as Provider, account: account!, calendarName: text(body.calendarName), url: url ?? decrypt(existing!.credential as string) };
}

/** Test Configuration (SCR-022): reads the feed without saving anything. */
export async function testConnection(db: Db, fetcher: Fetcher, body: Row, id?: string) {
  const v = validate(db, body, id);
  const w = window(db);
  try {
    const events = parseIcs(await fetcher(v.url), instant(w.from), instant(w.to), plannerUser(db).timeZone);
    return { ok: true as const, events: events.length, message: `Test passed: ${events.length} event${events.length === 1 ? '' : 's'} found in the next ${WINDOW.after} days.` };
  } catch (e) {
    return { ok: false as const, events: 0, message: e instanceof FeedError ? e.message : 'That link didn’t return a readable calendar. Use the secret address in iCal format.' };
  }
}

/** Save after a passing test: the link is stored encrypted and events are retrieved straight away. */
export async function saveConnection(db: Db, fetcher: Fetcher, body: Row, id?: string) {
  const v = validate(db, body, id);
  const test = await testConnection(db, fetcher, body, id);
  if (!test.ok) new Check().fail('url', test.message).done();
  const values = { provider: v.provider, account_identifier: v.account, calendar_name: v.calendarName, credential: encrypt(v.url), connection_status: 'Connected', last_error: null };
  const connId = db.tx(() => {
    const out = id ? (db.update('external_calendar_connection', id, values), id) : db.insert('external_calendar_connection', values);
    db.audit('Connection saved', `${v.provider} connected read-only for ${v.account}`, 'F16');
    return out;
  });
  await retrieve(db, fetcher, { force: true, only: connId });
  return { id: connId };
}

/** Disconnect keeps the retrieved copies (D-017) and removes the link (US-019-AC08). */
export function disconnect(db: Db, id: string) {
  db.tx(() => {
    const r = db.get<Row>('SELECT provider, account_identifier FROM external_calendar_connection WHERE id = ?', id);
    if (!r) throw new NotFoundError('Connection');
    db.update('external_calendar_connection', id, { connection_status: 'Disconnected', credential: null });
    db.audit('Connection saved', `${r.provider} disconnected for ${r.account_identifier}; earlier copies kept`, 'F16');
  });
  const w = window(db);
  syncConflicts(db, w.from, w.to);
}

/**
 * Retrieve events from every usable connection (US-020). Failures never block planning: the last stored copies stay visible
 * and the connection shows Needs re-authorisation or Error (D-025).
 */
export async function retrieve(db: Db, fetcher: Fetcher, opts: { force?: boolean; only?: string } = {}) {
  const w = window(db);
  const tz = plannerUser(db).timeZone;
  const conns = db.all<Row>(`SELECT * FROM external_calendar_connection WHERE connection_status <> 'Disconnected' AND credential IS NOT NULL`)
    .filter(c => !opts.only || c.id === opts.only)
    .filter(c => opts.force || !c.last_refreshed_at || Date.now() - Date.parse(c.last_refreshed_at as string) > MIN_INTERVAL_MS);
  for (const c of conns) {
    try {
      const events = parseIcs(await fetcher(decrypt(c.credential as string)), instant(w.from), instant(w.to), tz);
      db.tx(() => {
        const at = db.stamp();
        const seen = new Set<string>();
        for (const e of events) {
          seen.add(e.ref);
          const cur = db.get<Row>('SELECT id FROM external_calendar_event WHERE connection_id = ? AND provider_event_reference = ?', c.id, e.ref);
          const values = { title: e.title, start_at: e.startAt, end_at: e.endAt, retrieved_at: at, is_current: 1 };
          if (cur) db.update('external_calendar_event', cur.id as string, values, 'Planner');
          else db.insert('external_calendar_event', { connection_id: c.id, provider_event_reference: e.ref, ...values }, 'Planner');
        }
        // Events in the window that the feed no longer has: keep the copy, stop showing it.
        for (const old of db.all<Row>(`SELECT id, provider_event_reference FROM external_calendar_event WHERE connection_id = ? AND is_current = 1 AND start_at >= ? AND start_at < ?`, c.id, `${w.from}T00:00`, `${w.to}T24:00`))
          if (!seen.has(old.provider_event_reference as string)) db.update('external_calendar_event', old.id as string, { is_current: 0 }, 'Planner');
        db.update('external_calendar_connection', c.id as string, { connection_status: 'Connected', last_refreshed_at: at, last_error: null }, 'Planner');
        db.audit('External event copy', `${events.length} event${events.length === 1 ? '' : 's'} retrieved from ${c.provider}`, 'F16', 'Planner');
      });
    } catch (e) {
      const status = e instanceof FeedError && e.kind === 'auth' ? 'Needs re-authorisation' : 'Error';
      db.tx(() => {
        db.update('external_calendar_connection', c.id as string, { connection_status: status, last_error: e instanceof FeedError ? e.message : 'The calendar couldn’t be read.' }, 'Planner');
        db.audit('External event copy', `${c.provider} retrieval failed: ${status}`, 'F16', 'Planner');
      });
      console.error(`[calendars] retrieval failed for a ${c.provider} connection (${status})`); // no URL or event content logged
    }
  }
  syncConflicts(db, w.from, w.to);
  return { connections: listConnections(db) };
}

/** External events for display, with their overlap flag (US-020-AC03, US-021-AC04). */
export function listExternal(db: Db, from: string, to: string): ExternalEvent[] {
  if (!isDate(from) || !isDate(to)) throw new NotFoundError('Period');
  const items = itemsBetween(db, from, to);
  const hit = new Set(overlapPairs(items).flat().map(i => i.id));
  return db.all<Row>(`SELECT e.*, c.provider FROM external_calendar_event e JOIN external_calendar_connection c ON c.id = e.connection_id
      WHERE e.is_current = 1 AND c.connection_status <> 'Disconnected' AND e.start_at < ? AND e.end_at > ? ORDER BY e.start_at`, `${to}T24:00`, `${from}T00:00`)
    .map(r => {
      const s = r.start_at as string, e = r.end_at as string;
      return { id: r.id as string, title: (r.title as string) || 'Busy', date: s.slice(0, 10), start: s.slice(11, 16), end: e.slice(0, 10) > s.slice(0, 10) && e.slice(11, 16) === '00:00' ? '24:00' : e.slice(11, 16),
        source: r.provider as Provider, overlaps: hit.has(r.id as string), allDay: s.slice(11, 16) === '00:00' && e.slice(11, 16) === '00:00' && e > s };
    });
}
