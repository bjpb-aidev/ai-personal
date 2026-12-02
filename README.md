# My Compass

A personal planner that connects values, mission and roles with weekly Big Rocks, a prioritized daily list and a native calendar, built on The 7 Habits, First Things First, The 8th Habit and Stoic principles. An AI mentor gives advisory guidance only; every change to the plan is the user's decision.

This repository implements **every story in the User Story Backlog v0.2 (14 Oct 2026)**. US-040, paging through dates, was added once D-033 was decided on 20 Oct 2026. It also adds features carried over from the paper Franklin planner: the monthly calendar grid, mini calendars, a Daily Tracker and a handwritten page.

## Run it

Requires Node.js 24 or later.

```bash
npm install
npm run dev
```

Open http://localhost:5173. The API runs on port 3101 (the installed app uses 3001, so both can run at once) and your data is stored in `data/my-compass.db` (SQLite, created on first start).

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
| `npm test` | API tests covering the Tier 0–5 acceptance criteria |
| `npm run typecheck` | TypeScript check for server, client and tests |
| `npm run build` then `npm start` | Production build served by the API on port 3101 |

Settings live in `.env` (copy `.env.example`). All are optional.

## Windows installer

```bash
npm run package
```

This builds `release/My-Compass-Setup-<version>.exe`. It needs Inno Setup (`winget install JRSoftware.InnoSetup`); without it, you get only the portable folder in `build/package`.

The installer:
- installs for the current user without administrator rights;
- adds Start menu shortcuts and, optionally, a desktop shortcut;
- runs without Node.js on the target PC (`My Compass.exe` is a Node single-executable app).

Opening My Compass starts it on this computer and opens it in the browser. Opening it while it's already running just reopens the browser. Keep its window open while you use it.

Data is stored in `%LOCALAPPDATA%\My Compass` (`my-compass.db`, `credential.key`). Uninstalling keeps this folder. Optional settings go in `%LOCALAPPDATA%\My Compass\.env`.

The installer isn't code-signed, so Windows SmartScreen may show a warning the first time it's run. Choose **More info** › **Run anyway**.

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
| US-015 | Circle of Influence: record a concern with a next step, or close it as outside your influence (D-013) |
| US-019 | Calendar Connections: Google Calendar and Outlook through each calendar's secret iCal address; Test Configuration before Save; states Connected, Needs re-authorisation, Error, Disconnected |
| US-020 | External events retrieved when Today or Calendar opens or weekly planning starts (D-014); shown hatched and read-only with the source name; last-retrieved time and a warning when a connection needs attention |
| US-021 | Overlap rules: native entries against each other and against external events (never two external events); conflicts are recorded, audited and resolved when the overlap goes away |
| US-024 | Emotional Bank Account deposits on Week plan, Today, People and Person Detail; mark as made |
| US-025–026 | Conversations: Seek First preparations and Synergy outcomes |
| US-027 | Stewardship delegations, tracked privately; a related task is set to Delegated with that owner |
| US-028 | Developing Others: development plans, shown on Person Detail |
| US-032 | Sharpen the Saw by dimension on Week plan and Today; mark as done |
| US-029 | Mentor column lists every pending suggestion; the Mentor button shows the count; deciding anywhere removes the card everywhere |
| US-012 | Plan feasibility: the mentor suggests items to decline, defer or delegate; Accept, Change or Dismiss; "Mark an item" for your own choices; Delegate continues to New Delegation and links back |
| US-014 | Time Matrix: a suggested quadrant for today's tasks and entries and this week's Big Rocks; the AI never sets your placement |
| US-022–023 | Overlap suggestions as a sticky note on Today: Accept moves your entry, Change opens Revise Adjustment, Dismiss leaves the plan as is; moving the entry yourself closes the suggestion |
| US-030–031 | Reflection and commitment conversations (built in increment 1); suggestions now name the Big Rock's goal |
| US-033 | Daily review: compare the outcome with what happened, settle each open task (carry forward to tomorrow by default, complete or remove), and record a lesson that shows on tomorrow's Today |
| US-034 | Weekly review with Big Rocks, deposits kept and renewal done; "what should change" shows when you plan next week |
| US-035 | Goal review: Continue, Revise (opens the goal form), Pause or Close; review history on Goal Detail |
| US-036 | Monthly reflection; its adjustments show on next month's overview |
| US-037 | Indicators: Big Rocks completed and scheduled this week, an 8-week trend with a text alternative, and items rescheduled 3 or more times. Calculated each time and never stored |
| US-038–039 | 7 Habits and Stoic Teachings pages with evidence from your own records; no checkboxes or scores |
| US-003 | Retention: records are deleted 7 years after creation, with no archive. Runs at start-up and every 24 hours, is safe to re-run, and logs counts only |
| US-040 | Paging through dates: ◀ ▶, a Past/Today/Upcoming marker, Back to today, and jump to a date. Steps by day on Today, by week on Week and Calendar, and by month on Month. The viewed date is shared across tabs |
| Monthly grid | A 7-column "Month at a glance" grid with each day's entries, external events, milestones, deposits and renewal, plus markers for outcome set, reviewed and handwritten page. Select a day to open it. A Goals card sits beside it |
| Mini calendars | This month and next on Today. Select a day to turn to it |
| Daily Tracker | Track what you choose (yes/no, a number with a unit, or a few words) on Today. Values are kept but never scored. Archive a tracker and its past values stay |
| Handwritten page | One ruled page per day for a pen, finger or mouse, with pen pressure, four inks, three widths, a stroke eraser, undo and redo, and automatic saving |
| Notebook | Below Planner in the rail. Notes that don't belong to a day, kept under coloured tabs (eight colours; rename, recolour and reorder). Each page is Typed (typing on the paper) or Draft (pen, finger or mouse, with the same tools as the handwritten page), on lined, grid, dotted or blank paper. Pages save automatically and can move to another tab |
| Daily quote | On Today, under the date. Type a quote and its author; it saves as you type and is kept against the calendar day, so it shows again on that day every year. Each year can add its own quote; the newest shows first, with earlier years under "Also on this day". Works on any day, past or future. Outside leap years, 28 Feb also shows 29 Feb quotes |
| Scrolling | Slim scrollbars in the theme colours (no Windows arrow buttons); the planner's date bar stays in view while scrolling; a Back to top button appears on long pages; smooth scrolling unless the system asks for reduced motion. Fixed a stray scrollbar on the planner tab row |
| Editing on Today | Daily notes and decisions can be edited (text, reason, owner, follow-up and link) with Edit beside each note. In the Time Matrix, each quadrant has Add (a new task already placed there), selecting a task moves it to another quadrant, takes it out, or opens it for editing, and tasks not placed yet are listed under the matrix. Moves are audited. Past days stay read-only |
| Drag and drop | In the Time Matrix, drag a task to another quadrant, or onto "Not placed yet" to take it out. Works with a mouse, a finger or a pen; a tap or click still opens the placement dialog, which is also the keyboard route |
| Quote text size | A− and A+ beside the quote change its size, remembered on this device. There is no upper limit: past Extra large each A+ makes it bigger again, and long quotes wrap |
| Carry-forward | Unfinished tasks (Not started or In progress) from earlier days are offered at the top of the task list under "Carried forward to today", with where they came from, days open and times carried. **Add to today** keeps their priority and status; ⋯ reschedules, delegates or removes. The earlier day still shows each one as "Not completed · carried forward to …", and its review counts it. A task open 3 or more days, or moved 3 or more times, is marked "Keeps coming back" with Ask the mentor (advice only). A day planned ahead previews today's open tasks. Every carry is recorded and audited |
| Deciding on carried tasks | Whatever you decide on a carried task (Add to today, Add as in progress, Mark completed, Reschedule, Delegate, Remove) moves it onto that day's prioritized list with that status, so the day shows every decision. It keeps its priority letter and joins the end of that group (A3 after A1 and A2). **Add all to today** adds every carried task in priority order. If the day has no plan yet, one is started without a main outcome, and Today keeps asking for the outcome |
| Journal stamps on notes | Each daily note or decision is stamped automatically with the time it was saved (and the date, when it differs from the day shown), in your time zone. Editing a note adds "edited" with the time. The note form says when it was recorded |
| Note links | A daily note or decision can link to several items at once: today's tasks, this week's Big Rocks, active goals, roles and values. Chosen links show as chips you can remove. If one doesn't exist yet, create a value, role, goal or this week's Big Rock from the note form, and it's linked straight away. Existing notes keep their task or Big Rock link |
| Task links | The task form's "Big Rock it advances" is replaced by the same **Linked to** picker as notes: a task can link to several Big Rocks, goals, roles and values (optional), and a missing value, role, goal or Big Rock can be created from the form. Today shows every link under the task. The task's first Big Rock link still drives the indicators, Time Matrix suggestions and the mentor. Existing tasks keep their Big Rock |
| Month view | **Monthly focus** (a short theme, editable on the page). **Top priorities**: active goals with progress worked out from the tasks and Big Rocks linked to each this month (no bar when nothing is linked), plus the month's outcomes. **Time booked this month**: hours by calendar category, external hours apart, and balance across roles; hours rather than a % until available hours are set (D-015). The calendar shows a coloured dot per category, times, read-only external events, tasks done per day (e.g. 3/5) and week numbers that open the Weekly Compass. Category chips filter the calendar (remembered on this device). Selecting a day or "+N more" opens **Day details** in the companion column (outcome, agenda, tasks, notes, Open day, Add item) without leaving the month. Arrow keys move between days; Enter opens details. Narrow screens get a day-by-day list. Goals moved from the lower section into Top priorities |
| Mission and Values tabs | Compass has separate **Mission** and **Values** tabs. Mission holds the personal mission (with versions) and Find Your Voice. Values lists each value with what it means, how it shows, and how many tasks and notes link to it, with Add value and Reflect with the mentor |
| Quick notes on Today | **Daily notes & decisions** has a one-line box: type a note or decision and press Enter (or Add), and it's saved with its time stamp without leaving Today. Links are now optional for notes; reason, owner, follow-up and links can be added later with **Add details**, or straight away with **More…**. The section is open by default, and folded only on a past day with nothing recorded |
| Appointment colours by source | Appointments are shaded by where they come from: **Outlook blue**, **Google Calendar orange** and **My Compass green**, on the Calendar week grid, Today's schedule, the Month grid and Day details, in light and dark themes. Outlook and Google events keep a light stripe and dashed edge to show they're read-only. My Compass entries keep a small category dot, and Big Rocks have a bolder edge. Focused work's category colour moved from blue to plum so Outlook is the only blue. A legend (Outlook · Google Calendar · My Compass) shows on Calendar and Month |
| Quick add for tasks | A one-line box at the top of Today's task list: type a task and press Enter. Start with a capital **A**, **B** or **C** (and optionally a number) to set the priority, e.g. "A Call vendor" or "B2 Draft memo"; without one it's added as B. It joins the end of its priority group. If the day has no plan yet, one is started and Today keeps asking for the main outcome. **More…** opens the full form |
| Keyboard shortcuts | In the planner: **T** Today, **W** Week, **M** Month, **← / →** previous or next day, week or month, **N** new task (quick add on Today), **C** quick capture, **?** the list of shortcuts (also the ? button in the running head). They're ignored while typing, inside dialogs, and where arrow keys already move something (month grid, calendar entries, handwritten page) |
| Jump to and Customise Today | A **Jump to** row at the top of Today (Outcome, Schedule, Tasks, Relationships & renewal, Tracker, Notes, Time Matrix) scrolls to that part and opens it if folded. **Customise Today** shows, hides and reorders the optional blocks (daily quote, mini calendars, schedule, relationship & renewal, tracker & handwritten page, notes, Time Matrix), remembered on this device. The outcome, next action and task list always show |
| Settings in the rail | The rail has **Workspace** (Planner, Notebook) and **Settings** (Calendar Connections, Audit Trail), replacing Compliance and System Administration. The Compass tab's address is now `#compass`; older `#mission` links still open it |
| Compass sub-tabs grouped | Compass sub-tabs are grouped under **Direction** (Mission, Values, Roles, Goals) and **Wisdom** (7 Habits, Stoic, Circle of Influence) |
| Nudges on Today | Gentle banners on Today, only on the real today: **Review today** after 18:00 if the day was planned and not reviewed; **Yesterday wasn't reviewed**; **Plan this week** on the first two days of the week, and **Plan next week** on its last day, until the week is confirmed; **Reflect on the month** in its last two days and the first three days of the next. Each links to the right page and disappears once done; × hides it for the day on this device |
| Plan your week | A step-by-step page (`#plan-week`, also **Plan your week** on the Week plan): review last week → set the focus → choose Big Rocks → schedule them → confirm the week. Each step shows where it stands and opens the page you already use |
| Search everything | A search box in the top bar (press **/** from anywhere) searches tasks, daily notes and decisions, Notebook pages, quotes, daily and weekly reviews, monthly reflections, goals, values, Big Rocks, calendar entries and people. Results are grouped, matches are highlighted, chips filter by type, and each result opens where it lives, turned to its date |
| Date links | Any planner address can carry `?date=YYYY-MM-DD` (for example `#today?date=2026-11-20`) to turn the planner to that date; search results, nudges and Plan your week use it |
| Simpler Notebook | Open it and write. The Notebook always has a tab (**Notes** is added the first time), and an empty tab opens on blank paper with the cursor ready: start typing and the page is made. **New page** opens a page straight away, with no questions. A page is named by its first line until you give it a title (clear the title to go back). The page list shows the most recently edited first, with the time or date and a preview line, and **Filter pages…** finds pages by title or text across all tabs. The page header keeps just the title and save status; **⋯** holds Paper, Move to tab and Delete. Deleting a page needs no confirmation: it goes to **Recently deleted** with **Undo** in the message, and can be restored for 30 days before it's deleted for good (or **Delete now**). Deleting a tab asks where its pages go: another tab, or Recently deleted. The last tab can be renamed but not deleted |
| Drawings inside pages | There's one kind of Notebook page: text stays text, and **Insert drawing** (beside Saved) puts a sketch box under the line the cursor is on, moving with the text around it. Draw with a pen, finger or mouse. While a drawing is selected, its tools (pen, eraser, four inks, three widths, Undo, Redo, **Shorter**, **Taller**, **Remove drawing**) float at the bottom of the window, so they never cover your text. A box grows when you draw near its bottom edge and is always a whole number of lines tall, so the text below stays on the ruling. **Remove drawing** joins the text back up and offers Undo. A page can hold any number of drawings. Existing pages are kept: typed pages are unchanged, and each earlier drawing became a page holding that drawing, with its title, paper and strokes. Pages with drawings show a pen icon and "1 drawing" in the list |
| Images in pages | Add pictures to a Notebook page three ways: **Insert image** (choose one or more files), paste a picture while typing, or drop pictures onto the page. They go under the line the cursor is on, like drawings. PNG, JPEG, GIF and WebP up to 10 MB each; the file's real type is checked from its content, and other files are refused with a message. Large photos are scaled to 2400 pixels on their longer side (GIFs are kept as they are, so they can still move). Select a picture for **Small**, **Medium**, **Large** or **Full width** (never stretched past its own size), **Open full size**, or **Remove image** (with Undo; Delete also removes a selected picture). Pictures keep to the page's ruling. They're stored in the planner database with their page, so they move, go to Recently deleted and come back with it, and are deleted with it for good. A picture taken off a page is cleared a day later. Pages with pictures show "1 image" in the list |
| Deleting Notebook tabs | Delete a tab three ways: the **Delete tab** button (bin icon) beside the tab name above its pages, **right-click** a tab and choose **Delete tab…** (the **Menu** key or **Shift+F10** opens the same menu from the keyboard), or select a tab and press **Delete**. You choose where its pages go: another tab, or Recently deleted (restorable for 30 days). Nothing is deleted until you confirm, and **Keep tab** is the default. Even your only tab can be deleted: a new, empty “Notes” tab takes its place |
| Deleting pages from the list | Hover over a page in a Notebook tab’s page list and a **Delete page** button (bin icon) appears where its time is; click it to put the page in Recently deleted, with **Undo** in the message. From the keyboard, select a page in the list and press **Delete**, or **Tab** to its bin button. If the page is open, what you just typed is saved first, and the next page opens. The times on the right of the list now line up |

**Mentor companion:** a conversation (D-046) that asks a clarifying question when it lacks context, names the principle behind each suggestion, and offers a next step that you confirm. Conversations and turns are kept for audit.

**How suggestions are made:** the mentor only proposes. The server checks each proposal before storing it: it must refer to an item the server offered, use a real quadrant or disposition, and for overlaps pick one of the free slots the planner calculated. When a conflict needs resolving, Big Rocks keep their time and commitments with other people move last. Suggestions are generated the first time they're needed. If the mentor fails, existing cards still show, with a Retry message.

## Connecting your calendars (D-038)

My Compass reads your calendars through each calendar's private iCal address. The address only allows reading, so My Compass can't change your events.

- **Google Calendar (web):** Settings › your calendar › Integrate calendar › "Secret address in iCal format".
- **Outlook (web):** Settings › Calendar › Shared calendars › Publish a calendar › "Can view all details" › copy the ICS link.

Paste the address in **Calendar Connections**, then select **Test Configuration**. Save appears after the test passes. The address is encrypted at rest with AES-256-GCM and is never shown again.

The encryption key is kept apart from the planner database, in `data/credential.key`. You can supply `CREDENTIAL_KEY` (base64, 32 bytes) instead. Keep the key safe: without it, saved addresses can't be decrypted and you would need to paste them again.

Recurring events are expanded, and times are converted to your time zone. Providers may refresh these feeds only every few hours.

## The AI mentor (D-037)

`MENTOR_PROVIDER` selects the mentor:

- `simulated` (default): rule-based replies built from your own records. No data leaves the computer.
- `claude`: uses the Anthropic API from the server, with `ANTHROPIC_API_KEY` and `MENTOR_MODEL` (default `claude-opus-5-5`). It is set up to fall back to another model automatically if a request is refused.

Before you switch to `claude`, D-037 still needs to be resolved: confirm which records are sent and the PDPA notice for notes about other people.

## Project layout

```
server/            Express API (TypeScript, Node's built-in node:sqlite)
  db.ts            schema migrations, audit columns, transactions, audit writer
  services/        direction (M1), planning (M2), calendar (M3), relationships (M4, F12, F27), reviews (M6), evidence, audit
  retention.ts     7-year deletion job (US-003)
  calendars/       iCal reading, connections and retrieval (F16), overlap rules (F17)
  secrets.ts       credential encryption
  mentor/          provider interface, simulated and Claude providers, conversations, suggestions (F09, F11, F18, F19)
shared/            domain enums and record types (Data Entity Spec v0.6), date helpers
src/               React client (Vite, React Query)
  shell/           master shell and planner frame (CC-06), quick capture
  pages/           Today, Week, Calendar, Month, Compass, People, Circle of Influence, Reviews, 7 Habits, Stoic, Connections, Audit, forms
  mentor/          mentor companion column (CC-07)
  ui/              design-system components, form contract (CC-02), toasts and modals
tests/             API tests (Vitest + Supertest)
```

## Assumptions in this increment

These are open decisions. Each choice below can be changed later.

- **D-030, stack:** React, TypeScript and Vite on the client; Node, Express and SQLite on the server.
- **D-031, D-038, sign-in:** one local user and no sign-in. The server listens on 127.0.0.1 only.
- **D-036, week and time zone:** the week starts on Monday and "today" uses Asia/Singapore. Both are stored on the user record.
- **D-039, adding people:** people are added inline, from a picker with "Add a person…", in every form that names someone.
- **D-032, deleting:** nothing can be deleted by hand. Tasks are removed by status, and roles are made inactive. The Notebook is the exception: tabs and pages can be deleted after a confirmation, and deleting a tab deletes its pages. Each delete is audited. Daily quotes are the same: they can be deleted after a confirmation.
- **D-035, older records with newer ones attached:** a record past 7 years is kept while a younger record still refers to it, and is deleted in the first run after that younger record goes. Nothing is ever left pointing at a deleted record. The planner user record itself is never deleted.
- **Daily quotes and retention:** quotes are never deleted by the 7-year retention run, because they exist to come back every year (owner decision, 22 Oct 2026).
- **D-033, date navigation:** included (20 Oct 2026). Past days are read-only for planning: outcome, tasks, notes, tracker and handwriting. A missed daily review can still be saved. Future days can be planned ahead. The viewed date lasts for the browser session and follows the real today again when you return to it.
- **D-040, event copies:** each retrieval updates the stored copy of an event rather than adding a new one, and every retrieval is audited. Events that disappear from a feed are kept but no longer shown. Disconnecting keeps the copies too.
- **D-041, conversation parties:** one party per preparation. The data model allows more.
- **D-015, overlaps only:** all-day external events are shown, but they don't count as overlaps. Capacity checks are deferred.
- **Retrieval timing:** events are retrieved when a page opens, but each connection is retrieved at most once every 2 minutes. Retrieval covers 14 days back to 56 days ahead.
- **Inferred fields (Tier 4):** these are additions to the Data Entity Spec:
  - the target entry and suggested times on AdjustmentRecommendation, so Accept can apply the change;
  - a quadrant response on tasks, Big Rocks and entries, so Dismiss can clear the card;
  - when each week was last assessed for feasibility.
- **Feasibility runs once per week:** use "Ask the mentor again" after adding items. Suggestions are limited to four.
- **Small additions beyond the spec:**
  - Big Rock status can be changed from the Week plan table.
  - A task rescheduled to today appears under "Carried over to today", with an "Add to today" button.
- **D-028, brand assets:** the logo and BB mark are placeholders.
