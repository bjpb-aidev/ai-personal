// SCR-004 Calendar — week grid 06:00–21:00 (F15). Drag to move, drag the bottom edge to resize, keyboard moves, click an empty
// slot to create, click an entry to edit; 30-minute steps; Undo in the toast (US-018). Native entries are never written to external calendars.
import { useRef } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import type { KeyboardEvent as ReactKeyboardEvent, PointerEvent as ReactPointerEvent } from 'react';
import { Ic } from '../ui/icons.tsx';
import { Card, ErrorState, PageHeader, Pill, Skeleton } from '../ui/components.tsx';
import { useToast } from '../ui/feedback.tsx';
import { api } from '../lib/api.ts';
import { useCalendar, useExternal, useRefresh, useRetrieveOnOpen } from '../lib/queries.ts';
import { usePlanMe } from '../lib/viewdate.tsx';
import { Freshness, srcShort } from './external.tsx';
import { href, useRouter } from '../lib/router.tsx';
import type { CalendarEntry, ExternalEvent } from '../../shared/domain.ts';
import { DAYS, addDays, fromMin, shortDate, toMin, weekRange } from '../../shared/dates.ts';

const START = 6 * 60, END = 21 * 60, H = 40; // 40px per hour
const px = (min: number) => ((min - START) / 60) * H;

/** Side-by-side lanes for overlapping entries in one day column, so no entry hides another. */
function lanes(day: { id: string; start: string; end: string }[]) {
  const sorted = [...day].sort((a, b) => a.start.localeCompare(b.start) || b.end.localeCompare(a.end));
  const out = new Map<string, { lane: number; of: number }>();
  let cluster: { id: string }[] = [], laneEnds: string[] = [], clusterEnd = '';
  const flush = () => { cluster.forEach(e => out.set(e.id, { lane: out.get(e.id)!.lane, of: laneEnds.length })); cluster = []; laneEnds = []; };
  for (const e of sorted) {
    if (cluster.length && e.start >= clusterEnd) flush();
    let lane = laneEnds.findIndex(end => end <= e.start);
    if (lane === -1) { lane = laneEnds.length; laneEnds.push(e.end); } else laneEnds[lane] = e.end;
    out.set(e.id, { lane, of: 1 });
    cluster.push(e);
    clusterEnd = cluster.length === 1 ? e.end : (e.end > clusterEnd ? e.end : clusterEnd);
  }
  flush();
  return out;
}

interface Drag { el: HTMLElement; e: CalendarEntry; resize: boolean; x0: number; y0: number; left0: number; colW: number; day0: number; day: number; s: number; en: number; moved: boolean }

export function CalendarPage() {
  const me = usePlanMe();
  const ws = me.data?.weekStart;
  const days = ws ? Array.from({ length: 7 }, (_, i) => addDays(ws, i)) : [];
  const cal = useCalendar(ws, ws ? addDays(ws, 6) : undefined);
  const refresh = useRefresh();
  const { toast } = useToast();
  const { navigate } = useRouter();
  const drag = useRef<Drag | null>(null);
  const qc = useQueryClient();
  const ext = useExternal(ws, ws ? addDays(ws, 6) : undefined);
  useRetrieveOnOpen();

  if (me.isLoading || cal.isLoading) return <Skeleton />;
  if (!ws || cal.isError) return <ErrorState what="the calendar" retry={() => cal.refetch()} />;
  const entries = cal.data ?? [];
  const external = (ext.data ?? []).filter(e => !e.allDay);
  const allDay = (ext.data ?? []).filter(e => e.allDay);
  const overlapCount = entries.filter(e => e.overlaps).length + external.filter(e => e.overlaps).length;

  async function commit(e: CalendarEntry, date: string, s: number, en: number, how: 'moved' | 'resized') {
    const prev = { date: e.date, start: e.start, end: e.end };
    const next = { date, start: fromMin(s), end: fromMin(en) };
    if (prev.date === next.date && prev.start === next.start && prev.end === next.end) return;
    // Optimistic update; rolled back by the refresh if the save fails.
    qc.setQueryData<CalendarEntry[]>(['calendar', ws, addDays(ws!, 6)], xs => xs?.map(x => x.id === e.id ? { ...x, ...next } : x));
    try {
      const r = await api.put<{ overlaps: string[] }>(`/calendar/${e.id}`, { how, ...next });
      await refresh();
      const undo = { label: 'Undo', run: async () => { await api.put(`/calendar/${e.id}`, { how: 'restored', ...prev }); await refresh(); toast('Change undone.', 'info'); } };
      if (r.overlaps.length) toast(`${how === 'moved' ? 'Moved' : 'Resized'}. It now overlaps “${r.overlaps[0]}”.`, 'warning', undo);
      else toast(`“${e.title}” ${how} to ${shortDate(date)} ${next.start}–${next.end}.`, 'success', undo);
    } catch {
      await refresh(); // roll back the optimistic position
      toast('Couldn’t save that change. The entry is back where it was.', 'error');
    }
  }

  function onPointerDown(ev: ReactPointerEvent<HTMLDivElement>) {
    if (ev.button !== 0) return;
    const target = ev.target as HTMLElement;
    if (target.closest('.ev.ext')) { toast('External events are read-only. Change them in Google Calendar or Outlook.', 'info'); return; }
    const el = target.closest<HTMLElement>('.ev.edit');
    const grid = ev.currentTarget;
    const cols = [...grid.querySelectorAll<HTMLElement>('.day')];
    const r0 = cols[0].getBoundingClientRect();
    if (!el) {
      const col = target.closest<HTMLElement>('.day');
      if (!col) return;
      const y = ev.clientY - col.getBoundingClientRect().top;
      const m = Math.max(START, Math.min(END - 60, START + Math.floor(y / (H / 2)) * 30));
      navigate(href('new-entry', { date: col.dataset.date, s: fromMin(m), e: fromMin(Math.min(END, m + 60)) }));
      return;
    }
    const e = entries.find(x => x.id === el.dataset.ev)!;
    drag.current = { el, e, resize: !!target.closest('[data-rz]'), x0: ev.clientX, y0: ev.clientY, left0: r0.left, colW: r0.width, day0: days.indexOf(e.date), day: days.indexOf(e.date), s: toMin(e.start), en: toMin(e.end), moved: false };
    el.setPointerCapture(ev.pointerId);
    ev.preventDefault();
  }
  function onPointerMove(ev: ReactPointerEvent<HTMLDivElement>) {
    const g = drag.current; if (!g) return;
    const dy = ev.clientY - g.y0, dx = ev.clientX - g.x0;
    if (!g.moved && Math.abs(dx) < 4 && Math.abs(dy) < 4) return;
    g.moved = true; g.el.classList.add('dragging');
    const step = Math.round(dy / (H / 2)) * 30;
    const s0 = toMin(g.e.start), e0 = toMin(g.e.end), dur = e0 - s0;
    const label = g.el.querySelector('.evt')!;
    if (g.resize) {
      g.en = Math.min(END, Math.max(s0 + 30, e0 + step));
      g.el.style.height = `${((g.en - s0) / 60) * H - 2}px`; label.textContent = `${g.e.start}–${fromMin(g.en)}`;
      return;
    }
    g.s = Math.min(END - dur, Math.max(START, s0 + step)); g.en = g.s + dur;
    g.day = Math.max(0, Math.min(6, Math.floor((ev.clientX - g.left0) / g.colW)));
    g.el.style.transform = `translateX(${(g.day - g.day0) * g.colW}px)`;
    g.el.style.top = `${px(g.s)}px`; label.textContent = `${DAYS[new Date(days[g.day] + 'T00:00:00').getDay()]} · ${fromMin(g.s)}–${fromMin(g.en)}`;
  }
  function onPointerUp() {
    const g = drag.current; drag.current = null; if (!g) return;
    // Hand the position back to React: clear the drag-time inline styles before re-rendering.
    g.el.classList.remove('dragging'); g.el.style.transform = '';
    g.el.style.top = `${px(toMin(g.e.start))}px`; g.el.style.height = `${((toMin(g.e.end) - toMin(g.e.start)) / 60) * H - 2}px`;
    g.el.querySelector('.evt')!.textContent = `${g.e.start}–${g.e.end}`;
    if (!g.moved) { navigate(href('edit-entry', { id: g.e.id })); return; }
    if (g.resize) commit(g.e, g.e.date, toMin(g.e.start), g.en, 'resized'); else commit(g.e, days[g.day], g.s, g.en, 'moved');
  }
  /** Keyboard equivalents (US-018-AC05): ↑/↓ 30 minutes, ←/→ one day, Shift+↑/↓ end time, Enter edits. */
  function onKey(ev: ReactKeyboardEvent<HTMLDivElement>, e: CalendarEntry) {
    const s = toMin(e.start), en = toMin(e.end), dur = en - s, i = days.indexOf(e.date);
    if (ev.key === 'Enter' || ev.key === ' ') { ev.preventDefault(); navigate(href('edit-entry', { id: e.id })); return; }
    const moves: Record<string, () => void> = {
      ArrowUp: () => ev.shiftKey ? commit(e, e.date, s, Math.max(s + 30, en - 30), 'resized') : commit(e, e.date, Math.max(START, s - 30), Math.max(START, s - 30) + dur, 'moved'),
      ArrowDown: () => ev.shiftKey ? commit(e, e.date, s, Math.min(END, en + 30), 'resized') : commit(e, e.date, Math.min(END - dur, s + 30), Math.min(END - dur, s + 30) + dur, 'moved'),
      ArrowLeft: () => i > 0 && commit(e, days[i - 1], s, en, 'moved'),
      ArrowRight: () => i < 6 && commit(e, days[i + 1], s, en, 'moved')
    };
    if (moves[ev.key]) { ev.preventDefault(); moves[ev.key](); }
  }

  return <>
    <PageHeader back={['#week', 'Weekly Compass']} eyebrow="Calendar" title={weekRange(ws)}
      sub="Drag your entries to move them, drag the bottom edge to change the end time, or click an empty slot to add one. Time you protect here doesn’t block your Google Calendar or Outlook, so colleagues can still book it there."
      actions={<><a className="btn btn-outline" href="#connections"><Ic name="link" size="sm" /> Connections</a><a className="btn btn-primary" href="#new-entry"><Ic name="plus" size="sm" /> Add calendar entry</a></>} />
    <Freshness />
    <div className="legend">
      <span><i className="sw" style={{ background: 'var(--badge-violet-bg)' }} />Big Rock</span>
      <span><i className="sw" style={{ background: 'var(--badge-info-bg)' }} />Other My Compass entry</span>
      <span><i className="sw" style={{ background: 'repeating-linear-gradient(135deg,var(--color-surface) 0 3px,var(--surface-hover) 3px 6px)' }} />Google Calendar / Outlook (read-only)</span>
      {overlapCount ? <span><Pill kind="warning">{`Overlapping entries: ${overlapCount}`}</Pill> marked with an amber edge</span> : <span><Pill kind="success">No overlaps</Pill></span>}
    </div>
    <Card title="Week" icon="calendar" raw>
      <div className="week-wrap">
        <div className="week" aria-label={`Week of ${weekRange(ws)}`} onPointerDown={onPointerDown} onPointerMove={onPointerMove} onPointerUp={onPointerUp}
          onPointerCancel={() => { drag.current = null; refresh(); }}>
          <div className="dh" aria-hidden="true" />
          {days.map(d => <div key={d} className={`dh ${d === me.data?.realToday ? 'today' : ''}`}>{DAYS[new Date(d + 'T00:00:00').getDay()]} {Number(d.slice(8))}{d === me.data?.realToday ? ' · Today' : ''}
            {allDay.filter(e => e.date <= d && d < addDays(e.date, 1)).map(e => <span key={e.id} className="chip" style={{ display: 'flex', marginTop: 4, fontWeight: 500 }} title={`${e.source} · read-only`}>{e.title} · {srcShort(e.source)}</span>)}</div>)}
          <div className="hours" style={{ height: ((END - START) / 60) * H }}>{Array.from({ length: (END - START) / 60 }, (_, i) =>
            <span key={i} style={{ top: i * H }}>{String(6 + i).padStart(2, '0')}:00</span>)}</div>
          {days.map((d, i) => <div key={d} className="day" data-i={i} data-date={d} style={{ height: ((END - START) / 60) * H }} title="Click an empty slot to add an entry">
            {(() => { const dayEntries = entries.filter(e => e.date === d); const dayExt = external.filter(e => e.date === d); const lay = lanes([...dayEntries, ...dayExt]);
              const extBlocks = dayExt.map(e => <ExtBlock key={e.id} e={e} lane={lay.get(e.id)!} />);
              return [...extBlocks, ...dayEntries.map(e => {
              const s = Math.max(START, toMin(e.start)), en = Math.min(END, toMin(e.end));
              if (en <= START || s >= END) return null;
              const { lane, of } = lay.get(e.id)!;
              const pos = of > 1 ? { left: `calc(${(lane / of) * 100}% + 2px)`, right: 'auto', width: `calc(${100 / of}% - 4px)` } : {};
              return <div key={e.id} className={`ev edit ${e.category === 'Big Rock' ? 'bigrock' : 'native'} ${e.overlaps ? 'conflict' : ''}`} data-ev={e.id} tabIndex={0} role="button"
                aria-label={`${e.title}, ${shortDate(e.date)} ${e.start} to ${e.end}${e.overlaps ? ', overlaps another commitment' : ''}. Drag to move, drag the bottom edge to resize, or press Enter to edit. Arrow keys move it; Shift plus Up or Down changes the end time.`}
                onKeyDown={ev => onKey(ev, e)} style={{ top: px(s), height: ((en - s) / 60) * H - 2, ...pos }}>
                <b>{e.title}</b><span className="evt">{`${e.start}–${e.end}`}</span><span className="rz" data-rz aria-hidden="true" /></div>;
            })]; })()}</div>)}
        </div>
      </div>
      <p className="meta" style={{ padding: '8px 16px 12px' }}>Times snap to 30 minutes between 06:00 and 21:00. Dragging works best with a mouse or trackpad; on touch screens you can tap an entry to edit it.</p>
    </Card>
  </>;
}

/** A read-only external event: hatched, with its source; can't be dragged, resized or edited (US-020-AC03, AC04). */
function ExtBlock({ e, lane }: { e: ExternalEvent; lane: { lane: number; of: number } }) {
  const s = Math.max(START, toMin(e.start)), en = Math.min(END, toMin(e.end));
  if (en <= START || s >= END) return null;
  const pos = lane.of > 1 ? { left: `calc(${(lane.lane / lane.of) * 100}% + 2px)`, right: 'auto', width: `calc(${100 / lane.of}% - 4px)` } : {};
  return <div className={`ev ext ${e.overlaps ? 'conflict' : ''}`} style={{ top: px(s), height: ((en - s) / 60) * H - 2, ...pos }}
    title={`${e.title} — ${e.source}, read-only`} aria-label={`${e.title}, ${e.start} to ${e.end}, ${e.source}, read-only${e.overlaps ? ', overlaps another commitment' : ''}`}>
    <b>{e.title}</b>{srcShort(e.source)} · read-only</div>;
}
