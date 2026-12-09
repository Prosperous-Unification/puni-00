# verify — `ui-review-gantt-detail`

Branch `ui-review/gantt-detail` from `origin/main` @ `3e06eb5a4`. fe-01 only. No migration, no dependency, no be-01 change. Every run is fresh, 2026-10-16, with `E2E_PORT_SHIFT=2500` and `env -u CLAUDECODE -u CLAUDE_CODE_ENTRYPOINT`.

| Command                                                                                                    | Result                                          |
| ---------------------------------------------------------------------------------------------------------- | ----------------------------------------------- |
| `bunx nx run-many -t lint:fast typecheck test:unit test -p wbs-fe-01 --skip-nx-cache`                      | Successfully ran, exit 0                        |
| Playwright: `gantt.spec.ts`, `gantt-legibility.spec.ts`, `gantt-detail.spec.ts`, `scroll-stability.e2e.ts` | 72 passed, 4 skipped, exit 0                    |
| Playwright: `gantt.spec.ts -g "is one opaque hairline at every rung" --repeat-each 3`                      | 3 passed, `changedPixels=0` at rungs 28/12/4 ×3 |
| `bunx @fission-ai/openspec@1.12.0 validate --all --json`                                                   | 215 passed, 0 failed                            |

## R5 proofs (each fault injected alone, then watched fail)

[Recorded fault injections (4)](https://github.com/Prosperous-Unification/puni-00/blob/646f8bdd175eeb6d70ae7931bf122c8c55404ec1/openspec/changes/ui-review-gantt-detail/verify.md?plain=1#L14-L19)

The e2e case **passed on the code before the change**: the page withdraws one project's runtime before the next is live, so the table and the chart are mounted afresh on every header-picker switch, and the chart opens closed. It is a guard on the product path, not a proof of the hook's reset; the two Vitest cases are.
