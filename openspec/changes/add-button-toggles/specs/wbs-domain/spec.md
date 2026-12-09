## ADDED Requirements

### Requirement: A reference cell's add button closes what it opened

In Tags, Teams, Services, Types and Depends on, `+` SHALL toggle the search.
An empty directory or a row with every entry selected still has an open search.
Closing SHALL discard the same input as Escape or a click outside and SHALL
commit no untaken value. The button SHALL never take focus.

#### Scenario: a second press closes the list

- **GIVEN** a Tags cell whose `+` has been pressed once, so its picker's list is
  open
- **WHEN** the `+` is pressed again
- **THEN** the list SHALL be closed and the cell SHALL be at rest

#### Scenario: a second press closes a search that has no list

- **GIVEN** a Types cell whose directory holds no entry it can offer, so its `+`
  has opened the search with nothing under it
- **WHEN** the `+` is pressed again
- **THEN** the search SHALL be closed and the cell SHALL be at rest

#### Scenario: a third press opens it again

- **GIVEN** a Tags cell closed by a second press of its `+`
- **WHEN** the `+` is pressed again
- **THEN** the picker's list SHALL be open

#### Scenario: the press after a value is taken still opens

- **GIVEN** a Tags cell whose picker has just taken a value, leaving the box with
  the focus and no list open
- **WHEN** the `+` is pressed
- **THEN** the picker's list SHALL open

#### Scenario: the Depends on cell answers the same way

- **GIVEN** a Depends on cell whose `+` has been pressed once
- **WHEN** the `+` is pressed again
- **THEN** its picker SHALL be closed and the cell SHALL be at rest

#### Scenario: the button never takes the keyboard

- **WHEN** the `+` is pressed to open and then pressed to close
- **THEN** the focus SHALL be on neither press left on the button
