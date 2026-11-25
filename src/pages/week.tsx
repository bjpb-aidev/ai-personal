// SCR-002 Week plan (Weekly Compass): focus, constraints and mission, Big Rocks with protected time, confirm the plan.
import { useState } from 'react';
import { Ic } from '../ui/icons.tsx';
import { Avatar, Card, DataTable, Dash, EmptyState, ErrorState, PageHeader, Pill, Skeleton, Status } from '../ui/components.tsx';
import { useToast } from '../ui/feedback.tsx';
import { SubmitButton } from '../ui/form.tsx';
import { api } from '../lib/api.ts';
import { useDay, useRefresh, useRetrieveOnOpen, useWeek } from '../lib/queries.ts';
import { usePlanMe } from '../lib/viewdate.tsx';
import { href, useRouter } from '../lib/router.tsx';
import { BIG_ROCK_STATUS, DIMENSION } from '../../shared/domain.ts';
import type { BigRock, PlanItem } from '../../shared/domain.ts';
import { Modal } from '../ui/feedback.tsx';
import { SuggestionCardView, usePending } from '../mentor/suggestions.tsx';
import { shortDate, weekRange } from '../../shared/dates.ts';

export function WeekPage() {
  const me = usePlanMe();
  const ws = me.data?.weekStart;
  const week = useWeek(ws);
  const refresh = useRefresh();
  const { toast } = useToast();
  const [saving, setSaving] = useState(false);
  const [mark, setMark] = useState(false);
  const pending = usePending();
  const day = useDay(me.data?.today);
  useRetrieveOnOpen(); // weekly planning starts here (D-014)

  if (me.isLoading || week.isLoading) return <Skeleton />;
  if (!week.data || !ws) return <ErrorState what="this week’s plan" retry={() => week.refetch()} />;
  const { plan, bigRocks, mission, lastWeekChanges, deposits, renewal, planItems } = week.data;
  const feasibility = (pending.data?.cards ?? []).filter(c => c.kind === 'feasibility');

  async function reassess() {
    try { await api.post(`/weeks/${ws}/reassess`); await refresh(); toast('The mentor looked at your week again.', 'info'); }
    catch { toast('Couldn’t reach the mentor.', 'error'); }
  }
  const markable: [string, string][] = [
    ...bigRocks.filter(b => b.status !== 'Completed' && b.status !== 'Dropped').map(b => [`BigRock:${b.id}`, `Big Rock: ${b.title}`] as [string, string]),
    ...(day.data?.tasks ?? []).filter(t => t.status !== 'Completed' && t.status !== 'Removed').map(t => [`Action:${t.id}`, `Task: ${t.description}`] as [string, string])
  ];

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
    <PageHeader back={['#today', 'Today']} eyebrow="Weekly Compass" title={`Week of ${weekRange(ws)}`}
      actions={<a className="btn btn-outline" href="#plan-week"><Ic name="calendar" size="sm" /> Plan your week</a>} />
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
      <Card title="Plan feasibility" icon="compass" actions={<button className="btn btn-ghost sm" onClick={reassess}><Ic name="sparkle" size="sm" /> Ask the mentor again</button>}>
        <p className="muted"><Ic name="info" size="sm" /> Available hours will show here once capacity rules are agreed. Until then, check the <a href="#calendar">Calendar</a> for free time before you confirm.</p>
        {feasibility.map(c => <SuggestionCardView key={c.id} card={c} showWhere={false} />)}
        {pending.data?.error && <p className="meta"><Ic name="alert" size="sm" /> {pending.data.error}</p>}
        {planItems.length > 0 && <DataTable<PlanItem> rowKey={i => i.id} rows={planItems} cols={[
          { key: 'item', label: 'Item', render: i => i.label },
          { key: 'src', label: 'Source', render: i => i.suggestedByAI ? <Pill kind="violet">{`Mentor suggestion · ${i.suggested}`}</Pill> : <Pill>Your choice</Pill> },
          { key: 'resp', label: 'Your response', render: i => i.response ? <Status s={i.response} /> : <Dash /> },
          { key: 'dec', label: 'Decision', render: i => i.disposition ? <span style={{ display: 'inline-flex', gap: 6, alignItems: 'center', flexWrap: 'wrap' }}><Pill kind="violet">{i.disposition}</Pill>
            {i.disposition === 'Delegate' && (i.delegationId ? <a href="#delegations">Delegated</a> : <a href={href('new-delegation', { task: i.itemKind === 'Action' ? i.itemId : undefined, adjustment: i.id })}>Define delegation</a>)}</span> : <Dash /> }
        ]} />}
        {!feasibility.length && !planItems.length && <p className="meta">Nothing marked to decline, defer or delegate.</p>}
        <div className="actions">
          <button className="btn btn-outline" onClick={() => setMark(true)}>Mark an item…</button>
          {plan.status === 'Confirmed' ? <span className="meta"><Ic name="check" size="sm" /> Confirmed</span>
            : <SubmitButton saving={saving} type="button" onClick={confirm}>Confirm weekly plan</SubmitButton>}</div>
      </Card>
    </div><div className="col">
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
    {mark && <MarkItemDialog weekStart={ws} items={markable} onClose={() => setMark(false)} />}
  </>;
}

/** F09: an item the user chooses to decline, defer or delegate, without a mentor suggestion ("Your choice"). */
function MarkItemDialog({ weekStart, items, onClose }: { weekStart: string; items: [string, string][]; onClose: () => void }) {
  const [item, setItem] = useState('');
  const [disposition, setDisposition] = useState('');
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [saving, setSaving] = useState(false);
  const refresh = useRefresh(); const { toast } = useToast(); const { navigate } = useRouter();
  async function save() {
    const e: Record<string, string> = {};
    if (!item) e.item = 'Choose the item.';
    if (!disposition) e.disposition = 'Choose Decline, Defer or Delegate.';
    setErrors(e); if (Object.keys(e).length) return;
    setSaving(true);
    try {
      const { id } = await api.post('/plan-items', { weekStart, item, disposition });
      await refresh(); onClose(); toast(`${disposition} recorded.`);
      if (disposition === 'Delegate') navigate(href('new-delegation', { task: item.startsWith('Action:') ? item.slice(7) : undefined, adjustment: id }));
    } catch { toast('Couldn’t save that.', 'error'); } finally { setSaving(false); }
  }
  return <Modal title="Mark an item" onClose={onClose} footer={<><button className="btn btn-ghost" onClick={onClose}>Cancel</button><SubmitButton type="button" saving={saving} onClick={save}>Save</SubmitButton></>}>
    <div className={`field ${errors.item ? 'invalid' : ''}`}><label htmlFor="mk-item">Item <span className="req" aria-hidden="true">*</span></label>
      <select id="mk-item" value={item} onChange={e => setItem(e.target.value)}><option value="">{items.length ? 'Choose…' : 'Nothing open to choose'}</option>{items.map(([v, l]) => <option key={v} value={v}>{l}</option>)}</select>
      <span className="msg">{errors.item && <><Ic name="alert" size="sm" />{errors.item}</>}</span></div>
    <fieldset className={`field ${errors.disposition ? 'invalid' : ''}`}><legend>Decision <span className="req" aria-hidden="true">*</span></legend>
      <div className="opts">{['Decline', 'Defer', 'Delegate'].map(d => <label key={d}><input type="radio" name="mk-d" checked={disposition === d} onChange={() => setDisposition(d)} /> {d}</label>)}</div>
      <span className="msg">{errors.disposition && <><Ic name="alert" size="sm" />{errors.disposition}</>}</span></fieldset>
  </Modal>;
}
