# Cross-project dependency claim review

The ledger preserves all 1,572 previously indexed byte ranges of file 12603 at `646f8bdd`. Each range was checked against the original Git bytes, SQLite wording, original line numbers and initial class. Its 83 distinct owner paths resolve in the working tree. Of the 1,572 ranges, 11 have qualified readings, 133 have partial readings, 978 have proposed checks and 450 remain indexed. Among the indexed ranges, 68 belong to the existing HTTP and WebSocket review. A suggested intervention can span several neighboring clauses. Each row retains its particular setup or acceptance condition. The number of proposed rows counts textual obligations, not independent tests. [Frozen ledger](cross-project-case-review.tsv.gz) · [Prior HTTP and WebSocket review](delta-owner-review.md)

## Spec ownership

The working spec fell from 245,796 to 239,197 bytes. Its release, transport and reader requirements now link to the specific design sections that own the operating sequence, receipt format and input epochs. The UC2 requirement keeps its four library and six fixture names because its design points back to the spec for the list. Before-and-after comparisons of the installed OpenSpec CLI’s JSON returned the same 121 ordered requirement names and all 369 complete scenario objects for this spec. Six other handoff requirements and six scenarios are written under a decorated proposal heading which the parser excludes on both sides. All 375 literal Markdown scenario blocks are byte-for-byte equal before and after the edits. Promotion of the proposed six and native production acceptance remain separate decisions. Ordinary validation passed. Strict validation returned 1 both times, with 53 warnings before and 51 afterward and no new warning message. [Cross-project spec](../../openspec/changes/cross-project-dependencies/specs/cross-project-dependencies/spec.md) · [Handoff design](../../openspec/changes/cross-project-dependencies/original-handoff-design.md) · [Eligibility owner](../../openspec/changes/cross-project-dependencies/original-handoff-eligibility.md)

## Recovery classifier

An internally complete participant roster can carry operator claims while durable activation or exposure still requires attended recovery. In a disposable copy of the real classifier, an early return of `requires-dormant-admission` when `participants.unresolved.length === 0` survived all 78 original tests. The strengthened existing case seals a complete roster with a valid activation receipt, then independently with valid exposure intent. Both must select `requires-attended-recovery`. The mutant now fails that case with 77 passing and 1 failing. The restored implementation passes all 78 with 133 assertions. This demonstrates a gap in the evidence classifier's regression suite. Actual host exclusion and operational restart authority require independent evidence. [Classifier](../../tools/tool-deploy/src/k8s/dependency-evidence.ts) · [Regression case](../../tools/tool-deploy/src/k8s/dependency-evidence.test.ts)

## Local verification

Bun 1.4.4 passed 528 tests across the following 23 files, with 3,912 assertions. The mounted controller cases use local SQLite and actual command paths. The Kubernetes cases exercise the codec and controlled API adapters. Vitest passed all 11 cases in the dependency search component under its UTC view configuration. The uncached Nx `tool-deploy:typecheck` and Prettier check of the edited test passed. [Component cases](../../apps/wbs/fe-01/src/components/wbs/dependency-search.test.tsx) · [Snapshot case](../../libs/wbs/adapters/store-sqlite/src/connected-plan-capture.db.test.ts) · [Mounted replay](../../apps/wbs/be-01/src/controller/cross-project-dependency-history.controller.db.test.ts)

```bash
bun test --timeout 60000 \
  libs/wbs/application/core/src/service/{connected-dependency-graph,connected-endpoints,connected-readiness}.test.ts \
  libs/wbs/domain/domain/src/execution-eligibility.test.ts \
  apps/wbs/be-01/src/controller/{cross-project-dependency-command-access,cross-project-dependency-commands,cross-project-dependency-history,cross-project-incident-replay,cross-project-dependency-lifecycle,cross-project-startable,cross-project-execution-observations,connected-calendar}.controller.db.test.ts \
  libs/wbs/adapters/store-sqlite/src/{cross-project-dependency-activation,cross-project-dependency-main-upgrade,connected-plan-capture}.db.test.ts \
  tools/tool-deploy/src/k8s/{dependency-evidence,storage-fence,storage-ownership,controller-lease}.test.ts \
  tools/tool-remote-scripts/src/lib/{dependency-activation-records,dependency-capability,dependency-preflight,dependency-owner-custody-routing}.test.ts
```

An earlier overlapping 23-file run reported 557 passing, 7 failing and 1 unhandled error. Its failures and exclusions limit the evidence available here.

- The emitted-command tests `coordinator generated command admits only dormant authority` and `exact emitted scanner preserves migrated source bytes including WAL and SHM` failed with `EPERM: operation not permitted, write`. Repeating the first one with Bun 1.4.4 first in the child PATH reproduced the refusal.
- `verified registry config identity accepts bare status with pinned imageID`, `verified registry config identity refuses foreign status with pinned imageID` and `missing verified registry config refuses before any kubectl call` each failed when the fake registry tried to listen on loopback. No live registry or cluster was used.
- The source frontend profile suite failed in its unnamed setup with `frontend fixture inputs unsupported` while validating this checkout against historical input pins. Passing the browser-facing component tests exercises a different owner.
- Direct ordinary discovery of `initial-handoff-graph.test.ts` produced the unhandled `Unsupported graph test admission`. Its launcher requires explicit partition admission and checks the full declaration census. The dedicated graph/native sets, real host handoff, browser end-to-end suite, full repository CI and deployment remain unverified here. [Graph runner](../../tools/tool-remote-scripts/test/run-tests.ts) · [Frontend input fixture](../../tools/tool-remote-scripts/src/fixtures/source-frontend-profile.ts)
