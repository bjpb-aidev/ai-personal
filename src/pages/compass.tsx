// M1 Compass pages: SCR-005 Mission, Values (separate tabs, 28 Oct 2026), SCR-006 Roles, SCR-007 Goals, SCR-008 Goal Detail.
import { useState } from 'react';
import { Ic } from '../ui/icons.tsx';
import { Avatar, Card, DataTable, Dash, EmptyState, ErrorState, NoResults, PageHeader, Pill, Skeleton, Status, Toolbar, sortRows, useListState } from '../ui/components.tsx';
import type { Col } from '../ui/components.tsx';
import { Modal, useToast } from '../ui/feedback.tsx';
import { SubmitButton } from '../ui/form.tsx';
import { api, ApiError } from '../lib/api.ts';
import { useGoal, useGoals, useMission, useRefresh, useRoles, useValues, useVoice } from '../lib/queries.ts';
import { href } from '../lib/router.tsx';
import { askMentor } from '../mentor/Companion.tsx';
import type { Goal, Role, Value } from '../../shared/domain.ts';
import { shortDate, weekRange } from '../../shared/dates.ts';

const fmtDate = (iso: string) => shortDate(iso.slice(0, 10)) + ' ' + iso.slice(0, 4);

// Mission and Values are separate Compass tabs (owner request, 28 Oct 2026). Find Your Voice stays with the mission.
export function MissionPage() {
  const mission = useMission(), voice = useVoice();
  const m = mission.data?.current;
  return <>
    <PageHeader eyebrow="Compass" title="Mission" sub="The personal mission every weekly plan starts from."
      actions={<><button className="btn btn-outline" onClick={() => askMentor('Mission statement', 'Direction reflection')}><Ic name="sparkle" size="sm" /> Reflect with the mentor</button>
        <a className="btn btn-primary" href="#edit-mission"><Ic name="edit" size="sm" /> {m ? 'Edit mission' : 'Write mission'}</a></>} />
    <div className="grid-main"><div className="col">
      <Card title="Personal mission" icon="flag">
        {mission.isLoading ? <Skeleton /> : mission.isError ? <ErrorState what="your mission" retry={() => mission.refetch()} />
          : !m ? <EmptyState icon="flag" emptyTitle="No mission yet" emptyLine="Write the mission your weekly planning starts from." add={['Write mission', '#edit-mission']} />
          : <>
            <div className="actions"><Pill kind="info">Version {m.version} · current</Pill><span className="meta">Saved {fmtDate(m.createdAt)}</span></div>
            <p className="quote">{m.text}</p>
            <dl className="kv">
              <dt>Contribution</dt><dd>{m.contribution ?? <Dash />}</dd><dt>Character</dt><dd>{m.character ?? <Dash />}</dd>
              <dt>Relationships</dt><dd>{m.relationships ?? <Dash />}</dd><dt>Boundaries</dt><dd>{m.boundaries ?? <Dash />}</dd>
            </dl>
            {mission.data!.earlier.length > 0 && <details><summary>Earlier versions ({mission.data!.earlier.length})</summary>
              <ul className="list">{mission.data!.earlier.map(e => <li key={e.id} style={{ padding: '8px 0' }}><span className="grow">
                <span className="meta">Version {e.version} · {fmtDate(e.createdAt)}</span><span>{e.text}</span></span></li>)}</ul></details>}
          </>}
      </Card>
    </div><div className="col">
      <Card title="Find Your Voice" icon="sparkle" actions={<a className="btn btn-ghost sm" href="#edit-voice"><Ic name="edit" size="sm" /> Edit voice</a>}>
        {voice.isLoading ? <Skeleton /> : voice.isError ? <ErrorState what="your voice" retry={() => voice.refetch()} />
          : !voice.data!.current ? <EmptyState icon="sparkle" emptyTitle="Not written yet" emptyLine="Your purpose, capabilities and the contribution you intend: distinct from your mission." add={['Write it', '#edit-voice']} />
          : <dl className="kv" style={{ gridTemplateColumns: 'minmax(0,1fr)' }}>
            <dt>Purpose</dt><dd>{voice.data!.current.purpose}</dd>
            <dt>Capabilities</dt><dd>{voice.data!.current.capabilities ?? <Dash />}</dd>
            <dt>Contribution</dt><dd>{voice.data!.current.contribution ?? <Dash />}</dd></dl>}
      </Card>
      <Card title="Values" icon="compass" actions={<a className="btn btn-ghost sm" href="#values">Open Values</a>}>
        <p className="meta">Your values have their own tab, with what each means, how it shows, and the tasks and notes linked to it.</p>
      </Card>
    </div></div>
  </>;
}

export function ValuesPage() {
  const values = useValues();
  const list = values.data ?? [];
  return <>
    <PageHeader eyebrow="Compass" title="Values" sub="The principles that guide your decisions, and where you’ve lived them."
      actions={<><button className="btn btn-outline" onClick={() => askMentor('My values', 'Direction reflection')}><Ic name="sparkle" size="sm" /> Reflect with the mentor</button>
        <a className="btn btn-primary" href="#new-value"><Ic name="plus" size="sm" /> Add value</a></>} />
    <Card title={`Values${list.length ? ` (${list.length})` : ''}`} icon="compass" raw>
      {values.isLoading ? <Skeleton /> : values.isError ? <ErrorState what="your values" retry={() => values.refetch()} />
        : !list.length ? <EmptyState icon="compass" emptyTitle="No values recorded" emptyLine="Name the values that guide your decisions." add={['Add value', '#new-value']} />
        : <DataTable<Value> rowKey={v => v.id} rows={list} cols={[
          { key: 'name', label: 'Value', render: v => <strong>{v.name}</strong> },
          { key: 'meaning', label: 'What it means', render: v => v.meaning ?? <Dash /> },
          { key: 'beh', label: 'Observable behaviour', render: v => v.behaviour ?? <Dash /> },
          { key: 'linked', label: 'Linked to', render: v => (v.linkedTasks || v.linkedNotes)
            ? <span className="meta">{[v.linkedTasks ? `${v.linkedTasks} task${v.linkedTasks === 1 ? '' : 's'}` : '', v.linkedNotes ? `${v.linkedNotes} note${v.linkedNotes === 1 ? '' : 's'}` : ''].filter(Boolean).join(' · ')}</span>
            : <span className="meta">Nothing yet</span> },
          { key: 'act', label: 'Actions', render: v => <a className="btn btn-ghost sm" href={href('edit-value', { id: v.id })} aria-label={`Edit ${v.name}`}><Ic name="edit" size="sm" /></a> }
        ]} />}
    </Card>
    <p className="meta">Link a task or a daily note to a value with <strong>Linked to</strong> on its form; the count shows here.</p>
  </>;
}

export function RolesPage() {
  const roles = useRoles();
  const list = useListState({ sort: 'name', dir: 'asc', tab: 'Active' });
  const [target, setTarget] = useState<Role | null>(null);
  const tabs = ['Active', 'Inactive', 'All'];
  const tab = list.tab || 'Active';
  const cols: Col<Role>[] = [
    { key: 'name', label: 'Role', sort: r => r.name, render: r => <strong>{r.name}</strong> },
    { key: 'resp', label: 'Responsibilities', render: r => r.responsibilities ? <span className="trunc" title={r.responsibilities}>{r.responsibilities}</span> : <Dash /> },
    { key: 'people', label: 'Important people', render: r => r.people.length ? <span style={{ display: 'flex', flexWrap: 'wrap', gap: 8 }}>{r.people.map(p => <span key={p.id} className="who"><Avatar name={p.name} />{p.name}</span>)}</span> : <Dash /> },
    { key: 'goals', label: 'Active goals', num: true, sort: r => r.activeGoals, render: r => r.activeGoals },
    { key: 'status', label: 'Status', render: r => <Status s={r.isActive ? 'Active' : 'Inactive'} /> },
    { key: 'act', label: 'Actions', render: r => r.isActive ? <button className="btn btn-ghost sm" onClick={() => setTarget(r)}>Mark inactive</button> : <span className="meta">History kept</span> }
  ];
  const all = roles.data ?? [];
  const rows = sortRows(all.filter(r => (tab === 'All' || (tab === 'Active') === r.isActive) && r.name.toLowerCase().includes(list.q.toLowerCase())), cols, list.sort, list.dir);
  return <>
    <PageHeader eyebrow="Compass" title="Roles" sub="Your life and work roles, so that no single role absorbs all your attention."
      actions={<a className="btn btn-primary" href="#new-role"><Ic name="plus" size="sm" /> Add role</a>} />
    <section className="card">
      <Toolbar what="roles" unit="role" count={rows.length} list={list} tabs={tabs} tabsLabel="Role status" />
      {roles.isLoading ? <Skeleton /> : roles.isError ? <ErrorState what="roles" retry={() => roles.refetch()} />
        : !all.length ? <EmptyState icon="users" emptyTitle="No roles yet" emptyLine="Add the roles you hold in life and work." add={['Add role', '#new-role']} />
        : !rows.length ? <NoResults query={list.q} clear={list.reset} />
        : <DataTable rowKey={r => r.id} rows={rows} cols={cols} sort={list.sort} dir={list.dir} onSort={(sort, dir) => list.set({ sort, dir })} />}
    </section>
    {target && <DeactivateDialog role={target} onClose={() => setTarget(null)} />}
  </>;
}

/** D-011: blocked while the role has Active goals; otherwise a warning-button confirmation. */
function DeactivateDialog({ role, onClose }: { role: Role; onClose: () => void }) {
  const [saving, setSaving] = useState(false);
  const refresh = useRefresh();
  const { toast } = useToast();
  if (role.activeGoals > 0) return <Modal title="This role still has active goals" onClose={onClose} initialFocus="[data-safe]"
    footer={<><a className="btn btn-outline" href={href('goals', { 'f-role': role.id })} onClick={onClose}>Review goals</a><button className="btn btn-primary" data-safe onClick={onClose}>Keep role active</button></>}>
    <p>{role.activeGoals} active goal{role.activeGoals > 1 ? 's' : ''} still belong{role.activeGoals > 1 ? '' : 's'} to “{role.name}”. Close {role.activeGoals > 1 ? 'them' : 'it'} or move {role.activeGoals > 1 ? 'them' : 'it'} to another role first.</p>
  </Modal>;
  async function go() {
    setSaving(true);
    try { await api.post(`/roles/${role.id}/deactivate`); await refresh(); toast('Role marked inactive.'); onClose(); }
    catch (e) { toast(e instanceof ApiError ? e.message : 'Couldn’t update the role.', 'error'); setSaving(false); }
  }
  return <Modal title={`Mark “${role.name}” inactive?`} onClose={onClose} initialFocus="[data-safe]"
    footer={<><button className="btn btn-ghost" data-safe onClick={onClose}>Cancel</button><SubmitButton saving={saving} type="button" kind="btn-warning" onClick={go}>Mark inactive</SubmitButton></>}>
    <p>It won’t be offered for new goals, Big Rocks or monthly outcomes. Its goals and Big Rocks stay linked as history.</p>
  </Modal>;
}

export function GoalsPage() {
  const goals = useGoals(), roles = useRoles();
  const list = useListState({ sort: 'review', dir: 'asc', tab: 'Active' });
  const tabs = ['Active', 'Paused', 'Closed', 'All'];
  const tab = list.tab || 'Active';
  const roleF = list.params['f-role'] ?? '';
  const cols: Col<Goal>[] = [
    { key: 'goal', label: 'Goal', sort: g => g.outcome, render: g => <><a href={href('goal', { id: g.id })}><strong>{g.outcome}</strong></a>{g.measure && <span className="meta" style={{ display: 'block' }}>{g.measure}</span>}</> },
    { key: 'role', label: 'Role', sort: g => g.roleName, render: g => g.roleName },
    { key: 'target', label: 'Target date', sort: g => g.targetDate ?? '9999', render: g => g.targetDate ? <span className="tnum">{shortDate(g.targetDate)}</span> : <Dash /> },
    { key: 'review', label: 'Review date', sort: g => g.reviewDate ?? '9999', render: g => g.reviewDate ? <span className="tnum">{shortDate(g.reviewDate)}</span> : <Dash /> },
    { key: 'status', label: 'Status', render: g => <Status s={g.status} /> }
  ];
  const all = goals.data ?? [];
  const q = list.q.toLowerCase();
  const rows = sortRows(all.filter(g => (tab === 'All' || g.status === tab) && (!roleF || g.roleId === roleF)
    && (g.outcome.toLowerCase().includes(q) || (g.measure ?? '').toLowerCase().includes(q))), cols, list.sort, list.dir);
  return <>
    <PageHeader eyebrow="Compass" title="Goals" sub="Role-aligned goals that your weekly Big Rocks trace back to."
      actions={<a className="btn btn-primary" href="#new-goal"><Ic name="plus" size="sm" /> Add goal</a>} />
    <section className="card">
      <Toolbar what="goals" unit="goal" count={rows.length} list={list} tabs={tabs} tabsLabel="Goal status"
        facets={[{ key: 'role', label: 'Role', opts: (roles.data ?? []).map(r => [r.id, r.name] as [string, string]) }]} />
      {goals.isLoading ? <Skeleton /> : goals.isError ? <ErrorState what="goals" retry={() => goals.refetch()} />
        : !all.length ? <EmptyState icon="target" emptyTitle="No goals yet" emptyLine="Add a goal linked to one of your roles." add={['Add goal', '#new-goal']} />
        : !rows.length ? <NoResults query={list.q} clear={list.reset} />
        : <DataTable rowKey={g => g.id} rows={rows} cols={cols} sort={list.sort} dir={list.dir} onSort={(sort, dir) => list.set({ sort, dir })} />}
    </section>
  </>;
}

export function GoalDetailPage({ id }: { id: string }) {
  const q = useGoal(id);
  if (q.isLoading) return <Skeleton />;
  if (q.isError || !q.data) return <ErrorState what="this goal" retry={() => q.refetch()} />;
  const { goal: g, bigRocks, reviews } = q.data;
  return <>
    <PageHeader back={['#goals', 'Goals']} crumbs={[['Workspace'], ['Compass', '#compass'], ['Goals', '#goals'], [g.outcome]]} title={g.outcome}
      actions={<><button className="btn btn-ghost" onClick={() => askMentor('Goals', 'Direction reflection')}><Ic name="sparkle" size="sm" /> Reflect</button>
        <a className="btn btn-outline" href={href('edit-goal', { id: g.id })}><Ic name="edit" size="sm" /> Edit</a>
        <a className="btn btn-primary" href={href('goal-review', { id: g.id })}>Review goal</a></>} />
    <section className="card"><div className="card-b"><dl className="kv">
      <dt>Status</dt><dd><Status s={g.status} /></dd><dt>Role</dt><dd>{g.roleName}</dd>
      <dt>Target date</dt><dd>{g.targetDate ? shortDate(g.targetDate) : <Dash />}</dd><dt>Next review</dt><dd>{g.reviewDate ? shortDate(g.reviewDate) : <Dash />}</dd>
    </dl></div></section>
    <div className="grid-main"><div className="col">
      <Card title="Definition of success" icon="flag"><dl className="kv">
        <dt>Success measure</dt><dd>{g.measure ?? <Dash />}</dd><dt>Next milestone</dt><dd>{g.milestone ?? <Dash />}</dd></dl></Card>
      <Card title="Big Rocks advancing this goal" icon="target" raw>
        {!bigRocks.length ? <EmptyState icon="target" emptyTitle="No Big Rocks yet" emptyLine="Link a weekly Big Rock to this goal when you plan your week." add={['Add Big Rock', '#new-bigrock']} />
          : <ul className="list">{bigRocks.map(b => <li key={b.id}><span className="grow"><strong>{b.title}</strong><span className="meta">{b.result} · Week of {weekRange(b.weekStart)}</span></span><Status s={b.status} /></li>)}</ul>}
      </Card>
    </div><div className="col">
      <Card title="Review history" icon="refresh" raw>
        {!reviews.length ? <EmptyState icon="refresh" emptyTitle="Not reviewed yet" emptyLine="Goal reviews arrive with the review tools in a later release." />
          : <ul className="list">{reviews.map(r => <li key={r.id}><span className="grow"><span className="meta">{shortDate(r.reviewedOn)}</span><span>{r.assessment}</span></span><Pill>{r.decision}</Pill></li>)}</ul>}
      </Card>
    </div></div>
  </>;
}
