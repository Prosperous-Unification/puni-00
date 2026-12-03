import { deepStrictEqual } from 'node:assert';
import { cpSync, mkdirSync } from 'node:fs';
import { join } from 'node:path';

import { sql } from 'drizzle-orm';

import { openExistingConnection } from '../db';
import { runMigrations } from '../migrate';
import { applyStepCatalogue } from '../step-catalogue-apply';
import { reportStepCatalogue, type StepMergeRules } from '../step-catalogue-report';
import { assertWindowBackup, createWindowBackup } from '../window-backup';
import { copyRecoveryPrefix } from './recovery-state';
import { MIGRATIONS_FOLDER } from './space-database';

/** Upgrades a seeded historical fixture through the real report, backup and explicit catalogue writer. */
export function applyHistoricalCatalogueFixture(
  path: string,
  directory: string,
  organizations: StepMergeRules['organizations'],
) {
  const maintenance = join(directory, 'catalogue');
  mkdirSync(maintenance);
  const catalogue = '20261115130000_add_step_catalogue';
  const migrationsFolder = copyRecoveryPrefix(
    maintenance,
    '20261115120000_add_step_migration_report',
  );
  runMigrations(path, migrationsFolder);
  cpSync(join(MIGRATIONS_FOLDER, catalogue), join(migrationsFolder, catalogue), {
    recursive: true,
  });
  const connection = openExistingConnection(path);
  const report = (() => {
    try {
      return reportStepCatalogue(connection.db, 100);
    } finally {
      connection.close();
    }
  })();
  const window = {
    sourcePath: path,
    migrationsFolder,
    snapshotPath: join(maintenance, 'snapshot.db'),
    reportPath: join(maintenance, 'snapshot.json'),
  };
  const backup = createWindowBackup(window);
  deepStrictEqual(assertWindowBackup(window), backup.report);
  applyStepCatalogue({
    window,
    rulesJson: JSON.stringify({ version: 1, fingerprint: report.fingerprint, organizations }),
    appliedAt: '2026-11-18T00:00:00.000Z',
  });
  return report;
}

/** Adds a same-code twin in a distinct package so archived facts can exercise native merging. */
export function seedHistoricalStepSurvivor(
  path: string,
  workPackageId: string,
  stepId: string,
  survivorId: string,
): void {
  const archive = openExistingConnection(path);
  try {
    archive.db.transaction((tx) => {
      tx.run(sql`INSERT INTO project(id, organization_id, name, created_at, created_by)
        SELECT 'merge-project', p.organization_id, 'Merge project', p.created_at, p.created_by
        FROM project p INNER JOIN work_package wp ON wp.project_id = p.id WHERE wp.id = ${workPackageId}`);
      tx.run(sql`INSERT INTO work_package(id, project_id, name, created_at, created_by)
        SELECT 'merge-package', 'merge-project', 'Merge package', created_at, created_by
        FROM work_package WHERE id = ${workPackageId}`);
      tx.run(sql`INSERT INTO work_package_organization(resource_id, organization_id)
        SELECT 'merge-package', organization_id FROM work_package_organization WHERE resource_id = ${workPackageId}`);
      const inserted =
        tx.run(sql`INSERT INTO step(id, work_package_id, name, code, position, estimate_unit,
        allowance_bps, allowance_revision, created_at, created_by)
        SELECT ${survivorId}, 'merge-package', name, code, position, estimate_unit,
          allowance_bps, allowance_revision, created_at, created_by
        FROM step WHERE id = ${stepId} AND work_package_id = ${workPackageId}`);
      if (inserted.changes !== 1 || tx.all('PRAGMA foreign_key_check').length !== 0)
        throw new Error('Historical fixture could not seed a valid Step twin');
    });
  } finally {
    archive.close();
  }
}
