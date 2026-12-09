# verify — `ui-review-toolbar-signin`

Branch `ui-review/toolbar-signin` from `ui-review/integration-2` @ `85849d1f3`, with `origin/main` @ `50f5c2b8d` merged in. fe-01 only. No migration, no dependency, no be-01 change. Every run below is fresh, 2026-10-14, with `E2E_PORT_SHIFT=2500`.

| Command                                                                                                                                                                   | Result                   |
| ------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------ |
| `bunx nx run-many -t lint:fast typecheck test:unit test -p wbs-fe-01 --skip-nx-cache` (`env -u CLAUDECODE`), tree f59aa1626                                               | Successfully ran, exit 0 |
| Playwright: layout, toolbar-panels, project-settings, optimization-cue, plan-table-review, dark-mode, status, sign-in, tailwind, header, reference-cells (tree f59aa1626) | 149 passed (19.9m)       |
| `bunx @fission-ai/openspec@1.12.0 validate --all --json`                                                                                                                  | 200 of 200 passed        |

## R5 proofs (each fault injected alone, then watched fail)

[Recorded fault injections (12)](https://github.com/Prosperous-Unification/puni-00/blob/646f8bdd175eeb6d70ae7931bf122c8c55404ec1/openspec/changes/ui-review-toolbar-signin/verify.md?plain=1#L13-L26)

After the fix, on a banded row (2× pixel method): `+1` and `search` both 5.652:1 light, 7.495:1 dark.

## Review round 1 (PR #466, 2026-10-15)

[Recorded fault injections (2)](https://github.com/Prosperous-Unification/puni-00/blob/646f8bdd175eeb6d70ae7931bf122c8c55404ec1/openspec/changes/ui-review-toolbar-signin/verify.md?plain=1#L32-L35)

## Integration (`ui-review/integration-3`, F-098, 2026-10-15)

The refusal sentence is keyed per reply (`<span key={replies}>` inside the live `<p>`), so an identical
second refusal is a new node. Runs in `/home/df/wd/puni/ui-int-2`, shift 3300, with
`env -u CLAUDECODE -u CLAUDE_CODE_ENTRYPOINT`: Vitest `src/app.test.tsx` and `auth-form.test.tsx` — 71
passed; `lint:fast` and `typecheck` — passed; Playwright `shell-faults, sign-in, header` — 24 passed
(`sign-in.spec.ts` now takes its column checks from the shared `e2e/signed-out-column.ts`); OpenSpec
validate — 210/210.

| Check                                                                    | Injected fault                        | Observed                                       |
| ------------------------------------------------------------------------ | ------------------------------------- | ---------------------------------------------- |
| Vitest `announces an identical second refusal as a new line (F-098)`     | sentence unkeyed in the live `<p>`    | `expected Text{ …(1) } not to be Text{ …(1) }` |
| Vitest `keeps the last refusal open while a second attempt is in flight` | (unchanged; still green with the key) | passed                                         |
