# Test time budgets

## Policy

- Every `bun test` in an Nx target passes `--timeout=<ms>`. The guard is
  `every Bun test command states its own time budget` in
  `tools/tool-devsync/src/workspace-targets.test.ts`.
- Nothing else sets a default. Bun 1.4.2 applies a preload's `setDefaultTimeout` to the first test
  file only and overrides the flag there; later files fall back to 5 seconds. That is why the dev
  poller's overlap test kept timing out at 5000 ms under the shared preload.
  `tools/test/scratch/scratch.test.ts` proves the flag ends a hang in every file.
- The shared scratch cleanup hook has an explicit 60-second allowance. This changes only
  teardown: ordinary test, job and phase limits stay unchanged. A synchronous overrun is
  reported after return and cannot interrupt a blocked filesystem call.
  `tools/test/scratch/cleanup-budget.test.ts` injects finite latency into the actual remover,
  verifies physical removal, and proves inherited/reduced hook limits and ordinary hangs fail.
  PR 760 run `40591788802` passed its named devsync tests but exhausted the former
  30-second cleanup allowance at 31.095 seconds. A separate copied actual-preload/remover
  replay with 31 seconds injected at `rmSync` reproduced that unnamed timeout; the revised
  60-second hook passed and physically removed the roots. This one-off proof stays outside
  the default fast suite; commands and source identities are recorded in
  `openspec/changes/ci-scratch-cleanup-allowance/verify.md`. The hosted filesystem cause
  remains unmeasured; the replay is controlled latency, not a hosted timing measurement.
- A test that needs more than its target's budget states its own as the third argument.
- The target budget is the smallest of 10, 30 or 60 seconds that is at least 3 times the slowest
  idle run and 1.5 times the slowest loaded run. Count only the tests that have no budget of their
  own.
- A test whose own budget timed out on the loaded run gets a new budget. It must be at least 3
  times its idle time and twice the budget it overran, since the loaded run did not show how long
  the test really needed. Round it up to a step: 20, 30, 45, 60, 90, 120, 180, 240, 420 or 600 seconds.
- A budget still ends a hang: Bun kills the test's subprocesses when it times out.

## SQLite Source certificate, 2026-11-19

The actual 221-case SQLite Source certificate takes 151.557 seconds in its healthy
local run. Three times that measurement is 454.672 seconds; twice its overrun
120-second allowance is 240 seconds. The new 600-second policy step supplies its
explicit allowance because 420 seconds cannot meet the measured three-times rule.
The bounded measurement first restored the original allowance; the final normal
configuration is verified separately. Hosted load remains unmeasured. Commands,
source identities and results live in the
[claim observation verification record](../openspec/changes/wbs-step-catalogue/verification-current-claims-20261119.json).

## Measurements, 2026-09-27

Workstation, 24 cores, Bun 1.4.2. Each project's `test` target was run through Nx with
`--skip-nx-cache` and a 600-second `--timeout`, so no test was cut short by its target budget.
Tests with their own budget still timed out at that budget.

- **Idle:** one target at a time. Other agent lanes shared the host (load average 5 to 40),
  so this is a lower bound on idle load, not a quiet host.
- **Loaded:** four targets at once, the gate's Nx parallelism, plus 24 busy-loop Bun processes.
  Load average was 55 to 60 across the run, harsher than the h2puni gate where the incidents
  happened (8 cores, four Nx tasks).

The [September measurements](../tools/tool-devsync/fixtures/test-budgets-2026-09-27.tsv) give idle and loaded seconds and the assigned allowance for each project. The [budget tests](../tools/tool-devsync/src/test-budget.test.ts) check the assignments against the calculator.

Where one project has several Bun targets (`test:unit`, `test:api`, `test:conformance`,
`test:store`, `test:package`, `integration`), they all use that project's budget.

## Tests given a new budget of their own

Case-specific limits live beside the tests. For examples, see the [saved-plan lock holder](../libs/wbs/adapters/store-sqlite/src/testing/write-lock-holder.ts), [package cleanup hook](../apps/twilight-structure/twilight-burokrat/cli/src/packaging/install.test.ts), and [pilot policy tests](../apps/twilight-structure/twilight-burokrat/cli/src/policy/pilot-policy.test.ts). Give a child process enough time to report its own result before the owning case expires. Synchronous teardown can report an overrun only after it returns.

The original per-case measurements, hosted run IDs and rollout decisions in the baseline are preserved in the repository history:

```sh
git show 646f8bdd175eeb6d70ae7931bf122c8c55404ec1:docs/test-budgets.md
```

## Vitest (fe-01), WBS 080.16

Vitest also ends a test at 5 seconds, and a hook at 10. The gate reached that on fe-01: a keyboard
test that takes 1.8 s on a workstation took 5.7 s in CI (pull request 87), and another fe-01 test
timed out at 5 s (pull request 89).

The [Vitest regression](../apps/wbs/fe-01/vitest-budget.test.ts) runs a hung test and a hung hook with the real frontend configuration. Hooks share the test budget because the report has no hook timings and both run under the same load.

Measured 2026-09-27 on the same workstation, with Vitest 5.0.0 and a 600-second budget. Idle ran
the three commands one at a time beside other agent lanes (load average 10 to 18). Loaded ran them
beside 24 busy-loop Bun processes (load average 40 to 50). The three rows for `wbs-fe-01` are in the September measurements above.

The UTC half took 11 minutes idle and 37 minutes loaded. Its slowest case, `plan-dependencies.test.tsx`, set the shared budget for the three measured commands.

The [frontend login probe](../apps/wbs/fe-01/playwright-config.test.ts) keeps the child deadline below its owning case and tests timeout, termination and late responses. Its October 24 measurements are in the historical record above.

## Found under load, outside this budget

These tests failed on the loaded run, but not at a time budget. They need their own work items:

- tool-dagger `owns SIGTERM cleanup while engine startup is still in progress`: ENOENT.
- tool-devsync `product lint policy discovery > refuses a policy that is not a function…`.
- wbs-domain `schedules 600 slices in under 20ms`: a speed assertion.
- wbs-store-sqlite: the median-ratio benchmark, and `refuses at once…` against its refusal
  bound. Both were speed assertions. WBS 080.12 fixed both: the benchmark now compares CPU time
  and checks each sample's read counts, and the refusal is told apart from a wait by its outcome.
- twilight-burokrat: `a competing recovery cannot clear publication while Git holds prepared ref
locks` and two `review invocation provenance` cases. All three failed at about 3 s.

The [backend exclusion cases](../tools/tool-remote-scripts/src/lib/backend-exclusion.test.ts) have separate case and operation deadlines. Their October 24 measurements are in the historical record above.
