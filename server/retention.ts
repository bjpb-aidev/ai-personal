// US-003 — every record is deleted 7 years after it was created, with no archive stage (D-016, D-026, D-048).
// D-035 is open; until it is decided, a record past 7 years is kept while younger records still reference it, and is deleted
// in the first run after its last child is gone. This never leaves an orphaned reference. Runs are safe to repeat.
import type { Db, Row } from './db.ts';
import { purgeDeleted } from './services/notebook.ts';

/**
 * Never deleted: the single planner user, which owns everything and isn't a dated record; and daily quotes, which exist to
 * come back on the same day every year (owner decision, 22 Oct 2026).
 */
const KEEP = new Set(['planner_user', 'daily_quote']);

export function retentionCutoff(now: Date) {
  const c = new Date(Date.UTC(now.getUTCFullYear() - 7, now.getUTCMonth(), now.getUTCDate()));
  return c.toISOString(); // records created before the start of this date, 7 years ago, are due
}

/** References into each table, found from the schema so new tables are covered automatically. */
function references(db: Db) {
  const tables = db.all<Row>(`SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%'`).map(r => r.name as string);
  const refs = new Map<string, { table: string; column: string }[]>();
  for (const t of tables) for (const fk of db.all<Row>(`PRAGMA foreign_key_list(${t})`)) {
    const target = fk.table as string;
    refs.set(target, [...(refs.get(target) ?? []), { table: t, column: fk.from as string }]);
  }
  return { tables: tables.filter(t => !KEEP.has(t)), refs };
}

export function runRetention(db: Db, now = db.now()) {
  const cutoff = retentionCutoff(now);
  const { tables, refs } = references(db);
  const counts: Record<string, number> = {};
  db.tx(() => {
    // Repeat until nothing more can go: deleting children can free their parents in the same run.
    for (let pass = 0; pass < 20; pass++) {
      let deleted = 0;
      for (const t of tables) {
        const notReferenced = (refs.get(t) ?? []).map(r => `NOT EXISTS (SELECT 1 FROM ${r.table} x WHERE x.${r.column} = ${t}.id)`).join(' AND ');
        const res = db.run(`DELETE FROM ${t} WHERE created_at < ?${notReferenced ? ` AND ${notReferenced}` : ''}`, cutoff);
        const n = Number(res.changes);
        if (n) { counts[t] = (counts[t] ?? 0) + n; deleted += n; }
      }
      if (!deleted) break;
    }
    db.insert('retention_run', { run_at: now.toISOString(), cutoff, deleted_counts: JSON.stringify(counts) }, 'Planner');
  });
  return { cutoff, counts };
}

/** Daily schedule (proposed control): once at start-up, then every 24 hours. */
export function scheduleRetention(db: Db) {
  const run = () => {
    try {
      purgeDeleted(db); // Notebook pages 30 days in Recently deleted
      const { counts } = runRetention(db);
      const total = Object.values(counts).reduce((a, b) => a + b, 0);
      if (total) console.log(`[retention] deleted ${total} records older than 7 years`);
    } catch (e) { console.error('[retention] run failed:', e instanceof Error ? e.message : e); }
  };
  run();
  return setInterval(run, 24 * 3600_000).unref();
}
