# 040.7 Backend failure reporting

The [backend reporter](/apps/wbs/be-01/src/http/elysia/unexpected-failure.ts) records unexpected endpoint failures. Its [tests](/apps/wbs/be-01/src/http/elysia/unexpected-failure.test.ts) exercise redaction, occurrence identity and a reporting failure.

The [adoption checklist](/openspec/changes/adopt-failure-reporting/tasks.md#2-reporting-adoption-needs-11) and the [batch results](RESULTS.md#verification) record delivery. The [original execution packet](https://github.com/Prosperous-Unification/puni-00/blob/646f8bdd175eeb6d70ae7931bf122c8c55404ec1/docs/superpowers/plans/2026-09-21-batch-4/040-7-backend-boundary.md) retains the rehearsal and fault-injection steps.
