import { readFileSync } from 'node:fs';
import { dirname } from 'node:path';

import { openDatabase } from '@wbs/store-sqlite/db';
import { runMigrations } from '@wbs/store-sqlite/migrate';
import {
  applyHistoricalCatalogueFixture,
  seedHistoricalStepSurvivor,
} from '@wbs/store-sqlite/testing/historical-catalogue';
import { expect, test } from 'bun:test';

import { legacyStepFixtures, prepareArchive } from '../testing/legacy-step-replay-fixture';
import { OrganizationHarness } from '../testing/organization-harness';

const manifest = JSON.parse(
  readFileSync(new URL('legacy-assignment-history.json', legacyStepFixtures), 'utf8'),
) as {
  ledgerEntries: number;
  database: { file: string; sha256: string; gzipSha256: string };
  producer: { file: string; sha256: string };
  capture: {
    workPackageId: string;
    stepId: string;
    workItemId: string;
    organizationId: string;
    username: string;
    userId: string;
    commandId: string;
    firstPersonId: string;
    secondPersonId: string;
  };
};

const {
  workPackageId,
  stepId,
  workItemId,
  organizationId,
  username,
  userId,
  commandId,
  firstPersonId,
  secondPersonId,
} = manifest.capture;
const survivor = '00000000-0000-4000-8000-000000000001';
const route = '/api/work-packages/' + workPackageId;

function readHistory(db: ReturnType<typeof openDatabase>) {
  return {
    recipes: db
      .query<{ id: string; seq: number; payload: string; inverse: string }, []>(
        'SELECT id, seq, payload, inverse FROM command_journal ORDER BY seq',
      )
      .all(),
    planEvents: db.query('SELECT * FROM plan_event ORDER BY rowid').all(),
    broadcasts: db.query('SELECT * FROM event_log ORDER BY id').all(),
  };
}

function readRefusalState(app: OrganizationHarness) {
  const db = app.sqlite;
  return {
    ...readHistory(db),
    journal: db.query<{ id: string }, []>('SELECT * FROM command_journal ORDER BY seq').all(),
    leaf: db.query('SELECT * FROM work_item WHERE id = ?').get(workItemId),
    assignments: db
      .query('SELECT * FROM assignment WHERE work_item_id = ? ORDER BY rowid')
      .all(workItemId),
    sequencer: db.query('SELECT * FROM event_sequencer ORDER BY subscription').all(),
  };
}

function migrateArchive(path: string, merged: boolean): void {
  prepareArchive(path, manifest);
  const archived = openDatabase(path);
  const original = (() => {
    try {
      expect(archived.query('SELECT name FROM __drizzle_migrations').all()).toHaveLength(
        manifest.ledgerEntries,
      );
      return readHistory(archived);
    } finally {
      archived.close();
    }
  })();
  if (merged) seedHistoricalStepSurvivor(path, workPackageId, stepId, survivor);
  expect(applyHistoricalCatalogueFixture(path, dirname(path), {}).rows).toEqual(
    merged
      ? [
          {
            kind: 'shared_code_identical',
            organizationId,
            code: 'qa',
            survivorStepId: survivor,
            stepIds: [survivor, stepId],
          },
        ]
      : [],
  );
  runMigrations(path, new URL('../../drizzle', import.meta.url).pathname);
  const current = openDatabase(path);
  try {
    expect(readHistory(current)).toEqual(original);
  } finally {
    current.close();
  }
}

async function withArchive(merged: boolean, exercise: (app: OrganizationHarness) => Promise<void>) {
  const app = OrganizationHarness.openComposedWith({
    migrate: (path) => {
      migrateArchive(path, merged);
    },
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

function expectAssignment(app: OrganizationHarness, liveStepId: string, personId: string | null) {
  const facts = app.sqlite
    .query('SELECT step_id, person_id FROM assignment WHERE work_item_id = ?')
    .all(workItemId);
  expect(facts).toEqual(personId === null ? [] : [{ step_id: liveStepId, person_id: personId }]);
}

for (const merged of [false, true]) {
  const liveStepId = merged ? survivor : stepId;
  test(`replays two archived assignments through the ${merged ? 'merged' : 'unchanged'} Step`, async () => {
    await withArchive(merged, async (app) => {
      const original = readHistory(app.sqlite);
      expect(original.recipes.at(-1)).toMatchObject({ id: commandId });
      expectAssignment(app, liveStepId, secondPersonId);
      if (merged) {
        const beforeStale = readRefusalState(app);
        expect(
          await app.call(username, 'POST', `${route}/commands`, {
            commands: [{ kind: 'setAssignee', workItemId, stepId, personId: firstPersonId }],
          }),
        ).toMatchObject({ status: 404, body: { error: 'unknown_step' } });
        expect(readRefusalState(app)).toEqual(beforeStale);
        expect(
          app.sqlite.run(
            `DELETE FROM access_grant WHERE subject_id=? AND role_id IN
           (SELECT role_id FROM access_role_permission WHERE permission='package.write')`,
            [userId],
          ).changes,
        ).toBeGreaterThan(0);
        expect((await app.call(username, 'GET', route)).status).toBe(200);
        const beforeDenied = readRefusalState(app);
        expect(await app.call(username, 'POST', `${route}/undo`)).toMatchObject({
          status: 403,
          body: { error: 'forbidden', permission: 'package.write' },
        });
        expect(readRefusalState(app)).toEqual(beforeDenied);
        app.grant(organizationId, username, 'package-contributor', 'work_package', workPackageId);
      }
      for (const [direction, personId] of [
        ['undo', firstPersonId],
        ['undo', null],
        ['redo', firstPersonId],
        ['redo', secondPersonId],
      ] as const) {
        expect(await app.call(username, 'POST', `${route}/${direction}`)).toMatchObject({
          status: 200,
        });
        expectAssignment(app, liveStepId, personId);
      }
      const current = readHistory(app.sqlite);
      expect(current.recipes).toEqual(original.recipes);
      expect(current.planEvents.slice(0, original.planEvents.length)).toEqual(original.planEvents);
      expect(current.broadcasts.slice(0, original.broadcasts.length)).toEqual(original.broadcasts);
    });
  }, 60_000);

  test(`refuses archived assignment of a deleted person through the ${merged ? 'merged' : 'unchanged'} Step`, async () => {
    await withArchive(merged, async (app) => {
      expect(
        await app.call(username, 'POST', '/api/directory/commands', {
          commands: [{ kind: 'deletePerson', personId: firstPersonId }],
        }),
      ).toMatchObject({ status: 200 });
      const beforeReplay = readRefusalState(app);
      expect(await app.call(username, 'POST', `${route}/undo`)).toMatchObject({
        status: 404,
        body: { error: 'not_found' },
      });
      expectAssignment(app, liveStepId, secondPersonId);
      expect(readRefusalState(app)).toEqual(beforeReplay);
    });
  }, 60_000);
}

test('refuses redo when the merged Step remains in the package but no longer applies to the leaf', async () => {
  await withArchive(true, async (app) => {
    for (let index = 0; index < 2; index++)
      expect((await app.call(username, 'POST', route + '/undo')).status).toBe(200);
    expectAssignment(app, survivor, null);
    const binding = app.sqlite
      .query<{ id: string; scopeKind: string; scopeId: string }, [string, string]>(
        `SELECT id, scope_kind AS scopeKind, scope_id AS scopeId FROM step_binding
         WHERE step_id = ? AND scope_kind = 'project'
         AND scope_id = (SELECT project_id FROM work_package WHERE id = ?)`,
      )
      .get(survivor, workPackageId);
    if (binding === null) throw new Error('expected the captured Project Step binding');
    const pending = app.sqlite
      .query<{ id: string }, []>(
        "SELECT id FROM command_journal WHERE kind = 'assign' AND undone = 1 ORDER BY seq LIMIT 1",
      )
      .get();
    if (pending === null) throw new Error('expected the archived redo entry');

    const created = await app.call(username, 'POST', '/api/directory/commands', {
      commands: [{ kind: 'createWorkItemType', name: 'Other assignment type' }],
    });
    expect(created.status).toBe(200);
    const workItemTypeId = (created.body as { results: { id: string }[] }).results.at(0)?.id;
    if (workItemTypeId === undefined) throw new Error('expected the created work item type');
    const added = await app.call(username, 'POST', '/api/organization/step-bindings', {
      stepId: survivor,
      scopeKind: binding.scopeKind,
      scopeId: binding.scopeId,
      workItemTypeId,
      position: 101,
    });
    expect(added.status).toBe(201);
    expect(
      (
        await app.call(username, 'DELETE', '/api/organization/step-bindings/' + binding.id, {
          dryRun: false,
        })
      ).status,
    ).toBe(204);
    const before = readRefusalState(app);
    expect(
      await app.call(username, 'POST', route + '/commands', {
        commands: [{ kind: 'setAssignee', workItemId, stepId: survivor, personId: firstPersonId }],
      }),
    ).toMatchObject({ status: 422, body: { error: 'step_not_resolved' } });
    expect(readRefusalState(app)).toEqual(before);
    expect(await app.call(username, 'POST', route + '/redo')).toMatchObject({
      status: 409,
      body: { error: 'stale_undo', detail: 'that step no longer applies to this work item.' },
    });
    expectAssignment(app, survivor, null);
    expect(readRefusalState(app)).toEqual({
      ...before,
      recipes: before.recipes.filter(({ id }) => id !== pending.id),
      journal: before.journal.filter(({ id }) => id !== pending.id),
    });
  });
}, 60_000);
