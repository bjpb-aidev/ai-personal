// Create and edit screens (UI Spec §6). Each is page-hosted on its own route and follows the shared form contract (CC-02).
import { useState } from 'react';
import type { ReactNode } from 'react';
import { FormPage, Radios, Select, SubmitButton, TextArea, TextField, useForm } from '../ui/form.tsx';
import type { FieldProps } from '../ui/form.tsx';
import { ErrorState, PageHeader, Skeleton } from '../ui/components.tsx';
import { Modal, useToast } from '../ui/feedback.tsx';
import { api, ApiError } from '../lib/api.ts';
import { useAction, useDay, useEntry, useGoal, useMission, usePeople, useRefresh, useRoles, useValues, useVoice, useVoicePlans, useWeek, useGoals } from '../lib/queries.ts';
import { usePlanMe } from '../lib/viewdate.tsx';
import type { PlanMe as Me } from '../lib/viewdate.tsx';
import { href, useRouter } from '../lib/router.tsx';
import { askMentor } from '../mentor/Companion.tsx';
import { DIMENSION, ENTRY_CATEGORY, MONTHLY_ITEM_TYPE, QUADRANT } from '../../shared/domain.ts';
import type { NoteLink } from '../../shared/domain.ts';
import { isDate, isTime, monthLabel, shortDate, weekRange } from '../../shared/dates.ts';
import { useQuery } from '@tanstack/react-query';
import { Ic } from '../ui/icons.tsx';

const req = (msg: string) => (v: string) => (v.trim() ? undefined : msg);
const opt = <T extends string>(xs: readonly T[]) => xs.map(x => [x, x] as [string, string]);

/** Common submit tail: refresh data, confirm with a toast and go back. */
function useDone() {
  const refresh = useRefresh(); const { toast } = useToast(); const { navigate } = useRouter();
  return async (message: string, to: string) => { await refresh(); toast(message); navigate(to); };
}

/** Waits for the data an edit form is prefilled from (CC-03 states), then renders it. */
function Loaded({ qs, what, children }: { qs: { isLoading: boolean; isError: boolean; refetch: () => unknown }[]; what: string; children: () => ReactNode }) {
  if (qs.some(q => q.isLoading)) return <Skeleton />;
  const bad = qs.find(q => q.isError);
  if (bad) return <ErrorState what={what} retry={() => bad.refetch()} />;
  return <>{children()}</>;
}

// ---------- SCR-033 New / edit value ----------
export function ValueForm({ id }: { id?: string }) {
  const values = useValues();
  return <Loaded qs={[values]} what="your values">{() => {
    const v = values.data!.find(x => x.id === id);
    return <ValueFormInner id={v?.id} initial={{ name: v?.name ?? '', meaning: v?.meaning ?? '', behaviour: v?.behaviour ?? '' }} />;
  }}</Loaded>;
}
function ValueFormInner({ id, initial }: { id?: string; initial: { name: string; meaning: string; behaviour: string } }) {
  const done = useDone();
  const form = useForm({ initial, rules: { name: req('Enter the value.') },
    submit: async v => { if (id) await api.put(`/values/${id}`, v); else await api.post('/values', v); await done('Value saved.', '#mission'); } });
  return <FormPage form={form} back={['#mission', 'Mission & Values']} eyebrow="Compass" title={id ? 'Edit value' : 'New value'} submitLabel="Save value"
    context={<p className="meta"><button type="button" className="task-ask" onClick={() => askMentor('Values', 'Direction reflection')}><span style={{ textDecoration: 'underline' }}>Ask the mentor for reflective questions</span></button>. You decide what you write.</p>}>
    <TextField f={form.field('name')} label="Value" required />
    <TextArea f={form.field('meaning')} label="What it means to you" />
    <TextArea f={form.field('behaviour')} label="Observable behaviour" help="What would someone see you do when you live this value?" />
  </FormPage>;
}

// ---------- SCR-034 Edit mission ----------
export function MissionForm() {
  const mission = useMission();
  return <Loaded qs={[mission]} what="your mission">{() => {
    const m = mission.data!.current;
    return <MissionFormInner next={mission.data!.nextVersion} initial={{ text: m?.text ?? '', contribution: m?.contribution ?? '', character: m?.character ?? '', relationships: m?.relationships ?? '', boundaries: m?.boundaries ?? '' }} />;
  }}</Loaded>;
}
function MissionFormInner({ next, initial }: { next: number; initial: Record<'text' | 'contribution' | 'character' | 'relationships' | 'boundaries', string> }) {
  const done = useDone();
  const form = useForm({ initial, rules: { text: req('Enter your mission statement.') },
    submit: async v => { await api.post('/mission', v); await done(`Mission saved as version ${next}.`, '#mission'); } });
  return <FormPage form={form} back={['#mission', 'Mission & Values']} eyebrow="Compass" title="Edit mission" submitLabel={`Save as version ${next}`}
    context={next > 1 ? <p className="meta">Saving creates version {next}. Version {next - 1} is kept.</p> : undefined}>
    <TextArea f={form.field('text')} label="Mission statement" required />
    <TextArea f={form.field('contribution')} label="Contribution" help="The contribution you intend to make." />
    <TextField f={form.field('character')} label="Character" />
    <TextField f={form.field('relationships')} label="Relationships" />
    <TextField f={form.field('boundaries')} label="Boundaries" />
  </FormPage>;
}

// ---------- SCR-035 Edit voice ----------
export function VoiceForm() {
  const voice = useVoice();
  return <Loaded qs={[voice]} what="your voice">{() => {
    const c = voice.data!.current;
    return <VoiceFormInner initial={{ purpose: c?.purpose ?? '', capabilities: c?.capabilities ?? '', contribution: c?.contribution ?? '' }} />;
  }}</Loaded>;
}
function VoiceFormInner({ initial }: { initial: Record<'purpose' | 'capabilities' | 'contribution', string> }) {
  const done = useDone();
  const form = useForm({ initial, rules: { purpose: req('Enter your purpose.') },
    submit: async v => { await api.post('/voice', v); await done('Voice saved.', '#mission'); } });
  return <FormPage form={form} back={['#mission', 'Mission & Values']} eyebrow="Compass · The 8th Habit" title="Find Your Voice" submitLabel="Save voice">
    <TextArea f={form.field('purpose')} label="Purpose" required />
    <TextArea f={form.field('capabilities')} label="Recognised capabilities" />
    <TextArea f={form.field('contribution')} label="Intended contribution" />
  </FormPage>;
}

// ---------- SCR-036 New role ----------
export function RoleForm() {
  const people = usePeople();
  const done = useDone();
  const [picked, setPicked] = useState<string[]>([]);
  const form = useForm({ initial: { name: '', responsibilities: '', desiredContribution: '', newPeople: '' }, rules: { name: req('Enter the role name.') },
    submit: async v => {
      await api.post('/roles', { ...v, personIds: picked, newPeople: v.newPeople.split(',').map(s => s.trim()).filter(Boolean) });
      await done('Role saved.', '#roles');
    } });
  return <FormPage form={form} back={['#roles', 'Roles']} eyebrow="Compass" title="New role" submitLabel="Save role">
    <TextField f={form.field('name')} label="Role name" required />
    <TextArea f={form.field('responsibilities')} label="Responsibilities" />
    <TextArea f={form.field('desiredContribution')} label="Desired contribution" />
    <fieldset className="field"><legend>Important people</legend>
      {people.data?.length ? <div className="opts">{people.data.map(p => <label key={p.id}>
        <input type="checkbox" checked={picked.includes(p.id)} onChange={e => setPicked(xs => e.target.checked ? [...xs, p.id] : xs.filter(x => x !== p.id))} /> {p.name}</label>)}</div>
        : <span className="help">No people recorded yet.</span>}
    </fieldset>
    <TextField f={form.field('newPeople')} label="Add people" help="Names separated by commas. Notes about people stay private to you." />
  </FormPage>;
}

// ---------- SCR-037 New / edit goal ----------
export function GoalForm({ id }: { id?: string }) {
  const roles = useRoles();
  const goal = useGoal(id ?? '');
  return <Loaded qs={id ? [roles, goal] : [roles]} what={id ? 'this goal' : 'your roles'}>{() => {
    const g = goal.data?.goal;
    return <GoalFormInner id={id} roles={roles.data!.filter(r => r.isActive || r.id === g?.roleId).map(r => [r.id, r.name] as [string, string])}
      initial={{ roleId: g?.roleId ?? '', outcome: g?.outcome ?? '', measure: g?.measure ?? '', targetDate: g?.targetDate ?? '', milestone: g?.milestone ?? '', reviewDate: g?.reviewDate ?? '' }} status={g?.status} />;
  }}</Loaded>;
}
function GoalFormInner({ id, roles, initial, status }: { id?: string; roles: [string, string][]; initial: Record<'roleId' | 'outcome' | 'measure' | 'targetDate' | 'milestone' | 'reviewDate', string>; status?: string }) {
  const done = useDone();
  const [st, setSt] = useState(status ?? 'Active');
  const form = useForm({ initial, rules: { roleId: req('Choose the role this goal serves.'), outcome: req('Enter the desired outcome.') },
    submit: async v => {
      if (id) await api.put(`/goals/${id}`, { ...v, status: st }); else await api.post('/goals', v);
      await done('Goal saved.', id ? `#goal?id=${id}` : '#goals');
    } });
  if (!roles.length) return <ErrorState what="active roles — add a role first" retry={() => { location.hash = '#new-role'; }} />;
  return <FormPage form={form} back={id ? [`#goal?id=${id}`, 'Goal'] : ['#goals', 'Goals']} eyebrow="Compass" title={id ? 'Edit goal' : 'New goal'} submitLabel="Save goal">
    <Select f={form.field('roleId')} label="Role" required options={roles} />
    <TextArea f={form.field('outcome')} label="Desired outcome" required />
    <TextArea f={form.field('measure')} label="Success measure" help="Evidence that the goal is achieved." />
    <TextField f={form.field('targetDate')} label="Target date" type="date" />
    <TextField f={form.field('milestone')} label="Next milestone" />
    <TextField f={form.field('reviewDate')} label="Review date" type="date" />
    {id && <div className="field"><label htmlFor="goal-status">Status</label>
      <select id="goal-status" value={st} onChange={e => setSt(e.target.value)}>{['Active', 'Paused', 'Closed'].map(s => <option key={s}>{s}</option>)}</select>
      <span className="help">Close or move a goal before marking its role inactive.</span></div>}
  </FormPage>;
}

// ---------- SCR-031 New monthly item ----------
export function MonthlyItemForm() {
  const me = usePlanMe(), roles = useRoles();
  return <Loaded qs={[me, roles]} what="the month">{() => <MonthlyItemInner me={me.data!} roles={roles.data!.filter(r => r.isActive).map(r => [r.id, r.name] as [string, string])} />}</Loaded>;
}
function MonthlyItemInner({ me, roles }: { me: Me; roles: [string, string][] }) {
  const done = useDone();
  const form = useForm({ initial: { type: '', description: '', date: '', roleId: '' },
    rules: { type: req('Choose the type.'), description: req('Enter a description.'), roleId: (v, all) => all.type === 'Monthly outcome' && !v ? 'Choose the role this outcome serves.' : undefined },
    submit: async v => { await api.post('/monthly-items', { ...v, month: me.month }); await done('Monthly item saved.', '#month'); } });
  return <FormPage form={form} back={['#month', monthLabel(me.month)]} eyebrow="Monthly Overview" title="New monthly item" submitLabel="Save item">
    <Select f={form.field('type')} label="Type" required options={opt(MONTHLY_ITEM_TYPE)} />
    <TextArea f={form.field('description')} label="Description" required />
    <TextField f={form.field('date')} label="Date" type="date" />
    <Select f={form.field('roleId')} label="Role" required={form.values.type === 'Monthly outcome'} options={roles} placeholder="No role"
      help="Required for a monthly outcome." />
  </FormPage>;
}

// ---------- SCR-028 Edit weekly focus ----------
export function WeekFocusForm() {
  const me = usePlanMe(); const week = useWeek(me.data?.weekStart);
  return <Loaded qs={[me, week]} what="this week">{() => <WeekFocusInner ws={me.data!.weekStart} mission={week.data!.mission}
    initial={{ focus: week.data!.plan.focus ?? '', constraints: week.data!.plan.constraints ?? '' }} />}</Loaded>;
}
function WeekFocusInner({ ws, mission, initial }: { ws: string; mission: string | null; initial: { focus: string; constraints: string } }) {
  const done = useDone();
  const form = useForm({ initial, rules: {}, submit: async v => { await api.put(`/weeks/${ws}/focus`, v); await done('Weekly focus saved.', '#week'); } });
  return <FormPage form={form} back={['#week', 'Weekly Compass']} eyebrow="Weekly Compass" title={`Week of ${weekRange(ws)}`} submitLabel="Save weekly focus"
    context={<section className="card"><div className="card-b"><div className="eyebrow">Your mission</div><p className="muted">{mission ?? 'No mission yet.'}</p></div></section>}>
    <TextArea f={form.field('focus')} label="Weekly focus" />
    <TextArea f={form.field('constraints')} label="Known constraints" />
  </FormPage>;
}

// ---------- SCR-027 New Big Rock ----------
export function BigRockForm() {
  const me = usePlanMe(), roles = useRoles(), goals = useGoals();
  return <Loaded qs={[me, roles, goals]} what="your roles and goals">{() => <BigRockInner ws={me.data!.weekStart}
    roles={roles.data!.filter(r => r.isActive).map(r => [r.id, r.name] as [string, string])}
    goals={goals.data!.filter(g => g.status === 'Active').map(g => [g.id, `${g.outcome} (${g.roleName})`] as [string, string])} />}</Loaded>;
}
function BigRockInner({ ws, roles, goals }: { ws: string; roles: [string, string][]; goals: [string, string][] }) {
  const done = useDone();
  const form = useForm({ initial: { roleId: '', title: '', result: '', goalId: '', responsibility: '', unscheduledReason: '' },
    rules: { roleId: req('Choose the role this Big Rock serves.'), title: req('Write the Big Rock.'), result: req('Describe the observable intended result.') },
    submit: async v => { await api.post('/big-rocks', { ...v, weekStart: ws }); await done('Big Rock saved.', '#week'); } });
  return <FormPage form={form} back={['#week', 'Weekly Compass']} eyebrow="Weekly Compass" title="New Big Rock" submitLabel="Save Big Rock"
    context={<p className="meta">A Quadrant II priority for the week of {weekRange(ws)}. Three to five a week is a good starting point.</p>}>
    <Select f={form.field('roleId')} label="Role" required options={roles} />
    <TextField f={form.field('title')} label="Big Rock" required />
    <TextArea f={form.field('result')} label="Observable intended result" required />
    <Select f={form.field('goalId')} label="Goal it advances" options={goals} placeholder="No goal" />
    <TextField f={form.field('responsibility')} label="Responsibility" help="When no goal applies." />
    <TextField f={form.field('unscheduledReason')} label="If it won’t get protected time, why?" />
  </FormPage>;
}

// ---------- SCR-024 Edit main outcome ----------
export function OutcomeForm() {
  const me = usePlanMe(); const day = useDay(me.data?.today);
  return <Loaded qs={[me, day]} what="today’s plan">{() => <OutcomeInner date={me.data!.today}
    rocks={day.data!.bigRocks.map(b => [b.id, b.title] as [string, string])} initial={{ outcome: day.data!.plan.outcome ?? '', bigRockId: day.data!.plan.bigRockId ?? '' }} />}</Loaded>;
}
function OutcomeInner({ date, rocks, initial }: { date: string; rocks: [string, string][]; initial: { outcome: string; bigRockId: string } }) {
  const done = useDone();
  const form = useForm({ initial, rules: { outcome: req('Enter the main outcome.') },
    submit: async v => { await api.put(`/days/${date}/outcome`, v); await done('Main outcome saved.', '#today'); } });
  return <FormPage form={form} back={['#today', 'Today']} eyebrow="Today" title="Today’s main outcome" submitLabel="Save outcome">
    <TextArea f={form.field('outcome')} label="Main outcome" required help="What one result would make today a success?" />
    <Select f={form.field('bigRockId')} label="Weekly Big Rock it advances" options={rocks} placeholder="No Big Rock today" />
  </FormPage>;
}

// ---------- SCR-023 New task / Organise a task ----------
export function TaskForm({ id, list, quadrant }: { id?: string; list?: string; quadrant?: string }) {
  const me = usePlanMe(); const day = useDay(me.data?.today); const action = useAction(id);
  return <Loaded qs={id ? [me, day, action] : [me, day]} what="the task">{() => {
    const a = action.data;
    const planFor = a ? (a.dailyPlanDate ? 'day' : 'month') : list === 'month' || !day.data!.plan.id ? 'month' : 'day';
    const nextSeq = (p: string) => String(Math.max(0, ...day.data!.tasks.filter(t => t.priority === p).map(t => t.sequence ?? 0)) + 1);
    return <TaskInner me={me.data!} id={id} hasDayPlan={!!day.data!.plan.id} nextSeq={nextSeq} known={a?.links ?? []}
      initial={{ description: a?.description ?? '', planFor: a?.captured ? 'day' : planFor, priority: a?.priority ?? '', sequence: a?.sequence ? String(a.sequence) : '', link: (a?.links ?? []).map(l => l.key).join(','), quadrant: a?.quadrant ?? (quadrant && (QUADRANT as readonly string[]).includes(quadrant) ? quadrant : ''), planningResponse: a?.planningResponse ?? '' }} />;
  }}</Loaded>;
}
type TaskValues = Record<'description' | 'planFor' | 'priority' | 'sequence' | 'link' | 'quadrant' | 'planningResponse', string>;
function TaskInner({ me, id, hasDayPlan, nextSeq, known, initial }: { me: Me; id?: string; hasDayPlan: boolean; nextSeq: (p: string) => string; known: NoteLink[]; initial: TaskValues }) {
  const done = useDone();
  const back: [string, string] = initial.planFor === 'month' || id ? ['#month', monthLabel(me.month)] : ['#today', 'Today'];
  const form = useForm<TaskValues>({ initial,
    rules: {
      description: req('Enter what needs doing.'),
      planFor: v => (v === 'day' && !hasDayPlan ? 'Set today’s main outcome first.' : undefined),
      priority: (v, all) => (all.planFor === 'day' && !v ? 'Choose the priority.' : undefined),
      sequence: v => (v && !/^[1-9]\d*$/.test(v) ? 'Enter a whole number from 1.' : undefined)
    },
    submit: async v => {
      const body = { ...v, links: v.link.split(',').filter(Boolean), date: me.today, month: me.month, sequence: v.sequence || (v.priority ? nextSeq(v.priority) : '') };
      if (id) await api.put(`/actions/${id}`, body); else await api.post('/actions', body);
      await done(id ? 'Task updated.' : 'Task saved.', v.planFor === 'day' ? '#today' : '#month');
    } });
  return <FormPage form={form} back={back} eyebrow={id ? 'Organise task' : 'Today'} title={id ? 'Organise task' : 'New task'} submitLabel="Save task">
    <TextField f={form.field('description')} label="What needs doing" required />
    <Radios f={form.field('planFor')} label="Plan for" required options={[['day', 'Today'], ['month', `${monthLabel(me.month).split(' ')[0]} master task list`]]} />
    <Select f={form.field('priority')} label="Priority" required={form.values.planFor === 'day'} options={[['A', 'A — vital'], ['B', 'B — important'], ['C', 'C — optional']]} placeholder="Choose…" />
    <TextField f={form.field('sequence')} label="Sequence" type="number" help={form.values.priority ? `Leave empty for ${form.values.priority}${nextSeq(form.values.priority)}.` : 'Order within its priority (1, 2, 3…).'} />
    {/* Linked to (owner request, 27 Oct 2026): replaces "Big Rock it advances"; several Big Rocks, goals, roles and values */}
    <LinkPicker f={form.field('link')} date={me.today} weekStart={me.weekStart} known={known} kinds={['bigrock', 'goal', 'role', 'value']}
      help="Optional. What this task serves: Big Rocks, goals, roles or values. Link as many as fit." />
    <details open={!!initial.quadrant}><summary>More options</summary><div className="form" style={{ marginTop: 12 }}>
      <Select f={form.field('quadrant')} label="Time Matrix quadrant" options={QUADRANT.map(q => [q, `Quadrant ${q}`] as [string, string])} placeholder="Not placed" />
      <TextField f={form.field('planningResponse')} label="Planning response" help="E.g. do, schedule and protect, redirect, reduce." />
    </div></details>
  </FormPage>;
}

// ---------- SCR-025 New and edit note ----------
// Links (owner request, 27 Oct 2026): a note can link to several tasks, Big Rocks, goals, roles and values, and a missing
// value, role, goal or Big Rock can be created from here. The form keeps the links as one comma-separated "kind:id" list.
export function NoteForm({ id }: { id?: string }) {
  const me = usePlanMe(); const day = useDay(me.data?.today);
  return <Loaded qs={[me, day]} what="today’s plan">{() => {
    const n = id ? day.data!.notes.find(x => x.id === id) : undefined;
    if (id && !n) return <div className="state"><h4>Note not found</h4><p>It may belong to another day. Go to that day on Today and choose Edit there.</p><a className="btn btn-primary" href="#today">Back to Today</a></div>;
    const stamp = n ? `Recorded ${shortDate(n.recordedDate)} at ${n.recordedTime}${n.editedTime ? `, last edited ${shortDate(n.editedDate)} at ${n.editedTime}` : ''}. Saving records this edit’s time too.` : null;
    const initial = n ? { text: n.text, reason: n.reason ?? '', owner: n.owner ?? '', followUp: n.followUp ?? '', link: n.links.map(l => l.key).join(',') }
      : { text: '', reason: '', owner: '', followUp: '', link: '' };
    return <NoteInner date={me.data!.today} weekStart={me.data!.weekStart} known={n?.links ?? []} id={id} initial={initial} stamp={stamp} />;
  }}</Loaded>;
}
function NoteInner({ date, weekStart, known, id, initial, stamp }: { date: string; weekStart: string; known: NoteLink[]; id?: string; initial: Record<'text' | 'reason' | 'owner' | 'followUp' | 'link', string>; stamp: string | null }) {
  const done = useDone();
  const form = useForm({ initial,
    rules: { text: req('Enter the note.'), link: req('Link the note to at least one task, Big Rock, goal, role or value.') },
    submit: async v => {
      const body = { ...v, links: v.link.split(',').filter(Boolean) };
      if (id) await api.put(`/notes/${id}`, body); else await api.post('/notes', { ...body, date });
      await done(id ? 'Note updated.' : 'Note saved.', '#today');
    } });
  return <FormPage form={form} back={['#today', 'Today']} eyebrow="Today" title={id ? 'Edit note' : 'New note'} submitLabel="Save note">
    <p className="meta"><Ic name="clock" size="sm" /> {stamp ?? `Date and time are recorded automatically when you save, like a journal entry (${shortDate(date)}).`}</p>
    <TextArea f={form.field('text')} label="Note or decision" required />
    <TextField f={form.field('reason')} label="Reason" />
    <TextField f={form.field('owner')} label="Owner" help="Who owns the follow-up. Kept private to you." />
    <TextField f={form.field('followUp')} label="Follow-up date" type="date" />
    <LinkPicker f={form.field('link')} date={date} weekStart={weekStart} known={known} required />
  </FormPage>;
}

type NewKind = 'value' | 'role' | 'goal' | 'bigrock';
const KIND_LABEL: Record<NoteLink['kind'], string> = { action: 'Task', bigrock: 'Big Rock', goal: 'Goal', role: 'Role', value: 'Value' };

/** Several links of five kinds: chosen ones as removable chips, a grouped list to add more, and Create new. */
function LinkPicker({ f, date, weekStart, known, kinds = ['action', 'bigrock', 'goal', 'role', 'value'], required = false, help }: {
  f: FieldProps; date: string; weekStart: string; known: NoteLink[]; kinds?: NoteLink['kind'][]; required?: boolean; help?: string;
}) {
  const day = useDay(date); const goals = useGoals(); const roles = useRoles(); const values = useValues();
  const [creating, setCreating] = useState<NewKind | null>(null);
  const groups: [NoteLink['kind'], string, [string, string][]][] = [
    ['action', 'Today’s tasks', (day.data?.tasks ?? []).map(t => [`action:${t.id}`, t.description])],
    ['bigrock', 'This week’s Big Rocks', (day.data?.bigRocks ?? []).map(b => [`bigrock:${b.id}`, b.title])],
    ['goal', 'Active goals', (goals.data ?? []).filter(g => g.status === 'Active').map(g => [`goal:${g.id}`, `${g.outcome} (${g.roleName})`])],
    ['role', 'Roles', (roles.data ?? []).filter(r => r.isActive).map(r => [`role:${r.id}`, r.name])],
    ['value', 'Values', (values.data ?? []).map(v => [`value:${v.id}`, v.name])]
  ];
  const shown = groups.filter(([k]) => kinds.includes(k));
  const names = kinds.map(k => KIND_LABEL[k].replace(/^(Task|Goal|Role|Value)$/, m => m.toLowerCase()));
  const what = names.length > 1 ? `${names.slice(0, -1).join(', ')} or ${names.at(-1)}` : names[0];
  const label = new Map<string, string>(known.map(k => [k.key, k.label]));
  for (const [, , opts] of groups) for (const [k, l] of opts) label.set(k, l);
  const chosen = f.value ? f.value.split(',').filter(Boolean) : [];
  const set = (keys: string[]) => f.onChange([...new Set(keys)].join(','));
  const kindOf = (key: string) => KIND_LABEL[key.split(':')[0] as NoteLink['kind']] ?? 'Link';

  return <div className={`field ${f.error ? 'invalid' : ''}`}>
    <label htmlFor={f.id}>Linked to {required && <span className="req" aria-hidden="true">*</span>}</label>
    {chosen.length > 0 && <ul className="link-chips" aria-label="Linked items">{chosen.map(k => <li key={k} className="chip">
      <span className="meta">{kindOf(k)}</span> {label.get(k) ?? 'Item'}
      <button type="button" className="icon-btn sm" onClick={() => set(chosen.filter(x => x !== k))} aria-label={`Remove link to ${label.get(k) ?? 'item'}`}><Ic name="x" size="sm" /></button></li>)}</ul>}
    <select id={f.id} value="" aria-invalid={!!f.error} aria-required={required || undefined} aria-describedby={`${f.id}-msg ${f.id}-help`}
      onChange={e => { if (e.target.value) set([...chosen, e.target.value]); }} onBlur={f.onBlur}>
      <option value="">{chosen.length ? 'Add another link…' : `Choose a ${what}…`}</option>
      {shown.map(([kind, name, opts]) => <optgroup key={kind} label={name}>
        {opts.filter(([k]) => !chosen.includes(k)).map(([k, l]) => <option key={k} value={k}>{l}</option>)}
        {!opts.some(([k]) => !chosen.includes(k)) && <option disabled value="">{opts.length ? 'All linked' : 'None yet'}</option>}</optgroup>)}
    </select>
    <span className="help" id={`${f.id}-help`}>{help ?? 'Link as many as fit.'} Missing one? Create it:{' '}
      {(['value', 'role', 'goal', 'bigrock'] as NewKind[]).map(k => <button key={k} type="button" className="btn btn-ghost sm" onClick={() => setCreating(k)}><Ic name="plus" size="sm" /> {KIND_LABEL[k]}</button>)}</span>
    <span className="msg" id={`${f.id}-msg`}>{f.error && <><Ic name="alert" size="sm" />{f.error}</>}</span>
    {creating && <QuickCreate kind={creating} weekStart={weekStart} roles={(roles.data ?? []).filter(r => r.isActive)} goals={(goals.data ?? []).filter(g => g.status === 'Active')}
      onClose={() => setCreating(null)} onCreated={key => { setCreating(null); set([...chosen, key]); }} />}
  </div>;
}

/** Create a value, role, goal or this week's Big Rock without leaving the note, then link it. */
function QuickCreate({ kind, weekStart, roles, goals, onClose, onCreated }: { kind: NewKind; weekStart: string; roles: { id: string; name: string }[]; goals: { id: string; outcome: string; roleId: string }[]; onClose: () => void; onCreated: (key: string) => void }) {
  const refresh = useRefresh(); const { toast } = useToast();
  const [v, setV] = useState<Record<string, string>>({ roleId: roles.length === 1 ? roles[0].id : '' });
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [saving, setSaving] = useState(false);
  const field = (name: string, lab: string, opts: { required?: boolean; area?: boolean; help?: string } = {}) => <div className={`field ${errors[name] ? 'invalid' : ''}`}>
    <label htmlFor={`qc-${name}`}>{lab} {opts.required && <span className="req" aria-hidden="true">*</span>}</label>
    {opts.area ? <textarea id={`qc-${name}`} value={v[name] ?? ''} onChange={e => setV({ ...v, [name]: e.target.value })} />
      : <input id={`qc-${name}`} value={v[name] ?? ''} onChange={e => setV({ ...v, [name]: e.target.value })} />}
    {opts.help && <span className="help">{opts.help}</span>}
    <span className="msg">{errors[name] && <><Ic name="alert" size="sm" />{errors[name]}</>}</span></div>;
  const pick = (name: string, lab: string, options: [string, string][], required: boolean, empty: string) => <div className={`field ${errors[name] ? 'invalid' : ''}`}>
    <label htmlFor={`qc-${name}`}>{lab} {required && <span className="req" aria-hidden="true">*</span>}</label>
    <select id={`qc-${name}`} value={v[name] ?? ''} onChange={e => setV({ ...v, [name]: e.target.value })}>
      <option value="">{options.length ? 'Choose…' : empty}</option>{options.map(([id, n]) => <option key={id} value={id}>{n}</option>)}</select>
    <span className="msg">{errors[name] && <><Ic name="alert" size="sm" />{errors[name]}</>}</span></div>;
  const spec = {
    value: { title: 'New value', url: '/values', body: () => ({ name: v.name, meaning: v.meaning }) },
    role: { title: 'New role', url: '/roles', body: () => ({ name: v.name, responsibilities: v.responsibilities }) },
    goal: { title: 'New goal', url: '/goals', body: () => ({ outcome: v.outcome, roleId: v.roleId, measure: v.measure }) },
    bigrock: { title: 'New Big Rock for this week', url: '/big-rocks', body: () => ({ title: v.title, result: v.result, roleId: v.roleId, goalId: v.goalId || undefined, weekStart }) }
  }[kind];
  async function save() {
    setSaving(true); setErrors({});
    try {
      const r = await api.post<{ id: string }>(spec.url, spec.body());
      await refresh(); toast(`${KIND_LABEL[kind]} created and linked.`, 'success'); onCreated(`${kind}:${r.id}`);
    } catch (e) {
      if (e instanceof ApiError && Object.keys(e.errors).length) setErrors(e.errors); else toast('Couldn’t create it.', 'error');
    } finally { setSaving(false); }
  }
  const roleOpts = roles.map(r => [r.id, r.name] as [string, string]);
  return <Modal title={spec.title} onClose={onClose} initialFocus="#qc-name, #qc-outcome, #qc-title"
    footer={<><button className="btn btn-ghost" onClick={onClose}>Cancel</button><SubmitButton saving={saving} type="button" onClick={save}>Create and link</SubmitButton></>}>
    {kind === 'value' && <>{field('name', 'Value', { required: true })}{field('meaning', 'What it means to you', { area: true })}</>}
    {kind === 'role' && <>{field('name', 'Role', { required: true, help: 'E.g. Program manager, Parent, Cyclist.' })}{field('responsibilities', 'Responsibilities', { area: true })}</>}
    {kind === 'goal' && <>{field('outcome', 'Desired outcome', { required: true })}{pick('roleId', 'Role it serves', roleOpts, true, 'Create a role first')}{field('measure', 'Success measure')}</>}
    {kind === 'bigrock' && <>{field('title', 'Big Rock', { required: true })}{field('result', 'Intended result', { required: true, help: 'What you will see when it’s done.' })}
      {pick('roleId', 'Role it serves', roleOpts, true, 'Create a role first')}
      {pick('goalId', 'Goal (optional)', goals.filter(g => !v.roleId || g.roleId === v.roleId).map(g => [g.id, g.outcome]), false, 'No active goals')}</>}
    <p className="meta">You can add the other details later on its own page.</p>
  </Modal>;
}

// ---------- SCR-032 / SCR-043 New and edit calendar entry ----------
export function EntryForm({ id, params }: { id?: string; params: Record<string, string> }) {
  const me = usePlanMe(); const day = useDay(me.data?.today); const entry = useEntry(id); const action = useAction(params.task);
  const week = useWeek(me.data?.weekStart); const voice = useVoicePlans();
  return <Loaded qs={[me, day, week, voice, ...(id ? [entry] : []), ...(params.task ? [action] : [])]} what="the calendar entry">{() => {
    const e = entry.data, a = action.data;
    const dep = week.data!.deposits.find(d => d.id === (e?.depositId ?? params.deposit));
    const ren = week.data!.renewal.find(r => r.id === (e?.renewalId ?? params.renewal));
    const vp = voice.data!.find(v => v.id === (e?.voicePlanId ?? params.voice));
    const linkFor = dep ? `Relationship deposit: ${dep.personName}` : ren ? `Renewal: ${ren.activity}` : vp ? `Development plan: ${vp.personName}` : null;
    const rocks = day.data!.bigRocks.map(b => [b.id, b.title] as [string, string]);
    const tasks = day.data!.tasks.filter(t => t.status !== 'Completed' && t.status !== 'Removed').map(t => [t.id, t.description] as [string, string]);
    if (a && !tasks.some(t => t[0] === a.id)) tasks.unshift([a.id, a.description]);
    const rock = params.bigrock ? day.data!.bigRocks.find(b => b.id === params.bigrock) : undefined;
    const links = { depositId: dep?.id ?? '', renewalId: ren?.id ?? '', voicePlanId: vp?.id ?? '' };
    return <EntryInner id={id} rocks={rocks} tasks={tasks} links={links} linkFor={linkFor} initial={e
      ? { title: e.title, category: e.category, date: e.date, start: e.start, end: e.end, bigRockId: e.bigRockId ?? '', actionId: e.actionId ?? '' }
      : {
        title: a?.description ?? rock?.title ?? (dep ? `Deposit: ${dep.personName} — ${dep.description}` : ren ? ren.activity : vp ? `Develop ${vp.personName}: ${vp.action}` : params.title ?? ''),
        category: a ? 'Focused work' : rock ? 'Big Rock' : dep || vp ? 'Relationship activity' : ren ? 'Renewal activity' : '',
        date: isDate(params.date) ? params.date : me.data!.today, start: isTime(params.s) ? params.s : '', end: isTime(params.e) ? params.e : '',
        bigRockId: rock?.id ?? a?.bigRockId ?? '', actionId: a?.id ?? ''
      }} />;
  }}</Loaded>;
}
type EntryValues = Record<'title' | 'category' | 'date' | 'start' | 'end' | 'bigRockId' | 'actionId', string>;
function EntryInner({ id, rocks, tasks, links, linkFor, initial }: { id?: string; rocks: [string, string][]; tasks: [string, string][]; links: Record<string, string>; linkFor: string | null; initial: EntryValues }) {
  const refresh = useRefresh(); const { toast } = useToast(); const { navigate } = useRouter();
  const form = useForm<EntryValues>({ initial,
    rules: {
      title: req('Enter a title.'), category: req('Choose a category.'), date: req('Choose the date.'), start: req('Enter the start time.'),
      end: (v, all) => (!v ? 'Enter the end time.' : all.start && v <= all.start ? 'End time must be after the start time.' : undefined)
    },
    submit: async v => {
      const r = id ? await api.put<{ overlaps: string[] }>(`/calendar/${id}`, { ...v, ...links }) : await api.post<{ overlaps: string[] }>('/calendar', { ...v, ...links });
      await refresh();
      if (r.overlaps.length) toast(`Saved. It overlaps “${r.overlaps[0]}”.`, 'warning'); else toast('Calendar entry saved.');
      navigate('#calendar');
    } });
  return <FormPage form={form} back={['#calendar', 'Calendar']} eyebrow="Calendar" title={id ? 'Edit calendar entry' : 'New calendar entry'} submitLabel={id ? 'Save changes' : 'Save entry'}
    context={<p className="meta">{linkFor ? <><strong>Linked to {linkFor}.</strong> </> : null}Entries live in My Compass only; they are never written to Google Calendar or Outlook.</p>}>
    <TextField f={form.field('title')} label="Title" required />
    <Select f={form.field('category')} label="Category" required options={opt(ENTRY_CATEGORY)} />
    <TextField f={form.field('date')} label="Date" type="date" required />
    <TextField f={form.field('start')} label="Start" type="time" required />
    <TextField f={form.field('end')} label="End" type="time" required />
    <Select f={form.field('bigRockId')} label="Big Rock" options={rocks} placeholder="None" />
    <Select f={form.field('actionId')} label="Task" options={tasks} placeholder="None" help="A task can have several work sessions." />
  </FormPage>;
}

// ================= Tier 3 forms =================

/** Person picker with "Add a person…" (D-039: picker with Add person). */
function PersonPicker({ form, idField, nameField, label, people }: {
  form: { field: (n: never) => FieldProps; values: Record<string, string> }; idField: string; nameField: string; label: string; people: [string, string][];
}) {
  const f = form.field(idField as never);
  return <>
    <Select f={f} label={label} required options={[...people, ['__new__', 'Add a person…']]} placeholder={people.length ? 'Choose…' : 'Choose “Add a person…”'} />
    {form.values[idField] === '__new__' && <TextField f={form.field(nameField as never)} label="New person’s name" required help="Notes about people stay private to you." />}
  </>;
}
const personRules = (idField: string, nameField: string, msg: string) => ({
  [idField]: req(msg),
  [nameField]: (v: string, all: Record<string, string>) => (all[idField] === '__new__' && !v.trim() ? 'Enter the person’s name.' : undefined)
});
const personBody = (v: Record<string, string>, idField: string, nameField: string) => ({ ...v, [idField]: v[idField] === '__new__' ? '' : v[idField], [nameField]: v[idField] === '__new__' ? v[nameField] : '' });

/** After saving something that may need time, offer to schedule it (F20, F24, F27 → F15). */
function useDoneWithSchedule() {
  const refresh = useRefresh(); const { toast } = useToast(); const { navigate } = useRouter();
  return async (message: string, to: string, schedule?: string) => {
    await refresh(); toast(message, 'success', schedule ? { label: 'Give it time', run: () => navigate(schedule) } : undefined); navigate(to);
  };
}

// ---------- SCR-029 Plan deposit ----------
export function DepositForm({ params }: { params: Record<string, string> }) {
  const me = usePlanMe(), people = usePeople();
  return <Loaded qs={[me, people]} what="your people">{() => <DepositInner today={me.data!.today} people={people.data!.map(p => [p.id, p.name] as [string, string])} person={params.person ?? ''} />}</Loaded>;
}
function DepositInner({ today, people, person }: { today: string; people: [string, string][]; person: string }) {
  const done = useDoneWithSchedule();
  const form = useForm({ initial: { personId: person, newPersonName: '', description: '', date: today },
    rules: { ...personRules('personId', 'newPersonName', 'Choose the relationship.'), description: req('Describe the planned deposit.'), date: req('Choose the planned date.') },
    submit: async v => {
      const { id } = await api.post('/deposits', personBody(v, 'personId', 'newPersonName'));
      await done('Deposit planned.', '#week', href('new-entry', { deposit: id, date: v.date }));
    } });
  return <FormPage form={form} back={['#week', 'Weekly Compass']} eyebrow="Emotional Bank Account" title="Plan a deposit" submitLabel="Save deposit"
    context={<p className="meta">A deliberate act that builds trust: listening, keeping a promise, showing appreciation. Private to you; the person isn’t notified.</p>}>
    <PersonPicker form={form} idField="personId" nameField="newPersonName" label="Relationship" people={people} />
    <TextArea f={form.field('description')} label="Planned deposit" required />
    <TextField f={form.field('date')} label="Planned date" type="date" required />
  </FormPage>;
}

// ---------- SCR-030 Plan renewal ----------
export function RenewalForm() {
  const me = usePlanMe();
  return <Loaded qs={[me]} what="this week">{() => <RenewalInner me={me.data!} />}</Loaded>;
}
function RenewalInner({ me }: { me: Me }) {
  const done = useDoneWithSchedule();
  const form = useForm({ initial: { dimension: '', activity: '', date: '', time: '', reflection: '' },
    rules: { dimension: req('Choose the dimension.'), activity: req('Describe the renewal activity.'), date: (v, all) => (all.time && !v ? 'Choose the day for this time.' : undefined) },
    submit: async v => {
      const { id } = await api.post('/renewal', { ...v, weekStart: me.weekStart });
      const end = v.time ? `${String(Math.min(23, Number(v.time.slice(0, 2)) + 1)).padStart(2, '0')}${v.time.slice(2)}` : undefined;
      await done('Renewal planned.', '#week', href('new-entry', { renewal: id, date: v.date || undefined, s: v.time || undefined, e: end }));
    } });
  return <FormPage form={form} back={['#week', 'Weekly Compass']} eyebrow="Sharpen the Saw" title="Plan renewal" submitLabel="Save renewal"
    context={<p className="meta">Renew your capacity across body, mind, heart and spirit. Without a date it counts for the week of {weekRange(me.weekStart)}.</p>}>
    <Select f={form.field('dimension')} label="Dimension" required options={opt(DIMENSION)} />
    <TextField f={form.field('activity')} label="Activity" required />
    <TextField f={form.field('date')} label="Day" type="date" />
    <TextField f={form.field('time')} label="Planned time" type="time" />
    <TextArea f={form.field('reflection')} label="Reflection" help="Optional: why it matters, or how it went." />
  </FormPage>;
}

// ---------- SCR-038 Prepare a conversation ----------
export function PrepForm() {
  const people = usePeople();
  return <Loaded qs={[people]} what="your people">{() => <PrepInner people={people.data!.map(p => [p.id, p.name] as [string, string])} />}</Loaded>;
}
function PrepInner({ people }: { people: [string, string][] }) {
  const done = useDone();
  const form = useForm({ initial: { subject: '', personId: '', newPersonName: '', needs: '', winWin: '' },
    rules: { subject: req('Enter what the conversation is about.'), ...personRules('personId', 'newPersonName', 'Choose the other party.'), needs: req('Write what you need to understand about their needs.') },
    submit: async v => { await api.post('/preparations', personBody(v, 'personId', 'newPersonName')); await done('Preparation saved.', '#conversations'); } });
  return <FormPage form={form} back={['#conversations', 'Conversations']} eyebrow="Habit 5 · Seek first to understand" title="Prepare a conversation" submitLabel="Save preparation">
    <TextField f={form.field('subject')} label="Subject" required />
    <PersonPicker form={form} idField="personId" nameField="newPersonName" label="Party" people={people} />
    <TextArea f={form.field('needs')} label="What I need to understand about their needs" required />
    <TextArea f={form.field('winWin')} label="What a Win-Win would mean for them" />
  </FormPage>;
}

// ---------- SCR-039 Record Synergy outcome ----------
export function SynergyForm() {
  const done = useDone();
  const form = useForm({ initial: { perspectives: '', options: '', outcome: '' },
    rules: { perspectives: req('Record the perspectives contributed.'), outcome: req('Record the agreed outcome.') },
    submit: async v => { await api.post('/synergy', v); await done('Synergy outcome saved.', '#conversations'); } });
  return <FormPage form={form} back={['#conversations', 'Conversations']} eyebrow="Habit 6 · Synergize" title="Record Synergy outcome" submitLabel="Save outcome">
    <TextArea f={form.field('perspectives')} label="Perspectives contributed" required />
    <TextArea f={form.field('options')} label="Third Alternative options" help="Options you developed together that were better than either starting position." />
    <TextArea f={form.field('outcome')} label="Agreed outcome" required />
  </FormPage>;
}

// ---------- SCR-040 New delegation ----------
export function DelegationForm({ params }: { params: Record<string, string> }) {
  const me = usePlanMe(), people = usePeople(), day = useDay(me.data?.today);
  return <Loaded qs={[me, people, day]} what="your people and tasks">{() => <DelegationInner owner={params.owner ?? ''} task={params.task ?? ''} adjustment={params.adjustment ?? ''}
    people={people.data!.map(p => [p.id, p.name] as [string, string])}
    tasks={day.data!.tasks.filter(t => t.status !== 'Completed' && t.status !== 'Removed').map(t => [t.id, t.description] as [string, string])} />}</Loaded>;
}
function DelegationInner({ owner, task, adjustment, people, tasks }: { owner: string; task: string; adjustment: string; people: [string, string][]; tasks: [string, string][] }) {
  const done = useDone();
  const form = useForm({ initial: { ownerId: owner, newOwnerName: '', result: '', purpose: '', guidelines: '', actionId: task },
    rules: { ...personRules('ownerId', 'newOwnerName', 'Choose who owns the result.'), result: req('Describe the desired result.') },
    submit: async v => { await api.post('/delegations', { ...personBody(v, 'ownerId', 'newOwnerName'), planAdjustmentItemId: adjustment || undefined }); await done('Delegation saved.', adjustment ? '#week' : '#delegations'); } });
  return <FormPage form={form} back={['#delegations', 'Delegations']} eyebrow="The 8th Habit · Stewardship" title="New delegation" submitLabel="Save delegation"
    context={<p className="meta">Delegation tracked privately. Delegates aren’t notified from My Compass.</p>}>
    <PersonPicker form={form} idField="ownerId" nameField="newOwnerName" label="Owner" people={people} />
    <TextArea f={form.field('result')} label="Desired result" required />
    <TextArea f={form.field('purpose')} label="Purpose" help="Why the result matters." />
    <TextArea f={form.field('guidelines')} label="Guidelines" />
    <Select f={form.field('actionId')} label="Related task" options={tasks} placeholder="None" help="The task will show the owner as delegated." />
  </FormPage>;
}

// ---------- SCR-041 New development plan ----------
export function VoicePlanForm({ params }: { params: Record<string, string> }) {
  const people = usePeople();
  return <Loaded qs={[people]} what="your people">{() => <VoicePlanInner person={params.person ?? ''} people={people.data!.map(p => [p.id, p.name] as [string, string])} />}</Loaded>;
}
function VoicePlanInner({ person, people }: { person: string; people: [string, string][] }) {
  const done = useDoneWithSchedule();
  const form = useForm({ initial: { personId: person, newPersonName: '', strengths: '', action: '', purpose: '' },
    rules: { ...personRules('personId', 'newPersonName', 'Choose the person.'), action: req('Describe the development action.') },
    submit: async v => { const { id } = await api.post('/voice-plans', personBody(v, 'personId', 'newPersonName')); await done('Development plan saved.', '#developing', href('new-entry', { voice: id })); } });
  return <FormPage form={form} back={['#developing', 'Developing Others']} eyebrow="The 8th Habit" title="New development plan" submitLabel="Save plan">
    <PersonPicker form={form} idField="personId" nameField="newPersonName" label="Person" people={people} />
    <TextArea f={form.field('strengths')} label="Strengths" help="What you see in them." />
    <TextArea f={form.field('action')} label="Development action" required help="One action that builds their confidence, ownership or contribution." />
    <TextField f={form.field('purpose')} label="Shared purpose" />
  </FormPage>;
}

// ---------- SCR-042 Record a concern ----------
export function ConcernForm() {
  const done = useDone();
  const form = useForm({ initial: { concern: '', inInfluence: '', action: '' },
    rules: { concern: req('Enter the concern.'), inInfluence: req('Choose whether any action is within your influence.'), action: (v, all) => (all.inInfluence === 'yes' && !v.trim() ? 'Enter the next step you can take.' : undefined) },
    submit: async v => {
      await api.post('/concerns', v);
      await done(v.inInfluence === 'yes' ? 'Concern saved with a next step.' : 'Concern closed as outside your influence.', '#influence');
    } });
  return <FormPage form={form} back={['#influence', 'Circle of Influence']} eyebrow="Habit 1 · Be proactive" title="Record a concern" submitLabel="Save concern">
    <TextArea f={form.field('concern')} label="Concern" required />
    <Radios f={form.field('inInfluence')} label="Is any action within your influence?" required options={[['yes', 'Yes'], ['no', 'No']]} />
    {form.values.inInfluence === 'yes' && <TextArea f={form.field('action')} label="Proactive next step" required />}
    {form.values.inInfluence === 'no' && <p className="meta">It will be recorded as outside your influence and closed with no action.</p>}
  </FormPage>;
}

// ---------- SCR-026 Revise adjustment (F19 Change) ----------
interface AdjustmentView { id: string; what: string; why: string | null; tradeOff: string; entryTitle: string; current: { date: string; start: string; end: string }; suggested: { date: string; start: string; end: string }; decided: boolean }
export function ReviseAdjustmentForm({ id }: { id: string }) {
  const q = useQuery<AdjustmentView>({ queryKey: ['adjustment', id], queryFn: () => api.get(`/suggestions/adjustment/${id}`), enabled: !!id });
  return <Loaded qs={[q]} what="the suggestion">{() => q.data!.decided
    ? <><PageHeader back={['#today', 'Today']} title="Suggestion already decided" /><p className="meta">This suggestion was already accepted, changed, dismissed or resolved by your own change.</p></>
    : <ReviseInner a={q.data!} />}</Loaded>;
}
function ReviseInner({ a }: { a: AdjustmentView }) {
  const refresh = useRefresh(); const { toast } = useToast(); const { navigate } = useRouter();
  const form = useForm({ initial: { date: a.suggested.date, start: a.suggested.start, end: a.suggested.end, reason: '' },
    rules: { date: req('Choose the date.'), start: req('Enter the new start time.'), end: (v, all) => (!v ? 'Enter the new end time.' : all.start && v <= all.start ? 'End time must be after the start time.' : undefined) },
    submit: async v => { const r = await api.post<{ start: string; end: string }>(`/suggestions/adjustment/${a.id}/revise`, v); await refresh(); toast(`Moved to ${r.start}–${r.end}.`); navigate('#today'); } });
  return <FormPage form={form} back={['#today', 'Today']} eyebrow="Mentor suggestion" title="Revise adjustment" submitLabel="Apply revised adjustment"
    context={<div className="sug"><span className="ai-tag"><Ic name="sparkle" size="sm" /> Mentor suggestion · advisory</span><p className="sug-what">{a.what}</p>
      {a.why && <p className="muted">{a.why}</p>}<p className="meta"><strong>Trade-off:</strong> {a.tradeOff}</p>
      <p className="meta">“{a.entryTitle}” is now {shortDate(a.current.date)} {a.current.start}–{a.current.end}. External events are never changed.</p></div>}>
    <TextField f={form.field('date')} label="Date" type="date" required />
    <TextField f={form.field('start')} label="New start" type="time" required />
    <TextField f={form.field('end')} label="New end" type="time" required />
    <TextArea f={form.field('reason')} label="Why you changed it" />
  </FormPage>;
}
