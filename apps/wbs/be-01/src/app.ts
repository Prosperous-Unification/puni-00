import type { DeliveryReader } from '@shared/delivery';
import { createGitHubDeliveryReader } from '@shared/delivery-github';
import type { DependencyClientRefusal, VerifyStepWorkflowCompletion } from '@wbs/contracts';
import type { SessionFeatures } from '@wbs/contracts';
import type { AccessDecisions } from '@wbs/core';
import type { DependencyContext } from '@wbs/core';
import type { CommandAccess } from '@wbs/core';
import type { ResourceRuntime } from '@wbs/core';
import type { ResourceUses } from '@wbs/core';
import type { StepParallelStore } from '@wbs/core';
import type {
  Broadcaster,
  CapacityModeSwitch,
  Clock,
  DomainChallenges,
  EditAdmission,
  EmailDelivery,
  EmailVerification,
  EnterpriseConnections,
  GrantAdministration,
  HistoryService,
  ImportService,
  Invitation,
  JoinRequest,
  MembershipAdministration,
  Onboarding,
  OrganizationAccess,
  OrganizationLimits,
  ReplayOrchestrator,
  SavedPlanService,
  ScimUsers,
  SessionPolicies,
  SharedPeopleRestoreApprovals,
  SpacePreview,
  SpaceRead,
  SpaceRollUpRead,
  SpaceStore,
  WorkPackageRankStore,
} from '@wbs/core';
import type {
  AgentPools,
  CapacityReports,
  ComputeProviderAdministration,
  MachineCredentialAdministration,
  Scope,
  TrustedIssuerAdministration,
  TrustedIssuerDiscovery,
  UnitOfWork,
} from '@wbs/core';
import {
  clockOf,
  INACTIVE_AGENT_POOLS,
  INACTIVE_GRANT_ADMINISTRATION,
  INACTIVE_MACHINE_CREDENTIAL_ADMINISTRATION,
  INACTIVE_TRUSTED_ISSUER_ADMINISTRATION,
  NO_COMPUTE_PROVIDERS,
} from '@wbs/core';
import { agentPoolRoutes } from '@wbs/core/http/agent-pool.routes';
import { capacityModeRoutes } from '@wbs/core/http/capacity-mode.routes';
import { claimLeaseRoutes } from '@wbs/core/http/claim-lease.routes';
import { computeProviderRoutes } from '@wbs/core/http/compute-provider.routes';
import { deliveryRoutes } from '@wbs/core/http/delivery.routes';
import { domainRoutes } from '@wbs/core/http/domain.routes';
import { emailVerificationRoutes } from '@wbs/core/http/email-verification.routes';
import { grantRoutes } from '@wbs/core/http/grant.routes';
import { invitationRoutes } from '@wbs/core/http/invitation.routes';
import { joinRequestRoutes } from '@wbs/core/http/join-request.routes';
import { machineCredentialRoutes } from '@wbs/core/http/machine-credential.routes';
import { onboardingRoutes } from '@wbs/core/http/onboarding.routes';
import { organizationRoutes } from '@wbs/core/http/organization.routes';
import { organizationLimitsRoutes } from '@wbs/core/http/organization-limits.routes';
import { organizationSettingsRoutes } from '@wbs/core/http/organization-settings.routes';
import { personLoadRoutes } from '@wbs/core/http/person-load.routes';
import { projectRoutes } from '@wbs/core/http/project.routes';
import { provisioningTokenRoutes } from '@wbs/core/http/provisioning-token.routes';
import { resourceRuntimeRoutes } from '@wbs/core/http/resource-runtime.routes';
import { resourceUseRoutes } from '@wbs/core/http/resource-use.routes';
import { runtimeCommandRoutes } from '@wbs/core/http/runtime-command.routes';
import { sessionPolicyRoutes } from '@wbs/core/http/session-policy.routes';
import { sharedPeopleRestoreRoutes } from '@wbs/core/http/shared-people-restore.routes';
import { spaceRoutes } from '@wbs/core/http/space.routes';
import { spaceSettingsRoutes } from '@wbs/core/http/space-settings.routes';
import { ssoConnectionRoutes } from '@wbs/core/http/sso-connection.routes';
import { stepCatalogueRoutes } from '@wbs/core/http/step-catalogue.routes';
import { trustedIssuerRoutes } from '@wbs/core/http/trusted-issuer.routes';
import { workPackageAddressRoutes } from '@wbs/core/http/work-package-address.routes';
import { workPackageMoveRoutes } from '@wbs/core/http/work-package-move.routes';
import { workPackageRankRoutes } from '@wbs/core/http/work-package-rank.routes';
import { workPackageSettingsRoutes } from '@wbs/core/http/work-package-settings.routes';
import type { LoginThrottle } from '@wbs/core/module/authentication/login-throttle';
import type { CalendarMarkerService } from '@wbs/core/module/calendar-marker/calendar-marker.resource';
import type { CapacityService } from '@wbs/core/module/capacity/capacity.resource';
import type { DirectoryService } from '@wbs/core/module/directory/directory.resource';
import type { ClaimLeaseSweep } from '@wbs/core/module/plan-commands/claim-lease-sweep';
import { createAdmittedWrites } from '@wbs/core/module/plan-commands/composition';
import { createRuntimeReceiver } from '@wbs/core/module/plan-commands/composition';
import { createPlanCommandRunner } from '@wbs/core/module/plan-commands/composition';
import type { PriorityBandService } from '@wbs/core/module/priority-band/priority-band.resource';
import type { StepService } from '@wbs/core/module/step/step.resource';
import type { WorkItemService } from '@wbs/core/module/work-item/work-item.resource';
import type { WorkPackageService } from '@wbs/core/module/work-package/work-package.resource';
import { createWorkPackageOpening } from '@wbs/core/module/work-package/work-package-opening';
import type {
  BeforeStepRemoval,
  BeforeStepWrite,
  BeforeWorkPackageUpdate,
} from '@wbs/core/ports/fanout-capture-store';
import type { PlanExportReader } from '@wbs/core/ports/plan-export-reader';
import type { WorkPackageObservation } from '@wbs/core/ports/work-package-observation';
import type { AuthService } from '@wbs/core/service/auth.service';
import { CapacityModeResource } from '@wbs/core/service/capacity-mode.resource';
import type { CommittedFanoutDelivery } from '@wbs/core/service/committed-fanout';
import {
  DELIVERY_GATE_LIMITS,
  DeliveryGate,
  type DeliveryGateLimits,
} from '@wbs/core/service/delivery-gate';
import { OrganizationSettingsPurpose } from '@wbs/core/service/organization-settings';
import { PersonLoad } from '@wbs/core/service/person-load.feature';
import type { ProjectResource } from '@wbs/core/service/project.resource';
import { ScimService } from '@wbs/core/service/scim.feature';
import { ScimAdmission } from '@wbs/core/service/scim-admission';
import { RollUpCache, SpaceResource } from '@wbs/core/service/space.resource';
import { SpaceSettingsPurpose } from '@wbs/core/service/space-settings';
import { StepCataloguePurpose } from '@wbs/core/service/step-catalogue-purpose';
import type { WorkPackageAddressSearch } from '@wbs/core/service/work-package-address-search';
import { WorkPackageRankResource } from '@wbs/core/service/work-package-rank.resource';
import { WorkPackageSettingsPurpose } from '@wbs/core/service/work-package-settings';
import { type CapacityMode, SUPPORTED_CAPACITY_MODES } from '@wbs/domain';
import { createLogger, type Logger, type MetricsScrape, scrapeMetrics } from '@wbs/observability';
import { systemTimers } from '@wbs/runtime-portable';
import { Elysia } from 'elysia';

import {
  authOidcEndpoints,
  nativeAuthMethodEndpoints,
  nativeBrowserLogoutEndpoints,
} from './controller/auth-oidc-endpoints';
import { authPasswordEndpoints } from './controller/auth-password-endpoints';
import { authResetEndpoints } from './controller/auth-reset-endpoints';
import { bearerContextRoutes } from './controller/bearer-context.routes';
import type { BrowserSessionAuthority } from './controller/browser-session';
import { calendarMarkerRoutes } from './controller/calendar-marker.routes';
import { directoryRoutes } from './controller/directory.routes';
import { gatewayDependencyRoutes } from './controller/gateway-dependency.routes';
import { historyRoutes } from './controller/history.routes';
import { importRoutes } from './controller/import.routes';
import { infrastructureEndpoints } from './controller/infrastructure-endpoints';
import { gatewayAccessRoutes, internalRoutes } from './controller/internal.routes';
import { machineGrantRoutes } from './controller/machine-grant.routes';
import { mcpDelegationRoutes } from './controller/mcp-delegation.routes';
import type { OidcRouteOptions } from './controller/oidc-options';
import { organizationSelectionRoutes } from './controller/organization-selection.routes';
import { packageStepValuesRoutes } from './controller/package-step-values.routes';
import { savedPlanRoutes } from './controller/saved-plan.routes';
import { smokeRoutes } from './controller/smoke.routes';
import { solutionRoutes } from './controller/solution.routes';
import { timezoneRoutes } from './controller/timezone.routes';
import { workItemRoutes } from './controller/work-item.routes';
import { workPackageRoutes } from './controller/work-package.routes';
import { mountEndpoints } from './http/elysia/mount';
import { scimEndpoints } from './http/elysia/scim';
import { createUnexpectedFailureReporter } from './http/elysia/unexpected-failure';
import type { BoundEndpoint } from './http/endpoint';
import { identityResolver, type McpServiceIdentity, NO_MCP_SERVICE } from './http/identity';
import type { OptimizationCoordinator } from './module/optimization/optimization.feature';
import { openApiPlugin } from './openapi/openapi-plugin';
import type { DatabaseHealth } from './repository/health-probe';
import { type IssueBearerContext, REFUSE_BEARER_CONTEXT } from './runtime/bearer-context';
import { nodeDigest } from './runtime/bun-runtime';
import { type DelegationVerifier, REFUSE_DELEGATIONS } from './runtime/delegation';
import { createGitHubStepCompletionReader } from './runtime/github-step-completion';
import { type MachineGrantAuthority, NO_MACHINE_GRANTS } from './runtime/machine-grant-authority';
import { type McpDelegationAuthority, REFUSE_MCP_DELEGATION } from './runtime/mcp-delegation';
import type { VerifiedCredentialOf } from './runtime/organization-credential';
import {
  type OrganizationSelection,
  REFUSE_ORGANIZATION_SELECTION,
} from './runtime/organization-selection';
import { type Provisioning, REFUSE_PROVISIONING } from './runtime/provisioning';
import type { WritingServices } from './services';
import type { GitWorkbenchRecords } from './workbench/git-records';
import { workbenchRoutes } from './workbench/routes';

/**
 * Discovery for an app composed without trusted issuers: never reached,
 * because the inactive administration refuses every registration before it.
 */
const UNUSED_DISCOVERY: TrustedIssuerDiscovery = {
  discover: () => Promise.reject(new Error('trusted issuers are not composed in this app')),
};

/** A composition without SCIM: no record can be pending, so no sign-in activates one. */
const NO_PENDING_MEMBERSHIPS: Pick<ScimUsers, 'activate'> = {
  activate: () => Promise.resolve([]),
};

/** The session policy store of a composition that wires none: every route answers as inactive. */
const INACTIVE_SESSION_POLICIES: SessionPolicies = {
  read: () => Promise.resolve('inactive'),
  set: () => Promise.resolve('inactive'),
};

/** The limits store of a composition that wires none: every call answers as inactive. */
const INACTIVE_ORGANIZATION_LIMITS: OrganizationLimits = {
  read: () => Promise.resolve('inactive'),
  inspect: () => Promise.resolve('inactive'),
  set: () => Promise.resolve('inactive'),
  reset: () => Promise.resolve('inactive'),
};

export interface AppOptions {
  /** Required current project admission and snapshot observations. */
  projects: ProjectResource;
  workbenchRecords?: GitWorkbenchRecords;
  /** Required production admission; reads current trusted dependency authority per protected request. */
  admitDependencyClient: (claim: string | null) => DependencyClientRefusal | null;
  /** Overrides the anonymous public GitHub reader for a trusted composition. */
  delivery?: DeliveryReader;
  verifyStepWorkflowCompletion?: VerifyStepWorkflowCompletion;
  /** Overrides the delivery cache, per-organization and in-flight limits; production uses the defaults. */
  deliveryLimits?: DeliveryGateLimits;
  clock: Pick<Clock, 'now'>;
  /** Trusted browser origin, resolved from operator configuration before boot. */
  appOrigin: string;
  migrationsApplied: boolean;
  /**
   * Required rather than optional. An optional auth service would let a
   * misconfigured process start with the registration and login routes simply
   * absent, answering 404 — indistinguishable from a routing fault at the edge.
   */
  auth: AuthService;
  /** Explicit shared browser lifecycle authority; absent preserves legacy routes. */
  browserSession?: BrowserSessionAuthority;
  /** Optional evidence seam; absent callers cannot select an organization. */
  credentialEvidence?: VerifiedCredentialOf;
  /** Selection is intentionally refusing unless the composition explicitly enables it. */
  organizationSelection?: OrganizationSelection;
  /** The composition's one password-attempt throttle. */
  loginThrottle: LoginThrottle;
  oidc?: OidcRouteOptions;
  /**
   * Required for the same reason as `auth`: an absent work package service would
   * answer 404 on every work package route, which reads as an edge misconfiguration
   * rather than a process built without its domain.
   */
  workPackages: WorkPackageService;
  /**
   * Resolves each protected request's organization authority. Required: a
   * default would have to be legacy access, which is exactly the answer an
   * activated deployment must never give by omission.
   */
  organizations: OrganizationAccess;
  /**
   * Changes and removes memberships under the role matrix (task 3.7).
   * Required, like `organizations`: a process built without it would answer
   * 404 on the membership routes, which reads as a release without them.
   */
  memberships: MembershipAdministration;
  /**
   * Access grant administration (`wbs-permissions` task 4.2). Absent, every
   * grant route answers as before activation; production and the
   * organization harnesses wire the SQLite store (`boot.db.test.ts`).
   */
  grants?: GrantAdministration;
  /** Required personal restore consent boundary; production wires the shared SQLite writer. */
  sharedPeopleRestoreApprovals: SharedPeopleRestoreApprovals;
  /** Checked policy and transactional challenge storage; omission is a composition error. */
  domains: DomainChallenges;
  /**
   * Session policy administration (`organization-session-policy`). Absent,
   * the routes answer as before activation; production and the organization
   * harness wire the SQLite store.
   */
  sessionPolicies?: SessionPolicies;
  /**
   * Organization limits with usage (`organization-limits`). Absent, the read
   * answers as before activation; production and the organization harness
   * wire the SQLite store with the deployment defaults.
   */
  organizationLimits?: OrganizationLimits;
  /**
   * Activates SCIM pending memberships at an SSO sign-in or link
   * (`organization-scim`). Absent, the composition holds no SCIM records, so
   * nothing is pending; production and the organization harness wire the store.
   */
  pendingMemberships?: Pick<ScimUsers, 'activate'>;
  /**
   * Enterprise connection records (`organization-sso`): administration,
   * login routing and proof by routed link. Required like `domains`.
   */
  enterpriseConnections: EnterpriseConnections;
  /**
   * SCIM provisioning (`organization-scim`). Absent, it is
   * `REFUSE_PROVISIONING`: administration refuses and no token authenticates.
   * Production wires the SQLite stores (`boot.db.test.ts`).
   */
  provisioning?: Provisioning;
  /**
   * Machine credential administration (`wbs-machine-credentials`). Absent,
   * every route answers as before activation; production and the
   * organization harnesses wire the SQLite store (`boot.db.test.ts`).
   */
  machineCredentials?: MachineCredentialAdministration;
  /**
   * Agent pools (`wbs-mcp-agent-surface` M7). Absent, every route answers as
   * before activation; production and the organization harnesses wire the
   * SQLite store (`boot.db.test.ts`).
   */
  agentPools?: AgentPools;
  /**
   * The claim lease sweep (`wbs-claim-leases` L8): a revoke asks it for a tick
   * at once. Absent (an app built without boot), a revoked agent's claims go
   * on the next scheduled tick of whatever sweep runs, or not at all where
   * none does, as before leases existed.
   */
  claimLeases?: Pick<ClaimLeaseSweep, 'requestSweep'>;
  /**
   * Trusted issuer administration (`wbs-machine-credentials` A16): the store,
   * the one discovery fetch at registration, and the configured sign-in
   * issuer it refuses. Absent, every route answers as before activation.
   */
  /**
   * be-01's `WBS_MCP_AUTHORIZATION_SERVER` (`wbs-mcp-agent-surface` M2): the
   * root every new trusted issuer registration's audience, and every `oidc`
   * credential's narrowing, must equal or sit under after a `/`. Absent or
   * null, an active organization's audience judgement throws: boot refuses an
   * activated store without it.
   */
  mcpAuthorizationServer?: string | null;
  trustedIssuers?: {
    readonly administration: TrustedIssuerAdministration;
    readonly discovery: TrustedIssuerDiscovery;
    readonly configuredIssuer: () => Promise<string | null>;
  };
  /**
   * Compute provider instances and capacity reports (`compute-providers`).
   * Absent (the memory twin), no instance exists: administration answers as
   * before activation, every resource reads `providerId: null`, and a report
   * names no instance. Production and the organization harnesses wire the
   * SQLite store (`boot.db.test.ts`).
   */
  resourceUses?: ResourceUses;
  resourceRuntime?: ResourceRuntime;
  computeProviders?: {
    readonly administration: ComputeProviderAdministration;
    readonly reports: CapacityReports;
  };
  /** Signed-in onboarding boundary; absence cannot masquerade as an HTTP 404. */
  onboarding: Onboarding;
  /** Required durable challenge boundary; absence is a boot configuration error. */
  emailVerification: EmailVerification;
  /** Required invitation boundary, inert until activation. */
  invitations: Invitation;
  /** Required join-request decision boundary. */
  joinRequests: JoinRequest;
  /** Injected mail sink; production's current adapter refuses delivery visibly. */
  emailDelivery: EmailDelivery;
  /** Required for the same reason as `workPackages`. */
  workItems: WorkItemService;
  planExports: PlanExportReader;
  workPackageObservation: WorkPackageObservation;
  workPackageAddressSearch: WorkPackageAddressSearch;
  /** Required sparse read capability for versioned JSON export preservation. */
  stepParallels: Pick<StepParallelStore, 'listByWorkPackage'>;
  /** The manual Retry admission seam; absent only in optimizer-less deployments and tests. */
  optimizer?: Pick<OptimizationCoordinator, 'retry'>;
  /**
   * Required for the same reason as `workPackages`. A process built without it
   * would answer 404 on every saved-plan route, which a client reads as "this
   * work package has no saved plans" rather than as a be-01 that cannot store one.
   * Task 6.4 is where absence acquires a *typed* answer; until then it is not
   * an absence this process is allowed to have.
   */
  savedPlans: SavedPlanService;
  /**
   * Required for the same reason as `workPackages`, and for one more: a process
   * built without it would answer 404 on every step route, which is exactly
   * what a client asking a be-01 from before steps could be written sees.
   */
  steps: StepService;
  directory: DirectoryService;
  /**
   * Required for the same reason as `workPackages`: a process built without it would
   * answer 404 on the capacity route, and a plan whose capacity box silently did
   * nothing reads as a plan whose numbers do not matter.
   */
  capacity: CapacityService;
  /**
   * Required for the same reason as `capacity`: a process built without it would
   * answer 404 on the ladder route, and a Priorities dialog whose Save silently
   * did nothing reads as a plan whose configuration does not matter.
   */
  priorityBands: PriorityBandService;
  /**
   * Required for the same reason as `priorityBands`: a process built without it
   * would answer 404 on the history route, which a client cannot tell from a
   * plan whose history is empty — and "empty" is the answer for every plan the
   * day the table ships, so the mistake would be invisible for a week.
   */
  history: HistoryService;
  /**
   * Required for the same reason as `history`, and for its exact failure mode: a
   * process built without it answers 404 on every marker route, which a client
   * cannot tell from a work package that has no markers — and "none" is the answer
   * for every work package the day the table ships, so the mistake would be
   * invisible for a week.
   */
  calendarMarkers: CalendarMarkerService;
  /**
   * Organization spaces (`add-spaces`). Required, like `organizations`: a
   * process built without it would answer 404 on every space route.
   */
  accessDecisions?: AccessDecisions;
  spaces: SpaceStore;
  /** Complete current caller and grouped project/package observations on the committed read owner. */
  spaceRead: SpaceRead & SpaceRollUpRead;
  /** The isolated writer for Space previews. Lightweight app fixtures may omit it. */
  spacePreview?: SpacePreview;
  /**
   * The organizations' work package rank and capacity mode
   * (`share-people-across-work-packages`, slices 3 and 8). Required, like
   * `spaces`: the load reads order by it. In production both writers own a
   * complete write turn (`standaloneRankStore`, `standaloneCapacityModeSwitch`).
   */
  workPackageRanks: WorkPackageRankStore & CapacityModeSwitch;
  /**
   * The capacity modes the mode route may store. A test seam: production
   * boot never sets it, so the route admits exactly
   * `SUPPORTED_CAPACITY_MODES`, the set the swap and the restore check.
   */
  supportedCapacityModes?: readonly CapacityMode[];
  /**
   * Shared secret gw-01 presents on /internal/*. Required — a default here
   * would silently diverge from the value gw-01 loads from the environment,
   * failing every forward with a 401 that only shows up in a real deployment.
   */
  internalAuthSecret: string;
  /**
   * Verifies WBS-signed delegation tokens (task 2.5). Absent, every delegation
   * is refused with 401 (`REFUSE_DELEGATIONS`): production issues none yet,
   * so the path stays inert. Configuring keys alone never activates it.
   */
  delegation?: DelegationVerifier;
  /** Direct bearer issuance stays refusing unless explicitly wired after activation. */
  bearerContext?: IssueBearerContext;
  /**
   * mcp-01's organization listing, delegation issuance and family authority
   * reads (tasks 2.5, 6.4, 6.6). Absent, every one is refused
   * (`REFUSE_MCP_DELEGATION`); boot always supplies the real one, which
   * answers `pre_activation` before the marker and issues nothing without a
   * signing key.
   */
  mcpDelegation?: McpDelegationAuthority;
  /**
   * mcp-01's dedicated secret and grant verifier (`wbs-mcp-agent-surface`
   * M3, M14). Absent, nothing meets the `mcp-dedicated` policy and every
   * machine grant is refused `internal_unauthorized`; `/internal/mcp/*`
   * still admits `x-internal-auth` until the cutover's second release.
   */
  mcpService?: McpServiceIdentity;
  /** Machine grant issuance; absent, a request past the secret is a server fault. */
  machineGrants?: MachineGrantAuthority;
  /**
   * Required for the same reason as `auth`, and for one more: the stub this
   * replaced answered every resume with `replaying, count: 0`, which no client
   * could distinguish from "you missed nothing". An optional service would let
   * that answer come back by accident.
   */
  replay: Pick<ReplayOrchestrator, 'replay'>;
  /**
   * Asks the database whether it is the one this process was built for.
   *
   * Required, and it runs on every `/health` call rather than once at startup.
   * The endpoint used to answer from a boolean set before any query had been
   * made, so a container pointed at the wrong `DB_PATH` passed the deploy's
   * health gate and took traffic it could not serve. A health check that cannot
   * fail is the failure `AGENTS.md` R5 is about.
   */
  probeDatabase: () => DatabaseHealth;
  /**
   * What a command batch runs inside: the source's unit of work and the batch's
   * own service graph — `sqliteUnitOfWork(db, coordinator, scopes)` in
   * production, the counting fixture on in-memory stores. See
   * `libs/wbs/application/core/src/module/plan-commands/plan-commands.feature.ts`,
   * ADR 0007 and ADR 0015.
   */
  writes: {
    commandAccess: CommandAccess;
    /** The process's atomic archival plan importer over this same source admission boundary. */
    imports: Pick<ImportService, 'import'>;
    /**
     * What a command batch is one of: one turn at the source's write
     * coordinator and every write settled together (ADR 0015).
     */
    uow: UnitOfWork;
    /**
     * How a batch's services are built: over the stores its unit-of-work scope
     * admits (D20), and over the collector the runner hands in so the batch's
     * announcements are its own (D24). These are
     * **not** the services beside them in these options: those take a turn per
     * write and publish straight through, which is what keeps a route write —
     * and a route event — out of an open batch. The admission is the one the
     * batch's own unit of work established (see `EditAdmission`).
     */
    batch: (
      scope: Scope,
      broadcast: Broadcaster,
      admission: EditAdmission,
      dependencies: DependencyContext,
      beforeWorkPackageUpdate?: BeforeWorkPackageUpdate,
      beforeStepRemoval?: BeforeStepRemoval,
      beforeStepWrite?: BeforeStepWrite,
    ) => WritingServices;
    /**
     * Where a batch's collected announcements go once it has committed and let
     * go of its turn, and where every route publishes directly.
     */
    announcements: Broadcaster;
    committedFanout: CommittedFanoutDelivery;
  };
  /**
   * The commit the checkout on disk is at, read fresh on every `/health` call.
   *
   * Optional, and this is the one place an absent value does not lie: `null`
   * means "this deployment cannot tell you which commit it is at", which is the
   * true answer for a prod image with no `.git` and for a test that never
   * wired it. `boot.ts` passes the real reader, and `boot.test.ts` fails if it
   * stops doing so, so the default cannot quietly become production's answer.
   *
   * A function rather than a string because dev's deploy is a `git reset` under
   * running watchers: a docs-only commit moves the checkout and restarts
   * nothing, so a value captured at startup would report the previous deploy
   * for as long as the process happened to live.
   */
  deployedCommit?: () => string | null;
  /**
   * The commit the checkout was at when this process booted, read once.
   *
   * {@link deployedCommit} proves only what is on disk. A watcher that missed
   * a reset leaves the old code serving while that moves on, so this is what
   * `tools/tool-devsync` compares with the new HEAD. Null means the same as
   * there: this deployment cannot tell.
   */
  bootCommit?: string | null;
  /** Overrides the process collector in tests while retaining the real shape boundary. */
  metricsScrape?: () => Promise<MetricsScrape>;
  version?: string;
}

interface InfrastructureRuntime {
  logger: Logger;
  scrapeMetrics: () => Promise<MetricsScrape>;
}

/**
 * The deployment features the session read reports (`openspec/changes/session-features`).
 *
 * `onboarding` is the onboarding port's own answer, the one its routes refuse
 * `onboarding_inactive` by. `organizations` also needs a selection composition:
 * without one, `REFUSE_ORGANIZATION_SELECTION` answers every organization read
 * `onboarding_inactive` even after activation.
 *
 * @throws When the onboarding port cannot read its trusted state.
 */
async function readSessionFeatures(
  opts: Pick<AppOptions, 'onboarding' | 'organizationSelection'>,
): Promise<SessionFeatures> {
  // Proof: answering `onboarding: true` whatever the port said failed both
  // pre-activation rows of session-features.db.test.ts; catching the port's
  // refusal and answering false made its broken-marker case receive 200, not 500.
  const onboarding = await opts.onboarding.isActive();
  // Proof: answering `organizations` from `onboarding` alone failed the
  // activated `disabled` row (no selection composition) of the same test.
  return { onboarding, organizations: onboarding && opts.organizationSelection !== undefined };
}

/** Typed bindings mounted by the production app. */
export function mountedEndpoints(
  opts: AppOptions,
  runtime: InfrastructureRuntime = {
    logger: createLogger({ service: 'be-01', version: opts.version }),
    scrapeMetrics: opts.metricsScrape ?? (() => scrapeMetrics('be-01')),
  },
): readonly BoundEndpoint[] {
  if (
    // Proof: removing this clause let an OIDC lifecycle mount without a
    // browser-session authority, so logout took the legacy branch and never
    // closed it (oidc-identity `refuses an OIDC browser lifecycle mounted
    // without a browser-session authority` 0/1, 2026-10-11).
    (opts.oidc?.browserLifecycle !== undefined && opts.browserSession === undefined) ||
    (opts.browserSession !== undefined &&
      opts.oidc !== undefined &&
      // Proof: removing the defined-lifecycle requirement let mounted OIDC and
      // browserSession share undefined while callback/refresh stayed unfenced
      // (composition negative 0/1, 2026-10-01).
      (opts.oidc.browserLifecycle === undefined ||
        opts.browserSession.lifecycle === undefined ||
        opts.oidc.browserLifecycle !== opts.browserSession.lifecycle ||
        opts.oidc.tokens !== opts.browserSession.tokens ||
        opts.oidc.client.revoke !== opts.browserSession.revokeProvider))
  )
    throw new Error('browser lifecycle composition disagrees with OIDC routes');
  const passwordThrottle = opts.loginThrottle;
  // Proof: P6-16 omitted nodeDigest; mounted claim in the recovery test
  // threw the missing-runtime-digest diagnostic and answered 500.
  const commands = createPlanCommandRunner(
    {
      commandAccess: opts.writes.commandAccess,
      batchServices: opts.writes.batch,
      publicServices: {
        workItems: opts.workItems,
        steps: opts.steps,
        directory: opts.directory,
        capacity: opts.capacity,
        priorityBands: opts.priorityBands,
      },
      uow: opts.writes.uow,
      announcements: opts.writes.announcements,
      // Proof: omitting mounted delivery made a cold shared command answer 500
      // instead of 200, with no downstream row.
      committedFanout: opts.writes.committedFanout,
    },
    nodeDigest,
    () => opts.clock.now(),
  );
  // A work package reach change and a step removal read the combined dependency
  // graph before they write, so each runs as one unit of work: a write landing
  // between the check and the write could otherwise leave a cycle.
  const admitted = createAdmittedWrites(opts.writes);
  // Spaces and rank moves stamp their writes; the app's clock is time alone, so ids are
  // random UUIDs as `services.ts` issues them.
  const spaceClock = clockOf({ now: () => opts.clock.now(), newId: () => crypto.randomUUID() });
  const opening = createWorkPackageOpening({
    uow: opts.writes.uow,
    commandAccess: opts.writes.commandAccess,
    clock: spaceClock,
  });
  // One cache per app, which is one per process in production (design memo §8).
  const rollUpCache = new RollUpCache(opts.clock);
  return [
    // Proof: omitting health and metrics separately made app.routes.test.ts
    // expect 40 local bindings and receive 39 for each injected fault.
    ...infrastructureEndpoints({
      // Readiness changes after the endpoint table is built. Capturing this
      // boolean here left production `/health` at 503 after boot had completed;
      // boot.db.test.ts observed `Expected: 200, Received: 503` on five paths.
      get migrationsApplied() {
        return opts.migrationsApplied;
      },
      probeDatabase: opts.probeDatabase,
      deployedCommit: opts.deployedCommit,
      bootCommit: opts.bootCommit,
      logger: runtime.logger,
      scrapeMetrics: runtime.scrapeMetrics,
    }),
    ...authPasswordEndpoints(
      opts.auth,
      opts.oidc,
      passwordThrottle,
      () => readSessionFeatures(opts),
      opts.browserSession,
      opts.appOrigin,
    ),
    ...authResetEndpoints(),
    ...bearerContextRoutes(opts.bearerContext ?? REFUSE_BEARER_CONTEXT),
    // Proof: removing this spread made app.routes.test.ts receive 40 bindings
    // instead of the 44 required by the OIDC composition.
    ...(opts.oidc === undefined
      ? [
          ...nativeAuthMethodEndpoints(),
          ...(opts.browserSession === undefined
            ? []
            : nativeBrowserLogoutEndpoints(opts.appOrigin, opts.browserSession)),
        ]
      : authOidcEndpoints(
          opts.auth,
          opts.oidc,
          passwordThrottle,
          opts.enterpriseConnections,
          opts.pendingMemberships ?? NO_PENDING_MEMBERSHIPS,
          opts.browserSession,
        )),
    // Proof: omitting this binding made “binds each shared HTTP shape once”
    // receive 40 endpoints instead of 41 in app.routes.test.ts (2026-09-10).
    ...smokeRoutes(),
    ...organizationRoutes(opts.organizations, opts.memberships, opts.clock),
    ...grantRoutes(opts.organizations, opts.grants ?? INACTIVE_GRANT_ADMINISTRATION, opts.clock),
    ...organizationSelectionRoutes(
      opts.organizationSelection ?? REFUSE_ORGANIZATION_SELECTION,
      opts.organizations,
    ),
    ...domainRoutes(opts.organizations, opts.domains, opts.clock),
    ...sessionPolicyRoutes(
      opts.organizations,
      opts.sessionPolicies ?? INACTIVE_SESSION_POLICIES,
      opts.clock,
    ),
    ...organizationLimitsRoutes(
      opts.organizations,
      opts.organizationLimits ?? INACTIVE_ORGANIZATION_LIMITS,
    ),
    ...organizationSettingsRoutes(
      new OrganizationSettingsPurpose({
        uow: opts.writes.uow,
        commandAccess: opts.writes.commandAccess,
        clock: spaceClock,
        delivery: opts.writes.committedFanout,
      }),
      opts.organizations,
    ),
    ...ssoConnectionRoutes(opts.organizations, opts.enterpriseConnections, opts.clock),
    ...provisioningTokenRoutes(
      opts.organizations,
      (opts.provisioning ?? REFUSE_PROVISIONING).tokens,
      (opts.provisioning ?? REFUSE_PROVISIONING).clock,
    ),
    ...machineCredentialRoutes(
      opts.organizations,
      opts.machineCredentials ?? INACTIVE_MACHINE_CREDENTIAL_ADMINISTRATION,
      opts.mcpAuthorizationServer ?? null,
      opts.clock,
      () => opts.claimLeases?.requestSweep(),
    ),
    ...agentPoolRoutes(
      opts.organizations,
      opts.agentPools ?? INACTIVE_AGENT_POOLS,
      commands,
      opts.mcpAuthorizationServer ?? null,
      opts.clock,
      () => opts.claimLeases?.requestSweep(),
    ),
    ...claimLeaseRoutes(opts.organizations, commands),
    ...resourceUseRoutes(opts.organizations, opts.resourceUses, opts.clock),
    ...resourceRuntimeRoutes(opts.organizations, opts.resourceRuntime, opts.clock),
    ...trustedIssuerRoutes(
      opts.organizations,
      opts.trustedIssuers?.administration ?? INACTIVE_TRUSTED_ISSUER_ADMINISTRATION,
      opts.trustedIssuers?.discovery ?? UNUSED_DISCOVERY,
      opts.trustedIssuers?.configuredIssuer ?? (() => Promise.resolve(null)),
      opts.mcpAuthorizationServer ?? null,
      opts.clock,
    ),
    ...computeProviderRoutes(
      opts.organizations,
      (opts.computeProviders ?? NO_COMPUTE_PROVIDERS).administration,
      (opts.computeProviders ?? NO_COMPUTE_PROVIDERS).reports,
      opts.clock,
    ),
    ...onboardingRoutes(opts.onboarding, opts.clock),
    ...emailVerificationRoutes(opts.emailVerification, opts.emailDelivery, opts.clock, nodeDigest),
    ...invitationRoutes(
      opts.invitations,
      opts.organizations,
      opts.emailDelivery,
      opts.clock,
      nodeDigest,
    ),
    ...joinRequestRoutes(
      opts.joinRequests,
      opts.organizations,
      opts.emailDelivery,
      opts.clock,
      nodeDigest,
    ),
    ...packageStepValuesRoutes(
      {
        findPackageValuesWithin: (...args) => opts.steps.findPackageValuesWithin(...args),
        setPackageUnitWithin: (...args) => opts.steps.setPackageUnitWithin(...args),
      },
      commands,
      opts.organizations,
      opts.writes,
    ),
    ...directoryRoutes(opts.directory, opts.organizations),
    // Proof: omitting this spread made `serves the zones the PATCH accepts`
    // in `timezones.controller.db.test.ts` answer 404; watched 2026-10-12.
    ...timezoneRoutes(),
    // One per mounted app, so its memo lives as long as the process serving it.
    ...personLoadRoutes(
      new PersonLoad({
        workPackages: opts.workPackages,
        workItems: opts.workItems,
        directory: opts.directory,
        ranks: opts.workPackageRanks,
      }),
      opts.organizations,
    ),
    ...sharedPeopleRestoreRoutes(opts.sharedPeopleRestoreApprovals, opts.organizations, spaceClock),
    ...capacityModeRoutes(
      new CapacityModeResource({
        accessDecisions: opts.accessDecisions,
        modes: opts.workPackageRanks,
        clock: spaceClock,
        supported: opts.supportedCapacityModes ?? SUPPORTED_CAPACITY_MODES,
      }),
      opts.organizations,
    ),
    ...workPackageRankRoutes(
      new WorkPackageRankResource({
        accessDecisions: opts.accessDecisions,
        ranks: opts.workPackageRanks,
        workPackages: opts.workPackages,
        clock: spaceClock,
      }),
      opts.organizations,
    ),
    ...historyRoutes(opts.workPackageObservation, opts.organizations),
    ...solutionRoutes(opts.workPackageObservation, opts.organizations),
    // Proof: omitting this spread made the production import reachability test receive 404.
    ...importRoutes(opts.writes.imports, opts.organizations),
    ...workPackageRoutes(
      {
        authorizeRetry: (...args) => opts.workPackages.authorizeRetry(...args),
        createWithin: admitted.createWorkPackageWithin,
        // Proof: OPEN B1 (2026-11-14), Delegating to the raw legacy service instead failed
        // `records a readable viewer opening but conceals a restricted unreadable opening exactly as absent`
        // at hidden204 versus absent404 after real positives; app forwarding only, no same-writer timing or later hidden-state claim.
        openWithin: (...args) => opening.openWithin(...args),
        updateWithin: admitted.updateWorkPackageWithin,
      },
      opts.organizations,
      opts.workItems,
      opts.clock,
      opts.planExports,
      opts.workPackageObservation,
      opts.optimizer,
    ),
    ...workPackageSettingsRoutes(
      new WorkPackageSettingsPurpose({
        uow: opts.writes.uow,
        commandAccess: opts.writes.commandAccess,
        clock: spaceClock,
        delivery: opts.writes.committedFanout,
      }),
      opts.organizations,
    ),
    ...projectRoutes(opts.projects, opts.organizations),
    ...stepCatalogueRoutes(
      new StepCataloguePurpose({
        uow: opts.writes.uow,
        commandAccess: opts.writes.commandAccess,
        clock: spaceClock,
        delivery: opts.writes.committedFanout,
      }),
      opts.organizations,
    ),
    ...workPackageMoveRoutes(opts.projects, opts.organizations),
    ...workPackageAddressRoutes(opts.workPackageAddressSearch),
    ...workItemRoutes(opts.workItems, commands, nodeDigest, opts.organizations, {
      reports: (opts.computeProviders ?? NO_COMPUTE_PROVIDERS).reports,
      clock: opts.clock,
    }),
    ...deliveryRoutes(
      opts.workItems,
      opts.organizations,
      new DeliveryGate(
        opts.delivery ?? createGitHubDeliveryReader({ clock: () => opts.clock.now() }),
        () => opts.clock.now(),
        (ms, fire) => systemTimers.schedule(ms, fire),
        opts.deliveryLimits ?? DELIVERY_GATE_LIMITS,
      ),
    ),
    ...runtimeCommandRoutes(
      createRuntimeReceiver(opts.writes.uow, nodeDigest, () => opts.clock.now()),
      commands,
      opts.organizations,
      opts.verifyStepWorkflowCompletion ?? createGitHubStepCompletionReader(),
      opts.workItems,
    ),
    ...(opts.workbenchRecords === undefined
      ? []
      : workbenchRoutes(opts.workbenchRecords, opts.organizations)),
    ...calendarMarkerRoutes(opts.calendarMarkers, opts.organizations, opts.writes),
    ...spaceSettingsRoutes(
      new SpaceSettingsPurpose({
        uow: opts.writes.uow,
        commandAccess: opts.writes.commandAccess,
        clock: spaceClock,
        delivery: opts.writes.committedFanout,
      }),
      opts.organizations,
    ),
    ...spaceRoutes(
      new SpaceResource({
        settings: {
          readTarget: () =>
            Promise.reject(
              new Error('space membership requires its borrowed settings target reader'),
            ),
          touchPackages: () =>
            Promise.reject(new Error('space settings invalidation requires its borrowed writer')),
        },
        announcements: opts.writes.announcements,
        accessDecisions: opts.accessDecisions,
        spaces: opts.spaces,
        workPackages: opts.workPackages,
        clock: spaceClock,
        trees: opts.workItems,
        sequences: opts.writes.announcements,
        rollUpCache,
      }),
      opts.organizations,
      opts.writes,
      opts.spaceRead,
      opts.spacePreview,
    ),
    ...savedPlanRoutes(
      opts.savedPlans,
      opts.workPackages,
      opts.writes.announcements,
      opts.organizations,
      opts.workPackageObservation,
    ),
    ...internalRoutes({
      // A deliberate pure ack: every mutation is an HTTP call to be-01, so a
      // client socket message has no write authority.
      // Proof: granting a unit-of-work turn here failed forged setter/import/activation frames on nonempty write calls.
      onForward: () => Promise.resolve({ push_responses: [] }),
      onResume: (points) => opts.replay.replay(points),
      observation: opts.workPackageObservation,
      organizations: opts.organizations,
    }),
    ...gatewayAccessRoutes(opts.workPackageObservation, opts.organizations),
    ...gatewayDependencyRoutes(),
    ...mcpDelegationRoutes(opts.mcpDelegation ?? REFUSE_MCP_DELEGATION),
    ...machineGrantRoutes(opts.machineGrants ?? NO_MACHINE_GRANTS),
  ] as const;
}

export function buildApp(opts: AppOptions, makeLogger: typeof createLogger = createLogger) {
  // Proof: omitted callback composed a serving app in dependency-client.db.test.ts before this guard.
  if (typeof opts.admitDependencyClient !== 'function')
    throw new Error('Dependency client admission is required');
  const mcpService = opts.mcpService ?? NO_MCP_SERVICE;
  // Proof: with the grant keys left out of this list, `redacts the mcp-01
  // secret and the grant keys` (app.test.ts) saw a list without them; watched
  // 2026-10-26.
  const secrets = [
    opts.internalAuthSecret,
    ...(mcpService.secret === null ? [] : [mcpService.secret]),
    ...mcpService.grantKeySecrets,
  ];
  // Proof: on 2026-09-21, omitting `secrets` made “reports one redacted unexpected
  // production failure with its shared occurrence” receive undefined instead of the secret array.
  const logger = makeLogger({ service: 'be-01', version: opts.version, secrets });
  // Proof: on 2026-09-21, passing `[]` made “reports one redacted unexpected production
  // failure with its shared occurrence” emit an operator line containing the production secret.
  const reportUnexpectedFailure = createUnexpectedFailureReporter(logger, secrets);
  // The OIDC callback binding reports provider refusals, and it names no
  // framework, so it cannot reach the decorated `logger` above and is handed
  // it here instead of at every call site that builds `OidcRouteOptions`
  // (TASK-273). A caller that supplied its own wins — that is how a test
  // asserts on what a refused login writes down without a pino destination.
  const routedOptions: AppOptions =
    opts.oidc === undefined
      ? opts
      : {
          ...opts,
          oidc: { logger, ...opts.oidc },
          // Spreading `opts` snapshots accessors. Keep readiness live so the
          // health endpoint observes boot's post-migration state transition.
          get migrationsApplied() {
            return opts.migrationsApplied;
          },
        };
  const provisioning = opts.provisioning ?? REFUSE_PROVISIONING;
  // One admission per app, which is one per process in production: SCIM's
  // per-token window is per process by design (design.md, "Admission").
  const scim = new ScimService({
    tokens: provisioning.tokens,
    users: provisioning.users,
    admission: new ScimAdmission(() => provisioning.clock.now()),
    clock: provisioning.clock,
    canonicalUserName: provisioning.canonicalUserName,
    newId: () => crypto.randomUUID(),
    origin: opts.appOrigin,
  });
  const endpoints: readonly BoundEndpoint[] = mountedEndpoints(routedOptions, {
    logger,
    scrapeMetrics: opts.metricsScrape ?? (() => scrapeMetrics('be-01')),
  });

  return (
    new Elysia()
      .decorate('logger', logger)
      // The document comes from this configuration's mounted endpoint table, so
      // local auth does not advertise the four conditional OIDC operations.
      .use(openApiPlugin(endpoints.map(({ shape }) => shape)))
      .use(
        // Proof: mounting an empty table made “reaches every local path and method”
        // report postApiAuthRegister equal to the 404/NOT_FOUND router miss.
        mountEndpoints(endpoints, {
          appOrigin: opts.appOrigin,
          // Proof: replacing this binding with null admission returned200 instead of409 on the real /api/work-packages route in dependency-client.db.test.ts.
          admitDependencyClient: opts.admitDependencyClient,
          resolveIdentity: identityResolver(
            opts.auth,
            opts.internalAuthSecret,
            opts.delegation ?? REFUSE_DELEGATIONS,
            opts.credentialEvidence,
            opts.mcpService ?? NO_MCP_SERVICE,
          ),
          // Proof: on 2026-09-21, replacing this production callback with a no-op made
          // “reports one redacted unexpected production failure with its shared occurrence” receive
          // zero logger calls instead of one.
          reportUnexpectedFailure,
        }),
      )
      // Proof: replacing the SCIM admission binding with null admission returned200 instead of409 in scim-dependency-client.controller.db.test.ts.
      .use(scimEndpoints(scim, reportUnexpectedFailure, opts.admitDependencyClient))
  );
}
