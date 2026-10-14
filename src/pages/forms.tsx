// Create and edit screens (UI Spec §6). Each is page-hosted on its own route and follows the shared form contract (CC-02).
import { useState } from 'react';
import type { ReactNode } from 'react';
import { FormPage, Radios, Select, TextArea, TextField, useForm } from '../ui/form.tsx';
import { ErrorState, Skeleton } from '../ui/components.tsx';
import { useToast } from '../ui/feedback.tsx';
import { api } from '../lib/api.ts';
import { useAction, useDay, useEntry, useGoal, useMe, useMission, usePeople, useRefresh, useRoles, useValues, useVoice, useWeek, useGoals } from '../lib/queries.ts';
import type { Me } from '../lib/queries.ts';
import { useRouter } from '../lib/router.tsx';
import { askMentor } from '../mentor/Companion.tsx';
import { ENTRY_CATEGORY, MONTHLY_ITEM_TYPE, QUADRANT } from '../../shared/domain.ts';
import { isDate, isTime, monthLabel, weekRange } from '../../shared/dates.ts';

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
  const me = useMe(), roles = useRoles();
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
  const me = useMe(); const week = useWeek(me.data?.weekStart);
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
  const me = useMe(), roles = useRoles(), goals = useGoals();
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
  const me = useMe(); const day = useDay(me.data?.today);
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
export function TaskForm({ id, list }: { id?: string; list?: string }) {
  const me = useMe(); const day = useDay(me.data?.today); const action = useAction(id);
  return <Loaded qs={id ? [me, day, action] : [me, day]} what="the task">{() => {
    const a = action.data;
    const planFor = a ? (a.dailyPlanDate ? 'day' : 'month') : list === 'month' || !day.data!.plan.id ? 'month' : 'day';
    const nextSeq = (p: string) => String(Math.max(0, ...day.data!.tasks.filter(t => t.priority === p).map(t => t.sequence ?? 0)) + 1);
    return <TaskInner me={me.data!} id={id} hasDayPlan={!!day.data!.plan.id} nextSeq={nextSeq}
      rocks={day.data!.bigRocks.map(b => [b.id, b.title] as [string, string])}
      initial={{ description: a?.description ?? '', planFor: a?.captured ? 'day' : planFor, priority: a?.priority ?? '', sequence: a?.sequence ? String(a.sequence) : '', bigRockId: a?.bigRockId ?? '', quadrant: a?.quadrant ?? '', planningResponse: a?.planningResponse ?? '' }} />;
  }}</Loaded>;
}
type TaskValues = Record<'description' | 'planFor' | 'priority' | 'sequence' | 'bigRockId' | 'quadrant' | 'planningResponse', string>;
function TaskInner({ me, id, hasDayPlan, nextSeq, rocks, initial }: { me: Me; id?: string; hasDayPlan: boolean; nextSeq: (p: string) => string; rocks: [string, string][]; initial: TaskValues }) {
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
      const body = { ...v, date: me.today, month: me.month, sequence: v.sequence || (v.priority ? nextSeq(v.priority) : '') };
      if (id) await api.put(`/actions/${id}`, body); else await api.post('/actions', body);
      await done(id ? 'Task updated.' : 'Task saved.', v.planFor === 'day' ? '#today' : '#month');
    } });
  return <FormPage form={form} back={back} eyebrow={id ? 'Organise task' : 'Today'} title={id ? 'Organise task' : 'New task'} submitLabel="Save task">
    <TextField f={form.field('description')} label="What needs doing" required />
    <Radios f={form.field('planFor')} label="Plan for" required options={[['day', 'Today'], ['month', `${monthLabel(me.month).split(' ')[0]} master task list`]]} />
    <Select f={form.field('priority')} label="Priority" required={form.values.planFor === 'day'} options={[['A', 'A — vital'], ['B', 'B — important'], ['C', 'C — optional']]} placeholder="Choose…" />
    <TextField f={form.field('sequence')} label="Sequence" type="number" help={form.values.priority ? `Leave empty for ${form.values.priority}${nextSeq(form.values.priority)}.` : 'Order within its priority (1, 2, 3…).'} />
    <Select f={form.field('bigRockId')} label="Big Rock it advances" options={rocks} placeholder={rocks.length ? 'None' : 'No Big Rocks this week'} />
    <details><summary>More options</summary><div className="form" style={{ marginTop: 12 }}>
      <Select f={form.field('quadrant')} label="Time Matrix quadrant" options={QUADRANT.map(q => [q, `Quadrant ${q}`] as [string, string])} placeholder="Not placed" />
      <TextField f={form.field('planningResponse')} label="Planning response" help="E.g. do, schedule and protect, redirect, reduce." />
    </div></details>
  </FormPage>;
}

// ---------- SCR-025 New note ----------
export function NoteForm() {
  const me = useMe(); const day = useDay(me.data?.today);
  return <Loaded qs={[me, day]} what="today’s plan">{() => {
    const links = [...day.data!.tasks.map(t => [`action:${t.id}`, `Task: ${t.description}`] as [string, string]), ...day.data!.bigRocks.map(b => [`bigrock:${b.id}`, `Big Rock: ${b.title}`] as [string, string])];
    return <NoteInner date={me.data!.today} links={links} />;
  }}</Loaded>;
}
function NoteInner({ date, links }: { date: string; links: [string, string][] }) {
  const done = useDone();
  const form = useForm({ initial: { text: '', reason: '', owner: '', followUp: '', link: '' },
    rules: { text: req('Enter the note.'), link: req('Choose the task or Big Rock this note belongs to.') },
    submit: async v => { await api.post('/notes', { ...v, date }); await done('Note saved.', '#today'); } });
  return <FormPage form={form} back={['#today', 'Today']} eyebrow="Today" title="New note" submitLabel="Save note">
    <TextArea f={form.field('text')} label="Note or decision" required />
    <TextField f={form.field('reason')} label="Reason" />
    <TextField f={form.field('owner')} label="Owner" help="Who owns the follow-up. Kept private to you." />
    <TextField f={form.field('followUp')} label="Follow-up date" type="date" />
    <Select f={form.field('link')} label="Linked to" required options={links} placeholder={links.length ? 'Choose…' : 'Add a task or Big Rock first'} />
  </FormPage>;
}

// ---------- SCR-032 / SCR-043 New and edit calendar entry ----------
export function EntryForm({ id, params }: { id?: string; params: Record<string, string> }) {
  const me = useMe(); const day = useDay(me.data?.today); const entry = useEntry(id); const action = useAction(params.task);
  return <Loaded qs={[me, day, ...(id ? [entry] : []), ...(params.task ? [action] : [])]} what="the calendar entry">{() => {
    const e = entry.data, a = action.data;
    const rocks = day.data!.bigRocks.map(b => [b.id, b.title] as [string, string]);
    const tasks = day.data!.tasks.filter(t => t.status !== 'Completed' && t.status !== 'Removed').map(t => [t.id, t.description] as [string, string]);
    if (a && !tasks.some(t => t[0] === a.id)) tasks.unshift([a.id, a.description]);
    const rock = params.bigrock ? day.data!.bigRocks.find(b => b.id === params.bigrock) : undefined;
    return <EntryInner id={id} rocks={rocks} tasks={tasks} initial={e
      ? { title: e.title, category: e.category, date: e.date, start: e.start, end: e.end, bigRockId: e.bigRockId ?? '', actionId: e.actionId ?? '' }
      : {
        title: a?.description ?? rock?.title ?? params.title ?? '', category: a ? 'Focused work' : rock ? 'Big Rock' : '',
        date: isDate(params.date) ? params.date : me.data!.today, start: isTime(params.s) ? params.s : '', end: isTime(params.e) ? params.e : '',
        bigRockId: rock?.id ?? a?.bigRockId ?? '', actionId: a?.id ?? ''
      }} />;
  }}</Loaded>;
}
type EntryValues = Record<'title' | 'category' | 'date' | 'start' | 'end' | 'bigRockId' | 'actionId', string>;
function EntryInner({ id, rocks, tasks, initial }: { id?: string; rocks: [string, string][]; tasks: [string, string][]; initial: EntryValues }) {
  const refresh = useRefresh(); const { toast } = useToast(); const { navigate } = useRouter();
  const form = useForm<EntryValues>({ initial,
    rules: {
      title: req('Enter a title.'), category: req('Choose a category.'), date: req('Choose the date.'), start: req('Enter the start time.'),
      end: (v, all) => (!v ? 'Enter the end time.' : all.start && v <= all.start ? 'End time must be after the start time.' : undefined)
    },
    submit: async v => {
      const r = id ? await api.put<{ overlaps: string[] }>(`/calendar/${id}`, v) : await api.post<{ overlaps: string[] }>('/calendar', v);
      await refresh();
      if (r.overlaps.length) toast(`Saved. It overlaps “${r.overlaps[0]}”.`, 'warning'); else toast('Calendar entry saved.');
      navigate('#calendar');
    } });
  return <FormPage form={form} back={['#calendar', 'Calendar']} eyebrow="Calendar" title={id ? 'Edit calendar entry' : 'New calendar entry'} submitLabel={id ? 'Save changes' : 'Save entry'}
    context={<p className="meta">Entries live in My Compass only; they are never written to Google Calendar or Outlook.</p>}>
    <TextField f={form.field('title')} label="Title" required />
    <Select f={form.field('category')} label="Category" required options={opt(ENTRY_CATEGORY)} />
    <TextField f={form.field('date')} label="Date" type="date" required />
    <TextField f={form.field('start')} label="Start" type="time" required />
    <TextField f={form.field('end')} label="End" type="time" required />
    <Select f={form.field('bigRockId')} label="Big Rock" options={rocks} placeholder="None" />
    <Select f={form.field('actionId')} label="Task" options={tasks} placeholder="None" help="A task can have several work sessions." />
  </FormPage>;
}
