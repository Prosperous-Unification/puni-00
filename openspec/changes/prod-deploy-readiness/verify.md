# Verification

Base `802432df`. All commands ran on 2026-09-29 in a worktree on the build laptop, with `CLAUDECODE`
unset. Nothing ran on h2puni.

## Commands

| Command                                                                                                             | Result                                                                 |
| ------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------- |
| `NX_DAEMON=false bunx nx run-many -t test -p tool-remote-scripts,tool-deploy,tool-smoke,wbs-store-sqlite,wbs-be-01` | exit 0; 339+2 skip, 281, 42, 1148, 1562+1 skip pass; 0 fail            |
| `NX_DAEMON=false bunx nx run-many -t lint -p` (same five)                                                           | exit 0                                                                 |
| `NX_DAEMON=false bunx nx run-many -t typecheck -p` (same five)                                                      | exit 0                                                                 |
| `NX_DAEMON=false bunx nx run-many -t build -p tool-remote-scripts,tool-smoke`                                       | exit 0; `swap.js` and `smoke.js` bundle                                |
| `shellcheck -s bash bin/assert-no-prod-release.sh`                                                                  | exit 0                                                                 |
| `OPENSPEC_TELEMETRY=0 bunx @fission-ai/openspec@1.12.0 validate --all --json`                                       | exit 0; 141 passed, 0 failed                                           |
| h2puni gate, host dry run, live ledger dump                                                                         | not run: this lane is code only, and the host steps are the operator's |

## R5 proofs

Each fault was injected into production code, the named suite was run, and the code was
restored. The restored file was compared with `cmp` or rerun green.

[Recorded fault injections (12)](https://github.com/Prosperous-Unification/puni-00/blob/646f8bdd175eeb6d70ae7931bf122c8c55404ec1/openspec/changes/prod-deploy-readiness/verify.md?plain=1#L23-L36)

## Review round 1 (Fable I1, M2–M5, M7)

[Recorded fault injections (3)](https://github.com/Prosperous-Unification/puni-00/blob/646f8bdd175eeb6d70ae7931bf122c8c55404ec1/openspec/changes/prod-deploy-readiness/verify.md?plain=1#L40-L44)

Review round 2 (Fable at `909067847`) closed two cases where the preflight admitted a value the
loaders refused: an empty value for a key with a rule (`JWT_SIGNING_KEY_PREVIOUS=`) and leading
zeros (`PORT=0100`, `SOLVER_BUDGET_MS=007`). The release-coherence cases now also cover
`SOLVER_*` and `JWT_SIGNING_KEY_PREVIOUS`. With `/^\d+$/` restored: 173 pass, 3 fail. With every
empty value skipped again: 173 pass, 3 fail.

The fsync of the partial file and its directory (M4) is not observable in a unit test. It is
exercised on every snapshot and restore path, but no test proves that it reaches the disk.

The shape rules are written in `docker.ts` rather than imported: a tool cannot import an app's
`config.ts`, which has no library alias, and `swap.js` runs on the host. The coherence cases hold
each rule to the real loaders. Every value they refuse is also refused by `loadConfig` or
`oidcRouteOptionsFromEnv` under `NODE_ENV=production`.

The release-coherence cases in `docker.test.ts` boot be-01 (`loadConfig` and
`oidcRouteOptionsFromEnv`) and gw-01 (`loadConfig`) under `NODE_ENV=production`. The preflight
admits a set only when both boot. Removing any key it demands makes both the preflight and the
release refuse.
