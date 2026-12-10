## MODIFIED Requirements

### Requirement: One pointed row, and each face lights the other's answer

Pointing SHALL immediately light at most one work item across its table row, Gantt label and band. Both stripes use the Depends on tint. A focused bar supplies the light when the pointer leaves. Table scrolling holds its published pointer until scrolling settles. A bar opens details after the usual delay. [Pointer transitions](/apps/wbs/fe-01/src/components/wbs/pointed-row-store.test.ts) · [Rendered gestures](/apps/wbs/fe-01/e2e/hover-cards.spec.ts)

#### Scenario: hovering a bar lights its row label, its band and its table row

- **WHEN** the pointer rests on a bar with all rows visible
- **THEN** its table row, Gantt label and band are lit.

#### Scenario: hovering a table row lights its Gantt label and band, and itself

- **WHEN** the pointer rests on a table row
- **THEN** its table row, Gantt label and band are lit.

#### Scenario: an alternating row lights the same colour as an unbanded one

- **WHEN** the pointer moves between opposite table stripes
- **THEN** their pointed colours match.

#### Scenario: the empty part of a Gantt row points that row

- **WHEN** the pointer rests on the line beyond its bar
- **THEN** all three lights identify that row and the bar details stay closed.

#### Scenario: a row nobody has estimated still points

- **WHEN** the pointer rests on an unestimated row’s Gantt line
- **THEN** both panes light that row, including when the chart draws a placeholder.

#### Scenario: the light moves rather than accumulating

- **WHEN** the pointer moves between bars on different rows
- **THEN** only the second row stays lit.

#### Scenario: leaving clears the light

- **WHEN** the pointer leaves both faces with no bar focused
- **THEN** both faces clear their lights.

#### Scenario: a bar's other roles are not lit

- **WHEN** the pointer rests on one of two role bars on the same work item
- **THEN** both faces light the row and the other bar retains its resting appearance.

#### Scenario: pointing scrolls nothing

- **WHEN** the pointer rests on a bar whose table row is out of view
- **THEN** both panes retain their scroll positions and its label and band light.
