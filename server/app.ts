import express from 'express';
import type { Db } from './db.ts';
import { errorHandler, handle } from './http.ts';
import { plannerUser, today } from './context.ts';
import * as dir from './services/direction.ts';
import * as plan from './services/planning.ts';
import * as cal from './services/calendar.ts';
import { listAudit } from './services/audit.ts';
import * as mentor from './mentor/service.ts';
import * as sug from './mentor/suggestions.ts';
import * as rev from './services/reviews.ts';
import { evidence } from './services/evidence.ts';
import * as pages from './services/pages.ts';
import * as nb from './services/notebook.ts';
import * as quotes from './services/quotes.ts';
import { search } from './services/search.ts';
import { nudges, weekPlanning } from './services/nudges.ts';
import { ValidationError } from './http.ts';
import type { MentorProvider } from './mentor/provider.ts';
import * as rel from './services/relationships.ts';
import * as ext from './calendars/service.ts';
import { fetchFeed } from './calendars/ics.ts';
import type { Fetcher } from './calendars/ics.ts';
import { openConflictCount } from './calendars/conflicts.ts';
import { addDays, monthOf, weekStartOf } from '../shared/dates.ts';

export function createApp(db: Db, provider: MentorProvider, opts: { fetcher?: Fetcher } = {}) {
  const fetcher = opts.fetcher ?? fetchFeed;
  /** Async route: resolves to JSON, errors go to the error handler. */
  const handleAsync = (fn: (req: express.Request) => Promise<unknown>) => (req: express.Request, res: express.Response, next: express.NextFunction) => { fn(req).then(out => res.json(out ?? { ok: true }), next); };
  const app = express();
  app.use(express.json({ limit: '200kb' }));
  const r = express.Router();
  /** Past days are read-only for planning (US-040 decision, 20 Oct 2026); the daily review is the exception. */
  const notPast = (date: unknown) => { if (typeof date === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(date) && date < today(db)) throw new ValidationError({ date: 'Past days are read-only.' }); };
  const p = (v: unknown) => String(v);

  // Session context: the single user, today and the current week/month (D-031, D-036).
  r.get('/me', handle(() => {
    const u = plannerUser(db); const t = today(db);
    return { ...u, today: t, weekStart: weekStartOf(t, u.weekStartDay), month: monthOf(t), mentorProvider: provider.name };
  }));

  // M1 — Direction
  r.get('/values', handle(() => dir.listValues(db)));
  r.post('/values', handle(req => ({ id: dir.saveValue(db, req.body) })));
  r.put('/values/:id', handle(req => ({ id: dir.saveValue(db, req.body, p(req.params.id)) })));
  r.get('/mission', handle(() => dir.getMission(db)));
  r.post('/mission', handle(req => dir.saveMission(db, req.body)));
  r.get('/voice', handle(() => ({ current: dir.getVoice(db) })));
  r.post('/voice', handle(req => ({ id: dir.saveVoice(db, req.body) })));
  r.get('/people', handle(() => dir.listPeople(db)));
  r.post('/people', handle(req => ({ id: dir.savePerson(db, req.body) })));
  r.get('/roles', handle(() => dir.listRoles(db)));
  r.post('/roles', handle(req => ({ id: dir.saveRole(db, req.body) })));
  r.post('/roles/:id/deactivate', handle(req => dir.deactivateRole(db, p(req.params.id))));
  r.get('/goals', handle(() => dir.listGoals(db)));
  r.get('/goals/:id', handle(req => dir.getGoal(db, p(req.params.id))));
  r.post('/goals', handle(req => ({ id: dir.saveGoal(db, req.body) })));
  r.put('/goals/:id', handle(req => ({ id: dir.saveGoal(db, req.body, p(req.params.id)) })));

  // M2 — Planning
  r.get('/months/:month', handle(req => ({ ...plan.getMonth(db, p(req.params.month)), previousAdjustments: rev.previousAdjustments(db, p(req.params.month)) })));
  r.post('/monthly-items', handle(req => ({ id: plan.saveMonthlyItem(db, req.body) })));
  r.get('/weeks/:start', handle(req => { const ws = p(req.params.start); return { ...plan.getWeek(db, ws), deposits: rel.depositsBetween(db, ws, addDays(ws, 6)), renewal: rel.renewalForWeek(db, ws), planItems: sug.listPlanItems(db, ws) }; }));
  r.put('/weeks/:start/focus', handle(req => ({ id: plan.saveWeekFocus(db, p(req.params.start), req.body) })));
  // Search, nudges and the week-planning steps (owner request, 25 Nov 2026)
  r.get('/search', handle(req => search(db, req.query.q)));
  r.get('/nudges', handle(() => nudges(db)));
  r.get('/weeks/:start/planning', handle(req => { const ws = p(req.params.start); if (!/^\d{4}-\d{2}-\d{2}$/.test(ws)) throw new ValidationError({ start: 'Enter a date.' }); return weekPlanning(db, ws); }));
  r.post('/weeks/:start/confirm', handle(req => plan.confirmWeek(db, p(req.params.start))));
  r.post('/big-rocks', handle(req => ({ id: plan.saveBigRock(db, req.body) })));
  r.patch('/big-rocks/:id', handle(req => plan.updateBigRock(db, p(req.params.id), req.body)));
  r.get('/days/:date', handle(req => { const d = p(req.params.date); return { ...plan.getDay(db, d), deposits: rel.depositsBetween(db, d, d), renewal: rel.renewalOn(db, d) }; }));
  r.put('/days/:date/outcome', handle(req => { notPast(p(req.params.date)); return { id: plan.saveOutcome(db, p(req.params.date), req.body) }; }));
  r.post('/days/:date/pull/:id', handle(req => { notPast(p(req.params.date)); return plan.pullIntoDay(db, p(req.params.id), p(req.params.date), req.body ?? {}); }));
  r.post('/days/:date/pull-all', handle(req => { notPast(p(req.params.date)); return plan.pullAllIntoDay(db, p(req.params.date)); }));
  r.get('/actions/:id', handle(req => plan.getAction(db, p(req.params.id))));
  r.post('/days/:date/quick-task', handle(req => { notPast(p(req.params.date)); return plan.quickTask(db, p(req.params.date), req.body ?? {}); }));
  r.post('/actions', handle(req => { if (req.body?.planFor !== 'month') notPast(req.body?.date); return { id: plan.createAction(db, req.body) }; }));
  r.put('/actions/:id', handle(req => { if (req.body?.planFor !== 'month') notPast(req.body?.date); return plan.updateAction(db, p(req.params.id), req.body); }));
  r.put('/actions/:id/quadrant', handle(req => { notPast(plan.getAction(db, p(req.params.id)).dailyPlanDate); return plan.setQuadrant(db, p(req.params.id), req.body); }));
  r.post('/actions/:id/status', handle(req => plan.setStatus(db, p(req.params.id), req.body)));
  r.post('/capture', handle(req => plan.capture(db, req.body)));
  r.post('/notes', handle(req => { notPast(req.body?.date); return { id: plan.saveNote(db, req.body) }; }));
  r.put('/notes/:id', handle(req => { notPast(plan.noteDate(db, p(req.params.id))); return { id: plan.updateNote(db, p(req.params.id), req.body) }; }));

  // M3 — Native calendar
  r.get('/calendar', handle(req => cal.listEntries(db, p(req.query.from), p(req.query.to))));
  r.get('/calendar/external', handle(req => ext.listExternal(db, p(req.query.from), p(req.query.to))));
  r.get('/calendar/conflicts', handle(() => ({ open: openConflictCount(db) })));
  r.post('/calendar/retrieve', handleAsync(req => ext.retrieve(db, fetcher, { force: !!req.body?.force })));
  r.get('/calendar/:id', handle(req => cal.getEntry(db, p(req.params.id))));

  // External calendar connections (read-only, secret iCal links)
  r.get('/connections', handle(() => ext.listConnections(db)));
  r.post('/connections/test', handleAsync(req => ext.testConnection(db, fetcher, req.body, req.body?.id || undefined)));
  r.post('/connections', handleAsync(req => ext.saveConnection(db, fetcher, req.body)));
  r.put('/connections/:id', handleAsync(req => ext.saveConnection(db, fetcher, req.body, p(req.params.id))));
  r.post('/connections/:id/disconnect', handle(req => ext.disconnect(db, p(req.params.id))));

  // F12 and M4 relationships, F27 renewal
  r.get('/concerns', handle(() => rel.listConcerns(db)));
  r.post('/concerns', handle(req => ({ id: rel.saveConcern(db, req.body) })));
  r.get('/people/summary', handle(() => rel.listPeopleSummary(db, today(db))));
  r.get('/people/:id', handle(req => rel.getPerson(db, p(req.params.id), today(db))));
  r.post('/deposits', handle(req => ({ id: rel.saveDeposit(db, req.body) })));
  r.post('/deposits/:id/kept', handle(req => rel.setDepositKept(db, p(req.params.id), !!req.body.kept)));
  r.get('/preparations', handle(() => rel.listPreparations(db)));
  r.post('/preparations', handle(req => ({ id: rel.savePreparation(db, req.body) })));
  r.get('/synergy', handle(() => rel.listSynergy(db)));
  r.post('/synergy', handle(req => ({ id: rel.saveSynergy(db, req.body) })));
  r.get('/delegations', handle(() => rel.listDelegations(db)));
  r.post('/delegations', handle(req => ({ id: rel.saveDelegation(db, req.body) })));
  r.get('/voice-plans', handle(() => rel.listVoicePlans(db)));
  r.post('/voice-plans', handle(req => ({ id: rel.saveVoicePlan(db, req.body) })));
  r.post('/renewal', handle(req => ({ id: rel.saveRenewal(db, req.body) })));
  r.post('/renewal/:id/done', handle(req => rel.setRenewalDone(db, p(req.params.id), !!req.body.done)));
  r.post('/calendar', handle(req => cal.createEntry(db, req.body)));
  r.put('/calendar/:id', handle(req => cal.updateEntry(db, p(req.params.id), req.body)));

  // M5 — Mentor (advisory only)
  r.get('/mentor/recent', handle(() => mentor.recentConversations(db)));
  // Pending AI suggestions (US-029). Missing ones are generated first; if the mentor fails, existing cards still show with the error.
  r.get('/mentor/pending', handleAsync(async () => {
    let error: string | null = null;
    try { await sug.refreshSuggestions(db, provider); }
    catch (e) { error = 'The mentor didn’t respond, so new suggestions may be missing. Planning still works.'; console.error('[mentor] suggestion refresh failed:', e instanceof Error ? e.message : e); }
    return { cards: sug.listPending(db), error };
  }));
  r.get('/suggestions/adjustment/:id', handle(req => sug.getAdjustment(db, p(req.params.id))));
  r.post('/suggestions/adjustment/:id', handle(req => sug.decideAdjustment(db, p(req.params.id), req.body)));
  r.post('/suggestions/adjustment/:id/revise', handle(req => sug.reviseAdjustment(db, p(req.params.id), req.body)));
  r.post('/suggestions/feasibility/:id', handle(req => sug.respondFeasibility(db, p(req.params.id), req.body)));
  r.post('/suggestions/quadrant/:kind/:id', handle(req => sug.respondQuadrant(db, p(req.params.kind), p(req.params.id), req.body)));
  r.post('/plan-items', handle(req => ({ id: sug.addPlanItem(db, req.body) })));
  r.post('/weeks/:start/reassess', handle(req => sug.reassessWeek(db, p(req.params.start))));
  r.get('/mentor/conversations/:id', handle(req => mentor.getConversation(db, p(req.params.id))));
  r.post('/mentor/conversations', (req, res, next) => { mentor.send(db, provider, req.body).then(c => res.json(c), next); });
  r.post('/mentor/conversations/:id/turns', (req, res, next) => { mentor.send(db, provider, req.body, p(req.params.id)).then(c => res.json(c), next); });
  r.post('/mentor/conversations/:id/decision', handle(req => mentor.decide(db, p(req.params.id), req.body)));
  r.get('/mentor/free-slot', handle(() => ({ slot: mentor.freeSlot(db) })));

  // M6 Reviews and indicators; reference pages
  r.get('/days/:date/review', handle(req => rev.getDailyReview(db, p(req.params.date))));
  r.put('/days/:date/review', handle(req => rev.saveDailyReview(db, p(req.params.date), req.body)));
  r.get('/weeks/:start/review', handle(req => rev.getWeeklyReview(db, p(req.params.start))));
  r.put('/weeks/:start/review', handle(req => rev.saveWeeklyReview(db, p(req.params.start), req.body)));
  r.get('/months/:month/reflection', handle(req => rev.getMonthlyReflection(db, p(req.params.month))));
  r.put('/months/:month/reflection', handle(req => rev.saveMonthlyReflection(db, p(req.params.month), req.body)));
  r.post('/goals/:id/reviews', handle(req => rev.saveGoalReview(db, p(req.params.id), req.body)));
  r.get('/indicators', handle(req => rev.indicators(db, req.query.weekStart as string | undefined)));
  r.get('/evidence', handle(() => evidence(db)));

  // Planner gaps: Daily Tracker, handwritten pages, monthly grid
  r.get('/trackers', handle(() => pages.listTrackers(db)));
  r.post('/trackers', handle(req => ({ id: pages.saveTracker(db, req.body) })));
  r.put('/trackers/:id', handle(req => ({ id: pages.saveTracker(db, req.body, p(req.params.id)) })));
  r.get('/days/:date/trackers', handle(req => pages.trackersForDay(db, p(req.params.date))));
  r.put('/days/:date/trackers/:id', handle(req => { notPast(p(req.params.date)); return pages.setTrackerValue(db, p(req.params.date), p(req.params.id), req.body); }));
  r.get('/days/:date/ink', handle(req => pages.getInk(db, p(req.params.date))));
  r.put('/days/:date/ink', handle(req => { notPast(p(req.params.date)); return pages.saveInk(db, p(req.params.date), req.body); }));
  r.get('/months/:month/calendar', handle(req => pages.monthGrid(db, p(req.params.month))));
  r.get('/months/:month/summary', handle(req => pages.monthSummary(db, p(req.params.month))));
  r.put('/months/:month/focus', handle(req => pages.saveMonthFocus(db, p(req.params.month), req.body)));

  // Notebook: coloured tabs with typed or draft pages
  // Daily quote: any day, past or future, since a quote isn't part of the plan.
  r.get('/days/:date/quotes', handle(req => quotes.quotesForDay(db, p(req.params.date))));
  r.post('/quotes', handle(req => ({ id: quotes.saveForDay(db, req.body) })));
  r.put('/quotes/:id', handle(req => ({ id: quotes.updateQuote(db, p(req.params.id), req.body) })));
  r.delete('/quotes/:id', handle(req => quotes.deleteQuote(db, p(req.params.id))));
  r.get('/notebook', handle(req => ({ ...nb.listNotebook(db, req.query.q), colors: nb.TAB_COLORS })));
  r.post('/notebook/tabs', handle(req => ({ id: nb.saveTab(db, req.body) })));
  r.put('/notebook/tabs/:id', handle(req => ({ id: nb.saveTab(db, req.body, p(req.params.id)) })));
  r.post('/notebook/tabs/:id/move', handle(req => nb.moveTab(db, p(req.params.id), Number(req.body?.dir))));
  r.delete('/notebook/tabs/:id', handle(req => nb.deleteTab(db, p(req.params.id), req.query.moveTo)));
  r.post('/notebook/pages', handle(req => ({ id: nb.createPage(db, null, req.body ?? {}) })));
  r.post('/notebook/tabs/:id/pages', handle(req => ({ id: nb.createPage(db, p(req.params.id), req.body ?? {}) })));
  r.get('/notebook/pages/:id', handle(req => nb.getPage(db, p(req.params.id))));
  r.patch('/notebook/pages/:id', handle(req => nb.updatePage(db, p(req.params.id), req.body)));
  r.delete('/notebook/pages/:id', handle(req => nb.deletePage(db, p(req.params.id))));
  // Recently deleted: restore within 30 days, or delete for good.
  // Images in pages: the picture's bytes are the request body; its real type is read from its content, not the header.
  r.post('/notebook/pages/:id/images', express.raw({ type: () => true, limit: nb.MAX_IMAGE_BYTES + 1024 }),
    handle(req => nb.addImage(db, p(req.params.id), req.body, req.query.name)));
  r.get('/notebook/images/:id', handle((req, res) => {
    const img = nb.readImage(db, p(req.params.id));
    res.set({ 'Content-Type': img.mime, 'X-Content-Type-Options': 'nosniff', 'Cache-Control': 'private, max-age=31536000, immutable',
      'Content-Disposition': `inline; filename*=UTF-8''${encodeURIComponent(img.name)}`, 'Content-Security-Policy': "default-src 'none'" });
    res.send(Buffer.from(img.data));
  }));
  r.get('/notebook/deleted', handle(() => nb.listDeleted(db)));
  r.post('/notebook/deleted/:id/restore', handle(req => nb.restorePage(db, p(req.params.id))));
  r.delete('/notebook/deleted/:id', handle(req => nb.erasePage(db, p(req.params.id))));

  // Compliance
  r.get('/audit', handle(req => listAudit(db, req.query as Record<string, unknown>)));

  app.use('/api', r);
  app.use('/api', (_req, res) => res.status(404).json({ message: 'Not found' }));
  app.use(errorHandler);
  return app;
}
