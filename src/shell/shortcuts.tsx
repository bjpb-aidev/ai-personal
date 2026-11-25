// Keyboard shortcuts in the planner (owner request, 25 Nov 2026). Single keys, no modifiers, and never while typing,
// inside a dialog, or where arrow keys already move something (the month grid, calendar entries, the handwritten page).
import { useEffect } from 'react';
import { Modal } from '../ui/feedback.tsx';
import { QUICK_TASK_ID, requestQuickTaskFocus } from '../pages/todayLayout.tsx';

export const SHORTCUTS: [string, string][] = [
  ['T', 'Today'], ['W', 'Week'], ['M', 'Month'],
  ['← / →', 'Previous / next day, week or month'],
  ['N', 'New task (quick add on Today)'], ['C', 'Quick capture'], ['/', 'Search everything'], ['?', 'Show these shortcuts']
];

const typing = (t: EventTarget | null) => t instanceof HTMLElement && !!t.closest('input, textarea, select, [contenteditable=""], [contenteditable="true"]');
const arrowsTaken = (t: EventTarget | null) => t instanceof HTMLElement && !!t.closest('[role="grid"], .ev, canvas, .matrix, .unplaced, [role="slider"], [role="listbox"], [role="menu"]');

export function useShortcuts({ shift, capture, help, route }: { shift?: (by: -1 | 1) => void; capture: () => void; help: () => void; route: string }) {
  useEffect(() => {
    const on = (e: KeyboardEvent) => {
      if (e.defaultPrevented || e.ctrlKey || e.metaKey || e.altKey || e.isComposing) return;
      if (typing(e.target) || document.querySelector('[role="dialog"], [aria-modal="true"]')) return;
      const k = e.key;
      if ((k === 'ArrowLeft' || k === 'ArrowRight') && !e.shiftKey) {
        if (!shift || arrowsTaken(e.target)) return;
        e.preventDefault(); shift(k === 'ArrowLeft' ? -1 : 1); return;
      }
      const go = (h: string) => { e.preventDefault(); if (location.hash !== h) location.hash = h; };
      switch (k.toLowerCase()) {
        case 't': return go('#today');
        case 'w': return go('#week');
        case 'm': return go('#month');
        case 'c': e.preventDefault(); return capture();
        case 'n': {
          e.preventDefault();
          const box = document.getElementById(QUICK_TASK_ID);
          if ((location.hash || '#today') === '#today' && route === 'today' && box) { box.scrollIntoView({ block: 'center' }); box.focus(); }
          else { requestQuickTaskFocus(); location.hash = '#today'; }
          return;
        }
        case '?': e.preventDefault(); return help();
      }
    };
    document.addEventListener('keydown', on);
    return () => document.removeEventListener('keydown', on);
  }, [shift, capture, help, route]);
}

export function ShortcutHelp({ onClose }: { onClose: () => void }) {
  return <Modal title="Keyboard shortcuts" onClose={onClose} footer={<button className="btn btn-primary" onClick={onClose}>Close</button>}>
    <p className="meta">Shortcuts work anywhere in the planner (/ works everywhere), except while you’re typing.</p>
    <dl className="shortcut-list">{SHORTCUTS.map(([k, what]) => <div key={k}><dt>{k.split(' / ').map((x, i) => <span key={x}>{i > 0 && ' / '}<kbd>{x}</kbd></span>)}</dt><dd>{what}</dd></div>)}</dl>
  </Modal>;
}
