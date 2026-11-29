import type { DirectoryStore } from '@wbs/core';
import {
  CLAIM_DEV,
  CLAIM_QA,
  expectClaimFailure,
  seedCurrentClaimObservation,
  withinClaimFixture,
} from '@wbs/core/testing/current-claim-observation';
import { expect, test } from 'bun:test';

import { seedMemoryOrganization } from './measure-definition-fixture';
import { bindStores, MemoryState } from './memory-stores';
import { openMemoryStepCatalogueSourceFixture } from './testing/step-catalogue-fixture';

test('actual Memory refuses type deletion of a protected leaf and applies after its estimate clears', async () => {
  const { fixture, seed } = await openMemoryStepCatalogueSourceFixture();
  const { source } = fixture;
  await withinClaimFixture(
    () => source.close(),
    async () => {
      await seedCurrentClaimObservation(source, seed);
      const { directory, estimates, workItems, workPackages } = source.stores;
      await estimates.set(
        {
          workItemId: 'claim-first',
          stepId: CLAIM_DEV,
          optimistic: 1,
          realistic: 2,
          pessimistic: 3,
        },
        seed.stamp,
      );
      const before = fixture.stepCatalogueEvidence();
      const revisions = await workItems.listByWorkPackage(seed.workPackageId);
      const workPackage = await workPackages.findById(seed.workPackageId);
      const refused = await source.uow.run(async ({ stores }) => ({
        commit: true,
        value: await stores.directory.removeWorkItemType(seed.typeId, true, seed.stamp),
      }));
      expect(refused).toEqual({
        ok: false,
        reason: 'step_nodes_in_use',
        count: 1,
        pairs: [
          {
            id: 'claim-first',
            name: 'claim-first',
            stepId: CLAIM_DEV,
            workPackageId: seed.workPackageId,
            facts: ['estimate'],
          },
        ],
      });
      expect(fixture.stepCatalogueEvidence()).toEqual(before);
      expect(await workItems.listByWorkPackage(seed.workPackageId)).toEqual(revisions);
      expect(await workPackages.findById(seed.workPackageId)).toEqual(workPackage);
      expect(await directory.removeWorkItemType(seed.typeId, false, seed.stamp)).toMatchObject({
        ok: false,
        reason: 'in_use',
      });
      await estimates.remove('claim-first', CLAIM_DEV, seed.stamp);
      const typed = await workItems.findById('claim-first');
      if (typed === null || workPackage === null) throw new Error('Type deletion fixtures missing');
      expect(await directory.removeWorkItemType(seed.typeId, true, seed.stamp)).toEqual({
        ok: true,
        removal: { workItemIds: ['claim-first'], workPackageIds: [seed.workPackageId] },
      });
      const rows = await workItems.listByWorkPackage(seed.workPackageId);
      expect(rows.find(({ id }) => id === 'claim-first')).toMatchObject({
        typeIds: [],
        revision: typed.revision + 1,
      });
      expect(rows.find(({ id }) => id === 'claim-second')).toMatchObject({
        typeIds: [seed.secondTypeId],
      });
      expect(await workPackages.findById(seed.workPackageId)).toMatchObject({
        revision: workPackage.revision + 1,
      });
      const manifest = await source.stores.stepCatalogue.readManifest(
        seed.organizationId,
        seed.projectId,
      );
      expect(manifest).toMatchObject({ types: [{ workItemTypeId: seed.secondTypeId }] });
    },
  );
});

test('raw Memory type deletion refuses a retained label in an unowned package', async () => {
  const { fixture, seed } = await openMemoryStepCatalogueSourceFixture();
  const { source } = fixture;
  await withinClaimFixture(
    () => source.close(),
    async () => {
      await seedCurrentClaimObservation(source, seed);
      const { directory, stepCatalogue, workItems } = source.stores;
      const catalogue = await stepCatalogue.readCatalogue(seed.organizationId);
      if (catalogue === null) throw new Error('Expected actual catalogue fixture');
      for (const binding of catalogue.bindings.filter(
        ({ workItemTypeId }) => workItemTypeId === seed.typeId,
      ))
        expect(
          await stepCatalogue.unbindStep(
            seed.organizationId,
            binding.bindingId,
            { dryRun: false },
            seed.stamp,
          ),
        ).toMatchObject({ kind: 'unbound' });
      fixture.removeWorkPackageOrganization(seed.workPackageId);
      const before = fixture.stepCatalogueEvidence();
      const rows = await workItems.listByWorkPackage(seed.workPackageId);
      for (const cascade of [false, true])
        await expectClaimFailure(
          () => directory.removeWorkItemType(seed.typeId, cascade, seed.stamp),
          'catalogue work item type is carried by a foreign work package',
        );
      expect(fixture.stepCatalogueEvidence()).toEqual(before);
      expect(await workItems.listByWorkPackage(seed.workPackageId)).toEqual(rows);
    },
  );
});

test('actual Memory type deletion protects a retained parent allocator by its own type', async () => {
  const { fixture, seed } = await openMemoryStepCatalogueSourceFixture();
  const { source } = fixture;
  await withinClaimFixture(
    () => source.close(),
    async () => {
      await seedCurrentClaimObservation(source, seed);
      const { attempts, directory, workItems } = source.stores;
      const parent = 'claim-parent';
      expect(await workItems.patch(parent, { typeIds: [seed.typeId] }, seed.stamp)).toMatchObject({
        ok: true,
      });
      const mark = { workItemId: parent, stepId: CLAIM_QA, issued: 7 };
      await attempts.raiseIssued([mark]);
      const before = fixture.stepCatalogueEvidence();
      expect(await directory.removeWorkItemType(seed.typeId, true, seed.stamp)).toEqual({
        ok: false,
        reason: 'step_nodes_in_use',
        count: 1,
        pairs: [
          {
            id: parent,
            name: parent,
            workPackageId: seed.workPackageId,
            stepId: CLAIM_QA,
            facts: ['attempt_issued'],
          },
        ],
      });
      expect(await attempts.listIssued(seed.workPackageId, [parent])).toEqual([mark]);
      expect(fixture.stepCatalogueEvidence()).toEqual(before);
    },
  );
});

test('queued Memory type deletion retains its audit stamp before waiting for the writer', async () => {
  const { fixture, seed } = await openMemoryStepCatalogueSourceFixture();
  const { source } = fixture;
  await withinClaimFixture(
    () => source.close(),
    async () => {
      const entered = Promise.withResolvers<undefined>();
      const release = Promise.withResolvers<undefined>();
      const held = source.uow.run(async () => {
        entered.resolve(undefined);
        await release.promise;
        return { commit: false, value: undefined };
      });
      await entered.promise;
      const stamp = { at: 300, by: seed.stamp.by };
      try {
        const pending = source.stores.directory.removeWorkItemType(seed.typeId, false, stamp);
        stamp.at = 900;
        stamp.by = '';
        release.resolve(undefined);
        expect(await pending).toMatchObject({ ok: true });
      } finally {
        release.resolve(undefined);
        await held;
      }
      const { workPackages } = fixture.stepCatalogueEvidence().snapshot as {
        workPackages: { creation: { projects: Map<string, { updatedAt: number }> } };
      };
      expect(workPackages.creation.projects.get(seed.projectId)).toMatchObject({ updatedAt: 300 });
    },
  );
});

for (const settlement of ['commit', 'rollback', 'repair'] as const) {
  test('Memory type deletion expires with its ' + settlement + ' loan', async () => {
    const { fixture, seed } = await openMemoryStepCatalogueSourceFixture();
    const { source } = fixture;
    await withinClaimFixture(
      () => source.close(),
      async () => {
        const before = fixture.stepCatalogueEvidence();
        let directory: DirectoryStore | undefined;
        await source.uow.run<undefined>(({ stores }) => {
          if (settlement !== 'repair') directory = stores.directory;
          return Promise.resolve(
            settlement === 'commit'
              ? { commit: true as const, value: undefined }
              : {
                  commit: false as const,
                  value: undefined,
                  afterRollback: ({ stores: repair }) => {
                    if (settlement === 'repair') directory = repair.directory;
                    return Promise.resolve();
                  },
                },
          );
        });
        const retained = directory;
        if (retained === undefined) throw new Error('Expected actual type deletion loan');
        await expectClaimFailure(
          () => retained.removeWorkItemType(seed.typeId, false, seed.stamp),
          settlement === 'repair' ? 'repair loan is closed' : 'loan is closed',
        );
        expect(fixture.stepCatalogueEvidence()).toEqual(before);
      },
    );
  });
}

test('Memory type deletion queued before Source close refuses on writer entry', async () => {
  const { fixture, seed } = await openMemoryStepCatalogueSourceFixture();
  const { source } = fixture;
  const before = fixture.stepCatalogueEvidence();
  const entered = Promise.withResolvers<undefined>();
  const release = Promise.withResolvers<undefined>();
  const held = source.uow.run(async () => {
    entered.resolve(undefined);
    await release.promise;
    return { commit: false, value: undefined };
  });
  await entered.promise;
  const deletion = source.stores.directory.removeWorkItemType(seed.typeId, false, seed.stamp);
  await source.close();
  release.resolve(undefined);
  await expectClaimFailure(() => held, 'source is closed');
  await expectClaimFailure(() => deletion, 'source is closed');
  expect(fixture.stepCatalogueEvidence()).toEqual(before);
});

test('borrowed Memory type deletion rejects an invalid audit stamp before changing tables', async () => {
  const { fixture, seed } = await openMemoryStepCatalogueSourceFixture();
  const { source } = fixture;
  await withinClaimFixture(
    () => source.close(),
    async () => {
      const before = fixture.stepCatalogueEvidence();
      await source.uow.run(async ({ stores }) => {
        await expectClaimFailure(
          () => stores.directory.removeWorkItemType(seed.typeId, false, { ...seed.stamp, at: NaN }),
          'catalogue write instant is malformed',
        );
        return { commit: true, value: undefined };
      });
      expect(fixture.stepCatalogueEvidence()).toEqual(before);
    },
  );
});

for (const ownership of ['foreign', 'unowned'] as const) {
  test(
    'raw Memory type deletion refuses a binding with ' + ownership + ' type ownership',
    async () => {
      const state = new MemoryState();
      const { directory } = bindStores(state);
      const stamp = { by: 'catalogue-author', at: 300 };
      seedMemoryOrganization(state.tables.directory.measureDefinitions, 'org-a', false);
      seedMemoryOrganization(state.tables.directory.measureDefinitions, 'org-b', false);
      await directory.addWorkItemType({ id: 'type', name: 'Type' }, stamp);
      if (ownership === 'foreign') state.tables.directory.organizationOf.set('type', 'org-a');
      state.tables.stepCatalogue.bindings.set('typed-binding', {
        bindingId: 'typed-binding',
        organizationId: 'org-b',
        scopeKind: 'organization',
        scopeId: 'org-b',
        stepId: 'retained-step',
        workItemTypeId: 'type',
        position: 10,
        origin: 'authored',
      });
      const before = structuredClone(state.tables);
      await expectClaimFailure(
        () => directory.removeWorkItemType('type', false, stamp),
        ownership === 'foreign'
          ? 'catalogue work item type bindings are foreign'
          : 'catalogue binding has an unowned work item type',
      );
      expect(state.tables).toEqual(before);
    },
  );
}
