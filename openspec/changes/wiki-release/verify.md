# Verification Report

**Change**: `wiki-release`
**Verified at**: `2026-09-16 — branch change/wiki-release, head cbbee6a0 (base 84a4fd63)`

> The whole-suite run above was made at `cbbee6a0` itself. The three foreground runs and the other
> checks were made at `d7a0f14e`, whose tree differs from `cbbee6a0` only in this file's head
> references.
> **Verifier**: Claude Fable 5.1, under the W7 controller

> Partial. Slices 1-5 are implemented and verified here. Slice 6 is operator work Dany runs against
> a real consumer repository; its rows stay empty until then. This change is not archivable until
> slice 6 is recorded.

---

## 1. Structural Validation

- [x] `openspec validate --all --json` — all items `"valid": true`

```
{"totals": {"items": 86, "passed": 86, "failed": 0}}
```

| Item           | Type   | Issues |
| -------------- | ------ | ------ |
| `wiki-release` | change | none   |

---

## 2. Task Completion

- [ ] Every `- [ ]` in tasks.md is now `- [x]`

| Task                   | Reason incomplete                                             | Blocks archive? |
| ---------------------- | ------------------------------------------------------------- | --------------- |
| 6.1 operator procedure | Dany tags, releases and adopts the toolkit in a real consumer | yes             |

---

## 3. Delta Spec Sync

| Capability     | Sync status | Note                                                    |
| -------------- | ----------- | ------------------------------------------------------- |
| `wiki-release` | ✗ pending   | ADDED requirements sync at archive, after slice 6 lands |

---

## 4. Failure Proofs

[Recorded fault injections (32)](https://github.com/Prosperous-Unification/puni-00/blob/646f8bdd175eeb6d70ae7931bf122c8c55404ec1/openspec/changes/wiki-release/verify.md?plain=1#L51-L84)

- [x] Every check in this change has a row
- [x] Each negative test reaches the production call path, not a copy of it
- [x] Where code distinguishes filesystem state, both absence AND unreadability were tested
      (the launcher's runtime default covers absence; the toolkit role digest covers alteration)
- [x] No row relies on an exit code alone; each names the observed wrong behaviour

**Honest exception**: T6 has no observed negative. `Bun.build` with no `external` configuration
either inlines every bare specifier or fails the build, so this repository cannot currently emit a
bundle that reaches the check. It is recorded as a contract guard at its throw site and as incident
`R5-28` in `docs/findings/checks-that-cannot-fail.md`, not claimed as proven. The bundle it guards
is separately proven to run standalone: `the bundled preparer runs standalone from a neutral cwd`
executes it from an empty cwd with only `PATH` and `HOME`.

---

## 5. Gate Output

CI is the merge gate; locally the wiki project's own targets plus the entrypoint suites were run.

Background log files in this environment are truncated to their first few lines within seconds of
a command completing, and an earlier partial read of one produced a false green in this change. So
every figure below comes either from a foreground run whose output was read in full, or from a
watcher gated on the command's own literal last line (`NX_EXIT=` / `BUN_EXIT=`), which cannot fire
against a partially written file. Nothing here rests on a piped exit code: a failing `nx` inside a
pipeline without `pipefail` reports the exit status of `tail`.

```
bunx nx test wiki-cli --skip-nx-cache   head=cbbee6a0  nx_exit=0
  (one canonical line carrying head,    637 pass, 0 fail, Ran 637 tests across 32 files
   exit code and summary together,
   written only after nx exited)

# and, read in full in the foreground, the same 32 files as three invocations:
src/policy/                                                    → 183 pass, 0 fail (6 files), exit 0
src/{admission,contracts,evidence,experiments,indexes,inventory}, src/cli.test.ts
                                                               → 335 pass, 0 fail (20 files), exit 0
src/{relationships,review}                                     → 119 pass, 0 fail (6 files), exit 0
                                        183 + 335 + 119 = 637, the single run's own total
src/policy/{gate-entrypoints,pilot-policy}.test.ts             → 0 fail (2 files)
src/policy/trusted-policy.test.ts                              → 55 pass, 0 fail (1 file)

bunx nx run wiki-cli:lint:source --skip-nx-cache → Successfully ran
bunx nx run wiki-cli:typecheck --skip-nx-cache   → Successfully ran
bunx nx test tool-devsync --skip-nx-cache        → Successfully ran
bunx nx test tool-git-hooks --skip-nx-cache      → Successfully ran
bash bin/h2puni-gate.test.sh                     → all cases passed
bunx nx format:check --all                       → exit 0
git diff --check                                 → exit 0
bunx @fission-ai/openspec@1.3.0 validate --all --json → 86/86
nx show projects --affected --files=apps/wiki/consumer/README.md        → includes wiki-cli
nx show projects --affected --files=.github/workflows/wiki-release.yml  → includes wiki-cli
nx show projects --affected --files=.github/workflows/ci.yml            → includes wiki-cli
diff .github/workflows/trusted-wiki.yml apps/wiki/consumer/trusted-wiki.yml → empty
```

Every command with its result line is in
`.superpowers/sdd/2026-09-15-agentic-scalability-plan/task-7.1-report.md`.

---

## 6. Implementation Signal

- [x] No unstaged files in the worktree at each commit
- [ ] Relevant commits pushed — the controller pushes and opens the PR

**Commit range**: `84a4fd63..HEAD` on `change/wiki-release`; the suite was verified at `cbbee6a0`

---

## Decision

- [ ] ✅ PASS
- [x] ⚠️ PASS WITH WARNINGS — slices 1-5 are verified; slice 6 is operator work and T6 carries no
      observed negative. Neither blocks review; both block archive.
- [ ] ❌ FAIL

**Next step**: controller review, then the exact-head h2puni gate, then Dany decides whether to tag
`wiki-v0.0.1` and adopt the toolkit in a consumer repository. This session created no tag and no
release.
