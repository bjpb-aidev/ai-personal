// Notebook (owner request, 20 Oct 2026): a notebook below the planner, with coloured divider tabs, and pages that are either
// typed on notebook paper or handwritten drafts. Paper: Lined, Grid, Dotted or Blank. Pages save themselves.
import { useCallback, useEffect, useRef, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Ic } from '../ui/icons.tsx';
import { EmptyState, ErrorState, PageHeader, Pill, Skeleton } from '../ui/components.tsx';
import { Modal, useToast } from '../ui/feedback.tsx';
import { SubmitButton } from '../ui/form.tsx';
import { api, ApiError } from '../lib/api.ts';
import { useRouter } from '../lib/router.tsx';
import { InkCanvas } from './ink.tsx';
import type { Paper, Stroke } from './ink.tsx';

interface PageSummary { id: string; tabId: string; title: string; kind: 'Typed' | 'Draft'; paper: Paper; updatedAt: string }
interface Tab { id: string; title: string; color: string; pages: PageSummary[] }
interface PageFull extends PageSummary { body: string; strokes: Stroke[] }

const COLOR_NAMES: Record<string, string> = { '#1E4D45': 'Spruce', '#2F6B5F': 'Pine', '#2F6690': 'Blue', '#5B4B8A': 'Violet', '#A8261D': 'Red', '#B4652B': 'Copper', '#8A6D1F': 'Ochre', '#6A5D52': 'Stone' };
const PAPERS: Paper[] = ['Lined', 'Grid', 'Dotted', 'Blank'];
const useNotebook = () => useQuery<{ tabs: Tab[]; colors: string[] }>({ queryKey: ['notebook'], queryFn: () => api.get('/notebook') });
const ago = (iso: string) => new Date(iso).toLocaleString([], { dateStyle: 'medium', timeStyle: 'short' });

export function NotebookPage() {
  const q = useNotebook();
  const { route, setParams } = useRouter();
  const [tabDialog, setTabDialog] = useState<Tab | 'new' | null>(null);
  const [pageDialog, setPageDialog] = useState(false);
  const head = <PageHeader eyebrow="Workspace" title="Notebook" sub="Notes that don’t belong to a day: type on notebook paper or draft by hand. Organise them under coloured tabs."
    actions={<button className="btn btn-primary" onClick={() => setTabDialog('new')}><Ic name="plus" size="sm" /> Add tab</button>} />;
  if (q.isLoading) return <>{head}<Skeleton /></>;
  if (q.isError || !q.data) return <>{head}<ErrorState what="your notebook" retry={() => q.refetch()} /></>;
  const { tabs, colors } = q.data;
  const tab = tabs.find(t => t.id === route.params.tab) ?? tabs[0];
  const page = tab?.pages.find(p => p.id === route.params.page) ?? tab?.pages[0];

  return <>
    {head}
    {!tabs.length ? <section className="card"><EmptyState icon="list" emptyTitle="Start your notebook" emptyLine="Add a tab for each area of notes, for example Ideas, Meetings or Journal. Give each a colour." />
      <div className="actions" style={{ justifyContent: 'center', paddingBottom: 24 }}><button className="btn btn-primary" onClick={() => setTabDialog('new')}><Ic name="plus" size="sm" /> Add your first tab</button></div></section>
    : <div className="notebook">
      <nav className="nb-tabs" aria-label="Notebook tabs">{tabs.map(t =>
        <button key={t.id} type="button" className="nb-tab" style={{ ['--tab' as string]: t.color }} aria-current={t.id === tab.id ? 'page' : undefined}
          onClick={() => setParams({ tab: t.id, page: null })}>{t.title}<span className="nb-count" aria-label={`${t.pages.length} pages`}>{t.pages.length}</span></button>)}
        <button type="button" className="nb-tab nb-add" onClick={() => setTabDialog('new')} aria-label="Add tab"><Ic name="plus" size="sm" /></button>
      </nav>
      <div className="nb-book" style={{ ['--tab' as string]: tab.color }}>
        <aside className="nb-pages" aria-label={`Pages in ${tab.title}`}>
          <div className="nb-pages-h"><strong>{tab.title}</strong>
            <button className="icon-btn" onClick={() => setTabDialog(tab)} aria-label={`Tab settings for ${tab.title}`}><Ic name="edit" size="sm" /></button></div>
          <button className="btn btn-outline sm" onClick={() => setPageDialog(true)}><Ic name="plus" size="sm" /> New page</button>
          {tab.pages.length ? <ul className="nb-list">{tab.pages.map(p => <li key={p.id}>
            <button type="button" aria-current={p.id === page?.id ? 'page' : undefined} onClick={() => setParams({ tab: tab.id, page: p.id })}>
              <Ic name={p.kind === 'Draft' ? 'edit' : 'list'} size="sm" /><span className="grow"><span className="nb-title">{p.title}</span>
                <span className="meta">{p.kind} · {p.paper}</span></span></button></li>)}</ul>
            : <p className="meta">No pages yet.</p>}
        </aside>
        <div className="nb-editor">{page ? <PageEditor key={page.id} id={page.id} tabs={tabs} /> :
          <EmptyState icon="edit" emptyTitle="No page open" emptyLine="Create a page to start writing." />}</div>
      </div>
    </div>}
    {tabDialog && <TabDialog tab={tabDialog === 'new' ? null : tabDialog} colors={colors} first={tabs[0]?.id === (tabDialog !== 'new' && tabDialog.id)} last={tabs[tabs.length - 1]?.id === (tabDialog !== 'new' && tabDialog.id)}
      onClose={() => setTabDialog(null)} onSaved={id => setParams({ tab: id, page: null })} onDeleted={() => setParams({ tab: null, page: null })} />}
    {pageDialog && tab && <NewPageDialog tab={tab} onClose={() => setPageDialog(false)} onCreated={id => setParams({ tab: tab.id, page: id })} />}
  </>;
}

// ---------- A page: typed text on paper, or a handwritten draft ----------
function PageEditor({ id, tabs }: { id: string; tabs: Tab[] }) {
  const q = useQuery<PageFull>({ queryKey: ['notebook', 'page', id], queryFn: () => api.get(`/notebook/pages/${id}`) });
  if (q.isLoading) return <Skeleton />;
  if (q.isError || !q.data) return <ErrorState what="this page" retry={() => q.refetch()} />;
  return <PageEditorInner page={q.data} tabs={tabs} />;
}

function PageEditorInner({ page, tabs }: { page: PageFull; tabs: Tab[] }) {
  const qc = useQueryClient(); const { toast } = useToast(); const { setParams } = useRouter();
  const [title, setTitle] = useState(page.title);
  const [paper, setPaper] = useState<Paper>(page.paper);
  const [body, setBody] = useState(page.body);
  const [status, setStatus] = useState<'saved' | 'unsaved' | 'saving' | 'error'>('saved');
  const [confirm, setConfirm] = useState(false);
  const timer = useRef<number | undefined>(undefined);
  const pendingBody = useRef<string | null>(null);

  const patch = useCallback(async (values: Record<string, unknown>) => {
    setStatus('saving');
    try { await api.patch(`/notebook/pages/${page.id}`, values); setStatus('saved'); qc.invalidateQueries({ queryKey: ['notebook'] }); }
    catch (e) { setStatus('error'); toast(e instanceof ApiError ? Object.values(e.errors)[0] ?? e.message : 'Couldn’t save the page.', 'error'); throw e; }
  }, [page.id, qc, toast]);
  const flush = useCallback(() => {
    window.clearTimeout(timer.current);
    if (pendingBody.current !== null) { const b = pendingBody.current; pendingBody.current = null; patch({ body: b }).catch(() => {}); }
  }, [patch]);
  useEffect(() => () => flush(), [flush]); // save on leaving the page

  const typed = (v: string) => {
    setBody(v); setStatus('unsaved'); pendingBody.current = v;
    window.clearTimeout(timer.current); timer.current = window.setTimeout(flush, 800);
  };
  const saveTitle = () => { const t = title.trim() || 'Untitled page'; if (t !== page.title) patch({ title: t }).catch(() => {}); setTitle(t); };
  const changePaper = (p: Paper) => { setPaper(p); patch({ paper: p }).catch(() => {}); };
  async function remove() {
    try { await api.del(`/notebook/pages/${page.id}`); pendingBody.current = null; await qc.invalidateQueries({ queryKey: ['notebook'] }); toast('Page deleted.'); setParams({ page: null }); }
    catch { toast('Couldn’t delete the page.', 'error'); }
  }
  const moveTo = (tabId: string) => patch({ tabId }).then(() => { toast(`Moved to ${tabs.find(t => t.id === tabId)?.title}.`); setParams({ tab: tabId, page: page.id }); }).catch(() => {});

  return <section className="nb-page" aria-label={page.title}>
    <div className="nb-page-h">
      <label className="sr" htmlFor="nb-title">Page title</label>
      <input id="nb-title" className="nb-title-input" value={title} maxLength={80} onChange={e => setTitle(e.target.value)} onBlur={saveTitle}
        onKeyDown={e => { if (e.key === 'Enter') (e.target as HTMLInputElement).blur(); }} />
      <span className="actions">
        <Pill kind={page.kind === 'Draft' ? 'violet' : 'info'}>{page.kind}</Pill>
        <label className="facet" htmlFor="nb-paper">Paper<select id="nb-paper" value={paper} onChange={e => changePaper(e.target.value as Paper)}>{PAPERS.map(p => <option key={p}>{p}</option>)}</select></label>
        {tabs.length > 1 && <label className="facet" htmlFor="nb-move">Tab<select id="nb-move" value={page.tabId} onChange={e => moveTo(e.target.value)}>{tabs.map(t => <option key={t.id} value={t.id}>{t.title}</option>)}</select></label>}
        <button className="btn btn-ghost sm" onClick={() => setConfirm(true)}><Ic name="x" size="sm" /> Delete</button>
        {page.kind === 'Typed' && <span className="meta" aria-live="polite">{status === 'saved' ? 'Saved' : status === 'saving' ? 'Saving…' : status === 'error' ? 'Not saved' : 'Unsaved changes'}</span>}
      </span>
    </div>
    {page.kind === 'Typed'
      ? <div className={`nb-paper paper-${paper.toLowerCase()}`}>
        <label className="sr" htmlFor="nb-body">Page text</label>
        <textarea id="nb-body" className="nb-text" value={body} onChange={e => typed(e.target.value)} onBlur={flush} spellCheck placeholder="Start typing…" />
      </div>
      : <InkCanvas initial={page.strokes} readOnly={false} paper={paper} label={page.title} onSave={strokes => patch({ strokes })} />}
    <p className="meta" style={{ padding: '8px 4px' }}>Last saved {ago(page.updatedAt)}.</p>
    {confirm && <Modal title="Delete this page?" onClose={() => setConfirm(false)} initialFocus="[data-safe]"
      footer={<><button className="btn btn-primary" data-safe onClick={() => setConfirm(false)}>Keep page</button><button className="btn btn-danger" onClick={remove}>Delete page</button></>}>
      <p>“{page.title}” is removed from your notebook. This can’t be undone.</p></Modal>}
  </section>;
}

// ---------- Dialogs ----------
function TabDialog({ tab, colors, first, last, onClose, onSaved, onDeleted }: {
  tab: Tab | null; colors: string[]; first: boolean; last: boolean; onClose: () => void; onSaved: (id: string) => void; onDeleted: () => void;
}) {
  const [title, setTitle] = useState(tab?.title ?? '');
  const [color, setColor] = useState(tab?.color ?? colors[0]);
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const qc = useQueryClient(); const { toast } = useToast();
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
    try { await api.del(`/notebook/tabs/${tab!.id}`); await qc.invalidateQueries({ queryKey: ['notebook'] }); toast(`Tab “${tab!.title}” deleted.`); onDeleted(); onClose(); }
    catch { toast('Couldn’t delete the tab.', 'error'); }
  }
  if (confirmDelete && tab) return <Modal title={`Delete “${tab.title}”?`} onClose={() => setConfirmDelete(false)} initialFocus="[data-safe]"
    footer={<><button className="btn btn-primary" data-safe onClick={() => setConfirmDelete(false)}>Keep tab</button><button className="btn btn-danger" onClick={remove}>Delete tab and pages</button></>}>
    <p>The tab and its {tab.pages.length} page{tab.pages.length === 1 ? '' : 's'} are removed from your notebook. This can’t be undone.</p></Modal>;
  return <Modal title={tab ? 'Tab settings' : 'Add a tab'} onClose={onClose}
    footer={<>{tab && <button className="btn btn-ghost" style={{ marginRight: 'auto' }} onClick={() => setConfirmDelete(true)}>Delete tab</button>}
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
    {tab && <div className="actions"><span className="meta">Position</span>
      <button className="btn btn-ghost sm" disabled={first} onClick={() => move(-1)}>Move left</button>
      <button className="btn btn-ghost sm" disabled={last} onClick={() => move(1)}>Move right</button></div>}
  </Modal>;
}

function NewPageDialog({ tab, onClose, onCreated }: { tab: Tab; onClose: () => void; onCreated: (id: string) => void }) {
  const [title, setTitle] = useState('');
  const [kind, setKind] = useState<'Typed' | 'Draft'>('Typed');
  const [paper, setPaper] = useState<Paper>('Lined');
  const [saving, setSaving] = useState(false);
  const qc = useQueryClient(); const { toast } = useToast();
  async function create() {
    setSaving(true);
    try { const r = await api.post(`/notebook/tabs/${tab.id}/pages`, { title, kind, paper }); await qc.invalidateQueries({ queryKey: ['notebook'] }); onCreated(r.id); onClose(); }
    catch { toast('Couldn’t create the page.', 'error'); } finally { setSaving(false); }
  }
  return <Modal title={`New page in ${tab.title}`} onClose={onClose}
    footer={<><button className="btn btn-ghost" onClick={onClose}>Cancel</button><SubmitButton type="button" saving={saving} onClick={create}>Create page</SubmitButton></>}>
    <div className="field"><label htmlFor="np-title">Title</label>
      <input id="np-title" value={title} maxLength={80} placeholder="Untitled page" onChange={e => setTitle(e.target.value)} onKeyDown={e => { if (e.key === 'Enter') create(); }} /></div>
    <fieldset className="field"><legend>Page</legend><div className="opts" style={{ flexDirection: 'column' }}>
      <label><input type="radio" name="np-kind" checked={kind === 'Typed'} onChange={() => setKind('Typed')} /> Typed: type on notebook paper</label>
      <label><input type="radio" name="np-kind" checked={kind === 'Draft'} onChange={() => setKind('Draft')} /> Draft: write or sketch by hand</label></div></fieldset>
    <fieldset className="field"><legend>Paper</legend><div className="nb-paper-picks">{PAPERS.map(p =>
      <label key={p} className={`nb-paper-pick paper-${p.toLowerCase()}`}><input type="radio" name="np-paper" checked={paper === p} onChange={() => setPaper(p)} /><span>{p}</span></label>)}</div></fieldset>
  </Modal>;
}
