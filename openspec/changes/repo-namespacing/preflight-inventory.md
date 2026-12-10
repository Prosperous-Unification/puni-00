# Repo namespacing preflight inventory

Pinned at `6ca89944d37ee1bdaed7f7290df0fc4272847d81` on 2026-09-14 before any project move. This is the comparison source for Sections 3–4; historical documents and archived OpenSpec changes were excluded from the active-path sweep.

## Project roots, Nx identities and tags

The recursive enumerator and Nx graph both reported 31 identical projects, including the nested supervisor protocol project. The 18 application/library rows are asserted as an exact set in `workspace-projects.test.ts`.

```sh
bash openspec/changes/repo-namespacing/read-preflight.sh projects
```

## Workspace-root path token consumers

The command lists the 288 tracked source and configuration files matching an `apps/` or `libs/` path
literal/wildcard, a constructed `apps/${…}` or `libs/${…}` path, or the shared recursive
project-group symbols. This sweep proves only those token forms; it does not cover
parent-relative configuration or documentation. `docs/**`, `openspec/**`, `.superpowers/**`,
and `notes/**` were excluded. The document query below covers `docs/**/*.md`. Some in-tree source files
appear because their tests or JSDoc name a cross-tree path.

```sh
bash openspec/changes/repo-namespacing/read-preflight.sh tokens
```

## Depth-sensitive app/library configuration

The JSONC inventory lists each parent-relative value with its file and property. It found 148 values in 72 files before the move.

```sh
bash openspec/changes/repo-namespacing/read-preflight.sh configs
```

The non-JSON configuration/script sweep adds these depth-sensitive paths:

```text
apps/be-01/scripts/solver-image-smoke.sh:5       $script_dir/../../.. -> workspace root
apps/fe-01/vite-config.test.ts:72                ../../deploy/dev-src/compose.yml
apps/fe-01/vite.config.ts:232                    ../../dist/apps/fe-01
libs/core/playwright.config.ts:8                 ../../tmp/core-portable-results
```

The frontend Vite and Vitest alias paths also use `../../libs/...`; those files
appear in the workspace-root file list. The cross-project query below resolves test-file references separately. Relative imports that
stay inside one moving project, such as `../src/...`, retain their meaning and are excluded.
The non-JSON review was reproduced with:

```sh
rg -n '\.\./' apps libs --glob '!**/src/**' --glob '!**/drizzle/**' --glob '!**/e2e/**' --glob '!**/e2e-packaged/**' --glob '!**/README.md' --glob '!**/*.lock' --glob '!**/__snapshots__/**'
```

## Documentation path references

The tracked `docs/**/*.md` sweep records all 41 files containing an existing app/lib
root token. It intentionally includes current runbooks and historical plans, ADRs, reviews,
and evidence. Section 4 must classify each occurrence before rewriting; inclusion here does
not claim that frozen historical evidence should change.

```sh
bash openspec/changes/repo-namespacing/read-preflight.sh documents
```

## Nx selector sweep

Path matching does not find selector-only consumers. These two additional active-source
searches reported 27 direct invocation/project-option matches and 60 target-label matches:

```sh
bash openspec/changes/repo-namespacing/read-preflight.sh selectors
bash openspec/changes/repo-namespacing/read-preflight.sh targets
```

At the pinned revision, 23 distinct files matched a selector search but were absent from the 288-file path-token set. They include `package.json` and `bin/h2puni-gate-steps.sh`. Review each match in context because tests and comments can also match.

## Cross-project relative reads

The test-input gate deduplicates targets within each project. The historical view preserves each reader and occurrence, including repeated references to the same migration directory.

```sh
bash openspec/changes/repo-namespacing/read-preflight.sh reads
```

## Alias keys

The 51 public alias keys must survive the move. The command reads them from the pinned TypeScript configuration.

```sh
bash openspec/changes/repo-namespacing/read-preflight.sh aliases
```

## Migration path/blob manifest

CI [checks each recorded migration](../../../tools/tool-devsync/src/check-namespaced-migrations.ts) against the [manifest](../../../tools/tool-devsync/fixtures/namespaced-migrations.tsv). The 92 files at `6ca89944` and later additions at `2f0b426ab` make 124. Reproduce the manifest with `bash openspec/changes/repo-namespacing/read-preflight.sh migrations`.

## Deployment identities

The move preserves the tier names, image names and container ports in the [deploy contract](https://github.com/Prosperous-Unification/puni-00/blob/6ca89944d37ee1bdaed7f7290df0fc4272847d81/tools/tool-remote-scripts/src/lib/deploy-contract.ts#L37-L63), the [MCP development port](https://github.com/Prosperous-Unification/puni-00/blob/6ca89944d37ee1bdaed7f7290df0fc4272847d81/apps/mcp-01/.env.example#L4) and the [frontend default](https://github.com/Prosperous-Unification/puni-00/blob/6ca89944d37ee1bdaed7f7290df0fc4272847d81/apps/fe-01/vite.config.ts#L188). Keep `be-01.internal`, container and colour names, registry repositories, state paths and environment filenames stable across the move.
