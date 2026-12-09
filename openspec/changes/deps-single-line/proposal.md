## Why

Wrapping a row’s dependencies pushes the rows below it out of alignment.
The user still needs access to every dependency when the cell is crowded.

## What Changes

Keep the resting strip on one line. Opening the picker reveals the chips.
The October `ui-review-table-chips` decision superseded the original fade.

## Non-Goals

Dependency hover highlighting belongs to `dep-hover-highlights`.

## Constraints

Preserve the accessible dependency list, keyboard removal and popover placement.
Measure row height and hit targets in a browser.

## Capabilities

### Modified Capabilities

- `wbs-domain`: the Depends on cell rests on one line.

## Domain Terms

none

## Decisions Recorded

none

## Impact

WBS plan table.
