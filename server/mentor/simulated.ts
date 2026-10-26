// Rule-based stand-in for the AI mentor, ported from the mockup (v11). Follows the same behaviour rules (CC-07, D-046):
// asks one clarifying question when context is missing, names the principle behind every suggestion, never decides for the user.
import type {
  AdjustmentProposal, ConflictCase, FeasibilityItem, FeasibilityProposal, MentorProvider, MentorReply, MentorRequest, QuadrantItem, QuadrantProposal
} from './provider.ts';

const mins = (t: string) => Number(t.slice(0, 2)) * 60 + Number(t.slice(3, 5));

const HABIT2 = 'Habit 2 — Begin with the End in Mind';
const HABIT3 = 'Habit 3 — Put First Things First';

export class SimulatedMentor implements MentorProvider {
  readonly name = 'simulated';

  async reply(req: MentorRequest): Promise<MentorReply> {
    const { type, about, turns, context } = req;
    const userTurns = turns.filter(t => t.speaker === 'User');
    const n = userTurns.length;
    const msg = userTurns[n - 1]?.text ?? '';
    const low = msg.toLowerCase();
    const hasSuggestion = turns.some(t => t.kind === 'Suggestion');
    const task = context.plan.todayTasks.find(t => t.description === about);
    const rock = task?.bigRock ? context.plan.bigRocks.find(b => b.title === task.bigRock) : undefined;
    const slot = context.freeSlot;

    if (hasSuggestion) {
      if (/why|reason|explain/.test(low)) return {
        kind: 'Reply', principle: type === 'Direction reflection' ? HABIT2 : HABIT3,
        text: 'Because the week’s Big Rocks are where your goals move forward. Time given to work that only feels urgent is taken from them. It’s still your call: protect, postpone or decline.'
      };
      return { kind: 'Reply', principle: null, text: type === 'Direction reflection'
        ? 'Noted. Would you like to edit your mission now, or keep it as it is?'
        : 'Noted. When you’re ready, choose Protect it, Postpone or Decline below. I won’t change anything for you.' };
    }

    if (type === 'Direction reflection') {
      if (n === 1) return { kind: 'Clarifying question', principle: null, text: context.plan.mission
        ? 'Before I suggest anything: which part of your mission feels least protected in this week’s plan?'
        : 'Before I suggest anything: whose lives should be better because of your work in five years?' };
      const quoted = msg.length > 90 ? msg.slice(0, 90) + '…' : msg;
      return { kind: 'Suggestion', principle: HABIT2,
        text: `You said: “${quoted}”. One option is to name it as a boundary in your mission. Another is to keep the mission and make it a Big Rock next week. Both are yours to decide.` };
    }

    if (task && rock && n === 1) return { kind: 'Suggestion', principle: HABIT3,
      text: `“${task.description}” advances your Big Rock “${rock.title}”${rock.goal ? ` (goal: ${rock.goal})` : ''}. ${task.scheduled ? 'It already has time in your calendar.' : slot ? `You have a free hour today at ${slot}; I’d protect it.` : 'I’d give it protected time today.'}` };
    if (n === 1) return { kind: 'Clarifying question', principle: null, text: task
      ? `Before I suggest anything, I need a little more context. “${task.description}” isn’t linked to a Big Rock or goal. What result does it lead to, and does it have a deadline?${task.rescheduleCount >= 3 ? ` It has been moved forward ${task.rescheduleCount} times.` : ''}`
      : `What would you give up to make room for “${about}”, and who is expecting it?` };

    const due = /today|tomorrow|friday|deadline|due|by |urgent|this week/.test(low);
    return { kind: 'Suggestion', principle: `${HABIT3}; Epictetus on what is up to us`, text: due
      ? `Since it has a deadline, give it a short protected slot${slot ? ` — ${slot} today is free` : ''}, and keep it away from your Big Rock time. Do the minimum that meets the deadline.`
      : 'It doesn’t advance this week’s Big Rocks and has no deadline. I’d postpone it to next week, or decline it if no one is relying on it. If it protects a relationship, it may still be worth keeping.' };
  }

  // ---------- F11 Time Matrix placement ----------
  async quadrants(items: QuadrantItem[]): Promise<QuadrantProposal[]> {
    return items.map((i): QuadrantProposal => {
      const d = i.description.toLowerCase();
      if (i.kind === 'BigRock') return { key: i.key, quadrant: 'II', reason: 'Big Rocks are Quadrant II by design: important, and protected before they become urgent' };
      if (i.kind === 'CalendarEntry') return { key: i.key, quadrant: 'II', reason: `${i.category ?? 'This entry'} is time set aside for what matters before it becomes urgent` };
      if ((i.rescheduleCount ?? 0) >= 3) return { key: i.key, quadrant: 'II', reason: `Important enough to keep coming back (moved forward ${i.rescheduleCount} times); it needs protected time, not another carry-over` };
      if (i.bigRock && i.status === 'In progress') return { key: i.key, quadrant: 'I', reason: 'Under way today and tied to your Big Rock' };
      if (i.bigRock) return { key: i.key, quadrant: 'II', reason: `Moves your Big Rock “${i.bigRock}” forward` };
      if (/\b(reply|respond|email|call back|request|asks?|chase|vendor|urgent|asap)\b/.test(d)) return { key: i.key, quadrant: 'III', reason: 'Urgent for someone else, but not tied to your goals; it may be better redirected or delegated' };
      if (i.priority === 'C') return { key: i.key, quadrant: 'IV', reason: 'Neither urgent nor tied to a goal this week' };
      if (i.priority === 'A') return { key: i.key, quadrant: 'I', reason: 'Ranked vital for today and not yet done' };
      return { key: i.key, quadrant: 'II', reason: 'Important, but not urgent today' };
    });
  }

  // ---------- F09 Plan feasibility ----------
  async feasibility(items: FeasibilityItem[], week: { focus: string | null; bigRockCount: number }): Promise<FeasibilityProposal[]> {
    const out: FeasibilityProposal[] = [];
    for (const i of items) {
      if (i.kind !== 'Action' || i.status === 'Delegated') continue;
      if ((i.rescheduleCount ?? 0) >= 3) out.push({ key: i.key, disposition: 'Defer', reason: `Moved forward ${i.rescheduleCount} times; either protect 30 minutes for it this week or move it to next week deliberately` });
      else if (i.quadrant === 'III') out.push({ key: i.key, disposition: 'Delegate', reason: 'Routine and time-bound; someone else could own the result while you protect your Big Rocks' });
      else if (i.quadrant === 'IV') out.push({ key: i.key, disposition: 'Decline', reason: 'Neither urgent nor tied to a goal this week; letting it go frees time for what matters' });
    }
    if (week.bigRockCount > 5) for (const b of items.filter(i => i.kind === 'BigRock').slice(5))
      out.push({ key: b.key, disposition: 'Defer', reason: `${week.bigRockCount} Big Rocks is more than a week usually holds; deferring this one protects the others` });
    return out.slice(0, 4);
  }

  // ---------- F18 Plan adjustment: the first (nearest) candidate the planner found ----------
  async adjustment(c: ConflictCase): Promise<AdjustmentProposal> {
    const pick = c.candidates[0];
    const dur = mins(c.moving.end) - mins(c.moving.start);
    const after = pick.nextTitle == null ? 'nothing else follows it that day.'
      : pick.gapAfterMin === 0 ? `ends right before “${pick.nextTitle}” with no buffer.` : `leaves ${pick.gapAfterMin} minutes before “${pick.nextTitle}”.`;
    const tradeOff = `Keeps the full ${dur} minutes; ${after}${pick.date !== c.moving.date ? ' It moves to another day.' : ''}`;
    const who = `“${c.other.title}” (${c.other.source ? c.other.source + ', ' : ''}${c.other.start}–${c.other.end})`;
    const why = `${who} overlaps “${c.moving.title}”.${c.other.source ? ' External events can’t be moved from here.' : c.other.isBigRock ? ' Your Big Rock keeps its time.' : ''}`;
    return { candidate: 0, tradeOff, reason: why, principle: 'Put First Things First' };
  }
}
