## Why

Dany asked (2026-09-20) for estimation in alternative measures — tokens, story points, sizes.
Today `step_measure` knows three metrics behind a `CHECK` that cannot widen, the batch-1
token facts hold one tool's "tokens used" (2.8 % of the tokens processed), and sizes live in
planners' notes, mapped to figures by hand.

## What Changes

- Store non-negative integer points per step node in additive `step_points`. The existing metric CHECK cannot widen. Use the existing set/clear commands and sum points on roll-up.
- Count all processed tokens, including cached input and reasoning output. Recover batch-1 actuals from session files.
- Seed editable project templates S, M, L and XL. Each step gets a trio in its unit and an optional token estimate. Apply to one node through ordinary estimate and measure writes in one journal entry. Reject mismatched units. The size itself stays unstored.
- Show per-metric leaf coverage in the parent hover card. The column shows days. Measures do not drive scheduling.

## Non-Goals

A money metric or rate card; velocity or any conversion between measures and time; points as
an estimate unit; storing the chosen size or re-applying a template; widening `step_measure`'s
`CHECK`; a second token metric.

## Constraints

Three additive tables with `down.sql` dropping them, the loss named; an older image never
reads them, so no swap guard. The `step_measure` table is untouched. Versions and the migration
stamp are allocated at packet time (`design.md`). Golden corpora, request hashes and identity
oracles stay byte-identical. Requires `estimate-units` (a template row carries the unit).

## Capabilities

### New Capabilities

none

### Modified Capabilities

- `wbs-domain`: points estimate, token definition, size templates, measure coverage.
- `plan-command-registry`: `setMeasure` takes `points_estimate`; new `applySizeTemplate`.
- `plan-import`: the plan document carries points and size templates.
- `saved-plans`: the canonical input carries points measures.
- `deployment-pipeline`: additive migration and its `down.sql`.

## Domain Terms

Metric, Token estimate, Token fact, Hours fact (rewritten); Points estimate, Size template,
Measure coverage — applied to `CONTEXT.md` by task 0.2 from the glossary delta.

## Decisions Recorded

[ADR 0044](/docs/adr/0044-measures-do-not-drive-the-schedule-yet.md); the
`step_points` shape is in `design.md` (ADR 0032 holds the CHECK-widening posture).

## Impact

`@wbs/domain`, `@wbs/core`, contracts and MCP, be-01 (migration, template routes, seeding),
fe-01 (step cell card, hover card, settings section), one wbs-dev data task.
