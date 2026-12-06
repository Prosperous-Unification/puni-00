# Runbook — deploying prod

**Source staging — 2026-11-08:** Registry lifecycle libraries and manual provisioning
sources are retained for future coordinated activation. Supported publish, copy,
Compose and Kubernetes commands keep current-main routing and persisted writer
formats; they do not select managed adapters. Explicit managed helpers
require trusted enrollment. Active Kubernetes controller schema4 is separate from
dormant registry-history schema4. Historical installed receipts below do not establish
current readiness. Managed procedures remain attended future operations; this
source merge performs no installation, adoption or production action. Full native,
provider, storage, backup, isolation, recovery and delivery acceptance stays open.

This runbook covers the Compose-era image-based blue/green deploy on h2puni, unchanged by the
source-run dev work. The Kubernetes release transaction is [WBS deployment on k3s](infra/deployment.md).
Orientation lives in `LLM_README.md`.

## The build host, as provisioned on 2026-08-05

Three things had to exist before any command below could run. All three are in
place; each failed in its own way first.

- **`dagger` v0.21.9** in `/home/puni1/.local/bin`, pinned to the engine's own
  image tag (`registry.dagger.io/engine:v0.21.9`). A CLI newer than the engine
  negotiates a version the engine will not serve. Installed as `puni1` — there is
  **no passwordless sudo** on this host, and none is needed.
- **A build checkout at `/home/puni1/wbs-build`**, cloned over https. It is not
  dev's: `/home/puni1/wbs-dev/src` is `git reset --hard` by every dev deploy, so
  building there races the deploy and loses local state.
- **`h2puni` resolving to itself.** `tool-deploy`'s `DEFAULT_HOST` is the alias
  `h2puni`, and the deploy runs _on_ h2puni, so it ssh's to itself. That alias
  lives in h1claw's config; on h2puni it did not resolve at all, and puni1's own
  key was not in its `authorized_keys`. Both fixed: `~/.ssh/config` maps the
  alias to `127.0.0.1`, and the key was **appended** to the existing two.

Verified end to end on 2026-08-05: images published to the registry, and
`--all --with-migrations` (dry run, no `--execute`) produced a full three-tier
plan against prod's real state.

> Check tooling on h2puni with `ssh h2puni 'bash -lc "command -v node"'`. Volta and Bun are
> on the PATH of a **login** shell only; a bare `ssh h2puni 'command -v node'` reports
> `node` missing when it is installed and working. Same trap this file documents for h1claw
> — it cost an incorrect "no node" claim in the 2026-08-04 docs pass.

```sh
# ON h2puni, once the dagger CLI and a prod checkout (not dev's) exist:
export REGISTRY=registry.infra.bulletpoints.club REGISTRY_USER=wbs REGISTRY_PASS=$(grep ^REGISTRY_PASS= /home/puni1/wbs/.env | cut -d= -f2-)
# Complete the product's Nx dependency scope and deployment checks first:
# docs/runbook-release-validation.md. A full monorepo gate is not required.
# If swap.js / smoke.js changes ship, run the affected remote-script CI leaves and test:ci:rest.
bin/publish-release.sh
bunx nx run tool-remote-scripts:install --execute   # after any swap.js / smoke.js change
bunx nx run tool-deploy:deploy -- --all --execute
```

The repository gate and publisher share `/home/puni1/.cache/wbs-heavy-work.lock`.
The gate queues by default; the publisher refuses with exit75 while another holder
owns it. A full repository gate is not a product release prerequisite. Publishing also
refuses before Dagger starts when available memory is below 8 GiB, combined
`/tmp` + `/dev/shm` use is above 25%, or one-minute load exceeds the online CPU
count. Do not bypass these refusals with the underlying Nx target.

`bin/publish-release.sh` creates or validates `wbs-dagger-engine`: v0.21.9 (the tag is derived from the installed SDK, and `main.test.ts` holds this file to it),
8 GiB memory with no swap expansion, 6 CPUs, 2,048 PIDs, loopback port 8081,
and persistent volume `wbs-dagger-engine`. It stops the engine after success or
failure. A stopped engine after a release is the expected state; do not add an
automatic restart policy.

The env root is `/home/puni1/wbs` (moved 2026-08-04 from `/srv/wbs`). `/srv/wbs` is a stale
rollback copy: its `.env` and `bin/swap.js` are still readable, but reading or editing them
changes nothing.

From an arm64 Mac instead, prepend a tunnel to prod's engine (QEMU otherwise):
`ssh -f -N -L 8081:127.0.0.1:8081 h2puni` and `export _EXPERIMENTAL_DAGGER_RUNNER_HOST=tcp://127.0.0.1:8081`.

Dagger builds `linux/amd64` → self-hosted registry (the only build/deploy contract) → swap starts the
idle colour for gateway/frontend, health-gates, repoints Caddy, drains WS, stops old, runs smoke. Backend swaps stop and prove every managed old writer before candidate startup, then gate migration, health and compatibility before any alias or routing exposure. `--dry-run` is default.
It **refuses** on a dirty tree, a stale `release.json`, or an unbuilt executor bundle — those are the
safety gates, not bugs. `deploy` builds the bundles itself via `dependsOn`.

`swap.js` takes **one tier list per run**, not one tier per invocation:
`bun bin/swap.js be,gw,fe --image-be=… --image-gw=… --image-fe=… --sha=… --execute`. That is what
keeps the deploy lock held across the whole run. The installed `/home/puni1/wbs/bin/swap.js` must
be reinstalled after this change or `assertBundleInstalled` will (correctly) refuse.

`--version`, `--since` and `--skip-build` are **refused** — they were parsed and ignored
until 2026-08-04, so `--version=v1.2.3` read as a rollback and deployed HEAD instead.

**Predecessor step-code backfill.** Current catalogue boot and newly generated `be` swap
plans omit this historical effect. Formerly uncoded steps require explicit SC23
confirmation during guarded catalogue report/apply; current definitions have required
codes. Writer fencing, migration capture/backups, runtime admission and post-stop
vocabulary checks retain their existing responsibilities.

An explicit historical `backfill-step-codes` executor step still runs
`bun run src/backfill-step-codes-cli.ts` in the incoming colour, coding every step an
older release inserted without a code. It requires the predecessor store layout;
it is not a current catalogue inspection or an automatic fallback. If it fails,
the executor retains the candidate and current writes, keeps the outgoing backend
stopped, preserves interruption markers, and does not commit. The error names the manual command,
`docker exec be-01-<colour> bun run src/backfill-step-codes-cli.ts`. That command is idempotent:
run it until it prints `step codes backfilled: <n>`, then follow the backend interruption recovery procedure before another deploy
(`backfillStepCodes` in `libs/wbs/adapters/store-sqlite/src/step-code-backfill.ts`).

**Pre-migration backup.** A `be` swap runs `backup-db` between `stored-vocabularies` and
`migrate`. The incoming container writes a `VACUUM INTO` copy to
`/home/puni1/wbs/data/backups/wbs-pre-<sha>-<stamp>.db`, checks `integrity_check` and a nonempty
migration ledger, and only then renames it into place (`snapshotDatabase` in
`libs/wbs/adapters/store-sqlite/src/backup.ts`). If the backup fails, the swap aborts before
anything is migrated. Nothing deletes old backups; prune them by hand.

## Compose source, check and image verification

Before remote preflight or swap, Compose selects the latest eligible GitHub CI execution on main for the exact source commit. A scheduled or explicitly dispatched p30 run must have passed `gate`, `pixels` and `p30 full evidence`. Earlier full main-push runs qualify through `gate` and `pixels`. A newer eligible run takes precedence even while pending or failed. An affected p20 run cannot qualify for release. The reader rechecks the execution and attempt after reading its job history. An explicitly carried successful check keeps its original attempt, and a newer failed, cancelled, skipped or incomplete check supersedes it.

Every selected release entry is validated and each image's manifest/config bytes are checked by digest. Its application WBS_SHA must equal the deployment source, including frontend. An inherited Bun/Caddy OCI revision is not application provenance. Partial tier publication is supported when every selected tier exists and passes; all selected tiers must pass before the first swap.

Provider reads are anonymous and read-only, with the existing bounded GitHub transport. Unsupported origins, rate limits, incomplete/changed observations, unreadable/malformed release records, wrong labels and corrupt metadata refuse. No tests run again at deployment. The command prints nonsecret verification execution/attempt/check provenance and image/config identities; keep that observation with release.json and the existing gate/build record. It is not a claim about post-swap runtime or complete build reproducibility.

For credentialed registries, reuse PUNI_REGISTRY_AUTH or REGISTRY_USER/REGISTRY_PASS, and explicitly set REGISTRY to their intended registry authority. The comparison preserves the reader's effective scheme and port, so URL-normalized loopback aliases cannot redirect credentials to another local service. Ambiguous/malformed credentials or any selected image naming a different authority refuse before an authenticated request. Redirected metadata is refused. Keep credential values out of command transcripts, git and PRs. Anonymous public registry reads need no credentials.

A default dry-run remains an advisory plan and explicitly reports provenance unverified. It does not run the provider/image acceptance checks or authorize a release. Source merge also does not install host executors: the existing installed-bundle hash refusal remains, as do solver, migration, environment, shared-edge lock, health and smoke prerequisites. A successful source guard does not prove that the old installed launchers or current production images have adopted it.

## First product deploy

These steps apply to the first deploy of the product over the pre-product release `0afc7775`,
whose database should hold only `20260426171432_talented_smiling_tiger`. They cover what the swap
cannot check for itself.

**Environment files.** `startGreen` refuses a swap whose env files lack a key the release
requires or hold a value its loader would reject: a non-integer `PORT`, an unknown `LOG_LEVEL`, a
secret shorter than 32 characters, or a callback off `/api/auth/okta/callback`. It names each key,
file and rule, never a value. Write values bare. A quoted value or one containing ` #` is refused,
because Compose would strip the quotes or the comment. Nothing is written or started before the
check (`assertTierEnvComplete` in `tools/tool-remote-scripts/src/lib/docker.ts`). Each file must
hold:

| File                                  | Keys                                                                                                                                                                                                                                                                                                |
| ------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `/home/puni1/wbs/be-01.env`           | `PORT`, `LOG_LEVEL`, `GW_URL`, `DB_PATH`, `AUTH_MODE=oidc`, `AUTH_METHODS` (`none` until activation), `BROWSER_SESSION_AUTHORITY=enabled\|disabled`, `ORGANIZATION_DEFAULT_MAX_AGENT_PERSONS`, `ORGANIZATION_DEFAULT_MAX_CONCURRENT_CLAIMS`, `ORGANIZATION_DEFAULT_MAX_CAPACITY_UNITS_PER_RESOURCE` |
| `/home/puni1/wbs/gw-01.env`           | `PORT`, `LOG_LEVEL`, `BE_URL`, `AUTH_MODE=oidc`                                                                                                                                                                                                                                                     |
| `/home/puni1/wbs/.env`                | `INTERNAL_AUTH_SECRET`, `JWT_SIGNING_KEY_CURRENT` (at least 32 characters each)                                                                                                                                                                                                                     |
| `/home/puni1/wbs/oidc.env` (mode 600) | `AUTH_ISSUER_DISCOVERY_URL`, `AUTH_CLIENT_ID`, `AUTH_CLIENT_SECRET`, `AUTH_REDIRECT_URI`, `AUTH_AUDIENCE`                                                                                                                                                                                           |

An activated store also needs the three machine grant settings, which the swap preflight does
not require: see [MCP agent surface](#mcp-agent-surface).

`BROWSER_SESSION_AUTHORITY` has no default: `enabled` commits logout, refresh and replacement through the shared durable browser lifecycle and reads the organization cookie; `disabled` keeps the legacy browser routes (see `bootBe01`). Switch deployed backends to `enabled` before fe-01's production bootstrap moves to server sign-out.

The three `ORGANIZATION_DEFAULT_*` keys have no default either: they are the caps every organization without its own `organization_limits` row holds, each an integer from 0 to 1,000,000 (`wbs-organization-limits` L7). The starting values are agents 50, claims 200, capacity units 10,000; `configure.sh` writes those. A `be-01.env` written before them refuses the swap preflight, and be-01 refuses to boot naming the missing key.

The order matters in both directions, because the installed swap bundle checks this file against its own lists:

1. **First** install the new bundle: `bunx nx run tool-remote-scripts:install --execute`. The old bundle's allowlist (`assertTierEnvAllowed`) refuses any key it does not know, so adding the three keys before this blocks every be swap.
2. **Then**, before the first swap to a release carrying `wbs-organization-limits`, add the three lines to `/home/puni1/wbs/be-01.env`. The new bundle's completeness check (`assertTierEnvComplete`) refuses a file without them.

`20261022130000_add_organization_limits` is additive; its `down.sql` refuses while any organization holds its own row.
`20261022130100_widen_organization_audit_organization_limits` is a compatible rebuild of
`organization_audit` that keeps every earlier action; its `down.sql` refuses while any
`organization_limits_changed` row exists.

`AUTH_MODE=local` is refused. The be-01 and gw-01 images set `NODE_ENV=production`, and
`authModeOf` refuses local mode in production. OIDC is the only mode prod can boot. The swap
merges `oidc.env` into be and gw after their app files and before the derived secrets file. It
may hold only the five provider keys. `AUTH_REDIRECT_URI` must be
`https://wbs.bulletpoints.club/api/auth/okta/callback`. With `NODE_ENV=production` the group
prefix is `prod`, so the tenant's post-login Action must emit `prod:wbs:*` groups
(`docs/auth-integration.md`). Password login stays on and password registration off, which are
the release defaults. Choosing the tenant and client is an operator decision.

**The no-prod-release gate.** `bin/assert-no-prod-release.sh /home/puni1/wbs/state` refuses once
any tier is recorded. That is correct in general, and it is why the rename migration is safe to
ship only over a skeleton database. Immediately before running the gate, dump the live ledger
from a read-only open, one name per line
(`SELECT name FROM __drizzle_migrations ORDER BY created_at`). An older dump says nothing about a
deploy that has happened since. Then run:

```sh
bin/assert-no-prod-release.sh /home/puni1/wbs/state --override-with-ledger=<ledger-dump>
```

The override is accepted only when the dump lists exactly
`20260426171432_talented_smiling_tiger`. It never excuses an unreadable state directory or file.
If it refuses, stop: the rename is unsafe, and the expand/contract route in
`openspec/changes/steps-schema-rename/design.md` D2 applies. Keep the accepted output and the
dump with the deploy record.

**Restore and migration evidence.** Backend failures after durable stop intent require the attended recovery procedure below. They never automatically reverse migrations, stop a potentially exposed candidate, restart the older writer, or restore a snapshot. A pre-migration snapshot and capture are evidence. After possible boot exposure, restoring the earlier snapshot would discard candidate writes and is forbidden by the ordinary swap recovery procedure. Preserve current database files and interruption evidence before any recovery decision. Gateway/frontend retain their existing pre-reload cleanup.

Before forward migration, swap captures the complete applied set in an attempt-specific private file under `/home/puni1/wbs/state`, verifies copied bytes, and records capture identity durably. Capture refuses when the incoming image lacks an applied migration or carries changed migration bytes. Ship every applied migration unchanged; never reformat historical migration.sql. An absent, unreadable or changed capture is not authority to reverse the schema. The exact-set down CLI's capture-file, capture-sha256, target, attempt and candidate fields protect capture integrity, but passing those fields does not prove a downgrade preserves post-boot writes. The stopped-writer flow does not execute down or print an authorized down command.

An explicitly authorized disaster recovery must first account for every write since the proposed snapshot, prove all writers stopped, and review schema, captured ledger and fact/replay compatibility for the chosen immutable image. Restoring a snapshot, changing Caddy routing, restarting older containers or clearing interruption markers requires that separate reviewed recovery decision. The `--to=<baseline>` commands below belong to explicit data-removal workflows; they are not swap abort recovery.

**Smoke.** After the swap, smoke also checks the read paths. `/api/auth/me` without a credential
must answer `{"user":null}`, and `/api/work-packages` without one must be 401. For signed-in reads,
put `SMOKE_READ_USER_ID` and `SMOKE_READ_USERNAME` in `/home/puni1/wbs/smoke-read.env`
(mode 600). They must name a dedicated, low-value account that owns nothing anyone needs. Smoke
then mints a one-minute session with the deployed signing key and reads `/api/auth/me` and
`/api/work-packages`. Without the file, those two checks print `SKIPPED`. Failures print the status
and response keys, never the account or work-package values. Writes stay a manual smoke.

The minted session is a password session. It passes only while `AUTH_PASSWORD_LOGIN` is not
`false`: in OIDC mode, a token the OIDC verifier rejects falls through to the password check only
while password sessions are on (`AuthService.authenticate`). With password login off, the
signed-in checks fail with 401. Every signed-in request asks the OIDC verifier first, so an
outage of the provider's discovery or JWKS endpoint shows as 500 on the signed-in checks. That is
not an application fault.

## Fleet credentials

Fleets hold machine credentials their organization issues on the settings page
(`/organization`, "Machine credentials"); the sources and rules are in
[fleet credentials](auth-integration.md#fleet-credentials). There is no host
CLI: an operator never links a credential in the live colour.

**Swap window of the link retirement** (`wbs-machine-credentials` A18, slice 4).
The release that retires the operator links refuses every Auth0 token without
`wbs_groups`: as a Bearer on `/api` (`401 machine_bearer_not_accepted`, naming
`/mcp`; `wbs-mcp-agent-surface` M9), as a browser session cookie (link start
and callback) and as a refreshed access token. It never reads
`external_identity.person_id`. Before swapping to it:

1. An admin issues one API key per fleet agent person on the target
   environment's organization page, and each fleet harness holds its key.
2. Laptop Claude Code authorizes its agent person at the mcp-01 consent page.
3. Each fleet calls through `/mcp` with its key instead of its Auth0
   machine-to-machine token (`/api` refuses both keys and such tokens, M9). An
   outgoing colour with machine credentials already admits the key and still
   honours the links until it stops, so a fleet may switch before the swap and
   must have switched by it.
4. Evidence, on the outgoing colour: the panel shows a recent "last used" for
   every new key. A key with none is a fleet still on its Auth0 token, which the
   swap would cut off.
5. Evidence that browser sessions survive a refresh: sign in on the target
   environment, let the session refresh once, decode the refreshed access token
   and confirm it carries `wbs_groups` (the Auth0 Action must emit it on the
   refresh grant too). Record the result in the change's `verify.md`, never the
   token. Without the claim every session ends at its first refresh.

**No person deletions during the swap window.** The new colour deletes a
person's pinned link rows with the person, unconfirmed, while the outgoing
colour still honours those links; a new fe-01 talking to the outgoing be-01
also shows an empty-looking confirmation for a pinned person. Delete persons
only after the swap commits.

After the swap, confirm every fleet writes, then delete the Auth0
machine-to-machine applications in the Auth0 dashboard. The pinned rows the
links left admit nothing; deleting a person removes theirs. A rollback to the
outgoing release re-admits the links that still exist: rows removed by person
removals on the new colour stay gone, so their fleets need their API keys (or a
re-link on the old release) after a rollback. Delete the Auth0 applications
only once rollback is no longer an option.

**Cleanup once rollback is off the table** (describe, don't automate). Every
row the retired CLI wrote is a machine pair, an Auth0 machine-to-machine
subject `<client id>@clients`, pinned or not. Take a backup, list them first
(`SELECT id, user_id, subject, person_id FROM external_identity WHERE subject
LIKE '%@clients'`), check no human sign-in is among them, then delete exactly
those rows. Rolling back `20261019130100_add_external_identity_person` stays
refused while any row is pinned; its message names the retired CLI, so delete
the pinned rows (`DELETE FROM external_identity WHERE person_id IS NOT NULL`)
after a backup instead.

## MCP agent surface

Machine credentials on `/mcp`, agent pools and mcp-01's limits
(`openspec/changes/wbs-mcp-agent-surface`, design M2, M3, M7, M10, M14). This section covers the
prod settings, their cutover and the audience preflight. The activation-time view of the same
three settings is [step 2c](runbook-organization-activation.md#step-2c-seed-the-machine-grant-settings).

**What prod runs today.** The Compose swap deploys be, gw and fe only (`TIERS` in
`tools/tool-remote-scripts/src/lib/deploy-contract.ts`), and it never routes `/mcp` on prod
(`readMcpExposure` in `swap.ts` answers false outside dev). On Compose prod, then, only be-01's
half applies. No agent can reach a machine grant there until an mcp-01 serves prod's `/mcp`.
The Kubernetes release does run mcp-01; what it needs is under [Kubernetes](#kubernetes).

**Machine credentials have no working surface on Compose prod until `/mcp` is routed.** Since
slice 7 (M9), be-01's `/api` refuses `wbs_mk_` keys and trusted issuers' tokens
(`401 machine_bearer_not_accepted`), and that surface is not replaced until an mcp-01 serves
prod's `/mcp`. Deploying this release to Compose prod therefore cuts off any fleet that still
calls `/api` with a key.

### The three settings

| Setting                                  | Kind                         | Compose prod file                                                      |
| ---------------------------------------- | ---------------------------- | ---------------------------------------------------------------------- |
| `MCP_BE_INTERNAL_SECRET`                 | secret, mcp-01 and be-01     | `/home/puni1/wbs/.env`, derived into be-01's secrets file              |
| `WBS_MACHINE_GRANT_SIGNING_KEY_CURRENT`  | secret, be-01 only (HS256)   | `/home/puni1/wbs/.env`, derived into be-01's secrets file              |
| `WBS_MACHINE_GRANT_SIGNING_KEY_PREVIOUS` | secret, during rotation only | `/home/puni1/wbs/.env`, derived into be-01's secrets file              |
| `WBS_MCP_AUTHORIZATION_SERVER`           | not a secret                 | `/home/puni1/wbs/be-01.env`: `https://wbs.bulletpoints.club/mcp/oauth` |

- **Where the code reads them.** be-01 loads all four in `loadMcpServiceSettings`
  (`apps/wbs/be-01/src/config.ts`). The swap passes the three secrets through be's
  `SECRET_KEYS` and admits the server in `be-01.env` through `APP_ENV_ALLOWED_KEYS`
  (`tools/tool-remote-scripts/src/lib/docker.ts`). A secret written to `be-01.env` is refused
  as outside the tier's allowlist.
- **Generate each secret on its own.** For example, `openssl rand -base64 48`. Each must be at
  least 32 characters with at least 10 distinct ones (`assertServiceSecretStrength`). No two of
  them may be equal, and none may equal `INTERNAL_AUTH_SECRET` (`… and … must differ`). Never
  write a value into a tracked file, a shell history or a deploy record.
- **No `kid` to name.** A grant key's `kid` is derived from the key itself (the first 16
  base64url characters of HMAC-SHA256(key, `wbs-machine-grant-kid`), `importMachineGrantKeys`
  in `apps/wbs/be-01/src/runtime/machine-grant.ts`). `_CURRENT` and `_PREVIOUS` are the only
  two slots.
- **The server is derived, not chosen.** It must equal mcp-01's `<MCP_PUBLIC_URL>/oauth`
  exactly (`canonicalMcpAuthorizationServer` in
  `libs/wbs/domain/contracts/src/mcp-authorization-server.ts`). No trailing slash, no case
  change. The Kubernetes prod overlay's `MCP_PUBLIC_URL` is `https://wbs.bulletpoints.club/mcp`.
- **The swap checks them before migrating.** `assertTierEnvComplete` checks only the
  32-character floor, and only when a key is present. The be swap's `mcp-preflight` step, right
  after `preflight-green` and while the outgoing colour still serves, then runs the candidate
  image's `mcp-service-settings-check-cli.ts` with be-01's own env files on the live store,
  read-only. On an **activated** store it refuses (exit 4) when any of the three is missing or
  would fail boot (weak, equal, `_PREVIOUS needs _CURRENT`), naming each and never a value:
  `the store is activated and be-01 would refuse to boot it: MCP_BE_INTERNAL_SECRET is missing; …`.
  Nothing has stopped yet, so the fix is to seed the files and deploy again. The Kubernetes
  capture Job runs the same CLI, with `wbs-backend-secrets` and the candidate overlay's server,
  before its snapshot. A store before
  activation passes and reports what it lacks; a store the ledger proves has not reached
  `20260927180000_add_organization_activation` reads as `not_migrated`, and a broken marker
  refuses. be-01's own boot refusal stays as the last line.

### Cutover order

1. **Bundle first.** Install the swap bundle that knows these keys
   (`bunx nx run tool-remote-scripts:install --execute`) before you add any of them. An older
   bundle's `assertTierEnvAllowed` refuses `WBS_MCP_AUTHORIZATION_SERVER` in `be-01.env`.
2. **be-01 before mcp-01.** Seed all three for be-01 first, then swap be. be-01 accepts either
   `INTERNAL_AUTH_SECRET` or `MCP_BE_INTERNAL_SECRET` on `/internal/mcp/*`. Grant admission
   accepts only the dedicated secret. Then give mcp-01 the **same** `MCP_BE_INTERNAL_SECRET`.
   mcp-01 sends it alone once it is set (M14). In the other order, mcp-01's grant requests meet
   `401 internal_unauthorized`, and clients see `502 server_error` at the token endpoint.
3. **Before activation.** The activation CLI refuses `--apply` with
   `machine_grant_settings_missing` (exit 8) unless its own environment carries the three
   settings ([step 2c](runbook-organization-activation.md#step-2c-seed-the-machine-grant-settings)).
   Run it with be-01's env files.
4. **Rotating the grant key.** Set `_PREVIOUS` to the old key and `_CURRENT` to a new one, and
   swap be. Keep `_PREVIOUS` for at least 24 h 60 s (`MOST_MACHINE_GRANT_SECONDS`, the longest
   grant), then remove it and swap again. Removing it sooner turns the old grants into
   `unknown_grant_key`. mcp-01 maps that to `401 invalid_token`, so clients re-fetch a token;
   nothing is lost, but every connection reconnects once.
5. **The swap window.** Follow the agent pool rule in
   [team claims swap window](#team-claims-swap-window-and-rollback). While an older be-01 can
   still serve, create no pool with a near `expiresAt`. To stop a pool in the window, revoke it
   rather than let it expire.
6. **Task 3.8 is done.** The consent path refuses a token without `token_use` (no fallback).
   Dev was past one `MCP_ACCESS_TOKEN_TTL` since slice 2 (PR #761, live 2026-10-27), and the
   Compose prod swap routes no `/mcp` and the Kubernetes cutover is not yet authorized, so
   no prod mcp-01 has run: the first one already issues `token_use: consent` and needs no
   wait. This step is a record, not an action.

### Audience preflight

`apps/wbs/be-01/src/trusted-issuer-audience-check-cli.ts` lists every trusted issuer
registration, and every unrevoked `oidc` credential, whose audience is neither
`WBS_MCP_AUTHORIZATION_SERVER` nor under it after a `/` (M2). It opens the database read-only
and writes nothing. Its exit codes:

- 0 when every listed row is named in `WBS_ACCEPT_BREAKING_AUDIENCES` (comma-separated ids; a
  registration's id does not accept its credentials);
- 3 while one is not, naming each on stderr as
  `<n> stored audience(s) break WBS_MCP_AUTHORIZATION_SERVER and are not accepted: …`;
- non-zero, by throwing, on arguments, a missing `DB_PATH` or a non-canonical server.

Since slice 7 (task 1.5 at use), a listed row is refused at use: a workload token verified
against that audience gets `invalid_grant` at mcp-01's token endpoint. A change of
`MCP_PUBLIC_URL` breaks rows the same way. Before deploying, re-register each listed row:

1. Change the identity provider so its tokens carry an audience equal to
   `WBS_MCP_AUTHORIZATION_SERVER` or under it after a `/` (the organization page suggests
   `<audienceRoot>/org/<organization id>`).
2. Delete the registration and register it again with that audience, and re-create its
   credentials. A credential's own narrowing must meet the same rule.

`--accept-breaking=<ids>` (`WBS_ACCEPT_BREAKING_AUDIENCES`) therefore no longer means "breaks
later": it lets the swap proceed while the named rows **stop verifying at once**. Name an id
only for a row whose workload you accept losing until it is re-registered.

**Wired into both deploys.** Both run it with the candidate image, before any migration, and
take the accepted ids from the deploy CLI:

- **Compose:** in the be swap's `mcp-preflight` step, after the settings check, while the
  outgoing colour still serves, so a refusal stops nothing. It runs when the candidate's
  `be-01.env` names `WBS_MCP_AUTHORIZATION_SERVER`; without one it is skipped and logged, because
  the settings check has already refused an activated store without a server.
- **Kubernetes:** in the capture Job, after the settings check and before the snapshot. That is
  after `writes-closed` and `writer-stopped`: schema Jobs are refused while a writer pod runs, so
  the check sits inside the outage window. A refusal there captures nothing, and the
  transaction's rollback restarts the previous release with no schema to undo. The server is the
  **candidate** overlay's `wbs-backend-config` value, rendered by `deploy-k3s` before the
  transaction starts (a candidate overlay without it refuses then, before writes close) and
  passed to the Job as a plain value; the live ConfigMap is not read, because the candidate's
  lands only at `reconcile-desired`, after migration.

```sh
bunx nx run tool-deploy:deploy -- be --execute --accept-breaking=<id,id>        # Compose
bun tools/tool-deploy/src/k8s/deploy-k3s.ts … --accept-breaking <id,id> --apply  # Kubernetes
```

The flag maps one to one onto `WBS_ACCEPT_BREAKING_AUDIENCES`. Ids are distinct, separated by
single commas, from `[A-Za-z0-9._:-]`; the Compose flag is refused without the be tier. Exit 3
refuses the deploy with the CLI's stderr in the failure, which names every unaccepted row, so
running the deploy without the flag is how to list them. The Kubernetes flag is not journaled:
a resumed run that has not captured yet needs it again.

A store the ledger proves has not reached `20261022100000_add_machine_credential` holds no
registration and passes. **A candidate image without either CLI refuses** (Compose: exit 74,
`candidate image lacks src/…`; Kubernetes: the capture Job names the path). Compose has no
escape: swap an image that predates the checks by hand. Kubernetes skips a missing CLI, loudly,
only when the deploy declares an older candidate with `--allow-downgrade` or `--recovers`.

Accepting a row is a decision, not a fix. Record the ids and why with the deploy. Neither path
has run on a host yet; their behaviour is tested in `swap-mcp-preflight.db.test.ts` and
`execute-adapter.test.ts` against the real CLIs.

### Verification after the swap

1. **The swap's own gates.** The health gate and smoke above have passed. `/health`'s
   `bootCommit` reads a git checkout (`readDeployedCommit`), and a prod image has none, so it
   answers null there. It is dev's deploy check and proves nothing on prod.
2. **Discovery and challenge** (once an mcp-01 serves prod):
   `puni dash dev-probe mcp https://wbs.bulletpoints.club --exposure 1` from the reviewed installed
   PUNI package. It requires both protected-resource documents, the authorization
   server metadata listing `client_credentials` and the JWT-bearer grant, and a bare
   `POST /mcp` answering `401` with `Bearer resource_metadata=…`. Missing machine grants mean
   mcp-01 lacks `MCP_BE_INTERNAL_SECRET` or runs in gateway mode (M11).
3. **One token through a throwaway pool.** Run this after the swap commits, never inside the
   window:
   - as an organization admin, create a pool of size 1 in the web app's agent pools panel, and
     save `pool-<id>.keys.json`;
   - run `chmod 600` on it, then
     `twilight-dash pool import <file> --store <scratch dir>`
     (`apps/twilight-structure/twilight-dash/cli/README.md`). The import exchanges the key for
     one token at the authorization server, and refuses naming the OAuth error;
   - revoke the pool with its persons removed
     (`DELETE /api/organization/agent-pools/:id?removePersons=true`, the panel's revoke), so it
     stops counting toward `agent_person_limit`;
   - delete the keys file and the scratch store.

   The pool and its audit rows stay forever (see rollback below), so name it as a smoke pool.

### Rollback

A be rollback is the older image over the newer schema. The pool and machine-token migrations
are additive, and the swap never runs a down. The explicit downs refuse once their data
exists:

- `20261028100000_add_agent_pool`: refused while any `agent_pool` row exists, revoked ones too
  (`agent pools exist: a rollback never forgets which keys a pool issued`);
- `20261028100100_widen_organization_audit_agent_pools`: refused while any
  `agent_pool_created`, `agent_pool_revoked` or `agent_pool_rekeyed` audit row exists
  (`agent pool audit rows exist: …`);
- `20261026130000_widen_organization_audit_machine_tokens`: refused while any machine token
  audit row exists (`machine token audit rows exist: …`).

The audit table is append-only, so after the first pool or the first machine token these downs
can never pass. Only restoring a backup taken before them can, and that is the separate,
reviewed recovery decision under [first product deploy](#first-product-deploy), never a swap
abort. An image older than the pool migrations ignores `agent_pool` and
`machine_credential.agent_pool_id`, so it admits an expired pool's keys (the swap window rule
above).

### Capacity

On h2puni one be-01 carried 120.6 calls a second at 100 agents (verify.md, slice 12). Plan
for about 60 agents per be-01 at 2 calls a second each. Above that, calls queue in be-01 rather
than fail. mcp-01's limits (M10) are per replica, so R replicas admit R times the
organization in-flight fence of 128. be-01's transactional caps are the real fences. The
source address is the `X-Forwarded-For` entry `MCP_TRUSTED_PROXY_HOPS` from the right. Set it
to the number of proxies this repository puts in front of mcp-01. The Kubernetes prod overlay
sets 1, for its Traefik Ingress.

### Kubernetes

The prod and staging overlays are plan-only. They now carry what an activated store needs:

- `deploy/k8s/wbs/base/mcp.yaml` gives mcp-01 `MCP_BE_INTERNAL_SECRET` from
  `wbs/wbs-mcp-secrets` (required). That alone lets a standalone mcp-01 offer machine grants
  and start at credential epoch 1; it gets no `INTERNAL_AUTH_SECRET`, which stays gw-01's
  (M14).
- each overlay's `wbs-backend-config` carries `WBS_MCP_AUTHORIZATION_SERVER`, its
  `MCP_PUBLIC_URL` plus `/oauth` (`mcp-manifest.test.ts` holds them equal).
- the capture Job runs the settings and audience preflights (above), with the candidate
  overlay's server.

`MCP_BE_INTERNAL_SECRET` must hold one value in two Secrets, `wbs-solver/wbs-backend-secrets`
and `wbs/wbs-mcp-secrets`, and the operator provisions both before the first release carrying
this manifest: without the key, the mcp-01 pod stops at `CreateContainerConfigError`. Roll the
backend first, as in step 2.

The preflights run inside the capture Job, after writes close, not in a read-only phase before
it as Compose does: moving them needs a Job kind the single-writer guard admits beside a running
backend, which this change does not add. Their refusal costs an outage and a rollback that
touches no schema. A boot failure after migration for any other reason still takes the
captured-schema rollback, and a table-guarded `down.sql` that refuses there parks the release
in `rollback-failed`, which needs the manual recovery the release journal prints.

## Team claims swap window and rollback

**Swap window.** While the outgoing be-01 still serves beside a green that holds claims and
fleet pins, the outgoing binary does not know either. Its confirmed `deletePerson` of a person
green pinned a credential to fails on the `external_identity.person_id` foreign key, and its
`removeStep` of a step green claimed fails on `claim.step_id`: both answer 500 and write
nothing. An outgoing fe-01 shown a green usage carrying a `claim_released` effect fails that
arm's validator and shows the refusal. Those three fail closed; retry after the swap commits.
One does not: the outgoing be-01's confirmed `deletePerson` of a person who holds claims but
has no pinned credential succeeds, and the `claim.person_id` cascade takes those claims (and
every claim delegated under them) with no `in_use` refusal naming them and no revision moved
on their work items. Rule: no person deletions during the swap window.

Claim occupancy (`20261020130000_add_claim_occupancy`) is lost the same silent way, never
overcommitted by WBS's own check: an outgoing-colour claim writes no `claim_occupancy` row, so
its leaf holds nothing and every later claim on that leaf copies the empty vector until all of
them are released; an outgoing-colour redo of a claim, or undo of a release, re-adds the claims
without their rows. Rule: no claim redo, and no release undo, from the outgoing colour during
the swap window. After a rollback to the older image the table stays but nothing reads or
writes it: claims made or put back there hold nothing and check no capacity, and a release
there drops its rows by cascade. `migrate-down-cli.ts` below this migration refuses while any
row exists; release the claims that hold units first, and the occupancy is gone with them.

Plan documents (`wbs-resources`, version 10) cross the window one way only. A file green
exports is version 10; the outgoing be-01 knows versions 1 to 9 and refuses it loudly at
`POST /api/projects/import` with 400 `unsupported_version` at `document.version`, importing
nothing. A version 9 file the outgoing colour exports imports into green, carrying no
resources, capacities or demands. Rule: during the swap window, import a green export only
into green; after a rollback, re-export from the older image rather than importing a v10 file.

Agent pools (`20261028100000_add_agent_pool`) have one silent gap in the window: the outgoing
be-01 reads machine credentials without the pool, so it admits an expired pool's keys until the
swap commits. Rule: create no pool with a near `expiresAt`, and revoke (rather than let expire)
a pool that must stop during the swap window.

**Rollback.** `migrate-down-cli.ts --to=<the migration before 20261019120000_add_claim>`
runs each down in its own transaction, newest first: it reverses the two binding migrations
(`20261019130100_add_external_identity_person`, `20261019130000_add_person_account`, each
refusing while a credential is pinned or a person is bound) and only then refuses on
`add_claim` while any claim exists. A refused run therefore leaves the bindings already
removed; release every claim first, then rerun.

## Table-guarded rollbacks

Five features share one rollback shape: their down migration refuses while the feature's table
holds rows, and a container-local CLI saves, removes and later restores those rows losslessly.
The table names each feature's migration, CLI, save file and refusal; the rules after it carry
what differs.

| Feature                                                                                    | Migration                                   | CLI (`src/…`)                            | Save file                                  | Down refusal                                           | Code-rollback guard                           |
| ------------------------------------------------------------------------------------------ | ------------------------------------------- | ---------------------------------------- | ------------------------------------------ | ------------------------------------------------------ | --------------------------------------------- |
| <a id="typed-dependency-rollback"></a>Typed dependency                                     | `20260927213000_add_typed_dependency`       | `typed-dependency-rollback-cli.ts`       | `/data/typed-dependency-<date>.json`       | `CHECK constraint failed: typed dependencies exist: …` | `relationship-types-cli.ts`                   |
| <a id="work-item-status-facts-rollback"></a>Work item status facts                         | `20260928200000_add_work_item_status_facts` | `work-item-status-facts-rollback-cli.ts` | `/data/work-item-status-facts-<date>.json` | `CHECK constraint failed: work item holds exist: …`    | `readiness-kinds-cli.ts`, `hold-kinds-cli.ts` |
| <a id="space-rollback"></a>Space                                                           | `20260929100000_add_spaces`                 | `space-rollback-cli.ts`                  | `/data/spaces-<date>.json`                 | `CHECK constraint failed: spaces exist: …`             | none needed                                   |
| <a id="project-rank-rollback"></a><a id="work-package-rank-rollback"></a>Work package rank | `20260929180000_add_project_rank`           | `work-package-rank-rollback-cli.ts`      | `/data/work-package-ranks-<date>.json`     | `CHECK constraint failed: project ranks exist: …`      | none needed                                   |
| <a id="step-node-attempt-rollback"></a>Step node attempt                                   | `20261012120000_add_step_node_attempts`     | `step-node-attempt-rollback-cli.ts`      | `/data/step-node-attempts-<date>.json`     | `CHECK constraint failed: step node attempts exist: …` | `attempt-outcomes-cli.ts`                     |

**Code rollback.** Where the table names a guard CLI, the `be` swap's `stored-vocabularies` step
compares the values the incoming binary reads through that CLI with the values stored, before
migration and again after stopping the outgoing colour. An older image without the CLI reads
none, so any stored value refuses it and the error lists each value and its count. Redeploy a
release that reads them, or save and remove the rows with the commands below and rerun the
deploy. Where the guard is "none needed", the older image has no routes for the feature and its
tables are inert to it.

**Schema rollback.** Rolling back past the migration refuses while its table holds rows: the
older release cannot read them, and `down.sql` will not drop them silently. Run the procedure
inside the incoming container after its writers have stopped, with the same `DB_PATH`, replacing
`<cli>` and `<file>` with the table's values. Save, then copy the file off the host and keep it
secure:

```sh
docker exec be-01-<colour> bun run src/<cli> save <file>
```

Remove only after the save is secure. Remove refuses unless the saved rows match the table
exactly, every column included:

```sh
docker exec be-01-<colour> bun run src/<cli> remove <file>
docker exec be-01-<colour> bun run src/migrate-down-cli.ts --to=<baseline>
```

After a later forward migration or redeploy, restore. Restore refuses the whole set when a row
no longer fits, for the reasons listed per feature below:

```sh
docker exec be-01-<colour> bun run src/<cli> restore <file>
```

### Per-feature rules

- **Typed dependency.** The table is `typed_dependency`. The guard compares the incoming binary's supported types with the shared
  database before migration, then again after migration and health while the outgoing colour
  remains stopped, before shared-alias/routing admission. Candidate boot is already possible
  write exposure. An older image without `relationship-types-cli.ts` is treated as FS-only. A
  pre-boot compatibility failure leaves the candidate unstarted and the older writer stopped with
  interruption state retained. A post-boot failure retains the possibly exposed candidate and
  current writes, keeps the older writer stopped, preserves interruption state, and does not
  commit. Redeploy a release that understands those types, or stop all typed-dependency writers
  and use a compatible container to `save` and `remove` the rows, then rerun the code deploy; no schema rollback is needed for this case. After deploying a
  compatible reader again, `restore` them. Restore refuses if any endpoint no longer fits its
  project or work-item shape.
- **Typed dependency, known and deliberate: a reader-only release refuses SS/FF loudly.**
  Releases built after round 25 (#181 Fast, #182 solver) but before the SS/FF writes and UI
  (#183, #190) report `["FS","SS","FF"]` from `relationship-types-cli.ts`, so the swap guard admits
  them over a database that holds SS/FF rows. Fast and the solver schedule those rows correctly,
  but two readers in that release still accept only FS: the plan export
  (`plan-document.resource.ts`) throws `unknown typed dependency type SS`, so
  `GET /api/projects/:id/export` returns 500 for that project; the fe chart
  (`plan-chart-input.ts`) throws `GanttDataError: unsupported chart dependency SS`, so the chart
  shows its fault boundary for that project. Projects without SS/FF rows are unaffected. This is
  "refuse loudly" rather than a silent FS reading, so it stays. To fix it, roll forward to a
  release that includes #190. If the older release must serve those projects, `save` and `remove`
  the typed rows.
- **Work item status facts.** The guard compares the readinesses and hold kinds stored in
  `work_item`. An older image would schedule held work as if nothing were held, or give a ready
  leaf a child the status read then refuses (ADR 0032). Only holds guard the down migration;
  readiness is dropped without a guard, as fact dates are. Restore refuses if a saved work item is
  gone or has become a parent.
- **Space.** The v2 archive captures Space headers and ordered Project assignments on
  the Project-membership schema. Use a fresh filename for `save`. The command creates a
  private file and refuses to overwrite an existing path. Remove checks the complete
  current header and assignment set again, including changes made after the archive.
  A Space with Step bindings, person or team engagements, Space settings or calendar
  markers requires a verified full SQLite snapshot. Current catalogue save and removal
  show the count and first 200 protected Step pairs if detaching the Projects would
  strand them. Restore refuses unknown owners or authors, conflicting names or
  memberships, and dangling state that the archive cannot attribute. The guarded
  Project-membership migration reversal still requires its verified window snapshot.

- **Project rank.** Dropping `project_rank` would lose every organization's project order. Restore
  refuses, naming the project, when a saved project is no longer owned by its organization or an
  author is no longer a user.
- **Step node attempt.** The guard compares attempt outcomes stored in `step_node_attempt`; any
  ended attempt refuses an older image, and a database with no attempts, or only running ones,
  passes. The down refusal leaves the table and its ledger row in place; `<baseline>` is the
  migration below it. The project timezone is dropped without a guard: it is a planner's setting,
  lost as readiness is. `save` refuses on a database the attempts migration never reached. The
  save file (format version 2) holds every attempt and every node's issued-number mark
  (`step_node_attempt_issued`), which `down.sql` drops without a guard; the CLI prints both
  counts, e.g. `step node attempts saved: 3, marks: 2`. `remove` refuses unless the saved attempts
  and marks equal both tables column for column, then deletes both. Restore brings back numbers
  and marks, so no node issues a removed number again; it refuses the whole set if a saved
  attempt's work item is gone or has become a parent, a saved mark's work item is gone, or a saved
  step is gone, and it refuses a version-1 file.

## Measure fact rollback

**The pre-deploy database backup is the rollback** (`wbs-measure-budgets` D72). Once any of
these exists, `down.sql` refuses: a fact in a defined measure, a three-point trio, a priced fact
or trio, or a stated budget (or a budget factor other than 1). The older image then fails the whole
project's plan read with `invalid metric` once one fact sits in a defined measure (its tree read
lists every measure row), and silently loses three-point trios and
ignores budgets and bases, as the sections below detail. Clearing those rows by hand to reopen
`down.sql` discards the figures for good. With no users yet (Dany, 2026-10-24), restore the
backup taken before the deploy instead; the hand-clearing paths below remain for a rollback
that must keep every other write made since the deploy.

`20261023150000_key_step_measure` (`wbs-measure-budgets` slice 2) keys `step_measure` rows by
measure definition. A fact in a defined measure (`cost`, or one an organization defined) has no
legacy `metric` and no save/remove CLI. Backend swaps stop the old writer before migrating, so
blue and green never serve the new schema together; the exposure is recovery only. While such a
fact exists, an attended restart of the older image answers 500 on every work item holding one
(its targeted read refuses a row with no metric), and `down.sql` refuses with `facts on defined
measures exist`. Both exits stay closed until those rows are cleared by hand: record every
`step_measure` row whose `metric` is NULL, remove each with `clearMeasure` (or by SQL), then run
`migrate-down-cli.ts --to=20261023140000_add_measure`. Tokens and hours facts keep their legacy
names and need nothing.

### Measure estimate rollback

`20261023160000_add_measure_estimate` (slice 3) adds `measure_estimate`. Single-point `tokens`
trios mirror the legacy `token_estimate` rows through triggers, so the older image keeps reading
and writing its token estimates. Three-point trios and trios in other measures have no legacy
row: `down.sql` refuses with `measure estimates the legacy token estimate cannot hold exist`
until each is cleared with `clearMeasureEstimate` (allowed even on a definition patched to
`threePoint: false`) or by SQL, then `migrate-down-cli.ts --to=20261023150000_key_step_measure`.

An attended restart of the older image without `down.sql` keeps the table and its triggers but
loses three-point trios in these ways, with no error:

- its undo of a `setMeasure token_estimate` written over a three-point trio runs `clear_measure`
  and takes the trio with the legacy row;
- its delete, undo and first-child hand-down carry only legacy rows, so a three-point trio is
  cascaded away on delete, not put back on undo, and left behind on the parent at a hand-down;
- its step removal does not delete `measure_estimate` rows, so removing a step that holds a
  three-point trio fails on the `measure_estimate.step_id` foreign key (500).

Clear or record three-point trios before such a restart.

### Budget rollback

`20261023170000_add_work_item_budget` (slice 4) adds `work_item_budget`, `project.budget_factor`
and the money basis columns `currency` and `rate_card_digest` on `step_measure` and
`measure_estimate`. The older image reads none of them: an attended restart of it ignores
budgets and bases (its writes leave a fact or trio unpriced, which reads as a basis of its own
afterwards); no older-image restart over this schema was exercised. `down.sql` refuses with `budgets, budget factors or priced
figures exist` until every stated budget is cleared with `clearBudget`, every project's factor
is patched back to `budgetFactor: 1`, and every priced fact or trio is cleared with
`clearMeasure` or `clearMeasureEstimate` (or by SQL); then run
`migrate-down-cli.ts --to=20261023160000_add_measure_estimate`.

Deploy slices 2–4 of `wbs-measure-budgets` together, in one swap: the migrations
`20261023150000_key_step_measure`, `20261023160000_add_measure_estimate` and
`20261023170000_add_work_item_budget` then land at once, and no release ever writes facts or
trios in money measures without a rate card, which would read as a basis of their own beside
every priced figure and split those sums (design D44).

### Access grants rollback

`20261102120000_add_access_grants` (`wbs-permissions` slice 1) adds `access_role`,
`access_role_permission`, `access_group`, `access_group_member` and `access_grant`, seeds the
nine built-in roles (`reaches_restricted` set for `org-admin` and `org-super-admin` only) and
backfills one grant per membership, one `package-manager` grant per organization-owned project
whose owner is a current member, and capped copies for live credentials bound to a member. No
release reads them yet; `organization_membership.role` stays the authority. It is the newest
folder, so it reverses first; the folders before it reverse in their own order after it (the
host job projection, the directory capacity pair of "Directory capacity" below, then agent
pools and machine tokens). `down.sql` refuses under
the named guard for each of: a grant whose origin is not `backfill`, an access group, a custom
role, and a permission row of any role but a built-in. Record and delete each, then run
`migrate-down-cli.ts --to=20261101120000_add_host_job_projection` to reverse it alone;
backfilled grants and the built-ins are dropped without a refusal, because the migration
recreates them.

### Plan documents and saved plans after measures

Slice 7 adds no migration. A plan holding a fact in a defined measure, a three-point trio, a
stated budget or a budget factor other than 1 exports as plan document version 11; every other
plan still exports version 10 (design D63). The older image refuses a version-11 file with
`400 unsupported_version`, so after a rollback re-export such a plan from the older image (it
leaves the measures out) or clear them first. Saved plans written by this release carry plan
input schema 9 (design D66); the older image answers `501 unsupported_body_version` when it
reads or compares one, and reads its own schema-8 saves as before. Nothing rewrites stored
bodies, so rolling forward again reads both.

### mcp-01 boot memory

mcp-01 compiles every HTTP shape at boot inside a 512 Mi pod. Refusal codes join the
enumerated lists rather than adding union arms (design D47), and
`libs/wbs/domain/contracts/src/http/contracts-boot-memory.test.ts` bounds the cost of loading
every shape; run it before shipping a change to the contracts and record its printed figure.

## Directory capacity (`wbs-shared-occupancy`)

`20261101100000_widen_organization_audit_directory_capacity` rebuilds `organization_audit` to
admit `directory_capacity_changed` on subject kind `resource`, and
`20261101100100_add_resource_directory_capacity` adds `resource_directory_capacity`. Both are
additive for the outgoing release, which never reads the table: while both colours run, the
old one checks claims per project only.

**State directory capacities only after the swap has completed** and the old colour is
stopped. A capacity stated mid-swap binds only the new colour's claims; the old colour can
still admit a claim past it, and the promise converges only once it stops.

**Rollback.** `resource_directory_capacity`'s `down.sql` refuses with `directory capacities
are stated` until an organization admin clears each one with `setDirectoryCapacity` and
`units: null`. The audit widening's `down.sql` then refuses with `directory capacity audit
rows exist` whenever any capacity was ever written: the audit is append-only and a rollback
never discards it. Complete the rollback to just above the widening, keeping the wider
vocabulary (no release reads those rows outside tests):

```sh
docker exec be-01-<colour> bun run src/migrate-down-cli.ts --to=20261101100000_widen_organization_audit_directory_capacity
```

A rollback below `20261101100000` is not possible once a row exists; report it, do not delete
audit rows.

## Shared people restore approvals

The approval preparation endpoint is available at
`POST /api/organization/shared-people/restore-approvals`. A personally authenticated current member
holding `organization.manage_security` submits `{operationId, backupDigest}` in their active organization. `backupDigest` is the lowercase
SHA-256 of the canonical shared-people backup, printed offline with:

```sh
bun run apps/wbs/be-01/src/shared-people-rollback-cli.ts digest <backup-file>
```

This command needs no `DB_PATH` and opens no database. It strictly validates the declared v1 or v2
backup and canonicalizes field/array ordering before hashing; whitespace and presentation order
do not change the digest. Published v1 retains `projectId` and its original digest. New saves emit
v2 with `workPackageId`; the same logical facts in v2 have a different digest and need a fresh
operation and approvals. Historical operation, approval, receipt and consumption rows are never
retargeted. Keep the original versioned backup unchanged after approval; the host reads it once
and retains it through fencing and diagnostics. The installed host owner fences containers
and installs audited receipt/consumption recovery, while shared physical acceptance and activation
remain open in tasks 10.3b–10.4. Preparing approval does not activate shared capacity or permit
this release to restore a shared backup.

The server supplies the actor and organization from the request identity. Delegations cannot
approve; neither `actorId` nor `organizationId` is accepted in the body. A retry by the same
current super-admin for the same operation/digest returns the existing approval. A changed digest
or approving person returns `409 restore_approval_conflict`; use a fresh operation ID for a new
restore intent. Keep returned approval IDs for the consuming restore step. Approval evidence is
retained, and migration rollback refuses once any operation, approval or completion exists.
A completed operation cannot gain approvals for another organization. An identical existing
approval retry still requires the same current personally authenticated super-admin.

## Shared people rollback

The intermediate storage release encodes isolated and shared modes but supports only isolated
runtime operation. The swap reads actual stored encodings and refuses an isolated-only incoming
release while any organization is shared, before migration and again after the outgoing color
stops. A missing old-schema column means isolated; missing tables or malformed state refuse.

Every switch through `PATCH /api/organization` is recorded in `shared_people_audit`
(`20261011200000_add_shared_people_audit`), and a rollback never discards audit evidence, as with
`organization_audit`. While this release supports only isolated people the route refuses a switch
to shared (`409 capacity_mode_unsupported`) and a switch to the mode an organization already has
records nothing, so the table stays empty. Check it before choosing a path:

```sh
docker exec be-01-<colour> bun -e "import { Database } from 'bun:sqlite'; const db = new Database(process.env.DB_PATH, { readonly: true }); console.log(db.query('SELECT COUNT(*) AS switches FROM shared_people_audit').get())"
```

Once any switch is recorded the schema rollback is closed: rolling back past the audit migration
refuses with `CHECK constraint failed: shared people switches are recorded: …`, and
`shared-people-rollback-cli.ts remove` refuses with the same reason before changing anything. What
remains is to switch every shared organization back to isolated through the route as one of its
super-admins (each switch is audited and tells every project; each project's own dates return).
There is no operator CLI or maintenance identity for this: the switch is an organization act, so
it must be made by a super-admin of that organization signed in in person (a delegated session is
refused). The last-super-admin guard keeps a super-admin membership row in every organization, but
that row is not proof of a person who can still sign in. If one can, they switch the organization
back themselves from the organization page's Shared people panel (`PATCH /api/organization
{"sharedPeople": false}`); promoting an operator instead needs that same super-admin, so it is
never a shortcut. If no super-admin can sign in, recovery starts by restoring one super-admin's
sign-in; WBS has no operator path around it. Then roll back code
only: with no organization shared, the swap's capacity-modes guard admits an
older image, and the extra column and table are inert to it.

**After `20261110100000_rename_project_to_work_package`, schema rollback requires the verified
window database snapshot.** The historical downgrade commands below apply only to a pre-rename
prefix; migration111 refuses them even after all modes/ranks are cleared. Never clear recovery
state to force that closed downgrade. Current save/remove/restore tools still validate both
backup generations and operate on current work-package storage under their existing guards.
Standalone rank files admit only historical `project-rank-save`/1 with `projectId`, or current
`work-package-rank-save`/2 with `workPackageId`; the unshipped current-name/1 pair is refused.
The old migration name and its `project ranks exist` diagnostic remain immutable.

The historical procedure below applies only while no capacity-mode switch, restore operation or restore
approval is recorded. Check `shared_people_audit`, `shared_people_restore_operation` and
`shared_people_restore_approval` before preparing a schema rollback. Any row closes that rollback;
`shared-people-rollback-cli.ts remove` refuses inside its immediate transaction before changing
modes, ranks or organization audit fields. Restore evidence remains durable even when every
organization is isolated and no switch audit exists. Do not remove evidence to force a downgrade.
The new column's down migration also refuses while any shared organization **or any project rank** exists. Use the combined recovery procedure instead of removing ranks alone. It preserves all
organization identities and semantic modes, including isolated, and every rank field:

```sh
docker exec be-01-<colour> bun run src/shared-people-rollback-cli.ts save /data/shared-people-<date>.json
```

Save holds one dedicated read-only snapshot and exclusively creates a private file. Choose a new
path when a file already exists; existing recovery bytes are never overwritten. Secure the backup
before removing state. Remove compares the complete saved state with the database under one
immediate transaction, so any intervening mode, organization identity or rank change refuses:

```sh
docker exec be-01-<colour> bun run src/shared-people-rollback-cli.ts remove /data/shared-people-<date>.json
docker exec be-01-<colour> bun run src/migrate-down-cli.ts --to=<baseline>
```

After forwarding the migration again, the legacy container-local restore accepts isolated
backups only. It always refuses shared backups, including in a later shared-capable release;
shared recovery must consume approvals through the host owner. This release remains isolated-only. Restore
requires every saved organization still exists, all current modes isolated, no current ranks, and
valid rank ownership and authors. Additional isolated organizations remain untouched; additional
shared organizations refuse. Isolated ranks restore atomically:

```sh
docker exec be-01-<colour> bun run src/shared-people-rollback-cli.ts restore /data/shared-people-<date>.json
```

### Host recovery preflight

Build this release's host recovery artifact with `bunx nx run wbs-be-01:build-host-restore`
(the normal `wbs-be-01:build` also builds it). Copy
`dist/apps/wbs/be-01-host/shared-people-host-restore.js` to
`/home/puni1/wbs/bin/shared-people-host-restore.js` on h2puni. It runs with the pinned Bun 1.4.4
and Docker; no checkout or node_modules is needed at the recovery location. Stop every container with a writable mount over the production database
before invoking it. Both `be-01-blue` and `be-01-green` must be stopped, exist and identify the same
`/home/puni1/wbs/data/wbs.db` through their configured DB_PATH and mounts. The operator needs
permission to inspect every mounted host source; absent, unreadable or ambiguous facts refuse. Running containers with writable directory mounts on the database filesystem also refuse: those directories can contain hardlinks to the database. Distinct-device mounts can be excluded by physical device comparison. Plan an attended maintenance window for these containers and for unreadable mount sources.

```sh
bun /home/puni1/wbs/bin/shared-people-host-restore.js /home/puni1/wbs/data/shared-people-<date>.json
```

This process takes `/home/puni1/wbs/state/deploy.lock` itself and holds that exact flock through
one backup read, full Docker inventory inspection, binding checks and the restore transaction.
The installed audited owner retains that backup and one writer connection through completion. Do not wrap a detached writer with a separate locking process. A killed
owner releases the flock and SQLite rolls its uncommitted transaction back. The owner never
starts containers or changes runtime capability.

An offline digest can be supplied to the personal approval endpoint before the attended restore.
For shared backups this release diagnoses operation/approval references read-only and refuses
before opening the writer. For an isolated backup, supplying these references requests audited
rank recovery and consumes the approvals on success:

```sh
bun /home/puni1/wbs/bin/shared-people-host-restore.js /home/puni1/wbs/data/shared-people-<date>.json \
  --operation=<operation-id> --approval=<approval-id> --approval=<another-approval-id>
```

These IDs identify stored bindings; they assert no actor or session authority. The owner requires
exactly one stored approval per organization with saved ranks or saved shared mode, bound to the
original canonical digest, and rechecks each recorded person's current super-admin membership
in that organization on the immediate SQLite writer. All current organizations must be isolated
and current ranks empty; saved organizations must still exist. Extra isolated organizations survive.

One transaction restores historical ranks, changes saved shared modes in a compatible release,
and writes receipt plus approval consumption. Only actual isolated-to-shared changes gain an
audit and durable null-cause events for every owned project, including unranked projects.
Isolated rank-only recovery records receipt/consumption without mode audits or events. Any failure
rolls the entire unit back. Keep the returned receipt and exact approval IDs. An identical retry,
including after process restart or later edits, returns the original receipt/counts without replay;
a changed backup digest or approval set refuses. Never reuse a completed operation for new intent.

Before transporting the artifact, run `bunx nx run wbs-be-01:test:host-restore`. This uncached
Linux rehearsal requires Docker and the pinned `oven/bun:1.4.4` image digest
`sha256:1d22548f177f4ff38e0c15baa3c2c46c6c2060ba2d1bc573bb4720b407548f1d`; fetch that image
explicitly if absent. Missing Docker, Bun or the image fails the target. The rehearsal mounts only
a disposable scratch fixture at the fixed host paths, runs the unchanged bundle without network,
checkout, dependencies or Docker socket, and uses a test-owned inventory executable. It proves
approved isolated rank recovery, durable receipt retry, shared refusal before a writer, and
flock/colour/database identity fencing. This does not establish live-host exclusion.

`SUPPORTED_CAPACITY_MODES` remains `['isolated']`: installed transaction tests do not authorize
shared physical recovery. Shared physical acceptance, attended exclusion and activation remain
open in 10.3b/10.4. The existing isolated container-local save/remove/restore commands remain
available. The recorded h2 inspection has six additional running containers on the database
filesystem and six unreadable mount sources, plus disagreeing blue/green database identity;
these remain attended-operation blockers (see the change's verify.md). No production containers
have been stopped or changed by this checkpoint.

## Estimate unit rollback

An older image understands only workday estimates. The swap refuses it while any step
stores `minutes` or command history binds estimates to minutes, including undo and redo
entries whose steps were removed or changed to workdays. The estimate unit migration’s
`down.sql` refuses the same state.
Stop writers before saving and removing minute estimates, and keep the save file until
restoration is verified:

```sh
DB_PATH=/data/wbs.db bun run src/estimate-unit-rollback-cli.ts save /data/estimate-units.json
DB_PATH=/data/wbs.db bun run src/estimate-unit-rollback-cli.ts remove /data/estimate-units.json
```

`remove` refuses a save that no longer matches the stored minute steps and estimates.
It also refuses any minute-bound command history, preserving whole entries unchanged.
Journal recovery is not supported: keep the compatible release until that history has
expired through the normal retention policy. Never strip unit bindings or relabel history.
It deletes their estimate rows before changing their units to `workdays`; it never reads
minute trios as days. Deploy the older release or reverse the migration after removal.
To restore, apply the forward migration on a compatible release and then run:

```sh
DB_PATH=/data/wbs.db bun run src/estimate-unit-rollback-cli.ts restore /data/estimate-units.json
```

Restoration writes the saved units and estimate columns verbatim, in one transaction,
and refuses missing steps, new estimates on those steps, or a malformed save. Saved minute
trios must be finite, ordered whole minutes within the unit maximum, validated before writes.

## Step blockage rollback

Migration `20261014140000_add_step_blockage_activation` initializes a constrained
singleton writer admission marker to `DISABLED`. Restart preserves that state.
Direct facts remain readable and exportable, but insert, update and delete,
including nonempty document v9 import and blockage-aware undo or redo, refuse
`step_blockage_inactive`. Empty import remains usable. Boot and readiness require
valid marker state, the admission migration and all three exact writer triggers.
The image-local receipt boundary is described under [Step blockage writer activation](#step-blockage-writer-activation); activation remains an attended host operation.

The admission migration's `down.sql` refuses retained facts and relevant nested
forward/inverse journal history or `moveProgress` preconditions, including empty
snapshots. It retains its schema and ledger on refusal. The lossless recovery
file protocol below is preserved, but `remove` and `restore` also reach writer
admission and refuse on a disabled database. Operational removal or restoration
on that database is blocked until stopped-writer recovery integration is available;
do not bypass the marker or drop its triggers. `save` remains a readable capture.
The commands below describe the existing recovery protocol for databases whose
writer admission already permits those writes; they do not enable a disabled
marker or dispose of retained journal history.

Direct blockage is a sparse audited fact on a leaf step node (ADR 0053). The swap
compares `step-blockage-kinds-cli.ts` with the stored fact inventory before migration
and again after the outgoing colour stops. A release without that CLI understands
no direct blockage; it may serve an empty inventory, but any retained blockage
refuses the swap and names the lossless recovery procedure below. Missing or
unreadable source/database state refuses the check.

The swap also checks the incoming image's replay capabilities against both
`payload.forward` and `inverse`, walking nested batches, and the stored preconditions.
`replace_blockage` requires its command capability. `move.expectedProgress` and
`Preconditions.moveProgress` require `move_progress_v1`, including empty snapshots;
the capability is counted once per journal entry, independently of live facts.
Subtree commands carrying own `deletionState` metadata require `delete_state_v1`
in either nested journal direction, including empty collections. A deletion parent
progress snapshot also retains the cumulative `move_progress_v1` requirement.
An empty blockage table does not make older code safe while a stored undo or redo
still names the new command. The fact rollback CLI does not remove journal
history. Use a compatible image or let the normal bounded journal retention
drain those entries before switching to an older image; do not delete history
by hand to bypass this refusal.

Migration `20261013140000_add_step_node_blockages` is additive. Its paired `down.sql`
refuses while any blockage remains, preserving the table and migration ledger.
Stop writers before recovery, then save and remove the facts:

```sh
DB_PATH=/data/wbs.db bun run src/step-blockage-rollback-cli.ts save /data/step-blockages-<date>.json
DB_PATH=/data/wbs.db bun run src/step-blockage-rollback-cli.ts remove /data/step-blockages-<date>.json
DB_PATH=/data/wbs.db bun run src/migrate-down-cli.ts --to=20261012130000_add_step_estimate_unit
```

The version-1 save contains every column, including original blocked time and audit
columns, ordered by node identity. `save` exclusively creates a new file and refuses
an existing destination without changing its bytes; choose a fresh path for each capture.
Recovery requires an existing readable database;
it never creates a missing database. `remove` refuses a stale save before deleting
anything. Keep the save until restoration has been verified. After applying the
forward migration on a compatible release:

```sh
DB_PATH=/data/wbs.db bun run src/step-blockage-rollback-cli.ts restore /data/step-blockages-<date>.json
```

`restore` requires an empty blockage table, including when the saved and existing
facts address disjoint nodes. It validates the file before opening a transaction,
and foreign keys and ownership triggers refuse removed work items, removed steps,
parents and project mismatches. The whole restoration commits or none of it does.
Any failed recovery must be completed with the relevant command above before
repeating the deploy; do not drop the guarded table manually.

Before enabling the feature, inventory historical parent-owned `step_progress`,
retain those statements in compatible reads, and repair affected plans explicitly.
Drain incompatible writers before enabling blockage writes: older structural writers
can invalidate node ownership during a blue/green overlap. New blockage command
history must also be covered by rollback compatibility when that command family is
enabled; the persistence checkpoint alone is not a deployable feature.

## Step blockage writer activation

Migration `20261015100000_add_step_blockage_activation_receipt` adds receipt authority without enabling writers. Its down migration refuses an ENABLED marker, any retained receipt, or malformed marker authority, including an enabled database with no facts. A disabled database with no receipt can reverse this migration. Image-local inspection and activation also require the exact constrained receipt table, even when it is empty; a matching ledger does not admit a missing, weakened or view-substituted schema. Never disable the marker or delete a receipt to bypass rollback admission.

Activation requires two separate releases/windows. First deploy a capable release in preserve-only mode and prove the routed image and a retained rollback release both understand `step_blockage_activation_v1`. Later perform attended activation with those independently observed immutable images. An empty blockage table does not remove an ENABLED database's capability obligation. Kubernetes deployment remains preserve-only: its first-start must still observe DISABLED and cannot perform activation.

Ordinary Compose deployment records the outgoing container ID, its digest-pinned image reference and its immutable local image ID before writer stop. The pinned reference must resolve to that same image ID. After the outgoing container stops, deployment re-reads and compares the association before running compatibility admission with the captured rollback digest and the separate candidate digest. Missing or changed identity refuses before maintenance, migration or application exposure; after stop, all interruption evidence remains retained. The candidate cannot stand in for the outgoing rollback image. Both images must independently support every stored vocabulary before maintenance, including relationship types, holds, readiness, capacity modes, attempt outcomes, direct blockages, replay/admission capabilities and estimate units. The candidate check is required even while activation is DISABLED and no activation capability obligation is present.

A genuine first install records an explicit absent predecessor. It requires no existing managed backend writer at preflight or read-only admission, a capable candidate, and coherent pre-marker or DISABLED database authority. ENABLED authority requires a rollback image. An existing backend under either colour prevents first-install classification.

The image's existing `src/step-blockage-replay-kinds-cli.ts` advertises `step_blockage_activation_v1` alongside its journal capabilities. Compose and Kubernetes independently inventory activation authority with coordinator-owned read-only SQLite code. A valid ENABLED marker and exact receipt contribute `{kind:"step_blockage_activation_v1",count:1}` even when both fact and journal inventories are empty. Candidate and rollback image observations must come from each exact digest's own CLI; a coordinator constant is not image evidence. The existing read-only Compose `--check-backend-recovery` proof checks both images for this obligation and leaves writers stopped and interruption markers retained. Kubernetes carries the same obligation in its sealed deployment admission receipt.

A successful preserve-only deployment while DISABLED does not prove that either image advertises the activation capability. Before later activation, retain positive CLI observations tied independently to the routed immutable digest and the retained rollback digest. The attended host coordinator requires those observations even when the database is still DISABLED, before starting maintenance or publishing activation intent.

A coherent database predating the marker migration contributes no activation obligation only when its existing readable migration ledger records neither activation migration, and no marker/receipt schema object or admission trigger remains. Partial authority refuses. A valid pre-receipt DISABLED marker is also compatible with the preserve-only rollout; deployment then applies the additive receipt migration through its existing maintenance phase. Neither classification changes runtime boot or image-local receipt inspection, and neither skips fact or journal admission.

The image contains `src/step-blockage-activation-cli.ts`. Its `inspect` command opens an existing database read-only and reports `{state,receipt}`. Its `activate <receipt.json>` command is a primitive for the fenced host coordinator. It neither establishes stopped writers nor proves the supplied image/database identities. Use the fenced Compose operation below for activation. Calling this primitive manually does not establish its host prerequisites.

A version-1 receipt has exactly these fields: `protocol` (`step-blockage-activation`), `version` (`1`), nonempty `activationId`, immutable `candidateImage` and `rollbackImage` digest references, nonempty canonical host `databaseIdentity`, and nonnegative safe integer `activatedAt` milliseconds. The host creates this identity after fencing and validation, durably records it before invocation, and requires exact readback before any application exposure. Persisting the receipt and changing DISABLED to ENABLED share one IMMEDIATE transaction. Identical retries return the existing receipt; conflicting retries refuse. Legacy ENABLED without a receipt cannot be attributed to an attempt and refuses inspection/activation through this boundary.

### Attended Compose activation

1. Deploy the capable backend release through the ordinary preserve-only deployment first, without `--activate-step-blockage`. Confirm the receipt migration is applied and authority remains DISABLED. Complete and review that release before the activation window. Ordinary deployment never calls the activation primitive.
2. Pause deployment automation and arrange the backend outage window. Retain the routed outgoing container and its immutable image as the rollback release; both that image and the activation candidate must independently advertise `step_blockage_activation_v1`. A first installation cannot activate. Review the exact candidate digest and its matching release commit through the normal release process. Do not substitute a mutable tag or delete the outgoing container.
3. From the production deployment root, run the installed executor with the reviewed digest and matching SHA. The placeholders below must be replaced by those reviewed identities:

   ```sh
   cd /home/puni1/wbs
   bun bin/swap.js be --image-be=<registry/name@sha256:digest> --sha=<release-sha> --execute --activate-step-blockage
   ```

   The flag admits only `be` with `--execute`; multi-tier runs, preflight and backend-recovery modes refuse it. The executor holds the normal deployment lock for the entire transition. It captures and stops the exact outgoing/idle writers, inventories every stored vocabulary against both images, separately requires the activation capability from both images even while DISABLED, and runs the candidate's read-only receipt inspection against a private SQLite-family copy. Inspection must already report exactly `{state:"DISABLED",receipt:null}` before maintenance/migration; missing prior receipt migration refuses the activation attempt rather than installing and activating it in one first release.

4. The executor uses the validated inert maintenance container for backup and migration. Before activation it rechecks the maintenance configuration/image/container, stopped outgoing writer, rollback image association, canonical database identity and complete writer inventory. It exclusively publishes and syncs `state/be-writer-activation.json`, containing the exact receipt, writer identity and maintenance ID, and reads those bytes back before invoking the image-local CLI. Each activation/readback execution repeats the identity fence. The command response must equal the attempted receipt, and a separate `inspect` must report ENABLED with that exact receipt before maintenance stops and application exposure begins.
5. On successful application exposure and the normal deployment commit, the executor removes the activation intent together with the stop, maintenance, migration and exposure markers. Retain the deployed release and a capable rollback image.

### Activation interruption

Preparation (both image probes and prior receipt inspection) and activation (identity fences, intent publication/readback, transfer, mutation and committed inspection) each have a 60-second total operational budget. Fences include mount and namespace observations; each repeated call shares its phase deadline. The selected budget still requires representative-host timing evidence and is not a whole-deployment SLA. A timeout aborts the local Docker client, but daemon-side execution may still complete; it never proves SQLite remained unchanged. A late publication may leave its intent after timeout. Neither event resumes the sequence or authorizes retry.

A failed command, failed intent publication/readback, identity drift, or missing/malformed activation readback leaves completion uncertain. An activation marker by itself also blocks ordinary retry; the executor does not generate a replacement attempt over retained evidence. Preserve all host intents, pinned image/database/container identities, snapshots and current database bytes. Keep application writers stopped, the inert maintenance identity retained, and automation paused until an attended recovery decides how to reconcile the exact receipt. Preserve `be-writer-activation.json` alongside all existing stop, maintenance, migration and exposure markers, including any markers whose writes may have completed before an interruption. Record the exact attempted activationId, receipt fields, maintenance/container/image identities, canonical database path and migration-capture hash. Read-only inspection through the retained capable image can establish current authority, but it grants no authority to clear markers, restart writers, expose applications or roll back. Recovery is attended; no automatic activation-resume or deactivation operation exists. Never infer DISABLED from a transport failure, restart an incompatible writer, or automatically reverse the migration after an activation attempt.

## Dependency binary capability prerequisite

Compose independently runs the exact candidate and retained rollback backend
images' `src/dependency-capabilities-cli.ts` before recording writer stop intent,
and repeats those observations through backend recovery admission. The probes are
DB-free, use `--pull never --network none`, and share a 15-second deadline. Missing,
unreadable, failing, stalled or malformed CLI refuses; an older image lacking the
CLI cannot be used as either candidate or rollback. First installation probes only
the candidate. Explicit empty semantics is a valid binary observation.

The Kubernetes release coordinator now runs both exact backend image capability
executables after F6 admission, before Flux suspension or writer interruption.
Every resumed forward or rollback execution refreshes admission and runs two new
Job/Pod-attributed probes, even for equal image digests. Missing, unreadable,
failing, malformed or timed-out output refuses with the existing journal and
serving state retained; no generic rollback, schema, tier or controller cleanup
runs. Lease claim/renewal and F6 admission are the only coordination changes before
refusal. Inspect the retained journal and observation artifacts in the configured
state directory; these observations grant no recovery or activation permission.
Kubernetes dependency store admission and semantic exposure remain open work.

After every known writer is stopped, shared recovery admission runs the coordinator's
strict dependency inventory against a private SQLite main/WAL/journal copy. The
source bind is recursively readonly/private. Neither image's activation inspector
supplies authoritative store evidence. The scanner requires both dependency
migration identities, a well-formed unique name/hash ledger, actual tables, exact
constrained marker/receipt schemas, all three exact admission triggers, exactly one
DISABLED marker, no receipts and no external relationships. ENABLED always refuses,
including an empty store and images advertising support.

A fresh scan runs after maintenance stops and before durable application exposure.
It first resolves the complete SQLite family again, verifies the retained rollback
image association, inventories exactly the outgoing and replacement maintenance
containers (maintenance only on first installation), and independently proves each
stopped. A successful earlier observation cannot substitute for this scan.

Historical stores without both dependency migrations refuse, even if otherwise
coherent. This path cannot bootstrap an older store or a missing first-install
file; a historical compatibility adapter needs separate specification and proof.
Refusal after durable stop intent retains current bytes, migration capture and
interruption evidence under the [attended recovery procedure](#backend-writer-barrier-recovery).
Standalone inspection grants no restart or marker clearance authority.

Task 10.2 remains open for complete semantic participant exclusion, activation and
Kubernetes semantic admission. Writer inventory permits readonly readers and does not
fence gateway/MCP/browser participation; a successful dormant observation grants no
dependency rollout, activation or downgrade permission.

## Backend writer barrier recovery

Every Compose `be` swap has an attended outage window. Before stopping a writer, the executor checks registry/pull, environment, existing SQLite integrity and ledger, Caddy/exposure state and effective merged Compose configuration. The candidate's image/name must match, its network aliases may name only its own colour, and published ports, dependencies, external links and unresolved env files refuse. A private resolved JSON snapshot preserves exactly the checked environment and mounts. Startup uses that snapshot with `--force-recreate --no-deps --pull never`; an unchanged stopped idle container must never be restarted with a dynamically retained `be-01.internal` alias.

The candidate database is resolved through its writable directory bind and canonical host directory plus filename. The main DB, `-wal`, `-shm` and `-journal` must share that mapping; main-file binds, sidecar shadows, renamed main-file symlinks and redirected/dangling sidecar links refuse before any writer stops. Outgoing and idle `Config.Env.DB_PATH` values are independently resolved through their Docker `Mounts.Destination` mappings and must identify that same file. A `/data` source mounted only at `/unused-backups` is not database proof. Missing/ambiguous environment, missing destinations, filename mismatch, unrelated live mounts and unreadable paths refuse before stop intent. Unmanaged writable mounts overlapping the database/data root or sharing a main/WAL/SHM/journal file device and inode refuse without receiving stop commands. Distinct writable regular files can be proved unrelated. Every unmanaged container with mounts requires a stable actual private PID/mount namespace audit, including nested writable mounts hidden beneath a Docker-inspected read-only mount and writable mounts on a SQLite-family device. A fresh bind of Docker `Mounts.Source` is insufficient: a running container can retain a replaced source or a private submount. A stopped unmanaged container with mounts refuses with its exact ID and requires operator review/removal; containers with no mounts remain irrelevant.

The actual namespace audit runs fixed metadata-only code through exact-ID `docker exec`, using explicit `/bin/busybox sh` for both supervisor and scanner. It adds no capabilities. Audited running targets must have Docker `init: true`, a private PID namespace, `Privileged=false` and no added capabilities; missing tools or unsupported target configuration refuse before writer stop. A fresh Source rebind and the earlier DAC_READ_SEARCH-only proc-root helper are insufficient: default-cap Caddy/registry deny that helper's proc-root access. See [ADR 0054](adr/0054-compose-audits-run-in-initialized-containers.md).

**Attended prerequisite:** updating `deploy/compose/base.yml` to `init: true` recreates Caddy and registry, causing ingress/registry interruption. Backend tier rendering also requires init; an already-running older backend without it must be prepared during maintenance. Review immutable images, retained data/volumes, networks and routes, and apply the resolved Compose configuration during that window. The swap never performs this maintenance automatically. Keep blockage activation disabled until the prerequisite and release review are complete. If backend interruption evidence already exists, follow the pinned recovery procedure below; applying init does not authorize an older writer restart or schema reversal.

Before the window, record exact IDs and inspect `HostConfig.Init`, `HostConfig.Privileged`, `HostConfig.CapAdd`, `HostConfig.PidMode` and mounted sources/destinations. After the attended recreation, verify the new identities, `Init=true`, default capabilities, unchanged volumes/networks, ingress and registry health, and the routed backend's immutable image. Run the guarded swap only after these checks. No live maintenance was performed by this change.

The source view is **code-read-only**, not a filesystem-enforced read-only mount. Immutable shell programs invoke only metadata reads, never write APIs or application code. A supervisor first proves its own PID=process-group=session identity and reports start ticks. It starts one scanner, waits up to 15 seconds for the host's nonce-specific ACK, kills its still-owned group on timeout/EOF/cancel and waits/reaps the scanner on success. Docker init reaps forced descendants. Strict NUL-framed path/device/inode/mode entries, before/after mountinfo, complete counts and reap receipts precede admission; BusyBox find/timeout exit status alone is insufficient and neither is used. Actual writable roots include nested mounts beneath top-level RO and writable mounts on any SQLite-family device. Managed running writers additionally prove the actual main/WAL/SHM/journal family matches the canonical probe family.

The operating boundary is trusted, nonadversarial quiescence: all tasks retain the Docker-created namespace; persistent mounts and aliases remain stable during admission, and no process retains an already-open deleted SQLite alias. The audit proves observed persistent namespace exclusion. It does not claim protection against transient topology/inode ABA, hostile receipt spoofing or private per-process namespaces. Hold registry pushes/garbage collection and filesystem topology changes during the attended audit; required metadata races refuse visibly.

Missing/unreadable or ambiguous mount metadata, special/symlink aliases, malformed/incomplete receipts, unavailable init/tools, more than 100,000 entries, depth over 64, stdout above 32 MiB or stderr above 64 KiB refuse. Every stderr byte is a failure. The complete host operation has a 45-second per-container deadline, reserving its final 20 seconds for bounded exact-group cleanup; each remote supervisor independently has a 15-second deadline. Host abort hard-kills the exact CLI. Cleanup inventories the original group's members in the same exact container and refuses any remaining live or zombie process after bounded convergence. Missing session identity, an unreadable/stalled cleanup or uncertain creation reports the exact container, attempt/group/start context for manual investigation. It never declares an orphan absent without proof. These checks repeat after managed writers stop.

The exclusive private interruption files under `/home/puni1/wbs/state` are `be-writer-stop.json`, `be-writer-maintenance.json`, `be-writer-migration.json` and `be-writer-exposure.json`. Preflight freezes two mode0600, hash-pinned Compose snapshots from one validated resolved application configuration and immutable image. Both retain the exact environment, working directory, database/solver mounts and init prerequisite. Stop intent records both snapshot identities and exact outgoing/idle IDs before either writer stops. Stopped identities and the complete inventory are revalidated, then independent read-only fact/replay one-offs admit the digest against the stopped SQLite family.

**Maintenance precedes application startup.** The maintenance snapshot explicitly replaces entrypoint with `bun -e 'setInterval(() => {}, 60000)'`, clears command, disables healthcheck and sets restart=no. It starts with forced recreation, no dependencies and pull=never. The executor records its exact ID, image ID and snapshot hashes, and inspects running/unpaused/not-restarting identity plus inert entrypoint/command/health/restart, environment, mounts and working directory before database CLI execution. Backup, migration-set capture and forward migration target that exact ID, never the reusable colour name. Capture bytes are published, read back and digested; durable migration intent precedes the forward CLI. After successful migration the exact maintenance ID stops and is independently proved stopped. Only then is application exposure durably recorded and the original application snapshot force-recreated. Actual app boot retains `migrateOnStartup=false` and the StepBlockage admission check; an authentic predecessor cannot boot until its admission migration has run. Health, compatibility readback and alias/Caddy routing follow. Only recorded commit clears interruption files.

Each stored read-only probe copies the quiescent main file and retained WAL/journal into private writable scratch; source SHM is excluded and SQLite creates scratch SHM. Absence of optional sidecars is explicit; unreadability refuses. Source files must remain quiescent. Phase writes never replace interruption evidence, and ordinary retry refuses every retained, malformed or unreadable marker.

Keep automation paused and preserve database, snapshots, all markers, migration capture and failure output off-host. Recovery has three distinct boundaries:

- No migration intent and no application exposure: prove both marker absences, the candidate/maintenance identities stopped, the unchanged schema/ledger, and all fact/replay compatibility before an attended restart decision. This is never automatic.
- Migration intent/capture without application exposure: the schema may have changed, including a CLI that failed after applying migrations. Preserve the database and original capture/hash, prove maintenance stopped, and review schema/ledger plus compatibility. Absence of application exposure does not authorize automatic down, snapshot restore or an older restart.
- Application exposure present, unreadable, malformed or uncertain: application writes are possible. Preserve current writes and admit only a compatible image under an explicit recovery decision; never automatically down, restore an earlier snapshot or restart an incompatible old writer. Start/health failures retain exposure and do not automatically stop/reverse the candidate.

A committed state whose marker cleanup failed requires actual routing, recorded candidate state and health verification before a reviewed cleanup action. Capture is evidence, not authority to discard post-boot writes. The read-only recovery command below enables neither the disabled SQLite writer marker nor any remove/restore operation.

Only with proved absence of boot exposure may the operator consider restoring the stopped previous backend. The application must never have started; verify its absence/stopped identity, stopped maintenance, the unchanged migration ledger, and every fact/replay requirement. Migration intent or evidence of application boot prevents an unchanged-schema recovery classification and requires a reviewed recovery decision. Do not recompute a replacement digest to admit edited capture bytes or remove a marker to bypass an ordinary deploy refusal.

The following read-only proof requires the pinned candidate image already installed locally (image inspect refuses absence and no command pulls), takes the deploy lock, proves all managed database writers stopped, validates the supplied DB_PATH through the full fixed `/data` family mapping even when no containers remain, resolves actual managed database identities, and compares independent candidate fact/replay inventories with the proposed previous immutable image. It never reverses schema, restarts a writer, restores a snapshot or clears a marker:

```sh
bun /home/puni1/wbs/bin/swap.js be --check-backend-recovery \
  --previous-image=<previous-registry-ref@sha256:64hex> \
  --image-be=<candidate-registry-ref@sha256:64hex> \
  --database-path=/data/<actual-db-name>
```

Step blockage facts and nested move/deletion replay capabilities are cumulative obligations. Fact save/remove cannot erase journal compatibility. Proof success grants no restart; before any explicitly approved restart, the operator must also prove the retained schema/ledger compatible and account for every post-boot write. Verify resulting health and Caddy routing before a reviewed marker-completion action.

The disposable Docker regression is `bunx nx run tool-remote-scripts:test:backend-recreation`. It requires the pinned Alpine image named in the proof script already installed, uses a unique project/network and scratch bind only, and verifies complete cleanup. It reproduces dynamic idle aliases and proves forced recreation, no dependency starts, and literal environment preservation.

`/internal/forward` remains a pure acknowledgment endpoint; setter, import and activation-shaped frames confer no write or deploy authority. The `--check-backend-recovery` operation is read-only and never activates StepBlockage writers. Activation requires the explicit operation described in [Attended Compose activation](#attended-compose-activation).

The Debian backend runtime copies `/bin/busybox` from Docker Official Image
`busybox:1.37.0-musl@sha256:5cec3fc171c87218698e85a52af7087de727372aae264a787b8112901a5b0092`.
The [publisher's image documentation](https://github.com/docker-library/docs/tree/master/busybox)
identifies musl as statically compiled; the extracted amd64 binary is static PIE,
SHA-256 `2c92c1289f3ab36f8b43fb68d3b56b0ec32290f2d6f6bf4ef44df6bd7edc02ad`.
Debian `/bin/sh` is dash and lacks the supervisor's `read -t` behavior.

For an outgoing backend that predates this image dependency, prepare its attended
`init: true` recreation before deployment: record and retain its exact current
application image ID/digest and full effective environment/mount configuration.
Extract `/bin/busybox` from the pinned official image into an operator-owned path,
verify the SHA-256 above and executable mode, and bind that file read-only at
`/bin/busybox` in the recreation configuration. Keep the exact old application
image for this preparation. Review the resolved configuration and outage/recovery
commands before stopping it; recreate it only in the attended window, then prove
health and actual namespace admission. This preparation changes container init
and supplies an audit executable; it is a separate prerequisite to candidate
activation. Do not copy tools into or alter a running outgoing container.

`bun tools/tool-remote-scripts/src/lib/mount-exec-image.rehearsal.ts` exercises
production admission against disposable `wbs-be-01:f8-v1` containers, with the
verified binary extracted to `/tmp/puni-audit-busybox`. It requires Docker access
and that exact cached fixture image; missing dependencies fail. It checks normal
admission, absent binary, restored Debian shell, and the 15-second supervisor
deadline with a stalled scanner/descendant, then removes only its created IDs.

## Dependency gateway fence admission prerequisite

Ordinary image swaps read `state/dependency-gateway-fence.json` under the deploy
lock before observing or planning any tier. Direct executor calls also check
before phase, Docker or configuration effects. This applies to gateway-only,
frontend-only, backend-only and mixed runs. Only an absent marker in a readable,
existing state directory permits admission. Missing/unreadable state,
unreadable/malformed markers, symlink markers (including dangling links), and valid
retained markers refuse with the path. The reader verifies actual directory
readability, including a traverse-only directory; mode bits alone are not the
access authority.
The closed v1 marker has exactly two fields:
`{"format":"dependency-gateway-fence","version":1}`.

Presence is a conservative deployment barrier, not proof of physical gateway
exclusion or semantic activation. Retained `dependency-gateway-intent.json` or
`dependency-gateway-complete.json` also refuses ordinary admission, including an
orphan companion without its marker. The explicit lifecycle below is the only
writer in this packet; it grants no activation or ordinary-swap bypass.

## Managed Compose gateway exclusion

This is an attended, disruptive prerequisite for the environment's two managed
Compose gateway names only. It stops their existing sockets. It does not prove
that every gateway, MCP process, browser, backend or background worker is excluded.
Do not run it as an ordinary deploy or as an activation command. No live execution
has been established by the repository tests.

```sh
bun /home/puni1/wbs/bin/swap.js gw --fence-dependency-gateways --execute --sha=<full-40-hex-git-sha>
bun /home/puni1/wbs/bin/swap.js gw --inspect-dependency-gateway-fence
```

Use the environment's installed bundle and `WBS_ENV` layout. The requested SHA is
provenance, not proof of the installed bundle or image's source revision. These
commands reject mixed tiers, image/preflight/activation/dry-run flags, duplicate
flags and each other. Dispatch happens before ordinary registry/image/plan work;
each command acquires the same environment `state/deploy.lock` itself.

A new attempt requires a canonical, readable, existing state directory and all
three records absent. The executor inventories all containers using unfiltered,
full-ID `docker ps -a`, accounts for every returned inspect identity, and resolves
the two expected managed names. Extra managed names/services, inconsistent Compose
projects, incomplete inventory and unsupported process states refuse. Each managed
member must have a digest-pinned gateway image resolving to its exact image ID,
matching Compose service and nonempty project labels, exactly the environment
network and its full network ID, init enabled, private PID namespace, no privilege
or added capabilities, a complete restart policy, and stable process/start identity.
Old existing containers without these prerequisites require separate attended
preparation; this command never recreates them. Two absent names prove only an empty
managed cohort.

Under that lock the executor exclusively publishes, fsyncs and reads back the exact
v1 two-field marker, then a separate closed/versioned `dependency-gateway-intent.json`.
Intent binds its unique attempt, environment/root/network, requested SHA, both
colour identities or explicit absences, original restart policies and process state.
It reobserves before effects, runs `docker update --restart=no <full-id>` for every
member with full cohort readback after each update, then bounded
`docker stop --time 10 <full-id>` with identity and stopped-state readbacks.
All Docker calls share a 60-second attempt budget; a timed-out local client does
not prove a daemon-side operation stopped or failed.

Before completion it freshly inventories the full cohort and requires stable
image/name/network/label/start identity, unchanged restart count, `Running=false`,
`Paused=false`, `Restarting=false`, PID 0, exited/created status and restart policy
`no` with zero policy retry count. It exclusively publishes and reads back
`dependency-gateway-complete.json`, bound to the attempt and SHA256 of the exact
persisted intent bytes, then freshly proves the same current cohort again.
Inspection validates all records and repeats that complete physical observation;
a completion file by itself is historical evidence only.

A marker alone classifies an interruption before durable intent. Intent without
completion is uncertain. A completion without marker/intent, changed intent bytes,
foreign records, malformed/unreadable state or current Docker drift refuses.
Every failure after marker publication retains existing records and current Docker
state. There is no automatic cleanup, restart, policy restoration, retry, marker
clearance or activation. Keep the three records and inspect exact container IDs
and restart policies with the pinned executor available; recovery requires an
explicit attended compatible procedure outside this packet. Never delete evidence
or restart a previously fenced gateway to make an ordinary deploy pass.

The lock coordinates this deploy executor only. Docker administrators and other
controllers must respect the exclusion interval; a fresh observation is not a
continuous daemon-side lease. Representative Docker timing and a disposable real
Docker/websocket lifecycle proof remain necessary before operational acceptance.

## Managed Compose backend exclusion

This attended disruptive prerequisite stops only the selected environment's
managed blue/green backend containers. First establish and inspect the managed
Compose gateway fence above. Use the installed environment bundle and layout:

```sh
bun /home/puni1/wbs/bin/swap.js be --fence-dependency-backends --execute --sha=<full-40-hex-git-sha>
bun /home/puni1/wbs/bin/swap.js be --inspect-dependency-backend-fence
```

Both commands own the same `state/deploy.lock`; the backend owner invokes the
narrow gateway inspector under its held lock. Mixed ordinary/image/activation/
preflight/dry-run flags and duplicate flags refuse. This operation neither
migrates nor activates semantics. Requested SHA records provenance only.

A fresh attempt requires all `dependency-backend-{fence,intent,complete}.json`
records absent and a nonempty backend cohort satisfying the existing managed
gateway process/image/security/network/Compose prerequisites for backend images.
Every member needs exactly one absolute DB_PATH through a writable directory bind.
Both colours must resolve the same canonical main/WAL/SHM/journal family, main-file
inode and parent-directory inode. File binds, sidecar shadows/aliases and missing
or unreadable trusted paths refuse. Unmanaged writable mounts overlapping that
family's directory refuse, including stopped/restartable foreign containers.
This can require attended preparation of existing containers.

The backend intent retains both colour identities/absences and original restart/
process identity, canonical database identity and exact SHA256 hashes of gateway
marker/intent/completion bytes. Exclusive fsynced/readback publication precedes
restart disable on every exact full backend ID; every update has a complete fresh
readback before any stop. Bounded stops then require unchanged identity/start,
PID zero, stopped state and policy `no`. All Docker calls share one 60-second
budget. Every observation validates gateway and backend cohorts jointly from one
full inventory. Completion binds persisted intent bytes; final fresh joint
inventory and later read-only inspection establish only the observed interval.

Any interrupted publication, orphan/corrupt records, timeout or current-state drift
refuses. Retain all backend and gateway records and current Docker state for
explicit attended recovery. No automatic restart, policy restoration, retry,
cleanup, marker clearance or ordinary deployment bypass exists. A historical
receipt grants no semantic authority. This slice excludes neither MCP, ingress,
browsers, background/host processes nor external Docker supervisors; cooperating
administrators remain an assumption. Continuous participant exclusion and safe
activation remain separate parent tasks.

Every running managed backend additionally proves its actual mounted main file
and parent directory against the captured canonical host family. Replacing a
Source pathname, splitting colours between old/new directories, or hardlinking
all current files into a replacement directory refuses before intent. Captured
host identities and complete inventory are read back after census. This remains
only the managed backend/gateway DB cohort; MCP, ingress and external supervisors
require their separate participant preflight.

Unmanaged mount inspection uses the existing initialized actual-namespace census,
including Docker-read-only mounts and host Source paths that cannot be traversed.
Host EACCES/ENOENT is unknown, never clean exclusion; only complete namespace
receipts with exact pre/post container identity and reaped scanner groups can
admit an otherwise opaque participant. Host-readable source paths also require
that audit, so held/rebound mounts, hardlinks and nested writable aliases cannot
rely on the daemon's top-level RW flag. All declared destinations are checked
under the same attempt deadline. A second complete joint inventory must match
membership, mount/config/security/network and PID/start/restart identity before
intent publication. Unsupported privileged, capability-expanded, no-init or
host-PID containers require attended maintenance or a dedicated daemon; there is
no BuildKit exemption and this command never stops unrelated services.

## Compose dependency participant observation

After retaining the managed gateway and backend fences above, the dedicated
read-only inspection uses the same installed environment bundle and layout:

```sh
bun /home/puni1/wbs/bin/swap.js be --inspect-dependency-participants
```

It owns the selected deploy lock once and refreshes retained proof and the full
Docker container/network/process plus live Caddy configuration twice under one
60-second Docker budget. Mixed tiers, flags and image arguments refuse before
ordinary planning. Unknown ingress, source-run `wbs-dev-src`, edge DNS/hosts
overrides, unsupported proxy transports and aliases unavailable on Caddy's
networks refuse; it never narrows the shared live configuration to one site's
primary route.

Returned JSON is a version 1 observation with `activation: "blocked"`, hashes
instead of sensitive inspection/configuration bodies, and unresolved ingress,
restart authority, MCP, retained clients, host processes and continuous exclusion
obligations. It publishes no receipt, changes no restart policy, stops no
application container and reloads no proxy. A successful observation grants no
activation or deployment bypass; retain all fence evidence for attended recovery.

## Shared edge owner admission prerequisite

The source launchers share `/home/puni1/wbs/state/edge.lock` across prod and dev.
Lock order is `edge.lock`, optional dev `poll.lock`, optional `devsync.lock`, then
the selected environment's `deploy.lock` (the dev solver binding can also take the
prod deploy lock inside devsync). Do not acquire the outer edge lock after a
poll/deploy lock. Lock files are durable inodes and must never be unlinked.

Every present `edge-owner.json` or `edge-owner.pending` in that same directory
closes ordinary deployment before swap, dev checkout/reset/extraction, bootstrap
or configuration effects. Payloads cannot grant permission: malformed content,
unreadable files, directories and dangling links also refuse. Absence preserves
legacy deployment and proves no owner fence or activation permission. No owner
publisher, initializer, release or activation command ships in this prerequisite.
`WBS_EDGE_STATE` selects the host state directory only for controlled isolated
fixtures; prod and dev must use the same canonical default on the real host.

The poller, candidate loader and child executor retain the same kernel lock using
an inherited descriptor. `WBS_EDGE_LOCK_FD` is verified against the canonical
lock's device/inode and real nonblocking `flock`, so a forged number or an
independent open description cannot borrow another process's lock.

These are source guarantees pending reviewed installation. The installed poller
lives outside the reset checkout and can reset watched source before a new target
loader starts. Installing a new swap bundle or merging this source does not prove
that old installed pollers, scheduled launchers, manual scripts or already running
processes adopted admission. Future owner publication must identify every installed
writer, drain prior holders, verify installed bytes and retain the marker under
`edge.lock`; until then participant observation remains `activation: blocked`.
The shared `wbs-caddy-1` also serves unrelated applications and registry traffic;
this prerequisite does not stop, restart, reload or repoint it.

Devsync explicitly maps the admitted descriptor into child FD 3 before starting
`flock` and the locked Bun executor. The environment token alone is insufficient
on pinned Bun 1.4.2: Bun shell's second spawn drops the original descriptor. Manual
dev deployment checks retained markers under the outer edge lock before fetch.

Provisioning uploads base Compose bytes to a unique `/tmp/wbs-base-<uuid>.yml`
staging file. Configure admission precedes moving those bytes to a sibling of
live `base.yml` and atomically renaming the sibling into place. Refused configure
leaves the live file unchanged and retains the staged file for diagnosis; no
staged candidate grants admission or activation. This does not install or prove
adoption by any existing host writer.

## Read-only installed-writer capture inventory

This offline prerequisite compares captured files; it does not adopt installed
writers. Prepare the reviewed manifest before collecting host bytes. Record its
reviewed source commit (`sourceSha`), build commit (`buildSha`), build identifier
(`buildId`) and v1 members. Derive each `sha256` from reviewed source or a reviewed
build artifact, never the discovered installed copy. Record each member's
`origin` (`source` or `build`), absolute declared `hostPath`, and distinct relative
`reviewed` and `installed` capture paths. Keep review provenance with the manifest.
The tool validates identities and equality, not the truth of that provenance.

Required member names are `prod-swap`, `prod-smoke`, `dev-swap`, `dev-smoke`,
`dev-poller`, `dev-loader`, `dev-interpreter`, `declared-manual-launcher`,
`declared-bootstrap`, `declared-configure`, `shared-launch-authority`, and
`shared-restart-authority`. Prod/dev swap+smoke live under each environment's
`bin/`; derive durable poller/helper/interpreter locations from the dev recovery
procedure. Manual/bootstrap/configure locations are explicitly declared copies,
not assumed canonical host installations. Launch/restart members hold reviewed
and captured configuration file bytes; if a required file/location has not been
established, stop and record the unresolved inventory instead of inventing bytes.

Copy reviewed artifacts and separately collected installed files beneath a local
capture root. Use ordinary files of at most 128 MiB, unique paths and dev/inode identities, and no symlink components. Run:

```sh
bunx nx run tool-remote-scripts:inspect-installed-writers --args='/absolute/reviewed-manifest.json /absolute/capture-root'
```

The manifest shape is `{ "version": 1, "sourceSha": "<40 hex>", "buildSha":
"<40 hex>", "buildId": "<reviewed build identifier>", "members": [{ "member":
"prod-swap", "origin": "build", "hostPath": "/home/puni1/wbs/bin/swap.js",
"reviewed": "reviewed/prod-swap.js", "installed": "captured/prod-swap.js",
"sha256": "<64 hex>" }] }`; supply every required member, not only this example.

Success means matching local supplied bytes and always prints `activation:
blocked`. Preserve the JSON including exact reviewed-manifest byte digest and
unknowns. Failure emits no inventory; investigate missing/unreadable/mismatching
or changing captures and repeat with independent reviewed expectations. Nothing
is published, installed, stopped or restarted by this command.

Cron file equality cannot prove installed crontab/no duplicate timers; systemd
unit equality cannot prove loaded units/drop-ins/transient units/MainPID; Compose
equality cannot prove actual Docker configuration or restart policy. Solver
supervisor runtime/bundle/config/systemd and installer shared-edge admission are
explicitly unsupported restart surfaces. Captured equality proves neither actual
interpreter selection nor absence of old/manual writers, live host attribution,
process drain or continuous exclusion. Tasks 10.1/10.2 remain open.

## Dedicated managed dependency owner slice

`activate-dependencies.js --fence-managed <full-sha> <prod|dev> [prod|dev]`
is an explicit maintenance operation, built separately from swap. There is no
implicit mutation, activation mode or swap bypass. It takes the shared edge lock,
selected dev poll/devsync locks and sorted environment deploy locks once, then
publishes a private, synced `edge-owner.pending` containing the attempt and exact
managed plan. Each Docker boundary retains numbered intent and response records;
existing gateway/backend intents retain the exact managed cohort snapshots.

Success reports `managed-excluded` and `activation: blocked`. It establishes only
the existing managed gateway/backend fences. Installed-writer adoption, ingress,
MCP, solver, replay/background and restart authority remain unresolved. It never
creates a complete participant proof, changes SQLite activation, restores a
process or exposes traffic. No live invocation is authorized by source delivery.

Both success and interruption retain the pending owner, numbered records and
managed fence records. Ordinary deployment remains closed after the process
releases its kernel locks. Retained records cannot recreate the expired live
owner, resume an attempt or authorize cleanup. Preserve current Docker state and
all evidence for attended recovery; a later complete ownership/handoff and
compatible restoration workflow is required before admission can reopen.

## Selected-site ingress closure under dependency ownership

The separately built `activate-dependencies.js --fence-ingress-managed <full-sha>
<prod|dev> [prod|dev]` operation persists whole-site 503 responses for selected
WBS sites before managed gateway/backend exclusion. The earlier `--fence-managed`
operation keeps its managed-only behavior. Both retain ownership and block
activation; neither establishes the complete participant roster or grants a
restoration/exposure operation.

The inclusive operation requires the shared edge's fixed Caddyfile startup and
canonical read-only config bind, and requires independently adapted persistent
configuration to equal fresh live admin configuration before writing. It retains
private original file identities/bytes, adapts the replacement configuration,
checks explicit selected-site maintenance and unrelated configuration equality,
then reloads only the captured full container ID and reads back the actual admin
configuration. It never stops or recreates the shared edge. Config bodies and
original credentials stay in private evidence rather than diagnostic output.

An interruption can leave selected files persistently closed while the running
edge still serves an earlier configuration. Preserve every owner/ingress record,
current file and any named UUID sibling; no automatic restoration is safe. The
source operation has no recovery, marker cleanup or restart path. Disposable
actual-Caddy acceptance is a separate reviewed host action under the heavy lock;
its fixture result does not prove installed production writer adoption or full
continuous participant exclusion.

## Registry lifecycle installation prerequisite

Before rolling out the managed publication/deploy tools, install the host-owned
`/etc/puni/registry-deployments.json` catalog and its hash-pinned enrollment files.
The [catalog contract](../openspec/changes/bound-registry-storage/design.md#installed-selection-cannot-be-erased-by-environment-variables)
defines ownership, normalization and selection. Missing installation refuses even
an otherwise legacy invocation. A reviewed explicit empty catalog preserves an
unmanaged host; never install an empty catalog on a host that has adopted registry
products. Task11 owns live installation and complete source/artifact access. This
change does not install it or migrate a product.

Managed cutover export, restore-job and release/handoff-manifests also require
`--registry-target k8s:<cluster-uid>/wbs/wbs-solver`. They use the complete descriptor
and publication receipt to acquire the same durable operation as first-start,
before export-container execution or emitting usable consumer manifests. The old
export image, if it belongs to the managed registry, must already be present in the
enrolled source inventory. Interrupted cutover retains ownership. First-start
promotion follows the existing readiness and Flux handoff checks; registry capacity
for a second upload is not required. Preserve the receipt and local recovery
journals; deleting or downgrading their managed binding does not authorize recovery.

Managed registry installation, complete source enrollment, explicit genesis,
first-start history handoff and retained recovery ownership are specified in
[the registry consumer runbook](infra/registry-consumers.md). Managed Compose
completion includes the existing cross-stack smoke under the whole-environment
lock. Its attended backend recovery diagnostic requires an already protected
unresolved whole-environment operation and never grants deployment success.
