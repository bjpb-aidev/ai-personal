// M6 — Review and learning: F28 daily review, F29 weekly review, F30 goal review, F31 monthly reflection, F32 indicators.
import type { Db, Row } from '../db.ts';
import { Check, NotFoundError, text } from '../http.ts';
import { plannerUser, today } from '../context.ts';
import { addDays, addMonths, isDate, monthLabel, shortDate, weekStartOf } from '../../shared/dates.ts';
import { ensureOverview, ensureWeek, getAction, setStatus, bigRocksForWeek, carriedOut } from './planning.ts';
import { depositsBetween, renewalForWeek } from './relationships.ts';

const isMonth = (s: unknown): s is string => typeof s === 'string' && /^\d{4}-(0[1-9]|1[0-2])$/.test(s);

// ---------- F28 Daily review ----------
export function getDailyReview(db: Db, date: string) {
  if (!isDate(date)) throw new NotFoundError('Day');
  const dp = db.get<Row>('SELECT * FROM daily_plan WHERE plan_date = ?', date);
  const tasks = dp ? db.all<Row>(`SELECT id FROM action WHERE daily_plan_id = ? ORDER BY priority_class, sequence_number`, dp.id).map(r => getAction(db, r.id as string)) : [];
  const r = dp ? db.get<Row>('SELECT * FROM daily_review WHERE daily_plan_id = ?', dp.id) : undefined;
  const out = dp ? carriedOut(db, dp.id as string) : [];
  return {
    date, plan: dp ? { outcome: (dp.main_outcome as string) || null } : null,
    completed: tasks.filter(t => t.status === 'Completed').length, total: tasks.length + out.length, carriedOut: out,
    open: tasks.filter(t => t.status === 'Not started' || t.status === 'In progress'),
    review: r ? { comparison: r.outcome_comparison as string, lesson: r.lesson as string | null, savedAt: r.updated_at as string } : null
  };
}

/** Saves the review (one per day) and applies each chosen status: Completed, Reschedule to tomorrow or Remove (US-033).
 *  A task left without a choice stays open and is offered on the next day's list (carry-forward, 26 Oct 2026). */
export function saveDailyReview(db: Db, date: string, body: Row) {
  const comparison = text(body.comparison);
  const c = new Check().require('comparison', comparison, 'Compare the intended outcome with what happened.');
  const statuses = (body.statuses && typeof body.statuses === 'object' ? body.statuses : {}) as Record<string, string>;
  for (const [id, s] of Object.entries(statuses)) if (s && !['Completed', 'Rescheduled', 'Removed'].includes(s)) c.fail(`status-${id}`, 'Choose a valid option.');
  c.done();
  return db.tx(() => {
    const dp = db.get<Row>('SELECT id FROM daily_plan WHERE plan_date = ?', date);
    if (!dp) new Check().fail('comparison', 'There is no plan for this day to review.').done();
    for (const [id, s] of Object.entries(statuses)) {
      if (!s) continue;
      const a = getAction(db, id);
      if (a.dailyPlanDate !== date || !(a.status === 'Not started' || a.status === 'In progress')) continue;
      setStatus(db, id, s === 'Rescheduled' ? { status: 'Rescheduled', date: addDays(date, 1) } : { status: s });
    }
    const values = { outcome_comparison: comparison, lesson: text(body.lesson) };
    const existing = db.get<Row>('SELECT id FROM daily_review WHERE daily_plan_id = ?', dp!.id);
    if (existing) db.update('daily_review', existing.id as string, values); else db.insert('daily_review', { daily_plan_id: dp!.id, ...values });
    db.audit('Review saved', `Daily review for ${shortDate(date)} saved`, 'F28');
  });
}

// ---------- F29 Weekly review ----------
export function getWeeklyReview(db: Db, weekStart: string) {
  if (!isDate(weekStart)) throw new NotFoundError('Week');
  const w = db.get<Row>('SELECT id FROM weekly_plan WHERE week_start = ?', weekStart);
  const r = w ? db.get<Row>('SELECT * FROM weekly_review WHERE weekly_plan_id = ?', w.id) : undefined;
  const deposits = depositsBetween(db, weekStart, addDays(weekStart, 6)), renewal = renewalForWeek(db, weekStart);
  return {
    weekStart, bigRocks: bigRocksForWeek(db, weekStart).map(b => ({ id: b.id, title: b.title, status: b.status, roleName: b.roleName })),
    deposits: { kept: deposits.filter(d => d.kept).length, total: deposits.length },
    renewal: { done: renewal.filter(x => x.done).length, total: renewal.length },
    review: r ? { advanced: r.advanced_what_mattered as string, obstacles: r.obstacles as string | null, changes: r.changes_for_next_week as string | null } : null
  };
}

export function saveWeeklyReview(db: Db, weekStart: string, body: Row) {
  const advanced = text(body.advanced);
  new Check().require('advanced', advanced, 'Say whether the week advanced what mattered.').done();
  if (!isDate(weekStart)) throw new NotFoundError('Week');
  return db.tx(() => {
    const wid = ensureWeek(db, weekStart);
    const values = { advanced_what_mattered: advanced, obstacles: text(body.obstacles), changes_for_next_week: text(body.changes) };
    const existing = db.get<Row>('SELECT id FROM weekly_review WHERE weekly_plan_id = ?', wid);
    if (existing) db.update('weekly_review', existing.id as string, values); else db.insert('weekly_review', { weekly_plan_id: wid, ...values });
    db.audit('Review saved', `Weekly review for the week of ${shortDate(weekStart)} saved`, 'F29');
  });
}

// ---------- F30 Goal review ----------
const DECISIONS = ['Continue', 'Revise', 'Pause', 'Close'] as const;
export function saveGoalReview(db: Db, goalId: string, body: Row) {
  const assessment = text(body.assessment);
  new Check().require('assessment', assessment, 'Assess progress against the success measure.')
    .require('decision', body.decision, 'Choose a decision.').oneOf('decision', body.decision, DECISIONS, 'Choose a decision.').done();
  return db.tx(() => {
    const g = db.get<Row>('SELECT * FROM goal WHERE id = ?', goalId);
    if (!g) throw new NotFoundError('Goal');
    db.insert('goal_review', { goal_id: goalId, reviewed_on: today(db), progress_assessment: assessment, decision: body.decision });
    // Pause and Close update the status; Continue keeps (or makes) the goal Active; Revise continues to the goal form.
    const status = body.decision === 'Pause' ? 'Paused' : body.decision === 'Close' ? 'Closed' : body.decision === 'Continue' ? 'Active' : (g.status as string);
    if (status !== g.status) db.update('goal', goalId, { status });
    db.audit('Review saved', `Goal “${g.desired_outcome}” reviewed: ${body.decision}`, 'F30');
    return { status };
  });
}

// ---------- F31 Monthly reflection ----------
export function getMonthlyReflection(db: Db, month: string) {
  if (!isMonth(month)) throw new NotFoundError('Month');
  const r = db.get<Row>(`SELECT r.* FROM monthly_reflection r JOIN monthly_overview m ON m.id = r.monthly_overview_id WHERE m.month = ?`, month);
  const from = `${month}-01`, to = addDays(addMonths(from, 1), -1);
  const deposits = depositsBetween(db, from, to);
  const renewal = db.all<Row>(`SELECT r.is_completed FROM renewal_commitment r JOIN weekly_plan w ON w.id = r.weekly_plan_id WHERE COALESCE(r.planned_date, w.week_start) BETWEEN ? AND ?`, from, to);
  const outcomes = db.all<Row>(`SELECT i.description, r.name AS role FROM monthly_item i JOIN monthly_overview m ON m.id = i.monthly_overview_id LEFT JOIN role r ON r.id = i.role_id
      WHERE m.month = ? AND i.item_type = 'Monthly outcome'`, month).map(o => ({ description: o.description as string, role: o.role as string | null }));
  const rocks = db.all<Row>(`SELECT b.status FROM big_rock b JOIN weekly_plan w ON w.id = b.weekly_plan_id WHERE w.week_start BETWEEN ? AND ?`, addDays(from, -6), to);
  return {
    month, label: monthLabel(month), outcomes,
    deposits: { kept: deposits.filter(d => d.kept).length, total: deposits.length },
    renewal: { done: renewal.filter(x => x.is_completed).length, total: renewal.length },
    bigRocks: { completed: rocks.filter(x => x.status === 'Completed').length, total: rocks.length },
    reflection: r ? { reflection: r.reflection as string | null, adjustments: r.adjustments as string } : null
  };
}

export function saveMonthlyReflection(db: Db, month: string, body: Row) {
  const adjustments = text(body.adjustments);
  new Check().require('adjustments', adjustments, `Record the adjustments for ${monthLabel(addMonths(`${month}-01`, 1)).split(' ')[0]}.`).done();
  if (!isMonth(month)) throw new NotFoundError('Month');
  return db.tx(() => {
    const ov = ensureOverview(db, month);
    const values = { reflection: text(body.reflection), adjustments };
    const existing = db.get<Row>('SELECT id FROM monthly_reflection WHERE monthly_overview_id = ?', ov);
    if (existing) db.update('monthly_reflection', existing.id as string, values); else db.insert('monthly_reflection', { monthly_overview_id: ov, ...values });
    db.audit('Review saved', `Monthly reflection for ${monthLabel(month)} saved`, 'F31');
  });
}

/** Adjustments from last month's reflection, shown when preparing this month (F31 → F06). */
export function previousAdjustments(db: Db, month: string) {
  const prev = addMonths(`${month}-01`, -1).slice(0, 7);
  const r = db.get<Row>(`SELECT r.adjustments FROM monthly_reflection r JOIN monthly_overview m ON m.id = r.monthly_overview_id WHERE m.month = ?`, prev);
  return (r?.adjustments as string | undefined) ?? null;
}

// ---------- F32 Planning indicators (D-005): calculated on request, never stored ----------
export function indicators(db: Db, weekStartParam?: string) {
  const t = today(db);
  const ws = isDate(weekStartParam) ? weekStartParam : weekStartOf(t, plannerUser(db).weekStartDay);
  const forWeek = (w: string) => {
    const rocks = db.all<Row>(`SELECT b.id, b.status, EXISTS (SELECT 1 FROM calendar_entry e WHERE e.big_rock_id = b.id) AS scheduled
        FROM big_rock b JOIN weekly_plan p ON p.id = b.weekly_plan_id WHERE p.week_start = ?`, w);
    return { weekStart: w, total: rocks.length, completed: rocks.filter(r => r.status === 'Completed').length, scheduled: rocks.filter(r => r.scheduled).length };
  };
  const week = forWeek(ws);
  const trend = Array.from({ length: 8 }, (_, i) => forWeek(addDays(ws, -7 * (7 - i)))).filter(w => w.total > 0 || w.weekStart === ws);
  const deferred = db.all<Row>(`SELECT a.id, a.description, a.rescheduled_date, a.status, COUNT(c.id) AS n FROM action a JOIN action_status_change c ON c.action_id = a.id
      WHERE c.new_status = 'Rescheduled' GROUP BY a.id HAVING COUNT(c.id) >= 3 ORDER BY n DESC, a.description`)
    .map(r => ({ id: r.id as string, description: r.description as string, count: Number(r.n), nextDate: r.status === 'Rescheduled' ? r.rescheduled_date as string : null, status: r.status as string }));
  const anyWeek = !!db.get('SELECT 1 FROM big_rock LIMIT 1');
  return { week, trend, deferred, hasData: anyWeek };
}
