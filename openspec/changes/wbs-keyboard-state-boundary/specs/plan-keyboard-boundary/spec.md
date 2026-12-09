## ADDED Requirements

### Requirement: Bounded keyboard state and effect ownership

The state module SHALL own keyboard state and standing effects. Its two hooks and arm window retain identity through `use-plan-keyboard.ts`. WBS lint limits both files. Handlers, navigation and callers stay in place.

#### Scenario: Installed evaluator observes the bounded extraction

- **WHEN** the installed evaluator checks exact committed base and candidate with unchanged policy
- **THEN** only the keyboard F7 finding SHALL disappear. All other findings and unevaluated rules must match. Restoring the oversized file SHALL fail the comparison.

### Requirement: Keyboard lifecycle survives extraction

Keyboard state, listeners, timers and toast cleanup SHALL preserve the existing lifecycle.

#### Scenario: Hidden Plan shortcuts stay inactive on Board

- **WHEN** Board is visible and the hidden Plan receives window shortcut events
- **THEN** undo, redo and cheat sheet SHALL remain inactive

#### Scenario: The delete arm toast ends with its arm

- **WHEN** a delete arm ends by Escape, focus change or completed deletion
- **THEN** its promise toast SHALL be dismissed
