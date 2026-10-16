import { userInfo } from 'node:os';
import type { Db, Row } from './db.ts';
import { todayIn } from '../shared/dates.ts';

export interface PlannerUser { id: string; displayName: string; timeZone: string; weekStartDay: number }

/** The computer's Windows (or OS) user name; "Planner" if none is available. */
function osUserName() {
  try { return userInfo().username.trim() || 'Planner'; } catch { return 'Planner'; }
}
/** The computer's time zone, falling back to the mockup's Asia/Singapore (D-036 is still open). */
function osTimeZone() {
  try { return Intl.DateTimeFormat().resolvedOptions().timeZone || 'Asia/Singapore'; } catch { return 'Asia/Singapore'; }
}

/**
 * The single planner user (D-031), created on first use. The name and time zone come from the computer it runs on,
 * so a shared copy never carries anyone else's details; PLANNER_NAME and PLANNER_TIME_ZONE override them. Week starts Monday (D-036).
 */
export function plannerUser(db: Db): PlannerUser {
  let r = db.get<Row>('SELECT * FROM planner_user LIMIT 1');
  if (!r) {
    db.insert('planner_user', {
      display_name: process.env.PLANNER_NAME || osUserName(),
      time_zone: process.env.PLANNER_TIME_ZONE || osTimeZone(),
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
