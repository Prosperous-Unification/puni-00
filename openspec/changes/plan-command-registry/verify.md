# Verification Report

The [September 13 integration record](#current-main-integration-and-host-gate--2026-09-13) records the original gate at `1decec9f251ec6fa13db178cc1c3515da5a05b2a` and the limitations of its SSH receipt. Earlier sections link to the observations made at those revisions. For offline access, use `git show e13d884b21cf62996c8aa24414a0819c564b1768:openspec/changes/plan-command-registry/verify.md`.

## [Current path map](https://github.com/Prosperous-Unification/puni-00/blob/e13d884b21cf62996c8aa24414a0819c564b1768/openspec/changes/plan-command-registry/verify.md#L9-L21)

The [design](design.md#decisions) links to the current definitions, normalizers and bindings.

## [Baseline correction](https://github.com/Prosperous-Unification/puni-00/blob/e13d884b21cf62996c8aa24414a0819c564b1768/openspec/changes/plan-command-registry/verify.md#L22-L25)

## [Task 1.2 registry ownership](https://github.com/Prosperous-Unification/puni-00/blob/e13d884b21cf62996c8aa24414a0819c564b1768/openspec/changes/plan-command-registry/verify.md#L26-L29)

## [Failure proofs](https://github.com/Prosperous-Unification/puni-00/blob/e13d884b21cf62996c8aa24414a0819c564b1768/openspec/changes/plan-command-registry/verify.md#L30-L58)

## [Exact Task 1.1 baseline](https://github.com/Prosperous-Unification/puni-00/blob/e13d884b21cf62996c8aa24414a0819c564b1768/openspec/changes/plan-command-registry/verify.md#L59-L70)

## [Task 1.2 verification](https://github.com/Prosperous-Unification/puni-00/blob/e13d884b21cf62996c8aa24414a0819c564b1768/openspec/changes/plan-command-registry/verify.md#L71-L84)

## [Task 1.3 verification](https://github.com/Prosperous-Unification/puni-00/blob/e13d884b21cf62996c8aa24414a0819c564b1768/openspec/changes/plan-command-registry/verify.md#L85-L94)

## [Task 2.1 verification](https://github.com/Prosperous-Unification/puni-00/blob/e13d884b21cf62996c8aa24414a0819c564b1768/openspec/changes/plan-command-registry/verify.md#L95-L112)

## [Task 2.2 verification](https://github.com/Prosperous-Unification/puni-00/blob/e13d884b21cf62996c8aa24414a0819c564b1768/openspec/changes/plan-command-registry/verify.md#L113-L130)

## [Task 2.3 verification](https://github.com/Prosperous-Unification/puni-00/blob/e13d884b21cf62996c8aa24414a0819c564b1768/openspec/changes/plan-command-registry/verify.md#L131-L146)

## [Task 2.4 verification](https://github.com/Prosperous-Unification/puni-00/blob/e13d884b21cf62996c8aa24414a0819c564b1768/openspec/changes/plan-command-registry/verify.md#L147-L163)

## [Task 3.1 verification](https://github.com/Prosperous-Unification/puni-00/blob/e13d884b21cf62996c8aa24414a0819c564b1768/openspec/changes/plan-command-registry/verify.md#L164-L175)

## [Task 2.5 verification](https://github.com/Prosperous-Unification/puni-00/blob/e13d884b21cf62996c8aa24414a0819c564b1768/openspec/changes/plan-command-registry/verify.md#L176-L191)

## [Task 3.2 integration attempt](https://github.com/Prosperous-Unification/puni-00/blob/e13d884b21cf62996c8aa24414a0819c564b1768/openspec/changes/plan-command-registry/verify.md#L192-L213)

### [OpenSpec verification scorecard](https://github.com/Prosperous-Unification/puni-00/blob/e13d884b21cf62996c8aa24414a0819c564b1768/openspec/changes/plan-command-registry/verify.md#L214-L225)

## [Pending change verification](https://github.com/Prosperous-Unification/puni-00/blob/e13d884b21cf62996c8aa24414a0819c564b1768/openspec/changes/plan-command-registry/verify.md#L226-L230)

## [Resumed integration — 2026-09-12](https://github.com/Prosperous-Unification/puni-00/blob/e13d884b21cf62996c8aa24414a0819c564b1768/openspec/changes/plan-command-registry/verify.md#L231-L275)

### [Integration repairs and focused verification](https://github.com/Prosperous-Unification/puni-00/blob/e13d884b21cf62996c8aa24414a0819c564b1768/openspec/changes/plan-command-registry/verify.md#L276-L314)

## [Final local integration — 2026-09-12](https://github.com/Prosperous-Unification/puni-00/blob/e13d884b21cf62996c8aa24414a0819c564b1768/openspec/changes/plan-command-registry/verify.md#L315-L367)

## Current-main integration and host gate — 2026-09-13

The branch was published after direct user authorization, then merged with
`origin/main` at `029f65c7`. The semantic conflict resolution retained the
central registry and added main's `setStatus` command and fact-date patch fields
to its definition, normalizer and binding. The first clean host run at
`4e31db5543899741a120f3cf68b91979a55bf24d` rejected two real integration faults:
the independent kind fixture still named 37 commands, and the in-memory harness
accepted a clock override but constructed the service with `testClock`. The
former failed `contracts:test` at the exact set comparison; the latter failed
`core:test` with expected `2026-09-12`, received `2026-09-13`. The same run passed
99 other workspace tasks. Both faults were repaired in `1decec9f` and their exact
focused tests passed before publication.

The canonical target-version wrapper then ran against exact commit
`1decec9f251ec6fa13db178cc1c3515da5a05b2a` in the owned clean checkout
`/home/puni1/wbs-gate-command-registry-6e9b1b9c`. Its uncached workspace phase
reported all 101 test, lint, typecheck and build tasks successful in 10m42s. The
wrapper continued through the tool-wiki test/typecheck/build and source-lint
phase and the solver-image smoke. After those processes ended, the wrapper's
checkout remained detached, clean and pinned at the candidate SHA. This is the
wrapper's successful state: its guarded EXIT path restores the pre-gate commit
on any nonzero step.

The SSH transport did not close after the remote wrapper process ended because a
completed host test retained its channel; it was interrupted locally and
therefore has local exit 255. That transport exit is not claimed as gate evidence.
The wrapper's completed process sequence and preserved candidate checkout are the
evidence. No check was skipped. The external tool-wiki activation probe reported
inactive because no activation marker is provisioned; the required repository
policy checks still ran.

| Check                                                                          | Observed result                                                                             |
| ------------------------------------------------------------------------------ | ------------------------------------------------------------------------------------------- |
| Forced contracts/core/SQLite/backend/MCP TypeScript build after semantic merge | Exit 0                                                                                      |
| Focused command, mounted HTTP, generated MCP and write-coordinator suites      | 116 pass, 0 fail, 730 assertions                                                            |
| Gate-failure reproductions                                                     | Independent kind pin and injected-clock status day both failed at their intended assertions |
| Restored focused checks                                                        | 2 pass, 0 fail                                                                              |
| Scoped ESLint and Prettier                                                     | Exit 0                                                                                      |
| `OPENSPEC_TELEMETRY=0 bunx @fission-ai/openspec@1.3.0 validate --all --json`   | 81/81 entries passed                                                                        |
| Exact-SHA h2puni workspace phase                                               | 101/101 tasks passed uncached                                                               |
| Exact-SHA h2puni remaining phases                                              | Tool-wiki checks and solver-image smoke completed; wrapper retained candidate SHA           |
