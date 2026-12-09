import { planDocumentFixture } from '@wbs/core/testing/plan-document-fixture';
import { afterEach, expect, test } from 'bun:test';

import { connectedTransferFixture, transferSnapshot } from '../testing/connected-transfer-fixture';
import { OrganizationHarness } from '../testing/organization-harness';
import { createFixturePackage } from '../testing/space-rollup';

let harness: OrganizationHarness;
afterEach(async () => {
  await harness.closeComposed();
});

async function openHarness(version = 3) {
  harness = OrganizationHarness.openComposedWith({});
  await harness.register('ada');
  harness.organization('org-a');
  harness.member('org-a', 'ada', 'member', ['project-contributor', 'org-viewer']);
  harness.grantPermissions('org-a', 'ada', [
    'organization.create_project',
    'organization.manage_directory',
  ]);
  harness.bind('ada', 'org-a');
  harness.activate();
  const id = await createFixturePackage(harness, 'ada', 'Compatibility');
  const parent = harness.sqlite
    .query<{ project_id: string }, [string]>('SELECT project_id FROM work_package WHERE id=?')
    .get(id);
  if (parent === null) throw new Error('fixture Project missing');
  harness.sqlite.run("UPDATE step_definition SET code=?,name='Build' WHERE code='fixture-dev'", [
    version < 3 ? 'build' : 'impl',
  ]);
  harness.sqlite.run(
    "UPDATE step_definition SET code='qa',default_allowance_bps=3000 WHERE code='fixture-qa'",
  );
  return parent.project_id;
}

function readAddress(workPackageId: string) {
  const stored = harness.sqlite
    .query<{ abbreviation: string; namespace: string }, [string]>(
      'SELECT abbreviation,namespace FROM work_package_abbreviation WHERE work_package_id=?',
    )
    .get(workPackageId);
  if (stored === null) throw new Error('work package abbreviation missing');
  return stored;
}

async function exportDocument(workPackageId: string) {
  const exported = await harness.call(
    'ada',
    'GET',
    `/api/work-packages/${workPackageId}/export?format=json`,
  );
  expect(exported.status).toBe(200);
  return exported.body as Record<string, unknown>;
}

test('twelve-step exports keep sortable spelling and imports derive fresh node identities', async () => {
  const parentId = await openHarness();
  const seed = planDocumentFixture();
  const qa = seed.steps.at(1);
  const row = seed.workItems.at(0);
  if (!qa || !row) throw new Error('portable fixture needs a row and two steps');
  row.frozenNumber = '010';
  for (let ordinal = 3; ordinal <= 12; ordinal++) {
    seed.steps.push({
      ...qa,
      id: 'step-' + String(ordinal),
      code: 'extra-' + String(ordinal),
      name: 'Extra ' + String(ordinal),
      position: ordinal * 10,
    });
  }

  async function importAndRead(body: unknown) {
    const response = await harness.call('ada', 'POST', '/api/work-packages/import', {
      projectId: parentId,
      defineMissing: true,
      document: body,
    });
    expect(response.status, JSON.stringify(response.body)).toBe(201);
    const { workPackageId } = response.body as { workPackageId: string };
    const identity = harness.sqlite
      .query<{ workItemId: string; stepId: string }, [string]>(
        "SELECT w.id AS workItemId, s.id AS stepId FROM work_item w JOIN step_definition s ON s.code='impl' WHERE w.work_package_id=? AND s.organization_id='org-a'",
      )
      .get(workPackageId);
    if (!identity) throw new Error('imported step missing');
    const exported = await exportDocument(workPackageId);
    const id = 'sn1.' + identity.workItemId + '.' + identity.stepId;
    expect(exported['stepNodes']).toHaveLength(12);
    const node = { ...identity, id, reference: '010.s01-impl' };
    expect(exported['stepNodes']).toContainEqual(node);
    const tree = await harness.call('ada', 'GET', `/api/work-packages/${workPackageId}/work-items`);
    expect(tree.status).toBe(200);
    expect(exported['stepNodes']).toEqual((tree.body as { stepNodes: unknown[] }).stepNodes);
    return { exported, identity };
  }
  const original = await importAndRead(seed);
  const copied = await importAndRead({
    ...original.exported,
    stepNodes: [{ ...original.identity, id: 'obsolete', reference: 'stale spelling' }],
  });
  expect(copied.identity.workItemId).not.toBe(original.identity.workItemId);
  expect(copied.identity.stepId).toBe(original.identity.stepId);
});

/** Proof: ignoring occupied abbreviations made this mounted import refuse with 409. */
// Proof: grouping exported links by type and work-item pair passed with the original fixture and reduced this export from three links to two.
test('outgoing-only downloaded v16 preserves parallel step links and allocates a new abbreviation', async () => {
  harness = OrganizationHarness.openComposedWith({});
  const { projectId, source, downstream } = await connectedTransferFixture(harness);
  harness.sqlite
    .query('DELETE FROM external_dependency WHERE successor_work_package_id=?')
    .run(source.workPackageId);
  const [firstStep, secondStep] = source.stepIds;
  for (const predecessorStep of [firstStep, secondStep]) {
    harness.sqlite
      .query(
        "INSERT INTO typed_dependency(id,work_package_id,predecessor_work_item_id,successor_work_item_id,predecessor_scope,successor_scope,predecessor_step_id,successor_step_id,type) VALUES (?,?,?,?,'node','node',?,?,'FS')",
      )
      .run(
        'local-finish-' + predecessorStep,
        source.workPackageId,
        source.leafId,
        source.tailId,
        predecessorStep,
        firstStep,
      );
  }
  const original = readAddress(source.workPackageId);
  const downloaded = await exportDocument(source.workPackageId);
  const outgoing: unknown = expect.arrayContaining([
    expect.objectContaining({ id: 'outgoing', workPackageId: downstream.workPackageId }),
  ]);
  expect(downloaded).toMatchObject({
    document: { version: 16 },
    workPackage: { id: source.workPackageId, abbreviation: original.abbreviation },
    connected: {
      relationships: outgoing,
    },
  });
  expect(downloaded['typedDependencies']).toHaveLength(3);
  const external = harness.sqlite.query('SELECT * FROM external_dependency ORDER BY id').all();
  const imported = await harness.call('ada', 'POST', '/api/work-packages/import', {
    projectId,
    document: downloaded,
  });
  expect(imported.status).toBe(201);
  const summary = imported.body as { workPackageId: string; rows: number };
  expect(summary.rows).toBe(3);
  expect(summary.workPackageId).not.toBe(source.workPackageId);
  expect(readAddress(source.workPackageId)).toEqual(original);
  expect(readAddress(summary.workPackageId).namespace).toBe('org:org-a');
  expect(readAddress(summary.workPackageId).abbreviation).not.toBe(original.abbreviation);
  expect(harness.sqlite.query('SELECT * FROM external_dependency ORDER BY id').all()).toEqual(
    external,
  );
  const reexported = await exportDocument(summary.workPackageId);
  expect(reexported).toMatchObject({ settings: { name: 'Source' } });
  expect(reexported['typedDependencies']).toHaveLength(3);
  const copiedLinks = harness.sqlite.query(
    `SELECT p.code AS predecessor_step, s.code AS successor_step,
              a.name AS predecessor_item, b.name AS successor_item,
              d.predecessor_scope, d.successor_scope, d.type
       FROM typed_dependency d
       JOIN work_item a ON a.id=d.predecessor_work_item_id AND a.work_package_id=d.work_package_id
       JOIN work_item b ON b.id=d.successor_work_item_id AND b.work_package_id=d.work_package_id
       JOIN step_definition p ON p.id=d.predecessor_step_id
       JOIN step_definition s ON s.id=d.successor_step_id
       WHERE d.work_package_id=? AND d.type='FS' ORDER BY p.code`,
  );
  const originalLinks = copiedLinks.all(source.workPackageId);
  expect(originalLinks).toHaveLength(2);
  expect(copiedLinks.all(summary.workPackageId)).toEqual(originalLinks);
  expect(
    harness.sqlite
      .query(
        `SELECT a.name AS predecessor_item, b.name AS successor_item FROM dependency d
         JOIN work_item a ON a.id=d.predecessor_id AND a.work_package_id=d.work_package_id
         JOIN work_item b ON b.id=d.successor_id AND b.work_package_id=d.work_package_id
         WHERE d.work_package_id=?`,
      )
      .all(summary.workPackageId),
  ).toEqual([{ predecessor_item: 'Source leaf', successor_item: 'Source tail' }]);
});

/** Proof: bypassing the version fence admitted the unsupported next version and misclassified its malformed variant. */
test.each([false, true])(
  'unsupported v17 (malformed content: %s) refuses exactly without writes',
  async (malformed) => {
    const projectId = await openHarness();
    const seeded = await harness.call('ada', 'POST', '/api/work-packages/import', {
      projectId,
      document: planDocumentFixture(),
    });
    expect(seeded.status).toBe(201);
    const summary = seeded.body as { workPackageId: string };
    const downloaded = (await exportDocument(summary.workPackageId)) as {
      document: { version: number };
      workItems: Record<string, unknown>[];
    };
    downloaded.document.version = 17;
    if (malformed) Reflect.set(downloaded.workItems[0] ?? {}, 'priority', 'invalid-future-value');
    const before = transferSnapshot(harness);
    const refused = await harness.call('ada', 'POST', '/api/work-packages/import', {
      projectId,
      document: downloaded,
    });
    expect(refused).toEqual({
      status: 400,
      body: { error: 'unsupported_version', path: 'document.version', detail: null },
    });
    expect(transferSnapshot(harness)).toEqual(before);
  },
);

/** Proof: forcing imported depReach to whole-item failed the anchor-slice stored assertion. */
test.each([1, 2, 3])(
  'legacy v%i retains reach through mounted import and re-export',
  async (version) => {
    const projectId = await openHarness(version);
    const downloaded = planDocumentFixture();
    downloaded.document.version = version;
    downloaded.settings.depReach = 'anchor-slice';
    if (version === 1)
      for (const step of downloaded.steps) Reflect.deleteProperty(step, 'allowancePercent');
    const imported = await harness.call('ada', 'POST', '/api/work-packages/import', {
      projectId,
      document: downloaded,
    });
    expect(imported.status).toBe(201);
    const summary = imported.body as { workPackageId: string };
    const stored = harness.sqlite
      .query<{ dep_reach: string }, [string]>('SELECT dep_reach FROM work_package WHERE id=?')
      .get(summary.workPackageId);
    expect(stored).toEqual({ dep_reach: 'anchor-slice' });
    expect(await exportDocument(summary.workPackageId)).toMatchObject({
      settings: { depReach: 'anchor-slice' },
    });
  },
);
