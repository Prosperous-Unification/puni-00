---
status: accepted
---

# Ports live in a framework-free core lib; adapters live outside it

A CLI, worker or HTTP adapter must be able to run the same WBS use case.
Folder conventions had allowed repository values to leak into services.
Separate Nx projects make dependency direction enforceable and let each
runtime supply its own ports. The SQLite and memory sources are peers. Tests
can compose the application with a memory source without giving production
code a dependency on that adapter. [Enforced boundaries](../../eslint.config.js),
[boundary tests](../../tools/tool-devsync/src/eslint-boundaries.test.ts) and
[project tag validation](../../tools/tool-devsync/src/workspace-projects.test.ts)

Keep domain values and shared HTTP shapes in separately addressable projects.
The frontend, MCP and document emitter can then consume a shape without a
path to its bound server handler. Standard Schema validates values but does
not supply the document metadata the emitter needs. Generate descriptors
from the same declaration so the validation and published schema agree.
[Schema behavior](../../libs/wbs/domain/contracts/src/http/schema-shape.test.ts)
and [handler type contract](../../libs/wbs/application/core/src/http/endpoint.test.ts)

A ring is a dependency attribute; a project keeps its identity when its path
changes. Here “layer” already means a folder inside a project. The extraction
plan records the original placement and the changes made during review.
[Ports and adapters plan](../2026-09-05-ports-and-adapters-plan.md)

## Considered options

**Folders inside `apps/wbs/be-01/src` with ESLint path rules.** Least churn. Rejected because
nothing outside be-01 can then compose the services — a CLI, a worker, gw-01 — which is
half of what the split is for, and because folder-scoped lint rules are the kind of check
that is scoped to where the fault is not (`svg-export-and-gutter`, 2026-08-31).

**Two packages, core + be-01, drizzle staying beside Elysia.** Rejected: the SQLite source
would not be swappable as a unit, and the in-memory source would stay a test fixture rather
than a peer implementation the conformance kit holds to the same contract.

**Core as `runtime:bun`, keeping `node:crypto`, `node:async_hooks` and `jose` as imports.**
The first review's recommendation and this ADR's own second draft. Rejected by Dany the same
day in favor of an isomorphic core. Runtime wrappers are injected; the later proposal to
replace `AsyncLocalStorage` with a single browser slot was itself rejected after the review
reproduced an outside publication entering a following batch's queue. A collector bound to
one batch's service graph removes the need for that runtime dependency (D24).

**One `@wbs/core` project holding domain and contracts as subpaths.** Rejected because Nx
boundaries are per project: fe-01 depending on core for `@wbs/core/domain` would be free to
import `WorkItemService`, and nothing would fail.

## Consequences

The composition test runs the core over the in-memory source, while the
backend supplies the runtime and database adapters. Keep authorization and
announcements with the use case so another entry point cannot bypass them.
An announcement collector belongs to its batch's service graph, which avoids
giving unrelated writes the active batch's context. [Composition cases](../../libs/wbs/application/core/src/compose.test.ts)
and [unit-of-work decision](0015-a-command-batch-is-a-unit-of-work-the-source-implements.md)

The gateway's WebSocket upgrade was outside this extraction. Migration CLI
paths were also part of the deployment contract, so moving the backend and
updating those callers had to happen together. [Extraction plan](../2026-09-05-ports-and-adapters-plan.md)
