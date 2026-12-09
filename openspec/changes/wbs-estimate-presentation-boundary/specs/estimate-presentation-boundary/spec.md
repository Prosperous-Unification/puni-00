## ADDED Requirements

### Requirement: Estimate presentation has an adjacent owner

The presentation module SHALL own the trio, presentation and sizing constants. The existing module keeps its public exports, outer cell, input, hooks, readings, header and unfolded columns. WBS lint limits both files.

#### Scenario: Existing registry and rendered cell

- **WHEN** the registry builds estimate columns and mounted callers render them
- **THEN** existing exports and DOM structure SHALL remain compatible, with no new wrapper element

### Requirement: Stored readings and detail callbacks remain precise

The card SHALL show stored values during editing. Opening details reads the latest callback, resolves the step only for an open card, and returns focus or throws for a missing target. Suppress equal finals and keep the parent trio quiet.

#### Scenario: Watched presentation faults

- **WHEN** duplicate finals are rendered, parent quiet styling is removed, card readings use draft text, or detail focus return is removed
- **THEN** the mounted estimate suite SHALL fail

### Requirement: Committed production size proof preserves other findings

The production evaluator SHALL remove only the estimate finding under the same roots and ceiling, with no new pins. Installed F7 and full hosted surveys remain separate acceptance checks.

#### Scenario: Committed oversized restoration

- **WHEN** a disposable committed selection restores the original oversized estimate column
- **THEN** the same selected-finding assertion SHALL fail and SHALL pass again for the exact good selection
