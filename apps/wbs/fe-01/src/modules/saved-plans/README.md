# Saved plans

<!-- module-index {"schemaVersion":1,"moduleId":"module.frontend.saved-plans","memberships":[{"kind":"path","path":"contract.ts"},{"kind":"path","path":"saved-plans.feature.test.ts"},{"kind":"path","path":"saved-plans.feature.ts"},{"kind":"path","path":"tsconfig.json"}],"relationshipSelectors":[],"applicableChecks":["check.fe-01.typecheck-module"],"inapplicableSections":[{"section":"relationships","reason":"No committed relationship extractor is pointed at this directory yet; externalConsumers names every production file outside the module that imports it, found by resolving imports on the planning date."},{"section":"invariants","reason":"That a withdrawn work package's shelf never changes and its requests send nothing is documented on SavedPlans and openSavedPlans; neither spans more than one file of this module."}],"externalConsumers":{"kind":"declared","memberships":[{"kind":"path","path":"apps/wbs/fe-01/src/components/wbs/work-package-page.tsx"},{"kind":"path","path":"apps/wbs/fe-01/src/components/wbs/saved-plan-list.tsx"},{"kind":"path","path":"apps/wbs/fe-01/src/components/wbs/saved-plans-panel.tsx"},{"kind":"path","path":"apps/wbs/fe-01/src/lib/saved-plan-save.ts"},{"kind":"path","path":"apps/wbs/fe-01/src/modules/work-package/composition.ts"},{"kind":"path","path":"apps/wbs/fe-01/src/modules/work-package/contract.ts"},{"kind":"path","path":"apps/wbs/fe-01/src/runtime/work-package-runtime.ts"}],"knowledgeLimit":"Only production importers are declared; test suites and the fixtures under apps/wbs/fe-01/src/testing that import this module are not tracked here."}} -->

The shelf belongs to the selected work package. Leaving the work package closes its watch and withdraws its routes. A node can lack checkpoint support or fail to answer the capability probe. The panel shows an availability message for the first case and reports a read failure for the second. [Shelf contract](contract.ts) · [Feature cases](saved-plans.feature.test.ts)

## Relationships

The [composition root](../work-package/composition.ts) supplies the routes. The [work package runtime](../../runtime/work-package-runtime.ts) owns the shelf lifetime. A [save in progress](../../lib/saved-plan-save.ts) survives a panel remount.

## Checks

[Work package replacement](../../components/wbs/work-package-replacement.test.tsx) exercises the mounted panel across work packages. [Runtime cases](../../runtime/work-package-runtime.test.ts) exercise withdrawal.
