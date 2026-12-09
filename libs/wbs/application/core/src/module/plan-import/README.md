# Plan import

<!-- module-index {"schemaVersion":1,"moduleId":"module.application.plan-import","memberships":[{"kind":"path","path":"check.ts"},{"kind":"path","path":"composition.ts"},{"kind":"path","path":"contract.ts"},{"kind":"path","path":"import-values.ts"},{"kind":"path","path":"imported-plan-settings.test.ts"},{"kind":"path","path":"imported-plan.resource.ts"},{"kind":"path","path":"imported-steps.resource.ts"},{"kind":"path","path":"module.test.ts"},{"kind":"path","path":"module.ts"},{"kind":"path","path":"plan-import.feature.ts"},{"kind":"path","path":"prepare-import.ts"},{"kind":"path","path":"resolve-import-dependencies.test.ts"},{"kind":"path","path":"resolve-import-dependencies.ts"},{"kind":"path","path":"tsconfig.json"}],"relationshipSelectors":[],"applicableChecks":["check.core.test"],"inapplicableSections":[{"section":"relationships","reason":"Direct consumer paths are recorded in externalConsumers."},{"section":"invariants","reason":"The commit-then-publish and directory-names-are-authoritative invariants are documented on ImportService; neither spans more than one file of this module."}],"externalConsumers":{"kind":"declared","memberships":[{"kind":"path","path":"apps/wbs/be-01/src/testing/organization-harness.ts"},{"kind":"path","path":"libs/wbs/application/core/src/compose.ts"},{"kind":"path","path":"libs/wbs/application/core/src/http/import.routes.ts"},{"kind":"path","path":"libs/wbs/application/core/src/index.ts"},{"kind":"path","path":"libs/wbs/application/core/src/testing/catalogue-import.ts"},{"kind":"path","path":"libs/wbs/application/core/src/testing/import-service-source-contract.ts"},{"kind":"path","path":"libs/wbs/application/core/src/testing/writes-fixture.ts"}],"knowledgeLimit":"Direct imports and re-exports from TypeScript in WBS core and be-01 src, including shared fixtures. Test suites are excluded."}} -->

The fourth sealed DI Bag module in the core, following Plan history's, Bounded replay sweep's and
Realtime's pattern: `module.ts` seals the graph, `check.ts` builds the bag, and `contract.ts`
states the source requirements. `composition.ts` privately binds the raw unit of work and per-scope
graph factory into a mapped transaction before constructing `ImportService`.

`plan-import.feature.ts` (the moved `service/import.service.ts`) admits one prepared archival plan
inside a single unit of work, reconciling deployment-global directory names before writing a fresh
project tree and publishing only after commit. `prepare-import.ts` is its private support: it
validates and normalizes a plan document over pure values, asking only the `Scheduler` port whether
the requested engine is supported. `import-values.ts` owns the prepared file-reference vocabulary
and its two pure row projections; `prepare-import.ts` retains the public type exports.
`imported-plan.resource.ts` is its private resource:
`ImportedPlanResource` makes every repository write of one admitted import over the scope its unit of
work supplies, so the feature never names a repository port (WBS 040.11). Private bindings are named under the `application.plan-import`
label, so a DI failure says which module asked.

## Checks

`bunx nx run wbs-core:test`
