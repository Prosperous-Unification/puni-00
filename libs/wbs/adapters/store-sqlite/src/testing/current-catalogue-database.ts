import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { openDatabase } from '../db';
import { type CatalogueFixtureCustody, migrateEmptyCatalogueFixture } from './catalogue-database';

export type { CatalogueFixtureCustody } from './catalogue-database';

let template: Buffer | undefined;

/** Retain the physical owner on uncertain open/close and carry both failures if a write and its close fail. */
function useFixtureDatabase(
  path: string,
  custody: CatalogueFixtureCustody,
  use: (sqlite: ReturnType<typeof openDatabase>) => void,
): void {
  const prior = custody.hasUnknownOwner;
  // Proof: omitting the latch lost the retained namespace when the native close reported uncertainty.
  custody.hasUnknownOwner = true;
  const sqlite = openDatabase(path);
  let failure: { cause: unknown } | undefined;
  try {
    use(sqlite);
  } catch (cause: unknown) {
    failure = { cause };
  }
  try {
    sqlite.close();
  } catch (cleanup: unknown) {
    // Proof: throwing cleanup alone lost the injected seed failure in the paired-refusal test.
    if (failure)
      throw new AggregateError(
        [failure.cause, cleanup],
        'Fixture operation and close failed for ' + path,
        { cause: cleanup },
      );
    throw cleanup;
  }
  custody.hasUnknownOwner = prior;
  if (failure) throw failure.cause;
}

function identifier(name: string): string {
  return '"' + name.replaceAll('"', '""') + '"';
}

/** Build an unpublished image from the closed, genuinely migrated fixture. Copy the empty
 * catalogue's schema and seeds; each destination inserts its own runtime ledger under the
 * real immutability triggers. Migration tests retain the original paths, report and backup. */
function prepareTemplate(): Buffer {
  const directory = mkdtempSync(join(tmpdir(), 'wbs-current-catalogue-'));
  const path = join(directory, 'native.db');
  const prepared = join(directory, 'template.db');
  const custody = { hasUnknownOwner: false };
  try {
    migrateEmptyCatalogueFixture({ directory, path, reportedAt: 1 }, custody);
    useFixtureDatabase(prepared, custody, (sqlite) => {
      sqlite.run('ATTACH DATABASE ? AS seed', [path]);
      const objects = sqlite
        .query<{ type: string; name: string; sql: string }, []>(
          "SELECT type,name,sql FROM seed.sqlite_schema WHERE sql IS NOT NULL AND name NOT GLOB 'sqlite_*' ORDER BY rowid",
        )
        .all();
      sqlite.transaction(() => {
        sqlite.run('PRAGMA defer_foreign_keys=ON');
        for (const { type, sql } of objects) if (type === 'table') sqlite.run(sql);
        for (const { type, sql } of objects) if (type === 'index') sqlite.run(sql);
        for (const { type, name } of objects) {
          if (type !== 'table' || name === 'runtime_ledger') continue;
          const table = identifier(name);
          const columns = sqlite
            .query<{ name: string }, [string]>(
              "SELECT name FROM pragma_table_info(?, 'seed') ORDER BY cid",
            )
            .all(name)
            .map(({ name }) => identifier(name))
            .join(',');
          sqlite.run(`INSERT INTO main.${table} (${columns}) SELECT ${columns} FROM seed.${table}`);
        }
        sqlite.run('DELETE FROM main.sqlite_sequence');
        sqlite.run('INSERT INTO main.sqlite_sequence SELECT * FROM seed.sqlite_sequence');
        for (const { type, sql } of objects)
          if (type === 'view' || type === 'trigger') sqlite.run(sql);
      })();
    });
    return readFileSync(prepared);
  } finally {
    if (!custody.hasUnknownOwner) rmSync(directory, { recursive: true, force: true });
  }
}

/** Creates a fresh current database for ordinary repository tests. Only the unpublished
 * empty schema is shared. Each new file owns its ledger ID, seed clocks and writes. */
export function createCurrentCatalogueDatabase(
  path: string,
  custody: CatalogueFixtureCustody,
): void {
  template ??= prepareTemplate();
  // Proof: permitting overwrite changed the existing fixture in the second-create test.
  writeFileSync(path, template, { flag: 'wx' });
  useFixtureDatabase(path, custody, (sqlite) => {
    sqlite.transaction(() => {
      // Proof: reusing an identity across copies failed the independent-ledger comparison.
      sqlite.run('INSERT INTO runtime_ledger VALUES (1,1,lower(hex(randomblob(16))),0,0,0)');
      // Proof: zeroing either seed clock independently failed the freshly created database comparison.
      const now = new Date();
      sqlite.run('UPDATE access_role SET created_at=?', [now.getTime()]);
      // Proof: updating explicit admission (117) lost its fixed instant in native/replica parity.
      sqlite.run('UPDATE __drizzle_migrations SET applied_at=? WHERE name<>?', [
        now.toISOString(),
        '20261115130000_add_step_catalogue',
      ]);
    })();
  });
}
