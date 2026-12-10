# 010.7 Burokrat kind, layout and size rules

The [batch record](RESULTS.md#what-landed) records the five implementation parts. The [rule policy](/docs/code-organization/rule-policy.json) selects adopted paths. [Size](/apps/twilight-structure/twilight-burokrat/cli/src/rules/size-ratchet.ts), [layout](/apps/twilight-structure/twilight-burokrat/cli/src/rules/kinds.ts) and [import direction](/apps/twilight-structure/twilight-burokrat/cli/src/rules/direction.ts) have executable [CLI cases](/apps/twilight-structure/twilight-burokrat/cli/src/rules/rules.test.ts). This batch deferred ratcheting based on touched files. [Adopted-set contract](/openspec/changes/twilight-burokrat-kind-rules/specs/burokrat-rules/spec.md) · [Verification record](/openspec/changes/twilight-burokrat-kind-rules/verify.md)

The [original execution packet](https://github.com/Prosperous-Unification/puni-00/blob/646f8bdd175eeb6d70ae7931bf122c8c55404ec1/docs/superpowers/plans/2026-09-20-batch-2/010-7-rules.md) preserves the commands and historical paths. The following commands print the versioned rehearsal inputs.

```sh
python3 docs/superpowers/plans/read-rehearsal.py 010-7-rules/664-rule-policy.ts
```

[Lines 13–18 of rule.ts](../../../../apps/twilight-structure/twilight-burokrat/cli/src/rules/rule.ts) at Git blob `c8f8713050d6bd4e47273af67e31a7c0fc403711`.

[Lines 123–143 of rule.ts](../../../../apps/twilight-structure/twilight-burokrat/cli/src/rules/rule.ts) at Git blob `c8f8713050d6bd4e47273af67e31a7c0fc403711`.

[Lines 142–157 of check.ts](../../../../apps/twilight-structure/twilight-burokrat/cli/src/rules/check.ts) at Git blob `c7fdb5c217ed94afa8821d712e7fe172698f64db`.

[Lines 127–140 of registry.ts](../../../../apps/twilight-structure/twilight-burokrat/cli/src/rules/registry.ts) at Git blob `dd068cc21e985f35ee9f97c16f9a3952cb90fe71`.
