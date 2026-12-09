## Why

`use-plan-layout.tsx` is 957 physical lines at the exact public base and exceeds the selected F7 ceiling of 800. Column resizing has a cohesive boundary that can reduce source size while preserving its gesture and public exports. This reconstruction recovers work lost during laptop temporary-directory cleanup.

## What Changes

Move resizing into its [gesture owner](specs/wbs-column-resize-size-boundary/spec.md) and retain its documented public API. The PM approved moving the callback factory with the component.

## Non-Goals

Gantt resizing, layout persistence behavior, plan export, width rules, dependencies and user behavior changes.

## Constraints

The original recovery required the existing gesture, accessibility, styles, component identity and resize JSDoc. Prior test results are historical evidence; reconstructing source does not reproduce those results. No certification or WBS100 closure is claimed.

## Capabilities

### New Capabilities

- `wbs-column-resize-size-boundary`: A bounded frontend source extraction with stable gesture behavior and exports.

## Impact

WBS frontend resizing source, mounted regression tests and OpenSpec recovery evidence; no API or dependency changes.
