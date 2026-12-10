## Why

The folded step cell must keep its result and assignee readable. At 104px the typed trio can exceed the remaining space. The [September measurements](verify.md) record the original ellipsis treatment.

## What Changes

The [October table review](https://github.com/Prosperous-Unification/puni-00/commit/b5412f8cf0f8b1d4d49056e0ed175ae330d4c424) superseded the ellipsis. An overflowing resting trio yields all its text. Focusing the same input reveals the full value. The [browser cases](/apps/wbs/fe-01/e2e/plan-table-review.spec.ts) cover the table treatment.

## Non-Goals

Estimate calculation, storage and the hover card are outside this change.

## Constraints

Keep the 104px folded column, the assignee slot and the editable input.

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `wbs-estimate-cell`: Adds what a resting trio does when it does not fit beside the result and the assignee slot.

## Domain Terms

None.

## Decisions Recorded

None.

## Impact

The change affects only the WBS frontend's folded estimate-cell rendering and its jsdom and Chromium coverage. It changes no API, stored contract, dependency, migration, or deploy path.
