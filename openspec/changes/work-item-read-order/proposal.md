## Why

`WorkItemRepository.listByProject` answers in whatever order SQLite chose. That array is not
merely displayed: `slicesOf` walks it in order, and `deriveNumbers` sorts each sibling group
**stably** — so where two siblings share a `position`, the repository's order breaks the tie,
and the derived number is the third of `goesFirst`'s four tie-breaks. Two reads of an unchanged
project can hand Fast two different argument tuples and produce two different plans.

A tied position is legal and reachable, not hypothetical: `work_item_siblings`
(`schema.ts:562`) is a plain index with no uniqueness, and `placeAfter` appends at
`last + POSITION_STEP` from a group it read outside any lock (`place-sibling.ts:53`), so two
appends racing on one parent both compute the same number.

TASK-219 wrote `ORDER BY work_item.id` for this select and **took it back out on the PR 203
review**: imposing an order moves an existing project's dates on the deploy that ships it,
regardless of `optimization_enabled`. That is a real change over a real population and it does
not belong inside a solver-core PR unannounced. This is that change, said out loud.

## What Changes

Return work items ordered by ID. Index (project_id, id) for that read. Restore the three repository regressions removed in TASK-219. Run 13 recorded 31 passes and three failures without ORDER BY, then 34 passes with it. Measure and announce the deployment’s date movement for projects with tied sibling positions. [Repository tests](/libs/wbs/adapters/store-sqlite/src/work-item.db.test.ts)

## Non-goals

- **No repair of tied positions and no uniqueness constraint.** ADR 0016 records why: a
  migration over live `position` values does not remove the race that produces the tie, and a
  unique index turns that race into a failed write on a legal user action.
- Not making `placeAfter` re-read under a lock. Different subject, different change.

## Constraints

- Additive migration only; blue and green share one SQLite file during a swap.
- The optimized cache key is unaffected — `canonical-schedule-input` groups slices by work item
  rather than hashing the array it was handed, so nothing in TASK-219 rests on this.
