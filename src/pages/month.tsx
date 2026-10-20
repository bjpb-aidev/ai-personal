// SCR-003 Monthly Overview: fixed commitments, milestones and role-linked outcomes, plus the master task list (F06, D-045).
import { Ic } from '../ui/icons.tsx';
import { Card, DataTable, Dash, EmptyState, ErrorState, PageHeader, Pill, Skeleton, Status } from '../ui/components.tsx';
import { useQuery } from '@tanstack/react-query';
import { api } from '../lib/api.ts';
import { useGoals, useMonth } from '../lib/queries.ts';
import { usePlanMe, useViewDate } from '../lib/viewdate.tsx';
import { href, useRouter } from '../lib/router.tsx';
import { DAYS, addDays, iso, shortDate } from '../../shared/dates.ts';

export function MonthPage() {
  const me = usePlanMe();
  const month = useMonth(me.data?.month);
  const goals = useGoals();
  if (me.isLoading || month.isLoading) return <Skeleton />;
  if (!month.data) return <ErrorState what="this month" retry={() => month.refetch()} />;
  const m = month.data;
  const kind = (t: string) => (t === 'Milestone' ? 'info' : t === 'Monthly outcome' ? 'violet' : undefined);
  return <>
    <PageHeader back={['#week', 'Weekly Compass']} eyebrow="Monthly Overview" title={m.label}
      actions={<><a className="btn btn-outline" href="#review-month">Start monthly reflection</a><a className="btn btn-primary" href="#new-monthly-item"><Ic name="plus" size="sm" /> Add monthly item</a></>} />
    {m.previousAdjustments && <div className="past-banner"><Ic name="refresh" size="sm" /><span><strong>Adjustments from last month’s reflection:</strong> {m.previousAdjustments}</span></div>}
    <MonthGrid month={m.month} today={me.data!.realToday} selected={me.data!.today} weekStartDay={me.data!.weekStartDay} />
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
      <Card title="Goals" icon="flag" actions={<a className="btn btn-ghost sm" href="#goals">All goals</a>}>
        {(goals.data ?? []).filter(g => g.status === 'Active').length ? <ul className="evidence">{(goals.data ?? []).filter(g => g.status === 'Active').map(g =>
          <li key={g.id}><Ic name="flag" size="sm" /><span><a href={href('goal', { id: g.id })}>{g.outcome}</a>{g.reviewDate?.startsWith(m.month) ? <span className="meta"> · review {shortDate(g.reviewDate)}</span> : null}</span></li>)}</ul>
          : <p className="meta">No active goals. <a href="#new-goal">Add a goal</a></p>}
      </Card>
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

// ---------- Monthly calendar grid (planner gap) ----------
interface GridDay { items: { kind: string; title: string; time?: string }[]; outcome: string | null; reviewed: boolean; ink: boolean }
const CHIP: Record<string, string> = { 'Big Rock': 'violet', Entry: 'info', External: '', Milestone: 'info', 'Fixed commitment': '', Deposit: 'violet', Renewal: 'success' };

function MonthGrid({ month, today, selected, weekStartDay }: { month: string; today: string; selected: string; weekStartDay: number }) {
  const q = useQuery<{ days: Record<string, GridDay> }>({ queryKey: ['month-grid', month], queryFn: () => api.get(`/months/${month}/calendar`) });
  const v = useViewDate(); const { navigate } = useRouter();
  const first = new Date(month + '-01T00:00:00');
  const start = addDays(iso(first), -((first.getDay() - weekStartDay + 7) % 7));
  const cells = Array.from({ length: 42 }, (_, i) => addDays(start, i));
  const weeks = cells.slice(35).every(d => d.slice(0, 7) !== month) ? 5 : 6;
  const open = (d: string) => { v.set(d); navigate('#today'); };
  return <Card title="Month at a glance" icon="calendar" raw>
    {q.isLoading ? <Skeleton /> : q.isError ? <ErrorState what="the month" retry={() => q.refetch()} /> :
    <div className="month-grid-wrap"><div className="month-grid" role="grid" aria-label="Month calendar">
      <div role="row" className="mg-row mg-head">{Array.from({ length: 7 }, (_, i) => <div key={i} role="columnheader" className="mg-h">{DAYS[(weekStartDay + i) % 7]}</div>)}</div>
      {Array.from({ length: weeks }, (_, w) => <div key={w} role="row" className="mg-row">{cells.slice(w * 7, w * 7 + 7).map(d => {
        const g = q.data!.days[d]; const out = d.slice(0, 7) !== month; const shown = g?.items.slice(0, 3) ?? []; const more = (g?.items.length ?? 0) - shown.length;
        return <div key={d} role="gridcell" className={`mg-cell ${out ? 'out' : ''} ${d === today ? 'today' : ''} ${d === selected ? 'sel' : ''}`}>
          <button type="button" className="mg-day" onClick={() => open(d)} aria-label={`Open ${shortDate(d)}${g?.items.length ? `, ${g.items.length} items` : ''}`}>
            <span className="mg-num">{Number(d.slice(8))}</span>
            <span className="mg-marks">{g?.outcome && <span title={`Outcome: ${g.outcome}`}><Ic name="target" size="sm" /></span>}
              {g?.reviewed && <span title="Reviewed"><Ic name="check" size="sm" /></span>}{g?.ink && <span title="Handwritten page"><Ic name="edit" size="sm" /></span>}</span>
          </button>
          {shown.map((it, i) => <span key={i} className={`mg-item pill ${CHIP[it.kind] ?? ''}`} title={`${it.kind}: ${it.time ? it.time + ' ' : ''}${it.title}`}>{it.time ? `${it.time} ` : ''}{it.title}</span>)}
          {more > 0 && <span className="meta">+{more} more</span>}
        </div>;
      })}</div>)}
    </div></div>}
    <p className="meta" style={{ padding: '8px 16px 12px' }}>Select a day to open it. Markers: <Ic name="target" size="sm" /> outcome set · <Ic name="check" size="sm" /> reviewed · <Ic name="edit" size="sm" /> handwritten page.</p>
  </Card>;
}
