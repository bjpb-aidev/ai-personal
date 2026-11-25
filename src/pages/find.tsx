// Search everything, the "Plan your week" steps and the nudges banner on Today (owner request, 25 Nov 2026).
import { useState } from 'react';
import type { ReactNode } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Ic } from '../ui/icons.tsx';
import { Card, EmptyState, ErrorState, PageHeader, Pill, Skeleton } from '../ui/components.tsx';
import { useToast } from '../ui/feedback.tsx';
import { api } from '../lib/api.ts';
import { useRefresh } from '../lib/queries.ts';
import { usePlanMe } from '../lib/viewdate.tsx';
import { useRouter } from '../lib/router.tsx';
import { addDays, weekRange } from '../../shared/dates.ts';

// ---------- Search ----------
interface Hit { title: string; snippet: string | null; when: string | null; href: string }
interface Group { type: string; label: string; hits: Hit[] }

/** Wraps each match of q in <mark>, case-insensitively. */
function Marked({ text, q }: { text: string; q: string }) {
  if (!q) return <>{text}</>;
  const parts: ReactNode[] = []; const lower = text.toLowerCase(), ql = q.toLowerCase();
  let i = 0, at = lower.indexOf(ql), k = 0;
  while (at >= 0) { if (at > i) parts.push(text.slice(i, at)); parts.push(<mark key={k++}>{text.slice(at, at + q.length)}</mark>); i = at + q.length; at = lower.indexOf(ql, i); }
  if (i < text.length) parts.push(text.slice(i));
  return <>{parts}</>;
}

export function SearchPage() {
  const { route } = useRouter();
  const q = (route.params.q ?? '').trim();
  const res = useQuery<{ q: string; total: number; groups: Group[] }>({ queryKey: ['search', q], queryFn: () => api.get(`/search?q=${encodeURIComponent(q)}`), enabled: q.length >= 2 });
  const [only, setOnly] = useState<string | null>(null);
  const groups = (res.data?.groups ?? []).filter(g => !only || g.type === only);
  return <>
    <PageHeader eyebrow="Search" title={q ? `Results for “${q}”` : 'Search'} sub="Tasks, daily notes and decisions, Notebook pages, quotes, reviews, goals, values, Big Rocks, calendar entries and people. Press / to search from anywhere." />
    {q.length < 2 ? <EmptyState icon="search" emptyTitle="Type at least 2 characters" emptyLine="Use the search box at the top of the page." />
      : res.isLoading ? <Skeleton /> : res.isError ? <ErrorState what="the search" retry={() => res.refetch()} />
      : !res.data!.total ? <EmptyState icon="search" emptyTitle="Nothing found" emptyLine="Try a shorter word, or a different spelling." />
      : <>
        <div className="legend-filters" role="group" aria-label="Show results from">
          <button type="button" className={`chip filter ${only ? 'off' : ''}`} aria-pressed={!only} onClick={() => setOnly(null)}>All · {res.data!.total}</button>
          {res.data!.groups.map(g => <button key={g.type} type="button" className={`chip filter ${only && only !== g.type ? 'off' : ''}`} aria-pressed={only === g.type}
            onClick={() => setOnly(o => o === g.type ? null : g.type)}>{g.label} · {g.hits.length}</button>)}
        </div>
        {groups.map(g => <Card key={g.type} title={`${g.label} (${g.hits.length}${g.hits.length === 20 ? '+' : ''})`} icon="search">
          <ul className="search-hits">{g.hits.map((h, i) => <li key={i}><a href={h.href}>
            <span className="sh-title"><Marked text={h.title} q={q} /></span>
            {h.snippet && <span className="sh-snip"><Marked text={h.snippet} q={q} /></span>}
            {h.when && <span className="meta">{h.when}</span>}</a></li>)}</ul>
        </Card>)}
      </>}
  </>;
}

// ---------- Nudges on Today ----------
interface Nudge { kind: string; title: string; line: string; href: string; action: string }
const DKEY = (date: string, kind: string) => `mc:nudge-dismissed:${date}:${kind}`;
const dismissed = (date: string, kind: string) => { try { return localStorage.getItem(DKEY(date, kind)) === '1'; } catch { return false; } };

export function Nudges({ date }: { date: string }) {
  const q = useQuery<Nudge[]>({ queryKey: ['nudges', date], queryFn: () => api.get('/nudges'), refetchInterval: 15 * 60 * 1000 });
  const [, force] = useState(0);
  const shown = (q.data ?? []).filter(n => !dismissed(date, n.kind));
  if (!shown.length) return null;
  return <div className="nudges" role="region" aria-label="Reminders">{shown.map(n => <div key={n.kind} className="nudge">
    <Ic name={n.kind === 'plan-week' ? 'calendar' : 'refresh'} size="sm" />
    <span className="grow"><strong>{n.title}</strong><span className="meta">{n.line}</span></span>
    <a className="btn btn-primary sm" href={n.href}>{n.action}</a>
    <button type="button" className="icon-btn sm" aria-label={`Hide “${n.title}” for today`} title="Hide for today"
      onClick={() => { try { localStorage.setItem(DKEY(date, n.kind), '1'); } catch { /* ignore */ } force(x => x + 1); }}><Ic name="x" size="sm" /></button>
  </div>)}</div>;
}

// ---------- Plan your week ----------
interface Planning { weekStart: string; lastWeek: string; lastWeekReviewed: boolean; focus: string | null; bigRocks: { total: number; scheduled: number }; confirmed: boolean }

export function PlanWeekPage() {
  const me = usePlanMe();
  const ws = me.data?.weekStart;
  const refresh = useRefresh();
  const { toast } = useToast();
  const q = useQuery<Planning>({ queryKey: ['planning', ws], queryFn: () => api.get(`/weeks/${ws}/planning`), enabled: !!ws });
  if (me.isLoading || q.isLoading || !ws) return <Skeleton />;
  if (q.isError || !q.data) return <ErrorState what="the week’s plan" retry={() => q.refetch()} />;
  const p = q.data;
  const confirm = async () => {
    try { await api.post(`/weeks/${ws}/confirm`); await refresh(); await q.refetch(); toast('Week confirmed. Have a good week.', 'success'); }
    catch (e) { toast(e instanceof Error ? e.message : 'Couldn’t confirm the week.', 'error'); }
  };
  const steps: { title: string; line: string; done: boolean; status: string; links: [string, string][] }[] = [
    { title: 'Review last week', line: `What advanced what mattered, what got in the way, and what should change (${weekRange(p.lastWeek)}).`,
      done: p.lastWeekReviewed, status: p.lastWeekReviewed ? 'Reviewed' : 'Not reviewed yet', links: [[`#review-week?date=${p.lastWeek}`, p.lastWeekReviewed ? 'Open the review' : 'Review last week']] },
    { title: 'Set the week’s focus', line: 'One theme for the week, and any known constraints.',
      done: !!p.focus, status: p.focus ? `“${p.focus}”` : 'No focus yet', links: [[`#edit-week?date=${ws}`, p.focus ? 'Change focus' : 'Set focus']] },
    { title: 'Choose Big Rocks', line: 'The few results that matter most this week, each tied to a role.',
      done: p.bigRocks.total > 0, status: p.bigRocks.total ? `${p.bigRocks.total} Big Rock${p.bigRocks.total === 1 ? '' : 's'}` : 'None yet',
      links: [[`#new-bigrock?date=${ws}`, 'Add a Big Rock'], [`#week?date=${ws}`, 'Week plan']] },
    { title: 'Schedule them', line: 'Give each Big Rock protected time on the calendar.',
      done: p.bigRocks.total > 0 && p.bigRocks.scheduled === p.bigRocks.total, status: p.bigRocks.total ? `${p.bigRocks.scheduled} of ${p.bigRocks.total} scheduled` : 'Add Big Rocks first',
      links: [[`#calendar?date=${ws}`, 'Open the calendar']] }
  ];
  const ready = steps.filter(s => s.done).length;
  return <>
    <PageHeader back={['#week', 'Weekly Compass']} eyebrow="Plan your week" title={`Week of ${weekRange(ws)}`}
      sub="Work through the steps in order; each opens the page you already know and comes back here. You can confirm the week at any point."
      actions={p.confirmed ? <Pill kind="success">Confirmed</Pill> : <Pill>{ready} of 4 steps done</Pill>} />
    <ol className="plan-steps">{steps.map((s, i) => <li key={s.title} className={s.done ? 'done' : ''}>
      <span className="ps-num" aria-hidden="true">{s.done ? <Ic name="check" size="sm" /> : i + 1}</span>
      <span className="grow"><strong>{s.title}</strong><span className="meta">{s.line}</span><span className="ps-status">{s.done ? 'Done · ' : ''}{s.status}</span></span>
      <span className="actions">{s.links.map(([h, l], j) => <a key={h} className={`btn ${j === 0 && !s.done ? 'btn-primary' : 'btn-outline'} sm`} href={h}>{l}</a>)}</span>
    </li>)}
      <li className={p.confirmed ? 'done' : ''}>
        <span className="ps-num" aria-hidden="true">{p.confirmed ? <Ic name="check" size="sm" /> : 5}</span>
        <span className="grow"><strong>Confirm the week</strong><span className="meta">Marks the plan as set. You can still change it during the week.</span>
          <span className="ps-status">{p.confirmed ? 'Done · Confirmed' : 'Not confirmed'}</span></span>
        <span className="actions">{!p.confirmed && <button className="btn btn-primary sm" onClick={confirm} disabled={ws < addDays(me.data!.realToday, -6)}>Confirm the week</button>}</span>
      </li></ol>
  </>;
}
