// AI mentor provider interface (D-037 open: provider is configurable; "simulated" is the default).
// A provider only proposes. It never writes planner records (D-006); the server validates every proposal before storing it,
// and nothing in the plan changes until the user accepts or changes a suggestion.
import type { MentorType, Quadrant, TurnKind } from '../../shared/domain.ts';

export interface MentorContext {
  /** Plain-language summary of the user's direction and plan, built from their records. */
  plan: {
    mission: string | null;
    values: string[];
    goals: { outcome: string; role: string }[];
    bigRocks: { title: string; result: string; role: string; goal: string | null; scheduled: boolean }[];
    todayTasks: { description: string; priority: string; status: string; bigRock: string | null; goal: string | null; rescheduleCount: number; scheduled: boolean; carriedFrom?: string | null }[];
  };
  freeSlot: string | null;
}

export interface MentorRequest {
  type: MentorType;
  about: string;
  /** Earlier turns, oldest first, the user's latest message last. */
  turns: { speaker: 'User' | 'AI mentor'; kind: TurnKind; text: string }[];
  context: MentorContext;
}

export interface MentorReply { kind: Exclude<TurnKind, 'Message'>; text: string; principle: string | null }

/** F11: an item to place in the Time Matrix. */
export interface QuadrantItem {
  key: string; kind: 'Action' | 'BigRock' | 'CalendarEntry'; description: string;
  priority?: string | null; status?: string; bigRock?: string | null; goal?: string | null; category?: string; rescheduleCount?: number;
}
export interface QuadrantProposal { key: string; quadrant: Quadrant; reason: string }

/** F09: an item in the week the user could decline, defer or delegate. */
export interface FeasibilityItem {
  key: string; kind: 'Action' | 'BigRock' | 'CalendarEntry'; label: string;
  quadrant?: Quadrant | null; priority?: string | null; rescheduleCount?: number; bigRock?: string | null; status?: string;
}
export interface FeasibilityProposal { key: string; disposition: 'Decline' | 'Defer' | 'Delegate'; reason: string }

/** F18: a conflict and the moves the planner found possible; the mentor picks one and explains the trade-off. */
export interface ConflictCase {
  moving: { title: string; date: string; start: string; end: string; isBigRock: boolean };
  other: { title: string; start: string; end: string; source: string | null; isBigRock: boolean };
  candidates: { date: string; start: string; end: string; gapAfterMin: number | null; nextTitle: string | null }[];
  weekFocus: string | null;
}
export interface AdjustmentProposal { candidate: number; tradeOff: string; reason: string; principle: string }

export interface MentorProvider {
  readonly name: string;
  reply(req: MentorRequest): Promise<MentorReply>;
  quadrants(items: QuadrantItem[]): Promise<QuadrantProposal[]>;
  feasibility(items: FeasibilityItem[], week: { focus: string | null; bigRockCount: number }): Promise<FeasibilityProposal[]>;
  adjustment(c: ConflictCase): Promise<AdjustmentProposal>;
}

export async function createProvider(env = process.env): Promise<MentorProvider> {
  if ((env.MENTOR_PROVIDER || 'simulated').toLowerCase() === 'claude') {
    const { ClaudeMentor } = await import('./claude.ts');
    return new ClaudeMentor(env.MENTOR_MODEL || 'claude-opus-5-5');
  }
  const { SimulatedMentor } = await import('./simulated.ts');
  return new SimulatedMentor();
}
