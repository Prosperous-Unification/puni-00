# Awaited provider lifecycle

## Interfaces

The caller awaits a single `close()` on the [store bundle](../../../apps/twilight-structure/twilight-dash/cli/src/runs/open-stores.ts). The [memory adapter](../../../apps/twilight-structure/twilight-dash/cli/src/runs/testing/memory-stores.ts), [SQLite adapter](../../../apps/twilight-structure/twilight-dash/cli/src/runs/sqlite/run-store.ts) and [SQLite factory](../../../apps/twilight-structure/twilight-dash/cli/src/runs/sqlite/open-stores.ts) own their types and resource handling.

## Timing and implementation

SQLite rejects work still waiting for admission when closure begins. A writer that already entered the transaction can finish its bounded retries before native disposal. The [SQLite lifecycle suite](../../../apps/twilight-structure/twilight-dash/cli/src/runs/sqlite/store-lifecycle.db.test.ts) holds a real writer to exercise both sides of that distinction.

## Explicit failure change and bounds

If native disposal fails, later close calls observe the original failure. The fixture retains its storage for diagnosis. The [source acceptance record](verify.md#provider-lifecycle-source-acceptance--2026-10-27) records the change from the older synchronous behavior.

## Two viable alternatives

A separate disposal method would make each caller responsible for two cleanup operations. Allowing every queued write to finish would change the admission contract. The chosen behavior gives callers one completion to await and preserves rejection for work still in the queue.

## Caller ownership

[Shared fixture cleanup](../../../apps/twilight-structure/twilight-dash/cli/src/runs/testing/close-fixtures.ts) waits for peers even when a close throws synchronously. The [implementation checklist](provider-lifecycle-tasks.md) links the executable memory and SQLite cases. The original caller inventory and its assumptions are described in `git show 646f8bdd175eeb6d70ae7931bf122c8c55404ec1:openspec/changes/twilight-agentic-workflows/provider-lifecycle-design.md`.

## Evidence limits

These tests establish local resource disposal. Activity settlement, production transfer and shutdown of a future network provider need separate evidence. The [parent tracker](tasks.md) carries those outstanding decisions.
