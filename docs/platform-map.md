# Platform map

**Registry staging (2026-11-08).** Managed procedures require trusted enrollment and attended activation. For delivery routing, readiness and outstanding acceptance, see [registry operations](infra/registry.md). The active Kubernetes controller and dormant registry history use separate schema 4 formats.

A snapshot of everything puni-00 does, taken 2026-11-03 at `main` 415fd7902 by reading the
repository (first taken 2026-10-21 at 69a8b38f4), as the starting point for reconciling the
platform's workflows and capabilities.
Every row carries a state: **built** (code and tests on `main`), **partial** (an open OpenSpec
change with unticked slices), **proposed** (design only), **stale** (a document the code has
outgrown). Paths are repository-relative. The reconciliation list at the end is the work this map
exists for; address items by number. Run `bun x --no-install openspec list --json` in the
checkout being assessed for per-change task counts.

Orientation stays in [LLM_README.md](../LLM_README.md); terms stay in the context glossaries
listed in [CONTEXT-MAP.md](../CONTEXT-MAP.md). This file is a map, not a spec.

## 1. Products and surfaces

| Surface                                              | What it is                                                                                                                       | State                                                                                                                                     |
| ---------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------- |
| **WBS** (`apps/wbs/*`)                               | The planning product: a collaborative work-breakdown editor with estimates, scheduling, claims, organizations, an API and an MCP | built, live at wbs.bulletpoints.club (prod) and dev; agents reach it only over MCP                                                        |
| **PUNI website** (`apps/website/*`)                  | The funnel: a visitor's request becomes a brief and a proposal, by a manual form or an AI scoping chat                           | built; M1 and M2 released, paid inference gated; guided conversion and consented analytics partial; puni.dev release partial; M3 proposed |
| **Twilight Structure** (`apps/twilight-structure/*`) | The software factory's tool suite: Navigator plans, Dash executes, Burokrat judges                                               | Burokrat built and published; Dash and Navigator built, run from source; all three CLIs on Optique (ADR 0064); the control plane proposed |
| **Design system** (`libs/shared/adapters/ui-*`)      | One token vocabulary (`@ui/core-01`) and numbered kits (`@ui/saas-01`) with Storybook, a shadcn registry and Claude Design sync  | built (`design-system-foundation`, ADR 0056 still proposed); only the SaaS kit exists; the sync run is open                               |
| **Personal assistant** (`docs/assistant`)            | Secretary and workers the person talks to                                                                                        | proposed; glossary and a throwaway prototype only                                                                                         |

Context glossaries: [WBS](../CONTEXT.md), [Twilight](twilight-structure/CONTEXT.md),
[website](website/CONTEXT.md), [design system](../libs/shared/adapters/ui-core-01/CONTEXT.md),
[assistant](assistant/CONTEXT.md).

## 2. WBS capabilities

Four processes, one database writer. Routes are declared once as shapes in
`libs/wbs/domain/contracts/src/http/*-shapes.ts`; the OpenAPI document, the MCP tools and the
route-binding test all derive from them. The OpenAPI document is an internal contract between be-01 and
mcp-01, not an agent surface: machines call `/mcp`, and `/api` refuses their credentials
(`openspec/changes/wbs-mcp-agent-surface` M9, M12; built by #785, operator credential links
retired by #731).

| Process  | Role                                                                                                                        | Port      | Ships as                        |
| -------- | --------------------------------------------------------------------------------------------------------------------------- | --------- | ------------------------------- |
| `be-01`  | Elysia + Drizzle + bun:sqlite API, the only writer; 103 migrations                                                          | 3100      | image (+ OR-Tools solver stage) |
| `gw-01`  | WebSocket fan-out, resume, presence; owns no data                                                                           | 3200      | image                           |
| `fe-01`  | Vite + React single-page app behind Caddy                                                                                   | 4200 / 80 | image                           |
| `mcp-01` | Streamable HTTP MCP over be-01, the one agent surface: 77 tools derived from the shapes; its own SQLite holds OAuth clients | 3300      | image                           |

### Planning model (built unless marked)

| Capability                                                                                                                                                                                                      | Where                                                                                                            | State                                                                                                                                                                                                            |
| --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Projects, work items, subtrees, steps, step codes and references                                                                                                                                                | `libs/wbs/domain/domain`, `libs/wbs/application/core/src/module/{project,step,work-item}`                        | built                                                                                                                                                                                                            |
| Three-point estimates, PERT weights, allowances, units                                                                                                                                                          | `libs/wbs/domain/domain/src/estimate.ts`; change `estimate-units`                                                | built                                                                                                                                                                                                            |
| Roll-ups computed on read, never stored                                                                                                                                                                         | `roll-up.ts`, `project-roll-up.ts`; space roll-ups at `/spaces/{id}/roll-ups`                                    | built                                                                                                                                                                                                            |
| Derived numbers with freeze and unfreeze                                                                                                                                                                        | `derive-numbers.ts`; commands `freeze*`/`unfreeze*`                                                              | built                                                                                                                                                                                                            |
| Scheduling: Fast engine (deterministic) and Optimized engine (solver result), PRI or Time objective, cache by input hash, generation and contract version                                                       | `schedule.ts`, `libs/wbs/adapters/solver-py` (lexicographic CP), supervisor protocol v1 over a unix socket       | partial: `dual-optimized-scheduler`                                                                                                                                                                              |
| Capacity per team and project, shared capacity and person load across projects                                                                                                                                  | `module/capacity`, `service/person-load.feature.ts`; [capacity.md](capacity.md)                                  | built                                                                                                                                                                                                            |
| Claims, delegated claims, startable work, claim leases renewed by an agent heartbeat, the claims and claim-history reads                                                                                        | `claim.ts`, `claim-lease.ts`, `store-sqlite/src/claim.ts`                                                        | partial: `wbs-team-claims` (fleet rollout, dev proof), `wbs-claim-display`, `wbs-claim-leases` (sign-off)                                                                                                        |
| Resources: exclusive and divisible, demands, occupancy, directory capacity, levelled by both engines; resource uses and runtime events (`resource_use`, `resource_runtime_*`); occupancy shared across projects | `resource.ts`, `occupancy.ts`, `resource-use.ts`, `store-sqlite/src/{resource,resource-use,resource-runtime}.ts` | partial: `wbs-resources` (only the R1–R8 sign-off), `wbs-shared-occupancy` (slices 1–3, #745); `wbs-resource-release` proposed                                                                                   |
| Measures with three-point estimates, facts and budgets: holds, admission inside the claim write, headroom read; plan document version 11                                                                        | `measure-*.ts`, `budget*.ts`; [measures-and-budgets.md](wbs/measures-and-budgets.md)                             | built, unarchived: `wbs-measure-budgets` (#663)                                                                                                                                                                  |
| Runtime fences: coherent state, authority acquisition, exact claim/write, accepted-receipt lookup (four conditional MCP tools)                                                                                  | `http/runtime-command.routes.ts`, `store-sqlite/src/runtime-command.ts`; ADRs 0058–0061                          | built                                                                                                                                                                                                            |
| Delivery observation: linked public GitHub changes, provider-neutral metrics, quota gate                                                                                                                        | `@shared/delivery`, `@shared/delivery-github`, `service/delivery-gate.ts`                                        | built: `track-work-delivery`; `measure-delivery-waiting` proposed                                                                                                                                                |
| Priority bands and ladder, project rank, typed SS/FF dependencies, step blockage, attempts, calendar markers                                                                                                    | domain files of the same names; commands in `contracts/src/commands/definitions.ts`                              | built                                                                                                                                                                                                            |
| Command batches: 62 kinds, one transaction, one journal entry                                                                                                                                                   | `runCommandBatch`; spec `openspec/specs/plan-command-registry`                                                   | built                                                                                                                                                                                                            |
| Undo/redo that refuses stale state out loud; the journal is keyed by acting person                                                                                                                              | `service/compensating`; routes `/undo`, `/redo`                                                                  | built (`undo-per-acting-person`, #753)                                                                                                                                                                           |
| Plan history and events, event log, bounded replay sweep                                                                                                                                                        | modules `plan-history`, `plan-event`, `event-log`, `realtime/replay-*`                                           | built                                                                                                                                                                                                            |
| Saved plans with compare, never exported                                                                                                                                                                        | `module/saved-plans`; 6 MCP tools                                                                                | built (`saved-plans`)                                                                                                                                                                                            |
| Export (Markdown, CSV, plan JSON) and all-or-nothing import, "import with AI"                                                                                                                                   | `module/{plan-document,plan-import}`; [import-with-ai.md](import-with-ai.md)                                     | built (final gates open)                                                                                                                                                                                         |
| Spaces: group projects, in-progress view, space Gantt                                                                                                                                                           | `service/space.resource.ts`                                                                                      | built; ADR 0063 redefines a space as an organizational unit, unbuilt                                                                                                                                             |
| Directory: teams, people, agents, tags, services, work-item types, resources, measures, timezones, external systems                                                                                             | `module/directory`; `/api/directory/commands`                                                                    | built                                                                                                                                                                                                            |
| Questions: assumptions, blockers and decisions as satellite facts judged by the plan                                                                                                                            | ADR 0062; `docs/superpowers/plans/2026-11-01-wbs-questions-core-and-storage.md`                                  | proposed: `wbs-questions`                                                                                                                                                                                        |
| Work packages, scoped grants, custom roles, step catalogue, calendar ranges                                                                                                                                     | ADR 0063; `tools/tool-rename-work-package`                                                                       | proposed: `wbs-work-packages` (rename tool only), `wbs-permissions` (implementation #736 is a held draft, not on `main`), `wbs-custom-permissions`, `wbs-step-catalogue`, `wbs-calendar-ranges` (decisions only) |

### Accounts and organizations

| Capability                                                                                                                                                          | State                                                                                             |
| ------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------- |
| OIDC (Auth0, Okta) or local auth; browser sessions; social sign-in; a non-HTTPS issuer refused at boot; recovery from stale browser cookies                         | built; real Okta and Google wiring owed; `wbs-oidc-issuer-boot-check`, `browser-sign-in-recovery` |
| Organizations: members, roles, invitations, join requests, verified domains with DNS proof, project rank, session policy                                            | partial: `organization-ownership-and-access`                                                      |
| Organization limits: agent-person, claim and capacity caps, admin panel, operator CLI                                                                               | partial: `wbs-organization-limits` (sign-off, UI by eye)                                          |
| Machine credentials: API keys, tenant OIDC trusted issuers, MCP consent as an agent person, machine grants at mcp-01's token endpoint, agent pools imported by Dash | partial: `wbs-machine-credentials`, `wbs-mcp-agent-surface` (sign-off, dev proofs)                |
| Compute providers: provider reference, capacity reports sent with an agent's machine token                                                                          | partial: `compute-providers` (sign-off, host registration)                                        |
| Enterprise SSO connections, SCIM v2 users and groups, provisioning tokens                                                                                           | built (ADR 0049)                                                                                  |
| Onboarding: email challenges, invitation accept, organization creation                                                                                              | built; SMTP delivery configured per host                                                          |
| Shared people across projects with restore approvals                                                                                                                | built                                                                                             |
| MCP delegation: single-use `wbs-be-01/via-mcp-01` delegations per tool call; OAuth clients persisted, confidential DCR clients (#791)                               | built; refresh policy `mcp-refresh-policy`; `mcp-oauth-client-persistence`                        |
| Operator CLIs: migrate/down/status, backup and restore, organization activation and preflight, per-feature rollback, organization limits                            | built; runbooks `runbook-organization-*.md`                                                       |

### Frontend

The [router](../apps/wbs/fe-01/src/app-router.tsx) lists the main screens. [App](../apps/wbs/fe-01/src/app.tsx) selects the onboarding flow. The [layout suite](../apps/wbs/fe-01/e2e/layout.spec.ts) exercises the grid in a browser. Use the [screen-design runbook](runbook-screen-design.md) for visual acceptance.

At the November snapshot, 16 changes had one unchecked task that explicitly called for Dany’s visual review. Some also required deploying to dev or driving Chrome on two screen sizes. The [sticky-table-frame task](../openspec/changes/sticky-table-frame/tasks.md) gives one example.

## 3. Website capabilities

| Capability                                                                                        | Where                                                                            | State                                                                           |
| ------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------- | ------------------------------------------------------------------------------- |
| Manual request and receipt; drafts with discard                                                   | `apps/website/be-01/src/server.ts` (`/entry`, `/intakes`, `/draft`)              | built, released (M1)                                                            |
| AI scoping chat over OpenRouter with a proposal card after the third reply and an eighth-turn cap | `/conversation/*`, `libs/website/domain/contracts`                               | built (M2); provider disabled until activation gates pass                       |
| Guided conversion: arrival choice, scoping questions with suggested answers, a visible brief      | `apps/website/be-01/src/conversation`, `scoping-edit.ts`                         | partial: `conversion-scoping`, `app-guided-conversion`; `puni-arrival-choice`   |
| Proof-of-work browser check, fallback to the manual path                                          | `browser-check.ts` (ADR 0040)                                                    | built                                                                           |
| Abuse guardrails with pause, operator inbox, 30-day funnel view                                   | `/operator/*`, `src/guardrail-alerts.ts`                                         | built; guardrail UI open (`website-abuse-guardrails`)                           |
| Consented traffic analytics: GA4 only after an explicit choice, regional defaults from DB-IP Lite | `libs/website/adapters/analytics`, `country-database.ts` (ADR 0065, proposed)    | partial: `website-funnel-analytics`, `first-page-ga4`; `dbip-country-analytics` |
| Retention: drafts, requests, S3 retention journal, erasure                                        | `libs/website/adapters/store-sqlite`, retention CLIs (ADR 0038, 0047)            | built                                                                           |
| Concept preview                                                                                   | `docs/website/README.md` M3                                                      | proposed                                                                        |
| Deployment through the private companion `puni-pr-00`                                             | ADR 0036; `bun run private:checkout`; dev release by `twilight-dash ops release` | built for dev; production release partial (`website-production-release`)        |

## 4. Twilight Structure capabilities

Placement rule from [names.md](twilight-structure/names.md): answerable from a Git revision with
no side effects, Burokrat; takes time or changes something, Dash; needs a person, Navigator. The
tools exchange records, not calls: plan reference, progress receipt, candidate, environment
observation, report.

| Tool                   | Capabilities                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                            | State                                                                                                                                                                                                                                                          |
| ---------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Burokrat** (`twib`)  | Static judge, no clock or network. [Registered rules](../apps/twilight-structure/twilight-burokrat/cli/src/rules/registry.ts) and [policy modes](code-organization/rule-policy.json). Candidate reading, classification, identity, content manifest, relationship extraction, index checks, activation preparation, exhaustive census, test-evidence diagnostics (`certifies:false`), workflow-binding validation, admission judge for Dash; CLI on Optique (generated `--help`, `--version`, `completion`)                                                                                                                             | built; 0.2.1 is the release in flight (the 0.2.0 tag failed on registry lookup, fixed in #895; publish needs the release-environment approval; npm serves `twilight-burokrat@0.1.0` until then); seven delegated commands untyped (`twilight-cli-optique` 3.4) |
| **Dash** (`twid`)      | Runtime lease authority (bootstrap, inspect, recover, submit-admission), observation store and systemd units, `run-activation-checks` CheckRun ledger, enrollment planning via the fleet tool, progress receipts v1 and v2, a GitHub-polling observation service and review invoker; host jobs (`ops job run/status/calibrate/propose/audit`, `ops pool init/switch-mode`, host-pool ledger, catalogue `infra/jobs/catalogue.json`); `ops release plan/run`; compute provider adapters and `report-capacity`; MCP client of WBS (`mcp token`, agent-pool import); durable run store and coordinator; `account-outcomes`; CLI on Optique | built, from source, not on npm; host gate and CI acceptance outstanding; host pool not enrolled (`dash-host-jobs`)                                                                                                                                             |
| **Navigator** (`twin`) | `plan-reference` from a WBS export (v7–v11), `receipt-to-commands`, `admit-progress` against an accepted reference; sends nothing to WBS; CLI on Optique                                                                                                                                                                                                                                                                                                                                                                                                                                                                                | built, from source                                                                                                                                                                                                                                             |
| **Control plane**      | LangGraph and ACP workers, staging and branch devs, Backlog.md as the per-repository planning store, client repository template with `.twilight/repository.yaml`, the sixteen-stage SDLC (`openspec/schemas/twilight-v1`); precursor: AI SDK executor, workflow binding, WBS run bridge, first coordinator (ADR 0057 proposed)                                                                                                                                                                                                                                                                                                          | proposed: `twilight-control-plane`; precursor partial: `twilight-agentic-workflows`; SDLC exercised only by the documentation trial                                                                                                                            |
| **Harness prototype**  | `tools/harness-example`: one ACP session per task, two turns, `--fake` agent; worker bundle drilled on k3d via `tool-fleet:synthetic`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                   | built, local only                                                                                                                                                                                                                                              |

## 5. Workflows: from idea to running software

### 5.1 Plan

- **Source of truth:** the dev WBS project "PUNI platform plan". Prod holds no plan data.
- **Batches:** leaf items with no unfinished predecessor become packets under
  `docs/superpowers/plans/2026-09-*-batch-*/`, each with waves, file ownership, assumptions and
  results, written so a medium-tier model can execute one alone.
- **Lanes:** one worker session per worktree ([lanes-are-claire-v1.md](lanes-are-claire-v1.md)),
  sharing one gate tree per gate host under that host's heavy lock. Contracts: gate the exact
  SHA under the lock, never commit in another lane's tree, own your ports.
- **Wayfinding:** `.agents/skills/wayfinder` plans multi-session work as decision tickets.

### 5.2 Change

Use the [root instructions](../AGENTS.md) to choose the change workflow and record fault evidence. [OpenSpec configuration](../openspec/config.yaml) selects the schema. [Workflow tools](../tools/tool-workflows/src/generate.ts) produce the repository skills and commands.

### 5.3 Design a screen

The [screen-design runbook](runbook-screen-design.md) covers the board review, versioned screen story and review in the running app.

### 5.4 Verify locally

Use the [local development guide](local-dev.md) to run checks. The [workspace scripts](../package.json), [frontend targets](../apps/wbs/fe-01/project.json) and [test-level verifier](../tools/tool-devsync/src/verify-test-levels-cli.ts) define the commands and required outputs. See [test time budgets](test-budgets.md) for target and case allowances.

### 5.5 Gate and merge

[Release validation](runbook-release-validation.md) identifies the product checks and the approved host procedure for a repository-wide gate. The [CI workflow](../.github/workflows/ci.yml) defines the jobs and browser shards. The [operator guide](../HUMAN_README.md) covers exact-head review.

The [October ruleset observation](findings/ci-gate-duration.md) records which checks GitHub required at the time.

### 5.6 Deploy dev

Use the [WBS development deployment runbook](runbook-dev-deploy.md) for poller operation and commit verification. The website uses the [Dash release workflow](../apps/twilight-structure/twilight-dash/cli/docs/releases.md).

### 5.7 Deploy prod

The [production deployment runbook](runbook-prod-deploy.md) covers publishing, preflight, database backup and the traffic switch. Backend recovery after possible exposure requires an operator.

### 5.8 Govern

The [rule policy](code-organization/rule-policy.json) and [kind assignments](code-organization/kinds.json) govern code organization. The wiki linter reads [boundaries](wiki-policy/policy.json), [module identities](wiki-policy/modules.json) and [relationships](wiki-policy/relationships.json).

- **Authority split:** Dash owns the lease authority and runs activation checks; Burokrat judges
  the receipts (ADRs 0048, 0050–0052; [runbook-tool-wiki-activation.md](runbook-tool-wiki-activation.md)).
- **Code organization:** four kinds in one direction (Delivery, Feature service, Resource
  service, Repository) over pure domain; tests on three axes (level by suffix, module by
  location, scenario by `[ID]`); rollout modes observe, ratchet, enforce. Built: the rule model,
  kind rules and inventory; partial: `test-axes`; proposed: ratchet and enforce, the
  coverage ledgers.

### 5.9 Operate

**2026-10-25 follow-up (proposed):** The operational platform registry needs the
[storage lifecycle workflow](../openspec/changes/bound-registry-storage/design.md)
before continuous product adoption. It links publishing, import, deployment,
rollback, backup and retirement through enforced capacity and image protections.
The design exists; runtime safeguards are not yet active. This follow-up does not
change the historical capability states in the snapshot below.

Runbooks: dev deploy, dev observability (runtime, Grafana), prod deploy, heavy-lock owner,
organization DNS, activation, ownership preflight, email delivery, public email policy, Dagger
registry DNS, tool-wiki activation, screen design; host pool operations in
`apps/twilight-structure/twilight-dash/cli/docs/resources.md`. Triage in
[HUMAN_README.md](../HUMAN_README.md). Findings in [docs/findings](findings/README.md).
Observability: pino logs on one schema, Prometheus `/metrics`, OTel counters; alerts
`close-observability-alert-gaps` done; dev observer stack partial (`dev-observability`);
production observability and environment parity proposed.

## 6. Platform and hosts

| Host    | Role                                                                                                                                                  | State                                                      |
| ------- | ----------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------- |
| h1claw  | OpenClaw gateway, operator credentials, SQLite backup puller to Hetzner. Never builds.                                                                | live                                                       |
| h2puni  | Prod blue/green Compose, dev container, registry, Caddy edge, gate and build box, Ansible controller. Kept outside k3s.                               | live; host-pool enrollment proposed (`dash-host-jobs` 6.4) |
| h3mon   | Victoria stack, Grafana, MLflow; k3s observability agent                                                                                              | live                                                       |
| h4claw  | k3s server (embedded etcd), `product` and `ingress` labels; OpenHands; second gate host (`gate_host` role, own heavy lock, tree `~/puni-00-gate-tbf`) | live; gate host since 2026-10-21 (`gate-host-role`)        |
| workers | k3s cluster for agent workloads                                                                                                                       | proposed, no hosts                                         |

Planned platform ([2026-09-15-infra-evolution-plan.md](plans/2026-09-15-infra-evolution-plan.md),
changes `k3s-platform`, `k3s-fleet`, `k3s-wbs-delivery`): Flux stages target,
controllers, storage, policy and secrets are Ready; the platform stage is stalled on a Pending
registry pod and six absent secrets; `deploy-k3s.yml` and the Compose-to-k3s cutover
([cutover-plan.md](infra/cutover-plan.md)) are prepared and never run; Hetzner Terragrunt never
run live; fleet operations (enroll, retire, replace, upgrade, recover, drills) proven on k3d and
QEMU only; OTLP mTLS canary checked in, activation proofs pending. Secrets: SOPS with age per
cluster, directories empty; Compose prod uses host env files. Private companions `puni-fleet`
(Flux app repo) and `puni-pr-00` (website) as nested ignored clones (ADR 0036).

## 7. Shared libraries

| Alias                        | Offers                                                                     | Consumers                                                 |
| ---------------------------- | -------------------------------------------------------------------------- | --------------------------------------------------------- |
| `@shared/validation`         | `parseOrThrow`, `parseSecretsOrThrow` over ArkType                         | every product and tool                                    |
| `@shared/failures`           | one failure-reporting policy that never throws, secret-safe                | the WBS processes and adapters                            |
| `@shared/delivery`           | provider-neutral delivery observations and timing                          | WBS be-01, fe-01, core, domain; `@shared/delivery-github` |
| `@shared/delivery-github`    | the anonymous public GitHub delivery reader                                | WBS be-01                                                 |
| `@shared/test-evidence`      | decoders for Bun JUnit and Playwright reports (diagnostic, not certifying) | Burokrat, dev-sync, git hooks                             |
| `@shared/test-levels`        | the ten-row test-level table                                               | Burokrat, dev-sync                                        |
| `@shared/portability-format` | a fixture proving a portable cross-product dependency                      | website fixture                                           |
| `@ui/core-01`, `@ui/saas-01` | the design system                                                          | WBS fe-01                                                 |
| `@wbs/validation`            | re-export shim of `@shared/validation` plus bun:sqlite fixtures            | WBS apps and libs                                         |
| `@wbs/realtime`              | reconnecting WebSocket scaffold                                            | no literal alias imports found; fe-01 has its own client  |

## 8. Where knowledge lives

Use the [repository index](../LLM_README.md) for runbooks, plans and findings, and the
[context map](../CONTEXT-MAP.md) for terminology. Architecture decisions live in `docs/adr`. Compare
`openspec/specs` with the delta and any verification record in `openspec/changes`.
Older receipts live in `docs/experiment-evidence` and `docs/twilight-structure/evidence`.

## 9. Reconciliation list

Observed while mapping; verify each before acting. Numbered so they can be addressed by id.

1. **Review fully checked changes for spec sync and archive.** Compare each delta with its
   live spec and verify sign-off before archiving. For changes with one open task,
   read the task to identify who can complete it.
2. **`docs/findings/current.md` says rollback is unimplemented**; ADR 0041,
   `restore-applied-migration-set` and the TASK-568 rollback evidence say it works.
3. **`AGENTS.md` describes migration reversal on abort** through the capture file; the prod
   runbook now says recovery after exposure is attended.
   _2026-12-07, resolved:_ the root now routes Compose operators to [attended writer recovery](runbook-prod-deploy.md#backend-writer-barrier-recovery) and Kubernetes operators to its [release contract](../openspec/changes/k3s-wbs-delivery/specs/delivery/spec.md).
4. **Two 2026-09-19 design headers say "nothing here is implemented"**
   (`twilight-burokrat-rules-design.md`, and the code-organization design's status) while the rule
   model, kind rules and inventory are built.
   _dash-host-jobs:_ the rule model now also carries `JOB-CATALOGUE` (built, observe mode, slice
   1); the two headers are still unreconciled.
5. **`HUMAN_README.md` sends readers to `LLM_README.md` for open findings**; they live in
   `docs/findings`. The R5 incident count differs across `config.yaml`, `HUMAN_README.md` and
   `current.md`.
   _resolved:_ #615 (docs sweep, hubs) points `HUMAN_README.md` at `docs/findings` and the R5
   catalogue; only `current.md` states a count (27), citing the catalogue.
6. **`scaffold-tech-setup` is still an active change** for a foundation that landed long
   ago.
7. **No branch protection on `main`**; merges rely on convention and the host gate.
   _resolved:_ #688 and #689 (`enforce-merge-checks`): ruleset 25730010 requires a pull request
   and the `gate` and `pixels` checks since 2026-10-23; the exact-head host gate stays convention.
8. **Infra plan is "draft v2, nothing implemented"** while its k3s changes are a third to two
   thirds built; the hosts' sizes in it are stale.
   _dash-host-jobs:_ dated host facts (h2puni 8 cores, 15.6 GiB, 2026-11-01) live in its design;
   the job catalogue is built (slice 1), the host pool on h2puni and h4claw is proposed.
   _2026-11-03:_ the host-pool code (slices 2–6) is on `main`; enrolling either host (6.4, 6.5)
   is not done.
9. **Compose-era tooling that targets the old `/srv/wbs` host** is still present and partly
   stale: `tool-smoke:smoke` mounts, `tool-secrets` placeholder CLIs, `tool-bootstrap`,
   `tool-compose:render`, `tool-observability-stack` beside h3mon's Victoria stack.
10. **Migrate the validation shim’s consumers before retiring it.** WBS apps and libraries
    import both the main entry point and its test fixtures. The November scan found no literal
    imports of `@wbs/realtime`. The reported coverage directories were local build outputs.
11. **Supervisor wire compatibility.** The host spans blue/green swaps. The [frame tests](../libs/wbs/adapters/solver-supervisor-protocol/src/index.test.ts) exercise the decoder and check each admitted generation against its solver schema.
12. **"Funnel count" is defined twice** in the website glossary.
    _resolved:_ #617 (docs sweep, glossaries) leaves one definition in `docs/website/CONTEXT.md`.
13. **`docs/wiki/README.md` covers only WBS and Twilight**; website, assistant and the design
    system are missing from the wiki entry.
    _resolved:_ #615 (docs sweep, hubs) adds the website, assistant and design-system rows.
14. **`docs/refactoring/tasks.md` was last reconciled 2026-09-13**; 17 items open, adjustable
    boundaries and the LLM wiki still queued.
    _dash-host-jobs:_ its heavy-lock item is marked closed for enrolled hosts and open for
    unenrolled ones; the enrolment that closes it is proposed (slices 2 to 6).
    _2026-11-03:_ unchanged at 17 open; slices 2–6 are built in code, no host is enrolled.
15. **Main's `swarm-rehearsal.boot.db.test.ts` step 3 failed once on the host gate** and passed
    on rerun and locally: a race in that test.
    _resolved:_ #753 (2b0218639): the reviewer is any other worker of the fleet, never the held
    leaf's worker.
16. **Dash's host gate and CI acceptance**, Navigator and Dash npm release, and the
    Twilight control plane are the open ends of the factory; Backlog.md storage and client
    repositories have no code at all.
    _dash-host-jobs:_ the job catalogue and `JOB-CATALOGUE` are built (slice 1); Dash's host
    pool, `ops job …` and the gate hosts' move off the shell lock are proposed.
    _2026-11-03:_ the host pool, `ops job …` and `ops pool …` are built; the move off the shell
    lock waits on enrollment. Dash and Navigator are still unpublished on npm.
17. **Operator-owed steps** cluster in the almost-done changes: real Okta and Google wiring,
    live DNS ownership, platform secrets, the Claude Design sync, `wbs-resources` design sign-off.
18. **Built on assumed decisions:** `wbs-resources` (R1–R8), `wbs-machine-credentials`
    (A9–A20), `wbs-mcp-agent-surface` (M1–M16), `compute-providers` (P1–P14), `wbs-claim-leases`
    and `wbs-organization-limits` (L1–L16) are merged with their "Dany confirms or amends" task
    still unticked (`wbs-shared-occupancy` S1–S12 was confirmed 2026-11-01; its S1 ADR is owed).
    One sign-off pass would close or reopen them together.
19. **Navigator's README says exports v7–v10 and refuses v11**, while `plan-reference.ts`
    accepts 7–11 and `docs/wbs/measures-and-budgets.md` says Navigator reads version 11.
20. **ADR statuses lag the code:** ADR 0056 (UI kits) is still proposed with the kits on `main`;
    ADR 0064 says "implementation deferred" while all three Twilight CLIs run on Optique
    (`twilight-cli-optique`).
21. **`dash-host-jobs` task 1.1 (the catalogue) is unticked** although
    `infra/jobs/catalogue.json`, its README and `JOB-CATALOGUE` are on `main`; the open part is
    `puni-pr-00`'s companion catalogue, which the task does not separate.
