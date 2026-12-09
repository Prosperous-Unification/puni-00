# Verification

## 2026-10-11 (branch `batch-10/website-ops-reconcile`)

Local only; the h2puni gate is the orchestrator's. Bun runs used `env -u CLAUDECODE -u CLAUDE_CODE_ENTRYPOINT`.

- `NX_DAEMON=false bunx nx run-many -t lint,typecheck,test -p website-be-01 website-fe-01`: "Successfully ran targets lint, typecheck, test for 2 projects". Direct `bun test`: fe-01 81 pass, be-01 148 pass, 0 fail.
- `bunx @fission-ai/openspec@1.12.0 validate --all --json`: 171 items, 171 passed.
- Browser, scripted-provider stack with ports offset by 3000 (API 6120, app 7220, site 7320), `OPERATOR_PASSWORD` set and the fixture database named: `PUNI_SCREENS_PORT_OFFSET=3000 bun apps/website/fe-01/browser/proposal-flow.mjs` printed `{"ok":true,...}` with a Build and a manual receipt at 1440, 768, 390 and 320 px. Each width: card edit saved on blur, reload kept it, a real storage fault (an `ABORT` trigger on `proposal_submission`) showed the error and no receipt and stored nothing, a double click stored exactly one submission under one key, the manual brief did the same after Save draft and reload, and the operator inbox listed each request once with the edited brief and its line breaks. The 32 screenshots were reviewed by eye.

## R5 proofs

Each fault was injected into production source, observed, and reverted.

[Recorded fault injections (7)](https://github.com/Prosperous-Unification/puni-00/blob/646f8bdd175eeb6d70ae7931bf122c8c55404ec1/openspec/changes/editable-brief-proposal-acceptance/verify.md?plain=1#L15-L23)

## 2026-10-11 review fixes (Fable: MERGE AFTER FIXES)

- Finding 1, a blur save racing the submission: `saveBrief` ignores an answer that arrives after a submission started. The submission carries the same text. New test: "a save answered after the request started never shows under Sending". Proof: without the guard it showed "Your edit is not saved yet.".
- Finding 2, a refusal hidden under the dock at 390 and 320 px: the card scrolls its failure line into view, and the manual page scrolls its feedback into view. `proposal-flow.mjs` now asserts that the refusal sits wholly inside the viewport and above the Build dock. Proofs:
  - Without ManualPage's effect, the run failed with "manual-768: the refusal is not fully visible".
  - Without the card's effect, it failed with "build-390: the refusal is not fully visible".
- Results:
  - `proposal-flow.mjs` exit 0 at all four widths, with the screenshots re-captured and reviewed.
  - The operator-inbox PNGs from this run include the Guardrails `In flight now` row and the Funnel `Spend` column.
