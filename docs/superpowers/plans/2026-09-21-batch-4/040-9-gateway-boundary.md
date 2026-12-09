# 040.9 Gateway WebSocket failure reporting

The [gateway reporter](/apps/wbs/gw-01/src/controller/unexpected-backend-failure.ts) records unexpected backend failures. The [reporter cases](/apps/wbs/gw-01/src/controller/unexpected-backend-failure.test.ts) cover redaction and correlation. The [cancellation cases](/apps/wbs/gw-01/src/controller/ws-cancellation.test.ts) exercise the WebSocket boundary.

The [adoption checklist](/openspec/changes/adopt-failure-reporting/tasks.md#2-reporting-adoption-needs-11) and the [batch results](RESULTS.md#verification) record delivery. The [original execution packet](https://github.com/Prosperous-Unification/puni-00/blob/646f8bdd175eeb6d70ae7931bf122c8c55404ec1/docs/superpowers/plans/2026-09-21-batch-4/040-9-gateway-boundary.md) retains the rehearsal and fault-injection steps.

[Lines 166–173 of app.ts](../../../../apps/wbs/gw-01/src/app.ts) at Git blob `33925f42b1bbe1af85c9555d207e88493cdedacd`.
