import { createHash } from 'node:crypto';
import { readFileSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';

import { formatStepNodeId, parseStepNodeId } from '@wbs/domain';
import { openDatabase } from '@wbs/store-sqlite/db';
import { runMigrations } from '@wbs/store-sqlite/migrate';
import { applyHistoricalCatalogueFixture } from '@wbs/store-sqlite/testing/historical-catalogue';
import { expect, test } from 'bun:test';

import { OrganizationHarness } from '../testing/organization-harness';

const fixtures = new URL(
  '../../../../../libs/wbs/adapters/store-sqlite/src/testing/fixtures/',
  import.meta.url,
);
const manifest = JSON.parse(
  readFileSync(new URL('legacy-reconnect-history.json', fixtures), 'utf8'),
) as {
  ledgerEntries: number;
  database: { file: string; sha256: string; gzipSha256: string };
  producer: { file: string; sha256: string };
  capture: {
    workPackageId: string;
    stepId: string;
    workItemId: string;
    cursor: number;
    lastSequence: number;
    organizationId: string;
    username: string;
    userId: string;
  };
};
const {
  workPackageId,
  stepId: recordedStepId,
  workItemId,
  cursor,
  lastSequence,
  organizationId,
  username,
  userId,
} = manifest.capture;
const survivingStepId = '00000000-0000-4000-8000-000000000001';
const gatewaySecret = 'historical-reconnect-fixture';
const subscription = 'work-package:' + workPackageId;
const retiredSubscription = 'project:' + workPackageId;
const archivedEvents =
  'SELECT id, subscription, seq, hex(message) AS message, created_at FROM event_log ORDER BY id';
const archivedCursors = 'SELECT subscription, next_seq FROM event_sequencer ORDER BY subscription';

function seedSurvivor(path: string) {
  const db = openDatabase(path);
  try {
    expect(db.query('SELECT name FROM __drizzle_migrations').all()).toHaveLength(
      manifest.ledgerEntries,
    );
    const history = {
      events: db.query(archivedEvents).all(),
      cursors: db.query(archivedCursors).all(),
    };
    expect(history.events).toHaveLength(3);
    expect(history.cursors).toEqual([{ subscription, next_seq: 3 }]);
    db.transaction(() => {
      db.run(
        `INSERT INTO project(id, organization_id, name, created_at, created_by)
        SELECT 'merge-project', p.organization_id, 'Merge project', p.created_at, p.created_by
        FROM project p INNER JOIN work_package wp ON wp.project_id = p.id
        WHERE wp.id = ?`,
        [workPackageId],
      );
      db.run(
        `INSERT INTO work_package(id, project_id, name, created_at, created_by)
        SELECT 'merge-package', 'merge-project', 'Merge package', created_at, created_by
        FROM work_package WHERE id = ?`,
        [workPackageId],
      );
      db.run(
        `INSERT INTO work_package_organization(resource_id, organization_id)
        SELECT 'merge-package', organization_id
        FROM work_package_organization WHERE resource_id = ?`,
        [workPackageId],
      );
      const inserted = db.run(
        `
        INSERT INTO step(id, work_package_id, name, code, position, estimate_unit,
                         allowance_bps, allowance_revision, created_at, created_by)
        SELECT ?, 'merge-package', name, code, position, estimate_unit,
               allowance_bps, allowance_revision, created_at, created_by
        FROM step WHERE id = ?`,
        [survivingStepId, recordedStepId],
      );
      expect(inserted.changes).toBe(1);
      expect(db.query('PRAGMA foreign_key_check').all()).toEqual([]);
    })();
    return history;
  } finally {
    db.close();
  }
}

function migrateArchive(path: string): void {
  const digest = (bytes: Uint8Array) => createHash('sha256').update(bytes).digest('hex');
  const compressed = readFileSync(new URL(manifest.database.file, fixtures));
  expect(digest(compressed)).toBe(manifest.database.gzipSha256);
  const bytes = Bun.gunzipSync(compressed);
  expect(digest(bytes)).toBe(manifest.database.sha256);
  expect(digest(readFileSync(new URL(manifest.producer.file, fixtures)))).toBe(
    manifest.producer.sha256,
  );
  writeFileSync(path, bytes, { flag: 'wx', mode: 0o600 });
  const history = seedSurvivor(path);
  expect(applyHistoricalCatalogueFixture(path, dirname(path), {}).rows).toEqual([
    {
      kind: 'shared_code_identical',
      code: 'qa',
      organizationId,
      survivorStepId: survivingStepId,
      stepIds: [survivingStepId, recordedStepId],
    },
  ]);
  runMigrations(path, new URL('../../drizzle', import.meta.url).pathname);
  const db = openDatabase(path);
  try {
    expect(db.query(archivedEvents).all()).toEqual(history.events);
    expect(db.query(archivedCursors).all()).toEqual(history.cursors);
    expect(db.query('SELECT old_step_id, step_id FROM step_identity_history').all()).toEqual([
      { old_step_id: recordedStepId, step_id: survivingStepId },
    ]);
  } finally {
    db.close();
  }
}

async function withHistoricalReconnect(exercise: (app: OrganizationHarness) => Promise<void>) {
  const app = OrganizationHarness.openComposedWith({
    internalAuthSecret: gatewaySecret,
    migrate: migrateArchive,
  });
  try {
    await app.signIn(username);
    expect(app.userId(username)).toBe(userId);
    app.bind(username, organizationId);
    await exercise(app);
  } finally {
    await app.closeComposed();
  }
}

async function resume(app: OrganizationHarness, points: Record<string, number>) {
  const response = await app.request('/internal/resume', {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      'x-internal-auth': gatewaySecret,
      cookie: '__Host-wbs_access=' + app.token(username),
    },
    body: JSON.stringify({ resume_points: points, trace_id: 'historical-reconnect-fixture' }),
  });
  const body: unknown = response.status === 500 ? await response.text() : await response.json();
  return { status: response.status, body };
}

test('replays a merged Step on the canonical subscription without changing recorded history', async () => {
  await withHistoricalReconnect(async (app) => {
    const history = app.sqlite.query(archivedEvents).all();
    const cursors = app.sqlite.query(archivedCursors).all();
    const oldNodeId = formatStepNodeId({ workItemId, stepId: recordedStepId });
    const nodeId = formatStepNodeId({ workItemId, stepId: survivingStepId });
    const reply = await resume(app, { [subscription]: cursor, [retiredSubscription]: cursor });
    expect(reply).toMatchObject({
      status: 200,
      body: {
        [retiredSubscription]: { status: 'denied', reason: 'forbidden' },
        [subscription]: {
          status: 'replaying',
          events: [
            {
              seq: 1,
              message: {
                type: 'step_updated',
                step: { id: survivingStepId, workPackageId, allowancePercent: 45 },
              },
            },
            {
              seq: 2,
              message: {
                type: 'tree_replaced',
                workItems: [
                  {
                    id: workItemId,
                    name: 'keep opaque ' + recordedStepId,
                    estimates: {
                      [survivingStepId]: { optimistic: 2, realistic: 3, pessimistic: 4 },
                    },
                    nodeResources: { [survivingStepId]: { nodeId } },
                  },
                ],
              },
            },
          ],
        },
      },
    });
    const { events } = (
      reply.body as Record<
        string,
        {
          events: {
            message: {
              workItems?: {
                estimates: Record<string, unknown>;
                nodeResources: Record<string, { nodeId: string }>;
              }[];
            };
          }[];
        }
      >
    )[subscription];
    expect(events).toHaveLength(2);
    const leaf = events[1].message.workItems?.[0];
    if (!leaf) throw Error('Historical replay lacks the recorded leaf');
    expect(leaf.estimates).not.toHaveProperty(recordedStepId);
    expect(leaf.nodeResources).not.toHaveProperty(recordedStepId);
    expect(Object.values(leaf.nodeResources).map(({ nodeId }) => nodeId)).not.toContain(oldNodeId);
    expect(parseStepNodeId(leaf.nodeResources[survivingStepId].nodeId)).toEqual({
      ok: true,
      ref: { workItemId, stepId: survivingStepId },
    });
    expect(app.sqlite.query(archivedEvents).all()).toEqual(history);
    expect(app.sqlite.query(archivedCursors).all()).toEqual(cursors);
  });
}, 60_000);

test('continues the canonical sequence when a current write publishes the survivor', async () => {
  await withHistoricalReconnect(async (app) => {
    const history = app.sqlite.query(archivedEvents).all();
    const edit = await app.call(
      username,
      'PATCH',
      '/api/work-packages/' + workPackageId + '/steps/' + survivingStepId,
      { allowanceBps: 4700 },
    );
    expect(edit.status, JSON.stringify(edit)).toBe(200);
    expect(await resume(app, { [subscription]: lastSequence })).toMatchObject({
      status: 200,
      body: {
        [subscription]: {
          status: 'replaying',
          events: [
            {
              seq: 3,
              message: {
                type: 'step_updated',
                step: { id: survivingStepId, allowancePercent: 47 },
              },
            },
            { seq: 4, message: { type: 'tree_replaced' } },
          ],
        },
      },
    });
    expect(app.sqlite.query(archivedEvents).all().slice(0, history.length)).toEqual(history);
    expect(app.sqlite.query(archivedCursors).all()).toEqual([{ subscription, next_seq: 5 }]);
  });
}, 60_000);

test('reads alias evidence only for a nonempty admitted range', async () => {
  await withHistoricalReconnect(async (app) => {
    expect(
      app.sqlite.run('UPDATE step_identity_history SET merged_at=? WHERE old_step_id=?', [
        9007199254740992n,
        recordedStepId,
      ]).changes,
    ).toBe(1);
    const history = app.sqlite.query(archivedEvents).all();
    const cursors = app.sqlite.query(archivedCursors).all();
    expect(await resume(app, { [subscription]: lastSequence })).toEqual({
      status: 200,
      body: { [subscription]: { status: 'replaying', events: [] } },
    });
    expect(await resume(app, { [subscription]: lastSequence + 1 })).toEqual({
      status: 200,
      body: { [subscription]: { status: 'denied', reason: 'out_of_range' } },
    });
    const admitted = await resume(app, { [subscription]: cursor });

    expect(
      app.sqlite.run('DELETE FROM organization_membership WHERE organization_id=? AND user_id=?', [
        organizationId,
        userId,
      ]).changes,
    ).toBe(1);
    expect(await resume(app, { [subscription]: cursor })).toEqual({
      status: 200,
      body: { [subscription]: { status: 'denied', reason: 'forbidden' } },
    });
    expect(app.sqlite.query(archivedEvents).all()).toEqual(history);
    expect(app.sqlite.query(archivedCursors).all()).toEqual(cursors);
    expect(admitted).toEqual({ status: 500, body: 'Internal Server Error' });
  });
}, 60_000);

test.each([
  [
    'colliding estimate keys',
    'json_set(message, ?, json_extract(message, ?))',
    [
      '$.workItems[0].estimates."' + survivingStepId + '"',
      '$.workItems[0].estimates."' + recordedStepId + '"',
    ],
  ],
  [
    'an unsupported node address',
    'json_set(message, ?, ?)',
    [
      '$.workItems[0].nodeResources."' + recordedStepId + '".nodeId',
      'sn2.' + workItemId + '.' + recordedStepId,
    ],
  ],
] as const)(
  'refuses an admitted historical window with %s without writing history',
  async (_name, expression, bindings) => {
    await withHistoricalReconnect(async (app) => {
      expect(
        app.sqlite.run(
          'UPDATE event_log SET message=' + expression + ' WHERE subscription=? AND seq=?',
          [...bindings, subscription, lastSequence],
        ).changes,
      ).toBe(1);
      const events = app.sqlite.query(archivedEvents).all();
      const cursors = app.sqlite.query(archivedCursors).all();
      expect(await resume(app, { [subscription]: cursor })).toEqual({
        status: 500,
        body: 'Internal Server Error',
      });
      expect(app.sqlite.query(archivedEvents).all()).toEqual(events);
      expect(app.sqlite.query(archivedCursors).all()).toEqual(cursors);
    });
  },
  60_000,
);
