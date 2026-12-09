## Why

Dany, 2026-09-03: **Save the plan, so a plan from two weeks ago can be looked at
again and compared with today's.** Early planning is uncertain; the question
afterwards is "what did we think then, and what moved".

Nothing in the product can answer it. Measured on `main`: `plan_event`
(`schema.ts:1767`) is a log of **commands**, not of state, and is pruned at 365
days (`repository/index.ts:1893`). Dates are never stored at all — `schedule()`
(`libs/domain/src/schedule.ts:1771`) is a pure function recomputed from live rows
on every read. And `project.revision` (`schema.ts:215`) deliberately does not
move for work items (`schema.ts:207-211`), so "the plan as of revision N" is not
expressible.

Dates cannot be recovered later: re-deriving a September plan with November
scheduler code restates history.

## What Changes

Save a named, project-scoped copy by value within one SQLite read snapshot. Independently version and hash canonical input and the optional frozen schedule, including offsets, dates and algorithm identity. Check the hashes on every read. Support listing, reading, renaming and deleting. Compare two sides in either order through one projection. Each side may be a saved ID or current. [Stored-plan read tests](/apps/wbs/be-01/src/service/saved-plan-read.db.test.ts)

## Non-goals

- **No restore, no branching, no merge, no partial apply.** Inspection and
  comparison only.
- No retention or pruning: only an explicit delete removes one.
- No rewriting of a stored body, ever — including when a person leaves the live
  plan (Dany chose `keep`: old records stay truthful about who owned what).
- Not the August `plan_snapshot_figure` scope — estimate/actual numbers only,
  blind to an added item, a reparent, an ownership change and every date.

## Constraints

- Blue and green share one SQLite file: additive forward migration, non-empty
  `down.sql`, `ON DELETE CASCADE` to project so an old node's
  `DELETE FROM project` is never blocked, and a clean disabled state on nodes
  that predate the routes.
- A save must never starve live editing, and permanent records must never grow
  the shared file without bound.
