## Why

A normal WBS pull request can spend nearly two hours on affected validation. Authors need functional feedback and a way to merge ordinary changes sooner, with complete affected integration validation available at a chosen checkpoint.

## What Changes

- Run a stable fast PR check on the checked-out synthetic merge. Include repository checks and real WBS HTTP, SQLite and browser workflows.
- Allow a manual complete affected run from an explicit immutable base to the exact checked-out commit. Execute complete targets for selected projects and retain applicable full browser coverage.
- Qualify the new check alongside current required checks before repository rules are changed.

## Non-Goals

Application behavior changes, automatic publication or changes to the existing full repository run.

## Capabilities

### Modified Capabilities

- `change-aware-ci`: functional PR feedback and explicit cumulative affected integration validation.

## Priorities

p10 covers critical repository and product behavior, with a required verdict on every CI run, affected smoke targets on routine comparisons, and all smoke targets for manual p20 and full p30. p20 runs complete Nx-affected validation on demand. p30 validates the full workspace daily and on demand.

The Devsync Performance case verifies that setup, services and the Playwright phases receive the intended environment when the host supplies a private scratch directory. Reuse the existing case in affected p10 so the check runs on PRs that reach the Performance path.

The Kubernetes schema smoke reuses the existing seed and rollback cases to catch drift between the migration files, the seeded database ledger and the captured rollback set.

## Ordinary browser teardown

The ordinary WBS browser stack can report passing cases with its SQLite fixture still present. Give the smoke, Nx and Dash runners a per-invocation fixture directory and require release before accepting results. Preserve unresolved state for diagnosis and retain the existing Performance service descriptors.
