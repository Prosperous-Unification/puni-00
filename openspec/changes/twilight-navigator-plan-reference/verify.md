# Verification

Observed on 2026-10-11 in `/home/df/wd/puni/b10-navigator` (local workstation, uid 1000, load
average 13–28 from parallel lanes). Bun tests ran with `CLAUDECODE` and
`CLAUDE_CODE_ENTRYPOINT` unset.

## Fixture

`apps/twilight-structure/twilight-navigator/cli/src/fixtures/plan-export.v6.json` was written by
WBS's own exporter: a throwaway script beside `libs/wbs/application/core` composed
`servicesOver(openMemorySource())` with a fixed clock (`2026-10-11T09:00:00.000Z`) and sequential
UUID-shaped ids, created a project (default steps `dev`, `qa`), a parent with two leaves, one
top-level leaf, three-point estimates, one FS typed dependency and one legacy dependency, and
called `PlanDocumentService.export`. The script was deleted; the file holds no real names.

## Checks

[Recorded verification (commands, 9 rows)](https://github.com/Prosperous-Unification/puni-00/blob/6db46bae81162f9d9aaa9f30b3205d6357e25f80/openspec/changes/twilight-navigator-plan-reference/verify.md?plain=1#L18-L28)

## CI correction

The first PR run (#325, `bcc90a4db`) failed `tool-devsync:test` on two cases the five oracle
files did not cover: `repo-namespacing-handoff.test.ts` refused the alias
`@twilight/burokrat-contracts` (`no product named twilight`: an alias scope must be a product),
and the README link check found `../twilight-burokrat/…` resolving under the Navigator
directory. The alias is now `@twilight-burokrat/contracts` and the link `../../twilight-burokrat/…`.
Afterwards `bunx nx run-many -t test lint typecheck -p tool-devsync twilight-navigator
--skip-nx-cache` exited 0: tool-devsync 395/395 across 28 files, Navigator 29/29.

## Fable review fixes (2026-10-11)

Renamed `handle` → `opened` and `item` → `workItem`. Navigator now pins
`NAVIGATOR_PLAN_DOCUMENT_VERSION = 6` instead of importing WBS's constant. ENOENT on an
exclusive create is refused as `output directory is missing: <dir>`. `RepositoryId` is
documented as caller-supplied; its shape is unchanged. Afterwards, uncached `twilight-navigator`
test, lint and typecheck exited 0 (31/31). Burokrat `src/contracts/` passed 30/30, with eslint
and tsc clean. OpenSpec passed 161/161 and Prettier was clean.

## R5 proofs

Each fault was injected alone, the named test watched failing, and the source restored before
the green run above. The adjacent `Proof:` comments name the same faults.

[Recorded verification (faults, 29 rows)](https://github.com/Prosperous-Unification/puni-00/blob/6db46bae81162f9d9aaa9f30b3205d6357e25f80/openspec/changes/twilight-navigator-plan-reference/verify.md?plain=1#L54-L84)

The emitted command batch is checked against `postApiProjectsByIdCommands`' own params and body
shapes in a test, not at runtime: the batch is built from `PlanCommandWire`, so a runtime check
could not fail.

## Not run

- `bin/h2puni-gate.sh <sha>` (host gate): the orchestrator runs it on the integrated head.
- The unreadable-input proofs need a non-root runner; under uid 0 the test throws.

## WBS v8 schema drift repair, 2026-10-13

Observed in `.worktrees/round14-twilight-fixture`, based on
`a61ce440dcbe0880559bc6d97e584e055cf7e23d` on the local workstation (uid 1000).
The unchanged Navigator suite reproduced the canonical gate failure: 18 pass,
13 fail. Navigator's version pin and fixture remained v7, while WBS's imported
`planDocument` required v8 and each step's `estimateUnit`.

The decoder now derives the v7 wire shape before deep validation: version 7,
steps without `estimateUnit`, and work items without `charged`. Only after
validation does it normalize the internal document to v8 with workday steps.
The reference still names version 7 and hashes the original export bytes.
The README and current delta spec now describe the existing v7 pin.

| Command / injected fault                                                                                                                       | Observed result                                                                                                           |
| ---------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------- |
| `bun test --preload ../../../../tools/test/scratch/preload.ts src --timeout=30000` (Navigator CLI directory)                                   | Original: 18 pass, 13 fail. Repaired: 37 pass, 0 fail, including six new v7 field refusal cases.                          |
| Remove `.onDeepUndeclaredKey('reject')`; run the same preload with `src/plan-reference.test.ts --test-name-pattern carrying --timeout=30000`   | Exit 1: all seven root/step/charge unknown-field cases failed with exit 0 instead of expected exit 1. Restored the check. |
| `NX_DAEMON=false NX_ISOLATE_PLUGINS=false bunx nx run-many -t test lint typecheck -p twilight-navigator --skip-nx-cache --output-style=static` | Exit 0 on the final adapter: all three targets passed uncached; 37 tests passed, 0 failed.                                |
| `BUN_TMPDIR=/tmp bunx @fission-ai/openspec@1.12.0 validate twilight-navigator-plan-reference --strict --json`                                  | Exit 0, 1/1 passed.                                                                                                       |

Dependencies were provided by a symlink to the existing root `node_modules`;
a fresh frozen install and the canonical h2puni gate remain release integration
checks. No full workspace gate was run on this workstation.
