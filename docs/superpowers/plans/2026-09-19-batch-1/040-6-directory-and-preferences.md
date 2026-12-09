# 040.6 Extract the directory

The [directory resource](/apps/wbs/fe-01/src/modules/directory/directory.resource.ts) owns the snapshot. The [directory management feature](/apps/wbs/fe-01/src/modules/directory-management/directory-management.feature.ts) handles edits. The [page tests](/apps/wbs/fe-01/src/components/directory/directory-page.test.tsx) exercise their integration.

The [batch results](RESULTS.md#what-landed) record delivery. The [original execution packet](https://github.com/Prosperous-Unification/puni-00/blob/646f8bdd175eeb6d70ae7931bf122c8c55404ec1/docs/superpowers/plans/2026-09-19-batch-1/040-6-directory-and-preferences.md) contains the historical instructions and fault injections. The [OpenSpec validation filter](/bin/openspec-validation.jq) evaluates the gate report.

To recover the original rehearsal inputs, run these commands from the repository root.

```sh
python3 docs/superpowers/plans/read-rehearsal.py 040-6-directory-and-preferences/177-directory-page.tsx
```

```sh
python3 docs/superpowers/plans/read-rehearsal.py 040-6-directory-and-preferences/327-contract.ts
```

```sh
python3 docs/superpowers/plans/read-rehearsal.py 040-6-directory-and-preferences/640-contract.ts
```

```sh
python3 docs/superpowers/plans/read-rehearsal.py 040-6-directory-and-preferences/885-composition.ts
```

```sh
python3 docs/superpowers/plans/read-rehearsal.py 040-6-directory-and-preferences/913-use-directory-management.ts
```

```sh
python3 docs/superpowers/plans/read-rehearsal.py --document 0c6c11fb37dab282dd8fb619a698555a13c268ff:apps/wbs/fe-01/src/modules/directory/README.md
```

```sh
python3 docs/superpowers/plans/read-rehearsal.py --document 0c6c11fb37dab282dd8fb619a698555a13c268ff:apps/wbs/fe-01/src/modules/directory-management/README.md
```

```sh
python3 docs/superpowers/plans/read-rehearsal.py 040-6-directory-and-preferences/1177-fake-directory-api.ts
```

```sh
python3 docs/superpowers/plans/read-rehearsal.py 040-6-directory-and-preferences/1350-directory.resource.test.ts
```

```sh
python3 docs/superpowers/plans/read-rehearsal.py 040-6-directory-and-preferences/1540-directory-management.feature.test.ts
```

[Rehearsed source](../../../../apps/wbs/fe-01/src/modules/store.ts) at Git blob `db85baa15186fe027991728ce5fb35bb02bbd5c4`.
