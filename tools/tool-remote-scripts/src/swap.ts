// The blue/green swap executor. `lib/docker.ts` and `lib/site.ts` hold the
// pure command builders, parsers, and template contexts; everything here is
// the thin IO shell that actually runs `docker`, touches the filesystem, and
// drives the ordered `SwapStep`s a `SwapPlan` (lib/reconcile.ts) produces.
//
// `--dry-run` is the default. `--execute` opts in to anything destructive.
//
// How the Caddy/Compose templates reach the server: they are NOT read from a
// path on disk at runtime. `@tools/compose` imports both `.tmpl` files as
// raw text with `with { type: 'text' }`, which Bun's bundler inlines at
// build time into the single `swap.js` produced by this project's `build`
// target — the same file `install.ts` already documents rsync-ing to
// `/srv/wbs/bin/`. So shipping one file ships the templates too; nothing
// separate needs to exist on the server. Verified: `bun build --target=bun`
// on a throwaway file with the same import pattern inlines the text and the
// resulting bundle still runs correctly when moved and executed from an
// unrelated directory.
import { createHash, randomUUID } from 'node:crypto';
import type { BigIntStats } from 'node:fs';
import { realpath, stat, unlink } from 'node:fs/promises';

import { renderTemplate, siteCaddyTmpl, tierComposeTmpl } from '@tools/compose';
import { Database } from 'bun:sqlite';

import { writeAtomic } from './lib/atomic';
import {
  backendStartArgs,
  type DatabaseMount,
  inspectBackendConfig,
  resolveDatabaseHost,
} from './lib/backend-config';
import { fenceBackends, inspectBackendFence } from './lib/backend-exclusion';
import { assertNoBackendFence } from './lib/backend-fence';
import {
  assertMaintenanceContainer,
  type BackendSnapshot,
  backendWorkingDirectory,
  maintenanceConfig,
} from './lib/backend-maintenance';
import { admitDormantDependencies } from './lib/dependency-admission';
import {
  inspectDependencyParticipants,
  parseDependencyParticipantInvocation,
} from './lib/dependency-participants';
import { probeDependencyCapabilities } from './lib/dependency-preflight';
import {
  assertDigestPinnedRef,
  assertOidcEnvAllowed,
  assertTierEnvAllowed,
  assertTierEnvComplete,
  attemptOutcomesCommand,
  backupDbCommand,
  backupSnapshotPath,
  capacityModesCommand,
  composeUpArgs,
  containerName,
  copyMigrationCaptureCommand,
  CURRENT_ENV,
  deriveTierSecrets,
  EDGE_CONTAINER,
  type EnvLayout,
  envValuesOf,
  estimateUnitsCommand,
  grantAliasCommands,
  holdKindsCommand,
  manifestInspectArgs,
  migrateCaptureCommand,
  migrateCommand,
  migrateDownCapturedCommand,
  migrationCaptureDigestCommand,
  migrationDatabasePathCommand,
  NETWORK,
  PORT,
  psColorsFrom,
  readinessKindsCommand,
  relationshipTypesCommand,
  revokeAliasCommands,
  ROOT,
  SHARED_ENV_PATH,
  stepBlockageKindsCommand,
  stepBlockageReplayKindsCommand,
  storedAttemptOutcomesCommand,
  storedCapacityModesCommand,
  storedEstimateUnitsCommand,
  storedHoldsCommand,
  storedReadinessesCommand,
  storedRelationshipTypesCommand,
  storedStepBlockageReplayKindsCommand,
  storedStepBlockagesCommand,
  tierComposeContext,
  tierComposeFile,
  tierEnvFiles,
  tierHasSecrets,
  tierSecretsFile,
} from './lib/docker';
import { type RunDocker, runDockerBefore, runDockerCli } from './lib/docker-deadline';
import { drain } from './lib/drain';
import { withEdgeAdmission } from './lib/edge-admission';
import { fenceGateways, inspectGatewayFence } from './lib/gateway-exclusion';
import { assertNoGatewayFence } from './lib/gateway-fence';
import { waitForHealthy } from './lib/health';
import { withLock } from './lib/lock';
import { assertMcpSurfaceReady, parseAcceptBreaking } from './lib/mcp-preflight';
import {
  type MigrationSetCapture,
  type MigrationSetIdentity,
  parseMigrationSetCapture,
} from './lib/migration-capture';
import { writeNewMigrationCapture } from './lib/migration-capture-file';
import { verifyContainerNamespace } from './lib/mount-audit';
import { readPhase, writePhase } from './lib/phase';
import { type Observed, planSwap, type SwapPlan, type SwapStep } from './lib/reconcile';
import { mcpExposureEnabled, routedColorFromAdminConfig, siteContext } from './lib/site';
import { storedSnapshotCommand } from './lib/sqlite-probe';
import { type Color, parseStateJson, renderStateJson, type Tier } from './lib/state';
import {
  activateBlockages,
  type ActivationReceipt,
  prepareActivation,
} from './lib/step-blockage-activation';
import { runStepCodeBackfill } from './lib/step-code-backfill';
import {
  assertNoWriterBarrier,
  clearWriterBarrier,
  type WriterImage,
  type WriterIntent,
  writeWriterBarrier,
} from './lib/writer-barrier';

// No REGISTRY here, deliberately. The publish address arrives as part of
// `--image`, which is `release.json`'s `image` field passed through verbatim
// by tool-deploy — see lib/docker.ts's assertDigestPinnedRef for why a second
// default on this side was a live defect rather than a redundancy.
// The default is the environment's own address, not a literal: with a literal
// here, a dev swap that forgot to export SITE_ADDRESS would render a site
// block for `wbs.bulletpoints.club` into dev's file and Caddy would then hold
// two blocks for the live hostname, one of them pointing at dev's containers.
const SITE_ADDRESS = process.env['SITE_ADDRESS'] ?? CURRENT_ENV.siteAddress;

// Not `${ROOT}/caddy/site.caddy`: the one edge container mounts PROD's caddy
// directory, so the site file is the single environment-varying path that does
// not live under the environment's own root. lib/env.ts states that exception.
const SITE_CADDY_PATH = CURRENT_ENV.siteCaddyPath;

/**
 * Whether this environment's reviewed public MCP surface is enabled.
 *
 * Three outcomes, all fail-closed and all reached before `writeAtomic`: prod
 * never reads a marker at all, an absent dev marker is pre-cutover, and
 * anything present that is not exactly `enabled` — including a file that
 * cannot be read — stops the swap rather than rewriting the vhost without
 * knowing what it is allowed to serve.
 *
 * `layout` is a required parameter rather than a direct `CURRENT_ENV` read so
 * a test can drive it: `CURRENT_ENV` is frozen at import, so nothing else can
 * reach the environment branch, the ENOENT tolerance, or the unreadable-file
 * refusal. Required rather than `= CURRENT_ENV` (the shape `containerName` and
 * `tierEnvFiles` use in lib/docker.ts) because those have many call sites and
 * this has exactly one: a default here would be a production path no test ever
 * takes, so a mutation to the default would leave the whole suite green.
 */
export async function readMcpExposure(layout: EnvLayout): Promise<boolean> {
  if (layout.env !== 'dev') return false;
  const path = `${layout.stateDir}/mcp-exposure`;
  try {
    return mcpExposureEnabled(await Bun.file(path).text());
  } catch (e: unknown) {
    if (isFileAbsent(e)) return false;
    throw new Error(
      `cannot read ${path}; refusing to rewrite the dev vhost without its exposure state ` +
        `(${e instanceof Error ? e.message : String(e)})`,
      { cause: e },
    );
  }
}

// fe-01 is a static Caddy server with no /health route; design decision 5's
// health gate for it is "fetch / and assert 200 + a non-empty body" instead.
const HEALTH_PATH: Record<Tier, string> = { be: '/health', gw: '/health', fe: '/' };

const sh = runDockerCli;

/**
 * No app-tier ports are published to the host (design decision 1) — only
 * containers on `wbs-net` can resolve each other by container-DNS name.
 * This process runs on the bare host (`/srv/wbs/bin/swap.js`, not inside a
 * container), so it cannot reach `http://be-01-green:3100/...` by name. It
 * instead reaches the container directly by its bridge-network IP: Docker
 * routes host -> bridge-network-container traffic regardless of published
 * ports, only host -> *outside* traffic needs a publish. Verified live on
 * h2puni: `curl` to a container's bridge IP returned 200, and `ip route`
 * shows a direct kernel route to the bridge subnet — this works on the real
 * target, not just in theory.
 */
async function containerIp(name: string): Promise<string> {
  const out = await sh([
    'inspect',
    '-f',
    `{{(index .NetworkSettings.Networks "${NETWORK}").IPAddress}}`,
    name,
  ]);
  const ip = out.trim();
  if (ip === '') throw new Error(`${name} has no address on ${NETWORK}`);
  return ip;
}

/** No single poll of gw-01's drain gauge waits longer than this before being treated as unreachable. */
const ACTIVE_CONNECTIONS_TIMEOUT_MS = 5000;

/**
 * The timed part of `activeConnections`, split out so it can be unit tested
 * with a fake `fetchImpl` the way `lib/health.ts`'s `waitForHealthy` and
 * `tool-smoke/src/health.ts`'s `fetchWithTimeout` already are — every other
 * fetch in this codebase follows that `AbortController` + `setTimeout`
 * pattern; this was the one bare `fetch` left with no deadline of its own.
 *
 * Without a deadline, `drain`'s `maxWaitMs` only bounds the whole polling
 * loop (lib/drain.ts), not a single request inside it — a wedged gw-01 (TCP
 * connected, never responds) would block one poll for however long the OS's
 * own TCP timeout is, which can exceed the entire 300s drain ceiling on its
 * own, when the design intent is up to thirty ~10s-spaced polls in that
 * window.
 *
 * A poll that cannot determine the real count — timeout, network error, a
 * non-OK response — returns `Infinity`, not `0`. `drain()`'s loop keeps
 * going on anything `> 0`, so `Infinity` reads as "cannot determine, keep
 * draining": the safe direction. Returning `0` here would make an
 * unreachable gw-01 look fully drained after a single failed poll and let
 * the swap proceed straight to `revoke-alias`/`stop-blue` while real
 * connections might still be open on it. A malformed-but-successful
 * response (200, JSON, no `activeConnections` field) is a different,
 * unrelated case and keeps its prior behaviour of counting as `0`.
 */
export async function pollActiveConnections(
  url: string,
  fetchImpl: typeof fetch = fetch,
  timeoutMs: number = ACTIVE_CONNECTIONS_TIMEOUT_MS,
): Promise<number> {
  const ctl = new AbortController();
  const timer = setTimeout(() => {
    ctl.abort();
  }, timeoutMs);
  try {
    const res = await fetchImpl(url, { signal: ctl.signal });
    if (!res.ok) {
      console.warn(`[swap-gw] drain poll against ${url} returned HTTP ${String(res.status)}`);
      return Infinity;
    }
    const body = (await res.json()) as { activeConnections?: unknown };
    return typeof body.activeConnections === 'number' ? body.activeConnections : 0;
  } catch (e: unknown) {
    console.warn(
      `[swap-gw] drain poll against ${url} failed or timed out — treating as "cannot ` +
        `determine, keep draining": ${e instanceof Error ? e.message : String(e)}`,
    );
    return Infinity;
  } finally {
    clearTimeout(timer);
  }
}

/** One gauge, read off gw-01's own in-memory counters (see below). */
async function activeConnections(container: string): Promise<number> {
  const ip = await containerIp(container);
  return pollActiveConnections(`http://${ip}:${String(PORT.gw)}/metrics/snapshot`);
}

/**
 * Item 4's fix: a bounded settle held before `be`'s `revoke-alias`.
 *
 * `caddy reload` (the step immediately before this one runs) is graceful for
 * HTTP — a request already in flight when it runs keeps being served by
 * whatever upstream Caddy had already picked for it, which can still be the
 * OUTGOING colour for as long as that one request takes to finish. `be` has
 * no drain step the way `gw` does (see the `'drain'` case below, and
 * lib/docker.ts's revokeAliasCommands doc comment for the full picture), so
 * revoking the outgoing colour's `be-01.internal` alias immediately after
 * reload can cut a request reload's own graceful handling was still trying
 * to let finish.
 *
 * This is a fixed pause, not a real drain: be-01 exposes no equivalent to
 * gw-01's `/metrics/snapshot` activeConnections gauge (`activeConnections`
 * above is gw-specific — be-01's own request lifecycle is not instrumented),
 * so there is nothing for this process to poll to zero. A fixed pause bounds
 * the window to something short instead of leaving it open indefinitely; it
 * does NOT close it to zero — a request slower than this can still be cut.
 * 5s is comfortably longer than a normal be-01 request and short enough not
 * to meaningfully lengthen a `be` swap.
 */
const BE_REVOKE_ALIAS_SETTLE_MS = 5_000;

async function sleep(ms: number): Promise<void> {
  await new Promise<void>((resolve) => {
    setTimeout(resolve, ms);
  });
}

/**
 * `null` means "not there, or unreadable" (first deploy, or a transient
 * read failure) — distinct from `''`, a file that is genuinely present and
 * empty. Collapsing both to `''` (the previous behaviour) made `abortSwap`'s
 * `siteTextBefore !== null` guard pass for a swap that never had a real
 * previous config to go back to, which is exactly the case that must NOT be
 * restored — see `shouldRestoreSiteCaddy`.
 */
export async function readSiteCaddy(path: string = SITE_CADDY_PATH): Promise<string | null> {
  const f = Bun.file(path);
  if (!(await f.exists())) return null;
  try {
    return await f.text();
  } catch {
    return null;
  }
}

/**
 * Whether `abortSwap` should write `siteTextBefore` back out and reload it.
 *
 * `null` (missing/unreadable) and `''` (present but empty) are both "there
 * is no previous config to restore" — and restoring either would write out
 * a `site.caddy` with NO servers in it. `/srv/wbs/caddy/Caddyfile` is
 * literally `import site.caddy`, so that takes down the app site AND the
 * registry block together, and leaves the empty file on disk as a landmine
 * for the next Caddy restart or container recreate. A missing previous
 * config is not something to restore; it is something to leave alone.
 */
export function shouldRestoreSiteCaddy(siteTextBefore: string | null): boolean {
  return siteTextBefore !== null && siteTextBefore.length > 0;
}

/**
 * Registry preflight — design decision 10's "SSH, registry, or registry auth
 * unavailable at start: abort before anything starts. Nothing changed."
 *
 * Runs before the lock is even taken, and `tool-deploy` runs it for *every*
 * tier before executing any of them, so a bad registry cannot leave a
 * half-deployed stack behind. Previously the first symptom of an unreachable
 * or unauthenticated registry was `docker compose up --pull always` failing
 * inside `start-green` — mid-swap, with a partially-created container to
 * clean up.
 */
async function preflightRegistry(image: string): Promise<void> {
  try {
    await sh(manifestInspectArgs(image));
  } catch (e: unknown) {
    throw new Error(
      `registry preflight failed for ${image} — aborting before anything starts.\n` +
        '  This host must be able to reach the registry and authenticate to it\n' +
        '  (docker login <registry>; see tools/tool-bootstrap/src/configure.sh).\n' +
        `  Underlying error: ${e instanceof Error ? e.message : String(e)}`,
      { cause: e },
    );
  }
}

/**
 * `caddy reload` exits 0 whenever the config it's told to load (its own
 * `Caddyfile`, per the fixed `--config` flag above) is syntactically valid —
 * NOT whenever routing actually changed. If `Caddyfile` doesn't `import
 * site.caddy` at all (verified live: this was exactly what happened before
 * a real Caddyfile was provisioned — reload kept "succeeding" while Caddy
 * silently kept serving deploy/compose/Caddyfile.bootstrap's placeholder
 * forever), the swap reports success and nothing is actually routed. Rather
 * than trust the exit code, read Caddy's own admin API back — the live,
 * currently-active config, not the file on disk — and assert it actually
 * mentions the container this reload was supposed to route to. `wget` (not
 * `curl`) because `caddy:2-alpine`'s base image ships BusyBox wget, not
 * curl; verified live. `127.0.0.1`, not `localhost`: the container's
 * `/etc/hosts` maps `localhost` to both `127.0.0.1` and `::1`, Caddy's
 * admin API only binds the IPv4 address, and BusyBox wget's `localhost`
 * lookup tries `::1` first and reports connection-refused without falling
 * back — verified live (identical command, `localhost` fails, `127.0.0.1`
 * succeeds against the same running admin API).
 */
async function currentCaddyConfig(): Promise<string> {
  return sh(['exec', EDGE_CONTAINER, 'wget', '-qO-', 'http://127.0.0.1:2019/config/']);
}

/**
 * Which colour Caddy is ACTUALLY serving for each tier, right now.
 *
 * This replaces reading the rendered `site.caddy` off disk, and the
 * distinction is not academic. `render-route` writes that file *before*
 * `reload` runs — it has to, since reload's whole job is to load it — so any
 * failure or kill in between leaves the file naming green while Caddy is
 * still serving blue. `observe()` used to read that file, `resolveLiveColor`
 * trusts routing unconditionally, and so the next deploy would plan
 * `green -> blue` and, as its very FIRST step, recreate the container serving
 * production, with a new digest and no health gate in front of it. The
 * inverted window was the exact scenario decision 6 introduced "the rendered
 * Caddy config is the source of truth" to prevent, and reading the file
 * quietly reintroduced it: the file is the *input* to routing, not routing.
 *
 * Caddy's admin API reports the config it has loaded, which cannot be ahead of
 * reality the way the file can. That is the version of decision 6 that is
 * actually true, so it is what `observe()` and `render-route` both read.
 *
 * Chosen over the alternative fix — roll `site.caddy` back to its previous
 * contents when the reload fails — because rollback only covers the failures
 * this process survives to handle. A SIGKILL, an OOM kill, or the box losing
 * power between the write and the reload all leave the file inverted with no
 * `catch` block ever running, and those are the same signals that motivated
 * the `flock` rewrite in lib/lock.ts. Reading live routing has no such window:
 * there is no moment at which the answer is derived from something that has
 * not happened yet. (`abortSwap` restores the file anyway, so an operator
 * reading it is not misled either — but correctness does not depend on that
 * having run.)
 *
 * If Caddy is down this throws rather than falling back to the file. That is
 * deliberate: the fallback would be exactly the stale, possibly-inverted
 * source this exists to stop trusting, and it would be consulted precisely
 * when things are already wrong. A swap cannot complete without Caddy anyway —
 * `reload` targets it — so refusing to plan one costs nothing real and keeps
 * decision 10's "abort before anything starts" honest.
 */
async function liveRoutedColors(): Promise<Record<Tier, Color | null>> {
  let config: string;
  try {
    config = await currentCaddyConfig();
  } catch (e: unknown) {
    throw new Error(
      "cannot read Caddy's live admin config, so the colour actually being served is " +
        'unknown — refusing to plan a swap from the possibly-stale site.caddy file ' +
        '(design decision 6). Is the caddy container up?\n' +
        `  Underlying error: ${e instanceof Error ? e.message : String(e)}`,
      { cause: e },
    );
  }
  // The admin dump is every site on the host at once, so each tier is read
  // from the route that matches THIS environment's address. Reading it as flat
  // text meant dev's block and prod's block were one search space.
  return {
    be: routedColorFromAdminConfig('be', SITE_ADDRESS, config),
    gw: routedColorFromAdminConfig('gw', SITE_ADDRESS, config),
    fe: routedColorFromAdminConfig('fe', SITE_ADDRESS, config),
  };
}

/**
 * ENOENT means the file is genuinely absent — a tier that has never been
 * deployed — which is the one case this reader is meant to tolerate. Every
 * other errno is a file that exists and could not be read.
 */
export function isFileAbsent(e: unknown): boolean {
  return e !== null && typeof e === 'object' && 'code' in e && e.code === 'ENOENT';
}

/**
 * The recorded colour, or a thrown error naming why it could not be trusted.
 *
 * Absent and unreadable used to collapse to the same `null`, and `null` means
 * "never deployed" to `resolveLiveColor`. So a state file that merely could not
 * be opened — a bad mode, a directory in its place — read as a fresh install,
 * and the planner would choose blue without knowing whether blue was already
 * serving. This is the same defect `readRemoteState` had in tool-deploy, in the
 * file that decides which colour to tear down.
 *
 * Split from the IO so it can be tested without a filesystem.
 */
export function parseRecordedColor(path: string, raw: string): Color {
  try {
    return parseStateJson(raw).activeColor;
  } catch (e: unknown) {
    throw new Error(
      `${path} is present but is not valid state JSON ` +
        `(${e instanceof Error ? e.message : String(e)}) — refusing rather than ` +
        'treating it as never-deployed, which would let a swap pick a colour ' +
        'that may already be serving.',
      { cause: e },
    );
  }
}

async function readRecordedColor(tier: Tier): Promise<Color | null> {
  const path = `${ROOT}/state/${tier}.json`;
  let raw: string;
  try {
    raw = await Bun.file(path).text();
  } catch (e: unknown) {
    if (isFileAbsent(e)) return null;
    throw new Error(
      `${path} exists but could not be read ` +
        `(${e instanceof Error ? e.message : String(e)}) — refusing rather than ` +
        'treating it as never-deployed.',
      { cause: e },
    );
  }
  return parseRecordedColor(path, raw);
}

async function observe(tier: Tier): Promise<Observed> {
  const psOutput = await sh(['ps', '--format', '{{.Names}}']);
  const routed = await liveRoutedColors();
  return {
    routedColor: routed[tier],
    runningColors: psColorsFrom(psOutput, tier),
    recordedColor: await readRecordedColor(tier),
    phase: await readPhase(`${ROOT}/state/${tier}.phase`),
  };
}

async function reloadCaddy(): Promise<void> {
  // `docker exec <container>`, not `compose exec caddy`. The edge is shared by
  // every environment and owned by prod's Compose project, so resolving it
  // through the deploying environment's project only works for prod. See
  // EDGE_CONTAINER.
  await sh(['exec', EDGE_CONTAINER, 'caddy', 'reload', '--config', '/etc/caddy/Caddyfile']);
}

/** IO seams for the start-green step's preflight and side effects. */
export interface StartGreenDeps {
  readonly oidcEnvPath: string | null;
  readText: (path: string) => Promise<string>;
  writePhaseFile: (path: string, phase: 'preparing') => Promise<void>;
  writeAtomicFile: (path: string, text: string, mode?: number) => Promise<void>;
  runDocker: RunDocker;
}

const START_GREEN_DEPS: StartGreenDeps = {
  oidcEnvPath: CURRENT_ENV.oidcEnvPath,
  readText: (path) => Bun.file(path).text(),
  writePhaseFile: writePhase,
  writeAtomicFile: writeAtomic,
  runDocker: sh,
};

/**
 * Validates every operator-authored env file before recording a phase or
 * starting the idle colour, then performs the start-green side effects.
 */
export async function startGreen(
  tier: Tier,
  to: Color,
  image: string,
  phasePath: string,
  deps: StartGreenDeps = START_GREEN_DEPS,
): Promise<void> {
  const start = await prepareGreen(tier, to, image, phasePath, deps);
  await start();
}

/** Validates and freezes all candidate configuration before the writer outage. */
export async function prepareGreen(
  tier: Tier,
  to: Color,
  image: string,
  phasePath: string,
  deps: StartGreenDeps = START_GREEN_DEPS,
): Promise<() => Promise<void>> {
  const appEnvPath = tierEnvFiles(tier)[0];
  const appEnvText = await deps.readText(appEnvPath);
  assertTierEnvAllowed(tier, appEnvText);

  // Proof: the three `startGreen env preflight` cases observe only the app
  // and OIDC reads when that file is absent, unreadable, or carries PORT.
  // Moving this below the phase/Compose calls makes their event assertions red.
  let oidcEnvText: string | null = null;
  if (deps.oidcEnvPath !== null && (tier === 'be' || tier === 'gw')) {
    oidcEnvText = await deps.readText(deps.oidcEnvPath);
    assertOidcEnvAllowed(oidcEnvText);
  }
  const sharedEnvText = tierHasSecrets(tier) ? await deps.readText(SHARED_ENV_PATH) : null;
  // Proof: skipping this call made all seven refusals in `startGreen
  // required-key preflight` fail (67 pass, 7 fail, 2026-09-29): with GW_URL,
  // JWT_SIGNING_KEY_CURRENT or AUTH_AUDIENCE absent, or AUTH_MODE=local, the
  // swap wrote the phase and ran Compose instead of refusing.
  assertTierEnvComplete(
    tier,
    { appEnvText, sharedEnvText, oidcEnvText },
    { ...CURRENT_ENV, oidcEnvPath: deps.oidcEnvPath },
  );

  const secrets = sharedEnvText === null ? null : deriveTierSecrets(tier, sharedEnvText);
  const compose = renderTemplate(tierComposeTmpl, tierComposeContext(tier, to, image));
  return async () => {
    await deps.writePhaseFile(phasePath, 'preparing');
    if (secrets !== null) await deps.writeAtomicFile(tierSecretsFile(tier), secrets, 0o600);
    await deps.writeAtomicFile(tierComposeFile(tier, to), compose);
    await deps.runDocker(composeUpArgs(tier, to));
  };
}

/** One fully validated candidate, bound to its effective database and private config snapshot. */
export interface PreparedBackend {
  start: () => Promise<void>;
  startMaintenance: () => Promise<string>;
  verifyMaintenance: (identity: string, signal?: AbortSignal) => Promise<void>;
  snapshots: { application: BackendSnapshot; maintenance: BackendSnapshot };
  imageId: string;
  databasePath: string;
  databaseHostPath: string;
}

/** Pull/config/environment preflight finishes while the previous backend still serves. */
export async function prepareBackend(
  tier: Tier,
  to: Color,
  image: string,
  phasePath: string,
  deps: StartGreenDeps & {
    databaseHostRoot?: string;
    resolveMount?: (path: string) => Promise<string>;
  } = START_GREEN_DEPS,
): Promise<PreparedBackend> {
  const databasePaths: string[] = [];
  const mergedConfigurations: string[] = [];
  const prepare = await prepareGreen(tier, to, image, phasePath, {
    ...deps,
    readText: async (path) => {
      const contents = await deps.readText(path);
      if (path === tierEnvFiles('be')[0]) {
        const configuredPath = envValuesOf(contents).get('DB_PATH');
        if (configuredPath === undefined) throw new Error('backend DB_PATH is absent');
        databasePaths.push(configuredPath);
      }
      return contents;
    },
    writePhaseFile: () => Promise.resolve(),
    runDocker: async () => {
      const merged = await deps.runDocker([
        'compose',
        '-f',
        `${ROOT}/base.yml`,
        '-f',
        tierComposeFile(tier, to),
        'config',
        '--format',
        'json',
      ]);
      mergedConfigurations.push(merged);
      return merged;
    },
  });
  const databasePath = databasePaths.at(0);
  // Proof: omitting mount-path validation failed the outside-DB_PATH preflight negative.
  if (
    databasePath === undefined ||
    !/^\/data\/[A-Za-z0-9_./-]+$/.test(databasePath) ||
    databasePath.includes('..')
  )
    throw new Error('backend DB_PATH is outside the mounted data directory');
  // Proof: bypassing this read-only boundary admitted absent/corrupt/empty-ledger databases; all three negatives failed.
  const sqlite = new Database(`${deps.databaseHostRoot ?? ROOT}${databasePath}`, {
    readonly: true,
    create: false,
  });
  try {
    const checks = sqlite.query<{ quick_check: string }, []>('PRAGMA quick_check').all();
    const ledger = sqlite
      .query<{ count: number }, []>('SELECT count(*) AS count FROM __drizzle_migrations')
      .get();
    if (
      checks.length !== 1 ||
      checks[0]?.quick_check !== 'ok' ||
      ledger === null ||
      ledger.count <= 0
    )
      throw new Error(
        'backend database preflight did not verify integrity and a nonempty migration ledger',
      );
  } finally {
    sqlite.close();
  }
  await prepare();
  const merged = mergedConfigurations.at(0);
  if (merged === undefined)
    throw new Error('backend Compose preflight has no merged configuration');
  const resolveMount = deps.resolveMount ?? realpath;
  const configuredHostPath = await resolveMount(`${deps.databaseHostRoot ?? ROOT}${databasePath}`);
  const effective = await inspectBackendConfig(merged, to, image, resolveMount);
  // Proof: omitting identity equality admitted a different candidate file bind after app preflight; its negative failed.
  if (effective.databasePath !== databasePath || effective.databaseHostPath !== configuredHostPath)
    throw new Error('candidate effective database differs from validated database identity');
  const attempt = randomUUID();
  const serviceName = containerName(tier, to);
  const imageId = (await deps.runDocker(['image', 'inspect', '--format', '{{.Id}}', image])).trim();
  // Proof: omitting this check admitted the absent-image preflight negative before writer stop.
  if (!/^sha256:[a-f0-9]{64}$/.test(imageId))
    throw new Error('candidate local image identity is malformed');
  const imageDirectory: unknown = JSON.parse(
    await deps.runDocker(['image', 'inspect', '--format', '{{json .Config.WorkingDir}}', image]),
  );
  // Proof: omitting this check admitted absent image metadata even with a valid service workdir.
  if (typeof imageDirectory !== 'string')
    throw new Error('candidate image working directory is malformed');
  const resolved = backendWorkingDirectory(merged, serviceName, imageDirectory);
  const application = resolved.replaceAll('$', () => '$$');
  const maintenance = maintenanceConfig(resolved, serviceName).replaceAll('$', () => '$$');
  const freeze = async (mode: string, contents: string): Promise<BackendSnapshot> => {
    const path = `${CURRENT_ENV.stateDir}/backend-${to}-${attempt}-${mode}.compose.json`;
    await deps.writeAtomicFile(path, contents, 0o600);
    return { path, sha256: createHash('sha256').update(contents).digest('hex') };
  };
  const snapshots = {
    application: await freeze('application', application),
    maintenance: await freeze('maintenance', maintenance),
  };
  const startSnapshot = async (snapshot: BackendSnapshot): Promise<void> => {
    const retained = await deps.readText(snapshot.path);
    // Proof: altered private snapshot negative refuses before Compose can read replacement bytes.
    if (createHash('sha256').update(retained).digest('hex') !== snapshot.sha256)
      throw new Error('backend private snapshot hash differs');
    await deps.runDocker(backendStartArgs(snapshot.path, serviceName, ROOT));
  };
  const verifyMaintenance = async (identity: string, signal?: AbortSignal): Promise<void> => {
    assertMaintenanceContainer(
      // Proof: omitting signal forwarding let the prepared-maintenance aborted observation return success.
      await deps.runDocker(['inspect', '--format', '{{json .}}', identity], signal),
      identity,
      imageId,
      maintenanceConfig(resolved, serviceName),
      serviceName,
    );
  };
  return {
    ...effective,
    snapshots,
    imageId,
    verifyMaintenance,
    startMaintenance: async () => {
      await startSnapshot(snapshots.maintenance);
      const identity = (
        await deps.runDocker(['inspect', '--format', '{{.Id}}', serviceName])
      ).trim();
      await verifyMaintenance(identity);
      return identity;
    },
    start: async () => {
      await deps.writePhaseFile(phasePath, 'preparing');
      await startSnapshot(snapshots.application);
    },
  };
}

// Gateway/frontend steps at or before `reload` retain legacy cleanup. Backend
// transitions with durable writer intent use the separate no-rollback failure branch.
// Nothing client-facing has
// switched over yet (or, for `reload` itself, the switch is what's failing).
// A failure anywhere in this window must delegate to `abortSwap`. Steps after
// `reload` (`drain`, `revoke-alias`, `stop-blue`, `stored-vocabularies-after-stop`,
// `backfill-step-codes`, `commit`) are NOT reversible
// by this mechanism: routing has already moved to `to`, which is now the
// legitimately live colour, so rolling back to `from` would be exactly
// backwards. See the boundary enforced in `execute`'s per-step try/catch.
const ABORTABLE_STEPS: ReadonlySet<SwapStep> = new Set<SwapStep>([
  'start-green',
  'stored-vocabularies',
  'backup-db',
  'migrate',
  'health-gate',
  'grant-alias',
  'render-route',
  'reload',
]);

/**
 * The IO {@link execute} performs directly, as a seam so a test can drive the
 * steps after routing without a Docker host. Helpers it calls, such as
 * `startGreen` and `containerIp`, keep their own IO.
 */
export interface SwapExecutionIo {
  /** Production uses validated, captured env configuration; tests inject host IO only. */
  prepareBackend?: typeof prepareBackend;
  preflightBackend?: (image: string) => Promise<void>;
  /** Disposable-test budget override; production grants each activation phase 60 seconds total. */
  activationBudgetMs?: number;
  healthGate?: (container: string) => Promise<void>;
  barrierStateDir?: string;
  resolveMount?: (path: string) => Promise<string>;
  readRouting?: typeof liveRoutedColors;
  readSite?: typeof readSiteCaddy;
  readExposure?: typeof readMcpExposure;
  reload?: typeof reloadCaddy;
  readCaddyConfig?: typeof currentCaddyConfig;
  sh: RunDocker;
  /** Tests may inject the independent namespace proof; production uses exact-container metadata audit. */
  namespaceProof?: typeof verifyContainerNamespace;
  readPhase: typeof readPhase;
  writePhase: typeof writePhase;
  writeAtomic: typeof writeAtomic;
  /** Test seam for a disposable state directory; production uses the pinned environment root. */
  captureStateDir?: string;
  /** Test seam for readback faults; production reads the persisted host file. */
  readCapture?: (path: string) => Promise<string>;
  /** Test seam for durable capture failure; production exclusively publishes and syncs. */
  writeCapture?: (path: string, contents: string) => Promise<void>;
  /** Test seam for committed-capture cleanup; production unlinks the host file. */
  removeCapture?: (path: string) => Promise<void>;
}

/** Where swap copies the retained capture inside green before exact-set rollback. */
const CAPTURE_CONTAINER_DIR = '/tmp';

const PRODUCTION_SWAP_IO: SwapExecutionIo = {
  sh,
  readPhase,
  writePhase,
  writeAtomic,
  prepareBackend,
  resolveMount: realpath,
  preflightBackend: async (image) => {
    await preflightRegistry(image);
    await sh(['pull', image]);
    await liveRoutedColors();
    await readMcpExposure(CURRENT_ENV);
    const previous = await readSiteCaddy();
    if (!shouldRestoreSiteCaddy(previous))
      throw new Error('backend preflight requires readable nonempty site.caddy');
  },
};

/**
 * A closed set the database stores and a release must be able to read before
 * it may serve that database: its name in messages, the key a stored row
 * names its value by, and the recovery a refusal names.
 */
interface StoredVocabulary {
  name: string;
  key: 'type' | 'kind' | 'mode' | 'outcome' | 'unit';
  supportedCommand: (container: string) => string[];
  storedCommand: (container: string) => string[];
  recoveryCli?: string;
  runbookAnchor: string;
}

const RELATIONSHIP_TYPES_VOCABULARY: StoredVocabulary = {
  name: 'relationship types',
  key: 'type',
  supportedCommand: relationshipTypesCommand,
  storedCommand: storedRelationshipTypesCommand,
  recoveryCli: 'typed-dependency-rollback-cli.ts',
  runbookAnchor: 'typed-dependency-rollback',
};

/**
 * Work item holds (`add-work-item-statuses`). A release that cannot read
 * `work_item.hold` schedules held work as if nothing were held (ADR 0032), so
 * a stored hold it does not name refuses the swap exactly as an unknown
 * relationship type does.
 */
const HOLD_KINDS_VOCABULARY: StoredVocabulary = {
  name: 'hold kinds',
  key: 'kind',
  supportedCommand: holdKindsCommand,
  storedCommand: storedHoldsCommand,
  recoveryCli: 'work-item-status-facts-rollback-cli.ts',
  runbookAnchor: 'work-item-status-facts-rollback',
};

/**
 * Work item readiness (`add-work-item-statuses`). A release that cannot read
 * `work_item.readiness` can make a ready leaf a parent without clearing it, and
 * the status read then refuses the plan (design.md, decided after the slice 3
 * review), so a stored readiness it does not name refuses the swap too.
 */
const READINESS_VOCABULARY: StoredVocabulary = {
  name: 'readinesses',
  key: 'kind',
  supportedCommand: readinessKindsCommand,
  storedCommand: storedReadinessesCommand,
  recoveryCli: 'work-item-status-facts-rollback-cli.ts',
  runbookAnchor: 'work-item-status-facts-rollback',
};

/** Release-supported organization capacity modes, independent of stored numeric encoding. */
const CAPACITY_MODES_VOCABULARY: StoredVocabulary = {
  name: 'capacity modes',
  key: 'mode',
  supportedCommand: capacityModesCommand,
  storedCommand: storedCapacityModesCommand,
  recoveryCli: 'shared-people-rollback-cli.ts',
  runbookAnchor: 'shared-people-rollback',
};

/**
 * Attempt outcomes (`step-node-attempts`). A release that cannot read
 * `step_node_attempt.outcome` reads an ended attempt as nothing, so a stored
 * outcome it does not name refuses the swap; running attempts store none and
 * pass, and a release without the outcomes CLI passes over no attempts.
 */
const ATTEMPT_OUTCOMES_VOCABULARY: StoredVocabulary = {
  name: 'attempt outcomes',
  key: 'outcome',
  supportedCommand: attemptOutcomesCommand,
  storedCommand: storedAttemptOutcomesCommand,
  recoveryCli: 'step-node-attempt-rollback-cli.ts',
  runbookAnchor: 'step-node-attempt-rollback',
};

/** Direct sparse blockage is unreadable to older images even when progress is unchanged. */
const STEP_BLOCKAGE_VOCABULARY: StoredVocabulary = {
  name: 'step blockage kinds',
  key: 'kind',
  supportedCommand: stepBlockageKindsCommand,
  storedCommand: storedStepBlockagesCommand,
  recoveryCli: 'step-blockage-rollback-cli.ts',
  runbookAnchor: 'step-blockage-rollback',
};

/** A table with no current facts can still hold undo/redo commands an older image cannot apply. */
const STEP_BLOCKAGE_REPLAY_VOCABULARY: StoredVocabulary = {
  name: 'step blockage replay commands',
  key: 'kind',
  supportedCommand: stepBlockageReplayKindsCommand,
  storedCommand: storedStepBlockageReplayKindsCommand,
  runbookAnchor: 'step-blockage-rollback',
};

/** A prior image would interpret stored minutes as days; refuse before either migration boundary (ADR 0042). */
const ESTIMATE_UNITS_VOCABULARY: StoredVocabulary = {
  name: 'estimate units',
  key: 'unit',
  supportedCommand: estimateUnitsCommand,
  storedCommand: storedEstimateUnitsCommand,
  recoveryCli: 'estimate-unit-rollback-cli.ts',
  runbookAnchor: 'estimate-unit-rollback',
};

// Proof: `HOLD_KINDS_VOCABULARY` left out of this list made four cases fail,
// among them `refuses an image that reads no holds while holds are stored, and
// stops green` and `refuses a hold written after the first check once blue
// stops`: the swap went on to migrate over held rows; watched 2026-09-28.
// Proof: `READINESS_VOCABULARY` left out of this list made `refuses an image
// that reads no readiness while readiness is stored` fail — the swap went on to
// migrate; watched 2026-09-29.
const STORED_VOCABULARIES: readonly StoredVocabulary[] = [
  RELATIONSHIP_TYPES_VOCABULARY,
  HOLD_KINDS_VOCABULARY,
  READINESS_VOCABULARY,
  // Proof: omitting this entry fails shared-mode refusal before migration and after outgoing stop.
  CAPACITY_MODES_VOCABULARY,
  // Proof: omitting this entry made the three outcome swap cases fail —
  // `refuses an image that reads no outcomes while attempts are stored, and
  // stops green` and `refuses an outcome written after the first check once
  // blue stops` went on to migrate and commit, and `passes an image without the
  // outcomes CLI over no attempts` never read the stored outcomes; watched 2026-10-12.
  ATTEMPT_OUTCOMES_VOCABULARY,
  // Proof: entry omitted; before-migration, empty-inventory and post-stop blockage cases failed; watched 2026-10-13.
  STEP_BLOCKAGE_VOCABULARY,
  STEP_BLOCKAGE_REPLAY_VOCABULARY,
  // Proof: omitting this entry failed all three minute swap cases; watched 2026-10-12.
  ESTIMATE_UNITS_VOCABULARY,
];

/** Parses the incoming release's supported values at the Docker output boundary. */
function parseSupported(output: string, vocabulary: StoredVocabulary): string[] {
  const parsed: unknown = JSON.parse(output);
  // Proof: duplicate and empty activation capability fixtures migrated before this guard.
  if (!Array.isArray(parsed) || new Set(parsed).size !== parsed.length)
    throw new Error(`incoming release reported malformed supported ${vocabulary.name}`);
  return parsed.map((value: unknown) => {
    // Proof: disabling this type check made `rejects a non-string supported relationship type`
    // fail on `Unable to find property` for the expected malformed-output error.
    if (typeof value !== 'string' || value.length === 0)
      throw new Error(`incoming release reported malformed supported ${vocabulary.name}`);
    return value;
  });
}

interface StoredValue {
  value: string;
  count: number;
}

/** Parses distinct stored values and counts at the Docker output boundary. */
function parseStored(output: string, vocabulary: StoredVocabulary): StoredValue[] {
  const parsed: unknown = JSON.parse(output);
  if (!Array.isArray(parsed))
    throw new Error(`database reported malformed stored ${vocabulary.name}`);
  return parsed.map((row: unknown) => {
    if (row === null || typeof row !== 'object')
      throw new Error(`database reported malformed stored ${vocabulary.name}`);
    const value: unknown = Reflect.get(row, vocabulary.key);
    const count: unknown = Reflect.get(row, 'count');
    if (
      typeof value !== 'string' ||
      typeof count !== 'number' ||
      // Proof: disabling the integer check made `rejects a stored relationship with a fractional count`
      // fail: it received `stored relationship types unsupported ... FF (1.5)` instead of malformed output.
      !Number.isSafeInteger(count) ||
      count <= 0
    ) {
      throw new Error(`database reported malformed stored ${vocabulary.name}`);
    }
    return { value, count };
  });
}

/** Refuses a release that cannot read a value of `vocabulary` currently stored in the shared DB. */
async function assertSupported(
  vocabulary: StoredVocabulary,
  container: string,
  shCommand: SwapExecutionIo['sh'],
  afterStop: boolean,
): Promise<void> {
  const supported = parseSupported(
    await shCommand(vocabulary.supportedCommand(container)),
    vocabulary,
  );
  const stored = parseStored(await shCommand(vocabulary.storedCommand(container)), vocabulary);
  // Proof: replacing this comparison with `stored.filter(() => false)` made
  // `refuses FS-only code with stored FF before migration and stops green`
  // fail on `Expected value: StringContaining "FF (2)"; Unable to find property`.
  // Proof: bypassing move_progress_v1 membership before migration or after stop failed the older/prior-image refusal cases; watched 2026-10-14.
  // Proof: bypassing membership admitted delete_state_v1 before/after writer stop; both deletion admission negatives failed, watched 2026-10-14.
  // Proof: ignoring SS kept the FF pre-migration case green and failed the corresponding SS refusal.
  const unsupported = stored.filter((row) => !supported.includes(row.value));
  if (unsupported.length === 0) return;

  const values = unsupported.map((row) => `${row.value} (${String(row.count)})`).join(', ');
  const runbook = `docs/runbook-prod-deploy.md#${vocabulary.runbookAnchor}`;
  if (vocabulary.recoveryCli === undefined) {
    throw new Error(
      `stored ${vocabulary.name} unsupported by ${container}${afterStop ? ' after the outgoing colour stopped' : ''}: ${values}. ` +
        `This journal history cannot be removed by the fact rollback CLI; use a compatible image or drain it through normal journal retention. See ${runbook}`,
    );
  }
  if (afterStop) {
    throw new Error(
      `stored ${vocabulary.name} unsupported by ${container} after the outgoing colour stopped: ${values}. ` +
        `The candidate cannot be admitted and this swap cannot commit. Redeploy a release that understands these ${vocabulary.name}, ` +
        `or save and remove the rows with ${vocabulary.recoveryCli} save|remove as described in ${runbook}`,
    );
  }
  throw new Error(
    `stored ${vocabulary.name} unsupported by ${container}: ${values}. ` +
      `Save and remove these rows losslessly with ${vocabulary.recoveryCli} save|remove, ` +
      'then rerun deploy; restore after redeploying a compatible release. ' +
      `See ${runbook}`,
  );
}

/**
 * The `stored-vocabularies` steps: every {@link STORED_VOCABULARIES} entry the
 * incoming release must read. Backend plans check before migration and again
 * after migration/health, while all previous writer identities remain stopped.
 */
async function assertSupportedVocabularies(
  container: string,
  shCommand: SwapExecutionIo['sh'],
  afterStop: boolean,
): Promise<void> {
  for (const vocabulary of STORED_VOCABULARIES) {
    await assertSupported(vocabulary, container, shCommand, afterStop);
  }
}

/**
 * Reads `backup-db-cli.ts`'s one JSON line at the Docker output boundary and
 * returns the snapshot path it reports.
 *
 * @throws When the output is not that JSON, or reports a different path or no
 * migrations: a backup the swap cannot account for is no backup.
 */
export function parseBackupReport(output: string, expectedPath: string): string {
  let parsed: unknown;
  try {
    parsed = JSON.parse(output);
  } catch (cause) {
    throw new Error(`backup-db reported malformed output: ${output.slice(0, 200)}`, { cause });
  }
  const path: unknown =
    parsed !== null && typeof parsed === 'object' ? Reflect.get(parsed, 'path') : undefined;
  const migrations: unknown =
    parsed !== null && typeof parsed === 'object' ? Reflect.get(parsed, 'migrations') : undefined;
  if (path !== expectedPath || !Array.isArray(migrations) || migrations.length === 0) {
    throw new Error(
      `backup-db did not report a verified snapshot at ${expectedPath}: ${output.slice(0, 200)}`,
    );
  }
  return expectedPath;
}

/**
 * Inventories every Docker mount before an outage; only the two known backend
 * colours may hold the shared writable data bind. Canonical paths and physical
 * file identities both count as overlap. Actual private mount namespaces require
 * complete bounded metadata audits, including effective nested permissions.
 * Host Source rebinds and top-level RW flags never establish exclusion.
 */
export async function inspectBackendWriters(
  runDocker: SwapExecutionIo['sh'],
  databaseHostPath: string,
  resolveMount: (path: string) => Promise<string> = (path) => Promise.resolve(path),
  auditImage?: string,
  namespaceProof: typeof verifyContainerNamespace = verifyContainerNamespace,
): Promise<Map<string, string>> {
  const dataRoot = await resolveMount(`${ROOT}/data`);
  const listed = (
    await runDockerBefore(
      ['ps', '--all', '--quiet', '--no-trunc'],
      runDocker,
      performance.now() + 15000,
    )
  ).trim();
  if (listed === '') return new Map();
  const identities = listed.split('\n');
  if (identities.some((identity) => !/^[a-f0-9]{64}$/.test(identity)))
    throw new Error('Docker writer inventory contains malformed container identities');
  const inspected: unknown = JSON.parse(
    await runDockerBefore(['inspect', ...identities], runDocker, performance.now() + 15000),
  );
  if (!Array.isArray(inspected) || inspected.length !== identities.length)
    throw new Error('Docker writer inventory is incomplete');
  const writers = new Map<string, string>();
  const observed = new Set<string>();
  for (const container of inspected) {
    if (container === null || typeof container !== 'object')
      throw new Error('Docker writer inspection is malformed');
    const identity: unknown = Reflect.get(container, 'Id');
    const name: unknown = Reflect.get(container, 'Name');
    const mounts: unknown = Reflect.get(container, 'Mounts');
    if (
      typeof identity !== 'string' ||
      !identities.includes(identity) ||
      observed.has(identity) ||
      typeof name !== 'string' ||
      !/^\/[A-Za-z0-9][A-Za-z0-9_.-]*$/.test(name) ||
      !Array.isArray(mounts)
    )
      throw new Error('Docker writer inspection is malformed');
    observed.add(identity);
    const isBackend =
      name === `/${containerName('be', 'blue')}` || name === `/${containerName('be', 'green')}`;
    let ownsData = false;
    const databaseMounts: DatabaseMount[] = [];
    for (const mount of mounts) {
      if (mount === null || typeof mount !== 'object')
        throw new Error('Docker mount inspection is malformed');
      const source: unknown = Reflect.get(mount, 'Source');
      const writable: unknown = Reflect.get(mount, 'RW');
      const kind: unknown = Reflect.get(mount, 'Type');
      const destination: unknown = Reflect.get(mount, 'Destination');
      // Proof: omitting validation failed missing Source/RW/Type cases on the production inventory path.
      if (
        typeof source !== 'string' ||
        typeof writable !== 'boolean' ||
        typeof kind !== 'string' ||
        typeof destination !== 'string' ||
        !destination.startsWith('/') ||
        !['bind', 'volume', 'tmpfs', 'npipe', 'cluster', 'image'].includes(kind)
      )
        throw new Error('Docker mount inspection is malformed');
      // A tmpfs has no host filesystem identity and cannot alias this SQLite bind.
      // Proof: treating read-only mounts as writable failed the unrelated reader/no-stop case.
      databaseMounts.push({ type: kind, source, target: destination, writable });
      if (writable && !(kind === 'tmpfs' && source === '')) {
        if (!source.startsWith('/'))
          throw new Error('writable Docker mount has no absolute host source');
        let canonicalSource: string | null = null;
        try {
          canonicalSource = await resolveMount(source);
        } catch (cause) {
          if (
            !(cause instanceof Error) ||
            !('code' in cause) ||
            !['EACCES', 'ENOENT'].includes(String(cause.code))
          )
            throw cause;
          // Host Source may be hidden/replaced or inaccessible. Actual namespace proof below is mandatory.
        }
        if (
          canonicalSource !== null &&
          (canonicalSource === dataRoot ||
            canonicalSource.startsWith(`${dataRoot}/`) ||
            dataRoot.startsWith(`${canonicalSource.replace(/\/$/, '')}/`) ||
            databaseHostPath === canonicalSource ||
            databaseHostPath.startsWith(`${canonicalSource.replace(/\/$/, '')}/`))
        )
          ownsData = true;
        else if (!isBackend && canonicalSource !== null) {
          const sourceIdentity = await stat(canonicalSource, { bigint: true });
          if (sourceIdentity.isFile())
            for (const suffix of ['', '-wal', '-shm', '-journal']) {
              let familyIdentity: BigIntStats;
              try {
                familyIdentity = await stat(`${databaseHostPath}${suffix}`, { bigint: true });
              } catch (cause) {
                if (
                  suffix !== '' &&
                  cause instanceof Error &&
                  'code' in cause &&
                  cause.code === 'ENOENT'
                )
                  continue;
                throw cause;
              }
              if (!familyIdentity.isFile())
                throw new Error('database family physical identity is not a regular file');
              if (
                sourceIdentity.dev === familyIdentity.dev &&
                sourceIdentity.ino === familyIdentity.ino
              )
                ownsData = true;
            }
        }
      }
    }
    // Proof: omitting this refusal admitted unmanaged writable directory/file/ancestor binds; all three negatives failed.
    if (ownsData && !isBackend)
      throw new Error(`unmanaged database writer ${identity}; explicit recovery required`);
    if (!isBackend) {
      if (databaseMounts.length > 0) {
        if (auditImage === undefined)
          throw new Error('namespace audit requires a pinned local candidate image');
        await namespaceProof(
          container,
          databaseMounts.map((mount) => mount.target),
          databaseHostPath,
          auditImage,
          runDocker,
        );
      }
      continue;
    }
    const config: unknown = Reflect.get(container, 'Config');
    const environment: unknown =
      config !== null && typeof config === 'object' ? Reflect.get(config, 'Env') : undefined;
    if (
      !Array.isArray(environment) ||
      environment.some((entry: unknown) => typeof entry !== 'string')
    )
      throw new Error('backend environment inspection is malformed');
    const paths: string[] = [];
    for (const entry of environment) {
      if (typeof entry !== 'string') throw new Error('backend environment inspection is malformed');
      if (entry.startsWith('DB_PATH=')) paths.push(entry.slice(8));
    }
    const databasePath = paths.at(0);
    if (paths.length !== 1 || databasePath === undefined)
      throw new Error('backend DB_PATH inspection is missing or ambiguous');
    const actualDatabase = await resolveDatabaseHost(databasePath, databaseMounts, resolveMount);
    // Proof: omitting file equality admitted outgoing filename/live-mount and idle-file mismatches; all three negatives failed before stop.
    if (actualDatabase !== databaseHostPath)
      throw new Error(`backend ${identity} database identity differs from candidate`);
    if (auditImage === undefined)
      throw new Error('managed namespace audit requires a pinned candidate image');
    await namespaceProof(
      container,
      databaseMounts.map((mount) => mount.target),
      databaseHostPath,
      auditImage,
      runDocker,
      databasePath,
    );
    if (writers.has(name.slice(1)))
      throw new Error('Docker writer inventory repeats a backend name');
    writers.set(name.slice(1), identity);
  }
  return writers;
}

/**
 * Read-only admission proof before candidate boot or attended recovery. Both colours and every known
 * writer must be stopped. Independently observes exact candidate/previous dependency
 * capabilities without DB access, then requires coordinator-proven DISABLED/no-edge dependency authority.
 * The candidate independently inventories the database;
 * both candidate and previous digest must independently understand every stored vocabulary,
 * including fact kinds and journal capabilities, before maintenance or migration.
 * Null predecessor is reserved for a proven first installation: no managed backend writer,
 * a capable candidate, and fully migrated dormant dependency authority. Dependency ENABLED always refuses.
 * This proof grants no write authority and never restarts a container.
 */
export async function checkBackendRecovery(
  previousImage: string | null,
  candidateImage: string,
  databasePath: string,
  runDocker: SwapExecutionIo['sh'],
  resolveMount: (path: string) => Promise<string> = (path) => Promise.resolve(path),
  namespaceProof: typeof verifyContainerNamespace = verifyContainerNamespace,
): Promise<void> {
  if (previousImage !== null) assertDigestPinnedRef(previousImage, 'be');
  assertDigestPinnedRef(candidateImage, 'be');
  await runDockerBefore(
    ['image', 'inspect', '--format', '{{.Id}}', candidateImage],
    runDocker,
    performance.now() + 15000,
  );
  if (!/^\/data\/[A-Za-z0-9_./-]+$/.test(databasePath) || databasePath.includes('..'))
    throw new Error('recovery DB_PATH is outside the mounted data directory');
  // Validate the family through the same directory mapping the probe uses.
  // Proof: omitting this resolution admitted alias.db while wbs.db-wal held SS;
  // both managed-writer and no-container recovery negatives failed before probes.
  const expectedDatabase = await resolveDatabaseHost(
    databasePath,
    [
      {
        type: 'bind',
        source: `${ROOT}/data`,
        target: '/data',
        writable: true,
      },
    ],
    resolveMount,
  );
  // Proof: removing this probe failed both standalone malformed-image refusals (2026-10-22).
  await probeDependencyCapabilities(candidateImage, previousImage, runDocker);
  const writers = await inspectBackendWriters(
    runDocker,
    expectedDatabase,
    resolveMount,
    candidateImage,
    namespaceProof,
  );
  // Proof: omitting this refusal admitted a backend appearing after first-install preflight; the ordinary first-late-writer negative failed.
  if (previousImage === null && writers.size !== 0)
    throw new Error('first backend install requires no existing backend writer');
  for (const identity of writers.values()) await assertContainerStopped(identity, runDocker);
  // Proof: omission reached maintenance in ordinary dependency-before and passed installed source/built ENABLED recovery.
  await admitDormantDependencies(candidateImage, databasePath, runDocker);
  const oneOff = (image: string, command: string[]): string[] => [
    'run',
    '--rm',
    '--pull',
    'never',
    '--network',
    'none',
    '--mount',
    `type=bind,source=${ROOT}/data,target=/data,readonly,bind-propagation=rprivate,bind-recursive=readonly`,
    '-e',
    `DB_PATH=${databasePath}`,
    '--entrypoint',
    command[0] ?? '',
    image,
    ...command.slice(1),
  ];
  for (const vocabulary of STORED_VOCABULARIES) {
    // Proof: substituting the rollback observation failed all asymmetric candidate cases and every both-capable image-observation control.
    const candidateSupported = parseSupported(
      await runDocker(oneOff(candidateImage, vocabulary.supportedCommand('recovery').slice(2))),
      vocabulary,
    );
    // Proof: substituting the candidate observation failed all asymmetric rollback cases and the independent image-observation controls.
    const rollbackSupported =
      previousImage === null
        ? null
        : parseSupported(
            await runDocker(
              oneOff(previousImage, vocabulary.supportedCommand('recovery').slice(2)),
            ),
            vocabulary,
          );
    const stored = parseStored(
      // Proof: bypassing the snapshot here made all three production admission
      // clean/retained-WAL fixtures fail on readonly opening or source SHM mutation.
      await runDocker(
        oneOff(
          candidateImage,
          storedSnapshotCommand(vocabulary.storedCommand('recovery').slice(2)),
        ),
      ),
      vocabulary,
    );
    if (previousImage === null && vocabulary === STEP_BLOCKAGE_REPLAY_VOCABULARY) {
      // Proof: bypassing capability/ENABLED refusals separately admitted incapable candidate or ENABLED authority without rollback in ordinary first-install negatives.
      if (!candidateSupported.includes('step_blockage_activation_v1'))
        throw new Error(
          'first backend install requires step_blockage_activation_v1 candidate capability',
        );
      if (stored.some((row) => row.value === 'step_blockage_activation_v1'))
        throw new Error('enabled step blockage authority requires a rollback image');
    }
    if (rollbackSupported !== null) {
      const unsupported = stored.filter((row) => !rollbackSupported.includes(row.value));
      // Proof: bypassing rollback membership failed each asymmetric ordinary complete-vocabulary rollback negative before maintenance.
      if (unsupported.length > 0)
        throw new Error(
          `recovery image cannot read stored ${vocabulary.name}: ${unsupported.map((row) => `${row.value} (${String(row.count)})`).join(', ')}`,
        );
    }
    const unsupportedCandidate = stored.filter((row) => !candidateSupported.includes(row.value));
    // Proof: bypassing candidate membership failed each asymmetric ordinary complete-vocabulary candidate negative before maintenance.
    if (unsupportedCandidate.length > 0)
      throw new Error(
        `candidate image cannot read stored ${vocabulary.name}: ${unsupportedCandidate.map((row) => `${row.value} (${String(row.count)})`).join(', ')}`,
      );
  }
}

/**
 * Captures the outgoing container's pinned reference and verifies that Docker resolves it to
 * that container's immutable image ID. Re-read after writer stop before compatibility admission.
 */
async function readWriterImage(
  containerId: string,
  runDocker: SwapExecutionIo['sh'],
): Promise<WriterImage> {
  const inspected: unknown = JSON.parse(
    await runDockerBefore(
      ['inspect', '--type', 'container', containerId],
      runDocker,
      performance.now() + 15000,
    ),
  );
  // Proof: removing the array/object checks separately failed ordinary array-like and null-container image observation negatives.
  if (!Array.isArray(inspected) || inspected.length !== 1)
    throw new Error('outgoing backend image inspection is malformed');
  const container: unknown = inspected[0];
  if (container === null || typeof container !== 'object')
    throw new Error('outgoing backend image inspection is malformed');
  const identity: unknown = Reflect.get(container, 'Id');
  const imageId: unknown = Reflect.get(container, 'Image');
  const config: unknown = Reflect.get(container, 'Config');
  const image: unknown =
    config !== null && typeof config === 'object' ? Reflect.get(config, 'Image') : undefined;
  // Proof: removing exact container identity or image-ID format separately admitted wrong-container or mutually malformed image IDs in ordinary deployment.
  if (
    identity !== containerId ||
    typeof imageId !== 'string' ||
    !/^sha256:[0-9a-f]{64}$/.test(imageId) ||
    typeof image !== 'string'
  )
    throw new Error('outgoing backend image identity is missing or malformed');
  try {
    // Proof: removing pinned-reference validation let mutable-ref proceed to writer stop; its ordinary preflight negative failed.
    assertDigestPinnedRef(image, 'be');
  } catch (cause) {
    throw new Error('outgoing backend image is not pinned to a backend digest', { cause });
  }
  const pinned: unknown = JSON.parse(
    await runDockerBefore(
      ['image', 'inspect', '--format', '{{json .}}', image],
      runDocker,
      performance.now() + 15000,
    ),
  );
  // Proof: removing this comparison admitted a pinned reference resolving to another image; ordinary wrong-pinned-id failed.
  if (pinned === null || typeof pinned !== 'object' || Reflect.get(pinned, 'Id') !== imageId)
    throw new Error('outgoing backend image digest resolves to another image ID');
  return { containerId, image, imageId };
}

/** Exact container identity and stopped state must both be observed after Docker stop. */
export async function assertContainerStopped(
  container: string,
  runDocker: SwapExecutionIo['sh'],
): Promise<void> {
  const reported: unknown = JSON.parse(
    await runDocker(['inspect', '--format', '{{json .}}', container]),
  );
  if (reported === null || typeof reported !== 'object')
    throw new Error('stopped container inspection is malformed');
  const identity: unknown = Reflect.get(reported, 'Id');
  const state: unknown = Reflect.get(reported, 'State');
  // Proof: omitting validation admitted running/wrong-ID/paused/restarting/malformed states; six negatives failed.
  if (
    typeof identity !== 'string' ||
    !/^[a-f0-9]{64}$/.test(identity) ||
    (/^[a-f0-9]{64}$/.test(container) && identity !== container) ||
    state === null ||
    typeof state !== 'object' ||
    Reflect.get(state, 'Running') !== false ||
    Reflect.get(state, 'Paused') !== false ||
    Reflect.get(state, 'Restarting') !== false ||
    !['exited', 'created'].includes(String(Reflect.get(state, 'Status')))
  ) {
    throw new Error(`container ${container} is not proven stopped`);
  }
}

export async function execute(
  plan: SwapPlan,
  image: string,
  sha: string,
  io: SwapExecutionIo = PRODUCTION_SWAP_IO,
  activateStepBlockage = false,
  acceptBreaking: readonly string[] = [],
): Promise<void> {
  return withEdgeAdmission(() =>
    executeAdmitted(plan, image, sha, io, activateStepBlockage, acceptBreaking),
  );
}

/** Runs only inside the retained joint edge interval owned by {@link execute}. */
async function executeAdmitted(
  plan: SwapPlan,
  image: string,
  sha: string,
  io: SwapExecutionIo,
  activateStepBlockage: boolean,
  acceptBreaking: readonly string[],
): Promise<void> {
  // Proof: bypassing this guard let direct fence-present executions write commit/config state; 32 refusal tests failed.
  await assertNoGatewayFence(io.barrierStateDir ?? CURRENT_ENV.stateDir);
  await assertNoBackendFence(io.barrierStateDir ?? CURRENT_ENV.stateDir);
  const { tier, from, to } = plan;
  // Proof: omitted the tier guard; the non-backend activation plan reached preflight instead of its named refusal.
  if (activateStepBlockage && tier !== 'be') throw new Error('activation requires only be');
  let activationReceipt: ActivationReceipt | null = null;
  const phasePath = `${ROOT}/state/${tier}.phase`;
  const greenName = containerName(tier, to);

  const barrierRoot = io.barrierStateDir ?? CURRENT_ENV.stateDir;
  let backendPrepared: PreparedBackend | null = null;
  let writerIntent: WriterIntent | null = null;
  let writerStopped = false;
  let stopProven = false;
  let possiblyExposed = false;
  let maintenanceId: string | null = null;
  let maintenanceStopped = false;
  let migrationCompleted = false;
  // Captured before this attempt writes anything, so an abort can put the
  // phase marker back to exactly what it said before — it must never
  // contradict be.json, which an aborted swap also leaves untouched.
  const phaseBefore = await io.readPhase(phasePath);

  // Undo state for the abort paths below. Both start "nothing to undo" and
  // are set at the exact point the corresponding action becomes undoable.
  let aliasMovedToGreen = false;
  let siteTextBefore: string | null = null;
  /** Persisted before migration; kept when green is stopped so manual recovery stays possible. */
  let migrationCapture: {
    path: string;
    containerPath: string;
    identity: MigrationSetIdentity;
    captured: MigrationSetCapture;
    serialized: string;
    databasePath: string;
  } | null = null;

  /**
   * Design decision 10's abort rows, which were previously undelivered:
   *
   * | Migration step fails | Stop green, abort. Blue untouched and un-migrated. |
   * | `caddy reload` fails | Green is up but unrouted. Stop green, leave blue live, exit non-zero. |
   *
   * Both steps used to simply throw, leaving green running. For `be` that was
   * actively harmful rather than merely untidy: by reload time green already
   * holds `be-01.internal` (granted earlier in the plan), so an abort that
   * left green up left gw forwarding real traffic to a colour Caddy does not
   * route to — and an abort that stopped green without moving the alias back
   * would leave gw forwarding to a stopped container. The alias has to be
   * handed back to the outgoing colour before green stops, which is why this
   * is a helper rather than three lines at each throw site.
   *
   * Reachable from any of `ABORTABLE_STEPS`, including ones that previously
   * threw bare (`start-green`, `grant-alias`, `render-route`'s
   * `liveRoutedColors()`/`writeAtomic`, `health-gate`'s `containerIp`) — see
   * the outer try/catch in `execute`'s loop below. Every undo step here is
   * therefore written to be safe to run having done anywhere from none to
   * all of its own precondition's work already (idempotent), and every undo
   * is best-effort and logged: the original failure is what the operator
   * needs to see, so a failing cleanup must not replace it.
   */
  async function abortSwap(reason: string, cause: unknown): Promise<never> {
    const detail = cause instanceof Error ? cause.message : String(cause);
    console.error(`[swap-${tier}] aborting: ${reason}: ${detail}`);

    // 0. Schema first, and only while green is still running: green is the
    //    container that holds the new code, so it is the only one with a down
    //    script for the migration that was just applied. Blue is serving
    //    throughout, and it is serving against a schema this deploy changed
    //    under it — putting that back is the whole point of the step.
    //
    //    Best-effort and logged, like every other undo here: a rollback that
    //    fails must not replace the original failure in the operator's output.
    //    It says so explicitly, because a silent failure here is the schema
    //    staying forward while the message says the deploy was rolled back.
    let schemaRecoveryFailure: string | null = null;
    if (migrationCapture !== null) {
      const { path, containerPath, identity, captured, serialized, databasePath } =
        migrationCapture;
      try {
        const retained = await (io.readCapture ?? ((file) => Bun.file(file).text()))(path);
        // Proof: skipping retained-byte equality made `refuses a modified host capture`
        // copy a changed capture and reverse the candidate before reporting success.
        if (retained !== serialized) throw new Error('retained migration capture bytes differ');
        await io.sh(copyMigrationCaptureCommand(greenName, path, containerPath));
        const expectedDigest = createHash('sha256').update(serialized).digest('hex');
        const copiedDigest = (
          await io.sh(
            migrationCaptureDigestCommand(greenName, CAPTURE_CONTAINER_DIR, containerPath),
          )
        ).trim();
        // Proof: removing copied-byte comparison made `refuses changed copied bytes`
        // run exact-set down with a transport-altered capture.
        if (copiedDigest !== expectedDigest)
          throw new Error('copied migration capture bytes differ');
        const out = await io.sh(
          migrateDownCapturedCommand(greenName, containerPath, identity, expectedDigest),
        );
        const reported: unknown = JSON.parse(
          await io.sh(migrateCaptureCommand(greenName, identity)),
        );
        const observed = parseMigrationSetCapture(reported, identity);
        const applied = (entries: readonly { name: string; hash: string }[]): string[] =>
          entries.map((entry) => `${entry.name}:${entry.hash}`).sort();
        // Proof: removing final-set equality made `zero-exit down command`
        // accept a reported rollback while the candidate table and ledger row remained.
        if (
          JSON.stringify(applied(observed.applied)) !== JSON.stringify(applied(captured.applied))
        ) {
          throw new Error('migration ledger differs from persisted captured applied set');
        }
        console.error(`[swap-${tier}] schema rolled back: ${out.trim()}`);
      } catch (e: unknown) {
        const recoveryCommand = [
          'docker',
          'run',
          '--rm',
          '--mount',
          // Proof: adding readonly here made `retains a usable pinned-image recovery command`
          // report a data mount that cannot run SQLite reversal.
          `type=bind,source=${ROOT}/data,target=/data`,
          '--mount',
          `type=bind,source=${path},target=/migration-capture.json,readonly`,
          '-e',
          // Proof: replacing this pinned value with a default path made
          // `retains a usable pinned-image recovery command` report the wrong DB_PATH.
          `DB_PATH=${databasePath}`,
          '--entrypoint',
          'bun',
          image,
          'run',
          'src/migrate-down-cli.ts',
          '--capture-file=/migration-capture.json',
          // Proof: omitting the original digest let the tampered-capture manual recovery
          // reverse both the shared-people baseline and lifecycle candidate.
          `--capture-sha256=${createHash('sha256').update(serialized).digest('hex')}`,
          `--target=${identity.target}`,
          `--attempt=${identity.attempt}`,
          `--candidate=${identity.candidate}`,
        ]
          .map((argument) => `'${argument.replaceAll("'", "'\\''")}'`)
          .join(' ');
        schemaRecoveryFailure =
          `SCHEMA NOT ROLLED BACK (${e instanceof Error ? e.message : String(e)}). ` +
          `Complete with retained capture and pinned image: ${recoveryCommand}`;
        console.error(
          `[swap-${tier}] ${schemaRecoveryFailure} — ` +
            `${from ?? 'the previous release'} is now serving against the migrated schema. ` +
            'Reverse it before the next deploy.',
        );
      }
    }

    // 1. Routing next, while green is still up: put site.caddy back to what
    //    it said before this swap touched it and re-apply it, so the file and
    //    live Caddy agree again. (Correctness does not depend on this — see
    //    liveRoutedColors — but leaving an inverted file for an operator to
    //    read would be gratuitous.) A missing or empty previous config is
    //    NOT restored — see shouldRestoreSiteCaddy — because writing either
    //    back out would leave a site.caddy with no servers in it at all.
    if (siteTextBefore !== null && shouldRestoreSiteCaddy(siteTextBefore)) {
      try {
        await io.writeAtomic(SITE_CADDY_PATH, siteTextBefore);
        await reloadCaddy();
        console.error(`[swap-${tier}] restored the previous site.caddy and reloaded`);
      } catch (e: unknown) {
        console.error(
          `[swap-${tier}] could not restore routing: ${e instanceof Error ? e.message : String(e)}`,
        );
      }
    } else {
      console.error(
        `[swap-${tier}] skipping site.caddy restore: previous contents were ` +
          `${siteTextBefore === null ? 'missing or unreadable' : 'empty'} — nothing to go back to`,
      );
    }

    // 2. Hand be-01.internal back before stopping the container that holds
    //    it, or gw forwards into a stopped colour. With no outgoing colour
    //    (a first deploy) there is nothing to hand it to, so just strip it.
    if (tier === 'be' && aliasMovedToGreen) {
      const cmds = from === null ? revokeAliasCommands(to) : grantAliasCommands(from);
      try {
        for (const cmd of cmds) await io.sh(cmd);
        console.error(
          `[swap-${tier}] be-01.internal returned to ${from ?? 'no colour (first deploy)'}`,
        );
      } catch (e: unknown) {
        console.error(
          `[swap-${tier}] could not return be-01.internal: ${e instanceof Error ? e.message : String(e)}`,
        );
      }
    }

    // 3. Green last: it is the thing every step above was protecting traffic
    //    from losing.
    try {
      await io.sh(['stop', greenName]);
    } catch (e: unknown) {
      console.error(
        `[swap-${tier}] could not stop ${greenName}: ${e instanceof Error ? e.message : String(e)}`,
      );
    }

    // 4. Phase marker last: rewind it to what it said before this attempt
    //    (or remove it, if there was none) so it can never contradict
    //    be.json — an aborted swap leaves that file untouched too, so the
    //    tier's last real commit stays the single source of truth for both.
    try {
      if (phaseBefore === null) {
        await unlink(phasePath).catch((e: unknown) => {
          const code = e !== null && typeof e === 'object' && 'code' in e ? e.code : undefined;
          if (code !== 'ENOENT') throw e;
        });
      } else {
        await io.writePhase(phasePath, phaseBefore);
      }
      console.error(`[swap-${tier}] phase marker rewound to ${phaseBefore ?? '(none)'}`);
    } catch (e: unknown) {
      console.error(
        `[swap-${tier}] could not rewind the phase marker: ${e instanceof Error ? e.message : String(e)}`,
      );
    }

    throw new Error(
      `${reason}: ${detail}; ${from ?? 'nothing'} left live` +
        (schemaRecoveryFailure === null ? '' : `; ${schemaRecoveryFailure}`),
    );
  }

  for (const step of plan.steps) {
    console.log(`[swap-${tier}] ${step}`);
    try {
      switch (step) {
        case 'preflight-green': {
          // Proof: removing this read admitted a second ordinary transition; the retry negative failed.
          await assertNoWriterBarrier(barrierRoot);
          assertDigestPinnedRef(image, tier);
          if (io.preflightBackend !== undefined) await io.preflightBackend(image);
          backendPrepared = await (io.prepareBackend ?? prepareBackend)(tier, to, image, phasePath);
          const writers = await inspectBackendWriters(
            io.sh,
            backendPrepared.databaseHostPath,
            io.resolveMount,
            image,
            io.namespaceProof,
          );
          const outgoingId = from === null ? null : writers.get(containerName(tier, from));
          if (outgoingId === undefined)
            throw new Error('outgoing backend container is absent from writer inventory');
          const idleId = writers.get(greenName) ?? null;
          // Proof: bypassing this absence predicate failed both-colour false-first-install negatives before writer stop.

          if (from === null && writers.size !== 0)
            throw new Error('unowned backend writer exists; explicit recovery required');
          const rollback = outgoingId === null ? null : await readWriterImage(outgoingId, io.sh);
          // Proof: bypassing this probe reached durable stop on either malformed image and failed no-stop negatives (2026-10-22).
          await probeDependencyCapabilities(
            image,
            rollback === null ? null : rollback.image,
            io.sh,
          );
          writerIntent = {
            candidate: image,
            rollback,
            snapshots: { imageId: backendPrepared.imageId, ...backendPrepared.snapshots },
            sha,
            from,
            to,
            outgoingId,
            idleId,
            databaseHostPath: backendPrepared.databaseHostPath,
          };
          break;
        }
        case 'mcp-preflight':
          if (backendPrepared === null || writerIntent === null)
            throw new Error('MCP preflight lacks the prepared candidate');
          // While the outgoing colour still serves: a refusal here stops nothing.
          await assertMcpSurfaceReady(
            {
              image,
              root: ROOT,
              databasePath: backendPrepared.databasePath,
              envFiles: tierEnvFiles('be'),
              acceptBreaking,
            },
            io.sh,
            (line) => {
              console.log(`[swap-${tier}] ${line}`);
            },
          );
          break;
        case 'record-writer-stop':
          if (writerIntent === null) throw new Error('backend stop intent lacks preflight');
          // Proof: omitting persistence failed the exact-ID stop fixture before candidate start (ENOENT).
          await writeWriterBarrier(barrierRoot, 'stop', writerIntent);
          writerStopped = true;
          break;
        case 'verify-blue-stopped': {
          if (writerIntent === null) throw new Error('backend stop proof lacks identity');
          // Proof: omitting inspection failed the running/wrong-ID/missing-container negatives.
          if (writerIntent.outgoingId !== null)
            await assertContainerStopped(writerIntent.outgoingId, io.sh);
          if (writerIntent.idleId !== null && writerIntent.idleId !== undefined)
            await assertContainerStopped(writerIntent.idleId, io.sh);
          if (writerIntent.databaseHostPath === undefined)
            throw new Error('writer identity lacks effective database proof');
          const remaining = await inspectBackendWriters(
            io.sh,
            writerIntent.databaseHostPath,
            io.resolveMount,
            image,
            io.namespaceProof,
          );
          const expected = [writerIntent.outgoingId, writerIntent.idleId]
            .filter((identity): identity is string => typeof identity === 'string')
            .sort();
          // Proof: omitting equality admitted a replaced backend ID after stop; the race negative failed.
          if (JSON.stringify([...remaining.values()].sort()) !== JSON.stringify(expected))
            throw new Error(
              'database writer identities changed during stop; explicit recovery required',
            );
          stopProven = true;
          break;
        }
        case 'stored-vocabularies-before-start':
          if (backendPrepared === null || !stopProven)
            throw new Error('pre-boot admission lacks stopped writer/database proof');
          if (writerIntent === null)
            throw new Error('outgoing backend image association is missing');
          if (writerIntent.rollback !== null) {
            // Proof: omitting readback or equality admitted a changed post-stop reference; changed-ref/changed-image-id ordinary negatives failed.
            const observed = await readWriterImage(writerIntent.rollback.containerId, io.sh);
            if (
              observed.image !== writerIntent.rollback.image ||
              observed.imageId !== writerIntent.rollback.imageId
            )
              throw new Error('outgoing backend image association changed after writer stop');
          }
          // Proof: omitting this read-only admission started a digest lacking move_progress_v1; the pre-boot history negative failed.
          await checkBackendRecovery(
            // Proof: substituting candidate here admitted an incapable outgoing image in ordinary execute; the incapable-outgoing negative failed.
            writerIntent.rollback === null ? null : writerIntent.rollback.image,
            image,
            backendPrepared.databasePath,
            io.sh,
            io.resolveMount,
            io.namespaceProof,
          );
          // Proof: omitted activation branch; explicit activation success exposed the app without an attributed attempt.
          if (activateStepBlockage) {
            const databasePath = backendPrepared.databasePath;
            activationReceipt = await prepareActivation(
              writerIntent,
              (pinned, command, signal) =>
                io.sh(
                  [
                    'run',
                    '--rm',
                    '--pull',
                    'never',
                    '--network',
                    'none',
                    '--mount',
                    `type=bind,source=${ROOT}/data,target=/data,readonly,bind-propagation=rprivate,bind-recursive=readonly`,
                    '-e',
                    `DB_PATH=${databasePath}`,
                    '--entrypoint',
                    'bun',
                    pinned,
                    ...storedSnapshotCommand(command).slice(1),
                  ],
                  signal,
                ),
              performance.now() + (io.activationBudgetMs ?? 60_000),
            );
          }
          break;
        case 'start-maintenance': {
          if (backendPrepared === null || writerIntent === null || !stopProven || possiblyExposed)
            throw new Error('maintenance startup lacks exclusive stopped-writer proof');
          maintenanceId = await backendPrepared.startMaintenance();
          Object.assign(writerIntent, {
            maintenance: {
              identity: maintenanceId,
              imageId: backendPrepared.imageId,
              ...backendPrepared.snapshots,
            },
          });
          // Proof: receipt publication failure refuses before backup/capture/migration; no app has started.
          await writeWriterBarrier(barrierRoot, 'maintenance', writerIntent);
          break;
        }
        case 'stop-maintenance':
          if (maintenanceId === null || backendPrepared === null || !migrationCompleted)
            throw new Error('maintenance stop lacks completed migration identity');
          if (activationReceipt !== null) {
            if (writerIntent === null) throw new Error('activation lacks writer identity');
            const prepared = backendPrepared;
            const intent = writerIntent;
            const identity = maintenanceId;
            await activateBlockages(
              barrierRoot,
              intent,
              activationReceipt,
              identity,
              async (runDocker, signal) => {
                // Proof: omitted this verification; maintenance-drift attempted activation before the later stop refusal.
                await prepared.verifyMaintenance(identity, signal);
                if (intent.rollback === null) throw new Error('activation lacks rollback identity');
                // Proof: omitted stopped/image/database/inventory checks separately; each named activation drift negative lost its refusal.
                await assertContainerStopped(intent.rollback.containerId, runDocker);
                const observed = await readWriterImage(intent.rollback.containerId, runDocker);
                if (
                  observed.image !== intent.rollback.image ||
                  observed.imageId !== intent.rollback.imageId
                )
                  throw new Error('activation rollback image association changed');
                const canonical = await (io.resolveMount ?? realpath)(
                  `${ROOT}${prepared.databasePath}`,
                );
                if (canonical !== intent.databaseHostPath)
                  throw new Error('activation database identity changed');
                const writers = await inspectBackendWriters(
                  runDocker,
                  canonical,
                  io.resolveMount,
                  image,
                  io.namespaceProof,
                );
                const expected = [intent.rollback.containerId, identity].sort();
                if (JSON.stringify([...writers.values()].sort()) !== JSON.stringify(expected))
                  throw new Error('activation writer inventory changed');
              },
              io.sh,
              undefined,
              performance.now() + (io.activationBudgetMs ?? 60_000),
            );
          }
          await backendPrepared.verifyMaintenance(maintenanceId);
          await io.sh(['stop', maintenanceId]);
          // Proof: running/replaced maintenance stop negatives refuse app exposure and startup.
          await assertContainerStopped(maintenanceId, io.sh);
          if (writerIntent === null) throw new Error('dependency admission lacks writer intent');
          {
            const canonical = await resolveDatabaseHost(
              backendPrepared.databasePath,
              [{ type: 'bind', source: `${ROOT}/data`, target: '/data', writable: true }],
              io.resolveMount ?? realpath,
            );
            // Proof: removing equality admitted post-maintenance database-drift with an otherwise coherent replacement family.
            if (canonical !== writerIntent.databaseHostPath)
              throw new Error('post-maintenance database family identity changed');
            if (writerIntent.rollback !== null) {
              const observed = await readWriterImage(writerIntent.rollback.containerId, io.sh);
              // Proof: removing equality admitted post-maintenance rollback-drift.
              if (
                observed.image !== writerIntent.rollback.image ||
                observed.imageId !== writerIntent.rollback.imageId
              )
                throw new Error('post-maintenance rollback image association changed');
            }
            const writers = await inspectBackendWriters(
              io.sh,
              canonical,
              io.resolveMount,
              image,
              io.namespaceProof,
            );
            const expected = [
              maintenanceId,
              ...(writerIntent.outgoingId === null ? [] : [writerIntent.outgoingId]),
            ].sort();
            // Proof: removing set equality admitted post-maintenance replaced-maintenance and missing-outgoing.
            if (JSON.stringify([...writers.values()].sort()) !== JSON.stringify(expected))
              throw new Error('post-maintenance writer inventory changed');
            // Proof: omitting this fresh stopped proof admitted post-maintenance running-outgoing.
            for (const identity of writers.values()) await assertContainerStopped(identity, io.sh);
            // Proof: omission let authentic maintenance dependency-drift reach application boot/exposure.
            await admitDormantDependencies(image, backendPrepared.databasePath, io.sh);
          }
          maintenanceStopped = true;
          break;
        case 'record-writer-exposure':
          if (writerIntent === null || !stopProven || !maintenanceStopped || !migrationCompleted)
            throw new Error('backend exposure lacks stopped-writer and maintenance proof');
          // Proof: omitting persistence failed six protected startup paths; the startup callback observed no durable boot marker.
          await writeWriterBarrier(barrierRoot, 'exposure', writerIntent);
          // Proof: forgetting exposure stopped the partly-exposed candidate; partial-alias failure negative failed.
          possiblyExposed = true;
          break;

        case 'start-green': {
          if (writerStopped) {
            if (!stopProven) throw new Error('candidate startup lacks stopped-writer proof');
            if (backendPrepared === null || !possiblyExposed)
              throw new Error('candidate lacks preflight or durable boot exposure');
            await backendPrepared.start();
          } else await startGreen(tier, to, image, phasePath);
          break;
        }

        case 'stored-vocabularies': {
          await assertSupportedVocabularies(greenName, io.sh, false);
          break;
        }

        case 'backup-db': {
          const maintenance = writerStopped ? maintenanceId : greenName;
          if (maintenance === null || (writerStopped && backendPrepared === null))
            throw new Error('backup lacks maintenance identity');
          if (writerStopped && backendPrepared !== null)
            await backendPrepared.verifyMaintenance(maintenance);
          // The stopped backend uses its proven inert maintenance ID; the
          // verified snapshot remains recovery evidence, never automatic restore authority.
          const snapshotPath = backupSnapshotPath(sha, new Date());
          const reported = parseBackupReport(
            await io.sh(backupDbCommand(maintenance, snapshotPath)),
            snapshotPath,
          );
          console.log(`[swap-${tier}] backed up to ${reported} (host: ${ROOT}/data/backups)`);
          break;
        }

        case 'migrate': {
          const maintenance = writerStopped ? maintenanceId : greenName;
          if (maintenance === null || (writerStopped && backendPrepared === null))
            throw new Error('migration lacks maintenance identity');
          if (writerStopped && backendPrepared !== null)
            await backendPrepared.verifyMaintenance(maintenance);
          // Forward migration runs before any application boot. Capture bytes,
          // identity and durable migration intent must survive a failed CLI.
          // The exact set is captured by the incoming image before it can change the
          // shared schema, then persisted and read back under the owner state root.
          // A failed capture leaves migrationCapture unset, so no forward CLI runs.
          const identity: MigrationSetIdentity = {
            target: `${CURRENT_ENV.env}:${greenName}`,
            attempt: randomUUID(),
            candidate: image,
          };
          const databasePath = (await io.sh(migrationDatabasePathCommand(maintenance))).trim();
          // Proof: accepting an unmounted or missing path made the pinned recovery
          // command unusable after green was stopped.
          if (!/^\/data\/[A-Za-z0-9_./-]+$/.test(databasePath) || databasePath.includes('..')) {
            throw new Error(
              `green DB_PATH is not under the mounted /data directory: ${databasePath}`,
            );
          }
          if (writerStopped && backendPrepared !== null)
            await backendPrepared.verifyMaintenance(maintenance);
          const reported: unknown = JSON.parse(
            await io.sh(migrateCaptureCommand(maintenance, identity)),
          );
          const captured = parseMigrationSetCapture(reported, identity);
          const path = `${io.captureStateDir ?? CURRENT_ENV.stateDir}/migration-${greenName}-${identity.attempt}.json`;
          const serialized = JSON.stringify(captured);
          // Proof: moving migrate before this write made `attempt capture cannot be persisted`
          // observe a forward migration despite the capture disk refusal.
          await (io.writeCapture ?? writeNewMigrationCapture)(path, serialized);
          const readback = await (io.readCapture ?? ((file) => Bun.file(file).text()))(path);
          // Proof: removing byte equality made `persisted capture cannot be read back unchanged`
          // accept valid JSON with altered bytes and run the forward migration.
          if (readback !== serialized)
            throw new Error(`migration capture readback differs at ${path}`);
          parseMigrationSetCapture(JSON.parse(readback), identity);
          migrationCapture = {
            path,
            containerPath: `${CAPTURE_CONTAINER_DIR}/migration-${identity.attempt}.json`,
            identity,
            captured,
            serialized,
            databasePath,
          };
          if (writerStopped) {
            if (writerIntent === null) throw new Error('migration capture lacks writer intent');
            // Proof: omitting publication failed the complete planned swap before migration could observe its original capture identity.
            await writeWriterBarrier(barrierRoot, 'migration', {
              ...writerIntent,
              capture: {
                path,
                sha256: createHash('sha256').update(serialized).digest('hex'),
                databasePath,
                target: identity.target,
                attempt: identity.attempt,
              },
            });
          }
          if (writerStopped && backendPrepared !== null)
            await backendPrepared.verifyMaintenance(maintenance);
          await io.sh(migrateCommand(maintenance));
          migrationCompleted = true;
          break;
        }

        case 'health-gate': {
          if (io.healthGate !== undefined) {
            await io.healthGate(greenName);
            break;
          }
          const ip = await containerIp(greenName);
          const ok = await waitForHealthy({
            url: `http://${ip}:${String(PORT[tier])}${HEALTH_PATH[tier]}`,
            timeoutMs: 2000,
            attempts: 120,
            intervalMs: 500,
            // fe-01 is a static file server: a truncated/empty index.html
            // still returns 200, which no status-only check would catch
            // (design decision 5). be-01/gw-01 keep the plain res.ok gate.
            isHealthy: tier === 'fe' ? (body) => body.length > 0 : undefined,
          });
          if (!ok) {
            throw new Error(
              `${tier}-${to} failed its health gate: no healthy response from ` +
                `${HEALTH_PATH[tier]} within the gate's ceiling`,
            );
          }
          break;
        }

        case 'grant-alias':
          if (writerStopped && !possiblyExposed)
            throw new Error('alias grant lacks persisted exposure boundary');
          // Incoming colour only — see lib/docker.ts's grantAliasCommands doc
          // comment for why this must run before render-route/reload (nothing
          // routes to this colour yet, so briefly disconnecting/reconnecting
          // it here is safe) and why the outgoing colour's cleanup is a
          // separate step deferred until after reload ('revoke-alias', below).
          for (const cmd of grantAliasCommands(to)) await io.sh(cmd);
          aliasMovedToGreen = true;
          break;

        case 'render-route': {
          // Live Caddy, not the file on disk — same reason observe() reads it
          // (see liveRoutedColors). Rendering the other tiers' routes from a
          // possibly-inverted file would propagate the lie into the config this
          // swap is about to load.
          //
          // `routedColorFor` returning null for a tier means "genuinely never
          // deployed" — passed straight through as null, NOT defaulted to
          // 'blue'. Defaulting was the bug: it wrote a guessed colour into
          // site.caddy as if it were real routing state, which the next
          // tier's own first deploy then read back as ground truth (routing
          // "wins over the state file, always") and planned a bogus swap
          // from. `siteContext`/`routeBlock` (lib/site.ts) render an honest
          // "not yet deployed" response for null instead, which also means
          // `routedColorFor` still correctly returns null next time.
          //
          // A throw anywhere in this case (liveRoutedColors, writeAtomic) is
          // caught by the outer try/catch below and delegated to abortSwap —
          // by this point grant-alias may already have moved be-01.internal
          // to green, which is exactly the window abortSwap exists to close.
          const colors = await (io.readRouting ?? liveRoutedColors)();
          colors[tier] = to;
          const rendered = renderTemplate(
            siteCaddyTmpl,
            siteContext(
              colors,
              SITE_ADDRESS,
              await (io.readExposure ?? readMcpExposure)(CURRENT_ENV),
            ),
          );
          // Captured before the write, so abortSwap can put the file back
          // exactly as it found it.
          siteTextBefore = await (io.readSite ?? readSiteCaddy)();
          await io.writeAtomic(SITE_CADDY_PATH, rendered);
          break;
        }

        case 'reload': {
          // Written BEFORE the reload, like 'preparing' before start-green's
          // compose up: a process killed mid-reload must be classifiable as
          // "was attempting to route" rather than looking identical to having
          // never started. Recovery still re-derives the true live colour from
          // Caddy's live admin config (the source of truth — see
          // liveRoutedColors), never from this marker; it only names which
          // window a kill happened in.
          await io.writePhase(phasePath, 'routed');
          // Decision 10: "caddy reload fails — green is up but unrouted. Stop
          // green, leave blue live, exit non-zero." Both failure shapes are
          // thrown bare here and delegated to abortSwap by the outer
          // try/catch: the reload command itself failing, and the reload
          // exiting 0 without actually changing routing.
          await (io.reload ?? reloadCaddy)();
          // Trust, but verify: reload exiting 0 only means the config was
          // syntactically valid, not that it's the config we think it is (see
          // currentCaddyConfig's doc comment — this is precisely how the
          // "reload silently no-ops" failure mode stayed invisible before).
          const liveConfig = await (io.readCaddyConfig ?? currentCaddyConfig)();
          // `liveConfig.includes(greenName)` was the check here, and it asked a
          // weaker question than the one that matters: whether the name occurs
          // anywhere in the whole dump, in any site, in any field. It passes on
          // a mention this tier's route does not own — another environment's
          // block, a header value, an error body — and it cannot fail while any
          // stale reference to the container survives somewhere in the config.
          //
          // `routedColorFor` is the parser the planner already trusts to decide
          // which colour is live (liveRoutedColors, design decision 6). Using it
          // here means the reload check and the next deploy's observation read
          // the same config the same way, so they cannot disagree about what
          // happened.
          const routedNow = routedColorFromAdminConfig(tier, SITE_ADDRESS, liveConfig);
          if (routedNow !== to) {
            throw new Error(
              'caddy reload exited 0 but the live admin config ' +
                '(http://127.0.0.1:2019/config/ inside the caddy container) routes ' +
                `${tier} to ${routedNow ?? 'no colour at all'}, not ${to} — routing did ` +
                `not actually change. Check that /srv/wbs/caddy/Caddyfile really imports ` +
                `${SITE_CADDY_PATH.split('/').pop() ?? ''}. ` +
                `(This environment is ${CURRENT_ENV.env}; each environment has its own ` +
                'site file and both must be imported.)',
            );
          }
          break;
        }

        case 'drain': {
          // Existing helper: it polls a supplied counter rather than fetching
          // a URL itself, so getting the count is our job. gw-01's own
          // in-memory counters, exposed as JSON at /metrics/snapshot, are used
          // rather than the Prometheus-format /metrics endpoint — gw-01's
          // GatewayMetrics never registers an OTel instrument for
          // activeConnections, so that gauge does not exist in the Prometheus
          // output today (verified by reading gateway-metrics.ts and
          // observability/prometheus.ts).
          const target = containerName('gw', from ?? to);
          const res = await drain({
            activeConnections: () => activeConnections(target),
            maxWaitMs: 300_000,
            pollMs: 10_000,
          });
          if (!res.drained) {
            console.warn(
              `[swap-gw] drain timed out after ${String(res.elapsedMs)}ms; ` +
                'remaining sockets will reconnect and resume via Layer-A',
            );
          }
          break;
        }

        case 'revoke-alias':
          // Outgoing colour only, and only reachable here once `from !== null`
          // (planSwap never includes this step otherwise) — deferred until
          // after reload/drain so Caddy has already switched its own-alias
          // route away from `from` before this disconnects it. See
          // lib/docker.ts's revokeAliasCommands doc comment.
          if (from !== null) {
            // Item 4: bounded settle before cutting the outgoing colour off
            // — see BE_REVOKE_ALIAS_SETTLE_MS's doc comment for why this is
            // a pause rather than a real drain, and what window remains
            // even with it.
            await sleep(BE_REVOKE_ALIAS_SETTLE_MS);
            for (const cmd of revokeAliasCommands(from)) await io.sh(cmd);
          }
          break;

        case 'stop-blue':
          await io.writePhase(phasePath, 'old-stopped');
          if (writerIntent !== null) {
            if (writerIntent.outgoingId !== null) await io.sh(['stop', writerIntent.outgoingId]);
            if (writerIntent.idleId !== null && writerIntent.idleId !== undefined)
              await io.sh(['stop', writerIntent.idleId]);
          } else if (from !== null) await io.sh(['stop', containerName(tier, from)]);
          break;

        case 'stored-vocabularies-after-stop':
          // Proof: omitting this recheck made `refuses FF inserted after the first check`
          // fail on `Received message: "step-code backfill failed..."` after running past stop-blue.
          await assertSupportedVocabularies(greenName, io.sh, true);
          break;

        case 'backfill-step-codes':
          // After `stop-blue`, so this is outside `ABORTABLE_STEPS`: a failure
          // throws past `commit`, leaving the new colour serving and the deploy
          // unrecorded, with the manual command in the message.
          console.log(`[swap-${tier}] ${(await runStepCodeBackfill(greenName, io.sh)).trim()}`);
          break;

        case 'commit':
          await io.writePhase(phasePath, 'committed');
          await io.writeAtomic(
            `${ROOT}/state/${tier}.json`,
            renderStateJson({ tier, activeColor: to, lastDeployedSha: sha }),
          );
          // Only a committed swap discards its capture; every failure path above keeps it for
          // the printed manual recovery command. A failed unlink throws after the commit.
          // Proof: removing this unlink made `removes the attempt capture only once the be
          // swap commits` observe no removal, so captures accumulated under stateDir.
          if (migrationCapture !== null) {
            await (io.removeCapture ?? ((file) => unlink(file)))(migrationCapture.path);
          }
          // Proof: omitting cleanup failed the complete planned commit on retained interruption state.
          if (writerStopped)
            await clearWriterBarrier(
              barrierRoot,
              migrationCapture !== null,
              maintenanceId !== null,
              // Proof: omitted activation cleanup; committed activation retained its retry barrier.
              activationReceipt !== null,
            );
          break;
      }
    } catch (e: unknown) {
      // Proof: routing this branch through legacy abort reversed the SQLite candidate; the real stopped-transition recovery test failed.
      if (writerStopped) {
        // Once stop intent is durable, interruption is an attended recovery state.
        // Never reverse schema or restart an older writer after possible exposure.
        const capture =
          migrationCapture === null
            ? ''
            : `; retained migration capture ${migrationCapture.path} sha256=${createHash('sha256').update(migrationCapture.serialized).digest('hex')}`;
        throw new Error(
          `backend transition failed during ${step}: ${e instanceof Error ? e.message : String(e)}; ` +
            `explicit recovery required; retain ${barrierRoot}/be-writer-stop.json and exposure marker; ` +
            `never restart ${from ?? 'an older writer'} or restore a snapshot after possible exposure; ` +
            `candidate pinned image ${image}${capture}; maintenance ${maintenanceId ?? 'not recorded'}; migration intent ${migrationCapture === null ? 'absent' : 'retained: schema may have changed'}; app exposure ${possiblyExposed ? 'possible' : 'not recorded; absence must be proved'}; see docs/runbook-prod-deploy.md#backend-writer-barrier-recovery`,
          { cause: e },
        );
      }
      if (ABORTABLE_STEPS.has(step)) {
        // abortSwap's return type is `Promise<never>` — it always throws, so
        // this call is what actually propagates the failure. Nothing below
        // it in this branch runs.
        await abortSwap(`${tier}-${to} failed during '${step}'`, e);
      }
      // Steps after `reload` (`drain`, `revoke-alias`, `stop-blue`,
      // `stored-vocabularies-after-stop`, `backfill-step-codes`, `commit`): routing has already moved onto `to`, which is now the
      // legitimately live colour — that is the explicit boundary
      // `ABORTABLE_STEPS` draws. Rolling back to `from` here would be
      // exactly backwards: Caddy and (for `be`) gw's forward alias already
      // point at `to`. Surface the failure as a hard non-zero exit instead;
      // it needs a human decision, not an automatic rollback.
      throw e;
    }
  }
}

function argOf(flag: string): string {
  const hit = process.argv.find((a) => a.startsWith(`--${flag}=`));
  return hit === undefined ? '' : hit.slice(flag.length + 3);
}

const TIERS: readonly Tier[] = ['be', 'gw', 'fe'];

/**
 * Finding I1: the deploy lock is taken by `withLock` inside this executor,
 * but a multi-tier deploy used to be one SSH invocation *per tier* — so the
 * lock was acquired and released three times, and two concurrent `--all`
 * deploys could interleave (A swaps be, B swaps all three, A then swaps gw
 * and fe) into a stack that neither release intended.
 *
 * The fix is structural rather than a second lock: one invocation now names
 * every tier of the run, so the single existing lock spans the whole run.
 * Deliberately no "the caller already holds it" bypass flag — that would be
 * a lock that can be silently switched off, which is the failure mode this
 * codebase keeps rediscovering.
 */
export function parseTierList(raw: string): Tier[] {
  const parts = raw
    .split(',')
    .map((s) => s.trim())
    .filter((s) => s !== '');
  if (parts.length === 0) {
    throw new Error(`expected at least one tier (be, gw, fe), got "${raw}"`);
  }
  const out: Tier[] = [];
  for (const p of parts) {
    if (!TIERS.includes(p as Tier)) {
      throw new Error(`unknown tier "${p}" — expected one of ${TIERS.join(', ')}`);
    }
    // A repeated tier inside one lock hold would swap it twice: the second
    // pass observes the colour the first pass just moved to and swaps it
    // straight back, ending where it started while reporting success.
    if (out.includes(p as Tier)) {
      throw new Error(`repeated tier "${p}" in "${raw}" — each tier may appear at most once`);
    }
    out.push(p as Tier);
  }
  return out;
}

/** Injectable seams for `runSwaps`; production passes the real IO. */
export interface SwapRunDeps {
  /** Disposable state directory in tests; production uses the environment state root. */
  barrierStateDir?: string;
  withLock: <T>(lockPath: string, fn: () => Promise<T>) => Promise<T>;
  observe: (tier: Tier) => Promise<Observed>;
  execute: (plan: SwapPlan, image: string, sha: string) => Promise<void>;
}

/**
 * Drives every tier of one deploy run under a single lock hold.
 *
 * Each tier is observed *after* the previous tier committed, not all up
 * front: `be`'s swap changes what `gw` should be planned against, and
 * planning from state read before exclusion was won is the same staleness
 * bug the per-tier `withLock` comment describes.
 *
 * A tier that throws aborts the run and leaves the remaining tiers
 * untouched. That is deliberate — the failed tier has already run its own
 * abort/rollback path (`abortSwap`), and continuing on to deploy the next
 * tier against a half-swapped predecessor is exactly the mismatched stack
 * this lock exists to prevent.
 */
export async function runSwaps(
  tiers: Tier[],
  images: Partial<Record<Tier, string>>,
  sha: string,
  deps: SwapRunDeps,
): Promise<void> {
  await deps.withLock(`${ROOT}/state/deploy.lock`, async () => {
    // Proof: bypassing this guard let fenced tier runs observe and execute under the lock; 32 refusal tests failed.
    await assertNoGatewayFence(deps.barrierStateDir ?? CURRENT_ENV.stateDir);
    await assertNoBackendFence(deps.barrierStateDir ?? CURRENT_ENV.stateDir);
    for (const tier of tiers) {
      const image = images[tier];
      if (image === undefined) {
        throw new Error(`no --image-${tier}= given for tier "${tier}"`);
      }
      const plan = planSwap(tier, await deps.observe(tier));
      console.log(describePlan(tier, plan));
      await deps.execute(plan, image, sha);
    }
  });
}

function describePlan(tier: Tier, plan: SwapPlan): string {
  return `[swap-${tier}] ${String(plan.from)} -> ${plan.to}: ${plan.steps.join(' -> ')}`;
}

const USAGE =
  'usage: swap <tier[,tier...]> --image-<tier>=<registry/name@sha256:…> --sha=<git-sha> ' +
  '[--execute|--preflight] [--activate-step-blockage (be --execute only)] ' +
  '[--accept-breaking=<id,id> (be only)]';

/**
 * Per-tier images. One invocation carries the whole run (see runSwaps), so
 * the image can no longer be a single `--image=`: each tier needs its own,
 * and a missing one has to be an error rather than a silent reuse of some
 * other tier's image.
 */
function imagesFor(tiers: Tier[]): { tier: Tier; image: string }[] {
  return tiers.map((tier) => {
    const raw = argOf(`image-${tier}`);
    if (raw === '') {
      throw new Error(`--image-${tier}=<registry/name@sha256:…> is required. ${USAGE}`);
    }
    return { tier, image: assertDigestPinnedRef(raw, tier) };
  });
}

/** Dedicated lock-owned prerequisite commands cannot mix with ordinary swap modes or flags. */
export function parseGatewayFenceInvocation(
  args: string[],
): { mode: 'fence'; sha: string } | { mode: 'inspect' } | null {
  const flags = args.slice(1);
  if (
    !flags.some(
      (flag) =>
        flag.startsWith('--fence-dependency-gateways') ||
        flag.startsWith('--inspect-dependency-gateway-fence'),
    )
  )
    return null;
  const failure =
    'gateway fence requires only gw and exactly --fence-dependency-gateways --execute --sha=<40 hex> or --inspect-dependency-gateway-fence';
  // Proof: removing this admission let be enter the dedicated gateway command; mounted subprocess refusal failed.
  if (args[0] !== 'gw' || new Set(flags).size !== flags.length) throw new Error(failure);
  if (flags.length === 1 && flags[0] === '--inspect-dependency-gateway-fence')
    return { mode: 'inspect' };
  const sha = flags.find((flag) => /^--sha=[a-f0-9]{40}$/.test(flag));
  if (
    flags.length !== 3 ||
    !flags.includes('--fence-dependency-gateways') ||
    !flags.includes('--execute') ||
    sha === undefined
  )
    throw new Error(failure);
  return { mode: 'fence', sha: sha.slice(6) };
}

/** Dedicated lock-owned prerequisite commands cannot mix with ordinary swap modes or flags. */
export function parseBackendFenceInvocation(
  args: string[],
): { mode: 'fence'; sha: string } | { mode: 'inspect' } | null {
  const flags = args.slice(1);
  if (
    !flags.some(
      (flag) =>
        flag.startsWith('--fence-dependency-backends') ||
        flag.startsWith('--inspect-dependency-backend-fence'),
    )
  )
    return null;
  const failure =
    'backend fence requires only be and exactly --fence-dependency-backends --execute --sha=<40 hex> or --inspect-dependency-backend-fence';
  // Proof: removing this admission let be enter the dedicated backend command; mounted subprocess refusal failed.
  if (args[0] !== 'be' || new Set(flags).size !== flags.length) throw new Error(failure);
  if (flags.length === 1 && flags[0] === '--inspect-dependency-backend-fence')
    return { mode: 'inspect' };
  const sha = flags.find((flag) => /^--sha=[a-f0-9]{40}$/.test(flag));
  if (
    flags.length !== 3 ||
    !flags.includes('--fence-dependency-backends') ||
    !flags.includes('--execute') ||
    sha === undefined
  )
    throw new Error(failure);
  return { mode: 'fence', sha: sha.slice(6) };
}

async function main(): Promise<void> {
  if (parseDependencyParticipantInvocation(process.argv.slice(2))) {
    const observation = await inspectDependencyParticipants(CURRENT_ENV, sh);
    console.log(JSON.stringify(observation));
    return;
  }
  const backendFence = parseBackendFenceInvocation(process.argv.slice(2));
  if (backendFence !== null) {
    const completion =
      backendFence.mode === 'fence'
        ? await fenceBackends(CURRENT_ENV, backendFence.sha, sh)
        : await inspectBackendFence(CURRENT_ENV, sh);
    console.log(
      `[swap-be] managed Compose backend cohort physically excluded; attempt=${completion.attempt}; retained fence; no activation`,
    );
    return;
  }
  const gatewayFence = parseGatewayFenceInvocation(process.argv.slice(2));
  if (gatewayFence !== null) {
    const completion =
      gatewayFence.mode === 'fence'
        ? await fenceGateways(CURRENT_ENV, gatewayFence.sha, sh)
        : await inspectGatewayFence(CURRENT_ENV, sh);
    console.log(
      `[swap-gw] managed Compose gateway cohort physically excluded; attempt=${completion.attempt}; blue=${completion.cohort.blue?.id ?? 'absent'}; green=${completion.cohort.green?.id ?? 'absent'}; retained fence; no activation`,
    );
    return;
  }
  const tiers = parseTierList(process.argv[2] ?? '');
  const activateStepBlockage = process.argv.includes('--activate-step-blockage');
  // Proof: omitted invocation admission; all five incompatible CLI combinations lost the named refusal.
  if (
    activateStepBlockage &&
    (tiers.length !== 1 ||
      tiers[0] !== 'be' ||
      !process.argv.includes('--execute') ||
      process.argv.includes('--preflight') ||
      process.argv.includes('--check-backend-recovery'))
  )
    throw new Error('--activate-step-blockage requires only be with --execute');
  const acceptBreaking = parseAcceptBreaking(argOf('accept-breaking'));
  // Proof: with this refusal removed, `refuses gw --accept-breaking=ti-legacy`
  // (swap-mcp-preflight.db.test.ts) went on to plan and failed reading Caddy; watched 2026-10-28.
  if (acceptBreaking.length > 0 && !tiers.includes('be'))
    throw new Error(`--accept-breaking names audiences only a be swap checks. ${USAGE}`);

  if (process.argv.includes('--check-backend-recovery')) {
    if (tiers.length !== 1 || tiers[0] !== 'be')
      throw new Error('backend recovery proof requires only be');
    const previous = argOf('previous-image');
    const candidate = argOf('image-be');
    await preflightRegistry(assertDigestPinnedRef(previous, 'be'));
    await preflightRegistry(assertDigestPinnedRef(candidate, 'be'));
    await withLock(`${ROOT}/state/deploy.lock`, async () => {
      await checkBackendRecovery(previous, candidate, argOf('database-path'), sh, realpath);
    });
    console.log(
      '[swap-be] recovery dormant dependency authority, capability and vocabulary observations passed; writers remain stopped; interruption markers retained',
    );
    return;
  }

  // Registry reachability/auth check on its own, with no lock and no state
  // change: tool-deploy runs this for every tier before executing any of
  // them, so a registry problem cannot leave one tier swapped and the next
  // one refusing to start (design decision 10).
  if (process.argv.includes('--preflight')) {
    for (const { tier, image } of imagesFor(tiers)) {
      await preflightRegistry(image);
      console.log(`[swap-${tier}] preflight ok: ${image} is present and authenticated`);
    }
    return;
  }

  if (!process.argv.includes('--execute')) {
    // Advisory only — nothing acts on this plan, so it's fine for it to be
    // observed outside the lock and to go stale by the time a real
    // --execute runs.
    for (const tier of tiers) {
      console.log(describePlan(tier, planSwap(tier, await observe(tier))));
    }
    console.log('[swap] dry-run (default). re-run with --execute to perform the swap.');
    return;
  }

  // Everything that can be rejected without touching the host, rejected
  // first: malformed arguments, then the registry. Only then is the lock
  // taken (design decision 10, "abort before anything starts").
  const resolved = imagesFor(tiers);
  const sha = argOf('sha');
  if (sha === '') throw new Error(`--sha=<git-sha> is required to execute. ${USAGE}`);
  for (const { image } of resolved) await preflightRegistry(image);
  const images: Partial<Record<Tier, string>> = {};
  for (const { tier, image } of resolved) images[tier] = image;

  // One lock for every tier in the run. Each tier is still observed and
  // planned only after exclusion is won — see runSwaps, and the staleness
  // argument it inherits from the original per-tier comment: a process that
  // observed state, then sat idle while another full swap ran, would
  // otherwise execute a plan derived from state that is no longer current,
  // and its stale `commit` step would silently overwrite the sha the other
  // process actually deployed.
  await runSwaps(tiers, images, sha, {
    withLock,
    observe,
    execute: (plan, pinned, commit) =>
      execute(plan, pinned, commit, PRODUCTION_SWAP_IO, activateStepBlockage, acceptBreaking),
  });
}

if (import.meta.main) {
  const mutatesHost =
    process.argv.includes('--execute') || process.argv.includes('--check-backend-recovery');
  (mutatesHost ? withEdgeAdmission(main) : main()).catch((e: unknown) => {
    console.error('[swap] failed:', e instanceof Error ? e.message : String(e));
    process.exit(1);
  });
}
