import { createLogger } from '@wbs/observability';

import { bootBe01 } from './boot';
import { loadConfig } from './config';
import { oidcRouteOptionsFromEnv } from './controller/oidc-options';
import { installSolverLauncher } from './module/solver-launcher/check';
import { installSolverSupervisor } from './module/solver-supervisor/check';
import { superviseBe } from './runtime/be-supervisor';

const cfg = loadConfig();
const logger = createLogger({ service: 'be-01', level: cfg.LOG_LEVEL });

// Everything this file used to do inline now lives in `bootBe01`, which has
// tests. A process whose composition is a top-level script is a composition no
// test can reach — and this change exists because `runRetention` sat with no
// caller for exactly that reason.
//
// `MIGRATE_ON_STARTUP` defaults OFF: a deployed container must not migrate at
// boot, because blue and green share one SQLite file during the swap overlap.
// Local dev opts in through `apps/wbs/be-01/.env`.
let running;
try {
  const { solverLauncher } = installSolverLauncher({});
  const solverVersion = solverLauncher.readRuntimeVersion(process.env.NODE_ENV);
  const callerId = process.env['HOSTNAME'];
  if (callerId === undefined || callerId.length === 0) {
    throw new Error(
      'HOSTNAME is required for solver supervisor authentication; locally, run `bun run dev:setup` (docs/local-dev.md)',
    );
  }
  const recordsDirectory = process.env['WBS_WORKBENCH_RECORDS_DIR'];
  running = await bootBe01({
    ...(recordsDirectory === undefined
      ? {}
      : {
          workbenchRecords: {
            directory: recordsDirectory,
            branch: process.env['WBS_WORKBENCH_RECORDS_BRANCH'] ?? 'main',
          },
        }),
    appOrigin: cfg.appOrigin,
    dbPath: cfg.DB_PATH,
    port: cfg.PORT,
    logger,
    jwtKey: cfg.JWT_SIGNING_KEY_CURRENT,
    gwUrl: cfg.GW_URL,
    internalAuthSecret: cfg.INTERNAL_AUTH_SECRET,
    browserSessionAuthority: cfg.BROWSER_SESSION_AUTHORITY,
    organizationDefaultLimits: cfg.organizationDefaultLimits,
    // Proof: omitting each of these three organization bindings separately failed the entrypoint disposal marker oracle.
    organizationDnsResolvers: cfg.organizationDnsResolvers,
    organizationDomainProofScheduling: cfg.ORGANIZATION_DOMAIN_PROOF_SCHEDULING,
    emailDelivery: cfg.emailDelivery,
    delegationKeys: cfg.delegationKeys,
    mcpService: cfg.mcpService,
    oidc: cfg.AUTH_MODE === 'oidc' ? oidcRouteOptionsFromEnv(process.env) : undefined,
    localIdentity:
      cfg.AUTH_MODE === 'local'
        ? { id: 'local-dev', username: 'local-dev', scopes: ['read', 'write', 'editor'] }
        : undefined,
    version: process.env['VERSION'],
    migrateOnStartup: process.env['MIGRATE_ON_STARTUP'] === 'true',
    optimizer: {
      solverVersion,
      budgetMs: cfg.SOLVER_BUDGET_MS,
      spawn: installSolverSupervisor({
        unix: '/run/wbs-solver/supervisor.sock',
        callerId,
        searchWorkers: cfg.SOLVER_SEARCH_WORKERS,
        memoryLimitMb: cfg.SOLVER_MEMORY_LIMIT_MB,
      }).spawner,
    },
  });
} catch (err) {
  logger.error({ err }, 'be-01 failed to start');
  process.exit(1);
}

// Stops accepting, waits for a retention sweep in flight, closes the file. The
// default SIGTERM would kill the process mid-DELETE against a file the other
// deployment colour is also using.
// Proof: removing this binding made the entrypoint subprocess exit 0 on a
// latched worker failure instead of joining disposal and exiting 1.
const supervisor = superviseBe(running, {
  exit: (code) => {
    process.exit(code);
  },
  report: (cause) => {
    logger.error({ err: cause }, 'be-01 background or disposal failure');
  },
});
for (const signal of ['SIGTERM', 'SIGINT'] as const) {
  process.on(signal, () => {
    void supervisor.stop();
  });
}
