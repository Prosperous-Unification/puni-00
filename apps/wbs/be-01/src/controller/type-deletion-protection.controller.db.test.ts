import { applyWorkPackageCommands, type PlanCommandWire, validateSchema } from '@wbs/contracts';
import { expect, test } from 'bun:test';

import {
  PACKAGE_STEP_SEED,
  type PackageStepFixture,
  withinPackageSteps,
} from '../testing/package-step-values-fixture';

const { workPackageId, stepId } = PACKAGE_STEP_SEED;
const commandsPath = `/api/work-packages/${workPackageId}/commands`;
const directoryPath = '/api/directory/commands';

function apply({ harness }: PackageStepFixture, ...commands: PlanCommandWire[]) {
  return harness.call('manager', 'POST', commandsPath, { commands });
}

function remove({ harness }: PackageStepFixture, typeId: string, cascade: boolean) {
  return harness.call('manager', 'POST', directoryPath, {
    commands: [{ kind: 'deleteWorkItemType', typeId, cascade }],
  });
}

function preview(
  { harness }: PackageStepFixture,
  typeId: string,
  body: unknown,
  actor = 'manager',
) {
  return harness.call(actor, 'POST', `/api/work-item-types/${typeId}/delete-preview`, body);
}

async function expectFailure(pending: Promise<unknown>, diagnostic: string) {
  const failure: unknown = await pending.then(
    () => null,
    (cause: unknown) => cause,
  );
  expect(failure).toBeInstanceOf(Error);
  if (!(failure instanceof Error)) throw new Error('Expected storage rejection');
  expect(failure.message).toContain(diagnostic);
}

async function seed(fixture: PackageStepFixture) {
  const { harness } = fixture;
  harness.grant('org-a', 'manager', 'org-admin');
  const answer = await apply(
    fixture,
    { kind: 'createWorkItemType', ref: 'type', name: 'Spike' },
    { kind: 'createWorkItem', ref: 'leaf', name: 'Investigate', parentId: null, afterId: null },
    { kind: 'patchWorkItem', workItemRef: 'leaf', patch: { typeRefs: ['type'] } },
  );
  expect(answer.status).toBe(200);
  const decoded = await validateSchema(applyWorkPackageCommands.responses[0].schema, answer.body);
  if (decoded.issues !== undefined) throw new Error('Invalid type deletion setup response');
  const typeId = decoded.value.results[0]?.id;
  const leaf = decoded.value.results[1]?.id;
  if (typeId === undefined || leaf === undefined)
    throw new Error('Type deletion setup is missing a created identity');
  expect(
    await harness.call(
      'manager',
      'DELETE',
      '/api/organization/step-bindings/' + stepId + ':binding',
      { dryRun: false },
    ),
  ).toEqual({ status: 204, body: null });
  expect(
    await harness.call('manager', 'POST', '/api/organization/step-bindings', {
      stepId,
      scopeKind: 'organization',
      scopeId: 'org-a',
      workItemTypeId: typeId,
      position: 10,
    }),
  ).toMatchObject({ status: 201 });
  return { typeId, leaf };
}

function snapshot({ harness: { sqlite }, pushes }: PackageStepFixture) {
  const tables = [
    'work_item_type',
    'work_item_type_organization',
    'work_item_work_item_type',
    'step_definition',
    'step_binding',
    'work_package_step',
    'work_item',
    'work_package',
    'project',
    'estimate',
    'claim',
    'command_journal',
    'plan_event',
    'event_log',
    'event_sequencer',
  ];
  return {
    rows: tables.map((table) => sqlite.query(`SELECT * FROM ${table} ORDER BY rowid`).all()),
    pushes: [...pushes],
  };
}

test('clean type deletion preview rolls back the used type, bindings, revisions, history and publication', async () => {
  await withinPackageSteps(async (fixture) => {
    const { typeId } = await seed(fixture);
    const before = snapshot(fixture);
    const body = { dryRun: true, cascade: true };
    expect(await preview(fixture, typeId, body)).toEqual({
      status: 200,
      body: { wouldRefuse: null },
    });
    expect(snapshot(fixture)).toEqual(before);
    expect(await remove(fixture, typeId, true)).toMatchObject({ status: 200 });
    expect(
      fixture.harness.sqlite.query('SELECT id FROM work_item_type WHERE id = ?').get(typeId),
    ).toBeNull();
    expect(fixture.pushes).toHaveLength(before.pushes.length + 2);
  });
});

test('type deletion preview preserves confirmation and protected pairs and apply rechecks after a clean preview', async () => {
  await withinPackageSteps(async (fixture) => {
    const { leaf, typeId } = await seed(fixture);
    const body = { dryRun: true, cascade: true };
    const before = snapshot(fixture);
    const confirmation = await remove(fixture, typeId, false);
    expect(confirmation).toMatchObject({ status: 409, body: { error: 'in_use' } });
    expect(await preview(fixture, typeId, { ...body, cascade: false })).toEqual(confirmation);
    expect(await preview(fixture, typeId, body)).toEqual({
      status: 200,
      body: { wouldRefuse: null },
    });
    expect(snapshot(fixture)).toEqual(before);

    expect(
      await apply(fixture, {
        kind: 'setEstimate',
        workItemId: leaf,
        stepId,
        days: { optimistic: 1, realistic: 2, pessimistic: 3 },
      }),
    ).toMatchObject({ status: 200 });
    const protectedBefore = snapshot(fixture);
    const usage = {
      count: 1,
      pairs: [{ id: leaf, name: 'Investigate', stepId, workPackageId, facts: ['estimate'] }],
    };
    expect(await preview(fixture, typeId, body)).toEqual({
      status: 200,
      body: { wouldRefuse: 'step_nodes_in_use', ...usage },
    });
    expect(await remove(fixture, typeId, true)).toEqual({
      status: 409,
      body: { at: 0, kind: 'deleteWorkItemType', error: 'step_nodes_in_use', ...usage },
    });
    expect(await preview(fixture, typeId, { ...body, cascade: false })).toEqual(confirmation);
    expect(snapshot(fixture)).toEqual(protectedBefore);
  });
});

test('type deletion preview requires write authority, obscures foreign types and validates literal dryRun and cascade', async () => {
  await withinPackageSteps(async (fixture) => {
    const { typeId } = await seed(fixture);
    const { harness } = fixture;
    const foreign = 'foreign-type-preview';
    harness.sqlite.run('INSERT INTO work_item_type(id,name) VALUES(?,?)', [foreign, foreign]);
    harness.sqlite.run(
      "INSERT INTO work_item_type_organization(resource_id,organization_id,name) VALUES(?,'org-b',?)",
      [foreign, foreign],
    );
    const before = snapshot(fixture);
    const body = { dryRun: true, cascade: true };
    expect(await preview(fixture, typeId, body, 'viewer')).toEqual({
      status: 403,
      body: { error: 'forbidden', permission: 'organization.manage_directory' },
    });
    const missing = await remove(fixture, 'missing-type-preview', true);
    expect(missing).toMatchObject({ status: 404, body: { error: 'not_found' } });
    for (const id of [foreign, 'missing-type-preview'])
      expect(await preview(fixture, id, body)).toEqual(missing);
    for (const malformed of [
      undefined,
      { cascade: true },
      { dryRun: false, cascade: true },
      { dryRun: true },
      { dryRun: true, cascade: 'true' },
      { dryRun: true, cascade: true, typeId: foreign },
    ])
      expect(await preview(fixture, typeId, malformed)).toEqual({
        status: 400,
        body: { error: 'invalid_body' },
      });
    expect(snapshot(fixture)).toEqual(before);
  });
});

test('type deletion refuses when a retained estimate would lose its Step', async () => {
  await withinPackageSteps(async (fixture) => {
    const { leaf, typeId } = await seed(fixture);
    expect(
      await apply(fixture, {
        kind: 'setEstimate',
        workItemId: leaf,
        stepId,
        days: { optimistic: 1, realistic: 2, pessimistic: 3 },
      }),
    ).toMatchObject({ status: 200 });
    const before = snapshot(fixture);
    expect(await remove(fixture, typeId, false)).toMatchObject({
      status: 409,
      body: { at: 0, kind: 'deleteWorkItemType', error: 'in_use' },
    });
    expect(await remove(fixture, typeId, true)).toEqual({
      status: 409,
      body: {
        at: 0,
        kind: 'deleteWorkItemType',
        error: 'step_nodes_in_use',
        count: 1,
        pairs: [{ id: leaf, name: 'Investigate', stepId, workPackageId, facts: ['estimate'] }],
      },
    });
    expect(snapshot(fixture)).toEqual(before);
  });
});

for (const selection of ['used', 'unused'] as const) {
  test(`type deletion releases bindings and retains definitions and package values for a clean ${selection} type`, async () => {
    await withinPackageSteps(async (fixture) => {
      const { leaf, typeId } = await seed(fixture);
      const { sqlite } = fixture.harness;
      if (selection === 'unused')
        expect(
          await apply(fixture, { kind: 'patchWorkItem', workItemId: leaf, patch: { typeIds: [] } }),
        ).toMatchObject({ status: 200 });
      const keep = (table: string) => sqlite.query(`SELECT * FROM ${table} ORDER BY rowid`).all();
      const definitions = keep('step_definition');
      const values = keep('work_package_step');
      const journal = keep('command_journal');
      const bindings = sqlite
        .query('SELECT * FROM step_binding WHERE work_item_type_id IS NOT ? ORDER BY id')
        .all(typeId);
      const revision = (table: string, id: string) => {
        const found = sqlite
          .query<{ revision: number }, [string]>(`SELECT revision FROM ${table} WHERE id = ?`)
          .get(id);
        if (found === null) throw new Error('Missing revision fixture for ' + id);
        return found.revision;
      };
      const foreign = PACKAGE_STEP_SEED.foreignWorkPackageId;
      const local = [workPackageId, PACKAGE_STEP_SEED.siblingWorkPackageId];
      const projectIds = ['current-http-project-a', 'current-http-project-b'];
      const before = local.map((id) => revision('work_package', id));
      const projects = projectIds.map((id) => revision('project', id));
      const foreignBefore = revision('work_package', foreign);
      const leafBefore = revision('work_item', leaf);
      const pushes = fixture.pushes.length;
      expect(await remove(fixture, typeId, selection === 'used')).toMatchObject({ status: 200 });
      expect(sqlite.query('SELECT id FROM work_item_type WHERE id = ?').get(typeId)).toBeNull();
      expect(
        sqlite
          .query('SELECT resource_id FROM work_item_type_organization WHERE resource_id = ?')
          .get(typeId),
      ).toBeNull();
      expect(
        sqlite.query('SELECT type_id FROM work_item_work_item_type WHERE type_id = ?').all(typeId),
      ).toEqual([]);
      expect(sqlite.query('SELECT * FROM step_binding ORDER BY id').all()).toEqual(bindings);
      expect(keep('step_definition')).toEqual(definitions);
      expect(keep('work_package_step')).toEqual(values);
      expect(keep('command_journal')).toEqual(journal);
      expect(revision('work_item', leaf)).toBe(leafBefore + (selection === 'used' ? 1 : 0));
      expect(local.map((id) => revision('work_package', id))).toEqual(
        before.map((each) => each + 1),
      );
      expect(projectIds.map((id) => revision('project', id))).toEqual(
        projects.map((each) => each + 1),
      );
      expect(revision('work_package', foreign)).toBe(foreignBefore);
      expect(fixture.pushes).toHaveLength(pushes + 2);
      expect(sqlite.query('PRAGMA foreign_key_check').all()).toEqual([]);
    });
  });
}

test('type deletion keeps a protected estimate when its Step still resolves after removing the type', async () => {
  await withinPackageSteps(async (fixture) => {
    const { leaf, typeId } = await seed(fixture);
    const { harness } = fixture;
    expect(
      await harness.call('manager', 'POST', '/api/organization/step-bindings', {
        stepId,
        scopeKind: 'project',
        scopeId: 'current-http-project-a',
        workItemTypeId: null,
        position: 10,
      }),
    ).toMatchObject({ status: 201 });
    expect(
      await apply(fixture, {
        kind: 'setEstimate',
        workItemId: leaf,
        stepId,
        days: { optimistic: 1, realistic: 2, pessimistic: 3 },
      }),
    ).toMatchObject({ status: 200 });
    const before = harness.sqlite.query('SELECT * FROM estimate').all();
    expect(await remove(fixture, typeId, true)).toMatchObject({ status: 200 });
    expect(harness.sqlite.query('SELECT * FROM estimate').all()).toEqual(before);
    expect(
      await harness.call('manager', 'GET', `/api/work-packages/${workPackageId}`),
    ).toMatchObject({
      status: 200,
      body: { steps: [{ id: stepId }] },
    });
  });
});

test('type deletion requires authority on the stored binding scope before returning protected pairs', async () => {
  await withinPackageSteps(async (fixture) => {
    const { leaf, typeId } = await seed(fixture);
    const { harness } = fixture;
    harness.grantPermissions('org-a', 'viewer', ['organization.manage_directory']);
    expect(
      await apply(fixture, {
        kind: 'setEstimate',
        workItemId: leaf,
        stepId,
        days: { optimistic: 1, realistic: 2, pessimistic: 3 },
      }),
    ).toMatchObject({ status: 200 });
    const before = snapshot(fixture);
    const refused = {
      status: 403,
      body: {
        at: 0,
        kind: 'deleteWorkItemType',
        error: 'forbidden',
        permission: 'organization.manage_settings',
      },
    };
    expect(
      await harness.call('viewer', 'POST', directoryPath, {
        commands: [{ kind: 'deleteWorkItemType', typeId, cascade: true }],
      }),
    ).toEqual(refused);
    expect(await preview(fixture, typeId, { dryRun: true, cascade: true }, 'viewer')).toEqual(
      refused,
    );
    expect(snapshot(fixture)).toEqual(before);
  });
});

test('both directory owners authorize every project binding even for an unused type', async () => {
  await withinPackageSteps(async (fixture) => {
    const { leaf, typeId } = await seed(fixture);
    const { harness, stamp } = fixture;
    const projects = ['current-http-project-a', 'current-http-project-b'];
    const existing = harness.sqlite
      .query<{ id: string }, [string]>('SELECT id FROM step_binding WHERE work_item_type_id=?')
      .get(typeId);
    if (existing === null) throw new Error('Expected actual organization binding');
    expect(
      await harness.call('manager', 'DELETE', '/api/organization/step-bindings/' + existing.id, {
        dryRun: false,
      }),
    ).toEqual({ status: 204, body: null });
    expect(
      await apply(fixture, { kind: 'patchWorkItem', workItemId: leaf, patch: { typeIds: [] } }),
    ).toMatchObject({ status: 200 });
    await harness.publicWrites().uow.run(async ({ stores }) => {
      for (const projectId of projects) {
        expect(
          await stores.stepCatalogue.bindStep(
            'org-a',
            {
              bindingId: projectId + ':typed',
              stepId,
              scopeKind: 'project',
              scopeId: projectId,
              workItemTypeId: typeId,
              position: 10,
            },
            stamp,
          ),
        ).toMatchObject({ ok: true });
      }
      return { commit: true, value: undefined };
    });
    harness.grantPermissions('org-a', 'viewer', ['organization.manage_directory']);
    harness.grant('org-a', 'viewer', 'project-manager', 'project', 'current-http-project-a');
    harness.grant('org-a', 'viewer', 'project-viewer', 'project', 'current-http-project-b');
    const actorId = harness.userId('viewer');
    const before = snapshot(fixture);
    const scoped = {
      kind: 'scoped' as const,
      principal: { id: actorId },
      scope: { organizationId: 'org-a', userId: actorId, role: 'member' as const, cap: null },
    };
    expect(
      await harness
        .publicDirectoryService()
        .removeWithin('workItemTypes', typeId, actorId, false, scoped),
    ).toEqual({ ok: false, reason: 'forbidden', permission: 'project.manage_settings' });
    const refused = {
      status: 403,
      body: {
        at: 0,
        kind: 'deleteWorkItemType',
        error: 'forbidden',
        permission: 'project.manage_settings',
      },
    };
    expect(
      await harness.call('viewer', 'POST', directoryPath, {
        commands: [{ kind: 'deleteWorkItemType', typeId, cascade: false }],
      }),
    ).toEqual(refused);
    const body = { dryRun: true, cascade: false };
    expect(await preview(fixture, typeId, body, 'viewer')).toEqual(refused);
    expect(snapshot(fixture)).toEqual(before);
    harness.grant('org-a', 'viewer', 'project-manager', 'project', 'current-http-project-b');
    expect(await preview(fixture, typeId, body, 'viewer')).toEqual({
      status: 200,
      body: { wouldRefuse: null },
    });
    expect(
      await harness.call('viewer', 'POST', directoryPath, {
        commands: [{ kind: 'deleteWorkItemType', typeId, cascade: false }],
      }),
    ).toMatchObject({ status: 200 });
  });
});

for (const [table, diagnostic] of [
  ['step_binding', 'catalogue work item type bindings did not delete'],
  ['work_item_type', 'work item type did not delete'],
] as const) {
  test(`type deletion rolls back if SQLite suppresses the ${table} deletion`, async () => {
    await withinPackageSteps(async (fixture) => {
      const { typeId } = await seed(fixture);
      const { harness, stamp } = fixture;
      harness.sqlite.run(
        `CREATE TRIGGER block_type_delete BEFORE DELETE ON ${table} BEGIN SELECT RAISE(IGNORE); END`,
      );
      const before = snapshot(fixture);
      await harness.publicWrites().uow.run(async ({ stores }) => {
        await expectFailure(stores.directory.removeWorkItemType(typeId, true, stamp), diagnostic);
        expect(snapshot(fixture)).toEqual(before);
        return { commit: true, value: undefined };
      });
      expect(snapshot(fixture)).toEqual(before);
      expect(await preview(fixture, typeId, { dryRun: true, cascade: true })).toMatchObject({
        status: 500,
      });
      expect(snapshot(fixture)).toEqual(before);
      harness.sqlite.run('DROP TRIGGER block_type_delete');
      expect(await remove(fixture, typeId, true)).toMatchObject({ status: 200 });
    });
  });
}

test('raw SQLite type deletion refuses a corrupted foreign label before changing data', async () => {
  await withinPackageSteps(async (fixture) => {
    const { leaf } = await seed(fixture);
    const { harness, stamp } = fixture;
    const typeId = 'foreign-type-corruption-fixture';
    harness.sqlite.run('INSERT INTO work_item_type(id,name) VALUES(?,?)', [typeId, typeId]);
    harness.sqlite.run(
      "INSERT INTO work_item_type_organization(resource_id,organization_id,name) VALUES(?,'org-b',?)",
      [typeId, typeId],
    );
    harness.sqlite.run('INSERT INTO work_item_work_item_type(work_item_id,type_id) VALUES(?,?)', [
      leaf,
      typeId,
    ]);
    const before = snapshot(fixture);
    for (const cascade of [false, true])
      await expectFailure(
        harness.publicWrites().uow.run(async ({ stores }) => ({
          commit: true,
          value: await stores.directory.removeWorkItemType(typeId, cascade, stamp),
        })),
        'catalogue work item type is carried by a foreign work package',
      );
    expect(snapshot(fixture)).toEqual(before);
  });
});

test('raw SQLite type deletion refuses a corrupted foreign binding', async () => {
  await withinPackageSteps(async (fixture) => {
    const { typeId } = await seed(fixture);
    const { harness, stamp } = fixture;
    harness.sqlite.run('DROP TRIGGER step_binding_scope_insert');
    harness.sqlite.run(
      "INSERT INTO step_binding(id,organization_id,scope_kind,scope_id,step_id,work_item_type_id,position,origin) VALUES('foreign-binding','org-b','organization','org-b',?,?,20,'authored')",
      [PACKAGE_STEP_SEED.foreignStepId, typeId],
    );
    const before = snapshot(fixture);
    await expectFailure(
      harness.publicWrites().uow.run(async ({ stores }) => ({
        commit: true,
        value: await stores.directory.removeWorkItemType(typeId, true, stamp),
      })),
      'catalogue work item type bindings are foreign',
    );
    expect(snapshot(fixture)).toEqual(before);
  });
});

test('raw SQLite rejects a typed binding whose type has no organization mapping', async () => {
  await withinPackageSteps(async (fixture) => {
    const { harness, stamp } = fixture;
    const typeId = 'unowned-type-corruption-fixture';
    harness.sqlite.run('INSERT INTO work_item_type(id,name) VALUES(?,?)', [typeId, typeId]);
    harness.sqlite.run('DROP TRIGGER step_binding_scope_insert');
    harness.sqlite.run(
      "INSERT INTO step_binding(id,organization_id,scope_kind,scope_id,step_id,work_item_type_id,position,origin) VALUES('unowned-type-binding','org-a','organization','org-a',?,?,20,'authored')",
      [stepId, typeId],
    );
    const before = snapshot(fixture);
    await expectFailure(
      harness.publicWrites().uow.run(async ({ stores }) => ({
        commit: true,
        value: await stores.directory.removeWorkItemType(typeId, false, stamp),
      })),
      'catalogue binding has an unowned work item type',
    );
    expect(snapshot(fixture)).toEqual(before);
  });
});

/** Lets unrelated work commit even when a faulty removal incorrectly returns success. */
async function expectCaughtRollback(
  fixture: PackageStepFixture,
  typeId: string,
  diagnostic: string,
) {
  const { harness, stamp } = fixture;
  const before = snapshot(fixture);
  const failure: unknown = await harness.publicWrites().uow.run(async ({ stores }) => {
    const caught: unknown = await stores.directory.removeWorkItemType(typeId, true, stamp).then(
      () => null,
      (cause: unknown) => cause,
    );
    await stores.directory.addTag({ id: 'unrelated-write', name: 'Unrelated write' }, stamp);
    return { commit: true, value: caught };
  });
  expect(harness.sqlite.query("SELECT id FROM tag WHERE id='unrelated-write'").get()).toEqual({
    id: 'unrelated-write',
  });
  expect(snapshot(fixture)).toEqual(before);
  expect(failure).toBeInstanceOf(Error);
  if (!(failure instanceof Error)) throw new Error('Expected native type deletion rejection');
  expect(failure.message).toContain(diagnostic);
}

test('SQLite rolls back a suppressed legacy type deletion while the outer writer commits', async () => {
  await withinPackageSteps(async (fixture) => {
    const { leaf } = await seed(fixture);
    const { harness } = fixture;
    expect(
      await apply(fixture, { kind: 'patchWorkItem', workItemId: leaf, patch: { typeIds: [] } }),
    ).toMatchObject({ status: 200 });
    const typeId = 'legacy-unowned-type';
    harness.sqlite.run('INSERT INTO work_item_type(id,name) VALUES(?,?)', [typeId, typeId]);
    harness.sqlite.run('INSERT INTO work_item_work_item_type(work_item_id,type_id) VALUES(?,?)', [
      leaf,
      typeId,
    ]);
    harness.sqlite.run(
      "CREATE TRIGGER block_legacy_delete BEFORE DELETE ON work_item_type WHEN OLD.id='legacy-unowned-type' BEGIN SELECT RAISE(IGNORE); END",
    );
    await expectCaughtRollback(fixture, typeId, 'work item type did not delete');
  });
});

test('SQLite rolls back type deletion when a labelled work item revision cannot advance', async () => {
  await withinPackageSteps(async (fixture) => {
    const { typeId } = await seed(fixture);
    fixture.harness.sqlite.run(
      'CREATE TRIGGER block_type_revision BEFORE UPDATE OF revision ON work_item BEGIN SELECT RAISE(IGNORE); END',
    );
    await expectCaughtRollback(fixture, typeId, 'work item type label revision did not advance');
  });
});
