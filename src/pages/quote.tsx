// Daily quote on Today (owner request, 22 Oct 2026): type a quote on a day and it shows again on that day every year.
// Saves as you type, like the Notebook. Works on any day, past or future, because a quote isn't part of the plan.
import { useEffect, useRef, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Ic } from '../ui/icons.tsx';
import { Modal, useToast } from '../ui/feedback.tsx';
import { api, ApiError } from '../lib/api.ts';
import { MON } from '../../shared/dates.ts';
import { store } from '../shell/Shell.tsx';

interface Quote { id: string; monthDay: string; year: number; text: string; author: string | null }
interface DayQuotes { date: string; monthDay: string; year: number; quotes: Quote[] }

/** Quote text sizes; the choice is remembered on this device. There is no upper limit (owner request, 26 Oct 2026):
 *  past "Extra large" each step adds a quarter of the base size, and long text wraps instead of being cut off. */
const SIZES = ['Small', 'Medium', 'Large', 'Extra large'] as const;
const sizeLabel = (n: number) => SIZES[n] ?? `Extra large +${n - SIZES.length + 1}`;
const sizeStyle = (n: number) => n < SIZES.length ? undefined : { fontSize: `calc(var(--text-display) * ${(1 + (n - SIZES.length + 1) * 0.25).toFixed(2)})`, lineHeight: 1.25 };
function useQuoteSize() {
  const [i, setI] = useState(() => { const n = Number(store.get('mc-quote-size', '1')); return Number.isInteger(n) && n >= 0 ? n : 1; });
  const set = (n: number) => { const v = Math.max(0, n); setI(v); store.set('mc-quote-size', String(v)); };
  return [i, set] as const;
}

const dayLabel = (md: string) => `${Number(md.slice(3))} ${MON[Number(md.slice(0, 2)) - 1]}`;

export function DailyQuote({ date }: { date: string }) {
  const q = useQuery<DayQuotes>({ queryKey: ['quotes', date], queryFn: () => api.get(`/days/${date}/quotes`) });
  const [editing, setEditing] = useState<null | { quote: Quote | null }>(null);
  const [size, setSize] = useQuoteSize();
  useEffect(() => setEditing(null), [date]);
  if (!q.data) return null; // a quiet box: no skeleton or error panel above the day's plan

  const { year, monthDay, quotes } = q.data;
  const shown = quotes[0] ?? null; // this year's, or the most recent earlier year's
  const others = quotes.slice(1);
  const thisYear = shown?.year === year;

  if (editing) return <QuoteEditor key={editing.quote?.id ?? 'new'} date={date} year={year} quote={editing.quote} onDone={() => setEditing(null)} />;
  if (!shown) return <button className="quote-add" onClick={() => setEditing({ quote: null })}>
    <Ic name="plus" size="sm" /> Add a quote for {dayLabel(monthDay)}<span className="meta"> · it will come back on this day every year</span></button>;

  return <figure className={`quote qs-${Math.min(size, SIZES.length)}`} aria-label="Quote for the day">
    <blockquote style={sizeStyle(size)}>{shown.text}</blockquote>
    <figcaption>
      {shown.author && <cite>— {shown.author}</cite>}
      {!thisYear && <span className="meta">Saved on {dayLabel(shown.monthDay)} {shown.year}</span>}
      <span className="quote-actions">
        <span className="quote-size" role="group" aria-label={`Quote text size: ${sizeLabel(size)}`}>
          <button className="icon-btn" onClick={() => setSize(size - 1)} disabled={size === 0} aria-label="Smaller quote text" title="Smaller text"><span aria-hidden="true">A−</span></button>
          <button className="icon-btn" onClick={() => setSize(size + 1)} aria-label="Larger quote text" title="Larger text"><span aria-hidden="true" style={{ fontSize: '1.15em' }}>A+</span></button>
        </span>
        <button className="btn btn-ghost sm" onClick={() => setEditing({ quote: shown })} aria-label="Edit this quote"><Ic name="edit" size="sm" /> Edit</button>
        {!thisYear && <button className="btn btn-ghost sm" onClick={() => setEditing({ quote: null })}><Ic name="plus" size="sm" /> New quote for {year}</button>}
      </span>
    </figcaption>
    {others.length > 0 && <details className="quote-more">
      <summary>Also on this day ({others.length})</summary>
      <ul>{others.map(o => <li key={o.id}><span className="meta">{o.year}</span> “{o.text}”{o.author ? ` — ${o.author}` : ''}</li>)}</ul>
    </details>}
  </figure>;
}

/** Inline editor: saves after a short pause in typing, and when it closes. A new quote is saved for the viewed year. */
function QuoteEditor({ date, year, quote, onDone }: { date: string; year: number; quote: Quote | null; onDone: () => void }) {
  const [text, setText] = useState(quote?.text ?? '');
  const [author, setAuthor] = useState(quote?.author ?? '');
  const [status, setStatus] = useState<'' | 'Saving…' | 'Saved'>('');
  const [error, setError] = useState('');
  const [confirm, setConfirm] = useState(false);
  const id = useRef(quote?.id ?? null);
  const saved = useRef({ text: quote?.text ?? '', author: quote?.author ?? '' });
  const latest = useRef({ text, author });
  latest.current = { text, author };
  const chain = useRef(Promise.resolve());
  const timer = useRef<ReturnType<typeof setTimeout>>();
  const qc = useQueryClient();
  const { toast } = useToast();

  // Saves run one after another, so the first save's new id is known before the next one.
  const save = () => {
    clearTimeout(timer.current);
    chain.current = chain.current.then(async () => {
      const v = latest.current;
      if (!v.text.trim() || (v.text === saved.current.text && v.author === saved.current.author)) return;
      setStatus('Saving…');
      try {
        if (id.current) await api.put(`/quotes/${id.current}`, v);
        else id.current = (await api.post('/quotes', { date, ...v })).id;
        saved.current = v; setError(''); setStatus('Saved');
      } catch (e) {
        setStatus(''); setError(e instanceof ApiError ? (Object.values(e.errors)[0] ?? e.message) : 'Couldn’t save the quote.');
      }
    });
    return chain.current;
  };
  const schedule = () => { clearTimeout(timer.current); timer.current = setTimeout(save, 800); };
  useEffect(() => () => { void save().then(() => qc.invalidateQueries({ queryKey: ['quotes'] })); }, []); // eslint-disable-line react-hooks/exhaustive-deps

  async function done() { await save(); await qc.invalidateQueries({ queryKey: ['quotes'] }); onDone(); }
  async function remove() {
    clearTimeout(timer.current); await chain.current; // a pending save mustn't re-create the quote after it's deleted
    try {
      if (id.current) await api.del(`/quotes/${id.current}`);
      id.current = null; saved.current = latest.current; // nothing left to save on close
      await qc.invalidateQueries({ queryKey: ['quotes'] });
      toast('Quote deleted.'); onDone();
    } catch (e) { toast(e instanceof Error ? e.message : 'Couldn’t delete the quote.', 'error'); }
  }

  return <div className={`quote-edit ${error ? 'invalid' : ''}`} onKeyDown={e => { if (e.key === 'Escape') { e.stopPropagation(); void done(); } }}>
    <label className="sr" htmlFor="quote-text">Quote</label>
    <textarea id="quote-text" autoFocus rows={3} maxLength={600} value={text} placeholder={`A quote for ${dayLabel(date.slice(5))} ${year}`}
      aria-invalid={!!error} aria-describedby={error ? 'quote-err' : undefined}
      onChange={e => { setText(e.target.value); schedule(); }} onBlur={() => void save()} />
    <div className="quote-edit-row">
      <label className="sr" htmlFor="quote-author">Author or source</label>
      <input id="quote-author" maxLength={120} value={author} placeholder="Author or source (optional)"
        onChange={e => { setAuthor(e.target.value); schedule(); }} onBlur={() => void save()} />
      <span className="meta" aria-live="polite">{status}</span>
      {(quote || id.current) && <button className="btn btn-ghost sm" onClick={() => setConfirm(true)}><Ic name="x" size="sm" /> Delete</button>}
      <button className="btn btn-primary sm" onClick={() => void done()}>Done</button>
    </div>
    {error && <p className="quote-err" id="quote-err" role="alert"><Ic name="alert" size="sm" />{error}</p>}
    {confirm && <Modal title="Delete this quote?" onClose={() => setConfirm(false)} initialFocus="[data-safe]"
      footer={<><button className="btn btn-ghost" onClick={() => void remove()}>Delete</button><button className="btn btn-primary" data-safe onClick={() => setConfirm(false)}>Keep it</button></>}>
      <p>It won’t come back on this day in future years.</p></Modal>}
  </div>;
}
