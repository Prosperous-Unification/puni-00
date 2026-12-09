---
status: accepted
---

# A command batch is a unit of work the source implements

A source must provide **terminal atomicity**. After a command batch settles, its writes survive together or disappear together. Explicit post-rollback repair is a separate surviving operation. A probe saw in-flight rows on SQLite’s shared connection, so callers cannot assume read isolation. Public transactional writers take a source-owned turn to prevent a failed batch from undoing an outside write. SQLite nests savepoints under the outer transaction described in [ADR 0007](0007-a-command-batch-is-an-outer-transaction-over-the-stores-own.md). Memory stages the batch on a clone. [Port](../../libs/wbs/application/core/src/ports/unit-of-work.ts) · [Shared conformance cases](../../libs/wbs/application/conformance/src/unit-of-work-conformance.ts)

The third design review made ownership explicit. A store that requests a turn already held by its caller deadlocks. Passing its owner token through a shared browser slot would also admit an unrelated caller. The batch therefore builds its services over the stores supplied to its act. On 2026-09-06, review D28 extended that reasoning to undo repair. The ordinary journal would reacquire the held turn, and the discarded memory clone would lose the repair. A fresh admitted scope addresses the surviving state while the batch still holds its turn. Refusals return values, so throwing cannot be the sole rollback signal. [Design history](../2026-09-05-ports-and-adapters-plan.md) · [SQLite rollback and failure handling](../../libs/wbs/adapters/store-sqlite/src/sqlite-unit-of-work.ts)

Review D24 superseded D15 after observing a committed route publish while the next batch held announcements. Refusing that batch dropped the route’s event. Each batch now owns its collector and flushes it after commit and coordinator release. Ordinary routes publish directly. Event-log writes belong to the transaction. Replay and retention use the public store. [Production composition tests](../../apps/wbs/be-01/src/service/announcement-ownership.db.test.ts)

## Considered options

- Limiting swappability to SQL would tie every source to the SQLite transaction model. A file source could stage changes and atomically rename. A future PostgreSQL source would bind scoped stores to its transaction client. It would retain the borrowed connection and a session lock through repair, since rollback releases a transaction-level lock. These are design alternatives for unbuilt sources.
- Holding a shared announcement slot through delivery would serialize unrelated writes behind gateway latency.
- Aggregate methods such as `applyPlanBatch` would duplicate the existing service layer in the runner and replace the per-command store API.

## Consequences

The shared-occupancy amendment of 2026-10-25, accepted by Dany on 2026-11-01, requires cross-project capacity and claim-limit checks to hold a suitable organization or resource lock from the first read through the write. A lock per project would let two projects each claim the last available capacity. SQLite and memory currently serialize source-wide. Conformance case (m) checks that guarantee. A future keyed adapter needs a two-project contention case when it introduces the key. [Occupancy decision](../../openspec/changes/wbs-shared-occupancy/design.md) · [SQLite occupancy checks](../../libs/wbs/adapters/store-sqlite/src/shared-occupancy.db.test.ts)

Saved-plan history owns its connection and quota transaction. A successful independent save survives either batch outcome, and bounded contention can yield `snapshot_busy`. In memory, swapping transactional tables must preserve that independent history. This was a design risk identified before implementation. Source capabilities also govern service availability. A project whose selected engine is unavailable gets `engine_unavailable`, since substituting an engine could silently change its dates. [History conformance](../../libs/wbs/application/conformance/src/stores/history-batch.ts) · [Source capability contract](../../libs/wbs/application/conformance/src/source-declaration.ts)
