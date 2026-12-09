# Verification

## 2026-10-11 (branch `batch-10/website-ops-reconcile`)

Local only; the h2puni gate is the orchestrator's. Bun runs used `env -u CLAUDECODE -u CLAUDE_CODE_ENTRYPOINT`.

- `NX_DAEMON=false bunx nx run-many -t lint,typecheck,test -p website-be-01 website-fe-01 website-store-sqlite`: "Successfully ran targets lint, typecheck, test for 3 projects".
- Browser, AI-off stack offset by 3000 (API 6119, app 7219, `OPERATOR_PASSWORD`, `TRUSTED_PROXY_HOPS=1`, `RETENTION_JOURNAL=disabled`): `PUNI_SCREENS_STRICT=1 PUNI_SCREENS_PORT_OFFSET=3000 PUNI_SCREENS_ONLY=operator,operator-inbox,operator-guardrails,operator-funnel bun apps/website/fe-01/browser/screens.mjs` exit 0, 16 OK lines. The populated panels on the scripted-provider stack were captured at 1440 px and reviewed: `In flight now` reads `None`, the Funnel `Spend` for today equals `Today's spend` ($0.04).

## R5 proofs

[Recorded fault injections (6)](https://github.com/Prosperous-Unification/puni-00/blob/646f8bdd175eeb6d70ae7931bf122c8c55404ec1/openspec/changes/website-ai-operations-figures/verify.md?plain=1#L12-L19)
