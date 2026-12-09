## ADDED Requirements

### Requirement: K1 every service declares exactly one kind

Every service file SHALL declare exactly one kind, by its filename suffix or by an entry in the classification file, and SHALL NOT carry both.

#### Scenario: [SERVICE-TAXONOMY-001] A service has no kind

- **GIVEN** a candidate service file
- **WHEN** it has neither a kind suffix nor a classification entry
- **THEN** the inventory fails and names the path

#### Scenario: [SERVICE-TAXONOMY-002] A service has two declarations

- **GIVEN** a candidate service file with a kind suffix
- **WHEN** the classification file also names it
- **THEN** the inventory fails and names the path

#### Scenario: [SERVICE-TAXONOMY-003] A suffix declares one kind

- **GIVEN** a candidate service file with exactly one kind suffix
- **WHEN** no classification entry also names it
- **THEN** the inventory passes that file

### Requirement: K2 delivery imports only its allowed dependencies

Delivery SHALL follow the frontend or backend [import matrix](/docs/superpowers/specs/2026-09-19-code-organization-design.md#import-matrix) for its runtime.

#### Scenario: [SERVICE-TAXONOMY-004] A component reaches through its feature

- **GIVEN** a frontend delivery component
- **WHEN** it imports a resource-service
- **THEN** the direction check fails and names the import

#### Scenario: [SERVICE-TAXONOMY-005] A component uses its allowed dependencies

- **GIVEN** a frontend delivery component
- **WHEN** it imports a feature-service, the domain library, contracts types and React
- **THEN** the direction check passes those imports

#### Scenario: [SERVICE-TAXONOMY-006] Contracts values differ by delivery runtime

- **GIVEN** the same runtime value exported by the contracts library
- **WHEN** a frontend component imports it
- **THEN** the direction check fails that component
- **AND** the direction check passes a backend controller importing that value

### Requirement: K3 feature-services coordinate resources

Feature-services SHALL reach repositories through resource-services, including forwarding-only services. The [import matrix](/docs/superpowers/specs/2026-09-19-code-organization-design.md#import-matrix) covers dependencies.

#### Scenario: [SERVICE-TAXONOMY-007] A feature reaches a repository

- **GIVEN** a feature-service
- **WHEN** it imports a repository port
- **THEN** the direction check fails and names the import

#### Scenario: [SERVICE-TAXONOMY-008] A feature uses its allowed dependencies

- **GIVEN** a feature-service
- **WHEN** it imports a resource-service, the domain library and the contracts library
- **THEN** the direction check passes those imports

#### Scenario: [SERVICE-TAXONOMY-009] A barrel hides a forbidden repository

- **GIVEN** a feature-service whose barrel import resolves to a repository
- **WHEN** fast lint sees only the barrel and the authoritative graph resolves it
- **THEN** lint passes and the graph check fails

### Requirement: K4 resource-services protect one resource

Resource-services SHALL follow the [import matrix](/docs/superpowers/specs/2026-09-19-code-organization-design.md#import-matrix) and access repositories through their ports.

#### Scenario: [SERVICE-TAXONOMY-010] A resource reaches a feature

- **GIVEN** a resource-service
- **WHEN** it imports a feature-service
- **THEN** the direction check fails and names the import

#### Scenario: [SERVICE-TAXONOMY-011] A resource uses its allowed dependencies

- **GIVEN** a resource-service
- **WHEN** it imports a repository port and the domain library
- **THEN** the direction check passes those imports

#### Scenario: [SERVICE-TAXONOMY-012] A resource reaches delivery

- **GIVEN** a resource-service
- **WHEN** it imports a delivery file
- **THEN** the direction check fails and names the import

### Requirement: K5 repository adapters import nothing above them

Repository adapters SHALL follow the [import matrix](/docs/superpowers/specs/2026-09-19-code-organization-design.md#import-matrix) and implement their declared ports.

#### Scenario: [SERVICE-TAXONOMY-013] A repository reaches a resource

- **GIVEN** a repository adapter
- **WHEN** it imports a resource-service
- **THEN** the direction check fails and names the import

#### Scenario: [SERVICE-TAXONOMY-014] A repository implements its port

- **GIVEN** a repository adapter
- **WHEN** it imports its port and the domain library
- **THEN** the direction check passes those imports

### Requirement: K6 kinds do not import sideways

Same-kind services in different modules SHALL communicate through published events. The [import matrix](/docs/superpowers/specs/2026-09-19-code-organization-design.md#import-matrix) governs their import edges.

#### Scenario: [SERVICE-TAXONOMY-015] A feature imports another module's feature

- **GIVEN** two modules with feature-services
- **WHEN** one feature-service imports the other
- **THEN** the direction check fails and names both modules

#### Scenario: [SERVICE-TAXONOMY-016] Same-kind files stay inside one module

- **GIVEN** two files of one kind inside one module
- **WHEN** one imports the other
- **THEN** the direction check passes that import

### Requirement: Composition roots contain wiring only

A composition root SHALL be exempt from K2 to K6 because it installs modules and supplies adapters, and SHALL contain wiring only and no policy.

#### Scenario: [SERVICE-TAXONOMY-017] A composition root supplies every kind

- **GIVEN** a declared composition root containing wiring only
- **WHEN** it imports every service kind
- **THEN** the direction check passes those imports

#### Scenario: [SERVICE-TAXONOMY-018] Policy claims the wiring exemption

- **GIVEN** a file claiming to be a composition root
- **WHEN** it branches on domain state
- **THEN** the composition-root check reports the policy branch

### Requirement: K7 feature-services own transactions

Feature-services SHALL own units of work. Resources use admitted stores. The [WBS core check](/libs/wbs/application/core/src/module-boundaries.test.ts) rejects resolved `UnitOfWork.run` access in resources. Review covers wrappers and other projects.

#### Scenario: [SERVICE-TAXONOMY-019] A resource opens a unit of work

- **GIVEN** a WBS core resource located by suffix or the kinds policy
- **WHEN** its code calls or takes the resolved `UnitOfWork.run` method
- **THEN** the static check reports the resource path and line

#### Scenario: [SERVICE-TAXONOMY-020] A feature owns a multi-resource transaction

- **GIVEN** a feature-service that opens a unit of work
- **WHEN** it calls two resource-services inside that unit
- **THEN** the resource check leaves the feature call unflagged

### Requirement: K8 each table has one resource owner

Each table SHALL have one resource owner. WBS checks the migrated schema against [owner declarations](/docs/code-organization/wbs-table-ownership.json) and [recorded gaps](/libs/wbs/adapters/store-sqlite/src/table-ownership.db.test.ts).

#### Scenario: [SERVICE-TAXONOMY-021] Two modules claim one table

- **GIVEN** a migrated WBS table
- **WHEN** two resource modules claim it
- **THEN** the ownership check fails and names both modules

#### Scenario: [SERVICE-TAXONOMY-022] No module claims a table

- **GIVEN** a migrated WBS table
- **WHEN** no resource module claims it
- **THEN** the ownership check fails and names the table

### Requirement: K9 kinds name their domain owner

A feature-service SHALL declare its capability and a resource-service its owning glossary term. The [WBS classification check](/tools/tool-devsync/src/service-kinds.test.ts) resolves resource owners in the WBS glossary.

#### Scenario: [SERVICE-TAXONOMY-023] A feature has no capability

- **GIVEN** a classified feature-service
- **WHEN** it names no capability
- **THEN** the classification check fails and names the service

#### Scenario: [SERVICE-TAXONOMY-024] A resource names no glossary term

- **GIVEN** a classified resource-service
- **WHEN** its named term is absent from the glossary
- **THEN** the classification check fails and names the term

### Requirement: Inventory integrity is enforced in every mode

The classification record SHALL be complete and current independently of any rule's mode: a candidate service file with neither a kind suffix nor an entry SHALL fail; an entry naming no existing file SHALL fail; a file carrying both a suffix and an entry SHALL fail; and an absent, unreadable or malformed classification file SHALL fail. These SHALL be checks on the record, not on the code, and observe mode SHALL NOT suppress them.

#### Scenario: [SERVICE-TAXONOMY-042] Observe mode finds an unclassified candidate

- **GIVEN** every taxonomy rule is in observe mode
- **WHEN** a candidate service file has neither a suffix nor an entry
- **THEN** the inventory check fails the candidate

#### Scenario: [SERVICE-TAXONOMY-043] A classification entry is stale

- **GIVEN** a classification entry
- **WHEN** it names no existing file
- **THEN** the inventory check fails and names the stale path

#### Scenario: [SERVICE-TAXONOMY-044] The classification file is unavailable

- **GIVEN** the classification file is absent or unreadable
- **WHEN** inventory is evaluated
- **THEN** the inventory check fails and distinguishes absence from unreadability

#### Scenario: [SERVICE-TAXONOMY-045] A classification entry is malformed

- **GIVEN** a malformed classification entry
- **WHEN** inventory is evaluated
- **THEN** the inventory check fails and names the entry

### Requirement: F1 services stores and geometry are plain TypeScript

Feature-services, resource-services, stores and geometry SHALL be plain TypeScript and SHALL NOT import React or a React package.

#### Scenario: [SERVICE-TAXONOMY-025] A service imports React

- **GIVEN** a service file
- **WHEN** it imports React
- **THEN** the framework boundary fails and names the import

#### Scenario: [SERVICE-TAXONOMY-026] A store or geometry module imports React

- **GIVEN** a store module or geometry module
- **WHEN** it imports React
- **THEN** the framework boundary fails and names the import

#### Scenario: [SERVICE-TAXONOMY-027] A component imports React

- **GIVEN** a delivery component
- **WHEN** it imports React
- **THEN** the framework boundary passes that import

### Requirement: F2 stateful services expose one store contract

Stateful services SHALL expose [Store](/apps/wbs/fe-01/src/modules/store.ts) with a stable snapshot between state changes.

#### Scenario: [SERVICE-TAXONOMY-028] A snapshot changes without state changing

- **GIVEN** a stateful service whose state has not changed
- **WHEN** it is read again or refreshed with equivalent state
- **THEN** its snapshot identity stays stable and subscribers remain idle

### Requirement: F3 vendor UI stays inside primitives

Features SHALL import UI through the application's primitives. [WBS lint](/apps/wbs/eslint.product.mjs) rejects direct Radix imports and points to `@ui/saas-01`. Review covers computed imports and other vendors.

#### Scenario: [SERVICE-TAXONOMY-029] A feature imports vendor UI

- **GIVEN** a feature file
- **WHEN** it imports Radix UI
- **THEN** lint reports the import location and the SaaS kit

#### Scenario: [SERVICE-TAXONOMY-030] A non-primitive file imports vendor UI

- **GIVEN** a file outside the primitives layer, whatever its kind
- **WHEN** it imports Radix UI
- **THEN** lint reports the source path

#### Scenario: [SERVICE-TAXONOMY-031] A primitive imports vendor UI

- **GIVEN** a primitive in the SaaS kit
- **WHEN** it imports Radix UI
- **THEN** the WBS fence leaves the kit import unflagged

### Requirement: F7 source-file size is ratcheted

F7 SHALL enforce the configured ceiling or pin on the selected source.

#### Scenario: [SERVICE-TAXONOMY-032] An unlisted file exceeds the ceiling

- **GIVEN** an unlisted production source file
- **WHEN** its size exceeds the ceiling
- **THEN** F7 reports the path, line count and ceiling

#### Scenario: [SERVICE-TAXONOMY-033] A listed oversized file grows

- **GIVEN** a production source file pinned above the ceiling
- **WHEN** its size exceeds its pinned size
- **THEN** F7 reports the path, line count and pinned maximum

### Requirement: A module has one declared boundary

A module SHALL have the layout the code organization design names, SHALL be exactly one DI Bag module and exactly one wiki module, and SHALL NOT span runtimes.

#### Scenario: [SERVICE-TAXONOMY-034] A module has no contract

- **GIVEN** a module directory
- **WHEN** it contains no contract file
- **THEN** the module-layout check fails and names the directory

#### Scenario: [SERVICE-TAXONOMY-035] An index reaches into another module

- **GIVEN** a module index
- **WHEN** it names a second module's files as members
- **THEN** the module-membership check fails and names both modules

#### Scenario: [SERVICE-TAXONOMY-036] A module spans runtimes

- **GIVEN** the files named by one module
- **WHEN** they install into two runtimes' bags
- **THEN** the module-layout check fails and names both runtimes

### Requirement: Observe mode reports taxonomy debt

A rule in observe mode SHALL report every taxonomy violation as debt and SHALL NOT fail a candidate. Observe mode SHALL govern the taxonomy rules only; inventory integrity is outside it and SHALL fail in every mode.

#### Scenario: [SERVICE-TAXONOMY-037] Debt and an inventory failure coexist

- **GIVEN** taxonomy rules in observe mode
- **WHEN** one file has the wrong kind or crosses a layer and another candidate is unclassified
- **THEN** the taxonomy violation is reported as debt and does not refuse the candidate
- **AND** the inventory failure refuses the same candidate

### Requirement: Ratchet mode protects touched and adopted code

Ratchet SHALL refuse violations in the consumer’s adopted set, report others as debt and reject a policy missing that set. [Policy and verdict checks](/apps/twilight-structure/twilight-burokrat/cli/src/rules/rules.test.ts)

Touched-file refusal (SERVICE-TAXONOMY-038) additionally requires an explicit comparison base resolved to a tree identity and recorded in the verdict. It remains unmet until that input exists.

#### Scenario: [SERVICE-TAXONOMY-038] Touched code introduces a violation

- **GIVEN** a rule in ratchet mode
- **WHEN** a touched file introduces a violating import
- **THEN** the verdict refuses it

#### Scenario: [SERVICE-TAXONOMY-039] An adopted module regresses

- **GIVEN** a module in the consumer's adopted set
- **WHEN** it gains a violation
- **THEN** the verdict refuses it and names the module

#### Scenario: [SERVICE-TAXONOMY-040] Unadopted debt remains visible

- **GIVEN** an untouched pre-existing violation outside the adopted set
- **WHEN** ratchet mode evaluates it
- **THEN** the verdict reports debt and allows the candidate

### Requirement: Enforce mode refuses every taxonomy violation

A rule in enforce mode SHALL refuse every violation across the declared coverage.

#### Scenario: [SERVICE-TAXONOMY-041] Ratchet debt becomes an enforce refusal

- **GIVEN** a pre-existing violation that ratchet mode reported as debt
- **WHEN** the rule is evaluated in enforce mode
- **THEN** the verdict refuses the violation
