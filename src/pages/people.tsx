// M4 People section: SCR-010 People, SCR-011 Person Detail, SCR-012 Conversations, SCR-013 Delegations, SCR-014 Developing Others.
// Notes about other people are private to the user; Singapore PDPA obligations apply (D-007, D-024).
import { Ic } from '../ui/icons.tsx';
import { Avatar, Card, DataTable, Dash, EmptyState, ErrorState, NoResults, PageHeader, Pill, Skeleton, Toolbar, sortRows, useListState } from '../ui/components.tsx';
import type { Col } from '../ui/components.tsx';
import { useToast } from '../ui/feedback.tsx';
import { api } from '../lib/api.ts';
import { useDelegations, usePeopleSummary, usePerson, usePreparations, useRefresh, useRoles, useSynergy, useVoicePlans } from '../lib/queries.ts';
import { href } from '../lib/router.tsx';
import type { Delegation, PersonSummary, VoicePlan } from '../../shared/domain.ts';
import { shortDate } from '../../shared/dates.ts';

const PRIVACY = 'Notes about people are private to you. The mentor may use them only to advise you, and nothing here is shared with them.';
const who = (id: string, name: string) => <a className="who" href={href('person', { id })}><Avatar name={name} />{name}</a>;
const has = (q: string, ...xs: (string | null | undefined)[]) => xs.some(x => (x ?? '').toLowerCase().includes(q.toLowerCase()));

export function PeoplePage() {
  const people = usePeopleSummary(), roles = useRoles();
  const list = useListState({ sort: 'name', dir: 'asc' });
  const roleF = list.params['f-role'] ?? '';
  const cols: Col<PersonSummary>[] = [
    { key: 'name', label: 'Name', sort: p => p.name, render: p => who(p.id, p.name) },
    { key: 'rel', label: 'Relationship', render: p => p.relationshipNote ?? (p.roles.length ? p.roles.map(r => r.name).join(', ') : <Dash />) },
    { key: 'last', label: 'Last deposit', render: p => p.lastDeposit ? <span className="trunc" title={p.lastDeposit.description}>{shortDate(p.lastDeposit.date)} · {p.lastDeposit.description}</span> : <Dash /> },
    { key: 'next', label: 'Next planned', render: p => p.nextDeposit ? <span className="trunc" title={p.nextDeposit.description}>{shortDate(p.nextDeposit.date)} · {p.nextDeposit.description}</span> : <Dash /> }
  ];
  const all = people.data ?? [];
  const rows = sortRows(all.filter(p => has(list.q, p.name, p.relationshipNote) && (!roleF || p.roles.some(r => r.id === roleF))), cols, list.sort, list.dir);
  return <>
    <PageHeader eyebrow="People" title="People" sub={PRIVACY} actions={<a className="btn btn-primary" href="#new-deposit"><Ic name="heart" size="sm" /> Plan a deposit</a>} />
    <section className="card">
      <Toolbar what="people" unit="person" plural="people" count={rows.length} list={list} facets={[{ key: 'role', label: 'Role', opts: (roles.data ?? []).map(r => [r.id, r.name] as [string, string]) }]} />
      {people.isLoading ? <Skeleton /> : people.isError ? <ErrorState what="people" retry={() => people.refetch()} />
        : !all.length ? <EmptyState icon="users" emptyTitle="No people yet" emptyLine="People you name in a role, deposit or delegation appear here." add={['Plan a deposit', '#new-deposit']} />
        : !rows.length ? <NoResults query={list.q} clear={list.reset} />
        : <DataTable rowKey={p => p.id} rows={rows} cols={cols} sort={list.sort} dir={list.dir} onSort={(sort, dir) => list.set({ sort, dir })} />}
    </section>
  </>;
}

export function PersonPage({ id }: { id: string }) {
  const q = usePerson(id);
  const refresh = useRefresh(); const { toast } = useToast();
  if (q.isLoading) return <Skeleton />;
  if (q.isError || !q.data) return <ErrorState what="this person" retry={() => q.refetch()} />;
  const { person: p, deposits, delegations, voicePlans } = q.data;
  async function kept(depositId: string, on: boolean) {
    try { await api.post(`/deposits/${depositId}/kept`, { kept: on }); await refresh(); toast(on ? 'Deposit marked as made.' : 'Marked as not made.'); }
    catch { toast('Couldn’t save that.', 'error'); }
  }
  return <>
    <PageHeader back={['#people', 'People']} eyebrow="People" title={p.name} sub={p.relationshipNote ?? undefined}
      actions={<><a className="btn btn-ghost" href={href('new-voice', { person: p.id })}><Ic name="sparkle" size="sm" /> Plan development</a>
        <a className="btn btn-primary" href={href('new-deposit', { person: p.id })}><Ic name="heart" size="sm" /> Plan deposit</a></>} />
    <div className="grid-main"><div className="col">
      <Card title="Emotional Bank Account" icon="heart" raw>
        {!deposits.length ? <EmptyState icon="heart" emptyTitle="No deposits yet" emptyLine={`Plan a deliberate deposit for ${p.name}.`} add={['Plan deposit', href('new-deposit', { person: p.id })]} />
          : <ul className="list">{deposits.map(d => <li key={d.id}><span className="grow"><span>{d.description}</span><span className="meta">{shortDate(d.date)}</span></span>
            <label className="check"><input type="checkbox" checked={d.kept} onChange={e => kept(d.id, e.target.checked)} /><span className="sr">Deposit made</span>{d.kept ? <Pill kind="success">Kept</Pill> : <Pill>Planned</Pill>}</label></li>)}</ul>}
      </Card>
      <Card title="Stewardship delegations" icon="share" raw>
        {!delegations.length ? <EmptyState icon="share" emptyTitle="Nothing delegated" emptyLine="Delegate a result, not a task." add={['New delegation', href('new-delegation', { owner: p.id })]} />
          : <ul className="list">{delegations.map(d => <li key={d.id}><span className="grow"><strong>{d.result}</strong>
            <dl className="kv" style={{ marginTop: 4 }}><dt>Purpose</dt><dd>{d.purpose ?? <Dash />}</dd><dt>Guidelines</dt><dd>{d.guidelines ?? <Dash />}</dd><dt>Related task</dt><dd>{d.actionDescription ?? <Dash />}</dd></dl></span></li>)}</ul>}
      </Card>
    </div><div className="col">
      <Card title="Roles" icon="users">{p.roles.length ? <div className="chips">{p.roles.map(r => <a key={r.id} className="chip" href="#roles">{r.name}</a>)}</div> : <p className="meta">Not linked to a role.</p>}</Card>
      <Card title="Inspire them to find their voice" icon="sparkle">
        {!voicePlans.length ? <p className="meta">No development plan. <a href={href('new-voice', { person: p.id })}>Plan one</a></p>
          : voicePlans.map(v => <dl key={v.id} className="kv"><dt>Strengths</dt><dd>{v.strengths ?? <Dash />}</dd><dt>Action</dt><dd>{v.action}</dd><dt>Shared purpose</dt><dd>{v.purpose ?? <Dash />}</dd></dl>)}
      </Card>
      <p className="meta">{PRIVACY}</p>
    </div></div>
  </>;
}

interface ConvRow { id: string; type: 'Preparation' | 'Synergy outcome'; title: string; detail: string; date: string }
export function ConversationsPage() {
  const preps = usePreparations(), syn = useSynergy();
  const list = useListState({ sort: 'date', dir: 'desc', tab: 'All' });
  const tab = list.tab || 'All';
  const all: ConvRow[] = [
    ...(preps.data ?? []).map(p => ({ id: p.id, type: 'Preparation' as const, title: p.subject, date: p.date,
      detail: p.parties.map(x => `${x.personName}: needs ${x.needs}${x.winWin ? `; Win-Win: ${x.winWin}` : ''}`).join(' · ') })),
    ...(syn.data ?? []).map(s => ({ id: s.id, type: 'Synergy outcome' as const, title: s.outcome, date: s.date,
      detail: `Perspectives: ${s.perspectives}${s.options ? ` · Third Alternative: ${s.options}` : ''}` }))
  ];
  const cols: Col<ConvRow>[] = [
    { key: 'type', label: 'Type', render: r => <Pill kind={r.type === 'Preparation' ? 'info' : 'violet'}>{r.type}</Pill> },
    { key: 'conv', label: 'Conversation', sort: r => r.title, render: r => <><strong>{r.title}</strong><span className="meta" style={{ display: 'block' }}>{r.detail}</span></> },
    { key: 'date', label: 'Date', sort: r => r.date, render: r => <span className="tnum">{shortDate(r.date)}</span> }
  ];
  const filtered = all.filter(r => (tab === 'All' || (tab === 'Preparations' ? r.type === 'Preparation' : r.type === 'Synergy outcome')) && has(list.q, r.title, r.detail));
  const rows = sortRows(filtered, cols, list.sort, list.dir);
  const loading = preps.isLoading || syn.isLoading, err = preps.isError || syn.isError;
  return <>
    <PageHeader eyebrow="People" title="Conversations" sub="Seek first to understand before key conversations, and keep what you agreed together."
      actions={<><a className="btn btn-outline" href="#new-synergy">Record Synergy outcome</a><a className="btn btn-primary" href="#new-prep"><Ic name="plus" size="sm" /> Prepare a conversation</a></>} />
    <section className="card">
      <Toolbar what="conversations" unit="conversation" count={rows.length} list={list} tabs={['All', 'Preparations', 'Synergy outcomes']} tabsLabel="Conversation type" />
      {loading ? <Skeleton /> : err ? <ErrorState what="conversations" retry={() => { preps.refetch(); syn.refetch(); }} />
        : !all.length ? <EmptyState icon="message" emptyTitle="No conversations yet" emptyLine="Prepare for a key conversation by writing down what you need to understand." add={['Prepare a conversation', '#new-prep']} />
        : !rows.length ? <NoResults query={list.q} clear={list.reset} />
        : <DataTable rowKey={r => r.id} rows={rows} cols={cols} sort={list.sort} dir={list.dir} onSort={(sort, dir) => list.set({ sort, dir })} />}
    </section>
  </>;
}

export function DelegationsPage() {
  const q = useDelegations();
  const list = useListState({ sort: 'date', dir: 'desc' });
  const ownerF = list.params['f-owner'] ?? '';
  const all = q.data ?? [];
  const owners = [...new Map(all.map(d => [d.ownerId, d.ownerName])).entries()];
  const cols: Col<Delegation>[] = [
    { key: 'owner', label: 'Owner', sort: d => d.ownerName, render: d => who(d.ownerId, d.ownerName) },
    { key: 'result', label: 'Desired result', render: d => <><strong>{d.result}</strong>{(d.purpose || d.guidelines) && <span className="meta" style={{ display: 'block' }}>{[d.purpose && `Purpose: ${d.purpose}`, d.guidelines && `Guidelines: ${d.guidelines}`].filter(Boolean).join(' · ')}</span>}</> },
    { key: 'task', label: 'Related task', render: d => d.actionDescription ?? <Dash /> },
    { key: 'date', label: 'Delegated', sort: d => d.date, render: d => <span className="tnum">{shortDate(d.date)}</span> }
  ];
  const rows = sortRows(all.filter(d => (!ownerF || d.ownerId === ownerF) && has(list.q, d.result, d.ownerName, d.purpose)), cols, list.sort, list.dir);
  return <>
    <PageHeader eyebrow="People" title="Delegation tracked privately" sub="Delegate results, not tasks. Delegates aren’t notified from My Compass."
      actions={<a className="btn btn-primary" href="#new-delegation"><Ic name="plus" size="sm" /> New delegation</a>} />
    <section className="card">
      <Toolbar what="delegations" unit="delegation" count={rows.length} list={list} facets={[{ key: 'owner', label: 'Owner', opts: owners }]} />
      {q.isLoading ? <Skeleton /> : q.isError ? <ErrorState what="delegations" retry={() => q.refetch()} />
        : !all.length ? <EmptyState icon="share" emptyTitle="Nothing delegated yet" emptyLine="Record the result, purpose and guidelines when you hand something over." add={['New delegation', '#new-delegation']} />
        : !rows.length ? <NoResults query={list.q} clear={list.reset} />
        : <DataTable rowKey={d => d.id} rows={rows} cols={cols} sort={list.sort} dir={list.dir} onSort={(sort, dir) => list.set({ sort, dir })} />}
    </section>
  </>;
}

export function DevelopingPage() {
  const q = useVoicePlans();
  const list = useListState({ sort: 'person', dir: 'asc' });
  const all = q.data ?? [];
  const cols: Col<VoicePlan>[] = [
    { key: 'person', label: 'Person', sort: v => v.personName, render: v => who(v.personId, v.personName) },
    { key: 'strengths', label: 'Strengths', render: v => v.strengths ?? <Dash /> },
    { key: 'action', label: 'Development action', render: v => v.action },
    { key: 'purpose', label: 'Shared purpose', render: v => v.purpose ?? <Dash /> }
  ];
  const rows = sortRows(all.filter(v => has(list.q, v.personName, v.action, v.strengths)), cols, list.sort, list.dir);
  return <>
    <PageHeader eyebrow="People · The 8th Habit" title="Developing Others" sub="Help the people around you find their voice."
      actions={<a className="btn btn-primary" href="#new-voice"><Ic name="plus" size="sm" /> New development plan</a>} />
    <section className="card">
      <Toolbar what="development plans" unit="plan" count={rows.length} list={list} />
      {q.isLoading ? <Skeleton /> : q.isError ? <ErrorState what="development plans" retry={() => q.refetch()} />
        : !all.length ? <EmptyState icon="sparkle" emptyTitle="No development plans yet" emptyLine="Note someone’s strengths and one action that builds their confidence or ownership." add={['New development plan', '#new-voice']} />
        : !rows.length ? <NoResults query={list.q} clear={list.reset} />
        : <DataTable rowKey={v => v.id} rows={rows} cols={cols} sort={list.sort} dir={list.dir} onSort={(sort, dir) => list.set({ sort, dir })} />}
    </section>
  </>;
}
