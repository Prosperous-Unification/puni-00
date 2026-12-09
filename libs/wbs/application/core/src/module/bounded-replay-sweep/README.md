# Bounded replay sweep

<!-- module-index {"schemaVersion":1,"moduleId":"module.application.bounded-replay-sweep","memberships":[{"kind":"path","path":"bounded-replay-sweep.feature.ts"},{"kind":"path","path":"check.ts"},{"kind":"path","path":"contract.ts"},{"kind":"path","path":"module.test.ts"},{"kind":"path","path":"module.ts"},{"kind":"path","path":"retention-job.ts"},{"kind":"path","path":"retention-timer.ts"},{"kind":"path","path":"tsconfig.json"}],"relationshipSelectors":[],"applicableChecks":["check.core.test"],"inapplicableSections":[{"section":"relationships","reason":"Direct consumer paths are recorded in externalConsumers."},{"section":"invariants","reason":"The read-before-events and single-timer-loop invariants are documented on RetentionTimer and retentionSweep; none spans more than one file of this module."}],"externalConsumers":{"kind":"declared","memberships":[{"kind":"path","path":"libs/wbs/application/core/src/compose.ts"},{"kind":"path","path":"libs/wbs/application/core/src/index.ts"}],"knowledgeLimit":"Direct imports and re-exports from TypeScript in WBS core and be-01 src, including shared fixtures. Test suites are excluded."}} -->

The bounded replay sweep, run on a schedule. This is the second sealed DI Bag module in the core,
following Plan history's pattern: `module.ts` seals the graph and exports `retention` alone,
`check.ts` builds the bag, and `contract.ts` states the Event log and Plan event resources and the
scheduling primitives a host must supply. Private bindings are named under the
`application.bounded-replay-sweep` label, so a DI failure says which module asked.

`bounded-replay-sweep.feature.ts` (the moved `use-cases/retention-sweep.ts`) coordinates both
bounded rules; `retention-job.ts` forwards each rule to its resource; `retention-timer.ts` is
the lifecycle adapter that runs the sweep on a schedule — its `start()`/`stop()` stay called by
`bootBe01` exactly as before this module existed, so the module registers no disposer of its own.

## Checks

`bunx nx run wbs-core:test`
