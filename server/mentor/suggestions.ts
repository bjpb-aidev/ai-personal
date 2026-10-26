// Tier 4 — AI suggestions decided by the user (D-006): Time Matrix placements (F11), plan feasibility (F09) and conflict
// adjustments (F18/F19). Suggestions are generated on demand, stored with the AI output marked, and change nothing until the
// user accepts or changes them. Every suggestion and every response is audited.
import type { Db, Row } from '../db.ts';
import { Check, NotFoundError, text } from '../http.ts';
import { plannerUser, today } from '../context.ts';
import type { MentorProvider, QuadrantItem, FeasibilityItem, ConflictCase } from './provider.ts';
import type { PlanItem, Quadrant, SuggestionCard } from '../../shared/domain.ts';
import { QUADRANT } from '../../shared/domain.ts';
import { addDays, fromMin, isDate, isTime, shortDate, toMin, weekStartOf } from '../../shared/dates.ts';
import { itemsBetween } from '../calendars/conflicts.ts';
import { updateEntry } from '../services/calendar.ts';

const TABLE = { Action: 'action', BigRock: 'big_rock', CalendarEntry: 'calendar_entry' } as const;
type ItemKind = keyof typeof TABLE;
const isKind = (k: unknown): k is ItemKind => typeof k === 'string' && k in TABLE;

// ---------------------------------------------------------------- generation

let inflight: Promise<void> | null = null;
/** Generate any missing suggestions. Single-flight, so several pages opening at once share one run. */
export function refreshSuggestions(db: Db, provider: MentorProvider) {
  if (!inflight) inflight = (async () => {
    await suggestQuadrants(db, provider);
    await assessFeasibility(db, provider);
    await recommendAdjustments(db, provider);
  })().finally(() => { inflight = null; });
  return inflight;
}

function weekOf(db: Db) {
  const t = today(db);
  const ws = weekStartOf(t, plannerUser(db).weekStartDay);
  return { t, ws, we: addDays(ws, 6) };
}

/** Today's open tasks, this week's open Big Rocks and today's free-standing entries that have no quadrant suggestion yet. */
function quadrantCandidates(db: Db): (QuadrantItem & { id: string })[] {
  const { t, ws } = weekOf(db);
  const tasks = db.all<Row>(`SELECT a.id, a.description, a.priority_class, a.status, b.title AS rock, g.desired_outcome AS goal,
      MAX((SELECT COUNT(*) FROM action_status_change c WHERE c.action_id = a.id AND c.new_status = 'Rescheduled'), (SELECT COUNT(*) FROM action_carry k WHERE k.action_id = a.id)) AS resched
      FROM action a JOIN daily_plan d ON d.id = a.daily_plan_id LEFT JOIN big_rock b ON b.id = a.big_rock_id LEFT JOIN goal g ON g.id = b.goal_id
      WHERE d.plan_date = ? AND a.status NOT IN ('Completed','Removed') AND a.suggested_quadrant IS NULL`, t)
    .map(r => ({ id: r.id as string, key: `Action:${r.id}`, kind: 'Action' as const, description: r.description as string, priority: r.priority_class as string,
      status: r.status as string, bigRock: r.rock as string | null, goal: r.goal as string | null, rescheduleCount: Number(r.resched) }));
  const rocks = db.all<Row>(`SELECT b.id, b.title, g.desired_outcome AS goal FROM big_rock b JOIN weekly_plan w ON w.id = b.weekly_plan_id LEFT JOIN goal g ON g.id = b.goal_id
      WHERE w.week_start = ? AND b.status NOT IN ('Completed','Dropped') AND b.suggested_quadrant IS NULL`, ws)
    .map(r => ({ id: r.id as string, key: `BigRock:${r.id}`, kind: 'BigRock' as const, description: r.title as string, goal: r.goal as string | null }));
  const entries = db.all<Row>(`SELECT id, title, entry_category FROM calendar_entry WHERE substr(start_at, 1, 10) = ? AND action_id IS NULL AND big_rock_id IS NULL AND suggested_quadrant IS NULL`, t)
    .map(r => ({ id: r.id as string, key: `CalendarEntry:${r.id}`, kind: 'CalendarEntry' as const, description: r.title as string, category: r.entry_category as string }));
  return [...tasks, ...rocks, ...entries];
}

async function suggestQuadrants(db: Db, provider: MentorProvider) {
  const items = quadrantCandidates(db);
  if (!items.length) return;
  const proposals = await provider.quadrants(items.map(({ id: _id, ...i }) => i));
  db.tx(() => {
    for (const p of proposals) {
      const item = items.find(i => i.key === p.key);
      if (!item || !QUADRANT.includes(p.quadrant) || !text(p.reason)) continue; // validate: only offered items, only real quadrants
      db.update(TABLE[item.kind], item.id, { suggested_quadrant: p.quadrant, quadrant_suggestion_reason: p.reason }, 'AI mentor');
      db.audit('AI suggestion', `Quadrant ${p.quadrant} suggested for “${item.description}”`, 'F11', 'AI mentor');
    }
  });
}

async function assessFeasibility(db: Db, provider: MentorProvider) {
  const { ws, we } = weekOf(db);
  const plan = db.get<Row>('SELECT id, weekly_focus, feasibility_assessed_at FROM weekly_plan WHERE week_start = ?', ws);
  if (!plan || plan.feasibility_assessed_at) return;
  const actions = db.all<Row>(`SELECT a.id, a.description, a.priority_class, a.status, COALESCE(a.time_matrix_quadrant, a.suggested_quadrant) AS q, b.title AS rock,
      MAX((SELECT COUNT(*) FROM action_status_change c WHERE c.action_id = a.id AND c.new_status = 'Rescheduled'), (SELECT COUNT(*) FROM action_carry k WHERE k.action_id = a.id)) AS resched
      FROM action a JOIN daily_plan d ON d.id = a.daily_plan_id LEFT JOIN big_rock b ON b.id = a.big_rock_id
      WHERE d.plan_date BETWEEN ? AND ? AND a.status NOT IN ('Completed','Removed')`, ws, we);
  const rocks = db.all<Row>(`SELECT id, title FROM big_rock WHERE weekly_plan_id = ? AND status NOT IN ('Completed','Dropped') ORDER BY created_at`, plan.id);
  const items: (FeasibilityItem & { id: string })[] = [
    ...rocks.map(r => ({ id: r.id as string, key: `BigRock:${r.id}`, kind: 'BigRock' as const, label: r.title as string })),
    ...actions.map(a => ({ id: a.id as string, key: `Action:${a.id}`, kind: 'Action' as const, label: a.description as string, quadrant: a.q as Quadrant | null,
      priority: a.priority_class as string, status: a.status as string, bigRock: a.rock as string | null, rescheduleCount: Number(a.resched) }))
  ];
  const proposals = items.length ? await provider.feasibility(items.map(({ id: _id, ...i }) => i), { focus: plan.weekly_focus as string | null, bigRockCount: rocks.length }) : [];
  db.tx(() => {
    for (const p of proposals.slice(0, 4)) {
      const item = items.find(i => i.key === p.key);
      if (!item || !['Decline', 'Defer', 'Delegate'].includes(p.disposition) || !text(p.reason)) continue;
      if (db.get(`SELECT id FROM plan_adjustment_item WHERE weekly_plan_id = ? AND item_kind = ? AND item_id = ?`, plan.id, item.kind, item.id)) continue;
      db.insert('plan_adjustment_item', { weekly_plan_id: plan.id, item_kind: item.kind, item_id: item.id, item_label: item.label, suggested_by_ai: 1,
        suggested_disposition: p.disposition, suggestion_reason: p.reason }, 'AI mentor');
      db.audit('AI suggestion', `${p.disposition} “${item.label}” suggested`, 'F09', 'AI mentor');
    }
    db.update('weekly_plan', plan.id as string, { feasibility_assessed_at: db.stamp() }, 'AI mentor');
  });
}

/** Free slots of the same length for the entry being moved, nearest to its current time; same day first, then the next day. */
function candidates(db: Db, entry: { id: string; date: string; start: string; end: string }) {
  const dur = toMin(entry.end) - toMin(entry.start);
  const out: ConflictCase['candidates'] = [];
  for (const date of [entry.date, addDays(entry.date, 1)]) {
    const busy = itemsBetween(db, date, date).filter(i => i.id !== entry.id && i.startAt.slice(0, 10) <= date && i.endAt.slice(0, 10) >= date)
      .map(i => ({ s: i.startAt.slice(0, 10) < date ? 0 : toMin(i.startAt.slice(11, 16)), e: i.endAt.slice(0, 10) > date ? 24 * 60 : toMin(i.endAt.slice(11, 16)), title: i.title }));
    const slots: { s: number; dist: number }[] = [];
    for (let s = 6 * 60; s + dur <= 21 * 60; s += 30)
      if (!busy.some(b => b.s < s + dur && b.e > s)) slots.push({ s, dist: date === entry.date ? Math.abs(s - toMin(entry.start)) : 10_000 + s });
    for (const { s } of slots.sort((a, b) => a.dist - b.dist).slice(0, 3 - out.length)) {
      const next = busy.filter(b => b.s >= s + dur).sort((a, b) => a.s - b.s)[0];
      out.push({ date, start: fromMin(s), end: fromMin(s + dur), gapAfterMin: next ? next.s - (s + dur) : null, nextTitle: next?.title ?? null });
    }
    if (out.length) break;
  }
  return out;
}

async function recommendAdjustments(db: Db, provider: MentorProvider) {
  const open = db.all<Row>(`SELECT c.id FROM schedule_conflict c WHERE c.conflict_status = 'Open'
      AND NOT EXISTS (SELECT 1 FROM adjustment_recommendation r WHERE r.schedule_conflict_id = c.id)`);
  for (const c of open) {
    const parts = db.all<Row>(`SELECT p.calendar_entry_id, p.external_calendar_event_id, e.title, e.start_at, e.end_at, e.entry_category, e.big_rock_id,
        x.title AS x_title, x.start_at AS x_start, x.end_at AS x_end, k.provider
        FROM conflict_participant p LEFT JOIN calendar_entry e ON e.id = p.calendar_entry_id LEFT JOIN external_calendar_event x ON x.id = p.external_calendar_event_id
        LEFT JOIN external_calendar_connection k ON k.id = x.connection_id WHERE p.schedule_conflict_id = ?`, c.id);
    const natives = parts.filter(p => p.calendar_entry_id);
    if (!natives.length || parts.length < 2) continue;
    const isRock = (p: Row) => p.entry_category === 'Big Rock' || !!p.big_rock_id;
    // Preserve the most important outcome: Big Rocks keep their time, and commitments made with other people move last.
    // Among equals, the later one moves.
    const STAY = { 'Focused work': 0, 'Renewal activity': 1, 'Personal commitment': 2, 'Relationship activity': 3, 'Big Rock': 4 } as Record<string, number>;
    const rank = (p: Row) => (isRock(p) ? 4 : STAY[p.entry_category as string] ?? 2);
    const moving = [...natives].sort((a, b) => rank(a) - rank(b) || String(b.start_at).localeCompare(String(a.start_at)))[0];
    const other = parts.find(p => p !== moving)!;
    const m = { id: moving.calendar_entry_id as string, date: (moving.start_at as string).slice(0, 10), start: (moving.start_at as string).slice(11, 16), end: (moving.end_at as string).slice(11, 16) };
    const cands = candidates(db, m);
    if (!cands.length) continue;
    const plan = db.get<Row>('SELECT weekly_focus FROM weekly_plan WHERE week_start = ?', weekOf(db).ws);
    const ext = !!other.external_calendar_event_id;
    const proposal = await provider.adjustment({
      moving: { title: moving.title as string, ...m, isBigRock: isRock(moving) },
      other: { title: (ext ? other.x_title : other.title) as string || 'Busy', start: ((ext ? other.x_start : other.start_at) as string).slice(11, 16),
        end: ((ext ? other.x_end : other.end_at) as string).slice(11, 16), source: ext ? (other.provider === 'Microsoft Outlook' ? 'Outlook' : 'Google') : null, isBigRock: !ext && isRock(other) },
      candidates: cands, weekFocus: (plan?.weekly_focus as string) ?? null
    });
    const pick = cands[Number.isInteger(proposal.candidate) && proposal.candidate >= 0 && proposal.candidate < cands.length ? proposal.candidate : 0];
    const what = `Move “${moving.title}” to ${pick.start}–${pick.end}${pick.date !== m.date ? ` on ${shortDate(pick.date)}` : ''}`;
    db.tx(() => {
      db.insert('adjustment_recommendation', { schedule_conflict_id: c.id, calendar_entry_id: m.id, suggested_date: pick.date, suggested_start: pick.start, suggested_end: pick.end,
        trade_off_explanation: text(proposal.tradeOff) ?? 'Keeps the full block at the nearest free time.', suggested_adjustment: what,
        suggestion_reason: text(proposal.reason), principle: text(proposal.principle) ?? 'Put First Things First' }, 'AI mentor');
      db.audit('AI suggestion', what, 'F18', 'AI mentor');
    });
  }
}

// ---------------------------------------------------------------- pending cards (US-029-AC02)

export function listPending(db: Db): SuggestionCard[] {
  const { t, ws } = weekOf(db);
  const cards: SuggestionCard[] = [];
  for (const r of db.all<Row>(`SELECT r.* FROM adjustment_recommendation r JOIN schedule_conflict c ON c.id = r.schedule_conflict_id
      WHERE c.conflict_status = 'Open' AND r.user_decision IS NULL AND r.closed_reason IS NULL ORDER BY r.suggested_date, r.suggested_start`)) {
    const e = db.get<Row>('SELECT start_at FROM calendar_entry WHERE id = ?', r.calendar_entry_id);
    const day = (e?.start_at as string ?? '').slice(0, 10);
    cards.push({ kind: 'adjustment', id: r.id as string, what: r.suggested_adjustment as string, why: r.suggestion_reason as string | null, tradeOff: r.trade_off_explanation as string,
      principle: r.principle as string, where: day === t ? ['On Today', 'today'] : ['On Calendar', 'calendar'], date: day, entryId: r.calendar_entry_id as string });
  }
  for (const p of db.all<Row>(`SELECT p.* FROM plan_adjustment_item p JOIN weekly_plan w ON w.id = p.weekly_plan_id
      WHERE w.week_start = ? AND p.suggested_by_ai = 1 AND p.user_response IS NULL ORDER BY p.created_at`, ws))
    cards.push({ kind: 'feasibility', id: p.id as string, what: `${p.suggested_disposition}: ${p.item_label}`, why: p.suggestion_reason as string, tradeOff: null,
      principle: 'First Things First · plan feasibility', where: ['On Week plan', 'week'], disposition: p.suggested_disposition as SuggestionCard['disposition'],
      itemKind: p.item_kind as ItemKind, itemId: p.item_id as string });
  const quad = (kind: ItemKind, label: string, rows: Row[], where: [string, string]) => { for (const r of rows) cards.push({
    kind: 'quadrant', id: `${kind}:${r.id}`, what: `Place “${r[label]}” in Quadrant ${r.suggested_quadrant}`,
    why: `${r.quadrant_suggestion_reason}.${r.time_matrix_quadrant ? ` You placed it in Quadrant ${r.time_matrix_quadrant}.` : ' Not placed yet.'}`,
    tradeOff: null, principle: 'Habit 3 · Time Matrix', where, suggestedQuadrant: r.suggested_quadrant as Quadrant, itemKind: kind, itemId: r.id as string }); };
  // A card shows only while the suggestion differs from the user's placement and hasn't been answered (US-014-AC02).
  const pending = (a: string) => `${a}.suggested_quadrant IS NOT NULL AND ${a}.quadrant_response IS NULL AND (${a}.time_matrix_quadrant IS NULL OR ${a}.time_matrix_quadrant <> ${a}.suggested_quadrant)`;
  quad('Action', 'description', db.all(`SELECT a.* FROM action a JOIN daily_plan d ON d.id = a.daily_plan_id
      WHERE d.plan_date = ? AND a.status NOT IN ('Completed','Removed') AND ${pending('a')} ORDER BY a.priority_class, a.sequence_number`, t), ['On Today', 'today']);
  quad('BigRock', 'title', db.all(`SELECT b.* FROM big_rock b JOIN weekly_plan w ON w.id = b.weekly_plan_id
      WHERE w.week_start = ? AND b.status NOT IN ('Completed','Dropped') AND ${pending('b')}`, ws), ['On Week plan', 'week']);
  quad('CalendarEntry', 'title', db.all(`SELECT e.* FROM calendar_entry e WHERE substr(e.start_at, 1, 10) = ? AND ${pending('e')}`, t), ['On Today', 'today']);
  return cards;
}

// ---------------------------------------------------------------- decisions

/** F19 Accept or Dismiss. Accept applies the suggested times to the native entry; external events are never changed. */
export function decideAdjustment(db: Db, id: string, body: Row) {
  const decision = body.decision;
  new Check().oneOf('decision', decision, ['Accepted', 'Rejected'], 'Choose Accept or Dismiss.').require('decision', decision, 'Choose Accept or Dismiss.').done();
  return db.tx(() => {
    const r = pendingAdjustment(db, id);
    db.update('adjustment_recommendation', id, { user_decision: decision, decided_at: db.stamp() });
    db.audit('AI suggestion', `${r.suggested_adjustment} — ${decision === 'Accepted' ? 'Accepted' : 'Dismissed'}`, 'F19');
    if (decision === 'Accepted') updateEntry(db, r.calendar_entry_id as string, { how: 'moved', date: r.suggested_date, start: r.suggested_start, end: r.suggested_end });
    return { date: r.suggested_date as string, start: r.suggested_start as string, end: r.suggested_end as string };
  });
}

/** F19 Change (SCR-026): the user's own times, applied; RevisedAdjustment records what they chose and why. */
export function reviseAdjustment(db: Db, id: string, body: Row) {
  const c = new Check();
  if (!isTime(body.start)) c.fail('start', 'Enter the new start time.');
  if (!isTime(body.end)) c.fail('end', 'Enter the new end time.');
  else if (isTime(body.start) && body.end <= body.start) c.fail('end', 'End time must be after the start time.');
  if (text(body.date) && !isDate(body.date)) c.fail('date', 'Enter a valid date.');
  c.done();
  return db.tx(() => {
    const r = pendingAdjustment(db, id);
    const date = text(body.date) ?? (r.suggested_date as string);
    const revised = `Move to ${shortDate(date)} ${body.start}–${body.end}${text(body.reason) ? ` — ${text(body.reason)}` : ''}`;
    db.update('adjustment_recommendation', id, { user_decision: 'Revised', revised_adjustment: revised, decided_at: db.stamp() });
    db.audit('AI suggestion', `${r.suggested_adjustment} — changed by you: ${revised}`, 'F19');
    updateEntry(db, r.calendar_entry_id as string, { how: 'moved', date, start: body.start, end: body.end });
    return { date, start: body.start as string, end: body.end as string };
  });
}

export function getAdjustment(db: Db, id: string) {
  const r = db.get<Row>(`SELECT r.*, e.title, e.start_at, e.end_at FROM adjustment_recommendation r JOIN calendar_entry e ON e.id = r.calendar_entry_id WHERE r.id = ?`, id);
  if (!r) throw new NotFoundError('Suggestion');
  return { id, what: r.suggested_adjustment as string, why: r.suggestion_reason as string | null, tradeOff: r.trade_off_explanation as string,
    entryTitle: r.title as string, current: { date: (r.start_at as string).slice(0, 10), start: (r.start_at as string).slice(11, 16), end: (r.end_at as string).slice(11, 16) },
    suggested: { date: r.suggested_date as string, start: r.suggested_start as string, end: r.suggested_end as string }, decided: r.user_decision != null || r.closed_reason != null };
}

function pendingAdjustment(db: Db, id: string) {
  const r = db.get<Row>('SELECT * FROM adjustment_recommendation WHERE id = ?', id);
  if (!r) throw new NotFoundError('Suggestion');
  if (r.user_decision || r.closed_reason) new Check().fail('decision', 'This suggestion has already been decided.').done();
  return r;
}

/** F09: Accept (suggested disposition), Change (chosen disposition) or Dismiss (Ignored, no disposition). */
export function respondFeasibility(db: Db, id: string, body: Row) {
  const response = body.response as string;
  const c = new Check().oneOf('response', response, ['Accepted', 'Changed', 'Ignored'], 'Choose a response.').require('response', response, 'Choose a response.');
  if (response === 'Changed') c.oneOf('disposition', body.disposition, ['Decline', 'Defer', 'Delegate'], 'Choose Decline, Defer or Delegate.').require('disposition', body.disposition, 'Choose Decline, Defer or Delegate.');
  c.done();
  return db.tx(() => {
    const p = db.get<Row>('SELECT * FROM plan_adjustment_item WHERE id = ?', id);
    if (!p) throw new NotFoundError('Suggestion');
    if (p.user_response) new Check().fail('response', 'This suggestion has already been decided.').done();
    const disposition = response === 'Accepted' ? p.suggested_disposition : response === 'Changed' ? body.disposition : null;
    db.update('plan_adjustment_item', id, { user_response: response, disposition });
    db.audit('AI suggestion', `${p.suggested_disposition} “${p.item_label}” — ${response === 'Ignored' ? 'Ignored' : response === 'Accepted' ? 'Accepted' : `Changed to ${disposition}`}`, 'F09');
    return { disposition, itemKind: p.item_kind as string, itemId: p.item_id as string };
  });
}

/** F09: an item the user chooses to decline, defer or delegate without a suggestion (SuggestedByAI = false). */
export function addPlanItem(db: Db, body: Row) {
  const [kind, itemId] = String(body.item ?? '').split(':');
  const c = new Check().oneOf('disposition', body.disposition, ['Decline', 'Defer', 'Delegate'], 'Choose Decline, Defer or Delegate.').require('disposition', body.disposition, 'Choose Decline, Defer or Delegate.');
  const row = isKind(kind) ? db.get<Row>(`SELECT * FROM ${TABLE[kind]} WHERE id = ?`, itemId) : undefined;
  if (!row) c.fail('item', 'Choose the item.');
  if (!isDate(body.weekStart)) c.fail('item', 'Choose the week.');
  c.done();
  const label = (row!.description ?? row!.title) as string;
  return db.tx(() => {
    const plan = db.get<Row>('SELECT id FROM weekly_plan WHERE week_start = ?', body.weekStart) ?? { id: db.insert('weekly_plan', { week_start: body.weekStart, plan_status: 'Draft' }) };
    const id = db.insert('plan_adjustment_item', { weekly_plan_id: plan.id, item_kind: kind, item_id: itemId, item_label: label, suggested_by_ai: 0, disposition: body.disposition });
    db.audit('Plan change', `${body.disposition} “${label}” (your choice)`, 'F09');
    return id;
  });
}

export function listPlanItems(db: Db, weekStart: string): PlanItem[] {
  return db.all<Row>(`SELECT p.* FROM plan_adjustment_item p JOIN weekly_plan w ON w.id = p.weekly_plan_id WHERE w.week_start = ? AND (p.suggested_by_ai = 0 OR p.user_response IS NOT NULL) ORDER BY p.created_at`, weekStart)
    .map(p => ({ id: p.id as string, itemKind: p.item_kind as PlanItem['itemKind'], itemId: p.item_id as string, label: p.item_label as string, suggestedByAI: !!p.suggested_by_ai,
      suggested: p.suggested_disposition as PlanItem['suggested'], reason: p.suggestion_reason as string | null, response: p.user_response as PlanItem['response'],
      disposition: p.disposition as PlanItem['disposition'], delegationId: p.stewardship_delegation_id as string | null }));
}

/** Re-run the mentor's feasibility check for a week (e.g. after adding items). */
export function reassessWeek(db: Db, weekStart: string) {
  db.tx(() => { const p = db.get<Row>('SELECT id FROM weekly_plan WHERE week_start = ?', weekStart); if (p) db.update('weekly_plan', p.id as string, { feasibility_assessed_at: null }); });
}

/** F11: Accept sets the user's quadrant to the suggestion, Change to their choice; Dismiss keeps theirs. The AI never writes TimeMatrixQuadrant. */
export function respondQuadrant(db: Db, kind: string, id: string, body: Row) {
  const response = body.response as string;
  const c = new Check().oneOf('response', response, ['Accepted', 'Changed', 'Not adopted'], 'Choose a response.').require('response', response, 'Choose a response.');
  if (response === 'Changed') c.oneOf('quadrant', body.quadrant, QUADRANT, 'Choose a quadrant.').require('quadrant', body.quadrant, 'Choose a quadrant.');
  if (!isKind(kind)) c.fail('kind', 'Unknown item.');
  c.done();
  return db.tx(() => {
    const table = TABLE[kind as ItemKind];
    const r = db.get<Row>(`SELECT * FROM ${table} WHERE id = ?`, id);
    if (!r || !r.suggested_quadrant) throw new NotFoundError('Suggestion');
    const values: Row = { quadrant_response: response };
    if (response === 'Accepted') values.time_matrix_quadrant = r.suggested_quadrant;
    if (response === 'Changed') values.time_matrix_quadrant = body.quadrant;
    db.update(table, id, values);
    const label = (r.description ?? r.title) as string;
    db.audit('AI suggestion', `Quadrant ${r.suggested_quadrant} suggested for “${label}” — ${response === 'Changed' ? `changed to ${body.quadrant}` : response === 'Accepted' ? 'Accepted' : 'not adopted'}`, 'F11');
  });
}
