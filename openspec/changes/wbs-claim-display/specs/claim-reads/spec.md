## ADDED Requirements

### Requirement: One read answers every claim of a project

The shared HTTP descriptor SHALL expose the project claims read to HTTP and MCP. Return
server `readAt` and all step and subtree claims regardless of leaf status. Use tree-read
admission. The read is independent of the schedule engine.

#### Scenario: A claim on a blocked leaf is listed

- **WHEN** `codex` holds `Impl` of leaf `080.25` and the leaf is later held `blocked`
- **THEN** the claims read lists that claim, with no team filter to pass

#### Scenario: The read is a viewer's read

- **WHEN** a caller with role `viewer` in the project's organization asks
- **THEN** the read answers; a caller with no membership is refused as the tree read refuses

#### Scenario: The read does not need the engine

- **WHEN** the tree read is refused `engine_unavailable`
- **THEN** the claims read still answers

### Requirement: Each listed claim carries its address, holder, run and lease

Each row SHALL follow the [project claims response](/libs/wbs/domain/contracts/src/http/work-package-claims-shapes.ts).
Order by tree position, then subtree before steps, then project step order.

#### Scenario: A subtree claim and its delegated claim are both listed

- **WHEN** `claire` holds a subtree claim on `080` and her subagent holds `Impl` of `080.25`
  as a delegated claim under it
- **THEN** the read lists the subtree claim with `stepId: null` first, then the step claim
  with `parentClaimId` naming it

#### Scenario: A revoked lease reads as revoked

- **WHEN** an agent's last credential is revoked at instant R and the sweep has not run
- **THEN** its claim is listed with `leaseExpiresAt` R and `leaseRevokedAt` R

#### Scenario: A human claim carries no lease

- **WHEN** a session claims a step for a person
- **THEN** the claim is listed with `leaseExpiresAt` and `leaseRevokedAt` null

### Requirement: A heartbeat that moves a lease announces it

A committed renewal SHALL publish `claims_changed` once per project whose lease moved.
A batch that changed a row announces its own tree instead. Rollback and no-op renewal
publish no claims event. The optimizer ignores heartbeats.

#### Scenario: A due heartbeat announces its project

- **WHEN** `codex` holds leases in projects P and Q, both due, and heartbeats
- **THEN** one `claims_changed` reaches P's subscribers and one reaches Q's

#### Scenario: A heartbeat within the minute announces nothing

- **WHEN** `codex` heartbeats twice within one minute
- **THEN** the second heartbeat publishes no event

#### Scenario: A batch's renewal announces the agent's other projects

- **WHEN** `codex` holds leases in projects A and B, both due, and commits a batch in A
- **THEN** one `claims_changed` reaches B's subscribers after the commit
- **AND** A's subscribers receive the batch's `tree_replaced` and no `claims_changed`

#### Scenario: A batch that changed no row announces its own project

- **WHEN** `codex` holds leases in A and B, both due, and commits an empty batch in A
- **THEN** one `claims_changed` reaches A's subscribers and one reaches B's

#### Scenario: A refused or rolled-back batch announces no renewal

- **WHEN** `codex`'s batch in A is refused or rolls back
- **THEN** no `claims_changed` is published

#### Scenario: The optimizer ignores it

- **WHEN** `claims_changed` is published on a project with the optimized engine
- **THEN** no optimization is scheduled

### Requirement: The claims announcement is transient

A claims announcement SHALL reach live subscribers without a sequence, durable log entry,
replay entry or resume-point change. The gateway forwards a transient subscription/message
frame. Report a push failure without failing the request.

#### Scenario: A heartbeat leaves the replay window alone

- **WHEN** a heartbeat moves a lease in P
- **THEN** P's subscribers receive `{ subscription, message: { type: 'claims_changed' } }` with no
  `seq`
- **AND** P's latest sequence and its event log are unchanged

### Requirement: A bounded read lists a project's claims and releases

The [history endpoint](/libs/wbs/domain/contracts/src/http/claim-history-shapes.ts) SHALL
find acts in mixed batches before applying the limit. Return the newest claim and release
acts (1–100, default 50). Exclude undo and redo. Admit once under tree-read
policy at the request boundary.

#### Scenario: The limit bounds the answer

- **WHEN** the project holds 120 claim and release events and the caller asks with no limit
- **THEN** the read answers the newest 50

#### Scenario: An out-of-range limit is refused

- **WHEN** the caller asks with `limit=0`
- **THEN** the read is refused `400 invalid_query`

#### Scenario: A claim inside a batch is listed

- **WHEN** `claire` claims `080.25` in one batch with a `setProgress` on another item
- **THEN** the read lists that claim with reason `claimed`, under the batch's event id

#### Scenario: A batch releasing one claim and claiming another lists two events

- **WHEN** one batch releases `claire`'s claim on `090` and then claims `080.1` for `codex`
- **THEN** the read lists the claim on `080.1` first and the release of `090` second, both
  with the batch's event id, told apart by `act`

### Requirement: A history event names who, what and why

History events SHALL follow the [response shape](/libs/wbs/domain/contracts/src/http/claim-history-shapes.ts).
Number claim/release acts in batch execution order from zero. Non-batch events use zero.
Report the stored release reason. A deleted item reads null; a deleted holder retains its ID.

#### Scenario: A reap names its reason and holder

- **WHEN** the sweep releases `codex`'s claim on `080.25` because its lease expired
- **THEN** the newest event has kind `release`, reason `lease_expired` and one claim naming
  `codex`, its run and `080.25`

#### Scenario: A manual release reads released

- **WHEN** `ada` releases her claim with `releaseWorkItem`
- **THEN** the event's reason is `released`

#### Scenario: A deleted holder stays in history

- **WHEN** a claim event names a person deleted since
- **THEN** that claim's holder has the person id and name `null`

### Requirement: Undecodable claim history fails the read

The read SHALL fail as a whole if the journal decoder cannot decode a selected event.

#### Scenario: Corrupt history fails loudly

- **WHEN** a stored `release` event's command does not decode
- **THEN** the read fails with a server error naming the event, and answers no partial list
