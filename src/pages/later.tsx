// Routes whose stories belong to later tiers resolve to a clear page instead of a blank canvas (US-001-AC10, AC11).
import { Ic } from '../ui/icons.tsx';
import { PageHeader } from '../ui/components.tsx';

const LATER: Record<string, [string, string, string]> = {
  habits: ['7 Habits', 'Tier 5', 'Where each habit shows up in your week, from your own records.'],
  stoic: ['Stoic Teachings', 'Tier 5', 'Judgement, agency, fairness and moderation, shown against your week.'],
  'review-day': ['Daily review', 'Tier 5', 'Compare the day’s outcome with what happened and record a lesson for tomorrow.'],
  'review-week': ['Weekly review', 'Tier 5', 'Did the week advance what mattered? What should change next week?'],
  'review-month': ['Monthly reflection', 'Tier 5', 'Review outcomes, relationships, renewal and capacity.'],
  indicators: ['Indicators', 'Tier 5', 'Big Rocks completed and scheduled, and repeatedly deferred items — without scoring you.'],
  'goal-review': ['Review goal', 'Tier 5', 'Assess progress against the success measure and decide to continue, revise, pause or close.']
};

export const isLater = (r: string) => r in LATER;

export function LaterPage({ route }: { route: string }) {
  const [title, tier, what] = LATER[route];
  return <>
    <PageHeader title={title} />
    <div className="state"><Ic name="clock" size="lg" /><h4>Coming in a later release ({tier})</h4><p>{what}</p>
      <a className="btn btn-outline" href="#today">Back to Today</a></div>
  </>;
}
