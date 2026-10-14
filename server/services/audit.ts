// US-002 — read-only audit trail with search, type filter, sort and pagination (25 per page).
import type { Db, Row } from '../db.ts';
import { plannerUser } from '../context.ts';
import type { AuditRecord } from '../../shared/domain.ts';

export const PAGE_SIZE = 25;
const SORTS: Record<string, string> = { when: 'at', type: 'record_type', by: 'actor' };

export function listAudit(db: Db, q: Record<string, unknown>) {
  const where: string[] = [], params: unknown[] = [];
  if (typeof q.q === 'string' && q.q.trim()) { where.push('description LIKE ?'); params.push(`%${q.q.trim()}%`); }
  if (typeof q.type === 'string' && q.type) { where.push('record_type = ?'); params.push(q.type); }
  const w = where.length ? `WHERE ${where.join(' AND ')}` : '';
  const col = SORTS[String(q.sort)] ?? 'at';
  const dir = q.dir === 'asc' ? 'ASC' : 'DESC';
  const total = Number(db.get<Row>(`SELECT COUNT(*) AS n FROM audit_record ${w}`, ...params)!.n);
  const page = Math.max(1, Math.min(Math.ceil(total / PAGE_SIZE) || 1, Number(q.page) || 1));
  const name = plannerUser(db).displayName;
  const rows: AuditRecord[] = db.all<Row>(`SELECT * FROM audit_record ${w} ORDER BY ${col} ${dir}, at DESC, rowid DESC LIMIT ? OFFSET ?`, ...params, PAGE_SIZE, (page - 1) * PAGE_SIZE)
    .map(r => ({ id: r.id as string, at: r.at as string, type: r.record_type as string, what: r.description as string, feature: r.feature as string,
      actor: r.actor as AuditRecord['actor'], by: r.actor === 'User' ? name : (r.actor as string) }));
  // The Type filter lists only types that exist (US-002-AC04).
  const types = db.all<Row>('SELECT DISTINCT record_type FROM audit_record ORDER BY record_type').map(r => r.record_type as string);
  return { rows, total, page, pageSize: PAGE_SIZE, types };
}
