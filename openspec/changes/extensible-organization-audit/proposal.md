## Why

Issue #632 records repeated audit-table rebuilds for vocabulary additions and an outgoing reader that rejects future vocabulary. Blue and green share SQLite, while the repository requires additive forward migrations. Future audited acts need a path that preserves old evidence and writers and distinguishes unfamiliar evidence from corruption.

## What Changes

Add an append-only extension store, admitted vocabulary and a unified audit read/write boundary. Existing actions remain in the untouched legacy table; the extension admits no vocabulary in this release. Future widenings add vocabulary rows, with rollback refusing over referenced evidence. The reader returns explicitly known or opaque records; writer types remain closed and secret checks remain mandatory.

## Non-Goals

No deployed database changes, legacy table rebuild, historical row rewrite, new audited product action, automatic activation, deployment barrier or expanded product authorization. Machine-token counters and uniqueness remain on their existing legacy path.

## Constraints

This is a bridge release. All audit readers must first run this bridge before a later migration admits extension writes. Migration-ledger presence and capability discovery do not prove that deployment fact. Pre-bridge readers do not see extension rows; no existing action moves there. Unknown unregistered writes fail, every act remains atomic with its audit, and rollback preserves evidence.

## Capabilities

### New Capabilities

- `organization-audit`: Additive vocabulary, transaction-bound append and forward-compatible typed reads.

### Modified Capabilities

None.

## Domain Terms

None; existing audited acts and evidence retain their meaning.

## Decisions Recorded

[ADR 0088](../../../docs/adr/0088-extend-audit-evidence-beside-the-legacy-table.md).

## Impact

Core audit read port, SQLite audit adapter/schema, one paired migration, current ordinary catalogue fixture and focused adapter tests. No HTTP audit-list endpoint is introduced. #632's first deployment remains staged; this implementation does not certify live reader readiness.
