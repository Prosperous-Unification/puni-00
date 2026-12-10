# Plan event

<!-- module-index {"schemaVersion":1,"moduleId":"module.application.plan-event","memberships":[{"kind":"path","path":"check.ts"},{"kind":"path","path":"contract.ts"},{"kind":"path","path":"module.test.ts"},{"kind":"path","path":"module.ts"},{"kind":"path","path":"plan-event.resource.ts"},{"kind":"path","path":"tsconfig.json"}],"relationshipSelectors":[],"applicableChecks":["check.core.test"],"inapplicableSections":[{"section":"relationships","reason":"Direct consumer paths are recorded in externalConsumers."},{"section":"invariants","reason":"Retention cutoff and newest-first ordering are documented on PlanEventService."}],"externalConsumers":{"kind":"declared","memberships":[{"kind":"path","path":"libs/wbs/application/core/src/compose.ts"},{"kind":"path","path":"libs/wbs/application/core/src/index.ts"},{"kind":"path","path":"libs/wbs/application/core/src/module/bounded-replay-sweep/bounded-replay-sweep.feature.ts"},{"kind":"path","path":"libs/wbs/application/core/src/module/bounded-replay-sweep/contract.ts"},{"kind":"path","path":"libs/wbs/application/core/src/module/bounded-replay-sweep/module.ts"},{"kind":"path","path":"libs/wbs/application/core/src/module/bounded-replay-sweep/retention-job.ts"},{"kind":"path","path":"libs/wbs/application/core/src/module/bounded-replay-sweep/retention-timer.ts"},{"kind":"path","path":"libs/wbs/application/core/src/module/plan-history/contract.ts"},{"kind":"path","path":"libs/wbs/application/core/src/module/plan-history/module.ts"},{"kind":"path","path":"libs/wbs/application/core/src/module/plan-history/plan-history.feature.ts"}],"knowledgeLimit":"Direct imports and re-exports from TypeScript in WBS core and be-01 src, including shared fixtures. Test suites are excluded."}} -->

Retained plan events are read and pruned through `PlanEventService` over one store scope. The
feature modules for History and Bounded replay sweep consume this resource.

## Checks

`check.core.test` runs the core suite.
