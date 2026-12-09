# 040.6 E5 — Saved plans as the sixth sealed module

| Field      | Value                                                                                                                                |
| ---------- | ------------------------------------------------------------------------------------------------------------------------------------ |
| Work item  | WBS 040.6, "Split the backend core's services into modules; each a sealed DI Bag module" — tenth packet                              |
| Size class | S, in three slices                                                                                                                   |
| Slices     | 1 resolves task 1.7 and seals the module, 2 installs it from composition, 3 registers it in the wiki content-review pilot            |
| Implements | `openspec/changes/adopt-di-composition/tasks.md` task 1.7 (resolved by deletion) and the sealing half of task 3.3                    |
| Planned on | 2026-09-23; every slice rehearsed end to end and committed on a throwaway branch cut from `474be8df0826bdd36ce4003adb1034b880d3fa6a` |

**Dates.** Every `Proof:` comment and `Landed`/`Sealed`/`Deleted`/`Withdrawn` note below carries the
planner's rehearsal date, 2026-09-23. Write the date you actually observe (`date -u +%F`) when you
add them; if it differs, change only the date inside the lines you insert.

**You execute one slice and stop.** The end of your instructions names which. Each slice in section
7 opens with its own step 0: the preconditions that must hold **before** it edits anything, and the
baselines it compares against. Section 8 names the planner's checks.

**Dispatch.** The checkout the launcher clones from must contain this packet file
(`git ls-tree <checkout> -- docs/superpowers/plans/2026-09-21-batch-6/040-6-e5-saved-plans.md` must
print an entry) and must descend from `474be8df0826bdd36ce4003adb1034b880d3fa6a` (main
`0ad6f109`, which carries packets A through E4, plus the batch-6 planning documents). Slice 1:

```sh
/home/df/wd/puni/puni-plan/exec/run-executor.sh 040-6-e5-saved-plans 1 <packet-containing commit sha> --batch batch-6
```

Slices 2 and 3 resume the clone the previous slice built:

```sh
/home/df/wd/puni/puni-plan/exec/run-executor.sh 040-6-e5-saved-plans 2 <the same sha> --resume --require-ancestor <slice 1 planner commit> --preserve evidence --batch batch-6
/home/df/wd/puni/puni-plan/exec/run-executor.sh 040-6-e5-saved-plans 3 <the same sha> --resume --require-ancestor <slice 2 planner commit> --preserve evidence --batch batch-6
```

No slice binds a port or needs the network, so **no slice needs `--network`**. No slice reads an
earlier attempt's evidence, only the committed tree, so **no slice needs `--seed`**.

## 1. Goal and non-goals

**Goal.** Seal Saved plans — the map's `Saved plans` feature row — as the sixth DI Bag module of
the backend core, following Plan import's and Authentication's pattern exactly: a module directory
with a README, a contract, a labelled `module.ts` and a composition `check.ts`, tested to prove that
the production installer hands out the contract's exports and nothing else and that the module's
label names a binding in a real DI failure message. The former files stay as compatibility
re-export shims; `compose.ts` installs the module instead of constructing `SavedPlanService` by
hand; `kinds.json` rows are rewritten in place; and the module is registered in the wiki
content-review pilot through its feature file's frozen-revision predecessor.

Before extraction, this packet resolves task 1.7 ("wire or delete `saved-plan-retry.ts`") by
**deletion** (section 4 gives the evidence).

Saved plans is **accountless-shared**: it stays on `CommonServices`, like Plan import, and unlike
Authentication. `common.plans` and `common.savedPlans` stay two names for **one** instance; slice 2
adds a test that watches that.

**Non-goals.**

- No change to what saving, reading, comparing, renaming or deleting does. The moved code differs
  from its source only in its import lines (section 10.2 is the exact diff).
- No fold of the rename and delete routes into use cases. `http/saved-plan.routes.ts` still reads the
  project and publishes `saved_plans_changed` inline for rename and delete (lines 222-243). Moving
  that into the feature is the map's K2 work for this row and is real additional scope. It is
  **why task 3.3 stays unticked** (slice 3 records a partial-landing note instead); E4's section 9
  set the same precedent for Authentication's throttle orchestration.
- No move of the four domain files (`saved-plan-default-name.ts`, `saved-plan-input.ts`,
  `saved-plan-quota.ts`, `saved-plan-schedule-body.ts`). The map sends them to the domain library,
  not to this module; they stay at `service/` and the moved code imports them one level deeper.
- No library version bump: `di-bag` stays 0.4.0. No frontend, gateway or MCP change. No change to
  the five earlier modules. No new checker: the three sideways rows use the existing identity-based
  mechanism in `ports/sideways-type-boundaries.test.ts`.
- No new retry. A caller that wants to retry a `snapshot_busy` save sends a new request, as today.

## 2. Read first

| File                                                                                                               | Why                                                                                                                                                                                                                                                   |
| ------------------------------------------------------------------------------------------------------------------ | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `AGENTS.md`, `LLM_README.md`                                                                                       | Rules R1 to R5.                                                                                                                                                                                                                                       |
| `docs/superpowers/plans/2026-09-21-batch-4/040-6-backend-module-map.md` (line 48 and lines 143-173, 215, 232, 236) | Saved plans' row: feature files `saved-plan.service.ts` + `use-cases/save-plan.ts`; private support `saved-plan-integrity.ts`, `saved-plan-schedule.ts`; four domain moves; "`plans` and `savedPlans` are aliases … must not instantiate duplicates". |
| `docs/superpowers/plans/2026-09-21-batch-6/040-6-e3-plan-import.md`, `040-6-e4-authentication.md`                  | The two precedents. E3 is the accountless-shared shape; E4 is the relocation, registration and legacy-pin shape.                                                                                                                                      |
| `libs/wbs/application/core/src/module/plan-import/`                                                                | The module files this packet's own `contract.ts`, `module.ts`, `check.ts` and `module.test.ts` mirror.                                                                                                                                                |
| `libs/wbs/application/core/src/service/saved-plan.service.ts` (996 lines), `use-cases/save-plan.ts` (60 lines)     | Slice 1 moves both. Read `SavedPlanServiceOptions` (lines 302-325) in full.                                                                                                                                                                           |
| `libs/wbs/application/core/src/compose.ts:216-245`                                                                 | The one `new SavedPlanService({...})` and the `plans: savedPlans, savedPlans` aliases slice 2 changes.                                                                                                                                                |
| `libs/wbs/application/core/src/ports/sideways-type-boundaries.test.ts:113-195`                                     | The row list and its JSDoc; slice 1 adds rows fifteen to seventeen.                                                                                                                                                                                   |
| `tools/tool-devsync/src/service-kinds.ts:15-20`                                                                    | `SERVICE_ROOTS`: `src/service`, `src/use-cases` and be-01's `src/service` must each be classified exactly once, and `src/module` is not scanned.                                                                                                      |
| `docs/superpowers/plans/2026-09-19-batch-1/README.md`, "Standard blocks every packet uses" — "OpenSpec validation" | The exact `jq -s -e` contract slice 3 uses.                                                                                                                                                                                                           |

## 3. Verified facts

Every line was read, or the command run, in a private worktree of `474be8df` on 2026-09-23.

| Fact                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                 | Evidence                                                          |
| ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------- |
| The moved files' edges: `saved-plan.service.ts` imports four ports, the four domain-move files and the two private support files; `save-plan.ts` imports `AuthenticatedUser` from `@wbs/contracts`, `Broadcaster` from `ports/project-event.ts`, `ProjectService` (a resource, a permitted feature-to-resource edge) and the service; `saved-plan-schedule.ts` imports `NO_DEADLINES`/`slicesOf` from `service/work-item.service.ts` (resource). No file imports Authentication or `http/endpoint.ts`.                                                                                               | `grep -n "from '"` over each file.                                |
| `use-cases/save-plan.ts` has **no** test file of its own. Its callers are tested by `use-cases/admission.test.ts:12` and `compose.test.ts:19`, both through the relative path, and `libs/wbs/application/core/testing/portable-composition.ts:10` bundles it. `saved-plan-integrity.ts` has `saved-plan-integrity.test.ts` (9 tests); `saved-plan-schedule.ts` has none in core (be-01's `saved-plan-schedule*.db.test.ts` import it through the be-01 shim).                                                                                                                                        | `ls`; `git grep -n "save-plan'"`.                                 |
| Every be-01 saved-plan shim (`apps/wbs/be-01/src/service/saved-plan*.ts`) is `export * from '@wbs/core';` — the whole barrel, not a deep import — so no be-01 file names a moved path.                                                                                                                                                                                                                                                                                                                                                                                                               | `head -1` of each.                                                |
| Deep importers of the four old paths inside core: `service/saved-plan.service.ts` ← `http/saved-plan.routes.ts:16`, `index.ts:105`, `service/service-boundaries.test.ts:41`; `service/saved-plan-integrity.ts` ← `http/saved-plan.routes.ts:17`, `index.ts:108`; `service/saved-plan-schedule.ts` ← `index.ts:111`, `service/service-boundaries.test.ts:40`; `use-cases/save-plan.ts` ← `http/saved-plan.routes.ts:18`, `index.ts:119`, `compose.test.ts:19`, `use-cases/admission.test.ts:12`, `libs/wbs/application/core/testing/portable-composition.ts:10`. So all four stay as real shim files. | `git grep` at `474be8df`.                                         |
| `compose.ts:216` builds `SavedPlanService` once and `compose.ts:244-245` hands the same object out as `plans` and `savedPlans`, both on `CommonServices` (`compose.ts:140-141`). No other construction exists in core.                                                                                                                                                                                                                                                                                                                                                                               | Read.                                                             |
| **K3 debt exists and is disclosed, not claimed absent.** `SavedPlanServiceOptions.plans` is `SavedPlanStore` (`ports/saved-plan-store.ts`) and `.capture` is `SavedPlanCaptureStore` (`ports/saved-plan-capture-store.ts`), both repository ports the service calls directly. `contract.ts` (section 10.4) records it and points at task 7.4.                                                                                                                                                                                                                                                        | `saved-plan.service.ts:302-325`.                                  |
| `kinds.json` has `K=95` entries at `474be8df`. The rows this packet touches: be-01 `saved-plan-retry.ts` (line 163) and core `saved-plan-retry.ts` (line 424), removed in slice 1; core `saved-plan-integrity.ts`, `saved-plan-schedule.ts`, `saved-plan.service.ts` and `use-cases/save-plan.ts`, rewritten to shim rows in slice 2. After slice 1, 93.                                                                                                                                                                                                                                             | `python3` count; `grep -n`.                                       |
| The frozen-revision predecessor exists: `git ls-tree 7851161bf96312750d07b933ca5d42b75ce575c7 -- libs/core/src/service/saved-plan.service.ts` prints `100644 blob f3a12fbc600b51ff3794e3593c4a6634960198d9`. `use-cases/save-plan.ts`, `saved-plan-integrity.ts` and `saved-plan-schedule.ts` also existed then (blobs `040f8b3e…`, `6170e328…`, `bbf298eb…`) but, following Realtime's and Authentication's precedent (one predecessor per module directory), only the feature file is named.                                                                                                       | `git ls-tree` at the frozen revision.                             |
| The wiki pilot holds `M=10` modules and `B=10` boundaries. `module.domain.saved-plan` already exists but covers `libs/wbs/domain/domain/src/saved-plan` and binds `libs/domain/src/saved-plan`; the new `module.application.saved-plans` overlaps neither. Its sorted place is between `module.application.realtime` and `module.application.use-cases`.                                                                                                                                                                                                                                             | `python3` over `docs/wiki-policy/modules.json` and `policy.json`. |
| The legacy pin (`tools/tool-devsync/src/repo-namespacing-handoff.test.ts:612-823`) stands at `historical policy selector or baseline` 47, occurrences 265, digest `3eca3cf1a2f8d1703b42edfd40be279a5a144034c000a812d7b70eb8b2cfef62`; slice 3's registration moves it (section 6, row 18).                                                                                                                                                                                                                                                                                                           | Read; the test passes at `474be8df`.                              |
| The sideways checker does not follow a shim's re-export on its module-specifier route, but its identifier route does: a named `AuthenticatedUser` import through `service/auth.service` is reported twice, once against the shim and once against `module/authentication/authentication.feature.ts`. A **bare** side-effect import reports only the specifier, so section 6 rows 9-11 use bare imports to prove each new row alone.                                                                                                                                                                  | Rehearsed; both forms' output kept in section 6.                  |

## 4. Task 1.7 resolution — delete, not wire

Task 1.7 (`openspec/changes/adopt-di-composition/tasks.md:37`) reads "Wire or delete
`saved-plan-retry.ts` under the accepted saved-plans obligation." This packet deletes it.

**Fact 1 — no production caller.** At `474be8df`, `git grep -n "saveWithBoundedRetry\|savedPlanRetryDelayMs\|SAVED_PLAN_SAVE_BUDGET_MS\|saved-plan-retry" -- apps libs tools`
names only:

- `libs/wbs/application/core/src/service/saved-plan-retry.ts` itself (lines 10, 29, 80);
- its unit test `libs/wbs/application/core/src/service/saved-plan-retry.test.ts` (6 tests);
- the barrel line `libs/wbs/application/core/src/index.ts:110`;
- the list entry `libs/wbs/application/core/src/service/service-boundaries.test.ts:38`;
- be-01's `apps/wbs/be-01/src/service/saved-plan-retry.db.test.ts:24` (1 test), which imports it
  through be-01's shim `apps/wbs/be-01/src/service/saved-plan-retry.ts:1`
  (`export * from '@wbs/core';`).

No route, use case, frontend, gateway or MCP file calls it. `kinds.json:424`'s own rationale says
the same: "no route ever called it".

**Fact 2 — no archived specification requires it.** `grep -rn -i "caller retry\|bounded retry\|saveWithBoundedRetry\|saved-plan-retry" openspec/specs`
prints nothing (exit 1). The only normative text is in the **unarchived**
`openspec/changes/saved-plans/specs/wbs-domain/spec.md`: lines 160-163 say a caller retry "SHALL be
allowed to succeed" as a fresh save, and the scenario at lines 190-194 describes what such a retry
finds. Both are permissions, not obligations to ship a retry helper, and both hold with the helper
gone: `SavedPlanService.save` takes its read snapshot and `created_at` at its own top on every call,
so any later save is a fresh one. `openspec/changes/saved-plans/design.md:130-133` likewise speaks of
"a bounded retry the caller **may** make". **Residual:** after the deletion, the scenario
`a retry after the rival committed` (`spec.md:190-194`) is backed by no test; a caller's retry is a
fresh `save`, so the scenario holds by construction and stays in the spec as the caller's permission.

**Why not wire it.** Wiring would make a contended save wait up to five seconds in the save route
before answering `snapshot_busy`: an observable latency and behaviour change, which the repository
rules route through OpenSpec, and which no accepted task asks for. Deletion changes no observable
behaviour, because nothing ran the code. It is reversible from Git history.

**What deletion costs, stated.** `openspec/changes/saved-plans/tasks.md:228-265` (task 4.5, ticked)
records the retry as landed, with a negative proof in the deleted database test. Slice 3 appends a
"Withdrawn" note to that task (section 10.15) rather than leaving it claiming code that no longer
exists. Task 4.5's other half, `busy_timeout` 0 and the typed refusal, is unchanged and still tested
by `libs/wbs/adapters/store-sqlite/src/saved-plan-busy.db.test.ts` and
`saved-plan-concurrency.db.test.ts`. Neither exercises a save that acquires after the rival
committed, so the deleted database test was that scenario's only test; the "Withdrawn" note says so,
and says that `saved-plans/tasks.md:228-230` and `design.md:130-133` still describe the bounded retry.

**Authorised deletions (slice 1, filesystem `rm`, the planner stages them):**

1. `libs/wbs/application/core/src/service/saved-plan-retry.ts`
2. `libs/wbs/application/core/src/service/saved-plan-retry.test.ts`
3. `apps/wbs/be-01/src/service/saved-plan-retry.ts`
4. `apps/wbs/be-01/src/service/saved-plan-retry.db.test.ts`

plus, by section 10.5's diff: the barrel line, the `'saved-plan-retry'` entry in
`service-boundaries.test.ts` (an existing test's list; the edit is prescribed here exactly, because
its `existsSync` assertion would otherwise fail on a deleted file), and both `kinds.json` rows (95 →
93). `apps/wbs/be-01/src/testing/saved-plan-lock-holder.ts` is **kept**: the store-sqlite busy and
concurrency tests still spawn it.

## 5. File plan

| Path (under `libs/wbs/application/core/src/` unless shown)                                                                     | Slice   | Action                                                                                                        |
| ------------------------------------------------------------------------------------------------------------------------------ | ------- | ------------------------------------------------------------------------------------------------------------- |
| `module/saved-plans/module.test.ts`                                                                                            | 1       | create **first**, for the red (10.1)                                                                          |
| `module/saved-plans/saved-plans.feature.ts`                                                                                    | 1       | `cp` from `service/saved-plan.service.ts`, then 10.2's import diff                                            |
| `module/saved-plans/save-plan.ts`                                                                                              | 1       | `cp` from `use-cases/save-plan.ts`, then 10.2's import diff                                                   |
| `module/saved-plans/saved-plan-integrity.ts`                                                                                   | 1       | `cp` from `service/saved-plan-integrity.ts`, then 10.2's import diff                                          |
| `module/saved-plans/saved-plan-integrity.test.ts`                                                                              | 1       | **`mv`** from `service/saved-plan-integrity.test.ts`, then 10.2's import diff (old path deleted, not shimmed) |
| `module/saved-plans/saved-plan-schedule.ts`                                                                                    | 1       | `cp` from `service/saved-plan-schedule.ts`, then 10.2's import diff                                           |
| `module/saved-plans/contract.ts`, `module.ts`, `check.ts`                                                                      | 1       | create (10.4)                                                                                                 |
| `module/saved-plans/README.md`                                                                                                 | 1, 3    | slice 1 creates it (10.4); slice 3 replaces it (10.13)                                                        |
| `service/saved-plan.service.ts`, `service/saved-plan-integrity.ts`, `service/saved-plan-schedule.ts`, `use-cases/save-plan.ts` | 1       | content replaced by the shims of 10.3                                                                         |
| the four authorised deletions of section 4                                                                                     | 1       | `rm`                                                                                                          |
| `index.ts`                                                                                                                     | 1, 2    | slice 1 drops the retry export (10.5); slice 2 adds two module exports (10.9)                                 |
| `service/service-boundaries.test.ts`                                                                                           | 1       | drop `'saved-plan-retry'` (10.5)                                                                              |
| `docs/code-organization/kinds.json`                                                                                            | 1, 2    | slice 1 removes two rows (10.5, 95 → 93); slice 2 rewrites four rows in place (10.10, 93 unchanged)           |
| `ports/sideways-type-boundaries.test.ts`                                                                                       | 1       | three rows and one JSDoc paragraph (10.6), then three Proof comments (10.7)                                   |
| `compose.test.ts`                                                                                                              | 2       | one new test (10.8), then its Proof comment (10.11)                                                           |
| `compose.ts`                                                                                                                   | 2       | install through `installSavedPlans` (10.9)                                                                    |
| `docs/wiki-policy/modules.json`, `docs/wiki-policy/policy.json`                                                                | 3       | one row, one boundary (10.12)                                                                                 |
| `apps/wiki/cli/src/policy/pilot-policy.test.ts`                                                                                | 3       | one `pilotPaths` entry (10.12)                                                                                |
| `tools/tool-devsync/src/repo-namespacing-handoff.test.ts`                                                                      | 3       | legacy re-pin (10.14), then its Proof comment                                                                 |
| `openspec/changes/adopt-di-composition/tasks.md`                                                                               | 3       | tick 1.7, note 3.3 (unticked), extend 7.5 (10.15)                                                             |
| `openspec/changes/saved-plans/tasks.md`                                                                                        | 3       | "Withdrawn" note on 4.5 (10.15)                                                                               |
| `openspec/changes/adopt-di-composition/verify.md`                                                                              | 1, 2, 3 | each slice appends its own observations                                                                       |

**The module directory holds exactly ten files** after slice 1, and still ten after slice 3:
`README.md`, `check.ts`, `contract.ts`, `module.test.ts`, `module.ts`, `save-plan.ts`,
`saved-plan-integrity.test.ts`, `saved-plan-integrity.ts`, `saved-plan-schedule.ts`,
`saved-plans.feature.ts`. Every section below that counts them says ten; the README index names the
nine that are not the README.

**Neighbours.** No other batch-6 packet owns these paths. `tasks.md` has been touched by every earlier
040.6 packet; this packet's edits are to lines no one else edits. Section 12's hand-over lists are
scoped to each slice's own `base`, so the planner's own commits cannot break them.

## 6. Rehearsed observations

Every row was produced on the throwaway branch in a private worktree of `474be8df`, against the
exact listings of section 10, and restored with `cp` + `cmp` before the next.

| #   | Where                                                                   | Fault injected                                                                                    | Test that observed it                                                                              | Literal fragment observed                                                                                                                                                                                                                                    |
| --- | ----------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| 1   | slice 1 red, unchanged tree                                             | none; `check.ts` does not exist                                                                   | `module.test.ts`                                                                                   | `error: Cannot find module './check'` — `0 pass`, `1 fail`, `1 error`                                                                                                                                                                                        |
| 2   | slice 1 green                                                           | none                                                                                              | `bun test ./libs/wbs/application/core/src/module/saved-plans/`                                     | `16 pass`, `0 fail`, `27 expect() calls`, 2 files; `wbs-core` lint and typecheck exit 0 on the first run                                                                                                                                                     |
| 3   | `module.ts`, the `buildModule` key tuple                                | `['savedPlans', 'savedPlanOptions']`                                                              | `keeps its private bindings out of a host graph`, plus the two label tests                         | `Received function did not throw`; labels `[ "savedPlans", "savedPlanOptions", … ]`; message `Cannot resolve "savedPlanOptions"`. `4 pass`, `3 fail`                                                                                                         |
| 4   | `module.ts`, the label argument alone                                   | `.buildModule(['savedPlans'])`                                                                    | `labels its private bindings with the module name`, `names itself when a host omits a requirement` | `Expected to contain: "application.saved-plans/savedPlanOptions"`; `5 pass`, `2 fail`; the private-binding test stays green                                                                                                                                  |
| 5   | `module.ts`, the `savedPlanOptions` factory's quota spread              | the line `...(quota === undefined ? {} : { quota }),` deleted                                     | `passes a supplied quota through to the installed feature`                                         | `Expected: "refused"`, `Received: "saved"`; `6 pass`, `1 fail`                                                                                                                                                                                               |
| 6   | `check.ts`, the single `return`                                         | `const exposed = { savedPlans: bag.resolve('savedPlans'), bag };` then `return exposed;`          | `exposes only the contract exports from its installer`, first assertion                            | received keys `"savedPlans", + "bag"`; `6 pass`, `1 fail`; `wbs-core:typecheck` exit 0                                                                                                                                                                       |
| 7   | `check.ts`, the same `return`                                           | `savedPlans: Object.assign(bag.resolve('savedPlans'), { resolve: bag.resolve.bind(bag) })`        | the same test, second assertion                                                                    | `Expected: true`, `Received: false`; `6 pass`, `1 fail`; typecheck exit 0                                                                                                                                                                                    |
| 8   | (evidence for section 3, not a proof) `module/saved-plans/save-plan.ts` | `import type { AuthenticatedUser as ShimUser } from '../../service/auth.service';` prepended      | `rejects the checked sideways-type import routes`                                                  | two violations: `'../../service/auth.service' reaches service/auth.service.ts` **and** `AuthenticatedUser reaches module/authentication/authentication.feature.ts` — why rows 9-11 use bare imports                                                          |
| 9   | `module/saved-plans/save-plan.ts`                                       | `import '../../service/auth.service';` prepended                                                  | same test                                                                                          | exactly `"module/saved-plans/save-plan.ts: '../../service/auth.service' reaches service/auth.service.ts"`; `0 pass`, `1 fail`                                                                                                                                |
| 10  | the same file, independently                                            | `import '../authentication/authentication.feature';` prepended                                    | same test                                                                                          | exactly `"module/saved-plans/save-plan.ts: '../authentication/authentication.feature' reaches module/authentication/authentication.feature.ts"`; `0 pass`, `1 fail`                                                                                          |
| 11  | the same file, independently                                            | `import '../../http/endpoint';` prepended                                                         | same test                                                                                          | exactly `"module/saved-plans/save-plan.ts: '../../http/endpoint' reaches http/endpoint.ts"`; `0 pass`, `1 fail`                                                                                                                                              |
| 12  | slice 2, before `compose.ts` changes                                    | none; `build:portable` on the slice-1 tree                                                        | `grep -c "application.saved-plans" dist/libs/wbs/application/core/portable-composition.js`         | no match: `grep` exit 1, count `0` — the composition root does not reach the module yet                                                                                                                                                                      |
| 13  | slice 2 green                                                           | `compose.ts` installs the module                                                                  | the same `grep -c`                                                                                 | `1`                                                                                                                                                                                                                                                          |
| 14  | `compose.ts`, the `plans:` line of `common`                             | `plans: savedPlans,` replaced by a second `installSavedPlans({...same six fields...}).savedPlans` | `composes one Saved plans instance behind both the plans and savedPlans names`                     | `expect(received).toBe(expected)` with two `SavedPlanService` objects; `0 pass`, `1 fail`, `8 filtered out`; typecheck exit 0                                                                                                                                |
| 15  | slice 3, `modules.json` row alone                                       | none; a genuine partial registration                                                              | `pins exact pre-index tuples and passes observe lint from external trust`                          | `pilot-policy.test.ts:375`, `expect(modules.length).toBe(policy.boundaries.length)`: `Expected: 10`, `Received: 11`; `0 pass`, `1 fail`, `22 expect() calls`                                                                                                 |
| 16  | slice 3, `policy.json` boundary added, README not yet in `pilotPaths`   | none                                                                                              | same test                                                                                          | `pilot-policy.test.ts:412`: `Expected: true`, `Received: false`; `0 pass`, `1 fail`, `26 expect() calls` (parity and the structural baseline now pass)                                                                                                       |
| 17  | slice 3 green                                                           | `pilotPaths` entry and the final README added                                                     | the whole `pilot-policy.test.ts`                                                                   | `21 pass`, `0 fail`, `298 expect() calls` (baseline `21`/`0`/`297`: one more per-boundary assertion, eleven boundaries instead of ten)                                                                                                                       |
| 18  | slice 3, legacy pin unchanged, after registration                       | none; the registration alone moves it                                                             | `every legacy source occurrence and relevant text family is pinned`                                | `historical policy selector or baseline` `47` → `49`, `occurrences` `265` → `267`, digest `3eca3cf1…` → `86721c9c2457e04146bd4db56db16869936be5a012fddc671bf2e39989c23d0f`, `unclassified` still `[]`; `Expected  - 3` / `Received  + 3`; `0 pass`, `1 fail` |

Each module assertion has its own mutation: rows 3 and 4 are independent (the label fault leaves the
private-binding test green); rows 6 and 7 split the installer test's two assertions; row 5 is the
only fault the optional quota branch has. Rows 9-11 each produce **exactly one** violation, naming
exactly one of the three new rows, so each row is proven alone. Row 14 is the alias invariant's
production-path negative.

**No compile red in slice 2, on purpose.** E4's slice 2 changed a type (the throttle moved from
`CommonServices` to `AccountfulServices`), so a `@ts-expect-error` could go red on the unchanged
tree. Slice 2 here changes no type: `plans` and `savedPlans` keep type `SavedPlanService` on
`CommonServices`. A `@ts-expect-error` would have nothing true to assert. Slice 2's observed red is
row 12, the composition bundle that does not yet contain the module, and its new check (the alias
test) gets row 14 as its negative.

## 7. Slices

Run every test with `env -u CLAUDECODE -u CLAUDE_CODE_ENTRYPOINT -u AGENT` and prefix Nx with
`NX_DAEMON=false`. Keep exit statuses with
`if cmd >"$log" 2>&1; then status=0; else status=$?; fi; printf 'exit=%s\n' "$status" >>"$log"`;
never read a status through `tee`, never `|| true`. Start lint, typecheck, build and format targets
the same way and poll their logs (preamble rule 19). Scratch lives only under `"$TMPDIR"`, faults and
failing output under `"$TMPDIR/evidence"`; `verify.md` cites basenames only. You never run `git add`,
`git commit` or `git mv`: moves and deletions are `mv`, `cp` and `rm`, and the planner stages them. A
fault is injected by editing the file, observed, then restored with `cp` from a `"$TMPDIR"` copy and
proved with `cmp`. Every step 0 opens with `base=$(git rev-parse HEAD)` and an empty-status check;
every count compared (`K`, `C`, `F`, `E`, `EF`, `M`, `B`, `T`, `TF`, `P`, `N`) is assigned in the
slice that compares it.

Apply the numbered patch from section 10 under `set -e`, running `git apply --check <file>` and then `git apply <file>`.

### Slice 1 — Resolve task 1.7 and seal Saved plans as a DI Bag module

**Step 0.**

```sh
set -euo pipefail
base=$(git rev-parse HEAD); echo "base=$base"
test -z "$(git status --porcelain --untracked-files=all)" && echo "gate: clean tree"
test ! -e libs/wbs/application/core/src/module/saved-plans && echo "gate: module absent"
for f in libs/wbs/application/core/src/service/saved-plan-retry.ts \
  libs/wbs/application/core/src/service/saved-plan-retry.test.ts \
  apps/wbs/be-01/src/service/saved-plan-retry.ts \
  apps/wbs/be-01/src/service/saved-plan-retry.db.test.ts; do test -f "$f"; done
wc -l < libs/wbs/application/core/src/service/saved-plan.service.ts
wc -l < libs/wbs/application/core/src/use-cases/save-plan.ts
python3 -c "import json;print(len(json.load(open('docs/code-organization/kinds.json'))['entries']))"
```

Expect `base=…`, the two gate lines, `996`, `60`, then a number: call it `K` (observed `95`). Then
record, before any edit:

```sh
set -euo pipefail
mkdir -p "$TMPDIR/evidence"
log="$TMPDIR/evidence/slice1-core-gate-baseline.log"
if NX_DAEMON=false bunx nx run-many -t lint,typecheck -p wbs-core --skip-nx-cache >"$log" 2>&1; then status=0; else status=$?; fi; printf 'exit=%s\n' "$status" >>"$log"
log="$TMPDIR/evidence/slice1-be01-typecheck-baseline.log"
if NX_DAEMON=false bunx nx run wbs-be-01:typecheck --skip-nx-cache >"$log" 2>&1; then status=0; else status=$?; fi; printf 'exit=%s\n' "$status" >>"$log"
log="$TMPDIR/evidence/slice1-core-baseline.log"
if (cd libs/wbs/application/core && env -u CLAUDECODE -u CLAUDE_CODE_ENTRYPOINT -u AGENT bun test src) >"$log" 2>&1; then status=0; else status=$?; fi; printf 'exit=%s\n' "$status" >>"$log"
tail -5 "$log"
log="$TMPDIR/evidence/slice1-be01-saved-baseline.log"
if (cd apps/wbs/be-01 && env -u CLAUDECODE -u CLAUDE_CODE_ENTRYPOINT -u AGENT bun test $(ls ./src/service/saved-plan*.db.test.ts ./src/controller/saved-plan*.test.ts)) >"$log" 2>&1; then status=0; else status=$?; fi; printf 'exit=%s\n' "$status" >>"$log"
tail -5 "$log"
```

The typecheck runs first on purpose (addendum 14): the core baseline then already sees any `dist/`
the typecheck left. Expect `exit=0` in all four logs. Call the core pass count `C` and file count `F`
(observed `570 pass` over 59 files); call the be-01 saved-plan pass count `E` and file count `EF`
(observed `124 pass` over 13 files). This slice ends at `C + 1` over `F` (module.test.ts adds 7
tests and one file; the deleted retry unit test removes 6 tests and one file; the integrity test's 9
move and stay counted) and at `E - 1` over `EF - 1` (the deleted database test held one test).

**Steps — test first, then the implementation, in this one slice.**

1. `mkdir -p libs/wbs/application/core/src/module/saved-plans`, create `module.test.ts` there from
   10.1 verbatim, and run `bun test ./libs/wbs/application/core/src/module/saved-plans/module.test.ts`.
   Expect row 1's red (`Cannot find module './check'`, `0 pass`, `1 fail`, `1 error`). Save the log.
   This red is evidence, not a commit.
2. Resolve task 1.7: `rm` the four files section 4 lists, then apply 10.5's diff (barrel line,
   `service-boundaries.test.ts` entry, two `kinds.json` rows).
3. Move the code. From the repository root:

```sh
set -euo pipefail
c=libs/wbs/application/core/src
cp "$c/service/saved-plan.service.ts" "$c/module/saved-plans/saved-plans.feature.ts"
cp "$c/use-cases/save-plan.ts" "$c/module/saved-plans/save-plan.ts"
cp "$c/service/saved-plan-integrity.ts" "$c/module/saved-plans/saved-plan-integrity.ts"
cp "$c/service/saved-plan-schedule.ts" "$c/module/saved-plans/saved-plan-schedule.ts"
mv "$c/service/saved-plan-integrity.test.ts" "$c/module/saved-plans/saved-plan-integrity.test.ts"
```

Then apply 10.2's diff (import lines only, five files), and replace the four old files' content
with 10.3's shims. The `mv` is an **authorised deletion** of the old test path: its 9 tests must
exist at exactly one path, and no file imports a test.

4. Create `contract.ts`, `module.ts`, `check.ts` and `README.md` from 10.4 verbatim (no `Proof:`
   comments yet; the README has no `module-index` block and no "Wiki registration" section yet).
5. `bun test ./libs/wbs/application/core/src/module/saved-plans/` → exit 0, `16 pass`, `0 fail`,
   `27 expect() calls` across 2 files (row 2).
6. `wbs-core` lint and typecheck, and `wbs-be-01:typecheck`, each under the status wrapper → exit 0.
   Only rule-17 diagnostics (`simple-import-sort/*`, `prettier/prettier`) may be fixed with
   `bunx eslint --fix` on files this slice owns; anything else is a stop.
7. Apply 10.6's diff to `ports/sideways-type-boundaries.test.ts` (three rows plus a JSDoc paragraph;
   the existing rows are unchanged). `bun test ./libs/wbs/application/core/src/ports/sideways-type-boundaries.test.ts`
   → `1 pass`.
8. The negatives of section 6, **one at a time, each restored and `cmp`-proved before the next**:
   rows 3, 4, 5 (`module.ts`), 6, 7 (`check.ts`) against
   `bun test ./libs/wbs/application/core/src/module/saved-plans/module.test.ts`; rows 9, 10, 11
   (each a single line prepended to `module/saved-plans/save-plan.ts`) against the sideways suite.
   For rows 6 and 7 also run `wbs-core:typecheck` on the mutated tree and record its exit 0. Save each
   mutation as a patch and each failing output beside it. Row 8 is not required.
9. Only now apply 10.7's diff: the five observed `Proof:` comments (three in `module.ts`, two in
   `check.ts`) and the three in the sideways test's JSDoc. Change the date only if yours differs, and change a
   fragment only if what you saw differs (then record the difference).
10. Planner-only, and why: `tools/tool-devsync/src/service-kinds.test.ts` compares `kinds.json` to
    `git ls-files`, which still lists the four deleted files until the planner stages the deletions.
    Run this filesystem substitute instead, and expect `93 []`:

```sh
python3 -c "import json,os;e=json.load(open('docs/code-organization/kinds.json'))['entries'];print(len(e),[x['path'] for x in e if not os.path.isfile(x['path'])])"
```

11. Closing checks, each under the status wrapper: `(cd libs/wbs/application/core && bun test src)` →
    exit 0, `C + 1` passes over `F` files (observed `571` over 59); be-01 saved-plan files as in step
    0 → `E - 1` over `EF - 1` (observed `123` over 12); `wbs-core` lint and typecheck → exit 0;
    `wbs-be-01:typecheck` → exit 0; `GSETTINGS_BACKEND=memory bunx nx format:check --all` → exit 0.
12. Append to `openspec/changes/adopt-di-composition/verify.md` a `### Saved plans, Slice 1 — <date>`
    section: `base`, `K`, `C`/`F`, `E`/`EF`, the red, the green, every fault of rows 3-7 and 9-11 with
    its fragment and evidence basenames, the step-10 substitute, and one line stating the preserved K3
    debt (`plans` and `capture` are repository ports, tracked under 7.4). Then rerun the format check.
13. Hand-over: section 12's slice-1 modified and deleted paths must equal
    `git diff --name-only "$base"`, and its new paths `git ls-files --others --exclude-standard`.

Planner commit: `refactor(core): seal Saved plans as a DI Bag module and delete the unadopted save retry`.
The planner stages with `git add -A` over exactly section 12's paths; Git's rename detection reports
`saved-plan-integrity.test.ts` as a rename. The planner then runs `tool-devsync:test` whole (it
covers `service-kinds.test.ts`) and checks the moved code as in section 8.

### Slice 2 — Compose Saved plans from its sealed module

**Step 0.**

```sh
set -euo pipefail
base=$(git rev-parse HEAD); echo "base=$base"
test -z "$(git status --porcelain --untracked-files=all)" && echo "gate: clean tree"
test -f libs/wbs/application/core/src/module/saved-plans/module.ts && echo "gate: slice 1 landed"
grep -cF "new SavedPlanService({" libs/wbs/application/core/src/compose.ts
python3 -c "import json;print(len(json.load(open('docs/code-organization/kinds.json'))['entries']))"
```

Expect `base=…`, both gates, `1`, then `K` (observed `93`). Record, before any edit, the be-01
typecheck and the core baseline exactly as slice 1's step 0 does (`slice2-…` log names), and call
the pass and file counts `C` and `F` (observed `571` over 59). This slice ends at `C + 1` over `F`:
one new test inside the existing `compose.test.ts`. Then record the composition bundle's red:

```sh
set -euo pipefail
log="$TMPDIR/evidence/slice2-portable-build-baseline.log"
if NX_DAEMON=false bunx nx run wbs-core:build:portable --skip-nx-cache >"$log" 2>&1; then status=0; else status=$?; fi; printf 'exit=%s\n' "$status" >>"$log"
bundle=dist/libs/wbs/application/core/portable-composition.js
test -f "$bundle"
if count=$(grep -c "application.saved-plans" "$bundle"); then echo "count=$count"; else status=$?; test "$status" -eq 1; echo "count=0 (grep exit 1)"; fi
```

Expect `exit=0` in the log and `count=0 (grep exit 1)` (row 12). A missing bundle stops at `test -f`.

1. Apply 10.8's diff (the alias test only) and run
   `bun test ./libs/wbs/application/core/src/compose.test.ts` → `9 pass`, `0 fail`. It is green on
   the unchanged `compose.ts`, because the aliases already share one instance; step 4 proves it can
   fail.
2. Apply 10.9's diff: `compose.ts` imports `installSavedPlans` and the `SavedPlanService` **type**
   from the module and replaces `new SavedPlanService({` with `const { savedPlans } = installSavedPlans({`
   — the six fields unchanged, the aliases unchanged; `index.ts` gains two export lines.
3. Apply 10.10's diff to `kinds.json` (four rows rewritten in place; count unchanged).
4. Row 14: in `compose.ts`, replace the line `    plans: savedPlans,` inside `const common` with the
   mutation of section 6 row 14 (the full replacement text is in 10.11's note), run the named test
   with `-t "composes one Saved plans instance behind both the plans and savedPlans names"`, record
   `0 pass`, `1 fail`, restore, `cmp`, rerun green. Then apply 10.11's Proof diff.

| Command (each under the status wrapper)                                                         | Expect                                            |
| ----------------------------------------------------------------------------------------------- | ------------------------------------------------- |
| `NX_DAEMON=false bunx nx run-many -t test:unit,lint,typecheck -p wbs-core --skip-nx-cache`      | exit 0                                            |
| `bun test ./libs/wbs/application/core/src/compose.test.ts`                                      | exit 0, `9 pass`, `0 fail`                        |
| `NX_DAEMON=false bunx nx run wbs-core:build:portable --skip-nx-cache`, then the `grep -c` above | exit 0, then `count=1` or more (row 13)           |
| `NX_DAEMON=false bunx nx run wbs-be-01:typecheck --skip-nx-cache`                               | exit 0                                            |
| `(cd libs/wbs/application/core && bun test src)`                                                | exit 0, `C + 1` over `F` (observed `572` over 59) |
| the `kinds.json` count, and slice 1's step-10 substitute                                        | `K` unchanged; `93 []`                            |
| `grep -cF "new SavedPlanService({" libs/wbs/application/core/src/compose.ts`                    | `0` (use the `if count=$(…)` form: grep exits 1)  |

Append `### Saved plans, Slice 2 — <date>` to `verify.md`: `base`, `K`, `C`/`F`, the bundle red and
green, the alias test green on the unchanged root, row 14 with evidence, the closing counts; then
`GSETTINGS_BACKEND=memory bunx nx format:check --all` → exit 0.

Planner commit: `refactor(core): compose Saved plans from its sealed module`.

### Slice 3 — Register Saved plans in the wiki content-review pilot and record the tasks

**Step 0.**

```sh
set -euo pipefail
base=$(git rev-parse HEAD); echo "base=$base"
test -z "$(git status --porcelain --untracked-files=all)" && echo "gate: clean tree"
git log -1 --format=%H -- libs/wbs/application/core/src/module/saved-plans/module.ts
python3 -c "import json;print(len(json.load(open('docs/wiki-policy/modules.json'))['modules']))"
python3 -c "import json;print(len(json.load(open('docs/wiki-policy/policy.json'))['boundaries']))"
git ls-tree 7851161bf96312750d07b933ca5d42b75ce575c7 -- libs/core/src/service/saved-plan.service.ts
```

Expect `base=…`, the gate, a commit hash, `M` and `B` (observed `10` and `10`), then exactly
`100644 blob f3a12fbc600b51ff3794e3593c4a6634960198d9	libs/core/src/service/saved-plan.service.ts`.
If that line prints nothing, stop. Then, before any edit, each under the status wrapper:

```sh
NX_DAEMON=false bunx nx run-many -t typecheck -p tool-devsync,twilight-burokrat --skip-nx-cache
NX_DAEMON=false bunx nx run twilight-burokrat:lint:source --skip-nx-cache
NX_DAEMON=false bunx nx run tool-devsync:lint --skip-nx-cache
(cd apps/wiki/cli && TOOL_WIKI_TRUSTED_NODE_MODULES=$PWD/../../../node_modules timeout 900 env -u CLAUDECODE -u CLAUDE_CODE_ENTRYPOINT -u AGENT bun test --preload ../../../tools/test/scratch/preload.ts src/policy/pilot-policy.test.ts)
env -u CLAUDECODE -u CLAUDE_CODE_ENTRYPOINT -u AGENT bun test ./tools/tool-devsync/src/repo-namespacing-handoff.test.ts -t "every legacy source occurrence"
```

Expect exit 0 for all. Call the pilot file's tests, failures and `expect()` calls `T`, `TF`, `P`
(observed `21`, `0`, `297`; the run takes about 340 seconds). The legacy pin passes
(`1 pass`). Run the OpenSpec validation standard block and call `passed` `N` (observed `114`).

**Registration, in the order it must be observed.** The pilot suite clones committed `HEAD` and
overlays only `pilotPaths` from the working tree (`pilot-policy.test.ts:30-47`); slices 1 and 2 are
committed, so the module's files are in `HEAD`.

1. Apply 10.12a (`modules.json`: one row, sorted before `module.application.use-cases`). Run
   `(cd apps/wiki/cli && TOOL_WIKI_TRUSTED_NODE_MODULES=$PWD/../../../node_modules env -u CLAUDECODE -u CLAUDE_CODE_ENTRYPOINT -u AGENT bun test --preload ../../../tools/test/scratch/preload.ts src/policy/pilot-policy.test.ts -t "pins exact pre-index tuples")`
   → the PARITY red (row 15).
2. Apply 10.12b (`policy.json`: one boundary after `boundary.application.authentication`). Rerun the
   same command → the DISCOVERED-INDEX red (row 16).
3. Apply 10.12c (`pilotPaths` entry) and replace the module README with 10.13 verbatim. Rerun the
   whole pilot file → green (row 17): `T` tests, `TF` failures, `P + 1` assertions.
4. Rerun the legacy-pin test **with the pin unchanged** → red (row 18). Save it. Only then apply
   10.14's diff (the numbers), rerun → `1 pass`, and then apply 10.14's Proof diff. No other pinned
   literal in that file may move; if one does, stop.
5. Apply 10.15's two diffs (`adopt-di-composition/tasks.md`: tick 1.7, note 3.3 **unticked**, extend
   7.5; `saved-plans/tasks.md`: the 4.5 "Withdrawn" note).
6. Rerun step 0's run-many typecheck, `twilight-burokrat:lint:source`, `tool-devsync:lint` and the
   legacy-pin test → exit 0 (the pilot suite already reran green in step 3); `wbs-core:typecheck` →
   exit 0; the OpenSpec block → `passed` `N`, `failed` `0`.
7. Append `### Saved plans, Slice 3 — <date>` to `verify.md`: `base`, `M`, `B`, the frozen tuple,
   rows 15-18 with evidence basenames, `T`/`TF`/`P` before and after, the four checks, `N`. Then
   `GSETTINGS_BACKEND=memory bunx nx format:check --all` → exit 0.

Planner commit: `docs(core): register Saved plans' sealed module in the wiki content-review pilot`.

**Planner-only, after this commit.** `bun run apps/wiki/cli/src/cli.ts check-indexes committed <repository> <slice 3 commit>`
is **index validation** (`checkIndexes`, imported at `apps/wiki/cli/src/cli.ts:19` and called at `:186`): it shows the index is
discovered with its members. It is **not** the `MOD-LAYOUT` rule (`moduleLayoutObservations`,
`apps/wiki/cli/src/rules/kinds.ts:137`), which it does not invoke. Rehearsed against the throwaway slice-3 commit `39ae91f8`: 14 indexes, one with `"moduleId": "module.application.saved-plans"`, all nine non-README files as `members`, the six declared consumers, and no `reviewDebt` entry naming it.

## 8. Planner-only checks

| Check                                                                                                                                                                                                   | Why the planner's                                                      | Observed on the rehearsed tree                                                                        |
| ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------- |
| Moved-code identity: for each of 10.2's five files, copy the `$base` version of the source path to a scratch file, apply that file's section of 10.2 to it, and `cmp` it with the committed module file | Proves the moved bodies differ only in 10.2's import lines             | all five `cmp` clean (the extraction script of section 15 does the same)                              |
| `NX_DAEMON=false env -u CLAUDECODE -u CLAUDE_CODE_ENTRYPOINT -u AGENT bunx nx run tool-devsync:test --skip-nx-cache`, staged                                                                            | Writes Git objects; `service-kinds.test.ts` needs the deletions staged | slices 1, 2 and 3: `366 pass`, `0 fail`, 25 files, through `planner-commit.sh`                        |
| `NX_DAEMON=false bunx nx run wbs-be-01:test`                                                                                                                                                            | Opens SQLite databases as a whole target                               | **not run** by the planning author; expect the step-0 total minus the one deleted database test       |
| `NX_DAEMON=false bunx nx run wbs-core:test:portable`                                                                                                                                                    | Playwright; no browser in the sandbox                                  | **not run**                                                                                           |
| `NX_DAEMON=false bunx nx run twilight-burokrat:test` and `:test:package --skip-nx-cache`                                                                                                                | Whole listener suite; package suite listens                            | **not run** (only `pilot-policy.test.ts` was run, section 6)                                          |
| `bin/h2puni-gate.sh <sha>`                                                                                                                                                                              | Host-wide heavy lock                                                   | **not run**                                                                                           |
| Rows 6 and 7's `wbs-core:typecheck` on the mutated `check.ts`                                                                                                                                           | Still required of the executor (slice 1 step 8)                        | exit 0 both times in the author's rehearsal; review round 1 did **not** replay these two runs         |
| `check-indexes committed` (slice 3 note)                                                                                                                                                                | Index validation, not MOD-LAYOUT                                       | 14 indexes; `module.application.saved-plans` with 9 members and 6 consumers; no review debt naming it |

This table supplements the batch-1 README's "Integration verification" matrix.

**Known race, not this packet's.** If `apps/wiki/cli/src/admission/claims.db.test.ts` ›
`bounds terminal lock contention and retries until a held write commits` fails, record it and rerun
that file once.

## 9. What the next 040.6 packets should be

1. **Saved plans' K2 fold.** Moving rename's and delete's project read and `saved_plans_changed`
   publication out of `http/saved-plan.routes.ts` into the module (one `SavedPlans` feature contract
   for the six operations, the map's line 48) is what task 3.3 still owes. It changes the routes'
   collaborators, so it needs its own packet with route-level tests; tick 3.3 there.
2. **Optimization** stays last (tasks 1.5 and 1.6's cache-key port are still open) and lives under
   `apps/wbs/be-01`, so its identifier is `module.backend.optimization`.
3. **Domain moves.** The four saved-plan domain files move to `libs/wbs/domain` in their own packet;
   the Saved plans module then imports them from `@wbs/domain`.

## 10. Exact content

The [packet input archive](composition-plan-inputs.zip) contains the numbered listings and patches. Read one with `unzip -p composition-plan-inputs.zip 040-6-e5-saved-plans/01.listing`, or extract this packet with the [reader](read-composition-inputs.py).

### 10.1 `module/saved-plans/module.test.ts` (slice 1 step 1)

Fixture `01.listing`.

### 10.2 Import lines of the five moved files (slice 1 step 3 — applied after the `cp`/`mv`)

Fixture `01.patch`.

### 10.3 The four compatibility shims (slice 1 step 3 — full replacement content)

`libs/wbs/application/core/src/service/saved-plan.service.ts`:

Fixture `02.listing`.

`libs/wbs/application/core/src/service/saved-plan-integrity.ts`:

Fixture `03.listing`.

`libs/wbs/application/core/src/service/saved-plan-schedule.ts`:

Fixture `04.listing`.

`libs/wbs/application/core/src/use-cases/save-plan.ts`:

Fixture `05.listing`.

### 10.4 `contract.ts`, `module.ts`, `check.ts`, slice-1 `README.md` (slice 1 step 4 — no `Proof:` comments)

`contract.ts`:

Fixture `06.listing`.

`module.ts`:

Fixture `07.listing`.

`check.ts`:

Fixture `08.listing`.

`README.md`:

Fixture `09.listing`.

### 10.5 Task 1.7's reference removals (slice 1 step 2)

Fixture `02.patch`.

### 10.6 Sideways rows (slice 1 step 7)

Fixture `03.patch`.

### 10.7 Slice 1's Proof comments (slice 1 step 9 — only after rows 3-7 and 9-11 were observed)

Fixture `04.patch`.

### 10.8 The alias test (slice 2 step 1)

Fixture `05.patch`.

### 10.9 `compose.ts` and `index.ts` (slice 2 step 2)

Fixture `06.patch`.

### 10.10 `kinds.json` shim rows (slice 2 step 3)

Fixture `07.patch`.

### 10.11 Row 14's mutation, and the alias test's Proof comment (slice 2 step 4)

Row 14 replaces the single line `    plans: savedPlans,` inside `const common: CommonServices = {` with:

Fixture `10.listing`.

After observing it and restoring, apply:

Fixture `08.patch`.

### 10.12 Registration (slice 3 steps 1-3)

10.12a, `modules.json`:

Fixture `09.patch`.

10.12b, `policy.json`:

Fixture `10.patch`.

10.12c, `pilotPaths`:

Fixture `11.patch`.

### 10.13 The final README (slice 3 step 3 — full content)

It names its predecessor by filename only: `tool-devsync`'s `LEGACY_ROOT` scan refuses a current
README that spells a pre-namespacing path (E4 section 6 row 18).

Fixture `11.listing`.

### 10.14 Legacy re-pin (slice 3 step 4 — the numbers only after the red, the Proof after the green)

Fixture `12.patch`.

Then:

Fixture `13.patch`.

### 10.15 Task records (slice 3 step 5)

Fixture `14.patch`.

Fixture `15.patch`.

## 11. Global stop conditions

- A red checkpoint reports `0 tests ran`.
- A mutation leaves its named test passing: restore, check the location against section 10, redo
  once, stop if it still passes.
- A step-0 line does not print what it says, or the step-0 tree is not clean.
- `git apply --check` refuses any section-10 diff: the file drifted; report, do not repair.
- A pin differs from step 0 other than by this packet's own prescribed change (`kinds.json` 95 → 93 in
  slice 1 and unchanged in slice 2; wiki modules and boundaries +1 each in slice 3; the legacy pin
  exactly as row 18 states).
- Any change to what `SavedPlanService` or `savePlan` does. The **only** permitted source changes to
  moved code are 10.2's import lines; the only permitted composition change is 10.9's.
- A network access or an OpenSpec download.
- A check needs an edit this packet does not prescribe.

**Not a stop:** an Nx target outliving the tool's wait is still running (rule 19); extra failing
tests under a mutation (rule 16) are recorded.

## 12. Ready to commit

Each slice hands over `git diff --name-only "$base"` plus `git ls-files --others --exclude-standard`.

| Slice | Modified (tracked)                                                                                                                                                                                                                                                                                                                                                                      | Untracked (new)                                                                                                                                                                                                                                                                   | Deleted                                                                                                                                                                                                                                                   |
| ----- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 1     | `docs/code-organization/kinds.json`, `openspec/changes/adopt-di-composition/verify.md`, and under `libs/wbs/application/core/src/`: `index.ts`, `ports/sideways-type-boundaries.test.ts`, `service/saved-plan-integrity.ts`, `service/saved-plan-schedule.ts`, `service/saved-plan.service.ts`, `service/service-boundaries.test.ts`, `use-cases/save-plan.ts`                          | all **ten** files under `libs/wbs/application/core/src/module/saved-plans/`: `README.md`, `check.ts`, `contract.ts`, `module.test.ts`, `module.ts`, `save-plan.ts`, `saved-plan-integrity.test.ts`, `saved-plan-integrity.ts`, `saved-plan-schedule.ts`, `saved-plans.feature.ts` | `apps/wbs/be-01/src/service/saved-plan-retry.db.test.ts`, `apps/wbs/be-01/src/service/saved-plan-retry.ts`, and under `libs/wbs/application/core/src/service/`: `saved-plan-integrity.test.ts` (moved), `saved-plan-retry.test.ts`, `saved-plan-retry.ts` |
| 2     | `docs/code-organization/kinds.json`, `openspec/changes/adopt-di-composition/verify.md`, `libs/wbs/application/core/src/compose.test.ts`, `libs/wbs/application/core/src/compose.ts`, `libs/wbs/application/core/src/index.ts`                                                                                                                                                           | nothing                                                                                                                                                                                                                                                                           | nothing                                                                                                                                                                                                                                                   |
| 3     | `apps/wiki/cli/src/policy/pilot-policy.test.ts`, `docs/wiki-policy/modules.json`, `docs/wiki-policy/policy.json`, `libs/wbs/application/core/src/module/saved-plans/README.md`, `openspec/changes/adopt-di-composition/tasks.md`, `openspec/changes/adopt-di-composition/verify.md`, `openspec/changes/saved-plans/tasks.md`, `tools/tool-devsync/src/repo-namespacing-handoff.test.ts` | nothing                                                                                                                                                                                                                                                                           | nothing                                                                                                                                                                                                                                                   |

Slice 1: 9 modified, 10 new, 5 deleted (24 paths). Slice 2: 5 modified. Slice 3: 8 modified. The
planner may add a revised packet file to its own commits; the lists are scoped to `$base`, so that
does not break them.

## 13. Findings

- **Map:** no defect. Its Saved plans row, its file ledger (lines 215, 232, 236) and its alias rule
  match the tree.
- **Task 3.3's wording is larger than a sealing packet.** It names the six-operation fold ("the
  publication after save, rename and delete"). Only save's half exists in the moved code, so 3.3
  stays unticked with a precise note (section 10.15), not ticked on a partial basis.
- **`kinds.json`'s retry rationale predicted this decision** ("wire it into the save route or delete
  it with saved-plans task 4.5"); slice 3's note on 4.5 closes that loop.
- **Landed code of packets A-E4:** no defect found.

## 14. Document exemption (precondition, not a slice)

Sections 3 and 4 and the tasks diffs cite `libs/core/src/service/saved-plan.service.ts` as the
frozen-revision predecessor. `docs/findings/current-document-check-exemptions.json` carries this
packet's `legacy-root` entry, committed with the packet itself; no slice touches that file.

## 15. `git apply --check` verification

The original rehearsal extracted these patches from the packet and applied them in
slice order to a disposable worktree of `474be8df`, with the filesystem steps each slice prescribes
in between, and the resulting tree compared with the rehearsed slice commits.

```sh
#!/usr/bin/env bash
# Usage: extract.sh <repository> <packet.md> <slice1-sha> <slice2-sha> <slice3-sha>
set -euo pipefail
repo=$1; packet=$2; s1=$3; s2=$4; s3=$5
work=$(mktemp -d "${TMPDIR:?}/e5-extract-XXXXXX")
python3 "$(dirname "$packet")/read-composition-inputs.py" "$packet" "$work"
test "$(ls "$work"/*.patch | wc -l)" -eq 15
test "$(ls "$work"/*.listing | wc -l)" -eq 11
wt="$work/tree"
git -C "$repo" worktree add --quiet --detach "$wt" 474be8df0826bdd36ce4003adb1034b880d3fa6a
cd "$wt"
c=libs/wbs/application/core/src
m=$c/module/saved-plans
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
mkdir -p "$m"
cp "$work/01.listing" "$m/module.test.ts"
rm "$c/service/saved-plan-retry.ts" "$c/service/saved-plan-retry.test.ts" \
  apps/wbs/be-01/src/service/saved-plan-retry.ts apps/wbs/be-01/src/service/saved-plan-retry.db.test.ts
apply 02
cp "$c/service/saved-plan.service.ts" "$m/saved-plans.feature.ts"
cp "$c/use-cases/save-plan.ts" "$m/save-plan.ts"
cp "$c/service/saved-plan-integrity.ts" "$m/saved-plan-integrity.ts"
cp "$c/service/saved-plan-schedule.ts" "$m/saved-plan-schedule.ts"
mv "$c/service/saved-plan-integrity.test.ts" "$m/saved-plan-integrity.test.ts"
apply 01
cp "$work/02.listing" "$c/service/saved-plan.service.ts"
cp "$work/03.listing" "$c/service/saved-plan-integrity.ts"
cp "$work/04.listing" "$c/service/saved-plan-schedule.ts"
cp "$work/05.listing" "$c/use-cases/save-plan.ts"
cp "$work/06.listing" "$m/contract.ts"
cp "$work/07.listing" "$m/module.ts"
cp "$work/08.listing" "$m/check.ts"
cp "$work/09.listing" "$m/README.md"
apply 03
apply 04
test "$(ls "$m" | wc -l)" -eq 10
same_as "$s1"
# Slice 2
apply 05
apply 06
apply 07
apply 08
same_as "$s2"
# Slice 3 (listing 10 is row 14's mutation text, not a file)
apply 09
apply 10
apply 11
cp "$work/11.listing" "$m/README.md"
apply 12
apply 13
apply 14
apply 15
same_as "$s3"
cd "$repo"
git worktree remove --force "$wt"
echo "all 15 diffs applied in slice order; every slice tree equals its rehearsal commit"
```

Output:

```text
diffs=15 listings=11
applied 02
applied 01
applied 03
applied 04
tree equals 54bb3b45
applied 05
applied 06
applied 07
applied 08
tree equals da2dceb3
applied 09
applied 10
applied 11
applied 12
applied 13
applied 14
applied 15
tree equals 39ae91f8
all 15 diffs applied in slice order; every slice tree equals its rehearsal commit
```

The rehearsal commits were throwaway: slice 1 `54bb3b45`, slice 2 `da2dceb3`, slice 3 `39ae91f8`, on branch `rehearse/040-6-e5-saved-plans-r2` (not pushed; kept only as the comparison target of the script above). They replace the first revision's `1c8c28db`, `dcb2fc69` and `033d8a1e` on branch `rehearse/040-6-e5-saved-plans`, which is kept unchanged; review round 1's fixes changed three committed texts (the `use-cases/save-plan.ts` shim comment, the slice-1 README's Consumers line and the saved-plans 4.5 note), so the comparison target had to change with them.

## 16. Deferred: label agreement

[Packet I](040-6-i-label-agreement.md) later implemented the check.

## 17. Batch-6 addendum, point by point

| #   | Point                                | Where this packet meets it                                                                                     |
| --- | ------------------------------------ | -------------------------------------------------------------------------------------------------------------- |
| 1   | Fixture reproduces the failure first | §6 row 1 (module red), row 12 (bundle red), rows 15, 16, 18 (registration and pin reds), all on unchanged code |
| 2   | Test code passes typecheck and lint  | §6 row 2; `wbs-core` lint/typecheck on each rehearsed slice; lefthook passed on all three rehearsal commits    |
| 3   | Commit-safe hand-over counts         | §12, scoped to each slice's `$base`                                                                            |
| 4   | Commands can show failure            | §7 status wrapper; `if count=$(grep …)` form                                                                   |
| 5   | Tests reading `HEAD`                 | §7 slice 3 preamble: slices 1-2 are committed before the pilot suite runs                                      |
| 6   | Sandbox facts                        | §7 slice 1 step 10 (service-kinds is planner-only); §8                                                         |
| 7   | Known race                           | §8                                                                                                             |
| 8   | Names                                | `module.application.saved-plans`; label `application.saved-plans`; Twilight Burokrat                           |
| 9   | Packet form, public repo             | one planner commit per slice; no private absolute path outside the launcher lines                              |
| 10  | Pins                                 | no `bun.lock`, `package.json` or library version change                                                        |
| 11  | `\|\| test $? -eq 1` after pipelines | not used; single-command `if … then … else status=$?` form only                                                |
| 12  | Planner chains stop                  | the planner commit helper is used as-is; no chained push                                                       |
| 13  | Index every module file              | §10.13 names all nine non-README files                                                                         |
| 14  | Bun path vs filter                   | every focused run uses `./…` or `cd <project>`; typecheck before baselines (§7 slice 1 step 0)                 |
| 15  | Interleaving property tests          | not triggered: no owner, queue, lock or retry logic is added (one is deleted)                                  |
| 16  | Model-based tests                    | not triggered                                                                                                  |
| 17  | Seed earlier evidence                | no slice reads earlier evidence; no `--seed` (dispatch paragraph)                                              |
| 18  | Symbol-based boundary checks         | §10.6 reuses the TypeChecker-based checker; §3 records its shim behaviour                                      |
| 19  | ugrep exits 1 on missing file        | `test -f` precedes every `grep` on a file (slice 2 bundle)                                                     |
| 20  | Promise only what a check keeps      | task 3.3 left unticked; `check-indexes` called index validation; no compile red claimed for slice 2 (§6)       |
