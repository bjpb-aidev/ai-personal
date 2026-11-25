// Planner frame (CC-06, DX-01 rev. 2): six divider tabs, ring-bound page, running head with Capture (CC-09) and the Mentor toggle,
// in-canvas sub-tabs, then the page body and the mentor companion column (CC-07).
import { Fragment, useCallback, useEffect, useState } from 'react';
import type { ReactNode } from 'react';
import { Ic } from '../ui/icons.tsx';
import type { IconName } from '../ui/icons.tsx';
import { Modal, useToast } from '../ui/feedback.tsx';
import { SubmitButton } from '../ui/form.tsx';
import { api, ApiError } from '../lib/api.ts';
import { useRefresh } from '../lib/queries.ts';
import { store } from './Shell.tsx';
import { Companion } from '../mentor/Companion.tsx';
import { DayDetails } from '../pages/month.tsx';
import { DateNav, GRAIN } from './DateNav.tsx';
import { smooth } from './Shell.tsx';
import { useViewDate } from '../lib/viewdate.tsx';
import { usePending } from '../mentor/suggestions.tsx';
import { FULLDAY, FULLMON, isoWeek } from '../../shared/dates.ts';
import { ShortcutHelp, useShortcuts } from './shortcuts.tsx';

export type MentorCtx = 'today' | 'week' | 'month' | 'compass' | 'people' | 'reviews';
/** sub: [route, label, group?]. Groups show as small labels between the sub-tabs (Compass: Direction and Wisdom). */
export interface PlannerTab { k: string; label: string; icon: IconName; ctx: MentorCtx; sub?: [string, string, string?][]; routes: string[] }

export const PTABS: PlannerTab[] = [
  { k: 'today', label: 'Today', icon: 'sun', ctx: 'today', routes: ['today', 'new-task', 'edit-outcome', 'new-note', 'revise-adjustment', 'ink', 'trackers', 'new-tracker'] },
  { k: 'week', label: 'Week', icon: 'calendar', ctx: 'week', sub: [['week', 'Week plan'], ['calendar', 'Calendar']], routes: ['week', 'calendar', 'plan-week', 'new-bigrock', 'edit-week', 'new-deposit', 'new-renewal', 'new-entry', 'edit-entry'] },
  { k: 'month', label: 'Month', icon: 'grid', ctx: 'month', routes: ['month', 'new-monthly-item'] },
  { k: 'compass', label: 'Compass', icon: 'compass', ctx: 'compass',
    sub: [['compass', 'Mission', 'Direction'], ['values', 'Values', 'Direction'], ['roles', 'Roles', 'Direction'], ['goals', 'Goals', 'Direction'],
      ['habits', '7 Habits', 'Wisdom'], ['stoic', 'Stoic', 'Wisdom'], ['influence', 'Circle of Influence', 'Wisdom']],
    routes: ['compass', 'mission', 'values', 'roles', 'goals', 'goal', 'goal-review', 'new-value', 'edit-value', 'edit-mission', 'edit-voice', 'new-role', 'new-goal', 'edit-goal', 'habits', 'stoic', 'influence', 'new-concern'] },
  { k: 'people', label: 'People', icon: 'heart', ctx: 'people', sub: [['people', 'People'], ['conversations', 'Conversations'], ['delegations', 'Delegations'], ['developing', 'Developing Others']],
    routes: ['people', 'person', 'conversations', 'delegations', 'developing', 'new-prep', 'new-synergy', 'new-delegation', 'new-voice'] },
  { k: 'review-day', label: 'Reviews', icon: 'refresh', ctx: 'reviews', sub: [['review-day', 'Daily'], ['review-week', 'Weekly'], ['review-month', 'Monthly'], ['indicators', 'Indicators']],
    routes: ['review-day', 'review-week', 'review-month', 'indicators'] }
];
export const tabFor = (r: string) => PTABS.find(t => t.routes.includes(r));

/** Form and detail routes mark their parent sub-tab as current (US-001-AC05). */
const PARENT: Record<string, string> = {
  goal: 'goals', 'goal-review': 'goals', 'new-goal': 'goals', 'edit-goal': 'goals', person: 'people', 'new-bigrock': 'week', 'edit-week': 'week',
  'new-deposit': 'week', 'new-renewal': 'week', 'new-entry': 'calendar', 'edit-entry': 'calendar', 'new-value': 'values', 'edit-value': 'values',
  'mission': 'compass', 'edit-mission': 'compass', 'edit-voice': 'compass', 'plan-week': 'week', 'new-role': 'roles', 'new-prep': 'conversations', 'new-synergy': 'conversations',
  'new-delegation': 'delegations', 'new-voice': 'developing', 'new-concern': 'influence'
};

export function Planner({ route, children }: { route: string; children: ReactNode }) {
  const tab = tabFor(route)!;
  const sub = PARENT[route] ?? route;
  const [open, setOpen] = useState(() => store.get('mc-mentor', window.innerWidth >= 1200 ? '1' : '0') === '1');
  const [capture, setCapture] = useState(false);
  useEffect(() => { store.set('mc-mentor', open ? '1' : '0'); }, [open]);
  useEffect(() => {
    const onOpen = () => { setOpen(true); setTimeout(() => document.getElementById('companion')?.scrollIntoView({ block: 'nearest', behavior: smooth() })); };
    window.addEventListener('mc:mentor', onOpen);
    return () => window.removeEventListener('mc:mentor', onOpen);
  }, []);

  // Day details from the Month view (owner request, 27 Oct 2026) take the companion column while open.
  const [dayPanel, setDayPanel] = useState<string | null>(null);
  useEffect(() => {
    const on = (e: Event) => setDayPanel((e as CustomEvent<string | null>).detail);
    window.addEventListener('mc:day', on);
    return () => window.removeEventListener('mc:day', on);
  }, []);
  const showPanel = !!dayPanel && route === 'month';
  useEffect(() => { window.dispatchEvent(new CustomEvent('mc:day-shown', { detail: showPanel ? dayPanel : null })); }, [showPanel, dayPanel]);
  useEffect(() => { if (route !== 'month') setDayPanel(null); }, [route]);

  const view = useViewDate();
  const t = view.date;
  const d = t ? new Date(t + 'T00:00:00') : null;
  const label = d ? `Week ${isoWeek(t!)} · ${FULLDAY[d.getDay()]} ${d.getDate()} ${FULLMON[d.getMonth()]} ${d.getFullYear()}` : '';
  const grain = GRAIN[route];
  const pending = usePending().data?.cards.length ?? 0;
  const [help, setHelp] = useState(false);
  const shiftView = useCallback((by: -1 | 1) => { if (grain && view.ready) view.shift(grain, by); }, [grain, view]);
  const openCapture = useCallback(() => setCapture(true), []);
  const openHelp = useCallback(() => setHelp(true), []);
  useShortcuts({ shift: grain ? shiftView : undefined, capture: openCapture, help: openHelp, route });

  return <div className="planner">
    <nav className="ptabs" aria-label="Planner sections">{PTABS.map(p =>
      <a key={p.k} className="ptab" href={`#${p.k}`} aria-current={p === tab ? 'page' : undefined}><Ic name={p.icon} size="sm" />{p.label}</a>)}</nav>
    <div className="pbook">
      <div className="running-head">
        <span>{tab.label}</span>
        <span className="rh-right">{grain && view.ready ? <DateNav grain={grain} /> : <span>{label}</span>}
          <button className="mentor-toggle kbd-btn" onClick={() => setHelp(true)} aria-label="Keyboard shortcuts" title="Keyboard shortcuts (?)"><kbd>?</kbd></button>
          <button className="mentor-toggle capture-btn" id="captureBtn" onClick={() => setCapture(true)} aria-haspopup="dialog"><Ic name="plus" size="sm" /> Capture</button>
          <button className="mentor-toggle" aria-expanded={open && !showPanel} aria-controls="companion" onClick={() => { if (showPanel) { setDayPanel(null); setOpen(true); } else setOpen(o => !o); }}>
            <Ic name="sparkle" size="sm" /> Mentor <span className="count-badge" aria-label={`${pending} pending suggestions`}>{pending}</span></button>
        </span>
      </div>
      {tab.sub && <nav className={`stabs ${tab.sub.some(x => x[2]) ? 'grouped' : ''}`} aria-label={`${tab.label} pages`}>{tab.sub.map(([r, l, g], i) =>
        <Fragment key={r}>{g && g !== tab.sub![i - 1]?.[2] && <span className="stab-group" aria-hidden="true">{g}</span>}
          <a href={`#${r}`} aria-current={sub === r ? 'page' : undefined} aria-label={g ? `${l} (${g})` : undefined}>{l}</a></Fragment>)}</nav>}
      <div className={`pgrid ${open || showPanel ? 'with-comp' : ''}`}>
        <div className="pmain">{children}</div>
        {showPanel ? <DayDetails key={dayPanel} date={dayPanel!} onClose={() => setDayPanel(null)} />
          : open && <Companion ctx={tab.ctx} route={route} onHide={() => setOpen(false)} />}
      </div>
    </div>
    {capture && <CaptureDialog onClose={() => setCapture(false)} />}
    {help && <ShortcutHelp onClose={() => setHelp(false)} />}
  </div>;
}

/** Quick capture (CC-09, US-041): one field, saved to the current month's master list with only its description. */
function CaptureDialog({ onClose }: { onClose: () => void }) {
  const [text, setText] = useState('');
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);
  const { toast } = useToast();
  const refresh = useRefresh();
  async function save() {
    if (!text.trim()) { setError('Enter what needs doing.'); document.getElementById('cap-text')?.focus(); return; }
    setSaving(true);
    try {
      const r = await api.post<{ id: string; label: string }>('/capture', { description: text });
      await refresh();
      onClose();
      toast(`Captured to the ${r.label.split(' ')[0]} master list.`, 'success', { label: 'Organise', run: () => { location.hash = '#month'; } });
    } catch (e) {
      setError(e instanceof ApiError ? e.errors.description ?? e.message : 'Couldn’t capture.');
    } finally { setSaving(false); }
  }
  return <Modal title="Quick capture" onClose={onClose}
    footer={<><button className="btn btn-ghost" onClick={onClose}>Cancel</button><SubmitButton saving={saving} type="button" onClick={save}>Capture</SubmitButton></>}>
    <div className={`field ${error ? 'invalid' : ''}`}>
      <label htmlFor="cap-text">What needs doing? <span className="req" aria-hidden="true">*</span></label>
      <input id="cap-text" value={text} aria-required="true" aria-describedby="cap-msg" autoComplete="off"
        onChange={e => { setText(e.target.value); setError(''); }} onKeyDown={e => { if (e.key === 'Enter') { e.preventDefault(); save(); } }} />
      <span className="msg" id="cap-msg">{error && <><Ic name="alert" size="sm" />{error}</>}</span>
      <span className="help">Saved to this month’s master task list. Organise it later on Month.</span>
    </div>
  </Modal>;
}
