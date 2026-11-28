import { applyWorkPackageCommands, type PlanCommandWire, validateSchema } from '@wbs/contracts';
import { expect, test } from 'bun:test';

import {
  PACKAGE_STEP_SEED,
  type PackageStepFixture,
  withinPackageSteps,
} from '../testing/package-step-values-fixture';

const { workPackageId, siblingWorkPackageId, foreignWorkPackageId, stepId } = PACKAGE_STEP_SEED;
const commandsPath = `/api/work-packages/${workPackageId}/commands`;

function previewPath(leafId: string, packageId: string = workPackageId) {
  return `/api/work-packages/${packageId}/work-items/${leafId}/type-preview`;
}

function apply(fixture: PackageStepFixture, commands: readonly PlanCommandWire[]) {
  return fixture.harness.call('manager', 'POST', commandsPath, { commands });
}

function snapshot({ harness: { sqlite }, pushes }: PackageStepFixture) {
  return {
    rows: sqlite.query('SELECT * FROM work_item ORDER BY id').all(),
    types: sqlite
      .query('SELECT * FROM work_item_work_item_type ORDER BY work_item_id,type_id')
      .all(),
    definitions: sqlite.query('SELECT * FROM work_item_type ORDER BY id').all(),
    ownership: sqlite.query('SELECT * FROM work_item_type_organization ORDER BY resource_id').all(),
    workPackages: sqlite.query('SELECT * FROM work_package ORDER BY id').all(),
    projects: sqlite.query('SELECT * FROM project ORDER BY id').all(),
    estimates: sqlite.query('SELECT * FROM estimate ORDER BY work_item_id,step_id').all(),
    history: sqlite.query('SELECT * FROM command_journal ORDER BY seq').all(),
    events: sqlite.query('SELECT * FROM plan_event ORDER BY id').all(),
    pushes: [...pushes],
  };
}

async function seed(fixture: PackageStepFixture) {
  const { harness } = fixture;
  harness.grant('org-a', 'manager', 'org-admin');
  const answer = await apply(fixture, [
    { kind: 'createWorkItemType', ref: 'spike', name: 'Spike' },
    { kind: 'createWorkItemType', ref: 'story', name: 'Story' },
    { kind: 'createWorkItem', ref: 'leaf', name: 'Investigate', parentId: null, afterId: null },
    { kind: 'patchWorkItem', workItemRef: 'leaf', patch: { typeRefs: ['spike'] } },
  ]);
  expect(answer.status).toBe(200);
  const decoded = await validateSchema(applyWorkPackageCommands.responses[0].schema, answer.body);
  if (decoded.issues !== undefined) throw new Error('Invalid feature setup response');
  const spike = decoded.value.results[0]?.id;
  const story = decoded.value.results[1]?.id;
  const leaf = decoded.value.results[2]?.id;
  if (spike === undefined || story === undefined || leaf === undefined)
    throw new Error('Type change setup is missing a created identity');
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
      workItemTypeId: spike,
      position: 0,
    }),
  ).toMatchObject({ status: 201 });
  return { spike, story, leaf };
}

test('preview rolls back the candidate type, including a proposed new directory entry', async () => {
  await withinPackageSteps(async (fixture) => {
    const { leaf, story } = await seed(fixture);
    const before = snapshot(fixture);
    for (const choice of [{ typeId: story }, { typeId: null }, { typeName: 'Novel' }]) {
      expect(
        await fixture.harness.call('manager', 'POST', previewPath(leaf), { choice, dryRun: true }),
      ).toEqual({ status: 200, body: { wouldRefuse: null } });
      expect(snapshot(fixture)).toEqual(before);
    }
    expect(
      await apply(fixture, [
        { kind: 'createWorkItemType', ref: 'type', name: 'Novel' },
        { kind: 'patchWorkItem', workItemId: leaf, patch: { typeRefs: ['type'] } },
      ]),
    ).toMatchObject({ status: 200 });
    const after = snapshot(fixture);
    expect(after.types).not.toEqual(before.types);
    expect(after.definitions).not.toEqual(before.definitions);
    expect(after.history.length).toBeGreaterThan(before.history.length);
    expect(after.pushes.length).toBeGreaterThan(before.pushes.length);
  });
});

test('preview reports protected steps without writing and apply rechecks the current facts', async () => {
  await withinPackageSteps(async (fixture) => {
    const { leaf, story } = await seed(fixture);
    const preview = (choice: { typeId: string | null } | { typeName: string }) =>
      fixture.harness.call('manager', 'POST', previewPath(leaf), { choice, dryRun: true });
    expect(await preview({ typeId: story })).toEqual({ status: 200, body: { wouldRefuse: null } });
    expect(
      await apply(fixture, [
        {
          kind: 'setEstimate',
          workItemId: leaf,
          stepId,
          days: { optimistic: 1, realistic: 2, pessimistic: 3 },
        },
      ]),
    ).toMatchObject({ status: 200 });
    const before = snapshot(fixture);
    const pairs = [{ id: leaf, name: 'Investigate', stepId, workPackageId, facts: ['estimate'] }];
    for (const choice of [{ typeId: story }, { typeId: null }, { typeName: 'Novel' }]) {
      expect(await preview(choice)).toEqual({
        status: 200,
        body: { wouldRefuse: 'step_nodes_in_use', count: 1, pairs },
      });
      expect(snapshot(fixture)).toEqual(before);
    }
    expect(await preview({ typeName: ' Spike ' })).toEqual({
      status: 200,
      body: { wouldRefuse: null },
    });
    expect(snapshot(fixture)).toEqual(before);
    expect(
      await apply(fixture, [
        { kind: 'patchWorkItem', workItemId: leaf, patch: { typeIds: [story] } },
      ]),
    ).toEqual({
      status: 409,
      body: { at: 0, kind: 'patchWorkItem', error: 'step_nodes_in_use', count: 1, pairs },
    });
    expect(snapshot(fixture)).toEqual(before);
    expect(
      await apply(fixture, [{ kind: 'clearEstimate', workItemId: leaf, stepId }]),
    ).toMatchObject({
      status: 200,
    });
    expect(await preview({ typeId: story })).toEqual({ status: 200, body: { wouldRefuse: null } });
    expect(
      await apply(fixture, [
        { kind: 'patchWorkItem', workItemId: leaf, patch: { typeIds: [story] } },
      ]),
    ).toMatchObject({ status: 200 });
  });
});

test('preview requires the actual write permissions and obscures foreign or missing targets', async () => {
  await withinPackageSteps(async (fixture) => {
    const { leaf, story } = await seed(fixture);
    const { harness } = fixture;
    const before = snapshot(fixture);
    const body = { choice: { typeId: story }, dryRun: true };
    const blankCommand = await apply(fixture, [
      { kind: 'createWorkItemType', ref: 'type', name: ' ' },
      { kind: 'patchWorkItem', workItemId: leaf, patch: { typeRefs: ['type'] } },
    ]);
    expect(blankCommand).toEqual({
      status: 400,
      body: { at: 0, kind: 'createWorkItemType', error: 'name_required' },
    });
    expect(
      await harness.call('manager', 'POST', previewPath(leaf), {
        choice: { typeName: ' ' },
        dryRun: true,
      }),
    ).toEqual(blankCommand);
    expect(await harness.call('viewer', 'POST', previewPath(leaf), body)).toEqual({
      status: 403,
      body: { error: 'forbidden', permission: 'package.write' },
    });
    expect(await harness.call('contributor', 'POST', previewPath(leaf), body)).toEqual({
      status: 200,
      body: { wouldRefuse: null },
    });
    expect(
      await harness.call('contributor', 'POST', previewPath(leaf), {
        choice: { typeName: 'Novel' },
        dryRun: true,
      }),
    ).toEqual({
      status: 403,
      body: { error: 'forbidden', permission: 'organization.manage_directory' },
    });
    const missing = await harness.call('manager', 'POST', previewPath('missing'), body);
    expect(missing.status).toBe(404);
    expect(
      await harness.call('manager', 'POST', previewPath(leaf, siblingWorkPackageId), body),
    ).toEqual(missing);
    expect(
      await harness.call('manager', 'POST', previewPath(leaf, foreignWorkPackageId), body),
    ).toEqual({
      status: 404,
      body: { error: 'not_found' },
    });
    for (const malformed of [
      { choice: { typeId: story } },
      { choice: { typeId: story }, dryRun: false },
      { choice: { typeId: story, typeName: 'Both' }, dryRun: true },
      { dryRun: true },
    ]) {
      expect(await harness.call('manager', 'POST', previewPath(leaf), malformed)).toEqual({
        status: 400,
        body: { error: 'invalid_body' },
      });
    }
    expect(snapshot(fixture)).toEqual(before);
  });
});

test('preview applies the command calendar preflight', async () => {
  await withinPackageSteps(async (fixture) => {
    const { leaf, spike } = await seed(fixture);
    const { harness } = fixture;
    expect(
      await harness.call('manager', 'PATCH', `/api/work-packages/${workPackageId}`, {
        startDate: '2026-01-05',
      }),
    ).toMatchObject({ status: 200 });
    expect(
      await apply(fixture, [
        {
          kind: 'setEstimate',
          workItemId: leaf,
          stepId,
          days: { optimistic: 30_000_000, realistic: 30_000_000, pessimistic: 30_000_000 },
        },
      ]),
    ).toMatchObject({ status: 200 });
    // Simulate a stored, out-of-range schedule. The retained step itself poses no retype refusal.
    harness.sqlite.run(
      `INSERT INTO work_package_step(work_package_id,step_id,estimate_unit,allowance_bps,allowance_revision)
       VALUES (?,?,'workdays',100000,1)
       ON CONFLICT (work_package_id,step_id) DO UPDATE SET allowance_bps=100000`,
      [workPackageId, stepId],
    );
    const before = snapshot(fixture);
    const refused = {
      status: 422,
      body: { at: 0, kind: 'patchWorkItem', error: 'calendar_range' },
    };
    expect(
      await apply(fixture, [
        { kind: 'patchWorkItem', workItemId: leaf, patch: { typeIds: [spike] } },
      ]),
    ).toEqual(refused);
    expect(
      await harness.call('manager', 'POST', previewPath(leaf), {
        choice: { typeId: spike },
        dryRun: true,
      }),
    ).toEqual(refused);
    expect(snapshot(fixture)).toEqual(before);
  });
});
