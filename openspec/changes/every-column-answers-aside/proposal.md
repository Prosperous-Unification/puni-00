## Why

Dany, 2026-09-10, twice in one afternoon: **"can you please include ALL columns and their
tooltip pop-ups in this left/right schema?"**, and about the notes: **"(1) to be way wider to
the right (2) to also not cover the cells from same row - because i wanna see them for this
item to have full context"**.

Two columns' pop-ups were still standing over the rows they explain. The **hint layer** is one
of them and it is most of the table: `data-hint` and `data-fact` marks are the pop-up for the
drag grip, the row number, Deadline, Finish, Float, In parallel, Not before, Service and the
estimate cells, and every one of those opened _under_ its mark. The **notes preview** is the
other, and it is a different question: a document about a work item is read against that item's
own dates and estimates, so what it must not cover is its **own row**.

## What Changes

Place hints beside marks inside the plan frame. Flip left or clamp to the frame when necessary. Toolbar hints keep their position below the control. Place the notes preview below its row and past its cell, with width bounded by the frame. The measured example grew from 260px to 882px. [Placement scenarios at this revision](specs/wbs-domain/spec.md)

## Non-goals

- The Gantt's own anchored cards keep opening under their bar. A bar is as wide as the work it
  draws, and a card beside one that fills the chart has nowhere to stand.
- No change to when any card opens or closes, or to what it says.

## Constraints

- `asidePlacement` is pure and unit-tested; that a real mark is measured by it is a browser
  fact.
- The preview's width needs `width: max-content`: shrink-to-fit measures the room between
  `left: 100%` and the **cell's** right edge, which is 4px.
