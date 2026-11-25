// SCR-001 Today — two-page spread in the daily-loop order (D-042): main outcome, next action, schedule, then the task list.
import { Fragment, useState } from 'react';
import { Ic } from '../ui/icons.tsx';
import type { IconName } from '../ui/icons.tsx';
import { EmptyState, ErrorState, Pill, Skeleton } from '../ui/components.tsx';
import { Modal, useToast } from '../ui/feedback.tsx';
import { api } from '../lib/api.ts';
import { useCalendar, useDay, useExternal, useRefresh, useRetrieveOnOpen } from '../lib/queries.ts';
import { usePlanMe } from '../lib/viewdate.tsx';
import { CatDot, Freshness, srcClass, srcShort } from './external.tsx';
import { DailyTracker } from './tracker.tsx';
import { DailyQuote } from './quote.tsx';
import { CustomiseToday, JumpRow, QuickTask, useTodayLayout } from './todayLayout.tsx';
import type { Jump } from './todayLayout.tsx';
import { Nudges } from './find.tsx';
import { useDragDrop } from '../ui/dnd.tsx';
import { MiniCalendars } from '../ui/minical.tsx';
import { href } from '../lib/router.tsx';
import { askMentor } from '../mentor/Companion.tsx';
import { SuggestionCardView, usePending } from '../mentor/suggestions.tsx';
import { StatusDialog, useSetStatus } from './taskDialogs.tsx';
import type { StatusDialogKind } from './taskDialogs.tsx';
import type { Action, CalendarEntry, ExternalEvent } from '../../shared/domain.ts';
import { DAYS, FULLDAY, MON, dayOfYear, daysBetween, daysInYear, isoWeek, monthLabel, shortDate, toMin } from '../../shared/dates.ts';

const SYM: Record<string, [IconName, string]> = {
  Completed: ['check', 'Completed'], 'In progress': ['clock', 'In progress'], Rescheduled: ['chev', 'Rescheduled'],
  Delegated: ['share', 'Delegated'], Removed: ['x', 'Removed'], 'Not started': ['circle', 'Not started']
};
/** What a task is linked to, e.g. "Big Rock: Pilot review · Value: Integrity" (27 Oct 2026). */
const linkText = (t: Action) => (t.links?.length ? t.links.map(l => `${l.kindLabel}: ${l.label}`).join(' · ') : t.bigRockTitle ? `Big Rock: ${t.bigRockTitle}` : '');
const isOpen = (t: Action) => t.status === 'Not started' || t.status === 'In progress';
const QUADS: [string, string, string][] = [['I', 'Urgent & important', 'Do'], ['II', 'Not urgent & important', 'Schedule and protect'], ['III', 'Urgent & not important', 'Question, redirect or delegate'], ['IV', 'Neither', 'Reduce or remove']];

export function TodayPage() {
  const me = usePlanMe();
  const date = me.data?.today;
  const day = useDay(date);
  const cal = useCalendar(date, date);
  const ext = useExternal(date, date);
  useRetrieveOnOpen();
  const setStatus = useSetStatus();
  const refresh = useRefresh();
  const { toast } = useToast();
  const [dialog, setDialog] = useState<{ task: Action; kind: StatusDialogKind; carry?: boolean } | null>(null);
  const [menu, setMenu] = useState<Action | null>(null);
  const [carryMenu, setCarryMenu] = useState<Action | null>(null);
  const [place, setPlace] = useState<Action | null>(null);
  // Drag a task between quadrants, or onto "Not placed yet" to take it out (owner request, 23 Oct 2026).
  const dnd = useDragDrop<Action>((t, target) => moveTo(t, target === 'none' ? null : target));
  // notes: null follows the day (open unless it's a past day with nothing recorded) until you fold or unfold it yourself.
  const [fold, setFold] = useState<{ notes: boolean | null; matrix: boolean }>({ notes: null, matrix: false });
  const pending = usePending();
  const lay = useTodayLayout();
  const [customising, setCustomising] = useState(false);
  const overlapCards = (pending.data?.cards ?? []).filter(c => c.kind === 'adjustment' && c.date === date);
  const placements = (pending.data?.cards ?? []).filter(c => c.kind === 'quadrant' && c.where[1] === 'today');

  if (me.isLoading || day.isLoading) return <Skeleton />;
  if (me.isError || day.isError || !day.data || !date) return <ErrorState what="today’s plan" retry={() => { me.refetch(); day.refetch(); }} />;
  const d = day.data;
  const x = new Date(date + 'T00:00:00');
  const tasks = d.tasks;
  const next = tasks.find(isOpen);
  const linked = d.bigRocks.find(b => b.id === d.plan.bigRockId);
  const left = daysInYear(date) - dayOfYear(date);
  const realToday = me.data!.realToday;
  const past = date < realToday;             // read-only (US-040): what was recorded, kept for reviews
  const isToday = date === realToday;
  const dayWord = isToday ? 'Today’s' : 'The day’s';

  async function toggle(t: Action) {
    try {
      if (t.status === 'Completed' || t.status === 'Removed') await setStatus(t, { status: 'Not started' }, { undo: false });
      else await setStatus(t, { status: 'Completed' }); // one tap completes, Undo offered (D-042)
    } catch { toast('Couldn’t update the task.', 'error'); }
  }
  async function tick(kind: 'deposit' | 'renewal', id: string, on: boolean) {
    try {
      await api.post(kind === 'deposit' ? `/deposits/${id}/kept` : `/renewal/${id}/done`, kind === 'deposit' ? { kept: on } : { done: on });
      await refresh();
      toast(on ? (kind === 'deposit' ? 'Deposit marked as made.' : 'Renewal marked as done.') : 'Marked as not done.');
    } catch { toast('Couldn’t save that.', 'error'); }
  }
  async function moveTo(t: Action, quadrant: string | null) {
    setPlace(null);
    if ((t.quadrant ?? null) === quadrant) return;
    try { await api.put(`/actions/${t.id}/quadrant`, { quadrant }); await refresh(); toast(quadrant ? `Placed in quadrant ${quadrant}.` : 'Taken out of the Time Matrix.'); }
    catch (e) { toast(e instanceof Error ? e.message : 'Couldn’t move the task.', 'error'); }
  }
  async function pull(t: Action) {
    try { await api.post(`/days/${date}/pull/${t.id}`); await refresh(); toast(`Added to ${isToday ? 'today’s' : 'the day’s'} list.`); }
    catch (e) { toast(e instanceof Error ? e.message : 'Couldn’t add the task.', 'error'); }
  }
  async function pullAll() {
    try { const r = await api.post<{ added: number }>(`/days/${date}/pull-all`); await refresh(); toast(`${r.added} task${r.added === 1 ? '' : 's'} added to ${isToday ? 'today’s' : 'the day’s'} list.`); }
    catch (e) { toast(e instanceof Error ? e.message : 'Couldn’t add the tasks.', 'error'); }
  }
  /** A decision on a carried task: it joins the day's list with that status (owner request, 27 Oct 2026). */
  async function carryAs(t: Action, status: 'In progress' | 'Completed') {
    setCarryMenu(null);
    try { await setStatus(t, { status }, { carryTo: date!, undo: status === 'Completed' }); } catch (e) { toast(e instanceof Error ? e.message : 'Couldn’t update the task.', 'error'); }
  }
  // Carry-forward (owner request, 26 Oct 2026): where a carried task came from, and whether it keeps coming back.
  const carryInfo = (t: Action) => {
    if (t.status === 'Rescheduled') return { meta: `Rescheduled to this day · ${t.rescheduleCount} time${t.rescheduleCount === 1 ? '' : 's'}`, flag: t.rescheduleCount >= 3 };
    const from = t.firstPlannedDate ?? t.dailyPlanDate ?? date!;
    const open = Math.max(1, daysBetween(from, date!));
    const moved = Math.max(t.rescheduleCount, t.carryCount);
    return { meta: [`From ${shortDate(from)}`, `${open} day${open === 1 ? '' : 's'} open`, t.carryCount ? `carried ${t.carryCount} time${t.carryCount === 1 ? '' : 's'}` : '',
      t.status === 'In progress' ? 'In progress' : '', linkText(t)].filter(Boolean).join(' · '), flag: open >= 3 || moved >= 3 };
  };

  const symLabel = (t: Action) => t.status === 'Completed' || t.status === 'Removed' ? `Status: ${t.status}. Reopen ${t.description}.` : `Status: ${t.status}. Mark ${t.description} as completed.`;
  const taskMeta = (t: Action) => [
    t.status === 'Rescheduled' && t.rescheduledDate ? `Rescheduled to ${shortDate(t.rescheduledDate)} · ${t.rescheduleCount} time${t.rescheduleCount === 1 ? '' : 's'}` : '',
    t.status === 'Delegated' ? `Delegated to ${t.delegatedOwnerName}` : t.status === 'In progress' ? 'In progress' : '',
    t.sessions.length ? `Scheduled ${t.sessions.map(s => `${DAYS[new Date(s.date + 'T00:00:00').getDay()]} ${s.start}–${s.end}`).join(', ')}` : '',
    linkText(t)
  ].filter(Boolean).join(' · ');

  // Optional blocks for Customise Today (25 Nov 2026): shown, hidden and ordered per device.
  const leftBlocks = {
    quote: <DailyQuote date={date} />,
    minical: <MiniCalendars date={date} today={realToday} />
  };
  const rightBlocks = {
    habits: <>
        <div className="boxes" id="today-habits">
          <div className="box"><h4><Ic name="heart" size="sm" /> Relationship intention</h4>
            {d.deposits.length ? d.deposits.map(dp => <div key={dp.id} style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
              <span><strong>{dp.personName}</strong> — {dp.description}</span>
              <label className="check"><input type="checkbox" disabled={past} checked={dp.kept} onChange={e => tick('deposit', dp.id, e.target.checked)} /> Deposit made</label></div>)
              : <span className="meta">No deposit planned today. <a href="#new-deposit">Plan one</a></span>}</div>
          <div className="box"><h4><Ic name="sprout" size="sm" /> Sharpen the Saw today</h4>
            {d.renewal.length ? d.renewal.map(r => <label key={r.id} className="check">
              <input type="checkbox" disabled={past} checked={r.done} onChange={e => tick('renewal', r.id, e.target.checked)} />
              <span>{r.activity} <span className="meta">· {r.dimension}{r.time ? ` · ${r.time}` : ''}</span></span></label>)
              : <span className="meta">Nothing planned today. <a href="#new-renewal">Plan renewal</a></span>}</div>
        </div>
    </>,
    tracker: <>
        <div className="boxes" id="today-tracker">
          <DailyTracker date={date} readOnly={past} />
          <div className="box"><h4><Ic name="edit" size="sm" /> Handwritten page</h4>
            <span className="meta">Write or sketch with a pen, finger or mouse, like a paper planner page.</span>
            <a className="btn btn-outline sm" href="#ink" style={{ alignSelf: 'flex-start' }}>{past ? 'View page' : 'Open page'}</a></div>
        </div>
    </>,
    notes: <>
        <details className="fold" id="today-notes" open={fold.notes ?? (!past || d.notes.length > 0)} onToggle={e => { const open = (e.target as HTMLDetailsElement).open; setFold(f => (f.notes ?? (!past || d.notes.length > 0)) === open ? f : { ...f, notes: open }); }}>
          <summary>Daily notes &amp; decisions ({d.notes.length})</summary>
          {!past && <NoteCapture date={date} />}
          {d.notes.length ? <ul className="ruled-list journal">{d.notes.map(n => <li key={n.id} className="note-row">
            {/* Journal stamp (owner request, 27 Oct 2026): recorded automatically when the entry is saved */}
            <time className="note-time" dateTime={`${n.recordedDate}T${n.recordedTime}`} title={`Recorded ${shortDate(n.recordedDate)} at ${n.recordedTime}`}>
              {n.recordedTime}{n.recordedDate !== date && <small>{shortDate(n.recordedDate)}</small>}</time>
            <span className="note-txt">{n.text}{n.reason ? <span className="muted"> — {n.reason}</span> : null}{' '}
              <span className="meta">{n.owner ? `· ${n.owner} ` : ''}{n.followUp ? `· follow up ${shortDate(n.followUp)} ` : ''}{n.linkLabel ? `· ${n.linkLabel}` : ''}{n.editedTime ? ` · edited ${n.editedDate !== n.recordedDate ? `${shortDate(n.editedDate)} ` : ''}${n.editedTime}` : ''}</span></span>
            {!past && <a className="btn btn-ghost sm" href={href('new-note', { id: n.id })} aria-label={`Edit note: ${n.text}`}><Ic name="edit" size="sm" /> {n.links.length || n.reason || n.owner || n.followUp ? 'Edit' : 'Add details'}</a>}</li>)}<li aria-hidden="true" /></ul>
            : <p className="meta">{past ? 'Nothing was recorded on this day.' : 'No notes yet. Type a note or decision above and press Enter; each entry is stamped with the time it’s saved.'}</p>}
        </details>
    </>,
    matrix: <>
        <details className="fold" id="today-matrix" open={fold.matrix} onToggle={e => setFold(f => ({ ...f, matrix: (e.target as HTMLDetailsElement).open }))}>
          <summary>Time Matrix{placements.length ? ` · ${placements.length} placement suggestion${placements.length > 1 ? 's' : ''}` : ''}</summary>
          <div className="actions" style={{ margin: '4px 0' }}><button className="btn btn-ghost sm" onClick={() => askMentor(tasks.find(isOpen)?.description ?? 'Today')}><Ic name="sparkle" size="sm" /> Ask the mentor</button></div>
          <p className="meta">Quadrants are optional guidance alongside your A–B–C priorities.{!past && tasks.length > 0 ? ' Drag a task to another quadrant, or select it for more choices.' : ''}</p>
          <div className={`matrix ${dnd.dragging ? 'dnd-active' : ''}`}>{QUADS.map(([q, label, resp]) => <div key={q} className={`quad ${q === 'II' ? 'q2' : ''}`} {...(past ? {} : dnd.target(q))}>
            <h5><span>Quadrant {q}</span><span className="muted">{resp}</span></h5><span className="meta">{label}</span>
            {tasks.filter(t => t.quadrant === q).map(t => past ? <span key={t.id} className="t">{t.description}</span>
              : <button key={t.id} className={`quad-item ${t.status === 'Completed' || t.status === 'Removed' ? 'struck' : ''}`} {...dnd.item(t, t.description, () => setPlace(t))} aria-haspopup="dialog"
                aria-label={`${t.description}, quadrant ${q}. Move or edit`}>{t.description}</button>)}
            {!tasks.some(t => t.quadrant === q) && <span className="meta">—</span>}
            {!past && d.plan.id && <a className="quad-add" href={href('new-task', { quadrant: q })} aria-label={`Add a task to quadrant ${q}`}><Ic name="plus" size="sm" /> Add</a>}</div>)}</div>
          {!past && (dnd.dragging || tasks.some(t => !t.quadrant && isOpen(t))) && <div className={`unplaced ${dnd.dragging ? 'dnd-active' : ''}`} {...dnd.target('none')}><span className="meta">Not placed yet:</span>
            {tasks.filter(t => !t.quadrant && isOpen(t)).map(t => <button key={t.id} className="chip" {...dnd.item(t, t.description, () => setPlace(t))} aria-haspopup="dialog" aria-label={`Place ${t.description} in a quadrant`}>{t.description}</button>)}
            {dnd.dragging && <span className="meta">Drop here to take a task out of the matrix</span>}</div>}
          {dnd.ghost}
          {!past && !d.plan.id && <p className="meta">Set the day’s main outcome first, then add tasks to the matrix.</p>}
          {placements.length > 0 && <p className="meta">{placements.length} placement suggestion{placements.length > 1 ? 's are' : ' is'} waiting for your decision.</p>}
          {placements.map(c => <SuggestionCardView key={c.id} card={c} showWhere={false} />)}
        </details>
    </>
  };
  const notesOpen = fold.notes ?? (!past || d.notes.length > 0);
  const jumps: Jump[] = [
    { id: 'today-outcome', label: 'Outcome' },
    ...(lay.show('schedule') ? [{ id: 'today-schedule', label: 'Schedule' }] : []),
    { id: 'today-tasks', label: 'Tasks' },
    ...lay.layout.right.filter(lay.show).map(k => ({
      habits: { id: 'today-habits', label: 'Relationships & renewal' }, tracker: { id: 'today-tracker', label: 'Tracker' },
      notes: { id: 'today-notes', label: 'Notes', open: () => { if (!notesOpen) setFold(f => ({ ...f, notes: true })); } },
      matrix: { id: 'today-matrix', label: 'Time Matrix', open: () => setFold(f => ({ ...f, matrix: true })) }
    }[k]))
  ];

  return <>
    {isToday && <Nudges date={date} />}
    <JumpRow items={jumps} onCustomise={() => setCustomising(true)} />
    {customising && <CustomiseToday layout={lay.layout} onSave={lay.save} onReset={lay.reset} onClose={() => setCustomising(false)} />}
    <div className="spread">
    <section className="leaf" aria-label="Left page: outcome, next action and schedule">
      <div className="datebox"><span className="dnum" aria-hidden="true">{x.getDate()}<small>{MON[x.getMonth()]}</small></span>
        <div style={{ flex: '1 1 200px', minWidth: 0 }}><h1>{FULLDAY[x.getDay()]}<span className="sr">, {x.getDate()} {monthLabel(date)}</span></h1>
          <p className="muted">{monthLabel(date)} · Week {isoWeek(date)} · Day {dayOfYear(date)} · {left} days left</p></div>
        <div className="actions">{d.reviewed && <Pill kind="success">Reviewed</Pill>}
          {(!past || d.plan.id) && <a className="btn btn-outline sm" href="#review-day">Daily review</a>}
          {!past && <a className="btn btn-primary sm" href={d.plan.id ? '#new-task' : '#edit-outcome'}><Ic name="plus" size="sm" /> Add task</a>}</div>
      </div>
      {lay.layout.left.filter(lay.show).map(k => <Fragment key={k}>{leftBlocks[k]}</Fragment>)}
      {past && <div className="past-banner"><Ic name="clock" size="sm" /> You’re looking at a past day. It’s read-only; what you recorded is kept for your reviews.{!d.reviewed && d.plan.id ? ' You can still save its daily review.' : ''}</div>}
      {!past && !isToday && <div className="past-banner"><Ic name="calendar" size="sm" /> Planning ahead for {FULLDAY[x.getDay()]} {x.getDate()} {MON[x.getMonth()]}.</div>}

      <div className="leaf-h" id="today-outcome"><span>{dayWord} main outcome</span>{d.plan.id && !past && <span className="actions"><a className="btn btn-ghost sm" href="#edit-outcome"><Ic name="edit" size="sm" /> Edit</a></span>}</div>
      {d.plan.outcome ? <>
        <p className="outcome">{d.plan.outcome}</p>
        <p className="meta">{linked ? `Big Rock: ${linked.title} · ${linked.roleName}` : 'Not linked to a Big Rock'}</p>
      </> : past ? <EmptyState icon="target" emptyTitle="Nothing was recorded for this day" emptyLine="Past days without a plan stay empty." />
        : <EmptyState icon="target" emptyTitle={`No outcome set for ${isToday ? 'today' : 'this day'}`} emptyLine="What one result would make the day a success?" add={['Set outcome', '#edit-outcome']} />}
      {d.yesterdayLesson && <p className="lesson"><strong>Yesterday’s lesson:</strong> {d.yesterdayLesson}</p>}

      {past ? null : next ? <div className="next-act" role="group" aria-labelledby="next-h">
        <span className="grow"><span className="eyebrow" id="next-h">Next action</span><strong>{next.priority}{next.sequence} · {next.description}</strong>
          {linkText(next) && <span className="meta">{linkText(next)}</span>}</span>
        <span className="actions">
          <button className="btn btn-primary sm" onClick={() => toggle(next)} aria-label={`Mark ${next.description} as completed`}><Ic name="check" size="sm" /> Done</button>
          {!next.sessions.length && <a className="btn btn-outline sm" href={href('new-entry', { task: next.id, date })}><Ic name="calendar" size="sm" /> Schedule</a>}
        </span></div>
        : d.plan.id && <div className="next-act"><span className="grow"><span className="eyebrow">Next action</span><strong>Nothing open on today’s list</strong></span>
          <a className="btn btn-outline sm" href="#new-task"><Ic name="plus" size="sm" /> Add task</a></div>}

      {lay.show('schedule') && <>
      <div className="leaf-h" id="today-schedule"><span>Appointment schedule</span><span className="actions">
        <a className="btn btn-ghost sm" href="#calendar">Week view</a>
        {!past && <a className="btn btn-ghost sm" href={href('new-entry', { date, s: '16:00', e: '17:00' })}><Ic name="plus" size="sm" /> Add</a>}</span></div>
      <Freshness />
      {overlapCards.map(c => <div key={c.id} className="sticky" role="region" aria-label="Overlap needs a decision">
        <strong><Ic name="alert" size="sm" /> Overlap: {c.why ?? 'two commitments overlap'}</strong>
        <SuggestionCardView card={{ ...c, why: null }} showWhere={false} /></div>)}
      {cal.isLoading ? <Skeleton /> : cal.isError ? <ErrorState what="your schedule" retry={() => cal.refetch()} />
        : <Schedule entries={cal.data ?? []} external={ext.data ?? []} />}
      </>}
    </section>

    <section className="leaf" aria-label="Right page: tasks and notes">
      {d.carried.length > 0 && !past && <>
        <div className="leaf-h"><span>Carried forward to {isToday ? 'today' : 'this day'} ({d.carried.length})</span>
          {d.carried.length > 1 && <span className="actions"><button className="btn btn-ghost sm" onClick={pullAll}><Ic name="plus" size="sm" /> Add all to {isToday ? 'today' : 'this day'}</button></span>}</div>
        <p className="meta">{isToday ? 'Unfinished tasks from earlier days. Decide on each one: whatever you choose, it moves into today’s prioritized list below, keeping its priority letter. ⋯ completes, reschedules, delegates or removes it.'
          : 'If they’re still open, today’s unfinished tasks will be offered here. You can add them now.'}</p>
        <ul className="tl">{d.carried.map(t => { const c = carryInfo(t); return <li key={t.id}>
          <span className="sym" role="img" aria-label="Carried forward"><Ic name="chev" size="sm" /></span>
          <Pill kind={t.priority === 'A' ? 'info' : undefined}>{t.priority ? `${t.priority}${t.sequence}` : '—'}</Pill>
          <span className="txt"><span>{t.description}</span><span className="meta">{c.meta}</span>
            {c.flag && <span className="carry-flag"><Pill kind="warning">Keeps coming back</Pill>
              <button className="btn btn-ghost sm" onClick={() => askMentor(t.description)}><Ic name="sparkle" size="sm" /> Ask the mentor</button></span>}</span>
          <span className="actions"><button className="btn btn-outline sm" onClick={() => pull(t)}>Add to {isToday ? 'today' : 'this day'}</button>
            <button className="more-btn" onClick={() => setCarryMenu(t)} aria-label={`Decide on ${t.description}`} aria-haspopup="dialog">⋯</button></span></li>; })}</ul>
      </>}

      <div className="leaf-h" id="today-tasks"><span>Prioritized daily task list</span>{d.plan.id && !past && <span className="actions"><a className="btn btn-ghost sm" href="#new-task"><Ic name="plus" size="sm" /> Full form</a></span>}</div>
      {!past && <QuickTask date={date} hasPlan={!!d.plan.id} />}
      {!d.plan.id && past ? <EmptyState icon="list" emptyTitle="No tasks were recorded" emptyLine="Nothing was planned for this day." />
        : !tasks.length && !d.carriedOut.length ? <p className="meta">No tasks yet. Type one above and press Enter, then rank them A–B–C, 1–2–3.</p>
        : <>
          <ul className="tl">{tasks.map(t => { const sy = SYM[t.status]; const meta = taskMeta(t); return <li key={t.id}>
            {past ? <span className={`sym ${t.status === 'Completed' ? 'done' : ''}`} role="img" aria-label={`Status: ${t.status}`}><Ic name={sy[0]} size="sm" /></span>
              : <button className={`sym ${t.status === 'Completed' ? 'done' : ''}`} onClick={() => toggle(t)} aria-label={symLabel(t)}><Ic name={sy[0]} size="sm" /></button>}
            <Pill kind={t.priority === 'A' ? 'info' : undefined}>{t.priority}{t.sequence}</Pill>
            <span className={`txt ${t.status === 'Completed' || t.status === 'Removed' ? 'struck' : ''}`}>
              <button className="task-ask" onClick={() => askMentor(t.description)} title="Ask the mentor about this task"><span>{t.description}</span></button>
              {meta && <span className="meta">{meta}</span>}</span>
            {past ? <span /> : <button className="more-btn" onClick={() => setMenu(t)} aria-label={`More actions for ${t.description}`} aria-haspopup="dialog">⋯</button>}
          </li>; })}
          {d.carriedOut.map(t => <li key={`out-${t.id}`} className="carried-out">
            <span className="sym" role="img" aria-label="Not completed, carried forward"><Ic name="chev" size="sm" /></span>
            <Pill>→</Pill>
            <span className="txt"><span>{t.description}</span><span className="meta">Not completed · carried forward to {shortDate(t.toDate)}</span></span><span />
          </li>)}</ul>
          <div className="legend-sm" aria-label="Status symbols">{Object.entries(SYM).map(([k, [icon]]) => <span key={k}><Ic name={icon} size="sm" />{k}</span>)}</div>
          <p className="meta">Tap a status circle to complete a task (Undo is offered). ⋯ holds reschedule, delegate, remove, schedule and links.</p>
        </>}

      {lay.layout.right.filter(lay.show).map(k => <Fragment key={k}>{rightBlocks[k]}</Fragment>)}
    </section>

    {place && <Modal title="Place in the Time Matrix" onClose={() => setPlace(null)} footer={<button className="btn btn-ghost" onClick={() => setPlace(null)}>Close</button>}>
      <p className="muted">{place.description}</p>
      <div className="menu-list qpick" role="group" aria-label="Quadrant">
        {QUADS.map(([q, label, resp]) => <button key={q} className={`btn ${place.quadrant === q ? 'btn-outline' : 'btn-ghost'}`} aria-pressed={place.quadrant === q} onClick={() => moveTo(place, q)}>
          <span><strong>Quadrant {q} · {resp}</strong><span className="meta">{label}</span></span></button>)}
        <button className={`btn ${!place.quadrant ? 'btn-outline' : 'btn-ghost'}`} aria-pressed={!place.quadrant} onClick={() => moveTo(place, null)}><Ic name="x" size="sm" /> Not placed</button>
        <a className="btn btn-ghost" href={href('new-task', { id: place.id })} onClick={() => setPlace(null)}><Ic name="edit" size="sm" /> Edit task…</a>
      </div></Modal>}
    {carryMenu && <Modal title="Decide on a carried task" onClose={() => setCarryMenu(null)} footer={<button className="btn btn-ghost" onClick={() => setCarryMenu(null)}>Close</button>}>
      <p className="muted">{carryMenu.description}</p>
      <p className="meta">Whatever you choose, the task moves onto {isToday ? 'today’s' : 'this day’s'} prioritized list with that status, so the day shows every decision.</p>
      <div className="menu-list">
        <button className="btn btn-ghost" onClick={() => { const t = carryMenu; setCarryMenu(null); void pull(t); }}><Ic name="plus" size="sm" /> Add to {isToday ? 'today' : 'this day'}</button>
        <button className="btn btn-ghost" onClick={() => carryAs(carryMenu, 'In progress')}><Ic name="clock" size="sm" /> Add as in progress</button>
        <button className="btn btn-ghost" onClick={() => carryAs(carryMenu, 'Completed')}><Ic name="check" size="sm" /> Mark completed</button>
        <button className="btn btn-ghost" onClick={() => { setDialog({ task: carryMenu, kind: 'Rescheduled', carry: true }); setCarryMenu(null); }}><Ic name="chev" size="sm" /> Reschedule…</button>
        <button className="btn btn-ghost" onClick={() => { setDialog({ task: carryMenu, kind: 'Delegated', carry: true }); setCarryMenu(null); }}><Ic name="share" size="sm" /> Delegate…</button>
        <button className="btn btn-ghost" onClick={() => { setDialog({ task: carryMenu, kind: 'Removed', carry: true }); setCarryMenu(null); }}><Ic name="x" size="sm" /> Remove</button>
      </div></Modal>}
    {menu && <Modal title="Task actions" onClose={() => setMenu(null)} footer={<button className="btn btn-ghost" onClick={() => setMenu(null)}>Close</button>}>
      <p className="muted">{menu.description}</p>
      <div className="menu-list">
        <button className="btn btn-ghost" onClick={async () => { const t = menu; setMenu(null); try { await setStatus(t, { status: 'In progress' }, { undo: false }); } catch { toast('Couldn’t update the task.', 'error'); } }}><Ic name="clock" size="sm" /> Mark in progress</button>
        <button className="btn btn-ghost" onClick={() => { setDialog({ task: menu, kind: 'Rescheduled' }); setMenu(null); }}><Ic name="chev" size="sm" /> Reschedule…</button>
        <button className="btn btn-ghost" onClick={() => { setDialog({ task: menu, kind: 'Delegated' }); setMenu(null); }}><Ic name="share" size="sm" /> Delegate…</button>
        <button className="btn btn-ghost" onClick={() => { setDialog({ task: menu, kind: 'Removed' }); setMenu(null); }}><Ic name="x" size="sm" /> Remove</button>
        <a className="btn btn-ghost" href={href('new-entry', { task: menu.id, date })} onClick={() => setMenu(null)}><Ic name="calendar" size="sm" /> Schedule this task</a>
        <a className="btn btn-ghost" href={href('new-task', { id: menu.id })} onClick={() => setMenu(null)}><Ic name="target" size="sm" /> Edit links…</a>
      </div>
    </Modal>}
    {dialog && <StatusDialog task={dialog.task} kind={dialog.kind} today={date} onClose={() => setDialog(null)} carryTo={dialog.carry ? date : undefined} />}
  </div></>;
}

/** Ruled 06:00–21:00 schedule of today's native entries; overlaps marked with the amber edge. */
function Schedule({ entries, external }: { entries: CalendarEntry[]; external: ExternalEvent[] }) {
  const allDay = external.filter(e => e.allDay);
  const timed = external.filter(e => !e.allDay);
  if (!entries.length && !timed.length && !allDay.length) return <EmptyState icon="calendar" emptyTitle="Nothing scheduled today" emptyLine="Give today’s Big Rock protected time." add={['Add calendar entry', '#new-entry']} />;
  const hours = Array.from({ length: 16 }, (_, i) => 6 + i);
  const outside = [...entries, ...timed].filter(e => toMin(e.start) < 360 || toMin(e.start) >= 22 * 60);
  return <div className="sched">
    {allDay.map(e => <div key={e.id} className={`appt ext ${srcClass(e.source)}`} style={{ margin: '4px 0' }} title={`${e.source} · read-only`}><span>All day: {e.title}</span><span className="tm">{srcShort(e.source)} · read-only</span></div>)}
    {outside.length > 0 && <p className="meta">Also today: {outside.map(e => `${e.title} ${e.start}`).join(', ')}</p>}
    {hours.map(h => <div key={h} className="sched-row"><span className="hr">{String(h).padStart(2, '0')}:00</span><div className="slot">
      {entries.filter(e => Math.floor(toMin(e.start) / 60) === h).map(e =>
        <a key={e.id} className={`appt src-compass ${e.category === 'Big Rock' ? 'bigrock' : 'native'} ${e.overlaps ? 'conflict' : ''}`} href={href('edit-entry', { id: e.id })}>
          <span><CatDot category={e.category} /> {e.title}</span><span className="tm">{e.start}–{e.end}{e.actionId ? ' · task session' : ''}{e.overlaps ? ' · overlaps' : ''}</span></a>)}
      {timed.filter(e => Math.floor(toMin(e.start) / 60) === h).map(e =>
        <div key={e.id} className={`appt ext ${srcClass(e.source)} ${e.overlaps ? 'conflict' : ''}`} title={`${e.source} · read-only`}>
          <span>{e.title}</span><span className="tm">{e.start}–{e.end} · {srcShort(e.source)} · read-only{e.overlaps ? ' · overlaps' : ''}</span></div>)}
    </div></div>)}
  </div>;
}

/** One-line capture for daily notes & decisions (owner request, 25 Nov 2026): type, press Enter, and it's saved with its time stamp.
 *  Reason, owner, follow-up and links are optional and added later with "Add details". */
function NoteCapture({ date }: { date: string }) {
  const refresh = useRefresh();
  const { toast } = useToast();
  const [value, setValue] = useState('');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const save = async () => {
    const note = value.trim();
    if (!note) { setError('Type the note first.'); return; }
    setSaving(true); setError(null);
    try { await api.post('/notes', { text: note, date }); setValue(''); await refresh(); toast('Note saved.'); }
    catch (e) { setError(e instanceof Error ? e.message : 'Couldn’t save the note.'); }
    finally { setSaving(false); }
  };
  return <form className="note-capture" onSubmit={e => { e.preventDefault(); void save(); }}>
    <label className="sr" htmlFor="note-capture">New note or decision</label>
    <input id="note-capture" type="text" value={value} placeholder="Write a note or decision, then press Enter…" autoComplete="off" maxLength={2000}
      aria-invalid={!!error} aria-describedby={error ? "note-capture-msg" : undefined} readOnly={saving}
      onChange={e => { setValue(e.target.value); if (error) setError(null); }} />
    <button type="submit" className="btn btn-primary sm" disabled={saving || !value.trim()}><Ic name="plus" size="sm" /> {saving ? 'Saving…' : 'Add'}</button>
    <a className="btn btn-ghost sm" href="#new-note" title="Open the full form with reason, owner, follow-up and links">More…</a>
    {error && <span className="field-msg" id="note-capture-msg" role="alert">{error}</span>}
  </form>;
}
