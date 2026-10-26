// M5 — conversational mentor (F25, F26; D-046). Each conversation is a MentorInteraction and each message a MentorTurn (D-018).
import type { Db, Row } from '../db.ts';
import { Check, NotFoundError, text } from '../http.ts';
import { today } from '../context.ts';
import { MENTOR_TYPE } from '../../shared/domain.ts';
import type { MentorConversation, MentorType } from '../../shared/domain.ts';
import { fromMin, toMin } from '../../shared/dates.ts';
import type { MentorContext, MentorProvider } from './provider.ts';
import { getMission, listGoals, listValues } from '../services/direction.ts';
import { getDay } from '../services/planning.ts';
import { itemsBetween } from '../calendars/conflicts.ts';

const feature = (type: MentorType) => (type === 'Direction reflection' ? 'F25' : 'F26');

function conversation(db: Db, id: string): MentorConversation {
  const r = db.get<Row>('SELECT * FROM mentor_interaction WHERE id = ?', id);
  if (!r) throw new NotFoundError('Conversation');
  return {
    id, type: r.interaction_type as MentorType, context: r.context_feature as string, at: r.interaction_at as string, decision: r.user_decision as string | null,
    turns: db.all<Row>('SELECT * FROM mentor_turn WHERE mentor_interaction_id = ? ORDER BY turn_number', id).map(t => ({
      n: Number(t.turn_number), speaker: t.speaker as 'User' | 'AI mentor', kind: t.turn_kind as MentorConversation['turns'][number]['kind'],
      text: t.turn_content as string, principle: t.principle as string | null, at: t.turn_at as string
    }))
  };
}

export function recentConversations(db: Db, limit = 10) {
  return db.all<Row>(`SELECT i.*, (SELECT COUNT(*) FROM mentor_turn t WHERE t.mentor_interaction_id = i.id) AS turns
      FROM mentor_interaction i ORDER BY i.interaction_at DESC LIMIT ?`, limit)
    .map(r => ({ id: r.id as string, type: r.interaction_type as string, context: r.context_feature as string, at: r.interaction_at as string, turns: Number(r.turns), decision: r.user_decision as string | null }));
}

/** First free hour between 13:00 and 20:00 today, around native entries and external events (for "Pick a time slot"). */
export function freeSlot(db: Db): [string, string] | null {
  const d = today(db);
  const busy = itemsBetween(db, d, d).filter(e => e.startAt.slice(0, 10) === d).map(e => [toMin(e.startAt.slice(11, 16)), e.endAt.slice(0, 10) > d ? 24 * 60 : toMin(e.endAt.slice(11, 16))]);
  for (let m = 13 * 60; m + 60 <= 20 * 60; m += 30) if (!busy.some(([s, e]) => s < m + 60 && e > m)) return [fromMin(m), fromMin(m + 60)];
  return null;
}

function mentorContext(db: Db): MentorContext {
  const day = getDay(db, today(db));
  const slot = freeSlot(db);
  return {
    plan: {
      mission: getMission(db).current?.text ?? null,
      values: listValues(db).map(v => v.name),
      goals: listGoals(db).filter(g => g.status === 'Active').map(g => ({ outcome: g.outcome, role: g.roleName })),
      bigRocks: day.bigRocks.map(b => ({ title: b.title, result: b.result, role: b.roleName, goal: b.goalOutcome, scheduled: b.scheduled })),
      // Today's open tasks plus unfinished ones carried forward from earlier days (26 Oct 2026). "Moved" counts
      // reschedules and carries; a reschedule followed by a pull is one move, so the larger of the two is used.
      todayTasks: [...day.tasks, ...day.carried].filter(t => t.status !== 'Completed' && t.status !== 'Removed').map(t => ({
        description: t.description, priority: `${t.priority ?? ''}${t.sequence ?? ''}`, status: t.status, bigRock: t.bigRockTitle,
        goal: day.bigRocks.find(b => b.id === t.bigRockId)?.goalOutcome ?? null,
        rescheduleCount: Math.max(t.rescheduleCount, t.carryCount), scheduled: t.sessions.length > 0,
        carriedFrom: t.dailyPlanDate && t.dailyPlanDate < day.date ? (t.firstPlannedDate ?? t.dailyPlanDate) : null
      }))
    },
    freeSlot: slot ? `${slot[0]}–${slot[1]}` : null
  };
}

function addTurn(db: Db, id: string, speaker: 'User' | 'AI mentor', kind: string, content: string, principle: string | null = null) {
  const n = Number(db.get<Row>('SELECT COALESCE(MAX(turn_number), 0) AS n FROM mentor_turn WHERE mentor_interaction_id = ?', id)!.n) + 1;
  db.insert('mentor_turn', { mentor_interaction_id: id, turn_number: n, speaker, turn_kind: kind, turn_content: content, principle, turn_at: db.stamp() }, speaker === 'User' ? 'User' : 'AI mentor');
}

/** Send a user message (new conversation when id is omitted) and record the mentor's reply. */
export async function send(db: Db, provider: MentorProvider, body: Row, id?: string) {
  const message = text(body.message);
  const c = new Check().require('message', message, 'Write a message to the mentor.');
  if (!id) c.require('type', body.type, 'Choose the type of guidance.').oneOf('type', body.type, MENTOR_TYPE, 'Choose the type of guidance.').require('about', text(body.about), 'Choose what it is about.');
  c.done();
  const convId = id ?? db.tx(() => {
    const newId = db.insert('mentor_interaction', { interaction_at: db.stamp(), interaction_type: body.type, context_feature: text(body.about) });
    db.audit('Mentor interaction', `${body.type}: ${text(body.about)}`, feature(body.type as MentorType), 'User');
    return newId;
  });
  db.tx(() => addTurn(db, convId, 'User', 'Message', message!));
  const conv = conversation(db, convId);
  const reply = await provider.reply({ type: conv.type, about: conv.context, turns: conv.turns.map(t => ({ speaker: t.speaker, kind: t.kind, text: t.text })), context: mentorContext(db) });
  db.tx(() => {
    addTurn(db, convId, 'AI mentor', reply.kind, reply.text, reply.kind === 'Suggestion' ? reply.principle ?? 'Habit 3 — Put First Things First' : reply.principle);
    db.audit('Mentor interaction', `${reply.kind}: ${reply.text.length > 120 ? reply.text.slice(0, 120) + '…' : reply.text}`, feature(conv.type), 'AI mentor');
  });
  return conversation(db, convId);
}

/** Record the user's decision (Protect, Postpone, Decline, Edit my mission, No change). Nothing in the plan changes here (D-006). */
export function decide(db: Db, id: string, body: Row) {
  const decision = text(body.decision);
  new Check().require('decision', decision, 'Choose a decision.').done();
  return db.tx(() => {
    const conv = conversation(db, id);
    db.update('mentor_interaction', id, { user_decision: decision });
    db.audit('Mentor interaction', `Your decision on “${conv.context}”: ${decision}`, feature(conv.type), 'User');
    return conversation(db, id);
  });
}

export const getConversation = conversation;
