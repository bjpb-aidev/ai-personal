// Date helpers shared by server and client. Dates are ISO "YYYY-MM-DD" strings in the user's time zone;
// times are "HH:MM". Week start day and time zone are user settings until D-036 is decided (default Monday, Asia/Singapore).

export const DAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
export const FULLDAY = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
export const MON = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
export const FULLMON = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];

const parse = (s: string) => new Date(s + 'T00:00:00');
export const iso = (x: Date) => `${x.getFullYear()}-${String(x.getMonth() + 1).padStart(2, '0')}-${String(x.getDate()).padStart(2, '0')}`;

/** Today's date in the given IANA time zone. */
export function todayIn(timeZone: string, now = new Date()): string {
  return new Intl.DateTimeFormat('en-CA', { timeZone, year: 'numeric', month: '2-digit', day: '2-digit' }).format(now);
}
/** Current time "HH:MM" in the given time zone. */
export function timeIn(timeZone: string, now = new Date()): string {
  return new Intl.DateTimeFormat('en-GB', { timeZone, hour: '2-digit', minute: '2-digit', hour12: false }).format(now);
}

export const addDays = (s: string, n: number) => { const x = parse(s); x.setDate(x.getDate() + n); return iso(x); };
export const addMonths = (s: string, n: number) => { const x = parse(s); x.setDate(1); x.setMonth(x.getMonth() + n); return iso(x); };
/** First day of the planning week containing s. weekStartDay: 0 = Sunday, 1 = Monday. */
export const weekStartOf = (s: string, weekStartDay = 1) => { const x = parse(s); x.setDate(x.getDate() - ((x.getDay() - weekStartDay + 7) % 7)); return iso(x); };
export const monthOf = (s: string) => s.slice(0, 7);
/** Whole days from a to b (b later gives a positive number). */
export const daysBetween = (a: string, b: string) => Math.round((parse(b).getTime() - parse(a).getTime()) / 864e5);
export const isoWeek = (s: string) => {
  const x = parse(s); x.setDate(x.getDate() + 3 - ((x.getDay() + 6) % 7));
  const w1 = new Date(x.getFullYear(), 0, 4);
  return 1 + Math.round(((x.getTime() - w1.getTime()) / 864e5 - 3 + ((w1.getDay() + 6) % 7)) / 7);
};
export const dayOfYear = (s: string) => { const x = parse(s); return Math.round((x.getTime() - new Date(x.getFullYear(), 0, 1).getTime()) / 864e5) + 1; };
export const daysInYear = (s: string) => { const y = parse(s).getFullYear(); return (y % 4 === 0 && y % 100 !== 0) || y % 400 === 0 ? 366 : 365; };
export const weekday = (s: string) => parse(s).getDay();

/** "Thu 15 Oct" (US-008-AC06). */
export const shortDate = (s: string | null | undefined) => { if (!s) return ''; const x = parse(s); return `${DAYS[x.getDay()]} ${x.getDate()} ${MON[x.getMonth()]}`; };
/** "Thursday 15 October 2026". */
export const longDate = (s: string) => { const x = parse(s); return `${FULLDAY[x.getDay()]} ${x.getDate()} ${FULLMON[x.getMonth()]} ${x.getFullYear()}`; };
/** "October 2026" from "2026-10" or a full date. */
export const monthLabel = (s: string) => { const x = parse(s.length === 7 ? s + '-01' : s); return `${FULLMON[x.getMonth()]} ${x.getFullYear()}`; };
/** "12–18 October 2026" or "28 Sep – 4 Oct 2026". */
export const weekRange = (start: string) => {
  const a = parse(start), b = parse(addDays(start, 6));
  return a.getMonth() === b.getMonth()
    ? `${a.getDate()}–${b.getDate()} ${FULLMON[b.getMonth()]} ${b.getFullYear()}`
    : `${a.getDate()} ${MON[a.getMonth()]} – ${b.getDate()} ${MON[b.getMonth()]} ${b.getFullYear()}`;
};

/** Minutes since midnight for "HH:MM". */
export const toMin = (t: string) => Number(t.slice(0, 2)) * 60 + Number(t.slice(3, 5));
export const fromMin = (m: number) => `${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`;
export const isDate = (s: unknown): s is string => typeof s === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(s) && !Number.isNaN(parse(s).getTime());
export const isTime = (s: unknown): s is string => typeof s === 'string' && /^([01]\d|2[0-3]):[0-5]\d$/.test(s);
