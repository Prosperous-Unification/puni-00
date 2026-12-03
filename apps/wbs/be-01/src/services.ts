import { createLocalDependencyContext } from '@wbs/core';
import {
  type AccountfulServices,
  type Broadcaster,
  type CapacityModeSwitch,
  type Clock,
  clockOf,
  type CommandAccess,
  composeServices,
  type OidcVerifier,
  type PlanTransactionalStores,
  replayStepIdentities,
  servicesOver as coreServicesOver,
  type WorkPackageRankStore,
} from '@wbs/core';
import { LEGACY_EDIT_ADMISSION } from '@wbs/core';
import type { TrustedIssuerVerification } from '@wbs/core/module/authentication/authentication.feature';
import type { ConnectedOptimizationAdmission } from '@wbs/core/ports/optimization-input';
import type { PlanExportReader } from '@wbs/core/ports/plan-export-reader';
import type { ProjectRead } from '@wbs/core/ports/project-read';
import type { SpaceRead, SpaceRollUpRead } from '@wbs/core/ports/space-read';
import type { WorkPackageObservation } from '@wbs/core/ports/work-package-observation';
import type { AuthenticatedUser } from '@wbs/core/service/auth.service';
import { ProjectResource } from '@wbs/core/service/project.resource';
import { ProjectSettingsPurpose } from '@wbs/core/service/project-settings';
import { standaloneCapacityModeSwitch } from '@wbs/core/service/standalone-capacity-mode';
import { standaloneRankStore } from '@wbs/core/service/standalone-rank';
import { contractVersionOf } from '@wbs/domain';
import type { Logger } from '@wbs/observability';
import { type FetchLike, PushClient, systemTimers } from '@wbs/runtime-portable';
import {
  capturedOptimizationReaderOf,
  DrizzleEventLogStore,
  EnterpriseConnectionRepository,
  MachineCredentialRepository,
  scheduleInputHash,
  type SqliteSource,
} from '@wbs/store-sqlite';
import { hashConnectedBytes } from '@wbs/store-sqlite/connected-question-identity';
import { SqliteProjectAdministration } from '@wbs/store-sqlite/project-administration';

import { installOptimization } from './module/optimization/check';
import type { ReservedSpawner } from './module/optimization/contract';
import type { OptimizationCoordinator } from './module/optimization/optimization.feature';
import { PLAN_EVENT_RETENTION_DAYS } from './repository';
import { createOptimizationRepository } from './repository/optimization';
import {
  bunPasswordHasher,
  joseTokenCodec,
  nodeDigest,
  systemInterval,
} from './runtime/bun-runtime';
import { createDequeueReservationOwner } from './service/optimization-dequeue-reservation';
import { createInitialReservationOwner } from './service/optimization-initial-reservation';
import {
  createOptimizationLifecycle,
  type OptimizationLifecycle,
} from './service/optimization-lifecycle';
import { createOptimizationObservationOwner } from './service/optimization-observation';
import { createOptimizationOutcomeOwner } from './service/optimization-outcome';
import { createOptimizationReconciliation } from './service/optimization-reconciliation';
import { createRetryReservationOwner } from './service/optimization-retry-reservation';
import { optimizerWiring } from './service/optimizer-wiring';

const EVENT_LOG_MAX_PER_SUBSCRIPTION = 1_000;
const RETENTION_INTERVAL_MS = 10 * 60_000;
const REPLAY_BUFFER_MAX_AGE_MS = 5 * 60_000;

export interface OptimizerRuntime {
  solverVersion: string;
  budgetMs: number;
  spawn: ReservedSpawner;
}

export interface ServicesOptions {
  projectRead: ProjectRead;
  createSpaceRead: (
    configured: Pick<SqliteSource, 'createSpaceRead'>,
  ) => SpaceRead & SpaceRollUpRead;
  createWorkPackageObservation: (
    configured: Pick<SqliteSource, 'createWorkPackageObservation'>,
  ) => WorkPackageObservation;
  commandAccess: CommandAccess;
  clock: Clock;
  source: SqliteSource;
  logger: Logger;
  jwtKey: string;
  gwUrl: string;
  internalAuthSecret: string;
  pushFetch: FetchLike;
  oidc?: OidcVerifier;
  passwordSessions?: boolean;
  localIdentity?: AuthenticatedUser;
  /**
   * The OIDC machine source (`wbs-machine-credentials` A13 step 3): how
   * trusted issuers' JWTs are verified, and the configured issuer they may
   * never be. `boot.ts` always wires it; absent (fixtures), the source is off.
   */
  trustedIssuers?: TrustedIssuerVerification;
  optimizer?: OptimizerRuntime;
  /**
   * The clock's time source; `Date.now` unless a test fixes it to pin a
   * machine key's rotation window from the route to its verification.
   */
  now?: () => number;
}

export interface BeServices extends Omit<AccountfulServices, 'replay'> {
  readonly replay: Pick<AccountfulServices['replay'], 'replay'>;
  readonly planExports: PlanExportReader;
  readonly workPackageObservation: WorkPackageObservation;
  readonly projects: ProjectResource;
  readonly spaceRead: SpaceRead & SpaceRollUpRead;
  readonly spacePreview: SqliteSource['spacePreview'];
  readonly accessDecisions: PlanTransactionalStores['accessDecisions'];
  readonly commandAccess: CommandAccess;
  readonly optimizer: OptimizationCoordinator | undefined;
  readonly optimizationLifecycle: OptimizationLifecycle;
  readonly gate: SqliteSource['gate'];
  readonly workPackageRanks: WorkPackageRankStore & CapacityModeSwitch;
}

export type { WritingServices } from '@wbs/core';
export { buildStores } from '@wbs/store-sqlite/build-stores';

/** Compatibility shape for adapter tests while composition belongs to core. */
export interface SharedRuntime {
  readonly clock: Clock;
  readonly broadcast: Broadcaster;
  readonly optimized: ReturnType<typeof optimizerWiring>;
}

/** Compatibility entrypoint over core's pure transactional half. */
export function servicesOver(stores: PlanTransactionalStores, shared: SharedRuntime) {
  return coreServicesOver(stores, {
    admission: LEGACY_EDIT_ADMISSION,
    dependencyContext: createLocalDependencyContext(stores),
    clock: shared.clock,
    broadcast: shared.broadcast,
    scheduler: shared.optimized.scheduler,
  });
}

/** Adds be-01's optimizer process adapter around core's single service composition. */
export function buildServices(options: ServicesOptions): BeServices {
  const { source } = options;
  const clock =
    options.now === undefined
      ? options.clock
      : clockOf({ now: options.now, newId: () => crypto.randomUUID() });
  let coordinator: OptimizationCoordinator | undefined;
  const optimized =
    options.optimizer === undefined
      ? undefined
      : {
          readLive: (ask: Parameters<OptimizationCoordinator['readPlan']>[0]) => {
            if (coordinator === undefined) {
              throw new Error('optimizer read before service composition completed');
            }
            return coordinator.readPlan(ask);
          },
          readCaptured: capturedOptimizationReaderOf(source.db, {
            contractVersion: contractVersionOf(options.optimizer.solverVersion),
            budgetMs: options.optimizer.budgetMs,
            now: options.now ?? Date.now,
          }),
        };
  const scheduler = optimizerWiring(optimized).scheduler;
  const boundSource = source.bindLivePlans({
    schedulerOf: (readCaptured) =>
      optimizerWiring(
        readCaptured === undefined
          ? undefined
          : {
              // Proof: using the process reader failed captured publication: first start 4 instead of 3.
              readCaptured,
              readLive: () => {
                throw new Error('live optimizer admission inside chain snapshot');
              },
            },
      ).scheduler,
    ...(options.optimizer === undefined
      ? {}
      : {
          // Proof: omitting this config made both mounted ready trees expose connected_optimization_not_supported.
          connected: {
            solverVersion: options.optimizer.solverVersion,
            budgetMs: options.optimizer.budgetMs,
            now: options.now ?? Date.now,
          },
          optimization: {
            contractVersion: contractVersionOf(options.optimizer.solverVersion),
            budgetMs: options.optimizer.budgetMs,
            now: options.now ?? Date.now,
          },
        }),
  });
  const workPackageObservation = // Proof: C12 — Passing the pre-bind source retained the original factory identity instead of the
    // configured factory. Call count one passed first; later returned-observer assertions were unreached.
    // Observed in services.db.test.ts, "creates the sole package observation once from the post-bind
    // factory" (2026-11-15).
    options.createWorkPackageObservation(boundSource);
  const graph = composeServices({
    // Proof: omitting installation failed mounted `shared tree and export agree` (start 0 instead of 3).
    source: boundSource,
    runtime: {
      commandAccess: options.commandAccess,
      clock,
      digest: nodeDigest,
      timers: systemTimers,
      intervals: systemInterval,
      push: new PushClient({
        gwUrl: options.gwUrl,
        secret: options.internalAuthSecret,
        fetchImpl: options.pushFetch,
        timers: systemTimers,
        attemptMs: 5_000,
        overallMs: 15_000,
        maxRetries: 5,
      }),
      scheduler,
      onPlanChanged: (workPackageId) => coordinator?.inputChanged(workPackageId),
      ...(options.optimizer === undefined
        ? {}
        : {
            // Proof: omitting this installation made cold mounted reads fail without admission.
            admitConnectedOptimization: (async (ask) => {
              // Invariant diagnostic: public services are exposed only after coordinator installation.
              if (coordinator === undefined)
                throw new Error(
                  'connected optimizer admission before service composition completed',
                );
              await coordinator.admitCaptured(ask);
            }) satisfies ConnectedOptimizationAdmission,
          }),
      passwords: bunPasswordHasher,
      tokens: joseTokenCodec(options.jwtKey),
      // Proof: 2026-10-12, wiring a collaborator that proves nothing here made
      // `enterprise email trust, composed > trusts a proven connection's email
      // on its domain` in `enterprise-email-trust.controller.db.test.ts` fail.
      enterprise: new EnterpriseConnectionRepository(source.db, source.gate),
      // Proof: wiring an inert store answering every id null here made every
      // admitting case of `machine-credential.controller.db.test.ts` fail;
      // watched 2026-10-22, and every MCP-path admitting case of it 2026-10-29.
      machineCredentials: new MachineCredentialRepository(source.db, source.gate),
      ...(options.trustedIssuers === undefined ? {} : { trustedIssuers: options.trustedIssuers }),
      ...(options.oidc === undefined ? {} : { oidc: options.oidc }),
      ...(options.passwordSessions === undefined
        ? {}
        : { passwordSessions: options.passwordSessions }),
      ...(options.localIdentity === undefined ? {} : { localIdentity: options.localIdentity }),
    },
    shared: {
      logger: options.logger,
      replayMaxPerSubscription: EVENT_LOG_MAX_PER_SUBSCRIPTION,
      replayMaxAgeMs: REPLAY_BUFFER_MAX_AGE_MS,
      retentionIntervalMs: RETENTION_INTERVAL_MS,
      planEventRetentionDays: PLAN_EVENT_RETENTION_DAYS,
    },
  });
  const optimizationLifecycle = createOptimizationLifecycle(
    source.db,
    boundSource.uow,
    graph.committedFanout,
  );
  const initialReservation = createInitialReservationOwner(
    source.db,
    boundSource.uow,
    graph.committedFanout,
  );
  const retryReservation = createRetryReservationOwner(
    source.db,
    boundSource.uow,
    graph.committedFanout,
  );
  const dequeueReservation = createDequeueReservationOwner(
    source.db,
    boundSource.uow,
    graph.committedFanout,
  );
  const reconciliation = createOptimizationReconciliation(
    source.db,
    source.gate,
    boundSource.uow,
    graph.committedFanout,
  );
  const outcome = createOptimizationOutcomeOwner(source.db, boundSource.uow, graph.committedFanout);
  const observation = createOptimizationObservationOwner(
    source.db,
    boundSource.uow,
    graph.committedFanout,
  );
  if (options.optimizer !== undefined) {
    const optimizer = options.optimizer;
    coordinator = installOptimization({
      repository: {
        ...createOptimizationRepository(
          source.db,
          new DrizzleEventLogStore(source.db, source.gate),
          source.gate,
        ),
        // Proof: omitting this installed binding made the mounted terminal
        // child and, independently, initial/Retry preflight and queued cleanup
        // delete A without B's old-cause event.
        releaseSlot: (slot) => optimizationLifecycle.releaseSlot(slot),
        // Proof: omitting this installer binding reclaimed A but lost B's durable
        // event in the mounted initial-admission test.
        reserveSlot: initialReservation,
        // Proof: omitting this installed owner lost B's durable A-cause event;
        // the mounted second-event rollback case no longer rejected.
        dequeueRequest: dequeueReservation,
        // Proof: omitting the source-bound reconciliation installer let
        // startup delete populated A without B's durable recipient event.
        reconcileDrains: reconciliation,
        // Proof: omitting this binding let installed Retry delete A without
        // B's durable elsewhere_changed event; the mounted Retry test failed.
        admitRetry: retryReservation,
        // Proof: omitting this binding removed B's A-cause event after the
        // mounted stale H2 observation evicted selected H1; restored GREEN.
        observeForAdmission: observation,
        // Proof: omitting this installed override stored A but left the
        // mounted selected-outcome test's durable B recipient row absent.
        recordOutcome: outcome,
      },
      contractVersion: contractVersionOf(optimizer.solverVersion),
      solverVersion: optimizer.solverVersion,
      budgetMs: optimizer.budgetMs,
      ownerId: crypto.randomUUID(),
      now: options.now ?? Date.now,
      attemptToken: () => crypto.randomUUID(),
      inputOf: async (workPackageId) => await graph.workItems.scheduleInput(workPackageId),
      enabledOf: async (workPackageId) =>
        (await source.stores.workPackages.findById(workPackageId))?.optimizationEnabled === true,
      // Proof: omitting the shared capture made the mounted upstream-only edit
      // request lose `elsewhere` (undefined instead of its holder interval).
      // Proof: legacy optimizationInput made mounted upstream edits log connected optimization input is unsupported.
      captureOf: async (workPackageId) => await graph.workItems.optimizationCapture(workPackageId),
      hashInput: scheduleInputHash,
      // Proof: omitting this digest made mounted upstream edits log connected optimizer lacks installed digest.
      hashConnectedBytes,
      spawn: optimizer.spawn,
      deliverCommitted: (events) => graph.committedFanout.deliverCommitted(events),
      onChildError: (error) => {
        options.logger.error({ err: error }, 'optimizer child failed');
      },
    }).optimizer;
  }

  const publicRanks = boundSource.stores.workPackageRanks;
  if (publicRanks === undefined) throw new Error('SQLite source omitted its public rank store');
  return {
    ...graph,
    replay: {
      replay: (points) =>
        replayStepIdentities(
          graph.replay,
          (workPackageId) => source.readReplayStepIdentity(workPackageId),
          points,
        ),
    },
    spaceRead: options.createSpaceRead(boundSource),
    spacePreview: source.spacePreview,
    planExports: boundSource.planExports,
    workPackageObservation,
    projects: new ProjectResource({
      settings: new ProjectSettingsPurpose({
        uow: boundSource.uow,
        commandAccess: options.commandAccess,
        clock,
        announcements: graph.announcements,
      }),
      administration: new SqliteProjectAdministration(
        source.db,
        source.gate,
        options.commandAccess,
      ),
      read: options.projectRead,
      clock,
    }),
    accessDecisions: boundSource.stores.accessDecisions,
    commandAccess: options.commandAccess,
    optimizer: coordinator,
    // Proof: omitting the unconditional binding left the mounted lifecycle
    // undefined when this process had no active solver runtime.
    optimizationLifecycle,
    gate: source.gate,
    workPackageRanks: {
      ...standaloneRankStore(
        publicRanks,
        boundSource.uow,
        graph.committedFanout,
        options.commandAccess,
      ),
      // Proof: binding the raw repository here instead made the mounted
      // demoted-switch and every-work-package cases in
      // `capacity-mode.controller.db.test.ts` fail; watched 2026-10-11.
      ...standaloneCapacityModeSwitch(
        publicRanks,
        boundSource.uow,
        graph.committedFanout,
        options.commandAccess,
      ),
    },
  };
}
