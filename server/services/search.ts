// Search everything (owner request, 25 Nov 2026): one box across tasks, notes, Notebook pages, quotes, reviews, goals, values,
// Big Rocks, calendar entries and people. Read-only; each result links to the page where it lives.
import type { Db, Row } from '../db.ts';
import { ValidationError } from '../http.ts';
import { shortDate, weekStartOf } from '../../shared/dates.ts';
import { plannerUser } from '../context.ts';
import { pageName } from './notebook.ts';

export interface SearchHit { title: string; snippet: string | null; when: string | null; href: string }
export interface SearchGroup { type: string; label: string; hits: SearchHit[] }

const PER_TYPE = 20;
/** LIKE pattern with %, _ and \ escaped, so "50%" finds "50%" and not everything. */
const like = (q: string) => `%${q.replace(/[\\%_]/g, m => `\\${m}`)}%`;

/** About 140 characters of text around the first match, with ellipses where it was cut. */
export function snippet(text: string | null | undefined, q: string, width = 140): string | null {
  if (!text) return null;
  const flat = text.replace(/\s+/g, ' ').trim();
  const at = flat.toLowerCase().indexOf(q.toLowerCase());
  if (flat.length <= width) return flat;
  const start = Math.max(0, (at < 0 ? 0 : at) - Math.floor(width / 3));
  const end = Math.min(flat.length, start + width);
  return `${start > 0 ? '…' : ''}${flat.slice(start, end).trim()}${end < flat.length ? '…' : ''}`;
}
const firstMatch = (q: string, ...xs: (string | null | undefined)[]) => xs.find(x => x && x.toLowerCase().includes(q.toLowerCase())) ?? xs.find(Boolean) ?? null;
const enc = encodeURIComponent;

export function search(db: Db, raw: unknown): { q: string; total: number; groups: SearchGroup[] } {
  const q = String(raw ?? '').replace(/\s+/g, ' ').trim();
  if (q.length < 2) throw new ValidationError({ q: 'Type at least 2 characters.' });
  if (q.length > 100) throw new ValidationError({ q: 'Keep the search under 100 characters.' });
  const p = like(q);
  const L = (cols: string[]) => '(' + cols.map(c => `${c} LIKE ? ESCAPE '\\'`).join(' OR ') + ')';
  const args = (n: number) => Array(n).fill(p);
  const ws = (d: string) => weekStartOf(d, plannerUser(db).weekStartDay);
  const groups: SearchGroup[] = [];
  const add = (type: string, label: string, hits: SearchHit[]) => { if (hits.length) groups.push({ type, label, hits }); };

  add('task', 'Tasks', db.all<Row>(`SELECT a.id, a.description, a.status, d.plan_date, m.month FROM action a
      LEFT JOIN daily_plan d ON d.id = a.daily_plan_id LEFT JOIN monthly_overview m ON m.id = a.monthly_overview_id
      WHERE ${L(['a.description'])} ORDER BY COALESCE(d.plan_date, m.month || '-01') DESC LIMIT ${PER_TYPE}`, ...args(1)).map(r => ({
    title: r.description as string, snippet: r.status as string,
    when: r.plan_date ? shortDate(r.plan_date as string) : r.month ? `Master list · ${r.month}` : null,
    href: r.plan_date ? `#today?date=${r.plan_date}` : r.month ? `#month?date=${r.month}-01` : '#month'
  })));
  add('note', 'Daily notes & decisions', db.all<Row>(`SELECT id, note_date, note_text, reason, owner FROM daily_note
      WHERE ${L(['note_text', 'reason', 'owner'])} ORDER BY note_date DESC, created_at DESC LIMIT ${PER_TYPE}`, ...args(3)).map(r => ({
    title: snippet(r.note_text as string, q, 90)!, snippet: snippet(firstMatch(q, r.reason as string, r.owner as string), q),
    when: shortDate(r.note_date as string), href: `#today?date=${r.note_date}`
  })).map(h => ({ ...h, snippet: h.snippet === h.title ? null : h.snippet })));
  add('notebook', 'Notebook pages', db.all<Row>(`SELECT p.id, p.tab_id, p.title, p.kind, p.body, t.title AS tab FROM notebook_page p JOIN notebook_tab t ON t.id = p.tab_id
      WHERE p.deleted_at IS NULL AND ${L(['p.title', 'p.body'])} ORDER BY p.updated_at DESC LIMIT ${PER_TYPE}`, ...args(2)).map(r => ({
    title: pageName(r), snippet: snippet(r.body as string, q), when: `Tab: ${r.tab}`,
    href: `#notebook?tab=${enc(r.tab_id as string)}&page=${enc(r.id as string)}`
  })));
  add('quote', 'Daily quotes', db.all<Row>(`SELECT year, month_day, text, author FROM daily_quote
      WHERE ${L(['text', 'author'])} ORDER BY year DESC, month_day DESC LIMIT ${PER_TYPE}`, ...args(2)).map(r => {
    const date = `${r.year}-${r.month_day}`;
    return { title: snippet(r.text as string, q, 110)!, snippet: r.author ? `— ${r.author}` : null, when: shortDate(date), href: `#today?date=${date}` };
  }));
  add('daily-review', 'Daily reviews', db.all<Row>(`SELECT d.plan_date, r.outcome_comparison, r.lesson FROM daily_review r JOIN daily_plan d ON d.id = r.daily_plan_id
      WHERE ${L(['r.outcome_comparison', 'r.lesson'])} ORDER BY d.plan_date DESC LIMIT ${PER_TYPE}`, ...args(2)).map(r => ({
    title: `Daily review · ${shortDate(r.plan_date as string)}`, snippet: snippet(firstMatch(q, r.lesson as string, r.outcome_comparison as string), q),
    when: shortDate(r.plan_date as string), href: `#review-day?date=${r.plan_date}`
  })));
  add('weekly-review', 'Weekly reviews', db.all<Row>(`SELECT w.week_start, r.advanced_what_mattered, r.obstacles, r.changes_for_next_week FROM weekly_review r
      JOIN weekly_plan w ON w.id = r.weekly_plan_id WHERE ${L(['r.advanced_what_mattered', 'r.obstacles', 'r.changes_for_next_week'])}
      ORDER BY w.week_start DESC LIMIT ${PER_TYPE}`, ...args(3)).map(r => ({
    title: `Weekly review · week of ${shortDate(r.week_start as string)}`,
    snippet: snippet(firstMatch(q, r.advanced_what_mattered as string, r.obstacles as string, r.changes_for_next_week as string), q),
    when: shortDate(r.week_start as string), href: `#review-week?date=${r.week_start}`
  })));
  add('monthly-reflection', 'Monthly reflections', db.all<Row>(`SELECT m.month, r.reflection, r.adjustments FROM monthly_reflection r
      JOIN monthly_overview m ON m.id = r.monthly_overview_id WHERE ${L(['r.reflection', 'r.adjustments'])} ORDER BY m.month DESC LIMIT ${PER_TYPE}`, ...args(2)).map(r => ({
    title: `Monthly reflection · ${r.month}`, snippet: snippet(firstMatch(q, r.reflection as string, r.adjustments as string), q),
    when: r.month as string, href: `#review-month?date=${r.month}-01`
  })));
  add('goal', 'Goals', db.all<Row>(`SELECT id, desired_outcome, success_measure, next_milestone, status FROM goal
      WHERE ${L(['desired_outcome', 'success_measure', 'next_milestone'])} ORDER BY created_at DESC LIMIT ${PER_TYPE}`, ...args(3)).map(r => ({
    title: r.desired_outcome as string, snippet: snippet(firstMatch(q, r.success_measure as string, r.next_milestone as string), q),
    when: r.status as string, href: `#goal?id=${enc(r.id as string)}`
  })).map(h => ({ ...h, snippet: h.snippet === h.title ? null : h.snippet })));
  add('value', 'Values', db.all<Row>(`SELECT id, name, meaning, behaviour FROM value WHERE ${L(['name', 'meaning', 'behaviour'])} ORDER BY name LIMIT ${PER_TYPE}`, ...args(3)).map(r => ({
    title: r.name as string, snippet: snippet(firstMatch(q, r.meaning as string, r.behaviour as string), q), when: null, href: '#values'
  })).map(h => ({ ...h, snippet: h.snippet === h.title ? null : h.snippet })));
  add('bigrock', 'Big Rocks', db.all<Row>(`SELECT b.title, b.intended_result, w.week_start FROM big_rock b JOIN weekly_plan w ON w.id = b.weekly_plan_id
      WHERE ${L(['b.title', 'b.intended_result'])} ORDER BY w.week_start DESC LIMIT ${PER_TYPE}`, ...args(2)).map(r => ({
    title: r.title as string, snippet: snippet(r.intended_result as string, q), when: `Week of ${shortDate(r.week_start as string)}`, href: `#week?date=${r.week_start}`
  })));
  add('entry', 'Calendar entries', db.all<Row>(`SELECT title, start_at, end_at, entry_category FROM calendar_entry WHERE ${L(['title'])}
      ORDER BY start_at DESC LIMIT ${PER_TYPE}`, ...args(1)).map(r => {
    const date = (r.start_at as string).slice(0, 10);
    return { title: r.title as string, snippet: `${r.entry_category} · ${(r.start_at as string).slice(11, 16)}–${(r.end_at as string).slice(11, 16)}`,
      when: shortDate(date), href: `#calendar?date=${ws(date)}` };
  }));
  add('person', 'People', db.all<Row>(`SELECT id, display_name, relationship_note FROM person WHERE ${L(['display_name', 'relationship_note'])}
      ORDER BY display_name LIMIT ${PER_TYPE}`, ...args(2)).map(r => ({
    title: r.display_name as string, snippet: snippet(r.relationship_note as string, q), when: null, href: `#person?id=${enc(r.id as string)}`
  })));
  return { q, total: groups.reduce((n, g) => n + g.hits.length, 0), groups };
}
