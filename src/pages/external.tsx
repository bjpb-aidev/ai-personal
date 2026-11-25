// Shared bits for read-only external calendars (US-020).
import { Ic } from '../ui/icons.tsx';
import { useConnections } from '../lib/queries.ts';
import { href } from '../lib/router.tsx';
import type { Connection, Provider } from '../../shared/domain.ts';

export const srcShort = (p: Provider) => (p === 'Microsoft Outlook' ? 'Outlook' : 'Google');
/** Appointment shade by source (owner request, 25 Nov 2026): Outlook blue, Google orange, My Compass green. */
export const srcClass = (p: Provider) => (p === 'Microsoft Outlook' ? 'src-outlook' : 'src-google');
const ENTRY_CAT: Record<string, string> = { 'Big Rock': 'bigrock', 'Focused work': 'focus', 'Relationship activity': 'relationship', 'Renewal activity': 'renewal', 'Personal commitment': 'personal' };
/** The category dot kept on green My Compass entries, so the category still shows. */
export const CatDot = ({ category }: { category: string }) => <span className={`cat-dot c-${ENTRY_CAT[category] ?? 'focus'}`} title={category} aria-hidden="true" />;
/** Outlook · Google · My Compass key, shown on Calendar and Month. */
export const SourceLegend = () => <span className="src-legend" aria-label="Appointment colours">
  <span><i className="sw src-outlook" />Outlook</span><span><i className="sw src-google" />Google Calendar</span><span><i className="sw src-compass" />My Compass</span></span>;

const ago = (iso: string | null) => {
  if (!iso) return 'not yet';
  const d = new Date(iso), now = new Date();
  const time = d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
  return d.toDateString() === now.toDateString() ? `today ${time}` : `${d.toLocaleDateString([], { day: 'numeric', month: 'short' })} ${time}`;
};

/** "Calendars last retrieved …" plus a warning with a fix link whenever a connection isn't Connected (US-020-AC05, AC07). */
export function Freshness() {
  const q = useConnections();
  const conns = (q.data ?? []).filter(c => c.status !== 'Disconnected');
  if (q.isLoading) return null;
  if (!conns.length) return <p className="fresh meta"><Ic name="info" size="sm" /><span>Google Calendar and Outlook aren’t connected. <a href="#connections">Connect them</a> to see their events here, read-only.</span></p>;
  const bad: Connection[] = conns.filter(c => c.status !== 'Connected');
  return <>
    <p className="fresh meta"><Ic name="refresh" size="sm" /><span>Calendars last retrieved: {conns.map(c => `${srcShort(c.provider)} ${ago(c.lastRefreshedAt)}`).join(' · ')}</span></p>
    {bad.length > 0 && <div className="past-banner" role="status" style={{ borderColor: 'var(--color-secondary-sunray)', background: 'var(--badge-warning-bg)', color: 'var(--badge-warning-fg)' }}>
      <Ic name="alert" size="sm" />
      <span>{bad.map(c => `${srcShort(c.provider)} ${c.status === 'Needs re-authorisation' ? 'needs re-authorisation' : 'couldn’t be read'}`).join('; ')}. Its events may be out of date.</span>
      <a href={href('connections', { id: bad[0].id })}>Fix connection</a>
    </div>}
  </>;
}
