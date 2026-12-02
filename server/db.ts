import { DatabaseSync } from 'node:sqlite';
import { mkdirSync } from 'node:fs';
import { dirname } from 'node:path';
import { randomUUID } from 'node:crypto';

// Standard audit columns (CreatedAt, CreatedBy, UpdatedAt, UpdatedBy) are on every entity (Data Entity Spec conventions).
const AUDIT_COLS = `created_at TEXT NOT NULL, created_by TEXT NOT NULL, updated_at TEXT NOT NULL, updated_by TEXT NOT NULL`;

/** Schema migrations, applied in order and tracked with PRAGMA user_version. */
export const MIGRATIONS: string[] = [
  `
  CREATE TABLE planner_user (id TEXT PRIMARY KEY, display_name TEXT NOT NULL, time_zone TEXT NOT NULL, week_start_day INTEGER NOT NULL DEFAULT 1, ${AUDIT_COLS});

  -- M1 Purpose and Direction
  CREATE TABLE value (id TEXT PRIMARY KEY, name TEXT NOT NULL, meaning TEXT, behaviour TEXT, ${AUDIT_COLS});
  CREATE TABLE mission_statement (id TEXT PRIMARY KEY, version INTEGER NOT NULL UNIQUE, is_current INTEGER NOT NULL,
    statement TEXT NOT NULL, contribution TEXT, character TEXT, relationships TEXT, boundaries TEXT, ${AUDIT_COLS});
  CREATE UNIQUE INDEX one_current_mission ON mission_statement(is_current) WHERE is_current = 1;
  CREATE TABLE contribution_statement (id TEXT PRIMARY KEY, version INTEGER NOT NULL UNIQUE, is_current INTEGER NOT NULL,
    purpose TEXT NOT NULL, capabilities TEXT, contribution TEXT, ${AUDIT_COLS});
  CREATE UNIQUE INDEX one_current_voice ON contribution_statement(is_current) WHERE is_current = 1;
  CREATE TABLE role (id TEXT PRIMARY KEY, name TEXT NOT NULL, responsibilities TEXT, desired_contribution TEXT,
    is_active INTEGER NOT NULL DEFAULT 1, ${AUDIT_COLS});
  CREATE TABLE person (id TEXT PRIMARY KEY, display_name TEXT NOT NULL, relationship_note TEXT, ${AUDIT_COLS});
  CREATE TABLE role_important_person (id TEXT PRIMARY KEY, role_id TEXT NOT NULL REFERENCES role(id), person_id TEXT NOT NULL REFERENCES person(id),
    ${AUDIT_COLS}, UNIQUE(role_id, person_id));
  CREATE TABLE goal (id TEXT PRIMARY KEY, role_id TEXT NOT NULL REFERENCES role(id), desired_outcome TEXT NOT NULL, success_measure TEXT,
    target_date TEXT, next_milestone TEXT, review_date TEXT,
    status TEXT NOT NULL DEFAULT 'Active' CHECK (status IN ('Active','Paused','Closed')), ${AUDIT_COLS});
  CREATE TABLE goal_review (id TEXT PRIMARY KEY, goal_id TEXT NOT NULL REFERENCES goal(id), reviewed_on TEXT NOT NULL, progress_assessment TEXT NOT NULL,
    decision TEXT NOT NULL CHECK (decision IN ('Continue','Revise','Pause','Close')), ${AUDIT_COLS});

  -- M2 Priority Planning and Execution
  CREATE TABLE monthly_overview (id TEXT PRIMARY KEY, month TEXT NOT NULL UNIQUE, ${AUDIT_COLS});
  CREATE TABLE monthly_item (id TEXT PRIMARY KEY, monthly_overview_id TEXT NOT NULL REFERENCES monthly_overview(id),
    item_type TEXT NOT NULL CHECK (item_type IN ('Fixed commitment','Milestone','Monthly outcome')), description TEXT NOT NULL,
    item_date TEXT, role_id TEXT REFERENCES role(id), ${AUDIT_COLS},
    CHECK (item_type <> 'Monthly outcome' OR role_id IS NOT NULL));
  CREATE TABLE weekly_plan (id TEXT PRIMARY KEY, week_start TEXT NOT NULL UNIQUE, weekly_focus TEXT, known_constraints TEXT,
    plan_status TEXT NOT NULL DEFAULT 'Draft' CHECK (plan_status IN ('Draft','Confirmed')), ${AUDIT_COLS});
  CREATE TABLE big_rock (id TEXT PRIMARY KEY, weekly_plan_id TEXT NOT NULL REFERENCES weekly_plan(id), role_id TEXT NOT NULL REFERENCES role(id),
    goal_id TEXT REFERENCES goal(id), responsibility TEXT, title TEXT NOT NULL, intended_result TEXT NOT NULL,
    suggested_quadrant TEXT, quadrant_suggestion_reason TEXT, time_matrix_quadrant TEXT, unscheduled_reason TEXT,
    status TEXT NOT NULL DEFAULT 'Planned' CHECK (status IN ('Planned','In progress','Completed','Deferred','Dropped')), ${AUDIT_COLS});
  CREATE TABLE daily_plan (id TEXT PRIMARY KEY, plan_date TEXT NOT NULL UNIQUE, main_outcome TEXT NOT NULL, big_rock_id TEXT REFERENCES big_rock(id), ${AUDIT_COLS});
  CREATE TABLE action (id TEXT PRIMARY KEY, description TEXT NOT NULL,
    daily_plan_id TEXT REFERENCES daily_plan(id), monthly_overview_id TEXT REFERENCES monthly_overview(id),
    priority_class TEXT CHECK (priority_class IN ('A','B','C')), sequence_number INTEGER CHECK (sequence_number > 0),
    suggested_quadrant TEXT, quadrant_suggestion_reason TEXT, time_matrix_quadrant TEXT CHECK (time_matrix_quadrant IN ('I','II','III','IV')),
    planning_response TEXT,
    status TEXT NOT NULL DEFAULT 'Not started' CHECK (status IN ('Not started','In progress','Completed','Rescheduled','Delegated','Removed')),
    rescheduled_date TEXT, delegated_owner_id TEXT REFERENCES person(id), big_rock_id TEXT REFERENCES big_rock(id),
    captured INTEGER NOT NULL DEFAULT 0, ${AUDIT_COLS},
    CHECK (daily_plan_id IS NOT NULL OR monthly_overview_id IS NOT NULL),
    CHECK (daily_plan_id IS NULL OR (priority_class IS NOT NULL AND sequence_number IS NOT NULL)),
    CHECK (status <> 'Rescheduled' OR rescheduled_date IS NOT NULL),
    CHECK (status <> 'Delegated' OR delegated_owner_id IS NOT NULL));
  CREATE TABLE action_status_change (id TEXT PRIMARY KEY, action_id TEXT NOT NULL REFERENCES action(id), new_status TEXT NOT NULL, changed_at TEXT NOT NULL, ${AUDIT_COLS});
  CREATE TABLE daily_note (id TEXT PRIMARY KEY, note_text TEXT NOT NULL, reason TEXT, owner TEXT, follow_up_date TEXT,
    action_id TEXT REFERENCES action(id), big_rock_id TEXT REFERENCES big_rock(id), note_date TEXT NOT NULL, ${AUDIT_COLS},
    CHECK (action_id IS NOT NULL OR big_rock_id IS NOT NULL));

  -- M3 Native calendar
  CREATE TABLE calendar_entry (id TEXT PRIMARY KEY, title TEXT NOT NULL, start_at TEXT NOT NULL, end_at TEXT NOT NULL,
    entry_category TEXT NOT NULL CHECK (entry_category IN ('Big Rock','Focused work','Relationship activity','Renewal activity','Personal commitment')),
    big_rock_id TEXT REFERENCES big_rock(id), action_id TEXT REFERENCES action(id),
    suggested_quadrant TEXT, quadrant_suggestion_reason TEXT, time_matrix_quadrant TEXT, ${AUDIT_COLS},
    CHECK (end_at > start_at));

  -- M5 AI mentor (conversations kept for audit, D-018, D-046)
  CREATE TABLE mentor_interaction (id TEXT PRIMARY KEY, interaction_at TEXT NOT NULL,
    interaction_type TEXT NOT NULL CHECK (interaction_type IN ('Direction reflection','Commitment alignment')),
    context_feature TEXT NOT NULL, user_decision TEXT, ${AUDIT_COLS});
  CREATE TABLE mentor_turn (id TEXT PRIMARY KEY, mentor_interaction_id TEXT NOT NULL REFERENCES mentor_interaction(id), turn_number INTEGER NOT NULL,
    speaker TEXT NOT NULL CHECK (speaker IN ('User','AI mentor')),
    turn_kind TEXT NOT NULL CHECK (turn_kind IN ('Message','Reply','Clarifying question','Suggestion')),
    turn_content TEXT NOT NULL, principle TEXT, turn_at TEXT NOT NULL, ${AUDIT_COLS}, UNIQUE(mentor_interaction_id, turn_number));

  -- M6 reviews read by the planning pages (F28 -> F10, F29 -> F07)
  CREATE TABLE daily_review (id TEXT PRIMARY KEY, daily_plan_id TEXT NOT NULL UNIQUE REFERENCES daily_plan(id), outcome_comparison TEXT NOT NULL, lesson TEXT, ${AUDIT_COLS});
  CREATE TABLE weekly_review (id TEXT PRIMARY KEY, weekly_plan_id TEXT NOT NULL UNIQUE REFERENCES weekly_plan(id), advanced_what_mattered TEXT NOT NULL,
    obstacles TEXT, changes_for_next_week TEXT, ${AUDIT_COLS});

  -- Cross-cutting audit trail (US-002); read-only from the UI
  CREATE TABLE audit_record (id TEXT PRIMARY KEY, at TEXT NOT NULL, record_type TEXT NOT NULL, description TEXT NOT NULL,
    feature TEXT NOT NULL, actor TEXT NOT NULL CHECK (actor IN ('User','Planner','AI mentor')), ${AUDIT_COLS});
  CREATE INDEX audit_at ON audit_record(at);
  `,
  // ---- Tier 3: external calendars, conflicts, relationships, renewal ----
  `
  -- Read-only external calendars (F16, D-001, D-025). The secret iCal link is the credential: stored encrypted, never returned.
  CREATE TABLE external_calendar_connection (id TEXT PRIMARY KEY,
    provider TEXT NOT NULL CHECK (provider IN ('Google Calendar','Microsoft Outlook')), account_identifier TEXT NOT NULL,
    calendar_name TEXT, credential TEXT,
    connection_status TEXT NOT NULL CHECK (connection_status IN ('Connected','Needs re-authorisation','Error','Disconnected')),
    last_refreshed_at TEXT, last_error TEXT, ${AUDIT_COLS});
  -- Copies of external events kept for audit (D-017). One copy per provider event, updated on each retrieval (D-040 default).
  CREATE TABLE external_calendar_event (id TEXT PRIMARY KEY, connection_id TEXT NOT NULL REFERENCES external_calendar_connection(id),
    provider_event_reference TEXT NOT NULL, title TEXT, start_at TEXT NOT NULL, end_at TEXT NOT NULL, retrieved_at TEXT NOT NULL,
    is_current INTEGER NOT NULL DEFAULT 1, -- 0 when the event no longer appears in the feed; the copy is kept, not shown
    ${AUDIT_COLS}, UNIQUE(connection_id, provider_event_reference));
  CREATE INDEX ext_event_start ON external_calendar_event(start_at);

  -- Rules-based overlap detection (F17, D-015: overlaps only). pair_key identifies the two participants.
  CREATE TABLE schedule_conflict (id TEXT PRIMARY KEY, conflict_type TEXT NOT NULL DEFAULT 'Overlap' CHECK (conflict_type = 'Overlap'),
    detected_at TEXT NOT NULL, conflict_status TEXT NOT NULL DEFAULT 'Open' CHECK (conflict_status IN ('Open','Resolved')),
    pair_key TEXT NOT NULL, ${AUDIT_COLS});
  CREATE INDEX conflict_pair ON schedule_conflict(pair_key, conflict_status);
  CREATE TABLE conflict_participant (id TEXT PRIMARY KEY, schedule_conflict_id TEXT NOT NULL REFERENCES schedule_conflict(id),
    calendar_entry_id TEXT REFERENCES calendar_entry(id), external_calendar_event_id TEXT REFERENCES external_calendar_event(id),
    big_rock_id TEXT REFERENCES big_rock(id), ${AUDIT_COLS},
    CHECK (calendar_entry_id IS NOT NULL OR external_calendar_event_id IS NOT NULL OR big_rock_id IS NOT NULL));

  -- F12 Circle of Influence (D-013)
  CREATE TABLE influence_concern (id TEXT PRIMARY KEY, concern TEXT NOT NULL,
    influence_status TEXT NOT NULL CHECK (influence_status IN ('Action identified','Outside my influence')), proactive_action TEXT, ${AUDIT_COLS},
    CHECK ((influence_status = 'Action identified' AND proactive_action IS NOT NULL) OR (influence_status = 'Outside my influence' AND proactive_action IS NULL)));

  -- M4 Relationships and enabling others (private to the user; PDPA applies, D-024)
  CREATE TABLE emotional_bank_account_deposit (id TEXT PRIMARY KEY, weekly_plan_id TEXT NOT NULL REFERENCES weekly_plan(id),
    person_id TEXT NOT NULL REFERENCES person(id), deposit_description TEXT NOT NULL, planned_date TEXT NOT NULL,
    is_kept INTEGER NOT NULL DEFAULT 0, ${AUDIT_COLS});
  CREATE TABLE seek_first_preparation (id TEXT PRIMARY KEY, conversation_subject TEXT NOT NULL, ${AUDIT_COLS});
  CREATE TABLE preparation_party (id TEXT PRIMARY KEY, seek_first_preparation_id TEXT NOT NULL REFERENCES seek_first_preparation(id),
    person_id TEXT NOT NULL REFERENCES person(id), needs_to_understand TEXT NOT NULL, win_win_meaning TEXT, ${AUDIT_COLS});
  CREATE TABLE synergy_outcome (id TEXT PRIMARY KEY, perspectives_contributed TEXT NOT NULL, third_alternative_options TEXT,
    agreed_outcome TEXT NOT NULL, ${AUDIT_COLS});
  CREATE TABLE stewardship_delegation (id TEXT PRIMARY KEY, owner_id TEXT NOT NULL REFERENCES person(id), desired_result TEXT NOT NULL,
    purpose TEXT, guidelines TEXT, action_id TEXT REFERENCES action(id), ${AUDIT_COLS});
  CREATE TABLE voice_development_plan (id TEXT PRIMARY KEY, person_id TEXT NOT NULL REFERENCES person(id), strengths TEXT,
    development_action TEXT NOT NULL, shared_purpose TEXT, ${AUDIT_COLS});

  -- F27 Sharpen the Saw (D-023)
  CREATE TABLE renewal_commitment (id TEXT PRIMARY KEY, weekly_plan_id TEXT NOT NULL REFERENCES weekly_plan(id),
    dimension TEXT NOT NULL CHECK (dimension IN ('Physical','Mental','Social/Emotional','Spiritual')), activity TEXT NOT NULL,
    planned_date TEXT, planned_time TEXT, reflection TEXT, is_completed INTEGER NOT NULL DEFAULT 0, ${AUDIT_COLS});

  -- Calendar entries can give time to a deposit, renewal activity or development action (F15, F20, F24, F27).
  ALTER TABLE calendar_entry ADD COLUMN emotional_bank_account_deposit_id TEXT REFERENCES emotional_bank_account_deposit(id);
  ALTER TABLE calendar_entry ADD COLUMN renewal_commitment_id TEXT REFERENCES renewal_commitment(id);
  ALTER TABLE calendar_entry ADD COLUMN voice_development_plan_id TEXT REFERENCES voice_development_plan(id);
  `,
  // ---- Tier 4: AI suggestions the user decides on (D-006, D-020, D-021) ----
  `
  -- F09: items to decline, defer or delegate, suggested by the mentor or chosen by the user (D-020).
  CREATE TABLE plan_adjustment_item (id TEXT PRIMARY KEY, weekly_plan_id TEXT NOT NULL REFERENCES weekly_plan(id),
    item_kind TEXT NOT NULL CHECK (item_kind IN ('BigRock','Action','CalendarEntry')), item_id TEXT NOT NULL, item_label TEXT NOT NULL,
    suggested_by_ai INTEGER NOT NULL,
    suggested_disposition TEXT CHECK (suggested_disposition IN ('Decline','Defer','Delegate')), suggestion_reason TEXT,
    user_response TEXT CHECK (user_response IN ('Accepted','Changed','Ignored')),
    disposition TEXT CHECK (disposition IN ('Decline','Defer','Delegate')),
    stewardship_delegation_id TEXT REFERENCES stewardship_delegation(id), ${AUDIT_COLS},
    CHECK (suggested_by_ai = 0 OR (suggested_disposition IS NOT NULL AND suggestion_reason IS NOT NULL)),
    CHECK (suggested_by_ai = 1 OR disposition IS NOT NULL));
  -- Inferred: when the mentor last assessed a week, so an empty assessment isn't repeated on every page load.
  ALTER TABLE weekly_plan ADD COLUMN feasibility_assessed_at TEXT;

  -- F18/F19: an AI-suggested adjustment for a conflict and the user's decision. The target entry and times are inferred
  -- fields: they make "Accept" applicable without parsing the suggestion text.
  CREATE TABLE adjustment_recommendation (id TEXT PRIMARY KEY, schedule_conflict_id TEXT REFERENCES schedule_conflict(id),
    calendar_entry_id TEXT NOT NULL REFERENCES calendar_entry(id), suggested_date TEXT NOT NULL, suggested_start TEXT NOT NULL, suggested_end TEXT NOT NULL,
    trade_off_explanation TEXT NOT NULL, suggested_adjustment TEXT NOT NULL, suggestion_reason TEXT, principle TEXT,
    user_decision TEXT CHECK (user_decision IN ('Accepted','Revised','Rejected')), revised_adjustment TEXT, decided_at TEXT,
    closed_reason TEXT, ${AUDIT_COLS},
    CHECK (user_decision <> 'Revised' OR revised_adjustment IS NOT NULL));

  -- F11: the user's response to a quadrant suggestion (inferred; lets Dismiss clear the card while keeping the AI output).
  ALTER TABLE action ADD COLUMN quadrant_response TEXT CHECK (quadrant_response IN ('Accepted','Changed','Not adopted'));
  ALTER TABLE big_rock ADD COLUMN quadrant_response TEXT CHECK (quadrant_response IN ('Accepted','Changed','Not adopted'));
  ALTER TABLE calendar_entry ADD COLUMN quadrant_response TEXT CHECK (quadrant_response IN ('Accepted','Changed','Not adopted'));
  `,
  // ---- Tier 5: monthly reflection (F31) and retention run summaries (US-003) ----
  `
  CREATE TABLE monthly_reflection (id TEXT PRIMARY KEY, monthly_overview_id TEXT NOT NULL UNIQUE REFERENCES monthly_overview(id),
    reflection TEXT, adjustments TEXT NOT NULL, ${AUDIT_COLS});
  -- One row per retention run: when it ran and how many records of each type it deleted. Holds no deleted content (US-003-AC06).
  CREATE TABLE retention_run (id TEXT PRIMARY KEY, run_at TEXT NOT NULL, cutoff TEXT NOT NULL, deleted_counts TEXT NOT NULL, ${AUDIT_COLS});
  `,
  // ---- Planner gaps (owner request, 20 Oct 2026): daily tracker and handwritten pages ----
  `
  -- What the user chooses to track each day. Values are recorded, never scored (Scope excludes habit scoring).
  CREATE TABLE tracker (id TEXT PRIMARY KEY, name TEXT NOT NULL, kind TEXT NOT NULL CHECK (kind IN ('Yes/No','Number','Text')), unit TEXT,
    sort_order INTEGER NOT NULL DEFAULT 0, is_active INTEGER NOT NULL DEFAULT 1, ${AUDIT_COLS});
  CREATE TABLE tracker_entry (id TEXT PRIMARY KEY, tracker_id TEXT NOT NULL REFERENCES tracker(id), entry_date TEXT NOT NULL, value TEXT NOT NULL,
    ${AUDIT_COLS}, UNIQUE(tracker_id, entry_date));
  -- One handwritten page per day, stored as vector strokes (JSON).
  CREATE TABLE ink_page (id TEXT PRIMARY KEY, page_date TEXT NOT NULL UNIQUE, strokes TEXT NOT NULL, ${AUDIT_COLS});
  `,
  // ---- Notebook (owner request, 20 Oct 2026): coloured tabs holding typed or handwritten (draft) pages ----
  `
  CREATE TABLE notebook_tab (id TEXT PRIMARY KEY, title TEXT NOT NULL, color TEXT NOT NULL, sort_order INTEGER NOT NULL, ${AUDIT_COLS});
  CREATE TABLE notebook_page (id TEXT PRIMARY KEY, tab_id TEXT NOT NULL REFERENCES notebook_tab(id), title TEXT NOT NULL,
    kind TEXT NOT NULL CHECK (kind IN ('Typed','Draft')), paper TEXT NOT NULL CHECK (paper IN ('Lined','Grid','Dotted','Blank')),
    body TEXT NOT NULL DEFAULT '', strokes TEXT NOT NULL DEFAULT '[]', sort_order INTEGER NOT NULL, ${AUDIT_COLS});
  CREATE INDEX notebook_page_tab ON notebook_page(tab_id, sort_order);
  `,
  // ---- Daily quote (owner request, 22 Oct 2026): one quote per calendar day per year, shown again on that day every year ----
  `
  CREATE TABLE daily_quote (id TEXT PRIMARY KEY, month_day TEXT NOT NULL, year INTEGER NOT NULL, text TEXT NOT NULL, author TEXT, ${AUDIT_COLS},
    UNIQUE (month_day, year));
  `,
  // ---- Carry-forward (owner request, 26 Oct 2026): unfinished tasks are offered on the next day; each move is kept ----
  `
  -- One row each time a task moves from one day's list to a later day's list. The earlier day keeps showing it as
  -- not completed and carried forward, so reviews of that day stay accurate.
  CREATE TABLE action_carry (id TEXT PRIMARY KEY, action_id TEXT NOT NULL REFERENCES action(id),
    from_daily_plan_id TEXT NOT NULL REFERENCES daily_plan(id), from_date TEXT NOT NULL,
    to_daily_plan_id TEXT NOT NULL REFERENCES daily_plan(id), to_date TEXT NOT NULL, carried_at TEXT NOT NULL, ${AUDIT_COLS});
  CREATE INDEX action_carry_action ON action_carry(action_id);
  CREATE INDEX action_carry_from ON action_carry(from_daily_plan_id);
  `,
  // ---- Note links (owner request, 27 Oct 2026): a note can link to several tasks, Big Rocks, goals, roles and values ----
  `
  -- Keep the existing task and Big Rock links, then rebuild daily_note without its single-link columns. Nothing references
  -- daily_note yet, so the old table can be dropped inside this transaction.
  CREATE TABLE note_link_copy AS SELECT id AS note_id, action_id, big_rock_id, created_at, created_by, updated_at, updated_by FROM daily_note;
  CREATE TABLE daily_note_new (id TEXT PRIMARY KEY, note_text TEXT NOT NULL, reason TEXT, owner TEXT, follow_up_date TEXT,
    note_date TEXT NOT NULL, ${AUDIT_COLS});
  INSERT INTO daily_note_new SELECT id, note_text, reason, owner, follow_up_date, note_date, created_at, created_by, updated_at, updated_by FROM daily_note;
  DROP TABLE daily_note;
  ALTER TABLE daily_note_new RENAME TO daily_note;
  CREATE INDEX daily_note_date ON daily_note(note_date);
  -- One row per linked item. One reference column per kind (exactly one is set), so every link is a real foreign key and
  -- retention never leaves a link pointing at a deleted record.
  CREATE TABLE daily_note_link (id TEXT PRIMARY KEY, daily_note_id TEXT NOT NULL REFERENCES daily_note(id),
    action_id TEXT REFERENCES action(id), big_rock_id TEXT REFERENCES big_rock(id), goal_id TEXT REFERENCES goal(id),
    role_id TEXT REFERENCES role(id), value_id TEXT REFERENCES value(id), ${AUDIT_COLS},
    CHECK ((action_id IS NOT NULL) + (big_rock_id IS NOT NULL) + (goal_id IS NOT NULL) + (role_id IS NOT NULL) + (value_id IS NOT NULL) = 1));
  CREATE INDEX daily_note_link_note ON daily_note_link(daily_note_id);
  INSERT INTO daily_note_link (id, daily_note_id, action_id, created_at, created_by, updated_at, updated_by)
    SELECT lower(hex(randomblob(16))), note_id, action_id, created_at, created_by, updated_at, updated_by FROM note_link_copy WHERE action_id IS NOT NULL;
  INSERT INTO daily_note_link (id, daily_note_id, big_rock_id, created_at, created_by, updated_at, updated_by)
    SELECT lower(hex(randomblob(16))), note_id, big_rock_id, created_at, created_by, updated_at, updated_by FROM note_link_copy WHERE big_rock_id IS NOT NULL;
  DROP TABLE note_link_copy;
  `,
  // ---- Task links (owner request, 27 Oct 2026): a task links to several Big Rocks, goals, roles and values, like notes ----
  `
  -- action.big_rock_id stays as the task's first Big Rock link, so planning indicators and the mentor keep working.
  CREATE TABLE action_link (id TEXT PRIMARY KEY, action_id TEXT NOT NULL REFERENCES action(id),
    big_rock_id TEXT REFERENCES big_rock(id), goal_id TEXT REFERENCES goal(id), role_id TEXT REFERENCES role(id), value_id TEXT REFERENCES value(id),
    ${AUDIT_COLS}, CHECK ((big_rock_id IS NOT NULL) + (goal_id IS NOT NULL) + (role_id IS NOT NULL) + (value_id IS NOT NULL) = 1));
  CREATE INDEX action_link_action ON action_link(action_id);
  INSERT INTO action_link (id, action_id, big_rock_id, created_at, created_by, updated_at, updated_by)
    SELECT lower(hex(randomblob(16))), id, big_rock_id, created_at, created_by, updated_at, updated_by FROM action WHERE big_rock_id IS NOT NULL;
  `,
  // ---- Month view (owner request, 27 Oct 2026): a short focus statement for the month, like the weekly focus ----
  `
  ALTER TABLE monthly_overview ADD COLUMN monthly_focus TEXT;
  `,
  // ---- Simpler notebook (owner request, 2 Dec 2026): deleted pages wait 30 days in Recently deleted before they go ----
  `
  -- deleted_at set = in Recently deleted. deleted_from keeps the tab's name when the tab itself was deleted.
  -- An empty title means the page is named by its first line.
  ALTER TABLE notebook_page ADD COLUMN deleted_at TEXT;
  ALTER TABLE notebook_page ADD COLUMN deleted_from TEXT;
  `,
  // ---- Sketches in pages (owner request, 2 Dec 2026): one kind of page, holding text with sketch boxes between lines ----
  `
  -- blocks: JSON array of {"type":"text","text":...} and {"type":"sketch","id":...,"height":...,"strokes":[...]}.
  -- body keeps the page's text (text blocks joined by new lines) for names, previews and search; strokes is no longer used.
  -- A typed page becomes one text block; a drawing becomes one sketch box (the old page height) followed by an empty line.
  ALTER TABLE notebook_page ADD COLUMN blocks TEXT NOT NULL DEFAULT '[]';
  UPDATE notebook_page SET blocks = CASE kind
    WHEN 'Draft' THEN json_array(
      json_object('type', 'sketch', 'id', lower(hex(randomblob(8))), 'height', 1414, 'strokes', json(strokes)),
      json_object('type', 'text', 'text', ''))
    ELSE json_array(json_object('type', 'text', 'text', body)) END;
  UPDATE notebook_page SET kind = 'Typed', strokes = '[]';
  `,
  // ---- Images in pages (owner request, 2 Dec 2026): pictures attached to a notebook page, shown between its lines ----
  `
  -- The picture itself is kept in the planner database, so it is backed up, moved and retained with the page it belongs to.
  -- A page's blocks refer to an image by id: {"type":"image","id":...,"imageId":...,"width":25|50|75|100,"alt":...}.
  CREATE TABLE notebook_image (id TEXT PRIMARY KEY, page_id TEXT NOT NULL REFERENCES notebook_page(id), name TEXT NOT NULL,
    mime TEXT NOT NULL CHECK (mime IN ('image/png','image/jpeg','image/gif','image/webp')), bytes INTEGER NOT NULL, data BLOB NOT NULL, ${AUDIT_COLS});
  CREATE INDEX notebook_image_page ON notebook_image(page_id);
  `
];

export type Row = Record<string, unknown>;

export class Db {
  readonly raw: DatabaseSync;
  /** Clock and actor are injectable so tests can fix "now". */
  now: () => Date = () => new Date();

  constructor(file: string) {
    if (file !== ':memory:') mkdirSync(dirname(file), { recursive: true });
    this.raw = new DatabaseSync(file);
    this.raw.exec('PRAGMA foreign_keys = ON; PRAGMA journal_mode = WAL;');
    this.migrate();
  }

  private migrate() {
    const current = Number((this.raw.prepare('PRAGMA user_version').get() as Row).user_version);
    for (let v = current; v < MIGRATIONS.length; v++) {
      this.tx(() => {
        this.raw.exec(MIGRATIONS[v]);
        this.raw.exec(`PRAGMA user_version = ${v + 1}`);
      });
    }
  }

  stamp() { return this.now().toISOString(); }
  id() { return randomUUID(); }

  all<T = Row>(sql: string, ...params: unknown[]): T[] { return this.raw.prepare(sql).all(...(params as never[])) as T[]; }
  get<T = Row>(sql: string, ...params: unknown[]): T | undefined { return this.raw.prepare(sql).get(...(params as never[])) as T | undefined; }
  run(sql: string, ...params: unknown[]) { return this.raw.prepare(sql).run(...(params as never[])); }

  /** Insert a row, filling id and the four audit columns. Returns the id. */
  insert(table: string, values: Row, by = 'User'): string {
    const id = (values.id as string) || this.id();
    const at = this.stamp();
    const row: Row = { ...values, id, created_at: at, created_by: by, updated_at: at, updated_by: by };
    const cols = Object.keys(row);
    this.run(`INSERT INTO ${table} (${cols.join(', ')}) VALUES (${cols.map(() => '?').join(', ')})`, ...cols.map(c => row[c] ?? null));
    return id;
  }

  /** Update columns on one row and refresh UpdatedAt / UpdatedBy. */
  update(table: string, id: string, values: Row, by = 'User') {
    const row: Row = { ...values, updated_at: this.stamp(), updated_by: by };
    const cols = Object.keys(row);
    this.run(`UPDATE ${table} SET ${cols.map(c => `${c} = ?`).join(', ')} WHERE id = ?`, ...cols.map(c => row[c] ?? null), id);
  }

  /** Run fn in one transaction: a change and its audit record commit together (DoD 5.4). Nested calls join the outer one. */
  private depth = 0;
  tx<T>(fn: () => T): T {
    if (this.depth > 0) return fn();
    this.raw.exec('BEGIN');
    this.depth++;
    try {
      const out = fn();
      this.raw.exec('COMMIT');
      return out;
    } catch (e) {
      this.raw.exec('ROLLBACK');
      throw e;
    } finally {
      this.depth--;
    }
  }

  /** Write an audit record (US-002). Call inside the same tx as the change it describes. */
  audit(type: string, what: string, feature: string, by: 'User' | 'Planner' | 'AI mentor' = 'User') {
    this.insert('audit_record', { at: this.stamp(), record_type: type, description: what, feature, actor: by }, by);
  }

  close() { this.raw.close(); }
}
