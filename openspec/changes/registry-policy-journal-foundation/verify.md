# Foundation verification — local checkpoint 2026-11-08

This records local foundation checks only. The original [PR #843](https://github.com/Prosperous-Unification/puni-00/pull/843) remains separate and unfinished. Whole-slice independent review, remote CI and a canonical exact-revision host gate remain required before merge. Their final receipts belong in [foundation PR #888](https://github.com/Prosperous-Unification/puni-00/pull/888) so the reviewed candidate can stay frozen through gating.

## Source and scope

Base: `acfdc02c7f0acc98606c87312a694ed2b89302ea`, freshly confirmed with `git ls-remote origin refs/heads/main`. Original `fix/runtime-dispatch-preparation-20261103` remains at `f04ac32c907e705f981983ae273115fca7944fce`. The original rollout worktrees were not changed.

The policy/test source is extracted from `043f75f0e1e27bdd3e95c6a8d33e323e5e5135fc`. Journal/test/CLI source is extracted from reviewed checkpoint `2b1119372ebe11327c22f8a90a8f7ec482cf0494`. Additions are nine actual-command chronology cases, eight pure-policy ownership/accounting cases, the numeric timestamp correction and scoped proof/JSDoc clarifications. No package, lockfile, alias, entrypoint, target, installer or caller wiring changed.

The exact five file hashes below bind the final formatted source after the recovery-contract clarification. The final local checkpoint below records 90 observed guard faults; earlier dated checkpoints remain historical. The paired tests reach the actual policy/command/CLI paths. Ordinary owned-file, child-process, SIGKILL, FIFO and kernel-flock tests ran; privileged native/isolation fixtures, installed storage, provider operations, enrollment and activation did not run.

The five recorded SHA-256 values are in `sourcePins` in the [failure proof packet](evidence/failure-proofs.json) and [recovery proof packet](evidence/recovery-failure-proofs.json).

## Completeness and correctness

The six foundation requirements are implemented by the pure policy, durable journal and explicit CLI. Existing source/spec TypeScript globs include the additions. Search found no pre-existing runtime caller of the new modules. Reconciliation and maintenance phases remain trusted caller assertions; these tests do not establish physical lifecycle authority.

Delta spec sync is pending: this change remains open for independent review and integration. No archive or broader rollout completion is claimed.

## Local checks

```text
bun test --preload ./tools/test/scratch/preload.ts --timeout=30000 \
  tools/tool-fleet/src/registry-policy.test.ts tools/tool-fleet/src/registry-journal.test.ts
86 pass
0 fail
362 expect() calls
Ran 86 tests across 2 files. [13.35s]
```

Scoped ESLint over all five files: exit 0, no diagnostics. The first lint invocation found an awaited Bun matcher typed as void; the chronology regression now uses the existing typed refusal helper and the final lint passed.

```text
NX_DAEMON=false bunx nx run tool-fleet:typecheck
> bunx tsc --build --force tools/tool-fleet/tsconfig.json
NX Successfully ran target typecheck for project tool-fleet
Run duration: 2.8s
Cache: 0/1 hit (0%)
```

`openspec validate registry-policy-journal-foundation --strict --json`: 1 item, 1 passed, zero failed, no issues. `openspec validate --all --json`: 329 items, 329 passed, zero failed (309 changes and 20 specs); unrelated existing warnings remain nonfatal.

Explicit changed-file Prettier passed, including normal commit-hook formatting. Full `NX_DAEMON=false bunx nx format:check --all` remains running at this dated local checkpoint; its final output belongs in [PR #888](https://github.com/Prosperous-Unification/puni-00/pull/888), separately from the completed changed-file check. The parent agent owns observing that existing process and final merge requirements. `git diff --check` passed before staging.

Not run locally: whole-repo `bunx nx run-many -t test lint typecheck build`, full package test selection, e2e, remote CI and canonical host gate. The root agent arranges remote CI and the canonical gate against the final pushed SHA. There is no tool-fleet build target; broader build validation belongs to that gate.

## Chronology RED and independent fault observations

Before the numeric correction, the nine new production-command cases reported **5 pass / 4 fail**. Expanded-boundary and negative-expanded reversals were wrongly admitted; valid advancements were wrongly rejected. Standard and equal-instant controls passed. The corrected numeric comparison passes all nine. Removing its predicate fails all three backwards-clock cases; restoring lexical ordering fails the four expanded-year cases again.

The [machine-readable failure inventory](evidence/failure-proofs.json) records each exact replacement, test selection, source hash, exit and observed named failures. Each fault was injected alone and restored in a finally block; the full final run observed **84/84 faults** failing their covering tests. The final green suites above ran after restoration. Missing, unreadable and corrupt canonical state are distinguished by the actual command tests. Failures are named test assertions, not reliance on a subprocess exit alone.

From this change directory, run `jq -er -f evidence/fault-observations.jq evidence/failure-proofs.json` to print each fault, production file, observing test and exit status. The reader checks the 84 case IDs and compares each record’s before and after source identities with the packet’s five pins.

The inventory establishes the listed local guard observations only. It does not replace independent whole-slice review or prove the unfinished installed registry lifecycle.

## Publication checkpoint

The first normal-hook commit `69dfa6b43158e8df65b5a3b53f178e02ee096d9c` was pushed and [draft PR #888](https://github.com/Prosperous-Unification/puni-00/pull/888) created. Its hooks passed scoped lint, formatting, plaintext-secrets and private-nesting; tool-wiki returned explicitly inactive because its external activation root is not provisioned. This final documentation checkpoint links later external receipts without changing the five pinned source/test files. All four implementation/local-verification/publication tasks are complete; independent review, remote CI, full-format completion and the canonical gate remain merge requirements recorded on that PR.

## Directory enumeration portability correction — 2026-11-08

The first PR #888 fleet-check exposed five test assertions that treated directory enumeration order as meaningful. Its `037654411a89682d8f753b72be6288eb07fa6160` run returned `journal.json` before `authority.lock`; exact directory membership was correct. This is a test portability fix restoring the existing no-orphan contract, with no production behavior change.

Before editing, a preload that calls the real filesystem and returns directory entries in deterministic descending order reproduced precisely those five failures: **31 pass / 5 fail / 245 assertions**. Sorting the actual enumeration at those five assertions passed the same fixture: **36 pass / 0 fail / 264 assertions**. Expected names and exact-array membership remain unchanged, so extra or missing files still fail. The reproducible preload source is preserved in `directoryEnumerationCorrection` in the [failure inventory](evidence/failure-proofs.json).

All **84** production-guard faults were repeated against the corrected test bytes and produced named failures. In particular, removed orphan cleanup and failed-replacement unlink still fail their exact-membership assertions. The inventory and source pins bind this rerun; all production source hashes remain unchanged.

Fresh ordinary focused suite: **86 pass / 0 fail / 362 assertions**, two files, 6.94 seconds. The full uncached tool-fleet check also passed:

```text
NX_DAEMON=false bunx nx run tool-fleet:check --skip-nx-cache
690 pass
0 fail
2522 expect() calls
Ran 690 tests across 46 files. [67.48s]
[tool-fleet:check] every family passed
NX Successfully ran target check for project tool-fleet and 3 tasks it depends on
Run duration: 1m 25s
Cache: Skipped (--skip-nx-cache)
```

This includes whole-package tests, lint, typecheck and all static artifact families. Earlier text stating full package selection was not run describes the initial checkpoint; this fresh follow-up supersedes that limitation. Strict change validation and normal-hook changed-file formatting are checked again for this correction. The earlier whole-repository local formatting session ended without recoverable terminal output, so its result remains unavailable; final required formatting, remote CI, review and canonical host-gate receipts remain on PR #888.

Base composition was inspected against newly advanced public main `a2a9764f3b3ba5d83a8e309b766ada9c9f82156e`: its ten changed paths have no intersection with this foundation. No rebase or unrelated source change was made.

## Recovery contracts and omission coverage — 2026-11-08

Fable (`claude-fable-5-1`) approved baseline `0b238e227cb40c9c46384b49524fb5f633d475d5` as a dormant foundation, while identifying two Important documentation constraints before operational integration. Opus (`claude-opus-5-5`) proposed the narrow clarification and three real-command tests. The parent agent inspected/applied the patch and ran the observations below; neither model claimed to execute tests.

The source JSDoc/design/spec now state that maintenance and failed publication receipts set a sticky fence. Abandoning a failed publication releases its reservation but leaves the fence set. Maintenance completion reopens only strictly below seventy percent of effective bytes and inodes, with at least 20 GiB host reserve. Pure admission up to ninety percent alone grants no reopening authority. Journal admission charges the entire measured capacity domain, and the statfs CLI measures the whole filesystem, including unrelated occupants. The 1 GiB journal default expects a matching dedicated bounded filesystem or a future independently verified quota adapter. Whole-filesystem enrollment in a smoke test is not physical isolation proof.

Runtime expressions, imports and constants are unchanged. TypeScript ESNext transpilation with comments removed produced byte-identical JavaScript to baseline for both changed production modules: journal `0b82e6cc7b8c426287694afe1779b6ea8541e9543082b5e9ab38617ad77154ba`, CLI `9432075a4c6c146f07d3ff1ada6220b18ba8f596a33da41a0213179fb64d3234`.

Fresh local observations on the final formatted source:

- Complete focused suite before and after all mutations: **89 passed / 0 failed / 395 assertions** each.
- Three added command cases: exact-seventy-percent bytes/inodes and low host reserve remain fenced even when pure admission permits; valid below-threshold completion reopens; failed publication fencing survives abandonment until successful maintenance.
- Original **84** faults rerun: every mutation produced the exact previously covering negative-test set, with no ReferenceError/compile/resolve crash accepted. All five source/test hashes matched before and after every restoration.
- Six additional isolated recovery faults each produced **1 intended failure / 0 passes**, then exact restoration. [recovery-failure-proofs.json](evidence/recovery-failure-proofs.json) stores exact mutations, diagnostics classifications, baseline log hashes and all source/restoration pins.
- Uncached `bunx nx run tool-fleet:check --skip-nx-cache --output-style=static`: **693 tests / 0 failures / 2555 assertions**, lint, typecheck and every artifact family passed (1m2s).
- `bunx --bun openspec validate registry-policy-journal-foundation --strict --json`: 1 passed / 0 failed, no issues. Ordinary `--all --json`: 329 passed / 0 failed using the repository-pinned 1.14.3 CLI. Bare `openspec` was absent from the non-login shell PATH; the locked local Bunx command supplies the tool without changing dependencies.

| Fault                                      | Observed covering test failure                                                                          |
| ------------------------------------------ | ------------------------------------------------------------------------------------------------------- |
| R01 weaken exact byte recovery comparison  | `maintenance completion stays fenced at exact seventy percent use or low host reserve`                  |
| R02 weaken exact inode recovery comparison | same named command test, inode boundary                                                                 |
| R03 omit completion host reserve           | same named command test, low-reserve boundary                                                           |
| R04 force completion to remain fenced      | `maintenance completion reopens strictly below seventy percent with adequate host reserve`              |
| R05 bypass reservation fence authority     | exact-threshold test; actual reservation succeeded and the test helper threw `Expected command refusal` |
| R06 clear failure fence on abandonment     | `failed publication fence survives abandonment until maintenance completes`                             |

The first meta-harness expected Bun's expectation prefix for R05. Inspection confirmed that the existing refusal helper instead deliberately throws `Expected command refusal` when the forbidden operation succeeds. The harness now permits only that exact diagnostic for that exact mutation; all six initial and final witnesses were rerun successfully. Lost fence-state/reopening assertions are distinguished from R05's admitted forbidden reservation rather than claiming every failure admits a write.

Raw local observations are in `/tmp/registry-recovery-final-proof-20261108`, `/tmp/registry-foundation-recovery-legacy-proof-20261108` and `/tmp/registry-foundation-recovery-*.log`. No native/privileged fixture, installed filesystem/quota/isolation proof, provider request, enrollment or activation was performed. Baseline public CI was green, but final exact-head Fable re-review, remote CI and canonical host gate remain external merge requirements; their final receipts belong in PR #888. No baseline receipt is promoted to proof for a changed head.
