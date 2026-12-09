# Preferences

<!-- module-index {"schemaVersion":1,"moduleId":"module.frontend.preferences","memberships":[{"kind":"path","path":"browser-storage.repository.test.ts"},{"kind":"path","path":"browser-storage.repository.ts"},{"kind":"path","path":"contract.ts"},{"kind":"path","path":"fake-browser-storage.ts"},{"kind":"path","path":"module.test.ts"},{"kind":"path","path":"module.ts"},{"kind":"path","path":"preference-keys.ts"},{"kind":"path","path":"preferences.feature.test.ts"},{"kind":"path","path":"preferences.feature.ts"},{"kind":"path","path":"preferences.resource.test.ts"},{"kind":"path","path":"preferences.resource.ts"},{"kind":"path","path":"tsconfig.json"}],"relationshipSelectors":[],"applicableChecks":["check.fe-01.typecheck-module"],"inapplicableSections":[{"section":"relationships","reason":"No committed relationship extractor is pointed at this directory yet; externalConsumers names every production file outside the module that imports it, found by resolving imports on the planning date."}],"externalConsumers":{"kind":"declared","memberships":[{"kind":"path","path":"apps/wbs/fe-01/src/components/wbs/gantt-detail.ts"},{"kind":"path","path":"apps/wbs/fe-01/src/components/wbs/work-package-settings-modal.tsx"},{"kind":"path","path":"apps/wbs/fe-01/src/components/wbs/remembered-layout.ts"},{"kind":"path","path":"apps/wbs/fe-01/src/lib/remembered.ts"},{"kind":"path","path":"apps/wbs/fe-01/src/lib/theme.ts"},{"kind":"path","path":"apps/wbs/fe-01/src/runtime/application-runtime.ts"},{"kind":"path","path":"apps/wbs/fe-01/src/runtime/application-services-context.tsx"}],"knowledgeLimit":"Only production importers are declared; test suites and the fixtures under apps/wbs/fe-01/src/testing that import this module are not tracked here."}} -->

## Invariants

An invalid saved preference should let the reader reopen the page with its default. A browser that denies storage access reports the failure. The [resource cases](preferences.resource.test.ts) cover both paths. Existing readers depend on the [storage keys](preference-keys.ts) and their byte formats. The [feature cases](preferences.feature.test.ts) write the named preferences and inspect the stored bytes.

## Relationships

The [module](module.ts) also exports its preferences resource because the [layout store factory](../../lib/remembered.ts) resolves per-work-package keys against the current application runtime. A feature that owns these stores could retire that export.

## Checks

The [application boundary test](../../delivery-boundaries.test.ts) checks direct browser storage access. The [adapter cases](browser-storage.repository.test.ts) exercise the browser, and the [module cases](module.test.ts) exercise its lifetime.
