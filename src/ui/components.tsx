import { useId } from 'react';
import type { ReactNode } from 'react';
import { Ic } from './icons.tsx';
import type { IconName } from './icons.tsx';
import { useRouter } from '../lib/router.tsx';

/** Empty values render as a muted em dash, never blank (CC-03). */
export const Dash = () => <span className="em" aria-label="None">—</span>;
export const val = (x: ReactNode) => (x === '' || x === null || x === undefined ? <Dash /> : x);

const KIND: Record<string, string> = {
  Completed: 'success', Kept: 'success', Connected: 'success', Accepted: 'success', Active: 'success', Confirmed: 'success', Scheduled: 'success',
  'Action identified': 'info', 'In progress': 'info', Milestone: 'info',
  Rescheduled: 'warning', Deferred: 'warning', Paused: 'warning', Unscheduled: 'warning', Open: 'warning',
  Delegated: 'violet', 'Monthly outcome': 'violet', Error: 'danger'
};
export const Pill = ({ children, kind }: { children: ReactNode; kind?: string }) => <span className={`pill ${kind ?? ''}`}>{children}</span>;
/** Status pill: colour never carries meaning alone, the word is always shown (CC-01). */
export const Status = ({ s }: { s: string }) => <Pill kind={KIND[s]}>{s}</Pill>;
export const Avatar = ({ name }: { name: string }) => <span className="avatar sm" aria-hidden="true">{name.split(/\s+/).map(p => p[0]).slice(0, 2).join('').toUpperCase()}</span>;

export function PageHeader({ eyebrow, title, sub, actions, back, crumbs }: {
  eyebrow?: string; title: string; sub?: ReactNode; actions?: ReactNode; back?: [string, string]; crumbs?: [string, string?][];
}) {
  return <>
    {back && <a className="back" href={back[0]}><Ic name="back" size="sm" /> {back[1]}</a>}
    {crumbs && <nav className="crumbs" aria-label="Breadcrumb"><ol>{crumbs.map(([label, to], i) =>
      <li key={i}>{i === crumbs.length - 1 ? <span aria-current="page">{label}</span> : to ? <a href={to}>{label}</a> : label}</li>)}</ol></nav>}
    <div className="page-head">
      <div>{eyebrow && <div className="eyebrow">{eyebrow}</div>}<h1>{title}</h1>{sub && <p className="muted">{sub}</p>}</div>
      {actions && <div className="actions">{actions}</div>}
    </div>
  </>;
}

export function Card({ title, icon, actions, children, raw }: { title: string; icon?: IconName; actions?: ReactNode; children: ReactNode; raw?: boolean }) {
  const id = useId();
  return <section className="card" aria-labelledby={id}>
    <div className="card-h"><h3 id={id}>{icon && <Ic name={icon} />}{title}</h3>{actions && <div className="actions">{actions}</div>}</div>
    {raw ? children : <div className="card-b">{children}</div>}
  </section>;
}

export interface EmptyOpts { what?: string; emptyTitle?: string; emptyLine?: string; add?: [string, string]; icon?: IconName }

/** The four UI states of every data region (CC-03): loading skeleton, empty, error with Retry; else content. */
export function Region({ q, empty, isEmpty, children }: {
  q: { isLoading: boolean; isError: boolean; refetch: () => unknown };
  empty: EmptyOpts; isEmpty?: boolean; children: () => ReactNode;
}) {
  if (q.isLoading) return <Skeleton />;
  if (q.isError) return <ErrorState what={empty.what ?? 'this section'} retry={() => q.refetch()} />;
  if (isEmpty) return <EmptyState {...empty} />;
  return <>{children()}</>;
}
export const Skeleton = () => <div className="sk-rows" aria-busy="true" aria-label="Loading">
  <span className="sk" style={{ width: '90%' }} /><span className="sk" style={{ width: '70%' }} /><span className="sk" style={{ width: '80%' }} /><span className="sk" style={{ width: '55%' }} />
</div>;
export const ErrorState = ({ what, retry }: { what: string; retry: () => void }) => <div className="state err">
  <Ic name="alert" size="lg" /><h4>Couldn’t load {what}</h4><p>The planner didn’t respond. Your data is safe; try again.</p>
  <button className="btn btn-outline" onClick={retry}><Ic name="refresh" size="sm" /> Retry</button>
</div>;
export const EmptyState = ({ emptyTitle, emptyLine, add, icon }: EmptyOpts) => <div className="state">
  <Ic name={icon ?? 'inbox'} size="lg" /><h4>{emptyTitle ?? 'Nothing here yet'}</h4><p>{emptyLine ?? 'Records you add will appear here.'}</p>
  {add && <a className="btn btn-primary" href={add[1]}><Ic name="plus" size="sm" /> {add[0]}</a>}
</div>;
export const NoResults = ({ query, clear }: { query: string; clear: () => void }) => <div className="state">
  <Ic name="search" size="lg" /><h4>{query ? `No matches for “${query}”` : 'No matches'}</h4><p>Try a different word or clear the filters.</p>
  <button className="btn btn-outline" onClick={clear}>Clear filters</button>
</div>;

// ---------- Lists: search, tabs, facets, sort (state in the address, CC-02) ----------
export interface Col<T> { key: string; label: string; sort?: (r: T) => string | number; num?: boolean; render: (r: T) => ReactNode }

export function useListState(defaults: { sort: string; dir: 'asc' | 'desc'; tab?: string }) {
  const { route, setParams } = useRouter();
  const p = route.params;
  return {
    q: p.q ?? '', tab: p.tab ?? defaults.tab ?? '', sort: p.sort ?? defaults.sort, dir: (p.dir as 'asc' | 'desc') ?? defaults.dir,
    page: Number(p.page) || 1, params: p,
    set: setParams,
    reset: () => setParams({ q: null, tab: null, ...Object.fromEntries(Object.keys(p).filter(k => k.startsWith('f-')).map(k => [k, null])) }),
    anyFilter: !!(p.q || p.tab || Object.keys(p).some(k => k.startsWith('f-')))
  };
}

export function sortRows<T>(rows: T[], cols: Col<T>[], key: string, dir: 'asc' | 'desc') {
  const col = cols.find(c => c.key === key);
  if (!col?.sort) return rows;
  return [...rows].sort((a, b) => {
    const x = col.sort!(a), y = col.sort!(b);
    const c = String(x ?? '').localeCompare(String(y ?? ''), undefined, { numeric: true, sensitivity: 'base' });
    return dir === 'asc' ? c : -c;
  });
}

export function DataTable<T>({ cols, rows, sort, dir, onSort, rowKey }: {
  cols: Col<T>[]; rows: T[]; sort?: string; dir?: 'asc' | 'desc'; onSort?: (key: string, dir: 'asc' | 'desc') => void; rowKey: (r: T) => string;
}) {
  return <div className="tbl-wrap"><table>
    <thead><tr>{cols.map(c => {
      if (!c.sort || !onSort) return <th key={c.key} scope="col" className={c.num ? 'num' : ''}>{c.label}</th>;
      const on = sort === c.key;
      return <th key={c.key} scope="col" className={c.num ? 'num' : ''} aria-sort={on ? (dir === 'asc' ? 'ascending' : 'descending') : 'none'}>
        <button className="sort" onClick={() => onSort(c.key, on && dir === 'asc' ? 'desc' : 'asc')}>
          {c.label}<span aria-hidden="true" className={on ? '' : 'em'}>{on ? (dir === 'asc' ? '▲' : '▼') : '↕'}</span>
        </button></th>;
    })}</tr></thead>
    <tbody>{rows.map(r => <tr key={rowKey(r)}>{cols.map(c => <td key={c.key} className={c.num ? 'num' : ''}>{c.render(r)}</td>)}</tr>)}</tbody>
  </table></div>;
}

export function Toolbar({ what, unit, plural, count, list, tabs, tabsLabel, facets }: {
  what: string; unit: string; plural?: string; count: number; list: ReturnType<typeof useListState>;
  tabs?: string[]; tabsLabel?: string; facets?: { key: string; label: string; opts: [string, string][] }[];
}) {
  return <div className="toolbar" role="search">
    <div className="search"><Ic name="search" /><label className="sr" htmlFor="q">Search {what}</label>
      <input id="q" type="search" placeholder={`Search ${what}`} value={list.q} autoComplete="off" onChange={e => list.set({ q: e.target.value || null })} />
      {list.q && <button className="icon-btn clear" aria-label="Clear search" onClick={() => list.set({ q: null })}><Ic name="x" size="sm" /></button>}
    </div>
    {tabs && <div className="tabs-filter" role="group" aria-label={tabsLabel}>{tabs.map(t =>
      <button key={t} type="button" aria-pressed={(list.tab || tabs[0]) === t} onClick={() => list.set({ tab: t === tabs[0] ? null : t })}>{t}</button>)}</div>}
    {facets?.map(f => <label key={f.key} className="facet" htmlFor={`f-${f.key}`}>{f.label}
      <select id={`f-${f.key}`} value={list.params[`f-${f.key}`] ?? ''} onChange={e => list.set({ [`f-${f.key}`]: e.target.value || null })}>
        <option value="">All</option>{f.opts.map(([v, l]) => <option key={v} value={v}>{l}</option>)}
      </select></label>)}
    {list.anyFilter && <button className="btn btn-ghost sm" onClick={list.reset}>Reset</button>}
    <span className="count" aria-live="polite">{count} {count === 1 ? unit : plural ?? unit + 's'}</span>
  </div>;
}
