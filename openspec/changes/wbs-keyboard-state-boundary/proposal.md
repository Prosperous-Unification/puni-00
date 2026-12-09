## Why

The installed F7 survey reports `use-plan-keyboard.ts` above the unchanged
800-line frontend ceiling. Its standing state and effects can move together
without changing the event handlers or navigation.

## What Changes

Move standing state and effects, including the default active-Plan predicate, to the [state module](specs/plan-keyboard-boundary/spec.md). Preserve JSDoc, proof comments and identity through the original exports. The parent architect approved the boundary.

## Non-Goals

No keyboard behavior, listener lifecycle, caller, handler, navigation, policy,
backend or dependency changes. No certification or WBS100 closure.

## Constraints

Preserve runtime declarations byte for byte. Run focused Vitest suites serially
with one worker; no local browser, full Nx or full Burokrat. Remove the active
Plan guards and observe the hidden Board shortcut case fail; remove toast
cleanup and observe the arm toast case fail, then restore production. Compare
exact committed base/candidate F7 and complete hosted surveys with the retained
installed evaluator and unchanged policy, including an oversized committed fault.
Publication waits for independent Astra review by the parent PM.

## Capabilities

### New Capabilities

- `plan-keyboard-boundary`: bounded state/effect ownership with stable public exports.

## Impact

WBS frontend keyboard modules, one facade identity assertion and this change packet.
