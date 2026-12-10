# 040.3 Extract the plan writer

The [plan writer](/apps/wbs/fe-01/src/modules/plan-writer/plan-writer.feature.ts) handles plan edits. Its [tests](/apps/wbs/fe-01/src/modules/plan-writer/plan-writer.test.ts) exercise the gestures through its ports.

The [batch results](RESULTS.md#what-landed) record delivery. The [original execution packet](https://github.com/Prosperous-Unification/puni-00/blob/646f8bdd175eeb6d70ae7931bf122c8c55404ec1/docs/superpowers/plans/2026-09-19-batch-1/040-3-plan-writer.md) contains the historical instructions and fault injections. The [OpenSpec validation filter](/bin/openspec-validation.jq) evaluates the gate report.

To recover the original rehearsal inputs, run these commands from the repository root.

```sh
python3 docs/superpowers/plans/read-rehearsal.py 040-3-plan-writer/299-contract.ts
```

```sh
python3 docs/superpowers/plans/read-rehearsal.py --document af09275453853e470616b2a6016fbeb8096c366a:apps/wbs/fe-01/src/modules/plan-writer/README.md
```
