## ADDED Requirements

### Requirement: A row's depth is visible past the Number column's cap

The outline SHALL keep successive levels distinguishable while preserving the
Number column’s display envelope. Number stops at its cap and Name carries the remaining indentation. The Gantt label rail takes the full indent. Phone cards cap their
margin so deep rows leave space for their labels.

#### Scenario: two levels past the cap, in the table

- **WHEN** a plan is nested six levels deep and drawn in a browser
- **THEN** the sum of the Number cell's indent and the Name box's offset from
  its own cell's edge is strictly greater at every level than at the level
  above, depth 5 and 6 included

#### Scenario: the Number column never outgrows its width

- **WHEN** a row sits deeper than the stated deepest indent level
- **THEN** its Number cell's indent equals the deepest level's, flat, and the
  envelope measurement of the Number column is unchanged

#### Scenario: the label rail steps at every level

- **WHEN** rows at depth 4, 5 and 6 are drawn on the Gantt panel's label rail
- **THEN** each label's indent is one step deeper than the level above —
  uncapped, where the capped indent drew all three flush

#### Scenario: a card stops at the cards' own cap

- **WHEN** rows at depth 5, 6 and 7 are drawn as mobile cards
- **THEN** the depth-6 card is one step deeper than the depth-5 card, and the
  depth-7 card draws at the depth-6 margin
