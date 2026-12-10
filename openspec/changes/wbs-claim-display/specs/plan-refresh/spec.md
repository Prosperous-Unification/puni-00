## ADDED Requirements

### Requirement: Claims are a resource of their own

Claims SHALL have independent installation, freshness and server `readAt`. The
[refresh mapping](/apps/wbs/fe-01/src/lib/plan-refresh.ts) selects affected resources.
`plan_unavailable` refreshes only the tree; unknown events refresh every resource.
Claims reads can run without an anchor and never gate baseline, start resynchronisation on
their own or hold stream acknowledgment.

#### Scenario: A heartbeat refreshes claims alone

- **WHEN** `claims_changed` arrives
- **THEN** a claims read runs and no tree, steps, directory or marker read is requested

#### Scenario: A reap refreshes both

- **WHEN** `tree_replaced` arrives after a sweep release
- **THEN** a tree read and a claims read run, and each installs on its own

#### Scenario: The baseline does not wait for claims

- **WHEN** the initial claims read fails
- **THEN** the baseline is still established from the tree and the other resources, and claims
  alone are stale

#### Scenario: Claims never hold the stream acknowledgment

- **GIVEN** the claims read keeps failing
- **WHEN** `tree_replaced` events arrive and their tree reads succeed
- **THEN** the acknowledged sequence advances with the tree, and a later successful claims read
  still installs

#### Scenario: Heartbeats while the anchor is failing

- **GIVEN** a resynchronisation whose tree anchor was refused left the coordinator unanchored
- **WHEN** ten claims-only invalidations arrive
- **THEN** claims reads run and no tree read is requested

#### Scenario: A failed claims read leaves the tree alone

- **GIVEN** a claims read failed and the previous claims remain drawn
- **WHEN** a later tree read succeeds
- **THEN** the claims stale state remains until a covering claims read succeeds

### Requirement: Claims announcements are transient

The plan feed SHALL opt into transient claims notifications. Handle them as claims-only
invalidations regardless of sequence and leave acknowledgment and gap detection unchanged.
Other subscribers ignore them. Both accepted and refused resumes reread claims. Drop
malformed durable sequences before invalidation.

#### Scenario: An unsequenced heartbeat

- **WHEN** a `claims_changed` frame arrives with no sequence
- **THEN** a claims read runs, no other read is requested, and the acknowledged sequence is
  unchanged

#### Scenario: A sequence on a transient announcement is ignored

- **WHEN** a `claims_changed` frame carries a sequence
- **THEN** it is handled exactly as an unsequenced one

#### Scenario: The saved-plan shelf ignores heartbeats

- **WHEN** five `claims_changed` frames arrive on the shelf's socket
- **THEN** the shelf rereads neither its capability nor its list

#### Scenario: A reconnect rereads claims

- **WHEN** the stream reconnects and the server accepts the resume
- **THEN** one claims read runs, since the gap's claims announcements are not replayed

#### Scenario: A malformed sequence is dropped

- **WHEN** a frame carries a sequence that is not a whole number
- **THEN** no invalidation is made from it
