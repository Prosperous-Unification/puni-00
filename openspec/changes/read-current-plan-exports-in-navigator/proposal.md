## Why

Dash needs native estimates from WBS plans while preserving historical references and rejecting malformed exports.

## What Changes

Prepare native-unit tasks and verify receipts across the supported formats. See the [compatibility scenarios](specs/current-plan-exports/spec.md).

## Non-Goals

No estimate conversion, scheduling, network delivery, new commands, or migration of historical artifacts.

## Constraints

Keep existing references reproducible from the original export bytes.

## Capabilities

### New Capabilities

- `current-plan-exports`: Native-unit current plan preparation and historical task compatibility.

### Modified Capabilities

None; the original Navigator capabilities remain in an unarchived change.

## Domain Terms

Task export; native estimate unit.

## Decisions Recorded

None.

## Impact

Navigator CLI, Burokrat record contracts, their tests and fixtures. No deploy or storage change.

## WBS080.25 strict v9 read and receipt amendment

Direct facts belong to the archived export. A receipt authenticates the bound plan reference and makes no claim about present blockage. The [digest scenarios](specs/current-plan-exports/spec.md#scenario-only-blockedat-changes) cover changes to a single timestamp.
