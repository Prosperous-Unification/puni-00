# Provider Lifecycle Implementation Plan

The [source acceptance](verify.md#provider-lifecycle-source-acceptance--2026-10-27) records completion of this change. The [publication record](verify.md#runtime-dispatch-publication--2026-10-28) identifies the reviewed source and merge. The parent change tracks [remaining provider and transfer work](tasks.md).

## Global constraints

The [intent](provider-lifecycle-intent.md) owns the scope. Use the [design](provider-lifecycle-design.md) for the choice of drain semantics and the limits of the SQLite evidence.

## Task 1: Complete the bundle lifecycle and every cleanup caller as one unit

- [x] **Step 1: Write the lifecycle tests, then observe meaningful red.**
- [x] **Step 2: Apply both lifecycle bodies and seven signature changes.**
- [x] **Step 3: Carry completion through every registered cleanup owner.**
- [x] **Step 4: Run green and preserve existing negative coverage.**
- [x] **Step 5: Prove changed checks break, one fault at a time.**
- [x] **Step 6: Review the complete diff and finish parent-owned verification.**

## Complete test-only helper

[Fixture cleanup](../../../apps/twilight-structure/twilight-dash/cli/src/runs/testing/close-fixtures.ts) waits for every peer and preserves the causes when one or more closes fail.

## Complete memory test

[Memory lifecycle regression](../../../apps/twilight-structure/twilight-dash/cli/src/runs/store-lifecycle.test.ts)

## Complete real SQLite test

[SQLite lifecycle regressions](../../../apps/twilight-structure/twilight-dash/cli/src/runs/sqlite/store-lifecycle.db.test.ts) cover a held writer, queued calls, native disposal failure and recovery. The test that throws synchronously from one fixture also checks the remaining peers.

## Self-review and limits

The passing cases exercise the memory and SQLite adapters. A future network provider needs its own shutdown and contention evidence. The original planning fixtures can be recovered with `git show 646f8bdd175eeb6d70ae7931bf122c8c55404ec1:openspec/changes/twilight-agentic-workflows/provider-lifecycle-tasks.md`.
