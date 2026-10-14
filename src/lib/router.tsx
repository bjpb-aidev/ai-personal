// Hash router: routes match the UI Specification (#today, #goal?id=…). Route state lives in the address (CC-02).
import { createContext, useCallback, useContext, useEffect, useRef, useState } from 'react';
import type { ReactNode } from 'react';

export interface Route { name: string; params: Record<string, string> }

export function parseHash(hash = location.hash): Route {
  const raw = (hash || '#today').replace(/^#/, '');
  const [name, qs] = raw.split('?');
  const params: Record<string, string> = {};
  new URLSearchParams(qs || '').forEach((v, k) => { params[k] = v; });
  return { name: name || 'today', params };
}

export const href = (name: string, params: Record<string, string | number | null | undefined> = {}) => {
  const qs = new URLSearchParams();
  Object.entries(params).forEach(([k, v]) => { if (v !== '' && v != null) qs.set(k, String(v)); });
  const s = qs.toString();
  return `#${name}${s ? '?' + s : ''}`;
};

interface RouterValue {
  route: Route;
  navigate: (to: string) => void;
  /** Replace query params on the current route without a history entry (list sort/filter state). */
  setParams: (next: Record<string, string | number | null | undefined>, resetPage?: boolean) => void;
  /** A dirty form registers a guard; navigation then asks to keep editing or discard (CC-02). */
  setGuard: (g: (() => boolean) | null) => void;
  pending: string | null;
  resolvePending: (discard: boolean) => void;
}

const Ctx = createContext<RouterValue | null>(null);

export function RouterProvider({ children }: { children: ReactNode }) {
  const [route, setRoute] = useState(parseHash);
  const [pending, setPending] = useState<string | null>(null);
  const guard = useRef<(() => boolean) | null>(null);
  const current = useRef(location.hash || '#today');
  const skip = useRef(false);

  useEffect(() => {
    const onHash = () => {
      if (skip.current) { skip.current = false; return; }
      const next = location.hash || '#today';
      if (guard.current?.() && next !== current.current) {
        setPending(next);
        skip.current = true;
        location.hash = current.current; // stay on the form until the user decides
        return;
      }
      current.current = next;
      setRoute(parseHash(next));
    };
    const onUnload = (e: BeforeUnloadEvent) => { if (guard.current?.()) e.preventDefault(); };
    window.addEventListener('hashchange', onHash);
    window.addEventListener('beforeunload', onUnload);
    return () => { window.removeEventListener('hashchange', onHash); window.removeEventListener('beforeunload', onUnload); };
  }, []);

  const navigate = useCallback((to: string) => { if (location.hash === to) setRoute(parseHash(to)); else location.hash = to; }, []);
  const setParams = useCallback((next: Record<string, string | number | null | undefined>, resetPage = true) => {
    const r = parseHash();
    const merged: Record<string, string | number | null | undefined> = { ...r.params, ...next };
    if (resetPage && !('page' in next)) delete merged.page;
    const to = href(r.name, merged);
    history.replaceState(null, '', to);
    current.current = to;
    setRoute(parseHash(to));
  }, []);
  const setGuard = useCallback((g: (() => boolean) | null) => { guard.current = g; }, []);
  const resolvePending = useCallback((discard: boolean) => {
    const to = pending; setPending(null);
    if (discard && to) { guard.current = null; location.hash = to; }
  }, [pending]);

  return <Ctx.Provider value={{ route, navigate, setParams, setGuard, pending, resolvePending }}>{children}</Ctx.Provider>;
}

export function useRouter() {
  const v = useContext(Ctx);
  if (!v) throw new Error('useRouter outside RouterProvider');
  return v;
}
