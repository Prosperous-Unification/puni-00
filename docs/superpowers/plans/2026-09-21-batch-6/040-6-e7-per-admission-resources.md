# 040.6 E7 — The six per-admission resource modules, installed per supplied scope

| Field      | Value                                                                                                                                                                                                                         |
| ---------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Work item  | WBS 040.6, "Split the backend core's services into modules; each a sealed DI Bag module" — twelfth packet                                                                                                                     |
| Size class | M, in four slices                                                                                                                                                                                                             |
| Slices     | 1 seals Calendar marker and Capacity and installs them in `servicesOver`, 2 does the same for Priority band and Step, 3 for Project and Directory, 4 registers the six in the wiki content-review pilot and records the tasks |
| Implements | `openspec/changes/adopt-di-composition/tasks.md` task 5.1 for six of its seven resources (left unticked with a dated note; packet E8 seals Work item and ticks it), and task 7.5 for the six new module directories           |
| Planned on | 2026-09-24; every slice rehearsed end to end and committed on a throwaway branch cut from `c17702371858fd0858a23c858111e848ef2ae10e`                                                                                          |

**Dates.** Every `Proof:` comment and task note below carries the planner's rehearsal date,
2026-09-24. Write the date you actually observe (`date -u +%F`) when you add them; if it differs,
change only the date inside the lines you insert.

**You execute one slice and stop.** The end of your instructions names which. Each slice in section
7 opens with its own step 0: the preconditions that must hold **before** it edits anything, and the
baselines it compares against. Section 8 names the planner's checks.

**Dispatch.** The checkout the launcher clones from must contain this packet file
(`git ls-tree <checkout> -- docs/superpowers/plans/2026-09-21-batch-6/040-6-e7-per-admission-resources.md`
must print an entry) and must descend from `cf4028dfe491081d343346461e81305e5d0f4ebc`, packet E6's
slice-3 commit. Every count below was measured on `c1770237`, which is the batch-6 planning branch
(`1698ed98`) merged with that E6 commit: the Plan document and Solver launcher modules, their
`kinds.json` rows, the Solver launcher's wiki row, `check.be-01.test` and the legacy re-pin (51,
269, `113681cd…`) are all already in the tree this packet starts from. This packet does not edit
any of E6's files or rows; it adds one sideways row after E6's and one legacy Proof after E6's.
Slice 1:

```sh
/home/df/wd/puni/puni-plan/exec/run-executor.sh 040-6-e7-per-admission-resources 1 <packet-containing commit sha> --batch batch-6 --require-ancestor cf4028dfe491081d343346461e81305e5d0f4ebc --slice-note 'reviewed base <sha>' --preserve evidence
```

Slices 2 to 4 resume the clone the previous slice built:

```sh
/home/df/wd/puni/puni-plan/exec/run-executor.sh 040-6-e7-per-admission-resources 2 <the same sha> --batch batch-6 --resume --require-ancestor <slice 1 planner commit> --slice-note 'reviewed base <sha>' --preserve evidence
/home/df/wd/puni/puni-plan/exec/run-executor.sh 040-6-e7-per-admission-resources 3 <the same sha> --batch batch-6 --resume --require-ancestor <slice 2 planner commit> --slice-note 'reviewed base <sha>' --preserve evidence
/home/df/wd/puni/puni-plan/exec/run-executor.sh 040-6-e7-per-admission-resources 4 <the same sha> --batch batch-6 --resume --require-ancestor <slice 3 planner commit> --slice-note 'reviewed base <sha>' --preserve evidence
```

The executor never runs `apps/wbs/be-01/src/app.routes.test.ts`: its `refuses framed GET and HEAD
bodies on the production health route` test binds a port through `Bun.serve`, which a sandbox
refuses with `EPERM: operation not permitted, listen` while the network is off. The be-01 unit
command below excludes that file and the planner runs it (section 8). Nothing else binds a port or
needs the network (`bun build` and the pilot suite's local `git clone` run offline), so **no slice
needs `--network`**. No slice reads an earlier attempt's evidence, only the committed tree, so **no
slice needs `--seed`**.

## 1. Goal and non-goals

**Goal.** Make `servicesOver(stores, shared)` — the function `composeServices` calls once for the
public graph and once per admitted batch or import — install each per-admission resource through a
sealed DI Bag module's installer, over the stores it is handed, on every call. Six of the map's
seven resource rows become modules with the Saved plans and Plan document pattern (a README, a
contract, a labelled `module.ts`, a composition `check.ts`, a moved `<name>.resource.ts`):

| Module directory under `libs/wbs/application/core/src/module/` | Moved from `service/`        | Export            | Label                         |
| -------------------------------------------------------------- | ---------------------------- | ----------------- | ----------------------------- |
| `calendar-marker/` (slice 1)                                   | `calendar-marker.service.ts` | `calendarMarkers` | `application.calendar-marker` |
| `capacity/` (slice 1)                                          | `capacity.service.ts`        | `capacity`        | `application.capacity`        |
| `priority-band/` (slice 2)                                     | `priority-band.service.ts`   | `priorityBands`   | `application.priority-band`   |
| `step/` (slice 2)                                              | `step.service.ts`            | `steps`           | `application.step`            |
| `project/` (slice 3)                                           | `project.service.ts`         | `projects`        | `application.project`         |
| `directory/` (slice 3)                                         | `directory.service.ts`       | `directory`       | `application.directory`       |

Task 5.1's own negative — two admitted batches must not share staged stores — becomes one
`compose.test.ts` case per resource: two `servicesOver` calls over two distinct memory sources, a
write through the first, and a read through the second that must not see it. Each case is proved by
memoizing that one resource's installation across calls and watching exactly that case fail. Slice
4 registers all six in the wiki content-review pilot through their frozen-revision predecessors.

**Non-goals.**

- **No Work item** (section 4 is the measurement and packet E8's scope). `servicesOver` keeps its
  `new WorkItemService({...})` line, so task 5.1 stays unticked with a dated note.
- No change to what any moved service does. Each moved body differs from its source only in import
  depth (sections 10.3, 10.14 and 10.23 are the exact diffs); `servicesOver`'s argument values and
  `WritingServices`' shape are unchanged (the installers return the same classes).
- No move of delivery's direct resource dependencies (K2): the routes keep their parameters and
  keep importing the old paths, now compatibility shims. Recorded per module in `contract.ts` and
  tracked under task 7.4.
- No domain moves (task 6.1): Step and Directory keep importing `service/assumed-assignee.ts`,
  `service/clean-name.ts` and `service/directory-usage.ts` through deeper relative paths.
- No change to be-01's deep-import shims (`apps/wbs/be-01/src/service/<name>.service.ts`, each
  `export * from '@wbs/core/service/<name>.service'`), which keep working through the core shims.
- No library version bump (`di-bag` stays 0.4.0). No frontend, gateway or MCP change. No change to
  the eight earlier modules. No new checker: the one new sideways row uses the existing
  identity-based mechanism, and the be-01 clock scan is extended in place.

## 2. Read first

| File                                                                                                                                                                                          | Why                                                                                                                 |
| --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------- |
| `AGENTS.md`, `LLM_README.md`                                                                                                                                                                  | Rules R1 to R5.                                                                                                     |
| `docs/superpowers/plans/2026-09-21-batch-4/040-6-backend-module-map.md` (the seven resource rows; "Delivery and composition hazards", the `servicesOver` bullet; the ledger's resource files) | What each module exports and requires; why a singleton installation inside `servicesOver` would leak staged stores. |
| `docs/superpowers/plans/2026-09-21-batch-6/040-6-e6-resource-modules.md`                                                                                                                      | The precedent this packet mirrors section by section.                                                               |
| `libs/wbs/application/core/src/module/plan-document/`                                                                                                                                         | The resource module whose `contract.ts`, `module.ts`, `check.ts` and `module.test.ts` each new module mirrors.      |
| `libs/wbs/application/core/src/compose.ts` (`servicesOver`, lines 75-130 at `c1770237`)                                                                                                       | The one installation site.                                                                                          |
| `openspec/changes/adopt-di-composition/specs/di-composition/spec.md` ("Writing modules are installed per admitted scope"); `design.md` ("Two lifetimes")                                      | The requirement task 5.1 implements.                                                                                |
| `docs/superpowers/plans/2026-09-19-batch-1/README.md`, "Standard blocks every packet uses" — "OpenSpec validation"                                                                            | The exact `jq -s -e` contract slice 4 uses.                                                                         |

## 3. Verified facts

Every line was read, or the command run, in a private worktree of `c1770237` on 2026-09-24.

| Fact                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                              | Evidence                                |
| ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------- |
| `compose.ts:76` `servicesOver(stores: PlanTransactionalStores, shared: ServicesOverOptions)` builds seven resources with `new` on every call; `composeServices` calls it for the public graph (`:206`) and inside `batch` for every admitted scope (`:211-216`); `WritingServices = ReturnType<typeof servicesOver>` (`:130`). No other production file constructs any of the six (`git grep -l "new <Class>(" -- '*.ts' ':!*.test.ts'` names only `compose.ts` and `libs/wbs/adapters/store-memory/src/testing/service-fixtures.ts`, a test fixture that reaches them through `@wbs/core`).                                                                                                                                                      | Read; `git grep`.                       |
| Sizes: `calendar-marker.service.ts` 193 lines, `capacity.service.ts` 96, `directory.service.ts` 743, `priority-band.service.ts` 82, `project.service.ts` 310, `step.service.ts` 244, `work-item.service.ts` 4598. Only Calendar marker and Work item have a core unit test beside them (`calendar-marker.service.test.ts`, 164 lines, whose run reports 17 tests; `work-item.service.test.ts`, 2321 lines).                                                                                                                                                                                                                                                                                                                                       | `wc -l`; `ls service/*.test.ts`.        |
| **Edges.** None of the seven imports another resource: each imports `@wbs/domain` (Project also `@wbs/validation`) and `ports/*` only, except Step (`./assumed-assignee`, `./clean-name`) and Directory (`./clean-name`, `./directory-usage`), the support files task 6.1 moves to the domain library, and Work item (five such support files). K4 and K6 therefore hold by reading; the support imports are disclosed per module.                                                                                                                                                                                                                                                                                                                | `grep -n "from '"` over each file.      |
| **Host-key collisions.** Four resources are exported under the same name as one of their own requirements in `servicesOver` (`projects`, `capacity`, `steps`, `directory` are both a `PlanTransactionalStores` store and a `WritingServices` export). Every module therefore takes its stores under a `<name>Store` host key (`projectStore`, `capacityStore`, …) while its installer keeps accepting the unchanged `<Name>ServiceOptions`.                                                                                                                                                                                                                                                                                                       | `ports/stores.ts`; `compose.ts:78-127`. |
| Two options are optional: `CalendarMarkerServiceOptions.broadcast?` and `ProjectServiceOptions.optimizerAvailable?`. Each is registered even when absent, as `undefined`, the Saved plans quota precedent; `tsconfig.base.json` sets no `exactOptionalPropertyTypes`, so passing `undefined` is what an absent key already meant.                                                                                                                                                                                                                                                                                                                                                                                                                 | Read.                                   |
| Importers of the old core paths, all kept working by the shims: delivery (`http/calendar-marker.routes.ts`, `project.routes.ts`, `directory.routes.ts`, `step.routes.ts`, `saved-plan.routes.ts`, `solution.routes.ts`), `service/plan-commands.ts`, `module/plan-import/plan-import.feature.ts`, `module/saved-plans/save-plan.ts`, `testing/writes-fixture.ts`, core tests, `index.ts`, and be-01's six deep-import shims (each `export * from '@wbs/core/service/<name>.service'`), which 20 other be-01 files import (`git grep -l` over `apps/wbs/be-01`).                                                                                                                                                                                   | `git grep -n "service/<name>.service"`. |
| **The move breaks one check silently and one loudly.** (a) `ports/sideways-type-boundaries.test.ts`'s fifth and eighteenth rows forbid Plan document from reaching `service/calendar-marker.service.ts`. After the move, a `CalendarMarkerService` named through the `@wbs/core` barrel resolves to `module/calendar-marker/calendar-marker.resource.ts` without passing the shim, and the suite stays green (section 6 rows 21-23). (b) `apps/wbs/be-01/src/service/clock.test.ts` scans `FOLDERS` (the two `service/` directories) and asserts `libs/wbs/application/core/src/service/capacity.service.ts` contains `export class CapacityService`; the shim does not (row 4). Every moved stamper would also fall out of its two shape checks. | Rehearsed.                              |
| `service/service-boundaries.test.ts` lints the listed `service/*.ts` paths, which after the move are shims; the moved bodies are linted by `wbs-core:lint`, whose command covers `libs/wbs/application/core/src`. Its list decides when a shim may go (task 7.1), so it is left alone, as E4 and E5 left it.                                                                                                                                                                                                                                                                                                                                                                                                                                      | Read.                                   |
| **Frozen-revision predecessors exist for all six** (and for Work item): `git ls-tree 7851161bf96312750d07b933ca5d42b75ce575c7 -- libs/core/src/service/<name>.service.ts` prints `1e36dc086592483df3c5facd52dc756c00a46b08` (calendar-marker), `ae86655ecd969b4016c1b9b96fb5eb60dec35a96` (capacity), `8deae4ad476af259c2ecc4b90345557dca80eab3` (directory), `b9c1342e6c7f0e112a0538c19eb4ad47359386cc` (priority-band), `1b40cb91901c693b8a9e9970b938e7327954988b` (project), `1e53de89b1d4f1b1ebf901696bdf36dbfc6d1944` (step), `29ab341f9befec90944900d13f9c9c823d06de95` (work-item), each mode `100644`.                                                                                                                                    | `git ls-tree`.                          |
| `kinds.json` has `K=93` entries. This packet rewrites six rows in place (`resource` → `support` shim rows: `calendar-marker.service.ts` line 248, `capacity.service.ts` 254, `directory.service.ts` 296, `priority-band.service.ts` 356, `project.service.ts` 362, `step.service.ts` 439); the count stays 93. Each `<name>.resource.ts` declares its kind by suffix (`KIND_SUFFIXES`, `tools/tool-devsync/src/service-kinds.ts:24`).                                                                                                                                                                                                                                                                                                             | `python3` count; `grep -n`.             |
| The wiki pilot holds `M=12` modules and `B=12` boundaries; the six new `module.application.*` ids sort between `module.application.bounded-replay-sweep` and `module.application.use-cases`. The pilot suite is `21` tests, `0` failures, `299` `expect()` calls (343 s); the legacy pin is `51`/`269`/`113681cd…`. `check.core.test` already exists, so no relationship fact is added, and the prose-refusal pin (first refused index in path order, a be-01 README) does not move.                                                                                                                                                                                                                                                              | `python3`; rehearsed.                   |
| Baselines at `c1770237`: core `bun test src` `577` over 60 files; be-01 unit set (without `*.db.test.ts` and `app.routes.test.ts`) `520` over 49; `compose.test.ts` `9` tests; whole `wbs-be-01:test` `1097 pass`, `1 skip` over 92; `tool-devsync:test` `366` over 25; OpenSpec `114` passed.                                                                                                                                                                                                                                                                                                                                                                                                                                                    | Rehearsed.                              |

## 4. Why six, and what packet E8 carries

The measure is what one slice asks of one executor attempt. E6's two module slices changed 14 and
13 paths and its executor returned in 8.5 and 6 minutes; its registration slice took 22 minutes
(`puni-plan/exec/ledger.jsonl`, 2026-09-23). One resource module here is five or six new files, one
shim, one `servicesOver` line, a `compose.test.ts` case and six negatives. Two per slice gives
19-23 changed paths and 12-14 negatives per slice, all of one repeated shape, which fits one
attempt; three per slice would not.

Work item does not fit beside anything else, and not because of its line count (the move is a `cp`
plus one import-depth diff):

- Its options take **fifteen** requirements (`WorkItemServiceOptions`, `work-item.service.ts:788`),
  so its `module.ts`, `check.ts`, host graph and missing-requirement test are three times any other.
- **51** files name its old path (`git grep -l "work-item.service'"` on the rehearsal base), among them
  `module/saved-plans/saved-plan-schedule.ts:14` (a value import of `NO_DEADLINES` and `slicesOf`),
  `testing/available-work-item-service.ts`, `testing/harness.ts` and the be-01 type tests
  `clock-requirements.types.test.ts` and `deadline-plan-read.test.ts`.
- Its 2321-line, 98-test `work-item.service.test.ts` moves with it.
- `apps/wbs/be-01/src/service/clock.test.ts:90,93` pins `coreWorkItems` at
  `libs/wbs/application/core/src/service/work-item.service.ts` and asserts
  `export class WorkItemService` there, exactly as it pinned Capacity.
- `compose.test.ts`'s `runtimeOf` reads `WorkItemService`'s private `clock`, `opts.scheduler` and
  `opts.broadcast` through a cast; the installed service must keep them.

**Packet E8 — Work item, and the tick of 5.1** (two slices): seal
`libs/wbs/application/core/src/module/work-item/` (`work-item.resource.ts`,
`work-item.resource.test.ts` moved with it, `module.ts` over fifteen `<name>Store`-style host keys
plus `broadcast`, `scheduler` and `clock`), install it in `servicesOver`, add a `compose.test.ts`
per-scope case with its own reuse negative, repoint `clock.test.ts`'s `coreWorkItems` at the moved
file (the module scan this packet adds already covers the directory), then register
`module.application.work-item` (predecessor blob `29ab341f9befec90944900d13f9c9c823d06de95`), re-pin
the legacy digest, and tick 5.1.

## 5. File plan

Every path is under `libs/wbs/application/core/src/` unless it starts with `apps/`, `docs/`,
`openspec/` or `tools/`.

| Path                                                                                                                    | Slice      | Action                                                                            |
| ----------------------------------------------------------------------------------------------------------------------- | ---------- | --------------------------------------------------------------------------------- |
| `module/calendar-marker/module.test.ts`, `module/capacity/module.test.ts`                                               | 1          | create **first**, for the reds (10.1, 10.2)                                       |
| `module/calendar-marker/calendar-marker.resource.ts`, `module/capacity/capacity.resource.ts`                            | 1          | `cp` from `service/<name>.service.ts`, then 10.3's import diff                    |
| `module/calendar-marker/calendar-marker.resource.test.ts`                                                               | 1          | **`mv`** from `service/calendar-marker.service.test.ts`, then 10.3's import diff  |
| `service/calendar-marker.service.ts`, `service/capacity.service.ts`                                                     | 1          | content replaced by the shims of 10.4                                             |
| `module/calendar-marker/{contract,module,check}.ts`, `README.md`; the same four under `module/capacity/`                | 1, 4       | create (10.5, 10.6); slice 4 adds the index block and "Wiki registration" by diff |
| `compose.ts`, `index.ts`, `docs/code-organization/kinds.json`                                                           | 1, 2, 3    | 10.7, 10.18, 10.27                                                                |
| `compose.test.ts`                                                                                                       | 1, 2, 3    | the per-scope cases (10.8, 10.19, 10.28), then their Proofs (10.11, 10.20, 10.29) |
| `ports/sideways-type-boundaries.test.ts`                                                                                | 1          | one row and one JSDoc paragraph (10.9), then its Proof (10.11)                    |
| `apps/wbs/be-01/src/service/clock.test.ts`                                                                              | 1          | the module scan and the moved Capacity path (10.10), then two Proofs (10.11)      |
| `module/priority-band/*`, `module/step/*`, `service/priority-band.service.ts`, `service/step.service.ts`                | 2          | as slice 1 (10.12-10.20)                                                          |
| `module/project/*`, `module/directory/*`, `service/project.service.ts`, `service/directory.service.ts`                  | 3          | as slice 1 (10.21-10.26)                                                          |
| `docs/wiki-policy/modules.json`, `policy.json`; `apps/wiki/cli/src/policy/pilot-policy.test.ts`; the six module READMEs | 4          | three diffs per module, in order (10.30)                                          |
| `tools/tool-devsync/src/repo-namespacing-handoff.test.ts`                                                               | 4          | legacy re-pin (10.31)                                                             |
| `openspec/changes/adopt-di-composition/tasks.md`                                                                        | 4          | 5.1's dated note (unticked), 7.5 extended (10.32)                                 |
| `openspec/changes/adopt-di-composition/verify.md`                                                                       | 1, 2, 3, 4 | each slice appends its own observations                                           |

**Directory contents.** `module/calendar-marker/` holds **seven** files: `README.md`,
`calendar-marker.resource.test.ts`, `calendar-marker.resource.ts`, `check.ts`, `contract.ts`,
`module.test.ts`, `module.ts`. Each of the other five holds **six**: `README.md`, `<name>.resource.ts`,
`check.ts`, `contract.ts`, `module.test.ts`, `module.ts`. Slice 4's index block names every file but
the README.

**Neighbours.** Packet E6 owns `module/plan-document/`, `apps/wbs/be-01/src/module/solver-launcher/`,
the eighteenth sideways row, the Solver launcher's wiki rows and the legacy pin's last Proof; this
packet appends after each and edits none. The only E6 file an executor touches is
`module/plan-document/plan-document.resource.ts`, and only as the transient fault of row 21,
restored with `cp` and proved with `cmp`. `tasks.md` has been touched by every 040.6 packet; this
packet's edits are to 5.1 and to 7.5's running note. Section 12's hand-over lists are scoped to each
slice's own `base`, so the planner's own commits cannot break them.

## 6. Rehearsed observations

Every row was produced on the throwaway branch in a private worktree of `c1770237`, against the
exact listings of section 10, and restored with `cp` + `cmp` before the next. Rows marked
**evidence** are the planner's measurements behind a decision; the executor does not repeat them.

**The five sealed-module faults, per module.** Rows 9-18, 32-41 and 51-60 apply one of these to one
module's files. `<export>`, `<Options>` and `<LABEL>` are that module's export key, private
binding and label constant (`calendarMarkers`/`calendarMarkerOptions`/`CALENDAR_MARKER_LABEL`,
`capacity`/`capacityOptions`/`CAPACITY_LABEL`, `priorityBands`/`priorityBandOptions`/`PRIORITY_BAND_LABEL`,
`steps`/`stepOptions`/`STEP_LABEL`, `projects`/`projectOptions`/`PROJECT_LABEL`,
`directory`/`directoryOptions`/`DIRECTORY_LABEL`).

```text
tuple     module.ts: .buildModule(['<export>'], { label: <LABEL> })
          -> .buildModule(['<export>', '<Options>'], { label: <LABEL> })
label     module.ts: .buildModule(['<export>'], { label: <LABEL> })  ->  .buildModule(['<export>'])
bag       check.ts:  return { <export>: bag.resolve('<export>') };
          -> const exposed = { <export>: bag.resolve('<export>'), bag };
             return exposed;
resolver  check.ts:  return { <export>: bag.resolve('<export>') };
          -> return { <export>: Object.assign(bag.resolve('<export>'), { resolve: bag.resolve.bind(bag) }) };
```

**The per-scope fault, per resource** (rows 19, 20, 42, 43, 61, 62). In `compose.ts`, insert one
line and a blank line immediately before `export interface ServicesOverOptions {`, and wrap that
resource's installer call in `servicesOver` in a memo. For Capacity:

```text
let reusedCapacity: ReturnType<typeof installCapacity> | undefined;

    capacity: installCapacity({ ...unchanged fields... }).capacity,
 -> capacity: (reusedCapacity ??= installCapacity({ ...unchanged fields... })).capacity,
```

The others use `reusedCalendarMarker`/`installCalendarMarker`/`calendarMarkers`,
`reusedPriorityBand`/`installPriorityBand`/`priorityBands`, `reusedStep`/`installStep`/`steps`,
`reusedProject`/`installProject`/`projects` and `reusedDirectory`/`installDirectory`/`directory`.
Run only that resource's case with `-t` (the title prefix is in the row): a whole-file run fails
the same case, but on its first assertion, because an earlier test's composition fills the memo.

| #     | Where                                                                                                    | Fault injected                                                                                                                                     | Test that observed it                                                                              | Literal fragment observed                                                                                                                                                                                                                                                                        |
| ----- | -------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| 1     | slice 1 red, unchanged tree                                                                              | none; `check.ts` does not exist                                                                                                                    | `module/calendar-marker/module.test.ts`                                                            | `error: Cannot find module './check'` — `0 pass`, `1 fail`, `1 error`                                                                                                                                                                                                                            |
| 2     | slice 1 red                                                                                              | none                                                                                                                                               | `module/capacity/module.test.ts`                                                                   | the same, `0 pass`, `1 fail`, `1 error`                                                                                                                                                                                                                                                          |
| 3     | slice 1 step 0, unchanged `compose.ts`                                                                   | none                                                                                                                                               | `bun build libs/wbs/application/core/src/compose.ts --target=bun`, then `grep -cF` for each label  | build exit 0; `application.calendar-marker count=0 (grep exit 1)`, `application.capacity count=0 (grep exit 1)`                                                                                                                                                                                  |
| 4     | slice 1, after 10.4's Capacity shim                                                                      | none; the move itself                                                                                                                              | `apps/wbs/be-01/src/service/clock.test.ts`                                                         | `is reading real service sources, not an empty list` fails: `Expected to contain: "export class CapacityService"`, `Received:` the shim's text; `3 pass`, `1 fail`                                                                                                                               |
| 5     | slice 1 green                                                                                            | none                                                                                                                                               | `bun test ./libs/wbs/application/core/src/module/calendar-marker/`                                 | `22 pass`, `0 fail`, `40 expect() calls`, 2 files                                                                                                                                                                                                                                                |
| 6     | slice 1 green                                                                                            | none                                                                                                                                               | `bun test ./libs/wbs/application/core/src/module/capacity/`                                        | `5 pass`, `0 fail`, `7 expect() calls`                                                                                                                                                                                                                                                           |
| 7     | slice 1, after 10.10                                                                                     | none                                                                                                                                               | `clock.test.ts`                                                                                    | `4 pass`, `0 fail`                                                                                                                                                                                                                                                                               |
| 8     | slice 1, after 10.7                                                                                      | `servicesOver` installs both                                                                                                                       | row 3's build and greps                                                                            | `count=1` each                                                                                                                                                                                                                                                                                   |
| 9     | Calendar marker, `module.ts`                                                                             | tuple                                                                                                                                              | the private-binding test and the two label tests                                                   | `Received function did not throw`; `Expected to contain: "application.calendar-marker/calendarMarkerOptions"`; message `Cannot resolve "calendarMarkerOptions"`; `2 pass`, `3 fail`                                                                                                              |
| 10    | Calendar marker, `module.ts`                                                                             | label                                                                                                                                              | `labels its private bindings with the module name`, `names itself when a host omits a requirement` | `3 pass`, `2 fail`; the private-binding test stays green                                                                                                                                                                                                                                         |
| 11    | Calendar marker, `module.ts`, the `calendarMarkerOptions` factory's return                               | the line `        broadcast,` after `        clock,` deleted from the returned object                                                              | `announces a created marker through the broadcaster installCalendarMarker wires`                   | `- [ { "event": { "type": "calendar_markers_changed" }, … } ]`, `+ []`; `4 pass`, `1 fail`                                                                                                                                                                                                       |
| 12    | Calendar marker, `check.ts`                                                                              | bag                                                                                                                                                | `exposes only the contract exports from its installer`, first assertion                            | received keys add `"bag"`; `4 pass`, `1 fail`; `wbs-core:typecheck` exit 0                                                                                                                                                                                                                       |
| 13    | Calendar marker, `check.ts`                                                                              | resolver                                                                                                                                           | the same test, second assertion                                                                    | `Expected: true`, `Received: false`; `4 pass`, `1 fail`; typecheck exit 0                                                                                                                                                                                                                        |
| 14-15 | Capacity, `module.ts`                                                                                    | tuple; label                                                                                                                                       | as rows 9 and 10                                                                                   | `2 pass`, `3 fail`; `3 pass`, `2 fail`                                                                                                                                                                                                                                                           |
| 16    | Capacity, `module.ts`, the `capacityOptions` factory's return                                            | `        broadcast,` → `        broadcast: { ...broadcast, publish: () => Promise.resolve() },`                                                    | `announces a capacity write through the broadcaster installCapacity wires`                         | `+ []`; `4 pass`, `1 fail`                                                                                                                                                                                                                                                                       |
| 17-18 | Capacity, `check.ts`                                                                                     | bag; resolver                                                                                                                                      | as rows 12 and 13                                                                                  | `4 pass`, `1 fail` each; typecheck exit 0 each                                                                                                                                                                                                                                                   |
| 19    | `compose.ts`                                                                                             | the per-scope fault for Calendar marker                                                                                                            | `-t "installs Calendar marker per supplied scope"`                                                 | `-   "value": [],` / `+   "value": [` … `"name": "Launch"` …; `0 pass`, `10 filtered out`, `1 fail`; typecheck exit 0                                                                                                                                                                            |
| 20    | `compose.ts`                                                                                             | the per-scope fault for Capacity                                                                                                                   | `-t "installs Capacity per supplied scope"`                                                        | `- []` / `+ [ { "serviceTeamId": "team-1", "size": 3 } ]`; `0 pass`, `10 filtered out`, `1 fail`; typecheck exit 0                                                                                                                                                                               |
| 21    | `module/plan-document/plan-document.resource.ts` (E6's file; restored)                                   | two lines prepended: `import type { CalendarMarkerService } from '../../index';` and `export type BarrelMarkers = CalendarMarkerService;`          | `ports/sideways-type-boundaries.test.ts`                                                           | exactly `"module/plan-document/plan-document.resource.ts: CalendarMarkerService reaches module/calendar-marker/calendar-marker.resource.ts"`; `Expected - 1`, `Received + 3`; `0 pass`, `1 fail`                                                                                                 |
| 22    | **evidence**: row 21 before 10.9's row existed                                                           | same two lines                                                                                                                                     | same suite                                                                                         | `1 pass`, `0 fail` — the fifth and eighteenth rows no longer see a barrel-named `CalendarMarkerService`                                                                                                                                                                                          |
| 23    | **evidence**: row 21 on the unchanged `c1770237` tree                                                    | same two lines                                                                                                                                     | same suite                                                                                         | `"…: CalendarMarkerService reaches service/calendar-marker.service.ts"`; `0 pass`, `1 fail` — the coverage the move would have lost                                                                                                                                                              |
| 24    | `module/capacity/capacity.resource.ts`, `CapacityServiceOptions`                                         | `  now?: () => number;` inserted after `  clock: Clock;`                                                                                           | `clock.test.ts` › `is the only clock a service that stamps a write reads`                          | `+   "libs/wbs/application/core/src/module/capacity/capacity.resource.ts",`; `3 pass`, `1 fail`                                                                                                                                                                                                  |
| 25    | `clock.test.ts`, `serviceFolders`                                                                        | `  return [...FOLDERS, ...modules];` → `  return [...FOLDERS];`                                                                                    | `is reading real service sources, not an empty list`                                               | `Received: undefined` at the `coreCapacity` assertion; `3 pass`, `1 fail`                                                                                                                                                                                                                        |
| 26-27 | slice 2 reds                                                                                             | none                                                                                                                                               | `module/priority-band/module.test.ts`, `module/step/module.test.ts`                                | `Cannot find module './check'`; `0 pass`, `1 fail`, `1 error` each                                                                                                                                                                                                                               |
| 28    | slice 2 step 0                                                                                           | none                                                                                                                                               | row 3's build; greps for `application.priority-band`, `application.step`                           | `count=0 (grep exit 1)` each                                                                                                                                                                                                                                                                     |
| 29-30 | slice 2 greens                                                                                           | none                                                                                                                                               | `bun test ./…/module/priority-band/`, `./…/module/step/`                                           | `5 pass`, `0 fail`, `7 expect() calls` each                                                                                                                                                                                                                                                      |
| 31    | slice 2, after 10.18                                                                                     | `servicesOver` installs both                                                                                                                       | the same build and greps                                                                           | `count=1` each                                                                                                                                                                                                                                                                                   |
| 32-33 | Priority band, `module.ts`                                                                               | tuple; label                                                                                                                                       | as rows 9 and 10                                                                                   | `2 pass`, `3 fail`; `3 pass`, `2 fail`                                                                                                                                                                                                                                                           |
| 34    | Priority band, the `priorityBandOptions` factory's return                                                | `        broadcast,` → `        broadcast: { ...broadcast, publish: () => Promise.resolve() },`                                                    | `announces a ladder write through the broadcaster installPriorityBand wires`                       | `+ []`; `4 pass`, `1 fail`                                                                                                                                                                                                                                                                       |
| 35-36 | Priority band, `check.ts`                                                                                | bag; resolver                                                                                                                                      | as rows 12 and 13                                                                                  | `4 pass`, `1 fail` each; typecheck exit 0 each                                                                                                                                                                                                                                                   |
| 37-38 | Step, `module.ts`                                                                                        | tuple; label                                                                                                                                       | as rows 9 and 10                                                                                   | `2 pass`, `3 fail`; `3 pass`, `2 fail`                                                                                                                                                                                                                                                           |
| 39    | Step, the `stepOptions` factory's return                                                                 | `        broadcast,` → `        broadcast: { ...broadcast, publish: () => Promise.resolve() },`                                                    | `announces an added step through the broadcaster installStep wires`                                | `+ []`; `4 pass`, `1 fail`                                                                                                                                                                                                                                                                       |
| 40-41 | Step, `check.ts`                                                                                         | bag; resolver                                                                                                                                      | as rows 12 and 13                                                                                  | `4 pass`, `1 fail` each; typecheck exit 0 each                                                                                                                                                                                                                                                   |
| 42    | `compose.ts`                                                                                             | the per-scope fault for Priority band                                                                                                              | `-t "installs Priority band per supplied scope"`                                                   | `-     "label": "Critical",` / `+     "label": "Critical now",` (five rungs); `0 pass`, `12 filtered out`, `1 fail`                                                                                                                                                                              |
| 43    | `compose.ts`                                                                                             | the per-scope fault for Step                                                                                                                       | `-t "installs Step per supplied scope"`                                                            | `-   "ok": false,` `-   "reason": "not_found",` / `+   "ok": true,` `+   "value": { … "name": "Renamed" … }`; `0 pass`, `12 filtered out`, `1 fail`                                                                                                                                              |
| 44    | **evidence**: a first draft of 10.12 and 10.19 that wrote `{ startsAt: 1, label: 'Now' }`                | none                                                                                                                                               | `wbs-core:typecheck`                                                                               | `TS2741: Property 'defaultValue' is missing in type '{ startsAt: number; label: string; }'` — why both listings carry `defaultValue`                                                                                                                                                             |
| 45-46 | slice 3 reds                                                                                             | none                                                                                                                                               | `module/project/module.test.ts`, `module/directory/module.test.ts`                                 | `Cannot find module './check'`; `0 pass`, `1 fail`, `1 error` each                                                                                                                                                                                                                               |
| 47    | slice 3 step 0                                                                                           | none                                                                                                                                               | row 3's build; greps for `application.project`, `application.directory`                            | `count=0 (grep exit 1)` each                                                                                                                                                                                                                                                                     |
| 48-49 | slice 3 greens                                                                                           | none                                                                                                                                               | `bun test ./…/module/project/`, `./…/module/directory/`                                            | `5 pass`, `0 fail`, `7 expect() calls` each                                                                                                                                                                                                                                                      |
| 50    | slice 3, after 10.27                                                                                     | `servicesOver` installs both                                                                                                                       | the same build and greps                                                                           | `count=1` each                                                                                                                                                                                                                                                                                   |
| 51-52 | Project, `module.ts`                                                                                     | tuple; label                                                                                                                                       | as rows 9 and 10                                                                                   | `2 pass`, `3 fail`; `3 pass`, `2 fail`                                                                                                                                                                                                                                                           |
| 53    | Project, the `projectOptions` factory's return                                                           | the line `        optimizerAvailable,` deleted from the returned object                                                                            | `switches the optimizer on through the availability installProject wires`                          | `+   "ok": false,` `+   "reason": "optimizer_unavailable",`; `4 pass`, `1 fail`                                                                                                                                                                                                                  |
| 54-55 | Project, `check.ts`                                                                                      | bag; resolver                                                                                                                                      | as rows 12 and 13                                                                                  | `4 pass`, `1 fail` each; typecheck exit 0 each                                                                                                                                                                                                                                                   |
| 56-57 | Directory, `module.ts`                                                                                   | tuple; label                                                                                                                                       | as rows 9 and 10                                                                                   | `2 pass`, `3 fail`; `3 pass`, `2 fail`                                                                                                                                                                                                                                                           |
| 58    | Directory, the `directoryOptions` factory's return                                                       | `({ directory: directoryStore, broadcast, clock })` → `({ directory: directoryStore, broadcast, clock: { ...clock, newId: () => 'unsupplied' } })` | `names a new team with the clock installDirectory wires`                                           | `-   "id": "team-1",` / `+   "id": "unsupplied",`; `4 pass`, `1 fail`                                                                                                                                                                                                                            |
| 59-60 | Directory, `check.ts`                                                                                    | bag; resolver                                                                                                                                      | as rows 12 and 13                                                                                  | `4 pass`, `1 fail` each; typecheck exit 0 each                                                                                                                                                                                                                                                   |
| 61    | `compose.ts`                                                                                             | the per-scope fault for Project                                                                                                                    | `-t "installs Project per supplied scope"`                                                         | `expect(received).toBeNull()`, `Received: {` (the first scope's project); `0 pass`, `14 filtered out`, `1 fail`                                                                                                                                                                                  |
| 62    | `compose.ts`                                                                                             | the per-scope fault for Directory                                                                                                                  | `-t "installs Directory per supplied scope"`                                                       | `+   "Operations",`; `0 pass`, `14 filtered out`, `1 fail`                                                                                                                                                                                                                                       |
| 63-80 | slice 4, for each module in the order Calendar marker, Capacity, Directory, Priority band, Project, Step | its `modules.json` row alone; then its boundary; then its `pilotPaths` entry and final README                                                      | `pins exact pre-index tuples and passes observe lint from external trust`                          | row alone: `pilot-policy.test.ts:377` `Expected: 12`, `Received: 13` (the line and both numbers rise by one per module: `:378` 13/14, `:379` 14/15, `:380` 15/16, `:381` 16/17, `:382` 17/18); boundary: `:414` `Expected: true`, `Received: false` (`:415` … `:419`); index: `1 pass`, `0 fail` |
| 81    | slice 4 green                                                                                            | all six registered                                                                                                                                 | the whole `pilot-policy.test.ts`                                                                   | `21 pass`, `0 fail`, `305 expect() calls` (baseline `21`/`0`/`299`: one more per-boundary assertion each)                                                                                                                                                                                        |
| 82    | slice 4, legacy pin unchanged, after registration                                                        | none                                                                                                                                               | `every legacy source occurrence and relevant text family is pinned`                                | `historical policy selector or baseline` `51` → `63`, `occurrences` `269` → `281`, digest `113681cd…` → `5864733ccd1d50e0a81c9c0f71b3bb20a46565ed4200f417ed0b9b1d56f9a5e2`; `Expected - 3` / `Received + 3`; `0 pass`, `1 fail`                                                                  |
| 83    | slice 4, after 10.31's first diff                                                                        | none                                                                                                                                               | the same test                                                                                      | `1 pass`                                                                                                                                                                                                                                                                                         |

Each module assertion has its own mutation: tuple and label are independent (the label fault leaves
the private-binding test green); bag and resolver split the installer test's two assertions; one
provider edge per module breaks one real requirement (the broadcaster for four, the optimizer
availability for Project, the clock for Directory); each per-scope case has its own memo. Row 21
produces **exactly one** violation, and rows 22-23 show the new row is what restores the coverage
the move removed. The expect() counts in rows 63-80 rise by one per registered boundary (24, 28 and
34 for Calendar marker up to 29, 33 and 39 for Step).

**No compile red, on purpose.** No slice changes a type anyone else sees: each installer returns the
class `servicesOver` used to construct, so `WritingServices` is unchanged, and a `@ts-expect-error`
would have nothing true to assert. The installation reds are rows 3, 28 and 47: the `compose.ts`
bundle contains no module label until `servicesOver` calls the installer. The per-scope cases are
green on unchanged code, because `new` already builds per call; rows 19, 20, 42, 43, 61 and 62 are
what prove they can fail.

## 7. Slices

Run every test with `env -u CLAUDECODE -u CLAUDE_CODE_ENTRYPOINT -u AGENT` and prefix Nx with
`NX_DAEMON=false`. Keep exit statuses with
`if cmd >"$log" 2>&1; then status=0; else status=$?; fi; printf 'exit=%s\n' "$status" >>"$log"`;
never read a status through `tee`, never `|| true`. Start lint, typecheck and format targets the
same way and poll their logs (preamble rule 19). Scratch lives only under `"$TMPDIR"`, faults and
failing output under `"$TMPDIR/evidence"`; `verify.md` cites basenames only. You never run
`git add`, `git commit` or `git mv`: moves are `cp` and `mv`, and the planner stages them. A fault
is injected by editing the file, observed, then restored with `cp` from a `"$TMPDIR"` copy and
proved with `cmp`; save each fault as a patch (`git diff -- <file>` while it is in place) and its
failing output beside it. Every step 0 opens with `base=$(git rev-parse HEAD)` and an empty-status
check; every count compared (`K`, `C`, `F`, `E`, `EF`, `M`, `B`, `T`, `TF`, `P`, `N`) is assigned in
the slice that compares it.

Apply the numbered patch from section 10 under `set -e`, running `git apply --check <file>` and then `git apply <file>`. After
appending to `verify.md`, run `GSETTINGS_BACKEND=memory bunx prettier --write openspec/changes/adopt-di-composition/verify.md`
before the format check.

**The shared baseline block.** Slices 1 to 3 record their baselines with this block, with `<n>`
their slice number and `<label1>`, `<label2>` the two labels the slice installs
(`application.calendar-marker` and `application.capacity`; `application.priority-band` and
`application.step`; `application.project` and `application.directory`). The lint and typecheck
run first on purpose (addendum 14).

```sh
set -euo pipefail
mkdir -p "$TMPDIR/evidence"
n=<n>
log="$TMPDIR/evidence/slice$n-lint-typecheck-baseline.log"
if NX_DAEMON=false bunx nx run-many -t lint,typecheck -p wbs-core wbs-be-01 --skip-nx-cache >"$log" 2>&1; then status=0; else status=$?; fi; printf 'exit=%s\n' "$status" >>"$log"
log="$TMPDIR/evidence/slice$n-core-baseline.log"
if (cd libs/wbs/application/core && env -u CLAUDECODE -u CLAUDE_CODE_ENTRYPOINT -u AGENT bun test src) >"$log" 2>&1; then status=0; else status=$?; fi; printf 'exit=%s\n' "$status" >>"$log"
tail -5 "$log"
log="$TMPDIR/evidence/slice$n-be01-unit-baseline.log"
if (cd apps/wbs/be-01 && env -u CLAUDECODE -u CLAUDE_CODE_ENTRYPOINT -u AGENT bun test $(find src -name '*.test.ts' ! -name '*.db.test.ts' ! -name 'app.routes.test.ts' | sort)) >"$log" 2>&1; then status=0; else status=$?; fi; printf 'exit=%s\n' "$status" >>"$log"
tail -5 "$log"
log="$TMPDIR/evidence/slice$n-compose-bundle-red.log"
bundle="$TMPDIR/evidence/slice$n-compose-red.js"
if bun build libs/wbs/application/core/src/compose.ts --target=bun --outfile="$bundle" >"$log" 2>&1; then status=0; else status=$?; fi; printf 'exit=%s\n' "$status" >>"$log"
test -f "$bundle"
for label in <label1> <label2>; do
  if count=$(grep -cF "$label" "$bundle"); then echo "$label count=$count"; else status=$?; test "$status" -eq 1; echo "$label count=0 (grep exit 1)"; fi
done
```

Expect `exit=0` in all four logs. Call the core pass count `C` and file count `F`, and the be-01
unit pass count `E` and file count `EF` (`app.routes.test.ts`'s six tests are the planner's). Expect
both labels at `count=0 (grep exit 1)`. The green bundle (step 4 of each slice) reruns the same
build with `-green` in place of `-red` in both file names and expects `count=1` for each label.

### Slice 1 — Seal Calendar marker and Capacity and install them per supplied scope

**Step 0.**

```sh
set -euo pipefail
base=$(git rev-parse HEAD); echo "base=$base"
test -z "$(git status --porcelain --untracked-files=all)" && echo "gate: clean tree"
test ! -e libs/wbs/application/core/src/module/calendar-marker && test ! -e libs/wbs/application/core/src/module/capacity && echo "gate: modules absent"
test -f libs/wbs/application/core/src/module/plan-document/module.ts && test -f apps/wbs/be-01/src/module/solver-launcher/module.ts && echo "gate: E6 landed"
wc -l < libs/wbs/application/core/src/service/calendar-marker.service.ts
wc -l < libs/wbs/application/core/src/service/capacity.service.ts
grep -cF "calendarMarkers: new CalendarMarkerService({" libs/wbs/application/core/src/compose.ts
grep -cF "capacity: new CapacityService({" libs/wbs/application/core/src/compose.ts
python3 -c "import json;print(len(json.load(open('docs/code-organization/kinds.json'))['entries']))"
```

Expect `base=…`, the three gate lines, `193`, `96`, `1`, `1`, then a number: call it `K` (observed
`93`). Then run the shared baseline block with `n=1` and the labels `application.calendar-marker`
and `application.capacity` (observed `C=577` over `F=60`, `E=520` over `EF=49`; row 3). This slice
ends at `C + 12` over `F + 2` (two `module.test.ts` files of five tests each, two `compose.test.ts`
cases; the moved resource test keeps its seventeen) and at `E` over `EF`.

**Steps — tests first, then the implementation, in this one slice.**

1. `mkdir -p libs/wbs/application/core/src/module/calendar-marker libs/wbs/application/core/src/module/capacity`,
   create each `module.test.ts` from 10.1 and 10.2 verbatim, and run
   `bun test ./libs/wbs/application/core/src/module/calendar-marker/module.test.ts` and the same
   for `capacity`. Expect rows 1 and 2. Save both logs. These reds are evidence, not commits.
2. Move the code. From the repository root:

```sh
set -euo pipefail
c=libs/wbs/application/core/src
cp "$c/service/calendar-marker.service.ts" "$c/module/calendar-marker/calendar-marker.resource.ts"
mv "$c/service/calendar-marker.service.test.ts" "$c/module/calendar-marker/calendar-marker.resource.test.ts"
cp "$c/service/capacity.service.ts" "$c/module/capacity/capacity.resource.ts"
```

Then apply 10.3's diff (import lines only, three files), and replace both `service/` files' content
with 10.4's shims. The `mv` is an **authorised deletion** of the old test path: its seventeen tests
must exist at exactly one path, and no file imports a test. Now run
`bun test ./apps/wbs/be-01/src/service/clock.test.ts` and expect row 4's red: the move itself
removes `export class CapacityService` from the path that test pins. Save it.

3. Create `contract.ts`, `module.ts`, `check.ts` and `README.md` in both directories from 10.5 and
   10.6 verbatim (no `Proof:` comments; no `module-index` block yet — slice 4 adds it). Run
   `bun test ./libs/wbs/application/core/src/module/calendar-marker/` → row 5, and
   `bun test ./libs/wbs/application/core/src/module/capacity/` → row 6.
4. Apply 10.7's diff (`compose.ts` installs both through their installers and documents why
   `servicesOver` installs per call; `index.ts` gains four export lines; two `kinds.json` rows
   rewritten in place). Rerun the bundle of the shared block with `-green` names → `count=1` for
   both labels (row 8).
5. Apply 10.8's diff (`compose.test.ts`: the `servicesOver` describe with its two first cases).
   `bun test ./libs/wbs/application/core/src/compose.test.ts` → `11 pass`, `0 fail`. They are green
   on the installed tree and would be green on `new` too; rows 19 and 20 prove they can fail.
6. Apply 10.9's diff (one sideways row and one JSDoc paragraph; the existing rows are unchanged) and
   run `bun test ./libs/wbs/application/core/src/ports/sideways-type-boundaries.test.ts` → `1 pass`.
   Apply 10.10's diff (the module scan and the moved Capacity path in `clock.test.ts`) and rerun
   `clock.test.ts` → row 7.
7. `wbs-core` and `wbs-be-01` lint and typecheck, under the status wrapper → exit 0. Only rule-17
   diagnostics (`simple-import-sort/*`, `prettier/prettier`) may be fixed with `bunx eslint --fix`
   on files this slice owns; anything else is a stop.
8. The negatives of section 6, **one at a time, each restored and `cmp`-proved before the next**:
   rows 9-13 against `bun test ./libs/wbs/application/core/src/module/calendar-marker/module.test.ts`;
   rows 14-18 against the Capacity `module.test.ts`; rows 19 and 20 against
   `bun test ./libs/wbs/application/core/src/compose.test.ts -t "<the row's title>"`; row 21 (E6's
   `module/plan-document/plan-document.resource.ts`, two lines prepended) against the sideways
   suite; rows 24 and 25 against `clock.test.ts`. For rows 12, 13, 17, 18, 19 and 20 also run
   `wbs-core:typecheck` on the mutated tree and record its exit 0. Rows 22 and 23 are not required.
9. Only now apply 10.11's diff: the Proof comments in both `module.ts` and both `check.ts`, the two
   `compose.test.ts` cases, the sideways JSDoc and `clock.test.ts`. Change the date only if yours
   differs, and change a fragment only if what you saw differs (then record the difference).
10. Planner-only, and why: `tools/tool-devsync/src/service-kinds.test.ts` compares `kinds.json` to
    `git ls-files`, which the planner's staging settles. Run this filesystem substitute instead and
    expect `93 []` (`K` unchanged, no row naming a missing file):

```sh
python3 -c "import json,os;e=json.load(open('docs/code-organization/kinds.json'))['entries'];print(len(e),[x['path'] for x in e if not os.path.isfile(x['path'])])"
```

11. Closing checks, each under the status wrapper: `(cd libs/wbs/application/core && bun test src)`
    → exit 0, `C + 12` over `F + 2` (observed `589` over 62); the be-01 unit command → `E` over `EF`
    (observed `520` over 49); `wbs-core` and `wbs-be-01` lint and typecheck → exit 0;
    `test "$(ls libs/wbs/application/core/src/module/calendar-marker | wc -l)" -eq 7`;
    `test "$(ls libs/wbs/application/core/src/module/capacity | wc -l)" -eq 6`;
    `GSETTINGS_BACKEND=memory bunx nx format:check --all` → exit 0.
12. Append to `openspec/changes/adopt-di-composition/verify.md` a
    `### Calendar marker and Capacity, Slice 1 — <date>` section: `base`, `K`, `C`/`F`, `E`/`EF`,
    rows 1-8, every fault of rows 9-21, 24 and 25 with its fragment and evidence basenames, the
    step-10 substitute, and one line: "delivery still accepts `CalendarMarkerService` and reaches
    `CapacityService` through the composed graph (K2), tracked under 7.4". Prettier on it, then
    rerun the format check.
13. Hand-over: section 12's slice-1 modified and deleted paths must equal
    `git diff --name-only "$base"`, and its new paths `git ls-files --others --exclude-standard`.

Planner commit: `refactor(core): seal Calendar marker and Capacity and install them per supplied scope`.
The planner stages with `git add -A` over exactly section 12's paths; Git's rename detection
reports `calendar-marker.resource.test.ts` as a rename. The planner then runs `tool-devsync:test`
whole on the commit (section 8).

### Slice 2 — Seal Priority band and Step and install them per supplied scope

**Step 0.**

```sh
set -euo pipefail
base=$(git rev-parse HEAD); echo "base=$base"
test -z "$(git status --porcelain --untracked-files=all)" && echo "gate: clean tree"
test -f libs/wbs/application/core/src/module/capacity/module.ts && echo "gate: slice 1 landed"
test ! -e libs/wbs/application/core/src/module/priority-band && test ! -e libs/wbs/application/core/src/module/step && echo "gate: modules absent"
wc -l < libs/wbs/application/core/src/service/priority-band.service.ts
wc -l < libs/wbs/application/core/src/service/step.service.ts
grep -cF "priorityBands: new PriorityBandService({" libs/wbs/application/core/src/compose.ts
grep -cF "steps: new StepService({" libs/wbs/application/core/src/compose.ts
python3 -c "import json;print(len(json.load(open('docs/code-organization/kinds.json'))['entries']))"
```

Expect `base=…`, the three gate lines, `82`, `244`, `1`, `1`, then `K` (observed `93`). Run the
shared baseline block with `n=2` and the labels `application.priority-band` and `application.step`
(observed `C=589` over `F=62`, `E=520` over `EF=49`; row 28). This slice ends at `C + 12` over
`F + 2` and at `E` over `EF`.

1. `mkdir -p` both `module/priority-band` and `module/step`, create each `module.test.ts` from 10.12
   and 10.13 verbatim, run each → rows 26 and 27. Save both logs.
2. Move the code:

```sh
set -euo pipefail
c=libs/wbs/application/core/src
cp "$c/service/priority-band.service.ts" "$c/module/priority-band/priority-band.resource.ts"
cp "$c/service/step.service.ts" "$c/module/step/step.resource.ts"
```

Then apply 10.14's diff (import lines only; Step's two support imports become
`../../service/assumed-assignee` and `../../service/clean-name`), and replace both `service/` files'
content with 10.15's shims.

3. Create the four files of each module from 10.16 and 10.17 verbatim. Run both directories →
   rows 29 and 30.
4. Apply 10.18's diff (`compose.ts`, `index.ts`, two `kinds.json` rows). Green bundle → row 31.
5. Apply 10.19's diff (two more `compose.test.ts` cases). `bun test ./libs/wbs/application/core/src/compose.test.ts`
   → `13 pass`, `0 fail`.
6. `wbs-core` and `wbs-be-01` lint and typecheck → exit 0; rule-17 fixes only.
7. The negatives, one at a time, each restored and `cmp`-proved: rows 32-36 against the Priority
   band `module.test.ts`, rows 37-41 against the Step `module.test.ts`, rows 42 and 43 against
   `compose.test.ts -t "<the row's title>"`. For rows 35, 36, 40, 41, 42 and 43 also run
   `wbs-core:typecheck` on the mutated tree and record its exit 0. Row 44 is not required.
8. Only now apply 10.20's diff (Proofs in both `module.ts`, both `check.ts` and the two new
   `compose.test.ts` cases).
9. The step-10 substitute of slice 1 → `93 []`.
10. Closing checks, each under the status wrapper: core → `C + 12` over `F + 2` (observed `601` over
    64); be-01 unit → `E` over `EF`; `wbs-core` and `wbs-be-01` lint and typecheck → exit 0; each of
    the two directories holds exactly six files (`ls … | wc -l`); the format check → exit 0.
11. Append `### Priority band and Step, Slice 2 — <date>` to `verify.md` with the same items as
    slice 1 for rows 26-43, and the line: "Step still imports `service/assumed-assignee.ts` and
    `service/clean-name.ts` (task 6.1); delivery still accepts `StepService` (K2, task 7.4)".
    Prettier on it, then the format check.
12. Hand-over as in slice 1, against section 12's slice-2 lists.

Planner commit: `refactor(core): seal Priority band and Step and install them per supplied scope`.

### Slice 3 — Seal Project and Directory and install them per supplied scope

**Step 0.**

```sh
set -euo pipefail
base=$(git rev-parse HEAD); echo "base=$base"
test -z "$(git status --porcelain --untracked-files=all)" && echo "gate: clean tree"
test -f libs/wbs/application/core/src/module/step/module.ts && echo "gate: slice 2 landed"
test ! -e libs/wbs/application/core/src/module/project && test ! -e libs/wbs/application/core/src/module/directory && echo "gate: modules absent"
wc -l < libs/wbs/application/core/src/service/project.service.ts
wc -l < libs/wbs/application/core/src/service/directory.service.ts
grep -cF "projects: new ProjectService({" libs/wbs/application/core/src/compose.ts
grep -cF "directory: new DirectoryService({ clock, directory: stores.directory, broadcast })," libs/wbs/application/core/src/compose.ts
python3 -c "import json;print(len(json.load(open('docs/code-organization/kinds.json'))['entries']))"
```

Expect `base=…`, the three gate lines, `310`, `743`, `1`, `1`, then `K` (observed `93`). Run the
shared baseline block with `n=3` and the labels `application.project` and `application.directory`
(observed `C=601` over `F=64`, `E=520` over `EF=49`; row 47). This slice ends at `C + 12` over
`F + 2` and at `E` over `EF`.

1. `mkdir -p` both `module/project` and `module/directory`, create each `module.test.ts` from 10.21
   and 10.22 verbatim, run each → rows 45 and 46.
2. Move the code:

```sh
set -euo pipefail
c=libs/wbs/application/core/src
cp "$c/service/project.service.ts" "$c/module/project/project.resource.ts"
cp "$c/service/directory.service.ts" "$c/module/directory/directory.resource.ts"
```

Then apply 10.23's diff (import lines only; Directory's two support imports become
`../../service/clean-name` and `../../service/directory-usage`), and replace both `service/` files'
content with 10.24's shims.

3. Create the four files of each module from 10.25 and 10.26 verbatim. Run both directories →
   rows 48 and 49.
4. Apply 10.27's diff. Green bundle → row 50.
5. Apply 10.28's diff. `bun test ./libs/wbs/application/core/src/compose.test.ts` → `15 pass`,
   `0 fail`.
6. `wbs-core` and `wbs-be-01` lint and typecheck → exit 0; rule-17 fixes only.
7. The negatives, one at a time, each restored and `cmp`-proved: rows 51-55 against the Project
   `module.test.ts`, rows 56-60 against the Directory `module.test.ts`, rows 61 and 62 against
   `compose.test.ts -t "<the row's title>"`. For rows 54, 55, 59, 60, 61 and 62 also run
   `wbs-core:typecheck` on the mutated tree and record its exit 0.
8. Only now apply 10.29's diff.
9. The step-10 substitute of slice 1 → `93 []`.
10. Closing checks: core → `C + 12` over `F + 2` (observed `613` over 66); be-01 unit → `E` over
    `EF`; lint and typecheck → exit 0; each of the two directories holds exactly six files; the
    format check → exit 0.
11. Append `### Project and Directory, Slice 3 — <date>` to `verify.md` with the same items for rows
    45-62 and the line: "Directory still imports `service/clean-name.ts` and
    `service/directory-usage.ts` (task 6.1); delivery, Plan import, Plan commands and Saved plans
    still name the two resources directly (K2, task 7.4)". Prettier on it, then the format check.
12. Hand-over as in slice 1, against section 12's slice-3 lists.

Planner commit: `refactor(core): seal Project and Directory and install them per supplied scope`.
The planner then runs `tool-devsync:test` and whole `wbs-be-01:test` (section 8).

### Slice 4 — Register the six resource modules in the wiki content-review pilot and record the tasks

**Step 0.**

```sh
set -euo pipefail
base=$(git rev-parse HEAD); echo "base=$base"
test -z "$(git status --porcelain --untracked-files=all)" && echo "gate: clean tree"
git log -1 --format=%H -- libs/wbs/application/core/src/module/directory/module.ts
python3 -c "import json;print(len(json.load(open('docs/wiki-policy/modules.json'))['modules']))"
python3 -c "import json;print(len(json.load(open('docs/wiki-policy/policy.json'))['boundaries']))"
for name in calendar-marker capacity directory priority-band project step; do git ls-tree 7851161bf96312750d07b933ca5d42b75ce575c7 -- "libs/core/src/service/$name.service.ts"; done
```

Expect `base=…`, the gate, a commit hash, `M` and `B` (observed `12` and `12`), then exactly six
lines, each `100644 blob <sha>	libs/core/src/service/<name>.service.ts`, with the six shas of
section 3 in this order. If any line is missing or differs, stop. Then, before any edit, each under
the status wrapper:

```sh
NX_DAEMON=false bunx nx run-many -t typecheck -p tool-devsync,twilight-burokrat --skip-nx-cache
NX_DAEMON=false bunx nx run twilight-burokrat:lint:source --skip-nx-cache
NX_DAEMON=false bunx nx run tool-devsync:lint --skip-nx-cache
(cd apps/wiki/cli && TOOL_WIKI_TRUSTED_NODE_MODULES=$PWD/../../../node_modules timeout 900 env -u CLAUDECODE -u CLAUDE_CODE_ENTRYPOINT -u AGENT bun test --preload ../../../tools/test/scratch/preload.ts src/policy/pilot-policy.test.ts)
env -u CLAUDECODE -u CLAUDE_CODE_ENTRYPOINT -u AGENT bun test ./tools/tool-devsync/src/repo-namespacing-handoff.test.ts -t "every legacy source occurrence"
```

Expect exit 0 for all. Call the pilot file's tests, failures and `expect()` calls `T`, `TF`, `P`
(observed `21`, `0`, `299`; the run takes about 340 seconds). The legacy pin passes (`1 pass`). Run
the OpenSpec validation standard block and call `passed` `N` (observed `114`).

**Registration, one module at a time, in the order it must be observed.** The pilot suite clones
committed `HEAD` and overlays only `pilotPaths` from the working tree
(`pilot-policy.test.ts:30-49`); slices 1-3 are committed, so each module's files are in `HEAD`, and
its README there has no `module-index` block yet. The filtered command is

```sh
(cd apps/wiki/cli && TOOL_WIKI_TRUSTED_NODE_MODULES=$PWD/../../../node_modules timeout 900 env -u CLAUDECODE -u CLAUDE_CODE_ENTRYPOINT -u AGENT bun test --preload ../../../tools/test/scratch/preload.ts src/policy/pilot-policy.test.ts -t "pins exact pre-index tuples")
```

(about 35 seconds). 10.30 holds eighteen diffs, three per module, in the order Calendar marker,
Capacity, Directory, Priority band, Project, Step. For each module, in that order:

1. Apply its **row** diff (`modules.json`: one row, sorted). Run the filtered command → the PARITY
   red of rows 63-80 (`Expected: <n>`, `Received: <n + 1>`). Save it.
2. Apply its **boundary** diff (`policy.json`: one boundary appended last). Rerun → the
   DISCOVERED-INDEX red (`Expected: true`, `Received: false`). Save it.
3. Apply its **index** diff (the `pilotPaths` entry, sorted, and that module's README gaining its
   `module-index` block, the `check.core.test` sentence and "Wiki registration"). Rerun →
   `1 pass`. Save it.

Then:

4. Rerun the **whole** pilot file → row 81: `T` tests, `TF` failures, `P + 6` assertions. The
   prose-refusal pin does not move (its first refused index is a be-01 README, which sorts first).
5. Rerun the legacy-pin test **with the pin unchanged** → red (row 82). Save it. Only then apply
   10.31's first diff (the numbers), rerun → `1 pass` (row 83), and then apply 10.31's second diff
   (the Proof comment). No other pinned literal in that file may move; if one does, stop.
6. Apply 10.32 (`tasks.md`: 5.1's dated note, **unticked**; 7.5's running note extended).
7. Rerun step 0's run-many typecheck, `twilight-burokrat:lint:source` and `tool-devsync:lint` →
   exit 0; rerun the legacy-pin test alone → `1 pass`. Do **not** run
   `repo-namespacing-handoff.test.ts` whole: its `production index checker resolves current Markdown
links` test spawns `check-indexes working`, which writes Git objects, so the whole file is
   planner-only (section 8). The OpenSpec block → `passed` `N`, `failed` `0`.
8. Append `### Resource module registration, Slice 4 — <date>` to `verify.md`: `base`, `M`, `B`,
   the six frozen tuples, the eighteen observations of rows 63-80 with evidence basenames,
   `T`/`TF`/`P` before and after, rows 82 and 83, the three checks, `N`. Prettier on it, then
   `GSETTINGS_BACKEND=memory bunx nx format:check --all` → exit 0.

Planner commit: `docs(core): register the six per-admission resource modules in the wiki content-review pilot`.

**Planner-only, after this commit.** `bun run apps/wiki/cli/src/cli.ts check-indexes committed <repository> <slice 4 commit>`
is **index validation** (`checkIndexes`), not the `MOD-LAYOUT` rule. Rehearsed against the
throwaway slice-4 commit `7661c212`: exit 0, 22 indexes, among them the six
`module.application.*` ids with six members (Calendar marker) or five members (the others) and
`applicableChecks` `["check.core.test"]`; `reviewDebt` empty.

## 8. Planner-only checks

| Check                                                                                                                                                                                                          | Why the planner's                                                                                                                         | Observed on the rehearsed tree                                                                                                                                |
| -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Moved-code identity: for each file of 10.3, 10.14 and 10.23, copy the `$base` version of the source path to a scratch file, apply that file's section of the diff, and `cmp` it with the committed module file | Proves the six moved bodies and the moved test differ only in import depth                                                                | section 15's script does the same; all seven equal                                                                                                            |
| `NX_DAEMON=false env -u CLAUDECODE -u CLAUDE_CODE_ENTRYPOINT -u AGENT bunx nx run tool-devsync:test --skip-nx-cache`, staged                                                                                   | Writes Git objects; `service-kinds.test.ts` needs the staged tree                                                                         | slices 1, 2, 3 and 4: `366` tests over 25 files, exit 0 each                                                                                                  |
| `(cd apps/wbs/be-01 && bun test)` (the whole `wbs-be-01:test` command, without coverage)                                                                                                                       | Opens SQLite databases and spawns processes; 20 be-01 files construct the moved services through the deep-import shims                    | `1097 pass`, `1 skip` over 92 files at slice 4 (the same as `c1770237`)                                                                                       |
| `bun test ./apps/wbs/be-01/src/app.routes.test.ts`                                                                                                                                                             | Its health-route framing test listens on a TCP port, which a sandbox refuses (`EPERM … listen`)                                           | covered by the whole-target row above                                                                                                                         |
| `NX_DAEMON=false bunx nx run wbs-core:build:portable --skip-nx-cache`, then `grep -cF 'application.<name>"'` over `dist/libs/wbs/application/core/portable-composition.js` for the six names                   | The portable bundle composes `servicesOver` in the browser build; `test:portable` needs Playwright                                        | build exit 0; `count=1` for each of the six labels. `wbs-core:test:portable` itself **not run** (no browser here)                                             |
| `check-indexes committed` on slice 4                                                                                                                                                                           | Index validation, not MOD-LAYOUT                                                                                                          | 22 indexes, the six new modules with their members, no review debt                                                                                            |
| `NX_DAEMON=false bunx nx run twilight-burokrat:test` and `:test:package`                                                                                                                                       | Whole listener suite; package suite listens                                                                                               | **not run** (only the pilot file was run)                                                                                                                     |
| `bun test ./tools/tool-devsync/src/repo-namespacing-handoff.test.ts`, the whole file                                                                                                                           | Its `production index checker resolves current Markdown links` test spawns `check-indexes working` (`git add --update`, `git write-tree`) | the executor runs only `-t "every legacy source occurrence"`; the whole file ran green inside the `tool-devsync:test` row above on all four rehearsal commits |
| `bin/h2puni-gate.sh <sha>`                                                                                                                                                                                     | Host-wide heavy lock                                                                                                                      | **not run**                                                                                                                                                   |

This table supplements the batch-1 README's "Integration verification" matrix.

**Between slices 1 and 4** each new module directory holds a `.resource.ts` file and a README with
no `module-index` block, which the Burokrat rule model's `MOD-LAYOUT` observation reports as
"module directory declares no wiki index". Packets E5 and E6 had the same gap; nothing gates on it,
and slice 4 closes it. The block is withheld on purpose: with it in `HEAD`, slice 4's
DISCOVERED-INDEX red could not be observed.

**Known race, not this packet's.** If `apps/wiki/cli/src/admission/claims.db.test.ts` ›
`bounds terminal lock contention and retries until a held write commits` fails, record it and rerun
that file once.

## 9. What the next 040.6 packets should be

1. **E8 — Work item and the tick of 5.1**, scoped in section 4.
2. **Task 5.2, Plan commands**, whose per-scope `batchServices` then resolves seven installed
   resources; its Working plan and announcement collector become private.
3. **Delivery's resource dependencies (K2, task 7.4).** Every module this packet seals is still
   named directly by routes and by two features; that is one change for an accepted K2 design, not a
   module move.

## 10. Exact content

The [packet input archive](composition-plan-inputs.zip) contains the numbered listings and patches. Read one with `unzip -p composition-plan-inputs.zip 040-6-e7-per-admission-resources/01.listing`, or extract this packet with the [reader](read-composition-inputs.py).

`c` below is `libs/wbs/application/core/src`. Listings are complete file contents; diffs apply with
`git apply` from the repository root.

### 10.1 `c/module/calendar-marker/module.test.ts` (slice 1 step 1)

Fixture `01.listing`.

### 10.2 `c/module/capacity/module.test.ts` (slice 1 step 1)

Fixture `02.listing`.

### 10.3 Import lines of the three moved files (slice 1 step 2 — applied after the `cp`/`mv`)

Fixture `01.patch`.

### 10.4 The two compatibility shims (slice 1 step 2 — full replacement content)

`c/service/calendar-marker.service.ts`:

Fixture `03.listing`.

`c/service/capacity.service.ts`:

Fixture `04.listing`.

### 10.5 Calendar marker's `contract.ts`, `module.ts`, `check.ts`, `README.md` (slice 1 step 3 — no `Proof:` comments)

`contract.ts`:

Fixture `05.listing`.

`module.ts`:

Fixture `06.listing`.

`check.ts`:

Fixture `07.listing`.

`README.md` (slice 4 adds the index block and "Wiki registration"):

Fixture `08.listing`.

### 10.6 Capacity's `contract.ts`, `module.ts`, `check.ts`, `README.md` (slice 1 step 3 — no `Proof:` comments)

`contract.ts`:

Fixture `09.listing`.

`module.ts`:

Fixture `10.listing`.

`check.ts`:

Fixture `11.listing`.

`README.md`:

Fixture `12.listing`.

### 10.7 `compose.ts`, `index.ts` and `kinds.json` (slice 1 step 4)

Fixture `02.patch`.

### 10.8 The first two per-scope cases (slice 1 step 5)

Fixture `03.patch`.

### 10.9 The nineteenth sideways row (slice 1 step 6)

Fixture `04.patch`.

### 10.10 The clock scan over sealed modules (slice 1 step 6)

Fixture `05.patch`.

### 10.11 Slice 1's Proof comments (slice 1 step 9 — only after rows 9-21, 24 and 25 were observed)

Fixture `06.patch`.

### 10.12 `c/module/priority-band/module.test.ts` (slice 2 step 1)

Fixture `13.listing`.

### 10.13 `c/module/step/module.test.ts` (slice 2 step 1)

Fixture `14.listing`.

### 10.14 Import lines of the two moved files (slice 2 step 2)

Fixture `07.patch`.

### 10.15 The two compatibility shims (slice 2 step 2 — full replacement content)

`c/service/priority-band.service.ts`:

Fixture `15.listing`.

`c/service/step.service.ts`:

Fixture `16.listing`.

### 10.16 Priority band's `contract.ts`, `module.ts`, `check.ts`, `README.md` (slice 2 step 3)

`contract.ts`:

Fixture `17.listing`.

`module.ts`:

Fixture `18.listing`.

`check.ts`:

Fixture `19.listing`.

`README.md`:

Fixture `20.listing`.

### 10.17 Step's `contract.ts`, `module.ts`, `check.ts`, `README.md` (slice 2 step 3)

`contract.ts`:

Fixture `21.listing`.

`module.ts`:

Fixture `22.listing`.

`check.ts`:

Fixture `23.listing`.

`README.md`:

Fixture `24.listing`.

### 10.18 `compose.ts`, `index.ts` and `kinds.json` (slice 2 step 4)

Fixture `08.patch`.

### 10.19 Two more per-scope cases (slice 2 step 5)

Fixture `09.patch`.

### 10.20 Slice 2's Proof comments (slice 2 step 8)

Fixture `10.patch`.

### 10.21 `c/module/project/module.test.ts` (slice 3 step 1)

Fixture `25.listing`.

### 10.22 `c/module/directory/module.test.ts` (slice 3 step 1)

Fixture `26.listing`.

### 10.23 Import lines of the two moved files (slice 3 step 2)

Fixture `11.patch`.

### 10.24 The two compatibility shims (slice 3 step 2 — full replacement content)

`c/service/project.service.ts`:

Fixture `27.listing`.

`c/service/directory.service.ts`:

Fixture `28.listing`.

### 10.25 Project's `contract.ts`, `module.ts`, `check.ts`, `README.md` (slice 3 step 3)

`contract.ts`:

Fixture `29.listing`.

`module.ts`:

Fixture `30.listing`.

`check.ts`:

Fixture `31.listing`.

`README.md`:

Fixture `32.listing`.

### 10.26 Directory's `contract.ts`, `module.ts`, `check.ts`, `README.md` (slice 3 step 3)

`contract.ts`:

Fixture `33.listing`.

`module.ts`:

Fixture `34.listing`.

`check.ts`:

Fixture `35.listing`.

`README.md`:

Fixture `36.listing`.

### 10.27 `compose.ts`, `index.ts` and `kinds.json` (slice 3 step 4)

Fixture `12.patch`.

### 10.28 The last two per-scope cases (slice 3 step 5)

Fixture `13.patch`.

### 10.29 Slice 3's Proof comments (slice 3 step 8)

Fixture `14.patch`.

### 10.30 Registration, three diffs per module (slice 4 steps 1-3)

Each README diff names its predecessor by filename only: `tool-devsync`'s `LEGACY_ROOT` scan
refuses a current README that spells a pre-namespacing path.

Calendar marker — row, boundary, index:

Fixture `15.patch`.

Fixture `16.patch`.

Fixture `17.patch`.

Capacity — row, boundary, index:

Fixture `18.patch`.

Fixture `19.patch`.

Fixture `20.patch`.

Directory — row, boundary, index:

Fixture `21.patch`.

Fixture `22.patch`.

Fixture `23.patch`.

Priority band — row, boundary, index:

Fixture `24.patch`.

Fixture `25.patch`.

Fixture `26.patch`.

Project — row, boundary, index:

Fixture `27.patch`.

Fixture `28.patch`.

Fixture `29.patch`.

Step — row, boundary, index:

Fixture `30.patch`.

Fixture `31.patch`.

Fixture `32.patch`.

### 10.31 Legacy re-pin (slice 4 step 5 — the numbers only after the red, the Proof after the green)

Fixture `33.patch`.

Then:

Fixture `34.patch`.

### 10.32 Task records (slice 4 step 6)

Fixture `35.patch`.

## 11. Global stop conditions

- A red checkpoint reports `0 tests ran`.
- A mutation leaves its named test passing: restore, check the location against section 6, redo
  once, stop if it still passes.
- A step-0 line does not print what it says, or the step-0 tree is not clean.
- `git apply --check` refuses any section-10 diff: the file drifted; report, do not repair.
- A pin differs from step 0 other than by this packet's own prescribed change (`kinds.json` 93
  unchanged in every slice; wiki modules and boundaries +6 each in slice 4; the legacy pin exactly as
  row 82 states; the prose-refusal pin unchanged).
- Any change to what a moved service does. The **only** permitted changes to moved code are the
  import lines of 10.3, 10.14 and 10.23; the only permitted `compose.ts` changes are 10.7's, 10.18's
  and 10.27's.
- A network access or an OpenSpec download.
- A check needs an edit this packet does not prescribe.

**Not a stop:** an Nx target outliving the tool's wait is still running (rule 19); extra failing
tests under a mutation (rule 16) are recorded.

## 12. Ready to commit

Each slice hands over `git diff --name-only "$base"` plus `git ls-files --others --exclude-standard`.
Paths under `libs/wbs/application/core/src/` are written from `src/`.

| Slice | Modified (tracked)                                                                                                                                                                                                                                                                                                                                                                              | Untracked (new)                                                                                                                                                                                                                                                                                                                                 | Deleted                                               |
| ----- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------- |
| 1     | `apps/wbs/be-01/src/service/clock.test.ts`, `docs/code-organization/kinds.json`, `openspec/changes/adopt-di-composition/verify.md`, and under `src/`: `compose.test.ts`, `compose.ts`, `index.ts`, `ports/sideways-type-boundaries.test.ts`, `service/calendar-marker.service.ts`, `service/capacity.service.ts`                                                                                | the **seven** files under `src/module/calendar-marker/` (`README.md`, `calendar-marker.resource.test.ts`, `calendar-marker.resource.ts`, `check.ts`, `contract.ts`, `module.test.ts`, `module.ts`) and the **six** under `src/module/capacity/` (`README.md`, `capacity.resource.ts`, `check.ts`, `contract.ts`, `module.test.ts`, `module.ts`) | `src/service/calendar-marker.service.test.ts` (moved) |
| 2     | `docs/code-organization/kinds.json`, `openspec/changes/adopt-di-composition/verify.md`, and under `src/`: `compose.test.ts`, `compose.ts`, `index.ts`, `service/priority-band.service.ts`, `service/step.service.ts`                                                                                                                                                                            | the six files under `src/module/priority-band/` and the six under `src/module/step/`                                                                                                                                                                                                                                                            | nothing                                               |
| 3     | `docs/code-organization/kinds.json`, `openspec/changes/adopt-di-composition/verify.md`, and under `src/`: `compose.test.ts`, `compose.ts`, `index.ts`, `service/directory.service.ts`, `service/project.service.ts`                                                                                                                                                                             | the six files under `src/module/directory/` and the six under `src/module/project/`                                                                                                                                                                                                                                                             | nothing                                               |
| 4     | `apps/wiki/cli/src/policy/pilot-policy.test.ts`, `docs/wiki-policy/modules.json`, `docs/wiki-policy/policy.json`, the six `README.md` files under `src/module/{calendar-marker,capacity,directory,priority-band,project,step}/`, `openspec/changes/adopt-di-composition/tasks.md`, `openspec/changes/adopt-di-composition/verify.md`, `tools/tool-devsync/src/repo-namespacing-handoff.test.ts` | nothing                                                                                                                                                                                                                                                                                                                                         | nothing                                               |

Slice 1: 9 modified, 13 new, 1 deleted (23 paths). Slice 2: 7 modified, 12 new (19). Slice 3: 7
modified, 12 new (19). Slice 4: 12 modified. The planner may add a revised packet file to its own
commits; the lists are scoped to `$base`, so that does not break them.

## 13. Findings

- **A move can silently weaken an identity-based boundary row.** The sideways checker resolves a
  barrel-named symbol to its declaring file, so a row that names a service's old path stops seeing
  barrel imports once that path becomes a shim (rows 21-23). Every later move of a file some row
  `reaches` needs the moved file's own row; E8 must check the rows for `work-item.service.ts` (none
  today).
- **A path-pinned scan loses its subjects when services move.** `clock.test.ts` read only the two
  `service/` folders, so every earlier sealed module had already dropped out of its two shape
  checks without a failure; only Capacity's pinned path made the move visible. The scan now covers
  every core module directory.
- **Host keys must not reuse export names.** Four of the six resources are exported under the name
  of one of their own store requirements in `servicesOver`; `<name>Store` host keys avoid a
  collision a shared DI graph would otherwise hit.
- **Map:** no defect found in the seven resource rows; its Work item row's "existing store ports" is
  fifteen requirements, which is why E8 is separate.
- **Landed code of packets A-E6:** no defect found.

## 14. Document exemption (precondition, not a slice)

Sections 3, 7 (slice 4 step 0), 10.30, 10.31 and 10.32 cite `libs/core/src/service/<name>.service.ts`
paths, the six predecessors this packet registers. `docs/findings/current-document-check-exemptions.json`
carries this packet's `legacy-root` entry, committed with the packet itself; no slice touches that
file.

## 15. `git apply --check` verification

The original rehearsal extracted these patches from the packet and applied them
in slice order to a disposable worktree of `c1770237`, with the filesystem steps each slice
prescribes in between, and the resulting tree compared with the rehearsed slice commits.

```sh
#!/usr/bin/env bash
# Usage: extract.sh <repository> <packet.md> <slice1-sha> <slice2-sha> <slice3-sha> <slice4-sha>
set -euo pipefail
repo=$1; packet=$2; s1=$3; s2=$4; s3=$5; s4=$6
work=$(mktemp -d "${TMPDIR:?}/e7-extract-XXXXXX")
python3 "$(dirname "$packet")/read-composition-inputs.py" "$packet" "$work"
test "$(ls "$work"/*.patch | wc -l)" -eq 35
test "$(ls "$work"/*.listing | wc -l)" -eq 36
wt="$work/tree"
git -C "$repo" worktree add --quiet --detach "$wt" c17702371858fd0858a23c858111e848ef2ae10e
cd "$wt"
c=libs/wbs/application/core/src
apply() {
  git apply --check "$work/$1.patch"
  git apply "$work/$1.patch"
  echo "applied $1"
}
same_as() {
  git add -A
  if git diff --cached --quiet "$1"; then echo "tree equals $1"; else git diff --cached --stat "$1"; exit 1; fi
}
# module <listing-start> <name>: contract, module, check, README from four consecutive listings
module_files() {
  local n=$1 d=$c/module/$2
  cp "$work/$(printf %02d "$n").listing" "$d/contract.ts"
  cp "$work/$(printf %02d $((n + 1))).listing" "$d/module.ts"
  cp "$work/$(printf %02d $((n + 2))).listing" "$d/check.ts"
  cp "$work/$(printf %02d $((n + 3))).listing" "$d/README.md"
}
# Slice 1
mkdir -p "$c/module/calendar-marker" "$c/module/capacity"
cp "$work/01.listing" "$c/module/calendar-marker/module.test.ts"
cp "$work/02.listing" "$c/module/capacity/module.test.ts"
cp "$c/service/calendar-marker.service.ts" "$c/module/calendar-marker/calendar-marker.resource.ts"
mv "$c/service/calendar-marker.service.test.ts" "$c/module/calendar-marker/calendar-marker.resource.test.ts"
cp "$c/service/capacity.service.ts" "$c/module/capacity/capacity.resource.ts"
apply 01
cp "$work/03.listing" "$c/service/calendar-marker.service.ts"
cp "$work/04.listing" "$c/service/capacity.service.ts"
module_files 5 calendar-marker
module_files 9 capacity
apply 02
apply 03
apply 04
apply 05
apply 06
test "$(ls "$c/module/calendar-marker" | wc -l)" -eq 7
test "$(ls "$c/module/capacity" | wc -l)" -eq 6
same_as "$s1"
# Slice 2
mkdir -p "$c/module/priority-band" "$c/module/step"
cp "$work/13.listing" "$c/module/priority-band/module.test.ts"
cp "$work/14.listing" "$c/module/step/module.test.ts"
cp "$c/service/priority-band.service.ts" "$c/module/priority-band/priority-band.resource.ts"
cp "$c/service/step.service.ts" "$c/module/step/step.resource.ts"
apply 07
cp "$work/15.listing" "$c/service/priority-band.service.ts"
cp "$work/16.listing" "$c/service/step.service.ts"
module_files 17 priority-band
module_files 21 step
apply 08
apply 09
apply 10
test "$(ls "$c/module/priority-band" | wc -l)" -eq 6
test "$(ls "$c/module/step" | wc -l)" -eq 6
same_as "$s2"
# Slice 3
mkdir -p "$c/module/project" "$c/module/directory"
cp "$work/25.listing" "$c/module/project/module.test.ts"
cp "$work/26.listing" "$c/module/directory/module.test.ts"
cp "$c/service/project.service.ts" "$c/module/project/project.resource.ts"
cp "$c/service/directory.service.ts" "$c/module/directory/directory.resource.ts"
apply 11
cp "$work/27.listing" "$c/service/project.service.ts"
cp "$work/28.listing" "$c/service/directory.service.ts"
module_files 29 project
module_files 33 directory
apply 12
apply 13
apply 14
test "$(ls "$c/module/project" | wc -l)" -eq 6
test "$(ls "$c/module/directory" | wc -l)" -eq 6
same_as "$s3"
# Slice 4
for n in $(seq 15 35); do apply "$(printf %02d "$n")"; done
same_as "$s4"
cd "$repo"
git worktree remove --force "$wt"
echo "all 35 diffs applied in slice order; every slice tree equals its rehearsal commit"
```

Output:

```text
diffs=35 listings=36
applied 01
applied 02
applied 03
applied 04
applied 05
applied 06
tree equals a081b59f
applied 07
applied 08
applied 09
applied 10
tree equals 98c986b0
applied 11
applied 12
applied 13
applied 14
tree equals 576f8c84
applied 15
applied 16
applied 17
applied 18
applied 19
applied 20
applied 21
applied 22
applied 23
applied 24
applied 25
applied 26
applied 27
applied 28
applied 29
applied 30
applied 31
applied 32
applied 33
applied 34
applied 35
tree equals 7661c212
all 35 diffs applied in slice order; every slice tree equals its rehearsal commit
```

The rehearsal commits are throwaway: slice 1 `a081b59f`, slice 2 `98c986b0`, slice 3 `576f8c84`,
slice 4 `7661c212`, on branch `rehearse/040-6-e7-per-admission-resources` above `c1770237` (not
pushed; kept only as the comparison target of the script above). None of them touches `verify.md`,
which only the executor writes. Their subjects are rehearsal labels; the planner commits every
slice with section 7's subject, and only the trees are compared. Lefthook ran on all four.

## 16. Deferred: label agreement

[Packet I](040-6-i-label-agreement.md) later implemented the check.

## 17. Batch-6 addendum, point by point

| #   | Point                                | Where this packet meets it                                                                                                                                                                    |
| --- | ------------------------------------ | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 1   | Fixture reproduces the failure first | §6 rows 1-2, 26-27, 45-46 (module reds), 3, 28, 47 (bundle reds), 4 (the clock scan broken by the move itself), 63-80 and 82 (registration and pin reds), all on code the slice has not fixed |
| 2   | Test code passes typecheck and lint  | `wbs-core` and `wbs-be-01` lint and typecheck on each rehearsed slice; row 44 is the typecheck failure a first draft hit; lefthook passed on all four rehearsal commits                       |
| 3   | Commit-safe hand-over counts         | §12, scoped to each slice's `$base`                                                                                                                                                           |
| 4   | Commands can show failure            | §7 status wrapper; `if count=$(grep -cF …)` form for every bundle grep                                                                                                                        |
| 5   | Tests reading `HEAD`                 | §7 slice 4 preamble: slices 1-3 are committed before the pilot suite runs, and the README blocks arrive only through `pilotPaths`                                                             |
| 6   | Sandbox facts                        | §7 slice 1 step 10 (service-kinds is planner-only); `app.routes.test.ts` excluded; §8                                                                                                         |
| 7   | Known race                           | §8                                                                                                                                                                                            |
| 8   | Names                                | `module.application.<name>` for six library modules; labels `application.<name>`; Twilight Burokrat                                                                                           |
| 9   | Packet form, public repo             | one planner commit per slice; no private absolute path outside the launcher lines                                                                                                             |
| 10  | Pins                                 | no `bun.lock`, `package.json` or library version change; `di-bag` stays 0.4.0                                                                                                                 |
| 11  | `\|\| test $? -eq 1` after pipelines | not used; single-command `if … then … else status=$?` form only                                                                                                                               |
| 12  | Planner chains stop                  | the planner commit helper is used as-is; no chained push                                                                                                                                      |
| 13  | Index every module file              | §10.30's six index diffs name every non-README file of each module; `check-indexes committed` reported them (§7 slice 4)                                                                      |
| 14  | Bun path vs filter                   | every focused run uses `./…` or `cd <project>`; lint and typecheck before baselines                                                                                                           |
| 15  | Interleaving property tests          | not triggered: no owner, queue, lock or retry logic is added; the per-scope property is a construction fact, proved by one memo fault per resource                                            |
| 16  | Model-based tests                    | not triggered                                                                                                                                                                                 |
| 17  | Seed earlier evidence                | no slice reads earlier evidence; no `--seed` (dispatch paragraph)                                                                                                                             |
| 18  | Symbol-based boundary checks         | §10.9 reuses the TypeChecker-based checker; rows 22-23 prove the new row is needed and what the move had removed                                                                              |
| 19  | ugrep exits 1 on missing file        | `test -f "$bundle"` precedes every `grep -cF` on a bundle                                                                                                                                     |
| 20  | Promise only what a check keeps      | 5.1 left unticked (Work item remains); K4 and K6 stated as read, not watched, except the one Calendar marker row; `check-indexes` called index validation; no compile red claimed (§6)        |
