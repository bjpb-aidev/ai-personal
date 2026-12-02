// Notebook (owner request, 20 Oct 2026): a notebook below the planner, with coloured divider tabs, and pages that are either
// typed on notebook paper or handwritten drafts. Paper: Lined, Grid, Dotted or Blank. Pages save themselves.
// Simpler notebook (owner request, 2 Dec 2026): open it and write. There's always a tab; New page and New drawing open a
// page straight away; a page is named by its first line until you rename it; the list shows the latest edits first with
// a preview and a filter; Paper, Move and Delete sit under ⋯; deleted pages wait 30 days in Recently deleted.
import { useCallback, useEffect, useRef, useState } from 'react';
import { keepPreviousData, useQuery, useQueryClient } from '@tanstack/react-query';
import { Ic } from '../ui/icons.tsx';
import { ErrorState, PageHeader, Pill, Skeleton } from '../ui/components.tsx';
import { Modal, useToast } from '../ui/feedback.tsx';
import { SubmitButton } from '../ui/form.tsx';
import { api, ApiError } from '../lib/api.ts';
import { useRouter } from '../lib/router.tsx';
import { InkCanvas } from './ink.tsx';
import type { Paper, Stroke } from './ink.tsx';

type Kind = 'Typed' | 'Draft';
interface PageSummary { id: string; tabId: string; title: string; name: string; preview: string; kind: Kind; paper: Paper; updatedAt: string }
interface Tab { id: string; title: string; color: string; pages: PageSummary[] }
interface PageFull extends PageSummary { body: string; strokes: Stroke[] }
interface Notebook { tabs: Tab[]; colors: string[]; deletedCount: number }
interface DeletedPage { id: string; name: string; kind: Kind; deletedAt: string; from: string; goesOn: string }

const COLOR_NAMES: Record<string, string> = { '#1E4D45': 'Spruce', '#2F6B5F': 'Pine', '#2F6690': 'Blue', '#5B4B8A': 'Violet', '#A8261D': 'Red', '#B4652B': 'Copper', '#8A6D1F': 'Ochre', '#6A5D52': 'Stone' };
const PAPERS: Paper[] = ['Lined', 'Grid', 'Dotted', 'Blank'];
const useNotebook = (q: string) => useQuery<Notebook>({
  queryKey: ['notebook', 'list', q], queryFn: () => api.get(`/notebook${q ? `?q=${encodeURIComponent(q)}` : ''}`), placeholderData: keepPreviousData
});
const ago = (iso: string) => new Date(iso).toLocaleString([], { dateStyle: 'medium', timeStyle: 'short' });
/** "14:05" today, "2 Dec" this year, "2 Dec 2025" before that. */
function when(iso: string) {
  const d = new Date(iso), now = new Date();
  if (d.toDateString() === now.toDateString()) return d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', hourCycle: 'h23' });
  return d.toLocaleDateString([], { day: 'numeric', month: 'short', year: d.getFullYear() === now.getFullYear() ? undefined : 'numeric' });
}
const day = (iso: string) => new Date(iso).toLocaleDateString([], { day: 'numeric', month: 'short', year: 'numeric' });
/** The name a typed page gets from its text when it has no title of its own (matches the server). */
const autoName = (kind: Kind, body: string) => {
  const first = kind === 'Typed' ? body.split('\n').map(l => l.trim()).find(Boolean) : undefined;
  return first ? (first.length > 80 ? `${first.slice(0, 79).trimEnd()}…` : first) : kind === 'Draft' ? 'Untitled drawing' : 'Untitled page';
};

/** Text typed on the blank page before its page existed, handed to the new page's editor so no keystroke is lost. */
const carried: { id: string | null; body: string } = { id: null, body: '' };

export function NotebookPage() {
  const { route, setParams } = useRouter();
  const [filter, setFilter] = useState('');
  const [q, setQ] = useState('');
  useEffect(() => { const t = window.setTimeout(() => setQ(filter.trim()), 250); return () => window.clearTimeout(t); }, [filter]);
  const nb = useNotebook(q);
  const qc = useQueryClient(); const { toast } = useToast();
  const [tabDialog, setTabDialog] = useState<Tab | 'new' | null>(null);
  const [showDeleted, setShowDeleted] = useState(false);
  const [focusId, setFocusId] = useState<string | null>(null);
  const [creating, setCreating] = useState(false);

  const head = <PageHeader eyebrow="Workspace" title="Notebook" sub="Notes that don’t belong to a day. Type or draw, and keep them under coloured tabs."
    actions={<button className="btn btn-outline" onClick={() => setTabDialog('new')}><Ic name="plus" size="sm" /> Add tab</button>} />;
  if (nb.isLoading) return <>{head}<Skeleton /></>;
  if (nb.isError || !nb.data) return <>{head}<ErrorState what="your notebook" retry={() => nb.refetch()} /></>;
  const { tabs, colors, deletedCount } = nb.data;
  const tab = tabs.find(t => t.id === route.params.tab) ?? tabs[0];
  const page = tab.pages.find(p => p.id === route.params.page) ?? (q ? undefined : tab.pages[0]);
  const total = tabs.reduce((n, t) => n + t.pages.length, 0);

  async function newPage(kind: Kind, body?: string) {
    if (creating) return null;
    setCreating(true);
    try {
      const r = await api.post(`/notebook/tabs/${tab.id}/pages`, { kind });
      if (body !== undefined) { carried.id = r.id; await api.patch(`/notebook/pages/${r.id}`, { body: carried.body }); }
      setFilter(''); setQ('');
      await qc.invalidateQueries({ queryKey: ['notebook'] });
      setFocusId(r.id); setParams({ tab: tab.id, page: r.id });
      return r.id;
    } catch { toast('Couldn’t create the page.', 'error'); return null; } finally { setCreating(false); }
  }

  return <>
    {head}
    <div className="notebook">
      <nav className="nb-tabs" aria-label="Notebook tabs">{tabs.map(t =>
        <button key={t.id} type="button" className="nb-tab" style={{ ['--tab' as string]: t.color }} aria-current={t.id === tab.id ? 'page' : undefined}
          onClick={() => setParams({ tab: t.id, page: null })}>{t.title}<span className="nb-count" aria-label={`${t.pages.length} ${q ? 'matching ' : ''}pages`}>{t.pages.length}</span></button>)}
        <button type="button" className="nb-tab nb-add" onClick={() => setTabDialog('new')} aria-label="Add tab"><Ic name="plus" size="sm" /></button>
      </nav>
      <div className="nb-book" style={{ ['--tab' as string]: tab.color }}>
        <aside className="nb-pages" aria-label={`Pages in ${tab.title}`}>
          <div className="nb-pages-h"><strong>{tab.title}</strong>
            <button className="icon-btn" onClick={() => setTabDialog(tab)} aria-label={`Tab settings for ${tab.title}`}><Ic name="edit" size="sm" /></button></div>
          <div className="nb-new">
            <button className="btn btn-primary sm" onClick={() => newPage('Typed')} disabled={creating}><Ic name="plus" size="sm" /> New page</button>
            <button className="btn btn-outline sm" onClick={() => newPage('Draft')} disabled={creating}><Ic name="edit" size="sm" /> New drawing</button>
          </div>
          <div className="nb-filter"><Ic name="search" size="sm" />
            <label className="sr" htmlFor="nb-filter">Filter pages</label>
            <input id="nb-filter" type="search" value={filter} placeholder="Filter pages…" autoComplete="off" onChange={e => setFilter(e.target.value)}
              onKeyDown={e => { if (e.key === 'Escape') setFilter(''); }} />
          </div>
          {q && <p className="meta" role="status">{total ? `${total === 1 ? '1 page contains' : `${total} pages contain`} “${q}”${tab.pages.length < total ? ', some under other tabs' : ''}.` : `No pages contain “${q}”.`}</p>}
          {tab.pages.length ? <ul className="nb-list">{tab.pages.map(p => <li key={p.id}>
            <button type="button" aria-current={p.id === page?.id ? 'page' : undefined} onClick={() => setParams({ tab: tab.id, page: p.id })}>
              <Ic name={p.kind === 'Draft' ? 'edit' : 'list'} size="sm" />
              <span className="grow"><span className="nb-row1"><span className="nb-title">{p.name}</span><time className="nb-when" dateTime={p.updatedAt}>{when(p.updatedAt)}</time></span>
                {(p.preview || p.kind === 'Draft') && <span className="nb-preview">{p.preview || 'Drawing'}</span>}</span></button></li>)}</ul>
            : !q && <p className="meta">No pages in this tab yet.</p>}
          <button type="button" className="btn btn-ghost sm nb-bin" onClick={() => setShowDeleted(true)}>
            <Ic name="refresh" size="sm" /> Recently deleted{deletedCount ? ` (${deletedCount})` : ''}</button>
        </aside>
        <div className="nb-editor">{page
          ? <PageEditor key={page.id} id={page.id} tabs={tabs} focus={focusId === page.id} onFocused={() => setFocusId(null)} />
          : q ? <div className="state"><h4>Choose a page</h4><p>Select a page on the left, or clear the filter.</p></div>
          : <BlankPage start={body => newPage('Typed', body)} />}</div>
      </div>
    </div>
    {tabDialog && <TabDialog tab={tabDialog === 'new' ? null : tabDialog} tabs={tabs} colors={colors}
      onClose={() => setTabDialog(null)} onSaved={id => setParams({ tab: id, page: null })} onDeleted={to => setParams({ tab: to, page: null })} />}
    {showDeleted && <RecentlyDeleted onClose={() => setShowDeleted(false)} onRestored={(tabId, id) => setParams({ tab: tabId, page: id })} />}
  </>;
}

/** An empty tab opens on blank paper: start typing and the page is created around what you write. */
function BlankPage({ start }: { start: (body: string) => Promise<string | null> }) {
  const [body, setBody] = useState('');
  const started = useRef(false);
  const type = (v: string) => {
    setBody(v); carried.body = v;
    if (!started.current && v.trim()) { started.current = true; carried.id = null; void start(v).then(id => { if (!id) started.current = false; }); }
  };
  return <section className="nb-page" aria-label="New page">
    <div className="nb-page-h"><span className="nb-title-input nb-placeholder">{autoName('Typed', body)}</span></div>
    <div className="nb-paper paper-lined">
      <label className="sr" htmlFor="nb-blank">Page text</label>
      <textarea id="nb-blank" className="nb-text" value={body} onChange={e => type(e.target.value)} autoFocus spellCheck placeholder="Start typing. The first line names the page." />
    </div>
  </section>;
}

// ---------- A page: typed text on paper, or a handwritten drawing ----------
function PageEditor({ id, tabs, focus, onFocused }: { id: string; tabs: Tab[]; focus: boolean; onFocused: () => void }) {
  const q = useQuery<PageFull>({ queryKey: ['notebook', 'page', id], queryFn: () => api.get(`/notebook/pages/${id}`) });
  if (q.isLoading) return <Skeleton />;
  if (q.isError || !q.data) return <ErrorState what="this page" retry={() => q.refetch()} />;
  return <PageEditorInner page={q.data} tabs={tabs} focus={focus} onFocused={onFocused} />;
}

function PageEditorInner({ page, tabs, focus, onFocused }: { page: PageFull; tabs: Tab[]; focus: boolean; onFocused: () => void }) {
  const qc = useQueryClient(); const { toast } = useToast(); const { setParams } = useRouter();
  const [title, setTitle] = useState(page.title);
  const [paper, setPaper] = useState<Paper>(page.paper);
  // Text typed on the blank page while this page was being created is newer than what the server sent back.
  const fromBlank = carried.id === page.id && carried.body !== page.body;
  const [body, setBody] = useState(fromBlank ? carried.body : page.body);
  const [status, setStatus] = useState<'saved' | 'unsaved' | 'saving' | 'error'>(fromBlank ? 'unsaved' : 'saved');
  const [options, setOptions] = useState(false);
  const timer = useRef<number | undefined>(undefined);
  const pendingBody = useRef<string | null>(fromBlank ? carried.body : null);
  const text = useRef<HTMLTextAreaElement>(null);

  const patch = useCallback(async (values: Record<string, unknown>) => {
    setStatus('saving');
    try { await api.patch(`/notebook/pages/${page.id}`, values); setStatus('saved'); qc.invalidateQueries({ queryKey: ['notebook', 'list'] }); }
    catch (e) { setStatus('error'); toast(e instanceof ApiError ? Object.values(e.errors)[0] ?? e.message : 'Couldn’t save the page.', 'error'); throw e; }
  }, [page.id, qc, toast]);
  const flush = useCallback(() => {
    window.clearTimeout(timer.current);
    if (pendingBody.current !== null) { const b = pendingBody.current; pendingBody.current = null; patch({ body: b }).catch(() => {}); }
  }, [patch]);
  useEffect(() => () => flush(), [flush]); // save on leaving the page
  useEffect(() => {
    if (carried.id === page.id) { carried.id = null; carried.body = ''; if (pendingBody.current !== null) flush(); }
    if (focus) {
      const el = text.current;
      if (el) { el.focus(); el.setSelectionRange(el.value.length, el.value.length); }
      onFocused();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const typed = (v: string) => {
    setBody(v); setStatus('unsaved'); pendingBody.current = v;
    window.clearTimeout(timer.current); timer.current = window.setTimeout(flush, 800);
  };
  const saveTitle = () => { const t = title.trim(); if (t !== page.title) patch({ title: t }).catch(() => {}); setTitle(t); };
  const changePaper = (p: Paper) => { setPaper(p); patch({ paper: p }).catch(() => {}); };
  const name = title.trim() || autoName(page.kind, body);

  async function remove() {
    setOptions(false);
    window.clearTimeout(timer.current); const unsaved = pendingBody.current; pendingBody.current = null;
    try {
      if (unsaved !== null) await api.patch(`/notebook/pages/${page.id}`, { body: unsaved });
      await api.del(`/notebook/pages/${page.id}`);
      setParams({ page: null });
      qc.removeQueries({ queryKey: ['notebook', 'page', page.id] }); // it's gone; don't fetch it again
      await Promise.all([qc.invalidateQueries({ queryKey: ['notebook', 'list'] }), qc.invalidateQueries({ queryKey: ['notebook', 'deleted'] })]);
      toast(`“${name}” moved to Recently deleted.`, 'success', { label: 'Undo', run: async () => {
        try { await api.post(`/notebook/deleted/${page.id}/restore`); await qc.invalidateQueries({ queryKey: ['notebook'] }); setParams({ tab: page.tabId, page: page.id }); }
        catch { toast('Couldn’t restore the page. Find it in Recently deleted.', 'error'); }
      } });
    } catch { toast('Couldn’t delete the page.', 'error'); }
  }
  const moveTo = (tabId: string) => { setOptions(false); patch({ tabId }).then(() => { toast(`Moved to ${tabs.find(t => t.id === tabId)?.title}.`); setParams({ tab: tabId, page: page.id }); }).catch(() => {}); };

  return <section className="nb-page" aria-label={name}>
    <div className="nb-page-h">
      <label className="sr" htmlFor="nb-title">Page title</label>
      <input id="nb-title" className="nb-title-input" value={title} maxLength={80} placeholder={autoName(page.kind, body)} onChange={e => setTitle(e.target.value)} onBlur={saveTitle}
        title="Leave empty to name the page by its first line" onKeyDown={e => { if (e.key === 'Enter') (e.target as HTMLInputElement).blur(); }} />
      <span className="actions">
        {page.kind === 'Draft' && <Pill kind="violet">Drawing</Pill>}
        {page.kind === 'Typed' && <span className="meta" aria-live="polite">{status === 'saved' ? 'Saved' : status === 'saving' ? 'Saving…' : status === 'error' ? 'Not saved' : 'Unsaved changes'}</span>}
        <button className="more-btn" onClick={() => setOptions(true)} aria-label={`Page options for ${name}`} aria-haspopup="dialog">⋯</button>
      </span>
    </div>
    {page.kind === 'Typed'
      ? <div className={`nb-paper paper-${paper.toLowerCase()}`}>
        <label className="sr" htmlFor="nb-body">Page text</label>
        <textarea id="nb-body" ref={text} className="nb-text" value={body} onChange={e => typed(e.target.value)} onBlur={flush} spellCheck placeholder="Start typing. The first line names the page." />
      </div>
      : <InkCanvas initial={page.strokes} readOnly={false} paper={paper} label={name} onSave={strokes => patch({ strokes })} />}
    <p className="meta" style={{ padding: '8px 4px' }}>Last saved {ago(page.updatedAt)}.</p>
    {options && <Modal title="Page options" onClose={() => setOptions(false)} footer={<button className="btn btn-ghost" onClick={() => setOptions(false)}>Close</button>}>
      <p className="muted">{name}</p>
      <fieldset className="field"><legend>Paper</legend><div className="nb-paper-picks">{PAPERS.map(p =>
        <label key={p} className={`nb-paper-pick paper-${p.toLowerCase()}`}><input type="radio" name="nb-paper" checked={paper === p} onChange={() => changePaper(p)} /><span>{p}</span></label>)}</div></fieldset>
      {tabs.length > 1 && <div className="field"><label htmlFor="nb-move">Move to tab</label>
        <select id="nb-move" value={page.tabId} onChange={e => moveTo(e.target.value)}>{tabs.map(t => <option key={t.id} value={t.id}>{t.title}</option>)}</select></div>}
      <div className="menu-list"><button className="btn btn-ghost" onClick={remove}><Ic name="x" size="sm" /> Delete page</button></div>
      <p className="meta">Deleted pages stay in Recently deleted for 30 days, so you can restore them.</p>
    </Modal>}
  </section>;
}

// ---------- Recently deleted ----------
function RecentlyDeleted({ onClose, onRestored }: { onClose: () => void; onRestored: (tabId: string, id: string) => void }) {
  const q = useQuery<DeletedPage[]>({ queryKey: ['notebook', 'deleted'], queryFn: () => api.get('/notebook/deleted') });
  const qc = useQueryClient(); const { toast } = useToast();
  const [confirm, setConfirm] = useState<string | null>(null);
  async function restore(p: DeletedPage) {
    try { const r = await api.post<{ tabId: string }>(`/notebook/deleted/${p.id}/restore`); await qc.invalidateQueries({ queryKey: ['notebook'] }); toast(`“${p.name}” restored.`); onRestored(r.tabId, p.id); onClose(); }
    catch { toast('Couldn’t restore the page.', 'error'); }
  }
  async function erase(p: DeletedPage) {
    try { await api.del(`/notebook/deleted/${p.id}`); setConfirm(null); await qc.invalidateQueries({ queryKey: ['notebook'] }); toast(`“${p.name}” deleted for good.`); }
    catch { toast('Couldn’t delete the page.', 'error'); }
  }
  return <Modal title="Recently deleted" onClose={onClose} footer={<button className="btn btn-ghost" onClick={onClose}>Close</button>}>
    <p className="meta">Deleted pages are kept here for 30 days, then deleted for good.</p>
    {q.isLoading ? <Skeleton /> : q.isError || !q.data ? <ErrorState what="recently deleted pages" retry={() => q.refetch()} />
      : !q.data.length ? <p>Nothing here. Pages you delete wait here for 30 days.</p>
      : <ul className="nb-deleted">{q.data.map(p => <li key={p.id}>
        <span className="grow"><strong>{p.name}</strong>
          <span className="meta">From {p.from} · deleted {day(p.deletedAt)} · deleted for good on {day(p.goesOn)}</span></span>
        {confirm === p.id
          ? <span className="actions"><button className="btn btn-ghost sm" onClick={() => setConfirm(null)}>Keep</button><button className="btn btn-danger sm" onClick={() => erase(p)}>Delete for good</button></span>
          : <span className="actions"><button className="btn btn-outline sm" onClick={() => restore(p)}>Restore</button>
            <button className="btn btn-ghost sm" onClick={() => setConfirm(p.id)} aria-label={`Delete ${p.name} now`}>Delete now</button></span>}
      </li>)}</ul>}
  </Modal>;
}

// ---------- Tab settings ----------
function TabDialog({ tab, tabs, colors, onClose, onSaved, onDeleted }: {
  tab: Tab | null; tabs: Tab[]; colors: string[]; onClose: () => void; onSaved: (id: string) => void; onDeleted: (tabId: string) => void;
}) {
  const [title, setTitle] = useState(tab?.title ?? '');
  const [color, setColor] = useState(tab?.color ?? colors[0]);
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const others = tabs.filter(t => t.id !== tab?.id);
  const [moveTo, setMoveTo] = useState(others[0]?.id ?? '');
  const [pagesGo, setPagesGo] = useState<'move' | 'bin'>('move');
  const qc = useQueryClient(); const { toast } = useToast();
  const i = tab ? tabs.findIndex(t => t.id === tab.id) : -1;
  // The list may be filtered; the confirmation needs every page in the tab.
  const count = useQuery<Notebook>({ queryKey: ['notebook', 'list', ''], queryFn: () => api.get('/notebook'), enabled: confirmDelete })
    .data?.tabs.find(t => t.id === tab?.id)?.pages.length ?? tab?.pages.length ?? 0;

  async function save() {
    if (!title.trim()) { setError('Name the tab.'); document.getElementById('tab-title')?.focus(); return; }
    setSaving(true);
    try {
      const r = tab ? await api.put(`/notebook/tabs/${tab.id}`, { title, color }) : await api.post('/notebook/tabs', { title, color });
      await qc.invalidateQueries({ queryKey: ['notebook'] }); toast(tab ? 'Tab updated.' : `Tab “${title.trim()}” added.`); onSaved(r.id); onClose();
    } catch (e) { setError(e instanceof ApiError ? Object.values(e.errors)[0] ?? e.message : 'Couldn’t save the tab.'); } finally { setSaving(false); }
  }
  async function move(dir: number) {
    try { await api.post(`/notebook/tabs/${tab!.id}/move`, { dir }); await qc.invalidateQueries({ queryKey: ['notebook'] }); } catch { toast('Couldn’t move the tab.', 'error'); }
  }
  async function remove() {
    const target = count && pagesGo === 'move' ? moveTo : '';
    try {
      await api.del(`/notebook/tabs/${tab!.id}${target ? `?moveTo=${encodeURIComponent(target)}` : ''}`);
      await qc.invalidateQueries({ queryKey: ['notebook'] });
      const where = !count ? '' : target ? ` Its pages are now in “${others.find(o => o.id === target)?.title}”.` : ' Its pages are in Recently deleted.';
      toast(`Tab “${tab!.title}” deleted.${where}`); onDeleted(target || others[0].id); onClose();
    } catch (e) { toast(e instanceof ApiError ? e.message : 'Couldn’t delete the tab.', 'error'); }
  }

  if (confirmDelete && tab) return <Modal title={`Delete “${tab.title}”?`} onClose={() => setConfirmDelete(false)} initialFocus="[data-safe]"
    footer={<><button className="btn btn-primary" data-safe onClick={() => setConfirmDelete(false)}>Keep tab</button><button className="btn btn-danger" onClick={remove}>Delete tab</button></>}>
    {count ? <fieldset className="field"><legend>Its {count} page{count === 1 ? '' : 's'}</legend><div className="opts" style={{ flexDirection: 'column' }}>
      <label><input type="radio" name="tab-pages" checked={pagesGo === 'move'} onChange={() => setPagesGo('move')} /> Move to another tab</label>
      {pagesGo === 'move' && others.length > 1 && <select aria-label="Tab to move the pages to" value={moveTo} onChange={e => setMoveTo(e.target.value)} style={{ marginLeft: 28 }}>
        {others.map(o => <option key={o.id} value={o.id}>{o.title}</option>)}</select>}
      {pagesGo === 'move' && others.length === 1 && <span className="meta" style={{ marginLeft: 28 }}>They’ll go to “{others[0].title}”.</span>}
      <label><input type="radio" name="tab-pages" checked={pagesGo === 'bin'} onChange={() => setPagesGo('bin')} /> Put them in Recently deleted (restorable for 30 days)</label>
    </div></fieldset> : <p>The tab is empty. Deleting it can’t be undone, but you can add a new tab any time.</p>}
  </Modal>;

  return <Modal title={tab ? 'Tab settings' : 'Add a tab'} onClose={onClose}
    footer={<>{tab && others.length > 0 && <button className="btn btn-ghost" style={{ marginRight: 'auto' }} onClick={() => setConfirmDelete(true)}>Delete tab</button>}
      <button className="btn btn-ghost" onClick={onClose}>Cancel</button><SubmitButton type="button" saving={saving} onClick={save}>{tab ? 'Save' : 'Add tab'}</SubmitButton></>}>
    <div className={`field ${error ? 'invalid' : ''}`}><label htmlFor="tab-title">Tab name <span className="req" aria-hidden="true">*</span></label>
      <input id="tab-title" value={title} maxLength={40} onChange={e => { setTitle(e.target.value); setError(''); }} onKeyDown={e => { if (e.key === 'Enter') save(); }} placeholder="e.g. Ideas" />
      <span className="msg">{error && <><Ic name="alert" size="sm" />{error}</>}</span></div>
    <fieldset className="field"><legend>Colour</legend>
      <div className="nb-colors">{colors.map(c => <label key={c} className="nb-color" title={COLOR_NAMES[c] ?? c}>
        <input type="radio" name="tab-color" checked={color === c} onChange={() => setColor(c)} aria-label={COLOR_NAMES[c] ?? c} />
        <span style={{ background: c }} /></label>)}</div>
      <span className="help">Selected: {COLOR_NAMES[color] ?? color}</span></fieldset>
    <div className="nb-tab-preview"><span className="nb-tab" style={{ ['--tab' as string]: color }} aria-current="page">{title.trim() || 'Tab name'}</span></div>
    {tab && others.length > 0 && <div className="actions"><span className="meta">Position</span>
      <button className="btn btn-ghost sm" disabled={i <= 0} onClick={() => move(-1)}>Move left</button>
      <button className="btn btn-ghost sm" disabled={i >= tabs.length - 1} onClick={() => move(1)}>Move right</button></div>}
    {tab && !others.length && <p className="meta">Your notebook keeps at least one tab, so this one can be renamed or recoloured but not deleted.</p>}
  </Modal>;
}
