# Realtime

<!-- module-index {"schemaVersion":1,"moduleId":"module.application.realtime","memberships":[{"kind":"path","path":"check.ts"},{"kind":"path","path":"contract.ts"},{"kind":"path","path":"gateway-broadcaster.test.ts"},{"kind":"path","path":"gateway-broadcaster.ts"},{"kind":"path","path":"module.test.ts"},{"kind":"path","path":"module.ts"},{"kind":"path","path":"realtime.feature.ts"},{"kind":"path","path":"replay-buffer.property.test.ts"},{"kind":"path","path":"replay-buffer.test.ts"},{"kind":"path","path":"replay-buffer.ts"},{"kind":"path","path":"replay-orchestrator.ts"},{"kind":"path","path":"replay-step-identities.ts"},{"kind":"path","path":"tsconfig.json"}],"relationshipSelectors":[],"applicableChecks":["check.core.test"],"inapplicableSections":[{"section":"relationships","reason":"Direct consumer paths are recorded in externalConsumers."},{"section":"invariants","reason":"The durable-before-push and buffer-then-log-fallback invariants are documented on GatewayBroadcaster and ReplayOrchestrator respectively; none spans more than one file of this module."}],"externalConsumers":{"kind":"declared","memberships":[{"kind":"path","path":"libs/wbs/application/core/src/compose.ts"},{"kind":"path","path":"libs/wbs/application/core/src/http/internal.routes.ts"},{"kind":"path","path":"libs/wbs/application/core/src/index.ts"}],"knowledgeLimit":"Direct imports and re-exports from TypeScript in WBS core and be-01 src, including shared fixtures. Test suites are excluded."}} -->

The third sealed DI Bag module in the core, following Plan history's and Bounded replay sweep's
pattern: `module.ts` seals the graph, `check.ts` is the only place that builds a bag, and
`contract.ts` states the Event log resource, two runtime ports, and the buffer/replay limits a host
must supply. Private bindings are named under the `application.realtime`
label, so a DI failure says which module asked.

`realtime.feature.ts` (the moved `use-cases/replay.ts`) admits an internal principal before
replaying resume points; `replay-buffer.ts` is the bounded, per-subscription fast-path cache;
`gateway-broadcaster.ts` is the durable-then-push adapter of the neutral `Broadcaster` port
(`ports/project-event.ts`), exported as the concrete class rather than the port itself because
`apps/wbs/be-01/src/services.ts` calls its `pushRecorded` method, one level beyond the port
contract. `replay-orchestrator.ts` answers a reconnecting client's resume from the buffer, falling
back to the log. Composition still decorates the returned `broadcaster` with
`OptimizerTriggerBroadcaster` exactly as before this module existed — that stays root-private
wiring, not part of this module.

## Checks

`bunx nx run wbs-core:test`

The colocated broadcaster and replay-buffer suites cover durable publishing, bounded
retention and replay invariants under that target.

## Wiki registration

The [pilot policy](../../../../../../../docs/wiki-policy/policy.json) records the selected predecessor.
The [module extraction plan](../../../../../../../docs/superpowers/plans/2026-09-21-batch-6/040-6-e2-realtime.md) records the original label decision.
