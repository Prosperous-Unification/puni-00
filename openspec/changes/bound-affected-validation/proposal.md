## Why

Workspace-wide host qualification delayed feedback for hours and could discover
missing history only after running tests. The development loop needs the
existing smoke selections and a bounded final check.

## What Changes

- Run smoke-tagged targets through Nx affected during development.
- Run the complete canonical test targets of affected projects for the final check.
- Bind pinned host checks to the candidate and a validated comparison before
  installing dependencies. Give development, final, and host runs deadlines.

## Capabilities

### New Capabilities

- `affected-validation`

### Modified Capabilities

- None.

## Impact

Workspace scripts, Nx test metadata, and the pinned host gate and queued-test
payloads. Scheduled release evidence retains its existing acceptance contract.
