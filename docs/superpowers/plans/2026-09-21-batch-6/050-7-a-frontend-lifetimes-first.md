# 050.7a The frontend's lifetime owner, held to a model

|                     |                                                                                                                                                                                      |
| ------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Work item           | 050.7 "Three lifetimes with DI Bag and the runtime owner: application, session, project" — **first packet of several**                                                               |
| Size class          | M                                                                                                                                                                                    |
| Design              | **[The frontend lifetime slot: states, events, invariants](050-7-lifetime-slot-design.md)** — read it first; this packet executes it                                                 |
| Design it serves    | [Code organization design](../../specs/2026-09-19-code-organization-design.md): the three-lifetimes table, rules F1 and F2                                                           |
| Reviewed source map | [050.7 frontend lifetime map](../2026-09-21-batch-4/050-7-frontend-lifetime-map.md)                                                                                                  |
| Library research    | [DI Bag 0.4.0 React lifecycle guarantees](../../../research/2026-09-21-di-bag-0-4-lifecycle.md)                                                                                      |
| Execution contract  | [batch 1 README](../2026-09-19-batch-1/README.md): "Execution contract", "Rules for every executor", "Standard blocks every packet uses", "Hidden constraints every frontend packet" |
| Planning head       | `40be90d3` (`origin/main`, the Burokrat rename merged)                                                                                                                               |
| Revision            | fourth. Three review rounds each found a new race; section 17 says what changed in method, and sections 15 to 17 disposition every finding.                                          |

## 1. Goal and non-goals

**Goal.** Land the design document's owner, and nothing else. Two things:

1. **`openspec/changes/adopt-frontend-lifetimes`**, covering the whole of 050.7's target shape, so
   later packets tick a task instead of opening a change.
2. **`apps/wbs/fe-01/src/runtime/lifetime-slot.ts`**: the five-state, single-queue owner of
   [the design document](050-7-lifetime-slot-design.md) — synchronous withdrawal, deferred
   notification so no subscriber ever runs inside a transition, the generation rechecked after the
   disposal **and** after the factory, a transactional construction that gives back what it acquired,
   and a disposal failure or bounded-wait expiry that refuses the replacement and is terminal. Proved
   by 24 named example tests **and** a model-based `fast-check` test — it drains every request, then
   checks the ownership invariants over what happened — whose teeth are shown by six sabotage runs.

**Non-goals**: no library version change (`di-bag` stays `0.4.0`); no DI module, installer or
page-level runtime; no `composition.ts` or README edit; no React at all; no session or project
runtime; nothing reachable from the running page — which is why the whole proof runs in the DOM-free
tier in under half a second.

## 2. Why this shape, and why a model test

Three rounds of review found three races, each between two steps of a transition: two same-tick
replacements abandoning a runtime; a replacement arriving _during_ a disposal and passing a fence
checked only before it; and a subscriber invoked synchronously by a state change, requesting another
replacement before the factory ran. The design document has the table.

Hand-written scenarios kept missing the next interval, so the ownership rule is written down and a
**model-based** test generates the interleavings, re-entrant requests included. Rehearsed against the
implementation the previous revision shipped, it fails on its second case:

```text
Counterexample: [schedulerFor()`
`,[{"kind":"settle"},{"kind":"replace","disposal":"settles","partial":false,"reentry":"listener"}]]
Shrunk 2 time(s)
Caused by: AssertionError: r1: 1 acquisitions, 0 close attempts, live=r2: expected +0 to be 1
```

That is round 3's Critical 1 — a runtime built and never closed, from a listener's re-entrant request —
found in 250 ms by a test nobody had to imagine.

## 3. Read first

1. [The lifetime slot design](050-7-lifetime-slot-design.md), whole. It is 165 lines and it is the
   contract.
2. `AGENTS.md` (rules R1 to R5) and `LLM_README.md`.
3. The execution contract sections of the [batch 1 README](../2026-09-19-batch-1/README.md).
4. [DI Bag 0.4.0 React lifecycle guarantees](../../../research/2026-09-21-di-bag-0-4-lifecycle.md),
   "Durable implementation requirements" 1 to 5.
5. `apps/wbs/fe-01/src/components/chrome/fault-disclosure.ts`, the sanitized reporting this owner reuses.

## 4. Verified facts

Every claim below was read or run in a worktree off `40be90d3`. Line numbers are that tree's.

### 4.1 What DI Bag 0.4.0 actually does with a failure

Probed with `bun` against the installed `node_modules/di-bag` (`0.4.0`, pinned in
`tools/tool-devsync/src/toolchain-pins.test.ts:506`):

- a rejecting disposer makes `close()` reject with `DiBagCleanupError`:
  `DI_BAG_CLEANUP_FAILED: Failed to run 1 disposal callback(s);`
- a never-settling disposer under `close({ timeoutMs: 50 })` rejects with
  `DiBagCloseCancelledError`: `DI_BAG_CLOSE_TIMEOUT: Bag close timed out after 50ms; disposers still running: r;`
  whose `details` is `{"operation":"close","reason":"timeout","timeoutMs":50,"pending":["r"],"acquiring":[]}`
  and whose `cleanupPromise` is the shared shutdown. A disposer that settles after that rejection
  resolves it; one that rejects late rejects it with `DiBagCleanupError`. Both are exercised.
- **a partially acquired graph is released only by `close()` on its own bag.** Measured twice: after
  `bag.resolve('a')` succeeded and `bag.resolve('b')` threw, recorded disposals were `[]` and only
  `bag.close()` produced `["a"]`; and a factory that called `factoryCtx.pushDisposer(…)` and then threw
  left that disposer unrun until `bag.close()` — `[]` at the throw, `["pushed-first"]` after the close.
  `pushDisposer` needs `{ context: 'acquisition' }` as `fromSyncFactory`'s second argument, as
  `apps/wbs/be-01/src/boot.ts:201` uses it. That is why `PartialAcquisitionError` exists.
- `build()` and `resolve()` are **synchronous** for sync factories. `apps/wbs/be-01/src/boot.ts:89`
  awaits only because that graph has async work.

### 4.2 The frontend as it stands, and what this packet does not touch

- `apps/wbs/fe-01/src/modules/` holds six module directories and no `module.ts`. This packet adds no
  module and changes none of them.
- **`di-bag` and not `di-bag/node`**: `apps/wbs/fe-01/browser-packages.test.ts:48` and
  `e2e/browser-packages.spec.ts:50` carry observed proofs that the node entrypoint breaks the browser
  bundle. The slot imports `DiBagCloseCancelledError` from `di-bag`; its tests import `DiBag` from the
  same entrypoint.
- `apps/wbs/fe-01/src/components/chrome/fault-disclosure.ts` exports `discloseFault(thrown)` and
  `DisclosedFault` and imports `@shared/failures` and **no React**, so this owner may reuse it: the
  map's requirement that the lifecycle-failure boundary use the root fault path's sanitized reporting
  is met by calling it rather than by a second policy.
- `fast-check` is a root devDependency at `package.json:103` (`"fast-check": "^4.9.0"`, installed
  `4.9.0`); this packet adds no dependency. Two of its scheduler methods are **deprecated** and
  `wbs-fe-01:lint` refuses both (`@typescript-eslint/no-deprecated`, observed): `waitAll()` — use
  `waitIdle()` — and `waitOne()` — use `waitNext(1)`. The listings use the replacements.
- `apps/wbs/fe-01/src/test-tiers.test.ts:60` declares `DOM_EVIDENCE`, and it reads a test file that
  merely writes `document`, `window`, `location` or `localStorage` as needing a browser. Both new test
  files avoid those words and belong in the node tier.

### 4.3 How the node tier selects files, and what a red looks like here

`apps/wbs/fe-01/vitest.node.config.ts` sets `include: [...NODE_SUITES]`. A path on the command line is
a **filter applied after** that list, not an override: with the file absent from `NODE_SUITES`,
`bunx vitest run --config vitest.node.config.ts src/runtime/lifetime-slot.test.ts` prints
`No test files found, exiting with code 1`. Observed. So slice 2 adds both suite entries in the same
step as the test files, before any red run.

A red here is not a missing-module collection error: slice 2 writes the tests, their suite entries and
a **skeleton whose factory throws**, so the red selects every test it is about and fails on one
message. The skeleton's message carries no budget number, deliberately — tests that build a 50 ms slot
would otherwise produce a second diagnostic and an executor stop. Observed red: `Test Files 2 failed (2)`,
`Tests 25 failed (25)`, every one on `Error: the lifetime slot is not implemented`.

### 4.4 Targets, tiers and the sandbox

- fe-01 has `test`, `test:unit`, `lint`, `lint:fast`, `typecheck`, `build`, `e2e`, `e2e-packaged`, and
  **no** `lint:source`.
- **The executor never runs `wbs-fe-01:test:unit` or `wbs-fe-01:test` through Nx**: three of their
  tests spawn `bun` from Node and the sandbox refuses with `spawnSync bun EPERM`. It runs the sandbox
  unit command of step 0 instead.
- **`bun test <dir>` is a filter, not a path**: from the repository root it also collects the compiled
  copies a typecheck leaves under `dist/out-tsc/<dir>`. This packet prescribes no `bun test`, and its
  vitest commands were re-rehearsed after `wbs-fe-01:typecheck` had written
  `dist/out-tsc/apps/wbs/fe-01/*.test.js` into the same worktree: the tier selected exactly the same
  files and tests, because `include` is the explicit `NODE_SUITES` list and `dist` is outside it.
- The whole jsdom tier, the zoned tier, `wbs-fe-01:build`, `tool-devsync:test`,
  `twilight-burokrat:test` and every Chromium run are **planner-only**, with observed values in
  section 10.

### 4.5 The model test is deterministic, and fast

`{ seed: 20260923, numRuns: 300 }` is pinned, so the executor walks the interleavings the planner did.
Measured: the two runtime suites together run in **455 ms**; the model test's own file is about 350 ms.
Installed fast-check sets `endOnFailure` only when it is passed as `true`
(`node_modules/fast-check/lib/fast-check.js:1460`), and this packet does not pass it, so **shrinking is
on** — which is what produces the counterexamples in sections 2 and 9. The `endOnFailure: true` in a
failure message is fast-check printing how to reproduce that exact case, not what the run used.

### 4.6 The rehearsal, and its numbers

| What                                    | Observed                                                                      |
| --------------------------------------- | ----------------------------------------------------------------------------- |
| Sandbox unit command, before any change | `42 passed (42)` files, `614 passed (614)` tests, exit 0                      |
| Sandbox unit command, after both slices | `44 passed (44)` files, `639 passed (639)` tests, exit 0                      |
| The two new suites together             | `2 passed (2)` files, `25 passed (25)` tests, 455 ms                          |
| The skeleton red                        | exit 1, `Tests 25 failed (25)`, all on `the lifetime slot is not implemented` |
| `wbs-fe-01:typecheck`                   | exit 0 — and exit 0 under every mutation in section 9                         |
| `wbs-fe-01:lint`                        | exit 0                                                                        |
| Six sabotages of the model test         | each fails; section 9.1 has the counterexamples                               |
| Eight per-check mutations               | each fails its named test; section 9.2                                        |
| `openspec validate --all --json`        | exit 0, `113` items, `113` passed, `0` failed; this change `valid: true`      |
| Two real `git commit`s with lefthook on | exit 0 each                                                                   |

Absolute numbers are orientation only: every expectation in section 7 is relative to the baseline that
slice records itself.

### 4.7 Pins, kinds and the wiki index

`tool-devsync:test` passed with the new files committed (`366 pass`, `0 fail`). This packet adds no
project, target or CI path, so `apps/wiki/cli/src/policy/pilot-policy.test.ts` — which reads the
repository at `HEAD` through git — has nothing to disagree with. `docs/code-organization/kinds.json`
gains nothing: `tools/tool-devsync/src/service-kinds.ts:15` limits `SERVICE_ROOTS` to three backend and
library directories, and `src/runtime/` is outside all three.

**The wiki module index belongs to the packet that creates a module.** Nine READMEs carry a
`<!-- module-index … -->` comment today, none under `apps/wbs/fe-01`, and this packet adds no module
directory. `checkIndexes` (`apps/wiki/cli/src/indexes/check-indexes.ts:409`) reads the index comment and
the candidate's own entries and loads **no** mapping; `apps/wiki/cli/src/policy/trust.ts:1248` requires
a `docs/wiki-policy/modules.json` mapping only for an index whose membership matches a _selected pilot
boundary_, its Proof comment naming `docs/findings` as one that stays outside; and
`apps/wiki/cli/src/rules/kinds.ts:137` checks a validated README index plus a `contract.ts`. An earlier
revision claimed an index needs a pilot mapping, and claimed the frontend's CSS import blocks the
extractor — `apps/wiki/cli/src/relationships/typescript.ts:401` classifies a compiler-supported ambient
import as `ambient-non-code`. **Both claims are withdrawn**, here and in task 12. Section 12 assigns
the index to 050-7-b with the checker command.

`bin/tool-wiki-lint.sh:21` prints `{"schemaVersion":1,"status":"inactive",…}` and exits 0 when
`TOOL_WIKI_ACTIVATION_ROOT` names nothing and `TOOL_WIKI_REQUIRE_CERTIFIED` is `0` (its default); with
that variable `1`, the same state exits 78 (`bin/tool-wiki-lint.sh:19`). A `tool-wiki` tick on a local
commit therefore means the launcher refused nothing, not that a validator ran.

## 5. The shape

[The design document](050-7-lifetime-slot-design.md) is the contract: five states, the event list, the
eight invariants, and the two decisions — **notify from a microtask so no subscriber runs inside a
transition**, and **recheck the generation after the disposal and after the factory**. Read it before
the listings. What the packet adds is the exact code, the model test and the proofs.

Two consequences worth stating twice, because they change the interface:

- **There is no `open`.** A lifetime's first runtime is a `replace` on an empty slot, awaited like any
  other, so initial acquisition is bounded, queued and transactional. An `open` beside the queue was
  how an initial partial acquisition leaked and how a queued replacement overwrote a live runtime.
- **A service value is never a sentinel.** The queued request is a tagged union and so is the
  transition's outcome (`{ kind: 'retired' } | { kind: 'published'; services: S }`), so `S` needs no
  constraint and `createLifetimeSlot<null>()` behaves — there is a test.

## 6. File plan

The design document is **already committed** by the planner and is not the executor's to write.

| Path                                                                               | Slice | Create or modify | Note                                            |
| ---------------------------------------------------------------------------------- | ----- | ---------------- | ----------------------------------------------- |
| `openspec/changes/adopt-frontend-lifetimes/.openspec.yaml`                         | 1     | created by CLI   | written by `openspec new change`, never by hand |
| `openspec/changes/adopt-frontend-lifetimes/proposal.md`                            | 1     | create           | 393 words, section 8.1                          |
| `openspec/changes/adopt-frontend-lifetimes/specs/adopt-frontend-lifetimes/spec.md` | 1     | create           | six requirements, each with a normative SHALL   |
| `openspec/changes/adopt-frontend-lifetimes/tasks.md`                               | 1     | create           | 13 tasks; this packet ticks task 1              |
| `openspec/changes/adopt-frontend-lifetimes/verify.md`                              | 1–4   | create, append   | **every slice appends its own observations**    |
| `apps/wbs/fe-01/src/runtime/lifetime-slot.ts`                                      | 2     | create           | the state machine                               |
| `apps/wbs/fe-01/src/runtime/lifetime-slot.test.ts`                                 | 2     | create           | 24 named tests                                  |
| `apps/wbs/fe-01/src/runtime/lifetime-slot.model.test.ts`                           | 2     | create           | the model-based `fast-check` test               |
| `apps/wbs/fe-01/vitest.node-suites.ts`                                             | 2     | modify           | the two new entries, together                   |

**Nine paths.** Nothing else — no module, no installer, no component, no `main.tsx`, no manifest, no
`docs/wiki-policy/`.

## 7. Slices

Four slices. Each is one attempt, ends in one planner commit with the exact subject given, begins with
its own step 0, and **appends its own observations to `verify.md` before handing over**.

**Dispatch.** The launcher is `/home/df/wd/puni/puni-plan/exec/run-executor.sh`:

```sh
# slice 1, into a fresh clone
/home/df/wd/puni/puni-plan/exec/run-executor.sh 050-7-a-frontend-lifetimes-first slice-1 <base> \
  --batch batch-6 --preserve evidence
# every later slice reuses that clone
/home/df/wd/puni/puni-plan/exec/run-executor.sh 050-7-a-frontend-lifetimes-first slice-2 <base> \
  --batch batch-6 --preserve evidence --resume
```

**`--resume` on every slice after the first**, or the launcher exits 67 (`clone exists; pass --resume
or remove it`) — it refuses to clone over an existing destination, and the planner's alternative is to
move that clone aside deliberately. **No `--network`** is needed by any slice. Slice 4 also takes
`--seed <each earlier slice's preserved evidence directory>`, which the launcher merges into
`$TMPDIR/evidence`. Every log goes to
`$TMPDIR/evidence` with a slice-specific name; `verify.md` references basenames only, never an absolute
clone, home or temporary path, because it is published.

### Step 0 — at the start of every slice

- [ ] Record the head and the working tree:

  ```sh
  git rev-parse HEAD; git status --short --untracked-files=all
  ```

- [ ] Record the **sandbox unit command** baseline, and call its two numbers **F0** and **T0**:

  ```sh
  (cd apps/wbs/fe-01 && bunx vitest run --config vitest.node.config.ts \
    --exclude playwright-config.test.ts --exclude src/components/wbs/short-date.test.ts) \
    > "$TMPDIR/evidence/slice<N>-step0-unit.log" 2>&1; echo "exit=$?"
  ```

  Expected: exit 0. **Never** run `wbs-fe-01:test:unit` or `wbs-fe-01:test`.

- [ ] In slices 1 and 4 only, record the OpenSpec baseline and call `summary.totals.items` **V0**:

  ```sh
  OPENSPEC_TELEMETRY=0 bunx @fission-ai/openspec@1.12.0 validate --all --json \
    > "$TMPDIR/evidence/slice<N>-step0-openspec.json" 2>&1; echo "exit=$?"
  ```

### Slice 1 — the change, opened by the tool

Subject: `feat(fe-01): open the frontend lifetimes change`

Pre-edit check: `openspec/changes/adopt-frontend-lifetimes/` does not exist.

- [ ] Create the change **with the CLI**, never by hand:

  ```sh
  OPENSPEC_TELEMETRY=0 bunx @fission-ai/openspec@1.12.0 new change adopt-frontend-lifetimes \
    --schema sdd-lean > "$TMPDIR/evidence/slice1-openspec-new.log" 2>&1; echo "exit=$?"
  ```

  Expected: exit 0, `Created change 'adopt-frontend-lifetimes' at openspec/changes/adopt-frontend-lifetimes/`,
  and exactly one file created: `.openspec.yaml`.

- [ ] Write `proposal.md`, `specs/adopt-frontend-lifetimes/spec.md` and `tasks.md` **exactly** as
      sections 8.1, 8.2 and 8.3 give them, then `verify.md` with a `## Slice 1` heading holding this
      slice's commands and results.

- [ ] Validate:

  ```sh
  OPENSPEC_TELEMETRY=0 bunx @fission-ai/openspec@1.12.0 validate --all --json \
    > "$TMPDIR/evidence/slice1-openspec-after.json" 2>&1; echo "exit=$?"
  ```

  Expected: exit 0; `summary.totals.failed` is `0`; `summary.totals.items` is **V0 + 1**; the entry
  whose `id` is `adopt-frontend-lifetimes` has `"valid": true` and `"issues": []`. Read those fields
  out of the JSON.

- [ ] `GSETTINGS_BACKEND=memory bunx prettier --check openspec/changes/adopt-frontend-lifetimes`.

Hand over, **five** paths: `.openspec.yaml`, `proposal.md`,
`specs/adopt-frontend-lifetimes/spec.md`, `tasks.md`, `verify.md`, all `??` under
`openspec/changes/adopt-frontend-lifetimes/`. `F0`/`T0` unchanged by this slice.

### Slice 2 — the state machine, red then green

Subject: `feat(fe-01): own one lifetime as a serialized state machine`

Pre-edit check: `apps/wbs/fe-01/src/runtime/` does not exist, and
`openspec/changes/adopt-frontend-lifetimes/proposal.md` does.

- [ ] **Read [the design document](050-7-lifetime-slot-design.md) first.** The listings implement it;
      a change that contradicts it is a stop, not a judgement call.

- [ ] Write, in one step and before any run: `apps/wbs/fe-01/src/runtime/lifetime-slot.test.ts` exactly
      as section 8.4; `apps/wbs/fe-01/src/runtime/lifetime-slot.model.test.ts` exactly as section 8.5;
      the **skeleton** `apps/wbs/fe-01/src/runtime/lifetime-slot.ts` exactly as section 8.6; and both
      entries in `apps/wbs/fe-01/vitest.node-suites.ts`, in the list's sorted position between
      `src/modules/preferences/preferences.resource.test.ts` and `src/test-tiers.test.ts`:

  ```ts
  // The page's own lifetime ownership: plain TypeScript over DI Bag, no browser
  // global and no component, which is the whole point of rule F1.
  'src/runtime/lifetime-slot.model.test.ts',
  'src/runtime/lifetime-slot.test.ts',
  ```

- [ ] Run the red and record it:

  ```sh
  (cd apps/wbs/fe-01 && bunx vitest run --config vitest.node.config.ts src/runtime) \
    > "$TMPDIR/evidence/slice2-red.log" 2>&1; echo "exit=$?"
  ```

  Expected, observed by the planner: exit 1, `Test Files 2 failed (2)`, **`Tests 25 failed (25)`**,
  every one on `Error: the lifetime slot is not implemented`. `No test files found` means the suite
  entries are missing; `Tests no tests` means the skeleton is missing. Either is a stop, not a red.

- [ ] Replace the skeleton's body with section 8.7, exactly. Keep the `refusalSoFar()` accessor and
      its JSDoc: reading the refusal through a call is what stops the linter treating the terminal
      check as an impossible condition, and it is the check whose removal let a request that was
      already queued publish into a terminal slot.

- [ ] Green, twice — the directory, then the whole tier. Expected for the directory: exit 0,
      `Test Files 2 passed (2)`, `Tests 25 passed (25)`, about 450 ms. Then the sandbox unit command:
      exit 0, **F0 + 2** files and **T0 + 25** tests.

- [ ] `NX_DAEMON=false bunx nx run wbs-fe-01:typecheck` — exit 0. Required here: the interface is a
      generic whose members are readonly function-valued properties, and the scheduler's callbacks are
      where the planner's drafts failed twice, both times `TS2345`: once on a `then` callback returning
      a union of promises, and once on a disposal-mode parameter inferred as `never`.

- [ ] `NX_DAEMON=false bunx nx run wbs-fe-01:lint` — exit 0. Import order is autofixable with
      `bunx eslint --fix apps/wbs/fe-01/src/runtime`; the deprecated `waitAll`/`waitOne` are not, and
      the listings already use `waitIdle`/`waitNext(1)`.

- [ ] Append this slice's observations to `verify.md` under `## Slice 2`.

Hand over, **five** paths:

```text
?? apps/wbs/fe-01/src/runtime/lifetime-slot.model.test.ts
?? apps/wbs/fe-01/src/runtime/lifetime-slot.test.ts
?? apps/wbs/fe-01/src/runtime/lifetime-slot.ts
 M apps/wbs/fe-01/vitest.node-suites.ts
 M openspec/changes/adopt-frontend-lifetimes/verify.md
```

### Slice 3 — the sabotages and the per-check mutations

Subject: `test(fe-01): prove the lifetime owner's checks and its model test`

Pre-edit check: `apps/wbs/fe-01/src/runtime/lifetime-slot.ts` exists and the directory is green.

- [ ] Run the **six sabotages** of section 9.1 first: they are what says the model test has teeth. Each
      must fail; a sabotage that leaves the suite green is a stop.

- [ ] Then the **eight per-check mutations** of section 9.2, each alone.

- [ ] For every one: copy the passing file to `$TMPDIR`, inject, run
      `(cd apps/wbs/fe-01 && bunx vitest run --config vitest.node.config.ts src/runtime)`, run
      `wbs-fe-01:typecheck` (every mutation here compiles — a mutation that does not is a stop), record
      the counts and the named test's diagnostic, restore with `cp`, and prove the restore with `cmp`
      before asserting on any captured status. Save each patch with the block in section 9.

- [ ] Write each mutation's adjacent dated `Proof:` comment into `lifetime-slot.ts`, naming the fault
      and the observed test — the format `apps/wbs/be-01/src/boot.ts:94` uses.

- [ ] Green again after the comments; `wbs-fe-01:lint` and `wbs-fe-01:typecheck` exit 0; append
      everything to `verify.md` under `## Slice 3`.

Hand over, two paths: ` M apps/wbs/fe-01/src/runtime/lifetime-slot.ts` and
` M openspec/changes/adopt-frontend-lifetimes/verify.md`.

### Slice 4 — tick the change and hand over

Subject: `docs(fe-01): record the lifetime owner as done`

Dispatched with `--seed` for each earlier slice's preserved evidence directory.

- [ ] Tick **task 1** in `tasks.md` — `- [x]` — and nothing else.

- [ ] Append `## Slice 4` to `verify.md`: the failure-proof tables of section 9 with the diagnostics
      **the earlier attempts observed**, each row naming the attempt and the evidence basename. Do not
      claim any proof ran in this slice.

- [ ] Re-validate: exit 0, `failed: 0`, this change still `valid: true`, and `summary.totals.items`
      equal to **this slice's own V0** — ticking a checkbox adds no item.

- [ ] `prettier --check` every owned path; `wbs-fe-01:lint` and `wbs-fe-01:typecheck` exit 0.

- [ ] Print the cumulative diff, scoped to the paths this packet owns:

  ```sh
  git diff --name-only <slice-1 base> -- apps/wbs/fe-01 openspec/changes/adopt-frontend-lifetimes
  ```

  Expected: the nine paths of section 6, and nothing else.

Hand over: ` M openspec/changes/adopt-frontend-lifetimes/tasks.md` and
` M openspec/changes/adopt-frontend-lifetimes/verify.md`.

## 8. The code, rehearsed

Every listing is the post-Prettier text of a file that was written, run, type-checked, linted and
committed in the planner's worktree.

### 8.1 `openspec/changes/adopt-frontend-lifetimes/proposal.md`

```sh
python3 docs/superpowers/plans/read-rehearsal.py --document 38fc228dcc1b41fb67874ee2bfe945bfadc67dd5:openspec/changes/adopt-frontend-lifetimes/proposal.md
```

### 8.2 `openspec/changes/adopt-frontend-lifetimes/specs/adopt-frontend-lifetimes/spec.md`

Six requirements, validated as given: `valid: true`, no issues.

```sh
python3 docs/superpowers/plans/read-rehearsal.py --document 38fc228dcc1b41fb67874ee2bfe945bfadc67dd5:openspec/changes/adopt-frontend-lifetimes/specs/adopt-frontend-lifetimes/spec.md
```

### 8.3 `openspec/changes/adopt-frontend-lifetimes/tasks.md`

```sh
python3 docs/superpowers/plans/read-rehearsal.py --document 38fc228dcc1b41fb67874ee2bfe945bfadc67dd5:openspec/changes/adopt-frontend-lifetimes/tasks.md
```

### 8.4 `apps/wbs/fe-01/src/runtime/lifetime-slot.test.ts`

Real DI Bag graphs with chosen disposers, not hand-written `close` functions that reject: the refusals
under test are `DiBagCleanupError` and `DiBagCloseCancelledError`. Each fixture records its close
count, the `timeoutMs` it was given, and the slot's status **as seen from inside its own disposer**;
the re-entrancy tests count **factory calls**, because a close count of zero does not say whether a
runtime was ever built.

```sh
python3 docs/superpowers/plans/read-rehearsal.py 050-7-a-frontend-lifetimes-first/734-lifetime-slot.test.ts
```

### 8.5 `apps/wbs/fe-01/src/runtime/lifetime-slot.model.test.ts`

```sh
python3 docs/superpowers/plans/read-rehearsal.py 050-7-a-frontend-lifetimes-first/1354-lifetime-slot.model.test.ts
```

### 8.6 The slice 2 skeleton, `apps/wbs/fe-01/src/runtime/lifetime-slot.ts`

Everything down to and including the `LifetimeSlot` interface is exactly as section 8.7 has it, with
one import line instead of two and no `lateCleanupOf`; the file then ends:

```ts
/**
 * Not implemented yet: the red checkpoint's subject.
 *
 * The declarations above are the contract the tests were written against; this
 * body is replaced in the same slice, before anything is committed. Its message
 * carries no budget, so every test fails with the same one whatever budget it
 * asked for.
 */
export function createLifetimeSlot<S>(budgetMs: number = RETIREMENT_BUDGET_MS): LifetimeSlot<S> {
  void budgetMs;
  throw new Error('the lifetime slot is not implemented');
}
```

Its only import is
`import type { DisclosedFault } from '@/components/chrome/fault-disclosure';`.

### 8.7 `apps/wbs/fe-01/src/runtime/lifetime-slot.ts`, whole

```sh
python3 docs/superpowers/plans/read-rehearsal.py 050-7-a-frontend-lifetimes-first/1702-lifetime-slot.ts
```

## 9. Proofs

Each fault is injected **alone**. Copy the passing file to `$TMPDIR` first, save the mutation as a
patch under `$TMPDIR/evidence`, restore with `cp`, and prove the restore with `cmp` **before**
asserting on any captured status. Never `rm` a scratch file. Save a patch with one command, and
**stop** if its status is anything but 1 — a `diff` that failed for another reason must never become
evidence. Use this block exactly, `status=$?` **inside** the `else`: after a completed `if` it would
read the `if`'s own status, which is 0, and a real mutation would then print `diff failed: 0`, exit 0
and save nothing.

```sh
if out=$(diff -u "$TMPDIR/<name>.passing" "<the file>"); then
  printf 'the mutation changed nothing\n' >&2
  exit 1
else
  status=$?
  if [ "$status" -ne 1 ]; then
    printf 'diff failed: %s\n' "$status" >&2
    exit "$status"
  fi
fi
printf '%s\n' "$out" > "$TMPDIR/evidence/<name>.patch"
```

Rehearsed three ways, and these are the observations:

| Input                             | Observed                                                                            |
| --------------------------------- | ----------------------------------------------------------------------------------- |
| the two files differ (a mutation) | exit 0, and `<name>.patch` written — 305 bytes for the probe                        |
| the two files are identical       | `the mutation changed nothing` on stderr, exit 1, no patch written                  |
| the passing copy is missing       | `diff: … No such file or directory` then `diff failed: 2`, exit 2, no patch written |

Every fault below **compiles**: `wbs-fe-01:typecheck` exited 0 under each, rehearsed one at a time.

### 9.1 Six sabotages, which are what say the model test has teeth

| #      | Sabotage                                                                                                                                                                                                                                                                                                                                                                                       | Observed                                                                                                                                                                                                                                        |
| ------ | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **A1** | delete the serialization wait `if (ahead !== null) await ahead.catch(() => undefined);`                                                                                                                                                                                                                                                                                                        | `3 failed \| 22 passed (25)`. Model test: `AssertionError: r3: 1 acquisitions, 0 close attempts, live=null`, counterexample `-> [task${1}] promise::dispose r2 rejected …`, commands `[{retire},{replace,rejects,factory}]`, `Shrunk 1 time(s)` |
| **A2** | make the post-disposal fence always fire while keeping it a condition, so the code below it still narrows: `if (ordinal !== newest \|\| newest >= 0) throw new TransitionSupersededError(ordinal, newest);` (a bare unconditional `throw` makes TypeScript stop narrowing `request` below it and the mutant does not compile: TS2339, TS18046; found on the first slice 3 attempt, 2026-09-22) | `25 failed (25)`. Model test: `AssertionError: the latest request did not win: expected 'refused' not to be 'refused'`, counterexample `[{replace,settles,none},{settle}]`, `Shrunk 3 time(s)`                                                  |
| **A3** | delete the `if (failure instanceof PartialAcquisitionError) { … }` release block                                                                                                                                                                                                                                                                                                               | `5 failed \| 20 passed (25)`. Model test: `AssertionError: r1: 1 acquisitions, 0 close attempts, live=null`, counterexample `[{replace,settles,partial:true,none},{settle}]`, `Shrunk 2 time(s)`                                                |
| **A4** | delete the fence **after the factory** (`if (ordinal !== newest) { withdrawn = built; … }`)                                                                                                                                                                                                                                                                                                    | `2 failed \| 23 passed (25)`. Model test: `AssertionError: r2: 1 acquisitions, 0 close attempts, live=r3`, counterexample `[{retire},{replace,settles,factory}]`, `Shrunk 2 time(s)`                                                            |
| **A5** | delete the fence **after the disposal**                                                                                                                                                                                                                                                                                                                                                        | `2 failed \| 23 passed (25)`, both example tests, on `AssertionError: expected 1 to be +0` — a factory ran for a doomed request. **The model test stays green here**, and section 5 of the design says why                                      |
| **A6** | notify subscribers synchronously (`state = next; for (const listener of [...listeners]) listener();`)                                                                                                                                                                                                                                                                                          | `2 failed \| 23 passed (25)`: `third accounting: expected +0 to be 1` — round 3's leak — and the coalescing expectation. **The model test stays green on this implementation**, though it caught the same defect on the previous one            |

**One sabotage was withdrawn as vacuous**: "skip the disposal when the slot is already fatal" left all
300 cases green because the branch is unreachable — after a terminal failure nothing is published, so
nothing is ever withdrawn again. A3 is the reachable fatal-state ownership case that replaced it.

### 9.2 Eight per-check mutations

| #      | Fault, exactly                                                                                                      | Named test that must fail                                                                      | Observed                                                                                                                                                                                                                          |
| ------ | ------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **B1** | in `refuse`, delete `terminal.refusal = refusal;`                                                                   | `refuses every later transition of a slot whose retirement failed`                             | `3 failed \| 22 passed (25)`; `AssertionError: promise resolved "{ name: 'third' }" instead of rejecting`                                                                                                                         |
| **B2** | in `transition`, delete the line `if (refusalSoFar() !== null) throw terminal.refusal;`                             | `refuses a request that was already queued when the disposal failed`                           | `3 failed \| 22 passed (25)`; `AssertionError: expected [ 'rejected', 'fulfilled' ] to deeply equal [ 'rejected', 'rejected' ]`                                                                                                   |
| **B3** | **inside `lateCleanupOf`**, replace `return refusal.cleanupPromise;` with `return null;`                            | `fails the transition when the retirement outruns its budget, and keeps watching the disposal` | `4 failed \| 21 passed (25)`; `AssertionError: expected null to be an instance of Promise`. Mutating the _call site_ instead would not compile (`Property 'then' does not exist on type 'never'`), which is why the fault is here |
| **B4** | in `observeLate`, delete the whole `void late.then( … );` block                                                     | `observes a late disposal that finishes after the wait expired, without publishing anything`   | `3 failed \| 22 passed (25)`; `AssertionError: expected 'pending' to be 'settled'`                                                                                                                                                |
| **B5** | change the default parameter to `budgetMs: number = 4_000`                                                          | `gives the retirement the production budget when it is built with none`                        | `1 failed \| 24 passed (25)`; `AssertionError: expected [ 4000 ] to deeply equal [ 5000 ]`                                                                                                                                        |
| **B6** | in `accept`, delete the `if (held !== null) { … }` withdrawal block, keeping `newest += 1;`                         | `withdraws publication synchronously, before the first await`                                  | `17 failed \| 8 passed (25)`; the model test on `r1: 1 acquisitions, 0 close attempts, live=r2`, and `expected [] to deeply equal [ 'retiring' ]`                                                                                 |
| **B7** | in the construction `catch`, delete `publish({ status: 'fatal', fault: discloseFault(failure), terminal: false });` | `is fatal but not terminal when the replacement’s construction throws`                         | `4 failed \| 21 passed (25)`; `AssertionError: expected 'constructing' to be 'fatal'`                                                                                                                                             |
| **B8** | in the release `catch`, replace `refuse(releaseRefusal);` with an empty `catch { }`                                 | `is terminal when the half-finished construction cannot be released`                           | `2 failed \| 23 passed (25)`; `AssertionError: expected [Function] to throw error including 'DI_BAG_CLEANUP_FAILED' but got 'the lifetime could not be built, and …'`                                                             |

**Two checks were deleted rather than shipped unprovable**, and the code says so where they were: a
second terminal check after the disposal (a failing disposal throws from `refuse` inside it, so nothing
could break it) and, in earlier revisions, a pre-queue fence and a microtask deferral that the
post-disposal fence already decided. AGENTS.md R5: a check that cannot fail is worse than none.

## 10. Verification

### The executor runs, per slice

| Command                                                                             | Expected                                                |
| ----------------------------------------------------------------------------------- | ------------------------------------------------------- |
| the sandbox unit command of step 0                                                  | exit 0, F0/T0 recorded, then the slice's relative delta |
| `(cd apps/wbs/fe-01 && bunx vitest run --config vitest.node.config.ts src/runtime)` | slice 2's red, then exit 0 with `Tests 25 passed (25)`  |
| `NX_DAEMON=false bunx nx run wbs-fe-01:typecheck`                                   | exit 0, including under every mutation of section 9     |
| `NX_DAEMON=false bunx nx run wbs-fe-01:lint`                                        | exit 0                                                  |
| `GSETTINGS_BACKEND=memory bunx prettier --check <the slice's files>`                | exit 0                                                  |
| `OPENSPEC_TELEMETRY=0 bunx @fission-ai/openspec@1.12.0 validate --all --json`       | slice 1: V0 + 1 items; slice 4: V0 items; `failed: 0`   |

Keep the status of every command (`cmd > log 2>&1; echo "exit=$?"`). Never read a status through a
`tee` or a pipeline.

### Planner-only, with the values the planner observed

| Command                                                                                            | Observed                                                                         |
| -------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------- |
| `TZ=UTC bunx vitest run --no-file-parallelism --maxWorkers=1` in `apps/wbs/fe-01` (the jsdom tier) | exit 0, `123 passed (123)` files, `2921 passed (2921)` tests                     |
| `NX_DAEMON=false bunx nx run tool-devsync:test --skip-nx-cache`                                    | exit 0, `366 pass`, `0 fail`                                                     |
| `NX_DAEMON=false bunx nx run twilight-burokrat:test`                                               | exit 0, `764 pass`, `0 fail`, 19m, run alone on the host                         |
| `NX_DAEMON=false bunx nx run wbs-fe-01:build`                                                      | pending planner verification; nothing in the page's bundle imports this file yet |
| `CI=1 E2E_PORT_SHIFT=2400 … wbs-fe-01:e2e -- <three preference specs>`                             | exit 0, `21 passed (1.2m)`; this packet touches no component                     |
| `bin/h2puni-gate.sh <sha>`                                                                         | the planner's, after the last slice                                              |

Chromium is the planner's. Pick `E2E_PORT_SHIFT` as a multiple of 300 away from every other live run,
check the three ports (`+0`, `+100`, `+1100` from 3100/3200/4200) with `ss -ltn` first, and never kill
a process you cannot prove is yours (`ls -l /proc/<pid>/cwd`).

**Load-sensitive Burokrat tests, not this packet's.** `apps/wiki/cli` has CLI-spawning tests at Bun's
5000 ms default; the planner watched one exceed it by 30 ms under concurrent load and Nx report the
task flaky, while alone the suite was `764 pass`. Run it with no other heavy target. **Known race, not
this packet's**: `apps/wiki/cli/src/admission/claims.db.test.ts` ›
`bounds terminal lock contention and retries until a held write commits` — record and rerun once.

## 11. Stop conditions

Each is scoped to the slice that reads it, and each is false on that slice's real starting tree.

In any slice:

- a red run prints `No test files found` or `Tests no tests` instead of `Tests 25 failed (25)`.
- the model test fails on the finished implementation. Record the counterexample and the seed it
  prints and stop: it is deterministic, so a failure is a real race, not a flake.
- a sabotage in section 9.1 leaves the suite green, or a mutation in 9.2 leaves its **named** test
  passing. Restore, check the location, redo once, and stop if it happens again.
- a mutation does not compile. Restore and stop: every one here was rehearsed at `typecheck` exit 0.
- `bunx eslint` reports an error this packet does not name and `--fix` does not remove.
- any command wants the network, or any file outside section 6 needs changing.

## 12. The next 050.7 packets, in dependency order

1. **050-7-b, the preferences module through the runtime owner.** Ticks tasks 2 and 3. Owns
   `modules/preferences/module.ts` (sealed, labelled `frontend.preferences`, browser store private),
   the installer, the page's `application-lifetime.ts`, the `composition.ts` seam and the README. Four
   measured obligations: the installer is **transactional** (retain the bag, then resolve, and raise
   `PartialAcquisitionError` carrying that bag's bounded close); its close must be **provable** through
   a narrow typed seam registering one owned disposable, with a mutation replacing the delegation by a
   resolved no-op; the module's **wiki index** is written there — a `<!-- module-index … -->` comment
   declaring `module.frontend.preferences`, `module.ts` and every owned file, verified with
   `bun apps/wiki/cli/src/cli.ts check staged . HEAD <rule-policy>.json --rule MOD-INDEX` and
   `--rule MOD-LAYOUT`, and **no** `docs/wiki-policy/modules.json` edit (section 4.7); and
   `preferences`, the resource, stays a public module export only for `src/lib/remembered.ts`, recorded
   as rule-K2 debt and never put into a React context.
2. **050-7-c, the bootstrap and the fatal state.** Ticks task 4. `bootstrap()` **awaits** the first
   `replace` before `createRoot`, outside `<StrictMode>`; one application context exposing
   `RememberedPreferences` only; the sanitized fatal state rendered for both flavours.
3. **050-7-d, page hide, hot reload and restoration.** Ticks task 5. Map tests 2 and 3.
4. **050-7-e and 050-7-f, the project prerequisites.** Ticks tasks 8 and 9.
5. **050-7-g, the session runtime.** Ticks task 6. Needs 050-7-c.
6. **050-7-h, the project runtime.** Ticks tasks 10 and 11. Needs 050-7-e, 050-7-f, 050-7-g.
7. **050-7-i, Log out as a coordinated local exit.** Ticks task 7. Needs 050-7-g and 050-7-h.
8. **050-7-j, the boundary checks.** Ticks tasks 12 and 13.

## 13. Assumptions recorded rather than asked

- **The change is named `adopt-frontend-lifetimes`**: the adoption tail map's `adopt-di-composition` is
  the backend's, and batch 6's sibling packet opens it.
- **The retirement budget is 5000 ms for every lifetime**, named `RETIREMENT_BUDGET_MS`. Tests pass a
  short one; B5 is what says the production default is the one a real close receives.
- **A failed disposal is terminal; a failed construction whose acquisitions were released is not**, and
  a release that itself fails is terminal again. The design document argues it.
- **A superseded request is refused, not answered with the winner's services**, and a retirement never
  suffers supersession: every trigger's shared intent is to let go.
- **`Acquire<S>` is synchronous, and that is a contract**: it is what makes two fences sufficient. A
  lifetime needing asynchronous construction changes the type, adds a fence and adds a command to the
  model test.
- **The model test records rather than simulates.** Which of two overtaking requests reaches its
  factory is a timing fact; a model that predicted it would be the implementation twice.
- **Nothing in this packet is reachable from the running page.** The owner is proved in the fast tier
  before anything depends on it; 050-7-b is what makes it the page's.

## 14. Disposition of the defect classes the 040.6 review found

| Defect class                                            | How this packet avoids it                                                                                                     |
| ------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------- |
| Stop conditions that halt the packet's own later slices | Section 11 plus each slice's pre-edit check.                                                                                  |
| A command needing network under the default dispatch    | No slice needs `--network`.                                                                                                   |
| An encapsulation proof that builds its own host         | This packet ships no installer; section 12 names 050-7-b's production-path seam and its mutation.                             |
| Implementation before tests                             | Slice 2 writes both test files, their suite entries and a throwing skeleton, records `Tests 25 failed (25)`, then implements. |
| Recorded negatives that do not match the supplied tests | All fourteen rows of section 9 were injected alone against these listings, after Prettier, at `typecheck` exit 0.             |
| A handoff the prescribed workflow cannot produce        | Each slice lists the paths it changes with the count stated and matching, `verify.md` included.                               |
| OpenSpec files created by hand                          | Slice 1 runs `openspec new change … --schema sdd-lean` first.                                                                 |

## 15. Disposition of reviews 1 and 2

Reviews 1 and 2 are dispositioned in full in the previous revisions; review 3 confirmed C1, C3, I4, I6,
I8 and Minor 10 of review 2 as FIXED, and this revision closes the rest:

| Finding                                        | Verdict       | Where                                                                                                                                                                 |
| ---------------------------------------------- | ------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| review 2 C2 — construction acquires nothing    | **FIXED**     | `open()` is gone; **every** acquisition, the first included, runs through the transaction. §5, §8.7, and the test `releases a first construction that fails halfway`. |
| review 2 I5 — the property proves nothing      | **FIXED**     | The hand-written property is deleted. The model test of §8.5 replaces it, and §9.1's six sabotages are what say it has teeth.                                         |
| review 2 I7 — the `null` sentinel              | **FIXED**     | Tagged request **and** tagged outcome; `transition` returns `Outcome<S>`; `publishes a service contract that is itself null` is the test.                             |
| review 2 I9 / review 3 8 — the index rationale | **WITHDRAWN** | §4.7 and task 12 both corrected, with the three anchors that disprove the old claim.                                                                                  |
| review 2 Minor 9 — handover counts             | **FIXED**     | Five paths in slices 1 and 2, `verify.md` included.                                                                                                                   |

## 16. Disposition of review 3

| Finding                                                       | Verdict   | Where, and what was observed                                                                                                                                                                                                                                                                                                                                                                               |
| ------------------------------------------------------------- | --------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **C1** synchronous callbacks can supersede construction       | **FIXED** | Reproduced by the new model test on the old code (§2). Two decisions close it: notification is deferred to a microtask so no subscriber runs inside a transition, and the generation is rechecked **after the factory** as well. Tests `cannot be superseded by a subscriber running inside a transition` and `gives back a runtime whose own factory asked for another replacement`; sabotages A4 and A6. |
| **C2** `open` bypasses the transaction and the queue          | **FIXED** | `open` is deleted. The first publication is a `replace` on an empty slot — bounded, queued, transactional — and the bootstrap awaits it (§5, §12). Tests `publishes the first runtime through the same transaction as any other`, `releases a first construction that fails halfway, and stays buildable`, `never overwrites a runtime a queued request is about to publish`.                              |
| **C3** N3 does not type-check                                 | **FIXED** | Confirmed. The mutation is now **inside `lateCleanupOf`** (B3), rehearsed at `typecheck` exit 0, and §9 requires a typecheck under every mutation with a stop if one does not compile.                                                                                                                                                                                                                     |
| **I4** the `null` sentinel is still there                     | **FIXED** | Confirmed from the listing. `Outcome<S>` is tagged; the impossible guard is gone; a `null` service contract has its own test.                                                                                                                                                                                                                                                                              |
| **I5** the property does not establish its invariants         | **FIXED** | The property is replaced by the model test, whose recorded outcomes cover request results, disposal **attempts**, overlap, supersession and fatal states, and which generates partial acquisition and both kinds of reentry. §9.1 proves each claim by sabotage, and says plainly which two checks the model test does **not** catch.                                                                      |
| **I6** a surviving check has no effective negative            | **FIXED** | The redundant `accept()` terminal guard is **deleted** — with it removed the suite stayed green, so R5 says it goes — and so is a second terminal check after the disposal. What remains has B1 to B8, and the partial-release timeout and late success/rejection now have their own tests.                                                                                                                |
| **I7** slice 2's handover omits `verify.md`                   | **FIXED** | Slice 2 has an explicit append step and lists five paths.                                                                                                                                                                                                                                                                                                                                                  |
| **I8** task 12 keeps the withdrawn rationale                  | **FIXED** | Task 12 now requires validated module indexes and contracts, preserves existing pilot mappings, and names no `modules.json` obligation.                                                                                                                                                                                                                                                                    |
| **I9** the patch block can turn a failed `diff` into evidence | **FIXED** | §9's block exits with the captured status when it is not 1, before writing anything.                                                                                                                                                                                                                                                                                                                       |
| **Minor 10** three factual corrections                        | **FIXED** | `DOM_EVIDENCE` at `src/test-tiers.test.ts:60` (§4.2); `endOnFailure` is set only when passed `true` (`fast-check.js:1460`) so shrinking is on and the message's `endOnFailure: true` is reproduction advice (§4.5); and the mutation-to-property matrix is §9.1 and §9.2, from a fresh native rehearsal — six of the fourteen faults move the model test, and the rows say which.                          |

## 17. What changed in method, after three rounds

Three reviews each found a race the previous round's tests could not reach. The change is not another
fence: it is that the **rule is written down first** — [the design document](050-7-lifetime-slot-design.md),
with five states, the event list including reentry, and eight invariants that hold inside callbacks —
and that the interleavings are **generated against a reference recorder** instead of imagined, with the
generator's own teeth proved by six sabotage runs before the implementation was trusted. Two checks
that no sabotage could break were deleted rather than shipped. Where the generator is blind, §9.1 says
so in the same table instead of claiming coverage.

## 18. Disposition of review 3 (the dispatch review)

| Finding                                                          | Verdict   | Where                                                                                                                                                                                                                                                                                                                                                                                                                                                                                  |
| ---------------------------------------------------------------- | --------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Blocking** — §9's patch block exits 0 without saving evidence  | **FIXED** | Reproduced: with `status=$?` after the completed `if`, a differing file printed `diff failed: 0` and exited 0. §9 now carries the reviewer's block verbatim, `status=$?` inside the `else`, with the three rehearsed observations beside it: differing → exit 0 and a 305-byte patch; identical → `the mutation changed nothing`, exit 1, no patch; missing input → `diff: … No such file or directory`, `diff failed: 2`, exit 2, no patch. It is the only `status=$?` in the packet. |
| A5 and A6 are example-only                                       | accepted  | Left as they are, and §9.1 still says which sabotages the model test does not move.                                                                                                                                                                                                                                                                                                                                                                                                    |
| The model test's claim was too strong                            | **FIXED** | §1 and the design document now say what it does: it drains every request and then checks the invariants over what happened, watching only disposal overlap and the disposer's view continuously. The example tests carry the rest.                                                                                                                                                                                                                                                     |
| Slice 2 told the executor to keep an `eslint-disable` §8.7 lacks | **FIXED** | That instruction is gone; the surviving suppression is the one inside `refuse`, and slice 2 now points at the `refusalSoFar()` accessor instead. No suppression is invented.                                                                                                                                                                                                                                                                                                           |
| Later launches need `--resume`                                   | **FIXED** | §7's dispatch block shows both forms and names exit 67.                                                                                                                                                                                                                                                                                                                                                                                                                                |
