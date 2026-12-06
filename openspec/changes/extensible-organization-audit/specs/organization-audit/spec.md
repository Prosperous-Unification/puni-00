## ADDED Requirements

### Requirement: Additive audit vocabulary bridge

The store SHALL preserve the legacy audit table, its rows and current writer behavior. An additive migration SHALL add an initially write-closed extension store and a unified ordered reader. No existing vocabulary pair SHALL move to the extension. Future admitted pairs SHALL require vocabulary insertion, not table rebuilds; unregistered writes SHALL fail.

#### Scenario: Outgoing release keeps writing

- **GIVEN** historical legacy evidence and the bridge migration
- **WHEN** an old writer and the current shared writer append current audited acts
- **THEN** each act is recorded exactly once in the legacy table and is visible to both readers

#### Scenario: Future release appends after the bridge

- **GIVEN** an A-compatible reader and a later migration admitting a new pair
- **WHEN** the future typed writer appends that pair in its transaction
- **THEN** the extension records it and the A reader returns an opaque entry in order with legacy entries

#### Scenario: Extension remains closed in this release

- **WHEN** a writer attempts an unregistered action/kind or redirects a current pair
- **THEN** it fails without an audit row or committed business mutation

### Requirement: Evidence remains immutable and rollback guarded

Both audit stores SHALL remain append-only and their identities SHALL not collide. Vocabulary routes SHALL not be overwritten, and referenced extension vocabulary SHALL not be removed. Audit failure SHALL roll back its business act. Secret-shaped detail SHALL remain refused by the shared writer. Schema rollback SHALL refuse before effects while any extension evidence exists.

#### Scenario: Collision or replacement

- **WHEN** an append duplicates an identity in either store, or replaces, updates or deletes extension evidence
- **THEN** it fails and existing evidence is unchanged

#### Scenario: Secret detail

- **WHEN** the future writer supplies secret-shaped detail
- **THEN** the audit and its surrounding business mutation roll back

#### Scenario: Rollback after new evidence

- **GIVEN** an extension row
- **WHEN** its vocabulary entry is removed or the bridge is rolled back
- **THEN** rollback fails with schema, vocabulary and evidence unchanged

#### Scenario: Rollback before new evidence

- **GIVEN** only legacy evidence, including current writes after the bridge
- **WHEN** the bridge is rolled back
- **THEN** only the added objects disappear and old evidence and writers remain intact

### Requirement: Forward-compatible reads distinguish opacity from corruption

The audit read port SHALL return an explicit known/opaque union. Unknown action or subject kind SHALL yield opaque common identity without interpreting its detail. Malformed common identity (including empty/non-text vocabulary, non-text JSON or a non-integral timestamp), malformed JSON or non-object detail SHALL throw for both variants. Known detail SHALL satisfy its typed flat structure. Entries SHALL remain organization-scoped and ordered by creation time and identity.

#### Scenario: Unknown vocabulary

- **WHEN** a row has a future action, future subject kind or both
- **THEN** the reader returns opaque identity and literal vocabulary without exposing uninterpreted detail

#### Scenario: Malformed evidence

- **WHEN** a row has malformed JSON, non-object detail or malformed known detail
- **THEN** the read fails visibly instead of omitting or defaulting evidence

### Requirement: Extension activation follows reader deployment

This release SHALL admit no extension vocabulary. A later widening SHALL require the reader and rollback cohort to be bridge-compatible. Migration presence SHALL NOT stand for live reader readiness.

#### Scenario: Pre-bridge compatibility

- **GIVEN** this release's unmodified migration
- **WHEN** a current product operation is audited
- **THEN** a pre-bridge reader can still read that evidence from the legacy table
