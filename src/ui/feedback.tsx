// Toasts (CC-02: top-right, success ~4s, info ~5s, errors persist, pause on hover, one inline action) and modals (CC-02, CC-04).
import { createContext, useCallback, useContext, useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import type { ReactNode } from 'react';
import { Ic } from './icons.tsx';

type Kind = 'success' | 'info' | 'warning' | 'error';
interface Toast { id: number; text: string; kind: Kind; action?: { label: string; run: () => void } }
interface ToastApi { toast: (text: string, kind?: Kind, action?: Toast['action']) => void }

const ToastCtx = createContext<ToastApi>({ toast: () => {} });
export const useToast = () => useContext(ToastCtx);

function ToastItem({ t, close }: { t: Toast; close: () => void }) {
  const timer = useRef<number | undefined>(undefined);
  const start = useCallback(() => {
    if (t.kind === 'error') return;
    timer.current = window.setTimeout(close, t.kind === 'success' ? 4000 : t.kind === 'warning' ? 6000 : 5000);
  }, [t.kind, close]);
  useEffect(() => { start(); return () => window.clearTimeout(timer.current); }, [start]);
  return (
    <div className={`toast ${t.kind}`} role={t.kind === 'error' ? 'alert' : 'status'}
      onMouseEnter={() => window.clearTimeout(timer.current)} onMouseLeave={start}>
      <Ic name={t.kind === 'success' ? 'check' : t.kind === 'info' ? 'info' : 'alert'} size="sm" />
      <span className="grow">{t.text}</span>
      {t.action && <button className="btn btn-outline sm" onClick={() => { t.action!.run(); close(); }}>{t.action.label}</button>}
      <button className="icon-btn" aria-label="Dismiss notification" onClick={close} style={{ width: 24, height: 24 }}><Ic name="x" size="sm" /></button>
    </div>
  );
}

export function ToastProvider({ children }: { children: ReactNode }) {
  const [items, setItems] = useState<Toast[]>([]);
  const seq = useRef(0);
  const toast = useCallback((text: string, kind: Kind = 'success', action?: Toast['action']) => {
    const id = ++seq.current;
    setItems(xs => [...xs.slice(-3), { id, text, kind, action }]);
  }, []);
  return (
    <ToastCtx.Provider value={{ toast }}>
      {children}
      <div className="toasts" aria-live="polite">
        {items.map(t => <ToastItem key={t.id} t={t} close={() => setItems(xs => xs.filter(x => x.id !== t.id))} />)}
      </div>
    </ToastCtx.Provider>
  );
}

/** Dialog: focus trapped, Esc and backdrop act as Cancel, focus returns to the opener; background inert (CC-02, CC-04). */
export function Modal({ title, children, footer, onClose, initialFocus }: {
  title: string; children?: ReactNode; footer: ReactNode; onClose: () => void; initialFocus?: string;
}) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const opener = document.activeElement as HTMLElement | null;
    const main = document.getElementById('app');
    main?.setAttribute('inert', '');
    const el = ref.current!;
    const first = (initialFocus && el.querySelector<HTMLElement>(initialFocus)) || el.querySelector<HTMLElement>('input, select, textarea, button');
    first?.focus();
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') { e.preventDefault(); onClose(); }
      if (e.key !== 'Tab') return;
      const f = [...el.querySelectorAll<HTMLElement>('a[href], button:not([disabled]), input, select, textarea')];
      if (!f.length) return;
      if (e.shiftKey && document.activeElement === f[0]) { e.preventDefault(); f[f.length - 1].focus(); }
      else if (!e.shiftKey && document.activeElement === f[f.length - 1]) { e.preventDefault(); f[0].focus(); }
    };
    document.addEventListener('keydown', onKey);
    return () => { document.removeEventListener('keydown', onKey); main?.removeAttribute('inert'); opener?.focus?.(); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  return createPortal(
    <div className="backdrop" onMouseDown={e => { if (e.target === e.currentTarget) onClose(); }}>
      <div className="modal" role="dialog" aria-modal="true" aria-labelledby="modal-title" ref={ref}>
        <div className="modal-h"><h2 id="modal-title">{title}</h2></div>
        {children && <div className="modal-b">{children}</div>}
        <div className="modal-f">{footer}</div>
      </div>
    </div>,
    document.body
  );
}
