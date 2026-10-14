import { QueryClient, useQuery, useQueryClient } from '@tanstack/react-query';
import { api } from './api.ts';
import type {
  Action, AuditRecord, BigRock, CalendarEntry, ContributionStatement, DailyNote, Goal, GoalReview, MentorConversation,
  MissionStatement, MonthlyItem, Person, Role, Value, WeeklyPlan
} from '../../shared/domain.ts';

export const queryClient = new QueryClient({ defaultOptions: { queries: { retry: 1, refetchOnWindowFocus: false, staleTime: 5_000 } } });

export interface Me { id: string; displayName: string; timeZone: string; weekStartDay: number; today: string; weekStart: string; month: string; mentorProvider: string }
export interface DayData {
  date: string; today: string; weekStart: string; plan: { id: string | null; date: string; outcome: string | null; bigRockId: string | null };
  tasks: Action[]; carried: Action[]; notes: DailyNote[]; reviewed: boolean; yesterdayLesson: string | null; bigRocks: BigRock[];
}
export interface WeekData { plan: WeeklyPlan; bigRocks: BigRock[]; mission: string | null; lastWeekChanges: string | null }
export interface MonthData { month: string; label: string; items: MonthlyItem[]; master: Action[] }
export interface GoalData { goal: Goal; bigRocks: { id: string; title: string; result: string; status: string; weekStart: string }[]; reviews: GoalReview[] }
export interface AuditPage { rows: AuditRecord[]; total: number; page: number; pageSize: number; types: string[] }
export interface RecentConversation { id: string; type: string; context: string; at: string; turns: number; decision: string | null }

const q = <T>(key: unknown[], url: string, enabled = true) => useQuery<T>({ queryKey: key, queryFn: () => api.get<T>(url), enabled });

export const useMe = () => q<Me>(['me'], '/me');
export const useValues = () => q<Value[]>(['values'], '/values');
export const useMission = () => q<{ current: MissionStatement | null; earlier: MissionStatement[]; nextVersion: number }>(['mission'], '/mission');
export const useVoice = () => q<{ current: ContributionStatement | null }>(['voice'], '/voice');
export const usePeople = () => q<Person[]>(['people'], '/people');
export const useRoles = () => q<Role[]>(['roles'], '/roles');
export const useGoals = () => q<Goal[]>(['goals'], '/goals');
export const useGoal = (id: string) => q<GoalData>(['goal', id], `/goals/${id}`, !!id);
export const useMonth = (m?: string) => q<MonthData>(['month', m], `/months/${m}`, !!m);
export const useWeek = (ws?: string) => q<WeekData>(['week', ws], `/weeks/${ws}`, !!ws);
export const useDay = (d?: string) => q<DayData>(['day', d], `/days/${d}`, !!d);
export const useAction = (id?: string) => q<Action>(['action', id], `/actions/${id}`, !!id);
export const useCalendar = (from?: string, to?: string) => q<CalendarEntry[]>(['calendar', from, to], `/calendar?from=${from}&to=${to}`, !!from && !!to);
export const useEntry = (id?: string) => q<CalendarEntry>(['entry', id], `/calendar/${id}`, !!id);
export const useAudit = (qs: string) => q<AuditPage>(['audit', qs], `/audit?${qs}`);
export const useRecentConversations = () => q<RecentConversation[]>(['mentor', 'recent'], '/mentor/recent');
export const useConversation = (id?: string | null) => q<MentorConversation>(['mentor', 'conv', id], `/mentor/conversations/${id}`, !!id);
export const useFreeSlot = () => q<{ slot: [string, string] | null }>(['mentor', 'slot'], '/mentor/free-slot');

/** Single user and small data: after any change, refresh everything shown. */
export function useRefresh() {
  const qc = useQueryClient();
  return () => qc.invalidateQueries();
}
