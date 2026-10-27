// M6 Reviews: SCR-016 Daily Review, SCR-017 Weekly Review, SCR-018 Monthly Reflection, SCR-019 Indicators, SCR-009 Review Goal.
import { useQuery } from '@tanstack/react-query';
import { Ic } from '../ui/icons.tsx';
import { Card, Dash, EmptyState, ErrorState, PageHeader, Pill, Skeleton, Status } from '../ui/components.tsx';
import { useToast } from '../ui/feedback.tsx';
import { FormPage, Radios, TextArea, useForm } from '../ui/form.tsx';
import { api } from '../lib/api.ts';
import { useGoal, useRefresh } from '../lib/queries.ts';
import { usePlanMe } from '../lib/viewdate.tsx';
import { href, useRouter } from '../lib/router.tsx';
import type { Action } from '../../shared/domain.ts';
import { addMonths, longDate, monthLabel, shortDate, weekRange } from '../../shared/dates.ts';

const req = (msg: string) => (v: string) => (v.trim() ? undefined : msg);
function useDone() {
  const refresh = useRefresh(); const { toast } = useToast(); const { navigate } = useRouter();
  return async (message: string, to: string) => { await refresh(); toast(message); navigate(to); };
}
const Loading = ({ q, what }: { q: { isLoading: boolean; isError: boolean; refetch: () => unknown }; what: string }) =>
  q.isError ? <ErrorState what={what} retry={() => q.refetch()} /> : <Skeleton />;

// ---------- SCR-016 Daily review ----------
interface DailyReviewData { date: string; plan: { outcome: string | null } | null; completed: number; total: number; open: Action[]; carriedOut?: { id: string; description: string; toDate: string }[]; review: { comparison: string; lesson: string | null } | null }
export function DailyReviewPage() {
  const me = usePlanMe();
  const q = useQuery<DailyReviewData>({ queryKey: ['review', 'day', me.data?.today], queryFn: () => api.get(`/days/${me.data!.today}/review`), enabled: !!me.data });
  if (!q.data) return <Loading q={me.isLoading ? me : q} what="today’s review" />;
  if (!q.data.plan) return <><PageHeader eyebrow="Daily review" title={longDate(q.data.date)} />
    <EmptyState icon="refresh" emptyTitle="No plan to review yet" emptyLine="Set today’s main outcome first; the review compares it with what happened." add={['Set outcome', '#edit-outcome']} /></>;
  return <DailyReviewForm d={q.data} />;
}
function DailyReviewForm({ d }: { d: DailyReviewData }) {
  const done = useDone();
  const initial: Record<string, string> = { comparison: d.review?.comparison ?? '', lesson: d.review?.lesson ?? '' };
  for (const t of d.open) initial[`s-${t.id}`] = '';
  const form = useForm({ initial, rules: { comparison: req('Compare the intended outcome with what happened.') },
    submit: async v => {
      const statuses = Object.fromEntries(d.open.map(t => [t.id, v[`s-${t.id}`]]).filter(([, s]) => s));
      await api.put(`/days/${d.date}/review`, { comparison: v.comparison, lesson: v.lesson, statuses });
      await done('Daily review saved.', '#today');
    } });
  return <FormPage form={form} back={['#today', 'Today']} eyebrow="Daily review · after Seneca" title={longDate(d.date)} submitLabel="Save daily review"
    context={<section className="card"><div className="card-b"><dl className="kv">
      <dt>Intended outcome</dt><dd>{d.plan!.outcome ?? <span className="muted">Not set for this day</span>}</dd><dt>Tasks completed</dt><dd>{d.completed} of {d.total}</dd>{d.carriedOut?.length ? <><dt>Carried forward</dt><dd>{d.carriedOut.length} to a later day</dd></> : null}</dl>
      {d.review && <p className="meta"><Ic name="check" size="sm" /> Saved earlier today. Saving again updates it.</p>}</div></section>}>
    <TextArea f={form.field('comparison')} label="How did the day compare with the outcome you intended?" required />
    {d.open.length > 0 && <fieldset className="field"><legend>Settle open tasks</legend>
      <span className="help">Unfinished tasks carry forward: tomorrow’s page offers them at the top of the task list, with their priority, for you to add. Choose another option only if a task is done or no longer needed.</span>
      {d.open.map(t => <div key={t.id} style={{ marginTop: 8 }}>
        <Radios f={form.field(`s-${t.id}`)} label={`${t.priority}${t.sequence} · ${t.description}`}
          options={[['', 'Carry forward to tomorrow'], ['Completed', 'Completed'], ['Removed', 'Remove']]} /></div>)}
    </fieldset>}
    <TextArea f={form.field('lesson')} label="Lesson" help="It will show under tomorrow’s main outcome as “Yesterday’s lesson”." />
  </FormPage>;
}

// ---------- SCR-017 Weekly review ----------
interface WeeklyReviewData { weekStart: string; bigRocks: { id: string; title: string; status: string; roleName: string }[]; deposits: { kept: number; total: number }; renewal: { done: number; total: number }; review: { advanced: string; obstacles: string | null; changes: string | null } | null }
export function WeeklyReviewPage() {
  const me = usePlanMe();
  const q = useQuery<WeeklyReviewData>({ queryKey: ['review', 'week', me.data?.weekStart], queryFn: () => api.get(`/weeks/${me.data!.weekStart}/review`), enabled: !!me.data });
  if (!q.data) return <Loading q={me.isLoading ? me : q} what="this week’s review" />;
  return <WeeklyReviewForm d={q.data} />;
}
function WeeklyReviewForm({ d }: { d: WeeklyReviewData }) {
  const done = useDone();
  const form = useForm({ initial: { advanced: d.review?.advanced ?? '', obstacles: d.review?.obstacles ?? '', changes: d.review?.changes ?? '' },
    rules: { advanced: req('Say whether the week advanced what mattered.') },
    submit: async v => { await api.put(`/weeks/${d.weekStart}/review`, v); await done('Weekly review saved.', '#week'); } });
  return <FormPage form={form} back={['#week', 'Weekly Compass']} eyebrow="Weekly review" title={`Week of ${weekRange(d.weekStart)}`} submitLabel="Save weekly review"
    context={<section className="card"><div className="card-b">
      <div className="eyebrow">Big Rocks</div>
      {d.bigRocks.length ? <ul className="list" style={{ margin: '0 -16px' }}>{d.bigRocks.map(b => <li key={b.id}><span className="grow"><strong>{b.title}</strong><span className="meta">{b.roleName}</span></span><Status s={b.status} /></li>)}</ul>
        : <p className="meta">No Big Rocks this week.</p>}
      <dl className="kv"><dt>Deposits kept</dt><dd>{d.deposits.kept} of {d.deposits.total}</dd><dt>Renewal done</dt><dd>{d.renewal.done} of {d.renewal.total}</dd></dl>
      <a href="#indicators">See this week’s indicators <Ic name="chev" size="sm" /></a></div></section>}>
    <TextArea f={form.field('advanced')} label="Did the week advance what mattered?" required />
    <TextArea f={form.field('obstacles')} label="What prevented progress?" />
    <TextArea f={form.field('changes')} label="What should change next week?" help="Shown at the start of next week’s planning." />
  </FormPage>;
}

// ---------- SCR-018 Monthly reflection ----------
interface MonthlyData { month: string; label: string; outcomes: { description: string; role: string | null }[]; deposits: { kept: number; total: number }; renewal: { done: number; total: number }; bigRocks: { completed: number; total: number }; reflection: { reflection: string | null; adjustments: string } | null }
export function MonthlyReflectionPage() {
  const me = usePlanMe();
  const q = useQuery<MonthlyData>({ queryKey: ['review', 'month', me.data?.month], queryFn: () => api.get(`/months/${me.data!.month}/reflection`), enabled: !!me.data });
  if (!q.data) return <Loading q={me.isLoading ? me : q} what="this month’s reflection" />;
  return <MonthlyForm d={q.data} />;
}
function MonthlyForm({ d }: { d: MonthlyData }) {
  const done = useDone();
  const next = monthLabel(addMonths(`${d.month}-01`, 1)).split(' ')[0];
  const form = useForm({ initial: { reflection: d.reflection?.reflection ?? '', adjustments: d.reflection?.adjustments ?? '' },
    rules: { adjustments: req(`Record the adjustments for ${next}.`) },
    submit: async v => { await api.put(`/months/${d.month}/reflection`, v); await done('Monthly reflection saved.', '#month'); } });
  return <FormPage form={form} back={['#month', d.label]} eyebrow="Monthly reflection" title={d.label} submitLabel="Save reflection"
    context={<section className="card"><div className="card-b"><dl className="kv">
      <dt>Monthly outcomes</dt><dd>{d.outcomes.length ? d.outcomes.map(o => `${o.description}${o.role ? ` (${o.role})` : ''}`).join('; ') : <Dash />}</dd>
      <dt>Big Rocks completed</dt><dd>{d.bigRocks.completed} of {d.bigRocks.total}</dd>
      <dt>Deposits kept</dt><dd>{d.deposits.kept} of {d.deposits.total}</dd><dt>Renewal done</dt><dd>{d.renewal.done} of {d.renewal.total}</dd></dl></div></section>}>
    <TextArea f={form.field('reflection')} label="Reflection" help="Outcomes, relationships, renewal and capacity." />
    <TextArea f={form.field('adjustments')} label={`Adjustments for ${next}`} required help={`Shown when you prepare ${next}’s overview.`} />
  </FormPage>;
}

// ---------- SCR-019 Indicators ----------
interface IndicatorData { week: { weekStart: string; total: number; completed: number; scheduled: number }; trend: { weekStart: string; total: number; completed: number }[]; deferred: { id: string; description: string; count: number; nextDate: string | null; status: string }[]; hasData: boolean }
const pct = (a: number, b: number) => (b ? Math.round((a / b) * 100) : 0);
export function IndicatorsPage() {
  const q = useQuery<IndicatorData>({ queryKey: ['indicators'], queryFn: () => api.get('/indicators') });
  const head = <PageHeader eyebrow="Reviews" title="Indicators" sub="Whether your time followed your priorities. These are counts from your records; they don’t score you, your character or your effort." />;
  if (!q.data) return <>{head}<Loading q={q} what="the indicators" /></>;
  const d = q.data;
  if (!d.hasData) return <>{head}<EmptyState icon="chart" emptyTitle="No indicators yet" emptyLine="Indicators appear after your first planned week." add={['Plan this week', '#week']} /></>;
  const W = 520, H = 160, bw = Math.min(48, W / Math.max(1, d.trend.length) - 16);
  return <>{head}
    <div className="tiles">
      <div className="card tile"><span className="lbl">Big Rocks completed</span><span className="num">{d.week.completed}/{d.week.total}</span><span className="meta">{pct(d.week.completed, d.week.total)}% this week</span></div>
      <div className="card tile"><span className="lbl">Big Rocks scheduled</span><span className="num">{d.week.scheduled}/{d.week.total}</span><span className="meta">{pct(d.week.scheduled, d.week.total)}% have protected time</span></div>
      <div className="card tile"><span className="lbl">Repeatedly deferred items</span><span className="num">{d.deferred.length}</span><span className="meta">Rescheduled 3 or more times</span></div>
    </div>
    <div className="grid-main"><div className="col">
      <Card title="Big Rocks completed by week" icon="chart">
        <svg className="bars" viewBox={`0 0 ${W} ${H + 30}`} role="img" aria-labelledby="trend-desc">
          <desc id="trend-desc">{d.trend.map(w => `Week of ${shortDate(w.weekStart)}: ${w.completed} of ${w.total} (${pct(w.completed, w.total)}%)`).join('; ')}</desc>
          <line x1="0" x2={W} y1={H} y2={H} stroke="var(--divider)" />
          {d.trend.map((w, i) => { const x = i * (W / d.trend.length) + 8, h = (pct(w.completed, w.total) / 100) * (H - 20);
            return <g key={w.weekStart}>
              <rect x={x} y={H - h} width={bw} height={Math.max(h, 1)} rx="3" fill={w.weekStart === d.week.weekStart ? 'var(--color-primary)' : 'var(--color-secondary-blue)'} />
              <text x={x + bw / 2} y={H - h - 4} textAnchor="middle" fontSize="11" fill="var(--color-text)">{pct(w.completed, w.total)}%</text>
              <text x={x + bw / 2} y={H + 16} textAnchor="middle" fontSize="10" fill="var(--color-text-muted)">{shortDate(w.weekStart).slice(4)}</text></g>; })}
        </svg>
        <ul className="sr">{d.trend.map(w => <li key={w.weekStart}>Week of {shortDate(w.weekStart)}: {w.completed} of {w.total}</li>)}</ul>
      </Card>
    </div><div className="col">
      <Card title="Repeatedly deferred" icon="clock" raw>
        {!d.deferred.length ? <EmptyState icon="check" emptyTitle="Nothing repeatedly deferred" emptyLine="Items rescheduled 3 or more times would appear here." />
          : <ul className="list">{d.deferred.map(x => <li key={x.id}><span className="grow"><span>{x.description}</span>
            <span className="meta">{x.nextDate ? `Next: ${shortDate(x.nextDate)}` : x.status}</span></span><Pill kind="warning">{`${x.count}×`}</Pill></li>)}</ul>}
      </Card>
    </div></div>
  </>;
}

// ---------- SCR-009 Review goal ----------
export function GoalReviewForm({ id }: { id: string }) {
  const q = useGoal(id);
  if (!q.data) return <Loading q={q} what="this goal" />;
  return <GoalReviewInner g={q.data.goal} bigRocks={q.data.bigRocks} />;
}
function GoalReviewInner({ g, bigRocks }: { g: { id: string; outcome: string; measure: string | null; status: string }; bigRocks: { id: string; title: string; status: string }[] }) {
  const refresh = useRefresh(); const { toast } = useToast(); const { navigate } = useRouter();
  const form = useForm({ initial: { assessment: '', decision: '' },
    rules: { assessment: req('Assess progress against the success measure.'), decision: req('Choose a decision.') },
    submit: async v => {
      await api.post(`/goals/${g.id}/reviews`, v); await refresh(); toast('Goal review saved.');
      navigate(v.decision === 'Revise' ? href('edit-goal', { id: g.id }) : href('goal', { id: g.id }));
    } });
  return <FormPage form={form} back={[href('goal', { id: g.id }), 'Goal']} eyebrow="Goal review" title={g.outcome} submitLabel="Save review"
    context={<section className="card"><div className="card-b"><dl className="kv">
      <dt>Success measure</dt><dd>{g.measure ?? <Dash />}</dd><dt>Status</dt><dd><Status s={g.status} /></dd>
      <dt>Big Rocks for it</dt><dd>{bigRocks.length ? bigRocks.map(b => `${b.title} (${b.status})`).join('; ') : <Dash />}</dd></dl></div></section>}>
    <TextArea f={form.field('assessment')} label="Progress against the success measure" required />
    <Radios f={form.field('decision')} label="Decision" required options={[['Continue', 'Continue'], ['Revise', 'Revise the goal'], ['Pause', 'Pause'], ['Close', 'Close']]} />
  </FormPage>;
}
