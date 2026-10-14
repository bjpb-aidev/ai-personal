import express from 'express';
import type { Db } from './db.ts';
import { errorHandler, handle } from './http.ts';
import { plannerUser, today } from './context.ts';
import * as dir from './services/direction.ts';
import * as plan from './services/planning.ts';
import * as cal from './services/calendar.ts';
import { listAudit } from './services/audit.ts';
import * as mentor from './mentor/service.ts';
import type { MentorProvider } from './mentor/provider.ts';
import { monthOf, weekStartOf } from '../shared/dates.ts';

export function createApp(db: Db, provider: MentorProvider) {
  const app = express();
  app.use(express.json({ limit: '200kb' }));
  const r = express.Router();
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
  r.get('/months/:month', handle(req => plan.getMonth(db, p(req.params.month))));
  r.post('/monthly-items', handle(req => ({ id: plan.saveMonthlyItem(db, req.body) })));
  r.get('/weeks/:start', handle(req => plan.getWeek(db, p(req.params.start))));
  r.put('/weeks/:start/focus', handle(req => ({ id: plan.saveWeekFocus(db, p(req.params.start), req.body) })));
  r.post('/weeks/:start/confirm', handle(req => plan.confirmWeek(db, p(req.params.start))));
  r.post('/big-rocks', handle(req => ({ id: plan.saveBigRock(db, req.body) })));
  r.patch('/big-rocks/:id', handle(req => plan.updateBigRock(db, p(req.params.id), req.body)));
  r.get('/days/:date', handle(req => plan.getDay(db, p(req.params.date))));
  r.put('/days/:date/outcome', handle(req => ({ id: plan.saveOutcome(db, p(req.params.date), req.body) })));
  r.post('/days/:date/pull/:id', handle(req => plan.pullIntoDay(db, p(req.params.id), p(req.params.date))));
  r.get('/actions/:id', handle(req => plan.getAction(db, p(req.params.id))));
  r.post('/actions', handle(req => ({ id: plan.createAction(db, req.body) })));
  r.put('/actions/:id', handle(req => plan.updateAction(db, p(req.params.id), req.body)));
  r.post('/actions/:id/status', handle(req => plan.setStatus(db, p(req.params.id), req.body)));
  r.post('/capture', handle(req => plan.capture(db, req.body)));
  r.post('/notes', handle(req => ({ id: plan.saveNote(db, req.body) })));

  // M3 — Native calendar
  r.get('/calendar', handle(req => cal.listEntries(db, p(req.query.from), p(req.query.to))));
  r.get('/calendar/:id', handle(req => cal.getEntry(db, p(req.params.id))));
  r.post('/calendar', handle(req => cal.createEntry(db, req.body)));
  r.put('/calendar/:id', handle(req => cal.updateEntry(db, p(req.params.id), req.body)));

  // M5 — Mentor (advisory only)
  r.get('/mentor/recent', handle(() => mentor.recentConversations(db)));
  r.get('/mentor/pending', handle(() => [])); // AI suggestion cards arrive with Tier 4 (F09, F11, F18)
  r.get('/mentor/conversations/:id', handle(req => mentor.getConversation(db, p(req.params.id))));
  r.post('/mentor/conversations', (req, res, next) => { mentor.send(db, provider, req.body).then(c => res.json(c), next); });
  r.post('/mentor/conversations/:id/turns', (req, res, next) => { mentor.send(db, provider, req.body, p(req.params.id)).then(c => res.json(c), next); });
  r.post('/mentor/conversations/:id/decision', handle(req => mentor.decide(db, p(req.params.id), req.body)));
  r.get('/mentor/free-slot', handle(() => ({ slot: mentor.freeSlot(db) })));

  // Compliance
  r.get('/audit', handle(req => listAudit(db, req.query as Record<string, unknown>)));

  app.use('/api', r);
  app.use('/api', (_req, res) => res.status(404).json({ message: 'Not found' }));
  app.use(errorHandler);
  return app;
}
