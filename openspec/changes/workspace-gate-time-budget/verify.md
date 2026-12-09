# Verification

## Hosted evidence before correction

[Run 38858776285](https://github.com/Prosperous-Unification/puni-00/actions/runs/38858776285)
ran PR #535 head `f6f867ecf059e79fcaa2083e2439a33795910c58` on 2026-10-16.
Workspace job `116836180460` started at 06:00:51 UTC and completed canceled at 07:01:05 UTC.
Its Nx step passed from 06:03:46 to 06:58:51 (55m05s), followed by successful Solver image smoke
and Heavy-work lock steps. Gate head pinning ran from 07:00:51 until cancellation at 07:01:03.
Dev entrypoint and the later checks, including Secrets scan, migrations and OpenSpec, were skipped.
The required aggregate gate failed. This is incomplete gate evidence, not a complete gate pass.

## Scope and pending evidence

The workspace timeout changes from 60 to 90 minutes. Ninety minutes is a chosen finite allowance,
not a measured complete duration. Check commands, verdict propagation and other timeouts retain
their prior definitions. The user-requested trusted-wiki lint skip remains intentional.

Full local Nx, browser and Burokrat checks are intentionally skipped under the RAM constraint.
Hosted CI on the new head must supply the complete gate verdict. Local checks passed:

- Prettier checked the workflow and this change directory: all matched files use its style.
- `git diff --check` exited 0.
- Bun parsed both workflow revisions as YAML, set the prior workspace timeout to 90, and confirmed
  full parsed equality: only that timeout changes semantically.
- `bunx --bun @fission-ai/openspec@1.12.0 validate workspace-gate-time-budget --type change --json`
  exited 0: one change passed, zero issues.

Normal commit hooks passed: Prettier, plaintext-secrets, private-nesting, and both agent trailer
stages. Code lint, migration lint and doc-caps had no matching staged files. The Tool Wiki hook
reported `inactive`, `certified:false`, because no external activation root is provisioned; this is
the intentional trusted-wiki skip, not certification. Hosted CI remains pending.

## Failure proofs

| Changed check                                                               | Fault                                | Observation                                                             |
| --------------------------------------------------------------------------- | ------------------------------------ | ----------------------------------------------------------------------- |
| No check predicate or implementation changes; job scheduling allowance only | Existing 60-minute ceiling exhausted | Production run canceled Gate head pinning and failed the aggregate gate |

The 90-minute cancellation boundary is supplied by GitHub Actions and has not been exercised
locally. No new safety predicate is introduced.

## Production entrypoint expectation repair

Hosted [run 38864988637](https://github.com/Prosperous-Unification/puni-00/actions/runs/38864988637)
for wave 8 head `58334f1d3548e8ded83fc72eb224731ee06a63a8` reported the stale
`gate-entrypoints.test.ts` workspace expectation: `Expected: 60`, `Received: 90`.
Wave 9 head `741840881376327bca23140cb8367c7528818dca` inherited the same test.
The focused test reproduced that failure locally (0 pass, 1 fail, 57 filtered out).

The test now expects the specified 90-minute workspace allowance. The Twilight assertion stays
at 50 minutes. Production workflow and application source are unchanged. The adjacent `Proof:`
comment records the actual production-workflow mutation and observed focused failure.

Focused command, run serially from the isolated repository root:

```sh
bun test apps/twilight-structure/twilight-burokrat/cli/src/policy/gate-entrypoints.test.ts --test-name-pattern 'CI gives the complete uncached gate its chosen finite allowance' --preload ./tools/test/scratch/preload.ts --timeout=60000
```

| State                                             | Observed outcome                                                   |
| ------------------------------------------------- | ------------------------------------------------------------------ |
| Original expectation 60, production workspace 90  | Exit 1; 0 pass, 1 fail; Expected 60 / Received 90                  |
| Corrected expectation 90, production workspace 90 | Exit 0; 1 pass, 0 fail; both workspace and Twilight assertions run |
| Production workspace mutated from 90 to 60        | Exit 1; 0 pass, 1 fail; Expected 90 / Received 60                  |
| Original workflow restored, adjacent proof added  | Exit 0; 1 pass, 0 fail; 57 filtered out, 2 assertions              |

The temporary workflow mutation was restored byte-for-byte; `git diff -- .github/workflows/ci.yml`
is empty. Scoped ESLint and Prettier passed; pinned OpenSpec 1.12.0 validated this change
with 1 passed, 0 failed and no issues. Normal staged pre-commit hooks passed: ESLint, Prettier,
plaintext-secrets and private-nesting. Tool Wiki reported inactive/uncertified because the external
activation root is not provisioned. ESLint reported that `@nx/enforce-module-boundaries` was skipped
because no cached project graph exists in the isolated checkout; no graph/full Nx run was started.
Full local Nx, Burokrat and
browser checks remain intentionally skipped for laptop RAM. Exact-head hosted CI and the canonical
h2puni gate remain release requirements. No complete aggregate gate pass is claimed.

## Whole-project capacity partition, 2026-10-24

The older [run 40060433745](https://github.com/Prosperous-Unification/puni-00/actions/runs/40060433745)
cancelled the 90-minute workspace job. Its artifact records Nx starting at 04:02:13 UTC
and cancellation about 86m11s later without a final Nx summary. The backend and remote
suite elapsed times were 42m57s and 31m18s respectively; the frontend main test and final
typecheck were unfinished. Five remote-script cases and one contracts matrix failed
independently. The partition does not repair or waive those failures.

The parsed former workspace job has 23 non-Nx steps after removing only the old runtime
and upload steps. The new `gate_checks` steps compare equal as parsed YAML, in order,
including all commands, environment and conditions. Four runtime jobs have distinct
whole-project ownership, exact full-depth checkout, pinned Bun and Python, shellcheck,
native bubblewrap/BusyBox provision, frozen install, 90-minute job limits and 75-minute
runtime phase cutoffs. `ci-run-runtime` emits the selected project/target roster, Nx command
elapsed time and exit code; the pinned Nx task-timings lifecycle logs per-task durations
when each command completes. Each runtime job uploads a unique per-attempt log with
missing-log refusal. The `gate` reducer requires every selected runner and checks job.

Focused local commands and observed outcomes:

| Command or check                                                                                                                                 | Outcome                                                                                                                                                   |
| ------------------------------------------------------------------------------------------------------------------------------------------------ | --------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Eight focused Bun suites: CI plan, capacity workflow, runtime partitions, reducer, PR shell, corpus workflow, toolchain and Burokrat entrypoints | 175 pass, 0 fail, 1,118 assertions with `TOOL_WIKI_TRUSTED_NODE_MODULES` set to this checkout's installed `node_modules` for the existing scratch fixture |
| `NX_DAEMON=false NX_ISOLATE_PLUGINS=false bunx nx show projects --json`                                                                          | JSON roster includes all three dedicated names and the residual projects                                                                                  |
| Pinned OpenSpec validation for `workspace-gate-time-budget`                                                                                      | 1 change passed, 0 issues                                                                                                                                 |
| Scoped ESLint, TypeScript builds for hooks/devsync/Burokrat CLI, Prettier and `git diff --check`                                                 | Exit 0 after formatting the runner                                                                                                                        |

Watched fault injections were applied only to the isolated worktree and restored in
`finally` blocks. In each row, the named focused test became red with the fault:

| Fault                                                                 | Observed focused test                                                           |
| --------------------------------------------------------------------- | ------------------------------------------------------------------------------- |
| Map `wbs-fe-01` to the backend owner                                  | `partitions all three heavy projects`: 1 fail                                   |
| Change first runtime phase from 75m to 90m                            | `each whole-project runtime`: 1 fail                                            |
| Remove BusyBox from first runtime provision                           | `every runtime keeps exact checkout`: 1 fail                                    |
| Change workspace log upload to `if-no-files-found: warn`              | `each whole-project runtime`: 1 fail                                            |
| Remove selected-owner success assertions from reducer                 | `requires each selected dedicated runner`: 1 fail                               |
| Remove checks-job success assertion from reducer                      | same reducer test: 1 fail                                                       |
| Remove backend plan ownership equality from published scope validator | `refuses malformed, inconsistent and polluted plans`: 1 fail                    |
| Remove full inventory name-shape guard                                | `full runner refuses stale head, missing owner and failed Nx inventory`: 1 fail |
| Remove published-plan project-name refusal                            | `refuses malformed, inconsistent and polluted plans`: 1 fail                    |
| Remove frontend `test:unit` dependency or Pacific/Auckland command    | `retains frontend node dependency and both timezone suites`: 1 fail for each    |
| Replace Caddy network assertion with gateway                          | `non-Nx checks retain their own finite budget`: 1 fail                          |
| Remove duplicate-owner or unknown runtime mode refusals               | corresponding focused partition/CLI tests: 1 fail each                          |
| Rename the runtime phase end record in the production shell           | `gate_workspace propagates runtime and annotation failures`: 1 fail             |

The GitHub job and `timeout` ceilings are declaration proofs only. The new partition has
not run on a hosted runner, so no complete exact-head cold gate, post-partition elapsed
times, or sustainable-capacity claim exists yet. The h2/h4 canonical host gate was not
run under this local source-only task. Docker release shape timeout and the remote
global cleanup-hook incident remain separate investigations, not capacity fixes.

The implementation commit `fc3dc813d1c50536462cd64ba5696f778263d858` passed normal
lefthook pre-commit: plaintext secrets,
private nesting, Prettier and scoped ESLint. Migration, website migration and doc-cap hooks
reported no matching staged files. Tool Wiki reported `inactive`, `certified:false` because
the external activation root is not provisioned. Both agent trailer hooks passed. No hook
was bypassed. This evidence update is a separate documentation commit so the recorded hook
outcome follows the commit it describes.

## 120-minute repair local evidence

2026-10-30 implementation BASE: `da98bb93784747641de8ac1ecd2c9c67786a3b9b`.
Earlier sections are historical 60/90-minute evidence; their 50-minute Twilight references
describe the old assertion. Current production Twilight stays at 75 minutes. No old incomplete
hosted run is relabeled as passed. The chosen 120-minute workspace allowance is not a measured
completed gate duration.

### Both 90-minute hosted attempts remained incomplete

[Run 40959508633](https://github.com/Prosperous-Unification/puni-00/actions/runs/40959508633)
used source `b3b594dab4f0153d2ef00a2989bbeb02ea0cbbda`, not this repair branch.
Attempt 1 workspace `123748477125` was canceled in solver smoke after its Nx step passed.
Attempt 2 workspace `124066899303` was canceled during lint after test/typecheck/build passed
in 80m32s; aggregate `124109679034` failed. Both annotations report maximum execution
`1h30m0s`. There was no third retry and no complete gate pass.

Raw logs: `/tmp/puni-r2-ci-workspace-40959508633-attempt{1,2}.log`.
Artifacts: `/tmp/puni-ci-workspace-duration-20261030-9b061932-099e-461d-92a4-738d092a7a2e/{attempt1,attempt2}/nx-gate.log`;
the derived `analysis.json` distinguishes phase summaries from expected diagnostic logs.

### Focused production-path proof and scoped checks

The existing test expectation changed first while the production workflow still read 90.
Serial RED then GREEN command (Bun 1.4.4):

```sh
bun --no-env-file test --preload ./tools/test/scratch/preload.ts ./apps/twilight-structure/twilight-burokrat/cli/src/policy/gate-entrypoints.test.ts --test-name-pattern 'CI gives the complete uncached gate its chosen finite allowance' --timeout=60000
```

- RED exit 1: Expected 120 / Received 90; 0 pass, 1 fail, 57 filtered, 1 assertion.
  Production workflow SHA256: `f32006c3ee19f3fb2e671349df9614deb7be6edd23e06d4068db708e744b6e15`.
- GREEN exit 0 after choosing production workspace 120: 1 pass, 0 fail, 57 filtered,
  2 assertions (workspace 120 and Twilight 75). Adjacent Proof comment records the failure.
- `bun /tmp/puni-ci-budget-compare.ts` exit 0: installed YAML parser reported no errors or
  warnings; complete parsed objects were deeply equal after changing only BASE workspace
  90 to 120. Twilight remained 75; every other parsed value matched.
- `bunx --no-install eslint apps/twilight-structure/twilight-burokrat/cli/src/policy/gate-entrypoints.test.ts`
  exit 0, both streams empty; no boundary-rule warning or skip was reported.
- `bunx --no-install openspec validate workspace-gate-time-budget --type change --json`
  exit 0: 1 passed, 0 failed, no issues.

Commands were captured with `bun /tmp/puni-ci-budget-task1.ts run <label> <command...>`,
which independently awaited process exit and both complete streams. Raw streams and command,
exit and SHA256 receipts: `/tmp/puni-ci-budget-task1-{red,green,equivalence,eslint,openspec}.{stdout,stderr,json}`.
No temporary production fault was introduced: RED used the unchanged obsolete production value;
the intended production repair remains. No dependency or lockfile change was made.

Full local Nx/browser/Burokrat checks remain intentionally skipped. Independent review,
exact-head hosted CI and the canonical host gate are controller-owned and remain pending.
The GitHub 120-minute cancellation boundary was not exercised locally.

Exact-path formatting check (exit 0, both streams empty):

```sh
bunx --no-install prettier --check .github/workflows/ci.yml apps/twilight-structure/twilight-burokrat/cli/src/policy/gate-entrypoints.test.ts openspec/changes/workspace-gate-time-budget/tasks.md openspec/changes/workspace-gate-time-budget/verify.md
```

`git diff --check` exited 0 with both streams empty. Receipts and complete streams are
`/tmp/puni-ci-budget-task1-{prettier,diff-check}.{json,stdout,stderr}`.
Self-review found only the four owned paths changed, no dependency/lockfile changes and no
transient production mutation. Normal commit-hook outcomes are retained in the implementation
report and `/tmp/puni-ci-budget-task1-commit.{json,stdout,stderr}`.

## Current private reconciliation (2026-10-31)

The partition history and main's120-minute repair history above retain their
separate original contexts. The combined proposal/spec keeps private logical
ownership, all commands/selection/provision/phase/log/reducer obligations and
remote leaf contracts, carrying only the residual workspace outer allowance to
120 minutes. Other runtime budgets and Twilight75 remain unchanged. No historical
90-minute or source-only receipt certifies current hosted capacity. Current
source tests/types/static checks, independent review and eventual exact-head
CI/host-gate acceptance remain pending at this merge-preparation entry.

The current compatibility source/ordinary evidence is independently accepted in
[main7e0 verification](/openspec/changes/wbs-mcp-agent-surface/verify.md#private-main7e0-compatibility-closure-2026-10-31):343 passes, configured types,
scoped lint/format and exact executable workflow equivalence except the residual
workspace90-to-120 allowance. The private capacity test's stale expectation was
observed failing and corrected only for workspace; other controls remain.
Review48176cec found no Critical/Important issue; its remote-leaf wording Minor
is corrected. This does not establish hosted capacity or final CI/host acceptance.

## Residual workspace phase amendment — 2026-11-08

Run 42437062542, workspace job 128598246714, published head `0906e69417e04a20c1f3fb3546c1160ab579dc50`, exhausted the external 75-minute runtime wrapper with exit 124; the 120-minute whole-job cap was not reached. Actual synthetic execution head `963776a74516866219f9b527f21d343bcff991af` is retained in command receipts. Artifact 13601986789 raw logs and unchanged compressed artifact remain under `/tmp/puni-repaired-ci-evidence-20261108/`; derived receipt `/tmp/puni-workspace-phase-repair-20261108/observed-failure.json` identifies the exact source and limits.

The runtime test/typecheck/build command succeeded in 3,780,940ms; independent 53-project lint succeeded in 680,096ms. Together those completed commands consumed 74m21.036s. Burokrat source lint then ran 35.286s before external termination; no completed result or hang diagnosis is inferred. Nx's task-only summaries 62m57s/11m05s differ from the command wall times and are not summed interchangeably. Existing successful checks do not certify the whole gate.

Root and Astra selected the smallest explicit contract amendment: residual workspace phase 105 inside the unchanged 120-minute job, preserving the same 15-minute reserve as dedicated 90/75 jobs. This supersedes only the residual phase's prior 75-minute contract; all earlier historical evidence above remains unchanged. No partition, CLI, selected command, dependency, parallelism of two, cache/retry, operation/test deadline, annotation, missing-log refusal, reducer or other job/phase cap changes. The bounded allowance is chosen capacity, not proof that cold checks finish.

Both existing owning consumers were changed first and genuinely failed their 105m expectation against unchanged production 75m: capacity test 0/1 and toolchain-pin test 0/1, with Expected 105m/Received 75m. Correcting the one production workspace bound made the complete capacity file 8/0 and focused toolchain consumer 1/0 pass. The existing production shell failure/annotation/mode/log controls and actual GNU timeout caller remain required. Full parsed-workflow equality after the single bound correction and exact added comments proves all other settings unchanged.

Raw RED/GREEN, parsed equivalence and focused regression/static receipts live in `/tmp/puni-workspace-phase-repair-20261108/`. No local 75/105-minute boundary wait, full Nx/Burokrat/browser suite, SSH, host test, application/reader change or new qualification campaign was run. Root owns fresh successor CI, canonical host gate and actual-main/dev acceptance.

Final local receipts: capacity 8/0/143, focused toolchain pin 1/0/4, existing production-shell failure/annotation/mode/log cases 13/0/158; scoped ESLint, formatting, one-change OpenSpec, full parsed-workflow equivalence and docs/index/root migration checks passed. An initial lint attempt refused numeric template interpolation and lacked a cached Nx project graph. Converting only expected string constants and preparing the graph made the final scoped lint pass without warnings or skipped boundary rules; no production workflow value changed during that correction. Astra independently approved the exact workflow/contract and actual RED/GREEN/equivalence evidence.
