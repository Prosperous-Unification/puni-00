# verify — step-node-readings

## Slice 0 — spec

Written on `batch-10/020-11-outcome-packets` from `origin/main` `a3b1526b` (2026-10-11).
`bunx @fission-ai/openspec@1.12.0 validate --all --json`: recorded in the lane record
`puni-plan/batch-10/lanes/020-11-outcome-packets.md`. No application behaviour is verified by
this packet.

## Commands

| Slice  | Command                                                                                                                                                                         | Result                                                                                                                                                                          |
| ------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 1      | `env -u CLAUDECODE bunx nx run wbs-domain:test --skip-nx-cache`                                                                                                                 | 970 tests, 78 files, succeeded (2026-10-12)                                                                                                                                     |
| 1      | `bunx nx run wbs-domain:lint:fast --skip-nx-cache`; `typecheck`                                                                                                                 | both succeeded                                                                                                                                                                  |
| 2      | `env -u CLAUDECODE -u CLAUDE_CODE_ENTRYPOINT bunx nx run wbs-domain:test --skip-nx-cache`                                                                                       | 979 tests (978 pass, 1 skip, 0 fail), 79 files, succeeded (2026-10-12)                                                                                                          |
| 2      | `… bunx nx run wbs-contracts:test --skip-nx-cache`                                                                                                                              | 466 pass, 0 fail, 48 files                                                                                                                                                      |
| 2      | `… bunx nx run wbs-core:test --skip-nx-cache`                                                                                                                                   | 819 pass, 0 fail, 87 files                                                                                                                                                      |
| 2      | `… bunx nx run wbs-mcp-01:test --skip-nx-cache`                                                                                                                                 | 336 pass, 0 fail, 16 files                                                                                                                                                      |
| 2      | `… bunx nx run wbs-be-01:test --skip-nx-cache` (before the `nodeReadings` rename)                                                                                               | 2099 pass, 1 skip, 4 fail of 2104: the two golden identity suites (fixed by lifting the new field, below) and one mounted-process worker case that fails on the base commit too |
| 2      | `… bun test` step-node-attempt, capacity-migration-identity, priority-band-identity, work-item.controller, work-item-rows, typed-dependency-commands (be-01)                    | 166 pass, 0 fail, 6 files                                                                                                                                                       |
| 2      | `… bunx nx run wbs-fe-01:test --skip-nx-cache`                                                                                                                                  | exit 1: 865 pass (72 files) and 3626 pass, 2 fail (183 files); both failures are `wbs-api.test.ts` "plan JSON transfer" cases that fail on the base commit too (below)          |
| 2      | `lint:fast` and `typecheck` for wbs-domain, wbs-contracts, wbs-core, wbs-be-01, wbs-fe-01                                                                                       | all succeeded                                                                                                                                                                   |
| 2      | `bunx prettier --check` on every touched file                                                                                                                                   | all match                                                                                                                                                                       |
| 2      | `bunx @fission-ai/openspec@1.12.0 validate --all --json`                                                                                                                        | 180 items, 180 passed, 0 failed                                                                                                                                                 |
| 3      | `env -u CLAUDECODE -u CLAUDE_CODE_ENTRYPOINT bunx nx run wbs-fe-01:test --skip-nx-cache`                                                                                        | exit 0: 865 pass (72 files), 3639 pass (183 files), 3 pass (2 files); 0 fail (2026-10-12)                                                                                       |
| 3      | `bunx nx run wbs-fe-01:lint:fast --skip-nx-cache`; `typecheck` (app, spec and e2e tsconfigs)                                                                                    | both succeeded (2026-10-12)                                                                                                                                                     |
| 3      | `bunx nx run wbs-contracts:lint:fast --skip-nx-cache`; `typecheck` (Proof comment only)                                                                                         | both succeeded                                                                                                                                                                  |
| 3      | `bunx prettier --check` on every touched file                                                                                                                                   | all match                                                                                                                                                                       |
| 3      | `bunx @fission-ai/openspec@1.12.0 validate --all --json`                                                                                                                        | 180 items, 180 passed, 0 failed                                                                                                                                                 |
| review | `TZ=UTC bunx vitest run src/components/wbs/plan-cells.test.tsx src/components/wbs/plan-cards.test.tsx -t "ring glyphs\|node reading, on a card"` (before the change)            | 2 failed, as written red (2026-10-12)                                                                                                                                           |
| review | `TZ=UTC bunx vitest run src/components/wbs/plan-cells.test.tsx src/components/wbs/plan-cards.test.tsx`                                                                          | 291 passed, 2 files (2026-10-12)                                                                                                                                                |
| review | `env -u CLAUDECODE -u CLAUDE_CODE_ENTRYPOINT bunx nx run wbs-fe-01:test --skip-nx-cache`                                                                                        | exit 0: 865 pass (72 files), 3641 pass (183 files), 3 pass (2 files) (2026-10-12)                                                                                               |
| review | `bunx nx run wbs-fe-01:lint:fast --skip-nx-cache`; `typecheck`                                                                                                                  | both succeeded                                                                                                                                                                  |
| review | `E2E_PORT_SHIFT=2500 bunx playwright test --config apps/wbs/fe-01/playwright.config.ts apps/wbs/fe-01/e2e/status.spec.ts -g "390px\|clears"` after `bun run tools/dev/setup.ts` | 2 passed: the corner-clears-figure-and-initials geometry case and the captures case with the new 390px waiting-glyph assertion                                                  |
| review | the same with `e2e/layout.spec.ts -g "stands a parent\|slot"`                                                                                                                   | 1 passed: "stands a parent’s figure in the same slot as its leaves’"                                                                                                            |

## Failure proofs

[Recorded fault injections (17)](https://github.com/Prosperous-Unification/puni-00/blob/646f8bdd175eeb6d70ae7931bf122c8c55404ec1/openspec/changes/step-node-readings/verify.md?plain=1#L40-L58)

## Dev-store report (slice 2.4)

| Database copy                                                                                   | Leaves | Leaves whose status moved                                                     | Date       |
| ----------------------------------------------------------------------------------------------- | ------ | ----------------------------------------------------------------------------- | ---------- |
| not taken (lane may not touch hosts; dev has no attempts migration, so attempts = ∅ everywhere) | all    | 0 by the property "with no attempts the fold equals the fold before attempts" | 2026-10-12 |

## Not run

- Slice 2.4's run on a copy of wbs-dev's database: not taken, the lane may not touch hosts. With
  no attempts migration on dev, attempts are empty everywhere, and the fast-check property proves
  the fold with no attempts equals the fold before attempts, so 0 leaves move.
- The host gate (task 4.1).
- Slice 3's browser runs did not happen locally: `bin/with-heavy-lock.sh` refused on this
  workstation (`heavy lock: /home/puni1/.cache does not exist`) and a direct Playwright run was
  refused by the session's permission policy (2026-10-12). They ran in CI on PR #355, which
  found the two failures recorded under Failure proofs; the light waiting token is now
  `oklch(0.45 0.11 215)`. The captures (`readings-table-light.png`, `readings-table-dark.png`,
  `readings-table-390.png`, `readings-card-waiting-qa.png`) came from CI's artifacts and were
  reviewed by eye; they are kept in
  `puni-plan/batch-10/lanes/step-node-readings-captures/`. The review slice ran the cases
  listed under Commands locally; the rest of `e2e/status.spec.ts`, `e2e/layout.spec.ts` and the
  e2e target were not run locally.

## Known failures outside this slice (fail on the base commit `a4b2196e` too)

- be-01 `browser-lifecycle.mounted-process.db.test.ts` "logout in another mounted process denies
  an old intact selected OIDC pair…": times out after 5000 ms (`worker exited 143`).
- fe-01 `src/lib/wbs-api.test.ts` "plan JSON transfer": fixed in slice 3. Not a base failure:
  they pass on the integration base `c8285f9a3` and failed here since `step-node-attempts`
  slice 5 raised the export to version 7 while the fixture still built version 6. The fixture
  now writes version 7 (`settings.timezone`, the first leaf's attempts by step code); the legacy
  version-3 import fixture is unchanged. `TZ=UTC bunx vitest run src/lib/wbs-api.test.ts`:
  64 passed (2026-10-12).
