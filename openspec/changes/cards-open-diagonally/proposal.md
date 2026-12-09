## Why

Dany, 2026-09-10, three asks in one message:

1. **"can you make it so that all on-hover pop-ups over cells - all display diagonally? like to
   make both the on-hover element available for vertical scroll of mouse & the whole row seen
   for context on all columns of the row"**
2. **"make it available to switch cursor and hover over the md preview if moving cursor fast"**
3. **"when you click on title cell and note field expands - the right half of the row is a md
   preview which is same as in the on-hover md preview"**

The cards stood beside their cell — the column was clear, the row was not — except the notes
preview, which had already been moved below its row. One rule for all of them is what (1) asks
for, and it is the rule the preview was given: past the cell **and** past the row.

Then, 2026-09-11: **"implement 'diagonal' pop-up for ALL columns including PRIO, not before,
deadline, end, slack; ALL of them, must have same look and feel"**. Those columns have no card
of their own — the **hint layer** is their pop-up, and it had been given the placement of the day
before: beside the mark, tops aligned. Column clear, row covered, one day later. And "same look
and feel" turned out to be two claims: the hint layer's card is **portalled**, so it was drawn
in the user agent's `Times / 16px` beside every in-cell card's `sans-serif / 13px`.

## What Changes

All cell cards, including portalled hints, clear the cell horizontally and the row vertically, fit the frame and share the table typography. Keep links, preview and dependency cards reachable for 300 ms. Render notes beside the open Name editor with the hover renderer. This supersedes the previous beside-the-mark placement. [Column placement tests](/apps/wbs/fe-01/e2e/card-lanes.spec.ts)

## Non-goals

- No change to what any card says, when it opens, or the toolbar's own hints.
- The panel beside the editor is not a card: no `role="tooltip"`, no pointer, no placement logic.

## Constraints

- The panel's text is the **panel's** state. Held in the cell it re-renders the uncontrolled box
  on every keystroke, which `plan-row-render-cost.test.tsx` and a keyboard test both catch.
