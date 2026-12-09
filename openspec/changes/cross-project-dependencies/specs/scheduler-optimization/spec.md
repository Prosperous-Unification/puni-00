## ADDED Requirements

### Requirement: Connected scheduling preserves task interleaving

The scheduler SHALL derive the schedule from one captured connected step-node graph.
Apply the [cross-project dependency contract](../cross-project-dependencies/spec.md)
for authored cycle validation, eligibility and typed boundaries before priority,
and the placement of held work.

#### Scenario: A project resumes after another project's work

- **GIVEN** `A.design → B.build → A.test` is an acyclic step-node graph and A outranks B
- **WHEN** Fast and optimized placement are derived
- **THEN** B.build waits for A.design and A.test waits for B.build
- **AND** the relationship set is not rejected or reordered merely because A and B refer to each other

#### Scenario: A lower-ranked prerequisite remains a prerequisite

- **GIVEN** a high-ranked project has work depending on a lower-ranked project's step
- **WHEN** the competing work is scheduled
- **THEN** the successor is not eligible before its dependency constraint permits it
- **AND** rank orders only eligible competing work

### Requirement: Connected scheduling retains project inputs

Each project SHALL retain its estimate rules, step order, start floor, manual
constraints and project-scoped team/resource capacities. Person capacity SHALL
be shared only under shared-capacity mode. Projects unaffected by external
dependencies SHALL retain the existing scheduling path.

Each endpoint SHALL resolve against its owning project's tree and configured steps. Each project's legacy edges SHALL use its own reach. Connected expansion SHALL retain each resolved pair with authored relationship, workflow or legacy provenance. Scheduling SHALL apply the existing hold reduction. Authored relationships and hold evidence SHALL be captured separately.

#### Scenario: Shared catalog IDs do not merge project pools

- **GIVEN** two linked projects state capacity one for the same team or resource catalog identity
- **WHEN** their connected schedule is computed
- **THEN** each project's capacity constrains its own slices independently
- **AND** the same assigned person cannot overlap across them when capacity mode is shared

### Requirement: Cross-project dates use actual project anchors

Connected projections SHALL use the shared workday axis and each project's own anchor,
preserving fractional boundaries.

#### Scenario: Projects begin on different dates

- **GIVEN** A begins on Monday and B begins on Wednesday with B depending on A's finish
- **WHEN** the connected schedule is projected onto B
- **THEN** B respects both its Wednesday start floor and A's actual workday finish
- **AND** the cross-project boundary agrees when inspected from A or B

### Requirement: Missing external anchors remain explicit

An external relationship SHALL remain valid when a project lacks a start date.
A connected dependency schedule needing that absent anchor SHALL return
`dependency_calendar_missing` with the readable project identity. The read SHALL
retain inspectable relationships and readiness and SHALL NOT fabricate dates,
omit the prerequisite or present incomplete dated placement as complete.

#### Scenario: An undated prerequisite remains visible

- **GIVEN** dated B depends on undated A
- **WHEN** B's schedule is read
- **THEN** it reports `dependency_calendar_missing` naming A without fabricated dates
- **AND** the relationship and dependency-based readiness remain inspectable

### Requirement: Mixed engines publish one coherent connected placement

Connected projects SHALL retain per-project engine, enablement and objective choices. Each
observation SHALL project one validated composite. Starting from combined Fast, each ranked
stage SHALL fix foreign starts and replace only its own placement with a ready variant
satisfying all component constraints.

#### Scenario: A Fast project and an optimized project share a dependency

- **GIVEN** A selects Fast and B selects a ready optimized variant, with dependencies between their steps
- **WHEN** either project's projection is read from the same captured observation
- **THEN** both projections come from the same composite placement satisfying every dependency
- **AND** B's optimized replacement does not move A's fixed starts

### Requirement: Optimizer refusals preserve valid connected placement

Pending, failed and boundary-infeasible states SHALL retain the valid placement and visible
disposition, including the scoped boundary explanation. Required engine unavailability SHALL be
explicit. Publication SHALL reject the entire candidate on any external constraint violation.

#### Scenario: A late optimizer moves an external predecessor too far

- **GIVEN** B is being optimized while its external successor A has a fixed start
- **WHEN** the candidate finishes B after the FS boundary allows
- **THEN** independent publication validation rejects the candidate
- **AND** the prior valid composite placement remains available with the refusal state

### Requirement: Fixed-boundary infeasibility has a scoped outcome

A proved infeasible quantized fixed-boundary subproblem SHALL yield `boundary-infeasible` with
or without an authored deadline. Its certificate SHALL identify the exact question, project,
objective, quantum, contract and effective local and boundary constraints. Only that subproblem
is certified. Unknown, timeout, malformed request and invalid answer SHALL retain distinct
dispositions.

#### Scenario: Real placement fits between two solver quanta

- **GIVEN** fixed A finishes at 0.2, one-day B precedes fixed C starting at 1.2, no deadlines exist, and quantum is 48
- **WHEN** conservative quantization yields B start at least 10 units and at most 9 units
- **THEN** the outcome is `boundary-infeasible` for that captured subproblem, not invalid-output or plan-infeasible
- **AND** real composite placement with B at 0.2 through 1.2 remains displayed with a scoped resolution explanation
- **AND** preparation does not invent a feasible quantized baseline or classify the empty integer window as a malformed request

#### Scenario: An unrelated deadline does not change certificate scope

- **GIVEN** the same fixed-boundary subproblem also contains an authored deadline that does not bind B
- **WHEN** the validated subproblem is proved infeasible
- **THEN** its certificate still concerns the captured fixed-boundary quantized subproblem
- **AND** the application does not claim the authored deadline or whole plan is infeasible

### Requirement: Boundary infeasibility is cached without retry loops

A boundary certificate SHALL be persisted separately and release the slot. Reads, capture and
restart SHALL retain placement and explanation. The certified identity SHALL suppress automatic
admission and return typed not-retryable to Retry. Changed placement-relevant input SHALL admit
a fresh question normally.

#### Scenario: An unchanged boundary certificate survives restart

- **GIVEN** a certified boundary-infeasible question is persisted
- **WHEN** the service restarts, the plan is read, and manual Retry is requested with the same identity
- **THEN** no new attempt is admitted and Retry reports not-retryable with boundary-infeasible state
- **AND** the previous valid composite remains visible with the captured boundary explanation

#### Scenario: Moving the fixed successor permits a fresh question

- **GIVEN** the 0.2-to-1.2 fixed-boundary question was certified infeasible at quantum 48
- **WHEN** C's fixed start moves to 1.25 and the next connected observation captures that change
- **THEN** the old certificate does not classify the new question and normal admission is allowed
- **AND** the historical certificate retains its original boundary values

### Requirement: Connected optimization has bounded and stated proof scope

Each captured project SHALL have at most one optimization stage per pass without recursive live
tree reads. Every proof SHALL state its fixed external boundary scope and exclude global
optimality.

#### Scenario: Interleaving does not recurse between project reads

- **GIVEN** a valid `A.design → B.build → A.test` chain with both projects selecting optimization
- **WHEN** the connected placement is derived
- **THEN** each captured project has at most one optimization stage in that pass
- **AND** any proof describes the project's objective under its captured fixed external boundaries

### Requirement: Boundary changes invalidate downstream optimization

An upstream selection that changes later boundaries SHALL invalidate the downstream question.
Pending replacement SHALL retain valid baseline placement. Later selections SHALL preserve
earlier stage identities.

#### Scenario: An upstream selected variant changes

- **GIVEN** B has a cached optimization built after A's selected placement
- **WHEN** A's selected variant changes the external boundary before B's stage is read
- **THEN** B's previous optimization does not match the current question identity
- **AND** B retains valid baseline placement while the current question is pending

### Requirement: Connected optimization identity is complete

Each [stage identity](/libs/wbs/domain/domain/src/canonical-connected-stage-input.ts) SHALL include all placement-relevant captured inputs, including external
relationship/type, anchors, capacity mode, rank, fixed boundary placement and scheduler contract
version. It SHALL depend only on boundaries captured for that stage.

The hash SHALL include the stable owning project identities of both endpoints of an external relationship, alongside the typed relationship and its scoped endpoints.

#### Scenario: Outgoing constraints participate in cache identity

- **GIVEN** A's optimization has an outgoing relationship to a fixed B step
- **WHEN** B's captured start changes but A's local tree does not
- **THEN** A's optimization question identity changes
- **AND** a cached answer violating the new outgoing bound is not published

### Requirement: Connected snapshot reads remain non-admitting

Snapshot reads SHALL authorize and capture closure and cache selection coherently, throw on
missing required external state, and allocate no work, generations or events. Connected
components, even with isolated capacity, SHALL keep the snapshot through derivation and all
stage selections and detach before closure. Ordinary isolated capture SHALL retain its existing
lifetime.

#### Scenario: Capture does not enqueue optimization

- **GIVEN** a saved-plan or retained live capture includes an optimized external project without a ready current result
- **WHEN** the capture derives the connected placement
- **THEN** it records the valid displayed placement and explicit optimization state
- **AND** no generation, queue entry, solver slot or event is allocated by that capture

#### Scenario: An isolated connected capture excludes concurrent publication

- **GIVEN** an isolated-capacity component has external relationships and its capture snapshot has begun
- **WHEN** another connection publishes a matching optimized result between its stage selections
- **THEN** every stage in the capture uses the pre-publication snapshot
- **AND** only a subsequent capture can select that publication

### Requirement: Solver boundaries are checked before connected publication

Requests SHALL conservatively quantize incoming lower bounds, outgoing upper bounds and
shared-person bookings. Before publication, real replay SHALL check fixed foreign starts and
every FS/SS/FF boundary and reject the entire candidate on violation.

CP-SAT SHALL receive all resolved constraints with incoming and outgoing boundaries, or their exact fixed-boundary equivalents. Fast SHALL enforce each constraint at the selected successor step. Independent validation SHALL recheck every materialized real typed boundary, including the actual incoming and outgoing external boundaries, before publication.

#### Scenario: External FS targets the second step

- **GIVEN** a typed dependency targeting node `B.qa` rather than `B.dev`
- **WHEN** Fast and CP-SAT schedule the plan
- **THEN** B.QA waits for the selected predecessor finish
- **AND** B.Dev runs earlier when its other constraints permit it

#### Scenario: Cross-project SS and FF retain their actual boundaries

- **GIVEN** `A.dev SS B.dev` and `B.qa FF C.qa` across three projects
- **WHEN** either engine schedules their connected work
- **THEN** B.dev starts no earlier than A.dev starts and C.qa finishes no earlier than B.qa finishes
- **AND** neither relation is substituted with whole-work-item FS

#### Scenario: Quantization cannot hide a violated external boundary

- **GIVEN** a candidate satisfies its quantized constraints but violates a materialized real external FS, SS or FF boundary
- **WHEN** independent publication validation checks the candidate
- **THEN** it rejects the candidate and does not publish a partial component update

### Requirement: Connected tree responses bind captured optimization evidence

After structural validation, the tree's [Standard Schema validator](/libs/wbs/domain/contracts/src/http/tree-response-schema.ts) SHALL match each terminal
question's project, objective, input hash, contract, budget, quantum, wire version and canonical
stage bytes to captured siblings. Each objective uses its own variant key, including nonselected
terminals. The question hash is independent. A displayed connected objective SHALL be ready.
Finish and order comparisons SHALL both exist exactly for ready objectives. Fast may display
beside ready alternatives. The structural descriptor and local response contract SHALL remain
unchanged. The frontend SHALL bind scope to the URL project.

#### Scenario: Correctly typed detached evidence contradicts its captured siblings

- **GIVEN** a projected connected terminal tree that passes structural validation
- **WHEN** any one of those eight question fields differs from its captured sibling
- **THEN** response validation and generated client decoding refuse the response
- **AND** the semantic issue identifies the terminal question field path

#### Scenario: Connected arithmetic lacks coherent comparison evidence

- **WHEN** a displayed objective is not ready, a ready objective lacks finish or order, or a nonready objective carries either
- **THEN** response validation and generated client decoding refuse the response

#### Scenario: Internally consistent scope belongs to a different URL project

- **GIVEN** a connected tree with internally consistent scope and terminal evidence
- **WHEN** the frontend adapter reads it for a different project ID
- **THEN** the adapter refuses the project mismatch before presentation

### Requirement: Connected manual Retry observes current scoped input before writer admission

Manual Retry SHALL authorize before capture, close the reader before writer admission, and
return the immutable pre-selection stage. Before terminal lookup the coordinator SHALL compare
the submitted and current hashes. The writer SHALL recheck project and membership authority and
consult retained terminal evidence before requiring a matching generation.

Terminal and idle objectives SHALL return 409 `not-retryable` with their respective
`boundary-infeasible` or `idle` state. Terminal refusal SHALL leave optimizer state, audit,
events and children untouched. A failed sibling may retry independently on the current hash.
Missing calendars SHALL return 409 `schedule-input-unavailable` with
`dependency_calendar_missing`, addressed projectId and each missing project's ID, abbreviation
and name. Engine, cycle and calendar-range refusals SHALL retain their typed contract. This
observation SHALL enable neither a production reader nor dependency authoring.

#### Scenario: Stale request beside retained terminal evidence

- **GIVEN** the current connected question retains boundary-infeasible Time
- **WHEN** Retry submits an older hash, including after a foreign boundary changes
- **THEN** it returns stale-input-hash with the current captured hash before terminal lookup
- **AND** no optimizer state, audit or event changes and no child launches

#### Scenario: Terminal evidence survives generation replacement

- **GIVEN** a retained terminal question whose generation was replaced
- **WHEN** an authorized caller retries that current question
- **THEN** Retry returns boundary-infeasible rather than idle
- **AND** its writer makes no state changes

#### Scenario: Failed sibling remains retryable

- **GIVEN** retained terminal Time and failed Pri for one connected stage
- **WHEN** an authorized caller retries Pri with the current stage hash
- **THEN** Retry returns HTTP 202 and launches only Pri after closing the read capture
- **AND** Retry of Time still returns boundary-infeasible

#### Scenario: Membership changes after the detached read

- **GIVEN** the caller was authorized for the connected capture
- **WHEN** membership is removed after the read transaction closes and before writer admission
- **THEN** the source-owned Retry writer returns forbidden without optimizer, audit or event mutation

### Requirement: Public connected tree reads admit their captured target after closure

After its owned observation closes, public `treeWithin` SHALL admit only the requested
scheduled, enabled target using its retained pre-selection stage. It SHALL return the projection
already derived, without recapture. Coordinator admission, terminal and lifecycle rules SHALL
apply.

#### Scenario: Observation is unavailable or no admission was installed

- **GIVEN** a connected public tree observation
- **WHEN** runtime is missing or captured scheduling is unavailable
- **THEN** existing explicit unavailable behavior remains visible without admission
- **AND** a configured scheduled enabled observation lacking admission throws

#### Scenario: Existing non-admitting consumer reads a connected observation

- **WHEN** `tree`, aggregate, export, save or background capture reads a connected observation
- **THEN** it does not invoke initial live admission
- **AND** existing committed-event reactions can still admit other enabled targets after outcomes

#### Scenario: Cold target reads converge on existing work

- **GIVEN** an enabled connected target with no retained objective answers
- **WHEN** its public tree is read repeatedly while its solver children remain active
- **THEN** its captured pre-selection stage admits one current attempt per objective
- **AND** the first response retains the captured projection from before admission
- **AND** retained terminal answers suppress subsequent admission for that question

#### Scenario: A borrowed caller receives a live callback accidentally

- **GIVEN** a command graph in capture mode with staged input and a live callback
- **WHEN** the connected tree is read inside its owning unit of work
- **THEN** it presents the staged captured placement without invoking that callback
- **AND** its owner retains commit or rollback control

#### Scenario: Enablement or drain state changes when observation closes

- **GIVEN** the connected observation captured an enabled target
- **WHEN** the target becomes disabled or draining before source writer admission
- **THEN** existing source-owned admission refuses solver work
- **AND** the response still presents the captured observation

### Requirement: Connected schedule arrangement consumes the captured placement

`arrangeBySchedule` SHALL use the borrowed observation's final target placement. Foreign
projects and held positions, revisions and sibling slots SHALL stay fixed. Eligible rows SHALL
reuse suitable original slots or use finite replacements for duplicate positions. Impossible
ordering between held anchors SHALL return 409 `arrangement_positions_unavailable`. Enabled
Optimized selections without publication SHALL return `schedule_not_ready` even when Fast
displays. Missing anchors SHALL yield `dependency_calendar_missing`. Conflicts SHALL roll back
the batch. Success SHALL use one arrangement journal entry and replay stored positions.

#### Scenario: Foreign prerequisite changes target sibling order

- **WHEN** a foreign FS prerequisite delays the first target sibling behind another
- **THEN** arrangement follows the captured target dates, leaves held rows in place,
  and changes no foreign positions
- **AND** a repeated press records nothing, while undo and redo restore stored positions

#### Scenario: Unavailable captured arrangement refuses the whole batch

- **WHEN** a component anchor is missing after an earlier command in the same batch
- **THEN** arrangement returns `dependency_calendar_missing` at its command index
- **AND** the earlier command, journal, events and sequence changes are rolled back

#### Scenario: Selected optimization readiness is distinct from final placement

- **WHEN** the selected target objective is pending or terminal without publication
- **THEN** arrangement returns `schedule_not_ready` without optimizer admission or writes
- **WHEN** the selected objective is published, including a quantisation-floor decision
- **THEN** arrangement uses the final target placement, rather than the component baseline
  or the target's retained earlier optimization stage

#### Scenario: Held slots survive sparse, fractional and tied positions

- **WHEN** eligible siblings exchange schedule order around a held sibling
- **THEN** the mounted tree keeps the held sibling between the eligible rows,
  with its exact position and revision unchanged, including sparse/fractional slots
- **AND** a second press writes nothing, while undo/redo restore the exact positions

#### Scenario: Valid duplicate positions cannot always fit between fixed anchors

- **WHEN** valid duplicate eligible positions can be reordered around a held anchor
- **THEN** the command assigns finite positions whose actual `(position, id)` reader
  ordering matches the intended full sibling order
- **WHEN** that order cannot fit between immutable held anchors with equal positions
- **THEN** it returns `arrangement_positions_unavailable` without position, journal,
  event or sequence changes

### Requirement: Installed solver image acceptance covers connected questions

The solver image smoke SHALL require authenticated supervisor binds through the
installed image worker for both a feasible connected A→B→C stage and a fractional
fixed-boundary contradiction. Both built-image and supplied immutable-image modes
SHALL require these binds and retain their existing owned-resource cleanup.

#### Scenario: Feasible connected image question

- **GIVEN** fixed A at 0..1, B duration 1 and fixed C at 2..3
- **WHEN** the installed worker answers B's connected stage
- **THEN** acceptance requires the exact connected project and question identity,
  B at 1..2 and replay preserving both foreign placements

#### Scenario: Fractional contradiction reaches the installed worker

- **GIVEN** fixed A finishing at 0.2, B duration 1 and fixed C starting at 1.2
- **WHEN** the builder validates the quantum-48 lower-10/upper-9 request
- **THEN** the smoke sends those request bytes to the authenticated child
- **AND** acceptance requires its exact-scope `boundary-infeasible` response and
  solver-proven evidence from production outcome evaluation
- **AND** unknown, ordinary infeasible, malformed, foreign or invalid-boundary
  evidence fails acceptance without substituting a prepared terminal
