// Nudges at the right moment (owner request, 25 Nov 2026): Today shows a gentle banner when a review or the week's plan is due.
// Each one links to the right page and goes away once that's done. Nothing is stored; dismissing is per device.
import type { Db, Row } from '../db.ts';
import { plannerUser, today } from '../context.ts';
import { addDays, addMonths, monthOf, shortDate, timeIn, weekRange, weekStartOf } from '../../shared/dates.ts';

export interface Nudge { kind: 'review-day' | 'missed-review' | 'plan-week' | 'reflect-month'; title: string; line: string; href: string; action: string }

/** The evening hour after which "Review today" shows. */
export const REVIEW_HOUR = 18;
const now = (db: Db) => process.env.PLANNER_NOW || timeIn(plannerUser(db).timeZone, db.now());
const daysInMonth = (d: string) => new Date(Number(d.slice(0, 4)), Number(d.slice(5, 7)), 0).getDate();

export function nudges(db: Db): Nudge[] {
  const t = today(db), time = now(db), u = plannerUser(db);
  const out: Nudge[] = [];
  const plan = (d: string) => db.get<Row>(`SELECT d.id, EXISTS (SELECT 1 FROM daily_review r WHERE r.daily_plan_id = d.id) AS reviewed,
      (SELECT COUNT(*) FROM action a WHERE a.daily_plan_id = d.id) AS tasks, d.main_outcome FROM daily_plan d WHERE d.plan_date = ?`, d);

  // Yesterday was planned but never reviewed: it can still be saved.
  const y = addDays(t, -1), yp = plan(y);
  if (yp && !yp.reviewed && (Number(yp.tasks) > 0 || yp.main_outcome))
    out.push({ kind: 'missed-review', title: 'Yesterday wasn’t reviewed', line: `Settle ${shortDate(y)}’s open tasks and note a lesson; it shows on today’s page.`, href: `#review-day?date=${y}`, action: 'Review yesterday' });

  // Evening: review today.
  const tp = plan(t);
  if (tp && !tp.reviewed && Number(time.slice(0, 2)) >= REVIEW_HOUR)
    out.push({ kind: 'review-day', title: 'Time to review today', line: 'Compare the outcome with what happened, settle open tasks and record a lesson.', href: '#review-day', action: 'Review today' });

  // Plan the week: on the last day of the week for next week, or on the first two days for this week, until it's confirmed.
  const ws = weekStartOf(t, u.weekStartDay), idx = Math.round((Date.parse(t) - Date.parse(ws)) / 86400000);
  const target = idx === 6 ? addDays(ws, 7) : idx <= 1 ? ws : null;
  if (target) {
    const wp = db.get<Row>('SELECT plan_status FROM weekly_plan WHERE week_start = ?', target);
    if (wp?.plan_status !== 'Confirmed')
      out.push({ kind: 'plan-week', title: target === ws ? 'Plan this week' : 'Plan next week', line: `Review last week, set the focus, choose Big Rocks and schedule them (${weekRange(target)}).`,
        href: `#plan-week?date=${target}`, action: 'Plan the week' });
  }

  // Reflect on the month: in its last two days, or the first three days of the next month.
  const day = Number(t.slice(8, 10));
  const month = day >= daysInMonth(t) - 1 ? monthOf(t) : day <= 3 ? monthOf(addMonths(t, -1)) : null;
  if (month) {
    const done = db.get('SELECT r.id FROM monthly_reflection r JOIN monthly_overview m ON m.id = r.monthly_overview_id WHERE m.month = ?', month);
    if (!done) out.push({ kind: 'reflect-month', title: month === monthOf(t) ? 'Reflect on this month' : 'Reflect on last month',
      line: 'What went well, and what should change next month? Adjustments show on the next month’s overview.', href: `#review-month?date=${month}-01`, action: 'Reflect on the month' });
  }
  return out;
}

/** Where the week's plan stands, for the "Plan your week" steps. */
export function weekPlanning(db: Db, weekStart: string) {
  const wp = db.get<Row>('SELECT id, weekly_focus, plan_status FROM weekly_plan WHERE week_start = ?', weekStart);
  const lastWeek = addDays(weekStart, -7);
  const reviewed = !!db.get('SELECT r.id FROM weekly_review r JOIN weekly_plan w ON w.id = r.weekly_plan_id WHERE w.week_start = ?', lastWeek);
  const rocks = wp ? db.all<Row>(`SELECT b.id, EXISTS (SELECT 1 FROM calendar_entry e WHERE e.big_rock_id = b.id) AS scheduled FROM big_rock b
      WHERE b.weekly_plan_id = ? AND b.status NOT IN ('Dropped','Deferred')`, wp.id) : [];
  return {
    weekStart, lastWeek, lastWeekReviewed: reviewed, focus: (wp?.weekly_focus as string | null) || null,
    bigRocks: { total: rocks.length, scheduled: rocks.filter(r => Number(r.scheduled)).length },
    confirmed: wp?.plan_status === 'Confirmed'
  };
}
