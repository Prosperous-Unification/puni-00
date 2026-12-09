# WBS Work item deadline — Design (TASK-240)

Task: `backlog/tasks/task-240 - wbs-deadline-design.md`, lane e, item `wbs-deadline`.
Repo: `/home/claw/wd/puni/wbs-tool-v1`, branch `change/work-item-deadline`,
worktree `/home/claw/wd/puni/wt-deadline-design`, based on
`change/dual-optimized-scheduler` @ `f5a16a8d` (TASK-218, done 2026-09-03T20:04:38Z).

This design **amends** the dual-scheduler contract in
`notes/wbs-dual-optimized-scheduler-design.md` and
`openspec/changes/dual-optimized-scheduler/*`. It must land before TASK-219
(`wbs-optimized-scheduler-coordinator-cache`) starts, because it changes the
canonical input, the cache identity, the solver wire and the failure state
machine — all four of TASK-219's subjects. No production code in this task.

## §0 The one name

**`deadline` internally, "Work item deadline" in UI copy.** One name, in the
domain argument, the database column, the API field, the canonical input, the
event payloads, the solver wire and the glossary. `finishNoLaterThan` is **not**
introduced anywhere, and neither is `dueDate`, `targetDate` or `endBy`.

The asymmetry with the existing floor is deliberate and is called out here so a
reader does not "fix" it: the floor's storage column is
`work_item.start_no_earlier_than` (`schema.ts:292`) and its domain argument is
`notBefore` — two names for one fact, which is the mistake this field does not
repeat. Renaming the floor is **out of scope** and is not a prerequisite.

**TASK-221 copy reconciliation.** §2.2 of the dual-scheduler design ships a
comparison indicator whose four strings are `Earlier by N days`, `Later by N
days`, `Same deadline + reordered`, `Same deadline + same order`. That
"deadline" is the **schedule's project finish date** and is now written
**Project deadline**; this task's per-item constraint is always **Work item
deadline**. **All four indicator strings** become `Earlier project deadline by N
days`, `Later project deadline by N days`, `Same project deadline + reordered`
and `Same project deadline + same order`. Amending them is a required slice of
this change (§6 slice 8), not a follow-up: shipping a per-item "deadline" beside
an unqualified "Same deadline" is the exact ambiguity the task exists to
prevent.

This paragraph, and the requirement it drives, named only the two `Same …`
strings until 8.9b's search read them against the shipped component. Half a
rename is the same ambiguity in a different sentence: "Earlier by 2 days" beside
a **Work item deadline** column does not say which deadline moved, and
`optimization-indicator.tsx` had already qualified all four when it shipped in
PR 246 (`9a1f79e7`). The under-specification is corrected here rather than the
code narrowed back to it.

## §1 Domain semantics

### 1.1 The field

Nullable, **date-only**, no time-of-day, no timezone. `IsoDate` (`YYYY-MM-DD`),
the same type the floor already uses. `null` is "no deadline" and is the
default for every work item that exists today.

Set on **any** work item, leaf or parent. It is a constraint on work, not a
label on a row.

### 1.2 Inclusive, against the displayed End date

The chosen date is inclusive: a work item with `deadline: 2026-10-09` may finish
**on** the 9th. The convention is not invented here — it is pinned to the End
date the product already prints, which is

```
endsOn = addWorkdays(project.startDate, lastWorkdayOf(earliestStart, earliestFinish))
```

(`work-item.service.ts:366`), so the normative predicate is

```
lastWorkdayOf(start, finish) <= deadlineOffset
```

and **not** `finish <= deadline`. The brief's `finish <= deadline` is the
informal statement of it; this is its exact form. Everything below derives from
that one line, which is why it is stated once and referenced rather than
re-worded per artifact.

`lastWorkdayOf(start, finish) = max(firstWorkdayOf(start), ceil(snapWorkdays(finish)) − 1)`
(`workday.ts:192`). The `max` term is load-bearing for zero-duration work — see
§1.6 — and dropping it is a watched red (§7).

### 1.3 `deadlineOffsetOf` — a NEW converter, because `workdaysBetween` is wrong for a ceiling

**`workdaysBetween` must not be reused here.** It is the floor's converter and
both of its documented behaviours are unsafe in the opposite direction:

1. **It rolls a non-working date FORWARD.** `workdaysBetween` computes
   `nextWorkday(to)` (`workday.ts:300`). A deadline of Saturday the 10th would
   become Monday the 12th's offset — a ceiling silently **relaxed by two
   calendar days** by a unit conversion. A floor rolled forward is
   conservative; a ceiling rolled forward is a missed deadline reported as met.
2. **It clamps a `to` before `from` to 0** (`workday.ts:305`), because "the plan
   cannot start before its own start". For a ceiling, offset 0 is not a clamp,
   it is the _strictest possible_ deadline — "finish on day zero" — silently
   substituted for what the user typed.

[`deadlineOffsetOf`](/libs/wbs/domain/domain/src/workday.ts) converts the deadline relative to the project’s first working day. Its typed result preserves a deadline that falls before that origin.

**Backward is the honest reading** and is recorded as an assumption, falsifiable
by Dany: no work happens on Saturday, so "by Saturday the 10th" means the last
day work may happen is Friday the 9th. Rolling forward would let a plan finish
_after_ the date the user chose, which is the one thing a deadline may not
permit. **What would falsify it:** Dany saying a weekend deadline means "the
start of the following week".

`previousWorkday` is a new export beside the existing `nextWorkday`, and the
property test that equates `addWorkdays`/`workdaysBetween` gains its mirror:
for every workday `d` and every offset, `deadlineOffsetOf(s, addWorkdays(s, k))`
is `{ kind: 'offset', offset: k }`.

### 1.4 Effective deadline: propagation and precedence

[`leafDeadlinesOf`](/libs/wbs/domain/domain/src/leaf-constraints.ts) folds authored deadlines onto the affected leaves.

Earliest applicable wins, unconditionally — a parent dated the 5th tightens a
child dated the 20th, and a child dated the 5th is _not_ loosened by a parent
dated the 20th. This mirrors the floor's expansion (`schedule()`'s `notBefore`
doc: "Each leaf takes the **latest** of its own floor and every ancestor's")
with `latest` replaced by `earliest`, and it is the same tree walk with a
different fold — one function, one direction argument, is the wrong shape here
because the clamp differs (§1.3) and is not shared.

**A parent's deadline constrains the latest finish anywhere in its subtree.**
That is realised as: the effective deadline applies to **every slice** of every
work item in scope, not to a computed subtree maximum. The two are equivalent —
intra-item step order is a precedence chain (`groupByWorkItem` preserves the
given order and that order _is_ the precedence), so a work item's last slice has
its maximum finish, and a subtree's maximum finish is the maximum over its
leaves' last slices. The per-slice form is chosen because it is what a CP-SAT
constraint and a Bun revalidator can both state directly without materialising a
subtree aggregate. **A leaf's own deadline therefore reduces to "constrains its
last slice"**, exactly as the brief says, without that being a second rule.

### 1.5 Empty subtrees

A parent with no leaves beneath it constrains nothing and is **not** an error.
The fold produces no leaf, so no constraint is emitted, no infeasibility can
arise from it, and the row still displays its Work item deadline. A parent whose
entire subtree is deleted keeps its deadline; nothing rewrites user input on a
structural edit.

### 1.6 Zero-duration work

A milestone occupies its standing day. A zero-duration step on an item with
positive work uses the work item's projected finish. The
[lateness cases](/libs/wbs/domain/domain/src/schedule-lateness.test.ts) cover both.

### 1.7 Impossible dates

Two kinds, and they are **not** the same thing:

- **`before-project-start`** (§1.3): the deadline resolves before day zero. This
  is a _malformed input_, not an infeasible plan. It is rejected at the write
  boundary (§2.2) with `422`, so it never reaches a scheduler and never becomes
  a cache row. A project whose `startDate` is _later_ edited past an existing
  deadline does not retro-reject the stored value — see §2.3.
- **Unreachable but well-formed**: the deadline is at or after day zero and the
  plan simply cannot meet it. This is legitimate input. Fast reports lateness
  (§3.1); PRI/Time report `plan-infeasible` (§3.3). Neither is an error.

### 1.8 What does not change

Fast can advance a ready slice under the deadline ordering in §3.1. Its start
floor, dependencies and earlier steps still bound its start. A floor beyond the
deadline makes Fast report lateness and PRI/Time report `plan-infeasible`.

## §2 Persistence, API, realtime, undo

### 2.1 Storage

`work_item.deadline TEXT NULL` in `apps/be-01/src/repository/schema.ts`, beside
`start_no_earlier_than`, with a forward migration under `apps/be-01/drizzle/`.

**`apps/be-01/drizzle/**` is a prod-mode path** (`notes/delivery-modes.md`), so
the implementation slice that carries this migration ships as a reviewed PR and
is not self-merged. It is isolated into its own slice (§6 slice 1) for exactly
that reason, the same isolation TASK-218 applied to the cache migration.

No reason column. The floor carries `start_no_earlier_than_reason`
(`schema.ts:326`); a deadline reason is **not** in scope and is not added
speculatively.

### 2.2 API

`deadline` joins the existing work-item PATCH payload as a nullable `IsoDate`.
Validation at the boundary, before any scheduler runs:

- Not an `IsoDate` → `422`, existing malformed-payload path.
- `deadlineOffsetOf(...)` returns `before-project-start` → `422` with the
  offending work item and the project's day zero. This is the **only**
  deadline-specific rejection.
- `null` clears it.

Authorization is the existing work-item write authorization; a deadline is not a
project setting and adds no new authority.

### 2.3 A project start date moved past a stored deadline

Legal, and **not** retro-rejected. The stored date is what the user typed; the
project moving under it does not make their input malformed. The effective
deadline for that item resolves to `before-project-start` **at read time**, which
is treated as _unmeetable_, not as _invalid_: Fast reports it late by the whole
span, PRI/Time report `plan-infeasible` naming it. The row shows its Work item
deadline with the existing "impossible" affordance rather than being silently
dropped. Rejecting it would delete user data on an unrelated edit.

### 2.4 Realtime and undo

`deadline` rides the existing work-item update event and the existing undo
stack — it is an ordinary nullable column on an already-collaborative,
already-undoable row. **No new event type, no new undo verb.** Setting and
clearing are both ordinary field edits, so redo of a clear restores `null` and
redo of a set restores the date, with no special case.

The one consequence worth stating: a deadline edit changes the canonical input
(§3.4), so it invalidates the optimized cache for that project exactly as a
priority or floor edit does, and the coordinator's existing debounce and
generation fence carry it with no new machinery.

## §3 Scheduler contract amendment

### 3.1 Fast — heuristic and best-effort, unchanged in kind

Fast stays immediate, single-pass and **best-effort**. It gains one thing in the
ordering and one thing in the output.

**Ordering.** Among ready slices, order by **minimum slack** — the effective
deadline offset minus the earliest finish the slice could take — then by
**earliest effective deadline**, and only then by the existing priority
tie-breaks, which are otherwise untouched. Slices with no effective deadline sort
after every slice that has one, at their existing priority position relative to
each other. This is a **tie-break refinement, not a new objective**: Fast still
never backtracks and still never moves work earlier than its floor.

**Output.** Each slice whose effective deadline is missed carries
`Late by N workdays`, where

```
N = lastWorkdayOf(start, finish) − deadlineOffset      (N ≥ 1 when late)
```

— whole workdays, computed in the same domain as §1.2 so the number on screen
and the predicate that decided lateness can never disagree. `N` is workdays, not
calendar days, and the copy says so.

**A missed Fast deadline is never presented as an optimized baseline.** The
comparison indicator (§2.2 of the dual-scheduler design) compares an optimized
variant against Fast; when Fast is late on any item and the optimized variant is
feasible, the indicator shows the optimized result and the lateness belongs to
Fast alone. When the optimized variant is `plan-infeasible` (§3.3), the indicator
does **not** fall back to reading Fast's late plan as a satisfied baseline — it
reads `Plan infeasible · N work item deadlines` with Fast still on screen and
still labelled late per item. Fast's lateness is a report, never a verdict of
feasibility.

### 3.2 PRI and Time — a hard constraint, before the objective

A deadline defines feasibility for both objectives. The
[CP-SAT model](/libs/wbs/adapters/solver-py/src/wbs_solver/model.py) distinguishes a
milestone from a zero-duration step on an item with positive work. Its
[deadline cases](/libs/wbs/adapters/solver-py/tests/test_model.py#L465) exercise both boundaries.

### 3.3 `plan-infeasible` is a typed state, not a failure

A first-stage infeasibility certificate reports the dates the plan cannot meet.
A later-stage infeasibility is an engine error because the previous incumbent
already satisfies the hard deadlines and the added bounds. The [stage tests](/libs/wbs/adapters/solver-py/tests/test_solve.py#L149)
verify both outcomes.

The [deadline specification](specs/scheduler-optimization/spec.md#requirement-plan-infeasible-is-a-typed-cached-state-not-an-engine-failure)
owns the durable outcome, the binding owner and affected item, and the no-retry interaction.
Separate identities let the user change the date that actually constrained the affected item.

### 3.4 Canonical input and cache identity

The [cache identity](/libs/wbs/domain/domain/src/canonical-schedule-input.ts) retains authored deadlines before effective deadlines are computed.
This lets a parent's authored edit affect identity before a later move adds constrained work.
The contract version invalidates prior cached results.
The [Fast corpus](/libs/wbs/domain/domain/src/fast-golden-corpus.test.ts) checks existing schedules
without deadlines.

### 3.5 Solver wire

The [solver wire schema](/libs/wbs/domain/contracts/solver/solver-wire.v5.json) defines the message.
The [request preflight](/libs/wbs/domain/contracts/solver/src/solver-preflight.ts) keeps the constructive serial horizon independent of dates that may be impossible.
The [request regression](/libs/wbs/domain/contracts/solver/src/build-solver-request.test.ts)
checks a deadline already missed at the earliest start.

### 3.6 Bun-side revalidation

The [independent revalidation](/libs/wbs/domain/contracts/solver/src/revalidate-solver-result.ts) checks the materialised fractional schedule using the domain's
occupied-workday predicate. Sharing that reading with End date avoids a second rounding rule.
A solver that reports feasibility for a violating schedule produces an engine failure.

## §4 Migration and rollback

**Forward.** One additive nullable column and one
`SCHEDULER_CONTRACT_VERSION` bump. Every existing row reads `null`, every
existing plan schedules identically, every existing cache row is evicted by the
bump rather than being read under a contract it does not satisfy.

**Rollback boundary.** Rolling back the _application_ while the column exists is
safe: the old code selects a column list that does not name `deadline`, the
values sit unread, and the old `SCHEDULER_CONTRACT_VERSION` keys a disjoint set
of cache rows. Rolling back the _migration_ drops user data and is not a
supported operation. The blue/green swap therefore runs the migration first and
the application second, which is the existing order.

**The one real hazard, and it is NOT a new defect.** During a swap, blue and
green run different `SCHEDULER_CONTRACT_VERSION` values against one SQLite file.
That is already handled, and further than an earlier draft of this section
claimed: the version is part of the cache key, so the two generations read and
write disjoint rows, **and retention is already scoped to it** — the existing
rule reads "allocating a new generation SHALL delete every cache row of that
project _for that contract version_", retaining per `(projectId, objective,
contractVersion, inputHash)`.

This section previously called that an existing latent defect that this change
makes reachable, and §6 carried a slice to fix it. Both were wrong: the draft
quoted the retention requirement's unscoped **title** and ignored its scoped
body. What survives is a regression test that runs two contract versions against
one file and asserts both row sets survive (§6 slice 7) — worth having, and not
a rule change. Adding a second requirement for behaviour a first one already
owns is the divergence pattern these artifacts have paid for repeatedly.

## §5 Assumptions (numbered, with what falsifies each)

1. **A non-working deadline date rolls backward** to the previous workday
   (§1.3). Falsified by Dany saying a Saturday deadline means the following
   Monday.
2. **No reason column** (§2.1). Falsified by a request to explain a deadline the
   way `start_no_earlier_than_reason` explains a floor.
3. **Slack is `deadlineOffset − earliestFinish` in whole workdays** and ties fall
   through to the existing priority order (§3.1). Falsified by a request for
   slack to weight priority rather than precede it.
4. **`plan-infeasible` is cached and never auto-respawned** (§3.3). Falsified by
   a request for a "try again with a longer budget" affordance, which would be a
   new user-initiated action rather than an automatic retry.
5. **A project start date moved past a stored deadline is unmeetable, not
   invalid** (§2.3). Falsified by a request to clear or clamp such deadlines on
   the project edit.

## §6 Implementation slices (ordered, TDD)

1. **Migration + column** — `work_item.deadline`, forward migration.
   **PROD MODE**: reviewed PR, not self-merged. Nothing else in this slice.
2. **`deadlineOffsetOf` + `previousWorkday`** in `libs/domain/src/workday.ts`,
   with the mirror property test of §1.3.
3. **Effective-deadline fold** — the ancestor min of §1.4, with §1.5's empty
   subtree and §1.7's two impossible kinds.
4. **`schedule()`'s seventh argument** — the predicate of §1.2 applied per slice,
   `Late by N workdays` per §3.1, and the byte-identical no-op proof over the
   whole Fast golden corpus with an empty map.
5. **Fast ordering** — minimum slack then earliest effective deadline before the
   existing priority tie-breaks (§3.1).
6. **API + realtime + undo** — §2.2's `422` boundary, the existing event, the
   existing undo stack (§2.4).
7. **Canonical input and contract-version bump** — §3.4. Plus a two-version
   retention _regression test_ (§4) — not a rule fix; the scoping already
   exists.
8. **Wire + `plan-infeasible` + TASK-221 copy** — §3.5's two schema additions
   with every tagged marker amended in the same commit, §3.3's state and
   payload, §3.6's revalidator clause, and the `Same project deadline …`
   rename with its tests.
9. **UI** — the Work item deadline cell, the `Late by N workdays` label, the
   `Plan infeasible · N work item deadlines` indicator.
10. **Gate** — corpus, cross-provider review, remote autotests.

## §7 Watched-red tests (the fault to inject is named)

Six, one per claim that a green suite would otherwise not defend:

1. **`lastWorkdayOf`'s `max` term dropped** in the deadline predicate (use
   `ceil(snapWorkdays(finish)) − 1` alone) → a zero-duration milestone starting
   at exactly offset `D + 1.0` must be reported **on time**, which is wrong.
2. **Milestone occupancy removed from the model** (§3.2) → the
   [milestone boundary test](/libs/wbs/adapters/solver-py/tests/test_model.py#L561)
   detects admission on the day after its deadline.
3. **`workdaysBetween` substituted for `deadlineOffsetOf`** (§1.3) → a Saturday
   deadline must grant two extra calendar days, and a pre-start deadline must
   silently become day zero.
4. **The ancestor fold folded with `max` instead of `min`** (§1.4) → a child
   dated earlier than its parent must be loosened to the parent's date.
5. **`infeasible` mapped onto `unknown`** in the status matrix (§3.5) → an
   infeasible plan must offer Retry.
6. **The seventh canonical-input argument omitted from the hash** (§3.4) → two
   plans differing only in a deadline must collide on one cache row, and the
   second must read the first's schedule.

Each is watched failing before the implementation lands, per AGENTS.md R5.

## §8 Review ledger (AC #5)

| Round       | Head       | Seat                                            | Verdict                                                                                                                           | Artifact                                                                            |
| ----------- | ---------- | ----------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------- |
| Sol attempt | `80d7081f` | `openai/gpt-5.6-sol`                            | **refused** — 465 ms, "Codex agent harness cannot enforce this conversation's tool policy". 14th consecutive refusal on this box. | none                                                                                |
| Gemini r1   | `80d7081f` | `bin/gemini-review.sh` (agy)                    | **failed** — exit 1 after 2 s, "Agent execution terminated due to error", zero verdict bytes                                      | stderr only                                                                         |
| Gemini r2   | `80d7081f` | `bin/gemini-review.sh` (agy)                    | **failed** — exit 1 after 3 s, identical                                                                                          | stderr only                                                                         |
| 1           | `80d7081f` | `anthropic/claude-fable-5` (AGENTS.md fallback) | **REQUEST CHANGES** — 2 Critical / 3 Important / 1 Minor                                                                          | `queue/reviews/t240-planning-peer-r1.txt`, verified, 13259 bytes, sha256 `bc5bf80a` |
| 2           | `b1858308` | `anthropic/claude-fable-5`                      | **APPROVE WITH CHANGES** — 0 Critical / 2 Important / 1 Minor; every round-1 Critical confirmed closed against source             | `queue/reviews/t240-planning-peer-r2.txt`, verified, 8942 bytes, sha256 `ffedb755`  |
| 3           | `bb6cca3f` | `anthropic/claude-fable-5`                      | **APPROVE WITH CHANGES** — 0 Critical / 1 Important / 2 Minor, all three closed at `6d4a` below                                   | `queue/reviews/t240-planning-peer-r3.txt`, verified, 7724 bytes, sha256 `9b29c15c`  |

**Rounds 2–3 dispositions.** r2 found two Importants, both true: (I1) the r1
disposition of I3 "corrected" a true statement into a false one — `git ls-tree`
shows no `libs/contracts/solver/` subtree at all, and the claim came from
reading `libs/contracts/`'s own listing and attributing it to a child; (I2)
8.7b's site 5 pointed at a DTO paragraph the workspace note does not contain,
sending an implementer at the review-ledger rows that 7.2b in the same document
forbids amending — re-pointed at note §3.2's self-declared authoritative
event/state table. r3 confirmed both closed and found one more: the sentence
rewritten to close I2(b) shipped its own false count ("both misses" where there
are three, dropping site 5 — the very site the item exists to protect), leaving
`tasks.md` and the spec delta numerically contradicting each other. Corrected.

**Four false counting claims in four rounds** — r1-M1, r2-I2(b), r2-I1's
directory listing, r3's "both". Every one was a claim _about_ these artifacts
rather than a claim _in_ them, and every one was found by re-reading source
rather than by re-reading the text. That pattern is the finding: in this
document, a sentence counting or locating something is the sentence most likely
to be wrong, and it does not announce itself.

**Round-1 dispositions.** Every finding was verified at the cited source before
being acted on, never on the seat's word.

| #   | Finding                                                                                                                                                                                                      | Verified                                                                                                                                                                                                                                                                  | Closed at                                                                                                    |
| --- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------ |
| C1  | Retention is _already_ scoped to contract version; this note's "existing latent defect" is false and its added requirement duplicates one that exists                                                        | **true** — the rule reads "delete every cache row of that project _for that contract version_" and retains per `(projectId, objective, contractVersion, inputHash)`; the draft had quoted the requirement's unscoped **title**                                            | `b1858308` — claim and requirement deleted, two-version survival kept as a regression test                   |
| C2  | Unqualified "INFEASIBLE → `plan-infeasible`" contradicts the standing "`invalid-output` at **any** stage" rule and would cache a later-stage engine failure as an unretryable "your deadlines cannot be met" | **true** — deadlines enter at stage 1, so only the first-stage case changes; a later-stage `INFEASIBLE` is still impossible on a correct engine and carries no offending-item certificate to name                                                                         | `b1858308` — first-stage only, standing clause + stage-status matrix added to the same-commit amendment list |
| I1  | The two normative lines mandating `Same deadline + …` are not scheduled for amendment; 8.9 covers shipped UI copy, not spec text                                                                             | **true**                                                                                                                                                                                                                                                                  | `b1858308` — `tasks.md` 8.9b                                                                                 |
| I2  | `plan-infeasible`'s integration surface: (a) the `status` CHECK constraints, (b) the Retry endpoint's answer, (c) the seventh `VariantState` member                                                          | **true**; (b) and (c) were already closed at `01c2b534`, one commit before the review published                                                                                                                                                                           | (a) `b1858308` 8.5c; (b)(c) `01c2b534` 8.7b–8.7d                                                             |
| I3  | Slices 7–8 assert a cache and a wire that do not exist at this head, so W2/W5/W6 have no owner                                                                                                               | **true, and the seat's evidence was right**: `git ls-tree` shows no `libs/contracts/solver/` subtree at all. My r1 disposition "corrected" this by reading `libs/contracts/`'s own listing and attributing it to a child — a false verified-at-source claim, caught by r2 | `b1858308` owner table; evidence corrected in r2                                                             |
| M1  | The six-argument sweep greps for a phrase three of the four artifacts do not contain                                                                                                                         | **true**, found independently by this run                                                                                                                                                                                                                                 | `cd919082` — four-location table + 7.2b protecting the ledger row                                            |

Two of the six (M1, and I2's (b) and (c)) were found and closed by this run
before the seat reported them; the seat found four this run had not, two of them
Critical, and C1 is a claim this design asserted about source that the source
contradicts.

Required: one-shot Sol (`openai/gpt-5.6-sol`) with explicit
`anthropic/claude-fable-5` fallback, plus the Gemini seat
(`bin/gemini-review.sh`, arg 4 = the reviewed worktree). Both publish through
`bin/review-artifact.mjs`; a returned summary is not a verdict. **The Gemini
seat failed twice at 2–3 s with zero output — the same failure lanes c and f
both recorded on 2026-09-03, so it is down box-wide rather than mis-called. It
is recorded as missing, never bought with a metered model.**
