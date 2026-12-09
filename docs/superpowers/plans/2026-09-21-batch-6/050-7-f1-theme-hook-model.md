# 050.7 f1 — the theme hook's state machine, its model-based test, and the delivery call sites

|             |                                                                                                                                                                                                                                                           |
| ----------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Work item   | 050.7 "Three lifetimes with DI Bag and the runtime owner: application, session, project" — **ninth packet**                                                                                                                                               |
| Size class  | L — three slices, each one executor attempt                                                                                                                                                                                                               |
| Predecessor | [050.7e](050-7-e-page-lifecycle.md), the runtime services of [050.7c](050-7-c-application-context.md), the withdrawal rules of [050.7d](050-7-d-withdrawal-and-page-lifecycle.md)                                                                         |
| Replaces    | [050.7f, held](050-7-f-delivery-call-sites.md). Lesson 16 of the batch addendum asked for a state-machine record and a model-based test before any call-site packet; this packet is that, and it carries the call sites the held packet had converged on. |
| Revision    | Fourth. Rounds 1 and 2 refused it; round 3 said READY AFTER FIXES. Sections 14, 14b and 14c dispose of every finding of all three.                                                                                                                        |
| Schema      | OpenSpec change `adopt-frontend-lifetimes`, already `sdd-lean`. Task 3 stays unchecked.                                                                                                                                                                   |

## 1. Goal, non-goals, and the cut

**Goal.** Move `apps/wbs/fe-01/src/lib/theme.ts` off the module-load preferences duplicate
(`modules/preferences/composition.ts`) and onto the page runtime's own preferences, through
`useApplicationServicesState()` — with the hook's lifecycle behaviour written down as a state
machine, executed against a reference model under generated interleavings, and proved to have
teeth by five sabotages of the implementation.

**Non-goals.**

- The other four delivery call sites: `components/wbs/gantt-detail.ts`,
  `components/wbs/project-page.tsx`, `components/wbs/project-settings-modal.tsx`, and
  `lib/remembered.ts`, whose two factories the layout module uses. They wait on a later packet, and
  so does `components/wbs/remembered-layout.ts`'s module-scope `storedMermaidSectionMode`
  (line 247), which has to become lazy before `lib/remembered.ts`'s own site can move.
- Deleting `modules/preferences/composition.ts`. It still has four importers.
- The preferences module's `module-index` registration. Its README exists and says it carries no
  such block yet; adopting one is its own packet, and task 3 of the change stays unchecked for
  that reason as well as for the four remaining call sites.
- Any change to `lifetime-slot.ts`, `application-runtime.ts`, `application-services-context.tsx`
  or `application-bootstrap.tsx`. This packet only **reads** them.

**Why `theme.ts` and not the other four.** What all five sites share is a dependency on the
**module-load preferences composition** (`modules/preferences/composition.ts`), not one shape of
store: the individual handles differ. `components/wbs/project-settings-modal.tsx:76` builds its
handle per call, `const storedSection = (projectId: string) =>
rememberedPreferences.projectSettingsSection(projectId, isSettingsSection)`; `lib/remembered.ts`
builds handles inside its two exported factories; and the per-project factories that call those live
in `components/wbs/remembered-layout.ts`.

`theme.ts`'s own handle is the separate case, and it is why this site goes first: it is a single
**module-scope** binding, `const storedChoice = rememberedPreferences.themeChoice(isThemeChoice);`
(section 4 records the line), read only by `useTheme` and the three bare functions that hook calls.
One hook boundary therefore moves the whole site and nothing else has to change shape.

What blocks the rest is `components/wbs/remembered-layout.ts`'s module-scope
`storedMermaidSectionMode` (line 247): a module-scope binding cannot read a React context, so it has
to become lazy before the factories above it can take a runtime's preferences. That is the decision
this packet does not take, and the three remaining component sites wait behind it.

## 2. Read first

| File                                                                   | Why                                                                                                 |
| ---------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------- |
| `AGENTS.md`, `LLM_README.md`                                           | Rules R1–R5 and the routing index.                                                                  |
| `docs/superpowers/plans/2026-09-19-batch-1/README.md`                  | "Execution contract", "Standard blocks every packet uses", and the strict OpenSpec `jq` block.      |
| `apps/wbs/fe-01/src/lib/theme.ts`                                      | The file this packet changes. Its JSDoc is the design record after slice 2.                         |
| `apps/wbs/fe-01/src/modules/preferences/contract.ts`                   | `Remembered`, `Preferences`, `RememberedPreferences`, `IsRuntimeLive` and the two refusal messages. |
| `apps/wbs/fe-01/src/modules/preferences/preferences.resource.ts`       | `ensureLive` — the withdrawn refusal, and where every read rechecks liveness.                       |
| `apps/wbs/fe-01/src/modules/preferences/browser-storage.repository.ts` | `revocableStorage` — the revoked refusal.                                                           |
| `apps/wbs/fe-01/src/runtime/application-services-context.tsx`          | `useApplicationServicesState()`, the one hook boundary delivery may read.                           |
| `apps/wbs/fe-01/src/runtime/application-runtime.ts`                    | `installApplicationRuntime`, and how `acquireApplicationRuntime` wires the real `isLive`.           |
| `apps/wbs/fe-01/src/runtime/lifetime-slot.ts`                          | That withdrawal is synchronous and notification is not; the disposal budget.                        |
| `apps/wbs/fe-01/src/runtime/lifetime-slot.model.test.ts`               | The precedent for a generated property over a real slot: reference model, scheduler, pinned seed.   |
| `apps/wbs/fe-01/src/runtime/application-bootstrap.model.test.tsx`      | The precedent for the same shape over a React tree, and for its coverage assertions.                |
| `apps/wbs/fe-01/project.json`                                          | The exact Nx target names this packet runs.                                                         |

## 3. Design: the state machine this hook is

This section is the record lesson 16 asked for. After slice 2 it also lives as JSDoc on `useTheme`
(`theme.ts`), which is where a reader of the code will look; this section is where a reviewer of
the packet looks. `theme.model.test.tsx` is this record executed.

### 3.1 What the machine is over

`useTheme` owns no lock, no queue and no disposer. It is a **reader** of one value published by a
lifetime slot it does not own: `useApplicationServicesState()` returns
`{ status: 'live', remembered }` or `{ status: 'withdrawn' }`, and the hook turns the live case
into one `Remembered<ThemeChoice>` — its `themeStore`. Everything below is stated over that store.

### 3.2 States

| State         | `themeStore`                                  | What the hook shows                                                                     |
| ------------- | --------------------------------------------- | --------------------------------------------------------------------------------------- |
| **no store**  | `null`, and never anything else yet           | enters at `choice` = `'system'`, `persists` = `false`; a local choice may move `choice` |
| **live**      | a store built from the published `remembered` | `choice` = that store's own saved answer, then whatever was chosen; `persists` = `true` |
| **withdrawn** | `null`, after having been a store             | resets to `'system'`, `persists` = `false`; a local choice may move `choice` again      |
| **replaced**  | a _different_ store from the previous one     | `choice` = the new store's own saved answer, `persists` = `true`                        |

`'system'` is the **entry and reset value**, not a fixed one: while no store is published a reader
can still operate the control, and `chooseTheme` moves `choice` and leaves `persists` `false`. What
is fixed is the reset — every arrival in `no store` or `withdrawn` sets `'system'`/`false`.

**When the rendered values converge.** `choice` and `persists` are React state. A chooser call sets
them synchronously within its own `act`, so they are correct on the next render. A withdrawal sets
them from the resync effect, which runs after the commit that the slot's own deferred notification
caused: between the slot's synchronous withdrawal and that commit the hook still renders the last
live values, and `persists` is only accurate again once that commit's passive effect has run. That
window is exactly why the chooser catches the lifecycle refusal instead of trusting `persists`, and
it is the window the `retireHoldingDisposal` command reads.

### 3.3 Events

| Event                 | Raised by                                                                   |
| --------------------- | --------------------------------------------------------------------------- |
| **render**            | React, for any reason; rebuilds `themeStore` only when `remembered` changed |
| **chooser call**      | a reader operating the control, or any caller holding a `chooseTheme`       |
| **slot notification** | the slot, from a microtask after it has already changed state synchronously |
| **passive effect**    | React, after every layout effect of the same commit has committed           |
| **disposal**          | the retired runtime's own bounded close, at whatever later instant it ends  |

The notification is deferred and the state change is not: `lifetime-slot.ts`'s `accept()` withdraws
publication **before** `retire()`/`replace()` returns, and notifies from a microtask. Every hazard
in this machine lives in that gap.

### 3.4 Invariants

1. **The displayed `choice` and `persists` are functions of the model alone** — of which store is
   published, what that store holds, and what was chosen since, never of what was painted last.
2. **A superseded chooser never changes the current runtime's state.** A `chooseTheme` whose own
   closured store is not the one the most recent render built reads nothing, writes nothing and sets
   no state.
3. **An unexpected storage failure propagates unchanged**, by identity, with the displayed state and
   the stored bytes unchanged. Only a `PreferenceStoreLifecycleError` is recovered from.
4. **Withdrawal is handled at the access boundary that observes it.** The chooser's own write and
   the resync effect's own read each catch the lifecycle refusal where it is raised, and neither
   catches anything else.

### 3.5 The interleavings that must be covered

Named here because each one is a generated command in `theme.model.test.tsx`, not a hope:

- a chooser call issued **from inside a slot notification** (re-entrant: the slot has already
  withdrawn, React has not yet re-rendered);
- a chooser call while a transition has **only partially acquired** its graph (the factory has built
  the replacement and not yet returned it);
- a **disposal held open** while the withdrawn state is read, so notification and disposal are told
  apart;
- a **disposal that outruns its budget**, which makes the slot fatal and terminal — a controlled
  timeout out of DI Bag's own bounded close, not a promise the test races itself;
- **notification delivery ordered by the scheduler** against every other scheduled task, so a run
  can re-render before the old runtime has finished letting go, or after it;
- a chooser **retained from a superseded runtime**, called after a replacement;
- a live store whose **write raises an ordinary storage failure**, which is not a lifecycle refusal;
- the slot **withdrawn from a layout effect** of the very commit that published it, so the passive
  resync effect reaches its own access boundary.

### 3.6 What this packet does not claim

- The model does not simulate the slot's schedule. Which of two overtaking transitions publishes is
  `lifetime-slot.ts`'s own claim and `lifetime-slot.model.test.ts` already proves it; this property
  holds at most one transition in flight and asserts what `useTheme` does with its outcome.
- **The resync effect's own rethrow is proved by a named example, not by the property.** A failure
  raised there escapes the effect and React tears the tree down, which ends a generated run rather
  than continuing it. Section 8.3 row 9 is that proof: a store that answers the render's read and
  refuses the effect's, asserted by exception **identity**, with only that rethrow removed. The
  property proves the chooser's rethrow (section 8.2 row c), also by identity.
- The coverage assertions prove the pinned run reached each interleaving. They do not prove the
  space is exhausted.

## 4. Verified facts

Every number below is a **fresh observation from this packet's own rehearsal**, on `8cc0f913` plus
this packet's first revision (`bc9a9d86`), on 2026-09-23. None is carried forward. None is a stop
condition: each slice records its own baseline in its own step 0 and compares relatively.

| Fact                                                                                                                                                                                 | How it was observed                                                          |
| ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ---------------------------------------------------------------------------- |
| `theme.ts` builds its store at module load: `const storedChoice = rememberedPreferences.themeChoice(isThemeChoice);`                                                                 | read in the unchanged `apps/wbs/fe-01/src/lib/theme.ts`                      |
| `rememberedTheme`, `readTheme` and `rememberTheme` all close over that one binding, and `isThemeChoice` is module-private                                                            | same file                                                                    |
| `useApplicationServicesState()` returns `{ status: 'live', remembered } \| { status: 'withdrawn' }` and throws only below no provider                                                | `src/runtime/application-services-context.tsx`                               |
| `createPreferences`'s `ensureLive` throws `'the page withdrew this preference store before the access completed'`, and every claim thunk rechecks liveness                           | `src/modules/preferences/preferences.resource.ts`                            |
| `revocableStorage`'s guard throws `'the preferences store was revoked with its runtime'`                                                                                             | `src/modules/preferences/browser-storage.repository.ts`                      |
| both refusals were plain `Error`s before this packet, so a caller could only tell them apart by message text                                                                         | same two files                                                               |
| `createLifetimeSlot`'s `accept()` withdraws publication synchronously and notifies from a microtask; a disposal is awaited with `close({ timeoutMs })`                               | `src/runtime/lifetime-slot.ts`, `publish` and `disposeWithdrawn`             |
| the installed `fast-check` is **4.9.0**: `bun.lock` line 1531 locks `fast-check@4.9.0`, `package.json` declares `^4.9.0`, and `node_modules/fast-check/package.json` reports `4.9.0` | all three read directly; `fc.__version` is asserted by the model test itself |
| `fc.asyncModelRun`, `fc.commands` and `fc.scheduler` (with its `act` constraint) all exist in that version                                                                           | `node_modules/fast-check/lib/fast-check.d.ts`                                |
| `fakeBrowserStorage` already exposes `held()`, the bytes a store holds                                                                                                               | `src/modules/preferences/fake-browser-storage.ts`                            |
| the frontend targets are `test`, `test:unit`, `lint`, `typecheck`, `build`, `e2e`                                                                                                    | `apps/wbs/fe-01/project.json`                                                |
| `vitest.node-suites.ts` lists `src/modules/preferences/preferences.resource.test.ts` and **not** `browser-storage.repository.test.ts` (which uses `localStorage`)                    | `apps/wbs/fe-01/vitest.node-suites.ts`                                       |
| `src/test-tiers.test.ts` asserts tier membership as a partition, with no absolute file count                                                                                         | `apps/wbs/fe-01/src/test-tiers.test.ts`                                      |
| the preferences module's README **exists** and states it carries no `module-index` block yet                                                                                         | `src/modules/preferences/README.md`                                          |
| the project page is `src/components/wbs/project-page.tsx`; there is no `src/pages` directory                                                                                         | `ls` of both paths                                                           |

Planner observations on that base, **not stop conditions**:

- focused suite (`src/lib/theme.test.ts src/index-bootstrap.test.ts src/app.test.tsx
src/components/chrome/account-menu.test.tsx`): 4 files, 59 tests, exit 0.
- `src/lib/theme.test.ts` alone: 17 tests.
- preferences suite (`src/modules/preferences`, default jsdom config): 6 files, 39 tests, exit 0.
- sandbox node suite (the README's own command): 46 files, 674 tests, exit 0.
- strict OpenSpec validation: `{"items": 114, "passed": 114, "failed": 0}`.
- `wbs-fe-01:test:unit`: 48 files, 697 tests. `wbs-fe-01:test`: UTC 131 files / 2995 tests, Auckland
  zoned 2 files / 3 tests.

## 5. File plan

| File                                                                        | Slice | Create/modify | Responsibility                                                        |
| --------------------------------------------------------------------------- | ----- | ------------- | --------------------------------------------------------------------- |
| `apps/wbs/fe-01/src/modules/preferences/contract.ts`                        | 1     | modify        | `PreferenceStoreLifecycleError` and `isPreferenceStoreLifecycleError` |
| `apps/wbs/fe-01/src/modules/preferences/preferences.resource.test.ts`       | 1     | modify        | classification of the withdrawn refusal                               |
| `apps/wbs/fe-01/src/modules/preferences/browser-storage.repository.test.ts` | 1     | modify        | classification of the revoked refusal                                 |
| `apps/wbs/fe-01/src/modules/preferences/preferences.resource.ts`            | 1     | modify        | the withdrawn refusal becomes that class, same message                |
| `apps/wbs/fe-01/src/modules/preferences/browser-storage.repository.ts`      | 1     | modify        | the revoked refusal becomes that class, same message                  |
| `openspec/changes/adopt-frontend-lifetimes/specs/.../spec.md`               | 1     | modify        | the classification contract, **before** the implementation step       |
| `openspec/changes/adopt-frontend-lifetimes/verify.md`                       | 1,2,3 | modify        | one fresh entry per slice, appended, never overwritten                |
| `apps/wbs/fe-01/src/modules/preferences/fake-browser-storage.ts`            | 2     | modify        | the write-refusing and read-refusing stores                           |
| `openspec/changes/adopt-frontend-lifetimes/specs/.../spec.md`               | 2     | modify        | the delivery-degradation requirement, before the implementation step  |
| `apps/wbs/fe-01/src/lib/theme.model.test.tsx`                               | 2     | **create**    | the state machine, run against a reference model                      |
| `apps/wbs/fe-01/src/lib/theme.test.ts` → `theme.test.tsx`                   | 2     | **rename**    | every existing assertion, over the runtime's own store                |
| `apps/wbs/fe-01/src/index-bootstrap.test.ts`                                | 2     | modify        | parity check reads a runtime's store, retained and given back         |
| `apps/wbs/fe-01/src/app.test.tsx`                                           | 2     | modify        | `<App/>` rendered below a live slot                                   |
| `apps/wbs/fe-01/src/components/chrome/account-menu.test.tsx`                | 2     | modify        | `ThemeHarness` rendered below a live slot                             |
| `apps/wbs/fe-01/src/lib/theme.ts`                                           | 2, 3  | modify        | the hook and the design record; slice 3 adds its `Proof:` comments    |
| `apps/wbs/fe-01/src/lib/theme.test.tsx`                                     | 3     | modify        | the ten named transition examples                                     |
| `apps/wbs/fe-01/src/modules/preferences/composition.ts`                     | 3     | modify        | JSDoc: one of the five call sites has moved                           |
| `openspec/changes/adopt-frontend-lifetimes/tasks.md`                        | 3     | modify        | task 3's note; the box stays **unchecked**                            |

Nothing else. In particular: no `project.json`, no `vitest.node-suites.ts`, no `bun.lock`, no
`package.json`, no module README.

### Why the migration is in slice 2 and the example-level proofs in slice 3

A deliberate deviation from this packet's own commissioning brief, recorded rather than silent.
`theme.ts`'s three bare functions change signature, so the four test files that call them stop
**compiling** the moment `theme.ts` changes: the batch-3 brief's own rule is that "tests and the
implementation that makes them type-check land in the same slice", and the commit hook lints test
files under `strictTypeChecked` with no relaxation. Splitting them would produce a slice the planner
cannot commit. The ten named transition examples and their ten mutations therefore move the other
way, into slice 3 — the batch-3 brief's own "one dedicated negatives slice". Slice 2's own red is
real and test-first: the model test drives the behaviour.

## 6. Slices

Each slice is one executor attempt. Each ends at a checkpoint: the executor stops, reports, and the
planner reviews and commits before the next slice is dispatched.

### Step 0 — run this at the start of **every** slice, from the repository root

Set `$reviewed` to the commit from the slice note and `$plan_checks` to the absolute directory
containing the [checkout gate](../checks/reviewed-checkout.sh).

```sh
bash "$plan_checks/reviewed-checkout.sh" "$reviewed" 4.9.0
```

The theme-model counterexamples in section 8 use fast-check 4.9.0.

Then, before any edit, the four comparison runs. Each is wrapped so a failure is visible and its
status is durable. `<theme-suite>` is `src/lib/theme.test.ts` in slices 1 and 2 and
`src/lib/theme.test.tsx` in slice 3, because slice 2 renames it.

```sh
set -euo pipefail
cd apps/wbs/fe-01
theme=src/lib/theme.test.ts   # slice 3: src/lib/theme.test.tsx
if bunx vitest run "$theme" src/index-bootstrap.test.ts src/app.test.tsx \
  src/components/chrome/account-menu.test.tsx > "$TMPDIR/evidence/base-focused.log" 2>&1
then status=0; else status=$?; fi
echo "status=$status" >> "$TMPDIR/evidence/base-focused.log"
if bunx vitest run "$theme" > "$TMPDIR/evidence/base-theme.log" 2>&1
then status=0; else status=$?; fi
echo "status=$status" >> "$TMPDIR/evidence/base-theme.log"
if bunx vitest run src/modules/preferences > "$TMPDIR/evidence/base-preferences.log" 2>&1
then status=0; else status=$?; fi
echo "status=$status" >> "$TMPDIR/evidence/base-preferences.log"
if bunx vitest run --config vitest.node.config.ts --exclude playwright-config.test.ts \
  --exclude src/components/wbs/short-date.test.ts > "$TMPDIR/evidence/base-sandbox.log" 2>&1
then status=0; else status=$?; fi
echo "status=$status" >> "$TMPDIR/evidence/base-sandbox.log"
grep -E "Test Files|Tests |^status=" "$TMPDIR/evidence"/base-*.log
```

Expected: `status=0` in all four, and a `Test Files`/`Tests` line for each. **Record the four
numbers; every later count in this slice is stated as those numbers plus this slice's own
additions.** The individual theme-suite number is recorded separately because slice 3's expectation
is stated against it.

And the OpenSpec baseline, with the README's strict block (reproduced in section 9.2):

```sh
set -euo pipefail
report=$(mktemp "$TMPDIR/evidence/openspec-base.XXXXXX.json")
bash docs/superpowers/plans/checks/validate-openspec.sh "$report"
jq -c '.summary.totals' "$report"
```

Expected: the block exits 0 and prints one totals object. **Record `passed`.** Every later OpenSpec
expectation in this slice is stated against that number.

In the sandbox the executor never runs `wbs-fe-01:test`, `wbs-fe-01:test:unit` or `wbs-fe-01:e2e`
(three tests in two files spawn `bun` from Node and the sandbox refuses it; there is no browser).
Those, and `wbs-fe-01:build`, are **planner-only**, named in section 9.3 with the expected relative
delta.

### Slice 1 — one typed lifecycle refusal, at the two sites that already raise it

Owns: `contract.ts`, `preferences.resource.test.ts`, `browser-storage.repository.test.ts`,
`preferences.resource.ts`, `browser-storage.repository.ts`, the delta `spec.md`, `verify.md`.

- [ ] 1. Step 0 above.
- [ ] 2. **The contract first (R4).** Apply section 7.6, the classification requirement, and rerun
      the strict block. Expected: exits 0, `passed` equal to step 0's recorded number — the item
      count is per requirement-document, not per requirement.
- [ ] 3. Apply section 7.1 (`contract.ts`): `PreferenceStoreLifecycleError` with
      `kind: 'withdrawn' | 'revoked'`, and `isPreferenceStoreLifecycleError`.
- [ ] 4. Apply sections 7.2 and 7.3, the two classification tests. They assert the caught value's
      own type and `kind` and deliberately **not** its message: the message assertions already in
      these files, and in `module.test.ts`, would keep passing for a plain `Error`, which is exactly
      why they cannot establish the classification.
- [ ] 5. **Red checkpoint**, with both production throws still unchanged:

  ```sh
  set -euo pipefail
  cd apps/wbs/fe-01
  if bunx vitest run src/modules/preferences > "$TMPDIR/evidence/s1-red.log" 2>&1
  then status=0; else status=$?; fi
  echo "status=$status" >> "$TMPDIR/evidence/s1-red.log"
  grep -E "Test Files|Tests |^status=" "$TMPDIR/evidence/s1-red.log"
  ```

  Expected, and rehearsed exactly: `status=1`, `Test Files 2 failed | 4 passed (6)`, and step 0's
  test count **+ 2** of which exactly **2 failed** — `a withdrawn refusal is a lifecycle refusal of
kind withdrawn` and `a revoked store refuses with a lifecycle refusal of kind revoked`, both on
  `AssertionError: expected false to be true`. Rehearsed: `Tests 2 failed | 39 passed (41)`.
  `wbs-fe-01:typecheck` exits **0** on this same tree: the class exists, only the throws do not use
  it, so the red is a behavioural failure and not a compiler one. This red **is** the
  production-path negative for the new classification; section 8.1 re-observes it as an injected
  regression afterwards so the `Proof:` comments name a watched fault either way.

- [ ] 6. Apply sections 7.4 and 7.5: the two `throw new Error(...)` calls become
      `throw new PreferenceStoreLifecycleError(<same message constant>, '<kind>')`. Both message
      constants are untouched.
- [ ] 7. Green: rerun the preferences suite and the sandbox node suite with the same wrappers.
      Expected: `status=0`; the preferences suite at step 0's count **+ 2** (rehearsed 39 → 41) and
      the sandbox suite at step 0's count **+ 1** (rehearsed 674 → 675) — `preferences.resource.test.ts`
      is in the node tier and `browser-storage.repository.test.ts` is not.
- [ ] 8. Durable typecheck and lint:

  ```sh
  set -euo pipefail
  if NX_DAEMON=false bunx nx run wbs-fe-01:typecheck > "$TMPDIR/evidence/s1-typecheck.log" 2>&1
  then status=0; else status=$?; fi
  echo "status=$status" >> "$TMPDIR/evidence/s1-typecheck.log"
  if NX_DAEMON=false bunx nx run wbs-fe-01:lint > "$TMPDIR/evidence/s1-lint.log" 2>&1
  then status=0; else status=$?; fi
  echo "status=$status" >> "$TMPDIR/evidence/s1-lint.log"
  grep -E "^status=|error" "$TMPDIR/evidence"/s1-typecheck.log "$TMPDIR/evidence"/s1-lint.log
  ```

  Expected: `status=0` in both. An autofixable import-order or Prettier lint error is fixed with
  `bunx eslint --fix <file>`, not reported as a stop (preamble rule 17).

- [ ] 9. The two negative proofs of section 8.1, each with the README's restore-and-compare form.
      Add no `Proof:` comment before the failure has been observed; then add each one, dated with
      **the date the executor observed it**.
- [ ] 10. Append this slice's own entry to `openspec/changes/adopt-frontend-lifetimes/verify.md` —
      its own observations only, in the shape section 6's closing note gives — then run owned-file
      Prettier over all seven owned paths (`--write` then `--check`) and rerun the strict OpenSpec
      block, **after** the evidence edit, so the document it just changed is what was checked.
- [ ] 11. Hand over:

  ```sh
  set -euo pipefail
  git status --porcelain --untracked-files=all | tee "$TMPDIR/evidence/status-after.txt"
  ```

  Expected: exactly the seven owned paths, all as ` M`, and nothing else. Because step 0 required an
  empty status, every line here is a line this slice put there, so the comparison is exact rather
  than a difference against a permitted baseline.

Planner commit subject: `feat(preferences): type the store's lifecycle refusal`.

### Slice 2 — the model test, the hook, and the call sites that must compile with it

Owns: `fake-browser-storage.ts`, the delta `spec.md`, `theme.model.test.tsx` (new), `theme.test.ts`
→ `theme.test.tsx`, `index-bootstrap.test.ts`, `app.test.tsx`, `account-menu.test.tsx`, `theme.ts`,
`verify.md`.

- [ ] 1. Step 0 above, with `src/lib/theme.test.ts` still at its old name.
- [ ] 2. **OpenSpec first (R4).** Apply section 7.8, the delivery-degradation requirement, and rerun
      the strict block. Expected: exits 0, `passed` equal to step 0's recorded number.
- [ ] 3. Apply section 7.7 (`fake-browser-storage.ts`): `writeRefusingBrowserStorage` and
      `readRefusingBrowserStorage`.
- [ ] 4. Create `src/lib/theme.model.test.tsx` from section 7.9, whole.
- [ ] 5. Rename and migrate the four call-site test files, **before `theme.ts`**:

  ```sh
  set -euo pipefail
  mv apps/wbs/fe-01/src/lib/theme.test.ts apps/wbs/fe-01/src/lib/theme.test.tsx
  test -f apps/wbs/fe-01/src/lib/theme.test.tsx
  test ! -e apps/wbs/fe-01/src/lib/theme.test.ts
  ```

  A filesystem `mv`, never `git mv`: the executor's `.git` is read-only (preamble rule 1). The
  wrapper these tests add needs JSX, which a `.ts` file cannot parse. Deleting the old path is
  authorised, and it is the only deletion this packet authorises. Then apply sections 7.10, 7.11,
  7.12 and 7.13.

- [ ] 6. **Red checkpoint**, with `theme.ts` still unchanged:

  ```sh
  set -euo pipefail
  if NX_DAEMON=false bunx nx run wbs-fe-01:typecheck > "$TMPDIR/evidence/s2-red-typecheck.log" 2>&1
  then status=0; else status=$?; fi
  echo "status=$status" >> "$TMPDIR/evidence/s2-red-typecheck.log"
  grep -E "error TS|Found [0-9]+ error|^status=" "$TMPDIR/evidence/s2-red-typecheck.log"
  cd apps/wbs/fe-01
  if bunx vitest run src/lib/theme.test.tsx src/lib/theme.model.test.tsx src/index-bootstrap.test.ts \
    src/app.test.tsx src/components/chrome/account-menu.test.tsx \
    > "$TMPDIR/evidence/s2-red-vitest.log" 2>&1
  then status=0; else status=$?; fi
  echo "status=$status" >> "$TMPDIR/evidence/s2-red-vitest.log"
  grep -E "Test Files|Tests |^status=" "$TMPDIR/evidence/s2-red-vitest.log"
  ```

  Expected, and rehearsed exactly: typecheck `status=1`, `Found 12 errors in 3 files.` —

  | File                           | Diagnostics                                                                                                                                                   |
  | ------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------- |
  | `src/index-bootstrap.test.ts`  | `TS2724` `'"./lib/theme"' has no exported member named 'isThemeChoice'`; one `TS2554: Expected 0 arguments, but got 1.`                                       |
  | `src/lib/theme.model.test.tsx` | `TS2724` on `isThemeChoice`; `TS2339: Property 'persists' does not exist on type 'Theme'.`; `TS2322: Type 'unknown' is not assignable to type 'ThemeChoice'.` |
  | `src/lib/theme.test.tsx`       | `TS2724` on `isThemeChoice`; five `TS2554: Expected 0 arguments, but got 1.`; one `TS2339` on `persists`                                                      |

  `app.test.tsx` and `account-menu.test.tsx` produce **no** diagnostics: they never call the three
  bare functions. And Vitest `status=1`, `Test Files 2 failed | 3 passed (5)`,
  `Tests 4 failed | 56 passed (60)`, with these four failures and these reasons — esbuild strips
  types, so the extra argument to the still-zero-argument functions is simply ignored at runtime and
  the real failures are about **which store** the unchanged hook reads:

  | Failing test                                                               | Observed message                           | Why                                                                                       |
  | -------------------------------------------------------------------------- | ------------------------------------------ | ----------------------------------------------------------------------------------------- |
  | model test, `shows and persists exactly what the model says…`              | `persists: expected undefined to be false` | the unchanged `Theme` has no `persists`                                                   |
  | `opens on the answer this browser last gave, without a paint in between`   | `expected 'system' to be 'dark'`           | the old hook reads real `localStorage`, which `beforeEach` cleared, not the injected fake |
  | `drops an answer it cannot read, from an effect rather than from a render` | `expected '"midnight"' to be undefined`    | the drop went to real `localStorage`; the fake's corrupt key is still there               |
  | `writes the answer down as it is chosen, and paints it`                    | `expected undefined to be '"dark"'`        | the write went to real `localStorage`, not to the injected fake                           |

- [ ] 7. Apply section 7.14, `theme.ts`.
- [ ] 8. **Green checkpoint.** Rerun the two commands of step 6 into
      `s2-green-typecheck.log`/`s2-green-vitest.log`. Expected: `status=0` for both,
      `Test Files 5 passed (5)`, and step 0's focused test count **+ 1** (the model test itself).
      Rehearsed: 59 → 60.
- [ ] 9. Durable lint (slice 1's wrapper). Expected `status=0`. Five findings were rehearsed and are
      already fixed in sections 7.7 and 7.9's listings — named here so a reviewer knows they were
      met, not avoided: `no-useless-assignment` on a refusal holder assigned then immediately
      reassigned, `@typescript-eslint/no-unused-vars` on a caught refusal that is only counted,
      `@typescript-eslint/only-throw-error` on rethrowing an `unknown`,
      `@typescript-eslint/no-confusing-void-expression` twice on an arrow returning a void call, and
      `@typescript-eslint/no-unnecessary-condition` on reading a flag the type checker believes is
      still `true`.
- [ ] 10. Rerun the preferences suite and the sandbox node suite. Expected: both unchanged from
      slice 1's own green numbers, `status=0`.
- [ ] 11. The five sabotage proofs of section 8.2, each restored and `cmp`-verified before the next.
      Add the adjacent `Proof:` comments to `theme.ts` only after observing each failure, each dated
      with the executor's own observed date.
- [ ] 12. **The two proofs of section 8.4, which sabotage the model test itself.** Same patch form as
      section 8: save the passing bytes, inject, write the mutation patch and the failing output under
      `$TMPDIR/evidence`, restore, `cmp`, and rerun the model test green before the next one. Both
      faults are in `src/lib/theme.model.test.tsx`, so that file is the one copied aside and restored.
      Then add their two observed `Proof:` comments to **that** file, not to `theme.ts`:

  - fault **f** beside `isDisposalExpiry`'s own returned condition — the line beginning
    `refusal instanceof DiBagCloseCancelledError &&` — because that is the check it removes;
  - fault **g** beside `giveEverythingBack`'s `if (world.verifiedRefusals.has(refusal)) continue;` —
    the teardown rejection accounting it defeats.

  Each comment names the injected fault and the failure the executor observed, dated with the
  executor's own date. Rehearsed: `f` exits 1 and fails at run 9, `g` exits 1 and fails at run 1, and
  the model test returns to `Tests 1 passed (1)` after each restore.

- [ ] 13. Append this slice's own entry to `verify.md`, then owned-file Prettier over all nine owned
      paths (`--write` then `--check`), then rerun the strict OpenSpec block, **after** the evidence
      edit.
- [ ] 14. Hand over, with slice 1 step 11's command. Expected exactly, and nothing else: **seven
      modified** paths (`fake-browser-storage.ts`, `spec.md`, `index-bootstrap.test.ts`,
      `app.test.tsx`, `account-menu.test.tsx`, `theme.ts`, `verify.md`), **two new** paths
      (`src/lib/theme.model.test.tsx`, `src/lib/theme.test.tsx`) and **one deletion**
      (`src/lib/theme.test.ts`).

Planner commit subject: `feat(theme): read the palette off the page runtime's preferences`.

### Slice 3 — the named transition examples, their mutations, and the closing checks

Owns: `theme.test.tsx`, `theme.ts` (its `Proof:` comments only), `composition.ts`, `tasks.md`,
`verify.md`.

- [ ] 1. Step 0 above, with `src/lib/theme.test.tsx` as `$theme`.
- [ ] 2. Apply section 7.15: the ten named transition examples. These are not test-first — the
      behaviour landed in slice 2, driven by the model test — and that is exactly why every one of
      them gets its own independent mutation in step 4. Expected on
      `bunx vitest run src/lib/theme.test.tsx`: `status=0`, step 0's recorded theme-suite count
      **+ 10**. Rehearsed: 17 → 27.
- [ ] 3. Prove every proof filter selects exactly one test **before** injecting anything:

  ```sh
  set -euo pipefail
  cd apps/wbs/fe-01
  while IFS= read -r title; do
    out=$(bunx vitest run src/lib/theme.test.tsx -t "$title" --reporter=verbose 2>&1)
    n=$(printf '%s' "$out" | grep -cE "^ +✓ ")
    printf '%s matched | %s\n' "$n" "$title"
    test "$n" -eq 1
  done < "$TMPDIR/evidence/proof-titles.txt"
  ```

  with `proof-titles.txt` holding section 8.3's ten titles, one per line, **copied byte for byte
  including the typographic apostrophes**. Expected: ten lines each beginning `1 matched`. A `0` is
  a stop, not a licence to guess a different filter.

- [ ] 4. The ten example-level mutations of section 8.3, in order, each restored and `cmp`-verified
      before the next. `Proof:` comments are added to `theme.ts` only after each observation — which
      is why `theme.ts` is in this slice's ownership, formatting and hand-over lists.
- [ ] 5. Apply section 7.16 (`composition.ts`'s JSDoc) and 7.17 (`tasks.md`'s note; the box stays
      unchecked).
- [ ] 6. Durable typecheck and lint (slice 1's wrapper). Expected `status=0` for both.
- [ ] 7. Rerun the focused suite, the preferences suite and the sandbox node suite. Expected:
      focused = step 0's count + 10; the other two unchanged; `status=0` everywhere.
- [ ] 8. Append this slice's own fresh entry to `verify.md`, in the same shape as slice 2's, with its
      own observations and its own pending list. Do not read, quote or restate an earlier entry.
- [ ] 9. Owned-file Prettier and the repository-wide format check, **after** the evidence edit:

  ```sh
  set -euo pipefail
  GSETTINGS_BACKEND=memory bunx prettier --write apps/wbs/fe-01/src/lib/theme.test.tsx \
    apps/wbs/fe-01/src/lib/theme.ts apps/wbs/fe-01/src/modules/preferences/composition.ts \
    openspec/changes/adopt-frontend-lifetimes/tasks.md \
    openspec/changes/adopt-frontend-lifetimes/verify.md
  GSETTINGS_BACKEND=memory bunx prettier --check apps/wbs/fe-01/src/lib/theme.test.tsx \
    apps/wbs/fe-01/src/lib/theme.ts apps/wbs/fe-01/src/modules/preferences/composition.ts \
    openspec/changes/adopt-frontend-lifetimes/tasks.md \
    openspec/changes/adopt-frontend-lifetimes/verify.md
  if NX_DAEMON=false bunx nx format:check --all > "$TMPDIR/evidence/s3-format.log" 2>&1
  then status=0; else status=$?; fi
  echo "status=$status" >> "$TMPDIR/evidence/s3-format.log"
  cat "$TMPDIR/evidence/s3-format.log"
  ```

  Expected: `status=0` and no listed file. Never a repository-wide format **write**.

- [ ] 10. Rerun the strict OpenSpec block. Expected: exits 0, `passed` equal to step 0's number.
- [ ] 11. Hand over, with slice 1 step 11's command. Expected exactly **five** modified paths and
      nothing else — `src/lib/theme.test.tsx`, `src/lib/theme.ts`, `composition.ts`, `tasks.md`,
      `verify.md`.

Planner commit subject: `test(theme): name the hook's four lifecycle transitions`.

### Verification record entries

Each slice appends one entry to `openspec/changes/adopt-frontend-lifetimes/verify.md`, containing
only its own observations: the step-0 baselines as numbers; every command's status; the red
checkpoint's own output where the slice has one; the green counts; all nineteen proofs with their
observed messages (and, for the seven model-test faults, their seed, run number and shrunk
counterexample); and what stayed
**pending planner verification** — `wbs-fe-01:test`, `wbs-fe-01:test:unit`, `wbs-fe-01:build`,
`wbs-fe-01:e2e`, `tool-devsync:test` and the host gate. Evidence references are basenames relative
to that attempt's evidence directory, never absolute paths.

### Dispatch

One attempt per slice, from the reviewed packet, with no network. The launcher takes the packet
basename, a slice label and the base commit, then options; the batch directory is already the
default for `batch-6` and is passed anyway so the command is complete on its own. This block holds
the only absolute paths in this document.

```sh
# Slice 1, from the reviewed base. The slice note carries that same SHA, so the
# executor's step 0 can compare its own HEAD against a value from outside the clone.
/home/df/wd/puni/puni-plan/exec/run-executor.sh \
  050-7-f1-theme-hook-model 1 <reviewed-base-sha> \
  --batch batch-6 \
  --batch-dir docs/superpowers/plans/2026-09-21-batch-6 \
  --slice-note 'reviewed base <reviewed-base-sha>' \
  --preserve evidence

# Slice 2, into the same clone, once slice 1 is reviewed and committed.
/home/df/wd/puni/puni-plan/exec/run-executor.sh \
  050-7-f1-theme-hook-model 2 <slice-1 planner commit> \
  --batch batch-6 \
  --batch-dir docs/superpowers/plans/2026-09-21-batch-6 \
  --resume --require-ancestor <slice-1 planner commit> \
  --slice-note 'reviewed base <slice-1 planner commit>' \
  --preserve evidence

# Slice 3, likewise.
/home/df/wd/puni/puni-plan/exec/run-executor.sh \
  050-7-f1-theme-hook-model 3 <slice-2 planner commit> \
  --batch batch-6 \
  --batch-dir docs/superpowers/plans/2026-09-21-batch-6 \
  --resume --require-ancestor <slice-2 planner commit> \
  --slice-note 'reviewed base <slice-2 planner commit>' \
  --preserve evidence
```

No `--seed`: no slice here reads another attempt's evidence, and `--preserve evidence` is there so
the planner can copy each attempt's proofs out, not so a later slice can consume them. No
`--network`: nothing here reaches a host. `--slice-note` is load-bearing rather than decorative: it
is the only channel by which the reviewed SHA reaches the executor without passing through the clone,
and step 0's first check reads it. A slice dispatched without it cannot satisfy step 0 and must stop.

## 7. The code

[Packet fixtures](050-7-f1-theme-hook-model-patches.tar.gz) supply the numbered patch files.

Section 9.1 extracts all seventeen patches and checks them in slice order, with the `mv` between
patches 09 and 10.

### 7.1 `apps/wbs/fe-01/src/modules/preferences/contract.ts` — the typed refusal

`patches/01.diff`

### 7.2 `apps/wbs/fe-01/src/modules/preferences/preferences.resource.test.ts`

Applied **before** the production throw, so its failure is the red checkpoint of slice 1 step 5.

`patches/02.diff`

### 7.3 `apps/wbs/fe-01/src/modules/preferences/browser-storage.repository.test.ts`

`revocableStorage` had no test of its own in this file before — only `module.test.ts` reached it,
and only through its message. This adds the classification, and the imports it needs.

`patches/03.diff`

### 7.4 `apps/wbs/fe-01/src/modules/preferences/preferences.resource.ts`

The `WITHDRAWN` message constant is untouched, so every `toThrow('the page withdrew this
preference store…')` assertion in this file's own test keeps passing — `toThrow` matches on
`message`, not on constructor identity.

`patches/04.diff`

### 7.5 `apps/wbs/fe-01/src/modules/preferences/browser-storage.repository.ts`

The same treatment, over the same `REVOKED` message constant. `module.test.ts`'s three
message-based assertions on this refusal are unaffected and are not edited.

`patches/05.diff`

### 7.6 `openspec/changes/adopt-frontend-lifetimes/specs/adopt-frontend-lifetimes/spec.md` — slice 1's contract

Applied in **slice 1, step 2, before the implementation** (R4). One normative SHALL sentence directly
under the heading and two scenarios with real WHEN/THEN bullets.

`patches/06.diff`

### 7.7 `apps/wbs/fe-01/src/modules/preferences/fake-browser-storage.ts`

Two stores that raise one **retained** ordinary storage failure, so a caller can assert that the very
object the store raised is the one that reached it. `writeRefusingBrowserStorage` refuses writes;
`readRefusingBrowserStorage` answers `readsBeforeFailing` reads and then refuses, which is the only
way to reach a resynchronisation effect with a failure that is not a lifecycle refusal. They live here
rather than in either test file because both test files need them and R3 puts shared knowledge with
what it describes.

`patches/07.diff`

### 7.8 `openspec/changes/adopt-frontend-lifetimes/specs/adopt-frontend-lifetimes/spec.md` — slice 2's contract

Applies on top of 7.6, in **slice 2, step 2, before the implementation**.

`patches/08.diff`

### 7.9 `apps/wbs/fe-01/src/lib/theme.model.test.tsx` — **new file**

The state machine of section 3, executed. `fc.commands` generates the nine commands; `fc.scheduler`
receives React's `act` as its own act wrapper and orders **both** a disposal's completion and each
notification's delivery; the reference model keeps its **own** expected bytes per store and never
reads a production store for its oracle. `Replace` chooses whether the runtime it publishes will
dispose or hang, so a generated run reaches a real DI Bag budget expiry and the fatal, terminal slot
behind it. Teardown reports its own refusals rather than discarding them, and aggregates them with an
assertion failure so neither hides the other. The seed and run count are pinned
(`seed: 20260925, numRuns: 300`, `maxCommands: 12`), `fc.__version` is asserted to be `4.9.0` before
the replay, and the coverage assertions after `fc.assert` refuse a run in which any command kind, the
superseded chooser, the refusing write, the layout-effect withdrawal or the expired disposal never
actually happened.

`patches/09.diff`

### 7.10 `apps/wbs/fe-01/src/lib/theme.test.ts` → `theme.test.tsx`, as a diff after the `mv`

Apply this **after** the `mv` of slice 2 step 5. Both sides of the header name the new path, so
`git apply` checks it against the moved file; applying it before the `mv` fails with
`error: apps/wbs/fe-01/src/lib/theme.test.tsx: No such file or directory`.

Every existing assertion survives. Three move from real `localStorage` to the injected fake's own
`held()`, because that is the store the hook now reads and writes: the corrupt-key removal, the
chosen-answer write, and the stored-answer open. The bare-function cases go through a real
`installApplicationRuntime`, retained and given back.

`patches/10.diff`

### 7.11 `apps/wbs/fe-01/src/index-bootstrap.test.ts`

`patches/11.diff`

### 7.12 `apps/wbs/fe-01/src/app.test.tsx`

`afterEach` does React `cleanup()` **first** and then awaits the slot's retirement, so nothing renders
against a slot that is already letting go.

`patches/12.diff`

### 7.13 `apps/wbs/fe-01/src/components/chrome/account-menu.test.tsx`

This file had no `afterEach` at all and relied on the global auto-cleanup. It now calls `cleanup()`
explicitly before awaiting retirement, for the same ordering reason as 7.12.

`patches/13.diff`

### 7.14 `apps/wbs/fe-01/src/lib/theme.ts`

No `Proof:` comment appears in this listing. Slice 3 step 4 adds them, one per observed mutation, at
the lines section 8.3 names, each dated with the executor's own observation date — which is why
`theme.ts` is in slice 3's ownership list as well as slice 2's.

`patches/14.diff`

### 7.15 `apps/wbs/fe-01/src/lib/theme.test.tsx` — slice 3's ten named examples

Applies on top of 7.10. The withdrawal example holds its runtime's disposal open behind a controlled
promise and asserts the reset **while that disposal is still pending**, then releases it in a
`finally`. The two propagation examples assert exception **identity**, not message text, one for the
chooser's own write and one for the resync effect's own read.

`patches/15.diff`

### 7.16 `apps/wbs/fe-01/src/modules/preferences/composition.ts`

`patches/16.diff`

### 7.17 `openspec/changes/adopt-frontend-lifetimes/tasks.md`

The box stays `[ ]`. Four call sites and the module's `module-index` registration are still
outstanding.

`patches/17.diff`

## 8. Proofs

Every fault below was injected for real in the planner's private worktree on 2026-09-23, under the
frozen lockfile's **fast-check 4.9.0**, its named check watched failing, the file restored from a
`cp`-taken pre-mutation copy and `cmp`-verified byte-identical, and the owning suite rerun green
before the next fault. The executor repeats each one and writes the adjacent `Proof:` comment **only
after observing its own failure**, dated with its own observed date — never with 2026-09-23, and
never before the observation.

Use the README's exact patch form for every injection:

```sh
set -euo pipefail
mkdir -p "$TMPDIR/evidence"
cp <file> "$TMPDIR/<basename>.passing"
# …edit <file>…
if diff -u "$TMPDIR/<basename>.passing" <file> > "$TMPDIR/evidence/<name>.patch"
then echo "nothing was injected" >&2; exit 1; else test $? -eq 1; fi
if <the named check> > "$TMPDIR/evidence/<name>.log" 2>&1; then status=0; else status=$?; fi
echo "status=$status" >> "$TMPDIR/evidence/<name>.log"
cp "$TMPDIR/<basename>.passing" <file>
cmp <file> "$TMPDIR/<basename>.passing"
```

Restore **before** asserting on the captured status. `status=0` on a negative voids the proof: a
mutation that leaves the named check passing is first a location mistake — restore, re-read the
location, redo once (preamble rule 20).

### 8.1 Slice 1 — the typed refusal

Slice 1's red checkpoint (step 5) is this classification's production-path negative: both named tests
fail while the throws are still plain `Error`s. The two rows below re-observe the same fault as an
injected regression after the change, so each `Proof:` comment names a watched failure either way.

| #   | Fault injected                                                                                                                            | Named failing test                                                                                        | Observed (2026-09-23)                                                            |
| --- | ----------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------- |
| 1   | `preferences.resource.ts`, `ensureLive`: `throw new PreferenceStoreLifecycleError(WITHDRAWN, 'withdrawn')` → `throw new Error(WITHDRAWN)` | `preferences.resource.test.ts` › `a withdrawn refusal is a lifecycle refusal of kind withdrawn`           | `AssertionError: expected false to be true`, `Tests 1 failed \| 22 skipped (23)` |
| 2   | `browser-storage.repository.ts`, `held`: `throw new PreferenceStoreLifecycleError(REVOKED, 'revoked')` → `throw new Error(REVOKED)`       | `browser-storage.repository.test.ts` › `a revoked store refuses with a lifecycle refusal of kind revoked` | `AssertionError: expected false to be true`, `Tests 1 failed \| 3 skipped (4)`   |

Commands, exactly:

```sh
cd apps/wbs/fe-01 && bunx vitest run src/modules/preferences/preferences.resource.test.ts \
  -t 'a withdrawn refusal is a lifecycle refusal of kind withdrawn'
cd apps/wbs/fe-01 && bunx vitest run src/modules/preferences/browser-storage.repository.test.ts \
  -t 'a revoked store refuses with a lifecycle refusal of kind revoked'
```

Each must report `1 failed`. Neither mutation touches the other's message, so neither hides the
other's check. Removing the unused import along with the throw keeps the tree type-checking, so both
are behavioural failures and not compiler ones — the red checkpoint's `wbs-fe-01:typecheck` exits 0.

### 8.2 Slice 2 — five sabotages of the implementation, against the model test

The one command for all five:

```sh
cd apps/wbs/fe-01 && bunx vitest run src/lib/theme.model.test.tsx
```

Rehearsed on 2026-09-23 under fast-check 4.9.0. Seed `20260925`, `numRuns: 300`, `maxCommands: 12`;
"run" is fast-check's own `Property failed after N tests`. The shrunk counterexamples are pasted
verbatim, scheduler report included.

Rows a–e sabotage the **implementation**. Section 8.4 sabotages the **model test's own accounting**,
because a property that quietly forgives a cleanup failure is green for the wrong reason — which is
exactly what an earlier revision of this file did.

| #   | Fault injected in `theme.ts`                                                                                                                                            | Run | Shrunk counterexample                                                                                                                                                                                                                                                                                                             | Assertion message                                                                                                                    |
| --- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------ |
| a   | **persistence removed**: `rememberTheme`'s `themeStore.write(choice)` → `themeStore.read()`                                                                             | 14  | ``[schedulerFor()`⏎-> [task${1}] promise::deliver the slot notification resolved⏎-> [task${2}] promise::dispose A resolved`,chooseWhileAcquiring(A, system),choose(system) /*replayPath="AFAAAK:q"*/]``, shrunk 5 time(s)                                                                                                         | `stored bytes in A: expected undefined to be '"system"'`                                                                             |
| b   | **superseded-chooser guard removed**: `if (themeStore !== themeStoreRef.current) return;` → `if (false) return;`                                                        | 14  | ``[schedulerFor()`⏎-> [task${1}] promise::deliver the slot notification resolved⏎-> [task${2}] promise::dispose A resolved`,retainChooser,chooseWhileAcquiring(A, system),useRetainedChooser(system) /*replayPath="ACDI:K"*/]``, shrunk 3 time(s)                                                                                 | `persists: expected false to be true`                                                                                                |
| c   | **the chooser's non-lifecycle rethrow removed**: its `catch (refusal) { if (!isPreferenceStoreLifecycleError(refusal)) throw refusal; …}` becomes a bare `catch {}` arm | 42  | ``[schedulerFor()`⏎-> [task${1}] promise::deliver the slot notification resolved⏎-> [task${2}] promise::dispose denied resolved`,replace(denied, settles),choose(system) /*replayPath="AAACB:V"*/]``, shrunk 1 time(s)                                                                                                            | `an ordinary storage failure did not propagate out of the chooser: expected null to be Error: write denied`                          |
| d   | **the resync effect's withdrawal catch removed**: its `try`/`catch` replaced by the two bare state calls                                                                | 1   | ``[schedulerFor()`⏎-> [task${1}] promise::deliver the slot notification resolved⏎-> [task${2}] promise::dispose A resolved`,replaceThenRetireFromLayoutEffect(A) /*replayPath="BAABDB:q"*/]``, shrunk 2 time(s)                                                                                                                   | `PreferenceStoreLifecycleError: the page withdrew this preference store before the access completed` — it escaped the passive effect |
| e   | **the resync effect's withdrawn branch emptied**: its `setChoice('system'); setPersists(false);` deleted, `return;` left                                                | 1   | ``[schedulerFor()`⏎-> [task${1}] promise::deliver the slot notification resolved⏎-> [task${2}] promise::deliver the slot notification resolved⏎-> [task${3}] promise::dispose A resolved⏎-> [task${4}] promise::deliver the slot notification resolved`,replace(A, settles),retire /*replayPath="BAAEAK:q"*/]``, shrunk 4 time(s) | `persists: expected true to be false`                                                                                                |

(`⏎` marks the newline fast-check prints inside its scheduler template literal.)

Rows d and e are the two halves of "the effect's withdrawal handling", proved independently because
one mutation must not hide a second check: d removes the recovery from a refusal raised _during_ the
effect, e removes the reset for a store that was already gone _before_ it. Row e's form — the guard's
condition kept, only the state calls deleted — is the type-correct alternative: replacing the
condition with a literal removes the narrowing the rest of the effect relies on and fails
`wbs-fe-01:typecheck` with `TS2345` instead of failing a test.

Row c proves **only** the chooser's rethrow, and the table says so. The resync effect's own rethrow
is proved by section 8.3 row 9 instead, for the reason section 3.6 gives: a failure raised there
escapes the effect and React tears the tree down, which ends a generated run rather than continuing
it. `writeRefusingBrowserStorage` cannot reach that read at all, which is why
`readRefusingBrowserStorage` exists.

The model test's own coverage assertions are the second half of this proof. With the property green
they establish that the pinned run really did execute all nine command kinds, really did call a
superseded chooser, really did write into a store that refuses writes, really did withdraw the slot
from a layout effect before the hook's own resync effect ran, and really did let a disposal outrun
its budget. A property that generated none of those would be green for the wrong reason.

### 8.3 Slice 3 — ten example-level mutations, one per named example

Command form, for every row (`cd` included, and the titles carry **typographic** apostrophes exactly
as the test file writes them):

```sh
cd apps/wbs/fe-01 && bunx vitest run src/lib/theme.test.tsx -t '<title from the table>'
```

Slice 3 step 3 proves each filter selects exactly one test before any injection. Rehearsed on
2026-09-23: all ten reported `1 matched`, and every mutation below reported
`Tests 1 failed | 26 skipped (27)`.

| #   | Fault injected in `theme.ts`                                                                                                                           | `-t` title                                                                                                  | Observed message                                                                                                    |
| --- | ------------------------------------------------------------------------------------------------------------------------------------------------------ | ----------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------- |
| 1   | the lazy initialiser's ternary → `readTheme(themeStore as Remembered<ThemeChoice>)`                                                                    | `degrades to system and never throws when never live`                                                       | `TypeError: Cannot read properties of null (reading 'read')`                                                        |
| 2   | resync effect's withdrawn branch: its two state calls deleted, `return;` left                                                                          | `resets to system and stops persisting once the runtime is withdrawn, without waiting for disposal`         | `AssertionError: expected 'dark' to be 'system'`                                                                    |
| 3   | resync effect's live branch: `setChoice(rememberedTheme(themeStore)); setPersists(true);` → `rememberedTheme(themeStore);`                             | `adopts a later live store’s own saved choice once one is published`                                        | `AssertionError: expected 'system' to be 'dark'`                                                                    |
| 4   | `chooseTheme`'s whole `try`/`catch` around `rememberTheme` removed                                                                                     | `does not throw when the closured store goes withdrawn between renders, and settles on the withdrawn state` | `AssertionError: expected [Function] to not throw an error but 'PreferenceStoreLifecycleError: the pa…' was thrown` |
| 5   | `chooseTheme`'s null guard: `setChoice(next)` deleted, `setPersists(false); return;` left                                                              | `lets a reader still operate the control while never live, through the same null guard`                     | `AssertionError: expected 'system' to be 'light'`                                                                   |
| 6   | the superseded-chooser guard → `if (false) return;`                                                                                                    | `does not let a superseded chooser change a replacement runtime’s own state`                                | `AssertionError: expected 'dark' to be 'light'`                                                                     |
| 7   | the resync effect's whole `try`/`catch` removed (bare state calls)                                                                                     | `recovers, instead of throwing, when the store is retired between this hook’s render and its resync effect` | `AssertionError: expected PreferenceStoreLifecycleError: the page w… { kind: '…' } to be null`                      |
| 8   | **only** the chooser's rethrow: its `catch (refusal) { if (!isPreferenceStoreLifecycleError(refusal)) throw refusal; …}` → a bare `catch {}` arm       | `propagates the chooser’s own ordinary storage failure by identity, showing no choice it could not keep`    | `AssertionError: expected null to be Error: write denied`                                                           |
| 9   | **only** the resync effect's rethrow: its `catch (refusal) { if (!isPreferenceStoreLifecycleError(refusal)) throw refusal; …}` → a bare `catch {}` arm | `propagates the resync effect’s own ordinary storage failure by identity, rather than recovering from it`   | `AssertionError: expected null to be Error: read denied`                                                            |
| 10  | resync effect's live branch: `rememberedTheme(themeStore)` → `readTheme(themeStore)` — the drop stops happening                                        | `drops an answer it cannot read, from an effect rather than from a render`                                  | `AssertionError: expected '"midnight"' to be undefined`                                                             |

Ten faults, ten named tests, ten distinct checks: the lazy initialiser's guard, the resync effect's
two branches, its catch and its rethrow, the chooser's null guard, its catch and its rethrow, its
superseded guard, and the read-and-drop the effect performs. Rows 4 and 8 mutate the chooser's whole
recovery and only its rethrow, so neither hides the other; rows 7 and 9 do the same for the effect;
rows 2 and 3 cover the effect's two branches independently. Row 10 is the independent mutation the
restored hook-level corrupt-key removal needed. Rows 8 and 9 assert exception **identity**, so a
mutation that rewrapped the failure instead of swallowing it would also fail them.

### 8.4 Slice 2 — two sabotages of the model test's own cleanup accounting

An assertion that accepts any rejection proves nothing about the one it names. These two faults are
injected into `theme.model.test.tsx` itself, not into `theme.ts`, and each must fail the property.
They are the watched negatives for the two ways an earlier revision of this file manufactured a green
run, both of which a reviewer reproduced before they were fixed.

**Slice 2 step 12 runs them**, with section 8's patch form over `src/lib/theme.model.test.tsx` as the
file copied aside and restored, and places their observed `Proof:` comments in that same file: fault
f's beside `isDisposalExpiry`'s returned condition, fault g's beside `giveEverythingBack`'s
`if (world.verifiedRefusals.has(refusal)) continue;`. Same command as section 8.2. Rehearsed on
2026-09-23, each with its mutation patch and failing output written under `$TMPDIR/evidence`, restored,
`cmp`-verified, and the model test rerun to `Tests 1 passed (1)` before the next.

| #   | Fault injected in `theme.model.test.tsx`                                                                                                                                                                 | Run | Shrunk counterexample                                                                                                                                                                                                                                                                                                         | Observed failure                                                                                                                                                                                                                                                                                           |
| --- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| f   | **an ordinary error where the budget expiry belongs**: `acquireOver`'s `if (hanging !== null) await hanging.close(options);` → `if (hanging !== null) throw new Error('unexpected cleanup corruption');` | 9   | ``[schedulerFor()`⏎-> [task${1}] promise::deliver the slot notification resolved⏎-> [task${3}] promise::dispose A resolved⏎-> [task${2}] promise::deliver the slot notification resolved⏎-> [task${4}] promise::deliver the slot notification resolved`,replace(A, never),retire /*replayPath="BCAB:K"*/]``, shrunk 1 time(s) | `AssertionError: retire: the disposal did not expire the way the slot's budget expires; it failed some other way: Error: unexpected cleanup corruption`, carried inside `Error: the property failed and its teardown refused: … retire refused during teardown with: Error: unexpected cleanup corruption` |
| g   | **an unrelated teardown failure**: `giveEverythingBack`'s final `world.slot.retire()` wrapped in `.then(() => { throw new Error('unrelated teardown failure'); })`                                       | 1   | ``[schedulerFor()`⏎`, /*replayPath="BAAF:K"*/]`` — the empty command list, shrunk 1 time(s): teardown runs even when no command did                                                                                                                                                                                           | `Error: teardown refused: Error: teardown retire refused during teardown with: Error: unrelated teardown failure`                                                                                                                                                                                          |

Row f is the one that matters most, and it is why `isDisposalExpiry` checks the class, the
`reason: 'timeout'` and the retained `cleanupPromise` rather than "something rejected":
`lifetime-slot.ts`'s own `lateCleanupOf` reads exactly those, so they are the observable facts a
genuine budget expiry has and an ordinary failure does not. Row g is why teardown suppresses a
rejection only when it is an object some command already verified **by identity**, or a typed expiry
of a runtime the commands knowingly left hanging — never because a boolean said a refusal was
plausible somewhere in this run.

Row f's message also shows the aggregation working: the assertion travels as the thrown error's
`cause` while the cleanup refusals are named in its message, so neither hides the other.

## 9. Verification

### 9.1 Every fenced diff applies, extracted from this document

The original rehearsal extracted these seventeen patches from the formatted document. The script
below reads the same bytes from the packet fixtures and checks each patch against its preimage.

```sh
set -euo pipefail
packet=docs/superpowers/plans/2026-09-21-batch-6/050-7-f1-theme-hook-model.md
work=$(mktemp -d "${TMPDIR:?}/extract-XXXXXX")
mkdir -p "$work/patches" "$work/tree"
bash "$(dirname -- "$packet")/read-frontend-plan-patches.sh" "$packet" "$work" patches
count=$(ls "$work/patches" | wc -l)
echo "extracted=$count"
test "$count" -eq 17
# 2. A real git repository holding exactly the base tree, so --check has an index.
git archive HEAD | tar -x -C "$work/tree"
git -C "$work/tree" init -q
git -C "$work/tree" add -A
git -C "$work/tree" -c user.email=x@example.invalid -c user.name=x commit -qm base
# 3. Apply in slice order, with the rename in its place. `--check` and `apply` are
#    SEPARATE commands: joined with `&&` under `set -e`, a failed check does not stop
#    the shell and a later iteration can still reach the success line below.
for p in "$work"/patches/0[1-9].diff; do
  git -C "$work/tree" apply --check "$p"
  git -C "$work/tree" apply "$p"
done
mv "$work/tree/apps/wbs/fe-01/src/lib/theme.test.ts" \
   "$work/tree/apps/wbs/fe-01/src/lib/theme.test.tsx"
for p in "$work"/patches/1[0-7].diff; do
  git -C "$work/tree" apply --check "$p"
  git -C "$work/tree" apply "$p"
done
echo "all patches applied"
```

Observed on 2026-09-23, after the final Prettier `--check`:

```
extracted=17
all patches applied
```

`git apply --check` prints nothing on success, which is why the script's own `echo` is the evidence —
and why the count is asserted rather than printed: a run that extracted sixteen patches would
otherwise apply sixteen and still say "all patches applied".

**That success line has to be unreachable when a check fails, and this was rehearsed.** One patch's
context line was rewritten to text the file does not contain, and both loop forms were run against
the same tree:

| Loop form                                                        | Observed on 2026-09-23                                                                                  |
| ---------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------- |
| `git apply --check "$p" && git apply "$p"` (an earlier revision) | printed `error: … patch does not apply`, then `all patches applied`, and **exited 0** — a false success |
| `git apply --check "$p"` then `git apply "$p"` (above)           | printed the same `error:` lines, **no** success line, and **exited 1**                                  |

The `&&` form is not a style preference: under `set -e` a compound command's failure is the
compound's own value, so the loop simply continues.
The applied tree was then compared file by file against the planner's rehearsed working tree: all
**fifteen** paths byte-identical — seventeen patches over fifteen paths, because `theme.test.tsx` and
the delta `spec.md` each take one patch per slice — with `theme.model.test.tsx` included and the old
`theme.test.ts` path gone. Applying `10.diff` before the `mv` was tried once deliberately and fails
with `error: apps/wbs/fe-01/src/lib/theme.test.tsx: No such file or directory`, which is why the
ordering above is not cosmetic.

Intermediate trees typecheck: `wbs-fe-01:typecheck` exits 0 after slice 1's six diffs alone, and
again after slice 2's, and again after slice 3's. Exactly **one** tree does not: slice 2's red
checkpoint, where patches 01–13 are applied and 14 is not (`Found 12 errors in 3 files.`). Slice 1's
red checkpoint typechecks cleanly — its red is behavioural, two named tests failing on
`expected false to be true` while the class exists and only the throws do not use it.

### 9.2 The strict OpenSpec block, reproduced

This is the batch README's own contract, and the only form this packet accepts. A `failed` field that
is `false` rather than `0` must be rejected, which is exactly what `type == "number"` does.

```sh
set -euo pipefail
mkdir -p "$TMPDIR/evidence"
report=$(mktemp "$TMPDIR/evidence/openspec-validation.XXXXXX.json")
bash docs/superpowers/plans/checks/validate-openspec.sh "$report"
```

The rehearsal command guard refused `rm -f`.

### 9.3 Commands actually run, and what each reported

All on 2026-09-23, by this packet's author, in a private worktree, not inside an executor sandbox.
Statuses are the shell's, captured with the wrappers of section 6.

| Command                                                                                                                                                                         | Before this packet's edits                       | After                                                                                                          |
| ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------ | -------------------------------------------------------------------------------------------------------------- |
| focused suite (four, then five files)                                                                                                                                           | exit 0, `4 files`, `59 tests`                    | exit 0, `5 files`, `70 tests`                                                                                  |
| `bunx vitest run <theme suite>`                                                                                                                                                 | exit 0, `17 tests` (as `.ts`)                    | exit 0, `27 tests` (as `.tsx`)                                                                                 |
| `bunx vitest run src/lib/theme.model.test.tsx`                                                                                                                                  | —                                                | exit 0, `1 test`, 300 pinned runs                                                                              |
| `bunx vitest run src/modules/preferences`                                                                                                                                       | exit 0, `6 files`, `39 tests`                    | exit 0, `6 files`, `41 tests`                                                                                  |
| sandbox node suite (README's command)                                                                                                                                           | exit 0, `46 files`, `674 tests`                  | exit 0, `46 files`, `675 tests`                                                                                |
| `NX_DAEMON=false bunx nx run wbs-fe-01:typecheck`                                                                                                                               | exit 0                                           | exit 0                                                                                                         |
| `NX_DAEMON=false bunx nx run wbs-fe-01:lint`                                                                                                                                    | exit 0                                           | exit 0                                                                                                         |
| `NX_DAEMON=false bunx nx format:check --all`                                                                                                                                    | exit 0                                           | exit 0, nothing listed                                                                                         |
| the strict OpenSpec block of 9.2                                                                                                                                                | exits 0, `{"items":114,"passed":114,"failed":0}` | exits 0, same totals                                                                                           |
| slice-1 red (tests applied, throws unchanged)                                                                                                                                   | —                                                | exit 1, `Tests 2 failed \| 39 passed (41)`, typecheck exit 0                                                   |
| slice-2 red typecheck (test files applied, `theme.ts` not)                                                                                                                      | —                                                | exit 1, `Found 12 errors in 3 files.`                                                                          |
| slice-2 red Vitest (same tree)                                                                                                                                                  | —                                                | exit 1, `Tests 4 failed \| 56 passed (60)`                                                                     |
| slice-2 green (after `theme.ts`)                                                                                                                                                | —                                                | exit 0, `5 files`, `60 tests`                                                                                  |
| **all nineteen negatives**: 2 slice-1 classification (§8.1), 5 slice-2 implementation sabotages (§8.2), 2 slice-2 model-test faults (§8.4), 10 slice-3 example mutations (§8.3) | —                                                | every one observed failing its named check, restored, `cmp`-verified byte-identical, and its suite rerun green |

### 9.4 Planner-only, with the expected relative delta

The sandbox cannot run these: three tests in two files spawn `bun` from Node and the sandbox refuses
it, there is no browser, and a build writes outside the attempt's lane.

| Check                                                                                                                                                                                                                                   | Expectation                                                                                                                                                                                           | Planner's own rehearsal (2026-09-23)                                                                                          |
| --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------- |
| `NX_DAEMON=false env -u CLAUDECODE -u CLAUDE_CODE_ENTRYPOINT bunx nx run wbs-fe-01:test:unit`                                                                                                                                           | the node tier's baseline **+ 1** test (the withdrawn-classification case), 0 file change                                                                                                              | exit 0; before `48 files`, `697 tests`; after `48 files`, `698 tests`                                                         |
| `NX_DAEMON=false env -u CLAUDECODE -u CLAUDE_CODE_ENTRYPOINT bunx nx run wbs-fe-01:test`                                                                                                                                                | the jsdom tier's baseline **+ 13** tests (2 classification, 1 model, 10 named) in **+ 1** file                                                                                                        | exit 0; UTC before `131 files`, `2995 tests`, after `132 files`, `3008 tests`; Auckland zoned `2 files`, `3 tests` both times |
| `NX_DAEMON=false bunx nx run wbs-fe-01:build`                                                                                                                                                                                           | exit 0                                                                                                                                                                                                | exit 0, `✓ built in 1.02s`                                                                                                    |
| `CI=1 E2E_PORT_SHIFT=<multiple of 300 clear of every live run, checked with ss -ltn> NX_DAEMON=false env -u CLAUDECODE -u CLAUDE_CODE_ENTRYPOINT -u AGENT bunx nx run wbs-fe-01:e2e -- e2e/dark-mode.spec.ts`, per slice                | exit 0, unchanged — the focused check, run after each slice that touches the theme                                                                                                                    | **Pending planner verification.** Not run in this rehearsal. The executor never launches a browser.                           |
| `CI=1 E2E_PORT_SHIFT=<a second shift, also a multiple of 300 away from every live run> NX_DAEMON=false env -u CLAUDECODE -u CLAUDE_CODE_ENTRYPOINT -u AGENT bunx nx run wbs-fe-01:e2e`, **unfiltered**, on the final integration commit | exit 0, unchanged. The batch README's "Integration verification" requires the whole frontend browser suite once a frontend extraction has landed, and it overrides any packet wording that narrows it | **Pending planner verification.** Not run in this rehearsal, and not waived.                                                  |
| `NX_DAEMON=false bunx nx run tool-devsync:test --skip-nx-cache`, staged                                                                                                                                                                 | unchanged; this packet adds no module README and no project target                                                                                                                                    | run by the planner's own commit helper while committing this document                                                         |
| `bin/h2puni-gate.sh <sha>`                                                                                                                                                                                                              | exit 0 on the shared build host                                                                                                                                                                       | **not run**; reported as pending, never as passed                                                                             |

`env -u CLAUDECODE -u CLAUDE_CODE_ENTRYPOINT` is not decoration: `CLAUDECODE=1` changes Bun's test
output and fails 13 unrelated tests in this repository.

### 9.5 What none of this proves

- No browser ran. The Chromium check above is the planner's and is pending, not waived.
- The model does not re-explore `lifetime-slot.ts`'s fencing of two overtaking transitions
  (section 3.6).
- The resync effect's own rethrow is proved by a named example and not by the property
  (section 3.6, section 8.2's note on row c).
- The coverage assertions prove the pinned run reached each interleaving, not that the space is
  exhausted.

## 10. Stop conditions

Each is false on the real starting tree, checked on 2026-09-23.

1. Step 0's `git status --porcelain --untracked-files=all` is not empty. Stop: the clone this packet
   is dispatched into is a fresh checkout, or a resume whose earlier slice the planner has already
   committed, so a clean tree is the only correct starting state and anything else means the attempt
   is not starting where it was reviewed. No exception, and nothing to preserve — which is why this
   packet no longer tries to record and re-check foreign dirt.
2. `fast-check=` anything other than `4.9.0`, or step 0's `base` differs from the SHA the slice note
   names. Stop on either: the pinned counterexamples in sections 8.2 and 8.4 were recorded under
   4.9.0 and a different version reorders generation, and a clone at the wrong commit is not the tree
   this packet was reviewed against. The model test asserts the version itself as well.
3. A patch in section 7 fails `git apply --check` against the tree with this slice's earlier
   diffs applied. Stop and report the exact error; do not hand-edit the file into shape.
4. Any `-t` filter in section 8.3 matches zero tests, or more than one. Stop.
5. A negative proof leaves its named check passing. Restore, re-read the location, redo once; if it
   still passes, stop and report — the check may not be where this packet says it is.
6. The strict OpenSpec block exits non-zero, or `passed` falls below step 0's recorded number.
7. At hand-over, `git status --porcelain --untracked-files=all` shows any path outside this slice's
   own owned list. Stop. Because step 0 required an empty status, the comparison is exact: every path
   listed at hand-over is a path this slice created or changed, and the list must be exactly the
   slice's own.
8. Slice 1's or slice 2's red checkpoint produces **no** failures, or a different count than
   section 6 names. Either means the tests did not land as written.
9. Anything asks for a `git` state change in the clone, a network call, a browser, or `--no-verify`.
   Stop; the contract forbids all four.
10. `claims.db.test.ts` › `bounds terminal lock contention and retries until a held write commits`
    fails. That is a known racy test with its own recorded cause and is not this packet's. Record it
    and rerun **once**; do not touch it.

## 11. Out of lane

- `lifetime-slot.ts`, `application-runtime.ts`, `application-services-context.tsx`,
  `application-bootstrap.tsx`: read only.
- `components/wbs/gantt-detail.ts`, `components/wbs/project-page.tsx`,
  `components/wbs/project-settings-modal.tsx`, `lib/remembered.ts`: the next packet's.
- `components/wbs/remembered-layout.ts`: **not this packet's either**, and named separately because
  it is where the blocking binding actually lives (`storedMermaidSectionMode`, line 247). Nothing
  here edits it.
- `modules/preferences/module.ts`, `preferences.feature.ts`, `README.md`,
  `composition-agreement.test.ts`, `module.test.ts`: untouched. The README already exists and already
  states that it carries no `module-index` block; adopting one stays deferred, and this packet adds
  no file to that directory. `module.test.ts`'s three message-based assertions on the revoked refusal
  keep passing unchanged and are **not** edited to assert the new class; slice 1's own new test does
  that, beside the code it is about.
- `project.json`, `vitest.node-suites.ts`, `vitest.config.ts`, `bun.lock`, `package.json`: untouched.
  The new file is a `.tsx` under jsdom, so it needs no node-tier registration, and
  `src/test-tiers.test.ts` asserts the tiers as a partition with no absolute count.
- No dependency is added, removed or bumped. `fast-check` stays at the locked `4.9.0` and is already
  imported by four frontend test files: `runtime/application-bootstrap.model.test.tsx`,
  `runtime/lifetime-slot.model.test.ts`, `runtime/application-services-context.test.tsx` and
  `modules/preferences/preferences.resource.test.ts`.

## 12. Hand-over to the next packet

- Task 3 of `adopt-frontend-lifetimes` stays unchecked, with the reason written into it.
- Four call sites remain on `modules/preferences/composition.ts`. Before `lib/remembered.ts`'s own
  site can move, `components/wbs/remembered-layout.ts`'s module-scope `storedMermaidSectionMode`
  (line 247) must become lazy. That is the next packet's first decision, and it is a real one: a
  module-scope binding cannot read a React context.
- `ThemeContextValue.persists` is published and no consumer reads it yet. The account menu is the
  obvious first reader — "not being remembered" is a thing a reader should be able to see — but that
  is a design decision about the chrome, with its own copy and its own accessibility question, and
  this packet does not take it.
- `PreferenceStoreLifecycleError` is now the one typed refusal of the preferences module. The other
  three delivery sites should narrow on it rather than on message text when they move.
- `readRefusingBrowserStorage` is the fixture any future consumer needs to prove its own effect-side
  rethrow. It is in the module's own fake, not in a test file, for that reason.

## 13. Assumptions recorded rather than asked

1. **`persists` is the visible degradation R5 asks for**, and publishing it through the context
   without a reader yet is acceptable for one packet. The alternative — refusing to render while
   withdrawn — would trip `AppFaultBoundary` for an ordinary lifecycle tick, which that boundary's
   own JSDoc says it cannot heal.
2. **A chooser retained while nothing was live is the current chooser again whenever nothing is
   live.** That follows from comparing store references (`null === null`) and is the behaviour the
   model encodes. It is not a defect: there is no runtime to supersede.
3. **Seed `20260925` and 300 runs** are enough for this property under fast-check 4.9.0. Measured:
   the run takes under two seconds and the coverage assertions confirm every interleaving is reached.
   A future author who changes the commands, the seed or the version must re-rehearse and re-pin.
4. **The migration belongs to slice 2**, and the example-level proofs to slice 3 (section 5's own
   subsection). Recorded as a deviation from the commissioning brief, with the reason.
5. **The two refusing stores belong in `fake-browser-storage.ts`**, not duplicated in two test files.
6. **`e2e/dark-mode.spec.ts` is the right _focused_ Chromium spec** for a per-slice check: it is the
   only browser spec that exercises the theme control end to end, so it is named rather than guessed
   at dispatch time. It does **not** stand in for the batch README's integration requirement, which
   is the unfiltered `wbs-fe-01:e2e` on the final integration commit; section 9.4 requires both and
   both are pending, not waived.

## 14. Disposition of review round 3

`puni-plan/reviews-batch-6/050-7-f1-theme-hook-model.round3.md` — READY AFTER FIXES, no critical.
All five are applied. Sections 14b and 14c keep rounds 2 and 1.

### Important

| #   | Finding                                                                   | Disposition                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                      |
| --- | ------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 1   | Foreign-file preservation silently omitted some permitted starting states | **Applied.** The hash machinery is gone. Step 0 now requires an entirely clean clone — one `git status --porcelain --untracked-files=all`, written once and tested for emptiness — which the launcher's fresh-checkout and committed-resume workflow already guarantees. Hand-over prints the same command and expects exactly the slice's own owned paths, so the comparison is exact rather than a difference against a permitted baseline. The foreign-dirt exceptions are removed from step 0, from both hand-over blocks and from stop conditions 1 and 7, and §14b's own I2 disposition is corrected below.                                                                                                                |
| 2   | The new cleanup proofs were missing from the executable checklist         | **Applied.** Slice 2 has a new step 12 that runs both §8.4 faults with section 8's patch form over `src/lib/theme.model.test.tsx`, restores, `cmp`-verifies and reruns green, and places their observed `Proof:` comments in that file — f beside `isDisposalExpiry`'s returned condition, g beside `giveEverythingBack`'s `verifiedRefusals.has(refusal)` guard. The later steps renumber to 13 and 14. §8.4 names the step and the two comment sites; §9.3 now enumerates all **nineteen** negatives (2 + 5 + 2 + 10); and the verification-record note asks for all nineteen with the seven model-test faults' seeds and counterexamples. Both faults were re-rehearsed in the full patch-and-restore form for this revision. |
| 3   | §15 still overstated initial-state and proof-workflow compliance          | **Applied.** §15 is rebuilt from round 3's own table. Point 9 is the one entry the reviewer left Partial pending findings 1 and 2; both are fixed above, so it reads Met with the establishing sections named.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                   |

### Minor

| #   | Finding                                                   | Disposition                                                                                                                                                                                                                                                                                                                                                                                                                                                                                             |
| --- | --------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 1   | `storedMermaidSectionMode` was assigned to the wrong file | **Applied.** It is `apps/wbs/fe-01/src/components/wbs/remembered-layout.ts:247`, verified by reading the line. Corrected in §1, §12 and — because it is committed text — in the prescribed `composition.ts` JSDoc of §7.16, which now also spells the three component sites' full paths. §11 names `components/wbs/remembered-layout.ts` separately as out of lane, so the file the binding really lives in is explicitly not editable here.                                                            |
| 2   | §1's module-scope rationale was too broad                 | **Applied.** §1 now says what the five sites actually share — a dependency on the module-load preferences composition — and notes that individual handles may be built per call, quoting `project-settings-modal.tsx:76`'s `storedSection(projectId)` and naming `lib/remembered.ts`'s factories and `remembered-layout.ts`'s per-project factories. `theme.ts`'s own `storedChoice` is described separately as the single module-scope binding that makes this site movable through one hook boundary. |

## 14b. Disposition of review round 2

`puni-plan/reviews-batch-6/050-7-f1-theme-hook-model.review2.md`. Nothing here argues with a
finding; each was checked against the tree and each was right. Section 14b keeps round 1's
disposition, which round 2 confirmed as fixed apart from the five entries it re-opened.

### Critical

| #   | Finding                                                   | Disposition                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                        |
| --- | --------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| 1   | Unexpected cleanup failures still became passing evidence | **Resolved.** `assertRefusal` now takes the world and checks the refusal's own class before counting an expiry: `isDisposalExpiry` requires `DiBagCloseCancelledError` with `reason === 'timeout'` and a retained `cleanupPromise` — the two facts `lifetime-slot.ts`'s own `lateCleanupOf` reads. A verified refusal is recorded in `verifiedRefusals` **by identity**, and a terminal slot's later refusals must already be in that set (the slot rethrows the very object it recorded). `giveEverythingBack` suppresses a rejection only when it is one of those objects, or a typed expiry of a runtime the commands knowingly left hanging; everything else is reported. Both of the reviewer's probes are now watched negatives in section 8.4, rehearsed for real: the ordinary-error substitution fails at run 9, the unrelated teardown failure at run 1. |

### Important

| #   | Finding                                                   | Disposition                                                                                                                                                                                                                                                                                                                                                                                                                                                       |
| --- | --------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 1   | The patch-validation loop could print a false success     | **Resolved.** Section 9.1 puts `git apply --check` and `git apply` on separate commands in both loops and asserts `test "$count" -eq 17`. The false success was rehearsed side by side with the fix on a deliberately broken patch: the `&&` form printed `all patches applied` and exited **0**; the separate-command form printed no success line and exited **1**. Both rows are in section 9.1.                                                               |
| 2   | The baseline could not detect the dirty state it rejected | **Resolved, and superseded by round 3's finding 1.** The independent HEAD comparison stands: the reviewed SHA travels in `--slice-note`, which does not come from the clone. The owned-path and foreign-hash halves of that answer are gone; round 3 showed the hash pipeline mis-parsed Git paths, recorded nothing for a pre-existing deletion and had an order-dependent exit status. Step 0 now requires an entirely clean clone instead — see §14 finding 1. |
| 3   | The browser obligation was narrowed without authority     | **Resolved.** Section 9.4 keeps the focused `e2e/dark-mode.spec.ts` run per slice **and** adds the planner-owned unfiltered `wbs-fe-01:e2e` on the final integration commit, on its own isolated port shift, quoting the batch README's overriding "Integration verification". Assumption 6 no longer claims the focused run suffices. Both are pending, neither waived.                                                                                          |
| 4   | The compliance table still overstated several points      | **Resolved.** Section 15 now prints the reviewer's round-2 assessment verbatim beside this revision's, and a row only claims more once its fix has been rehearsed here.                                                                                                                                                                                                                                                                                           |

### Minor

| #   | Finding                                          | Disposition                                                                                                                                                                                                                                                                                                                                      |
| --- | ------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| 1   | `Theme.persists` kept the false timing guarantee | **Resolved.** Its JSDoc (section 7.14) now says it is React state as of the render that produced it, names the two instants that correct it, and states that a reader can still see `true` for a runtime that has already gone — which is why `chooseTheme` catches the refusal instead of consulting it. The pre-render accuracy claim is gone. |
| 2   | §1 described the starting implementation wrongly | **Resolved.** Section 1 now says all five sites read a module-scope store, quotes the line, and explains that what makes this one migratable is that a single hook boundary covers its only callers.                                                                                                                                             |
| 3   | The fast-check importer count was wrong          | **Resolved.** Section 11 names all four files.                                                                                                                                                                                                                                                                                                   |
| 4   | §9.1's typecheck summary contradicted itself     | **Resolved.** It now says exactly one tree fails typecheck — slice 2's red — and that slice 1's red is behavioural with typecheck exiting 0.                                                                                                                                                                                                     |

## 14c. Disposition of review round 1

`puni-plan/reviews-batch-6/050-7-f1-theme-hook-model.review1.md`, finding by finding. Every
"resolved" claim names the section of **this revision** that establishes it. Nothing here argues with
a finding; each was checked against the tree and each was right.

### Critical

| #   | Finding                                                   | Disposition                                                                                                                                                                                                                                                                                                                                                                                                                                                                                          |
| --- | --------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 1   | The dispatch command did not match the launcher           | **Resolved.** Section 6's Dispatch block now gives three complete commands in the launcher's own form — `<packet-basename> <slice-label> <base-commit>` then options — with `--batch batch-6`, `--batch-dir`, `--preserve evidence`, and `--resume --require-ancestor <previous slice's planner commit>` on slices 2 and 3. The launcher's own header was read to write them.                                                                                                                        |
| 2   | Mandatory edits contradicted the hand-over lists          | **Resolved.** Slice 2's hand-over now says seven modified, two new and one deleted, enumerated (section 6, slice 2 step 13). `theme.ts` is in slice 3's ownership, Prettier and commit lists and its hand-over expects five modified paths (slice 3 steps 4, 9, 11; sections 5 and 16). Every hand-over and stop condition 7 compares against the slice's own recorded `status-before.txt`.                                                                                                          |
| 3   | The effect's non-lifecycle rethrow had no effective proof | **Resolved.** `readRefusingBrowserStorage` (section 7.7) answers the render's read and refuses the effect's; a named example asserts exception **identity** through the production hook (section 7.15), and section 8.3 row 9 mutates **only** the effect's rethrow and observes `expected null to be Error: read denied`. Row 8 does the same for the chooser's rethrow alone, also by identity. Section 8.2 row c no longer claims to prove both, and section 3.6 states which proof covers which. |

### Important

| #   | Finding                                                    | Disposition                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                         |
| --- | ---------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 1   | The fast-check version claim was false (4.9.0, not 4.10.2) | **Resolved.** Section 4 records 4.9.0 from all three sources. The property and every sabotage were re-rehearsed under it and section 8.2's counterexamples are the fresh ones. Step 0 checks the installed version and stop condition 2 makes a mismatch a stop; the model test itself asserts `fc.__version === '4.9.0'` before the replay. No pin is touched.                                                                                                                                                                                                                                                     |
| 2   | Slice 1 had no red and no verification entry               | **Resolved.** Slice 1 now applies its contract to the delta spec first (step 2), then the class, then the two classification tests, then observes the red (step 5: `Tests 2 failed \| 39 passed (41)`, typecheck exit 0), then changes the throws. It owns the spec and `verify.md` (section 5) and appends its own entry (step 10).                                                                                                                                                                                                                                                                                |
| 3   | Required baselines were undefined                          | **Resolved.** Step 0 now captures the strict OpenSpec report **and** the individual theme-suite count as well as the three aggregate runs, names `src/lib/theme.test.ts` for slices 1–2 and `src/lib/theme.test.tsx` for slice 3, keeps the focused file list explicit at every comparison, and every slice runs its format and OpenSpec checks **after** its own evidence edit.                                                                                                                                                                                                                                    |
| 4   | The model teardown swallowed cleanup failures              | **Resolved.** `giveEverythingBack` (section 7.9) drains every issued transition and the final retirement, collects what refused, and returns it; the property throws the aggregate. A refusal is expected only while the slot is fatal or the live runtime's disposal is known to hang, which the model records for teardown. An assertion failure and a cleanup refusal travel together — the refusals in the message, the assertion as the `cause`.                                                                                                                                                               |
| 5   | The packet waived a required planner browser check         | **Resolved.** Section 9.4 restores it as a planner-owned Chromium run of `e2e/dark-mode.spec.ts` with an isolated `E2E_PORT_SHIFT`, reported **pending planner verification**. The executor still never launches a browser. Section 9.5 no longer claims it is unnecessary; assumption 6 records only which spec was chosen and why.                                                                                                                                                                                                                                                                                |
| 6   | The addendum assessment overstated compliance              | **Resolved.** Section 15 adopts the reviewer's assessment as its baseline and updates only the rows this revision actually changed, with the section that establishes each. The missing coverage is supplied rather than argued away: `Replace` now chooses whether its runtime's disposal hangs, so a generated run reaches DI Bag's own budget expiry and the fatal, terminal slot behind it; and notification delivery is routed through `scheduler.schedule`, so the scheduler orders the re-render against every disposal completion, with `fc.scheduler({ act })` keeping every release inside React's `act`. |

### Minor

| #   | Finding                                                   | Disposition                                                                                                                                                                                                                         |
| --- | --------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 1   | A protected path was wrong                                | **Resolved.** Both references now read `components/wbs/project-page.tsx` (sections 1 and 11), and section 4 records that there is no `src/pages` directory at all.                                                                  |
| 2   | README existence and indexing claims conflicted           | **Resolved.** Section 4 records that the README exists and says it carries no `module-index` block; sections 1, 11 and 15 say registration is absent and deferred, and no claim is made that any file in that directory is indexed. |
| 3   | Internal references and slice descriptions were wrong     | **Resolved.** The JSDoc in sections 7.9 and 7.14 points at **section 3**; slice 1 has five code diffs plus its own spec diff and section 9.1 counts them that way; section 9.2 now **reproduces** the strict OpenSpec block.        |
| 4   | The state description promised more than the code returns | **Resolved.** Section 3.2 describes `'system'` as the entry and reset value with local choices allowed afterwards, and adds a paragraph stating exactly when rendered `choice` and `persists` converge after a withdrawal.          |

## 15. Batch-6 addendum, point by point

The addendum has 20 points. The **round-3 reviewer's own assessment is printed verbatim** in the
middle column. The right-hand column changes only one entry — point 9, the single Partial round 3
left, and only because the two findings it named are applied in this revision.

| Point                       | Round-3 review                                                                         | After this revision                                                                                                                                                                                          |
| --------------------------- | -------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| 1. Reproduced red           | Met: behavioural red checkpoints and diagnostics are specified.                        | Met, unchanged.                                                                                                                                                                                              |
| 2. Typecheck and lint       | Met in virtual-source verification; native Nx checks were not rerun here.              | Met, unchanged. Both were run natively by this planner and exit 0 (§9.3); the caveat is about a read-only review.                                                                                            |
| 3. Path counts              | Met: slice ownership and hand-over counts reconcile.                                   | Met, unchanged.                                                                                                                                                                                              |
| 4. Failure-visible commands | Met for the repaired patch loop; startup snapshot defects are covered by point 9.      | Met, and the startup defects point 9 referred to are now fixed — §6 step 0 requires a clean clone.                                                                                                           |
| 5. HEAD-reading tests       | N/A: no project, target or CI-path rename.                                             | N/A, unchanged.                                                                                                                                                                                              |
| 6. Sandbox constraints      | Met: unavailable checks are assigned to the planner.                                   | Met, unchanged.                                                                                                                                                                                              |
| 7. Known race               | Met: named, one rerun, no repair authority.                                            | Met, unchanged.                                                                                                                                                                                              |
| 8. Names                    | Met: no old Burokrat identifier requires repointing.                                   | Met, unchanged.                                                                                                                                                                                              |
| 9. Packet form/evidence     | **Partial:** foreign-state safeguards and the cleanup-proof checklist need correction. | **Met.** The foreign-state machinery is replaced by §6 step 0's clean-clone requirement (stop conditions 1 and 7), and the cleanup proofs are slice 2 step 12, named in §8.4 and counted in §9.3's nineteen. |
| 10. Pins                    | Met: installed versions agree and remain outside the lane.                             | Met, unchanged.                                                                                                                                                                                              |
| 11. Pipeline exit handling  | Met for the mutation-patch `diff` block.                                               | Met, unchanged.                                                                                                                                                                                              |
| 12. Planner chaining        | Met: repaired patch checks stop on failure.                                            | Met, unchanged. §9.1.                                                                                                                                                                                        |
| 13. Module index            | N/A: no new file enters a module directory.                                            | N/A, unchanged.                                                                                                                                                                                              |
| 14. Bun directory filters   | N/A: prescribed suites use Vitest.                                                     | N/A, unchanged.                                                                                                                                                                                              |
| 15. Interleaving property   | Met within the explicitly stated single-transition scope.                              | Met within that scope, unchanged. §3.6.                                                                                                                                                                      |
| 16. Model-based remedy      | Met: model, scheduler, controlled expiry and effective sabotages exist.                | Met, unchanged. §7.9, §8.2, §8.4.                                                                                                                                                                            |
| 17. Seeded evidence         | N/A: slices do not consume earlier evidence.                                           | N/A, unchanged.                                                                                                                                                                                              |
| 18. Symbol-based checks     | N/A: no code-shape checker is introduced.                                              | N/A, unchanged.                                                                                                                                                                                              |
| 19. Missing-file grep       | Met for the prescribed grep uses.                                                      | Met, unchanged.                                                                                                                                                                                              |
| 20. Honest limits           | Met for runtime claims: browser and coverage limits are explicit.                      | Met, unchanged. §3.6, §9.5.                                                                                                                                                                                  |

## 16. Ready to commit

| Slice | Paths                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                       | Subject                                                            |
| ----- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------ |
| 1     | `apps/wbs/fe-01/src/modules/preferences/{contract.ts,preferences.resource.test.ts,browser-storage.repository.test.ts,preferences.resource.ts,browser-storage.repository.ts}`, `openspec/changes/adopt-frontend-lifetimes/specs/adopt-frontend-lifetimes/spec.md`, `openspec/changes/adopt-frontend-lifetimes/verify.md` — **seven modified**                                                                                                                                                                                                                | `feat(preferences): type the store's lifecycle refusal`            |
| 2     | `apps/wbs/fe-01/src/modules/preferences/fake-browser-storage.ts`, `openspec/changes/adopt-frontend-lifetimes/specs/adopt-frontend-lifetimes/spec.md`, `apps/wbs/fe-01/src/index-bootstrap.test.ts`, `apps/wbs/fe-01/src/app.test.tsx`, `apps/wbs/fe-01/src/components/chrome/account-menu.test.tsx`, `apps/wbs/fe-01/src/lib/theme.ts`, `openspec/changes/adopt-frontend-lifetimes/verify.md` — **seven modified**; `apps/wbs/fe-01/src/lib/{theme.model.test.tsx,theme.test.tsx}` — **two new**; `apps/wbs/fe-01/src/lib/theme.test.ts` — **one deletion** | `feat(theme): read the palette off the page runtime's preferences` |
| 3     | `apps/wbs/fe-01/src/lib/theme.test.tsx`, `apps/wbs/fe-01/src/lib/theme.ts`, `apps/wbs/fe-01/src/modules/preferences/composition.ts`, `openspec/changes/adopt-frontend-lifetimes/tasks.md`, `openspec/changes/adopt-frontend-lifetimes/verify.md` — **five modified**                                                                                                                                                                                                                                                                                        | `test(theme): name the hook's four lifecycle transitions`          |

After the last commit the host gate is run on the shared build host with the committed hash, and its
printed running-hash line and exit status recorded. On any other machine it is reported as not run,
with the reason — never treated as passed. The Chromium run of §9.4 is reported the same way until it
has actually happened.
