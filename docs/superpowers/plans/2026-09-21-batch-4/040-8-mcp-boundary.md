# 040.8 MCP tool failure reporting

The [MCP reporter](/apps/wbs/mcp-01/src/unexpected-tool-failure.ts) links the tool’s public error to its operator record. Its [tests](/apps/wbs/mcp-01/src/unexpected-tool-failure.test.ts) exercise disclosure, correlation and the fallback when reporting fails.

The [adoption checklist](/openspec/changes/adopt-failure-reporting/tasks.md#2-reporting-adoption-needs-11) and the [batch results](RESULTS.md#verification) record delivery. The [original execution packet](https://github.com/Prosperous-Unification/puni-00/blob/646f8bdd175eeb6d70ae7931bf122c8c55404ec1/docs/superpowers/plans/2026-09-21-batch-4/040-8-mcp-boundary.md) retains the rehearsal and fault-injection steps.
