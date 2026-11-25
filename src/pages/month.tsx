// SCR-003 Monthly Overview: fixed commitments, milestones and role-linked outcomes, plus the master task list (F06, D-045).
// Month view enhancements (owner request, 27 Oct 2026): monthly focus, top priorities with progress from linked work, time booked
// by category and role, a calendar with category dots, filters, week numbers, task counts and keyboard moves, a day-by-day list on
// narrow screens, and Day details in the companion column instead of leaving the month.
import { useEffect, useState } from 'react';
import type { KeyboardEvent } from 'react';
import { Ic } from '../ui/icons.tsx';
import { Card, DataTable, Dash, EmptyState, ErrorState, PageHeader, Pill, Skeleton, Status } from '../ui/components.tsx';
import { useToast } from '../ui/feedback.tsx';
import { useQuery } from '@tanstack/react-query';
import { api, ApiError } from '../lib/api.ts';
import { useDay, useMonth, useRefresh } from '../lib/queries.ts';
import { usePlanMe, useViewDate } from '../lib/viewdate.tsx';
import { href, useRouter } from '../lib/router.tsx';
import { store } from '../shell/Shell.tsx';
import { DAYS, FULLDAY, FULLMON, addDays, isoWeek, iso, shortDate } from '../../shared/dates.ts';
import { SourceLegend } from './external.tsx';

// ---------- Categories: one colour each, used by the dots, the legend filters and Day details ----------
export const CATS: [string, string][] = [
  ['bigrock', 'Big Rock'], ['focus', 'Focused work'], ['relationship', 'Relationship'], ['renewal', 'Renewal'], ['personal', 'Personal'],
  ['external', 'External (read-only)'], ['milestone', 'Milestone'], ['commitment', 'Fixed commitment'], ['deposit', 'Deposit']
];
const CAT_LABEL = Object.fromEntries(CATS);
export const Dot = ({ cat }: { cat: string }) => <span className={`cat-dot c-${cat}`} aria-hidden="true" />;

interface GridItem { kind: string; cat: string; title: string; time?: string; end?: string; readOnly?: boolean; src?: 'outlook' | 'google' | 'compass' }
interface GridDay { items: GridItem[]; outcome: string | null; reviewed: boolean; ink: boolean; tasks: { done: number; total: number } }
interface Summary {
  month: string; focus: string | null;
  priorities: { id: string; outcome: string; role: string; done: number; total: number; percent: number | null }[];
  outcomes: { id: string; description: string; role: string | null }[];
  time: { ownHours: number; externalHours: number; byCategory: { category: string; cat: string; hours: number }[]; byRole: { role: string; hours: number }[] };
}
const useGrid = (month?: string) => useQuery<{ days: Record<string, GridDay> }>({ queryKey: ['month-grid', month], queryFn: () => api.get(`/months/${month}/calendar`), enabled: !!month });
const useSummary = (month?: string) => useQuery<Summary>({ queryKey: ['month-summary', month], queryFn: () => api.get(`/months/${month}/summary`), enabled: !!month });

/** Open Day details for a date in the companion column (the Planner frame listens). */
export const showDay = (date: string | null) => window.dispatchEvent(new CustomEvent('mc:day', { detail: date }));

export function MonthPage() {
  const me = usePlanMe();
  const month = useMonth(me.data?.month);
  const [panelDay, setPanelDay] = useState<string | null>(null);
  useEffect(() => {
    const on = (e: Event) => setPanelDay((e as CustomEvent<string | null>).detail);
    window.addEventListener('mc:day-shown', on);
    return () => window.removeEventListener('mc:day-shown', on);
  }, []);
  if (me.isLoading || month.isLoading) return <Skeleton />;
  if (!month.data) return <ErrorState what="this month" retry={() => month.refetch()} />;
  const m = month.data;
  const kind = (t: string) => (t === 'Milestone' ? 'info' : t === 'Monthly outcome' ? 'violet' : undefined);
  return <>
    <PageHeader back={['#week', 'Weekly Compass']} eyebrow="Monthly Overview" title={m.label}
      actions={<><a className="btn btn-outline" href="#review-month">Start monthly reflection</a><a className="btn btn-primary" href="#new-monthly-item"><Ic name="plus" size="sm" /> Add monthly item</a></>} />
    {m.previousAdjustments && <div className="past-banner"><Ic name="refresh" size="sm" /><span><strong>Adjustments from last month’s reflection:</strong> {m.previousAdjustments}</span></div>}
    <div className="month-page">
      <aside className="month-side" aria-label="Month summary">
        <FocusCard month={m.month} label={m.label} />
        <PrioritiesCard month={m.month} />
        <TimeCard month={m.month} />
      </aside>
      <div className="month-main">
        <MonthGrid month={m.month} today={me.data!.realToday} selected={panelDay ?? me.data!.today} weekStartDay={me.data!.weekStartDay} />
      </div>
    </div>
    <div className="grid-main"><div className="col">
      <Card title="Commitments, milestones and outcomes" icon="grid" raw>
        {!m.items.length ? <EmptyState icon="grid" emptyTitle={`Nothing planned for ${m.label.split(' ')[0]}`} emptyLine="Add fixed commitments, milestones and role-linked outcomes." add={['Add monthly item', '#new-monthly-item']} />
          : <DataTable rowKey={i => i.id} rows={m.items} cols={[
            { key: 'type', label: 'Type', render: i => <Pill kind={kind(i.type)}>{i.type}</Pill> },
            { key: 'desc', label: 'Description', render: i => i.description },
            { key: 'date', label: 'Date', render: i => i.date ? <span className="tnum">{shortDate(i.date)}</span> : <Dash /> },
            { key: 'role', label: 'Role', render: i => i.roleName ?? <Dash /> }
          ]} />}
      </Card>
    </div><div className="col">
      <Card title="Master task list" icon="list" actions={<a className="btn btn-ghost sm" href={href('new-task', { list: 'month' })}><Ic name="plus" size="sm" /> Add</a>} raw>
        {!m.master.length ? <EmptyState icon="list" emptyTitle="Master list is empty" emptyLine="Time-flexible tasks for the month go here. Use Capture on any page to add one quickly." add={['Add task', href('new-task', { list: 'month' })]} />
          : <ul className="list">{m.master.map(t => <li key={t.id}>
            <span className="grow"><span>{t.description}</span>
              {t.captured && <span className="meta">Captured · not organised yet</span>}
              {t.status === 'Rescheduled' && t.rescheduledDate && <span className="meta">Rescheduled {t.rescheduleCount} times · next {shortDate(t.rescheduledDate)}</span>}</span>
            {t.captured ? <a className="btn btn-outline sm" href={href('new-task', { id: t.id })}>Organise</a>
              : <span style={{ display: 'inline-flex', gap: 6, alignItems: 'center' }}><Status s={t.status} /><a className="btn btn-ghost sm" href={href('new-task', { id: t.id })} aria-label={`Organise ${t.description}`}><Ic name="edit" size="sm" /></a></span>}
          </li>)}</ul>}
      </Card>
    </div></div>
  </>;
}

// ---------- Monthly focus ----------
function FocusCard({ month, label }: { month: string; label: string }) {
  const q = useSummary(month); const refresh = useRefresh(); const { toast } = useToast();
  const [editing, setEditing] = useState(false); const [text, setText] = useState(''); const [error, setError] = useState(''); const [saving, setSaving] = useState(false);
  const focus = q.data?.focus ?? null;
  async function save() {
    setSaving(true);
    try { await api.put(`/months/${month}/focus`, { focus: text }); await refresh(); setEditing(false); toast(text.trim() ? 'Monthly focus saved.' : 'Monthly focus cleared.', 'success'); }
    catch (e) { setError(e instanceof ApiError ? Object.values(e.errors)[0] ?? e.message : 'Couldn’t save.'); }
    finally { setSaving(false); }
  }
  return <Card title="Monthly focus" icon="target" actions={!editing && q.data ? <button className="btn btn-ghost sm" onClick={() => { setText(focus ?? ''); setError(''); setEditing(true); }}><Ic name="edit" size="sm" /> {focus ? 'Edit' : 'Set'}</button> : undefined}>
    {q.isLoading ? <Skeleton /> : editing ? <div className={`field ${error ? 'invalid' : ''}`}>
      <label htmlFor="mf-text" className="sr">Focus for {label}</label>
      <textarea id="mf-text" value={text} rows={3} maxLength={500} autoFocus onChange={e => { setText(e.target.value); setError(''); }}
        onKeyDown={e => { if (e.key === 'Escape') setEditing(false); }} placeholder="The one theme that should shape this month’s weeks" />
      <span className="msg">{error && <><Ic name="alert" size="sm" />{error}</>}</span>
      <div className="actions"><button className="btn btn-ghost sm" onClick={() => setEditing(false)}>Cancel</button><button className="btn btn-primary sm" onClick={save} disabled={saving}>Save</button></div>
    </div> : focus ? <p className="month-focus">{focus}</p>
      : <p className="meta">No focus set for {label.split(' ')[0]}. A short theme helps you choose each week’s Big Rocks.</p>}
  </Card>;
}

// ---------- Top priorities: active goals with progress from linked work, and the month's outcomes ----------
function PrioritiesCard({ month }: { month: string }) {
  const q = useSummary(month);
  const [all, setAll] = useState(false);
  const list = q.data?.priorities ?? [];
  return <Card title="Top priorities" icon="flag" actions={<a className="btn btn-ghost sm" href="#goals">All goals</a>}>
    {q.isLoading ? <Skeleton /> : q.isError ? <ErrorState what="priorities" retry={() => q.refetch()} /> : <>
      {list.length ? <ol className="prio-list">{(all ? list : list.slice(0, 3)).map((g, i) => <li key={g.id}>
        <span className="prio-n" aria-hidden="true">{i + 1}</span>
        <span className="grow"><a href={href('goal', { id: g.id })} title={g.role}>{g.outcome}</a>
          {g.percent === null ? <span className="meta">No linked work this month yet</span>
            : <span className="prog" role="img" aria-label={`${g.percent}%: ${g.done} of ${g.total} linked tasks and Big Rocks done`} title={`${g.done} of ${g.total} linked tasks and Big Rocks done`}>
              <span className="prog-bar"><span style={{ width: `${g.percent}%` }} /></span><span className="tnum">{g.percent}%</span></span>}</span></li>)}</ol>
        : <p className="meta">No active goals. <a href="#new-goal">Add a goal</a></p>}
      {list.length > 3 && <button className="btn btn-ghost sm" onClick={() => setAll(a => !a)}>{all ? 'Show top 3' : `Show all ${list.length}`}</button>}
      <p className="meta">Progress counts the tasks and Big Rocks linked to each goal this month.</p>
      {q.data!.outcomes.length > 0 && <>
        <div className="eyebrow" style={{ marginTop: 8 }}>Monthly outcomes</div>
        <ul className="outcome-list">{q.data!.outcomes.map(o => <li key={o.id}><Ic name="target" size="sm" /><span>{o.description}{o.role && <span className="meta"> · {o.role}</span>}</span></li>)}</ul></>}
    </>}
  </Card>;
}

// ---------- Time booked this month (hours; capacity rules are open, D-015) ----------
function TimeCard({ month }: { month: string }) {
  const q = useSummary(month);
  const t = q.data?.time;
  const maxRole = Math.max(1, ...(t?.byRole ?? []).map(r => r.hours));
  return <Card title="Time booked this month" icon="clock">
    {q.isLoading ? <Skeleton /> : q.isError ? <ErrorState what="time booked" retry={() => q.refetch()} /> : !t!.ownHours && !t!.externalHours
      ? <p className="meta">Nothing in your calendar this month yet.</p> : <>
      <p className="time-total"><strong className="tnum">{t!.ownHours} h</strong> <span className="meta">in your calendar</span></p>
      {t!.ownHours > 0 && <span className="stack-bar" role="img" aria-label={t!.byCategory.map(c => `${c.category} ${c.hours} hours`).join(', ')}>
        {t!.byCategory.map(c => <span key={c.cat} className={`c-${c.cat}`} style={{ width: `${(c.hours / t!.ownHours) * 100}%` }} />)}</span>}
      <ul className="time-rows">{t!.byCategory.map(c => <li key={c.cat}><Dot cat={c.cat} /><span className="grow">{c.category}</span><span className="tnum">{c.hours} h</span></li>)}
        {t!.externalHours > 0 && <li><Dot cat="external" /><span className="grow">External meetings (read-only)</span><span className="tnum">{t!.externalHours} h</span></li>}</ul>
      {t!.byRole.length > 0 && <>
        <div className="eyebrow" style={{ marginTop: 12 }}>Balance across roles</div>
        <ul className="role-rows">{t!.byRole.map(r => <li key={r.role}><span className="grow">{r.role}</span>
          <span className="prog-bar sm" aria-hidden="true"><span style={{ width: `${(r.hours / maxRole) * 100}%` }} /></span><span className="tnum">{r.hours} h</span></li>)}</ul></>}
      <p className="meta">Hours, not a percentage: available hours aren’t set yet.</p>
    </>}
  </Card>;
}

// ---------- Calendar grid ----------
function MonthGrid({ month, today, selected, weekStartDay }: { month: string; today: string; selected: string; weekStartDay: number }) {
  const q = useGrid(month);
  const v = useViewDate(); const { navigate } = useRouter();
  const [hidden, setHidden] = useState<string[]>(() => { try { return JSON.parse(store.get('mc-month-hidden', '[]')); } catch { return []; } });
  useEffect(() => { store.set('mc-month-hidden', JSON.stringify(hidden)); }, [hidden]);
  const first = new Date(month + '-01T00:00:00');
  const start = addDays(iso(first), -((first.getDay() - weekStartDay + 7) % 7));
  const cells = Array.from({ length: 42 }, (_, i) => addDays(start, i));
  const weeks = cells.slice(35).every(d => d.slice(0, 7) !== month) ? 5 : 6;
  const visible = (it: GridItem) => !hidden.includes(it.cat);
  const [focusDay, setFocusDay] = useState(selected.slice(0, 7) === month ? selected : `${month}-01`);
  const present = new Set(Object.values(q.data?.days ?? {}).flatMap(d => d.items.map(i => i.cat)));

  function onKey(e: KeyboardEvent, d: string) {
    const step = { ArrowLeft: -1, ArrowRight: 1, ArrowUp: -7, ArrowDown: 7 }[e.key];
    if (!step) return;
    e.preventDefault();
    const next = addDays(d, step);
    if (next < cells[0] || next > cells[weeks * 7 - 1]) return;
    setFocusDay(next); setTimeout(() => document.getElementById(`mg-${next}`)?.focus());
  }
  const openWeek = (d: string) => { v.set(d); navigate('#week'); };

  return <Card title="Month at a glance" icon="calendar" raw>
    <div className="legend-filters" role="group" aria-label="Show categories">
      {CATS.filter(([c]) => present.has(c) || hidden.includes(c)).map(([c, l]) => <button key={c} type="button" className={`chip filter ${hidden.includes(c) ? 'off' : ''}`} aria-pressed={!hidden.includes(c)}
        onClick={() => setHidden(h => h.includes(c) ? h.filter(x => x !== c) : [...h, c])}><Dot cat={c} />{l}</button>)}
      {hidden.length > 0 && <button type="button" className="btn btn-ghost sm" onClick={() => setHidden([])}>Show all</button>}
      <SourceLegend />
    </div>
    {q.isLoading ? <Skeleton /> : q.isError ? <ErrorState what="the month" retry={() => q.refetch()} /> : <>
    <div className="month-grid-wrap"><div className="month-grid" role="grid" aria-label={`${month} calendar. Arrow keys move between days; Enter opens Day details.`}>
      <div role="row" className="mg-row mg-head"><div role="columnheader" className="mg-h mg-wk">Wk</div>
        {Array.from({ length: 7 }, (_, i) => <div key={i} role="columnheader" className="mg-h">{DAYS[(weekStartDay + i) % 7]}</div>)}</div>
      {Array.from({ length: weeks }, (_, w) => { const row = cells.slice(w * 7, w * 7 + 7); return <div key={w} role="row" className="mg-row">
        <div role="rowheader" className="mg-wk"><button type="button" className="wk-btn" onClick={() => openWeek(row[0])} aria-label={`Open week ${isoWeek(row[0])} in Weekly Compass`} title="Open this week">W{isoWeek(row[0])}</button></div>
        {row.map(d => {
          const g = q.data!.days[d]; const out = d.slice(0, 7) !== month; const items = (g?.items ?? []).filter(visible);
          const shown = items.slice(0, 3); const more = items.length - shown.length;
          return <div key={d} role="gridcell" aria-selected={d === selected} className={`mg-cell ${out ? 'out' : ''} ${d === today ? 'today' : ''} ${d === selected ? 'sel' : ''}`}>
            <button type="button" id={`mg-${d}`} className="mg-day" tabIndex={d === focusDay ? 0 : -1} onKeyDown={e => onKey(e, d)} onFocus={() => setFocusDay(d)} onClick={() => showDay(d)}
              aria-label={`${FULLDAY[new Date(d + 'T00:00:00').getDay()]} ${shortDate(d)}${items.length ? `, ${items.length} items` : ''}${g?.tasks.total ? `, ${g.tasks.done} of ${g.tasks.total} tasks done` : ''}. Show day details`}>
              <span className="mg-num">{Number(d.slice(8))}</span>
              <span className="mg-marks">{g?.tasks.total ? <span className={`mg-tasks ${g.tasks.done === g.tasks.total ? 'all' : ''}`} title={`${g.tasks.done} of ${g.tasks.total} tasks done`}>{g.tasks.done}/{g.tasks.total}</span> : null}
                {g?.outcome && <span title={`Outcome: ${g.outcome}`}><Ic name="target" size="sm" /></span>}
                {g?.reviewed && <span title="Reviewed"><Ic name="check" size="sm" /></span>}{g?.ink && <span title="Handwritten page"><Ic name="edit" size="sm" /></span>}</span>
            </button>
            {shown.map((it, i) => <span key={i} className={`mg-item c-${it.cat} src-${it.src ?? 'compass'} ${it.readOnly ? 'ro' : ''}`} title={`${it.kind}: ${it.time ? `${it.time}${it.end ? `–${it.end}` : ''} ` : ''}${it.title}`}>
              <Dot cat={it.cat} />{it.time && <span className="tnum mg-time">{it.time}</span>}<span className="mg-title">{it.title}</span></span>)}
            {more > 0 && <button type="button" className="mg-more" onClick={() => showDay(d)} tabIndex={-1}>+{more} more</button>}
          </div>;
        })}</div>; })}
    </div></div>
    <MonthAgenda month={month} days={q.data!.days} today={today} visible={visible} />
    </>}
    <p className="meta" style={{ padding: '8px 16px 12px' }}>Select a day for its details. <span className="mg-tasks">2/4</span> tasks done · <Ic name="target" size="sm" /> outcome set · <Ic name="check" size="sm" /> reviewed · <Ic name="edit" size="sm" /> handwritten page · W44 opens that week.</p>
  </Card>;
}

/** Narrow screens: the month as a day-by-day list (CSS shows it instead of the grid). */
function MonthAgenda({ month, days, today, visible }: { month: string; days: Record<string, GridDay>; today: string; visible: (it: GridItem) => boolean }) {
  const list = Object.keys(days).filter(d => d.slice(0, 7) === month && (days[d].items.some(visible) || days[d].tasks.total || d === today)).sort();
  return <ol className="month-agenda" aria-label="Days with plans">
    {!list.length && <li className="meta">Nothing planned this month yet.</li>}
    {list.map(d => { const g = days[d]; const x = new Date(d + 'T00:00:00'); return <li key={d} className={d === today ? 'today' : ''}>
      <button type="button" className="ma-day" onClick={() => showDay(d)}><span className="ma-date"><strong>{x.getDate()}</strong> {DAYS[x.getDay()]}</span>
        <span className="grow">{g.items.filter(visible).slice(0, 4).map((it, i) => <span key={i} className={`mg-item c-${it.cat} src-${it.src ?? 'compass'}`}><Dot cat={it.cat} />{it.time && <span className="tnum mg-time">{it.time}</span>}<span className="mg-title">{it.title}</span></span>)}
          {g.items.filter(visible).length > 4 && <span className="meta">+{g.items.filter(visible).length - 4} more</span>}</span>
        {g.tasks.total > 0 && <span className="mg-tasks">{g.tasks.done}/{g.tasks.total}</span>}</button></li>; })}
  </ol>;
}

// ---------- Day details (companion column) ----------
export function DayDetails({ date, onClose }: { date: string; onClose: () => void }) {
  const grid = useGrid(date.slice(0, 7)); const day = useDay(date);
  const v = useViewDate(); const { navigate } = useRouter();
  const g = grid.data?.days[date];
  const x = new Date(date + 'T00:00:00');
  const timed = (g?.items ?? []).filter(i => i.time); const untimed = (g?.items ?? []).filter(i => !i.time);
  const cats = [...new Set((g?.items ?? []).map(i => i.cat))];
  const tasks = day.data?.tasks ?? [];
  const open = () => { v.set(date); navigate('#today'); };
  return <aside className="companion day-details" id="companion" aria-label={`Day details, ${shortDate(date)}`}>
    <div className="comp-h"><h2>Day details</h2><button className="icon-btn" onClick={onClose} aria-label="Close day details"><Ic name="x" /></button></div>
    <div className="dd-date"><span className="meta">{FULLDAY[x.getDay()]}</span><strong className="dd-num">{x.getDate()}</strong><span>{FULLMON[x.getMonth()]} {x.getFullYear()} · Week {isoWeek(date)}</span></div>
    {cats.length > 0 && <div className="dd-cats">{cats.map(c => <span key={c} className="chip"><Dot cat={c} />{CAT_LABEL[c] ?? c}</span>)}</div>}
    {(grid.isLoading || day.isLoading) ? <Skeleton /> : <>
      <div className="eyebrow">Main outcome</div>
      <p className={g?.outcome ? 'dd-outcome' : 'meta'}>{g?.outcome ?? 'Not set'}{g?.reviewed ? ' · reviewed' : ''}</p>
      <div className="eyebrow">Agenda</div>
      {timed.length ? <ul className="dd-agenda">{timed.map((it, i) => <li key={i} className={`c-${it.cat} src-${it.src ?? 'compass'}`}>
        <span className="tnum dd-time">{it.time}{it.end ? ` – ${it.end}` : ''}</span><span className="dd-title">{it.title}</span>
        <span className="chip sm"><Dot cat={it.cat} />{CAT_LABEL[it.cat] ?? it.kind}</span></li>)}</ul>
        : <p className="meta">Nothing scheduled.</p>}
      {untimed.length > 0 && <ul className="dd-untimed">{untimed.map((it, i) => <li key={i}><Dot cat={it.cat} /><span><span className="meta">{CAT_LABEL[it.cat] ?? it.kind}:</span> {it.title}</span></li>)}</ul>}
      <div className="eyebrow">Prioritized tasks{tasks.length ? ` · ${tasks.filter(t => t.status === 'Completed').length} of ${tasks.filter(t => t.status !== 'Removed').length} done` : ''}</div>
      {tasks.length ? <ul className="dd-tasks">{tasks.map(t => <li key={t.id} className={t.status === 'Completed' || t.status === 'Removed' ? 'struck' : ''}>
        <Pill kind={t.priority === 'A' ? 'info' : undefined}>{t.priority}{t.sequence}</Pill><span>{t.description}</span>{t.status !== 'Not started' && <span className="meta"> · {t.status}</span>}</li>)}</ul>
        : <p className="meta">No tasks planned.</p>}
      {(day.data?.notes.length ?? 0) > 0 && <p className="meta"><Ic name="edit" size="sm" /> {day.data!.notes.length} note{day.data!.notes.length === 1 ? '' : 's'} and decisions</p>}
    </>}
    <div className="dd-actions">
      <button className="btn btn-outline" onClick={open}><Ic name="sun" size="sm" /> Open day</button>
      <a className="btn btn-primary" href={href('new-entry', { date, s: '09:00', e: '10:00' })}><Ic name="plus" size="sm" /> Add item</a>
    </div>
  </aside>;
}
