## Why

Agent steps run in minutes and human steps in days, and the estimate table knows only
fractional days. R6 and the 2026-09 field data (WBS 020.09) show whole-day rounding and an
invented hours-per-day convention padding agent work: a 40-minute step has no honest
spelling today.

## What Changes

- Steps default to workdays. Minute steps accept whole minutes in the existing trio. Apply the allowance, then round to a whole minute. Workday estimates retain ADR 0011 rounding.
- Schedule minutes / 480 through `WORKDAY_MINUTES` on the workday axis.
- Refuse unit changes with existing estimates and report their count. Use `showDuration` across the table, cards, chart and exports.
- Carry units in plan documents, saved plans, MCP and spreadsheets. Ship an additive migration pair. Refuse incompatible rollback and swap.

## Non-Goals

Executor kind, working window, agent calendar, instant axis (`agent-calendar-instant-axis`);
points, tokens, sizes (`measures-vocabulary-and-size-templates`); sub-day rungs
(`sub-day-gantt-axis`); solver wire schema, solver quantum or Python changes; scheduler
algorithm changes; a project-level unit or minutes-per-day setting; a unit on the estimate row.

## Constraints

The column is additive with a default that is a fact (`workdays` is the only unit that ever
existed); blue and green share SQLite mid-swap. `MAX_ESTIMATE_MINUTES = MAX_ESTIMATE_DAYS ×
480` keeps the solver's 32-bit axis; the solver quantum (a 48th of a workday, 10 minutes)
applies only at the CP-SAT boundary. Allocations in `design.md` are document 8, canonical
input 6, scheduler contract 16 and migration `20261012130000_add_step_estimate_unit` (final
collision check open). Old workday arithmetic and schedule outputs stay unchanged. Contract
tag/cache identities may change at 16, and canonical input 6 adds the versioned estimateUnit
field, so request hashes and canonical identities may change; solver schema/quantum stay fixed.

## Capabilities

### New Capabilities

none

### Modified Capabilities

- `wbs-domain`: estimate unit, per-unit charge, placement, unit-change refusal, `showDuration`.
- `plan-command-registry`: `setEstimate` takes whole minutes on a minute-unit step; step
  create and patch take `estimateUnit`.
- `plan-import`: the plan document carries each step's unit.
- `saved-plans`: the canonical input carries each step's unit.
- `deployment-pipeline`: additive migration, guarded `down.sql`, swap vocabulary.

## Domain Terms

Estimate, Charged estimate, Estimate rounding (rewritten); Estimate unit, Workday minutes —
applied to `CONTEXT.md` by task 0.2 from `puni-plan/batch-10/interviews/glossary-delta.md`.

## Decisions Recorded

[ADR 0042](/docs/adr/0042-an-estimate-unit-belongs-to-the-step-and-rounding-follows-it.md);
ADR 0011 stays accepted, narrowed to workday-unit steps.

## Impact

`@wbs/domain`, `@wbs/core`, contracts and MCP schemas, be-01 (migration, CLIs, step route),
`tools/tool-remote-scripts` (swap), fe-01 (steps settings, cells, cards, Gantt card, export).
