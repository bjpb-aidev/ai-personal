// SCR-044 7 Habits and SCR-045 Stoic Teachings: where each principle lives in the planner, with this week's evidence from the
// user's own records. No checkboxes, scores or ratings (Scope: seven-checkbox scoring is excluded). Teachings are paraphrased.
import { useQuery } from '@tanstack/react-query';
import { Ic } from '../ui/icons.tsx';
import type { IconName } from '../ui/icons.tsx';
import { ErrorState, PageHeader, Skeleton } from '../ui/components.tsx';
import { api } from '../lib/api.ts';
import { askMentor } from '../mentor/Companion.tsx';
import type { Concern, Provider } from '../../shared/domain.ts';
import { shortDate } from '../../shared/dates.ts';

interface Evidence {
  today: string; mission: { version: number; savedAt: string; boundaries: string | null } | null; values: number; activeGoals: number;
  bigRocks: { total: number; completed: number; scheduled: number }; todayTasks: { total: number; q2: number; placed: number };
  concerns: { mine: Concern[]; notMine: Concern[] }; deposits: { total: number; kept: number; today: string[] };
  preparations: { count: number; parties: number }; synergy: number; delegations: number; voicePlans: number; voice: string | null;
  renewal: { total: number; done: number; dimensions: string[] }; aiDecided: number; choices: number; deferred: string[];
  externalToday: { title: string; start: string; source: Provider }[]; reviewedYesterday: boolean; lastLesson: string | null;
}
const useEvidence = () => useQuery<Evidence>({ queryKey: ['evidence'], queryFn: () => api.get('/evidence') });
const plural = (n: number, one: string, many = one + 's') => `${n} ${n === 1 ? one : many}`;

interface CardDef { n: string; name: string; principle: string; icon: IconName; ev: string[]; prompt: string; where: [string, string][]; teaching?: string }
function PrincipleCard({ h, reflect }: { h: CardDef; reflect: string }) {
  const id = `hb-${h.n.replace(/\W/g, '')}`;
  return <article className="habit" aria-labelledby={id}>
    <div className="habit-top"><span className={`hnum ${h.n === '8th' ? 'eighth' : ''}`} aria-hidden="true">{/^\d|8th/.test(h.n) ? h.n : <Ic name={h.icon} size="sm" />}</span>
      <div style={{ minWidth: 0 }}><h3 id={id}>{h.n === '8th' ? <span className="sr">The 8th Habit: </span> : /^\d$/.test(h.n) ? <span className="sr">Habit {h.n}: </span> : null}{h.name}</h3><p className="principle">{h.principle}</p></div></div>
    {h.teaching && <p>{h.teaching}</p>}
    <div><div className="eyebrow">This week in your planner</div>
      <ul className="evidence">{h.ev.map(x => <li key={x}><Ic name="check" size="sm" /><span>{x}</span></li>)}</ul></div>
    <p className="prompt">{h.prompt}</p>
    <div className="chips">{h.where.map(([l, r]) => <a key={l} className="chip" href={`#${r}`}>{l} <Ic name="chev" size="sm" /></a>)}
      <button className="chip" style={{ background: 'none', cursor: 'pointer' }} onClick={() => askMentor(reflect, 'Direction reflection')}><Ic name="sparkle" size="sm" /> Reflect</button></div>
  </article>;
}

export function HabitsPage() {
  const q = useEvidence();
  const head = <PageHeader eyebrow="Foundation" title="The 7 Habits" sub="Where each habit lives in your planner, and what you actually did this week. No scores: the evidence is your own record." />;
  if (q.isLoading) return <>{head}<Skeleton /></>;
  if (!q.data) return <>{head}<ErrorState what="the 7 Habits overview" retry={() => q.refetch()} /></>;
  const e = q.data;
  const H: CardDef[] = [
    { n: '1', name: 'Be Proactive', principle: 'Take responsibility for your response and act on what you can influence.', icon: 'aperture',
      ev: [`${plural(e.concerns.mine.length, 'concern')} with a proactive next step`, `${e.concerns.notMine.length} acknowledged as outside your influence`, `${plural(e.aiDecided, 'AI suggestion')} decided by you, none applied automatically`],
      prompt: 'What can I do about this, starting today?', where: [['Circle of Influence', 'influence'], ['Today', 'today']] },
    { n: '2', name: 'Begin with the End in Mind', principle: 'Define purpose and what success looks like before you act.', icon: 'flag',
      ev: [e.mission ? `Mission on version ${e.mission.version}, saved ${shortDate(e.mission.savedAt.slice(0, 10))}` : 'No mission written yet', `${plural(e.values, 'value')} with observable behaviours`, `${plural(e.activeGoals, 'active goal')} with success measures`],
      prompt: 'What would a successful result look like, and how will I know?', where: [['Mission', 'compass'], ['Values', 'values'], ['Goals', 'goals']] },
    { n: '3', name: 'Put First Things First', principle: 'Give your most important priorities time before the week fills up.', icon: 'target',
      ev: [`${e.bigRocks.completed} of ${e.bigRocks.total} Big Rocks completed so far`, `${e.bigRocks.scheduled} of ${e.bigRocks.total} Big Rocks have protected time`, `${e.todayTasks.q2} of ${e.todayTasks.total} of today’s tasks in Quadrant II`],
      prompt: 'What important work needs time before the week fills up?', where: [['Week', 'week'], ['Calendar', 'calendar'], ['Today', 'today']] },
    { n: '4', name: 'Think Win-Win', principle: 'Look for outcomes that work for everyone involved.', icon: 'users',
      ev: [`${plural(e.preparations.count, 'conversation')} prepared with a Win-Win outcome in mind`, `${e.deposits.kept} of ${e.deposits.total} Emotional Bank Account deposits made this week`],
      prompt: 'What would success mean for each person involved?', where: [['Conversations', 'conversations'], ['People', 'people']] },
    { n: '5', name: 'Seek First to Understand, Then to Be Understood', principle: 'Listen fully before presenting your own view.', icon: 'message',
      ev: [e.deposits.today.length ? `Today’s relationship intention: ${e.deposits.today.join(', ')}` : 'No relationship intention for today', `${plural(e.preparations.parties, 'person’s needs', 'people’s needs')} written down before a key conversation`],
      prompt: 'What do I need to understand before I propose an answer?', where: [['Conversations', 'conversations'], ['Today', 'today']] },
    { n: '6', name: 'Synergize', principle: 'Combine different perspectives into a better solution than any one alone.', icon: 'layers',
      ev: [`${plural(e.synergy, 'Synergy outcome')} recorded with a Third Alternative`],
      prompt: 'Who could help us find a better option than either of ours?', where: [['Synergy outcomes', 'conversations?tab=Synergy%20outcomes']] },
    { n: '7', name: 'Sharpen the Saw', principle: 'Renew your capacity across body, mind, heart and spirit.', icon: 'sprout',
      ev: [`${e.renewal.done} of ${e.renewal.total} renewal activities done this week`, `${e.renewal.dimensions.length} of 4 dimensions planned${e.renewal.dimensions.length ? ': ' + e.renewal.dimensions.join(', ') : ''}`],
      prompt: 'What will help me stay capable and effective?', where: [['Week · Sharpen the Saw', 'week'], ['Today', 'today']] }
  ];
  const E: CardDef = { n: '8th', name: 'Find Your Voice and Inspire Others to Find Theirs', principle: 'Move from personal effectiveness to contribution and leadership.', icon: 'sparkle',
    ev: [e.voice ? `Voice statement: “${e.voice}”` : 'Voice statement not written yet', `${plural(e.delegations, 'stewardship delegation')} (results, not tasks)`, `${plural(e.voicePlans, 'development plan')}`],
    prompt: 'Whose voice could I help bring out this week?', where: [['Find Your Voice', 'compass'], ['Delegations', 'delegations'], ['Developing Others', 'developing']] };
  return <>{head}
    <div className="continuum" aria-label="Maturity continuum">
      <div><span className="eyebrow">Dependence</span><strong>“You”</strong><span className="meta">Others are responsible for my results</span></div>
      <div className="here"><span className="eyebrow">Independence · Habits 1–3</span><strong>“I”</strong><span>Private Victory: I lead myself</span></div>
      <div><span className="eyebrow">Interdependence · Habits 4–6</span><strong>“We”</strong><span className="meta">Public Victory: we achieve more together</span></div>
    </div>
    <section className="habit-group" aria-labelledby="hg1"><div className="leaf-h"><span id="hg1">Private Victory · Lead yourself</span></div><div className="habit-grid">{H.slice(0, 3).map(h => <PrincipleCard key={h.n} h={h} reflect="The 7 Habits" />)}</div></section>
    <section className="habit-group" aria-labelledby="hg2"><div className="leaf-h"><span id="hg2">Public Victory · Work with others</span></div><div className="habit-grid">{H.slice(3, 6).map(h => <PrincipleCard key={h.n} h={h} reflect="The 7 Habits" />)}</div></section>
    <section className="habit-group" aria-labelledby="hg3"><div className="leaf-h"><span id="hg3">Renewal and contribution</span></div><div className="habit-grid"><PrincipleCard h={H[6]} reflect="The 7 Habits" /><PrincipleCard h={E} reflect="Find Your Voice" /></div></section>
  </>;
}

export function StoicPage() {
  const q = useEvidence();
  const head = <PageHeader eyebrow="Foundation" title="Stoic Teachings" sub="Judgement, agency, fairness and moderation, and how to respond to what is outside your control. Shown against your own week." />;
  if (q.isLoading) return <>{head}<Skeleton /></>;
  if (!q.data) return <>{head}<ErrorState what="the Stoic teachings" retry={() => q.refetch()} /></>;
  const e = q.data;
  const V: CardDef[] = [
    { n: 'Wisdom', name: 'Wisdom', principle: 'Sound judgement', icon: 'compass', teaching: 'Pause between what happens and how you respond; judge an impression before you act on it.',
      ev: [`${plural(e.aiDecided, 'AI suggestion')} weighed and decided by you`, `${e.todayTasks.placed} of ${e.todayTasks.total} of today’s tasks placed in the Time Matrix by your own judgement`],
      prompt: 'Is this urgent, or does it only feel urgent?', where: [['Today · Time Matrix', 'today'], ['Audit Trail', 'audit']] },
    { n: 'Courage', name: 'Courage', principle: 'Doing the hard, right thing', icon: 'target', teaching: 'Face what you have been avoiding; decide deliberately instead of drifting.',
      ev: [`${plural(e.choices, 'item')} deliberately declined, deferred or delegated this week`, e.deferred.length ? `${plural(e.deferred.length, 'item')} rescheduled 3 or more times: ${e.deferred.join('; ')}` : 'Nothing repeatedly deferred'],
      prompt: 'What have I been putting off that I should decide today?', where: [['Week · Plan feasibility', 'week'], ['Indicators', 'indicators']] },
    { n: 'Justice', name: 'Justice', principle: 'Fairness to others', icon: 'users', teaching: 'Treat others fairly and act for the common good; give people what they are due.',
      ev: [`${plural(e.preparations.count, 'conversation')} prepared by understanding the other side first`, `${plural(e.delegations, 'delegation')} with a clear result`, `${e.deposits.kept} of ${e.deposits.total} relationship deposits made`],
      prompt: 'Am I being fair to the people affected by this decision?', where: [['Conversations', 'conversations'], ['Delegations', 'delegations']] },
    { n: 'Temperance', name: 'Temperance', principle: 'Moderation and self-control', icon: 'sprout', teaching: 'Enough is a feast: set limits, keep them, and leave room to recover.',
      ev: [`Boundaries in your mission: ${e.mission?.boundaries ?? 'none written yet'}`, `Renewal planned in ${e.renewal.dimensions.length} of 4 dimensions`],
      prompt: 'Where am I overcommitting, and what would “enough” look like?', where: [['Values', 'values'], ['Week · Sharpen the Saw', 'week']] }
  ];
  return <>{head}
    <section className="habit-group" aria-labelledby="sg1"><div className="leaf-h"><span id="sg1">The dichotomy of control · after Epictetus</span></div>
      <p>Some things are up to you: your judgements, intentions and actions. Others are not: other people’s choices, events and outcomes. Put your effort into the first; meet the second with calm acceptance.</p>
      <div className="control">
        <div className="col-box mine"><h3><Ic name="aperture" /> Up to me</h3><ul>
          {e.concerns.mine.map(c => <li key={c.id}><Ic name="check" size="sm" /><span><strong>{c.action}</strong><br /><span className="meta">About: {c.concern}</span></span></li>)}
          <li><Ic name="check" size="sm" /><span><strong>How you plan today</strong><br /><span className="meta">Your outcome, priorities and the suggestions you accept or dismiss</span></span></li>
          {e.deposits.today.length > 0 && <li><Ic name="check" size="sm" /><span><strong>How you show up for {e.deposits.today.join(', ')}</strong><br /><span className="meta">Today’s relationship intention</span></span></li>}
        </ul><a className="btn btn-outline sm" href="#new-concern" style={{ alignSelf: 'flex-start' }}><Ic name="plus" size="sm" /> Record a concern</a></div>
        <div className="col-box"><h3><Ic name="x" /> Not up to me</h3><ul>
          {e.concerns.notMine.map(c => <li key={c.id}><Ic name="info" size="sm" /><span>{c.concern}<br /><span className="meta">Acknowledged and let go</span></span></li>)}
          {e.externalToday.map((x, i) => <li key={i}><Ic name="info" size="sm" /><span>{x.title} at {x.start}<br /><span className="meta">Set by others in {x.source}; you choose how to plan around it</span></span></li>)}
          {!e.concerns.notMine.length && !e.externalToday.length && <li><span className="meta">Nothing recorded today.</span></li>}
        </ul></div>
      </div></section>
    <section className="habit-group" aria-labelledby="sg2"><div className="leaf-h"><span id="sg2">The four virtues</span></div>
      <div className="habit-grid" style={{ gridTemplateColumns: 'repeat(auto-fit,minmax(min(100%,420px),1fr))' }}>{V.map(v => <PrincipleCard key={v.n} h={v} reflect="Stoic teachings" />)}</div></section>
    <section className="habit-group" aria-labelledby="sg3"><div className="leaf-h"><span id="sg3">Daily practices</span></div>
      <div className="boxes">
        <div className="box"><h4><Ic name="sun" size="sm" /> Morning preparation · after Marcus Aurelius</h4><p>Before the day starts, expect friction: some people will be difficult and some plans will slip. Decide now how you will respond.</p>
          <p className="meta">In your planner: today’s main outcome and next action.</p><a className="btn btn-ghost sm" href="#today" style={{ alignSelf: 'flex-start' }}>Open Today <Ic name="chev" size="sm" /></a></div>
        <div className="box"><h4><Ic name="refresh" size="sm" /> Evening review · after Seneca</h4><p>At the end of the day, ask: what did I do well, where did I fall short, and what will I do differently tomorrow?</p>
          <p className="meta">{e.lastLesson ? `Yesterday’s lesson: ${e.lastLesson}` : e.reviewedYesterday ? 'You reviewed yesterday.' : 'No review saved yesterday.'}</p>
          <a className="btn btn-ghost sm" href="#review-day" style={{ alignSelf: 'flex-start' }}>Start daily review <Ic name="chev" size="sm" /></a></div>
      </div></section>
    <p className="source">Teachings are paraphrased from Epictetus (Enchiridion, Discourses), Marcus Aurelius (Meditations) and Seneca (Letters; On Anger). The mentor draws on the same sources and names them when it uses them.</p>
  </>;
}
