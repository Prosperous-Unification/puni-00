# Staffed estimate cell clipping

The original September plan used an ellipsis. The [current contract](/openspec/changes/estimate-trio-ellipsis/specs/wbs-estimate-cell/spec.md) hides an overflowing resting trio and restores its text on focus. The [estimate presentation](/apps/wbs/fe-01/src/components/wbs/plan-columns/estimate-presentation.tsx) owns the resting estimate. [Mounted cases](/apps/wbs/fe-01/src/components/wbs/plan-estimates.test.tsx) check when clipping applies. The [browser case](/apps/wbs/fe-01/e2e/layout.spec.ts) measures the rendered trio, estimate and assignee. [Original measurements](/openspec/changes/estimate-trio-ellipsis/verify.md)

The [batch results](RESULTS.md#integration-verification) record the integrated checks. The [original execution packet](https://github.com/Prosperous-Unification/puni-00/blob/646f8bdd175eeb6d70ae7931bf122c8c55404ec1/docs/superpowers/plans/2026-09-21-batch-3/u2-staffed-cell-clipping.md) retains the delivery procedure.

## Historical source listings

```sh
python3 docs/superpowers/plans/read-rehearsal.py --document 646f8bdd175eeb6d70ae7931bf122c8c55404ec1:openspec/changes/estimate-trio-ellipsis/proposal.md
```

```sh
python3 docs/superpowers/plans/read-rehearsal.py --document 646f8bdd175eeb6d70ae7931bf122c8c55404ec1:openspec/changes/estimate-trio-ellipsis/specs/wbs-estimate-cell/spec.md
```
