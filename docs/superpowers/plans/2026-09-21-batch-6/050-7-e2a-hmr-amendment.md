# 050.7 e2a — hot module replacement closed by amendment: document replacement stated, gated replacement deferred

|             |                                                                                                                                                                                                                    |
| ----------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Work item   | 050.7 "Three lifetimes with DI Bag and the runtime owner: application, session, project" — closes the HMR half of OpenSpec task 5                                                                                  |
| Size class  | S — one executor slice: a delta-spec amendment, three planning-document edits, one characterisation test with five negatives                                                                                       |
| Predecessor | [050.7 e2, held](050-7-e2-hmr-ownership.md) (four review rounds, three reproduced races, two abandoned mechanisms); [050.7e](050-7-e-page-lifecycle.md), merged: the `pagehide`/`pageshow` retirement it relies on |
| Decision    | Dany, 2026-09-23: take the **amendment** path of the held record's section 1, not a gated in-document replacement mechanism                                                                                        |
| Schema      | OpenSpec change `adopt-frontend-lifetimes`, already `sdd-lean`. This packet checks task 5 and adds no change directory                                                                                             |

## Revision note (round 1)

Review 1 (`050-7-e2a-hmr-amendment.review1.md`) found no critical defect and reproduced every anchor,
diff, count and negative. Section 15 disposes of its four important and five minor findings.

## 1. Goal, decision, non-goals

**Goal.** Make the contract say what the code does. Today an edit to
`apps/wbs/fe-01/src/runtime/application-bootstrap.tsx` (or anything above it that no module accepts)
reloads the whole page. The held record established, in four review rounds, that this reload cannot
pass the spec's "A failed or expired retirement refuses the replacement" gate, and that the map's
sentence "Vite HMR disposal uses the same terminal retirement gate" promises something no code does.
Dany decided on 2026-09-23 to amend the contract rather than build the gate. This packet:

1. adds one requirement to the delta spec that names **document replacement** (a full reload: the
   old document's `pagehide` starts retirement, nobody waits for it, nothing refuses the reload, and
   the new document bootstraps regardless) and states that **gated in-document replacement** is not
   provided until a mechanism meets the existing refusal requirement;
2. scopes that refusal requirement to replacements inside one document, and removes "hot-reload
   disposal" from the list of close triggers, because no such trigger exists;
3. amends the lifetime map and the slot design record with the same distinction;
4. adds **one** test that proves the one guarantee a document replacement still has — retirement
   has started, synchronously, before the `pagehide` dispatch returns — with five production-path
   negatives;
5. checks task 5, appends a `verify.md` entry, and marks the held record closed by amendment,
   keeping its adversarial history for whoever builds the gated mechanism later.

**Non-goals.**

- **No production code.** `application-bootstrap.tsx`, `lifetime-slot.ts`,
  `preferences.resource.ts` and every other source file are read and mutated only for negatives, and
  restored byte-for-byte. `application-bootstrap.tsx`'s JSDoc (lines 96–102) already says the module
  has no `import.meta.hot` handling and points at 050.7e for what a later HMR packet must design; that
  stays true under the amendment and is not edited.
- **No gated in-document replacement**, no `import.meta.hot` registration, no ownership token. The
  held record's section 4 is the reason.
- **No browser probe.** The held record's section 5 explains why its round-3 probe was dropped; the
  guarantee this packet proves is observable without a browser (section 3.3).
- **No `CONTEXT.md` entry.** None of the frontend lifetime vocabulary (retirement, withdrawal, slot,
  page hide) lives in `CONTEXT.md` today; the lifetime map is where these terms are defined, and the
  two new ones go there with the rest (assumption 1, section 12).

## 2. Read first

| File                                                                                    | Why                                                                                                                |
| --------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------ |
| `AGENTS.md`, `LLM_README.md`                                                            | Rules R1–R5 and the routing index.                                                                                 |
| `docs/superpowers/plans/2026-09-19-batch-1/README.md`                                   | "Execution contract" and "Standard blocks every packet uses": the strict OpenSpec block and the patch-save form.   |
| [050.7 e2, held](050-7-e2-hmr-ownership.md)                                             | Sections 1 and 3: the two options and why a full reload is not the gate. This packet closes it.                    |
| `openspec/changes/adopt-frontend-lifetimes/specs/adopt-frontend-lifetimes/spec.md`      | The requirements the amendment edits (lines 38–44 and 57–64) and extends.                                          |
| `apps/wbs/fe-01/src/runtime/application-bootstrap.tsx`                                  | `startRetirement` (303–314), `onPageHide` (316–322), the listener registration (351). Read only.                   |
| `apps/wbs/fe-01/src/runtime/lifetime-slot.ts`                                           | `accept` (383–393: synchronous withdrawal) and `transition` (307–320: disposal begins before the first real wait). |
| `apps/wbs/fe-01/src/runtime/application-bootstrap.test.tsx`                             | The `the page-lifecycle retirement trigger` block, where the new test goes.                                        |
| `docs/superpowers/plans/2026-09-21-batch-4/050-7-frontend-lifetime-map.md`              | "Application owner" and test 2 of "Exact lifecycle tests", both amended here.                                      |
| `openspec/changes/adopt-frontend-lifetimes/tasks.md` task 5, `verify.md`'s 050.7e parts | What is being checked, and the entry shape this slice appends.                                                     |

## 3. Verified facts

All read or run on 2026-09-23 against `474be8df` (main `0ad6f109` plus planning documents).

### 3.1 What a `pagehide` does today, before its dispatch returns

- `application-bootstrap.tsx:316-322`: `onPageHide` calls `invalidateRoot()` and then
  `startRetirement()`, both synchronously. `startRetirement` (`:303-314`) calls
  `dependencies.slot.retire()` and attaches only a `.catch`; nothing awaits it.
- `lifetime-slot.ts:383-393`, `accept()`: runs synchronously inside `retire()` and publishes
  `{ status: 'retiring' }` before `retire()` returns its promise.
- `lifetime-slot.ts:307-320`, `transition()`: with no transition already running (`ahead === null`),
  the async body runs synchronously up to `await disposeWithdrawn()`, and `disposeWithdrawn`
  (`:295-304`) calls `disposing.close({ timeoutMs: budgetMs })` before its own first `await`. So
  when the page is live and idle, the runtime's disposal has **begun** by the time the dispatch
  returns. When a transition is already running, disposal waits for it — the new test deliberately
  uses an idle live page, and the spec scenario says so.
- `apps/wbs/fe-01/src/modules/preferences/preferences.resource.ts`, line 78: `if (!isLive()) throw new Error(WITHDRAWN);`, and production wires
  `isLive` to `applicationSlot.snapshot().status === 'live'` (`application-runtime.ts:160`). A
  preference access through a handle the withdrawn runtime published therefore throws from the
  moment `accept()` has run.
- `application-bootstrap.tsx:351`: the only `pagehide` registration.

### 3.2 Why a development edit is a document replacement

No module in `apps/wbs/fe-01/src` registers hot-update acceptance in its source: `grep -rn
"import.meta.hot" apps/wbs/fe-01/src` prints exactly one line, `application-bootstrap.tsx:98`, which
is JSDoc text saying the module has no such dependency. Source is not the whole story, because an
accepting boundary can also be **injected** at transform time: `apps/wbs/fe-01/vite.config.ts:84`
installs `@vitejs/plugin-react` (installed `6.1.1`), whose React Refresh wrapper injects
`import.meta.hot.accept` only into modules that define components. Neither `main.tsx` nor
`application-bootstrap.tsx` defines one. Measured on 2026-09-24 with the development server this
tree serves (`bunx vite --port 5977 --strictPort` from `apps/wbs/fe-01`, placeholder `VITE_BE_URL`
and `VITE_GW_URL`, stopped by its own pid afterwards): the served `src/main.tsx` contains no
`import.meta.hot` at all; the served `src/runtime/application-bootstrap.tsx` contains it once, inside
the same JSDoc text; the served `src/components/chrome/lifetime-fault.tsx`, a component module,
contains `import.meta.hot.accept`. So the chain from the bootstrap to the page's entry has no
accepting boundary, and the held record's section 3.1 traces Vite's own `propagateUpdate` from such
an edit to `full-reload`.

The second spec scenario (section 7.1) rests on that basis, and **no automated check keeps it
true**: it is kept by review (section 9.4, and step 7's pending list). A later option — a
TypeScript-compiler-API scan asserting that neither chain file contains an `import.meta`
`MetaProperty` and neither defines a component — is out of scope here.

### 3.3 What 050.7e's tests already prove — measured, not assumed

Each fault was injected into the unchanged tree, the named suite run from `apps/wbs/fe-01`, and the
file restored and `cmp`-verified. "Bootstrap files" is `application-bootstrap.test.tsx`,
`application-bootstrap.model.test.tsx` and `application-bootstrap.strictmode.test.tsx` (19 tests
green before); "runtime" is `src/runtime/` (7 files, 71 tests green before).

| Fault injected                                                                        | Existing suite, observed                                                                                                                                                                                                                                                           |
| ------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `pagehide` registration (`application-bootstrap.tsx:351`) removed                     | Bootstrap files: 12 failed, among them `retires the runtime and invalidates the root when pagehide fires (persisted=false, a flag this trigger never reads)` (`application-bootstrap.test.tsx:347-370`) and the model property. **Listener presence is already proved.**           |
| `startRetirement();` (`:321`) → `setTimeout(startRetirement, 0);`                     | Bootstrap files: 2 failed: the model property (`a runtime live before a pagehide trigger was still the one live at the end`, seed `20260924`) and `… refused when that retirement times out …` on `expected 'fatal' to be 'retiring'` — a 20 ms budget racing `waitFor`'s polling. |
| `startRetirement();` → `queueMicrotask(startRetirement);`                             | Runtime: 1 failed: the same timeout test, by the same timing accident.                                                                                                                                                                                                             |
| `invalidateRoot();` (`:320`) → `queueMicrotask(invalidateRoot);`                      | Runtime: 1 failed: `a persisted pageshow rebuilds into a genuinely fresh root …`.                                                                                                                                                                                                  |
| a macrotask wait inserted before `lifetime-slot.ts:320`'s `await disposeWithdrawn();` | Runtime: 8 failed — the bootstrap model property, the slot model property and six `application-services-context.test.tsx` cases; none names the `pagehide` path.                                                                                                                   |

**Conclusion.** Packet e proves that `pagehide` starts retirement at all. It does **not** prove the
property the amendment rests on — that retirement has started _before the dispatch returns_ — except
by accident: every existing test waits with `waitFor` or a macrotask before looking, and the two
deferral faults are caught only by a timing race and a property whose end-of-run drain happens to
exclude macrotasks. Hence one new test (section 7.6) that reads everything synchronously after the
dispatch, and whose five negatives each fail it at the assertion for the guarantee they break
(section 8).

### 3.4 The existing requirements the amendment touches

- `spec.md:38-44`, "One retirement per runtime, ordered by lifetime", lists "page hide and hot-reload
  disposal" as close triggers. There is no hot-reload disposal trigger in the code and, under the
  amendment, none is promised; the edit removes it and says a reload retires through page hide.
- `spec.md:57-64`, "A failed or expired retirement refuses the replacement", is unconditional. Read
  against a reload it is unsatisfiable (held record, section 3). The edit appends a scoping sentence:
  it governs every replacement inside one document, including any future gated one, and document
  replacement is governed by the new requirement. Nothing in the refusal requirement's four
  scenarios changes.
- `spec.md:184-202`, "A restored page rebuilds only after retirement succeeds": a persisted
  restoration is the **same** document, so it stays under the refusal requirement unchanged. The new
  requirement's scenario is phrased for a `pagehide` that does not persist the page, which is what a
  reload dispatches.
- `proposal.md` never mentions HMR or reload handling beyond a local-exit note (line 39); it is not
  edited.
- The slot design record names "hot-reload disposal" once, in its events table
  (`050-7-lifetime-slot-design.md:53`).
- The lifetime map names HMR at lines 59, 66, 78 and 142 (test 2).

## 4. The amended contract, in one table

| Under a document replacement (a reload)                                                   | Status                                                                 | Kept by                                                                 |
| ----------------------------------------------------------------------------------------- | ---------------------------------------------------------------------- | ----------------------------------------------------------------------- |
| The React root is taken down before the `pagehide` dispatch returns                       | Guaranteed                                                             | The new test; fault N3                                                  |
| Publication is withdrawn before the dispatch returns                                      | Guaranteed                                                             | The new test; faults N1, N2                                             |
| Disposal has begun before the dispatch returns (page live and idle)                       | Guaranteed                                                             | The new test; fault N4                                                  |
| A preference access through a handle the old runtime published throws                     | Guaranteed                                                             | The new test; fault N5                                                  |
| The dispatch waits for the disposal                                                       | **Not provided.** A listener's return value is ignored by the platform | Stated; no fault can make it true, so no negative exists (section 9.4)  |
| Completion of the disposal is observed; a failure is reported                             | **Not provided** once the old document is gone                         | Stated                                                                  |
| A failed or expired retirement refuses the reload                                         | **Not provided**                                                       | Stated; the refusal requirement is scoped away from this case           |
| A terminal refusal crosses into the new document                                          | **Not provided**; the new document bootstraps regardless               | Stated                                                                  |
| Gated in-document replacement (bootstrap replaced inside the live document, after retire) | **Not provided** until a mechanism meets the refusal requirement       | The requirement's last sentence; the held record's races are its checks |

## 5. File plan

| Path                                                                               | Change                                                                        | Section |
| ---------------------------------------------------------------------------------- | ----------------------------------------------------------------------------- | ------- |
| `openspec/changes/adopt-frontend-lifetimes/specs/adopt-frontend-lifetimes/spec.md` | modify: two edited requirements, one added requirement with two scenarios     | 7.1     |
| `docs/superpowers/plans/2026-09-21-batch-4/050-7-frontend-lifetime-map.md`         | modify: application owner paragraph, one hazard, the coordinator list, test 2 | 7.2     |
| `docs/superpowers/plans/2026-09-21-batch-6/050-7-lifetime-slot-design.md`          | modify: one events-table row                                                  | 7.3     |
| `openspec/changes/adopt-frontend-lifetimes/tasks.md`                               | modify: task 5 checked, with the dated closing note                           | 7.4     |
| `docs/superpowers/plans/2026-09-21-batch-6/050-7-e2-hmr-ownership.md`              | modify: title, header table, section 1's decision paragraph                   | 7.5     |
| `apps/wbs/fe-01/src/runtime/application-bootstrap.test.tsx`                        | modify: one new test; afterwards, five `Proof:` comments                      | 7.6, 8  |
| `openspec/changes/adopt-frontend-lifetimes/verify.md`                              | modify: this slice's own appended entry                                       | 6       |

Seven paths, all modified, none created. No file enters a module directory, so no `module-index`
change. `docs/findings/current-document-check-exemptions.json` is **not** touched: its `legacy-root`
excuse covers pre-namespacing library roots, which nothing here cites, and every relative link this packet and
its diffs add resolves (`../2026-09-21-batch-6/050-7-e2-hmr-ownership.md` from the map; this
document's own basename from the held record, once the planner has committed it).

## 6. Slice 1 — the amendment, its test, and its negatives

One executor attempt. It ends with a hand-over; the planner reviews and commits.

### Step 0 — from the repository root

Set `$reviewed` to the commit from the slice note and `$plan_checks` to the absolute directory
containing the [checkout gate](../checks/reviewed-checkout.sh).

```sh
bash "$plan_checks/reviewed-checkout.sh" "$reviewed"
```

Baselines, each with its status kept:

```sh
set -euo pipefail
cd apps/wbs/fe-01
if bunx vitest run src/runtime/ > "$TMPDIR/evidence/base-runtime.log" 2>&1
then status=0; else status=$?; fi
echo "status=$status" >> "$TMPDIR/evidence/base-runtime.log"
if bunx vitest run --config vitest.node.config.ts --exclude playwright-config.test.ts \
  --exclude src/components/wbs/short-date.test.ts > "$TMPDIR/evidence/base-sandbox.log" 2>&1
then status=0; else status=$?; fi
echo "status=$status" >> "$TMPDIR/evidence/base-sandbox.log"
grep -E "Test Files|Tests |^status=" "$TMPDIR/evidence"/base-runtime.log "$TMPDIR/evidence"/base-sandbox.log
```

Expected: `status=0` twice. **Record both file and test counts.** Rehearsed on `474be8df`:
`7 files`, `71 tests` for the runtime directory. The sandbox node tier was rehearsed only after the
diffs (`46 files`, `674 tests`); the slice compares against its own step-0 number, whatever it is.

```sh
set -euo pipefail
report=$(mktemp "$TMPDIR/evidence/openspec-base.XXXXXX.json")
bash docs/superpowers/plans/checks/validate-openspec.sh "$report"
jq -c '.summary.totals' "$report"
```

Expected: exits 0 and prints one totals object. **Record `passed`.** Rehearsed:
`{"items":114,"passed":114,"failed":0}`.

The executor never runs `wbs-fe-01:test`, `wbs-fe-01:test:unit`, `wbs-fe-01:e2e` or
`tool-devsync:test`; section 9.3 names them for the planner.

### Steps

- [ ] 1. Step 0 above.
- [ ] 2. **Extract and apply the six diffs of section 7, in order.** `git apply` without `--index`
      or `--cached` writes only the working tree, which the contract allows; the check and the apply
      are separate commands so a failed check stops the shell.

  ```sh
  set -euo pipefail
  packet=docs/superpowers/plans/2026-09-21-batch-6/050-7-e2a-hmr-amendment.md
  patches=$(mktemp -d "${TMPDIR:?}/e2a-patches-XXXXXX")
  bash "$(dirname -- "$packet")/read-frontend-plan-patches.sh" "$packet" "$patches" flat-patches
  count=$(ls "$patches" | wc -l)
  echo "extracted=$count"
  test "$count" -eq 6
  for p in "$patches"/0[1-6].diff; do
    git apply --check "$p"
    git apply "$p"
  done
  echo "all patches applied"
  ```

  Expected: `extracted=6`, then `all patches applied`. Any `error:` line is stop condition 3. If
  the sandbox's command guard refuses `git apply` itself (not a failed check), run the same loop with
  `patch -p1 --forward --dry-run -i "$p"` then `patch -p1 --forward -i "$p"` in place of the two
  `git apply` lines, and record which tool applied the diffs. The author applied all six both ways
  against `474be8df` and got byte-identical files.

- [ ] 3. **The contract validates.** Rerun the strict OpenSpec block of step 0 with its report
      named `openspec-after.XXXXXX.json` instead of `openspec-base.XXXXXX.json`. Expected: exits 0,
      `passed` equal to step 0's number — the total counts changes and specs, not requirements.
- [ ] 4. **Green.** Rerun both step-0 Vitest commands with the same wrappers, into
      `after-runtime.log` and `after-sandbox.log`. Expected: `status=0`; the runtime directory at
      step 0's files and step 0's tests **+ 1** (rehearsed `7 files`, `72 tests`); the sandbox node
      tier **exactly** step 0's counts (rehearsed `46 files`, `674 tests`) — the test file is a jsdom
      suite, not in `vitest.node-suites.ts`. This test is green on unchanged production code by
      design: it characterises what `pagehide` already does. Its teeth are the negatives in step 6,
      not a red checkpoint.
- [ ] 5. **Durable typecheck and lint.**

  ```sh
  set -euo pipefail
  if NX_DAEMON=false bunx nx run wbs-fe-01:typecheck > "$TMPDIR/evidence/typecheck.log" 2>&1
  then status=0; else status=$?; fi
  echo "status=$status" >> "$TMPDIR/evidence/typecheck.log"
  if NX_DAEMON=false bunx nx run wbs-fe-01:lint > "$TMPDIR/evidence/lint.log" 2>&1
  then status=0; else status=$?; fi
  echo "status=$status" >> "$TMPDIR/evidence/lint.log"
  grep -E "^status=" "$TMPDIR/evidence"/typecheck.log "$TMPDIR/evidence"/lint.log
  ```

  Expected: `status=0` in both (rehearsed: both exit 0 with the test applied). An autofixable
  import-order or Prettier lint error is fixed with `bunx eslint --fix <file>` (preamble rule 17).

- [ ] 6. **The five negatives of section 8**, one at a time, each restored and `cmp`-verified before
      the next. Then add the five `Proof:` comments exactly where section 8 says, dated with the
      date **the executor observed** each failure, and rerun the new test alone:
      `(cd apps/wbs/fe-01 && bunx vitest run src/runtime/application-bootstrap.test.tsx -t 'starts retirement before its pagehide dispatch returns')`.
      Expected: exactly one test passed and none failed; the rest of the file is reported skipped
      (rehearsed: `Tests 1 passed | 17 skipped (18)`). Then rerun step 5's typecheck-and-lint block
      unchanged, into `typecheck-final.log` and `lint-final.log`, so the file with its `Proof:`
      comments is what lint saw. Expected: `status=0` in both.
- [ ] 7. **Append this slice's entry to `openspec/changes/adopt-frontend-lifetimes/verify.md`**, as
      a new `## Packet 050.7e2a — document replacement amendment` section after the last existing
      one, with `### Negative-proof observations` and `### Slice verification` subsections in the
      shape of the 050.7e entries above it. Its own observations only: step 0's baselines as numbers;
      the extraction output; each command's status and counts; the five faults, each with the message
      it failed on; and, under slice verification, "Task 5 is checked: hot-reload disposal is closed
      by amendment (Dany, 2026-09-23) — a development edit to the bootstrap is a document
      replacement, and a gated in-document replacement is not provided"; the note "the requirement's
      disjunct 'or queued it behind a transition that is already running' is stated, not proved: the
      new test and its scenario cover an idle live page only"; and the note "the scenario 'An edit to
      the bootstrap reloads the document' has no automated check; it rests on vite.config.ts's React
      plugin (@vitejs/plugin-react 6.1.1, refresh runtime injecting import.meta.hot.accept only into
      modules that define components) injecting no accepting boundary into main.tsx or
      application-bootstrap.tsx, neither of which defines a component, and is kept by review" —
      followed by the list of what
      stays **pending planner verification** (section 9.3). Evidence references are basenames
      relative to this attempt's evidence directory, never absolute paths.
- [ ] 8. **Formatting, after the last edit.** Owned-file Prettier over all seven paths, `--write`
      then `--check`:

  ```sh
  set -euo pipefail
  owned="openspec/changes/adopt-frontend-lifetimes/specs/adopt-frontend-lifetimes/spec.md
  docs/superpowers/plans/2026-09-21-batch-4/050-7-frontend-lifetime-map.md
  docs/superpowers/plans/2026-09-21-batch-6/050-7-lifetime-slot-design.md
  openspec/changes/adopt-frontend-lifetimes/tasks.md
  docs/superpowers/plans/2026-09-21-batch-6/050-7-e2-hmr-ownership.md
  apps/wbs/fe-01/src/runtime/application-bootstrap.test.tsx
  openspec/changes/adopt-frontend-lifetimes/verify.md"
  GSETTINGS_BACKEND=memory bunx prettier --write $owned > "$TMPDIR/evidence/prettier-write.log" 2>&1
  GSETTINGS_BACKEND=memory bunx prettier --check $owned > "$TMPDIR/evidence/prettier-check.log" 2>&1
  if NX_DAEMON=false bunx nx format:check --all > "$TMPDIR/evidence/format-check.log" 2>&1
  then status=0; else status=$?; fi
  echo "status=$status" >> "$TMPDIR/evidence/format-check.log"
  tail -2 "$TMPDIR/evidence/prettier-check.log" "$TMPDIR/evidence/format-check.log"
  ```

  Expected: the check prints `All matched files use Prettier code style!` and `status=0`. Rehearsed:
  every diff in section 7 is already in its post-Prettier form (`prettier --check` passed on all six
  rehearsed files; the held record's re-padded header table is part of its diff).

- [ ] 9. Rerun the strict OpenSpec block once more, its report named `openspec-final.XXXXXX.json`,
      **after** the `verify.md` edit, so the document
      just changed is what was validated. Expected: exits 0, `passed` equal to step 0's.
- [ ] 10. **Hand over.**

  ```sh
  set -euo pipefail
  git status --porcelain --untracked-files=all | tee "$TMPDIR/evidence/status-after.txt"
  ```

  Expected: exactly the seven paths of section 5, each as ` M`, and nothing else. Step 0 required an
  empty status, so every line here is this slice's own.

Planner commit subject: `test(wbs-fe-01): state document replacement and prove its pagehide retirement starts`.

### Dispatch

The launcher takes the packet basename, the slice label and the base commit. This block holds the
only absolute path in this document.

```sh
/home/df/wd/puni/puni-plan/exec/run-executor.sh 050-7-e2a-hmr-amendment 1 <base> --batch batch-6 --batch-dir docs/superpowers/plans/2026-09-21-batch-6 --slice-note 'reviewed base <base>' --preserve evidence
```

`<base>` is the reviewed commit that contains this document. No `--seed`: nothing reads earlier
attempts' evidence. No `--network`: nothing reaches a host. `--slice-note` is how step 0 learns the
reviewed SHA from outside the clone; without it step 0 cannot pass.

## 7. The diffs

[Packet fixtures](050-7-e2a-hmr-amendment-patches.tar.gz) supply the numbered patch files.

Six unified diffs against `474be8df`, applied in this order by step 2. Each is the post-Prettier
form.

### 7.1 `spec.md` — the scoping edits and the new requirement

`patches/01.diff`

### 7.2 The lifetime map

The first hunk splits the application-owner paragraph: its "Vite HMR disposal uses the same terminal
retirement gate" sentence goes, and a new paragraph defines the two terms.

`patches/02.diff`

### 7.3 The slot design record

`patches/03.diff`

### 7.4 `tasks.md` — task 5

The decision date in the note is Dany's decision date, a fact, not an observation date.

`patches/04.diff`

### 7.5 The held record

Only the title, the header table and section 1's second half change. Sections 2 to 9 — the reasons,
the three races and the two abandoned mechanisms — stay verbatim, and the new paragraph says they
describe the state before the amendment.

`patches/05.diff`

### 7.6 `application-bootstrap.test.tsx` — the one new test

Inserted directly after `retires the runtime and invalidates the root when pagehide fires …` inside
`describe('the page-lifecycle retirement trigger', …)`. It uses only helpers the file already has
(`recordingRoot`, `pageHideEvent`, `FakeApp`, `installApplicationRuntime`, `fakeBrowserStorage`,
`waitFor`). `isLive` is wired to the test's own slot, as `application-runtime.test.ts`'s
`once isLive is wired to a real slot` block does, so the withdrawal is the one production uses.
The close never settles on its own, so the synchronous reads cannot be satisfied by a disposal that
happened to finish; the test releases it at the end and waits for `empty` so nothing is left pending.

`patches/06.diff`

## 8. Proofs

Every fault below was injected for real in the planner's worktree on 2026-09-23, the new test run
alone with `-t 'starts retirement before its pagehide dispatch returns'` (1 test ran, 17 skipped),
the file restored from a `cp` copy and `cmp`-verified, and the test rerun green before the next.
The executor repeats each one with the README's patch-save form:

```sh
set -euo pipefail
cp <file> "$TMPDIR/<basename>.passing"
# …apply the edit named below…
if diff -u "$TMPDIR/<basename>.passing" <file> > "$TMPDIR/evidence/<name>.patch"
then echo "nothing was injected" >&2; exit 1; else test $? -eq 1; fi
cd apps/wbs/fe-01
if bunx vitest run src/runtime/application-bootstrap.test.tsx \
  -t 'starts retirement before its pagehide dispatch returns' > "$TMPDIR/evidence/<name>.log" 2>&1
then status=0; else status=$?; fi
echo "status=$status" >> "$TMPDIR/evidence/<name>.log"
cd ../../..
cp "$TMPDIR/<basename>.passing" <file>
cmp <file> "$TMPDIR/<basename>.passing"
grep -E "AssertionError|Tests |^status=" "$TMPDIR/evidence/<name>.log"
```

Restore **before** reading the status. `status=0` voids the proof: re-read the location, redo once
(preamble rule 20), then stop (stop condition 5).

| Id  | File and exact edit                                                                                                                                                                                                          | Rehearsed failure (2026-09-23)                                                                       | `Proof:` comment goes directly above                                                     |
| --- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------- |
| N1  | `application-bootstrap.tsx:351`: the line `  dependencies.eventTarget.addEventListener('pagehide', onPageHide);` deleted                                                                                                     | `AssertionError: pagehide returned before withdrawing the runtime: expected 'live' to be 'retiring'` | the `expect(slot.snapshot().status, 'pagehide returned before withdrawing the runtime')` |
| N2  | `application-bootstrap.tsx:321`, inside `onPageHide`: `    startRetirement();` → `    setTimeout(startRetirement, 0);`                                                                                                       | the same message as N1                                                                               | the same assertion, below N1's comment                                                   |
| N3  | `application-bootstrap.tsx:320`, inside `onPageHide`: `    invalidateRoot();` → `    queueMicrotask(invalidateRoot);`                                                                                                        | `AssertionError: pagehide returned before invalidating the root: expected +0 to be 1`                | the `expect(root.unmounts(), 'pagehide returned before invalidating the root')`          |
| N4  | `lifetime-slot.ts:320`, in `transition()`, the **six-space-indented** `      await disposeWithdrawn();` (not the eight-space one at `:364`): insert above it `      await new Promise((resolve) => setTimeout(resolve, 0));` | `AssertionError: pagehide returned before the disposal began: expected +0 to be 1`                   | the `expect(closeCalls, 'pagehide returned before the disposal began')`                  |
| N5  | `apps/wbs/fe-01/src/modules/preferences/preferences.resource.ts`, line 78: `if (!isLive()) throw new Error(WITHDRAWN);` → `if (false) throw new Error(WITHDRAWN);`                                                           | `AssertionError: expected [Function] to throw an error`                                              | the `expect(() => { detail.write(true); }).toThrow(…)`                                   |

N2 is the fault the amendment is about: a retirement deferred to a later task is one a reload may
never run. N1 and N2 share an assertion because they break the same guarantee by different routes;
each other assertion has its own fault, so no single mutation hides a second check. Each `Proof:`
comment names the injected fault, the observed message and the executor's own observation date, in
the file's existing form (`// Proof: on <date>, <fault> failed this test with <message>.`); none is
written before its failure has been observed.

## 9. Verification

### 9.1 Every fenced diff applies, extracted from this document

Run by the author against a disposable tree built from `git archive 474be8df`, after the final
Prettier pass on this document:

```sh
set -euo pipefail
packet=docs/superpowers/plans/2026-09-21-batch-6/050-7-e2a-hmr-amendment.md
work=$(mktemp -d "${TMPDIR:?}/e2a-extract-XXXXXX")
mkdir -p "$work/patches" "$work/tree"
bash "$(dirname -- "$packet")/read-frontend-plan-patches.sh" "$packet" "$work" patches
count=$(ls "$work/patches" | wc -l)
echo "extracted=$count"
test "$count" -eq 6
git archive 474be8df | tar -x -C "$work/tree"
git -C "$work/tree" init -q
git -C "$work/tree" add -A
git -C "$work/tree" -c user.email=x@example.invalid -c user.name=x commit -qm base
for p in "$work"/patches/0[1-6].diff; do
  git -C "$work/tree" apply --check "$p"
  git -C "$work/tree" apply "$p"
done
echo "all patches applied"
```

Observed on 2026-09-23:

```
extracted=6
all patches applied
```

### 9.2 Commands run by the author, and what each reported

All on 2026-09-23 in the private planning worktree at `474be8df`, `env -u CLAUDECODE
-u CLAUDE_CODE_ENTRYPOINT`, not inside an executor sandbox.

| Command                                                                                                   | Before                                          | After the six diffs                                                               |
| --------------------------------------------------------------------------------------------------------- | ----------------------------------------------- | --------------------------------------------------------------------------------- |
| `(cd apps/wbs/fe-01 && bunx vitest run src/runtime/)`                                                     | exit 0, `7 files`, `71 tests`                   | exit 0, `7 files`, `72 tests`                                                     |
| the new test alone (`-t 'starts retirement before its pagehide dispatch returns'`)                        | —                                               | exit 0, `1 passed`, `17 skipped` (18)                                             |
| sandbox node tier (README's command)                                                                      | not run on this base                            | exit 0, `46 files`, `674 tests`                                                   |
| `NX_DAEMON=false bunx nx run wbs-fe-01:typecheck --skip-nx-cache`                                         | —                                               | exit 0                                                                            |
| `NX_DAEMON=false bunx nx run wbs-fe-01:lint --skip-nx-cache`                                              | —                                               | exit 0                                                                            |
| `NX_DAEMON=false env -u AGENT bunx nx run wbs-fe-01:test --skip-nx-cache`                                 | not run on this base                            | exit 0, `131 files`, `2996 tests`; zoned `2 files`, `3 tests`                     |
| the strict OpenSpec block                                                                                 | exit 0, `{"items":114,"passed":114,"failed":0}` | exit 0, `{"items":114,"passed":114,"failed":0}`                                   |
| `OPENSPEC_TELEMETRY=0 bunx @fission-ai/openspec@1.12.0 validate adopt-frontend-lifetimes --strict --json` | —                                               | exit 0, `valid: true`, `issues: []`                                               |
| `prettier --check` on the six rehearsed files, then `NX_DAEMON=false bunx nx format:check --all`          | —                                               | both exit 0                                                                       |
| the five faults of section 8                                                                              | —                                               | each failed the new test with the message in section 8, restored, `cmp`-identical |
| the five faults of section 3.3 against the **unchanged** test file                                        | exit 0                                          | as tabulated in section 3.3                                                       |

OpenSpec: **114 before, 114 after, 0 failed.** The item total counts change directories and specs,
not requirements, so an added requirement does not move it.

### 9.3 Planner-only, with the expected relative delta

| Check                                                                                                                        | Expectation                                              | Author's rehearsal                                                                                 |
| ---------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------- | -------------------------------------------------------------------------------------------------- |
| `NX_DAEMON=false env -u CLAUDECODE -u CLAUDE_CODE_ENTRYPOINT -u AGENT bunx nx run wbs-fe-01:test`                            | the jsdom tier's baseline **+ 1** test, **+ 0** files    | after: exit 0, `131 files`, `2996 tests`; the base was not re-run                                  |
| `NX_DAEMON=false env -u CLAUDECODE -u CLAUDE_CODE_ENTRYPOINT -u AGENT bunx nx run wbs-fe-01:test:unit`                       | unchanged: the file is not in the node tier              | not run                                                                                            |
| `NX_DAEMON=false env -u CLAUDECODE -u CLAUDE_CODE_ENTRYPOINT -u AGENT bunx nx run tool-devsync:test --skip-nx-cache`, staged | exit 0; no module README, no project target, no new path | not rehearsed with the slice applied; the commit helper ran it for this document's own commit only |
| `bin/h2puni-gate.sh <sha>`                                                                                                   | exit 0 on the shared build host                          | not run; pending, never reported as passed                                                         |

No browser run is required: nothing in the bfcache spec or any other Playwright file changes, and the
guarantee under test is observable in jsdom.

### 9.4 What none of this proves

- **That a real reload's disposal completes.** It is the point of the amendment that nothing does.
- **That the dispatch does not wait.** True by the platform — `EventTarget` ignores a listener's
  return value and a listener cannot block on a promise — so no production fault can make it false,
  and this packet claims it as a stated property, not a proved one (addendum 20).
- **That a development edit reloads rather than hot-updates.** Established by source reading
  (section 3.2 and the held record's 3.1), kept by no automated check. A future `import.meta.hot`
  registration in fe-01 would make the second scenario false without failing any test; the new
  requirement's last sentence makes such a change a gated in-document replacement that must first
  meet the refusal requirement, so the review of that change is where it is caught. A code-shape
  scanner for it was not added: addendum 18 says such checks must resolve symbols, and a regex over
  `import.meta.hot` would be exactly the check it warns against. Nor would a source scan alone be
  enough: the React plugin injects acceptance at transform time into component modules (section
  3.2), so a future scan must also assert that neither chain file defines a component.
- **Retirement starting while a transition is already running.** The disposal then waits behind the
  running one (section 3.1), so "disposal has begun" is only guaranteed for an idle live page. The
  requirement says "begun … or queued it behind a transition that is already running", the scenario
  says "no transition running", and the new test uses an idle live page. The queued case is proved
  by nothing here beyond the slot's own serialization tests; the withdrawal and the preference
  refusal hold either way, because `accept()` is synchronous regardless.

## 10. Stop conditions

Each is false on the real starting tree, checked on 2026-09-23.

1. Step 0's status is not empty, or `base` differs from the slice note's SHA.
2. Step 0's runtime baseline is not `status=0`, or its OpenSpec block exits non-zero.
3. A diff in section 7 fails `git apply --check`, or the extraction does not print `extracted=6`.
   Stop and report the exact error; do not hand-edit a file into shape.
4. The `-t` filter matches zero tests or more than one.
5. A negative leaves the new test passing after one careful redo, or fails it with a different
   assertion than section 8 names.
6. After step 4, the runtime directory is not step 0 **+ 1** test, or the sandbox node tier moved at
   all.
7. At hand-over, any path outside section 5's seven is listed.
8. Anything asks for a Git state change in the clone, a network call, a browser, or `--no-verify`.
9. `claims.db.test.ts` › `bounds terminal lock contention and retries until a held write commits`
   fails: a known racy test that is not this packet's. Record it, rerun once, do not touch it.

## 11. Out of lane

- Every production file: `application-bootstrap.tsx`, `lifetime-slot.ts`, `apps/wbs/fe-01/src/modules/preferences/preferences.resource.ts`,
  `application-runtime.ts`, `main.tsx`. Mutated only for section 8's negatives and restored.
- `proposal.md` of the change, `CONTEXT.md`, `docs/adr/`: untouched. The decision is recorded in the
  held record and the task note; it has one real alternative, but it is not hard to reverse — adding
  the gated mechanism later is exactly what the new requirement allows — so it does not meet the bar
  for an ADR.
- [050.7e](050-7-e-page-lifecycle.md), which quotes the map's old HMR sentence in its section 3.1:
  a merged packet's historical quotation, left as it was.
- `e2e/lifetime-bfcache*.ts`, `playwright.config.ts`, `bun.lock`, `package.json`: untouched.

## 12. Assumptions recorded rather than asked

1. **The two new terms live in the lifetime map, not `CONTEXT.md`.** `CONTEXT.md` holds none of the
   frontend lifetime vocabulary today; adding two terms without their neighbours would split one
   glossary across two files. A later packet that moves the lifetime vocabulary moves these with it.
2. **"Before the dispatch returns" is the contract, not "before the document is discarded".** The
   platform would still run a microtask queued by the listener, so `queueMicrotask(startRetirement)`
   would still start retirement under a real reload; the contract is stricter than that minimum
   because synchronous start is what the code does and the only boundary a jsdom test can observe
   without a browser. Measured: that deferral fails the new test with N1's message too.
3. **The spec edits live in the existing delta file**, not a new change: `adopt-frontend-lifetimes`
   is unarchived, its requirements are all `ADDED`, and task 5 belongs to it.
4. **The refusal requirement is scoped by a sentence, not re-headed.** Renaming it would break every
   packet and verification entry that cites its title.

## 13. Batch-6 addendum, point by point

| Point                                      | Meets it? | Basis                                                                                                                                                                        |
| ------------------------------------------ | --------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 1. Reproduce the failure on unchanged code | Partly    | There is no defect to reproduce: the test characterises existing behaviour and is green on unchanged code (step 4 says so). Its teeth are five rehearsed faults (section 8). |
| 2. Typecheck and lint                      | Yes       | `wbs-fe-01:typecheck` and `wbs-fe-01:lint` both exit 0 with the test applied (section 9.2); step 5 repeats them.                                                             |
| 3. Cumulative path counts                  | Yes       | Hand-over is exactly section 5's seven paths; the planner's only own path is this document, committed before dispatch.                                                       |
| 4. Failure-visible commands                | Yes       | Every test and Nx command keeps its status in the log; the negatives restore before reading status.                                                                          |
| 5. HEAD-reading rename tests               | N/A       | No rename of a project, target or CI path.                                                                                                                                   |
| 6. Sandbox facts                           | Yes       | The sandbox runs only focused Vitest, the node tier, typecheck, lint, format and OpenSpec; section 9.3 lists the rest.                                                       |
| 7. Known racy test                         | Yes       | Stop condition 9.                                                                                                                                                            |
| 8. Names                                   | Yes       | No product or module identifier is introduced or repointed.                                                                                                                  |
| 9. Slice form, baselines, proofs, privacy  | Yes       | One slice, relative baselines, five negatives with observed messages, no absolute path except the dispatch line.                                                             |
| 10. Pins                                   | Yes       | No dependency or lockfile edit.                                                                                                                                              |
| 11. Pipeline-status masking                | Yes       | No status is read through a pipeline: every status comes from an `if … then … else status=$?` wrapper around one command.                                                    |
| 12. Planner command chaining               | Yes       | The dispatch is one command; the commit helper stops on its own failures.                                                                                                    |
| 13. Module indexes                         | N/A       | No new file.                                                                                                                                                                 |
| 14. Bun directory filters                  | N/A       | No `bun test` directory argument; Vitest from `apps/wbs/fe-01`.                                                                                                              |
| 15. Interleaving property                  | N/A       | No lifecycle code changes; the existing model property is untouched and still runs in step 4.                                                                                |
| 16. Model-based remedy                     | N/A       | No lifecycle mechanism is built. The held record's rounds ended in a decision (Dany, 2026-09-23), not a fifth mechanism; a gated one, if built, owes this point in full.     |
| 17. Seeded evidence                        | N/A       | The slice reads no earlier attempt's evidence.                                                                                                                               |
| 18. Symbol-based boundary checks           | N/A       | No scanner is added; section 9.4 says why a regex one was declined.                                                                                                          |
| 19. Guard grep inputs                      | Yes       | No prescribed `grep` decides a status; the one in section 3.2 is the author's reading, cited as such.                                                                        |
| 20. Claims match proof strength            | Yes       | Section 4 marks each property proved or stated; section 9.4 lists what nothing here proves.                                                                                  |

## 14. Ready to commit

| Slice | Paths                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                           | Subject                                                                                |
| ----- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------- |
| 1     | `openspec/changes/adopt-frontend-lifetimes/specs/adopt-frontend-lifetimes/spec.md`, `openspec/changes/adopt-frontend-lifetimes/tasks.md`, `openspec/changes/adopt-frontend-lifetimes/verify.md`, `docs/superpowers/plans/2026-09-21-batch-4/050-7-frontend-lifetime-map.md`, `docs/superpowers/plans/2026-09-21-batch-6/050-7-lifetime-slot-design.md`, `docs/superpowers/plans/2026-09-21-batch-6/050-7-e2-hmr-ownership.md`, `apps/wbs/fe-01/src/runtime/application-bootstrap.test.tsx` — **seven modified** | `test(wbs-fe-01): state document replacement and prove its pagehide retirement starts` |

After the commit the host gate runs on the shared build host with the committed hash, and its printed
running-hash line and exit status are recorded; anywhere else it is reported as not run, with the
reason.

## 15. Disposition of review round 1

- **Important 1 (task 5's checked headline still names hot-reload disposal) — FIXED.** Diff 7.4's
  headline now reads "Page hide and persisted restoration join one application retirement;
  restoration rebuilds only after it succeeds; a development edit that reaches the bootstrap is a
  document replacement that retires through page hide." Historical copies in the 050.7a and 050.7e
  packets are left as they were.
- **Important 2 (`preferences.resource.ts` has no path) — FIXED** in section 3.1, section 8's N5 row
  and section 11: `apps/wbs/fe-01/src/modules/preferences/preferences.resource.ts`.
- **Important 3 ("SHALL NOT claim" is not a behaviour) — FIXED.** Diff 7.1 now reads "The old
  document SHALL NOT wait for the disposal; its completion and its failure are not observed by fe-01
  and refuse nothing; the new document's bootstrap SHALL run regardless, and no terminal refusal
  SHALL cross from the old document to the new one."
- **Important 4 (the reload scenario has no check) — FIXED by stating the basis and the gap.**
  Section 3.2 now names the React plugin's transform-time injection as the real boundary question,
  and records a fresh measurement of the served modules. Step 7's pending list carries the
  reviewer's sentence. A TypeScript-API scan is noted as a later option, out of scope.
- **Minor 1 — FIXED.** The scoping sentence reads "every transition inside one document".
- **Minor 2 — FIXED.** The map paragraph reads "states document replacement as a requirement and
  gated in-document replacement as not provided".
- **Minor 3 — FIXED.** Step 6 reruns step 5's typecheck-and-lint block after the `Proof:` comments.
- **Minor 4 — FIXED.** Steps 3 and 9 name their reports `openspec-after` and `openspec-final`.
- **Minor 5 — FIXED as asked.** The `verify.md` entry records the queued-behind-a-transition disjunct
  as stated, not proved; section 9.4 already said so.
