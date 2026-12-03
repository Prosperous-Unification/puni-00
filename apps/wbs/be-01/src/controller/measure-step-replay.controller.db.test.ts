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
  readFileSync(new URL('legacy-measure-history.json', legacyStepFixtures), 'utf8'),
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
  };
};
const { workPackageId, stepId, workItemId, organizationId, username, userId, commandId } =
  manifest.capture;
const survivor = '00000000-0000-4000-8000-000000000001';
const route = '/api/work-packages/' + workPackageId;

function readHistory(db: ReturnType<typeof openDatabase>) {
  return {
    recipes: db.query('SELECT id, seq, payload, inverse FROM command_journal ORDER BY seq').all(),
    planEvents: db.query('SELECT * FROM plan_event ORDER BY rowid').all(),
    broadcasts: db.query('SELECT * FROM event_log ORDER BY id').all(),
  };
}

function migrateArchive(path: string): void {
  prepareArchive(path, manifest);
  const archived = openDatabase(path);
  const history = (() => {
    try {
      expect(archived.query('SELECT name FROM __drizzle_migrations').all()).toHaveLength(
        manifest.ledgerEntries,
      );
      return readHistory(archived);
    } finally {
      archived.close();
    }
  })();
  seedHistoricalStepSurvivor(path, workPackageId, stepId, survivor);
  expect(applyHistoricalCatalogueFixture(path, dirname(path), {}).rows).toEqual([
    {
      kind: 'shared_code_identical',
      organizationId,
      code: 'qa',
      survivorStepId: survivor,
      stepIds: [survivor, stepId],
    },
  ]);
  runMigrations(path, new URL('../../drizzle', import.meta.url).pathname);
  const migrated = openDatabase(path);
  try {
    expect(readHistory(migrated)).toEqual(history);
  } finally {
    migrated.close();
  }
}

function readFacts(app: OrganizationHarness) {
  return app.sqlite
    .query(
      `SELECT coalesce(sm.metric, m.key) AS metric, sm.step_id, sm.value, sm.currency,
           sm.rate_card_digest FROM step_measure sm LEFT JOIN measure m ON m.id = sm.measure_id
           WHERE sm.work_item_id = ? ORDER BY 1`,
    )
    .all(workItemId);
}

function readRefusalState(app: OrganizationHarness) {
  const db = app.sqlite;
  return {
    ...readHistory(db),
    journal: db.query('SELECT * FROM command_journal ORDER BY seq').all(),
    leaf: db.query('SELECT * FROM work_item WHERE id = ?').get(workItemId),
    measures: db
      .query('SELECT * FROM step_measure WHERE work_item_id = ? ORDER BY rowid')
      .all(workItemId),
    sequencer: db.query('SELECT * FROM event_sequencer ORDER BY subscription').all(),
  };
}

const originalCost = {
  metric: 'cost',
  step_id: survivor,
  value: 11,
  currency: 'USD',
  rate_card_digest: 'captured-card-a',
};
const newCost = { ...originalCost, value: 17, rate_card_digest: 'captured-card-b' };
const tokens = {
  metric: 'token_actual',
  step_id: survivor,
  value: 7,
  currency: null,
  rate_card_digest: null,
};

test('replays archived measure writes and clears with their original rate cards through a merged Step', async () => {
  const app = OrganizationHarness.openComposedWith({ migrate: migrateArchive });
  try {
    await app.signIn(username);
    expect(app.userId(username)).toBe(userId);
    app.bind(username, organizationId);
    const captured = readHistory(app.sqlite);
    expect(captured.recipes.at(-1)).toMatchObject({ id: commandId });
    expect(readFacts(app)).toEqual([newCost]);
    const removed = app.sqlite.run(
      `DELETE FROM access_grant WHERE subject_id=? AND role_id IN
       (SELECT role_id FROM access_role_permission WHERE permission='package.write')`,
      [userId],
    );
    expect(removed.changes).toBe(3);
    expect((await app.call(username, 'GET', route)).status).toBe(200);
    const beforeDenied = readRefusalState(app);
    expect(await app.call(username, 'POST', `${route}/undo`)).toMatchObject({
      status: 403,
      body: { error: 'forbidden', permission: 'package.write' },
    });
    expect(readFacts(app)).toEqual([newCost]);
    expect(readRefusalState(app)).toEqual(beforeDenied);
    app.grant(organizationId, username, 'package-contributor', 'work_package', workPackageId);

    for (const [direction, facts] of [
      ['undo', [originalCost, tokens]],
      ['undo', [tokens]],
      ['redo', [originalCost, tokens]],
      ['redo', [newCost]],
    ] as const) {
      expect((await app.call(username, 'POST', `${route}/${direction}`)).status).toBe(200);
      expect(readFacts(app)).toEqual([...facts]);
    }
    const current = readHistory(app.sqlite);
    expect(current.recipes).toEqual(captured.recipes);
    expect(current.planEvents.slice(0, captured.planEvents.length)).toEqual(captured.planEvents);
    expect(current.broadcasts.slice(0, captured.broadcasts.length)).toEqual(captured.broadcasts);

    const beforeStale = readRefusalState(app);
    expect(
      await app.call(username, 'POST', `${route}/commands`, {
        commands: [
          {
            kind: 'setMeasure',
            workItemId,
            stepId,
            metric: 'cost',
            value: 19,
            rateCardDigest: 'live-card',
          },
        ],
      }),
    ).toMatchObject({ status: 404, body: { error: 'unknown_step' } });
    expect(readFacts(app)).toEqual([newCost]);
    expect(readRefusalState(app)).toEqual(beforeStale);
  } finally {
    await app.closeComposed();
  }
}, 60_000);
