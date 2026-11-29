import { applyWorkPackageCommands, type PlanCommandWire, validateSchema } from '@wbs/contracts';
import { expect, test } from 'bun:test';

import {
  PACKAGE_STEP_SEED,
  type PackageStepFixture,
  withinPackageSteps,
} from '../testing/package-step-values-fixture';

const { workPackageId, siblingWorkPackageId, foreignWorkPackageId, stepId } = PACKAGE_STEP_SEED;
const commandsPath = `/api/work-packages/${workPackageId}/commands`;

function previewPath(workItemId: string, packageId: string = workPackageId) {
  return `/api/work-packages/${packageId}/work-items/${workItemId}/move-preview`;
}

function apply({ harness }: PackageStepFixture, ...commands: PlanCommandWire[]) {
  return harness.call('contributor', 'POST', commandsPath, { commands });
}

function snapshot({ harness: { sqlite }, pushes }: PackageStepFixture) {
  const tables = [
    'work_item',
    'work_package',
    'estimate',
    'step_parallel',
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

async function seed(fixture: PackageStepFixture) {
  const answer = await apply(
    fixture,
    { kind: 'createWorkItem', ref: 'moving', name: 'Moving', parentId: null, afterId: null },
    {
      kind: 'createWorkItem',
      ref: 'destination',
      name: 'Destination',
      parentId: null,
      afterId: null,
    },
  );
  expect(answer.status).toBe(200);
  const decoded = await validateSchema(applyWorkPackageCommands.responses[0].schema, answer.body);
  if (decoded.issues !== undefined) throw new Error('Invalid move setup response');
  const moving = decoded.value.results[0]?.id;
  const destination = decoded.value.results[1]?.id;
  if (moving === undefined || destination === undefined)
    throw new Error('Move setup is missing a created identity');
  return {
    moving,
    destination,
    move: {
      kind: 'moveWorkItem',
      workItemId: moving,
      parentId: destination,
      afterId: null,
    } as const,
  };
}

test('clean move preview rolls back placement, revisions, journal and events without publishing', async () => {
  await withinPackageSteps(async (fixture) => {
    const { moving, destination, move } = await seed(fixture);
    expect(
      await apply(fixture, { kind: 'setStatus', workItemId: destination, status: 'ready' }),
    ).toMatchObject({ status: 200 });
    const before = snapshot(fixture);
    const body = { dryRun: true, parentId: destination, afterId: null };
    expect(await fixture.harness.call('contributor', 'POST', previewPath(moving), body)).toEqual({
      status: 200,
      body: { wouldRefuse: null },
    });
    expect(snapshot(fixture)).toEqual(before);
    expect(await apply(fixture, move)).toMatchObject({ status: 200 });
    expect(
      fixture.harness.sqlite.query('SELECT parent_id FROM work_item WHERE id = ?').get(moving),
    ).toEqual({ parent_id: destination });
    expect(
      fixture.harness.sqlite.query('SELECT readiness FROM work_item WHERE id = ?').get(destination),
    ).toEqual({ readiness: null });
    expect(fixture.pushes.length).toBeGreaterThan(before.pushes.length);
  });
});

test('move preview lists protected destination estimates and apply rechecks after a clean preview', async () => {
  await withinPackageSteps(async (fixture) => {
    const { moving, destination, move } = await seed(fixture);
    const preview = () =>
      fixture.harness.call('contributor', 'POST', previewPath(moving), {
        dryRun: true,
        parentId: destination,
        afterId: null,
      });

    expect(await preview()).toEqual({ status: 200, body: { wouldRefuse: null } });
    expect(
      await apply(fixture, {
        kind: 'setEstimate',
        workItemId: destination,
        stepId,
        days: { optimistic: 1, realistic: 2, pessimistic: 3 },
      }),
    ).toMatchObject({ status: 200 });
    const before = snapshot(fixture);
    const pairs = [
      { id: destination, name: 'Destination', stepId, workPackageId, facts: ['estimate'] },
    ];
    expect(await apply(fixture, move)).toEqual({
      status: 409,
      body: { at: 0, kind: 'moveWorkItem', error: 'step_nodes_in_use', count: 1, pairs },
    });
    expect(await preview()).toEqual({
      status: 200,
      body: { wouldRefuse: 'step_nodes_in_use', count: 1, pairs },
    });
    expect(snapshot(fixture)).toEqual(before);
  });
});

test('move preview preserves permission, missing target, cycle and specialized conflict precedence', async () => {
  await withinPackageSteps(async (fixture) => {
    const { moving, destination, move } = await seed(fixture);
    const { harness } = fixture;
    harness.sqlite.run(
      'INSERT INTO step_parallel (work_item_id,step_id,max_parallel) VALUES (?,?,1)',
      [destination, stepId],
    );
    harness.grant(
      'org-a',
      'contributor',
      'package-contributor',
      'work_package',
      siblingWorkPackageId,
    );
    const before = snapshot(fixture);
    const body = { dryRun: true, parentId: destination, afterId: null };
    expect(await harness.call('viewer', 'POST', previewPath(moving), body)).toEqual({
      status: 403,
      body: { error: 'forbidden', permission: 'package.write' },
    });
    expect(
      await harness.call('contributor', 'POST', previewPath(moving, foreignWorkPackageId), body),
    ).toEqual({
      status: 404,
      body: { error: 'not_found' },
    });
    const missing = { status: 404, body: { error: 'not_found', at: 0, kind: 'moveWorkItem' } };
    expect(
      await harness.call('contributor', 'POST', previewPath(moving, siblingWorkPackageId), body),
    ).toEqual(missing);
    expect(
      await harness.call('contributor', 'POST', previewPath(moving), {
        ...body,
        parentId: 'missing',
      }),
    ).toEqual(missing);
    expect(
      await harness.call('contributor', 'POST', previewPath(moving), { ...body, parentId: moving }),
    ).toEqual({
      status: 409,
      body: { error: 'cycle', at: 0, kind: 'moveWorkItem' },
    });
    const sparseConflict = {
      status: 409,
      body: {
        error: 'referenced_by_step_parallel',
        at: 0,
        kind: 'moveWorkItem',
        nodes: [{ workItemId: destination, stepId }],
      },
    };
    expect(await apply(fixture, move)).toEqual(sparseConflict);
    expect(await harness.call('contributor', 'POST', previewPath(moving), body)).toEqual(
      sparseConflict,
    );
    for (const malformed of [
      { parentId: destination, afterId: null },
      { ...body, dryRun: false },
      { dryRun: true, afterId: null },
      { dryRun: true, parentId: destination },
    ]) {
      expect(await harness.call('contributor', 'POST', previewPath(moving), malformed)).toEqual({
        status: 400,
        body: { error: 'invalid_body' },
      });
    }
    expect(snapshot(fixture)).toEqual(before);
  });
});
