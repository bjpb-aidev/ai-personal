// AI mentor provider interface (D-037 open: provider is configurable; "simulated" is the default).
// A provider only produces the next mentor turn. It never writes planner records (D-006).
import type { MentorType, TurnKind } from '../../shared/domain.ts';

export interface MentorContext {
  /** Plain-language summary of the user's direction and plan, built from their records. */
  plan: {
    mission: string | null;
    values: string[];
    goals: { outcome: string; role: string }[];
    bigRocks: { title: string; result: string; role: string; scheduled: boolean }[];
    todayTasks: { description: string; priority: string; status: string; bigRock: string | null; rescheduleCount: number; scheduled: boolean }[];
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

export interface MentorProvider {
  readonly name: string;
  reply(req: MentorRequest): Promise<MentorReply>;
}

export async function createProvider(env = process.env): Promise<MentorProvider> {
  if ((env.MENTOR_PROVIDER || 'simulated').toLowerCase() === 'claude') {
    const { ClaudeMentor } = await import('./claude.ts');
    return new ClaudeMentor(env.MENTOR_MODEL || 'claude-opus-5-5');
  }
  const { SimulatedMentor } = await import('./simulated.ts');
  return new SimulatedMentor();
}
