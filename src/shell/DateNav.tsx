// Page turning (US-040): previous/next by day, week or month, a Past/Today/Upcoming marker, back to today, and jump to a date.
import { Ic } from '../ui/icons.tsx';
import { useViewDate, when } from '../lib/viewdate.tsx';
import type { Grain } from '../lib/viewdate.tsx';
import { FULLDAY, MON, isoWeek, monthLabel, weekRange, weekStartOf } from '../../shared/dates.ts';

/** Which routes page by which unit. Other planner pages (Compass, People) don't page. */
export const GRAIN: Record<string, Grain> = {
  today: 'day', 'review-day': 'day', ink: 'day',
  week: 'week', calendar: 'week', 'review-week': 'week',
  month: 'month', 'review-month': 'month'
};
const UNIT: Record<Grain, string> = { day: 'day', week: 'week', month: 'month' };
const CURRENT: Record<Grain, string> = { day: 'Today', week: 'This week', month: 'This month' };

export function DateNav({ grain }: { grain: Grain }) {
  const v = useViewDate();
  if (!v.date || !v.today) return null;
  const d = new Date(v.date + 'T00:00:00');
  const label = grain === 'day' ? `${FULLDAY[d.getDay()].slice(0, 3)} ${d.getDate()} ${MON[d.getMonth()]} ${d.getFullYear()} · Week ${isoWeek(v.date)}`
    : grain === 'week' ? `Week ${isoWeek(v.date)} · ${weekRange(weekStartOf(v.date, v.weekStartDay))}` : monthLabel(v.date);
  const w = when(grain, v.date, v.today, v.weekStartDay);
  return <span className="datenav" role="group" aria-label={`Viewing ${label}`}>
    <button className="icon-btn prev" onClick={() => v.shift(grain, -1)} aria-label={`Previous ${UNIT[grain]}`}><Ic name="chev" size="sm" /></button>
    <span className="dn-label" aria-live="polite">{label}</span>
    <button className="icon-btn" onClick={() => v.shift(grain, 1)} aria-label={`Next ${UNIT[grain]}`}><Ic name="chev" size="sm" /></button>
    <span className={`pill dn-when ${w === 'current' ? 'success' : w === 'past' ? '' : 'info'}`}>{w === 'current' ? CURRENT[grain] : w === 'past' ? 'Past' : 'Upcoming'}</span>
    {w !== 'current' && <button className="btn btn-ghost sm" onClick={v.reset}>Back to {CURRENT[grain].toLowerCase()}</button>}
    <label className="sr" htmlFor="dn-jump">Go to date</label>
    <input id="dn-jump" type="date" value={v.date} onChange={e => e.target.value && v.set(e.target.value)} />
  </span>;
}
