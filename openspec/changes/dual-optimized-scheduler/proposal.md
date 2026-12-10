## Why

The scheduler is one deterministic millisecond pass (Fast) with no notion of optimality. Its dates are usable but never ordered against the two objectives Dany cares about — priority-first and finish-first. He wants an optional mode that computes better schedules with a real constraint solver, leaving Fast the default and the sole fallback.

## What Changes

Keep Fast available immediately. Enabling optimization starts missing Priority-first and Finish-first CP-SAT solves through the short-lived Python CLI. Disabling it cancels work. Persist engine and objective selection. Validate and cache each result or failure by exact project input, objective, contract version and budget. Commit a newly stored result and its event together. Show deadline and order comparisons, pending work, and manual retry. [Indicator tests](/apps/wbs/fe-01/src/components/wbs/optimization-cue.test.tsx)

## Non-Goals

- No daemon, port, sidecar, outbox, or background service.
- No proven-optimality claim — best-found only.
- No timer auto-retry, toast, or modal.
- No per-user objective; the capacity/floor finding stays open.

## Constraints

- Backward-compatible migrations (blue/green share one SQLite file).
- `solverBudgetMs` default 60000; caps of 4 solver processes per project and 16 global, enforced in SQLite so co-existing releases share one budget.
- The Input hash is exactly `schedule()`'s arguments; Engine, Objective, the toggle, the display variant and the budget are excluded.
- Two migrations land under `apps/be-01/drizzle/`, a prod-mode path: reviewed PRs, no self-merge.
- Builds and autotests run on h2puni or CI, never locally.

## Capabilities

### New Capabilities

- `scheduler-optimization`: dual-objective optimization, selection, caching, events, and the indicator.

### Modified Capabilities

- (none)

## Domain Terms

- Seventeen glossary terms added to CONTEXT.md; `design.md` names each.

## Decisions Recorded

- none (settled by Dany; see `design.md`)

## Impact

- be-01 (coordinator, cache, project settings, event), fe-01 (toggle, selectors, indicator), new `wbs-solver` package. Adds OR-Tools to the deploy image.
