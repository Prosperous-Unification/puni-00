# 050.7 f2 — the four remaining delivery call sites, read at the moment of use

|             |                                                                                                                                                                                                                                                                                                |
| ----------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Work item   | 050.7 "Three lifetimes with DI Bag and the runtime owner: application, session, project" — **tenth packet**                                                                                                                                                                                    |
| Size class  | L — five slices, each one executor attempt                                                                                                                                                                                                                                                     |
| Predecessor | [050.7f1](050-7-f1-theme-hook-model.md) — the theme hook's state machine, `PreferenceStoreLifecycleError`, `readRefusingBrowserStorage`/`writeRefusingBrowserStorage`, and the delivery-degradation requirement this change already carries                                                    |
| Closes      | The scope section 3 of the [held 050.7f record](050-7-f-delivery-call-sites.md) left over: the settings modal, the project page, `gantt-detail` through `WbsTable`, and the module-scope `storedMermaidSectionMode` behind `lib/remembered.ts` — then deletes the module-load duplicate itself |
| Revision    | Second. Round 1 said READY AFTER FIXES; section 16 disposes of its five findings.                                                                                                                                                                                                              |
| Schema      | OpenSpec change `adopt-frontend-lifetimes`, already `sdd-lean`. One new requirement; task 3 gets a dated note and **stays unchecked** for the wiki index alone (section 13, assumption 1).                                                                                                     |

## 1. Goal, non-goals, and the cut

**Goal.** Move the last four delivery call sites off `apps/wbs/fe-01/src/modules/preferences/composition.ts`
onto the page runtime's own preferences, delete that module-load duplicate and its two tests, and
record each site's lifecycle behaviour as a state machine whose every transition is a named test with
an independent mutation — and, for the one site that holds a handle for the life of the page, a
model-based test with rehearsed sabotages.

**Non-goals.**

- `lib/theme.ts`. Packet f1 moved it; this packet only reads it as the precedent.
- The preferences module's `module-index` block. Its README says adopting one is its own packet (the
  `docs/wiki-policy` registration lands with it). Task 3 of the change names that index, so task 3
  stays unchecked for it and for nothing else.
- The K2 debt on the public `preferences` resource. `lib/remembered.ts` still needs the generic
  factory for per-project layout keys; OpenSpec task 12 decides whether that resource moves behind a
  feature of its own. This packet **updates** the debt note in `contract.ts` to name the new caller
  shape and does not remove it — the export is still there, so removing the note would hide the debt.
- Any change to `lifetime-slot.ts`, `application-runtime.ts` or `application-bootstrap.tsx`.
  `application-services-context.tsx` gains one exported hook (slice 1) and nothing else changes in it.
- Any rendering of "not being remembered". Every site now reports it in its own return type
  (section 3.5); which reader-visible copy, if any, shows it is a chrome decision with its own copy
  and accessibility question, exactly as f1 left `Theme.persists`.

**The cut, and why five slices rather than three or four.** Measured, not assumed (section 4.2):

1. The settings modal is mounted inside every `WbsTable` toolbar, so the first site that reads a
   runtime through a React hook needs an `ApplicationServicesProvider` above **every** test that
   renders a table. A probe that only made the three component sites call
   `useApplicationServicesState()` failed **20** files of the default tier — 19 on
   `useApplicationServicesState must be read below ApplicationServicesProvider` itself and one on the
   fault boundary that caught it. So slice 1 lands the
   provider-and-runtime fixture in those files **before** any site moves, on unchanged production
   code, where it is provably behaviour-neutral (1204 tests before, 1204 after).
2. The modal and the page read and write only when something happens — a click, a list load landing
   — and render nothing derived from the store. `gantt-detail` keeps an answer on screen, like the
   theme. They are two different state machines (sections 3.2 and 3.3), so they are two slices.
3. `lib/remembered.ts` serves `remembered-layout.ts`, whose browser-wide `storedMermaidSectionMode`
   is a module-scope handle built before any runtime exists and kept for the life of the page. That
   is the one handle with a lifetime of its own, so it gets the model-based test (section 3.4).
4. Deleting the duplicate is last, when nothing imports it: the typecheck is the importer check.

## 2. Read first

| File                                                                                       | Why                                                                                                                |
| ------------------------------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------ |
| `AGENTS.md`, `LLM_README.md`                                                               | Rules R1–R5 and the routing index.                                                                                 |
| `docs/superpowers/plans/2026-09-19-batch-1/README.md`                                      | "Execution contract", "Standard blocks every packet uses" — the strict OpenSpec block and the mutation-patch form. |
| `docs/superpowers/plans/2026-09-21-batch-6/050-7-f1-theme-hook-model.md`, sections 3 and 8 | The machine the continuous consumer here repeats, and the proof discipline this packet keeps.                      |
| `apps/wbs/fe-01/src/lib/theme.ts`                                                          | The precedent: `useTheme`'s superseded guard, resync effect and `persists`.                                        |
| `apps/wbs/fe-01/src/runtime/application-services-context.tsx`                              | `useApplicationServicesState`, and the gap its type's JSDoc leaves open, which slice 1's reader closes.            |
| `apps/wbs/fe-01/src/runtime/lifetime-slot.ts`                                              | Withdrawal is synchronous and notification is a microtask; `snapshot()` is the slot's state right now.             |
| `apps/wbs/fe-01/src/runtime/application-runtime.ts`                                        | `ApplicationServices.preferences` — "carried here for `src/lib/remembered.ts` alone".                              |
| `apps/wbs/fe-01/src/modules/preferences/contract.ts`                                       | `Remembered`, `RememberedPreferences`, `PreferencesExports` and its K2 debt note, `PreferenceStoreLifecycleError`. |
| `apps/wbs/fe-01/src/modules/preferences/fake-browser-storage.ts`                           | `fakeBrowserStorage`, `writeRefusingBrowserStorage` — the stores every new test installs a runtime over.           |
| `apps/wbs/fe-01/src/lib/theme.model.test.tsx`                                              | The shape of the model test in slice 4: reference model, own byte oracle, scheduler, controlled expiry.            |
| `apps/wbs/fe-01/project.json`, `vitest.node-suites.ts`, `src/test-tiers.test.ts`           | Target names; the node tier list slice 5 edits and the check that keeps it honest.                                 |

## 3. Design: the state machines

This section is the record lesson 16 of the batch addendum asks for. After slice 4 the handle's part
of it is also JSDoc on `storedMermaidSectionMode` and `remembered()`, and
`remembered-layout.model.test.ts` executes it; `gantt-detail.ts`'s own JSDoc carries section 3.3.

### 3.1 One change of mechanism since f1: read the runtime at the moment of use

f1's `useTheme` holds a store built from the render's `remembered` and so has to catch the lifecycle
refusal a withdrawn store raises, and to compare its closured store against a ref to tell a superseded
chooser from a current one. The context's own JSDoc names the remaining gap: "a reference already
captured before that commit can still read and write successfully until the runtime's own disposal
actually revokes its store".

This packet adds one hook, `useApplicationServicesReader()`, which returns a stable function that
answers `applicationServicesStateFor(slot)` **at the instant it is called**. A handler, an effect or
an asynchronous continuation that calls it immediately before an access reaches the runtime that is
live at that access, or learns that none is. Because `lifetime-slot.ts` publishes a runtime only while
its store is unrevoked and its `isLive` answers `true`, and because every guard these sites pass the
store is a pure function that cannot re-enter the slot mid-access, an access made through the runtime
the reader just returned as `live` cannot meet a lifecycle refusal — so the three component sites need
**no** `catch` at all, and `lib/remembered.ts` gets the same property by reading `slot.snapshot()`
itself.
Every site still lets an ordinary storage failure through by identity, and each of those is a named
test with its own mutation.

### 3.2 The event-time consumers: the settings modal and the project page

Neither renders anything derived from the store, and neither re-renders when the slot moves (they call
only the reader, never `useApplicationServicesState`). The machine is over **what a callback reaches
when it runs**.

| State              | What a read answers                                                     | What a write does                                  |
| ------------------ | ----------------------------------------------------------------------- | -------------------------------------------------- |
| **no runtime yet** | the site's documented default, `persists: false`; nothing is read       | nothing anywhere; answers `false`; nothing throws  |
| **live R**         | R's stored answer (the modal drops a refused section), `persists: true` | writes into R first, then shows the answer; `true` |
| **withdrawn**      | as _no runtime yet_                                                     | as _no runtime yet_                                |
| **replaced by S**  | S's stored answer — never R's                                           | writes into S — never R                            |

Events: a render; a handler (open, choose a section, pick or create a project); an asynchronous
continuation (a list load or a create landing); a slot transition, whose notification this site never
listens to.

Invariants:

- **E1.** Every access resolves the runtime at the instant of the access, through the reader.
- **E2.** With no runtime live, nothing is read, dropped or written anywhere — not the page's own
  `localStorage` either — nothing throws, and the typed result says `persists: false`.
- **E3.** A callback bound under R that runs after S replaced R reaches S only. (For these two sites
  that is correct rather than superseded: the answer is what somebody chose at that instant, and the
  store it belongs in is the one live then. f1's no-op rule is for a site that keeps a store-derived
  answer on screen, section 3.3, and the new requirement says in so many words that such a site may
  make no access at all.)
- **E4.** A live store's own failure propagates by identity, and because the write happens before the
  state change, nothing is shown that the store did not keep.

### 3.3 The continuous consumer: `gantt-detail`

`useGanttDetail` keeps the detail switch's answer on screen for as long as the chart is open, exactly
as `useTheme` keeps the palette, so it satisfies the existing requirement "A delivery consumer of
preferences degrades visibly when withdrawn" in full — reset on withdrawal, adopt on replacement,
superseded chooser changes nothing — with the call-time reader in place of f1's catch and ref.

| State          | `shown`                                                                     | `persists` |
| -------------- | --------------------------------------------------------------------------- | ---------- |
| **no runtime** | the never-said default (`hasDependencyEdges`); `ask` still changes it       | `false`    |
| **live R**     | R's answer (refused reads as off); `ask` writes into R first, then shows it | `true`     |
| **withdrawn**  | back to the never-said default, without waiting for disposal                | `false`    |
| **replaced**   | S's own answer, with S's refused and retired keys dropped                   | `true`     |

Events: render (the lazy initialiser reads the render's runtime, writing nothing); `ask`; the slot's
notification, which re-renders; the resync effect, which runs after every layout effect of its commit.

Invariants:

- **C1.** `shown` and `persists` are functions of the model: which runtime is published, what its store
  holds, and what was asked since.
- **C2.** An `ask` whose render read runtime R, called while a different runtime S is live, changes
  nothing at all. An `ask` called after R was withdrawn but before the re-render changes the marks,
  writes nothing and reports `persists: false` — the spec's own "withdrawn between renders" scenario.
- **C3.** The resync effect reads the runtime **now**: a sibling's layout effect that retires the slot
  between this hook's render and its effect yields the withdrawn state, never a throw.
- **C4.** A live store's own write failure propagates by identity with `shown`, `persists` and the
  bytes unchanged.

### 3.4 The layout handle: `remembered()` and `storedMermaidSectionMode`

`remembered(key, isValid, slot = applicationSlot)` returns a `RuntimeRemembered<T>` whose three
members each read `slot.snapshot()` first and reach `state.services.preferences.json(key, isValid)`
only while it is `live`. `remembered-layout.ts` keeps `storedMermaidSectionMode` at module scope,
unchanged in spelling: it is built while the slot is still `empty` and must keep working through every
later transition.

States — the slot's own, as this handle sees them: **empty** (never published, or retired and
disposed); **constructing** (a replacement's factory is running: partially acquired); **live A / live
B / live denied**; **retiring** (withdrawn, disposal still running or held); **fatal** (a disposal
outran its budget; terminal).

Events: an access (`readAndDrop`, `write`); `replace(target, disposal)`; `retire`; the slot's
notification, delivered when the scheduler says; a disposal completing, when the scheduler says; a
disposal outrunning its budget (a real `DiBagCloseCancelledError` out of DI Bag's own bounded close); a
hand edit of one store's bytes.

Invariants, each asserted by the model test after every command:

- **H1.** An access while the slot is live X reads and writes X's store only; in every other state it
  touches no store — the page's own `localStorage` included — and answers `{ value: null, persists:
false }` or `false`.
- **H2.** The handle holds no store: a handle built before any runtime existed follows every later
  replacement, and never reaches a withdrawn, retiring, constructing or fatal runtime.
- **H3.** A value the live store holds that is no longer a mode is dropped from that store and read as
  `null`; nothing is dropped anywhere else.
- **H4.** A live store's own write failure propagates by identity with every store's bytes unchanged.
- **H5.** Every transition refuses exactly when the model says it must, and for the reason it says —
  a budget expiry is DI Bag's own class with `reason: 'timeout'` and a retained `cleanupPromise` — and
  teardown suppresses only refusals already verified by identity.

The interleavings the commands generate, each counted and asserted non-zero over the pinned run: an
access with nothing live; an access after a replacement; an access **while acquiring** (from inside the
replacement's factory); an access **while retiring** with the disposal held open; an access **from
inside the slot's notification**, delivered by the scheduler before or after the old runtime finished
letting go; a hand-edited value that must be dropped; a write into a store that refuses writes; a
disposal that outruns its budget, making the slot fatal.

### 3.5 Why a typed result, and not a throw or a default

With no runtime live, a layout read that threw would reach `AppFaultBoundary` for an ordinary lifecycle
tick, which that boundary's own JSDoc says it cannot heal; a read that answered the default silently
would be a default nobody can tell from a stored one. So every site's own result type carries the
answer to "is this being remembered": `Recalled<T> = { value, persists }` for reads (`lib/remembered.ts`),
`boolean` for writes, `GanttDetail.persists` for the switch. Every layout reader in
`remembered-layout.ts` now returns `Recalled<…>`, and its five callers read `.value` — the same shape
f1 chose for `Theme.persists`, and, like it, no consumer renders it yet (section 1).

### 3.6 What this packet does not claim

- The model does not re-explore `lifetime-slot.ts`'s own fencing of overtaking transitions; its own
  model test does. At most one transition is in flight per command here.
- The per-project layout stores (`storedExpansion`, `storedGanttHeight`, …) share `remembered()` with
  the Mermaid handle and so share its proof, but only the Mermaid key is driven by the model; the
  per-project keys are exercised through the existing `WbsTable` suites over the fixture's live runtime,
  and slice 4's fixture sabotage proves those suites really go through that runtime.
- The coverage assertions prove the pinned run reached each interleaving; they do not prove the space
  is exhausted.
- In production today the React tree is unmounted before the page's runtime is retired
  (`application-bootstrap.tsx`'s `onPageHide`), so the no-runtime rows above are reached in production
  only through a future replacement while mounted. They are modelled because they are reachable in
  every test and in the next lifetimes, not because a reader hits them today.

## 4. Verified facts

Every number is a **fresh observation from this packet's own rehearsal**, on `bff2b0af` (main
`0ad6f109` plus f1's three slices), on 2026-09-24. None is a stop condition: each slice records its own
baseline in step 0 and compares relatively. The dispatch base is later than the rehearsal base; the
Dispatch block and section 9.1 say what that changes and what was re-checked on it.

### 4.1 The code as it stands

| Fact                                                                                                                                                                                                 | Where                                                                              |
| ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------- |
| four production files import the composition: `project-settings-modal.tsx:13`, `project-page.tsx:19`, `gantt-detail.ts:3` (`rememberedPreferences`) and `lib/remembered.ts:1` (`browserPreferences`) | `git grep -n "preferences/composition" -- apps/wbs/fe-01/src`                      |
| the modal builds its handle per call, `project-settings-modal.tsx:76-77`; the page binds one at module scope, `project-page.tsx:94`; `gantt-detail.ts:39` binds `storedDetail` at module scope       | read                                                                               |
| `remembered-layout.ts:247` builds `storedMermaidSectionMode` at module scope; `:276` reads it (`readAndDrop`), `:287` writes it; every other layout store is built per call through `remembered()`   | read                                                                               |
| `lib/remembered.ts`'s `rememberedText` has **no** caller anywhere                                                                                                                                    | `git grep -n rememberedText -- apps/wbs/fe-01/src` prints only its own definition  |
| the composition's two tests test nothing but the composition: `composition.test.ts` (1 test, node tier, `vitest.node-suites.ts:71`) and `composition-agreement.test.ts` (1 test, jsdom tier)         | read                                                                               |
| `ApplicationServices.preferences` is the resource "carried here for `src/lib/remembered.ts` alone and **never for a React context**"                                                                 | `runtime/application-runtime.ts:24`, `:33`                                         |
| `useApplicationServicesState` is the only reader of the context, and its type's JSDoc says a captured reference's gap "is not closed here"                                                           | `runtime/application-services-context.tsx:68`, `:123`                              |
| `onPageHide` unmounts the React root before it starts the retirement                                                                                                                                 | `runtime/application-bootstrap.tsx:320-321`                                        |
| the bootstrap's slot defaults to `applicationSlot` and it renders `<App/>` below `ApplicationServicesProvider` over that slot, so the reader, the state hook and `lib/remembered.ts` read one slot   | `runtime/application-bootstrap.tsx:46`, `:270`; `main.tsx:11` passes no slot       |
| React **19.2.8**: an error thrown by a click handler is **not** rethrown by Testing Library's `fireEvent`; jsdom reports it as a window `error` event carrying the very object thrown                | probed with a throwing button; the handler's error arrived by identity on `window` |
| the installed `fast-check` is **4.9.0** (`bun.lock`, `node_modules/fast-check/package.json`)                                                                                                         | step 0 checks it; the model test asserts `fc.__version`                            |
| `react-hooks/rules-of-hooks` and `react/display-name` are enforced on test files; `@typescript-eslint/no-dynamic-delete` refuses `delete record[key]`                                                | each refused a first draft of this packet's tests during rehearsal                 |

### 4.2 The measured blast radius

Two probes on `bff2b0af`, each one edit, each a full run of the default jsdom tier (`TZ=UTC bunx vitest
run`), then reverted:

| Probe                                                                                 | Files failing                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                        |
| ------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| A: the modal, the page and `useGanttDetail` each call `useApplicationServicesState()` | **20** of the default tier (1069 of 3008 tests): 19 on `useApplicationServicesState must be read below ApplicationServicesProvider` itself, and `app-router` on the fault boundary that caught it — `app-router`, `page-shortcuts`, `gantt-panel`, `optimization-integration`, `plan-cards`, `plan-cells`, `plan-chart-seam`, `plan-dependencies`, `plan-estimates`, `plan-filter`, `plan-keyboard`, `plan-layout`, `plan-read-and-write`, `plan-row-dependencies`, `plan-row-render-cost`, `plan-structure`, `plan-table`, `plan-toolbar`, `project-page`, `project-settings-modal` |
| B: `lib/remembered.ts`'s stores throw unless `applicationSlot` is `live`              | the same set less `project-settings-modal`: 19 files, 926 tests                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                      |

Plus `gantt-panel.zoned.test.tsx`, which the zoned config runs and renders `<GanttPanel>` once. That is
the **twenty-one** files slice 1 adopts the fixture in — twenty in the default config and one in the
zoned one. `app.test.tsx` and `account-menu.test.tsx` already render below a provider of their own
(packet f1) and are not touched.

**The fixture, not twenty-one ad hoc edits.** `src/testing/live-application.tsx` exports
`publishApplicationRuntimeForEachTest()` — `beforeEach` awaits `applicationSlot.replace(acquireApplicationRuntime)`,
`afterEach` runs React's `cleanup()` first and awaits `applicationSlot.retire()` in a `finally` — and a
`render` that is Testing Library's own with `ApplicationServicesProvider` as its `wrapper`. Each file
changes one import (`render` moves from `@testing-library/react` to the fixture) and gains one line.
The production slot and the production acquisition over the real `localStorage` mean every existing
assertion on stored bytes keeps meaning what it meant; a file that needs its own slot renders its own
provider inside the fixture's, and the nearer one wins.

### 4.3 Planner observations on the base, not stop conditions

- The twenty adopted default-tier files, **serially** (`--no-file-parallelism --maxWorkers=1`, as the
  project's own `test` target runs): 20 files, 1204 tests, exit 0, 5 min 37 s. The same set with
  parallel workers on this loaded host failed `plan-chart-seam.test.tsx`'s pointer tests on
  `Test timed out in 5000ms` although that file passes alone (24 s, 23 tests, twice). That is why every
  multi-file run in this packet is serial.
- Preferences suite (`src/modules/preferences`, default config): 6 files, 41 tests. Sandbox node
  suite (the README's command): 46 files, 675 tests. Strict OpenSpec: `{"items":114,"passed":114,"failed":0}`.
- `wbs-fe-01:test`: UTC 132 files, 3008 tests; Auckland zoned 2 files, 3 tests.
  `wbs-fe-01:test:unit`: 48 files, 698 tests.
- **Not this packet's, recorded for the planner:** a parallel full run on this host failed f1's
  `theme.model.test.tsx` once — `Property failed after 271 tests`, `teardown retire refused … DiBagCloseCancelledError:
DI_BAG_CLOSE_TIMEOUT: Bag close timed out after 5ms` on a runtime whose disposal settles. Its 5 ms
  budget is too tight on a loaded host. The model test this packet adds uses 40 ms for that reason.

## 5. File plan

| File (under `apps/wbs/fe-01/` unless it starts with `openspec/`)                                 | Slice | Create/modify | Responsibility                                                                                |
| ------------------------------------------------------------------------------------------------ | ----- | ------------- | --------------------------------------------------------------------------------------------- |
| `openspec/changes/adopt-frontend-lifetimes/specs/adopt-frontend-lifetimes/spec.md`               | 1,2,4 | modify        | the new requirement, then one scenario per slice, each **before** that slice's implementation |
| `openspec/changes/adopt-frontend-lifetimes/verify.md`                                            | all   | modify        | one fresh entry per slice, appended                                                           |
| `src/runtime/application-services-context.test.tsx`                                              | 1     | modify        | four examples of the call-time reader                                                         |
| `src/runtime/application-services-context.tsx`                                                   | 1     | modify        | `useApplicationServicesReader`                                                                |
| `src/testing/live-application.tsx`                                                               | 1     | **create**    | the fixture                                                                                   |
| the twenty-one test files of section 4.2                                                         | 1     | modify        | adopt the fixture — one import and one call each                                              |
| `src/components/wbs/project-settings-modal.test.tsx`                                             | 2     | modify        | the five transition examples; **one named assertion edit** (section 6, slice 2 step 3)        |
| `src/components/wbs/project-page.test.tsx`                                                       | 2     | modify        | the five transition examples                                                                  |
| `src/lib/remembered.ts`                                                                          | 2, 4  | modify        | `Recalled<T>` (slice 2); the call-time `remembered()` and `RuntimeRemembered<T>` (slice 4)    |
| `src/components/wbs/project-settings-modal.tsx`                                                  | 2     | modify        | reads and writes through the reader, write before state                                       |
| `src/components/wbs/project-page.tsx`                                                            | 2     | modify        | `recallLastProject` / `rememberLastProject` over the reader                                   |
| `src/components/wbs/gantt-detail.test.tsx`                                                       | 3     | **create**    | the seven transition examples                                                                 |
| `src/components/wbs/gantt-detail.ts`                                                             | 3     | modify        | the continuous consumer of section 3.3                                                        |
| `src/components/wbs/remembered-layout.model.test.ts`                                             | 4     | **create**    | section 3.4, executed against a reference model                                               |
| `src/components/wbs/remembered-layout.ts`                                                        | 4     | modify        | typed `Recalled`/`boolean` results; the handle's JSDoc                                        |
| `src/components/wbs/use-column-set.ts`, `use-plan-filter.ts`, `use-plan-layout.tsx`              | 4     | modify        | read `.value`                                                                                 |
| `src/modules/preferences/composition.ts`, `composition.test.ts`, `composition-agreement.test.ts` | 5     | **delete**    | the duplicate and the two tests of it                                                         |
| `vitest.node-suites.ts`                                                                          | 5     | modify        | drop the deleted node suite                                                                   |
| `src/modules/preferences/README.md`, `src/modules/preferences/contract.ts`                       | 5     | modify        | say there is one instance; update — not remove — the K2 debt note                             |
| `openspec/changes/adopt-frontend-lifetimes/tasks.md`                                             | 5     | modify        | task 3's dated note; the box stays unchecked                                                  |

Nothing else. In particular no `project.json`, no `bun.lock`, no `package.json`, no module README
`module-index` block, no `wbs-table.tsx` or `plan-toolbar.tsx` (their writes now return a `boolean` they
do not read, and nothing about them changes).

### Why the slices are cut where they are

A test file that calls a changed signature stops compiling the moment the production file changes, and
the commit hook lints test files under `strictTypeChecked`: so, as in f1, each slice lands its tests and
the implementation that makes them type-check together, with the tests applied **first** and a real red
observed in between. Slice 1's red is a compiler error plus four runtime failures; slices 2, 3 and 4 have
both a compiler and a behavioural red; slice 5's red is the test-tier check refusing a node suite that no
longer exists.

## 6. Slices

Each slice is one executor attempt and ends at a checkpoint: the executor stops and reports, and the
planner reviews and commits before the next slice is dispatched. Every block below is real `sh`, run
from the repository root unless it says `cd`.

### Step 0 — at the start of **every** slice

**0a. The starting state.**

Set `$reviewed` to the commit from the slice note and `$plan_checks` to the absolute directory
containing the [checkout gate](../checks/reviewed-checkout.sh).

```sh
bash "$plan_checks/reviewed-checkout.sh" "$reviewed" 4.9.0
```

**0b. Two helpers and the patches**, written into `$TMPDIR` so that every later block — each its own
shell — can use them.

```sh
set -euo pipefail
cp docs/superpowers/plans/checks/{run-check,expect-status}.sh "$TMPDIR/"
printf '%s\n' vitest > "$TMPDIR/check-summary"
packet=docs/superpowers/plans/2026-09-21-batch-6/050-7-f2-delivery-call-sites.md
test -f "$packet"
mkdir -p "$TMPDIR/patches" "$TMPDIR/mutations"
bash "$(dirname -- "$packet")/read-frontend-plan-patches.sh" "$packet" "$TMPDIR" patches
count=$(find "$TMPDIR/patches" -name '*.diff' | wc -l)
echo "patches=$count"
test "$count" -eq 22
bash "$(dirname -- "$packet")/read-frontend-plan-patches.sh" "$packet" "$TMPDIR" mutations
count=$(find "$TMPDIR/mutations" -name '*.diff' | wc -l)
echo "mutations=$count"
test "$count" -eq 33
# The twenty default-tier files the fixture is adopted in (section 4.2), relative
# to apps/wbs/fe-01, for every slice's serial "adopted" run.
printf '%s\n' src/app-router.test.tsx src/components/ui/page-shortcuts.test.tsx \
  src/components/wbs/gantt-panel.test.tsx src/components/wbs/optimization-integration.test.tsx \
  src/components/wbs/plan-cards.test.tsx src/components/wbs/plan-cells.test.tsx \
  src/components/wbs/plan-chart-seam.test.tsx src/components/wbs/plan-dependencies.test.tsx \
  src/components/wbs/plan-estimates.test.tsx src/components/wbs/plan-filter.test.tsx \
  src/components/wbs/plan-keyboard.test.tsx src/components/wbs/plan-layout.test.tsx \
  src/components/wbs/plan-read-and-write.test.tsx src/components/wbs/plan-row-dependencies.test.tsx \
  src/components/wbs/plan-row-render-cost.test.tsx src/components/wbs/plan-structure.test.tsx \
  src/components/wbs/plan-table.test.tsx src/components/wbs/plan-toolbar.test.tsx \
  src/components/wbs/project-page.test.tsx src/components/wbs/project-settings-modal.test.tsx \
  > "$TMPDIR/adopted.txt"
test "$(wc -l < "$TMPDIR/adopted.txt")" -eq 20
```

Expected: `patches=22` and `mutations=33`, exit 0, and `adopted.txt` holding twenty paths. **Applying section 7.N** below always means exactly
this, never a hand edit:

```sh
set -euo pipefail
git apply --check "$TMPDIR/patches/NN.diff"
git apply "$TMPDIR/patches/NN.diff"
```

`--check` and the apply are separate commands on purpose: joined with `&&` under `set -e`, a failed
check would not stop the shell (section 9.1 records the rehearsal of that). `git apply` without `--index`
writes only the working tree, which the read-only `.git` allows — rehearsed with `.git` made read-only.

**0c. The baselines every slice records**, before any edit. The slice's own extra baselines follow in
its step 1.

```sh
set -euo pipefail
cd apps/wbs/fe-01
bash "$TMPDIR/run-check.sh" base-preferences env TZ=UTC bunx vitest run src/modules/preferences
bash "$TMPDIR/run-check.sh" base-sandbox bunx vitest run --config vitest.node.config.ts \
  --exclude playwright-config.test.ts --exclude src/components/wbs/short-date.test.ts
bash "$TMPDIR/expect-status.sh" base-preferences 0
bash "$TMPDIR/expect-status.sh" base-sandbox 0
```

And the OpenSpec baseline with the README's strict block (section 9.2):

```sh
set -euo pipefail
report=$(mktemp "$TMPDIR/evidence/openspec-base.XXXXXX.json")
bash docs/superpowers/plans/checks/validate-openspec.sh "$report"
jq -c '.summary.totals' "$report"
```

**Record every number.** Every later count in a slice is that slice's own step-0 number plus or minus
what the slice itself adds or removes, never an absolute. Rehearsed values are given beside each
expectation for orientation only.

In the sandbox the executor never runs `wbs-fe-01:test`, `wbs-fe-01:test:unit`, `wbs-fe-01:build`,
`wbs-fe-01:e2e` or `tool-devsync:test`; section 9.4 gives each to the planner with its expected
relative delta.

### Slice 1 — the call-time reader, and the fixture in the twenty-one files

Owns (26 paths): `spec.md`, `verify.md`, `src/runtime/application-services-context.tsx`,
`src/runtime/application-services-context.test.tsx`, `src/testing/live-application.tsx` (new), and the
twenty-one test files of section 4.2.

- [ ] 1. Step 0, then this slice's own baselines:

  ```sh
  set -euo pipefail
  cd apps/wbs/fe-01
  # shellcheck disable=SC2046 # the list is twenty fixed paths without spaces
  bash "$TMPDIR/run-check.sh" s1-base-adopted env TZ=UTC bunx vitest run \
    --no-file-parallelism --maxWorkers=1 $(cat "$TMPDIR/adopted.txt")
  bash "$TMPDIR/run-check.sh" s1-base-zoned env TZ=Pacific/Auckland bunx vitest run \
    --config vitest.zoned.config.ts
  bash "$TMPDIR/run-check.sh" s1-base-context env TZ=UTC bunx vitest run \
    src/runtime/application-services-context.test.tsx
  ```

  Expected: `status=0` for all three. Rehearsed: adopted 20 files, 1204 tests (5 min 37 s — the run
  outlives a tool wait; poll the log, it is still running); zoned 2 files, 3 tests; context 12 tests.

- [ ] 2. **The contract first (R4).** Apply section 7.1 and rerun the strict block. Expected: exit 0,
      `passed` equal to step 0's number (items are counted per document, not per requirement).
- [ ] 3. Apply section 7.2, the four reader examples, with the context itself unchanged. **Red
      checkpoint:**

  ```sh
  set -euo pipefail
  bash "$TMPDIR/run-check.sh" s1-red-typecheck env NX_DAEMON=false bunx nx run wbs-fe-01:typecheck
  cd apps/wbs/fe-01
  bash "$TMPDIR/run-check.sh" s1-red-vitest env TZ=UTC bunx vitest run \
    src/runtime/application-services-context.test.tsx
  bash "$TMPDIR/expect-status.sh" s1-red-typecheck 1
  bash "$TMPDIR/expect-status.sh" s1-red-vitest 1
  ```

  Expected, and rehearsed exactly: typecheck `status=1` with one diagnostic,

  ```text
  apps/wbs/fe-01/src/runtime/application-services-context.test.tsx:17:3 - error TS2724: '"./application-services-context"' has no exported member named 'useApplicationServicesReader'. Did you mean 'useApplicationServicesState'?
  ```

  and Vitest `status=1`, `Tests 4 failed | 12 passed (16)`. Three of the new examples fail on
  `TypeError: useApplicationServicesReader is not a function`. The fourth, `refuses to read below no
provider, naming itself`, fails on
  `AssertionError: expected '(0 , __vite_ssr_import_5__.useApplica…' to be 'useApplicationServicesReader must be …'`:
  the file's existing `safely()` helper catches that same `TypeError` and returns its message as
  `threw`, so the assertion sees the wrong message instead of a throw. Both shapes are the expected red.

- [ ] 4. Apply sections 7.3 (the reader), 7.4 (the fixture, a new file) and 7.5 (the twenty-one
      adoptions, one multi-file patch).
- [ ] 5. **Green checkpoint.** Rerun step 1's three commands and the red checkpoint's two, into
      `s1-green-*` logs. Expected `status=0` everywhere: typecheck clean; context = step 1's number
      **+ 4** (rehearsed 12 → 16); adopted and zoned **unchanged** (rehearsed 1204 and 3) — the fixture
      is behaviour-neutral while no site has moved.
- [ ] 6. Durable lint, from the repository root:

  ```sh
  set -euo pipefail
  bash "$TMPDIR/run-check.sh" s1-lint env NX_DAEMON=false bunx nx run wbs-fe-01:lint
  bash "$TMPDIR/expect-status.sh" s1-lint 0
  ```

  An autofixable import-order or Prettier finding is fixed with `bunx eslint --fix <file>`, not
  reported as a stop (preamble rule 17).

- [ ] 7. The three proofs of section 8.1, with section 8's procedure. All three faults are in
      `application-services-context.tsx`; run all three before writing any `Proof:` comment, then add
      the three comments at the sites section 8.1 names.
- [ ] 8. Rerun the preferences suite and the sandbox node suite (step 0c's commands, `s1-final-*` logs).
      Expected: both unchanged from step 0.
- [ ] 9. Append this slice's own entry to `verify.md` (the shape is at the end of this section), then
      owned-file Prettier over all twenty-six paths, `--write` then `--check`, then rerun the strict
      OpenSpec block — **after** the evidence edit, so the document it just changed is what was checked.
- [ ] 10. Hand over:

  ```sh
  set -euo pipefail
  git status --porcelain --untracked-files=all | tee "$TMPDIR/evidence/status-after.txt"
  ```

  Expected: exactly the twenty-six owned paths — twenty-five as ` M` and
  `?? apps/wbs/fe-01/src/testing/live-application.tsx` — and nothing else. Step 0 required an empty
  status, so every line is one this slice put there.

Planner commit subject: `test(frontend): publish the page runtime to every table suite`.

### Slice 2 — the settings modal and the project page, read at the moment of use

Owns (7 paths): `spec.md`, `verify.md`, `src/components/wbs/project-settings-modal.test.tsx`,
`src/components/wbs/project-page.test.tsx`, `src/lib/remembered.ts`,
`src/components/wbs/project-settings-modal.tsx`, `src/components/wbs/project-page.tsx`.

- [ ] 1. Step 0, then this slice's own baselines — each file alone, plus the router file that renders
      the page:

  ```sh
  set -euo pipefail
  cd apps/wbs/fe-01
  bash "$TMPDIR/run-check.sh" s2-base-modal env TZ=UTC bunx vitest run \
    src/components/wbs/project-settings-modal.test.tsx
  bash "$TMPDIR/run-check.sh" s2-base-page env TZ=UTC bunx vitest run \
    src/components/wbs/project-page.test.tsx
  bash "$TMPDIR/run-check.sh" s2-base-router env TZ=UTC bunx vitest run src/app-router.test.tsx
  ```

  Expected `status=0` for all three. Rehearsed: 15, 67 and 5 tests.

- [ ] 2. **The contract first.** Apply section 7.6 (the scenario for "nothing live") and rerun the
      strict block: exit 0, `passed` unchanged.
- [ ] 3. Apply sections 7.7 and 7.8, the two test files. Section 7.7 contains the **one existing
      assertion this packet edits**, named here so it is not mistaken for drift:
      `it('reads an absent key as the first section', …)` asserted
      `rememberedSettingsSection('nobody')` `toBe('teams')` and now asserts
      `rememberedSettingsSection(applicationServicesStateFor(applicationSlot), 'nobody')`
      `toEqual({ value: 'teams', persists: true })` — the same answer, over the runtime the fixture
      publishes, with the new "is it remembered" half. **Red checkpoint:**

  ```sh
  set -euo pipefail
  bash "$TMPDIR/run-check.sh" s2-red-typecheck env NX_DAEMON=false bunx nx run wbs-fe-01:typecheck
  cd apps/wbs/fe-01
  bash "$TMPDIR/run-check.sh" s2-red-vitest env TZ=UTC bunx vitest run \
    src/components/wbs/project-settings-modal.test.tsx src/components/wbs/project-page.test.tsx
  bash "$TMPDIR/expect-status.sh" s2-red-typecheck 1
  bash "$TMPDIR/expect-status.sh" s2-red-vitest 1
  ```

  Expected, and rehearsed exactly: typecheck `Found 5 errors in 2 files.` — `project-page.test.tsx:38`
  two `TS2305` (`recallLastProject`, `rememberLastProject` not exported) and
  `project-settings-modal.test.tsx:427`, `:486` `TS2554: Expected 1 arguments, but got 2.` and `:507`
  `TS2554: Expected 2 arguments, but got 3.`; Vitest `Test Files 2 failed (2)`,
  `Tests 11 failed | 81 passed (92)` — the ten new examples and the edited one:

  | Failing test                                                                       | Observed message                                                      | Why, on the unchanged code                                      |
  | ---------------------------------------------------------------------------------- | --------------------------------------------------------------------- | --------------------------------------------------------------- |
  | modal › `reads an absent key as the first section`                                 | `expected 'teams' to deeply equal { value: 'teams', persists: true }` | the old function returns a bare section                         |
  | modal › `opens on the first section and remembers nothing when no runtime is live` | `expected 'priorities' to be null`                                    | the old modal writes the page's own `localStorage`              |
  | modal › `stops remembering once its runtime is withdrawn, and never throws`        | `expected undefined to be false`                                      | the old write function answers nothing                          |
  | modal › `reopens on a replacement runtime’s own remembered section`                | `toHaveAttribute("aria-selected", "true")`                            | the old modal reads `localStorage`, not the replacement's store |
  | modal › `writes a section chosen after a replacement into the replacement, …`      | `expected undefined to be 'steps'`                                    | likewise, on the write side                                     |
  | modal › `lets a store’s own write failure through by identity, …`                  | `expected [] to have a length of 1 but got +0`                        | the refusing store is never reached                             |
  | page › `restores nothing and remembers nothing when no runtime is live`            | `expected 'p2' to be null`                                            | the old page writes the page's own `localStorage`               |
  | page › `stops remembering once its runtime is withdrawn, and never throws`         | `expected '' to be 'Paint the fence'`                                 | the old page never reads the runtime's store it was published   |
  | page › `restores the replacement runtime’s own project when a list load lands …`   | `expected '' to be 'Paint the fence'`                                 | likewise                                                        |
  | page › `writes a project chosen after a replacement into the replacement, …`       | `expected undefined to be 'p2'`                                       | the old page writes `localStorage`                              |
  | page › `lets a store’s own write failure through by identity, …`                   | `expected [] to have a length of 1 but got +0`                        | the refusing store is never reached                             |

- [ ] 4. Apply sections 7.9 (`Recalled<T>` in `lib/remembered.ts`), 7.10 (the modal) and 7.11 (the
      page).
- [ ] 5. **Green checkpoint.** Rerun step 3's two checks and step 1's router run into `s2-green-*` logs,
      and slice 1's adopted-set command (`--no-file-parallelism --maxWorkers=1 $(cat "$TMPDIR/adopted.txt")`,
      from `apps/wbs/fe-01`) into `s2-green-adopted`. Expected `status=0`
      everywhere: typecheck clean; the two files at step 1's numbers **+ 10** together (rehearsed
      82 → 92); router unchanged (5); adopted = its slice-1 green number **+ 10** (rehearsed
      1204 → 1214), because both files are in that set.
- [ ] 6. Durable lint (slice 1 step 6's form, `s2-lint`), expected `status=0`.
- [ ] 7. The twelve proofs of section 8.2 — six on the modal, six on the page — with section 8's
      procedure. Every fault is observed first; the `Proof:` comments are added afterwards, at the sites
      section 8.2 names.
- [ ] 8. Rerun the preferences and sandbox suites: unchanged from step 0.
- [ ] 9. `verify.md` entry, owned-file Prettier over the seven paths (`--write`, `--check`), then the
      strict OpenSpec block, in that order.
- [ ] 10. Hand over with slice 1 step 10's command. Expected exactly the seven owned paths, all ` M`.

Planner commit subject: `feat(frontend): read the settings section and last project at the moment of use`.

### Slice 3 — the detail switch, a continuous consumer

Owns (3 paths): `verify.md`, `src/components/wbs/gantt-detail.ts`,
`src/components/wbs/gantt-detail.test.tsx` (new).

This slice changes no OpenSpec text: the existing requirement "A delivery consumer of preferences
degrades visibly when withdrawn" already states every behaviour section 3.3 gives `useGanttDetail`.

- [ ] 1. Step 0, then:

  ```sh
  set -euo pipefail
  cd apps/wbs/fe-01
  bash "$TMPDIR/run-check.sh" s3-base-gantt env TZ=UTC bunx vitest run \
    src/components/wbs/gantt-panel.test.tsx
  bash "$TMPDIR/run-check.sh" s3-base-zoned env TZ=Pacific/Auckland bunx vitest run \
    --config vitest.zoned.config.ts
  ```

  Expected `status=0`. Rehearsed: 242 tests; zoned 2 files, 3 tests.

- [ ] 2. Apply section 7.12, the new test file, with `gantt-detail.ts` unchanged. **Red checkpoint:**

  ```sh
  set -euo pipefail
  bash "$TMPDIR/run-check.sh" s3-red-typecheck env NX_DAEMON=false bunx nx run wbs-fe-01:typecheck
  cd apps/wbs/fe-01
  bash "$TMPDIR/run-check.sh" s3-red-vitest env TZ=UTC bunx vitest run \
    src/components/wbs/gantt-detail.test.tsx
  bash "$TMPDIR/expect-status.sh" s3-red-typecheck 1
  bash "$TMPDIR/expect-status.sh" s3-red-vitest 1
  ```

  Expected, and rehearsed exactly: typecheck `Found 9 errors in the same file` — nine
  `TS2339: Property 'persists' does not exist on type 'GanttDetail'.`; Vitest `Tests 7 failed (7)`:

  | Failing test                                                                                           | Observed message                                                |
  | ------------------------------------------------------------------------------------------------------ | --------------------------------------------------------------- |
  | `opens on the never-said default and remembers nothing when no runtime is live`                        | `expected undefined to be false` (no `persists`)                |
  | `returns to the never-said default and stops remembering once withdrawn, without waiting for disposal` | `expected true to be false` (the old hook reads `localStorage`) |
  | `changes the marks and remembers nothing when asked between a withdrawal and the next render`          | `expected false to be true`                                     |
  | `adopts a replacement runtime’s own remembered answer, and drops what it refuses`                      | `expected false to be true`                                     |
  | `does not let a superseded ask change the marks or any store`                                          | `expected false to be true`                                     |
  | `lets a store’s own write failure through by identity, showing nothing it could not keep`              | `expected null to be Error: write denied`                       |
  | `settles on the withdrawn state, without throwing, when retired between its render and its effect`     | `expected undefined to be false`                                |

- [ ] 3. Apply section 7.13, `gantt-detail.ts`.
- [ ] 4. **Green checkpoint.** Rerun step 2's checks and step 1's two into `s3-green-*`, plus the
      adopted set (`s3-green-adopted`). Expected `status=0` everywhere: typecheck clean; the new file
      7 tests; `gantt-panel.test.tsx` unchanged (242); zoned unchanged (3); adopted unchanged from its
      slice-2 green number (rehearsed 1214).
- [ ] 5. Durable lint (`s3-lint`), expected `status=0`.
- [ ] 6. The eight proofs of section 8.3; comments afterwards, at the named sites.
- [ ] 7. Rerun the preferences and sandbox suites: unchanged from step 0.
- [ ] 8. `verify.md` entry, owned-file Prettier over the three paths, the strict OpenSpec block.
- [ ] 9. Hand over. Expected exactly ` M` for `verify.md` and `gantt-detail.ts`, and
      `?? apps/wbs/fe-01/src/components/wbs/gantt-detail.test.tsx`.

Planner commit subject: `feat(frontend): follow the page runtime in the chart's detail switch`.

### Slice 4 — the layout handle, its model test, and the layout's typed results

Owns (9 paths): `spec.md`, `verify.md`, `src/components/wbs/remembered-layout.model.test.ts` (new),
`src/lib/remembered.ts`, `src/components/wbs/remembered-layout.ts`, `src/components/wbs/use-column-set.ts`,
`src/components/wbs/use-plan-filter.ts`, `src/components/wbs/use-plan-layout.tsx`, and
`src/testing/live-application.tsx` — for its `Proof:` comment only (section 8.4, fault `fx`).

- [ ] 1. Step 0, then the four layout suites that assert stored bytes, serially:

  ```sh
  set -euo pipefail
  cd apps/wbs/fe-01
  bash "$TMPDIR/run-check.sh" s4-base-layout env TZ=UTC bunx vitest run \
    --no-file-parallelism --maxWorkers=1 src/components/wbs/plan-layout.test.tsx \
    src/components/wbs/plan-filter.test.tsx src/components/wbs/plan-toolbar.test.tsx \
    src/components/wbs/plan-table.test.tsx
  ```

  Expected `status=0`. Rehearsed: 4 files, 218 tests.

- [ ] 2. **The contract first.** Apply section 7.14 (the layout-handle scenario) and rerun the strict
      block: exit 0, `passed` unchanged.
- [ ] 3. Apply section 7.15, the model test, with `lib/remembered.ts` unchanged. **Red checkpoint:**

  ```sh
  set -euo pipefail
  bash "$TMPDIR/run-check.sh" s4-red-typecheck env NX_DAEMON=false bunx nx run wbs-fe-01:typecheck
  cd apps/wbs/fe-01
  bash "$TMPDIR/run-check.sh" s4-red-vitest env TZ=UTC bunx vitest run \
    src/components/wbs/remembered-layout.model.test.ts
  bash "$TMPDIR/expect-status.sh" s4-red-typecheck 1
  bash "$TMPDIR/expect-status.sh" s4-red-vitest 1
  ```

  Expected, and rehearsed exactly: typecheck `status=1`, `Found 2 errors in the same file`,

  ```text
  apps/wbs/fe-01/src/components/wbs/remembered-layout.model.test.ts:5:27 - error TS2305: Module '"@/lib/remembered"' has no exported member 'RuntimeRemembered'.
  apps/wbs/fe-01/src/components/wbs/remembered-layout.model.test.ts:627:71 - error TS2554: Expected 2 arguments, but got 3.
  ```

  and Vitest `status=1`, `Tests 1 failed (1)`:

  ```text
  Error: Property failed after 2 tests
  { seed: 20260924, path: "1:1:0", endOnFailure: true }
  Counterexample: [schedulerFor()`
  -> [task${1}] promise::dispose A resolved`,accessWhileAcquiring(A, write(outline)) /*replayPath="ADB:F"*/]
  Shrunk 2 time(s)
  Caused by: AssertionError: write(outline) while acquiring: what the handle answered: expected undefined to deeply equal false
  ```

  The unchanged `remembered()` ignores the run's slot and writes the page's own store through the
  module-load duplicate, answering nothing.

- [ ] 4. Apply sections 7.16 (`lib/remembered.ts`), 7.17 (`remembered-layout.ts`) and 7.18 (the three
      callers, one multi-file patch).
- [ ] 5. **Green checkpoint.** Rerun step 3's checks and step 1's into `s4-green-*`, plus the adopted
      set (`s4-green-adopted`) and the zoned run. Expected `status=0` everywhere: typecheck clean; the
      model test `Tests 1 passed (1)` (rehearsed in about 6 s); layout unchanged (218); adopted
      unchanged from slice 3 (1214); zoned unchanged (3).
- [ ] 6. Durable lint (`s4-lint`), expected `status=0`.
- [ ] 7. The nine proofs of section 8.4: six sabotages of `lib/remembered.ts`, two of the model test's
      own accounting, and one of the fixture. All observed first; then the nine `Proof:` comments at
      the named sites — the `fx` one in `src/testing/live-application.tsx`, which is why that file is
      in this slice's ownership, Prettier and hand-over lists.
- [ ] 8. Rerun the preferences and sandbox suites: unchanged from step 0.
- [ ] 9. `verify.md` entry — with each model fault's seed, run number and shrunk counterexample — then
      owned-file Prettier over the nine paths, then the strict OpenSpec block.
- [ ] 10. Hand over. Expected exactly eight ` M` paths (`spec.md`, `verify.md`, `lib/remembered.ts`,
      `remembered-layout.ts`, `use-column-set.ts`, `use-plan-filter.ts`, `use-plan-layout.tsx`,
      `testing/live-application.tsx`) and
      `?? apps/wbs/fe-01/src/components/wbs/remembered-layout.model.test.ts`.

Planner commit subject: `feat(frontend): resolve layout preferences from the page runtime at each call`.

### Slice 5 — the duplicate deleted, task 3's note, and the closing checks

Owns (8 paths): the three deleted files of section 7.19, `vitest.node-suites.ts`,
`src/modules/preferences/README.md`, `src/modules/preferences/contract.ts`, `tasks.md`, `verify.md`.

- [ ] 1. Step 0 — 0c's two suites and the OpenSpec block are this slice's baselines.
- [ ] 2. Apply section 7.19, the three deletions. This is the only deletion this packet authorises;
      `git apply` performs it, so no `rm` is typed. **Red checkpoint:**

  ```sh
  set -euo pipefail
  bash "$TMPDIR/run-check.sh" s5-red-typecheck env NX_DAEMON=false bunx nx run wbs-fe-01:typecheck
  cd apps/wbs/fe-01
  bash "$TMPDIR/run-check.sh" s5-red-sandbox bunx vitest run --config vitest.node.config.ts \
    --exclude playwright-config.test.ts --exclude src/components/wbs/short-date.test.ts
  bash "$TMPDIR/expect-status.sh" s5-red-typecheck 0
  bash "$TMPDIR/expect-status.sh" s5-red-sandbox 1
  ```

  Expected, and rehearsed exactly: typecheck **exits 0** — nothing imports the deleted module any more,
  which is the importer check — and the sandbox suite `status=1`, `Test Files 1 failed | 44 passed (45)`,
  `Tests 3 failed | 671 passed (674)`, all three in `src/test-tiers.test.ts`, because
  `vitest.node-suites.ts` still lists the deleted suite:

  ```text
  FAIL  src/test-tiers.test.ts > fe-01’s test tiers > lists every DOM-free suite in the fast tier, and only those
  FAIL  src/test-tiers.test.ts > fe-01’s test tiers > partitions the suite — every file is in exactly one tier
  FAIL  src/test-tiers.test.ts > fe-01’s test tiers > names files that exist
  ```

- [ ] 3. Apply section 7.20 (`vitest.node-suites.ts`), 7.21 (the module README and `contract.ts`) and
      7.22 (`tasks.md`), then date the note by observation, never by copying a date from this packet:

  ```sh
  set -euo pipefail
  tasks=openspec/changes/adopt-frontend-lifetimes/tasks.md
  test -f "$tasks"
  test "$(grep -c '<observed-date>' "$tasks")" -eq 1
  observed=$(date -u +%F)
  sed -i "s/<observed-date>/$observed/" "$tasks"
  grep -n "observed $observed:" "$tasks"
  if grep -n '<observed-date>' "$tasks"; then echo "placeholder left" >&2; exit 1; else rc=$?; test "$rc" -eq 1; fi
  ```

  Expected: one line printed, exit 0. The box itself stays `[ ]` (section 13, assumption 1).

- [ ] 4. **Green checkpoint.**

  ```sh
  set -euo pipefail
  bash "$TMPDIR/run-check.sh" s5-green-typecheck env NX_DAEMON=false bunx nx run wbs-fe-01:typecheck
  bash "$TMPDIR/run-check.sh" s5-lint env NX_DAEMON=false bunx nx run wbs-fe-01:lint
  cd apps/wbs/fe-01
  bash "$TMPDIR/run-check.sh" s5-green-sandbox bunx vitest run --config vitest.node.config.ts \
    --exclude playwright-config.test.ts --exclude src/components/wbs/short-date.test.ts
  bash "$TMPDIR/run-check.sh" s5-green-preferences env TZ=UTC bunx vitest run src/modules/preferences
  bash "$TMPDIR/run-check.sh" s5-green-tiers env TZ=UTC bunx vitest run src/test-tiers.test.ts
  for check in s5-green-typecheck s5-lint s5-green-sandbox s5-green-preferences s5-green-tiers; do
    bash "$TMPDIR/expect-status.sh" "$check" 0
  done
  ```

  Expected: all `status=0`. The sandbox suite at step 0's numbers **− 1 file, − 1 test** (rehearsed
  46/675 → 45/674: `composition.test.ts` is gone); the preferences suite **− 2 files, − 2 tests**
  (rehearsed 6/41 → 4/39); the tier test 5 tests.

- [ ] 5. The one proof of section 8.5; its comment afterwards.
- [ ] 6. `verify.md` entry. Then owned-file Prettier over the five paths that still exist, and the
      repository-wide check, **after** the evidence edit:

  ```sh
  set -euo pipefail
  owned="apps/wbs/fe-01/vitest.node-suites.ts apps/wbs/fe-01/src/modules/preferences/README.md
    apps/wbs/fe-01/src/modules/preferences/contract.ts
    openspec/changes/adopt-frontend-lifetimes/tasks.md openspec/changes/adopt-frontend-lifetimes/verify.md"
  # shellcheck disable=SC2086 # five fixed paths without spaces
  GSETTINGS_BACKEND=memory bunx prettier --write $owned
  # shellcheck disable=SC2086
  GSETTINGS_BACKEND=memory bunx prettier --check $owned
  bash "$TMPDIR/run-check.sh" s5-format env NX_DAEMON=false bunx nx format:check --all
  bash "$TMPDIR/expect-status.sh" s5-format 0
  ```

  Expected: `status=0` and no file listed. Never a repository-wide format **write**.

- [ ] 7. The strict OpenSpec block: exit 0, `passed` equal to step 0's number.
- [ ] 8. Hand over. Expected exactly: ` D` for `composition.ts`, `composition.test.ts` and
      `composition-agreement.test.ts`; ` M` for `vitest.node-suites.ts`, the module `README.md`,
      `contract.ts`, `tasks.md` and `verify.md`; nothing else.

Planner commit subject: `refactor(preferences): delete the module-load duplicate delivery no longer reads`.

### Verification record entries

Each slice appends one entry to `openspec/changes/adopt-frontend-lifetimes/verify.md`, headed
`## Packet 050.7f2, slice N — <what the slice did>`, containing only its own observations: the attempt
id and starting hash; step 0's baselines as numbers; every command's status; the red checkpoint's own
diagnostics; the green counts; every proof of that slice with its observed message (and, for the model
faults, seed, run number and shrunk counterexample); and what stayed **pending planner verification** —
`wbs-fe-01:test`, `wbs-fe-01:test:unit`, `wbs-fe-01:build`, `wbs-fe-01:e2e`, `tool-devsync:test` and the
host gate. Evidence references are basenames relative to that attempt's evidence directory, never
absolute paths. Do not read, quote or restate an earlier entry.

### Dispatch

One attempt per slice, from the reviewed packet, with no network. The base of slice 1 is main after
PR #48 — `a77c41e5` or later, which carries f1, E5 and the e2a amendment — not the rehearsal's
`bff2b0af`. `a77c41e5` rewrote `spec.md` (a new last requirement, "A document replacement starts
retirement…"), `tasks.md` (task 5 ticked and reworded) and `verify.md` (the e2a entry); sections 7.1,
7.6, 7.14 and 7.22 were re-checked against those versions on 2026-09-24 and apply cleanly, as do all
twenty-two patches and all thirty-three fault patches (section 9.1). The `index` lines in the diffs are
informational: `git apply` without `--index` or `--3way` ignores them. This block holds the only
absolute paths in this document.

```sh
# Slice 1, from the reviewed base.
/home/df/wd/puni/puni-plan/exec/run-executor.sh \
  050-7-f2-delivery-call-sites 1 <reviewed-base-sha> \
  --batch batch-6 \
  --batch-dir docs/superpowers/plans/2026-09-21-batch-6 \
  --slice-note 'reviewed base <reviewed-base-sha>' \
  --preserve evidence

# Slices 2 to 5, each into the same clone once the previous slice is reviewed
# and committed; N is the slice, P the previous slice's planner commit.
/home/df/wd/puni/puni-plan/exec/run-executor.sh \
  050-7-f2-delivery-call-sites N P \
  --batch batch-6 \
  --batch-dir docs/superpowers/plans/2026-09-21-batch-6 \
  --resume --require-ancestor P \
  --slice-note 'reviewed base P' \
  --preserve evidence
```

No `--seed`: no slice reads another attempt's evidence. No `--network`: nothing reaches a host.
`--slice-note` is load-bearing: it is the only channel by which the reviewed SHA reaches the executor
without passing through the clone, and step 0a reads it.

## 7. The code

[Patch fixtures](050-7-f2-delivery-call-sites-patches.tar.gz) supply sections 7 and 8. Step 0b replaces
each named patch on a retry.

Twenty-two patches, in slice order; step 0b extracts them as `01.diff` … `22.diff` in this order,
and section 9.1 records the script that applies all twenty-two to a copy of the base, with its output.
Each heading names the slice and the step that applies it.

### 7.1 `openspec/changes/adopt-frontend-lifetimes/specs/adopt-frontend-lifetimes/spec.md` — slice 1, the new requirement

`patches/01.diff`

### 7.2 `apps/wbs/fe-01/src/runtime/application-services-context.test.tsx` — slice 1, the four reader examples

`patches/02.diff`

### 7.3 `apps/wbs/fe-01/src/runtime/application-services-context.tsx` — slice 1, the reader

`patches/03.diff`

### 7.4 `apps/wbs/fe-01/src/testing/live-application.tsx` — slice 1, **new file**, the fixture

`patches/04.diff`

### 7.5 The twenty-one test files — slice 1, one import and one call each

`patches/05.diff`

### 7.6 `spec.md` — slice 2, the scenario for "nothing live"

`patches/06.diff`

### 7.7 `apps/wbs/fe-01/src/components/wbs/project-settings-modal.test.tsx` — slice 2

The `mounted` helper gains an optional slot; the one existing assertion edit is the
`reads an absent key as the first section` hunk (section 6, slice 2 step 3).

`patches/07.diff`

### 7.8 `apps/wbs/fe-01/src/components/wbs/project-page.test.tsx` — slice 2

`patches/08.diff`

### 7.9 `apps/wbs/fe-01/src/lib/remembered.ts` — slice 2, `Recalled<T>`

`patches/09.diff`

### 7.10 `apps/wbs/fe-01/src/components/wbs/project-settings-modal.tsx` — slice 2

`patches/10.diff`

### 7.11 `apps/wbs/fe-01/src/components/wbs/project-page.tsx` — slice 2

`patches/11.diff`

### 7.12 `apps/wbs/fe-01/src/components/wbs/gantt-detail.test.tsx` — slice 3, **new file**

`patches/12.diff`

### 7.13 `apps/wbs/fe-01/src/components/wbs/gantt-detail.ts` — slice 3

`patches/13.diff`

### 7.14 `spec.md` — slice 4, the scenario for the layout handle

`patches/14.diff`

### 7.15 `apps/wbs/fe-01/src/components/wbs/remembered-layout.model.test.ts` — slice 4, **new file**

`patches/15.diff`

### 7.16 `apps/wbs/fe-01/src/lib/remembered.ts` — slice 4, the call-time handle

`rememberedText` is removed with the composition import: it has no caller (section 4.1).

`patches/16.diff`

### 7.17 `apps/wbs/fe-01/src/components/wbs/remembered-layout.ts` — slice 4

`patches/17.diff`

### 7.18 `use-column-set.ts`, `use-plan-filter.ts`, `use-plan-layout.tsx` — slice 4, read `.value`

`patches/18.diff`

### 7.19 The three deletions — slice 5

`patches/19.diff`

### 7.20 `apps/wbs/fe-01/vitest.node-suites.ts` — slice 5

`patches/20.diff`

### 7.21 The preferences module's `README.md` and `contract.ts` — slice 5

`patches/21.diff`

### 7.22 `openspec/changes/adopt-frontend-lifetimes/tasks.md` — slice 5

`<observed-date>` is replaced by slice 5 step 3, by observation.

`patches/22.diff`

## 8. Proofs

Every fault below was injected for real in the planner's rehearsal clone on 2026-09-24, slice by slice,
each on that slice's own committed tree: its named check watched failing, the file restored from a
`cp`-taken copy and `cmp`-verified byte-identical before the next fault. The executor repeats each one
and writes the adjacent `Proof:` comment **only after observing its own failure**, dated with its own
observed date (`date -u +%F`) — never 2026-09-24, never before the observation. Each slice runs **all**
of its faults first and writes its comments afterwards, so every fault patch below still applies: they
were extracted and `git apply --check`ed against the post-slice files (section 9.1).

Select the slice and run its test filters before injecting faults. The check writes the verified records to `$TMPDIR/proofs.txt`.

```sh
packet=docs/superpowers/plans/2026-09-21-batch-6/050-7-f2-delivery-call-sites.md
section=8.1 # this slice's subsection: 8.1 for slice 1 … 8.5 for slice 5
python3 docs/superpowers/plans/checks/select-proof-tests.py "$packet" "$section"
```

**Then every fault, in order**, with the README's patch form — save the passing bytes, inject, write
the patch, run the named test, restore, compare, and only then assert; then rerun it green:

```sh
set -euo pipefail
while IFS= read -r id && IFS= read -r file && IFS= read -r suite && IFS= read -r title; do
  config=""
  if [ "$suite" = src/test-tiers.test.ts ]; then config="--config vitest.node.config.ts"; fi
  test -f "$file"
  cp "$file" "$TMPDIR/$id.passing"
  git apply --check "$TMPDIR/mutations/$id.diff" < /dev/null
  git apply "$TMPDIR/mutations/$id.diff" < /dev/null
  if diff -u "$TMPDIR/$id.passing" "$file" > "$TMPDIR/evidence/$id.patch"
  then echo "$id: nothing was injected" >&2; exit 1; else test $? -eq 1; fi
  # shellcheck disable=SC2086
  if (cd apps/wbs/fe-01 && TZ=UTC bunx vitest run $config "$suite" -t "$title") \
    > "$TMPDIR/evidence/$id.log" 2>&1 < /dev/null
  then status=0; else status=$?; fi
  echo "status=$status" >> "$TMPDIR/evidence/$id.log"
  cp "$TMPDIR/$id.passing" "$file"
  cmp "$file" "$TMPDIR/$id.passing"
  test "$status" -eq 1
  # shellcheck disable=SC2086
  if (cd apps/wbs/fe-01 && TZ=UTC bunx vitest run $config "$suite" -t "$title") \
    > "$TMPDIR/evidence/$id.green.log" 2>&1 < /dev/null
  then status=0; else status=$?; fi
  test "$status" -eq 0
  printf '%s | %s\n' "$id" "$(grep -E '^ +Tests ' "$TMPDIR/evidence/$id.log")"
done < "$TMPDIR/proofs.txt"
```

Expected: one line per fault with the `Tests …` line its table gives, and exit 0. The loop stops at
the first fault whose named test passes (`test "$status" -eq 1`), **after** that file has been
restored and compared — then preamble rule 20 applies: re-read the table, redo that fault once by
hand, and stop if it still passes. Every command inside reads `/dev/null`, so nothing it runs can
consume the records the loop is reading. Extra failing tests are recorded, not a stop.

**The comment** names the injected fault and the observed failure, as a `//` line comment directly
above the line the table names, for example:

```ts
// Proof: on <observed date>, answering `persists: true` here failed `opens on the first section
// and remembers nothing when no runtime is live` on `expected { value: 'teams', persists: true }`.
```

Two faults that share a site share one comment block, one sentence each.

### 8.1 Slice 1 — the reader (`src/runtime/application-services-context.tsx`)

The records for `$TMPDIR/proofs.txt`:

```text
r1
apps/wbs/fe-01/src/runtime/application-services-context.tsx
src/runtime/application-services-context.test.tsx
answers withdrawn the instant a retirement is accepted, while the render still says live
r2
apps/wbs/fe-01/src/runtime/application-services-context.tsx
src/runtime/application-services-context.test.tsx
keeps its identity across renders of the same provider
r3
apps/wbs/fe-01/src/runtime/application-services-context.tsx
src/runtime/application-services-context.test.tsx
refuses to read below no provider, naming itself
```

Suite: `src/runtime/application-services-context.test.tsx`. Every fault rehearsed as
`Tests 1 failed | 15 skipped (16)`, exit 1.

| Id   | Fault                                                                  | `-t` title                                                                                 | Observed                                                                           | Comment above                                                                       |
| ---- | ---------------------------------------------------------------------- | ------------------------------------------------------------------------------------------ | ---------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------- |
| `r1` | the reader answers the state its render saw                            | `answers withdrawn the instant a retirement is accepted, while the render still says live` | `expected { Object (status, remembered) } to deeply equal { status: 'withdrawn' }` | `return useCallback(() => applicationServicesStateFor(slot), [slot]);`              |
| `r2` | the reader is a new function every render                              | `keeps its identity across renders of the same provider`                                   | `expected [Function] to be [Function]`                                             | the same line as `r1`                                                               |
| `r3` | below no provider it falls back to the page's slot instead of throwing | `refuses to read below no provider, naming itself`                                         | `expected null to be 'useApplicationServicesReader must be …'`                     | `if (slot === null) {` **inside `useApplicationServicesReader`** (the file has two) |

#### Proof r1 — the render's state instead of the instant's

`mutations/r1.diff`

#### Proof r2 — no stable identity

`mutations/r2.diff`

#### Proof r3 — a fallback instead of the wiring refusal

`mutations/r3.diff`

### 8.2 Slice 2 — the modal and the page

The records for `$TMPDIR/proofs.txt`:

```text
m1
apps/wbs/fe-01/src/components/wbs/project-settings-modal.tsx
src/components/wbs/project-settings-modal.test.tsx
opens on the first section and remembers nothing when no runtime is live
m2
apps/wbs/fe-01/src/components/wbs/project-settings-modal.tsx
src/components/wbs/project-settings-modal.test.tsx
stops remembering once its runtime is withdrawn, and never throws
m3
apps/wbs/fe-01/src/components/wbs/project-settings-modal.tsx
src/components/wbs/project-settings-modal.test.tsx
writes a section chosen after a replacement into the replacement, from a modal opened before it
m4
apps/wbs/fe-01/src/components/wbs/project-settings-modal.tsx
src/components/wbs/project-settings-modal.test.tsx
lets a store’s own write failure through by identity, showing no section it could not keep
m5
apps/wbs/fe-01/src/components/wbs/project-settings-modal.tsx
src/components/wbs/project-settings-modal.test.tsx
lets a store’s own write failure through by identity, showing no section it could not keep
m6
apps/wbs/fe-01/src/components/wbs/project-settings-modal.tsx
src/components/wbs/project-settings-modal.test.tsx
reopens on a replacement runtime’s own remembered section
p1
apps/wbs/fe-01/src/components/wbs/project-page.tsx
src/components/wbs/project-page.test.tsx
restores nothing and remembers nothing when no runtime is live
p2
apps/wbs/fe-01/src/components/wbs/project-page.tsx
src/components/wbs/project-page.test.tsx
stops remembering once its runtime is withdrawn, and never throws
p3
apps/wbs/fe-01/src/components/wbs/project-page.tsx
src/components/wbs/project-page.test.tsx
restores the replacement runtime’s own project when a list load lands after a replacement
p4
apps/wbs/fe-01/src/components/wbs/project-page.tsx
src/components/wbs/project-page.test.tsx
writes a project chosen after a replacement into the replacement, from a page drawn before it
p5
apps/wbs/fe-01/src/components/wbs/project-page.tsx
src/components/wbs/project-page.test.tsx
lets a store’s own write failure through by identity, selecting nothing it could not keep
p6
apps/wbs/fe-01/src/components/wbs/project-page.tsx
src/components/wbs/project-page.test.tsx
lets a store’s own write failure through by identity, selecting nothing it could not keep
```

Modal faults in `src/components/wbs/project-settings-modal.tsx`, suite
`src/components/wbs/project-settings-modal.test.tsx`, each rehearsed `Tests 1 failed | 19 skipped (20)`.
Page faults in `src/components/wbs/project-page.tsx`, suite `src/components/wbs/project-page.test.tsx`,
each rehearsed `Tests 1 failed | 71 skipped (72)`. All exit 1.

| Id   | Fault                                                          | `-t` title                                                                                        | Observed                                                                                                                                      | Comment above                                                                       |
| ---- | -------------------------------------------------------------- | ------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------- |
| `m1` | no runtime, yet the read claims `persists: true`               | `opens on the first section and remembers nothing when no runtime is live`                        | `expected { value: 'teams', persists: true } to deeply equal { value: 'teams', persists: false }`                                             | `if (services.status !== 'live') return { value: FIRST_SECTION, persists: false };` |
| `m2` | no runtime, yet the write answers `true`                       | `stops remembering once its runtime is withdrawn, and never throws`                               | `expected true to be false`                                                                                                                   | `if (services.status !== 'live') return false;` in `rememberSettingsSection`        |
| `m3` | `show` uses the runtime read at render, not at the click       | `writes a section chosen after a replacement into the replacement, from a modal opened before it` | `toHaveAttribute("aria-selected", "true")`, with `PreferenceStoreLifecycleError: the preferences store was revoked with its runtime` reported | `rememberSettingsSection(readServices(), projectId, section);` in `show`            |
| `m4` | `show` shows the section before writing it                     | `lets a store’s own write failure through by identity, showing no section it could not keep`      | `toHaveAttribute("aria-selected", "true")` — Priorities shown although the write failed                                                       | the same line as `m3`                                                               |
| `m5` | `show` swallows the write's failure                            | the same title as `m4`                                                                            | `expected [] to have a length of 1 but got +0`                                                                                                | the same line as `m3`                                                               |
| `m6` | opening shows the first section instead of reading the runtime | `reopens on a replacement runtime’s own remembered section`                                       | `toHaveAttribute("aria-selected", "true")`                                                                                                    | `setShown(rememberedSettingsSection(readServices(), projectId).value);`             |
| `p1` | no runtime, yet the read claims `persists: true`               | `restores nothing and remembers nothing when no runtime is live`                                  | `expected { value: null, persists: true } to deeply equal { value: null, persists: false }`                                                   | `if (services.status !== 'live') return { value: null, persists: false };`          |
| `p2` | no runtime, yet the write answers `true`                       | `stops remembering once its runtime is withdrawn, and never throws`                               | `expected true to be false`                                                                                                                   | `if (services.status !== 'live') return false;` in `rememberLastProject`            |
| `p3` | the list load reads the runtime once, at mount                 | `restores the replacement runtime’s own project when a list load lands after a replacement`       | `PreferenceStoreLifecycleError: the preferences store was revoked with its runtime`                                                           | `const services = readServices();` in `installProjects`                             |
| `p4` | `choose` uses the runtime read at render, not at the click     | `writes a project chosen after a replacement into the replacement, from a page drawn before it`   | `expected '' to be 'Paint the fence'`, with the revoked refusal reported                                                                      | `rememberLastProject(readServices(), id);` in `choose`                              |
| `p5` | `choose` selects before writing                                | `lets a store’s own write failure through by identity, selecting nothing it could not keep`       | `expected <button …(3)></button> to be null` — a project selected although the write failed                                                   | the same line as `p4`                                                               |
| `p6` | `choose` swallows the write's failure                          | the same title as `p5`                                                                            | `expected [] to have a length of 1 but got +0`                                                                                                | the same line as `p4`                                                               |

Twelve faults, twelve distinct checks: per site, the not-live branch of the read and of the write, the
instant each handler resolves the runtime, the write-before-state order, and the refusal to swallow.
`m4`/`m5` and `p5`/`p6` share a named test because the two halves of invariant E4 (propagate by
identity; show nothing unkept) are one example; each has its own fault, so neither hides the other.

#### Proof m1 — a silent default on read

`mutations/m1.diff`

#### Proof m2 — a write that claims to have persisted

`mutations/m2.diff`

#### Proof m3 — the section written into the runtime of the render

`mutations/m3.diff`

#### Proof m4 — shown before written

`mutations/m4.diff`

#### Proof m5 — the failure swallowed

`mutations/m5.diff`

#### Proof m6 — opening reads nothing

`mutations/m6.diff`

#### Proof p1 — a silent default on read

`mutations/p1.diff`

#### Proof p2 — a write that claims to have persisted

`mutations/p2.diff`

#### Proof p3 — the list load bound to the runtime of the mount

`mutations/p3.diff`

#### Proof p4 — the project written into the runtime of the render

`mutations/p4.diff`

#### Proof p5 — selected before written

`mutations/p5.diff`

#### Proof p6 — the failure swallowed

`mutations/p6.diff`

### 8.3 Slice 3 — the detail switch (`src/components/wbs/gantt-detail.ts`)

The records for `$TMPDIR/proofs.txt`:

```text
g1
apps/wbs/fe-01/src/components/wbs/gantt-detail.ts
src/components/wbs/gantt-detail.test.tsx
opens on the never-said default and remembers nothing when no runtime is live
g2
apps/wbs/fe-01/src/components/wbs/gantt-detail.ts
src/components/wbs/gantt-detail.test.tsx
returns to the never-said default and stops remembering once withdrawn, without waiting for disposal
g3
apps/wbs/fe-01/src/components/wbs/gantt-detail.ts
src/components/wbs/gantt-detail.test.tsx
adopts a replacement runtime’s own remembered answer, and drops what it refuses
g4
apps/wbs/fe-01/src/components/wbs/gantt-detail.ts
src/components/wbs/gantt-detail.test.tsx
does not let a superseded ask change the marks or any store
g5
apps/wbs/fe-01/src/components/wbs/gantt-detail.ts
src/components/wbs/gantt-detail.test.tsx
lets a store’s own write failure through by identity, showing nothing it could not keep
g6
apps/wbs/fe-01/src/components/wbs/gantt-detail.ts
src/components/wbs/gantt-detail.test.tsx
lets a store’s own write failure through by identity, showing nothing it could not keep
g7
apps/wbs/fe-01/src/components/wbs/gantt-detail.ts
src/components/wbs/gantt-detail.test.tsx
settles on the withdrawn state, without throwing, when retired between its render and its effect
g8
apps/wbs/fe-01/src/components/wbs/gantt-detail.ts
src/components/wbs/gantt-detail.test.tsx
changes the marks and remembers nothing when asked between a withdrawal and the next render
```

Suite: `src/components/wbs/gantt-detail.test.tsx`. Every fault rehearsed as
`Tests 1 failed | 6 skipped (7)`, exit 1.

| Id   | Fault                                                                           | `-t` title                                                                                             | Observed                                                                       | Comment above                                                               |
| ---- | ------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------ | ------------------------------------------------------------------------------ | --------------------------------------------------------------------------- |
| `g1` | `ask` with nothing live reports `persists: true`                                | `opens on the never-said default and remembers nothing when no runtime is live`                        | `expected true to be false`                                                    | `setPersists(false);` in `ask`'s `live === null` branch                     |
| `g2` | the resync effect's not-live branch no longer resets                            | `returns to the never-said default and stops remembering once withdrawn, without waiting for disposal` | `expected false to be true`                                                    | `if (now.status !== 'live') {` in the resync effect                         |
| `g3` | the resync effect drops keys without adopting the answer                        | `adopts a replacement runtime’s own remembered answer, and drops what it refuses`                      | `expected false to be true`                                                    | `setShown(rememberedDetail(now.remembered, hasEdges.current));`             |
| `g4` | the superseded guard deleted                                                    | `does not let a superseded ask change the marks or any store`                                          | `expected false to be true`                                                    | `if (live !== null && live !== rendered) return;`                           |
| `g5` | `ask` shows before writing                                                      | `lets a store’s own write failure through by identity, showing nothing it could not keep`              | `expected true to be false`                                                    | `live.ganttDetail.write(next);`, after the existing `Proof:` block above it |
| `g6` | `ask` swallows the write's failure                                              | the same title as `g5`                                                                                 | `expected null to be Error: write denied`                                      | the same line as `g5`                                                       |
| `g7` | the resync effect reads the render's runtime instead of the one live now        | `settles on the withdrawn state, without throwing, when retired between its render and its effect`     | `expected PreferenceStoreLifecycleError: the page w… { kind: '…' } to be null` | `const now = readServices();` **in the resync effect** (the file has two)   |
| `g8` | a runtime withdrawn since the render counts as superseded (`live !== rendered`) | `changes the marks and remembers nothing when asked between a withdrawal and the next render`          | `expected true to be false`                                                    | the same line as `g4`                                                       |

Eight faults, eight checks: `ask`'s three branches (nothing live, superseded, live) and its order and
refusal to swallow; the effect's two branches and the instant it reads. `g4` and `g8` both edit the
superseded guard, in opposite directions — `g4` removes it, `g8` widens it to swallow a withdrawal — and
fail different tests.

#### Proof g1 — `persists` claimed with nothing live

`mutations/g1.diff`

#### Proof g2 — no reset on withdrawal

`mutations/g2.diff`

#### Proof g3 — the replacement's answer not adopted

`mutations/g3.diff`

#### Proof g4 — the superseded guard removed

`mutations/g4.diff`

#### Proof g5 — shown before written

`mutations/g5.diff`

#### Proof g6 — the failure swallowed

`mutations/g6.diff`

#### Proof g7 — the effect reads the render's runtime

`mutations/g7.diff`

#### Proof g8 — a withdrawal mistaken for a supersession

`mutations/g8.diff`

### 8.4 Slice 4 — the layout handle, the model test's accounting, and the fixture

The records for `$TMPDIR/proofs.txt`:

```text
ha
apps/wbs/fe-01/src/lib/remembered.ts
src/components/wbs/remembered-layout.model.test.ts
answers and stores exactly what the model says, under generated interleavings
hb
apps/wbs/fe-01/src/lib/remembered.ts
src/components/wbs/remembered-layout.model.test.ts
answers and stores exactly what the model says, under generated interleavings
hc
apps/wbs/fe-01/src/lib/remembered.ts
src/components/wbs/remembered-layout.model.test.ts
answers and stores exactly what the model says, under generated interleavings
hd
apps/wbs/fe-01/src/lib/remembered.ts
src/components/wbs/remembered-layout.model.test.ts
answers and stores exactly what the model says, under generated interleavings
he
apps/wbs/fe-01/src/lib/remembered.ts
src/components/wbs/remembered-layout.model.test.ts
answers and stores exactly what the model says, under generated interleavings
hh
apps/wbs/fe-01/src/lib/remembered.ts
src/components/wbs/remembered-layout.model.test.ts
answers and stores exactly what the model says, under generated interleavings
hf
apps/wbs/fe-01/src/components/wbs/remembered-layout.model.test.ts
src/components/wbs/remembered-layout.model.test.ts
answers and stores exactly what the model says, under generated interleavings
hg
apps/wbs/fe-01/src/components/wbs/remembered-layout.model.test.ts
src/components/wbs/remembered-layout.model.test.ts
answers and stores exactly what the model says, under generated interleavings
fx
apps/wbs/fe-01/src/testing/live-application.tsx
src/components/wbs/plan-layout.test.tsx
lays a remembered width out over the one it would have resolved
```

The model faults run `src/components/wbs/remembered-layout.model.test.ts` with its one title,
`answers and stores exactly what the model says, under generated interleavings`; each rehearsed
`Tests 1 failed (1)`, exit 1, under fast-check 4.9.0, seed `20260924`, `numRuns: 300`,
`maxCommands: 12`. "Run" is fast-check's own `Property failed after N tests`. The shrunk counterexamples
are pasted verbatim; `⏎` marks the newline fast-check prints inside its scheduler template literal.

| Id   | Fault in `src/lib/remembered.ts`                         | Run | Shrunk counterexample                                                                                                                                              | Assertion message                                                                                                                                    | Comment above                                                                   |
| ---- | -------------------------------------------------------- | --- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ---------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------- |
| `ha` | the runtime resolved **once**, when the handle is built  | 8   | ``[schedulerFor()`⏎-> [task${1}] promise::dispose A resolved`,replace(A, settles),write(outline) /*replayPath="O:B"*/]``, shrunk 4 times                           | `write(outline): what the handle answered: expected false to deeply equal true`                                                                      | `const storeNow = (): Remembered<T> \| null => {`                               |
| `hb` | the **last live** store kept for when nothing is live    | 13  | ``[schedulerFor()`⏎-> [task${1}] promise::dispose A resolved`,replace(A, settles),read,retire,read /*replayPath="CCABH:V"*/]``, shrunk 2 times                     | `read: what the handle answered: expected PreferenceStoreLifecycleError: the page w… { kind: '…' } to deeply equal { value: null, persists: false }` | the same line as `ha`                                                           |
| `hc` | a read with nothing live claims `persists: true`         | 2   | ``[schedulerFor()`⏎`,read /*replayPath="CBA:F"*/]``, shrunk 1 time                                                                                                 | `read: what the handle answered: expected { value: null, persists: true } to deeply equal { value: null, persists: false }`                          | `if (store === null) return { value: null, persists: false };`                  |
| `hd` | `readAndDrop` → `read`: a refused value is never dropped | 106 | ``[schedulerFor()`⏎-> [task${1}] promise::dispose B resolved`,tamper(B, 7),accessWhileAcquiring(B, write(outline)),read /*replayPath="AFCF:K"*/]``, shrunk 2 times | `stored bytes in B: expected '7' to be undefined`                                                                                                    | `return { value: store.readAndDrop(), persists: true };`                        |
| `he` | `write` swallows the store's own failure                 | 18  | ``[schedulerFor()`⏎-> [task${1}] promise::dispose denied resolved`,replace(denied, settles),write(outline) /*replayPath="BGB:F"*/]``, shrunk 1 time                | `write(outline): an ordinary storage failure did not propagate unchanged: expected false to be Error: write denied`                                  | `store.write(value);` in `write`                                                |
| `hh` | a write with nothing live answers `true`                 | 2   | ``[schedulerFor()`⏎-> [task${1}] promise::dispose A resolved`,accessWhileAcquiring(A, write(outline)) /*replayPath="ADB:F"*/]``, shrunk 2 times                    | `write(outline) while acquiring: what the handle answered: expected true to deeply equal false`                                                      | `if (store === null) return false;` **in `write`** (`forget` has the same line) |

Two faults sabotage the **model test's own accounting**, in `remembered-layout.model.test.ts` itself —
the two ways f1's earlier revision manufactured a green run:

| Id   | Fault in the model test                                                                                                                                | Run | Shrunk counterexample                                                                                                                       | Observed failure                                                                                                                                                                                                                                              | Comment beside                                                               |
| ---- | ------------------------------------------------------------------------------------------------------------------------------------------------------ | --- | ------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------- |
| `hf` | an ordinary error where the budget expiry belongs: `acquireOver`'s `await hanging.close(options)` → `throw new Error('unexpected cleanup corruption')` | 2   | ``[schedulerFor()`⏎-> [task${1}] promise::dispose A resolved`,replace(A, never),replace(A, settles) /*replayPath="L:B"*/]``, shrunk 3 times | `Error: the property failed and its teardown refused: … unexpected cleanup corruption`, caused by `AssertionError: replace(A): the disposal did not expire the way the slot's budget expires; it failed some other way: Error: unexpected cleanup corruption` | `refusal instanceof DiBagCloseCancelledError &&` in `isDisposalExpiry`       |
| `hg` | an unrelated teardown failure: `giveEverythingBack`'s final retirement rejects                                                                         | 1   | ``[schedulerFor()`⏎`, /*replayPath=":"*/]`` — the empty command list, shrunk 0 times: teardown runs even when no command did                | `Error: teardown refused: Error: teardown retire refused during teardown with: Error: unrelated teardown failure`                                                                                                                                             | `if (world.verifiedRefusals.has(refusal)) continue;` in `giveEverythingBack` |

And one sabotages the **fixture**, proving that the layout suites' stored-byte assertions really go
through the runtime it publishes — with no runtime, nothing falls back to a module-load store:

| Id   | Fault in `src/testing/live-application.tsx` | Suite and `-t` title                                                                                          | Observed                                                             | Comment above                                               |
| ---- | ------------------------------------------- | ------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------- | ----------------------------------------------------------- |
| `fx` | `beforeEach` publishes no runtime           | `src/components/wbs/plan-layout.test.tsx` › `lays a remembered width out over the one it would have resolved` | `expected '68px' to be '240px'`, `Tests 1 failed \| 77 skipped (78)` | `await applicationSlot.replace(acquireApplicationRuntime);` |

The model test's coverage assertions are the other half of the proof. Green, they establish that the
pinned run executed all seven command kinds and reached a dropped refusal, a write into the refusing
store, a budget expiry, an access with nothing live and an access after a replacement.

#### Proof ha — resolved once

`mutations/ha.diff`

#### Proof hb — the last live store kept

`mutations/hb.diff`

#### Proof hc — a silent default on read

`mutations/hc.diff`

#### Proof hd — nothing dropped

`mutations/hd.diff`

#### Proof he — the failure swallowed

`mutations/he.diff`

#### Proof hh — a write that claims to have persisted

`mutations/hh.diff`

#### Proof hf — an ordinary error counted as an expiry

`mutations/hf.diff`

#### Proof hg — an unrelated teardown failure

`mutations/hg.diff`

#### Proof fx — no runtime published

`mutations/fx.diff`

### 8.5 Slice 5 — the node tier list (`vitest.node-suites.ts`)

The records for `$TMPDIR/proofs.txt`:

```text
n1
apps/wbs/fe-01/vitest.node-suites.ts
src/test-tiers.test.ts
names files that exist
```

| Id   | Fault                          | Suite and `-t` title                                              | Observed                                                                                                                                                                            | Comment above                               |
| ---- | ------------------------------ | ----------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------- |
| `n1` | the deleted suite listed again | `src/test-tiers.test.ts` (node config) › `names files that exist` | `src/modules/preferences/composition.test.ts: expected [Function] to not throw an error but 'Error: ENOENT: no such file or direct…' was thrown`, `Tests 1 failed \| 4 skipped (5)` | `'src/modules/preferences/module.test.ts',` |

Slice 5's red checkpoint already watched the same check fail for the real reason; this fault re-observes
it after the fix, so the comment names a watched failure either way.

#### Proof n1 — a deleted suite still listed

`mutations/n1.diff`

## 9. Verification

### 9.1 Every fenced diff applies, extracted from this document, in slice order

The original rehearsal read diff fences from the packet. This replay reads the same fixture bytes.
Apply the code patches in slice order, then check every fault patch against the resulting tree.
The script below checks both; it was run after the final Prettier `--check` of this document.

```sh
set -euo pipefail
packet=docs/superpowers/plans/2026-09-21-batch-6/050-7-f2-delivery-call-sites.md
work=$(mktemp -d "${TMPDIR:?}/extract-XXXXXX")
mkdir -p "$work/patches" "$work/mutations" "$work/tree"
bash "$(dirname -- "$packet")/read-frontend-plan-patches.sh" "$packet" "$work" patches
count=$(find "$work/patches" -name '*.diff' | wc -l)
echo "extracted=$count"
test "$count" -eq 22
bash "$(dirname -- "$packet")/read-frontend-plan-patches.sh" "$packet" "$work" mutations
count=$(find "$work/mutations" -name '*.diff' | wc -l)
echo "fault-patches=$count"
test "$count" -eq 33
# A real repository holding exactly the base tree, so --check has something to check against.
git archive bff2b0af | tar -x -C "$work/tree"
git -C "$work/tree" init -q
git -C "$work/tree" add -A
git -C "$work/tree" -c user.email=x@example.invalid -c user.name=x commit -qm base
# --check and apply are SEPARATE commands: joined with && under set -e, a failed
# check does not stop the shell and a later iteration can still reach the end.
for p in "$work"/patches/*.diff; do
  git -C "$work/tree" apply --check "$p"
  git -C "$work/tree" apply "$p"
done
echo "all 22 applied"
for m in "$work"/mutations/*.diff; do
  git -C "$work/tree" apply --check "$m"
done
echo "all 33 fault patches check against the result"
git -C "$work/tree" status --porcelain --untracked-files=all | wc -l
```

Observed on 2026-09-24, after the final Prettier `--check`:

```
extracted=22
fault-patches=33
all 22 applied
all 33 fault patches check against the result
42
```

`git apply --check` prints nothing on success, which is why the script's own `echo` lines are the
evidence and why both counts are asserted rather than printed: a run that extracted twenty-one patches
would otherwise apply twenty-one and still say it had applied them all. Prettier removes the single
space `git diff` writes on a blank context line inside these fences; `git apply` reads the empty line as
a blank context line, and the run above extracted every patch from the formatted document, so that is
exactly what it exercised. The last line is the number of
paths the twenty-two patches change against the base: twenty-five in slice 1 (every owned path but
`verify.md`, which the executor writes), three more in slice 2 (its spec and its two test files are
already counted), two in slice 3, five in slice 4 (the spec and `lib/remembered.ts` already counted) and
seven in slice 5.

**That success line is unreachable when a check fails, and that was rehearsed:** one patch's context
line was rewritten to text the file does not contain, and both loop forms were run on the same tree.

| Loop form                                                                | Observed on 2026-09-24                                                                                                                                   |
| ------------------------------------------------------------------------ | -------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `git apply --check "$p" && git apply "$p"`                               | printed `error: patch failed: apps/wbs/fe-01/src/components/wbs/project-settings-modal.tsx:9`, then `all 22 applied`, and **exited 0** — a false success |
| `git apply --check "$p"` then `git apply "$p"` on separate lines (above) | printed the same `error:` lines, **no** success line, and **exited 1**                                                                                   |

On the rehearsal base `bff2b0af` the applied tree was compared file by file with the rehearsal clone's
final commit: every path byte-identical apart from `verify.md` (the executor writes its entries) and
the one `<observed-date>` in `tasks.md` (slice 5 step 3 replaces it). On the real dispatch base
`a77c41e5` the same script, with `git archive a77c41e5`, also applies all twenty-two patches and checks
all thirty-three fault patches (42 paths), and the strict OpenSpec block on the result reports
`{"items":114,"passed":114,"failed":0}`; there `spec.md` and `tasks.md` differ from the rehearsal clone
by exactly what `a77c41e5` itself changed in them, and every other one of the 42 paths is unchanged
between the two bases. Every **intermediate** tree typechecks — rehearsed after
each slice's last patch, `wbs-fe-01:typecheck` exit 0 five times — and exactly four trees do not: the
red checkpoints of slices 1 to 4, each after that slice's contract and test patches and before its
implementation (section 6 gives each one's diagnostics). Slice 5's red tree typechecks by design.
A red is rebuilt only from the base plus that slice's prefix of patches, never by reverse-applying
patches on a later tree: reverting 7.13 or 7.16 on the final tree fails collection with
`Failed to resolve import "@/modules/preferences/composition"`, because slice 5 deleted it.

The `Proof:` comments each slice adds afterwards land only in files no later patch touches
(`application-services-context.tsx`; the modal and the page; `gantt-detail.ts`; `lib/remembered.ts`,
the model test and the fixture; `vitest.node-suites.ts` inside its own slice after its patch), so the
comments never break a later slice's patch.

### 9.2 The strict OpenSpec block, reproduced

```sh
set -euo pipefail
mkdir -p "$TMPDIR/evidence"
report=$(mktemp "$TMPDIR/evidence/openspec-validation.XXXXXX.json")
bash docs/superpowers/plans/checks/validate-openspec.sh "$report"
```

The rehearsal command guard refused `rm -f`.
Rehearsed before and after every slice: `{"items":114,"passed":114,"failed":0}` each time — the new
requirement and its three scenarios live in a document that already counted as one item.

### 9.3 Commands actually run, and what each reported

All on 2026-09-24, by this packet's author, in a rehearsal clone cut at `bff2b0af` where each slice was
applied from these very patches and then committed **with the hooks on** (lefthook's `lint`, `format`,
`plaintext-secrets` and `tool-wiki` passed for all five), not inside an executor sandbox. The new
requirement's wording was tightened after that rehearsal (its first scenario now says "any access it
makes"); each of its three stages was validated again with the strict block — 114 · 114 · 0 each time —
Prettier-checked, and committed to the same clone with the hooks on.

| Check                                              | Slice 1                                | Slice 2                             | Slice 3                                          | Slice 4                                    | Slice 5                                   |
| -------------------------------------------------- | -------------------------------------- | ----------------------------------- | ------------------------------------------------ | ------------------------------------------ | ----------------------------------------- |
| step-0 preferences / sandbox                       | 6·41 / 46·675                          | 6·41 / 46·675                       | 6·41 / 46·675                                    | 6·41 / 46·675                              | 6·41 / 46·675                             |
| slice baselines                                    | adopted 20·1204; zoned 2·3; context 12 | modal 15; page 67; router 5         | gantt-panel 242; zoned 2·3                       | layout 4·218                               | —                                         |
| red typecheck                                      | exit 1, `Found 1 error`                | exit 1, `Found 5 errors in 2 files` | exit 1, `Found 9 errors`                         | exit 1, `Found 2 errors`                   | **exit 0**                                |
| red Vitest                                         | `4 failed \| 12 passed (16)`           | `11 failed \| 81 passed (92)`       | `7 failed (7)`                                   | `1 failed (1)`, run 2                      | sandbox `3 failed \| 671 passed (674)`    |
| green focused                                      | context 16; adopted 1204; zoned 3      | 92; router 5; adopted 1214          | detail 7; gantt-panel 242; zoned 3; adopted 1214 | model 1; layout 218; adopted 1214; zoned 3 | sandbox 45·674; preferences 4·39; tiers 5 |
| typecheck / lint                                   | 0 / 0                                  | 0 / 0                               | 0 / 0                                            | 0 / 0                                      | 0 / 0; `format:check --all` 0             |
| faults observed failing, restored, `cmp`-identical | 3 of 3                                 | 12 of 12                            | 8 of 8                                           | 9 of 9                                     | 1 of 1                                    |
| strict OpenSpec after                              | 114 · 114 · 0                          | 114 · 114 · 0                       | 114 · 114 · 0                                    | 114 · 114 · 0                              | 114 · 114 · 0                             |

(`6·41` is 6 files, 41 tests.) Every proof filter was also run on its slice's green tree first and
matched exactly one test — thirty-three faults over twenty-three distinct titles.

The thirty-three faults were then run a **second** time through this document's own section 8 blocks —
step 0b's extraction, the records extracted per subsection, the filter check and the fault loop, all
copied out of the formatted packet — in the same clone at its last commit: every filter `1 matched`,
every fault `status=1` with its table's `Tests` line, every restore `cmp`-identical, every green rerun
`status=0`, the working tree clean afterwards, 4 min 42 s in all. The eight model counterexamples came
out byte-identical to the first run.

### 9.4 Planner-only, with the expected relative delta

The sandbox cannot run these: three tests in two files spawn `bun` from Node, there is no browser, a
build writes outside the attempt's lane, and devsync writes Git objects.

| Check                                                                                                                                                                                                       | Expected, relative to the base                                                                                                                                                                                                | Planner's own rehearsal                                                                                                         |
| ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------- |
| `NX_DAEMON=false env -u CLAUDECODE -u CLAUDE_CODE_ENTRYPOINT bunx nx run wbs-fe-01:test:unit`                                                                                                               | slices 1–4 unchanged; slice 5 **− 1 file, − 1 test** (`composition.test.ts`)                                                                                                                                                  | base 48 files, 698 tests; after all five 47 files, 697 tests, exit 0 — on the rehearsal clone's slice-5 commit                  |
| `NX_DAEMON=false env -u CLAUDECODE -u CLAUDE_CODE_ENTRYPOINT bunx nx run wbs-fe-01:test`                                                                                                                    | UTC: slice 1 **+ 4** tests; slice 2 **+ 10**; slice 3 **+ 1 file, + 7**; slice 4 **+ 1 file, + 1**; slice 5 **− 2 files, − 2**. Net 0 files, **+ 20** tests. Auckland zoned unchanged                                         | base UTC 132 files, 3008 tests, zoned 2 · 3; after all five UTC 132 files, 3028 tests; zoned 2 · 3; exit 0 — on the same commit |
| `NX_DAEMON=false bunx nx run wbs-fe-01:build`                                                                                                                                                               | exit 0 after each slice                                                                                                                                                                                                       | exit 0 on the same commit, `✓ built in 852ms`                                                                                   |
| `NX_DAEMON=false env -u CLAUDECODE -u AGENT bunx nx run tool-devsync:test --skip-nx-cache`, with the slice staged                                                                                           | unchanged; no project target, no module README index, and the new files are a test fixture and three test files                                                                                                               | 366 tests, 0 failures, exit 0 both on the base and on the same commit                                                           |
| `CI=1 E2E_PORT_SHIFT=<a multiple of 300 clear of every live run, checked with ss -ltn> NX_DAEMON=false env -u CLAUDECODE -u CLAUDE_CODE_ENTRYPOINT -u AGENT bunx nx run wbs-fe-01:e2e -- <spec>`, per slice | exit 0, unchanged — slice 2: `e2e/project-settings.spec.ts` and `e2e/project-picker.spec.ts`; slice 3: `e2e/gantt-detail.spec.ts`; slice 4: `e2e/layout.spec.ts`; slices 1 and 5 touch no production behaviour a browser sees | **Pending planner verification.** Not run in this rehearsal. The executor never launches a browser.                             |
| the same target **unfiltered**, on its own shift, on the final integration commit                                                                                                                           | exit 0. The batch README's "Integration verification" requires the whole frontend browser suite once a frontend change lands; it overrides any narrower wording here                                                          | **Pending planner verification.** Not run, not waived.                                                                          |
| `bin/h2puni-gate.sh <sha>`                                                                                                                                                                                  | exit 0 on the shared build host                                                                                                                                                                                               | **Not run**; reported as pending, never as passed.                                                                              |

`env -u CLAUDECODE -u CLAUDE_CODE_ENTRYPOINT` is not decoration: `CLAUDECODE=1` changes Bun's test
output and fails thirteen unrelated tests in this repository.

### 9.5 What none of this proves

- No browser ran. The Chromium checks are the planner's and are pending, not waived.
- The model test drives the Mermaid key; the per-project layout keys share `remembered()` and are
  exercised only through the existing `WbsTable` suites over the fixture's runtime (section 3.6).
- The model does not re-explore `lifetime-slot.ts`'s own transition fencing.
- The coverage assertions prove the pinned run reached each interleaving, not that the space is
  exhausted.
- Nothing renders `persists` or `Recalled.persists` to a reader yet (section 1).

## 10. Stop conditions

Each is false on the real starting tree, checked on 2026-09-24.

1. Step 0a's status is not empty, or `base` differs from the slice note's SHA, or `fast-check` is not
   4.9.0. Stop: the clone is not the tree this packet was reviewed against, or the pinned
   counterexamples of section 8.4 were recorded under another generator.
2. Step 0b extracts other than 22 patches or 33 fault patches. Stop: this document is not the one
   reviewed.
3. A patch fails `git apply --check`. Stop and report the exact error; never hand-edit a file into shape.
4. A baseline (step 0c or a slice's step 1) exits non-zero. Stop, except for the two known cases below.
5. A red checkpoint shows **no** failure, or different diagnostics than section 6 names. Either means
   the tests did not land as written.
6. A proof filter matches zero tests, or more than one. Stop.
7. A fault leaves its named check passing. Restore, re-read the table, redo once; if it still passes,
   stop — the check may not be where this packet says it is.
8. The strict OpenSpec block exits non-zero, or `passed` falls below step 0's number.
9. At hand-over, the status shows any path outside the slice's own list. Stop.
10. Anything asks for a `git` state change in the clone, a network call, a browser, or `--no-verify`.
11. **Known, not this packet's:** `claims.db.test.ts` › `bounds terminal lock contention and retries
until a held write commits` failing; a single `Test timed out in 5000ms` in one of the twenty
    adopted files during a serial run on a loaded host; or a `DiBagCloseCancelledError`
    (`DI_BAG_CLOSE_TIMEOUT`) raised by a test file's own `afterEach` retirement of a
    `createLifetimeSlot<ApplicationServices>(50)` slot whose disposal settles — the modal, page and
    `gantt-detail` example blocks use a 50 ms budget, the same load-sensitive class as f1's 5 ms
    (section 4.3). Record it, rerun **that file alone once**, and stop only if it fails again. f1's `theme.model.test.tsx` is not in any run this packet prescribes.

## 11. Out of lane

- `lib/theme.ts` and its three test files; `app.test.tsx`; `account-menu.test.tsx`; `index-bootstrap.test.ts`.
  Their comments that name the deleted `composition.ts` and `composition-agreement.test.ts` stay as they
  are (section 13, assumption 5).
- `lifetime-slot.ts`, `application-runtime.ts`, `application-bootstrap.tsx`: read only.
- `wbs-table.tsx`, `plan-toolbar.tsx`: their layout writes now answer a `boolean` they do not read;
  nothing in them changes.
- `modules/preferences/module.ts`, `preferences.feature.ts`, `preferences.resource.ts`,
  `browser-storage.repository.ts`, `fake-browser-storage.ts` and their tests: untouched.
- `project.json`, `vitest.config.ts`, `vitest.node.config.ts`, `vitest.zoned.config.ts`, `bun.lock`,
  `package.json`: untouched. No dependency is added, removed or bumped.

## 12. Hand-over to the next packet

- `modules/preferences/composition.ts` is gone; every preference delivery reads comes from the page's
  runtime. Task 3 of `adopt-frontend-lifetimes` is unchecked **only** for the module's wiki index.
- `useApplicationServicesReader` is the runtime's call-time surface. A future site that reads a
  preference at an event should use it rather than capture `remembered` at render.
- `Recalled<T>`, `RuntimeRemembered<T>`, `GanttDetail.persists` and `Theme.persists` all publish "is
  this being remembered". None is rendered; a chrome packet can choose one surface for all of them.
- The K2 debt on `preferences` now has exactly one caller shape (`lib/remembered.ts`, through the
  slot) and is still OpenSpec task 12's to decide.
- `theme.model.test.tsx`'s 5 ms disposal budget failed once under parallel load (section 4.3); a
  one-line budget change there is the obvious fix and is not this packet's.

## 13. Assumptions recorded rather than asked

1. **Task 3 stays unchecked.** Its text requires "the module's wiki index declaring
   `module.frontend.preferences` and its files", and the module README says that index is its own
   packet. Ticking it would claim an outcome nobody delivered; the dated note says all five call sites
   moved and the duplicate is gone, and names the one outcome left.
2. **The K2 debt note is updated, not removed.** `preferences` is still exported and still read by
   `lib/remembered.ts`; removing the note would hide debt that still exists.
3. **Five slices, not three or four.** The modal is mounted in every table, so the fixture has to land
   before any site (section 1); the event-time and continuous consumers are different machines; the
   handle needs its own model test; the deletion must come last. Each slice was rehearsed as one
   attempt.
4. **The event-time sites act on the runtime live when a callback runs** (invariant E3), where
   `gantt-detail` and the theme treat a replaced runtime's chooser as superseded (C2). Section 3.2
   gives the reason; the existing requirement's "superseded chooser" scenario is about a consumer that
   keeps a store-derived answer on screen, and this packet's new requirement states E3 for the others.
5. **Comments in f1's tests that name the deleted files are left alone.** They record the pattern those
   tests were modelled on, one sits beside a test title f1's recorded proof filter names, and they are
   not this packet's files.
6. **40 ms disposal budget, seed `20260924`, 300 runs, 12 commands** for the model test: the whole run
   took about six seconds, every coverage counter was non-zero, and f1's 5 ms budget flaked on this
   host. The example blocks' 50 ms slots are the same class of load sensitivity; stop condition 11
   gives their one-rerun rule. A future author who changes the commands, seed or version re-rehearses and
   re-pins.
7. **Serial runs for the multi-file suites** (`--no-file-parallelism --maxWorkers=1`), as the project's
   own `test` target runs them: parallel runs on a loaded host time out pointer tests that pass alone.
8. **`fc.scheduler()` without React's `act`** in the model test: the handle has no React surface, so the
   scheduler orders disposal completions and notification deliveries, and there is nothing for `act` to
   flush.

## 14. The brief, point by point

### 14.1 The non-negotiables of the commissioning brief

| Requirement                                                                                              | Where this packet meets it                                                                                                             |
| -------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------- |
| every fenced diff `git apply --check`s extracted in slice order; count asserted; output pasted           | §9.1: 22 patches and 33 fault patches, both counts asserted, separate `--check` and apply lines, output pasted, broken-patch rehearsal |
| intermediate trees typecheck                                                                             | §9.1: five green trees exit 0; the four red trees are the named red checkpoints                                                        |
| fresh, relative counts; empty status at step 0; owned-path hand-over                                     | §6 step 0a–0c; every expectation is "step 0's number ± the slice's own"; §6 hand-over lists                                            |
| real `sh` with `set -euo pipefail`, conditional status capture, durable wrappers                         | §6 `run-check.sh` and `expect-status.sh`; §8 procedure                                                                                 |
| no `Proof:` comments in listings; dated by observation                                                   | §7 listings carry none; §8 opening paragraph; slice 5 dates the task note with `date -u +%F`                                           |
| proof filters exact, typographic apostrophes, checked to match exactly one                               | §8 filter block; §9.3 last line                                                                                                        |
| recovery boundaries narrow; unexpected errors by identity; each rethrow mutated                          | §3.1: no site catches at all now; identity asserted by `m5`, `p6`, `g6`, `he`; order by `m4`, `p5`, `g5`                               |
| teardown: awaitable acquisition, `cleanup()` before awaited retirement, `try/finally`, nothing swallowed | §4.2 fixture; every new test file's `afterEach`; the model test's `giveEverythingBack` and faults `hf`, `hg`                           |
| the handle's modelled absent outcome is a typed return                                                   | §3.4–3.5: `Recalled<T>` and `boolean`; faults `hc`, `hh`                                                                               |
| its own design record and a model test with ≥ 4 rehearsed sabotages and pasted counterexamples           | §3.4, §7.15, §8.4: six implementation sabotages and two accounting sabotages, all eight counterexamples pasted                         |
| composition deleted with its tests, measured; debt note; task 3 dated                                    | §4.1, §7.19–7.22; §13 assumptions 1 and 2 record the two places this packet departs from the brief's wording, and why                  |
| no private absolute paths except the launcher; R2 names; no `any`/`!`/unchecked casts                    | the Dispatch block is the only one; no `any`, no `!`, and no cast outside the ones already in the files                                |
| never edit an existing assertion except where named                                                      | §6 slice 2 step 3 names the one edit                                                                                                   |

### 14.2 The batch-6 addendum's twenty points

| Point                       | Assessment                                                                                                                                                                 |
| --------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 1. Reproduced red           | Met: four behavioural and compiler reds and slice 5's tier red, each rehearsed on the unchanged code with its diagnostics pasted (§6).                                     |
| 2. Typecheck and lint       | Met: both native, per slice, exit 0, and every slice committed with lefthook's lint and format on (§9.3).                                                                  |
| 3. Path counts              | Met: each hand-over lists the slice's exact paths; the planner's own commits add only this document (§6).                                                                  |
| 4. Failure-visible commands | Met: every check records its own status and `expect-status.sh` asserts it (§6 step 0b).                                                                                    |
| 5. HEAD-reading tests       | N/A: no project, target or CI path is renamed.                                                                                                                             |
| 6. Sandbox constraints      | Met: whole targets, build, devsync and Chromium are the planner's, with expected deltas (§9.4).                                                                            |
| 7. Known race               | Met: named, one rerun, no repair authority (§10.11).                                                                                                                       |
| 8. Names                    | Met: no product name appears in new identifiers; module ids untouched.                                                                                                     |
| 9. Packet form and evidence | Met: slices end in planner commits with exact subjects; per-slice relative baselines; production-path negatives with observed messages; nothing silently skipped.          |
| 10. Pins                    | Met: no pin touched; fast-check 4.9.0 checked at step 0 and asserted by the model test.                                                                                    |
| 11. Pipeline exit handling  | Met: the mutation `diff` form after one command; the filter count and the placeholder check use `if …; else rc=$?; test "$rc" -eq 1; fi` on single commands.               |
| 12. Planner chaining        | Met: the extraction script stops at the first failed check (§9.1).                                                                                                         |
| 13. Module index            | N/A: no file is added to a module directory; `src/testing/` is not one, and three files are deleted from the preferences module, which has no index block.                 |
| 14. Bun directory filters   | N/A: every suite runs through Vitest from `apps/wbs/fe-01`.                                                                                                                |
| 15. Interleaving property   | Met for the one site that owns a lifetime (the module-scope handle): §7.15, scheduler-ordered disposal and notification, pinned seed and runs.                             |
| 16. Model-based remedy      | Met for that site: reference model with its own byte oracle, re-entrant access from a notification, partial acquisition, controlled expiry, six plus two sabotages (§8.4). |
| 17. Seeded evidence         | N/A: no slice reads an earlier attempt's evidence.                                                                                                                         |
| 18. Symbol-based checks     | N/A: no code-shape checker is introduced.                                                                                                                                  |
| 19. Missing-file grep       | Met: every grep over a file follows a `test -f` or reads a variable, never a path that may be missing.                                                                     |
| 20. Honest limits           | Met: §3.6 and §9.5 state what the model and the rehearsal do not establish.                                                                                                |

## 15. Ready to commit

| Slice | Paths                                                                                                                                                                                                                                                                                                                                    | Subject                                                                            |
| ----- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------- |
| 1     | `spec.md`, `verify.md`, `apps/wbs/fe-01/src/runtime/application-services-context{,.test}.tsx`, the twenty-one test files of §4.2 — **25 modified**; `apps/wbs/fe-01/src/testing/live-application.tsx` — **1 new**                                                                                                                        | `test(frontend): publish the page runtime to every table suite`                    |
| 2     | `spec.md`, `verify.md`, `apps/wbs/fe-01/src/lib/remembered.ts`, `apps/wbs/fe-01/src/components/wbs/{project-settings-modal,project-page}{,.test}.tsx` — **7 modified**                                                                                                                                                                   | `feat(frontend): read the settings section and last project at the moment of use`  |
| 3     | `verify.md`, `apps/wbs/fe-01/src/components/wbs/gantt-detail.ts` — **2 modified**; `apps/wbs/fe-01/src/components/wbs/gantt-detail.test.tsx` — **1 new**                                                                                                                                                                                 | `feat(frontend): follow the page runtime in the chart's detail switch`             |
| 4     | `spec.md`, `verify.md`, `apps/wbs/fe-01/src/lib/remembered.ts`, `apps/wbs/fe-01/src/components/wbs/{remembered-layout.ts,use-column-set.ts,use-plan-filter.ts,use-plan-layout.tsx}`, `apps/wbs/fe-01/src/testing/live-application.tsx` — **8 modified**; `apps/wbs/fe-01/src/components/wbs/remembered-layout.model.test.ts` — **1 new** | `feat(frontend): resolve layout preferences from the page runtime at each call`    |
| 5     | `apps/wbs/fe-01/src/modules/preferences/{composition.ts,composition.test.ts,composition-agreement.test.ts}` — **3 deleted**; `apps/wbs/fe-01/vitest.node-suites.ts`, `apps/wbs/fe-01/src/modules/preferences/{README.md,contract.ts}`, `tasks.md`, `verify.md` — **5 modified**                                                          | `refactor(preferences): delete the module-load duplicate delivery no longer reads` |

(`spec.md`, `verify.md` and `tasks.md` are under `openspec/changes/adopt-frontend-lifetimes/`.) After the
last commit the host gate runs on the shared build host with the committed hash, and its printed
running-hash line and exit status are recorded. Anywhere else it is reported as not run, with the
reason — never as passed. The Chromium runs of §9.4 are reported the same way until they have happened.

## 16. Disposition of review round 1

`puni-plan/reviews-batch-6/050-7-f2-delivery-call-sites.review1.md` — READY AFTER FIXES, no critical.
All five are applied.

| #           | Finding                                                                        | Disposition                                                                                                                                                                                                                                                                                                                                                                  |
| ----------- | ------------------------------------------------------------------------------ | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Important 1 | slice 1's fourth red example fails on an `AssertionError`, not the `TypeError` | **Applied.** Section 6, slice 1 step 3 names three examples on the `TypeError` and `refuses to read below no provider, naming itself` on the `AssertionError` the reviewer observed, with why (`safely()`); the count stays `4 failed \| 12 passed (16)`.                                                                                                                    |
| Important 2 | the base has moved to `a77c41e5`                                               | **Applied.** Dispatch names main after PR #48 as the base, lists what `a77c41e5` changed in `spec.md`, `tasks.md` and `verify.md`, and says `index` lines are informational. All 22 patches and 33 fault patches were re-applied and checked against `a77c41e5` by this author, OpenSpec 114 · 114 · 0 on the result; section 9.1 says what is byte-identical on which base. |
| Minor 1     | `Found N errors` never matches under Nx                                        | **Applied.** `run-check.sh` says its summary is orientation only; `expect-status.sh` reads the status line.                                                                                                                                                                                                                                                                  |
| Minor 2     | the 50 ms example budgets are load-sensitive too                               | **Applied.** Stop condition 11 gives a `DiBagCloseCancelledError` from a test file's own `afterEach` retirement the same one-rerun rule; assumption 6 points at it.                                                                                                                                                                                                          |
| Minor 3     | reds cannot be rebuilt by reverting on a later tree                            | **Applied.** Section 9.1 says reds are rebuilt from the base plus the slice's prefix of patches, and why reverting fails.                                                                                                                                                                                                                                                    |
