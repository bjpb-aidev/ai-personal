// SCR-002 Week plan (Weekly Compass): focus, constraints and mission, Big Rocks with protected time, confirm the plan.
import { useState } from 'react';
import { Ic } from '../ui/icons.tsx';
import { Avatar, Card, DataTable, Dash, EmptyState, ErrorState, PageHeader, Pill, Skeleton, Status } from '../ui/components.tsx';
import { useToast } from '../ui/feedback.tsx';
import { SubmitButton } from '../ui/form.tsx';
import { api } from '../lib/api.ts';
import { useMe, useRefresh, useRetrieveOnOpen, useWeek } from '../lib/queries.ts';
import { href } from '../lib/router.tsx';
import { BIG_ROCK_STATUS, DIMENSION } from '../../shared/domain.ts';
import type { BigRock } from '../../shared/domain.ts';
import { shortDate, weekRange } from '../../shared/dates.ts';

export function WeekPage() {
  const me = useMe();
  const ws = me.data?.weekStart;
  const week = useWeek(ws);
  const refresh = useRefresh();
  const { toast } = useToast();
  const [saving, setSaving] = useState(false);
  useRetrieveOnOpen(); // weekly planning starts here (D-014)

  if (me.isLoading || week.isLoading) return <Skeleton />;
  if (!week.data || !ws) return <ErrorState what="this week’s plan" retry={() => week.refetch()} />;
  const { plan, bigRocks, mission, lastWeekChanges, deposits, renewal } = week.data;

  async function confirm() {
    setSaving(true);
    try { await api.post(`/weeks/${ws}/confirm`); await refresh(); toast('Weekly plan confirmed.'); }
    catch { toast('Couldn’t confirm the plan.', 'error'); } finally { setSaving(false); }
  }
  async function tick(kind: 'deposit' | 'renewal', id: string, on: boolean) {
    try {
      await api.post(kind === 'deposit' ? `/deposits/${id}/kept` : `/renewal/${id}/done`, kind === 'deposit' ? { kept: on } : { done: on });
      await refresh();
      toast(on ? (kind === 'deposit' ? 'Deposit marked as made.' : 'Renewal marked as done.') : 'Marked as not done.');
    } catch { toast('Couldn’t save that.', 'error'); }
  }
  async function setStatus(b: BigRock, status: string) {
    try { await api.patch(`/big-rocks/${b.id}`, { status }); await refresh(); toast(`“${b.title}” set to ${status}.`); }
    catch { toast('Couldn’t update the Big Rock.', 'error'); }
  }

  return <>
    <PageHeader back={['#today', 'Today']} eyebrow="Weekly Compass" title={`Week of ${weekRange(ws)}`} />
    <section className="card"><div className="card-b">
      <div style={{ display: 'flex', flexWrap: 'wrap', justifyContent: 'space-between', gap: 12, alignItems: 'flex-start' }}>
        <div style={{ display: 'flex', flexDirection: 'column', gap: 6, minWidth: 0, flex: '1 1 320px' }}>
          <div className="actions"><Status s={plan.status} />{plan.createdAt && <span className="meta">Started {new Date(plan.createdAt).toLocaleDateString()}</span>}</div>
          <dl className="kv">
            <dt>Weekly focus</dt><dd>{plan.focus ?? <Dash />}</dd>
            <dt>Known constraints</dt><dd>{plan.constraints ?? <Dash />}</dd>
            {lastWeekChanges && <><dt>From last week’s review</dt><dd>{lastWeekChanges}</dd></>}
            <dt>Mission</dt><dd className="muted">{mission ?? <a href="#edit-mission">Write your mission</a>}</dd>
          </dl>
        </div>
        <div className="actions">
          <a className="btn btn-ghost" href="#edit-week"><Ic name="edit" size="sm" /> Edit focus</a>
          <a className="btn btn-outline" href="#review-week">Start weekly review</a>
          <a className="btn btn-primary" href="#new-bigrock"><Ic name="plus" size="sm" /> Add Big Rock</a>
        </div>
      </div>
    </div></section>

    <div className="grid-main"><div className="col">
      <Card title="Big Rocks" icon="target" raw>
        {!bigRocks.length ? <EmptyState icon="target" emptyTitle="No Big Rocks this week" emptyLine="Choose the few Quadrant II priorities that would make the biggest difference." add={['Add Big Rock', '#new-bigrock']} />
          : <DataTable rowKey={b => b.id} rows={bigRocks} cols={[
            { key: 'role', label: 'Role', render: b => <span className="who">{b.roleName}</span> },
            { key: 'rock', label: 'Big Rock and intended result', render: b => <><strong>{b.title}</strong><span className="meta" style={{ display: 'block' }}>{b.result}</span></> },
            { key: 'goal', label: 'Goal', render: b => b.goalId ? <a href={href('goal', { id: b.goalId })}>{b.goalOutcome}</a> : b.responsibility ?? <Dash /> },
            { key: 'time', label: 'Protected time', render: b => b.scheduled ? <Status s="Scheduled" />
              : <><Status s="Unscheduled" /><span className="meta" style={{ display: 'block' }}>{b.unscheduledReason ?? <a href={href('new-entry', { bigrock: b.id })}>Give it time</a>}</span></> },
            { key: 'status', label: 'Status', render: b => <span style={{ display: 'inline-flex', gap: 6, alignItems: 'center' }}><Status s={b.status} />
              <label className="sr" htmlFor={`brs-${b.id}`}>Status for {b.title}</label>
              <select id={`brs-${b.id}`} className="mini-select" value={b.status} onChange={e => setStatus(b, e.target.value)}>
                {BIG_ROCK_STATUS.map(s => <option key={s}>{s}</option>)}</select></span> }
          ]} />}
        <p className="meta" style={{ padding: '8px 16px 12px' }}>Three to five Big Rocks a week is a good starting point, not a rule.</p>
      </Card>
    </div><div className="col">
      <Card title="Plan feasibility" icon="compass">
        <p className="muted"><Ic name="info" size="sm" /> Available hours will show here once capacity rules are agreed. Until then, check the <a href="#calendar">Calendar</a> for free time before you confirm.</p>
        <p className="meta">Mentor suggestions to decline, defer or delegate arrive in a later release.</p>
        <div className="actions">{plan.status === 'Confirmed' ? <span className="meta"><Ic name="check" size="sm" /> Confirmed</span>
          : <SubmitButton saving={saving} type="button" onClick={confirm}>Confirm weekly plan</SubmitButton>}</div>
      </Card>
      <Card title="Emotional Bank Account" icon="heart" actions={<a className="btn btn-ghost sm" href="#new-deposit"><Ic name="plus" size="sm" /> Plan</a>} raw>
        {!deposits.length ? <EmptyState icon="heart" emptyTitle="No deposits planned" emptyLine="Pick a relationship that needs attention this week." add={['Plan deposit', '#new-deposit']} />
          : <ul className="list">{deposits.map(d => <li key={d.id}><Avatar name={d.personName} />
            <span className="grow"><a href={href('person', { id: d.personId })}><strong>{d.personName}</strong></a><span>{d.description}</span><span className="meta">{shortDate(d.date)}</span></span>
            <label className="check"><input type="checkbox" checked={d.kept} onChange={e => tick('deposit', d.id, e.target.checked)} /><span className="sr">Deposit for {d.personName} made</span>{d.kept ? <Pill kind="success">Kept</Pill> : <Pill>Planned</Pill>}</label></li>)}</ul>}
      </Card>
      <Card title="Sharpen the Saw" icon="sprout" actions={<a className="btn btn-ghost sm" href="#new-renewal"><Ic name="plus" size="sm" /> Plan</a>}>
        {DIMENSION.map(dm => { const items = renewal.filter(r => r.dimension === dm); return <div key={dm}><div className="eyebrow">{dm}</div>
          {items.length ? items.map(r => <label key={r.id} className="check" style={{ display: 'flex', padding: '4px 0' }}>
            <input type="checkbox" checked={r.done} onChange={e => tick('renewal', r.id, e.target.checked)} />
            <span style={{ flex: 1, minWidth: 0 }}>{r.activity}<span className="meta" style={{ display: 'block' }}>{r.date ? `${shortDate(r.date)}${r.time ? ', ' + r.time : ''}` : 'This week'}</span></span></label>)
            : <span className="meta">Nothing planned — consider one activity</span>}</div>; })}
      </Card>
    </div></div>
  </>;
}
