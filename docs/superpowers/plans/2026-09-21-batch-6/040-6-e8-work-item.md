# 040.6 E8 — Work item as a per-admission resource module, and the tick of task 5.1

| Field      | Value                                                                                                                                                                             |
| ---------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Work item  | WBS 040.6, "Split the backend core's services into modules; each a sealed DI Bag module" — thirteenth packet                                                                      |
| Size class | M, in three slices                                                                                                                                                                |
| Slices     | 1 seals Work item as a module (moved resource and test, shim, clock-scan pin), 2 installs it per supplied scope in `servicesOver`, 3 registers it in the wiki pilot and ticks 5.1 |
| Implements | `openspec/changes/adopt-di-composition/tasks.md` task 5.1 (its seventh and last resource; ticked with a dated note), and task 7.5 for `module/work-item/`                         |
| Planned on | 2026-09-24; every slice rehearsed end to end and committed on a throwaway branch cut from `57557dcc5dd0d46d9f2963937131a97022007598`                                              |

**Dates.** Every `Proof:` comment and task note below carries the planner's rehearsal date,
2026-09-24. Write the date you actually observe (`date -u +%F`) when you add them; if it differs,
change only the date inside the lines you insert.

**You execute one slice and stop.** The end of your instructions names which. Each slice in section
7 opens with its own step 0: the preconditions that must hold **before** it edits anything, and the
baselines it compares against. Section 8 names the planner's checks.

**Dispatch.** The checkout the launcher clones from must contain this packet file
(`git ls-tree <checkout> -- docs/superpowers/plans/2026-09-21-batch-6/040-6-e8-work-item.md` must
print an entry) and its `legacy-root` exemption entry, and must descend from
`57557dcc5dd0d46d9f2963937131a97022007598`, packet E7's slice-4 commit. Every count below was
measured on `57557dcc`: the six E7 modules, their shims, E7's `compose.ts`, `index.ts`,
`kinds.json`, wiki rows and legacy pin (63, 281, `5864733c…`), E7's widened `clock.test.ts` and the
nineteenth sideways row are all in the tree this packet starts from. This packet edits none of E7's
files except by the named diffs to `compose.ts`, `compose.test.ts`, `index.ts`, `kinds.json`,
`clock.test.ts` and the three wiki files, each of which appends after E7's lines or rewrites the
Work item line alone. Slice 1:

```sh
/home/df/wd/puni/puni-plan/exec/run-executor.sh 040-6-e8-work-item 1 <packet-containing commit sha> --batch batch-6 --require-ancestor 57557dcc5dd0d46d9f2963937131a97022007598 --slice-note 'reviewed base <sha>' --preserve evidence
```

Slices 2 and 3 resume the clone the previous slice built:

```sh
/home/df/wd/puni/puni-plan/exec/run-executor.sh 040-6-e8-work-item 2 <the same sha> --batch batch-6 --resume --require-ancestor <slice 1 planner commit> --slice-note 'reviewed base <sha>' --preserve evidence
/home/df/wd/puni/puni-plan/exec/run-executor.sh 040-6-e8-work-item 3 <the same sha> --batch batch-6 --resume --require-ancestor <slice 2 planner commit> --slice-note 'reviewed base <sha>' --preserve evidence
```

The executor never runs `apps/wbs/be-01/src/app.routes.test.ts`: its `refuses framed GET and HEAD
bodies on the production health route` test binds a port through `Bun.serve`, which a sandbox
refuses with `EPERM: operation not permitted, listen` while the network is off. The be-01 unit
command below excludes that file and the planner runs it (section 8). Nothing else binds a port or
needs the network (`bun build` and the pilot suite's local `git clone` run offline), so **no slice
needs `--network`**. No slice reads an earlier attempt's evidence, only the committed tree, so **no
slice needs `--seed`**.

## 1. Goal and non-goals

**Goal.** Make `servicesOver(stores, shared)` install its last `new`-constructed resource, Work
item, through a sealed DI Bag module's installer, over the stores it is handed, on every call —
the seventh of task 5.1's seven resources, after which 5.1 is ticked. Work item gets the E7 shape
(a README, a contract, a labelled `module.ts`, a composition `check.ts`, the moved
`work-item.resource.ts` and its moved test):

| Module directory under `libs/wbs/application/core/src/module/` | Moved from `service/`                                                                   | Export      | Label                   |
| -------------------------------------------------------------- | --------------------------------------------------------------------------------------- | ----------- | ----------------------- |
| `work-item/`                                                   | `work-item.service.ts` (4598 lines), `work-item.service.test.ts` (2321 lines, 98 tests) | `workItems` | `application.work-item` |

Task 5.1's own negative — two admitted batches must not share staged stores — gets one more
`compose.test.ts` case: two `servicesOver` calls over two distinct memory sources, a create through
the first, and a tree read through the second that must list nothing. It is proved by memoizing
the Work item installation across calls and watching that case fail. Slice 3 registers the module
in the wiki content-review pilot through its frozen-revision predecessor.

**Non-goals.**

- No change to what Work item does. The moved body differs from its source only in import depth
  (10.2 is the exact diff); `servicesOver`'s argument values and `WritingServices`' shape are
  unchanged (the installer returns the same class).
- No importer is repointed. All 46 code files that name the old path keep it: the old path becomes
  a one-line `export *` shim, which preserves class identity (`testing/available-work-item-service.ts`
  keeps `extends WorkItemService` over the same class). Delivery's direct dependency (K2) stays, is
  recorded in `contract.ts` and is tracked under task 7.4.
- No domain moves (task 6.1): the moved file keeps importing `service/assumed-assignee.ts`,
  `compensating.ts`, `dependency.ts`, `numbered-work-item.ts` and `roll-up.ts` through deeper
  relative paths.
- No new sideways row: no row of `ports/sideways-type-boundaries.test.ts` names
  `work-item.service.ts` (section 3), so the move weakens none.
- No change to `service/service-boundaries.test.ts` (its list decides when a shim may go, task 7.1), to be-01's
  deep-import shim, or to any library version (`di-bag` stays 0.4.0). No frontend, gateway or MCP
  change.

## 2. Read first

| File                                                                                                                                                       | Why                                                                                          |
| ---------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------- |
| `AGENTS.md`, `LLM_README.md`                                                                                                                               | Rules R1 to R5.                                                                              |
| `docs/superpowers/plans/2026-09-21-batch-6/040-6-e7-per-admission-resources.md`                                                                            | The precedent this packet mirrors; its section 4 is this packet's scope.                     |
| `docs/superpowers/plans/2026-09-21-batch-4/040-6-backend-module-map.md` (the Work item row; "Delivery and composition hazards", the `servicesOver` bullet) | What the module exports and requires; why a singleton installation would leak staged stores. |
| `libs/wbs/application/core/src/module/project/`                                                                                                            | The resource module whose four files the new module mirrors.                                 |
| `libs/wbs/application/core/src/compose.ts` (`servicesOver`, lines 86-138 at `57557dcc`)                                                                    | The one installation site.                                                                   |
| `openspec/changes/adopt-di-composition/specs/di-composition/spec.md` ("Writing modules are installed per admitted scope")                                  | The requirement task 5.1 implements.                                                         |
| `docs/superpowers/plans/2026-09-19-batch-1/README.md`, "Standard blocks every packet uses" — "OpenSpec validation"                                         | The exact `jq -s -e` contract slice 3 uses.                                                  |

## 3. Verified facts

Every line was read, or the command run, in a private worktree of `57557dcc` on 2026-09-24.

| Fact                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                          | Evidence                                              |
| ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------- |
| `compose.ts:86` `servicesOver(stores, shared)` installs six resources through installers and builds `workItems: new WorkItemService({...})` (`:120-136`) with fifteen fields; `WritingServices = ReturnType<typeof servicesOver>` (`:140`). `compose.ts:35` is the only production `import { WorkItemService }` value import in core.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                         | Read.                                                 |
| `WorkItemServiceOptions` (`work-item.service.ts:788-856`) has **fifteen** required fields: twelve repository ports — `workItems: WorkItemStore`, `projects: ProjectStore`, `estimates: EstimateStore`, `actuals: ActualStore`, `measures: MeasureStore`, `progress: StepProgressStore`, `directory: DirectoryStore`, `capacity: CapacityStore`, `priorityBands: PriorityBandStore`, `dependencies: DependencyStore`, `subtrees: SubtreeStore`, `journal: CommandJournalStore` — and `broadcast: Broadcaster`, `scheduler: Scheduler`, `clock: Clock`. None is optional. Five field names (`workItems`, `projects`, `directory`, `capacity`, `priorityBands`) are also `WritingServices` keys, so the module takes every store under a `<name>Store` host key.                                                                                                                                                                                                                                                                                                                                                                                                                                                                 | Read.                                                 |
| The moved file's non-port imports are `@wbs/domain` and five `service/` support files (`assumed-assignee`, `compensating`, `dependency`, `numbered-work-item`, `roll-up`); it imports no other resource, so K4 and K6 hold by reading. It has no dynamic import, `import.meta` or file read.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                  | `grep -n "from '"`, `grep -n "import(\|import.meta"`. |
| `git grep -l "work-item.service'"` prints **52** files at `57557dcc` (53 once this packet is in the tree): 46 code files and six batch-6 packets. The 46: in core `compose.ts`, `index.ts`, `http/project.routes.ts`, `http/work-item.routes.ts`, `module/plan-import/plan-import.feature.ts` (type), `module/saved-plans/saved-plan-schedule.ts:14` (values `NO_DEADLINES`, `slicesOf`), `service/plan-commands.ts`, `testing/available-work-item-service.ts` (`extends WorkItemService`), `testing/harness.ts`, the moved test itself, `service/service-boundaries.test.ts` (a lint list) and eight core `service/*.test.ts`; `libs/wbs/adapters/store-sqlite/src/assignment-scope.db.test.ts`; in be-01 `app.ts`, the deep-import shim `service/work-item.service.ts`, `testing/available-work-item-service.ts`, `tools/capture-capacity-oracle.ts` and 22 tests, one of them `service/clock.test.ts`, which names the path as a string. **Every import resolves through the shim** (`export *` re-exports the class binding itself); the one string pin is repointed (row 3): the rehearsed slice 1 keeps core at `C + 5`, be-01 unit at `E`, and lint and typecheck of both projects at exit 0 with no importer touched. | `git grep`; rehearsed.                                |
| Direct constructions (`new WorkItemService(` / `new AvailableWorkItemService(`): `compose.ts`, `testing/harness.ts`, the moved test (3), `store-sqlite/src/write-coordinator.db.test.ts`, be-01 `tools/capture-capacity-oracle.ts` and 20 be-01 test files (38 sites; 45 in all). All keep constructing the class directly; none needs the module.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                            | `git grep -n`.                                        |
| **`compose.test.ts`'s private reads.** `runtimeOf` (`compose.test.ts:125-139`) casts `services.workItems` to read the private `clock` field and `opts.scheduler`, `opts.broadcast`. The installer builds `new WorkItemService(workItemOptions)`, whose `opts` is the module's options object and whose `clock` is `opts.clock`, so `runtimeOf` itself needs **no edit**. Its one caller, `shares runtime identities while creating a fresh scope, collector and graph per batch` (`:362-365`), compares the three fields with `toEqual`, which proves member equality, not the identity its title names: a structurally equal copy `{ ...scheduler }` handed from the module's factory passed it (row 16). Slice 2 is the change that routes these three values through DI Bag factories, so it rewrites that assertion as per-field `toBe` (10.8), green on the unchanged tree and red on the same copy (row 15).                                                                                                                                                                                                                                                                                                            | Read; rehearsed.                                      |
| **The move breaks one check loudly.** `apps/wbs/be-01/src/service/clock.test.ts:114-127` pins `coreWorkItems` at `libs/wbs/application/core/src/service/work-item.service.ts` and asserts `export class WorkItemService`; the shim does not contain it (row 3). E7's module scan (`serviceFolders`, `:46-51`) already reads `module/work-item/`, so after the repoint both shape checks see the moved file (row 11).                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                          | Rehearsed.                                            |
| No row of `ports/sideways-type-boundaries.test.ts` names `work-item.service.ts` or any path this packet moves (`grep -n work-item` prints nothing), so the move silently weakens no identity row (E7 section 13's first finding, checked).                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                    | `grep`.                                               |
| **Frozen-revision predecessor:** `git ls-tree 7851161bf96312750d07b933ca5d42b75ce575c7 -- libs/core/src/service/work-item.service.ts` prints `100644 blob 29ab341f9befec90944900d13f9c9c823d06de95`. The moved test's predecessor `work-item.service.test.ts` also existed then (`5d25e3880c70c401fc7e156d93965263af6b90f4`) and, as for Calendar marker in E7, gets no baseline entry.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                       | `git ls-tree`.                                        |
| `kinds.json` has `K=93` entries; `libs/wbs/application/core/src/service/work-item.service.ts` is the `resource` row at line 439, rewritten in place to `support`; the count stays 93. `work-item.resource.ts` declares its kind by suffix.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                    | `python3`; `grep -n`.                                 |
| The wiki pilot holds `M=18` modules and `B=18` boundaries; `module.application.work-item` sorts between `module.application.use-cases` and `module.archive.bounded-replay-sweep`; its README sorts after `module/step/README.md` in `pilotPaths`. The pilot suite is `21` tests, `0` failures, `305` `expect()` calls (300 s); the legacy pin is `63`/`281`/`5864733c…`. `check.core.test` already exists.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                    | `python3`; rehearsed.                                 |
| Baselines at `57557dcc`, taken after `wbs-core`/`wbs-be-01` lint and typecheck (exit 0): core `bun test src` `613` over 66 files; be-01 unit set (without `*.db.test.ts` and `app.routes.test.ts`) `520` over 49; `compose.test.ts` `15` tests; `work-item.service.test.ts` `98`; OpenSpec `114` passed.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                      | Rehearsed.                                            |

## 4. Why three slices

E7's slices changed 19-23 paths each. Here slice 1 is 13 paths (seven new files, five modified, one
deleted) but the heaviest per path: a 4598-line move, a 2321-line moved test, a fifteen-key module
and its five negatives, and the clock pin the move itself breaks. Slice 2 is the composition change
alone (three paths) with the per-scope negative and the runtime-identity observation, so a
`compose.ts` refusal cannot strand a half-sealed module. Slice 3 is registration (seven paths),
whose pilot suite alone takes about five minutes twice.

## 5. File plan

Every path is under `libs/wbs/application/core/src/` unless it starts with `apps/`, `docs/`,
`openspec/` or `tools/`.

| Path                                                                                                        | Slice   | Action                                                                     |
| ----------------------------------------------------------------------------------------------------------- | ------- | -------------------------------------------------------------------------- |
| `module/work-item/module.test.ts`                                                                           | 1       | create **first**, for the red (10.1)                                       |
| `module/work-item/work-item.resource.ts`                                                                    | 1       | `cp` from `service/work-item.service.ts`, then 10.2's import diff          |
| `module/work-item/work-item.resource.test.ts`                                                               | 1       | **`mv`** from `service/work-item.service.test.ts`, then 10.2's import diff |
| `service/work-item.service.ts`                                                                              | 1       | content replaced by the shim of 10.3                                       |
| `module/work-item/{contract,module,check}.ts`, `README.md`                                                  | 1, 3    | create (10.4); slice 3 adds the index block and "Wiki registration"        |
| `index.ts`, `docs/code-organization/kinds.json`, `apps/wbs/be-01/src/service/clock.test.ts`                 | 1       | 10.5, then the Proofs of 10.6                                              |
| `compose.ts`                                                                                                | 2       | 10.7                                                                       |
| `compose.test.ts`                                                                                           | 2       | the per-scope case (10.8), then its Proof (10.9)                           |
| `docs/wiki-policy/modules.json`, `policy.json`; `apps/wiki/cli/src/policy/pilot-policy.test.ts`; the README | 3       | three diffs, in order (10.10-10.12)                                        |
| `tools/tool-devsync/src/repo-namespacing-handoff.test.ts`                                                   | 3       | legacy re-pin (10.13, 10.14)                                               |
| `openspec/changes/adopt-di-composition/tasks.md`                                                            | 3       | 5.1 ticked with its dated note, 7.5 extended (10.15)                       |
| `openspec/changes/adopt-di-composition/verify.md`                                                           | 1, 2, 3 | each slice appends its own observations                                    |

**Directory contents.** `module/work-item/` holds **seven** files: `README.md`, `check.ts`,
`contract.ts`, `module.test.ts`, `module.ts`, `work-item.resource.test.ts`, `work-item.resource.ts`.
Slice 3's index block names every file but the README.

**Neighbours.** E7 owns the six other resource modules, their shims and rows, the nineteenth
sideways row and the legacy pin's last Proof; this packet appends after each and edits none of their
lines. `tasks.md` has been touched by every 040.6 packet; this packet's edits are to 5.1 and to 7.5's
running note. Section 12's hand-over lists are scoped to each slice's own `base`.

## 6. Rehearsed observations

Every row was produced on the throwaway branch in a private worktree of `57557dcc`, against the
exact listings of section 10, and restored with `cp` + `cmp` before the next. Rows marked
**evidence** are the planner's measurements behind a decision; the executor does not repeat them.

**The five sealed-module faults** (rows 6-10), as in E7:

```text
tuple     module.ts: .buildModule(['workItems'], { label: WORK_ITEM_LABEL })
          -> .buildModule(['workItems', 'workItemOptions'], { label: WORK_ITEM_LABEL })
label     module.ts: .buildModule(['workItems'], { label: WORK_ITEM_LABEL })  ->  .buildModule(['workItems'])
edge      module.ts, the object the workItemOptions factory returns: the line `        broadcast,`
          directly after `        journal: journalStore,`
          -> `        broadcast: { ...broadcast, publish: () => Promise.resolve() },`
bag       check.ts:  return { workItems: bag.resolve('workItems') };
          -> const exposed = { workItems: bag.resolve('workItems'), bag };
             return exposed;
resolver  check.ts:  return { workItems: bag.resolve('workItems') };
          -> return { workItems: Object.assign(bag.resolve('workItems'), { resolve: bag.resolve.bind(bag) }) };
```

`module.ts` contains `        broadcast,` twice (the parameter list and the returned object); the
edge fault edits only the one directly after `        journal: journalStore,`. **Replace** that
line; do not add a second `broadcast` key beside it: a later shorthand `broadcast,` wins in the
object literal and the named test stays green (observed in review: `5 pass`).

**The per-scope fault** (row 14). In `compose.ts`, insert one line and a blank line immediately
before `export interface ServicesOverOptions {`, and wrap the Work item installer call:

```text
let reusedWorkItem: ReturnType<typeof installWorkItem> | undefined;

    workItems: installWorkItem({            ->  workItems: (reusedWorkItem ??= installWorkItem({
    }).workItems,                           ->  })).workItems,
```

**The runtime fault** (row 15). In `module.ts`, in the returned object, the line
`        scheduler,` directly before `        clock,` / `      }),` (the returned object's, not the
parameter list's, which is followed by `        clock,` / `      }: {`) is **replaced** by
`        scheduler: { ...scheduler },`.

| #   | Where                                                              | Fault injected                                                                                                                      | Test that observed it                                                                                    | Literal fragment observed                                                                                                                                                                                                       |
| --- | ------------------------------------------------------------------ | ----------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 1   | slice 1 red, unchanged tree                                        | none; `check.ts` does not exist                                                                                                     | `module/work-item/module.test.ts`                                                                        | `error: Cannot find module './check'` — `0 pass`, `1 fail`, `1 error`                                                                                                                                                           |
| 2   | slice 1 step 0, unchanged `compose.ts`                             | none                                                                                                                                | `bun build libs/wbs/application/core/src/compose.ts --target=bun`, then `grep -cF application.work-item` | build exit 0; `application.work-item count=0 (grep exit 1)`                                                                                                                                                                     |
| 3   | slice 1, after 10.3's shim                                         | none; the move itself                                                                                                               | `apps/wbs/be-01/src/service/clock.test.ts`                                                               | `is reading real service sources, not an empty list` fails: `Expected to contain: "export class WorkItemService"`, `Received:` the shim's text; `3 pass`, `1 fail`                                                              |
| 4   | slice 1 green                                                      | none                                                                                                                                | `bun test ./libs/wbs/application/core/src/module/work-item/`                                             | `103 pass`, `0 fail`, `225 expect() calls`, 2 files                                                                                                                                                                             |
| 5   | slice 1, after 10.5                                                | none                                                                                                                                | `clock.test.ts`                                                                                          | `4 pass`, `0 fail`                                                                                                                                                                                                              |
| 6   | `module.ts`                                                        | tuple                                                                                                                               | the private-binding test and the two label tests                                                         | `Received function did not throw`; `Expected to contain: "application.work-item/workItemOptions"`; message `DI_BAG_MISSING_DEPENDENCY: Cannot resolve "workItemOptions"`; `2 pass`, `3 fail`                                    |
| 7   | `module.ts`                                                        | label                                                                                                                               | `labels its private bindings with the module name`, `names itself when a host omits a requirement`       | `3 pass`, `2 fail`; the private-binding test stays green                                                                                                                                                                        |
| 8   | `module.ts`, the `workItemOptions` factory's return                | edge                                                                                                                                | `announces a created work item through the broadcaster installWorkItem wires`                            | `- [ [ "Scope", ], ]` / `+ []`; `4 pass`, `1 fail`                                                                                                                                                                              |
| 9   | `check.ts`                                                         | bag                                                                                                                                 | `exposes only the contract exports from its installer`, first assertion                                  | received keys add `"bag"` (`Expected - 0`, `Received + 1`); `4 pass`, `1 fail`; `wbs-core:typecheck` exit 0                                                                                                                     |
| 10  | `check.ts`                                                         | resolver                                                                                                                            | the same test, second assertion                                                                          | `Expected: true`, `Received: false`; `4 pass`, `1 fail`; typecheck exit 0                                                                                                                                                       |
| 11  | `module/work-item/work-item.resource.ts`, `WorkItemServiceOptions` | `  now?: () => number;` inserted after its last field `  clock: Clock;` (line 859, the only line that is exactly `  clock: Clock;`) | `clock.test.ts` › `is the only clock a service that stamps a write reads`                                | `+   "libs/wbs/application/core/src/module/work-item/work-item.resource.ts",`; `3 pass`, `1 fail`                                                                                                                               |
| 12  | slice 2, after 10.7                                                | `servicesOver` installs Work item                                                                                                   | row 2's build and grep                                                                                   | `count=1`                                                                                                                                                                                                                       |
| 13  | slice 2, after 10.8                                                | none                                                                                                                                | `bun test ./libs/wbs/application/core/src/compose.test.ts`                                               | `16 pass`, `0 fail`                                                                                                                                                                                                             |
| 14  | `compose.ts`                                                       | the per-scope fault                                                                                                                 | `-t "installs Work item per supplied scope"`                                                             | `-   "workItems": [],` and, in the received tree's `workItems`, `"name": "Scope",`; `0 pass`, `15 filtered out`, `1 fail`; typecheck exit 0                                                                                     |
| 15  | `module.ts`, the `workItemOptions` factory's return, after 10.8    | the runtime fault                                                                                                                   | `-t "shares runtime identities"`                                                                         | `error: expect(received).toBe(expected)` … `Received: serializes to the same string`; `0 pass`, `15 filtered out`, `1 fail`; typecheck exit 0                                                                                   |
| 16  | **evidence**: row 15 before 10.8, on the `toEqual` assertion       | the runtime fault                                                                                                                   | same test                                                                                                | `1 pass`, `0 fail` — the false green 10.8 closes                                                                                                                                                                                |
| 17  | **evidence**: row 14 on the whole file                             | the per-scope fault                                                                                                                 | the whole `compose.test.ts`                                                                              | `11 pass`, `5 fail`: the memo also breaks four `composeServices` cases, which is why the row is run with `-t`                                                                                                                   |
| 18  | slice 3, row diff alone                                            | `modules.json` row                                                                                                                  | `pins exact pre-index tuples and passes observe lint from external trust`                                | `pilot-policy.test.ts:383` `Expected: 18`, `Received: 19`; `0 pass`, `1 fail`                                                                                                                                                   |
| 19  | slice 3, row and boundary                                          | `policy.json` boundary                                                                                                              | the same test                                                                                            | `pilot-policy.test.ts:420` `Expected: true`, `Received: false`; `0 pass`, `1 fail`                                                                                                                                              |
| 20  | slice 3, all three                                                 | index                                                                                                                               | the same test                                                                                            | `1 pass`, `0 fail`                                                                                                                                                                                                              |
| 21  | slice 3 green                                                      | registered                                                                                                                          | the whole `pilot-policy.test.ts`                                                                         | `21 pass`, `0 fail`, `306 expect() calls` (baseline `21`/`0`/`305`: one more per-boundary assertion)                                                                                                                            |
| 22  | slice 3, legacy pin unchanged, after registration                  | none                                                                                                                                | `every legacy source occurrence and relevant text family is pinned`                                      | `historical policy selector or baseline` `63` → `65`, `occurrences` `281` → `283`, digest `5864733c…` → `0d78b5794663e2bd708b6d307ba2643d33a414d717771b682392445958fe4e07`; `Expected - 3` / `Received + 3`; `0 pass`, `1 fail` |
| 23  | slice 3, after 10.13                                               | none                                                                                                                                | the same test                                                                                            | `1 pass`                                                                                                                                                                                                                        |

Each module assertion has its own mutation: tuple and label are independent (the label fault leaves
the private-binding test green); bag and resolver split the installer test's two assertions; the
edge breaks the one wire the module test drives end to end (create → journal → tree → scheduler →
broadcast). The other fourteen wires are held by the type checker — each store port is a distinct
interface, so a swapped store does not compile — and by row 15, through the rewritten identity
assertion, for the scheduler (the same assertion holds the clock and the broadcaster).

**No compile red, on purpose.** No slice changes a type anyone else sees: the installer returns the
class `servicesOver` used to construct, so `WritingServices` is unchanged. The installation red is
row 2: the `compose.ts` bundle contains no `application.work-item` until `servicesOver` calls the
installer. The per-scope case is green on unchanged code, because `new` already builds per call;
row 14 is what proves it can fail.

## 7. Slices

Run every test with `env -u CLAUDECODE -u CLAUDE_CODE_ENTRYPOINT -u AGENT` and prefix Nx with
`NX_DAEMON=false`. Keep exit statuses with
`if cmd >"$log" 2>&1; then status=0; else status=$?; fi; printf 'exit=%s\n' "$status" >>"$log"`;
never read a status through `tee`, never `|| true`. Start lint, typecheck and format targets the
same way and poll their logs (preamble rule 19). Scratch lives only under `"$TMPDIR"`, faults and
failing output under `"$TMPDIR/evidence"`; `verify.md` cites basenames only. You never run
`git add`, `git commit`, `git mv` or any other command that changes Git state: moves are `cp` and
`mv`, and the planner stages them. A fault is injected by editing the file, observed, then restored
with `cp` from a `"$TMPDIR"` copy and proved with `cmp`; save each fault as a patch
(`diff -u "$TMPDIR/<copy>" <file>` while it is in place, with the README's
`if diff …; then …; else test $? -eq 1; fi` form, since the module files are untracked) and its
failing output beside it. Every step 0 opens with `base=$(git rev-parse HEAD)` and an empty-status
check; every count compared (`K`, `C`, `F`, `E`, `EF`, `M`, `B`, `T`, `TF`, `P`, `N`) is assigned
in the slice that compares it, and the same names mean the same commands in every slice.

Apply the numbered patch from section 10 under `set -e`, running `git apply --check <file>` and then `git apply <file>`. After
appending to `verify.md`, run `GSETTINGS_BACKEND=memory bunx prettier --write openspec/changes/adopt-di-composition/verify.md`
before the format check.

**The shared baseline block.** Slices 1 and 2 record their baselines with this block, `<n>` their
slice number. The lint and typecheck run first on purpose (addendum 14).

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
label=application.work-item
if count=$(grep -cF "$label" "$bundle"); then echo "$label count=$count"; else status=$?; test "$status" -eq 1; echo "$label count=0 (grep exit 1)"; fi
```

Expect `exit=0` in all four logs. Call the core pass count `C` and file count `F`, and the be-01
unit pass count `E` and file count `EF` (`app.routes.test.ts`'s six tests are the planner's). Expect
`count=0 (grep exit 1)` in both slices (the label enters the bundle only in slice 2 step 2). Slice
2's green bundle reruns the same build with `-green` in place of `-red` in both file names and
expects `count=1`.

### Slice 1 — Seal Work item as a DI Bag resource module

**Step 0.**

```sh
set -euo pipefail
base=$(git rev-parse HEAD); echo "base=$base"
test -z "$(git status --porcelain --untracked-files=all)" && echo "gate: clean tree"
test ! -e libs/wbs/application/core/src/module/work-item && echo "gate: module absent"
test -f libs/wbs/application/core/src/module/directory/module.ts && test -f libs/wbs/application/core/src/module/project/module.ts && echo "gate: E7 landed"
wc -l < libs/wbs/application/core/src/service/work-item.service.ts
wc -l < libs/wbs/application/core/src/service/work-item.service.test.ts
grep -cF "workItems: new WorkItemService({" libs/wbs/application/core/src/compose.ts
grep -cF "(file) => file.path === 'libs/wbs/application/core/src/service/work-item.service.ts'," apps/wbs/be-01/src/service/clock.test.ts
python3 -c "import json;print(len(json.load(open('docs/code-organization/kinds.json'))['entries']))"
```

Expect `base=…`, the three gate lines, `4598`, `2321`, `1`, `1`, then a number: call it `K`
(observed `93`). Then run the shared baseline block with `n=1` (observed `C=613` over `F=66`,
`E=520` over `EF=49`; row 2). This slice ends at `C + 5` over `F + 1` (one `module.test.ts` of five
tests; the moved resource test keeps its 98) and at `E` over `EF`.

**Steps — tests first, then the implementation, in this one slice.**

1. `mkdir -p libs/wbs/application/core/src/module/work-item`, create `module.test.ts` from 10.1
   verbatim, and run `bun test ./libs/wbs/application/core/src/module/work-item/module.test.ts`.
   Expect row 1. Save the log. This red is evidence, not a commit.
2. Move the code. From the repository root:

```sh
set -euo pipefail
c=libs/wbs/application/core/src
cp "$c/service/work-item.service.ts" "$c/module/work-item/work-item.resource.ts"
mv "$c/service/work-item.service.test.ts" "$c/module/work-item/work-item.resource.test.ts"
```

Then apply 10.2's diff (import lines only, two files), and replace `service/work-item.service.ts`'s
content with 10.3's shim. The `mv` is an **authorised deletion** of the old test path: its 98 tests
must exist at exactly one path, and no file imports a test. Now run
`bun test ./apps/wbs/be-01/src/service/clock.test.ts` and expect row 3's red: the move itself
removes `export class WorkItemService` from the path that test pins. Save it.

3. Create `contract.ts`, `module.ts`, `check.ts` and `README.md` in `module/work-item/` from 10.4
   verbatim (no `Proof:` comments; no `module-index` block yet — slice 3 adds it). Run
   `bun test ./libs/wbs/application/core/src/module/work-item/` → row 4.
4. Apply 10.5's diff (`index.ts` gains two export lines; the `kinds.json` row rewritten in place;
   `clock.test.ts`'s `coreWorkItems` names the moved file) and rerun `clock.test.ts` → row 5. Do
   **not** touch `compose.ts`: the installation is slice 2's.
5. `wbs-core` and `wbs-be-01` lint and typecheck, under the status wrapper → exit 0. Only rule-17
   diagnostics (`simple-import-sort/*`, `prettier/prettier`) may be fixed with `bunx eslint --fix`
   on files this slice owns; anything else is a stop.
6. The negatives of section 6, **one at a time, each restored and `cmp`-proved before the next**:
   rows 6-10 against `bun test ./libs/wbs/application/core/src/module/work-item/module.test.ts`;
   row 11 against `clock.test.ts`. For rows 9 and 10 also run `wbs-core:typecheck` on the mutated
   tree and record its exit 0.
7. Only now apply 10.6's diff: the Proof comments in `module.ts`, `check.ts` and `clock.test.ts`.
   Change the date only if yours differs, and change a fragment only if what you saw differs (then
   record the difference).
8. Planner-only, and why: `tools/tool-devsync/src/service-kinds.test.ts` compares `kinds.json` to
   `git ls-files`, which the planner's staging settles. Run this filesystem substitute instead and
   expect `93 []` (`K` unchanged, no row naming a missing file):

```sh
python3 -c "import json,os;e=json.load(open('docs/code-organization/kinds.json'))['entries'];print(len(e),[x['path'] for x in e if not os.path.isfile(x['path'])])"
```

9. Closing checks, each under the status wrapper: `(cd libs/wbs/application/core && bun test src)`
   → exit 0, `C + 5` over `F + 1` (observed `618` over 67); the be-01 unit command → `E` over `EF`
   (observed `520` over 49); `wbs-core` and `wbs-be-01` lint and typecheck → exit 0;
   `test "$(ls libs/wbs/application/core/src/module/work-item | wc -l)" -eq 7`;
   `GSETTINGS_BACKEND=memory bunx nx format:check --all` → exit 0.
10. Append to `openspec/changes/adopt-di-composition/verify.md` a `### Work item, Slice 1 — <date>`
    section: `base`, `K`, `C`/`F`, `E`/`EF`, rows 1-5, every fault of rows 6-11 with its fragment
    and evidence basenames, the step-8 substitute, and one line: "46 code files still name
    `service/work-item.service.ts` and resolve through the shim; delivery, Plan commands, Plan
    import and Saved plans still name `WorkItemService` or its values directly (K2), tracked under
    7.4". Prettier on it, then rerun the format check.
11. Hand-over: section 12's slice-1 modified and deleted paths must equal
    `git diff --name-only "$base"`, and its new paths `git ls-files --others --exclude-standard`.

Planner commit: `refactor(core): seal Work item as a per-admission resource module`. The planner
stages with `git add -A` over exactly section 12's paths; Git's rename detection reports
`work-item.resource.test.ts` as a rename. The planner then runs `tool-devsync:test` whole on the
commit (section 8).

### Slice 2 — Install Work item per supplied scope inside `servicesOver`

**Step 0.**

```sh
set -euo pipefail
base=$(git rev-parse HEAD); echo "base=$base"
test -z "$(git status --porcelain --untracked-files=all)" && echo "gate: clean tree"
test -f libs/wbs/application/core/src/module/work-item/check.ts && echo "gate: slice 1 landed"
grep -cF "workItems: new WorkItemService({" libs/wbs/application/core/src/compose.ts
grep -cF "import { WorkItemService } from './service/work-item.service';" libs/wbs/application/core/src/compose.ts
grep -cF 'test("installs' libs/wbs/application/core/src/compose.test.ts
python3 -c "import json;print(len(json.load(open('docs/code-organization/kinds.json'))['entries']))"
```

Expect `base=…`, the two gate lines, `1`, `1`, `6`, then `K` (observed `93`). Run the shared
baseline block with `n=2` (observed `C=618` over `F=67`, `E=520` over `EF=49`; `count=0`, row 2).
This slice ends at `C + 1` over `F` and at `E` over `EF`.

1. Run `bun test ./libs/wbs/application/core/src/compose.test.ts` → `15 pass`, `0 fail`. Save it.
2. Apply 10.7's diff (`compose.ts` imports `installWorkItem`, drops the `WorkItemService` value
   import, and installs Work item through the installer). Rerun the bundle of the shared block with
   `-green` names → `count=1` (row 12).
3. Apply 10.8's diff (one `compose.test.ts` case, and `shares runtime identities while creating a
fresh scope, collector and graph per batch`'s `toEqual` over `graphs.map(runtimeOf)` rewritten
   as per-field `toBe`; `runtimeOf` itself is unchanged). Rerun `compose.test.ts` → row 13
   (`16 pass`, `0 fail`).
4. `wbs-core` and `wbs-be-01` lint and typecheck → exit 0; rule-17 fixes only.
5. The negatives, one at a time, each restored and `cmp`-proved: row 14 against
   `bun test ./libs/wbs/application/core/src/compose.test.ts -t "installs Work item per supplied scope"`
   (run with `-t`: row 17 shows why), and row 15 against
   `bun test ./libs/wbs/application/core/src/compose.test.ts -t "shares runtime identities"`. For
   both also run `wbs-core:typecheck` on the mutated tree and record its exit 0. Rows 16 and 17 are
   not required.
6. Only now apply 10.9's diff (the two Proof comments: the new case's and the rewritten identity
   assertion's).
7. The step-8 substitute of slice 1 → `93 []`.
8. Closing checks, each under the status wrapper: core → `C + 1` over `F` (observed `619` over
   67); be-01 unit → `E` over `EF`; `wbs-core` and `wbs-be-01` lint and typecheck → exit 0;
   `grep -cF "new WorkItemService(" libs/wbs/application/core/src/compose.ts` prints `0` with exit 1
   (use the `if count=$(grep …)` form of the shared block); the format check → exit 0.
9. Append `### Work item installation, Slice 2 — <date>` to `verify.md`: `base`, `K`, `C`/`F`,
   `E`/`EF`, the red and green bundle counts, rows 13-15 with fragments and evidence basenames,
   and the line: "`shares runtime identities while creating a fresh scope, collector and graph per
batch` now asserts the installed Work item's clock, scheduler and broadcaster by identity
   (`toBe`), watched failing on a structurally equal scheduler copy; no `servicesOver` resource is
   constructed with `new`".
   Prettier on it, then the format check.
10. Hand-over as in slice 1, against section 12's slice-2 lists.

Planner commit: `refactor(core): install Work item per supplied scope inside servicesOver`. The
planner then runs `tool-devsync:test`, whole `wbs-be-01:test` and the portable build (section 8).

### Slice 3 — Register Work item in the wiki content-review pilot and tick task 5.1

**Step 0.**

```sh
set -euo pipefail
base=$(git rev-parse HEAD); echo "base=$base"
test -z "$(git status --porcelain --untracked-files=all)" && echo "gate: clean tree"
git log -1 --format=%H -- libs/wbs/application/core/src/compose.ts
python3 -c "import json;print(len(json.load(open('docs/wiki-policy/modules.json'))['modules']))"
python3 -c "import json;print(len(json.load(open('docs/wiki-policy/policy.json'))['boundaries']))"
git ls-tree 7851161bf96312750d07b933ca5d42b75ce575c7 -- libs/core/src/service/work-item.service.ts
```

Expect `base=…`, the gate, a commit hash (slice 2's), `M` and `B` (observed `18` and `18`), then
exactly `100644 blob 29ab341f9befec90944900d13f9c9c823d06de95	libs/core/src/service/work-item.service.ts`.
If that line is missing or differs, stop. Then, before any edit, each under the status wrapper:

```sh
NX_DAEMON=false bunx nx run-many -t typecheck -p tool-devsync,twilight-burokrat --skip-nx-cache
NX_DAEMON=false bunx nx run twilight-burokrat:lint:source --skip-nx-cache
NX_DAEMON=false bunx nx run tool-devsync:lint --skip-nx-cache
(cd apps/wiki/cli && TOOL_WIKI_TRUSTED_NODE_MODULES=$PWD/../../../node_modules timeout 900 env -u CLAUDECODE -u CLAUDE_CODE_ENTRYPOINT -u AGENT bun test --preload ../../../tools/test/scratch/preload.ts src/policy/pilot-policy.test.ts)
env -u CLAUDECODE -u CLAUDE_CODE_ENTRYPOINT -u AGENT bun test ./tools/tool-devsync/src/repo-namespacing-handoff.test.ts -t "every legacy source occurrence"
```

Expect exit 0 for all. Call the pilot file's tests, failures and `expect()` calls `T`, `TF`, `P`
(observed `21`, `0`, `305`; the run takes about 300 seconds). The legacy pin passes (`1 pass`). Run
the OpenSpec validation standard block and call `passed` `N` (observed `114`).

**Registration, in the order it must be observed.** The pilot suite clones committed `HEAD` and
overlays only `pilotPaths` from the working tree (`pilot-policy.test.ts:30-57`); slices 1 and 2 are
committed, so the module's files are in `HEAD`, and its README there has no `module-index` block
yet. The filtered command is

```sh
(cd apps/wiki/cli && TOOL_WIKI_TRUSTED_NODE_MODULES=$PWD/../../../node_modules timeout 900 env -u CLAUDECODE -u CLAUDE_CODE_ENTRYPOINT -u AGENT bun test --preload ../../../tools/test/scratch/preload.ts src/policy/pilot-policy.test.ts -t "pins exact pre-index tuples")
```

(about 35 seconds).

1. Apply 10.10 (`modules.json`: one row, sorted). Run the filtered command → the PARITY red, row 18
   (`Expected: 18`, `Received: 19`). Save it.
2. Apply 10.11 (`policy.json`: one boundary appended last). Rerun → the DISCOVERED-INDEX red,
   row 19 (`Expected: true`, `Received: false`). Save it.
3. Apply 10.12 (the `pilotPaths` entry, sorted, and the README gaining its `module-index` block,
   the `check.core.test` sentence and "Wiki registration"). Rerun → row 20 (`1 pass`). Save it.
4. Rerun the **whole** pilot file → row 21: `T` tests, `TF` failures, `P + 1` assertions. The
   prose-refusal pin does not move.
5. Rerun the legacy-pin test **with the pin unchanged** → red (row 22). Save it. Only then apply
   10.13 (the numbers), rerun → `1 pass` (row 23), and then apply 10.14 (the Proof comment). No
   other pinned literal in that file may move; if one does, stop. If the observed digest differs
   from row 22's, stop: the tree differs from the rehearsal.
6. Apply 10.15 (`tasks.md`: 5.1 **ticked** with its dated note; 7.5's running note extended).
7. Rerun step 0's run-many typecheck, `twilight-burokrat:lint:source` and `tool-devsync:lint` →
   exit 0; rerun the legacy-pin test alone → `1 pass`. Do **not** run
   `repo-namespacing-handoff.test.ts` whole: its `production index checker resolves current
Markdown links` test spawns `check-indexes working`, which writes Git objects, so the whole file
   is planner-only (section 8). The OpenSpec block → `passed` `N`, `failed` `0`.
8. Append `### Work item registration, Slice 3 — <date>` to `verify.md`: `base`, `M`, `B`, the
   frozen tuple, rows 18-20 with evidence basenames, `T`/`TF`/`P` before and after, rows 22 and 23,
   the three checks, `N`. Prettier on it, then `GSETTINGS_BACKEND=memory bunx nx format:check --all`
   → exit 0.
9. Hand-over as in slice 1, against section 12's slice-3 lists.

Planner commit: `docs(core): register the Work item module in the wiki content-review pilot and tick task 5.1`.

**Planner-only, after this commit.** `bun run apps/wiki/cli/src/cli.ts check-indexes committed <repository> <slice 3 commit>`
is **index validation** (`checkIndexes`), not the `MOD-LAYOUT` rule. Rehearsed against the
throwaway slice-3 commit: exit 0, 23 indexes, `module.application.work-item` with six members and
`applicableChecks` `["check.core.test"]`; `reviewDebt` empty.

## 8. Planner-only checks

| Check                                                                                                                                                                                                    | Why the planner's                                                                                                    | Observed on the rehearsed tree                                                                                                  |
| -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------- |
| Moved-code identity: copy the `$base` versions of `service/work-item.service.ts` and `service/work-item.service.test.ts` to scratch files, apply 10.2 to them, and `cmp` with the committed module files | Proves the moved body and test differ only in import depth                                                           | section 15's script does the same; both equal                                                                                   |
| `NX_DAEMON=false env -u CLAUDECODE -u CLAUDE_CODE_ENTRYPOINT -u AGENT bunx nx run tool-devsync:test --skip-nx-cache`, staged                                                                             | Writes Git objects; `service-kinds.test.ts` needs the staged tree                                                    | slice 3 rehearsal commit: `366` tests over 25 files, exit 0 (slices 1 and 2 **not run** separately)                             |
| `(cd apps/wbs/be-01 && bun test)` (the whole `wbs-be-01:test` command, without coverage)                                                                                                                 | Opens SQLite databases and spawns processes; 20 be-01 files construct `WorkItemService` through the deep-import shim | `1097 pass`, `1 skip`, `0 fail` over 92 files on the slice-3 rehearsal commit (E7 recorded the same count on its own slice 4)   |
| `bun test ./apps/wbs/be-01/src/app.routes.test.ts`                                                                                                                                                       | Its health-route framing test listens on a TCP port                                                                  | covered by the whole-target row above                                                                                           |
| `NX_DAEMON=false bunx nx run wbs-core:build:portable --skip-nx-cache`, then `grep -cF 'application.work-item"'` over `dist/libs/wbs/application/core/portable-composition.js`                            | The portable bundle composes `servicesOver` in the browser build; `test:portable` needs Playwright                   | build exit 0; `count=1`. `wbs-core:test:portable` itself **not run** (no browser here)                                          |
| `check-indexes committed` on slice 3                                                                                                                                                                     | Index validation, not MOD-LAYOUT                                                                                     | 23 indexes, the new module with six members, no review debt                                                                     |
| `NX_DAEMON=false bunx nx run twilight-burokrat:test` and `:test:package`                                                                                                                                 | Whole listener suite; package suite listens                                                                          | **not run** (only the pilot file was run)                                                                                       |
| `bun test ./tools/tool-devsync/src/repo-namespacing-handoff.test.ts`, the whole file                                                                                                                     | Its `production index checker resolves current Markdown links` test spawns `check-indexes working`                   | the executor runs only `-t "every legacy source occurrence"`; the whole file ran green inside the `tool-devsync:test` row above |
| `bin/h2puni-gate.sh <sha>`                                                                                                                                                                               | Host-wide heavy lock                                                                                                 | **not run**                                                                                                                     |

This table supplements the batch-1 README's "Integration verification" matrix.

**Between slices 1 and 3** the new module directory holds a `.resource.ts` file and a README with no
`module-index` block, which the Burokrat rule model's `MOD-LAYOUT` observation reports as "module
directory declares no wiki index", as for E5-E7; slice 3 closes it. The block is withheld on
purpose: with it in `HEAD`, slice 3's DISCOVERED-INDEX red could not be observed.

**Known race, not this packet's.** If `apps/wiki/cli/src/admission/claims.db.test.ts` ›
`bounds terminal lock contention and retries until a held write commits` fails, record it and rerun
that file once.

## 9. What the next 040.6 packets should be

1. **Task 5.2, Plan commands**, whose per-scope `batchServices` now resolves seven installed
   resources; its Working plan and announcement collector become private.
2. **Delivery's resource dependencies (K2, task 7.4).** Every resource module is still named
   directly by routes and features; that is one change for an accepted K2 design, not a module move.
3. **Domain moves (task 6.1)** for the five `service/` helpers Work item still imports.

## 10. Exact content

The [packet input archive](composition-plan-inputs.zip) contains the numbered listings and patches. Read one with `unzip -p composition-plan-inputs.zip 040-6-e8-work-item/01.listing`, or extract this packet with the [reader](read-composition-inputs.py).

`c` below is `libs/wbs/application/core/src`. Listings are complete file contents; diffs apply with
`git apply` from the repository root.

### 10.1 `c/module/work-item/module.test.ts` (slice 1 step 1)

Fixture `01.listing`.

### 10.2 Import lines of the two moved files (slice 1 step 2 — applied after the `cp`/`mv`)

Fixture `01.patch`.

### 10.3 The compatibility shim (slice 1 step 2 — full replacement content of `c/service/work-item.service.ts`)

Fixture `02.listing`.

### 10.4 Work item's `contract.ts`, `module.ts`, `check.ts`, `README.md` (slice 1 step 3 — no `Proof:` comments)

`contract.ts`:

Fixture `03.listing`.

`module.ts`:

Fixture `04.listing`.

`check.ts`:

Fixture `05.listing`.

`README.md` (slice 3 adds the index block and "Wiki registration"):

Fixture `06.listing`.

### 10.5 `index.ts`, `kinds.json` and `clock.test.ts` (slice 1 step 4)

Fixture `02.patch`.

### 10.6 Slice 1's Proof comments (slice 1 step 7 — only after rows 6-11 were observed)

Fixture `03.patch`.

### 10.7 `compose.ts` (slice 2 step 2)

Fixture `04.patch`.

### 10.8 The Work item per-scope case and the identity assertion (slice 2 step 3)

Fixture `05.patch`.

### 10.9 Slice 2's Proof comments (slice 2 step 6 — only after rows 14 and 15 were observed)

Fixture `06.patch`.

### 10.10 Registration: the `modules.json` row (slice 3 step 1)

Fixture `07.patch`.

### 10.11 Registration: the `policy.json` boundary (slice 3 step 2)

Fixture `08.patch`.

### 10.12 Registration: `pilotPaths` and the README index (slice 3 step 3)

The README diff names its predecessor by filename only: `tool-devsync`'s `LEGACY_ROOT` scan refuses
a current README that spells a pre-namespacing path.

Fixture `09.patch`.

### 10.13 Legacy re-pin, the numbers (slice 3 step 5 — only after row 22 was observed)

Fixture `10.patch`.

### 10.14 Legacy re-pin, the Proof (slice 3 step 5 — after row 23)

Fixture `11.patch`.

### 10.15 Task records (slice 3 step 6)

Fixture `12.patch`.

## 11. Global stop conditions

- A red checkpoint reports `0 tests ran`.
- A mutation leaves its named test passing: restore, check the location against section 6, redo
  once, stop if it still passes.
- A step-0 line does not print what it says, or the step-0 tree is not clean.
- `git apply --check` refuses any section-10 diff: the file drifted; report, do not repair.
- A pin differs from step 0 other than by this packet's own prescribed change (`kinds.json` 93
  unchanged in every slice; wiki modules and boundaries +1 each in slice 3; the legacy pin exactly
  as row 22 states; the prose-refusal pin unchanged).
- Any change to what the moved service does. The **only** permitted changes to moved code are the
  import lines of 10.2; the only permitted `compose.ts` change is 10.7's.
- A network access or an OpenSpec download.
- A check needs an edit this packet does not prescribe (in particular, any importer of
  `service/work-item.service.ts` or `runtimeOf` needing an edit).

**Not a stop:** an Nx target outliving the tool's wait is still running (rule 19); extra failing
tests under a mutation (rule 16) are recorded.

## 12. Ready to commit

Each slice hands over `git diff --name-only "$base"` plus `git ls-files --others --exclude-standard`.
Paths under `libs/wbs/application/core/src/` are written from `src/`.

| Slice | Modified (tracked)                                                                                                                                                                                                                                                                                                 | Untracked (new)                                                                                                                                                                  | Deleted                                         |
| ----- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------- |
| 1     | `apps/wbs/be-01/src/service/clock.test.ts`, `docs/code-organization/kinds.json`, `openspec/changes/adopt-di-composition/verify.md`, and under `src/`: `index.ts`, `service/work-item.service.ts`                                                                                                                   | the **seven** files under `src/module/work-item/` (`README.md`, `check.ts`, `contract.ts`, `module.test.ts`, `module.ts`, `work-item.resource.test.ts`, `work-item.resource.ts`) | `src/service/work-item.service.test.ts` (moved) |
| 2     | `openspec/changes/adopt-di-composition/verify.md`, and under `src/`: `compose.test.ts`, `compose.ts`                                                                                                                                                                                                               | nothing                                                                                                                                                                          | nothing                                         |
| 3     | `apps/wiki/cli/src/policy/pilot-policy.test.ts`, `docs/wiki-policy/modules.json`, `docs/wiki-policy/policy.json`, `src/module/work-item/README.md`, `openspec/changes/adopt-di-composition/tasks.md`, `openspec/changes/adopt-di-composition/verify.md`, `tools/tool-devsync/src/repo-namespacing-handoff.test.ts` | nothing                                                                                                                                                                          | nothing                                         |

Slice 1: 5 modified, 7 new, 1 deleted (13 paths). Slice 2: 3 modified. Slice 3: 7 modified. The
planner may add a revised packet file to its own commits; the lists are scoped to `$base`, so that
does not break them.

## 13. Findings

- **A test named for identity proved only equality.** `shares runtime identities while creating
a fresh scope, collector and graph per batch` asserted the private runtime fields with `toEqual`,
  so a structurally equal copy passed (row 16). Slice 2 closes it with per-field `toBe` (row 15).
- **Every importer survives the move through the shim.** 46 code files, including a subclass
  (`AvailableWorkItemService`) and a feature's value imports (`NO_DEADLINES`, `slicesOf`), needed no
  edit; the pinned clock path was the only test that noticed the move.
- **No `servicesOver` resource is built with `new` any more**; task 5.1 is complete. The
  sideways-row risk E7 recorded does not apply to Work item (no row names its path).
- **Map:** no defect found in the Work item row; its "existing store ports" are the eight ports
  besides the five it names, twelve stores in all.
- **Landed code of packets A-E7:** no defect found.

## 14. Document exemption (precondition, not a slice)

Sections 3, 7 (slice 3 step 0), 10.11, 10.14 and 10.15 cite
`libs/core/src/service/work-item.service.ts`, the predecessor this packet registers.
`docs/findings/current-document-check-exemptions.json` carries this packet's `legacy-root` entry,
committed with the packet itself; no slice touches that file.

## 15. `git apply --check` verification

The original rehearsal extracted these patches from the packet and applied them
in slice order to a disposable worktree of `57557dcc`, with the filesystem steps each slice
prescribes in between, and the resulting tree compared with the rehearsed slice commits.

```sh
#!/usr/bin/env bash
# Usage: extract.sh <repository> <packet.md> <slice1-sha> <slice2-sha> <slice3-sha>
set -euo pipefail
repo=$1; packet=$2; s1=$3; s2=$4; s3=$5
work=$(mktemp -d "${TMPDIR:?}/e8-extract-XXXXXX")
python3 "$(dirname "$packet")/read-composition-inputs.py" "$packet" "$work"
test "$(ls "$work"/*.patch | wc -l)" -eq 12
test "$(ls "$work"/*.listing | wc -l)" -eq 6
wt="$work/tree"
git -C "$repo" worktree add --quiet --detach "$wt" 57557dcc5dd0d46d9f2963937131a97022007598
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
# Slice 1
mkdir -p "$c/module/work-item"
cp "$work/01.listing" "$c/module/work-item/module.test.ts"
cp "$c/service/work-item.service.ts" "$c/module/work-item/work-item.resource.ts"
mv "$c/service/work-item.service.test.ts" "$c/module/work-item/work-item.resource.test.ts"
apply 01
cp "$work/02.listing" "$c/service/work-item.service.ts"
cp "$work/03.listing" "$c/module/work-item/contract.ts"
cp "$work/04.listing" "$c/module/work-item/module.ts"
cp "$work/05.listing" "$c/module/work-item/check.ts"
cp "$work/06.listing" "$c/module/work-item/README.md"
apply 02
apply 03
test "$(ls "$c/module/work-item" | wc -l)" -eq 7
same_as "$s1"
# Slice 2
apply 04
apply 05
apply 06
same_as "$s2"
# Slice 3
for n in $(seq 7 12); do apply "$(printf %02d "$n")"; done
same_as "$s3"
cd "$repo"
git worktree remove --force "$wt"
echo "all 12 diffs applied in slice order; every slice tree equals its rehearsal commit"
```

Output:

```text
diffs=12 listings=6
applied 01
applied 02
applied 03
tree equals dc3bd654
applied 04
applied 05
applied 06
tree equals 6460e975
applied 07
applied 08
applied 09
applied 10
applied 11
applied 12
tree equals 40333be3
all 12 diffs applied in slice order; every slice tree equals its rehearsal commit
```

The rehearsal commits are throwaway: slice 1 `dc3bd654`, slice 2 `6460e975`, slice 3 `40333be3`, on
branch `rehearse/040-6-e8-work-item` above `57557dcc` (not pushed; kept only as the comparison
target of the script above). None of them touches `verify.md`, which only the executor writes.
Their subjects are rehearsal labels; the planner commits every slice with section 7's subject, and
only the trees are compared. Lefthook ran on all three.

## 16. Deferred: label agreement

[Packet I](040-6-i-label-agreement.md) later implemented the check.

## 17. Batch-6 addendum, point by point

| #   | Point                                | Where this packet meets it                                                                                                                                                                                                                                                       |
| --- | ------------------------------------ | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 1   | Fixture reproduces the failure first | §6 rows 1 (module red), 2 (bundle red), 3 (the clock pin broken by the move itself), 18-19 and 22 (registration and pin reds), all on code the slice has not fixed                                                                                                               |
| 2   | Test code passes typecheck and lint  | `wbs-core` and `wbs-be-01` lint and typecheck on each rehearsed slice; lefthook passed on all three rehearsal commits                                                                                                                                                            |
| 3   | Commit-safe hand-over counts         | §12, scoped to each slice's `$base`                                                                                                                                                                                                                                              |
| 4   | Commands can show failure            | §7 status wrapper; `if count=$(grep -cF …)` form for every bundle grep                                                                                                                                                                                                           |
| 5   | Tests reading `HEAD`                 | §7 slice 3 preamble: slices 1-2 are committed before the pilot suite runs, and the README block arrives only through `pilotPaths`                                                                                                                                                |
| 6   | Sandbox facts                        | §7 slice 1 step 8 (service-kinds is planner-only); `app.routes.test.ts` excluded; §8                                                                                                                                                                                             |
| 7   | Known race                           | §8                                                                                                                                                                                                                                                                               |
| 8   | Names                                | `module.application.work-item`; label `application.work-item`; Twilight Burokrat                                                                                                                                                                                                 |
| 9   | Packet form, public repo             | one planner commit per slice; no private absolute path outside the launcher lines                                                                                                                                                                                                |
| 10  | Pins                                 | no `bun.lock`, `package.json` or library version change; `di-bag` stays 0.4.0                                                                                                                                                                                                    |
| 11  | `\|\| test $? -eq 1` after pipelines | not used; single-command `if … then … else status=$?` form only                                                                                                                                                                                                                  |
| 12  | Planner chains stop                  | the planner commit helper is used as-is; no chained push                                                                                                                                                                                                                         |
| 13  | Index every module file              | §10.12's index names all six non-README files; `check-indexes committed` reported them (§7 slice 3)                                                                                                                                                                              |
| 14  | Bun path vs filter                   | every focused run uses `./…` or `cd <project>`; lint and typecheck before baselines                                                                                                                                                                                              |
| 15  | Interleaving property tests          | not triggered: no owner, queue, lock or retry logic is added; the per-scope property is a construction fact, proved by one memo fault                                                                                                                                            |
| 16  | Model-based tests                    | not triggered                                                                                                                                                                                                                                                                    |
| 17  | Seed earlier evidence                | no slice reads earlier evidence; no `--seed` (dispatch paragraph)                                                                                                                                                                                                                |
| 18  | Symbol-based boundary checks         | no new boundary check; §3 records that no identity row names the moved path                                                                                                                                                                                                      |
| 19  | ugrep exits 1 on missing file        | `test -f "$bundle"` precedes every `grep -cF` on a bundle                                                                                                                                                                                                                        |
| 20  | Promise only what a check keeps      | 5.1 ticked only because no `new` resource remains (slice 2 step 8's grep); K2 disclosed, K4/K6 stated as read, not watched; `runtimeOf`'s value comparison closed with `toBe` and watched failing (row 15); `check-indexes` called index validation; no compile red claimed (§6) |
