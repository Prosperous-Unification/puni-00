## MODIFIED Requirements

### Requirement: Pointing a row never remounts a cell

Pointing SHALL preserve mounted cells, editor focus and uncommitted drafts. Only rows gaining or losing the light, the Gantt light layer and state-routing shells may re-render. [Mounted cells and editors](/apps/wbs/fe-01/src/components/wbs/plan-chart-seam.test.tsx) · [Gantt marks](/apps/wbs/fe-01/src/components/wbs/gantt-panel.test.tsx)

#### Scenario: an open editor survives the pointer crossing the chart

- **WHEN** the pointer crosses several bars during an uncommitted edit
- **THEN** the same editor retains focus and the draft.

#### Scenario: pointing a row re-renders no unrelated row

- **WHEN** all rows are visible and the chart points a different row
- **THEN** only cells in the newly lit or unlit row may render.

#### Scenario: pointing a row re-renders no Gantt mark

- **WHEN** the pointer moves between plan rows
- **THEN** the pointed band and label rail update. Bars, gridlines, dependency links, carets, zebra bands and axis cells retain their renders.

#### Scenario: the light still lands after the isolation

- **WHEN** the pointer crosses from a table row to a different Gantt line
- **THEN** only the destination table row, Gantt band and label are lit.
