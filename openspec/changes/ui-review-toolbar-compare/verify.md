# verify — `ui-review-toolbar-compare`

Branch `ui-review/toolbar-compare` from `origin/main` @ `3e06eb5a4`. fe-01 only. No migration, no dependency, no be-01 change. Every run below is fresh, 2026-10-16, with `E2E_PORT_SHIFT=3300`.

| Command                                                                                                                              | Result                                                                                                                                                                                                                                |
| ------------------------------------------------------------------------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `bunx nx run-many -t lint:fast typecheck -p wbs-fe-01 --skip-nx-cache` (`env -u CLAUDECODE`), final tree                             | Successfully ran                                                                                                                                                                                                                      |
| `bunx nx run-many -t test:unit test -p wbs-fe-01 --skip-nx-cache` before F-127                                                       | test:unit 940/940; `test` 4133/4134: `app.test.tsx › log out › returns to the sign-in form …` (`expected [] to deeply equal [ '/api/auth/methods' ]`), not a touched file, 41/41 when rerun alone; the zoned half run separately: 5/5 |
| Vitest after F-127: `plan-toolbar.test.tsx`, `plan-cards.test.tsx`, `import-with-ai-help.test.tsx`                                   | 181/181                                                                                                                                                                                                                               |
| Playwright, final tree: toolbar-panels, import-with-ai, plan-import, deadline, home, mobile, layout, header, hints, project-settings | 139 passed (19.9m)                                                                                                                                                                                                                    |
| `bunx @fission-ai/openspec@1.12.0 validate --all --json`                                                                             | 215 of 215 passed                                                                                                                                                                                                                     |

## R5 proofs (each fault injected alone, then watched fail)

[Recorded verification (faults, 19 rows)](https://github.com/Prosperous-Unification/puni-00/blob/6db46bae81162f9d9aaa9f30b3205d6357e25f80/openspec/changes/ui-review-toolbar-compare/verify.md?plain=1#L15-L35)

## F-099 probe (not reproduced)

A throwaway spec seeded an 87-row plan (the reported `87 unestimated`), hid a column so Reset layout shows, and measured the top of every end-group control at 880–1100 px in 10 px steps with the Export / Import menu open and closed. Every width put all end controls on one top (`85`, or `121` below 900 px where the bar takes three rows), with no sideways scroll. The reported capture `a9-03-menu-150pct-light.png` also shows one run from x 396 to 1415.
