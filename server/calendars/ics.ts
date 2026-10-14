// Reads a secret iCal feed (Google Calendar / Outlook "publish calendar") into event copies for a date window.
// Recurring events are expanded (RRULE, EXDATE, RECURRENCE-ID overrides) and times converted to the user's time zone.
import ICAL from 'ical.js';

export interface IcsEvent { ref: string; title: string | null; startAt: string; endAt: string; allDay: boolean }

const MAX_OCCURRENCES = 2000;

/** "YYYY-MM-DDTHH:MM" for an instant in the given IANA time zone. */
function local(d: Date, timeZone: string) {
  const p = Object.fromEntries(new Intl.DateTimeFormat('en-CA', { timeZone, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' })
    .formatToParts(d).map(x => [x.type, x.value]));
  return `${p.year}-${p.month}-${p.day}T${p.hour}:${p.minute}`;
}
const dateOnly = (t: ICAL.Time) => `${t.year}-${String(t.month).padStart(2, '0')}-${String(t.day).padStart(2, '0')}T00:00`;

export function parseIcs(text: string, from: Date, to: Date, timeZone: string): IcsEvent[] {
  const root = new ICAL.Component(ICAL.parse(text));
  for (const tz of root.getAllSubcomponents('vtimezone')) {
    const id = tz.getFirstPropertyValue('tzid');
    if (typeof id === 'string' && !ICAL.TimezoneService.has(id)) ICAL.TimezoneService.register(new ICAL.Timezone(tz));
  }
  const events = root.getAllSubcomponents('vevent').map(v => new ICAL.Event(v));
  const masters = new Map<string, ICAL.Event>();
  for (const e of events) if (!e.isRecurrenceException()) masters.set(e.uid, e);
  for (const e of events) if (e.isRecurrenceException()) masters.get(e.uid)?.relateException(e);

  const fromT = ICAL.Time.fromJSDate(from, true), toT = ICAL.Time.fromJSDate(to, true);
  const out: IcsEvent[] = [];
  const push = (ref: string, title: string | null, s: ICAL.Time, e: ICAL.Time | null) => {
    const end = e ?? s;
    if (s.isDate) out.push({ ref, title, startAt: dateOnly(s), endAt: dateOnly(end.compare(s) > 0 ? end : (() => { const n = s.clone(); n.day += 1; return n; })()), allDay: true });
    else out.push({ ref, title, startAt: local(s.toJSDate(), timeZone), endAt: local(end.toJSDate(), timeZone), allDay: false });
  };

  for (const m of masters.values()) {
    if ((m.component.getFirstPropertyValue('status') as string | null)?.toUpperCase() === 'CANCELLED') continue;
    if (!m.isRecurring()) {
      if (m.endDate.compare(fromT) > 0 && m.startDate.compare(toT) < 0) push(m.uid, m.summary || null, m.startDate, m.endDate);
      continue;
    }
    const it = m.iterator();
    let next: ICAL.Time | null, n = 0;
    while ((next = it.next()) && next.compare(toT) < 0 && n++ < MAX_OCCURRENCES) {
      const d = m.getOccurrenceDetails(next);
      if (d.endDate.compare(fromT) <= 0) continue;
      if ((d.item.component.getFirstPropertyValue('status') as string | null)?.toUpperCase() === 'CANCELLED') continue;
      push(`${m.uid}#${d.recurrenceId.toString()}`, d.item.summary || null, d.startDate, d.endDate);
    }
  }
  return out;
}

/** Fetches a feed. webcal:// is treated as https://. Throws FeedError with a status the connection maps to D-025. */
export class FeedError extends Error {
  constructor(public kind: 'auth' | 'error', message: string) { super(message); }
}

export type Fetcher = (url: string) => Promise<string>;

export const fetchFeed: Fetcher = async (url: string) => {
  const target = url.replace(/^webcal:\/\//i, 'https://');
  let res: Response;
  try {
    res = await fetch(target, { headers: { Accept: 'text/calendar' }, signal: AbortSignal.timeout(15_000) });
  } catch {
    throw new FeedError('error', 'The calendar didn’t respond. Check your connection and try again.');
  }
  if (res.status === 401 || res.status === 403 || res.status === 404 || res.status === 410)
    throw new FeedError('auth', 'The calendar link was refused. It may have been reset; copy the secret address again.');
  if (!res.ok) throw new FeedError('error', `The calendar returned an error (${res.status}).`);
  const text = await res.text();
  if (!/BEGIN:VCALENDAR/i.test(text)) throw new FeedError('error', 'That link doesn’t return a calendar. Use the secret address in iCal format.');
  return text;
};
