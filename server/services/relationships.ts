// F12 Circle of Influence; M4 relationships and enabling others (F20–F24); F27 Sharpen the Saw.
// Notes about other people are private to the user; Singapore PDPA obligations apply (D-007, D-024).
import type { Db, Row } from '../db.ts';
import { Check, NotFoundError, text } from '../http.ts';
import { plannerUser } from '../context.ts';
import { DIMENSION } from '../../shared/domain.ts';
import type { Concern, Delegation, Deposit, PersonSummary, Preparation, Renewal, Synergy, VoicePlan } from '../../shared/domain.ts';
import { isDate, isTime, weekStartOf } from '../../shared/dates.ts';
import { createPeople } from './direction.ts';
import { ensureWeek, getAction, setStatus } from './planning.ts';

const day = (iso: string) => iso.slice(0, 10);

/** A person chosen from the picker, or added by name ("Add person", D-039). */
function personFrom(db: Db, c: Check, field: string, body: Row, idKey: string, nameKey: string, message: string): string | null {
  const id = text(body[idKey]);
  if (id) { if (!db.get('SELECT id FROM person WHERE id = ?', id)) c.fail(field, message); return id; }
  if (text(body[nameKey])) return '__new__';
  c.fail(field, message);
  return null;
}
const resolvePerson = (db: Db, id: string | null, body: Row, nameKey: string) => (id === '__new__' ? createPeople(db, [body[nameKey]])[0] : id!);

// ---------- F12 Circle of Influence (D-013) ----------
export const listConcerns = (db: Db): Concern[] => db.all<Row>('SELECT * FROM influence_concern ORDER BY created_at DESC')
  .map(r => ({ id: r.id as string, concern: r.concern as string, status: r.influence_status as Concern['status'], action: r.proactive_action as string | null, recorded: r.created_at as string }));

export function saveConcern(db: Db, body: Row) {
  const concern = text(body.concern), action = text(body.action);
  const c = new Check().require('concern', concern, 'Enter the concern.');
  if (body.inInfluence !== 'yes' && body.inInfluence !== 'no') c.fail('inInfluence', 'Choose whether any action is within your influence.');
  if (body.inInfluence === 'yes' && !action) c.fail('action', 'Enter the next step you can take.');
  c.done();
  return db.tx(() => db.insert('influence_concern', {
    concern, influence_status: body.inInfluence === 'yes' ? 'Action identified' : 'Outside my influence',
    proactive_action: body.inInfluence === 'yes' ? action : null
  }));
}

// ---------- F20 Emotional Bank Account deposits ----------
const DEPOSIT_SQL = `SELECT d.*, p.display_name, w.week_start FROM emotional_bank_account_deposit d JOIN person p ON p.id = d.person_id JOIN weekly_plan w ON w.id = d.weekly_plan_id`;
const toDeposit = (r: Row): Deposit => ({ id: r.id as string, personId: r.person_id as string, personName: r.display_name as string, description: r.deposit_description as string,
  date: r.planned_date as string, kept: !!r.is_kept, weekStart: r.week_start as string });

export const depositsBetween = (db: Db, from: string, to: string) => db.all(`${DEPOSIT_SQL} WHERE d.planned_date BETWEEN ? AND ? ORDER BY d.planned_date, d.created_at`, from, to).map(toDeposit);
export const depositsFor = (db: Db, personId: string) => db.all(`${DEPOSIT_SQL} WHERE d.person_id = ? ORDER BY d.planned_date DESC`, personId).map(toDeposit);

export function saveDeposit(db: Db, body: Row) {
  const description = text(body.description);
  const c = new Check();
  const pid = personFrom(db, c, 'personId', body, 'personId', 'newPersonName', 'Choose the relationship.');
  c.require('description', description, 'Describe the planned deposit.');
  if (!isDate(body.date)) c.fail('date', 'Choose the planned date.');
  c.done();
  return db.tx(() => db.insert('emotional_bank_account_deposit', {
    weekly_plan_id: ensureWeek(db, weekStartOf(body.date as string, plannerUser(db).weekStartDay)),
    person_id: resolvePerson(db, pid, body, 'newPersonName'), deposit_description: description, planned_date: body.date, is_kept: 0
  }));
}

export function setDepositKept(db: Db, id: string, kept: boolean) {
  db.tx(() => {
    if (!db.get('SELECT id FROM emotional_bank_account_deposit WHERE id = ?', id)) throw new NotFoundError('Deposit');
    db.update('emotional_bank_account_deposit', id, { is_kept: kept ? 1 : 0 });
  });
}

// ---------- F21 Seek First to Understand; F22 Synergy ----------
export function listPreparations(db: Db): Preparation[] {
  const parties = db.all<Row>(`SELECT pp.*, p.display_name FROM preparation_party pp JOIN person p ON p.id = pp.person_id ORDER BY pp.created_at`);
  return db.all<Row>('SELECT * FROM seek_first_preparation ORDER BY created_at DESC').map(r => ({
    id: r.id as string, subject: r.conversation_subject as string, date: day(r.created_at as string),
    parties: parties.filter(p => p.seek_first_preparation_id === r.id).map(p => ({ personId: p.person_id as string, personName: p.display_name as string, needs: p.needs_to_understand as string, winWin: p.win_win_meaning as string | null }))
  }));
}

/** One party per form submission (D-041 open; the data model allows more). */
export function savePreparation(db: Db, body: Row) {
  const subject = text(body.subject), needs = text(body.needs);
  const c = new Check().require('subject', subject, 'Enter what the conversation is about.');
  const pid = personFrom(db, c, 'personId', body, 'personId', 'newPersonName', 'Choose the other party.');
  c.require('needs', needs, 'Write what you need to understand about their needs.');
  c.done();
  return db.tx(() => {
    const id = db.insert('seek_first_preparation', { conversation_subject: subject });
    db.insert('preparation_party', { seek_first_preparation_id: id, person_id: resolvePerson(db, pid, body, 'newPersonName'), needs_to_understand: needs, win_win_meaning: text(body.winWin) });
    return id;
  });
}

export const listSynergy = (db: Db): Synergy[] => db.all<Row>('SELECT * FROM synergy_outcome ORDER BY created_at DESC').map(r => ({
  id: r.id as string, perspectives: r.perspectives_contributed as string, options: r.third_alternative_options as string | null, outcome: r.agreed_outcome as string, date: day(r.created_at as string)
}));

export function saveSynergy(db: Db, body: Row) {
  const perspectives = text(body.perspectives), outcome = text(body.outcome);
  new Check().require('perspectives', perspectives, 'Record the perspectives contributed.').require('outcome', outcome, 'Record the agreed outcome.').done();
  return db.tx(() => db.insert('synergy_outcome', { perspectives_contributed: perspectives, third_alternative_options: text(body.options), agreed_outcome: outcome }));
}

// ---------- F23 Stewardship delegation ----------
const DELEGATION_SQL = `SELECT s.*, p.display_name, a.description AS action_desc FROM stewardship_delegation s JOIN person p ON p.id = s.owner_id LEFT JOIN action a ON a.id = s.action_id`;
const toDelegation = (r: Row): Delegation => ({ id: r.id as string, ownerId: r.owner_id as string, ownerName: r.display_name as string, result: r.desired_result as string,
  purpose: r.purpose as string | null, guidelines: r.guidelines as string | null, actionId: r.action_id as string | null, actionDescription: r.action_desc as string | null, date: day(r.created_at as string) });
export const listDelegations = (db: Db) => db.all(`${DELEGATION_SQL} ORDER BY s.created_at DESC`).map(toDelegation);

/** The related task shows the named owner (F23 → F13): it is set to Delegated if it isn't already. The delegate isn't notified. */
export function saveDelegation(db: Db, body: Row) {
  const result = text(body.result);
  const c = new Check();
  const pid = personFrom(db, c, 'ownerId', body, 'ownerId', 'newOwnerName', 'Choose who owns the result.');
  c.require('result', result, 'Describe the desired result.');
  const actionId = text(body.actionId);
  if (actionId && !db.get('SELECT id FROM action WHERE id = ?', actionId)) c.fail('actionId', 'Choose a task.');
  c.done();
  return db.tx(() => {
    const owner = resolvePerson(db, pid, body, 'newOwnerName');
    const id = db.insert('stewardship_delegation', { owner_id: owner, desired_result: result, purpose: text(body.purpose), guidelines: text(body.guidelines), action_id: actionId });
    // Delegation chosen in plan feasibility: the item references its stewardship agreement (US-027-AC03).
    const item = text(body.planAdjustmentItemId);
    if (item && db.get(`SELECT id FROM plan_adjustment_item WHERE id = ? AND disposition = 'Delegate'`, item)) db.update('plan_adjustment_item', item, { stewardship_delegation_id: id });
    if (actionId) {
      const a = getAction(db, actionId);
      if (a.status !== 'Delegated' || a.delegatedOwnerId !== owner) setStatus(db, actionId, { status: 'Delegated', ownerId: owner });
    }
    return id;
  });
}

// ---------- F24 Inspire others to find their voice ----------
const VOICE_SQL = `SELECT v.*, p.display_name FROM voice_development_plan v JOIN person p ON p.id = v.person_id`;
const toVoicePlan = (r: Row): VoicePlan => ({ id: r.id as string, personId: r.person_id as string, personName: r.display_name as string, strengths: r.strengths as string | null,
  action: r.development_action as string, purpose: r.shared_purpose as string | null });
export const listVoicePlans = (db: Db) => db.all(`${VOICE_SQL} ORDER BY p.display_name COLLATE NOCASE`).map(toVoicePlan);

export function saveVoicePlan(db: Db, body: Row) {
  const action = text(body.action);
  const c = new Check();
  const pid = personFrom(db, c, 'personId', body, 'personId', 'newPersonName', 'Choose the person.');
  c.require('action', action, 'Describe the development action.');
  c.done();
  return db.tx(() => db.insert('voice_development_plan', { person_id: resolvePerson(db, pid, body, 'newPersonName'), strengths: text(body.strengths), development_action: action, shared_purpose: text(body.purpose) }));
}

// ---------- F27 Sharpen the Saw (D-023) ----------
const RENEWAL_SQL = `SELECT r.*, w.week_start FROM renewal_commitment r JOIN weekly_plan w ON w.id = r.weekly_plan_id`;
const toRenewal = (r: Row): Renewal => ({ id: r.id as string, dimension: r.dimension as Renewal['dimension'], activity: r.activity as string, date: r.planned_date as string | null,
  time: r.planned_time as string | null, reflection: r.reflection as string | null, done: !!r.is_completed, weekStart: r.week_start as string });
export const renewalForWeek = (db: Db, weekStart: string) => db.all(`${RENEWAL_SQL} WHERE w.week_start = ? ORDER BY COALESCE(r.planned_date, '9999'), r.planned_time, r.created_at`, weekStart).map(toRenewal);
export const renewalOn = (db: Db, date: string) => db.all(`${RENEWAL_SQL} WHERE r.planned_date = ? ORDER BY r.planned_time`, date).map(toRenewal);

/** Planned in the week of its planned date, or the week being planned when no date is given. */
export function saveRenewal(db: Db, body: Row) {
  const activity = text(body.activity);
  const c = new Check()
    .require('dimension', body.dimension, 'Choose the dimension.').oneOf('dimension', body.dimension, DIMENSION, 'Choose the dimension.')
    .require('activity', activity, 'Describe the renewal activity.');
  if (text(body.date) && !isDate(body.date)) c.fail('date', 'Enter a valid date.');
  if (text(body.time) && !isTime(body.time)) c.fail('time', 'Enter a valid time.');
  if (text(body.time) && !text(body.date)) c.fail('date', 'Choose the day for this time.');
  if (!text(body.date) && !isDate(body.weekStart)) c.fail('date', 'Choose the day.');
  c.done();
  const week = text(body.date) ? weekStartOf(body.date as string, plannerUser(db).weekStartDay) : (body.weekStart as string);
  return db.tx(() => db.insert('renewal_commitment', {
    weekly_plan_id: ensureWeek(db, week), dimension: body.dimension, activity, planned_date: text(body.date), planned_time: text(body.time), reflection: text(body.reflection), is_completed: 0
  }));
}

export function setRenewalDone(db: Db, id: string, done: boolean) {
  db.tx(() => {
    if (!db.get('SELECT id FROM renewal_commitment WHERE id = ?', id)) throw new NotFoundError('Renewal activity');
    db.update('renewal_commitment', id, { is_completed: done ? 1 : 0 });
  });
}

// ---------- People (SCR-010, SCR-011) ----------
export function listPeopleSummary(db: Db, todayIso: string): PersonSummary[] {
  const roles = db.all<Row>(`SELECT rip.person_id, r.id, r.name FROM role_important_person rip JOIN role r ON r.id = rip.role_id ORDER BY r.name`);
  const deposits = db.all(`${DEPOSIT_SQL} ORDER BY d.planned_date`).map(toDeposit);
  return db.all<Row>('SELECT * FROM person ORDER BY display_name COLLATE NOCASE').map(p => {
    const mine = deposits.filter(d => d.personId === p.id);
    return {
      id: p.id as string, name: p.display_name as string, relationshipNote: p.relationship_note as string | null,
      roles: roles.filter(r => r.person_id === p.id).map(r => ({ id: r.id as string, name: r.name as string })),
      lastDeposit: [...mine].reverse().find(d => d.kept || d.date < todayIso) ?? null,
      nextDeposit: mine.find(d => !d.kept && d.date >= todayIso) ?? null
    };
  });
}

export function getPerson(db: Db, id: string, todayIso: string) {
  const p = listPeopleSummary(db, todayIso).find(x => x.id === id);
  if (!p) throw new NotFoundError('Person');
  return {
    person: p, deposits: depositsFor(db, id),
    delegations: db.all(`${DELEGATION_SQL} WHERE s.owner_id = ? ORDER BY s.created_at DESC`, id).map(toDelegation),
    voicePlans: db.all(`${VOICE_SQL} WHERE v.person_id = ?`, id).map(toVoicePlan)
  };
}
