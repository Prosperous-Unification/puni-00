# Verification

Branch `batch-10/website-funnel-counts` from `origin/main` a3b1526bd, 2026-10-11. Bun tests ran
under `env -u CLAUDECODE -u CLAUDE_CODE_ENTRYPOINT`.

## Commands and results

- `NX_DAEMON=false bunx nx run-many -t lint typecheck test build test:package -p website-store-sqlite website-be-01 website-fe-01 --skip-nx-cache`:
  exit 0; store 83 tests, fe-01 84 tests, be-01 156 tests, 0 failures.
- `bunx @fission-ai/openspec@1.12.0 validate --all --json`: 159 passed, 0 failed;
  `validate website-funnel-counts --strict`: valid.
- `PUNI_SCREENS_STRICT=1 bun apps/website/fe-01/browser/screens.mjs` against the two loopback
  stacks (API 3118/3119, app 4218/4219, `OPERATOR_PASSWORD` and `TRUSTED_PROXY_HOPS=1` set, fresh
  SQLite files): exit 0, 74 OK lines and no other, including `operator-funnel` at 1440, 768, 390
  and 320; maximum CLS 0.043. The operator captures alone passed three further runs.
- `bunx prettier --check` on every touched file: clean.

## R5 proofs (fault injected, test observed failing, fault removed)

[Recorded fault injections (6)](https://github.com/Prosperous-Unification/puni-00/blob/646f8bdd175eeb6d70ae7931bf122c8c55404ec1/openspec/changes/website-funnel-counts/verify.md?plain=1#L20-L27)

## Layout shift found by the captures

The first strict run failed `operator-inbox`, `operator-guardrails` and `operator-funnel` on CLS
(up to 0.195): the Guardrails panel grew from one loading line to its full height above the new,
taller Funnel panel. Guardrails now keeps its loaded layout with placeholders while loading, and
the Funnel table sits in a fixed-height region. A later full run failed `operator-inbox-390` at
CLS 0.073, the footer's height over the viewport: the signed-in panels replace the login form
after the Argon2id check, sometimes more than 500 ms after the click, and pushed a visible footer
out of view. `.operator-layout` now has `min-height: 100vh`, so the footer starts below the first
viewport.

## Not run

- The h2puni host gate (`bin/h2puni-gate.sh`): run by the orchestrator on the merge SHA.
- `bin/with-heavy-lock.sh` around the browser run: it refused on this workstation
  (`/home/puni1/.cache does not exist`); the run used exclusive local ports instead.
- The private snapshot, a preview release and a live operator read: the release lane after S4.

## Review follow-ups (Fable verdict MERGE, 2026-10-11)

- The UTC-day column is sticky (`.funnel-table tbody th`, `thead th:first-child`; `z-index: 1` on
  the corner). `operator-funnel` now scrolls the region to its right end and requires the day
  cell at the region's left edge. Negative: without `position: sticky` it reported "the UTC day
  column scrolls out of view" at 768, 390 and 320 (1440 does not overflow). Strict operator
  captures afterwards: 16 OK, every CLS 0.000. One earlier run timed out at 320 waiting for the
  sign-in form before any page content rendered; the immediate rerun passed all 16.
- `readCount` and `readRecord` moved to `operator-view.ts` (`createOperatorBodyReader`), used by
  both panel parsers with their own contract errors. `FunnelDay` JSDoc states that from-chat
  means the draft owns a handed-off conversation, not that the chat wrote the brief.
- `nx run-many -t lint typecheck test build -p website-fe-01 website-store-sqlite --skip-nx-cache`:
  exit 0, fe-01 84 and store 83 tests.
