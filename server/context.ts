import type { Db, Row } from './db.ts';
import { todayIn } from '../shared/dates.ts';

export interface PlannerUser { id: string; displayName: string; timeZone: string; weekStartDay: number }

/** The single planner user (D-031). Created on first use; time zone and week start default per the mockup until D-036. */
export function plannerUser(db: Db): PlannerUser {
  let r = db.get<Row>('SELECT * FROM planner_user LIMIT 1');
  if (!r) {
    db.insert('planner_user', {
      display_name: process.env.PLANNER_NAME || 'Bernard',
      time_zone: process.env.PLANNER_TIME_ZONE || 'Asia/Singapore',
      week_start_day: 1
    }, 'Planner');
    r = db.get<Row>('SELECT * FROM planner_user LIMIT 1')!;
  }
  return { id: r.id as string, displayName: r.display_name as string, timeZone: r.time_zone as string, weekStartDay: Number(r.week_start_day) };
}

/** "Today" in the user's time zone; tests may pin it with PLANNER_TODAY. */
export function today(db: Db): string {
  return process.env.PLANNER_TODAY || todayIn(plannerUser(db).timeZone, db.now());
}
