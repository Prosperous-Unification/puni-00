## Context

WBS 080.20. Design authority: the batch-10 Navigator intent (Fable 5.1, 2026-10-11, veto lines
N1–N7) in the private planning repository. Dash's first slice
(`openspec/changes/dash-local-plan-facade`, `apps/twilight-structure/twilight-dash/cli`) is the
layout this change copies: a strict dispatcher in `src/cli.ts`, a three-line `src/entrypoint.ts`,
a product-local `eslint.product.mjs` with exact aliases, and tool-devsync registration.

## Goals / Non-Goals

See the [original proposal](proposal.md).

## Decisions

Burokrat owns the [plan reference and progress receipt types](/apps/twilight-structure/twilight-burokrat/cli/src/contracts/navigator-records.ts). WBS identifiers can begin with a digit. A reference binds the original export bytes and the derived tasks separately so a receipt can be matched to the export it describes. The [digest tests](/apps/twilight-structure/twilight-burokrat/cli/src/contracts/canonical.test.ts) pin the record encoding.

The version-7 handoff described here followed the original version-6 exporter. Navigator’s [decoder and exporter](/apps/twilight-structure/twilight-navigator/cli/src/plan-reference.ts) own the supported wire versions. The [command tests](/apps/twilight-structure/twilight-navigator/cli/src/plan-reference.test.ts) cover previous formats, exact input bytes, deterministic output, and cleanup when a destination already exists.

A progress entry addresses one step. Navigator therefore emits `setProgress` for that step. A whole-item `setStatus` would mark every step done. [Receipt conversion and endpoint checks](/apps/twilight-structure/twilight-navigator/cli/src/receipt-to-commands.test.ts) · [Dispatcher](/apps/twilight-structure/twilight-navigator/cli/src/cli.ts)

## Risks / Trade-offs

The cross-product edges `twilight-navigator → twilight-burokrat` and
`twilight-navigator → wbs-contracts` are excused by exact aliases in lint and by project pair in
the tool-devsync graph oracle, as Dash's fleet edge is.
