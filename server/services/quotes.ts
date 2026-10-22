// Daily quote (owner request, 22 Oct 2026): a quote typed on a day is kept against that calendar day (month and day) and
// shows again on the same day every following year. Each year can add its own quote, so a day builds a small collection.
// Quotes aren't planning records: they can be added or changed on any day, and deleted after a confirmation (exception to D-032).
import type { Db, Row } from '../db.ts';
import { Check, NotFoundError, text } from '../http.ts';
import { MON, isDate } from '../../shared/dates.ts';

export interface Quote { id: string; monthDay: string; year: number; text: string; author: string | null; updatedAt: string }
const MAX_TEXT = 600, MAX_AUTHOR = 120;

const toQuote = (r: Row): Quote => ({
  id: r.id as string, monthDay: r.month_day as string, year: Number(r.year), text: r.text as string,
  author: (r.author as string | null) ?? null, updatedAt: r.updated_at as string
});
const isLeap = (y: number) => (y % 4 === 0 && y % 100 !== 0) || y % 400 === 0;
const label = (md: string, y: number) => `${Number(md.slice(3))} ${MON[Number(md.slice(0, 2)) - 1]} ${y}`;

/**
 * Quotes for a day: those saved on this calendar day in this year or any earlier year, newest year first.
 * Outside leap years, 28 Feb also shows quotes saved on 29 Feb.
 */
export function quotesForDay(db: Db, date: string) {
  if (!isDate(date)) throw new NotFoundError('Day');
  const year = Number(date.slice(0, 4)), monthDay = date.slice(5);
  const days = monthDay === '02-28' && !isLeap(year) ? ['02-28', '02-29'] : [monthDay];
  const quotes = db.all<Row>(`SELECT * FROM daily_quote WHERE month_day IN (${days.map(() => '?').join(',')}) AND year <= ?
    ORDER BY year DESC, month_day`, ...days, year).map(toQuote);
  return { date, monthDay, year, quotes };
}

function check(body: Row) {
  const t = text(body.text), author = text(body.author);
  const c = new Check().require('text', t, 'Type the quote.');
  if (t && t.length > MAX_TEXT) c.fail('text', `Keep the quote under ${MAX_TEXT} characters.`);
  if (author && author.length > MAX_AUTHOR) c.fail('author', `Keep the author under ${MAX_AUTHOR} characters.`);
  return { c, t: t!, author };
}

/** Save this year's quote for the day: adds it, or replaces the text if this year already has one. Safe to repeat. */
export function saveForDay(db: Db, body: Row) {
  const date = String(body.date ?? '');
  const { c, t, author } = check(body);
  if (!isDate(date)) c.fail('date', 'Choose the day.');
  c.done();
  const year = Number(date.slice(0, 4)), monthDay = date.slice(5);
  return db.tx(() => {
    const existing = db.get<Row>('SELECT id FROM daily_quote WHERE month_day = ? AND year = ?', monthDay, year);
    if (existing) { db.update('daily_quote', existing.id as string, { text: t, author }); return existing.id as string; }
    const id = db.insert('daily_quote', { month_day: monthDay, year, text: t, author });
    db.audit('Quote change', `Quote added for ${label(monthDay, year)}`, 'Daily quote');
    return id;
  });
}

/** Change a saved quote. Edits aren't audited, like autosaved notebook text; adding and deleting are. */
export function updateQuote(db: Db, id: string, body: Row) {
  const { c, t, author } = check(body);
  c.done();
  return db.tx(() => {
    if (!db.get('SELECT id FROM daily_quote WHERE id = ?', id)) throw new NotFoundError('Quote');
    db.update('daily_quote', id, { text: t, author });
    return id;
  });
}

export function deleteQuote(db: Db, id: string) {
  db.tx(() => {
    const q = db.get<Row>('SELECT month_day, year FROM daily_quote WHERE id = ?', id);
    if (!q) throw new NotFoundError('Quote');
    db.run('DELETE FROM daily_quote WHERE id = ?', id);
    db.audit('Quote change', `Quote for ${label(q.month_day as string, Number(q.year))} deleted`, 'Daily quote');
  });
}
