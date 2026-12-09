import { cpSync, existsSync, mkdtempSync, readdirSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { drizzle } from 'drizzle-orm/bun-sqlite';
import { migrate } from 'drizzle-orm/bun-sqlite/migrator';

import { assertPragmas, openDatabase } from './db';
import { needsForeignKeysOff } from './migration-pragmas';
import { createMigrationCleanupFailure } from './sqlite-cleanup';

/** The migrations already recorded in drizzle's ledger, by folder name. */
function appliedMigrationNames(sqlite: ReturnType<typeof openDatabase>): Set<string> {
  const hasLedger =
    sqlite
      .query<{ n: number }, []>(
        "SELECT COUNT(*) AS n FROM sqlite_master WHERE type='table' AND name='__drizzle_migrations'",
      )
      .get()?.n === 1;
  if (!hasLedger) return new Set<string>();
  return new Set(
    sqlite
      .query<{ name: string | null }, []>('SELECT name FROM __drizzle_migrations')
      .all()
      .flatMap((row) => (row.name === null ? [] : [row.name])),
  );
}

/**
 * The migration folders on disk, oldest first — the order drizzle applies them
 * in, which is the numeric stamp the folder name begins with.
 */
function migrationFoldersInOrder(migrationsFolder: string): string[] {
  return readdirSync(migrationsFolder)
    .filter((name) => existsSync(join(migrationsFolder, name, 'migration.sql')))
    .sort();
}

/**
 * SQLite freezes `foreign_keys` at transaction entry. Drizzle applies each
 * group in one transaction, so split at the last pending rebuild to preserve
 * ledger order and enforce foreign keys during later table renames.
 *
 * Proof: the whole-run switch caused `no such table: main.role` in the fresh
 * database step-rename regression in `migrate.db.test.ts` on 2026-08-31.
 */
function pendingNeedingForeignKeysOff(
  sqlite: ReturnType<typeof openDatabase>,
  migrationsFolder: string,
): string[] {
  const applied = appliedMigrationNames(sqlite);
  const pending = migrationFoldersInOrder(migrationsFolder).filter((name) => !applied.has(name));
  let lastMarked = -1;
  for (const [at, name] of pending.entries()) {
    const sql = readFileSync(join(migrationsFolder, name, 'migration.sql'), 'utf8');
    if (needsForeignKeysOff(sql)) lastMarked = at;
  }
  return pending.slice(0, lastMarked + 1);
}

/**
 * Applies exactly the named migrations, by handing drizzle a folder holding
 * only those.
 *
 * A folder rather than a filter because drizzle's migrator takes a directory
 * and decides what to run from `__drizzle_migrations` by **name**
 * (`getMigrationsToRun`), so a folder it cannot see is a migration it cannot
 * apply. The copies hash identically to the originals — `readMigrationFiles`
 * hashes `migration.sql`'s contents — so the ledger rows this writes are the
 * ones a later `rollbackTo` verifies against the real folder.
 */
function applyOnly(
  sqlite: ReturnType<typeof openDatabase>,
  migrationsFolder: string,
  names: readonly string[],
): void {
  const staged = mkdtempSync(join(tmpdir(), 'wbs-migrate-staged-'));
  try {
    for (const name of names) {
      cpSync(join(migrationsFolder, name), join(staged, name), { recursive: true });
    }
    migrate(drizzle({ client: sqlite }), { migrationsFolder: staged });
  } finally {
    rmSync(staged, { recursive: true, force: true });
  }
}

/**
 * Restores identity fields parked by the pre-OIDC downgrade script.
 *
 * Drizzle hashes only `migration.sql`, so repairing the already-applied down
 * script cannot change its forward file. The recovery table bridges that
 * constraint: the old schema ignores it, and this post-migration transaction
 * consumes it only after every saved row exists and compares equal.
 *
 * Proof: `locks OIDC-only accounts during downgrade and restores every identity
 * on re-apply` failed at `users_old.password_hash` before the recovery write and
 * restore existed. Watched on h2puni for TASK-178.
 */
function restoreDowngradedOidcIdentities(sqlite: ReturnType<typeof openDatabase>): void {
  const hasRecovery =
    sqlite
      .query<{ n: number }, []>(
        "SELECT COUNT(*) AS n FROM sqlite_master WHERE type='table' AND name='oidc_identity_downgrade'",
      )
      .get()?.n === 1;
  if (!hasRecovery) return;

  sqlite.run('BEGIN');
  try {
    sqlite.run(`CREATE TEMP TABLE oidc_identity_restore_guard (
      violations integer CHECK (violations = 0)
    )`);
    sqlite.run(`INSERT INTO oidc_identity_restore_guard
      SELECT COUNT(*)
      FROM oidc_identity_downgrade AS saved
      LEFT JOIN users ON users.id = saved.user_id
      WHERE users.id IS NULL`);
    sqlite.run(`UPDATE users
      SET
        password_hash = CASE
          WHEN (
            SELECT saved.password_was_null
            FROM oidc_identity_downgrade AS saved
            WHERE saved.user_id = users.id
          ) = 1 THEN NULL
          ELSE password_hash
        END,
        email = (
          SELECT saved.email
          FROM oidc_identity_downgrade AS saved
          WHERE saved.user_id = users.id
        ),
        idp_issuer = (
          SELECT saved.idp_issuer
          FROM oidc_identity_downgrade AS saved
          WHERE saved.user_id = users.id
        ),
        idp_sub = (
          SELECT saved.idp_sub
          FROM oidc_identity_downgrade AS saved
          WHERE saved.user_id = users.id
        )
      WHERE id IN (SELECT user_id FROM oidc_identity_downgrade)`);
    sqlite.run(`INSERT INTO oidc_identity_restore_guard
      SELECT COUNT(*)
      FROM oidc_identity_downgrade AS saved
      JOIN users ON users.id = saved.user_id
      WHERE
        (saved.password_was_null = 1 AND users.password_hash IS NOT NULL)
        OR users.email IS NOT saved.email
        OR users.idp_issuer IS NOT saved.idp_issuer
        OR users.idp_sub IS NOT saved.idp_sub`);
    sqlite.run('DELETE FROM oidc_identity_downgrade');
    sqlite.run('COMMIT');
  } catch (error: unknown) {
    sqlite.run('ROLLBACK');
    throw new Error(
      `restoring identities after an OIDC downgrade failed: ${error instanceof Error ? error.message : String(error)}`,
      { cause: error },
    );
  }
}

/**
 * Applies the folder set while owning its newly opened native connection.
 * Initial/final validation and migration failures cannot skip the one selected
 * close(true) attempt. Known-close failures retain their exact first value;
 * combined failures stay chronological. A close throw retains private native
 * custody as SqliteCleanupUnknown, even if delegation may have closed it.
 * Pending step-catalogue storage transition requires its separate atomic apply owner;
 * this path supplies no initial-access or operator-window admission.
 */
export function runMigrations(dbPath: string, migrationsFolder: string): void {
  const sqlite = openDatabase(dbPath);
  const close: Parameters<typeof createMigrationCleanupFailure>[1] = {
    client: sqlite,
    // Boundary: retain the selected native method; apply below uses its recorded receiver and arguments.
    // eslint-disable-next-line @typescript-eslint/unbound-method
    original: sqlite.close,
    receiver: sqlite,
    args: [true],
    phase: 'migration',
    state: 'not-entered',
    cause: undefined,
  };
  const operationFailures: unknown[] = [];
  let isInitiallyValid = false;
  try {
    assertPragmas(sqlite);
    isInitiallyValid = true;
    const applied = appliedMigrationNames(sqlite);
    const pending = migrationFoldersInOrder(migrationsFolder).filter((name) => !applied.has(name));
    // Proof: before this guard, `refuses pending catalogue migration through the ordinary public
    // migrator without an atomic apply owner` in step-catalogue-report.db.test.ts failed with
    // outcome.rejected false versus true (14 total expects). Actual116 and exact private117
    // premises passed; the ordinary path applied117 and resolved. This is pending117 admission
    // evidence, not an observed earlier-prefix or complete-ledger identity validation proof.
    if (pending.includes('20261115130000_add_step_catalogue'))
      throw new Error('step catalogue migration requires the explicit atomic apply owner');
    // Two groups rather than one whole-run decision. See
    // {@link pendingNeedingForeignKeysOff} for the fault that makes the
    // difference load-bearing.
    const withForeignKeysOff = pendingNeedingForeignKeysOff(sqlite, migrationsFolder);
    if (withForeignKeysOff.length > 0) {
      sqlite.run('PRAGMA foreign_keys = OFF;');
      try {
        applyOnly(sqlite, migrationsFolder, withForeignKeysOff);
      } finally {
        sqlite.run('PRAGMA foreign_keys = ON;');
        assertPragmas(sqlite);
      }
    }
    // Unconditional rather than guarded on there being anything left: with
    // nothing pending this is the no-op it has always been, and it is what creates
    // `__drizzle_migrations` on a database that has never had a migration —
    // which `rollbackTo` and `migrate-status-cli` both read unguarded.
    migrate(drizzle({ client: sqlite }), { migrationsFolder });
    restoreDowngradedOidcIdentities(sqlite);
  } catch (cause) {
    operationFailures.push(cause);
  } finally {
    if (isInitiallyValid) {
      try {
        assertPragmas(sqlite);
      } catch (cause) {
        operationFailures.push(cause);
      }
    }
    try {
      close.state = 'entered';
      close.original.apply(close.receiver, close.args);
      close.state = 'returned';
    } catch (cause) {
      close.state = 'threw';
      close.cause = cause;
    }
  }
  if (close.state === 'threw') throw createMigrationCleanupFailure(operationFailures, close);
  if (operationFailures.length === 1) {
    // Boundary: preserve the exact caught dependency failure, including an actual thrown undefined.
    throw operationFailures[0];
  }
  if (operationFailures.length > 1)
    throw new AggregateError(
      operationFailures,
      'SQLite migration operation/final validation failed',
      {
        cause: operationFailures[0],
      },
    );
}
