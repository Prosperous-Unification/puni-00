# Verification Report

**Change**: `affected-pr-gate`
**Verified at**: `2026-09-16`
**Verifier**: `W3 implementation agent — local evidence only; every live-run row below is the controller's`

This repository does have CI, so the template's "there is no CI" gate section is not the
only gate here. It is also the thing under change, which is why section 4 proves the two
new refusals by editing the production workflow and watching the pins go red, and section
7 leaves the rows that need a pushed branch, a pull request and Dany's ruleset open.

---

## 1. Structural Validation

- [x] `bunx @fission-ai/openspec@1.3.0 validate --all --json` — all items `"valid": true`

```
{ "totals": { "items": 84, "passed": 84, "failed": 0 },
  "byType": { "change": { "items": 73, "passed": 73, "failed": 0 },
              "spec":   { "items": 11, "passed": 11, "failed": 0 } } }
{"id": "affected-pr-gate", "type": "change", "valid": true, "issues": [], "durationMs": 1}
```

| Item               | Type   | Issues |
| ------------------ | ------ | ------ |
| `affected-pr-gate` | change | none   |

---

## 2. Task Completion

- [ ] Every `- [ ]` in tasks.md is now `- [x]` — one open, 4.1, for the reasons below

| Task                        | Reason incomplete                                                        | Blocks archive? |
| --------------------------- | ------------------------------------------------------------------------ | --------------- |
| 4.1 `push` to `main` row    | Needs this branch merged; merge is Dany's call                           | Yes             |
| 4.1 first `merge_group` row | Needs Dany's `main` ruleset; `merge_group` cannot fire until it exists   | Yes             |
| 4.1 docs-only PR row        | Not exercised — no docs-only pull request was opened. Blocked by nothing | Yes             |

Slices 1.1–1.4, 2.1–2.3 and 3.1–3.8 are complete. 4.1 is the only open slice: its PR-only,
negative-PR and h2puni-gate rows are observed, and the three rows above are not. Every reason
is in section 7.

---

## 3. Delta Spec Sync

| Capability         | Sync status | Note                                       |
| ------------------ | ----------- | ------------------------------------------ |
| `affected-pr-gate` | ✗ pending   | Syncs at archive, after the live-run rows. |

---

## 4. Failure Proofs

Each fault was injected into the real `.github/workflows/ci.yml` — not a fixture, not a
copy — and the pin suite was watched failing on it before the file was restored.

Every pass/fail count below — and in section 5 — and every expectation literal a row quotes,
is **as observed when that row was watched**, not as the suite reads today. The rows whose Check cell names the
`Browser stack scope` boot-set membership (`any(.[]; …)`) and the `Gate mode` array guard
(`jq -e 'type == "array"'`) quote the pre-`-s` form for that reason: those faults were watched
before `-s` landed, and re-quoting them with today's text would be a claim nobody made. Totals differ between rows
for the same reason: cases were added to both suites across three rounds, and two rows were
re-observed after a later change stopped their original reading from reproducing. A count that
does not match today's suite size is the record of when it was seen, not a stale claim — the
row says so where it was re-observed.

[Recorded fault injections (19)](https://github.com/Prosperous-Unification/puni-00/blob/646f8bdd175eeb6d70ae7931bf122c8c55404ec1/openspec/changes/affected-pr-gate/verify.md?plain=1#L70-L90)

- [x] Every check in this change has a row
- [x] Each negative test reaches the production call path — every oracle reads
      `.github/workflows/ci.yml` through `Bun.YAML.parse`, and every fault was injected
      into that file
- [x] Where code distinguishes state, both branches were tested: the tool-wiki switch was
      watched failing when removed, and the `grep`-vs-JSON distinction is measured rather
      than reasoned (below)
- [x] No row relies on an exit code

### An oracle is only as reachable as its Nx inputs

This is the general risk the affected switch introduces, and it caught this change itself.
Every oracle in section 4 reads `.github/workflows/ci.yml`. Under `run-many` that was enough:
the suite ran on every event whatever its declared inputs said. Under `nx affected` it is not
— a project is scheduled only when the diff reaches it, and `ci.yml` belongs to no project, so
it reaches a project only through that project's declared `inputs`.

Measured on 2026-09-16, before the fix:

```
$ bunx nx show projects --affected --files=.github/workflows/ci.yml --json
["tool-devsync","tool-wiki"]
```

`tool-git-hooks` is absent, and `tools/tool-git-hooks/src/hooks/pixels-workflow.test.ts` is
where the ENTIRE pixels oracle lives — rows 3, 4 and 5 above. A pull request whose only edit
was `ci.yml`, deleting the browser-stack `*)` arm or reverting the `pixels` aggregate to its
vacuous form, would have run `nx affected`, never scheduled `tool-git-hooks:test`, and reported
green. Each of those faults was watched by hand; none of them was reachable through `affected`.
`tool-wiki` was affected only by accident, through its `lint` target's `{workspaceRoot}/**/*`
catch-all, while `tool-wiki:test` declared no inputs at all.

After adding `{workspaceRoot}/.github/workflows/ci.yml` to both `test` targets:

```
$ bunx nx show projects --affected --files=.github/workflows/ci.yml --json
["tool-git-hooks","tool-devsync","tool-wiki"]
```

`workspace-targets.test.ts` › `every suite that reads a CI workflow declares it` now keeps
it that way: it greps every project's test sources for the workflow path — in both spellings,
the single literal and the `join(…, '.github', 'workflows', 'ci.yml')` segments, neither of
which `outsideReads` can see — and requires the reading project's `test` target to declare it.
Its non-vacuity assertion is self-proving: that file itself names the path, so a detector that
stopped matching empties the reader list and fails rather than passing over an empty scan.

The oracle is parametrised over a list of workflows, not hard-coded to one, and the second
entry immediately earned its place: `gate-entrypoints.test.ts` also reads
`.github/workflows/trusted-wiki.yml`, which no `test` target declared either. With `ci.yml`
declared and that one not, the oracle failed on
`["tool-wiki:test does not declare .github/workflows/trusted-wiki.yml"]`; it is declared now.

The general lesson belongs beside the switch, not only in this row: **anything a check reads
that is not inside its own project must be in that target's `inputs`, or the affected gate
cannot schedule the check at all.**

### A pin is only as breakable as its weakest assertion

The first version of these refusal-arm pins asserted `toContain('exit 1')` and
`toContain('*')`, and both stopped being able to fail inside the same round that wrote them.
`exit 1` because the `type == "array"` guard put a SECOND `exit 1` in the same script, so
deleting the arm's own left every case green — the log-and-continue shape AGENTS.md forbids,
pinned by nothing. `toContain('*')` because the arm-extractor's character class contained a
space, so `^ {2}` plus the class swallowed the indentation of the NESTED `case
"$tool_wiki_status"` and harvested its `*)` as an outer event; the real production script
yielded `["pull_request", "*", "push", "merge_group", "workflow_dispatch", "*"]`, and the
star assertion passed with the outer arm gone.

Both are fixed by pinning the thing rather than a token of it: the extractor matches only
outer arms (`/^ {2}([a-z_]+(?: \| [a-z_]+)*|\*)\)$/`), the arms are asserted to hold exactly
one `*` beside exactly the subscribed events, and the refusal is pinned as its two lines
normalised into one string, so removing the `exit` is visible. Every `Proof:` text touching
these arms — two in `ci.yml`, one in each suite, and the rows above — was rewritten with what
was re-observed on the shipped tree rather than with what was true when first watched.

### The check that could not have failed, caught before it shipped

Task 3.1's brief specified `bunx nx show projects --affected … | grep '^tool-wiki$'`.
Measured on Nx 23.2.0, 2026-09-16, in this worktree:

```
$ bunx nx show projects --affected --base=HEAD~1 --head=HEAD --sep=$'\n'
["wbs-be-01","wbs-fe-01","wbs-gw-01",…,"tool-wiki",…]
```

One line of JSON, `--sep` ignored, on a non-TTY — which is what a runner is. A
`grep -qx tool-wiki` over that output can never match, so Tool Wiki would have been
dropped from every pull-request gate while the step exited 0. Membership is therefore read
with `jq -e`, and `pixels-workflow.test.ts` / `toolchain-pins.test.ts` each assert
`not.toContain('grep')` on the scope script so the trap cannot be reintroduced.

The same measurement is why the pixels switch asks about three projects rather than one:

```
$ bunx nx show projects --affected --files=apps/wbs/be-01/src/main.ts --json
["wbs-be-01","tool-devsync","tool-wiki","tool-dagger"]
```

`wbs-fe-01` is absent, and `playwright.config.ts`'s `webServer` boots be-01, gw-01 and
fe-01, so a frontend-only switch would have skipped the browser gate for a backend change
that breaks the rendered table.

---

## 5. Gate Output

- [x] `bin/h2puni-gate.sh f379e3dd` — the exact-head gate, run by the controller on h2puni.
      Exit file = 0; log `~/gate-f379e3dd.log`.

```
h2puni gate: running on f379e3ddfa474e01c558d594ad57d25369abad96
openspec 84 valid
format:check clean
Successfully ran targets test, lint, typecheck, build for 31 projects
Successfully ran targets test, typecheck for project tool-wiki
Successfully ran target lint:source for project tool-wiki
Successfully ran target solver-image-smoke for project wbs-be-01
```

Trust the printed SHA, not the intent: it names `f379e3dd`, the branch tip this report covers.

Local commands, each with the result line as printed. The `--skip-nx-cache` runs are the
ones whose verdict matters; the cached ones are not quoted as evidence.

```
$ bunx nx test tool-devsync --skip-nx-cache          # RED, before the workflow moved
  202 pass / 4 fail — Ran 206 tests across 18 files
$ bunx nx test tool-devsync --skip-nx-cache          # GREEN, final
  Ran 208 tests across 18 files   (206 at the 3.1 round; the oracle added two since)
  NX   Successfully ran target test for project tool-devsync

$ bun test src/hooks/pixels-workflow.test.ts          # RED, before the pixels jobs moved
  0 pass / 5 fail — Ran 5 tests across 1 file
$ bunx nx test tool-git-hooks --skip-nx-cache         # GREEN, final
  Ran 124 tests across 9 files [2.27s]
  NX   Successfully ran target test for project tool-git-hooks

$ bunx nx run tool-git-hooks:lint --skip-nx-cache
  NX   Successfully ran target lint for project tool-git-hooks
$ bunx nx run-many -t lint typecheck -p tool-devsync tool-git-hooks --skip-nx-cache
  Output of 4 successful tasks

$ bunx nx run tool-wiki:test --skip-nx-cache          # gate-entrypoints.test.ts reads ci.yml
  Ran 579 tests across 30 files [815.65s] — the BRANCH TIP, run in full on 2026-09-16 after
  the `check.tool-wiki.test` fact was corrected. (Earlier rounds recorded 803.03s on the
  3.1-round tree and then skipped this target; that skip is the mistake section 7 row 6
  records.)
  The earlier skip's reasoning WAS WRONG and section 7 row 6 records how it was caught: the
  `inputs` are part of the `check.tool-wiki.test` fact, so changing them broke this suite.
  Also run this round, all green: `bun tools/tool-wiki/src/cli.ts check-indexes working . HEAD`
  exit 0, and `bash bin/tool-wiki-lint.sh working . HEAD` exit 0 reporting `status: inactive`.
  NX   Successfully ran target test for project tool-wiki

$ bunx nx run-many -t lint typecheck -p tool-devsync tool-git-hooks --skip-nx-cache
  NX   Successfully ran targets lint, typecheck for 2 projects
$ bunx nx format:check --all                          rc=0
$ git diff --check                                    rc=0
$ bunx @fission-ai/openspec@1.3.0 validate --all --json   84 items / 84 passed / 0 failed
```

YAML parse, both readers, on the final file:

```
$ bun -e "const y=await import('yaml')…"              yaml lib present
$ bun -e "…YAML.parse(ci.yml)…"                        jobs: gate,pixels_mode,pixels_shard,pixels
                                                       on keys: push,pull_request,merge_group,workflow_dispatch
$ bun -e "…Bun.YAML.parse(ci.yml)…"                    pixels_shard needs: pixels_mode
                                                       if: ${{ needs.pixels_mode.outputs.stack == 'affected' }}
                                                       pixels needs: ["pixels_mode","pixels_shard"]
```

`python3 -c 'import yaml…'` was NOT used: this host has no `yaml` module
(`ModuleNotFoundError: No module named 'yaml'`). The npm `yaml` package is present in the
workspace and was used instead, alongside `Bun.YAML`, which is what the pin suites parse
with.

### Stated skips and pre-existing state

- `bin/h2puni-gate.sh <sha>` was NOT run. It takes the canonical host-wide heavy lock and
  is the controller's to run on the pushed head.
- Running `bun test src/policy/gate-entrypoints.test.ts` directly, outside its Nx target,
  fails two cases — `the host gate fails specifically at wiki lint for a stale enforced
blob` and `the real Nx target reruns an omitted-input mutation…`. This is PRE-EXISTING
  and not caused by this change: `git stash`ed to the untouched base `73730b66`, the same
  two cases fail with the same 42 pass / 2 fail. Through its own target
  (`bunx nx run tool-wiki:test`), which supplies the environment they need, all 579 pass.
- `tools/tool-devsync/src/repo-namespacing-handoff.test.ts` pins a digest over every
  legacy-path occurrence with its line number. Adding the interface fields to
  `pixels-workflow.test.ts` shifted that file's own `apps/fe-01/test-results/` proof
  comment, so the digest moved with the occurrence count and selector count unchanged at
  269 / 30. The new value is pinned with a `Proof:` note beside the previous five.

---

## 6. Implementation Signal

- [x] No unstaged files in the worktree
- [ ] Relevant commits pushed — the branch is local; pushing is the controller's step

**Commit range**: `73730b66..f379e3dd` — fourteen commits, listed by SHA below, plus this
evidence commit, which is the fifteenth. Nine of the fourteen change code; five are docs-only.
No commit is "documentation of the change" in the sense of adding nothing: five review rounds
moved `ci.yml`, two `project.json` files, two wiki-policy documents and three test files.

| Commit     | Subject                                                                 | Changes                                                                                                     |
| ---------- | ----------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------- |
| `0b93f8d6` | docs(openspec): affected-pr-gate intent, specs and tasks                | docs                                                                                                        |
| `51b746de` | ci: affected gate on pull requests, full gate on merge queue and main   | code — `ci.yml`, `toolchain-pins.test.ts`                                                                   |
| `4b956c2c` | ci: pixels shards run when the frontend is affected                     | code — `ci.yml`, `pixels-workflow.test.ts`, `repo-namespacing-handoff.test.ts`                              |
| `61b8173e` | docs(openspec): affected-pr-gate local verification evidence            | docs                                                                                                        |
| `243ad1b1` | docs: the index describes the gate that now runs                        | docs — `LLM_README.md`                                                                                      |
| `815372c2` | docs(openspec): record the tool-wiki run against the final tree         | docs                                                                                                        |
| `db8972e0` | docs(openspec): pin the verified commit range                           | docs                                                                                                        |
| `b86d834e` | test(devsync): every suite that reads the CI workflow declares it       | code — `workspace-targets.test.ts`, `tool-git-hooks/project.json`, `tool-wiki/project.json`                 |
| `c6aaca85` | fix(ci): refuse a jq failure instead of reading it as unaffected        | code — `ci.yml`, both pin suites                                                                            |
| `2782ee67` | test(ci): make the refusal-arm pins breakable again                     | code — `ci.yml`, both pin suites, `workspace-targets.test.ts`, `tool-wiki/project.json`                     |
| `5fc1a304` | test(ci): pin commands, not comments                                    | code — `ci.yml`, both pin suites, `workspace-targets.test.ts`                                               |
| `f1ca7fe9` | test(ci): pin the gate-mode predicate and the arm-to-mode pairing       | code — `ci.yml`, both pin suites, `proposal.md`, `docs/refactoring/tasks.md`                                |
| `ee11f9e3` | test(ci): pin the gate branches to their bodies                         | code — both pin suites                                                                                      |
| `f379e3dd` | docs(wiki-policy): the tool-wiki test fact declares the workflow inputs | code — both `docs/wiki-policy/relationships*.json`, which the declarations extractor reads as configuration |

`f379e3dd` is the head the h2puni gate and PR #460 both ran on. This evidence commit changes
only this file, `tasks.md` and two test COMMENTS, so it moves no checked behaviour.
---

## 7. Live-Run Evidence — two rows OBSERVED, three PENDING; all owned by the controller

None of the rows below can be produced from a local worktree. Rows 1, 2 and 6 are now
observed; rows 3, 4 and 5 are not. Exact steps, in order:

1. **Push the branch and open a pull request.** Record the `gate` job's Nx task list from
   `nx-gate.log` (artifact `nx-gate-log-1`) and its elapsed time. It MUST be a strict
   subset of a full run's list, and the `Gate mode` step's log must show `mode=affected`
   with the pull request's base SHA.

   **Read the subset against this, or it will be misread.** `tool-wiki:lint` declares
   `{workspaceRoot}/**/*` and so does `tool-devsync:test`, so `nx affected` names both
   projects for EVERY file: measured 2026-09-16, `--files=LLM_README.md` answers
   `["tool-devsync","tool-wiki"]`. Two consequences. The `tool_wiki=skip` branch of
   `Gate mode` is unreachable today — Tool Wiki is always affected — so a run showing
   `tool_wiki=run` is not evidence the switch is broken. And the per-PR saving is bounded
   well under the 38 minutes the proposal cites, because Tool Wiki's own targets are the
   long pole and they always run. Narrowing those two inputs is a wiki-policy decision, not
   this change's, and is queued in `docs/refactoring/tasks.md`.

   **OBSERVED.** PR #460, run `35082668992` on `f379e3dd`, event `pull_request`.

   | PR   | Run           | Scheduled               | Elapsed                                                                                                     | Subset of full?     |
   | ---- | ------------- | ----------------------- | ----------------------------------------------------------------------------------------------------------- | ------------------- |
   | #460 | `35082668992` | 30 projects / 105 tasks | `nx affected` 19m01s; tool-wiki test+typecheck 17m31s; lint:source 19.6s; wall 10:01:17Z→10:41:17Z (40 min) | Yes — strict by one |

   `Gate mode` logged `mode=affected` and `tool_wiki=run`; the gate job succeeded. The full
   gate is 31 projects and this run scheduled 30: the only project NOT scheduled was
   `wbs-solver-py`. A subset of one is exactly what the note above predicts for a change that
   touches `ci.yml` and two manifests — `tool-wiki:lint` and `tool-devsync:test` pull in
   everything else. `tool_wiki=run` is likewise not evidence the switch is broken; the
   `tool_wiki=skip` branch is unreachable until those inputs are narrowed.

   Pixels on the same run: `pixels_mode` success with `stack=affected`, all four shards
   success, the required `pixels` check success.

2. **The throwaway negative pull request** — Task 3.1 Step 3, NOT run locally. Open a
   branch touching only `libs/shared/domain/validation/src/core.ts` with a deliberate type
   error (for example a `const answer: number = 'no'`). The PR gate MUST fail in
   `shared-validation:typecheck`, and `wbs-fe-01:build` MUST NOT appear in the Nx task
   graph in `nx-gate.log`. Both halves matter: a red run that also built the frontend
   proves nothing about narrowing. Close the PR without merging and record its link.

   **OBSERVED, and the plan's second expectation was WRONG.** PR #461, closed, branch
   deleted; head `8d9bbdcc` = `5fc1a304` plus one deliberate fault in
   `libs/shared/domain/validation/src/core.ts`:
   `export const affectedGateProbe: number = 'not a number';`

   | PR   | Run           | Scheduled                                       | Result      | Failure                                                                                                                                                    |
   | ---- | ------------- | ----------------------------------------------- | ----------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------- |
   | #461 | `35075074824` | 30 projects / 84 tasks, 18m51s, `mode=affected` | gate FAILED | `shared-validation:typecheck` — `core.ts:64:14 - error TS2322: Type 'string' is not assignable to type 'number'`, plus 18 dependent typechecks red with it |

   `wbs-fe-01:build` **WAS** scheduled. Task 3.1 Step 3 asked for its absence as the proof of
   narrowing; that expectation was stale when it was written. `fe-01` has imported
   `@shared/validation` since W1, so a fault in `core.ts` reaches the frontend through the
   real project graph and `nx affected` is right to build it. Recording what the run proves
   rather than what the plan hoped for: the scheduled set was a strict subset (84 tasks, not
   the full gate's) and the injected fault turned the PR gate red in the project that owns it.
   An absence assertion against a project that genuinely depends on the changed file would
   have been a check that must fail for the wrong reason.

3. **A `push` to `main`.** Record the full task list and elapsed time from the same
   artifact, as the control the subset in row 1 is a subset OF.

   **PENDING** — needs this branch merged.

   | Run | Task list | Elapsed |
   | --- | --------- | ------- |
   | —   | —         | —       |

4. **`pixels` on a pull request that reaches nothing in the browser stack** (docs- or
   tools-only). `pixels_mode` must report `stack=unaffected`, the four shards must show
   `skipped`, and the required `pixels` check must still be green.

   **PENDING, and not blocked by anything** — no docs-only pull request was opened, so this
   path has simply not been exercised. It is the only row that could be observed today.

   | PR  | `pixels_mode` output | Shard results | `pixels` verdict |
   | --- | -------------------- | ------------- | ---------------- |
   | —   | —                    | —             | —                |

5. **Ask Dany to create the `main` ruleset** with a merge queue and the required checks
   `gate` and `pixels` — the prerequisite named in `proposal.md`'s Constraints. Until it
   exists, `merge_group` fires never and both `merge_group` arms are unexercised in
   production. After the first queue entry, record its run link and confirm the `Gate
mode` step logged `mode=full`.

   **PENDING on Dany's ruleset** — `merge_group` cannot fire until it exists.

   | Merge-queue run | `Gate mode` output | Verdict |
   | --------------- | ------------------ | ------- |
   | —               | —                  | —       |

6. **`bin/h2puni-gate.sh <sha>`** on the pushed head, under the canonical host lock.

   **This one has already earned its place, and it is why the skip below was a mistake.** The
   h2puni smoke gate on `5fc1a304` failed `tool-wiki:test` on
   `pins exact pre-index tuples and passes observe lint from external trust`. Cause: C-1 added
   two workflow inputs to `tool-wiki:test`, and `docs/wiki-policy/relationships.json` and
   `relationships.bootstrap.json` pin that target's WHOLE configuration — `inputs` included — in
   the `check.tool-wiki.test` fact, which the declarations extractor refuses to see drift from.
   Four rounds of this verify.md carried a stated skip reading "only its `inputs` list changed,
   which affects hashing and not what the suite executes". That reasoning was wrong: the inputs
   ARE part of what a fact-pinned target is, so the suite had to run and did not. The skip was
   stated rather than hidden, which is the only reason it was auditable, but an honest skip is
   still a skip, and the gate is what caught it. Fixed in
   `docs(wiki-policy): the tool-wiki test fact declares the workflow inputs`; the full
   `bunx nx test tool-wiki --skip-nx-cache` was run this round rather than skipped.

### Integrated into W6, where the project has a different name

This gate now runs on `change/wiki-product-namespace`, where `tools/tool-wiki` is
`apps/wiki/cli` and the Nx project is `wiki-cli`. Merge `58a88452` carried the switch across
with every Nx selector renamed — `--exclude=wiki-cli`, `-p wiki-cli`, `wiki-cli:lint:source`
and the `jq … index("wiki-cli")` membership predicate, which git merged cleanly against the old
name and would otherwise have left the wiki permanently unaffected while exiting 0 — and
`e3c8e311` renamed the pins that hold them. The four `test` inputs this change added live on
`apps/wiki/cli/project.json` and on the `check.wiki-cli.test` fact in both relationships files;
`bunx nx show projects --affected --files=.github/workflows/ci.yml --json` answers
`["tool-git-hooks","tool-devsync","wiki-cli"]` there, so the inputs still reach the project.
The h2puni gate on `e3c8e311` **exited 0, every stage green**. The rows above are unchanged:
they were observed on this change's own branch, under the name the project had then.

---

## Decision

- [ ] ✅ PASS
- [x] ⚠️ PASS WITH WARNINGS — the change is proven on the events that exist today. The
      exact-head h2puni gate is green on `f379e3dd`; a real pull request ran `mode=affected`
      over a strict subset and passed; a deliberate type error turned that same path red in
      the project that owns it. What is NOT proven, and each reason: - **push to `main`** — needs this branch merged. - **first `merge_group` run** — needs Dany's ruleset; `merge_group` cannot fire without
      it, so the full-gate arm is unexercised in production. - **docs-only PR with skipped shards** — simply not exercised; no docs-only pull request
      was opened. Blocked by nothing, and it is the one remaining row observable today.
      Also carried forward, not defects but limits: `tool-wiki:lint` and `tool-devsync:test`
      declare `{workspaceRoot}/**/*`, so `tool_wiki=skip` is unreachable and the saving is
      bounded well under the 38 minutes the proposal cites (queued in
      `docs/refactoring/tasks.md`).
- [ ] ❌ FAIL

**Next step**:

Merge is Dany's call, never a background job's. On merge, fill §7 row 3 from the `push` run.
Ask Dany for the `main` ruleset with a merge queue and required `gate` and `pixels`, then fill
row 5 from the first queue entry. Row 4 can be filled at any time with one docs-only pull
request. Archive only when §7 has no PENDING row left.
