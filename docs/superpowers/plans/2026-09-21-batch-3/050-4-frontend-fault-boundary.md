# Public frontend failure reporting

The [app and chart cases](/apps/wbs/fe-01/src/components/chrome/app-fault.test.tsx) check the approved public disclosures, including a validated chart error message. The [Chromium case](/apps/wbs/fe-01/e2e/fault-boundary.spec.ts) inspects the rendered report, console and outbound requests. [Adoption record](/openspec/changes/adopt-failure-reporting/verify.md)

The [batch results](RESULTS.md#integration-verification) record the integrated checks. The [original execution packet](https://github.com/Prosperous-Unification/puni-00/blob/646f8bdd175eeb6d70ae7931bf122c8c55404ec1/docs/superpowers/plans/2026-09-21-batch-3/050-4-frontend-fault-boundary.md) retains the delivery procedure.

## Historical source listings

```sh
python3 docs/superpowers/plans/read-rehearsal.py 050-4-frontend-fault-boundary/1280-app-fault.test.tsx
```

```sh
python3 docs/superpowers/plans/read-rehearsal.py 050-4-frontend-fault-boundary/1348-app-fault.test.tsx
```

```sh
python3 docs/superpowers/plans/read-rehearsal.py 050-4-frontend-fault-boundary/1517-app-fault.test.tsx
```

[Rehearsed source](../../../../apps/wbs/fe-01/src/main.test.tsx) at Git blob `a4d6592a14536b83b55b836a1c7a6c2aec53efe7`.

[Rehearsed source](../../../../apps/wbs/fe-01/e2e/fault-boundary-probe.ts) at Git blob `36d47c5b6cc788852f7e9b9218ec011f7bca3f39`.
