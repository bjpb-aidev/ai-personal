// F13 status dialogs: each carries only the decision field (CC-02). Reschedule needs a date, Delegate an owner, Remove confirms.
import { useState } from 'react';
import { Modal, useToast } from '../ui/feedback.tsx';
import { SubmitButton } from '../ui/form.tsx';
import { Ic } from '../ui/icons.tsx';
import { api, ApiError } from '../lib/api.ts';
import { usePeople, useRefresh } from '../lib/queries.ts';
import type { Action } from '../../shared/domain.ts';
import { addDays, shortDate } from '../../shared/dates.ts';

export type StatusDialogKind = 'Rescheduled' | 'Delegated' | 'Removed';

export function useSetStatus() {
  const refresh = useRefresh();
  const { toast } = useToast();
  return async (a: Pick<Action, 'id' | 'description' | 'status'>, body: Record<string, unknown>, opts: { undo?: boolean; quiet?: boolean; carryTo?: string } = {}) => {
    const prev = opts.carryTo ? 'Not started' : a.status;
    // A decision on a carried-forward task first puts it on that day's list, then applies the status (27 Oct 2026).
    const updated = await api.post<Action>(opts.carryTo ? `/days/${opts.carryTo}/pull/${a.id}` : `/actions/${a.id}/status`, body);
    await refresh();
    if (opts.quiet) return updated;
    const undo = { label: 'Undo', run: async () => { await api.post(`/actions/${a.id}/status`, { status: prev, undo: true, ...(prev === 'Rescheduled' ? { date: updated.rescheduledDate } : {}) }).catch(() => toast('Couldn’t undo.', 'error')); await refresh(); toast('Change undone.', 'info'); } };
    const msg = body.status === 'Completed' ? `Completed: ${a.description}.` : body.status === 'Rescheduled' ? `Rescheduled to ${shortDate(String(body.date))}.`
      : body.status === 'Delegated' ? `Delegated to ${updated.delegatedOwnerName}.` : body.status === 'Removed' ? 'Task removed from the list.' : `Status set to ${body.status}.`;
    // Undo can restore everything except a delegation, whose previous owner may not exist; prev state Rescheduled needs its date.
    toast(opts.carryTo ? `${msg} It’s on the day’s list.` : msg, 'success', opts.undo !== false && prev !== 'Rescheduled' && prev !== 'Delegated' ? undo : undefined);
    return updated;
  };
}

export function StatusDialog({ task, kind, today, onClose, carryTo }: { task: Action; kind: StatusDialogKind; today: string; onClose: () => void; carryTo?: string }) {
  const [date, setDate] = useState(addDays(today, 1));
  const [owner, setOwner] = useState('');
  const [newOwner, setNewOwner] = useState('');
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);
  const people = usePeople();
  const setStatus = useSetStatus();

  async function save() {
    if (kind === 'Rescheduled' && !date) { setError('Enter the new date.'); document.getElementById('sd-field')?.focus(); return; }
    if (kind === 'Delegated' && !owner && !newOwner.trim()) { setError('Choose who owns it.'); document.getElementById('sd-field')?.focus(); return; }
    setSaving(true);
    try {
      await setStatus(task, kind === 'Rescheduled' ? { status: kind, date } : kind === 'Delegated' ? { status: kind, ownerId: owner || undefined, newOwnerName: owner ? undefined : newOwner } : { status: kind }, { undo: kind === 'Removed', carryTo });
      onClose();
    } catch (e) {
      setError(e instanceof ApiError ? Object.values(e.errors)[0] ?? e.message : 'Couldn’t save.');
    } finally { setSaving(false); }
  }

  const title = kind === 'Rescheduled' ? 'Reschedule task' : kind === 'Delegated' ? 'Delegate task' : 'Remove this task?';
  return <Modal title={title} onClose={onClose} initialFocus={kind === 'Removed' ? '[data-safe]' : undefined}
    footer={<>
      <button className="btn btn-ghost" data-safe onClick={onClose}>{kind === 'Removed' ? 'Keep task' : 'Cancel'}</button>
      <SubmitButton saving={saving} type="button" onClick={save} kind={kind === 'Removed' ? 'btn-danger' : 'btn-primary'}>
        {kind === 'Rescheduled' ? 'Reschedule' : kind === 'Delegated' ? 'Delegate' : 'Remove'}</SubmitButton>
    </>}>
    <p className="muted">{task.description}</p>
    {kind === 'Removed' && <p>It leaves today’s active list. Its history is kept for your reviews.</p>}
    {kind === 'Rescheduled' && <div className={`field ${error ? 'invalid' : ''}`}>
      <label htmlFor="sd-field">New date <span className="req" aria-hidden="true">*</span></label>
      <input id="sd-field" type="date" value={date} min={today} aria-required="true" aria-describedby="sd-msg" onChange={e => { setDate(e.target.value); setError(''); }} />
      <span className="msg" id="sd-msg">{error && <><Ic name="alert" size="sm" />{error}</>}</span>
      {task.rescheduleCount > 0 && <span className="help">Rescheduled {task.rescheduleCount} time{task.rescheduleCount > 1 ? 's' : ''} so far.</span>}
    </div>}
    {kind === 'Delegated' && <>
      <div className={`field ${error ? 'invalid' : ''}`}>
        <label htmlFor="sd-field">Owner <span className="req" aria-hidden="true">*</span></label>
        <select id="sd-field" value={owner} aria-required="true" aria-describedby="sd-msg" onChange={e => { setOwner(e.target.value); setError(''); }}>
          <option value="">{people.data?.length ? 'Choose a person…' : 'No people yet — add one below'}</option>
          {people.data?.map(p => <option key={p.id} value={p.id}>{p.name}</option>)}
        </select>
        <span className="msg" id="sd-msg">{error && <><Ic name="alert" size="sm" />{error}</>}</span>
      </div>
      {!owner && <div className="field"><label htmlFor="sd-new">Or add a person</label>
        <input id="sd-new" value={newOwner} onChange={e => { setNewOwner(e.target.value); setError(''); }} placeholder="Name" /></div>}
      <p className="meta">Delegation is tracked privately. The person isn’t notified from My Compass.</p>
    </>}
  </Modal>;
}
