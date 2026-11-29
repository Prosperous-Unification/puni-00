import { expect } from 'bun:test';

import { servicesOver } from '../compose';
import { clockOf } from '../ports/clock';
import { LEGACY_EDIT_ADMISSION } from '../ports/edit-admission';
import type { Source } from '../ports/source';
import type { StepFactKind } from '../ports/step-catalogue';
import type { WorkItemStepProjection, WorkItemStore } from '../ports/work-item-store';
import { createLocalDependencyContext } from '../service/dependency-context';
import { recordingBroadcaster } from './broadcast-fixture';
import {
  CLAIM_DEV,
  CLAIM_QA,
  expectClaimFailure,
  seedCurrentClaimObservation,
} from './current-claim-observation';
import { fastScheduler } from './scheduler-fixture';
import type { StepCatalogueSeed } from './step-catalogue-seed';
import { workItemRow } from './work-item-fixture';

export const STEP_ORDER_PROJECTION_CASES = [
  'current',
  'parent',
  'fresh',
  'untyped',
  'retype',
  'absent-type',
  'repeated-type',
  'foreign-type',
  'repeated-row',
  'foreign-owner',
  'foreign-stored-id',
  'orphan',
  'cycle',
  'extra-type-entry',
  'repeated-type-entry',
  'unknown-package',
] as const;

/** Actual Sources must resolve proposed leaf topology without mutating stored rows or borrowing display metadata. */
export async function assertStepOrderProjection(
  source: Source,
  seed: StepCatalogueSeed,
  purpose: (typeof STEP_ORDER_PROJECTION_CASES)[number],
): Promise<void> {
  await seedCurrentClaimObservation(source, seed);
  expect(typeof Reflect.get(source.stores.workItems, 'resolveStepOrders')).toBe('function');
  const stored = await source.stores.workItems.listByWorkPackage(seed.workPackageId);
  const rows = stored.map(({ id, workPackageId, parentId }) => ({ id, workPackageId, parentId }));
  const directTypes: { workItemId: string; typeIds: string[] }[] = [];
  const projection = { rows, directTypes };
  let workPackageId = seed.workPackageId;
  const expected = new Map([
    ['claim-first', [CLAIM_DEV, CLAIM_QA]],
    ['claim-second', [CLAIM_QA, CLAIM_DEV]],
    ['claim-empty', []],
  ]);
  let refusal: string | undefined;
  if (purpose === 'parent') {
    expect(
      (
        await source.stores.workItems.patch(
          'claim-parent',
          { typeIds: [seed.secondTypeId] },
          seed.stamp,
        )
      ).ok,
    ).toBe(true);
    projection.rows = rows.filter((row) => row.id !== 'claim-first' && row.id !== 'claim-second');
    expected.delete('claim-first');
    expected.delete('claim-second');
    expected.set('claim-parent', [CLAIM_QA, CLAIM_DEV]);
  }
  if (purpose === 'fresh' || purpose === 'untyped' || purpose === 'absent-type') {
    rows.push({ id: 'proposed-child', workPackageId, parentId: 'claim-parent' });
    if (purpose !== 'absent-type')
      directTypes.push({
        workItemId: 'proposed-child',
        typeIds: purpose === 'untyped' ? [] : [seed.typeId],
      });
    expected.set('proposed-child', purpose === 'untyped' ? [] : [CLAIM_DEV, CLAIM_QA]);
    if (purpose === 'absent-type') refusal = 'fresh step projection lacks direct types';
  }
  if (purpose === 'retype') {
    directTypes.push({ workItemId: 'claim-first', typeIds: [seed.secondTypeId] });
    expected.set('claim-first', [CLAIM_QA, CLAIM_DEV]);
  }
  if (purpose === 'repeated-type' || purpose === 'foreign-type') {
    directTypes.push({
      workItemId: 'claim-first',
      typeIds: purpose === 'repeated-type' ? [seed.typeId, seed.typeId] : [seed.foreignTypeId],
    });
    refusal =
      purpose === 'repeated-type' ? 'duplicate type membership' : 'type ownership is inconsistent';
  }
  if (purpose === 'repeated-row') {
    rows.push({ ...rows[0] });
    refusal = 'duplicate step projection row';
  }
  if (purpose === 'foreign-owner') {
    rows[0] = { ...rows[0], workPackageId: seed.foreignWorkPackageId };
    refusal = 'step projection row has another work package';
  }
  if (purpose === 'foreign-stored-id') {
    const foreign = stored.at(0);
    if (foreign === undefined) throw new Error('Projection fixture has no source row');
    await source.stores.workItems.insert(
      {
        ...foreign,
        id: 'foreign-existing',
        workPackageId: seed.foreignWorkPackageId,
        parentId: null,
      },
      [],
      seed.stamp,
    );
    rows.push({ id: 'foreign-existing', workPackageId, parentId: null });
    directTypes.push({ workItemId: 'foreign-existing', typeIds: [] });
    refusal = 'step projection reuses a foreign row';
  }
  if (purpose === 'orphan') {
    rows[0] = { ...rows[0], parentId: 'absent-parent' };
    refusal = 'parent';
  }
  if (purpose === 'cycle') {
    projection.rows = rows.map((row) =>
      row.id === 'claim-parent' ? { ...row, parentId: 'claim-first' } : row,
    );
    refusal = 'parent_cycle';
  }
  if (purpose === 'extra-type-entry') {
    directTypes.push({ workItemId: 'absent-row', typeIds: [] });
    refusal = 'step projection type owner is absent';
  }
  if (purpose === 'repeated-type-entry') {
    directTypes.push(
      { workItemId: 'claim-first', typeIds: [] },
      { workItemId: 'claim-first', typeIds: [seed.typeId] },
    );
    refusal = 'duplicate step projection type owner';
  }
  if (purpose === 'unknown-package') {
    workPackageId = 'absent-package';
    refusal = 'step projection work package is absent';
  }
  const before = await source.stores.workItems.listByWorkPackage(seed.workPackageId);
  const pending = source.stores.workItems.resolveStepOrders(workPackageId, projection);
  if (refusal !== undefined) {
    const observed = await pending.then(
      () => ({ kind: 'returned' as const }),
      (cause: unknown) => ({ kind: 'threw' as const, cause }),
    );
    expect(observed.kind).toBe('threw');
    if (observed.kind !== 'threw' || !(observed.cause instanceof Error))
      throw new Error('Malformed projection was accepted');
    expect(observed.cause.message).toContain(refusal);
  } else {
    const orders = await pending;
    expect(new Map(orders.map((leaf) => [leaf.workItemId, leaf.stepIds]))).toEqual(expected);
  }
  expect(await source.stores.workItems.listByWorkPackage(seed.workPackageId)).toEqual(before);
}

/** Candidate metadata is borrowed for the same ordinary or repair turn as its owning rows. */
export async function assertStepOrderLoanExpiry(
  source: Source,
  seed: StepCatalogueSeed,
  settlement: 'commit' | 'rollback' | 'repair',
): Promise<void> {
  await seedCurrentClaimObservation(source, seed);
  const projection: WorkItemStepProjection = {
    rows: await source.stores.workItems.listByWorkPackage(seed.workPackageId),
    directTypes: [],
  };
  let retained: WorkItemStore | undefined;
  const capture = async (store: WorkItemStore) => {
    retained = store;
    expect((await store.resolveStepOrders(seed.workPackageId, projection)).length).toBe(3);
  };
  await source.uow.run(async ({ stores }) => {
    if (settlement !== 'repair') await capture(stores.workItems);
    return settlement === 'commit'
      ? { commit: true, value: undefined }
      : {
          commit: false,
          value: undefined,
          ...(settlement === 'repair'
            ? { afterRollback: async ({ stores: repair }) => capture(repair.workItems) }
            : {}),
        };
  });
  if (retained === undefined) throw new Error('candidate order loan was not captured');
  const escaped = retained.resolveStepOrders.bind(retained);
  for (const id of [seed.workPackageId, 'missing-candidate-owner'])
    await expectClaimFailure(() => escaped(id, projection), 'closed');
  await source.uow.run(async ({ stores }) => {
    expect((await stores.workItems.resolveStepOrders(seed.workPackageId, projection)).length).toBe(
      3,
    );
    await expectClaimFailure(() => escaped(seed.workPackageId, projection), 'closed');
    return { commit: true, value: undefined };
  });
}

/** An authored replacement is decided with the actual facts and original rank before any part of the patch lands. */
export async function assertProtectedRetype(
  source: Source,
  seed: StepCatalogueSeed,
): Promise<void> {
  await seedCurrentClaimObservation(source, seed);
  const { workItems, estimates, attempts } = source.stores;
  const parent = 'claim-parent',
    leaf = 'claim-first';
  expect((await workItems.patch(parent, { typeIds: [seed.typeId] }, seed.stamp)).ok).toBe(true);
  for (const stepId of [CLAIM_DEV, CLAIM_QA])
    expect(
      await estimates.set(
        { workItemId: leaf, stepId, optimistic: 1, realistic: 1, pessimistic: 1 },
        seed.stamp,
      ),
    ).toBe('written');
  await attempts.raiseIssued([{ workItemId: parent, stepId: CLAIM_QA, issued: 7 }]);
  for (const typeId of ['missing-type', seed.foreignTypeId])
    expect(await workItems.patch(leaf, { typeIds: [typeId] }, seed.stamp)).toEqual({
      ok: false,
      reason: 'unknown_type',
    });
  expect(await workItems.patch('missing-row', { typeIds: [] }, seed.stamp)).toEqual({
    ok: false,
    reason: 'not_found',
  });
  const before = await workItems.listByWorkPackage(seed.workPackageId);
  const pair = (id: string, stepId: string, facts: readonly StepFactKind[]) => ({
    id,
    name: id,
    stepId,
    workPackageId: seed.workPackageId,
    facts,
  });
  for (const [id, pairs] of [
    [leaf, [pair(leaf, CLAIM_DEV, ['estimate']), pair(leaf, CLAIM_QA, ['estimate'])]],
    [parent, [pair(parent, CLAIM_QA, ['attempt_issued'])]],
  ] as const)
    expect(
      await workItems.patch(id, { typeIds: [], name: 'Would replace name' }, seed.stamp),
    ).toEqual({
      ok: false,
      reason: 'step_nodes_in_use',
      count: pairs.length,
      pairs,
    });
  expect(await workItems.listByWorkPackage(seed.workPackageId)).toEqual(before);
  expect(await attempts.listIssued(seed.workPackageId, [parent])).toEqual([
    { workItemId: parent, stepId: CLAIM_QA, issued: 7 },
  ]);
  expect((await workItems.patch(leaf, { typeIds: [seed.secondTypeId] }, seed.stamp)).ok).toBe(true);
  expect(
    (await workItems.listByWorkPackage(seed.workPackageId)).find((row) => row.id === leaf)?.typeIds,
  ).toEqual([seed.secondTypeId]);
}

/** A late issued-number reservation cannot be discarded as stale undo history when the preceding type edit is still revision-current. */
export async function assertProtectedRetypeUndo(
  source: Source,
  seed: StepCatalogueSeed,
): Promise<void> {
  await seedCurrentClaimObservation(source, seed);
  const id = 'claim-empty';
  let sequence = 0;
  const options = {
    admission: LEGACY_EDIT_ADMISSION,
    clock: clockOf({
      now: () => seed.stamp.at,
      newId: () => 'retype-history-' + String(++sequence),
    }),
    broadcast: recordingBroadcaster(),
    scheduler: fastScheduler,
  };
  const writer = servicesOver(source.stores, {
    ...options,
    dependencyContext: createLocalDependencyContext(source.stores),
  }).workItems;
  expect((await writer.patch(id, seed.stamp.by, { typeIds: [seed.typeId] })).ok).toBe(true);
  const mark = { workItemId: id, stepId: CLAIM_DEV, issued: 4 };
  await source.stores.attempts.raiseIssued([mark]);
  const stack = { workPackageId: seed.workPackageId, userId: seed.stamp.by, personId: null };
  const before = await source.stores.journal.entriesFor(stack);
  expect(before).toHaveLength(1);
  const pairs = [
    {
      id,
      name: id,
      stepId: CLAIM_DEV,
      workPackageId: seed.workPackageId,
      facts: ['attempt_issued'] as const,
    },
  ];
  expect(await writer.patch(id, seed.stamp.by, { typeIds: [] })).toEqual({
    ok: false,
    reason: 'step_nodes_in_use',
    count: 1,
    pairs,
  });
  expect(await writer.undo(seed.workPackageId, seed.stamp.by)).toEqual({
    ok: false,
    reason: 'step_nodes_in_use',
    count: 1,
    pairs,
    detail: null,
  });
  expect(await source.stores.journal.entriesFor(stack)).toEqual(before);
  expect(await source.stores.attempts.listIssued(seed.workPackageId, [id])).toEqual([mark]);
}

/** Both external directions and a descendant selector contribute only the addressed package's vanishing leaf. */
export async function assertProtectedRetypeEdges(
  source: Source,
  seed: StepCatalogueSeed,
): Promise<void> {
  await seedCurrentClaimObservation(source, seed);
  const peer = {
    scope: 'whole',
    workItemId: 'retype-peer',
    workPackageId: seed.siblingWorkPackageId,
  } as const;
  await source.stores.workItems.insert(
    workItemRow({ id: peer.workItemId, workPackageId: peer.workPackageId }),
    [],
    seed.stamp,
  );
  const leaf = 'claim-first';
  const predecessor = {
    scope: 'descendant-step',
    workItemId: 'claim-parent',
    workPackageId: seed.workPackageId,
    stepId: CLAIM_DEV,
  } as const;
  const successor = {
    scope: 'node',
    workItemId: leaf,
    workPackageId: seed.workPackageId,
    stepId: CLAIM_QA,
  } as const;
  for (const [id, from, to] of [
    ['retype-outgoing', predecessor, peer],
    ['retype-incoming', peer, successor],
  ] as const)
    await source.stores.typedDependencies.add(
      { id, workPackageId: to.workPackageId, type: 'FS', predecessor: from, successor: to },
      seed.stamp,
    );
  const pairs = [CLAIM_DEV, CLAIM_QA].map((stepId) => ({
    id: leaf,
    name: leaf,
    workPackageId: seed.workPackageId,
    stepId,
    facts: ['external_dependency'] as const,
  }));
  expect(await source.stores.workItems.patch(leaf, { typeIds: [] }, seed.stamp)).toEqual({
    ok: false,
    reason: 'step_nodes_in_use',
    count: 2,
    pairs,
  });
  expect(
    (await source.stores.workItems.patch(peer.workItemId, { typeIds: [seed.typeId] }, seed.stamp))
      .ok,
  ).toBe(true);
}

/** Reapplying unchanged direct memberships preserves label writes without inspecting protected facts once per imported row. */
export async function assertUnchangedRetypes(
  source: Source,
  seed: StepCatalogueSeed,
  countCaptures?: () => number,
): Promise<void> {
  await seedCurrentClaimObservation(source, seed);
  const { workItems, attempts } = source.stores;
  expect(
    (
      await workItems.patch(
        'claim-parent',
        { typeIds: [seed.typeId, seed.secondTypeId] },
        seed.stamp,
      )
    ).ok,
  ).toBe(true);
  // This deliberately broken unrelated reservation makes each full usage capture independently observable on both adapters.
  await attempts.raiseIssued([{ workItemId: 'claim-empty', stepId: CLAIM_DEV, issued: 3 }]);
  const before = countCaptures?.();
  for (let pass = 0; pass < 3; pass++) {
    const notes = 'Imported label pass ' + String(pass);
    for (const [id, typeIds] of [
      ['claim-empty', []],
      ['claim-first', [seed.typeId, seed.typeId]],
      ['claim-second', [seed.secondTypeId]],
      ['claim-parent', [seed.secondTypeId, seed.typeId]],
    ] as const) {
      const patched = await workItems.patch(id, { typeIds, notes }, seed.stamp);
      expect(patched).toMatchObject({ ok: true, workItem: { id, notes } });
    }
  }
  expect(countCaptures?.()).toEqual(before);
  // The same writer still captures its real before state when the type actually changes.
  await expectClaimFailure(
    () => workItems.patch('claim-first', { typeIds: [] }, seed.stamp),
    'unresolved step',
  );
  if (countCaptures !== undefined && before !== undefined)
    expect(countCaptures()).toBeGreaterThan(before);
}
