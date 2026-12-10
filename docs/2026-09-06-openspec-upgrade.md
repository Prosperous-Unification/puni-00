# OpenSpec 1.12.0 upgrade

Upgraded on 2026-09-06 from 1.3.0 to **1.12.0**, the stable version returned by
the official package registry and GitHub's latest release at the time.
[Release notes](https://github.com/Fission-AI/OpenSpec/releases/tag/v1.12.0)

## CLI pin update, 2026-10-20

`package.json` pins `@fission-ai/openspec` to **1.14.3** as a dev dependency;
`bun.lock` locks its transitive dependencies
([release notes](https://github.com/Fission-AI/OpenSpec/releases/tag/v1.14.3)).
After `bun install --frozen-lockfile`, CI and the h2puni gate invoke
`./node_modules/.bin/openspec` directly. The schema integration target uses that
same installation instead of installing another copy in a scratch directory.
The customized agent workflows remain at their existing revisions.

Verification on the local development host:

- `bun install --frozen-lockfile` passed without changing the lockfile.
- `./node_modules/.bin/openspec --version` printed `1.14.3`.
- `validate --all --json` passed all 261 entries: 243 changes and 18 specs.
- `schema validate` passed for `sdd-lean`, `sdd-plus-superpowers`, and `twilight-v1`.
- `OPENSPEC_CLI="$PWD/node_modules/@fission-ai/openspec/bin/openspec.js" bunx nx run tool-workflows:integration`
  passed all three tests. Pointing the same target at 1.12.0 failed its version
  assertion with expected `1.14.3`, received `1.12.0`.
- `bun run gate-pinning:test` passed all cases, including failed, empty, malformed,
  and multiple validator reports. Removing the fixture's local executable exposed
  the earlier bunx invocation reaching later work; the direct invocation exits 127
  before Nx. The frozen-install failure cases also stop before validation.
- In a disposable change, `validate --all --json` passed one valid spec. Changing
  `#### Scenario` to `### Scenario` made it exit 1 with one failed entry.
- `bunx nx format:check --files=<changed paths>` and `git diff --check` passed.

Normal validation passes all 261 entries on both 1.12.0 and 1.14.3. Strict mode
fails 6 entries on 1.12.0 and 129 on 1.14.3, predominantly because the new CLI
warns about descriptions over 500 characters. The gate retains normal validation.

These local checks do not establish full-repo test/lint/typecheck/build or remote
CI results; those belong to the exact-commit gate and PR checks. The sections below
retain the original 1.12.0 upgrade history; the commands in [Reproducing the repository workflows](#reproducing-the-repository-workflows) use the current local installation.

## Repository changes

- Pin CI and documented Bun invocations to `@fission-ai/openspec@1.12.0`.
- Run `openspec update` using that exact package version. Refresh the ten
  existing workflows for Claude Code and the shared `.agents` skill location.
- Refresh the ten `source-command-opsx-*` wrappers from the new command bodies,
  after checking that each old wrapper matched its previous generated source.
- Preserve the existing workflow selection. The CLI migrated its user-level
  configuration to a custom profile with the existing ten workflows; the new
  `propose` and `update` workflows were not added automatically.
- Keep `sdd-lean` active and retain `sdd-plus-superpowers` for existing changes.
  Update obsolete comments about `proposal.md` being required for discovery.
- Correct stale CI wording and gate commands in the active schema's rules and
  templates. This is a tooling upgrade, not activation of the proposed factory
  workflow or acceptance of its approval/knowledge policies.

No application dependency, application source, existing delta specification,
or archived change was altered. The repository continues to invoke the CLI
with Bun rather than relying on a global `openspec` installation:

```sh
bunx @fission-ai/openspec@1.12.0 --version
bunx @fission-ai/openspec@1.12.0 validate --all --json
bunx @fission-ai/openspec@1.12.0 schema validate sdd-lean
bunx @fission-ai/openspec@1.12.0 schema validate sdd-plus-superpowers
```

## Compatibility evidence

| Check                                   | Observed result                                                                                                                              |
| --------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------- |
| Old CLI baseline                        | 37 active changes passed; 0 failed; 0 main specs were present                                                                                |
| New CLI validation                      | The same 37 active changes passed; 0 failed                                                                                                  |
| Custom schema validation                | Both `sdd-lean` and `sdd-plus-superpowers` passed                                                                                            |
| Nested delta in a disposable repository | `specs/factory/discovery/spec.md` validated                                                                                                  |
| Nested spec synchronization and archive | Archive created the main spec at the same nested path and moved the change to the archive                                                    |
| Nested main-spec discovery              | Listing returned `factory/discovery`; main-spec validation passed                                                                            |
| Validator failure proof                 | Replacing `#### Scenario` with `### Scenario` produced exit 1 and one failed item; restoring the heading produced exit 0 and one passed item |

The archive probe operated only on a temporary repository. None of this
repository's changes were archived or synchronized as part of the upgrade.
Application tests and deployment checks were not run: the changed surfaces are
CLI configuration, generated agent instructions, and documentation.

## Implications for the documentation pilot

Nested context/capability paths are now available for the future pilot schema.
The existing schema's templates still describe its established paths; changing
the layout remains an explicit pilot decision, not an automatic migration.

Superpowers' task-format mismatch and progress-directory collision are
separate integration issues. Updating OpenSpec does not change those helpers.
The [SDLC stage map](twilight-structure/sdlc-stages.md) records that work; the
pre-pilot `sdd-proposal.md` it used to point at was deleted as a redirect.

## Reproducing the repository workflows

Edit each `openspec-*` skill under `.agents/skills/`. It supplies the body for every client. Wrapper frontmatter retains the command name and invocation policy. The new-change skill supplies shared store selection, and the archive skill supplies shared archive inputs and the portable move script. [Generator](../tools/tool-workflows/src/generate.ts)

```sh
bunx nx run tool-workflows:generate
bunx nx run tool-workflows:check
bunx nx run-many -t test lint typecheck --projects=tool-workflows
OPENSPEC_CLI="$PWD/node_modules/@fission-ai/openspec/bin/openspec.js" bunx nx run tool-workflows:integration
```

Use the frozen workspace installation for integration. The generator tests exercise missing, unreadable and divergent sources and outputs. The CLI tests exercise real schemas and action scopes in disposable repositories. [Generator tests](../tools/tool-workflows/src/workflows.test.ts) · [CLI tests](../tools/tool-workflows/src/cli.integration.test.ts)

### The skill and the command are different documents

Edit the description and body in the owning `.agents/skills/openspec-*/SKILL.md`. Generation restores both client forms and the explicit `source-command-opsx-*` aliases. The September 2026 upstream prompts differed. [Historical comparison](../openspec/changes/twilight-review-hardening/evidence/skill-command-divergence.txt)

For an upstream upgrade, run the pinned update in a disposable checkout, review its changes against local policy, and bring the selected edits into the owning sources before regenerating. Review provider metadata when adding a workflow. Edit shared store selection in the new-change skill and shared archive inputs in the single-change archive skill. Each workflow owns the rest of its body. The generator checks consistency. Maintainers decide which upstream behavior to adopt.
