import type { NextFunction, Request, Response } from 'express';

/** Field-level validation failure; returned as 400 { errors: { field: message } } (CC-02). */
export class ValidationError extends Error {
  constructor(public errors: Record<string, string>) { super('Validation failed'); }
}
export class NotFoundError extends Error {
  constructor(what: string) { super(`${what} not found`); }
}
/** A rule blocks the change (e.g. role with active goals, D-011); 409 with a message for the dialog. */
export class ConflictError extends Error {}

/** Collects field errors, then throws once if any. */
export class Check {
  errors: Record<string, string> = {};
  fail(field: string, message: string) { if (!this.errors[field]) this.errors[field] = message; return this; }
  require(field: string, value: unknown, message: string) { if (value === null || value === undefined || value === '') this.fail(field, message); return this; }
  oneOf(field: string, value: unknown, allowed: readonly string[], message: string) { if (value != null && !allowed.includes(value as string)) this.fail(field, message); return this; }
  done() { if (Object.keys(this.errors).length) throw new ValidationError(this.errors); }
}

/** Trim text; empty becomes null. */
export const text = (v: unknown): string | null => {
  if (v === null || v === undefined) return null;
  const s = String(v).trim();
  return s === '' ? null : s;
};

export const handle = (fn: (req: Request, res: Response) => unknown) =>
  (req: Request, res: Response, next: NextFunction) => {
    try {
      const out = fn(req, res);
      if (!res.headersSent) res.json(out ?? { ok: true });
    } catch (e) { next(e); }
  };

export function errorHandler(err: unknown, _req: Request, res: Response, _next: NextFunction) {
  if (err instanceof ValidationError) return res.status(400).json({ errors: err.errors });
  if (err instanceof NotFoundError) return res.status(404).json({ message: err.message });
  if (err instanceof ConflictError) return res.status(409).json({ message: err.message });
  // A request body over its route's limit (e.g. a notebook image over 10 MB).
  if ((err as { type?: string })?.type === 'entity.too.large') return res.status(413).json({ message: 'This file is too large. Pictures can be up to 10 MB.' });
  // Log without personal content (DoD 5.7): message and stack only, never the request body.
  console.error('[api] unexpected error:', err instanceof Error ? err.stack : err);
  return res.status(500).json({ message: 'The planner didn’t respond. Your data is safe; try again.' });
}
