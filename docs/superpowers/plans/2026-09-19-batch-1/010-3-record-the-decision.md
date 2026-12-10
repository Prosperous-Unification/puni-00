# 010.3 Record the service taxonomy and test axes

The batch delivered [ADR 0029](/docs/adr/0029-services-have-a-kind-and-one-direction.md) and two proposals. The [service taxonomy checklist](/openspec/changes/service-taxonomy/tasks.md) and [test axes checklist](/openspec/changes/test-axes/tasks.md) track implementation separately.

The [batch results](RESULTS.md#what-landed) record delivery. The [original execution packet](https://github.com/Prosperous-Unification/puni-00/blob/646f8bdd175eeb6d70ae7931bf122c8c55404ec1/docs/superpowers/plans/2026-09-19-batch-1/010-3-record-the-decision.md) contains the historical instructions and fault injections. The [OpenSpec validation filter](/bin/openspec-validation.jq) evaluates the gate report.

To recover the original rehearsal inputs, run these commands from the repository root.

```sh
python3 docs/superpowers/plans/read-rehearsal.py --document 646f8bdd175eeb6d70ae7931bf122c8c55404ec1:openspec/changes/service-taxonomy/tasks.md
```

```sh
python3 docs/superpowers/plans/read-rehearsal.py --document 0edc06a9d6724672e7f13f1ad2c7880aae725d56:openspec/changes/test-axes/tasks.md
```
