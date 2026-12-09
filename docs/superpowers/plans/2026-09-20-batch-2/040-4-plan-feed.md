# 040.4 Extract the plan feed: refresh owner, stream, roster

The [plan feed module](/apps/wbs/fe-01/src/modules/plan-feed/README.md) owns the live subscription and the project’s view of the delivered plan. Its [resource tests](/apps/wbs/fe-01/src/modules/plan-feed/plan-feed.resource.test.ts) and [feature tests](/apps/wbs/fe-01/src/modules/plan-feed/plan-feed.feature.test.ts) exercise the two sides of the [contract](/apps/wbs/fe-01/src/modules/plan-feed/contract.ts).

The [batch results](RESULTS.md#what-landed) record delivery. The [original execution packet](https://github.com/Prosperous-Unification/puni-00/blob/646f8bdd175eeb6d70ae7931bf122c8c55404ec1/docs/superpowers/plans/2026-09-20-batch-2/040-4-plan-feed.md) retains the historical commands, faults and review decisions.

The following commands print the original rehearsal inputs.

```sh
python3 docs/superpowers/plans/read-rehearsal.py 040-4-plan-feed/93-contract.ts
```

```sh
python3 docs/superpowers/plans/read-rehearsal.py --document b8ae02ecc8e84b89fbd9b0340cbde4b09cf21a8c:apps/wbs/fe-01/src/modules/plan-feed/README.md
```

```sh
python3 docs/superpowers/plans/read-rehearsal.py 040-4-plan-feed/743-plan-feed.resource.test.ts
```

```sh
python3 docs/superpowers/plans/read-rehearsal.py 040-4-plan-feed/877-plan-feed.resource.ts
```

```sh
python3 docs/superpowers/plans/read-rehearsal.py 040-4-plan-feed/969-plan-feed.resource.test.ts
```

```sh
python3 docs/superpowers/plans/read-rehearsal.py 040-4-plan-feed/993-plan-feed.resource.test.ts
```

```sh
python3 docs/superpowers/plans/read-rehearsal.py 040-4-plan-feed/1301-plan-feed.resource.ts
```

```sh
python3 docs/superpowers/plans/read-rehearsal.py 040-4-plan-feed/1411-plan-feed.feature.test.ts
```

```sh
python3 docs/superpowers/plans/read-rehearsal.py 040-4-plan-feed/1593-plan-feed.feature.ts
```

```sh
python3 docs/superpowers/plans/read-rehearsal.py 040-4-plan-feed/1640-composition.ts
```

[Lines 1–9 of plan-feed.resource.ts](../../../../apps/wbs/fe-01/src/modules/plan-feed/plan-feed.resource.ts) at Git blob `c5c60766d20a34b496e42533de9638335d085a5e`.
