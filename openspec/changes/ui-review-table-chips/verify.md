# verify — `ui-review-table-chips`

Branch `ui-review/table-chips`, with `origin/main` @ `abb051cb5` merged in. fe-01 only. No migration, no dependency, no be-01 change. Every run below is fresh, 2026-10-14, with `E2E_PORT_SHIFT=600`.

| Command                                                                                                                                                                                              | Result                   |
| ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------ |
| `bunx nx run-many -t lint:fast typecheck -p wbs-fe-01 --skip-nx-cache`                                                                                                                               | Successfully ran         |
| `bunx nx run-many -t test:unit test -p wbs-fe-01 --skip-nx-cache` (`env -u CLAUDECODE`)                                                                                                              | Successfully ran, exit 0 |
| Playwright: plan-table-review, reference-cells, hover-cards, deps-cell, layout, steps, types-cell, mobile, hints, keyboard, dark-mode, reference-cell-panel, card-lanes, external-refs, plan-surface | 231 passed               |
| `bunx @fission-ai/openspec@1.12.0 validate ui-review-table-chips --json`                                                                                                                             | 1 passed, 0 failed       |

## R5 proofs (each fault injected alone, then watched fail)

[Recorded fault injections (15)](https://github.com/Prosperous-Unification/puni-00/blob/646f8bdd175eeb6d70ae7931bf122c8c55404ec1/openspec/changes/ui-review-table-chips/verify.md?plain=1#L14-L30)

## Not run

- The full Playwright suite and the host gate: those belong to the orchestrator.
- macOS font widths: the formula allows 5% slack for wider glyphs.
