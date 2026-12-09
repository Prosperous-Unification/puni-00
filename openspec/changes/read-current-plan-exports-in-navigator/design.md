## Context

At the v9 rollout, Navigator adapted v7/v8 exports to the new shape with empty direct facts while hashing the original bytes. The [reader](/apps/twilight-structure/twilight-navigator/cli/src/plan-reference.ts) owns the supported versions and input checks.

## Goals / Non-Goals

Support current native units while retaining historical artifact identity. No unit conversion or record rewrite.

## Decisions

Hash the source bytes before adapting the document so archived references remain reproducible. Decode each wire format explicitly and require review when a new format is admitted. Receipt conversion verifies tasks in their original schema.

## Risks / Trade-offs

Future WBS versions require deliberate review. Historical schema 1 carries workdays implicitly and is never relabeled. The exporter-generated mixed-unit fixture prevents current wire fields being guessed from the historical fixture.

## Migration Plan

Historical producers and receipts require no stored-artifact migration.

## Open Questions

None; the approved packet settles the version and unit boundary.

## WBS080.25 strict v9 read and receipt amendment

The [v9 amendment](proposal.md#wbs08025-strict-v9-read-and-receipt-amendment) records the input and receipt decisions for that generation.
