## ADDED Requirements

### Requirement: SQLite CI covers the complete test inventory across three timed leaves

CI SHALL select exactly three SQLite leaves when a validated full or affected plan selects the SQLite project. Every selected leaf SHALL run its distinct Bun file shard with canonical coverage and timeout settings. A current file without historical timing SHALL still run. GitHub SHALL require success from all selected leaves. One leaf SHALL own the project's full-mode lint, typecheck and build, or affected-mode typecheck and build.

#### Scenario: Whole-file scheduling preserves the workload

- **WHEN** a selected checkout contains present, newly added and type-only test files
- **THEN** the three executions together discover every canonical file exactly once, preserve real failures and coverage, and retain separate per-attempt logs

#### Scenario: A required input or leaf fails

- **WHEN** a timing profile is absent or malformed, or any selected leaf fails or is cancelled
- **THEN** the gate refuses success
