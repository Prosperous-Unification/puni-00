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
  readFileSync(new URL('legacy-attempt-history.json', legacyStepFixtures), 'utf8'),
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
    commandIds: string[];
    executorPersonId: string;
  };
};

type Archive = Pick<typeof manifest, 'ledgerEntries' | 'database' | 'producer'>;
const parentArchive = JSON.parse(
  readFileSync(new URL('legacy-attempt-parent.json', legacyStepFixtures), 'utf8'),
) as Archive & {
  capture: { childId: string; ownerRevision: number; redoId: string };
};

const {
  workPackageId,
  stepId,
  workItemId,
  organizationId,
  username,
  userId,
  commandIds,
  executorPersonId,
} = manifest.capture;
const survivor = '00000000-0000-4000-8000-000000000001';
const route = '/api/work-packages/' + workPackageId;

interface Attempt {
  workItemId: string;
  stepId: string;
  attemptNumber: number;
  startedAt: number;
  endedAt: number | null;
  executorPersonId: string | null;
  reference: string | null;
  note: string | null;
  outcome: string | null;
}

function readHistory(db: ReturnType<typeof openDatabase>) {
  return {
    recipes: db
      .query<{ id: string; seq: number; payload: string; inverse: string }, []>(
        'SELECT id,seq,payload,inverse FROM command_journal ORDER BY seq',
      )
      .all(),
    planEvents: db.query('SELECT * FROM plan_event ORDER BY rowid').all(),
    broadcasts: db.query('SELECT * FROM event_log ORDER BY id').all(),
  };
}

function readAttempts(app: OrganizationHarness) {
  return app.sqlite
    .query<Attempt, [string]>(
      `SELECT work_item_id AS workItemId, step_id AS stepId, attempt_number AS attemptNumber,
      started_at AS startedAt, ended_at AS endedAt, executor_person_id AS executorPersonId,
      reference, note, outcome
      FROM step_node_attempt WHERE work_item_id=? ORDER BY attempt_number`,
    )
    .all(workItemId);
}

function readIssued(app: OrganizationHarness) {
  return app.sqlite
    .query(
      'SELECT step_id AS stepId,issued FROM step_node_attempt_issued WHERE work_item_id=? ORDER BY step_id',
    )
    .all(workItemId);
}

function readState(app: OrganizationHarness) {
  const db = app.sqlite;
  return {
    ...readHistory(db),
    journal: db.query<{ id: string }, []>('SELECT * FROM command_journal ORDER BY seq').all(),
    attempts: readAttempts(app),
    issued: readIssued(app),
    rows: db
      .query('SELECT * FROM work_item WHERE work_package_id=? ORDER BY id')
      .all(workPackageId),
    owner: db.query('SELECT * FROM work_package WHERE id=?').get(workPackageId),
    bindings: db.query('SELECT * FROM step_binding ORDER BY id').all(),
    sequencer: db.query('SELECT * FROM event_sequencer ORDER BY subscription').all(),
  };
}

async function withArchive(
  merged: boolean,
  exercise: (app: OrganizationHarness) => Promise<void>,
  archive: Archive = manifest,
) {
  const app = OrganizationHarness.openComposedWith({
    migrate: (path) => {
      prepareArchive(path, archive);
      const original = (() => {
        const db = openDatabase(path);
        try {
          expect(db.query('SELECT name FROM __drizzle_migrations').all()).toHaveLength(
            archive.ledgerEntries,
          );
          return readHistory(db);
        } finally {
          db.close();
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

function recordedAttempts(app: OrganizationHarness, liveStep: string) {
  const { recipes } = readHistory(app.sqlite);
  function readAttempt(index: number, direction: 'forward' | 'inverse'): Attempt {
    const id = commandIds.at(index);
    const entry = recipes.find((recipe) => recipe.id === id);
    if (entry === undefined) throw new Error('missing recorded attempt command');
    interface Recipe {
      do: string;
      attempt: Attempt;
    }
    const command =
      direction === 'forward'
        ? (JSON.parse(entry.payload) as { forward: Recipe }).forward
        : (JSON.parse(entry.inverse) as Recipe);
    expect(command.do).toBe('restore_attempt');
    expect(command.attempt).toMatchObject({ stepId, workItemId, executorPersonId });
    return { ...command.attempt, stepId: liveStep };
  }
  const kept = [readAttempt(1, 'forward')];
  return {
    kept,
    undos: [
      [...kept, readAttempt(4, 'inverse')],
      [...kept, readAttempt(2, 'forward')],
      kept,
      [readAttempt(0, 'forward')],
      [],
    ],
  };
}

async function undoAttempts(app: OrganizationHarness, liveStep: string) {
  const { undos } = recordedAttempts(app, liveStep);
  for (const state of undos) {
    expect((await app.call(username, 'POST', route + '/undo')).status).toBe(200);
    expect(readAttempts(app)).toEqual(state);
    expect(readIssued(app)).toEqual([{ stepId: liveStep, issued: 2 }]);
  }
}

for (const merged of [false, true]) {
  const liveStep = merged ? survivor : stepId;
  test(`replays historical start, end and removal through the ${merged ? 'merged' : 'unchanged'} Step`, async () => {
    await withArchive(merged, async (app) => {
      const original = readHistory(app.sqlite);
      const { kept, undos } = recordedAttempts(app, liveStep);
      expect(readAttempts(app)).toEqual(kept);
      expect(readIssued(app)).toEqual([{ stepId: liveStep, issued: 2 }]);
      if (merged) {
        const stale = readState(app);
        expect(
          await app.call(username, 'POST', route + '/commands', {
            commands: [{ kind: 'startAttempt', workItemId, stepId, executorPersonId }],
          }),
        ).toEqual({ status: 404, body: { at: 0, kind: 'startAttempt', error: 'unknown_step' } });
        expect(readState(app)).toEqual(stale);
        expect(
          app.sqlite.run(
            `DELETE FROM access_grant WHERE subject_id=? AND role_id IN
            (SELECT role_id FROM access_role_permission WHERE permission='package.write')`,
            [userId],
          ).changes,
        ).toBeGreaterThan(0);
        expect((await app.call(username, 'GET', route)).status).toBe(200);
        const denied = readState(app);
        expect(await app.call(username, 'POST', route + '/undo')).toMatchObject({
          status: 403,
          body: { error: 'forbidden', permission: 'package.write' },
        });
        expect(readState(app)).toEqual(denied);
        app.grant(organizationId, username, 'package-contributor', 'work_package', workPackageId);
      }
      await undoAttempts(app, liveStep);
      for (const state of [...undos.slice(0, -1).reverse(), kept]) {
        expect((await app.call(username, 'POST', route + '/redo')).status).toBe(200);
        expect(readAttempts(app)).toEqual(state);
        expect(readIssued(app)).toEqual([{ stepId: liveStep, issued: 2 }]);
      }
      const current = readHistory(app.sqlite);
      expect(current.recipes).toEqual(original.recipes);
      expect(current.planEvents.slice(0, original.planEvents.length)).toEqual(original.planEvents);
      expect(current.broadcasts.slice(0, original.broadcasts.length)).toEqual(original.broadcasts);
    });
  }, 60_000);
}

test('retains issued attempts after undo and refuses an inapplicable Step binding change', async () => {
  await withArchive(true, async (app) => {
    await undoAttempts(app, survivor);
    const binding = app.sqlite
      .query<{ id: string; scopeKind: string; scopeId: string }, [string, string]>(
        `SELECT id,scope_kind AS scopeKind,scope_id AS scopeId FROM step_binding
        WHERE step_id=? AND scope_kind='project' AND scope_id=(SELECT project_id FROM work_package WHERE id=?)`,
      )
      .get(survivor, workPackageId);
    if (binding === null) throw new Error('missing original Project Step binding');
    const created = await app.call(username, 'POST', '/api/directory/commands', {
      commands: [{ kind: 'createWorkItemType', name: 'Other attempt type' }],
    });
    expect(created.status).toBe(200);
    const workItemTypeId = (created.body as { results: { id: string }[] }).results.at(0)?.id;
    if (workItemTypeId === undefined) throw new Error('missing created Work Item Type');
    expect(
      (
        await app.call(username, 'POST', '/api/organization/step-bindings', {
          stepId: survivor,
          scopeKind: binding.scopeKind,
          scopeId: binding.scopeId,
          workItemTypeId,
          position: 101,
        })
      ).status,
    ).toBe(201);
    const before = readState(app);
    const row = app.sqlite
      .query<{ name: string }, [string]>('SELECT name FROM work_item WHERE id=?')
      .get(workItemId);
    if (row === null) throw new Error('missing recorded Work Item');
    const details = {
      count: 1,
      pairs: [
        {
          id: workItemId,
          name: row.name,
          stepId: survivor,
          workPackageId,
          facts: ['attempt_issued'],
        },
      ],
    };
    const bindingRoute = '/api/organization/step-bindings/' + binding.id;
    expect(await app.call(username, 'DELETE', bindingRoute, { dryRun: true })).toEqual({
      status: 200,
      body: { wouldRefuse: 'step_nodes_in_use', ...details },
    });
    expect(readState(app)).toEqual(before);
    expect(await app.call(username, 'DELETE', bindingRoute, { dryRun: false })).toEqual({
      status: 409,
      body: { error: 'step_nodes_in_use', ...details },
    });
    expect(readState(app)).toEqual(before);
    expect(
      (
        await app.call(username, 'POST', route + '/commands', {
          commands: [{ kind: 'startAttempt', workItemId, stepId: survivor, executorPersonId }],
        })
      ).status,
    ).toBe(200);
    expect(readAttempts(app)).toMatchObject([
      { attemptNumber: 3, stepId: survivor, outcome: null },
    ]);
    expect(readIssued(app)).toEqual([{ stepId: survivor, issued: 3 }]);
  });
}, 60_000);

test('cannot restore a recorded executor who was removed', async () => {
  await withArchive(true, async (app) => {
    await undoAttempts(app, survivor);
    expect(
      (
        await app.call(username, 'POST', '/api/directory/commands', {
          commands: [{ kind: 'deletePerson', personId: executorPersonId }],
        })
      ).status,
    ).toBe(200);
    const before = readState(app);
    expect(await app.call(username, 'POST', route + '/redo')).toEqual({
      status: 404,
      body: { error: 'not_found' },
    });
    expect(readState(app)).toEqual(before);
  });
}, 60_000);

test('refuses an archived redo into a parent without advancing its revision or restoring a fact', async () => {
  await withArchive(
    true,
    async (app) => {
      const { childId, ownerRevision, redoId } = parentArchive.capture;
      expect(
        app.sqlite.query('SELECT parent_id AS parentId FROM work_item WHERE id=?').get(childId),
      ).toEqual({ parentId: workItemId });
      expect(app.sqlite.query('SELECT revision FROM work_item WHERE id=?').get(workItemId)).toEqual(
        { revision: ownerRevision },
      );
      const selected = app.sqlite
        .query<{ undone: number; preconditions: string }, [string]>(
          'SELECT undone,preconditions FROM command_journal WHERE id=?',
        )
        .get(redoId);
      if (selected === null) throw new Error('missing the archived attempt redo');
      expect(selected.undone).toBe(1);
      expect(JSON.parse(selected.preconditions)).toMatchObject({
        expected: { [workItemId]: ownerRevision },
      });
      expect(readAttempts(app)).toEqual([]);
      expect(readIssued(app)).toEqual([{ stepId: survivor, issued: 2 }]);
      const before = readState(app);
      expect(await app.call(username, 'POST', route + '/redo')).toEqual({
        status: 409,
        body: { error: 'stale_undo', detail: 'that step no longer applies to this work item.' },
      });
      expect(readState(app)).toEqual({
        ...before,
        journal: before.journal.filter(({ id }) => id !== redoId),
        recipes: before.recipes.filter(({ id }) => id !== redoId),
      });
    },
    parentArchive,
  );
}, 60_000);
