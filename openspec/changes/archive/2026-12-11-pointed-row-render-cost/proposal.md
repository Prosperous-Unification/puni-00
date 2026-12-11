## Why

On the original 28-row plan, pointing with the chart open cost 74–121 ms per row. The light visibly trailed the pointer when moving between the table and chart. [Measurements](verify.md)

## What Changes

Isolate the row light from plan cells and chart marks. Keep the active editor, draft and focus as the pointer crosses bars. Typing, dragging and refetch performance are outside this change.

## Capabilities

### Modified Capabilities

- [wbs-domain](specs/wbs-domain/spec.md)

## Impact

WBS plan table and Gantt rendering.
