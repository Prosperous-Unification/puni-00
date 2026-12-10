# Authentication

<!-- module-index {"schemaVersion":1,"moduleId":"module.application.authentication","memberships":[{"kind":"path","path":"account.resource.test.ts"},{"kind":"path","path":"account.resource.ts"},{"kind":"path","path":"authentication.feature.ts"},{"kind":"path","path":"check.ts"},{"kind":"path","path":"contract.ts"},{"kind":"path","path":"login-throttle.test.ts"},{"kind":"path","path":"login-throttle.ts"},{"kind":"path","path":"machine-key.test.ts"},{"kind":"path","path":"module.test.ts"},{"kind":"path","path":"module.ts"},{"kind":"path","path":"tsconfig.json"}],"relationshipSelectors":[],"applicableChecks":["check.core.test"],"inapplicableSections":[{"section":"relationships","reason":"Direct consumer paths are recorded in externalConsumers."},{"section":"invariants","reason":"The commit-then-issue and fail-closed-verifier invariants are documented on AuthService and LoginThrottle; neither spans more than one file of this module."}],"externalConsumers":{"kind":"declared","memberships":[{"kind":"path","path":"apps/wbs/be-01/src/app.ts"},{"kind":"path","path":"apps/wbs/be-01/src/controller/auth-oidc-endpoints.ts"},{"kind":"path","path":"apps/wbs/be-01/src/controller/auth-password-endpoints.ts"},{"kind":"path","path":"apps/wbs/be-01/src/http/identity.ts"},{"kind":"path","path":"apps/wbs/be-01/src/middleware/authenticated.ts"},{"kind":"path","path":"apps/wbs/be-01/src/services.ts"},{"kind":"path","path":"libs/wbs/application/core/src/compose.ts"},{"kind":"path","path":"libs/wbs/application/core/src/index.ts"},{"kind":"path","path":"libs/wbs/application/core/src/service/auth.service.ts"}],"knowledgeLimit":"Direct imports and re-exports from TypeScript in WBS core and be-01 src, including shared fixtures. Test suites are excluded."}} -->

The fifth sealed DI Bag module in the core, following Plan history's, Bounded replay sweep's,
Realtime's and Plan import's pattern: `module.ts` seals the graph, `check.ts` is the only place
that builds a bag, and `contract.ts` states the combined account store and the throttle's two
runtime values a host must supply.

`authentication.feature.ts` registers and signs in password and OIDC accounts through the private
`account.resource.ts`, which owns account creation, lookup, and federated resolution. The
compatibility `service/auth.service.ts` constructs that resource for direct store-based callers. The
feature also resolves a session token to the caller's principal. `login-throttle.ts` (the
moved `service/login-throttle.ts`) is its own admission collaborator: a fixed-window failure limit
and bounded per-process concurrency cap over password verification, exported alongside `auth` as a
second current compatibility value rather than folded into one interface — see `module.ts`'s own
note on why. Private bindings are named under the `application.authentication` label, so a DI
failure says which module asked.

## Checks

`bunx nx run wbs-core:test`
