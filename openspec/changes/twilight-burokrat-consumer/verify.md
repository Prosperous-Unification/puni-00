# Verification

## Commands and results

All runs 2026-09-18 on the `change/tbf-p5` worktree, not h2puni. The h2puni full gate was not run (this host is not h2puni); no CI run exists for these commits.

- `bunx nx run twilight-burokrat:test:package --skip-nx-cache` at `9ce66b7e53028098184058d94a035616a25850e2`: exit 0, 44 pass, 0 fail, 268 assertions across 6 files in 94.4s, including the 21 cases of `src/packaging/consumer-bootstrap.test.ts`. The target rebuilt and packed at that commit: 161 files, SHA-256 `2aadf267c477b5835e6e34498161a5210b7d5e1b9d45a1c30059563b68d4ed83`, npm shasum `6c7d370e57a4fd6b4f91f06469c74214e7e16444`, integrity `sha512-al4wMt193YDuqtMWyiaOwbZlut1eLD3N7ROMm4Ff++Hza/hvY3mm+uk16sV192XQbBKRRnyrebpZHkJzPnfaRA==`. The consumer matrix served exactly that file from an in-process loopback registry and asserted the bootstrap output, the installed lock and `admission.json` all carry the served integrity.
- Consumer matrix assertions: the committed `consumer.json` selects `archive-launcher` and installs nothing; the installed package certifies the reviewed fixture revision (`"certified":true`, exit 0) through the workflow's own `Bootstrap trusted package` and `Verify exact candidate with external trust` run blocks, with an activation prepared by the installed `prepare-activation` from fixture review evidence; seven hostile candidates (package pin, lockfile, `.npmrc`+`bunfig.toml`, lifecycle scripts with `trustedDependencies`, validator source, Nx plugin, activation variables plus edited `bin/tool-wiki-lint.sh`) each ran with hostile install inputs also at the workspace root and hostile `BUN_OPTIONS`/registry variables inherited: bootstrap kept the base integrity, the hostile registry received zero requests, no sentinel file existed, admission exited nonzero without certification and wrote no `admission.json`. What the matrix proves is non-execution and base-pin integrity, not candidate-config neutrality in general: every hostile revision is refused by the trusted validator classifying committed candidate paths as data (`undeclared binary content at hostile.tgz`; `ordinary content <path> matched 0 classification rules` for `bun.lock`, `.npmrc`, `tools/sentinel-plugin.cjs`, `.env`; `selected policy obligation is unmet` for the validator edit). Since the review follow-up each case asserts its exact reason, so a validator that began reading candidate `bunfig.toml`, `nx.json` or `.npmrc` as configuration would move the refusal or write a sentinel. Unselected route, missing lock, absent/unreadable/malformed switch, scripted base manifest, foreign-registry lock, reused scratch, incompatible and legacy activations and an unconfigured activation root each exit 78 by name. The root route reports `inactive` without an activation, certifies with one, and refuses a missing/range pin and re-entry.
- `bunx nx run twilight-burokrat:test --skip-nx-cache` (pre-commit tree of `66032a7b`): exit 1, 635 pass, 20 fail, run concurrently with other suites. Baseline at `8d98168d` with P5 stashed, same four files (`root-migration`, `pilot-policy`, `relocation-activation`, `trusted-policy`): 13 fail, all 13 also failing in the P5 run (`infra/ansible/ansible.cfg matched 0 classification rules`, absent fixture `nx.json`, skip probe). The 7 extra were rerun alone with P5 applied: `root-migration.test.ts` + `trusted-policy.test.ts` gave 85 pass, 2 fail, both in the baseline set. No failure is attributed to P5; the pre-existing ones belong to the base branch.
- `bunx nx run tool-devsync:test --skip-nx-cache`: exit 1, 202 pass, 12 fail; baseline at `8d98168d` with P5 stashed: 196 pass, 12 fail, identical failing names (fleet `@infra` alias, `apps/wiki/cli/fixtures/consumer` project, fleet plan exemptions, `tool-fleet` inputs). The 6 new `burokrat-consumer.test.ts` cases pass, including shellcheck of both bootstrap scripts and the route.
- `twilight-burokrat:lint:source`, `twilight-burokrat:typecheck`, `tool-devsync:lint`, `tool-devsync:typecheck` (all `--skip-nx-cache`): exit 0.
- `bash bin/h2puni-gate.test.sh`: exit 0, `all cases passed`. Gate scripts are unchanged; the source exclusion already names `twilight-burokrat`.
- `bunx @fission-ai/openspec@1.12.0 validate --all --json | jq -e '.summary.totals.failed == 0'`: `true`. `bunx nx format:check --all`: exit 0.
- `actionlint` is not installed; no actionlint result is claimed. Nothing was published; no registry, host or secret was touched.

## Review follow-up (Fable phase review)

- CI coverage: `test:package` was reachable only from the release workflow, so the workflow ordering and `env -i`/frozen/no-scripts invariants had no CI-run check. `gate-entrypoints.test.ts` (in `twilight-burokrat:test`, which the CI gate runs whenever `nx show projects --affected` includes `twilight-burokrat`; observed for a change to `infra/ci/burokrat/bootstrap.sh` and to `trusted-wiki.yml`) now pins step order and the base checkout's `with`, the scrubbed frozen install and admission literals, and executes the workflow's bootstrap block over the committed switch, a missing lock, an unknown route and a scripted manifest, with no registry. `ci.yml` gains a `Twilight Burokrat packed package suite` step (plus bubblewrap provisioning) under `steps.gate_mode.outputs.tool_wiki == 'run'`; it needs no credentials and no registry beyond loopback, only apt for bubblewrap. That step has not run in CI yet.
- Runbook upgrade and recovery order corrected: a pull request is judged by its base's pin against the selected activation, so the pin merges first (admitted under the old matching pair), then the variables change; the refuse-by-name window between is documented; any base/activation mismatch is repaired through the variables, never through a pull request.
- `bun test ... src/packaging/consumer-bootstrap.test.ts src/policy/gate-entrypoints.test.ts`: 78 pass, 0 fail, 415 assertions. `tool-git-hooks:test`: 127 pass. `tool-devsync` suite: 202 pass, 12 fail, all 12 in the `8d98168d` baseline set. `twilight-burokrat:lint:source` and `:typecheck` exit 0.

## F12 status (2026-09-18)

`requireDeploymentAdmission` is consumed by F11's descriptor seal and by `deploy:k3s`; its
proofs are in the k3s-wbs-delivery verify.md (F11 R5 table). The remaining P5 steps depend on
P4 publication and are listed below; no CI run, h2puni gate or activation flip has happened.

## Next commands after publication

1. Push `twilight-burokrat-v0.1.0` once the P4 prerequisites exist; compare `bun info twilight-burokrat@0.1.0 dist.integrity` with the release record.
2. In a pull request, commit only `infra/ci/burokrat/bun.lock` from `env -i PATH="$(dirname "$(command -v bun)"):/usr/bin:/bin" HOME="$(mktemp -d)" bun install --lockfile-only --registry https://registry.npmjs.org/` run in `infra/ci/burokrat`; merge.
3. From the merged `main`, bootstrap with a local `"admission": "installed-package"`, run the installed `prepare-activation` with real review/check evidence, publish the archive, set the three `TOOL_WIKI_ACTIVATION_*` variables.
4. Merge `"admission": "installed-package"` (judged by the base's `archive-launcher`).
5. Upgrades thereafter: merge the pin bump first, then prepare, publish and select the new activation; admission refuses by name in between. Repair any mismatch through the variables.

## Failure proofs

Each fault was injected into the named production file, the named test was watched failing, and the file was restored byte-for-byte before the green run above.

[Recorded fault injections (20)](https://github.com/Prosperous-Unification/puni-00/blob/646f8bdd175eeb6d70ae7931bf122c8c55404ec1/openspec/changes/twilight-burokrat-consumer/verify.md?plain=1#L40-L61)

Defense in depth, labelled: removing only `--ignore-scripts` cannot fail a test, because the manifest check already forbids `scripts` and `trustedDependencies`; the lifecycle row therefore records the combined fault. A missing-activation record is also rejected by the exact-key check, so the activation row uses a present-but-malformed identity.
