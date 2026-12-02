import { createHash } from 'node:crypto';
import { readFileSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';

import { openExistingConnection } from '@wbs/store-sqlite/db';
import { runMigrations } from '@wbs/store-sqlite/migrate';
import { applyHistoricalCatalogueFixture } from '@wbs/store-sqlite/testing/historical-catalogue';
import { copyRecoveryPrefix } from '@wbs/store-sqlite/testing/recovery-state';
import { expect, test } from 'bun:test';

import { OrganizationHarness } from '../testing/organization-harness';

const author = 'legacy-author';
const organization = 'legacy-org';
const workPackage = 'legacy-package';
const oldStep = 'legacy-dev';
const survivor = 'a-legacy-dev';
const route = '/api/work-packages/' + workPackage;
const fixtures = new URL(
  '../../../../../libs/wbs/adapters/store-sqlite/src/testing/fixtures/',
  import.meta.url,
);

const capture = JSON.parse(
  readFileSync(new URL('legacy-estimate-batch.json', fixtures), 'utf8'),
) as {
  ledgerEntries: number;
  database: { file: string; sha256: string; gzipSha256: string };
  producer: { file: string; sha256: string; commandId: string };
};

function readOriginal(db: ReturnType<typeof openExistingConnection>['db']) {
  return {
    commands: db.all(
      'SELECT id,seq,payload,inverse,preconditions,undone FROM command_journal ORDER BY seq',
    ),
    events: db.all(
      'SELECT id,work_item_id,step_id,hex(before),hex(after) FROM plan_event ORDER BY rowid',
    ),
  };
}

function prepareArchive(path: string): void {
  const digest = (bytes: Uint8Array) => createHash('sha256').update(bytes).digest('hex');
  const compressed = readFileSync(new URL(capture.database.file, fixtures));
  expect(digest(compressed)).toBe(capture.database.gzipSha256);
  const bytes = Bun.gunzipSync(compressed);
  expect(digest(bytes)).toBe(capture.database.sha256);
  expect(digest(readFileSync(new URL(capture.producer.file, fixtures)))).toBe(
    capture.producer.sha256,
  );
  writeFileSync(path, bytes, { flag: 'wx', mode: 0o600 });
}

function migrateArchive(path: string): void {
  prepareArchive(path);
  const archived = openExistingConnection(path);
  const original = (() => {
    try {
      expect(archived.db.all('SELECT name FROM __drizzle_migrations')).toHaveLength(
        capture.ledgerEntries,
      );
      return readOriginal(archived.db);
    } finally {
      archived.close();
    }
  })();
  const directory = dirname(path);
  runMigrations(path, copyRecoveryPrefix(directory, '20261115120000_add_step_migration_report'));
  const connection = openExistingConnection(path);
  try {
    connection.db.transaction((tx) => {
      tx.run(`INSERT INTO project(id,organization_id,name,created_at,created_by)
        SELECT 'merge-project', p.organization_id,'Legacy merge project',p.created_at,p.created_by
        FROM project p INNER JOIN work_package wp ON wp.project_id=p.id WHERE wp.id='legacy-package'`);
      tx.run(`INSERT INTO work_package(id,project_id,name,created_at,created_by)
        SELECT 'merge-package','merge-project','Legacy merge package',created_at,created_by FROM work_package WHERE id='legacy-package'`);
      tx.run(`INSERT INTO work_package_organization(resource_id,organization_id)
        SELECT 'merge-package', organization_id FROM work_package_organization WHERE resource_id='legacy-package'`);
      expect(
        tx.run(`INSERT INTO step(id,work_package_id,name,code,position,estimate_unit,allowance_bps,allowance_revision,created_at,created_by)
        SELECT 'a-legacy-dev','merge-package',name,code,position,estimate_unit,allowance_bps,allowance_revision,created_at,created_by
        FROM step WHERE work_package_id='legacy-package' AND id='legacy-dev'`).changes,
      ).toBe(1);
      expect(tx.all('PRAGMA foreign_key_check')).toEqual([]);
    });
  } finally {
    connection.close();
  }
  expect(applyHistoricalCatalogueFixture(path, directory, {}).rows).toEqual([
    {
      kind: 'shared_code_identical',
      organizationId: organization,
      code: 'dev',
      survivorStepId: survivor,
      stepIds: [survivor, oldStep],
    },
  ]);
  runMigrations(path, new URL('../../drizzle', import.meta.url).pathname);
  const current = openExistingConnection(path);
  try {
    expect(readOriginal(current.db)).toEqual(original);
  } finally {
    current.close();
  }
}

async function withArchive(exercise: (app: OrganizationHarness) => Promise<void>): Promise<void> {
  const app = OrganizationHarness.openComposedWith({ migrate: migrateArchive });
  try {
    expect(
      app.sqlite.run('UPDATE users SET password_hash=? WHERE id=?', [
        await Bun.password.hash('correct-horse'),
        author,
      ]).changes,
    ).toBe(1);
    await app.signIn(author);
    app.member(organization, author, 'member');
    app.grant(organization, author, 'package-contributor', 'work_package', workPackage);
    app.bind(author, organization);
    app.activate();
    await exercise(app);
  } finally {
    await app.closeComposed();
  }
}

function readJournal(app: OrganizationHarness) {
  return app.sqlite
    .query<
      {
        id: string;
        payload: string;
        inverse: string;
        unit: string | null;
        survivorUnit: string | null;
        undone: number;
      },
      []
    >(
      `SELECT id,payload,inverse,undone,
            json_extract(preconditions,'$.estimateUnits."legacy-dev"') AS unit,
            json_extract(preconditions,'$.estimateUnits."a-legacy-dev"') AS survivorUnit
     FROM command_journal ORDER BY seq`,
    )
    .all();
}

function readFacts(app: OrganizationHarness) {
  return {
    estimates: app.sqlite
      .query('SELECT work_item_id,step_id,optimistic,realistic,pessimistic FROM estimate')
      .all(),
    actuals: app.sqlite.query('SELECT work_item_id,step_id,days FROM actual').all(),
    measureEstimates: app.sqlite
      .query(
        'SELECT work_item_id,step_id,measure_key,optimistic,realistic,pessimistic FROM measure_estimate',
      )
      .all(),
    budgets: app.sqlite
      .query('SELECT work_item_id,measure_key,cap,policy FROM work_item_budget')
      .all(),
  };
}

function readState(app: OrganizationHarness) {
  return [
    'work_item',
    'estimate',
    'actual',
    'measure_estimate',
    'work_item_budget',
    'command_journal',
    'plan_event',
    'event_log',
    'event_sequencer',
  ].map((table) => app.sqlite.query('SELECT * FROM ' + table + ' ORDER BY rowid').all());
}

function readEvents(app: OrganizationHarness) {
  return app.sqlite
    .query(
      'SELECT id,work_item_id,step_id,hex(before) AS before,hex(after) AS after FROM plan_event ORDER BY rowid',
    )
    .all();
}

function grantBudget(app: OrganizationHarness): void {
  app.grantPermissions(organization, author, ['project.manage_budgets']);
}

function replay(app: OrganizationHarness, direction: 'undo' | 'redo') {
  return app.call(author, 'POST', route + '/' + direction);
}

test('undoes and redoes a captured mixed estimate batch through its merged Step', async () => {
  await withArchive(async (app) => {
    const captured = readJournal(app);
    expect(captured).toMatchObject([
      { id: capture.producer.commandId, unit: 'workdays', survivorUnit: null, undone: 0 },
    ]);
    const facts = readFacts(app);
    expect(facts).toEqual({
      estimates: [
        { work_item_id: 'moving', step_id: survivor, optimistic: 1, realistic: 2, pessimistic: 4 },
      ],
      actuals: [{ work_item_id: 'moving', step_id: survivor, days: 2 }],
      measureEstimates: [
        {
          work_item_id: 'moving',
          step_id: survivor,
          measure_key: 'tokens',
          optimistic: 10,
          realistic: 20,
          pessimistic: 40,
        },
      ],
      budgets: [{ work_item_id: 'moving', measure_key: 'tokens', cap: 200, policy: 'strict' }],
    });
    const events = readEvents(app);
    expect(events).toMatchObject([{ step_id: oldStep }]);
    grantBudget(app);
    expect(await replay(app, 'undo')).toMatchObject({ status: 200, body: { done: '4 changes' } });
    expect(readFacts(app)).toEqual({
      estimates: [],
      actuals: [],
      measureEstimates: [],
      budgets: [],
    });
    expect(readJournal(app)).toEqual(captured.map((entry) => ({ ...entry, undone: 1 })));
    expect(await replay(app, 'redo')).toMatchObject({ status: 200, body: { done: '4 changes' } });
    expect(readFacts(app)).toEqual(facts);
    expect(readJournal(app)).toEqual(captured);
    expect(readEvents(app).slice(0, events.length)).toEqual(events);
  });
}, 60_000);

test('checks current budget authority before reading malformed Step history', async () => {
  await withArchive(async (app) => {
    expect(
      app.sqlite.run('UPDATE step_identity_history SET merged_at=? WHERE old_step_id=?', [
        9007199254740992n,
        oldStep,
      ]).changes,
    ).toBe(1);
    const before = readState(app);
    expect(await replay(app, 'undo')).toEqual({
      status: 403,
      body: { error: 'forbidden', permission: 'project.manage_budgets' },
    });
    expect(readState(app)).toEqual(before);
    grantBudget(app);
    expect(await replay(app, 'undo')).toMatchObject({ status: 500 });
    expect(readState(app)).toEqual(before);
  });
}, 60_000);

test('retains all recorded values when the survivor unit differs from the captured workday unit', async () => {
  await withArchive(async (app) => {
    grantBudget(app);
    expect(
      app.sqlite.run(
        'UPDATE work_package_step SET estimate_unit=? WHERE work_package_id=? AND step_id=?',
        ['minutes', workPackage, survivor],
      ).changes,
    ).toBe(1);
    const facts = readFacts(app);
    const events = readEvents(app);
    expect(await replay(app, 'undo')).toEqual({
      status: 409,
      body: {
        error: 'stale_undo',
        detail: `the estimate unit of step ${survivor} changed or the step was removed.`,
      },
    });
    expect(readFacts(app)).toEqual(facts);
    expect(readEvents(app)).toEqual(events);
    expect(readJournal(app)).toEqual([]);
  });
}, 60_000);

test('live estimate writes still refuse the merged-away identity', async () => {
  await withArchive(async (app) => {
    const before = readState(app);
    expect(
      await app.call(author, 'POST', route + '/commands', {
        commands: [
          {
            kind: 'setEstimate',
            workItemId: 'moving',
            stepId: oldStep,
            days: { optimistic: 2, realistic: 2, pessimistic: 2 },
          },
        ],
      }),
    ).toMatchObject({ status: 404 });
    expect(readState(app)).toEqual(before);
  });
}, 60_000);

test('rolls back all Step values when a late budget insert fails during redo', async () => {
  await withArchive(async (app) => {
    grantBudget(app);
    expect(await replay(app, 'undo')).toMatchObject({ status: 200 });
    const before = readState(app);
    app.sqlite.run(`CREATE TRIGGER fail_replayed_budget BEFORE INSERT ON work_item_budget
      WHEN EXISTS (SELECT 1 FROM estimate WHERE work_item_id=NEW.work_item_id)
        AND EXISTS (SELECT 1 FROM actual WHERE work_item_id=NEW.work_item_id)
        AND EXISTS (SELECT 1 FROM measure_estimate WHERE work_item_id=NEW.work_item_id)
      BEGIN SELECT RAISE(ABORT, 'injected late replay budget failure'); END`);
    try {
      expect(await replay(app, 'redo')).toMatchObject({ status: 500 });
      expect(readState(app)).toEqual(before);
    } finally {
      app.sqlite.run('DROP TRIGGER fail_replayed_budget');
    }
    expect(await replay(app, 'redo')).toMatchObject({ status: 200 });
  });
}, 60_000);
