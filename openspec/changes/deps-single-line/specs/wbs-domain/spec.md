## ADDED Requirements

### Requirement: The Depends on cell rests on one line

A resting Depends on cell SHALL fit on one line. Opening a populated picker SHALL
reveal all its chips and make their remove buttons focusable. The listbox and
hover card SHALL open outside the clipping strip. The card and the input’s
accessible description SHALL continue to name all dependencies.

For overflow, see “A resting chip line shows whole chips and counts the rest”
in `ui-review-table-chips`.

#### Scenario: seven chips, one line

- **WHEN** a row waits for seven others and the table is at rest in a browser
- **THEN** that row is the height of a row that waits for nothing

#### Scenario: a hidden chip is unavailable at rest

- **WHEN** more dependencies exist than can fit on the resting line
- **THEN** only fully visible chips can be pointed at, and every hidden dependency
  is available when the picker opens

#### Scenario: a clipped chip cannot take the focus

- **WHEN** the cell rests and Tab or a reader's focus walk passes it
- **THEN** no chip remove button takes the focus, and with the picker open —
  every chip on screen — the same buttons are focusable again

#### Scenario: the popovers stay outside the clipper

- **WHEN** the picker is open, or the card is shown
- **THEN** the listbox and the card are children of the positioned wrapper,
  not of the strip, and the listbox still opens over the rows below

#### Scenario: the full list is still reachable

- **WHEN** a pointer rests on a rested cell with chips, or a reader reaches
  the box with no pointer
- **THEN** the card names every dependency, and the box's description says
  `Waiting for …` with every one of them
