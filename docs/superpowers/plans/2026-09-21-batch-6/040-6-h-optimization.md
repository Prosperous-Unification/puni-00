# 040.6 H — Optimization and the Solver supervisor as backend modules

| Field      | Value                                                                                                                                                                                                                                                                                                                                                      |
| ---------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Work item  | WBS 040.6, "Split the backend core's services into modules; each a sealed DI Bag module" — fifteenth packet                                                                                                                                                                                                                                                |
| Size class | M, in four slices                                                                                                                                                                                                                                                                                                                                          |
| Slices     | 1 seals Optimization as a feature module with the neutral spawn and child port in its contract and installs it from `buildServices`, 2 injects the cache-key port and adds be-01's first import-route check, 3 seals the Solver supervisor as a repository module and installs it from `main.ts`, 4 registers both in the wiki pilot and records the tasks |
| Implements | `openspec/changes/adopt-di-composition/tasks.md` tasks 1.5 and 1.6 (ticked), the Supervisor half of 4.2 (ticked, closing 4.2), task 3.6 (recorded, **not ticked**: section 4 says why the repository ports are the next packet's), and task 7.5 for both new directories                                                                                   |
| Planned on | 2026-09-24; every slice rehearsed end to end and committed on a throwaway branch cut from `1378c1dd` (planning `57f8c265` merged with packet G's rehearsal tree `fdd74667`)                                                                                                                                                                                |

**Dates.** Every `Proof:` comment and task note below carries the planner's rehearsal date,
2026-09-24. Write the date you actually observe (`date -u +%F`) when you add them; if it differs,
change only the date inside the lines you insert.

**You execute one slice and stop.** The end of your instructions names which. Each slice in section
7 opens with its own step 0: the preconditions that must hold **before** it edits anything, and the
baselines it compares against. Section 8 names the planner's checks.

**Dispatch.** The checkout the launcher clones from must contain this packet file
(`git ls-tree <checkout> -- docs/superpowers/plans/2026-09-21-batch-6/040-6-h-optimization.md` must
print an entry) and its `legacy-root` exemption entry, and must descend from packet G's slice-4
planner commit. This packet was rehearsed on `1378c1dd`, whose E8 and G files are those packets'
rehearsal trees; their real commits differ from the rehearsal trees in more than dates (G's `kinds.json` broadcast row,
`plan-commands/contract.ts`, `compose.test.ts`, `tasks.md` 1.2 and 5.2 wording); none of those lines is context of an H
hunk, but the dated G lines in 10.23–10.25 are, so §15 is rerun against the real base before
dispatch. **Before dispatch the planner reruns section 15's script against the real base** (the apply-only form: the same script with `same_as` replaced by `git add -A`, then `git diff --cached --stat <r3 slice-4 sha>` must list only files this packet does not touch; the tree-equality lines hold only on `1378c1dd`): three diffs here carry dated G lines as context — 10.23 and
10.24 sit beside G's legacy-pin `Proof:` line and 10.25 beside G's `tasks.md` notes — and if G's
executor observed a date other than 2026-09-24 those lines differ. A refusal there is re-cut by the planner, never repaired by the executor. Every count below
was measured on `1378c1dd`; every comparison is relative to the slice's own step 0. Slice 1:

```sh
/home/df/wd/puni/puni-plan/exec/run-executor.sh 040-6-h-optimization 1 <packet-containing commit sha> --batch batch-6 --require-ancestor <G slice-4 planner commit> --slice-note 'reviewed base <sha>' --preserve evidence
```

Slices 2 to 4 resume the clone the previous slice built:

```sh
/home/df/wd/puni/puni-plan/exec/run-executor.sh 040-6-h-optimization 2 <the same sha> --batch batch-6 --resume --require-ancestor <slice 1 planner commit> --slice-note 'reviewed base <sha>' --preserve evidence
/home/df/wd/puni/puni-plan/exec/run-executor.sh 040-6-h-optimization 3 <the same sha> --batch batch-6 --resume --require-ancestor <slice 2 planner commit> --slice-note 'reviewed base <sha>' --preserve evidence
/home/df/wd/puni/puni-plan/exec/run-executor.sh 040-6-h-optimization 4 <the same sha> --batch batch-6 --resume --require-ancestor <slice 3 planner commit> --slice-note 'reviewed base <sha>' --preserve evidence
```

The executor never runs `apps/wbs/be-01/src/app.routes.test.ts` (its health-route framing test binds
a port through `Bun.serve`, which the sandbox refuses with `EPERM: operation not permitted, listen`)
nor either `*.proc.db.test.ts` suite: `optimization-spawn-handshake.proc.db.test.ts` fails inside the
sandbox (row E1) and `optimization-orphan.proc.db.test.ts` skips everywhere without the host
supervisor. Both are the planner's (section 8). Nothing else binds a port or needs the network
(`bun build`, the TypeScript program of the new check and the pilot suite's local `git clone` all run
offline), so **no slice needs `--network`**. No slice reads an earlier attempt's evidence, only the
committed tree, so **no slice needs `--seed`**.

## 1. Goal and non-goals

**Goal.** Seal the last backend feature, Optimization, and the Supervisor it launches through, in
the shape every earlier 040.6 module has (a README, a contract, a labelled `module.ts`, a
composition `check.ts`), together with the two preparations that block them:

| Module directory under `apps/wbs/be-01/src/module/` | Moved from (`apps/wbs/be-01/src/service/`)                                                                                       | Export      | Label                       | Kind       |
| --------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------- | ----------- | --------------------------- | ---------- |
| `optimization/`                                     | `optimization-coordinator.ts` (737 lines), its private `solver-child-lifecycle.ts` (106) and `optimized-schedule-reader.ts` (29) | `optimizer` | `backend.optimization`      | feature    |
| `solver-supervisor/`                                | `solver-supervisor-client.ts` (277) and its private request/attempt mapper `solver-supervisor-spawner.ts` (47)                   | `spawner`   | `backend.solver-supervisor` | repository |

- **Task 1.5.** The spawn and child interfaces move out of the coordinator into
  `module/optimization/contract.ts` as a neutral port: no `@wbs/store-sqlite` row type, nothing of the
  private child lifecycle. The mapper becomes the Supervisor's private support and imports only that
  contract (K5); its `kinds.json` repository row goes, because no `service/` path remains to classify.
- **Task 1.6, second half.** The coordinator hashes an input through an injected cache-key port,
  `hashInput`, which `services.ts` backs with SQLite's existing `scheduleInputHash`. be-01 gains its
  first import-route check, `apps/wbs/be-01/src/module-boundaries.test.ts`, the rule task 1.6's own
  note says the Optimization module owes.
- **Task 3.6, the module.** The three outcome events become contract projections over the neutral
  `ProjectEvent`; `buildServices` installs the module through `installOptimization`.
- **Task 4.2, the Supervisor half.** The module exports the already-adapted launcher port;
  `connectSolverSupervisor` stays a TypeScript diagnostic and test surface; `main.ts` installs it.

The former files stay as compatibility re-export shims where anything still imports them, their
`kinds.json` rows are rewritten in place, and each moved unit test moves with its owner.

**Non-goals.**

- **No repository ports** (section 4, "Split decision"): the feature keeps its `db` and its direct
  `@wbs/store-sqlite` queue, admission, drain, generation, cache and outcome calls, disclosed as K3
  debt in `contract.ts`. Task 3.6 stays unticked with a dated note.
- No change to what the coordinator, the lifecycle, the reader, the Supervisor client or the mapper
  does. Moved bodies differ from their sources only in import lines and in type declarations that
  moved verbatim into the contract (sections 4 and 10.2); slice 2 changes exactly three expressions,
  `scheduleInputHash(x)` to `this.options.hashInput(x)`. The erased-body comparison of section 7
  proves both.
- No domain moves (task 6.2): the feature keeps importing `service/solver-exit-outcome.ts` and
  `service/solver-request-pair.ts` through their `service/` paths. Task 1.5 forces no type out of
  them: neither declares a spawn or child type.
- No change to `optimizer-wiring.ts` (root wiring, the map's disposition), to core's
  `optimizer-trigger-broadcaster.ts` (root-private realtime/optimizer wiring), to
  `dev/local-solver-spawner.ts` or `app.ts` (both keep the coordinator's compatibility path), to the
  two Supervisor diagnostic scripts (they keep the client's), to `boot.ts` (it still starts and stops
  the one coordinator), or to any library version (`di-bag` stays 0.4.0). No frontend, gateway, MCP or
  core change.

## 2. Read first

| File                                                                                                                                                                | Why                                                                                                                          |
| ------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------- |
| `AGENTS.md`, `LLM_README.md`                                                                                                                                        | Rules R1 to R5.                                                                                                              |
| `docs/superpowers/plans/2026-09-21-batch-4/040-6-backend-module-map.md` ("Backend optimization and repository ownership"; preparations 7 and 8; public-symbol rule) | What each module exports and keeps private.                                                                                  |
| `apps/wbs/be-01/src/module/solver-launcher/`                                                                                                                        | The first backend module, whose four module files these two mirror.                                                          |
| `apps/wbs/be-01/src/service/optimization-coordinator.ts`, `solver-supervisor-spawner.ts`                                                                            | The feature and the mapper whose edge task 1.5 cuts.                                                                         |
| `libs/wbs/application/core/src/ports/sideways-type-boundaries.test.ts`                                                                                              | The core's identity-based checker; the new be-01 check asks the same two questions of resolved identities in a smaller form. |
| `docs/superpowers/plans/2026-09-19-batch-1/README.md`, "Standard blocks every packet uses" — "OpenSpec validation"                                                  | The exact `jq -s -e` contract slice 4 uses.                                                                                  |

## 3. Verified facts

Every line was read, or the command run, in a private worktree of `1378c1dd` on 2026-09-24.

| Fact                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                 | Evidence                                                              |
| -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------- |
| **The K5 edge 1.5 cuts.** `solver-supervisor-spawner.ts:1` imports `ReservedSolverChild` and `ReservedSpawner` from `./optimization-coordinator`, the feature. `ReservedSpawnRequest` (`optimization-coordinator.ts:110`) extends `SpawnRequest` from be-01's one-line shim of `@wbs/store-sqlite/optimized-schedule-cache` and types `admission` as `Extract<SolverSlotAdmission, …>` from `repository/optimization-admission`; `ReservedSolverChild` (`:126`) extends `SolverChildProcess` from `solver-child-lifecycle.ts`.                                                                                       | `grep -n`; read.                                                      |
| Nothing but the coordinator names `SolverChildProcess` (`git grep`), so it can move to the contract and the lifecycle import it back. `SpawnRequest` is `{ key: OptimizedCacheKey; objective }`, `OptimizedCacheKey` four `readonly` fields, and the reserved admission five: the contract restates exactly these, so SQLite's values stay assignable without a conversion.                                                                                                                                                                                                                                          | `optimized-schedule-cache.ts:62,403`; `optimization-admission.ts:29`. |
| **The hash shim.** The coordinator imports `scheduleInputHash` from `../repository/schedule-input-hash` (`:42`), a one-line re-export of `@wbs/store-sqlite/schedule-input-hash`, and calls it three times (`:428`, `:488`, `:607`), each synchronously in place of a string. `SolverObjectiveName` already comes from `@wbs/domain` (task 1.6's first half).                                                                                                                                                                                                                                                        | `grep -n`.                                                            |
| **Constructions.** `new OptimizationCoordinator(` appears once in production (`services.ts:136`) and fourteen times in five database test files (`optimization-coordinator.db.test.ts` 7, `optimization-events.db.test.ts` 3, `optimization-cancel.two-coordinator.db.test.ts`, `optimization-restart.db.test.ts`, `optimization-spawn-handshake.proc.db.test.ts` 1 each). A required `hashInput` option therefore touches those five files; four already import `scheduleInputHash`.                                                                                                                                | `git grep -c`.                                                        |
| **Event projections.** The coordinator declares `ScheduleOptimizedEvent`, `ScheduleOptimizationFailedEvent` and `ScheduleOptimizationInfeasibleEvent` over `ProjectEvent` (`:95-103`) and re-exports `@wbs/store-sqlite`'s `OptimizationOutcomeEvent` and `storeOptimizedOutcomeAndRecord` (`:104-107`). No file imports `storeOptimizedOutcomeAndRecord` through the coordinator; `optimization-events.db.test.ts` imports `OptimizationOutcomeEvent` through it.                                                                                                                                                   | `git grep`.                                                           |
| **Importers kept working by shims.** Coordinator path: `app.ts`, `dev/local-solver-spawner.ts`, `controller/project.controller.test.ts`, `services.db.test.ts` and the five optimization database tests. Lifecycle path: three database tests. Reader path: `controller/work-item.controller.test.ts` and four plan-read tests (`deadline-plan-read`, `optimized-plan-read`, `optimized-plan-read-annotations`, `optimizer-availability`). Client path: `apps/wbs/be-01/scripts/solver-supervisor-{image,orphan}-client.ts`. The mapper's only importers are `main.ts` and its own test, so it keeps no former path. | `git grep -n`.                                                        |
| **Kinds.** `kinds.json` has `K=88` entries. Rows rewritten to shims: `optimization-coordinator.ts` (line 70, `feature`), `optimized-schedule-reader.ts` (76) and `solver-child-lifecycle.ts` (183) in slice 1; `solver-supervisor-client.ts` (206, `repository`) in slice 3, which also removes `solver-supervisor-spawner.ts` (211): `K - 1 = 87`. `SERVICE_ROOTS` does not scan `src/module`.                                                                                                                                                                                                                      | `python3`; `grep -n`; `service-kinds.ts:15`.                          |
| **A scan the move would narrow.** `apps/wbs/be-01/src/service/clock.test.ts` reads `apps/wbs/be-01/src/service` and core's module directories but no backend module directory; with the coordinator moved, a `now?: () => number;` added to its options passes unnoticed (row 4). Slice 1 extends the scan.                                                                                                                                                                                                                                                                                                          | Read; rehearsed.                                                      |
| **No be-01 import-route check exists** (task 1.6's note; E4 and E6). The core's checkers compile `libs/wbs/application/core` only. `typescript` 6.0.2 resolves from be-01; `tsconfig.lib.json` carries the `@wbs/*` paths through `tsconfig.base.json`.                                                                                                                                                                                                                                                                                                                                                              | Read; rehearsed.                                                      |
| **Frozen-revision predecessors.** `git ls-tree 7851161bf96312750d07b933ca5d42b75ce575c7 -- apps/be-01/src/service/optimization-coordinator.ts` prints `100644 blob 5a8c8f54f430cd67e29d12d3f35b4d77a2d9ae39`; the same for `solver-supervisor-client.ts` prints `100644 blob 31b66e999d627f2b2cd2709893c449dcfab8b3f8`. `solver-supervisor-spawner.ts` (`7cf29c87…`), `solver-child-lifecycle.ts` (`53878ae5…`) and `optimized-schedule-reader.ts` (`1e50a52a…`) existed then too; one predecessor per module directory.                                                                                             | `git ls-tree`.                                                        |
| **Pilot.** `M=20` modules, `B=20` boundaries. `module.backend.optimization` sorts before `module.backend.solver-launcher`, `module.backend.solver-supervisor` after it. `check.be-01.test` exists (E6). The whole pilot file is `21` tests, `0` failures, `307` `expect()` calls (310 s); the legacy pin is `67`/`285`/`687c123b…`. The prose-refusal pin names the first offending index in path order, `apps/wbs/be-01/src/module/solver-launcher/README.md`, which `module/optimization/README.md` precedes.                                                                                                      | `python3`; rehearsed.                                                 |
| **Baselines**, after `wbs-be-01` lint and typecheck (exit 0): be-01 unit set (without `*.db.test.ts` and `app.routes.test.ts`) `520` over 49 files; the six optimizer database files of section 7 `54` over 6; OpenSpec `114` passed. Inside the Codex sandbox the executor uses (`codex sandbox`, `workspace-write`, network off) the six database files pass and the spawn-handshake suite fails (row E1).                                                                                                                                                                                                         | Rehearsed.                                                            |

## 4. Designs, and what triggers no interleaving test

**Task 1.5: a neutral port in the Optimization contract.** `contract.ts` declares
`OptimizationCacheKey`, `ReservedSolverAdmission`, `ReservedSpawnRequest`, `ReservedSolverTerminal`,
`SolverChildProcess`, `ReservedSolverChild` and `ReservedSpawner` from `@wbs/contracts` and
`@wbs/domain` types alone. The coordinator imports them from the contract; the lifecycle imports
`SolverChildProcess` from it; the moved mapper imports `ReservedSolverChild` and `ReservedSpawner`
from `../optimization/contract`, never the feature. The coordinator's shim re-exports contract and
feature, so every old importer keeps compiling.

**Task 1.6: an injected cache-key port and the rule its note owes.** `ScheduleInputHasher =
(input: ScheduleInput) => string` in the contract; `hashInput` a required coordinator option;
`services.ts` supplies `@wbs/store-sqlite`'s `scheduleInputHash`, and each database test the same
function. The rule is `apps/wbs/be-01/src/module-boundaries.test.ts`: one TypeScript program over
every `.ts` under `apps/wbs/be-01/src/module`, built with be-01's own `tsconfig.lib.json`, asking of
every module specifier where it resolves and of every identifier which files its alias chain is
declared in. Three rules: files of `module/optimization/` may not reach the repository schema or
the repository hash helper (be-01 shim or `@wbs/store-sqlite` file); `module/optimization/contract.ts`
may not reach any be-01 `repository/` file, any `libs/wbs/adapters/` file or the private lifecycle;
files of `module/solver-supervisor/` may not reach any Optimization file but `contract.ts`, nor the
coordinator's shim. A positive control (the feature must reach `@wbs/domain`'s
`stored-vocabularies.ts`) and a scanned-file control keep an unresolved program from reading as a
pass. **Its stated residual** (addendum 20): a member selected by string key out of an allowed
forwarding barrel is neither an identifier naming the forbidden declaration nor a specifier naming
the forbidden file; the core's sideways checker resolves such selections by type identity, this one
does not, and says so in its JSDoc.

**Why the interleaving lessons (addendum 15 and 16) are not triggered.** The coordinator owns the
spawn, cancel and restart interleavings, so any change to that logic needs a model-based test with
sabotage proofs. This packet changes none: slice 1's moved coordinator and lifecycle, transpiled by
Bun with their `import` and re-export statements removed, are **byte-identical** to their sources,
and slice 2's feature differs from slice 1's in exactly three lines, each replacing
`scheduleInputHash(…)` by `this.options.hashInput(…)` in place — no `await`, branch or call order
moves (row 15 and row 31; section 7 has every executor repeat both comparisons). The next packet's
repository ports do change those call sites, which is why they are not here.

**Split decision: no H2 split of this packet; the repository ports are the next packet.** Every
slice here fits one attempt (17, 14, 17 and 8 paths). What 3.6 still owes is recorded, not split
out: replacing the feature's `db` and its fourteen direct repository functions (`reconcileOptimizationDrains`,
`bindSolverSlot`, `releaseSolverSlot`, `dequeueSolverRequest`, `storeOptimizedOutcomeAndRecord`,
the immediate retry transaction over `readGeneration`, `readOptimizedPair`,
`optimizedVariantIsLive`, `reserveSolverSlotIn` and `enqueueSolverRequestIn`, and
`allocateEnabledGeneration`, `readOptimizedPairAndSpawn`, `reserveSolverSlot`,
`enqueueSolverRequest`), plus the lifecycle's `heartbeatSolverSlot` and `releaseSolverSlot`, with
queue, generation, cache, slot and outcome ports; rewriting the fourteen test constructions; and,
because those are the interleaving's own call sites, a written state machine and an
`fc.asyncModelRun` model-based test with four sabotage proofs first (section 9).

**Identifiers.** `module.backend.optimization` and `module.backend.solver-supervisor`: the grammar
of E6 (`module.<runtime>.<name>` under an app), R2's domain word (`solver-`), and no `local-solver`
substring, which `production-entrypoint.test.ts` refuses in `main.ts`'s bundle. Labels drop
`module.`.

## 5. File plan

`o/` is `apps/wbs/be-01/src/module/optimization/`, `s/` is `apps/wbs/be-01/src/module/solver-supervisor/`,
`svc/` is `apps/wbs/be-01/src/service/`.

| Path                                                                                                              | Slice   | Action                                                                                                |
| ----------------------------------------------------------------------------------------------------------------- | ------- | ----------------------------------------------------------------------------------------------------- |
| `o/module.test.ts`                                                                                                | 1, 2    | create **first**, for the red (10.1); slice 2 extends it first (10.9)                                 |
| `o/optimization.feature.ts`, `o/solver-child-lifecycle.ts`, `o/optimized-schedule-reader.ts`                      | 1, 2    | `cp` from `svc/`, then 10.2; slice 2's port (10.10)                                                   |
| `o/optimized-schedule-reader.test.ts`                                                                             | 1       | **`mv`** from `svc/`, then 10.2                                                                       |
| `svc/optimization-coordinator.ts`, `svc/solver-child-lifecycle.ts`, `svc/optimized-schedule-reader.ts`            | 1       | content replaced by the shims of 10.3                                                                 |
| `o/contract.ts`, `o/module.ts`, `o/check.ts`, `o/README.md`                                                       | 1-4     | create (10.4); later slices edit them                                                                 |
| `apps/wbs/be-01/src/services.ts`, `docs/code-organization/kinds.json`                                             | 1, 2, 3 | 10.5; 10.10; 10.16 (`kinds.json` only)                                                                |
| `svc/clock.test.ts`                                                                                               | 1       | 10.6, then its Proofs (10.7)                                                                          |
| `apps/wbs/be-01/src/module-boundaries.test.ts`                                                                    | 2, 3    | create **first** (10.8); slice 3's rule (10.17); Proofs (10.11, 10.18)                                |
| five optimization database tests under `svc/`                                                                     | 2       | one `hashInput: scheduleInputHash,` per construction (10.10)                                          |
| `s/module.test.ts`                                                                                                | 3       | create **first** (10.12)                                                                              |
| `s/solver-supervisor.repository.ts`                                                                               | 3       | `cp` from `svc/solver-supervisor-client.ts`, **unchanged**                                            |
| `s/solver-supervisor.repository.test.ts`, `s/solver-supervisor-spawner.ts`, `s/solver-supervisor-spawner.test.ts` | 3       | **`mv`** from `svc/solver-supervisor-client.test.ts`, `…-spawner.ts`, `…-spawner.test.ts`, then 10.13 |
| `svc/solver-supervisor-client.ts`                                                                                 | 3       | content replaced by the shim of 10.14                                                                 |
| `s/contract.ts`, `s/module.ts`, `s/check.ts`, `s/README.md`                                                       | 3, 4    | create (10.15)                                                                                        |
| `apps/wbs/be-01/src/main.ts`                                                                                      | 3       | 10.16                                                                                                 |
| `docs/wiki-policy/modules.json`, `policy.json`; `apps/wiki/cli/src/policy/pilot-policy.test.ts`                   | 4       | 10.19-10.22                                                                                           |
| `tools/tool-devsync/src/repo-namespacing-handoff.test.ts`                                                         | 4       | legacy re-pin (10.23, then 10.24)                                                                     |
| `openspec/changes/adopt-di-composition/tasks.md`                                                                  | 4       | 10.25                                                                                                 |
| `openspec/changes/adopt-di-composition/verify.md`                                                                 | 1-4     | each slice appends its own observations                                                               |

**Directory contents.** `o/` holds **nine** files from slice 1 on: `README.md`, `check.ts`,
`contract.ts`, `module.test.ts`, `module.ts`, `optimization.feature.ts`,
`optimized-schedule-reader.test.ts`, `optimized-schedule-reader.ts`, `solver-child-lifecycle.ts`.
`s/` holds **nine** from slice 3 on: `README.md`, `check.ts`, `contract.ts`, `module.test.ts`,
`module.ts`, `solver-supervisor-spawner.test.ts`, `solver-supervisor-spawner.ts`,
`solver-supervisor.repository.test.ts`, `solver-supervisor.repository.ts`. Each README's slice-4 index
names the eight that are not the README.

**Neighbours.** E6 owns `module/solver-launcher/` and its wiki rows; E8 and G own `module/work-item/`,
`module/plan-commands/`, their shims and their lines in `compose.ts`, `kinds.json`, `modules.json`,
`policy.json`, `pilotPaths`, the legacy pin and `tasks.md`. This packet edits none of their lines:
its `kinds.json` hunks are be-01 rows, its registration rows sit beside E6's, its policy boundaries
are appended after G's, and its `tasks.md` hunks are 1.5, 1.6, 3.6, 4.2 and one line after G's 7.5
note. Section 12's hand-over lists are scoped to each slice's own `base`.

## 6. Rehearsed observations

Every row was produced on the throwaway branch in a private worktree of `1378c1dd`, against the exact
listings of section 10 before any `Proof:` diff, each fault restored with `cp` + `cmp` before the next.
Rows marked **evidence** are the planner's measurements behind a decision; the executor does not
repeat them. Faults are written for section 7's `fault.py` helper as
_file, occurrence, exact line → replacement_, or as one line _prepended_ to a file.

**Slice 1 faults** (`o` = `apps/wbs/be-01/src/module/optimization`):

```text
tuple     o/module.ts, 1, "  .buildModule(['optimizer'], { label: OPTIMIZATION_LABEL });"
          -> "  .buildModule(['optimizer', 'optimizationOptions'], { label: OPTIMIZATION_LABEL });"
label     o/module.ts, 1, the same line -> "  .buildModule(['optimizer']);"
edge      o/module.ts, 2, "        contractVersion," -> "        contractVersion: solverVersion,"
sink      o/module.ts, 2, "        onChildError," -> "        onChildError: () => undefined,"
bag       o/check.ts, 1, "  return { optimizer: bag.resolve('optimizer') };"
          -> "  const exposed = { optimizer: bag.resolve('optimizer'), bag };" + newline + "  return exposed;"
resolver  o/check.ts, 1, the same line
          -> "  return { optimizer: Object.assign(bag.resolve('optimizer'), { resolve: bag.resolve.bind(bag) }) };"
clock     o/optimization.feature.ts, 1, "export interface OptimizationCoordinatorOptions {"
          -> that line + newline + "  now?: () => number;"
scan      apps/wbs/be-01/src/service/clock.test.ts, 1,
          "  return [...FOLDERS, ...modulesIn(MODULES), ...modulesIn(BACKEND_MODULES)];"
          -> "  return [...FOLDERS, ...modulesIn(MODULES)];"
```

The first occurrence of `        contractVersion,` and of `        onChildError,` in `module.ts` is the
destructured parameter; the **second** is the returned object, the one each fault replaces. Replace
the line; never add a second key beside it — a later shorthand wins in an object literal and the named
test stays green.

**Slice 2 faults:**

```text
port      o/module.ts, 2, "        hashInput," -> "        hashInput: () => 'module-hash',"
schema    prepend to o/optimization.feature.ts:
          "import type { SolverObjectiveName as StoredObjectiveName } from '../../repository/schema';"
package   prepend to o/optimization.feature.ts: "import '@wbs/store-sqlite/schema';"
repo      prepend to o/contract.ts: "import '../../repository/optimization-admission';"
adapter   prepend to o/contract.ts: "import '@wbs/store-sqlite/optimization-admission';"
private   prepend to o/contract.ts: "import './solver-child-lifecycle';"
absent    apps/wbs/be-01/src/module-boundaries.test.ts, 1,
          "const configPath = `${backendRoot}tsconfig.lib.json`;"
          -> "const configPath = `${backendRoot}tsconfig.absent.json`;"
invalid   apps/wbs/be-01/tsconfig.lib.json, 1, '    "declaration": true'
          -> '    "declaration": true,' + newline + '    "module": "invalid"'
paths     apps/wbs/be-01/src/module-boundaries.test.ts, 1,
          "    options: { ...parsed.options, noEmit: true },"
          -> "    options: { ...parsed.options, paths: undefined, noEmit: true },"
missing   apps/wbs/be-01/src/module-boundaries.test.ts, 1, "    .sort();"
          -> "    .concat('module/missing.ts')" + newline + "    .sort();"
scanned   apps/wbs/be-01/src/module-boundaries.test.ts, 1,
          "    .filter((path) => path.endsWith('.ts'))" -> "    .filter((path) => path.endsWith('.tsx'))"
```

**Slice 3 faults** (`s` = `apps/wbs/be-01/src/module/solver-supervisor`):

```text
tuple     s/module.ts, 1, "  .buildModule(['spawner'], { label: SOLVER_SUPERVISOR_LABEL });"
          -> "  .buildModule(['spawner', 'supervisorOptions'], { label: SOLVER_SUPERVISOR_LABEL });"
label     s/module.ts, 1, the same line -> "  .buildModule(['spawner']);"
edge      s/module.ts, 2, "        searchWorkers," -> "        searchWorkers: 1,"
bag       s/check.ts, 1, "  return { spawner: bag.resolve('spawner') };"
          -> "  const exposed = { spawner: bag.resolve('spawner'), bag };" + newline + "  return exposed;"
resolver  s/check.ts, 1, the same line
          -> "  return { spawner: Object.assign(bag.resolve('spawner'), { resolve: bag.resolve.bind(bag) }) };"
shim      prepend to s/solver-supervisor-spawner.ts:
          "import type { ReservedSpawner as FeatureSpawner } from '../../service/optimization-coordinator';"
feature   prepend to s/solver-supervisor-spawner.ts: "import '../optimization/optimization.feature';"
```

| #   | Where                                   | Fault                                    | Test that observed it                                                                                 | Literal fragment observed                                                                                                                                                                                                                                                                                                                                                               |
| --- | --------------------------------------- | ---------------------------------------- | ----------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 1   | slice 1 red, unchanged tree             | none; `check.ts` does not exist          | `o/module.test.ts`                                                                                    | `error: Cannot find module './check'` — `0 pass`, `1 fail`, `1 error`                                                                                                                                                                                                                                                                                                                   |
| 2   | slice 1 step 0                          | none                                     | the bundles of `main.ts` and `dev/main.ts`                                                            | build exit 0; `backend.optimization` and `backend.solver-supervisor` `count=0 (grep exit 1)` in both                                                                                                                                                                                                                                                                                    |
| 3   | slice 1 green                           | none                                     | `bun test ./apps/wbs/be-01/src/module/optimization/`                                                  | `11 pass`, `0 fail`, `17 expect() calls`, 2 files                                                                                                                                                                                                                                                                                                                                       |
| 4   | slice 1, before 10.6                    | clock                                    | `svc/clock.test.ts`                                                                                   | `4 pass`, `0 fail` — the gap the move opens; 10.6 closes it                                                                                                                                                                                                                                                                                                                             |
| 5   | slice 1, after 10.5                     | none                                     | row 2's bundles and greps                                                                             | `backend.optimization count=1` in both; `backend.solver-supervisor` still 0                                                                                                                                                                                                                                                                                                             |
| 6   | `o/module.ts`                           | tuple                                    | the private-binding test and the two label tests                                                      | `Received function did not throw`; `Expected to contain: "backend.optimization/optimizationOptions"`; message `DI_BAG_MISSING_DEPENDENCY: Cannot resolve "optimizationOptions"`; `3 pass`, `3 fail`                                                                                                                                                                                     |
| 7   | `o/module.ts`                           | label                                    | `labels its private bindings with the module name`, `names itself when a host omits a requirement`    | `4 pass`, `2 fail`; the private-binding test stays green                                                                                                                                                                                                                                                                                                                                |
| 8   | `o/module.ts`                           | edge                                     | `reads an idle plan under the identity installOptimization wires`                                     | `-   "contractVersion": "7+0.1.0",`, `+   "contractVersion": "0.1.0",`; `5 pass`, `1 fail`                                                                                                                                                                                                                                                                                              |
| 9   | `o/module.ts`                           | sink                                     | `reports a failed edit read to the error sink installOptimization wires`                              | expected `[ [Error: enabled read refused] ]`, `+ []`; `5 pass`, `1 fail`                                                                                                                                                                                                                                                                                                                |
| 10  | `o/check.ts`                            | bag                                      | `exposes only the contract exports from its installer`, first assertion                               | `+   "bag",` (`Expected - 0`, `Received + 1`); `5 pass`, `1 fail`; `wbs-be-01:typecheck` exit 0                                                                                                                                                                                                                                                                                         |
| 11  | `o/check.ts`                            | resolver                                 | the same test, second assertion                                                                       | `Expected: true`, `Received: false`; `5 pass`, `1 fail`; typecheck exit 0                                                                                                                                                                                                                                                                                                               |
| 12  | after 10.6                              | clock                                    | `is the only clock a service that stamps a write reads`                                               | `+   "apps/wbs/be-01/src/module/optimization/optimization.feature.ts",`; `3 pass`, `1 fail`                                                                                                                                                                                                                                                                                             |
| 13  | after 10.6                              | scan                                     | `is reading real service sources, not an empty list`                                                  | `expect(received).toBeDefined()`, `Received: undefined`; `3 pass`, `1 fail`                                                                                                                                                                                                                                                                                                             |
| 14  | slice 1 end                             | none                                     | be-01 unit; the six database files; `clock.test.ts`; kinds substitute; entrypoint test                | `526` over 50 (`E + 6` over `EF + 1`); `54` over 6; `4 pass`; `88 []`; `2 pass`                                                                                                                                                                                                                                                                                                         |
| 15  | **evidence**, slice 1 end               | none                                     | section 7's erased-body comparison                                                                    | `coordinator body identical`, `lifecycle body identical`                                                                                                                                                                                                                                                                                                                                |
| 16  | slice 2 red, after 10.8 only            | none; the feature still imports the shim | `apps/wbs/be-01/src/module-boundaries.test.ts`                                                        | exactly `"module/optimization/optimization.feature.ts: '../../repository/schedule-input-hash' reaches apps/wbs/be-01/src/repository/schedule-input-hash.ts"` and `"module/optimization/optimization.feature.ts: scheduleInputHash reaches libs/wbs/adapters/store-sqlite/src/schedule-input-hash.ts"`; `0 pass`, `1 fail`                                                               |
| 17  | slice 2 red, after 10.9                 | none; no port yet                        | `o/module.test.ts`; `wbs-be-01:typecheck`                                                             | `5 pass`, `2 fail`: `-   "inputHash": "port-hash",` and `-   "currentInputHash": "port-hash",` against `a2aad9dfa76c921e25b3204345d3216920dcf8787577905f5c9ac0637120ab11`; typecheck exit 1 with `TS2353: Object literal may only specify known properties, and 'hashInput' does not exist in type 'OptimizationCoordinatorOptions'.` at `module.test.ts:51:5` and `TS2339` at `:73:53` |
| 18  | slice 2 green, after 10.10              | none                                     | `bun test ./apps/wbs/be-01/src/module/optimization/`; the boundary file                               | `13 pass`, `0 fail` over 3 files: the module directory's 12 (`18 expect() calls`) and the boundary file's 1 (`4 expect() calls`)                                                                                                                                                                                                                                                        |
| 19  | `o/module.ts`                           | port                                     | the identity test and `hashes a Retry through the cache-key port installOptimization wires`           | `+   "inputHash": "module-hash",`, `+   "currentInputHash": "module-hash",`; `5 pass`, `2 fail`                                                                                                                                                                                                                                                                                         |
| 20  | `o/optimization.feature.ts`             | schema                                   | the boundary file                                                                                     | exactly `"…: '../../repository/schema' reaches apps/wbs/be-01/src/repository/schema.ts"` and `"…: SolverObjectiveName reaches libs/wbs/adapters/store-sqlite/src/schema.ts"`; `0 pass`, `1 fail`                                                                                                                                                                                        |
| 21  | `o/optimization.feature.ts`             | package                                  | the boundary file                                                                                     | exactly `"…: '@wbs/store-sqlite/schema' reaches libs/wbs/adapters/store-sqlite/src/schema.ts"`; `0 pass`, `1 fail`                                                                                                                                                                                                                                                                      |
| 22  | `o/contract.ts`                         | repo                                     | the boundary file                                                                                     | exactly `"module/optimization/contract.ts: '../../repository/optimization-admission' reaches apps/wbs/be-01/src/repository/optimization-admission.ts"`; `0 pass`, `1 fail`                                                                                                                                                                                                              |
| 23  | `o/contract.ts`                         | adapter                                  | the boundary file                                                                                     | exactly `"…: '@wbs/store-sqlite/optimization-admission' reaches libs/wbs/adapters/store-sqlite/src/optimization-admission.ts"`; `0 pass`, `1 fail`                                                                                                                                                                                                                                      |
| 24  | `o/contract.ts`                         | private                                  | the boundary file                                                                                     | exactly `"…: './solver-child-lifecycle' reaches apps/wbs/be-01/src/module/optimization/solver-child-lifecycle.ts"`; `0 pass`, `1 fail`                                                                                                                                                                                                                                                  |
| 25  | the boundary file                       | absent                                   | the boundary file                                                                                     | `error: Cannot read file '…/apps/wbs/be-01/tsconfig.absent.json'.`; `0 pass`, `1 fail`                                                                                                                                                                                                                                                                                                  |
| 26  | `apps/wbs/be-01/tsconfig.lib.json`      | invalid                                  | the boundary file                                                                                     | `error: refused tsconfig.lib.json: 6046`; `0 pass`, `1 fail`                                                                                                                                                                                                                                                                                                                            |
| 27  | the boundary file                       | paths                                    | the boundary file, positive control                                                                   | `Expected to contain: "libs/wbs/domain/domain/src/stored-vocabularies.ts"`; `0 pass`, `1 fail`                                                                                                                                                                                                                                                                                          |
| 28  | the boundary file                       | missing                                  | the boundary file                                                                                     | `error: the program holds no module/missing.ts`; `0 pass`, `1 fail`                                                                                                                                                                                                                                                                                                                     |
| 29  | the boundary file                       | scanned                                  | the boundary file, scanned-file control                                                               | `Expected to contain: "module/optimization/contract.ts"`, `Received: []`; `0 pass`, `1 fail`                                                                                                                                                                                                                                                                                            |
| 30  | slice 2 end                             | none                                     | be-01 unit; the six database files                                                                    | `528` over 51 (`E + 2` over `EF + 1`); `54` over 6                                                                                                                                                                                                                                                                                                                                      |
| 31  | **evidence**, slice 2 end               | none                                     | section 7's erased-body comparison against slice 1's feature                                          | exactly three changed lines: `scheduleInputHash(input) !== next.inputHash`, `const currentInputHash = scheduleInputHash(ask.input);`, `const inputHash = scheduleInputHash(ask.input);`, each now `this.options.hashInput(…)`                                                                                                                                                           |
| 32  | slice 3 red, unchanged tree             | none; `check.ts` does not exist          | `s/module.test.ts`                                                                                    | `error: Cannot find module './check'` — `0 pass`, `1 fail`, `1 error`                                                                                                                                                                                                                                                                                                                   |
| 33  | slice 3, after the moves, before 10.13  | none; the mapper keeps its old imports   | `wbs-be-01:typecheck`                                                                                 | exit 1; among the errors `s/solver-supervisor-spawner.ts:1:59 - error TS2307: Cannot find module './optimization-coordinator'`                                                                                                                                                                                                                                                          |
| 34  | slice 3 green                           | none                                     | `bun test ./apps/wbs/be-01/src/module/solver-supervisor/`                                             | `9 pass`, `0 fail`, `25 expect() calls`, 3 files                                                                                                                                                                                                                                                                                                                                        |
| 35  | slice 3, after 10.16                    | none                                     | row 2's bundles and greps; `production-entrypoint.test.ts`                                            | `main backend.solver-supervisor count=1`; `dev/main backend.solver-supervisor count=0 (grep exit 1)`; `backend.optimization count=1` in both; `2 pass`                                                                                                                                                                                                                                  |
| 36  | `s/module.ts`                           | tuple                                    | the private-binding test and the two label tests                                                      | `Received function did not throw`; `Expected to contain: "backend.solver-supervisor/supervisorOptions"`; message `DI_BAG_MISSING_DEPENDENCY: Cannot resolve "supervisorOptions"`; `2 pass`, `3 fail`                                                                                                                                                                                    |
| 37  | `s/module.ts`                           | label                                    | the two label tests                                                                                   | `3 pass`, `2 fail`                                                                                                                                                                                                                                                                                                                                                                      |
| 38  | `s/module.ts`                           | edge                                     | `hands the reserved attempt to the connector installSolverSupervisor wires`                           | `-     "searchWorkers": 2,`, `+     "searchWorkers": 1,`; `4 pass`, `1 fail`                                                                                                                                                                                                                                                                                                            |
| 39  | `s/check.ts`                            | bag                                      | `exposes only the contract exports from its installer`                                                | `+   "bag",`; `4 pass`, `1 fail`; typecheck exit 0                                                                                                                                                                                                                                                                                                                                      |
| 40  | `s/check.ts`                            | resolver                                 | the same test                                                                                         | `Expected: true`, `Received: false`; `4 pass`, `1 fail`; typecheck exit 0                                                                                                                                                                                                                                                                                                               |
| 41  | `s/solver-supervisor-spawner.ts`        | shim                                     | the boundary file                                                                                     | exactly `"module/solver-supervisor/solver-supervisor-spawner.ts: '../../service/optimization-coordinator' reaches apps/wbs/be-01/src/service/optimization-coordinator.ts"`; `0 pass`, `1 fail`                                                                                                                                                                                          |
| 42  | `s/solver-supervisor-spawner.ts`        | feature                                  | the boundary file                                                                                     | exactly `"…: '../optimization/optimization.feature' reaches apps/wbs/be-01/src/module/optimization/optimization.feature.ts"`; `0 pass`, `1 fail`                                                                                                                                                                                                                                        |
| 43  | slice 3 end                             | none                                     | be-01 unit; database files; kinds substitute; `cmp` of the moved client                               | `533` over 52 (`E + 5` over `EF + 1`); `54` over 6; `87 []`; identical                                                                                                                                                                                                                                                                                                                  |
| 44  | slice 4, `modules.json` rows alone      | none                                     | `pins exact pre-index tuples and passes observe lint from external trust`                             | `pilot-policy.test.ts:385`: `Expected: 20`, `Received: 22`; `0 pass`, `1 fail`                                                                                                                                                                                                                                                                                                          |
| 45  | slice 4, rows and boundaries            | none                                     | the same test                                                                                         | `pilot-policy.test.ts:422`: `Expected: true`, `Received: false`; `0 pass`, `1 fail`                                                                                                                                                                                                                                                                                                     |
| 46  | slice 4, `pilotPaths` and READMEs added | none                                     | the same test                                                                                         | `1 pass`, `0 fail`                                                                                                                                                                                                                                                                                                                                                                      |
| 47  | slice 4, prose pin unchanged            | none; the registration alone moves it    | the whole `pilot-policy.test.ts`                                                                      | `refuses prose facts presented as applicable checks` fails: `Received: "applicable check has no executable authority in apps/wbs/be-01/src/module/optimization/README.md: check.be-01.test (external-consumer)\n"`; `20 pass`, `1 fail`, `309 expect() calls`                                                                                                                           |
| 48  | slice 4 green                           | 10.22's pin moved                        | the whole `pilot-policy.test.ts`                                                                      | `21 pass`, `0 fail`, `309 expect() calls` (baseline `21`/`0`/`307`: one more per-boundary assertion each); 288 s                                                                                                                                                                                                                                                                        |
| 49  | slice 4, legacy pin unchanged           | none                                     | `every legacy source occurrence and relevant text family is pinned`                                   | `historical policy selector or baseline` `67` → `71`, `occurrences` `285` → `289`, digest `687c123b…` → `8d9667b7d195746954849db31d5e6e106858109737d058581c5d33b4e7097d2e`; `Expected - 3` / `Received + 3`; `0 pass`, `1 fail`                                                                                                                                                         |
| 50  | slice 4, after 10.23                    | none                                     | the same test                                                                                         | `1 pass`                                                                                                                                                                                                                                                                                                                                                                                |
| E1  | **evidence**, planner-observed          | none                                     | `optimization-spawn-handshake.proc.db.test.ts`, inside `codex sandbox` (workspace-write, network off) | `error: spawn-handshake condition did not arrive`, `0 pass`, `1 fail`; outside the sandbox `1 pass` — why it is planner-only                                                                                                                                                                                                                                                            |
| E2  | **evidence**, planner-observed          | none                                     | `app.routes.test.ts` inside the same sandbox                                                          | `EPERM: operation not permitted, listen` — the same sandbox reproduces E6's reason; the six database files pass in it (`54` over 6)                                                                                                                                                                                                                                                     |

Rows 10, 11, 39 and 40 give the counts of `module.test.ts` alone, the file slices 1 and 3 step 7 run; a run over the whole module directory reads `10 pass, 1 fail` (Optimization) and `8 pass, 1 fail` (Supervisor).

Each module assertion has its own mutation: tuple and label are independent (the label fault leaves the
private-binding test green); bag and resolver split the installer test's two assertions; edge, sink
and port break one real provider edge each. Each boundary route clause has its own single-violation
fault (rows 20-24, 41, 42), and each guard of the check its own (rows 25-29). Rows 12 and 13 split
the clock scan's two effects.

## 7. Slices

Run every test with `env -u CLAUDECODE -u CLAUDE_CODE_ENTRYPOINT -u AGENT` and prefix Nx with
`NX_DAEMON=false`. Keep exit statuses with
`if cmd >"$log" 2>&1; then status=0; else status=$?; fi; printf 'exit=%s\n' "$status" >>"$log"`;
never read a status through `tee`, never `|| true`. Start lint, typecheck and format targets the
same way and poll their logs (preamble rule 19). Scratch lives only under `"$TMPDIR"`, faults and
failing output under `"$TMPDIR/evidence"`; `verify.md` cites basenames only. You never run
`git add`, `git commit`, `git mv` or any other command that changes Git state (`git show`,
`git diff` and `git ls-files` only read): moves are `cp` and `mv`, and the planner stages them. A
fault is injected on a file first copied to `"$TMPDIR"`, observed, then restored with `cp` from that
copy and proved with `cmp`; save each fault as a patch (`diff -u "$TMPDIR/<copy>" <file>` while it is
in place, with the README's `if diff …; then …; else test $? -eq 1; fi` form) and its failing output
beside it. Every step 0 opens with `base=$(git rev-parse HEAD)` and an empty-status check; every
count compared (`K`, `E`, `EF`, `D`, `DF`, `M`, `B`, `T`, `TF`, `P`, `N`) is assigned in the slice that
compares it, and the same names mean the same commands in every slice. `o` is
`apps/wbs/be-01/src/module/optimization`, `s` is `apps/wbs/be-01/src/module/solver-supervisor`, `b` is
`apps/wbs/be-01/src`.

Apply the numbered patch from section 10 under `set -e`, running `git apply --check <file>` and then `git apply <file>`. A listing is
written verbatim as the file's whole content. After appending to `verify.md`, run
`GSETTINGS_BACKEND=memory bunx prettier --write openspec/changes/adopt-di-composition/verify.md`
before the format check. Strip terminal colour codes before quoting a fragment
(`sed 's/\x1b\[[0-9;]*m//g'`).

**The helpers.** Write both once per attempt:

```sh
set -euo pipefail
cat >"$TMPDIR/fault.py" <<'PY'
import sys
path, occurrence, old, new = sys.argv[1], int(sys.argv[2]), sys.argv[3], sys.argv[4]
lines = open(path).read().split('\n')
hits = [index for index, line in enumerate(lines) if line == old]
if len(hits) < occurrence:
    sys.exit(f'{path}: {len(hits)} line(s) equal {old!r}, wanted occurrence {occurrence}')
lines[hits[occurrence - 1]] = new
open(path, 'w').write('\n'.join(lines))
PY
cat >"$TMPDIR/erase.ts" <<'TS'
const transpiler = new Bun.Transpiler({ loader: 'ts' });
const [path] = Bun.argv.slice(2);
if (path === undefined) throw new Error('usage: erase.ts <file>');
const code = transpiler.transformSync(await Bun.file(path).text());
process.stdout.write(
  code.replace(/^import [\s\S]*?;\n/gm, '').replace(/^export (\{[\s\S]*?\}|\*) from [^;]+;\n/gm, ''),
);
TS
```

A fault of section 6 is `python3 "$TMPDIR/fault.py" <file> <occurrence> '<exact line>' $'<replacement>'`
(write a newline inside the replacement as `\n`). An exact line or replacement that contains `'` is
passed in double quotes (`"…"`), or with `\'` inside `$'…'`; for example row 10 is
`python3 "$TMPDIR/fault.py" "$o/check.ts" 1 "  return { optimizer: bag.resolve('optimizer') };" $'  const exposed = { optimizer: bag.resolve(\'optimizer\'), bag };\n  return exposed;'`.
Rows 11, 19, 28, 29, 39 and 40, and every other fault whose line holds a `'`, take the same form. A _prepend_ is
`{ printf '%s\n' '<line>'; cat <file>; } >"$TMPDIR/prepended.ts"` followed by
`cp "$TMPDIR/prepended.ts" <file>`. `erase.ts` is Bun's own TypeScript transpiler with every `import`
and `export … from` statement removed from its output: two files whose erased bodies are equal run the
same statements.

**The shared baseline block.** Slices 1 to 3 record their baselines with this block, `<n>` their
slice number; the lint and typecheck run first on purpose (addendum 14).

```sh
set -euo pipefail
mkdir -p "$TMPDIR/evidence"
n=<n>
log="$TMPDIR/evidence/slice$n-lint-typecheck-baseline.log"
if NX_DAEMON=false bunx nx run-many -t lint,typecheck -p wbs-be-01 --skip-nx-cache >"$log" 2>&1; then status=0; else status=$?; fi; printf 'exit=%s\n' "$status" >>"$log"
log="$TMPDIR/evidence/slice$n-be01-unit-baseline.log"
if (cd apps/wbs/be-01 && env -u CLAUDECODE -u CLAUDE_CODE_ENTRYPOINT -u AGENT bun test $(find src -name '*.test.ts' ! -name '*.db.test.ts' ! -name 'app.routes.test.ts' | sort)) >"$log" 2>&1; then status=0; else status=$?; fi; printf 'exit=%s\n' "$status" >>"$log"
tail -5 "$log"
log="$TMPDIR/evidence/slice$n-be01-db-baseline.log"
if (cd apps/wbs/be-01 && env -u CLAUDECODE -u CLAUDE_CODE_ENTRYPOINT -u AGENT bun test ./src/service/optimization-coordinator.db.test.ts ./src/service/optimization-cancel.two-coordinator.db.test.ts ./src/service/optimization-events.db.test.ts ./src/service/optimization-restart.db.test.ts ./src/service/solver-child-lifecycle.db.test.ts ./src/services.db.test.ts) >"$log" 2>&1; then status=0; else status=$?; fi; printf 'exit=%s\n' "$status" >>"$log"
tail -5 "$log"
for entry in main dev/main; do
  name=$(printf '%s' "$entry" | tr / -)
  log="$TMPDIR/evidence/slice$n-$name-bundle-red.log"
  bundle="$TMPDIR/evidence/slice$n-$name-red.js"
  if bun build "apps/wbs/be-01/src/$entry.ts" --target=bun --outfile="$bundle" >"$log" 2>&1; then status=0; else status=$?; fi; printf 'exit=%s\n' "$status" >>"$log"
  test -f "$bundle"
  for label in backend.optimization backend.solver-supervisor; do
    if count=$(grep -cF "$label" "$bundle"); then echo "$entry $label count=$count"; else status=$?; test "$status" -eq 1; echo "$entry $label count=0 (grep exit 1)"; fi
  done
done
```

Expect `exit=0` in all five logs. Call the be-01 unit pass count `E` and file count `EF`
(`app.routes.test.ts` and the two `*.proc.db.test.ts` suites are the planner's), and the database
pass count `D` and file count `DF` (observed `54` over 6 in every slice). A slice's `-green` bundle
rerun is the same loop with `-green` in place of `-red` in both file names.

**The kinds substitute.** `tools/tool-devsync/src/service-kinds.test.ts` compares `kinds.json` to
`git ls-files`, which the planner's staging settles. Run this filesystem substitute instead:

```sh
python3 -c "import json,os;e=json.load(open('docs/code-organization/kinds.json'))['entries'];print(len(e),[x['path'] for x in e if not os.path.isfile(x['path'])])"
```

### Slice 1 — Seal Optimization as a feature module and install it from `buildServices`

**Step 0.**

```sh
set -euo pipefail
base=$(git rev-parse HEAD); echo "base=$base"
test -z "$(git status --porcelain --untracked-files=all)" && echo "gate: clean tree"
test ! -e apps/wbs/be-01/src/module/optimization && echo "gate: module absent"
test -f libs/wbs/application/core/src/module/plan-commands/check.ts && echo "gate: G landed"
b=apps/wbs/be-01/src
wc -l < "$b/service/optimization-coordinator.ts"
wc -l < "$b/service/solver-child-lifecycle.ts"
grep -cF "coordinator = new OptimizationCoordinator({" "$b/services.ts"
python3 -c "import json;print(len(json.load(open('docs/code-organization/kinds.json'))['entries']))"
```

Expect `base=…`, the three gate lines, `737`, `106`, `1`, then a number: call it `K` (observed `88`).
Write the helpers, then run the shared baseline block with `n=1` (observed `E=520` over `EF=49`,
`D=54` over `DF=6`; every bundle count `0`, row 2). This slice ends at `E + 6` over `EF + 1`, `D` over
`DF`, and `K`.

1. `mkdir -p "$o"`, create `module.test.ts` there from 10.1 verbatim, and run
   `bun test ./apps/wbs/be-01/src/module/optimization/module.test.ts`. Expect row 1. Save the log.
   This red is evidence, not a commit.
2. Move the code. From the repository root:

```sh
set -euo pipefail
b=apps/wbs/be-01/src
o="$b/module/optimization"
cp "$b/service/optimization-coordinator.ts" "$o/optimization.feature.ts"
cp "$b/service/solver-child-lifecycle.ts" "$o/solver-child-lifecycle.ts"
cp "$b/service/optimized-schedule-reader.ts" "$o/optimized-schedule-reader.ts"
mv "$b/service/optimized-schedule-reader.test.ts" "$o/optimized-schedule-reader.test.ts"
```

Then apply 10.2's diff (four files: import lines, and the type declarations that move verbatim into
the contract), and replace the three former paths' content with 10.3's shims. The `mv` is an
**authorised deletion** of the old test path: its five tests must exist at exactly one path.

3. Create `contract.ts`, `module.ts`, `check.ts` and `README.md` in `$o` from 10.4 verbatim (no
   `Proof:` comments; no `module-index` block — slice 4 adds it). Run
   `bun test ./apps/wbs/be-01/src/module/optimization/` → row 3.
4. Apply 10.5's diff (`services.ts` installs through `installOptimization`; three `kinds.json` rows
   rewritten in place). Rerun the bundle loop with `-green` names → row 5.
5. Row 4, the gap: copy `$o/optimization.feature.ts` to `"$TMPDIR"`, inject the **clock** fault, run
   `bun test ./apps/wbs/be-01/src/service/clock.test.ts` → `4 pass`, restore with `cp`, prove with
   `cmp`. Save the patch and log. Then apply 10.6's diff (`clock.test.ts` scans every backend module
   directory and reads the moved coordinator) and rerun → `4 pass`.
6. `wbs-be-01` lint and typecheck under the status wrapper → exit 0. Only rule-17 diagnostics
   (`simple-import-sort/*`, `prettier/prettier`) may be fixed with `bunx eslint --fix` on files this
   slice owns; anything else is a stop.
7. The negatives, **one at a time, each restored and `cmp`-proved before the next**: rows 6-11
   against `bun test ./apps/wbs/be-01/src/module/optimization/module.test.ts` (for rows 10 and 11 also
   run `wbs-be-01:typecheck` on the mutated tree and record its exit 0); rows 12 (the **clock** fault
   again) and 13 (the **scan** fault) against `clock.test.ts`.
8. Only now apply 10.7's diff: the Proof comments in `module.ts`, `check.ts` and `clock.test.ts`.
   Change the date only if yours differs, and change a fragment only if what you saw differs (then
   record the difference).
9. Row 15, the erased-body comparison, with `base` set to step 0's value:

```sh
set -euo pipefail
b=apps/wbs/be-01/src
o="$b/module/optimization"
for pair in optimization-coordinator:optimization.feature solver-child-lifecycle:solver-child-lifecycle; do
  before=${pair%%:*}; after=${pair##*:}
  git show "$base:$b/service/$before.ts" >"$TMPDIR/erase-before-$before.ts"
  bun "$TMPDIR/erase.ts" "$TMPDIR/erase-before-$before.ts" >"$TMPDIR/evidence/slice1-erased-before-$before.js"
  bun "$TMPDIR/erase.ts" "$o/$after.ts" >"$TMPDIR/evidence/slice1-erased-after-$before.js"
  cmp "$TMPDIR/evidence/slice1-erased-before-$before.js" "$TMPDIR/evidence/slice1-erased-after-$before.js"
  echo "$before body identical"
done
```

Expect `optimization-coordinator body identical` and `solver-child-lifecycle body identical`. A
`cmp` difference is a stop: the move changed a statement.

10. The kinds substitute → `88 []` (`K` unchanged, no row naming a missing file).
11. Closing checks, each under the status wrapper: the be-01 unit command → `E + 6` over `EF + 1`
    (observed `526` over 50); the database command → `D` over `DF`; `bun test ./apps/wbs/be-01/src/service/clock.test.ts`
    → `4 pass`; `bun test ./apps/wbs/be-01/src/production-entrypoint.test.ts` → `2 pass`;
    `wbs-be-01` lint and typecheck → exit 0; `test "$(ls "$o" | wc -l)" -eq 9`;
    `GSETTINGS_BACKEND=memory bunx nx format:check --all` → exit 0.
12. Append to `openspec/changes/adopt-di-composition/verify.md` a `### Optimization, Slice 1 — <date>`
    section: `base`, `K`, `E`/`EF`, `D`/`DF`, rows 1-5, every fault of rows 6-13 with its fragment and
    evidence basenames, the erased-body result, the kinds substitute, and one line: "The feature still
    takes the SQLite `db` and calls the repository functions directly (K3, recorded in `contract.ts`,
    tracked under 3.6 and 7.4)". Prettier on it, then rerun the format check.
13. Hand-over: section 12's slice-1 modified and deleted paths must equal
    `git diff --name-only "$base"`, and its new paths `git ls-files --others --exclude-standard`.

Planner commit: `refactor(be-01): seal Optimization as a backend feature module`. The planner stages
with `git add -A` over exactly section 12's paths; Git's rename detection reports
`optimized-schedule-reader.test.ts` as a rename. The planner then runs `tool-devsync:test` whole
(three `kinds.json` rows) and the whole `wbs-be-01:test` (section 8).

### Slice 2 — Inject the cache-key port and add be-01's import-route check

**Step 0.**

```sh
set -euo pipefail
base=$(git rev-parse HEAD); echo "base=$base"
test -z "$(git status --porcelain --untracked-files=all)" && echo "gate: clean tree"
test -f apps/wbs/be-01/src/module/optimization/check.ts && echo "gate: slice 1 landed"
test ! -e apps/wbs/be-01/src/module-boundaries.test.ts && echo "gate: no be-01 route check yet"
grep -cF "scheduleInputHash(" apps/wbs/be-01/src/module/optimization/optimization.feature.ts
grep -c "new OptimizationCoordinator({" apps/wbs/be-01/src/service/optimization-coordinator.db.test.ts
```

Expect `base=…`, the three gate lines, `3`, `7`. Write the helpers, then run the shared baseline block
with `n=2` (observed `E=526` over `EF=50`, `D=54` over `DF=6`; `backend.optimization count=1` in both
bundles, `backend.solver-supervisor` `0`). This slice ends at `E + 2` over `EF + 1` and `D` over `DF`.

1. Create `apps/wbs/be-01/src/module-boundaries.test.ts` from 10.8 verbatim and run
   `bun test ./apps/wbs/be-01/src/module-boundaries.test.ts` → row 16 (about four seconds). Save it.
   This red on the unchanged feature is the check's own first observation.
2. Apply 10.9's diff (`o/module.test.ts`: the `hashInput` requirement and host key, the new Retry case,
   and `inputHash` in the identity case). Run `bun test ./apps/wbs/be-01/src/module/optimization/module.test.ts`
   and `wbs-be-01:typecheck`, each under the status wrapper → row 17. Save both. This red is evidence,
   not a commit.
3. Apply 10.10's diff (the port: `contract.ts`, the feature's three expressions and its option,
   `module.ts`, `check.ts`, the README sentence, `services.ts`, and one `hashInput: scheduleInputHash,`
   in each of the fourteen database-test constructions, plus that import in the spawn-handshake suite).
   Run `bun test ./apps/wbs/be-01/src/module/optimization/ ./apps/wbs/be-01/src/module-boundaries.test.ts`
   → row 18.
4. `wbs-be-01` lint and typecheck → exit 0; rule-17 fixes only.
5. The negatives, one at a time, each restored and `cmp`-proved: row 19 against the module test;
   rows 20-29 against `bun test ./apps/wbs/be-01/src/module-boundaries.test.ts`. Each of rows 20-24 must
   show **exactly** the violation(s) named, no more.
6. Only now apply 10.11's diff (the Proofs in `module.ts` and the boundary file).
7. Row 31, with `base` set to step 0's value:

```sh
set -euo pipefail
o=apps/wbs/be-01/src/module/optimization
git show "$base:$o/optimization.feature.ts" >"$TMPDIR/erase-before-feature.ts"
bun "$TMPDIR/erase.ts" "$TMPDIR/erase-before-feature.ts" >"$TMPDIR/evidence/slice2-erased-before.js"
bun "$TMPDIR/erase.ts" "$o/optimization.feature.ts" >"$TMPDIR/evidence/slice2-erased-after.js"
log="$TMPDIR/evidence/slice2-erased.diff"
if diff "$TMPDIR/evidence/slice2-erased-before.js" "$TMPDIR/evidence/slice2-erased-after.js" >"$log"; then status=0; else status=$?; fi
test "$status" -eq 1
grep -c '^[<>]' "$log"
cat "$log"
```

Expect `6` and exactly three `<`/`>` pairs, each pair differing only in `scheduleInputHash(` →
`this.options.hashInput(` (section 15 pastes the rehearsed output). Anything else is a stop.

8. Closing checks, each under the status wrapper: the be-01 unit command → `E + 2` over `EF + 1`
   (observed `528` over 51); the database command → `D` over `DF`; `wbs-be-01` lint and typecheck →
   exit 0; the format check → exit 0.
9. Append `### Optimization cache-key port, Slice 2 — <date>` to `verify.md`: `base`, `E`/`EF`,
   `D`/`DF`, rows 16-18, every fault of rows 19-29 with fragments and evidence basenames, the
   erased-body diff, and the line: "`module-boundaries.test.ts` resolves module specifiers and
   identifiers; a member selected by string key out of an allowed barrel is its stated residual".
   Prettier on it, then the format check.
10. Hand-over as in slice 1, against section 12's slice-2 lists.

Planner commit: `refactor(be-01): inject the Optimization cache-key port and check its import routes`.
The planner then runs the whole `wbs-be-01:test`, which includes the spawn-handshake suite this slice
edits (section 8).

### Slice 3 — Seal the Solver supervisor as a repository module and install it from `main.ts`

**Step 0.**

```sh
set -euo pipefail
base=$(git rev-parse HEAD); echo "base=$base"
test -z "$(git status --porcelain --untracked-files=all)" && echo "gate: clean tree"
test -f apps/wbs/be-01/src/module-boundaries.test.ts && echo "gate: slice 2 landed"
test ! -e apps/wbs/be-01/src/module/solver-supervisor && echo "gate: module absent"
b=apps/wbs/be-01/src
wc -l < "$b/service/solver-supervisor-client.ts"
wc -l < "$b/service/solver-supervisor-spawner.ts"
head -1 "$b/service/solver-supervisor-spawner.ts"
python3 -c "import json;print(len(json.load(open('docs/code-organization/kinds.json'))['entries']))"
```

Expect `base=…`, the three gate lines, `277`, `47`,
`import type { ReservedSolverChild, ReservedSpawner } from './optimization-coordinator';`, then `K`
(observed `88`). Write the helpers, then run the shared baseline block with `n=3` (observed `E=528`
over `EF=51`, `D=54` over `DF=6`; `backend.optimization count=1` in both bundles,
`backend.solver-supervisor count=0` in both). This slice ends at `E + 5` over `EF + 1`, `D` over `DF`
and `K - 1`.

1. `mkdir -p "$s"`, create `module.test.ts` there from 10.12 verbatim, and run
   `bun test ./apps/wbs/be-01/src/module/solver-supervisor/module.test.ts` → row 32. Save it.
2. Move the code:

```sh
set -euo pipefail
b=apps/wbs/be-01/src
s="$b/module/solver-supervisor"
cp "$b/service/solver-supervisor-client.ts" "$s/solver-supervisor.repository.ts"
mv "$b/service/solver-supervisor-client.test.ts" "$s/solver-supervisor.repository.test.ts"
mv "$b/service/solver-supervisor-spawner.ts" "$s/solver-supervisor-spawner.ts"
mv "$b/service/solver-supervisor-spawner.test.ts" "$s/solver-supervisor-spawner.test.ts"
```

Run `wbs-be-01:typecheck` under the status wrapper → row 33 (exit 1: the moved mapper still imports the
coordinator by its old relative path). Save it; it is evidence, not a commit. Then apply 10.13's diff
(import lines of the three moved files; the copied repository file needs none), and replace
`service/solver-supervisor-client.ts`'s content with 10.14's shim. The three `mv`s are **authorised
deletions**: the mapper's only production importer is `main.ts`, which step 4 moves to the installer,
and each test must exist at exactly one path.

3. Create `contract.ts`, `module.ts`, `check.ts` and `README.md` in `$s` from 10.15 verbatim (no
   `Proof:` comments; no `module-index` block). Run `bun test ./apps/wbs/be-01/src/module/solver-supervisor/`
   → row 34.
4. Apply 10.16's diff (`main.ts` installs through `installSolverSupervisor`; `kinds.json` rewrites the
   client row to a shim and removes the mapper's). Rerun the bundle loop with `-green` names, then
   `bun test ./apps/wbs/be-01/src/production-entrypoint.test.ts` → row 35.
5. Apply 10.17's diff (the boundary file's Supervisor rule, its JSDoc sentence and the scanned-file
   control for the mapper). Rerun `bun test ./apps/wbs/be-01/src/module-boundaries.test.ts` → `1 pass`.
6. `wbs-be-01` lint and typecheck → exit 0; rule-17 fixes only.
7. The negatives, one at a time, each restored and `cmp`-proved: rows 36-40 against
   `bun test ./apps/wbs/be-01/src/module/solver-supervisor/module.test.ts` (rows 39 and 40 also with
   `wbs-be-01:typecheck` on the mutated tree, exit 0); rows 41 and 42 against the boundary file.
8. Only now apply 10.18's diff (the Proofs in `s/module.ts`, `s/check.ts` and the boundary file).
9. `cmp "$s/solver-supervisor.repository.ts" <(git show "$base:apps/wbs/be-01/src/service/solver-supervisor-client.ts")`
   → exit 0 (the repository file moved unchanged); the kinds substitute → `87 []` (`K - 1`).
10. Closing checks, each under the status wrapper: the be-01 unit command → `E + 5` over `EF + 1`
    (observed `533` over 52); the database command → `D` over `DF`; the entrypoint test → `2 pass`;
    `wbs-be-01` lint and typecheck → exit 0; `test "$(ls "$s" | wc -l)" -eq 9`; the format check → exit 0.
11. Append `### Solver supervisor, Slice 3 — <date>` to `verify.md`: `base`, `K` before and after,
    `E`/`EF`, `D`/`DF`, rows 32-35, every fault of rows 36-42 with fragments and evidence basenames, the
    `cmp` result, and the line: "The mapper keeps no former path; its `kinds.json` repository row is
    removed, the module README names it private support". Prettier on it, then the format check.
12. Hand-over as in slice 1, against section 12's slice-3 lists.

Planner commit: `refactor(be-01): seal the Solver supervisor as a backend repository module`. The
planner then runs `tool-devsync:test` whole (one row rewritten, one removed) and the whole
`wbs-be-01:test` (section 8).

### Slice 4 — Register both modules in the wiki content-review pilot and record the tasks

**Step 0.**

```sh
set -euo pipefail
base=$(git rev-parse HEAD); echo "base=$base"
test -z "$(git status --porcelain --untracked-files=all)" && echo "gate: clean tree"
git log -1 --format=%H -- apps/wbs/be-01/src/module/solver-supervisor/module.ts
python3 -c "import json;print(len(json.load(open('docs/wiki-policy/modules.json'))['modules']))"
python3 -c "import json;print(len(json.load(open('docs/wiki-policy/policy.json'))['boundaries']))"
git ls-tree 7851161bf96312750d07b933ca5d42b75ce575c7 -- apps/be-01/src/service/optimization-coordinator.ts
git ls-tree 7851161bf96312750d07b933ca5d42b75ce575c7 -- apps/be-01/src/service/solver-supervisor-client.ts
```

Expect `base=…`, the gate, a commit hash (slice 3's), `M` and `B` (observed `20` and `20`), then
exactly `100644 blob 5a8c8f54f430cd67e29d12d3f35b4d77a2d9ae39	apps/be-01/src/service/optimization-coordinator.ts`
and `100644 blob 31b66e999d627f2b2cd2709893c449dcfab8b3f8	apps/be-01/src/service/solver-supervisor-client.ts`.
If either line is missing or differs, stop. Then, before any edit, each under the status wrapper:

```sh
NX_DAEMON=false bunx nx run-many -t typecheck -p tool-devsync,twilight-burokrat --skip-nx-cache
NX_DAEMON=false bunx nx run twilight-burokrat:lint:source --skip-nx-cache
NX_DAEMON=false bunx nx run tool-devsync:lint --skip-nx-cache
(cd apps/wiki/cli && TOOL_WIKI_TRUSTED_NODE_MODULES=$PWD/../../../node_modules timeout 900 env -u CLAUDECODE -u CLAUDE_CODE_ENTRYPOINT -u AGENT bun test --preload ../../../tools/test/scratch/preload.ts src/policy/pilot-policy.test.ts)
env -u CLAUDECODE -u CLAUDE_CODE_ENTRYPOINT -u AGENT bun test ./tools/tool-devsync/src/repo-namespacing-handoff.test.ts -t "every legacy source occurrence"
```

Expect exit 0 for all. Call the pilot file's tests, failures and `expect()` calls `T`, `TF`, `P`
(observed `21`, `0`, `307`; the run takes about 300 seconds). The legacy pin passes (`1 pass`). Run the
OpenSpec validation standard block and call `passed` `N` (observed `114`).

**Registration, in the order it must be observed.** The pilot suite clones committed `HEAD` and
overlays only `pilotPaths` from the working tree (`pilot-policy.test.ts:30-58`); slices 1 to 3 are
committed, so both modules' files are in `HEAD`, and their READMEs there have no `module-index` block
yet. The filtered command is

```sh
(cd apps/wiki/cli && TOOL_WIKI_TRUSTED_NODE_MODULES=$PWD/../../../node_modules timeout 900 env -u CLAUDECODE -u CLAUDE_CODE_ENTRYPOINT -u AGENT bun test --preload ../../../tools/test/scratch/preload.ts src/policy/pilot-policy.test.ts -t "pins exact pre-index tuples")
```

(about 35 seconds).

1. Apply 10.19 (`modules.json`: two rows, sorted around E6's). Run the filtered command → the
   PARITY red, row 44. Save it.
2. Apply 10.20 (`policy.json`: two boundaries appended last). Rerun → the DISCOVERED-INDEX red, row 45.
   Save it.
3. Apply 10.21 whole (the two `pilotPaths` entries around E6's, and each README's `module-index` block,
   `check.be-01.test` sentence and "Wiki registration"; the Optimization README also names the
   Supervisor as a consumer). Rerun → row 46.
4. Rerun the **whole** pilot file → row 47: exactly `refuses prose facts presented as applicable
checks` fails, naming the Optimization README. Save it.
5. Apply 10.22 (the prose pin and its note). Rerun the whole pilot file → row 48: `T` tests, `TF`
   failures, `P + 2` assertions.
6. Rerun the legacy-pin test **with the pin unchanged** → red (row 49). Save it. Only then apply
   10.23 (the numbers), rerun → `1 pass` (row 50), and then apply 10.24 (the Proof comment). No other
   pinned literal in that file may move; if one does, stop. If the observed digest differs from row
   49's, stop: the tree differs from the rehearsal.
7. Apply 10.25 (`tasks.md`: 1.5, 1.6 and 4.2 ticked with dated notes; 3.6's dated note, **not ticked**;
   E6's 4.2 sentence "Supervisor is not landed, so not ticked" becomes "Supervisor was not landed then";
   7.5's running note extended).
8. Rerun step 0's run-many typecheck, `twilight-burokrat:lint:source` and `tool-devsync:lint` →
   exit 0; rerun the legacy-pin test alone → `1 pass`. Do **not** run
   `repo-namespacing-handoff.test.ts` whole: its `production index checker resolves current Markdown
links` test spawns `check-indexes working`, which writes Git objects, so the whole file is
   planner-only (section 8). The OpenSpec block → `passed` `N`, `failed` `0`.
9. Append `### Optimization and Solver supervisor registration, Slice 4 — <date>` to `verify.md`:
   `base`, `M`, `B`, both frozen tuples, rows 44-47 with evidence basenames, `T`/`TF`/`P` before and
   after, rows 49 and 50, the three checks, `N`. Prettier on it, then
   `GSETTINGS_BACKEND=memory bunx nx format:check --all` → exit 0.
10. Hand-over as in slice 1, against section 12's slice-4 lists.

Planner commit: `docs(be-01): register Optimization and the Solver supervisor in the wiki content-review pilot`.

**Planner-only, after this commit.** `bun run apps/wiki/cli/src/cli.ts check-indexes committed <repository> <slice 4 commit>`
is **index validation** (`checkIndexes`), not the `MOD-LAYOUT` rule. Rehearsed against the throwaway
slice-4 commit: exit 0, 26 indexes, `module.backend.optimization` and `module.backend.solver-supervisor`
with eight members each and `applicableChecks` `["check.be-01.test"]`; `reviewDebt` empty.

## 8. Planner-only checks

| Check                                                                                                                                                                                             | Why the planner's                                                                                               | Observed on the rehearsed tree                                                                                                                                    |
| ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Moved-code identity: copy the `$base` versions of every moved file to scratch, apply 10.2 and 10.13 to them, and `cmp` with the committed module files; rerun section 7's erased-body comparisons | Proves the moved bodies differ only in 10.2's and 10.13's lines, and the port only in its three expressions     | section 15's script reproduces every tree; erased bodies identical (slice 1) and three lines apart (slice 2)                                                      |
| `NX_DAEMON=false env -u CLAUDECODE -u CLAUDE_CODE_ENTRYPOINT -u AGENT bunx nx run tool-devsync:test --skip-nx-cache`, staged                                                                      | Writes Git objects; `service-kinds.test.ts` needs the staged tree (slices 1 and 3 change `kinds.json`)          | slice-4 rehearsal commit: `366 pass`, `0 fail` over 25 files, exit 0 (37 s); slices 1 and 3 **not run** separately                                                |
| `(cd apps/wbs/be-01 && bun test)` (the whole `wbs-be-01:test` command, without coverage)                                                                                                          | Opens SQLite databases, spawns processes, and holds `app.routes.test.ts` and the two `*.proc.db.test.ts` suites | `1110 pass`, `1 skip`, `0 fail` over 95 files on the slice-4 rehearsal commit (97 s); `optimization-spawn-handshake.proc.db.test.ts` alone `1 pass` after slice 2 |
| `apps/wiki/cli` `trusted-policy`, `relocation-activation`, `committed-target-facts`, `classification`, `activation`, `gate-entrypoints` and `release` test files together                         | They read `modules.json` or `policy.json`                                                                       | `187 pass`, `0 fail` on the slice-4 rehearsal commit (209 s)                                                                                                      |
| `check-indexes committed` on slice 4                                                                                                                                                              | Index validation, not MOD-LAYOUT                                                                                | 26 indexes, both new modules with eight members, no review debt                                                                                                   |
| `bun test ./tools/tool-devsync/src/repo-namespacing-handoff.test.ts`, the whole file                                                                                                              | Its `production index checker resolves current Markdown links` test spawns `check-indexes working`              | the executor runs only `-t "every legacy source occurrence"`; the whole file ran green inside the `tool-devsync:test` row above                                   |
| `NX_DAEMON=false bunx nx run twilight-burokrat:test` and `:test:package`, and `apps/wiki/cli`'s packaging suites                                                                                  | Whole listener suite; package suites listen and read the policy files                                           | **not run**                                                                                                                                                       |
| `bin/h2puni-gate.sh <sha>`                                                                                                                                                                        | Host-wide heavy lock                                                                                            | **not run**                                                                                                                                                       |

This table supplements the batch-1 README's "Integration verification" matrix.

**Stage the moves before `tool-devsync:test`.** `repo-namespacing-handoff.test.ts` enumerates
`git ls-files` and reads those paths from disk, so on a tree where slice 1's or slice 3's `mv` is not
yet staged it throws `ENOENT` on the moved test's former path; the planner runs that target only after
`git add -A` over section 12's paths.

**Between slices 1 and 4** each new module directory holds a `.feature.ts` or `.repository.ts` file and
a README with no `module-index` block, which the Burokrat rule model's `MOD-LAYOUT` observation reports
as "module directory declares no wiki index", as for E5-G; slice 4 closes it. The blocks are withheld on
purpose: with them in `HEAD`, slice 4's DISCOVERED-INDEX red could not be observed.

**Known race, not this packet's.** If `apps/wiki/cli/src/admission/claims.db.test.ts` ›
`bounds terminal lock contention and retries until a held write commits` fails, record it and rerun
that file once.

## 9. What the next 040.6 packets should be

1. **Optimization's repository ports (closes task 3.6).** First a written state machine of the
   coordinator's admission, launch, heartbeat, cancel, restart and retry, with its invariants; then an
   `fc.asyncModelRun` model-based test over a fake repository port and a scheduler, with re-entrant
   requests from inside callbacks, partial acquisition and controlled timeouts, proven by four
   sabotages with pasted shrunk counterexamples (addendum 16); only then queue, generation, cache,
   slot (admission, bind, heartbeat, release, drain) and outcome ports replacing the feature's `db`,
   its fourteen repository functions and the lifecycle's two, with `@wbs/store-sqlite` implementing them in
   `services.ts`, and the fourteen test constructions moved to the ports. Widen
   `module-boundaries.test.ts`'s first rule to every `libs/wbs/adapters/` and be-01 `repository/` file.
2. **Task 6.2's domain moves** for `solver-exit-outcome.ts` and `solver-request-pair.ts`, which the
   feature and the Supervisor's test still import through `service/`.
3. **Retire the shims** whose importers can move (task 7.1): `app.ts` and `dev/local-solver-spawner.ts`
   can name the Optimization contract and feature directly; the Supervisor scripts the module's
   repository file.

## 10. Exact content

The [packet input archive](composition-plan-inputs.zip) contains the numbered listings and patches. Read one with `unzip -p composition-plan-inputs.zip 040-6-h-optimization/01.listing`, or extract this packet with the [reader](read-composition-inputs.py).

`o` below is `apps/wbs/be-01/src/module/optimization`, `s` is
`apps/wbs/be-01/src/module/solver-supervisor`. Listings are complete file contents; diffs apply with
`git apply` from the repository root.

### 10.1 `o/module.test.ts` (slice 1 step 1)

Fixture `01.listing`.

### 10.2 The four moved Optimization files (slice 1 step 2 — applied after the `cp`/`mv`)

Import lines, the spawn, child and event declarations that move verbatim into `contract.ts`, the
dropped `@wbs/store-sqlite` re-export no importer used, and the lifecycle's `SolverChildProcess`
declaration, which it now imports from the contract.

Fixture `01.patch`.

### 10.3 The three compatibility shims (slice 1 step 2 — full replacement content)

`apps/wbs/be-01/src/service/optimization-coordinator.ts`:

Fixture `02.listing`.

`apps/wbs/be-01/src/service/solver-child-lifecycle.ts`:

Fixture `03.listing`.

`apps/wbs/be-01/src/service/optimized-schedule-reader.ts`:

Fixture `04.listing`.

### 10.4 Optimization's `contract.ts`, `module.ts`, `check.ts`, `README.md` (slice 1 step 3 — no `Proof:` comments)

`contract.ts`:

Fixture `05.listing`.

`module.ts`:

Fixture `06.listing`.

`check.ts`:

Fixture `07.listing`.

`README.md` (slices 2 and 4 edit it):

Fixture `08.listing`.

### 10.5 `services.ts` and `kinds.json` (slice 1 step 4)

Fixture `02.patch`.

### 10.6 `clock.test.ts` scans backend modules (slice 1 step 5 — after row 4)

Fixture `03.patch`.

### 10.7 Slice 1's Proof comments (slice 1 step 8 — only after rows 6-13 were observed)

Fixture `04.patch`.

### 10.8 `apps/wbs/be-01/src/module-boundaries.test.ts` (slice 2 step 1)

Fixture `09.listing`.

### 10.9 The Optimization module test, first (slice 2 step 2)

Fixture `05.patch`.

### 10.10 The cache-key port (slice 2 step 3)

Fixture `06.patch`.

### 10.11 Slice 2's Proof comments (slice 2 step 6 — only after rows 19-29 were observed)

Fixture `07.patch`.

### 10.12 `s/module.test.ts` (slice 3 step 1)

Fixture `10.listing`.

### 10.13 Import lines of the three moved Supervisor files (slice 3 step 2 — applied after the `cp`/`mv`)

`s/solver-supervisor.repository.ts` needs no edit: the client imports only `node:buffer` and
`@wbs/contracts`.

Fixture `08.patch`.

### 10.14 The client shim (slice 3 step 2 — full replacement content of `apps/wbs/be-01/src/service/solver-supervisor-client.ts`)

Fixture `11.listing`.

### 10.15 The Supervisor's `contract.ts`, `module.ts`, `check.ts`, `README.md` (slice 3 step 3 — no `Proof:` comments)

`contract.ts`:

Fixture `12.listing`.

`module.ts`:

Fixture `13.listing`.

`check.ts`:

Fixture `14.listing`.

`README.md` (slice 4 edits it):

Fixture `15.listing`.

### 10.16 `main.ts` and `kinds.json` (slice 3 step 4)

Fixture `09.patch`.

### 10.17 The Supervisor's route rule (slice 3 step 5)

Fixture `10.patch`.

### 10.18 Slice 3's Proof comments (slice 3 step 8 — only after rows 36-42 were observed)

Fixture `11.patch`.

### 10.19 Registration: the two `modules.json` rows (slice 4 step 1)

Fixture `12.patch`.

### 10.20 Registration: the two `policy.json` boundaries (slice 4 step 2)

Fixture `13.patch`.

### 10.21 Registration: `pilotPaths` and both README indexes (slice 4 step 3)

Each README names its predecessor by filename only: `tool-devsync`'s `LEGACY_ROOT` scan refuses a
current README that spells a pre-namespacing path.

Fixture `14.patch`.

### 10.22 The prose-refusal pin (slice 4 step 5 — only after row 47)

Fixture `15.patch`.

### 10.23 Legacy re-pin, the numbers (slice 4 step 6 — only after row 49)

Fixture `16.patch`.

### 10.24 Legacy re-pin, the Proof (slice 4 step 6 — after row 50)

Fixture `17.patch`.

### 10.25 Task records (slice 4 step 7)

Fixture `18.patch`.

## 11. Global stop conditions

- A red checkpoint reports `0 tests ran`.
- A mutation leaves its named test passing: restore, check the location against section 6, redo once,
  stop if it still passes. `fault.py` refusing (fewer matching lines than the occurrence) is a
  location stop, not a retry.
- A boundary fault of rows 20-24, 41 or 42 reports a violation other than the one named, or more
  than it.
- A step-0 line does not print what it says, or the step-0 tree is not clean.
- `git apply --check` refuses any section-10 diff: the file drifted; report, do not repair.
- An erased-body comparison differs from rows 15 and 31.
- A pin differs from step 0 other than by this packet's own prescribed change (`kinds.json` 88 in
  slices 1 and 2 and 87 after slice 3; wiki modules and boundaries +2 each in slice 4; the legacy pin
  exactly as row 49 states; the prose-refusal pin exactly as row 47 states).
- Any change to what a moved file does. The **only** permitted changes to moved code are 10.2's,
  10.10's feature hunk and 10.13's lines; the only permitted installer changes are 10.5's
  `services.ts` hunk and 10.16's `main.ts` hunk.
- A network access or an OpenSpec download.
- A check needs an edit this packet does not prescribe (in particular, any importer of the four
  shimmed paths, `app.ts`, `boot.ts`, `dev/local-solver-spawner.ts` or a Supervisor script needing an
  edit).

**Not a stop:** an Nx target outliving the tool's wait is still running (rule 19); extra failing
tests under a mutation (rule 16) are recorded.

## 12. Ready to commit

Each slice hands over `git diff --name-only "$base"` plus `git ls-files --others --exclude-standard`.
Paths under `apps/wbs/be-01/src/` are written from `src/`; `src/o/` is `src/module/optimization/` and
`src/s/` is `src/module/solver-supervisor/`.

| Slice | Modified (tracked)                                                                                                                                                                                                                                                                                                                                                                                                                                     | Untracked (new)                                                                                                                                                                                                                                          | Deleted                                                                                                                                             |
| ----- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------- |
| 1     | `docs/code-organization/kinds.json`, `openspec/changes/adopt-di-composition/verify.md`, and under `src/`: `service/clock.test.ts`, `service/optimization-coordinator.ts`, `service/optimized-schedule-reader.ts`, `service/solver-child-lifecycle.ts`, `services.ts`                                                                                                                                                                                   | the **nine** files under `src/o/`: `README.md`, `check.ts`, `contract.ts`, `module.test.ts`, `module.ts`, `optimization.feature.ts`, `optimized-schedule-reader.test.ts`, `optimized-schedule-reader.ts`, `solver-child-lifecycle.ts`                    | `src/service/optimized-schedule-reader.test.ts` (moved)                                                                                             |
| 2     | `openspec/changes/adopt-di-composition/verify.md`, and under `src/`: `o/README.md`, `o/check.ts`, `o/contract.ts`, `o/module.test.ts`, `o/module.ts`, `o/optimization.feature.ts`, `service/optimization-cancel.two-coordinator.db.test.ts`, `service/optimization-coordinator.db.test.ts`, `service/optimization-events.db.test.ts`, `service/optimization-restart.db.test.ts`, `service/optimization-spawn-handshake.proc.db.test.ts`, `services.ts` | `src/module-boundaries.test.ts`                                                                                                                                                                                                                          | nothing                                                                                                                                             |
| 3     | `docs/code-organization/kinds.json`, `openspec/changes/adopt-di-composition/verify.md`, and under `src/`: `main.ts`, `module-boundaries.test.ts`, `service/solver-supervisor-client.ts`                                                                                                                                                                                                                                                                | the **nine** files under `src/s/`: `README.md`, `check.ts`, `contract.ts`, `module.test.ts`, `module.ts`, `solver-supervisor-spawner.test.ts`, `solver-supervisor-spawner.ts`, `solver-supervisor.repository.test.ts`, `solver-supervisor.repository.ts` | `src/service/solver-supervisor-client.test.ts`, `src/service/solver-supervisor-spawner.test.ts`, `src/service/solver-supervisor-spawner.ts` (moved) |
| 4     | `apps/wiki/cli/src/policy/pilot-policy.test.ts`, `docs/wiki-policy/modules.json`, `docs/wiki-policy/policy.json`, `openspec/changes/adopt-di-composition/tasks.md`, `openspec/changes/adopt-di-composition/verify.md`, `src/o/README.md`, `src/s/README.md`, `tools/tool-devsync/src/repo-namespacing-handoff.test.ts`                                                                                                                                 | nothing                                                                                                                                                                                                                                                  | nothing                                                                                                                                             |

Every "modified" count includes `verify.md`, which the rehearsal commits never touch, so a rehearsal commit's `--name-status` shows one fewer. Slice 1: 7 modified, 9 new, 1 deleted (17 paths). Slice 2: 13 modified, 1 new (14). Slice 3: 5
modified, 9 new, 3 deleted (17). Slice 4: 8 modified. The planner may add a revised packet file to its
own commits; the lists are scoped to `$base`, so that does not break them.

## 13. Findings

- **Task 3.6 cannot be closed by a move.** Its repository ports replace calls that sit inside the
  coordinator's spawn, cancel and restart interleavings; addendum 15 and 16 make that its own packet
  with a model-based test first (section 9, item 1). The module lands with the K3 debt disclosed.
- **A move silently narrowed a scan.** `clock.test.ts` read no backend module directory, so the moved
  coordinator left its rule (row 4); slice 1 extends it, as E7 did for the core's modules.
- **be-01 had no import-route check at all.** The new file is deliberately smaller than the core's
  sideways checker (specifiers and identifiers, not string-keyed selections) and says so; each of its
  guards and route clauses has a watched negative.
- **The prose-refusal pin moves again**, from the Solver launcher's index to the Optimization index,
  because `optimization` sorts before `solver-launcher` (row 47).
- **Landed code of packets A-G:** no defect found.

## 14. Document exemption (precondition, not a slice)

Sections 3, 7 (slice 4 step 0), 10.20, 10.24 and 10.25 cite
`apps/be-01/src/service/optimization-coordinator.ts` and
`apps/be-01/src/service/solver-supervisor-client.ts`, the predecessors this packet registers, and
section 3 cites three more files under that pre-namespacing root.
`docs/findings/current-document-check-exemptions.json` carries this packet's `legacy-root` entry,
committed with the packet itself (inserted after E4's entry, away from the entries E5-G added); no slice
touches that file.

## 15. `git apply --check` verification

The original rehearsal extracted these patches from the packet and applied them in
slice order to a disposable worktree of `1378c1dd`, with the filesystem steps each slice prescribes in
between, and the resulting tree compared with the rehearsed slice commits.

```sh
#!/usr/bin/env bash
# Usage: extract.sh <repository> <packet.md> <base> <slice1-sha> <slice2-sha> <slice3-sha> <slice4-sha>
set -euo pipefail
repo=$1; packet=$2; base=$3; s1=$4; s2=$5; s3=$6; s4=$7
work=$(mktemp -d "${TMPDIR:?}/h-extract-XXXXXX")
python3 "$(dirname "$packet")/read-composition-inputs.py" "$packet" "$work"
test "$(ls "$work"/*.patch | wc -l)" -eq 18
test "$(ls "$work"/*.listing | wc -l)" -eq 15
wt="$work/tree"
git -C "$repo" worktree add --quiet --detach "$wt" "$base"
cd "$wt"
b=apps/wbs/be-01/src
o=$b/module/optimization
s=$b/module/solver-supervisor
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
mkdir -p "$o"
cp "$work/01.listing" "$o/module.test.ts"
cp "$b/service/optimization-coordinator.ts" "$o/optimization.feature.ts"
cp "$b/service/solver-child-lifecycle.ts" "$o/solver-child-lifecycle.ts"
cp "$b/service/optimized-schedule-reader.ts" "$o/optimized-schedule-reader.ts"
mv "$b/service/optimized-schedule-reader.test.ts" "$o/optimized-schedule-reader.test.ts"
apply 01
cp "$work/02.listing" "$b/service/optimization-coordinator.ts"
cp "$work/03.listing" "$b/service/solver-child-lifecycle.ts"
cp "$work/04.listing" "$b/service/optimized-schedule-reader.ts"
cp "$work/05.listing" "$o/contract.ts"
cp "$work/06.listing" "$o/module.ts"
cp "$work/07.listing" "$o/check.ts"
cp "$work/08.listing" "$o/README.md"
apply 02
apply 03
apply 04
test "$(ls "$o" | wc -l)" -eq 9
same_as "$s1"
# Slice 2
cp "$work/09.listing" "$b/module-boundaries.test.ts"
apply 05
apply 06
apply 07
same_as "$s2"
# Slice 3
mkdir -p "$s"
cp "$work/10.listing" "$s/module.test.ts"
cp "$b/service/solver-supervisor-client.ts" "$s/solver-supervisor.repository.ts"
mv "$b/service/solver-supervisor-client.test.ts" "$s/solver-supervisor.repository.test.ts"
mv "$b/service/solver-supervisor-spawner.ts" "$s/solver-supervisor-spawner.ts"
mv "$b/service/solver-supervisor-spawner.test.ts" "$s/solver-supervisor-spawner.test.ts"
apply 08
cp "$work/11.listing" "$b/service/solver-supervisor-client.ts"
cp "$work/12.listing" "$s/contract.ts"
cp "$work/13.listing" "$s/module.ts"
cp "$work/14.listing" "$s/check.ts"
cp "$work/15.listing" "$s/README.md"
apply 09
apply 10
apply 11
test "$(ls "$s" | wc -l)" -eq 9
same_as "$s3"
# Slice 4
for n in $(seq 12 18); do apply "$(printf %02d "$n")"; done
same_as "$s4"
cd "$repo"
git worktree remove --force "$wt"
echo "all 18 diffs applied in slice order; every slice tree equals its rehearsal commit"
```

Output:

```text
diffs=18 listings=15
applied 01
applied 02
applied 03
applied 04
tree equals c91aac09
applied 05
applied 06
applied 07
tree equals 31c3f98a
applied 08
applied 09
applied 10
applied 11
tree equals 984e390e
applied 12
applied 13
applied 14
applied 15
applied 16
applied 17
applied 18
tree equals 7a57b1e7
all 18 diffs applied in slice order; every slice tree equals its rehearsal commit
```

The rehearsal commits are throwaway: slice 1 `c91aac09` and slice 2 `31c3f98a` on
`rehearse/040-6-h-optimization-r2` above `1378c1dd`; slice 3 `984e390e` and slice 4 `7a57b1e7` on
`rehearse/040-6-h-optimization-r3`, cut from `31c3f98a` after the round-1 review reworded
`s/contract.ts`'s K5 paragraph (r2's `e6741ce0` and `7fe6d030` are superseded). None is pushed; they are
kept only as the comparison targets of the script above. None of them touches `verify.md`, which only
the executor writes. Their subjects are rehearsal labels; the planner commits every slice with section
7's subject, and only the trees are compared. Lefthook ran on all six rehearsal commits
(planner-observed).

The same rehearsed tree also produced this erased-body comparison for slice 2 (row 31):

```text
6
212c212
<       if (scheduleInputHash(input) !== next.inputHash) {
---
>       if (this.options.hashInput(input) !== next.inputHash) {
256c256
<     const currentInputHash = scheduleInputHash(ask.input);
---
>     const currentInputHash = this.options.hashInput(ask.input);
361c361
<     const inputHash = scheduleInputHash(ask.input);
---
>     const inputHash = this.options.hashInput(ask.input);
```

**Review disposition.** Round 1 (READY AFTER FIXES: three Important, four minor — fault quoting, the
real-vs-rehearsal dispatch sentence, the Supervisor's K5 wording, and four accuracy notes) was fixed in
`1294c41c`, with slices 3 and 4 re-cut as `rehearse/040-6-h-optimization-r3`. Round 2 (READY AFTER
FIXES: one Important, four minor — the real-base replay made apply-only, rows 19 and 29 named in the
quoting sentence, `compose.test.ts` added to G's differences, this paragraph, and the row-count note)
changes this packet's text only; r3 stands.

## 16. Deferred: label agreement

[Packet I](040-6-i-label-agreement.md) later implemented the check.

## 17. Batch-6 addendum, point by point

| #   | Point                                | Where this packet meets it                                                                                                                                                                                                                                                                                                                                                      |
| --- | ------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 1   | Fixture reproduces the failure first | §6 rows 1 and 32 (module reds), 2 (bundle reds), 4 (the clock gap the move opens), 16 (the new check red on the unchanged feature), 17 (test-first compile and runtime red before the port), 33 (compile red on the moved mapper), 44, 45, 47 and 49 (registration and pin reds), all on code the slice has not fixed                                                           |
| 2   | Test code passes typecheck and lint  | `wbs-be-01` lint and typecheck on each rehearsed slice; `tool-devsync` and `twilight-burokrat` typecheck and lints on slice 4; lefthook passed on all six rehearsal commits (planner-observed)                                                                                                                                                                                  |
| 3   | Commit-safe hand-over counts         | §12, scoped to each slice's `$base`                                                                                                                                                                                                                                                                                                                                             |
| 4   | Commands can show failure            | §7 status wrapper; `if count=$(grep -cF …)` form for every bundle grep; the erased-body `diff` status captured, then asserted `1`                                                                                                                                                                                                                                               |
| 5   | Tests reading `HEAD`                 | §7 slice 4 preamble: slices 1-3 are committed before the pilot suite runs, and the README blocks arrive only through `pilotPaths`                                                                                                                                                                                                                                               |
| 6   | Sandbox facts                        | measured in `codex sandbox` (row E1, E2): `app.routes.test.ts` and both `*.proc.db.test.ts` suites excluded; the six database files run; kinds substitute (service-kinds is planner-only); §8                                                                                                                                                                                   |
| 7   | Known race                           | §8                                                                                                                                                                                                                                                                                                                                                                              |
| 8   | Names                                | `module.backend.optimization`, `module.backend.solver-supervisor`; labels `backend.optimization`, `backend.solver-supervisor`; no `local-solver` substring (row 35's entrypoint test); Twilight Burokrat                                                                                                                                                                        |
| 9   | Packet form, public repo             | one planner commit per slice; no private absolute path outside the launcher lines                                                                                                                                                                                                                                                                                               |
| 10  | Pins                                 | no `bun.lock`, `package.json` or library version change; `di-bag` stays 0.4.0                                                                                                                                                                                                                                                                                                   |
| 11  | `\|\| test $? -eq 1` after pipelines | not used; single-command `if … then … else status=$?` forms only                                                                                                                                                                                                                                                                                                                |
| 12  | Planner chains stop                  | the planner commit helper is used as-is; no chained push                                                                                                                                                                                                                                                                                                                        |
| 13  | Index every module file              | §10.21's two blocks name all eight non-README files of each module; `check-indexes committed` listed exactly those (§7 slice 4)                                                                                                                                                                                                                                                 |
| 14  | Bun path vs filter                   | every focused run uses `./…` or `cd <project>` with `./src/…`; lint and typecheck before baselines                                                                                                                                                                                                                                                                              |
| 15  | Interleaving property tests          | not triggered, with evidence: the moved coordinator and lifecycle are statement-identical after type erasure (row 15) and the port changes three synchronous expressions in place (row 31); the repository ports that would change the interleavings' call sites are the next packet, which §9 gives a model-based test first                                                   |
| 16  | Model-based tests                    | not triggered, for row 15's reason; required and scoped for the next packet (§9, item 1)                                                                                                                                                                                                                                                                                        |
| 17  | Seed earlier evidence                | no slice reads earlier evidence; no `--seed` (dispatch paragraph)                                                                                                                                                                                                                                                                                                               |
| 18  | Symbol-based boundary checks         | `module-boundaries.test.ts` resolves specifiers and identifiers with the installed TypeScript `TypeChecker` and compares declaration files, never spelling; every route clause and guard watched (rows 20-29, 41, 42)                                                                                                                                                           |
| 19  | ugrep exits 1 on missing file        | `test -f "$bundle"` precedes every bundle grep; step-0 greps follow existence gates                                                                                                                                                                                                                                                                                             |
| 20  | Promise only what a check keeps      | 3.6 **not** ticked, its K3 debt disclosed in `contract.ts`; the new check's string-keyed selection residual stated in its JSDoc and in 1.6's note; K5 claimed only for the Supervisor's Optimization edge it watches; `check-indexes` called index validation; the mapper's classification recorded as a removed row plus the README's "private support", not as a checked rule |
