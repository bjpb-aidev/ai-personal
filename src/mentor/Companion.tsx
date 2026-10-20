// Mentor companion (CC-07, SCR-020; D-046): conversational, advisory only. It never changes a record; after a decision
// it offers the next step as a button the user confirms.
import { useEffect, useState } from 'react';
import type { ReactNode } from 'react';
import { Ic } from '../ui/icons.tsx';
import { ErrorState, Pill, Skeleton } from '../ui/components.tsx';
import { SuggestionCardView, usePending } from './suggestions.tsx';
import { useToast } from '../ui/feedback.tsx';
import { SubmitButton } from '../ui/form.tsx';
import { api, ApiError } from '../lib/api.ts';
import { useConversation, useDay, useFreeSlot, useMonth, usePeopleSummary, useRecentConversations, useRefresh, useWeek } from '../lib/queries.ts';
import { usePlanMe } from '../lib/viewdate.tsx';
import { href } from '../lib/router.tsx';
import type { MentorCtx } from '../shell/Planner.tsx';
import type { Action, MentorConversation, MentorType } from '../../shared/domain.ts';
import { StatusDialog } from '../pages/taskDialogs.tsx';
import type { StatusDialogKind } from '../pages/taskDialogs.tsx';

const LABEL: Record<MentorCtx, string> = { today: 'Today', week: 'This week', month: 'This month', compass: 'Your direction', people: 'Your relationships', reviews: 'Your reviews' };
const DIRECTION = ['Mission statement', 'Values', 'Find Your Voice', 'Roles', 'Goals', 'A concern I can’t control'];

/** Other pages open the companion about a specific item (e.g. selecting a task's text on Today). */
let pendingAsk: { about: string; type: MentorType } | null = null;
export function askMentor(about: string, type: MentorType = 'Commitment alignment') {
  pendingAsk = { about, type };
  window.dispatchEvent(new CustomEvent('mc:mentor', { detail: { about, type } }));
}

export function Companion({ ctx, onHide }: { ctx: MentorCtx; route: string; onHide: () => void }) {
  const me = usePlanMe();
  const day = useDay(ctx === 'today' ? me.data?.today : undefined);
  const week = useWeek(ctx === 'week' ? me.data?.weekStart : undefined);
  const month = useMonth(ctx === 'month' ? me.data?.month : undefined);
  const recent = useRecentConversations();
  const people = usePeopleSummary();
  const pending = usePending();
  const [ask] = useState(() => { const a = pendingAsk; pendingAsk = null; return a; });
  const [convId, setConvId] = useState<string | null>(() => ask ? null : sessionStorage.getItem('mc-conv'));
  const conv = useConversation(convId);
  const [type, setType] = useState<MentorType>(ask?.type ?? (ctx === 'compass' || ctx === 'reviews' ? 'Direction reflection' : 'Commitment alignment'));
  const [about, setAbout] = useState(ask?.about ?? '');
  const [msg, setMsg] = useState('');
  const [error, setError] = useState('');
  const [sending, setSending] = useState(false);
  const { toast } = useToast();
  const refresh = useRefresh();

  useEffect(() => { if (convId) sessionStorage.setItem('mc-conv', convId); else sessionStorage.removeItem('mc-conv'); }, [convId]);
  // A new page context resets the draft guidance type and topic (an open conversation is kept across pages).
  const [lastCtx, setLastCtx] = useState(ctx);
  if (ctx !== lastCtx) {
    setLastCtx(ctx);
    if (!pendingAsk) { setType(ctx === 'compass' || ctx === 'reviews' ? 'Direction reflection' : 'Commitment alignment'); setAbout(''); }
  }
  useEffect(() => {
    const onAsk = (e: Event) => {
      const d = (e as CustomEvent<{ about?: string; type?: MentorType }>).detail;
      if (!d?.about) return;
      pendingAsk = null;
      setConvId(null); setAbout(d.about); if (d.type) setType(d.type);
      setTimeout(() => document.getElementById('mq')?.focus());
    };
    window.addEventListener('mc:mentor', onAsk);
    return () => window.removeEventListener('mc:mentor', onAsk);
  }, []);

  const options = ctx === 'today' ? (day.data?.tasks ?? []).filter(t => t.status !== 'Completed' && t.status !== 'Removed').map(t => t.description)
    : ctx === 'week' ? (week.data?.bigRocks ?? []).map(b => 'Big Rock: ' + b.title)
    : ctx === 'month' ? (month.data?.master ?? []).map(t => t.description)
    : ctx === 'compass' ? DIRECTION
    : ctx === 'people' ? (people.data ?? []).map(p => 'Relationship with ' + p.name).concat(['A relationship that needs attention']) : ['Today', 'This week', 'This month'];
  const chosen = about && (options.includes(about) || about) ? about : options[0] ?? '';
  const allOptions = chosen && !options.includes(chosen) ? [chosen, ...options] : options;

  async function send(e: { preventDefault: () => void }) {
    e.preventDefault();
    if (!msg.trim()) { setError('Write a message to the mentor.'); document.getElementById('mq')?.focus(); return; }
    if (!conv.data && !chosen) { setError('Add something to plan first, then ask about it.'); return; }
    setSending(true); setError('');
    try {
      const c = conv.data
        ? await api.post<MentorConversation>(`/mentor/conversations/${conv.data.id}/turns`, { message: msg })
        : await api.post<MentorConversation>('/mentor/conversations', { type, about: chosen, message: msg });
      setMsg(''); setConvId(c.id); await refresh();
    } catch (err) {
      setError(err instanceof ApiError ? Object.values(err.errors)[0] ?? err.message : 'The mentor didn’t respond. Try again; manual planning still works.');
    } finally { setSending(false); }
  }

  async function decide(decision: string) {
    if (!conv.data) return;
    try { await api.post(`/mentor/conversations/${conv.data.id}/decision`, { decision }); await refresh(); }
    catch { toast('Couldn’t record your decision.', 'error'); }
  }

  const cv = conv.data;
  const lastSuggestion = cv ? [...cv.turns].reverse().find(t => t.kind === 'Suggestion') : undefined;
  return <aside className="companion" id="companion" aria-labelledby="comp-title">
    <div className="comp-h"><h2 id="comp-title"><Ic name="sparkle" /> Mentor</h2>
      <button className="icon-btn" aria-label="Hide mentor" aria-controls="companion" onClick={onHide}><Ic name="x" size="sm" /></button></div>
    <span className="ctx"><Ic name="compass" size="sm" /> Looking at: {LABEL[ctx]}</span>

    <section className="comp-sec" aria-labelledby="comp-pend"><h3 id="comp-pend">Pending suggestions ({pending.data?.cards.length ?? 0})</h3>
      {pending.isLoading ? <Skeleton /> : pending.isError ? <ErrorState what="suggestions" retry={() => pending.refetch()} /> : <>
        {pending.data!.error && <div className="past-banner" role="status"><Ic name="alert" size="sm" /><span>{pending.data!.error}</span><button className="btn btn-ghost sm" onClick={() => pending.refetch()}>Retry</button></div>}
        {pending.data!.cards.length ? pending.data!.cards.map(card => <SuggestionCardView key={card.kind + card.id} card={card} />) : <p className="meta">Nothing waiting for a decision.</p>}
      </>}</section>

    <section className="comp-sec" aria-labelledby="comp-ask"><h3 id="comp-ask">Conversation</h3>
      {cv && <>
        <div className="convo-meta"><Pill kind="violet">{cv.type}</Pill><span className="meta">About: {cv.context}</span>
          <button className="btn btn-ghost sm" onClick={() => { setConvId(null); setAbout(''); }}>New conversation</button></div>
        <div className="thread" aria-live="polite" aria-label="Conversation with the mentor">
          {cv.turns.map(t => t.speaker === 'User'
            ? <div key={t.n} className="msg-u"><span className="sr">You: </span>{t.text}</div>
            : <div key={t.n} className={`msg-a ${t.kind === 'Clarifying question' ? 'q' : ''}`}>
                <span className="ai-tag"><Ic name="sparkle" size="sm" /> {t.kind === 'Clarifying question' ? 'Mentor · question' : t.kind === 'Suggestion' ? 'Mentor · advisory' : 'Mentor'}</span>
                <p>{t.text}</p>{t.principle && <span className="meta">Principle: {t.principle}</span>}</div>)}
          {lastSuggestion && !cv.decision && <div className="actions" role="group" aria-label="Your decision">
            {cv.type === 'Commitment alignment' ? <>
              <button className="btn btn-outline sm" onClick={() => decide('Protect')}>Protect it</button>
              <button className="btn btn-ghost sm" onClick={() => decide('Postpone')}>Postpone</button>
              <button className="btn btn-ghost sm" onClick={() => decide('Decline')}>Decline</button>
            </> : <>
              <button className="btn btn-outline sm" onClick={() => decide('Edit my mission')}>Edit my mission</button>
              <button className="btn btn-ghost sm" onClick={() => decide('No change')}>Keep as is</button>
            </>}</div>}
          {cv.decision && <NextStep cv={cv} tasks={day.data?.tasks ?? []} today={me.data?.today ?? ''} />}
        </div>
      </>}
      <form className="form" onSubmit={send} noValidate>
        {!cv && <>
          <fieldset className="field"><legend>Type of guidance</legend><div className="opts">
            {(['Commitment alignment', 'Direction reflection'] as MentorType[]).map(t =>
              <label key={t}><input type="radio" name="mtype" checked={type === t} onChange={() => setType(t)} /> {t}</label>)}</div></fieldset>
          <div className="field"><label htmlFor="mctx">About</label>
            <select id="mctx" value={chosen} onChange={e => setAbout(e.target.value)}>
              {allOptions.length ? allOptions.map(o => <option key={o}>{o}</option>) : <option value="">Nothing planned here yet</option>}</select></div>
        </>}
        <div className={`field ${error ? 'invalid' : ''}`}><label htmlFor="mq">{cv ? 'Your reply' : 'Your message'} <span className="req" aria-hidden="true">*</span></label>
          <textarea id="mq" aria-required="true" aria-describedby="mq-msg" value={msg} onChange={e => { setMsg(e.target.value); setError(''); }}
            placeholder={cv ? 'Reply, ask why, or ask a follow-up' : type === 'Direction reflection' ? 'Which of my values is my plan not reflecting?' : 'Does this commitment serve my goals this week?'} />
          <span className="msg" id="mq-msg">{error && <><Ic name="alert" size="sm" />{error}</>}</span></div>
        <div className="actions"><SubmitButton saving={sending}>Send</SubmitButton></div>
      </form>
      {me.data?.mentorProvider === 'simulated' && <p className="meta">Replies are simulated from your own records; no data leaves this computer. The AI service is configurable (D-037).</p>}
    </section>

    <details><summary>Recent conversations ({recent.data?.length ?? 0})</summary>
      <ul className="list">{(recent.data ?? []).map(r => <li key={r.id} style={{ padding: '8px 0' }}><span className="grow">
        <button className="task-ask" onClick={() => setConvId(r.id)}><strong>{r.context}</strong></button>
        <span className="meta">{r.type} · {r.at.slice(0, 16).replace('T', ' ')} · {r.turns} turns</span>
        <span className="meta">Your decision: {r.decision ?? '—'}</span></span></li>)}</ul></details>
    <details><summary>How the mentor behaves</summary><ul style={{ margin: '8px 0 0', paddingLeft: 18, display: 'flex', flexDirection: 'column', gap: 4, fontSize: 'var(--text-small)' }}>
      <li>Talks it through with you and remembers the conversation so far.</li>
      <li>Asks a clarifying question when it lacks context, before it suggests anything.</li>
      <li>Names the principle behind each suggestion.</li>
      <li>Draws on The 7 Habits, First Things First, The 8th Habit and Stoic thinkers.</li>
      <li>Never changes your plan, goals or values itself; it offers the next step for you to confirm.</li>
      <li>Doesn’t judge the people in your notes.</li>
      <li>Doesn’t advise on medical, mental-health, legal or financial matters.</li></ul></details>
  </aside>;
}

function NextStep({ cv, tasks, today }: { cv: MentorConversation; tasks: Action[]; today: string }) {
  const slot = useFreeSlot();
  const [dialog, setDialog] = useState<StatusDialogKind | null>(null);
  const task = tasks.find(t => t.description === cv.context);
  const s = slot.data?.slot;
  let step: ReactNode = null;
  if (cv.type === 'Direction reflection') step = cv.decision === 'Edit my mission' ? <a className="btn btn-outline sm" href="#edit-mission">Open Edit mission</a> : null;
  else if (cv.decision === 'Protect') step = <a className="btn btn-outline sm" href={href('new-entry', { task: task?.id, date: today, s: s?.[0], e: s?.[1], title: task ? null : cv.context })}>
    <Ic name="calendar" size="sm" /> {s ? `Pick a time slot (${s[0]}–${s[1]} is free)` : 'Pick a time slot'}</a>;
  else if (cv.decision === 'Postpone' && task) step = <button className="btn btn-outline sm" onClick={() => setDialog('Rescheduled')}>Choose a new date</button>;
  else if (cv.decision === 'Decline' && task) step = <button className="btn btn-outline sm" onClick={() => setDialog('Removed')}>Remove the task</button>;
  return <>
    <div className="msg-u"><span className="sr">You decided: </span>Decision: {cv.decision}</div>
    <p className="meta">Next step (you confirm it; the mentor doesn’t change anything):</p>
    <div className="actions">{step ?? <span className="meta">Nothing else to do.</span>}</div>
    {dialog && task && <StatusDialog task={task} kind={dialog} today={today} onClose={() => setDialog(null)} />}
  </>;
}
