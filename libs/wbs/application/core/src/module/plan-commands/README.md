# Plan commands

<!-- module-index {"schemaVersion":1,"moduleId":"module.application.plan-commands","memberships":[{"kind":"path","path":"admitted-scope.resource.ts"},{"kind":"path","path":"admitted-write.test.ts"},{"kind":"path","path":"admitted-write.ts"},{"kind":"path","path":"assignee-calendar.test.ts"},{"kind":"path","path":"budget-command.test.ts"},{"kind":"path","path":"check.ts"},{"kind":"path","path":"claim-command.test.ts"},{"kind":"path","path":"claim-lease-sweep.test.ts"},{"kind":"path","path":"claim-lease-sweep.ts"},{"kind":"path","path":"command-bindings.test.ts"},{"kind":"path","path":"command-bindings.ts"},{"kind":"path","path":"command-permissions.ts"},{"kind":"path","path":"command-references.ts"},{"kind":"path","path":"composition.ts"},{"kind":"path","path":"contract.ts"},{"kind":"path","path":"legacy-demands-read.test.ts"},{"kind":"path","path":"measure-command.test.ts"},{"kind":"path","path":"measure-estimate-command.test.ts"},{"kind":"path","path":"measure-fact-command.test.ts"},{"kind":"path","path":"measure-schedule.property.test.ts"},{"kind":"path","path":"module.test.ts"},{"kind":"path","path":"module.ts"},{"kind":"path","path":"plan-command-admission.test.ts"},{"kind":"path","path":"plan-command-graph.ts"},{"kind":"path","path":"plan-command-scope.test.ts"},{"kind":"path","path":"plan-commands.feature.ts"},{"kind":"path","path":"plan-commands.test.ts"},{"kind":"path","path":"resource-command.test.ts"},{"kind":"path","path":"resource-schedule.test.ts"},{"kind":"path","path":"run-command-batch.ts"},{"kind":"path","path":"runtime-authority.ts"},{"kind":"path","path":"runtime-claim.ts"},{"kind":"path","path":"runtime-command.ts"},{"kind":"path","path":"runtime-commands.resource.ts"},{"kind":"path","path":"runtime-rename-receipts.test.ts"},{"kind":"path","path":"runtime-request.test.ts"},{"kind":"path","path":"runtime-request.ts"},{"kind":"path","path":"runtime-state.ts"},{"kind":"path","path":"runtime-write.ts"},{"kind":"path","path":"step-blockage.test.ts"},{"kind":"path","path":"tsconfig.json"},{"kind":"path","path":"working-plan-directory.resource.ts"},{"kind":"path","path":"working-plan-directory.test.ts"},{"kind":"path","path":"working-plan-edges.resource.ts"},{"kind":"path","path":"working-plan-rows.resource.ts"},{"kind":"path","path":"working-plan-subtrees.resource.ts"},{"kind":"path","path":"working-plan-values.resource.ts"},{"kind":"path","path":"working-plan.resource.ts"},{"kind":"path","path":"working-plan.test.ts"},{"kind":"path","path":"working-plan.types.test.ts"}],"relationshipSelectors":[],"applicableChecks":["check.core.test"],"inapplicableSections":[{"section":"relationships","reason":"Direct consumer paths are recorded in externalConsumers."},{"section":"invariants","reason":"The commit-then-announce and one-graph-per-batch invariants are documented on PlanCommandRunner; the Working plan's closed-state refusal is documented on createWorkingPlan."}],"externalConsumers":{"kind":"declared","memberships":[{"kind":"path","path":"apps/wbs/be-01/src/app.ts"},{"kind":"path","path":"apps/wbs/be-01/src/controller/cross-work-package-dependency-fixture.ts"},{"kind":"path","path":"apps/wbs/be-01/src/controller/semantic-copy-fixture.ts"},{"kind":"path","path":"apps/wbs/be-01/src/testing/organization-harness.ts"},{"kind":"path","path":"libs/wbs/application/core/src/compose.ts"},{"kind":"path","path":"libs/wbs/application/core/src/http/agent-pool.routes.ts"},{"kind":"path","path":"libs/wbs/application/core/src/http/calendar-marker.routes.ts"},{"kind":"path","path":"libs/wbs/application/core/src/http/claim-lease.routes.ts"},{"kind":"path","path":"libs/wbs/application/core/src/http/package-step-values.routes.ts"},{"kind":"path","path":"libs/wbs/application/core/src/http/recovery-write.ts"},{"kind":"path","path":"libs/wbs/application/core/src/http/runtime-command.routes.ts"},{"kind":"path","path":"libs/wbs/application/core/src/http/work-item.routes.ts"},{"kind":"path","path":"libs/wbs/application/core/src/http/work-package.routes.ts"},{"kind":"path","path":"libs/wbs/application/core/src/index.ts"},{"kind":"path","path":"libs/wbs/application/core/src/testing/candidate-cycle.ts"},{"kind":"path","path":"libs/wbs/application/core/src/testing/writes-fixture.ts"}],"knowledgeLimit":"Direct imports and re-exports from TypeScript in WBS core and be-01 src, including shared fixtures. Test suites are excluded."}} -->

A sealed feature module installed once per composition. `composition.ts` binds the raw unit of work
and per-scope graph factory into a command transaction before constructing the runner; `module.ts`
seals the DI Bag graph, `check.ts` builds the bag, and `contract.ts` states what the host supplies. The runner itself
receives only mapped command resources, the public graph, and the direct broadcaster.

`plan-commands.feature.ts` (the moved `service/plan-commands.ts`) applies one command batch, or one
undo or redo, as a single unit of work over a service graph built for that batch alone, holds the
batch's announcements in a collector of its own until the commit has let go of its turn, and drops
them with a rollback. `run-command-batch.ts` (the moved `use-cases/run-command-batch.ts`) is its use
case: it refuses an actor without the `write` scope before a batch is admitted. `command-bindings.ts`
(the moved `service/command-bindings.ts`) is private support: the kind-indexed table that dispatches
each command to the service it belongs to. `command-references.ts` is private support for the
runner's project and organization reference checks and their existing refusal reasons. Private bindings are named under the
`application.plan-commands` label, so a DI failure says which module asked.

`claim-lease-sweep.ts` is the coordinator that gives back claims nobody renewed
(`openspec/changes/wbs-claim-leases`): at start and on an interval it releases each project's expired
leases through `PlanCommandRunner.releaseExpiredLeases`, one unit of work per project, coalescing a
revocation's request for an immediate tick; the composition root constructs it and be-01's boot starts
and stops it.

`admitted-write.ts` runs the two route writes that check the combined step-node dependency graph —
a project `depReach` change and a step removal — as one unit of work each. `composition.ts` privately
binds their raw unit of work and graph factory into a mapped route-write transaction, with
`NO_ADMISSION`; be-01's app uses `createAdmittedWrites` to bind the project and step routes.

`working-plan.resource.ts` (the moved `service/working-plan.ts`) is the Working plan, a resource
private to this module: one project's lazily retained reads, owned by one admitted batch, which the
batch's graph writes through and which refuses every read once the batch closes it.
`working-plan-directory.resource.ts`, `working-plan-edges.resource.ts`,
`working-plan-rows.resource.ts`, `working-plan-subtrees.resource.ts` and
`working-plan-values.resource.ts` are its implementation, suffixed as the resource parts they are
(WBS 040.11): nothing but the Working plan and its own moved tests imports them.
`admitted-scope.resource.ts` owns organization admission and cross-reference questions over a
private scope. Composition opens each Working plan, builds the fixed `PlanCommandServices` graph
from `plan-command-graph.ts`, and maps rollback repair through the fresh surviving scope. The
feature chooses commit, refusal and repair without receiving raw scope or a generic graph factory.
`runtime-commands.resource.ts` fixes runtime persistence to the admitted organization/project/person
and keeps its borrowed store private. Its portable ledger and accepted-record declarations live in
`../../ports/runtime-command-values.ts`; receiver authorization, canonical request and receipt checks
remain in the runtime feature helpers.
No module export names the
Working plan; `@wbs/core`'s barrel still exports `createWorkingPlan` through the former path for one
SQLite database test.

## Checks

`bunx nx run wbs-core:test`
