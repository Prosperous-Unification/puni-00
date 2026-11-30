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
