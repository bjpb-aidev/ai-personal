// Today, easier to move through (owner request, 25 Nov 2026): quick add for tasks, a jump-to row, and Customise Today
// (show, hide and reorder the optional blocks; remembered on this device).
import { useEffect, useRef, useState } from 'react';
import { Ic } from '../ui/icons.tsx';
import { Modal, useToast } from '../ui/feedback.tsx';
import { api } from '../lib/api.ts';
import { useRefresh } from '../lib/queries.ts';

// ---------- Layout ----------
export type LeftBlock = 'quote' | 'minical';
export type RightBlock = 'habits' | 'tracker' | 'notes' | 'matrix';
export type Block = LeftBlock | RightBlock | 'schedule';
export interface TodayLayout { left: LeftBlock[]; right: RightBlock[]; hidden: Block[] }

export const BLOCK_LABEL: Record<Block, string> = {
  quote: 'Daily quote', minical: 'Mini calendars', schedule: 'Appointment schedule',
  habits: 'Relationship intention & Sharpen the Saw', tracker: 'Daily Tracker & handwritten page', notes: 'Daily notes & decisions', matrix: 'Time Matrix'
};
const DEFAULT: TodayLayout = { left: ['quote', 'minical'], right: ['habits', 'tracker', 'notes', 'matrix'], hidden: [] };
const KEY = 'mc:today-layout';

/** Keeps known ids only, in the saved order, and adds any new block at the end, so older saved layouts keep working. */
function clean(v: unknown): TodayLayout {
  const o = (v && typeof v === 'object' ? v : {}) as Partial<TodayLayout>;
  const order = <T extends string>(saved: unknown, all: T[]) => {
    const s = Array.isArray(saved) ? saved.filter((x): x is T => all.includes(x as T)) : [];
    return [...new Set([...s, ...all])];
  };
  const every: Block[] = [...DEFAULT.left, ...DEFAULT.right, 'schedule'];
  return { left: order(o.left, DEFAULT.left), right: order(o.right, DEFAULT.right),
    hidden: Array.isArray(o.hidden) ? [...new Set(o.hidden.filter((x): x is Block => every.includes(x as Block)))] : [] };
}

export function useTodayLayout() {
  const [layout, setLayout] = useState<TodayLayout>(() => { try { return clean(JSON.parse(localStorage.getItem(KEY) ?? 'null')); } catch { return DEFAULT; } });
  const save = (next: TodayLayout) => { setLayout(next); try { localStorage.setItem(KEY, JSON.stringify(next)); } catch { /* storage unavailable: kept for this visit */ } };
  return { layout, save, reset: () => save(DEFAULT), show: (b: Block) => !layout.hidden.includes(b) };
}

// ---------- Jump-to row ----------
export interface Jump { id: string; label: string; open?: () => void }
/** Scrolls to a block; folded sections (notes, matrix) are opened first. */
export function JumpRow({ items, onCustomise }: { items: Jump[]; onCustomise: () => void }) {
  const go = (j: Jump) => {
    j.open?.();
    requestAnimationFrame(() => {
      const el = document.getElementById(j.id);
      if (!el) return;
      el.scrollIntoView({ behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth', block: 'start' });
      (el.querySelector('summary, input, a, button') as HTMLElement | null ?? el).focus?.({ preventScroll: true });
    });
  };
  return <nav className="jump-row" aria-label="Jump to a part of Today">
    <span className="meta">Jump to</span>
    {items.map(j => <button key={j.id} type="button" className="chip" onClick={() => go(j)}>{j.label}</button>)}
    <button type="button" className="btn btn-ghost sm jump-custom" onClick={onCustomise}><Ic name="edit" size="sm" /> Customise Today</button>
  </nav>;
}

// ---------- Customise Today ----------
export function CustomiseToday({ layout, onSave, onReset, onClose }: { layout: TodayLayout; onSave: (l: TodayLayout) => void; onReset: () => void; onClose: () => void }) {
  const toggle = (b: Block) => onSave({ ...layout, hidden: layout.hidden.includes(b) ? layout.hidden.filter(x => x !== b) : [...layout.hidden, b] });
  const move = <K extends 'left' | 'right'>(side: K, i: number, by: -1 | 1) => {
    const list = [...layout[side]] as TodayLayout[K];
    const j = i + by; if (j < 0 || j >= list.length) return;
    [list[i], list[j]] = [list[j], list[i]];
    onSave({ ...layout, [side]: list });
  };
  const row = (b: Block, side?: 'left' | 'right', i = 0, n = 1) => <li key={b} className="cust-row">
    <label className="check"><input type="checkbox" checked={!layout.hidden.includes(b)} onChange={() => toggle(b)} /> {BLOCK_LABEL[b]}</label>
    {side && <span className="actions">
      <button type="button" className="icon-btn sm" disabled={i === 0} onClick={() => move(side, i, -1)} aria-label={`Move ${BLOCK_LABEL[b]} up`}><span aria-hidden="true">↑</span></button>
      <button type="button" className="icon-btn sm" disabled={i === n - 1} onClick={() => move(side, i, 1)} aria-label={`Move ${BLOCK_LABEL[b]} down`}><span aria-hidden="true">↓</span></button></span>}
  </li>;
  return <Modal title="Customise Today" onClose={onClose}
    footer={<><button className="btn btn-ghost" onClick={onReset}>Reset to default</button><button className="btn btn-primary" onClick={onClose}>Done</button></>}>
    <p className="meta">Choose what Today shows, and in what order. The outcome, next action and task list always show. Saved on this device.</p>
    <div className="eyebrow">Left page</div>
    <ul className="cust-list">{layout.left.map((b, i) => row(b, 'left', i, layout.left.length))}{row('schedule')}</ul>
    <div className="eyebrow">Right page, below the task list</div>
    <ul className="cust-list">{layout.right.map((b, i) => row(b, 'right', i, layout.right.length))}</ul>
  </Modal>;
}

// ---------- Quick add for tasks ----------
export const QUICK_TASK_ID = 'task-quick';
const FOCUS_FLAG = 'mc:focus-quick-task';
/** Ask Today to focus the quick-add box once it has loaded (the N shortcut from another tab). */
export const requestQuickTaskFocus = () => { try { sessionStorage.setItem(FOCUS_FLAG, '1'); } catch { /* ignore */ } };

/** One line becomes a task on this day's list: "A Call vendor", "B2 Draft memo", or just "Call vendor" (priority B). */
export function QuickTask({ date, hasPlan }: { date: string; hasPlan: boolean }) {
  const refresh = useRefresh();
  const { toast } = useToast();
  const [value, setValue] = useState('');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const ref = useRef<HTMLInputElement>(null);
  useEffect(() => {
    let want = false; try { want = sessionStorage.getItem(FOCUS_FLAG) === '1'; sessionStorage.removeItem(FOCUS_FLAG); } catch { /* ignore */ }
    if (want) ref.current?.focus();
  }, []);
  const save = async () => {
    if (!value.trim()) { setError('Type the task first.'); return; }
    setSaving(true); setError(null);
    try {
      const r = await api.post<{ id: string; priority: string; sequence: number }>(`/days/${date}/quick-task`, { text: value });
      setValue(''); await refresh();
      toast(`Added as ${r.priority}${r.sequence}.${hasPlan ? '' : ' Set the day’s main outcome when you’re ready.'}`, 'success');
    } catch (e) { setError(e instanceof Error ? e.message : 'Couldn’t add the task.'); }
    finally { setSaving(false); }
  };
  return <form className="note-capture task-quick" onSubmit={e => { e.preventDefault(); void save(); }}>
    <label className="sr" htmlFor={QUICK_TASK_ID}>New task. Start with A, B or C to set the priority</label>
    <input ref={ref} id={QUICK_TASK_ID} type="text" value={value} autoComplete="off" maxLength={500} readOnly={saving}
      placeholder="Add a task, e.g. “A Call vendor” or “B2 Draft memo”, then press Enter…"
      aria-invalid={!!error} aria-describedby={`${QUICK_TASK_ID}-help${error ? ` ${QUICK_TASK_ID}-msg` : ''}`}
      onChange={e => { setValue(e.target.value); if (error) setError(null); }} />
    <button type="submit" className="btn btn-primary sm" disabled={saving || !value.trim()}><Ic name="plus" size="sm" /> {saving ? 'Adding…' : 'Add'}</button>
    <a className="btn btn-ghost sm" href={hasPlan ? '#new-task' : '#edit-outcome'} title="Open the full task form">More…</a>
    <span className="meta" id={`${QUICK_TASK_ID}-help`} style={{ flexBasis: '100%' }}>Start with A, B or C (and a number) to set the priority; otherwise it’s added as B. It joins the end of its group.</span>
    {error && <span className="field-msg" id={`${QUICK_TASK_ID}-msg`} role="alert">{error}</span>}
  </form>;
}
