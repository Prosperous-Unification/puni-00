# 010.6 Templates: module, feature-service, resource-service, repository; template verify

The [template registry](/apps/twilight-structure/twilight-burokrat/cli/src/templates/registry.ts) supplies the CLI’s list and show commands. The [verifier](/apps/twilight-structure/twilight-burokrat/cli/src/templates/verify.ts) checks a selected file or module against its template. The [CLI cases](/apps/twilight-structure/twilight-burokrat/cli/src/templates/templates.test.ts) exercise naming, declared kinds, import boundaries and module layout. The [change checklist](/openspec/changes/twilight-burokrat-templates/tasks.md) still lists documentation and final verification under item 6.1. [Verification record](/openspec/changes/twilight-burokrat-templates/verify.md)

The [batch results](RESULTS.md#what-landed) record delivery. The [original execution packet](https://github.com/Prosperous-Unification/puni-00/blob/646f8bdd175eeb6d70ae7931bf122c8c55404ec1/docs/superpowers/plans/2026-09-20-batch-2/010-6-templates.md) retains the historical commands, faults and review decisions.

The following commands print the original rehearsal inputs.

```sh
python3 docs/superpowers/plans/read-rehearsal.py 010-6-templates/1379-verify.ts
```

```sh
python3 docs/superpowers/plans/read-rehearsal.py 010-6-templates/2510-templates.test.ts
```

[Lines 180–283 of registry.ts](../../../../apps/twilight-structure/twilight-burokrat/cli/src/templates/registry.ts) at Git blob `8266276c2575442d15b438c23cc16f8a8c78b9ac`.

[Lines 31–39 of verify.ts](../../../../apps/twilight-structure/twilight-burokrat/cli/src/templates/verify.ts) at Git blob `374fc4c0cfb89b18dbd9860688b316abc5e30a02`.
