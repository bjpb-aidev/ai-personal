// M1 — Purpose and Direction: F01 values, F02 mission, F03 voice, F04 roles, F05 goals.
import type { Db, Row } from '../db.ts';
import { Check, ConflictError, NotFoundError, text } from '../http.ts';
import { GOAL_STATUS } from '../../shared/domain.ts';
import type { ContributionStatement, Goal, GoalReview, MissionStatement, Person, Role, Value } from '../../shared/domain.ts';
import { isDate } from '../../shared/dates.ts';

// ---------- Values (F01) ----------
const toValue = (r: Row): Value => ({ id: r.id as string, name: r.name as string, meaning: r.meaning as string | null, behaviour: r.behaviour as string | null, createdAt: r.created_at as string });

/** Values, with how many tasks and notes link to each (owner request, 28 Oct 2026: the Values tab shows where a value is lived). */
export const listValues = (db: Db) => db.all<Row>(`SELECT v.*,
    (SELECT COUNT(DISTINCT l.action_id) FROM action_link l JOIN action a ON a.id = l.action_id WHERE l.value_id = v.id AND a.status <> 'Removed') AS linked_tasks,
    (SELECT COUNT(DISTINCT l.daily_note_id) FROM daily_note_link l WHERE l.value_id = v.id) AS linked_notes
    FROM value v ORDER BY v.created_at`).map(r => ({ ...toValue(r), linkedTasks: Number(r.linked_tasks), linkedNotes: Number(r.linked_notes) }));

export function saveValue(db: Db, body: Row, id?: string) {
  const name = text(body.name);
  new Check().require('name', name, 'Enter the value.').done();
  const values = { name, meaning: text(body.meaning), behaviour: text(body.behaviour) };
  return db.tx(() => {
    if (id) {
      if (!db.get('SELECT id FROM value WHERE id = ?', id)) throw new NotFoundError('Value');
      db.update('value', id, values);
      return id;
    }
    return db.insert('value', values);
  });
}

// ---------- Mission (F02) and Voice (F03): each save is a new version; exactly one current (D-022) ----------
const toMission = (r: Row): MissionStatement => ({
  id: r.id as string, version: Number(r.version), isCurrent: !!r.is_current, text: r.statement as string,
  contribution: r.contribution as string | null, character: r.character as string | null,
  relationships: r.relationships as string | null, boundaries: r.boundaries as string | null, createdAt: r.created_at as string
});

export function getMission(db: Db) {
  const all = db.all('SELECT * FROM mission_statement ORDER BY version DESC').map(toMission);
  return { current: all.find(m => m.isCurrent) ?? null, earlier: all.filter(m => !m.isCurrent), nextVersion: (all[0]?.version ?? 0) + 1 };
}

export function saveMission(db: Db, body: Row) {
  const statement = text(body.text);
  new Check().require('text', statement, 'Enter your mission statement.').done();
  return db.tx(() => {
    const prev = db.get<Row>('SELECT id, version FROM mission_statement WHERE is_current = 1');
    const version = Number((db.get<Row>('SELECT COALESCE(MAX(version), 0) AS v FROM mission_statement')!).v) + 1;
    if (prev) db.update('mission_statement', prev.id as string, { is_current: 0 });
    const id = db.insert('mission_statement', {
      version, is_current: 1, statement,
      contribution: text(body.contribution), character: text(body.character),
      relationships: text(body.relationships), boundaries: text(body.boundaries)
    });
    db.audit('Version saved', prev ? `Mission statement version ${version} saved; version ${prev.version} kept` : `Mission statement version ${version} saved`, 'F02');
    return { id, version };
  });
}

const toVoice = (r: Row): ContributionStatement => ({
  id: r.id as string, version: Number(r.version), isCurrent: !!r.is_current, purpose: r.purpose as string,
  capabilities: r.capabilities as string | null, contribution: r.contribution as string | null, createdAt: r.created_at as string
});

export const getVoice = (db: Db) => {
  const r = db.get('SELECT * FROM contribution_statement WHERE is_current = 1');
  return r ? toVoice(r) : null;
};

export function saveVoice(db: Db, body: Row) {
  const purpose = text(body.purpose);
  new Check().require('purpose', purpose, 'Enter your purpose.').done();
  return db.tx(() => {
    const prev = db.get<Row>('SELECT id FROM contribution_statement WHERE is_current = 1');
    const version = Number((db.get<Row>('SELECT COALESCE(MAX(version), 0) AS v FROM contribution_statement')!).v) + 1;
    if (prev) db.update('contribution_statement', prev.id as string, { is_current: 0 });
    return db.insert('contribution_statement', { version, is_current: 1, purpose, capabilities: text(body.capabilities), contribution: text(body.contribution) });
  });
}

// ---------- People ----------
const toPerson = (r: Row): Person => ({ id: r.id as string, name: r.display_name as string, relationshipNote: r.relationship_note as string | null });
export const listPeople = (db: Db) => db.all('SELECT * FROM person ORDER BY display_name COLLATE NOCASE').map(toPerson);

/** Creates people named inline in a picker ("Add person"); D-039 is open, this follows its first option. */
export function createPeople(db: Db, names: unknown): string[] {
  const list = Array.isArray(names) ? names : [];
  return list.map(n => text(n)).filter((n): n is string => !!n).map(name => {
    const existing = db.get<Row>('SELECT id FROM person WHERE display_name = ? COLLATE NOCASE', name);
    return existing ? (existing.id as string) : db.insert('person', { display_name: name });
  });
}

export function savePerson(db: Db, body: Row) {
  const name = text(body.name);
  new Check().require('name', name, 'Enter the person’s name.').done();
  return db.tx(() => db.insert('person', { display_name: name, relationship_note: text(body.relationshipNote) }));
}

// ---------- Roles (F04) ----------
export function listRoles(db: Db): Role[] {
  const people = db.all<Row>(`SELECT rip.role_id, p.* FROM role_important_person rip JOIN person p ON p.id = rip.person_id ORDER BY p.display_name`);
  return db.all<Row>(`SELECT r.*, (SELECT COUNT(*) FROM goal g WHERE g.role_id = r.id AND g.status = 'Active') AS active_goals FROM role r ORDER BY r.name COLLATE NOCASE`)
    .map(r => ({
      id: r.id as string, name: r.name as string, responsibilities: r.responsibilities as string | null,
      desiredContribution: r.desired_contribution as string | null, isActive: !!r.is_active,
      people: people.filter(p => p.role_id === r.id).map(toPerson), activeGoals: Number(r.active_goals)
    }));
}

export function saveRole(db: Db, body: Row) {
  const name = text(body.name);
  new Check().require('name', name, 'Enter the role name.').done();
  return db.tx(() => {
    const id = db.insert('role', { name, responsibilities: text(body.responsibilities), desired_contribution: text(body.desiredContribution), is_active: 1 });
    const ids = new Set<string>([...(Array.isArray(body.personIds) ? body.personIds as string[] : []), ...createPeople(db, body.newPeople)]);
    for (const pid of ids) {
      if (!db.get('SELECT id FROM person WHERE id = ?', pid)) continue;
      db.insert('role_important_person', { role_id: id, person_id: pid });
    }
    return id;
  });
}

/** Mark a role inactive; blocked while it has Active goals (D-011, US-007-AC04). History stays linked. */
export function deactivateRole(db: Db, id: string) {
  return db.tx(() => {
    const r = db.get<Row>('SELECT * FROM role WHERE id = ?', id);
    if (!r) throw new NotFoundError('Role');
    const n = Number(db.get<Row>(`SELECT COUNT(*) AS n FROM goal WHERE role_id = ? AND status = 'Active'`, id)!.n);
    if (n > 0) throw new ConflictError(`${n} active goal${n > 1 ? 's' : ''} still belong${n > 1 ? '' : 's'} to this role. Close them or move them to another role first.`);
    db.update('role', id, { is_active: 0 });
  });
}

const activeRole = (db: Db, id: unknown) => typeof id === 'string' && !!db.get(`SELECT id FROM role WHERE id = ? AND is_active = 1`, id);

// ---------- Goals (F05) ----------
const GOAL_SQL = `SELECT g.*, r.name AS role_name FROM goal g JOIN role r ON r.id = g.role_id`;
const toGoal = (r: Row): Goal => ({
  id: r.id as string, roleId: r.role_id as string, roleName: r.role_name as string, outcome: r.desired_outcome as string,
  measure: r.success_measure as string | null, targetDate: r.target_date as string | null, milestone: r.next_milestone as string | null,
  reviewDate: r.review_date as string | null, status: r.status as Goal['status']
});

export const listGoals = (db: Db) => db.all(`${GOAL_SQL} ORDER BY g.created_at`).map(toGoal);

export function getGoal(db: Db, id: string) {
  const r = db.get(`${GOAL_SQL} WHERE g.id = ?`, id);
  if (!r) throw new NotFoundError('Goal');
  const bigRocks = db.all<Row>(`SELECT b.id, b.title, b.intended_result, b.status, w.week_start FROM big_rock b JOIN weekly_plan w ON w.id = b.weekly_plan_id WHERE b.goal_id = ? ORDER BY w.week_start DESC`, id)
    .map(b => ({ id: b.id as string, title: b.title as string, result: b.intended_result as string, status: b.status as string, weekStart: b.week_start as string }));
  const reviews: GoalReview[] = db.all<Row>('SELECT * FROM goal_review WHERE goal_id = ? ORDER BY reviewed_on DESC', id)
    .map(v => ({ id: v.id as string, goalId: id, reviewedOn: v.reviewed_on as string, assessment: v.progress_assessment as string, decision: v.decision as string }));
  return { goal: toGoal(r), bigRocks, reviews };
}

export function saveGoal(db: Db, body: Row, id?: string) {
  const outcome = text(body.outcome);
  const c = new Check()
    .require('outcome', outcome, 'Enter the desired outcome.');
  const keepsRole = !!id && !!db.get('SELECT id FROM goal WHERE id = ? AND role_id = ?', id, body.roleId);
  if (!keepsRole && !activeRole(db, body.roleId)) c.fail('roleId', 'Choose the role this goal serves.');
  for (const f of ['targetDate', 'reviewDate'] as const) if (text(body[f]) && !isDate(body[f])) c.fail(f, 'Enter a valid date.');
  if (id && body.status !== undefined) c.oneOf('status', body.status, GOAL_STATUS, 'Choose a valid status.');
  c.done();
  const values: Row = {
    role_id: body.roleId, desired_outcome: outcome, success_measure: text(body.measure), target_date: text(body.targetDate),
    next_milestone: text(body.milestone), review_date: text(body.reviewDate)
  };
  return db.tx(() => {
    if (id) {
      if (!db.get('SELECT id FROM goal WHERE id = ?', id)) throw new NotFoundError('Goal');
      db.update('goal', id, body.status ? { ...values, status: body.status } : values);
      return id;
    }
    return db.insert('goal', { ...values, status: 'Active' });
  });
}
