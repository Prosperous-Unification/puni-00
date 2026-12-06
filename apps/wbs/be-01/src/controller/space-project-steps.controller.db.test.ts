import {
  applyWorkPackageCommands,
  removeSpaceProject,
  type StepNodesInUseDetails,
  validateSchema,
} from '@wbs/contracts';
import { workItemRow } from '@wbs/core/testing/work-item-fixture';
import { workPackageRow } from '@wbs/store-memory/work-package-fixture';
import { AccessDecisionRepository } from '@wbs/store-sqlite/access-decisions';
import { type Connection, openConnection } from '@wbs/store-sqlite/db';
import { seedDependencyAuthority } from '@wbs/store-sqlite/testing/dependency-activation';
import { expect, test } from 'bun:test';

import type { OrganizationHarness } from '../testing/organization-harness';
import {
  PACKAGE_STEP_SEED,
  type PackageStepFixture,
  type PackageStepOwners,
  withinPackageSteps,
} from '../testing/package-step-values-fixture';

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

const SPACE_PATH = '/api/spaces/' + SPACE;
const SIBLING = 'current-http-project-b';

async function withSpaceDeletion(
  exercise: (fixture: PackageStepFixture) => Promise<void>,
  owners?: PackageStepOwners,
): Promise<void> {
  await withinPackageSteps(async (fixture) => {
    const { harness, stamp } = fixture;
    harness.grant('org-a', 'manager', 'org-admin');
    harness.grantPermissions('org-a', 'hidden', [
      'organization.navigate',
      'organization.manage_spaces',
    ]);
    await harness.publicWrites().uow.run(async ({ stores }) => {
      const spaces = stores.spaces;
      if (spaces === undefined) throw new Error('SQLite must offer spaces');
      expect(
        await spaces.create({ id: SPACE, name: 'Protected Space', organizationId: 'org-a' }, stamp),
      ).toMatchObject({ ok: true });
      expect(await spaces.addProject('org-a', SPACE, PROJECT, null, stamp)).toEqual({
        ok: true,
        position: 10,
      });
      expect(await spaces.addProject('org-a', SPACE, SIBLING, PROJECT, stamp)).toEqual({
        ok: true,
        position: 20,
      });
      for (const [stepId, position] of [
        [STEP, 20],
        [UNUSED, 30],
      ] as const) {
        expect(
          await stores.stepCatalogue.defineAndBindStep(
            'org-a',
            {
              id: stepId,
              name: 'Space Step ' + String(position),
              code: 'space-step-' + String(position),
              position,
              defaultAllowancePercent: 5,
              defaultEstimateUnit: 'workdays',
            },
            {
              bindingId: stepId + ':binding',
              scopeKind: 'space',
              scopeId: SPACE,
              workItemTypeId: null,
              position,
            },
            stamp,
          ),
        ).toMatchObject({ ok: true });
      }
      return { commit: true, value: undefined };
    });
    await exercise(fixture);
  }, owners);
}

const UNUSED = 'a2000000-0000-4000-8000-000000000171';
const SECOND_LEAF = 'second-project-estimate';
const SECOND_NAME = 'Second Project estimate';

async function writeSpaceEstimate({ harness, stamp }: PackageStepFixture): Promise<void> {
  await harness.publicWrites().uow.run(async ({ stores }) => {
    await stores.workItems.insert(
      workItemRow({
        id: SECOND_LEAF,
        name: SECOND_NAME,
        workPackageId: PACKAGE_STEP_SEED.siblingWorkPackageId,
      }),
      [],
      stamp,
    );
    expect(
      await stores.estimates.set(
        { workItemId: SECOND_LEAF, stepId: STEP, optimistic: 1, realistic: 2, pessimistic: 3 },
        stamp,
      ),
    ).toBe('written');
    return { commit: true, value: undefined };
  });
}

const DELETION_USAGE: StepNodesInUseDetails = {
  count: 1,
  pairs: [
    {
      id: SECOND_LEAF,
      name: SECOND_NAME,
      workPackageId: PACKAGE_STEP_SEED.siblingWorkPackageId,
      stepId: STEP,
      facts: ['estimate'],
    },
  ],
};

test('mounted Space deletion refuses a protected estimate in its second Project without writes or pushes', async () => {
  await withSpaceDeletion(async (fixture) => {
    const { harness, pushes } = fixture;
    await writeSpaceEstimate(fixture);
    const before = snapshotTables(harness);
    const priorPushes = [...pushes];
    expect(await harness.call('manager', 'DELETE', '/api/spaces/all')).toEqual({
      status: 409,
      body: { error: 'virtual_space' },
    });
    expect(await harness.call('manager', 'DELETE', SPACE_PATH)).toEqual({
      status: 409,
      body: { error: 'step_nodes_in_use', ...DELETION_USAGE },
    });
    expect(await harness.call('viewer', 'DELETE', SPACE_PATH)).toEqual({
      status: 403,
      body: { error: 'forbidden', permission: 'organization.manage_spaces' },
    });
    expect(await harness.call('hidden', 'DELETE', SPACE_PATH)).toEqual({
      status: 404,
      body: { error: 'not_found' },
    });
    expect(snapshotTables(harness)).toEqual(before);
    expect(pushes).toEqual(priorPushes);
    const { siblingWorkPackageId } = PACKAGE_STEP_SEED;
    harness.grant('org-a', 'hidden', 'package-viewer', 'work_package', siblingWorkPackageId);
    expect(
      (await harness.call('hidden', 'GET', '/api/work-packages/' + siblingWorkPackageId)).status,
    ).toBe(200);
    expect(await harness.call('hidden', 'DELETE', SPACE_PATH)).toEqual({
      status: 404,
      body: { error: 'not_found' },
    });
    harness.grantPermissions('org-a', 'hidden', ['project.read']);
    expect((await harness.call('hidden', 'GET', '/api/projects/' + SIBLING)).status).toBe(200);
    expect(await harness.call('hidden', 'DELETE', SPACE_PATH)).toEqual({
      status: 409,
      body: { error: 'step_nodes_in_use', ...DELETION_USAGE },
    });
    expect(pushes).toEqual(priorPushes);
  });
}, 60000);

test('native borrowed Space deletion refuses the exact protected second-Project pair', async () => {
  await withSpaceDeletion(async (fixture) => {
    const { harness, stamp } = fixture;
    await writeSpaceEstimate(fixture);
    const before = snapshotTables(harness);
    expect(
      await harness.publicWrites().uow.run(async ({ stores }) => {
        const spaces = stores.spaces;
        if (spaces === undefined) throw new Error('SQLite must offer spaces');
        return { commit: true, value: await spaces.remove('org-a', SPACE, stamp) };
      }),
    ).toEqual({
      ok: false,
      reason: 'step_nodes_in_use',
      projectIds: [SIBLING],
      workPackageIds: [PACKAGE_STEP_SEED.siblingWorkPackageId],
      ...DELETION_USAGE,
    });
    expect(snapshotTables(harness)).toEqual(before);
  });
}, 60000);

test('mounted clean Space deletion preserves Project Steps and refreshes every detached package exactly once', async () => {
  await withSpaceDeletion(async (fixture) => {
    const { harness, stamp, pushes } = fixture;
    await writeSpaceEstimate(fixture);
    expect(
      await harness.call('manager', 'POST', '/api/organization/step-bindings', {
        stepId: STEP,
        scopeKind: 'project',
        scopeId: SIBLING,
        workItemTypeId: null,
        position: 20,
      }),
    ).toMatchObject({ status: 201 });
    // Scope IDs overlap across kinds, so a member Project's own binding with the Space's string ID survives.
    expect(
      harness.sqlite.run(
        'INSERT INTO project(id,organization_id,name,created_by,created_at) VALUES(?,?,?,?,?)',
        [SPACE, 'org-a', 'Unrelated Project', stamp.by, stamp.at],
      ).changes,
    ).toBe(1);
    expect(
      await harness.call('manager', 'POST', '/api/organization/step-bindings', {
        stepId: UNUSED,
        scopeKind: 'project',
        scopeId: SPACE,
        workItemTypeId: null,
        position: 30,
      }),
    ).toMatchObject({ status: 201 });
    await harness.publicWrites().uow.run(async ({ stores }) => {
      const spaces = stores.spaces;
      if (spaces === undefined) throw new Error('SQLite must offer spaces');
      expect(await spaces.addProject('org-a', SPACE, SPACE, SIBLING, stamp)).toEqual({
        ok: true,
        position: 30,
      });
      return { commit: true, value: undefined };
    });
    await harness.publicWrites().uow.run(async ({ stores }) => {
      const target = await stores.settings.readTarget({ level: 'space', id: SPACE }, 'org-a');
      if (target === null) throw new Error('Space settings target is absent');
      expect(
        await stores.settings.write(target, { key: 'timezone', value: 'Europe/Paris' }, stamp),
      ).toMatchObject({ ok: true });
      return { commit: true, value: undefined };
    });
    expect(
      harness.sqlite.run(
        "INSERT INTO calendar_marker(id,scope_kind,scope_id,date,name,created_at) VALUES(?,'space',?,'2026-11-30','Review',?)",
        ['deletion-marker', SPACE, stamp.at],
      ).changes,
    ).toBe(1);

    const packages = () =>
      harness.sqlite
        .query<{ id: string; revision: number }, []>(
          "SELECT id,revision FROM work_package WHERE project_id IN ('current-http-project-a','current-http-project-b') ORDER BY id",
        )
        .all();
    const projects = () =>
      harness.sqlite
        .query<
          {
            id: string;
            revision: number;
            space_id: string | null;
            space_position: number | null;
          },
          [string]
        >(
          "SELECT id,space_id,space_position,revision FROM project WHERE id IN ('current-http-project-a','current-http-project-b',?) ORDER BY id",
        )
        .all(SPACE);
    const preserve = () =>
      snapshotTables(harness).filter(({ name }) =>
        [
          'step_definition',
          'work_package_step',
          'estimate',
          'command_journal',
          'plan_event',
        ].includes(name),
      );
    const priorProjects = projects();
    const priorPackages = packages();
    const retained = preserve();
    const collision = () =>
      harness.sqlite
        .query(
          "SELECT id,scope_kind,scope_id FROM step_binding WHERE scope_kind='project' AND scope_id=?",
        )
        .all(SPACE);
    const keptCollision = collision();
    expect(keptCollision).toHaveLength(1);
    const priorPushes = [...pushes];
    expect(await harness.call('hidden', 'DELETE', SPACE_PATH)).toEqual({ status: 204, body: null });
    expect(projects()).toEqual(
      priorProjects.map((project) => ({
        ...project,
        revision: project.revision + 1,
        space_id: null,
        space_position: null,
      })),
    );
    expect(packages()).toEqual(priorPackages.map((wp) => ({ ...wp, revision: wp.revision + 1 })));
    expect(pushes).toHaveLength(priorPushes.length + 2);
    expect(preserve()).toEqual(retained);
    expect(collision()).toEqual(keptCollision);
    expect(
      harness.sqlite
        .query("SELECT id FROM step_binding WHERE scope_kind='space' AND scope_id=?")
        .all(SPACE),
    ).toEqual([]);
    expect(
      harness.sqlite
        .query("SELECT id FROM step_binding WHERE scope_kind='project' AND scope_id=?")
        .all(SIBLING),
    ).toHaveLength(1);
    expect(
      harness.sqlite
        .query(
          "SELECT id FROM step_definition WHERE id=? AND defined_at_scope_kind='space' AND defined_at_scope_id=?",
        )
        .all(STEP, SPACE),
    ).toEqual([{ id: STEP }]);
    expect(
      harness.sqlite
        .query("SELECT scope_id FROM setting_value WHERE scope_kind='space' AND scope_id=?")
        .all(SPACE),
    ).toEqual([]);
    expect(
      harness.sqlite.query("SELECT id FROM calendar_marker WHERE id='deletion-marker'").all(),
    ).toEqual([]);
    expect(await harness.call('manager', 'GET', '/api/organization/steps')).toMatchObject({
      status: 200,
    });
    expect(await harness.call('manager', 'DELETE', SPACE_PATH)).toEqual({
      status: 404,
      body: { error: 'not_found' },
    });
  });
}, 60000);

test('native Space deletion rolls back each suppressed write inside a borrowed turn that catches and commits', async () => {
  await withSpaceDeletion(async ({ harness, stamp, pushes }) => {
    const before = snapshotTables(harness);
    const priorPushes = [...pushes];
    for (const [match, diagnostic] of [
      [
        "BEFORE UPDATE OF space_id ON project WHEN OLD.id='current-http-project-b' AND NEW.space_id IS NULL",
        'space deletion did not detach every Project',
      ],
      [
        "BEFORE DELETE ON step_binding WHEN OLD.id='a2000000-0000-4000-8000-000000000171:binding'",
        'space deletion did not remove every Step binding',
      ],
      [
        "BEFORE DELETE ON space WHEN OLD.id='scope-space'",
        'space deletion did not remove the addressed Space',
      ],
    ] as const) {
      harness.sqlite.run(
        'CREATE TRIGGER suppress_space_deletion ' + match + ' BEGIN SELECT RAISE(IGNORE); END',
      );
      try {
        expect((await harness.call('manager', 'DELETE', SPACE_PATH)).status).toBe(500);
        expect(snapshotTables(harness)).toEqual(before);
        expect(pushes).toEqual(priorPushes);
        expect(
          await harness.publicWrites().uow.run(async ({ stores }) => {
            const spaces = stores.spaces;
            if (spaces === undefined) throw new Error('SQLite must offer spaces');
            const failure: unknown = await spaces.remove('org-a', SPACE, stamp).then(
              () => null,
              (cause: unknown) => cause,
            );
            expect(failure).toBeInstanceOf(Error);
            expect(failure).toHaveProperty('message', diagnostic);
            const written = await spaces.create(
              { id: 'unrelated-space', organizationId: 'org-a', name: 'Unrelated Space' },
              stamp,
            );
            return { commit: true, value: written };
          }),
        ).toMatchObject({ ok: true });
        expect(
          harness.sqlite.query("SELECT id FROM space WHERE id='unrelated-space'").get(),
        ).toEqual({ id: 'unrelated-space' });
        expect(harness.sqlite.run("DELETE FROM space WHERE id='unrelated-space'").changes).toBe(1);
        expect(snapshotTables(harness)).toEqual(before);
      } finally {
        harness.sqlite.run('DROP TRIGGER suppress_space_deletion');
      }
      expect(pushes).toEqual(priorPushes);
    }
  });
}, 60000);

test('mounted Space deletion ignores unrelated bindings and facts stranded by a prior Space deletion', async () => {
  await withSpaceDeletion(async ({ harness, stamp }) => {
    const oldSpace = 'old-space';
    const oldBinding = 'old-orphaned-space-binding';
    const workItemId = 'old-stranded-estimate';
    const { workPackageId } = PACKAGE_STEP_SEED;
    await harness.publicWrites().uow.run(async ({ stores }) => {
      const spaces = stores.spaces;
      if (spaces === undefined) throw new Error('SQLite must offer spaces');
      expect(await spaces.removeProject('org-a', SPACE, PROJECT, stamp)).toEqual({ ok: true });
      expect(
        await spaces.create(
          { id: oldSpace, organizationId: 'org-a', name: 'Previously Deleted' },
          stamp,
        ),
      ).toMatchObject({ ok: true });
      expect(await spaces.addProject('org-a', oldSpace, PROJECT, null, stamp)).toMatchObject({
        ok: true,
      });
      expect(
        await stores.stepCatalogue.bindStep(
          'org-a',
          {
            bindingId: oldBinding,
            stepId: STEP,
            scopeKind: 'space',
            scopeId: oldSpace,
            workItemTypeId: null,
            position: 20,
          },
          stamp,
        ),
      ).toMatchObject({ ok: true });
      await stores.workItems.insert(workItemRow({ id: workItemId, workPackageId }), [], stamp);
      expect(
        await stores.estimates.set(
          { workItemId, stepId: STEP, optimistic: 1, realistic: 2, pessimistic: 3 },
          stamp,
        ),
      ).toBe('written');
      return { commit: true, value: undefined };
    });
    expect(harness.sqlite.run('DELETE FROM space WHERE id=?', [oldSpace]).changes).toBe(1);
    expect(await harness.call('manager', 'DELETE', SPACE_PATH)).toEqual({
      status: 204,
      body: null,
    });
    expect(harness.sqlite.query('SELECT id FROM step_binding WHERE id=?').all(oldBinding)).toEqual([
      { id: oldBinding },
    ]);
    expect(
      harness.sqlite
        .query('SELECT work_item_id FROM estimate WHERE work_item_id=? AND step_id=?')
        .all(workItemId, STEP),
    ).toEqual([{ work_item_id: workItemId }]);
  });
}, 60000);

test('mounted Space deletion conceals contributors beyond the cap across two Projects', async () => {
  await withSpaceDeletion(async (fixture) => {
    const { harness, stamp, pushes } = fixture;
    const { workPackageId, siblingWorkPackageId } = PACKAGE_STEP_SEED;
    harness.grantPermissions('org-a', 'hidden', ['project.read']);
    harness.grant('org-a', 'hidden', 'package-viewer', 'work_package', workPackageId);
    await writeSpaceEstimate(fixture);
    const pairs = await harness.publicWrites().uow.run(async ({ stores }) => {
      const pairs = [];
      for (let position = 200; position >= 1; position--) {
        const id = 'space-delete-prefix-' + String(position).padStart(3, '0');
        const name = 'Prefix leaf ' + String(position);
        await stores.workItems.insert(
          workItemRow({ id, name, workPackageId, position }),
          [],
          stamp,
        );
        expect(
          await stores.estimates.set(
            { workItemId: id, stepId: STEP, optimistic: 1, realistic: 2, pessimistic: 3 },
            stamp,
          ),
        ).toBe('written');
        pairs.unshift({ id, name, workPackageId, stepId: STEP, facts: ['estimate'] });
      }
      return { commit: true, value: pairs };
    });
    expect((await harness.call('hidden', 'GET', '/api/projects/' + SIBLING)).status).toBe(200);
    expect(
      (await harness.call('hidden', 'GET', '/api/work-packages/' + siblingWorkPackageId)).status,
    ).toBe(404);
    const before = snapshotTables(harness);
    const priorPushes = [...pushes];
    expect(await harness.call('hidden', 'DELETE', SPACE_PATH)).toEqual({
      status: 404,
      body: { error: 'not_found' },
    });
    const previewPath = SPACE_PATH + '/delete-preview';
    expect(await harness.call('hidden', 'POST', previewPath, { dryRun: true })).toEqual({
      status: 404,
      body: { error: 'not_found' },
    });
    const refusal = { status: 409, body: { error: 'step_nodes_in_use', count: 201, pairs } };
    const preview = { status: 200, body: { wouldRefuse: 'step_nodes_in_use', count: 201, pairs } };
    expect(await harness.call('manager', 'POST', previewPath, { dryRun: true })).toEqual(preview);
    expect(await harness.call('manager', 'DELETE', SPACE_PATH)).toEqual(refusal);
    expect(snapshotTables(harness)).toEqual(before);
    expect(pushes).toEqual(priorPushes);
    harness.grant('org-a', 'hidden', 'package-viewer', 'work_package', siblingWorkPackageId);
    expect(await harness.call('hidden', 'DELETE', SPACE_PATH)).toEqual(refusal);
    expect(await harness.call('hidden', 'POST', previewPath, { dryRun: true })).toEqual(preview);
  });
}, 60000);

test('native Space deletion clears owned bindings even when the Space has no Projects', async () => {
  await withSpaceDeletion(async ({ harness, stamp }) => {
    const empty = 'empty-bound-space';
    const bindingId = 'empty-scope-binding';
    await harness.publicWrites().uow.run(async ({ stores }) => {
      const spaces = stores.spaces;
      if (spaces === undefined) throw new Error('SQLite must offer spaces');
      expect(
        await spaces.create(
          { id: empty, organizationId: 'org-a', name: 'Empty Bound Space' },
          stamp,
        ),
      ).toMatchObject({ ok: true });
      expect(
        await stores.stepCatalogue.bindStep(
          'org-a',
          {
            bindingId,
            stepId: UNUSED,
            scopeKind: 'space',
            scopeId: empty,
            workItemTypeId: null,
            position: 20,
          },
          stamp,
        ),
      ).toMatchObject({ ok: true });
      return { commit: true, value: undefined };
    });
    const before = snapshotTables(harness);
    expect(
      await harness.call('manager', 'POST', '/api/spaces/' + empty + '/delete-preview', {
        dryRun: true,
      }),
    ).toEqual({ status: 200, body: { wouldRefuse: null } });
    expect(snapshotTables(harness)).toEqual(before);
    expect(
      await harness.publicWrites().uow.run(async ({ stores }) => {
        const spaces = stores.spaces;
        if (spaces === undefined) throw new Error('SQLite must offer spaces');
        return { commit: true, value: await spaces.remove('org-a', empty, stamp) };
      }),
    ).toEqual({ ok: true, projectIds: [] });
    expect(harness.sqlite.query('SELECT id FROM step_binding WHERE id=?').all(bindingId)).toEqual(
      [],
    );
    expect(harness.sqlite.query('SELECT id FROM step_definition WHERE id=?').all(UNUSED)).toEqual([
      { id: UNUSED },
    ]);
  });
}, 60000);

test('native Space deletion preserves its earlier members when the last empty Project cannot advance its revision', async () => {
  await withSpaceDeletion(async ({ harness, stamp, pushes }) => {
    const last = 'space-deletion-last';
    expect(
      harness.sqlite.run(
        'INSERT INTO project(id,organization_id,name,created_by,created_at) VALUES(?,?,?,?,?)',
        [last, 'org-a', 'Last empty Project', stamp.by, stamp.at],
      ).changes,
    ).toBe(1);
    expect(
      await harness.publicWrites().uow.run(async ({ stores }) => {
        const spaces = stores.spaces;
        if (spaces === undefined) throw new Error('SQLite must offer spaces');
        return {
          commit: true,
          value: await spaces.addProject('org-a', SPACE, last, SIBLING, stamp),
        };
      }),
    ).toEqual({ ok: true, position: 30 });
    for (const revision of [Number.MAX_SAFE_INTEGER, -1]) {
      expect(
        harness.sqlite.run('UPDATE project SET revision=? WHERE id=?', [revision, last]).changes,
      ).toBe(1);
      const before = snapshotTables(harness);
      const priorPushes = [...pushes];
      expect((await harness.call('manager', 'DELETE', SPACE_PATH)).status).toBe(500);
      expect(snapshotTables(harness)).toEqual(before);
      expect(pushes).toEqual(priorPushes);
      expect(
        await harness.publicWrites().uow.run(async ({ stores }) => {
          const spaces = stores.spaces;
          if (spaces === undefined) throw new Error('SQLite must offer spaces');
          const failure: unknown = await spaces.remove('org-a', SPACE, stamp).then(
            () => null,
            (cause: unknown) => cause,
          );
          expect(failure).toBeInstanceOf(Error);
          expect(failure).toHaveProperty(
            'message',
            'space deletion cannot advance Project revision',
          );
          const written = await spaces.create(
            { id: 'unrelated-space', organizationId: 'org-a', name: 'Unrelated Space' },
            stamp,
          );
          return { commit: true, value: written };
        }),
      ).toMatchObject({ ok: true });
      expect(harness.sqlite.run("DELETE FROM space WHERE id='unrelated-space'").changes).toBe(1);
      expect(snapshotTables(harness)).toEqual(before);
    }
  });
}, 60000);

test('mounted Space deletion rolls back when its final package refresh was suppressed or cannot advance', async () => {
  await withSpaceDeletion(async ({ harness, pushes }) => {
    const { siblingWorkPackageId } = PACKAGE_STEP_SEED;
    const before = snapshotTables(harness);
    const priorPushes = [...pushes];
    harness.sqlite.run(
      "CREATE TRIGGER suppress_space_package_touch BEFORE UPDATE OF revision ON work_package WHEN OLD.id='current-http-b' BEGIN SELECT RAISE(IGNORE); END",
    );
    try {
      expect((await harness.call('manager', 'DELETE', SPACE_PATH)).status).toBe(500);
      expect(snapshotTables(harness)).toEqual(before);
      expect(pushes).toEqual(priorPushes);
    } finally {
      harness.sqlite.run('DROP TRIGGER suppress_space_package_touch');
    }
    expect(
      harness.sqlite.run('UPDATE work_package SET revision=? WHERE id=?', [
        Number.MAX_SAFE_INTEGER,
        siblingWorkPackageId,
      ]).changes,
    ).toBe(1);
    const exhausted = snapshotTables(harness);
    expect((await harness.call('manager', 'DELETE', SPACE_PATH)).status).toBe(500);
    expect(snapshotTables(harness)).toEqual(exhausted);
    expect(pushes).toEqual(priorPushes);
  });
}, 60000);

test('native settings refresh preserves earlier packages when its borrowed caller catches a late failure', async () => {
  await withSpaceDeletion(async ({ harness, stamp }) => {
    const last = 'current-http-z-last-refresh';
    await harness.publicWrites().uow.run(async ({ stores }) => {
      expect(
        await stores.workPackages.createInOrganization(
          workPackageRow({ id: last, projectId: PROJECT, name: 'Last package' }),
          [],
          stamp,
          'org-a',
          { id: last + ':creator', auditId: last + ':audit' },
        ),
      ).toMatchObject({ id: last });
      return { commit: true, value: undefined };
    });
    const before = snapshotTables(harness);
    harness.sqlite.run(
      "CREATE TRIGGER suppress_late_descendant_touch BEFORE UPDATE OF revision ON work_package WHEN OLD.id='current-http-z-last-refresh' BEGIN SELECT RAISE(IGNORE); END",
    );
    try {
      expect(
        await harness.publicWrites().uow.run(async ({ stores }) => {
          const spaces = stores.spaces;
          if (spaces === undefined) throw new Error('SQLite loan must offer spaces');
          const target = await stores.settings.readTarget(
            { level: 'project', id: PROJECT },
            'org-a',
          );
          if (target === null) throw new Error('SQLite Project settings absent');
          const failure: unknown = await stores.settings.touchPackages(target, stamp).then(
            () => null,
            (cause: unknown) => cause,
          );
          expect(failure).toHaveProperty(
            'message',
            'settings descendant update did not affect exactly one row',
          );
          const written = await spaces.create(
            { id: 'unrelated-space', organizationId: 'org-a', name: 'Unrelated Space' },
            stamp,
          );
          return { commit: true, value: written };
        }),
      ).toMatchObject({ ok: true });
      expect(harness.sqlite.run("DELETE FROM space WHERE id='unrelated-space'").changes).toBe(1);
      expect(snapshotTables(harness)).toEqual(before);
    } finally {
      harness.sqlite.run('DROP TRIGGER suppress_late_descendant_touch');
    }
  });
}, 60000);

for (const [label, previewPath, applyPath] of [
  ['Space deletion', SPACE_PATH + '/delete-preview', SPACE_PATH],
  [
    'Project detach',
    SPACE_PATH + '/projects/' + SIBLING + '/remove-preview',
    SPACE_PATH + '/projects/' + SIBLING,
  ],
] as const) {
  test(
    'mounted ' + label + ' preview shares the exact protection decision without writes',
    async () => {
      await withSpaceDeletion(async (fixture) => {
        const { harness, pushes } = fixture;
        const before = snapshotTables(harness);
        const priorPushes = [...pushes];
        expect(await harness.call('hidden', 'POST', previewPath, { dryRun: true })).toEqual(
          label === 'Space deletion'
            ? { status: 200, body: { wouldRefuse: null } }
            : { status: 404, body: { error: 'not_found' } },
        );
        expect(
          (await harness.call('nonmember', 'POST', previewPath, { dryRun: true })).status,
        ).toBe(403);
        expect(await harness.call('manager', 'POST', previewPath, { dryRun: true })).toEqual({
          status: 200,
          body: { wouldRefuse: null },
        });
        expect(snapshotTables(harness)).toEqual(before);
        expect(pushes).toEqual(priorPushes);
        for (const malformed of [
          undefined,
          {},
          { dryRun: false },
          { dryRun: 'true' },
          { dryRun: true, other: true },
        ]) {
          expect(await harness.call('manager', 'POST', previewPath, malformed)).toMatchObject({
            status: 400,
            body: { error: 'invalid_body' },
          });
        }
        expect(await harness.call('viewer', 'POST', previewPath, { dryRun: true })).toEqual({
          status: 403,
          body: { error: 'forbidden', permission: 'organization.manage_spaces' },
        });
        expect(
          await harness.call('manager', 'POST', previewPath.replace(SPACE, 'missing-space'), {
            dryRun: true,
          }),
        ).toEqual({
          status: 404,
          body: { error: 'not_found' },
        });
        expect(
          await harness.call('manager', 'POST', previewPath.replace(SPACE, 'all'), {
            dryRun: true,
          }),
        ).toEqual({
          status: 409,
          body: { error: 'virtual_space' },
        });
        expect(snapshotTables(harness)).toEqual(before);
        expect(pushes).toEqual(priorPushes);

        harness.grantPermissions('org-a', 'hidden', ['project.read']);
        await writeSpaceEstimate(fixture);
        const protectedState = snapshotTables(harness);
        const protectedPushes = [...pushes];
        expect(await harness.call('hidden', 'POST', previewPath, { dryRun: true })).toEqual({
          status: 404,
          body: { error: 'not_found' },
        });
        expect(await harness.call('manager', 'POST', previewPath, { dryRun: true })).toEqual({
          status: 200,
          body: { wouldRefuse: 'step_nodes_in_use', ...DELETION_USAGE },
        });
        expect(await harness.call('manager', 'DELETE', applyPath)).toEqual({
          status: 409,
          body: { error: 'step_nodes_in_use', ...DELETION_USAGE },
        });
        expect(snapshotTables(harness)).toEqual(protectedState);
        expect(pushes).toEqual(protectedPushes);
      });
    },
    60000,
  );

  test(
    'mounted ' + label + ' preview runs the real settings refresh and rolls back late failure',
    async () => {
      await withSpaceDeletion(async ({ harness, pushes }) => {
        const before = snapshotTables(harness);
        const priorPushes = [...pushes];
        harness.sqlite.run(
          "CREATE TRIGGER suppress_space_preview_refresh BEFORE UPDATE OF revision ON work_package WHEN OLD.id='current-http-b' BEGIN SELECT RAISE(IGNORE); END",
        );
        try {
          expect(
            (await harness.call('manager', 'POST', previewPath, { dryRun: true })).status,
          ).toBe(500);
          expect(snapshotTables(harness)).toEqual(before);
          expect(pushes).toEqual(priorPushes);
        } finally {
          harness.sqlite.run('DROP TRIGGER suppress_space_preview_refresh');
        }
        expect(await harness.call('manager', 'POST', previewPath, { dryRun: true })).toEqual({
          status: 200,
          body: { wouldRefuse: null },
        });
        expect(snapshotTables(harness)).toEqual(before);
        expect(pushes).toEqual(priorPushes);
      });
    },
    60000,
  );
}

for (const path of [
  SPACE_PATH + '/delete-preview',
  SPACE_PATH + '/projects/' + SIBLING + '/remove-preview',
]) {
  test(
    'mounted preview isolates primary readers while settling ' + path,
    async () => {
      let primary: Connection | undefined;
      let reads: ReturnType<AccessDecisionRepository['packageTargetOf']>[] = [];
      let released = 0;
      let acquired = 0;
      let isRollbackBroken = false;
      let rollbackAttempts = 0;
      await withSpaceDeletion(
        async ({ harness, pushes }) => {
          const before = snapshotTables(harness);
          const priorPushes = [...pushes];
          for (const [isLate, isBroken] of [
            [false, false],
            [true, false],
            [false, true],
            [true, true],
          ] as const) {
            isRollbackBroken = isBroken;
            reads = [];
            const firstRelease = released;
            const firstAcquisition = acquired;
            const firstRollback = rollbackAttempts;
            if (isLate)
              harness.sqlite.run(
                "CREATE TRIGGER suppress_preview_late_touch BEFORE UPDATE OF revision ON work_package WHEN OLD.id='current-http-b' BEGIN SELECT RAISE(IGNORE); END",
              );
            try {
              const answer = await harness.call('manager', 'POST', path, { dryRun: true });
              if (isLate || isBroken) expect(answer.status).toBe(500);
              else expect(answer).toEqual({ status: 200, body: { wouldRefuse: null } });
              expect(reads).toHaveLength(1);
              expect((await reads[0])?.chain.spaceId).toBe(SPACE);
              expect(acquired).toBe(firstAcquisition + 1);
              expect(released).toBe(firstRelease + 1);
              expect(rollbackAttempts).toBe(firstRollback + 1);
              expect(snapshotTables(harness)).toEqual(before);
              expect(pushes).toEqual(priorPushes);
            } finally {
              if (isLate) harness.sqlite.run('DROP TRIGGER suppress_preview_late_touch');
            }
          }
          // An ordinary writer needs the native lock. This succeeds after the preview with failed rollback was discarded.
          expect(
            await harness.call('manager', 'PATCH', SPACE_PATH, { name: 'Lock released' }),
          ).toMatchObject({ status: 200 });
        },
        {
          openConnection(path) {
            primary = openConnection(path);
            return primary;
          },
          openSpacePreviewConnection(path) {
            const held = primary;
            if (held === undefined) throw new Error('Primary connection not installed');
            acquired++;
            const decisions = new AccessDecisionRepository(held.db);
            const connection = openConnection(path, {
              logQuery(query) {
                if (query.startsWith('update "project"'))
                  queueMicrotask(() =>
                    reads.push(
                      decisions.packageTargetOf(PACKAGE_STEP_SEED.siblingWorkPackageId, 'org-a'),
                    ),
                  );
                if (query === 'ROLLBACK') {
                  rollbackAttempts++;
                  if (isRollbackBroken) throw new Error('injected preview rollback failure');
                }
              },
            });
            return {
              db: connection.db,
              close() {
                connection.close();
                released++;
              },
            };
          },
        },
      );
    },
    60000,
  );
}

test('mounted preview with no isolated owner fails closed', async () => {
  await withSpaceDeletion(
    async ({ harness, pushes }) => {
      const before = snapshotTables(harness);
      const priorPushes = [...pushes];
      expect(
        (await harness.call('manager', 'POST', SPACE_PATH + '/delete-preview', { dryRun: true }))
          .status,
      ).toBe(500);
      expect(snapshotTables(harness)).toEqual(before);
      expect(pushes).toEqual(priorPushes);
      expect(await harness.call('manager', 'DELETE', SPACE_PATH)).toEqual({
        status: 204,
        body: null,
      });
    },
    { omitSpacePreview: true },
  );
}, 60000);

test('mounted Space preview rechecks a management grant revoked in its queued writer turn', async () => {
  const entered = Promise.withResolvers<undefined>();
  const queued = Promise.withResolvers<undefined>();
  const release = Promise.withResolvers<undefined>();
  let primary: Connection | undefined;
  let acquisitions = 0;
  await withSpaceDeletion(
    async ({ harness, pushes }) => {
      const connection = primary;
      if (connection === undefined) throw new Error('Primary connection not installed');
      const before = snapshotTables(harness);
      const priorPushes = [...pushes];
      const holding = harness.publicWrites().uow.run(async () => {
        entered.resolve(undefined);
        await release.promise;
        const revocation = connection.db.run(
          "DELETE FROM access_grant WHERE organization_id = 'org-a' AND role_id = 'org-admin' AND subject_id = (SELECT id FROM users WHERE username = 'manager')",
        );
        expect(revocation.changes).toBe(1);
        return { commit: true, value: undefined };
      });
      await entered.promise;
      const preview = harness.call('manager', 'POST', SPACE_PATH + '/delete-preview', {
        dryRun: true,
      });
      try {
        await Promise.race([
          queued.promise,
          preview.then(() => {
            throw new Error('Preview resolved before entering its writer queue');
          }),
        ]);
        expect(acquisitions).toBe(0);
      } finally {
        release.resolve(undefined);
        await holding;
      }
      const answer = await preview;
      expect(answer).toEqual(await harness.call('manager', 'DELETE', SPACE_PATH));
      expect(answer).toEqual({
        status: 403,
        body: { error: 'forbidden', permission: 'organization.manage_spaces' },
      });
      expect(acquisitions).toBe(1);
      expect(snapshotTables(harness).filter(({ name }) => name !== 'access_grant')).toEqual(
        before.filter(({ name }) => name !== 'access_grant'),
      );
      expect(pushes).toEqual(priorPushes);
    },
    {
      onSpacePreviewQueued() {
        queued.resolve(undefined);
      },
      openConnection(path) {
        primary = openConnection(path);
        return primary;
      },
      openSpacePreviewConnection(path) {
        acquisitions++;
        return openConnection(path);
      },
    },
  );
}, 60000);
