import { rejects } from 'node:assert/strict';

import type { RuntimeClaim, RuntimeReceipt2 } from '@wbs/contracts';
import type { NewJournalEntry, PlanEvent, StepUnbindOutcome, TransactionalStores } from '@wbs/core';
import { SavedPlanService } from '@wbs/core';
import { seedLegacyPackageParent } from '@wbs/core/testing/legacy-package-source-fixture';
import { fastScheduler } from '@wbs/core/testing/scheduler-fixture';
import { workItemRow } from '@wbs/core/testing/work-item-fixture';
import { describe, expect, it } from 'bun:test';

import { inMemoryClaims, memoryClaimTable } from './claim-fixture';
import { bindStores, MemoryState } from './memory-stores';
import { memoryProgressTable } from './progress-fixture';
import {
  openMemorySource,
  openMemorySourceFixture,
  openMemorySourceWithCaptureReadSeam,
} from './source';

const stamp = { at: 1, by: 'owner' };
const STORE_BINDINGS = [
  'actuals',
  'attempts',
  'blockages',
  'budgets',
  'calendarMarkers',
  'capacity',
  'claims',
  'demands',
  'dependencies',
  'directory',
  'estimates',
  'eventLog',
  'externalDependencyAuthoring',
  'journal',
  'measureEstimates',
  'measures',
  'planEvents',
  'priorityBands',
  'progress',
  'resourceCapacity',
  'runtimeCommands',
  'settings',
  'spaces',
  'stepCatalogue',
  'stepParallels',
  'steps',
  'subtrees',
  'typedDependencies',
  'users',
  'workItems',
  'workPackages',
] as const satisfies readonly (keyof TransactionalStores)[];

describe('fixture-local subtree reattachment', () => {
  const parent = workItemRow({ id: 'restored', workPackageId: 'package' });
  const child = workItemRow({ id: 'surviving', workPackageId: 'package', position: 20 });
  const copy = {
    rows: [parent],
    reparented: [{ id: child.id, parentId: parent.id, position: 5 }],
    respaced: [],
    estimates: [],
    actuals: [],
    progress: [],
    measures: [],
    demands: [],
    assignments: [],
    dependencies: [],
    removedEstimates: [],
    removedActuals: [],
    removedProgress: [],
    removedMeasures: [],
  };

  it('reattaches a surviving child to the restored parent', async () => {
    const { workItems, subtrees } = bindStores(new MemoryState());
    await workItems.insert(child, [], stamp);

    expect(await subtrees.insertSubtree(copy, stamp)).toBe('written');
    expect(await workItems.findById(parent.id)).toEqual(parent);
    expect(await workItems.findById(child.id)).toEqual({
      ...child,
      parentId: parent.id,
      position: 5,
    });
  });

  it('throws when the child to reattach is absent', async () => {
    const { subtrees } = bindStores(new MemoryState());
    await rejects(subtrees.insertSubtree(copy, stamp), /cannot move unknown surviving/);
  });
});

it('refuses scoped saved-plan writes without a transactional membership source', async () => {
  const source = openMemorySource();
  const scoped = {
    principal: { id: 'writer' },
    organizationId: 'org-a',
    actorId: 'writer',
    role: 'admin' as const,
    operation: 'rename' as const,
  };
  expect(() => source.history.savedPlans.renameTo('missing', 'No', scoped)).toThrow(
    'cannot classify scoped writes',
  );
  expect(() =>
    source.history.savedPlans.deleteOf('missing', { ...scoped, operation: 'delete' }),
  ).toThrow('cannot classify scoped writes');
  expect(() =>
    source.history.savedPlans.write(
      {
        id: 'missing',
        workPackageId: 'p1',
        name: 'No',
        createdBy: 'writer',
        createdById: 'writer',
        createdAt: 1,
        input: { schemaVersion: 1, bytes: '{}', sha256: 'x' },
        schedule: { present: false, absentReason: 'unavailable' },
      },
      () => Promise.resolve(null),
      { ...scoped, operation: 'save' },
    ),
  ).toThrow('cannot classify scoped writes');
  await source.close();
});

async function defineProjectStep(
  stores: Pick<TransactionalStores, 'stepCatalogue'>,
  id: string,
  name: string,
  code: string,
  position: number,
  scope = { organizationId: 'fixture-legacy-org', projectId: 'fixture-project' },
) {
  const defined = await stores.stepCatalogue.defineAndBindStep(
    scope.organizationId,
    { id, name, code, position, defaultAllowancePercent: 0, defaultEstimateUnit: 'workdays' },
    {
      bindingId: id + ':binding',
      scopeKind: 'project',
      scopeId: scope.projectId,
      workItemTypeId: null,
      position,
    },
    stamp,
  );
  if (!defined.ok) throw new Error('current Source fixture step refused: ' + defined.reason);
  return defined;
}

async function seededSource(fixture = openMemorySourceFixture()) {
  const source = fixture.source;
  await source.stores.users.create(
    { id: 'owner', username: 'owner', passwordHash: 'x', createdAt: 1 },
    stamp,
  );
  seedLegacyPackageParent(fixture, {
    organizationId: 'fixture-legacy-org',
    projectId: 'fixture-project',
    creator: 'owner',
  });
  await defineProjectStep(source.stores, 'st-1', 'Dev', 'dev', 10);
  await source.stores.workPackages.create(
    {
      id: 'p1',
      name: 'Before',
      projectId: 'fixture-project',
      restricted: false,
      estimateMethod: 'pert',
      depReach: 'whole-item',
      pertWeights: { optimistic: 1, realistic: 4, pessimistic: 1 },
      estimateRounding: 'round',
      startDate: null,
      solutionRef: null,
      revision: 0,
      createdAt: 1,
      optimizationEnabled: false,
      scheduleEngine: 'fast',
      scheduleObjective: 'pri',
    },
    [],
    stamp,
  );
  return source;
}

it('commits and rolls back work-package-seeded blockage facts and cascades removed owners', async () => {
  const source = await seededSource();
  await source.stores.workItems.insert(
    workItemRow({ id: 'wi-blocked', workPackageId: 'p1' }),
    [],
    stamp,
  );
  const fact = { workItemId: 'wi-blocked', stepId: 'st-1', blockedAt: 123 };
  await source.uow.run(async (scope) => {
    expect(await scope.stores.blockages.set(fact, stamp)).toBe('written');
    expect(await scope.stores.blockages.listByWorkItems('p1', [fact.workItemId])).toEqual([fact]);
    return { commit: false, value: undefined };
  });
  // Proof: committing a refused staged batch made this read contain the fact; watched 2026-10-13.
  expect(await source.stores.blockages.listByWorkPackage('p1')).toEqual([]);
  await source.uow.run(async (scope) => {
    expect(await scope.stores.blockages.set(fact, stamp)).toBe('written');
    expect(await scope.stores.blockages.listByWorkPackage('p1')).toEqual([fact]);
    return { commit: true, value: undefined };
  });
  // Proof: omitting MemoryState's blockage-table copy left this read empty; watched 2026-10-13.
  expect(await source.stores.blockages.listByWorkPackage('p1')).toEqual([fact]);
  await source.uow.run(async (scope) => {
    await scope.stores.blockages.remove(fact.workItemId, fact.stepId, stamp);
    return { commit: false, value: undefined };
  });
  // Proof: omitting the table copy from MemoryState.replaceWith made the committed
  // remove below leave the original fact; watched 2026-10-13.
  expect(await source.stores.blockages.listByWorkPackage('p1')).toEqual([fact]);
  await source.uow.run(async (scope) => {
    await scope.stores.blockages.remove(fact.workItemId, fact.stepId, stamp);
    return { commit: true, value: undefined };
  });
  expect(await source.stores.blockages.listByWorkPackage('p1')).toEqual([]);
  expect(await source.stores.blockages.set(fact, stamp)).toBe('written');
  await source.stores.workItems.remove([fact.workItemId], [], stamp);
  expect(await source.stores.blockages.listByWorkPackage('p1')).toEqual([]);
  await source.close();
});

function mutateReturned(value: unknown): boolean {
  if (Array.isArray(value)) return value.length > 0 && mutateReturned(value[0]);
  if (value instanceof Map) {
    value.set('caller-mutation', 1);
    return true;
  }
  if (value === null || typeof value !== 'object') return false;
  for (const [key, member] of Object.entries(value)) {
    if (typeof member === 'string') {
      Reflect.set(value, key, `${member}:caller-mutation`);
      return true;
    }
    if (mutateReturned(member)) return true;
  }
  return false;
}

function mutateStringArray(value: unknown): boolean {
  if (
    !Array.isArray(value) ||
    value.length === 0 ||
    value.some((entry) => typeof entry !== 'string')
  )
    return false;
  const firstElement: unknown = value[0];
  if (typeof firstElement !== 'string') return false;
  value[0] = `${firstElement}:caller-mutation`;
  return true;
}

async function expectDetachedReads(stores: TransactionalStores): Promise<void> {
  expect(Object.keys(stores).sort()).toEqual([...STORE_BINDINGS]);
  const spaces = stores.spaces;
  if (spaces === undefined) throw new Error('memory detachment fixture has no spaces store');
  const organizationId = 'fixture-legacy-org';
  const projectId = 'fixture-project';
  const spaceId = 'detached-member-space';
  const createdSpace = await spaces.create(
    { id: 'detached-created-space', organizationId, name: 'Created space' },
    stamp,
  );
  expect(createdSpace.ok).toBeTrue();
  if (!createdSpace.ok) throw new Error('detachment fixture could not create its space');
  expect(
    await spaces.create({ id: spaceId, organizationId, name: 'Member space' }, stamp),
  ).toMatchObject({ ok: true });
  expect(await spaces.addProject(organizationId, spaceId, projectId, null, stamp)).toEqual({
    ok: true,
    position: 10,
  });
  const projectTarget = await stores.settings.readTarget(
    { level: 'project', id: projectId },
    organizationId,
  );
  if (projectTarget === null)
    throw new Error('detachment fixture project settings target is absent');
  expect(projectTarget).toEqual({
    kind: 'project',
    chain: { level: 'project', organizationId, spaceId, projectId },
  });
  await stores.directory.addWorkItemType({ id: 'detached-type', name: 'Detached type' }, stamp);
  expect(
    await stores.settings.write(
      projectTarget,
      { key: 'allowedWorkItemTypes', value: ['detached-type'] },
      stamp,
    ),
  ).toEqual({ ok: true });
  expect(
    await stores.settings.write(projectTarget, { key: 'budgetFactor', value: 2.5 }, stamp),
  ).toEqual({ ok: true });
  const packageTarget = await stores.settings.readTarget(
    { level: 'work_package', id: 'p1' },
    organizationId,
  );
  if (packageTarget === null)
    throw new Error('detachment fixture package settings target is absent');
  expect(packageTarget).toEqual({
    kind: 'work_package',
    chain: { level: 'work_package', organizationId, spaceId, projectId, workPackageId: 'p1' },
    restricted: false,
  });
  const readAllowedTypes = async () =>
    (await stores.settings.capture(packageTarget)).values.find(
      (entry) => entry.key === 'allowedWorkItemTypes',
    )?.value;
  expect(await readAllowedTypes()).toEqual(['detached-type']);

  const createdUser = await stores.users.create(
    { id: 'reader', username: 'reader', passwordHash: 'x', createdAt: 2 },
    stamp,
  );
  const workItem = workItemRow({ id: 'wi-1', workPackageId: 'p1', name: 'Stored work' });
  await stores.workItems.insert(workItem, [], stamp);
  const addedStep = await defineProjectStep(stores, 'step-memory', 'Stored step', 'stored', 20);
  await stores.dependencies.add(
    { id: 'dep-1', workPackageId: 'p1', predecessorId: 'wi-1', successorId: 'wi-2' },
    stamp,
  );
  await stores.typedDependencies.add(
    {
      id: 'typed-1',
      workPackageId: 'p1',
      predecessor: { workPackageId: 'p1', scope: 'whole', workItemId: 'wi-1' },
      successor: { workPackageId: 'p1', scope: 'whole', workItemId: 'wi-2' },
      type: 'FS',
    },
    stamp,
  );
  await stores.estimates.set(
    { workItemId: 'wi-1', stepId: 'step-memory', optimistic: 1, realistic: 2, pessimistic: 3 },
    stamp,
  );
  await stores.actuals.set(
    { workItemId: 'wi-1', stepId: 'step-memory', days: 2, recordedAt: 2 },
    stamp,
  );
  await stores.measures.set(
    {
      workItemId: 'wi-1',
      stepId: 'step-memory',
      metric: 'token_estimate',
      value: 5,
      recordedAt: 2,
    },
    stamp,
  );
  // Started before the node is stated done: a done node refuses a start.
  await stores.attempts.start(
    {
      workItemId: 'wi-1',
      stepId: 'step-memory',
      startedAt: 2,
      executorPersonId: null,
      reference: 'stored reference',
      note: null,
    },
    stamp,
  );
  await stores.progress.set(
    { workItemId: 'wi-1', stepId: 'step-memory', state: 'done', statedAt: 2 },
    stamp,
  );
  await stores.stepParallels.set(
    { workItemId: 'wi-1', stepId: 'step-memory', maxParallel: 1 },
    stamp,
  );
  await stores.claims.add(
    [
      {
        id: 'claim-1',
        workItemId: 'wi-1',
        stepId: 'step-memory',
        personId: 'person-1',
        runId: 'stored run',
        parentClaimId: null,
        accountId: 'owner',
      },
    ],
    [],
    stamp,
    [],
  );
  await stores.directory.addResource(
    { id: 'resource-1', name: 'Stored resource', kind: 'divisible', unitLabel: 'GB' },
    stamp,
  );
  await stores.resourceCapacity.set('p1', 'resource-1', 8, stamp);
  await stores.demands.set('wi-1', 'resource-1', 2, stamp);
  const recorded = await stores.eventLog.recordEvent(
    'work-package:p1',
    { nested: { label: 'stored message' } },
    2,
  );
  const tag = await stores.directory.addTag({ id: 'tag-1', name: 'Stored tag' }, stamp);
  await stores.capacity.set('p1', 'team-1', 3, stamp);
  const markerWritten = await stores.calendarMarkers.create({
    id: '10000000-0000-4000-8000-000000000001',
    workPackageId: 'p1',
    date: '2026-09-10',
    name: 'Stored marker',
    color: null,
    createdAt: 2,
  });
  await stores.journal.append(
    {
      id: 'journal-1',
      workPackageId: 'p1',
      userId: 'owner',
      personId: null,
      kind: 'rename',
      payload: { nested: { label: 'stored payload' } },
      inverse: { type: 'rename' },
      preconditions: { 'wi-1': 0 },
      createdAt: 2,
    },
    {
      id: 'plan-event-1',
      workPackageId: 'p1',
      userId: 'owner',
      kind: 'rename',
      label: 'Stored event',
      workItemId: 'wi-1',
      stepId: null,
      before: { name: 'Before' },
      after: { name: 'After' },
      createdAt: 2,
    },
  );
  const created = await stores.workPackages.create(
    {
      id: 'p2',
      name: 'Stored work package',
      projectId: 'fixture-project',
      restricted: false,
      estimateMethod: 'pert',
      depReach: 'whole-item',
      pertWeights: { optimistic: 1, realistic: 4, pessimistic: 1 },
      estimateRounding: 'round',
      startDate: null,
      solutionRef: { slug: 'stored-slug', url: 'https://example.invalid/stored' },
      revision: 0,
      createdAt: 2,
    },
    [],
    stamp,
  );
  const updated = await stores.workPackages.update('p1', { name: 'Stored update' }, stamp);

  // Raw persistence fixtures exercise detachment, not receiver business acceptance.
  const runtimeScope = { organizationId: 'org-1', workPackageId: 'p1', personId: 'person-1' };
  const grant = await stores.runtimeCommands.compareAuthority(runtimeScope, null, 'runtime-owner');
  const runtimeClaim: RuntimeClaim = {
    claimId: 'runtime-claim',
    workItemId: 'wi-1',
    stepId: 'step-memory',
    parentClaimId: null,
    execution: {
      storeId: 'runtime-store',
      runId: 'runtime-run',
      attemptId: 'runtime-attempt',
      sessionId: 'runtime-session',
    },
  };
  await stores.runtimeCommands.insertBinding(runtimeScope, runtimeClaim);
  const ledger = await stores.runtimeCommands.inspectLedger();
  const runtimeReceipt: RuntimeReceipt2 = {
    schemaVersion: 2,
    ledgerId: ledger.ledgerId,
    scope: runtimeScope,
    commandId: 'runtime-command',
    requestDigest: 'a'.repeat(64),
    actorId: 'owner',
    acceptance: {
      kind: 'write',
      authority: { ownerId: 'runtime-owner', generation: 1 },
      claim: runtimeClaim,
      basisAfter: `rb1:${'b'.repeat(64)}`,
      applied: [{ index: 0, kind: 'setProgress' }],
    },
  };
  await stores.runtimeCommands.insertAcceptance({
    schemaVersion: 2,
    scope: runtimeScope,
    commandId: runtimeReceipt.commandId,
    canonicalRequest: 'raw detached-value fixture',
    requestDigest: runtimeReceipt.requestDigest,
    receipt: runtimeReceipt,
  });
  const readRuntimeAcceptance = () =>
    stores.runtimeCommands.readAcceptance(runtimeScope, runtimeReceipt.commandId);

  const cases: readonly {
    readonly name: string;
    readonly returned: unknown;
    readonly reread: () => Promise<unknown>;
    readonly mutate?: (value: unknown) => boolean;
  }[] = [
    {
      name: 'space create',
      returned: createdSpace.space,
      reread: () => spaces.findIn(organizationId, 'detached-created-space'),
    },
    {
      name: 'space find',
      returned: await spaces.findIn(organizationId, spaceId),
      reread: () => spaces.findIn(organizationId, spaceId),
    },
    {
      name: 'space list',
      returned: await spaces.listIn(organizationId),
      reread: () => spaces.listIn(organizationId),
    },
    {
      name: 'space member rows',
      returned: await spaces.membersOf(organizationId, spaceId),
      reread: () => spaces.membersOf(organizationId, spaceId),
    },
    {
      name: 'space member map',
      returned: await spaces.membersIn(organizationId),
      reread: () => spaces.membersIn(organizationId),
    },
    {
      name: 'space member map nested rows',
      returned: (await spaces.membersIn(organizationId)).get(spaceId),
      reread: async () => (await spaces.membersIn(organizationId)).get(spaceId),
    },
    {
      name: 'settings project target',
      returned: await stores.settings.readTarget(
        { level: 'project', id: projectId },
        organizationId,
      ),
      reread: () => stores.settings.readTarget({ level: 'project', id: projectId }, organizationId),
    },
    {
      name: 'settings package target',
      returned: await stores.settings.readTarget(
        { level: 'work_package', id: 'p1' },
        organizationId,
      ),
      reread: () => stores.settings.readTarget({ level: 'work_package', id: 'p1' }, organizationId),
    },
    {
      name: 'settings capture',
      returned: await stores.settings.capture(packageTarget),
      reread: () => stores.settings.capture(packageTarget),
    },
    {
      name: 'settings captured allowed type array',
      returned: await readAllowedTypes(),
      reread: readAllowedTypes,
      mutate: mutateStringArray,
    },
    {
      name: 'settings package IDs',
      returned: await stores.settings.packageIds(projectTarget),
      reread: () => stores.settings.packageIds(projectTarget),
      mutate: mutateStringArray,
    },
    {
      name: 'runtime ledger',
      returned: await stores.runtimeCommands.inspectLedger(),
      reread: () => stores.runtimeCommands.inspectLedger(),
    },
    {
      // Proof: bypassing both runtime detachers returned the shared CAS grant; both boundaries reread caller-mutation.
      name: 'runtime authority CAS',
      returned: grant,
      reread: () => stores.runtimeCommands.readAuthority(runtimeScope),
    },
    {
      name: 'runtime authority read',
      returned: await stores.runtimeCommands.readAuthority(runtimeScope),
      reread: () => stores.runtimeCommands.readAuthority(runtimeScope),
    },
    {
      name: 'runtime claim binding',
      returned: await stores.runtimeCommands.readBinding(runtimeScope, runtimeClaim.claimId),
      reread: () => stores.runtimeCommands.readBinding(runtimeScope, runtimeClaim.claimId),
    },
    {
      name: 'runtime attempt binding execution',
      returned: (
        await stores.runtimeCommands.readAttemptBinding(
          runtimeScope,
          'runtime-store',
          'runtime-attempt',
        )
      )?.execution,
      reread: async () =>
        (
          await stores.runtimeCommands.readAttemptBinding(
            runtimeScope,
            'runtime-store',
            'runtime-attempt',
          )
        )?.execution,
    },
    {
      name: 'runtime acceptance envelope',
      returned: await readRuntimeAcceptance(),
      reread: readRuntimeAcceptance,
    },
    {
      name: 'runtime acceptance receipt scope',
      returned: (await readRuntimeAcceptance())?.receipt.scope,
      reread: async () => (await readRuntimeAcceptance())?.receipt.scope,
    },
    {
      name: 'runtime acceptance receipt claim execution',
      returned: (await readRuntimeAcceptance())?.receipt,
      reread: async () => (await readRuntimeAcceptance())?.receipt,
      mutate(value) {
        if (value === null || typeof value !== 'object') return false;
        const acceptance = Reflect.get(value, 'acceptance') as RuntimeReceipt2['acceptance'];
        if (acceptance.kind !== 'write') return false;
        Reflect.set(acceptance.claim.execution, 'sessionId', 'caller-session');
        Reflect.set(acceptance.applied, 0, { index: 0, kind: 'setMeasure' });
        return true;
      },
    },
    {
      name: 'users',
      returned: createdUser,
      reread: () => stores.users.findById('reader'),
    },
    {
      name: 'step definition',
      returned: addedStep.definition,
      reread: async () =>
        (await stores.stepCatalogue.readCatalogue(organizationId))?.definitions.find(
          ({ id }) => id === 'step-memory',
        ),
    },
    {
      name: 'step list',
      returned: await stores.steps.listByWorkPackage('p1'),
      reread: () => stores.steps.listByWorkPackage('p1'),
    },
    {
      name: 'package step values',
      returned: await stores.stepCatalogue.readPackage(organizationId, 'p1'),
      reread: () => stores.stepCatalogue.readPackage(organizationId, 'p1'),
    },
    {
      name: 'step parallelism',
      returned: await stores.stepParallels.listByWorkPackage('p1'),
      reread: () => stores.stepParallels.listByWorkPackage('p1'),
    },
    {
      name: 'dependencies',
      returned: await stores.dependencies.listByWorkPackage('p1'),
      reread: () => stores.dependencies.listByWorkPackage('p1'),
    },
    {
      name: 'typed dependencies',
      returned: await stores.typedDependencies.listByWorkPackage('p1'),
      reread: () => stores.typedDependencies.listByWorkPackage('p1'),
    },
    {
      name: 'directory',
      returned: tag,
      reread: async () => (await stores.directory.listTags())[0],
    },
    {
      name: 'capacity map',
      returned: await stores.capacity.slotsFor('p1'),
      reread: () => stores.capacity.slotsFor('p1'),
    },
    {
      name: 'priority bands',
      returned: await stores.priorityBands.listFor('p1'),
      reread: () => stores.priorityBands.listFor('p1'),
    },
    {
      name: 'calendar markers',
      returned: markerWritten.ok ? markerWritten.marker : markerWritten,
      reread: async () => (await stores.calendarMarkers.listFor('p1'))[0],
    },
    {
      name: 'work item list',
      returned: await stores.workItems.listByWorkPackage('p1'),
      reread: () => stores.workItems.listByWorkPackage('p1'),
    },
    {
      name: 'work item find',
      returned: await stores.workItems.findById('wi-1'),
      reread: () => stores.workItems.findById('wi-1'),
    },
    {
      name: 'actuals',
      returned: await stores.actuals.listByWorkPackage('p1'),
      reread: () => stores.actuals.listByWorkPackage('p1'),
    },
    {
      name: 'estimates',
      returned: await stores.estimates.listByWorkPackage('p1'),
      reread: () => stores.estimates.listByWorkPackage('p1'),
    },
    {
      name: 'measures',
      returned: await stores.measures.listByWorkPackage('p1'),
      reread: () => stores.measures.listByWorkPackage('p1'),
    },
    {
      name: 'progress',
      returned: await stores.progress.listByWorkPackage('p1'),
      reread: () => stores.progress.listByWorkPackage('p1'),
    },
    {
      name: 'claims',
      returned: await stores.claims.listByWorkPackage('p1'),
      reread: () => stores.claims.listByWorkPackage('p1'),
    },
    {
      name: 'resource capacities',
      returned: await stores.resourceCapacity.listFor('p1'),
      reread: () => stores.resourceCapacity.listFor('p1'),
    },
    {
      name: 'demands',
      returned: await stores.demands.listByWorkPackage('p1'),
      reread: () => stores.demands.listByWorkPackage('p1'),
    },
    {
      name: 'attempts',
      returned: await stores.attempts.listByWorkPackage('p1'),
      reread: () => stores.attempts.listByWorkPackage('p1'),
    },
    {
      name: 'event record',
      returned: recorded,
      reread: async () => (await stores.eventLog.rangeSince('work-package:p1', -1))[0],
    },
    {
      name: 'event range',
      returned: await stores.eventLog.rangeSince('work-package:p1', -1),
      reread: () => stores.eventLog.rangeSince('work-package:p1', -1),
    },
    {
      name: 'plan events',
      returned: await stores.planEvents.listFor('p1', {}),
      reread: () => stores.planEvents.listFor('p1', {}),
      mutate(value) {
        if (!Array.isArray(value)) return false;
        value.push({ caller: 'mutation' });
        return true;
      },
    },
    {
      name: 'journal',
      returned: await stores.journal.entriesFor({
        workPackageId: 'p1',
        userId: 'owner',
        personId: null,
      }),
      reread: () =>
        stores.journal.entriesFor({ workPackageId: 'p1', userId: 'owner', personId: null }),
    },
    {
      name: 'work package create',
      returned: created,
      reread: () => stores.workPackages.findById('p2'),
    },
    {
      name: 'work package update',
      returned: updated,
      reread: () => stores.workPackages.findById('p1'),
    },
    {
      name: 'work package slug',
      returned: await stores.workPackages.findBySolutionSlug('stored-slug'),
      reread: () => stores.workPackages.findBySolutionSlug('stored-slug'),
    },
  ];

  for (const checked of cases) {
    const before = structuredClone(checked.returned);
    expect((checked.mutate ?? mutateReturned)(checked.returned), checked.name).toBeTrue();
    expect(checked.returned, checked.name).not.toEqual(before);
    // Proof: bypassing the catalog detacher made both boundary cases reread the
    // user id as `reader:caller-mutation` instead of `reader`.
    expect(await checked.reread(), checked.name).toEqual(before);
  }
}

describe('the staged memory source', () => {
  for (const commit of [true, false] as const) {
    it(`saves committed capture and independent history while a batch ${commit ? 'commits' : 'refuses'}`, async () => {
      const source = await seededSource();
      const service = new SavedPlanService({
        capture: source.history.savedPlanCapture,
        plans: source.history.savedPlans,
        digest: {
          sha256: (bytes) => Promise.resolve(`digest:${String(bytes.length)}`),
        },
        newId: () => (commit ? 'saved-commit' : 'saved-rollback'),
        now: () => 10,
        scheduler: fastScheduler,
      });
      let releaseBatch = (): void => undefined;
      const held = new Promise<void>((resolve) => {
        releaseBatch = resolve;
      });
      let batchEntered = (): void => undefined;
      const entered = new Promise<void>((resolve) => {
        batchEntered = resolve;
      });
      const batch = source.uow.run(async (scope) => {
        await scope.stores.workPackages.update('p1', { name: 'Staged' }, stamp);
        batchEntered();
        await held;
        return { commit, value: undefined };
      });
      await entered;

      const save = service.save({
        workPackageId: 'p1',
        createdBy: 'owner',
        createdById: 'owner',
      });
      const settled = await Promise.race([
        save,
        new Promise<'timed-out'>((resolve) => {
          setTimeout(() => {
            resolve('timed-out');
          }, 50);
        }),
      ]);
      // A timed-out fault is released and awaited before the assertion reports
      // it, so a deliberately deadlocked save cannot leak into the next case.
      if (settled === 'timed-out') {
        releaseBatch();
        await batch;
        await save;
        // Proof: taking the command coordinator in capture failed here on
        // `Expected: not "timed-out"` after the pending save was drained.
        expect(settled).not.toBe('timed-out');
        return;
      }
      releaseBatch();
      await batch;
      expect(settled.outcome).toBe('saved');
      const savedId = commit ? 'saved-commit' : 'saved-rollback';
      const stored = await source.history.savedPlans.readOf(savedId);
      // Proof: replacing independent history with the committed staged state
      // made `stored?.bodies.input` undefined and `toContain` reject it as
      // neither an array nor a string.
      expect(stored?.bodies.input).toContain('Before');
      expect(stored?.bodies.input).not.toContain('Staged');
    });
  }

  it('serializes competing saved-plan quota checks independently of command batches', async () => {
    const source = await seededSource();
    let issued = 0;
    const service = new SavedPlanService({
      capture: source.history.savedPlanCapture,
      plans: source.history.savedPlans,
      digest: { sha256: (bytes) => Promise.resolve(`digest:${String(bytes.length)}`) },
      newId: () => `saved-${String((issued += 1))}`,
      now: () => 10,
      quota: {
        mostBytesPerBody: 1024 * 1024,
        mostPlansPerWorkPackage: 1,
        mostBytesPerWorkPackage: 1024 * 1024,
      },
      scheduler: fastScheduler,
    });

    const outcomes = await Promise.all([
      service.save({ workPackageId: 'p1', createdBy: 'owner', createdById: 'owner' }),
      service.save({ workPackageId: 'p1', createdBy: 'owner', createdById: 'owner' }),
    ]);

    // Proof: bypassing the history coordinator admitted both competing saves,
    // receiving `["saved", "saved"]` instead of `["refused", "saved"]`.
    expect(outcomes.map(({ outcome }) => outcome).sort()).toEqual(['refused', 'saved']);
    expect(await source.history.savedPlans.listOf('p1')).toHaveLength(1);
  });

  it('commits all mixed-store writes together', async () => {
    const source = await seededSource();
    const settled = Promise.race([
      source.uow.run(async (scope) => {
        await defineProjectStep(scope.stores, 'st-2', 'QA', 'qa', 20);
        await scope.stores.directory.addTag({ id: 'tag-1', name: 'urgent' }, stamp);
        await scope.stores.workPackages.update('p1', { name: 'Committed' }, stamp);
        await scope.stores.typedDependencies.add(
          {
            id: 'committed-typed',
            workPackageId: 'p1',
            predecessor: { workPackageId: 'p1', scope: 'whole', workItemId: 'wi-1' },
            successor: { workPackageId: 'p1', scope: 'whole', workItemId: 'wi-2' },
            type: 'FS',
          },
          stamp,
        );
        return { commit: true, value: 'applied' as const };
      }),
      new Promise<'timed-out'>((resolve) => {
        setTimeout(() => {
          resolve('timed-out');
        }, 50);
      }),
    ]);
    // Proof: gating admitted stores made the batch remain `timed-out` here.
    expect(await settled).toBe('applied');
    expect((await source.stores.steps.listByWorkPackage('p1')).map((step) => step.name)).toContain(
      'QA',
    );
    expect((await source.stores.directory.listTags()).map((tag) => tag.name)).toContain('urgent');
    expect((await source.stores.workPackages.findById('p1'))?.name).toBe('Committed');
    expect(
      (await source.stores.typedDependencies.listByWorkPackage('p1')).map(({ id }) => id),
    ).toEqual(['committed-typed']);
  });

  it('queues public writes behind a held batch', async () => {
    const source = await seededSource();
    let releaseBatch = (): void => undefined;
    const held = new Promise<void>((resolve) => {
      releaseBatch = resolve;
    });
    let batchEntered = (): void => undefined;
    const entered = new Promise<void>((resolve) => {
      batchEntered = resolve;
    });
    const batch = source.uow.run(async () => {
      batchEntered();
      await held;
      return { commit: true, value: undefined };
    });
    await entered;
    const publicWrite = source.stores.workPackages.update('p1', { name: 'After batch' }, stamp);
    const first = await Promise.race([
      publicWrite.then(() => 'written' as const),
      new Promise<'pending'>((resolve) => {
        setTimeout(() => {
          resolve('pending');
        }, 20);
      }),
    ]);
    expect(first).toBe('pending');
    releaseBatch();
    await batch;
    const written = await publicWrite;
    if (typeof written === 'string') throw new Error(`fixture update refused: ${written}`);
    expect(written?.name).toBe('After batch');
  });

  it('discards refused state and gives the next batch a fresh scope', async () => {
    const source = await seededSource();
    let refusedStores: unknown;
    await source.uow.run(async (scope) => {
      refusedStores = scope.stores;
      await scope.stores.workPackages.update('p1', { name: 'Refused' }, stamp);
      await scope.stores.typedDependencies.add(
        {
          id: 'refused-typed',
          workPackageId: 'p1',
          predecessor: { workPackageId: 'p1', scope: 'whole', workItemId: 'wi-1' },
          successor: { workPackageId: 'p1', scope: 'whole', workItemId: 'wi-2' },
          type: 'FS',
        },
        stamp,
      );
      await defineProjectStep(scope.stores, 'refused-step', 'Refused only', 'refused', 20);
      return { commit: false, value: undefined };
    });
    expect((await source.stores.workPackages.findById('p1'))?.name).toBe('Before');
    expect(await source.stores.typedDependencies.listByWorkPackage('p1')).toEqual([]);

    let committedStores: unknown;
    await source.uow.run(async (scope) => {
      committedStores = scope.stores;
      await scope.stores.workPackages.update('p1', { name: 'Committed' }, stamp);
      return { commit: true, value: undefined };
    });
    // Proof: reusing the refused staged state made the final assertion receive
    // `["Refused only"]` where the row must be absent.
    expect(refusedStores).not.toBe(committedStores);
    expect((await source.stores.workPackages.findById('p1'))?.name).toBe('Committed');
    expect(
      (await source.stores.steps.listByWorkPackage('p1')).map((step) => step.name),
    ).not.toContain('Refused only');
  });

  for (const boundary of ['public', 'admitted'] as const) {
    it(`returns detached values from every ${boundary} storage shape`, async () => {
      const source = await seededSource();
      if (boundary === 'public') await expectDetachedReads(source.stores);
      else {
        await source.uow.run(async ({ stores }) => {
          await expectDetachedReads(stores);
          return { commit: false, value: undefined };
        });
      }
    });
  }

  it('binds subtree writes and public dependency reads to one table', async () => {
    const source = await seededSource();
    for (const id of ['wi-1', 'wi-2'])
      await source.stores.workItems.insert(workItemRow({ id, workPackageId: 'p1' }), [], stamp);
    await source.uow.run(async (scope) => {
      await scope.stores.subtrees.insertSubtree(
        {
          rows: [],
          respaced: [],
          reparented: [],
          estimates: [],
          actuals: [],
          progress: [],
          measures: [],
          demands: [],
          assignments: [],
          dependencies: [
            { id: 'dep-1', workPackageId: 'p1', predecessorId: 'wi-1', successorId: 'wi-2' },
          ],
          removedEstimates: [],
          removedActuals: [],
          removedProgress: [],
          removedMeasures: [],
        },
        stamp,
      );
      return { commit: true, value: undefined };
    });
    // Proof: constructing subtrees with a second dependency fixture left this list empty.
    expect(await source.stores.dependencies.listByWorkPackage('p1')).toEqual([
      { id: 'dep-1', workPackageId: 'p1', predecessorId: 'wi-1', successorId: 'wi-2' },
    ]);
  });

  it('refuses a missing independent-history route without deleting real history', async () => {
    const fixture = openMemorySourceFixture();
    const source = fixture.source;
    await source.stores.users.create(
      { id: 'owner', username: 'owner', passwordHash: 'x', createdAt: 1 },
      stamp,
    );
    seedLegacyPackageParent(fixture, {
      organizationId: 'fixture-legacy-org',
      projectId: 'fixture-project',
      creator: 'owner',
    });
    await source.stores.workPackages.create(
      {
        id: 'p1',
        name: 'Before',
        projectId: 'fixture-project',
        restricted: false,
        estimateMethod: 'pert',
        depReach: 'whole-item',
        pertWeights: { optimistic: 1, realistic: 4, pessimistic: 1 },
        estimateRounding: 'round',
        startDate: null,
        solutionRef: null,
        revision: 0,
        createdAt: 1,
        optimizationEnabled: false,
        scheduleEngine: 'fast',
        scheduleObjective: 'pri',
      },
      [
        {
          id: 'st-1',
          workPackageId: 'p1',
          name: 'Dev',
          position: 10,
          code: 'dev',
          allowancePercent: 0,
          estimateUnit: 'workdays' as const,
        },
      ],
      stamp,
    );
    const entry: NewJournalEntry = {
      id: 'legitimate-entry',
      workPackageId: 'p1',
      userId: 'owner',
      personId: null,
      kind: 'rename',
      payload: { type: 'rename', name: 'After' },
      inverse: { type: 'rename', name: 'Before' },
      preconditions: { expected: { p1: 1 }, from: { p1: 0 } },
      createdAt: 2,
    };
    const event: PlanEvent = {
      id: 'legitimate-event',
      workPackageId: 'p1',
      userId: 'owner',
      kind: 'rename',
      label: 'Legitimate rename',
      workItemId: null,
      stepId: null,
      before: { type: 'rename', name: 'Before' },
      after: { type: 'rename', name: 'After' },
      createdAt: 2,
    };
    await source.stores.journal.append(structuredClone(entry), structuredClone(event));

    expect(() => fixture.routeJournalEventToIndependent('missing-event')).toThrow(
      'no journal event missing-event',
    );
    expect(await source.stores.planEvents.listFor('p1', {})).toEqual([event]);
    expect(await fixture.independentJournalHistoryFor()).toEqual([]);
    expect(
      await source.stores.journal.entriesFor({
        workPackageId: 'p1',
        userId: 'owner',
        personId: null,
      }),
    ).toEqual([{ ...entry, seq: 1, undone: false }]);
    await source.close();
  });

  it('refuses saved-plan persistence mutations without their exact target state', async () => {
    const fixture = openMemorySourceFixture();
    const source = await seededSource(fixture);
    try {
      expect(await source.stores.workPackages.findById('p1')).toMatchObject({
        id: 'p1',
        projectId: 'fixture-project',
      });
      expect(() => {
        fixture.setSavedPlanByteCounts('missing-plan', 1, 1);
      }).toThrow('no saved plan missing-plan');
      expect(() => {
        fixture.removeSavedPlanBodies('missing-plan');
      }).toThrow('no saved plan missing-plan');
      expect(() => {
        fixture.replaceSavedPlanInputBody('missing-plan', 'changed');
      }).toThrow('no saved plan missing-plan');
      expect(() => {
        fixture.replaceSavedPlanScheduleHash('missing-plan', 'changed');
      }).toThrow('no saved plan missing-plan');
      expect(await fixture.source.history.savedPlans.listOf('p1')).toEqual([]);

      expect(
        await fixture.source.history.savedPlans.write(
          {
            id: 'absent-plan',
            workPackageId: 'p1',
            name: 'Absent schedule',
            createdBy: 'creator',
            createdById: null,
            createdAt: 1,
            input: { schemaVersion: 1, bytes: 'input', sha256: 'input-hash' },
            schedule: { present: false, absentReason: 'not-requested' },
          },
          () => Promise.resolve(null),
        ),
      ).toEqual({ outcome: 'written' });
      expect(() => {
        fixture.replaceSavedPlanScheduleHash('absent-plan', 'changed');
      }).toThrow('saved plan absent-plan has no schedule hash');
      expect(await fixture.source.history.savedPlans.readOf('absent-plan')).toMatchObject({
        header: { scheduleSha256: null },
        bodies: { input: 'input', schedule: null },
      });
      expect(
        await fixture.source.history.savedPlans.write(
          {
            id: 'present-plan',
            workPackageId: 'p1',
            name: 'Present schedule',
            createdBy: 'creator',
            createdById: null,
            createdAt: 2,
            input: { schemaVersion: 1, bytes: 'input', sha256: 'input-hash' },
            schedule: {
              present: true,
              body: { schemaVersion: 1, bytes: 'schedule', sha256: 'schedule-hash' },
              inputSha256: 'input-hash',
              algorithmId: 'scheduler',
            },
          },
          () => Promise.resolve(null),
        ),
      ).toEqual({ outcome: 'written' });
      fixture.removeSavedPlanBodies('present-plan');
      expect(() => {
        fixture.removeSavedPlanBodies('present-plan');
      }).toThrow('saved plan present-plan does not have both bodies');
      expect(() => {
        fixture.replaceSavedPlanInputBody('present-plan', 'changed');
      }).toThrow('saved plan present-plan has no input body');
      expect(await fixture.source.history.savedPlans.readOf('present-plan')).toMatchObject({
        bodies: { input: null, schedule: null },
      });
    } finally {
      await source.close();
    }
  });
});

/**
 * The memory twin of SQLite's in-transaction `node_done` read.
 *
 * Proof, watched 2026-10-12: with the `progress` reader left out of
 * `inMemoryAttempts`, this case started attempt 1 under the done node.
 */
it('refuses an attempt start at a node stated done', async () => {
  const source = await seededSource();
  const { stores } = source;
  await stores.workItems.insert(workItemRow({ id: 'wi-1', workPackageId: 'p1' }), [], stamp);
  await defineProjectStep(stores, 'step-memory', 'Stored step', 'stored', 20);
  await stores.progress.set(
    { workItemId: 'wi-1', stepId: 'step-memory', state: 'done', statedAt: 2 },
    stamp,
  );
  const node = { workItemId: 'wi-1', stepId: 'step-memory' };
  expect(
    await stores.attempts.start(
      { ...node, startedAt: 2, executorPersonId: null, reference: null, note: null },
      stamp,
    ),
  ).toEqual({ ok: false, reason: 'node_done' });
  expect(await stores.attempts.listByWorkPackage('p1')).toEqual([]);
  await source.close();
});

it('captures direct blockage detached from later memory writes', async () => {
  const source = await seededSource();
  try {
    await source.stores.workItems.insert(
      workItemRow({ id: 'wi-blocked', workPackageId: 'p1' }),
      [],
      stamp,
    );
    const fact = { workItemId: 'wi-blocked', stepId: 'st-1', blockedAt: -123 };
    expect(await source.stores.blockages.set(fact, stamp)).toBe('written');
    const captured = await source.history.savedPlanCapture.readPlanInput('p1');
    expect(captured?.stepBlockages).toEqual([fact]);
    await source.stores.blockages.remove(fact.workItemId, fact.stepId, stamp);
    expect(captured?.stepBlockages).toEqual([fact]);
    expect((await source.history.savedPlanCapture.readPlanInput('p1'))?.stepBlockages).toEqual([]);
  } finally {
    await source.close();
  }
});

it('captures sparse parallel facts detached from later memory writes', async () => {
  const source = await seededSource();
  try {
    await source.stores.workItems.insert(
      workItemRow({ id: 'wi-parallel', workPackageId: 'p1' }),
      [],
      stamp,
    );
    const fact = { workItemId: 'wi-parallel', stepId: 'st-1', maxParallel: 1 };
    await source.stores.stepParallels.set(fact, stamp);
    const captured = await source.history.savedPlanCapture.readPlanInput('p1');
    expect(captured?.stepParallels).toEqual([fact]);
    await source.stores.stepParallels.remove(fact.workItemId, fact.stepId, stamp);
    expect(captured?.stepParallels).toEqual([fact]);
    expect((await source.history.savedPlanCapture.readPlanInput('p1'))?.stepParallels).toEqual([]);
  } finally {
    await source.close();
  }
});

it('captures demands and resource capacities detached from later memory writes', async () => {
  // The shared plan read schedules from this capture (`wbs-resources` R5), so a
  // capture without them would level nothing.
  const source = await seededSource();
  try {
    await source.stores.workItems.insert(
      workItemRow({ id: 'wi-demand', workPackageId: 'p1' }),
      [],
      stamp,
    );
    const added = await source.stores.directory.addResource(
      { id: 'staging', name: 'staging', kind: 'exclusive', unitLabel: 'env' },
      stamp,
    );
    expect(added.ok).toBe(true);
    await source.stores.resourceCapacity.set('p1', 'staging', 1, stamp);
    await source.stores.demands.set('wi-demand', 'staging', 1, stamp);
    const captured = await source.history.savedPlanCapture.readPlanInput('p1');
    expect(captured?.demands).toEqual([
      { workItemId: 'wi-demand', resourceId: 'staging', units: 1 },
    ]);
    expect(captured?.resourceCapacities).toEqual([{ resourceId: 'staging', units: 1 }]);
    await source.stores.demands.set('wi-demand', 'staging', null, stamp);
    expect(captured?.demands).toHaveLength(1);
  } finally {
    await source.close();
  }
});

it('captures distinct directory and work-package capacities detached across a competing memory write', async () => {
  let changed = false;
  const fixture = openMemorySourceWithCaptureReadSeam({
    async afterFirstRead() {
      if (changed) return;
      changed = true;
      await state(24);
    },
  });
  const source = await seededSource(fixture);
  const resourceId = 'ram';
  const state = async (units: number) => {
    expect(
      await source.stores.directory.setDirectoryCapacity(resourceId, units, {
        stamp,
        actor: stamp.by,
        auditId: 'ram-' + String(units),
      }),
    ).toHaveProperty('ok', true);
  };
  try {
    expect(
      await source.stores.directory.addResource(
        { id: resourceId, name: 'RAM', kind: 'divisible', unitLabel: 'GB' },
        stamp,
      ),
    ).toHaveProperty('ok', true);
    fixture.ownResourceInOrganization(resourceId, 'fixture-legacy-org');
    expect(await source.stores.resourceCapacity.set('p1', resourceId, 32, stamp)).toHaveProperty(
      'ok',
      true,
    );
    await state(16);
    const captured = await source.history.savedPlanCapture.readPlanInput('p1');
    expect(changed).toBe(true);
    expect(captured?.resourceCapacities).toEqual([{ resourceId, units: 32 }]);
    expect(captured?.directoryCapacities).toEqual([{ resourceId, units: 16 }]);
    expect(
      (await source.history.savedPlanCapture.readPlanInput('p1'))?.directoryCapacities,
    ).toEqual([{ resourceId, units: 24 }]);
    expect(captured?.directoryCapacities).toEqual([{ resourceId, units: 16 }]);
  } finally {
    await source.close();
  }
});

it('captures sparse parallel facts from the memory epoch before concurrent clear', async () => {
  const fact = { workItemId: 'wi-parallel', stepId: 'st-1', maxParallel: 1 };
  const fixture = openMemorySourceWithCaptureReadSeam({
    async afterFirstRead() {
      await fixture.source.stores.stepParallels.remove(fact.workItemId, fact.stepId, stamp);
    },
  });
  const source = await seededSource(fixture);
  try {
    await source.stores.workItems.insert(
      workItemRow({ id: fact.workItemId, workPackageId: 'p1' }),
      [],
      stamp,
    );
    await source.stores.stepParallels.set(fact, stamp);
    const captured = await source.history.savedPlanCapture.readPlanInput('p1');
    expect(captured?.stepParallels).toEqual([fact]);
    expect(await source.stores.stepParallels.listByWorkPackage('p1')).toEqual([]);
  } finally {
    await source.close();
  }
});

for (const dryRun of [false, true])
  it(`catalogue unbinding retains sparse facts across mixed rollback (dryRun=${String(dryRun)})`, async () => {
    const source = await seededSource();
    await source.stores.workItems.insert(
      workItemRow({ id: 'a:b', workPackageId: 'p1' }),
      [],
      stamp,
    );
    const fact = { workItemId: 'a:b', stepId: 'st-1', maxParallel: 1 };
    await source.stores.stepParallels.set(fact, stamp);
    const refusal: StepUnbindOutcome = {
      ...(dryRun
        ? { kind: 'preview', wouldRefuse: 'step_nodes_in_use' }
        : { kind: 'step_nodes_in_use' }),
      count: 1,
      pairs: [
        {
          id: 'a:b',
          name: 'Rewire the shed',
          stepId: 'st-1',
          workPackageId: 'p1',
          facts: ['parallel'],
        },
      ],
    };
    const before = await source.stores.stepCatalogue.readCatalogue('fixture-legacy-org');
    const values = await source.stores.stepCatalogue.readPackage('fixture-legacy-org', 'p1');
    expect(
      await source.stores.stepCatalogue.unbindStep(
        'fixture-legacy-org',
        'st-1:binding',
        { dryRun },
        stamp,
      ),
    ).toEqual(refusal);
    await source.uow.run(async ({ stores }) => {
      expect(
        (
          await stores.stepCatalogue.patchStepDefinition(
            'fixture-legacy-org',
            'st-1',
            { name: 'Changed' },
            stamp,
          )
        ).ok,
      ).toBe(true);
      expect(
        await stores.stepCatalogue.unbindStep(
          'fixture-legacy-org',
          'st-1:binding',
          { dryRun },
          stamp,
        ),
      ).toEqual(refusal);
      await stores.stepParallels.remove('a:b', 'st-1', stamp);
      expect(
        await stores.stepCatalogue.unbindStep(
          'fixture-legacy-org',
          'st-1:binding',
          { dryRun: false },
          stamp,
        ),
      ).toMatchObject({ kind: 'unbound' });
      expect((await stores.stepCatalogue.readPackage('fixture-legacy-org', 'p1'))?.steps).toEqual(
        [],
      );
      return { commit: false, value: undefined };
    });
    expect(await source.stores.stepCatalogue.readCatalogue('fixture-legacy-org')).toEqual(before);
    expect(await source.stores.stepCatalogue.readPackage('fixture-legacy-org', 'p1')).toEqual(
      values,
    );
    expect(await source.stores.stepParallels.listByWorkPackage('p1')).toEqual([fact]);
  });

it('incident source restore preserves receipts across commit rollback and bumps only completed endpoint unions', async () => {
  const source = await seededSource();
  for (const id of ['parent', 'peer'])
    await source.stores.workItems.insert(
      workItemRow({ id, workPackageId: 'p1', position: 10 }),
      [],
      stamp,
    );
  const original = {
    id: 'incident',
    workPackageId: 'p1',
    predecessor: {
      workPackageId: 'p1',
      workItemId: 'parent',
      scope: 'node' as const,
      stepId: 'st-1',
    },
    successor: { workPackageId: 'p1', workItemId: 'peer', scope: 'whole' as const },
    type: 'FS' as const,
  };
  await source.uow.run(async (scope) => {
    await scope.stores.typedDependencies.add(original, stamp);
    return { commit: true, value: undefined };
  });
  const receipt = await source.stores.typedDependencies.incidents.capture('incident');
  const mapped = {
    ...receipt,
    dependency: { ...original, predecessor: { ...original.predecessor, workItemId: 'child' } },
  };
  await source.uow.run(async (scope) => {
    await scope.stores.typedDependencies.incidents.detach(receipt);
    await scope.stores.workItems.insert(
      workItemRow({ id: 'child', workPackageId: 'p1', parentId: 'parent', position: 10 }),
      [],
      stamp,
    );
    await scope.stores.typedDependencies.incidents.restore(mapped, original, {
      at: 2,
      by: 'owner',
    });
    return { commit: true, value: undefined };
  });
  expect(await source.stores.typedDependencies.incidents.capture('incident')).toEqual(mapped);
  const before = await source.stores.workItems.listByWorkPackage('p1');
  expect(
    before.map(({ id, revision }) => ({ id, revision })).sort((a, b) => a.id.localeCompare(b.id)),
  ).toEqual([
    { id: 'child', revision: 1 },
    { id: 'parent', revision: 1 },
    { id: 'peer', revision: 1 },
  ]);
  const failure: unknown = await source.uow
    .run(async (scope) => {
      await scope.stores.typedDependencies.incidents.detach(mapped);
      await scope.stores.typedDependencies.incidents.restore(receipt, mapped.dependency, {
        at: 3,
        by: 'owner',
      });
      return { commit: true, value: undefined };
    })
    .then(
      () => null,
      (error: unknown) => error,
    );
  expect(failure).toBeInstanceOf(Error);
  expect(failure instanceof Error ? failure.message : '').toContain('node endpoint is not a leaf');
  expect(await source.stores.typedDependencies.incidents.capture('incident')).toEqual(mapped);
  expect(await source.stores.workItems.listByWorkPackage('p1')).toEqual(before);
  await source.uow.run(async (scope) => {
    await scope.stores.typedDependencies.incidents.detach(mapped);
    await scope.stores.workItems.remove(['child'], [], stamp);
    await scope.stores.typedDependencies.incidents.restore(receipt, mapped.dependency, {
      at: 4,
      by: 'owner',
    });
    return { commit: true, value: undefined };
  });
  expect(await source.stores.typedDependencies.incidents.capture('incident')).toEqual(receipt);
  expect(
    (await source.stores.workItems.listByWorkPackage('p1'))
      .map(({ id, revision }) => ({ id, revision }))
      .sort((a, b) => a.id.localeCompare(b.id)),
  ).toEqual([
    { id: 'parent', revision: 2 },
    { id: 'peer', revision: 2 },
  ]);
  await source.close();
});

for (const fault of [
  'missing-work-item',
  'wrong-work-item-owner',
  'missing-step',
  'wrong-step-owner',
  'descendant-on-leaf',
  'missing-organization',
] as const)
  it(`incident source restoration refuses ${fault} atomically`, async () => {
    const fixture = openMemorySourceFixture();
    fixture.addOrganization('org-a', { legacy: false });
    const source = fixture.source;
    await source.stores.users.create(
      { id: 'owner', username: 'owner', passwordHash: 'x', createdAt: 1 },
      stamp,
    );
    fixture.setPackageCreationMembers('org-a', ['owner']);
    fixture.seedPackageParent({
      spaceId: null,
      spacePosition: null,
      id: 'incident-parent',
      organizationId: 'org-a',
      name: 'Incident parent',
      revision: 0,
      createdAt: 1,
      updatedAt: null,
      createdBy: 'owner',
    });
    await defineProjectStep(source.stores, 'st-1', 'Dev', 'dev', 10, {
      organizationId: 'org-a',
      projectId: 'incident-parent',
    });
    const created = await source.stores.workPackages.createInOrganization(
      {
        id: 'p1',
        name: 'Before',
        projectId: 'incident-parent',
        restricted: false,
        estimateMethod: 'pert',
        depReach: 'whole-item',
        pertWeights: { optimistic: 1, realistic: 4, pessimistic: 1 },
        estimateRounding: 'round',
        startDate: null,
        solutionRef: null,
        revision: 0,
        createdAt: 1,
        optimizationEnabled: false,
        scheduleEngine: 'fast',
        scheduleObjective: 'pri',
      },
      [],
      stamp,
      'org-a',
      { id: 'incident-creator-grant', auditId: 'incident-creator-audit' },
    );
    if (typeof created === 'string') throw new Error('incident fixture birth refused: ' + created);
    const workPackage = await source.stores.workPackages.findById('p1');
    if (workPackage === null) throw new Error('fixture work package missing');
    const { abbreviation: _allocatedAbbreviation, ...draft } = workPackage;
    for (const id of ['p2', 'p3']) {
      const projectId = id + '-project';
      fixture.seedPackageParent({
        id: projectId,
        organizationId: 'org-a',
        name: projectId,
        spaceId: null,
        spacePosition: null,
        revision: 0,
        createdAt: 1,
        createdBy: 'owner',
        updatedAt: null,
      });
      await defineProjectStep(source.stores, 'st-' + id, id, id, 10, {
        organizationId: 'org-a',
        projectId,
      });
      const freshPackage = await source.stores.workPackages.createInOrganization(
        { ...draft, id, name: id, projectId },
        [],
        stamp,
        'org-a',
        { id: crypto.randomUUID(), auditId: crypto.randomUUID() },
      );
      if (typeof freshPackage === 'string')
        throw new Error('incident peer fixture birth refused: ' + freshPackage);
    }
    for (const id of ['parent', 'peer'])
      await source.stores.workItems.insert(
        workItemRow({ id, workPackageId: 'p2', position: 10 }),
        [],
        stamp,
      );
    await source.stores.workItems.insert(
      workItemRow({ id: 'legacy-remote', workPackageId: 'p1', position: 10 }),
      [],
      stamp,
    );
    const original = {
      id: 'incident',
      workPackageId: 'p2',
      predecessor: {
        workPackageId: 'p2',
        workItemId: 'parent',
        scope: 'node' as const,
        stepId: 'st-p2',
      },
      successor: { workPackageId: 'p2', workItemId: 'peer', scope: 'whole' as const },
      type: 'FS' as const,
    };
    await source.stores.typedDependencies.add(original, stamp);
    const receipt = await source.stores.typedDependencies.incidents.capture('incident');
    const predecessor =
      fault === 'missing-work-item'
        ? { ...original.predecessor, workItemId: 'absent' }
        : fault === 'wrong-work-item-owner'
          ? { ...original.predecessor, workPackageId: 'p3', stepId: 'st-p3' }
          : fault === 'missing-step'
            ? { ...original.predecessor, stepId: 'absent' }
            : fault === 'wrong-step-owner'
              ? { ...original.predecessor, stepId: 'st-p3' }
              : fault === 'descendant-on-leaf'
                ? { ...original.predecessor, scope: 'descendant-step' as const }
                : {
                    workPackageId: 'p1',
                    workItemId: 'legacy-remote',
                    scope: 'node' as const,
                    stepId: 'st-1',
                  };
    if (fault === 'missing-organization') fixture.removeWorkPackageOrganization('p1');
    const before = await source.stores.workItems.listByWorkPackage('p2');
    const failure: unknown = await source.uow
      .run(async (scope) => {
        await scope.stores.typedDependencies.incidents.detach(receipt);
        await scope.stores.typedDependencies.incidents.restore(
          { ...receipt, dependency: { ...original, predecessor } },
          original,
          stamp,
        );
        return { commit: true, value: undefined };
      })
      .then(
        () => null,
        (error: unknown) => error,
      );
    expect(failure).toBeInstanceOf(Error);
    const diagnostic = fault.includes('work-item')
      ? 'work-item ownership'
      : fault.includes('step')
        ? 'step ownership'
        : fault === 'descendant-on-leaf'
          ? 'descendant endpoint is a leaf'
          : 'package steps organization is absent or malformed';
    expect(failure instanceof Error ? failure.message : '').toContain(diagnostic);
    expect(await source.stores.typedDependencies.incidents.capture('incident')).toEqual(receipt);
    expect(await source.stores.workItems.listByWorkPackage('p2')).toEqual(before);
    await source.close();
  });
describe('the memory claims renewal', () => {
  it('renews nothing when a due claim names an absent work item', async () => {
    const table = memoryClaimTable();
    const due = {
      runId: 'run-1',
      parentClaimId: null,
      accountId: 'owner',
      personId: 'codex',
      claimedAt: 0,
      leaseExpiresAt: 1_000,
      leaseRevokedAt: null,
    };
    table.rows.push(
      { ...due, id: 'claim-kept', workItemId: 'item-kept', stepId: 'step-1' },
      { ...due, id: 'claim-gone', workItemId: 'item-gone', stepId: 'step-1' },
    );
    const before = structuredClone(table.rows);
    // The claims store reads only `findById` here; the rest of each stub is
    // never reached by a renewal.
    const claims = inMemoryClaims(
      {
        findById: (id: string) =>
          Promise.resolve(id === 'item-kept' ? workItemRow({ id, workPackageId: 'p-1' }) : null),
        listByWorkPackage: () => Promise.resolve([]),
      },
      memoryProgressTable(),
      table,
      {} as Parameters<typeof inMemoryClaims>[3],
      () => true,
      {} as Parameters<typeof inMemoryClaims>[5],
      () => {
        throw new Error('renewal fixture cannot observe work packages');
      },
      () => {
        throw new Error('renewal fixture cannot classify work-package visibility');
      },
    );
    const refusal = await claims
      .renewLeases('codex', null, () => 500)
      .then(
        () => '(renewed)',
        (error: unknown) => String(error),
      );
    expect(refusal).toContain('absent work item item-gone');
    expect(table.rows).toEqual(before);
  });
});
