# Verification

Tested locally with Bun 1.4.4 (38afee6c8), executable /tmp/puni-leaf-delivery-bin/bun, on base 6571ac518a292f020f1ff4d802ae56c260d2c771. No network SSH, deployment, push or merge was performed.

## Checks

- Initial focused RED: 7 passed, 9 failed. Both symlink/ownership/path-binding cases and all three inner-jump argv expectations failed against the original loader/renderer.
- Final focused GREEN: bun test tools/tool-fleet/src/ssh-transport.test.ts — 20 passed, 0 failed, 60 assertions.
- Consumer regression: bun test tools/tool-fleet/src/{ssh-transport,discover,api-forward,observability-flux,observability-preflight,observability-route}.test.ts — 369 passed, 0 failed, 1,319 assertions across six files. Existing fake command executables and local sockets were used.
- bun node_modules/.bin/tsc --build --force tools/tool-fleet/tsconfig.json — exit 0.
- NX_DAEMON=false NX_ISOLATE_PLUGINS=false bun node_modules/eslint/bin/eslint.js tools/tool-fleet/src/ssh-transport.ts tools/tool-fleet/src/ssh-transport.test.ts — exit 0, with the actual Nx graph available.
- bun node_modules/prettier/bin/prettier.cjs --check tools/tool-fleet/src/ssh-transport.ts tools/tool-fleet/src/ssh-transport.test.ts openspec/changes/fleet-ssh-owned-inputs — exit 0.
- bun node_modules/.bin/openspec validate fleet-ssh-owned-inputs --strict — exit 0.
- git diff --check — exit 0.

The installed TypeScript compiler is node_modules/.bin/tsc; the earlier guessed node_modules/typescript/bin/tsc path did not exist. Initial lint/types caught an untyped test spy and nullable assertion style; both were corrected before the successful final checks.

## R5 proofs

Each fault was applied independently to the production helper/renderer, ran the focused production-path suite, exited 1 with the named assertions failing, then was restored. The final source passed again after all nine faults. Tests use real owned files and inject only the returned uid metadata for the foreign-owner boundary; they require no privileged chown. Spies restore in finally, and path replacement operates on isolated synthetic files.

| Omitted or broken production behavior | Observed failing tests                                      |
| ------------------------------------- | ----------------------------------------------------------- |
| O_NOFOLLOW                            | Symlink refusal for both files                              |
| Regular-file guard                    | Non-regular refusal before reading for both files           |
| Current-user uid comparison           | Foreign-owner refusal before reading for both files         |
| Group/other permission check          | Shared transport and known_hosts refusal                    |
| Descriptor read replaced by path read | Both validated-file path replacement cases                  |
| Open failure wrapped as typed refusal | Absent-file and symlink typed refusals                      |
| Read failure wrapped as typed refusal | Injected descriptor-read failures for both files            |
| Descriptor close                      | Success, ownership refusal and read failure closure checks  |
| Inner jump -F none                    | Discovery, API forward and remote-command argv expectations |

## p10 selection and limits

The existing selectSmokeTargets implementation was called against the actual Nx graph before implementation on the planned six-file roster, then after implementation on both the two source paths alone and the full six-file roster. Every call selected wbs-be-01:p10-http, wbs-fe-01:p10-browser and wbs-be-01:p10-steps. No zero-target refusal occurred, and no targets or selector were changed. These targets were not executed in this local slice; their selection is not evidence that Fleet SSH has dedicated p10 coverage. The existing ssh-transport.test.ts suite is a focused candidate for such coverage if separately authorized.

The full Fleet test target, full monorepo/release gate and hosted p10 were not run. The loading contract does not claim continued custody of known_hosts after loading; SSH later reopens that path. No persistent ownership changes, real credentials or remote connections were used.
