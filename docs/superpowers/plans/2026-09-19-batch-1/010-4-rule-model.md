# 010.4 Burokrat rule model

The [batch record](RESULTS.md) records the first four rules, the trusted policy reader and the CLI’s `check` and `explain` routes. The [rule registry](/apps/twilight-structure/twilight-burokrat/cli/src/rules/registry.ts) owns the installed rules. The [verdict type](/apps/twilight-structure/twilight-burokrat/cli/src/rules/check.ts) and [CLI tests](/apps/twilight-structure/twilight-burokrat/cli/src/rules/rules.test.ts) cover what each verdict reports. [Specification](/openspec/changes/twilight-burokrat-rule-model/specs/burokrat-rules/spec.md) · [Verification record](/openspec/changes/twilight-burokrat-rule-model/verify.md)

The [original execution packet](https://github.com/Prosperous-Unification/puni-00/blob/646f8bdd175eeb6d70ae7931bf122c8c55404ec1/docs/superpowers/plans/2026-09-19-batch-1/010-4-rule-model.md) preserves the commands and historical paths. The following commands print the versioned rehearsal inputs.

```sh
python3 docs/superpowers/plans/read-rehearsal.py 010-4-rule-model/396-rule.ts
```

```sh
python3 docs/superpowers/plans/read-rehearsal.py 010-4-rule-model/524-read-blob.ts
```

```sh
python3 docs/superpowers/plans/read-rehearsal.py 010-4-rule-model/779-read-candidate.ts
```

```sh
python3 docs/superpowers/plans/read-rehearsal.py 010-4-rule-model/2004-rules.test.ts
```
