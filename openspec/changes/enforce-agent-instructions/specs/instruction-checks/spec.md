## ADDED Requirements

### Requirement: Agent conventions have executable checks

The repository SHALL detect new forbidden production TypeScript bindings, oversized active intents whose [text or governing schema policy changed](/tools/tool-git-hooks/src/hooks/intent-cap.ts), and a root instruction alias that loses its canonical target. TypeScript lint SHALL reject a proof label that explicitly describes its observation as pending.

#### Scenario: Change an existing project

- **WHEN** a contributor introduces a forbidden binding while editing a file with legacy bindings
- **THEN** CI identifies the new binding and allows an unchanged legacy binding and a public property key

#### Scenario: Edit planning input

- **WHEN** an affected intent exceeds the word cap after template comments are excluded
- **THEN** CI rejects it and identifies the intent

#### Scenario: Remove the explanation for a production type assertion

- **WHEN** a contributor removes the adjacent rationale from an unchecked assertion
- **THEN** CI reports its source location

#### Scenario: Add an empty scenario to a live contract

- **WHEN** an added or edited scenario contains only an authoring comment
- **THEN** CI identifies the missing content and accepts a scenario containing an authored outcome

### Requirement: Migrated commands remain available on request

Each client SHALL advertise each OpenSpec workflow once. Claude advertises the `opsx:` command and accepts the long skill name explicitly. Codex advertises the canonical skill and accepts its migrated wrapper explicitly.

#### Scenario: Load the default skill catalog

- **WHEN** the client initializes the repository skills
- **THEN** exactly one name per workflow appears in implicit discovery, and the explicit alias delivers the same workflow

### Requirement: Explicit execution selection

The Compose deployment planner and remote bundle installer SHALL treat an explicitly false execution selection as a dry run and reject unsupported execution values before proceeding.

#### Scenario: Supply a false execution flag

- **WHEN** an operator supplies `--execute=false` to either command
- **THEN** it prepares a dry run without authorizing remote changes
