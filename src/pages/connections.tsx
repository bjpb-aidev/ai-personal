// SCR-022 Calendar Connections (US-019): read-only Google Calendar and Outlook via each calendar's secret iCal address (D-038).
// Test-before-save: Save appears only after a passing test on the current values; editing a tested value clears the test.
import { useEffect, useState } from 'react';
import type { ReactNode } from 'react';
import { Ic } from '../ui/icons.tsx';
import { Card, EmptyState, ErrorState, PageHeader, Skeleton, Status } from '../ui/components.tsx';
import { Modal, useToast } from '../ui/feedback.tsx';
import { SubmitButton } from '../ui/form.tsx';
import { api, ApiError } from '../lib/api.ts';
import { useConnections, useRefresh } from '../lib/queries.ts';
import { href, useRouter } from '../lib/router.tsx';
import { PROVIDER } from '../../shared/domain.ts';
import type { Connection } from '../../shared/domain.ts';
import { srcShort } from './external.tsx';

const HOW: Record<string, string> = {
  'Google Calendar': 'In Google Calendar on the web: Settings › your calendar › Integrate calendar › “Secret address in iCal format”.',
  'Microsoft Outlook': 'In Outlook on the web: Settings › Calendar › Shared calendars › Publish a calendar › choose “Can view all details” › copy the ICS link.'
};

export function ConnectionsPage() {
  const q = useConnections();
  const { route, setParams } = useRouter();
  const sel = route.params.id ?? (route.params.new ? 'new' : q.data?.[0]?.id ?? 'new');
  const current = q.data?.find(c => c.id === sel) ?? null;
  return <>
    <PageHeader eyebrow="System Administration" title="Calendar Connections"
      sub="Read-only: My Compass reads your Google Calendar and Outlook events and never creates, changes or deletes them."
      actions={<button className="btn btn-outline" onClick={() => setParams({ id: null, new: '1' })}><Ic name="plus" size="sm" /> Add connection</button>} />
    <div className="split">
      <Card title="Connections" icon="link" raw>
        {q.isLoading ? <Skeleton /> : q.isError ? <ErrorState what="connections" retry={() => q.refetch()} />
          : !q.data!.length ? <EmptyState icon="link" emptyTitle="No calendars connected" emptyLine="Connect Google Calendar or Outlook to see those commitments beside your plan." />
          : <ul className="list">{q.data!.map(c => <li key={c.id} style={{ cursor: 'pointer', background: c.id === sel ? 'var(--surface-hover)' : undefined }}>
            <span className="grow"><a href={href('connections', { id: c.id })}><strong>{c.provider}</strong></a>
              <span className="meta">{c.account}{c.calendarName ? ` · ${c.calendarName}` : ''}</span>
              <span className="meta">Last retrieved {c.lastRefreshedAt ? new Date(c.lastRefreshedAt).toLocaleString([], { dateStyle: 'medium', timeStyle: 'short' }) : 'never'} · {c.eventCount} events</span>
              {c.lastError && c.status !== 'Connected' && <span className="meta" style={{ color: 'var(--badge-danger-fg)' }}>{c.lastError}</span>}</span>
            <Status s={c.status} /></li>)}</ul>}
      </Card>
      {!q.isLoading && <ConnectionForm key={sel} conn={current} />}
    </div>
  </>;
}

function ConnectionForm({ conn }: { conn: Connection | null }) {
  const initial = { provider: conn?.provider ?? 'Google Calendar', account: conn?.account ?? '', calendarName: conn?.calendarName ?? '', url: '' };
  const [v, setV] = useState(initial);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [test, setTest] = useState<{ ok: boolean; message: string; key: string } | null>(null);
  const [busy, setBusy] = useState<'' | 'test' | 'save'>('');
  const [confirm, setConfirm] = useState(false);
  const { toast } = useToast(); const refresh = useRefresh(); const { navigate } = useRouter();
  const key = JSON.stringify(v);
  const passed = test?.ok && test.key === key;

  useEffect(() => { // editing a tested value invalidates the test (US-019-AC04)
    if (test?.ok && test.key !== key) { setTest(null); toast('You changed a tested value. Test the configuration again before saving.', 'info'); }
  }, [key]); // eslint-disable-line react-hooks/exhaustive-deps

  const set = (k: keyof typeof v, val: string) => { setV(x => ({ ...x, [k]: val })); setErrors(e => { const n = { ...e }; delete n[k]; return n; }); };
  const body = { ...v, id: conn?.id };
  async function run(kind: 'test' | 'save') {
    setBusy(kind);
    try {
      if (kind === 'test') {
        const r = await api.post<{ ok: boolean; message: string }>('/connections/test', body);
        setTest({ ...r, key }); setErrors({});
      } else {
        const r = conn ? await api.put<{ id: string }>(`/connections/${conn.id}`, body) : await api.post<{ id: string }>('/connections', body);
        await refresh(); toast(`${v.provider} connected read-only.`); navigate(href('connections', { id: r.id }));
      }
    } catch (e) {
      if (e instanceof ApiError && Object.keys(e.errors).length) { setErrors(e.errors); setTest(null); document.getElementById(`cx-${Object.keys(e.errors)[0]}`)?.focus(); }
      else toast(e instanceof Error ? e.message : 'Something went wrong.', 'error');
    } finally { setBusy(''); }
  }
  async function disconnect() {
    try { await api.post(`/connections/${conn!.id}/disconnect`); await refresh(); toast(`${conn!.provider} disconnected. Earlier copies are kept for your audit trail.`); setConfirm(false); }
    catch { toast('Couldn’t disconnect.', 'error'); }
  }
  const field = (k: keyof typeof v, label: string, input: ReactNode, help?: string, required = true) => <div className={`field ${errors[k] ? 'invalid' : ''}`}>
    <label htmlFor={`cx-${k}`}>{label} {required && <span className="req" aria-hidden="true">*</span>}</label>{input}
    {help && <span className="help">{help}</span>}
    <span className="msg" id={`cx-${k}-msg`} role={errors[k] ? 'alert' : undefined}>{errors[k] && <><Ic name="alert" size="sm" />{errors[k]}</>}</span></div>;

  return <Card title={conn ? `${srcShort(conn.provider)} settings` : 'New connection'} icon="calendar">
    <div className="form">
      {field('provider', 'Provider', <select id="cx-provider" value={v.provider} disabled={!!conn} onChange={e => set('provider', e.target.value)}>{PROVIDER.map(p => <option key={p}>{p}</option>)}</select>)}
      {field('account', 'Account', <input id="cx-account" type="email" value={v.account} placeholder="name@example.com" aria-describedby="cx-account-msg" onChange={e => set('account', e.target.value)} />, 'The email address the calendar belongs to.')}
      {field('calendarName', 'Calendar', <input id="cx-calendarName" value={v.calendarName} placeholder="e.g. Work" onChange={e => set('calendarName', e.target.value)} />, 'Optional label for this calendar.', false)}
      {field('url', conn?.hasCredential ? 'Replace secret address' : 'Secret address in iCal format',
        <input id="cx-url" type="password" autoComplete="off" value={v.url} placeholder={conn?.hasCredential ? 'Encrypted at rest — paste a new address to replace it' : 'https://…/basic.ics'} aria-describedby="cx-url-msg" onChange={e => set('url', e.target.value)} />,
        HOW[v.provider], !conn?.hasCredential)}
      <p className="meta"><Ic name="shield" size="sm" /> Access token: {conn?.hasCredential ? 'Encrypted at rest. It is never shown.' : 'Stored encrypted at rest once saved. It is never shown.'}</p>
      <p className="meta"><Ic name="clock" size="sm" /> Events are retrieved when you open Today or the Calendar, or start weekly planning. There is no background refresh.</p>
      {test && <div className={`past-banner`} role="status" style={test.ok ? { borderColor: 'var(--color-success)', background: 'var(--badge-success-bg)', color: 'var(--badge-success-fg)' } : { borderColor: 'var(--color-danger)', background: 'var(--badge-danger-bg)', color: 'var(--badge-danger-fg)' }}>
        <Ic name={test.ok ? 'check' : 'alert'} size="sm" /><span>{test.ok ? test.message : `Test failed. ${test.message}`}</span></div>}
      <div className="actions">
        <button className="btn btn-ghost" type="button" onClick={() => { setV(initial); setTest(null); setErrors({}); }}>Reset</button>
        <SubmitButton type="button" saving={busy === 'test'} kind={passed ? 'btn-outline' : 'btn-primary'} onClick={() => run('test')}>Test Configuration</SubmitButton>
        {passed && <SubmitButton type="button" saving={busy === 'save'} onClick={() => run('save')}>Save</SubmitButton>}
        {conn && conn.status !== 'Disconnected' && <button className="btn btn-ghost" type="button" style={{ marginLeft: 'auto' }} onClick={() => setConfirm(true)}>Disconnect</button>}
      </div>
    </div>
    {confirm && conn && <Modal title={`Disconnect ${conn.provider}?`} onClose={() => setConfirm(false)} initialFocus="[data-safe]"
      footer={<><button className="btn btn-primary" data-safe onClick={() => setConfirm(false)}>Keep connected</button><button className="btn btn-warning" onClick={disconnect}>Disconnect</button></>}>
      <p>Its events stop showing in My Compass and the secret address is deleted. Copies already retrieved are kept for your audit trail.</p></Modal>}
  </Card>;
}
