## ADDED Requirements

### Requirement: Step maximum parallelism is a sparse authored fact

Each leaf and same-project step SHALL have at most one authored maximum, an integer from 1
through 1000. Set SHALL replace only that pair. Remove SHALL restore absence, distinct from
explicit equality with the row default. Reads SHALL throw on missing, foreign or parent
references, invalid maxima and duplicate pairs. Project reads SHALL expose ownerless corruption.

#### Scenario: Explicit equal-default survives a default change

- **GIVEN** a row default of 1 and a stored Dev override of 1
- **WHEN** the row default becomes 4
- **THEN** Dev retains its explicit 1 and an unstated QA continues inheriting 4

#### Scenario: Replacing and removing one pair preserves others

- **GIVEN** Dev and QA overrides on a leaf
- **WHEN** Dev is set twice and then removed
- **THEN** Dev has no fact and QA retains its original value

#### Scenario: Invalid facts are refused independently

- **WHEN** a write names a parent, foreign-project step, missing owner, missing step,
  fractional value, value below 1 or value above 1000
- **THEN** the write fails without changing stored facts

#### Scenario: Corruption remains visible

- **GIVEN** a retained override whose referenced step or owner was removed outside the adapter
- **WHEN** the affected project is read
- **THEN** the read throws rather than silently omitting the fact or inheriting a default

### Requirement: Override writes share the source transaction

Memory and SQLite source inventories SHALL expose the same [sparse store](/libs/wbs/application/core/src/ports/step-parallel-store.ts). Outside readers SHALL
see committed facts and the original rows after any refused or throwing batch. SQLite
replacement SHALL retain creation audit, update modification audit and bump the owner revision
in one transaction.

#### Scenario: Late failure rolls back a mixed override batch

- **GIVEN** an existing Dev override
- **WHEN** a batch replaces Dev, adds QA, removes Dev and fails or refuses commit
- **THEN** outside readers see exactly the original Dev fact and no QA fact

### Requirement: Persistence rollout preserves meaning

The forward migration SHALL be additive with a paired down migration. Downgrade SHALL
refuse while any override remains and SHALL retain both table and migration ledger. Public
writers SHALL stay disabled until compatible readers, lifecycle and transfer guards are
released and incompatible writers are drained. An empty table SHALL permit rollback.

#### Scenario: Retained facts block rollback

- **GIVEN** one stored override
- **WHEN** schema rollback would remove its table
- **THEN** rollback fails with an explicit preservation/removal instruction and retains the fact

### Requirement: Public editing eventually authors or clears one node policy

The complete feature SHALL offer authorized structured-node set and clear operations through
the common command path used by HTTP, MCP, batches and UI. It SHALL reject non-leaf and
cross-project targets transactionally, journal exact before/after sparse facts, publish revision
changes and preserve absence through undo/redo. A step-cell editor SHALL display whether its
value is inherited or explicit, including explicit equality with the row default.

#### Scenario: Undo restores an explicit equal-default override

- **GIVEN** an explicit Dev value equal to the row default
- **WHEN** the user clears the override and undoes that clear
- **THEN** the explicit fact returns rather than an indistinguishable inherited value

### Requirement: Node policy eventually resolves before resource clamps

The complete feature SHALL resolve explicit node maximum parallelism before the row default,
then apply the existing named-person width of 1 and narrowest configured pool clamp. Fast,
optimized request construction, independent publication validation and live node resource
reads SHALL agree. Unknown and zero-duration nodes SHALL retain current zero-resource rules.
This foundation SHALL leave all existing scheduling and Stage 7a reads unchanged.

#### Scenario: One node differs from its sibling

- **GIVEN** row default 4, explicit QA maximum 2 and a pool of 3
- **WHEN** the complete feature resolves resources without a named assignee
- **THEN** Dev has width 3 and QA has width 2

### Requirement: Lifecycle and transfers eventually preserve authored overrides

The complete feature SHALL account for overrides on first-child hand-down, leaf restoration,
work-item and step deletion, project deletion, duplication, imports/exports, saved-plan capture,
rollback and history replay. Identity-preserving edits SHALL preserve facts. Transfers SHALL
remap structured IDs and preserve absence versus explicit equality. An edit without an
unambiguous preservation mapping SHALL refuse before losing authored meaning. Document and
snapshot versions SHALL be allocated after inspecting current schemas; unsupported versions
SHALL fail visibly.

#### Scenario: First-child hand-down retains a policy

- **GIVEN** a leaf with an explicit Dev override
- **WHEN** its first child is added through the complete feature
- **THEN** the override is remapped with the other concrete node facts in the same transaction,
  or the operation refuses atomically with the affected reference

### Requirement: Pure node policy resolution preserves provenance

For one concrete node, [`resolveStepParallel`](/libs/wbs/domain/domain/src/step-parallel.ts) SHALL validate the row maximum and any supplied
override's exact pair and maximum. Absence returns the inherited row maximum. Presence returns
explicit provenance, even at equality. The resolver SHALL capture the override maximum once and
return that validated value detached. Resource projections, scheduler consumers, writers and
stepless boundaries SHALL retain their existing behavior.

#### Scenario: Equal explicit value remains authored

- **GIVEN** row maximum 1 and an explicit Dev override of 1
- **WHEN** the pure resolver is called before and after the row maximum changes to 4
- **THEN** both calls return explicit provenance and maximum 1

#### Scenario: Resolved policy composes with existing resource clamps

- **GIVEN** row maximum 4, explicit QA maximum 2 and pools of 8 and 3
- **WHEN** the pure resolver output is passed to the existing resource resolver
- **THEN** unnamed Dev has width 3 and unnamed QA has width 2
- **AND** a named QA has width 1 while an unsized-only Dev retains width 4

#### Scenario: Supplied accessor changes between reads

- **GIVEN** an override maximum getter that returns 2 first and 1001 subsequently
- **WHEN** the pure resolver reads the override
- **THEN** it reads the getter exactly once and returns explicit maximum 2

### Requirement: Saved plans preserve sparse authored parallelism

Schema 8 saved-plan input SHALL capture `stepParallels` from the project's snapshot, detach the
collection and retain explicit equality. Capture and current stored reads SHALL require
well-formed unique leaf/step pairs with known endpoints and integer maxima 1 through 1000.
Canonical order SHALL use owner then step identity. Additions, removals and maximum edits SHALL
compare as capacity changes at that pair. Schema 7 SHALL gain an empty collection in memory with
historical bytes preserved.

#### Scenario: Capture preserves equality and absence

- **GIVEN** row maximum 1, an explicit Dev maximum 1 and no QA override
- **WHEN** a saved plan is captured and live overrides are cleared
- **THEN** the captured Dev fact remains 1 and no QA fact is invented

#### Scenario: Legacy history has no authored overrides

- **GIVEN** a stored schema 7 input body
- **WHEN** the current reader normalizes it
- **THEN** its in-memory schema 8 input has an empty override collection and stored bytes remain unchanged

### Requirement: Step removal refuses retained sparse parallelism

Step removal SHALL check current sparse facts inside the write transaction after authorization.
Absent and foreign steps remain not-found. Either cascade value SHALL refuse an explicit target,
including equality, with HTTP 409 `referenced_by_step_parallel` and detached nodes ordered by
work-item and step identity. Missing or foreign owners, parents, invalid maxima and duplicate
memory pairs SHALL throw before mutation. Refusal SHALL preserve facts, revisions, journal and
events and roll back earlier batch writes. Clearing the last target fact SHALL restore normal
removal with sibling and foreign facts intact.

#### Scenario: Cascade cannot erase authored parallelism

- **GIVEN** a leaf's explicit Dev maximum equals its row default and QA has a separate override
- **WHEN** Dev is removed with either cascade value
- **THEN** removal refuses with only the Dev node reference and changes no stored state
- **AND** after Dev's fact is explicitly cleared, Dev can be removed while QA remains unchanged

#### Scenario: Late authored fact wins over preflight

- **GIVEN** service preflight observes no generic usage
- **WHEN** another write retains a Dev parallelism fact before authoritative removal
- **THEN** the transaction refuses removal with the current exact Dev references

### Requirement: Version 9 JSON exports refuse unsupported authored parallelism

The version 9 JSON writer SHALL return HTTP 409 with exactly `{ "error":
"unsupported_step_parallelism" }` for valid authored policy, including equality. Shared capture
SHALL read sparse facts with the project and tree in one SQLite observation. Isolated export
SHALL require its project store. Missing, unreadable or malformed evidence SHALL throw,
including invalid maxima, duplicate pairs, unknown or foreign owners or steps and parent owners.
Shared capture SHALL fail even for uncoded steps. With valid facts, uncoded-step refusal takes
precedence. Empty facts SHALL preserve canonical v9 bytes. Refusal SHALL preserve facts,
revisions, journal and events. Markdown, imports, version and public writer availability SHALL
retain their existing contracts.

#### Scenario: Retained equality cannot be silently dropped

- **GIVEN** one leaf step has an explicit maximum equal to its row default
- **WHEN** its project is exported as JSON in isolated or shared mode
- **THEN** export refuses with the bare unsupported_step_parallelism 409 and no writes
- **AND** clearing the final fact restores ordinary version 9 export

#### Scenario: Shared evidence survives later writes

- **GIVEN** a shared export observation captures an authored sparse fact
- **WHEN** another connection clears that fact before the export response is serialized
- **THEN** the export still refuses from its detached captured evidence

### Requirement: Create preserves retained sparse facts before a leaf becomes a parent

After project, actor and parent validation, create SHALL read the admitted sparse store before
stamps, IDs or writes. A valid nonnull parent with retained facts SHALL return
`referenced_by_step_parallel` with detached nodes in store order. Unreadable or malformed
evidence SHALL throw before mutation.

#### Scenario: Explicit equality blocks first-child create atomically

- **GIVEN** a leaf retains one or more explicit step maxima, including its row default
- **WHEN** a command batch patches a row then creates that leaf's first child
- **THEN** the batch refuses with the create command index/kind and exact node pairs
- **AND** earlier writes, journal entries and events roll back
- **AND** parent statements and all step facts remain unchanged

#### Scenario: Empty selected policy permits existing create behavior

- **GIVEN** unrelated siblings or foreign projects retain sparse facts
- **WHEN** creating a root or a child under a parent with no selected facts
- **THEN** create and its existing undo/redo semantics continue unchanged

#### Scenario: Invalid parent and forbidden actor do not consult sparse evidence

- **WHEN** a project or parent is absent or foreign, or an actor lacks admission
- **THEN** existing not-found or forbidden refusal precedes sparse access

#### Scenario: Corrupt existing-parent facts cannot bypass create validation

- **GIVEN** a selected parent already has children and corrupt sparse facts
- **WHEN** another child is requested
- **THEN** the trusted-state failure throws before any writes

### Requirement: Move preserves sparse destination policy before mutation

After actor, membership and structural checks, move SHALL read each nonnull destination in
admitted scope before stamps, statement clearing or writes. Valid retained policy SHALL return
HTTP 409 `referenced_by_step_parallel` with detached destination nodes in store order. Malformed
or unreadable evidence SHALL throw, including on same-parent and existing-parent moves. Root
moves skip the read. Empty selection SHALL preserve ordinary movement and incoming-subtree and
unrelated facts.

#### Scenario: Mixed command batch cannot make an authored sparse owner a parent

- **GIVEN** destination Dev and QA facts and an unrelated sibling fact
- **WHEN** a batch patches a row and moves another row under that destination
- **THEN** the move command index/kind and only destination Dev/QA nodes reach HTTP 409
- **AND** all earlier writes, destination statements, revisions, journal and events roll back

#### Scenario: Invalid destination and unauthorized actor precede sparse disclosure

- **WHEN** a move names an absent or foreign destination, creates a cycle or lacks admission
- **THEN** the existing structural or access refusal occurs before sparse access

#### Scenario: Undo and redo refuse newly retained destination policy

- **GIVEN** a journalled move whose replay destination later gains valid sparse policy
- **WHEN** undo or redo would move a row beneath that destination
- **THEN** replay refuses as stale_undo even when destination revision is unchanged
- **AND** replay writes roll back and the stale history entry is discarded by existing policy
- **AND** replay with no destination policy succeeds while unrelated sparse facts survive

### Requirement: Work-item deletion refuses retained sparse owners

Until deletion snapshots and history own sparse policy, removal SHALL reject retained facts,
including equality. Leaf/cascade selects the removed subtree and promote only its root. After
authorization, context and strategy checks, removal SHALL read admitted evidence before stamps,
IDs or writes. Valid facts SHALL yield HTTP 409 `referenced_by_step_parallel` with command
index/kind and detached nodes in store order. Missing, unreadable or corrupt evidence SHALL
throw. Refusal SHALL preserve statements, facts, revisions, events and journal and roll back
earlier batch writes.

Redo-delete, undo-create and undo-duplicate SHALL check their exact remove owners after root,
subtree and metadata validation, before mutation. Retained policy SHALL return `stale_undo`,
discard the stale entry and roll back earlier replay writes. Trusted-state failure SHALL return
HTTP 500 and preserve the journal. Empty selection and unrelated or surviving promoted-child
policy SHALL preserve ordinary deletion and replay.

#### Scenario: Cascade retains descendant equality

- **GIVEN** two descendant leaves hold Dev and QA overrides, including explicit equality
- **WHEN** their ancestor is removed with cascade
- **THEN** removal refuses with exactly those descendant references before any writes
- **AND** promoting the ancestor preserves the surviving descendants and every sparse fact

#### Scenario: Newly authored policy blocks compensating deletion without revision drift

- **GIVEN** a completed delete followed by undo, create, or duplicate with one history entry
- **AND** a removed owner gains a sparse fact without changing its revision
- **WHEN** redo-delete, undo-create, or undo-duplicate applies a preceding replay patch
- **THEN** deletion refuses as stale_undo and that patch is rolled back
- **AND** the existing stale-history policy discards the entry while retaining every fact

#### Scenario: Trusted read failure preserves replay history

- **GIVEN** compensating deletion follows a replay patch
- **WHEN** its required sparse reader throws or returns corrupt trusted facts
- **THEN** HTTP returns 500 and rolls back the patch and all deletion state
- **AND** the exact original journal entry remains available

### Requirement: Forward duplication refuses retained source sparse policy

After authorization, source and size checks, duplicate SHALL read the original subtree including
root and parents in admitted scope. Valid policy SHALL return `referenced_by_step_parallel` with
detached nodes in reader order before IDs, placement, stamps or writes. Missing, unreadable or
corrupt selected evidence SHALL throw. Unrelated and foreign facts SHALL keep their owners and
permit an empty selection to duplicate.

#### Scenario: Retained equal-default descendant policy refuses a mixed batch

- **GIVEN** a source subtree leaf with explicit maximum one and unrelated policy
- **WHEN** duplication follows a patch in the same admitted transaction
- **THEN** the shared command returns exact HTTP 409 nodes at the duplicate command
- **AND** the patch, journal, revisions, events and all source facts roll back

#### Scenario: Empty selected policy permits duplication and replay

- **GIVEN** no policy on source subtree rows and retained unrelated policy
- **WHEN** duplication, undo and redo run
- **THEN** each succeeds and unrelated sparse facts retain their exact owners

### Requirement: Restore preserves sparse destination policy before mutation

Restore SHALL check the surviving root parent in admitted scope after collision, missing-parent,
projected shape, attempts and deletion-state checks, before blockage replacement or insertion.
Any nonnull parent requires a read, including existing parents. A null parent skips it. Retained
policy SHALL roll back replay, return `stale_undo` and discard stale history. Absent, corrupt or
unreadable evidence SHALL roll back replay with HTTP 500 and the journal intact. Redo-duplicate
SHALL restore its snapshot without rereading source policy.

#### Scenario: Redo-create and undo-delete detect retained policy without revision drift

- **GIVEN** a journalled child create undone for redo or a deleted child awaiting undo
- **AND** the surviving parent gains sparse policy without changing revision
- **WHEN** replay applies a preceding patch and then restores the child
- **THEN** HTTP returns stale_undo and the patch and every restore write roll back
- **AND** the stale journal entry is discarded while every sparse fact survives

#### Scenario: Broken destination evidence preserves history

- **GIVEN** a restore follows a replay patch
- **WHEN** its targeted reader throws or selected policy has corrupt maximum or parent ownership
- **THEN** HTTP returns 500 with all replay writes rolled back and the exact journal preserved

#### Scenario: Earlier refusal and empty destination retain existing behavior

- **WHEN** replay lacks admission or fails revision, typed shape or deletion-state checks
- **THEN** that existing refusal precedes sparse access
- **AND** empty selected policy or unrelated policy permits replay with its exact facts intact
- **AND** root restoration succeeds without consulting a poisoned sparse reader

### Requirement: Terminal work-package drain validates incident sparse policy

The work-package arm of terminal optimization drain SHALL validate sparse facts
synchronously inside its existing transaction after absent, open, waiting and
existing dependency refusals and before deletion. Selection SHALL include facts
whose actual work-item owner belongs to the deleting work package OR whose
work-item owner is wholly absent, preserving missing references through left
joins. Sharing an organization-level step definition alone SHALL NOT make a
known bystander's fact incident. Selected owners SHALL exist in the deleting
work package; selected step definitions SHALL exist in its actual organization,
and explicit values SHALL exist for the exact (work package, step) pair. Package
organization mappings and actual parent/organization evidence SHALL agree. This
terminal identity validation SHALL NOT add live binding/type applicability
admission. The owner SHALL be a leaf and the maximum SHALL be an integer from
1 through 1000. Malformed or unavailable trusted evidence SHALL throw
without graph deletion. Valid local policy SHALL cascade with successful terminal
work-package deletion; bystander policy SHALL remain byte-equal.

#### Scenario: Selected identity corruption prevents cleanup

- **GIVEN** a target-owned fact naming a missing or foreign-organization definition, missing exact package values, or a wholly absent work-item owner
- **WHEN** raw finish, last-slot release or expired reclaim reaches terminal work-package deletion
- **THEN** validation throws and restores all graph, generation, slot and sparse state

#### Scenario: Shared definition identity does not confer package ownership

- **GIVEN** packages A and B use the same organization-level definition S
- **WHEN** A finishes deleting while a sparse fact belongs to B's work item
- **THEN** B's fact, values, shared definition and scope bindings remain unchanged
- **AND** malformed B policy or missing (B, S) values does not veto A
- **AND** B's own terminal drain refuses its selected missing values

#### Scenario: Trusted malformed and unavailable evidence cannot become absence

- **GIVEN** a selected missing owner, missing step, parent owner or invalid maximum
- **OR** absent or unreadable sparse storage
- **WHEN** terminal work-package deletion is attempted
- **THEN** it throws before cleanup and rolls back preceding slot and generation changes

#### Scenario: Valid policy survives every rollback boundary

- **GIVEN** valid equal-default and unequal target policy plus bystander policy and journal history
- **WHEN** installed deletion or last-slot release fails after capture or during event insertion
- **THEN** graph, sparse facts, journal, slots, events and sequences are restored exactly
- **AND** retry after removing the fault deletes only the target policy and graph

#### Scenario: Existing drain outcomes retain precedence

- **WHEN** a target is absent, open, waiting, contract-only or fails an earlier dependency check
- **THEN** its existing behavior precedes sparse access even if sparse storage is unavailable

### Requirement: Browser writer presents sparse preservation refusals

On a step-deletion or project-command `referenced_by_step_parallel`, the writer SHALL announce
the preservation refusal once, return `refused`, release busy state and skip retries. Only
completed requests in the gesture SHALL add refresh obligations. Unknown variants SHALL reach
the exhaustive failure boundary.

#### Scenario: Step deletion and commands meet retained sparse policy

- **WHEN** either existing mutation route answers the typed sparse-preservation 409
- **THEN** the writer publishes one readable preservation refusal, returns refused and releases busy
- **AND** it retries nothing and performs no success or ambiguous-outcome reread

#### Scenario: A completed gesture prefix precedes a sparse refusal

- **WHEN** an earlier request completes before the command request is refused for sparse policy
- **THEN** only the completed request's resources are reread and the writer remains refused
