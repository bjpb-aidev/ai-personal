// Master shell (US-001, CC-06): full-height rail owning the top-left corner, 52px top bar over the main column, scrolling canvas.
import { Fragment, useEffect, useRef, useState } from 'react';
import type { ReactNode } from 'react';
import { Ic } from '../ui/icons.tsx';
import type { IconName } from '../ui/icons.tsx';
import { useMe } from '../lib/queries.ts';

const store = {
  get: (k: string, d: string) => { try { return localStorage.getItem(k) ?? d; } catch { return d; } },
  set: (k: string, v: string) => { try { localStorage.setItem(k, v); } catch { /* storage unavailable */ } }
};
export { store };

/** Smooth scrolling, unless the person has asked their system for reduced motion. */
export const smooth = (): ScrollBehavior => window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth';

const NAV: { cluster: string; items: { r: string; label: string; icon: IconName }[] }[] = [
  { cluster: 'Workspace', items: [{ r: 'today', label: 'Planner', icon: 'layers' }, { r: 'notebook', label: 'Notebook', icon: 'book' }] },
  // Settings gathers what used to sit under Compliance and System Administration (owner request, 25 Nov 2026).
  { cluster: 'Settings', items: [{ r: 'connections', label: 'Calendar Connections', icon: 'link' }, { r: 'audit', label: 'Audit Trail', icon: 'shield' }] }
];

/** "Bernard B" → "BB"; a single word gives its first two letters ("Planner" → "PL"). */
const initials = (name: string) => {
  const words = name.split(/[\s._-]+/).filter(Boolean);
  return (words.length > 1 ? words.slice(0, 2).map(w => w[0]).join('') : (words[0] ?? '').slice(0, 2)).toUpperCase();
};

type Theme = 'system' | 'dark' | 'light';
function applyTheme(t: Theme) {
  if (t === 'system') document.documentElement.removeAttribute('data-theme');
  else document.documentElement.setAttribute('data-theme', t);
}

export function Shell({ active, children }: { active: 'today' | 'notebook' | 'audit' | 'connections' | 'search'; children: ReactNode }) {
  // Below 720px the rail always starts collapsed and overlays the canvas when expanded (CC-05).
  const narrow = () => window.innerWidth < 720;
  const [collapsed, setCollapsed] = useState(() => narrow() || store.get('mc-rail', '0') === '1');
  const [theme, setTheme] = useState<Theme>(() => store.get('mc-theme', 'system') as Theme);
  const [pop, setPop] = useState<null | 'bell' | 'profile'>(null);
  const me = useMe();
  const canvas = useRef<HTMLElement>(null);
  const [scrolled, setScrolled] = useState(false);

  useEffect(() => { applyTheme(theme); store.set('mc-theme', theme); }, [theme]);
  useEffect(() => { if (!narrow()) store.set('mc-rail', collapsed ? '1' : '0'); }, [collapsed]);
  useEffect(() => {
    if (!pop) return;
    const close = (e: MouseEvent | KeyboardEvent) => {
      if (e instanceof KeyboardEvent ? e.key === 'Escape' : !(e.target as HTMLElement).closest('.popover, [aria-haspopup]')) setPop(null);
    };
    document.addEventListener('mousedown', close); document.addEventListener('keydown', close);
    return () => { document.removeEventListener('mousedown', close); document.removeEventListener('keydown', close); };
  }, [pop]);

  // "Back to top" appears once the page has scrolled about a screen down.
  useEffect(() => {
    const el = canvas.current; if (!el) return;
    const onScroll = () => setScrolled(el.scrollTop > Math.min(600, el.clientHeight * 0.75));
    el.addEventListener('scroll', onScroll, { passive: true });
    return () => el.removeEventListener('scroll', onScroll);
  }, []);
  // "/" jumps to the search box from anywhere, except while typing (owner request, 25 Nov 2026).
  useEffect(() => {
    const on = (e: KeyboardEvent) => {
      if (e.key !== '/' || e.ctrlKey || e.metaKey || e.altKey || e.defaultPrevented) return;
      const t = e.target as HTMLElement | null;
      if (t?.closest('input, textarea, select, [contenteditable=""], [contenteditable="true"]') || document.querySelector('[aria-modal="true"]')) return;
      e.preventDefault(); document.getElementById('top-search')?.focus();
    };
    document.addEventListener('keydown', on);
    return () => document.removeEventListener('keydown', on);
  }, []);
  const [q, setQ] = useState(() => (location.hash.startsWith('#search') ? new URLSearchParams(location.hash.split('?')[1] ?? '').get('q') ?? '' : ''));
  const toTop = () => { canvas.current?.scrollTo({ top: 0, behavior: smooth() }); canvas.current?.focus({ preventScroll: true }); };

  const name = me.data?.displayName ?? '';
  return <div className={`app ${collapsed ? 'collapsed' : ''}`} id="app">
    <aside className="rail" aria-label="Main navigation">
      <div className="brand">
        {/* ASSET MISSING (D-028): approved wide logo per theme */}
        <div className="logo-slot" title="Approved wide logo goes here">Logo — asset missing</div>
        <button className="icon-btn" id="railToggle" aria-label={collapsed ? 'Expand sidebar' : 'Collapse sidebar'} aria-expanded={!collapsed} onClick={() => setCollapsed(c => !c)}>
          <Ic name="sidebar" />{/* ASSET MISSING (D-028): BB short mark (DX-02) */}<span className="mark-slot" aria-hidden="true">BB</span>
        </button>
      </div>
      <nav className="nav">{NAV.map(c => <Fragment key={c.cluster}>
        <div className="cluster">{c.cluster}</div>
        {c.items.map(it => <a key={it.r} className="nav-item" href={`#${it.r}`} title={it.label} aria-current={active === it.r ? 'page' : undefined}
          onClick={() => { if (window.innerWidth < 720) setCollapsed(true); }}>
          <Ic name={it.icon} /><span className="nav-label">{it.label}</span></a>)}
      </Fragment>)}</nav>
    </aside>
    <div className="main" onClickCapture={e => { if (narrow() && !collapsed) { e.preventDefault(); e.stopPropagation(); setCollapsed(true); } }}>
      <header className="topbar" style={{ position: 'relative' }}>
        <div className="app-name">My Compass</div>
        <form className="top-search" role="search" onSubmit={e => { e.preventDefault(); const v = q.trim(); if (v) location.hash = `#search?q=${encodeURIComponent(v)}`; }}>
          <label className="sr" htmlFor="top-search">Search My Compass</label>
          <Ic name="search" size="sm" />
          <input id="top-search" type="search" value={q} onChange={e => setQ(e.target.value)} placeholder="Search tasks, notes, pages…" autoComplete="off" maxLength={100}
            onKeyDown={e => { if (e.key === 'Escape') { setQ(''); (e.target as HTMLInputElement).blur(); } }} />
          <kbd aria-hidden="true">/</kbd>
        </form>
        <button className="icon-btn" aria-label="Notifications, none unread" aria-haspopup="true" aria-expanded={pop === 'bell'} onClick={() => setPop(p => p === 'bell' ? null : 'bell')}><Ic name="bell" /></button>
        <button className="icon-btn" aria-label="Profile menu" aria-haspopup="true" aria-expanded={pop === 'profile'} onClick={() => setPop(p => p === 'profile' ? null : 'profile')}>
          <span className="avatar">{initials(name) || '··'}</span></button>
        {pop === 'bell' && <div className="popover" role="dialog" aria-label="Notifications"><p className="meta" style={{ padding: 8 }}>No notifications.</p></div>}
        {pop === 'profile' && <div className="popover" role="dialog" aria-label="Profile menu">
          <div style={{ padding: 8 }}><strong>{name}</strong><div className="meta">{me.data?.timeZone} · single user</div></div>
          <div className="pop-section"><div className="eyebrow" style={{ padding: '0 8px' }}>Appearance</div>
            <div className="seg" role="group" aria-label="Theme">{(['system', 'dark', 'light'] as Theme[]).map(t =>
              <button key={t} aria-pressed={theme === t} onClick={() => setTheme(t)}>{t[0].toUpperCase() + t.slice(1)}</button>)}</div></div>
        </div>}
      </header>
      <main className="canvas" id="canvas" tabIndex={-1} ref={canvas}><div className="canvas-inner">{children}</div></main>
      {scrolled && <button className="to-top" onClick={toTop} aria-label="Back to top" title="Back to top"><Ic name="chev" /></button>}
    </div>
  </div>;
}
