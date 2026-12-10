# design — `status-at-a-glance`

## Context

The prior status feature folded per-step progress into a row reading. This design
keeps that reading visible when the Status column is hidden.

## Goals / Non-Goals

Goals: the strip, the tint, the glyph column in the pinned block, the completion prompt,
clearing fact dates on `unknown`. Non-goals: a time of day (ADR 0024), a default-visible
Status column, any change to per-step statements or to the engine.

## Decisions

### D1 — `unknown` clears the fact end of what read done

Compare each row's status before the act. Clear both fact dates only where the
prior reading was Done. This preserves typed dates on unfinished work. The
[command tests](/libs/wbs/application/core/src/service/work-item-status-command.test.ts)
check the scoped write and undo.

### D2 — The row states its status, and paints two things off it

The tint and highlight are separate paint layers so a reader can see status
and the current row highlight together. The [stylesheet](/apps/wbs/fe-01/src/styles.css)
and [pinned background](/apps/wbs/fe-01/src/components/wbs/table-frame.ts) share that rule.

### D3 — Status is the third pin

The [table frame](/apps/wbs/fe-01/src/components/wbs/table-frame.ts) defines the pinned
order, width and hidden default. The keyboard walk uses the same column order.

### D4 — The cell is a glyph with the word in its name

The glyph stays compact. The visible card spells out the reading, and the
control's accessible name identifies the row. The
[cell tests](/apps/wbs/fe-01/src/components/wbs/plan-cells.test.tsx) exercise the distinction.

### D5 — The completion prompt is the write

The [completion prompt](/apps/wbs/fe-01/src/components/wbs/completion-prompt.tsx)
owns date defaults and validation. The caller returns focus to the triggering
cell because the picker item unmounts when the prompt opens.

## Risks / Trade-offs

- A drop target hides the strip for the length of a drag. Accepted over a pseudo-element,
  whose containing block inside a sticky table cell is browser-dependent.
- Editing a recorded date in the prompt adds a separate undo step. This preserves the
  fill-only behavior of `setStatus`.

## Test strategy

The mounted [cell tests](/apps/wbs/fe-01/src/components/wbs/plan-cells.test.tsx)
check the write order and focus. The [Chromium status suite](/apps/wbs/fe-01/e2e/status.spec.ts)
checks rendered paint, focus, and placement. The [frame tests](/apps/wbs/fe-01/src/components/wbs/table-frame.test.ts)
check pin offsets and the shared background expression.
