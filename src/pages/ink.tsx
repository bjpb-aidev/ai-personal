// Handwritten page (planner gap): one ruled page per day to write or sketch on with a pen, finger or mouse.
// Strokes are vectors in page units (1000 wide), so the page stays sharp at any size. Saved automatically; past days are view-only.
import { useCallback, useEffect, useRef, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Ic } from '../ui/icons.tsx';
import { ErrorState, PageHeader, Skeleton } from '../ui/components.tsx';
import { Modal, useToast } from '../ui/feedback.tsx';
import { api } from '../lib/api.ts';
import { usePlanMe } from '../lib/viewdate.tsx';
import { longDate } from '../../shared/dates.ts';

type Point = [number, number, number];
interface Stroke { color: string; width: number; points: Point[] }
const W = 1000, H = 1414, LINE = 46, MARGIN = 90, GRID = 40;
export type { Stroke };
const INKS: [string, string][] = [['#18201D', 'Black'], ['#1E4D45', 'Spruce'], ['#A8261D', 'Red'], ['#2F6690', 'Blue']];
const WIDTHS: [number, string][] = [[2, 'Fine'], [3.5, 'Medium'], [6, 'Bold']];

function drawStroke(ctx: CanvasRenderingContext2D, s: Stroke, scale: number) {
  const p = s.points;
  if (!p.length) return;
  ctx.strokeStyle = s.color; ctx.fillStyle = s.color; ctx.lineCap = 'round'; ctx.lineJoin = 'round';
  if (p.length === 1) { ctx.beginPath(); ctx.arc(p[0][0] * scale, p[0][1] * scale, (s.width * scale) / 2, 0, Math.PI * 2); ctx.fill(); return; }
  for (let i = 1; i < p.length; i++) {
    const [x0, y0, p0] = p[i - 1], [x1, y1, p1] = p[i];
    ctx.lineWidth = Math.max(0.6, s.width * scale * (0.55 + ((p0 + p1) / 2) * 0.9));
    ctx.beginPath(); ctx.moveTo(x0 * scale, y0 * scale); ctx.lineTo(x1 * scale, y1 * scale); ctx.stroke();
  }
}
/** Distance from point to segment, for the stroke eraser. */
function near(px: number, py: number, s: Stroke, r: number) {
  for (let i = 0; i < s.points.length; i++) {
    const [ax, ay] = s.points[i], [bx, by] = s.points[Math.min(i + 1, s.points.length - 1)];
    const dx = bx - ax, dy = by - ay, len = dx * dx + dy * dy;
    const t = len ? Math.max(0, Math.min(1, ((px - ax) * dx + (py - ay) * dy) / len)) : 0;
    if (Math.hypot(px - (ax + t * dx), py - (ay + t * dy)) <= r + s.width) return true;
  }
  return false;
}

export function InkPage() {
  const me = usePlanMe();
  const qc = useQueryClient();
  const date = me.data?.today;
  const q = useQuery<{ strokes: Stroke[]; savedAt: string | null }>({ queryKey: ['ink', date], queryFn: () => api.get(`/days/${date}/ink`), enabled: !!date });
  const head = date ? <PageHeader back={['#today', 'Day page']} eyebrow="Handwritten page" title={longDate(date)} /> : null;
  if (!date || q.isLoading) return <>{head}<Skeleton /></>;
  if (q.isError || !q.data) return <>{head}<ErrorState what="the handwritten page" retry={() => q.refetch()} /></>;
  return <>{head}<InkCanvas key={date} initial={q.data.strokes} readOnly={date < me.data!.realToday} paper="Lined" label={`Handwritten page for ${longDate(date)}`}
    onSave={async strokes => { await api.put(`/days/${date}/ink`, { strokes }); qc.invalidateQueries({ queryKey: ['ink', date] }); }} /></>;
}

export type Paper = 'Lined' | 'Grid' | 'Dotted' | 'Blank';

// ---------- Sketch box: a drawing between the lines of a notebook page (owner request, 2 Dec 2026) ----------
/** Box height in sketch units (the box is 1000 units wide). Matches the server's limits. */
export const SKETCH_MIN = 120, SKETCH_MAX = 20_000, SKETCH_DEFAULT = 400;
const GROW = 240;
const lowest = (ss: Stroke[]) => ss.reduce((m, s) => s.points.reduce((n, p) => Math.max(n, p[1]), m), 0);

/**
 * A sketch box in a page's flow. It shows its tools while it's selected, grows when you draw near its bottom edge,
 * and its outer height is a whole number of the page's lines so the text below stays on the lines.
 */
export function SketchBox({ strokes, height, label, active, onActivate, onChange, onRemove }: {
  strokes: Stroke[]; height: number; label: string; active: boolean; onActivate: () => void;
  onChange: (strokes: Stroke[], height: number) => void; onRemove: () => void;
}) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const wrap = useRef<HTMLDivElement>(null);
  const [redo, setRedo] = useState<Stroke[]>([]);
  const [color, setColor] = useState(INKS[0][0]);
  const [width, setWidth] = useState(WIDTHS[1][0]);
  const [tool, setTool] = useState<'pen' | 'eraser'>('pen');
  const [box, setBox] = useState({ w: 0, h: 0 });
  const live = useRef<Stroke | null>(null);
  const scale = useRef(1);

  // Fit the box to the page width; round its height up to whole lines of the paper.
  useEffect(() => {
    const resize = () => {
      const w = wrap.current; if (!w) return;
      const css = w.clientWidth; scale.current = css / W;
      const line = parseFloat(getComputedStyle(w).getPropertyValue('--line')) || 30;
      setBox({ w: css, h: Math.ceil((height * scale.current) / line) * line });
    };
    resize();
    const ro = new ResizeObserver(resize); if (wrap.current) ro.observe(wrap.current);
    return () => ro.disconnect();
  }, [height]);

  const redraw = useCallback(() => {
    const c = canvas.current; if (!c || !box.w) return;
    const dpr = window.devicePixelRatio || 1;
    c.style.width = `${box.w}px`; c.style.height = `${box.h}px`; c.width = Math.round(box.w * dpr); c.height = Math.round(box.h * dpr);
    const ctx = c.getContext('2d')!; ctx.setTransform(dpr, 0, 0, dpr, 0, 0); ctx.clearRect(0, 0, box.w, box.h);
    for (const st of strokes) drawStroke(ctx, st, scale.current);
    if (live.current) drawStroke(ctx, live.current, scale.current);
  }, [strokes, box]);
  useEffect(() => { redraw(); }, [redraw]);

  /** Save strokes; draw near the bottom and the box grows. */
  const commit = (next: Stroke[]) => {
    const low = lowest(next);
    onChange(next, low > height - 60 ? Math.min(SKETCH_MAX, Math.ceil((low + GROW) / 10) * 10) : height);
  };
  const pos = (e: React.PointerEvent): Point => {
    const r = canvas.current!.getBoundingClientRect(), s = scale.current;
    return [Math.round(((e.clientX - r.left) / s) * 10) / 10, Math.round(((e.clientY - r.top) / s) * 10) / 10, e.pointerType === 'pen' ? (e.pressure || 0.5) : 0.5];
  };
  function down(e: React.PointerEvent) {
    if (e.button > 0) return;
    onActivate();
    canvas.current!.setPointerCapture(e.pointerId);
    if (tool === 'eraser') { erase(e); return; }
    live.current = { color, width, points: [pos(e)] }; redraw();
  }
  function move(e: React.PointerEvent) {
    if (!(e.buttons & 1)) return;
    if (tool === 'eraser') { erase(e); return; }
    if (!live.current) return;
    const events = (e.nativeEvent as PointerEvent).getCoalescedEvents?.() ?? [e.nativeEvent];
    for (const ev of events) live.current.points.push(pos(ev as unknown as React.PointerEvent));
    redraw();
  }
  function up() {
    if (!live.current) return;
    const s = live.current; live.current = null;
    setRedo([]); commit([...strokes, s]);
  }
  function erase(e: React.PointerEvent) {
    const [x, y] = pos(e);
    const keep = strokes.filter(s => !near(x, y, s, 10));
    if (keep.length !== strokes.length) { setRedo([]); commit(keep); }
  }
  const undo = () => { if (!strokes.length) return; setRedo(r => [...r, strokes[strokes.length - 1]]); onChange(strokes.slice(0, -1), height); };
  const redoOne = () => { if (!redo.length) return; const s = redo[redo.length - 1]; setRedo(r => r.slice(0, -1)); commit([...strokes, s]); };
  const shortest = Math.max(SKETCH_MIN, Math.ceil((lowest(strokes) + 20) / 10) * 10);
  const onKey = (e: React.KeyboardEvent) => {
    if (!(e.ctrlKey || e.metaKey)) return;
    if (e.key.toLowerCase() === 'z' && !e.shiftKey) { e.preventDefault(); undo(); }
    if (e.key.toLowerCase() === 'y' || (e.key.toLowerCase() === 'z' && e.shiftKey)) { e.preventDefault(); redoOne(); }
  };

  return <div ref={wrap} className={`sketch ${active ? 'active' : ''}`} role="group" aria-label={label} tabIndex={0} onFocus={onActivate} onKeyDown={onKey}>
    {active && <div className="sketch-tools" role="toolbar" aria-label="Pen tools">
      <span className="tabs-filter" role="group" aria-label="Tool">
        <button type="button" aria-pressed={tool === 'pen'} onClick={() => setTool('pen')}><Ic name="edit" size="sm" /> Pen</button>
        <button type="button" aria-pressed={tool === 'eraser'} onClick={() => setTool('eraser')}><Ic name="x" size="sm" /> Eraser</button></span>
      <span className="ink-swatches" role="group" aria-label="Ink colour">{INKS.map(([c, n]) =>
        <button key={c} type="button" className="ink-swatch" style={{ background: c }} aria-label={`${n} ink`} aria-pressed={color === c && tool === 'pen'} onClick={() => { setColor(c); setTool('pen'); }} />)}</span>
      <span className="tabs-filter" role="group" aria-label="Pen width">{WIDTHS.map(([w, n]) =>
        <button key={n} type="button" aria-pressed={width === w} onClick={() => { setWidth(w); setTool('pen'); }}>{n}</button>)}</span>
      <button type="button" className="btn btn-ghost sm" onClick={undo} disabled={!strokes.length} aria-label="Undo stroke (Ctrl+Z)">Undo</button>
      <button type="button" className="btn btn-ghost sm" onClick={redoOne} disabled={!redo.length} aria-label="Redo stroke (Ctrl+Y)">Redo</button>
      <span className="tabs-filter" role="group" aria-label="Drawing height">
        <button type="button" onClick={() => onChange(strokes, Math.max(shortest, height - GROW))} disabled={height <= shortest}>Shorter</button>
        <button type="button" onClick={() => onChange(strokes, Math.min(SKETCH_MAX, height + GROW))}>Taller</button></span>
      <button type="button" className="btn btn-ghost sm" onClick={onRemove}><Ic name="x" size="sm" /> Remove drawing</button>
    </div>}
    <canvas ref={canvas} className={`sketch-canvas ${tool}`} role="img" aria-label={`${label}, ${strokes.length} strokes`}
      style={{ height: box.h || undefined }} onPointerDown={down} onPointerMove={move} onPointerUp={up} onPointerCancel={up} />
  </div>;
}

/** Paper under the ink, in page units. */
function drawPaper(ctx: CanvasRenderingContext2D, paper: Paper, s: number, line: string) {
  ctx.strokeStyle = line; ctx.fillStyle = line; ctx.lineWidth = 1;
  if (paper === 'Lined') {
    for (let y = LINE * 2; y < H; y += LINE) { ctx.beginPath(); ctx.moveTo(0, y * s); ctx.lineTo(W * s, y * s); ctx.stroke(); }
    ctx.strokeStyle = 'rgba(168,38,29,0.25)'; ctx.beginPath(); ctx.moveTo(MARGIN * s, 0); ctx.lineTo(MARGIN * s, H * s); ctx.stroke();
  } else if (paper === 'Grid') {
    for (let y = GRID; y < H; y += GRID) { ctx.beginPath(); ctx.moveTo(0, y * s); ctx.lineTo(W * s, y * s); ctx.stroke(); }
    for (let x = GRID; x < W; x += GRID) { ctx.beginPath(); ctx.moveTo(x * s, 0); ctx.lineTo(x * s, H * s); ctx.stroke(); }
  } else if (paper === 'Dotted') {
    const r = Math.max(0.8, 1.6 * s);
    for (let y = GRID; y < H; y += GRID) for (let x = GRID; x < W; x += GRID) { ctx.beginPath(); ctx.arc(x * s, y * s, r, 0, Math.PI * 2); ctx.fill(); }
  }
}

/** A page to write or draw on. The caller decides where it is saved (day page, notebook draft page). */
export function InkCanvas({ initial, readOnly, paper, label, onSave }: { initial: Stroke[]; readOnly: boolean; paper: Paper; label: string; onSave: (strokes: Stroke[]) => Promise<void> }) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const wrap = useRef<HTMLDivElement>(null);
  const [strokes, setStrokes] = useState<Stroke[]>(initial);
  const [redo, setRedo] = useState<Stroke[]>([]);
  const [color, setColor] = useState(INKS[0][0]);
  const [width, setWidth] = useState(WIDTHS[1][0]);
  const [tool, setTool] = useState<'pen' | 'eraser'>('pen');
  const [status, setStatus] = useState<'saved' | 'saving' | 'unsaved' | 'error'>('saved');
  const [confirm, setConfirm] = useState(false);
  const live = useRef<Stroke | null>(null);
  const scale = useRef(1);
  const timer = useRef<number | undefined>(undefined);
  const { toast } = useToast();

  const redraw = useCallback(() => {
    const c = canvas.current; if (!c) return;
    const ctx = c.getContext('2d')!; const dpr = window.devicePixelRatio || 1; const s = scale.current;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0); ctx.clearRect(0, 0, W * s, H * s);
    drawPaper(ctx, paper, s, getComputedStyle(c).getPropertyValue('--divider').trim() || '#E0E2DD');
    for (const st of strokes) drawStroke(ctx, st, s);
    if (live.current) drawStroke(ctx, live.current, s);
  }, [strokes, paper]);

  // Size the canvas to its container (sharp on high-DPI screens)
  useEffect(() => {
    const resize = () => {
      const c = canvas.current, w = wrap.current; if (!c || !w) return;
      const css = w.clientWidth; scale.current = css / W; const dpr = window.devicePixelRatio || 1;
      c.style.width = `${css}px`; c.style.height = `${H * scale.current}px`; c.width = Math.round(css * dpr); c.height = Math.round(H * scale.current * dpr);
      redraw();
    };
    resize();
    const ro = new ResizeObserver(resize); if (wrap.current) ro.observe(wrap.current);
    return () => ro.disconnect();
  }, [redraw]);
  useEffect(() => { redraw(); }, [redraw]);

  const save = useCallback((next: Stroke[]) => {
    if (readOnly) return;
    setStatus('unsaved'); window.clearTimeout(timer.current);
    timer.current = window.setTimeout(async () => {
      setStatus('saving');
      try { await onSave(next); setStatus('saved'); }
      catch (e) { setStatus('error'); toast(e instanceof Error ? e.message : 'Couldn’t save the page.', 'error'); }
    }, 1200);
  }, [onSave, readOnly, toast]);
  useEffect(() => () => window.clearTimeout(timer.current), []);
  const commit = (next: Stroke[]) => { setStrokes(next); save(next); };

  const pos = (e: React.PointerEvent): Point => {
    const r = canvas.current!.getBoundingClientRect(), s = scale.current;
    return [Math.round(((e.clientX - r.left) / s) * 10) / 10, Math.round(((e.clientY - r.top) / s) * 10) / 10, e.pointerType === 'pen' ? (e.pressure || 0.5) : 0.5];
  };
  function down(e: React.PointerEvent) {
    if (readOnly || e.button > 0) return;
    canvas.current!.setPointerCapture(e.pointerId);
    if (tool === 'eraser') { erase(e); return; }
    live.current = { color, width, points: [pos(e)] }; redraw();
  }
  function move(e: React.PointerEvent) {
    if (readOnly || !(e.buttons & 1)) return;
    if (tool === 'eraser') { erase(e); return; }
    if (!live.current) return;
    const events = (e.nativeEvent as PointerEvent).getCoalescedEvents?.() ?? [e.nativeEvent];
    for (const ev of events) live.current.points.push(pos(ev as unknown as React.PointerEvent));
    redraw();
  }
  function up() {
    if (!live.current) return;
    const s = live.current; live.current = null;
    setRedo([]); commit([...strokes, s]);
  }
  function erase(e: React.PointerEvent) {
    const [x, y] = pos(e);
    const keep = strokes.filter(s => !near(x, y, s, 10));
    if (keep.length !== strokes.length) { setRedo([]); commit(keep); }
  }
  const undo = () => { if (!strokes.length) return; setRedo(r => [...r, strokes[strokes.length - 1]]); commit(strokes.slice(0, -1)); };
  const redoOne = () => { if (!redo.length) return; const s = redo[redo.length - 1]; setRedo(r => r.slice(0, -1)); commit([...strokes, s]); };
  useEffect(() => {
    if (readOnly) return;
    const onKey = (e: KeyboardEvent) => {
      if (!(e.ctrlKey || e.metaKey) || (e.target as HTMLElement).closest('input, textarea')) return;
      if (e.key.toLowerCase() === 'z' && !e.shiftKey) { e.preventDefault(); undo(); }
      if (e.key.toLowerCase() === 'y' || (e.key.toLowerCase() === 'z' && e.shiftKey)) { e.preventDefault(); redoOne(); }
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  });

  return <section className="card">
    {!readOnly && <div className="toolbar ink-tools" role="toolbar" aria-label="Pen tools">
      <span className="tabs-filter" role="group" aria-label="Tool">
        <button type="button" aria-pressed={tool === 'pen'} onClick={() => setTool('pen')}><Ic name="edit" size="sm" /> Pen</button>
        <button type="button" aria-pressed={tool === 'eraser'} onClick={() => setTool('eraser')}><Ic name="x" size="sm" /> Eraser</button></span>
      <span className="ink-swatches" role="group" aria-label="Ink colour">{INKS.map(([c, n]) =>
        <button key={c} type="button" className="ink-swatch" style={{ background: c }} aria-label={`${n} ink`} aria-pressed={color === c && tool === 'pen'} onClick={() => { setColor(c); setTool('pen'); }} />)}</span>
      <span className="tabs-filter" role="group" aria-label="Pen width">{WIDTHS.map(([w, n]) =>
        <button key={n} type="button" aria-pressed={width === w} onClick={() => { setWidth(w); setTool('pen'); }}>{n}</button>)}</span>
      <button className="btn btn-ghost sm" onClick={undo} disabled={!strokes.length} aria-label="Undo (Ctrl+Z)">Undo</button>
      <button className="btn btn-ghost sm" onClick={redoOne} disabled={!redo.length} aria-label="Redo (Ctrl+Y)">Redo</button>
      <button className="btn btn-ghost sm" onClick={() => setConfirm(true)} disabled={!strokes.length}>Clear page</button>
      <span className="count" aria-live="polite">{status === 'saved' ? 'Saved' : status === 'saving' ? 'Saving…' : status === 'error' ? 'Not saved' : 'Unsaved changes'}</span>
    </div>}
    {readOnly && <div className="toolbar"><span className="meta"><Ic name="clock" size="sm" /> A past day’s page is view-only.</span></div>}
    <div ref={wrap} className="ink-wrap">
      <canvas ref={canvas} className={`ink-canvas ${readOnly ? '' : tool}`} role="img" aria-label={`${label}, ${strokes.length} strokes`}
        onPointerDown={down} onPointerMove={move} onPointerUp={up} onPointerCancel={up} />
    </div>
    <p className="meta" style={{ padding: '8px 16px 12px' }}>Write with a pen, finger or mouse. A pen’s pressure changes the line weight. The page saves itself as you write.</p>
    {confirm && <Modal title="Clear this page?" onClose={() => setConfirm(false)} initialFocus="[data-safe]"
      footer={<><button className="btn btn-primary" data-safe onClick={() => setConfirm(false)}>Keep writing</button>
        <button className="btn btn-warning" onClick={() => { setRedo(strokes.slice().reverse()); commit([]); setConfirm(false); }}>Clear page</button></>}>
      <p>Everything written on this day’s page is removed. Straight afterwards, Redo brings strokes back one at a time.</p></Modal>}
  </section>;
}
