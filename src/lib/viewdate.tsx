// The date being viewed (US-040, D-033 included 20 Oct 2026). One date is shared by Today, Week, Calendar, Month and Reviews;
// it defaults to today. Past days are read-only for planning; future days can be planned ahead.
import { createContext, useCallback, useContext, useEffect, useState } from 'react';
import type { ReactNode } from 'react';
import { useMe } from './queries.ts';
import type { Me } from './queries.ts';
import { addDays, addMonths, isDate, monthOf, weekStartOf } from '../../shared/dates.ts';

export type Grain = 'day' | 'week' | 'month';
interface ViewValue { date: string | null; setDate: (d: string | null) => void }
const Ctx = createContext<ViewValue>({ date: null, setDate: () => {} });

const KEY = 'mc-view-date';
const load = () => { try { const v = sessionStorage.getItem(KEY); return isDate(v) ? v : null; } catch { return null; } };

export function ViewDateProvider({ children }: { children: ReactNode }) {
  const [date, setDateState] = useState<string | null>(load);
  const setDate = useCallback((d: string | null) => {
    setDateState(d);
    try { if (d) sessionStorage.setItem(KEY, d); else sessionStorage.removeItem(KEY); } catch { /* storage unavailable */ }
  }, []);
  return <Ctx.Provider value={{ date, setDate }}>{children}</Ctx.Provider>;
}

export interface PlanMe extends Me { /** The real today; `today`, `weekStart` and `month` are the viewed period. */ realToday: string }

/** Like useMe(), but today/weekStart/month describe the period being viewed. */
export function usePlanMe() {
  const me = useMe();
  const { date } = useContext(Ctx);
  const d = me.data;
  const viewed = d && date ? date : d?.today;
  const data: PlanMe | undefined = d && viewed ? { ...d, realToday: d.today, today: viewed, weekStart: weekStartOf(viewed, d.weekStartDay), month: monthOf(viewed) } : undefined;
  return { ...me, data };
}

export function useViewDate() {
  const { date, setDate } = useContext(Ctx);
  const me = useMe();
  const today = me.data?.today ?? null;
  const viewed = date ?? today;
  // Returning to today's date clears the override so the planner follows the real date again tomorrow.
  useEffect(() => { if (date && today && date === today) setDate(null); }, [date, today, setDate]);
  const shift = (grain: Grain, n: number) => {
    if (!viewed) return;
    setDate(grain === 'day' ? addDays(viewed, n) : grain === 'week' ? addDays(viewed, 7 * n) : addMonths(viewed, n));
  };
  return {
    ready: !!viewed, today, date: viewed, isPast: !!viewed && !!today && viewed < today, isToday: viewed === today,
    set: (d: string) => setDate(isDate(d) ? d : null), reset: () => setDate(null), shift,
    weekStartDay: me.data?.weekStartDay ?? 1
  };
}

/** Where a period sits relative to today, for the "Past / Today / Upcoming" marker. */
export function when(grain: Grain, viewed: string, today: string, weekStartDay = 1): 'past' | 'current' | 'upcoming' {
  const key = (d: string) => (grain === 'day' ? d : grain === 'week' ? weekStartOf(d, weekStartDay) : monthOf(d));
  const a = key(viewed), b = key(today);
  return a < b ? 'past' : a > b ? 'upcoming' : 'current';
}
