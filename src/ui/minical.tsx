// Mini month calendars, like the corner calendars of a paper planner page. Selecting a day turns the planner to it.
import { useViewDate } from '../lib/viewdate.tsx';
import { useRouter } from '../lib/router.tsx';
import { DAYS, addDays, addMonths, iso, monthLabel } from '../../shared/dates.ts';

export function MiniMonth({ month, selected, today, weekStartDay = 1, onPick }: {
  month: string; selected: string; today: string; weekStartDay?: number; onPick: (d: string) => void;
}) {
  const first = new Date(month + '-01T00:00:00');
  const lead = (first.getDay() - weekStartDay + 7) % 7;
  const start = addDays(iso(first), -lead);
  const cells = Array.from({ length: 42 }, (_, i) => addDays(start, i));
  const rows = cells.slice(35).every(d => d.slice(0, 7) !== month) ? 5 : 6;
  const heads = Array.from({ length: 7 }, (_, i) => DAYS[(weekStartDay + i) % 7].slice(0, 2));
  return <table className="minical" aria-label={monthLabel(month)}>
    <caption>{monthLabel(month)}</caption>
    <thead><tr>{heads.map(h => <th key={h} scope="col" abbr={h}>{h[0]}</th>)}</tr></thead>
    <tbody>{Array.from({ length: rows }, (_, r) => <tr key={r}>{cells.slice(r * 7, r * 7 + 7).map(d => {
      const out = d.slice(0, 7) !== month;
      return <td key={d}>{out ? <span className="mc-out">{Number(d.slice(8))}</span>
        : <button type="button" className={`mc-day ${d === selected ? 'sel' : ''} ${d === today ? 'today' : ''}`} aria-current={d === selected ? 'date' : undefined}
          aria-label={`${d}${d === today ? ', today' : ''}`} onClick={() => onPick(d)}>{Number(d.slice(8))}</button>}</td>;
    })}</tr>)}</tbody>
  </table>;
}

/** This month and next, as on the planner's daily page. Picking a day opens it on Today. */
export function MiniCalendars({ date, today }: { date: string; today: string }) {
  const v = useViewDate();
  const { navigate, route } = useRouter();
  const pick = (d: string) => { v.set(d); if (route.name !== 'today') navigate('#today'); };
  const m = date.slice(0, 7), next = addMonths(date, 1).slice(0, 7);
  return <div className="minicals">
    <MiniMonth month={m} selected={date} today={today} weekStartDay={v.weekStartDay} onPick={pick} />
    <MiniMonth month={next} selected={date} today={today} weekStartDay={v.weekStartDay} onPick={pick} />
  </div>;
}
