import {
  buildOidcVerifier,
  oidcCredentialEvidence,
  trustedIssuerDiscovery,
  TrustedIssuerKeySets,
} from '@wbs/auth';
import { clockOf, type DelegationIssuer } from '@wbs/core';
import type { AuthenticatedUser } from '@wbs/core/service/auth.service';
import { WorkPackageAddressSearch } from '@wbs/core/service/work-package-address-search';
import type { OrganizationLimitValues } from '@wbs/domain';
import type { Logger } from '@wbs/observability';
import { SqliteResourceRuntime } from '@wbs/store-sqlite';
import { SqliteResourceUses } from '@wbs/store-sqlite';
import {
  AgentPoolRepository,
  computeProvidersOver,
  ConsentCredentialRepository,
  DomainClaimRepository,
  EmailVerificationRepository,
  EnterpriseConnectionRepository,
  ExternalIdentityRepository,
  GrantAdministrationRepository,
  InvitationRepository,
  JoinRequestRepository,
  MachineCredentialAdministrationRepository,
  MachineCredentialRepository,
  MachineTokenAuditRepository,
  NO_BOUND_ORGANIZATION,
  OnboardingRepository,
  openSqliteSource,
  OrganizationLimitsRepository,
  OrganizationRepository,
  ProvisioningTokenRepository,
  readMembershipIn,
  readOrganizationActivation,
  ScimUserRepository,
  SessionPolicyRepository,
  SharedPeopleRestoreApprovalRepository,
  SpaceRepository,
  SqliteBrowserAuthLifecycle,
  SqliteBrowserCredentialRevocations,
  SqliteCommandAccess,
  SqliteDelegationUse,
  SqliteOrganizationAccess,
  SqliteOrganizationSelection,
  TrustedIssuerAdministrationRepository,
} from '@wbs/store-sqlite';
import { canonicalOidcEmail } from '@wbs/store-sqlite/canonical-oidc-email';
import { openReadOnlyConnection } from '@wbs/store-sqlite/db';
import type { SqliteProjectReadOptions } from '@wbs/store-sqlite/project-read';
import { readStepBlockageActivation } from '@wbs/store-sqlite/step-blockage-activation';
import { StepParallelRepository } from '@wbs/store-sqlite/step-parallel';
import { WorkPackageAddressSearchRepository } from '@wbs/store-sqlite/work-package-address-search';
import { DiBag } from 'di-bag';

import { type AppOptions, buildApp } from './app';
import { type DelegationKeys, type McpServiceSettings, missingMcpServiceSettings } from './config';
import type { OidcRouteOptions } from './controller/oidc-options';
import { readDeployedCommit } from './deployed-commit';
import { OPEN } from './repository/gate';
import { probeSchema } from './repository/health-probe';
import { runMigrations } from './repository/migrate';
import { UserRepository } from './repository/user';
import { AuthoritativeDnsResolver, type DnsTransport } from './runtime/authoritative-dns/resolver';
import { SocketDnsTransport } from './runtime/authoritative-dns/transport';
import { type BackgroundFailureSource, createBackgroundFailure } from './runtime/be-supervisor';
import { nodeDigest } from './runtime/bun-runtime';
import { delegationVerifier, type MappedUserOf, REFUSE_DELEGATIONS } from './runtime/delegation';
import { REFUSE_DELEGATION_ISSUANCE } from './runtime/delegation-issuer';
import { importDelegationKeys, type ImportedDelegationKeys } from './runtime/delegation-keys';
import {
  assertDependencyMigrationRuntime,
  assertDependencyRuntime,
  BACKEND_DEPENDENCY_CAPABILITY,
} from './runtime/dependency-capability';
import { admitDependencyClient } from './runtime/dependency-client';
import { runDomainProofWorker, startDomainProofWorker } from './runtime/domain-proof-worker';
import { createEmailDelivery } from './runtime/email-delivery';
import type { EmailDeliveryConfig } from './runtime/email-delivery-config';
import {
  assertServiceSecretStrength,
  importMachineGrantKeys,
  type MachineGrantKeys,
  machineGrantVerifier,
} from './runtime/machine-grant';
import { machineGrantAuthority } from './runtime/machine-grant-authority';
import { type McpDelegationAuthority, mcpDelegationAuthority } from './runtime/mcp-delegation';
import { organizationCookieBinding } from './runtime/organization-cookie';
import {
  nativeBrowserCredentialEvidence,
  organizationCredentialEvidence,
} from './runtime/organization-credential';
import { organizationSelection } from './runtime/organization-selection';
import { type BeServices, buildServices, type OptimizerRuntime } from './services';
import { GitWorkbenchRecords, type WorkbenchRecordsConfig } from './workbench/git-records';

export interface BootOptions {
  workbenchRecords?: WorkbenchRecordsConfig;
  appOrigin: string;
  dbPath: string;
  port: number;
  logger: Logger;
  jwtKey: string;
  gwUrl: string;
  internalAuthSecret: string;
  /**
   * Operator configuration, required with no default.
   *
   * `enabled` composes the shared durable browser session authority: logout,
   * OIDC refresh and credential replacement commit through the lifecycle and
   * credential revocations, and the browser organization cookie is read and
   * issued. Both are one setting because the cookie's immediate invalidation
   * on logout (decision D2) is exactly what the lifecycle provides; a bound
   * cookie without it would outlive the logout that should end it.
   *
   * `disabled` keeps the legacy routes, `NO_BOUND_ORGANIZATION` and refusing
   * selection. Before the organization activation marker both answer every
   * organization request identically, because access resolution reads the
   * marker before any binding.
   */
  browserSessionAuthority: 'enabled' | 'disabled';
  /**
   * The caps every organization without its own `organization_limits` row
   * holds (`wbs-organization-limits` L7). Operator configuration, required
   * with no default: `loadConfig` refuses to boot without the three
   * `ORGANIZATION_DEFAULT_*` variables.
   */
  organizationDefaultLimits: OrganizationLimitValues;
  /** Parsed explicit SMTP authority; absence keeps direct/test boot callers disabled. */
  emailDelivery?: EmailDeliveryConfig;
  delegationKeys?: DelegationKeys;
  /**
   * mcp-01's dedicated secret, the machine grant keys and its authorization
   * server (`wbs-mcp-agent-surface` M3, M14). Absent means none configured: a
   * pre-activation store boots and issues nothing, and an activated store
   * refuses readiness naming every missing variable.
   */
  mcpService?: McpServiceSettings;
  /** Explicit recursive IPs; absence retains the refusing domain resolver. */
  organizationDnsResolvers?: readonly string[];
  /** Defaults to enabled exactly when authoritative DNS is configured. */
  organizationDomainProofScheduling?: 'enabled' | 'disabled';
  oidc?: OidcRouteOptions;
  localIdentity?: AuthenticatedUser;
  version?: string;
  /**
   * Local dev only, and off by default.
   *
   * A deployed container must not migrate at startup: blue and green share one
   * SQLite file during the swap overlap, so migrating on boot means green starts
   * rewriting the schema the instant the container is up — before the swap
   * executor's discrete `migrate` step, before the health gate, while blue is
   * still serving against it. The deploy path runs `migrate-cli.ts` as its own
   * step instead, strictly before anything polls `/health`.
   */
  migrateOnStartup?: boolean;
  migrationsFolder?: string;
  /**
   * Where to start looking for the checkout `/health` should name the commit of.
   *
   * Defaults to the process's working directory, which for a served tier is
   * `apps/wbs/be-01` — the reader walks up from there. It is an option only so a
   * test can point it at a repository it built itself; nothing in a deployment
   * sets it.
   */
  commitDir?: string;
  /** The installed solver process boundary, absent only in tests that do not exercise it. */
  optimizer?: OptimizerRuntime;
}

/**
 * The browser identity half of the app composition, chosen by
 * {@link BootOptions.browserSessionAuthority}.
 *
 * Enabled, one lifecycle, token store and provider revocation are shared by
 * the OIDC routes and the browser session authority (`app.ts` refuses any
 * disagreement), and organization selection reads the same revocation table
 * logout writes.
 */
function browserComposition(
  opts: BootOptions,
  services: Pick<BeServices, 'clock' | 'gate'>,
  db: ReturnType<typeof openSqliteSource>['db'],
): Pick<
  AppOptions,
  'oidc' | 'organizationSelection' | 'organizations' | 'workPackageAddressSearch'
> & {
  browserSession?: Omit<NonNullable<AppOptions['browserSession']>, 'verifyNativeBrowserCredential'>;
  projectActiveOrganizationOf: SqliteProjectReadOptions['activeOrganizationOf'];
} {
  // Proof: composing the authority whatever the setting failed `keeps the
  // legacy browser composition when disabled` and the native-logout 404 case
  // in boot-browser-session.db.test.ts (3 pass, 2 fail, 2026-10-11).
  if (opts.browserSessionAuthority === 'disabled')
    return {
      projectActiveOrganizationOf: () => NO_BOUND_ORGANIZATION,
      workPackageAddressSearch: new WorkPackageAddressSearch(
        new WorkPackageAddressSearchRepository({
          openConnection: () => openReadOnlyConnection(opts.dbPath),
          activeOrganizationOf: () => NO_BOUND_ORGANIZATION,
          now: () => services.clock.now(),
        }),
        nodeDigest,
      ),
      oidc: opts.oidc,
      // Proof: wiring legacy access here instead made `refuses the
      // work package and directory lists after activation until a session
      // binds an organization` in `boot.db.test.ts` receive 200 instead
      // of 403; watched 2026-09-27.
      organizations: new SqliteOrganizationAccess(db, NO_BOUND_ORGANIZATION, () =>
        services.clock.now(),
      ),
    };
  const revocations = new SqliteBrowserCredentialRevocations(db, services.gate);
  const lifecycle =
    opts.oidc === undefined ? undefined : new SqliteBrowserAuthLifecycle(db, services.gate);
  const oidc =
    opts.oidc === undefined || lifecycle === undefined
      ? undefined
      : // Proof: mounting `opts.oidc` unchanged made boot reject with "browser
        // lifecycle composition disagrees with OIDC routes" (`shares one
        // durable lifecycle…`, 4 pass, 1 fail, 2026-10-11).
        { ...opts.oidc, browserLifecycle: lifecycle };
  const selection = organizationSelection(
    // Proof: a marker-blind choice list made the pre-activation matrix differ
    // from the disabled composition (3 pass, 2 fail, 2026-10-11).
    new SqliteOrganizationSelection(db),
    // The native session key, under its own token type and audience, so a
    // selection cannot be presented as an access token or the reverse.
    organizationCookieBinding(opts.jwtKey, () => services.clock.now()),
    // Proof: a lookup that never answers revoked let the old access and
    // organization cookie pair list work packages after its logout committed
    // (`refuses the whole old token…`, 4 pass, 1 fail, 2026-10-11).
    revocations,
    // The same rule evaluation resolution applies, read with membership.
    (principal, organizationId) => organizations.admitTo(principal, organizationId),
  );
  const organizations: SqliteOrganizationAccess = new SqliteOrganizationAccess(
    db,
    selection.activeOrganizationOf,
    () => services.clock.now(),
  );
  const projectActiveOrganizationOf: SqliteProjectReadOptions['activeOrganizationOf'] = (
    snapshot,
  ) =>
    organizationSelection(
      new SqliteOrganizationSelection(snapshot),
      organizationCookieBinding(opts.jwtKey, () => services.clock.now()),
      new SqliteBrowserCredentialRevocations(snapshot, OPEN),
      (principal, organizationId) =>
        new SqliteOrganizationAccess(snapshot, NO_BOUND_ORGANIZATION, () =>
          services.clock.now(),
        ).admitTo(principal, organizationId),
    ).activeOrganizationOf;
  return {
    projectActiveOrganizationOf,
    oidc,
    browserSession: {
      lifecycle,
      tokens: oidc?.tokens,
      revokeProvider: oidc?.client.revoke,
      revocations,
    },
    organizationSelection: selection.endpoints,
    // Proof: keeping NO_BOUND_ORGANIZATION here refused the freshly selected
    // pair with 403 before any logout (`refuses the whole old token…`, 4 pass,
    // 1 fail, 2026-10-11).
    organizations,
    workPackageAddressSearch: new WorkPackageAddressSearch(
      new WorkPackageAddressSearchRepository({
        openConnection: () => openReadOnlyConnection(opts.dbPath),
        activeOrganizationOf: projectActiveOrganizationOf,
        now: () => services.clock.now(),
      }),
      nodeDigest,
    ),
  };
}

/**
 * MCP organization delegation (tasks 2.5, 6.4, 6.6): the verifier every
 * route's identity resolver uses, and the authority mcp-01's internal routes
 * call. Without a configured key pair every delegation is refused and nothing
 * is issued. With one, nothing is listed or issued before the organization
 * activation marker and every delegation is refused by organization access,
 * so configuration alone still creates no authority.
 *
 * Delegated requests take their organization from the delegation, never a
 * session binding, so this access needs no browser binding and serves both
 * browser compositions.
 */
function mcpDelegationComposition(
  db: ReturnType<typeof openSqliteSource>['db'],
  services: BeServices,
  keys: ImportedDelegationKeys | undefined,
): Pick<AppOptions, 'delegation' | 'mcpDelegation'> & {
  readonly mcpDelegation: McpDelegationAuthority;
} {
  const now = () => services.clock.now();
  const users = new UserRepository(db, OPEN);
  const mappedUserOf: MappedUserOf = async (pair) => {
    const userId = await new ExternalIdentityRepository(db, OPEN).findUserId(pair);
    return userId === null ? null : users.findById(userId);
  };
  const access = new SqliteOrganizationAccess(db, NO_BOUND_ORGANIZATION, now);
  const machineCredentials = new MachineCredentialRepository(db, services.gate);
  const consentCredentialOf = (credentialId: string) => machineCredentials.findById(credentialId);
  return {
    // Proof: wiring REFUSE_DELEGATIONS here with keys configured made
    // `lists, issues and verifies an MCP delegation only after activation`
    // in `mcp-delegation.boot.db.test.ts` answer 401 to the issued delegation; watched 2026-10-21.
    delegation:
      keys === undefined
        ? REFUSE_DELEGATIONS
        : delegationVerifier(
            keys.verifyKey,
            mappedUserOf,
            (issuer, jti, expiresAt, at) =>
              new SqliteDelegationUse(db, services.gate).consume(issuer, jti, expiresAt, at),
            now,
            (userId) => users.findById(userId),
            // Proof: with this reader left out, `offers dany's agents at
            // consent, and a consent as claire mints her credential` and the
            // two consent tests after it in mcp-01's
            // `organization-delegation.boot.test.ts` failed; watched 2026-10-22.
            consentCredentialOf,
          ),
    mcpDelegation: mcpDelegationAuthority({
      // mcp-01 forwards a human's configured-issuer token; an invalid one, and
      // a machine bearer (M9: a key, another issuer's JWT or a groups-less
      // one), is no upstream sign-in at all.
      authenticate: async (token) => {
        const outcome = await services.auth.authenticateOrRefuse(token);
        return outcome === 'invalid_token' || outcome === 'machine_bearer_not_accepted'
          ? null
          : outcome;
      },
      choices: new SqliteOrganizationSelection(db),
      organizations: access,
      credentialFactsOf: (principal, organizationId) =>
        access.credentialFactsOf(principal, organizationId),
      mappedUserOf,
      isMember: (userId, organizationId) =>
        Promise.resolve(readMembershipIn(db, organizationId, userId) !== null),
      activationState: () => readOrganizationActivation(db),
      signingKey: keys?.signingKey ?? null,
      consents: new ConsentCredentialRepository(db, services.gate),
      consentCredentialOf,
      now,
    }),
  };
}

/** No mcp-01 service setting configured. */
const NO_MCP_SERVICE_SETTINGS: McpServiceSettings = {
  internalSecret: null,
  grantSigningKeys: null,
  authorizationServer: null,
};

/**
 * Machine grants (`wbs-mcp-agent-surface` M3): the identity that admits
 * mcp-01's dedicated secret and the grants it carries, and the issuance its
 * token endpoint asks for. Issuance reads the activation marker per request,
 * so a process started before activation issues once the marker is set.
 */
function machineGrantComposition(
  db: ReturnType<typeof openSqliteSource>['db'],
  services: BeServices,
  settings: McpServiceSettings,
  keys: MachineGrantKeys | null,
): Pick<AppOptions, 'mcpService' | 'machineGrants'> {
  const now = () => services.clock.now();
  return {
    mcpService: {
      secret: settings.internalSecret,
      verifyGrant: keys === null ? null : machineGrantVerifier(keys, now),
      grantKeySecrets:
        settings.grantSigningKeys === null
          ? []
          : [
              settings.grantSigningKeys.current,
              ...(settings.grantSigningKeys.previous === null
                ? []
                : [settings.grantSigningKeys.previous]),
            ],
    },
    machineGrants: machineGrantAuthority({
      activationState: () => readOrganizationActivation(db),
      keys,
      authorizationServer: settings.authorizationServer,
      admitProof: (presented, audienceRoot) =>
        services.auth.admitMachineProof(presented, audienceRoot),
      audit: new MachineTokenAuditRepository(db, services.gate),
      now,
    }),
  };
}

export interface RunningBe {
  /** Terminal worker failure; observation immediately replays an already-latched cause. */
  readonly backgroundFailure: BackgroundFailureSource;
  services: BeServices;
  /** Remains refusing even when a matching delegation key pair is configured. */
  delegationIssuer: DelegationIssuer;
  port: number;
  stop: () => Promise<void>;
}

interface BootDependencies {
  /** Injects the scheduler clock/lifecycle while retaining the boot-owned sweep. */
  readonly startProofWorker?: typeof startDomainProofWorker;
  /** Local protocol fixtures keep the production adapter, codec and destination guards. */
  readonly dnsTransport?: DnsTransport;
  /** Opens the source whose lifetime this boot owns. */
  readonly openSource: typeof openSqliteSource;
  /** Test seam for inspecting the production app composition before listening. */
  readonly makeApp?: typeof buildApp;
  /** Test seam for exercising boot without a host socket. */
  readonly startListener?: (app: BuiltApp, port: number, ready: () => void) => void;
}

/** The opened source, named through the seam so a test double satisfies the same type. */
type OwnedSource = ReturnType<BootDependencies['openSource']>;

/** The mounted application, named without restating Elysia's generic instantiation. */
type BuiltApp = ReturnType<typeof buildApp>;

/**
 * Everything between an empty process and a serving be-01.
 *
 * It is a function, and it is tested. `retention.start()` living in a top-level
 * script meant "the timer is running in production" was a claim no test could
 * reach — the same shape of gap as the `runRetention` that had no caller at all.
 *
 * **It owns what it acquires.** The bag opens the source, admits the schema and
 * dependency runtime, composes services, inspects the runtime ledger, starts retention, mounts the listener and starts
 * configured proof scheduling, in that order,
 * and releases them in the reverse of it. A step that fails takes the whole
 * startup down with it and gives back every resource the earlier steps took;
 * that is why this is `async` — `source.close()` and `retention.stop()` are
 * promises, and a synchronous boot could not wait for them before rethrowing.
 * It rejects with `DiBagServiceReadinessError`, whose `cause` is the original failure.
 */
export async function bootBe01(
  opts: BootOptions,
  dependencies: BootDependencies = { openSource: openSqliteSource },
): Promise<RunningBe> {
  // Read once, first: the modules already loaded are the commit this process
  // runs, whatever the checkout moves to later. `/health` reports it beside
  // the per-request `commit` so a deploy can tell a stale watcher from a
  // landed reset (`tools/tool-devsync/src/sync.ts`, `convergeBootCommits`).
  const bootCommit = readDeployedCommit(opts.commitDir);
  // Keys are parsed before storage opens, so a broken configured pair cannot
  // hide until a later activation.
  const delegationKeys =
    opts.delegationKeys === undefined ? undefined : await importDelegationKeys(opts.delegationKeys);
  const mcpService = opts.mcpService ?? NO_MCP_SERVICE_SETTINGS;
  const grantKeys =
    mcpService.grantSigningKeys === null
      ? null
      : await importMachineGrantKeys(mcpService.grantSigningKeys);
  // Proof: with this check removed, `refuses a weak MCP_BE_INTERNAL_SECRET
  // before opening storage` (machine-grant.boot.db.test.ts) booted; watched
  // 2026-10-26.
  if (mcpService.internalSecret !== null)
    assertServiceSecretStrength(mcpService.internalSecret, 'MCP_BE_INTERNAL_SECRET');
  // Proof: dropping scheduling in the combined SMTP/DNS boot test observed0 workers instead of1.
  const schedulesProofs =
    opts.organizationDomainProofScheduling === undefined
      ? opts.organizationDnsResolvers !== undefined
      : opts.organizationDomainProofScheduling === 'enabled';
  // Proof: removing this guard made `enabled scheduling without authoritative
  // DNS` open SQLite and reach the listener instead of refusing configuration.
  if (schedulesProofs && opts.organizationDnsResolvers === undefined)
    throw new Error('domain proof scheduling requires authoritative DNS configuration');
  const backgroundFailure = createBackgroundFailure();
  const domainResolver =
    opts.organizationDnsResolvers === undefined
      ? undefined
      : new AuthoritativeDnsResolver(
          opts.organizationDnsResolvers,
          dependencies.dnsTransport ?? new SocketDnsTransport(),
        );
  const clock = clockOf({ now: () => Date.now(), newId: () => crypto.randomUUID() });
  const workbenchRecords =
    opts.workbenchRecords === undefined
      ? undefined
      : new GitWorkbenchRecords(opts.workbenchRecords, () => new Date(clock.now()));
  await workbenchRecords?.check();
  const state = { migrationsApplied: false, stopping: false };
  // Proof: replacing this with disabled delivery failed the combined boot submission after a real proof sweep.
  const emailDelivery = createEmailDelivery(opts.emailDelivery ?? { kind: 'disabled' });
  const bag = await DiBag.createBuilder()
    .withServices({
      // One connection for the process, opened through `openDrizzle` so the
      // per-connection pragmas (WAL, busy_timeout) are set and asserted.
      // Proof: on 2026-09-20, dropping this disposal made the occupied-port
      // test report `Expected: 1`, `Received: 0` source closes (0 pass, 1 fail).
      source: DiBag.providerWithDisposal({
        provider: DiBag.createProvider(
          // Proof: omitting the defaults here made `enforces the agent person
          // cap with the configured defaults once activated` (boot.db.test.ts)
          // throw "an agent person was added under scoped access without
          // organization limits"; watched 2026-10-22.
          (): OwnedSource =>
            dependencies.openSource({
              dbPath: opts.dbPath,
              // Proof: binding an empty source descriptor while advertising V1 made real backend external admission fail instead of persisting its identity.
              dependencyCapability: BACKEND_DEPENDENCY_CAPABILITY,
              organizationDefaultLimits: opts.organizationDefaultLimits,
            }),
          { factoryReturnKind: 'sync-value' },
        ),
        // Proof: on 2026-09-20, swallowing this refusal produced no cleanup
        // error: expected `DiBagCleanupError`, received `undefined`.
        disposeService: (source) => source.close(),
      }),
      // Proof: replacing all admittedSource dependencies with source let real
      // listener/DNS/retention/optimizer startup run against enabled authority
      // in cross-work-package-dependency.boot.db.test.ts (2026-10-22).
      admittedSource: DiBag.createProvider(
        ({ source }: { source: OwnedSource }): OwnedSource => {
          if (opts.migrateOnStartup === true) {
            // Proof: moving this after runMigrations changed the complete schema/ledger
            // certificate in enabled-empty pending-migration boot refusal (2026-10-23).
            assertDependencyMigrationRuntime(
              source.db,
              BACKEND_DEPENDENCY_CAPABILITY,
              opts.migrationsFolder ?? './drizzle',
            );
            runMigrations(opts.dbPath, opts.migrationsFolder ?? './drizzle');
          }
          readStepBlockageActivation(source.db);
          // Proof: removing this invocation persisted local-dev during the real
          // enabled-empty boot refusal test (2026-10-22). Removing it also started
          // services after a migration dropped the receipt table (2026-10-23).
          assertDependencyRuntime(source.db, BACKEND_DEPENDENCY_CAPABILITY);
          // An activated store serves machine grants, so their secret, keys and
          // authorization server are required, never defaulted
          // (`wbs-mcp-agent-surface` M3).
          // Proof: with this refusal disabled, `refuses an activated store
          // without the machine grant settings, naming them`
          // (machine-grant.boot.db.test.ts) saw boot resolve with no readiness
          // failure; watched 2026-10-26.
          const missing = missingMcpServiceSettings(mcpService);
          if (missing.length > 0 && readOrganizationActivation(source.db) === 'activated')
            throw new Error(
              `be-01 refuses an activated store without ${missing.join(', ')}; see docs/runbook-organization-activation.md`,
            );
          if (opts.localIdentity !== undefined)
            new UserRepository(source.db, OPEN).ensureLocalIdentity(opts.localIdentity, {
              at: Date.now(),
              by: opts.localIdentity.id,
            });
          return source;
        },
        { factoryReturnKind: 'sync-value' },
      ),
      browser: DiBag.createProvider(
        ({ admittedSource: source }: { admittedSource: OwnedSource }) =>
          browserComposition(opts, { clock, gate: source.gate }, source.db),
        { factoryReturnKind: 'sync-value' },
      ),
      services: DiBag.createProvider(
        ({
          admittedSource: source,
          browser,
        }: {
          admittedSource: OwnedSource;
          browser: ReturnType<typeof browserComposition>;
        }): BeServices =>
          buildServices({
            createWorkPackageObservation: (configured) =>
              configured.createWorkPackageObservation({
                activeOrganizationOf: browser.projectActiveOrganizationOf,
                now: () => clock.now(),
              }),
            createSpaceRead: (configured) =>
              configured.createSpaceRead({
                activeOrganizationOf: browser.projectActiveOrganizationOf,
                now: () => clock.now(),
              }),
            projectRead: source.createProjectRead({
              activeOrganizationOf: browser.projectActiveOrganizationOf,
              now: () => clock.now(),
            }),
            source,
            clock,
            commandAccess: new SqliteCommandAccess(
              source.db,
              browser.organizations,
              new MachineCredentialRepository(source.db, source.gate),
            ),
            logger: opts.logger,
            jwtKey: opts.jwtKey,
            gwUrl: opts.gwUrl,
            internalAuthSecret: opts.internalAuthSecret,
            pushFetch: globalThis.fetch,
            oidc:
              opts.oidc === undefined
                ? undefined
                : buildOidcVerifier(opts.oidc.verifier, opts.oidc),
            passwordSessions: opts.oidc !== undefined && opts.oidc.passwordLoginEnabled !== false,
            localIdentity: opts.localIdentity,
            // Proof: omitting this binding made `refuses a stranger issuer's
            // JWT invalid_token once booted` (boot.db.test.ts) authenticate
            // the token as null (unauthenticated); watched 2026-10-22.
            trustedIssuers: {
              tokens: new TrustedIssuerKeySets({
                fetch: globalThis.fetch,
                report: (fields, message) => {
                  opts.logger.warn(fields, message);
                },
              }),
              configuredIssuer: configuredIssuerOf(opts.oidc),
            },
            optimizer: opts.optimizer,
          }),
        { factoryReturnKind: 'sync-value' },
      ),
      readiness: DiBag.createProvider(
        async ({
          admittedSource: source,
          services: _services,
        }: {
          admittedSource: OwnedSource;
          services: BeServices;
        }): Promise<void> => {
          // Proof: reintroducing migration here made the once-preparation test observe a second actual migration call (R10, 2026-10-26).
          opts.logger.info('be-01 inspecting runtime ledger (schema admitted)');
          // Proof: P-final-02 omitted inspection; the held-inspection boot test
          // observed listening first. Missing/corrupt ledger tests also reject here.
          // Proof: P-final-01 replaced the UoW with standalone inspection; the
          // second-connection boot regression falsely refused a healthy ledger's counts.
          await source.uow.run(async (scope) => {
            await scope.stores.runtimeCommands.inspectLedger();
            return { commit: false, value: undefined };
          });
          state.migrationsApplied = true;
          if (opts.migrateOnStartup === true) opts.logger.info('migrations applied');
        },
        { factoryReturnKind: 'native-promise' },
      ),
      // Registered rather than started beside `listen`: a timer nobody stops
      // outlives the file it sweeps, so what starts it is now what the bag can
      // stop, and it stops before the source closes because it depends on it.
      retention: DiBag.providerWithDisposal({
        provider: DiBag.createProvider(
          async ({
            services,
            readiness,
          }: {
            services: BeServices;
            readiness: Promise<void>;
          }): Promise<BeServices['retention']> => {
            // Proof: P6-02 removed this await; the held-inspection test
            // observed retention.start once while inspection remained held.
            await readiness;
            services.retention.start();
            return services.retention;
          },
          { factoryReturnKind: 'native-promise' },
        ),
        // Proof: on 2026-09-20, dropping this disposal made the refused-release
        // test report `Expected: false`, `Received: true` for timer activity.
        disposeService: (retention) => retention.stop(),
      }),
      // The claim lease sweep (`wbs-claim-leases` L7), registered as retention
      // is so it stops before the source it releases through closes.
      claimLeases: DiBag.providerWithDisposal({
        provider: DiBag.createProvider(
          async ({
            services,
            readiness,
          }: {
            services: BeServices;
            readiness: Promise<void>;
          }): Promise<BeServices['claimLeases']> => {
            // The sweep reads and writes claims; it starts only after the ledger is ready.
            // Proof: F1 omitted this await; `holds listener, retention, claim sweep and proof
            // workers until actual ledger inspection settles` (runtime-command.boot.db.test.ts)
            // saw one sweep start while inspection was held (0 pass, 1 fail), 2026-10-25.
            await readiness;
            // Proof: with this start removed, `starts the claim lease sweep with
            // the process` (boot.db.test.ts) read it stopped (36 pass, 1 fail);
            // watched 2026-10-23.
            services.claimLeases.start();
            return services.claimLeases;
          },
          { factoryReturnKind: 'native-promise' },
        ),
        disposeService: (sweep) => sweep.stop(),
      }),
      // The listener is the last thing acquired and the first thing released.
      // `providerWithDisposal` owns the app this returns; the pushed disposers own what
      // the factory took on the way, so a failure between `listen` and the
      // optimizer releases both at once instead of leaving a bound socket.
      // Pushed disposers run last first, after the `providerWithDisposal` one: app.stop,
      // optimizer.stop, retention.stop, source.close — the order this process
      // has always shut down in.
      server: DiBag.providerWithDisposal({
        provider: DiBag.createProvider(
          async (
            {
              admittedSource: source,
              services,
              browser,
              retention,
              claimLeases,
            }: {
              admittedSource: OwnedSource;
              services: BeServices;
              browser: ReturnType<typeof browserComposition>;
              // Read for its edge as `retention` is (its disposer runs after the
              // listener's), and handed to the app so a revoke asks it for a tick.
              claimLeases: Promise<BeServices['claimLeases']>;
              // Await startup and keep the timer's disposer after the listener's.
              // Dropping this edge also prevents timer acquisition.
              // Proof: on 2026-09-20, dropping this edge made the timer test
              // report `Expected: true`, `Received: false` (0 pass, 1 fail).
              retention: Promise<BeServices['retention']>;
            },
            factoryCtx,
          ): Promise<BuiltApp> => {
            // Proof: P6-03 removed this await; the held-inspection test
            // observed one listener before inspection settled.
            await retention;
            const claimLeaseSweep = await claimLeases;
            const db = source.db;
            // Proof: removing this resolver binding made the activated
            // `immediate configured sweep` fail instead of recording DNS absence.
            const domains = new DomainClaimRepository(db, services.gate, undefined, domainResolver);

            const app = (dependencies.makeApp ?? buildApp)({
              appOrigin: opts.appOrigin,
              clock: services.clock,
              get migrationsApplied() {
                return state.migrationsApplied;
              },
              auth: services.auth,
              credentialEvidence: organizationCredentialEvidence(
                services.auth,
                opts.jwtKey,
                opts.oidc === undefined
                  ? undefined
                  : oidcCredentialEvidence(opts.oidc.verifier, opts.oidc),
              ),
              // Proof: constructing a second LoginThrottle here made
              // boot.db.test.ts receive HTTP 401 instead of 429 (0 pass, 1 fail,
              // 13 filtered).
              loginThrottle: services.loginThrottle,
              ...browser,
              browserSession:
                browser.browserSession === undefined
                  ? undefined
                  : {
                      ...browser.browserSession,
                      verifyNativeBrowserCredential: nativeBrowserCredentialEvidence(
                        services.auth,
                        opts.jwtKey,
                      ),
                    },
              spaceRead: services.spaceRead,
              spacePreview: services.spacePreview,
              projects: services.projects,
              workPackages: services.workPackages,
              memberships: new OrganizationRepository(db, services.gate),
              grants: new GrantAdministrationRepository(db, services.gate),
              sharedPeopleRestoreApprovals: new SharedPeopleRestoreApprovalRepository(
                db,
                services.gate,
              ),
              // Proof: omitted binding answered configured boot's real TXT
              // acceptance with 503 dns_unavailable instead of 200 (2026-10-16).
              domains,
              sessionPolicies: new SessionPolicyRepository(db, services.gate),
              // Proof: omitting this binding made `serves the organization
              // limits with the configured defaults once activated`
              // (boot.db.test.ts) fail on "boot composed no limits store"; watched 2026-10-22.
              organizationLimits: new OrganizationLimitsRepository(
                db,
                opts.organizationDefaultLimits,
                // Proof: limits-boot-gate-dependency failed `serves the organization limits with the configured defaults once activated` with the injected fault; restored GREEN.
                services.gate,
              ),
              pendingMemberships: new ScimUserRepository(db, services.gate),
              enterpriseConnections: new EnterpriseConnectionRepository(db, services.gate),
              // Proof: omitting this binding made `serves SCIM provisioning
              // from the shared database once activated` (boot.db.test.ts)
              // answer a stored token 401 instead of 200; watched 2026-10-12.
              provisioning: {
                tokens: new ProvisioningTokenRepository(db, services.gate),
                users: new ScimUserRepository(db, services.gate),
                clock: services.clock,
                canonicalUserName: canonicalOidcEmail,
              },
              // Proof: omitting this binding made `serves machine credential
              // administration from the shared database once activated`
              // (boot.db.test.ts) throw `boot did not wire machine
              // credentials`: the fallback answers every route
              // no_active_organization; watched 2026-10-22.
              machineCredentials: new MachineCredentialAdministrationRepository(db, services.gate),
              // Proof: omitting this binding made `serves agent pools from the
              // shared database once activated` (boot.db.test.ts) throw `boot
              // did not wire agent pools`; watched 2026-10-28.
              agentPools: new AgentPoolRepository(
                db,
                services.gate,
                opts.organizationDefaultLimits,
              ),
              mcpAuthorizationServer: mcpService.authorizationServer,
              claimLeases: claimLeaseSweep,
              // Proof: omitting this binding made `serves trusted issuer
              // administration from the shared database once activated`
              // (boot.db.test.ts) throw `boot did not wire trusted issuers`:
              // the fallback answers every route no_active_organization;
              // watched 2026-10-22.
              trustedIssuers: {
                administration: new TrustedIssuerAdministrationRepository(db, services.gate),
                discovery: trustedIssuerDiscovery({ fetch: globalThis.fetch }),
                configuredIssuer: configuredIssuerOf(opts.oidc),
              },
              // Proof: omitting this binding made `serves compute provider
              // administration from the shared database once activated`
              // (boot.db.test.ts) throw `boot did not wire compute providers`;
              // watched 2026-10-22.
              computeProviders: computeProvidersOver(db, services.gate),
              resourceUses: new SqliteResourceUses(db, services.gate),
              resourceRuntime: new SqliteResourceRuntime(db, services.gate),
              onboarding: new OnboardingRepository(db, services.gate),
              emailVerification: new EmailVerificationRepository(db, services.gate),
              invitations: new InvitationRepository(db, services.gate),
              joinRequests: new JoinRequestRepository(db, services.gate),
              spaces: new SpaceRepository(db, services.gate),
              // Proof: replacing this bound service with the raw rank repository
              // left the cold boot rank move without its second durable a2 event
              // in boot.db.test.ts (R5 boot-rank-binding).
              workPackageRanks: services.workPackageRanks,
              accessDecisions: services.accessDecisions,
              // Proof: retaining the refusing sink made boot's real-TLS challenge test answer503 instead of201.
              emailDelivery,
              steps: services.steps,
              calendarMarkers: services.calendarMarkers,
              stepParallels: new StepParallelRepository(db, services.gate),
              workItems: services.workItems,
              planExports: services.planExports,
              workPackageObservation: services.workPackageObservation,
              optimizer: services.optimizer,
              savedPlans: services.savedPlans,
              directory: services.directory,
              capacity: services.capacity,
              priorityBands: services.priorityBands,
              history: services.history,
              replay: services.replay,
              probeDatabase: () => probeSchema(db),
              admitDependencyClient: (claim) =>
                admitDependencyClient(db, BACKEND_DEPENDENCY_CAPABILITY, claim),
              writes: {
                commandAccess: services.commandAccess,
                imports: services.imports,
                uow: services.uow,
                // The batch's own services, over stores that hold no turn: the
                // runner takes the process's one turn for the whole batch, and
                // a store of its own that asked for another would wait for the
                // batch itself.
                batch: services.batch,
                announcements: services.announcements,
                // Proof: omitting boot's delivery forwarding made the booted
                // cold shared command return 500 and record no downstream row.
                committedFanout: services.committedFanout,
              },
              // Read per call, not captured here: dev's deploy is a `git reset`
              // under live watchers, so this process outlives the commit it
              // started on.
              deployedCommit: () => readDeployedCommit(opts.commitDir),
              bootCommit,
              internalAuthSecret: opts.internalAuthSecret,
              ...(workbenchRecords === undefined ? {} : { workbenchRecords }),
              ...mcpDelegationComposition(db, services, delegationKeys),
              // Proof: omitting this binding made `issues a grant once activated
              // and admits it on the next call` (machine-grant.boot.db.test.ts)
              // answer the grant request 401; watched 2026-10-26.
              ...machineGrantComposition(db, services, mcpService, grantKeys),
              version: opts.version,
            });
            // Pushed before `listen`, because from here on there is something
            // to give back. On the clean path the `providerWithDisposal` below stops the
            // app and this sees `service-disposed` and does nothing.
            // Proof: on 2026-09-20, deleting this push made startup rollback
            // report `Expected: true`, `Received: false` for a refused port.
            factoryCtx.pushDisposer(async (disposerCtx) => {
              if (disposerCtx.reason !== 'service-disposed') await app.stop();
            });
            // Readiness and retention have settled before acquiring a socket.
            const startListener =
              dependencies.startListener ??
              ((server: BuiltApp, port: number, ready: () => void) => server.listen(port, ready));
            startListener(app, opts.port, () => {
              opts.logger.info(
                { port: opts.port },
                'be-01 listening (schema and runtime ledger admitted)',
              );
            });
            services.optimizer?.start();
            factoryCtx.pushDisposer(async () => {
              await services.optimizer?.stop();
            });
            // Proof: bypassing this selection started workers in both
            // `disabled scheduling` cases. Removing the binding made `immediate
            // configured sweep` see zero workers. Moving startup before ready
            // made failed-listener and failed-schema tests observe one worker.
            if (schedulesProofs) {
              const worker = (dependencies.startProofWorker ?? startDomainProofWorker)({
                sweep: async (signal, limit) => {
                  await runDomainProofWorker(
                    domains,
                    services.clock.now(),
                    () => services.clock.now(),
                    limit,
                    signal,
                  );
                },
              });
              factoryCtx.pushDisposer(async () => {
                state.stopping = true;
                // Proof: omitting this release left DNS un-aborted in
                // `stop aborts DNS`; removing await closed SQLite while that
                // test still held cleanup. It spans an event-loop turn because
                // ten microtasks let the missing-await mutation survive.
                await worker.stop();
              });
              void worker.completed.then(
                () => {
                  // Proof: suppressing this report hid `latches unexpected
                  // worker normal completion`; reporting during expected stop
                  // broke `stop aborts DNS`'s empty-failure assertion.
                  if (!state.stopping)
                    backgroundFailure.report(
                      new Error('domain proof worker completed before shutdown'),
                    );
                },
                (cause: unknown) => {
                  // Proof: omitting this observer hid `latches unexpected
                  // worker rejection`. Cleanup failure during stop remains terminal.
                  backgroundFailure.report(cause);
                },
              );
            }
            return app;
          },
          { factoryReturnKind: 'native-promise', factoryReceivesContext: true },
        ),
        // A block body, not `(app) => app.stop()`: Elysia's `stop()` resolves to
        // the application, and a disposer must resolve to nothing.
        // Proof: on 2026-09-20, replacing `app.stop()` with a resolved promise
        // made source close observe `Expected: true`, `Received: false`.
        // Proof: replacing this disposer with Promise.resolve() made
        // `stop aborts DNS` observe listenerStops 0 instead of 1. The valid
        // omission reached that assertion before controlled DNS cleanup joined.
        disposeService: async (app) => {
          await app.stop();
        },
      }),
    })
    .buildContainer()
    .ensureServicesReady(['server']);

  const services = bag.resolve('services');
  const app = await bag.resolve('server');

  return {
    backgroundFailure: backgroundFailure.source,
    services,
    // Proof (2026-09-28): replacing this binding with an accepting function
    // failed boot.db.test.ts's configured-key issuer refusal assertion.
    delegationIssuer: REFUSE_DELEGATION_ISSUANCE,
    port: app.server?.port ?? opts.port,
    /**
     * Releases in the reverse of the start order: the listener stops accepting,
     * then the proof scheduler is aborted and joined, then the optimizer and
     * retention sweep are waited out, then the file
     * is closed.
     *
     * Proof: closing first made the boot lifecycle test observe both
     * `optimizerRunning: true` and `retentionRunning: true` at source close
     * (0 pass, 1 fail, 14 filtered, 1 assertion).
     *
     * A disposer that rejects makes this reject with `DiBagDisposalError`, whose
     * `failures` name the resource; every other release is still attempted.
     * Repeated calls do not rerun disposers. They replay the first close's
     * outcome, including its cleanup error.
     */
    stop: () => {
      state.stopping = true;
      return bag.close();
    },
  };
}

/**
 * The configured sign-in issuer's Issuer Identifier as discovery publishes
 * it, or null for a deployment without OIDC (`wbs-machine-credentials` A13,
 * A16).
 */
function configuredIssuerOf(oidc: OidcRouteOptions | undefined): () => Promise<string | null> {
  if (oidc === undefined) return () => Promise.resolve(null);
  return () => oidc.issuer();
}
