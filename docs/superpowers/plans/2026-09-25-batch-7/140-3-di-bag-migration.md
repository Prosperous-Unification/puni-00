# 140.3 — di-bag 0.4.0 to 0.5.0

|             |                                                                                                                                                                                                                                            |
| ----------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Work item   | 140.3 "di-bag 0.4.0 to 0.5.0 (breaking)" (WBS `163e836d-0c1d-47b0-ae0e-2f82b1b2a6d1`). WBS 040.13 "di-bag label surface" (`cc9361f6-c33f-4838-9567-bedab0bd3fca`) is **taken out of this item by the planner on 2026-09-25** (section 1.1) |
| Size class  | L — five slices, each one executor attempt, plus planner-only Chromium and boot fault checks                                                                                                                                               |
| Moves       | `di-bag` 0.4.0 → **0.5.0** (published 2026-09-25 17:07 UTC), in one lockfile edit. `application-exception` 0.7.0 and `caught-object-report-json` 13.0.0 stay.                                                                              |
| Method      | The library's own codemod, `di-bag-codemod@0.1.0`, run by the executor through `bunx`, then the residual diff, then a content hash of every owned path that must equal the rehearsal's (planner decision, 2026-09-25)                      |
| Schema      | New OpenSpec change `migrate-di-bag` (`sdd-lean`): one new capability, `di-bag-library`, two requirements and four scenarios; four tasks, each ticked by the slice that meets it                                                           |
| Authored on | Base `e93a564a0` (main after PR #63). The planner reruns section 9.1 with `REAL_BASE=<planning sha>` before the first dispatch.                                                                                                            |
| Rehearsal   | `rehearse/140-3-r2`: `353d08b1c` (slice 1), `fa2a3911f` (slice 2), `0bc6a477a` (slice 3), `ce4e3daf9` (slice 4), `d80b3be56` (slice 5), each committed with hooks on.                                                                      |

All five slices have a [verification record](../../../../openspec/changes/migrate-di-bag/verify.md). The scripts below describe the September 2026 migration. Section 7 links its patch bundle.

## 1. Goal, non-goals, and the cut

**Goal.** The repository runs `di-bag` 0.5.0 everywhere it composes: the eighteen sealed backend and
core modules, the backend's composition root, the frontend's two modules, the three frontend
runtimes and the lifetime slot. Every existing R5 proof whose fault or outcome passes through the
library is observed again on 0.5.0, every fast-check model test passes at its pinned seed, and every
recorded model sabotage fails it again. The one behaviour that moves on purpose is the library's own:
error codes and close options renamed, `di-bag/node` gone.

### 1.1 Intent, and what was taken out

The breaking release renames almost every public name (section 3.1). The library ships a
type-aware codemod that must run while 0.4.0 is still installed; it moves 77 files and reports 62
places it will not decide. The planner decided on 2026-09-25 that the executor runs the codemod
itself, then applies a residual diff for what it leaves, and proves the result byte-equal to the
rehearsal with a content hash — rather than applying one embedded diff of every file.

**The label-agreement check (WBS 040.13, `cc9361f6`) is not in this packet.** Its own WBS note makes
it conditional: "do this with the di-bag migration once the new version exposes labels directly".
0.5.0 does not. Observed on 2026-09-25 in the published tarball and at tag `v0.5.0`:

- `Module` stores its description, label included, in a module-private `WeakMap`
  (`dist/module.js`: `const descriptions = new WeakMap()`, set in the constructor, which then
  freezes the instance). Its only public members are `withRenamedExport` and
  `withRenamedRequirement`; `Object.keys(module)` is empty and `'moduleLabel' in module` is false.
- `buildModule({ moduleLabel })` is write-only: the option was renamed from 0.4.0's `label`, and
  the label is still readable only as the prefix of each private binding's `bindingLabel`.
- Both forgeries packet I recorded still read as labelled. Probed with Bun 1.4.2: a module with
  no label that registers the private key `'backend.capacity/secret'`, and a module with no label
  that installs an inner module sealed under `backend.capacity`, each give the same
  `graphSnapshot()` bindings as a genuinely labelled module — `answer|1,backend.capacity/secret|0`
  (label, number of public keys).

**Planner decision (2026-09-25):** option (a). 040.13 stays open until di-bag exposes a module label
accessor (the planner raises it with Dany as a possible 0.5.1). This packet updates only the known
limit's wording in `module-labels.test.ts` (section 7.4) and the design's dated sentence (section
7.6); the check itself is unchanged and observed again on 0.5.0 (section 8.2, `ml1`, `ml2`, the
`g-*` records).

### 1.2 Non-goals

- No label-agreement change (section 1.1).
- No change to any lifetime's own contract: the lifetime slot, `RetirableRuntime` and
  `PartialAcquisitionError` keep `{ timeoutMs }` (section 3.3).
- No `di-bag-codemod` dependency. It is run once through `bunx` at an exact version and is not
  added to any manifest.
- No `application-exception` or `caught-object-report-json` move.
- Historical `Proof:` comments that quote observed 0.4.0 text (`DI_BAG_CLEANUP_FAILED`,
  `DiBagCleanupError`, `inspectGraph()`, `DI_BAG_INVALID_CONFIGURATION`, `di-bag/node`) stay as
  written: they are dated records. Where their fault is re-observed on 0.5.0 the new observation is
  recorded in `verify.md` (slices 4 and 5), and where the old fault no longer exists (the three
  `di-bag/node` proofs) a new dated `Proof:` stands beside the old one (slice 3).
- Historical packets under `docs/superpowers/plans/2026-09-*` stay as written.

### 1.3 The cut, and why five slices

1. **Intent** — the OpenSpec change, documents only.
2. **The move** — the registry probe, the codemod, the pin, one install, Prettier over the codemod's
   output, the residual test side (red), the residual production side (green), the content hash,
   and the compiler probe. One commit, green. Network: the registry, the codemod's package and the
   0.5.0 tarball.
3. **The new negatives** — the budget translation's two sites, the browser entry point, the moved
   pin; each clause with its clause-disabled twin. The planner adds the two Chromium faults
   (section 8.4) to the same commit.
4. **The recorded example faults, observed again, and the records** — 81 fault patches whose outcome is decided by the library: 75 socket-free executor
   records and six planner-only boot records (module sealing and labels, the boot graph's disposal, the preferences
   module, the transaction, the lifetime slot's disposal refusals, the label check, the compile
   negative, the delivery boundary's bag rule), then the dated amendments.
5. **The model tests** — all eleven at their pinned seeds, then every recorded model sabotage (74)
   observed again with its run number.

## 2. Read first

| File                                                                                               | Why                                                                                                          |
| -------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------ |
| `AGENTS.md`, `LLM_README.md`                                                                       | Rules R1–R5 and the routing index.                                                                           |
| `docs/superpowers/plans/2026-09-19-batch-1/README.md`                                              | "Execution contract" and "Standard blocks every packet uses".                                                |
| `docs/superpowers/plans/2026-09-25-batch-7/140-1-2-report-libraries-migration.md`                  | The migration packet this one follows in shape; its section 8.1 is the standard for touching `node_modules`. |
| `openspec/changes/adopt-di-composition/{design.md,specs/di-composition/spec.md}`                   | The sealed-module contract every backend and core module keeps; slice 4 amends two library names in it.      |
| `openspec/changes/adopt-frontend-lifetimes/{proposal.md,specs/adopt-frontend-lifetimes/spec.md}`   | The lifetime contract the frontend runtimes keep; none of its requirements changes.                          |
| `apps/wbs/fe-01/src/runtime/lifetime-slot.ts`, `apps/wbs/fe-01/src/runtime/application-runtime.ts` | The slot's close budget and the one transaction that owns a built graph.                                     |
| `tools/tool-devsync/src/module-labels.test.ts`, `tools/tool-devsync/src/toolchain-pins.test.ts`    | The label check and the pins this packet keeps.                                                              |

## 3. Design

### 3.1 The release, read in full

The tarball ships no changelog; the repository's `CHANGELOG.md` and
`docs/guides/migrating-to-0.5.md` at tag `v0.5.0` do (commit `57e305b`, "Merge pull request #41"),
and `dist/` of both tarballs was diffed beside them. 0.5.0 has no `dependencies`, no
`peerDependencies` and no `engines`; its `exports` map is `{ ".": … }` only.

| Breaking change                                                                                                                                                                                                                                                             | What it touches here                                                                                                                                       | Handled by                                                                                                                                                                 |
| --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Builder names: `register` → `withServices`, `installModule(m)` → `withInstalledModules([m])`, `build` → `buildContainer`, `buildAndStart(keys)` → `buildContainer().ensureServicesReady(keys)`, `verifyGraph` → `verifyGraphAtCompileTime`                                  | 147 `.register(`, 61 `.installModule(`, 79 `.build(`, 1 `.buildAndStart(` across 77 files                                                                  | The codemod (slice 2 step 4), except calls behind `as unknown as` casts, which it cannot see: 20 module tests and `module-labels.test.ts` (section 7.3)                    |
| `buildModule({ exports, label })` → `buildModule({ exportedServiceKeys, moduleLabel })`                                                                                                                                                                                     | All 20 sealed modules                                                                                                                                      | The codemod                                                                                                                                                                |
| Providers: `fromSyncFactory(f)` → `createProvider(f, { factoryReturnKind: 'sync-value' })`, `fromAsyncFactory` → `'native-promise'`, `context: 'acquisition'` → `factoryReceivesContext: true`; `withDisposal(p, d)` → `providerWithDisposal({ provider, disposeService })` | 319 `fromSyncFactory`, 1 `fromAsyncFactory`, 24 `withDisposal`                                                                                             | The codemod. It moves a comment that sat between `withDisposal`'s arguments to after `disposeService:`; three such splits in `boot.ts` are put back together (section 7.4) |
| Container: `Bag` → `Container`, `inspectGraph()` → `graphSnapshot()`, binding `keys` → `serviceKeys`, `label` → `bindingLabel`                                                                                                                                              | 20 `inspectGraph` calls; the label check                                                                                                                   | The codemod; the label check's cast by hand (section 7.3)                                                                                                                  |
| `close({ signal, timeoutMs })` → `close({ abortSignal, waitTimeoutMs })`; a 0.4.0 option is refused `DI_BAG_INVALID_ARGUMENT: invalid close options`                                                                                                                        | Every place a lifetime's `{ timeoutMs }` reaches a DI Bag close: 15 in tests and one probe, 2 in `acquireTransactionally`                                  | Section 3.3                                                                                                                                                                |
| Errors: `DiBagCleanupError` → `DiBagDisposalError` (`DI_BAG_DISPOSAL_FAILED`), `cleanupPromise` → `disposalPromise`, `DiBagCloseCancelledError.timeoutMs` → `details.waitTimeoutMs`                                                                                         | `boot.db.test.ts`, `lifetime-slot.ts`'s `lateCleanupOf`, the theme and remembered-layout model tests' `isDisposalExpiry`, `application-bootstrap.test.tsx` | The codemod; two JSDoc mentions by hand (section 7.4)                                                                                                                      |
| 42 codes → 32: `DI_BAG_MISSING_REGISTRATION` → `DI_BAG_UNKNOWN_SERVICE_KEY`; every message now ends `; see https://dany-fedorov.github.io/di-bag/agent/errors.html#…`                                                                                                       | 22 test assertions and 20 JSDoc mentions                                                                                                                   | Section 7.3 and 7.4; assertions are substring matches, so the suffix changes none of them                                                                                  |
| `di-bag/node` removed                                                                                                                                                                                                                                                       | Nothing imports it; three `Proof:` comments name it as their injected fault                                                                                | Slice 3: new faults `b1`, and the planner's `e1`, `e2` (section 3.4)                                                                                                       |
| A child container replaces only scoped and transient services; tokens split into service and collection kinds; lifetimes renamed                                                                                                                                            | Nothing: no `createScope`, `fork`, `DiBag.token`, `all`, `withLifetime`                                                                                    | —                                                                                                                                                                          |

Unchanged and relied on: `DI_BAG_MISSING_DEPENDENCY` and its `Cannot resolve "<label>/<key>":
dependency "<key>" is not registered. Resolution path: …` text; `pushDisposer` and
`DisposerContext.reason`; `ensureServicesReady`; `DiBagCloseCancelledError` itself and its
`disposalPromise`; the `DI_BAG_CLASSIFIER_REQUIRED` string the browser bundle test uses as a marker.

### 3.2 The codemod, its report, and the 62 items it leaves

`di-bag-codemod@0.1.0` (published 2026-09-25 17:06 UTC; one dependency, `typescript` ^6.0.3; bin
`di-bag-codemod`) rewrites a call only when the TypeScript checker resolves it to a `di-bag`
declaration, so it runs **before** the pin moves, with 0.4.0 installed. It runs once per tsconfig,
in this order, each with `--write`: the core library's `tsconfig.spec.json` and `tsconfig.lib.json`,
the backend's `tsconfig.spec.json` and `tsconfig.lib.json`, the frontend's `tsconfig.spec.json`,
`tsconfig.app.json` and `tsconfig.e2e.json`, and devsync's `tsconfig.spec.json`. The order matters
only for what each pass reports: a later pass reads files an earlier one already moved. Rehearsed
twice, in two clones, with byte-identical output (section 9.3).

Its dry run, before any write, reported 62 distinct items (file, line, column) across the eight
tsconfigs. How each is resolved:

| Items | What the codemod reports                                                                                                    | Resolution                                                                                                                                                                     |
| ----- | --------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| 22    | `DI_BAG_MISSING_REGISTRATION appears outside a plain string` in module tests (20 backend and core, 2 frontend)              | Section 7.3: `DI_BAG_UNKNOWN_SERVICE_KEY` (observed message: `DI_BAG_UNKNOWN_SERVICE_KEY: Service "capacityOptions" is not registered.; see …`)                                |
| 19    | the same in the modules' JSDoc                                                                                              | Section 7.4, the same code                                                                                                                                                     |
| 1     | the same in `apps/wbs/fe-01/src/modules/preferences/contract.ts`'s JSDoc                                                    | Section 7.4                                                                                                                                                                    |
| 15    | `argument 1 of close is not a literal; where it is built, apply: key signal to abortSignal; key timeoutMs to waitTimeoutMs` | Section 7.3: each `bag.close(options)` → `bag.close({ waitTimeoutMs: options.timeoutMs })` — every one passes a lifetime's `{ timeoutMs }` to a DI Bag container (section 3.3) |
| 3     | `DI_BAG_CLEANUP_FAILED appears outside a plain string` in `project-runtime.ts` (2) and `session-runtime.ts` (1)             | Dated `Proof:` comments, kept; their faults `j-o2`, `j-o4`, `i-o2`, `i-o3` are observed again in slice 4 (the code is now `DI_BAG_DISPOSAL_FAILED`)                            |
| 2     | `DI_BAG_INVALID_CONFIGURATION appears outside a plain string` in `browser-packages.spec.ts` and `fault-boundary.spec.ts`    | Dated `Proof:` comments of a fault that no longer exists, kept; slice 3's new faults `e1` and `e2` stand beside them                                                           |

The write passes also report 20 items `the receiver of buildModule has type any` in the modules'
`module.ts`: the lib passes read files the spec passes had already moved to 0.5.0 names while 0.4.0
types were still installed. `buildModule` keeps its name, and the spec pass had already reshaped
every argument (every module ends with `exportedServiceKeys` and `moduleLabel`, checked by the green
typecheck), so nothing is missed. The executor keeps all eight reports as evidence.

**What the codemod cannot see and does not report** (all in section 7.3 or 7.4): the calls behind
`as unknown as` casts in 20 module tests (`partial.build()`), the frontend modules' two
`partial.build()` casts and the label check's `installModule(…).build().inspectGraph()` cast (each
fails at run time with `DI_BAG_REMOVED_API: build was removed in 0.5.0; use
builder.buildContainer`); JSDoc naming `fromSyncFactory`, `withDisposal` and `DiBagCleanupError`;
the pin in `toolchain-pins.test.ts`; and `ClosableGraph`, which is not a di-bag type.

### 3.3 The close budget: one translation, proved

DI Bag 0.5.0 refuses `close({ timeoutMs })`. The lifetime slot's contract (`RetirableRuntime`,
`PartialAcquisitionError`) is the repository's own and keeps `timeoutMs`: renaming it would move
every lifetime, owner and model test for a library's word. Instead `acquireTransactionally`, the
one function that turns a built DI Bag graph into a lifetime, translates: its `ClosableGraph` takes
`{ waitTimeoutMs }` and both its close and its partial release hand `options.timeoutMs` over.

That translation is a changed safety path — a dropped or wrong budget would let a retirement wait
forever or expire at once — so slice 2 adds two tests against a real graph whose disposer never
settles, where only DI Bag's own wait can end the close: `hands DI Bag the budget of a runtime’s own
close` and `hands DI Bag the budget of a half-finished read’s release`. Each asserts the refusal is
`DiBagCloseCancelledError` whose `details.waitTimeoutMs` is the budget handed in. Slice 3 proves
each site with its own fault and its clause-disabled twin (`t1`, `t1c`, `t2`, `t2c`, `t3`, `t3c`).

The 14 test-file sites and one probe that close a DI Bag container directly with a lifetime's options get the same
translation inline (section 7.3). Rehearsed red without it: 35 failures read `Error:
DI_BAG_INVALID_ARGUMENT: invalid close options`.

### 3.4 `di-bag/node` and the three browser proofs

Three existing proofs name `import 'di-bag/node'` as their fault: `browser-packages.test.ts`
(`externalizes no Node built-in for the browser`), and in Chromium `browser-packages.spec.ts` and
`fault-boundary.spec.ts` (`pageErrors`). On 0.5.0 that import no longer resolves, so the fault is a
build error, not the failure those checks exist for. Each gets a new fault that fails its check for
the stated reason — a Node built-in reaching the browser graph — with a twin that weakens only that
assertion:

- `b1`: `import 'node:util/types';` as the probe's first line fails `externalizes no Node built-in`
  with `expected [ 'node:util/types' ] to deeply equal []`; `b1c` weakens it to an array check and
  the file passes (3 tests). Executor.
- `e1`, `e2`: a namespace import of `node:util/types` and a microtask calling `isPromise` —
  appended **after** the probe's global is assigned, and in `fault-disclosure.ts` respectively — so
  the page still produces its proof and only `pageErrors` sees the built-in:
  `"TypeError: he.isPromise is not a function"` (the minified name varies). `e1c`, `e2c` weaken only
  `pageErrors` and the spec passes. A first-line import would also leave the proof global unset and
  fail the next assertion, so it could not isolate the clause. Planner, in Chromium (section 8.4).

### 3.5 OpenSpec: required, and why

R4 requires OpenSpec for observable behaviour and contracts. This move changes the codes an operator
reads in logs (`DI_BAG_UNKNOWN_SERVICE_KEY`, `DiBagDisposalError`), removes an entry point, and adds
a guarantee — the close budget reaches the library. So: a new `sdd-lean` change, `migrate-di-bag`,
with one new capability, `di-bag-library`. It does **not** modify `di-composition` or
`adopt-frontend-lifetimes`: both are open changes whose requirements hold. Two library names inside
`di-composition`'s requirement "A module's label names its private bindings in failures" (`label`,
`inspectGraph()`) are respelled in place with a dated design sentence (section 7.6): the requirement
itself — every private binding appears as `<label>/<key>` — is unchanged and observed again. No
CONTEXT.md term and no ADR: a pin moves back, and the one real alternative (renaming the lifetime
contract's `timeoutMs`) is recorded in section 3.3.

### 3.6 Decisions

- **The codemod runs in the executor's clone; its output is checked by content, not by a diff.**
  Section 6, slice 2 step 7: the sorted list of owned paths must equal section 6's list, and the
  SHA-256 over their contents must equal the rehearsal's. A mismatch is a stop.
- **Prettier over exactly the codemod's paths**, before the residual, because the codemod's own
  formatting fails `prettier/prettier`; the residual diffs are written against Prettier's output.
- **The two new budget tests land in slice 2's test side**, so they are red on the unmigrated
  transaction (`expected Error: DI_BAG_INVALID_ARGUMENT: invalid c… to be 25` and a typecheck
  error) and green after it, and slice 3 proves them.
- **Model sabotages are rebuilt, not replayed from old evidence.** Every fault patch in section 8.3
  is re-expressed against this tree (`--unidiff-zero`): the packets of 050.7 f2, g, i, j and k carried
  diffs, converted mechanically; 050.7 a, b, e and f1 described theirs in prose, written here from
  those descriptions. Each record names the model test and the property title.

## 4. Verified facts

### 4.1 Inventory on the base (`e93a564a0`)

78 tracked files import `di-bag` (`git grep -l "from 'di-bag'" -- apps libs tools`):

| Area                                                          | Files | What                                                                                                                                                                                                                                                        |
| ------------------------------------------------------------- | ----- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Core sealed modules, `libs/wbs/application/core/src/module/*` | 45    | 15 modules × `module.ts`, `module.test.ts`, `check.ts`: authentication, bounded-replay-sweep, calendar-marker, capacity, directory, plan-commands, plan-document, plan-history, plan-import, priority-band, project, realtime, saved-plans, step, work-item |
| Backend sealed modules, `apps/wbs/be-01/src/module/*`         | 9     | optimization, solver-launcher, solver-supervisor × the same three files                                                                                                                                                                                     |
| Backend composition root                                      | 2     | `apps/wbs/be-01/src/boot.ts` (one graph: source, services, retention, server; `ensureServicesReady`, `pushDisposer`), `boot.db.test.ts`                                                                                                                     |
| Frontend runtimes, `apps/wbs/fe-01/src/runtime`               | 11    | `lifetime-slot.ts` (`DiBagCloseCancelledError`), `application-runtime.ts` (`acquireTransactionally`), `session-runtime.ts`, `project-runtime.ts`, and seven tests, four of them model tests                                                                 |
| Frontend modules, `apps/wbs/fe-01/src/modules`                | 4     | `preferences/module.ts`, `directory-management/module.ts`, their tests                                                                                                                                                                                      |
| Frontend elsewhere                                            | 4     | `lib/theme.model.test.tsx`, `components/wbs/remembered-layout.model.test.ts`, `app.test.tsx`, `delivery-boundaries.test.ts`                                                                                                                                 |
| Frontend browser probes, `apps/wbs/fe-01/e2e`                 | 2     | `browser-packages-probe.ts`, `lifetime-fault-probe.ts`                                                                                                                                                                                                      |
| Label check, `tools/tool-devsync/src/module-labels.test.ts`   | 1     | Installs every sealed module through a cast and reads its private bindings' labels                                                                                                                                                                          |

- **Sealed modules: 20** — the 18 backend and core modules the label check reads, and the
  frontend's `frontend.preferences` and `frontend.directory-management`.
- **`compose.ts`** (`libs/wbs/application/core/src/compose.ts`) imports no `di-bag`: it composes
  through the 15 core installers (`check.ts`), each of which builds its module's graph.
- **`acquireTransactionally`**: defined once (`application-runtime.ts:60` on the base), called by
  `installApplicationRuntime`, `session-runtime.ts` and `project-runtime.ts`, and twice by its own
  test.
- **Calls the codemod moves**: 319 `DiBag.fromSyncFactory`, 147 `.register(`, 131 `.replace(`
  (some of them `String.prototype.replace`, which the codemod leaves), 100 `DiBag.createBuilder`,
  79 `.build(`, 61 `.installModule(`, 24 `DiBag.withDisposal`, 20 `.inspectGraph(`, 20
  `.buildModule(`, 1 `DiBag.fromAsyncFactory`, 1 `.buildAndStart(`.
- **Names only, no change**: `LLM_README.md:126`, `bin/h2puni-gate-steps.sh:10`,
  `bin/h2puni-gate.test.sh:716-718`, `docs/findings/checks-that-cannot-fail-puni-00.md:53,58`,
  `openspec/changes/host-gate-locked-install/proposal.md`, `docs/research/2026-09-21-di-bag-0-4-lifecycle.md`
  (dated research), `openspec/changes/backend-startup-ownership/design.md:16,18` (dated design;
  names `withDisposal` for its own historical reasoning).
- **Compile negatives**: no `check.ts` carries `@ts-expect-error` (all twenty are installers whose
  negatives are the enumerated-surface tests). The one module fixture with a directive is
  `libs/wbs/application/core/src/module/authentication/module.test.ts:101`, and its type is the
  repository's own `AuthenticationRequirements`; slice 4 observes it again (`ts1`, `ts2`).

### 4.2 Probed library behaviour (Bun 1.4.2, 2026-09-25)

Every claim in section 3 was probed on the installed 0.5.0: the renamed builder and provider calls
compile and run; a sealed module's private key answers `DI_BAG_UNKNOWN_SERVICE_KEY`; its binding
reads `backend.probe/secret` in `graphSnapshot()`; a close past its budget rejects with
`DiBagCloseCancelledError` whose `details.waitTimeoutMs` is the budget and whose `disposalPromise`
is a `Promise`; a 0.4.0 option is refused `DI_BAG_INVALID_ARGUMENT`; a rejecting disposer gives
`DiBagDisposalError` with `DI_BAG_DISPOSAL_FAILED`; the installed manifest's `exports` has the root
entry only. Slice 2 step 9 reruns the core of it on Bun and both compilers (TypeScript 7.0.2, 6.0.3),
with `skipLibCheck: false` so the library's own declarations are checked too.

## 5. File plan

| Slice | Path                                                                                                                                               | Change                                                                               |
| ----- | -------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------ |
| 1     | `openspec/changes/migrate-di-bag/.openspec.yaml`                                                                                                   | Create, by the OpenSpec command                                                      |
| 1     | `openspec/changes/migrate-di-bag/{proposal.md,specs/di-bag-library/spec.md,tasks.md,verify.md}`                                                    | Create (7.1)                                                                         |
| 2     | 77 files the codemod rewrites                                                                                                                      | The codemod, then Prettier (slice 2 steps 4 and 6)                                   |
| 2     | `package.json`, `bun.lock`                                                                                                                         | The pin (7.2)                                                                        |
| 2     | 33 test files and probes, one of them (`toolchain-pins.test.ts`) not touched by the codemod                                                        | The residual test side (7.3)                                                         |
| 2     | 24 production files, one of them (`preferences/contract.ts`) not touched by the codemod, and the change's `tasks.md`                               | The residual production side (7.4)                                                   |
| 2     | —                                                                                                                                                  | 82 owned paths reconstructed in slice 2 step 8, plus `verify.md`                     |
| 3     | `apps/wbs/fe-01/src/runtime/application-runtime.ts`, `apps/wbs/fe-01/browser-packages.test.ts`, `tools/tool-devsync/src/toolchain-pins.test.ts`    | `Proof:` comments only, written by the executor                                      |
| 3     | `apps/wbs/fe-01/e2e/browser-packages.spec.ts`, `apps/wbs/fe-01/e2e/fault-boundary.spec.ts`                                                         | `Proof:` comments only, written by the **planner** after section 8.4's Chromium runs |
| 3     | the change's `tasks.md`, `verify.md`                                                                                                               | Tick 3.1 (7.5); the slice's entry                                                    |
| 4     | `docs/superpowers/plans/2026-09-17-personal-package-adoption.md`, `openspec/changes/adopt-di-composition/{design.md,specs/di-composition/spec.md}` | One dated amendment, one dated sentence, two library names respelled (7.6)           |
| 4     | the change's `tasks.md`, `verify.md`                                                                                                               | Tick 3.2 (7.6); the slice's entry                                                    |
| 5     | the change's `tasks.md`, `verify.md`                                                                                                               | Tick 3.3 (7.7); the slice's entry                                                    |

No new source file under `apps/wiki/cli`, so the Twilight Burokrat validator identity does not move.
No module README with a `module-index` block is touched. The whole devsync suite ran green on the
rehearsal's slice 2 and final commits with the same count as the base (section 9.3), so no devsync
pin or digest moves.

**Collision with the suite directory move** (`apps/wiki` → `apps/twilight-structure/twilight-burokrat`,
in review in parallel): this packet touches no path under `apps/wiki` or `docs/wiki-policy`, and no
devsync pin. The two devsync files it edits are `tools/tool-devsync/src/toolchain-pins.test.ts`
(the `OWNER_PACKAGES` di-bag line and a `Proof:` above the manifest assertion) and
`tools/tool-devsync/src/module-labels.test.ts` (the cast and its JSDoc). The first also asserts on
`ci.yml` text the suite move may edit; check both against the suite-move packet before dispatch.

## 6. Slices

Each slice is one executor attempt and ends at a checkpoint: the executor stops and reports, and
the planner reviews and commits before the next slice is dispatched. Every block below is real
`sh`, run from the repository root unless it says `cd`. Bun commands run under `env -u CLAUDECODE
-u AGENT`, Vitest under `env -u CLAUDECODE -u CLAUDE_CODE_ENTRYPOINT -u AGENT`, multi-file Vitest
serially, and lint and typecheck with `--skip-nx-cache`. **Strip the two-space list indent** from a
block before running it; an indented `EOF` does not end a heredoc.

### Step 0 — at the start of **every** slice

**0a. The starting state.** Replace `<the SHA named in this attempt's slice note>` with the
40-character hash the slice note gives (`reviewed base <sha>`); unreplaced, the block dies on the
unterminated quote.

```sh
set -euo pipefail
mkdir -p "${TMPDIR:?}/evidence"
base=$(git rev-parse HEAD)
echo "base=$base" | tee "$TMPDIR/evidence/base.txt"
reviewed=<the SHA named in this attempt's slice note>
test "$base" = "$reviewed"
git status --porcelain --untracked-files=all | tee "$TMPDIR/evidence/status-before.txt"
test ! -s "$TMPDIR/evidence/status-before.txt"
```

Expected: `base=` equal to the slice note's hash, and an **empty** `status-before.txt`.

**0b. Five helpers, the patches and the fault patches**, written into `$TMPDIR` with `>` so a rerun
in the same `$TMPDIR` rewrites rather than doubles them.

```sh
set -euo pipefail
cp docs/superpowers/plans/checks/{run-check,expect-status}.sh "$TMPDIR/"
printf '%s\n' bun-nx > "$TMPDIR/check-summary"
cat > "$TMPDIR/suites.sh" <<'EOF'
#!/usr/bin/env bash
# Runs the four socket-free focused suites this packet reads, each into its own evidence log named
# <prefix>-<suite>, and prints one summary line per suite. Statuses are asserted by the caller.
set -euo pipefail
prefix=$1
run="$TMPDIR/run-check.sh"
test -f "$run"
bash "$run" "$prefix-devsync" env -u CLAUDECODE -u AGENT bash -c \
  'cd tools/tool-devsync && bun test --preload ../test/scratch/preload.ts ./src/toolchain-pins.test.ts ./src/module-labels.test.ts'
bash "$run" "$prefix-core" env -u CLAUDECODE -u AGENT bash -c \
  'cd libs/wbs/application/core && bun test ./src'
bash "$run" "$prefix-backend" env -u CLAUDECODE -u AGENT bash -c \
  'cd apps/wbs/be-01 && bun test ./src/module ./src/production-entrypoint.test.ts'
bash "$run" "$prefix-frontend" env -u CLAUDECODE -u CLAUDE_CODE_ENTRYPOINT -u AGENT TZ=UTC bash -c \
  'cd apps/wbs/fe-01 && bunx vitest run --no-file-parallelism --maxWorkers=1 browser-packages.test.ts src/app.test.tsx src/delivery-boundaries.test.ts src/index-bootstrap.test.ts src/components/wbs/remembered-layout.model.test.ts src/lib/theme.model.test.tsx src/lib/theme.test.tsx src/modules/directory-management/directory-management.feature.test.ts src/modules/directory-management/module.test.ts src/modules/preferences/browser-storage.repository.test.ts src/modules/preferences/module.test.ts src/modules/preferences/preferences.feature.test.ts src/modules/preferences/preferences.resource.test.ts src/runtime/application-bootstrap.model.test.tsx src/runtime/application-bootstrap.strictmode.test.tsx src/runtime/application-bootstrap.test.tsx src/runtime/application-runtime.test.ts src/runtime/application-services-context.test.tsx src/runtime/lifetime-slot.model.test.ts src/runtime/lifetime-slot.test.ts src/runtime/project-runtime.model.test.ts src/runtime/project-runtime.test.ts src/runtime/session-exit.model.test.ts src/runtime/session-runtime.model.test.ts src/runtime/session-runtime.test.ts'
EOF
cat > "$TMPDIR/codemod.sh" <<'EOF'
#!/usr/bin/env bash
# Runs di-bag-codemod 0.1.0 once per tsconfig, in this order, each writing its report and its
# log to the evidence directory. Prints each run's summary line. Stops at the first failure.
set -euo pipefail
for project in \
  libs/wbs/application/core/tsconfig.spec.json \
  libs/wbs/application/core/tsconfig.lib.json \
  apps/wbs/be-01/tsconfig.spec.json \
  apps/wbs/be-01/tsconfig.lib.json \
  apps/wbs/fe-01/tsconfig.spec.json \
  apps/wbs/fe-01/tsconfig.app.json \
  apps/wbs/fe-01/tsconfig.e2e.json \
  tools/tool-devsync/tsconfig.spec.json; do
  test -f "$project"
  name=$(printf '%s' "$project" | tr '/' '_')
  env -u CLAUDECODE -u AGENT bunx di-bag-codemod@0.1.0 --project "$project" --write \
    --report "$TMPDIR/evidence/codemod-$name.json" > "$TMPDIR/evidence/codemod-$name.log" 2>&1 < /dev/null
  printf '%s | %s\n' "$project" "$(tail -n 1 "$TMPDIR/evidence/codemod-$name.log")"
done
EOF
cat > "$TMPDIR/fault-loop.sh" <<'EOF'
#!/usr/bin/env bash
# Runs every fault record in $1 (six lines each: id, expected outcome, runner, directory,
# test file, named test; for the tsc-core runner the named test is a diagnostic substring) against the patch "$TMPDIR/mutations/<id>.diff": saves each touched
# file, applies the patch, runs the test file, restores and compares the saved bytes, and only
# then asserts. "fail" requires exit 1 and the named test among the failures; "pass" requires
# exit 0 (a clause-disabled twin). Prints one summary line per record.
set -euo pipefail
records=$1
test -f "$records"
run_file() {
  local runner=$1 dir=$2 file=$3
  case "$runner" in
    bun) (cd "$dir" && env -u CLAUDECODE -u AGENT bun test "./$file") ;;
    bun-devsync) (cd "$dir" && env -u CLAUDECODE -u AGENT bun test --preload ../test/scratch/preload.ts "./$file") ;;
    vitest) (cd "$dir" && env -u CLAUDECODE -u CLAUDE_CODE_ENTRYPOINT -u AGENT TZ=UTC bunx vitest run --no-file-parallelism --maxWorkers=1 "$file") ;;
    vitest-budget) (cd "$dir" && env -u CLAUDECODE -u CLAUDE_CODE_ENTRYPOINT -u AGENT TZ=UTC bunx vitest run --no-file-parallelism --maxWorkers=1 "$file" -t 'hands DI Bag the budget') ;;
    tsc-core) env -u CLAUDECODE -u AGENT bunx tsc --build --force libs/wbs/application/core/tsconfig.json ;;
    *) echo "unknown runner $runner" >&2; return 2 ;;
  esac
}
while IFS= read -r id && IFS= read -r expect && IFS= read -r runner && IFS= read -r dir \
  && IFS= read -r file && IFS= read -r title; do
  patch="$TMPDIR/mutations/$id.diff"
  test -f "$patch"
  mapfile -t touched < <(sed -n 's#^+++ b/##p' "$patch")
  test "${#touched[@]}" -gt 0
  mkdir -p "$TMPDIR/passing/$id"
  for path in "${touched[@]}"; do
    test -f "$path"
    mkdir -p "$TMPDIR/passing/$id/$(dirname "$path")"
    cp "$path" "$TMPDIR/passing/$id/$path"
  done
  cp "$patch" "$TMPDIR/evidence/$id.diff"
  git apply --unidiff-zero --check "$patch" < /dev/null
  git apply --unidiff-zero "$patch" < /dev/null
  if run_file "$runner" "$dir" "$file" > "$TMPDIR/evidence/$id.log" 2>&1 < /dev/null
  then status=0; else status=$?; fi
  echo "status=$status" >> "$TMPDIR/evidence/$id.log"
  for path in "${touched[@]}"; do
    cp "$TMPDIR/passing/$id/$path" "$path"
    cmp "$path" "$TMPDIR/passing/$id/$path"
  done
  if run_file "$runner" "$dir" "$file" > "$TMPDIR/evidence/$id-restored.log" 2>&1 < /dev/null; then restored=0; else restored=$?; fi
  echo "status=$restored" >> "$TMPDIR/evidence/$id-restored.log"
  test "$restored" -eq 0
  plain=$(sed 's/\x1b\[[0-9;]*m//g' "$TMPDIR/evidence/$id.log")
  if [ "$expect" = fail ]; then
    # tsc reports diagnostics with exit 2; the test runners with exit 1.
    if [ "$runner" = tsc-core ]; then test "$status" -eq 2; else test "$status" -eq 1; fi
    if hits=$(grep -F -- "$title" <<< "$plain"); then :; else rc=$?; test "$rc" -eq 1; hits=''; fi
    if named=$(grep -cE '^\(fail\) |×| FAIL |error TS' <<< "$hits"); then :; else rc=$?; test "$rc" -eq 1; fi
    test "$named" -gt 0
  else
    test "$status" -eq 0
  fi
  if counts=$(grep -E '^ *[0-9]+ (pass|fail)$|Tests  ' <<< "$plain"); then :; else rc=$?; test "$rc" -eq 1; fi
  counts=$(tr -s ' ' <<< "$counts" | tr '\n' ' ')
  printf '%s | %s | status=%s | %s\n' "$id" "$expect" "$status" "$counts"
done < "$records"
EOF
packet=docs/superpowers/plans/2026-09-25-batch-7/140-3-di-bag-migration.md
test -f "$packet"
mkdir -p "$TMPDIR/patches" "$TMPDIR/mutations"
bash "$(dirname "$packet")/unpack-di-bag-patches.sh" "$TMPDIR"
count=$(find "$TMPDIR/patches" -name '*.diff' | wc -l)
echo "patches=$count"
test "$count" -eq 7
count=$(find "$TMPDIR/mutations" -name '*.diff' | wc -l)
echo "mutations=$count"
test "$count" -eq 169
bash -n "$TMPDIR/fault-loop.sh"
```

Expected: `patches=7`, `mutations=169`, exit 0, on a first run and on any rerun in the
same `$TMPDIR`. **Applying section 7.N** always means exactly this, never a hand edit:

```sh
set -euo pipefail
git apply --check "$TMPDIR/patches/NN.diff"
git apply "$TMPDIR/patches/NN.diff"
```

`git apply` without `--index` writes only the working tree. 7.1 is `01.diff` … 7.7 is `07.diff`.

**0c. The strict OpenSpec baseline**, in every slice, with the README's block (section 9.2), plus
the totals line:

```sh
set -euo pipefail
report=$(mktemp "$TMPDIR/evidence/openspec-base.XXXXXX.json")
env -u CLAUDECODE -u AGENT OPENSPEC_TELEMETRY=0 bunx @fission-ai/openspec@1.12.0 validate --all --json > "$report"
jq -s -e -f bin/openspec-validation.jq "$report" >/dev/null
jq -c '.summary.totals' "$report" | tee "$TMPDIR/evidence/openspec-base-totals.txt"
```

Record `items` as **O**. Rehearsed: 115 before slice 1, 116 from slice 1 on.

### Slice 1 — the intent

Owns (5 paths), all under `openspec/changes/migrate-di-bag/`: `.openspec.yaml`, `proposal.md`,
`specs/di-bag-library/spec.md`, `tasks.md`, `verify.md`.

- [ ] 1. Step 0 (0a, 0b, 0c). Stop if `openspec/changes/migrate-di-bag` already exists.
- [ ] 2. Create the change with the README's standard block:

  ```sh
  set -euo pipefail
  test ! -e openspec/changes/migrate-di-bag
  env -u CLAUDECODE -u AGENT OPENSPEC_TELEMETRY=0 bunx @fission-ai/openspec@1.12.0 new change migrate-di-bag --schema sdd-lean
  grep -n "schema: sdd-lean" openspec/changes/migrate-di-bag/.openspec.yaml
  ```

  Expected: `Created change 'migrate-di-bag'`, then `1:schema: sdd-lean`. The file's second line is
  `created: <the observed date>`; leave it as the command wrote it.

- [ ] 3. Apply section 7.1.
- [ ] 4. The strict OpenSpec block again, as step 0c with `openspec-s1` for `openspec-base`.
      Expected: exit 0, `items` = **O + 1**, `passed` = `items`, `failed` 0; and
      `jq -c '.items[] | select(.id == "migrate-di-bag") | .valid'` on the report prints `true`.
      Rehearsed: `{"items":116,"passed":116,"failed":0}`.
- [ ] 5. Append this slice's `verify.md` entry (section "Verification record entries"), then
      Prettier over the five owned paths and the hand-over:

  ```sh
  set -euo pipefail
  d=openspec/changes/migrate-di-bag
  printf '%s\n' "$d/.openspec.yaml" "$d/proposal.md" "$d/specs/di-bag-library/spec.md" \
    "$d/tasks.md" "$d/verify.md" > "$TMPDIR/owned.txt"
  # shellcheck disable=SC2046 # fixed repository paths without spaces
  env -u CLAUDECODE -u AGENT GSETTINGS_BACKEND=memory bunx prettier --write $(cat "$TMPDIR/owned.txt")
  # shellcheck disable=SC2046
  env -u CLAUDECODE -u AGENT GSETTINGS_BACKEND=memory bunx prettier --check $(cat "$TMPDIR/owned.txt")
  git status --porcelain --untracked-files=all > "$TMPDIR/evidence/status-after.txt"
  cut -c4- "$TMPDIR/evidence/status-after.txt" | sort > "$TMPDIR/evidence/status-paths.txt"
  sort "$TMPDIR/owned.txt" > "$TMPDIR/evidence/owned-sorted.txt"
  diff "$TMPDIR/evidence/owned-sorted.txt" "$TMPDIR/evidence/status-paths.txt"
  ```

  Expected: `All matched files use Prettier code style!`, and the `diff` prints nothing: five `??`
  paths.

Planner commit subject: `docs(openspec): intent and spec for moving di-bag to 0.5.0`.

### Slice 2 — the codemod, the pin, the residual; one green commit

Owns (83 paths): the 82 paths reconstructed in step 8, and the
change's `verify.md`.

**Network: on**, restricted to `registry.npmjs.org` — step 2 reads package metadata, step 4's
`bunx` fetches `di-bag-codemod@0.1.0` and its `typescript` if the Bun cache lacks them, and step 5's
install fetches the `di-bag@0.5.0` tarball if the cache lacks it. Nx may attempt its analytics host;
the network policy denies that request. Nothing else needs network access.

- [ ] 1. Step 0, then the baselines, before any edit:

  ```sh
  set -euo pipefail
  grep -h '"version"' node_modules/di-bag/package.json | tee "$TMPDIR/evidence/di-bag-before.txt"
  grep -q '"version": "0.4.0"' node_modules/di-bag/package.json
  bash "$TMPDIR/suites.sh" base
  bash "$TMPDIR/run-check.sh" base-typecheck env -u CLAUDECODE -u AGENT NX_DAEMON=false bunx nx run-many -t typecheck \
    -p wbs-core wbs-be-01 wbs-fe-01 tool-devsync --skip-nx-cache
  for check in base-devsync base-core base-backend base-frontend base-typecheck; do
    bash "$TMPDIR/expect-status.sh" "$check" 0
  done
  ```

  Expected: `"version": "0.4.0",`, each `status=0`; rehearsed: devsync `25 pass`, core `626 pass`,
  backend `36 pass`, frontend `Test Files 25 passed (25)` `Tests 222 passed (222)`, typecheck
  `Successfully ran target typecheck for 4 projects and 1 task they depend on`. Record each as that
  suite's **N**. The codemod needs 0.4.0 installed: any other version is a stop (section 10).

- [ ] 2. **The registry, read again** (network):

  ```sh
  set -euo pipefail
  env -u CLAUDECODE -u AGENT bun -e '
  const bag = await (await fetch("https://registry.npmjs.org/di-bag")).json();
  console.log("di-bag latest", bag["dist-tags"].latest);
  for (const v of ["0.4.0", "0.5.0"]) {
    const m = bag.versions[v];
    console.log("di-bag", v, bag.time[v], JSON.stringify({ dependencies: m.dependencies ?? null, peerDependencies: m.peerDependencies ?? null, engines: m.engines ?? null, exports: Object.keys(m.exports) }));
  }
  const mod = await (await fetch("https://registry.npmjs.org/di-bag-codemod")).json();
  const cm = mod.versions["0.1.0"];
  console.log("di-bag-codemod latest", mod["dist-tags"].latest, JSON.stringify({ dependencies: cm.dependencies, bin: Object.keys(cm.bin) }));
  ' | tee "$TMPDIR/evidence/registry.txt"
  ```

  Expected, exactly these four lines (observed 2026-09-25):

  ```text
  di-bag latest 0.5.0
  di-bag 0.4.0 2026-09-19T07:24:07.081Z {"dependencies":null,"peerDependencies":null,"engines":null,"exports":[".","./node"]}
  di-bag 0.5.0 2026-09-25T17:07:39.729Z {"dependencies":null,"peerDependencies":null,"engines":null,"exports":["."]}
  di-bag-codemod latest 0.1.0 {"dependencies":{"typescript":"^6.0.3"},"bin":["di-bag-codemod"]}
  ```

  A newer `latest` of either package, or any dependency, peer or engine on 0.5.0, is a stop.

- [ ] 3. Nothing to do here: the codemod runs against the tree exactly as step 0 found it.
- [ ] 4. **The codemod** (network), with 0.4.0 still installed, then the paths it wrote:

  ```sh
  set -euo pipefail
  bash "$TMPDIR/codemod.sh" | tee "$TMPDIR/evidence/codemod-summary.txt"
  git status --porcelain --untracked-files=all > "$TMPDIR/evidence/codemod-status.txt"
  if other=$(grep -v '^ M ' "$TMPDIR/evidence/codemod-status.txt"); then
    printf 'not a modification: %s\n' "$other" >&2
    exit 1
  else
    rc=$?
    test "$rc" -eq 1
  fi
  cut -c4- "$TMPDIR/evidence/codemod-status.txt" | sort > "$TMPDIR/evidence/codemod-paths.txt"
  wc -l < "$TMPDIR/evidence/codemod-paths.txt"
  sha256sum < "$TMPDIR/evidence/codemod-paths.txt"
  ```

  Expected, exactly (rehearsed twice, in two clones):

  ```text
  libs/wbs/application/core/tsconfig.spec.json | 45 files, 434 rewrites, 31 manual items (TypeScript 6.0.3, project)
  libs/wbs/application/core/tsconfig.lib.json | 0 files, 0 rewrites, 29 manual items (TypeScript 6.0.3, project)
  apps/wbs/be-01/tsconfig.spec.json | 11 files, 113 rewrites, 35 manual items (TypeScript 6.0.3, project)
  apps/wbs/be-01/tsconfig.lib.json | 0 files, 0 rewrites, 35 manual items (TypeScript 6.0.3, project)
  apps/wbs/fe-01/tsconfig.spec.json | 18 files, 149 rewrites, 22 manual items (TypeScript 6.0.3, project)
  apps/wbs/fe-01/tsconfig.app.json | 0 files, 0 rewrites, 8 manual items (TypeScript 6.0.3, project)
  apps/wbs/fe-01/tsconfig.e2e.json | 2 files, 11 rewrites, 11 manual items (TypeScript 6.0.3, project)
  tools/tool-devsync/tsconfig.spec.json | 1 files, 2 rewrites, 0 manual items (TypeScript 6.0.3, project)
  77
  900a70bbaf29c7a62721a11c29eaa082c73cc0c5d896e5ba2e0b9dcc32471590  -
  ```

  Any other line is a stop: the codemod's output is what every later diff is written against.

- [ ] 5. Apply section 7.2 (the pin), then **install** and prove what it installed:

  ```sh
  set -euo pipefail
  git apply --check "$TMPDIR/patches/02.diff"
  git apply "$TMPDIR/patches/02.diff"
  bash "$TMPDIR/run-check.sh" install env -u CLAUDECODE -u AGENT GSETTINGS_BACKEND=memory \
    bun install --frozen-lockfile
  bash "$TMPDIR/expect-status.sh" install 0
  grep -h '"version"' node_modules/di-bag/package.json | tee "$TMPDIR/evidence/di-bag-after.txt"
  grep -q '"version": "0.5.0"' node_modules/di-bag/package.json
  git diff --stat -- package.json bun.lock
  ```

  Expected: `install | … status=0` (rehearsed `1 package installed`), `"version": "0.5.0",`, then
  `2 files changed, 3 insertions(+), 3 deletions(-)`.

- [ ] 6. **Prettier over exactly the codemod's paths**, then the residual test side:

  ```sh
  set -euo pipefail
  # shellcheck disable=SC2046 # fixed repository paths without spaces
  env -u CLAUDECODE -u AGENT GSETTINGS_BACKEND=memory bunx prettier --write $(cat "$TMPDIR/evidence/codemod-paths.txt") > "$TMPDIR/evidence/codemod-prettier.log"
  git apply --check "$TMPDIR/patches/03.diff"
  git apply "$TMPDIR/patches/03.diff"
  ```

  Expected: exit 0. A `git apply --check` refusal here means the codemod or Prettier produced other
  bytes than the rehearsal's: a stop.

- [ ] 7. **Red checkpoint:**

  ```sh
  set -euo pipefail
  bash "$TMPDIR/suites.sh" red
  bash "$TMPDIR/run-check.sh" red-typecheck env -u CLAUDECODE -u AGENT NX_DAEMON=false bunx nx run-many -t typecheck \
    -p wbs-core wbs-be-01 wbs-fe-01 tool-devsync --skip-nx-cache
  for check in red-devsync red-core red-backend; do bash "$TMPDIR/expect-status.sh" "$check" 0; done
  bash "$TMPDIR/expect-status.sh" red-frontend 1
  log="$TMPDIR/evidence/red-typecheck.log"
  test -f "$log"
  test "$(tail -n 1 "$log")" != "status=0"
  sed 's/\x1b\[[0-9;]*m//g' "$log" > "$TMPDIR/evidence/red-typecheck.plain.log"
  grep -oE '^apps/wbs/fe-01/src/runtime/[a-z-]+\.(test\.)?ts\([0-9]+,[0-9]+\): error TS[0-9]+' \
    "$TMPDIR/evidence/red-typecheck.plain.log" | sort -u | tee "$TMPDIR/evidence/red-typecheck.errors.txt"
  test "$(wc -l < "$TMPDIR/evidence/red-typecheck.errors.txt")" -eq 7
  # tsc reports a production file once per tsconfig that includes it; every report must be in the
  # four named files.
  if grep '): error TS' "$TMPDIR/evidence/red-typecheck.plain.log" > "$TMPDIR/evidence/red-typecheck.all.txt"; then :; else rc=$?; test "$rc" -eq 1; fi
  test -s "$TMPDIR/evidence/red-typecheck.all.txt"
  if outside=$(grep -vE '^apps/wbs/fe-01/src/runtime/(application-runtime|application-runtime\.test|project-runtime|session-runtime)\.ts\(' "$TMPDIR/evidence/red-typecheck.all.txt"); then
    printf 'a diagnostic outside the four files: %s\n' "$outside" >&2
    exit 1
  else
    rc=$?
    test "$rc" -eq 1
  fi
  if dicaught=$(grep -c 'DI_BAG_INVALID_ARGUMENT: invalid close options' "$TMPDIR/evidence/red-frontend.log"); then :; else rc=$?; test "$rc" -eq 1; fi
  echo "invalid-close-options lines: $dicaught"
  test "$dicaught" -gt 0
  ```

  Expected, and rehearsed:

  | Suite     | Red                                                                                  | The fact it fails on                                                                                                                                                                                                                                                                                                                                                                           |
  | --------- | ------------------------------------------------------------------------------------ | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
  | devsync   | `status=0`, N (25)                                                                   | — the pin and the label cast are already 0.5.0 on both sides                                                                                                                                                                                                                                                                                                                                   |
  | core      | `status=0`, N (626)                                                                  | — the core's production side changes only JSDoc                                                                                                                                                                                                                                                                                                                                                |
  | backend   | `status=0`, N (36)                                                                   | — the same                                                                                                                                                                                                                                                                                                                                                                                     |
  | frontend  | `status=1`; rehearsed `14 failed \| 11 passed (25)`, `94 failed \| 130 passed (224)` | `acquireTransactionally` still hands DI Bag the lifetime's `{ timeoutMs }`: 35 failures read `Error: DI_BAG_INVALID_ARGUMENT: invalid close options`, the rest are their downstream (`expected 'fatal' to be 'empty'`, a model property failing after 1 or 2 tests)                                                                                                                            |
  | typecheck | non-zero, `Failed tasks: - wbs-fe-01:typecheck`                                      | seven distinct `TS2345` diagnostics (13 lines: each production file is reported once per tsconfig that includes it), all passing a DI Bag `Container` (or the test's `{ close(options: { waitTimeoutMs }) }` graph) where `ClosableGraph` still wants `{ timeoutMs }`: four in `application-runtime.test.ts`, one each in `application-runtime.ts`, `project-runtime.ts`, `session-runtime.ts` |

  The exact frontend counts may move by a few between runs of a timing-sensitive file; what is a
  stop is a frontend `status=0`, a typecheck that passes, a typecheck error outside those four files,
  or no `invalid close options` line.

- [ ] 8. Apply section 7.4 (the production side, task 2.1 ticked), then **the content hash**:

  ```sh
  set -euo pipefail
  git apply --check "$TMPDIR/patches/04.diff"
  git apply "$TMPDIR/patches/04.diff"
  bun docs/superpowers/plans/2026-09-25-batch-7/slice-paths.ts \
    d3cf911d4fece6eb7bf3d2feb2881fc17de6477507e6e755cbdad8517c3ed726 \
    "$TMPDIR/evidence/codemod-paths.txt" "$TMPDIR/patches/"{02,03,04}.diff \
    > "$TMPDIR/evidence/owned-expected.txt"
  test "$(wc -l < "$TMPDIR/evidence/owned-expected.txt")" -eq 82
  git status --porcelain --untracked-files=all | cut -c4- | sort > "$TMPDIR/evidence/owned-hashed.txt"
  diff "$TMPDIR/evidence/owned-expected.txt" "$TMPDIR/evidence/owned-hashed.txt"
  while IFS= read -r path; do
    test -f "$path"
    sha256sum "$path"
  done < "$TMPDIR/evidence/owned-hashed.txt" > "$TMPDIR/evidence/owned-sha256.txt"
  sha256sum < "$TMPDIR/evidence/owned-sha256.txt" | tee "$TMPDIR/evidence/tree-hash.txt"
  grep -q '^858e7d973fdbdc3fac6823dd87184e68a7b221d7b32bd8da3e22e3f6e1460244 ' "$TMPDIR/evidence/tree-hash.txt"
  ```

  Expected: exit 0, `diff` silent (`verify.md` has no entry yet, so the 82 paths are exactly the
  list), and `858e7d973fdbdc3fac6823dd87184e68a7b221d7b32bd8da3e22e3f6e1460244  -`. **A different
  hash is a stop** (section 10): report `owned-sha256.txt`, and the planner compares it with the
  rehearsal's per-file hashes.

- [ ] 9. **Green checkpoint**, then **the registry probe on Bun and both compilers.** The probe
      lives under `$TMPDIR`, beside a symbolic link to this clone's `node_modules`, so it resolves
      exactly what the repository installed and adds nothing to the working tree. The link is read
      only: nothing is installed through it.

  ```sh
  set -euo pipefail
  bash "$TMPDIR/suites.sh" green
  bash "$TMPDIR/run-check.sh" green-typecheck env -u CLAUDECODE -u AGENT NX_DAEMON=false bunx nx run-many -t typecheck \
    -p wbs-core wbs-be-01 wbs-fe-01 tool-devsync --skip-nx-cache
  bash "$TMPDIR/run-check.sh" green-lint env -u CLAUDECODE -u AGENT NX_DAEMON=false bunx nx run-many -t lint \
    -p wbs-core wbs-be-01 wbs-fe-01 tool-devsync --skip-nx-cache
  bash "$TMPDIR/run-check.sh" green-modules env -u CLAUDECODE -u AGENT NX_DAEMON=false bunx nx run wbs-fe-01:typecheck:module --skip-nx-cache
  for check in green-devsync green-core green-backend green-frontend green-typecheck green-lint green-modules; do
    bash "$TMPDIR/expect-status.sh" "$check" 0
  done
  probe="$TMPDIR/registry-probe"
  mkdir -p "$probe"
  ln -sfn "$PWD/node_modules" "$probe/node_modules"
  cat > "$probe/tsconfig.json" <<'EOF'
  {
    "compilerOptions": {
      "strict": true,
      "noEmit": true,
      "target": "ES2022",
      "module": "ESNext",
      "moduleResolution": "bundler",
      "lib": ["ES2022", "DOM"],
      "types": [],
      "skipLibCheck": false
    },
    "files": ["registry-probe.ts"]
  }
  EOF
  cat > "$probe/registry-probe.ts" <<'EOF'
  import { DiBag, DiBagCloseCancelledError, DiBagDisposalError } from 'di-bag';

  function check(fact: string, holds: boolean): void {
    if (!holds) throw new Error(`probe: ${fact} does not hold`);
    console.log(`ok ${fact}`);
  }

  async function refusalOf(pending: Promise<unknown>): Promise<unknown> {
    return await pending.then(
      () => null,
      (thrown: unknown) => thrown,
    );
  }

  const inner = DiBag.createBuilder()
    .withServices({ secret: DiBag.createProvider(() => 41, { factoryReturnKind: 'sync-value' }) })
    .withServices({
      answer: DiBag.createProvider(({ secret }: { secret: number }) => secret + 1, {
        factoryReturnKind: 'sync-value',
      }),
    })
    .buildModule({ exportedServiceKeys: ['answer'], moduleLabel: 'backend.probe' });
  const host = DiBag.createBuilder().withInstalledModules([inner]).buildContainer();
  check('a sealed module resolves its export', host.resolve('answer') === 42);
  const labels = host.graphSnapshot().bindings.map((binding) => binding.bindingLabel);
  check('a private binding carries the module label', labels.includes('backend.probe/secret'));
  const unknown = (() => {
    try {
      (host as unknown as { resolve: (key: string) => unknown }).resolve('secret');
      return '';
    } catch (thrown: unknown) {
      return String(thrown);
    }
  })();
  check('a private key answers DI_BAG_UNKNOWN_SERVICE_KEY', unknown.includes('DI_BAG_UNKNOWN_SERVICE_KEY'));
  check('the module keeps no public label', !Object.keys(inner).includes('label') && !('moduleLabel' in inner));

  const stuck = DiBag.createBuilder()
    .withServices({
      held: DiBag.providerWithDisposal({
        provider: DiBag.createProvider(() => 'held', { factoryReturnKind: 'sync-value' }),
        disposeService: () => new Promise<void>(() => undefined),
      }),
    })
    .buildContainer();
  stuck.resolve('held');
  const expiry = await refusalOf(stuck.close({ waitTimeoutMs: 20 }));
  check('a close past its budget is DiBagCloseCancelledError', expiry instanceof DiBagCloseCancelledError);
  check(
    'the refusal names its wait budget and keeps the disposal promise',
    expiry instanceof DiBagCloseCancelledError &&
      expiry.details.waitTimeoutMs === 20 &&
      expiry.disposalPromise instanceof Promise,
  );
  const legacy = await refusalOf(
    (stuck as unknown as { close: (options: object) => Promise<void> }).close({ timeoutMs: 20 }),
  );
  check('a 0.4.0 close option is refused', String(legacy).includes('DI_BAG_INVALID_ARGUMENT'));

  const failing = DiBag.createBuilder()
    .withServices({
      held: DiBag.providerWithDisposal({
        provider: DiBag.createProvider(() => 'held', { factoryReturnKind: 'sync-value' }),
        disposeService: () => Promise.reject(new Error('will not let go')),
      }),
    })
    .buildContainer();
  failing.resolve('held');
  const disposal = await refusalOf(failing.close());
  check('a failed disposal is DiBagDisposalError', disposal instanceof DiBagDisposalError);
  check('its code is DI_BAG_DISPOSAL_FAILED', String(disposal).includes('DI_BAG_DISPOSAL_FAILED'));
  const manifest = (await import('di-bag/package.json' as string, { with: { type: 'json' } })) as {
    default: { version: string; exports: Record<string, unknown> };
  };
  check('the installed release is 0.5.0', manifest.default.version === '0.5.0');
  check('the root is the only entry point', Object.keys(manifest.default.exports).join() === '.');
  EOF
  test "$(tail -n 1 "$probe/registry-probe.ts")" = "check('the root is the only entry point', Object.keys(manifest.default.exports).join() === '.');"
  bash "$TMPDIR/run-check.sh" probe-bun env -u CLAUDECODE -u AGENT bun "$probe/registry-probe.ts"
  bash "$TMPDIR/run-check.sh" probe-tsc7 node_modules/.bin/tsc -p "$probe/tsconfig.json"
  bash "$TMPDIR/run-check.sh" probe-tsc6 node_modules/.bin/tsc6 -p "$probe/tsconfig.json"
  node_modules/.bin/tsc --version
  node_modules/.bin/tsc6 --version
  for check in probe-bun probe-tsc7 probe-tsc6; do bash "$TMPDIR/expect-status.sh" "$check" 0; done
  grep -v '^status=' "$TMPDIR/evidence/probe-bun.log"
  ```

  Expected `status=0` everywhere, with devsync, core and backend = **N** (25, 626, 36), frontend
  `Test Files 25 passed (25)` and `Tests` = **N + 2** (224: the two budget tests), typecheck
  `Successfully ran target typecheck for 4 projects and 1 task they depend on`, lint `Successfully
ran target lint for 4 projects`; `Version 7.0.2` and `Version 6.0.3`; both compilers silent; and
  the Bun run prints exactly (rehearsed 2026-09-25):

  ```text
  ok a sealed module resolves its export
  ok a private binding carries the module label
  ok a private key answers DI_BAG_UNKNOWN_SERVICE_KEY
  ok the module keeps no public label
  ok a close past its budget is DiBagCloseCancelledError
  ok the refusal names its wait budget and keeps the disposal promise
  ok a 0.4.0 close option is refused
  ok a failed disposal is DiBagDisposalError
  ok its code is DI_BAG_DISPOSAL_FAILED
  ok the installed release is 0.5.0
  ok the root is the only entry point
  ```

  A lint finding that is only `simple-import-sort` or `prettier/prettier` is fixed with
  `bunx eslint --fix <file>` (preamble rule 17) — then step 8's hash no longer matches, which is a
  stop: report it rather than fix it, because the rehearsal's tree passed lint as it stands.

- [ ] 10. The strict OpenSpec block (step 0c, named `openspec-s2`): `items` = **O**, all passed.
- [ ] 11. Append this slice's `verify.md` entry, then Prettier and the hand-over. `bun.lock` has no
      Prettier parser and is left out of the Prettier list, not out of the path list:

  ```sh
  set -euo pipefail
  { cat "$TMPDIR/evidence/owned-expected.txt"; echo openspec/changes/migrate-di-bag/verify.md; } \
    | sort > "$TMPDIR/owned.txt"
  grep -vx 'bun.lock' "$TMPDIR/owned.txt" > "$TMPDIR/prettier.txt"
  test "$(wc -l < "$TMPDIR/prettier.txt")" -eq 82
  # shellcheck disable=SC2046 # fixed repository paths without spaces
  env -u CLAUDECODE -u AGENT GSETTINGS_BACKEND=memory bunx prettier --check $(cat "$TMPDIR/prettier.txt")
  git status --porcelain --untracked-files=all > "$TMPDIR/evidence/status-after.txt"
  cut -c4- "$TMPDIR/evidence/status-after.txt" | sort > "$TMPDIR/evidence/status-paths.txt"
  diff "$TMPDIR/owned.txt" "$TMPDIR/evidence/status-paths.txt"
  ```

  Expected: `All matched files use Prettier code style!` (a `--check`, not a `--write`: a write
  would move the hash; if `verify.md` alone needs formatting, run `--write` on it only and rerun), and
  the `diff` prints nothing: 83 ` M` paths.

Planner commit subject: `build(deps): move di-bag to 0.5.0 through its codemod and a residual edit`.

#### The owned paths of slice 2

Step 8 reconstructs the 82 paths from the codemod output and patches 02–04. The hand-over adds `verify.md`. To inspect the [recorded slice](https://github.com/Prosperous-Unification/puni-00/commit/fa2a3911f513384470a72f04ed780356970766d2), exclude this plan and `openspec/changes/migrate-di-bag/verify.md` from its diff.

### Slice 3 — the new negatives

Owns (6 paths): `apps/wbs/fe-01/src/runtime/application-runtime.ts`,
`apps/wbs/fe-01/src/runtime/application-runtime.test.ts`,
`apps/wbs/fe-01/browser-packages.test.ts`, `tools/tool-devsync/src/toolchain-pins.test.ts` (all
four `Proof:` comments only), and the change's `tasks.md` and `verify.md`. The planner adds two more
in the same commit after section 8.4: `apps/wbs/fe-01/e2e/browser-packages.spec.ts` and
`apps/wbs/fe-01/e2e/fault-boundary.spec.ts` (`Proof:` comments only).

- [ ] 1. Step 0, then the baselines:

  ```sh
  set -euo pipefail
  grep -q '"version": "0.5.0"' node_modules/di-bag/package.json
  bash "$TMPDIR/suites.sh" base
  for check in base-devsync base-core base-backend base-frontend; do
    bash "$TMPDIR/expect-status.sh" "$check" 0
  done
  ```

  Expected every suite `status=0` at slice 2's green counts (rehearsed 25, 626, 36, 25·224). **A
  clone whose `node_modules` still holds 0.4.0** (the attempt was resumed without an install) fails
  the first line: run `env -u CLAUDECODE -u AGENT bun install --frozen-lockfile` once, record it,
  and rerun this step. The install must succeed offline from the Bun cache (slice 3 has no
  network); needing the network is a stop.

- [ ] 2. Section 8.1's faults with section 8's procedure: every fault observed first, each restored
      and compared, then the `Proof:` comments at the sites 8.1 names.
- [ ] 3. Apply section 7.5 (task 3.1 ticked).
- [ ] 4. Rerun the suites and the lint and typecheck of the two touched projects:

  ```sh
  set -euo pipefail
  bash "$TMPDIR/suites.sh" final
  bash "$TMPDIR/run-check.sh" s3-lint env -u CLAUDECODE -u AGENT NX_DAEMON=false bunx nx run-many -t lint \
    -p wbs-fe-01 tool-devsync --skip-nx-cache
  bash "$TMPDIR/run-check.sh" s3-typecheck env -u CLAUDECODE -u AGENT NX_DAEMON=false bunx nx run-many -t typecheck \
    -p wbs-fe-01 tool-devsync --skip-nx-cache
  for check in final-devsync final-core final-backend final-frontend s3-lint s3-typecheck; do
    bash "$TMPDIR/expect-status.sh" "$check" 0
  done
  ```

  Expected: every suite at its step-1 count, lint and typecheck `status=0`.

- [ ] 5. Append this slice's `verify.md` entry; Prettier over the five owned paths; the hand-over:

  ```sh
  set -euo pipefail
  printf '%s\n' \
    apps/wbs/fe-01/browser-packages.test.ts \
    apps/wbs/fe-01/src/runtime/application-runtime.ts \
    apps/wbs/fe-01/src/runtime/application-runtime.test.ts \
    openspec/changes/migrate-di-bag/tasks.md \
    openspec/changes/migrate-di-bag/verify.md \
    tools/tool-devsync/src/toolchain-pins.test.ts \
    > "$TMPDIR/owned.txt"
  # shellcheck disable=SC2046 # fixed repository paths without spaces
  env -u CLAUDECODE -u AGENT GSETTINGS_BACKEND=memory bunx prettier --write $(cat "$TMPDIR/owned.txt")
  # shellcheck disable=SC2046
  env -u CLAUDECODE -u AGENT GSETTINGS_BACKEND=memory bunx prettier --check $(cat "$TMPDIR/owned.txt")
  git status --porcelain --untracked-files=all > "$TMPDIR/evidence/status-after.txt"
  cut -c4- "$TMPDIR/evidence/status-after.txt" | sort > "$TMPDIR/evidence/status-paths.txt"
  sort "$TMPDIR/owned.txt" > "$TMPDIR/evidence/owned-sorted.txt"
  diff "$TMPDIR/evidence/owned-sorted.txt" "$TMPDIR/evidence/status-paths.txt"
  ```

  Expected: six ` M` paths, the `diff` silent.

Planner, before committing: section 8.4 in Chromium, then its two `Proof:` comments, then
`prettier --check` on the two spec files. Planner commit subject:
`test(runtime): prove the close budget reaches di-bag and the browser entry holds on 0.5.0`.

### Slice 4 — the recorded example faults, observed again, and the records

Owns (5 paths): `docs/superpowers/plans/2026-09-17-personal-package-adoption.md`,
`openspec/changes/adopt-di-composition/design.md`,
`openspec/changes/adopt-di-composition/specs/di-composition/spec.md`, and the change's `tasks.md`
and `verify.md`… and nothing else: **no `Proof:` comment is written or changed in this slice.**
Each fault's observation goes into `verify.md`, dated with the observed date.

- [ ] 1. Step 0, then the baselines as slice 3 step 1 (the same four suites, `status=0`, rehearsed
      25, 626, 36, 25·224).
- [ ] 2. Section 8.2's offline faults with section 8's procedure (75 records). Rehearsed wall time:
      about 13 minutes; the loop prints one line per fault as it goes.
- [ ] 3. Apply section 7.6 (the records, task 3.2 ticked).
- [ ] 4. The strict OpenSpec block (named `openspec-s4`): `items` = **O**, all passed.
- [ ] 5. Append this slice's `verify.md` entry; Prettier over the five owned paths; the hand-over as
      slice 3 step 5 with this list:

  ```sh
  set -euo pipefail
  printf '%s\n' \
    docs/superpowers/plans/2026-09-17-personal-package-adoption.md \
    openspec/changes/adopt-di-composition/design.md \
    openspec/changes/adopt-di-composition/specs/di-composition/spec.md \
    openspec/changes/migrate-di-bag/tasks.md \
    openspec/changes/migrate-di-bag/verify.md \
    > "$TMPDIR/owned.txt"
  # shellcheck disable=SC2046 # fixed repository paths without spaces
  env -u CLAUDECODE -u AGENT GSETTINGS_BACKEND=memory bunx prettier --write $(cat "$TMPDIR/owned.txt")
  # shellcheck disable=SC2046
  env -u CLAUDECODE -u AGENT GSETTINGS_BACKEND=memory bunx prettier --check $(cat "$TMPDIR/owned.txt")
  git status --porcelain --untracked-files=all > "$TMPDIR/evidence/status-after.txt"
  cut -c4- "$TMPDIR/evidence/status-after.txt" | sort > "$TMPDIR/evidence/status-paths.txt"
  sort "$TMPDIR/owned.txt" > "$TMPDIR/evidence/owned-sorted.txt"
  diff "$TMPDIR/evidence/owned-sorted.txt" "$TMPDIR/evidence/status-paths.txt"
  ```

  Expected: five ` M` paths, the `diff` silent.

Planner commit subject:
`docs(plans): record the di-bag move and observe its recorded faults again on 0.5.0`.

### Slice 5 — the model tests, at their pinned seeds, and every recorded model sabotage

Owns (2 paths): the change's `tasks.md` and `verify.md`.

- [ ] 1. Step 0, then **every model test at its pinned seed**:

  ```sh
  set -euo pipefail
  grep -q '"version": "0.5.0"' node_modules/di-bag/package.json
  (cd apps/wbs/fe-01 && git ls-files 'src/*.model.test.*') > "$TMPDIR/evidence/model-files.txt"
  test "$(wc -l < "$TMPDIR/evidence/model-files.txt")" -eq 11
  # shellcheck disable=SC2046 # fixed repository paths without spaces
  bash "$TMPDIR/run-check.sh" models env -u CLAUDECODE -u CLAUDE_CODE_ENTRYPOINT -u AGENT TZ=UTC bash -c \
    "cd apps/wbs/fe-01 && bunx vitest run --no-file-parallelism --maxWorkers=1 $(tr '\n' ' ' < "$TMPDIR/evidence/model-files.txt")"
  bash "$TMPDIR/expect-status.sh" models 0
  for file in $(cat "$TMPDIR/evidence/model-files.txt"); do
    printf '%s seed=%s runs=%s\n' "$file" \
      "$(grep -oE 'seed: [0-9]+' "apps/wbs/fe-01/$file" | tr '\n' ' ')" \
      "$(grep -oE 'numRuns: [0-9_]+' "apps/wbs/fe-01/$file" | tr '\n' ' ')"
  done | tee "$TMPDIR/evidence/model-seeds.txt"
  ```

  Expected: `models | Test Files 11 passed (11) Tests 12 passed (12) status=0`, and the eleven seed
  lines of section 8.3's first table (every file pins `numRuns: 300`; the seeds are 20260923 for the
  lifetime slot, 20260925 for the theme, 20260924 for the other nine).

- [ ] 2. Section 8.3's faults with section 8's procedure (74 records). Rehearsed wall time:
      about 25 minutes. Then extract every run number:

  ```sh
  set -euo pipefail
  packet=docs/superpowers/plans/2026-09-25-batch-7/140-3-di-bag-migration.md
  while IFS= read -r id && IFS= read -r _ && IFS= read -r _ && IFS= read -r _ && IFS= read -r _ \
    && IFS= read -r _; do
    log="$TMPDIR/evidence/$id.log"
    test -f "$log"
    plain=$(sed 's/\x1b\[[0-9;]*m//g' "$log")
    if run=$(grep -oE 'Property failed after [0-9]+ tests?' <<< "$plain"); then :; else rc=$?; test "$rc" -eq 1; run='example'; fi
    if shrunk=$(grep -oE 'Shrunk [0-9]+ time' <<< "$plain"); then :; else rc=$?; test "$rc" -eq 1; shrunk='-'; fi
    printf '%s | %s | %s\n' "$id" "$run" "$shrunk"
  done < "$TMPDIR/proofs.txt" | tee "$TMPDIR/evidence/model-runs.txt"
  ```

  Expected: one line per record whose run and shrink count equal section 8.3's table. A different run
  number is **not** by itself a stop — the model or its subject may have moved since the sabotage was
  first recorded, which the table's "recorded" column shows where it did — but the fault must fail
  the named property; a green property is a stop.

- [ ] 3. Apply section 7.7 (task 3.3 ticked).
- [ ] 4. Append this slice's `verify.md` entry (every line of `model-runs.txt` and
      `model-seeds.txt`); Prettier over the two owned paths; the hand-over as slice 3 step 5 with
      `openspec/changes/migrate-di-bag/tasks.md` and `openspec/changes/migrate-di-bag/verify.md`.
      Expected: two ` M` paths, the `diff` silent.

Planner commit subject: `test(frontend): observe every model sabotage again on di-bag 0.5.0`.

### Verification record entries

Each slice appends one entry to `openspec/changes/migrate-di-bag/verify.md`, headed
`## Packet 140.3, slice N — <what the slice did>`, containing only its own observations: the
attempt id and starting hash; step 0's baselines as numbers; every command's status; the registry
lines, the codemod's eight summary lines, the red checkpoint's diagnostics, the tree hash and the
probe's output (slice 2); every fault of that slice with its observed diagnostic, and for slice 3
both runs of each clause-disabled pair; the model runs (slice 5); and what stayed **pending planner
verification** (section 9.4). Evidence references are basenames relative to that attempt's evidence
directory, never absolute paths. Dates are the executor's own observed dates.

### Dispatch

One attempt per slice, from the reviewed packet, driven by Codex gpt-6-sol at medium effort in a workspace-write sandbox. The base of slice 1
is planning with this plan branch's commits since `e93a564a0` **cherry-picked in order** (never
the rehearsal branch). Before the first dispatch the planner runs section 9.1's script with
`REAL_BASE=<reviewed-base-sha>`; its `fill=real` output is the dispatch evidence. This block holds
the only absolute paths in this document.

```sh
# Slice 1, from the reviewed base.
EXEC_MODEL=gpt-6-sol EXEC_EFFORT=medium \
  /home/df/wd/puni/puni-plan/exec/run-executor.sh \
  140-3-di-bag-migration 1 <reviewed-base-sha> \
  --driver codex \
  --batch batch-7 --batch-dir docs/superpowers/plans/2026-09-25-batch-7 \
  --slice-note 'reviewed base <reviewed-base-sha>' \
  --preserve evidence

# Slice 2, into the same clone once slice 1 is committed as P1. Network for the registry only.
EXEC_MODEL=gpt-6-sol EXEC_EFFORT=medium \
  /home/df/wd/puni/puni-plan/exec/run-executor.sh \
  140-3-di-bag-migration 2 P1 \
  --driver codex \
  --batch batch-7 --batch-dir docs/superpowers/plans/2026-09-25-batch-7 \
  --resume --require-ancestor P1 --network \
  --slice-note 'reviewed base P1' \
  --preserve evidence

# Slice 3, from P2. The planner runs Chromium afterward, before committing P3.
EXEC_MODEL=gpt-6-sol EXEC_EFFORT=medium \
  /home/df/wd/puni/puni-plan/exec/run-executor.sh \
  140-3-di-bag-migration 3 P2 \
  --driver codex \
  --batch batch-7 --batch-dir docs/superpowers/plans/2026-09-25-batch-7 \
  --resume --require-ancestor P2 \
  --slice-note 'reviewed base P2' \
  --preserve evidence

# Slice 4, from P3. The planner runs the boot checks in §9.4 before committing P4.
EXEC_MODEL=gpt-6-sol EXEC_EFFORT=medium \
  /home/df/wd/puni/puni-plan/exec/run-executor.sh \
  140-3-di-bag-migration 4 P3 \
  --driver codex \
  --batch batch-7 --batch-dir docs/superpowers/plans/2026-09-25-batch-7 \
  --resume --require-ancestor P3 \
  --slice-note 'reviewed base P3' \
  --preserve evidence

# Slice 5, from P4.
EXEC_MODEL=gpt-6-sol EXEC_EFFORT=medium \
  /home/df/wd/puni/puni-plan/exec/run-executor.sh \
  140-3-di-bag-migration 5 P4 \
  --driver codex \
  --batch batch-7 --batch-dir docs/superpowers/plans/2026-09-25-batch-7 \
  --resume --require-ancestor P4 \
  --slice-note 'reviewed base P4' \
  --preserve evidence
```

**A `fill=real` failure is a planner stop**, never a waiver: rebase the rehearsal on the new base
and re-rehearse the affected slices before dispatch. If main moved any of slice 2's 82 paths, the
hash in slice 2 step 8 and every diff after the codemod must be re-rehearsed too.

No `--seed`: no slice reads another attempt's evidence. `--slice-note` is load-bearing: step 0a
reads the reviewed SHA from it. Slice 2's install changes the clone's `node_modules`, which
`--resume` keeps for slices 3 to 5 (their step 1 checks it). Slice 2's `bunx` warms
`di-bag-codemod` into the attempt's `TMPDIR`; no later slice needs it.

## 7. The code

The [patch bundle](140-3-di-bag-patches.tar.gz) contains seven implementation diffs and the 169 fault injections. Step 0b extracts the implementation diffs as `01.diff` … `07.diff`, and section 9.1
applies all of them, in order, with the codemod run between the first and the second, to a tree
extracted from the base, and proves the result equal to the rehearsal's final commit. No diff adds a
`Proof:` comment; the executor writes those after observing its own faults. `bun.lock`'s hunk is
Bun's own output of `bun add --exact di-bag@0.5.0`, including the integrity hash. 7.3 and 7.4 are
written against the codemod's output **after** slice 2 step 6's Prettier pass. The dates in 7.4
(the label check's JSDoc names no date) and 7.6 ("Amendment, 2026-09-25", "Amended 2026-09-25") are
the planner's decision date for this move, not observed dates: the executor keeps them as written.

### 7.1 The OpenSpec change — slice 1

`patches/01.diff`

### 7.2 The pin — slice 2 step 5

`patches/02.diff`

### 7.3 The residual, test side — slice 2 step 6

What the codemod leaves in tests (section 3.2): the 22 `DI_BAG_MISSING_REGISTRATION` assertions,
the 20 `partial.build()` casts and the label check's cast, the 14 test-file non-literal closes and one probe close, the pin, the
`HalfGraph` type, the label check's JSDoc, and the two new budget tests with their helpers.

`patches/03.diff`

### 7.4 The residual, production side, and task 2.1 — slice 2 step 8

`ClosableGraph` and `acquireTransactionally`'s translation (section 3.3); the JSDoc that names a
removed code or call; the three comments the codemod split around `disposeService:` in `boot.ts`,
put back together above it.

`patches/04.diff`

### 7.5 Task 3.1 — slice 3

`patches/05.diff`

### 7.6 The records and task 3.2 — slice 4

`patches/06.diff`

### 7.7 Task 3.3 — slice 5

`patches/07.diff`

## 8. Proofs

Every fault below was injected for real in the rehearsal on 2026-09-25, on the rehearsal commit of
the slice before the one that owns it, the whole test file run, the file restored and compared,
before the next fault. The assigned executor or planner repeats each; in slice 3 it writes a `Proof:` comment **only
after observing its own failure**, dated with its own observed date (`date -u +%F`), and it runs
**all** of a slice's faults first and writes its comments afterwards, so every fault patch still
applies. Slices 4 and 5 write no comment: their observations go into `verify.md`.

**Applying a fault patch** always uses `git apply --unidiff-zero`: each hunk replaces whole lines it
names, and `git apply` finds them at an offset when a comment of unknown length sits above them. A
hunk that only **adds** lines (`@@ -N,0 …`) has nothing to find and lands at line N: every such hunk
here sits in a file no earlier slice of this packet edits, so N holds on the reviewed tree (section
9.1's `fill=1` proves it).

The runner consumes six lines per record. Export the relevant slice’s records before running its checks.

```sh
set -euo pipefail
slice=3 # use 4 or 5 for the later slices
bun docs/superpowers/plans/2026-09-25-batch-7/read-di-bag-proofs.ts "$slice" records > "${TMPDIR:?}/proofs.txt"
```

**First, prove every named test exists** in its file, so no record can pass vacuously:

```sh
set -euo pipefail
while IFS= read -r id && IFS= read -r expect && IFS= read -r runner && IFS= read -r dir \
  && IFS= read -r file && IFS= read -r title; do
  if [ "$runner" = tsc-core ] || [ "$expect" = pass ]; then continue; fi
  test -f "$dir/$file"
  grep -qF -- "$title" "$dir/$file"
done < "$TMPDIR/proofs.txt"
echo "every named test found"
```

**Then every fault, in order**, with the loop step 0b wrote:

```sh
set -euo pipefail
bash "$TMPDIR/fault-loop.sh" "$TMPDIR/proofs.txt" | tee "$TMPDIR/evidence/fault-loop.txt"
```

Expected: one line per record, `<id> | fail | status=1 | …` (or `status=2` for `tsc-core`, `pass |
status=0` for a twin), with the counts its table gives, and exit 0. The loop stops at the first record
whose outcome differs, **after** that file was restored and compared — then preamble rule 20 applies.
Every command reads `/dev/null`. Extra failing tests are recorded, not a stop.

### 8.1 Slice 3 — the budget translation, the browser entry point and the pin

Use slice 3 of the [proof record manifest](di-bag-proof-records.tsv).

Rehearsed on `fa2a3911f` (slice 2), 2026-09-25:

| Id    | Fault                                                                 | Expect | Whole file                   | Observed                                                          |
| ----- | --------------------------------------------------------------------- | ------ | ---------------------------- | ----------------------------------------------------------------- |
| `t1`  | `acquireTransactionally`'s close hands DI Bag `options.timeoutMs + 1` | fail   | `1 failed \| 15 passed (16)` | AssertionError: expected 26 to be 25                              |
| `t1c` | `t1`, with that test's `toBe(25)` weakened to `toBeTypeOf('number')`  | pass   | `16 passed (16)`             | no other clause catches the fault                                 |
| `t2`  | the partial release hands DI Bag `options.timeoutMs + 1`              | fail   | `1 failed \| 15 passed (16)` | AssertionError: expected 31 to be 30                              |
| `t2c` | `t2`, with that test's `toBe(30)` weakened to `toBeTypeOf('number')`  | pass   | `16 passed (16)`             | no other clause catches the fault                                 |
| `t3`  | both close calls reject the numeric budget directly                   | fail   | `2 failed, 14 skipped (16)`  | rejection is not a DI Bag close cancellation                      |
| `t3c` | `t3` with the error-type check removed                                | pass   | `2 passed, 14 skipped (16)`  | the type check alone rejects the bypass                           |
| `b1`  | `import 'node:util/types';` as the browser probe's first line         | fail   | `1 failed \| 2 passed (3)`   | AssertionError: expected [ 'node:util/types' ] to deeply equal [] |
| `b1c` | `b1`, with that assertion weakened to `toBeInstanceOf(Array)`         | pass   | `3 passed (3)`               | no other clause catches the fault                                 |
| `p1`  | `package.json` pins `"di-bag": "0.4.0"`                               | fail   | `19 pass`, `1 fail`          | error: expect(received).toEqual(expected)                         |
| `p1c` | `p1`, with the manifest assertion weakened to `toBeTypeOf('object')`  | pass   | `20 pass`, `0 fail`          | no other clause catches the fault                                 |

**The comments.** Written after all eight runs, as `//` lines directly above the named line, dated
with the observed date, naming the fault and the fact observed, and the twin's outcome:

| Id pair    | Comment above                                                                                        |
| ---------- | ---------------------------------------------------------------------------------------------------- |
| `t1`/`t1c` | `close: (options) => graph.close({ waitTimeoutMs: options.timeoutMs }),` in `acquireTransactionally` |
| `t2`/`t2c` | `graph.close({ waitTimeoutMs: options.timeoutMs }),` inside `new PartialAcquisitionError(…)`         |
| `t3`/`t3c` | `if (!(refusal instanceof DiBagCloseCancelledError)) throw refusal;` in the test helper              |
| `b1`/`b1c` | `expect((await theBundle()).externalizedForBrowser).toEqual([]);`, below the 2026-09-20 comment      |
| `p1`/`p1c` | `expect(pinned).toEqual({ ...OWNER_PACKAGES });`                                                     |

For example, as rehearsed:

```ts
// Proof: on <observed-date-t1>, handing DI Bag `options.timeoutMs + 1` here failed 'hands DI Bag the
// budget of a runtime’s own close' with `expected 26 to be 25`; with that assertion
// weakened to a type check the same fault passed the whole file.
```

#### Proof t1

`mutations/t1.diff`

#### Proof t1c

`mutations/t1c.diff`

#### Proof t2

`mutations/t2.diff`

#### Proof t2c

`mutations/t2c.diff`

#### Proof t3

The production bypass below rejects with the requested number without calling DI Bag at either
close site. Both budget tests must fail because the refusal is not a
`DiBagCloseCancelledError`.

`mutations/t3.diff`

#### Proof t3c

The same bypass with the helper's error-type check removed must pass both tests, isolating
that check as the reason the negative fails.

`mutations/t3c.diff`

#### Proof b1

`mutations/b1.diff`

#### Proof b1c

`mutations/b1c.diff`

#### Proof p1

`mutations/p1.diff`

#### Proof p1c

`mutations/p1c.diff`

### 8.2 Slice 4 — the recorded example faults whose outcome the library decides

What is in, and why: the two sealing facts of every one of the 20 modules (`w-*`: a private key
exported; `l-*`: the label dropped), the same label fault against the label check for the 18 it reads
(`g-*`); the boot graph's disposal and edges (`bs1`–`bs6`, assigned to the planner); the preferences module's disposal and
resolution order (`pf1`, `pf2`); the transaction (`ar1`–`ar3`); the lifetime slot's reading of DI
Bag's close refusal (`ls1`–`ls3`); the label check's own two (`ml1`, `ml2`); the one compile negative
of a module fixture (`ts1`, `ts2`); the delivery rule that `di-bag` is a bag (`d9`); and the four owner
faults whose recorded cause is the library's disposal code (`j-o2`, `j-o4`, `i-o2`, `i-o3`). What is
out: the other `Proof:` comments in the same files, whose fault and assertion are both the
repository's own with no library call deciding the outcome (the installers' enumerated surfaces in
every `check.ts`, a module's service wiring, the owners' generation fences) — the green suites of
slice 2 carry them unchanged. Model sabotages are section 8.3's.

Use slice 4 of the [proof record manifest](di-bag-proof-records.tsv).

Rehearsed on `0bc6a477a` (slice 3), 2026-09-25, every record `status=1` (`status=2` for `ts1`,
`ts2`), restored and `cmp`-identical:

| Id          | Fault                                                                                       | Named test                                                                                   | Whole file                   | Observed                                                                                                                                               |
| ----------- | ------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------- | ---------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `w-auth`    | authentication: `'authOptions'` added to `exportedServiceKeys`                              | keeps its authOptions binding out of a host graph                                            | `7 pass`, `2 fail`           | Expected substring: "DI_BAG_UNKNOWN_SERVICE_KEY: Service \"authOptions\" is not registered."                                                           |
| `l-auth`    | authentication: `moduleLabel` dropped                                                       | labels its private bindings with the module name                                             | `7 pass`, `2 fail`           | Expected to contain: "application.authentication/authOptions"                                                                                          |
| `g-auth`    | authentication: `moduleLabel` dropped, against the label check                              | seals every module under the label its location implies                                      | `4 pass`, `1 fail`           | error: expect(received).toEqual(expected)                                                                                                              |
| `w-brs`     | bounded-replay-sweep: `'retentionOptions'` added to `exportedServiceKeys`                   | keeps its private bindings out of a host graph                                               | `3 pass`, `3 fail`           | Expected substring: "DI_BAG_UNKNOWN_SERVICE_KEY: Service \"retentionOptions\" is not registered."                                                      |
| `l-brs`     | bounded-replay-sweep: `moduleLabel` dropped                                                 | labels its private bindings with the module name                                             | `4 pass`, `2 fail`           | Expected to contain: "application.bounded-replay-sweep/retentionOptions"                                                                               |
| `g-brs`     | bounded-replay-sweep: `moduleLabel` dropped, against the label check                        | seals every module under the label its location implies                                      | `4 pass`, `1 fail`           | error: expect(received).toEqual(expected)                                                                                                              |
| `w-cal`     | calendar-marker: `'calendarMarkerOptions'` added to `exportedServiceKeys`                   | keeps its private bindings out of a host graph                                               | `2 pass`, `3 fail`           | Expected substring: "DI_BAG_UNKNOWN_SERVICE_KEY: Service \"calendarMarkerOptions\" is not registered."                                                 |
| `l-cal`     | calendar-marker: `moduleLabel` dropped                                                      | labels its private bindings with the module name                                             | `3 pass`, `2 fail`           | Expected to contain: "application.calendar-marker/calendarMarkerOptions"                                                                               |
| `g-cal`     | calendar-marker: `moduleLabel` dropped, against the label check                             | seals every module under the label its location implies                                      | `4 pass`, `1 fail`           | error: expect(received).toEqual(expected)                                                                                                              |
| `w-cap`     | capacity: `'capacityOptions'` added to `exportedServiceKeys`                                | keeps its private bindings out of a host graph                                               | `2 pass`, `3 fail`           | Expected substring: "DI_BAG_UNKNOWN_SERVICE_KEY: Service \"capacityOptions\" is not registered."                                                       |
| `l-cap`     | capacity: `moduleLabel` dropped                                                             | labels its private bindings with the module name                                             | `3 pass`, `2 fail`           | Expected to contain: "application.capacity/capacityOptions"                                                                                            |
| `g-cap`     | capacity: `moduleLabel` dropped, against the label check                                    | seals every module under the label its location implies                                      | `4 pass`, `1 fail`           | error: expect(received).toEqual(expected)                                                                                                              |
| `w-dir`     | directory: `'directoryOptions'` added to `exportedServiceKeys`                              | keeps its private bindings out of a host graph                                               | `2 pass`, `3 fail`           | Expected substring: "DI_BAG_UNKNOWN_SERVICE_KEY: Service \"directoryOptions\" is not registered."                                                      |
| `l-dir`     | directory: `moduleLabel` dropped                                                            | labels its private bindings with the module name                                             | `3 pass`, `2 fail`           | Expected to contain: "application.directory/directoryOptions"                                                                                          |
| `g-dir`     | directory: `moduleLabel` dropped, against the label check                                   | seals every module under the label its location implies                                      | `4 pass`, `1 fail`           | error: expect(received).toEqual(expected)                                                                                                              |
| `w-pcm`     | plan-commands: `'planCommandOptions'` added to `exportedServiceKeys`                        | keeps its private bindings out of a host graph                                               | `3 pass`, `3 fail`           | Expected substring: "DI_BAG_UNKNOWN_SERVICE_KEY: Service \"planCommandOptions\" is not registered."                                                    |
| `l-pcm`     | plan-commands: `moduleLabel` dropped                                                        | labels its private bindings with the module name                                             | `4 pass`, `2 fail`           | Expected to contain: "application.plan-commands/planCommandOptions"                                                                                    |
| `g-pcm`     | plan-commands: `moduleLabel` dropped, against the label check                               | seals every module under the label its location implies                                      | `4 pass`, `1 fail`           | error: expect(received).toEqual(expected)                                                                                                              |
| `w-pdoc`    | plan-document: `'planDocumentOptions'` added to `exportedServiceKeys`                       | keeps its private bindings out of a host graph                                               | `2 pass`, `3 fail`           | Expected substring: "DI_BAG_UNKNOWN_SERVICE_KEY: Service \"planDocumentOptions\" is not registered."                                                   |
| `l-pdoc`    | plan-document: `moduleLabel` dropped                                                        | labels its private bindings with the module name                                             | `3 pass`, `2 fail`           | Expected to contain: "application.plan-document/planDocumentOptions"                                                                                   |
| `g-pdoc`    | plan-document: `moduleLabel` dropped, against the label check                               | seals every module under the label its location implies                                      | `4 pass`, `1 fail`           | error: expect(received).toEqual(expected)                                                                                                              |
| `w-phist`   | plan-history: `'historySettings'` added to `exportedServiceKeys`                            | keeps its private bindings out of a host graph                                               | `3 pass`, `3 fail`           | Expected substring: "DI_BAG_UNKNOWN_SERVICE_KEY: Service \"historySettings\" is not registered."                                                       |
| `l-phist`   | plan-history: `moduleLabel` dropped                                                         | labels its private bindings with the module name                                             | `4 pass`, `2 fail`           | Expected to contain: "application.plan-history/historySettings"                                                                                        |
| `g-phist`   | plan-history: `moduleLabel` dropped, against the label check                                | seals every module under the label its location implies                                      | `4 pass`, `1 fail`           | error: expect(received).toEqual(expected)                                                                                                              |
| `w-pimp`    | plan-import: `'importOptions'` added to `exportedServiceKeys`                               | keeps its private bindings out of a host graph                                               | `3 pass`, `3 fail`           | Expected substring: "DI_BAG_UNKNOWN_SERVICE_KEY: Service \"importOptions\" is not registered."                                                         |
| `l-pimp`    | plan-import: `moduleLabel` dropped                                                          | labels its private bindings with the module name                                             | `4 pass`, `2 fail`           | Expected to contain: "application.plan-import/importOptions"                                                                                           |
| `g-pimp`    | plan-import: `moduleLabel` dropped, against the label check                                 | seals every module under the label its location implies                                      | `4 pass`, `1 fail`           | error: expect(received).toEqual(expected)                                                                                                              |
| `w-pband`   | priority-band: `'priorityBandOptions'` added to `exportedServiceKeys`                       | keeps its private bindings out of a host graph                                               | `2 pass`, `3 fail`           | Expected substring: "DI_BAG_UNKNOWN_SERVICE_KEY: Service \"priorityBandOptions\" is not registered."                                                   |
| `l-pband`   | priority-band: `moduleLabel` dropped                                                        | labels its private bindings with the module name                                             | `3 pass`, `2 fail`           | Expected to contain: "application.priority-band/priorityBandOptions"                                                                                   |
| `g-pband`   | priority-band: `moduleLabel` dropped, against the label check                               | seals every module under the label its location implies                                      | `4 pass`, `1 fail`           | error: expect(received).toEqual(expected)                                                                                                              |
| `w-proj`    | project: `'projectOptions'` added to `exportedServiceKeys`                                  | keeps its private bindings out of a host graph                                               | `2 pass`, `3 fail`           | Expected substring: "DI_BAG_UNKNOWN_SERVICE_KEY: Service \"projectOptions\" is not registered."                                                        |
| `l-proj`    | project: `moduleLabel` dropped                                                              | labels its private bindings with the module name                                             | `3 pass`, `2 fail`           | Expected to contain: "application.project/projectOptions"                                                                                              |
| `g-proj`    | project: `moduleLabel` dropped, against the label check                                     | seals every module under the label its location implies                                      | `4 pass`, `1 fail`           | error: expect(received).toEqual(expected)                                                                                                              |
| `w-rt`      | realtime: `'broadcasterOptions'` added to `exportedServiceKeys`                             | keeps its private bindings out of a host graph                                               | `3 pass`, `3 fail`           | Expected substring: "DI_BAG_UNKNOWN_SERVICE_KEY: Service \"broadcasterOptions\" is not registered."                                                    |
| `l-rt`      | realtime: `moduleLabel` dropped                                                             | labels its private bindings with the module name                                             | `4 pass`, `2 fail`           | Expected to contain: "application.realtime/broadcasterOptions"                                                                                         |
| `g-rt`      | realtime: `moduleLabel` dropped, against the label check                                    | seals every module under the label its location implies                                      | `4 pass`, `1 fail`           | error: expect(received).toEqual(expected)                                                                                                              |
| `w-saved`   | saved-plans: `'savedPlanOptions'` added to `exportedServiceKeys`                            | keeps its private bindings out of a host graph                                               | `4 pass`, `3 fail`           | Expected substring: "DI_BAG_UNKNOWN_SERVICE_KEY: Service \"savedPlanOptions\" is not registered."                                                      |
| `l-saved`   | saved-plans: `moduleLabel` dropped                                                          | labels its private bindings with the module name                                             | `5 pass`, `2 fail`           | Expected to contain: "application.saved-plans/savedPlanOptions"                                                                                        |
| `g-saved`   | saved-plans: `moduleLabel` dropped, against the label check                                 | seals every module under the label its location implies                                      | `4 pass`, `1 fail`           | error: expect(received).toEqual(expected)                                                                                                              |
| `w-step`    | step: `'stepOptions'` added to `exportedServiceKeys`                                        | keeps its private bindings out of a host graph                                               | `2 pass`, `3 fail`           | Expected substring: "DI_BAG_UNKNOWN_SERVICE_KEY: Service \"stepOptions\" is not registered."                                                           |
| `l-step`    | step: `moduleLabel` dropped                                                                 | labels its private bindings with the module name                                             | `3 pass`, `2 fail`           | Expected to contain: "application.step/stepOptions"                                                                                                    |
| `g-step`    | step: `moduleLabel` dropped, against the label check                                        | seals every module under the label its location implies                                      | `4 pass`, `1 fail`           | error: expect(received).toEqual(expected)                                                                                                              |
| `w-witem`   | work-item: `'workItemOptions'` added to `exportedServiceKeys`                               | keeps its private bindings out of a host graph                                               | `2 pass`, `3 fail`           | Expected substring: "DI_BAG_UNKNOWN_SERVICE_KEY: Service \"workItemOptions\" is not registered."                                                       |
| `l-witem`   | work-item: `moduleLabel` dropped                                                            | labels its private bindings with the module name                                             | `3 pass`, `2 fail`           | Expected to contain: "application.work-item/workItemOptions"                                                                                           |
| `g-witem`   | work-item: `moduleLabel` dropped, against the label check                                   | seals every module under the label its location implies                                      | `4 pass`, `1 fail`           | error: expect(received).toEqual(expected)                                                                                                              |
| `w-opt`     | optimization: `'optimizationOptions'` added to `exportedServiceKeys`                        | keeps its private bindings out of a host graph                                               | `4 pass`, `3 fail`           | Expected substring: "DI_BAG_UNKNOWN_SERVICE_KEY: Service \"optimizationOptions\" is not registered."                                                   |
| `l-opt`     | optimization: `moduleLabel` dropped                                                         | labels its private bindings with the module name                                             | `5 pass`, `2 fail`           | Expected to contain: "backend.optimization/optimizationOptions"                                                                                        |
| `g-opt`     | optimization: `moduleLabel` dropped, against the label check                                | seals every module under the label its location implies                                      | `4 pass`, `1 fail`           | error: expect(received).toEqual(expected)                                                                                                              |
| `w-slaunch` | solver-launcher: `'launcherSeams'` added to `exportedServiceKeys`                           | keeps its private bindings out of a host graph                                               | `4 pass`, `3 fail`           | Expected substring: "DI_BAG_UNKNOWN_SERVICE_KEY: Service \"launcherSeams\" is not registered."                                                         |
| `l-slaunch` | solver-launcher: `moduleLabel` dropped                                                      | labels its private bindings with the module name                                             | `5 pass`, `2 fail`           | Expected to contain: "backend.solver-launcher/launcherSeams"                                                                                           |
| `g-slaunch` | solver-launcher: `moduleLabel` dropped, against the label check                             | seals every module under the label its location implies                                      | `4 pass`, `1 fail`           | error: expect(received).toEqual(expected)                                                                                                              |
| `w-ssup`    | solver-supervisor: `'supervisorOptions'` added to `exportedServiceKeys`                     | keeps its private bindings out of a host graph                                               | `2 pass`, `3 fail`           | Expected substring: "DI_BAG_UNKNOWN_SERVICE_KEY: Service \"supervisorOptions\" is not registered."                                                     |
| `l-ssup`    | solver-supervisor: `moduleLabel` dropped                                                    | labels its private bindings with the module name                                             | `3 pass`, `2 fail`           | Expected to contain: "backend.solver-supervisor/supervisorOptions"                                                                                     |
| `g-ssup`    | solver-supervisor: `moduleLabel` dropped, against the label check                           | seals every module under the label its location implies                                      | `4 pass`, `1 fail`           | error: expect(received).toEqual(expected)                                                                                                              |
| `w-dmgmt`   | directory-management: `'directory'` added to `exportedServiceKeys`                          | keeps its directory resource out of a host graph                                             | `2 failed \| 3 passed (5)`   | AssertionError: expected [Function] to throw an error                                                                                                  |
| `l-dmgmt`   | directory-management: `moduleLabel` dropped                                                 | names itself when a host omits the client                                                    | `1 failed \| 4 passed (5)`   | AssertionError: expected [Function] to throw error including 'Cannot resolve "frontend.directory-ma…' but got 'DI_BAG_MISSING_DEPENDENCY: Cannot res…' |
| `w-prefs`   | preferences: `'preferencesStore'` added to `exportedServiceKeys`                            | keeps its owned store out of a host graph                                                    | `4 failed \| 4 passed (8)`   | AssertionError: expected [Function] to throw an error                                                                                                  |
| `l-prefs`   | preferences: `moduleLabel` dropped                                                          | labels its owned store with the module name                                                  | `2 failed \| 6 passed (8)`   | AssertionError: expected [ 'preferences', 'remembered', …(3) ] to include 'frontend.preferences/preferencesStore'                                      |
| `bs1`       | `boot.ts`: the source's `disposeService` → `() => Promise.resolve()`                        | releases the source when the port it was given is already taken                              | `18 pass`, `7 fail`          | Expected: 1                                                                                                                                            |
| `bs2`       | `boot.ts`: the source's disposer swallows its refusal (`.catch(() => undefined)`)           | refuses to report a clean stop when a release is refused                                     | `24 pass`, `1 fail`          | error: expect(received).toBeInstanceOf(expected)                                                                                                       |
| `bs3`       | `boot.ts`: the retention timer's `disposeService` → `() => Promise.resolve()`               | refuses to report a clean stop when a release is refused                                     | `20 pass`, `5 fail`          | Expected: false                                                                                                                                        |
| `bs4`       | `boot.ts`: the server factory's `retention: _retention,` edge deleted                       | starts the retention timer                                                                   | `24 pass`, `1 fail`          | Expected: true                                                                                                                                         |
| `bs5`       | `boot.ts`: the pushed disposer before `listen` deleted                                      | releases the source and the port when a step after the listener fails                        | `24 pass`, `1 fail`          | Expected: true                                                                                                                                         |
| `bs6`       | `boot.ts`: the server's `await app.stop();` → `await Promise.resolve(app);`                 | stops accepting before it closes the source it opened                                        | `24 pass`, `1 fail`          | Expected: true                                                                                                                                         |
| `pf1`       | `preferences/module.ts`: `disposeService: () => undefined` (store never revoked)            | gives the store back when its host graph closes                                              | `1 failed \| 7 passed (8)`   | AssertionError: expected [Function] to throw an error                                                                                                  |
| `pf2`       | `preferences/module.ts`: `isLive` destructured before `preferencesStore`                    | names itself when a host omits the browser store                                             | `1 failed \| 7 passed (8)`   | AssertionError: expected [Function] to throw error including 'Cannot resolve "frontend.preferences/…' but got 'DI_BAG_MISSING_DEPENDENCY: Cannot res…' |
| `ar1`       | `acquireTransactionally`: `close: () => Promise.resolve()`                                  | revokes the store it owns when the installation closes                                       | `5 failed \| 11 passed (16)` | AssertionError: expected [Function] to throw an error                                                                                                  |
| `ar2`       | `acquireTransactionally`: the failure rethrown unwrapped                                    | releases everything a half-finished read acquired                                            | `5 failed \| 11 passed (16)` | AssertionError: expected Error: alice@example.com could not be com… to be an instance of PartialAcquisitionError                                       |
| `ar3`       | `acquireTransactionally`: the partial release → `Promise.resolve()`                         | releases everything a half-finished read acquired                                            | `2 failed, 14 skipped (16)`  | AssertionError: expected [] to deeply equal [ 'first' ]                                                                                                |
| `ls1`       | `lifetime-slot.ts`'s `lateCleanupOf` returns `null`                                         | fails the transition when the retirement outruns its budget, and keeps watching the disposal | `4 failed \| 20 passed (24)` | AssertionError: expected null to be an instance of Promise                                                                                             |
| `ls2`       | `lifetime-slot.ts`: the late disposal's settled branch observes nothing                     | observes a late disposal that finishes after the wait expired, without publishing anything   | `2 failed \| 22 passed (24)` | AssertionError: expected 'pending' to be 'settled'                                                                                                     |
| `ls3`       | `lifetime-slot.ts`: the release refusal swallowed (`void releaseRefusal;`)                  | is terminal when the half-finished construction cannot be released                           | `2 failed \| 22 passed (24)` | AssertionError: expected [Function] to throw error including 'DI_BAG_DISPOSAL_FAILED' but got 'the lifetime could not be built, and …'                 |
| `ml1`       | Capacity's `module.ts` also exports `decoy`                                                 | seals every module under the label its location implies                                      | `4 pass`, `1 fail`           | error: libs/wbs/application/core/src/module/capacity/module.ts exports 2 values, expected 1                                                            |
| `ml2`       | the label check reads no binding as private (`serviceKeys.length < 0`)                      | seals every module under the label its location implies                                      | `4 pass`, `1 fail`           | error: expect(received).toEqual(expected)                                                                                                              |
| `ts1`       | the `@ts-expect-error` above `users: userStoreOnly()` deleted                               |                                                                                              | tsc exit 2                   | `module.test.ts(101,3): error TS2322: Type 'UserStore' is not assignable to type 'UserStore & OidcIdentityStore'.`                                     |
| `ts2`       | `AuthenticationRequirements['account']['users']` loses its `OidcIdentityStore` intersection |                                                                                              | tsc exit 2                   | `error TS2578: Unused '@ts-expect-error' directive.`                                                                                                   |
| `d9`        | `page-nav.tsx` imports `DiBag` from `di-bag` and exports `createBuilder`                    | refuses every route but the ones still owed                                                  | `1 failed (1)`               | AssertionError: expected [ …(24) ] to deeply equal [ …(21) ]                                                                                           |
| `j-o2`      | `project-runtime.ts`: the refused close no longer recorded                                  | shows a retirement that fails as the fatal state, and refuses the next project               | `2 failed \| 5 passed (7)`   | AssertionError: promise rejected "Error: a project transition was refused b…" instead of resolving                                                     |
| `j-o4`      | `project-runtime.ts`: the half-built failure rethrown unwrapped                             | is terminal, and still settles, when a half-built runtime cannot be released                 | `1 failed \| 6 passed (7)`   | AssertionError: promise rejected "Error: a project transition was refused b…" instead of resolving                                                     |
| `i-o2`      | `session-runtime.ts`: the refused close no longer recorded                                  | fails the session’s retirement when its project will not let go                              | `3 failed \| 8 passed (11)`  | AssertionError: promise rejected "Error: a session transition was refused b…" instead of resolving                                                     |
| `i-o3`      | `session-runtime.ts`: the half-built failure rethrown unwrapped                             | settles a half-built session that cannot be released, and leaves the owner terminally fatal  | `1 failed \| 10 passed (11)` | AssertionError: promise rejected "Error: a session transition was refused b…" instead of resolving                                                     |

#### Proof w-auth

`mutations/w-auth.diff`

#### Proof l-auth

`mutations/l-auth.diff`

#### Proof g-auth

`mutations/g-auth.diff`

#### Proof w-brs

`mutations/w-brs.diff`

#### Proof l-brs

`mutations/l-brs.diff`

#### Proof g-brs

`mutations/g-brs.diff`

#### Proof w-cal

`mutations/w-cal.diff`

#### Proof l-cal

`mutations/l-cal.diff`

#### Proof g-cal

`mutations/g-cal.diff`

#### Proof w-cap

`mutations/w-cap.diff`

#### Proof l-cap

`mutations/l-cap.diff`

#### Proof g-cap

`mutations/g-cap.diff`

#### Proof w-dir

`mutations/w-dir.diff`

#### Proof l-dir

`mutations/l-dir.diff`

#### Proof g-dir

`mutations/g-dir.diff`

#### Proof w-pcm

`mutations/w-pcm.diff`

#### Proof l-pcm

`mutations/l-pcm.diff`

#### Proof g-pcm

`mutations/g-pcm.diff`

#### Proof w-pdoc

`mutations/w-pdoc.diff`

#### Proof l-pdoc

`mutations/l-pdoc.diff`

#### Proof g-pdoc

`mutations/g-pdoc.diff`

#### Proof w-phist

`mutations/w-phist.diff`

#### Proof l-phist

`mutations/l-phist.diff`

#### Proof g-phist

`mutations/g-phist.diff`

#### Proof w-pimp

`mutations/w-pimp.diff`

#### Proof l-pimp

`mutations/l-pimp.diff`

#### Proof g-pimp

`mutations/g-pimp.diff`

#### Proof w-pband

`mutations/w-pband.diff`

#### Proof l-pband

`mutations/l-pband.diff`

#### Proof g-pband

`mutations/g-pband.diff`

#### Proof w-proj

`mutations/w-proj.diff`

#### Proof l-proj

`mutations/l-proj.diff`

#### Proof g-proj

`mutations/g-proj.diff`

#### Proof w-rt

`mutations/w-rt.diff`

#### Proof l-rt

`mutations/l-rt.diff`

#### Proof g-rt

`mutations/g-rt.diff`

#### Proof w-saved

`mutations/w-saved.diff`

#### Proof l-saved

`mutations/l-saved.diff`

#### Proof g-saved

`mutations/g-saved.diff`

#### Proof w-step

`mutations/w-step.diff`

#### Proof l-step

`mutations/l-step.diff`

#### Proof g-step

`mutations/g-step.diff`

#### Proof w-witem

`mutations/w-witem.diff`

#### Proof l-witem

`mutations/l-witem.diff`

#### Proof g-witem

`mutations/g-witem.diff`

#### Proof w-opt

`mutations/w-opt.diff`

#### Proof l-opt

`mutations/l-opt.diff`

#### Proof g-opt

`mutations/g-opt.diff`

#### Proof w-slaunch

`mutations/w-slaunch.diff`

#### Proof l-slaunch

`mutations/l-slaunch.diff`

#### Proof g-slaunch

`mutations/g-slaunch.diff`

#### Proof w-ssup

`mutations/w-ssup.diff`

#### Proof l-ssup

`mutations/l-ssup.diff`

#### Proof g-ssup

`mutations/g-ssup.diff`

#### Proof w-dmgmt

`mutations/w-dmgmt.diff`

#### Proof l-dmgmt

`mutations/l-dmgmt.diff`

#### Proof w-prefs

`mutations/w-prefs.diff`

#### Proof l-prefs

`mutations/l-prefs.diff`

#### Proof bs1

`mutations/bs1.diff`

#### Proof bs2

`mutations/bs2.diff`

#### Proof bs3

`mutations/bs3.diff`

#### Proof bs4

`mutations/bs4.diff`

#### Proof bs5

`mutations/bs5.diff`

#### Proof bs6

`mutations/bs6.diff`

#### Proof pf1

`mutations/pf1.diff`

#### Proof pf2

`mutations/pf2.diff`

#### Proof ar1

`mutations/ar1.diff`

#### Proof ar2

`mutations/ar2.diff`

#### Proof ar3

`mutations/ar3.diff`

#### Proof ls1

`mutations/ls1.diff`

#### Proof ls2

`mutations/ls2.diff`

#### Proof ls3

`mutations/ls3.diff`

#### Proof ml1

`mutations/ml1.diff`

#### Proof ml2

`mutations/ml2.diff`

#### Proof ts1

`mutations/ts1.diff`

#### Proof ts2

`mutations/ts2.diff`

#### Proof d9

`mutations/d9.diff`

#### Proof j-o2

`mutations/j-o2.diff`

#### Proof j-o4

`mutations/j-o4.diff`

#### Proof i-o2

`mutations/i-o2.diff`

#### Proof i-o3

`mutations/i-o3.diff`

### 8.3 Slice 5 — every recorded model sabotage, at its run

The eleven model tests and their pins, read from the files on the base and unchanged by this packet:
`lifetime-slot.model.test.ts` seed 20260923, `theme.model.test.tsx` seed 20260925, and
`remembered-layout`, `channel`, `busy-store`, `delivered-plan-store`, `presence-store`,
`application-bootstrap`, `project-runtime`, `session-exit` and `session-runtime` model tests seed
20260924; every one `numRuns: 300` under fast-check 4.9.0 (each asserts `fc.__version`). Green on the
rehearsal's slice 4 commit: `Test Files 11 passed (11)`, `Tests 12 passed (12)`.

Where the sabotages come from: 050.7 f2, g, i, j and k carried diffs, converted mechanically to
`--unidiff-zero` against this tree (four needed the lines respelled by hand because 0.5.0's
`waitTimeoutMs` or a later `Proof:` comment sits in them: `f2-hf`, `g-d4`, `g-d5`, and the
`recorded(failure.release)` rewraps of section 8.2); 050.7 a (`A1`–`A6`), b (`ens`), e (`5`, `13`,
`14`, `15`) and f1 (`a`–`g`) described theirs in prose and are written here from those descriptions.
`a-A5` and `a-A6` were example-only in their packet and stay so.

Use slice 5 of the [proof record manifest](di-bag-proof-records.tsv).

Rehearsed on `ce4e3daf9` (slice 4) with di-bag 0.5.0, 2026-09-25, every record `status=1`. "Run ·
shrunk" is fast-check's own `Property failed after N tests` and `Shrunk N time(s)`; "recorded" is the
run the originating packet or `verify.md` wrote; "0.4.0" is the same patch run on the base
`e93a564a0` with di-bag 0.4.0 installed, where it applies (the four faults inside a model test file
the codemod rewrote, and `j-m4`, whose added line has no anchor on the base, were not run there).

| Id      | From    | Test file                              | Run · shrunk | Recorded | 0.4.0     | Innermost cause                                                                                                                              |
| ------- | ------- | -------------------------------------- | ------------ | -------- | --------- | -------------------------------------------------------------------------------------------------------------------------------------------- |
| `a-A1`  | 050.7a  | `lifetime-slot.model.test.ts`          | 3 · 3        | —        | 3·3       | AssertionError: r4: 1 acquisitions, 0 close attempts, live=null: expected +0 to be 1                                                         |
| `a-A2`  | 050.7a  | `lifetime-slot.model.test.ts`          | 1 · 5        | —        | 1·5       | AssertionError: the latest request did not win: expected 'refused' not to be 'refused'                                                       |
| `a-A3`  | 050.7a  | `lifetime-slot.model.test.ts`          | 4 · 3        | —        | 4·3       | AssertionError: r1: 1 acquisitions, 0 close attempts, live=null: expected +0 to be 1                                                         |
| `a-A4`  | 050.7a  | `lifetime-slot.model.test.ts`          | 9 · 4        | —        | 9·4       | AssertionError: r2: 1 acquisitions, 0 close attempts, live=r3: expected +0 to be 1                                                           |
| `a-A5`  | 050.7a  | `lifetime-slot.test.ts`                | example · -  | —        | example·- | AssertionError: expected 1 to be +0                                                                                                          |
| `a-A6`  | 050.7a  | `lifetime-slot.test.ts`                | example · -  | —        | example·- | AssertionError: third accounting: expected +0 to be 1                                                                                        |
| `b-ens` | 050.7b  | `lifetime-slot.model.test.ts`          | 27 · 2       | 27       | 27·2      | AssertionError: r2 is not live (live=null) but its read did not throw: expected false to be true                                             |
| `e-5`   | 050.7e  | `application-bootstrap.model.test.tsx` | 5 · 4        | 5        | 5·4       | AssertionError: the app was drawn while the slot was retiring: expected 'retiring' to be 'live'                                              |
| `e-13`  | 050.7e  | `application-bootstrap.model.test.tsx` | 175 · 0      | 175      | 175·0     | AssertionError: a runtime live before a pagehide trigger was still the one live at the end: expected [ { preferences: { …(3) }, …(1) } ] …   |
| `e-14`  | 050.7e  | `application-bootstrap.model.test.tsx` | 3 · 6        | 3        | 3·6       | AssertionError: the app was drawn while the slot was empty: expected 'empty' to be 'live'                                                    |
| `e-15`  | 050.7e  | `application-bootstrap.model.test.tsx` | 87 · 4       | 87       | 87·4      | AssertionError: the app was drawn while the slot was fatal: expected 'fatal' to be 'live'                                                    |
| `f1-a`  | 050.7f1 | `theme.model.test.tsx`                 | 14 · 5       | 14       | 14·5      | AssertionError: stored bytes in A: expected undefined to be '"system"'                                                                       |
| `f1-b`  | 050.7f1 | `theme.model.test.tsx`                 | 14 · 3       | 14       | 14·3      | AssertionError: persists: expected false to be true                                                                                          |
| `f1-c`  | 050.7f1 | `theme.model.test.tsx`                 | 42 · 1       | 42       | 42·1      | AssertionError: an ordinary storage failure did not propagate out of the chooser: expected null to be Error: write denied                    |
| `f1-d`  | 050.7f1 | `theme.model.test.tsx`                 | 1 · 2        | 1        | 1·2       | PreferenceStoreLifecycleError: the page withdrew this preference store before the access completed                                           |
| `f1-e`  | 050.7f1 | `theme.model.test.tsx`                 | 1 · 4        | 1        | 1·4       | AssertionError: persists: expected true to be false                                                                                          |
| `f1-f`  | 050.7f1 | `theme.model.test.tsx`                 | 9 · 1        | 9        | —         | Error: the property failed and its teardown refused: Error: retire refused during teardown with: Error: unexpected cleanup corruption \| E…  |
| `f1-g`  | 050.7f1 | `theme.model.test.tsx`                 | 1 · 1        | 1        | —         | Error: teardown refused: Error: teardown retire refused during teardown with: Error: unrelated teardown failure                              |
| `f2-ha` | 050.7f2 | `remembered-layout.model.test.ts`      | 8 · 4        | 8        | 8·4       | AssertionError: write(outline): what the handle answered: expected false to deeply equal true                                                |
| `f2-hb` | 050.7f2 | `remembered-layout.model.test.ts`      | 13 · 2       | 13       | 13·2      | AssertionError: read: what the handle answered: expected PreferenceStoreLifecycleError: the page w… { kind: '…' } to deeply equal { value…   |
| `f2-hc` | 050.7f2 | `remembered-layout.model.test.ts`      | 2 · 1        | 2        | 2·1       | AssertionError: read: what the handle answered: expected { value: null, persists: true } to deeply equal { value: null, persists: false }    |
| `f2-hd` | 050.7f2 | `remembered-layout.model.test.ts`      | 106 · 2      | 106      | 106·2     | AssertionError: stored bytes in B: expected '7' to be undefined                                                                              |
| `f2-he` | 050.7f2 | `remembered-layout.model.test.ts`      | 18 · 1       | 18       | 18·1      | AssertionError: write(outline): an ordinary storage failure did not propagate unchanged: expected false to be Error: write denied            |
| `f2-hh` | 050.7f2 | `remembered-layout.model.test.ts`      | 2 · 2        | 2        | 2·2       | AssertionError: write(outline) while acquiring: what the handle answered: expected true to deeply equal false                                |
| `f2-hf` | 050.7f2 | `remembered-layout.model.test.ts`      | 2 · 3        | 2        | —         | Error: the property failed and its teardown refused: Error: replace(A) refused during teardown with: Error: unexpected cleanup corruption…   |
| `f2-hg` | 050.7f2 | `remembered-layout.model.test.ts`      | 1 · 0        | 1        | —         | Error: teardown refused: Error: teardown retire refused during teardown with: Error: unrelated teardown failure                              |
| `g-c1`  | 050.7g  | `channel.model.test.ts`                | 5 · 5        | 5        | 5·5       | Error: teardown refused: AssertionError: who heard 1, in what order: expected [ { listener: +0, event: 1 }, …(1) ] to deeply equal [ { li…   |
| `g-c2`  | 050.7g  | `channel.model.test.ts`                | 16 · 4       | 16       | 16·4      | AssertionError: publish(1) threw with no failing listener: expected AssertionError: listener 1 heard 1 after … { …(4) } to be null           |
| `g-c3`  | 050.7g  | `channel.model.test.ts`                | 17 · 1       | 17       | 17·1      | AssertionError: listener 0 was entered re-entrantly: expected 2 to be 1                                                                      |
| `g-c4`  | 050.7g  | `channel.model.test.ts`                | 5 · 5        | 5        | 5·5       | Error: teardown refused: AssertionError: publish(1) did not rethrow the one failure by identity: expected null to be Error: listener 0 re…   |
| `g-c5`  | 050.7g  | `channel.model.test.ts`                | 5 · 4        | 5        | 5·4       | Error: teardown refused: AssertionError: who heard 1, in what order: expected [ { listener: +0, event: 1 } ] to deeply equal [ { listener…   |
| `g-c6`  | 050.7g  | `channel.model.test.ts`                | 5 · 5        | 5        | 5·5       | Error: teardown refused: AssertionError: publish(1) did not aggregate its failures: expected Error: listener 0 refused 1 to be an instanc…   |
| `g-b1`  | 050.7g  | `busy-store.model.test.ts`             | 1 · 0        | 1        | 1·0       | Error: the property failed and its teardown refused: AssertionError: teardown: changes heard by the listener that never leaves: expected …   |
| `g-b2`  | 050.7g  | `busy-store.model.test.ts`             | 1 · 1        | 1        | 1·1       | Error: the property failed and its teardown refused: AssertionError: teardown: the last value the sentinel read: expected false to be true   |
| `g-b3`  | 050.7g  | `busy-store.model.test.ts`             | 1 · 2        | 1        | 1·2       | Error: the property failed and its teardown refused: AssertionError: teardown: busy: expected true to be false                               |
| `g-b4`  | 050.7g  | `busy-store.model.test.ts`             | 2 · 1        | 2        | 2·1       | AssertionError: raise: busy: expected false to be true                                                                                       |
| `g-d1`  | 050.7g  | `delivered-plan-store.model.test.ts`   | 1 · 0        | 1        | 1·0       | AssertionError: redeliver: a new snapshot exactly when something changed: expected true to be false                                          |
| `g-d2`  | 050.7g  | `delivered-plan-store.model.test.ts`   | 1 · 13       | 1        | 1·13      | Error: the property failed and its teardown refused: AssertionError: teardown: tree: expected null to be { value: { …(19) }, generation: 1 } |
| `g-d3`  | 050.7g  | `delivered-plan-store.model.test.ts`   | 1 · 14       | 1        | 1·14      | Error: the property failed and its teardown refused: AssertionError: teardown: markers: expected [] to be []                                 |
| `g-d4`  | 050.7g  | `delivered-plan-store.model.test.ts`   | 5 · 10       | 5        | 5·10      | AssertionError: redeliver: a new snapshot exactly when something changed: expected true to be false                                          |
| `g-d5`  | 050.7g  | `delivered-plan-store.model.test.ts`   | 1 · 6        | 1        | 1·6       | Error: the property failed and its teardown refused: AssertionError: teardown: steps are not the store’s own: expected true to be false      |
| `g-r1`  | 050.7g  | `presence-store.model.test.ts`         | 1 · 3        | 1        | 1·3       | AssertionError: users(["lee"]): a new snapshot exactly when something changed: expected true to be false                                     |
| `g-r2`  | 050.7g  | `presence-store.model.test.ts`         | 1 · 2        | 1        | 1·2       | Error: the property failed and its teardown refused: AssertionError: teardown: users: expected [] to be []                                   |
| `g-r3`  | 050.7g  | `presence-store.model.test.ts`         | 1 · 2        | 1        | 1·2       | Error: the property failed and its teardown refused: AssertionError: teardown: users: expected [] to be []                                   |
| `g-r4`  | 050.7g  | `presence-store.model.test.ts`         | 1 · 1        | 1        | 1·1       | Error: the property failed and its teardown refused: AssertionError: teardown: users: expected [] to be []                                   |
| `i-m1`  | 050.7i  | `session-runtime.model.test.ts`        | 3 · 2        | 3        | 3·2       | Error: the property failed and its teardown refused: AssertionError: teardown: the published session is not the user last asked for: expe…   |
| `i-m2`  | 050.7i  | `session-runtime.model.test.ts`        | 10 · 6       | 10       | 10·6      | Error: teardown refused: AssertionError: teardown: the last user asked for is not the one live: expected 'fatal' to be 'u1'                  |
| `i-m3`  | 050.7i  | `session-runtime.model.test.ts`        | 2 · 6        | 2        | 2·6       | Error: teardown refused: AssertionError: teardown: s1's directory changed after it was withdrawn: expected false to be true                  |
| `i-m4`  | 050.7i  | `session-runtime.model.test.ts`        | 2 · 6        | 1        | 2·6       | Error: teardown refused: AssertionError: teardown: s1's directory changed after it was withdrawn: expected false to be true                  |
| `i-m5`  | 050.7i  | `session-runtime.model.test.ts`        | 1 · 5        | 1        | 1·5       | AssertionError: gesture: withdrawn s1 sent a request: expected 1 to be +0                                                                    |
| `i-m6`  | 050.7i  | `session-runtime.model.test.ts`        | 1 · 5        | 1        | 1·5       | Error: the property failed and its teardown refused: AssertionError: signOut settled before s1's retirement had run: expected false to be…   |
| `i-m7`  | 050.7i  | `session-runtime.model.test.ts`        | 14 · 7       | 14       | 14·7      | Error: teardown refused: AssertionError: teardown: s1 was retired while its project owner still held one: expected 'live' not to be 'live'   |
| `i-m8`  | 050.7i  | `session-runtime.model.test.ts`        | 14 · 5       | 14       | 14·5      | AssertionError: signInBroken(u2): a project is still current after its session was withdrawn: expected [ 's1.p1' ] to deeply equal []        |
| `i-m9`  | 050.7i  | `session-runtime.model.test.ts`        | 3 · 11       | 3        | 3·11      | Error: teardown refused: AssertionError: teardown: s1 was retired while its project owner still held one: expected 'live' not to be 'live'   |
| `i-m10` | 050.7i  | `session-runtime.model.test.ts`        | 2 · 6        | 2        | 2·6       | Error: teardown refused: AssertionError: teardown: more than one session says it is current: expected [ 's1', 's2' ] to have a length of …   |
| `i-m11` | 050.7i  | `session-runtime.model.test.ts`        | 14 · 7       | 14       | 14·7      | Error: teardown refused: AssertionError: teardown: s1 was retired while its project owner still held one: expected 'live' not to be 'live'   |
| `i-m12` | 050.7i  | `session-runtime.model.test.ts`        | 2 · 4        | 2        | 2·4       | Error: teardown refused: Error: a session transition was refused by the slot itself                                                          |
| `j-m1`  | 050.7j  | `project-runtime.model.test.ts`        | 2 · 2        | 2        | 2·2       | Error: the property failed and its teardown refused: AssertionError: teardown: more than one runtime says it is current: expected [ 'r1',…   |
| `j-m2`  | 050.7j  | `project-runtime.model.test.ts`        | 2 · 7        | 2        | 2·7       | Error: teardown refused: AssertionError: teardown: r1's delivered plan changed after it was withdrawn: expected false to be true             |
| `j-m3`  | 050.7j  | `project-runtime.model.test.ts`        | 6 · 5        | 6        | 6·5       | AssertionError: reread: withdrawn r2 sent a request: expected 1 to be +0                                                                     |
| `j-m4`  | 050.7j  | `project-runtime.model.test.ts`        | 2 · 5        | 2        | —         | Error: teardown refused: AssertionError: teardown: r1's feed closed 2 times, live=false: expected 2 to be 1                                  |
| `j-m5`  | 050.7j  | `project-runtime.model.test.ts`        | 2 · 5        | 2        | 2·5       | Error: teardown refused: AssertionError: teardown: r1's feed closed 0 times, live=false: expected +0 to be 1                                 |
| `j-m6`  | 050.7j  | `project-runtime.model.test.ts`        | 2 · 2        | 2        | 2·2       | AssertionError: mark: withdrawn r1 sent a request: expected 1 to be +0                                                                       |
| `j-m7`  | 050.7j  | `project-runtime.model.test.ts`        | 3 · 7        | 3        | 3·7       | Error: the property failed and its teardown refused: AssertionError: teardown: r2's presence changed after it was withdrawn: expected fal…   |
| `j-m8`  | 050.7j  | `project-runtime.model.test.ts`        | 6 · 5        | 6        | 6·5       | Error: the property failed and its teardown refused: AssertionError: teardown: r2's presence changed after it was withdrawn: expected fal…   |
| `j-m9`  | 050.7j  | `project-runtime.model.test.ts`        | 2 · 1        | 2        | 2·1       | Error: the property failed and its teardown refused: AssertionError: teardown: more than one runtime says it is current: expected [ 'r1',…   |
| `j-m10` | 050.7j  | `project-runtime.model.test.ts`        | 3 · 6        | 3        | 3·6       | Error: teardown refused: Error: a project transition was refused by the slot itself                                                          |
| `k-x1`  | 050.7k  | `session-exit.model.test.ts`           | 18 · 10      | 18       | 18·10     | AssertionError: read: withdrawn s1 sent a request: expected 5 to be +0                                                                       |
| `k-x2`  | 050.7k  | `session-exit.model.test.ts`           | 50 · 6       | 50       | 50·6      | Error: the property failed and its teardown refused: Error: s1 was given back before its project s1.p1.settles                               |
| `k-x3`  | 050.7k  | `session-exit.model.test.ts`           | 59 · 9       | 59       | 59·9      | Error: the property failed and its teardown refused: AssertionError: teardown: s1.p1.settles's plan changed after its session s1 was with…   |
| `k-x4`  | 050.7k  | `session-exit.model.test.ts`           | 75 · 6       | 75       | 75·6      | Error: teardown refused: AssertionError: teardown: leave never settled: expected false to be true                                            |
| `k-x5`  | 050.7k  | `session-exit.model.test.ts`           | 3 · 7        | 3        | 3·7       | Error: teardown refused: AssertionError: logOut#1 settled signed-out before s1 was given back: expected false to be true                     |
| `k-x6`  | 050.7k  | `session-exit.model.test.ts`           | 58 · 5       | 58       | 58·5      | Error: the property failed and its teardown refused: AssertionError: logOut#1 settled signed-out before s1 was given back: expected false…   |
| `k-x7`  | 050.7k  | `session-exit.model.test.ts`           | 43 · 4       | 43       | 43·4      | Error: teardown refused: AssertionError: logOut#1 settled signed-out though a sign-in was asked for while it retired: expected true to be…   |

Every run number equals its record except `i-m4` (recorded 1, now 2): the base with di-bag 0.4.0 gives
2 too, so the move predates this packet — packet 050.7i's own slice 2 and packet 050.7k changed the
session owner and its model after the run was recorded. No run number moved between 0.4.0 and 0.5.0
among the 69 compared.

#### Proof a-A1

`mutations/a-A1.diff`

#### Proof a-A2

`mutations/a-A2.diff`

#### Proof a-A3

`mutations/a-A3.diff`

#### Proof a-A4

`mutations/a-A4.diff`

#### Proof a-A5

`mutations/a-A5.diff`

#### Proof a-A6

`mutations/a-A6.diff`

#### Proof b-ens

`mutations/b-ens.diff`

#### Proof e-5

`mutations/e-5.diff`

#### Proof e-13

`mutations/e-13.diff`

#### Proof e-14

`mutations/e-14.diff`

#### Proof e-15

`mutations/e-15.diff`

#### Proof f1-a

`mutations/f1-a.diff`

#### Proof f1-b

`mutations/f1-b.diff`

#### Proof f1-c

`mutations/f1-c.diff`

#### Proof f1-d

`mutations/f1-d.diff`

#### Proof f1-e

`mutations/f1-e.diff`

#### Proof f1-f

`mutations/f1-f.diff`

#### Proof f1-g

`mutations/f1-g.diff`

#### Proof f2-ha

`mutations/f2-ha.diff`

#### Proof f2-hb

`mutations/f2-hb.diff`

#### Proof f2-hc

`mutations/f2-hc.diff`

#### Proof f2-hd

`mutations/f2-hd.diff`

#### Proof f2-he

`mutations/f2-he.diff`

#### Proof f2-hh

`mutations/f2-hh.diff`

#### Proof f2-hf

`mutations/f2-hf.diff`

#### Proof f2-hg

`mutations/f2-hg.diff`

#### Proof g-c1

`mutations/g-c1.diff`

#### Proof g-c2

`mutations/g-c2.diff`

#### Proof g-c3

`mutations/g-c3.diff`

#### Proof g-c4

`mutations/g-c4.diff`

#### Proof g-c5

`mutations/g-c5.diff`

#### Proof g-c6

`mutations/g-c6.diff`

#### Proof g-b1

`mutations/g-b1.diff`

#### Proof g-b2

`mutations/g-b2.diff`

#### Proof g-b3

`mutations/g-b3.diff`

#### Proof g-b4

`mutations/g-b4.diff`

#### Proof g-d1

`mutations/g-d1.diff`

#### Proof g-d2

`mutations/g-d2.diff`

#### Proof g-d3

`mutations/g-d3.diff`

#### Proof g-d4

`mutations/g-d4.diff`

#### Proof g-d5

`mutations/g-d5.diff`

#### Proof g-r1

`mutations/g-r1.diff`

#### Proof g-r2

`mutations/g-r2.diff`

#### Proof g-r3

`mutations/g-r3.diff`

#### Proof g-r4

`mutations/g-r4.diff`

#### Proof i-m1

`mutations/i-m1.diff`

#### Proof i-m2

`mutations/i-m2.diff`

#### Proof i-m3

`mutations/i-m3.diff`

#### Proof i-m4

`mutations/i-m4.diff`

#### Proof i-m5

`mutations/i-m5.diff`

#### Proof i-m6

`mutations/i-m6.diff`

#### Proof i-m7

`mutations/i-m7.diff`

#### Proof i-m8

`mutations/i-m8.diff`

#### Proof i-m9

`mutations/i-m9.diff`

#### Proof i-m10

`mutations/i-m10.diff`

#### Proof i-m11

`mutations/i-m11.diff`

#### Proof i-m12

`mutations/i-m12.diff`

#### Proof j-m1

`mutations/j-m1.diff`

#### Proof j-m2

`mutations/j-m2.diff`

#### Proof j-m3

`mutations/j-m3.diff`

#### Proof j-m4

`mutations/j-m4.diff`

#### Proof j-m5

`mutations/j-m5.diff`

#### Proof j-m6

`mutations/j-m6.diff`

#### Proof j-m7

`mutations/j-m7.diff`

#### Proof j-m8

`mutations/j-m8.diff`

#### Proof j-m9

`mutations/j-m9.diff`

#### Proof j-m10

`mutations/j-m10.diff`

#### Proof k-x1

`mutations/k-x1.diff`

#### Proof k-x2

`mutations/k-x2.diff`

#### Proof k-x3

`mutations/k-x3.diff`

#### Proof k-x4

`mutations/k-x4.diff`

#### Proof k-x5

`mutations/k-x5.diff`

#### Proof k-x6

`mutations/k-x6.diff`

#### Proof k-x7

`mutations/k-x7.diff`

### 8.4 Planner-only — the two Chromium proofs, in slice 3's commit

Section 3.4. Run on the executor's slice 3 clone before the planner commits, with the helper below;
then the planner writes the two `Proof:` comments above each spec's `expect(pageErrors).toEqual([]);`
and runs `prettier --check` on both specs. Pick a free `E2E_PORT_SHIFT` (the rehearsal used 3000:
6100, 6200, 7200; check them with `ss -ltn` first).

```sh
set -euo pipefail
cat > "$TMPDIR/chromium-faults.sh" <<'EOF'
#!/usr/bin/env bash
# Planner-only: the Chromium faults of section 8.4, each saved, applied, run, restored and compared
# before its status is asserted. Arguments: the E2E port shift, then "<id>:<spec>:<fail|pass>"...
set -euo pipefail
shift_by=$1
shift
mkdir -p "$TMPDIR/evidence" "$TMPDIR/passing"
for record in "$@"; do
  IFS=: read -r id spec expect <<< "$record"
  patch="$TMPDIR/mutations/$id.diff"
  test -f "$patch"
  mapfile -t touched < <(sed -n 's#^+++ b/##p' "$patch")
  for path in "${touched[@]}"; do
    mkdir -p "$TMPDIR/passing/$id/$(dirname "$path")"
    cp "$path" "$TMPDIR/passing/$id/$path"
  done
  cp "$patch" "$TMPDIR/evidence/$id.diff"
  git apply --unidiff-zero "$patch" < /dev/null
  if env -u CLAUDECODE -u CLAUDE_CODE_ENTRYPOINT -u AGENT CI=1 E2E_PORT_SHIFT="$shift_by" NX_DAEMON=false \
    bunx nx run wbs-fe-01:e2e --skip-nx-cache -- "e2e/$spec" > "$TMPDIR/evidence/$id.log" 2>&1 < /dev/null
  then status=0; else status=$?; fi
  for path in "${touched[@]}"; do
    cp "$TMPDIR/passing/$id/$path" "$path"
    cmp "$path" "$TMPDIR/passing/$id/$path"
  done
  if env -u CLAUDECODE -u CLAUDE_CODE_ENTRYPOINT -u AGENT CI=1 E2E_PORT_SHIFT="$shift_by" NX_DAEMON=false \
    bunx nx run wbs-fe-01:e2e --skip-nx-cache -- "e2e/$spec" > "$TMPDIR/evidence/$id-restored.log" 2>&1 < /dev/null
  then restored=0; else restored=$?; fi
  printf 'status=%s\n' "$restored" >> "$TMPDIR/evidence/$id-restored.log"
  test "$restored" -eq 0
  if [ "$expect" = fail ]; then test "$status" -ne 0; else test "$status" -eq 0; fi
  printf '%s | %s | status=%s\n' "$id" "$expect" "$status"
done
EOF
bash "$TMPDIR/chromium-faults.sh" 3000 \
  e1:browser-packages.spec.ts:fail e1c:browser-packages.spec.ts:pass \
  e2:fault-boundary.spec.ts:fail e2c:fault-boundary.spec.ts:pass | tee "$TMPDIR/evidence/chromium-loop.txt"
```

Expected, rehearsed on `fa2a3911f` plus slice 3's executor comments, 2026-09-25: `e1 | fail |
status=1`, `e1c | pass | status=0`, `e2 | fail | status=1`, `e2c | pass | status=0`, exit 0. The two
failures, each `1 failed`:

- `e1`: `browser-packages.spec.ts:53`, `- Array []` against `+ "TypeError: he.isPromise is not a
function",`; every other assertion of the spec had its proof, because the microtask runs after the
  global was assigned.
- `e2`: `fault-boundary.spec.ts:76`, `+ "TypeError: ge.isPromise is not a function",`; the fault
  boundary still disclosed its public report.

The minified name (`he`, `ge`) is Vite's and may differ; the fact is a `TypeError` naming
`isPromise` in `pageErrors`, and the twin passing.

#### Proof e1

`mutations/e1.diff`

#### Proof e1c

`mutations/e1c.diff`

#### Proof e2

`mutations/e2.diff`

#### Proof e2c

`mutations/e2c.diff`

## 9. Verification

### 9.1 Applying the bundled patches in slice order

The requirement: applying the bundled diffs in slice order around
a real run of the codemod produces the rehearsal's final tree, and every fault patch applies to the
tree its slice leaves — on the base, on that base with the executors' own output varied, **and on
the real dispatch base**. Three modes:

- `fill=0` — the base `e93a564a0`; `.openspec.yaml` written as the command wrote it on 2026-09-25.
  After slice 2 the content hash must be slice 2 step 8's; the final result must equal the
  rehearsal's final commit byte for byte, except the five files that carry slice 3's `Proof:`
  comments (three the executor's, two the planner's), which must equal it once every `//` comment
  and blank line is stripped and whitespace squeezed.
- `fill=1` — the base with every executor-written text varied: `.openspec.yaml` dated another day,
  a simulated two-line `// Proof:` comment above each of slice 3's six sites (so later patches meet an
  unknown comment length), and a simulated entry appended to `verify.md` after each slice. The hash
  and every later diff and fault patch must still hold.
- `fill=real` — the base named by `REAL_BASE`: planning plus this plan branch's commits. The result
  must change exactly the paths the rehearsal changed; every TypeScript file must equal the
  rehearsal's final one once comments and blank lines are stripped; the five records another packet
  may also edit — `package.json`, `bun.lock`, the adoption plan and `adopt-di-composition`'s design
  and spec — must carry exactly this packet's delta; and every other path must equal the
  rehearsal's bytes. The content hash is printed, not asserted: a base that moved one of the 82
  paths gives another hash, and that is a re-rehearsal, not a waiver. Unset, the mode prints that it
  was skipped and proves nothing. **Its output is the dispatch evidence.**

Unlike a pure-diff packet this one needs a Bun install per mode — the codemod reads the 0.4.0 types
— and the Bun cache must hold `di-bag` 0.4.0 and 0.5.0 and `di-bag-codemod` 0.1.0 (it does on any
host that ran slice 2 or this script once). Each mode takes about three minutes.

```sh
set -euo pipefail
packet=docs/superpowers/plans/2026-09-25-batch-7/140-3-di-bag-migration.md
base=e93a564a09c856d8bc2b2c5aa64a588855a3c2f2
final=d80b3be5613918755ad4be28e526dfd90ca3fe33
tree_hash=858e7d973fdbdc3fac6823dd87184e68a7b221d7b32bd8da3e22e3f6e1460244
real_base=${REAL_BASE:-}
test -f "$packet"
proof_files="apps/wbs/fe-01/src/runtime/application-runtime.ts
  apps/wbs/fe-01/browser-packages.test.ts
  apps/wbs/fe-01/src/runtime/application-runtime.test.ts
  tools/tool-devsync/src/toolchain-pins.test.ts
  apps/wbs/fe-01/e2e/browser-packages.spec.ts
  apps/wbs/fe-01/e2e/fault-boundary.spec.ts"
# Inserts a two-line comment above the one line whose trimmed text is exactly $2.
fill_above() {
  file=$1
  test -f "$file"
  test "$(ANCHOR=$2 awk '{ t = $0; sub(/^ +/, "", t) } t == ENVIRON["ANCHOR"] { n++ } END { print n + 0 }' "$file")" -eq 1
  ANCHOR=$2 awk '
    BEGIN { a = ENVIRON["ANCHOR"] }
    { t = $0; sub(/^ +/, "", t) }
    t == a {
      match($0, /^ */); ind = substr($0, 1, RLENGTH)
      print ind "// Proof: simulated, standing where an executor writes one; the words are"
      print ind "// not knowable from here."
    }
    { print }
  ' "$file" > "$file.filled"
  mv "$file.filled" "$file"
}
append_entry() {
  printf '\n## Packet 140.3, slice %s — simulated\n\nObserved 2026-10-01.\n' "$1" \
    >> "$work/tree/openspec/changes/migrate-di-bag/verify.md"
}
read_ids() {
  bun "$(dirname "$packet")/read-di-bag-proofs.ts" "$1" ids > "$work/slice-ids.txt"
  mapfile -t slice_ids < "$work/slice-ids.txt"
}
check_faults() {
  for id in "$@"; do git -C "$work/tree" apply --unidiff-zero --check "$work/mutations/$id.diff"; done
}
apply_patch() {
  git -C "$work/tree" apply --check "$work/patches/$1.diff"
  git -C "$work/tree" apply "$work/patches/$1.diff"
}
code_of() { sed -e 's#[[:space:]]*//.*$##' -e '/^[[:space:]]*$/d' "$1" | tr -s '[:space:]' ' '; }
delta_of() {
  if diff -U0 "$1" "$2" > "$work/delta.d"; then :; else test $? -eq 1; fi
  sed -n -e '/^---/d' -e '/^+++/d' -e '/^[-+]/p' "$work/delta.d"
}
for fill in 0 1 real; do
  from=$base
  if [ "$fill" = real ]; then
    if [ -z "$real_base" ]; then echo "fill=real skipped: REAL_BASE unset, not dispatch evidence"; continue; fi
    from=$real_base
  fi
  work=$(mktemp -d "${TMPDIR:?}/extract-XXXXXX")
  mkdir -p "$work/patches" "$work/mutations" "$work/tree" "$work/final" "$work/evidence"
  bash "$(dirname "$packet")/unpack-di-bag-patches.sh" "$work"
  test "$(find "$work/patches" -name '*.diff' | wc -l)" -eq 7
  test "$(find "$work/mutations" -name '*.diff' | wc -l)" -eq 169
  echo "fill=$fill extracted 7 patches, 169 fault patches"
  git archive "$from" | tar -x -C "$work/tree"
  git -C "$work/tree" init -q
  git -C "$work/tree" add -A
  git -C "$work/tree" -c user.email=x@example.invalid -c user.name=x commit -qm base
  # Slice 1: the command's file, then 01.
  change="$work/tree/openspec/changes/migrate-di-bag"
  test ! -e "$change"
  mkdir -p "$change"
  day=2026-09-25
  if [ "$fill" = 1 ]; then day=2026-10-01; fi
  printf 'schema: sdd-lean\ncreated: %s\n' "$day" > "$change/.openspec.yaml"
  apply_patch 01
  if [ "$fill" = 1 ]; then append_entry 1; fi
  echo "fill=$fill slice 1 applied"
  # Slice 2: the codemod, 02, the install, Prettier over the codemod's paths, 03, 04.
  # Committed before the first install, which is what installs the repository's Git hooks.
  git -C "$work/tree" add -A
  git -C "$work/tree" -c user.email=x@example.invalid -c user.name=x commit -qm slice-1
  (cd "$work/tree" && env -u CLAUDECODE -u AGENT GSETTINGS_BACKEND=memory bun install --frozen-lockfile) \
    > "$work/evidence/install-base.log" 2>&1
  grep -q '"version": "0.4.0"' "$work/tree/node_modules/di-bag/package.json"
  for project in \
    libs/wbs/application/core/tsconfig.spec.json libs/wbs/application/core/tsconfig.lib.json \
    apps/wbs/be-01/tsconfig.spec.json apps/wbs/be-01/tsconfig.lib.json \
    apps/wbs/fe-01/tsconfig.spec.json apps/wbs/fe-01/tsconfig.app.json \
    apps/wbs/fe-01/tsconfig.e2e.json tools/tool-devsync/tsconfig.spec.json; do
    (cd "$work/tree" && env -u CLAUDECODE -u AGENT bunx di-bag-codemod@0.1.0 --project "$project" --write) \
      > "$work/evidence/codemod.log" 2>&1 < /dev/null
  done
  git -C "$work/tree" status --porcelain --untracked-files=all | cut -c4- | sort > "$work/codemod-paths.txt"
  test "$(wc -l < "$work/codemod-paths.txt")" -eq 77
  sha256sum < "$work/codemod-paths.txt" | grep -q '^900a70bbaf29c7a62721a11c29eaa082c73cc0c5d896e5ba2e0b9dcc32471590 '
  apply_patch 02
  (cd "$work/tree" && env -u CLAUDECODE -u AGENT GSETTINGS_BACKEND=memory bun install --frozen-lockfile) \
    > "$work/evidence/install-moved.log" 2>&1
  grep -q '"version": "0.5.0"' "$work/tree/node_modules/di-bag/package.json"
  # shellcheck disable=SC2046 # fixed repository paths without spaces
  (cd "$work/tree" && env -u CLAUDECODE -u AGENT GSETTINGS_BACKEND=memory bunx prettier --write $(cat "$work/codemod-paths.txt")) \
    > "$work/evidence/prettier.log" 2>&1
  apply_patch 03
  apply_patch 04
  git -C "$work/tree" diff --name-only HEAD | sort > "$work/owned.txt"
  test "$(wc -l < "$work/owned.txt")" -eq 82
  hash=$(cd "$work/tree" && while IFS= read -r path; do sha256sum "$path"; done < "$work/owned.txt" | sha256sum)
  if [ "$fill" != real ]; then test "$hash" = "$tree_hash  -"; fi
  echo "fill=$fill slice 2 applied, 82 owned paths, content hash ${hash%% *}"
  if [ "$fill" = 1 ]; then append_entry 2; fi
  read_ids 3
  check_faults "${slice_ids[@]}" e1 e1c e2 e2c
  echo "fill=$fill slice 3's 10 fault patches and the planner's 4 check"
  # Slice 3: the executor's and the planner's comments, then 05.
  if [ "$fill" = 1 ]; then
    fill_above "$work/tree/apps/wbs/fe-01/src/runtime/application-runtime.ts" 'close: (options) => graph.close({ waitTimeoutMs: options.timeoutMs }),'
    fill_above "$work/tree/apps/wbs/fe-01/src/runtime/application-runtime.ts" 'graph.close({ waitTimeoutMs: options.timeoutMs }),'
    fill_above "$work/tree/apps/wbs/fe-01/src/runtime/application-runtime.test.ts" 'if (!(refusal instanceof DiBagCloseCancelledError)) throw refusal;'
    fill_above "$work/tree/apps/wbs/fe-01/browser-packages.test.ts" 'expect((await theBundle()).externalizedForBrowser).toEqual([]);'
    fill_above "$work/tree/tools/tool-devsync/src/toolchain-pins.test.ts" 'expect(pinned).toEqual({ ...OWNER_PACKAGES });'
    fill_above "$work/tree/apps/wbs/fe-01/e2e/browser-packages.spec.ts" 'expect(pageErrors).toEqual([]);'
    fill_above "$work/tree/apps/wbs/fe-01/e2e/fault-boundary.spec.ts" 'expect(pageErrors).toEqual([]);'
    test "$(grep -rc 'Proof: simulated' "$work/tree/apps" "$work/tree/tools" | awk -F: '{ s += $2 } END { print s }')" -eq 7
  fi
  apply_patch 05
  if [ "$fill" = 1 ]; then append_entry 3; fi
  read_ids 4
  check_faults "${slice_ids[@]}" bs1 bs2 bs3 bs4 bs5 bs6
  echo "fill=$fill slice 3 applied, slice 4's 75 offline and 6 planner boot fault patches check"
  apply_patch 06
  if [ "$fill" = 1 ]; then append_entry 4; fi
  read_ids 5
  check_faults "${slice_ids[@]}"
  echo "fill=$fill slice 4 applied, slice 5's ${#slice_ids[@]} fault patches check"
  apply_patch 07
  if [ "$fill" = 1 ]; then append_entry 5; fi
  echo "fill=$fill slice 5 applied"
  git -C "$work/tree" diff --name-only "$(git -C "$work/tree" rev-list --max-parents=0 HEAD)" | sort > "$work/changed-tracked.txt"
  git -C "$work/tree" status --porcelain --untracked-files=all | cut -c4- | sort > "$work/changed.txt"
  cat "$work/changed-tracked.txt" "$work/changed.txt" | sort -u > "$work/changed-all.txt"
  wc -l < "$work/changed-all.txt"
  git archive "$final" | tar -x -C "$work/final"
  rm "$work/final/$packet" # the rehearsal alone carried a local copy of this packet
  if [ "$fill" = 0 ]; then
    cp "$work/final/openspec/changes/migrate-di-bag/verify.md" "$work/tree/openspec/changes/migrate-di-bag/verify.md" # observed entries vary by executor
    for f in $proof_files; do
      test "$(code_of "$work/tree/$f")" = "$(code_of "$work/final/$f")"
      cp "$work/final/$f" "$work/tree/$f"
    done
    diff -r --exclude=.git --exclude=node_modules "$work/tree" "$work/final"
    echo "fill=0 tree identical to $final, the six Proof-site files modulo comments and generated verification entries"
  elif [ "$fill" = 1 ]; then
    echo "fill=1 simulated comments left: $(grep -rc 'Proof: simulated' "$work/tree/apps" "$work/tree/tools" | awk -F: '{ s += $2 } END { print s }')"
  else
    # Three files change only by slice 3's comments, which no diff carries.
    git diff --name-only "$base" "$final" -- . ":(exclude)$packet" | sort > "$work/rehearsed-all.txt"
    printf '%s\n' apps/wbs/fe-01/browser-packages.test.ts apps/wbs/fe-01/e2e/browser-packages.spec.ts \
      apps/wbs/fe-01/e2e/fault-boundary.spec.ts | sort > "$work/comment-only.txt"
    comm -23 "$work/rehearsed-all.txt" "$work/comment-only.txt" > "$work/owned-all.txt"
    test "$(wc -l < "$work/owned-all.txt")" -eq 89
    diff "$work/owned-all.txt" "$work/changed-all.txt"
    echo "fill=real changed exactly the $(wc -l < "$work/owned-all.txt") paths the rehearsal changed"
    while read -r f; do
      case "$f" in
        package.json | bun.lock | docs/superpowers/plans/2026-09-17-personal-package-adoption.md | \
          openspec/changes/adopt-di-composition/design.md | openspec/changes/adopt-di-composition/specs/di-composition/spec.md)
          git show "$base:$f" > "$work/authored"
          git show "$real_base:$f" > "$work/real"
          mine=$(delta_of "$work/authored" "$work/final/$f")
          landed=$(delta_of "$work/real" "$work/tree/$f")
          test -n "$mine"
          test "$landed" = "$mine"
          ;;
        openspec/changes/migrate-di-bag/.openspec.yaml | openspec/changes/migrate-di-bag/verify.md) ;;
        *.ts | *.tsx) test "$(code_of "$work/tree/$f")" = "$(code_of "$work/final/$f")" ;;
        *) cmp "$work/tree/$f" "$work/final/$f" ;;
      esac
    done < "$work/owned-all.txt"
    echo "fill=real every owned path equals the rehearsal's: code modulo comments, records by delta"
  fi
done
```

Observed on 2026-09-25, after the final Prettier `--check` of this document, with the packet read
from this working tree and `REAL_BASE=e93a564a0`, the same base — so `fill=real` here proves the
mode's own checks, not the dispatch base; the planner reruns it on the reviewed base:

```text
fill=0 extracted 7 patches, 169 fault patches
fill=0 slice 1 applied
fill=0 slice 2 applied, 82 owned paths, content hash 858e7d973fdbdc3fac6823dd87184e68a7b221d7b32bd8da3e22e3f6e1460244
fill=0 slice 3's 10 fault patches and the planner's 4 check
fill=0 slice 3 applied, slice 4's 75 offline and 6 planner boot fault patches check
fill=0 slice 4 applied, slice 5's 74 fault patches check
fill=0 slice 5 applied
89
fill=0 tree identical to d80b3be5613918755ad4be28e526dfd90ca3fe33, the six Proof-site files modulo comments and generated verification entries
fill=1 extracted 7 patches, 169 fault patches
fill=1 slice 1 applied
fill=1 slice 2 applied, 82 owned paths, content hash 858e7d973fdbdc3fac6823dd87184e68a7b221d7b32bd8da3e22e3f6e1460244
fill=1 slice 3's 10 fault patches and the planner's 4 check
fill=1 slice 3 applied, slice 4's 75 offline and 6 planner boot fault patches check
fill=1 slice 4 applied, slice 5's 74 fault patches check
fill=1 slice 5 applied
92
fill=1 simulated comments left: 7
fill=real extracted 7 patches, 169 fault patches
fill=real slice 1 applied
fill=real slice 2 applied, 82 owned paths, content hash 858e7d973fdbdc3fac6823dd87184e68a7b221d7b32bd8da3e22e3f6e1460244
fill=real slice 3's 10 fault patches and the planner's 4 check
fill=real slice 3 applied, slice 4's 75 offline and 6 planner boot fault patches check
fill=real slice 4 applied, slice 5's 74 fault patches check
fill=real slice 5 applied
89
fill=real changed exactly the 89 paths the rehearsal changed
fill=real every owned path equals the rehearsal's: code modulo comments, records by delta
rc=0
```

The number printed after slice 5 is the paths changed against the base: 89 in `fill=0`, 92 in `fill=1` (three simulated verification entries), and 89 in `fill=real`. `git apply
--check` prints nothing on success, which is why the script's own `echo` lines are the evidence.

### 9.2 The strict OpenSpec block, reproduced

```sh
set -euo pipefail
mkdir -p "$TMPDIR/evidence"
report=$(mktemp "$TMPDIR/evidence/openspec-validation.XXXXXX.json")
env -u CLAUDECODE -u AGENT OPENSPEC_TELEMETRY=0 bunx @fission-ai/openspec@1.12.0 validate --all --json | tee "$report"
jq -s -e -f bin/openspec-validation.jq "$report" >/dev/null
```

Rehearsed: `{"items":115,"passed":115,"failed":0}` on the base, `{"items":116,"passed":116,"failed":0}`
after each slice.

### 9.3 Commands actually run, and what each reported

All on 2026-09-25, by this packet's author, in a scratch clone of `e93a564a0` with its own
`bun install --frozen-lockfile`, each slice committed on `rehearse/140-3-r2` with the hooks on
(lefthook's tool-wiki, secrets, format and lint passed): `353d08b1c` (slice 1), `fa2a3911f` (slice 2), `0bc6a477a` (slice 3), `ce4e3daf9` (slice 4), `d80b3be56` (slice 5). Slice 2's red was the
slice-1 commit plus the codemod, 7.2, the install, Prettier and 7.3; its green 7.4 on top. Slice 3's
faults ran on slice 2's commit, slice 4's on slice 3's, slice 5's on slice 4's.

| Check                                                                        | Base `e93a564a0` | After slice 1 | Slice 2 red                                            | After slice 2                     | After slices 3–5           |
| ---------------------------------------------------------------------------- | ---------------- | ------------- | ------------------------------------------------------ | --------------------------------- | -------------------------- |
| strict OpenSpec (items · passed · failed)                                    | 115 · 115 · 0    | 116 · 116 · 0 | —                                                      | 116 · 116 · 0                     | 116 · 116 · 0              |
| devsync pins + labels                                                        | 25 pass          | 25            | 25                                                     | 25                                | 25                         |
| `wbs-core` (`bun test ./src`)                                                | 626 pass         | 626           | 626                                                    | 626                               | 626                        |
| backend modules + entrypoint                                                 | 36 pass          | 36            | 36                                                     | 36                                | 36                         |
| frontend focused (25 files)                                                  | 25 · 222         | same          | 14 failed \| 11 passed · 94 failed \| 130 passed (224) | 25 · 224                          | 25 · 224                   |
| typecheck, 4 projects                                                        | 0                | —             | 1: seven TS2345 in four runtime files                  | 0                                 | 0                          |
| lint, 4 projects; `wbs-fe-01:typecheck:module`                               | —                | —             | —                                                      | 0 · 0                             | 0 (slice 3)                |
| content hash of the 82 owned paths                                           | —                | —             | —                                                      | `858e7d97…`, rehearsal and replay | —                          |
| registry probe: Bun · `tsc` 7.0.2 · `tsc6` 6.0.3                             | —                | —             | —                                                      | 0 · 0 · 0                         | —                          |
| the eleven model tests at their seeds                                        | —                | —             | —                                                      | —                                 | 11 · 12 passed             |
| slice 3 faults (10) · offline slice 4 (75) · planner boot (6) · slice 5 (74) | —                | —             | —                                                      | —                                 | all as tabled              |
| Planner boot baseline, `bs1`–`bs6`, restored (r2)                            | —                | —             | —                                                      | —                                 | 25 pass; 6 faults; 25 pass |
| Chromium faults `e1`, `e1c`, `e2`, `e2c`                                     | —                | —             | —                                                      | —                                 | 1 · 0 · 1 · 0              |
| model sabotages on the base with 0.4.0 (69 comparable)                       | same run numbers | —             | —                                                      | —                                 | —                          |
| Planner-only `tool-devsync:test` (r1 only)                                   | —                | —             | —                                                      | 372 pass, 0 fail                  | 372 pass, 0 fail           |
| Planner-only `wbs-core` + `wbs-be-01` whole targets (r1 only)                | —                | —             | —                                                      | —                                 | status 0                   |
| Planner-only `wbs-fe-01:test` / `test:unit` (r1 only)                        | —                | —             | —                                                      | —                                 | 3,107 + 3 / 739 pass       |
| Planner-only selected Chromium E2E (r1 only)                                 | —                | —             | —                                                      | —                                 | 3 pass                     |
| Planner-only `nx format:check --all` (r1 only)                               | —                | —             | —                                                      | —                                 | status 0                   |

**The codemod is deterministic.** It was run in two fresh clones of the base, each with its own
install: the eight summary lines, the 77 paths and every byte after Prettier were identical, and the
second clone, taken through 7.2–7.4 from the extracted diffs, equalled the first clone's slice 2
commit (`git diff --quiet` exit 0) with content hash `858e7d97…`.

The earlier r1 rehearsal's planner-only runs are recorded in its `planner.txt`; those whole targets were not repeated for r2: `tool-devsync:test`
reported 372 pass and 0 fail; the two whole backend/core targets exited 0; `wbs-fe-01:test`
reported 148 files and 3,107 tests plus 2 files and 3 Bun-spawn tests; `test:unit` reported 59
files and 739 tests; the selected Chromium run reported 3 passed; and `nx format:check --all`
exited 0. These are rehearsal observations, not claims that the later integration commit passed.
The full h2puni gate and the index check after each executor commit remain planner checks (section
9.4).

### 9.4 Planner-only, with the expected relative delta

The backend boot file binds a port. After slice 4's offline records and before its commit, the
planner runs the boot baseline and the six boot faults in the same installed clone with network
permission. The six records are kept here, outside the executor's `proofs.txt`:

```sh
set -euo pipefail
mkdir -p "$TMPDIR/evidence" "$TMPDIR/passing"
bash "$TMPDIR/run-check.sh" planner-boot-baseline env -u CLAUDECODE -u AGENT bash -c \
  'cd apps/wbs/be-01 && bun test ./src/boot.db.test.ts'
bash "$TMPDIR/expect-status.sh" planner-boot-baseline 0
cat > "$TMPDIR/boot-proofs.txt" <<'EOF'
bs1
fail
bun
apps/wbs/be-01
src/boot.db.test.ts
releases the source when the port it was given is already taken
bs2
fail
bun
apps/wbs/be-01
src/boot.db.test.ts
refuses to report a clean stop when a release is refused
bs3
fail
bun
apps/wbs/be-01
src/boot.db.test.ts
refuses to report a clean stop when a release is refused
bs4
fail
bun
apps/wbs/be-01
src/boot.db.test.ts
starts the retention timer
bs5
fail
bun
apps/wbs/be-01
src/boot.db.test.ts
releases the source and the port when a step after the listener fails
bs6
fail
bun
apps/wbs/be-01
src/boot.db.test.ts
stops accepting before it closes the source it opened
EOF
test "$(( $(wc -l < "$TMPDIR/boot-proofs.txt") / 6 ))" -eq 6
bash "$TMPDIR/fault-loop.sh" "$TMPDIR/boot-proofs.txt" | tee "$TMPDIR/evidence/planner-boot-fault-loop.txt"
bash "$TMPDIR/run-check.sh" planner-boot-restored env -u CLAUDECODE -u AGENT bash -c \
  'cd apps/wbs/be-01 && bun test ./src/boot.db.test.ts'
bash "$TMPDIR/expect-status.sh" planner-boot-restored 0
```

Observed rehearsal values: baseline and restored file `25 pass`, `0 fail`; `bs1` `18 pass`,
`7 fail`; `bs2` `24 pass`, `1 fail`; `bs3` `20 pass`, `5 fail`; `bs4`, `bs5`, and `bs6`
each `24 pass`, `1 fail`. The loop requires every fault to exit 1 and its named test to fail,
then requires a separate green restored run for each fault. Planner records these seven statuses
in `verify.md` before slice 4 is committed.

| Check                                                                                                                                    | Why the planner's                                           | Expected                                                                                               |
| ---------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------- | ------------------------------------------------------------------------------------------------------ |
| Section 9.4 boot baseline and `bs1`–`bs6`, before the slice 4 commit                                                                     | Port binding needs network permission                       | Baseline `25 pass`; failures and restored greens as recorded above                                     |
| Section 8.4, the four Chromium faults, on the executor's slice 3 clone, then the two `Proof:` comments                                   | Chromium                                                    | `e1` and `e2` fail on `pageErrors` with a `TypeError` naming `isPromise`; `e1c`, `e2c` pass            |
| `env -u CLAUDECODE -u AGENT NX_DAEMON=false bunx nx run tool-devsync:test --skip-nx-cache`, after each slice's commit                    | Its namespacing test writes Git objects                     | Base count, unchanged after every slice; rehearsed `372 pass`, `0 fail` on the base, slice 2 and final |
| `env -u CLAUDECODE -u AGENT bun apps/wiki/cli/src/cli.ts check-indexes committed . <commit>` after each commit                           | Writes Git objects (batch-7 addendum, point 3)              | exit 0; no module index is touched                                                                     |
| `env -u CLAUDECODE -u AGENT NX_DAEMON=false bunx nx run-many -t test -p wbs-core wbs-be-01 --skip-nx-cache`                              | Whole targets, outside the focused files                    | exit 0                                                                                                 |
| `wbs-fe-01:test` and `wbs-fe-01:test:unit`, `--skip-nx-cache`                                                                            | Three tests spawn `bun` from Node                           | exit 0; test count base + 2                                                                            |
| `env -u CLAUDECODE -u CLAUDE_CODE_ENTRYPOINT -u AGENT CI=1 E2E_PORT_SHIFT=<n> NX_DAEMON=false bunx nx run wbs-fe-01:e2e --skip-nx-cache` | Chromium; the lifetime and fault probes bundle di-bag 0.5.0 | exit 0                                                                                                 |
| `env -u CLAUDECODE -u AGENT NX_DAEMON=false bunx nx format:check --all`                                                                  | Repository-wide                                             | exit 0                                                                                                 |
| `bin/h2puni-gate.sh <sha>` on the batch's integration commit                                                                             | The host gate; it installs from the new lockfile            | exit 0                                                                                                 |

If the suite directory move lands first, use that packet's moved wiki CLI entry point for the same `check-indexes committed` subcommand.

**Never install through a linked `node_modules`: it is shared with other lanes.** Run the planner
checks in the executor's clone, which has its own install. A worktree whose `node_modules` still
links to a 0.4.0 install fails the pins test's manifest case and every module test on 0.5.0 names:
that is the install, not a regression.

### 9.5 What none of this proves

- That the dev and prod deploys install the new tree: the dev poller restarts on a lockfile change,
  and prod builds images from the lockfile; neither is run.
- That any log query outside this repository keyed on `DI_BAG_MISSING_REGISTRATION` or
  `DiBagCleanupError` still matches; none is known here.
- That a module's label agrees with its README beyond what the unchanged label check proves: its
  known limit stands (section 1.1).
- That a fault this packet classifies as the repository's own (section 8.2's "what is out") behaves
  the same on 0.5.0 other than through the green suites that carry it.

## 10. Stop conditions

1. Step 0a's hash differs, or `status-before.txt` is not empty.
2. `openspec/changes/migrate-di-bag` exists before slice 1.
3. `node_modules/di-bag` is not 0.4.0 at slice 2 step 1, or not 0.5.0 after slice 2 step 5 or at
   the start of slices 3 to 5 (after the one permitted offline reinstall).
4. The registry's `latest` for `di-bag` or `di-bag-codemod` differs from 0.5.0 / 0.1.0, or 0.5.0
   declares any dependency, peer or engine (slice 2 step 2).
5. The codemod's eight summary lines, its 77 paths or their hash differ (slice 2 step 4), or any path
   it touched is not a plain modification.
6. `bun install --frozen-lockfile` exits non-zero or rewrites `package.json` or `bun.lock`.
7. `git apply --check` refuses 7.3 or 7.4.
8. A red fact of slice 2 step 7 differs — a frontend `status=0`, a typecheck that passes, a
   diagnostic outside the four named files, no `invalid close options` line, or devsync, core or
   backend red.
9. The content hash or the owned-path list of slice 2 step 8 differs.
10. A green suite's count differs from its N (plus 2 tests for the frontend), the probe prints fewer
    than eleven `ok` lines, or either compiler reports anything.
11. A `fail` record passes after the second try (preamble rule 20), or a `pass` twin **fails**
    (then another clause catches the fault, and the proof is not this clause's).
12. A model property passes under its sabotage (slice 5 step 2).
13. A file outside the slice's owned list changes, `cmp` reports a difference after a restore, or
    the hand-over `diff` prints anything.
14. Lint or typecheck fails on anything but an autofixable import-order or Prettier finding — and in
    slice 2 even those are a stop, because the hash would move.

## 11. Out of lane

Every path not in section 5. In particular: `application-exception` and
`caught-object-report-json`'s pins; the lifetime slot's, `RetirableRuntime`'s and
`PartialAcquisitionError`'s own `timeoutMs`; every historical `Proof:` comment (section 1.2);
`apps/wiki/**` and `docs/wiki-policy/**` (the suite directory move's lane); historical packets under
`docs/superpowers/plans/2026-09-*`; `openspec/changes/backend-startup-ownership/**`.

## 12. Hand-over to the next packet

- **WBS 040.13** (label surface) stays open. What closes it is a di-bag release whose `Module`
  exposes its label, or a documented, type-distinguishable marker on private bindings a
  slash-containing key cannot forge (packet D's route 1). The two forgeries of section 1.1 are its
  acceptance tests. The planner raises a possible 0.5.1 with Dany.
- **The next di-bag migration** reruns this packet's codemod pattern if the library ships one, and
  section 8's records against the new version: the fault patches are `--unidiff-zero` and
  re-expressible with the same conversion.
- **i-m4's recorded run** in `adopt-frontend-lifetimes/verify.md` (1) predates packet 050.7k's
  changes to the session owner; this packet's `verify.md` records the current run (2).

## 13. Assumptions recorded rather than asked

- **The lifetime contract keeps `timeoutMs`** (section 3.3); one translation in
  `acquireTransactionally`, proved by two tests and their faults.
- **Historical `Proof:` comments keep their 0.4.0 wording** (section 1.2).
- **`di-composition`'s requirement text is respelled in place** (`label` → `moduleLabel`,
  `inspectGraph()` → `graphSnapshot()`), with a dated design sentence, rather than MODIFIED by this
  change: the requirement's meaning is unchanged, and a second change owning it would collide at
  archive.
- **`backend-startup-ownership/design.md`** keeps `DiBag.withDisposal` in its historical reasoning.
- **The fault scope of section 8.2** is the faults whose outcome the library decides; the rest are
  carried by the green suites (section 8.2's "what is out").
- **No ADR, no CONTEXT.md term** (section 3.5).
- **The OpenSpec change's `.openspec.yaml` date is the executor's**; section 9.1 accepts any.
- **Rehearsal commits carry no `verify.md` entries**; the executors write theirs, and section 9.1's
  `fill=1` shows the diffs apply over them.

## 14. The brief, point by point

- **Batch-3 brief:** exact code as diffs around one deterministic, hash-checked codemod run; slices
  each finishable in one attempt (slice 2 is the largest, mostly waiting on four suites twice);
  red and green rehearsed; counts relative; every fault observed with its diagnostic;
  planner-only checks named; Prettier twice on this file; no absolute paths outside the Dispatch
  block.
- **Batch-6 addendum:** the red is rehearsed on the unchanged transaction (1); prescribed tests pass
  typecheck and lint (2); hand-over lists scoped to owned paths (3); every verification keeps its
  exit status (4); no staged rename (5); `bun test ./dir` paths (14); the fast-check model tests
  rerun at their seeds and every recorded sabotage rerun (15, 16); grep checks gated (19).
- **Batch-7 addendum:** Codex gpt-6-sol medium executor in a workspace-write sandbox and the `env -u` forms (1); each new clause its own negative,
  the clause-disabled twins `t1c`, `t2c`, `b1c`, `p1c`, `e1c`, `e2c` (2); index checks the planner's
  (3); `>` in every extraction (4); observed dates are the executor's and `fill=1` varies them (5);
  the pin moves here, as the planner allowed for this item (6); base named (8).

## 15. Ready to commit

| Slice | Subject                                                                                     | Paths |
| ----- | ------------------------------------------------------------------------------------------- | ----- |
| 1     | `docs(openspec): intent and spec for moving di-bag to 0.5.0`                                | 5     |
| 2     | `build(deps): move di-bag to 0.5.0 through its codemod and a residual edit`                 | 83    |
| 3     | `test(runtime): prove the close budget reaches di-bag and the browser entry holds on 0.5.0` | 6 + 2 |
| 4     | `docs(plans): record the di-bag move and observe its recorded faults again on 0.5.0`        | 5     |
| 5     | `test(frontend): observe every model sabotage again on di-bag 0.5.0`                        | 2     |

## 16. Planner decisions of 2026-09-25, disposed

The author stopped before writing this packet and reported that 0.5.0 exposes no module label
(section 1.1). The planner's five decisions, and where each is applied:

| Decision                                                                                                                                                                                                                                           | Applied in                                                                                                                                                                                                                                                    |
| -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 1. Take the label check (040.13) out; record the private `WeakMap`, the write-only `moduleLabel` and the two indistinguishable forgeries                                                                                                           | Section 1.1 (the evidence), 1.2, 12; the check's JSDoc (7.3) and the design sentence (7.6) name 040.13                                                                                                                                                        |
| 2. The executor runs the pinned codemod with the author's exact arguments, network for the registry only, then a residual diff; a content hash must equal the rehearsal's; record the codemod's report and its 62 items                            | `codemod.sh` (step 0b), slice 2 steps 4–8; section 3.2 (the 62 items and each resolution); the eight reports kept as evidence; the hash is SHA-256 over sorted paths, no Git objects                                                                          |
| 3. Pin, codemod output and residual in one slice, one green commit; proofs after                                                                                                                                                                   | Slice 2; slices 3–5                                                                                                                                                                                                                                           |
| 4. New faults for the three `di-bag/node` proofs, each with a clause-isolating twin; Chromium the planner's, observed by the author; every model test at its seed and every recorded sabotage with its run number; the `@ts-expect-error` fixtures | `b1`/`b1c` (slice 3), `e1`/`e1c`, `e2`/`e2c` (section 8.4, observed by the author in Chromium); slice 5 and section 8.3 (74 sabotages, run numbers, and the same patches on 0.4.0); `ts1`, `ts2` and the finding that no `check.ts` carries one (section 4.1) |
| 5. A new `sdd-lean` change, `migrate-di-bag`                                                                                                                                                                                                       | Section 3.5, 7.1                                                                                                                                                                                                                                              |

## 17. Review 1 dispositions

- Critical 1: Dispatch selects Codex gpt-6-sol medium in a workspace-write sandbox; only slice 2 requests network.
- Critical 2: the socket-using boot baseline and `bs1`–`bs6` run at the planner checkpoint in §9.4; offline suites and records exclude them.
- Important 1: §2 names the existing frontend lifetime proposal and specification.
- Important 2: the budget helper throws every unrelated refusal and returns only the DI Bag wait budget; `t3` and `t3c` observe the numeric bypass and its clause-isolating twin.
- Important 3: both fault helpers preserve applied patches in `evidence` and require separate restored-green logs.
- Minor 1: inventory states 81 slice 4 patches, 20 `partial.build()` calls, and 14 test-file plus one probe closes.
- Minor 2: §9.4 invokes the index check through the Bun wiki CLI.
