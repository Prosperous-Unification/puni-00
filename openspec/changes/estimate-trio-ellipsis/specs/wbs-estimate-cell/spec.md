## ADDED Requirements

### Requirement: A staffed cell keeps its result and assignee readable

When the typed trio overflows a folded step cell, the cell SHALL hide the resting trio text and keep the result and assignee readable.

#### Scenario: A wide trio stands beside a fractional result and an assignee

- **WHEN** a folded step with the trio `20/24/30`, the result `24.3` and a named assignee is at rest
- **THEN** the overflowing trio text is hidden and the input retains its full value
- **THEN** the result's and the assignee's boxes are drawn inside the cell and the row stays one line high

#### Scenario: The same cell is being typed in

- **WHEN** the cell takes the focus
- **THEN** the input shows the typed text and its entire value remains available for editing
