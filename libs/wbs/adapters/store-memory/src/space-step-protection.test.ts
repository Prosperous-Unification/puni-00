import {
  expectClaimFailure,
  withinClaimFixture,
} from '@wbs/core/testing/current-claim-observation';
import { workItemRow } from '@wbs/core/testing/work-item-fixture';
import { allowancePercentOf } from '@wbs/domain';
import { expect, test } from 'bun:test';

import { openMemoryStepCatalogueSourceFixture } from './testing/step-catalogue-fixture';
import { workPackageRow } from './work-package-fixture';

test('actual Memory Project detach preserves a protected Space Step and its original pair', async () => {
  const { fixture, seed } = await openMemoryStepCatalogueSourceFixture();
  const { source } = fixture;
  await withinClaimFixture(
    () => source.close(),
    async () => {
      const { spaces, stepCatalogue, workItems, estimates, typedDependencies } = source.stores;
      if (spaces === undefined) throw new Error('Memory source must offer spaces');
      const stepId = 'space-exclusive';
      const workItemId = 'estimated-leaf';
      expect(
        await stepCatalogue.defineAndBindStep(
          seed.organizationId,
          {
            id: stepId,
            name: 'Space Step',
            code: stepId,
            position: 10,
            defaultAllowancePercent: 5,
            defaultEstimateUnit: 'workdays',
          },
          {
            bindingId: stepId + ':binding',
            scopeKind: 'space',
            scopeId: seed.spaceId,
            workItemTypeId: null,
            position: 10,
          },
          seed.stamp,
        ),
      ).toMatchObject({ ok: true });
      await workItems.insert(
        workItemRow({ id: workItemId, name: 'Estimated leaf', workPackageId: seed.workPackageId }),
        [],
        seed.stamp,
      );
      expect(
        await estimates.set(
          { workItemId, stepId, optimistic: 1, realistic: 2, pessimistic: 3 },
          seed.stamp,
        ),
      ).toBe('written');
      const before = fixture.stepCatalogueEvidence();
      const membership = await spaces.readContents(seed.organizationId, seed.spaceId);
      const refused = await spaces.removeProject(
        seed.organizationId,
        seed.spaceId,
        seed.projectId,
        seed.stamp,
      );
      expect(refused).toEqual({
        ok: false,
        reason: 'step_nodes_in_use',
        workPackageIds: [seed.workPackageId],
        count: 1,
        pairs: [
          {
            id: workItemId,
            name: 'Estimated leaf',
            workPackageId: seed.workPackageId,
            stepId,
            facts: ['estimate'],
          },
        ],
      });
      expect(await spaces.readContents(seed.organizationId, seed.spaceId)).toEqual(membership);
      expect(fixture.stepCatalogueEvidence()).toEqual(before);
      const sibling = 'sibling-leaf';
      await workItems.insert(
        workItemRow({
          id: sibling,
          workPackageId: seed.siblingWorkPackageId,
        }),
        [],
        seed.stamp,
      );
      const local = {
        scope: 'node',
        workPackageId: seed.workPackageId,
        workItemId,
        stepId,
      } as const;
      const remote = {
        scope: 'whole',
        workPackageId: seed.siblingWorkPackageId,
        workItemId: sibling,
      } as const;
      for (const [id, predecessor, successor] of [
        ['outgoing', local, remote],
        ['incoming', remote, local],
      ] as const) {
        await typedDependencies.add(
          { id, predecessor, successor, workPackageId: successor.workPackageId, type: 'FS' },
          seed.stamp,
        );
        const held = fixture.stepCatalogueEvidence();
        expect(
          await spaces.removeProject(seed.organizationId, seed.spaceId, seed.projectId, seed.stamp),
        ).toMatchObject({
          ok: false,
          reason: 'step_nodes_in_use',
          count: 1,
          pairs: [{ id: workItemId, facts: ['estimate', 'external_dependency'] }],
        });
        expect(fixture.stepCatalogueEvidence()).toEqual(held);
        await typedDependencies.remove(id, seed.stamp);
      }
      await estimates.remove(workItemId, stepId, seed.stamp);
      expect(
        await spaces.removeProject(seed.organizationId, seed.spaceId, seed.projectId, seed.stamp),
      ).toEqual({ ok: true });
      expect(await spaces.membersOf(seed.organizationId, seed.spaceId)).toEqual([]);
      expect(
        fixture.stepCatalogueEvidence().packageValues.filter((row) => row.stepId === stepId),
      ).toEqual([
        {
          workPackageId: seed.workPackageId,
          stepId,
          estimateUnit: 'workdays',
          allowanceBps: 500,
          allowanceRevision: 0,
        },
      ]);
    },
  );
});

test('actual Memory Project attach materializes typed Space Steps and preserves previously authored values', async () => {
  const { fixture, seed } = await openMemoryStepCatalogueSourceFixture();
  const { source } = fixture;
  await withinClaimFixture(
    () => source.close(),
    async () => {
      const { spaces, stepCatalogue, workPackages } = source.stores;
      if (spaces === undefined) throw new Error('Memory source must offer spaces');
      const stepId = 'typed-space-step';
      expect(
        await stepCatalogue.defineAndBindStep(
          seed.organizationId,
          {
            id: stepId,
            name: 'Typed Space Step',
            code: stepId,
            position: 10,
            defaultAllowancePercent: 5,
            defaultEstimateUnit: 'workdays',
          },
          {
            bindingId: stepId + ':binding',
            scopeKind: 'space',
            scopeId: seed.spaceId,
            workItemTypeId: seed.typeId,
            position: 10,
          },
          seed.stamp,
        ),
      ).toMatchObject({ ok: true });
      const authoredPercent = allowancePercentOf(42);
      if (authoredPercent === null) throw new Error('Expected a valid fixture allowance');
      expect(
        await workPackages.setStepAllowance(
          seed.workPackageId,
          stepId,
          authoredPercent,
          seed.stamp,
        ),
      ).toMatchObject({ revision: 1 });
      await spaces.removeProject(seed.organizationId, seed.spaceId, seed.projectId, seed.stamp);
      const freshPackage = 'space-attach-second-package';
      expect(
        await workPackages.createInOrganization(
          workPackageRow({ id: freshPackage, projectId: seed.projectId, name: 'Second package' }),
          [],
          seed.stamp,
          seed.organizationId,
          { id: 'second-package-creator', auditId: 'second-package-audit' },
        ),
      ).toMatchObject({ id: freshPackage });
      const values = () =>
        fixture.stepCatalogueEvidence().packageValues.filter((row) => row.stepId === stepId);
      expect(values()).toEqual([
        {
          workPackageId: seed.workPackageId,
          stepId,
          estimateUnit: 'workdays',
          allowanceBps: 4200,
          allowanceRevision: 1,
        },
      ]);
      const newStep = 'new-space-step';
      expect(
        await stepCatalogue.defineAndBindStep(
          seed.organizationId,
          {
            id: newStep,
            name: 'New Step',
            code: newStep,
            position: 20,
            defaultAllowancePercent: 9,
            defaultEstimateUnit: 'workdays',
          },
          {
            bindingId: newStep + ':binding',
            scopeKind: 'space',
            scopeId: seed.spaceId,
            workItemTypeId: null,
            position: 20,
          },
          seed.stamp,
        ),
      ).toMatchObject({ ok: true });
      const restore = fixture.injectStepDefinition(stepId, {
        id: stepId,
        name: 'Typed Space Step',
        code: stepId,
        organizationId: seed.organizationId,
        position: 10,
        defaultAllowanceBps: 500,
        defaultEstimateUnit: 'malformed',
        definedAtScopeKind: 'space',
        definedAtScopeId: seed.spaceId,
        origin: 'authored',
        createdBy: seed.stamp.by,
        createdAt: seed.stamp.at,
        updatedAt: null,
      });
      try {
        const before = fixture.stepCatalogueEvidence();
        // The first package has an authored row and can stage the new Step; the second needs the bad default.
        await expectClaimFailure(
          () =>
            spaces.addProject(seed.organizationId, seed.spaceId, seed.projectId, null, seed.stamp),
          'catalogue default estimate unit is malformed',
        );
        expect(fixture.stepCatalogueEvidence()).toEqual(before);
      } finally {
        restore();
      }
      expect(
        await spaces.addProject(
          seed.organizationId,
          seed.spaceId,
          seed.projectId,
          null,
          seed.stamp,
        ),
      ).toEqual({ ok: true, position: 10 });
      expect(
        fixture.stepCatalogueEvidence().packageValues.filter((row) => row.stepId === newStep),
      ).toEqual([
        {
          workPackageId: seed.workPackageId,
          stepId: newStep,
          estimateUnit: 'workdays',
          allowanceBps: 900,
          allowanceRevision: 0,
        },
        {
          workPackageId: freshPackage,
          stepId: newStep,
          estimateUnit: 'workdays',
          allowanceBps: 900,
          allowanceRevision: 0,
        },
      ]);
      expect(values()).toEqual([
        {
          workPackageId: seed.workPackageId,
          stepId,
          estimateUnit: 'workdays',
          allowanceBps: 4200,
          allowanceRevision: 1,
        },
        {
          workPackageId: freshPackage,
          stepId,
          estimateUnit: 'workdays',
          allowanceBps: 500,
          allowanceRevision: 0,
        },
      ]);
      expect(
        await spaces.removeProject(seed.organizationId, seed.spaceId, seed.projectId, seed.stamp),
      ).toEqual({ ok: true });
      expect(
        await stepCatalogue.bindStep(
          seed.organizationId,
          {
            bindingId: 'attach-existing-project-step',
            stepId,
            scopeKind: 'project',
            scopeId: seed.projectId,
            workItemTypeId: seed.typeId,
            position: 10,
          },
          seed.stamp,
        ),
      ).toMatchObject({ ok: true });
      expect(fixture.removePackageStepValues(freshPackage)).toBe(2);
      const damaged = fixture.stepCatalogueEvidence();
      await expectClaimFailure(
        () =>
          spaces.addProject(seed.organizationId, seed.spaceId, seed.projectId, null, seed.stamp),
        'has no explicit values for step',
      );
      expect(fixture.stepCatalogueEvidence()).toEqual(damaged);
    },
  );
});

test('actual Memory Space deletion refuses the second Project protected pair and preserves every stored fact', async () => {
  const { fixture, seed } = await openMemoryStepCatalogueSourceFixture();
  const { source } = fixture;
  await withinClaimFixture(
    () => source.close(),
    async () => {
      const { spaces, stepCatalogue, workItems, estimates } = source.stores;
      if (spaces === undefined) throw new Error('Memory source must offer spaces');
      expect(
        await spaces.addProject(
          seed.organizationId,
          seed.spaceId,
          seed.siblingProjectId,
          seed.projectId,
          seed.stamp,
        ),
      ).toEqual({ ok: true, position: 20 });
      const stepId = 'deleted-space-exclusive';
      const workItemId = 'second-project-estimate';
      const name = 'Second Project estimate';
      expect(
        await stepCatalogue.defineAndBindStep(
          seed.organizationId,
          {
            id: stepId,
            name: 'Space Step',
            code: stepId,
            position: 10,
            defaultAllowancePercent: 5,
            defaultEstimateUnit: 'workdays',
          },
          {
            bindingId: stepId + ':binding',
            scopeKind: 'space',
            scopeId: seed.spaceId,
            workItemTypeId: null,
            position: 10,
          },
          seed.stamp,
        ),
      ).toMatchObject({ ok: true });
      await workItems.insert(
        workItemRow({ id: workItemId, name, workPackageId: seed.siblingWorkPackageId }),
        [],
        seed.stamp,
      );
      expect(
        await estimates.set(
          { workItemId, stepId, optimistic: 1, realistic: 2, pessimistic: 3 },
          seed.stamp,
        ),
      ).toBe('written');
      const before = fixture.stepCatalogueEvidence();
      const membership = await spaces.readContents(seed.organizationId, seed.spaceId);
      expect(await spaces.remove(seed.organizationId, seed.spaceId, seed.stamp)).toEqual({
        ok: false,
        reason: 'step_nodes_in_use',
        projectIds: [seed.siblingProjectId],
        workPackageIds: [seed.siblingWorkPackageId],
        count: 1,
        pairs: [
          {
            id: workItemId,
            name,
            workPackageId: seed.siblingWorkPackageId,
            stepId,
            facts: ['estimate'],
          },
        ],
      });
      expect(await spaces.readContents(seed.organizationId, seed.spaceId)).toEqual(membership);
      expect(fixture.stepCatalogueEvidence()).toEqual(before);

      // Keep the estimate through the Project's own binding and keep a second Project with the same ID as the Space.
      fixture.seedPackageParent({
        id: seed.spaceId,
        organizationId: seed.organizationId,
        name: 'Same-ID Project',
        revision: 0,
        createdAt: seed.stamp.at,
        createdBy: seed.stamp.by,
        updatedAt: null,
        spaceId: seed.spaceId,
        spacePosition: 30,
      });
      for (const projectId of [seed.siblingProjectId, seed.spaceId]) {
        expect(
          await stepCatalogue.bindStep(
            seed.organizationId,
            {
              bindingId: projectId + ':binding',
              stepId,
              scopeKind: 'project',
              scopeId: projectId,
              workItemTypeId: null,
              position: 10,
            },
            seed.stamp,
          ),
        ).toMatchObject({ ok: true });
      }
      const retained = fixture.stepCatalogueEvidence();
      expect(
        await source.uow.run(async ({ stores }) => {
          const borrowed = stores.spaces;
          if (borrowed === undefined) throw new Error('Memory loan must offer spaces');
          return {
            commit: false,
            value: await borrowed.remove(seed.organizationId, seed.spaceId, seed.stamp),
          };
        }),
      ).toEqual({ ok: true, projectIds: [seed.projectId, seed.siblingProjectId, seed.spaceId] });
      expect(fixture.stepCatalogueEvidence()).toEqual(retained);
      expect(await spaces.remove(seed.organizationId, seed.spaceId, seed.stamp)).toEqual({
        ok: true,
        projectIds: [seed.projectId, seed.siblingProjectId, seed.spaceId],
      });
      expect(await spaces.findIn(seed.organizationId, seed.spaceId)).toBeNull();
      const manifest = await stepCatalogue.readCatalogue(seed.organizationId);
      expect(manifest?.definitions).toMatchObject([
        {
          id: stepId,
          definedAt: { scopeKind: 'space', scopeId: seed.spaceId },
        },
      ]);
      expect(manifest?.bindings.map(({ scopeKind, scopeId }) => ({ scopeKind, scopeId }))).toEqual([
        { scopeKind: 'project', scopeId: seed.siblingProjectId },
        { scopeKind: 'project', scopeId: seed.spaceId },
      ]);
      expect(fixture.stepCatalogueEvidence().estimates).toEqual(retained.estimates);
      expect(fixture.stepCatalogueEvidence().packageValues).toEqual(retained.packageValues);
    },
  );
});

test('actual Memory Space deletion leaves original members when its last empty Project cannot advance its revision', async () => {
  for (const revision of [Number.MAX_SAFE_INTEGER, -1]) {
    const { fixture, seed } = await openMemoryStepCatalogueSourceFixture();
    const { source } = fixture;
    await withinClaimFixture(
      () => source.close(),
      async () => {
        const { spaces } = source.stores;
        if (spaces === undefined) throw new Error('Memory source must offer spaces');
        fixture.seedPackageParent({
          id: 'last-empty-project',
          organizationId: seed.organizationId,
          name: 'Last empty Project',
          revision,
          createdAt: seed.stamp.at,
          createdBy: seed.stamp.by,
          updatedAt: null,
          spaceId: seed.spaceId,
          spacePosition: 20,
        });
        const before = fixture.stepCatalogueEvidence();
        const remove = (owner: typeof spaces) =>
          owner.remove(seed.organizationId, seed.spaceId, seed.stamp);
        await expectClaimFailure(
          () => remove(spaces),
          'space deletion cannot advance Project revision',
        );
        expect(fixture.stepCatalogueEvidence()).toEqual(before);
        expect(
          await source.uow.run(async ({ stores }) => {
            const borrowed = stores.spaces;
            if (borrowed === undefined) throw new Error('Memory loan must offer spaces');
            await expectClaimFailure(
              () => remove(borrowed),
              'space deletion cannot advance Project revision',
            );
            const written = await borrowed.create(
              {
                id: 'unrelated-space',
                organizationId: seed.organizationId,
                name: 'Unrelated Space',
              },
              seed.stamp,
            );
            return { commit: true, value: written };
          }),
        ).toMatchObject({ ok: true });
        expect(await spaces.remove(seed.organizationId, 'unrelated-space', seed.stamp)).toEqual({
          ok: true,
          projectIds: [],
        });
        expect(fixture.stepCatalogueEvidence()).toEqual(before);
      },
    );
  }
});

test('actual Memory Space deletion rejects an impossible foreign Project membership without clearing anything', async () => {
  const { fixture, seed } = await openMemoryStepCatalogueSourceFixture();
  const { source } = fixture;
  await withinClaimFixture(
    () => source.close(),
    async () => {
      const { spaces } = source.stores;
      if (spaces === undefined) throw new Error('Memory source must offer spaces');
      fixture.seedPackageParent({
        id: 'foreign-space-link',
        organizationId: seed.foreignOrganizationId,
        name: 'Foreign Project',
        revision: 0,
        createdAt: seed.stamp.at,
        createdBy: seed.stamp.by,
        updatedAt: null,
        spaceId: seed.spaceId,
        spacePosition: 20,
      });
      const before = fixture.stepCatalogueEvidence();
      await expectClaimFailure(
        () => spaces.remove(seed.organizationId, seed.spaceId, seed.stamp),
        'space deletion found an absent or foreign Project',
      );
      expect(fixture.stepCatalogueEvidence()).toEqual(before);
    },
  );
});

test('actual Memory Space deletion and borrowed settings refresh roll back a last package revision failure', async () => {
  const { fixture, seed } = await openMemoryStepCatalogueSourceFixture();
  const { source } = fixture;
  await withinClaimFixture(
    () => source.close(),
    async () => {
      const { spaces, workPackages } = source.stores;
      if (spaces === undefined) throw new Error('Memory source must offer spaces');
      const last = 'space-delete-exhausted-package';
      expect(
        await workPackages.createInOrganization(
          workPackageRow({
            id: last,
            projectId: seed.projectId,
            name: 'Last package',
            revision: Number.MAX_SAFE_INTEGER,
          }),
          [],
          seed.stamp,
          seed.organizationId,
          { id: last + ':grant', auditId: last + ':audit' },
        ),
      ).toMatchObject({ id: last, revision: Number.MAX_SAFE_INTEGER });
      const before = fixture.stepCatalogueEvidence();
      const project = async (settings: typeof source.stores.settings) => {
        const target = await settings.readTarget(
          { level: 'project', id: seed.projectId },
          seed.organizationId,
        );
        if (target === null) throw new Error('Memory Project settings absent');
        return target;
      };
      expect(
        await source.uow.run(async ({ stores }) => {
          const loan = stores.spaces;
          if (loan === undefined) throw new Error('Memory loan must offer spaces');
          const target = await project(stores.settings);
          await expectClaimFailure(
            () => stores.settings.touchPackages(target, seed.stamp),
            'settings descendant revision cannot advance',
          );
          const written = await loan.create(
            {
              id: 'settings-proof-space',
              organizationId: seed.organizationId,
              name: 'Proof Space',
            },
            seed.stamp,
          );
          return { commit: true, value: written };
        }),
      ).toMatchObject({ ok: true });
      expect(await spaces.remove(seed.organizationId, 'settings-proof-space', seed.stamp)).toEqual({
        ok: true,
        projectIds: [],
      });
      expect(fixture.stepCatalogueEvidence()).toEqual(before);

      await expectClaimFailure(
        () =>
          source.uow.run(async ({ stores }) => {
            const loan = stores.spaces;
            if (loan === undefined) throw new Error('Memory loan must offer spaces');
            expect(await loan.remove(seed.organizationId, seed.spaceId, seed.stamp)).toEqual({
              ok: true,
              projectIds: [seed.projectId],
            });
            const target = await project(stores.settings);
            await stores.settings.touchPackages(target, seed.stamp);
            return { commit: true, value: undefined };
          }),
        'settings descendant revision cannot advance',
      );
      expect(fixture.stepCatalogueEvidence()).toEqual(before);
    },
  );
});

for (const operation of ['delete', 'detach'] as const) {
  test(
    'actual Memory Space preview isolates staged ' + operation + ' and settings refresh',
    async () => {
      const { fixture, seed } = await openMemoryStepCatalogueSourceFixture();
      const { source } = fixture;
      await withinClaimFixture(
        () => source.close(),
        async () => {
          const spaces = source.stores.spaces;
          if (spaces === undefined)
            throw new Error('Memory Source must offer the Space preview writer');
          const before = fixture.stepCatalogueEvidence();
          const prior = await spaces.readContents(seed.organizationId, seed.spaceId);
          const beforePackage = await source.stores.workPackages.findById(seed.workPackageId);
          if (beforePackage === null) throw new Error('Expected preview package');
          const selected = { level: 'project', id: seed.projectId } as const;
          const retained = await source.spacePreview.run(async ({ spaces: staged, settings }) => {
            const removed =
              operation === 'delete'
                ? await staged.remove(seed.organizationId, seed.spaceId, seed.stamp)
                : await staged.removeProject(
                    seed.organizationId,
                    seed.spaceId,
                    seed.projectId,
                    seed.stamp,
                  );
            expect(removed.ok).toBe(true);
            expect(await staged.membersOf(seed.organizationId, seed.spaceId)).toEqual(
              operation === 'delete' ? null : [],
            );
            const target = await settings.readTarget(selected, seed.organizationId);
            if (target === null) throw new Error('Missing staged project');
            expect(target.chain.spaceId).toBeNull();
            expect(await settings.touchPackages(target, seed.stamp)).toHaveLength(1);
            expect(await spaces.readContents(seed.organizationId, seed.spaceId)).toEqual(prior);
            expect(await source.stores.workPackages.findById(seed.workPackageId)).toEqual(
              beforePackage,
            );
            return () => staged.membersOf(seed.organizationId, seed.spaceId);
          });
          expect(await spaces.readContents(seed.organizationId, seed.spaceId)).toEqual(prior);
          expect(fixture.stepCatalogueEvidence()).toEqual(before);
          await expectClaimFailure(retained, 'memory Space preview loan is closed');
        },
      );
    },
  );
}
