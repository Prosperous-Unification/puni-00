## ADDED Requirements

### Requirement: Canonical step references sort in displayed step order

Coded nodes SHALL use `<effective number>.s<ordinal>-<immutable code>`. Pad the one-based display ordinal to the decimal width of the project step count so references sort lexicographically within a work item. Reordering or repadding changes the spelling and address revision while preserving node IDs and copied links. At the current revision, code-only and unpadded aliases return the canonical spelling. Uncoded steps have no readable reference.

#### Scenario: Three steps keep their displayed order

- **GIVEN** leaf `010` and project steps Plan, Impl and Review with codes `plan`, `impl` and `review` in that order
- **WHEN** its step nodes are read, resolved or copied from their open cells
- **THEN** their canonical references are `010.s1-plan`, `010.s2-impl` and `010.s3-review`

#### Scenario: The tenth step repads references

- **GIVEN** leaf `010` and nine project steps
- **WHEN** a tenth step is added
- **THEN** the first and tenth canonical references spell `010.s01-<code>` and `010.s10-<code>`, and sorting all ten strings lexicographically yields displayed step order

#### Scenario: Reorder changes spelling but preserves identity

- **GIVEN** a leaf step node has a stable step-node ID and a copied link
- **WHEN** its project step moves from position two to position three
- **THEN** its canonical reference and address revision change, and its step-node ID and copied link keep naming the same node

#### Scenario: Legacy input resolves to the new spelling

- **GIVEN** coded step Impl is second in a project of twelve steps and leaf `010` exists
- **WHEN** `010.impl`, `010.s2-impl` or `010.s02-impl` is resolved at the current address revision
- **THEN** each resolves to the same step-node ID and returns `010.s02-impl`
