## ADDED Requirements

### Requirement: Navigator preserves native estimates from current exports

Navigator SHALL preserve per-step estimate units and values, the wire version and the digest of the original bytes. The [reader and its version adapters](/apps/twilight-structure/twilight-navigator/cli/src/plan-reference.ts) define accepted exports.

#### Scenario: Mixed native units

- **WHEN** an exporter-generated version-8 plan has a workday step and a minute step
- **THEN** Navigator writes schema-2 tasks preserving each unit and numeric estimate and a version-8 reference decodable by Burokrat

#### Scenario: Invalid current export

- **WHEN** version 8 omits a step unit, carries an unknown nested or root key, or the header names an unsupported version
- **THEN** Navigator fails before creating outputs

#### Scenario: Historical export

- **WHEN** a version-7 export is supplied
- **THEN** Navigator writes the historical schema-1 tasks and a version-7 reference

### Requirement: Receipt conversion preserves task digest identity across versions

Receipt conversion SHALL verify the digest of the original task schema and refuse malformed tasks before producing commands. The [record contracts](/apps/twilight-structure/twilight-burokrat/cli/src/contracts/navigator-records.test.ts) cover historical PlanRefs. The [receipt tests](/apps/twilight-structure/twilight-navigator/cli/src/receipt-to-commands.test.ts) exercise the supported pairings.

#### Scenario: Historical and current task exports

- **WHEN** a valid receipt is paired with its bound task export of either supported schema
- **THEN** the same step progress and measure commands are prepared

#### Scenario: Tampered native estimate

- **WHEN** a schema-2 task estimate unit or value changes after reference creation
- **THEN** receipt conversion refuses the digest mismatch before output

### Requirement: Strict direct facts in version 9

Navigator SHALL validate direct facts before preparing tasks. Direct facts remain archival and produce no blockage commands or eligibility decisions. The [CLI refusal matrix](/apps/twilight-structure/twilight-navigator/cli/src/plan-reference.test.ts) exercises each supported format carrying these facts.

#### Scenario: Nonempty current export

- **WHEN** an exporter-generated v9 export carries mixed native units and a negative direct fact on done progress
- **THEN** Navigator preserves native estimates in schema 2 and binds the original v9 bytes

#### Scenario: Invalid direct fact

- **WHEN** v9 omits the collection, names a missing or parent owner, names an unknown step, repeats a pair, uses an unsafe or fractional time, or adds an unknown nested key
- **THEN** Navigator refuses before creating any output

#### Scenario: Only blockedAt changes

- **WHEN** two accepted exports differ only in one blockedAt value
- **THEN** tasks and tasksDigest remain equal while exportDigest and referenceDigest differ
