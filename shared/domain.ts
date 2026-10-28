// Enumerations from the Data Entity Specification v0.6. Status values must only use these (DoD 5.4).

export const GOAL_STATUS = ['Active', 'Paused', 'Closed'] as const;
export type GoalStatus = (typeof GOAL_STATUS)[number];

export const MONTHLY_ITEM_TYPE = ['Fixed commitment', 'Milestone', 'Monthly outcome'] as const;
export type MonthlyItemType = (typeof MONTHLY_ITEM_TYPE)[number];

export const PLAN_STATUS = ['Draft', 'Confirmed'] as const;
export type PlanStatus = (typeof PLAN_STATUS)[number];

export const BIG_ROCK_STATUS = ['Planned', 'In progress', 'Completed', 'Deferred', 'Dropped'] as const; // D-019
export type BigRockStatus = (typeof BIG_ROCK_STATUS)[number];

export const PRIORITY_CLASS = ['A', 'B', 'C'] as const;
export type PriorityClass = (typeof PRIORITY_CLASS)[number];

export const QUADRANT = ['I', 'II', 'III', 'IV'] as const;
export type Quadrant = (typeof QUADRANT)[number];

export const ACTION_STATUS = ['Not started', 'In progress', 'Completed', 'Rescheduled', 'Delegated', 'Removed'] as const; // D-019
export type ActionStatus = (typeof ACTION_STATUS)[number];

export const ENTRY_CATEGORY = ['Big Rock', 'Focused work', 'Relationship activity', 'Renewal activity', 'Personal commitment'] as const;
export type EntryCategory = (typeof ENTRY_CATEGORY)[number];

export const MENTOR_TYPE = ['Direction reflection', 'Commitment alignment'] as const;
export type MentorType = (typeof MENTOR_TYPE)[number];

export const TURN_KIND = ['Message', 'Reply', 'Clarifying question', 'Suggestion'] as const;
export type TurnKind = (typeof TURN_KIND)[number];

/** Actor recorded on audit records (US-002-AC01, AC07). */
export type AuditActor = 'User' | 'Planner' | 'AI mentor';

// ---------- Record shapes returned by the API ----------

export interface Value { id: string; name: string; meaning: string | null; behaviour: string | null; createdAt: string; linkedTasks?: number; linkedNotes?: number }
export interface MissionStatement {
  id: string; version: number; isCurrent: boolean; text: string;
  contribution: string | null; character: string | null; relationships: string | null; boundaries: string | null; createdAt: string;
}
export interface ContributionStatement { id: string; version: number; isCurrent: boolean; purpose: string; capabilities: string | null; contribution: string | null; createdAt: string }
export interface Person { id: string; name: string; relationshipNote: string | null }
export interface Role {
  id: string; name: string; responsibilities: string | null; desiredContribution: string | null; isActive: boolean;
  people: Person[]; activeGoals: number;
}
export interface Goal {
  id: string; roleId: string; roleName: string; outcome: string; measure: string | null; targetDate: string | null;
  milestone: string | null; reviewDate: string | null; status: GoalStatus;
}
export interface GoalReview { id: string; goalId: string; reviewedOn: string; assessment: string; decision: string }
export interface MonthlyItem { id: string; type: MonthlyItemType; description: string; date: string | null; roleId: string | null; roleName: string | null }
export interface WeeklyPlan { id: string | null; weekStart: string; focus: string | null; constraints: string | null; status: PlanStatus; createdAt: string | null }
export interface BigRock {
  id: string; weeklyPlanId: string; weekStart: string; roleId: string; roleName: string; goalId: string | null; goalOutcome: string | null;
  responsibility: string | null; title: string; result: string; quadrant: Quadrant | null; unscheduledReason: string | null;
  status: BigRockStatus; scheduled: boolean;
}
export interface DailyPlan { id: string | null; date: string; outcome: string | null; bigRockId: string | null }
export interface Session { id: string; date: string; start: string; end: string }
export interface Action {
  id: string; description: string; dailyPlanDate: string | null; month: string | null;
  priority: PriorityClass | null; sequence: number | null; quadrant: Quadrant | null; planningResponse: string | null;
  status: ActionStatus; rescheduledDate: string | null; delegatedOwnerId: string | null; delegatedOwnerName: string | null;
  bigRockId: string | null; bigRockTitle: string | null; rescheduleCount: number; captured: boolean; sessions: Session[];
  /** Carry-forward: times moved to a later day's list, and the day it was first planned for (null if never carried). */
  carryCount: number; firstPlannedDate: string | null;
  /** Big Rocks, goals, roles and values the task links to (27 Oct 2026). */
  links: NoteLink[];
}
/** A note's link to a task, Big Rock, goal, role or value; key is "kind:id". */
export interface NoteLink { key: string; kind: 'action' | 'bigrock' | 'goal' | 'role' | 'value'; kindLabel: string; label: string }
export interface DailyNote { id: string; text: string; reason: string | null; owner: string | null; followUp: string | null; links: NoteLink[]; linkLabel: string; createdAt: string;
  /** Journal stamp in the planner's time zone: recorded on (date, HH:MM) and last edited, if edited. */
  recordedDate: string; recordedTime: string; editedDate: string | null; editedTime: string | null }
export interface CalendarEntry {
  id: string; title: string; date: string; start: string; end: string; category: EntryCategory;
  bigRockId: string | null; actionId: string | null; depositId: string | null; renewalId: string | null; voicePlanId: string | null; overlaps: boolean;
}
/** `by` is the user's display name for actor User, otherwise "Planner" or "AI mentor". */
export interface AuditRecord { id: string; at: string; type: string; what: string; feature: string; actor: AuditActor; by: string }
export interface MentorTurn { n: number; speaker: 'User' | 'AI mentor'; kind: TurnKind; text: string; principle: string | null; at: string }
export interface MentorConversation { id: string; type: MentorType; context: string; at: string; decision: string | null; turns: MentorTurn[] }

// ---------- Tier 3 ----------
export const PROVIDER = ['Google Calendar', 'Microsoft Outlook'] as const; // D-001
export type Provider = (typeof PROVIDER)[number];
export const CONNECTION_STATUS = ['Connected', 'Needs re-authorisation', 'Error', 'Disconnected'] as const; // D-025
export type ConnectionStatus = (typeof CONNECTION_STATUS)[number];
export const INFLUENCE_STATUS = ['Action identified', 'Outside my influence'] as const; // D-013
export const DIMENSION = ['Physical', 'Mental', 'Social/Emotional', 'Spiritual'] as const;
export type Dimension = (typeof DIMENSION)[number];

/** The credential (secret iCal link) is never part of this shape (US-019-AC06). */
export interface Connection {
  id: string; provider: Provider; account: string; calendarName: string | null; status: ConnectionStatus;
  lastRefreshedAt: string | null; lastError: string | null; hasCredential: boolean; eventCount: number;
}
export interface ExternalEvent { id: string; title: string; date: string; start: string; end: string; source: Provider; overlaps: boolean; allDay: boolean }
export interface Concern { id: string; concern: string; status: (typeof INFLUENCE_STATUS)[number]; action: string | null; recorded: string }
export interface Deposit { id: string; personId: string; personName: string; description: string; date: string; kept: boolean; weekStart: string }
export interface Preparation { id: string; subject: string; date: string; parties: { personId: string; personName: string; needs: string; winWin: string | null }[] }
export interface Synergy { id: string; perspectives: string; options: string | null; outcome: string; date: string }
export interface Delegation { id: string; ownerId: string; ownerName: string; result: string; purpose: string | null; guidelines: string | null; actionId: string | null; actionDescription: string | null; date: string }
export interface VoicePlan { id: string; personId: string; personName: string; strengths: string | null; action: string; purpose: string | null }
export interface Renewal { id: string; dimension: Dimension; activity: string; date: string | null; time: string | null; reflection: string | null; done: boolean; weekStart: string }
export interface PersonSummary extends Person { roles: { id: string; name: string }[]; lastDeposit: Deposit | null; nextDeposit: Deposit | null }
// ---------- Tier 4: AI suggestion cards (CC-08) ----------
export interface SuggestionCard {
  kind: 'adjustment' | 'feasibility' | 'quadrant'; id: string; what: string; why: string | null; tradeOff: string | null; principle: string;
  where: [string, string]; date?: string; entryId?: string; disposition?: 'Decline' | 'Defer' | 'Delegate';
  suggestedQuadrant?: Quadrant; itemKind?: 'Action' | 'BigRock' | 'CalendarEntry'; itemId?: string;
}
export interface PlanItem {
  id: string; itemKind: 'Action' | 'BigRock' | 'CalendarEntry'; itemId: string; label: string; suggestedByAI: boolean;
  suggested: 'Decline' | 'Defer' | 'Delegate' | null; reason: string | null; response: 'Accepted' | 'Changed' | 'Ignored' | null;
  disposition: 'Decline' | 'Defer' | 'Delegate' | null; delegationId: string | null;
}