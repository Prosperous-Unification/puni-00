import type {
  CapturedLocalPlan,
  CapturedScheduleAsk,
  ChainAccess,
  ChainSnapshot,
  ChainSnapshotStore,
  ConnectedPlanCapture,
  DirectoryCatalog,
  LivePlanAggregate,
  LivePlanRead,
  LivePlanStore,
  OptimizedScheduleAdapter,
  OrganizationPrincipal,
  RefusedOrganizationAccess,
  ResolvedPlanInputReads,
  ResourceAccess,
  Scheduler,
  ScheduleRead,
  SharedPeopleRead,
  StoredAttempt,
  WorkPackage,
} from '@wbs/core';
import { deriveConnectedPlan, deriveConnectedReadiness, readChain } from '@wbs/core';
import { previewCapacity } from '@wbs/core/module/work-item/capacity-preview';
import { readResourceOccupancy } from '@wbs/core/module/work-item/resource-occupancy';
import { readHolderNames } from '@wbs/core/module/work-item/shared-holders';
import { findStartableWork, startableWithHolders } from '@wbs/core/module/work-item/startable';
import { readWorkPackageResources } from '@wbs/core/module/work-item/work-package-resources';
import { authorize, authorizePackage, authorizePackageAt } from '@wbs/core/service/authorize';
import { selectInfluencers } from '@wbs/core/service/shared-people';
import type { OrganizationLimitValues } from '@wbs/domain';
import { and, eq } from 'drizzle-orm';

import { AccessDecisionRepository } from './access-decisions';
import { CalendarMarkerRepository } from './calendar-marker';
import type { CaptureReadSeam } from './capture-read-seam';
import type { CapturedOptimizationReaderOptions } from './captured-optimization-reader';
import { capturedSchedulerIn, type ConnectedCaptureOptions } from './captured-scheduler';
import { ClaimRepository } from './claim';
import { captureConnectedPlanIn, discoverConnectedTopologyIn } from './connected-plan-capture';
import {
  type Connection,
  type Drizzle,
  drizzleReadTransaction,
  markReadSnapshot,
  openReadOnlyConnection,
} from './db';
import { DirectoryRepository } from './directory';
import { DrizzleEventLogStore } from './event-log';
import { readExecutionIn } from './execution-read';
import { OPEN } from './gate';
import { MeasureEstimateRepository } from './measure-estimate';
import {
  type ActiveOrganizationOf,
  readMembershipIn,
  SqliteOrganizationAccess,
} from './organization-access';
import { readOrganizationActivation } from './organization-activation';
import { OrganizationLimitGaugeRepository } from './organization-limits';
import {
  createReadSnapshotLifetime,
  type ReadSnapshotLifetime,
  readWhileOpen,
} from './read-snapshot-lifetime';
import { DemandRepository, ResourceCapacityRepository } from './resource';
import { readPlanInputIn } from './saved-plan-capture';
import { incomingCalendarHash, scheduleInputHash } from './schedule-input-hash';
import { organization, project, workPackageOrganization } from './schema';
import { readCapacityMode } from './shared-people-mode';
import { StepBlockageRepository } from './step-blockage';
import { StepMeasureRepository } from './step-measure';
import { StepNodeAttemptRepository } from './step-node-attempt';
import { StepParallelRepository } from './step-parallel';
import { WorkItemRepository } from './work-item';
import { WorkItemBudgetRepository } from './work-item-budget';
import { WorkPackageRepository } from './work-package';
import { WorkPackageRankRepository } from './work-package-rank';

export interface ChainSnapshotOptions {
  /** Optional diagnostic seam; it never substitutes captured values or authority. */
  readonly captureRead?: CaptureReadSeam;
  /** A dedicated openReadOnlyConnection, closed on every outcome. */
  readonly openConnection: () => Connection;
  /** Binds session/binding reads to the same connection as membership and rank. */
  readonly activeOrganizationOf: (db: Drizzle) => ActiveOrganizationOf;
  /** Builds capture-mode scheduling around this snapshot's optimized cache reader. */
  readonly schedulerOf: (
    readCaptured: OptimizedScheduleAdapter['readCaptured'] | undefined,
  ) => Scheduler;
  readonly optimization?: CapturedOptimizationReaderOptions;
  /** The reading service's injected clock, for the session policy at admission. */
  readonly now: () => number;
}

/** Private derivation options; only explicit fixtures opt in before coordinator integration. */
export type LiveCaptureOptions = Pick<
  ChainSnapshotOptions,
  'schedulerOf' | 'optimization' | 'captureRead'
> & {
  readonly connected?: ConnectedCaptureOptions;
};

/**
 * Owns one snapshot through current authorization, rank, assignments, required plan capture,
 * cache selection and application scheduling. Returned values borrow no database capability.
 */
export class ChainSnapshotRepository implements ChainSnapshotStore {
  constructor(
    private readonly options: ChainSnapshotOptions,
    private readonly captureRead?: CaptureReadSeam,
  ) {}

  async withSnapshot(
    principal: OrganizationPrincipal,
    workPackageId: string,
    read: (snapshot: ChainSnapshot) => SharedPeopleRead | Promise<SharedPeopleRead>,
  ) {
    const connection = this.options.openConnection();
    const lifetime = createReadSnapshotLifetime();
    try {
      const db = connection.db;
      // Proof: removing the transaction made rank/assignment/date read 2 instead of 3; connected predecessor/cache tests saw edited/failed within the first observation.
      const transaction = drizzleReadTransaction(db);
      transaction.begin();
      try {
        const resolved = await new SqliteOrganizationAccess(
          db,
          this.options.activeOrganizationOf(db),
          this.options.now,
        ).resolve(principal);
        if (!resolved.ok) {
          lifetime.expire();
          transaction.commit();
          return resolved;
        }
        const access = resolved.access;
        const workPackages = new WorkPackageRepository(db, OPEN);
        // Proof: reading mode on a fresh connection failed the authority-bound concurrent-mode test.
        const mode =
          access.kind === 'legacy' ? 'isolated' : readCapacityMode(db, access.scope.organizationId);
        let readable: readonly WorkPackage[];
        // Proof: removing target selection failed `never materializes upstream assignments for isolated or legacy targets`.
        if (mode === 'isolated') {
          const workPackage =
            access.kind === 'scoped'
              ? await workPackages.findInOrganization(workPackageId, access.scope.organizationId)
              : await workPackages.findById(workPackageId);
          readable = workPackage === null ? [] : [workPackage];
        } else {
          readable =
            access.kind === 'scoped'
              ? await workPackages.listForInOrganization(principal.id, access.scope.organizationId)
              : await workPackages.listFor(principal.id);
        }
        const value = await read(
          await readChainSnapshotIn(
            db,
            access,
            readable,
            workPackageId,
            this.options,
            lifetime,
            this.captureRead ?? this.options.captureRead,
          ),
        );
        lifetime.expire();
        transaction.commit();
        return { ok: true as const, value };
      } catch (failure) {
        lifetime.expire();
        transaction.rollback();
        throw failure;
      }
    } finally {
      // Proof: omitting close left the capture-throw negative at zero closes instead of one.
      lifetime.expire();
      connection.close();
    }
  }
  async withWorkPackageSnapshot(
    workPackageId: string,
    read: (snapshot: ChainSnapshot) => SharedPeopleRead | Promise<SharedPeopleRead>,
  ): Promise<SharedPeopleRead> {
    const connection = this.options.openConnection();
    const lifetime = createReadSnapshotLifetime();
    try {
      const db = connection.db;
      // Proof: a no-op transaction failed the background concurrent-mode/assignment/date test (2 instead of 3).
      const transaction = drizzleReadTransaction(db);
      transaction.begin();
      try {
        const workPackages = new WorkPackageRepository(db, OPEN);
        const target = await workPackages.findById(workPackageId);
        let value: SharedPeopleRead;
        if (target === null) value = { kind: 'not_found' };
        else {
          const activation = readOrganizationActivation(db);
          const owner = db
            .select({ organizationId: workPackageOrganization.organizationId })
            .from(workPackageOrganization)
            .where(eq(workPackageOrganization.resourceId, workPackageId))
            .get();
          const access: ChainAccess =
            activation === 'pre_activation'
              ? { kind: 'legacy' }
              : { kind: 'scoped', scope: { organizationId: requireOwnership(owner) } };
          const mode =
            access.kind === 'legacy'
              ? 'isolated'
              : readCapacityMode(db, access.scope.organizationId);
          // Proof: disabling target selection failed `never lists organization workPackages or ranks for isolated or legacy targets` after the human read succeeded.
          const readable =
            mode === 'isolated'
              ? [target]
              : await Promise.all(
                  (
                    await new WorkPackageRankRepository(db, OPEN).orderIn(requireOwnership(owner))
                  ).map(async (each) => {
                    const workPackage = await workPackages.findInOrganization(
                      each.workPackageId,
                      requireOwnership(owner),
                    );
                    // Proof: removing this guard failed `refuses a broken work-package-owned readable dependency`.
                    if (workPackage === null)
                      throw new Error('rank names an unreadable work package');
                    return workPackage;
                  }),
                );
          value = await read(
            await readChainSnapshotIn(
              db,
              access,
              readable,
              workPackageId,
              this.options,
              lifetime,
              this.captureRead ?? this.options.captureRead,
            ),
          );
        }
        // Proof: omitting commit failed the background lifecycle test at the close-time nested BEGIN.
        lifetime.expire();
        transaction.commit();
        return value;
      } catch (failure) {
        lifetime.expire();
        transaction.rollback();
        throw failure;
      }
    } finally {
      // Proof: omitting close failed the background lifecycle test (0 instead of 1 closes).
      lifetime.expire();
      connection.close();
    }
  }
}

/** Opens a dedicated read-only chain snapshot; shared-mode installation remains a caller decision. */
export function createChainSnapshotStore(
  options: Omit<ChainSnapshotOptions, 'openConnection'> & { readonly dbPath: string },
): ChainSnapshotStore {
  return new ChainSnapshotRepository({
    ...options,
    // Proof: a writable connection made the production-factory negative commit the injected unsafe rename.
    openConnection: () => openReadOnlyConnection(options.dbPath),
  });
}

/** Borrows an authorized transaction including staged writes; never begins, commits or closes it. */
export async function readChainSnapshotIn(
  db: Drizzle,
  access: ChainAccess,
  readable: readonly WorkPackage[],
  workPackageId: string,
  options: LiveCaptureOptions,
  lifetime: ReadSnapshotLifetime,
  captureRead?: CaptureReadSeam,
): Promise<ChainSnapshot> {
  // Proof: omitted acquisition check issued one mode query in the retained transaction snapshot test.
  lifetime.assertOpen();
  const directory = new DirectoryRepository(db, OPEN);
  const mode =
    access.kind === 'legacy' ? 'isolated' : readCapacityMode(db, access.scope.organizationId);
  // Proof: bypassing isolated rank selection failed `never lists organization workPackages or ranks for isolated or legacy targets`.
  const order =
    mode === 'shared' && access.kind === 'scoped'
      ? (await new WorkPackageRankRepository(db, OPEN).orderIn(access.scope.organizationId)).map(
          (each) => each.workPackageId,
        )
      : readable.filter((each) => each.id === workPackageId).map((each) => each.id);
  const visible = new Map(
    readable
      .filter((each) => mode === 'shared' || each.id === workPackageId)
      .map((each) => [each.id, each]),
  );
  const connected = new Map<string, ConnectedPlanCapture>();
  let capturing: Promise<ConnectedPlanCapture> | undefined;
  const candidates: ChainSnapshot['workPackages'][number][] = [];
  for (const workPackageId of order) {
    lifetime.assertOpen();
    const workPackage = visible.get(workPackageId);
    // Proof: removing this check made the broken readable-list negative accept inconsistent rank.
    if (workPackage === undefined) throw new Error('rank names an unreadable work package');
    candidates.push({
      workPackage,
      assignments: (await directory.assignmentsInWorkPackage(workPackageId)).assignments,
    });
  }
  lifetime.assertOpen();
  const { scheduler } = capturedSchedulerIn(db, options, lifetime);
  return {
    access,
    mode,
    workPackages: candidates,
    captureConnected: async (targetId) => {
      lifetime.assertOpen();
      // Proof: concurrent component requests read a1/a2 twice without serialization.
      while (capturing !== undefined) {
        await capturing;
        lifetime.assertOpen();
      }
      const held = connected.get(targetId);
      if (held !== undefined) return held;
      const fresh = captureConnectedPlanIn(db, access, targetId, lifetime, captureRead);
      capturing = fresh;
      try {
        const captured = await fresh;
        lifetime.assertOpen();
        for (const workPackage of captured.workPackages)
          connected.set(workPackage.workPackageId, captured);
        return captured;
      } finally {
        capturing = undefined;
      }
    },
    capturePlan: async (workPackageId) => {
      lifetime.assertOpen();
      // Proof: removing this guard failed the borrowed foreign-work-package capture negative.
      if (!visible.has(workPackageId))
        throw new Error('chain capture names an unreadable work package');
      const captured = await readPlanInputIn(db, workPackageId, lifetime, captureRead, access);
      lifetime.assertOpen();
      // Proof: removing this guard made the missing captured-work-package negative lose its trusted-state refusal.
      if (captured === null) throw new Error('ranked work package disappeared inside its snapshot');
      return captured;
    },
    scheduler,
  };
}

function requireOwnership(owner: { organizationId: string } | undefined): string {
  // Proof: removing this guard failed `refuses corrupt mode and broken background ownership`.
  if (owner === undefined) throw new Error('work package ownership is absent');
  return owner.organizationId;
}

/** Rechecks membership and directory grants on the admitted observation. */
async function currentDirectoryRead(
  db: Drizzle,
  lifetime: ReadSnapshotLifetime,
  actorId: string,
  access: Extract<ResourceAccess, { kind: 'scoped' }>,
): Promise<
  | { readonly ok: true }
  | RefusedOrganizationAccess
  | {
      readonly ok: false;
      readonly reason: 'forbidden';
      readonly permission: 'organization.manage_directory';
    }
> {
  lifetime.assertOpen();
  if (readOrganizationActivation(db) !== 'activated')
    return { ok: false, refusal: 'no_active_organization' };
  const { organizationId, userId } = access.scope;
  if (actorId !== userId || actorId !== access.principal.id)
    throw new Error('organization read actor differs from its admitted scope');
  if (readMembershipIn(db, organizationId, actorId) === null)
    return { ok: false, refusal: 'not_a_member' };
  const decision = await readWhileOpen(lifetime)(() =>
    authorize(
      new AccessDecisionRepository(db),
      access.principal,
      { kind: 'organization', organizationId },
      'organization.manage_directory',
    ),
  );
  return decision.ok
    ? { ok: true }
    : { ok: false, reason: 'forbidden', permission: 'organization.manage_directory' };
}

/** Binds both reader lifetimes to one scheduling configuration without exposing connections to core. */
export function createLivePlanStore(
  options: LiveCaptureOptions & { readonly organizationDefaultLimits?: OrganizationLimitValues } & (
      | { readonly kind: 'owned'; readonly openConnection: () => Connection }
      | { readonly kind: 'borrowed'; readonly db: Drizzle; readonly lifetime: ReadSnapshotLifetime }
    ),
): LivePlanStore {
  const defaults = options.organizationDefaultLimits;
  // Proof: omitted acquisition check returned a new reader for the expired-scope factory test.
  if (options.kind === 'borrowed') options.lifetime.assertOpen();
  async function observe<T>(
    read: (db: Drizzle, lifetime: ReadSnapshotLifetime) => Promise<T>,
  ): Promise<T> {
    if (options.kind === 'borrowed') {
      // Proof: a fresh connection also made borrowed shared aggregate miss its staged edge (connected became shared).
      // Proof: replacing this borrowed db with a fresh snapshot fails mounted staged arrangement/preflight.
      // Proof: fresh borrowed connection observed failed instead of idle in `borrowed isolated real selection excludes a rival publication`.
      // Proof: omitted entry check issued 22 SQL reads through expired source readers.
      options.lifetime.assertOpen();
      const observed = await read(options.db, options.lifetime);
      options.lifetime.assertOpen();
      return observed;
    }
    const connection = options.openConnection();
    const lifetime = createReadSnapshotLifetime();
    try {
      const transaction = drizzleReadTransaction(connection.db);
      // Proof: removing the transaction made shared aggregate capture see Next remote in the first old observation.
      // Proof: no-op transaction methods observed failed instead of idle in `owned isolated real selection excludes a rival publication`.
      // Proof: v11-export/observation-transaction.txt: no-op BEGIN exposed Next remote in the first connected export.
      // Proof: omitting the transaction failed mounted metadata/cache cases by observing newer writes in the first response.
      // Proof: no-op owned transaction methods made mounted execution observation
      // mix old FS completion with new claim/occupancy and admit later SS attempts;
      // both returned HTTP 200 before first-response equality failed (2026-10-23).
      // Proof: no-op observation transaction mixed target dates and foreign facts through HTTP200 (puni-task84-fault-lifetime.log).
      // Proof: preview-without-transaction mixed old holdings with new demand in the mounted preview.
      // Proof: dropping this transaction lost a claim's stamp after a mid-read release.
      transaction.begin();
      try {
        const captured = await read(connection.db, lifetime);
        lifetime.expire();
        // Proof: omitting commit failed owned success/refusal close-time BEGIN assertions (transaction still active).
        transaction.commit();
        return captured;
      } catch (failure) {
        lifetime.expire();
        // Proof: omitting rollback failed owned dependency-failure close-time BEGIN assertion.
        // Proof: rollback removal recorded zero against one required rollback for unreadable foreign rows in both mounted save modes (mounted-save-refusal/owned-rollback.log).
        transaction.rollback();
        throw failure;
      }
    } finally {
      // Proof: omitting close failed all three owned lifecycle cases and the
      // mounted admission check saw one open snapshot at both launch handoffs.
      lifetime.expire();
      // Proof: omitting close recorded zero against one required close in both mounted unreadable-row saves (mounted-save-refusal/owned-close.log).
      connection.close();
    }
  }
  return {
    readWorkPackageResources: (workPackageId, access) =>
      // Proof: omitting the owned transaction mixed the old capacity with released units in the mounted catalog.
      observe(async (db, lifetime) => {
        // Proof: bypassing parity admitted a legacy resource read after activation.
        const activation = readOrganizationActivation(db);
        if ((access.kind === 'legacy') !== (activation === 'pre_activation'))
          return { kind: 'access_refused', refusal: 'no_active_organization' };
        if (access.kind === 'scoped') {
          const { organizationId, userId } = access.scope;
          // Proof: ignoring a removed viewer answered 200 in the mounted catalog route.
          if (readMembershipIn(db, organizationId, userId) === null)
            return { kind: 'access_refused', refusal: 'not_a_member' };
          const read = readWhileOpen(lifetime);
          const decisions = new AccessDecisionRepository(db);
          const target = await read(() => decisions.packageTargetOf(workPackageId, organizationId));
          if (
            target === null ||
            !(
              await read(() =>
                authorizePackageAt(decisions, access, target, userId, 'package.read'),
              )
            ).ok
          )
            return { kind: 'not_found' };
        }
        const captured = await readWorkPackageResources(
          {
            workPackages: new WorkPackageRepository(db, OPEN),
            directory: new DirectoryRepository(db, OPEN),
            claims: new ClaimRepository(db, OPEN),
            resourceCapacity: new ResourceCapacityRepository(db, OPEN),
            demands: new DemandRepository(db, OPEN),
          },
          workPackageId,
          access,
          // Proof: omitting this fence let an expired borrowed catalog dispatch its aggregate.
          readWhileOpen(lifetime),
        );
        lifetime.assertOpen();
        return captured;
      }),
    readStartableWithin: (workPackageId, actorId, access, teamId) =>
      observe(async (db, lifetime) => {
        const captured = await readExecutionIn(db, workPackageId, access, teamId, lifetime);
        if (captured.kind !== 'ready') return captured;
        const read = readWhileOpen(lifetime);
        const claims = new ClaimRepository(db, OPEN);
        const value = await startableWithHolders(findStartableWork(captured.reads), {
          // Proof: a suspended borrowed holder query otherwise dispatched visibility SQL after rollback.
          claims: {
            organizationOccupancyOf: (ids) => read(() => claims.organizationOccupancyOf(ids)),
          },
          workPackages: {
            mayReadWorkPackageWithin: (origin, viewerId, viewerAccess) =>
              read(() => claims.mayReadWorkPackageWithin(origin, viewerId, viewerAccess)),
          },
          // Proof: an extra catalog read for decoration made the mounted reopened grant read twice.
          holderNames: (ids) =>
            access.kind === 'scoped'
              ? Promise.resolve(captured.reads.personNames)
              : read(() => readHolderNames(new DirectoryRepository(db, OPEN), access, ids)),
          askingWorkPackageId: workPackageId,
          actorId,
          access,
        });
        lifetime.assertOpen();
        // Proof: live-enrichment-absent lost hidden units in the mounted two-resource read.
        return { kind: 'ready', value };
      }),
    previewDirectoryCapacityWithin: (resourceId, units, actorId, access) =>
      observe(async (db, lifetime) => {
        const admitted = await currentDirectoryRead(db, lifetime, actorId, access);
        if (!admitted.ok) return admitted;
        const claims = new ClaimRepository(db, OPEN);
        const preview = await previewCapacity(
          () => ({
            limits:
              defaults === undefined
                ? undefined
                : new OrganizationLimitGaugeRepository(db, defaults),
            claims,
            workPackages: {
              findInOrganization: (id, organizationId) =>
                new WorkPackageRepository(db, OPEN).findInOrganization(id, organizationId),
              mayReadWorkPackageWithin: (origin, actor, viewer) =>
                claims.mayReadWorkPackageWithin(origin, actor, viewer),
            },
            directory: new DirectoryRepository(db, OPEN),
          }),
          resourceId,
          units,
          actorId,
          access,
          // Proof: checking only entry and exit allowed further SQL after catalog or gauge expiry.
          readWhileOpen(lifetime),
        );
        lifetime.assertOpen();
        return preview;
      }),
    readResourceOccupancyWithin: (resourceId, actorId, access) =>
      observe(async (db, lifetime) => {
        const admitted = await currentDirectoryRead(db, lifetime, actorId, access);
        if (!admitted.ok) return admitted;
        const read = readWhileOpen(lifetime);
        const occupancy = await readResourceOccupancy(
          () => {
            const claims = new ClaimRepository(db, OPEN);
            const workPackages = new WorkPackageRepository(db, OPEN);
            const directory = new DirectoryRepository(db, OPEN);
            // Proof: the unfenced catalog continuation dispatched capacity and holder SQL after commit.
            return {
              claims: {
                organizationOccupancyOf: (ids: readonly string[]) =>
                  read(() => claims.organizationOccupancyOf(ids)),
                listStampedByIds: (workPackageId: string, ids: readonly string[]) =>
                  read(() => claims.listStampedByIds(workPackageId, ids)),
              },
              workPackages: {
                findInOrganization: (workPackageId: string, organizationId: string) =>
                  read(() => workPackages.findInOrganization(workPackageId, organizationId)),
                mayReadWorkPackageWithin: (origin, actor, viewer) =>
                  read(() => claims.mayReadWorkPackageWithin(origin, actor, viewer)),
              },
              directory: {
                listInOrganization: <Catalog extends DirectoryCatalog>(
                  catalog: Catalog,
                  organizationId: string,
                ) => read(() => directory.listInOrganization(catalog, organizationId)),
                directoryCapacitiesOf: (ids: readonly string[]) =>
                  read(() => directory.directoryCapacitiesOf(ids)),
                personNamesInOrganization: (organizationId: string, ids: readonly string[]) =>
                  read(() => directory.personNamesInOrganization(organizationId, ids)),
                namesOf: (catalog: 'people' | 'teams', ids: readonly string[]) =>
                  read(() => directory.namesOf(catalog, ids)),
              },
            };
          },
          resourceId,
          actorId,
          access,
        );
        lifetime.assertOpen();
        return occupancy;
      }),
    readExecution: (workPackageId, access, teamId) =>
      observe((db, lifetime) => readExecutionIn(db, workPackageId, access, teamId, lifetime)),
    read: (workPackageId, access, snapshotOpened) =>
      observe((db, lifetime) => {
        markReadSnapshot(db, snapshotOpened);
        return readLivePlanIn(db, workPackageId, access, options, lifetime);
      }),
    // Proof: bypassing this observation transaction for aggregate reads made the mounted
    // concurrent-write test combine A's old start with B's new chain (10-05/10-05).
    readAggregate: (actorId, access) =>
      observe((db, lifetime) => readLiveAggregateIn(db, actorId, access, options, lifetime)),
    readExport: (workPackageId, caller) => {
      const access = structuredClone(caller);
      return observe(async (db, lifetime) => {
        const target = await readExportTargetIn(db, workPackageId, access, lifetime);
        lifetime.assertOpen();
        if ('kind' in target) return target;
        if (
          access.kind === 'scoped' &&
          !(await readableExportMembersIn(db, target, access, lifetime))
        )
          return { kind: 'not_found' as const };
        const observed = await readLivePlanIn(db, workPackageId, access, options, lifetime);
        lifetime.assertOpen();
        if (observed.kind === 'access_refused' || observed.kind === 'not_found') return observed;
        const ownership = db
          .select({ id: organization.id, legacy: organization.legacy })
          .from(workPackageOrganization)
          .innerJoin(organization, eq(organization.id, workPackageOrganization.organizationId))
          .where(eq(workPackageOrganization.resourceId, workPackageId))
          .get();
        if (ownership === undefined)
          throw new Error('export package organization is absent or inconsistent');
        if (access.kind === 'scoped' && ownership.id !== access.scope.organizationId)
          throw new Error('export package organization changed inside observation');
        let captured: Exclude<typeof observed, { kind: 'isolated' }> | CapturedLocalPlan;
        if (observed.kind === 'isolated') {
          const snapshot = await readChainSnapshotIn(
            db,
            access,
            [target],
            workPackageId,
            options,
            lifetime,
            options.captureRead,
          );
          const chain = await readChain(snapshot, workPackageId);
          lifetime.assertOpen();
          if (chain.kind === 'not_found')
            throw new Error('export target disappeared inside snapshot');
          captured = {
            kind: 'local',
            organizationId: ownership.id,
            chain,
            workPackage: target,
            ...(await readLiveMetadataIn(db, workPackageId, lifetime)),
          };
        } else captured = observed;
        lifetime.assertOpen();
        const parent = db
          .select({ id: project.id, name: project.name, organizationId: project.organizationId })
          .from(project)
          .where(and(eq(project.id, target.projectId), eq(project.organizationId, ownership.id)))
          .get();
        if (
          parent === undefined ||
          typeof parent.id !== 'string' ||
          parent.id === '' ||
          typeof parent.name !== 'string' ||
          parent.name === '' ||
          parent.organizationId !== ownership.id
        )
          throw new Error('export parent is absent or malformed');
        // Proof: removing this check made `export sequence continuation` issue 13 expired SQL queries.
        lifetime.assertOpen();

        const organizationId =
          captured.kind === 'connected'
            ? captured.projection.capture.organizationId
            : captured.organizationId;
        const directory = new DirectoryRepository(db, OPEN);
        // Proof: separate post-snapshot directory and marker rereads each failed mounted structured-export coherence.
        const [
          teams,
          people,
          tags,
          services,
          types,
          externalSystems,
          markers,
          stepParallels,
          resources,
          capacities,
          demands,
          definitions,
          facts,
          estimates,
          budgets,
        ] = await Promise.all([
          access.kind === 'legacy'
            ? directory.listTeams()
            : directory.listInOrganization('teams', organizationId),
          access.kind === 'legacy'
            ? directory.listPeople()
            : directory.listInOrganization('people', organizationId),
          access.kind === 'legacy'
            ? directory.listTags()
            : directory.listInOrganization('tags', organizationId),
          access.kind === 'legacy'
            ? directory.listServices()
            : directory.listInOrganization('services', organizationId),
          access.kind === 'legacy'
            ? directory.listWorkItemTypes()
            : directory.listInOrganization('workItemTypes', organizationId),
          access.kind === 'legacy'
            ? directory.listExternalSystems()
            : directory.listInOrganization('externalSystems', organizationId),
          new CalendarMarkerRepository(db, OPEN).listFor(workPackageId),
          // Proof: empty/omitted capture failed mounted shared exports; post-snapshot reread failed both concurrent races (mutation-capture-{empty,missing}.txt and mutation-post-snapshot-reread.txt).
          new StepParallelRepository(db, OPEN).listByWorkPackage(workPackageId),
          // Read in the same snapshot as the tree, so the document's demands
          // and capacities name the rows and resources it carries.
          access.kind === 'legacy'
            ? directory.listResources()
            : directory.listInOrganization('resources', organizationId),
          new ResourceCapacityRepository(db, OPEN).listFor(workPackageId),
          new DemandRepository(db, OPEN).listByWorkPackage(workPackageId),
          // The measures version 11 carries, on the tree's snapshot
          // (`wbs-measure-budgets` design D63).
          // Proof: with these four read as empty, the shared `round-trips a
          // version-11 plan byte for byte into an organization lacking a
          // measure` (measure-export.controller.db.test.ts) failed; watched
          // 2026-10-23.
          new StepMeasureRepository(db, OPEN).definitionsFor(workPackageId),
          new StepMeasureRepository(db, OPEN).listByWorkPackage(workPackageId),
          new MeasureEstimateRepository(db, OPEN).listByWorkPackage(workPackageId),
          new WorkItemBudgetRepository(db, OPEN).listByWorkPackage(workPackageId),
        ]);
        lifetime.assertOpen();
        return {
          ...captured,
          workPackageId,
          document: {
            project: { id: parent.id, name: parent.name },
            directory: { teams, people, tags, services, types, externalSystems },
            markers,
            // Proof: aliasing adapter rows failed copies-sparse-adapter after retained-row mutation (mutation-capture-alias.txt, 2026-10-17).
            stepParallels: stepParallels.map(({ workItemId, stepId, maxParallel }) => ({
              workItemId,
              stepId,
              maxParallel,
            })),
            resources: { resources, capacities, demands },
            measures: { definitions, facts, estimates, budgets },
          },
        };
      });
    },
    readWorkPackage: (workPackageId) =>
      observe((db, lifetime) =>
        readLiveWorkPackageIn(db, workPackageId, undefined, options, lifetime),
      ),
  };
}

/** Rechecks the authenticated export target before topology or private document reads. */
async function readExportTargetIn(
  db: Drizzle,
  id: string,
  access: ResourceAccess,
  lifetime: ReadSnapshotLifetime,
): Promise<
  | WorkPackage
  | { kind: 'not_found' }
  | { kind: 'access_refused'; refusal: 'no_active_organization' | 'not_a_member' }
> {
  const activation = readOrganizationActivation(db);
  if ((access.kind === 'legacy') !== (activation === 'pre_activation'))
    return { kind: 'access_refused', refusal: 'no_active_organization' };
  if (access.kind === 'scoped') {
    if (access.principal.id !== access.scope.userId)
      throw new Error('package permission principal differs from the acting account');
    if (readMembershipIn(db, access.scope.organizationId, access.scope.userId) === null)
      return { kind: 'access_refused', refusal: 'not_a_member' };
  }
  const repository = new WorkPackageRepository(db, OPEN);
  const target =
    access.kind === 'legacy'
      ? await repository.findById(id)
      : await repository.findInOrganization(id, access.scope.organizationId);
  lifetime.assertOpen();
  if (target === null) return { kind: 'not_found' };
  if (access.kind === 'scoped') {
    const authority = await authorizePackage(
      new AccessDecisionRepository(db),
      access,
      target,
      access.scope.userId,
      'package.read',
    );
    lifetime.assertOpen();
    if (!authority.ok) return { kind: 'not_found' };
  }
  return target;
}

/** Complete scoped evidence is opaque unless every retained member is readable in this observation. */
async function readableExportMembersIn(
  db: Drizzle,
  target: WorkPackage,
  access: Extract<ResourceAccess, { kind: 'scoped' }>,
  lifetime: ReadSnapshotLifetime,
): Promise<boolean> {
  const mode = readCapacityMode(db, access.scope.organizationId);
  const topology = discoverConnectedTopologyIn(db, target.id, mode, lifetime);
  let members: readonly string[];
  if (topology.hasExternal) members = [...topology.workPackages];
  else if (mode === 'shared') {
    const ranks = await new WorkPackageRankRepository(db, OPEN).orderIn(
      access.scope.organizationId,
    );
    lifetime.assertOpen();
    const repository = new WorkPackageRepository(db, OPEN),
      directory = new DirectoryRepository(db, OPEN);
    const candidates = [];
    for (const rank of ranks) {
      const workPackage = await repository.findInOrganization(
        rank.workPackageId,
        access.scope.organizationId,
      );
      lifetime.assertOpen();
      if (workPackage === null) throw new Error('rank names an unreadable work package');
      candidates.push({
        workPackage,
        assignments: (await directory.assignmentsInWorkPackage(workPackage.id)).assignments,
      });
      lifetime.assertOpen();
    }
    members = selectInfluencers(candidates, target.id).map(({ workPackage }) => workPackage.id);
  } else members = [target.id];
  for (const id of members) {
    if (id === target.id) continue;
    const member = await new WorkPackageRepository(db, OPEN).findInOrganization(
      id,
      access.scope.organizationId,
    );
    lifetime.assertOpen();
    if (member === null) throw new Error('export member organization is inconsistent');
    const authority = await authorizePackage(
      new AccessDecisionRepository(db),
      access,
      member,
      access.scope.userId,
      'package.read',
    );
    lifetime.assertOpen();
    if (!authority.ok) return false;
  }
  lifetime.assertOpen();
  return true;
}

/** One read transaction owns access, rank, captures, cache selection and detached projections. */
async function readLiveAggregateIn(
  db: Drizzle,
  actorId: string,
  access: ResourceAccess,
  options: LiveCaptureOptions,
  lifetime: ReadSnapshotLifetime,
): Promise<LivePlanAggregate> {
  if (access.kind === 'legacy') {
    // Proof: omitting this check made a real aggregate read after activation
    // answer isolated rather than access_refused/no_active_organization.
    if (readOrganizationActivation(db) !== 'pre_activation')
      return { kind: 'access_refused', refusal: 'no_active_organization' };
    return { kind: 'isolated' };
  }
  // Proof: bypassing the aggregate activation recheck after an injected durable
  // marker reset returned 200 with dates instead of 403/no_active_organization.
  if (readOrganizationActivation(db) === 'pre_activation')
    return { kind: 'access_refused', refusal: 'no_active_organization' };
  const resolved = readMembershipIn(db, access.scope.organizationId, access.scope.userId);
  // Proof: bypassing this check made revocation between route admission and the
  // aggregate snapshot answer 200 with held dates instead of 403/not_a_member.
  if (resolved === null) return { kind: 'access_refused', refusal: 'not_a_member' };
  // Proof: reverting this dispatch made cold person load admit solver work after HTTP200 (puni-task84-fault-dispatch.log).
  if (readCapacityMode(db, access.scope.organizationId) === 'isolated')
    return readIsolatedAggregateIn(db, actorId, access, options, lifetime);

  const workPackages = new WorkPackageRepository(db, OPEN);
  const readable = await workPackages.listForInOrganization(actorId, access.scope.organizationId);
  lifetime.assertOpen();
  const snapshot = await readChainSnapshotIn(
    db,
    access,
    readable,
    '',
    options,
    lifetime,
    options.captureRead,
  );
  const captures = new Map<string, ResolvedPlanInputReads>();
  const scheduling = new Map<string, ScheduleRead>();
  function readSchedule(request: CapturedScheduleAsk): ScheduleRead {
    // Proof: removing this check made `aggregate cached schedule` return 1 cached value after expiry.
    lifetime.assertOpen();
    const key = `${request.workPackageId}:${scheduleInputHash(request.input)}:${request.engine}:${request.objective}:${String(request.enabled)}`;
    const held = scheduling.get(key);
    if (held !== undefined) return held;
    const scheduled = snapshot.scheduler.read(request);
    scheduling.set(key, scheduled);
    return scheduled;
  }
  const shared: ChainSnapshot = {
    ...snapshot,
    capturePlan: async (workPackageId) => {
      lifetime.assertOpen();
      const captured = captures.get(workPackageId);
      if (captured !== undefined) return captured;
      const fresh = await snapshot.capturePlan(workPackageId);
      captures.set(workPackageId, fresh);
      return fresh;
    },
    scheduler: {
      readResolvedFast: (input) => snapshot.scheduler.readResolvedFast(input),
      supports: (engine) => snapshot.scheduler.supports(engine),
      read: readSchedule,
    },
  };
  const connectedByWorkPackage = new Map<string, Extract<LivePlanRead, { kind: 'connected' }>>();
  const externalByWorkPackage = new Map<string, boolean>();
  const entries: Extract<LivePlanAggregate, { kind: 'shared' }>['entries'][number][] = [];
  for (const [index, { workPackage }] of snapshot.workPackages.entries()) {
    // Proof: bypassing this component memo failed both aggregate capture-count tests.
    let connected = connectedByWorkPackage.get(workPackage.id);
    if (connected === undefined) {
      let hasExternal = externalByWorkPackage.get(workPackage.id);
      if (hasExternal === undefined) {
        const topology = discoverConnectedTopologyIn(db, workPackage.id, 'shared', lifetime);
        hasExternal = topology.hasExternal;
        for (const memberId of topology.workPackages)
          externalByWorkPackage.set(memberId, hasExternal);
      }
      // Proof: forcing rank-only routing failed mounted warm-cache load with 500 instead of dependency dates.
      if (hasExternal) {
        connected = await readConnectedLivePlanIn(db, access, workPackage.id, options, lifetime);
        for (const member of connected.projection.capture.workPackages)
          connectedByWorkPackage.set(member.workPackageId, connected);
      }
    }
    if (connected !== undefined) {
      // Proof: substituting the old empty-calendar basis failed mounted foreign-only refresh with stale target dates.
      entries.push({
        workPackageId: workPackage.id,
        rank: index + 1,
        basis: null,
        plan: connected,
      });
      continue;
    }
    const chain = await readChain(shared, workPackage.id);
    if (chain.kind === 'not_found')
      throw new Error('ranked target disappeared inside aggregate snapshot');
    const metadata = await readLiveMetadataIn(db, workPackage.id, lifetime);
    entries.push({
      workPackageId: workPackage.id,
      rank: index + 1,
      basis: chain.kind === 'scheduled' ? incomingCalendarHash(chain.input.elsewhere) : null,
      plan: {
        kind: 'shared',
        organizationId: access.scope.organizationId,
        chain,
        workPackage,
        ...metadata,
      },
    });
  }
  return { kind: 'shared', entries };
}

/** Keeps every isolated aggregate member in the observation that discovered its external topology. */
async function readIsolatedAggregateIn(
  db: Drizzle,
  actorId: string,
  access: Extract<ResourceAccess, { kind: 'scoped' }>,
  options: LiveCaptureOptions,
  lifetime: ReadSnapshotLifetime,
): Promise<Extract<LivePlanAggregate, { kind: 'isolated' | 'isolated-connected' }>> {
  const workPackages = await new WorkPackageRepository(db, OPEN).listForInOrganization(
    actorId,
    access.scope.organizationId,
  );
  lifetime.assertOpen();
  const externalByWorkPackage = new Map<string, boolean>();
  for (const workPackage of workPackages) {
    if (externalByWorkPackage.has(workPackage.id)) continue;
    const topology = discoverConnectedTopologyIn(db, workPackage.id, 'isolated', lifetime);
    for (const memberId of topology.workPackages)
      externalByWorkPackage.set(memberId, topology.hasExternal);
  }
  if (![...externalByWorkPackage.values()].some((external) => external))
    return { kind: 'isolated' };
  const ranks = await new WorkPackageRankRepository(db, OPEN).orderIn(access.scope.organizationId);
  lifetime.assertOpen();
  const place = new Map(ranks.map(({ workPackageId, rank }) => [workPackageId, rank]));
  const ordered = [...workPackages]
    .sort(
      (left, right) =>
        left.createdAt - right.createdAt || (left.id < right.id ? -1 : left.id > right.id ? 1 : 0),
    )
    .map((workPackage, index) => ({
      workPackage,
      rank: place.get(workPackage.id) ?? place.size + index + 1,
    }))
    .sort((left, right) => left.rank - right.rank);
  const connectedByWorkPackage = new Map<string, Extract<LivePlanRead, { kind: 'connected' }>>();
  const entries: Extract<LivePlanAggregate, { kind: 'isolated-connected' }>['entries'][number][] =
    [];
  for (const [index, { workPackage }] of ordered.entries()) {
    lifetime.assertOpen();
    if (externalByWorkPackage.get(workPackage.id)) {
      // Proof: bypassing this memo captured each member twice and derived twice with optimization disabled (puni-task84-fault-memo.log).
      let connected = connectedByWorkPackage.get(workPackage.id);
      if (connected === undefined) {
        connected = await readConnectedLivePlanIn(db, access, workPackage.id, options, lifetime);
        for (const member of connected.projection.capture.workPackages)
          connectedByWorkPackage.set(member.workPackageId, connected);
      }
      entries.push({
        workPackageId: workPackage.id,
        rank: index + 1,
        basis: null,
        plan: connected,
      });
      continue;
    }
    const snapshot = await readChainSnapshotIn(
      db,
      access,
      [workPackage],
      workPackage.id,
      options,
      lifetime,
      options.captureRead,
    );
    const chain = await readChain(snapshot, workPackage.id);
    if (chain.kind === 'not_found')
      throw new Error('isolated target disappeared inside aggregate snapshot');
    const metadata = await readLiveMetadataIn(db, workPackage.id, lifetime);
    entries.push({
      workPackageId: workPackage.id,
      rank: index + 1,
      basis: null,
      plan: {
        kind: 'local',
        organizationId: access.scope.organizationId,
        chain,
        workPackage,
        ...metadata,
      },
    });
  }
  return { kind: 'isolated-connected', entries };
}

async function readLivePlanIn(
  db: Drizzle,
  workPackageId: string,
  admitted: ResourceAccess,
  options: LiveCaptureOptions,
  lifetime: ReadSnapshotLifetime,
): Promise<LivePlanRead> {
  if (admitted.kind === 'legacy') {
    // Proof: bypassing this recheck failed mounted `refuses activation between legacy admission and snapshot` (403 became 200).
    if (readOrganizationActivation(db) !== 'pre_activation')
      return { kind: 'access_refused', refusal: 'no_active_organization' };
  } else {
    // Proof: bypassing this check failed mounted reset-marker-after-admission (403 became 200).
    if (readOrganizationActivation(db) === 'pre_activation')
      return { kind: 'access_refused', refusal: 'no_active_organization' };
    // Recheck the actual admitted human identity on this observation's connection.
    const resolved = readMembershipIn(db, admitted.scope.organizationId, admitted.scope.userId);
    // Proof: ignoring this refusal failed mounted six-route revocation (403 became 200 with updated upstream rows).
    if (resolved === null) return { kind: 'access_refused', refusal: 'not_a_member' };
  }
  return readLiveWorkPackageIn(db, workPackageId, admitted, options, lifetime);
}

/** Captures and derives a whole component while borrowing the caller's observation. */
async function readConnectedLivePlanIn(
  db: Drizzle,
  access: Extract<ChainAccess, { kind: 'scoped' }>,
  workPackageId: string,
  options: LiveCaptureOptions,
  lifetime: ReadSnapshotLifetime,
): Promise<Extract<LivePlanRead, { kind: 'connected' }>> {
  const capture = await captureConnectedPlanIn(
    db,
    access,
    workPackageId,
    lifetime,
    options.captureRead,
  );
  return await projectConnectedPlanIn(db, access, capture, options, lifetime);
}

/** Derives and labels an explicitly captured component on the caller's existing loan. */
export async function projectConnectedPlanIn(
  db: Drizzle,
  access: Extract<ChainAccess, { kind: 'scoped' }>,
  capture: ConnectedPlanCapture,
  options: LiveCaptureOptions,
  lifetime: ReadSnapshotLifetime,
): Promise<Extract<LivePlanRead, { kind: 'connected' }>> {
  const workPackages = new WorkPackageRepository(db, OPEN);
  lifetime.assertOpen();
  // Proof: omitting this binding failed both `private connected capture` modes (unavailable instead of scheduled).
  const { scheduler, connected } = capturedSchedulerIn(db, options, lifetime, options.connected);
  const projection = deriveConnectedPlan(
    capture,
    scheduler,
    (input) => {
      lifetime.assertOpen();
      return scheduler.readResolvedFast(input);
    },
    connected ?? null,
  );
  const metadataByWorkPackage = new Map<
    string,
    Awaited<ReturnType<typeof readLiveMetadataIn>> & { workPackage: WorkPackage }
  >();
  const attemptsByWorkPackage = new Map<string, readonly StoredAttempt[]>();
  for (const member of capture.workPackages) {
    lifetime.assertOpen();
    const memberWorkPackage = await workPackages.findInOrganization(
      member.workPackageId,
      access.scope.organizationId,
    );
    if (memberWorkPackage === null)
      throw new Error(`connected work package ${member.workPackageId} disappeared`);
    const metadata = await readLiveMetadataIn(db, member.workPackageId, lifetime);
    metadataByWorkPackage.set(member.workPackageId, {
      workPackage: memberWorkPackage,
      ...metadata,
    });
    attemptsByWorkPackage.set(member.workPackageId, metadata.attempts);
  }
  const readiness = deriveConnectedReadiness(capture, projection.authored, attemptsByWorkPackage);
  return { kind: 'connected', projection, readiness, metadataByWorkPackage };
}

async function readLiveWorkPackageIn(
  db: Drizzle,
  workPackageId: string,
  admitted: ChainAccess | undefined,
  options: LiveCaptureOptions,
  lifetime: ReadSnapshotLifetime,
): Promise<Exclude<LivePlanRead, { kind: 'access_refused' }>> {
  const workPackages = new WorkPackageRepository(db, OPEN);
  const workPackage = await workPackages.findById(workPackageId);
  // Proof: removing this check made `live workPackage first response` issue 4 expired SQL queries.
  lifetime.assertOpen();
  if (workPackage === null) return { kind: 'not_found' };
  const access: ChainAccess =
    admitted ??
    (readOrganizationActivation(db) === 'pre_activation'
      ? { kind: 'legacy' }
      : {
          kind: 'scoped',
          scope: {
            organizationId: requireOwnership(
              db
                .select({ organizationId: workPackageOrganization.organizationId })
                .from(workPackageOrganization)
                .where(eq(workPackageOrganization.resourceId, workPackageId))
                .get(),
            ),
          },
        });
  if (access.kind === 'legacy') return { kind: 'isolated' };
  const owned = await workPackages.findInOrganization(workPackageId, access.scope.organizationId);
  // Proof: removing this check made `workPackage owned continuation` issue 2 expired SQL queries.
  lifetime.assertOpen();
  if (owned === null) return { kind: 'not_found' };
  const mode = readCapacityMode(db, access.scope.organizationId);
  // Proof: restoring the materializing listIncident scout made the mounted isolated
  // query-count test grow from 13 to 51 statements across 19 local edges.
  const topology = discoverConnectedTopologyIn(db, workPackageId, mode, lifetime);
  lifetime.assertOpen();
  // The legacy isolated path remains cheap when no foreign relationship exists.
  // Proof: bypassing this arm made `actual isolated live route captures remote readiness without a calendar`
  // return isolated, hiding the unfinished remote FS prerequisite.
  if (topology.hasExternal) {
    return readConnectedLivePlanIn(db, access, workPackageId, options, lifetime);
  }
  if (mode === 'isolated') return { kind: 'isolated' };
  const ranks = await new WorkPackageRankRepository(db, OPEN).orderIn(access.scope.organizationId);
  // Proof: removing this check made `workPackage rank continuation` issue 4 expired SQL queries.
  lifetime.assertOpen();
  const readable = await Promise.all(
    ranks.map(async (ranked) => {
      const visible = await workPackages.findInOrganization(
        ranked.workPackageId,
        access.scope.organizationId,
      );
      // Proof: removing this guard failed the broken ranked-work-package live read with an unrelated null dereference.
      if (visible === null) throw new Error('rank names an unreadable work package');
      return visible;
    }),
  );
  const snapshot = await readChainSnapshotIn(
    db,
    access,
    readable,
    workPackageId,
    options,
    lifetime,
    options.captureRead,
  );
  const chain = await readChain(snapshot, workPackageId);
  // Proof: removing this guard made the omitted-target rank dependency resolve instead of rejecting trusted state.
  if (chain.kind === 'not_found') throw new Error('live target disappeared inside its snapshot');
  const metadata = await readLiveMetadataIn(db, workPackageId, lifetime);
  return {
    kind: 'shared',
    organizationId: access.scope.organizationId,
    chain,
    workPackage: owned,
    ...metadata,
  };
}

/** Sequential live metadata reads refuse expiry before moving to the next repository. */
export async function readLiveMetadataIn(
  db: Drizzle,
  workPackageId: string,
  lifetime: ReadSnapshotLifetime,
) {
  // Proof: removing this check made `workPackage chain continuation` issue 1 expired SQL query.
  lifetime.assertOpen();
  const steps = await new WorkPackageRepository(db, OPEN).stepsOf(workPackageId);
  // Proof: removing this check made `workPackage steps continuation` issue 6 expired SQL queries.
  lifetime.assertOpen();
  const workItems = await new WorkItemRepository(db, OPEN).listTreeByWorkPackage(workPackageId);
  // Proof: removing this check made `workPackage work-items continuation` issue 1 expired SQL query.
  lifetime.assertOpen();
  const attempts = await new StepNodeAttemptRepository(db, OPEN).listByWorkPackage(workPackageId);
  // Proof: removing this check made `workPackage attempts continuation` issue 1 expired SQL query.
  lifetime.assertOpen();
  // Proof: replacing aggregate/direct blockage capture with [] failed their existing persisted blockage tests.
  const blockages = await new StepBlockageRepository(db, OPEN).listByWorkPackage(workPackageId);
  // Proof: removing this check made `workPackage blockages continuation` issue 1 expired SQL query.
  lifetime.assertOpen();
  // Proof: reading the bare work package ID failed mounted metadata cases with seq -1 instead of 11.
  // Proof: ws-shared-anchor-key injects reading the historical key makes the actual shared initial anchor0 instead of-1.
  // Test: current shared backend anchor and readable replay isolate old transport zero from current zero and one
  const seq = await new DrizzleEventLogStore(db, OPEN).latestSeq(`work-package:${workPackageId}`);
  return { steps, workItems, attempts, blockages, seq };
}
