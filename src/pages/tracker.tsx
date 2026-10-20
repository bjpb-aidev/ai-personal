// Daily Tracker (planner gap): things the user chooses to track each day, recorded but never scored or turned into streaks.
import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Ic } from '../ui/icons.tsx';
import { Card, EmptyState, ErrorState, PageHeader, Pill, Skeleton } from '../ui/components.tsx';
import { useToast } from '../ui/feedback.tsx';
import { FormPage, Select, TextField, useForm } from '../ui/form.tsx';
import { api } from '../lib/api.ts';
import { useRefresh } from '../lib/queries.ts';
import { href, useRouter } from '../lib/router.tsx';

interface Tracker { id: string; name: string; kind: 'Yes/No' | 'Number' | 'Text'; unit: string | null; active: boolean }
interface DayTracker extends Tracker { value: string | null }

const useTrackers = () => useQuery<Tracker[]>({ queryKey: ['trackers'], queryFn: () => api.get('/trackers') });

/** The box on Today: one row per tracker, saved as soon as a value changes. */
export function DailyTracker({ date, readOnly }: { date: string; readOnly: boolean }) {
  const q = useQuery<DayTracker[]>({ queryKey: ['trackers', 'day', date], queryFn: () => api.get(`/days/${date}/trackers`) });
  return <div className="box">
    <h4 style={{ justifyContent: 'space-between' }}><span style={{ display: 'inline-flex', gap: 6, alignItems: 'center' }}><Ic name="list" size="sm" /> Daily tracker</span>
      <a className="btn btn-ghost sm" href="#trackers" style={{ fontWeight: 600 }}>Edit list</a></h4>
    {q.isLoading ? <Skeleton /> : q.isError ? <ErrorState what="the tracker" retry={() => q.refetch()} />
      : !q.data!.length ? <span className="meta">Nothing to track yet. <a href="#new-tracker">Add something to track</a>, such as sleep, water or a walk.</span>
      : <div className="tracker-rows">{q.data!.map(t => <TrackerRow key={t.id + (t.value ?? '')} t={t} date={date} readOnly={readOnly} />)}</div>}
  </div>;
}

function TrackerRow({ t, date, readOnly }: { t: DayTracker; date: string; readOnly: boolean }) {
  const [v, setV] = useState(t.value ?? '');
  const [error, setError] = useState('');
  const refresh = useRefresh(); const { toast } = useToast();
  const id = `trk-${t.id}`;
  async function save(value: string) {
    if (value === (t.value ?? '')) return;
    try { await api.put(`/days/${date}/trackers/${t.id}`, { value }); setError(''); await refresh(); }
    catch (e) { const m = e instanceof Error ? e.message : 'Couldn’t save.'; setError(m); toast(m, 'error'); }
  }
  if (readOnly) return <div className="tracker-row"><span>{t.name}</span><span className="meta">{t.value ? `${t.value}${t.kind === 'Number' && t.unit ? ' ' + t.unit : ''}` : '—'}</span></div>;
  return <div className={`tracker-row ${error ? 'invalid' : ''}`}>
    <label htmlFor={id}>{t.name}</label>
    {t.kind === 'Yes/No'
      ? <span className="seg" role="group" aria-label={t.name} style={{ margin: 0 }}>{['Yes', 'No'].map(o =>
        <button key={o} id={o === 'Yes' ? id : undefined} type="button" aria-pressed={v === o} onClick={() => { const nv = v === o ? '' : o; setV(nv); save(nv); }}>{o}</button>)}</span>
      : <span style={{ display: 'inline-flex', gap: 4, alignItems: 'center' }}>
        <input id={id} className="mini-input" inputMode={t.kind === 'Number' ? 'decimal' : 'text'} value={v} maxLength={200}
          onChange={e => setV(e.target.value)} onBlur={() => save(v.trim())} onKeyDown={e => { if (e.key === 'Enter') (e.target as HTMLInputElement).blur(); }} />
        {t.kind === 'Number' && t.unit && <span className="meta">{t.unit}</span>}</span>}
  </div>;
}

/** #trackers — the list of things to track. Trackers are archived, not deleted, so past days keep their values. */
export function TrackersPage() {
  const q = useTrackers();
  const refresh = useRefresh(); const { toast } = useToast();
  async function setActive(t: Tracker, active: boolean) {
    try { await api.put(`/trackers/${t.id}`, { name: t.name, unit: t.unit, active }); await refresh(); toast(active ? `“${t.name}” is back on Today.` : `“${t.name}” archived. Past values are kept.`); }
    catch { toast('Couldn’t update that.', 'error'); }
  }
  return <>
    <PageHeader back={['#today', 'Today']} eyebrow="Today" title="Daily tracker" sub="Record what you choose to watch each day. Values are kept as notes to yourself; they’re never scored."
      actions={<a className="btn btn-primary" href="#new-tracker"><Ic name="plus" size="sm" /> Add something to track</a>} />
    <Card title="What you track" icon="list" raw>
      {q.isLoading ? <Skeleton /> : q.isError ? <ErrorState what="your trackers" retry={() => q.refetch()} />
        : !q.data!.length ? <EmptyState icon="list" emptyTitle="Nothing tracked yet" emptyLine="For example: sleep (hours), water (glasses), walked outside (yes/no)." add={['Add something to track', '#new-tracker']} />
        : <ul className="list">{q.data!.map(t => <li key={t.id}><span className="grow"><strong>{t.name}</strong><span className="meta">{t.kind}{t.unit ? ` · ${t.unit}` : ''}</span></span>
          {t.active ? <Pill kind="success">On Today</Pill> : <Pill>Archived</Pill>}
          <a className="btn btn-ghost sm" href={href('new-tracker', { id: t.id })}>Edit</a>
          <button className="btn btn-ghost sm" onClick={() => setActive(t, !t.active)}>{t.active ? 'Archive' : 'Restore'}</button></li>)}</ul>}
    </Card>
  </>;
}

/** #new-tracker (and ?id= to edit). */
export function TrackerForm({ id }: { id?: string }) {
  const q = useTrackers();
  if (q.isLoading) return <Skeleton />;
  const t = q.data?.find(x => x.id === id);
  return <TrackerFormInner t={t} />;
}
function TrackerFormInner({ t }: { t?: Tracker }) {
  const refresh = useRefresh(); const { toast } = useToast(); const { navigate } = useRouter();
  const form = useForm({ initial: { name: t?.name ?? '', kind: t?.kind ?? '', unit: t?.unit ?? '' },
    rules: { name: v => (v.trim() ? undefined : 'Name what you want to track.'), kind: v => (v ? undefined : 'Choose how to record it.') },
    submit: async v => {
      if (t) await api.put(`/trackers/${t.id}`, { name: v.name, unit: v.unit }); else await api.post('/trackers', v);
      await refresh(); toast('Tracker saved.'); navigate('#trackers');
    } });
  return <FormPage form={form} back={['#trackers', 'Daily tracker']} eyebrow="Daily tracker" title={t ? 'Edit tracker' : 'Track something new'} submitLabel="Save tracker">
    <TextField f={form.field('name')} label="What to track" required help="For example: Sleep, Water, Walked outside, Mood." />
    {t ? <p className="meta">Recorded as {t.kind}. Create a new tracker to record it differently.</p>
      : <Select f={form.field('kind')} label="Record it as" required options={[['Yes/No', 'Yes / No'], ['Number', 'A number'], ['Text', 'A few words']]} />}
    {(t?.kind ?? form.values.kind) === 'Number' && <TextField f={form.field('unit')} label="Unit" help="For example: hours, glasses, km." />}
  </FormPage>;
}
