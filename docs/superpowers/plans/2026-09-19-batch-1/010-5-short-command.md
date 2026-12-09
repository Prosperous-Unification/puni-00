# 010.5 Install the short Burokrat command

The [package manifest](/apps/twilight-structure/twilight-burokrat/cli/package.json) declares both launchers. The [installation test](/apps/twilight-structure/twilight-burokrat/cli/src/packaging/install.test.ts) exercises the full name and `twib` in an installed consumer.

The [batch results](RESULTS.md#what-landed) record delivery. The [original execution packet](https://github.com/Prosperous-Unification/puni-00/blob/646f8bdd175eeb6d70ae7931bf122c8c55404ec1/docs/superpowers/plans/2026-09-19-batch-1/010-5-short-command.md) contains the historical instructions and fault injections. The [OpenSpec validation filter](/bin/openspec-validation.jq) evaluates the gate report.

To recover the original rehearsal inputs, run these commands from the repository root.

```sh
python3 docs/superpowers/plans/read-rehearsal.py --document 646f8bdd175eeb6d70ae7931bf122c8c55404ec1:openspec/changes/twilight-burokrat-short-command/specs/package/spec.md
```
