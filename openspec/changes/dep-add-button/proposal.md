## Why

Adding a dependency has only ever been discoverable by knowing that the
Depends on cell is a box. A rested cell says `010 ✕ 030 ✕` and a fade —
chips, a removal each, and nothing that says another one can be added; the
one thing that starts the flow is an unlabelled sliver of `<input>` behind
the chips, which since `deps-single-line` is as narrow as the crowd leaves
it. Dany, 2026-08-11: "for depends on cells let's add an always visible
small btn in the cell that will trigger adding the dep."

## What Changes

Place a visible, chip-sized + button first in the dependency strip, where clipping cannot hide it. Clicking it focuses the existing search box and opens its picker. Prevent mousedown from blurring the box so activation preserves typed search. Keep the button out of the tab order and support click-only activation. [Dependency cell tests](/apps/wbs/fe-01/e2e/deps-cell.spec.ts)

## Non-Goals

- No hover-reveal, no row-hover fade: always visible is the ask.
- The picker, listbox, chips, card, fade, tab routing and the dependency
  hover machinery are untouched.

## Constraints

- The `columns` memo's deps stay `[roles, unfoldedRoles]`.
- Rest height and the clip are Chromium's (the `pixels` job, R5 #14–16).

## Capabilities

### Modified Capabilities

- `wbs-domain`: the Depends on cell offers a visible way to add.

## Domain Terms

none

## Decisions Recorded

none

## Impact

fe-01 only: `wbs-table.tsx` (the button), `styles.css` (its quiet, and the
chip rules scoped off it), `wbs-table.test.tsx`, `e2e/deps-cell.spec.ts`.
No migration or dependency.
