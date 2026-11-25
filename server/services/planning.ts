// M2 — Priority Planning and Execution: F06 month, F07 week, F08 Big Rocks, F10 day, F13 status, F14 notes, quick capture (D-045).
import type { Db, Row } from '../db.ts';
import { Check, NotFoundError, text } from '../http.ts';
import { plannerUser, today } from '../context.ts';
import { ACTION_STATUS, BIG_ROCK_STATUS, MONTHLY_ITEM_TYPE, PRIORITY_CLASS, QUADRANT } from '../../shared/domain.ts';
import type { Action, BigRock, DailyNote, MonthlyItem, NoteLink, WeeklyPlan } from '../../shared/domain.ts';
import { addDays, isDate, monthLabel, monthOf, shortDate, timeIn, todayIn, weekStartOf } from '../../shared/dates.ts';
import { createPeople, getMission } from './direction.ts';

const isMonth = (s: unknown): s is string => typeof s === 'string' && /^\d{4}-(0[1-9]|1[0-2])$/.test(s);
const ordinal = (n: number) => n + (['th', 'st', 'nd', 'rd'][(n % 100 - 20) % 10] || ['th', 'st', 'nd', 'rd'][n % 100] || 'th');

// ---------- Monthly overview (F06) ----------
export function ensureOverview(db: Db, month: string): string {
  const r = db.get<Row>('SELECT id FROM monthly_overview WHERE month = ?', month);
  return r ? (r.id as string) : db.insert('monthly_overview', { month });
}

export function getMonth(db: Db, month: string) {
  if (!isMonth(month)) throw new NotFoundError('Month');
  const ov = db.get<Row>('SELECT id FROM monthly_overview WHERE month = ?', month);
  const items: MonthlyItem[] = ov ? db.all<Row>(`SELECT i.*, r.name AS role_name FROM monthly_item i LEFT JOIN role r ON r.id = i.role_id
      WHERE i.monthly_overview_id = ? ORDER BY COALESCE(i.item_date, '9999'), i.created_at`, ov.id)
    .map(i => ({ id: i.id as string, type: i.item_type as MonthlyItem['type'], description: i.description as string, date: i.item_date as string | null, roleId: i.role_id as string | null, roleName: i.role_name as string | null }))
    : [];
  const master = ov ? actionsWhere(db, 'a.monthly_overview_id = ? AND a.daily_plan_id IS NULL', ov.id) : [];
  return { month, label: monthLabel(month), items, master };
}

export function saveMonthlyItem(db: Db, body: Row) {
  const description = text(body.description);
  const c = new Check()
    .require('type', body.type, 'Choose the type.')
    .oneOf('type', body.type, MONTHLY_ITEM_TYPE, 'Choose the type.')
    .require('description', description, 'Enter a description.');
  if (!isMonth(body.month)) c.fail('month', 'Choose the month.');
  if (text(body.date) && !isDate(body.date)) c.fail('date', 'Enter a valid date.');
  if (body.type === 'Monthly outcome' && !(typeof body.roleId === 'string' && db.get('SELECT id FROM role WHERE id = ? AND is_active = 1', body.roleId)))
    c.fail('roleId', 'Choose the role this outcome serves.');
  c.done();
  return db.tx(() => db.insert('monthly_item', {
    monthly_overview_id: ensureOverview(db, body.month as string), item_type: body.type, description,
    item_date: text(body.date), role_id: text(body.roleId)
  }));
}

// ---------- Weekly Compass (F07, F08) ----------
const toWeekPlan = (r: Row | undefined, weekStart: string): WeeklyPlan => r
  ? { id: r.id as string, weekStart, focus: r.weekly_focus as string | null, constraints: r.known_constraints as string | null, status: r.plan_status as WeeklyPlan['status'], createdAt: r.created_at as string }
  : { id: null, weekStart, focus: null, constraints: null, status: 'Draft', createdAt: null };

export function ensureWeek(db: Db, weekStart: string): string {
  const r = db.get<Row>('SELECT id FROM weekly_plan WHERE week_start = ?', weekStart);
  return r ? (r.id as string) : db.insert('weekly_plan', { week_start: weekStart, plan_status: 'Draft' });
}

const BIG_ROCK_SQL = `SELECT b.*, w.week_start, r.name AS role_name, g.desired_outcome AS goal_outcome,
  EXISTS (SELECT 1 FROM calendar_entry e WHERE e.big_rock_id = b.id) AS scheduled
  FROM big_rock b JOIN weekly_plan w ON w.id = b.weekly_plan_id JOIN role r ON r.id = b.role_id LEFT JOIN goal g ON g.id = b.goal_id`;
const toBigRock = (r: Row): BigRock => ({
  id: r.id as string, weeklyPlanId: r.weekly_plan_id as string, weekStart: r.week_start as string, roleId: r.role_id as string, roleName: r.role_name as string,
  goalId: r.goal_id as string | null, goalOutcome: r.goal_outcome as string | null, responsibility: r.responsibility as string | null,
  title: r.title as string, result: r.intended_result as string, quadrant: r.time_matrix_quadrant as BigRock['quadrant'],
  unscheduledReason: r.unscheduled_reason as string | null, status: r.status as BigRock['status'], scheduled: !!r.scheduled
});
export const bigRocksForWeek = (db: Db, weekStart: string) => db.all(`${BIG_ROCK_SQL} WHERE w.week_start = ? ORDER BY b.created_at`, weekStart).map(toBigRock);

export function getWeek(db: Db, weekStart: string) {
  if (!isDate(weekStart)) throw new NotFoundError('Week');
  const plan = toWeekPlan(db.get('SELECT * FROM weekly_plan WHERE week_start = ?', weekStart), weekStart);
  const prev = db.get<Row>(`SELECT r.changes_for_next_week FROM weekly_review r JOIN weekly_plan w ON w.id = r.weekly_plan_id WHERE w.week_start = ?`, addDays(weekStart, -7));
  return {
    plan, bigRocks: bigRocksForWeek(db, weekStart),
    mission: getMission(db).current?.text ?? null,
    lastWeekChanges: (prev?.changes_for_next_week as string | null) ?? null
  };
}

export function saveWeekFocus(db: Db, weekStart: string, body: Row) {
  if (!isDate(weekStart)) throw new NotFoundError('Week');
  return db.tx(() => {
    const id = ensureWeek(db, weekStart);
    db.update('weekly_plan', id, { weekly_focus: text(body.focus), known_constraints: text(body.constraints) });
    return id;
  });
}

export function confirmWeek(db: Db, weekStart: string) {
  return db.tx(() => {
    const id = ensureWeek(db, weekStart);
    db.update('weekly_plan', id, { plan_status: 'Confirmed' });
  });
}

export function saveBigRock(db: Db, body: Row) {
  const title = text(body.title), result = text(body.result);
  const c = new Check()
    .require('title', title, 'Write the Big Rock.')
    .require('result', result, 'Describe the observable intended result.');
  if (!(typeof body.roleId === 'string' && db.get('SELECT id FROM role WHERE id = ? AND is_active = 1', body.roleId))) c.fail('roleId', 'Choose the role this Big Rock serves.');
  if (text(body.goalId) && !db.get(`SELECT id FROM goal WHERE id = ? AND status = 'Active'`, body.goalId)) c.fail('goalId', 'Choose an active goal.');
  if (!isDate(body.weekStart)) c.fail('weekStart', 'Choose the week.');
  c.done();
  return db.tx(() => db.insert('big_rock', {
    weekly_plan_id: ensureWeek(db, body.weekStart as string), role_id: body.roleId, goal_id: text(body.goalId),
    responsibility: text(body.responsibility), title, intended_result: result,
    unscheduled_reason: text(body.unscheduledReason), status: 'Planned'
  }));
}

export function updateBigRock(db: Db, id: string, body: Row) {
  const c = new Check();
  if (body.status !== undefined) c.oneOf('status', body.status, BIG_ROCK_STATUS, 'Choose a valid status.');
  c.done();
  return db.tx(() => {
    if (!db.get('SELECT id FROM big_rock WHERE id = ?', id)) throw new NotFoundError('Big Rock');
    const values: Row = {};
    if (body.status !== undefined) values.status = body.status;
    if (body.unscheduledReason !== undefined) values.unscheduled_reason = text(body.unscheduledReason);
    if (Object.keys(values).length) db.update('big_rock', id, values);
  });
}

// ---------- Actions (F10, F13) ----------
const ACTION_SQL = `SELECT a.*, dp.plan_date, mo.month, p.display_name AS owner_name, b.title AS big_rock_title,
  (SELECT COUNT(*) FROM action_status_change c WHERE c.action_id = a.id AND c.new_status = 'Rescheduled') AS resched,
  (SELECT COUNT(*) FROM action_carry k WHERE k.action_id = a.id) AS carries,
  (SELECT MIN(k.from_date) FROM action_carry k WHERE k.action_id = a.id) AS first_date
  FROM action a LEFT JOIN daily_plan dp ON dp.id = a.daily_plan_id LEFT JOIN monthly_overview mo ON mo.id = a.monthly_overview_id
  LEFT JOIN person p ON p.id = a.delegated_owner_id LEFT JOIN big_rock b ON b.id = a.big_rock_id`;

function actionsWhere(db: Db, where: string, ...params: unknown[]): Action[] {
  const rows = db.all<Row>(`${ACTION_SQL} WHERE ${where} ORDER BY a.priority_class, a.sequence_number, a.created_at`, ...params);
  if (!rows.length) return [];
  const sessions = db.all<Row>(`SELECT id, action_id, start_at, end_at FROM calendar_entry WHERE action_id IN (${rows.map(() => '?').join(',')}) ORDER BY start_at`, ...rows.map(r => r.id));
  return rows.map(r => ({
    id: r.id as string, description: r.description as string, dailyPlanDate: r.plan_date as string | null, month: (r.month as string | null) ?? null,
    priority: r.priority_class as Action['priority'], sequence: r.sequence_number == null ? null : Number(r.sequence_number),
    quadrant: r.time_matrix_quadrant as Action['quadrant'], planningResponse: r.planning_response as string | null,
    status: r.status as Action['status'], rescheduledDate: r.rescheduled_date as string | null,
    delegatedOwnerId: r.delegated_owner_id as string | null, delegatedOwnerName: r.owner_name as string | null,
    bigRockId: r.big_rock_id as string | null, bigRockTitle: r.big_rock_title as string | null,
    rescheduleCount: Number(r.resched), captured: !!r.captured,
    carryCount: Number(r.carries), firstPlannedDate: (r.first_date as string | null) ?? null,
    links: readLinks(db, 'action', r.id as string),
    sessions: sessions.filter(s => s.action_id === r.id).map(s => ({
      id: s.id as string, date: (s.start_at as string).slice(0, 10), start: (s.start_at as string).slice(11, 16), end: (s.end_at as string).slice(11, 16)
    }))
  }));
}

export function getAction(db: Db, id: string): Action {
  const a = actionsWhere(db, 'a.id = ?', id)[0];
  if (!a) throw new NotFoundError('Task');
  return a;
}

/** Validates and normalises the task form (SCR-023). planFor = 'day' (with date) or 'month' (master list). */
function actionValues(db: Db, body: Row) {
  const description = text(body.description);
  const c = new Check().require('description', description, 'Enter what needs doing.');
  const planFor = body.planFor === 'month' ? 'month' : 'day';
  let dailyPlanId: string | null = null;
  if (planFor === 'day') {
    const date = isDate(body.date) ? body.date : today(db);
    const dp = db.get<Row>('SELECT id FROM daily_plan WHERE plan_date = ?', date);
    if (!dp) c.fail('planFor', 'Set the main outcome for this day first.');
    else dailyPlanId = dp.id as string;
    c.require('priority', body.priority, 'Choose the priority.').oneOf('priority', body.priority, PRIORITY_CLASS, 'Choose the priority.');
  }
  const seq = body.sequence === '' || body.sequence == null ? 1 : Number(body.sequence);
  if (planFor === 'day' && !(Number.isInteger(seq) && seq > 0)) c.fail('sequence', 'Enter a whole number from 1.');
  // Links (owner request, 27 Oct 2026): several Big Rocks, goals, roles and values. Older callers may still send bigRockId.
  const hasLinks = Array.isArray(body.links) || typeof body.link === 'string';
  if (!hasLinks && text(body.bigRockId) && !db.get('SELECT id FROM big_rock WHERE id = ?', body.bigRockId)) c.fail('bigRockId', 'Choose one of this week’s Big Rocks.');
  const links = hasLinks ? parseLinks(db, body, ['bigrock', 'goal', 'role', 'value'], c)
    : text(body.bigRockId) ? [{ kind: 'bigrock' as const, column: 'big_rock_id', id: body.bigRockId as string }] : [];
  if (text(body.quadrant)) c.oneOf('quadrant', body.quadrant, QUADRANT, 'Choose a quadrant.');
  c.done();
  const overviewId = planFor === 'month' ? ensureOverview(db, isMonth(body.month) ? body.month : monthOf(today(db))) : null;
  return { links, values: {
    description, daily_plan_id: dailyPlanId, monthly_overview_id: overviewId,
    priority_class: planFor === 'day' ? body.priority : (text(body.priority) ?? null),
    sequence_number: planFor === 'day' ? seq : (text(body.priority) ? seq : null),
    // The first Big Rock link, kept on the task for indicators, the Time Matrix and the mentor.
    big_rock_id: links.find(l => l.kind === 'bigrock')?.id ?? null, time_matrix_quadrant: text(body.quadrant), planning_response: text(body.planningResponse)
  } };
}

export function createAction(db: Db, body: Row) {
  const { values, links } = actionValues(db, body);
  return db.tx(() => { const id = db.insert('action', { ...values, status: 'Not started', captured: 0 }); writeLinks(db, 'action', id, links); return id; });
}

/** Reads quick-add text: "A Call vendor", "B2 Draft memo", "C3. Tidy inbox" or just "Call vendor".
 *  The priority letter must be a capital A, B or C followed by a space (or a number), so "a call with Sam" stays as typed. */
export function parseQuickTask(raw: unknown): { description: string | null; priority: 'A' | 'B' | 'C'; sequence: number | null } {
  const s = text(raw) ?? '';
  const m = /^([ABC])(\d{1,3})?(?:[.:)\-]?\s+)(.+)$/.exec(s);
  if (!m) return { description: s || null, priority: 'B', sequence: null };
  return { description: text(m[3]), priority: m[1] as 'A' | 'B' | 'C', sequence: m[2] ? Number(m[2]) : null };
}

/** Quick add on Today (owner request, 25 Nov 2026): one line becomes a task on that day's list. Without a number it joins the end
 *  of its priority group (A3 after A1 and A2). If the day has no plan yet, one is started and Today keeps asking for the outcome. */
export function quickTask(db: Db, date: string, body: Row) {
  if (!isDate(date)) throw new NotFoundError('Day');
  const q = parseQuickTask(body.text);
  new Check().require('text', q.description, 'Type the task first.').done();
  return db.tx(() => {
    let dp = db.get<Row>('SELECT id FROM daily_plan WHERE plan_date = ?', date);
    if (!dp) {
      db.insert('daily_plan', { plan_date: date, main_outcome: '' });
      db.audit('Plan change', `Plan for ${shortDate(date)} started from quick add; main outcome not set yet`, 'F10');
      dp = db.get<Row>('SELECT id FROM daily_plan WHERE plan_date = ?', date)!;
    }
    const next = Number(db.get<Row>('SELECT COALESCE(MAX(sequence_number), 0) AS n FROM action WHERE daily_plan_id = ? AND priority_class = ?', dp.id, q.priority)!.n) + 1;
    const id = createAction(db, { description: q.description, planFor: 'day', date, priority: q.priority, sequence: q.sequence ?? next });
    return { id, priority: q.priority, sequence: q.sequence ?? next };
  });
}

/** Edit or organise a task (e.g. a captured task moved to a day, given a priority and a Big Rock). */
export function updateAction(db: Db, id: string, body: Row) {
  return db.tx(() => {
    getAction(db, id);
    const { values, links } = actionValues(db, body);
    db.update('action', id, { ...values, captured: 0 });
    writeLinks(db, 'action', id, links);
  });
}

/** Quick capture: description only, current month's master list (D-045, US-041). */
export function capture(db: Db, body: Row) {
  const description = text(body.description);
  new Check().require('description', description, 'Enter what needs doing.').done();
  const month = monthOf(today(db));
  return db.tx(() => {
    const id = db.insert('action', { description, monthly_overview_id: ensureOverview(db, month), status: 'Not started', captured: 1 });
    return { id, month, label: monthLabel(month) };
  });
}

/** Change a task's status (F13). Rescheduled needs a date, Delegated an owner; every change is history + audit. */
export function setStatus(db: Db, id: string, body: Row) {
  const status = body.status as string;
  const c = new Check().oneOf('status', status, ACTION_STATUS, 'Choose a status.').require('status', status, 'Choose a status.');
  if (status === 'Rescheduled' && !isDate(body.date)) c.fail('date', 'Enter the new date.');
  let ownerId = text(body.ownerId);
  if (status === 'Delegated' && !ownerId && !text(body.newOwnerName)) c.fail('ownerId', 'Choose who owns it.');
  c.done();
  return db.tx(() => {
    const a = getAction(db, id);
    if (status === 'Delegated' && !ownerId) ownerId = createPeople(db, [body.newOwnerName])[0];
    db.update('action', id, {
      status,
      rescheduled_date: status === 'Rescheduled' ? body.date : (status === 'Delegated' ? null : a.rescheduledDate),
      delegated_owner_id: status === 'Delegated' ? ownerId : (status === 'Rescheduled' ? null : a.delegatedOwnerId)
    });
    db.insert('action_status_change', { action_id: id, new_status: status, changed_at: db.stamp() });
    const n = status === 'Rescheduled' ? a.rescheduleCount + 1 : 0;
    const what = status === 'Rescheduled' ? `“${a.description}” rescheduled to ${shortDate(body.date as string)}${n > 1 ? ` (${ordinal(n)} time)` : ''}`
      : status === 'Delegated' ? `“${a.description}” delegated`
      : `“${a.description}” ${body.undo ? 'restored to' : 'set to'} ${status}`;
    db.audit('Status change', what, 'F13');
    return getAction(db, id);
  });
}

/**
 * Bring a task onto this day's list: one rescheduled to this date, or an unfinished one carried forward from an
 * earlier day (owner request, 26 Oct 2026). It keeps its A–B–C priority; an In progress task stays In progress.
 * A move from another day's list is recorded so that day still shows the task as carried forward.
 */
export function pullIntoDay(db: Db, id: string, date: string, body: Row = {}) {
  const decision = text(body.status);
  if (decision && !ACTION_STATUS.includes(decision as never)) new Check().fail('status', 'Choose a status.').done();
  return db.tx(() => {
    const a = getAction(db, id);
    if (!['Not started', 'In progress', 'Rescheduled'].includes(a.status)) new Check().fail('status', 'Only unfinished tasks can be carried forward.').done();
    // Deciding on a carried task puts it on this day's list (owner request, 27 Oct 2026). If the day has no plan yet,
    // one is started without a main outcome; Today keeps asking for the outcome.
    const dp = { id: ensureDayPlan(db, date) };
    if (a.dailyPlanDate === date && a.status !== 'Rescheduled') return decide(db, id, decision, body);
    const from = a.dailyPlanDate ? db.get<Row>('SELECT id FROM daily_plan WHERE plan_date = ?', a.dailyPlanDate) : undefined;
    const status = a.status === 'In progress' || decision === 'In progress' ? 'In progress' : 'Not started';
    const priority = a.priority ?? 'B';
    // Joins the end of its priority group (A3 after A1 and A2), so it never shares a number with a task already there.
    const next = Number(db.get<Row>('SELECT COALESCE(MAX(sequence_number), 0) + 1 AS n FROM action WHERE daily_plan_id = ? AND priority_class = ?', dp.id, priority)!.n);
    db.update('action', id, {
      daily_plan_id: dp.id, monthly_overview_id: null, status, rescheduled_date: null,
      priority_class: priority, sequence_number: next, captured: 0
    });
    if (status !== a.status) db.insert('action_status_change', { action_id: id, new_status: status, changed_at: db.stamp() });
    if (from && a.dailyPlanDate! < date) {
      db.insert('action_carry', { action_id: id, from_daily_plan_id: from.id, from_date: a.dailyPlanDate, to_daily_plan_id: dp!.id, to_date: date, carried_at: db.stamp() });
      const n = a.carryCount + 1;
      db.audit('Status change', `“${a.description}” carried forward from ${shortDate(a.dailyPlanDate!)} to ${shortDate(date)}${n > 1 ? ` (${ordinal(n)} time)` : ''}`, 'F13');
    } else db.audit('Status change', `“${a.description}” moved onto the list for ${shortDate(date)}`, 'F13');
    return decide(db, id, decision, body);
  });
}

/** Apply the decision taken on a carried task once it is on the day's list: Completed, Rescheduled, Delegated or Removed. */
function decide(db: Db, id: string, decision: string | null, body: Row) {
  if (!decision || decision === 'Not started' || decision === 'In progress') {
    if (decision === 'In progress' && getAction(db, id).status !== 'In progress') return setStatus(db, id, { status: 'In progress' });
    return getAction(db, id);
  }
  return setStatus(db, id, { ...body, status: decision });
}

/** Add every task offered as carried forward to this day, in priority order. Returns how many were added. */
export function pullAllIntoDay(db: Db, date: string) {
  return db.tx(() => {
    const offered = getDay(db, date).carried;
    for (const t of [...offered].sort((x, y) => `${x.priority ?? 'B'}${String(x.sequence ?? 99).padStart(3, '0')}`.localeCompare(`${y.priority ?? 'B'}${String(y.sequence ?? 99).padStart(3, '0')}`)))
      pullIntoDay(db, t.id, date);
    return { added: offered.length };
  });
}

/** The day's plan, started without a main outcome if there isn't one yet (stored as '' until the user sets it). */
export function ensureDayPlan(db: Db, date: string): string {
  const dp = db.get<Row>('SELECT id FROM daily_plan WHERE plan_date = ?', date);
  if (dp) return dp.id as string;
  const id = db.insert('daily_plan', { plan_date: date, main_outcome: '' });
  db.audit('Plan change', `Plan for ${shortDate(date)} started from carried-forward tasks; main outcome not set yet`, 'F10');
  return id;
}

/** Tasks that left this day's list for a later day: shown on the day as not completed, carried forward. */
export function carriedOut(db: Db, dailyPlanId: string) {
  return db.all<Row>(`SELECT a.id, a.description, k.to_date, k.carried_at FROM action_carry k JOIN action a ON a.id = k.action_id
      WHERE k.from_daily_plan_id = ? ORDER BY k.carried_at`, dailyPlanId)
    .map(r => ({ id: r.id as string, description: r.description as string, toDate: r.to_date as string }));
}

// ---------- Daily plan (F10) and notes (F14) ----------
export function getDay(db: Db, date: string) {
  if (!isDate(date)) throw new NotFoundError('Day');
  const user = plannerUser(db);
  const dp = db.get<Row>('SELECT * FROM daily_plan WHERE plan_date = ?', date);
  const tasks = dp ? actionsWhere(db, 'a.daily_plan_id = ?', dp.id) : [];
  // Offered for this day: tasks rescheduled to it, and unfinished tasks from earlier days (carry-forward, 26 Oct 2026).
  // Only up to today, so a day planned ahead previews today's open tasks without pulling in other future days.
  const t = today(db);
  const carried = date < t ? [] : actionsWhere(db, `(a.status = 'Rescheduled' AND a.rescheduled_date = ? AND (a.daily_plan_id IS NULL OR a.daily_plan_id <> ?))
      OR (a.status IN ('Not started','In progress') AND dp.plan_date < ? AND dp.plan_date <= ?)`, date, dp?.id ?? '', date, t)
    .sort((x, y) => (x.firstPlannedDate ?? x.dailyPlanDate ?? '').localeCompare(y.firstPlannedDate ?? y.dailyPlanDate ?? ''));
  const yesterday = db.get<Row>(`SELECT r.lesson FROM daily_review r JOIN daily_plan d ON d.id = r.daily_plan_id WHERE d.plan_date = ?`, addDays(date, -1));
  const reviewed = dp ? !!db.get('SELECT id FROM daily_review WHERE daily_plan_id = ?', dp.id) : false;
  const tz = user.timeZone;
  const notes: DailyNote[] = db.all<Row>(`SELECT n.* FROM daily_note n WHERE n.note_date = ? ORDER BY n.created_at`, date)
    .map(n => {
      const links = readLinks(db, 'note', n.id as string);
      return {
        id: n.id as string, text: n.note_text as string, reason: n.reason as string | null, owner: n.owner as string | null,
        followUp: n.follow_up_date as string | null, links, linkLabel: links.map(l => `${l.kindLabel}: ${l.label}`).join(' · '), createdAt: n.created_at as string,
        // Journal stamp (owner request, 27 Oct 2026): when the entry was written and last edited, in the planner's time zone.
        ...journalStamp(tz, n.created_at as string, n.updated_at as string)
      };
    });
  const weekStart = weekStartOf(date, user.weekStartDay);
  return {
    date, today: today(db), weekStart,
    plan: { id: (dp?.id as string) ?? null, date, outcome: (dp?.main_outcome as string) || null, bigRockId: (dp?.big_rock_id as string) ?? null },
    tasks, carried, carriedOut: dp ? carriedOut(db, dp.id as string) : [], notes, reviewed,
    yesterdayLesson: (yesterday?.lesson as string | null) ?? null,
    bigRocks: bigRocksForWeek(db, weekStart)
  };
}

export function saveOutcome(db: Db, date: string, body: Row) {
  const outcome = text(body.outcome);
  const c = new Check().require('outcome', outcome, 'Enter the main outcome.');
  if (!isDate(date)) c.fail('date', 'Choose the day.');
  if (text(body.bigRockId) && !db.get('SELECT id FROM big_rock WHERE id = ?', body.bigRockId)) c.fail('bigRockId', 'Choose one of this week’s Big Rocks.');
  c.done();
  return db.tx(() => {
    const dp = db.get<Row>('SELECT id FROM daily_plan WHERE plan_date = ?', date);
    const values = { main_outcome: outcome, big_rock_id: text(body.bigRockId) };
    if (dp) { db.update('daily_plan', dp.id as string, values); return dp.id as string; }
    return db.insert('daily_plan', { plan_date: date, ...values });
  });
}

/** Date and time an entry was recorded, and when it was last edited (only if later than a minute after), in time zone tz. */
export function journalStamp(tz: string, created: string, updated: string) {
  const c = new Date(created), u = new Date(updated);
  const edited = u.getTime() - c.getTime() > 60_000;
  return { recordedDate: todayIn(tz, c), recordedTime: timeIn(tz, c),
    editedDate: edited ? todayIn(tz, u) : null, editedTime: edited ? timeIn(tz, u) : null };
}

// ---------- Links (owner request, 27 Oct 2026) ----------
// Notes link to tasks, Big Rocks, goals, roles and values; tasks link to Big Rocks, goals, roles and values. Several per item.
const LINK_KINDS = {
  action: { column: 'action_id', table: 'action', label: 'Task', name: 'description' },
  bigrock: { column: 'big_rock_id', table: 'big_rock', label: 'Big Rock', name: 'title' },
  goal: { column: 'goal_id', table: 'goal', label: 'Goal', name: 'desired_outcome' },
  role: { column: 'role_id', table: 'role', label: 'Role', name: 'name' },
  value: { column: 'value_id', table: 'value', label: 'Value', name: 'name' }
} as const;
type LinkKind = keyof typeof LINK_KINDS;
const KIND_ORDER: LinkKind[] = ['action', 'bigrock', 'goal', 'role', 'value'];
const LINK_TABLES = { note: { table: 'daily_note_link', owner: 'daily_note_id' }, action: { table: 'action_link', owner: 'action_id' } } as const;
type ParsedLink = { kind: LinkKind; column: string; id: string };

/** An item's links as "kind:id" keys with display labels, in a fixed kind order. */
function readLinks(db: Db, of: keyof typeof LINK_TABLES, ownerId: string): NoteLink[] {
  const t = LINK_TABLES[of];
  const rows = db.all<Row>(`SELECT * FROM ${t.table} WHERE ${t.owner} = ? ORDER BY created_at, id`, ownerId);
  const out: NoteLink[] = [];
  for (const kind of KIND_ORDER) {
    const k = LINK_KINDS[kind];
    if (k.column === t.owner) continue; // action_link.action_id is the owning task, not a link
    for (const r of rows) {
      const id = r[k.column] as string | null | undefined;
      if (!id) continue;
      const x = db.get<Row>(`SELECT ${k.name} AS n FROM ${k.table} WHERE id = ?`, id);
      out.push({ key: `${kind}:${id}`, kind, kindLabel: k.label, label: (x?.n as string) ?? '(deleted)' });
    }
  }
  return out;
}

/** Reads "kind:id" keys from body.links (array) or body.link (comma list); checks each kind is allowed and the item exists. */
function parseLinks(db: Db, body: Row, allowed: LinkKind[], c: Check): ParsedLink[] {
  const raw = Array.isArray(body.links) ? body.links as unknown[] : typeof body.link === 'string' ? body.link.split(',') : [];
  const keys = [...new Set(raw.filter((x): x is string => typeof x === 'string' && x.includes(':')).map(x => x.trim()))];
  const out: ParsedLink[] = [];
  for (const key of keys) {
    const [kind, id] = key.split(':') as [LinkKind, string];
    const k = allowed.includes(kind) ? LINK_KINDS[kind] : undefined;
    if (!k || !db.get(`SELECT id FROM ${k.table} WHERE id = ?`, id)) { c.fail('link', 'One of the linked items no longer exists. Remove it and choose again.'); break; }
    out.push({ kind, column: k.column, id });
  }
  return out;
}

function writeLinks(db: Db, of: keyof typeof LINK_TABLES, ownerId: string, links: ParsedLink[]) {
  const t = LINK_TABLES[of];
  db.run(`DELETE FROM ${t.table} WHERE ${t.owner} = ?`, ownerId);
  for (const l of links) db.insert(t.table, { [t.owner]: ownerId, [l.column]: l.id });
}

/** Validates the note form (SCR-025); shared by add and edit. Links are optional (owner request, 25 Nov 2026), so a note can be captured in one line. */
function noteValues(db: Db, body: Row) {
  const note = text(body.text);
  const c = new Check().require('text', note, 'Enter the note.');
  const links = parseLinks(db, body, KIND_ORDER, c);
  if (text(body.followUp) && !isDate(body.followUp)) c.fail('followUp', 'Enter a valid date.');
  c.done();
  return { values: { note_text: note, reason: text(body.reason), owner: text(body.owner), follow_up_date: text(body.followUp) }, links };
}

export function saveNote(db: Db, body: Row) {
  const { values, links } = noteValues(db, body);
  return db.tx(() => {
    const id = db.insert('daily_note', { ...values, note_date: isDate(body.date) ? body.date : today(db) });
    writeLinks(db, 'note', id, links);
    return id;
  });
}

/** The day a note belongs to; edits follow that day's read-only rule. */
export function noteDate(db: Db, id: string) {
  const n = db.get<Row>('SELECT note_date FROM daily_note WHERE id = ?', id);
  if (!n) throw new NotFoundError('Note');
  return n.note_date as string;
}

/** Edit a note or decision (owner request, 23 Oct 2026). It stays on its day. */
export function updateNote(db: Db, id: string, body: Row) {
  const { values, links } = noteValues(db, body);
  return db.tx(() => { noteDate(db, id); db.update('daily_note', id, values); writeLinks(db, 'note', id, links); return id; });
}

/** Place a task in a Time Matrix quadrant, or take it out (null), from the matrix on Today (owner request, 23 Oct 2026). */
export function setQuadrant(db: Db, id: string, body: Row) {
  const quadrant = text(body.quadrant);
  new Check().oneOf('quadrant', quadrant, QUADRANT, 'Choose a quadrant.').done();
  return db.tx(() => {
    const a = getAction(db, id);
    db.update('action', id, { time_matrix_quadrant: quadrant });
    db.audit('Placement change', quadrant ? `“${a.description}” placed in quadrant ${quadrant}` : `“${a.description}” taken out of the Time Matrix`, 'F11');
  });
}
