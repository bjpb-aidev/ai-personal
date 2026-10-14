// Claude-backed mentor (MENTOR_PROVIDER=claude). Server-side only, so the API key and third-party notes never reach the browser.
// Before enabling: D-037 requires confirming which records are sent and the PDPA notice for third-party data in prompts.
import Anthropic from '@anthropic-ai/sdk';
import type {
  AdjustmentProposal, ConflictCase, FeasibilityItem, FeasibilityProposal, MentorProvider, MentorReply, MentorRequest, QuadrantItem, QuadrantProposal
} from './provider.ts';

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

  /** One structured-output call; returns null when the request is refused. */
  private async json<T>(system: string, messages: Anthropic.Beta.BetaMessageParam[], schema: object): Promise<T | null> {
    const params = {
      model: this.model,
      max_tokens: 16000,
      system,
      output_config: { effort: 'low', format: { type: 'json_schema', schema } },
      // Server-side refusal fallback, routed by refusal category.
      betas: ['server-side-fallback-2026-07-01'],
      fallbacks: 'default',
      messages
    };
    const response = await this.client.beta.messages.create(params as unknown as Anthropic.Beta.MessageCreateParamsNonStreaming);
    if (response.stop_reason === 'refusal') return null;
    const block = response.content.find((b): b is Anthropic.Beta.BetaTextBlock => b.type === 'text');
    return JSON.parse(block?.text ?? 'null') as T;
  }

  async reply(req: MentorRequest): Promise<MentorReply> {
    const planNote = `Guidance type: ${req.type}. About: ${req.about}.\nThe user's records (read-only):\n${JSON.stringify(req.context)}`;
    // Turns alternate user/assistant; the planner context rides on the first user turn.
    const messages: Anthropic.Beta.BetaMessageParam[] = req.turns.map((t, i) => ({
      role: t.speaker === 'User' ? 'user' : 'assistant',
      content: i === 0 ? `${planNote}\n\n${t.text}` : t.text
    }));
    const parsed = await this.json<MentorReply>(SYSTEM, messages, SCHEMA);
    if (!parsed) return { kind: 'Reply', principle: null, text: 'I can’t help with that one. You can still plan it yourself, or ask me about something else.' };
    return { kind: parsed.kind, text: parsed.text, principle: parsed.kind === 'Suggestion' ? parsed.principle ?? 'Habit 3 — Put First Things First' : parsed.principle ?? null };
  }

  async quadrants(items: QuadrantItem[]): Promise<QuadrantProposal[]> {
    const out = await this.json<{ placements: QuadrantProposal[] }>(SUGGEST,
      [{ role: 'user', content: `Suggest a Time Matrix quadrant (I urgent+important, II important not urgent, III urgent not important, IV neither) for each item, with a one-sentence reason. Use each item's key.\n${JSON.stringify(items)}` }],
      { type: 'object', additionalProperties: false, required: ['placements'], properties: { placements: { type: 'array', items: {
        type: 'object', additionalProperties: false, required: ['key', 'quadrant', 'reason'],
        properties: { key: { type: 'string' }, quadrant: { type: 'string', enum: ['I', 'II', 'III', 'IV'] }, reason: { type: 'string' } } } } } });
    return out?.placements ?? [];
  }

  async feasibility(items: FeasibilityItem[], week: { focus: string | null; bigRockCount: number }): Promise<FeasibilityProposal[]> {
    const out = await this.json<{ items: FeasibilityProposal[] }>(SUGGEST,
      [{ role: 'user', content: `Weekly focus: ${week.focus ?? '(none)'}; Big Rocks this week: ${week.bigRockCount}. Suggest at most four items the user could decline, defer or delegate so the week stays feasible, each with a one-sentence reason. Suggest nothing if the week looks feasible. Use each item's key.\n${JSON.stringify(items)}` }],
      { type: 'object', additionalProperties: false, required: ['items'], properties: { items: { type: 'array', items: {
        type: 'object', additionalProperties: false, required: ['key', 'disposition', 'reason'],
        properties: { key: { type: 'string' }, disposition: { type: 'string', enum: ['Decline', 'Defer', 'Delegate'] }, reason: { type: 'string' } } } } } });
    return out?.items ?? [];
  }

  async adjustment(c: ConflictCase): Promise<AdjustmentProposal> {
    const out = await this.json<AdjustmentProposal>(SUGGEST,
      [{ role: 'user', content: `Two commitments overlap. Pick the candidate move (by index) that best preserves the week's most important outcome, explain why in one sentence, and state the trade-off in one sentence.\n${JSON.stringify(c)}` }],
      { type: 'object', additionalProperties: false, required: ['candidate', 'tradeOff', 'reason', 'principle'],
        properties: { candidate: { type: 'integer' }, tradeOff: { type: 'string' }, reason: { type: 'string' }, principle: { type: 'string' } } });
    return out ?? { candidate: 0, tradeOff: 'Keeps the full block at the nearest free time.', reason: `“${c.other.title}” overlaps “${c.moving.title}”.`, principle: 'Put First Things First' };
  }
}

const SUGGEST = `You advise inside My Compass, a personal planner built on The 7 Habits, First Things First and Stoic thinkers.
Your suggestions are advisory: the user accepts, changes or dismisses each one. Never judge the people mentioned. Be brief and concrete.`;
