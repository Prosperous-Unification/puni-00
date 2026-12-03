import { createHash } from 'node:crypto';
import { readFileSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';

import { openExistingConnection } from '@wbs/store-sqlite/db';
import { runMigrations } from '@wbs/store-sqlite/migrate';
import { applyHistoricalCatalogueFixture } from '@wbs/store-sqlite/testing/historical-catalogue';
import { copyRecoveryPrefix } from '@wbs/store-sqlite/testing/recovery-state';
import { expect } from 'bun:test';

import { OrganizationHarness } from './organization-harness';

const author = 'legacy-author';
const organization = 'legacy-org';
const workPackage = 'legacy-package';
const oldStep = 'legacy-dev';
const survivor = 'a-legacy-dev';
export const legacyStepFixtures = new URL(
  '../../../../../libs/wbs/adapters/store-sqlite/src/testing/fixtures/',
  import.meta.url,
);

interface Capture {
  ledgerEntries: number;
  database: { file: string; sha256: string; gzipSha256: string };
  producer: { file: string; sha256: string };
}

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

/** Verifies the pinned predecessor producer and database before restoring a fresh file. */
export function prepareArchive(path: string, capture: Capture): void {
  const digest = (bytes: Uint8Array) => createHash('sha256').update(bytes).digest('hex');
  const compressed = readFileSync(new URL(capture.database.file, legacyStepFixtures));
  expect(digest(compressed)).toBe(capture.database.gzipSha256);
  const bytes = Bun.gunzipSync(compressed);
  expect(digest(bytes)).toBe(capture.database.sha256);
  expect(digest(readFileSync(new URL(capture.producer.file, legacyStepFixtures)))).toBe(
    capture.producer.sha256,
  );
  writeFileSync(path, bytes, { flag: 'wx', mode: 0o600 });
}

function migrateArchive(path: string, capture: Capture): void {
  prepareArchive(path, capture);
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

export async function withLegacyStepReplay(
  capture: Capture,
  exercise: (app: OrganizationHarness) => Promise<void>,
): Promise<void> {
  const app = OrganizationHarness.openComposedWith({
    migrate: (path) => {
      migrateArchive(path, capture);
    },
  });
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
