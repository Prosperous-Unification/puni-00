# PostgreSQL operation-order prerequisite

Source observation only, pinned to `9917286d18ae327182558f9eec17463fe01339ac`, tree `f40d36482cfdfb2bdf915e48b4a97be0fdaa732d` (ancestor of `64572eeeb6a393662b29c2377ba9278a7d85e21f`). No PostgreSQL implementation, protocol adoption or runtime acceptance is supplied. Exactly **26 RunStore + 2 ArtifactStore = 28 method rows** match the parsed ports and SQLite object methods. Bundle close is common lifecycle context, outside the 28-method census.

Bun 1.4.4 ran TypeScript 6.0.3 syntax-tree inspection through `/home/df/wd/puni/puni-00/node_modules/typescript/lib/typescript.js`; this is not typechecking, compilation or test proof. The companion JSON inventories **208 core TypeScript files, two adjacent TypeScript registration tests and two orientation documents: 212 files total**. It records SHA256 hashes, working-copy equality and embedded complete method/helper source. The JSON also hashes the read-only approved-direction design. No source, dependency, index or branch was changed; no tests, gates, databases, containers, services or network were used. Historical `Proof:` comments and test assertions below were read, not rerun.

## Shared execution and commit boundary

Every row uses the same queue: [sqlite/run-store.ts:136](https://github.com/Prosperous-Unification/puni-00/blob/9917286d18ae327182558f9eec17463fe01339ac/apps/twilight-structure/twilight-dash/cli/src/runs/sqlite/run-store.ts#L136). Capture previous turn and enqueue own turn before first await; wait previous; reject closed; use bounded busy attempts; `BEGIN IMMEDIATE` for writes, `BEGIN` for reads; run synchronous operation; **COMMIT before returning the operation value** (:154–157). Errors roll back before classification/retry; failed rollback preserves both causes and stops replay (:111–125,159–165). Read transaction snapshots span all queries. Artifacts receive this exact transact closure (:1223). Shared close fences immediately, rejects queued operations and drains admitted work (:1225–1237).

For RunStore writes, `readAuthority` reads metadata then clock after lock acquisition and asserts monotonicity (:173–187). `permitsMutation` requires exact current live persisted owner; caller expiry is irrelevant. Every normal reply eventually calls `finish`: persist `last_observed_at` for applied, duplicate **and refusal**, mark semantic format usage on applied only (:188–208), then wrapper COMMIT. Current format6 usage publication checks one UPDATE plus readback used=1 before completion. Thrown errors roll everything back. Thus a refusal/duplicate can be a durable clock-only mutation. Ownership acquisition/renewal have no per-invocation immutable replay journal. None of this grants external receiver authority or authenticates retained receipts.

`readHistory` is a complete physical/catalog/provenance/counter/capacity/outbox audit, not just a target fetch: [sqlite/read-history.ts:25](https://github.com/Prosperous-Unification/puni-00/blob/9917286d18ae327182558f9eec17463fe01339ac/apps/twilight-structure/twilight-dash/cli/src/runs/sqlite/read-history.ts#L25). `requireAttempt` and `findExecution` invoke further provenance audits; [sqlite/read-executions.ts:9](https://github.com/Prosperous-Unification/puni-00/blob/9917286d18ae327182558f9eec17463fe01339ac/apps/twilight-structure/twilight-dash/cli/src/runs/sqlite/read-executions.ts#L9), [sqlite/read-executions.ts:26](https://github.com/Prosperous-Unification/puni-00/blob/9917286d18ae327182558f9eec17463fe01339ac/apps/twilight-structure/twilight-dash/cli/src/runs/sqlite/read-executions.ts#L26). `applyChange` updates attempt then run and deletes reservation iff capacity is no longer held (:256–272). These adapter responsibilities cannot be replaced by calling `plan*` alone.

## Complete ordering matrix

Each row is ordered boundary → queue/lock → clock/authority → audit/adapter guards → replay/fresh planner → coupled writes → clock/usage → COMMIT/reply. No ordering is implied between alternative paths beyond the explicit sequence. The suite census is 27 exported entrypoints plus five private contract helpers. Primary suite names in the packet identify existing shared test exports; companion JSON enumerates all syntactically reachable suites, direct call sites and direct test references, with stated static-analysis limits.

From this evidence directory, list the methods or read a single operation.

```sh
bun read-operation-order.ts --list
bun read-operation-order.ts stageWrite
```

Each view includes the pinned source revision, port, implementation location, ordered stages, helper references, focused tests and operation notes. Line numbers in the independent review refer to the [published matrix and helper index](https://github.com/Prosperous-Unification/puni-00/blob/f1790d53052f6cae9f5f14fadc87d456b0d1b651/openspec/changes/workflow-postgres-provider/evidence/postgres-operation-order.md?plain=1#L19-L79).

## Prerequisites that remain explicit

- Preserve guards outside reusable planners: four write-local exclusions before replay; active recovery interlock before fresh execution; live-owner fencing; complete history/provenance before duplicate evaluation; global capacity integrity; exact physical publication/count/ack/obligation updates; finish clock/usage and commit boundary.
- Preserve family-specific replay: original execution/claim/turn/write/consumption/receipt/recovery replies versus current attempt returned by admission/completion duplicate and current run returned by createRun duplicate. No universal original-ack semantics may be inferred.
- Preserve decoder timing. Acquisition audits before clock; createRun decodes submitted candidate before permitsMutation; admitAttempt decodes full inputs inside transaction before clock; recovery/coupled/runtime families defer full decode until after owner/history. The createRun stale-target test corrupts persisted state; it does not settle malformed candidate vs owner_stale precedence. No dedicated candidate-order test was located.
- Artifacts use the same queue and write lock, with integrity before retained/metadata_conflict, but require no semantic owner, no run-history audit and no semantic clock/usage mutation.
- No contradictory implementation behavior was established by this source pass. Do not silently normalize observed asymmetries. PostgreSQL private transaction/lock/bootstrap, durable settings, bounded backend lifecycle and transfer-envelope design/proofs remain separate unresolved prerequisites in the approved-direction design.
- All runtime tests, negative-control reruns, compiler checks and exact-source gates were intentionally skipped per the read-only assignment. Source references and historical Proof comments cannot certify passing PostgreSQL acceptance.

The companion JSON is the checkable evidence inventory: exact port and implementation census, all method bodies, ordered row fields, complete selected helper source, file SHA256/byte sizes, parser identity/hash, exact source test-title expressions, direct call sites and syntactic suite reachability. It makes no runtime acceptance claim.

Additional source-only verification: 27 exported shared suite entrypoints and five private helpers are distinguished in JSON; 54 syntactic suite registration sites are enumerated with exact first-argument expressions. Registration is not execution. Orientation file hashes are included alongside 208 runs TypeScript hashes and two adjacent coordination registration-file hashes.

Publication: [compressed companion JSON](postgres-operation-order.json.gz), [packet manifest](postgres-operation-order-manifest.json), and [independent review](postgres-operation-order-review.md). The count clarification above addresses the review’s nonblocking wording finding; original reviewed hashes remain in that review. No runtime proof or protocol adoption is added.
