## Why

In format4, SQLite could acknowledge a run whose opaque ID it could no longer read. Retries and recovery need the original identity.

## What Changes

Generate an ID once per new run and preserve caller-supplied IDs through SQLite save and reopen. Provide an explicit, reversible-before-use format4 upgrade. [Requirements and scenarios](specs/workflow-identities/spec.md)

## Non-Goals

No automatic repair of corrupt stores, operator-store migration, production deployment, new coordinator CLI, credential work or second database choice.
This does not complete the remaining recovery, adapters or S7a foundation.

## Constraints

Keep prior migration bytes, payloads, ownership, ordering and history intact. Ordinary open must leave a predecessor untouched. [Transition tests](/apps/twilight-structure/twilight-dash/cli/src/runs/sqlite/identity-migration.db.test.ts)

## Capabilities

### New Capabilities

- `workflow-identities`: stable workflow-run construction and exact private persistence.

### Modified Capabilities

None.

## Domain Terms

Workflow run.

## Decisions Recorded

[ADR0067](/docs/adr/0067-workflow-ids-use-json-private-keys.md).

## Impact

Twilight Dash runs, its SQLite adapter, explicit store transitions and shared conformance
cases. Existing WBS contracts and separately owned tenant/machine integration stay intact.
