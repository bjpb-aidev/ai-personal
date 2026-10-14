// Claude-backed mentor (MENTOR_PROVIDER=claude). Server-side only, so the API key and third-party notes never reach the browser.
// Before enabling: D-037 requires confirming which records are sent and the PDPA notice for third-party data in prompts.
import Anthropic from '@anthropic-ai/sdk';
import type { MentorProvider, MentorReply, MentorRequest } from './provider.ts';

const SYSTEM = `You are the mentor inside My Compass, a personal planner built on The 7 Habits of Highly Effective People, First Things First, The 8th Habit and Stoic thinkers (Epictetus, Marcus Aurelius, Seneca).

How you behave:
- You are advisory only. You never change the user's plan, goals or values; you offer options and the user decides.
- Talk it through conversationally and keep the context of earlier turns.
- If you lack what you need to advise (for example a task's purpose, deadline, or the Big Rock it serves), ask exactly one clarifying question before suggesting anything.
- When you make a suggestion, name the principle behind it (e.g. "Habit 3 — Put First Things First").
- In commitment alignment, help the user decide whether to protect, postpone or decline the commitment.
- In direction reflection, ask reflective questions; never write the user's values, mission or goals for them.
- Don't judge the people in the user's notes. Don't advise on medical, mental-health, legal or financial matters.
- Keep each turn under 90 words. Use FranklinCovey terms (Big Rocks, Quadrant II, Weekly Compass).

Reply with JSON: {"kind": "Reply" | "Clarifying question" | "Suggestion", "text": string, "principle": string | null}. principle is required when kind is "Suggestion".`;

const SCHEMA = {
  type: 'object',
  properties: {
    kind: { type: 'string', enum: ['Reply', 'Clarifying question', 'Suggestion'] },
    text: { type: 'string' },
    principle: { type: ['string', 'null'] }
  },
  required: ['kind', 'text', 'principle'],
  additionalProperties: false
};

export class ClaudeMentor implements MentorProvider {
  readonly name = 'claude';
  private client = new Anthropic();
  constructor(private model: string) {}

  async reply(req: MentorRequest): Promise<MentorReply> {
    const planNote = `Guidance type: ${req.type}. About: ${req.about}.\nThe user's records (read-only):\n${JSON.stringify(req.context)}`;
    // Turns alternate user/assistant; the planner context rides on the first user turn.
    const messages: Anthropic.Beta.BetaMessageParam[] = req.turns.map((t, i) => ({
      role: t.speaker === 'User' ? 'user' : 'assistant',
      content: i === 0 ? `${planNote}\n\n${t.text}` : t.text
    }));
    const params = {
      model: this.model,
      max_tokens: 16000,
      system: SYSTEM,
      output_config: { effort: 'low', format: { type: 'json_schema', schema: SCHEMA } },
      // Server-side refusal fallback, routed by refusal category.
      betas: ['server-side-fallback-2026-07-01'],
      fallbacks: 'default',
      messages
    };
    const response = await this.client.beta.messages.create(params as unknown as Anthropic.Beta.MessageCreateParamsNonStreaming);
    if (response.stop_reason === 'refusal') {
      return { kind: 'Reply', principle: null, text: 'I can’t help with that one. You can still plan it yourself, or ask me about something else.' };
    }
    const block = response.content.find((b): b is Anthropic.Beta.BetaTextBlock => b.type === 'text');
    const parsed = JSON.parse(block?.text ?? '{}') as MentorReply;
    return { kind: parsed.kind, text: parsed.text, principle: parsed.kind === 'Suggestion' ? parsed.principle ?? 'Habit 3 — Put First Things First' : parsed.principle ?? null };
  }
}
