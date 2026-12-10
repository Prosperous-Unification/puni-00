## Why

A step node's work is retried, reviewed in rounds and run overnight, and the only record is a
two-word statement plus a date-only pair on the work item (WBS 020.10). Batch 1's "two dead,
six defective" runs are invisible to a start/end pair, and no fact in the product carries a
time of day or a zone.

## What Changes

- Store each numbered step-node attempt with start/end instants, outcome (succeeded, failed or cancelled), executor, reference and note. End and outcome stay null while running. Preserve attempts on hand-down.
- Journal start, end and remove with verbatim inverses over HTTP, batch and MCP. Permit one running attempt. Refuse starts on done nodes, future instants and ends before start. Default `at` to now. Attempts do not change progress.
- Derive node and leaf spans. Fill empty fact dates from first start and last end, falling back to the act’s day in the project IANA timezone (default UTC).
- Show attempts and actions in the step card. Export attempts and timezone. Guard rollback over attempt rows and check the outcome vocabulary on swap.

## Non-Goals

Node readings and glyphs (`step-node-readings`); attempt marks (`gantt-attempt-marks`); the
engines reading attempts (`forecast-remaining-work`); an actor kind on the write stamp;
participation and node holds (010.4.13.3, `configure-project-step-workflows`); backfilling old facts; a second clock beside `at`.

## Constraints

Additive migration; blue and green share SQLite. `step_progress`'s `CHECK` and `plan_event`'s
prune are untouched. Row facts stay date-only (ADR 0024). Under the default `UTC` every
existing fill, test and golden value is byte-identical. Versions and the stamp are allocated
at packet time (`design.md`). Depends on nothing in flight.

## Capabilities

### New Capabilities

none

### Modified Capabilities

- `wbs-domain`: attempts, outcomes, spans, project timezone, fact fills, the card.
- `plan-command-registry`: three new command kinds.
- `plan-import`: attempts and timezone in the plan document.
- `saved-plans`: timezone in the captured settings; no attempts.
- `deployment-pipeline`: guarded `down.sql`, rollback CLI, swap vocabulary.

## Domain Terms

Progress, Hours fact, Fact start, Fact end (rewritten); Attempt, Attempt outcome, Project
timezone — applied to `CONTEXT.md` by task 0.2 from the glossary delta.

## Decisions Recorded

[ADR 0045](/docs/adr/0045-an-attempt-is-the-unit-of-execution-history.md).

## Impact

`@wbs/domain`, `@wbs/core`, contracts and MCP, be-01 (migration, CLIs, settings route),
`tools/tool-remote-scripts` (swap), fe-01 (settings, step cell card).
