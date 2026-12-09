# Work package

<!-- module-index {"schemaVersion":1,"moduleId":"module.frontend.project","memberships":[{"kind":"path","path":"composition.test.ts"},{"kind":"path","path":"composition.ts"},{"kind":"path","path":"contract.ts"},{"kind":"path","path":"work-package-catalog.feature.test.ts"},{"kind":"path","path":"work-package-catalog.feature.ts"},{"kind":"path","path":"tsconfig.json"}],"relationshipSelectors":[],"applicableChecks":["check.fe-01.typecheck-module"],"inapplicableSections":[{"section":"relationships","reason":"No committed relationship extractor is pointed at this directory yet; externalConsumers names every production file outside the module that imports it, found by resolving imports on the planning date."},{"section":"invariants","reason":"That one client sits under all three ports and each module sees only its own is documented on workPackageServicesOver, and that the catalog sends nothing for a withdrawn session on createWorkPackageCatalog; neither spans another file of this module."}],"externalConsumers":{"kind":"declared","memberships":[{"kind":"path","path":"apps/wbs/fe-01/src/components/board/step-board-view.tsx"},{"kind":"path","path":"apps/wbs/fe-01/src/components/wbs/work-package-page.tsx"},{"kind":"path","path":"apps/wbs/fe-01/src/components/wbs/use-plan-import.ts"},{"kind":"path","path":"apps/wbs/fe-01/src/components/wbs/use-plan-read.ts"},{"kind":"path","path":"apps/wbs/fe-01/src/runtime/work-package-runtime.ts"},{"kind":"path","path":"apps/wbs/fe-01/src/runtime/session-runtime.ts"}],"knowledgeLimit":"Only production importers are declared; test suites and the fixtures under apps/wbs/fe-01/src/testing that import this module are not tracked here."}} -->

The [composition root](composition.ts) gives the feed, commands and markers narrow ports over one
client. The saved-plan shelf uses its own checkpoint routes. [Contracts](contract.ts)

The [session runtime](../../runtime/session-runtime.ts) owns the client and the work package catalog.
The [work package runtime](../../runtime/work-package-runtime.ts) retires the selected package before
releasing its routes.

[Composition checks](composition.test.ts) · [Catalog checks](work-package-catalog.feature.test.ts)
