// Rule-based stand-in for the AI mentor, ported from the mockup (v11). Follows the same behaviour rules (CC-07, D-046):
// asks one clarifying question when context is missing, names the principle behind every suggestion, never decides for the user.
import type { MentorProvider, MentorReply, MentorRequest } from './provider.ts';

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
      text: `“${task.description}” advances your Big Rock “${rock.title}”. ${task.scheduled ? 'It already has time in your calendar.' : slot ? `You have a free hour today at ${slot}; I’d protect it.` : 'I’d give it protected time today.'}` };
    if (n === 1) return { kind: 'Clarifying question', principle: null, text: task
      ? `Before I suggest anything, I need a little more context. “${task.description}” isn’t linked to a Big Rock or goal. What result does it lead to, and does it have a deadline?${task.rescheduleCount >= 3 ? ` It has been rescheduled ${task.rescheduleCount} times.` : ''}`
      : `What would you give up to make room for “${about}”, and who is expecting it?` };

    const due = /today|tomorrow|friday|deadline|due|by |urgent|this week/.test(low);
    return { kind: 'Suggestion', principle: `${HABIT3}; Epictetus on what is up to us`, text: due
      ? `Since it has a deadline, give it a short protected slot${slot ? ` — ${slot} today is free` : ''}, and keep it away from your Big Rock time. Do the minimum that meets the deadline.`
      : 'It doesn’t advance this week’s Big Rocks and has no deadline. I’d postpone it to next week, or decline it if no one is relying on it. If it protects a relationship, it may still be worth keeping.' };
  }
}
