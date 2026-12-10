# verify — add-spaces

## Slice 0 — spec

Written on `batch-9/010-4-15-spaces-spec` from main `802432df`; amended after the Fable review
(I1, I2, M4, M8). The change name follows the lane brief (`add-spaces`); the design memo
called it `project-spaces`. Slice 1 then took review fixes M5–M7 and M9: field-wise save
comparison, named restore refusals, the CLI renamed `space-rollback-cli.ts` and the
redundant foreign-key pragma dropped from its tests.

## Slice 1 — storage

Red before implementation: `space.db.test.ts` failed to load (`Cannot find module './space'`,
0 pass, 1 fail, 1 error); `space-rollback.db.test.ts` likewise (0 pass, 1 fail, 1 error).
Green after: `space.db.test.ts` 17 pass (8 of them the shared `spaceStoreConformance`),
`space-rollback.db.test.ts` 4 pass, `space-fixture.test.ts` (memory) 8 pass, the spaces CLI
case in be-01's `migration-cli.db.test.ts` passes with the other 6.

Adding the migration moved 20 store-sqlite test files whose rollback lists pin every newer
migration, three table lists, and one "newest applied" assertion; each gained the new name
and nothing else. `audit.test.ts` excuses `space-rollback.ts` inserts as a verbatim restore,
as it does `typed-dependency-rollback.ts`. The namespacing inventory pins the two new blobs;
the store-memory module index lists the fixture and its test.

**Merging with the statuses stack.** `20260928200000_add_work_item_status_facts` edits the same
pinned lists; whichever lands second adds the other's name beside its own.

## Commands

| Slice | Command                                                                          | Result                                                                                                                                                                                                                                                              |
| ----- | -------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 0     | `bunx @fission-ai/openspec@1.12.0 validate --all --json`                         | exit 0; 141 passed, 0 failed; `add-spaces` valid, no issues                                                                                                                                                                                                         |
| 1     | `bun test` in `libs/wbs/adapters/store-sqlite`, `CLAUDECODE` unset               | 1157 pass, 6 fail before the last pin fixes; the five migration failures fixed and rerun 85 pass, 0 fail                                                                                                                                                            |
| 1     | the one other failure, `saved-plan-busy.db.test.ts`, rerun alone                 | pass (5.3 s wall-clock window under the parallel suite)                                                                                                                                                                                                             |
| 1     | `bunx nx run-many -t typecheck lint:fast` over the five touched projects         | `Successfully ran targets typecheck, lint:fast for 5 projects`                                                                                                                                                                                                      |
| 1     | `bun test tools/tool-devsync/src/repo-namespacing-handoff.test.ts`               | 15 pass, 0 fail after indexing the fixture                                                                                                                                                                                                                          |
| 1     | `bunx nx affected -t typecheck test lint --base=origin/main`, `CLAUDECODE` unset | first run exit 1: `tool-devsync:test` (unindexed fixture, since fixed) and `wbs-store-sqlite:test` (`keeps cached medians within ten percent`, wall-clock, 132 s under load); rerun at `78ae8dd3`: `Successfully ran targets typecheck, test, lint for 19 projects` |

## Failure proofs

Each fault was injected into the production file, the named test run, and the file restored.

[Recorded fault injections (12)](https://github.com/Prosperous-Unification/puni-00/blob/646f8bdd175eeb6d70ae7931bf122c8c55404ec1/openspec/changes/add-spaces/verify.md?plain=1#L43-L56)

## Slice 2 — routes and the leak rule

Written on `batch-9/010-4-15-spaces-routes`, stacked on the storage branch. Eight endpoint shapes
(`space-shapes.ts`), `SpaceResource`, `spaceRoutes`, `SpaceStore.legacyOrganizationId`, boot and
harness wiring, and four new refusal words (`organization_required`, `name_taken`,
`already_in_space`, `virtual_space`). Every app composition outside the harness takes the inert
`refusingSpaces`; the production-route reachability test takes an empty memory store.

`space.resource.test.ts` 8 pass; `space-organization.controller.db.test.ts` 8 pass;
`app.routes.test.ts` 6 pass; mcp-01 `generated-document.test.ts` 6 pass with 62 pinned tools.

`bunx nx affected -t typecheck test lint --base=origin/main` (CLAUDECODE unset): the first run
failed `tool-devsync:test` (the new file in `service/` was unclassified; renamed
`space.resource.ts`, whose suffix declares its kind) and `wbs-be-01:test` (`ENOSPC` in `/tmp`
while the host disk was full; the suite passes alone, 32 of 32). The rerun at `12d6c682`:
`Successfully ran targets typecheck, test, lint for 19 projects`.

[Recorded fault injections (9)](https://github.com/Prosperous-Unification/puni-00/blob/646f8bdd175eeb6d70ae7931bf122c8c55404ec1/openspec/changes/add-spaces/verify.md?plain=1#L75-L85)

## Slice 3 — roll-ups

Written on `batch-9/010-4-15-spaces-roll-ups`, stacked on the routes branch after main
`4bb71e5f` (statuses) was merged through storage. `project-roll-up.test.ts` 5 pass;
`space.resource.test.ts` 18 pass; `space-organization.controller.db.test.ts` 11 pass (the
after-activation block now opens the composed harness, whose real units of work the command
case needs; the viewer, foreign-space and limit negatives were re-observed there).

**Budget** (`space-roll-up-performance.db.test.ts`, 30 imported projects of 300 rows): the space
read (3–4 ms) is asserted under 120 ms and the warm chunk of 20 (11–15 ms) under 400 ms. The cold
chunk first measured 4,961 ms; Fable's profile put 4,607 ms of it in `findCrossReferences`
scanning `work_item` and `dependency`, fixed in #235 and merged here, after which it measures
444–484 ms. Per Fable's review it is not bounded by wall clock, since CI runs be-01 under
coverage beside another task on four vCPUs and no calibrated factor exists. The test asserts
the cold path's work instead: 20 tree reads cold, none warm (cache hits ignored → 20 warm
reads), and no gate table scan (`#235`'s parent arm restored → `SCAN w`, 4,115 ms). The time is
printed.

[Recorded fault injections (6)](https://github.com/Prosperous-Unification/puni-00/blob/646f8bdd175eeb6d70ae7931bf122c8c55404ec1/openspec/changes/add-spaces/verify.md?plain=1#L105-L112)

## Slice 4 — in progress now

Written on `batch-9/010-4-15-spaces-in-progress`, stacked on the roll-ups branch.
`in-progress-now.test.ts` 3 pass; `space.resource.test.ts` 21 pass;
`space-organization.controller.db.test.ts` 12 pass; `app.routes.test.ts` 6 pass.

[Recorded fault injections (6)](https://github.com/Prosperous-Unification/puni-00/blob/646f8bdd175eeb6d70ae7931bf122c8c55404ec1/openspec/changes/add-spaces/verify.md?plain=1#L120-L127)

## Slice 5 — fe rows

Written on `batch-9/010-4-15-spaces-fe-rows`, stacked on the in-progress branch. Vitest:
`space-page.test.tsx` 6 pass, `spaces-page.test.tsx` 4 pass (three runs each clean),
`project-page.test.tsx` 78 pass (one run failed `refreshes the picker catalogue and keeps one
success toast across the table remount` at 5.4 s and passed alone and on a full rerun),
`app-router.test.tsx`, `app.test.tsx` and `delivery-boundaries.test.ts` 31 pass. be-01
`space-organization.controller.db.test.ts` 12 pass with `writable`.

After the second review: `space-page.test.tsx` 9 pass and `single-flight.test.ts` 3 pass (node
config); the mount, the polls and each write's re-read share one read through `singleFlight`.

[Recorded fault injections (9)](https://github.com/Prosperous-Unification/puni-00/blob/646f8bdd175eeb6d70ae7931bf122c8c55404ec1/openspec/changes/add-spaces/verify.md?plain=1#L141-L151)

## Slice 6 — fe in progress now and Gantt

Written on `batch-9/010-4-15-spaces-fe-gantt`, stacked on the fe-rows branch. After the second
review the page reads "In progress now" in its own `refresh`, beside the roll-ups, so a poll, a
focus and every write refresh both through one `singleFlight` read; the list only draws. A lane
without a bar says why: no dates, loading, schedule unavailable, or figures that could not be
loaded. Vitest, one file at a time: `space-gantt.test.ts` 3 pass (node config),
`in-progress-list.test.tsx` 3 pass, `space-page.test.tsx` 10 pass (timeline: one bar for the dated
row, the blank `p2: schedule unavailable` for the unavailable one).

[Recorded fault injections (3)](https://github.com/Prosperous-Unification/puni-00/blob/646f8bdd175eeb6d70ae7931bf122c8c55404ec1/openspec/changes/add-spaces/verify.md?plain=1#L163-L167)

## Delivery preparation — 2026-10-10

The frontend Gantt candidate `875751175` was merged with `origin/main`
`a3b1526bde441381b79c997732c44b0373fadbc8` in the isolated
`agent/sol-spaces-gantt` worktree. The sole conflict was the node-suite inventory;
both the existing Board suite and the new Spaces Gantt suite remain registered.

Fresh local checks on the merged tree (pop-os, Bun 1.4.2):

| Command                                                                                                                                                  | Observed                                                                                                        |
| -------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------- |
| `BUN_TMPDIR=/tmp bun install --frozen-lockfile`                                                                                                          | Exit 0; 79 packages installed. The initial install without the temp override failed with EROFS.                 |
| `bunx vitest run --config vitest.node.config.ts src/components/spaces/space-gantt.test.ts` (fe-01)                                                       | 1 file, 3 tests passed.                                                                                         |
| `bunx vitest run src/components/spaces/in-progress-list.test.tsx src/components/spaces/space-page.test.tsx --no-file-parallelism --maxWorkers=1` (fe-01) | 2 files, 13 tests passed.                                                                                       |
| `NX_DAEMON=false bunx nx run wbs-fe-01:lint`                                                                                                             | Exit 0; uncached full frontend lint, 67 seconds. Nx used its main-process fallback after sandbox socket denial. |
| `NX_DAEMON=false NX_ISOLATE_PLUGINS=false bunx nx run wbs-fe-01:typecheck`                                                                               | Exit 0; module and full frontend typechecks, 22 seconds.                                                        |
| `bunx prettier --check` over the ten feature files                                                                                                       | Exit 0; all matched files use Prettier style.                                                                   |
| `BUN_TMPDIR=/tmp BUN_INSTALL=/tmp/spaces-bun bunx @fission-ai/openspec@1.12.0 validate --all --json`                                                     | Exit 0; all changes/specs valid.                                                                                |

The existing slice 6 injected-fault evidence above was preserved. The layout regression below adds fresh production fault evidence. The h2puni gate, browser suite,
CI secrets scan and migration lint have not yet been run for this merged candidate;
the delivery coordinator will run the pinned host gate before reporting completion.

### Restored Timeline layout regression

The historical candidate lacked the approved October 9 layout fix (commit
`14706dff`, unavailable in this clone). Recreated normal-flow blank labels,
`min-h-4 min-w-0` tracks and `break-words`; no source-only HTML fixture was present.
`spaces-timeline.spec.ts` uses the standard Playwright `chromium` project, which
builds and previews the application. It first signs in as the real local development
identity, then opens `/spaces/s` with deterministic space/roll-up route replies.
The 320 px regression measures text bounds, track bounds, lane separation and
text overflow, including an 80-character unbroken name.

Command: `BUN_TMPDIR=/tmp E2E_PORT_SHIFT=3900 CI=1 bunx playwright test --config
apps/wbs/fe-01/playwright.config.ts apps/wbs/fe-01/e2e/spaces-timeline.spec.ts
--project=chromium --workers=1`. Original layout failed (scroll width 69 > 49);
fixed layout passed 1/1. Each following fault was separately injected in the
production component, observed, and restored:

[Recorded fault injections (3)](https://github.com/Prosperous-Unification/puni-00/blob/646f8bdd175eeb6d70ae7931bf122c8c55404ec1/openspec/changes/add-spaces/verify.md?plain=1#L209-L213)

The first merge commit attempt ran all mandatory hooks; lint over 972 main-forward
files exhausted Node's default 4 GB heap. The retry raises only that process's
heap to 8 GB; hooks remain enabled.

Final restoration run: browser regression passed 1/1 in 7.8 seconds. The added
browser file's initial scoped lint flagged two redundant undefined checks after
the asserted two-lane fixture; those checks were removed.

## Scoped local acceptance — 2026-11-21

The original nine parent files match the merge of [public PR #287][spaces-pr-287],
`e3d69ba476ed12fbbd45eb96eb0a33dcab9f3fea`. Its 14 successful checks and the separate
trusted-wiki activation setup failure are historical results. The original review, fault
and restoration records above remain attributable to their own candidates.

The following local evidence is from product commit
`4f1ed8dd897f23e84a32b6a498269ae36a96f490`, tree `828774cf20532ecc6f648692d81b116f09f446a2`.
The acceptance runs used private state. The documentation transfer does not alter any
tested product source, test, migration, provider binding or command.

| Local stage                                              | Result                                                                               |
| -------------------------------------------------------- | ------------------------------------------------------------------------------------ |
| Domain, application and stores                           | 68 passes, including the two independent ten-case adapter runs.                      |
| Mounted organization API, rollback CLI and generated MCP | 16 passes, including the two cases against the freshly emitted default MCP document. |
| FE Node and View                                         | 31 native passes, including the selected unknown-link jsdom case.                    |
| Original Chromium timeline at 320 × 900                  | One pass, zero selected failures or skips.                                           |

Session 36515 supplies the native reports for the first 115 passes. A and B qualified
normally. C's original observer exited 1 and recorded qualification false when the inherited
TMP classifier refused three Vitest residue directories. The separate read-only closure
returned 0, classified all 524 leaves and preserved the original qualification. The initial
preparation and reader defects and their repaired control receipts were retained independently
from native results.

The earlier local performance trial 90634 measured rows at 6.799799 ms, cold 20 at
584.546229 ms, warm 20 at 16.317817 ms and warm progress for all 30 at 19.636215 ms on the
dense 30 × 300 fixture. All four beat their original budgets. Its original observer exited
1 with qualification false because it passed the wrong directory to the cache classifier.
The separate read-only supplement returned 0 and classified 613 Bun cache leaves. The
native timing case and supplemental closure keep their separate statuses.

The first browser attempt, 29686, ran zero cases. Its configured results directory was
read-only and its HTML path could not be created. With those paths corrected, session 8750
recorded a setup error opening the Chromium page before any geometry assertions. Native and
observer exits were 1. The 128-task group peaked at its ceiling and recorded three task-limit
events. Listener sampling also encountered EAGAIN. These observations establish task pressure
and preserve the case failure without attributing the browser crash to a specific task.
Session 21285 refused disk admission before creating a service or running a case.

Session 50527 ran the original authenticated browser setup with a real Vite build and three
private listeners. The original narrow-viewport case passed in JUnit and Chromium HTML.
Native, observer and outer entry exited 0. The actual cgroup allowed 256 tasks, peaked at
151, and recorded zero task-limit or OOM events. The 6 GiB, zero-swap, two-CPU service
disappeared, and source and cache checks passed. Earlier comparison to the successful Gantt
venue used an incorrect 128-task assumption. That venue had a 37,772-task ceiling and a
173-task observed peak.

The local receipt SHA-256 values identify the distinct observations and supplements:

- 90634 timing ledger `6774332050e39ad376dfdbd4650dc91a96b086090f462c5a62dca1fc12a27177`.
- Timing cache closure `8c33c07f7e81796b31d5afe850622b06d951913732ee96f08a2a67262e129efc`.
- 36515 stage ledger `8c4333d4befe898cbf8513fa14d811eb85215a0b1866318681c4f4108545adf2`.
- C cache closure `c7d831c7a93527a09e6335668679da731ef9562bf59a41a292588fce657a2b4a`.
- 29686 browser ledger `0d79586833fb0fa1a10ea0ce07502549099fb1980bc912313455d4d0476a1770`.
- 8750 browser ledger `330c956cdbd2b84d3a0e312d15ac180c61ed623ec02d098ccf08fe7dbdb594de`.
- 21285 admission refusal `f636cfdf38b5ea9663ad16ed815b30b0277d26d6f024fff09810cff872995498`.
- 50527 browser ledger `d48a048f8a4bce6ccecb5a3b5b1e74a90dde3193deb264d6502e52b4334d5738`.
- 50527 JUnit `4f070cd2798ec30a7fdbf2a693277c11e5c8b009fff5b4c688b977bcaf120266`.
- 50527 HTML `df5b29b9ffd31fd816e46b6fda2f85fc2d8dc157b3afbf81b690a63ef5248c60`.

The selected 116 cases and the separate timing trial support local acceptance for this parent.
Hosted CI, a new deployment gate, live Permissions activation, and complete WBS verification
remain outside this evidence. The active Permissions work and its task states are separate.

[spaces-pr-287]: https://github.com/Prosperous-Unification/puni-00/pull/287
