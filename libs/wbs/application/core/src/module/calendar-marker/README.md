# Calendar marker

<!-- module-index {"schemaVersion":1,"moduleId":"module.application.calendar-marker","memberships":[{"kind":"path","path":"calendar-marker.resource.test.ts"},{"kind":"path","path":"calendar-marker.resource.ts"},{"kind":"path","path":"check.ts"},{"kind":"path","path":"contract.ts"},{"kind":"path","path":"module.test.ts"},{"kind":"path","path":"module.ts"},{"kind":"path","path":"tsconfig.json"}],"relationshipSelectors":[],"applicableChecks":["check.core.test"],"inapplicableSections":[{"section":"relationships","reason":"Direct consumer paths are recorded in externalConsumers."},{"section":"invariants","reason":"The single-clock-reading `createdAt` and announce-after-write rules are documented on CalendarMarkerService; neither spans more than one file of this module."}],"externalConsumers":{"kind":"declared","memberships":[{"kind":"path","path":"apps/wbs/be-01/src/app.ts"},{"kind":"path","path":"apps/wbs/be-01/src/testing/organization-harness.ts"},{"kind":"path","path":"libs/wbs/application/core/src/compose.ts"},{"kind":"path","path":"libs/wbs/application/core/src/http/calendar-marker.routes.ts"},{"kind":"path","path":"libs/wbs/application/core/src/index.ts"},{"kind":"path","path":"libs/wbs/application/core/src/testing/writes-fixture.ts"}],"knowledgeLimit":"Direct imports and re-exports from TypeScript in WBS core and be-01 src, including shared fixtures. Test suites are excluded."}} -->

[Calendar markers](calendar-marker.resource.ts) record work-package events on a calendar date. [Composition](../../compose.ts) and its [scope isolation tests](../../compose.test.ts) cover installation.

## Checks

`bunx nx run wbs-core:test`
