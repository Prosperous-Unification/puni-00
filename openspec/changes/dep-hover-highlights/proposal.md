## Why

A Depends on cell says `010 ✕ 030 ✕` — numbers. Finding the rows those
numbers name means reading the hover card and then scanning the Number
column. Dany's ask (2026-08-10, with screenshot): hovering the cell should
light every dependency's row in the table, and hovering one pill should
light that one row and emphasise its line in the card. Plan:
`docs/plans/2026-08-10-ux-batch-and-roadmap.md`, U4 — ordered after U3
`deps-single-line`, because after U3 a chip can be clipped out of sight and
the case has to be named, not discovered.

## What Changes

Hovering the dependency cell lights every visible row it names. Hovering a single pill narrows that light to its row and the matching card line. Leaving the pill restores the cell selection, and leaving the cell clears it. The card still names hidden dependencies. Use the same tint for pinned cells and the card. Preserve focus and cell mounts when hovering. [Hover tests](/apps/wbs/fe-01/e2e/hover-cards.spec.ts)

## Non-Goals

- No hover delay, no measurement, no scrolling a lit row into view.
- A clipped chip gets no synthetic hover target — cell-level hover already
  lights every row.
- The picker, listbox, chips' click/keyboard behaviour and U3's strip,
  fade and tab-order rules are untouched.

## Constraints

- The `columns` memo's deps stay `[roles, unfoldedRoles]`, pinned by the
  existing focus tests and a new negative.
- jsdom proves the state machine and attributes; the painted tint and real
  pointer moves are Chromium's (`e2e/hover-cards.spec.ts`, the `pixels` CI
  job, R5 #14–16).

## Capabilities

### Modified Capabilities

- `wbs-domain`: hovering a dependency lights the rows it names.

## Domain Terms

none

## Decisions Recorded

none

## Impact

fe-01 only: `wbs-table.tsx` (state, handlers, `<tr>` attributes),
`depends-card.tsx` (`emphasisedId`), `styles.css` (tint + rule),
`wbs-table.test.tsx`, `e2e/hover-cards.spec.ts`. No migration or
dependency.
