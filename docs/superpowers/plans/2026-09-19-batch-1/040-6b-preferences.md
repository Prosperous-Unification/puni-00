# 040.6b Extract browser preferences

The [storage adapter](/apps/wbs/fe-01/src/modules/preferences/browser-storage.repository.ts) owns browser access. The [preferences resource](/apps/wbs/fe-01/src/modules/preferences/preferences.resource.ts) interprets stored values. The [application boundary check](/apps/wbs/fe-01/src/delivery-boundaries.test.ts) checks where production code accesses browser storage.

The [batch results](RESULTS.md#what-landed) record delivery. The [original execution packet](https://github.com/Prosperous-Unification/puni-00/blob/646f8bdd175eeb6d70ae7931bf122c8c55404ec1/docs/superpowers/plans/2026-09-19-batch-1/040-6b-preferences.md) contains the historical instructions and fault injections. The [OpenSpec validation filter](/bin/openspec-validation.jq) evaluates the gate report.

To recover the original rehearsal inputs, run these commands from the repository root.

```sh
python3 docs/superpowers/plans/read-rehearsal.py 040-6b-preferences/390-preference-keys.ts
```

```sh
python3 docs/superpowers/plans/read-rehearsal.py 040-6b-preferences/423-browser-storage.repository.ts
```

```sh
python3 docs/superpowers/plans/read-rehearsal.py 040-6b-preferences/454-fake-browser-storage.ts
```

```sh
python3 docs/superpowers/plans/read-rehearsal.py 040-6b-preferences/481-preferences.resource.ts
```

```sh
python3 docs/superpowers/plans/read-rehearsal.py 040-6b-preferences/583-preferences.feature.ts
```

```sh
python3 docs/superpowers/plans/read-rehearsal.py 040-6b-preferences/619-composition.ts
```

```sh
python3 docs/superpowers/plans/read-rehearsal.py 040-6b-preferences/645-remembered.ts
```

```sh
python3 docs/superpowers/plans/read-rehearsal.py --document d6b1d2ecab502f81d3c2e93ec73b8ee76ed68b6b:apps/wbs/fe-01/src/modules/preferences/README.md
```

```sh
python3 docs/superpowers/plans/read-rehearsal.py 040-6b-preferences/858-preferences.resource.test.ts
```

```sh
python3 docs/superpowers/plans/read-rehearsal.py 040-6b-preferences/1016-composition.test.ts
```

```sh
python3 docs/superpowers/plans/read-rehearsal.py 040-6b-preferences/1120-project-page.tsx
```

[Rehearsed source](../../../../apps/wbs/fe-01/src/modules/preferences/preferences.feature.test.ts) at Git blob `9655b3e6fa24fd157a3f7070910451a9e2c42e90`.
