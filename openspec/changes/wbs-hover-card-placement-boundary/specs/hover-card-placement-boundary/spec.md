## ADDED Requirements

### Requirement: Framework-free placement boundary

The framework-free placement module SHALL own geometry, constants and types. Existing imports through `hover-card.tsx` stay compatible. WBS lint limits both files.

#### Scenario: Direct geometry and compatible component imports

- **WHEN** the node tier imports placement functions from the sibling and a component test imports them through the existing module
- **THEN** fixed-input outputs SHALL match the original arithmetic and all four reexported function identities SHALL match the sibling exports

### Requirement: Preserve measured rendering behavior

The component SHALL own React measurement, width, whole-row height, pointer behavior and the portalled z-index. [Geometry cases](/apps/wbs/fe-01/src/components/wbs/hover-card-placement.test.ts) pin placement arithmetic.

#### Scenario: Fixed placement measurements

- **WHEN** fixed geometry exercises flips, ties, clamps, viewport caps and scrolling floors
- **THEN** placements SHALL match the recorded coordinates

#### Scenario: Surface arithmetic fault

- **WHEN** the production below-mark gap addition is changed to subtraction
- **THEN** the geometry case SHALL reject top 222 instead of 234

### Requirement: Committed survey evidence preserves other outcomes

The installed evaluator SHALL compare the committed extraction with its wave 9 base under the same policy. Unrelated results and unevaluated rules must match. WBS100 certification and closure remain separate.

#### Scenario: Extracted candidate and restored oversized fault

- **WHEN** hosted serial evaluation runs on the candidate and a disposable committed candidate restoring the oversized hover-card file
- **THEN** the candidate SHALL remove only the selected finding and the same selected-finding assertion SHALL fail for the restored oversized file
