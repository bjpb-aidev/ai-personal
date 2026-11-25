import { useEffect } from 'react';
import { QueryClientProvider } from '@tanstack/react-query';
import { RouterProvider, href, useRouter } from './lib/router.tsx';
import { queryClient } from './lib/queries.ts';
import { ViewDateProvider } from './lib/viewdate.tsx';
import { Modal, ToastProvider } from './ui/feedback.tsx';
import { IconSprite } from './ui/icons.tsx';
import { Shell } from './shell/Shell.tsx';
import { Planner, tabFor } from './shell/Planner.tsx';
import { TodayPage } from './pages/today.tsx';
import { WeekPage } from './pages/week.tsx';
import { CalendarPage } from './pages/calendar.tsx';
import { MonthPage } from './pages/month.tsx';
import { GoalDetailPage, GoalsPage, MissionPage, RolesPage, ValuesPage } from './pages/compass.tsx';
import { AuditPage } from './pages/audit.tsx';
import { ConversationsPage, DelegationsPage, DevelopingPage, PeoplePage, PersonPage } from './pages/people.tsx';
import { InfluencePage } from './pages/influence.tsx';
import { ConnectionsPage } from './pages/connections.tsx';
import { DailyReviewPage, GoalReviewForm, IndicatorsPage, MonthlyReflectionPage, WeeklyReviewPage } from './pages/reviews.tsx';
import { HabitsPage, StoicPage } from './pages/foundation.tsx';
import { InkPage } from './pages/ink.tsx';
import { NotebookPage } from './pages/notebook.tsx';
import { TrackerForm, TrackersPage } from './pages/tracker.tsx';
import * as F from './pages/forms.tsx';
import { PlanWeekPage, SearchPage } from './pages/find.tsx';
import { useViewDate } from './lib/viewdate.tsx';
import { isDate } from '../shared/dates.ts';

const TITLES: Record<string, string> = {
  today: 'Today', week: 'Week plan', calendar: 'Calendar', month: 'Month', compass: 'Mission', mission: 'Mission', search: 'Search', 'plan-week': 'Plan your week', values: 'Values', roles: 'Roles', goals: 'Goals', goal: 'Goal',
  audit: 'Audit Trail', connections: 'Calendar Connections', 'new-task': 'New Task', 'edit-outcome': 'Edit Main Outcome', 'new-note': 'New Note',
  'new-bigrock': 'New Big Rock', 'edit-week': 'Edit Weekly Focus', 'new-monthly-item': 'New Monthly Item', 'new-entry': 'New Calendar Entry',
  'edit-entry': 'Edit Calendar Entry', 'new-value': 'New Value', 'edit-value': 'Edit Value', 'edit-mission': 'Edit Mission', 'edit-voice': 'Edit Voice',
  'new-role': 'New Role', 'new-goal': 'New Goal', 'edit-goal': 'Edit Goal', people: 'People', person: 'Person', conversations: 'Conversations',
  delegations: 'Delegations', developing: 'Developing Others', influence: 'Circle of Influence', 'new-deposit': 'Plan Deposit', 'new-renewal': 'Plan Renewal',
  'new-prep': 'Prepare a Conversation', 'new-synergy': 'Record Synergy Outcome', 'new-delegation': 'New Delegation', 'new-voice': 'New Development Plan', 'new-concern': 'Record a Concern',
  habits: '7 Habits', stoic: 'Stoic Teachings', 'review-day': 'Daily Review', 'review-week': 'Weekly Review', 'review-month': 'Monthly Reflection',
  indicators: 'Indicators', 'goal-review': 'Review Goal', 'revise-adjustment': 'Revise Adjustment', ink: 'Handwritten Page', notebook: 'Notebook', trackers: 'Daily Tracker', 'new-tracker': 'Tracker'
};

function Page({ name, params }: { name: string; params: Record<string, string> }) {
  switch (name) {
    case 'today': return <TodayPage />;
    case 'week': return <WeekPage />;
    case 'calendar': return <CalendarPage />;
    case 'month': return <MonthPage />;
    case 'compass': case 'mission': return <MissionPage />;
    case 'search': return <SearchPage />;
    case 'plan-week': return <PlanWeekPage />;
    case 'values': return <ValuesPage />;
    case 'roles': return <RolesPage />;
    case 'goals': return <GoalsPage />;
    case 'goal': return <GoalDetailPage id={params.id ?? ''} />;
    case 'audit': return <AuditPage />;
    case 'connections': return <ConnectionsPage />;
    case 'people': return <PeoplePage />;
    case 'person': return <PersonPage id={params.id ?? ''} />;
    case 'conversations': return <ConversationsPage />;
    case 'delegations': return <DelegationsPage />;
    case 'developing': return <DevelopingPage />;
    case 'influence': return <InfluencePage />;
    case 'new-deposit': return <F.DepositForm params={params} />;
    case 'new-renewal': return <F.RenewalForm />;
    case 'new-prep': return <F.PrepForm />;
    case 'new-synergy': return <F.SynergyForm />;
    case 'new-delegation': return <F.DelegationForm params={params} />;
    case 'new-voice': return <F.VoicePlanForm params={params} />;
    case 'new-concern': return <F.ConcernForm />;
    case 'revise-adjustment': return <F.ReviseAdjustmentForm id={params.id ?? ''} />;
    case 'review-day': return <DailyReviewPage />;
    case 'review-week': return <WeeklyReviewPage />;
    case 'review-month': return <MonthlyReflectionPage />;
    case 'indicators': return <IndicatorsPage />;
    case 'goal-review': return <GoalReviewForm id={params.id ?? ''} />;
    case 'habits': return <HabitsPage />;
    case 'stoic': return <StoicPage />;
    case 'ink': return <InkPage />;
    case 'notebook': return <NotebookPage />;
    case 'trackers': return <TrackersPage />;
    case 'new-tracker': return <TrackerForm id={params.id} />;
    case 'new-value': return <F.ValueForm />;
    case 'edit-value': return <F.ValueForm id={params.id} />;
    case 'edit-mission': return <F.MissionForm />;
    case 'edit-voice': return <F.VoiceForm />;
    case 'new-role': return <F.RoleForm />;
    case 'new-goal': return <F.GoalForm />;
    case 'edit-goal': return <F.GoalForm id={params.id} />;
    case 'new-monthly-item': return <F.MonthlyItemForm />;
    case 'edit-week': return <F.WeekFocusForm />;
    case 'new-bigrock': return <F.BigRockForm />;
    case 'edit-outcome': return <F.OutcomeForm />;
    case 'new-task': return <F.TaskForm id={params.id} list={params.list} quadrant={params.quadrant} />;
    case 'new-note': return <F.NoteForm id={params.id} />;
    case 'new-entry': return <F.EntryForm params={params} />;
    case 'edit-entry': return <F.EntryForm id={params.id} params={params} />;
    default: return <NotFound />;
  }
}

function NotFound() {
  return <div className="state"><h4>Page not found</h4><p>That address doesn’t match a page in My Compass.</p><a className="btn btn-primary" href="#today">Go to Today</a></div>;
}

function Routed() {
  const { route, pending, resolvePending } = useRouter();
  const { name, params } = route;
  useEffect(() => {
    const t = TITLES[name] ?? 'My Compass';
    document.title = `${params.id && name.startsWith('new-') ? t.replace(/^New /, 'Edit ') : t} · My Compass`;
    document.getElementById('canvas')?.scrollTo(0, 0);
  }, [name, params.id]);
  // "#mentor" opens the companion instead of navigating away (CC-07).
  useEffect(() => { if (name === 'mentor') { history.replaceState(null, '', '#today'); window.dispatchEvent(new CustomEvent('mc:mentor', { detail: {} })); } }, [name]);
  // The Compass tab lives at #compass; older #mission bookmarks still open it (25 Nov 2026).
  useEffect(() => { if (name === 'mission') history.replaceState(null, '', href('compass', params)); }, [name, params]);
  // ?date=YYYY-MM-DD on any planner address turns the planner to that date (used by search results, nudges and Plan your week).
  const view = useViewDate();
  useEffect(() => {
    if (!isDate(params.date)) return;
    view.set(params.date);
    const { date: _d, ...rest } = params;
    history.replaceState(null, '', href(name, rest));
  }, [params.date]); // eslint-disable-line react-hooks/exhaustive-deps
  const routeName = name === 'mentor' ? 'today' : name === 'mission' ? 'compass' : name;
  const inPlanner = !!tabFor(routeName);
  const active = routeName === 'audit' ? 'audit' : routeName === 'connections' ? 'connections' : routeName === 'notebook' ? 'notebook' : routeName === 'search' ? 'search' : 'today';
  return <Shell active={active}>
    {inPlanner ? <Planner route={routeName}><Page name={routeName} params={params} /></Planner> : <Page name={routeName} params={params} />}
    {pending && <Modal title="Discard your changes?" onClose={() => resolvePending(false)} initialFocus="[data-safe]"
      footer={<><button className="btn btn-ghost" onClick={() => resolvePending(true)}>Discard</button><button className="btn btn-primary" data-safe onClick={() => resolvePending(false)}>Keep editing</button></>}>
      <p>You have unsaved changes on this page.</p></Modal>}
  </Shell>;
}

export function App() {
  return <QueryClientProvider client={queryClient}><RouterProvider><ViewDateProvider><ToastProvider>
    <IconSprite /><Routed />
  </ToastProvider></ViewDateProvider></RouterProvider></QueryClientProvider>;
}
