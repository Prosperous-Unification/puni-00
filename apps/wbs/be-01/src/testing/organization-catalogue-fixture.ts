import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';

import { migrateEmptyCatalogueFixture } from '@wbs/store-sqlite/testing/catalogue-database';
import { applyHistoricalCatalogueFixture } from '@wbs/store-sqlite/testing/historical-catalogue';
import { copyRecoveryPrefix } from '@wbs/store-sqlite/testing/recovery-state';

import { openReadOnlyDatabase } from '../repository/db';
import { runMigrations } from '../repository/migrate';

/**
 * Migrates an exclusively owned empty HTTP fixture through the real catalogue
 * report, backup and atomic apply, then additive migrations. Lower helpers
 * verify complete ledgers and absence of legacy storage before returning.
 * Failure retains the fixture directory; this grants no live activation authority.
 */
export function migrateOrganizationCatalogueFixture(path: string): void {
  migrateEmptyCatalogueFixture(
    { path, directory: dirname(path), reportedAt: 1 },
    { hasUnknownOwner: false },
  );
}

let catalogueImage: Buffer | undefined;

/**
 * Gives each routine harness an exclusive file from one real, closed catalogue migration.
 * A failed template remains available for diagnosis and is never published.
 * Proof: replaying each default migration recreated its per-harness before-catalogue artifact.
 */
export function copyOrganizationCatalogueFixture(path: string): void {
  if (catalogueImage === undefined) {
    const directory = mkdtempSync(join(tmpdir(), 'wbs-organization-template-'));
    const template = join(directory, 'catalogue.db');
    migrateOrganizationCatalogueFixture(template);
    const image = readFileSync(template);
    rmSync(directory, { recursive: true });
    catalogueImage = image;
  }
  // Proof: using overwrite made the existing-target case return without the required EEXIST.
  writeFileSync(path, catalogueImage, { flag: 'wx', mode: 0o600 });
}

/** Migrates a restored runtime database through rename111, exposes the read-only rename checkpoint, then applies the catalogue and subsequent additive migrations. */
export function migrateRenamedRuntimeCatalogueFixture(
  path: string,
  inspectRename?: (database: ReturnType<typeof openReadOnlyDatabase>) => void,
): void {
  const directory = dirname(path);
  runMigrations(
    path,
    copyRecoveryPrefix(directory, '20261110100000_rename_project_to_work_package'),
  );
  if (inspectRename !== undefined) {
    const database = openReadOnlyDatabase(path);
    try {
      inspectRename(database);
    } finally {
      database.close();
    }
  }
  applyHistoricalCatalogueFixture(path, directory, {});
  runMigrations(path, new URL('../../drizzle', import.meta.url).pathname);
}
