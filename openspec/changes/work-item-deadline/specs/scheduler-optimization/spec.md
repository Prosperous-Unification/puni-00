## ADDED Requirements

### Requirement: A work item carries one nullable date-only deadline under one name

Any work item, leaf or parent, SHALL carry an optional constraint named `deadline`: nullable, date-only `IsoDate` (`YYYY-MM-DD`), with no time-of-day and no timezone. `null` SHALL mean "no deadline" and SHALL be the value of every work item that exists before this change. The name `deadline` SHALL be used in the domain argument, the database column, the API field, the canonical scheduling input, the event payloads and the solver wire. The compact table heading and its matching Columns-control entry SHALL be labelled exactly **Deadline**; every other reader-facing occurrence SHALL name the value **Work item deadline**. No alias — `finishNoLaterThan`, `dueDate`, `targetDate`, `endBy` — SHALL be introduced anywhere.

The existing start floor SHALL NOT be renamed by this change: its column stays `work_item.start_no_earlier_than` and its domain argument stays `notBefore`, and that two-names-for-one-fact asymmetry is out of scope rather than a prerequisite.

#### Scenario: a parent work item accepts a deadline

- **GIVEN** a parent work item with three leaves beneath it
- **WHEN** a deadline of `2026-10-09` is set on the parent
- **THEN** the value is stored on the parent itself and no leaf row is rewritten

#### Scenario: existing work items are unconstrained

- **GIVEN** a project created before this change
- **WHEN** it is read after the migration
- **THEN** every work item reports `deadline: null` and its schedule is byte-identical to the schedule it produced before

### Requirement: The deadline is inclusive against the displayed End date

A work item MAY finish on its deadline. The End date and lateness label SHALL use the same last occupied workday. The [domain predicate](/libs/wbs/domain/domain/src/on-time.ts) owns that comparison. The [solver model](/libs/wbs/adapters/solver-py/src/wbs_solver/model.py) sets the equivalent integer constraint for CP-SAT.

#### Scenario: finishing on the deadline day is on time

- **GIVEN** a slice whose last workday is offset 12 and an effective deadline offset of 12
- **WHEN** the schedule is evaluated
- **THEN** the slice is on time and carries no lateness label

#### Scenario: the number on screen and the predicate agree

- **GIVEN** any slice reported as late
- **WHEN** its End date column and its lateness label are read
- **THEN** both are computed from `lastWorkdayOf` in the same domain, so a slice can never print an End date on or before its deadline while also being labelled late

### Requirement: deadlineOffsetOf converts a ceiling and rolls backward

A weekend deadline SHALL roll back to Friday. Day zero is the first working day on or after project start. A ceiling before day zero SHALL return `before-project-start`, including when the preceding Friday falls outside the four-digit calendar. The [domain API](/libs/wbs/domain/domain/src/workday.ts) defines the return type. Its [round-trip test](/libs/wbs/domain/domain/src/workday.property.test.ts) checks the inverse of `addWorkdays` for representable dates and whole nonnegative offsets.

#### Scenario: a weekend deadline resolves to the preceding Friday

- **GIVEN** a project whose working week excludes Saturday and Sunday
- **WHEN** a deadline of Saturday the 10th is converted
- **THEN** the offset is Friday the 9th's offset, and never Monday the 12th's

#### Scenario: a pre-project deadline is typed, not clamped

- **GIVEN** a deadline resolving before day zero
- **WHEN** it is converted
- **THEN** the result is `{ kind: 'before-project-start' }` and is never the number `0`

### Requirement: The effective deadline is the earliest applicable ancestor date

The **effective deadline** of a leaf SHALL be the minimum of its own deadline and every ancestor's, and `null` where neither the leaf nor any ancestor carries one:

```
effective(leaf) = min over { deadline(n) | n = leaf or n is an ancestor of leaf, deadline(n) ≠ null }
```

Earliest applicable SHALL win unconditionally: a parent dated earlier tightens a child dated later, and a child dated earlier is NOT loosened by a later parent. This mirrors the floor's expansion — "each leaf takes the **latest** of its own floor and every ancestor's" — with `latest` replaced by `earliest`; the two folds SHALL NOT be collapsed into one direction-parameterised function, because their out-of-range clamps differ and are not shared.

A parent's deadline constrains the latest finish anywhere in its subtree, and SHALL be realised as the effective deadline applying to **every slice** of every work item in scope rather than to a computed subtree maximum. The two are equivalent because intra-item step order is a precedence chain whose given order is the precedence, so a work item's last slice holds its maximum finish and a subtree's maximum finish is the maximum over its leaves' last slices. The per-slice form is normative because a CP-SAT constraint and a Bun revalidator can both state it without materialising a subtree aggregate; a leaf's own deadline therefore reduces to "constrains its last slice" rather than being a second rule.

#### Scenario: a parent tightens a later child

- **GIVEN** a parent with `deadline: 2026-10-05` and a child with `deadline: 2026-10-20`
- **WHEN** the effective deadline of the child's leaf is folded
- **THEN** it is `2026-10-05`

#### Scenario: a later parent does not loosen an earlier child

- **GIVEN** a parent with `deadline: 2026-10-20` and a child with `deadline: 2026-10-05`
- **WHEN** the effective deadline of the child's leaf is folded
- **THEN** it is `2026-10-05`

#### Scenario: an empty subtree constrains nothing

- **GIVEN** a parent with a deadline and no leaves beneath it
- **WHEN** the fold runs
- **THEN** no constraint is emitted, no infeasibility can arise from that parent, it is not an error, and the row still displays its Work item deadline

#### Scenario: deleting a subtree does not rewrite the parent's input

- **GIVEN** a parent with a deadline whose entire subtree is deleted
- **WHEN** the deletion commits
- **THEN** the parent keeps its stored deadline

### Requirement: Zero-duration work sits inside its own day

A work item consisting entirely of zero-duration steps SHALL occupy the day on which it stands. A zero-duration step on a work item with positive-duration work uses that item's projected finish when reporting lateness. The [scheduler tests](/libs/wbs/domain/domain/src/schedule-lateness.test.ts) cover leading, interior and trailing zero-duration steps.

#### Scenario: a milestone at an exact day boundary occupies that day

- **GIVEN** a zero-duration slice starting at exactly offset `3.0`
- **WHEN** its last workday is computed
- **THEN** it is `3` — the `firstWorkdayOf` term — and not `ceil(3) − 1 = 2`

#### Scenario: a milestone one day late is late

- **GIVEN** a work item consisting only of a zero-duration slice starting at exactly offset `D + 1.0` with effective deadline offset `D`
- **WHEN** the schedule is evaluated
- **THEN** the slice is reported late by 1 workday

### Requirement: A deadline preserves the start floor

A deadline SHALL affect Fast placement only through the order of eligible slices. The slice’s start floor, dependencies and earlier steps SHALL still bound its start. If a floor falls after the deadline, Fast SHALL report lateness and PRI/Time SHALL report `plan-infeasible`.

#### Scenario: a floor beyond a deadline still places the work

- **GIVEN** a leaf whose start floor is later than its effective deadline
- **WHEN** Fast schedules it
- **THEN** the slice starts at its floor and carries a lateness label; it is not pulled earlier

### Requirement: Deadlines are stored, written and revised as an ordinary work-item field

`work_item.deadline TEXT NULL` SHALL be added beside `start_no_earlier_than` with a forward migration under `apps/be-01/drizzle/`. No reason column SHALL be added; the floor's `start_no_earlier_than_reason` has no deadline counterpart in this change.

`deadline` SHALL join the existing work-item PATCH payload as a nullable `IsoDate`, validated at the write boundary before any scheduler runs:

- a value that is not an `IsoDate` SHALL be rejected `422` through the existing malformed-payload path;
- a value for which `deadlineOffsetOf` returns `before-project-start` SHALL be rejected `422` naming the offending work item and the project's day zero, and this SHALL be the only deadline-specific rejection;
- `null` SHALL clear it.

Authorization SHALL be the existing work-item write authorization; a deadline is not a project setting and adds no new authority. `deadline` SHALL ride the existing work-item update event and the existing undo stack, with **no new event type and no new undo verb**: setting and clearing are ordinary field edits, so redo of a clear restores `null` and redo of a set restores the date with no special case.

#### Scenario: a pre-project-start deadline is rejected at the boundary

- **GIVEN** a PATCH setting a deadline that resolves before the project's day zero
- **WHEN** the request is handled
- **THEN** it is rejected `422` naming the work item and day zero, no scheduler runs, and no cache row is written

#### Scenario: undo of a cleared deadline restores the date

- **GIVEN** a work item whose deadline was cleared to `null`
- **WHEN** the edit is undone and redone
- **THEN** the date returns and is cleared again through the ordinary field-edit path, with no deadline-specific undo verb

### Requirement: A project start moved past a stored deadline is unmeetable, not invalid

Moving a project's `startDate` later than a stored deadline SHALL be legal and SHALL NOT retro-reject or rewrite the stored value. The effective deadline for that item SHALL resolve to `before-project-start` **at read time** and SHALL be treated as _unmeetable_ rather than _invalid_: Fast SHALL report it late by the whole span and PRI/Time SHALL report `plan-infeasible` naming it. The row SHALL continue to display its Work item deadline with the existing "impossible" affordance and SHALL NOT be silently dropped, because rejecting it would delete user data on an unrelated edit.

#### Scenario: the stored date survives a project move

- **GIVEN** a work item with `deadline: 2026-10-09` and a project start moved to `2026-11-01`
- **WHEN** the project is read
- **THEN** the work item still reports `deadline: 2026-10-09`, the row shows the impossible affordance, and the optimized variants report `plan-infeasible` naming it

### Requirement: Fast orders by slack and reports lateness, and stays best-effort

Fast SHALL remain immediate, single-pass and best-effort. Among ready slices it SHALL order by **minimum slack** — the effective deadline offset minus the earliest finish the slice could take — then by **earliest effective deadline**, and only then by the existing priority tie-breaks, which are otherwise untouched. Slices with no effective deadline SHALL sort after every slice that has one, holding their existing priority position relative to each other. This is a tie-break refinement and NOT a new objective: Fast SHALL still never backtrack and SHALL still never move work earlier than its floor.

Each slice whose effective deadline is missed SHALL carry `Late by N workdays`, where `N = lastWorkdayOf(start, finish) − deadlineOffset` and `N >= 1` when late. `N` SHALL be whole **workdays**, computed in the same domain as the inclusive predicate so the number on screen and the predicate that decided lateness cannot disagree, and the copy SHALL say workdays.

#### Scenario: slack precedes the existing priority tie-breaks

- **GIVEN** two ready slices of equal priority, one with 1 workday of slack and one with 6
- **WHEN** Fast selects the next slice
- **THEN** the 1-workday-slack slice is selected first

#### Scenario: undeadlined work keeps its relative priority order

- **GIVEN** three ready slices with no effective deadline and distinct priorities
- **WHEN** Fast orders them
- **THEN** they appear after every deadlined slice and in their existing priority order relative to each other

#### Scenario: a missed deadline is labelled in workdays

- **GIVEN** a slice whose last workday is offset 15 against an effective deadline offset of 12
- **WHEN** the schedule is published
- **THEN** the slice carries `Late by 3 workdays`

### Requirement: A missed Fast deadline is never presented as a satisfied optimized baseline

The comparison indicator SHALL NOT read Fast's late plan as a feasible baseline. When Fast is late on any item and the selected optimized variant is feasible, the indicator SHALL show the optimized result and the lateness SHALL belong to Fast alone. When the selected optimized variant is `plan-infeasible`, the indicator SHALL read `Plan infeasible · N work item deadlines` while Fast stays on screen and stays labelled late per item; it SHALL NOT fall back to presenting Fast as satisfying the deadlines. Fast's lateness is a report, never a verdict of feasibility.

#### Scenario: an infeasible optimized variant does not promote Fast

- **GIVEN** Fast is late on two items and the selected optimized variant returned `plan-infeasible`
- **WHEN** the comparison indicator renders
- **THEN** it reads `Plan infeasible · 2 work item deadlines` and never `Same project deadline + same order`

### Requirement: PRI and Time treat every effective deadline as a hard constraint

Each objective SHALL enforce effective deadlines before its objective terms.
The [CP-SAT model](/libs/wbs/adapters/solver-py/src/wbs_solver/model.py) and its
[deadline cases](/libs/wbs/adapters/solver-py/tests/test_model.py#L465) own milestone occupancy
and its distinction from a zero-duration step on an item with positive work.

#### Scenario: a zero-duration milestone is held inside its deadline day

- **GIVEN** a milestone with `durationUnits = 0` and effective deadline offset `D`
- **WHEN** the model is built
- **THEN** a start on day `D + 1` is infeasible

### Requirement: plan-infeasible is a typed cached state, not an engine failure

A first-stage CP-SAT `INFEASIBLE` on the deadline-constrained model SHALL become
`plan-infeasible`. A later-stage `INFEASIBLE` SHALL be `invalid-output`, since the
previous incumbent already satisfies the deadlines and any added bound.
The [stage tests](/libs/wbs/adapters/solver-py/tests/test_solve.py#L149) exercise both outcomes.

`plan-infeasible` SHALL:

- carry a payload naming every offending work item and its **effective** deadline — the effective one, so a leaf bound by an ancestor's date shows the date that actually bound it rather than sending the user to edit a field that changes nothing — with each entry carrying both the work item that **owns** the binding date and the work item the constraint **fell on**, which are the same id when it is a leaf's own;
- be cached exactly like `ok` and under an identical key, because it is a deterministic function of the input, while not suppressing a new hash's generation;
- never auto-respawn, the same rule a `failed` row carries;
- announce itself with its own project event, `schedule_optimization_infeasible`, written in the same transaction as its row and pushed best-effort after that transaction commits — the third event beside `schedule_optimized` and `schedule_optimization_failed`, named identically here and in the `dual-optimized-scheduler` spec's event requirements, because "one durable replay record per newly stored outcome" counts this row and a client already on screen has no other way off `Optimizing…`: this state never auto-respawns and offers no Retry, so nothing on the client's own side can move it;
- render as `Plan infeasible · N work item deadlines` with the offending items listed on demand, Fast still on screen and usable, and no toast and no modal.

Malformed or invalid solver output SHALL remain `invalid-output` and an **engine failure**: an unparseable line, an unknown status, a missing or unknown offset key, any offset failing Bun revalidation, and — specifically — a _feasible_ schedule that violates an effective deadline. A deadline-violating solver result is a broken engine, never an infeasible plan.

#### Scenario: a later-stage INFEASIBLE stays an engine failure

- **GIVEN** a staged solve whose first stage returned a feasible incumbent and whose third stage returns `INFEASIBLE`
- **WHEN** the outcome is classified
- **THEN** it is `invalid-output`, not `plan-infeasible`, because the incumbent already satisfies every effective deadline and every bound added since

#### Scenario: an infeasible plan offers no Retry

- **GIVEN** a variant stored as `plan-infeasible`
- **WHEN** the indicator renders
- **THEN** it reads `Plan infeasible · N work item deadlines` and exposes no Retry affordance

#### Scenario: a stored certificate reaches a client already on screen

- **GIVEN** a client showing `Optimizing…` for the selected variant
- **WHEN** that variant's first-stage solve returns `INFEASIBLE` and its certificate is stored
- **THEN** exactly one `schedule_optimization_infeasible` record commits in the row's own transaction, and the client leaves `Optimizing…` for `Plan infeasible · N work item deadlines` without a manual refresh

#### Scenario: the payload names the binding ancestor's date

- **GIVEN** a leaf with `deadline: 2026-10-20` beneath a parent with `deadline: 2026-10-05`, infeasible at the parent's date
- **WHEN** the payload is read
- **THEN** the entry reports the effective deadline `2026-10-05`, the parent as the owner of the binding date, and the leaf as the item the constraint fell on

#### Scenario: a deadline-violating solver result is an engine failure

- **GIVEN** a solver returning status `optimal` with a slice finishing after its effective deadline
- **WHEN** the coordinator revalidates it
- **THEN** the result is stored as `invalid-output`, not as `plan-infeasible`

### Requirement: plan-infeasible becomes the seventh VariantState in every artifact that enumerates it

The plan read SHALL distinguish a stored infeasibility certificate from a corrupt cached schedule. The [plan-read type](/libs/wbs/application/core/src/ports/scheduler.ts) owns the variant union. The [portable scheduler's cases](/libs/wbs/adapters/runtime-portable/src/scheduler.test.ts) exercise each member. A direct Retry on an infeasible variant SHALL return `409 not-retryable` naming its state.

#### Scenario: the union is amended everywhere or the change is incomplete

- **GIVEN** a member of the plan-read union has no portable scheduler case
- **WHEN** the test project is typechecked
- **THEN** compilation fails and names the missing state

#### Scenario: Retry refuses an infeasible variant

- **GIVEN** a variant stored `plan-infeasible`
- **WHEN** `POST /api/projects/:projectId/optimization/retry` is called for it directly
- **THEN** it returns `409 not-retryable` naming the state, and no solver process starts

#### Scenario: an infeasible row is not a corrupt row

- **GIVEN** a variant stored `plan-infeasible` and a variant stored as an `ok` row whose `resultJson` fails to decode
- **WHEN** the plan read resolves both
- **THEN** the first is `plan-infeasible` and the second is `corrupt`, and neither is reported as the other

### Requirement: The canonical scheduling input gains a seventh argument and bumps the contract version

The canonical input is the exact argument tuple of `schedule()`, which SHALL become

```
schedule(rows, edges, slices, notBefore, poolSizes, reach, deadlines)
```

`deadlines: ReadonlyMap<string, number>` SHALL hold `[workItemId, deadlineOffset]` entries **sorted by id**, with offsets already resolved by `deadlineOffsetOf` against `project.startDate` into whole workdays from day zero, exactly as `notBefore` entries are. Keys SHALL be **as-authored work item ids and SHALL NOT be pre-expanded to leaves**: the ancestor fold is derived, and hashing the expansion would hide a parent's deadline edit that binds no leaf today and binds one after a move — the same argument the contract already makes for hashing `priority` as written.

`SCHEDULER_CONTRACT_VERSION` SHALL be bumped in the same change, because the canonical input, the wire and the materialiser all change and every pre-existing cache row describes a different function. The bump SHALL be the eviction mechanism; there SHALL be no data migration of cached results. Every "six arguments" and "all six" phrasing in the dual-scheduler design note, its OpenSpec design and its spec delta SHALL be amended in the same commit. The Fast golden corpus, being keyed on `SCHEDULER_CONTRACT_VERSION`, SHALL be re-keyed in that commit, and every existing corpus case SHALL produce a **byte-identical** schedule under the seventh argument defaulted to an empty map.

`deadline` SHALL NOT become a new cache-key dimension: it lives inside the input hash like every other input, and objective, contract version and budget remain the only key dimensions beside `(projectId, inputHash)`.

#### Scenario: two plans differing only in a deadline do not share a cache row

- **GIVEN** two otherwise identical plans, one with a deadline on a work item and one without
- **WHEN** both are hashed
- **THEN** the hashes differ and neither reads the other's cached schedule

#### Scenario: a parent deadline binding no leaf today still rehashes

- **GIVEN** a parent with no leaves beneath it that is given a deadline
- **WHEN** the canonical input is built
- **THEN** the as-authored entry is present and the hash changes, even though the fold emits no constraint

#### Scenario: the Fast corpus is unchanged under an empty deadline map

- **GIVEN** every case in the Fast golden corpus
- **WHEN** each is scheduled with the seventh argument defaulted to an empty map
- **THEN** each produces a byte-identical schedule to the one recorded before this change

### Requirement: The solver wire gains a per-slice deadline and an infeasible status

The [solver wire schema](/libs/wbs/domain/contracts/solver/solver-wire.v5.json) owns the fields. The request builder SHALL convert the effective deadline
before solving. The [request preflight](/libs/wbs/domain/contracts/solver/src/solver-preflight.ts) SHALL keep its serial horizon independent of deadlines.
The solver SHALL distinguish a proof of infeasibility from budget exhaustion without a proof.

#### Scenario: infeasible is not degraded to unknown

- **GIVEN** a solver response with `status: infeasible`
- **WHEN** the stage-status matrix maps it
- **THEN** it becomes the stored `plan-infeasible` state and never the `unknown` budget-exhausted path

#### Scenario: a schema edit without its markers fails the gate

- **GIVEN** `deadlineUnits` added to the wire schema with the `wire-fields:slice` markers left unamended
- **WHEN** the repository enumeration check runs
- **THEN** it fails on the symmetric difference

### Requirement: Bun-side revalidation checks the deadline in the real domain

The [independent revalidation](/libs/wbs/domain/contracts/solver/src/revalidate-solver-result.ts) SHALL check each placed slice in the real fractional domain using
the work-item occupancy rule above. A violation SHALL be `invalid-output`.
A deadline SHALL NOT be recorded as a start cause.

#### Scenario: the revalidator disagrees with the solver

- **GIVEN** a solver result that satisfies its own quantised constraint but whose materialised slice has `lastWorkdayOf(start, finish)` one greater than its effective deadline offset
- **WHEN** the coordinator revalidates
- **THEN** the result is rejected as `invalid-output` and is not stored as `ok`

### Requirement: The deadline migration is additive and its rollback boundary is the application, not the schema

The [forward migration](/apps/wbs/be-01/drizzle/20260906090000_add_work_item_deadline/migration.sql) SHALL preserve existing rows with a null deadline. Reverting the application while retaining the column preserves authored deadlines. The [down migration](/apps/wbs/be-01/drizzle/20260906090000_add_work_item_deadline/down.sql) drops the column and its values. Blue and green SHALL retain independent cache entries during a swap. The [SQLite regressions](/libs/wbs/adapters/store-sqlite/src/optimized-cache.db.test.ts) read successful results through both versions.

#### Scenario: a swap does not evict the peer's cache rows

- **GIVEN** blue and green using distinct contract versions against one SQLite file
- **WHEN** each writes a validated result for the same project generation
- **THEN** each retains its own contract version's rows and neither evicts the other's, under the retention rule as it already stands

### Requirement: Project deadline and Work item deadline are distinguished in copy

All four of the schedule comparison indicator's project-finish strings SHALL name the deadline they mean: `Earlier by N days` and `Later by N days` SHALL be renamed to `Earlier project deadline by N days` and `Later project deadline by N days`, and `Same deadline + reordered` and `Same deadline + same order` to `Same project deadline + reordered` and `Same project deadline + same order`. The per-item constraint SHALL always be written **Work item deadline**. The earlier/later pair is included because the qualification is what makes the sentence answerable — a reader of "Earlier by 2 days" beside a **Work item deadline** column has no way to tell which deadline moved, and the two "Same …" strings alone would leave the indicator half qualified. Shipping an unqualified "Same deadline" beside a per-item deadline is the ambiguity this rename exists to prevent, so the rename SHALL land with this change rather than as a follow-up.

#### Scenario: the comparison indicator names the project finish date

- **GIVEN** an optimized variant finishing on the same date as Fast with a different order
- **WHEN** the indicator renders
- **THEN** it reads `Same project deadline + reordered`

#### Scenario: only the exact column labels use unqualified Deadline

- **GIVEN** the shipped UI strings
- **WHEN** they are searched for the word "deadline"
- **THEN** only the deadline column's table heading and its matching Columns-control entry read exactly **Deadline**, and every other occurrence is qualified as either **Project deadline** or **Work item deadline**
