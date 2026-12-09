# 040.1 Prove the three libraries in real Chromium from the Vite 8 bundle

The [bundle tests](/apps/wbs/fe-01/browser-packages.test.ts) check the browser entry points. The [Chromium case](/apps/wbs/fe-01/e2e/browser-packages.spec.ts) exercises service acquisition and disposal, report correlation and redaction in the frontend’s Vite bundle. The later [root fault boundary case](/apps/wbs/fe-01/e2e/fault-boundary.spec.ts) exercises the workspace reporting wrapper through the application. [Browser adoption record](/openspec/changes/adopt-failure-reporting/tasks.md#3-browser-execution-needs-11)

The [batch results](RESULTS.md#what-landed) record delivery. The [original execution packet](https://github.com/Prosperous-Unification/puni-00/blob/646f8bdd175eeb6d70ae7931bf122c8c55404ec1/docs/superpowers/plans/2026-09-20-batch-2/040-1-chromium-proof.md) retains the historical commands, faults and review decisions.

The following commands print the original rehearsal inputs.

```sh
python3 docs/superpowers/plans/read-rehearsal.py 040-1-chromium-proof/210-browser-packages-probe.ts
```
