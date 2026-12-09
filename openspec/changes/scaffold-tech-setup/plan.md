# Tech Foundation Scaffold Implementation Plan

The [task tracker](tasks.md) records the bootstrap implementation and the limits of each completed task. The six outstanding tasks cover commissioning and deployment. Their original acceptance steps appear below. Use the [production runbook](/docs/runbook-prod-deploy.md) for current host procedures and [release validation](/docs/runbook-release-validation.md) to select release checks.

The original recipes for tasks 1.1–11.5 are available with `git show 646f8bdd175eeb6d70ae7931bf122c8c55404ec1:openspec/changes/scaffold-tech-setup/plan.md`.

## Task 12.1: Provision Hetzner host

**This is a manual checklist — no code, but tracked.**

- [ ] **Step 1: Create a Hetzner Cloud server** (Debian 12 or Ubuntu 24.04, ≥4 GB RAM).
- [ ] **Step 2: Upload deploy SSH key via Hetzner web UI.**
- [ ] **Step 3: Configure firewall — allow ports 22/80/443, deny all others.**
- [ ] **Step 4: Create DNS A records** for `<app>.<domain>` and `observability.<domain>` pointing at the host.
- [ ] **Step 5: Verify SSH access**: `ssh root@<host> uptime`. Expected: uptime prints.

No commit for this task — record the host IP in a private note and set `DEPLOY_HOST` in your shell profile.

---

## Task 12.2: Run `tool-bootstrap:push`

- [ ] **Step 1: Run the bootstrap**

Run: `bunx nx run tool-bootstrap:push -- --host=$DEPLOY_HOST`
Expected: script completes, `/srv/wbs/*` exists, `bun --version` on remote reports 1.1.34, `docker --version` reports an install.

- [ ] **Step 2: Manual verification**

```bash
ssh root@$DEPLOY_HOST "ls /srv/wbs/ && bun --version && docker --version"
```

Expected: listing includes `releases staging state www bin observability`; versions print.

- [ ] **Step 3: No commit — this is operational.**

---

## Task 12.3: Populate and push secrets

- [ ] **Step 1: Edit `production.env.sops` with real values**

```bash
sops tools/tool-secrets/src/production.env.sops
```

In the editor, replace placeholders with real values (32+ char secrets; generate via `openssl rand -hex 32`).

- [ ] **Step 2: Push**

Run: `bunx nx run tool-secrets:push -- --host=$DEPLOY_HOST --env=production`
Expected: `/srv/wbs/.env` on remote has mode `0600` and contains the merged key list.

- [ ] **Step 3: Verify**

```bash
ssh root@$DEPLOY_HOST "stat -c '%a' /srv/wbs/.env"
# Expected: 600
```

- [ ] **Step 4: Commit the updated sops file** (it's still encrypted)

```bash
git add tools/tool-secrets/src/production.env.sops
git commit -m "chore(secrets): populate production.env.sops with real values"
```

---

## Task 12.4: First full deploy

- [ ] **Step 1: Run the orchestrator with `--all`**

Run: `bunx nx run tool-deploy:deploy -- --all --host=$DEPLOY_HOST`
Expected:

- Dagger publish-be, publish-gw, publish-fe complete (first run takes 2-5 min due to cold BuildKit cache).
- `dist/tools/tool-dagger/release-<sha>-{be,gw,fe}.tar.gz` exists.
- `scp` streams bundles to the remote.
- `ssh <host> bun /srv/wbs/bin/swap.js be,gw,fe` runs the per-tier swap.
- Caddy reloads.
- `/srv/wbs/state/<tier>.last-deployed.json` is written.

Exit code: 0. If any step fails, investigate that step in isolation — the orchestrator prints which command failed.

- [ ] **Step 2: Manual sanity check**

```bash
ssh root@$DEPLOY_HOST "docker ps --format '{{.Names}}'"
```

Expected: `caddy`, `be-01-*`, `gw-01-*`, `grafana`, `loki`, `promtail`, `prometheus`.

- [ ] **Step 3: No explicit commit — this is operational. Celebrate in a dev log note.**

---

## Task 12.5: Smoke tests against the deploy host

- [ ] **Step 1: Run health + ws-ping**

```bash
export REMOTE=$DEPLOY_HOST
bunx nx run tool-smoke:check
```

Expected: health all green; ws-ping both connects succeed.

- [ ] **Step 2: Manually verify Grafana**

Open `https://observability.<your-domain>/` in a browser, log in with the basic-auth credentials (admin + password matching `OBSERVABILITY_BASIC_AUTH_HASH`). Expected: Grafana home; the three seed dashboards visible under "WBS" folder.

- [ ] **Step 3: No commit — operational.**

---

## Task 12.6: Exercise per-tier redeploy paths + alert channel

- [ ] **Step 1: Single-tier be redeploy** (should be WS-impact-free)

Force a meaningless change in `apps/be-01/src/` (e.g., update a comment) and commit; then:

```bash
bunx nx run tool-deploy:deploy -- be --host=$DEPLOY_HOST
```

Expected: only `be-01` containers churn; no `gw_drain_seconds` sample recorded.

- [ ] **Step 2: Single-tier gw redeploy** (drain window visible)

Same pattern for `apps/gw-01`, then:

```bash
bunx nx run tool-deploy:deploy -- gw --host=$DEPLOY_HOST
```

Expected: Grafana panel for `gw_drain_seconds` shows a histogram sample; `gw_active_connections` dips to 0 and recovers.

- [ ] **Step 3: Single-tier fe redeploy** (atomic static swap)

```bash
bunx nx run tool-deploy:deploy -- fe --host=$DEPLOY_HOST
```

Expected: `/srv/wbs/www/` contents swap atomically; no service restart.

- [ ] **Step 4: Trigger the "service down" alert**

```bash
ssh root@$DEPLOY_HOST "docker stop be-01-$(cat /srv/wbs/state/current-color)"
```

Wait 2-5 minutes per alert evaluation cycle. Expected: ntfy push arrives on your subscribed device.

Then:

```bash
ssh root@$DEPLOY_HOST "docker start be-01-$(cat /srv/wbs/state/current-color)"
```

- [ ] **Step 5: Commit the dev-log note** (optional — a short `CHANGELOG.md` entry or `docs/first-deploy-log.md`)

```bash
git add docs/first-deploy-log.md
git commit -m "docs: record first-deploy verification results"
```

---

## Self-Review Checklist (run after all tasks complete)

Before marking the change verified:

1. **Spec coverage** — each capability spec in `specs/` has at least one task (or multiple) implementing it:
   - `monorepo-structure` → Tasks 1.1-1.6, 2.1-2.6
   - `backend-foundation` → Tasks 6.1-6.4, 7.1-7.5
   - `gateway-foundation` → Tasks 8.1-8.6
   - `frontend-foundation` → Tasks 9.1-9.4
   - `shared-libraries` → Tasks 3.1-3.4, 4.1-4.4, 5.1-5.4
   - `deployment-pipeline` → Tasks 10.1, 11.1-11.5, 12.1-12.6
   - `observability-baseline` → Tasks 4.1-4.2 (lib), 10.2 (stack), 12.6 (alert)
   - `secrets-management` → Tasks 10.3, 10.4 (hook), 12.3
   - `test-strategy` → Tasks 3.4, 5.4, 7.5, 9.4 (layered tests proven)
   - `developer-tooling` → Tasks 2.1-2.6, 10.4

2. **Placeholder scan** — grep the plan (and the repo) for:
   - `TBD`, `TODO`, `fill in`, `implement later`, `similar to task N`, `appropriate error handling`, `write tests for the above`
   - Any hit → fix inline before starting work.

3. **Type consistency** — verify method names are stable across tasks:
   - `ReplayBuffer.record` / `ReplayBuffer.since` (not `.add` / `.getAfter`)
   - `SubscriptionTracker.update` / `.snapshot` (not `.put` / `.dump`)
   - `EventSequencer.recordEvent` (not `.push`)
   - `buildApp(opts)` signature matches across `apps/be-01` and `apps/gw-01` tests.

4. **Agent-done signal per task** — every code-writing step ends with the TDD loop:
   - Write failing test → Run to confirm fail → Write impl → Run to confirm pass → Commit.

5. **Commits per task** — one logical commit per Task N.M, message prefix `feat:` / `test:` / `chore:` per conventional-commits (enforced by `tool-git-hooks`).

If any of the four checks above fails, fix inline — do not proceed to archiving the change.

---
