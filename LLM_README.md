# Repository index

Find the product in the [wiki](docs/wiki/README.md). The [platform map](docs/platform-map.md) records workflow coverage. [Twilight Structure](docs/twilight-structure/README.md) covers Dash, Navigator and Burokrat, including their [names and boundaries](docs/twilight-structure/names.md).

## Commands

- Use the workspace scripts in `package.json`. For WBS, start with `bun run dev:setup` and `bun run dev`. Run the browser suite with `bun run e2e`. See [local development](docs/local-dev.md).
- Use `bun run test:smoke` during development and `bun run test:final` for the complete test targets of affected projects. See the [local test guide](docs/local-dev.md#tests--lint--typecheck).
- For WBS calendar-date or repository skill-link checker repairs, use the [scoped Claude launcher](bin/claude-repair.sh).
- Product releases use [release validation](docs/runbook-release-validation.md). For a pinned host check, use the [repository integration procedure](docs/runbook-release-validation.md#repository-integration). See the [operator guide](HUMAN_README.md).
- CI selects checks by [change scope](openspec/changes/change-aware-ci/design.md) and [PR merge base](openspec/changes/ci-pr-merge-base/design.md). See the [CI priorities and rollout](docs/runbook-release-validation.md#ci-test-priorities). Commands and extra gates live in `.github/workflows/ci.yml`. For test levels and scenario evidence, see the [test axes](openspec/changes/test-axes/tasks.md) and [verification record](openspec/changes/test-axes/verify.md).

## Deploy

Choose the [build host](HUMAN_README.md#everyday-work) and the applicable release runbook.

- [Dev deployment and workspace safety](docs/runbook-dev-deploy.md), [production deployment](docs/runbook-prod-deploy.md), [migration compatibility and recovery](docs/runbook-release-validation.md#shared-database-migrations), [Dagger registry DNS](docs/runbook-dagger-engine-registry-dns.md).
- [Heavy-lock ownership](docs/runbook-h2-heavy-lock-owner.md), [parallel gate audit](docs/2026-08-30-agent-loop-audit.md), [Claire's lanes](docs/lanes-are-claire-v1.md).
- [Observability preflight](docs/infra/observability-preflight.md), [runtime](docs/runbook-dev-observability-runtime.md), [Grafana](docs/runbook-dev-observability-grafana.md).
- [Organization DNS](docs/runbook-organization-dns.md), [organization activation](docs/runbook-organization-activation.md), [Tool Wiki activation](docs/runbook-tool-wiki-activation.md).
- Original Compose blue/green designs and rollout plans are under `docs/superpowers/{plans,specs}/2026-08-02-compose-blue-green-*.md`.

## Findings

[Current findings and incident catalogue](docs/findings/README.md#current-findings).

## More

- **WBS** — [UI design system](libs/shared/adapters/ui-core-01/DESIGN.md), [capacity](docs/capacity.md), [measures and budgets](docs/wbs/measures-and-budgets.md), [historical manual UI plan](docs/wbs/testing/README.md), [MCP](apps/wbs/mcp-01/README.md). HTTP contract generation lives in `libs/wbs/domain/contracts/src/http/document-from-shapes.ts`.
- **Scheduler** — [supervisor amendment](openspec/changes/dual-optimized-scheduler/supervisor-amendment.md) and [hosted optimization design](docs/2026-09-08-hosted-optimization-api.md).
- **Twilight** — [Dash](apps/twilight-structure/twilight-dash/cli/README.md), [host resource operations](apps/twilight-structure/twilight-dash/cli/docs/resources.md), [Navigator](apps/twilight-structure/twilight-navigator/cli/README.md), [Burokrat rules design](docs/superpowers/specs/2026-09-19-twilight-burokrat-rules-design.md).
- **Website** — [development and ownership](docs/website/README.md), [private companions](docs/adr/0036-private-companions-are-nested-ignored-clones.md).
- **Shared libraries** — [delivery observations](libs/shared/domain/delivery/README.md), [GitHub delivery adapter](libs/shared/adapters/delivery-github/README.md), `libs/shared/domain/validation` and `libs/shared/domain/failures`.
- **Architecture** — [code organization](docs/superpowers/specs/2026-09-19-code-organization-design.md), [rollout](docs/superpowers/plans/2026-09-19-code-organization-rollout.md), [naming](docs/superpowers/plans/2026-09-19-twilight-rename.md), [package adoption](docs/superpowers/plans/2026-09-17-personal-package-adoption.md). WBS lint policy lives in `apps/wbs/eslint.product.mjs`.
- **Refactoring** — [current queue](docs/refactoring/tasks.md), [original plan](docs/2026-09-02-refactoring-plan.md), [ports and adapters](docs/2026-09-05-ports-and-adapters-plan.md), [Radical Modularity](docs/plans/2026-09-08-agent-scalable-llm-wiki.md), [Tool Wiki precedents](docs/plans/2026-09-13-tool-wiki-precedents-and-extraction.md).
- **Delivery planning** — [Twilight Burokrat and the k3s fleet](docs/superpowers/plans/2026-09-17-twilight-burokrat-and-fleet.md) and [infrastructure proposal](docs/plans/2026-09-15-infra-evolution-plan.md).
- **Agent harness** — `tools/harness-example/src/harness.ts`.
