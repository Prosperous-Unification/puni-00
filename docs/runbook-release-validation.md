# Product release validation

A product release validates the artifacts it ships, their transitive Nx workspace and task dependencies, and its deployment contract. The full repository gate remains an integration check; it is not a product release prerequisite.

## Establish the product scope

Start from the exact released application and deployment-tool projects in the selected source revision. Use the Nx project graph and task dependencies to include required libraries, implicit dependencies and cross-project task edges. Run the complete required test, lint, typecheck and build targets for that scope. A complete isolated product workspace is an acceptable conservative scope when its source closure and required targets are verified.

Use affected selection only with a validated base and previously qualified unchanged artifacts. For a first release, or missing compatibility evidence, validate the complete product closure. A new shared-library dependency expands the scope. Include product-specific browser, packaging, migration and deployment targets even when they are not part of the ordinary four-target run.

Refuse missing roots, empty selections, malformed or partial graphs and missing required checks. Nx CLI exit zero alone is insufficient: it can accompany an unknown project with no tasks or a partial graph after a configuration error. Use the strict graph API and inspect the actual selected tasks, or verify the complete isolated product workspace. Record source identities, roots, resolved projects, commands, integration checks and actual outcomes.

## Keep preflight separate from qualification

Release preflight authorizes a source-bound checked build to begin. It does not claim validation passed and cannot authorize publication. Each release stage waits for its product-specific prerequisites. Build and artifact checks precede publication; the product’s deployment controls precede activation; live acceptance proofs precede final production acceptance. Live acceptance is not a prerequisite for the initial deployment needed to exercise it. Never label a scoped result as a passed full repository gate.

Canonical host admission, locks, capacity floors, immutable source and image binding, resource attribution and failure handling still apply. A redundant owned repository gate can be canceled through its documented controlled end procedure; preserve its canceled outcome and verify complete retirement before reusing resources. Do not turn cancellation into a passing receipt.

## Website release

The private companion assembles the licensed site with exact public app, API, contracts, SQLite and analytics trees. Its existing checks-enabled full profile validates the complete private Nx workspace, including deployment and workspace tooling. That product workspace has no WBS projects. The profile name does not require a separate public monorepo gate.

For the website, source/runtime/image/rehearsal checks precede publication; Fleet validation and the database seal precede application activation; request/notification/log/restore proofs precede final production acceptance.

Keep frozen installation, source formatting, all declared private Nx checks, OpenSpec validation, production-origin builds, site verification, image runtime and gateway checks. Also run migration lint against the complete website up/down SQL inventory. Keep actual image rehearsal/rollback, Fleet checks, schema capture and permanent activation seal, strict public TLS, durable request readback, owner notification, retained logs and backup/restore acceptance. See the [website operations index](website/README.md) for the owning private procedures.

## Shared-database migrations

Check that incoming and outgoing releases can both read and write the migrated data while they overlap. Select recovery by deployment and writer state. [Compose recovery](runbook-prod-deploy.md#backend-writer-barrier-recovery) · [Kubernetes release contract](../openspec/changes/k3s-wbs-delivery/specs/delivery/spec.md)

## Repository integration

Launch `bin/h2puni-gate.sh <sha>` from `~/puni-00-gate-launcher` on h2puni. Let the pool check out the revision. Verify the printed SHA, preserve dirty files and follow the launcher's diagnostics. Never run unattended `git clean`. The dev poller owns its own checkout. [Gate workspace safety](runbook-dev-deploy.md#gate-workspace-safety) · [Host calibration](infra/gate-hosts.md#launch-a-gate-on-h4claw)

The pinned `bin/h2puni-gate.sh <sha>` host check uses the merge base with
`origin/main` and has a 30-minute execution deadline. Both host checkouts need
complete history. Set `NX_BASE` to a known earlier commit when the candidate
is already on main. Shared changes that alter a product's actual dependency closure must be included in that product's scope. Unrelated application suites do not become release prerequisites merely because they share a Git repository.

## CI test priorities

`p10` is the highest priority. The `p10 smoke` job runs on every CI event and includes named functional WBS tests against mounted HTTP and SQLite and a real Chromium stack. Repository checks run in the same job. For PR, push and merge-group comparisons, Nx selects the affected HTTP, Chromium, critical Step, host-job catalogue, MCP client refresh, Remote exec, Devsync Performance and Kubernetes schema targets. If none are affected, the required job fails, including on routine documentation-only changes. Deleted or renamed paths require every smoke target because their former consumers may be absent from the checkout. Manual p20 validates its comparison and runs every smoke target as an integration prerequisite, including for tooling-only changes. Scheduled and manual p30 also run every smoke target. Superseded PR checks are cancelled and have to pass on the updated candidate.

`p20` runs all standard targets of the projects selected by Nx for a complete, immutable range. From a checkout that has the workflow on the default branch, dispatch the workflow on the candidate ref with the last validated ancestor SHA.

```sh
gh workflow run ci.yml --ref "$candidate_ref" -f scope=p20 -f base_ref="$validated_base_sha"
```

Check the run's candidate SHA and the `ci-selection` artifact before using `gate` and `pixels` as evidence for that range. Advance the baseline only after both pass on the intended candidate. The `p20` selection retains Burokrat's established `lint:source` CI lane. External authority lint has a separate provisioning contract.

`p30` runs the full workspace and browser gate at 03:27 UTC daily. A manual run defaults to `p30`. The scheduled corpus version comparison checks the candidate's first parent, while every PR checks the full synthetic merge delta. The scheduled suite runs all projects regardless of that comparison.

On main, a qualifying p30 run reports `p30 full evidence` after both full reducers succeed. Compose and Kubernetes staging select the latest eligible exact-source main run. Kubernetes staging requires the candidate to pin that run ID. Production promotion rechecks the immutable descriptor's pinned run and its current attempt. Both readers continue to admit qualifying full main-push evidence.

`PUNI_CI_P10_ONLY=true` limits ordinary PRs to p10. The independent `PUNI_CI_MAIN_P10_ONLY=true` switch limits main pushes to p10, including their immutable push-range corpus check. Enable the main-push switch after observing qualifying hosted p30 evidence and verifying the release readers. Manual p20, manual and scheduled p30, and merge groups retain integration checks. To roll back main routing, clear `PUNI_CI_MAIN_P10_ONLY`. To roll back PR routing, clear `PUNI_CI_P10_ONLY` and restore the approved `gate` and `pixels` required contexts without removing other rules.
