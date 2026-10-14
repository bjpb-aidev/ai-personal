// US-038 / US-039 — evidence from the user's own records for the 7 Habits and Stoic pages. Calculated on each request; no scores.
import type { Db, Row } from '../db.ts';
import { plannerUser, today } from '../context.ts';
import { addDays, weekStartOf } from '../../shared/dates.ts';
import { getMission, getVoice, listGoals, listValues } from './direction.ts';
import { bigRocksForWeek, getDay } from './planning.ts';
import { depositsBetween, listConcerns, listDelegations, listPreparations, listSynergy, listVoicePlans, renewalForWeek } from './relationships.ts';
import { listExternal } from '../calendars/service.ts';

const n = (db: Db, sql: string, ...p: unknown[]) => Number(db.get<Row>(sql, ...p)!.n);

export function evidence(db: Db) {
  const t = today(db);
  const ws = weekStartOf(t, plannerUser(db).weekStartDay), we = addDays(ws, 6);
  const rocks = bigRocksForWeek(db, ws);
  const day = getDay(db, t);
  const deposits = depositsBetween(db, ws, we), renewal = renewalForWeek(db, ws);
  const concerns = listConcerns(db);
  const mission = getMission(db).current;
  const preps = listPreparations(db);
  const yReview = db.get<Row>(`SELECT r.lesson FROM daily_review r JOIN daily_plan d ON d.id = r.daily_plan_id WHERE d.plan_date = ?`, addDays(t, -1));
  return {
    today: t, weekStart: ws,
    mission: mission ? { version: mission.version, savedAt: mission.createdAt, boundaries: mission.boundaries } : null,
    values: listValues(db).length,
    activeGoals: listGoals(db).filter(g => g.status === 'Active').length,
    bigRocks: { total: rocks.length, completed: rocks.filter(b => b.status === 'Completed').length, scheduled: rocks.filter(b => b.scheduled).length },
    todayTasks: { total: day.tasks.length, q2: day.tasks.filter(x => x.quadrant === 'II').length, placed: day.tasks.filter(x => x.quadrant).length },
    concerns: { mine: concerns.filter(c => c.status === 'Action identified'), notMine: concerns.filter(c => c.status === 'Outside my influence') },
    deposits: { total: deposits.length, kept: deposits.filter(d => d.kept).length, today: deposits.filter(d => d.date === t).map(d => d.personName) },
    preparations: { count: preps.length, parties: preps.reduce((a, p) => a + p.parties.length, 0) },
    synergy: listSynergy(db).length,
    delegations: listDelegations(db).length,
    voicePlans: listVoicePlans(db).length,
    voice: getVoice(db)?.purpose ?? null,
    renewal: { total: renewal.length, done: renewal.filter(r => r.done).length, dimensions: [...new Set(renewal.map(r => r.dimension))] },
    aiDecided: n(db, `SELECT COUNT(*) AS n FROM audit_record WHERE record_type = 'AI suggestion' AND actor = 'User'`),
    choices: n(db, `SELECT COUNT(*) AS n FROM plan_adjustment_item p JOIN weekly_plan w ON w.id = p.weekly_plan_id WHERE w.week_start = ? AND p.disposition IS NOT NULL`, ws),
    deferred: db.all<Row>(`SELECT a.description FROM action a JOIN action_status_change c ON c.action_id = a.id WHERE c.new_status = 'Rescheduled'
        AND a.status NOT IN ('Completed','Removed') GROUP BY a.id HAVING COUNT(c.id) >= 3`).map(r => r.description as string),
    externalToday: listExternal(db, t, t).filter(e => !e.allDay).map(e => ({ title: e.title, start: e.start, source: e.source })),
    reviewedYesterday: !!yReview, lastLesson: (yReview?.lesson as string | null) ?? null
  };
}
