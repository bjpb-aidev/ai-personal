// CC-08 — one suggestion card for every AI suggestion, with Accept (primary), Change and Dismiss. Nothing changes until the user
// responds; deciding in one place removes the card everywhere (US-029-AC02).
import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Ic } from '../ui/icons.tsx';
import { Modal, useToast } from '../ui/feedback.tsx';
import { SubmitButton } from '../ui/form.tsx';
import { api } from '../lib/api.ts';
import { useRefresh } from '../lib/queries.ts';
import { href, useRouter } from '../lib/router.tsx';
import type { SuggestionCard } from '../../shared/domain.ts';

export function usePending() {
  return useQuery<{ cards: SuggestionCard[]; error: string | null }>({ queryKey: ['mentor', 'pending'], queryFn: () => api.get('/mentor/pending') });
}

const QUAD_LABEL: Record<string, string> = { I: 'Quadrant I · Do', II: 'Quadrant II · Schedule and protect', III: 'Quadrant III · Question, redirect or delegate', IV: 'Quadrant IV · Reduce or remove' };

export function SuggestionCardView({ card, showWhere = true }: { card: SuggestionCard; showWhere?: boolean }) {
  const [busy, setBusy] = useState('');
  const [dialog, setDialog] = useState(false);
  const refresh = useRefresh(); const { toast } = useToast(); const { navigate } = useRouter();

  async function act(label: string, fn: () => Promise<void>) {
    setBusy(label);
    try { await fn(); await refresh(); } catch (e) { toast(e instanceof Error ? e.message : 'Couldn’t save your decision.', 'error'); } finally { setBusy(''); }
  }
  const delegateNext = (id: string) => navigate(href('new-delegation', { task: card.itemKind === 'Action' ? card.itemId : undefined, adjustment: id }));

  const accept = () => act('accept', async () => {
    if (card.kind === 'adjustment') { const r = await api.post<{ start: string; end: string }>(`/suggestions/adjustment/${card.id}`, { decision: 'Accepted' }); toast(`Moved to ${r.start}–${r.end}.`); }
    if (card.kind === 'feasibility') {
      const r = await api.post<{ disposition: string }>(`/suggestions/feasibility/${card.id}`, { response: 'Accepted' });
      if (r.disposition === 'Delegate') { toast('Decision recorded. Now define the stewardship delegation.'); delegateNext(card.id); } else toast(`${r.disposition} recorded.`);
    }
    if (card.kind === 'quadrant') { await api.post(`/suggestions/quadrant/${card.itemKind}/${card.itemId}`, { response: 'Accepted' }); toast(`Placed in Quadrant ${card.suggestedQuadrant}.`); }
  });
  const dismiss = () => act('dismiss', async () => {
    if (card.kind === 'adjustment') { await api.post(`/suggestions/adjustment/${card.id}`, { decision: 'Rejected' }); toast('Suggestion dismissed. Your plan is unchanged.', 'info'); }
    if (card.kind === 'feasibility') { await api.post(`/suggestions/feasibility/${card.id}`, { response: 'Ignored' }); toast('Suggestion dismissed.', 'info'); }
    if (card.kind === 'quadrant') { await api.post(`/suggestions/quadrant/${card.itemKind}/${card.itemId}`, { response: 'Not adopted' }); toast('Suggestion dismissed. Your placement is unchanged.', 'info'); }
  });
  const change = () => card.kind === 'adjustment' ? navigate(href('revise-adjustment', { id: card.id })) : setDialog(true);

  return <div className="sug" role="group" aria-label={`Mentor suggestion: ${card.what}`}>
    <span className="ai-tag"><Ic name="sparkle" size="sm" /> Mentor suggestion · advisory</span>
    <p className="sug-what">{card.what}</p>
    {card.why && <p className="muted">{card.why}</p>}
    {card.tradeOff && <p className="meta"><strong>Trade-off:</strong> {card.tradeOff}</p>}
    <p className="meta">Principle: {card.principle}</p>
    {showWhere && <a className="where" href={`#${card.where[1]}`}>{card.where[0]} <Ic name="chev" size="sm" /></a>}
    <div className="actions">
      <SubmitButton type="button" saving={busy === 'accept'} onClick={accept}>Accept</SubmitButton>
      <button className="btn btn-ghost sm" type="button" onClick={change} disabled={!!busy}>Change</button>
      <SubmitButton type="button" kind="btn-ghost" saving={busy === 'dismiss'} onClick={dismiss}>Dismiss</SubmitButton>
    </div>
    {dialog && card.kind === 'feasibility' && <ChoiceDialog title="Change the decision" label="Decision" options={['Decline', 'Defer', 'Delegate']} initial={card.disposition ?? ''}
      onClose={() => setDialog(false)} onSave={v => act('change', async () => {
        await api.post(`/suggestions/feasibility/${card.id}`, { response: 'Changed', disposition: v }); setDialog(false);
        if (v === 'Delegate') { toast('Decision recorded. Now define the stewardship delegation.'); delegateNext(card.id); } else toast(`${v} recorded.`);
      })} />}
    {dialog && card.kind === 'quadrant' && <ChoiceDialog title="Choose a quadrant" label="Quadrant" options={['I', 'II', 'III', 'IV']} labels={QUAD_LABEL} initial={card.suggestedQuadrant ?? ''}
      onClose={() => setDialog(false)} onSave={v => act('change', async () => {
        await api.post(`/suggestions/quadrant/${card.itemKind}/${card.itemId}`, { response: 'Changed', quadrant: v }); setDialog(false); toast(`Placed in Quadrant ${v}.`);
      })} />}
  </div>;
}

/** A dialog that carries only the decision field (CC-02). */
export function ChoiceDialog({ title, label, options, labels, initial, onClose, onSave }: {
  title: string; label: string; options: string[]; labels?: Record<string, string>; initial: string; onClose: () => void; onSave: (v: string) => Promise<void> | void;
}) {
  const [v, setV] = useState(initial);
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);
  return <Modal title={title} onClose={onClose} footer={<><button className="btn btn-ghost" onClick={onClose}>Cancel</button>
    <SubmitButton type="button" saving={saving} onClick={async () => { if (!v) { setError(`Choose a ${label.toLowerCase()}.`); return; } setSaving(true); try { await onSave(v); } finally { setSaving(false); } }}>Save</SubmitButton></>}>
    <fieldset className={`field ${error ? 'invalid' : ''}`}><legend>{label} <span className="req" aria-hidden="true">*</span></legend>
      <div className="opts" style={{ flexDirection: 'column' }}>{options.map(o => <label key={o}><input type="radio" name="choice" checked={v === o} onChange={() => { setV(o); setError(''); }} /> {labels?.[o] ?? o}</label>)}</div>
      <span className="msg">{error && <><Ic name="alert" size="sm" />{error}</>}</span></fieldset>
  </Modal>;
}
