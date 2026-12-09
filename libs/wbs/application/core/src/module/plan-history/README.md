# Plan history

<!-- module-index {"schemaVersion":1,"moduleId":"module.application.plan-history","memberships":[{"kind":"path","path":"check.ts"},{"kind":"path","path":"contract.ts"},{"kind":"path","path":"module.test.ts"},{"kind":"path","path":"module.ts"},{"kind":"path","path":"plan-history.feature.ts"},{"kind":"path","path":"tsconfig.json"}],"relationshipSelectors":[],"applicableChecks":["check.core.test"],"inapplicableSections":[{"section":"relationships","reason":"Direct consumer paths are recorded in externalConsumers."},{"section":"invariants","reason":"Read-before-events, append-only and the no-view rule are documented on HistoryService and installPlanHistory; none spans more than one file of this module."}],"externalConsumers":{"kind":"declared","memberships":[{"kind":"path","path":"apps/wbs/be-01/src/testing/work-package-fixture.ts"},{"kind":"path","path":"libs/wbs/application/core/src/compose.ts"},{"kind":"path","path":"libs/wbs/application/core/src/index.ts"}],"knowledgeLimit":"Direct imports and re-exports from TypeScript in WBS core and be-01 src, including shared fixtures. Test suites are excluded."}} -->

The plan's history, read. `module.ts` seals the graph and exports `history` alone, `check.ts` builds
the bag, and `contract.ts` requires the Project and Plan event resources. Private bindings are named under the `application.plan-history` label, so a DI failure
says which module asked.

## Checks

`bunx nx run wbs-core:test`
