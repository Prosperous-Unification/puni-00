## Context

Format4 bound raw SQLite keys while its JSON payloads preserved lone surrogates. A successful save could leave a run unreachable by its original ID.

## Goals / Non-Goals

Preserve existing opaque IDs through creation, retries, recovery and migration. The change covers the Dash store. Coordinator CLI activation, operator migration and production deployment have separate owners.

## Decisions

Operator-store migration and production remain outside this decision. [Approved import-policy work and verification, 2026-11-02](/openspec/changes/runtime-write-delivery/verify.md#approved-import-policy-execution-2026-11-02).

[ADR 0067](/docs/adr/0067-workflow-ids-use-json-private-keys.md) records the choice of canonical JSON keys and the alternatives.
The [run constructor](/apps/twilight-structure/twilight-dash/cli/src/runs/create-run.ts) owns generation and validation. Callers retain its returned snapshot across retries.

### Key and family inventory

The [format4-to-format5 copy](/apps/twilight-structure/twilight-dash/cli/src/runs/sqlite/migrate-identities.ts) names each source and destination column.
Only raw identity fields are encoded. Serialized payloads, digest keys and existing scope tuples are copied verbatim.
Immutable artifacts and manifests stay shared. The successor owns separate counters and a semantic-use marker.

The format4 fixture has a separate bootstrap worker so the format3 control can stay frozen. Both use a verified archive and the same lifecycle machinery. [Format4 fixture](/apps/twilight-structure/twilight-dash/cli/src/runs/testing/format4-fixture.ts) · [Protocol and provenance tests](/apps/twilight-structure/twilight-dash/cli/src/runs/testing/format4-protocol.test.ts)

A historical validation run retained about 13 GiB in its parent process by importing the same provider from different paths. Ordinary fixtures now share one verified module per test process. Each store owns its connection and clock. Fault-injection imports and IPC workers use separate archives. A failed native close keeps the source lease for diagnosis. [Provider lifetime](/apps/twilight-structure/twilight-dash/cli/src/runs/testing/format4-provider.ts) · [Multi-file and disposal tests](/apps/twilight-structure/twilight-dash/cli/src/runs/testing/format4-lifetime.test.ts)

## Migration Plan

The explicit upgrade publishes the successor only after its audit and commit. Ordinary open requires a compatible database. This change introduced format5. [Transaction and cleanup](/apps/twilight-structure/twilight-dash/cli/src/runs/sqlite/format-transition.ts) · [Current bootstrap and open](/apps/twilight-structure/twilight-dash/cli/src/runs/sqlite/open-stores.ts)

A downgrade must preserve the greatest observed clock, including observations by duplicate or refused operations. Shared immutable artifacts can survive an otherwise unused round trip. Semantic writes make the predecessor stale. [Migration and writer-fencing tests](/apps/twilight-structure/twilight-dash/cli/src/runs/sqlite/identity-migration.db.test.ts) · [Usage marker and direct SQL tests](/apps/twilight-structure/twilight-dash/cli/src/runs/sqlite/identity-keys.db.test.ts)

## Risks / Trade-offs

Parallel tables cost space and become stale after new writes. JSON escaping expands some keys and changes physical ordering. Public reads use domain ordering. Unbounded-key indexing for a second durable provider remains open.

## Approval and Verification

The 2026-10-31 approval covered implementation and testing of the UUID and JSON-key transition. [Verification record](verify.md) · [Constructor checks](/apps/twilight-structure/twilight-dash/cli/src/runs/create-run.test.ts)
