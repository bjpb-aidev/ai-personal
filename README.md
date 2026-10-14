# My Compass

A personal planner that connects values, mission and roles with weekly Big Rocks, a prioritized daily list and a native calendar, built on The 7 Habits, First Things First, The 8th Habit and Stoic principles. An AI mentor gives advisory guidance only; every change to the plan is the user's decision.

This repository implements **increment 1: backlog Tiers 0–2** of the User Story Backlog v0.2 (14 Oct 2026).

## Run it

Requires Node.js 24 or later.

```bash
npm install
npm run dev
```

Open http://localhost:5173. The API runs on port 3001 and your data is stored in `data/my-compass.db` (SQLite, created on first start).

To explore with sample data instead (a separate `data/demo.db`, dated around today):

```bash
npm run seed:demo
npm run dev:demo
```

| Script | What it does |
| --- | --- |
| `npm run dev` | API (watch mode) and web client together |
| `npm run dev:demo` | The same, using the demo database |
| `npm run seed:demo` | Rebuilds `data/demo.db` with sample data |
| `npm test` | API tests covering the Tier 0–2 acceptance criteria |
| `npm run typecheck` | TypeScript check for server, client and tests |
| `npm run build` then `npm start` | Production build served by the API on port 3001 |

Settings live in `.env` (copy `.env.example`). All are optional.

## What's built

| Story | Scope |
| --- | --- |
| US-001 | Shell: rail (Workspace, Compliance, System Administration), top bar, six planner tabs and sub-tabs, running head, light/dark/system theme, collapsible rail, Page not found |
| US-002 | Audit trail: written in the same transaction as each change; search, type filter, sort, pagination over 25 |
| US-004–006 | Values; mission with versions (exactly one current); Find Your Voice |
| US-007–008 | Roles with important people and the inactive guard (D-011); goals list, filters, Goal Detail |
| US-009 | Monthly overview items and the master task list |
| US-010–011 | Weekly focus and constraints; Big Rocks with protected-time status |
| US-013 | Today in the D-042 order: outcome with yesterday's lesson, next action, schedule, task list; notes and Time Matrix collapsed |
| US-016 | One-tap completion with Undo; reschedule, delegate, remove; status history and reschedule counts |
| US-017 | Daily notes and decisions linked to a task or Big Rock |
| US-018 | Calendar week grid with drag, resize, keyboard moves, click-to-create, Undo; task work sessions (D-044) |
| US-041 | Quick capture from any planner page to the month's master list; Organise |

**Mentor companion:** a conversation (D-046) that asks a clarifying question when it lacks context, names the principle behind each suggestion, and offers a next step that you confirm. Conversations and turns are kept for audit.

**Later tiers:** routes for later-tier pages (People, Reviews, 7 Habits, Stoic, Circle of Influence, Calendar Connections) show a "coming in a later release" page.

## The AI mentor (D-037)

`MENTOR_PROVIDER` selects the mentor:

- `simulated` (default): rule-based replies built from your own records. No data leaves the computer.
- `claude`: uses the Anthropic API from the server, with `ANTHROPIC_API_KEY` and `MENTOR_MODEL` (default `claude-opus-5-5`). It is set up to fall back to another model automatically if a request is refused.

Before you switch to `claude`, D-037 still needs to be resolved: confirm which records are sent and the PDPA notice for notes about other people.

## Project layout

```
server/            Express API (TypeScript, Node's built-in node:sqlite)
  db.ts            schema migrations, audit columns, transactions, audit writer
  services/        direction (M1), planning (M2), calendar (M3), audit
  mentor/          provider interface, simulated and Claude providers, conversation service
shared/            domain enums and record types (Data Entity Spec v0.6), date helpers
src/               React client (Vite, React Query)
  shell/           master shell and planner frame (CC-06), quick capture
  pages/           Today, Week, Calendar, Month, Compass, Audit, forms
  mentor/          mentor companion column (CC-07)
  ui/              design-system components, form contract (CC-02), toasts and modals
tests/             API tests (Vitest + Supertest)
```

## Assumptions in this increment

These are open decisions. Each choice below can be changed later.

- **D-030, stack:** React, TypeScript and Vite on the client; Node, Express and SQLite on the server.
- **D-031, D-038, sign-in:** one local user and no sign-in. The server listens on 127.0.0.1 only.
- **D-036, week and time zone:** the week starts on Monday and "today" uses Asia/Singapore. Both are stored on the user record.
- **D-039, adding people:** people are added inline, in the New Role form and in the Delegate dialog.
- **D-032, deleting:** nothing can be deleted. Tasks are removed by status; roles are made inactive.
- **D-033, date navigation:** not included. Pages show today, this week and this month.
- **Tier 3 timing:** overlap detection currently covers native entries only. External calendars, ScheduleConflict records and AI adjustment suggestions arrive with Tier 3–4.
- **Small additions beyond the spec:**
  - Big Rock status can be changed from the Week plan table.
  - A task rescheduled to today appears under "Carried over to today", with an "Add to today" button.
- **D-028, brand assets:** the logo and BB mark are placeholders.
