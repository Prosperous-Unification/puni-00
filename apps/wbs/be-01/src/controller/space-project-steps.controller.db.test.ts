import {
  applyWorkPackageCommands,
  removeSpaceProject,
  type StepNodesInUseDetails,
  validateSchema,
} from '@wbs/contracts';
import { workItemRow } from '@wbs/core/testing/work-item-fixture';
import { workPackageRow } from '@wbs/store-memory/work-package-fixture';
import { seedDependencyAuthority } from '@wbs/store-sqlite/testing/dependency-activation';
import { expect, test } from 'bun:test';

import type { OrganizationHarness } from '../testing/organization-harness';
import { PACKAGE_STEP_SEED, withinPackageSteps } from '../testing/package-step-values-fixture';

const PROJECT = 'current-http-project-a';
const SPACE = 'scope-space';
const STEP = 'a2000000-0000-4000-8000-000000000170';
const MEMBER_PATH = '/api/spaces/' + SPACE + '/projects/' + PROJECT;

function snapshotTables(harness: OrganizationHarness) {
  return harness.sqlite
    .query<{ name: string }, []>(
      "SELECT name FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%' ORDER BY name",
    )
    .all()
    .map(({ name }) => ({
      name,
      rows: harness.sqlite.query('SELECT * FROM "' + name.replaceAll('"', '""') + '"').all(),
    }));
}

test('mounted Project detach refuses with the protected Space Step pair and changes no table or announcement', async () => {
  await withinPackageSteps(async ({ harness, stamp, pushes }) => {
    const { siblingWorkPackageId } = PACKAGE_STEP_SEED;
    const protectedPackageId = 'current-http-z-protected';
    const sibling = 'current-http-project-b';
    harness.grant('org-a', 'manager', 'org-admin');
    harness.grantPermissions('org-a', 'hidden', [
      'organization.navigate',
      'organization.manage_spaces',
      'project.read',
    ]);
    await harness.publicWrites().uow.run(async ({ stores }) => {
      const spaces = stores.spaces;
      if (spaces === undefined) throw new Error('SQLite must offer spaces');
      expect(
        await spaces.create({ id: SPACE, name: 'Protected Space', organizationId: 'org-a' }, stamp),
      ).toMatchObject({ ok: true });
      expect(await spaces.addProject('org-a', SPACE, PROJECT, null, stamp)).toMatchObject({
        ok: true,
      });
      expect(await spaces.addProject('org-a', SPACE, sibling, PROJECT, stamp)).toEqual({
        ok: true,
        position: 20,
      });
      expect(
        await stores.workPackages.createInOrganization(
          workPackageRow({ id: protectedPackageId, projectId: PROJECT, name: 'Protected package' }),
          [],
          stamp,
          'org-a',
          { id: protectedPackageId + ':grant', auditId: protectedPackageId + ':audit' },
        ),
      ).toMatchObject({ id: protectedPackageId });
      expect(
        await stores.stepCatalogue.defineAndBindStep(
          'org-a',
          {
            id: STEP,
            name: 'Space Step',
            code: 'space-step',
            position: 20,
            defaultAllowancePercent: 5,
            defaultEstimateUnit: 'workdays',
          },
          {
            bindingId: STEP + ':binding',
            scopeKind: 'space',
            scopeId: SPACE,
            workItemTypeId: null,
            position: 20,
          },
          stamp,
        ),
      ).toMatchObject({ ok: true });
      return { commit: true, value: undefined };
    });
    const addEstimate = async (packageId: string) => {
      const commandPath = '/api/work-packages/' + packageId + '/commands';
      const created = await harness.call('manager', 'POST', commandPath, {
        commands: [
          {
            kind: 'createWorkItem',
            ref: 'leaf',
            name: 'Estimated leaf',
            parentId: null,
            afterId: null,
          },
        ],
      });
      expect(created.status).toBe(200);
      const decoded = await validateSchema(
        applyWorkPackageCommands.responses[0].schema,
        created.body,
      );
      if (decoded.issues !== undefined) throw new Error('Expected a work item creation reply');
      const id = decoded.value.results[0]?.id;
      if (id === undefined) throw new Error('Expected a created work item identity');
      expect(
        await harness.call('manager', 'POST', commandPath, {
          commands: [
            {
              kind: 'setEstimate',
              workItemId: id,
              stepId: STEP,
              days: { optimistic: 1, realistic: 2, pessimistic: 3 },
            },
          ],
        }),
      ).toMatchObject({ status: 200 });
      return id;
    };
    const id = await addEstimate(protectedPackageId);
    const siblingLeaf = await addEstimate(siblingWorkPackageId);

    const before = snapshotTables(harness);
    const priorPushes = [...pushes];
    expect(await harness.call('viewer', 'DELETE', MEMBER_PATH)).toEqual({
      status: 403,
      body: { error: 'forbidden', permission: 'organization.manage_spaces' },
    });
    expect((await harness.call('hidden', 'GET', '/api/projects/' + PROJECT)).status).toBe(200);
    expect(
      (await harness.call('hidden', 'GET', '/api/work-packages/' + protectedPackageId)).status,
    ).toBe(404);
    expect(await harness.call('hidden', 'DELETE', MEMBER_PATH)).toEqual({
      status: 404,
      body: { error: 'not_found' },
    });
    const body: { error: 'step_nodes_in_use' } & StepNodesInUseDetails = {
      error: 'step_nodes_in_use',
      count: 1,
      pairs: [
        {
          id,
          name: 'Estimated leaf',
          workPackageId: protectedPackageId,
          stepId: STEP,
          facts: ['estimate'],
        },
      ],
    };
    expect(await harness.call('manager', 'DELETE', MEMBER_PATH)).toEqual({ status: 409, body });
    const refusals = removeSpaceProject.refusals.filter(({ status }) => status === 409);
    expect(
      await Promise.all(refusals.map(({ schema }) => validateSchema<unknown>(schema, body))),
    ).toContainEqual({
      value: body,
    });
    expect(
      await harness.publicWrites().uow.run(async ({ stores }) => {
        const spaces = stores.spaces;
        if (spaces === undefined) throw new Error('SQLite must offer spaces');
        return { commit: true, value: await spaces.removeProject('org-a', SPACE, PROJECT, stamp) };
      }),
    ).toEqual({
      ok: false,
      reason: body.error,
      count: body.count,
      pairs: body.pairs,
      workPackageIds: [protectedPackageId],
    });
    expect(snapshotTables(harness)).toEqual(before);
    expect(pushes).toEqual(priorPushes);

    seedDependencyAuthority(harness.sqlite.filename);
    const local = {
      scope: 'node',
      workPackageId: protectedPackageId,
      workItemId: id,
      stepId: STEP,
    } as const;
    const remote = {
      scope: 'whole',
      workPackageId: siblingWorkPackageId,
      workItemId: siblingLeaf,
    } as const;
    for (const [direction, predecessor, successor] of [
      ['outgoing', local, remote],
      ['incoming', remote, local],
    ] as const) {
      const dependencyId = 'space-detach-' + direction;
      await harness.publicWrites().uow.run(async ({ stores }) => {
        await stores.typedDependencies.add(
          {
            id: dependencyId,
            predecessor,
            successor,
            workPackageId: successor.workPackageId,
            type: 'FS',
          },
          stamp,
        );
        return { commit: true, value: undefined };
      });
      expect(
        harness.sqlite.query('SELECT id FROM external_dependency WHERE id=?').get(dependencyId),
      ).toEqual({ id: dependencyId });
      expect(await harness.call('manager', 'DELETE', MEMBER_PATH)).toEqual({
        status: 409,
        body: {
          ...body,
          pairs: body.pairs.map((pair) => ({
            ...pair,
            facts: ['estimate', 'external_dependency'],
          })),
        },
      });
      await harness.publicWrites().uow.run(async ({ stores }) => {
        await stores.typedDependencies.remove(dependencyId, stamp);
        return { commit: true, value: undefined };
      });
    }

    expect(
      await harness.call('manager', 'POST', '/api/organization/step-bindings', {
        stepId: STEP,
        scopeKind: 'project',
        scopeId: PROJECT,
        workItemTypeId: null,
        position: 20,
      }),
    ).toMatchObject({ status: 201 });
    const ownedFacts = () =>
      harness.sqlite
        .query('SELECT work_item_id FROM estimate WHERE step_id=? ORDER BY work_item_id')
        .all(STEP);
    const retainedFacts = ownedFacts();
    expect(retainedFacts).toEqual(
      [id, siblingLeaf].sort().map((workItemId) => ({ work_item_id: workItemId })),
    );
    const beforeUnlink = snapshotTables(harness);
    const priorUnlinkPushes = [...pushes];
    harness.sqlite.run(
      "CREATE TRIGGER suppress_project_space_unlink BEFORE UPDATE OF space_id ON project WHEN NEW.id='current-http-project-a' AND NEW.space_id IS NULL BEGIN SELECT RAISE(IGNORE); END",
    );
    try {
      expect((await harness.call('manager', 'DELETE', MEMBER_PATH)).status).toBe(500);
      expect(snapshotTables(harness)).toEqual(beforeUnlink);
      expect(pushes).toEqual(priorUnlinkPushes);
    } finally {
      harness.sqlite.run('DROP TRIGGER suppress_project_space_unlink');
    }
    expect(await harness.call('hidden', 'DELETE', MEMBER_PATH)).toEqual({
      status: 204,
      body: null,
    });
    expect(ownedFacts()).toEqual(retainedFacts);
    expect(
      harness.sqlite
        .query('SELECT id,space_id FROM project WHERE organization_id=? ORDER BY id')
        .all('org-a'),
    ).toEqual([
      { id: PROJECT, space_id: null },
      { id: sibling, space_id: SPACE },
    ]);
    expect(await harness.call('hidden', 'DELETE', MEMBER_PATH)).toEqual({
      status: 404,
      body: { error: 'not_found' },
    });

    expect(
      await harness.call('manager', 'POST', '/api/spaces/' + SPACE + '/projects', {
        projectId: PROJECT,
      }),
    ).toMatchObject({ status: 201 });
    // The old writer could detach the sibling and strand its Space-only estimate.
    expect(
      harness.sqlite.run(
        'UPDATE project SET space_id=NULL, space_position=NULL, revision=revision+1 WHERE id=?',
        [sibling],
      ).changes,
    ).toBe(1);
    expect(await harness.call('hidden', 'DELETE', MEMBER_PATH)).toEqual({
      status: 204,
      body: null,
    });
    expect(ownedFacts()).toEqual(retainedFacts);
  });
}, 60000);

test('mounted Project attach rolls back a later package insert and retries with typed defaults in every package', async () => {
  await withinPackageSteps(async ({ harness, stamp, pushes }) => {
    const { workPackageId, siblingWorkPackageId } = PACKAGE_STEP_SEED;
    const sibling = 'current-http-project-b';
    const secondPackage = 'current-http-z-second';
    const attachPath = '/api/spaces/' + SPACE + '/projects';
    harness.grant('org-a', 'manager', 'org-admin');
    const created = await harness.call(
      'manager',
      'POST',
      '/api/work-packages/' + workPackageId + '/commands',
      {
        commands: [{ kind: 'createWorkItemType', ref: 'type', name: 'Unused type' }],
      },
    );
    expect(created.status).toBe(200);
    const decoded = await validateSchema(
      applyWorkPackageCommands.responses[0].schema,
      created.body,
    );
    if (decoded.issues !== undefined) throw new Error('Expected type creation reply');
    const workItemTypeId = decoded.value.results[0]?.id;
    if (workItemTypeId === undefined) throw new Error('Expected a created type identity');
    await harness.publicWrites().uow.run(async ({ stores }) => {
      const spaces = stores.spaces;
      if (spaces === undefined) throw new Error('SQLite must offer spaces');
      expect(
        await spaces.create({ id: SPACE, name: 'Protected Space', organizationId: 'org-a' }, stamp),
      ).toMatchObject({ ok: true });
      expect(await spaces.addProject('org-a', SPACE, sibling, null, stamp)).toMatchObject({
        ok: true,
      });
      expect(
        await stores.workPackages.createInOrganization(
          workPackageRow({ id: secondPackage, projectId: PROJECT, name: 'Second package' }),
          [],
          stamp,
          'org-a',
          { id: secondPackage + ':grant', auditId: secondPackage + ':audit' },
        ),
      ).toMatchObject({ id: secondPackage });
      expect(
        await stores.stepCatalogue.defineAndBindStep(
          'org-a',
          {
            id: STEP,
            name: 'Space Step',
            code: 'space-step',
            position: 20,
            defaultAllowancePercent: 5,
            defaultEstimateUnit: 'workdays',
          },
          {
            bindingId: STEP + ':binding',
            scopeKind: 'space',
            scopeId: SPACE,
            workItemTypeId,
            position: 20,
          },
          stamp,
        ),
      ).toMatchObject({ ok: true });
      return { commit: true, value: undefined };
    });
    const rows = () =>
      harness.sqlite
        .query(
          'SELECT work_package_id,estimate_unit,allowance_bps,allowance_revision FROM work_package_step WHERE step_id=? ORDER BY work_package_id',
        )
        .all(STEP);
    expect(
      harness.sqlite.run('UPDATE project SET space_position=1 WHERE id=?', [sibling]).changes,
    ).toBe(1);
    const positions = () =>
      harness.sqlite
        .query('SELECT id,space_id,space_position FROM project WHERE organization_id=? ORDER BY id')
        .all('org-a');
    expect(positions()).toEqual([
      { id: PROJECT, space_id: null, space_position: null },
      { id: sibling, space_id: SPACE, space_position: 1 },
    ]);
    const definitionDefaults = {
      estimate_unit: 'workdays',
      allowance_bps: 500,
      allowance_revision: 0,
    };
    expect(rows()).toEqual([{ work_package_id: siblingWorkPackageId, ...definitionDefaults }]);
    expect(
      await harness.call('manager', 'POST', attachPath, {
        projectId: PROJECT,
        afterProjectId: 'missing',
      }),
    ).toEqual({
      status: 404,
      body: { error: 'not_found' },
    });

    const before = snapshotTables(harness);
    const priorPushes = [...pushes];
    harness.sqlite.run(
      "CREATE TRIGGER suppress_later_space_step BEFORE INSERT ON work_package_step WHEN NEW.work_package_id='current-http-z-second' BEGIN SELECT RAISE(IGNORE); END",
    );
    try {
      expect(
        (
          await harness.call('manager', 'POST', attachPath, {
            projectId: PROJECT,
            afterProjectId: null,
          })
        ).status,
      ).toBe(500);
      expect(snapshotTables(harness)).toEqual(before);
      expect(pushes).toEqual(priorPushes);
      expect(
        await harness.publicWrites().uow.run(async ({ stores }) => {
          const spaces = stores.spaces;
          if (spaces === undefined) throw new Error('SQLite must offer spaces');
          const failure: unknown = await spaces
            .addProject('org-a', SPACE, PROJECT, null, stamp)
            .then(
              () => null,
              (cause: unknown) => cause,
            );
          expect(failure).toBeInstanceOf(Error);
          expect(failure).toHaveProperty(
            'message',
            'package step materialization did not insert its explicit values',
          );
          const unrelated = await spaces.create(
            { id: 'untouched-by-attach', organizationId: 'org-a', name: 'Unrelated space' },
            stamp,
          );
          return { commit: true, value: unrelated };
        }),
      ).toMatchObject({ ok: true });
      expect(
        harness.sqlite.query("SELECT id FROM space WHERE id='untouched-by-attach'").get(),
      ).toEqual({ id: 'untouched-by-attach' });
      expect(harness.sqlite.run("DELETE FROM space WHERE id='untouched-by-attach'").changes).toBe(
        1,
      );
      expect(snapshotTables(harness)).toEqual(before);
      expect(pushes).toEqual(priorPushes);
    } finally {
      harness.sqlite.run('DROP TRIGGER suppress_later_space_step');
    }
    harness.sqlite.run(
      "CREATE TRIGGER suppress_project_space_link BEFORE UPDATE OF space_id ON project WHEN NEW.id='current-http-project-a' BEGIN SELECT RAISE(IGNORE); END",
    );
    try {
      expect(
        (
          await harness.call('manager', 'POST', attachPath, {
            projectId: PROJECT,
            afterProjectId: null,
          })
        ).status,
      ).toBe(500);
      expect(snapshotTables(harness)).toEqual(before);
      expect(pushes).toEqual(priorPushes);
    } finally {
      harness.sqlite.run('DROP TRIGGER suppress_project_space_link');
    }
    harness.sqlite.run(
      "CREATE TRIGGER suppress_space_respace BEFORE UPDATE OF space_position ON project WHEN NEW.id='current-http-project-b' BEGIN SELECT RAISE(IGNORE); END",
    );
    try {
      expect(
        (
          await harness.call('manager', 'POST', attachPath, {
            projectId: PROJECT,
            afterProjectId: null,
          })
        ).status,
      ).toBe(500);
      expect(snapshotTables(harness)).toEqual(before);
      expect(pushes).toEqual(priorPushes);
    } finally {
      harness.sqlite.run('DROP TRIGGER suppress_space_respace');
    }
    expect(
      await harness.call('manager', 'POST', attachPath, {
        projectId: PROJECT,
        afterProjectId: null,
      }),
    ).toEqual({
      status: 201,
      body: { position: 10 },
    });
    expect(rows()).toEqual([
      { work_package_id: workPackageId, ...definitionDefaults },
      { work_package_id: siblingWorkPackageId, ...definitionDefaults },
      { work_package_id: secondPackage, ...definitionDefaults },
    ]);
    expect(positions()).toEqual([
      { id: PROJECT, space_id: SPACE, space_position: 10 },
      { id: sibling, space_id: SPACE, space_position: 20 },
    ]);
    expect(pushes).toHaveLength(priorPushes.length + 2);

    expect(await harness.call('manager', 'DELETE', MEMBER_PATH)).toEqual({
      status: 204,
      body: null,
    });
    // The Step is dormant while detached. A historical value can still be physically malformed.
    expect(
      harness.sqlite.run(
        'UPDATE work_package_step SET allowance_revision=-1 WHERE work_package_id=? AND step_id=?',
        [secondPackage, STEP],
      ).changes,
    ).toBe(1);
    const dormant = snapshotTables(harness);
    const beforeDormantPushes = [...pushes];
    expect((await harness.call('manager', 'POST', attachPath, { projectId: PROJECT })).status).toBe(
      500,
    );
    expect(snapshotTables(harness)).toEqual(dormant);
    expect(pushes).toEqual(beforeDormantPushes);
    expect(
      harness.sqlite.run(
        'UPDATE work_package_step SET allowance_revision=0 WHERE work_package_id=? AND step_id=?',
        [secondPackage, STEP],
      ).changes,
    ).toBe(1);
    const { stepId: shared } = PACKAGE_STEP_SEED;
    expect(
      harness.sqlite.run('DELETE FROM work_package_step WHERE work_package_id=? AND step_id=?', [
        secondPackage,
        shared,
      ]).changes,
    ).toBe(1);
    const damaged = snapshotTables(harness);
    const beforeDamagedPushes = [...pushes];
    expect((await harness.call('manager', 'POST', attachPath, { projectId: PROJECT })).status).toBe(
      500,
    );
    expect(snapshotTables(harness)).toEqual(damaged);
    expect(pushes).toEqual(beforeDamagedPushes);
  });
}, 60000);

test('mounted detach only discloses the exact 200-pair prefix to an actor who can read packages beyond the cap', async () => {
  await withinPackageSteps(async ({ harness, stamp, pushes }) => {
    const { workPackageId } = PACKAGE_STEP_SEED;
    const overflow = 'current-http-z-201st';
    harness.grant('org-a', 'manager', 'org-admin');
    harness.grantPermissions('org-a', 'hidden', [
      'organization.navigate',
      'organization.manage_spaces',
      'project.read',
    ]);
    harness.grant('org-a', 'hidden', 'package-viewer', 'work_package', workPackageId);
    const expected = await harness.publicWrites().uow.run(async ({ stores }) => {
      const spaces = stores.spaces;
      if (spaces === undefined) throw new Error('SQLite must offer spaces');
      expect(
        await spaces.create({ id: SPACE, name: 'Protected Space', organizationId: 'org-a' }, stamp),
      ).toMatchObject({ ok: true });
      expect(await spaces.addProject('org-a', SPACE, PROJECT, null, stamp)).toMatchObject({
        ok: true,
      });
      expect(
        await stores.workPackages.createInOrganization(
          workPackageRow({ id: overflow, projectId: PROJECT, name: 'Overflow package' }),
          [],
          stamp,
          'org-a',
          { id: overflow + ':grant', auditId: overflow + ':audit' },
        ),
      ).toMatchObject({ id: overflow });
      expect(
        await stores.stepCatalogue.defineAndBindStep(
          'org-a',
          {
            id: STEP,
            name: 'Space Step',
            code: 'space-step',
            position: 20,
            defaultAllowancePercent: 5,
            defaultEstimateUnit: 'workdays',
          },
          {
            bindingId: STEP + ':binding',
            scopeKind: 'space',
            scopeId: SPACE,
            workItemTypeId: null,
            position: 20,
          },
          stamp,
        ),
      ).toMatchObject({ ok: true });
      const pairs = [];
      for (let position = 201; position >= 1; position--) {
        const id = 'protected-' + String(position).padStart(3, '0');
        const name = 'Protected leaf ' + String(position);
        const packageId = position === 201 ? overflow : workPackageId;
        await stores.workItems.insert(
          workItemRow({ id, name, workPackageId: packageId, position }),
          [],
          stamp,
        );
        expect(
          await stores.estimates.set(
            { workItemId: id, stepId: STEP, optimistic: 1, realistic: 2, pessimistic: 3 },
            stamp,
          ),
        ).toBe('written');
        if (position <= 200)
          pairs.unshift({ id, name, workPackageId: packageId, stepId: STEP, facts: ['estimate'] });
      }
      return { commit: true, value: { error: 'step_nodes_in_use', count: 201, pairs } };
    });
    expect(
      (await harness.call('hidden', 'GET', '/api/work-packages/' + workPackageId)).status,
    ).toBe(200);
    expect((await harness.call('hidden', 'GET', '/api/work-packages/' + overflow)).status).toBe(
      404,
    );
    const before = snapshotTables(harness);
    const priorPushes = [...pushes];
    expect(await harness.call('hidden', 'DELETE', MEMBER_PATH)).toEqual({
      status: 404,
      body: { error: 'not_found' },
    });
    expect(await harness.call('manager', 'DELETE', MEMBER_PATH)).toEqual({
      status: 409,
      body: expected,
    });
    expect(snapshotTables(harness)).toEqual(before);
    expect(pushes).toEqual(priorPushes);
    harness.grant('org-a', 'hidden', 'package-viewer', 'work_package', overflow);
    expect(await harness.call('hidden', 'DELETE', MEMBER_PATH)).toEqual({
      status: 409,
      body: expected,
    });
  });
}, 60000);
