## Context

Building a map from duplicate step codes discards an entry. A matching digest alone cannot detect this.

## Goals / Non-Goals

See the [receipt conversion contract](specs/navigator-receipt-plan-consistency/spec.md).

## Decisions

Validate before building command maps. Navigator calls the shared [receipt checker](/apps/twilight-structure/twilight-burokrat/cli/src/contracts/validate-progress-receipt.ts), which delegates plan and task checks to the [typed contract](/apps/twilight-structure/twilight-burokrat/cli/src/contracts/validate-plan-tasks.ts).

## Risks / Trade-offs

The [dispatcher regressions](/apps/twilight-structure/twilight-navigator/cli/src/receipt-to-commands.test.ts) recompute digests so malformed relationships reach the semantic checks.

## Migration Plan

The same suite exercises historical exports through command conversion.

## Open Questions

None recorded.
