# My Compass

A single-user personal planner (Covey's 7 Habits, First Things First, 8th Habit, Stoic principles) built on the paper Franklin planner. It's a local web app: an Express API with Node's built-in `node:sqlite`, and a React 18 client built with Vite and TanStack Query. It ships as a Windows installer. README.md lists every feature that has been built; keep it current.

## Commands

- `npm run dev`: API on 3101 (watch) and Vite on 5173. Data goes in `data/my-compass.db`.
- `npm run seed:demo`, then `npm run dev:demo`: sample data in `data/demo.db`. Use it to check UI changes in the browser.
- `npm test`: Vitest and supertest API tests, run against an in-memory DB.
- `npm run typecheck`: `tsc --noEmit` over server, client and tests.
- `npm run package`: builds `release/My-Compass-Setup-<version>.exe` (Node SEA plus Inno Setup). `build-installer.cmd` does the same and writes `build-installer.log`.

## How work is delivered (one increment per feature)

1. Branch from `main`: `increment-<n>-<short-name>`.
2. Build the feature, adding or extending tests in `tests/` (one file per feature area).
3. `npm test` and `npm run typecheck` must both pass.
4. Bump the minor version in `package.json` (0.16.0 → 0.17.0).
5. Add a row to the "What's built" table in README.md. Write it from the user's point of view: plain words, feature names in **bold**, keys named.
6. Commit as `<Feature summary, comma-separated> (v0.x.0)`, merge into `main`, then `npm run package`.

## Code layout

- `server/app.ts`: every route, mounted under `/api`. Routes stay thin and call `server/services/*.ts`.
- `server/db.ts`: schema as an ordered `MIGRATIONS` array tracked with `PRAGMA user_version`. **Only ever append a migration**, never edit an old one; users have existing databases. Every table carries the audit columns (`created_at`, `created_by`, `updated_at`, `updated_by`).
- `server/mentor/`: AI mentor. `simulated` (default, rule-based, no data leaves the PC) or `claude` (Anthropic SDK, `MENTOR_MODEL`). Switching on `claude` is blocked on decision D-037 (which records are sent, plus the PDPA notice).
- `server/calendars/`: read-only Google and Outlook iCal feeds. Feed URLs are encrypted with AES-256-GCM (`server/secrets.ts`).
- `shared/`: domain types and date helpers used by both server and client.
- `src/pages/`: one file per planner page. Shared UI goes in `src/ui/`, and the shell, routing and shortcuts in `src/shell/` and `src/lib/`.

## Rules the product depends on

- **The AI only advises.** The mentor proposes and the user decides. The server validates each suggestion (it must reference offered items, real quadrants and free slots). Never let AI output change the plan directly.
- **Audit every change.** Write the audit record in the same transaction as the change it records (US-002).
- **Past days are read-only** for planning (the `notPast` guard). The daily review is the exception.
- **"Today" is in the user's time zone**: use `today(db)` from `server/context.ts`, never `new Date()`. Tests pin it with `process.env.PLANNER_TODAY`.
- Validation errors return 400 with `{ errors: { field: 'Message.' } }`. Write messages as plain sentences.
- Store per-device UI preferences (layout, text size, dismissed nudges) in `localStorage` inside try/catch. Planner data goes in SQLite.
- Indicators are worked out each time they're asked for and never stored. Trackers and habit pages are never scored.
- Retention: records are deleted 7 years after creation (`server/retention.ts`).
- Keep light and dark themes, keyboard access, and reduced motion working for every UI change.
