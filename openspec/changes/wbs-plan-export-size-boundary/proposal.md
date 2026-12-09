## Why

The installed Twilight Burokrat F7 survey reports `plan-export.ts` at 994 lines,
above the unchanged 800-line frontend ceiling. Its export value model and its
writers share one file despite having separate responsibilities.

## What Changes

Separate the self-contained [export model](specs/plan-export-boundary/spec.md) and its JSDoc from document writers while preserving public imports. The parent architect approved the extraction.

## Non-Goals

No serializer, formatting, escaping, cache, filename, UI, backend or policy change.
No policy exemption, certification, WBS100 closure, publication or deployment.

## Constraints

Preserve output bytes and existing callers. Run owning suites, frontend typecheck
and lint, focused format and OpenSpec validation. Evaluate the exact committed
candidate with the trusted installed F7 evaluator and unchanged survey policy.
Restore the oversized production file in a disposable committed candidate and
watch the selected-finding assertion fail. Record limits of the comparison.
The parent reserves the full host gate for the reviewed immutable commit.

## Capabilities

### New Capabilities

- `plan-export-boundary`: a bounded export value model and unchanged writers.

## Impact

WBS frontend export model and writers, regression tests and this change packet.
No dependency, contract, migration or deployment changes.
