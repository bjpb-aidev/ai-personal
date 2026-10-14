// Form template and contract (UI Spec §6, CC-02): page-hosted; error-only validation on blur, re-validated on input once errored;
// submit stays enabled, shows an error summary and focuses the first invalid field; discard guard when dirty; async save with spinner.
import { useEffect, useRef, useState } from 'react';
import type { ReactNode } from 'react';
import { useRouter } from '../lib/router.tsx';
import { ApiError } from '../lib/api.ts';
import { useToast } from './feedback.tsx';
import { Ic } from './icons.tsx';

type Values = Record<string, string>;
type Rules<V extends Values> = Partial<Record<keyof V & string, (v: string, all: V) => string | undefined>>;

export function useForm<V extends Values>(opts: { initial: V; rules: Rules<V>; submit: (v: V) => Promise<unknown>; guard?: boolean }) {
  const [values, setValues] = useState<V>(opts.initial);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [summary, setSummary] = useState(false);
  const [saving, setSaving] = useState(false);
  const initial = useRef(JSON.stringify(opts.initial));
  const done = useRef(false);
  const { setGuard } = useRouter();
  const { toast } = useToast();
  const dirty = JSON.stringify(values) !== initial.current;
  const dirtyRef = useRef(dirty);
  dirtyRef.current = dirty;

  // Reset when the initial values arrive later (edit forms prefilled from a query).
  const initKey = JSON.stringify(opts.initial);
  useEffect(() => { if (initKey !== initial.current && !dirtyRef.current) { initial.current = initKey; setValues(JSON.parse(initKey)); } }, [initKey]);

  useEffect(() => {
    if (opts.guard === false) return;
    setGuard(() => dirtyRef.current && !done.current);
    return () => setGuard(null);
  }, [setGuard, opts.guard]);

  const check = (name: string, all: V) => opts.rules[name as keyof V & string]?.(all[name] ?? '', all);
  const set = (name: keyof V & string, v: string) => {
    const next = { ...values, [name]: v };
    setValues(next);
    if (errors[name]) setErrors(e => { const m = check(name, next); const x = { ...e }; if (m) x[name] = m; else delete x[name]; return x; });
  };
  const blur = (name: keyof V & string) => {
    const m = check(name, values);
    if (m) setErrors(e => ({ ...e, [name]: m }));
  };
  const focusFirst = (errs: Record<string, string>) => {
    const first = Object.keys(errs)[0];
    setTimeout(() => document.getElementById(`f-${first}`)?.focus(), 0);
  };

  async function onSubmit(e?: { preventDefault: () => void }) {
    e?.preventDefault();
    if (saving) return; // guard against double submit
    const errs: Record<string, string> = {};
    for (const name of Object.keys(opts.rules)) { const m = check(name, values); if (m) errs[name] = m; }
    setErrors(errs);
    if (Object.keys(errs).length) { setSummary(true); focusFirst(errs); return; }
    setSaving(true);
    try {
      done.current = true;
      await opts.submit(values);
      setSummary(false);
    } catch (err) {
      done.current = false;
      if (err instanceof ApiError && Object.keys(err.errors).length) { setErrors(err.errors); setSummary(true); focusFirst(err.errors); }
      else toast(err instanceof Error ? err.message : 'Couldn’t save.', 'error');
    } finally { setSaving(false); }
  }

  const field = (name: keyof V & string) => ({
    id: `f-${name}`, value: values[name] ?? '', error: errors[name],
    onChange: (v: string) => set(name, v), onBlur: () => blur(name)
  });
  return { values, set, errors, summary, saving, dirty, onSubmit, field };
}

export interface FieldProps { id: string; value: string; error?: string; onChange: (v: string) => void; onBlur: () => void }

function Shell({ id, label, required, help, error, children }: { id: string; label: string; required?: boolean; help?: string; error?: string; children: ReactNode }) {
  return <div className={`field ${error ? 'invalid' : ''}`}>
    <label htmlFor={id}>{label} {required && <span className="req" aria-hidden="true">*</span>}</label>
    {children}
    {help && <span className="help" id={`${id}-help`}>{help}</span>}
    <span className="msg" id={`${id}-msg`} role={error ? 'alert' : undefined}>{error && <><Ic name="alert" size="sm" />{error}</>}</span>
  </div>;
}
const aria = (f: FieldProps, required?: boolean, help?: string) => ({
  id: f.id, 'aria-invalid': !!f.error, 'aria-required': required || undefined,
  'aria-describedby': [`${f.id}-msg`, help ? `${f.id}-help` : ''].filter(Boolean).join(' ')
});

export function TextField({ f, label, required, help, type = 'text', placeholder }: { f: FieldProps; label: string; required?: boolean; help?: string; type?: string; placeholder?: string }) {
  return <Shell id={f.id} label={label} required={required} help={help} error={f.error}>
    <input {...aria(f, required, help)} type={type} value={f.value} placeholder={placeholder} onChange={e => f.onChange(e.target.value)} onBlur={f.onBlur} />
  </Shell>;
}
export function TextArea({ f, label, required, help }: { f: FieldProps; label: string; required?: boolean; help?: string }) {
  return <Shell id={f.id} label={label} required={required} help={help} error={f.error}>
    <textarea {...aria(f, required, help)} value={f.value} onChange={e => f.onChange(e.target.value)} onBlur={f.onBlur} />
  </Shell>;
}
export function Select({ f, label, required, help, options, placeholder = 'Choose…' }: {
  f: FieldProps; label: string; required?: boolean; help?: string; options: [string, string][]; placeholder?: string | null;
}) {
  return <Shell id={f.id} label={label} required={required} help={help} error={f.error}>
    <select {...aria(f, required, help)} value={f.value} onChange={e => f.onChange(e.target.value)} onBlur={f.onBlur}>
      {placeholder !== null && <option value="">{placeholder}</option>}
      {options.map(([v, l]) => <option key={v} value={v}>{l}</option>)}
    </select>
  </Shell>;
}
export function Radios({ f, label, required, options }: { f: FieldProps; label: string; required?: boolean; options: [string, string][] }) {
  return <fieldset className={`field ${f.error ? 'invalid' : ''}`} aria-describedby={`${f.id}-msg`}>
    <legend>{label} {required && <span className="req" aria-hidden="true">*</span>}</legend>
    <div className="opts">{options.map(([v, l], i) =>
      <label key={v}><input type="radio" name={f.id} id={i === 0 ? f.id : undefined} value={v} checked={f.value === v} onChange={() => f.onChange(v)} onBlur={f.onBlur} /> {l}</label>)}</div>
    <span className="msg" id={`${f.id}-msg`}>{f.error && <><Ic name="alert" size="sm" />{f.error}</>}</span>
  </fieldset>;
}

/** Async button: disabled with an in-place spinner at stable width; the label does not change (CC-02). */
export function SubmitButton({ saving, children, onClick, type = 'submit', kind = 'btn-primary' }: { saving: boolean; children: ReactNode; onClick?: () => void; type?: 'submit' | 'button'; kind?: string }) {
  return <button className={`btn ${kind}`} type={type} onClick={onClick} disabled={saving} aria-busy={saving} style={{ position: 'relative' }}>
    <span style={{ visibility: saving ? 'hidden' : 'visible', display: 'inline-flex', gap: 6, alignItems: 'center' }}>{children}</span>
    {saving && <span className="spin" style={{ position: 'absolute' }} aria-hidden="true" />}
  </button>;
}

interface FormLike { errors: Record<string, string>; summary: boolean; saving: boolean; onSubmit: (e?: { preventDefault: () => void }) => Promise<void> }

export function FormPage({ back, eyebrow, title, context, form, submitLabel, children }: {
  back: [string, string]; eyebrow?: string; title: string; context?: ReactNode; submitLabel: string;
  form: FormLike; children: ReactNode;
}) {
  const n = Object.keys(form.errors).length;
  return <>
    <a className="back" href={back[0]}><Ic name="back" size="sm" /> {back[1]}</a>
    <div className="page-head"><div>{eyebrow && <div className="eyebrow">{eyebrow}</div>}<h1>{title}</h1></div></div>
    {context}
    <form className="card" onSubmit={form.onSubmit} noValidate>
      <div className="card-b">
        {form.summary && n > 0 && <div className="err-summary" role="alert">{n === 1 ? 'One field needs attention.' : `${n} fields need attention.`} {Object.values(form.errors).join(' ')}</div>}
        <div className="form">{children}</div>
      </div>
      <div className="form-foot">
        <a className="btn btn-ghost" href={back[0]}>Cancel</a>
        <SubmitButton saving={form.saving}>{submitLabel}</SubmitButton>
      </div>
    </form>
  </>;
}
