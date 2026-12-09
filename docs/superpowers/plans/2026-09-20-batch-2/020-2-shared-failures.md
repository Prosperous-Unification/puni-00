# 020.2 Shared failures module

Batch 2 delivered the repository-wide reporting policy. Adapters own logging, transport and the secrets supplied at their boundaries. The shared module owns inspection limits, key matching, the correlated public and diagnostic reports, and the fixed reporting-loss result. A local loss handle keeps separate failures distinguishable without reading the thrown value again. The reason omits the exception message because it can contain the very value the policy protects. [Module](../../../../libs/shared/domain/failures/src/report-failure.ts) · [Owner tests](../../../../libs/shared/domain/failures/src/report-failure.test.ts)

The original dispatch covered the shared module. Later slices added backend, MCP, gateway and frontend consumers and exercised the root fault boundary in Chromium. [Delivery status](../../../../openspec/changes/adopt-failure-reporting/tasks.md) · [Historical fault observations](../../../../openspec/changes/adopt-failure-reporting/verify.md) · [Browser case](../../../../apps/wbs/fe-01/e2e/fault-boundary.spec.ts)

The [batch result](RESULTS.md#what-landed) records this packet's landing. A checkout with the baseline commit can reproduce the original slice instructions, measurements and review exchanges.

```sh
git show 646f8bdd175eeb6d70ae7931bf122c8c55404ec1:docs/superpowers/plans/2026-09-20-batch-2/020-2-shared-failures.md
```
