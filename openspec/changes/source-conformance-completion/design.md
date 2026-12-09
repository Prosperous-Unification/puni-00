## Context

The September 2026 change extended four shared kits to the nineteen store families offered at that time. A declared case could previously appear in a report without running. The [implementation record](verify.md) preserves the original observations.

## Goals / Non-Goals

Provide executable, capability-specific evidence for every store family, with a closed inventory and proved checks. Preserve valid memory exclusions without promising parity for unoffered behavior. This change does not implement absent features, change source semantics or treat a declared/skipped test as a passing one.

## Decisions

### Inventory and file ownership

Keep the [expected cases](/libs/wbs/application/conformance/src/case-manifest.ts) independent of [kit registration](/libs/wbs/application/conformance/src/source-conformance.ts). Removing a kit must leave evidence of what is missing. Writer authority follows the source lifetime. It sits outside CRUD certification. A passing case certifies only its named behavior.

### Fixture and capability protocol

The [source declaration](/libs/wbs/application/conformance/src/source-declaration.ts) defines capabilities, gaps, fixtures, seed identities, read-only observations and phase controls. Use public source readers so a write to disconnected state is observable. Each case opens fresh state. Phase controls belong to the source that owns the operation.

Accountless sources can declare users absent. A partial family records the exact failed case and observed mismatch. Staged-source, independent-history and portable-composition guarantees remain mandatory. SQLite exercises its own contention mechanism.

### Execution and report semantics

The [case runner](/libs/wbs/application/conformance/src/case-runner.ts) records setup, assertion and cleanup failures so the other cases can finish. [Certification](/libs/wbs/application/conformance/src/certification.ts) rejects a failed or incomplete full run and reports exactly which offered cases passed. A partial run cannot certify a source.

A gap must reference an existing case and include its reason and actual failing assertion from an isolated run with that exclusion removed. If removing it passes, delete the stale gap. Normal certification need not rerun every known missing feature as an expected failure, but changes to that method or its case invalidate its gap evidence and require a fresh bypass probe. Never add blanket method/port wildcards to hide new failures. Adding actuals/measures/progress missing-step cases must first run them, then either preserve newly observed gaps or fix them in separately authorized implementation; this packet does not require the latter.

### Named broken sources and proof scope

`brokenSource(source, fault)` returns the same source-factory interface with one named fault active after setup. The shared registry uses `FaultId = \`break:${CaseId}\``for one canonical matrix fault per case. For a case with several separately asserted mutations, add explicit literal suffixes to that case's registry entry (for example`break:savedPlans.write:bytes-and-bodies:utf8-length`and`break:savedPlans.write:bytes-and-bodies:header-only`); never accept arbitrary strings. `Fault` is the discriminated union derived from these registered IDs, each carrying its owning case ID and typed adapter control. Registry completeness checks require at least one reachable fault per new or changed check; cases with multiple checks retain all of their separate fault entries. Store/method substitutions retain the real port signature. Wrappers explicitly forward unchanged methods and preserve the receiver of class methods; spreading an instance would lose prototype methods and fail setup rather than the intended assertion. Mutants are never exported by production sources.

For black-box value/scope omissions a typed decorator is sufficient. For transactional claims the source adapter injects the fault **inside** its real operation: SQLite uses an isolated constraint/trigger or the existing connection seam; staged memory uses a test-only failure barrier in its source factory. Throwing from a wrapper after a completed successful transaction is not an atomicity proof. Each faulty run first proves its fixture is reachable and the named phase was entered, then requires the selected assertion to fail. Baseline → fault → restored baseline runs use the same actual shared case, not a duplicated miniature check.

### Closed family case and fault matrix

The [case catalog](/libs/wbs/application/conformance/src/case-manifest.ts) identifies the cases. The linked registrations own their fixture values, actions and expected observations. The original fault choices and observation windows were:

- [work packages](/libs/wbs/application/conformance/src/stores/work-packages.ts) — Omit starting-step write; omit project predicate on update; ignore acting user in access read. Assert after operation settles through independent public reads, with both projects pre-asserted.
- [users](/libs/wbs/application/conformance/src/stores/users.ts) — Replace existing user on duplicate; key OIDC by subject alone; ignore verified-email conflict. Observe exact accounts after refusal/second resolution, using different issuer IDs and preexisting verified identities.
- [steps](/libs/wbs/application/conformance/src/stores/steps.ts) — Omit add/rename storage change or report success for unknown. Read the relevant project after settlement; retain existing case IDs/report history.
- [directory](/libs/wbs/application/conformance/src/stores/directory.ts) — Broaden assignment removal predicate; perform rename before unknown-service refusal. Assert refused operation leaves exact original directory state and unaffected assignment keys after settlement.
- [capacity](/libs/wbs/application/conformance/src/stores/capacity.ts) — Omit project/team key, store zero on clear, report success on missing ref. Assert exact maps/lists after settled writes/refusal, including unaffected sentinels.
- [priorityBands](/libs/wbs/application/conformance/src/stores/priority-bands.ts) — Return empty defaults; replace only A's first band; broaden A's replacement deletion across projects. Assert both configured complete ladders after replacement so B's fallback cannot hide scope destruction; service validation is not duplicated in the store kit.
- [calendarMarkers](/libs/wbs/application/conformance/src/stores/calendar-markers.ts) — Remove id tie-break; omit project predicate; pass shifted 2026-09-11 through the actual create path. Assert actual returned/read marker fields after each targeted write; use the ISO literal directly without host-timezone inference.
- [eventLog](/libs/wbs/application/conformance/src/stores/event-log.ts) — Reuse MAX(seq) of retained events. Observe the next recorded sequence after empty retention, not latestSeq before the next append.
- [planEvents](/libs/wbs/application/conformance/src/stores/plan-events.ts) — Ignore workItem filter; use <= cutoff; prune journal with history. Assert exact event IDs/count after reads/prune and that the journal sentinel remains.
- [workItems](/libs/wbs/application/conformance/src/stores/work-items.ts) — Omit respacing; apply scalar patch before reference refusal; skip promoted child; fail to acquire the first frozen number; clear every frozen row. Assert complete row/junction/parent/position snapshots after each operation, not service-derived display numbers alone.
- [estimates](/libs/wbs/application/conformance/src/stores/estimates.ts) — Ignore source predicate or copy without removal. Read both items after move; keep current unknown-step memory gap until a bypass run proves it closed.
- [actuals](/libs/wbs/application/conformance/src/stores/actuals.ts) — Omit replacement/removal key; copy on move; answer written for missing step. Observe exact public list after settlement, with two projects/items/steps preventing broad predicates from passing.
- [measures](/libs/wbs/application/conformance/src/stores/measures.ts) — Omit metric from identity; move only one metric; accept absent step. Assert all triple keys and values after replacement/removal/move/refusal.
- [progress](/libs/wbs/application/conformance/src/stores/progress.ts) — Leave stale state on replace; store a not-started surrogate; copy rather than transfer; accept absent step. Assert exact stored entries after settlement, not a service rollup that could hide one.
- [dependencies](/libs/wbs/application/conformance/src/stores/dependencies.ts) — Dedupe by edge ID; remove only outgoing edges; omit pair predicate. Assert exact predecessor/successor sets after operations with both incoming/outgoing sentinels.
- [subtrees](/libs/wbs/application/conformance/src/stores/subtrees.ts) — Route copied dependencies to a second fixture; omit removedMeasures metric; remove transaction/staged rollback with a late injected failure. Assert all source state after rejection; a failure before any write is rejected as an unwired proof.
- [journal](/libs/wbs/application/conformance/src/stores/journal.ts) — Split journal/history tables or transactions; clear both users' redo; retain old preconditions. Assert after settlement through journal and planEvents public readers; late-failure checkpoint must follow journal insert.
- [savedPlans](/libs/wbs/application/conformance/src/stores/saved-plans.ts) — Replace byte count with string.length; run quota check before its atomic write; store only header; ignore nullable creator; commit first body before late failure. Assert after rejection/readback; quota rival is attempted inside the held check phase, with source-specific expected serialization/busy behavior.
- [savedPlanCapture](/libs/wbs/application/conformance/src/stores/saved-plan-capture.ts) — Drop a capture-only directory; reread one directory outside snapshot; share backing array; return empty object for absent project. Assert during controlled interleave/after next independent read; changing only revisioned rows cannot prove directory tearing.

Task 3.1 keeps five faults for its five work-item cases. Move has no invented
sixth mutation. A skipped promotion settles differently through the real
sources: staged memory exposes the surviving child's old parent link, while
SQLite's foreign key refuses and rolls back. The shared case therefore records
whether the operation refused and always reads the complete row/parent snapshot
after settlement; either outcome differs from the required successful promoted
state. The patch fault reaches its phase only after a separate scalar patch has
returned success and `findById` observes that write, before the original
unknown-team refusal is invoked.

The four successful work-item cases compare the complete public project-A list
against an independently cloned expected list, with only the specified row
changes applied, and compare project B unchanged. Their setup gives affected
survivors nonempty team, service, type and external-reference junctions; SQLite
also retains the seeded tag witness. Revision remains in every comparison. The
shared postcondition admits only the two exact revision policies exposed by the
public sources: unchanged structural bookkeeping, or the durable source's exact
increments (one directly reparented row for move, each reparented child for
promotion, and one increment per frozen-number batch member). It admits neither
mixed nor arbitrary revision changes.

Literal StepState values are in_progress/done; MeasureMetric values are token_estimate/token_actual/hours_actual. Import their final declarations rather than creating another union. Kit authors do not add validations the port assigns to services/controllers. Unknown reference behavior is asserted only where the existing port models it.

The issuer/subject distinction fixture uses different unclaimed verified email addresses for its two issuers, so it does not accidentally enter the separate verified-email-conflict case. Plan-event ordering is `(createdAt descending, id descending)`; use tied IDs a/b/c and assert c/b/a independently of insertion order. The [capture case](/libs/wbs/application/conformance/src/stores/saved-plan-capture.ts) exercises the [capture type](/libs/wbs/domain/domain/src/saved-plan-capture-values.ts). Capacity is a ReadonlyMap and its expected entries are compared independently; an array/count-only check does not cover it.

### Independent history and real concurrency

Add cross-family `history.batch:independent-commit` and `history.batch:independent-rollback` to the expected supplemental suite beside existing unit-of-work conformance. Memory's staged source must accept the interleaved history write and assert its exact saved ID remains after either terminal decision. Core C6 already requires that behavior; it cannot be allowlisted.

SQLite can legitimately answer snapshot_busy while another connection holds its write lock. The declaration therefore includes historyAdmission: 'immediate-busy' for SQLite or 'independent-write' for staged memory. The supplemental manifest selects an exact required admission case from that discriminant: `history.batch:busy-does-not-wait` or `history.batch:interleaved-success-survives`, respectively. Both also run preexisting successful-save survival through commit and rollback. Never use `if outcome !== written return` to claim survival ran. The memory arm asserts written before entering its survival assertion; the SQLite arm asserts snapshot_busy while the batch remains held, then verifies an independently successful preexisting save survives settlement. These are named mechanism variants, not SQLite behavioral gaps or permission to skip durability.

Quota races cannot blindly use Promise.all on synchronous bun:sqlite because a waiting BEGIN can block the thread releasing the first one. Reuse the production saved-plan check callback window and immediate-busy second connection from saved-plan-in-transaction.db.test.ts. Memory uses a controlled competing write against the same atomic history state. Both assert one final slot cannot be consumed twice, while mechanism observations remain adapter-specific.

For memory, hold the first write inside its real quota callback, invoke the rival writer without awaiting its outcome from that callback, and release the first callback only after the rival call has been issued. Then await both outcomes. Require the first plan to be written and exactly one new plan in the final public list; the rival must be quota-refused after observing the first plan's updated holding, or must have reported modeled snapshot_busy while the first callback was held. Never accept two written outcomes or an unexplained thrown error. This permits the port's existing contention outcomes without requiring memory to imitate SQLite's lock implementation. With quota checking moved outside the atomic write, both checks can see the old holding and the final exact-ID assertion must fail. The case's held phase and release order are fixed test protocol, not implementer choices.

Capture interleaves use source-specific barriers at the first real snapshot read. A SQLite fault uses its isolated read connection; memory pins a cloned state epoch. The shared assertion reads PlanInputReads only. Transaction atomicity/failure controls remain adapter tests, never a fake transaction reimplementation in the kit.

### Execution targets

Run the [shared harness](/libs/wbs/application/conformance/project.json) and each source's `test:conformance` target. The [SQLite](/libs/wbs/adapters/store-sqlite/project.json) and [memory](/libs/wbs/adapters/store-memory/project.json) targets own their fixtures and source-specific faults.

## Risks / Trade-offs

More kits expose memory lag, which must become named evidence rather than a forced feature implementation. Global source-state leakage or setup writes that erase sentinels can make cross-project checks vacuous; each case opens fresh state and verifies prerequisites before activating its fault. A fully closed family inventory is not complete semantic coverage of every source method. Adapter mechanisms, especially SQLite busy behavior, cannot be inferred from a portable wrapper's success.

## Migration Plan

Close the family/report inventory first; move the four existing families without changing IDs; add the thirteen families in the ordered groups in tasks.md; add two history families and cross-source settlement cases; then validate certification targets, prove every new check and run the integrated gate. No verify.md is produced during preparation.

## Open Questions

No architecture decision is assigned to an implementer. Actual memory gaps and observed fault diagnostics are bounded factual checks. Record exact outcomes; do not guess them or silently broaden a contract.
