# Saved plans

<!-- module-index {"schemaVersion":1,"moduleId":"module.application.saved-plans","memberships":[{"kind":"path","path":"check.ts"},{"kind":"path","path":"connected-history.test.ts"},{"kind":"path","path":"connected-history.ts"},{"kind":"path","path":"contract.ts"},{"kind":"path","path":"input12-comparison-meaning.test.ts"},{"kind":"path","path":"input12-comparison-summary.test.ts"},{"kind":"path","path":"input13-integrity.test.ts"},{"kind":"path","path":"module.test.ts"},{"kind":"path","path":"module.ts"},{"kind":"path","path":"plan-comparison-meaning.test.ts"},{"kind":"path","path":"plan-comparison-meaning.ts"},{"kind":"path","path":"save-plan.ts"},{"kind":"path","path":"saved-plan-comparison.test.ts"},{"kind":"path","path":"saved-plan-comparison.ts"},{"kind":"path","path":"saved-plan-integrity.test.ts"},{"kind":"path","path":"saved-plan-integrity.ts"},{"kind":"path","path":"saved-plan-schedule.ts"},{"kind":"path","path":"saved-plan-values.ts"},{"kind":"path","path":"saved-plan-write-error.ts"},{"kind":"path","path":"saved-plan.resource.ts"},{"kind":"path","path":"saved-plans.feature.ts"},{"kind":"path","path":"stored-codec-rename.test.ts"},{"kind":"path","path":"tsconfig.json"},{"kind":"path","path":"versioned-saved-plan-body.test.ts"}],"relationshipSelectors":[],"applicableChecks":["check.core.test"],"inapplicableSections":[{"section":"relationships","reason":"Direct consumer paths are recorded in externalConsumers."},{"section":"invariants","reason":"The write-order, fail-fast and verify-on-read invariants are documented on SavedPlanService and the integrity functions; none spans more than one file of this module."}],"externalConsumers":{"kind":"declared","memberships":[{"kind":"path","path":"libs/wbs/application/core/src/compose.ts"},{"kind":"path","path":"libs/wbs/application/core/src/http/saved-plan.routes.ts"},{"kind":"path","path":"libs/wbs/application/core/src/index.ts"},{"kind":"path","path":"libs/wbs/application/core/src/service/saved-plan-schedule.ts"},{"kind":"path","path":"libs/wbs/application/core/src/service/saved-plan.service.ts"},{"kind":"path","path":"libs/wbs/application/core/src/testing/current-saved-plan.ts"}],"knowledgeLimit":"Direct imports and re-exports from TypeScript in WBS core and be-01 src, including shared fixtures. Test suites are excluded."}} -->

The sixth sealed DI Bag module in the core, following Plan history's, Bounded replay sweep's,
Realtime's, Plan import's and Authentication's pattern: `module.ts` seals the graph, `check.ts` is
`check.ts` builds the bag, and `contract.ts` states the digest, scheduler, id and clock callbacks,
optional quota and two saved-plan stores a host must supply. The bag constructs one private
SavedPlanResource over those stores.

`saved-plans.feature.ts` orchestrates capture, scheduling, serialization, hashing and comparison.
`saved-plan.resource.ts` owns capture, persistence, integrity, list projection, quota inside the
write transaction and principal-based touch authorization. `saved-plan-values.ts` holds their shared
read and touch outcomes. The compatibility service accepts direct store-based construction. `save-plan.ts` (the moved `use-cases/save-plan.ts`) admits one
save for an authenticated actor and announces it after it is written. `saved-plan-integrity.ts`
and `saved-plan-schedule.ts` provide stored-body verification and detached scheduling of a captured
plan. `saved-plan-comparison.ts` projects immutable per-side scope, objective outcomes and exact
pre-selection boundaries with frozen historical readers. It is dormant until compare HTTP, client
and UI contracts can be wired together; it accepts no live capabilities. Private bindings are named under the
`application.saved-plans` label, so a DI failure says which module asked.

## Checks

`bunx nx run wbs-core:test`
