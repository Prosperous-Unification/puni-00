## ADDED Requirements

### Requirement: Bounded export value model

The framework-free model SHALL remain importable through `plan-export.ts`. WBS lint limits both files. The [type and byte checks](/apps/wbs/fe-01/src/components/wbs/plan-export-bytes.test.ts) cover the public contract.

#### Scenario: Installed evaluator accepts the extracted boundary

- **WHEN** the installed Twilight Burokrat evaluates the exact committed candidate
  with the existing survey policy and F7 selector
- **THEN** only the writer finding SHALL disappear. Unevaluated entries stay identical. Restoring the oversized writer SHALL fail the comparison.

### Requirement: Export behavior survives model extraction

The four writers SHALL preserve document bytes. Formatting, escaping, caches and filenames stay with their existing owners.

#### Scenario: Existing public consumers remain valid

- **WHEN** the frontend typechecks existing table, action and Mermaid consumers
- **THEN** all six public types SHALL compile at the original import path

#### Scenario: Fixed input retains every document byte

- **WHEN** the fixed plan contains quotes, pipes, newlines and fences
- **THEN** CSV, Markdown, Mermaid and bundled Mermaid SHALL match the original fingerprints and writer suites
