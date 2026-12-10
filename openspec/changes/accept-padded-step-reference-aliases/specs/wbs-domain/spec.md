## ADDED Requirements

### Requirement: Padded ordinal step-reference aliases resolve

At the current address revision the resolver SHALL accept code-only references and matching positive ordinals, padded or unpadded. Refuse zero, unsafe, out-of-range and mismatched ordinals. This release returned code-only output until the [successor](https://github.com/Prosperous-Unification/puni-00/blob/646f8bdd175eeb6d70ae7931bf122c8c55404ec1/openspec/changes/sortable-step-references/specs/wbs-domain/spec.md) changed its spelling.

#### Scenario: A padded alias resolves to the same node

- **GIVEN** a leaf numbered `010` and the second project step has code `impl`
- **WHEN** `010.s02-impl` is resolved at the current address revision
- **THEN** it returns the same step node ID as `010.impl` and `010.s2-impl`

#### Scenario: A padded ordinal cannot hide a mismatch

- **GIVEN** the second project step has code `impl` and the first has code `plan`
- **WHEN** `010.s02-plan` is resolved at the current address revision
- **THEN** it is refused as `alias_mismatch` and resolves no node

#### Scenario: Zero remains invalid

- **WHEN** `010.s00-impl` is resolved
- **THEN** it is refused as malformed and resolves no node
