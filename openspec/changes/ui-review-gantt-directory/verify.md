# verify — `ui-review-gantt-directory`

Branch `ui-review/gantt-directory` from `origin/main` @ `3e06eb5a4`. fe-01 only. No migration, no
dependency, no be-01 change. Every run below is fresh, 2026-10-16, with `E2E_PORT_SHIFT=3700`.

| Command                                                                                        | Result                                    |
| ---------------------------------------------------------------------------------------------- | ----------------------------------------- |
| `bunx nx run-many -t lint:fast typecheck -p wbs-fe-01 --skip-nx-cache`                         | Successfully ran                          |
| `bunx nx run-many -t test:unit test -p wbs-fe-01 --skip-nx-cache` (`env -u CLAUDECODE`)        | Successfully ran, exit 0                  |
| Playwright: header, project-picker, keyboard, gantt, gantt-legibility, directory, gantt-detail | 116 passed, 1 skipped, 1 failed (F-107)   |
| same, `header.spec.ts` after narrowing the F-107 test to options with a short name             | 15 passed                                 |
| Playwright `gantt.spec.ts` marker rule, `--repeat-each 3`                                      | 3 passed, `changedPixels=0` at every rung |
| `bunx @fission-ai/openspec@1.12.0 validate --all --json`                                       | 215 passed, 0 failed                      |

The first Playwright run's one failure was the new F-107 test meeting a project named
`LONG_PROJECT_NAME` by an earlier header test in the same database: a name as wide as the list
leaves no meta at all, which is F-086's listbox width. The test now measures the options whose name
takes under half the option, and was watched failing again on the owner-first order (below).

## R5 proofs (each fault injected alone, then watched fail)

[Recorded fault injections (8)](https://github.com/Prosperous-Unification/puni-00/blob/646f8bdd175eeb6d70ae7931bf122c8c55404ec1/openspec/changes/ui-review-gantt-directory/verify.md?plain=1#L22-L31)

## Follow-up after the #519 review (2026-10-17, F-138, F-140, F-142)

On `ui-review/gantt-directory` with origin/main 5274046bd (#514) merged in. That merge had one
conflict in `e2e/header.spec.ts`: #515's `two imports of one long name read apart at every width` and
this lane's F-107 test sat at the same place. Both tests were kept in full. Shift 3700,
`--workers 2`.

[Recorded command outcomes (6)](https://github.com/Prosperous-Unification/puni-00/blob/646f8bdd175eeb6d70ae7931bf122c8c55404ec1/openspec/changes/ui-review-gantt-directory/verify.md?plain=1#L40-L47)

[Recorded fault injections (3)](https://github.com/Prosperous-Unification/puni-00/blob/646f8bdd175eeb6d70ae7931bf122c8c55404ec1/openspec/changes/ui-review-gantt-directory/verify.md?plain=1#L49-L53)
