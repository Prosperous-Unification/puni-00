import {
  assertCompleteStateAlternative,
  assertFaultVariantCoverage,
  assertSeedState,
  assertSettingSettlement,
  brokenSource,
  type Capabilities,
  CAPTURE_ORGANIZATION,
  CAPTURE_RESOURCE,
  type CaptureDirectoryChange,
  type CaseFixture,
  type CaseId,
  changeSavedPlanCaptureTypedDependencies,
  CLAIM_IN_USE,
  completeSubtreeCopy,
  CONFORMANCE_MEASURE_ORGANIZATIONS,
  createFaultControl,
  CURRENT_SOURCE_PROJECT_IDS,
  defineFault,
  DELEGATED_CLAIMS,
  DEPENDENCY_SURVIVOR_IDS,
  DETERMINISTIC_SEED,
  type ExecutionReport,
  type ExistingStoreOpeners,
  existingStoreRegistrations,
  expectedCasesFor,
  type Fault,
  type FaultCase,
  type FaultProof,
  type FaultRun,
  type HistoryBatchFixture,
  isMeasureDefinitionCase,
  isMeasureFactCase,
  LIMITS_FIXTURE,
  observePlanInput,
  OWNED_BINDING,
  printCertification,
  PROGRESS_SENTINEL_STEP_ID,
  readSubtreePublicState,
  recordFaultProof,
  replaceMethod,
  runCases,
  savedPlanCaptureExpected,
  seedCurrentSourceSteps,
  seedMeasureFactCase,
  seedOrganizationLimits,
  seedResourceCase,
  seedSavedPlanCapture,
  seedSettingCase,
  seedSourceCreationSettings,
  SETTINGS_CASE_IDS,
  SHARED_OCCUPANCY_OWNERSHIP,
  SOURCE_CONFORMANCE_CASES,
  sourceConformanceRegistrations,
  type SourceDeclaration,
  type SourceProjectLayout,
  type SourceReaders,
  sourceRevision,
  type StepCatalogueCaseId,
  stepCatalogueFixtureFromSource,
  subtreeSeedRecords,
  TARGETED_ORDER_WORK_ITEM_IDS,
} from '@wbs/conformance';
import {
  runtimeCommandConformance,
  runtimeRecordConformance,
} from '@wbs/conformance/runtime-command-conformance';
import { seedMoveRows } from '@wbs/conformance/stores/work-items';
import type {
  CommandJournalStore,
  JournalEntry,
  PlanEvent,
  PlanInputReads,
  ResolvedPlanInputReads,
  SavedPlanCaptureStore,
  SavedPlanHoldingRow,
  SavedPlanPrincipals,
  SavedPlanRow,
  SavedPlanStore,
  SavedPlanWrite,
  SavedPlanWriteOutcome,
  StoredDependency,
  StoredProgress,
  StoredSavedPlan,
  StoredSavedPlanBytes,
  SubtreeCopy,
  SubtreeStore,
  SubtreeWriteOutcome,
  TeamWithServices,
  TransactionalStores,
  User,
  WriteStamp,
} from '@wbs/core';
import { workItemRow } from '@wbs/core/testing/work-item-fixture';
import { DEFAULT_PRIORITY_BANDS } from '@wbs/domain';
import { describe, expect, it, spyOn } from 'bun:test';

import { inMemoryDependencies } from '../dependency-fixture';
import type { MemoryLateWriteEvidence } from '../late-write-seam';
import { MemoryState } from '../memory-stores';
import {
  openMemorySourceFixture,
  openMemorySourceWithCaptureReadSeam,
  openMemorySourceWithLateWriteSeam,
} from '../source';
import { workPackageRow } from '../work-package-fixture';
import {
  type MemoryLateWriteControl,
  memoryLateWriteControl,
  type MemoryLateWritePoint,
} from './faults';
import { openMemoryStepCatalogueCase as openMemoryStepCatalogueCaseIn } from './step-catalogue-fixture';

const openMemoryStepCatalogueCase = (caseId: StepCatalogueCaseId) =>
  openMemoryStepCatalogueCaseIn(caseId, stepCatalogueFixtureFromSource);

type ExistingFamily = Exclude<
  keyof ExistingStoreOpeners,
  'savedPlans' | 'savedPlanCapture' | 'stepCatalogue'
>;
type MemorySource = ReturnType<typeof openMemorySourceFixture>['source'] & {
  captureWithStagedDirectoryRollback: ReturnType<
    typeof openMemorySourceFixture
  >['captureWithStagedDirectoryRollback'];
  deriveNextEventSeqFromRetained(subscription: string): void;
  independentJournalHistoryFor(): Promise<PlanEvent[]>;
  routeJournalEventToIndependent(eventId: string): PlanEvent;
  storeDependencyById(dependency: StoredDependency): void;
  ownPersonInOrganization: ReturnType<typeof openMemorySourceFixture>['ownPersonInOrganization'];
  addOrganization: ReturnType<typeof openMemorySourceFixture>['addOrganization'];
  seedPackageParent: ReturnType<typeof openMemorySourceFixture>['seedPackageParent'];
  removePackageStepValues: ReturnType<typeof openMemorySourceFixture>['removePackageStepValues'];
  ownWorkItemTypeInOrganization: ReturnType<
    typeof openMemorySourceFixture
  >['ownWorkItemTypeInOrganization'];
  ownWorkPackageInOrganization: ReturnType<
    typeof openMemorySourceFixture
  >['ownWorkPackageInOrganization'];
  ownResourceInOrganization: ReturnType<
    typeof openMemorySourceFixture
  >['ownResourceInOrganization'];
  endLeasesOf: ReturnType<typeof openMemorySourceFixture>['endLeasesOf'];
  insertSubtree(copy: SubtreeCopy, stamp: WriteStamp): Promise<SubtreeWriteOutcome>;
  journal: CommandJournalStore;
  setSavedPlanByteCounts(savedPlanId: string, inputBytes: number, scheduleBytes: number): void;
  removeSavedPlanBodies(savedPlanId: string): void;
  replaceSavedPlanInputBody(savedPlanId: string, bytes: string): void;
  replaceSavedPlanScheduleHash(savedPlanId: string, sha256: string): void;
  writeSavedPlanSplit: ReturnType<typeof openMemorySourceFixture>['writeSavedPlanSplit'];
  writeSavedPlanThroughCommandCoordinator: ReturnType<
    typeof openMemorySourceFixture
  >['writeSavedPlanThroughCommandCoordinator'];
  claimSavedPlanWriteWithoutState: ReturnType<
    typeof openMemorySourceFixture
  >['claimSavedPlanWriteWithoutState'];
  activateCommandHistoryStage: ReturnType<
    typeof openMemorySourceFixture
  >['activateCommandHistoryStage'];
  discardCommandHistoryStage: ReturnType<
    typeof openMemorySourceFixture
  >['discardCommandHistoryStage'];
  commandStagedSavedPlans: ReturnType<typeof openMemorySourceFixture>['commandStagedSavedPlans'];
  quotaRivalOwner?: { settlement?: Promise<unknown> };
};
type OpenSource = () => MemorySource;
type SavedPlanCheck<Refusal> = (
  holding: SavedPlanHoldingRow,
  incomingBytes: number,
) => Promise<Refusal | null>;

function openConformanceMemorySource(): MemorySource {
  return conformanceMemorySource(openMemorySourceFixture());
}

function conformanceMemorySource(
  fixture: ReturnType<typeof openMemorySourceFixture>,
): MemorySource {
  const source = {
    ...fixture.source,
    captureWithStagedDirectoryRollback: (
      ...args: Parameters<typeof fixture.captureWithStagedDirectoryRollback>
    ) => fixture.captureWithStagedDirectoryRollback(...args),
    writeSavedPlanThroughCommandCoordinator: <Refusal>(
      plan: SavedPlanWrite,
      check: SavedPlanCheck<Refusal>,
    ) => fixture.writeSavedPlanThroughCommandCoordinator(plan, check),
    claimSavedPlanWriteWithoutState: <Refusal>(
      plan: SavedPlanWrite,
      check: SavedPlanCheck<Refusal>,
    ) => fixture.claimSavedPlanWriteWithoutState(plan, check),
    activateCommandHistoryStage: () => {
      fixture.activateCommandHistoryStage();
    },
    discardCommandHistoryStage: () => {
      fixture.discardCommandHistoryStage();
    },
    commandStagedSavedPlans: fixture.commandStagedSavedPlans,
    deriveNextEventSeqFromRetained: (subscription: string) => {
      fixture.deriveNextEventSeqFromRetained(subscription);
    },
    independentJournalHistoryFor: () => fixture.independentJournalHistoryFor(),
    routeJournalEventToIndependent: (eventId: string) =>
      fixture.routeJournalEventToIndependent(eventId),
    storeDependencyById: (dependency: StoredDependency) => {
      fixture.storeDependencyById(dependency);
    },
    ownPersonInOrganization: (
      personId: string,
      organizationId: string,
      memberIds: readonly string[],
    ) => {
      fixture.ownPersonInOrganization(personId, organizationId, memberIds);
    },
    seedPackageParent: (project: Parameters<typeof fixture.seedPackageParent>[0]) => {
      fixture.seedPackageParent(project);
    },
    removePackageStepValues: (workPackageId: string) =>
      fixture.removePackageStepValues(workPackageId),
    addOrganization: (organizationId: string, options: { legacy: boolean }) => {
      fixture.addOrganization(organizationId, options);
    },
    ownWorkPackageInOrganization: (workPackageId: string, organizationId: string) => {
      fixture.ownWorkPackageInOrganization(workPackageId, organizationId);
    },
    ownWorkItemTypeInOrganization: (typeId: string, organizationId: string) => {
      fixture.ownWorkItemTypeInOrganization(typeId, organizationId);
    },
    ownResourceInOrganization: (resourceId: string, organizationId: string) => {
      fixture.ownResourceInOrganization(resourceId, organizationId);
    },
    endLeasesOf: (personId: string, at: number) => fixture.endLeasesOf(personId, at),
    insertSubtree: (copy: SubtreeCopy, stamp: WriteStamp) =>
      fixture.source.uow.run(async ({ stores }) => {
        const written = await stores.subtrees.insertSubtree(copy, stamp);
        return { commit: written === 'written', value: written };
      }),
    setSavedPlanByteCounts(savedPlanId: string, inputBytes: number, scheduleBytes: number) {
      fixture.setSavedPlanByteCounts(savedPlanId, inputBytes, scheduleBytes);
    },
    removeSavedPlanBodies(savedPlanId: string) {
      fixture.removeSavedPlanBodies(savedPlanId);
    },
    replaceSavedPlanInputBody(savedPlanId: string, bytes: string) {
      fixture.replaceSavedPlanInputBody(savedPlanId, bytes);
    },
    replaceSavedPlanScheduleHash(savedPlanId: string, sha256: string) {
      fixture.replaceSavedPlanScheduleHash(savedPlanId, sha256);
    },
    writeSavedPlanSplit: <Refusal>(
      plan: SavedPlanWrite,
      check: SavedPlanCheck<Refusal>,
      includeInput: boolean,
      observeBoundary?: (stored: StoredSavedPlanBytes) => void,
    ) => fixture.writeSavedPlanSplit(plan, check, includeInput, observeBoundary),
  };
  return { ...source, journal: transactionalJournal(source as MemorySource) };
}

function readersOf(source: MemorySource): SourceReaders {
  return {
    workPackages: source.stores.workPackages,
    workItems: source.stores.workItems,
    steps: source.stores.steps,
    estimates: source.stores.estimates,
    actuals: source.stores.actuals,
    measures: source.stores.measures,
    measureEstimates: source.stores.measureEstimates,
    budgets: source.stores.budgets,
    progress: source.stores.progress,
    dependencies: source.stores.dependencies,
    typedDependencies: source.stores.typedDependencies,
    directory: source.stores.directory,
    journal: source.stores.journal,
    planEvents: source.stores.planEvents,
    savedPlans: source.history.savedPlans,
  };
}

async function throwAfterMemoryCleanup(failure: unknown, source: MemorySource): Promise<never> {
  try {
    await source.close();
  } catch (cleanupFailure) {
    throw new AggregateError(
      [failure, cleanupFailure],
      'memory source setup and cleanup both failed',
      { cause: cleanupFailure },
    );
  }
  throw failure;
}

async function seedMemorySource(
  openSource: OpenSource = openConformanceMemorySource,
  finishSeed?: (source: MemorySource) => Promise<void>,
  layout: SourceProjectLayout = 'separate-projects',
  organizationId = 'fixture-legacy-org',
): Promise<MemorySource> {
  const source = openSource();
  try {
    const { stores } = source;
    source.addOrganization(organizationId, { legacy: true });
    for (const id of CURRENT_SOURCE_PROJECT_IDS) {
      source.seedPackageParent({
        spaceId: null,
        spacePosition: null,
        id,
        organizationId,
        name: id === 'fixture-project' ? 'Fixture project' : 'Fixture project B',
        revision: 0,
        createdAt: 1,
        createdBy: null,
        updatedAt: null,
      });
    }
    const seed = DETERMINISTIC_SEED;
    for (const [index, ownerId] of seed.ownerIds.entries()) {
      const stamp = seed.stamps[index] ?? seed.stamps[0];
      await stores.users.create(
        {
          id: ownerId,
          username: `owner-${String(index + 1)}`,
          passwordHash: 'x',
          createdAt: stamp.at,
        },
        stamp,
      );
      const workPackageId = seed.workPackageIds[index] ?? seed.workPackageIds[0];
      const stepIds = seed.stepIds[index] ?? seed.stepIds[0];
      const starting = stepIds.map((id, stepIndex) => ({
        id,
        workPackageId,
        name: stepIndex === 0 ? 'Dev' : 'QA',
        code: stepIndex === 0 ? 'dev' : 'qa',
        position: (stepIndex + 1) * 10,
        allowancePercent: 0,
        estimateUnit: 'workdays' as const,
      }));
      await stores.workPackages.create(
        workPackageRow({
          id: workPackageId,
          projectId:
            layout === 'shared-project' || index === 0
              ? CURRENT_SOURCE_PROJECT_IDS[0]
              : CURRENT_SOURCE_PROJECT_IDS[1],
          name: `Work package ${String(index + 1)}`,
          createdAt: stamp.at,
        }),
        starting,
        stamp,
      );
      for (const step of starting) await stores.steps.add(step, stamp);
      const workItemIds = seed.workItemIds[index] ?? seed.workItemIds[0];
      for (const [rowIndex, id] of workItemIds.entries()) {
        await stores.workItems.insert(
          workItemRow({ id, workPackageId, name: `Work ${String(rowIndex + 1)}` }),
          [],
          stamp,
        );
      }
    }
    for (const [index, teamId] of seed.teamIds.entries()) {
      await stores.directory.addTeam(
        { id: teamId, name: `Team ${String(index + 1)}` },
        seed.stamps[0],
      );
    }
    await stores.directory.addTag({ id: seed.tagIds[0], name: 'Tag 1' }, seed.stamps[0]);
    await stores.directory.addService(
      { id: seed.serviceIds[0], name: 'Service 1' },
      seed.stamps[0],
    );
    await stores.directory.addWorkItemType({ id: seed.typeIds[0], name: 'Type 1' }, seed.stamps[0]);
    expect(
      (await stores.directory.listInOrganization('workItemTypes', organizationId)).map(
        ({ id }) => id,
      ),
    ).toEqual([seed.typeIds[0]]);
    for (const [index, personId] of seed.personIds.entries()) {
      await stores.directory.addPerson(
        { id: personId, name: `Person ${String(index + 1)}` },
        [seed.teamIds[index] ?? seed.teamIds[0]],
        seed.stamps[0],
      );
    }
    await seedCurrentSourceSteps(source.stores, layout, [organizationId, organizationId]);
    await verifyMemorySeed(source, layout);
    await finishSeed?.(source);
    return source;
  } catch (failure) {
    return await throwAfterMemoryCleanup(failure, source);
  }
}

async function seedTargetedOrderWorkItems(source: MemorySource): Promise<void> {
  for (const id of TARGETED_ORDER_WORK_ITEM_IDS) {
    await source.stores.workItems.insert(
      workItemRow({ id, workPackageId: DETERMINISTIC_SEED.workPackageIds[0], name: id }),
      [],
      DETERMINISTIC_SEED.stamps[0],
    );
  }
}

async function verifyMemorySeed(source: MemorySource, layout: SourceProjectLayout): Promise<void> {
  const seed = DETERMINISTIC_SEED;
  for (const [index, workPackageId] of seed.workPackageIds.entries()) {
    expect(await source.stores.workPackages.findById(workPackageId)).toMatchObject({
      id: workPackageId,
      projectId:
        layout === 'shared-project' || index === 0
          ? CURRENT_SOURCE_PROJECT_IDS[0]
          : CURRENT_SOURCE_PROJECT_IDS[1],
      name: `Work package ${String(index + 1)}`,
    });
    expect(
      (await source.stores.workItems.listByWorkPackage(workPackageId)).map(({ id }) => id),
    ).toEqual([...seed.workItemIds[index]]);
  }
  expect((await source.stores.directory.listTags()).map(({ id }) => id)).toContain(seed.tagIds[0]);
  expect((await source.stores.directory.listServices()).map(({ id }) => id)).toContain(
    seed.serviceIds[0],
  );
  expect((await source.stores.directory.listWorkItemTypes()).map(({ id }) => id)).toContain(
    seed.typeIds[0],
  );
  expect((await source.stores.directory.listExternalSystems()).map(({ id }) => id)).toContain(
    seed.externalSystemIds[0],
  );
}

function memoryFixture<Family extends ExistingFamily>(
  source: MemorySource,
  family: Family,
  caseId: CaseId,
): CaseFixture<TransactionalStores[Family]> {
  return {
    fixtureId: `memory:${caseId}`,
    port: source.stores[family],
    journalAppender: source.journal,
    seed: DETERMINISTIC_SEED,
    readers: readersOf(source),
    scenario: { kind: 'ordinary' },
    close: () => source.close(),
  };
}

async function openMemoryCase<Family extends ExistingFamily>(
  family: Family,
  caseId: CaseId,
  openSource: OpenSource = openConformanceMemorySource,
): Promise<CaseFixture<TransactionalStores[Family]>> {
  const lateControl =
    family === 'subtrees' && caseId === 'subtrees.insertSubtree:late-failure'
      ? memoryLateWriteControl('subtree-final-satellite')
      : family === 'journal' && caseId === 'journal.append:history-atomic'
        ? memoryLateWriteControl('journal-history-insert')
        : null;
  const selectedOpen = lateControl === null ? openSource : () => memoryLateSource(lateControl);
  const source = await seedMemorySource(
    selectedOpen,
    async (seeded) => {
      if (caseId === 'workPackages.create:steps') await seedSourceCreationSettings(seeded.stores);
      if (caseId.endsWith('listByWorkItems:scope-order')) {
        await seedTargetedOrderWorkItems(seeded);
      }
      if (family === 'settings') await seedSettingCase(seeded.stores, DETERMINISTIC_SEED);
      if (family === 'progress') await seedProgressStep(seeded);
      if (family === 'dependencies') await seedDependencyWorkItems(seeded);
      if (caseId === 'subtrees.writeMove:parent-position')
        await seedMoveRows(seeded.stores.workItems, DETERMINISTIC_SEED);
      else if (family === 'subtrees') await seedSubtreeRecords(seeded);
      if (caseId === 'directory.patchPerson:owned-binding') {
        const added = await seeded.stores.directory.addPerson(
          { id: OWNED_BINDING.personId, name: 'Owned person' },
          [],
          DETERMINISTIC_SEED.stamps[0],
        );
        if (!added.ok) throw new Error('the owned person was refused');
        seeded.ownPersonInOrganization(OWNED_BINDING.personId, OWNED_BINDING.organizationId, [
          DETERMINISTIC_SEED.ownerIds[0],
        ]);
      }
      if (isMeasureDefinitionCase(caseId) || isMeasureFactCase(caseId)) {
        seeded.addOrganization(CONFORMANCE_MEASURE_ORGANIZATIONS.other, { legacy: false });
      }
      if (isMeasureFactCase(caseId)) {
        await seedMeasureFactCase(seeded.stores, caseId, DETERMINISTIC_SEED);
      }
      if (caseId === 'directory.removePerson:claims-in-use')
        await seeded.stores.claims.add([CLAIM_IN_USE], [], DETERMINISTIC_SEED.stamps[0], []);
      if (caseId === 'directory.removePerson:delegated-claims')
        await seeded.stores.claims.add([...DELEGATED_CLAIMS], [], DETERMINISTIC_SEED.stamps[0], []);
      await seedResourceCase(seeded.stores, caseId, DETERMINISTIC_SEED);
      if ((SHARED_OCCUPANCY_OWNERSHIP.caseIds as readonly string[]).includes(caseId)) {
        const { organizationId, otherOrganizationId, resourceId } = SHARED_OCCUPANCY_OWNERSHIP;
        seeded.ownWorkPackageInOrganization(DETERMINISTIC_SEED.workPackageIds[0], organizationId);
        seeded.ownWorkPackageInOrganization(
          DETERMINISTIC_SEED.workPackageIds[1],
          otherOrganizationId,
        );
        seeded.ownResourceInOrganization(resourceId, organizationId);
      }
    },
    family === 'settings' ? 'shared-project' : 'separate-projects',
    isMeasureDefinitionCase(caseId) || isMeasureFactCase(caseId)
      ? CONFORMANCE_MEASURE_ORGANIZATIONS.legacy
      : 'fixture-legacy-org',
  );
  if (family === 'subtrees') {
    return {
      fixtureId: `memory:${caseId}`,
      port: transactionalSubtrees(source),
      journalAppender: source.journal,
      seed: DETERMINISTIC_SEED,
      readers: readersOf(source),
      scenario:
        lateControl === null
          ? { kind: 'ordinary' }
          : {
              kind: 'late-write',
              point: 'subtree-final-satellite',
              arm: () => {
                lateControl.arm();
              },
              reached: () => lateControl.reached(),
              evidence: () => lateControl.observedSavedPlan(),
            },
      close: () => source.close(),
    } as unknown as CaseFixture<TransactionalStores[Family]>;
  }
  if (family === 'journal') {
    return {
      fixtureId: `memory:${caseId}`,
      port: source.journal,
      journalAppender: source.journal,
      seed: DETERMINISTIC_SEED,
      readers: readersOf(source),
      scenario:
        lateControl === null
          ? { kind: 'ordinary' }
          : {
              kind: 'late-write',
              point: 'journal-history-insert',
              arm: () => {
                lateControl.arm();
              },
              reached: () => lateControl.reached(),
              evidence: () => lateControl.observedSavedPlan(),
            },
      close: () => source.close(),
    } as unknown as CaseFixture<TransactionalStores[Family]>;
  }
  if (caseId === 'claims.lease:revoked-instant-read') {
    return {
      ...memoryFixture(source, family, caseId),
      scenario: {
        kind: 'lease-revocation',
        endLeasesOf: (personId, at) => Promise.resolve(source.endLeasesOf(personId, at)),
      },
    };
  }
  return memoryFixture(source, family, caseId);
}

async function openMemorySavedPlanCase(
  caseId: CaseId,
  observeBoundary: (evidence: MemoryLateWriteEvidence) => void = () => undefined,
): Promise<CaseFixture<SavedPlanStore>> {
  const lateControl =
    caseId === 'savedPlans.write:late-body-failure'
      ? memoryLateWriteControl('saved-plan-schedule-body')
      : null;
  const source = await seedMemorySource(
    lateControl === null
      ? openConformanceMemorySource
      : () => memoryLateSource(lateControl, undefined, observeBoundary),
  );
  return {
    fixtureId: `memory:${caseId}`,
    port: source.history.savedPlans,
    journalAppender: source.journal,
    seed: DETERMINISTIC_SEED,
    readers: readersOf(source),
    scenario:
      caseId === 'savedPlans.write:quota-window'
        ? {
            kind: 'competing-history-write',
            rivalWriter: source.history.savedPlans,
            expectedRival: 'quota-refused',
          }
        : lateControl === null
          ? { kind: 'ordinary' }
          : {
              kind: 'late-write',
              point: 'saved-plan-schedule-body',
              arm: () => {
                lateControl.arm();
              },
              reached: () => lateControl.reached(),
              evidence: () => lateControl.observedSavedPlan(),
            },
    close: () => source.close(),
  };
}

function seedCapture(source: MemorySource, stores = source.stores): Promise<void> {
  return seedSavedPlanCapture(stores, DETERMINISTIC_SEED, () => {
    source.addOrganization(CAPTURE_ORGANIZATION, { legacy: false });
    source.ownResourceInOrganization(CAPTURE_RESOURCE, CAPTURE_ORGANIZATION);
  });
}

async function openMemorySavedPlanCaptureCase(
  caseId: CaseId,
): Promise<CaseFixture<SavedPlanCaptureStore>> {
  let enter: () => void = () => undefined;
  let release: () => void = () => undefined;
  let didEnter = false;
  const entered = new Promise<void>((resolve) => {
    enter = resolve;
  });
  const released = new Promise<void>((resolve) => {
    release = resolve;
  });
  const openSource =
    caseId === 'savedPlanCapture.readPlanInput:coherent-interleave'
      ? () =>
          conformanceMemorySource(
            openMemorySourceWithCaptureReadSeam({
              async afterFirstRead({ workPackageId, workPackage }) {
                if (workPackageId !== 'work-package-a' || didEnter) return;
                if (
                  workPackage.id !== 'work-package-a' ||
                  workPackage.name !== 'Captured work package A'
                )
                  throw new Error('memory capture first-read evidence is not work package A');
                didEnter = true;
                enter();
                await released;
              },
            }),
          )
      : openConformanceMemorySource;
  const source = await seedMemorySource(openSource, async (seeded) => {
    await seedCapture(seeded);
  });
  return {
    fixtureId: `memory:${caseId}`,
    port: source.history.savedPlanCapture,
    journalAppender: source.journal,
    seed: DETERMINISTIC_SEED,
    readers: readersOf(source),
    scenario:
      caseId === 'savedPlanCapture.readPlanInput:coherent-interleave'
        ? {
            kind: 'capture-interleave',
            firstRead: { entered, release },
            changeDirectory: () => changeMemoryCaptureDirectory(source),
          }
        : caseId === 'savedPlanCapture.readPlanInput:detached'
          ? {
              kind: 'capture-typed-change',
              changeTypedDependencies: () =>
                changeSavedPlanCaptureTypedDependencies(source.stores, DETERMINISTIC_SEED),
            }
          : { kind: 'ordinary' },
    close: async () => {
      release();
      await source.close();
    },
  };
}

async function openMemoryHistoryBatchCase(
  caseId: CaseId,
  fault?:
    | 'command-coordinator'
    | 'claimed-write-without-state'
    | 'staged-owner'
    | 'staged-owner-wrong-body',
  lifecycle?: {
    readonly rejectAt?: 'update' | 'readback' | 'settlement';
    readonly openSource?: OpenSource;
    readonly onStagedLoss?: (id: string, stored: StoredSavedPlan | null) => void;
    readonly stageProof?: { reach(phase: 'complete-staged-write'): boolean };
  },
): Promise<HistoryBatchFixture> {
  const source = await seedMemorySource(lifecycle?.openSource);
  const base = source.history.savedPlans;
  let stagedOutcome: SavedPlanWriteOutcome<unknown> | undefined;
  const port: SavedPlanStore =
    fault === undefined
      ? base
      : fault === 'staged-owner' || fault === 'staged-owner-wrong-body'
        ? {
            ...base,
            write: async (plan, check) => {
              const outcome = await source.commandStagedSavedPlans.write(
                fault === 'staged-owner-wrong-body'
                  ? { ...plan, input: { ...plan.input, bytes: 'wrong-stage-body' } }
                  : plan,
                check,
              );
              stagedOutcome = outcome;
              return outcome;
            },
          }
        : {
            ...base,
            write: <Refusal>(plan: SavedPlanWrite, check: SavedPlanCheck<Refusal>) =>
              fault === 'command-coordinator'
                ? source.writeSavedPlanThroughCommandCoordinator(plan, check)
                : source.claimSavedPlanWriteWithoutState(plan, check),
          };
  let release: (decision: 'commit' | 'rollback') => void = () => undefined;
  let enter: () => void = () => undefined;
  const entered = new Promise<void>((resolve) => {
    enter = resolve;
  });
  const released = new Promise<'commit' | 'rollback'>((resolve) => {
    release = resolve;
  });
  let batch: Promise<void> | undefined;
  let settled = false;
  let batchFailureObserved = false;
  return {
    fixtureId: `memory:${caseId}`,
    port,
    seed: DETERMINISTIC_SEED,
    scenario: {
      kind: 'batch-settlement',
      async begin() {
        if (batch !== undefined) throw new Error('memory history batch began twice');
        batch = source.uow.run(async ({ stores }) => {
          const workPackageId = DETERMINISTIC_SEED.workPackageIds[0];
          const stamp = { at: 700, by: DETERMINISTIC_SEED.ownerIds[0] };
          const updated = await (lifecycle?.rejectAt === 'update'
            ? Promise.reject(new Error('injected memory history update failure'))
            : stores.workPackages.update(workPackageId, { name: `Held ${caseId}` }, stamp));
          const observed = await (lifecycle?.rejectAt === 'readback'
            ? Promise.reject(new Error('injected memory history readback failure'))
            : stores.workPackages.findById(workPackageId));
          if (updated === null || observed?.name !== `Held ${caseId}`)
            throw new Error('memory history batch did not complete its in-scope update');
          if (fault === 'staged-owner' || fault === 'staged-owner-wrong-body')
            source.activateCommandHistoryStage();
          enter();
          const decision = await released;
          if (fault === 'staged-owner' || fault === 'staged-owner-wrong-body') {
            const staged = await source.commandStagedSavedPlans.readOf(
              'history-interleaved-rollback',
            );
            expect(staged).toEqual({
              header: {
                id: 'history-interleaved-rollback',
                workPackageId,
                name: 'Interleaved before rollback',
                createdBy: 'History Writer',
                createdById: DETERMINISTIC_SEED.ownerIds[1],
                createdAt: 732,
                inputSchemaVersion: 21,
                inputBytes: 20,
                inputSha256: 'history-hash-interleaved-rollback',
                scheduleSchemaVersion: null,
                scheduleBytes: null,
                scheduleSha256: null,
                scheduleInputSha256: null,
                schedulerAlgorithmId: null,
                scheduleAbsentReason: 'batch-survival',
              },
              bodies: { input: 'interleaved-rollback', schedule: null },
              stepIdentity: { kind: 'catalogue', aliases: [] },
            });
            expect(stagedOutcome).toEqual({ outcome: 'written' });
            if (lifecycle?.stageProof !== undefined) {
              if (!lifecycle.stageProof.reach('complete-staged-write'))
                throw new Error('memory staged-history fault reached outside its named phase');
            }
            source.discardCommandHistoryStage();
          }
          if (lifecycle?.rejectAt === 'settlement')
            throw new Error('injected memory history settlement failure');
          return { commit: decision === 'commit', value: undefined };
        });
        try {
          await Promise.race([
            entered,
            batch.then(() => {
              throw new Error('memory history batch settled before admission');
            }),
          ]);
        } catch (failure) {
          batchFailureObserved = true;
          throw failure;
        }
      },
      entered,
      async settle(decision) {
        if (batch === undefined) throw new Error('memory history batch settled before begin');
        if (settled) throw new Error('memory history batch settled twice');
        settled = true;
        release(decision);
        try {
          await batch;
          if (fault === 'staged-owner' || fault === 'staged-owner-wrong-body') {
            const id = 'history-interleaved-rollback';
            lifecycle?.onStagedLoss?.(id, await base.readOf(id));
          }
        } catch (failure) {
          batchFailureObserved = true;
          throw failure;
        }
      },
    },
    close: async () => {
      let operationFailure: unknown;
      if (batch !== undefined && !settled) {
        settled = true;
        release('rollback');
        try {
          await batch;
        } catch (failure) {
          if (!batchFailureObserved) operationFailure = failure;
        }
      }
      source.discardCommandHistoryStage();
      try {
        await source.close();
      } catch (cleanupFailure) {
        if (operationFailure !== undefined)
          throw new AggregateError(
            [operationFailure, cleanupFailure],
            'memory history operation and cleanup both failed',
            { cause: cleanupFailure },
          );
        throw cleanupFailure;
      }
      if (operationFailure !== undefined)
        throw operationFailure instanceof Error
          ? operationFailure
          : new Error('memory history batch cleanup observed a non-Error failure', {
              cause: operationFailure,
            });
    },
  };
}

async function changeMemoryCaptureDirectory(source: MemorySource): Promise<CaptureDirectoryChange> {
  const stamp = { at: 600, by: DETERMINISTIC_SEED.ownerIds[1] };
  const change = await source.uow.run(async ({ stores }) => {
    const tag = await stores.directory.renameTag('tag-a', 'Tag after interleave', stamp);
    const person = await stores.directory.patchPerson(
      'capture-person-unassigned',
      { teamIds: ['team-a'] },
      stamp,
    );
    return { commit: true, value: { tag, person } };
  });
  const [tags, people] = await Promise.all([
    source.stores.directory.listTags(),
    source.stores.directory.listPeople(),
  ]);
  tags.sort((left, right) => left.id.localeCompare(right.id));
  people.sort((left, right) => left.id.localeCompare(right.id));
  expect({ change, tags, people }).toEqual({
    change: {
      tag: {
        ok: true,
        tag: { id: 'tag-a', name: 'Tag after interleave' },
        workPackageIds: ['work-package-a'],
      },
      person: {
        ok: true,
        person: {
          id: 'capture-person-unassigned',
          name: 'Unassigned member',
          kind: 'person',
          teamIds: ['team-a'],
          accountId: null,
        },
        workPackageIds: [],
      },
    },
    tags: [
      { id: 'capture-tag-only', name: 'Capture-only tag' },
      { id: 'tag-a', name: 'Tag after interleave' },
    ],
    people: [
      {
        id: 'capture-person-unassigned',
        name: 'Unassigned member',
        kind: 'person',
        teamIds: ['team-a'],
        accountId: null,
      },
      { id: 'person-a', name: 'Person 1', kind: 'person', teamIds: ['team-a'], accountId: null },
      { id: 'person-b', name: 'Person 2', kind: 'person', teamIds: ['team-b'], accountId: null },
    ],
  });
  return change;
}

async function seedProgressStep(source: MemorySource): Promise<void> {
  await source.stores.steps.add(
    {
      id: PROGRESS_SENTINEL_STEP_ID,
      workPackageId: DETERMINISTIC_SEED.workPackageIds[0],
      name: 'Review',
      allowancePercent: 0,
      estimateUnit: 'workdays' as const,
    },
    DETERMINISTIC_SEED.stamps[0],
  );
  const defined = await source.stores.stepCatalogue.defineAndBindStep(
    'fixture-legacy-org',
    {
      id: PROGRESS_SENTINEL_STEP_ID,
      code: 'review',
      name: 'Review',
      position: 30,
      defaultEstimateUnit: 'workdays',
      defaultAllowancePercent: 0,
    },
    {
      bindingId: PROGRESS_SENTINEL_STEP_ID + ':current-binding',
      scopeKind: 'project',
      scopeId: 'fixture-project',
      position: 30,
      workItemTypeId: null,
    },
    DETERMINISTIC_SEED.stamps[0],
  );
  expect(defined.ok).toBe(true);
  if (!defined.ok)
    throw new Error('authored current progress sentinel was refused: ' + defined.reason);
}

async function seedDependencyWorkItems(source: MemorySource): Promise<void> {
  for (const [index, id] of DEPENDENCY_SURVIVOR_IDS.entries()) {
    await source.stores.workItems.insert(
      workItemRow({
        id,
        workPackageId: DETERMINISTIC_SEED.workPackageIds[0],
        name: `Dependency survivor ${String(index + 1)}`,
        position: (index + 3) * 10,
      }),
      [],
      DETERMINISTIC_SEED.stamps[0],
    );
  }
  expect(
    (await source.stores.workItems.listByWorkPackage(DETERMINISTIC_SEED.workPackageIds[0]))
      .map(({ id }) => id)
      .toSorted(),
  ).toEqual([...DETERMINISTIC_SEED.workItemIds[0], ...DEPENDENCY_SURVIVOR_IDS].toSorted());
}

async function seedSubtreeRecords(source: MemorySource): Promise<void> {
  const seeded = subtreeSeedRecords(DETERMINISTIC_SEED);
  for (const row of seeded.estimates)
    await source.stores.estimates.set(structuredClone(row), DETERMINISTIC_SEED.stamps[0]);
  for (const row of seeded.actuals)
    await source.stores.actuals.set(structuredClone(row), DETERMINISTIC_SEED.stamps[0]);
  for (const row of seeded.progress)
    await source.stores.progress.set(structuredClone(row), DETERMINISTIC_SEED.stamps[0]);
  for (const row of seeded.measures)
    await source.stores.measures.set(structuredClone(row), DETERMINISTIC_SEED.stamps[0]);
  for (const row of seeded.assignments) {
    expect(
      await source.stores.directory.assign(
        row.workItemId,
        row.stepId,
        row.personId,
        DETERMINISTIC_SEED.stamps[0],
      ),
    ).toEqual({ ok: true });
  }
  for (const row of seeded.dependencies)
    await source.stores.dependencies.add(structuredClone(row), DETERMINISTIC_SEED.stamps[0]);
}

function transactionalSubtrees(source: MemorySource): SubtreeStore {
  return {
    inspectFirstChild: (write, stamp) => source.stores.subtrees.inspectFirstChild(write, stamp),
    writeMove: (write, stamp) => source.stores.subtrees.writeMove(write, stamp),
    writeFirstChild: (write, stamp) => source.stores.subtrees.writeFirstChild(write, stamp),
    insertSubtree: (copy, stamp) => source.insertSubtree(copy, stamp),
  };
}

function transactionalJournal(source: MemorySource): CommandJournalStore {
  const commit = (write: (journal: CommandJournalStore) => Promise<void>) =>
    source.uow.run(async ({ stores }) => {
      await write(stores.journal);
      return { commit: true, value: undefined };
    });
  return {
    append: (entry, event) => commit((journal) => journal.append(entry, event)),
    appendEvent: (event) => commit((journal) => journal.appendEvent(event)),
    entriesFor: (stack) => source.stores.journal.entriesFor(stack),
    readReplayStepAliases: (workPackageId) =>
      source.stores.journal.readReplayStepAliases(workPackageId),
    flip: (stack, id, undone, preconditions) =>
      commit((journal) => journal.flip(stack, id, undone, preconditions)),
    restamp: (id, preconditions) => commit((journal) => journal.restamp(id, preconditions)),
    discard: (id) => commit((journal) => journal.discard(id)),
    stateOf: (stack) => source.stores.journal.stateOf(stack),
  };
}

function memoryLateSource(
  control: MemoryLateWriteControl<MemoryLateWritePoint>,
  reachProof?: () => void,
  observeBoundary: (evidence: MemoryLateWriteEvidence) => void = () => undefined,
): MemorySource {
  const fixture = openMemorySourceWithLateWriteSeam({
    isActive: (phase) => control.isArmed() && phase === control.phase,
    observeBoundary: (_phase, evidence) => {
      observeBoundary(evidence);
    },
    reach(phase, evidence) {
      if (control.reachStagedWrite(phase, evidence)) {
        reachProof?.();
        throw new Error(`injected memory fault at ${phase}`);
      }
    },
  });
  return conformanceMemorySource(fixture);
}

/**
 * The limits gauge over a seeded memory source: the one the scopes its unit
 * of work admits carry, read here over the committed state (L10).
 */
async function openMemoryLimitsCase(
  caseId: CaseId,
): Promise<CaseFixture<TransactionalStores['organizationLimits']>> {
  const fixture = openMemorySourceFixture();
  const source = await seedMemorySource(
    () => conformanceMemorySource(fixture),
    (seeded) =>
      seedOrganizationLimits(seeded.stores, {
        organization: () => undefined,
        ownPerson: (personId, organizationId) => {
          fixture.ownPersonInOrganization(personId, organizationId, []);
        },
        ownWorkPackage: (workPackageId, organizationId) => {
          fixture.ownWorkPackageInOrganization(workPackageId, organizationId);
        },
        ownResource: (resourceId, organizationId) => {
          fixture.ownResourceInOrganization(resourceId, organizationId);
        },
        setCaps: (organizationId, caps) => {
          fixture.setOrganizationLimits(organizationId, caps);
        },
      }),
  );
  return {
    fixtureId: `memory:${caseId}`,
    port: fixture.organizationLimitGauge(LIMITS_FIXTURE.defaults),
    journalAppender: source.journal,
    seed: DETERMINISTIC_SEED,
    readers: readersOf(source),
    scenario: { kind: 'ordinary' },
    close: () => source.close(),
  };
}

/** Uses the installed Source space store and actual organization tables; no replacement port. */
async function openMemorySpaceCase(
  caseId: CaseId,
): Promise<CaseFixture<TransactionalStores['spaces']>> {
  const source = await seedMemorySource(openConformanceMemorySource, (seeded) => {
    seeded.addOrganization('space-conformance-org', { legacy: false });
    return Promise.resolve();
  });
  return memoryFixture(source, 'spaces', caseId);
}

const openers: ExistingStoreOpeners = {
  spaces: openMemorySpaceCase,
  stepCatalogue: openMemoryStepCatalogueCase,
  organizationLimits: openMemoryLimitsCase,
  workPackages: (caseId) => openMemoryCase('workPackages', caseId),
  users: (caseId) => openMemoryCase('users', caseId),
  capacity: (caseId) => openMemoryCase('capacity', caseId),
  resourceCapacity: (caseId) => openMemoryCase('resourceCapacity', caseId),
  priorityBands: (caseId) => openMemoryCase('priorityBands', caseId),
  settings: (caseId) => openMemoryCase('settings', caseId),
  calendarMarkers: (caseId) => openMemoryCase('calendarMarkers', caseId),
  workItems: (caseId) => openMemoryCase('workItems', caseId),
  steps: (caseId) => openMemoryCase('steps', caseId),
  estimates: (caseId) => openMemoryCase('estimates', caseId),
  actuals: (caseId) => openMemoryCase('actuals', caseId),
  measures: (caseId) => openMemoryCase('measures', caseId),
  measureEstimates: (caseId) => openMemoryCase('measureEstimates', caseId),
  budgets: (caseId) => openMemoryCase('budgets', caseId),
  progress: (caseId) => openMemoryCase('progress', caseId),
  attempts: (caseId) => openMemoryCase('attempts', caseId),
  blockages: (caseId) => openMemoryCase('blockages', caseId),
  stepParallels: (caseId) => openMemoryCase('stepParallels', caseId),
  runtimeCommands: (caseId) => openMemoryCase('runtimeCommands', caseId),
  claims: (caseId) => openMemoryCase('claims', caseId),
  demands: (caseId) => openMemoryCase('demands', caseId),
  dependencies: (caseId) => openMemoryCase('dependencies', caseId),
  typedDependencies: (caseId) => openMemoryCase('typedDependencies', caseId),
  directory: (caseId) => openMemoryCase('directory', caseId),
  eventLog: (caseId) => openMemoryCase('eventLog', caseId),
  planEvents: (caseId) => openMemoryCase('planEvents', caseId),
  subtrees: (caseId) => openMemoryCase('subtrees', caseId),
  journal: (caseId) => openMemoryCase('journal', caseId),
  savedPlans: (caseId) => openMemorySavedPlanCase(caseId),
  savedPlanCapture: (caseId) => openMemorySavedPlanCaptureCase(caseId),
};

const sourceOpeners = { ...openers, historyBatch: openMemoryHistoryBatchCase };

const declaration: SourceDeclaration = {
  name: 'memory',
  revision: sourceRevision(),
  historyAdmission: 'independent-write',
  capabilities: {
    livePlans: {
      kind: 'absent',
      reason:
        'This Memory Source exposes no livePlans port; its separate export capture remains available.',
    },
    // Proof: its stale absent declaration failed the actual executed/offer test
    // without running the installed port (memory-space-declaration-red-v1).
    spaces: { kind: 'offered', gaps: [], open: openMemorySpaceCase },
    workPackageRanks: {
      kind: 'absent',
      reason:
        'This Memory Source exposes no workPackageRanks port or organization ordering writer.',
    },
    accessDecisions: {
      kind: 'absent',
      reason:
        'This Memory Source exposes no accessDecisions port; grant-backed package/export authority is separate.',
    },
    organizationLimits: { kind: 'offered', gaps: [], open: openMemoryLimitsCase },
    workPackages: { kind: 'offered', gaps: [], open: openers.workPackages },
    users: { kind: 'offered', gaps: [], open: openers.users },
    capacity: {
      kind: 'offered',
      gaps: [],
      open: openers.capacity,
    },
    resourceCapacity: { kind: 'offered', gaps: [], open: openers.resourceCapacity },
    priorityBands: {
      kind: 'offered',
      gaps: [],
      open: openers.priorityBands,
    },
    settings: { kind: 'offered', gaps: [], open: openers.settings },
    calendarMarkers: { kind: 'offered', gaps: [], open: openers.calendarMarkers },
    workItems: { kind: 'offered', gaps: [], open: openers.workItems },
    stepCatalogue: { kind: 'offered', gaps: [], open: openers.stepCatalogue },
    steps: { kind: 'offered', gaps: [], open: openers.steps },
    estimates: { kind: 'offered', gaps: [], open: openers.estimates },
    actuals: { kind: 'offered', gaps: [], open: openers.actuals },
    measures: { kind: 'offered', gaps: [], open: openers.measures },
    measureEstimates: { kind: 'offered', gaps: [], open: openers.measureEstimates },
    budgets: { kind: 'offered', gaps: [], open: openers.budgets },
    progress: { kind: 'offered', gaps: [], open: openers.progress },
    attempts: { kind: 'offered', gaps: [], open: openers.attempts },
    blockages: { kind: 'offered', gaps: [], open: openers.blockages },
    stepParallels: { kind: 'offered', gaps: [], open: openers.stepParallels },
    runtimeCommands: { kind: 'offered', gaps: [], open: openers.runtimeCommands },
    claims: { kind: 'offered', gaps: [], open: openers.claims },
    demands: { kind: 'offered', gaps: [], open: openers.demands },
    dependencies: { kind: 'offered', gaps: [], open: openers.dependencies },
    typedDependencies: { kind: 'offered', gaps: [], open: openers.typedDependencies },
    directory: { kind: 'offered', gaps: [], open: openers.directory },
    eventLog: { kind: 'offered', gaps: [], open: openers.eventLog },
    planEvents: { kind: 'offered', gaps: [], open: openers.planEvents },
    subtrees: { kind: 'offered', gaps: [], open: openers.subtrees },
    journal: { kind: 'offered', gaps: [], open: openers.journal },
    savedPlans: { kind: 'offered', gaps: [], open: openers.savedPlans },
    savedPlanCapture: { kind: 'offered', gaps: [], open: openers.savedPlanCapture },
  } as unknown as Capabilities,
};

function withStores(source: MemorySource, stores: Partial<TransactionalStores>): MemorySource {
  return { ...source, stores: { ...source.stores, ...stores } };
}

function withSavedPlans(source: MemorySource, savedPlans: SavedPlanStore): MemorySource {
  return { ...source, history: { ...source.history, savedPlans } };
}

function withSavedPlanCapture(
  source: MemorySource,
  savedPlanCapture: SavedPlanCaptureStore,
): MemorySource {
  return { ...source, history: { ...source.history, savedPlanCapture } };
}

function captureMatchesOracle(
  capture: PlanInputReads,
  workPackageIndex: 0 | 1,
  directoryEpoch: 'before' | 'after' = 'before',
): boolean {
  const observed = observePlanInput(capture);
  return (['memory-unbumped', 'sqlite-bumped'] as const).some((revisionPolicy) =>
    Bun.deepEquals(
      observed,
      savedPlanCaptureExpected(
        DETERMINISTIC_SEED,
        workPackageIndex,
        revisionPolicy,
        directoryEpoch,
      ),
    ),
  );
}

function optionalCaptureMatchesOracle(
  capture: PlanInputReads | null,
  workPackageIndex: 0 | 1,
): boolean {
  return capture !== null && captureMatchesOracle(capture, workPackageIndex);
}

function captureObservationMatchesOracle(
  observed: ReturnType<typeof observePlanInput> | null,
  workPackageIndex: 0 | 1,
): boolean {
  return (
    observed !== null &&
    (['memory-unbumped', 'sqlite-bumped'] as const).some((revisionPolicy) =>
      Bun.deepEquals(
        observed,
        savedPlanCaptureExpected(DETERMINISTIC_SEED, workPackageIndex, revisionPolicy),
      ),
    )
  );
}

function emptyMissingCapture(): ResolvedPlanInputReads {
  return {
    workPackage: {
      id: 'capture-work-package-missing',
      name: 'Invented empty capture',
      projectId: 'fixture-project',
      restricted: false,
      estimateMethod: 'pert',
      depReach: 'whole-item',
      pertWeights: { optimistic: 1, realistic: 4, pessimistic: 1 },
      estimateRounding: 'ceil',
      startDate: null,
      scheduleEngine: 'fast',
      scheduleObjective: 'pri',
      optimizationEnabled: false,
      solutionRef: null,
      timezone: 'UTC',
      budgetFactor: 1,
    },
    steps: [],
    workItems: [],
    leafSteps: [],
    estimates: [],
    actuals: [],
    progress: [],
    stepBlockages: [],
    stepParallels: [],
    measures: [],
    measureDefinitions: null,
    measureEstimates: [],
    budgets: [],
    dependencies: [],
    typedDependencies: [],
    assignments: [],
    capacity: new Map(),
    demands: [],
    resourceCapacities: [],
    directoryCapacities: [],
    resources: [],
    priorityBands: [],
    people: [],
    teams: [],
    services: [],
    tags: [],
    workItemTypes: [],
    externalSystems: [],
  };
}

function captureFaultSource(
  source: MemorySource,
  control: ReturnType<typeof createFaultControl>,
  mode: 'complete' | 'missing' | 'detached',
  mutateResult = true,
  targetId = mode === 'missing' ? 'capture-work-package-missing' : 'work-package-a',
): MemorySource {
  let retainedTags: readonly { readonly id: string; readonly name: string }[] | null = null;
  let targetReads = 0;
  return withSavedPlanCapture(source, {
    async readPlanInput(workPackageId) {
      const captured = await source.history.savedPlanCapture.readPlanInput(workPackageId);
      if (!control.isArmed()) return captured;
      if (mode === 'complete' && workPackageId === targetId) {
        if (captured === null || !captureMatchesOracle(captured, 0))
          throw new Error('complete capture prerequisite was not established');
        if (!control.reach(control.phase)) return captured;
        return mutateResult ? { ...captured, tags: [] } : captured;
      }
      if (mode === 'missing' && workPackageId === targetId) {
        if (captured !== null) throw new Error('missing capture prerequisite was not null');
        if (!control.reach(control.phase)) return captured;
        return mutateResult ? emptyMissingCapture() : captured;
      }
      if (mode === 'detached' && workPackageId === targetId) {
        targetReads += 1;
        if (captured === null || !captureMatchesOracle(captured, 0))
          throw new Error('detached capture prerequisite was not complete');
        if (targetReads === 1) {
          retainedTags = captured.tags;
          return captured;
        }
        if (retainedTags?.length !== 0)
          throw new Error('detached caller mutation was not observed');
        if (!control.reach(control.phase)) return captured;
        return mutateResult ? { ...captured, tags: retainedTags } : captured;
      }
      return captured;
    },
  });
}

function rejectCaptureRead(
  source: MemorySource,
  targetId: string,
  probe: { attempts: number; closeCalls: number },
): MemorySource {
  return withSavedPlanCapture(
    {
      ...source,
      async close() {
        probe.closeCalls += 1;
        await source.close();
      },
    },
    replaceMethod(source.history.savedPlanCapture, 'readPlanInput', (readPlanInput) => {
      return (workPackageId) => {
        if (workPackageId !== targetId) return readPlanInput(workPackageId);
        probe.attempts += 1;
        return Promise.reject(new Error('injected capture failure before the real read'));
      };
    }),
  );
}

const captureCompleteFault = defineFault({
  id: 'break:savedPlanCapture.readPlanInput:complete',
  caseId: 'savedPlanCapture.readPlanInput:complete',
  createControl: () => createFaultControl('saved-plan-capture:complete:omit-tags'),
  mutate: (source: MemorySource, control) => captureFaultSource(source, control, 'complete'),
});

const captureMissingFault = defineFault({
  id: 'break:savedPlanCapture.readPlanInput:missing-work-package',
  caseId: 'savedPlanCapture.readPlanInput:missing-work-package',
  createControl: () => createFaultControl('saved-plan-capture:missing:empty-capture'),
  mutate: (source: MemorySource, control) => captureFaultSource(source, control, 'missing'),
});

const captureDetachedFault = defineFault({
  id: 'break:savedPlanCapture.readPlanInput:detached',
  caseId: 'savedPlanCapture.readPlanInput:detached',
  createControl: () => createFaultControl('saved-plan-capture:detached:shared-tags'),
  mutate: (source: MemorySource, control) => captureFaultSource(source, control, 'detached'),
});

function coherentCaptureFaultSource(
  source: MemorySource,
  control: ReturnType<typeof createFaultControl>,
  mutateResult = true,
  targetId = 'work-package-a',
): MemorySource {
  let targetReads = 0;
  return withSavedPlanCapture(source, {
    async readPlanInput(workPackageId) {
      const captured = await source.history.savedPlanCapture.readPlanInput(workPackageId);
      if (!control.isArmed() || workPackageId !== targetId) return captured;
      targetReads += 1;
      if (targetReads > 1) return captured;
      if (captured === null || !captureMatchesOracle(captured, 0, 'before'))
        throw new Error('coherent capture prerequisite was not complete before state');
      const [tags, people] = await Promise.all([
        source.stores.directory.listTags(),
        source.stores.directory.listPeople(),
      ]);
      const torn = { ...captured, tags, people };
      if (!captureMatchesOracle(torn, 0, 'after'))
        throw new Error(
          'coherent outside-epoch directory prerequisite was not complete after state',
        );
      if (!control.reach(control.phase)) return captured;
      return mutateResult ? torn : captured;
    },
  });
}

const captureCoherentFault = defineFault({
  id: 'break:savedPlanCapture.readPlanInput:coherent-interleave',
  caseId: 'savedPlanCapture.readPlanInput:coherent-interleave',
  createControl: () => createFaultControl('saved-plan-capture:coherent:directory-outside-epoch'),
  mutate: (source: MemorySource, control) => coherentCaptureFaultSource(source, control),
});

function replaceSavedPlanWrite(
  savedPlans: SavedPlanStore,
  replace: (write: SavedPlanStore['write']) => SavedPlanStore['write'],
): SavedPlanStore {
  return {
    write: replace(savedPlans.write.bind(savedPlans)),
    readOf: (savedPlanId) => savedPlans.readOf(savedPlanId),
    listOf: (workPackageId) => savedPlans.listOf(workPackageId),
    principalsOf: (savedPlanId) => savedPlans.principalsOf(savedPlanId),
    renameTo: (savedPlanId, name, touch) => savedPlans.renameTo(savedPlanId, name, touch),
    deleteOf: (savedPlanId, touch) => savedPlans.deleteOf(savedPlanId, touch),
  };
}

const capacityWorkPackageTeamFault = defineFault({
  id: 'break:capacity.set:work-package-team-key',
  caseId: 'capacity.set:work-package-team-key',
  createControl: () => createFaultControl('capacity.set:work-package-team-key'),
  mutate(source: MemorySource, control) {
    const workPackageByTeam = new Map<string, string>();
    return withStores(source, {
      capacity: replaceMethod(source.stores.capacity, 'set', (set) => {
        return (workPackageId, teamId, size, stamp) => {
          const firstWorkPackageId = workPackageByTeam.get(teamId);
          workPackageByTeam.set(teamId, firstWorkPackageId ?? workPackageId);
          return set(
            firstWorkPackageId !== undefined &&
              firstWorkPackageId !== workPackageId &&
              control.reach('capacity.set:work-package-team-key')
              ? firstWorkPackageId
              : workPackageId,
            teamId,
            size,
            stamp,
          );
        };
      }),
    });
  },
});

const capacityClearFault = defineFault({
  id: 'break:capacity.set:clear',
  caseId: 'capacity.set:clear',
  createControl: () => createFaultControl('capacity.set:clear'),
  mutate(source: MemorySource, control) {
    return withStores(source, {
      capacity: replaceMethod(source.stores.capacity, 'set', (set) => {
        return (workPackageId, teamId, size, stamp) =>
          set(
            workPackageId,
            teamId,
            size === null && control.reach('capacity.set:clear') ? 0 : size,
            stamp,
          );
      }),
    });
  },
});

const priorityDefaultsFault = defineFault({
  id: 'break:priorityBands.listFor:defaults',
  caseId: 'priorityBands.listFor:defaults',
  createControl: () => createFaultControl('priorityBands.listFor:defaults'),
  mutate(source: MemorySource, control) {
    return withStores(source, {
      priorityBands: replaceMethod(source.stores.priorityBands, 'listFor', (listFor) => {
        return async (workPackageId) => {
          const bands = await listFor(workPackageId);
          return control.reach('priorityBands.listFor:defaults') ? [] : bands;
        };
      }),
    });
  },
});

const priorityFirstRungFault = defineFault({
  id: 'break:priorityBands.replace:whole-work-package:priority-first-rung',
  caseId: 'priorityBands.replace:whole-work-package',
  createControl: () => createFaultControl('priorityBands.replace:whole-work-package:first-rung'),
  mutate(source: MemorySource, control) {
    const replaceCountByWorkPackage = new Map<string, number>();
    return withStores(source, {
      priorityBands: replaceMethod(source.stores.priorityBands, 'replace', (replace) => {
        return async (workPackageId, bands, stamp) => {
          const replaceCount = (replaceCountByWorkPackage.get(workPackageId) ?? 0) + 1;
          replaceCountByWorkPackage.set(workPackageId, replaceCount);
          if (
            replaceCount !== 2 ||
            !control.reach('priorityBands.replace:whole-work-package:first-rung')
          ) {
            return replace(workPackageId, bands, stamp);
          }
          const replacement = bands.at(0);
          if (replacement === undefined) throw new Error('replacement ladder has no first band');
          const existing = await source.stores.priorityBands.listFor(workPackageId);
          return replace(workPackageId, [replacement, ...existing.slice(1)], stamp);
        };
      }),
    });
  },
});

const priorityWorkPackageScopeFault = defineFault({
  id: 'break:priorityBands.replace:whole-work-package:priority-work-package-scope',
  caseId: 'priorityBands.replace:whole-work-package',
  createControl: () =>
    createFaultControl('priorityBands.replace:whole-work-package:work-package-scope'),
  mutate(source: MemorySource, control) {
    const replaceCountByWorkPackage = new Map<string, number>();
    return withStores(source, {
      priorityBands: replaceMethod(source.stores.priorityBands, 'replace', (replace) => {
        return async (workPackageId, bands, stamp) => {
          const replaceCount = (replaceCountByWorkPackage.get(workPackageId) ?? 0) + 1;
          replaceCountByWorkPackage.set(workPackageId, replaceCount);
          if (
            replaceCount !== 2 ||
            !control.reach('priorityBands.replace:whole-work-package:work-package-scope')
          ) {
            return replace(workPackageId, bands, stamp);
          }
          await replace(DETERMINISTIC_SEED.workPackageIds[1], DEFAULT_PRIORITY_BANDS, stamp);
          return replace(workPackageId, bands, stamp);
        };
      }),
    });
  },
});

const markerOrderFault = defineFault({
  id: 'break:calendarMarkers.listFor:total-order',
  caseId: 'calendarMarkers.listFor:total-order',
  createControl: () => createFaultControl('calendarMarkers.listFor:total-order'),
  mutate(source: MemorySource, control) {
    const insertion = new Map<string, number>();
    let next = 0;
    const calendarMarkers = replaceMethod(
      source.stores.calendarMarkers,
      'create',
      (create) => async (marker) => {
        const written = await create(marker);
        if (written.ok) {
          insertion.set(marker.id, next);
          next += 1;
        }
        return written;
      },
    );
    return withStores(source, {
      calendarMarkers: replaceMethod(calendarMarkers, 'listFor', (listFor) => {
        return async (workPackageId) => {
          const markers = await listFor(workPackageId);
          if (!control.reach('calendarMarkers.listFor:total-order')) return markers;
          return markers.toSorted(
            (left, right) =>
              left.date.localeCompare(right.date) ||
              left.createdAt - right.createdAt ||
              (insertion.get(left.id) ?? -1) - (insertion.get(right.id) ?? -1),
          );
        };
      }),
    });
  },
});

const markerWorkPackageScopeFault = defineFault({
  id: 'break:calendarMarkers.write:work-package-scope:marker-work-package-scope',
  caseId: 'calendarMarkers.write:work-package-scope',
  createControl: () =>
    createFaultControl('calendarMarkers.write:work-package-scope:work-package-predicate'),
  mutate(source: MemorySource, control) {
    return withStores(source, {
      calendarMarkers: replaceMethod(source.stores.calendarMarkers, 'rename', (rename) => {
        return (workPackageId, id, name) =>
          rename(
            id === 'marker-owned-a' &&
              workPackageId === DETERMINISTIC_SEED.workPackageIds[1] &&
              control.reach('calendarMarkers.write:work-package-scope:work-package-predicate')
              ? DETERMINISTIC_SEED.workPackageIds[0]
              : workPackageId,
            id,
            name,
          );
      }),
    });
  },
});

const markerLiteralDateFault = defineFault({
  id: 'break:calendarMarkers.write:work-package-scope:marker-literal-date',
  caseId: 'calendarMarkers.write:work-package-scope',
  createControl: () => createFaultControl('calendarMarkers.write:work-package-scope:literal-date'),
  mutate(source: MemorySource, control) {
    return withStores(source, {
      calendarMarkers: replaceMethod(source.stores.calendarMarkers, 'create', (create) => {
        return (marker) =>
          create(
            marker.id === 'marker-owned-a' &&
              control.reach('calendarMarkers.write:work-package-scope:literal-date')
              ? Object.assign(marker, { date: '2026-09-11' })
              : marker,
          );
      }),
    });
  },
});

const createUniqueNameFault = defineFault({
  id: 'break:users.create:unique-name',
  caseId: 'users.create:unique-name',
  createControl: () => createFaultControl('users.create:unique-name'),
  mutate(source: MemorySource, control) {
    const accounts = new Map<string, User>();
    return withStores(source, {
      users: replaceMethod(source.stores.users, 'create', (create) => async (user, stamp) => {
        const existing = accounts.get(user.username);
        if (existing !== undefined && control.reach('users.create:unique-name')) {
          Object.assign(existing, user);
          return user;
        }
        const created = await create(user, stamp);
        if (created !== null) accounts.set(user.username, user);
        return created;
      }),
    });
  },
});

function withoutPassword(user: User | null): User | null {
  if (user === null) return null;
  const { passwordHash: _passwordHash, ...incomplete } = user;
  return incomplete as User;
}

const findIdentityFault = defineFault({
  id: 'break:users.find:identity',
  caseId: 'users.find:identity',
  createControl: () => createFaultControl('users.find:identity'),
  mutate(source: MemorySource, control) {
    const users = replaceMethod(source.stores.users, 'findById', (findById) => async (id) => {
      const user = await findById(id);
      return control.reach('users.find:identity') ? withoutPassword(user) : user;
    });
    return withStores(source, {
      users: replaceMethod(users, 'findByUsername', (findByUsername) => async (username) => {
        const user = await findByUsername(username);
        return control.reach('users.find:identity') ? withoutPassword(user) : user;
      }),
    });
  },
});

const issuerSubjectFault = defineFault({
  id: 'break:users.resolveOidcIdentity:issuer-subject',
  caseId: 'users.resolveOidcIdentity:issuer-subject',
  createControl: () => createFaultControl('users.resolveOidcIdentity:issuer-subject'),
  mutate(source: MemorySource, control) {
    const issuers = new Map<string, string>();
    return withStores(source, {
      users: replaceMethod(
        source.stores.users,
        'resolveOidcIdentity',
        (resolve) => (identity, create, stamp) => {
          const issuer = issuers.get(identity.subject);
          issuers.set(identity.subject, issuer ?? identity.issuer);
          return resolve(
            issuer !== undefined &&
              issuer !== identity.issuer &&
              control.reach('users.resolveOidcIdentity:issuer-subject')
              ? { ...identity, issuer }
              : identity,
            create,
            stamp,
          );
        },
      ),
    });
  },
});

const verifiedConflictFault = defineFault({
  id: 'break:users.resolveOidcIdentity:verified-conflict',
  caseId: 'users.resolveOidcIdentity:verified-conflict',
  createControl: () => createFaultControl('users.resolveOidcIdentity:verified-conflict'),
  mutate(source: MemorySource, control) {
    const issuers = new Map<string, string>();
    return withStores(source, {
      users: replaceMethod(
        source.stores.users,
        'resolveOidcIdentity',
        (resolve) => (identity, create, stamp) => {
          const email = identity.email?.toLowerCase() ?? null;
          const issuer = email === null ? undefined : issuers.get(email);
          if (email !== null) issuers.set(email, issuer ?? identity.issuer);
          return resolve(
            issuer !== undefined &&
              issuer !== identity.issuer &&
              control.reach('users.resolveOidcIdentity:verified-conflict')
              ? { ...identity, emailVerified: false }
              : identity,
            create,
            stamp,
          );
        },
      ),
    });
  },
});

const createWorkPackageStepsFault = defineFault({
  id: 'break:workPackages.create:steps',
  caseId: 'workPackages.create:steps',
  createControl: () => createFaultControl('workPackages.create:steps'),
  mutate(source: MemorySource, control) {
    return withStores(source, {
      workPackages: replaceMethod(
        source.stores.workPackages,
        'create',
        (create) => async (workPackage, steps, stamp) => {
          const created = await create(workPackage, steps, stamp);
          if (control.isArmed()) {
            if (typeof created === 'string')
              throw new Error('newborn value fault requires successful creation');
            if (source.removePackageStepValues(created.id) !== 2)
              throw new Error('newborn value fault requires two actual explicit rows');
            control.reach('workPackages.create:steps');
          }
          return created;
        },
      ),
    });
  },
});

const createWorkPackageSnapshotFault = defineFault({
  id: 'break:workPackages.createWithSteps:catalogue-snapshot',
  caseId: 'workPackages.createWithSteps:catalogue-snapshot',
  createControl: () => createFaultControl('workPackages.createWithSteps:catalogue-snapshot'),
  mutate(source: MemorySource, control) {
    return withStores(source, {
      workPackages: replaceMethod(
        source.stores.workPackages,
        'createWithSteps',
        (create) =>
          async (...args) => {
            const born = await create(...args);
            if (control.isArmed()) {
              if (typeof born === 'string' || born.steps.length !== 2)
                throw new Error('snapshot reply fault requires a successful actual two-step birth');
              control.reach('workPackages.createWithSteps:catalogue-snapshot');
              return { ...born, steps: [] };
            }
            return born;
          },
      ),
    });
  },
});

const updateWorkPackageScopeFault = defineFault({
  id: 'break:workPackages.update:scope',
  caseId: 'workPackages.update:scope',
  createControl: () => createFaultControl('workPackages.update:scope'),
  mutate(source: MemorySource, control) {
    return withStores(source, {
      workPackages: replaceMethod(
        source.stores.workPackages,
        'update',
        (update) => async (id, patch, stamp) => {
          const updated = await update(id, patch, stamp);
          if (
            id === DETERMINISTIC_SEED.workPackageIds[0] &&
            control.reach('workPackages.update:scope')
          ) {
            await update(DETERMINISTIC_SEED.workPackageIds[1], patch, stamp);
          }
          return updated;
        },
      ),
    });
  },
});

const workPackageReaderOrderFault = defineFault({
  id: 'break:workPackages.recordOpen:reader-order',
  caseId: 'workPackages.recordOpen:reader-order',
  createControl: () => createFaultControl('workPackages.recordOpen:reader-order'),
  mutate(source: MemorySource, control) {
    return withStores(source, {
      workPackages: replaceMethod(
        source.stores.workPackages,
        'listFor',
        (listFor) => (userId) =>
          listFor(
            control.reach('workPackages.recordOpen:reader-order')
              ? DETERMINISTIC_SEED.ownerIds[0]
              : userId,
          ),
      ),
    });
  },
});

const insertRespaceFault = defineFault({
  id: 'break:workItems.insert:respace',
  caseId: 'workItems.insert:respace',
  createControl: () => createFaultControl('workItems.insert:respace'),
  mutate(source: MemorySource, control) {
    return withStores(source, {
      workItems: replaceMethod(source.stores.workItems, 'insert', (insert) => {
        return (row, respaced, stamp) =>
          insert(
            row,
            row.id === 'work-a-inserted' && control.reach('workItems.insert:respace')
              ? []
              : respaced,
            stamp,
          );
      }),
    });
  },
});

const patchRefusalAtomicFault = defineFault({
  id: 'break:workItems.patch:refusal-atomic',
  caseId: 'workItems.patch:refusal-atomic',
  createControl: () => createFaultControl('workItems.patch:refusal-atomic'),
  mutate(source: MemorySource, control) {
    return withStores(source, {
      workItems: replaceMethod(source.stores.workItems, 'patch', (patch) => {
        return async (id, changes, stamp) => {
          if (changes.name === 'Escaped rename' && changes.teamIds?.includes('team-missing')) {
            const scalar = await patch(id, { name: changes.name }, stamp);
            if (!scalar.ok) throw new Error('partial-write setup scalar patch was refused');
            const written = await source.stores.workItems.findById(id);
            if (written?.name !== changes.name) {
              throw new Error('partial-write setup scalar patch was not observable');
            }
            control.reach('workItems.patch:refusal-atomic');
          }
          return patch(id, changes, stamp);
        };
      }),
    });
  },
});

const removePromotionFault = defineFault({
  id: 'break:workItems.remove:promotion',
  caseId: 'workItems.remove:promotion',
  createControl: () => createFaultControl('workItems.remove:promotion'),
  mutate(source: MemorySource, control) {
    return withStores(source, {
      workItems: replaceMethod(source.stores.workItems, 'remove', (remove) => {
        return (ids, promoted, stamp) =>
          remove(
            ids,
            control.reach('workItems.remove:promotion')
              ? promoted.filter(({ id }) => id !== 'work-a-child-two')
              : promoted,
            stamp,
          );
      }),
    });
  },
});

const frozenAcquireFault = defineFault({
  id: 'break:workItems.setFrozenNumbers:clear:frozen-acquire',
  caseId: 'workItems.setFrozenNumbers:clear',
  createControl: () => createFaultControl('workItems.setFrozenNumbers:clear:first-freeze'),
  mutate(source: MemorySource, control) {
    return withStores(source, {
      workItems: replaceMethod(
        source.stores.workItems,
        'setFrozenNumbers',
        (setFrozenNumbers) => (updates, stamp) => {
          const firstId = DETERMINISTIC_SEED.workItemIds[0][0];
          const preventsFirstFreeze = updates.some(
            ({ id, frozenNumber }) => id === firstId && frozenNumber === '010',
          );
          if (!preventsFirstFreeze) return setFrozenNumbers(updates, stamp);
          control.reach('workItems.setFrozenNumbers:clear:first-freeze');
          // Proof: retaining `010` here restored the focused fault to
          // assertion-passed; null reaches the real source and its bookkeeping.
          return setFrozenNumbers(
            updates.map((update) =>
              update.id === firstId ? { ...update, frozenNumber: null } : update,
            ),
            stamp,
          );
        },
      ),
    });
  },
});

const frozenClearFault = defineFault({
  id: 'break:workItems.setFrozenNumbers:clear:frozen-clear',
  caseId: 'workItems.setFrozenNumbers:clear',
  createControl: () => createFaultControl('workItems.setFrozenNumbers:clear'),
  mutate(source: MemorySource, control) {
    return withStores(source, {
      workItems: replaceMethod(
        source.stores.workItems,
        'setFrozenNumbers',
        (setFrozenNumbers) => (updates, stamp) => {
          const isClear = updates.some(({ frozenNumber }) => frozenNumber === null);
          return setFrozenNumbers(
            isClear && control.reach('workItems.setFrozenNumbers:clear')
              ? [...updates, { id: DETERMINISTIC_SEED.workItemIds[0][1], frozenNumber: null }]
              : updates,
            stamp,
          );
        },
      ),
    });
  },
});

const estimateMoveOwnershipFault = defineFault({
  id: 'break:estimates.moveAll:ownership',
  caseId: 'estimates.moveAll:ownership',
  createControl: () => createFaultControl('estimates.moveAll:ownership'),
  mutate(source: MemorySource, control) {
    return withStores(source, {
      estimates: replaceMethod(source.stores.estimates, 'moveAll', (moveAll) => {
        return async (fromWorkItemId, toWorkItemId, stamp) => {
          if (!control.reach('estimates.moveAll:ownership')) {
            return moveAll(fromWorkItemId, toWorkItemId, stamp);
          }
          const estimates = await source.stores.estimates.listByWorkPackage(
            DETERMINISTIC_SEED.workPackageIds[0],
          );
          for (const estimate of estimates.filter(
            ({ workItemId }) => workItemId === fromWorkItemId,
          )) {
            await source.stores.estimates.set({ ...estimate, workItemId: toWorkItemId }, stamp);
          }
        };
      }),
    });
  },
});

const actualReplaceRecordedAtFault = defineFault({
  id: 'break:actuals.set:replace',
  caseId: 'actuals.set:replace',
  createControl: () => createFaultControl('actuals.set:replace'),
  mutate(source: MemorySource, control) {
    return withStores(source, {
      actuals: replaceMethod(source.stores.actuals, 'set', (set) => {
        return (actual, stamp) =>
          set(
            actual.recordedAt === 201 && control.reach('actuals.set:replace')
              ? { ...actual, recordedAt: 101 }
              : actual,
            stamp,
          );
      }),
    });
  },
});

const actualRemovePairFault = defineFault({
  id: 'break:actuals.remove:pair:actual-remove-pair',
  caseId: 'actuals.remove:pair',
  createControl: () => createFaultControl('actuals.remove:pair'),
  mutate(source: MemorySource, control) {
    return withStores(source, {
      actuals: replaceMethod(source.stores.actuals, 'remove', (remove) => {
        return async (workItemId, stepId, stamp) => {
          await remove(workItemId, stepId, stamp);
          if (control.reach('actuals.remove:pair')) {
            await remove(DETERMINISTIC_SEED.workItemIds[0][1], stepId, stamp);
          }
        };
      }),
    });
  },
});

const actualRemoveFirstCallFault = defineFault({
  id: 'break:actuals.remove:pair:actual-remove-first-call',
  caseId: 'actuals.remove:pair',
  createControl: () => createFaultControl('actuals.remove:pair:first-settlement'),
  mutate(source: MemorySource, control) {
    let removeCount = 0;
    return withStores(source, {
      actuals: replaceMethod(source.stores.actuals, 'remove', (remove) => {
        return (workItemId, stepId, stamp) => {
          removeCount += 1;
          if (removeCount === 1 && control.reach('actuals.remove:pair:first-settlement')) {
            return Promise.resolve();
          }
          return remove(workItemId, stepId, stamp);
        };
      }),
    });
  },
});

const actualMoveOwnershipFault = defineFault({
  id: 'break:actuals.moveAll:ownership',
  caseId: 'actuals.moveAll:ownership',
  createControl: () => createFaultControl('actuals.moveAll:ownership'),
  mutate(source: MemorySource, control) {
    return withStores(source, {
      actuals: replaceMethod(source.stores.actuals, 'moveAll', (moveAll) => {
        return async (fromWorkItemId, toWorkItemId, stamp) => {
          if (!control.reach('actuals.moveAll:ownership')) {
            return moveAll(fromWorkItemId, toWorkItemId, stamp);
          }
          const actuals = await source.stores.actuals.listByWorkPackage(
            DETERMINISTIC_SEED.workPackageIds[0],
          );
          for (const actual of actuals.filter(({ workItemId }) => workItemId === fromWorkItemId)) {
            await source.stores.actuals.set({ ...actual, workItemId: toWorkItemId }, stamp);
          }
        };
      }),
    });
  },
});

const actualUnknownStepFault = defineFault({
  id: 'break:actuals.set:unknown_step',
  caseId: 'actuals.set:unknown_step',
  createControl: () => createFaultControl('actuals.set:unknown_step'),
  mutate(source: MemorySource, control) {
    return withStores(source, {
      actuals: replaceMethod(source.stores.actuals, 'set', (set) => {
        return (actual, stamp) => {
          if (actual.stepId === 'no-such-step' && control.reach('actuals.set:unknown_step'))
            return Promise.resolve('written');
          return set(actual, stamp);
        };
      }),
    });
  },
});

const measureSetPairIdentityFault = defineFault({
  id: 'break:measures.set:metric-key:measure-set-pair-identity',
  caseId: 'measures.set:metric-key',
  createControl: () => createFaultControl('measures.set:metric-key'),
  mutate(source: MemorySource, control) {
    return withStores(source, {
      measures: replaceMethod(source.stores.measures, 'set', (set) => {
        return async (measure, stamp) => {
          if (measure.value === 21 && control.reach('measures.set:metric-key')) {
            await source.stores.measures.remove(
              measure.workItemId,
              measure.stepId,
              'hours_actual',
              stamp,
            );
            await source.stores.measures.remove(
              measure.workItemId,
              measure.stepId,
              'token_estimate',
              stamp,
            );
          }
          return set(measure, stamp);
        };
      }),
    });
  },
});

const measureSetRecordedAtFault = defineFault({
  id: 'break:measures.set:metric-key:measure-set-recorded-at',
  caseId: 'measures.set:metric-key',
  createControl: () => createFaultControl('measures.set:metric-key:recorded-at'),
  mutate(source: MemorySource, control) {
    return withStores(source, {
      measures: replaceMethod(source.stores.measures, 'set', (set) => {
        return (measure, stamp) =>
          set(
            measure.value === 21 && control.reach('measures.set:metric-key:recorded-at')
              ? { ...measure, recordedAt: 102 }
              : measure,
            stamp,
          );
      }),
    });
  },
});

const measureRemovePairIdentityFault = defineFault({
  id: 'break:measures.remove:metric-key',
  caseId: 'measures.remove:metric-key',
  createControl: () => createFaultControl('measures.remove:metric-key'),
  mutate(source: MemorySource, control) {
    return withStores(source, {
      measures: replaceMethod(source.stores.measures, 'remove', (remove) => {
        return async (workItemId, stepId, metric, stamp) => {
          await remove(workItemId, stepId, metric, stamp);
          if (!control.reach('measures.remove:metric-key')) return;
          await remove(workItemId, stepId, 'hours_actual', stamp);
          await remove(workItemId, stepId, 'token_estimate', stamp);
        };
      }),
    });
  },
});

const measureMoveOneMetricFault = defineFault({
  id: 'break:measures.moveAll:all-metrics:measure-move-one-metric',
  caseId: 'measures.moveAll:all-metrics',
  createControl: () => createFaultControl('measures.moveAll:all-metrics'),
  mutate(source: MemorySource, control) {
    return withStores(source, {
      measures: replaceMethod(source.stores.measures, 'moveAll', (moveAll) => {
        return async (fromWorkItemId, toWorkItemId, stamp) => {
          if (!control.reach('measures.moveAll:all-metrics')) {
            return moveAll(fromWorkItemId, toWorkItemId, stamp);
          }
          const measures = await source.stores.measures.listByWorkPackage(
            DETERMINISTIC_SEED.workPackageIds[0],
          );
          for (const measure of measures.filter(
            ({ workItemId, metric }) =>
              workItemId === fromWorkItemId && metric === 'token_estimate',
          )) {
            await source.stores.measures.set({ ...measure, workItemId: toWorkItemId }, stamp);
            await source.stores.measures.remove(
              fromWorkItemId,
              measure.stepId,
              measure.metric,
              stamp,
            );
          }
        };
      }),
    });
  },
});

const measureMoveRecordedAtFault = defineFault({
  id: 'break:measures.moveAll:all-metrics:measure-move-recorded-at',
  caseId: 'measures.moveAll:all-metrics',
  createControl: () => createFaultControl('measures.moveAll:all-metrics:recorded-at'),
  mutate(source: MemorySource, control) {
    return withStores(source, {
      measures: replaceMethod(source.stores.measures, 'moveAll', (moveAll) => {
        return async (fromWorkItemId, toWorkItemId, stamp) => {
          await moveAll(fromWorkItemId, toWorkItemId, stamp);
          if (!control.reach('measures.moveAll:all-metrics:recorded-at')) return;
          await source.stores.measures.set(
            {
              workItemId: toWorkItemId,
              stepId: DETERMINISTIC_SEED.stepIds[0][0],
              metric: 'token_actual',
              value: 11,
              recordedAt: 999,
            },
            stamp,
          );
        };
      }),
    });
  },
});

const measureUnknownStepFault = defineFault({
  id: 'break:measures.set:unknown_step',
  caseId: 'measures.set:unknown_step',
  createControl: () => createFaultControl('measures.set:unknown_step'),
  mutate(source: MemorySource, control) {
    return withStores(source, {
      measures: replaceMethod(source.stores.measures, 'set', (set) => {
        return (measure, stamp) => {
          if (measure.stepId === 'no-such-step' && control.reach('measures.set:unknown_step'))
            return Promise.resolve('written');
          return set(measure, stamp);
        };
      }),
    });
  },
});

const progressReplaceFault = defineFault({
  id: 'break:progress.set:replace',
  caseId: 'progress.set:replace',
  createControl: () => createFaultControl('progress.set:replace'),
  mutate(source: MemorySource, control) {
    return withStores(source, {
      progress: replaceMethod(source.stores.progress, 'set', (set) => {
        return (progress, stamp) =>
          set(
            progress.statedAt === 201 && control.reach('progress.set:replace')
              ? { ...progress, state: 'in_progress', statedAt: 101 }
              : progress,
            stamp,
          );
      }),
    });
  },
});

const progressNotStartedSurrogateFault = defineFault({
  id: 'break:progress.remove:absence',
  caseId: 'progress.remove:absence',
  createControl: () => createFaultControl('progress.remove:absence'),
  mutate(source: MemorySource, control) {
    return withStores(source, {
      progress: replaceMethod(source.stores.progress, 'remove', (remove) => {
        return async (workItemId, stepId, stamp) => {
          await remove(workItemId, stepId, stamp);
          if (!control.reach('progress.remove:absence')) return;
          // Test boundary: the fault must cross the precise port with the
          // invalid stored value that production types deliberately exclude.
          const surrogate = {
            workItemId,
            stepId,
            state: 'not_started',
            statedAt: 201,
          } as unknown as StoredProgress;
          await source.stores.progress.set(surrogate, stamp);
        };
      }),
    });
  },
});

const progressMoveOwnershipFault = defineFault({
  id: 'break:progress.moveAll:ownership',
  caseId: 'progress.moveAll:ownership',
  createControl: () => createFaultControl('progress.moveAll:ownership'),
  mutate(source: MemorySource, control) {
    return withStores(source, {
      progress: replaceMethod(source.stores.progress, 'moveAll', (moveAll) => {
        return async (fromWorkItemId, toWorkItemId, stamp) => {
          if (!control.reach('progress.moveAll:ownership')) {
            return moveAll(fromWorkItemId, toWorkItemId, stamp);
          }
          const rows = await source.stores.progress.listByWorkPackage(
            DETERMINISTIC_SEED.workPackageIds[0],
          );
          for (const progress of rows.filter(({ workItemId }) => workItemId === fromWorkItemId)) {
            await source.stores.progress.set({ ...progress, workItemId: toWorkItemId }, stamp);
          }
        };
      }),
    });
  },
});

const progressUnknownStepFault = defineFault({
  id: 'break:progress.set:unknown_step',
  caseId: 'progress.set:unknown_step',
  createControl: () => createFaultControl('progress.set:unknown_step'),
  mutate(source: MemorySource, control) {
    return withStores(source, {
      progress: replaceMethod(source.stores.progress, 'set', (set) => {
        return (progress, stamp) => {
          if (progress.stepId === 'no-such-step' && control.reach('progress.set:unknown_step'))
            return Promise.resolve('written');
          return set(progress, stamp);
        };
      }),
    });
  },
});

const dependencyIdFault = defineFault({
  id: 'break:dependencies.add:idempotent-pair:dependency-id',
  caseId: 'dependencies.add:idempotent-pair',
  createControl: () => createFaultControl('dependencies.add:idempotent-pair:edge-id'),
  mutate(source: MemorySource, control) {
    let setupAdds = 0;
    return withStores(source, {
      dependencies: replaceMethod(source.stores.dependencies, 'add', (add) => {
        return async (dependency, stamp) => {
          if (dependency.id !== 'dependency-idempotent-second-id') {
            setupAdds += 1;
            if (control.reached()) throw new Error('dependency ID fault reached during setup');
            return add(dependency, stamp);
          }
          if (setupAdds !== 3)
            throw new Error(`dependency ID fault saw ${String(setupAdds)} setup adds`);
          control.reach('dependencies.add:idempotent-pair:edge-id');
          source.storeDependencyById(dependency);
          const storedPair = (
            await source.stores.dependencies.listByWorkPackage(dependency.workPackageId)
          )
            .filter(
              (edge) =>
                edge.predecessorId === dependency.predecessorId &&
                edge.successorId === dependency.successorId,
            )
            .toSorted((left, right) => left.id.localeCompare(right.id));
          // Proof: disabling the source-owned ID insert left only the complete
          // original edge here; the focused proof then rejected the missing
          // second-ID record before it could claim the shared extra-edge diff.
          expect(storedPair).toEqual([
            { ...dependency, id: 'dependency-idempotent-original' },
            dependency,
          ]);
        };
      }),
    });
  },
});

const dependencyInputMutationFault = defineFault({
  id: 'break:dependencies.add:idempotent-pair:dependency-input-mutation',
  caseId: 'dependencies.add:idempotent-pair',
  createControl: () => createFaultControl('dependencies.add:idempotent-pair:input-id'),
  mutate(source: MemorySource, control) {
    return withStores(source, {
      dependencies: replaceMethod(source.stores.dependencies, 'add', (add) => {
        return (dependency, stamp) => {
          if (dependency.id === 'dependency-idempotent-original') {
            control.reach('dependencies.add:idempotent-pair:input-id');
            dependency.id = 'dependency-idempotent-mutated';
          }
          return add(dependency, stamp);
        };
      }),
    });
  },
});

const directoryAssignmentsOfSubsetFault = defineFault({
  id: 'break:directory.assign:scope-replace-clear:directory-assignments-of-subset',
  caseId: 'directory.assign:scope-replace-clear',
  createControl: () => createFaultControl('directory.assign:scope-replace-clear:subset'),
  mutate(source: MemorySource, control) {
    return withStores(source, {
      directory: replaceMethod(source.stores.directory, 'assignmentsOf', (assignmentsOf) => {
        return (workItemIds) => {
          const requested = DETERMINISTIC_SEED.workItemIds[0];
          if (
            workItemIds.length !== requested.length ||
            !requested.every((id, index) => workItemIds[index] === id)
          ) {
            return assignmentsOf(workItemIds);
          }
          control.reach('directory.assign:scope-replace-clear:subset');
          // Proof: forwarding only workItemIds made this focused fault
          // assertion-passed; this real reader call ignores the strict subset.
          return assignmentsOf([...workItemIds, DETERMINISTIC_SEED.workItemIds[1][0]]);
        };
      }),
    });
  },
});

const directoryAssignmentScopeFault = defineFault({
  id: 'break:directory.assign:scope-replace-clear:directory-assignment-scope',
  caseId: 'directory.assign:scope-replace-clear',
  createControl: () => createFaultControl('directory.assign:scope-replace-clear:pair-scope'),
  mutate(source: MemorySource, control) {
    return withStores(source, {
      directory: replaceMethod(source.stores.directory, 'assign', (assign) => {
        return async (workItemId, stepId, personId, stamp) => {
          if (
            workItemId !== DETERMINISTIC_SEED.workItemIds[0][0] ||
            stepId !== DETERMINISTIC_SEED.stepIds[0][0] ||
            personId !== DETERMINISTIC_SEED.personIds[1]
          ) {
            return assign(workItemId, stepId, personId, stamp);
          }
          control.reach('directory.assign:scope-replace-clear:pair-scope');
          // Proof: omitting this real collateral clear changed the fault result
          // from observed to assertion-passed in the focused proof.
          await source.stores.directory.assign(
            DETERMINISTIC_SEED.workItemIds[0][1],
            stepId,
            null,
            stamp,
          );
          return assign(workItemId, stepId, personId, stamp);
        };
      }),
    });
  },
});

const directoryTeamAtomicityFault = defineFault({
  id: 'break:directory.patchTeam:atomic-refusal',
  caseId: 'directory.patchTeam:atomic-refusal',
  createControl: () => createFaultControl('directory.patchTeam:atomic-refusal:early-rename'),
  mutate(source: MemorySource, control) {
    return withStores(source, {
      directory: replaceMethod(source.stores.directory, 'patchTeam', (patchTeam) => {
        return async (teamId, patch, stamp) => {
          if (
            teamId !== DETERMINISTIC_SEED.teamIds[0] ||
            patch.name !== 'Directory escaped' ||
            patch.serviceIds?.[0] !== 'directory-unknown-service'
          ) {
            return patchTeam(teamId, patch, stamp);
          }
          expect(await patchTeam(teamId, { name: patch.name }, stamp)).toEqual({
            ok: true,
            team: {
              id: teamId,
              name: 'Directory escaped',
              serviceIds: [DETERMINISTIC_SEED.serviceIds[0]],
            },
            workPackageIds: [],
          });
          // Proof: omitting this real early rename made this public snapshot
          // receive Directory original where Directory escaped was expected.
          expect(
            (await source.stores.directory.listTeams())
              .map((team) => ({ ...team, serviceIds: team.serviceIds.toSorted() }))
              .toSorted((left, right) => left.id.localeCompare(right.id)),
          ).toEqual([
            {
              id: DETERMINISTIC_SEED.teamIds[0],
              name: 'Directory escaped',
              serviceIds: [DETERMINISTIC_SEED.serviceIds[0]],
            },
            {
              id: DETERMINISTIC_SEED.teamIds[1],
              name: 'Team 2',
              serviceIds: ['directory-service-sentinel'],
            },
          ]);
          control.reach('directory.patchTeam:atomic-refusal:early-rename');
          return patchTeam(teamId, patch, stamp);
        };
      }),
    });
  },
});

const dependencyPairPredicateFault = defineFault({
  id: 'break:dependencies.remove:pair',
  caseId: 'dependencies.remove:pair',
  createControl: () => createFaultControl('dependencies.remove:pair:successor-predicate'),
  mutate(source: MemorySource, control) {
    return withStores(source, {
      dependencies: replaceMethod(source.stores.dependencies, 'remove', (remove) => {
        return async (predecessorId, successorId, stamp) => {
          if (!control.reach('dependencies.remove:pair:successor-predicate')) {
            return remove(predecessorId, successorId, stamp);
          }
          const edges = (
            await Promise.all(
              DETERMINISTIC_SEED.workPackageIds.map((workPackageId) =>
                source.stores.dependencies.listByWorkPackage(workPackageId),
              ),
            )
          ).flat();
          for (const edge of edges.filter((edge) => edge.predecessorId === predecessorId)) {
            await remove(edge.predecessorId, edge.successorId, stamp);
          }
        };
      }),
    });
  },
});

const dependencyOutgoingOnlyFault = defineFault({
  id: 'break:dependencies.removeAllFor:touching-set:dependency-outgoing-only',
  caseId: 'dependencies.removeAllFor:touching-set',
  createControl: () => createFaultControl('dependencies.removeAllFor:touching-set:outgoing-only'),
  mutate(source: MemorySource, control) {
    return withStores(source, {
      dependencies: replaceMethod(source.stores.dependencies, 'removeAllFor', (removeAllFor) => {
        return async (workItemIds, stamp) => {
          if (!control.reach('dependencies.removeAllFor:touching-set:outgoing-only')) {
            return removeAllFor(workItemIds, stamp);
          }
          const doomed = new Set(workItemIds);
          const edges = await source.stores.dependencies.listByWorkPackage(
            DETERMINISTIC_SEED.workPackageIds[0],
          );
          for (const edge of edges.filter((edge) => doomed.has(edge.predecessorId))) {
            await source.stores.dependencies.remove(edge.predecessorId, edge.successorId, stamp);
          }
        };
      }),
    });
  },
});

const dependencyIncompleteSetFault = defineFault({
  id: 'break:dependencies.removeAllFor:touching-set:dependency-incomplete-set',
  caseId: 'dependencies.removeAllFor:touching-set',
  createControl: () => createFaultControl('dependencies.removeAllFor:touching-set:first-only'),
  mutate(source: MemorySource, control) {
    return withStores(source, {
      dependencies: replaceMethod(source.stores.dependencies, 'removeAllFor', (removeAllFor) => {
        return (workItemIds, stamp) =>
          removeAllFor(
            control.reach('dependencies.removeAllFor:touching-set:first-only')
              ? workItemIds.slice(0, 1)
              : workItemIds,
            stamp,
          );
      }),
    });
  },
});

const eventRetainedMaximumFault = defineFault({
  id: 'break:eventLog.pruneBeyond:empty-sequence',
  caseId: 'eventLog.pruneBeyond:empty-sequence',
  createControl: () => createFaultControl('eventLog.pruneBeyond:empty-sequence:next-record'),
  mutate(source: MemorySource, control) {
    let didPruneToEmpty = false;
    const eventLog = replaceMethod(source.stores.eventLog, 'pruneBeyond', (pruneBeyond) => {
      return async (maximum) => {
        const removed = await pruneBeyond(maximum);
        if (control.isArmed() && maximum === 0) didPruneToEmpty = true;
        return removed;
      };
    });
    return withStores(source, {
      eventLog: replaceMethod(eventLog, 'recordEvent', (recordEvent) => {
        return async (subscription, message, createdAt) => {
          if (!didPruneToEmpty) return recordEvent(subscription, message, createdAt);
          source.deriveNextEventSeqFromRetained(subscription);
          const recorded = await recordEvent(subscription, message, createdAt);
          control.reach('eventLog.pruneBeyond:empty-sequence:next-record');
          const retained = await source.stores.eventLog.rangeSince(subscription, -1);
          const latest = await source.stores.eventLog.latestSeq(subscription);
          if (
            retained.length !== 1 ||
            retained[0]?.seq !== recorded.seq ||
            latest !== recorded.seq
          ) {
            throw new Error('retained-MAX fault did not persist its returned sequence');
          }
          return recorded;
        };
      }),
    });
  },
});

function task52JournalEntry(
  id: 'flip-target' | 'flip-peer' | 'flip-other-work-package',
  undone: boolean,
  expectedRevision?: number,
  fromRevision?: number,
): JournalEntry {
  const isTarget = id === 'flip-target';
  const isPeer = id === 'flip-peer';
  const createdAt = isTarget ? 101 : isPeer ? 102 : 103;
  const workPackageId = id === 'flip-other-work-package' ? 'work-package-b' : 'work-package-a';
  const userId = id === 'flip-other-work-package' ? 'owner-b' : 'owner-a';
  const revisionKey = isTarget ? 'work-a-one' : isPeer ? 'work-a-two' : id;
  return {
    id,
    workPackageId,
    userId,
    personId: null,
    seq: isPeer ? 2 : 1,
    kind: 'rename',
    payload: { label: `Rename ${id}`, forward: { type: 'rename', name: `After ${id}` } },
    inverse: { type: 'rename', name: `Before ${id}` },
    preconditions: {
      expected: { [revisionKey]: expectedRevision ?? createdAt },
      from: { [revisionKey]: fromRevision ?? createdAt - 1 },
    },
    undone,
    createdAt,
  };
}

function task52FlipHistory(): [PlanEvent[], PlanEvent[]] {
  const expectedEvent = (
    id: 'flip-target' | 'flip-peer' | 'flip-other-work-package',
    createdAt: number,
  ): PlanEvent => ({
    id: `event-${id}`,
    workPackageId: id === 'flip-other-work-package' ? 'work-package-b' : 'work-package-a',
    userId: id === 'flip-other-work-package' ? 'owner-b' : 'owner-a',
    kind: 'rename',
    label: `Rename ${id}`,
    workItemId: `${id}-work`,
    stepId: null,
    before: { type: 'rename', name: `Before ${id}` },
    after: { type: 'rename', name: `After ${id}` },
    createdAt,
  });
  return [
    [expectedEvent('flip-peer', 102), expectedEvent('flip-target', 101)],
    [expectedEvent('flip-other-work-package', 103)],
  ];
}

async function readTask52FlipState(source: MemorySource) {
  return {
    entries: await Promise.all([
      source.journal.entriesFor({
        workPackageId: 'work-package-a',
        userId: 'owner-a',
        personId: null,
      }),
      source.journal.entriesFor({
        workPackageId: 'work-package-b',
        userId: 'owner-b',
        personId: null,
      }),
    ]),
    states: await Promise.all([
      source.journal.stateOf({
        workPackageId: 'work-package-a',
        userId: 'owner-a',
        personId: null,
      }),
      source.journal.stateOf({
        workPackageId: 'work-package-b',
        userId: 'owner-b',
        personId: null,
      }),
    ]),
    history: await Promise.all([
      source.stores.planEvents.listFor('work-package-a', {}),
      source.stores.planEvents.listFor('work-package-b', {}),
    ]),
  };
}

const journalRetainedPreconditionsFault = defineFault({
  id: 'break:journal.flip:preconditions:journal-retained-preconditions',
  caseId: 'journal.flip:preconditions',
  createControl: () => createFaultControl('journal.flip:preconditions:retain-old'),
  mutate(source: MemorySource, control) {
    return {
      ...source,
      journal: replaceMethod(source.journal, 'flip', (flip) => {
        return async (stack, id, undone, preconditions) => {
          if (!control.isArmed() || id !== 'flip-target')
            return flip(stack, id, undone, preconditions);
          // Proof: forwarding the supplied preconditions changed all four focused
          // memory fault outcomes from `observed` to `assertion-passed`.
          await flip(
            stack,
            id,
            undone,
            structuredClone({ expected: { 'work-a-one': 11 }, from: { 'work-a-one': 10 } }),
          );
          expect(await readTask52FlipState(source)).toEqual({
            entries: [
              [
                task52JournalEntry('flip-target', true, 11, 10),
                task52JournalEntry('flip-peer', false, 12, 11),
              ],
              [task52JournalEntry('flip-other-work-package', false)],
            ],
            states: [
              { undoable: true, redoable: true },
              { undoable: true, redoable: false },
            ],
            history: task52FlipHistory(),
          });
          control.reach('journal.flip:preconditions:retain-old');
        };
      }),
    };
  },
});

/** The stack `flip-target` sits on in `journal.flip:preconditions`. */
const FLIP_TARGET_STACK = {
  workPackageId: DETERMINISTIC_SEED.workPackageIds[0],
  userId: DETERMINISTIC_SEED.ownerIds[0],
  personId: null,
};

const journalRestampFlipsFault = defineFault({
  id: 'break:journal.flip:preconditions:journal-restamp-flips',
  caseId: 'journal.flip:preconditions',
  createControl: () => createFaultControl('journal.flip:preconditions:restamp-flips'),
  mutate(source: MemorySource, control) {
    const flip = source.journal.flip.bind(source.journal);
    return {
      ...source,
      journal: replaceMethod(source.journal, 'restamp', (restamp) => {
        return async (id, preconditions) => {
          if (!control.isArmed() || id !== 'flip-target') return restamp(id, preconditions);
          // Proof: delegating to restamp preserved `undone: true` and changed the
          // four-fault reversal to four `assertion-passed` outcomes.
          await flip(FLIP_TARGET_STACK, id, false, structuredClone(preconditions));
          // Proof: removing this complete-effect guard changed the no-op
          // restamp negative from `phase-failed` to `observed`.
          expect(await readTask52FlipState(source)).toEqual({
            entries: [
              [
                task52JournalEntry('flip-target', false, 31, 11),
                task52JournalEntry('flip-peer', false, 12, 11),
              ],
              [task52JournalEntry('flip-other-work-package', false)],
            ],
            states: [
              { undoable: true, redoable: false },
              { undoable: true, redoable: false },
            ],
            history: task52FlipHistory(),
          });
          control.reach('journal.flip:preconditions:restamp-flips');
        };
      }),
    };
  },
});

function task52PlanEvent(
  id: string,
  workPackageId: 'work-package-a' | 'work-package-b',
  userId: 'owner-a' | 'owner-b',
  workItemId: string | null,
  kind: string,
  createdAt: number,
): PlanEvent {
  return {
    id: `history-${workPackageId === 'work-package-a' ? 'a' : 'b'}-${id}`,
    workPackageId,
    userId,
    kind,
    label: `History history-${workPackageId === 'work-package-a' ? 'a' : 'b'}-${id}`,
    workItemId,
    stepId: null,
    before: { type: `undo_${kind}`, workItemId },
    after: { type: kind, workItemId },
    createdAt,
  };
}

function task52PlanEvents(): [PlanEvent[], PlanEvent[]] {
  return [
    [
      task52PlanEvent('101-wide', 'work-package-a', 'owner-a', null, 'freeze', 101),
      task52PlanEvent('100-z', 'work-package-a', 'owner-a', 'work-a-one', 'clear_estimate', 100),
      task52PlanEvent('100-m', 'work-package-a', 'owner-a', 'work-a-one', 'actual', 100),
      task52PlanEvent('100-a', 'work-package-a', 'owner-a', 'work-a-two', 'rename', 100),
      task52PlanEvent('99', 'work-package-a', 'owner-a', 'work-a-one', 'estimate', 99),
    ],
    [
      task52PlanEvent('101-wide', 'work-package-b', 'owner-b', null, 'freeze', 101),
      task52PlanEvent('100', 'work-package-b', 'owner-b', 'work-b-two', 'rename', 100),
      task52PlanEvent('99', 'work-package-b', 'owner-b', 'work-b-one', 'actual', 99),
    ],
  ];
}

function task52HistoryEntry(
  id: string,
  workPackageId: 'work-package-a' | 'work-package-b',
  userId: 'owner-a' | 'owner-b',
  seq: number,
  workItemId: string | null,
  kind: string,
  createdAt: number,
): JournalEntry {
  const prefix = workPackageId === 'work-package-a' ? 'a' : 'b';
  const journalId = `journal-${prefix}-${id}`;
  const eventId = `history-${prefix}-${id}`;
  return {
    id: journalId,
    workPackageId,
    userId,
    personId: null,
    seq,
    kind,
    payload: { label: `History ${eventId}`, forward: { type: kind, workItemId } },
    inverse: { type: `undo_${kind}`, workItemId },
    preconditions: { expected: { [journalId]: createdAt }, from: {} },
    undone: false,
    createdAt,
  };
}

function task52HistoryJournals(): [JournalEntry[], JournalEntry[]] {
  return [
    [
      task52HistoryEntry('99', 'work-package-a', 'owner-a', 1, 'work-a-one', 'estimate', 99),
      task52HistoryEntry(
        '100-z',
        'work-package-a',
        'owner-a',
        2,
        'work-a-one',
        'clear_estimate',
        100,
      ),
      task52HistoryEntry('100-a', 'work-package-a', 'owner-a', 3, 'work-a-two', 'rename', 100),
      task52HistoryEntry('100-m', 'work-package-a', 'owner-a', 4, 'work-a-one', 'actual', 100),
      task52HistoryEntry('101-wide', 'work-package-a', 'owner-a', 5, null, 'freeze', 101),
    ],
    [
      task52HistoryEntry('99', 'work-package-b', 'owner-b', 1, 'work-b-one', 'actual', 99),
      task52HistoryEntry('100', 'work-package-b', 'owner-b', 2, 'work-b-two', 'rename', 100),
      task52HistoryEntry('101-wide', 'work-package-b', 'owner-b', 3, null, 'freeze', 101),
    ],
  ];
}

async function readTask52HistoryState(source: MemorySource) {
  return {
    workPackageAEvents: await source.stores.planEvents.listFor('work-package-a', {}),
    workPackageBEvents: await source.stores.planEvents.listFor('work-package-b', {}),
    journals: await Promise.all([
      source.journal.entriesFor({
        workPackageId: 'work-package-a',
        userId: 'owner-a',
        personId: null,
      }),
      source.journal.entriesFor({
        workPackageId: 'work-package-b',
        userId: 'owner-b',
        personId: null,
      }),
    ]),
  };
}

const planEventsIgnoreItemFilterFault = defineFault({
  id: 'break:planEvents.listFor:filters-order',
  caseId: 'planEvents.listFor:filters-order',
  createControl: () => createFaultControl('planEvents.listFor:filters-order:ignore-item'),
  mutate(source: MemorySource, control) {
    return withStores(source, {
      planEvents: replaceMethod(source.stores.planEvents, 'listFor', (listFor) => {
        return async (workPackageId, filter) => {
          if (
            !control.isArmed() ||
            workPackageId !== 'work-package-a' ||
            filter.workItemId !== 'work-a-one' ||
            filter.kinds !== undefined
          ) {
            return listFor(workPackageId, filter);
          }
          // Proof: with the shared prerequisite removed, the two incomplete
          // setup negatives still phase-failed here; removing this guard too
          // changed both outcomes to `observed`.
          expect(await readTask52HistoryState(source)).toEqual({
            workPackageAEvents: task52PlanEvents()[0],
            workPackageBEvents: task52PlanEvents()[1],
            journals: task52HistoryJournals(),
          });
          // Proof: forwarding the item filter removed the leaked item-two event
          // and changed the four-fault reversal to `assertion-passed` throughout.
          const leaked = await listFor(workPackageId, {});
          // Proof: removing this complete-result guard changed the partial real
          // listFor negative from `phase-failed` to `observed`.
          expect(leaked).toEqual(task52PlanEvents()[0]);
          control.reach('planEvents.listFor:filters-order:ignore-item');
          return leaked;
        };
      }),
    });
  },
});

const planEventsInclusivePruneFault = defineFault({
  id: 'break:planEvents.pruneOlderThan:strict-cutoff',
  caseId: 'planEvents.pruneOlderThan:strict-cutoff',
  createControl: () => createFaultControl('planEvents.pruneOlderThan:strict-cutoff:inclusive'),
  mutate(source: MemorySource, control) {
    return withStores(source, {
      planEvents: replaceMethod(source.stores.planEvents, 'pruneOlderThan', (pruneOlderThan) => {
        return async (cutoff) => {
          if (!control.isArmed() || cutoff !== 100) return pruneOlderThan(cutoff);
          // Proof: forwarding cutoff 100 retained every cutoff row and changed
          // the four-fault reversal to four `assertion-passed` outcomes.
          const deletedCount = await pruneOlderThan(101);
          const [workPackageAEvents, workPackageBEvents] = task52PlanEvents();
          expect({ deletedCount, ...(await readTask52HistoryState(source)) }).toEqual({
            deletedCount: 6,
            workPackageAEvents: [workPackageAEvents[0]],
            workPackageBEvents: [workPackageBEvents[0]],
            journals: task52HistoryJournals(),
          });
          control.reach('planEvents.pruneOlderThan:strict-cutoff:inclusive');
          return deletedCount;
        };
      }),
    });
  },
});

const journalIndependentHistoryFault = defineFault({
  id: 'break:journal.append:history-atomic:journal-independent-history',
  caseId: 'journal.append:history-atomic',
  createControl: () => createFaultControl('journal.append:history-atomic:independent-history'),
  mutate(source: MemorySource, control) {
    return {
      ...source,
      journal: replaceMethod(source.journal, 'append', (append) => async (entry, event) => {
        // Proof: disabling only this adapter-owned route changed the permanent
        // four-fault result's first kind from `observed` to `assertion-passed`.
        if (!control.isArmed() || entry.id !== 'atomic-target') return append(entry, event);
        await append(entry, event);
        const moved = source.routeJournalEventToIndependent(event.id);
        expect(moved).toEqual(event);
        expect(await source.independentJournalHistoryFor()).toEqual([event]);
        expect(
          await source.journal.entriesFor({
            workPackageId: entry.workPackageId,
            userId: entry.userId,
            personId: null,
          }),
        ).toContainEqual({
          ...entry,
          seq: 2,
          undone: false,
        });
        expect(await source.stores.planEvents.listFor(event.workPackageId, {})).not.toContainEqual(
          event,
        );
        control.reach('journal.append:history-atomic:independent-history');
      }),
    };
  },
});

const journalLateOutsideFault = defineFault({
  id: 'break:journal.append:history-atomic:journal-late-outside',
  caseId: 'journal.append:history-atomic',
  createControl: () => createFaultControl('journal.append:history-atomic:outside-owner'),
  mutate(source: MemorySource, control) {
    return {
      ...source,
      journal: replaceMethod(source.journal, 'append', (append) => async (entry, event) => {
        await append(entry, event);
        if (entry.id !== 'atomic-late-target') return;
        expect(
          await source.journal.entriesFor({
            workPackageId: entry.workPackageId,
            userId: entry.userId,
            personId: null,
          }),
        ).toContainEqual({
          ...entry,
          seq: 3,
          undone: false,
        });
        expect(await source.stores.planEvents.listFor(event.workPackageId, {})).toContainEqual(
          event,
        );
        control.reach('journal.append:history-atomic:outside-owner');
        throw new Error('injected memory journal-history-insert failure outside staged owner');
      }),
    };
  },
});

interface JournalIncompleteProbe {
  attempts: number;
  closeCalls: number;
  entries: JournalEntry[][] | null;
  history: PlanEvent[][] | null;
  independentHistory: PlanEvent[] | null;
}

function commitJournalWithoutLateHistory(
  source: MemorySource,
  probe: JournalIncompleteProbe,
): MemorySource {
  return {
    ...source,
    async close() {
      probe.closeCalls += 1;
      await source.close();
    },
    journal: replaceMethod(source.journal, 'append', (append) => async (entry, event) => {
      await append(entry, event);
      if (entry.id !== 'atomic-late-target') return;
      probe.attempts += 1;
      source.routeJournalEventToIndependent(event.id);
      probe.entries = await Promise.all([
        source.journal.entriesFor({
          workPackageId: DETERMINISTIC_SEED.workPackageIds[0],
          userId: DETERMINISTIC_SEED.ownerIds[0],
          personId: null,
        }),
        source.journal.entriesFor({
          workPackageId: DETERMINISTIC_SEED.workPackageIds[0],
          userId: DETERMINISTIC_SEED.ownerIds[1],
          personId: null,
        }),
        source.journal.entriesFor({
          workPackageId: DETERMINISTIC_SEED.workPackageIds[1],
          userId: DETERMINISTIC_SEED.ownerIds[1],
          personId: null,
        }),
      ]);
      probe.history = await Promise.all(
        DETERMINISTIC_SEED.workPackageIds.map((workPackageId) =>
          source.stores.planEvents.listFor(workPackageId, {}),
        ),
      );
      probe.independentHistory = await source.independentJournalHistoryFor();
    }),
  };
}

function expectedAtomicEntry(
  id: string,
  workPackageId: string,
  userId: string,
  seq: number,
  createdAt: number,
): JournalEntry {
  return {
    id,
    workPackageId,
    userId,
    personId: null,
    seq,
    kind: 'rename',
    payload: { label: `Rename ${id}`, forward: { type: 'rename', name: `After ${id}` } },
    inverse: { type: 'rename', name: `Before ${id}` },
    preconditions: { expected: { [id]: createdAt }, from: { [id]: createdAt - 1 } },
    undone: false,
    createdAt,
  };
}

function expectedAtomicEvent(
  id: string,
  workPackageId: string,
  userId: string,
  createdAt: number,
): PlanEvent {
  return {
    id: `event-${id}`,
    workPackageId,
    userId,
    kind: 'rename',
    label: `Rename ${id}`,
    workItemId: `${id}-work`,
    stepId: null,
    before: { type: 'rename', name: `Before ${id}` },
    after: { type: 'rename', name: `After ${id}` },
    createdAt,
  };
}

const journalCollateralActorFault = defineFault({
  id: 'break:journal.append:history-atomic:journal-collateral-actor',
  caseId: 'journal.append:history-atomic',
  createControl: () => createFaultControl('journal.append:history-atomic:collateral-actor'),
  mutate(source: MemorySource, control) {
    return {
      ...source,
      journal: replaceMethod(source.journal, 'append', (append) => async (entry, event) => {
        await append(entry, event);
        if (entry.id !== 'atomic-target') return;
        await source.journal.discard('atomic-sentinel-b');
        control.reach('journal.append:history-atomic:collateral-actor');
      }),
    };
  },
});

const journalReplacementCorruptionFault = defineFault({
  id: 'break:journal.append:account-redo-depth:journal-replacement-corruption',
  caseId: 'journal.append:account-redo-depth',
  createControl: () => createFaultControl('journal.append:account-redo-depth:replacement-record'),
  mutate(source: MemorySource, control) {
    return {
      ...source,
      journal: replaceMethod(source.journal, 'append', (append) => async (entry, event) => {
        if (entry.id !== 'redo-a-replacement') return append(entry, event);
        await append({ ...entry, inverse: { broken: 'replacement inverse' } }, event);
        control.reach('journal.append:account-redo-depth:replacement-record');
      }),
    };
  },
});

function expectedActorBRedo() {
  return {
    id: 'redo-b',
    workPackageId: DETERMINISTIC_SEED.workPackageIds[0],
    userId: DETERMINISTIC_SEED.ownerIds[1],
    personId: null,
    seq: 1,
    kind: 'rename' as const,
    payload: { label: 'Rename redo-b', forward: { type: 'rename', name: 'After redo-b' } },
    inverse: { type: 'rename', name: 'Before redo-b' },
    preconditions: { expected: { 'redo-b': 900 }, from: { 'redo-b': 899 } },
    undone: true,
    createdAt: 102,
  };
}

const journalBroadRedoFault = defineFault({
  id: 'break:journal.append:account-redo-depth:journal-broad-redo',
  caseId: 'journal.append:account-redo-depth',
  createControl: () => createFaultControl('journal.append:account-redo-depth:all-redo'),
  mutate(source: MemorySource, control) {
    return {
      ...source,
      journal: replaceMethod(source.journal, 'append', (append) => async (entry, event) => {
        await append(entry, event);
        if (entry.id !== 'redo-a-replacement') return;
        expect(
          await source.journal.entriesFor({
            workPackageId: DETERMINISTIC_SEED.workPackageIds[0],
            userId: DETERMINISTIC_SEED.ownerIds[1],
            personId: null,
          }),
        ).toEqual([expectedActorBRedo()]);
        await source.journal.discard('redo-b');
        control.reach('journal.append:account-redo-depth:all-redo');
      }),
    };
  },
});

const journalHistoryPruneFault = defineFault({
  id: 'break:journal.append:account-redo-depth:journal-history-prune',
  caseId: 'journal.append:account-redo-depth',
  createControl: () => createFaultControl('journal.append:account-redo-depth:history-prune'),
  mutate(source: MemorySource, control) {
    return {
      ...source,
      journal: replaceMethod(source.journal, 'append', (append) => async (entry, event) => {
        await append(entry, event);
        if (entry.id !== 'depth-50') return;
        await source.stores.planEvents.pruneOlderThan(350);
        control.reach('journal.append:account-redo-depth:history-prune');
      }),
    };
  },
});

const subtreeDependencyBackingFault = defineFault({
  id: 'break:subtrees.insertSubtree:complete-copy:subtree-dependency-backing',
  caseId: 'subtrees.insertSubtree:complete-copy',
  createControl: () => createFaultControl('subtrees.insertSubtree:complete-copy:dependencies'),
  mutate(source: MemorySource, control) {
    const isolated = inMemoryDependencies();
    return {
      ...source,
      async insertSubtree(copy, stamp) {
        if (!control.isArmed()) return source.insertSubtree(copy, stamp);
        const written = await source.insertSubtree({ ...copy, dependencies: [] }, stamp);
        if (written !== 'written') return written;
        for (const dependency of copy.dependencies)
          await isolated.add(structuredClone(dependency), stamp);
        expect(await isolated.listByWorkPackage(DETERMINISTIC_SEED.workPackageIds[0])).toEqual([
          ...copy.dependencies,
        ]);
        // Proof: removing only this complete-state prerequisite changed the
        // successful-incomplete dependency proof from phase-failed to observed.
        assertCompleteStateAlternative(
          await readSubtreePublicState(readersOf(source), DETERMINISTIC_SEED.workPackageIds[0]),
          DETERMINISTIC_SEED,
          [{ dependencyIds: copy.dependencies.map(({ id }) => id) }, {}],
        );
        control.reach('subtrees.insertSubtree:complete-copy:dependencies');
        return written;
      },
    };
  },
});

const subtreeRemovedMeasureFault = defineFault({
  id: 'break:subtrees.insertSubtree:complete-copy:subtree-removed-measure',
  caseId: 'subtrees.insertSubtree:complete-copy',
  createControl: () => createFaultControl('subtrees.insertSubtree:complete-copy:removed-measure'),
  mutate(source: MemorySource, control) {
    return {
      ...source,
      async insertSubtree(copy, stamp) {
        if (!control.isArmed()) return source.insertSubtree(copy, stamp);
        const metrics = ['token_estimate', 'token_actual', 'hours_actual'] as const;
        const pairWide = copy.removedMeasures.flatMap(({ workItemId, stepId }) =>
          metrics.map((metric) => ({
            workItemId,
            stepId,
            metric,
          })),
        );
        const written = await source.insertSubtree({ ...copy, removedMeasures: pairWide }, stamp);
        if (written !== 'written') return written;
        const [firstItemId, removalItemId] = DETERMINISTIC_SEED.workItemIds[0];
        const [devStepId, qaStepId] = DETERMINISTIC_SEED.stepIds[0];
        // Proof: removing only this complete-state prerequisite changed the
        // successful-incomplete measure proof from phase-failed to observed.
        assertCompleteStateAlternative(
          await readSubtreePublicState(readersOf(source), DETERMINISTIC_SEED.workPackageIds[0]),
          DETERMINISTIC_SEED,
          [
            {
              measureKeys: [
                `${removalItemId}\u0000${devStepId}\u0000token_actual`,
                `${removalItemId}\u0000${devStepId}\u0000hours_actual`,
                `${firstItemId}\u0000${qaStepId}\u0000token_estimate`,
              ],
            },
            {},
          ],
        );
        control.reach('subtrees.insertSubtree:complete-copy:removed-measure');
        return written;
      },
    };
  },
});

const subtreeRollbackFault = defineFault({
  id: 'break:subtrees.insertSubtree:late-failure',
  caseId: 'subtrees.insertSubtree:late-failure',
  createControl: () => createFaultControl('subtrees.insertSubtree:late-failure:unstaged'),
  mutate(source: MemorySource, control) {
    return {
      ...source,
      async insertSubtree(copy, stamp) {
        if (!control.isArmed()) return source.insertSubtree(copy, stamp);
        // The actual public method now owns its own clone. Swapping from the
        // outer UoW to that public port alone no longer removes staging.
        // Omit precisely its native MemoryState.clone dependency for this
        // bounded invocation; no reconstructed legacy writer is involved.
        const stages: MemoryState[] = [];
        const cloning = spyOn(MemoryState.prototype, 'clone').mockImplementation(function (
          this: MemoryState,
        ): MemoryState {
          if (stages.length !== 0)
            throw new Error('subtree clone omission reached more than one stage');
          stages.push(this);
          return this;
        });
        let settled: { ok: true; value: SubtreeWriteOutcome } | { ok: false; cause: unknown };
        try {
          settled = { ok: true, value: await source.stores.subtrees.insertSubtree(copy, stamp) };
        } catch (cause: unknown) {
          settled = { ok: false, cause };
        }
        try {
          cloning.mockRestore();
        } catch (cleanup: unknown) {
          if (!settled.ok)
            throw new AggregateError(
              [settled.cause, cleanup],
              'subtree clone fault and spy restoration failed',
              { cause: cleanup },
            );
          throw cleanup;
        }
        if (stages.length !== 1) {
          const missing = new Error(
            'subtree clone omission did not reach the actual staging dependency',
          );
          if (!settled.ok)
            throw new AggregateError(
              [settled.cause, missing],
              'subtree clone fault lacked its staging dependency',
              { cause: missing },
            );
          throw missing;
        }
        if (!settled.ok) throw settled.cause;
        return settled.value;
      },
    };
  },
});

type SavedPlanWriteFaultId =
  | 'break:savedPlans.write:bytes-and-bodies:utf8-length'
  | 'break:savedPlans.write:bytes-and-bodies:header-only'
  | 'break:savedPlans.write:bytes-and-bodies:altered-body'
  | 'break:savedPlans.write:bytes-and-bodies:altered-hash';

function savedPlanWriteFault<const Id extends SavedPlanWriteFaultId>(
  id: Id,
  phase: string,
  corrupt: (source: MemorySource) => void,
  verify: (source: MemorySource) => Promise<void>,
) {
  return defineFault<MemorySource, Id, string, ReturnType<typeof createFaultControl<string>>>({
    id,
    // The closed local ID union maps every member to this one manifest case.
    caseId: 'savedPlans.write:bytes-and-bodies' as FaultCase<Id>,
    createControl: () => createFaultControl(phase),
    mutate(source: MemorySource, control) {
      return withSavedPlans(
        source,
        replaceSavedPlanWrite(
          source.history.savedPlans,
          (write) =>
            async <Refusal>(
              plan: SavedPlanWrite,
              check: SavedPlanCheck<Refusal>,
            ): Promise<SavedPlanWriteOutcome<Refusal>> => {
              const outcome = await write(plan, check);
              if (plan.id !== 'saved-present' || outcome.outcome !== 'written') return outcome;
              expect(await source.history.savedPlans.readOf(plan.id)).toEqual(
                expectedTask61Present(),
              );
              corrupt(source);
              await verify(source);
              control.reach(phase);
              return outcome;
            },
        ),
      );
    },
  });
}

function expectedTask61Present(): StoredSavedPlan {
  return {
    stepIdentity: { kind: 'catalogue', aliases: [] },
    header: {
      id: 'saved-present',
      workPackageId: 'work-package-a',
      name: 'Present plan',
      createdBy: 'Ada Display',
      createdById: 'owner-b',
      createdAt: 301,
      inputSchemaVersion: 7,
      inputBytes: 6,
      inputSha256: 'input-hash-present',
      scheduleSchemaVersion: 9,
      scheduleBytes: 2,
      scheduleSha256: 'schedule-hash-present',
      scheduleInputSha256: 'input-hash-present',
      schedulerAlgorithmId: 'scheduler-present',
      scheduleAbsentReason: null,
    },
    bodies: { input: 'A🔦B', schedule: 'é' },
  };
}

function expectedTask61Touch(
  id: string,
  workPackageId: string,
  name: string,
  createdBy: string,
  createdById: string | null,
  createdAt: number,
  schema: number,
  bytes: string,
  inputBytes: number,
  hash: string,
): StoredSavedPlan {
  return {
    stepIdentity: { kind: 'catalogue', aliases: [] },
    header: {
      id,
      workPackageId,
      name,
      createdBy,
      createdById,
      createdAt,
      inputSchemaVersion: schema,
      inputBytes,
      inputSha256: hash,
      scheduleSchemaVersion: null,
      scheduleBytes: null,
      scheduleSha256: null,
      scheduleInputSha256: null,
      schedulerAlgorithmId: null,
      scheduleAbsentReason: 'not-requested',
    },
    bodies: { input: bytes, schedule: null },
  };
}

async function assertCompleteTask61UnknownState(source: MemorySource) {
  const target = expectedTask61Touch(
    'touch-target',
    'work-package-a',
    'Renamed target',
    'External author',
    'owner-b',
    401,
    1,
    'target',
    6,
    'hash-target',
  );
  const nullable = expectedTask61Touch(
    'touch-null-creator',
    'work-package-a',
    'Null creator',
    'Deleted account display',
    null,
    402,
    2,
    'nullable',
    8,
    'hash-nullable',
  );
  const peer = expectedTask61Touch(
    'touch-peer',
    'work-package-a',
    'Work package peer',
    'Owner A display',
    'owner-a',
    403,
    3,
    'peer',
    4,
    'hash-peer',
  );
  const other = expectedTask61Touch(
    'touch-other-work-package',
    'work-package-b',
    'Other work package sentinel',
    'Owner A cross-work-package',
    'owner-a',
    404,
    4,
    'sentinel',
    8,
    'hash-sentinel',
  );
  const ids = [
    'touch-target',
    'touch-null-creator',
    'touch-peer',
    'touch-other-work-package',
    'missing-touch-plan',
  ];
  expect(await Promise.all(ids.map((id) => source.history.savedPlans.readOf(id)))).toEqual([
    target,
    nullable,
    peer,
    other,
    null,
  ]);
  expect(
    await Promise.all(
      DETERMINISTIC_SEED.workPackageIds.map((id) => source.history.savedPlans.listOf(id)),
    ),
  ).toEqual([[peer.header, nullable.header, target.header], [other.header]]);
  expect(await Promise.all(ids.map((id) => source.history.savedPlans.principalsOf(id)))).toEqual([
    {
      savedPlanId: 'touch-target',
      workPackageId: 'work-package-a',

      createdById: 'owner-b',
    },
    {
      savedPlanId: 'touch-null-creator',
      workPackageId: 'work-package-a',

      createdById: null,
    },
    {
      savedPlanId: 'touch-peer',
      workPackageId: 'work-package-a',

      createdById: 'owner-a',
    },
    {
      savedPlanId: 'touch-other-work-package',
      workPackageId: 'work-package-b',

      createdById: 'owner-a',
    },
    null,
  ]);
}

const savedPlanUtf8LengthFault = savedPlanWriteFault(
  'break:savedPlans.write:bytes-and-bodies:utf8-length',
  'saved-plan:utf8-length',
  (source) => {
    source.setSavedPlanByteCounts('saved-present', 4, 1);
  },
  async (source) => {
    // Proof: changing the persisted counts to UTF-16 lengths reached this exact
    // prerequisite and the shared case failed with input 6/4 and schedule 2/1.
    const expected = expectedTask61Present();
    expect(await source.history.savedPlans.readOf('saved-present')).toEqual({
      ...expected,
      header: { ...expected.header, inputBytes: 4, scheduleBytes: 1 },
    });
  },
);

const savedPlanHeaderOnlyFault = savedPlanWriteFault(
  'break:savedPlans.write:bytes-and-bodies:header-only',
  'saved-plan:header-only',
  (source) => {
    source.removeSavedPlanBodies('saved-present');
  },
  async (source) => {
    // Proof: deleting both adapter-owned body slots preserved the header and
    // failed the shared complete read with expected multibyte bodies versus null.
    const expected = expectedTask61Present();
    expect(await source.history.savedPlans.readOf('saved-present')).toEqual({
      ...expected,
      bodies: { input: null, schedule: null },
    });
  },
);

const savedPlanAlteredBodyFault = savedPlanWriteFault(
  'break:savedPlans.write:bytes-and-bodies:altered-body',
  'saved-plan:body-bytes',
  (source) => {
    source.replaceSavedPlanInputBody('saved-present', 'A🔦C');
  },
  async (source) => {
    // Proof: changing only the persisted body reached this prerequisite and
    // failed the shared exact-body assertion with A🔦B expected and A🔦C received.
    const expected = expectedTask61Present();
    expect(await source.history.savedPlans.readOf('saved-present')).toEqual({
      ...expected,
      bodies: { input: 'A🔦C', schedule: 'é' },
    });
  },
);

const savedPlanAlteredHashFault = savedPlanWriteFault(
  'break:savedPlans.write:bytes-and-bodies:altered-hash',
  'saved-plan:body-hash',
  (source) => {
    source.replaceSavedPlanScheduleHash('saved-present', 'schedule-hash-altered');
  },
  async (source) => {
    // Proof: changing only the persisted schedule hash reached this prerequisite
    // and failed with schedule-hash-present expected and schedule-hash-altered received.
    const expected = expectedTask61Present();
    expect(await source.history.savedPlans.readOf('saved-present')).toEqual({
      ...expected,
      header: { ...expected.header, scheduleSha256: 'schedule-hash-altered' },
    });
  },
);

const savedPlanPrincipalFault = defineFault({
  id: 'break:savedPlans.touch:principals-scope:principal-identity',
  caseId: 'savedPlans.touch:principals-scope',
  createControl: () => createFaultControl('saved-plan:principals'),
  mutate(source: MemorySource, control) {
    return withSavedPlans(
      source,
      replaceSavedPlanWrite(
        source.history.savedPlans,
        (write) =>
          async <Refusal>(
            plan: SavedPlanWrite,
            check: SavedPlanCheck<Refusal>,
          ): Promise<SavedPlanWriteOutcome<Refusal>> => {
            const outcome = await write(
              plan.id === 'touch-target'
                ? { ...plan, createdById: DETERMINISTIC_SEED.ownerIds[0] }
                : plan,
              check,
            );
            if (plan.id !== 'touch-target' || outcome.outcome !== 'written') return outcome;
            // Proof: conflating the creator with the work package owner reached only after
            // the production writer and principal reader exposed owner-a in both roles.
            expect(await source.history.savedPlans.principalsOf(plan.id)).toEqual({
              savedPlanId: 'touch-target',
              workPackageId: 'work-package-a',

              createdById: 'owner-a',
            });
            expect(await source.history.savedPlans.readOf(plan.id)).toEqual(
              expectedTask61Touch(
                'touch-target',
                'work-package-a',
                'Touch target',
                'External author',
                'owner-a',
                401,
                1,
                'target',
                6,
                'hash-target',
              ),
            );
            control.reach('saved-plan:principals');
            return outcome;
          },
      ),
    );
  },
});

function savedPlanUnknownTouchFault(method: 'renameTo' | 'deleteOf', phase: string) {
  return defineFault({
    id:
      method === 'renameTo'
        ? 'break:savedPlans.touch:principals-scope:unknown-rename'
        : 'break:savedPlans.touch:principals-scope:unknown-delete',
    caseId: 'savedPlans.touch:principals-scope',
    createControl: () => createFaultControl(phase),
    mutate(source: MemorySource, control) {
      const savedPlans =
        method === 'renameTo'
          ? replaceMethod(
              source.history.savedPlans,
              'renameTo',
              (renameTo) => async (savedPlanId, name, touch) => {
                const outcome = await renameTo(savedPlanId, name, touch);
                if (savedPlanId !== 'missing-touch-plan') return outcome;
                // Proof: returning touched only after these production outcomes and
                // readback checks failed the shared unknown rename assertion.
                expect(outcome).toBe('no_such_plan');
                await assertCompleteTask61UnknownState(source);
                control.reach(phase);
                return 'touched';
              },
            )
          : replaceMethod(
              source.history.savedPlans,
              'deleteOf',
              (deleteOf) => async (savedPlanId, touch) => {
                const outcome = await deleteOf(savedPlanId, touch);
                if (savedPlanId !== 'missing-touch-plan') return outcome;
                // Proof: returning touched only after these production outcomes and
                // readback checks failed the shared unknown delete assertion.
                expect(outcome).toBe('no_such_plan');
                await assertCompleteTask61UnknownState(source);
                control.reach(phase);
                return 'touched';
              },
            );
      return withSavedPlans(source, savedPlans);
    },
  });
}

const savedPlanUnknownRenameFault = savedPlanUnknownTouchFault(
  'renameTo',
  'saved-plan:unknown-rename',
);
const savedPlanUnknownDeleteFault = savedPlanUnknownTouchFault(
  'deleteOf',
  'saved-plan:unknown-delete',
);

function expectedTask62Plan(
  id: string,
  name: string,
  createdAt: number,
  input: string,
  inputBytes: number,
  inputSha256: string,
  schedule?: { readonly body: string; readonly bytes: number; readonly sha256: string },
  workPackageId = 'work-package-a',
): StoredSavedPlan {
  return {
    stepIdentity: { kind: 'catalogue', aliases: [] },
    header: {
      id,
      workPackageId,
      name,
      createdBy: 'Quota Writer',
      createdById: 'owner-b',
      createdAt,
      inputSchemaVersion: 11,
      inputBytes,
      inputSha256,
      scheduleSchemaVersion: schedule === undefined ? null : 12,
      scheduleBytes: schedule?.bytes ?? null,
      scheduleSha256: schedule?.sha256 ?? null,
      scheduleInputSha256: schedule === undefined ? null : inputSha256,
      schedulerAlgorithmId: schedule === undefined ? null : 'conformance-scheduler',
      scheduleAbsentReason: schedule === undefined ? 'pending' : null,
    },
    bodies: { input, schedule: schedule?.body ?? null },
  };
}

function task62OtherPlan() {
  return expectedTask62Plan(
    'saved-other-work-package',
    'Other work package sentinel',
    500,
    'é',
    2,
    '4a99557e4033c3539de2eb65472017cad5f9557f7a0625a09f1c3f6e2ba69c4c',
    undefined,
    'work-package-b',
  );
}

async function assertTask62FaultState(source: MemorySource, plans: readonly StoredSavedPlan[]) {
  const ids = plans.map(({ header }) => header.id);
  expect(await readSavedPlanPublicState(source, ids)).toEqual({
    reads: [...plans],
    lists: [
      plans
        .filter(({ header }) => header.workPackageId === 'work-package-a')
        .map(({ header }) => header)
        .toSorted((a, b) => b.createdAt - a.createdAt),
      plans
        .filter(({ header }) => header.workPackageId === 'work-package-b')
        .map(({ header }) => header),
    ],
    principals: plans.map(({ header }) => ({
      savedPlanId: header.id,
      workPackageId: header.workPackageId,

      createdById: header.createdById,
    })),
  });
}

function expectedTask62PublicState(
  ids: readonly string[],
  plans: readonly StoredSavedPlan[],
): SavedPlanPublicState {
  return {
    reads: ids.map((id) => plans.find(({ header }) => header.id === id) ?? null),
    lists: ['work-package-a', 'work-package-b'].map((workPackageId) =>
      plans
        .filter(({ header }) => header.workPackageId === workPackageId)
        .map(({ header }) => header)
        .toSorted((a, b) => b.createdAt - a.createdAt),
    ),
    principals: ids.map((id) => {
      const plan = plans.find(({ header }) => header.id === id);
      return plan === undefined
        ? null
        : {
            savedPlanId: id,
            workPackageId: plan.header.workPackageId,

            createdById: plan.header.createdById,
          };
    }),
  };
}

function expectedPrematureTask62States(): SavedPlanPublicState[] {
  const other = task62OtherPlan();
  return [
    expectedTask62PublicState(
      ['quota-refused', 'quota-held', 'saved-other-work-package'],
      [
        expectedTask62Plan(
          'quota-held',
          'Quota held',
          501,
          'held-🔒',
          9,
          'bf34514df96c59c2de5d80148fbe17a5b9242635ca3ecc7aa38e23842f478355',
          {
            body: 'é',
            bytes: 2,
            sha256: '4a99557e4033c3539de2eb65472017cad5f9557f7a0625a09f1c3f6e2ba69c4c',
          },
        ),
        other,
      ],
    ),
    expectedTask62PublicState(
      ['quota-window-last', 'quota-window-held', 'quota-window-rival', 'saved-other-work-package'],
      [
        expectedTask62Plan(
          'quota-window-held',
          'Quota window held',
          511,
          'held-🔒',
          9,
          'bf34514df96c59c2de5d80148fbe17a5b9242635ca3ecc7aa38e23842f478355',
        ),
        other,
      ],
    ),
    expectedTask62PublicState(
      ['late-target', 'late-sentinel', 'saved-other-work-package'],
      [
        expectedTask62Plan(
          'late-sentinel',
          'Late sentinel',
          521,
          'held-🔒',
          9,
          'bf34514df96c59c2de5d80148fbe17a5b9242635ca3ecc7aa38e23842f478355',
        ),
        other,
      ],
    ),
  ];
}

const savedPlanPersistedRefusalFault = defineFault({
  id: 'break:savedPlans.write:quota-refusal:saved-plan-persisted-refusal',
  caseId: 'savedPlans.write:quota-refusal',
  createControl: () => createFaultControl('saved-plan:quota-refusal:persisted'),
  mutate(source: MemorySource, control) {
    return withSavedPlans(
      source,
      replaceSavedPlanWrite(source.history.savedPlans, (write) => {
        return async <Refusal>(plan: SavedPlanWrite, check: SavedPlanCheck<Refusal>) => {
          if (plan.id !== 'quota-refused') return write(plan, check);
          const captured: { refusal?: Refusal } = {};
          const internal = await write(plan, async (holding, incomingBytes) => {
            const refusal = await check(holding, incomingBytes);
            if (refusal === null) throw new Error('quota-refusal callback did not refuse');
            captured.refusal = refusal;
            return null;
          });
          expect(internal).toEqual({ outcome: 'written' });
          expect(await source.history.savedPlans.readOf('quota-refused')).toEqual(
            expectedTask62Plan(
              'quota-refused',
              'Quota refused',
              502,
              'incoming-🧭',
              13,
              '20f308b7c45b89eaecd7daa6b17c214d4c303638748d2cd9298171474709a985',
              {
                body: 'dates-📅',
                bytes: 10,
                sha256: '634793e74e7980a5cab8220e0cfd6c9fc916b78ab1af8a77f165a3be7bd319f0',
              },
            ),
          );
          await assertTask62FaultState(source, [
            expectedTask62Plan(
              'quota-refused',
              'Quota refused',
              502,
              'incoming-🧭',
              13,
              '20f308b7c45b89eaecd7daa6b17c214d4c303638748d2cd9298171474709a985',
              {
                body: 'dates-📅',
                bytes: 10,
                sha256: '634793e74e7980a5cab8220e0cfd6c9fc916b78ab1af8a77f165a3be7bd319f0',
              },
            ),
            expectedTask62Plan(
              'quota-held',
              'Quota held',
              501,
              'held-🔒',
              9,
              'bf34514df96c59c2de5d80148fbe17a5b9242635ca3ecc7aa38e23842f478355',
              {
                body: 'é',
                bytes: 2,
                sha256: '4a99557e4033c3539de2eb65472017cad5f9557f7a0625a09f1c3f6e2ba69c4c',
              },
            ),
            task62OtherPlan(),
          ]);
          if (captured.refusal === undefined)
            throw new Error('quota-refusal callback did not refuse');
          // Proof: persisting through the production writer while returning the real refusal
          // failed the shared full-state assertion with the complete extra quota-refused plan.
          control.reach('saved-plan:quota-refusal:persisted');
          return { outcome: 'refused', refusal: captured.refusal };
        };
      }),
    );
  },
});

const savedPlanStaleQuotaFault = defineFault({
  id: 'break:savedPlans.write:quota-window:saved-plan-stale-quota',
  caseId: 'savedPlans.write:quota-window',
  createControl: () => createFaultControl('saved-plan:quota-window:stale-check'),
  mutate(source: MemorySource, control) {
    const quotaRivalOwner: { settlement?: Promise<unknown> } = {};
    return {
      ...withSavedPlans(
        source,
        replaceSavedPlanWrite(source.history.savedPlans, (write) => {
          return async <Refusal>(plan: SavedPlanWrite, check: SavedPlanCheck<Refusal>) => {
            if (plan.id !== 'quota-window-last') return write(plan, check);
            const refusal = await check({ plans: 1, bytes: 9 }, 9);
            if (refusal !== null) return { outcome: 'refused', refusal };
            const rival = quotaRivalOwner.settlement;
            if (rival === undefined)
              throw new Error('quota rival was not issued by the real callback');
            await rival;
            const outcome = await write(plan, () => Promise.resolve<Refusal | null>(null));
            expect(outcome).toEqual({ outcome: 'written' });
            expect(await source.history.savedPlans.readOf('quota-window-rival')).toEqual(
              expectedTask62Plan(
                'quota-window-rival',
                'Quota window rival',
                513,
                'rival-🚫',
                10,
                'a2587844f6a3f32d7fa53ae64c1109cf97b7dfa12912a794afca9d56ad317b70',
              ),
            );
            expect(await source.history.savedPlans.readOf('quota-window-last')).toEqual(
              expectedTask62Plan(
                'quota-window-last',
                'Quota window last',
                512,
                'last-🧩',
                9,
                'cb1554f2d98617e8cfbc265940ca894fffb31324d8e9846b70d684e34ef41515',
              ),
            );
            await assertTask62FaultState(source, [
              expectedTask62Plan(
                'quota-window-rival',
                'Quota window rival',
                513,
                'rival-🚫',
                10,
                'a2587844f6a3f32d7fa53ae64c1109cf97b7dfa12912a794afca9d56ad317b70',
              ),
              expectedTask62Plan(
                'quota-window-last',
                'Quota window last',
                512,
                'last-🧩',
                9,
                'cb1554f2d98617e8cfbc265940ca894fffb31324d8e9846b70d684e34ef41515',
              ),
              expectedTask62Plan(
                'quota-window-held',
                'Quota window held',
                511,
                'held-🔒',
                9,
                'bf34514df96c59c2de5d80148fbe17a5b9242635ca3ecc7aa38e23842f478355',
              ),
              task62OtherPlan(),
            ]);
            // Proof: moving the callback before the real history owner admitted both writers;
            // the shared mechanism/state assertion received written plus the complete rival.
            control.reach('saved-plan:quota-window:stale-check');
            return outcome;
          };
        }),
      ),
      quotaRivalOwner,
    };
  },
});

const savedPlanSplitWriteFault = defineFault({
  id: 'break:savedPlans.write:late-body-failure:saved-plan-split-write',
  caseId: 'savedPlans.write:late-body-failure',
  createControl: () => createFaultControl('saved-plan:late-body:split-commit'),
  mutate(source: MemorySource, control) {
    return withSavedPlans(
      source,
      replaceSavedPlanWrite(source.history.savedPlans, (write) => {
        return (plan, check) =>
          plan.id === 'late-target'
            ? source.writeSavedPlanSplit(plan, check, true, (stored) => {
                // Proof: changing the split request before adapter entry used to mark
                // canonical reach from self-derived content and an unrelated assertion.
                const expected = expectedTask62Plan(
                  'late-target',
                  'Late target',
                  522,
                  'late-input-🔧',
                  15,
                  '9dffefcc444c719ff14991008d275645a34f081c07aa54fd1fb39f51488b4df4',
                  {
                    body: 'late-schedule-📆',
                    bytes: 18,
                    sha256: '67f1fdbc1d60444b0f4a7e14af440a54c9be6cb9004c37a71db3a6c70745d160',
                  },
                );
                expect(stored).toEqual({
                  header: expected.header,
                  bodies: { ...expected.bodies, schedule: null },
                });
                control.reach('saved-plan:late-body:split-commit');
              })
            : write(plan, check);
      }),
    );
  },
});

const savedPlanMissingInputFault = defineFault({
  id: 'break:savedPlans.write:late-body-failure:saved-plan-missing-input',
  caseId: 'savedPlans.write:late-body-failure',
  createControl: () => createFaultControl('saved-plan:late-body:missing-input'),
  mutate(source: MemorySource) {
    return observeTask62Write(
      withSavedPlans(
        source,
        replaceSavedPlanWrite(
          source.history.savedPlans,
          (write) => (plan, check) =>
            plan.id === 'late-target'
              ? source.writeSavedPlanSplit(plan, check, false, (stored) => {
                  memoryMissingInputProbe.boundary = stored;
                })
              : write(plan, check),
        ),
      ),
      memoryMissingInputProbe,
      'late-target',
      ['late-target', 'late-sentinel', 'saved-other-work-package'],
    );
  },
});

const savedPlanRefusalNoMutationFault = defineFault({
  id: 'break:savedPlans.write:quota-refusal:saved-plan-refusal-no-mutation',
  caseId: 'savedPlans.write:quota-refusal',
  createControl: () => createFaultControl('saved-plan:quota-refusal:no-mutation'),
  mutate(source: MemorySource, control) {
    return withSavedPlans(
      source,
      replaceSavedPlanWrite(source.history.savedPlans, (write) => async (plan, check) => {
        const outcome = await write(plan, check);
        if (plan.id === 'quota-refused') control.reach('saved-plan:quota-refusal:no-mutation');
        return outcome;
      }),
    );
  },
});

const savedPlanWindowNoMutationFault = defineFault({
  id: 'break:savedPlans.write:quota-window:saved-plan-window-no-mutation',
  caseId: 'savedPlans.write:quota-window',
  createControl: () => createFaultControl('saved-plan:quota-window:no-mutation'),
  mutate(source: MemorySource, control) {
    return withSavedPlans(
      source,
      replaceSavedPlanWrite(source.history.savedPlans, (write) => async (plan, check) => {
        const outcome = await write(plan, check);
        if (plan.id === 'quota-window-last') control.reach('saved-plan:quota-window:no-mutation');
        return outcome;
      }),
    );
  },
});

const savedPlanLateNoMutationFault = defineFault({
  id: 'break:savedPlans.write:late-body-failure:saved-plan-late-no-mutation',
  caseId: 'savedPlans.write:late-body-failure',
  createControl: () => createFaultControl('saved-plan:late-body:no-mutation'),
  mutate(source: MemorySource) {
    return source;
  },
});

function prematureTask62Source(source: MemorySource, probe: SavedPlanPhaseProbe, targetId: string) {
  const owned = {
    ...source,
    async close() {
      probe.closeCalls += 1;
      await closeAfterSavedPlanSnapshot(source, task62ProbeIds(targetId), (state) => {
        probe.state = state;
      });
    },
  };
  return withSavedPlans(
    owned,
    replaceSavedPlanWrite(source.history.savedPlans, (write) => async (plan, check) => {
      if (plan.id !== targetId) return write(plan, check);
      probe.attempts += 1;
      throw new Error(`injected failure before ${targetId} phase`);
    }),
  );
}

function task62ProbeIds(targetId: string): readonly string[] {
  if (targetId === 'quota-refused') return [targetId, 'quota-held', 'saved-other-work-package'];
  if (targetId === 'quota-window-last')
    return [targetId, 'quota-window-held', 'quota-window-rival', 'saved-other-work-package'];
  return [targetId, 'late-sentinel', 'saved-other-work-package'];
}

function observeTask62Write(
  source: MemorySource,
  probe: SavedPlanPhaseProbe,
  targetId: string,
  ids: readonly string[],
): MemorySource {
  const owned = {
    ...source,
    async close() {
      probe.closeCalls += 1;
      await closeAfterSavedPlanSnapshot(source, ids, (state) => {
        probe.state = state;
      });
    },
  };
  return withSavedPlans(
    owned,
    replaceSavedPlanWrite(source.history.savedPlans, (write) => (plan, check) => {
      if (plan.id !== targetId) return write(plan, check);
      probe.attempts += 1;
      return write(plan, async (holding, incomingBytes) => {
        probe.observations?.push({
          holding: { plans: holding.plans, bytes: holding.bytes },
          incomingBytes,
        });
        return check(holding, incomingBytes);
      }).catch((failure: unknown) => {
        probe.failure = failure;
        throw failure;
      });
    }),
  );
}

async function closeAfterSavedPlanSnapshot(
  source: SavedPlanSnapshotSource,
  ids: readonly string[],
  observe: (state: SavedPlanPublicState) => void,
): Promise<void> {
  let didObservationFail = false;
  let observationFailure: unknown;
  try {
    observe(await readSavedPlanPublicState(source, ids));
  } catch (failure) {
    didObservationFail = true;
    observationFailure = failure;
  }
  let didCloseFail = false;
  let closeFailure: unknown;
  try {
    await source.close();
  } catch (failure) {
    didCloseFail = true;
    closeFailure = failure;
  }
  // Proof: a rejected public read used to bypass the fixture close entirely.
  if (didObservationFail && didCloseFail)
    throw new AggregateError(
      [observationFailure, closeFailure],
      'saved-plan observation and memory source close both failed',
      { cause: closeFailure },
    );
  if (didObservationFail) throw observationFailure;
  if (didCloseFail) throw closeFailure;
}

const savedPlanRefusalPrematureFault = defineFault({
  id: 'break:savedPlans.write:quota-refusal:saved-plan-refusal-premature',
  caseId: 'savedPlans.write:quota-refusal',
  createControl: () => createFaultControl('saved-plan:quota-refusal:premature'),
  mutate(source: MemorySource) {
    return prematureTask62Source(source, memoryPrematureProbes[0], 'quota-refused');
  },
});
const savedPlanWindowPrematureFault = defineFault({
  id: 'break:savedPlans.write:quota-window:saved-plan-window-premature',
  caseId: 'savedPlans.write:quota-window',
  createControl: () => createFaultControl('saved-plan:quota-window:premature'),
  mutate(source: MemorySource) {
    return prematureTask62Source(source, memoryPrematureProbes[1], 'quota-window-last');
  },
});
const savedPlanLatePrematureFault = defineFault({
  id: 'break:savedPlans.write:late-body-failure:saved-plan-late-premature',
  caseId: 'savedPlans.write:late-body-failure',
  createControl: () => createFaultControl('saved-plan:late-body:premature'),
  mutate(source: MemorySource) {
    return prematureTask62Source(source, memoryPrematureProbes[2], 'late-target');
  },
});
const memoryPrematureProbes: SavedPlanPhaseProbe[] = Array.from({ length: 3 }, () => ({
  attempts: 0,
  closeCalls: 0,
  state: null,
}));
const memoryMissingInputProbe: SavedPlanPhaseProbe = { attempts: 0, closeCalls: 0, state: null };

const savedPlanRefusalNoReachFault = defineFault({
  id: 'break:savedPlans.write:quota-refusal:saved-plan-refusal-no-reach',
  caseId: 'savedPlans.write:quota-refusal',
  createControl: () => createFaultControl('saved-plan:quota-refusal:no-reach'),
  mutate(source: MemorySource) {
    const muted = createFaultControl('saved-plan:quota-refusal:persisted');
    muted.arm();
    return savedPlanPersistedRefusalFault.mutate(source, muted);
  },
});
const savedPlanWindowNoReachFault = defineFault({
  id: 'break:savedPlans.write:quota-window:saved-plan-window-no-reach',
  caseId: 'savedPlans.write:quota-window',
  createControl: () => createFaultControl('saved-plan:quota-window:no-reach'),
  mutate(source: MemorySource) {
    const muted = createFaultControl('saved-plan:quota-window:stale-check');
    muted.arm();
    return savedPlanStaleQuotaFault.mutate(source, muted);
  },
});
const savedPlanLateNoReachFault = defineFault({
  id: 'break:savedPlans.write:late-body-failure:saved-plan-late-no-reach',
  caseId: 'savedPlans.write:late-body-failure',
  createControl: () => createFaultControl('saved-plan:late-body:no-reach'),
  mutate(source: MemorySource) {
    return savedPlanSplitWriteFault.mutate(
      source,
      createFaultControl('saved-plan:late-body:split-commit'),
    );
  },
});

interface SavedPlanPhaseProbe {
  attempts: number;
  closeCalls: number;
  state: SavedPlanPublicState | null;
  boundary?: StoredSavedPlanBytes | null;
  observations?: { readonly holding: SavedPlanHoldingRow; readonly incomingBytes: number }[];
  failure?: unknown;
}

interface SavedPlanPublicState {
  readonly reads: readonly (StoredSavedPlan | null)[];
  readonly lists: readonly (readonly SavedPlanRow[])[];
  readonly principals: readonly (SavedPlanPrincipals | null)[];
}

interface SavedPlanSnapshotSource {
  readonly history: {
    readonly savedPlans: Pick<SavedPlanStore, 'readOf' | 'listOf' | 'principalsOf'>;
  };
  close(): Promise<void>;
}

const TASK61_TOUCH_IDS = [
  'touch-target',
  'touch-null-creator',
  'touch-peer',
  'touch-other-work-package',
  'missing-touch-plan',
] as const;

async function readSavedPlanPublicState(
  source: SavedPlanSnapshotSource,
  ids: readonly string[],
): Promise<SavedPlanPublicState> {
  return {
    reads: await Promise.all(ids.map((id) => source.history.savedPlans.readOf(id))),
    lists: await Promise.all(
      DETERMINISTIC_SEED.workPackageIds.map((workPackageId) =>
        source.history.savedPlans.listOf(workPackageId),
      ),
    ),
    principals: await Promise.all(ids.map((id) => source.history.savedPlans.principalsOf(id))),
  };
}

function expectedTask61PartialBodiesState(): SavedPlanPublicState {
  const present = expectedTask61Present();
  return {
    reads: [{ ...present, bodies: { input: null, schedule: null } }, null],
    lists: [[present.header], []],
    principals: [
      {
        savedPlanId: 'saved-present',
        workPackageId: 'work-package-a',

        createdById: 'owner-b',
      },
      null,
    ],
  };
}

function expectedTask61PartialCreatorState(): SavedPlanPublicState {
  const target = expectedTask61Touch(
    'touch-target',
    'work-package-a',
    'Touch target',
    'Corrupt display',
    'owner-a',
    401,
    1,
    'target',
    6,
    'hash-target',
  );
  return {
    reads: [target, null, null, null, null],
    lists: [[target.header], []],
    principals: [
      {
        savedPlanId: 'touch-target',
        workPackageId: 'work-package-a',

        createdById: 'owner-a',
      },
      null,
      null,
      null,
      null,
    ],
  };
}

function expectedTask61CollateralState(): SavedPlanPublicState {
  const target = expectedTask61Touch(
    'touch-target',
    'work-package-a',
    'Renamed target',
    'External author',
    'owner-b',
    401,
    1,
    'target',
    6,
    'hash-target',
  );
  const nullable = expectedTask61Touch(
    'touch-null-creator',
    'work-package-a',
    'Null creator',
    'Deleted account display',
    null,
    402,
    2,
    'nullable',
    8,
    'hash-nullable',
  );
  const other = expectedTask61Touch(
    'touch-other-work-package',
    'work-package-b',
    'Other work package sentinel',
    'Owner A cross-work-package',
    'owner-a',
    404,
    4,
    'sentinel',
    8,
    'hash-sentinel',
  );
  return {
    reads: [target, nullable, null, other, null],
    lists: [[nullable.header, target.header], [other.header]],
    principals: [
      {
        savedPlanId: 'touch-target',
        workPackageId: 'work-package-a',

        createdById: 'owner-b',
      },
      {
        savedPlanId: 'touch-null-creator',
        workPackageId: 'work-package-a',

        createdById: null,
      },
      null,
      {
        savedPlanId: 'touch-other-work-package',
        workPackageId: 'work-package-b',

        createdById: 'owner-a',
      },
      null,
    ],
  };
}

function rejectSavedPlanBeforeWrite(
  source: MemorySource,
  probe: SavedPlanPhaseProbe,
): MemorySource {
  return withSavedPlans(
    {
      ...source,
      async close() {
        probe.closeCalls += 1;
        await source.close();
      },
    },
    replaceSavedPlanWrite(
      source.history.savedPlans,
      (write) =>
        async <Refusal>(
          plan: SavedPlanWrite,
          check: SavedPlanCheck<Refusal>,
        ): Promise<SavedPlanWriteOutcome<Refusal>> => {
          if (plan.id !== 'saved-present') return write(plan, check);
          probe.attempts += 1;
          probe.state = await readSavedPlanPublicState(source, ['saved-present', 'saved-absent']);
          throw new Error('injected saved-plan write failure before persisted state');
        },
    ),
  );
}

function weakenSavedPlanWrite(
  source: MemorySource,
  probe: SavedPlanPhaseProbe,
  mode: 'bodies' | 'creator-display',
): MemorySource {
  const owned = {
    ...source,
    async close() {
      probe.closeCalls += 1;
      await source.close();
    },
  };
  return withSavedPlans(
    owned,
    replaceSavedPlanWrite(
      source.history.savedPlans,
      (write) =>
        async <Refusal>(plan: SavedPlanWrite, check: SavedPlanCheck<Refusal>) => {
          const outcome = await write(
            mode === 'creator-display' && plan.id === 'touch-target'
              ? { ...plan, createdBy: 'Corrupt display' }
              : plan,
            check,
          );
          if (
            outcome.outcome === 'written' &&
            ((mode === 'bodies' && plan.id === 'saved-present') ||
              (mode === 'creator-display' && plan.id === 'touch-target'))
          ) {
            probe.attempts += 1;
            if (mode === 'bodies') source.removeSavedPlanBodies(plan.id);
            probe.state = await readSavedPlanPublicState(
              source,
              mode === 'bodies' ? ['saved-present', 'saved-absent'] : TASK61_TOUCH_IDS,
            );
          }
          return outcome;
        },
    ),
  );
}

function collateralSavedPlanTouch(
  source: MemorySource,
  probe: SavedPlanPhaseProbe,
  method: 'renameTo' | 'deleteOf',
): MemorySource {
  const owned = {
    ...source,
    async close() {
      probe.closeCalls += 1;
      await source.close();
    },
  };
  const savedPlans =
    method === 'renameTo'
      ? replaceMethod(
          source.history.savedPlans,
          'renameTo',
          (renameTo) => async (savedPlanId, name, touch) => {
            const outcome = await renameTo(savedPlanId, name, touch);
            if (savedPlanId === 'missing-touch-plan') {
              probe.attempts += 1;
              expect(
                await source.history.savedPlans.deleteOf('touch-peer', {
                  kind: 'legacy',
                  actorId: 'owner-a',
                  source: 'internal',
                  operation: 'delete',
                }),
              ).toBe('touched');
              probe.state = await readSavedPlanPublicState(source, TASK61_TOUCH_IDS);
            }
            return outcome;
          },
        )
      : replaceMethod(
          source.history.savedPlans,
          'deleteOf',
          (deleteOf) => async (savedPlanId, touch) => {
            const outcome = await deleteOf(savedPlanId, touch);
            if (savedPlanId === 'missing-touch-plan') {
              probe.attempts += 1;
              expect(
                await source.history.savedPlans.deleteOf('touch-peer', {
                  kind: 'legacy',
                  actorId: 'owner-a',
                  source: 'internal',
                  operation: 'delete',
                }),
              ).toBe('touched');
              probe.state = await readSavedPlanPublicState(source, TASK61_TOUCH_IDS);
            }
            return outcome;
          },
        );
  return withSavedPlans(owned, savedPlans);
}

interface FaultContext {
  readonly registration: ReturnType<typeof existingStoreRegistrations>[number];
  assertionFailure: string | null;
  report: ExecutionReport | null;
}

async function proveFault(
  fault: Fault<MemorySource>,
  openSource: OpenSource = openConformanceMemorySource,
  decorate: (source: MemorySource) => MemorySource = (source) => source,
  prepare: (source: MemorySource) => Promise<void> = () => Promise.resolve(),
): Promise<FaultProof> {
  return recordFaultProof(fault, {
    assertion: `${fault.caseId} reports passed`,
    async setup(run: FaultRun<MemorySource>) {
      const lateControl =
        fault.caseId === 'subtrees.insertSubtree:late-failure'
          ? memoryLateWriteControl('subtree-final-satellite')
          : fault.caseId === 'journal.append:history-atomic' &&
              run.control.phase !== 'journal.append:history-atomic:outside-owner'
            ? memoryLateWriteControl('journal-history-insert')
            : fault.caseId === 'savedPlans.write:late-body-failure'
              ? memoryLateWriteControl('saved-plan-schedule-body')
              : null;
      const baseOpen =
        lateControl === null
          ? openSource
          : () =>
              memoryLateSource(
                lateControl,
                run.control.phase === 'saved-plan:late-body:no-reach' ||
                  run.control.phase === 'saved-plan:late-body:split-commit'
                  ? undefined
                  : () => {
                      run.control.reach(run.control.phase);
                    },
              );
      const source = await seedMemorySource(
        brokenSource(() => decorate(baseOpen()), run),
        async (seeded) => {
          if (fault.caseId === 'workPackages.create:steps')
            await seedSourceCreationSettings(seeded.stores);
          if (fault.caseId.startsWith('progress.')) await seedProgressStep(seeded);
          if (fault.caseId.startsWith('dependencies.')) await seedDependencyWorkItems(seeded);
          if (fault.caseId.startsWith('subtrees.')) await seedSubtreeRecords(seeded);
          if (fault.caseId.startsWith('savedPlanCapture.')) await seedCapture(seeded);
        },
      );
      try {
        await prepare(source);
      } catch (failure) {
        return throwAfterMemoryCleanup(failure, source);
      }
      let wasOpened = false;
      const takeFixture = <Family extends ExistingFamily>(
        family: Family,
        caseId: CaseId,
      ): Promise<CaseFixture<TransactionalStores[Family]>> => {
        if (wasOpened) return Promise.reject(new Error(`${fault.caseId} fixture opened twice`));
        wasOpened = true;
        if (family === 'journal') {
          return Promise.resolve({
            fixtureId: `memory:${caseId}`,
            port: source.journal,
            journalAppender: source.journal,
            seed: DETERMINISTIC_SEED,
            readers: readersOf(source),
            scenario: {
              kind: 'late-write',
              point: 'journal-history-insert',
              arm:
                lateControl?.phase === 'journal-history-insert'
                  ? () => {
                      lateControl.arm();
                    }
                  : () => undefined,
              reached:
                lateControl?.phase === 'journal-history-insert'
                  ? () => lateControl.reached()
                  : () => run.control.reached(),
              evidence: () => lateControl?.observedSavedPlan() ?? {},
            },
            close: () => source.close(),
          } as unknown as CaseFixture<TransactionalStores[Family]>);
        }
        if (family !== 'subtrees') return Promise.resolve(memoryFixture(source, family, caseId));
        return Promise.resolve({
          fixtureId: `memory:${caseId}`,
          port: transactionalSubtrees(source),
          journalAppender: source.journal,
          seed: DETERMINISTIC_SEED,
          readers: readersOf(source),
          scenario:
            lateControl === null
              ? { kind: 'ordinary' }
              : {
                  kind: 'late-write',
                  point: 'subtree-final-satellite',
                  arm: () => {
                    lateControl.arm();
                  },
                  reached: () => lateControl.reached(),
                  evidence: () => lateControl.observedSavedPlan(),
                },
          close: () => source.close(),
        } as unknown as CaseFixture<TransactionalStores[Family]>);
      };
      const takeSavedPlanFixture = (caseId: CaseId): Promise<CaseFixture<SavedPlanStore>> => {
        if (wasOpened) return Promise.reject(new Error(`${fault.caseId} fixture opened twice`));
        wasOpened = true;
        return Promise.resolve({
          fixtureId: `memory:${caseId}`,
          port: source.history.savedPlans,
          journalAppender: source.journal,
          seed: DETERMINISTIC_SEED,
          readers: readersOf(source),
          scenario:
            caseId === 'savedPlans.write:quota-window'
              ? {
                  kind: 'competing-history-write',
                  rivalWriter: replaceSavedPlanWrite(source.history.savedPlans, (write) => {
                    return (plan, check) => {
                      const settlement = write(plan, check);
                      if (source.quotaRivalOwner !== undefined)
                        source.quotaRivalOwner.settlement = settlement;
                      return settlement;
                    };
                  }),
                  expectedRival: 'quota-refused',
                }
              : caseId === 'savedPlans.write:late-body-failure' && lateControl !== null
                ? {
                    kind: 'late-write',
                    point: 'saved-plan-schedule-body',
                    arm: () => {
                      lateControl.arm();
                    },
                    reached: () => lateControl.reached(),
                    evidence: () => lateControl.observedSavedPlan(),
                  }
                : { kind: 'ordinary' },
          close: () => source.close(),
        });
      };
      const takeSavedPlanCaptureFixture = (
        caseId: CaseId,
      ): Promise<CaseFixture<SavedPlanCaptureStore>> => {
        if (wasOpened) return Promise.reject(new Error(`${fault.caseId} fixture opened twice`));
        wasOpened = true;
        return Promise.resolve({
          fixtureId: `memory:${caseId}`,
          port: source.history.savedPlanCapture,
          journalAppender: source.journal,
          seed: DETERMINISTIC_SEED,
          readers: readersOf(source),
          scenario:
            caseId === 'savedPlanCapture.readPlanInput:detached'
              ? {
                  kind: 'capture-typed-change',
                  changeTypedDependencies: () =>
                    changeSavedPlanCaptureTypedDependencies(source.stores, DETERMINISTIC_SEED),
                }
              : { kind: 'ordinary' },
          close: () => source.close(),
        });
      };
      const registrations = existingStoreRegistrations({
        stepCatalogue: openMemoryStepCatalogueCase,
        workPackages: (caseId) => takeFixture('workPackages', caseId),
        users: (caseId) => takeFixture('users', caseId),
        capacity: (caseId) => takeFixture('capacity', caseId),
        resourceCapacity: (caseId) => takeFixture('resourceCapacity', caseId),
        priorityBands: (caseId) => takeFixture('priorityBands', caseId),
        settings: (caseId) => takeFixture('settings', caseId),
        calendarMarkers: (caseId) => takeFixture('calendarMarkers', caseId),
        workItems: (caseId) => takeFixture('workItems', caseId),
        steps: (caseId) => takeFixture('steps', caseId),
        estimates: (caseId) => takeFixture('estimates', caseId),
        actuals: (caseId) => takeFixture('actuals', caseId),
        measures: (caseId) => takeFixture('measures', caseId),
        measureEstimates: (caseId) => takeFixture('measureEstimates', caseId),
        budgets: (caseId) => takeFixture('budgets', caseId),
        progress: (caseId) => takeFixture('progress', caseId),
        attempts: (caseId) => takeFixture('attempts', caseId),
        blockages: (caseId) => takeFixture('blockages', caseId),
        stepParallels: (caseId) => takeFixture('stepParallels', caseId),
        runtimeCommands: (caseId) => takeFixture('runtimeCommands', caseId),
        claims: (caseId) => takeFixture('claims', caseId),
        demands: (caseId) => takeFixture('demands', caseId),
        dependencies: (caseId) => takeFixture('dependencies', caseId),
        typedDependencies: (caseId) => takeFixture('typedDependencies', caseId),
        directory: (caseId) => takeFixture('directory', caseId),
        eventLog: (caseId) => takeFixture('eventLog', caseId),
        planEvents: (caseId) => takeFixture('planEvents', caseId),
        subtrees: (caseId) => takeFixture('subtrees', caseId),
        journal: (caseId) => takeFixture('journal', caseId),
        savedPlans: takeSavedPlanFixture,
        savedPlanCapture: takeSavedPlanCaptureFixture,
      });
      const registration = registrations.find(({ caseId }) => caseId === fault.caseId);
      if (registration === undefined) throw new Error(`missing registration for ${fault.caseId}`);
      return { registration, assertionFailure: null, report: null };
    },
    async exercise(context: FaultContext) {
      context.report = await runCases([context.registration], { focus: [fault.caseId] });
      const execution = context.report.cases[0];
      if (execution.status === 'failed' && execution.assertionPhase !== 'assertion') {
        throw new Error(execution.failure);
      }
      if (execution.status !== 'failed' && execution.status !== 'passed') {
        throw new Error(`${fault.caseId} finished ${execution.status} without an assertion`);
      }
      context.assertionFailure = execution.status === 'failed' ? execution.failure : null;
    },
    assert(context: FaultContext) {
      if (context.assertionFailure !== null) throw new Error(context.assertionFailure);
      expect(context.report?.cases[0]?.status).toBe('passed');
      return Promise.resolve();
    },
  });
}

async function proveCoherentCaptureFault(
  fault: Fault<MemorySource>,
  decorate: (source: MemorySource) => MemorySource = (source) => source,
  changeDirectory: (
    source: MemorySource,
  ) => Promise<CaptureDirectoryChange> = changeMemoryCaptureDirectory,
): Promise<FaultProof> {
  return recordFaultProof(fault, {
    assertion: `${fault.caseId} reports passed`,
    async setup(run) {
      let enter: () => void = () => undefined;
      let release: () => void = () => undefined;
      let didEnter = false;
      const entered = new Promise<void>((resolve) => {
        enter = resolve;
      });
      const released = new Promise<void>((resolve) => {
        release = resolve;
      });
      const source = await seedMemorySource(
        brokenSource(
          () =>
            decorate(
              conformanceMemorySource(
                openMemorySourceWithCaptureReadSeam({
                  async afterFirstRead({ workPackageId, workPackage }) {
                    if (workPackageId !== 'work-package-a' || didEnter) return;
                    if (
                      workPackage.id !== workPackageId ||
                      workPackage.name !== 'Captured work package A'
                    )
                      throw new Error('coherent memory barrier received wrong first-read evidence');
                    didEnter = true;
                    enter();
                    await released;
                  },
                }),
              ),
            ),
          run,
        ),
        async (seeded) => seedCapture(seeded),
      );
      let wasOpened = false;
      const registrations = existingStoreRegistrations({
        ...openers,
        savedPlanCapture: (caseId) => {
          if (wasOpened) return Promise.reject(new Error(`${fault.caseId} fixture opened twice`));
          wasOpened = true;
          return Promise.resolve({
            fixtureId: `memory:${caseId}`,
            port: source.history.savedPlanCapture,
            journalAppender: source.journal,
            seed: DETERMINISTIC_SEED,
            readers: readersOf(source),
            scenario: {
              kind: 'capture-interleave',
              firstRead: { entered, release },
              changeDirectory: () => changeDirectory(source),
            },
            close: async () => {
              release();
              await source.close();
            },
          });
        },
      });
      const registration = registrations.find(({ caseId }) => caseId === fault.caseId);
      if (registration === undefined) throw new Error(`missing registration for ${fault.caseId}`);
      return { registration, assertionFailure: null, report: null };
    },
    async exercise(context: FaultContext) {
      context.report = await runCases([context.registration], { focus: [fault.caseId] });
      const execution = context.report.cases[0];
      if (execution.status === 'failed' && execution.assertionPhase !== 'assertion')
        throw new Error(execution.failure);
      context.assertionFailure = execution.status === 'failed' ? execution.failure : null;
    },
    assert(context: FaultContext) {
      if (context.assertionFailure !== null) throw new Error(context.assertionFailure);
      expect(context.report?.cases[0]?.status).toBe('passed');
      return Promise.resolve();
    },
  });
}

function failedCase(report: ExecutionReport, caseId: CaseId) {
  return report.cases.find((execution) => execution.caseId === caseId);
}

interface MemoryLifecycleProbe {
  closeCalls: number;
}

interface Task52FlipWindowProbe extends MemoryLifecycleProbe {
  attempts: number;
  state: Awaited<ReturnType<typeof readTask52FlipState>> | null;
}

function omitTask52Flip(source: MemorySource, probe: Task52FlipWindowProbe): MemorySource {
  return {
    ...source,
    journal: replaceMethod(
      source.journal,
      'flip',
      (flip) => async (stack, id, undone, preconditions) => {
        if (id !== 'flip-target') return flip(stack, id, undone, preconditions);
        probe.attempts += 1;
        probe.state = await readTask52FlipState(source);
      },
    ),
    async close() {
      probe.closeCalls += 1;
      await source.close();
    },
  };
}

interface Task52PruneWindowProbe extends MemoryLifecycleProbe {
  attempts: number;
  state: Awaited<ReturnType<typeof readTask52HistoryState>> | null;
}

function omitTask52Prune(source: MemorySource, probe: Task52PruneWindowProbe): MemorySource {
  const decorated = withStores(source, {
    planEvents: replaceMethod(source.stores.planEvents, 'pruneOlderThan', () => async () => {
      probe.attempts += 1;
      probe.state = await readTask52HistoryState(source);
      return 0;
    }),
  });
  return {
    ...decorated,
    async close() {
      probe.closeCalls += 1;
      await source.close();
    },
  };
}

interface Task52HistorySetupProbe extends MemoryLifecycleProbe {
  attempts: number;
  state: Awaited<ReturnType<typeof readTask52HistoryState>> | null;
}

function suppressTask52WorkPackageBAppends(
  source: MemorySource,
  probe: Task52HistorySetupProbe,
): MemorySource {
  return {
    ...source,
    journal: replaceMethod(source.journal, 'append', (append) => async (entry, event) => {
      if (entry.workPackageId !== 'work-package-b') return append(entry, event);
      probe.attempts += 1;
      if (entry.id === 'journal-b-101-wide') {
        probe.state = await readTask52HistoryState(source);
      }
    }),
    async close() {
      probe.closeCalls += 1;
      await source.close();
    },
  };
}

function discardTask52JournalsAfterAppend(
  source: MemorySource,
  probe: Task52HistorySetupProbe,
): MemorySource {
  return {
    ...source,
    journal: replaceMethod(source.journal, 'append', (append) => async (entry, event) => {
      await append(entry, event);
      if (entry.id !== 'journal-b-101-wide') return;
      probe.attempts += 1;
      for (const journalId of [
        'journal-a-99',
        'journal-a-100-z',
        'journal-a-100-a',
        'journal-a-100-m',
        'journal-a-101-wide',
        'journal-b-99',
        'journal-b-100',
        'journal-b-101-wide',
      ]) {
        await source.journal.discard(journalId);
      }
      probe.state = await readTask52HistoryState(source);
    }),
    async close() {
      probe.closeCalls += 1;
      await source.close();
    },
  };
}

function omitTask52RestampEffect(source: MemorySource, probe: Task52FlipWindowProbe): MemorySource {
  return {
    ...source,
    journal: replaceMethod(source.journal, 'flip', (flip) => {
      return async (stack, id, undone, preconditions) => {
        if (id !== 'flip-target' || undone) {
          return flip(stack, id, undone, preconditions);
        }
        probe.attempts += 1;
        probe.state = await readTask52FlipState(source);
      };
    }),
    async close() {
      probe.closeCalls += 1;
      await source.close();
    },
  };
}

interface Task52ListWindowProbe extends MemoryLifecycleProbe {
  attempts: number;
  returned: PlanEvent[] | null;
  state: Awaited<ReturnType<typeof readTask52HistoryState>> | null;
}

function partiallyFilterTask52LeakedRead(
  source: MemorySource,
  probe: Task52ListWindowProbe,
): MemorySource {
  let workPackageAFullReads = 0;
  return withStores(
    {
      ...source,
      async close() {
        probe.closeCalls += 1;
        await source.close();
      },
    },
    {
      planEvents: replaceMethod(source.stores.planEvents, 'listFor', (listFor) => {
        return async (workPackageId, filter) => {
          if (
            workPackageId !== 'work-package-a' ||
            filter.workItemId !== undefined ||
            filter.kinds !== undefined
          ) {
            return listFor(workPackageId, filter);
          }
          workPackageAFullReads += 1;
          if (workPackageAFullReads !== 3) return listFor(workPackageId, filter);
          probe.attempts += 1;
          probe.returned = await listFor(workPackageId, { kinds: ['estimate', 'freeze'] });
          probe.state = await readTask52HistoryState(source);
          return probe.returned;
        };
      }),
    },
  );
}

interface JournalPrewriteProbe extends MemoryLifecycleProbe {
  attempts: number;
  entries: JournalEntry[][] | null;
  history: PlanEvent[][] | null;
}

function rejectJournalBeforeAppend(
  source: MemorySource,
  probe: JournalPrewriteProbe,
): MemorySource {
  return {
    ...source,
    journal: replaceMethod(source.journal, 'append', (append) => async (entry, event) => {
      if (entry.id !== 'atomic-late-target') return append(entry, event);
      probe.attempts += 1;
      probe.entries = await Promise.all([
        source.journal.entriesFor({
          workPackageId: DETERMINISTIC_SEED.workPackageIds[0],
          userId: DETERMINISTIC_SEED.ownerIds[0],
          personId: null,
        }),
        source.journal.entriesFor({
          workPackageId: DETERMINISTIC_SEED.workPackageIds[0],
          userId: DETERMINISTIC_SEED.ownerIds[1],
          personId: null,
        }),
        source.journal.entriesFor({
          workPackageId: DETERMINISTIC_SEED.workPackageIds[1],
          userId: DETERMINISTIC_SEED.ownerIds[1],
          personId: null,
        }),
      ]);
      probe.history = await Promise.all(
        DETERMINISTIC_SEED.workPackageIds.map((workPackageId) =>
          source.stores.planEvents.listFor(workPackageId, {}),
        ),
      );
      throw new Error('injected journal-history-insert failure before target append');
    }),
    async close() {
      probe.closeCalls += 1;
      await source.close();
    },
  };
}

function skipActorBRedo(
  source: MemorySource,
  probe: MemoryLifecycleProbe & { attempts: number },
): MemorySource {
  return {
    ...source,
    journal: replaceMethod(
      source.journal,
      'flip',
      (flip) => async (stack, id, undone, preconditions) => {
        if (id !== 'redo-b') return flip(stack, id, undone, preconditions);
        probe.attempts += 1;
      },
    ),
    async close() {
      probe.closeCalls += 1;
      await source.close();
    },
  };
}

interface SubtreePrewriteProbe extends MemoryLifecycleProbe {
  attempts: number;
  state: Awaited<ReturnType<typeof readSubtreePublicState>>[] | null;
}

interface SubtreeIncompleteProbe extends MemoryLifecycleProbe {
  attempts: number;
  state: Awaited<ReturnType<typeof readSubtreePublicState>> | null;
}

function omitCopiedProgress(source: MemorySource, probe: SubtreeIncompleteProbe): MemorySource {
  return {
    ...source,
    async insertSubtree(copy, stamp) {
      probe.attempts += 1;
      const written = await source.insertSubtree({ ...copy, progress: [] }, stamp);
      if (written !== 'written') return written;
      probe.state = await readSubtreePublicState(
        readersOf(source),
        DETERMINISTIC_SEED.workPackageIds[0],
      );
      return written;
    },
    async close() {
      probe.closeCalls += 1;
      await source.close();
    },
  };
}

function rejectSubtreeBeforeWrite(
  source: MemorySource,
  probe: SubtreePrewriteProbe,
  message: string,
): MemorySource {
  const reject = async (_copy: SubtreeCopy, _stamp: WriteStamp): Promise<SubtreeWriteOutcome> => {
    probe.attempts += 1;
    probe.state = await Promise.all(
      DETERMINISTIC_SEED.workPackageIds.map((workPackageId) =>
        readSubtreePublicState(readersOf(source), workPackageId),
      ),
    );
    throw new Error(message);
  };
  return withStores(
    {
      ...source,
      insertSubtree: reject,
      async close() {
        probe.closeCalls += 1;
        await source.close();
      },
    },
    {
      subtrees: replaceMethod(source.stores.subtrees, 'insertSubtree', () => reject),
    },
  );
}

function observeSubtreeWrites(
  source: MemorySource,
  probe: MemoryLifecycleProbe & { attempts: number },
) {
  return withStores(
    {
      ...source,
      async close() {
        probe.closeCalls += 1;
        await source.close();
      },
    },
    {
      subtrees: replaceMethod(source.stores.subtrees, 'insertSubtree', (insertSubtree) => {
        return (copy, stamp) => {
          probe.attempts += 1;
          return insertSubtree(copy, stamp);
        };
      }),
    },
  );
}

interface DirectoryPrewriteProbe extends MemoryLifecycleProbe {
  attempts: number;
  teams: TeamWithServices[] | null;
}

function openDirectoryPrewriteFailureSource(probe: DirectoryPrewriteProbe): MemorySource {
  const source = openConformanceMemorySource();
  return withStores(
    {
      ...source,
      async close() {
        probe.closeCalls += 1;
        await source.close();
      },
    },
    {
      directory: replaceMethod(source.stores.directory, 'patchTeam', (patchTeam) => {
        return async (teamId, patch, stamp) => {
          if (patch.name === 'Directory escaped' && patch.serviceIds === undefined) {
            probe.attempts += 1;
            probe.teams = (await source.stores.directory.listTeams())
              .map((team) => ({ ...team, serviceIds: team.serviceIds.toSorted() }))
              .toSorted((left, right) => left.id.localeCompare(right.id));
            throw new Error('injected failure before early directory rename');
          }
          return patchTeam(teamId, patch, stamp);
        };
      }),
    },
  );
}

function openDependencySeedFailureSource(
  probe: MemoryLifecycleProbe,
  cleanupFailure?: string,
): MemorySource {
  const source = openConformanceMemorySource();
  return withStores(
    {
      ...source,
      async close() {
        probe.closeCalls += 1;
        await source.close();
        if (cleanupFailure !== undefined) throw new Error(cleanupFailure);
      },
    },
    {
      workItems: replaceMethod(source.stores.workItems, 'insert', (insert) => {
        return (workItem, children, stamp) => {
          if (workItem.id === DEPENDENCY_SURVIVOR_IDS[1]) {
            throw new Error('injected second dependency survivor seed failure');
          }
          return insert(workItem, children, stamp);
        };
      }),
    },
  );
}

function openProgressSeedFailureSource(
  probe: MemoryLifecycleProbe,
  cleanupFailure?: string,
): MemorySource {
  const source = openConformanceMemorySource();
  return withStores(
    {
      ...source,
      async close() {
        probe.closeCalls += 1;
        await source.close();
        if (cleanupFailure !== undefined) throw new Error(cleanupFailure);
      },
    },
    {
      steps: replaceMethod(source.stores.steps, 'add', (add) => {
        return (step, stamp) => {
          if (step.id === PROGRESS_SENTINEL_STEP_ID) {
            throw new Error('injected progress companion seed failure');
          }
          return add(step, stamp);
        };
      }),
    },
  );
}

interface StagedHistoryMutation {
  readonly fault: 'staged-owner' | 'staged-owner-wrong-body';
  readonly stageProof?: { reach(phase: 'complete-staged-write'): boolean };
}

const historyStagedOwnerFault = defineFault({
  id: 'break:history.batch:interleaved-success-survives:staged-owner',
  caseId: 'history.batch:interleaved-success-survives',
  createControl: () => createFaultControl('complete-staged-write'),
  mutate: (mutation: StagedHistoryMutation, control) => ({ ...mutation, stageProof: control }),
});

async function proveStagedHistoryFault(
  fault: Fault<StagedHistoryMutation, 'complete-staged-write'>,
): Promise<FaultProof> {
  return recordFaultProof(fault, {
    assertion: 'rollback preserves the exact independently written history plan',
    setup(run) {
      const mutation = run.mutate({ fault: 'staged-owner' }, run.control);
      const loss: { id?: string; stored?: StoredSavedPlan | null } = {};
      const registrations = sourceConformanceRegistrations(declaration, {
        ...openers,
        historyBatch: (caseId) =>
          openMemoryHistoryBatchCase(caseId, mutation.fault, {
            stageProof: mutation.stageProof,
            onStagedLoss: (id, stored) => {
              loss.id = id;
              loss.stored = stored;
            },
          }),
      });
      return Promise.resolve({
        registration: registrations.find(({ caseId }) => caseId === run.caseId),
        report: null as ExecutionReport | null,
        loss,
        control: run.control,
      });
    },
    async exercise(context) {
      if (context.registration === undefined) throw new Error('missing staged-history case');
      context.report = await runCases([context.registration], {
        focus: ['history.batch:interleaved-success-survives'],
      });
      const execution = context.report.cases[0];
      if (!context.control.reached() && execution.status === 'failed')
        throw new Error(execution.failure);
    },
    assert(context) {
      if (context.report === null) throw new Error('staged history assertion ran before exercise');
      const execution = context.report.cases[0];
      if (execution.status !== 'failed')
        throw new Error('staged history disposal mutant did not fail conformance');
      if (execution.assertionPhase !== 'assertion')
        throw new Error(`staged history failed during ${execution.assertionPhase}`);
      const observedFailure = Bun.stripANSI(execution.failure);
      if (context.loss.id !== 'history-interleaved-rollback' || context.loss.stored !== null)
        throw new Error(
          `staged history exact loss was not observed: ${JSON.stringify(context.loss)}`,
        );
      if (
        !observedFailure.includes('history-interleaved-rollback') ||
        !observedFailure.includes('"attempted": null')
      )
        throw new Error(`staged history loss was not exact: ${observedFailure}`);
      throw new Error(execution.failure);
    },
  });
}

const resolvedStepFault = defineFault({
  id: 'break:steps.listByWorkPackage:resolved-scope:stored-value',
  caseId: 'steps.listByWorkPackage:resolved-scope',
  createControl: () => createFaultControl('steps.listByWorkPackage:resolved-scope'),
  mutate(source: MemorySource, control) {
    return withStores(source, {
      steps: replaceMethod(
        source.stores.steps,
        'listByWorkPackage',
        (read) => async (workPackageId) => {
          const selected = await read(workPackageId);
          if (!control.isArmed()) return selected;
          const first = selected.at(0);
          if (first === undefined) throw new Error('resolved step fault requires an actual step');
          first.name = 'faulted current step';
          control.reach('steps.listByWorkPackage:resolved-scope');
          return selected;
        },
      ),
    });
  },
});

const unknownStepFault = defineFault({
  id: 'break:steps.listByWorkPackage:unknown',
  caseId: 'steps.listByWorkPackage:unknown',
  createControl: () => createFaultControl('steps.listByWorkPackage:unknown'),
  mutate(source: MemorySource, control) {
    return withStores(source, {
      steps: replaceMethod(
        source.stores.steps,
        'listByWorkPackage',
        (read) => async (workPackageId) => {
          if (!control.isArmed() || workPackageId !== 'no-such-work-package')
            return read(workPackageId);
          const foreign = await read(DETERMINISTIC_SEED.workPackageIds[1]);
          if (foreign.length !== 2)
            throw new Error('unknown package fault requires two actual foreign steps');
          control.reach('steps.listByWorkPackage:unknown');
          return foreign;
        },
      ),
    });
  },
});

const detachedStepFault = defineFault({
  id: 'break:steps.listByWorkPackage:detached',
  caseId: 'steps.listByWorkPackage:detached',
  createControl: () => createFaultControl('steps.listByWorkPackage:detached'),
  mutate(source: MemorySource, control) {
    let held: Awaited<ReturnType<typeof source.stores.steps.listByWorkPackage>> | undefined;
    return withStores(source, {
      steps: replaceMethod(
        source.stores.steps,
        'listByWorkPackage',
        (read) => async (workPackageId) => {
          if (!control.isArmed() || workPackageId !== DETERMINISTIC_SEED.workPackageIds[0])
            return read(workPackageId);
          if (held !== undefined) {
            control.reach('steps.listByWorkPackage:detached');
            return held;
          }
          held = await read(workPackageId);
          if (held.length !== 2) throw new Error('detachment fault requires two actual steps');
          return held;
        },
      ),
    });
  },
});

const namedFaultVariants = [
  resolvedStepFault,
  historyStagedOwnerFault,
  savedPlanUtf8LengthFault,
  savedPlanHeaderOnlyFault,
  savedPlanAlteredBodyFault,
  savedPlanAlteredHashFault,
  savedPlanPrincipalFault,
  savedPlanUnknownRenameFault,
  savedPlanUnknownDeleteFault,
  priorityFirstRungFault,
  priorityWorkPackageScopeFault,
  markerWorkPackageScopeFault,
  markerLiteralDateFault,
  frozenAcquireFault,
  frozenClearFault,
  actualRemovePairFault,
  actualRemoveFirstCallFault,
  measureSetPairIdentityFault,
  measureSetRecordedAtFault,
  measureMoveOneMetricFault,
  measureMoveRecordedAtFault,
  dependencyIdFault,
  dependencyInputMutationFault,
  directoryAssignmentsOfSubsetFault,
  directoryAssignmentScopeFault,
  dependencyOutgoingOnlyFault,
  dependencyIncompleteSetFault,
  journalRetainedPreconditionsFault,
  journalRestampFlipsFault,
  journalIndependentHistoryFault,
  journalLateOutsideFault,
  journalCollateralActorFault,
  journalReplacementCorruptionFault,
  journalBroadRedoFault,
  journalHistoryPruneFault,
  subtreeDependencyBackingFault,
  subtreeRemovedMeasureFault,
  savedPlanPersistedRefusalFault,
  savedPlanStaleQuotaFault,
  savedPlanSplitWriteFault,
  savedPlanMissingInputFault,
  savedPlanRefusalNoMutationFault,
  savedPlanWindowNoMutationFault,
  savedPlanLateNoMutationFault,
  savedPlanRefusalPrematureFault,
  savedPlanWindowPrematureFault,
  savedPlanLatePrematureFault,
  savedPlanRefusalNoReachFault,
  savedPlanWindowNoReachFault,
  savedPlanLateNoReachFault,
] as const;

describe('memory existing source conformance', () => {
  it('reinjects current step value, unknown-package and detachment faults', async () => {
    const faults = [resolvedStepFault, unknownStepFault, detachedStepFault];
    const proofs = await Promise.all(faults.map((fault) => proveFault(fault)));
    expect(proofs.map(({ kind }) => kind)).toEqual(['observed', 'observed', 'observed']);
    const failures = proofs.map((proof) =>
      proof.kind === 'observed' ? Bun.stripANSI(proof.observedFailure) : '',
    );
    expect(failures[0]).toContain('faulted current step');
    expect(failures[1]).toContain('step-b-dev');
    expect(failures[2]).toContain('Caller mutation');
    const restored = await runCases(existingStoreRegistrations(openers), {
      focus: faults.map(({ caseId }) => caseId),
      declaration,
    });
    expect(restored.cases.map(({ caseId, status }) => ({ caseId, status }))).toEqual(
      faults.map(({ caseId }) => ({ caseId, status: 'passed' })),
    );
  });

  it('certifies current package step reads', async () => {
    const caseIds = SOURCE_CONFORMANCE_CASES.filter((caseId) =>
      caseId.startsWith('steps.listByWorkPackage:'),
    );
    expect(caseIds).toHaveLength(3);
    const report = await runCases(existingStoreRegistrations(openers), {
      focus: caseIds,
      declaration,
    });
    const failure = report.cases.find(({ status }) => status === 'failed');
    if (failure?.status === 'failed') throw new Error(failure.failure);
    expect(report.cases.map(({ caseId, status }) => ({ caseId, status }))).toEqual(
      caseIds.map((caseId) => ({ caseId, status: 'passed' })),
    );
  });

  it('certifies the current birth snapshot and rejects an omitted captured-step reply', async () => {
    const proof = await proveFault(createWorkPackageSnapshotFault);
    expect(proof.kind).toBe('observed');
    if (proof.kind !== 'observed') throw new Error('snapshot reply fault was not observed');
    expect(Bun.stripANSI(proof.observedFailure)).toContain('step-a-dev');
    const caseId = 'workPackages.createWithSteps:catalogue-snapshot';
    const report = await runCases(existingStoreRegistrations(openers), {
      focus: [caseId],
      declaration,
    });
    expect(report.cases).toMatchObject([{ caseId, status: 'passed', executed: true }]);
  });

  it('certifies current package creation with inherited steps', async () => {
    const report = await runCases(existingStoreRegistrations(openers), {
      focus: ['workPackages.create:steps'],
      declaration,
    });
    const failure = report.cases.find(({ status }) => status === 'failed');
    if (failure?.status === 'failed') throw new Error(failure.failure);
    expect(report.cases.map(({ caseId, status }) => ({ caseId, status }))).toEqual([
      { caseId: 'workPackages.create:steps', status: 'passed' },
    ]);
  });

  for (const caseId of SOURCE_CONFORMANCE_CASES.filter((caseId) =>
    /^(measures|measureEstimates|budgets)\.|^directory\.[A-Za-z]*Measure/.test(caseId),
  )) {
    it('certifies current owned-package ' + caseId, async () => {
      const report = await runCases(existingStoreRegistrations(openers), {
        focus: [caseId],
        declaration,
      });
      const failure = report.cases.find(({ status }) => status === 'failed');
      if (failure?.status === 'failed') throw new Error(failure.failure);
      expect(report.cases.map(({ caseId, status }) => ({ caseId, status }))).toEqual([
        { caseId, status: 'passed' },
      ]);
    });
  }

  it('registers every named memory mutation exactly once', () => {
    // Proof: removing the first real fault from the inventory throws a coverage
    // mismatch even though every shared conformance case remains registered.
    expect(() => {
      assertFaultVariantCoverage('memory', namedFaultVariants.slice(1));
    }).toThrow('memory fault variant coverage mismatch');
    assertFaultVariantCoverage('memory', namedFaultVariants);
  });

  it('runs every Task 5.2 journal and plan-event case through the staged memory source', async () => {
    const caseIds = [
      'planEvents.listFor:filters-order',
      'planEvents.pruneOlderThan:strict-cutoff',
      'journal.flip:preconditions',
    ] as const;
    const report = await runCases(existingStoreRegistrations(openers), { focus: caseIds });
    const failure = report.cases.find(({ status }) => status === 'failed');
    if (failure?.status === 'failed') throw new Error(failure.failure);
    expect(report.cases.map(({ caseId, status }) => ({ caseId, status }))).toEqual(
      caseIds.map((caseId) => ({ caseId, status: 'passed' })),
    );
  });

  it('reinjects retained flip preconditions, restamp direction, ignored item filters and inclusive pruning in memory', async () => {
    const proofs = await Promise.all([
      proveFault(journalRetainedPreconditionsFault),
      proveFault(journalRestampFlipsFault),
      proveFault(planEventsIgnoreItemFilterFault),
      proveFault(planEventsInclusivePruneFault),
    ]);
    // Proof: reversing each adapter fault at its production method produced
    // `Expected - 4 / Received + 4`, with four `assertion-passed` outcomes.
    expect(proofs.map(({ kind }) => kind)).toEqual([
      'observed',
      'observed',
      'observed',
      'observed',
    ]);
    const failures = proofs.map((proof) =>
      proof.kind === 'observed' ? Bun.stripANSI(proof.observedFailure) : '',
    );
    expect(failures[0]).toContain(`"work-a-one": 21`);
    expect(failures[0]).toContain(`"work-a-one": 11`);
    expect(failures[1]).toContain(`-         "undone": true`);
    expect(failures[1]).toContain(`+         "undone": false`);
    expect(failures[1]).toContain(`"redoable": true`);
    expect(failures[1]).toContain(`"redoable": false`);
    expect(failures[2]).toContain(`"history-a-101-wide"`);
    expect(failures[2]).toContain(`"history-a-100-a"`);
    expect(failures[3]).toContain(`"deletedCount": 2`);
    expect(failures[3]).toContain(`"deletedCount": 6`);
    expect(failures[3]).toContain(`"history-a-100-z"`);
    expect(failures[3]).toContain(`"history-a-100-m"`);
    expect(failures[3]).toContain(`"history-a-100-a"`);
    expect(failures[3]).toContain(`"history-b-100"`);
  });

  it('refuses Task 5.2 memory faults before complete public mutations', async () => {
    const flipProbe: Task52FlipWindowProbe = { attempts: 0, closeCalls: 0, state: null };
    const pruneProbe: Task52PruneWindowProbe = { attempts: 0, closeCalls: 0, state: null };
    const [flipProof, pruneProof] = await Promise.all([
      proveFault(journalRetainedPreconditionsFault, openConformanceMemorySource, (source) =>
        omitTask52Flip(source, flipProbe),
      ),
      proveFault(planEventsInclusivePruneFault, openConformanceMemorySource, (source) =>
        omitTask52Prune(source, pruneProbe),
      ),
    ]);
    // Proof: reaching either phase without its verified complete mutation changed
    // this list away from the two required `phase-failed` outcomes.
    expect([flipProof.kind, pruneProof.kind]).toEqual(['phase-failed', 'phase-failed']);
    expect(flipProbe).toEqual({
      attempts: 1,
      closeCalls: 1,
      state: {
        entries: [
          [
            task52JournalEntry('flip-target', false, 11, 10),
            task52JournalEntry('flip-peer', false, 12, 11),
          ],
          [task52JournalEntry('flip-other-work-package', false)],
        ],
        states: [
          { undoable: true, redoable: false },
          { undoable: true, redoable: false },
        ],
        history: task52FlipHistory(),
      },
    });
    expect(pruneProbe).toEqual({
      attempts: 1,
      closeCalls: 1,
      state: {
        workPackageAEvents: task52PlanEvents()[0],
        workPackageBEvents: task52PlanEvents()[1],
        journals: task52HistoryJournals(),
      },
    });
  });

  it('refuses incomplete Task 5.2 memory history setup before the item-filter fault reaches', async () => {
    const missingWorkPackageProbe: Task52HistorySetupProbe = {
      attempts: 0,
      closeCalls: 0,
      state: null,
    };
    const missingJournalProbe: Task52HistorySetupProbe = {
      attempts: 0,
      closeCalls: 0,
      state: null,
    };
    const [missingWorkPackageProof, missingJournalProof] = await Promise.all([
      proveFault(planEventsIgnoreItemFilterFault, openConformanceMemorySource, (source) =>
        suppressTask52WorkPackageBAppends(source, missingWorkPackageProbe),
      ),
      proveFault(planEventsIgnoreItemFilterFault, openConformanceMemorySource, (source) =>
        discardTask52JournalsAfterAppend(source, missingJournalProbe),
      ),
    ]);
    // Proof: removing both complete setup guards changed these exact outcomes
    // from two `phase-failed` values to two `observed` values.
    expect([missingWorkPackageProof.kind, missingJournalProof.kind]).toEqual([
      'phase-failed',
      'phase-failed',
    ]);
    expect(missingWorkPackageProbe).toEqual({
      attempts: 3,
      closeCalls: 1,
      state: {
        workPackageAEvents: task52PlanEvents()[0],
        workPackageBEvents: [],
        journals: [task52HistoryJournals()[0], []],
      },
    });
    expect(missingJournalProbe).toEqual({
      attempts: 1,
      closeCalls: 1,
      state: {
        workPackageAEvents: task52PlanEvents()[0],
        workPackageBEvents: task52PlanEvents()[1],
        journals: [[], []],
      },
    });
  });

  it('refuses partial Task 5.2 memory restamp and filtered-read effects before fault reach', async () => {
    const restampProbe: Task52FlipWindowProbe = { attempts: 0, closeCalls: 0, state: null };
    const listProbe: Task52ListWindowProbe = {
      attempts: 0,
      closeCalls: 0,
      returned: null,
      state: null,
    };
    const [restampProof, listProof] = await Promise.all([
      proveFault(journalRestampFlipsFault, openConformanceMemorySource, (source) =>
        omitTask52RestampEffect(source, restampProbe),
      ),
      proveFault(planEventsIgnoreItemFilterFault, openConformanceMemorySource, (source) =>
        partiallyFilterTask52LeakedRead(source, listProbe),
      ),
    ]);
    // Proof: removing the restamp and list complete-effect guards changed both
    // outcomes from `phase-failed` to `observed`.
    expect([restampProof.kind, listProof.kind]).toEqual(['phase-failed', 'phase-failed']);
    expect(restampProbe).toEqual({
      attempts: 1,
      closeCalls: 1,
      state: {
        entries: [
          [
            task52JournalEntry('flip-target', true, 21, 11),
            task52JournalEntry('flip-peer', false, 12, 11),
          ],
          [task52JournalEntry('flip-other-work-package', false)],
        ],
        states: [
          { undoable: true, redoable: true },
          { undoable: true, redoable: false },
        ],
        history: task52FlipHistory(),
      },
    });
    expect(listProbe).toEqual({
      attempts: 1,
      closeCalls: 1,
      returned: [task52PlanEvents()[0][0], task52PlanEvents()[0][4]],
      state: {
        workPackageAEvents: task52PlanEvents()[0],
        workPackageBEvents: task52PlanEvents()[1],
        journals: task52HistoryJournals(),
      },
    });
  });

  it('runs every Task 5.1 journal case through the staged memory source', async () => {
    const caseIds = ['journal.append:history-atomic', 'journal.append:account-redo-depth'] as const;
    const report = await runCases(existingStoreRegistrations(openers), { focus: caseIds });
    const failure = report.cases.find(({ status }) => status === 'failed');
    if (failure?.status === 'failed') throw new Error(failure.failure);
    expect(report.cases.map(({ caseId, status }) => ({ caseId, status }))).toEqual(
      caseIds.map((caseId) => ({ caseId, status: 'passed' })),
    );
  });

  it('reinjects independent history, broad redo clearing and history pruning in memory', async () => {
    const proofs = await Promise.all([
      proveFault(journalIndependentHistoryFault),
      proveFault(journalLateOutsideFault),
      proveFault(journalBroadRedoFault),
      proveFault(journalHistoryPruneFault),
    ]);
    // Proof: removing only the four production-path phase bridges changed this
    // exact list to four `phase-failed` outcomes (`Expected - 4 / Received + 4`).
    expect(proofs.map(({ kind }) => kind)).toEqual([
      'observed',
      'observed',
      'observed',
      'observed',
    ]);
    const failures = proofs.map((proof) =>
      proof.kind === 'observed' ? Bun.stripANSI(proof.observedFailure) : '',
    );
    // Proof: the independently routed target history leaves this complete event
    // absent from work package A after its real journal entry commits.
    expect(failures[0]).toContain(`-       "createdAt": 201,
-       "id": "event-atomic-target",
-       "kind": "rename",
-       "label": "Rename atomic-target",
-       "stepId": null,
-       "userId": "owner-a",
-       "workItemId": "atomic-target-work",
-       "workPackageId": "work-package-a",`);
    // Proof: throwing outside the staged owner leaves this complete entry committed.
    expect(failures[1]).toContain(`+       "id": "atomic-late-target",
+       "inverse": {`);
    // Proof: clearing both actors' redo removes B's complete retained entry.
    expect(failures[2]).toContain(`-       "id": "redo-b",
-       "inverse": {`);
    // Proof: pruning history with the journal removes the complete oldest event.
    expect(failures[3]).toContain(`-     "id": "event-redo-a"`);
  });

  it('refuses to certify a pre-write memory journal failure', async () => {
    const probe: JournalPrewriteProbe = {
      attempts: 0,
      closeCalls: 0,
      entries: null,
      history: null,
    };
    const proof = await proveFault(journalLateOutsideFault, openConformanceMemorySource, (source) =>
      rejectJournalBeforeAppend(source, probe),
    );
    // Proof: reaching before the real target append changed this to observed.
    expect(proof.kind).toBe('phase-failed');
    const [workPackageA, workPackageB] = DETERMINISTIC_SEED.workPackageIds;
    const [actorA, actorB] = DETERMINISTIC_SEED.ownerIds;
    expect(probe).toEqual({
      attempts: 1,
      closeCalls: 1,
      entries: [
        [
          expectedAtomicEntry('atomic-sentinel-a', workPackageA, actorA, 1, 101),
          expectedAtomicEntry('atomic-target', workPackageA, actorA, 2, 201),
        ],
        [expectedAtomicEntry('atomic-sentinel-b', workPackageA, actorB, 1, 102)],
        [expectedAtomicEntry('atomic-other-work-package', workPackageB, actorB, 1, 103)],
      ],
      history: [
        [
          expectedAtomicEvent('atomic-target', workPackageA, actorA, 201),
          expectedAtomicEvent('atomic-sentinel-b', workPackageA, actorB, 102),
          expectedAtomicEvent('atomic-sentinel-a', workPackageA, actorA, 101),
        ],
        [expectedAtomicEvent('atomic-other-work-package', workPackageB, actorB, 103)],
      ],
    });
  });

  it('refuses to observe a reached memory late write with incomplete public history', async () => {
    const probe: JournalIncompleteProbe = {
      attempts: 0,
      closeCalls: 0,
      entries: null,
      history: null,
      independentHistory: null,
    };
    const proof = await proveFault(journalLateOutsideFault, openConformanceMemorySource, (source) =>
      commitJournalWithoutLateHistory(source, probe),
    );
    const [workPackageA, workPackageB] = DETERMINISTIC_SEED.workPackageIds;
    const [actorA, actorB] = DETERMINISTIC_SEED.ownerIds;
    // Proof: removing only the outside-owner complete history prerequisite changed
    // this result to `observed` after the incomplete source committed its three rows.
    expect(proof.kind).toBe('phase-failed');
    expect(probe).toEqual({
      attempts: 1,
      closeCalls: 1,
      entries: [
        [
          expectedAtomicEntry('atomic-sentinel-a', workPackageA, actorA, 1, 101),
          expectedAtomicEntry('atomic-target', workPackageA, actorA, 2, 201),
          expectedAtomicEntry('atomic-late-target', workPackageA, actorA, 3, 202),
        ],
        [expectedAtomicEntry('atomic-sentinel-b', workPackageA, actorB, 1, 102)],
        [expectedAtomicEntry('atomic-other-work-package', workPackageB, actorB, 1, 103)],
      ],
      history: [
        [
          expectedAtomicEvent('atomic-target', workPackageA, actorA, 201),
          expectedAtomicEvent('atomic-sentinel-b', workPackageA, actorB, 102),
          expectedAtomicEvent('atomic-sentinel-a', workPackageA, actorA, 101),
        ],
        [expectedAtomicEvent('atomic-other-work-package', workPackageB, actorB, 103)],
      ],
      independentHistory: [expectedAtomicEvent('atomic-late-target', workPackageA, actorA, 202)],
    });
  });

  it('detects collateral actor deletion, replacement corruption and missing redo setup', async () => {
    const collateral = await proveFault(journalCollateralActorFault);
    const replacement = await proveFault(journalReplacementCorruptionFault);
    const probe = { attempts: 0, closeCalls: 0 };
    const missingRedo = await proveFault(
      journalBroadRedoFault,
      openConformanceMemorySource,
      (source) => skipActorBRedo(source, probe),
    );
    expect([collateral.kind, replacement.kind, missingRedo.kind]).toEqual([
      'observed',
      'observed',
      'phase-failed',
    ]);
    expect(probe).toEqual({ attempts: 1, closeCalls: 1 });
    expect(
      collateral.kind === 'observed' ? Bun.stripANSI(collateral.observedFailure) : '',
    ).toContain(`-       "id": "atomic-sentinel-b",`);
    expect(
      replacement.kind === 'observed' ? Bun.stripANSI(replacement.observedFailure) : '',
    ).toContain(`+         "broken": "replacement inverse",`);
  });

  it('runs every subtree case through the staged memory source', async () => {
    const caseIds = [
      'subtrees.writeMove:parent-position',
      'subtrees.insertSubtree:complete-copy',
      'subtrees.insertSubtree:late-failure',
    ] as const;
    const report = await runCases(existingStoreRegistrations(openers), { focus: caseIds });
    const failure = report.cases.find(({ status }) => status === 'failed');
    if (failure?.status === 'failed') throw new Error(failure.failure);
    expect(report.cases.map(({ caseId, status }) => ({ caseId, status }))).toEqual(
      caseIds.map((caseId) => ({ caseId, status: 'passed' })),
    );
  });

  it('reinjects complete-copy dependency and metric-key faults through memory state', async () => {
    const proofs = await Promise.all([
      proveFault(subtreeDependencyBackingFault),
      proveFault(subtreeRemovedMeasureFault),
    ]);
    // Proof: independently disabling isolation changed the first proof to
    // `assertion-passed`; disabling pair-wide deletion changed the second.
    expect(proofs.map(({ kind }) => kind)).toEqual(['observed', 'observed']);
    const failures = proofs.map((proof) =>
      proof.kind === 'observed' ? Bun.stripANSI(proof.observedFailure) : '',
    );
    // Proof: the isolated dependency fault reaches only after exact prerequisite
    // state, then fails on this signed complete public edge.
    expect(failures[0]).toContain(`-       "id": "subtree-copy-dependency",
-       "predecessorId": "subtree-copy-root",
-       "successorId": "subtree-copy-child",
-       "workPackageId": "work-package-a",
-     },
-     {`);
    // Proof: pair-wide deletion reaches only after exact corrupted state, then
    // loses this signed complete unrequested triple-key survivor.
    expect(failures[1]).toContain(`-     {
-       "metric": "token_actual",
-       "recordedAt": 132,
-       "stepId": "step-a-dev",
-       "value": 102,
-       "workItemId": "work-a-two",
-     },`);
  });

  it('classifies subtree pre-write failures before their real proof phases', async () => {
    const dependencyProbe: SubtreePrewriteProbe = { attempts: 0, closeCalls: 0, state: null };
    const measureProbe: SubtreePrewriteProbe = { attempts: 0, closeCalls: 0, state: null };
    const rollbackProbe: SubtreePrewriteProbe = { attempts: 0, closeCalls: 0, state: null };
    const [dependency, measure, rollback] = await Promise.all([
      proveFault(subtreeDependencyBackingFault, openConformanceMemorySource, (source) =>
        rejectSubtreeBeforeWrite(
          source,
          dependencyProbe,
          'subtree-copy-dependency pre-write rejection',
        ),
      ),
      proveFault(subtreeRemovedMeasureFault, openConformanceMemorySource, (source) =>
        rejectSubtreeBeforeWrite(
          source,
          measureProbe,
          'token_actual value 102 recordedAt 132 pre-write rejection',
        ),
      ),
      proveFault(subtreeRollbackFault, openConformanceMemorySource, (source) =>
        rejectSubtreeBeforeWrite(
          source,
          rollbackProbe,
          'subtree-copy-root subtree-final-satellite pre-write rejection',
        ),
      ),
    ]);

    // Proof: reaching in the outer decorators classified both ID-bearing
    // pre-write errors as observed shared failures instead of phase failures.
    expect([dependency.kind, measure.kind, rollback.kind]).toEqual([
      'phase-failed',
      'phase-failed',
      'phase-failed',
    ]);
    expect([dependencyProbe.attempts, measureProbe.attempts, rollbackProbe.attempts]).toEqual([
      1, 1, 1,
    ]);
    expect([dependencyProbe.closeCalls, measureProbe.closeCalls, rollbackProbe.closeCalls]).toEqual(
      [1, 1, 1],
    );
    for (const probe of [dependencyProbe, measureProbe, rollbackProbe]) {
      if (probe.state === null) throw new Error('subtree pre-write state was not captured');
      assertSeedState(probe.state[0], DETERMINISTIC_SEED, 0);
      assertSeedState(probe.state[1], DETERMINISTIC_SEED, 1);
    }
    if (!('phase' in dependency) || !('phase' in measure) || !('phase' in rollback))
      throw new Error('subtree pre-write proof did not report a phase');
    expect([dependency.phase, measure.phase, rollback.phase]).toEqual([
      'subtrees.insertSubtree:complete-copy:dependencies',
      'subtrees.insertSubtree:complete-copy:removed-measure',
      'subtrees.insertSubtree:late-failure:unstaged',
    ]);
  });

  it('refuses successful incomplete complete-copy prerequisites in memory', async () => {
    const dependencyProbe: SubtreeIncompleteProbe = { attempts: 0, closeCalls: 0, state: null };
    const measureProbe: SubtreeIncompleteProbe = { attempts: 0, closeCalls: 0, state: null };
    const [dependency, measure] = await Promise.all([
      proveFault(subtreeDependencyBackingFault, openConformanceMemorySource, (source) =>
        omitCopiedProgress(source, dependencyProbe),
      ),
      proveFault(subtreeRemovedMeasureFault, openConformanceMemorySource, (source) =>
        omitCopiedProgress(source, measureProbe),
      ),
    ]);

    // Proof: deleting only the two owning assertCompleteStateAlternative calls
    // changed both real successful-incomplete runs from phase-failed to observed.
    expect([dependency.kind, measure.kind]).toEqual(['phase-failed', 'phase-failed']);
    if (dependency.kind !== 'phase-failed' || measure.kind !== 'phase-failed') {
      throw new Error('successful incomplete memory insert reached a proof phase');
    }
    expect([dependency.failure, measure.failure]).toEqual([
      'fault did not reach subtrees.insertSubtree:complete-copy:dependencies',
      'fault did not reach subtrees.insertSubtree:complete-copy:removed-measure',
    ]);
    expect([dependencyProbe.attempts, measureProbe.attempts]).toEqual([1, 1]);
    expect([dependencyProbe.closeCalls, measureProbe.closeCalls]).toEqual([1, 1]);
    if (dependencyProbe.state === null || measureProbe.state === null) {
      throw new Error('successful incomplete memory insertion was not publicly observed');
    }
    const missingProgress = ['subtree-copy-child\u0000step-a-dev'];
    assertCompleteStateAlternative(dependencyProbe.state, DETERMINISTIC_SEED, [
      {
        dependencyIds: ['subtree-copy-dependency'],
        progressKeys: missingProgress,
      },
    ]);
    assertCompleteStateAlternative(measureProbe.state, DETERMINISTIC_SEED, [
      {
        measureKeys: [
          'work-a-two\u0000step-a-dev\u0000token_actual',
          'work-a-two\u0000step-a-dev\u0000hours_actual',
          'work-a-one\u0000step-a-qa\u0000token_estimate',
        ],
        progressKeys: missingProgress,
      },
    ]);
  });

  it('refuses a late proof whose populated estimate prerequisite is missing', async () => {
    const probe = { attempts: 0, closeCalls: 0 };
    const proof = await proveFault(
      subtreeRollbackFault,
      openConformanceMemorySource,
      (source) => observeSubtreeWrites(source, probe),
      async (source) => {
        for (const estimate of subtreeSeedRecords(DETERMINISTIC_SEED).estimates) {
          await source.stores.estimates.remove(
            estimate.workItemId,
            estimate.stepId,
            DETERMINISTIC_SEED.stamps[0],
          );
        }
      },
    );

    // Proof: snapshotting without assertSeedState returned observed;
    // the repaired case refuses the proof before any subtree write can reach.
    expect(proof.kind).toBe('phase-failed');
    if (proof.kind !== 'phase-failed') throw new Error(`expected phase failure, got ${proof.kind}`);
    expect(proof.failure).toBe('fault did not reach subtrees.insertSubtree:late-failure:unstaged');
    expect(probe).toEqual({ attempts: 0, closeCalls: 1 });
  });

  it('rolls back a copied row when its explicit team set is refused', async () => {
    let closeCalls = 0;
    const source = await seedMemorySource(() => {
      const opened = openConformanceMemorySource();
      return {
        ...opened,
        async close() {
          closeCalls += 1;
          await opened.close();
        },
      };
    }, seedSubtreeRecords);
    try {
      const before = await Promise.all(
        DETERMINISTIC_SEED.workPackageIds.map((workPackageId) =>
          readSubtreePublicState(readersOf(source), workPackageId),
        ),
      );
      assertSeedState(before[0], DETERMINISTIC_SEED, 0);
      assertSeedState(before[1], DETERMINISTIC_SEED, 1);
      const copy = completeSubtreeCopy(DETERMINISTIC_SEED);
      const refused: SubtreeCopy = {
        ...copy,
        rows: copy.rows.map((row, index) =>
          index === 0 ? { ...row, teamIds: ['subtree-unknown-team'] } : structuredClone(row),
        ),
      };
      const write = source.insertSubtree(refused, DETERMINISTIC_SEED.stamps[1]);
      expect(write).rejects.toThrow('subtree team is absent');
      await write.catch(() => undefined);
      // The guard-removal proof fails at the rejection above. These assertions
      // cover the guarded operation's complete rollback.
      expect(
        await Promise.all(
          DETERMINISTIC_SEED.workPackageIds.map((workPackageId) =>
            readSubtreePublicState(readersOf(source), workPackageId),
          ),
        ),
      ).toEqual(before);
      expect(closeCalls).toBe(0);
    } finally {
      await source.close();
    }
    expect(closeCalls).toBe(1);
  });

  it('reinjects an unstaged terminal subtree failure through committed memory state', async () => {
    const proof = await proveFault(subtreeRollbackFault);
    // Proof: restoring the staged insert returned `assertion-passed` here.
    expect(proof.kind).toBe('observed');
    if (proof.kind !== 'observed') throw new Error(`expected observed proof, got ${proof.kind}`);
    // Proof: bypassing the staged MemoryState swap failed the complete public
    // snapshot with the escaped `subtree-copy-root` record after the terminal throw.
    expect(Bun.stripANSI(proof.observedFailure)).toContain(`+         "deadline": "2026-09-30",
+         "externalRefs": [],
+         "factEnd": null,
+         "factStart": null,
+         "frozenNumber": "030",
+         "hold": null,
+         "id": "subtree-copy-root",
+         "maxParallel": 2,
+         "name": "Copied root",
+         "notes": "all fields travel",
+         "parentId": null,
+         "position": 20,
+         "priority": 2,
+         "readiness": null,
+         "revision": 0,
+         "serviceId": "service-a",
+         "serviceIds": [],
+         "serviceTeamId": "team-a",
+         "startNoEarlierThan": "2026-09-15",
+         "startNoEarlierThanReason": "contract start",
+         "tagIds": [],
+         "teamIds": [
+           "team-a",
+           "team-b",
+         ],
+         "typeIds": [],
+         "workPackageId": "work-package-a",`);
  });
  it('closes once when ordinary progress companion seeding fails', async () => {
    const probe: MemoryLifecycleProbe = { closeCalls: 0 };
    let failure: unknown;
    try {
      await openMemoryCase('progress', 'progress.set:replace', () =>
        openProgressSeedFailureSource(probe),
      );
    } catch (caught) {
      failure = caught;
    }
    expect(failure).toHaveProperty('message', 'injected progress companion seed failure');
    // Proof: the shared setup owner closes once when the final progress-only
    // seed rejects after the complete base seed has settled.
    expect(probe.closeCalls).toBe(1);
  });

  it('closes once when proof progress companion seeding fails', async () => {
    const probe: MemoryLifecycleProbe = { closeCalls: 0 };
    const proof = await proveFault(progressReplaceFault, () =>
      openProgressSeedFailureSource(probe),
    );

    expect(proof).toEqual({
      kind: 'setup-failed',
      faultId: 'break:progress.set:replace',
      caseId: 'progress.set:replace',
      failure: 'injected progress companion seed failure',
    });
    expect(probe.closeCalls).toBe(1);
  });

  it('preserves progress companion setup and cleanup failures', async () => {
    const probe: MemoryLifecycleProbe = { closeCalls: 0 };
    let failure: unknown;
    try {
      await openMemoryCase('progress', 'progress.set:replace', () =>
        openProgressSeedFailureSource(probe, 'injected progress cleanup failure'),
      );
    } catch (caught) {
      failure = caught;
    }

    expect(failure).toBeInstanceOf(AggregateError);
    expect(failure).toHaveProperty('message', 'memory source setup and cleanup both failed');
    expect((failure as AggregateError).errors.map((member) => String(member))).toEqual([
      'Error: injected progress companion seed failure',
      'Error: injected progress cleanup failure',
    ]);
    expect(probe.closeCalls).toBe(1);
  });

  it('leaves successful progress fixture cleanup to its single teardown', async () => {
    const probe: MemoryLifecycleProbe = { closeCalls: 0 };
    const source = openConformanceMemorySource();
    const fixture = await openMemoryCase('progress', 'progress.set:replace', () => ({
      ...source,
      async close() {
        probe.closeCalls += 1;
        await source.close();
      },
    }));
    expect(probe.closeCalls).toBe(0);
    await fixture.close();
    expect(probe.closeCalls).toBe(1);
  });

  it('closes once when ordinary dependency companion seeding fails', async () => {
    const probe: MemoryLifecycleProbe = { closeCalls: 0 };
    let failure: unknown;
    try {
      await openMemoryCase('dependencies', 'dependencies.add:idempotent-pair', () =>
        openDependencySeedFailureSource(probe),
      );
    } catch (caught) {
      failure = caught;
    }
    expect(failure).toHaveProperty('message', 'injected second dependency survivor seed failure');
    // Proof: when dependency survivor seeding lived outside the setup owner,
    // this late failure left closeCalls at zero.
    expect(probe.closeCalls).toBe(1);
  });

  it('closes once when proof dependency companion seeding fails', async () => {
    const probe: MemoryLifecycleProbe = { closeCalls: 0 };
    const proof = await proveFault(dependencyPairPredicateFault, () =>
      openDependencySeedFailureSource(probe),
    );

    expect(proof).toEqual({
      kind: 'setup-failed',
      faultId: 'break:dependencies.remove:pair',
      caseId: 'dependencies.remove:pair',
      failure: 'injected second dependency survivor seed failure',
    });
    // Proof: the old proof setup seeded survivors after its cleanup owner and
    // reported setup-failed while leaving closeCalls at zero.
    expect(probe.closeCalls).toBe(1);
  });

  it('preserves both memory setup and cleanup failures', async () => {
    const probe: MemoryLifecycleProbe = { closeCalls: 0 };
    let failure: unknown;
    try {
      await openMemoryCase('dependencies', 'dependencies.add:idempotent-pair', () =>
        openDependencySeedFailureSource(probe, 'injected memory cleanup failure'),
      );
    } catch (caught) {
      failure = caught;
    }

    expect(failure).toBeInstanceOf(AggregateError);
    expect(failure).toHaveProperty('message', 'memory source setup and cleanup both failed');
    expect((failure as AggregateError).errors.map((member) => String(member))).toEqual([
      'Error: injected second dependency survivor seed failure',
      'Error: injected memory cleanup failure',
    ]);
    expect(probe.closeCalls).toBe(1);
  });

  it('does not close a successful memory fixture during setup', async () => {
    const probe: MemoryLifecycleProbe = { closeCalls: 0 };
    const source = openConformanceMemorySource();
    const fixture = await openMemoryCase(
      'dependencies',
      'dependencies.add:idempotent-pair',
      () => ({
        ...source,
        async close() {
          probe.closeCalls += 1;
          await source.close();
        },
      }),
    );
    expect(probe.closeCalls).toBe(0);
    await fixture.close();
    expect(probe.closeCalls).toBe(1);
  });

  it('certifies progress replacement, absence, ownership and unknown-step refusal through the real memory Source', async () => {
    const caseIds = [
      'progress.set:replace',
      'progress.remove:absence',
      'progress.moveAll:ownership',
      'progress.set:unknown_step',
    ] as const;
    const report = await runCases(existingStoreRegistrations(openers), {
      focus: caseIds,
      declaration,
    });
    expect(report.cases.map(({ caseId, status }) => ({ caseId, status }))).toEqual(
      caseIds.map((caseId) => ({ caseId, status: 'passed' })),
    );
  });

  it('runs every work-item case through the real memory source', async () => {
    const caseIds = [
      'workItems.insert:respace',
      'workItems.patch:refusal-atomic',
      'workItems.remove:promotion',
      'workItems.setFrozenNumbers:clear',
    ] as const;
    const report = await runCases(existingStoreRegistrations(openers), { focus: caseIds });

    expect(report.cases.map(({ caseId, status }) => ({ caseId, status }))).toEqual(
      caseIds.map((caseId) => ({ caseId, status: 'passed' })),
    );
  });

  it('executes the installed Memory Source space round-trip as an offered capability', async () => {
    const report = await runCases(sourceConformanceRegistrations(declaration, sourceOpeners), {
      focus: ['spaces.create:scoped-round-trip'],
      declaration,
    });
    for (const execution of report.cases)
      if (execution.status === 'failed') throw new Error(execution.failure);
    expect(
      report.cases.map(({ caseId, status, executed }) => ({ caseId, status, executed })),
    ).toEqual([{ caseId: 'spaces.create:scoped-round-trip', status: 'passed', executed: true }]);
  });

  it('executes configuration reference refusals on the actual Memory Source', async () => {
    const report = await runCases(existingStoreRegistrations(openers), {
      focus: ['capacity.set:missing-reference', 'priorityBands.replace:missing-work-package'],
    });
    expect(report.cases.map(({ caseId, status }) => ({ caseId, status }))).toEqual([
      { caseId: 'capacity.set:missing-reference', status: 'passed' },
      { caseId: 'priorityBands.replace:missing-work-package', status: 'passed' },
    ]);
  });

  it('certifies the sparse step parallelism source inventory', async () => {
    const report = await runCases(existingStoreRegistrations(openers), {
      focus: ['stepParallels.set:sparse-replace-remove'],
    });
    expect(report.cases.map(({ status }) => status)).toEqual(['passed']);
  });

  it('certifies the persisted blockage port', async () => {
    const report = await runCases(existingStoreRegistrations(openers), {
      focus: ['blockages.set:read-remove'],
    });
    expect(report.cases.map(({ status }) => status)).toEqual(['passed']);
  });

  it('runs every offered existing case and reports the remaining absent-family declarations', async () => {
    const registrations = sourceConformanceRegistrations(declaration, sourceOpeners);
    const expected = expectedCasesFor(declaration.historyAdmission);
    const report = await runCases(registrations, { declaration });
    const expectedKeys = expected.map(({ family, caseId }) => `${family}:${caseId}`).toSorted();

    expect(report.kind).toBe('full');
    // Proof: the retired eight-character source literal failed this full Git
    // revision assertion before the certificate could print stale metadata.
    expect(declaration.revision).toMatch(/^[0-9a-f]{40}(?:-dirty)?$/);
    printCertification({ declaration, registrations, report });
    expect(registrations.map(({ family, caseId }) => `${family}:${caseId}`).toSorted()).toEqual(
      expectedKeys,
    );
    expect(report.cases.map(({ family, caseId }) => `${family}:${caseId}`).toSorted()).toEqual(
      expectedKeys,
    );
    expect(
      report.cases
        .filter(({ status }) => status === 'passed')
        .map(({ caseId }) => caseId)
        .toSorted(),
    ).toEqual(
      expected
        .map(({ caseId }) => caseId)
        .filter(
          (caseId) =>
            caseId !== 'livePlans.read:legacy-and-absence' &&
            caseId !== 'workPackageRanks.orderIn:scoped-move' &&
            caseId !== 'accessDecisions.effectiveRoleAt:grant-reaches-package',
        )
        .toSorted(),
    );
    expect(failedCase(report, 'livePlans.read:legacy-and-absence')).toMatchObject({
      family: 'livePlans',
      caseId: 'livePlans.read:legacy-and-absence',
      status: 'not-offered',
      executed: false,
    });
    expect(failedCase(report, 'workPackageRanks.orderIn:scoped-move')).toMatchObject({
      family: 'workPackageRanks',
      caseId: 'workPackageRanks.orderIn:scoped-move',
      status: 'not-offered',
      executed: false,
    });
    expect(
      failedCase(report, 'accessDecisions.effectiveRoleAt:grant-reaches-package'),
    ).toMatchObject({
      family: 'accessDecisions',
      caseId: 'accessDecisions.effectiveRoleAt:grant-reaches-package',
      status: 'not-offered',
      executed: false,
    });
  });

  it('Task 6.5 rejects history routed through the held command coordinator', async () => {
    const registrations = sourceConformanceRegistrations(declaration, {
      ...openers,
      historyBatch: (caseId) => openMemoryHistoryBatchCase(caseId, 'command-coordinator'),
    });
    const report = await runCases(registrations, {
      focus: ['history.batch:independent-commit'],
    });

    expect(report.cases[0]?.status).toBe('failed');
    if (report.cases[0]?.status !== 'failed') throw new Error('command coordinator fault passed');
    // Proof: routing the exact real history write through the held command owner
    // produced `pending`; cleanup released and drained it before this failure.
    expect(Bun.stripANSI(report.cases[0].failure)).toContain('pending');
  });

  it('Task 6.5 reads back a memory write that falsely reports success', async () => {
    const registrations = sourceConformanceRegistrations(declaration, {
      ...openers,
      historyBatch: (caseId) => openMemoryHistoryBatchCase(caseId, 'claimed-write-without-state'),
    });
    const report = await runCases(registrations, {
      focus: ['history.batch:interleaved-success-survives'],
    });

    expect(report.cases[0]?.status).toBe('failed');
    if (report.cases[0]?.status !== 'failed') throw new Error('suppressed memory write passed');
    // Proof: suppressing the real state replacement after the exact callback still
    // returned `written`; the exact-ID public read observed `null` after rollback.
    expect(Bun.stripANSI(report.cases[0].failure)).toContain('history-interleaved-rollback');
    expect(Bun.stripANSI(report.cases[0].failure)).toContain('null');
  });

  it('Task 6.5 rejects history stored in a rolled-back command stage', async () => {
    const proof = await proveStagedHistoryFault(historyStagedOwnerFault);
    if (proof.kind !== 'observed')
      throw new Error(`staged history proof: ${JSON.stringify(proof)}`);
    expect(proof.kind).toBe('observed');
    expect(Bun.stripANSI(proof.observedFailure)).toContain('history-interleaved-rollback');
    expect(Bun.stripANSI(proof.observedFailure)).toContain('"attempted": null');

    const wrongBodyFault = defineFault({
      ...historyStagedOwnerFault,
      mutate: (_mutation: StagedHistoryMutation, control) => ({
        fault: 'staged-owner-wrong-body' as const,
        stageProof: control,
      }),
    });
    const wrongBodyProof = await proveStagedHistoryFault(wrongBodyFault);
    // Proof: an exact-body prerequisite adversary is phase-failed before reach,
    // while the real disposal mutant reaches only after a complete `written` plan
    // and is observed through the exact post-settlement public-read loss above.
    expect(wrongBodyProof.kind).toBe('phase-failed');
    if (wrongBodyProof.kind !== 'phase-failed')
      throw new Error(`wrong staged body was ${wrongBodyProof.kind}`);
    expect(Bun.stripANSI(wrongBodyProof.failure)).toContain('wrong-stage-body');
  });

  it('Task 6.5 terminates failed memory batch admission and cleanup', async () => {
    const unhandled: unknown[] = [];
    const observeUnhandled = (reason: unknown) => {
      unhandled.push(reason);
    };
    process.on('unhandledRejection', observeUnhandled);
    const observations: {
      rejectAt: 'update' | 'readback' | 'settlement';
      closeCalls: number;
      status: string | undefined;
      phase: string | undefined;
      failure: string;
    }[] = [];
    try {
      for (const rejectAt of ['update', 'readback', 'settlement'] as const) {
        let closeCalls = 0;
        const registrations = sourceConformanceRegistrations(declaration, {
          ...openers,
          historyBatch: (caseId) =>
            openMemoryHistoryBatchCase(caseId, undefined, {
              rejectAt,
              openSource: () => {
                const source = openConformanceMemorySource();
                return {
                  ...source,
                  async close() {
                    closeCalls += 1;
                    await source.close();
                    if (rejectAt === 'settlement')
                      throw new Error('injected memory history cleanup failure');
                  },
                };
              },
            }),
        });
        const terminal = await Promise.race([
          runCases(registrations, { focus: ['history.batch:independent-rollback'] }),
          new Promise<'timed-out'>((resolve) => {
            setTimeout(() => {
              resolve('timed-out');
            }, 250);
          }),
        ]);
        if (terminal === 'timed-out') throw new Error(`${rejectAt} admission did not terminate`);
        const execution = terminal.cases[0];
        observations.push({
          rejectAt,
          closeCalls,
          status: execution.status,
          phase: execution.status === 'failed' ? execution.assertionPhase : undefined,
          failure: execution.status === 'failed' ? execution.failure : '',
        });
      }
      await Promise.resolve();
    } finally {
      process.off('unhandledRejection', observeUnhandled);
    }
    // Proof: restoring either admission's unconditional `await entered` made its
    // bounded row time out. Omitting or duplicating the fixture's `source.close()`
    // call made this actual-close oracle receive 0 or 2 instead of 1.
    expect(
      observations.map(({ rejectAt, closeCalls, status, phase }) => ({
        rejectAt,
        closeCalls,
        status,
        phase,
      })),
    ).toEqual([
      { rejectAt: 'update', closeCalls: 1, status: 'failed', phase: 'assertion' },
      { rejectAt: 'readback', closeCalls: 1, status: 'failed', phase: 'assertion' },
      { rejectAt: 'settlement', closeCalls: 1, status: 'failed', phase: 'cleanup' },
    ]);
    expect(observations[2]?.failure).toContain('injected memory history settlement failure');
    expect(observations[2]?.failure).toContain(
      'cleanup failed: injected memory history cleanup failure',
    );
    expect(unhandled).toEqual([]);
  });

  it('Task 6.3 observes each saved-plan capture boundary fault and reversals', async () => {
    const faults: readonly Fault<MemorySource>[] = [
      captureCompleteFault,
      captureMissingFault,
      captureDetachedFault,
    ];
    const closeCalls = faults.map(() => 0);
    const proofs = await Promise.all(
      faults.map((fault, index) =>
        proveFault(fault, openConformanceMemorySource, (source) => ({
          ...source,
          async close() {
            closeCalls[index] += 1;
            await source.close();
          },
        })),
      ),
    );
    expect(proofs.map(({ kind }) => kind)).toEqual(['observed', 'observed', 'observed']);
    expect(closeCalls).toEqual([1, 1, 1]);
    const failures = proofs.map((proof) =>
      proof.kind === 'observed' ? Bun.stripANSI(proof.observedFailure) : '',
    );
    expect(failures[0]).toContain('capture-tag-only');
    expect(failures[0]).toContain('tag-a');
    expect(failures[1]).toContain('capture-work-package-missing');
    expect(failures[1]).toContain('missing: null');
    expect(failures[1]).toContain('workPackageB');
    expect(failures[2]).toContain('capture-tag-only');
    expect(failures[2]).toContain('workPackageB');
    expect(failures[2]).toContain('work-package-b');

    const neutralFaults: readonly Fault<MemorySource>[] = [
      defineFault({
        ...captureCompleteFault,
        mutate: (source, control) => captureFaultSource(source, control, 'complete', false),
      }),
      defineFault({
        ...captureMissingFault,
        mutate: (source, control) => captureFaultSource(source, control, 'missing', false),
      }),
      defineFault({
        ...captureDetachedFault,
        mutate: (source, control) => captureFaultSource(source, control, 'detached', false),
      }),
    ];
    const neutralProofs = await Promise.all(neutralFaults.map((fault) => proveFault(fault)));
    // Proof: neutralizing only each mutation while retaining the complete real
    // read and named reach changes every observed negative to assertion-passed.
    expect(neutralProofs.map(({ kind }) => kind)).toEqual([
      'assertion-passed',
      'assertion-passed',
      'assertion-passed',
    ]);

    const noReachFaults: readonly Fault<MemorySource>[] = [
      defineFault({
        id: captureCompleteFault.id,
        caseId: captureCompleteFault.caseId,
        createControl: () => createFaultControl('saved-plan-capture:complete:no-reach'),
        mutate(source: MemorySource) {
          const muted = captureCompleteFault.createControl();
          muted.arm();
          return captureFaultSource(source, muted, 'complete');
        },
      }),
      defineFault({
        id: captureMissingFault.id,
        caseId: captureMissingFault.caseId,
        createControl: () => createFaultControl('saved-plan-capture:missing:no-reach'),
        mutate(source: MemorySource) {
          const muted = captureMissingFault.createControl();
          muted.arm();
          return captureFaultSource(source, muted, 'missing');
        },
      }),
      defineFault({
        id: captureDetachedFault.id,
        caseId: captureDetachedFault.caseId,
        createControl: () => createFaultControl('saved-plan-capture:detached:no-reach'),
        mutate(source: MemorySource) {
          const muted = captureDetachedFault.createControl();
          muted.arm();
          return captureFaultSource(source, muted, 'detached');
        },
      }),
    ];
    const noReachProofs = await Promise.all(noReachFaults.map((fault) => proveFault(fault)));
    // Proof: retaining each corruption while suppressing only its named reach
    // classifies all three as phase-failed instead of accepting the assertion.
    expect(noReachProofs.map(({ kind }) => kind)).toEqual([
      'phase-failed',
      'phase-failed',
      'phase-failed',
    ]);

    const suppressed = [
      { fault: captureCompleteFault, targetId: 'work-package-a', attempts: 0, closeCalls: 0 },
      {
        fault: captureMissingFault,
        targetId: 'capture-work-package-missing',
        attempts: 0,
        closeCalls: 0,
      },
      { fault: captureDetachedFault, targetId: 'work-package-a', attempts: 0, closeCalls: 0 },
    ];
    const suppressedProofs = await Promise.all(
      suppressed.map((probe) =>
        proveFault(probe.fault, openConformanceMemorySource, (source) =>
          rejectCaptureRead(source, probe.targetId, probe),
        ),
      ),
    );
    // Proof: suppressing the real operation cannot certify a value-boundary
    // mutant; all three fail before reach and still close their source once.
    expect(suppressedProofs.map(({ kind }) => kind)).toEqual([
      'phase-failed',
      'phase-failed',
      'phase-failed',
    ]);
    expect(suppressed.map(({ attempts, closeCalls }) => ({ attempts, closeCalls }))).toEqual([
      { attempts: 1, closeCalls: 1 },
      { attempts: 1, closeCalls: 1 },
      { attempts: 1, closeCalls: 1 },
    ]);

    const preconditionFault = defineFault({
      ...captureCompleteFault,
      mutate(source: MemorySource, control) {
        const incomplete = withSavedPlanCapture(source, {
          async readPlanInput(workPackageId) {
            const capture = await source.history.savedPlanCapture.readPlanInput(workPackageId);
            return workPackageId === 'work-package-a' && capture !== null
              ? { ...capture, tags: [] }
              : capture;
          },
        });
        return captureFaultSource(incomplete, control, 'complete');
      },
    });
    const preconditionProof = await proveFault(preconditionFault);
    // Proof: removing the expected directory before the complete mutant's
    // prerequisite check classifies the run as phase-failed without reach.
    expect(preconditionProof).toEqual({
      kind: 'phase-failed',
      faultId: captureCompleteFault.id,
      caseId: captureCompleteFault.caseId,
      phase: 'saved-plan-capture:complete:omit-tags',
      failure: 'fault did not reach saved-plan-capture:complete:omit-tags',
    });

    const wrongTargetFaults: readonly Fault<MemorySource>[] = [
      {
        ...captureCompleteFault,
        mutate: (source, control) =>
          captureFaultSource(source, control, 'complete', true, 'work-package-never-read'),
      },
      {
        ...captureMissingFault,
        mutate: (source, control) =>
          captureFaultSource(source, control, 'missing', true, 'work-package-never-read'),
      },
      {
        ...captureDetachedFault,
        mutate: (source, control) =>
          captureFaultSource(source, control, 'detached', true, 'work-package-never-read'),
      },
    ];
    const wrongTargetCloseCalls = wrongTargetFaults.map(() => 0);
    const wrongTargetProofs = await Promise.all(
      wrongTargetFaults.map((fault, index) =>
        proveFault(fault, openConformanceMemorySource, (source) => ({
          ...source,
          async close() {
            wrongTargetCloseCalls[index] += 1;
            await source.close();
          },
        })),
      ),
    );
    // Proof: targeting an unrelated work package leaves the shared cases healthy,
    // so every fault remains unreached and each owned fixture closes once.
    expect(wrongTargetProofs.map(({ kind }) => kind)).toEqual([
      'phase-failed',
      'phase-failed',
      'phase-failed',
    ]);
    expect(wrongTargetCloseCalls).toEqual([1, 1, 1]);

    const cleanupFault = defineFault({
      ...captureCompleteFault,
      mutate(source: MemorySource, control) {
        const corrupted = captureFaultSource(source, control, 'complete');
        return {
          ...corrupted,
          async close() {
            await corrupted.close();
            throw new Error('injected memory capture cleanup failure after assertion');
          },
        };
      },
    });
    const cleanupProof = await proveFault(cleanupFault);
    // Proof: a close rejection after the complete assertion fails preserves
    // both causes in operation-then-cleanup order and cannot count as observed.
    expect(cleanupProof.kind).toBe('phase-failed');
    if (cleanupProof.kind !== 'phase-failed') throw new Error('cleanup was accepted as proof');
    expect(Bun.stripANSI(cleanupProof.failure)).toContain('capture-tag-only');
    expect(cleanupProof.failure).toContain(
      'cleanup failed: injected memory capture cleanup failure after assertion',
    );
  });

  it('Task 6.3 capture enrichment failures remain cleanup-owned', async () => {
    let closeCalls = 0;
    const openCounted = () => {
      const source = openConformanceMemorySource();
      return {
        ...source,
        async close() {
          closeCalls += 1;
          await source.close();
          throw new Error('injected memory capture cleanup failure');
        },
      };
    };
    let failure: unknown;
    try {
      await seedMemorySource(openCounted, async (source) => {
        const capacity = replaceMethod(source.stores.capacity, 'set', (set) => {
          return (workPackageId, teamId, size, stamp) =>
            workPackageId === 'work-package-a' && teamId === 'team-b'
              ? Promise.reject(new Error('injected capture capacity setup failure'))
              : set(workPackageId, teamId, size, stamp);
        });
        await seedCapture(source, { ...source.stores, capacity });
      });
    } catch (cause) {
      failure = cause;
    }
    expect(failure).toBeInstanceOf(AggregateError);
    expect(failure).toHaveProperty('errors', [
      new Error('injected capture capacity setup failure'),
      new Error('injected memory capture cleanup failure'),
    ]);
    expect(closeCalls).toBe(1);
  });

  it('Task 6.3 rejects non-null real missing captures before fault reach', async () => {
    let unknownReads = 0;
    let closeCalls = 0;
    let realMissing: PlanInputReads | null | undefined;
    let workPackageA: PlanInputReads | null = null;
    let workPackageB: PlanInputReads | null = null;
    const fault = defineFault({
      ...captureMissingFault,
      mutate(source: MemorySource, control) {
        const invalid = withSavedPlanCapture(source, {
          async readPlanInput(workPackageId) {
            const captured = await source.history.savedPlanCapture.readPlanInput(workPackageId);
            if (workPackageId !== 'capture-work-package-missing') return captured;
            unknownReads += 1;
            realMissing = captured;
            [workPackageA, workPackageB] = await Promise.all([
              source.history.savedPlanCapture.readPlanInput('work-package-a'),
              source.history.savedPlanCapture.readPlanInput('work-package-b'),
            ]);
            return emptyMissingCapture();
          },
        });
        return captureFaultSource(invalid, control, 'missing');
      },
    });
    const proof = await proveFault(fault, openConformanceMemorySource, (source) => ({
      ...source,
      async close() {
        closeCalls += 1;
        await source.close();
      },
    }));
    // Proof: removing the missing-null guard changed this source-specific
    // reversal from phase-failed to observed; the real unknown read was the
    // only unknown attempt and complete A/B state remained independently readable.
    expect(proof).toEqual({
      kind: 'phase-failed',
      faultId: captureMissingFault.id,
      caseId: captureMissingFault.caseId,
      phase: 'saved-plan-capture:missing:empty-capture',
      failure: 'fault did not reach saved-plan-capture:missing:empty-capture',
    });
    expect({ unknownReads, realMissing, closeCalls }).toEqual({
      unknownReads: 1,
      realMissing: null,
      closeCalls: 1,
    });
    expect(optionalCaptureMatchesOracle(workPackageA, 0)).toBe(true);
    expect(optionalCaptureMatchesOracle(workPackageB, 1)).toBe(true);
  });

  it('Task 6.3 proves the detached second-read prerequisite and ordinal', async () => {
    let targetReads = 0;
    let closeCalls = 0;
    let mutationObserved = false;
    let firstTags: readonly { readonly id: string; readonly name: string }[] | null = null;
    let firstCapture: PlanInputReads | null = null;
    let firstSnapshot: ReturnType<typeof observePlanInput> | null = null;
    let secondCapture: PlanInputReads | null = null;
    let workPackageB: PlanInputReads | null = null;
    const incompleteFault = defineFault({
      ...captureDetachedFault,
      mutate(source: MemorySource, control) {
        const incomplete = withSavedPlanCapture(source, {
          async readPlanInput(workPackageId) {
            if (workPackageId !== 'work-package-a')
              return source.history.savedPlanCapture.readPlanInput(workPackageId);
            targetReads += 1;
            if (targetReads === 2) mutationObserved = firstTags?.length === 0;
            const captured = await source.history.savedPlanCapture.readPlanInput(workPackageId);
            if (captured === null) return null;
            if (targetReads === 1) {
              firstTags = captured.tags;
              firstCapture = captured;
              firstSnapshot = observePlanInput(captured);
              return captured;
            }
            secondCapture = captured;
            workPackageB = await source.history.savedPlanCapture.readPlanInput('work-package-b');
            return { ...captured, tags: [] };
          },
        });
        return captureFaultSource(incomplete, control, 'detached');
      },
    });
    const incompleteProof = await proveFault(
      incompleteFault,
      openConformanceMemorySource,
      (source) => ({
        ...source,
        async close() {
          closeCalls += 1;
          await source.close();
        },
      }),
    );
    // Proof: removing the pristine second-capture guard changed this reversal
    // from phase-failed to observed after two target calls and caller mutation.
    expect(incompleteProof).toMatchObject({
      kind: 'phase-failed',
      faultId: captureDetachedFault.id,
      caseId: captureDetachedFault.caseId,
      phase: 'saved-plan-capture:detached:shared-tags',
      failure: 'fault did not reach saved-plan-capture:detached:shared-tags',
    });
    expect({ targetReads, mutationObserved, closeCalls }).toEqual({
      targetReads: 2,
      mutationObserved: true,
      closeCalls: 1,
    });
    expect(captureObservationMatchesOracle(firstSnapshot, 0)).toBe(true);
    expect(optionalCaptureMatchesOracle(firstCapture, 0)).toBe(false);
    expect(optionalCaptureMatchesOracle(secondCapture, 0)).toBe(true);
    expect(optionalCaptureMatchesOracle(workPackageB, 1)).toBe(true);
  });

  it('Task 6.3 requires the second real detached read before fault reach', async () => {
    let targetReads = 0;
    let closeCalls = 0;
    let mutationObserved = false;
    let firstTags: readonly { readonly id: string; readonly name: string }[] | null = null;
    let firstCapture: PlanInputReads | null = null;
    let firstSnapshot: ReturnType<typeof observePlanInput> | null = null;
    let workPackageB: PlanInputReads | null = null;
    const refusalProof = await proveFault(
      captureDetachedFault,
      openConformanceMemorySource,
      (source) =>
        withSavedPlanCapture(
          {
            ...source,
            async close() {
              closeCalls += 1;
              await source.close();
            },
          },
          {
            async readPlanInput(workPackageId) {
              if (workPackageId !== 'work-package-a')
                return source.history.savedPlanCapture.readPlanInput(workPackageId);
              targetReads += 1;
              if (targetReads === 1) {
                const captured = await source.history.savedPlanCapture.readPlanInput(workPackageId);
                if (captured !== null) {
                  firstTags = captured.tags;
                  firstCapture = captured;
                  firstSnapshot = observePlanInput(captured);
                }
                return captured;
              }
              mutationObserved = firstTags?.length === 0;
              workPackageB = await source.history.savedPlanCapture.readPlanInput('work-package-b');
              throw new Error('injected second memory capture refusal');
            },
          },
        ),
    );
    // Proof: substituting a clone of the first capture for the second real call
    // made this proof observed with targetReads 1; refusal at ordinal two makes
    // the required operation phase-failed while preserving complete public state.
    expect(refusalProof).toMatchObject({
      kind: 'phase-failed',
      faultId: captureDetachedFault.id,
      caseId: captureDetachedFault.caseId,
      phase: 'saved-plan-capture:detached:shared-tags',
      failure: 'fault did not reach saved-plan-capture:detached:shared-tags',
    });
    expect({ targetReads, mutationObserved, closeCalls }).toEqual({
      targetReads: 2,
      mutationObserved: true,
      closeCalls: 1,
    });
    expect(captureObservationMatchesOracle(firstSnapshot, 0)).toBe(true);
    expect(optionalCaptureMatchesOracle(firstCapture, 0)).toBe(false);
    expect(optionalCaptureMatchesOracle(workPackageB, 1)).toBe(true);
  });

  it('Task 6.3 rejects an omitted capture-only directory before fault reach', async () => {
    let closeCalls = 0;
    const openCounted = () => {
      const source = openConformanceMemorySource();
      return {
        ...source,
        async close() {
          closeCalls += 1;
          await source.close();
        },
      };
    };
    let failure: unknown;
    try {
      await seedMemorySource(openCounted, async (source) => {
        const directory = replaceMethod(source.stores.directory, 'addTag', (addTag) => {
          return (tag, stamp) =>
            tag.id === 'capture-tag-only' ? Promise.resolve(tag) : addTag(tag, stamp);
        });
        await seedCapture(source, { ...source.stores, directory });
      });
    } catch (cause) {
      failure = cause;
    }
    // Proof: omitting only the real capture-only tag write fails the complete
    // public seed snapshot and the source still closes exactly once.
    expect(Bun.stripANSI(String(failure))).toContain('capture-tag-only');
    expect(closeCalls).toBe(1);
  });

  it('Task 6.4 observes outside-epoch directory tearing and its reversals', async () => {
    let closeCalls = 0;
    const proof = await proveCoherentCaptureFault(captureCoherentFault, (source) => ({
      ...source,
      async close() {
        closeCalls += 1;
        await source.close();
      },
    }));
    expect(proof.kind).toBe('observed');
    if (proof.kind !== 'observed') throw new Error('coherent tearing was not observed');
    expect(proof.phase).toBe('saved-plan-capture:coherent:directory-outside-epoch');
    expect(Bun.stripANSI(proof.observedFailure)).toContain('Tag after interleave');
    expect(Bun.stripANSI(proof.observedFailure)).toContain('Tag 1');
    expect(closeCalls).toBe(1);

    const neutral = defineFault({
      ...captureCoherentFault,
      mutate: (source: MemorySource, control) => coherentCaptureFaultSource(source, control, false),
    });
    const neutralProof = await proveCoherentCaptureFault(neutral);
    // Proof: retaining the real held capture, committed writer, outside-epoch
    // public reads and exact reach while removing only the torn return passes.
    expect(neutralProof.kind).toBe('assertion-passed');

    const noReach = defineFault({
      id: captureCoherentFault.id,
      caseId: captureCoherentFault.caseId,
      createControl: () => createFaultControl('saved-plan-capture:coherent:no-reach'),
      mutate(source: MemorySource) {
        const muted = captureCoherentFault.createControl();
        muted.arm();
        return coherentCaptureFaultSource(source, muted);
      },
    });
    const noReachProof = await proveCoherentCaptureFault(noReach);
    // Proof: retaining the torn public return while suppressing only the named
    // reach is phase-failed and cannot certify the shared assertion failure.
    expect(noReachProof.kind).toBe('phase-failed');

    const incomplete = defineFault({
      ...captureCoherentFault,
      mutate(source: MemorySource, control) {
        const incompleteSource = withSavedPlanCapture(source, {
          async readPlanInput(workPackageId) {
            const captured = await source.history.savedPlanCapture.readPlanInput(workPackageId);
            return workPackageId === 'work-package-a' && captured !== null
              ? { ...captured, tags: [] }
              : captured;
          },
        });
        return coherentCaptureFaultSource(incompleteSource, control);
      },
    });
    const incompleteProof = await proveCoherentCaptureFault(incomplete);
    // Proof: weakening the complete before-state guard changed this prerequisite
    // mutant to observed; with the guard it remains phase-failed before reach.
    expect(incompleteProof.kind).toBe('phase-failed');

    let wrongTargetCloseCalls = 0;
    const wrongTarget = defineFault({
      ...captureCoherentFault,
      mutate: (source: MemorySource, control) =>
        coherentCaptureFaultSource(source, control, true, 'work-package-b'),
    });
    const wrongTargetProof = await proveCoherentCaptureFault(wrongTarget, (source) => ({
      ...source,
      async close() {
        wrongTargetCloseCalls += 1;
        await source.close();
      },
    }));
    expect({ kind: wrongTargetProof.kind, wrongTargetCloseCalls }).toEqual({
      kind: 'phase-failed',
      wrongTargetCloseCalls: 1,
    });

    let writerFailureCloseCalls = 0;
    const writerFailureProof = await proveCoherentCaptureFault(
      captureCoherentFault,
      (source) => ({
        ...source,
        async close() {
          writerFailureCloseCalls += 1;
          await source.close();
        },
      }),
      () => Promise.reject(new Error('injected coherent memory writer failure')),
    );
    // Proof: rejecting the writer while capture is held releases and drains the
    // real capture, closes once, and never accepts a coherence assertion as proof.
    expect({ kind: writerFailureProof.kind, writerFailureCloseCalls }).toEqual({
      kind: 'phase-failed',
      writerFailureCloseCalls: 1,
    });
  });

  it('Task 6.4 capture failure cannot revoke an independent committed memory writer', async () => {
    let enter: () => void = () => undefined;
    let release: () => void = () => undefined;
    let closeCalls = 0;
    let didEnter = false;
    const entered = new Promise<void>((resolve) => {
      enter = resolve;
    });
    const released = new Promise<void>((resolve) => {
      release = resolve;
    });
    const source = await seedMemorySource(
      () =>
        conformanceMemorySource(
          openMemorySourceWithCaptureReadSeam({
            async afterFirstRead({ workPackageId, workPackage }) {
              if (workPackageId !== 'work-package-a' || didEnter) return;
              if (
                workPackage.id !== workPackageId ||
                workPackage.name !== 'Captured work package A'
              )
                throw new Error('memory rollback probe reached before the real first read');
              didEnter = true;
              enter();
              await released;
              throw new Error('injected memory capture failure after independent writer');
            },
          }),
        ),
      async (seeded) => seedCapture(seeded),
    );
    const held = source.history.savedPlanCapture.readPlanInput('work-package-a');
    await entered;
    const change = await changeMemoryCaptureDirectory(source);
    release();
    let captureFailure: unknown;
    try {
      await held;
    } catch (cause) {
      captureFailure = cause;
    }
    expect((captureFailure as Error | undefined)?.message).toBe(
      'injected memory capture failure after independent writer',
    );
    const after = await source.history.savedPlanCapture.readPlanInput('work-package-a');
    expect(change.tag).toMatchObject({ ok: true });
    expect(change.person).toMatchObject({ ok: true });
    expect(after === null ? false : captureMatchesOracle(after, 0, 'after')).toBe(true);
    await Promise.resolve(source.close());
    closeCalls += 1;
    // Proof: coupling the writer to a rolled-back command stage restores the
    // complete before directory here; the committed writer survives capture failure.
    expect({ didEnter, closeCalls }).toEqual({ didEnter: true, closeCalls: 1 });
  });

  it('Task 6.4 rejects capture and writer work in one staged memory owner', async () => {
    const source = await seedMemorySource(openConformanceMemorySource, async (seeded) => {
      await seedCapture(seeded);
    });
    let reached = false;
    let failure: unknown;
    try {
      await source.captureWithStagedDirectoryRollback(
        'work-package-a',
        { at: 600, by: 'owner-b' },
        ({ workPackage, tag, person, tags, people }) => {
          reached =
            workPackage.id === 'work-package-a' &&
            workPackage.name === 'Captured work package A' &&
            tag.ok &&
            tag.tag.name === 'Tag after interleave' &&
            person.ok &&
            person.person.teamIds.length === 1 &&
            person.person.teamIds[0] === 'team-a' &&
            tags.some(({ id, name }) => id === 'tag-a' && name === 'Tag after interleave') &&
            people.some(
              ({ id, teamIds }) =>
                id === 'capture-person-unassigned' &&
                teamIds.length === 1 &&
                teamIds[0] === 'team-a',
            );
          if (!reached) throw new Error('staged memory owner did not establish after state');
        },
      );
    } catch (cause) {
      failure = cause;
    }
    const afterRollback = await source.history.savedPlanCapture.readPlanInput('work-package-a');
    await source.close();
    expect((failure as Error | undefined)?.message).toBe('injected staged-owner capture rollback');
    // Proof: routing the same successful directory writes to committed state
    // changes this reversal to after-state; the forbidden stage restores before-state.
    expect({ reached, beforeRestored: optionalCaptureMatchesOracle(afterRollback, 0) }).toEqual({
      reached: true,
      beforeRestored: true,
    });
  });

  for (const caseId of [
    'estimates.set:unknown_step',
    'actuals.set:unknown_step',
    'measures.set:unknown_step',
  ] as const) {
    it('certifies ' + caseId + ' through the real memory Source', async () => {
      const report = await runCases(existingStoreRegistrations(openers), {
        focus: [caseId],
        declaration,
      });
      expect(report.cases.map(({ caseId, status }) => ({ caseId, status }))).toEqual([
        { caseId, status: 'passed' },
      ]);
    });
  }

  it('reinjects work package step, snapshot, scope, and reader-order faults', async () => {
    const faults = [
      createWorkPackageStepsFault,
      createWorkPackageSnapshotFault,
      updateWorkPackageScopeFault,
      workPackageReaderOrderFault,
    ];
    const proofs = await Promise.all(faults.map((fault) => proveFault(fault)));

    expect(proofs.map(({ kind }) => kind)).toEqual([
      'observed',
      'observed',
      'observed',
      'observed',
    ]);
    const failures = proofs.map((proof) =>
      proof.kind === 'observed' ? Bun.stripANSI(proof.observedFailure) : '',
    );
    expect(failures[0]).toContain('has no explicit values for step step-a-dev');
    expect(failures[1]).toContain('step-a-dev');
    expect(failures[2]).toContain('"name": "Renamed work package"');
    expect(failures[3]).toContain('"Work package 2"');
    expect(failures[3]).toContain('"Work package 1"');

    const restored = await runCases(existingStoreRegistrations(openers), {
      focus: faults.map(({ caseId }) => caseId),
    });
    expect(restored.cases.map(({ caseId, status }) => ({ caseId, status }))).toEqual(
      faults.map(({ caseId }) => ({ caseId, status: 'passed' })),
    );
  });

  it('reinjects account uniqueness, read-shape, issuer, and verified-email faults', async () => {
    const faults = [
      createUniqueNameFault,
      findIdentityFault,
      issuerSubjectFault,
      verifiedConflictFault,
    ];
    const proofs = await Promise.all(faults.map((fault) => proveFault(fault)));

    expect(proofs.map(({ kind }) => kind)).toEqual(
      Array.from({ length: faults.length }, () => 'observed'),
    );
    const failures = proofs.map((proof) =>
      proof.kind === 'observed' ? Bun.stripANSI(proof.observedFailure) : '',
    );
    expect(failures[0]).toContain('"duplicate": {');
    expect(failures[1]).toContain('"passwordHash": null');
    expect(failures[2]).toContain('"otherStored": null');
    expect(failures[3]).toContain('"id": "oidc-conflict"');

    const restored = await runCases(existingStoreRegistrations(openers), {
      focus: faults.map(({ caseId }) => caseId),
    });
    expect(restored.cases.map(({ caseId, status }) => ({ caseId, status }))).toEqual(
      faults.map(({ caseId }) => ({ caseId, status: 'passed' })),
    );
  });

  it('reinjects capacity-key, clearing, default, and whole-ladder faults', async () => {
    const faults = [
      capacityWorkPackageTeamFault,
      capacityClearFault,
      priorityDefaultsFault,
      priorityFirstRungFault,
    ];
    const proofs = await Promise.all(faults.map((fault) => proveFault(fault)));

    expect(proofs.map(({ kind }) => kind)).toEqual(
      Array.from({ length: faults.length }, () => 'observed'),
    );
    const failures = proofs.map((proof) =>
      proof.kind === 'observed' ? Bun.stripANSI(proof.observedFailure) : '',
    );
    expect(failures[0]).toContain('"team-a" => 5');
    expect(failures[1]).toContain('"size": 0');
    expect(failures[2]).toContain('"Critical"');
    expect(failures[2]).toContain('"workPackageA": []');
    expect(failures[3]).toContain('"label": "Soon"');

    const restored = await runCases(existingStoreRegistrations(openers), {
      focus: faults.map(({ caseId }) => caseId),
    });
    expect(restored.cases.map(({ caseId, status }) => ({ caseId, status }))).toEqual(
      faults.map(({ caseId }) => ({ caseId, status: 'passed' })),
    );
  });

  it('reinjects whole-ladder work-package-scope destruction', async () => {
    const proof = await proveFault(priorityWorkPackageScopeFault);

    expect(proof.kind).toBe('observed');
    if (proof.kind !== 'observed')
      throw new Error('work-package-scope destruction was not observed');
    // Proof: resetting B through the staged source before replacing A failed
    // here on `"label": "Now"` becoming `"label": "Critical"`.
    expect(Bun.stripANSI(proof.observedFailure)).toContain('"label": "Now"');
    expect(Bun.stripANSI(proof.observedFailure)).toContain('"label": "Critical"');

    const restored = await runCases(existingStoreRegistrations(openers), {
      focus: [priorityWorkPackageScopeFault.caseId],
    });
    expect(restored.cases.map(({ caseId, status }) => ({ caseId, status }))).toEqual([
      { caseId: priorityWorkPackageScopeFault.caseId, status: 'passed' },
    ]);
  });

  it('reinjects marker order, work-package-scope, and literal-date faults', async () => {
    const faults = [markerOrderFault, markerWorkPackageScopeFault, markerLiteralDateFault];
    const proofs = await Promise.all(faults.map((fault) => proveFault(fault)));

    expect(proofs.map(({ kind }) => kind)).toEqual(['observed', 'observed', 'observed']);
    const failures = proofs.map((proof) =>
      proof.kind === 'observed' ? Bun.stripANSI(proof.observedFailure) : '',
    );
    expect(failures[0]).toContain('"marker-c"');
    expect(failures[1]).toContain('"name": "Mine now"');
    expect(failures[2]).toContain('"date": "2026-09-11"');

    const restored = await runCases(existingStoreRegistrations(openers), {
      focus: faults.map(({ caseId }) => caseId),
    });
    expect(restored.cases.map(({ caseId, status }) => ({ caseId, status }))).toEqual([
      { caseId: markerOrderFault.caseId, status: 'passed' },
      { caseId: markerWorkPackageScopeFault.caseId, status: 'passed' },
    ]);
  });

  it('reinjects the five work-item matrix faults in their named windows', async () => {
    const faults = [
      insertRespaceFault,
      patchRefusalAtomicFault,
      removePromotionFault,
      frozenAcquireFault,
      frozenClearFault,
    ];
    const proofs = await Promise.all(faults.map((fault) => proveFault(fault)));

    expect(proofs.map(({ kind }) => kind)).toEqual(faults.map(() => 'observed'));
    expect(proofs.map((proof) => (proof.kind === 'observed' ? proof.phase : null))).toEqual([
      'workItems.insert:respace',
      'workItems.patch:refusal-atomic',
      'workItems.remove:promotion',
      'workItems.setFrozenNumbers:clear:first-freeze',
      'workItems.setFrozenNumbers:clear',
    ]);
    const failures = proofs.map((proof) =>
      proof.kind === 'observed' ? Bun.stripANSI(proof.observedFailure) : '',
    );
    // Proof: the five real memory mutations failed respectively with the tight
    // sibling still at position 11, `Escaped rename`, the child's old parent
    // `work-a-one`, the first number received as null, and the retained number
    // received as null.
    expect(failures[0]).toContain('"position": 11');
    expect(failures[1]).toContain('"name": "Escaped rename"');
    expect(failures[2]).toContain('parentId: "work-a-one"');
    expect(failures[3]).toContain(`Expected to contain: [
  {
    id: "work-a-one",
    workPackageId: "work-package-a",
    parentId: null,
    position: 10,
    name: "Work 1",
    notes: "",
    frozenNumber: null,
    startNoEarlierThan: null,
    startNoEarlierThanReason: null,
    deadline: null,
    factStart: null,
    factEnd: null,
    readiness: null,
    hold: null,
    priority: null,
    serviceTeamId: "team-a",
    serviceId: null,
    maxParallel: 1,
    revision: 0,
    teamIds: [ "team-a" ],
    tagIds: [ "tag-a" ],
    serviceIds: [ "service-a" ],
    typeIds: [ "type-a" ],`);
    expect(failures[4]).toContain('frozenNumber: null');

    const restored = await runCases(existingStoreRegistrations(openers), {
      focus: faults.map(({ caseId }) => caseId),
    });
    expect(restored.cases.map(({ caseId, status }) => ({ caseId, status }))).toEqual(
      Array.from(new Set(faults.map(({ caseId }) => caseId)), (caseId) => ({
        caseId,
        status: 'passed',
      })),
    );
  });

  it('reinjects estimate and actual ownership, pair, timestamp, and refusal faults', async () => {
    const faults = [
      estimateMoveOwnershipFault,
      actualReplaceRecordedAtFault,
      actualRemoveFirstCallFault,
      actualRemovePairFault,
      actualMoveOwnershipFault,
      actualUnknownStepFault,
    ];
    const proofs = await Promise.all(faults.map((fault) => proveFault(fault)));

    expect(proofs.map(({ kind }) => kind)).toEqual(faults.map(() => 'observed'));
    expect(proofs.map((proof) => (proof.kind === 'observed' ? proof.phase : null))).toEqual([
      'estimates.moveAll:ownership',
      'actuals.set:replace',
      'actuals.remove:pair:first-settlement',
      'actuals.remove:pair',
      'actuals.moveAll:ownership',
      'actuals.set:unknown_step',
    ]);
    const failures = proofs.map((proof) =>
      proof.kind === 'observed' ? Bun.stripANSI(proof.observedFailure) : '',
    );
    // Proof: copying through the real estimate set path exposed both complete
    // source trios as additions beside the two unchanged destination trios.
    expect(failures[0]).toContain(`      "optimistic": 1,
      "pessimistic": 4,
      "realistic": 2,
      "stepId": "step-a-dev",
+     "workItemId": "work-a-one",
+   },
+   {
+     "optimistic": 3,
+     "pessimistic": 8,
+     "realistic": 5,
+     "stepId": "step-a-qa",
+     "workItemId": "work-a-one",
+   },
+   {
+     "optimistic": 1,
+     "pessimistic": 4,
+     "realistic": 2,
+     "stepId": "step-a-dev",
      "workItemId": "work-a-two",`);
    expect(failures[0]).toContain(`    {
      "optimistic": 3,
      "pessimistic": 8,
      "realistic": 5,
      "stepId": "step-a-qa",
      "workItemId": "work-a-two",
    },`);
    // Proof: retaining the first recording time produced the complete target
    // pair with days 13, expected timestamp 201 and received timestamp 101.
    expect(failures[1]).toContain(`    {
      "days": 13,
-     "recordedAt": 201,
+     "recordedAt": 101,
      "stepId": "step-a-dev",
      "workItemId": "work-a-one",
    },`);
    // Proof: suppressing the first removal exposed the complete targeted
    // work-a-one/dev row as an addition in the first settlement window.
    expect(failures[2]).toContain(`    {
+     "days": 2,
+     "recordedAt": 101,
+     "stepId": "step-a-dev",
+     "workItemId": "work-a-one",
+   },`);
    // Proof: broadening removal exposed the complete work-a-two/dev survivor,
    // days 5 at recordedAt 103, as absent from the received first settlement.
    expect(failures[3]).toContain(`-   {
-     "days": 5,
-     "recordedAt": 103,
-     "stepId": "step-a-dev",
-     "workItemId": "work-a-two",
-   },`);
    // Proof: copying through the real actual set path exposed both complete
    // source rows as additions beside the two unchanged destination rows.
    expect(failures[4]).toContain(`      "days": 2,
      "recordedAt": 101,
      "stepId": "step-a-dev",
+     "workItemId": "work-a-one",
+   },
+   {
+     "days": 3,
+     "recordedAt": 102,
+     "stepId": "step-a-qa",
+     "workItemId": "work-a-one",
+   },
+   {
+     "days": 2,
+     "recordedAt": 101,
+     "stepId": "step-a-dev",
      "workItemId": "work-a-two",`);
    expect(failures[4]).toContain(`    {
      "days": 3,
      "recordedAt": 102,
      "stepId": "step-a-qa",
      "workItemId": "work-a-two",
    },`);
    // The injected wrong-success outcome leaves state unchanged; this owner
    // certifies refusal reporting independently of the strict stored-fact readers.
    expect(failures[5]).toContain(`-   "outcome": "unknown_step",
+   "outcome": "written",`);

    const restored = await runCases(existingStoreRegistrations(openers), {
      declaration,
      focus: faults.map(({ caseId }) => caseId),
    });
    expect(restored.cases.map(({ caseId, status }) => ({ caseId, status }))).toEqual([
      { caseId: 'estimates.moveAll:ownership', status: 'passed' },
      { caseId: 'actuals.set:replace', status: 'passed' },
      { caseId: 'actuals.remove:pair', status: 'passed' },
      { caseId: 'actuals.moveAll:ownership', status: 'passed' },
      { caseId: 'actuals.set:unknown_step', status: 'passed' },
    ]);
  });

  it('reinjects measure identity, timestamp, ownership, and refusal faults', async () => {
    const faults = [
      measureSetPairIdentityFault,
      measureSetRecordedAtFault,
      measureRemovePairIdentityFault,
      measureMoveOneMetricFault,
      measureMoveRecordedAtFault,
      measureUnknownStepFault,
    ];
    const proofs = await Promise.all(faults.map((fault) => proveFault(fault)));

    expect(proofs.map(({ kind }) => kind)).toEqual(faults.map(() => 'observed'));
    expect(proofs.map((proof) => (proof.kind === 'observed' ? proof.phase : null))).toEqual([
      'measures.set:metric-key',
      'measures.set:metric-key:recorded-at',
      'measures.remove:metric-key',
      'measures.moveAll:all-metrics',
      'measures.moveAll:all-metrics:recorded-at',
      'measures.set:unknown_step',
    ]);
    const failures = proofs.map((proof) =>
      proof.kind === 'observed' ? Bun.stripANSI(proof.observedFailure) : '',
    );
    // Proof: omitting metric from set identity deleted the complete hours and
    // token-estimate survivors from the requested pair after its complete setup.
    expect(failures[0]).toContain(`    {
-     "metric": "hours_actual",
-     "recordedAt": 103,
-     "stepId": "step-a-dev",
-     "value": 12,
-     "workItemId": "work-a-one",
-   },`);
    expect(failures[0]).toContain(`-   {
-     "metric": "token_estimate",
-     "recordedAt": 101,
-     "stepId": "step-a-dev",
-     "value": 10,
      "workItemId": "work-a-one",
    },`);
    // Proof: retaining the first timestamp on token_actual value 21 produced
    // expected recordedAt 201 and received 102 on the complete triple key.
    expect(failures[1]).toContain(`    {
      "metric": "token_actual",
-     "recordedAt": 201,
+     "recordedAt": 102,
      "stepId": "step-a-dev",
      "value": 21,
      "workItemId": "work-a-one",
    },`);
    // Proof: omitting metric from remove identity deleted both complete
    // non-target metric survivors from the requested pair's first settlement.
    expect(failures[2]).toContain(`    {
-     "metric": "hours_actual",
-     "recordedAt": 103,
-     "stepId": "step-a-dev",
-     "value": 12,
-     "workItemId": "work-a-one",
-   },`);
    expect(failures[2]).toContain(`-   {
-     "metric": "token_estimate",
-     "recordedAt": 101,
-     "stepId": "step-a-dev",
-     "value": 10,
-     "workItemId": "work-a-one",
-   },`);
    // Proof: moving only token_estimate left the complete hours_actual and
    // token_actual rows received on work-a-one instead of expected work-a-two.
    expect(failures[3]).toContain(`    {
      "metric": "hours_actual",
      "recordedAt": 103,
      "stepId": "step-a-dev",
      "value": 12,
-     "workItemId": "work-a-two",
+     "workItemId": "work-a-one",
    },`);
    expect(failures[3]).toContain(`    {
      "metric": "token_actual",
      "recordedAt": 102,
      "stepId": "step-a-dev",
      "value": 11,
-     "workItemId": "work-a-two",
+     "workItemId": "work-a-one",
    },`);
    // Proof: losing the moved token_actual timestamp produced expected 102 and
    // received 999 on its complete destination triple and value.
    expect(failures[4]).toContain(`    {
      "metric": "token_actual",
-     "recordedAt": 102,
+     "recordedAt": 999,
      "stepId": "step-a-dev",
      "value": 11,
      "workItemId": "work-a-two",
    },`);
    // The injected wrong-success outcome leaves state unchanged; this owner
    // certifies refusal reporting independently of the strict stored-fact readers.
    expect(failures[5]).toContain(`-   "outcome": "unknown_step",
+   "outcome": "written",`);

    const restored = await runCases(existingStoreRegistrations(openers), {
      declaration,
      focus: faults.map(({ caseId }) => caseId),
    });
    expect(restored.cases.map(({ caseId, status }) => ({ caseId, status }))).toEqual([
      { caseId: 'measures.set:metric-key', status: 'passed' },
      { caseId: 'measures.remove:metric-key', status: 'passed' },
      { caseId: 'measures.moveAll:all-metrics', status: 'passed' },
      { caseId: 'measures.set:unknown_step', status: 'passed' },
    ]);
  });

  it('reinjects progress replacement, absence, ownership, and refusal faults', async () => {
    const faults = [
      progressReplaceFault,
      progressNotStartedSurrogateFault,
      progressMoveOwnershipFault,
      progressUnknownStepFault,
    ];
    const proofs = await Promise.all(faults.map((fault) => proveFault(fault)));

    expect(proofs.map(({ kind }) => kind)).toEqual(faults.map(() => 'observed'));
    expect(proofs.map((proof) => (proof.kind === 'observed' ? proof.phase : null))).toEqual([
      'progress.set:replace',
      'progress.remove:absence',
      'progress.moveAll:ownership',
      'progress.set:unknown_step',
    ]);
    const failures = proofs.map((proof) =>
      proof.kind === 'observed' ? Bun.stripANSI(proof.observedFailure) : '',
    );
    // Proof: retaining the first statement left the complete work-a-one/dev row
    // at in_progress@101 instead of replacing it with done@201.
    expect(failures[0]).toContain(`    {
-     "state": "done",
-     "statedAt": 201,
+     "state": "in_progress",
+     "statedAt": 101,
      "stepId": "step-a-dev",
      "workItemId": "work-a-one",
    },`);
    // The current strict reader rejects this injected not_started surrogate
    // before it can appear as an ordinary public progress row.
    expect(failures[1]).toContain('stored progress has a malformed state');
    // Proof: copying both source statements exposed the complete done@101 and
    // in_progress@102 source rows beside their complete destination rows.
    expect(failures[2]).toContain(`      "state": "done",
      "statedAt": 101,
      "stepId": "step-a-dev",
+     "workItemId": "work-a-one",
+   },
+   {
+     "state": "in_progress",
+     "statedAt": 102,
+     "stepId": "step-a-qa",
+     "workItemId": "work-a-one",
+   },
+   {
+     "state": "done",
+     "statedAt": 101,
+     "stepId": "step-a-dev",
      "workItemId": "work-a-two",
    },`);
    expect(failures[2]).toContain(`    {
      "state": "in_progress",
      "statedAt": 102,
      "stepId": "step-a-qa",
      "workItemId": "work-a-two",
    },
    {
      "state": "done",
      "statedAt": 103,
      "stepId": "step-a-review",
      "workItemId": "work-a-two",
    },`);
    // The injected wrong-success outcome leaves state unchanged; this owner
    // certifies refusal reporting independently of the strict stored-fact readers.
    expect(failures[3]).toContain(`-   "outcome": "unknown_step",
+   "outcome": "written",`);

    const restored = await runCases(existingStoreRegistrations(openers), {
      declaration,
      focus: faults.map(({ caseId }) => caseId),
    });
    expect(restored.cases.map(({ caseId, status }) => ({ caseId, status }))).toEqual([
      { caseId: 'progress.set:replace', status: 'passed' },
      { caseId: 'progress.remove:absence', status: 'passed' },
      { caseId: 'progress.moveAll:ownership', status: 'passed' },
      { caseId: 'progress.set:unknown_step', status: 'passed' },
    ]);
  });

  it('reinjects dependency identity, pair, direction, and full-set faults', async () => {
    const faults = [
      dependencyIdFault,
      dependencyInputMutationFault,
      dependencyPairPredicateFault,
      dependencyOutgoingOnlyFault,
      dependencyIncompleteSetFault,
    ];
    const proofs = await Promise.all(faults.map((fault) => proveFault(fault)));

    expect(proofs.map(({ kind }) => kind)).toEqual(faults.map(() => 'observed'));
    expect(proofs.map((proof) => (proof.kind === 'observed' ? proof.phase : null))).toEqual([
      'dependencies.add:idempotent-pair:edge-id',
      'dependencies.add:idempotent-pair:input-id',
      'dependencies.remove:pair:successor-predicate',
      'dependencies.removeAllFor:touching-set:outgoing-only',
      'dependencies.removeAllFor:touching-set:first-only',
    ]);
    const failures = proofs.map((proof) =>
      proof.kind === 'observed' ? Bun.stripANSI(proof.observedFailure) : '',
    );
    // Proof: ID-keyed deduplication retains the original source-owned edge and
    // adds this complete second-ID edge after verified inert setup.
    expect(failures[0]).toContain(`    {
+     "id": "dependency-idempotent-second-id",
+     "predecessorId": "work-a-one",
+     "successorId": "work-a-two",
+     "workPackageId": "work-package-a",
+   },
+   {`);
    // Proof: mutating the write argument in place exposes the complete
    // corrupted-ID edge without altering the independent expected record.
    expect(failures[1]).toContain(`    {
-     "id": "dependency-idempotent-original",
+     "id": "dependency-idempotent-mutated",
      "predecessorId": "work-a-one",
      "successorId": "work-a-two",
      "workPackageId": "work-package-a",
    },`);
    // Proof: omitting the successor predicate removes this complete expected
    // same-predecessor edge along with the selected pair.
    expect(failures[2]).toContain(`    {
-     "id": "dependency-remove-same-predecessor",
-     "predecessorId": "work-a-one",
-     "successorId": "dependency-survivor-one",
-     "workPackageId": "work-package-a",
-   },
-   {`);
    // Proof: removing outgoing edges only leaves this complete incoming edge
    // in the received work-package-A list.
    expect(failures[3]).toContain(`    {
+     "id": "dependency-remove-all-incoming",
+     "predecessorId": "dependency-survivor-one",
+     "successorId": "work-a-one",
+     "workPackageId": "work-package-a",
+   },
+   {`);
    // Proof: passing only the first doomed ID leaves this complete outgoing
    // edge for the second doomed row in the received work-package-A list.
    expect(failures[4]).toContain(`    {
+     "id": "dependency-remove-all-outgoing",
+     "predecessorId": "work-a-two",
+     "successorId": "dependency-survivor-two",
+     "workPackageId": "work-package-a",
+   },
+   {`);

    const restored = await runCases(existingStoreRegistrations(openers), {
      focus: faults.map(({ caseId }) => caseId),
    });
    expect(restored.cases.map(({ caseId, status }) => ({ caseId, status }))).toEqual([
      { caseId: 'dependencies.add:idempotent-pair', status: 'passed' },
      { caseId: 'dependencies.remove:pair', status: 'passed' },
      { caseId: 'dependencies.removeAllFor:touching-set', status: 'passed' },
    ]);
  });

  it('rejects a pre-write team fault before the atomicity phase', async () => {
    const probe: DirectoryPrewriteProbe = {
      attempts: 0,
      closeCalls: 0,
      teams: null,
    };
    const proof = await proveFault(directoryTeamAtomicityFault, () =>
      openDirectoryPrewriteFailureSource(probe),
    );

    // Proof: reaching before the name-only write returned `observed`; moving
    // reach after its complete public verification returns phase-failed.
    expect(proof).toEqual({
      kind: 'phase-failed',
      faultId: 'break:directory.patchTeam:atomic-refusal',
      caseId: 'directory.patchTeam:atomic-refusal',
      phase: 'directory.patchTeam:atomic-refusal:early-rename',
      failure: 'fault did not reach directory.patchTeam:atomic-refusal:early-rename',
    });
    expect(probe).toEqual({
      attempts: 1,
      closeCalls: 1,
      teams: [
        {
          id: 'team-a',
          name: 'Directory original',
          serviceIds: ['service-a'],
        },
        {
          id: 'team-b',
          name: 'Team 2',
          serviceIds: ['directory-service-sentinel'],
        },
      ],
    });
  });

  it('reinjects directory assignment scope and team atomicity faults', async () => {
    const faults = [
      directoryAssignmentsOfSubsetFault,
      directoryAssignmentScopeFault,
      directoryTeamAtomicityFault,
    ];
    const proofs = await Promise.all(faults.map((fault) => proveFault(fault)));

    expect(proofs.map(({ kind }) => kind)).toEqual(['observed', 'observed', 'observed']);
    expect(proofs.map((proof) => (proof.kind === 'observed' ? proof.phase : null))).toEqual([
      'directory.assign:scope-replace-clear:subset',
      'directory.assign:scope-replace-clear:pair-scope',
      'directory.patchTeam:atomic-refusal:early-rename',
    ]);
    const failures = proofs.map((proof) =>
      proof.kind === 'observed' ? Bun.stripANSI(proof.observedFailure) : '',
    );
    // Proof: ignoring the strict subset adds this complete work-package-B row.
    expect(failures[0]).toContain(`+     {
+       "personId": "person-b",
+       "stepId": "step-b-dev",
+       "workItemId": "work-b-one",
+     },`);
    // Proof: broad replacement removes this complete expected same-step
    // survivor from the coherent assignment snapshots.
    expect(failures[1]).toContain(`-         {
-           "personId": "person-a",
-           "stepId": "step-a-dev",
-           "workItemId": "work-a-two",
-         },`);
    // Proof: the early real rename preserves ownership but changes the
    // complete received target team name after the refusal settles.
    expect(failures[2]).toContain(`    {
      "id": "team-a",
-     "name": "Directory original",
+     "name": "Directory escaped",
      "serviceIds": [
        "service-a",
      ],
    },`);

    const restored = await runCases(existingStoreRegistrations(openers), {
      focus: faults.map(({ caseId }) => caseId),
    });
    expect(restored.cases.map(({ caseId, status }) => ({ caseId, status }))).toEqual([
      { caseId: 'directory.assign:scope-replace-clear', status: 'passed' },
      { caseId: 'directory.patchTeam:atomic-refusal', status: 'passed' },
    ]);
  });

  it('reinjects retained-maximum event sequence allocation', async () => {
    const proof = await proveFault(eventRetainedMaximumFault);

    expect(proof.kind).toBe('observed');
    if (proof.kind !== 'observed') throw new Error('retained-maximum fault was not observed');
    expect(proof.phase).toBe('eventLog.pruneBeyond:empty-sequence:next-record');
    // Proof: deriving from retained MAX after prune-to-empty changes the next
    // returned complete record itself from sequence 2 to sequence 0.
    expect(Bun.stripANSI(proof.observedFailure)).toContain(`  {
    "createdAt": 201,
    "message": {
      "type": "empty-next",
    },
-   "seq": 2,
+   "seq": 0,
    "subscription": "work-package:work-package-a",
  }`);

    const restored = await runCases(existingStoreRegistrations(openers), {
      focus: [eventRetainedMaximumFault.caseId],
    });
    expect(restored.cases.map(({ caseId, status }) => ({ caseId, status }))).toEqual([
      { caseId: 'eventLog.pruneBeyond:empty-sequence', status: 'passed' },
    ]);
  });

  it('runs every Task 6.1 and 6.2 saved-plan case through the staged memory source', async () => {
    const caseIds = [
      'savedPlans.write:bytes-and-bodies',
      'savedPlans.write:quota-refusal',
      'savedPlans.write:quota-window',
      'savedPlans.touch:principals-scope',
      'savedPlans.write:late-body-failure',
    ] as const;
    const report = await runCases(existingStoreRegistrations(openers), { focus: caseIds });
    const failure = report.cases.find(({ status }) => status === 'failed');
    if (failure?.status === 'failed') throw new Error(failure.failure);
    expect(report.cases.map(({ caseId, status }) => ({ caseId, status }))).toEqual(
      caseIds.map((caseId) => ({ caseId, status: 'passed' })),
    );
  });

  it('reinjects all seven Task 6.1 saved-plan faults through memory state', async () => {
    const faults = [
      savedPlanUtf8LengthFault,
      savedPlanHeaderOnlyFault,
      savedPlanAlteredBodyFault,
      savedPlanAlteredHashFault,
      savedPlanPrincipalFault,
      savedPlanUnknownRenameFault,
      savedPlanUnknownDeleteFault,
    ];
    const proofs = [];
    for (const fault of faults) proofs.push(await proveFault(fault));

    expect(proofs.map(({ kind }) => kind)).toEqual(faults.map(() => 'observed'));
    expect(proofs.map((proof) => (proof.kind === 'observed' ? proof.phase : null))).toEqual([
      'saved-plan:utf8-length',
      'saved-plan:header-only',
      'saved-plan:body-bytes',
      'saved-plan:body-hash',
      'saved-plan:principals',
      'saved-plan:unknown-rename',
      'saved-plan:unknown-delete',
    ]);
    const failures = proofs.map((proof) =>
      proof.kind === 'observed' ? Bun.stripANSI(proof.observedFailure) : '',
    );
    expect(failures[0]).toContain('-     "inputBytes": 6,');
    expect(failures[0]).toContain('+     "inputBytes": 4,');
    expect(failures[0]).toContain('-     "scheduleBytes": 2,');
    expect(failures[0]).toContain('+     "scheduleBytes": 1,');
    expect(failures[1]).toContain('-     "input": "A🔦B",');
    expect(failures[1]).toContain('+     "input": null,');
    expect(failures[1]).toContain('-     "schedule": "é",');
    expect(failures[1]).toContain('+     "schedule": null,');
    expect(failures[2]).toContain('-     "input": "A🔦B",');
    expect(failures[2]).toContain('+     "input": "A🔦C",');
    expect(failures[3]).toContain('-     "scheduleSha256": "schedule-hash-present",');
    expect(failures[3]).toContain('+     "scheduleSha256": "schedule-hash-altered",');
    expect(failures[4]).toContain('-     "createdById": "owner-b",');
    expect(failures[4]).toContain('+     "createdById": "owner-a",');
    expect(failures[5]).toContain('Expected: "no_such_plan"');
    expect(failures[5]).toContain('Received: "touched"');
    expect(failures[6]).toContain('Expected: "no_such_plan"');
    expect(failures[6]).toContain('Received: "touched"');

    const restored = await runCases(existingStoreRegistrations(openers), {
      focus: faults.map(({ caseId }) => caseId),
    });
    expect(restored.cases.map(({ caseId, status }) => ({ caseId, status }))).toEqual([
      { caseId: 'savedPlans.write:bytes-and-bodies', status: 'passed' },
      { caseId: 'savedPlans.touch:principals-scope', status: 'passed' },
    ]);
  });

  it('reinjects Task 6.2 saved-plan faults through memory history ownership', async () => {
    const faults = [
      savedPlanPersistedRefusalFault,
      savedPlanStaleQuotaFault,
      savedPlanSplitWriteFault,
    ];
    const proofs = [];
    for (const fault of faults) proofs.push(await proveFault(fault));
    expect(proofs.map(({ kind }) => kind)).toEqual(['observed', 'observed', 'observed']);
    expect(proofs.map((proof) => (proof.kind === 'observed' ? proof.phase : null))).toEqual([
      'saved-plan:quota-refusal:persisted',
      'saved-plan:quota-window:stale-check',
      'saved-plan:late-body:split-commit',
    ]);
    const failures = proofs.map((proof) =>
      proof.kind === 'observed' ? Bun.stripANSI(proof.observedFailure) : '',
    );
    expect(failures[0]).toContain('+           "id": "quota-refused",');
    expect(failures[1]).toContain(`    "rivalOutcome": {
-     "outcome": "refused",
-     "refusal": {
-       "allowed": 2,
-       "asked": 3,
-       "limit": "plan_count",
-     },
+     "outcome": "written",
    },`);
    expect(failures[1]).toContain(`+       {
+         "bodies": {
+           "input": "rival-🚫",
+           "schedule": null,
+         },
+         "header": {
+           "createdAt": 513,
+           "createdBy": "Quota Writer",
+           "createdById": "owner-b",
+           "id": "quota-window-rival",
+           "inputBytes": 10,
+           "inputSchemaVersion": 11,
+           "inputSha256": "a2587844f6a3f32d7fa53ae64c1109cf97b7dfa12912a794afca9d56ad317b70",
+           "name": "Quota window rival",
+           "scheduleAbsentReason": "pending",
+           "scheduleBytes": null,
+           "scheduleInputSha256": null,
+           "scheduleSchemaVersion": null,
+           "scheduleSha256": null,
+           "schedulerAlgorithmId": null,
+           "workPackageId": "work-package-a",
+         },
+         "stepIdentity": {
+           "aliases": [],
+           "kind": "catalogue",
+         },
+       },`);
    expect(failures[2]).toContain('+           "input": "late-input-🔧",');
    expect(failures[2]).toContain('+           "schedule": null,');
  });

  it('rejects canonical memory split reach for wrong target, content, or phase', async () => {
    const proofs = [];
    const probes: SavedPlanPhaseProbe[] = [];
    for (const corruption of ['wrong-target', 'altered-content', 'wrong-body-phase'] as const) {
      const probe: SavedPlanPhaseProbe = {
        attempts: 0,
        closeCalls: 0,
        state: null,
        boundary: null,
        observations: [],
      };
      probes.push(probe);
      proofs.push(
        await proveFault(savedPlanSplitWriteFault, openConformanceMemorySource, (source) => {
          const writeSplit = source.writeSavedPlanSplit;
          return {
            ...source,
            writeSavedPlanSplit(plan, check, includeInput, observeBoundary) {
              probe.attempts += 1;
              if (corruption === 'wrong-target') Object.assign(plan, { id: 'wrong-late-target' });
              else if (corruption === 'altered-content') {
                Object.assign(plan, {
                  name: 'ALTERED TARGET',
                  createdBy: 'ALTERED DISPLAY',
                });
                Object.assign(plan.input, { bytes: 'ALTERED BODY', sha256: 'ALTERED HASH' });
              } else Object.assign(plan, { schedule: { present: false, absentReason: 'pending' } });
              return writeSplit(
                plan,
                async (holding, incomingBytes) => {
                  probe.observations?.push({
                    holding: { plans: holding.plans, bytes: holding.bytes },
                    incomingBytes,
                  });
                  return check(holding, incomingBytes);
                },
                includeInput,
                (stored) => {
                  probe.boundary = stored;
                  observeBoundary?.(stored);
                },
              ).catch((failure: unknown) => {
                probe.failure = failure;
                throw failure;
              });
            },
            async close() {
              probe.closeCalls += 1;
              await closeAfterSavedPlanSnapshot(
                source,
                ['late-target', 'wrong-late-target', 'late-sentinel', 'saved-other-work-package'],
                (state) => {
                  probe.state = state;
                },
              );
            },
          };
        }),
      );
    }

    expect(proofs.map(({ kind }) => kind)).toEqual([
      'phase-failed',
      'phase-failed',
      'phase-failed',
    ]);
    const sentinels = [
      expectedTask62Plan(
        'late-sentinel',
        'Late sentinel',
        521,
        'held-🔒',
        9,
        'bf34514df96c59c2de5d80148fbe17a5b9242635ca3ecc7aa38e23842f478355',
      ),
      task62OtherPlan(),
    ];
    expect(probes[0]).toEqual({
      attempts: 1,
      closeCalls: 1,
      state: expectedTask62PublicState(
        ['late-target', 'wrong-late-target', 'late-sentinel', 'saved-other-work-package'],
        sentinels,
      ),
      boundary: null,
      observations: [],
      failure: expect.objectContaining({ message: 'saved-plan split target must be late-target' }),
    });
    const canonical = expectedTask62Plan(
      'late-target',
      'Late target',
      522,
      'late-input-🔧',
      15,
      '9dffefcc444c719ff14991008d275645a34f081c07aa54fd1fb39f51488b4df4',
      {
        body: 'late-schedule-📆',
        bytes: 18,
        sha256: '67f1fdbc1d60444b0f4a7e14af440a54c9be6cb9004c37a71db3a6c70745d160',
      },
    );
    const altered = {
      header: {
        ...canonical.header,
        name: 'ALTERED TARGET',
        createdBy: 'ALTERED DISPLAY',
        inputBytes: 12,
        inputSha256: 'ALTERED HASH',
      },
      bodies: { input: 'ALTERED BODY', schedule: null },
    };
    expect(probes[1]).toEqual({
      attempts: 1,
      closeCalls: 1,
      state: expectedTask62PublicState(
        ['late-target', 'wrong-late-target', 'late-sentinel', 'saved-other-work-package'],
        [{ ...altered, stepIdentity: canonical.stepIdentity }, ...sentinels],
      ),
      boundary: altered,
      observations: [{ holding: { plans: 1, bytes: 9 }, incomingBytes: 30 }],
      failure: expect.anything(),
    });
    const wrongPhase = expectedTask62Plan(
      'late-target',
      'Late target',
      522,
      'late-input-🔧',
      15,
      '9dffefcc444c719ff14991008d275645a34f081c07aa54fd1fb39f51488b4df4',
    );
    expect(probes[2]).toEqual({
      attempts: 1,
      closeCalls: 1,
      state: expectedTask62PublicState(
        ['late-target', 'wrong-late-target', 'late-sentinel', 'saved-other-work-package'],
        [wrongPhase, ...sentinels],
      ),
      boundary: { header: wrongPhase.header, bodies: wrongPhase.bodies },
      observations: [{ holding: { plans: 1, bytes: 9 }, incomingBytes: 15 }],
      failure: expect.anything(),
    });
  });

  it('rejects missing real memory input persistence before the late boundary', async () => {
    Object.assign(memoryMissingInputProbe, {
      attempts: 0,
      closeCalls: 0,
      state: null,
      boundary: null,
      observations: [],
      failure: null,
    });
    const proof = await proveFault(savedPlanMissingInputFault);
    expect(proof.kind).toBe('phase-failed');
    if (proof.kind !== 'phase-failed') throw new Error('missing-input late fault reached');
    // Proof: omitting the real input slot stops before the adapter phase can reach.
    expect(proof.failure).toContain('fault did not reach saved-plan:late-body:missing-input');
    const target = expectedTask62Plan(
      'late-target',
      'Late target',
      522,
      'late-input-🔧',
      15,
      '9dffefcc444c719ff14991008d275645a34f081c07aa54fd1fb39f51488b4df4',
      {
        body: 'late-schedule-📆',
        bytes: 18,
        sha256: '67f1fdbc1d60444b0f4a7e14af440a54c9be6cb9004c37a71db3a6c70745d160',
      },
    );
    expect(memoryMissingInputProbe).toEqual({
      attempts: 1,
      closeCalls: 1,
      boundary: { header: target.header, bodies: { input: null, schedule: null } },
      observations: [{ holding: { plans: 1, bytes: 9 }, incomingBytes: 33 }],
      failure: expect.objectContaining({
        message: 'saved-plan schedule boundary lacks complete header and input',
      }),
      state: expectedTask62PublicState(
        ['late-target', 'late-sentinel', 'saved-other-work-package'],
        [
          { ...target, bodies: { input: null, schedule: null } },
          expectedTask62Plan(
            'late-sentinel',
            'Late sentinel',
            521,
            'held-🔒',
            9,
            'bf34514df96c59c2de5d80148fbe17a5b9242635ca3ecc7aa38e23842f478355',
          ),
          task62OtherPlan(),
        ],
      ),
    });
  });

  it('closes after a saved-plan snapshot read fails and preserves a concurrent close failure', async () => {
    for (const closeFails of [false, true]) {
      const source = await seedMemorySource();
      const readFailure = new Error('injected saved-plan snapshot read failure');
      const closeFailure = new Error('injected memory close failure');
      let closeCalls = 0;
      const failing = withSavedPlans(
        {
          ...source,
          async close() {
            closeCalls += 1;
            await source.close();
            if (closeFails) throw closeFailure;
          },
        },
        replaceMethod(
          source.history.savedPlans,
          'readOf',
          (readOf) => (savedPlanId) =>
            savedPlanId === 'late-target' ? Promise.reject(readFailure) : readOf(savedPlanId),
        ),
      );
      let failure: unknown;
      try {
        await closeAfterSavedPlanSnapshot(
          failing,
          ['late-target', 'late-sentinel', 'saved-other-work-package'],
          () => undefined,
        );
      } catch (cause) {
        failure = cause;
      }

      // Proof: awaiting the failing read before cleanup left the owned source open.
      expect(closeCalls).toBe(1);
      if (closeFails) {
        expect(failure).toBeInstanceOf(AggregateError);
        expect(failure).toHaveProperty('errors', [readFailure, closeFailure]);
        expect(failure).toHaveProperty('cause', closeFailure);
      } else expect(failure).toBe(readFailure);
    }
  });

  it('rejects Task 6.2 memory proofs when each mutation is removed', async () => {
    const proofs = [];
    for (const fault of [
      savedPlanRefusalNoMutationFault,
      savedPlanWindowNoMutationFault,
      savedPlanLateNoMutationFault,
    ]) {
      proofs.push(await proveFault(fault));
    }
    expect(proofs.map(({ kind }) => kind)).toEqual([
      'assertion-passed',
      'assertion-passed',
      'assertion-passed',
    ]);
  });

  it('rejects Task 6.2 memory failures before their named phases and closes once', async () => {
    memoryPrematureProbes.forEach((probe) => {
      probe.attempts = 0;
      probe.closeCalls = 0;
      probe.state = null;
    });
    const proofs = [];
    for (const fault of [
      savedPlanRefusalPrematureFault,
      savedPlanWindowPrematureFault,
      savedPlanLatePrematureFault,
    ])
      proofs.push(await proveFault(fault));
    expect(proofs.map(({ kind }) => kind)).toEqual([
      'phase-failed',
      'phase-failed',
      'phase-failed',
    ]);
    expect(
      memoryPrematureProbes.map(({ attempts, closeCalls }) => ({ attempts, closeCalls })),
    ).toEqual([
      { attempts: 1, closeCalls: 1 },
      { attempts: 1, closeCalls: 1 },
      { attempts: 1, closeCalls: 1 },
    ]);
    // Proof: replacing any target with a prewrite throw now records the complete
    // independently read A/B state and cannot masquerade as the intended phase.
    expect(memoryPrematureProbes.map(({ state }) => state)).toEqual(
      expectedPrematureTask62States(),
    );
  });

  it('rejects Task 6.2 memory mutations when their proof reach is removed', async () => {
    const proofs = [];
    for (const fault of [
      savedPlanRefusalNoReachFault,
      savedPlanWindowNoReachFault,
      savedPlanLateNoReachFault,
    ])
      proofs.push(await proveFault(fault));
    expect(proofs.map(({ kind }) => kind)).toEqual([
      'phase-failed',
      'phase-failed',
      'phase-failed',
    ]);
  });

  it('snapshots memory quota callback values before an adapter can repair aliases', async () => {
    const source = await seedMemorySource();
    let closeCalls = 0;
    const port = replaceSavedPlanWrite(
      source.history.savedPlans,
      (write) => (plan, check) =>
        write(plan, async (holding, incomingBytes) => {
          if (plan.id !== 'quota-refused') return check(holding, incomingBytes);
          const aliased = { plans: holding.plans, bytes: -777 };
          const refusal = await check(aliased, incomingBytes);
          aliased.bytes = holding.bytes;
          return refusal;
        }),
    );
    const report = await runCases(
      existingStoreRegistrations({
        ...openers,
        savedPlans: (caseId) =>
          Promise.resolve({
            fixtureId: `memory:${caseId}`,
            port,
            journalAppender: source.journal,
            seed: DETERMINISTIC_SEED,
            readers: readersOf(source),
            scenario: { kind: 'ordinary' },
            close: async () => {
              closeCalls += 1;
              await source.close();
            },
          }),
      }),
      { focus: ['savedPlans.write:quota-refusal'] },
    );
    const failure = report.cases[0];
    expect(failure.status).toBe('failed');
    if (failure.status !== 'failed') throw new Error('mutable holding probe unexpectedly passed');
    // Proof: the real callback received -777 and repaired the same object afterward;
    // the shared snapshot retained -777 and failed beside complete settled state.
    expect(Bun.stripANSI(failure.failure)).toContain('+         "bytes": -777,');
    expect(closeCalls).toBe(1);
  });

  it('rejects an in-place late target mutation against the detached memory request', async () => {
    let closeCalls = 0;
    let targetAttempts = 0;
    let callbackCalls = 0;
    let mutationCalls = 0;
    let operationFailure: unknown;
    let boundary: StoredSavedPlanBytes | undefined;
    let finalState: SavedPlanPublicState | undefined;
    const observations: { holding: SavedPlanHoldingRow; incomingBytes: number }[] = [];
    const report = await runCases(
      existingStoreRegistrations({
        ...openers,
        savedPlans: async (caseId) => {
          const fixture = await openMemorySavedPlanCase(caseId, (evidence) => {
            boundary = evidence.savedPlan;
          });
          const port = replaceSavedPlanWrite(fixture.port, (write) => async (plan, check) => {
            if (plan.id === 'late-target') targetAttempts += 1;
            try {
              return await write(plan, async (holding, incomingBytes) => {
                if (plan.id === 'late-target') {
                  callbackCalls += 1;
                  observations.push({
                    holding: { plans: holding.plans, bytes: holding.bytes },
                    incomingBytes,
                  });
                }
                const refusal = await check(holding, incomingBytes);
                if (plan.id === 'late-target') {
                  mutationCalls += 1;
                  Object.assign(plan, { name: 'CORRUPTED TARGET', createdBy: 'CORRUPTED DISPLAY' });
                  Object.assign(plan.input, { bytes: 'WRONG INPUT', sha256: 'WRONG HASH' });
                }
                return refusal;
              });
            } catch (failure) {
              if (plan.id === 'late-target') operationFailure = failure;
              throw failure;
            }
          });
          return {
            ...fixture,
            port,
            async close() {
              closeCalls += 1;
              await closeAfterSavedPlanSnapshot(
                {
                  history: { savedPlans: fixture.readers.savedPlans },
                  close: () => fixture.close(),
                },
                ['late-target', 'late-sentinel', 'saved-other-work-package'],
                (state) => {
                  finalState = state;
                },
              );
            },
          };
        },
      }),
      { focus: ['savedPlans.write:late-body-failure'] },
    );

    const execution = report.cases[0];
    expect(execution.status).toBe('failed');
    if (execution.status !== 'failed') throw new Error('mutated late memory request passed');
    // Proof: mutating the real request after its callback used to reach and certify the
    // corrupted record; the detached boundary now refuses it and rolls the target back.
    expect(Bun.stripANSI(execution.failure)).toContain('+   "reached": false,');
    expect(operationFailure).toHaveProperty(
      'message',
      'saved-plan schedule boundary lacks complete header and input',
    );
    expect({ targetAttempts, callbackCalls, mutationCalls, observations }).toEqual({
      targetAttempts: 1,
      callbackCalls: 1,
      mutationCalls: 1,
      observations: [{ holding: { plans: 1, bytes: 9 }, incomingBytes: 33 }],
    });
    const target = expectedTask62Plan(
      'late-target',
      'Late target',
      522,
      'late-input-🔧',
      15,
      '9dffefcc444c719ff14991008d275645a34f081c07aa54fd1fb39f51488b4df4',
      {
        body: 'late-schedule-📆',
        bytes: 18,
        sha256: '67f1fdbc1d60444b0f4a7e14af440a54c9be6cb9004c37a71db3a6c70745d160',
      },
    );
    expect(boundary).toEqual({
      header: {
        ...target.header,
        name: 'CORRUPTED TARGET',
        createdBy: 'CORRUPTED DISPLAY',
        inputBytes: 11,
        inputSha256: 'WRONG HASH',
      },
      bodies: { input: 'WRONG INPUT', schedule: null },
    });
    expect(finalState).toEqual(
      expectedTask62PublicState(
        ['late-target', 'late-sentinel', 'saved-other-work-package'],
        [
          expectedTask62Plan(
            'late-sentinel',
            'Late sentinel',
            521,
            'held-🔒',
            9,
            'bf34514df96c59c2de5d80148fbe17a5b9242635ca3ecc7aa38e23842f478355',
          ),
          task62OtherPlan(),
        ],
      ),
    );
    expect(closeCalls).toBe(1);
  });

  it('requires complete memory setup before a target can restore a deleted sentinel', async () => {
    const source = await seedMemorySource();
    let targetAttempts = 0;
    let closeCalls = 0;
    const base = source.history.savedPlans;
    const port = replaceSavedPlanWrite(base, (write) => async (plan, check) => {
      if (plan.id === 'quota-refused') {
        targetAttempts += 1;
        await base.write(
          {
            id: 'saved-other-work-package',
            workPackageId: 'work-package-b',
            name: 'Other work package sentinel',
            createdBy: 'Quota Writer',
            createdById: 'owner-b',
            createdAt: 500,
            input: {
              schemaVersion: 11,
              bytes: 'é',
              sha256: '4a99557e4033c3539de2eb65472017cad5f9557f7a0625a09f1c3f6e2ba69c4c',
            },
            schedule: { present: false, absentReason: 'pending' },
          },
          () => Promise.resolve(null),
        );
      }
      const outcome = await write(plan, check);
      if (plan.id === 'quota-held')
        expect(
          await base.deleteOf('saved-other-work-package', {
            kind: 'legacy',
            actorId: 'owner-b',
            source: 'internal',
            operation: 'delete',
          }),
        ).toBe('touched');
      return outcome;
    });
    const report = await runCases(
      existingStoreRegistrations({
        ...openers,
        savedPlans: (caseId) =>
          Promise.resolve({
            fixtureId: `memory:${caseId}`,
            port,
            journalAppender: source.journal,
            seed: DETERMINISTIC_SEED,
            readers: readersOf(source),
            scenario: { kind: 'ordinary' },
            close: async () => {
              closeCalls += 1;
              await source.close();
            },
          }),
      }),
      { focus: ['savedPlans.write:quota-refusal'] },
    );
    expect(report.cases[0]?.status).toBe('failed');
    // Proof: deleting work package B through the real port after A setup now fails the
    // complete prerequisite before the target wrapper can repair it.
    expect(targetAttempts).toBe(0);
    expect(closeCalls).toBe(1);
  });

  it('settles and reports both memory quota-window errors before close', async () => {
    const source = await seedMemorySource();
    let rivalSettled = false;
    let closeCalls = 0;
    const base = source.history.savedPlans;
    const primary = replaceSavedPlanWrite(
      base,
      (write) => (plan, check) =>
        plan.id !== 'quota-window-last'
          ? write(plan, check)
          : write(plan, async (holding, incomingBytes) => {
              await check(holding, incomingBytes);
              throw new Error('memory quota primary failure');
            }),
    );
    const rival = replaceSavedPlanWrite(base, (write) => async (plan, check) => {
      await write(plan, check);
      rivalSettled = true;
      throw new Error('memory quota rival failure');
    });
    const report = await runCases(
      existingStoreRegistrations({
        ...openers,
        savedPlans: (caseId) =>
          Promise.resolve({
            fixtureId: `memory:${caseId}`,
            port: primary,
            journalAppender: source.journal,
            seed: DETERMINISTIC_SEED,
            readers: readersOf(source),
            scenario: {
              kind: 'competing-history-write',
              rivalWriter: rival,
              expectedRival: 'quota-refused',
            },
            close: async () => {
              closeCalls += 1;
              if (!rivalSettled) throw new Error('memory source closed before quota rival settled');
              await source.close();
            },
          }),
      }),
      { focus: ['savedPlans.write:quota-window'] },
    );
    const failure = report.cases[0];
    expect(failure.status).toBe('failed');
    if (failure.status !== 'failed') throw new Error('dual quota failure unexpectedly passed');
    // Proof: throwing after the real callback still awaited the queued real rival;
    // removing rival settlement lost this second cause and closed before settlement.
    expect(failure.failure).toContain('quota primary and rival both failed');
    expect(failure.failure).toContain('memory quota primary failure');
    expect(failure.failure).toContain('memory quota rival failure');
    expect({ rivalSettled, closeCalls }).toEqual({ rivalSettled: true, closeCalls: 1 });
  });

  it('refuses prewrite and successful-incomplete memory saved-plan proofs', async () => {
    const prewriteProbe: SavedPlanPhaseProbe = { attempts: 0, closeCalls: 0, state: null };
    const probes = Array.from({ length: 5 }, (): SavedPlanPhaseProbe => ({
      attempts: 0,
      closeCalls: 0,
      state: null,
    }));
    const [
      prewrite,
      utf8Partial,
      headerNoop,
      principalPartial,
      renameCollateral,
      deleteCollateral,
    ] = await Promise.all([
      proveFault(savedPlanUtf8LengthFault, openConformanceMemorySource, (source) =>
        rejectSavedPlanBeforeWrite(source, prewriteProbe),
      ),
      proveFault(savedPlanUtf8LengthFault, openConformanceMemorySource, (source) =>
        weakenSavedPlanWrite(source, probes[0], 'bodies'),
      ),
      proveFault(savedPlanHeaderOnlyFault, openConformanceMemorySource, (source) =>
        weakenSavedPlanWrite(source, probes[1], 'bodies'),
      ),
      proveFault(savedPlanPrincipalFault, openConformanceMemorySource, (source) =>
        weakenSavedPlanWrite(source, probes[2], 'creator-display'),
      ),
      proveFault(savedPlanUnknownRenameFault, openConformanceMemorySource, (source) =>
        collateralSavedPlanTouch(source, probes[3], 'renameTo'),
      ),
      proveFault(savedPlanUnknownDeleteFault, openConformanceMemorySource, (source) =>
        collateralSavedPlanTouch(source, probes[4], 'deleteOf'),
      ),
    ]);

    // Proof: the historical unguarded preflight classified these five faults as
    // observed; the complete prerequisites now keep every lower-path run phase-failed.
    expect(
      [prewrite, utf8Partial, headerNoop, principalPartial, renameCollateral, deleteCollateral].map(
        ({ kind }) => kind,
      ),
    ).toEqual([
      'phase-failed',
      'phase-failed',
      'phase-failed',
      'phase-failed',
      'phase-failed',
      'phase-failed',
    ]);
    expect(
      [prewrite, utf8Partial, headerNoop, principalPartial, renameCollateral, deleteCollateral].map(
        (proof) =>
          proof.kind === 'phase-failed' ? { phase: proof.phase, failure: proof.failure } : null,
      ),
    ).toEqual([
      { phase: 'saved-plan:utf8-length', failure: 'fault did not reach saved-plan:utf8-length' },
      { phase: 'saved-plan:utf8-length', failure: 'fault did not reach saved-plan:utf8-length' },
      { phase: 'saved-plan:header-only', failure: 'fault did not reach saved-plan:header-only' },
      { phase: 'saved-plan:principals', failure: 'fault did not reach saved-plan:principals' },
      {
        phase: 'saved-plan:unknown-rename',
        failure: 'fault did not reach saved-plan:unknown-rename',
      },
      {
        phase: 'saved-plan:unknown-delete',
        failure: 'fault did not reach saved-plan:unknown-delete',
      },
    ]);
    expect(prewriteProbe).toEqual({
      attempts: 1,
      closeCalls: 1,
      state: { reads: [null, null], lists: [[], []], principals: [null, null] },
    });
    // Proof: suppressing only the lower real writes left the body states null and
    // creator state empty; this equality failed with Expected - 166 / Received + 5.
    expect(probes).toEqual([
      { attempts: 1, closeCalls: 1, state: expectedTask61PartialBodiesState() },
      { attempts: 1, closeCalls: 1, state: expectedTask61PartialBodiesState() },
      { attempts: 1, closeCalls: 1, state: expectedTask61PartialCreatorState() },
      { attempts: 1, closeCalls: 1, state: expectedTask61CollateralState() },
      { attempts: 1, closeCalls: 1, state: expectedTask61CollateralState() },
    ]);
  });
});

describe('permanent runtime storage conformance', () => {
  const open = () => {
    const { source } = openMemorySourceFixture();
    return Promise.resolve({ source, close: () => source.close() });
  };
  runtimeCommandConformance(open);
  runtimeRecordConformance(open);
});

describe('memory settings source conformance', () => {
  it('executes all four settings assertions on the actual catalog', async () => {
    const report = await runCases(existingStoreRegistrations(openers), {
      focus: SETTINGS_CASE_IDS,
    });
    const failure = report.cases.find(({ status }) => status === 'failed');
    if (failure?.status === 'failed') throw new Error(failure.failure);
    expect(report.cases.map(({ caseId, status }) => ({ caseId, status }))).toEqual(
      SETTINGS_CASE_IDS.map((caseId) => ({ caseId, status: 'passed' })),
    );
  });

  it('discards settings and descendant revisions on refusal, then commits the next borrowed write', async () => {
    const caseId = 'settings.write:refusal-and-clear' as const;
    const report = await runCases([
      {
        family: 'settings',
        caseId,
        async openAndRun() {
          const source = await seedMemorySource(
            openConformanceMemorySource,
            async (seeded) => seedSettingCase(seeded.stores, DETERMINISTIC_SEED),
            'shared-project',
          );
          const fixture = memoryFixture(source, 'settings', caseId);
          return {
            fixtureId: fixture.fixtureId,
            assert: () => assertSettingSettlement(source.uow, fixture),
            close: () => fixture.close(),
          };
        },
      },
    ]);
    const failure = report.cases.find(({ status }) => status === 'failed');
    if (failure?.status === 'failed') throw new Error(failure.failure);
    expect(report.cases.map(({ caseId, status }) => ({ caseId, status }))).toEqual([
      { caseId, status: 'passed' },
    ]);
  });
});
