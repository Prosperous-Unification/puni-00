## Why

Dash needed a reference to the accepted WBS plan. Navigator prepares that reference and translates step receipts into a batch that a person or the WBS MCP can apply.

## What Changes

The original slice added two local commands and their shared records. [Plan export](specs/navigator-plan-reference/spec.md) · [Receipt conversion](specs/navigator-receipt-commands/spec.md) · [Burokrat record contracts](specs/navigator-records/spec.md)

## Non-Goals

No server, frontend, MCP, secretary runtime, plan lock, completion receipt, Backlog.md storage,
planning broker, WBS write, WBS contract change, Dash receipt emission, network, clock or
authority-store access.

## Constraints

Keep preparation local and reproducible. The [design](design.md) records ownership and the step-level mapping decision.

## Capabilities

### New Capabilities

- `navigator-records`: plan reference and progress receipt records, decoded by Burokrat.
- `navigator-plan-reference`: a plan reference and task export from a WBS plan export.
- `navigator-receipt-commands`: a WBS command batch from a progress receipt.

### Modified Capabilities

None.

## Domain Terms

Plan reference, Progress receipt, Twilight Navigator — `docs/twilight-structure/CONTEXT.md`.
None added.

## Decisions Recorded

No ADR: the record kinds are additive versioned contracts, and the Navigator→Burokrat
dependency follows `docs/twilight-structure/names.md`. Choices are in design.md.

## Impact

New `twilight-navigator` application; two record kinds and a canonical digest helper in
Burokrat's contracts; an exact path alias and lint allowance; tool-devsync inventories.
