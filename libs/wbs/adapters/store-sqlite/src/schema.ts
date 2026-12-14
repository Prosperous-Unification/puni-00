import {
  ACCESS_OBJECT_KINDS,
  allowanceHundredthsOf,
  type AllowancePercent,
  ATTEMPT_OUTCOMES,
  BUDGET_POLICIES,
  CAPACITY_REPORT_OUTCOMES,
  COMPUTE_PROVIDER_KINDS,
  DOMAIN_CLAIM_STATUSES,
  type EstimateUnit,
  GRANT_ORIGINS,
  GRANT_SUBJECT_KINDS,
  HOLDS,
  INVITABLE_ROLES,
  JOIN_REQUEST_STATUSES,
  MEASURE_KINDS,
  MEASURE_METRICS,
  MEASURE_SCALES,
  ORGANIZATION_ROLES,
  PERSON_KINDS,
  READINESSES,
  RESOURCE_KINDS,
  type ResourceUseEvent,
  SOLVER_FAILURE_REASONS,
  SOLVER_OBJECTIVES,
} from '@wbs/domain';
import { sql } from 'drizzle-orm';
import {
  type AnySQLiteColumn,
  check,
  customType,
  foreignKey,
  index,
  integer,
  primaryKey,
  real,
  sqliteTable,
  sqliteView,
  text,
  unique,
  uniqueIndex,
} from 'drizzle-orm/sqlite-core';

import { workPackageAbbreviationGrammar } from './work-package-abbreviation-sql';

/**
 * The audit columns every stored record carries: when it was made, when it last
 * changed, and who made it. ADR 0012 is the decision; the acting user reaches
 * the write as a {@link WriteStamp} argument rather than as ambient context.
 *
 * A **function** and not a shared object, which is drizzle's own idiom for
 * this: a column builder is consumed by the table it is given to, so one
 * instance spread into twenty-four tables is one column twenty-four tables
 * believe they own. Called per table, each gets its own.
 *
 * **Nullable, and permanently so.** Forward migrations stay additive — blue and
 * green share one SQLite file across a swap — so these arrived on populated
 * tables with no default, and a default would have recorded an author who did
 * not write the row (R5: never convert an unknown into a default). A row older
 * than the migration has no author, `created_by` is null there, and the type
 * says so rather than inventing one. There is no later migration that tightens
 * them: the author of a row written before this existed is unknowable, not
 * unknown-for-now.
 *
 * Five tables carry none of this, and each for its own reason. `event_log`,
 * `command_journal` and `plan_event` record an **act** rather than a record —
 * they already hold the acting user and the instant, and nothing ever updates
 * them, so a `created_by` beside their `user_id` would be two columns for one
 * fact. `event_sequencer` is one counter row. `examples` is scaffold.
 */
const auditColumns = () => ({
  createdAt: integer('created_at'),
  ...auditColumnsBesidesCreatedAt(),
});

/**
 * {@link auditColumns} for the two tables that already dated themselves.
 *
 * `users` and `workPackage` have carried a `NOT NULL` `created_at` since they were
 * written, and it stays theirs: letting {@link auditColumns} supply a nullable
 * one in its place would weaken a column the database enforces, and make every
 * reader of a work package's age handle a null that cannot occur.
 */
const auditColumnsBesidesCreatedAt = () => ({
  updatedAt: integer('updated_at'),
  createdBy: text('created_by').references(() => users.id),
});

export const examples = sqliteTable('examples', {
  id: text('id').primaryKey(),
  label: text('label').notNull(),
  createdAt: integer('created_at').notNull(),
});

export type ExampleRow = typeof examples.$inferSelect;

/** A password account's address proof; only its digest is stored. */
export const emailChallenge = sqliteTable(
  'email_challenge',
  {
    id: text('id').primaryKey(),
    userId: text('user_id')
      .notNull()
      .references(() => users.id),
    email: text('email').notNull(),
    tokenDigest: text('token_digest').notNull(),
    expiresAt: integer('expires_at').notNull(),
    deliveryState: text('delivery_state', { enum: ['pending', 'delivered', 'failed'] }).notNull(),
    consumedAt: integer('consumed_at'),
    revokedAt: integer('revoked_at'),
    createdAt: integer('created_at').notNull(),
  },
  (challenge) => [uniqueIndex('email_challenge_token_digest').on(challenge.tokenDigest)],
);

/**
 * `passwordHash` holds an argon2id digest from `Bun.password`, never a
 * password. `username` is unique at the database level rather than only in the
 * service: two concurrent registrations of the same name both pass a
 * check-then-insert, and only a constraint stops the second one.
 */
export const users = sqliteTable(
  'users',
  {
    id: text('id').primaryKey(),
    username: text('username').notNull(),
    passwordHash: text('password_hash'),
    email: text('email'),
    emailVerified: integer('email_verified', { mode: 'boolean' }).notNull().default(false),
    idpIssuer: text('idp_issuer'),
    idpSub: text('idp_sub'),
    createdAt: integer('created_at').notNull(),
    // Written out rather than spread from `auditColumnsBesidesCreatedAt`, and
    // the reason is a type cycle rather than a preference: this table is the one
    // the helper's `created_by` points **at**, so a `users` that spread the
    // helper would need the helper's return type to know `users`. TypeScript
    // gives up on that and infers the spread as contributing nothing — every
    // table's row type silently lost all three columns, `db.select().from(tag)`
    // came back typed `{ id, name }`, and only the tests reading those columns
    // noticed. The self-reference is annotated for the same reason drizzle asks
    // for it: a column whose type mentions its own table cannot be inferred.
    updatedAt: integer('updated_at'),
    createdBy: text('created_by').references((): AnySQLiteColumn => users.id),
  },
  (t) => [
    uniqueIndex('users_username').on(t.username),
    uniqueIndex('users_email_normalized').on(sql`lower(${t.email})`),
    uniqueIndex('users_idp_identity').on(t.idpIssuer, t.idpSub),
  ],
);

export type UserRow = typeof users.$inferSelect;

export const eventSequencer = sqliteTable('event_sequencer', {
  subscription: text('subscription').primaryKey(),
  nextSeq: integer('next_seq').notNull().default(0),
});

export const eventLog = sqliteTable(
  'event_log',
  {
    id: integer('id').primaryKey({ autoIncrement: true }),
    subscription: text('subscription').notNull(),
    seq: integer('seq').notNull(),
    message: text('message').notNull(),
    createdAt: integer('created_at').notNull(),
  },
  (t) => [uniqueIndex('event_log_sub_seq').on(t.subscription, t.seq)],
);

export type EventLogRow = typeof eventLog.$inferSelect;

/**
 * One work breakdown structure and the scope of everything below it.
 *
 * The required project is its engagement parent. The creation actor is audit
 * metadata; current grants and restriction policy decide access.
 */
export const workPackage = sqliteTable(
  'work_package',
  {
    id: text('id').primaryKey(),
    name: text('name').notNull(),
    projectId: text('project_id')
      .notNull()
      .references((): AnySQLiteColumn => project.id),
    restricted: integer('restricted', { mode: 'boolean' }).notNull().default(false),
    solutionSlug: text('solution_slug'),
    solutionUrl: text('solution_url'),
    /**
     * Which of the four {@link EstimateMethod}s this work package plans with. Text
     * rather than an integer so a database anyone opens says `pessimistic`
     * instead of `3`, and defaulted so every existing work package keeps the PERT
     * behaviour it already had.
     */
    estimateMethod: text('estimate_method').notNull().default('pert'),
    /**
     * Which of the two `DependencyReach`es this work package's dependencies use —
     * how far into a predecessor a dependency reaches.
     *
     * Text for {@link estimateMethod}'s reason, and defaulted to `whole-item`
     * so **every work package that already exists** takes the rule Dany chose on
     * 2026-08-29 rather than keeping the August `anchor-slice` one. That is a
     * real change to every plan with a multi-step predecessor, and it is the
     * point of the column: see
     * `docs/adr/0010-a-dependencys-reach-is-a-work-packages-choice.md`.
     */
    depReach: text('dep_reach').notNull().default('whole-item'),
    // Historical column narratives below predate the setting_value lift; no scalar setting is stored here.
    /**
     * The three coefficients this work package's PERT figure weighs optimistic,
     * realistic and pessimistic by — see `PertWeights` in `@wbs/domain`, which
     * is also the boundary that reads them back.
     *
     * Three `real` columns rather than one JSON blob, for {@link estimateMethod}'s
     * reason: a database anyone opens says `4` under a column called
     * `pert_weight_realistic`, and no reader has to parse a string to answer
     * "what does this work package weigh the realistic figure by". Defaulted to the
     * textbook 1/4/1, which is the arithmetic every work package already had, so this
     * trio alone moves no plan.
     */
    /**
     * Which of the three `EstimateRounding`s one step's combined figure is
     * charged at — `floor`, `round` or `ceil`.
     *
     * Text and refused-on-read for {@link estimateMethod}'s reason. Defaulted to
     * `ceil`, and unlike the weights above **this default moves every existing
     * plan**: days were fractional until 2026-08-30 and are whole now, rounded
     * per step before the steps are summed. That is the point of the column, not
     * a side effect: see
     * `docs/adr/0011-final-days-are-whole-days-rounded-per-step.md`.
     */
    estimateRounding: text('estimate_rounding').notNull().default('ceil'),
    /**
     * The calendar day the plan begins, as `YYYY-MM-DD`, or null for a work package
     * that has not been placed on a calendar.
     *
     * Nullable rather than defaulted to the day the work package was made: a plan
     * with no start date is an ordinary state — an estimate nobody has committed
     * to a date yet — and inventing one would put dates on screen that nobody
     * chose. Without it the schedule still answers in day offsets, as it always
     * has.
     */
    startDate: text('start_date'),
    /**
     * How many times this work package has been written to — see {@link workItem}'s
     * `revision` for what a revision is and the rule that decides when one moves.
     *
     * The work package's own stored fields (name, restriction, estimate method, start
     * date) and its **satellites** move it. Its steps are a satellite: adding,
     * renaming or removing one changes what every estimate in the work package means,
     * and each of the three moves this column inside the transaction that makes
     * the change — see `StepRepository`, asserted in `repository/step.test.ts`.
     *
     * A work package's work items are **not** satellites of it. They are entities with
     * revisions of their own, and folding them in here would make this counter
     * move on every keystroke anybody types anywhere in the plan — a precondition
     * on it would then fail for two people editing unrelated branches.
     *
     * `work_package_access.last_opened_at` does not move it either: whose screen a
     * work package is on is navigation history, not a change to the plan.
     */
    revision: integer('revision').notNull().default(0),
    /**
     * When a delete of this work package began draining its optimizer work, and null
     * whenever no delete is pending — the durable cross-process fence the drain
     * protocol reads (tasks.md 3.1b, 3.9b).
     *
     * **Internal, and never a read-payload field.** It is not a user setting and
     * no boundary returns it; it exists so a coordinator in one process and a
     * delete in another agree on whether admission is closed for this work package
     * without either holding a lock the other can see. It lands in slice 3's own
     * additive migration rather than 3b's, because slices 3 and 3b ship as
     * separate reviewed PRs and the drain code in 3b would otherwise be written
     * against a column its own release does not have.
     */
    optimizationDeletePendingAt: integer('optimization_delete_pending_at'),
    /**
     * Whether this work package may spend solver time at all — the master switch
     * every optimizer admission predicate reads, and the reason the optimizer
     * costs nothing on a database that has merely been migrated.
     *
     * **Defaulted to false, and that default is the whole safety property.**
     * Every work package that already exists takes `false` at migration time, so
     * deploying the optimizer starts no solver anywhere until somebody turns it
     * on for one named work package. A column added ON, or added nullable and
     * backfilled afterwards, would start solvers for the entire database on the
     * deploy — see the watched red in tasks.md 3b.5, which flips this default
     * and watches the unmigrated-row case fail.
     *
     * **The `CHECK`s for this column and the two below it live in
     * `20260904140000_add_work_package_settings/migration.sql` and not in this
     * table's extras.** `workPackage` already exists, so each constraint is a column
     * constraint on an `ALTER TABLE … ADD COLUMN`; declaring them here as
     * table-level {@link check}s would describe a `CREATE TABLE` no migration
     * writes. The database holds them either way, which is the point — a
     * constraint the database does not hold is a convention the next writer can
     * break — and `work-package-settings.db.test.ts` reads them back off
     * `sqlite_master` rather than trusting this file.
     */
    optimizationEnabled: integer('optimization_enabled', { mode: 'boolean' })
      .notNull()
      .default(false),
    /**
     * Which of the two engines this work package's schedule is produced by: `fast`,
     * the heuristic that has always run, or `optimized`, the CP-SAT solver.
     *
     * Text rather than an integer for {@link estimateMethod}'s reason — a
     * database anyone opens says `optimized` instead of `1` — and refused on
     * read the same way (`isScheduleEngine`, tasks.md 3b.8). Defaulted to
     * `fast`, which is the behaviour every existing work package already had, so
     * this column alone moves no plan.
     *
     * Separate from {@link optimizationEnabled} because the two answer different
     * questions: this one is which engine the work package *wants*, and that one is
     * whether it is allowed to spend solver time at all. A work package may be
     * switched off with `optimized` still recorded, and it must come back to
     * `optimized` rather than to a default when it is switched on again.
     */
    scheduleEngine: text('schedule_engine').notNull().default('fast'),
    /**
     * Which of the two objectives the optimizer minimises for this work package:
     * `pri`, priority order, or `time`, makespan.
     *
     * Text and refused-on-read for {@link scheduleEngine}'s reason, and the same
     * two-member vocabulary the cache, the slot table and the queue store under
     * `objective` — one work package setting selects which of the cached pair is the
     * published one. Defaulted to `pri`, the order the Fast engine already
     * produces, so an existing work package switched to `optimized` gets an optimised
     * version of the plan it had rather than a different plan.
     */
    scheduleObjective: text('schedule_objective').notNull().default('pri'),
    /**
     * The IANA zone every day derived from an instant is read in — an
     * attempt's day on a card, a fact fill (`step-node-attempts` design D3).
     *
     * Defaulted to `UTC`, the day every reading had before, which is also what
     * makes `20261012120000_add_step_node_attempts` additive: the outgoing
     * colour's insert names no zone. Validated at the PATCH boundary with
     * `isTimezone`; `WorkPackageRepository.timezoneOf` refuses a stored value that
     * is not one.
     */
    /**
     * What a derived budget multiplies the pessimistic point by
     * (`wbs-measure-budgets` design D38), created by
     * `20261023170000_add_work_item_budget` with a column CHECK keeping it
     * above 0 and at most 1000. Defaulted to 1, which the outgoing release's
     * insert relies on.
     */
    createdAt: integer('created_at').notNull(),
    ...auditColumnsBesidesCreatedAt(),
    createdBy: text('created_by')
      .notNull()
      .references(() => users.id),
  },
  (t) => [uniqueIndex('work_package_solution_slug').on(t.solutionSlug)],
);

export type WorkPackageRow = typeof workPackage.$inferSelect;

/**
 * The two engines {@link workPackage.scheduleEngine} may name (tasks.md 3b.8).
 *
 * Declared here rather than beside {@link SOLVER_OBJECTIVES} because it is a
 * work package vocabulary and not an optimizer-table one: no row in the four
 * optimizer tables stores an engine. The objective deliberately has no twin —
 * `workPackage.schedule_objective` stores the same `'pri' | 'time'`
 * {@link SOLVER_OBJECTIVES} already names, so it is a fourth validated column
 * rather than a second vocabulary, and {@link isSolverObjective} reads it.
 *
 * The order matters to nothing and the membership matters to everything: it is
 * the list the migration's `CHECK (schedule_engine IN ('fast','optimized'))`
 * enumerates, and a value in one and not the other is a row the database
 * accepts and the read refuses, or the reverse.
 */
export { SCHEDULE_ENGINES, type ScheduleEngine } from '@wbs/domain';

/**
 * When one account last opened one work package, and nothing else.
 *
 * The picker sorts by it, which is the whole reason it exists: "the work package I
 * was in yesterday" is how people find their way back, and creation order
 * answers a question nobody asks. One row per pair, overwritten on each open —
 * a log would answer "how often" and "when before that", which nothing asks.
 *
 * Its own table rather than a column anywhere: the fact belongs to the pair,
 * not to the work package (every account has a different answer) and not to the
 * account (it has one per work package).
 */
export const workPackageAccess = sqliteTable(
  'work_package_access',
  {
    userId: text('user_id')
      .notNull()
      .references(() => users.id),
    workPackageId: text('work_package_id')
      .notNull()
      .references(() => workPackage.id),
    lastOpenedAt: integer('last_opened_at').notNull(),
    ...auditColumns(),
  },
  (t) => [primaryKey({ columns: [t.userId, t.workPackageId] })],
);

export type WorkPackageAccessRow = typeof workPackageAccess.$inferSelect;

/**
 * One unit of work, placed in a tree by `parentId` and among its siblings by
 * `position`.
 *
 * `position` is spaced in gaps of ten so an insertion writes one row instead of
 * renumbering the group; when a gap runs out the group is renumbered inside the
 * same transaction. It is an input, never displayed — the number the user sees
 * is derived from it on read.
 *
 * `frozenNumber` is the entire freeze mechanism. Null means the number is
 * derived; set means it was written down by a freeze because it had left the
 * tool, and it is then reported verbatim regardless of position. A row with it
 * set refuses to move until unfrozen.
 *
 * `id` is immutable for the life of the row. Dependencies between work items
 * will address it, and numbers are repadded and re-derived too often to be an
 * identity.
 */
export const workItem = sqliteTable(
  'work_item',
  {
    id: text('id').primaryKey(),
    workPackageId: text('work_package_id')
      .notNull()
      .references(() => workPackage.id),
    parentId: text('parent_id').references((): AnySQLiteColumn => workItem.id),
    position: integer('position').notNull(),
    name: text('name').notNull().default(''),
    notes: text('notes').notNull().default(''),
    frozenNumber: text('frozen_number'),
    /**
     * A calendar day this work item may not start before, or null.
     *
     * A **constraint**, never a pin: the schedule takes the later of this and
     * whatever its dependencies allow, so a predecessor that slips still
     * pushes this item along. Dany's call, 2026-08-06 — "keeps systems
     * independent". A hard pin would let a date contradict the dependency tree
     * and leave nothing to say which of the two was right.
     */
    startNoEarlierThan: text('start_no_earlier_than'),
    /**
     * Why this work item may not start before {@link workItem.startNoEarlierThan},
     * in the planner's own words, or null where nobody has said.
     *
     * **Words about the floor beside it, and nothing else.** Not a state, not a
     * flag, and not a second thing that holds a row back: the date is the whole
     * of the constraint and this is the whole of the explanation. It is what was
     * built instead of a `blocked` state — Dany, 2026-08-18, *"Yeah let's not do
     * blocked"* — because the engine already models being held back four ways
     * and the chart already names which of them binds, so the one thing missing
     * was why. `blocked until the 12th` is this column and the one above it.
     *
     * **Meaningless without a date, and refused without one.** The pair may be
     * neither, the date alone, or both; a reason with no date is
     * `isOrphanedNotBeforeReason` in `@wbs/domain` and
     * {@link WorkItemStore.patch} refuses it inside the transaction that would
     * have written it. Deliberately not a `CHECK` — the argument, which turns on
     * the outgoing release writing this table where it does not write
     * `step_progress`, is on the migration.
     *
     * Nullable with no default, because null is a real state and not a missing
     * empty string: the absence of a reason is how "nobody has said" is spelled
     * here, exactly as the absence of a row is in {@link actual} and
     * {@link stepProgress}. A blank typed into the field is normalised to null
     * at the controller rather than stored, so there is one spelling.
     *
     * At most `LONGEST_NOT_BEFORE_REASON` (200) characters, checked at the
     * controller — the width of the hover card and the cell that read it.
     *
     * **Read by no scheduling code.** `libs/wbs/domain/domain/src/schedule.ts` does not select it,
     * has an empty diff in the change that added it, and schedules a plan
     * identically with and without it.
     */
    startNoEarlierThanReason: text('start_no_earlier_than_reason'),
    /**
     * A calendar day this work item is owed by, or null.
     *
     * The mirror of {@link workItem.startNoEarlierThan} and deliberately shaped
     * like it: a nullable date-only `TEXT`, no default, and **no reason column
     * beside it**. The floor's `start_no_earlier_than_reason` gets no
     * counterpart here; adding one speculatively would be a second thing to
     * keep true about a date nobody has asked to explain.
     *
     * **It is not a floor pointing the other way.** A floor moves work later
     * and always wins the placement; a deadline moves work **nowhere**. It
     * orders the queue — minimum slack, then earliest date, in front of
     * priority — and where the plan cannot meet it the plan is reported *late*
     * rather than rewritten. A leaf whose floor stands after its deadline still
     * starts at its floor. The two folds differ for the same reason: an
     * ancestor's floor takes the **latest** of the tree, an ancestor's deadline
     * the **earliest**, because a constraint that binds tightens as it inherits.
     *
     * **Null is a real state**: the absence of a deadline, not a date that
     * happens to be far away. Every existing row reads null after the
     * migration — measured against a copy of dev's live database in
     * `openspec/changes/work-item-deadline/verify.md`, not assumed.
     *
     * **This column reaches the schedule as of slice 3.4/4.2.**
     * `WORK_ITEM_COLUMNS` names it, so every row selected carries it and the
     * patch `SET` writes it (slice 6); the plan read resolves each stored date
     * against the work package's start with `deadlineOffsetsOf` and hands the
     * offsets to `schedule()` as its seventh argument. So the ordering and the
     * fold described above are behaviour at this head rather than intent.
     *
     * **The lateness is a number, not yet a label.** What ships at this head is
     * a nullable `lateBy` per slice on the plan payload; the
     * `Late by N workdays` sentence a reader sees is slice 9.2 and nothing in
     * `apps/wbs/fe-01` consumes the number yet. Said plainly because the paragraph
     * this replaced blurred the two, and the same blur is the third of three
     * review Criticals this task has taken, all of them sentences.
     *
     * This paragraph has moved three times and each move deleted the sentence
     * it replaced rather than appending to it: it first said the scheduler had
     * no `deadlines` argument at all, true of the release that added the column
     * and false once slices 2–5 landed the seventh argument; it then said
     * nothing read or wrote the column, true until slice 6 made it writable;
     * it then said the read still passed a `NO_DEADLINES` placeholder, true
     * until this slice. `fast-golden-corpus.test.ts` still proves an empty map
     * schedules identically, which is what makes a plan with no deadline on it
     * unchanged by all four.
     *
     * **Below the floor's reason rather than beside the floor**, deliberately:
     * `startNoEarlierThanReason` says its words are about "this column and the
     * one above it", and a deadline slipped between the two would make that
     * sentence point here. The floor and its reason stay adjacent; a column's
     * position in this object is not its position in the table anyway, since
     * `ALTER TABLE ADD COLUMN` appends.
     *
     * **Stored as authored, and no later edit rewrites it.** The writes exist
     * as of slice 6 and this is the rule they keep. A work package start moved past
     * a stored deadline resolves `before-work-package-start` at **read** time and
     * the row is reported late by the whole span; the value is left alone and
     * the request that moved the work package is not rejected. Implemented as of
     * 3.4/4.2 and proved by `deadline-plan-read.test.ts`, which moves a
     * work package's start under a stored date and asserts both halves. It is
     * written down here,
     * on the column, because rewriting the value would delete what somebody
     * typed on an unrelated edit, and the place that argument has to survive
     * is the definition of the thing being rewritten.
     */
    deadline: text('deadline'),
    /**
     * The day work on this row actually began, or null where nobody has said.
     *
     * A record, not a constraint: `startNoEarlierThan` above asks the schedule
     * for something, this says what the world did. Read by no engine — the
     * scheduler still places the row by its forecast — and drawn by the Gantt
     * panel as the start of a done row's single bar (ADR 0024). Date-only for
     * `deadline`'s reason; per work item and not per step because the chart
     * clips a work item and a planner records when a task began, not when Dev
     * handed to QA. Typed by the planner, never filled by the tool.
     */
    factStart: text('fact_start'),
    /**
     * The day work on this row actually finished, or null where nobody has said.
     *
     * The one fact the tool fills: marking a row done through
     * `WorkItemService.setStatus` writes the day of the act here when the row
     * holds none, journalled with the statements so one undo takes both away. A
     * date somebody typed is never overwritten by the mark. Where a done row's
     * bar stops, whatever the estimate says — the drawing's rule and not the
     * engine's, which keeps placing successors after the forecast. The migration
     * argues the shape; ADR 0024 the decision.
     */
    factEnd: text('fact_end'),
    /**
     * What the planner has said about whether this leaf is ready to start, or
     * null where nobody has said. `READINESSES` in `@wbs/domain`; the column's
     * CHECK in `20260928200000_add_work_item_status_facts` refuses anything
     * else. Null on every parent: a parent's status is folded, never stated.
     */
    readiness: text('readiness', { enum: READINESSES }),
    /**
     * The planner's hold on this leaf, or null for none. `HOLDS` in
     * `@wbs/domain`, CHECKed like {@link readiness}. `on_hold` takes the leaf
     * out of the schedule input and `blocked` does not (ADR 0032); rollback
     * past the migration refuses while any row holds one.
     */
    hold: text('hold', { enum: HOLDS }),
    /**
     * How important this work is, or null for "nobody has said" — an integer of
     * 1 or more, smaller being more important.
     *
     * An **ordering**, never a constraint. It decides which of two work items
     * competing for the same person is placed first, and it decides nothing at
     * all in a plan where nothing competes: it cannot move a work item in front
     * of its own dependencies, its floor or its earlier steps. See `goesFirst`
     * in `libs/wbs/domain/domain/src/schedule.ts` for where it is asked.
     *
     * Nullable with no default, because null is a real state here and not a
     * missing 1: a plan where nobody has set a priority is scheduled exactly as
     * it was before this column existed, and a work item with no priority is placed
     * after every work item that has one rather than among them.
     *
     * What the number is **called** is the work package's own — see
     * {@link workPackagePriorityBand}. The ladder is read on every face and by no
     * scheduling code: picking `Critical` writes this column's `10` and nothing
     * else happens, and re-cutting the ladder changes what this number is called
     * without touching it.
     */
    priority: integer('priority'),
    /**
     * The one team this work is labelled with, or null — **and no longer what
     * anything reads.** {@link workItemTeam} holds the set, and `team-sets`
     * (2026-08-14) switched every read to it.
     *
     * Kept, and kept written, for one release. Blue and green share one SQLite
     * file mid-swap and the outgoing release selects this column on every tree
     * read, so it is dual-written by every write that changes a work item's
     * team: it holds the single member of the set, or null for the empty set.
     * The write path writes at most one team until R2-4, which is what makes
     * that possible; R2-6 drops the column once no running release reads it.
     *
     * It is also the **journal's** spelling of the set until then — an undo of a
     * label travels as this scalar, and a restored or duplicated subtree gets
     * its join rows derived from it. See `team-sets`' design.md D2.
     *
     * A label on the work, not a constraint on who may be assigned it, and what
     * a **capacity** is spent through: a set on a parent reaches every leaf
     * beneath it whose own set is empty — most-specific wins, `effectiveTeamsOf`
     * in `libs/wbs/domain/domain/src/effective-team.ts` — and each of those leaves' slices
     * draws a slot from that team's pool. The number of slots in that pool is
     * {@link workPackageTeamCapacity.size}, stated by **this work package** and no other.
     * Labelling is still not assigning: who does the work is a second and
     * independent fact.
     *
     * What the number does to a plan's dates, in prose: `docs/capacity.md`.
     */
    serviceTeamId: text('service_team_id'),
    /**
     * The one service this work is delivered for, or null — the third label
     * dimension, beside teams and tags.
     *
     * Dany, 2026-08-20: _"I need to have service and team as separate
     * entities"_, and _"Let service and teams be independent"_. So this is not
     * read through {@link workItemTeam}: a row states its team and its service
     * separately, and either may be blank. {@link service} is what it points at.
     *
     * **Superseded by {@link workItemService}, and still here on purpose.** This
     * column was the dimension's first store, chosen so the schema stated the
     * cardinality rather than a comment stating it — one service per item. Dany
     * widened that to a set on 2026-08-21 (_"can be several services"_), the same
     * argument then pointed straight at the join table it had rejected, and
     * `20260821080000_add_work_item_service` seeded one from this column. The
     * paragraph that made the widening cost a read instead of a redesign was the
     * one saying the **domain** reading was set-shaped all along:
     * `effectiveServicesOf` handed the shared walk a singleton, so nothing about
     * the inheritance had to move.
     *
     * It survives the widening because blue and green share one SQLite file
     * during a swap and the outgoing release still selects and writes it.
     * Dropping it is a later migration, once no running release names it — the
     * same additive rule {@link serviceTeam}'s wrong name follows (design.md D2,
     * amended, and D9).
     *
     * **`ON DELETE SET NULL`, never `CASCADE`: deleting a service must not
     * delete work items.** It is also what makes the directory's removal effect
     * `label_nulled` rather than `label_removed` — a column is nulled, a set
     * member is removed, and `directory-usage.ts` already tells those two
     * sentences apart. That is still the true sentence while this column is the
     * one a reader is told about; it becomes `label_removed` when the read moves
     * to {@link workItemService} (tasks 10.2 and 10.5), not before.
     *
     * **Blank means inherit**, exactly as it does for teams and tags: a row with
     * no service takes its nearest ancestor's, and a row with one overrides it.
     * There is no third "deliberately none" state.
     *
     * **Nothing a date reads.** `libs/wbs/domain/domain/src/schedule.ts` has an empty diff in the
     * change that adds this column: a service is a grouping and reporting fact,
     * with no pool and no size anywhere beside it.
     */
    serviceId: text('service_id').references(() => service.id, { onDelete: 'set null' }),
    /**
     * How many people may be on this work item at once — 1 or more, never
     * null.
     *
     * An item of `maxParallel: 3` and 6 days of effort runs for 2 days holding
     * 3 of its team's slots, as one indivisible block: it takes all three or it
     * waits. Clamped down by the team's own size, so an item cannot claim more
     * people than the team has, and overridden to 1 by a named assignee — one
     * human cannot work beside themselves. See `widthFor` in
     * `libs/wbs/application/core/src/module/work-item/work-item.resource.ts` for where the three
     * rules meet.
     *
     * `NOT NULL DEFAULT 1` rather than `priority`'s nullable shape, because
     * unlike a priority `1` and *unset* are the same fact: one at a time. Two
     * spellings of one fact is what R2 exists to prevent, and the default is
     * what keeps the column additive across a blue/green swap.
     */
    maxParallel: integer('max_parallel').notNull().default(1),
    /**
     * How many times this work item has been written to: a monotonic counter
     * that starts at 0 and is bumped by every write that changes what the work
     * item means.
     *
     * **The rule of thumb: if a reader could see different data because of the
     * write, the owning entity's revision moved.** That includes writes to the
     * work item's **satellites** — rows in other tables that have no identity
     * of their own and are only ever read through the work item they hang off:
     *
     * - an `estimate` bumps the work item it is for, and a handoff between two
     *   work items bumps both;
     * - an `assignment` bumps the work item it is on;
     * - a `dependency` bumps **both** endpoints, because either end reads the
     *   edge.
     *
     * What it deliberately does **not** cover is the work item's derived
     * number. `position` is storage detail and the number a reader sees is
     * computed from the whole tree, so one structural edit changes the number
     * of rows nobody wrote to. Bumping all of them would make this counter
     * global — every reader would conflict with every writer — so a revision
     * covers the entity's own stored fields and its satellites, and never its
     * place in somebody else's numbering. A client that cares about the
     * numbers refetches the tree, which is what it already does.
     *
     * Bumped with SQL arithmetic (`revision = revision + 1`) in the same
     * statement or transaction as the write it describes, never read into the
     * process and written back: two writers that both read 4 would both write
     * 5, and one of the two writes would then be invisible to the very check
     * this column exists to serve.
     *
     * Nothing enforces a precondition on it yet — this column records the
     * fact. Conditional undo and write preconditions are the consumers, and
     * they are separate changes.
     */
    revision: integer('revision').notNull().default(0),
    ...auditColumns(),
  },
  (t) => [
    index('work_item_siblings').on(t.workPackageId, t.parentId, t.position),
    /**
     * Serves an `ORDER BY`, not a `WHERE` — the only index here that does.
     *
     * `listByWorkPackage` filters on `work_package_id` and orders by `id`, and its order
     * is a stated contract (see that method's JSDoc and ADR 0016). Without this,
     * SQLite resolves the filter and then sorts every row of the work package in a
     * temp B-tree; with it, the filter and the order are one index read, because
     * `id` is the second column of the same key the `WHERE` opens.
     */
    uniqueIndex('work_item_id_work_package').on(t.id, t.workPackageId),
    index('work_item_work_package_id_id').on(t.workPackageId, t.id),
  ],
);

export type WorkItemRow = typeof workItem.$inferSelect;

/**
 * An allowance percentage stored as whole hundredths of a percent.
 *
 * The one conversion between the planner's `12.34` and SQLite's `1234`, so no
 * reader or writer spells it. Writing a percentage that is not a whole number
 * of hundredths throws: every value reaching a store was validated by
 * `allowancePercentOf` at its boundary, and rounding one here would store a
 * policy nobody typed.
 */
const allowanceHundredths = customType<{ data: AllowancePercent; driverData: number }>({
  dataType: () => 'integer',
  toDriver: (percent) => {
    const hundredths = allowanceHundredthsOf(percent);
    if (hundredths === null) throw new Error(`not a storable step allowance: ${String(percent)}`);
    return hundredths;
  },
  fromDriver: (hundredths) => hundredths / 100,
});

/**
 * A kind of work a work package estimates separately. Every work package starts with `Dev`
 * and `QA`, which is a seed rather than the set it may hold: they can be
 * renamed, removed, and joined by others through `StepRepository`.
 *
 * `estimate.step_id` deliberately has **no** `onDelete` cascade while
 * `assignment.step_id` does, and the difference is not an oversight. An
 * estimate is somebody's typing and a removal must count it before taking it;
 * the missing cascade is what makes a step delete that forgot to say so fail
 * loudly instead of quietly emptying the plan. `StepRepository.remove` deletes
 * them explicitly, inside the transaction that removes the step.
 */
export const step = sqliteTable(
  'step',
  {
    id: text('id').primaryKey(),
    workPackageId: text('work_package_id')
      .notNull()
      .references(() => workPackage.id),
    name: text('name').notNull(),
    /**
     * Where this step sits in the work package's step order, spaced in tens like
     * {@link workItem}'s.
     *
     * The order is a contract now that the schedule runs a work item's slices
     * in it, and it cannot be inferred: `WHERE work_package_id = ?` is answered from
     * `step_work_package_name`, so a work package's steps come back in **name** order
     * unless a query says otherwise. `Dev, QA` only looks like the order they
     * were seeded in.
     *
     * The default is what lets an outgoing release insert a step during a swap:
     * its `INSERT` does not name this column, and blue and green share one
     * file. Such a step lands first rather than last, which is a colour-swap
     * window's worth of wrong order and not a lost row.
     *
     * Proof: with `DEFAULT 0` removed from the migration, `lets the outgoing
     * release keep inserting steps against the migrated schema` fails on the
     * old release's three-column `INSERT` with `NOT NULL constraint failed:
     * step.position`; watched 2026-08-09.
     */
    position: integer('position').notNull().default(0),
    /**
     * The step's step code — `dev` in the step reference `010.s1-dev` — or NULL
     * while the step is uncoded.
     *
     * NULL is a modeled state, not a missing default: blue and green share one
     * file mid-swap, and the outgoing release's `INSERT` does not name this
     * column, so a step it adds lands uncoded until the post-swap backfill codes
     * it. Codes are derived in TypeScript rather than SQL so that creation,
     * import and the backfill share one derivation. Unique per work package among
     * coded steps through `step_work_package_code`, a partial index that leaves any
     * number of uncoded steps beside each other. Immutable once written:
     * renaming or reordering a step keeps it.
     */
    code: text('code'),
    /**
     * This step's estimate allowance, stored as hundredths of a percent
     * (0–100000, `+0%` to `+1000%`) and read as the percentage — see
     * {@link allowanceHundredths} and `chargedDays` in `@wbs/domain`.
     *
     * Integer, so the two decimal places a planner types are stored exactly.
     * `DEFAULT 0` is what makes the column additive: an outgoing release's
     * `INSERT` does not name it, and zero is the charge every step had before
     * the column existed. The range `CHECK` lives in the migration
     * (`20260927170000_add_step_allowance`), beside the column it guards.
     */
    allowancePercent: allowanceHundredths('allowance_bps').notNull().default(0),
    /**
     * How many times this step's allowance has been written — the precondition
     * an allowance undo is conditioned on, because the value alone can come
     * back to what it was. Not part of `Step`: nothing but the journal reads it.
     */
    allowanceRevision: integer('allowance_revision').notNull().default(0),
    /** Trio units on this step; legacy writers omit it and record their workday arithmetic (ADR 0042). */
    estimateUnit: text('estimate_unit').$type<EstimateUnit>().notNull().default('workdays'),
    ...auditColumns(),
  },
  (t) => [
    check('step_estimate_unit', sql`${t.estimateUnit} IN ('workdays', 'minutes')`),
    uniqueIndex('step_id_work_package').on(t.id, t.workPackageId),
    uniqueIndex('step_work_package_name').on(t.workPackageId, t.name),
    uniqueIndex('step_work_package_code')
      .on(t.workPackageId, t.code)
      .where(sql`${t.code} IS NOT NULL`),
  ],
);

export type StepRow = typeof step.$inferSelect;

/** Organization-wide definitions installed by catalogue117; live package values belong to workPackageStep. */
export const stepDefinition = sqliteTable(
  'step_definition',
  {
    id: text('id').primaryKey().notNull(),
    organizationId: text('organization_id')
      .notNull()
      .references((): AnySQLiteColumn => organization.id),
    code: text('code').notNull(),
    name: text('name').notNull(),
    estimateUnit: text('estimate_unit').$type<EstimateUnit>().notNull(),
    defaultAllowancePercent: allowanceHundredths('default_allowance_bps').notNull(),
    position: integer('position').notNull(),
    ...auditColumns(),
    definedAtScopeKind: text('defined_at_scope_kind', {
      enum: ['organization', 'space', 'project'],
    }).notNull(),
    definedAtScopeId: text('defined_at_scope_id').notNull(),
    origin: text('origin', { enum: ['migration', 'authored'] }).notNull(),
    legacyWorkPackageId: text('legacy_work_package_id').references(() => workPackage.id, {
      onDelete: 'set null',
    }),
    legacyCode: text('legacy_code'),
    legacyCodeCaptured: integer('legacy_code_captured').notNull().default(0),
  },
  (t) => [
    unique().on(t.organizationId, t.code),
    unique().on(t.organizationId, t.name),
    unique().on(t.id, t.organizationId),
  ],
);

/** Retirement is additive identity state; retained definitions and WPS are never deleted. Native119 triggers enforce unbound and immutable markers. */
export const stepRetirement = sqliteTable(
  'step_retirement',
  {
    stepId: text('step_id').primaryKey().notNull(),
    organizationId: text('organization_id')
      .notNull()
      .references(() => organization.id),
    retiredAt: integer('retired_at').notNull(),
    retiredBy: text('retired_by')
      .notNull()
      .references(() => users.id),
  },
  (t) => [
    foreignKey({
      columns: [t.stepId, t.organizationId],
      foreignColumns: [stepDefinition.id, stepDefinition.organizationId],
    }).onDelete('restrict'),
  ],
);

/** Additive scope/type applicability; the generated key makes the NULL every-type tuple unique. */
export const stepBinding = sqliteTable(
  'step_binding',
  {
    id: text('id').primaryKey().notNull(),
    organizationId: text('organization_id')
      .notNull()
      .references((): AnySQLiteColumn => organization.id),
    scopeKind: text('scope_kind', { enum: ['organization', 'space', 'project'] }).notNull(),
    scopeId: text('scope_id').notNull(),
    stepId: text('step_id')
      .notNull()
      .references(() => stepDefinition.id),
    workItemTypeId: text('work_item_type_id').references((): AnySQLiteColumn => workItemType.id),
    typeKey: text('type_key').generatedAlwaysAs(sql`ifnull(work_item_type_id,'')`, {
      mode: 'stored',
    }),
    position: integer('position').notNull(),
    origin: text('origin', { enum: ['migration', 'authored'] }).notNull(),
  },
  (t) => [unique().on(t.scopeKind, t.scopeId, t.stepId, t.typeKey)],
);

/** Explicit package-specific values survive unbinding and later definition-default edits; reads never substitute defaults. */
export const workPackageStep = sqliteTable(
  'work_package_step',
  {
    workPackageId: text('work_package_id')
      .notNull()
      .references(() => workPackage.id, { onDelete: 'cascade' }),
    stepId: text('step_id')
      .notNull()
      .references(() => stepDefinition.id),
    estimateUnit: text('estimate_unit').$type<EstimateUnit>().notNull(),
    allowancePercent: allowanceHundredths('allowance_bps').notNull(),
    allowanceRevision: integer('allowance_revision').notNull(),
  },
  (t) => [
    primaryKey({ columns: [t.workPackageId, t.stepId] }),
    unique().on(t.stepId, t.workPackageId),
  ],
);

/**
 * Three durations in days for one work item and one step.
 *
 * Its own table rather than columns on `work_item` because a work package chooses
 * how many steps it estimates: columns would cap that number and make adding
 * `Design` a migration.
 *
 * Rows exist only for leaves. A work item with children reports the sums of its
 * descendants, computed on read and never stored, so there is no second copy to
 * fall out of date.
 */
export const estimate = sqliteTable(
  'estimate',
  {
    workItemId: text('work_item_id')
      .notNull()
      .references(() => workItem.id),
    stepId: text('step_id')
      .notNull()
      .references(() => step.id),
    optimistic: real('optimistic').notNull(),
    realistic: real('realistic').notNull(),
    pessimistic: real('pessimistic').notNull(),
    ...auditColumns(),
  },
  (t) => [
    primaryKey({ columns: [t.workItemId, t.stepId] }),
    // `step_id` is not a prefix of the primary key, so a read by step alone
    // scans. `StepRepository.remove` counts this table by step on every removal.
    // Measured 2026-09-02: `SCAN estimate` before, `SEARCH` after.
    index('estimate_by_step').on(t.stepId),
  ],
);

export type EstimateRow = typeof estimate.$inferSelect;

/**
 * The days one step actually spent on one work item.
 *
 * Dany, 2026-08-13: _"I want to be able to track fact days near the estimate of
 * completion"_. `notes/wbs-brief-2026-08-14-r5-r6-history.md` §3.2.
 *
 * **Its own table rather than a fourth column on {@link estimate}.** Work nobody
 * estimated still takes days, and `estimate`'s three columns are `NOT NULL`, so a
 * column there would force a made-up trio to record a real actual. The two are
 * also written by different people at different times — an estimate before the
 * work, an actual after it — and one row holding both makes each write a
 * read-modify-write of the other's numbers.
 *
 * **The absence of a row is what "nobody has said" looks like, never a zero.**
 * The same rule {@link workPackageTeamCapacity} follows, and the same one the export
 * has carried since it was written: an empty cell means nobody typed it. A zero
 * here is a person saying the work took no days, which is a different sentence
 * and a rarer one. Clearing an actual deletes the row rather than writing 0.
 *
 * **Per (work item, step), matching the estimate's grain exactly.** Every read
 * path in the tool already groups by that pair — the estimate's own key, the
 * schedule's slice key, the export's per-step column group, the roll-up — and a
 * per-item actual would be a second spelling of a total that then has to agree
 * with per-step estimates and would not. "Who overran, Dev or QA?" is the
 * question actuals exist to answer.
 *
 * **Rows exist only for leaves**, exactly as estimates do: a parent's actual is
 * the sum of its descendants', computed on read and never stored.
 *
 * **Nothing here reaches the schedule.** The engine's input is built from
 * estimates in `slicesOf`, and this table is not read there or anywhere below it
 * — R6 is reporting only. The reason is not economy: the model has no completion
 * state anywhere, so it cannot tell "took 8 days, finished" from "8 days so far,
 * still running", and substituting the first reading for the second moves every
 * successor's dates on a claim nobody made. See
 * `openspec/changes/actual-days/design.md` D3.
 *
 * `step_id` gets **no** `onDelete` cascade, matching {@link estimate.stepId} and
 * for the identical reason spelled out on {@link step}: an actual is somebody's
 * typing and a step removal must count it before taking it.
 * `StepRepository.remove` deletes them explicitly, inside the transaction that
 * removes the step.
 *
 * `work_item_id` **does** cascade, and that is about the blue/green swap window
 * rather than tidiness: two be-01 processes share one SQLite file while green
 * migrates, and the outgoing release's plain `DELETE FROM work_item` would hit a
 * constraint it cannot see. The same argument `dependency` makes.
 *
 * `recorded_at` is when the number was typed. It costs one column and it is what
 * a history row about an actual is dated against.
 */
export const actual = sqliteTable(
  'actual',
  {
    workItemId: text('work_item_id')
      .notNull()
      .references(() => workItem.id, { onDelete: 'cascade' }),
    stepId: text('step_id')
      .notNull()
      .references(() => step.id),
    days: real('days').notNull(),
    recordedAt: integer('recorded_at').notNull(),
    ...auditColumns(),
  },
  (t) => [
    primaryKey({ columns: [t.workItemId, t.stepId] }),
    // Declared here and created by `20260831120000_rename_role_to_step`, which is
    // the awkward half of that rename: the index was rebuilt under its new name
    // in SQL and never written back into this file, so the next
    // `drizzle-kit generate` would have dropped an index three reads depend on.
    // Measured 2026-09-02: it was in the database and not in this schema.
    index('actual_by_step').on(t.stepId),
  ],
);

export type ActualRow = typeof actual.$inferSelect;

/**
 * Where one step's work on one work item has got to.
 *
 * Dany, 2026-08-18: _"maybe we should augment actual days by completion
 * status?"_ — and the reason he is right is written in {@link actual} and in
 * `openspec/changes/actual-days/design.md` D3: with no completion state
 * anywhere, an actual cannot tell "took 8 days, finished" from "8 days so far",
 * and those are opposite claims about every successor. This table is the
 * sentence that disambiguates the number beside it.
 *
 * **Three states, two of them stored.** `in_progress` and `done` are rows;
 * **"not started" is the absence of one**, never a stored value — the rule
 * {@link workPackageTeamCapacity} and {@link actual} both follow. A stored
 * `unknown` would be a second spelling of "nobody has said" and every reader
 * would then have to handle both. There is no `blocked` and no `cancelled`:
 * each is a question the engine must answer the day it reads this, and it does
 * not read this yet.
 *
 * **Per (work item, step), the same grain as {@link estimate} and
 * {@link actual}.** Actuals are per step, so a per-item state would be a second
 * source of truth about the same subject and the disagreement it produces is
 * exactly "the item says done and a step has no actual". **A work item's own
 * state is derived from its steps on every read and never stored** — `agree` and
 * `statusOf` in `@wbs/domain`, where `done` is unanimous across the steps that
 * have work on the row, and any disagreement reads as `in_progress`.
 *
 * **Rows exist only for leaves**, exactly as estimates and actuals do: a
 * parent's state is folded from its descendants', computed on read.
 *
 * **What `done` makes true**, stated here because the change that consumes it
 * must not have to re-litigate it: an actual on a step marked `done` is
 * **final** — the whole of what that step spent, not a running count. The next
 * change is the one where the engine reads this (finished steps freeze,
 * in-progress steps get `remaining = max(0, estimate − actual)`), and that
 * reading is only available because this rule was fixed before any row was
 * written under it.
 *
 * **Nothing here reaches the schedule.** The engine's input is built from
 * estimates in `slicesOf` and this table is read nowhere below it — R6 is still
 * reporting only, and this change moves no date in either direction.
 *
 * `step_id` gets **no** `onDelete` cascade, matching {@link actual.stepId} and
 * {@link estimate.stepId}: a state is somebody's statement and a step removal
 * must count it before taking it. `work_item_id` **does** cascade, for the
 * blue/green swap window {@link actual.workItemId} explains.
 *
 * `stated_at` is when somebody said it — a fact about the tool, not about the
 * world. It is deliberately the only date this table has: an actual start or
 * finish **date** is a separate change, because a stored date that disagrees
 * with the scheduled one needs a decision about which of the two a chart draws.
 *
 * The `CHECK` is the closed set the whole design rests on, enforced rather than
 * trusted: Drizzle's enum is compile-time only, and a fourth value written by a
 * hand-edit or a future mistake would be dispatched on by every reader and
 * folded by none of them.
 */
export const stepProgress = sqliteTable(
  'step_progress',
  {
    workItemId: text('work_item_id')
      .notNull()
      .references(() => workItem.id, { onDelete: 'cascade' }),
    stepId: text('step_id')
      .notNull()
      .references(() => step.id),
    state: text('state', { enum: ['in_progress', 'done'] }).notNull(),
    statedAt: integer('stated_at').notNull(),
    ...auditColumns(),
  },
  (t) => [
    primaryKey({ columns: [t.workItemId, t.stepId] }),
    // Declared here and created by `20260831120000_rename_role_to_step`, which is
    // the awkward half of that rename: the index was rebuilt under its new name
    // in SQL and never written back into this file, so the next
    // `drizzle-kit generate` would have dropped an index three reads depend on.
    // Measured 2026-09-02: it was in the database and not in this schema.
    index('step_progress_by_step').on(t.stepId),
    // `role_progress_state`, not `step_progress_state`: this is the name SQLite
    // has stored for the constraint since 20260818010000, and
    // 20260831120000_rename_role_to_step could not change it. SQLite renames
    // tables, columns and indexes; a constraint name lives inside the table's
    // own `CREATE` text, so moving it means rebuilding the table — seven of
    // them, for strings no query names. Spelling it `step_` here would declare
    // a constraint the database does not have.
    check('role_progress_state', sql`${t.state} IN ('in_progress', 'done')`),
  ],
);

/**
 * The closed set of units a {@link stepMeasure} can be in.
 *
 * Exported because every read and write path takes one of these as a parameter
 * rather than defaulting it — the cost of a discriminated table, paid on
 * purpose. `openspec/changes/token-tracking/design.md` D1.
 */
export { MEASURE_METRICS, type MeasureMetric } from '@wbs/domain';

/**
 * What one step's work on one work item cost, in a unit that is not days.
 *
 * Dany, 2026-08-20: _"estimate token use and then record fact token use for each
 * task (even each step/step) … then how many hours was spent on a task"_. Three
 * figures — the tokens a step's work is expected to take, the tokens it took,
 * and the hours it took — at the grain {@link estimate} and {@link actual}
 * already use.
 *
 * **One table with a `metric` discriminator, not three tables**, and this is the
 * decision in the change worth arguing rather than assuming:
 * `openspec/changes/token-tracking/design.md` D1. Three tables would each need
 * the five-method repository, the `PUT`/`DELETE` pair, the `rolled_up` and
 * `unknown_step` refusals, two journalled commands, the roll-up fold, the
 * hand-down/hand-up/restore/no-copy structure rules and the step-removal count —
 * seven mechanisms times three, every copy able to drift from its siblings in
 * silence.
 *
 * **The obvious objection is that {@link estimate} and {@link actual} are two
 * tables, and it does not carry over.** That split exists because folding an
 * actual into `estimate` would have made it a **fourth column on the same row**,
 * and `estimate`'s three columns are `NOT NULL`, so recording a real actual
 * would have forced a made-up trio beside it. Here the figures are separate
 * **rows**: recording hours writes one row and touches nothing else. The rule
 * that argument was protecting is preserved exactly — the primary key carries
 * `metric`, so **absence is per metric**, and a pair holding an hours figure is
 * still absent from every token figure.
 *
 * **Absence of a row is what "nobody has said" looks like, never a zero** — the
 * rule {@link actual} and {@link workPackageTeamCapacity} follow. Clearing deletes
 * the row. A stored `0` survives, because "this cost nothing" is a statement
 * somebody made and a rarer one.
 *
 * **One number per figure, not a trio.** {@link estimate} is three durations
 * because a weighted final falls out of them and the scheduler consumes it.
 * Nothing consumes these, so a range here would be three numbers no code folds
 * and no surface reduces. Design D2.
 *
 * **Hours are recorded, never derived.** No tokens-to-hours or days-to-hours
 * conversion exists in this repo, because neither is a fact about the world: an
 * agent's tokens buy no hours of anybody's attention, and a day here is a
 * capacity unit rather than eight hours of one person. Design D5.
 *
 * **Rows exist only for leaves**, exactly as estimates and actuals do: a
 * parent's figure is the sum of its descendants', computed on read and never
 * stored.
 *
 * **Nothing here reaches the schedule.** The engine's input is built from
 * estimates in `slicesOf` and no read path below it touches this table. A token
 * fact is not evidence about a date — a row that burned four million tokens may
 * be finished or may still be running, and the model's only completion state
 * ({@link stepProgress}) is silent about tokens. Design D3, and the change that
 * adds this table has an empty diff on `libs/wbs/domain/domain/src/schedule.ts` and `libs/wbs/domain/domain`.
 *
 * `metric` is a Drizzle enum **and** a `CHECK`, the pair {@link stepProgress}
 * uses and for the identical reason: the enum is erased at runtime, and a fourth
 * value written by a hand-edit or a stale release would be dispatched on by
 * every reader and folded by none of them.
 *
 * `step_id` gets **no** `onDelete` cascade and `work_item_id` does, matching
 * {@link actual} exactly: a measure is somebody's typing, so a step removal must
 * count it before taking it, and `StepRepository.remove` deletes these rows
 * explicitly inside its transaction. The cascade on `work_item_id` is the
 * blue/green swap window — two be-01 processes share one SQLite file while green
 * migrates, and the outgoing release's plain `DELETE FROM work_item` would hit a
 * constraint it cannot see.
 *
 * `recorded_at` is when the number was typed, and a correction carries the
 * moment the correction was typed rather than the moment the figure it replaced
 * was.
 */
export const stepMeasure = sqliteTable(
  'step_measure',
  {
    workItemId: text('work_item_id')
      .notNull()
      .references(() => workItem.id, { onDelete: 'cascade' }),
    stepId: text('step_id')
      .notNull()
      .references(() => step.id),
    // Nullable since `20261023150000_key_step_measure`: a fact on a defined
    // measure has no legacy name and is keyed by `measureId` alone.
    metric: text('metric', { enum: MEASURE_METRICS }),
    /**
     * The definition a fact is in (`wbs-measure-budgets` D4): set by the store
     * for a defined measure, and by the `step_measure_keys_legacy_fact` trigger
     * for a `token_actual` or `hours_actual` row of a work package an organization
     * owns. NULL on a `token_estimate` row and on an unowned work package's facts.
     */
    measureId: text('measure_id').references(() => measure.id),
    value: real('value').notNull(),
    recordedAt: integer('recorded_at').notNull(),
    /**
     * What a money fact was priced with (`wbs-measure-budgets` D43), both or
     * neither: a column CHECK on `rate_card_digest` from
     * `20261023170000_add_work_item_budget`. NULL on every other measure.
     */
    currency: text('currency'),
    rateCardDigest: text('rate_card_digest'),
    ...auditColumns(),
  },
  (t) => [
    // The old primary key's three columns, still unique: the outgoing
    // release's upsert names exactly this conflict target.
    uniqueIndex('step_measure_metric_key').on(t.workItemId, t.stepId, t.metric),
    uniqueIndex('step_measure_measure_key').on(t.workItemId, t.stepId, t.measureId),
    index('step_measure_by_measure').on(t.measureId),
    // Declared here and created by `20260831120000_rename_role_to_step`, which is
    // the awkward half of that rename: the index was rebuilt under its new name
    // in SQL and never written back into this file, so the next
    // `drizzle-kit generate` would have dropped an index three reads depend on.
    // Measured 2026-09-02: it was in the database and not in this schema.
    index('step_measure_by_step').on(t.stepId),
    check(
      // `role_measure_metric` for {@link stepProgress}'s reason: the constraint
      // name is what SQLite stored in 20260821140000 and a rename cannot reach
      // it without rebuilding the table.
      'role_measure_metric',
      sql`${t.metric} IN ('token_estimate', 'token_actual', 'hours_actual')`,
    ),
    check('step_measure_addressed', sql`${t.metric} IS NOT NULL OR ${t.measureId} IS NOT NULL`),
  ],
);

export type StepMeasureRow = typeof stepMeasure.$inferSelect;

/**
 * One step node's three-point estimate in one measure other than time
 * (`wbs-measure-budgets` D3), created by `20261023160000_add_measure_estimate`.
 *
 * `measureKey` is the identity and `measureId` the reference, NULL while no
 * organization owns the work package (design D19). A `tokens` row with
 * `singlePoint` stands for the legacy `token_estimate` row of
 * {@link stepMeasure}, which the `step_measure_mirrors_token_estimate_*`
 * triggers keep it in step with (design D28). `work_item_id` cascades and
 * `step_id` does not, as on {@link stepMeasure}.
 */
export const measureEstimate = sqliteTable(
  'measure_estimate',
  {
    workItemId: text('work_item_id')
      .notNull()
      .references(() => workItem.id, { onDelete: 'cascade' }),
    stepId: text('step_id')
      .notNull()
      .references(() => step.id),
    measureKey: text('measure_key').notNull(),
    measureId: text('measure_id').references(() => measure.id),
    optimistic: real('optimistic').notNull(),
    realistic: real('realistic').notNull(),
    pessimistic: real('pessimistic').notNull(),
    singlePoint: integer('single_point', { mode: 'boolean' }).notNull().default(false),
    /** What a money trio was priced with, as on {@link stepMeasure} (design D43). */
    currency: text('currency'),
    rateCardDigest: text('rate_card_digest'),
    ...auditColumns(),
  },
  (t) => [
    primaryKey({ columns: [t.workItemId, t.stepId, t.measureKey] }),
    index('measure_estimate_by_step').on(t.stepId),
    index('measure_estimate_by_measure').on(t.measureId),
    check(
      'measure_estimate_ordered',
      sql`0 <= ${t.optimistic} AND ${t.optimistic} <= ${t.realistic} AND ${t.realistic} <= ${t.pessimistic}`,
    ),
    check(
      'measure_estimate_single_point',
      sql`${t.singlePoint} IN (0, 1) AND (${t.singlePoint} = 0 OR (${t.measureKey} = 'tokens' AND ${t.optimistic} = ${t.realistic} AND ${t.realistic} = ${t.pessimistic}))`,
    ),
  ],
);

/**
 * One work item's stated budget in one measure (`wbs-measure-budgets` D5,
 * design D36), created by `20261023170000_add_work_item_budget`.
 *
 * `measureKey` is the identity and `measureId` the reference, NULL while no
 * organization owns the work package (design D30). Derived budgets are computed on
 * read and never stored here. `work_item_id` cascades: a deleted work item's
 * budgets go with it and an undo writes them back.
 */
export const workItemBudget = sqliteTable(
  'work_item_budget',
  {
    workItemId: text('work_item_id')
      .notNull()
      .references(() => workItem.id, { onDelete: 'cascade' }),
    measureKey: text('measure_key').notNull(),
    measureId: text('measure_id').references(() => measure.id),
    cap: real('cap').notNull(),
    policy: text('policy', { enum: BUDGET_POLICIES }).notNull(),
    holdPerAttempt: real('hold_per_attempt'),
    ...auditColumns(),
  },
  (t) => [
    primaryKey({ columns: [t.workItemId, t.measureKey] }),
    index('work_item_budget_by_measure').on(t.measureId),
    check('work_item_budget_policy', sql`${t.policy} IN ('strict', 'advisory')`),
    check(
      'work_item_budget_figures',
      sql`${t.cap} >= 0 AND (${t.holdPerAttempt} IS NULL OR ${t.holdPerAttempt} >= 0)`,
    ),
  ],
);

/**
 * One **attempt** (`CONTEXT.md`): one run at a step node's work, numbered from
 * 1 per node — ADR 0045, `openspec/changes/step-node-attempts/design.md` D1,
 * created by `20261012120000_add_step_node_attempts`.
 *
 * **Never pruned, and never a statement.** Nothing reads it to schedule, and
 * no write here touches {@link stepProgress}; the readings packet shows the two
 * side by side.
 *
 * The four checks and the partial index make the attempt's invariants the
 * database's: running is one state (`ended_at` and `outcome` both null), an
 * end before its start is unstorable, and a node holds at most one running
 * attempt, so `StepNodeAttemptRepository.start`'s `attempt_running` is the
 * face of `step_node_attempt_running` refusing.
 *
 * `work_item_id` cascades and `step_id` does not, as on {@link stepProgress}
 * and for its reasons. `executor_person_id` is set null with its person: the
 * attempt is history and outlives whoever ran it.
 */
export const stepNodeAttempt = sqliteTable(
  'step_node_attempt',
  {
    workItemId: text('work_item_id')
      .notNull()
      .references(() => workItem.id, { onDelete: 'cascade' }),
    stepId: text('step_id')
      .notNull()
      .references(() => step.id),
    attemptNumber: integer('attempt_number').notNull(),
    /** Epoch milliseconds, UTC. */
    startedAt: integer('started_at').notNull(),
    /** Epoch milliseconds, UTC; null while the attempt runs. */
    endedAt: integer('ended_at'),
    outcome: text('outcome', { enum: ATTEMPT_OUTCOMES }),
    executorPersonId: text('executor_person_id').references(() => person.id, {
      onDelete: 'set null',
    }),
    /** A URL or a label naming the evidence. */
    reference: text('reference'),
    note: text('note'),
    ...auditColumns(),
  },
  (t) => [
    primaryKey({ columns: [t.workItemId, t.stepId, t.attemptNumber] }),
    index('step_node_attempt_by_step').on(t.stepId),
    uniqueIndex('step_node_attempt_running')
      .on(t.workItemId, t.stepId)
      .where(sql`${t.endedAt} IS NULL`),
    check('step_node_attempt_number', sql`${t.attemptNumber} >= 1`),
    check('step_node_attempt_outcome', sql`${t.outcome} IN ('succeeded', 'failed', 'cancelled')`),
    check('step_node_attempt_running_state', sql`(${t.endedAt} IS NULL) = (${t.outcome} IS NULL)`),
    check('step_node_attempt_order', sql`${t.endedAt} IS NULL OR ${t.endedAt} >= ${t.startedAt}`),
  ],
);

export type StepNodeAttemptRow = typeof stepNodeAttempt.$inferSelect;

/**
 * The highest attempt number a step node has issued (A42, ADR 0045): the floor
 * `StepNodeAttemptRepository.start` numbers above, with the rows' own maximum,
 * so a number freed by a removal is never claimed again. A table of its own
 * because a node's attempt rows can all be removed, and a mark on them would go
 * with the last one. Raised by every start and restore, never lowered.
 *
 * Both references cascade, unlike {@link stepNodeAttempt}'s `step_id`: the mark
 * is no history a removal must count or refuse over, only a number, and
 * neither colour's plain delete of a work item or a step may meet a constraint
 * it cannot see. Created by `20261012120000_add_step_node_attempts`.
 */
export const stepNodeAttemptIssued = sqliteTable(
  'step_node_attempt_issued',
  {
    workItemId: text('work_item_id')
      .notNull()
      .references(() => workItem.id, { onDelete: 'cascade' }),
    stepId: text('step_id')
      .notNull()
      .references(() => step.id, { onDelete: 'cascade' }),
    issued: integer('issued').notNull(),
  },
  (t) => [
    primaryKey({ columns: [t.workItemId, t.stepId] }),
    index('step_node_attempt_issued_by_step').on(t.stepId),
    check('step_node_attempt_issued_number', sql`${t.issued} >= 1`),
  ],
);

export type StepProgressRow = typeof stepProgress.$inferSelect;

/**
 * A service or team that work can be labelled with — global, not per work package.
 *
 * Dany's ask, 2026-08-06: it behaves like a Jira label. Anyone may add one by
 * typing a name the list does not have, and every work package draws from the same
 * list, because the same teams do work across work packages and one list per
 * work package would be the same names typed again and again with typos between
 * them.
 *
 * The name is unique at the database rather than only in the service: two
 * people creating `Platform` at the same moment both pass a check-then-insert,
 * and only a constraint stops the second.
 */
export const serviceTeam = sqliteTable(
  'service_team',
  {
    id: text('id').primaryKey(),
    name: text('name').notNull(),
    /**
     * **Retired by `capacity-per-work-package` (2026-08-13) and read by nothing.**
     * Kept in the table and not dropped, and the two halves are separate facts.
     *
     * Read by nothing: capacity is a fact about one work package now, held in
     * {@link workPackageTeamCapacity}, and there is deliberately **no fallback** to
     * this number — Dany's call, quoted in that change's `design.md` D1. Every
     * work package that existed at the migration was seeded with whatever stood here,
     * so no plan moved; what stands here now is the last global number anybody
     * typed and it decides nothing.
     *
     * Not dropped: blue and green share one SQLite file mid-swap and the
     * outgoing release still selects this column. The drop is a later change,
     * once no running release reads it — `capacity-per-work-package`'s D4.
     *
     * The rule it used to carry, for the reader who finds a number in here and
     * wonders what it meant: null was _unstated_ and constrained nothing, and a
     * sized team of N bounded how many of its work items' slices ran at once
     * across the whole of one work package's plan. That rule now lives on
     * {@link workPackageTeamCapacity.size}, per work package.
     */
    size: integer('size'),
    ...auditColumns(),
  },
  (t) => [uniqueIndex('service_team_name').on(t.name)],
);

export type ServiceTeamRow = typeof serviceTeam.$inferSelect;

/**
 * Which teams one work item's work belongs to — **several**, since `team-sets`.
 *
 * Dany, 2026-08-13: _"can be several teams and several services per work item"_.
 * A column holds one team and this holds the set, so this table — not
 * {@link workItem.serviceTeamId} — is what every read of a work item's teams
 * goes through. The column is still written beside it and is still the only
 * thing the outgoing release can see; see its JSDoc for the window that keeps
 * them both.
 *
 * The pair is the primary key because the pair is the fact: "this work item's
 * work is Platform's" is either stated or not, and a second row saying it again
 * would be a second answer to one question. `work_package_team_capacity`'s shape, one
 * table along.
 *
 * Both columns cascade, and the cascade is the **only** mechanism that removes
 * these rows — nothing in be-01 deletes them on the way to deleting a team or a
 * work item. That is deliberate and it is the same argument
 * {@link workPackageTeamCapacity} makes: blue and green share one SQLite file during
 * a swap, the outgoing release knows nothing about this table, and its plain
 * `DELETE FROM service_team` must not hit a constraint it cannot see.
 *
 * Indexed by team, because the directory asks "what would removing this team
 * touch" of every work package at once and the primary key answers only the other
 * direction.
 */
export const workItemTeam = sqliteTable(
  'work_item_team',
  {
    workItemId: text('work_item_id')
      .notNull()
      .references(() => workItem.id, { onDelete: 'cascade' }),
    teamId: text('team_id')
      .notNull()
      .references(() => serviceTeam.id, { onDelete: 'cascade' }),
    ...auditColumns(),
  },
  (t) => [
    primaryKey({ columns: [t.workItemId, t.teamId] }),
    index('work_item_team_by_team').on(t.teamId),
  ],
);

export type WorkItemTeamRow = typeof workItemTeam.$inferSelect;

/**
 * What kind of thing a work item is — `regulatory`, `tech-debt`, `q3-must-have`.
 *
 * Dany, 2026-08-19: _"Ok let's add tags - might be useful."_ R2-5 designed this
 * dimension already, under the name `service`, and `notes/decisions.md:85`
 * dropped it pointing at R10; this is that design built, `service` renamed to
 * `tag` and nothing else about it changed.
 *
 * **What this table is not, and the absences are the design.** Not a pool: there
 * is no `size` here and no per-work-package table beside it, so nothing anywhere can
 * ask how many of a tag may be at work at once. Not a size. **Not anything a
 * date reads** — {@link serviceTeam} answers _who does the work_ and the
 * scheduler spends its capacity; a tag answers _what kind of thing this is_ and
 * `libs/wbs/domain/domain/src/schedule.ts` has an empty diff in the change that adds it, watched by
 * a test that wires the scheduler to a tag and shows every downstream date
 * moving. The directory page renders these with no capacity column and no
 * membership chips for the same reason: a reader who sees no capacity column
 * learns the model rule without being told it.
 *
 * **Global — no work package column**, mirroring {@link serviceTeam} exactly. A label
 * that meant one thing on one plan and another on the next would make the
 * directory a per-work-package screen and the filter a per-work-package vocabulary, and
 * neither is what a tag is for.
 *
 * `name` is `NOT NULL` with a unique index on it, and the index is what lets a
 * rename answer `taken` with the surviving name rather than writing a second row
 * that reads identically. Two tags spelled the same are two answers to one
 * question — {@link serviceTeam}'s `service_team_name`, one table up.
 */
export const tag = sqliteTable(
  'tag',
  {
    id: text('id').primaryKey(),
    name: text('name').notNull(),
    ...auditColumns(),
  },
  (t) => [uniqueIndex('tag_name').on(t.name)],
);

export type TagRow = typeof tag.$inferSelect;

/**
 * Which tags one work item carries — **several**, and independently of its teams.
 *
 * The pair is the primary key because the pair is the fact: "this work item is
 * regulatory" is either stated or not, and a second row saying it again would be
 * a second answer to one question. {@link workItemTeam}'s shape, one table up,
 * and the deliberate sameness is the point — an item answers _who_ and _what
 * kind_ at once, through two tables of identical shape that nothing joins to
 * each other.
 *
 * **Both sides cascade, and this is where the tag differs from
 * {@link stepProgress}.** There, `step_id` deliberately does not cascade, because
 * a state is somebody's statement about their own work and a step removal must
 * count it before taking it. A tag is a label: deleting the label should take the
 * labelling with it, and there is nothing to count that the label itself was not.
 * The cascade on `work_item_id` carries {@link workItemTeam}'s argument
 * unchanged — blue and green share one SQLite file during a swap, the outgoing
 * release knows nothing about this table, and its plain `DELETE FROM work_item`
 * must not hit a constraint it cannot see.
 *
 * The cascade on `tag_id` is also the whole of what `DELETE /api/tags/:id`
 * does to plans: the route counts what it would unlabel, refuses with 409 unless
 * `?cascade=1`, and then deletes the tag and lets the database remove the
 * labelling. Nothing in be-01 deletes rows from this table on its own.
 *
 * **Inheritance is not stored here.** A row's tags in force are its rows in this
 * table **plus** every ancestor's, unioned — accumulate, not override, since
 * `tags-accumulate` and `docs/adr/0008-tags-accumulate-down-the-tree.md`, which
 * supersedes the override half of R2's Q4 for this dimension alone.
 * `effectiveTagsOf` computes it on every read and nothing denormalised is ever
 * written; `effectiveTeamsOf` still overrides, in a walk of its own. There is no
 * third "deliberately none" state, exactly as there is none for teams — and
 * under accumulation there is nothing for one to mean: a row cannot un-say what
 * an ancestor said, it can only be edited where it was said.
 *
 * Indexed by tag, because the directory asks "what would removing this tag
 * touch" of every work package at once and the primary key answers only the other
 * direction — {@link workItemTeam}'s `work_item_team_by_team`.
 */
export const workItemTag = sqliteTable(
  'work_item_tag',
  {
    workItemId: text('work_item_id')
      .notNull()
      .references(() => workItem.id, { onDelete: 'cascade' }),
    tagId: text('tag_id')
      .notNull()
      .references(() => tag.id, { onDelete: 'cascade' }),
    ...auditColumns(),
  },
  (t) => [
    primaryKey({ columns: [t.workItemId, t.tagId] }),
    index('work_item_tag_by_tag').on(t.tagId),
  ],
);

export type WorkItemTagRow = typeof workItemTag.$inferSelect;

/**
 * What kind of work a row **is** — `Story`, `Bug`, `Spike`, `Epic`.
 *
 * The fourth reference dimension, after the team (_who_ does it), the service
 * (what it is delivered _for_) and the tag (what kind of thing it is _about_).
 * A plan tracked against Jira carries an issue type per row and the table had
 * nowhere to put it, so readers encoded it in the name (`[BUG] …`) or in a
 * {@link tag} — which made one vocabulary carry two unrelated things and made
 * the filter's tag facet a mix of vocabulary and taxonomy.
 *
 * **A tag says what a row is _about_; a type says what a row _is_.**
 * `regulatory` and `Bug` are not the same kind of statement, and one row answers
 * both. That separation is why this is a table and not three more tags.
 *
 * **Not anything the scheduler may read.** No size, no pool, no per-work-package
 * capacity table beside this one, so nothing can ask how many Bugs may run at
 * once — asserted by `service-untouched.test.ts`, not claimed here. A type is a
 * label; it decides nothing.
 *
 * **Global — no work package column**, mirroring {@link tag} and {@link serviceTeam}.
 *
 * `name` is `NOT NULL` and carries a unique index, which is what lets a rename
 * answer `taken` with the surviving name instead of writing a second row that
 * reads identically — {@link tag}'s `tag_name`, one dimension over.
 */
export const workItemType = sqliteTable(
  'work_item_type',
  {
    id: text('id').primaryKey(),
    name: text('name').notNull(),
    ...auditColumns(),
  },
  (t) => [uniqueIndex('work_item_type_name').on(t.name)],
);

export type WorkItemTypeRow = typeof workItemType.$inferSelect;

/**
 * A system a work item's work also lives in — `jira-issue`, `github-pr`.
 *
 * A growing vocabulary, {@link tag}'s shape, and **seeded** where the tag is
 * deliberately empty: these names are exactly what `systemOfUrl` in
 * `libs/wbs/domain/domain` has patterns for, so an unseeded table means a pasted GitHub URL
 * types itself and then fails to store on a foreign key. The seed and the
 * pattern list are one fact, asserted by `external-system.test.ts` reading the
 * migration's own text.
 */
export const externalSystem = sqliteTable(
  'external_system',
  {
    id: text('id').primaryKey(),
    name: text('name').notNull(),
    ...auditColumns(),
  },
  (t) => [uniqueIndex('external_system_name').on(t.name)],
);

export type ExternalSystemRow = typeof externalSystem.$inferSelect;

/**
 * Which types one work item carries — **several**, on Dany's call (2026-08-29),
 * the way it carries several tags rather than the single value a Jira issue type
 * would suggest. That decision is why this is a join table with a composite key
 * and not a `type_id` column on {@link workItem}.
 *
 * The pair is the primary key because the pair is the fact: "this row is a Bug"
 * is either stated or not, and a second row saying it again would be a second
 * answer to one question. {@link workItemTag}'s shape, deliberately identical
 * and deliberately unjoined to it.
 *
 * **Inheritance is not computed for this dimension, and it is the one rule this
 * table does not share with {@link workItemTag}.** A row's types are its own; an
 * unset type is unset and reads as nothing, never as an ancestor's. There is
 * therefore no `effectiveTypesOf` beside `effectiveTagsOf`, and its absence is
 * load-bearing rather than an omission — see
 * `docs/adr/0009-a-work-item-type-does-not-inherit-at-all.md`, which also records why the
 * tag dimension is being decided in the opposite direction at the same time.
 *
 * Both sides cascade, for {@link workItemTag}'s reasons unchanged: a type is a
 * label, deleting the label takes the labelling with it, and the outgoing
 * release's plain `DELETE FROM work_item` must not hit a constraint it cannot
 * see while blue and green share one SQLite file.
 *
 * Indexed by type, because the directory asks "what would removing this type
 * touch" of every work package at once and the primary key answers only the other
 * direction — {@link workItemTag}'s `work_item_tag_by_tag`.
 */
export const workItemWorkItemType = sqliteTable(
  'work_item_work_item_type',
  {
    workItemId: text('work_item_id')
      .notNull()
      .references(() => workItem.id, { onDelete: 'cascade' }),
    typeId: text('type_id')
      .notNull()
      .references(() => workItemType.id, { onDelete: 'cascade' }),
    ...auditColumns(),
  },
  (t) => [primaryKey({ columns: [t.workItemId, t.typeId] }), index('wiwit_by_type').on(t.typeId)],
);

export type WorkItemWorkItemTypeRow = typeof workItemWorkItemType.$inferSelect;

/**
 * Where one work item's work also exists: a link, what a reader calls it, and
 * deliberately nothing else.
 *
 * **No status and no fetched state.** Nothing in this release reads an external
 * system, and there is no column here that could hold a cached answer from one —
 * a stale `state` would make the plan claim something about a Jira issue it has
 * not looked at since.
 *
 * **`name` is not that, and the distinction is the whole reason it is allowed to
 * exist.** It is the *reader's* words about a link — typed, stored as typed, and
 * stale only in the way every other name in this database is stale, which is to
 * say when the person who wrote it has changed their mind. Dany asked for it on
 * 2026-09-09 (*"every link must have a name — for jira tickets it can be ticket
 * key + summary"*); the summary is theirs to type, because a column filled from
 * Jira would go quietly wrong on its own and this one cannot.
 *
 * `''` is a **stated absence** and the only spelling of one — `NOT NULL DEFAULT
 * ''` rather than nullable, so no reader has to collapse two ways of saying
 * nobody has named this link. Every surface draws `refLabelOf(url)` in its
 * place, at render, so a rule added to that function improves every unnamed ref
 * at once and rewrites no row. That is the opposite bargain from `systemId` one
 * line down, and deliberately: a derived *system* is overridable and so is
 * frozen at the write, while a derived *label* only ever fills a gap.
 *
 * No length is declared here because SQLite declares none. The cap belongs to
 * the boundary that accepts the write (`MOST_CHARACTERS_IN_A_REF_NAME`), where
 * an over-long name is a typed 4xx rather than a row nobody can read back.
 *
 * **`id` is the key, not the pair, and that is where this stops resembling
 * {@link workItemTag}.** A labelling is either stated or not, so the pair is the
 * fact there. A ref is not a labelling: a row may honestly link to two different
 * GitHub PRs, and a `(work_item, system)` key would refuse the second. Nothing
 * here is unique; the write path deduplicates by URL rather than the schema
 * refusing it.
 *
 * `systemId` is `NOT NULL` — a ref with no system is refused at the write as a
 * modeled 4xx rather than stored as a row no dot can draw. The value is the
 * **derived name, stored** (design D1) and never re-derived on read.
 *
 * `position` orders the list as it was built; ordering by hand is a non-goal, so
 * nothing writes a position but the append.
 *
 * Both sides cascade. `workItemId` for {@link workItemTag}'s reason unchanged —
 * the outgoing release's plain `DELETE FROM work_item` must not hit a constraint
 * it cannot see. `systemId` is the heavier one: deleting a system takes the
 * **links** with it, not a label off a row, which is why the route counts first
 * and refuses with 409 unless `?cascade=1`.
 */
export const workItemExternalRef = sqliteTable(
  'work_item_external_ref',
  {
    id: text('id').primaryKey(),
    workItemId: text('work_item_id')
      .notNull()
      .references(() => workItem.id, { onDelete: 'cascade' }),
    systemId: text('system_id')
      .notNull()
      .references(() => externalSystem.id, { onDelete: 'cascade' }),
    url: text('url').notNull(),
    name: text('name').notNull().default(''),
    position: integer('position').notNull(),
    ...auditColumns(),
  },
  (t) => [
    index('wier_by_work_item').on(t.workItemId, t.position),
    index('wier_by_system').on(t.systemId),
  ],
);

export type WorkItemExternalRefRow = typeof workItemExternalRef.$inferSelect;

/**
 * What a work item is delivered **for** — `Payments`, `Search`, `Billing`.
 *
 * Dany, 2026-08-20: _"I need to have service and team as separate entities"_,
 * and, asked how the two relate, _"Let service and teams be independent"_. Until
 * this table the directory's one entity was literally called `service_team` and
 * answered both questions with one row; this is the second question given its
 * own table.
 *
 * **The name trap, and it is real for one release: {@link serviceTeam} means
 * _team_ and this means _service_.** No rename here — blue and green share one
 * SQLite file during a swap and the outgoing release selects `service_team` on
 * every tree read, so renaming it would break the release still running while
 * this one boots. R2-6 does the rename once no running release reads the old
 * name (`service-split`'s design.md D9).
 *
 * **What this table is not, and the absences are the design.** Not a pool: no
 * `size` column here and no per-work-package table beside it, so nothing anywhere can
 * ask how many of a service may be at work at once — {@link serviceTeam} is
 * where capacity lives, because capacity is spent by the people doing the work
 * and not by the thing the work is for. **Not anything a date reads**:
 * `libs/wbs/domain/domain/src/schedule.ts` has an empty diff in the change that adds this, watched
 * by a test that wires the scheduler to a service and shows every downstream
 * date move. Not a tag either — {@link tag} stayed general-purpose, and what
 * makes a service more than a label is {@link teamService} below.
 *
 * **Global — no work package column**, mirroring {@link serviceTeam} and {@link tag}
 * exactly. `Payments` means `Payments` in every plan, which is what lets an
 * export column mean the same thing across plans.
 *
 * `name` is `NOT NULL` with a unique index on it, and the index is what lets a
 * rename answer `taken` with the surviving name rather than writing a second row
 * that reads identically. Unique at the database rather than only in the
 * service: two people creating `Payments` at the same moment both pass a
 * check-then-insert, and only a constraint stops the second.
 */
export const service = sqliteTable(
  'service',
  {
    id: text('id').primaryKey(),
    name: text('name').notNull(),
    ...auditColumns(),
  },
  (t) => [uniqueIndex('service_name').on(t.name)],
);

export type ServiceRow = typeof service.$inferSelect;

/**
 * Which services one team is **responsible for** — several, and this is the fact
 * that makes a service more than a label.
 *
 * Dany, 2026-08-20: _"one team can be responsible for several services - it must
 * be configurable in the directory. It will help in the future to flag where
 * teams build something they do not own."_ So this is directory data about teams
 * and services themselves. It labels no work item, and the flagging it enables
 * is a **signal** computed on read — a row whose effective team and effective
 * service are both stated, where the service is not in that team's owned set —
 * never a validation and never a block.
 *
 * The pair is the primary key because the pair is the fact: "Platform owns
 * Payments" is either stated or not, and a second row saying it again would be a
 * second answer to one question. {@link workItemTeam}'s shape, two tables up.
 *
 * **Both sides cascade**, carrying {@link workItemTag}'s argument unchanged:
 * blue and green share one SQLite file during a swap, the outgoing release knows
 * nothing about this table, and its plain `DELETE FROM service_team` must not
 * hit a constraint it cannot see. `DELETE /api/services/:id` still counts what
 * it would unlabel and still refuses with 409 unless `?cascade=1` — but the
 * rows **this** table loses are deliberately not in that count, because an
 * ownership statement about a service that is being deleted is not a loss a
 * person needs to weigh (`service-split`'s design.md D7).
 *
 * **Not a capacity, and not a scheduling input.** Nothing here bounds anything,
 * and no date reads it: a team owning three services is not thereby three times
 * as busy.
 *
 * Indexed by `service_id`, because the directory asks "what would removing this
 * service touch" and the primary key answers only the other direction —
 * {@link workItemTag}'s `work_item_tag_by_tag`, one dimension over.
 */
export const teamService = sqliteTable(
  'team_service',
  {
    teamId: text('team_id')
      .notNull()
      .references(() => serviceTeam.id, { onDelete: 'cascade' }),
    serviceId: text('service_id')
      .notNull()
      .references(() => service.id, { onDelete: 'cascade' }),
    ...auditColumns(),
  },
  (t) => [
    primaryKey({ columns: [t.teamId, t.serviceId] }),
    index('team_service_by_service').on(t.serviceId),
  ],
);

export type TeamServiceRow = typeof teamService.$inferSelect;

/**
 * Which services one work item is delivered for — **several**, and independently
 * of its teams and its tags.
 *
 * Dany, 2026-08-21: _"can be several services."_ {@link workItem.serviceId} was
 * this dimension's first store and held exactly one; this table is the same fact
 * widened, and it is {@link workItemTag} line for line because the cardinality is
 * now the same.
 *
 * **The column above is still there and is not read here.** Blue and green share
 * one SQLite file during a swap: the outgoing release selects
 * `work_item.service_id` on every tree read and writes it on every patch, so the
 * migration that adds this table leaves the column standing and merely stops
 * being interested in it. Dropping it is a later migration, once no running
 * release names it — the additive rule `service_team`'s surviving name already
 * follows (`service-split`'s design.md D2 and D9).
 *
 * **Seeded from that column, so the widening loses nothing.** Every row with a
 * stated service arrives here carrying it, and the set the reader gets after the
 * migration is the singleton it got before. A migration that created this table
 * empty would have unlabelled every plan on the box in the name of a wider type.
 *
 * The pair is the primary key because the pair is the fact: "this work item is
 * delivered for Payments" is either stated or not, and a second row saying it
 * again would be a second answer to one question.
 *
 * **Both sides cascade**, and each side's reason is {@link workItemTag}'s
 * unchanged. `work_item_id`: the outgoing release's plain `DELETE FROM work_item`
 * must not hit a constraint it cannot see. `service_id`: a service is a label,
 * deleting the label should take the labelling with it, and there is nothing to
 * count that the label itself was not — `DELETE /api/services/:id` still counts
 * what it would unlabel and still refuses with 409 unless `?cascade=1`, for the
 * person pressing the button rather than for the integrity of anything.
 *
 * The cascade is also the one behaviour that changes for a reader on the day this
 * lands: {@link workItem.serviceId} nulls on a service delete
 * (`ON DELETE SET NULL`) and a row here is _removed_, so the directory's effect
 * kind becomes `label_removed` — with the read path, not with this table, since
 * until then it is the column a reader is told about (tasks 10.2 and 10.5).
 *
 * **Inheritance is not stored here**, exactly as it is not stored for teams or
 * tags: a work item with no rows in this table inherits its nearest ancestor's
 * services, one with rows overrides them, and `effectiveServicesOf` computes that
 * on every read. Blank means inherit; there is no third "deliberately none"
 * state.
 *
 * Indexed by `service_id`, because the directory asks "what would removing this
 * service touch" of every work package at once and the primary key answers only the
 * other direction — {@link workItemTag}'s `work_item_tag_by_tag`, one dimension
 * over.
 */
export const workItemService = sqliteTable(
  'work_item_service',
  {
    workItemId: text('work_item_id')
      .notNull()
      .references(() => workItem.id, { onDelete: 'cascade' }),
    serviceId: text('service_id')
      .notNull()
      .references(() => service.id, { onDelete: 'cascade' }),
    ...auditColumns(),
  },
  (t) => [
    primaryKey({ columns: [t.workItemId, t.serviceId] }),
    index('work_item_service_by_service').on(t.serviceId),
  ],
);

export type WorkItemServiceRow = typeof workItemService.$inferSelect;

/**
 * How many of one team may be at work at once **on one work package's plan**.
 *
 * Dany, 2026-08-13, and the second sentence is the one that shapes this table:
 * _"the capacity must be configurable per work package"_, and _"The global number
 * should not matter, only per work package capacity configuration matters."_ So this
 * is not an override in front of {@link serviceTeam.size} — that column is read
 * by nothing, and a pair with no row here is **unstated**, constraining that
 * team's work on that plan not at all.
 *
 * The primary key is the pair, because the pair is the identity of the fact: one
 * work package states one number about one team, and a second row for the same pair
 * would be a second answer to one question.
 *
 * `size` is `NOT NULL` and _unstated_ is the **absence of a row**, deliberately
 * one spelling rather than two. A nullable column would let unstated arrive as
 * either a missing row or a stored null, and every reader would then have to
 * handle both — the shape R2 exists to prevent. It is also why the write path's
 * `null` deletes rather than updates.
 *
 * Both columns cascade, and the cascade is the **only** mechanism that removes
 * these rows: nothing in be-01 deletes them before a work package or a team goes —
 * {@link CapacityStore.set}'s clear-to-unstated is the single `DELETE` against
 * this table. That is not an oversight. Blue and green share one SQLite file
 * during a swap, the outgoing release knows nothing about this table, and its
 * plain `DELETE FROM service_team` would hit a constraint it cannot see and
 * answer 500 — so the removal has to belong to the database rather than to a
 * release. `dependency`'s own argument, one table along.
 *
 * The scheduler reads it through `CapacityStore.slotsFor`, which is C1's
 * `slotsOf` seam with the per-work-package lookup behind it at last. Why the map that
 * seam hands the engine stays keyed on the team alone, and not on the pair:
 * `openspec/changes/capacity-per-work-package/design.md` D3.
 */
export const workPackageTeamCapacity = sqliteTable(
  'work_package_team_capacity',
  {
    workPackageId: text('work_package_id')
      .notNull()
      .references(() => workPackage.id, { onDelete: 'cascade' }),
    serviceTeamId: text('service_team_id')
      .notNull()
      .references(() => serviceTeam.id, { onDelete: 'cascade' }),
    /**
     * How many of the team may be at work at once on this work package's plan — at
     * least 1, and the floor is a correctness bound rather than a preference: a
     * slice's duration is its effort divided by its width, so a pool of 0 slots
     * is a plan of `Infinity` dates. The bound is enforced at be-01's boundary,
     * which is the only place a number can enter.
     */
    size: integer('size').notNull(),
    ...auditColumns(),
  },
  (t) => [primaryKey({ columns: [t.workPackageId, t.serviceTeamId] })],
);

export type WorkPackageTeamCapacityRow = typeof workPackageTeamCapacity.$inferSelect;

/**
 * A claimable thing work can state a demand on (`wbs-resources` R1): a host's
 * RAM, a staging environment, agent slots. Global and unique by name like
 * {@link serviceTeam}; `kind` never changes after creation, because every
 * demand on an `exclusive` resource was checked to be exactly 1 against it.
 * Added by `20261020120000_add_resources`, whose comments say why each shape
 * exists.
 */
export const resource = sqliteTable(
  'resource',
  {
    id: text('id').primaryKey(),
    name: text('name').notNull(),
    kind: text('kind', { enum: RESOURCE_KINDS }).notNull(),
    unitLabel: text('unit_label').notNull(),
    /**
     * The provider instance that fulfils this resource, or null
     * (`compute-providers` P3, `20261022140000_add_resource_provider`). Never
     * read by a schedule, a claim or an export (P4).
     */
    providerId: text('provider_id').references((): AnySQLiteColumn => computeProvider.id),
    ...auditColumns(),
  },
  (t) => [
    uniqueIndex('resource_name').on(t.name),
    index('resource_provider').on(t.providerId),
    check('resource_kind', sql`${t.kind} IN ('exclusive', 'divisible')`),
  ],
);

export type ResourceRow = typeof resource.$inferSelect;

/**
 * How many units of one resource one work package's plan may use:
 * {@link workPackageTeamCapacity}'s shape and its three states. A row is stated, its
 * absence is unstated, and a row whose resource no leaf demands any more is
 * remembered. 0 is a legal statement (the plan may use none) where a team's
 * floor is 1, because a demand divides no duration.
 */
export const workPackageResourceCapacity = sqliteTable(
  'work_package_resource_capacity',
  {
    workPackageId: text('work_package_id')
      .notNull()
      .references(() => workPackage.id, { onDelete: 'cascade' }),
    resourceId: text('resource_id')
      .notNull()
      .references(() => resource.id, { onDelete: 'cascade' }),
    units: integer('units').notNull(),
    ...auditColumns(),
  },
  (t) => [
    primaryKey({ columns: [t.workPackageId, t.resourceId] }),
    index('work_package_resource_capacity_by_resource').on(t.resourceId),
    check(
      'work_package_resource_capacity_units',
      sql`typeof(${t.units}) = 'integer' AND ${t.units} >= 0`,
    ),
  ],
);

export type WorkPackageResourceCapacityRow = typeof workPackageResourceCapacity.$inferSelect;

/**
 * A resource's **Directory capacity** (`wbs-shared-occupancy` S1,
 * `20261101100100_add_resource_directory_capacity`): the units of it that exist
 * for every work package of its organization. A row is stated, its absence
 * unstated; nothing is remembered, since it is a fact about the resource, not
 * about any plan's use of it. Cascades from the resource; 0 is a legal
 * statement, as a work package capacity's is.
 */
export const resourceDirectoryCapacity = sqliteTable(
  'resource_directory_capacity',
  {
    resourceId: text('resource_id')
      .primaryKey()
      .references(() => resource.id, { onDelete: 'cascade' }),
    units: integer('units').notNull(),
    ...auditColumns(),
  },
  (t) => [
    check(
      'resource_directory_capacity_units',
      sql`typeof(${t.units}) = 'integer' AND ${t.units} >= 0`,
    ),
  ],
);

/**
 * The units of one resource one work item needs while any of its steps runs: a
 * satellite of the work item like {@link workItemTeam}, so writing one moves the
 * item's revision. Both ends cascade; indexed by resource for the directory
 * usage. Never inherited: a parent's row charges nothing.
 */
export const workItemResourceDemand = sqliteTable(
  'work_item_resource_demand',
  {
    workItemId: text('work_item_id')
      .notNull()
      .references(() => workItem.id, { onDelete: 'cascade' }),
    resourceId: text('resource_id')
      .notNull()
      .references(() => resource.id, { onDelete: 'cascade' }),
    units: integer('units').notNull(),
    ...auditColumns(),
  },
  (t) => [
    primaryKey({ columns: [t.workItemId, t.resourceId] }),
    index('work_item_resource_demand_by_resource').on(t.resourceId),
    check(
      'work_item_resource_demand_units',
      sql`typeof(${t.units}) = 'integer' AND ${t.units} >= 1`,
    ),
  ],
);

export type WorkItemResourceDemandRow = typeof workItemResourceDemand.$inferSelect;

/**
 * What one work package calls its priority numbers — five rungs, keyed on the rung.
 *
 * A band is a **start value**; the band above it is what ends it, and the top
 * band ends nowhere. That is what makes the ladder contiguous and exhaustive by
 * construction, so every {@link workItem.priority} resolves to exactly one label
 * and no stored range can gap or overlap. The rule and its alternative are
 * `openspec/changes/priority-bands/design.md` D1.
 *
 * **Read by no scheduling code.** The leveller reads `work_item.priority` and
 * that column alone; this table is the vocabulary the number is read and written
 * in. Re-cutting a ladder renames what a plan's numbers are called and moves not
 * one date — asserted, not asserted-about, in
 * `service/priority-band-identity.test.ts`.
 *
 * A work package holding **no** rows here reads as {@link DEFAULT_PRIORITY_BANDS},
 * which is a code constant and not a global anybody can type into. That is the
 * difference from {@link workPackageTeamCapacity}, whose D1 refused exactly this
 * shape: a capacity fallback meant one plan silently bounded by a number
 * somebody set for another, and there is no such number here. design.md D2.
 */
export const workPackagePriorityBand = sqliteTable(
  'work_package_priority_band',
  {
    workPackageId: text('work_package_id')
      .notNull()
      .references(() => workPackage.id, { onDelete: 'cascade' }),
    /**
     * The rung, 0 (most important) to 4.
     *
     * The key rather than {@link workPackagePriorityBand.startsAt}, so a work package
     * moving a cut is an update to a row rather than a delete and an insert of a
     * new key. It is also what every face keys a colour off: a label is
     * renameable, and a colour following the word `Critical` would follow it out
     * of the ladder the moment somebody typed `Blocker`.
     */
    rank: integer('rank').notNull(),
    /** The smallest priority this band holds — 1 for rank 0, always. */
    startsAt: integer('starts_at').notNull(),
    label: text('label').notNull(),
    /** What choosing this band by name writes into a work item's priority. */
    defaultValue: integer('default_value').notNull(),
    ...auditColumns(),
  },
  (t) => [primaryKey({ columns: [t.workPackageId, t.rank] })],
);

export type WorkPackagePriorityBandRow = typeof workPackagePriorityBand.$inferSelect;

/**
 * The closed set of things a {@link person} row can be.
 *
 * Exported for the same reason {@link MEASURE_METRICS} is: the directory route
 * and the card take one of these as a value rather than a boolean, so the day a
 * third kind arrives it is a value added here and not a schema change.
 * `openspec/changes/token-tracking/design.md` D6.
 */
export { PERSON_KINDS, type PersonKind } from '@wbs/domain';

/**
 * Somebody who does work. Global, like the teams, and for the same reason.
 *
 * Not a `users` row: the people a plan assigns work to are mostly not accounts
 * on this tool, and requiring them to be would make the field unusable on the
 * day it is needed. If the two ever have to meet, they meet through a column
 * added then, not through a foreign key guessed at now.
 *
 * `kind` says whether the row is a human or an AI agent. Dany, 2026-08-20:
 * _"Also maybe allow to set agent as assignee. I mean mark ppl as agents vs
 * person."_ Design D6, and three parts of it are worth keeping next to the
 * column:
 *
 * **A column, not a boolean `is_agent`.** A third kind is plausible — a service
 * account, a team inbox — and under a boolean each one is a migration plus a
 * rewrite of every `if` that read it. Under a `CHECK`ed set it is a value.
 *
 * **A column, not a table.** A `person_kind` table would buy renameable labels
 * for a set whose members are dispatched on by name in code; the label and the
 * key would then be free to disagree.
 *
 * **The default is a claim, and it is the one exception this design makes.**
 * Everywhere else absence means "nobody has said" and is never filled with a
 * guess. Here `NOT NULL DEFAULT 'person'` writes `person` onto every row that
 * predates the column. That is not a guess: the directory predates agents
 * entirely, so `person` is what those rows *are*. It is also what keeps the
 * blue/green swap window safe — the outgoing release's
 * `INSERT INTO person (id, name)` knows nothing of this column and must keep
 * working while green migrates.
 *
 * `kind` is a Drizzle enum **and** a `CHECK`, the pair {@link stepMeasure} and
 * {@link stepProgress} use, for the identical reason: the enum is erased at
 * runtime and a third value written by a hand-edit or a stale release would be
 * dispatched on by every reader and folded by none of them.
 *
 * Nothing about scheduling changes. An agent is assigned, and appears in
 * capacity, exactly as a person is — the classification is what the reports and
 * the future SDLC integration read, and `libs/wbs/domain/domain/src/schedule.ts` has an empty diff
 * in the change that adds it.
 */
export const person = sqliteTable(
  'person',
  {
    id: text('id').primaryKey(),
    name: text('name').notNull(),
    kind: text('kind', { enum: PERSON_KINDS }).notNull().default('person'),
    /**
     * The account that may act as this person (`wbs-team-claims` D5): a claim
     * naming this person is accepted from a credential of this account. Null is
     * unbound. One account may be bound to many persons (a human and each of
     * their agents); a person to at most one account. Written only by
     * `patchPerson` from an organization admin or super-admin; never exported.
     * Added by `20261019130000_add_person_account`, whose `down.sql` refuses
     * while any person is bound.
     */
    accountId: text('account_id').references(() => users.id),
    ...auditColumns(),
  },
  (t) => [
    uniqueIndex('person_name').on(t.name),
    index('person_account').on(t.accountId),
    check('person_kind', sql`${t.kind} IN ('person', 'agent')`),
  ],
);

export type PersonRow = typeof person.$inferSelect;

/**
 * Which teams a person belongs to — several, deliberately.
 *
 * Dany, 2026-08-06: "one assignee might be from different service/teams". A
 * person with no rows here is a **free agent**, which is computed on read
 * rather than stored as membership of a magic team: a real "Free agents" row
 * could be renamed, deleted or assigned work of its own, and then the default
 * would mean whatever somebody last did to it.
 */
export const personTeam = sqliteTable(
  'person_team',
  {
    personId: text('person_id')
      .notNull()
      .references(() => person.id, { onDelete: 'cascade' }),
    serviceTeamId: text('service_team_id')
      .notNull()
      .references(() => serviceTeam.id, { onDelete: 'cascade' }),
    ...auditColumns(),
  },
  (t) => [primaryKey({ columns: [t.personId, t.serviceTeamId] })],
);

export type PersonTeamRow = typeof personTeam.$inferSelect;

/**
 * Who does one work item's work for one step — one person per step.
 *
 * The primary key is the pair, so a work item has at most one Dev and at most
 * one QA. Dany, 2026-08-06: "one per dev, one per QA", and "when just one is
 * assigned it is assumed they do both" — that last part is a **reading** of an
 * absent row, not a second row written on somebody's behalf, so nobody is
 * recorded against work they were never given.
 *
 * The person is deliberately unconstrained by the work item's `serviceTeamId`:
 * Dany's call, "keep people and service/team lists decoupled for the work
 * item". A team labels the work; a person does it; the two need not match.
 */
export const assignment = sqliteTable(
  'assignment',
  {
    workItemId: text('work_item_id')
      .notNull()
      .references((): AnySQLiteColumn => workItem.id, { onDelete: 'cascade' }),
    stepId: text('step_id')
      .notNull()
      .references(() => step.id, { onDelete: 'cascade' }),
    personId: text('person_id')
      .notNull()
      .references(() => person.id, { onDelete: 'cascade' }),
    ...auditColumns(),
  },
  (t) => [
    primaryKey({ columns: [t.workItemId, t.stepId] }),
    // Neither column is a prefix of the primary key. A person's directory usage
    // reads by person and a step removal reads by step, and both scanned.
    // Measured 2026-09-02: `SCAN assignment` before, `SEARCH` after.
    index('assignment_by_person').on(t.personId),
    index('assignment_by_step').on(t.stepId),
  ],
);

export type AssignmentRow = typeof assignment.$inferSelect;

/**
 * Who occupies one step of a leaf now, or reserves dispatch of a non-leaf's
 * subtree when `stepId` is null — beside the assignment, never instead of it
 * (`wbs-team-claims` D1). `claim_step` keeps one claim per step and
 * `claim_subtree` one subtree claim per work item: SQLite treats nulls as
 * distinct in a plain unique index, so the subtree case needs its own partial one.
 *
 * `parentClaimId` names the subtree claim a delegated claim was made under.
 * Work item, person and parent cascade on delete: an outgoing release deleting
 * a row this release claimed must not hit a constraint it cannot see, and a
 * released subtree takes its delegated claims (D8). Step deletion is
 * restrictive, as for `step_blockage`, until the step command accounts for claims.
 * `runId` is the harness's opaque agent run, at most 256 characters.
 */
export const claim = sqliteTable(
  'claim',
  {
    id: text('id').primaryKey(),
    workItemId: text('work_item_id')
      .notNull()
      .references((): AnySQLiteColumn => workItem.id, { onDelete: 'cascade' }),
    stepId: text('step_id').references(() => step.id),
    personId: text('person_id')
      .notNull()
      .references(() => person.id, { onDelete: 'cascade' }),
    runId: text('run_id'),
    parentClaimId: text('parent_claim_id').references((): AnySQLiteColumn => claim.id, {
      onDelete: 'cascade',
    }),
    /**
     * The instant the claim must be renewed by, null for a claim nobody renews
     * (`20261023100000_add_claim_lease`, `wbs-claim-leases` L1, L3).
     */
    leaseExpiresAt: integer('lease_expires_at'),
    /** When the holder's last live machine credential was revoked (L8); never renewed after. */
    leaseRevokedAt: integer('lease_revoked_at'),
    ...auditColumns(),
  },
  (t) => [
    uniqueIndex('claim_step').on(t.workItemId, t.stepId),
    uniqueIndex('claim_subtree')
      .on(t.workItemId)
      .where(sql`${t.stepId} IS NULL`),
    index('claim_by_step').on(t.stepId),
    index('claim_by_person').on(t.personId),
    index('claim_by_parent').on(t.parentClaimId),
    index('claim_by_lease')
      .on(t.leaseExpiresAt)
      .where(sql`${t.leaseExpiresAt} IS NOT NULL`),
    check(
      'claim_run_id_length',
      sql`${t.runId} IS NULL OR (typeof(${t.runId}) = 'text' AND length(${t.runId}) BETWEEN 1 AND 256)`,
    ),
    check('claim_not_own_parent', sql`${t.parentClaimId} IS NULL OR ${t.parentClaimId} <> ${t.id}`),
  ],
);

export type ClaimRow = typeof claim.$inferSelect;

/**
 * One claim's copy of its leaf's units of one resource (`wbs-resources` R3,
 * `20261020130000_add_claim_occupancy`). Every claim on a leaf carries the
 * leaf's whole vector, so a leaf holds the largest copy per resource and the
 * units stay held until its last claim goes. Cascades from the claim and from
 * the resource; units are at least 1, as a demand's are.
 */
export const claimOccupancy = sqliteTable(
  'claim_occupancy',
  {
    claimId: text('claim_id')
      .notNull()
      .references(() => claim.id, { onDelete: 'cascade' }),
    resourceId: text('resource_id')
      .notNull()
      .references(() => resource.id, { onDelete: 'cascade' }),
    units: integer('units').notNull(),
    ...auditColumns(),
  },
  (t) => [
    primaryKey({ columns: [t.claimId, t.resourceId] }),
    index('claim_occupancy_by_resource').on(t.resourceId),
    check('claim_occupancy_units', sql`typeof(${t.units}) = 'integer' AND ${t.units} >= 1`),
  ],
);

export type ClaimOccupancyRow = typeof claimOccupancy.$inferSelect;

/**
 * A finish-to-start dependency: `successor` cannot start until the
 * `predecessor` slice the work package's {@link workPackage.depReach} names has
 * finished — its **last** step under `whole-item`, its **anchor slice** under
 * `anchor-slice`, where the steps behind that anchor then run in parallel with
 * the successor (`libs/wbs/domain/domain/src/schedule.ts`'s `reachedSliceOf`). The reach is stored
 * on the work package and nothing about it is stored here: an edge is the same edge
 * either way, and which slice it leaves is decided when the schedule is
 * computed.
 *
 * Either end may be a parent, and that is the point — "all of 010's first-step
 * work before any of 020" is what a planner writes, and drawing an edge from
 * every leaf under 010 would be tedious and wrong the moment a leaf is added.
 * The expansion to leaves happens when the schedule is computed, not here;
 * storing it would be a second copy to fall out of date with the tree.
 *
 * `workPackageId` is denormalised from the two work items so a work package's edges are
 * one indexed read rather than a join. It does **not** make a cross-work-package edge
 * unrepresentable — the three foreign keys are independent, and nothing ties
 * either endpoint's work package to this one. `canDepend` refuses it, and the read
 * drops an edge whose predecessor is not in the work package; enforcing it in the
 * schema would need composite keys. An earlier version of this comment claimed
 * the stronger thing, which a reviewer was right to call out.
 *
 * The work-item references cascade on delete. The application removes edges
 * before deleting a row, but blue and green share one SQLite file during a swap:
 * the outgoing release knows nothing about this table, and its plain
 * `DELETE FROM work_item` would hit a constraint it cannot see and answer 500.
 * The cascade is what keeps a migration applied under the old release safe.
 *
 * The unique pair is what makes adding the same dependency twice a no-op at the
 * database rather than a decision in the service.
 */
export const dependency = sqliteTable(
  'dependency',
  {
    id: text('id').primaryKey(),
    workPackageId: text('work_package_id')
      .notNull()
      .references(() => workPackage.id),
    predecessorId: text('predecessor_id')
      .notNull()
      .references((): AnySQLiteColumn => workItem.id, { onDelete: 'cascade' }),
    successorId: text('successor_id')
      .notNull()
      .references((): AnySQLiteColumn => workItem.id, { onDelete: 'cascade' }),
    ...auditColumns(),
  },
  (t) => [
    index('dependency_work_package').on(t.workPackageId),
    uniqueIndex('dependency_pair').on(t.predecessorId, t.successorId),
    // `dependency_pair` covers a read by predecessor, because it is that index's
    // first column, and does nothing for a read by successor.
    // `removeAllFor` reads by successor once per work item in a subtree delete.
    // Measured 2026-09-02: `SCAN dependency` before, `SEARCH` after.
    index('dependency_by_successor').on(t.successorId),
  ],
);

export type DependencyRow = typeof dependency.$inferSelect;

/** Typed endpoint links coexist with legacy work-package-reach dependencies. */
export const typedDependency = sqliteTable(
  'typed_dependency',
  {
    id: text('id').primaryKey().notNull(),
    workPackageId: text('work_package_id')
      .notNull()
      .references(() => workPackage.id),
    predecessorWorkItemId: text('predecessor_work_item_id')
      .notNull()
      .references(() => workItem.id, { onDelete: 'cascade' }),
    predecessorScope: text('predecessor_scope').notNull(),
    predecessorStepId: text('predecessor_step_id').references(() => step.id),
    successorWorkItemId: text('successor_work_item_id')
      .notNull()
      .references(() => workItem.id, { onDelete: 'cascade' }),
    successorScope: text('successor_scope').notNull(),
    successorStepId: text('successor_step_id').references(() => step.id),
    type: text('type').notNull(),
    ...auditColumns(),
  },
  (t) => [
    check(
      'typed_dependency_predecessor_scope',
      sql`${t.predecessorScope} IN ('whole','node','descendant-step')`,
    ),
    check(
      'typed_dependency_successor_scope',
      sql`${t.successorScope} IN ('whole','node','descendant-step')`,
    ),
    check('typed_dependency_type', sql`${t.type} IN ('FS','SS','FF')`),
    check(
      'typed_dependency_predecessor_step',
      sql`(${t.predecessorScope} = 'whole') = (${t.predecessorStepId} IS NULL)`,
    ),
    check(
      'typed_dependency_successor_step',
      sql`(${t.successorScope} = 'whole') = (${t.successorStepId} IS NULL)`,
    ),
    uniqueIndex('typed_dependency_endpoints').on(
      t.predecessorWorkItemId,
      t.predecessorScope,
      sql`ifnull(${t.predecessorStepId},'')`,
      t.successorWorkItemId,
      t.successorScope,
      sql`ifnull(${t.successorStepId},'')`,
      t.type,
    ),
    index('typed_dependency_work_package').on(t.workPackageId),
    index('typed_dependency_by_successor').on(t.successorWorkItemId),
    index('typed_dependency_by_predecessor_step').on(t.predecessorStepId),
    index('typed_dependency_by_successor_step').on(t.successorStepId),
  ],
);

export type TypedDependencyRow = typeof typedDependency.$inferSelect;

/** External typed relationships are owned by their successor work package. */
export const externalDependency = sqliteTable(
  'external_dependency',
  {
    id: text('id').primaryKey().notNull(),
    organizationId: text('organization_id').notNull(),
    predecessorWorkPackageId: text('predecessor_work_package_id').notNull(),
    successorWorkPackageId: text('successor_work_package_id').notNull(),
    predecessorWorkItemId: text('predecessor_work_item_id').notNull(),
    predecessorScope: text('predecessor_scope').notNull(),
    predecessorStepId: text('predecessor_step_id'),
    successorWorkItemId: text('successor_work_item_id').notNull(),
    successorScope: text('successor_scope').notNull(),
    successorStepId: text('successor_step_id'),
    type: text('type').notNull(),
    ...auditColumns(),
  },
  (t) => [
    check(
      'external_dependency_work_packages',
      sql`${t.predecessorWorkPackageId} <> ${t.successorWorkPackageId}`,
    ),
    check('external_dependency_type', sql`${t.type} IN ('FS','SS','FF')`),
    check(
      'external_dependency_predecessor_scope',
      sql`${t.predecessorScope} IN ('whole','node','descendant-step')`,
    ),
    check(
      'external_dependency_predecessor_step',
      sql`(${t.predecessorScope} = 'whole') = (${t.predecessorStepId} IS NULL)`,
    ),
    foreignKey({
      columns: [t.predecessorWorkPackageId, t.organizationId],
      foreignColumns: [workPackageOrganization.resourceId, workPackageOrganization.organizationId],
    }).onDelete('restrict'),
    foreignKey({
      columns: [t.predecessorWorkItemId, t.predecessorWorkPackageId],
      foreignColumns: [workItem.id, workItem.workPackageId],
    }).onDelete('restrict'),
    foreignKey({
      columns: [t.predecessorStepId, t.predecessorWorkPackageId],
      foreignColumns: [step.id, step.workPackageId],
    }).onDelete('restrict'),
    index('external_dependency_by_predecessor_work_package').on(t.predecessorWorkPackageId),
    index('external_dependency_by_predecessor_work_item').on(t.predecessorWorkItemId),
    index('external_dependency_by_predecessor_step').on(t.predecessorStepId),
    check(
      'external_dependency_successor_scope',
      sql`${t.successorScope} IN ('whole','node','descendant-step')`,
    ),
    check(
      'external_dependency_successor_step',
      sql`(${t.successorScope} = 'whole') = (${t.successorStepId} IS NULL)`,
    ),
    foreignKey({
      columns: [t.successorWorkPackageId, t.organizationId],
      foreignColumns: [workPackageOrganization.resourceId, workPackageOrganization.organizationId],
    }).onDelete('restrict'),
    foreignKey({
      columns: [t.successorWorkItemId, t.successorWorkPackageId],
      foreignColumns: [workItem.id, workItem.workPackageId],
    }).onDelete('restrict'),
    foreignKey({
      columns: [t.successorStepId, t.successorWorkPackageId],
      foreignColumns: [step.id, step.workPackageId],
    }).onDelete('restrict'),
    index('external_dependency_by_successor_work_package').on(t.successorWorkPackageId),
    index('external_dependency_by_successor_work_item').on(t.successorWorkItemId),
    index('external_dependency_by_successor_step').on(t.successorStepId),
    uniqueIndex('external_dependency_endpoints').on(
      t.predecessorWorkItemId,
      t.predecessorScope,
      sql`ifnull(${t.predecessorStepId},'')`,
      t.successorWorkItemId,
      t.successorScope,
      sql`ifnull(${t.successorStepId},'')`,
      t.type,
    ),
  ],
);

export type ExternalDependencyRow = typeof externalDependency.$inferSelect;

/**
 * One command somebody ran, and everything needed to reverse it — the undo
 * stack, held on the server so it survives a reload.
 *
 * **One stack per (work package, account, acting person).** Undo is personal:
 * reversing somebody else's last edit because it happened to be the newest is
 * how a shared plan loses work nobody meant to lose. Two browser tabs of one
 * account share one stack, which is accepted and stated in
 * `openspec/changes/conditional-undo/design.md`. `person_id` is the agent
 * person a machine or consent credential acts as, null for the account acting
 * as itself, because those credentials act as their human's account (`UndoStack`).
 * Compared with `IS`, so a null matches only a null.
 *
 * `seq` orders the account's stacks together and is assigned by SQLite from
 * the pair's current maximum, inside the `INSERT` itself — the same rule as `work_item.revision`
 * and for the same reason. Two processes sharing the file mid-swap would
 * otherwise both read the same maximum and both write it, and the unique index
 * on `(work_package_id, user_id, seq)` would then refuse the second insert, failing
 * an edit that had already been applied.
 *
 * `payload` holds what the command did, as `{label, forward}`: the sentence
 * shown after an undo, and the command a **redo** re-applies. `inverse` holds
 * the compensating command that reverses it, carrying the before-state it
 * needs — the old field value, the removed trio, the whole deleted subtree.
 * `preconditions` holds `{workItemId: revision}` for every entity the command
 * touched, at the revisions the command **left them at**: an undo applies only
 * when every one of them still reads that number, and otherwise refuses out
 * loud rather than overwriting whatever arrived since.
 *
 * `undone` is which half of the stack an entry is in — 0 is undoable, 1 is
 * redoable. A redo flips it back. Undo and redo append nothing here: an undo
 * that was itself journalled would be undoable, and pressing the key twice
 * would toggle one change forever instead of walking back through two.
 *
 * The three JSON columns are text this process wrote and reads back. The
 * service checks the command discriminator and nothing else; see
 * `readCommand` for why, and for what that leaves unchecked.
 */
export const commandJournal = sqliteTable(
  'command_journal',
  {
    id: text('id').primaryKey(),
    workPackageId: text('work_package_id')
      .notNull()
      .references(() => workPackage.id, { onDelete: 'cascade' }),
    userId: text('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    /**
     * Added by `20261026120000_add_command_journal_person`. Cascades: a deleted
     * agent's stack can never be pressed again, and `SET NULL` would hand its
     * edits to its human's stack, which is the bug this column fixes.
     */
    personId: text('person_id').references(() => person.id, { onDelete: 'cascade' }),
    seq: integer('seq').notNull(),
    kind: text('kind').notNull(),
    payload: text('payload').notNull(),
    inverse: text('inverse').notNull(),
    preconditions: text('preconditions').notNull(),
    undone: integer('undone', { mode: 'boolean' }).notNull().default(false),
    createdAt: integer('created_at').notNull(),
  },
  (t) => [
    uniqueIndex('command_journal_stack').on(t.workPackageId, t.userId, t.seq),
    index('command_journal_person_stack').on(t.workPackageId, t.userId, t.personId, t.seq),
    index('command_journal_person').on(t.personId),
  ],
);

export type CommandJournalRow = typeof commandJournal.$inferSelect;

/**
 * One command somebody ran on one work package, kept — the plan's history.
 *
 * **This is the third log in this file and it is not either of the other two.**
 * `event_log` is the websocket resume buffer, keyed by subscription and pruned
 * by count. `command_journal` is an undo stack: one per (work package, **account**,
 * acting person), fifty deep, and its `append` deletes that stack's redo branch
 * every time it writes. Neither can answer "how did this estimate move" — the first never
 * held it, and the second is per-person, evicted after an afternoon's editing,
 * and loses anything undone. Dany, 2026-08-13: *"so that later I can examine
 * the history of estimates changes"*. `notes/wbs-brief-2026-08-14-r5-r6-history.md`
 * §1.1 lists all five properties that rule the journal out.
 *
 * **Per work package, not per account.** Two people editing one plan produce two
 * disjoint undo stacks and one history, because the history is the plan's and
 * not anybody's. `user_id` is who did it, which the sentence in `label` names.
 *
 * **Append-only.** Every row is written by one `INSERT` from
 * `WorkItemService.record`, inside the transaction that appends to the journal —
 * so a command cannot become undoable without also becoming history. Nothing
 * updates a row. The only `DELETE` is retention, by **age** and never by count:
 * pruning a history table by count is deletion of exactly the thing being asked
 * for. See {@link PLAN_EVENT_RETENTION_DAYS}.
 *
 * `work_item_id` and `step_id` are **not** foreign keys, and that is the whole
 * point of a history. A cascade would delete the record of an item when the item
 * went — losing the estimate changes of the very row somebody is asking about —
 * and a restricting reference would refuse the delete instead. The same argument
 * `frozenNumber` makes for a number that has left the tool. They are nullable
 * because not every command has one subject: a freeze touches the whole plan.
 *
 * `before` and `after` hold the two commands `record` already builds: `after` is
 * the forward command a redo would re-apply, `before` the compensating command
 * an undo would, which is where the before-state lives — `set_estimate` carries
 * the trio that was there. For the estimate kinds that pair *is* the before and
 * after of the figure, which is what R5 asks for; for a structural command it is
 * the two commands, because that is the only before-state that exists. Both are
 * `NOT NULL`: every row comes from `record`, which always holds both, so a
 * nullable column would be a state nothing can write.
 *
 * The work package reference cascades, and it has to. Blue and green share one SQLite
 * file during a swap and the outgoing release knows nothing about this table, so
 * its plain `DELETE FROM workPackage` would hit a constraint it cannot see and answer
 * 500 — the argument `dependency` and `work_package_priority_band` both make.
 * `user_id` cascades for the same reason and no other: nothing in the product
 * deletes an account today, and a history row outliving its `users` row would be
 * a foreign key nothing could satisfy.
 */
export const planEvent = sqliteTable(
  'plan_event',
  {
    id: text('id').primaryKey(),
    workPackageId: text('work_package_id')
      .notNull()
      .references(() => workPackage.id, { onDelete: 'cascade' }),
    userId: text('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    kind: text('kind').notNull(),
    /** The sentence `record` already built — `estimate “Strip the roof”`. */
    label: text('label').notNull(),
    /** The one work item the command was aimed at, or null when it named many. */
    workItemId: text('work_item_id'),
    /** The step, for the kinds that carry one: the estimate kinds and `assign`. */
    stepId: text('step_id'),
    before: text('before').notNull(),
    after: text('after').notNull(),
    createdAt: integer('created_at').notNull(),
  },
  (t) => [
    index('plan_event_work_package_time').on(t.workPackageId, t.createdAt),
    index('plan_event_item').on(t.workItemId, t.createdAt),
  ],
);

export type PlanEventRow = typeof planEvent.$inferSelect;

/* ---------------------------------------------------------------------------
 * The optimizer's four tables (tasks.md slice 3).
 *
 * Every vocabulary below is a `const` array beside the table that stores it,
 * which is `MEASURE_METRICS`' convention and, for the two that also live on the
 * solver wire, the convention `libs/wbs/domain/contracts/solver/src/wire-types.ts` states
 * for its own: a bare union is erased before a test can see it, so the drift
 * guard needs a value to read. `libs/wbs/domain/contracts/solver/solver-wire.v1.json` is
 * the normative definition of `objective`; this file does not import it because
 * `libs/wbs/domain/contracts/solver` has no path alias, so agreement is asserted by test
 * rather than by the type system.
 * ------------------------------------------------------------------------- */

/**
 * `#/$defs/request.properties.objective` — the two independently solved runs,
 * and a key column of three of the four tables below.
 */
export { SOLVER_OBJECTIVES, type SolverObjectiveName } from '@wbs/domain';

/**
 * What a stored outcome row is: a schedule, a recorded failure, or a proof that
 * the plan's own deadlines cannot be met.
 *
 * `plan-infeasible` is a first-class outcome and not a kind of failure — a
 * stage-1 `INFEASIBLE` on a well-formed model is the engine working correctly,
 * its answer is a function of the input alone, and only a new input hash can
 * change it. That is why it carries a payload and no Retry control, while
 * `failed` carries a reason and one.
 */
export const OPTIMIZED_SCHEDULE_STATUSES = ['ok', 'failed', 'plan-infeasible'] as const;

export type OptimizedScheduleStatus = (typeof OPTIMIZED_SCHEDULE_STATUSES)[number];

/**
 * The seven ways a solve can fail, and the whole of what `failure_reason` may
 * hold (tasks.md 3.8). Any non-null text was previously accepted.
 */
export { SOLVER_FAILURE_REASONS, type SolverFailureReason } from '@wbs/domain';

/** Whether a generation still admits new work, or is draining towards deletion. */
export const OPTIMIZATION_ADMISSION_STATES = ['open', 'draining'] as const;

export type OptimizationAdmissionState = (typeof OPTIMIZATION_ADMISSION_STATES)[number];

/**
 * A reserved slot's two phases: reserved but not yet a process, and running.
 *
 * `pid` is NULL through `starting` because the process does not exist at
 * reservation time — the row is what makes the ceiling countable *before* the
 * spawn, so a row that named a pid it had not yet forked would be a lie the
 * ceiling depends on.
 */
export const SOLVER_SLOT_LIFECYCLES = ['starting', 'running'] as const;

export type SolverSlotLifecycle = (typeof SOLVER_SLOT_LIFECYCLES)[number];

/**
 * One stored outcome of one solve, keyed by everything that decides whether it
 * still answers the question that was asked.
 *
 * The key is `(workPackageId, inputHash, objective, contractVersion, budgetMs)`.
 * `inputHash` covers the whole canonical argument tuple of `schedule()`, so a
 * deadline edit or a re-parented item is a different row rather than a stale
 * one; the four columns beside it are the dimensions the hash deliberately does
 * **not** cover. `budgetMs` is a key column and not a detail: raising the budget
 * changes neither the hash nor the generation, so without it a 60 s and a 120 s
 * solve for one objective would collapse into one row and each release would
 * serve the other's answer.
 *
 * Integrity is declared here rather than assumed by the code that writes it. A
 * row that fails {@link OPTIMIZED_SCHEDULE_STATUSES}' payload rule cannot be
 * written at all, which is what lets a reader treat `status` as the discriminant
 * of `result_json` without a second check.
 *
 * **Assumption A1 (TASK-219, dev mode): the `plan-infeasible` payload reuses
 * `result_json`**, holding a versioned `PlanInfeasibleResult` discriminated by
 * the row's own `status` rather than by a fourth nullable column. `result_json`
 * is already the row's versioned payload with a decoder whose failure is already
 * defined as `corrupt`, and a fourth column would add a fourth CHECK arm and a
 * second decode seam for one state. The consequence has to be stated rather than
 * implied: a `plan-infeasible` row whose payload fails to decode reads as
 * `corrupt` on exactly the same rule an `ok` row does, and is therefore
 * retryable, while a decodable one is not. Falsified if the offending-item list
 * ever needs to be queried by SQL rather than read whole, at which point it
 * becomes its own table and this assumption is wrong rather than superseded.
 */
export const optimizedScheduleCache = sqliteTable(
  'optimized_schedule_cache',
  {
    workPackageId: text('work_package_id')
      .notNull()
      .references(() => workPackage.id, { onDelete: 'cascade' }),
    inputHash: text('input_hash').notNull(),
    objective: text('objective', { enum: SOLVER_OBJECTIVES }).notNull(),
    contractVersion: text('contract_version').notNull(),
    budgetMs: integer('budget_ms').notNull(),
    generation: integer('generation').notNull(),
    status: text('status', { enum: OPTIMIZED_SCHEDULE_STATUSES }).notNull(),
    /** NULL exactly when `status` is `failed`; the payload otherwise. */
    resultJson: text('result_json'),
    /** NULL unless `status` is `failed`; one of {@link SOLVER_FAILURE_REASONS}. */
    failureReason: text('failure_reason', { enum: SOLVER_FAILURE_REASONS }),
    createdAt: integer('created_at').notNull(),
  },
  (t) => [
    primaryKey({
      columns: [t.workPackageId, t.inputHash, t.objective, t.contractVersion, t.budgetMs],
    }),
    check(
      'optimized_schedule_cache_status',
      sql`${t.status} IN ('ok', 'failed', 'plan-infeasible')`,
    ),
    check('optimized_schedule_cache_objective', sql`${t.objective} IN ('pri', 'time')`),
    check(
      'optimized_schedule_cache_payload',
      sql`(${t.status} = 'ok' AND ${t.resultJson} IS NOT NULL AND ${t.failureReason} IS NULL)
          OR (${t.status} = 'failed' AND ${t.resultJson} IS NULL AND ${t.failureReason} IS NOT NULL)
          OR (${t.status} = 'plan-infeasible' AND ${t.resultJson} IS NOT NULL AND ${t.failureReason} IS NULL)`,
    ),
    check(
      'optimized_schedule_cache_failure_reason',
      sql`${t.failureReason} IS NULL OR ${t.failureReason} IN ('timeout', 'invalid-output', 'no-solution', 'internal-error', 'oom', 'horizon-overflow', 'objective-overflow')`,
    ),
  ],
);

/** Retained exact-question terminal evidence; generation and live budget cleanup never evict this table. */
export const optimizationBoundaryCertificate = sqliteTable(
  'optimization_boundary_certificate',
  {
    workPackageId: text('work_package_id')
      .notNull()
      .references(() => workPackage.id, { onDelete: 'cascade' }),
    inputHash: text('input_hash').notNull(),
    objective: text('objective', { enum: SOLVER_OBJECTIVES }).notNull(),
    contractVersion: text('contract_version').notNull(),
    budgetMs: integer('budget_ms').notNull(),
    certificateJson: text('certificate_json').notNull(),
    generation: integer('generation').notNull(),
    attemptToken: text('attempt_token').notNull(),
    createdAt: integer('created_at').notNull(),
  },
  (t) => [
    primaryKey({
      columns: [t.workPackageId, t.inputHash, t.objective, t.contractVersion, t.budgetMs],
    }),
    check('optimization_boundary_certificate_objective', sql`${t.objective} IN ('pri', 'time')`),
  ],
);

/**
 * One work package's whole plan, copied by value at one instant — the header.
 *
 * A **Saved plan** (CONTEXT.md), not a snapshot and not a Plan document: it never
 * leaves the database, is never imported, and is never applied to any work package.
 *
 * It is a **materialised document** rather than a pointer, and the design says
 * why in one line each: `plan_event` is a log of commands and is pruned at 365
 * days, dates are derived and never stored, and no whole-plan version counter
 * exists — `workPackage.revision` deliberately excludes work items (`:207-215`).
 * There is nothing to point at, and re-deriving later restates history.
 * `openspec/changes/saved-plans/design.md`, "The shape of the problem".
 *
 * **Two bodies, not one blob** ({@link savedPlanBody}), because they version and
 * fail independently: "no schedule was saved" is exactly *the schedule row is
 * absent* with a reason beside it here, rather than a sentinel inside a blob;
 * `schedule_input_sha256 = input_sha256` is a checkable claim, so a schedule can
 * never be rendered against an input it was not computed from; and a new plan
 * field does not invalidate every stored schedule.
 *
 * **`created_by` is a value, not a reference.** Deleting an account must not
 * orphan or erase a permanent record — the same `keep` decision Dany made for
 * people on 2026-09-03, which is why assignments and people are captured by
 * value too and a departed person still owns what they owned.
 *
 * **`work_package_id` cascades**, for `plan_event`'s stated reason (`:1759-1765`):
 * blue and green share one SQLite file during a swap, and an outgoing release
 * that knows nothing of this table must not have its plain `DELETE FROM workPackage`
 * blocked by a reference it cannot see.
 *
 * **Nothing here may be `UPDATE`d except `name`.** The hashes are the integrity
 * of the whole record — one `UPDATE` of `schedule_input_sha256` would satisfy the
 * "computed from this input" check for a schedule computed from a different one —
 * so the immutability guard covers this table's every other column as well as all
 * of {@link savedPlanBody}. `name` is the deliberate exception: a save writes
 * immediately with the server timestamp as the default name (assumption A-1) and
 * naming it is an edit afterwards.
 */
export const savedPlan = sqliteTable(
  'saved_plan',
  {
    id: text('id').primaryKey(),
    workPackageId: text('work_package_id')
      .notNull()
      .references(() => workPackage.id, { onDelete: 'cascade' }),
    /** Defaulted to the server timestamp at save and renameable afterwards. */
    name: text('name').notNull(),
    /**
     * Who saved it, **by value** — the display name at the instant of the save,
     * never a `users` reference. See the type doc.
     */
    createdBy: text('created_by').notNull(),
    /**
     * Who saved it, **by reference** — the account, for the permission rule, and
     * the only column that rule may read (assumption A-8, `design.md`).
     *
     * Separate from {@link savedPlan.createdBy} because one column cannot answer
     * both questions. That one is a display name; comparing an actor's id
     * against a display name is not a permission check, and two accounts sharing
     * a name would share the right to rename and delete each other's permanent
     * records.
     *
     * `NULL` means **no live account claims this plan** — the creator's account
     * was deleted, or the plan predates this column, which are the same fact for
     * permission purposes. Null grants no legacy author right; current scoped
     * managers use effective permissions. `on delete set null` keeps the record
     * and drops only the identity right.
     */
    createdById: text('created_by_id').references(() => users.id, { onDelete: 'set null' }),
    /**
     * The instant the capture's read snapshot **opened**, not the instant the
     * transaction committed. A slow capture makes the two differ, and the honest
     * label on a comparison is when the plan was looked at.
     */
    createdAt: integer('created_at').notNull(),
    /** `CanonicalPlanInput`'s schema version, as the body was written under. */
    inputSchemaVersion: integer('input_schema_version').notNull(),
    /** The input body's **length in bytes**; the bytes themselves are in the body row. */
    inputBytes: integer('input_bytes').notNull(),
    /** SHA-256 over the input body's stored bytes. Recomputed on every read. */
    inputSha256: text('input_sha256').notNull(),
    /** Null exactly when no schedule was saved — see {@link savedPlan.scheduleAbsentReason}. */
    scheduleSchemaVersion: integer('schedule_schema_version'),
    scheduleBytes: integer('schedule_bytes'),
    scheduleSha256: text('schedule_sha256'),
    /**
     * The `input_sha256` the saved schedule was computed from.
     *
     * Equal to {@link savedPlan.inputSha256} for every schedule this code writes;
     * stored rather than assumed so a reader can *check* it, and refuse to render
     * dates against an input that did not produce them.
     */
    scheduleInputSha256: text('schedule_input_sha256'),
    /**
     * Which scheduling algorithm produced the saved dates.
     *
     * A header column rather than a field of the schedule body, and read by the
     * comparison: two sides with byte-identical inputs and different dates are
     * exactly what a `schedule()` semantics change produces, and they must not
     * compare as unchanged.
     */
    schedulerAlgorithmId: text('scheduler_algorithm_id'),
    /** Why there is no schedule, when there is none. Null exactly when there is one. */
    scheduleAbsentReason: text('schedule_absent_reason'),
  },
  (t) => [
    // The list surface: one work package's saved plans, newest first, which is the
    // only order they are ever read in.
    index('saved_plan_work_package_time').on(t.workPackageId, t.createdAt),
    // The schedule side is present as a whole or absent as a whole. Five columns
    // that can disagree are five ways to store "half a schedule", and the reader
    // would have to pick which of them to believe.
    check(
      'saved_plan_schedule_all_or_nothing',
      sql`(
        (${t.scheduleSchemaVersion} IS NULL AND ${t.scheduleBytes} IS NULL
          AND ${t.scheduleSha256} IS NULL AND ${t.scheduleInputSha256} IS NULL
          AND ${t.schedulerAlgorithmId} IS NULL AND ${t.scheduleAbsentReason} IS NOT NULL)
        OR
        (${t.scheduleSchemaVersion} IS NOT NULL AND ${t.scheduleBytes} IS NOT NULL
          AND ${t.scheduleSha256} IS NOT NULL AND ${t.scheduleInputSha256} IS NOT NULL
          AND ${t.schedulerAlgorithmId} IS NOT NULL AND ${t.scheduleAbsentReason} IS NULL)
      )`,
    ),
  ],
);

export type OptimizedScheduleCacheRow = typeof optimizedScheduleCache.$inferSelect;

/**
 * The generation identity, and the sole home of it.
 *
 * Deliberately **not** a pair of columns on {@link workPackage}, and the reason is
 * blue/green rather than tidiness: `SCHEDULER_CONTRACT_VERSION` is bumped while
 * two releases run against one SQLite file, so a single work-package-row pair would
 * let the release computing H1 and the release computing H2 alternately
 * increment one counter and delete each other's rows for ever. Keyed by
 * `(workPackageId, contractVersion)`, each release owns its own row.
 *
 * `cancelEpoch` is cancellation's own counter and not the generation's:
 * cancelling in-flight work must not invalidate a cache the input still
 * satisfies, so the two advance independently.
 */
export const optimizationGeneration = sqliteTable(
  'optimization_generation',
  {
    workPackageId: text('work_package_id')
      .notNull()
      .references(() => workPackage.id, { onDelete: 'cascade' }),
    contractVersion: text('contract_version').notNull(),
    generation: integer('generation').notNull(),
    /** The hash this generation was allocated for; NULL before the first solve. */
    inputHash: text('input_hash'),
    cancelEpoch: integer('cancel_epoch').notNull().default(0),
    admissionState: text('admission_state', { enum: OPTIMIZATION_ADMISSION_STATES })
      .notNull()
      .default('open'),
    updatedAt: integer('updated_at').notNull(),
  },
  (t) => [
    primaryKey({ columns: [t.workPackageId, t.contractVersion] }),
    check(
      'optimization_generation_admission_state',
      sql`${t.admissionState} IN ('open', 'draining')`,
    ),
  ],
);

export type OptimizationGenerationRow = typeof optimizationGeneration.$inferSelect;

/**
 * One reserved solver process, held in SQLite rather than in coordinator memory.
 *
 * The ceilings — 4 processes per work package, 16 globally — are enforced against
 * these rows because blue and green coexist against one database file and two
 * in-memory coordinators would each admit their own sixteen.
 *
 * `budgetMs` belongs to the identity because it belongs to the cache key: with
 * `MAX_LIVE_BUDGETS = 2`, blue and green may legitimately read 60000 and 120000
 * under one contract version, and without the column a 60 s and a 120 s solve
 * for one objective collided as if they were the same work — the plan read's
 * "a live slot or queue entry *for that key*" could not be evaluated at all, and
 * a 120 s child in flight beside a 60 s `failed` marker made the 60 s variant
 * read `retrying` when nothing had retried it. The ceilings themselves are
 * unchanged and still count every unreleased row whatever its budget, because
 * they bound processes rather than keys.
 *
 * `admittedDeadlineAt` is a stored absolute instant rather than a duration read
 * against the reader's own configuration: a coordinator configured at the
 * smaller budget must not reclaim a larger-budget child that is still inside
 * its own deadline.
 */
export const solverSlot = sqliteTable(
  'solver_slot',
  {
    workPackageId: text('work_package_id')
      .notNull()
      .references(() => workPackage.id, { onDelete: 'cascade' }),
    contractVersion: text('contract_version').notNull(),
    generation: integer('generation').notNull(),
    objective: text('objective', { enum: SOLVER_OBJECTIVES }).notNull(),
    budgetMs: integer('budget_ms').notNull(),
    ownerId: text('owner_id').notNull(),
    /** Freshly minted 128-bit token, so a reclaimed owner's late write is fenced. */
    attemptToken: text('attempt_token').notNull(),
    lifecycle: text('lifecycle', { enum: SOLVER_SLOT_LIFECYCLES }).notNull(),
    /** NULL while `starting` — see {@link SOLVER_SLOT_LIFECYCLES}. */
    pid: integer('pid'),
    startedAt: integer('started_at').notNull(),
    heartbeatAt: integer('heartbeat_at').notNull(),
    cancelRequestedAt: integer('cancel_requested_at'),
    admittedDeadlineAt: integer('admitted_deadline_at').notNull(),
  },
  (t) => [
    primaryKey({
      columns: [t.workPackageId, t.contractVersion, t.generation, t.objective, t.budgetMs],
    }),
    check('solver_slot_lifecycle', sql`${t.lifecycle} IN ('starting', 'running')`),
    check('solver_slot_objective', sql`${t.objective} IN ('pri', 'time')`),
  ],
);

export type SolverSlotRow = typeof solverSlot.$inferSelect;

/**
 * One waiting solve, keyed **without** generation.
 *
 * A work package therefore holds at most one queued entry per objective per budget
 * per contract version, and a new generation replaces rather than accumulates —
 * that is the primary key's own bound, not a rule the dequeue enforces.
 * `budgetMs` is in the key because an entry that did not name its budget could
 * not tell the dequeue which budget to launch.
 *
 * The dequeue order is `ORDER BY enqueued_at, work_package_id, contract_version,
 * objective, budget_ms`, which is total: `objective` breaks the tie between a
 * work package's two runs enqueued in the same millisecond, and `contract_version`
 * breaks the tie between blue and green enqueuing the same work package and objective
 * in that same millisecond. The index below is that order.
 */
export const solverQueue = sqliteTable(
  'solver_queue',
  {
    workPackageId: text('work_package_id')
      .notNull()
      .references(() => workPackage.id, { onDelete: 'cascade' }),
    contractVersion: text('contract_version').notNull(),
    objective: text('objective', { enum: SOLVER_OBJECTIVES }).notNull(),
    budgetMs: integer('budget_ms').notNull(),
    generation: integer('generation').notNull(),
    /** The `cancelEpoch` this entry was admitted under, so a cancel can fence it. */
    admittedCancelEpoch: integer('admitted_cancel_epoch').notNull(),
    enqueuedAt: integer('enqueued_at').notNull(),
  },
  (t) => [
    primaryKey({ columns: [t.workPackageId, t.contractVersion, t.objective, t.budgetMs] }),
    index('solver_queue_dequeue_order').on(
      t.enqueuedAt,
      t.workPackageId,
      t.contractVersion,
      t.objective,
      t.budgetMs,
    ),
    check('solver_queue_objective', sql`${t.objective} IN ('pri', 'time')`),
  ],
);

export type SolverQueueRow = typeof solverQueue.$inferSelect;
export type SavedPlanRow = typeof savedPlan.$inferSelect;

/**
 * The bytes of one side of a saved plan — the plan input, or the schedule.
 *
 * Its own table rather than two blob columns on the header so that the absent
 * schedule is *an absent row*, and so the two sides can be read separately: a
 * list surface wants fourteen headers and none of the megabytes behind them.
 *
 * **No `UPDATE` ever targets this table.** That is the whole immutability
 * property and it is stated as one line a test can assert, which is what the
 * `keep` decision for people bought: nothing rewrites a written body, ever.
 *
 * The header reference cascades for the same blue/green reason the header's own
 * work package reference does, one hop further along.
 */
export const savedPlanBody = sqliteTable(
  'saved_plan_body',
  {
    savedPlanId: text('saved_plan_id')
      .notNull()
      .references(() => savedPlan.id, { onDelete: 'cascade' }),
    /** `input` or `schedule`. */
    kind: text('kind').notNull(),
    /** The serialized body, exactly as hashed. Never rewritten. */
    bytes: text('bytes').notNull(),
  },
  (t) => [
    primaryKey({ columns: [t.savedPlanId, t.kind] }),
    check('saved_plan_body_kind', sql`${t.kind} IN ('input', 'schedule')`),
  ],
);

export type SavedPlanBodyRow = typeof savedPlanBody.$inferSelect;

/**
 * A named annotation on an absolute calendar date, scoped to one work package.
 *
 * **Not work, and not visible to the scheduler.** The alternative today is a
 * zero-duration work item, which enters the dependency graph, the critical
 * path, capacity and all three of Fast, PRI and Time — the reader gets a mark
 * on the chart and the schedule gets a lie. Nothing under
 * `libs/wbs/domain/domain/src/schedule.ts` reads this table, and slice 5 of
 * `openspec/changes/gantt-calendar-markers/tasks.md` is the structural proof
 * rather than the promise.
 *
 * **`work_package_id` cascades**, for {@link savedPlan}'s stated reason: blue and
 * green share one SQLite file through a swap, and the outgoing release's plain
 * `DELETE FROM workPackage` must not be blocked by a reference it cannot see. A
 * missing cascade here is a 500 for the length of the swap, not untidiness.
 *
 * **The `(work_package_id, date)` index is deliberately not unique.** More than one
 * marker on a day is a real plan — a demo and a deadline can land together —
 * and design.md §5 makes the stacked-chip render carry that case. Uniqueness is
 * the one property of this table nothing else in the change can observe, which
 * is why `calendar-marker.db.test.ts` asserts a second same-date insert
 * directly: a round-trip test passes with the uniqueness in place.
 *
 * **`color` is nullable and null means _automatic_**, derived from the id by
 * `automaticColor` rather than materialised at insert. Materialising would
 * freeze today's palette into storage: a palette change would then have to
 * migrate rows, and a marker whose colour was never chosen would be
 * indistinguishable from one that was. The nullability stops at the repository
 * — every route resolves `row.color ?? automaticColor(row.id)` on the way out,
 * so no client has to know the palette.
 *
 * `date` is `text` holding an `IsoDate` with no time component, matching how the
 * rest of the schema stores one, and is indexed with `work_package_id` because "this
 * work package's markers, by date" is the only read.
 */
export const calendarMarker = sqliteTable(
  'calendar_marker',
  {
    /**
     * A v4 UUID **supplied by the composer**, not by the server — design.md
     * §6.1. The colour is derived from the id, so the id has to exist before
     * the composer can show which colour it is about to save.
     */
    id: text('id').primaryKey(),
    scopeKind: text('scope_kind', {
      enum: ['organization', 'space', 'project', 'work_package'],
    }).notNull(),
    scopeId: text('scope_id').notNull(),
    /** An `IsoDate`, stored as the exact text given. No time component, ever. */
    date: text('date').notNull(),
    name: text('name').notNull(),
    /** `NULL` means automatic — see the type doc. */
    color: text('color'),
    createdAt: integer('created_at').notNull(),
  },
  (t) => [
    // The only read: one work package's markers, by date. Not unique — see the type
    // doc for why a second marker on one date is a supported plan.
    index('calendar_marker_scope_date').on(t.scopeKind, t.scopeId, t.date),
  ],
);

export type CalendarMarkerRow = typeof calendarMarker.$inferSelect;

/**
 * The organization records of `organization-ownership-and-access`, added by
 * `20260927120000_add_organization_records`. Inert until tenancy activation:
 * no route reads them yet, and the migration's comments say why each
 * constraint exists.
 */
export {
  DOMAIN_CLAIM_STATUSES,
  type DomainClaimStatus,
  INVITABLE_ROLES,
  type InvitableRole,
  JOIN_REQUEST_STATUSES,
  type JoinRequestStatus,
  ORGANIZATION_ROLES,
  type OrganizationRole,
} from '@wbs/domain';

/**
 * A verified `(issuer, subject)` and the one local user it proves. The unique
 * index is what refuses mapping a pair to a second user, so accounts are never
 * merged on email alone.
 */
export const externalIdentity = sqliteTable(
  'external_identity',
  {
    id: text('id').primaryKey(),
    userId: text('user_id')
      .notNull()
      .references(() => users.id),
    issuer: text('issuer').notNull(),
    subject: text('subject').notNull(),
    /**
     * Inert since the operator links retired (`wbs-machine-credentials` A18):
     * the person the retired link CLI pinned a fleet credential to. No release
     * reads it; removing the person deletes its rows, the column's only use,
     * until a cleanup change drops it. Added by
     * `20261019130100_add_external_identity_person`, whose `down.sql` refuses
     * while any row is pinned (its message names the retired CLI; delete
     * those rows instead).
     */
    personId: text('person_id').references(() => person.id),
    createdAt: integer('created_at').notNull(),
    ...auditColumnsBesidesCreatedAt(),
  },
  (t) => [
    uniqueIndex('external_identity_issuer_subject').on(t.issuer, t.subject),
    index('external_identity_user').on(t.userId),
    index('external_identity_person').on(t.personId),
  ],
);

export type ExternalIdentityRow = typeof externalIdentity.$inferSelect;

/** The ownership and authorization boundary; `legacy` marks the single pre-tenancy one. */
export const organization = sqliteTable(
  'organization',
  {
    id: text('id').primaryKey(),
    name: text('name').notNull(),
    legacy: integer('legacy', { mode: 'boolean' }).notNull().default(false),
    sharedPeople: integer('shared_people').notNull().default(0),
    createdAt: integer('created_at').notNull(),
    ...auditColumnsBesidesCreatedAt(),
  },
  (t) => [
    uniqueIndex('organization_one_legacy')
      .on(t.legacy)
      .where(sql`${t.legacy} = 1`),
    check('organization_legacy', sql`${t.legacy} IN (0, 1)`),
    check('organization_shared_people', sql`${t.sharedPeople} IN (0, 1)`),
  ],
);

export type OrganizationRow = typeof organization.$inferSelect;

/** Engagement projects own a name within one organization; migration-created projects may have no actor. */
export const project = sqliteTable(
  'project',
  {
    id: text('id').primaryKey().notNull(),
    organizationId: text('organization_id')
      .notNull()
      .references(() => organization.id),
    name: text('name').notNull(),
    revision: integer('revision').notNull().default(0),
    createdAt: integer('created_at').notNull(),
    ...auditColumnsBesidesCreatedAt(),
    spaceId: text('space_id').references((): AnySQLiteColumn => space.id),
    spacePosition: integer('space_position'),
  },
  (t) => [
    check(
      'project_space_position',
      sql`(${t.spaceId} IS NULL AND ${t.spacePosition} IS NULL) OR (${t.spaceId} IS NOT NULL AND typeof(${t.spacePosition}) = 'integer')`,
    ),
    check('project_name', sql`length(${t.name}) > 0`),
    unique().on(t.organizationId, t.name),
    unique().on(t.id, t.organizationId),
  ],
);

/** Current membership, the only organization authority; removal deletes the row. */
export const organizationMembership = sqliteTable(
  'organization_membership',
  {
    organizationId: text('organization_id')
      .notNull()
      .references(() => organization.id),
    userId: text('user_id')
      .notNull()
      .references(() => users.id),
    role: text('role', { enum: ORGANIZATION_ROLES }).notNull(),
    createdAt: integer('created_at').notNull(),
    ...auditColumnsBesidesCreatedAt(),
  },
  (t) => [
    primaryKey({ columns: [t.organizationId, t.userId] }),
    index('organization_membership_user').on(t.userId),
    check(
      'organization_membership_role',
      sql`${t.role} IN ('super_admin', 'admin', 'member', 'viewer')`,
    ),
  ],
);

export type OrganizationMembershipRow = typeof organizationMembership.$inferSelect;

/** An addressed, expiring, revocable, single-use offer; only the token digest is stored. */
export const organizationInvitation = sqliteTable(
  'organization_invitation',
  {
    id: text('id').primaryKey(),
    organizationId: text('organization_id')
      .notNull()
      .references(() => organization.id),
    recipientEmail: text('recipient_email').notNull(),
    /** Outgoing-writer compatibility only; incoming authority reads initialAccess. */
    role: text('role', { enum: INVITABLE_ROLES }).notNull(),
    /** ADR0081: SQL NULL means an outgoing writer omitted the selection, never no initial access. */
    initialAccess: text('initial_access'),
    tokenDigest: text('token_digest').notNull(),
    expiresAt: integer('expires_at').notNull(),
    revokedAt: integer('revoked_at'),
    consumedAt: integer('consumed_at'),
    consumedBy: text('consumed_by').references(() => users.id),
    createdAt: integer('created_at').notNull(),
    ...auditColumnsBesidesCreatedAt(),
  },
  (t) => [
    uniqueIndex('organization_invitation_token_digest').on(t.tokenDigest),
    index('organization_invitation_organization').on(t.organizationId),
    unique('organization_invitation_in_organization').on(t.organizationId, t.id),
    check('organization_invitation_role', sql`${t.role} IN ('admin', 'member', 'viewer')`),
    check('organization_invitation_expiry', sql`${t.expiresAt} > ${t.createdAt}`),
    check(
      'organization_invitation_consumption',
      sql`(${t.consumedAt} IS NULL) = (${t.consumedBy} IS NULL)`,
    ),
  ],
);

export type OrganizationInvitationRow = typeof organizationInvitation.$inferSelect;

/** A request that grants nothing; approval issues one invitation in the same organization. */
export const organizationJoinRequest = sqliteTable(
  'organization_join_request',
  {
    id: text('id').primaryKey(),
    organizationId: text('organization_id')
      .notNull()
      .references(() => organization.id),
    userId: text('user_id')
      .notNull()
      .references(() => users.id),
    email: text('email').notNull(),
    status: text('status', { enum: JOIN_REQUEST_STATUSES }).notNull(),
    resolvedAt: integer('resolved_at'),
    resolvedBy: text('resolved_by').references(() => users.id),
    invitationId: text('invitation_id'),
    createdAt: integer('created_at').notNull(),
    ...auditColumnsBesidesCreatedAt(),
  },
  (t) => [
    check(
      'organization_join_request_status',
      sql`${t.status} IN ('pending', 'approved', 'denied')`,
    ),
    uniqueIndex('organization_join_request_one_pending')
      .on(t.organizationId, t.userId)
      .where(sql`${t.status} = 'pending'`),
    foreignKey({
      columns: [t.organizationId, t.invitationId],
      foreignColumns: [organizationInvitation.organizationId, organizationInvitation.id],
    }),
    check(
      'organization_join_request_resolution',
      sql`(${t.status} = 'pending' AND ${t.resolvedAt} IS NULL AND ${t.resolvedBy} IS NULL AND ${t.invitationId} IS NULL)
        OR (${t.status} = 'approved' AND ${t.resolvedAt} IS NOT NULL AND ${t.resolvedBy} IS NOT NULL AND ${t.invitationId} IS NOT NULL)
        OR (${t.status} = 'denied' AND ${t.resolvedAt} IS NOT NULL AND ${t.resolvedBy} IS NOT NULL AND ${t.invitationId} IS NULL)`,
    ),
  ],
);

export type OrganizationJoinRequestRow = typeof organizationJoinRequest.$inferSelect;

/**
 * One organization's claim on one exact domain. The partial unique index on
 * `verified` and `suspended` rows is the single owner; pending claims reserve
 * nothing.
 */
export const organizationDomainClaim = sqliteTable(
  'organization_domain_claim',
  {
    id: text('id').primaryKey(),
    organizationId: text('organization_id')
      .notNull()
      .references(() => organization.id),
    domain: text('domain').notNull(),
    status: text('status', { enum: DOMAIN_CLAIM_STATUSES }).notNull(),
    challengeDigest: text('challenge_digest'),
    challengeExpiresAt: integer('challenge_expires_at'),
    proofDigest: text('proof_digest'),
    previousProofDigest: text('previous_proof_digest'),
    previousProofValidUntil: integer('previous_proof_valid_until'),
    lastSuccessAt: integer('last_success_at'),
    lastCheckedAt: integer('last_checked_at'),
    createdAt: integer('created_at').notNull(),
    ...auditColumnsBesidesCreatedAt(),
  },
  (t) => [
    uniqueIndex('organization_domain_claim_per_organization').on(t.organizationId, t.domain),
    uniqueIndex('organization_domain_claim_owner')
      .on(t.domain)
      .where(sql`${t.status} IN ('verified', 'suspended')`),
    check(
      'organization_domain_claim_status',
      sql`${t.status} IN ('pending', 'verified', 'suspended')`,
    ),
    check(
      'organization_domain_claim_challenge',
      sql`(${t.challengeDigest} IS NULL) = (${t.challengeExpiresAt} IS NULL)`,
    ),
    check(
      'organization_domain_claim_previous_proof',
      sql`(${t.previousProofDigest} IS NULL) = (${t.previousProofValidUntil} IS NULL)`,
    ),
    check(
      'organization_domain_claim_owned_proof',
      sql`${t.status} = 'pending' OR (${t.lastSuccessAt} IS NOT NULL AND (${t.proofDigest} IS NOT NULL OR ${t.previousProofDigest} IS NOT NULL))`,
    ),
  ],
);

export type OrganizationDomainClaimRow = typeof organizationDomainClaim.$inferSelect;

/**
 * Which organization owns each root resource, one side table per root, added
 * by `20260927130000_add_organization_ownership`. A missing row is an unmapped
 * root; catalog tables carry the organization-scoped display name the global
 * name indexes cannot. The migration's comments say why each shape exists.
 */
export const personOrganization = sqliteTable(
  'person_organization',
  {
    resourceId: text('resource_id')
      .primaryKey()
      .references(() => person.id, { onDelete: 'cascade' }),
    organizationId: text('organization_id')
      .notNull()
      .references(() => organization.id),
    name: text('name').notNull(),
  },
  (t) => [uniqueIndex('person_organization_name').on(t.organizationId, t.name)],
);

export const serviceTeamOrganization = sqliteTable(
  'service_team_organization',
  {
    resourceId: text('resource_id')
      .primaryKey()
      .references(() => serviceTeam.id, { onDelete: 'cascade' }),
    organizationId: text('organization_id')
      .notNull()
      .references(() => organization.id),
    name: text('name').notNull(),
  },
  (t) => [uniqueIndex('service_team_organization_name').on(t.organizationId, t.name)],
);

export const resourceOrganization = sqliteTable(
  'resource_organization',
  {
    resourceId: text('resource_id')
      .primaryKey()
      .references(() => resource.id, { onDelete: 'cascade' }),
    organizationId: text('organization_id')
      .notNull()
      .references(() => organization.id),
    name: text('name').notNull(),
  },
  (t) => [uniqueIndex('resource_organization_name').on(t.organizationId, t.name)],
);

export const serviceOrganization = sqliteTable(
  'service_organization',
  {
    resourceId: text('resource_id')
      .primaryKey()
      .references(() => service.id, { onDelete: 'cascade' }),
    organizationId: text('organization_id')
      .notNull()
      .references(() => organization.id),
    name: text('name').notNull(),
  },
  (t) => [uniqueIndex('service_organization_name').on(t.organizationId, t.name)],
);

export const tagOrganization = sqliteTable(
  'tag_organization',
  {
    resourceId: text('resource_id')
      .primaryKey()
      .references(() => tag.id, { onDelete: 'cascade' }),
    organizationId: text('organization_id')
      .notNull()
      .references(() => organization.id),
    name: text('name').notNull(),
  },
  (t) => [uniqueIndex('tag_organization_name').on(t.organizationId, t.name)],
);

export const workItemTypeOrganization = sqliteTable(
  'work_item_type_organization',
  {
    resourceId: text('resource_id')
      .primaryKey()
      .references(() => workItemType.id, { onDelete: 'cascade' }),
    organizationId: text('organization_id')
      .notNull()
      .references(() => organization.id),
    name: text('name').notNull(),
  },
  (t) => [uniqueIndex('work_item_type_organization_name').on(t.organizationId, t.name)],
);

export const externalSystemOrganization = sqliteTable(
  'external_system_organization',
  {
    resourceId: text('resource_id')
      .primaryKey()
      .references(() => externalSystem.id, { onDelete: 'cascade' }),
    organizationId: text('organization_id')
      .notNull()
      .references(() => organization.id),
    name: text('name').notNull(),
  },
  (t) => [uniqueIndex('external_system_organization_name').on(t.organizationId, t.name)],
);

/** Persisted address code; migration triggers allocate legacy writes and synchronize ownership. */
export const workPackageAbbreviation = sqliteTable(
  'work_package_abbreviation',
  {
    workPackageId: text('work_package_id')
      .primaryKey()
      .references(() => workPackage.id, { onDelete: 'cascade' }),
    namespace: text('namespace').notNull(),
    abbreviation: text('abbreviation').notNull(),
  },
  (t) => [
    uniqueIndex('work_package_abbreviation_namespace_code').on(t.namespace, t.abbreviation),
    index('work_package_abbreviation_code').on(t.abbreviation),
    check('work_package_abbreviation_grammar', workPackageAbbreviationGrammar(t.abbreviation)),
  ],
);

/** Global monotonic legacy allocation ordinal; 26^5 is the exhausted sentinel. */
export const workPackageAbbreviationCounter = sqliteTable(
  'work_package_abbreviation_counter',
  {
    singleton: integer('singleton').primaryKey().notNull(),
    next: integer('next').notNull(),
  },
  (t) => [
    check('work_package_abbreviation_counter_singleton', sql`${t.singleton} = 1`),
    check(
      'work_package_abbreviation_counter_range',
      sql`typeof(${t.next}) = 'integer' AND ${t.next} BETWEEN 0 AND 11881376`,
    ),
  ],
);

export const workPackageOrganization = sqliteTable(
  'work_package_organization',
  {
    resourceId: text('resource_id')
      .primaryKey()
      .references(() => workPackage.id, { onDelete: 'cascade' }),
    organizationId: text('organization_id')
      .notNull()
      .references(() => organization.id),
  },
  (t) => [
    index('work_package_organization_organization').on(t.organizationId),
    // The parent of `work_package_solution`'s composite reference; see
    // `20260928010000_add_work_package_solution`.
    uniqueIndex('work_package_organization_resource_organization').on(
      t.resourceId,
      t.organizationId,
    ),
  ],
);

/**
 * A solution reference written after activation, unique within its
 * organization rather than across the deployment; see
 * `20260928010000_add_work_package_solution`. The composite reference holds
 * `organization_id` equal to the work package's owner. A work package holds this row or
 * the legacy `workPackage.solution_slug` pair, never both.
 */
export const workPackageSolution = sqliteTable(
  'work_package_solution',
  {
    workPackageId: text('work_package_id')
      .primaryKey()
      .notNull()
      .references(() => workPackage.id, { onDelete: 'cascade' }),
    organizationId: text('organization_id').notNull(),
    slug: text('slug').notNull(),
    url: text('url').notNull(),
  },
  (t) => [
    foreignKey({
      columns: [t.workPackageId, t.organizationId],
      foreignColumns: [workPackageOrganization.resourceId, workPackageOrganization.organizationId],
    }).onDelete('cascade'),
    uniqueIndex('work_package_solution_organization_slug').on(t.organizationId, t.slug),
    check('work_package_solution_slug', sql`length(${t.slug}) > 0`),
    check('work_package_solution_url', sql`length(${t.url}) > 0`),
  ],
);

/** Shared single-use delegation ledger, keyed across every be-01 process. */
export const delegationUse = sqliteTable(
  'delegation_use',
  {
    issuer: text('issuer').notNull(),
    jti: text('jti').notNull(),
    expiresAt: integer('expires_at').notNull(),
  },
  (t) => [
    primaryKey({ columns: [t.issuer, t.jti] }),
    index('delegation_use_expires_at').on(t.expiresAt),
  ],
);

/** Monotonic revocations of exact verified browser access credentials. */
export const browserCredentialRevocations = sqliteTable(
  'browser_credential_revocations',
  {
    kind: text('kind').notNull(),
    userId: text('user_id').notNull(),
    credentialDigest: text('credential_digest').notNull(),
    expiresAt: integer('expires_at').notNull(),
    revokedAt: integer('revoked_at').notNull(),
  },
  (t) => [primaryKey({ columns: [t.kind, t.userId, t.credentialDigest] })],
);

export const savedPlanOrganization = sqliteTable(
  'saved_plan_organization',
  {
    resourceId: text('resource_id')
      .primaryKey()
      .references(() => savedPlan.id, { onDelete: 'cascade' }),
    organizationId: text('organization_id')
      .notNull()
      .references(() => organization.id),
  },
  (t) => [index('saved_plan_organization_organization').on(t.organizationId)],
);

/**
 * One audited act per row, written in the act's own transaction; see
 * `20260927220000_add_organization_audit`. `subject_id` references nothing
 * so the record outlives its subject. `20261012090200_widen_organization_audit`
 * widened the vocabulary for enterprise SSO and made the table append-only
 * through triggers, which this declaration cannot express;
 * `20261022110000_widen_organization_audit_machine_credentials` added the
 * machine-credential and trusted-issuer acts;
 * `20261022130100_widen_organization_audit_organization_limits` the
 * operator's limits changes; and
 * `20261022140100_widen_organization_audit_compute_providers` the compute
 * provider acts; `20261026130000_widen_organization_audit_machine_tokens`
 * machine grant issuance, with the two partial unique indexes its targeted
 * insert names (`MachineTokenAuditRepository`);
 * `20261028100100_widen_organization_audit_agent_pools` the agent pool acts,
 * recreating those two indexes after its rebuild; and
 * `20261101100000_widen_organization_audit_directory_capacity` the
 * directory capacity changes, recreating the same two indexes;
 * `20261102130000_widen_organization_audit_access` adds access grants/groups and
 * aggregate membership removals while preserving current work package vocabulary and all indexes.
 * `20261110110100_widen_organization_audit_projects` adds engagement project acts and kind.
 */
export const organizationAudit = sqliteTable(
  'organization_audit',
  {
    id: text('id').primaryKey(),
    organizationId: text('organization_id')
      .notNull()
      .references(() => organization.id),
    actorId: text('actor_id').notNull(),
    action: text('action').notNull(),
    subjectKind: text('subject_kind').notNull(),
    subjectId: text('subject_id').notNull(),
    detail: text('detail').notNull(),
    createdAt: integer('created_at').notNull(),
  },
  (t) => [
    check(
      'organization_audit_action',
      sql`${t.action} IN ('restricted_work_package_recovery', 'project_created', 'project_renamed', 'project_deleted', 'work_package_moved', 'sso_connection_created', 'sso_connection_updated', 'sso_connection_deleted', 'sso_connection_proven', 'sso_enforcement_changed', 'provisioning_token_issued', 'provisioning_token_rotated', 'provisioning_token_revoked', 'scim_user_provisioned', 'scim_user_updated', 'scim_user_deprovisioned', 'pending_membership_activated', 'session_policy_changed', 'machine_credential_created', 'machine_credential_rotated', 'machine_credential_revoked', 'trusted_issuer_registered', 'trusted_issuer_removed', 'organization_limits_changed', 'compute_provider_registered', 'compute_provider_updated', 'compute_provider_removed', 'machine_token_issued', 'machine_token_issued_overflow', 'agent_pool_created', 'agent_pool_revoked', 'agent_pool_rekeyed', 'directory_capacity_changed', 'access_granted', 'access_revoked', 'access_group_created', 'access_group_renamed', 'access_group_deleted', 'access_group_member_added', 'access_group_member_removed', 'organization_member_removed')`,
    ),
    check(
      'organization_audit_subject_kind',
      sql`${t.subjectKind} IN ('work_package', 'project', 'sso_connection', 'provisioning_token', 'scim_user', 'session_policy', 'machine_credential', 'trusted_issuer', 'organization_limits', 'compute_provider', 'agent_pool', 'resource', 'access_grant', 'access_group', 'organization_member')`,
    ),
    index('organization_audit_organization_created').on(t.organizationId, t.createdAt),
    uniqueIndex('organization_audit_machine_token_issued_run')
      .on(
        sql`json_extract(${t.detail}, '$.credentialId')`,
        sql`${t.createdAt} / 86400000`,
        sql`coalesce(json_extract(${t.detail}, '$.runId'), '')`,
      )
      .where(sql`${t.action} = 'machine_token_issued'`),
    uniqueIndex('organization_audit_machine_token_issued_overflow_day')
      .on(sql`json_extract(${t.detail}, '$.credentialId')`, sql`${t.createdAt} / 86400000`)
      .where(sql`${t.action} = 'machine_token_issued_overflow'`),
  ],
);

/** Immutable per-pair routing; seeded legacy pairs never move and this release admits no extension pairs. */
export const organizationAuditVocabulary = sqliteTable(
  'organization_audit_vocabulary',
  {
    action: text('action').notNull(),
    subjectKind: text('subject_kind').notNull(),
    storage: text('storage', { enum: ['legacy', 'extension'] }).notNull(),
  },
  (t) => [
    primaryKey({ columns: [t.action, t.subjectKind] }),
    check(
      'organization_audit_vocabulary_action',
      sql`typeof(${t.action}) = 'text' AND length(${t.action}) > 0`,
    ),
    check(
      'organization_audit_vocabulary_kind',
      sql`typeof(${t.subjectKind}) = 'text' AND length(${t.subjectKind}) > 0`,
    ),
    check('organization_audit_vocabulary_storage', sql`${t.storage} IN ('legacy','extension')`),
  ],
);

/** Append-only future evidence; triggers enforce admission, identity uniqueness and immutable rows. */
export const organizationAuditExtension = sqliteTable(
  'organization_audit_extension',
  {
    id: text('id').primaryKey(),
    organizationId: text('organization_id')
      .notNull()
      .references(() => organization.id),
    actorId: text('actor_id').notNull(),
    action: text('action').notNull(),
    subjectKind: text('subject_kind').notNull(),
    subjectId: text('subject_id').notNull(),
    detail: text('detail').notNull(),
    createdAt: integer('created_at').notNull(),
  },
  (t) => [
    index('organization_audit_extension_organization_created').on(t.organizationId, t.createdAt),
  ],
);

/** Ordered by the reader; the additive audit migration unifies legacy and extension evidence. */
export const organizationAuditEntries = sqliteView('organization_audit_entries', {
  id: text('id').notNull(),
  organizationId: text('organization_id').notNull(),
  actorId: text('actor_id').notNull(),
  action: text('action').notNull(),
  subjectKind: text('subject_kind').notNull(),
  subjectId: text('subject_id').notNull(),
  detail: text('detail').notNull(),
  createdAt: integer('created_at').notNull(),
}).existing();

/**
 * One Auth0 enterprise connection on one verified domain claim; see
 * `20261012090000_add_enterprise_sso_records`. At most one proven record
 * names an Auth0 connection, and only a proven record is enforced.
 */
export const organizationSsoConnection = sqliteTable(
  'organization_sso_connection',
  {
    id: text('id').primaryKey(),
    organizationId: text('organization_id')
      .notNull()
      .references(() => organization.id),
    domainClaimId: text('domain_claim_id')
      .notNull()
      .references(() => organizationDomainClaim.id),
    auth0Connection: text('auth0_connection').notNull(),
    strategy: text('strategy', { enum: ['samlp', 'oidc'] }).notNull(),
    loginSlug: text('login_slug').notNull(),
    enforced: integer('enforced').notNull().default(0),
    provenAt: integer('proven_at'),
    provenBy: text('proven_by').references(() => users.id),
    lastPrefixMismatchAt: integer('last_prefix_mismatch_at'),
    createdAt: integer('created_at').notNull(),
    ...auditColumnsBesidesCreatedAt(),
  },
  (t) => [
    uniqueIndex('organization_sso_connection_claim').on(t.domainClaimId),
    uniqueIndex('organization_sso_connection_slug').on(t.loginSlug),
    uniqueIndex('organization_sso_connection_proven')
      .on(t.auth0Connection)
      .where(sql`${t.provenAt} IS NOT NULL`),
    index('organization_sso_connection_organization').on(t.organizationId),
    check('organization_sso_connection_strategy', sql`${t.strategy} IN ('samlp', 'oidc')`),
    check('organization_sso_connection_enforced', sql`${t.enforced} IN (0, 1)`),
    check(
      'organization_sso_connection_proof',
      sql`(${t.provenAt} IS NULL) = (${t.provenBy} IS NULL)`,
    ),
    check(
      'organization_sso_connection_enforced_proven',
      sql`${t.enforced} = 0 OR ${t.provenAt} IS NOT NULL`,
    ),
  ],
);

export type OrganizationSsoConnectionRow = typeof organizationSsoConnection.$inferSelect;

/** One provisioning token of one organization, stored only as its SHA-256 digest. */
export const organizationScimToken = sqliteTable(
  'organization_scim_token',
  {
    id: text('id').primaryKey(),
    organizationId: text('organization_id')
      .notNull()
      .references(() => organization.id),
    digest: text('digest').notNull(),
    expiresAt: integer('expires_at'),
    revokedAt: integer('revoked_at'),
    createdAt: integer('created_at').notNull(),
    ...auditColumnsBesidesCreatedAt(),
  },
  (t) => [
    uniqueIndex('organization_scim_token_digest').on(t.digest),
    index('organization_scim_token_organization').on(t.organizationId),
  ],
);

export type OrganizationScimTokenRow = typeof organizationScimToken.$inferSelect;

/** Where a machine credential's proof comes from (`wbs-machine-credentials` A3, A8, A21). */
export const MACHINE_CREDENTIAL_SOURCES = ['api_key', 'oidc', 'mcp_consent'] as const;

/**
 * An OIDC issuer one organization trusts for its headless machines
 * (`wbs-machine-credentials` A16): `jwks_uri` is the one discovered at
 * registration. Added by `20261022100000_add_machine_credential`.
 */
export const organizationTrustedIssuer = sqliteTable(
  'organization_trusted_issuer',
  {
    id: text('id').primaryKey(),
    organizationId: text('organization_id')
      .notNull()
      .references(() => organization.id),
    issuer: text('issuer').notNull(),
    jwksUri: text('jwks_uri').notNull(),
    /**
     * The audience every token of this registration must carry (A25), named
     * `default_audience` since slice 1; required by triggers.
     */
    defaultAudience: text('default_audience'),
    ssoConnectionId: text('sso_connection_id').references(() => organizationSsoConnection.id),
    createdAt: integer('created_at').notNull(),
    ...auditColumnsBesidesCreatedAt(),
  },
  (t) => [
    uniqueIndex('organization_trusted_issuer_issuer').on(t.organizationId, t.issuer),
    index('organization_trusted_issuer_by_issuer').on(t.issuer),
    // A25: one `(issuer, audience)` across the deployment; the audience is
    // required by `20261022120000_scope_trusted_issuer_audience`'s triggers.
    uniqueIndex('organization_trusted_issuer_audience').on(t.issuer, t.defaultAudience),
  ],
);

/**
 * One **Machine credential** (`wbs-machine-credentials` A9): an organization's
 * record pinned to one person, recording the account that issued it. Which of
 * the pair, trusted issuer and family columns are set is fixed by `source`
 * (the migration's `machine_credential_source_columns` CHECK). The id is a
 * lowercase UUID because an API key carries it in the clear (A22), held to
 * that shape by `20261022110100_check_machine_credential_id`'s triggers. Added
 * by `20261022100000_add_machine_credential`, whose `down.sql` refuses while
 * any row exists. `agent_pool_id` names the {@link agentPool} that issued it
 * (`20261028100000_add_agent_pool`), null for a credential issued alone.
 */
export const machineCredential = sqliteTable(
  'machine_credential',
  {
    id: text('id').primaryKey(),
    organizationId: text('organization_id')
      .notNull()
      .references(() => organization.id),
    personId: text('person_id')
      .notNull()
      .references(() => person.id),
    issuedBy: text('issued_by')
      .notNull()
      .references(() => users.id),
    source: text('source', { enum: MACHINE_CREDENTIAL_SOURCES }).notNull(),
    name: text('name').notNull(),
    issuer: text('issuer'),
    subject: text('subject'),
    audience: text('audience'),
    trustedIssuerId: text('trusted_issuer_id').references(() => organizationTrustedIssuer.id),
    mcpFamilyId: text('mcp_family_id'),
    /** Written at most once a minute per credential (A13); never audited. */
    lastUsedAt: integer('last_used_at'),
    revokedAt: integer('revoked_at'),
    createdAt: integer('created_at').notNull(),
    ...auditColumnsBesidesCreatedAt(),
    agentPoolId: text('agent_pool_id').references((): AnySQLiteColumn => agentPool.id),
  },
  (t) => [
    // One subject per trusted issuer row (A25,
    // `20261022120000_scope_trusted_issuer_audience`), replacing the
    // deployment-wide `(issuer, subject)` pair.
    uniqueIndex('machine_credential_trusted_subject')
      .on(t.trustedIssuerId, t.subject)
      .where(sql`${t.source} = 'oidc'`),
    uniqueIndex('machine_credential_family')
      .on(t.mcpFamilyId)
      .where(sql`${t.mcpFamilyId} IS NOT NULL`),
    uniqueIndex('machine_credential_live_name')
      .on(t.organizationId, t.name)
      .where(sql`${t.revokedAt} IS NULL`),
    index('machine_credential_organization').on(t.organizationId),
    index('machine_credential_person').on(t.personId),
    index('machine_credential_agent_pool').on(t.agentPoolId),
  ],
);

/**
 * One **Agent pool** (`wbs-mcp-agent-surface` M7): the act that made `size`
 * agent persons and one API key each, fixed after creation. `expires_at` is
 * judged for every pool credential at admission; `revoked_at` is set once,
 * when the pool is revoked as a unit, and frees the name. Added by
 * `20261028100000_add_agent_pool`, whose `down.sql` refuses while any row
 * exists.
 */
export const agentPool = sqliteTable(
  'agent_pool',
  {
    id: text('id').primaryKey(),
    organizationId: text('organization_id')
      .notNull()
      .references(() => organization.id),
    name: text('name').notNull(),
    size: integer('size').notNull(),
    expiresAt: integer('expires_at'),
    revokedAt: integer('revoked_at'),
    createdAt: integer('created_at').notNull(),
    ...auditColumnsBesidesCreatedAt(),
  },
  (t) => [
    uniqueIndex('agent_pool_live_name')
      .on(t.organizationId, t.name)
      .where(sql`${t.revokedAt} IS NULL`),
    index('agent_pool_organization').on(t.organizationId),
  ],
);

export type AgentPoolRow = typeof agentPool.$inferSelect;

export type MachineCredentialRow = typeof machineCredential.$inferSelect;

/**
 * Only the SHA-256 digest of one API-key secret of a machine credential; a
 * rotation holds two, the older with its `expires_at` (A11, A15). Read only
 * through `credential_id` (A22): nothing looks a digest up.
 */
export const machineCredentialSecret = sqliteTable(
  'machine_credential_secret',
  {
    id: text('id').primaryKey(),
    credentialId: text('credential_id')
      .notNull()
      .references(() => machineCredential.id),
    digest: text('digest').notNull(),
    expiresAt: integer('expires_at'),
    createdAt: integer('created_at').notNull(),
    ...auditColumnsBesidesCreatedAt(),
  },
  (t) => [index('machine_credential_secret_credential').on(t.credentialId)],
);

/**
 * One SCIM `User` of one organization. Active and unbound is a pending
 * membership; the local user and the upstream pair are bound together.
 */
export const organizationScimUser = sqliteTable(
  'organization_scim_user',
  {
    id: text('id').primaryKey(),
    organizationId: text('organization_id')
      .notNull()
      .references(() => organization.id),
    userName: text('user_name').notNull(),
    externalId: text('external_id'),
    active: integer('active').notNull(),
    userId: text('user_id').references(() => users.id),
    issuer: text('issuer'),
    subject: text('subject'),
    createdAt: integer('created_at').notNull(),
    ...auditColumnsBesidesCreatedAt(),
  },
  (t) => [
    uniqueIndex('organization_scim_user_name').on(t.organizationId, t.userName),
    uniqueIndex('organization_scim_user_bound')
      .on(t.organizationId, t.userId)
      .where(sql`${t.userId} IS NOT NULL`),
    check('organization_scim_user_active', sql`${t.active} IN (0, 1)`),
    check(
      'organization_scim_user_binding',
      sql`(${t.userId} IS NULL) = (${t.issuer} IS NULL) AND (${t.issuer} IS NULL) = (${t.subject} IS NULL)`,
    ),
  ],
);

export type OrganizationScimUserRow = typeof organizationScimUser.$inferSelect;

/** An organization's session bounds in seconds; a missing row is no policy. */
export const organizationSessionPolicy = sqliteTable(
  'organization_session_policy',
  {
    organizationId: text('organization_id')
      .primaryKey()
      .references(() => organization.id),
    maxSessionSeconds: integer('max_session_seconds'),
    reauthenticateAfterSeconds: integer('reauthenticate_after_seconds'),
    createdAt: integer('created_at').notNull(),
    ...auditColumnsBesidesCreatedAt(),
  },
  (t) => [
    check(
      'organization_session_policy_bound',
      sql`${t.maxSessionSeconds} IS NOT NULL OR ${t.reauthenticateAfterSeconds} IS NOT NULL`,
    ),
  ],
);

export type OrganizationSessionPolicyRow = typeof organizationSessionPolicy.$inferSelect;

/**
 * An organization's own caps (`wbs-organization-limits` L6); a missing row is
 * the deployment default, never "no cap". Every cap is an integer from 0 to
 * 1,000,000 and a row holds all three. Added by
 * `20261022130000_add_organization_limits`, whose `down.sql` refuses while any
 * row exists.
 */
export const organizationLimits = sqliteTable(
  'organization_limits',
  {
    organizationId: text('organization_id')
      .primaryKey()
      .references(() => organization.id),
    maxAgentPersons: integer('max_agent_persons').notNull(),
    maxConcurrentClaims: integer('max_concurrent_claims').notNull(),
    maxCapacityUnitsPerResource: integer('max_capacity_units_per_resource').notNull(),
    createdAt: integer('created_at').notNull(),
    ...auditColumnsBesidesCreatedAt(),
  },
  (t) => [
    check(
      'organization_limits_max_agent_persons',
      sql`typeof(${t.maxAgentPersons}) = 'integer' AND ${t.maxAgentPersons} BETWEEN 0 AND 1000000`,
    ),
    check(
      'organization_limits_max_concurrent_claims',
      sql`typeof(${t.maxConcurrentClaims}) = 'integer' AND ${t.maxConcurrentClaims} BETWEEN 0 AND 1000000`,
    ),
    check(
      'organization_limits_max_capacity_units_per_resource',
      sql`typeof(${t.maxCapacityUnitsPerResource}) = 'integer' AND ${t.maxCapacityUnitsPerResource} BETWEEN 0 AND 1000000`,
    ),
  ],
);

/**
 * One switch of an organization between isolated and shared people, written
 * with the switch; see `20261011200000_add_shared_people_audit`. `actor_id`
 * references nothing so the record outlives the account.
 */
export const sharedPeopleAudit = sqliteTable(
  'shared_people_audit',
  {
    id: text('id').primaryKey(),
    organizationId: text('organization_id')
      .notNull()
      .references(() => organization.id),
    actorId: text('actor_id').notNull(),
    sharedPeople: integer('shared_people').notNull(),
    createdAt: integer('created_at').notNull(),
  },
  (t) => [
    check('shared_people_audit_shared_people', sql`${t.sharedPeople} IN (0, 1)`),
    index('shared_people_audit_organization_created').on(t.organizationId, t.createdAt),
  ],
);

/**
 * An organization's named, ordered lens over its work packages; see
 * `20260929100000_add_spaces` and ADR 0033. `(id, organization_id)` is unique
 * so membership can reference the pair.
 */
export const space = sqliteTable(
  'space',
  {
    id: text('id').primaryKey(),
    organizationId: text('organization_id')
      .notNull()
      .references(() => organization.id),
    name: text('name').notNull(),
    revision: integer('revision').notNull(),
    createdAt: integer('created_at').notNull(),
    updatedAt: integer('updated_at'),
    createdBy: text('created_by')
      .notNull()
      .references(() => users.id),
  },
  (t) => [
    uniqueIndex('space_organization_name').on(t.organizationId, t.name),
    uniqueIndex('space_id_organization').on(t.id, t.organizationId),
    check('space_name', sql`length(${t.name}) > 0`),
  ],
);

/**
 * One ranked work package's place in its organization's work package rank. The
 * composite reference carries `organization_id`, so a rank across
 * organizations has no parent; see `20260929180000_add_work_package_rank`.
 * Positions tie legally (ADR 0016); ties order by work package id.
 */
export const workPackageRank = sqliteTable(
  'work_package_rank',
  {
    workPackageId: text('work_package_id').primaryKey(),
    organizationId: text('organization_id').notNull(),
    position: integer('position').notNull(),
    createdAt: integer('created_at').notNull(),
    updatedAt: integer('updated_at'),
    createdBy: text('created_by')
      .notNull()
      .references(() => users.id),
  },
  (t) => [
    foreignKey({
      columns: [t.workPackageId, t.organizationId],
      foreignColumns: [workPackageOrganization.resourceId, workPackageOrganization.organizationId],
    }).onDelete('cascade'),
    index('work_package_rank_order').on(t.organizationId, t.position, t.workPackageId),
  ],
);

/**
 * Direct step blockage (ADR 0053), keyed like progress but stored independently.
 * The additive migration's insert/update triggers enforce shared work package and
 * leaf ownership. Work-item deletion cascades for old-writer compatibility;
 * step deletion is restrictive until the command accounts for these facts.
 */
export const stepBlockage = sqliteTable(
  'step_blockage',
  {
    workItemId: text('work_item_id')
      .notNull()
      .references(() => workItem.id, { onDelete: 'cascade' }),
    stepId: text('step_id')
      .notNull()
      .references(() => step.id),
    blockedAt: integer('blocked_at').notNull(),
    ...auditColumns(),
  },
  (columns) => [
    primaryKey({ columns: [columns.workItemId, columns.stepId] }),
    index('step_blockage_by_step').on(columns.stepId),
    check(
      'step_blockage_time',
      sql`typeof(${columns.blockedAt}) = 'integer' AND ${columns.blockedAt} BETWEEN -9007199254740991 AND 9007199254740991`,
    ),
  ],
);

/** One restore intent's immutable backup binding; survives approval retries and actor removal. */
export const sharedPeopleRestoreOperation = sqliteTable(
  'shared_people_restore_operation',
  {
    id: text('id').primaryKey(),
    backupDigest: text('backup_digest').notNull(),
    createdAt: integer('created_at').notNull(),
  },
  (t) => [
    uniqueIndex('shared_people_restore_operation_digest').on(t.id, t.backupDigest),
    check('shared_people_restore_operation_id', sql`length(${t.id}) > 0`),
    check(
      'shared_people_restore_operation_digest',
      sql`length(${t.backupDigest}) = 64 AND ${t.backupDigest} NOT GLOB '*[^a-f0-9]*'`,
    ),
  ],
);

/** Personal organization consent. Actor IDs intentionally outlive deleted accounts. */
export const sharedPeopleRestoreApproval = sqliteTable(
  'shared_people_restore_approval',
  {
    id: text('id').primaryKey(),
    operationId: text('operation_id')
      .notNull()
      .references(() => sharedPeopleRestoreOperation.id),
    organizationId: text('organization_id')
      .notNull()
      .references(() => organization.id),
    actorId: text('actor_id').notNull(),
    createdAt: integer('created_at').notNull(),
  },
  (t) => [
    uniqueIndex('shared_people_restore_approval_binding').on(t.id, t.operationId, t.organizationId),
    uniqueIndex('shared_people_restore_approval_operation_organization').on(
      t.operationId,
      t.organizationId,
    ),
  ],
);

/** Immutable completion and original backup binding; retry reads these persisted counts. */
export const sharedPeopleRestoreReceipt = sqliteTable(
  'shared_people_restore_receipt',
  {
    operationId: text('operation_id').primaryKey().notNull(),
    backupDigest: text('backup_digest').notNull(),
    completedAt: integer('completed_at').notNull(),
    organizations: integer('organizations').notNull(),
    ranks: integer('ranks').notNull(),
    modeChanges: integer('mode_changes').notNull(),
    events: integer('events').notNull(),
  },
  (t) => [
    foreignKey({
      columns: [t.operationId, t.backupDigest],
      foreignColumns: [sharedPeopleRestoreOperation.id, sharedPeopleRestoreOperation.backupDigest],
    }),
    check('shared_people_restore_receipt_time', sql`typeof(${t.completedAt}) = 'integer'`),
    check(
      'shared_people_restore_receipt_organizations',
      sql`typeof(${t.organizations}) = 'integer' AND ${t.organizations} >= 0`,
    ),
    check(
      'shared_people_restore_receipt_ranks',
      sql`typeof(${t.ranks}) = 'integer' AND ${t.ranks} >= 0`,
    ),
    check(
      'shared_people_restore_receipt_modes',
      sql`typeof(${t.modeChanges}) = 'integer' AND ${t.modeChanges} >= 0`,
    ),
    check(
      'shared_people_restore_receipt_events',
      sql`typeof(${t.events}) = 'integer' AND ${t.events} >= 0`,
    ),
  ],
);

/** Exact personally issued approval set consumed by one completed restore operation. */
export const sharedPeopleRestoreConsumption = sqliteTable(
  'shared_people_restore_consumption',
  {
    approvalId: text('approval_id').primaryKey().notNull(),
    operationId: text('operation_id')
      .notNull()
      .references(() => sharedPeopleRestoreReceipt.operationId),
    organizationId: text('organization_id').notNull(),
  },
  (t) => [
    foreignKey({
      columns: [t.approvalId, t.operationId, t.organizationId],
      foreignColumns: [
        sharedPeopleRestoreApproval.id,
        sharedPeopleRestoreApproval.operationId,
        sharedPeopleRestoreApproval.organizationId,
      ],
    }),
    uniqueIndex('shared_people_restore_consumption_organization').on(
      t.operationId,
      t.organizationId,
    ),
  ],
);

/** Sparse authored node maximum parallelism; SQL triggers enforce leaf and work package ownership. */
export const stepParallel = sqliteTable(
  'step_parallel',
  {
    workItemId: text('work_item_id')
      .notNull()
      .references(() => workItem.id, { onDelete: 'cascade' }),
    stepId: text('step_id')
      .notNull()
      .references(() => step.id),
    maxParallel: integer('max_parallel').notNull(),
    ...auditColumns(),
  },
  (columns) => [
    primaryKey({ columns: [columns.workItemId, columns.stepId] }),
    index('step_parallel_by_step').on(columns.stepId),
    check(
      'step_parallel_range',
      sql`typeof(${columns.maxParallel}) = 'integer' AND ${columns.maxParallel} BETWEEN 1 AND 1000`,
    ),
  ],
);

/** Permanent receiver installation witness; only its explicit migration creates the singleton. */
export const runtimeLedger = sqliteTable(
  'runtime_ledger',
  {
    id: integer('id').primaryKey().notNull(),
    schemaVersion: integer('schema_version').notNull(),
    ledgerId: text('ledger_id').notNull(),
    authorityCount: integer('authority_count').notNull(),
    bindingCount: integer('binding_count').notNull(),
    receiptCount: integer('receipt_count').notNull(),
  },
  (table) => [
    check('runtime_ledger_singleton', sql`${table.id} = 1`),
    check('runtime_ledger_version', sql`${table.schemaVersion} = 1`),
    check('runtime_ledger_identity', sql`length(${table.ledgerId}) > 0`),
    check(
      'runtime_authority_count',
      sql`typeof(${table.authorityCount}) = 'integer' AND ${table.authorityCount} BETWEEN 0 AND 9007199254740991`,
    ),
    check(
      'runtime_binding_count',
      sql`typeof(${table.bindingCount}) = 'integer' AND ${table.bindingCount} BETWEEN 0 AND 9007199254740991`,
    ),
    check(
      'runtime_receipt_count',
      sql`typeof(${table.receiptCount}) = 'integer' AND ${table.receiptCount} BETWEEN 0 AND 9007199254740991`,
    ),
  ],
);

/** Retains scope strings without foreign keys so ordinary deletion cannot erase receiver history. */
function runtimeScopeColumns() {
  return {
    organizationId: text('organization_id').notNull(),
    workPackageId: text('work_package_id').notNull(),
    personId: text('person_id').notNull(),
  };
}

/** One monotonic owner grant for each retained organization/work-package/person scope. */
export const runtimeAuthority = sqliteTable(
  'runtime_authority',
  {
    ...runtimeScopeColumns(),
    ownerId: text('owner_id').notNull(),
    generation: integer('generation').notNull(),
  },
  (table) => [
    primaryKey({ columns: [table.organizationId, table.workPackageId, table.personId] }),
    check(
      'runtime_authority_scope',
      sql`length(${table.organizationId}) > 0 AND length(${table.workPackageId}) > 0 AND length(${table.personId}) > 0`,
    ),
    check('runtime_authority_owner', sql`length(${table.ownerId}) > 0`),
    check(
      'runtime_authority_generation',
      sql`typeof(${table.generation}) = 'integer' AND ${table.generation} BETWEEN 1 AND 9007199254740991`,
    ),
  ],
);

/** Exact immutable execution identity, independent of live claims and business attempt numbers. */
export const runtimeClaimBinding = sqliteTable(
  'runtime_claim_binding',
  {
    ...runtimeScopeColumns(),
    claimId: text('claim_id').notNull(),
    storeId: text('store_id').notNull(),
    attemptId: text('attempt_id').notNull(),
    binding: text('binding').notNull(),
  },
  (table) => [
    primaryKey({
      columns: [table.organizationId, table.workPackageId, table.personId, table.claimId],
    }),
    unique('runtime_scope_attempt').on(
      table.organizationId,
      table.workPackageId,
      table.personId,
      table.storeId,
      table.attemptId,
    ),
    check(
      'runtime_binding_scope',
      sql`length(${table.organizationId}) > 0 AND length(${table.workPackageId}) > 0 AND length(${table.personId}) > 0`,
    ),
    check(
      'runtime_binding_identity',
      sql`length(${table.claimId}) > 0 AND length(${table.storeId}) > 0 AND length(${table.attemptId}) > 0`,
    ),
    check('runtime_binding_json', sql`json_valid(${table.binding})`),
  ],
);

/** Accepted envelopes and exact successful replies share one permanent scoped command namespace. */
export const runtimeCommandReceipt = sqliteTable(
  'runtime_command_receipt',
  {
    ...runtimeScopeColumns(),
    commandId: text('command_id').notNull(),
    accepted: text('accepted').notNull(),
  },
  (table) => [
    primaryKey({
      columns: [table.organizationId, table.workPackageId, table.personId, table.commandId],
    }),
    check(
      'runtime_receipt_scope',
      sql`length(${table.organizationId}) > 0 AND length(${table.workPackageId}) > 0 AND length(${table.personId}) > 0`,
    ),
    check('runtime_receipt_identity', sql`length(${table.commandId}) > 0`),
    check('runtime_receipt_json', sql`json_valid(${table.accepted})`),
  ],
);

/** Current workflow policy for one concrete Step Node. */
export const stepWorkflow = sqliteTable(
  'step_workflow',
  {
    organizationId: text('organization_id').notNull(),
    workPackageId: text('work_package_id').notNull(),
    workItemId: text('work_item_id').notNull(),
    stepId: text('step_id').notNull(),
    binding: text('binding').notNull(),
  },
  (table) => [
    primaryKey({
      columns: [table.organizationId, table.workPackageId, table.workItemId, table.stepId],
    }),
    check('step_workflow_binding_json', sql`json_valid(${table.binding})`),
  ],
);

/** Pins a workflow policy to the permanent runtime claim and retains one accepted result. */
export const stepWorkflowAttempt = sqliteTable(
  'step_workflow_attempt',
  {
    ...runtimeScopeColumns(),
    claimId: text('claim_id').notNull(),
    binding: text('binding').notNull(),
    completion: text('completion'),
  },
  (table) => [
    primaryKey({
      columns: [table.organizationId, table.workPackageId, table.personId, table.claimId],
    }),
    foreignKey({
      columns: [table.organizationId, table.workPackageId, table.personId, table.claimId],
      foreignColumns: [
        runtimeClaimBinding.organizationId,
        runtimeClaimBinding.workPackageId,
        runtimeClaimBinding.personId,
        runtimeClaimBinding.claimId,
      ],
    }),
    check('step_workflow_attempt_binding_json', sql`json_valid(${table.binding})`),
    check(
      'step_workflow_attempt_completion_json',
      sql`${table.completion} IS NULL OR json_valid(${table.completion})`,
    ),
    index('step_workflow_attempt_node').on(
      table.organizationId,
      table.workPackageId,
      table.personId,
      sql`json_extract(${table.binding}, '$.workItemId')`,
      sql`json_extract(${table.binding}, '$.stepId')`,
    ),
  ],
);
/**
 * One **Provider instance** (`compute-providers` P2): what one organization
 * registered as fulfilling its resources' units, with a display-only locator
 * WBS never dials. Added by `20261022140000_add_resource_provider`, whose
 * `down.sql` refuses while any instance, reference or report exists.
 */
export const computeProvider = sqliteTable(
  'compute_provider',
  {
    id: text('id').primaryKey(),
    organizationId: text('organization_id')
      .notNull()
      .references(() => organization.id),
    kind: text('kind', { enum: COMPUTE_PROVIDER_KINDS }).notNull(),
    name: text('name').notNull(),
    locator: text('locator').notNull(),
    createdAt: integer('created_at').notNull(),
    ...auditColumnsBesidesCreatedAt(),
  },
  (t) => [uniqueIndex('compute_provider_name').on(t.organizationId, t.name)],
);

export type ComputeProviderRow = typeof computeProvider.$inferSelect;

/**
 * The latest **Capacity report** of one resource (`compute-providers` P5):
 * one row per resource, replaced by a newer `observed_at`, never a history.
 * Which unit columns are set is fixed by `outcome` (the migration's
 * `resource_capacity_report_outcome_columns` CHECK).
 */
export const resourceCapacityReport = sqliteTable(
  'resource_capacity_report',
  {
    resourceId: text('resource_id')
      .primaryKey()
      .references(() => resource.id, { onDelete: 'cascade' }),
    providerId: text('provider_id')
      .notNull()
      .references(() => computeProvider.id),
    observedAt: integer('observed_at').notNull(),
    cadenceSeconds: integer('cadence_seconds').notNull(),
    outcome: text('outcome', { enum: CAPACITY_REPORT_OUTCOMES }).notNull(),
    capacityUnits: integer('capacity_units'),
    usageUnits: integer('usage_units'),
    /** What a host pool's ledger reserves, beside `usageUnits` (`dash-host-jobs` J10). */
    reservedUnits: integer('reserved_units'),
    /** The host pool dimension `reservedUnits` counts; set exactly when they are. */
    reservedDimension: text('reserved_dimension'),
    reason: text('reason'),
    reportedByPersonId: text('reported_by_person_id')
      .notNull()
      .references(() => person.id, { onDelete: 'cascade' }),
    reportedAt: integer('reported_at').notNull(),
  },
  (t) => [
    index('resource_capacity_report_provider').on(t.providerId),
    index('resource_capacity_report_person').on(t.reportedByPersonId),
  ],
);

export type ResourceCapacityReportRow = typeof resourceCapacityReport.$inferSelect;

/**
 * One organization's measure definitions (`wbs-measure-budgets` D1, D2), the
 * rows `MeasureDefinition` in `@wbs/domain` reads. Added by
 * `20261023140000_add_measure`, which seeds the five definitions for every
 * existing organization and, by its `organization_seed_measures` trigger, for
 * every organization inserted later; its `measure_shape_frozen` trigger keeps
 * `key`, `organization_id`, `kind`, `scale` and `derived` unchanged, and its
 * `down.sql` refuses while any definition beyond the seeded keys, or any seeded
 * definition edited away from its seed, exists. `order` is quoted by drizzle and
 * must be quoted in raw SQL.
 */
export const measure = sqliteTable(
  'measure',
  {
    id: text('id').primaryKey(),
    organizationId: text('organization_id')
      .notNull()
      .references(() => organization.id, { onDelete: 'cascade' }),
    key: text('key').notNull(),
    name: text('name').notNull(),
    unit: text('unit').notNull(),
    kind: text('kind', { enum: MEASURE_KINDS }).notNull(),
    scale: text('scale', { enum: MEASURE_SCALES }).notNull(),
    threePoint: integer('three_point', { mode: 'boolean' }).notNull(),
    showByDefault: integer('show_by_default', { mode: 'boolean' }).notNull(),
    schedulesWork: integer('schedules_work', { mode: 'boolean' }).notNull(),
    derived: integer('derived', { mode: 'boolean' }).notNull(),
    order: integer('order').notNull(),
    currency: text('currency'),
    ...auditColumns(),
  },
  (t) => [
    uniqueIndex('measure_organization_key').on(t.organizationId, t.key),
    uniqueIndex('measure_one_scheduling')
      .on(t.organizationId)
      .where(sql`${t.schedulesWork} = 1`),
    check(
      'measure_key',
      sql`length(${t.key}) BETWEEN 1 AND 40 AND ${t.key} GLOB '[a-z]*' AND ${t.key} NOT GLOB '*[^a-z0-9_]*'`,
    ),
    check('measure_kind', sql`${t.kind} IN ('duration', 'count', 'money')`),
    check('measure_scale', sql`${t.scale} IN ('integer', 'real')`),
    check(
      'measure_flags',
      sql`${t.threePoint} IN (0, 1) AND ${t.showByDefault} IN (0, 1) AND ${t.schedulesWork} IN (0, 1) AND ${t.derived} IN (0, 1)`,
    ),
    check(
      'measure_order',
      sql`typeof(${t.order}) = 'integer' AND ${t.order} BETWEEN 0 AND 1000000`,
    ),
    check(
      'measure_currency',
      sql`(${t.kind} = 'money') = (${t.currency} IS NOT NULL) AND (${t.currency} IS NULL OR (length(${t.currency}) = 3 AND ${t.currency} NOT GLOB '*[^A-Z]*'))`,
    ),
  ],
);

/** Durable observed projections; {@link readStoredResourceUse} validates old/current unknown bytes before use. Source deletion never cascades into responsibility. */
export const resourceUseRecord = sqliteTable(
  'resource_use',
  {
    id: text('id').primaryKey(),
    organizationId: text('organization_id'),
    workPackageId: text('work_package_id').notNull(),
    workItemId: text('work_item_id').notNull(),
    responsiblePersonId: text('responsible_person_id').notNull(),
    agentRun: text('agent_run').notNull(),
    stepId: text('step_id'),
    attemptNumber: integer('attempt_number'),
    state: text('state').notNull(),
    revision: integer('revision').notNull(),
    snapshot: text('snapshot', { mode: 'json' }).$type<unknown>().notNull(),
    requestId: text('request_id').notNull(),
    requestFingerprint: text('request_fingerprint').notNull(),
    registrationResponse: text('registration_response', { mode: 'json' })
      .$type<unknown>()
      .notNull(),
  },
  (t) => [
    index('resource_use_work_package').on(t.workPackageId, t.id),
    index('resource_use_lifecycle').on(t.workItemId, t.responsiblePersonId, t.agentRun),
  ],
);
/** Current cleanup addresses for resource uses whose reported addresses stay immutable. */
export const resourceUseLocation = sqliteTable(
  'resource_use_location',
  {
    useId: text('use_id')
      .notNull()
      .references(() => resourceUseRecord.id),
    kind: text('kind', { enum: ['claim', 'attempt', 'unassociated'] }).notNull(),
    workPackageId: text('work_package_id').notNull(),
    workItemId: text('work_item_id'),
  },
  (t) => [
    check('resource_use_location_kind', sql`${t.kind} IN ('claim','attempt','unassociated')`),
    check('resource_use_location_package', sql`length(${t.workPackageId}) > 0`),
    check(
      'resource_use_location_item',
      sql`
      (${t.kind} = 'unassociated' AND ${t.workItemId} IS NULL) OR
      (${t.kind} IN ('claim','attempt') AND typeof(${t.workItemId}) = 'text' AND length(${t.workItemId}) > 0)
    `,
    ),
    unique().on(t.useId, t.kind, t.workItemId),
    uniqueIndex('resource_use_location_unassociated')
      .on(t.useId)
      .where(sql`${t.kind} = 'unassociated'`),
    uniqueIndex('resource_use_location_attempt')
      .on(t.useId)
      .where(sql`${t.kind} = 'attempt'`),
    index('resource_use_location_current').on(t.workPackageId, t.workItemId, t.kind, t.useId),
  ],
);

/** Append-only reports and exact original responses for retries after subsequent transitions. */
export const resourceUseEventRecord = sqliteTable('resource_use_event', {
  id: text('id').notNull(),
  useId: text('use_id').notNull(),
  workPackageId: text('work_package_id').notNull(),
  revision: integer('revision').notNull(),
  snapshot: text('snapshot', { mode: 'json' }).$type<ResourceUseEvent>().notNull(),
  fingerprint: text('fingerprint').notNull(),
  response: text('response', { mode: 'json' }).$type<unknown>().notNull(),
});

/** Immutable authority binding; its sequence advances atomically with accepted runtime events. */
export const resourceAuthorityRecord = sqliteTable('resource_authority', {
  authorityId: text('authority_id').primaryKey(),
  organizationId: text('organization_id').notNull(),
  providerId: text('provider_id').notNull(),
  credentialId: text('credential_id').notNull(),
  epoch: text('epoch').notNull(),
  acceptedSequence: integer('accepted_sequence').notNull(),
  createdAt: integer('created_at').notNull(),
  createdBy: text('created_by').notNull(),
});
/** Runtime identity is separate from the browser projection revision. */
export const resourceRuntimeUseRecord = sqliteTable('resource_runtime_use', {
  useId: text('use_id').primaryKey(),
  authorityId: text('authority_id').notNull(),
  incarnation: text('incarnation').notNull(),
  revision: integer('revision').notNull(),
  declaration: text('declaration').notNull(),
});
/** Exact accepted message and answer make replay independent of later state. */
export const resourceRuntimeEventRecord = sqliteTable('resource_runtime_event', {
  authorityId: text('authority_id').notNull(),
  eventId: text('event_id').notNull(),
  sequence: integer('sequence').notNull(),
  fingerprint: text('fingerprint').notNull(),
  response: text('response', { mode: 'json' })
    .$type<{ acceptedSequence: number; useId: string; revision: number }>()
    .notNull(),
});
/**
 * One host job its resource authority published (`dash-host-jobs` J10): owned by the
 * authority and its organization, never by a planning row, so no deletion strands it.
 * `declaration` is the use exactly as sent; `evidence` the settlement evidence once returned.
 */
export const resourceHostJobRecord = sqliteTable(
  'resource_host_job',
  {
    useId: text('use_id').primaryKey(),
    authorityId: text('authority_id').notNull(),
    organizationId: text('organization_id').notNull(),
    providerId: text('provider_id').notNull(),
    incarnation: text('incarnation').notNull(),
    revision: integer('revision').notNull(),
    declaration: text('declaration').notNull(),
    state: text('state', { enum: ['registered', 'release_verified'] }).notNull(),
    registeredAt: integer('registered_at').notNull(),
    releasedAt: integer('released_at'),
    evidence: text('evidence'),
  },
  (t) => [index('resource_host_job_provider').on(t.providerId, t.state)],
);
/** Durable request queue; only an accepted matching runtime event acknowledges a request. */
export const resourceCleanupRequestRecord = sqliteTable(
  'resource_cleanup_request',
  {
    requestId: integer('request_id').primaryKey({ autoIncrement: true }),
    authorityId: text('authority_id').notNull(),
    useId: text('use_id').notNull(),
    incarnation: text('incarnation').notNull(),
    expectedRevision: integer('expected_revision').notNull(),
    reason: text('reason').notNull(),
    at: integer('at').notNull(),
    acknowledgedSequence: integer('acknowledged_sequence'),
  },
  (t) => [index('resource_cleanup_request_authority').on(t.authorityId, t.requestId)],
);

/**
 * The access role catalogue (`wbs-permissions` "Tables", `wbs-custom-permissions`
 * CP7), created by `20261102120000_add_access_grants`. A built-in has no
 * organization, `id` = `name` and a display `level` that no decision reads
 * (CP1); a custom role has an organization and no level. The
 * `access_role_reserved_name_*` triggers refuse a custom name equal to a
 * built-in id. `reachesRestricted` (CP18) opts an organization-kind role into
 * the read-only admin view of a restricted work package: 0 by default, 1 for
 * the seeded `org-admin` and `org-super-admin`, never set on another kind
 * (`access_role_reaches_restricted_kind`).
 */
export const accessRole = sqliteTable(
  'access_role',
  {
    id: text('id').primaryKey(),
    name: text('name').notNull(),
    objectKind: text('object_kind', { enum: ACCESS_OBJECT_KINDS }).notNull(),
    level: integer('level'),
    reachesRestricted: integer('reaches_restricted').notNull().default(0),
    organizationId: text('organization_id').references(() => organization.id),
    createdAt: integer('created_at').notNull(),
    ...auditColumnsBesidesCreatedAt(),
  },
  (t) => [
    check(
      'access_role_object_kind',
      sql`${t.objectKind} IN ('organization', 'project', 'work_package')`,
    ),
    check('access_role_level', sql`${t.level} BETWEEN 1 AND 5`),
    check(
      'access_role_built_in_or_custom',
      sql`(${t.organizationId} IS NULL) = (${t.level} IS NOT NULL)`,
    ),
    check('access_role_built_in_name', sql`${t.organizationId} IS NOT NULL OR ${t.name} = ${t.id}`),
    check('access_role_reaches_restricted', sql`${t.reachesRestricted} IN (0, 1)`),
    check(
      'access_role_reaches_restricted_kind',
      sql`${t.objectKind} = 'organization' OR ${t.reachesRestricted} = 0`,
    ),
    unique().on(t.organizationId, t.name),
  ],
);

export type AccessRoleRow = typeof accessRole.$inferSelect;

/**
 * One permission of one role's set. `permission` has no CHECK list (CP9): the
 * store refuses an id outside `PERMISSIONS` on write and the evaluator throws
 * on reading one.
 */
export const accessRolePermission = sqliteTable(
  'access_role_permission',
  {
    roleId: text('role_id')
      .notNull()
      .references(() => accessRole.id, { onDelete: 'cascade' }),
    permission: text('permission').notNull(),
  },
  (t) => [primaryKey({ columns: [t.roleId, t.permission] })],
);

export type AccessRolePermissionRow = typeof accessRolePermission.$inferSelect;

/** A named set of an organization's members, used only by grants (`wbs-permissions` E7). */
export const accessGroup = sqliteTable(
  'access_group',
  {
    id: text('id').primaryKey(),
    organizationId: text('organization_id')
      .notNull()
      .references(() => organization.id),
    name: text('name').notNull(),
    createdAt: integer('created_at').notNull(),
    ...auditColumnsBesidesCreatedAt(),
  },
  (t) => [unique().on(t.organizationId, t.name), unique().on(t.organizationId, t.id)],
);

export type AccessGroupRow = typeof accessGroup.$inferSelect;

/**
 * One member of one access group. Both composite keys carry the organization,
 * so a group's member is always a current member of the group's own
 * organization; removing that membership needs this row gone first.
 */
export const accessGroupMember = sqliteTable(
  'access_group_member',
  {
    organizationId: text('organization_id').notNull(),
    groupId: text('group_id').notNull(),
    userId: text('user_id')
      .notNull()
      .references(() => users.id),
    createdAt: integer('created_at').notNull(),
    createdBy: text('created_by').references(() => users.id),
  },
  (t) => [
    primaryKey({ columns: [t.groupId, t.userId] }),
    foreignKey({
      columns: [t.organizationId, t.groupId],
      foreignColumns: [accessGroup.organizationId, accessGroup.id],
    }).onDelete('cascade'),
    foreignKey({
      columns: [t.organizationId, t.userId],
      foreignColumns: [organizationMembership.organizationId, organizationMembership.userId],
    }),
    index('access_group_member_user').on(t.organizationId, t.userId),
  ],
);

export type AccessGroupMemberRow = typeof accessGroupMember.$inferSelect;

/**
 * One grant: a subject holds a role at a scope (`wbs-permissions` E7, P8, P17).
 * `scope_id` and `subject_id` are polymorphic and unreferenced; the grant
 * store checks them in the writing transaction. The
 * `access_grant_organization_members_*` triggers hold an organization-members
 * subject's `subject_id` to the grant's organization.
 */
export const accessGrant = sqliteTable(
  'access_grant',
  {
    id: text('id').primaryKey(),
    organizationId: text('organization_id')
      .notNull()
      .references(() => organization.id),
    scopeKind: text('scope_kind', { enum: ACCESS_OBJECT_KINDS }).notNull(),
    scopeId: text('scope_id').notNull(),
    subjectKind: text('subject_kind', { enum: GRANT_SUBJECT_KINDS }).notNull(),
    subjectId: text('subject_id').notNull(),
    roleId: text('role_id')
      .notNull()
      .references(() => accessRole.id),
    origin: text('origin', { enum: GRANT_ORIGINS }).notNull(),
    createdAt: integer('created_at').notNull(),
    createdBy: text('created_by').references(() => users.id),
  },
  (t) => [
    check(
      'access_grant_scope_kind',
      sql`${t.scopeKind} IN ('organization', 'project', 'work_package')`,
    ),
    check(
      'access_grant_subject_kind',
      sql`${t.subjectKind} IN ('user', 'group', 'organization_members', 'machine_credential')`,
    ),
    check(
      'access_grant_origin',
      sql`${t.origin} IN ('backfill', 'route', 'invitation', 'creation', 'operator')`,
    ),
    check(
      'access_grant_organization_scope',
      sql`${t.scopeKind} <> 'organization' OR ${t.scopeId} = ${t.organizationId}`,
    ),
    unique().on(t.organizationId, t.scopeKind, t.scopeId, t.subjectKind, t.subjectId, t.roleId),
    index('access_grant_subject').on(t.organizationId, t.subjectKind, t.subjectId),
    index('access_grant_scope').on(t.organizationId, t.scopeKind, t.scopeId),
  ],
);

export type AccessGrantRow = typeof accessGrant.$inferSelect;

/** Nearest scalar overrides; actual chain capture and the domain catalogue validate stored values. */
export const settingValue = sqliteTable(
  'setting_value',
  {
    scopeKind: text('scope_kind', {
      enum: ['organization', 'space', 'project', 'work_package'],
    }).notNull(),
    scopeId: text('scope_id').notNull(),
    key: text('key').notNull(),
    valueJson: text('value_json').notNull(),
    revision: integer('revision').notNull().default(0),
    createdAt: integer('created_at').notNull(),
    updatedAt: integer('updated_at'),
    createdBy: text('created_by').references(() => users.id),
  },
  (t) => [primaryKey({ columns: [t.scopeKind, t.scopeId, t.key] })],
);

/** Historical lift evidence, deliberately independent of live override/entity deletion. */
export const settingValueLiftSource = sqliteTable(
  'setting_value_lift_source',
  {
    migrationName: text('migration_name').notNull(),
    scopeKind: text('scope_kind').notNull(),
    scopeId: text('scope_id').notNull(),
    key: text('key').notNull(),
    sourceWorkPackageId: text('source_work_package_id').notNull(),
    sourceProjectId: text('source_project_id').notNull(),
    sourceValueJson: text('source_value_json').notNull(),
    sourceCreatedAt: integer('source_created_at').notNull(),
    sourceUpdatedAt: integer('source_updated_at'),
    sourceCreatedBy: text('source_created_by'),
    sourceRevision: integer('source_revision').notNull(),
    recordedAt: integer('recorded_at').notNull(),
  },
  (t) => [
    primaryKey({
      columns: [t.migrationName, t.scopeKind, t.scopeId, t.key, t.sourceWorkPackageId],
    }),
  ],
);

/** The E46 report retains each discarded project/space candidate at its original minimum position. */
export const spaceProjectDropped = sqliteTable(
  'space_project_dropped',
  {
    projectId: text('project_id').notNull(),
    spaceId: text('space_id').notNull(),
    keptSpaceId: text('kept_space_id').notNull(),
    organizationId: text('organization_id').notNull(),
    position: integer('position').notNull(),
  },
  (t) => [primaryKey({ columns: [t.projectId, t.spaceId] })],
);

/** Organization-owned links describe belonging and confer no grant, capacity or scheduling effect. */
export const spacePerson = sqliteTable(
  'space_person',
  {
    spaceId: text('space_id').notNull(),
    personId: text('person_id')
      .notNull()
      .references(() => person.id, { onDelete: 'cascade' }),
    organizationId: text('organization_id').notNull(),
    createdAt: integer('created_at').notNull(),
    updatedAt: integer('updated_at'),
    createdBy: text('created_by')
      .notNull()
      .references(() => users.id),
  },
  (t) => [
    primaryKey({ columns: [t.spaceId, t.personId] }),
    foreignKey({
      columns: [t.spaceId, t.organizationId],
      foreignColumns: [space.id, space.organizationId],
    }).onDelete('cascade'),
  ],
);

/** Team belonging is separate from work-package team capacity. */
export const spaceTeam = sqliteTable(
  'space_team',
  {
    spaceId: text('space_id').notNull(),
    serviceTeamId: text('service_team_id')
      .notNull()
      .references(() => serviceTeam.id, { onDelete: 'cascade' }),
    organizationId: text('organization_id').notNull(),
    createdAt: integer('created_at').notNull(),
    updatedAt: integer('updated_at'),
    createdBy: text('created_by')
      .notNull()
      .references(() => users.id),
  },
  (t) => [
    primaryKey({ columns: [t.spaceId, t.serviceTeamId] }),
    foreignKey({
      columns: [t.spaceId, t.organizationId],
      foreignColumns: [space.id, space.organizationId],
    }).onDelete('cascade'),
  ],
);
