// Drag and drop on pointer events, so it works the same with a mouse, a finger or a pen (HTML5 drag and drop doesn't
// work with touch on most phones). A press that moves less than a few pixels stays a click, so items keep their
// tap/click action and keyboard users keep the dialog route. Drop targets are marked with data-drop="<target>".
import { useRef, useState } from 'react';
import type { PointerEvent as ReactPointerEvent, MouseEvent as ReactMouseEvent } from 'react';
import { createPortal } from 'react-dom';

const THRESHOLD = 6; // px before a press becomes a drag
const EDGE = 48;     // px from the canvas edge where dragging scrolls the page

interface Press<T> { item: T; label: string; x: number; y: number; id: number; el: HTMLElement; active: boolean }

const targetAt = (x: number, y: number) =>
  (document.elementFromPoint(x, y) as HTMLElement | null)?.closest<HTMLElement>('[data-drop]')?.dataset.drop ?? null;

function autoscroll(y: number) {
  const c = document.getElementById('canvas'); if (!c) return;
  const r = c.getBoundingClientRect();
  if (y < r.top + EDGE) c.scrollBy(0, -12); else if (y > r.bottom - EDGE) c.scrollBy(0, 12);
}

export function useDragDrop<T>(onDrop: (item: T, target: string) => void) {
  const press = useRef<Press<T> | null>(null);
  const justDragged = useRef(false);
  const [drag, setDrag] = useState<null | { label: string; x: number; y: number; over: string | null }>(null);

  const end = () => { press.current = null; setDrag(null); };

  /** Spread onto each draggable item. `onClick` runs only for a real click, not at the end of a drag. */
  const item = (it: T, label: string, onClick: () => void) => ({
    onPointerDown(e: ReactPointerEvent<HTMLElement>) {
      justDragged.current = false;
      if (e.button !== 0) return;
      press.current = { item: it, label, x: e.clientX, y: e.clientY, id: e.pointerId, el: e.currentTarget, active: false };
    },
    onPointerMove(e: ReactPointerEvent<HTMLElement>) {
      const p = press.current; if (!p || p.id !== e.pointerId) return;
      if (e.buttons === 0) { end(); return; } // released somewhere we didn't hear about: never drag on hover
      if (!p.active) {
        if (Math.hypot(e.clientX - p.x, e.clientY - p.y) < THRESHOLD) return;
        p.active = true;
        try { p.el.setPointerCapture(e.pointerId); } catch { /* pointer already gone; moves still arrive while over the item */ }
      }
      autoscroll(e.clientY);
      setDrag({ label: p.label, x: e.clientX, y: e.clientY, over: targetAt(e.clientX, e.clientY) });
    },
    onPointerUp(e: ReactPointerEvent<HTMLElement>) {
      const p = press.current; end();
      if (!p?.active) return;
      justDragged.current = true;
      const target = targetAt(e.clientX, e.clientY);
      if (target != null) onDrop(p.item, target);
    },
    onPointerCancel: end,
    onClick(e: ReactMouseEvent<HTMLElement>) {
      if (justDragged.current) { justDragged.current = false; e.preventDefault(); return; }
      onClick();
    },
    'data-dragging': drag && press.current?.item === it ? 'true' : undefined
  });

  /** Spread onto each drop target. */
  const target = (name: string) => ({ 'data-drop': name, 'data-over': drag?.over === name ? 'true' : undefined });

  /** The label that follows the pointer while dragging; render it once. */
  const ghost = drag ? createPortal(<div className="dnd-ghost" style={{ left: drag.x, top: drag.y }} aria-hidden="true">{drag.label}</div>, document.body) : null;

  return { dragging: !!drag, item, target, ghost };
}
