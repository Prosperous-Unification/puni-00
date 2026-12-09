import { createHash } from 'node:crypto';
import {
  chmodSync,
  cpSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  renameSync,
  rmSync,
  statSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

import { openDatabase } from '@wbs/store-sqlite/db';
import type { SavedEstimateUnits } from '@wbs/store-sqlite/estimate-unit-rollback';
import { runMigrations } from '@wbs/store-sqlite/migrate';
import { migrateEmptyCatalogueFixture } from '@wbs/store-sqlite/testing/catalogue-database';
import { copyRecoveryPrefix } from '@wbs/store-sqlite/testing/recovery-state';
import { afterEach, describe, expect, it } from 'bun:test';

const APP_ROOT = dirname(fileURLToPath(new URL('../package.json', import.meta.url)));
const MIGRATIONS = join(APP_ROOT, 'drizzle');
const INITIAL_ACCESS = '20261103110000_add_initial_access_offers';
const BEFORE_CATALOGUE = '20261115120000_add_step_migration_report';
const EXTERNAL_DEPENDENCIES = '20261022211000_add_external_dependencies';
const BEFORE_ATTEMPTS = '20261012090200_widen_organization_audit';
const ATTEMPTS = '20261012120000_add_step_node_attempts';
const ESTIMATE_UNIT = '20261012130000_add_step_estimate_unit';
const CLAIM = '20261019120000_add_claim';
const RESOURCES = '20261020120000_add_resources';
const roots: string[] = [];

afterEach(() => {
  for (const root of roots.splice(0)) rmSync(root, { recursive: true, force: true });
});

/** Places an exact historical prefix where the CLI resolves its relative drizzle path. */
function copyCliMigrations(root: string, through: string): string {
  const folder = join(root, 'drizzle');
  renameSync(copyRecoveryPrefix(root, through), folder);
  return folder;
}

/** Seeds one package under an actual project in the renamed schema. */
function seedPackage(sqlite: ReturnType<typeof openDatabase>): void {
  sqlite.run(
    "INSERT INTO project (id,organization_id,name,created_at,created_by) VALUES ('parent','o','Parent',1,'u')",
  );
  sqlite.run(
    "INSERT INTO work_package (id,project_id,name,created_at,created_by) VALUES ('p','parent','WorkPackage',1,'u')",
  );
  sqlite.run(
    "INSERT INTO work_package_organization (resource_id,organization_id) VALUES ('p','o')",
  );
}

async function runCli(file: string, dbPath: string, ...args: string[]) {
  return runCliFrom(APP_ROOT, file, dbPath, ...args);
}

/**
 * Runs a backend CLI. Exact-set down calls get the `--capture-sha256` every production caller
 * passes, pinned to the capture's bytes at call time (or a placeholder when the file cannot be
 * read, so absence and unreadability still reach their own refusals); use `spawnCliFrom` to
 * observe the CLI without a pin.
 */
async function runCliFrom(root: string, file: string, dbPath: string, ...args: string[]) {
  const capture = args.find((argument) => argument.startsWith('--capture-file='));
  if (
    file !== 'migrate-down-cli.ts' ||
    capture === undefined ||
    args.some((argument) => argument.startsWith('--capture-sha256='))
  ) {
    return spawnCliFrom(root, file, dbPath, ...args);
  }
  let pin = '0'.repeat(64);
  try {
    pin = createHash('sha256')
      .update(readFileSync(capture.slice('--capture-file='.length)))
      .digest('hex');
  } catch {
    // Absent or unreadable capture: the CLI's own read refusal is under test.
  }
  return spawnCliFrom(root, file, dbPath, ...args, `--capture-sha256=${pin}`);
}

async function spawnCliFrom(root: string, file: string, dbPath: string, ...args: string[]) {
  const child = Bun.spawn([process.execPath, 'run', join(APP_ROOT, 'src', file), ...args], {
    cwd: root,
    env: { ...process.env, DB_PATH: dbPath },
    stdout: 'pipe',
    stderr: 'pipe',
  });
  const [exitCode, stdout, stderr] = await Promise.all([
    child.exited,
    new Response(child.stdout).text(),
    new Response(child.stderr).text(),
  ]);
  return { exitCode, stdout, stderr };
}

function migrationLedgerAt(dbPath: string): { name: string; hash: string; created_at: number }[] {
  const sqlite = openDatabase(dbPath);
  try {
    const exists = sqlite
      .query<{ name: string }, []>(
        "SELECT name FROM sqlite_master WHERE type = 'table' AND name = '__drizzle_migrations'",
      )
      .get();
    if (exists === null) return [];
    return sqlite
      .query<{ name: string; hash: string; created_at: number }, []>(
        'SELECT name, hash, created_at FROM __drizzle_migrations ORDER BY created_at, name',
      )
      .all();
  } finally {
    sqlite.close();
  }
}

function addMigration(root: string, name: string, up: string, down: string): void {
  const folder = join(root, 'drizzle', name);
  mkdirSync(folder);
  writeFileSync(join(folder, 'migration.sql'), up);
  writeFileSync(join(folder, 'down.sql'), down);
}

function schemaAt(dbPath: string): string[] {
  const sqlite = openDatabase(dbPath);
  try {
    return sqlite
      .query<{ sql: string | null }, []>(
        `SELECT sql FROM sqlite_master
         WHERE sql IS NOT NULL AND name NOT LIKE 'sqlite_%'
         ORDER BY type, name`,
      )
      .all()
      .flatMap((row) => (row.sql === null ? [] : [row.sql]));
  } finally {
    sqlite.close();
  }
}

function tableRowsAt(dbPath: string): unknown {
  const sqlite = openDatabase(dbPath);
  try {
    return sqlite
      .query<{ name: string }, []>(
        "SELECT name FROM sqlite_master WHERE type='table' ORDER BY name",
      )
      .all()
      .map(({ name }) => ({
        name,
        rows: sqlite.query(`SELECT * FROM "${name.replaceAll('"', '""')}"`).all(),
      }));
  } finally {
    sqlite.close();
  }
}

async function prepareIntegrityFixture(
  names: {
    baseline: string;
    first: string;
    second: string;
  } = {
    baseline: '20260101000000_baseline',
    first: '20260101000001_add_first',
    second: '20260101000002_add_second',
  },
): Promise<{
  root: string;
  dbPath: string;
  capturePath: string;
  identity: string[];
  baseline: string;
  first: string;
  second: string;
  captured: {
    format: string;
    version: number;
    target: string;
    attempt: string;
    candidate: string;
    applied: { name: string; hash: string }[];
    pending: { name: string; hash: string; downHash: string }[];
  };
}> {
  const root = mkdtempSync(join(tmpdir(), 'wbs-migration-set-integrity-'));
  roots.push(root);
  const dbPath = join(root, 'plan.db');
  const capturePath = join(root, 'capture.json');
  const { baseline, first, second } = names;
  mkdirSync(join(root, 'drizzle'));
  addMigration(
    root,
    baseline,
    'CREATE TABLE baseline_table (id text);',
    'DROP TABLE baseline_table;',
  );
  runMigrations(dbPath, join(root, 'drizzle'));
  addMigration(root, first, 'CREATE TABLE first_table (id text);', 'DROP TABLE first_table;');
  addMigration(root, second, 'CREATE TABLE second_table (id text);', 'DROP TABLE second_table;');
  const identity = ['--target=wbs-be-01', '--attempt=integrity-test', '--candidate=cafebabe'];
  const capture = await runCliFrom(root, 'migrate-status-cli.ts', dbPath, '--capture', ...identity);
  expect(capture.exitCode).toBe(0);
  writeFileSync(capturePath, capture.stdout);
  const captured = JSON.parse(capture.stdout) as {
    format: string;
    version: number;
    target: string;
    attempt: string;
    candidate: string;
    applied: { name: string; hash: string }[];
    pending: { name: string; hash: string; downHash: string }[];
  };
  expect(captured.applied.map((entry) => entry.name)).toEqual([baseline]);
  expect(captured.pending.map((entry) => entry.name)).toEqual([first, second]);
  return { root, dbPath, capturePath, identity, baseline, first, second, captured };
}

async function restoreFixture(fixture: Awaited<ReturnType<typeof prepareIntegrityFixture>>) {
  return runCliFrom(
    fixture.root,
    'migrate-down-cli.ts',
    fixture.dbPath,
    `--capture-file=${fixture.capturePath}`,
    ...fixture.identity,
  );
}

describe('migration deploy entrypoints', () => {
  for (const enabled of [true, false]) {
    it(`capture-file ${enabled ? 'refuses enabled-empty' : 'admits dormant'} activation before reversing newer additions`, async () => {
      const root = mkdtempSync(join(tmpdir(), 'wbs-activation-capture-'));
      roots.push(root);
      const dbPath = join(root, 'plan.db');
      const candidate = copyCliMigrations(root, INITIAL_ACCESS);
      const baseline = join(root, 'baseline');
      mkdirSync(baseline);
      runMigrations(dbPath, copyRecoveryPrefix(baseline, EXTERNAL_DEPENDENCIES));
      const baselineLedger = migrationLedgerAt(dbPath);
      const identity = [
        '--target=wbs-be-01',
        '--attempt=activation-refusal',
        '--candidate=fixture',
      ];
      const captured = await runCliFrom(
        root,
        'migrate-status-cli.ts',
        dbPath,
        '--capture',
        ...identity,
      );
      expect(captured.exitCode).toBe(0);
      const capturePath = join(root, 'capture.json');
      writeFileSync(capturePath, captured.stdout);
      runMigrations(dbPath, candidate);
      if (enabled) {
        // Persist a valid enabled receipt in the original namespace without creating any edges.
        const sqlite = openDatabase(dbPath);
        try {
          sqlite.run(
            'INSERT INTO cross_project_dependency_activation_receipt (id,receipt) VALUES (1,?)',
            [
              JSON.stringify({
                protocol: 'wbs-dependency-activation',
                version: 1,
                activationId: 'synthetic-storage-fixture',
                databaseIdentity: 'isolated-test-database',
                candidateImage: `fixture@sha256:${'a'.repeat(64)}`,
                rollbackImage: `fixture@sha256:${'b'.repeat(64)}`,
                participantProofSha256: 'c'.repeat(64),
                migrationCaptureSha256: 'd'.repeat(64),
                activatedAt: 1,
              }),
            ],
          );
          sqlite.run("UPDATE cross_project_dependency_activation SET state='ENABLED' WHERE id=1");
        } finally {
          sqlite.close();
        }
      }
      const beforeSchema = schemaAt(dbPath);
      const beforeLedger = migrationLedgerAt(dbPath);
      const beforeRows = tableRowsAt(dbPath);
      const refused = await runCliFrom(
        root,
        'migrate-down-cli.ts',
        dbPath,
        `--capture-file=${capturePath}`,
        ...identity,
      );
      if (enabled) {
        expect(refused.exitCode).not.toBe(0);
        expect(refused.stderr).toContain('dependency activation requires compatible recovery');
        expect(schemaAt(dbPath)).toEqual(beforeSchema);
        expect(migrationLedgerAt(dbPath)).toEqual(beforeLedger);
        expect(tableRowsAt(dbPath)).toEqual(beforeRows);
      } else {
        expect(refused.exitCode).toBe(0);
        expect(migrationLedgerAt(dbPath)).toEqual(baselineLedger);
        const repeated = await runCliFrom(
          root,
          'migrate-down-cli.ts',
          dbPath,
          `--capture-file=${capturePath}`,
          ...identity,
        );
        expect(repeated.exitCode).toBe(0);
        expect(repeated.stdout).toContain('(already restored)');
        expect(migrationLedgerAt(dbPath)).toEqual(baselineLedger);
      }
    }, 60_000);
  }

  it('refuses exact-set down without the original capture digest', async () => {
    const fixture = await prepareIntegrityFixture();
    const before = migrationLedgerAt(fixture.dbPath);
    const refused = await spawnCliFrom(
      fixture.root,
      'migrate-down-cli.ts',
      fixture.dbPath,
      `--capture-file=${fixture.capturePath}`,
      ...fixture.identity,
    );
    expect(refused.exitCode).toBe(1);
    expect(refused.stderr).toContain('--capture-file requires --capture-sha256');
    expect(migrationLedgerAt(fixture.dbPath)).toEqual(before);
  });

  it('advertises exact-set capabilities without a database or DB_PATH', async () => {
    const root = mkdtempSync(join(tmpdir(), 'wbs-migration-capability-'));
    roots.push(root);
    const absent = join(root, 'absent.db');
    const advertised = await runCli('migrate-capabilities-cli.ts', absent);
    expect(advertised.exitCode).toBe(0);
    expect(advertised.stderr).toBe('');
    expect(JSON.parse(advertised.stdout)).toEqual({
      protocol: 'wbs-migration',
      version: 1,
      capabilities: ['capture-v1', 'restore-v1-sha256'],
    });
    expect(existsSync(absent)).toBe(false);
    const env = { ...process.env };
    delete env['DB_PATH'];
    const withoutPath = Bun.spawnSync({
      cmd: [process.execPath, 'run', join(APP_ROOT, 'src', 'migrate-capabilities-cli.ts')],
      cwd: root,
      env,
      stdout: 'pipe',
      stderr: 'pipe',
    });
    expect(withoutPath.exitCode).toBe(0);
    expect(withoutPath.stdout.toString()).toBe(advertised.stdout);
    expect(existsSync(join(root, 'drizzle'))).toBe(false);
  });

  it('refuses unexpected capability arguments before any database access', async () => {
    const root = mkdtempSync(join(tmpdir(), 'wbs-migration-capability-args-'));
    roots.push(root);
    const absent = join(root, 'absent.db');
    const refused = await runCli('migrate-capabilities-cli.ts', absent, '--to=none');
    expect(refused.exitCode).not.toBe(0);
    expect(refused.stdout).toBe('');
    expect(refused.stderr).toContain('migration capability CLI accepts no arguments');
    expect(existsSync(absent)).toBe(false);
  });

  it('backs its advertised exact-set protocol with the real capture and digest-pinned down CLIs', async () => {
    const advertised = await runCli('migrate-capabilities-cli.ts', '/missing-capability.db');
    expect(advertised.exitCode).toBe(0);
    expect(JSON.parse(advertised.stdout)).toEqual({
      protocol: 'wbs-migration',
      version: 1,
      capabilities: ['capture-v1', 'restore-v1-sha256'],
    });
    const fixture = await prepareIntegrityFixture({
      baseline: '20261005110000_newer_baseline',
      first: '20261001020000_older_candidate',
      second: '20261002020000_older_second',
    });
    const baselineDb = openDatabase(fixture.dbPath);
    baselineDb.run("INSERT INTO baseline_table(id) VALUES ('retained')");
    baselineDb.close();
    const original = readFileSync(fixture.capturePath);
    const pinned = createHash('sha256').update(original).digest('hex');
    runMigrations(fixture.dbPath, join(fixture.root, 'drizzle'));
    const migrated = migrationLedgerAt(fixture.dbPath);
    const migratedSchema = schemaAt(fixture.dbPath);
    writeFileSync(fixture.capturePath, `${original.toString('utf8')} `);
    const rejected = await runCliFrom(
      fixture.root,
      'migrate-down-cli.ts',
      fixture.dbPath,
      `--capture-file=${fixture.capturePath}`,
      `--capture-sha256=${pinned}`,
      ...fixture.identity,
    );
    expect(rejected.exitCode).not.toBe(0);
    expect(rejected.stderr).toContain('migration capture SHA-256 differs');
    expect(migrationLedgerAt(fixture.dbPath)).toEqual(migrated);
    expect(schemaAt(fixture.dbPath)).toEqual(migratedSchema);
    writeFileSync(fixture.capturePath, original);
    const restored = await runCliFrom(
      fixture.root,
      'migrate-down-cli.ts',
      fixture.dbPath,
      `--capture-file=${fixture.capturePath}`,
      `--capture-sha256=${pinned}`,
      ...fixture.identity,
    );
    expect(restored.exitCode).toBe(0);
    expect(migrationLedgerAt(fixture.dbPath).map(({ name, hash }) => ({ name, hash }))).toEqual(
      fixture.captured.applied,
    );
    expect(schemaAt(fixture.dbPath)).toContain('CREATE TABLE baseline_table (id text)');
    expect(schemaAt(fixture.dbPath)).not.toContain('CREATE TABLE first_table (id text)');
    const restoredDb = openDatabase(fixture.dbPath);
    expect(restoredDb.query<{ id: string }, []>('SELECT id FROM baseline_table').all()).toEqual([
      { id: 'retained' },
    ]);
    restoredDb.close();
  }, 60_000);

  it('restores an older newly introduced migration after a newer shared-people baseline', async () => {
    const root = mkdtempSync(join(tmpdir(), 'wbs-migration-set-cli-'));
    roots.push(root);
    const dbPath = join(root, 'plan.db');
    const migrations = copyCliMigrations(root, INITIAL_ACCESS);
    const capturePath = join(root, 'capture.json');
    const candidateName = '20261001020000_older_candidate_probe';
    runMigrations(dbPath, migrations);
    const baselineLedger = migrationLedgerAt(dbPath);
    expect(baselineLedger.at(-1)?.name).toBe(INITIAL_ACCESS);
    const baselineSchema = schemaAt(dbPath);
    const sqlite = openDatabase(dbPath);
    try {
      sqlite.run(
        "INSERT INTO users (id,username,password_hash,created_at) VALUES ('sentinel','owner','x',1)",
      );
    } finally {
      sqlite.close();
    }

    addMigration(
      root,
      candidateName,
      'CREATE TABLE older_candidate_probe (id text PRIMARY KEY);',
      'DROP TABLE older_candidate_probe;',
    );
    const identity = ['--target=wbs-be-01', '--attempt=abort-test', '--candidate=deadbeef'];
    const capture = await runCliFrom(
      root,
      'migrate-status-cli.ts',
      dbPath,
      '--capture',
      ...identity,
    );
    expect(capture.exitCode).toBe(0);
    const captured: unknown = JSON.parse(capture.stdout);
    expect(captured).toMatchObject({
      format: 'applied-migration-set',
      version: 1,
      target: 'wbs-be-01',
      attempt: 'abort-test',
      candidate: 'deadbeef',
      applied: baselineLedger.map(({ name, hash }) => ({ name, hash })),
      pending: [{ name: candidateName }],
    });
    writeFileSync(capturePath, capture.stdout);

    expect(await runCliFrom(root, 'migrate-cli.ts', dbPath)).toEqual({
      exitCode: 0,
      stdout: 'migrations applied\n',
      stderr: '',
    });
    expect(schemaAt(dbPath).some((ddl) => ddl.includes('older_candidate_probe'))).toBe(true);
    expect(migrationLedgerAt(dbPath)).toHaveLength(baselineLedger.length + 1);

    const restored = await runCliFrom(
      root,
      'migrate-down-cli.ts',
      dbPath,
      `--capture-file=${capturePath}`,
      ...identity,
    );
    expect(restored.exitCode).toBe(0);
    expect(restored.stderr).toBe('');
    expect(restored.stdout).toContain(candidateName);
    expect(schemaAt(dbPath)).toEqual(baselineSchema);
    expect(migrationLedgerAt(dbPath)).toEqual(baselineLedger);
    const after = openDatabase(dbPath);
    try {
      expect(after.query("SELECT id FROM users WHERE id = 'sentinel'").all()).toEqual([
        { id: 'sentinel' },
      ]);
    } finally {
      after.close();
    }
  }, 60_000);

  it('preserves an older migration already captured and repeats exact restoration safely', async () => {
    const root = mkdtempSync(join(tmpdir(), 'wbs-migration-set-preserve-'));
    roots.push(root);
    const dbPath = join(root, 'plan.db');
    const capturePath = join(root, 'capture.json');
    const lifecycle = '20261001020000_older_candidate_probe';
    const addition = '20991012010000_add_after_lifecycle';
    const migrations = copyCliMigrations(root, INITIAL_ACCESS);
    addMigration(
      root,
      lifecycle,
      'CREATE TABLE older_candidate_probe (id text PRIMARY KEY);',
      'DROP TABLE older_candidate_probe;',
    );
    runMigrations(dbPath, migrations);
    const sqlite = openDatabase(dbPath);
    try {
      sqlite.run("INSERT INTO older_candidate_probe (id) VALUES ('retained')");
    } finally {
      sqlite.close();
    }
    const baseline = migrationLedgerAt(dbPath);
    addMigration(
      root,
      addition,
      'CREATE TABLE after_lifecycle (id text PRIMARY KEY);',
      'DROP TABLE after_lifecycle;',
    );
    const identity = ['--target=wbs-be-01', '--attempt=preserve-test', '--candidate=feedbeef'];
    const capture = await runCliFrom(
      root,
      'migrate-status-cli.ts',
      dbPath,
      '--capture',
      ...identity,
    );
    expect(capture.exitCode).toBe(0);
    const captured: unknown = JSON.parse(capture.stdout);
    expect(captured).toMatchObject({
      applied: baseline.map(({ name, hash }) => ({ name, hash })),
      pending: [{ name: addition }],
    });
    writeFileSync(capturePath, capture.stdout);
    expect((await runCliFrom(root, 'migrate-cli.ts', dbPath)).exitCode).toBe(0);
    const args = [`--capture-file=${capturePath}`, ...identity];
    expect((await runCliFrom(root, 'migrate-down-cli.ts', dbPath, ...args)).stdout).toContain(
      addition,
    );
    expect(migrationLedgerAt(dbPath)).toEqual(baseline);
    const restored = openDatabase(dbPath);
    try {
      expect(restored.query('SELECT id FROM older_candidate_probe').all()).toEqual([
        { id: 'retained' },
      ]);
      expect(
        restored.query("SELECT name FROM sqlite_master WHERE name = 'after_lifecycle'").all(),
      ).toEqual([]);
    } finally {
      restored.close();
    }
    expect((await runCliFrom(root, 'migrate-down-cli.ts', dbPath, ...args)).stdout).toContain(
      '(already restored)',
    );
    expect(migrationLedgerAt(dbPath)).toEqual(baseline);
  }, 60_000);

  it('restores an explicitly empty captured set', async () => {
    const root = mkdtempSync(join(tmpdir(), 'wbs-migration-set-empty-'));
    roots.push(root);
    const dbPath = join(root, 'plan.db');
    const capturePath = join(root, 'capture.json');
    const candidate = '20260101000000_add_first';
    mkdirSync(join(root, 'drizzle'));
    addMigration(
      root,
      candidate,
      'CREATE TABLE first_migration (id text PRIMARY KEY);',
      'DROP TABLE first_migration;',
    );
    openDatabase(dbPath).close();
    const identity = ['--target=wbs-be-01', '--attempt=empty-test', '--candidate=cafebabe'];
    const capture = await runCliFrom(
      root,
      'migrate-status-cli.ts',
      dbPath,
      '--capture',
      ...identity,
    );
    expect(capture.exitCode).toBe(0);
    expect(JSON.parse(capture.stdout)).toMatchObject({
      applied: [],
      pending: [{ name: candidate }],
    });
    writeFileSync(capturePath, capture.stdout);
    expect((await runCliFrom(root, 'migrate-cli.ts', dbPath)).exitCode).toBe(0);
    expect(migrationLedgerAt(dbPath)).toHaveLength(1);
    expect(
      (
        await runCliFrom(
          root,
          'migrate-down-cli.ts',
          dbPath,
          `--capture-file=${capturePath}`,
          ...identity,
        )
      ).exitCode,
    ).toBe(0);
    expect(migrationLedgerAt(dbPath)).toEqual([]);
    expect(schemaAt(dbPath).some((ddl) => ddl.includes('first_migration'))).toBe(false);
  }, 60_000);

  it('refuses capture when its database is absent without creating a file', async () => {
    const root = mkdtempSync(join(tmpdir(), 'wbs-migration-set-missing-'));
    roots.push(root);
    const dbPath = join(root, 'absent.db');
    cpSync(MIGRATIONS, join(root, 'drizzle'), { recursive: true });
    const capture = await runCliFrom(
      root,
      'migrate-status-cli.ts',
      dbPath,
      '--capture',
      '--target=wbs-be-01',
      '--attempt=missing-test',
      '--candidate=cafebabe',
    );
    expect(capture.exitCode).not.toBe(0);
    expect(capture.stdout).toBe('');
    expect(readdirSync(root)).not.toContain('absent.db');
  }, 60_000);

  it('refuses a zero-error down script when the ledger still records the addition', async () => {
    const root = mkdtempSync(join(tmpdir(), 'wbs-migration-set-ledger-fault-'));
    roots.push(root);
    const dbPath = join(root, 'plan.db');
    const capturePath = join(root, 'capture.json');
    const candidate = '20260101000000_add_candidate';
    mkdirSync(join(root, 'drizzle'));
    addMigration(
      root,
      candidate,
      'CREATE TABLE candidate_table (id text);',
      'DROP TABLE candidate_table;',
    );
    openDatabase(dbPath).close();
    const identity = ['--target=wbs-be-01', '--attempt=ledger-test', '--candidate=cafebabe'];
    const capture = await runCliFrom(
      root,
      'migrate-status-cli.ts',
      dbPath,
      '--capture',
      ...identity,
    );
    expect(capture.exitCode).toBe(0);
    writeFileSync(capturePath, capture.stdout);
    expect((await runCliFrom(root, 'migrate-cli.ts', dbPath)).exitCode).toBe(0);
    const sqlite = openDatabase(dbPath);
    try {
      sqlite.run(`CREATE TRIGGER retain_candidate AFTER DELETE ON __drizzle_migrations
        WHEN old.name = '${candidate}' BEGIN
          INSERT INTO __drizzle_migrations (hash, created_at, name)
          VALUES (old.hash, old.created_at, old.name);
        END`);
    } finally {
      sqlite.close();
    }
    const refused = await runCliFrom(
      root,
      'migrate-down-cli.ts',
      dbPath,
      `--capture-file=${capturePath}`,
      ...identity,
    );
    expect(refused.exitCode).not.toBe(0);
    expect(refused.stderr).toContain('migration ledger differs from captured applied set');
    expect(migrationLedgerAt(dbPath).map((row) => row.name)).toEqual([candidate]);
  }, 60_000);

  it('refuses conflicting exact-set and legacy rollback modes before changing the ledger', async () => {
    const root = mkdtempSync(join(tmpdir(), 'wbs-migration-set-conflict-'));
    roots.push(root);
    const dbPath = join(root, 'plan.db');
    const capturePath = join(root, 'capture.json');
    const candidate = '20260101000000_add_candidate';
    mkdirSync(join(root, 'drizzle'));
    addMigration(
      root,
      candidate,
      'CREATE TABLE candidate_table (id text);',
      'DROP TABLE candidate_table;',
    );
    openDatabase(dbPath).close();
    const identity = ['--target=wbs-be-01', '--attempt=mixed-test', '--candidate=cafebabe'];
    const capture = await runCliFrom(
      root,
      'migrate-status-cli.ts',
      dbPath,
      '--capture',
      ...identity,
    );
    expect(capture.exitCode).toBe(0);
    writeFileSync(capturePath, capture.stdout);
    expect((await runCliFrom(root, 'migrate-cli.ts', dbPath)).exitCode).toBe(0);
    const before = migrationLedgerAt(dbPath);

    const refused = await runCliFrom(
      root,
      'migrate-down-cli.ts',
      dbPath,
      `--capture-file=${capturePath}`,
      '--to=none',
      ...identity,
    );
    expect(refused.exitCode).not.toBe(0);
    expect(refused.stderr).toContain('mutually exclusive');
    expect(migrationLedgerAt(dbPath)).toEqual(before);
    expect(schemaAt(dbPath).some((ddl) => ddl.includes('candidate_table'))).toBe(true);
  }, 60_000);

  it('refuses duplicate capture identity flags before reading the database', async () => {
    const root = mkdtempSync(join(tmpdir(), 'wbs-migration-set-duplicate-'));
    roots.push(root);
    const dbPath = join(root, 'plan.db');
    mkdirSync(join(root, 'drizzle'));
    addMigration(
      root,
      '20260101000000_add_candidate',
      'CREATE TABLE candidate_table (id text);',
      'DROP TABLE candidate_table;',
    );
    openDatabase(dbPath).close();
    const refused = await runCliFrom(
      root,
      'migrate-status-cli.ts',
      dbPath,
      '--capture',
      '--target=wbs-be-01',
      '--target=other',
      '--attempt=duplicate-test',
      '--candidate=cafebabe',
    );
    expect(refused.exitCode).not.toBe(0);
    expect(refused.stderr).toContain('duplicate --target');
    expect(migrationLedgerAt(dbPath)).toEqual([]);
  }, 60_000);

  it('refuses reordered pending migrations before one down script can commit', async () => {
    const root = mkdtempSync(join(tmpdir(), 'wbs-migration-set-order-'));
    roots.push(root);
    const dbPath = join(root, 'plan.db');
    const capturePath = join(root, 'capture.json');
    const first = '20260101000000_add_first';
    const second = '20260101000001_add_second';
    mkdirSync(join(root, 'drizzle'));
    addMigration(
      root,
      first,
      'CREATE TABLE first_candidate (id text);',
      'DROP TABLE first_candidate;',
    );
    addMigration(
      root,
      second,
      'CREATE TABLE second_candidate (id text);',
      "INSERT INTO first_candidate (id) VALUES ('cleanup');\n--> statement-breakpoint\nDROP TABLE second_candidate;",
    );
    openDatabase(dbPath).close();
    const identity = ['--target=wbs-be-01', '--attempt=order-test', '--candidate=cafebabe'];
    const capture = await runCliFrom(
      root,
      'migrate-status-cli.ts',
      dbPath,
      '--capture',
      ...identity,
    );
    expect(capture.exitCode).toBe(0);
    const parsed: unknown = JSON.parse(capture.stdout);
    if (
      typeof parsed !== 'object' ||
      parsed === null ||
      !('pending' in parsed) ||
      !Array.isArray(parsed.pending)
    ) {
      throw new Error('capture does not contain pending migrations');
    }
    const pending = parsed.pending as unknown[];
    writeFileSync(capturePath, JSON.stringify({ ...parsed, pending: [...pending].reverse() }));
    expect((await runCliFrom(root, 'migrate-cli.ts', dbPath)).exitCode).toBe(0);
    const before = migrationLedgerAt(dbPath);
    const refused = await runCliFrom(
      root,
      'migrate-down-cli.ts',
      dbPath,
      `--capture-file=${capturePath}`,
      ...identity,
    );
    expect(refused.exitCode).not.toBe(0);
    expect(migrationLedgerAt(dbPath)).toEqual(before);
    expect(schemaAt(dbPath).some((ddl) => ddl.includes('first_candidate'))).toBe(true);
    expect(schemaAt(dbPath).some((ddl) => ddl.includes('second_candidate'))).toBe(true);
    expect(refused.stderr).toContain('pending migration order');
  }, 60_000);

  it('resumes exact restoration after one down script and ledger deletion committed', async () => {
    const root = mkdtempSync(join(tmpdir(), 'wbs-migration-set-resume-'));
    roots.push(root);
    const dbPath = join(root, 'plan.db');
    const capturePath = join(root, 'capture.json');
    const first = '20991012010000_first_after_baseline';
    const second = '20991012020000_second_after_baseline';
    runMigrations(dbPath, copyCliMigrations(root, INITIAL_ACCESS));
    const baseline = migrationLedgerAt(dbPath);
    addMigration(root, first, 'CREATE TABLE first_after (id text);', 'DROP TABLE first_after;');
    addMigration(root, second, 'CREATE TABLE second_after (id text);', 'DROP TABLE second_after;');
    const identity = ['--target=wbs-be-01', '--attempt=resume-test', '--candidate=cafebabe'];
    const capture = await runCliFrom(
      root,
      'migrate-status-cli.ts',
      dbPath,
      '--capture',
      ...identity,
    );
    expect(capture.exitCode).toBe(0);
    writeFileSync(capturePath, capture.stdout);
    expect((await runCliFrom(root, 'migrate-cli.ts', dbPath)).exitCode).toBe(0);
    expect(
      (await runCliFrom(root, 'migrate-down-cli.ts', dbPath, `--to=${first}`)).stdout,
    ).toContain(second);
    const resumed = await runCliFrom(
      root,
      'migrate-down-cli.ts',
      dbPath,
      `--capture-file=${capturePath}`,
      ...identity,
    );
    expect(resumed.exitCode).toBe(0);
    expect(resumed.stdout).toContain(first);
    expect(resumed.stdout).not.toContain(second);
    expect(migrationLedgerAt(dbPath)).toEqual(baseline);
    expect(schemaAt(dbPath).some((ddl) => ddl.includes('first_after'))).toBe(false);
    expect(schemaAt(dbPath).some((ddl) => ddl.includes('second_after'))).toBe(false);
  }, 60_000);

  it('refuses a missing capture before reversing either applied addition', async () => {
    const fixture = await prepareIntegrityFixture();
    expect((await runCliFrom(fixture.root, 'migrate-cli.ts', fixture.dbPath)).exitCode).toBe(0);
    const before = migrationLedgerAt(fixture.dbPath);
    rmSync(fixture.capturePath);
    const refused = await restoreFixture(fixture);
    expect(refused.exitCode).not.toBe(0);
    expect(refused.stderr).toContain('ENOENT');
    expect(migrationLedgerAt(fixture.dbPath)).toEqual(before);
  }, 60_000);

  it('refuses an unreadable capture in a nonprivileged CLI process', async () => {
    if (process.getuid?.() === 0)
      throw new Error('unreadability proof needs a nonprivileged runner');
    const fixture = await prepareIntegrityFixture();
    expect((await runCliFrom(fixture.root, 'migrate-cli.ts', fixture.dbPath)).exitCode).toBe(0);
    const before = migrationLedgerAt(fixture.dbPath);
    chmodSync(fixture.capturePath, 0o000);
    const refused = await restoreFixture(fixture);
    expect(refused.exitCode).not.toBe(0);
    expect(refused.stderr).toContain('EACCES');
    expect(migrationLedgerAt(fixture.dbPath)).toEqual(before);
  }, 60_000);

  it.each([
    ['malformed JSON', '{'],
    ['unsupported capture version', { version: 2 }],
    ['duplicate migration identity', { pending: 'duplicate' }],
  ])(
    'refuses %s before reversing an addition',
    async (label, mutation) => {
      const fixture = await prepareIntegrityFixture();
      expect((await runCliFrom(fixture.root, 'migrate-cli.ts', fixture.dbPath)).exitCode).toBe(0);
      const before = migrationLedgerAt(fixture.dbPath);
      const contents =
        typeof mutation === 'string'
          ? mutation
          : JSON.stringify({
              ...fixture.captured,
              ...mutation,
              applied:
                'pending' in mutation && mutation.pending === 'duplicate'
                  ? [fixture.captured.applied[0], fixture.captured.applied[0]]
                  : fixture.captured.applied,
              pending: fixture.captured.pending,
            });
      writeFileSync(fixture.capturePath, contents);
      const refused = await restoreFixture(fixture);
      expect(refused.exitCode).not.toBe(0);
      expect(migrationLedgerAt(fixture.dbPath)).toEqual(before);
      expect(schemaAt(fixture.dbPath).some((ddl) => ddl.includes('first_table'))).toBe(true);
      expect(schemaAt(fixture.dbPath).some((ddl) => ddl.includes('second_table'))).toBe(true);
    },
    60_000,
  );

  it.each(['target', 'attempt', 'candidate'] as const)(
    'refuses a capture belonging to another %s before reversing an addition',
    async (field) => {
      const fixture = await prepareIntegrityFixture();
      expect((await runCliFrom(fixture.root, 'migrate-cli.ts', fixture.dbPath)).exitCode).toBe(0);
      const before = migrationLedgerAt(fixture.dbPath);
      writeFileSync(fixture.capturePath, JSON.stringify({ ...fixture.captured, [field]: 'other' }));
      const refused = await restoreFixture(fixture);
      expect(refused.exitCode).not.toBe(0);
      expect(refused.stderr).toContain('another target, attempt or candidate');
      expect(migrationLedgerAt(fixture.dbPath)).toEqual(before);
    },
    60_000,
  );

  it('refuses an unexpected applied migration before reversing a candidate', async () => {
    const fixture = await prepareIntegrityFixture();
    expect((await runCliFrom(fixture.root, 'migrate-cli.ts', fixture.dbPath)).exitCode).toBe(0);
    const sqlite = openDatabase(fixture.dbPath);
    try {
      sqlite.run(
        "INSERT INTO __drizzle_migrations (hash, created_at, name) VALUES (?, ?, 'other_migration')",
        ['a'.repeat(64), 20260101000003],
      );
    } finally {
      sqlite.close();
    }
    const before = migrationLedgerAt(fixture.dbPath);
    const refused = await restoreFixture(fixture);
    expect(refused.exitCode).not.toBe(0);
    expect(migrationLedgerAt(fixture.dbPath)).toEqual(before);
    expect(refused.stderr).toContain('unexpected or changed migration other_migration');
  }, 60_000);

  it('refuses a changed pending ledger identity before reversing either candidate', async () => {
    const fixture = await prepareIntegrityFixture();
    expect((await runCliFrom(fixture.root, 'migrate-cli.ts', fixture.dbPath)).exitCode).toBe(0);
    const sqlite = openDatabase(fixture.dbPath);
    try {
      sqlite.run('UPDATE __drizzle_migrations SET hash = ? WHERE name = ?', [
        'c'.repeat(64),
        fixture.first,
      ]);
    } finally {
      sqlite.close();
    }
    const before = migrationLedgerAt(fixture.dbPath);
    const refused = await restoreFixture(fixture);
    expect(refused.exitCode).not.toBe(0);
    expect(migrationLedgerAt(fixture.dbPath)).toEqual(before);
    expect(schemaAt(fixture.dbPath).some((ddl) => ddl.includes('second_table'))).toBe(true);
    expect(refused.stderr).toContain(`unexpected or changed migration ${fixture.first}`);
  }, 60_000);

  it('refuses capture when the applied baseline ledger has duplicate names', async () => {
    const fixture = await prepareIntegrityFixture();
    const sqlite = openDatabase(fixture.dbPath);
    try {
      sqlite.run(
        'INSERT INTO __drizzle_migrations (hash, created_at, name) SELECT hash, created_at, name FROM __drizzle_migrations WHERE name = ?',
        [fixture.baseline],
      );
    } finally {
      sqlite.close();
    }
    const before = migrationLedgerAt(fixture.dbPath);
    const refused = await runCliFrom(
      fixture.root,
      'migrate-status-cli.ts',
      fixture.dbPath,
      '--capture',
      ...fixture.identity,
    );
    expect(refused.exitCode).not.toBe(0);
    expect(refused.stdout).toBe('');
    expect(refused.stderr).toContain(`duplicate applied migration ${fixture.baseline}`);
    expect(migrationLedgerAt(fixture.dbPath)).toEqual(before);
  }, 60_000);

  it.each(['baseline', 'pending'] as const)(
    'refuses a duplicate observed %s ledger name before reversing either candidate',
    async (kind) => {
      const fixture = await prepareIntegrityFixture();
      expect((await runCliFrom(fixture.root, 'migrate-cli.ts', fixture.dbPath)).exitCode).toBe(0);
      const duplicated = kind === 'baseline' ? fixture.baseline : fixture.first;
      const sqlite = openDatabase(fixture.dbPath);
      try {
        sqlite.run(
          'INSERT INTO __drizzle_migrations (hash, created_at, name) SELECT hash, created_at, name FROM __drizzle_migrations WHERE name = ?',
          [duplicated],
        );
      } finally {
        sqlite.close();
      }
      const before = migrationLedgerAt(fixture.dbPath);
      const beforeSchema = schemaAt(fixture.dbPath);
      const refused = await restoreFixture(fixture);
      expect(refused.exitCode).not.toBe(0);
      expect(migrationLedgerAt(fixture.dbPath)).toEqual(before);
      expect(schemaAt(fixture.dbPath)).toEqual(beforeSchema);
      expect(refused.stderr).toContain(`duplicate applied migration ${duplicated}`);
    },
    60_000,
  );

  it('refuses a malformed captured migration hash before reversing an addition', async () => {
    const fixture = await prepareIntegrityFixture();
    expect((await runCliFrom(fixture.root, 'migrate-cli.ts', fixture.dbPath)).exitCode).toBe(0);
    const before = migrationLedgerAt(fixture.dbPath);
    writeFileSync(
      fixture.capturePath,
      JSON.stringify({
        ...fixture.captured,
        applied: [{ name: fixture.baseline, hash: 'not-a-sha256' }],
      }),
    );
    const refused = await restoreFixture(fixture);
    expect(refused.exitCode).not.toBe(0);
    expect(refused.stderr).toContain('Invalid string');
    expect(migrationLedgerAt(fixture.dbPath)).toEqual(before);
  }, 60_000);

  it.each(['missing', 'changed'] as const)(
    'refuses a %s captured baseline ledger identity before reversing a candidate',
    async (fault) => {
      const fixture = await prepareIntegrityFixture();
      expect((await runCliFrom(fixture.root, 'migrate-cli.ts', fixture.dbPath)).exitCode).toBe(0);
      const sqlite = openDatabase(fixture.dbPath);
      try {
        sqlite.run(
          fault === 'missing'
            ? 'DELETE FROM __drizzle_migrations WHERE name = ?'
            : 'UPDATE __drizzle_migrations SET hash = ? WHERE name = ?',
          fault === 'missing' ? [fixture.baseline] : ['b'.repeat(64), fixture.baseline],
        );
      } finally {
        sqlite.close();
      }
      const before = migrationLedgerAt(fixture.dbPath);
      const refused = await restoreFixture(fixture);
      expect(refused.exitCode).not.toBe(0);
      expect(migrationLedgerAt(fixture.dbPath)).toEqual(before);
      expect(refused.stderr).toContain(
        `captured migration ${fixture.baseline} is absent or changed`,
      );
    },
    60_000,
  );

  it.each(['migration.sql', 'down.sql'] as const)(
    'refuses changed %s bytes before reversing either candidate',
    async (script) => {
      const fixture = await prepareIntegrityFixture();
      expect((await runCliFrom(fixture.root, 'migrate-cli.ts', fixture.dbPath)).exitCode).toBe(0);
      const before = migrationLedgerAt(fixture.dbPath);
      const path = join(fixture.root, 'drizzle', fixture.first, script);
      writeFileSync(path, `${readFileSync(path, 'utf8')}\n-- changed after capture`);
      const refused = await restoreFixture(fixture);
      expect(refused.exitCode).not.toBe(0);
      expect(migrationLedgerAt(fixture.dbPath)).toEqual(before);
      expect(schemaAt(fixture.dbPath).some((ddl) => ddl.includes('second_table'))).toBe(true);
      expect(refused.stderr).toContain(script === 'down.sql' ? 'down script' : 'migration script');
    },
    60_000,
  );

  it.each(['migration.sql', 'down.sql'] as const)(
    'refuses missing %s before reversing either candidate',
    async (script) => {
      const fixture = await prepareIntegrityFixture();
      expect((await runCliFrom(fixture.root, 'migrate-cli.ts', fixture.dbPath)).exitCode).toBe(0);
      const before = migrationLedgerAt(fixture.dbPath);
      rmSync(join(fixture.root, 'drizzle', fixture.first, script));
      const refused = await restoreFixture(fixture);
      expect(refused.exitCode).not.toBe(0);
      expect(migrationLedgerAt(fixture.dbPath)).toEqual(before);
      expect(schemaAt(fixture.dbPath).some((ddl) => ddl.includes('second_table'))).toBe(true);
    },
    60_000,
  );

  it.each(['migration.sql', 'down.sql'] as const)(
    'refuses unreadable %s in a nonprivileged CLI before reversing either candidate',
    async (script) => {
      if (process.getuid?.() === 0)
        throw new Error('unreadability proof needs a nonprivileged runner');
      const fixture = await prepareIntegrityFixture();
      expect((await runCliFrom(fixture.root, 'migrate-cli.ts', fixture.dbPath)).exitCode).toBe(0);
      const before = migrationLedgerAt(fixture.dbPath);
      chmodSync(join(fixture.root, 'drizzle', fixture.first, script), 0o000);
      const refused = await restoreFixture(fixture);
      expect(refused.exitCode).not.toBe(0);
      expect(refused.stderr).toContain('EACCES');
      expect(migrationLedgerAt(fixture.dbPath)).toEqual(before);
      expect(schemaAt(fixture.dbPath).some((ddl) => ddl.includes('second_table'))).toBe(true);
    },
    60_000,
  );

  it('restores a partial forward application and repeats as a verified no-op', async () => {
    const fixture = await prepareIntegrityFixture();
    const firstOnly = join(fixture.root, 'first-only');
    mkdirSync(firstOnly);
    cpSync(join(fixture.root, 'drizzle', fixture.first), join(firstOnly, fixture.first), {
      recursive: true,
    });
    runMigrations(fixture.dbPath, firstOnly);
    expect(migrationLedgerAt(fixture.dbPath).map((row) => row.name)).toEqual([
      fixture.baseline,
      fixture.first,
    ]);
    const restored = await restoreFixture(fixture);
    expect(restored.exitCode).toBe(0);
    expect(restored.stdout).toContain(fixture.first);
    expect(restored.stdout).not.toContain(fixture.second);
    expect(migrationLedgerAt(fixture.dbPath).map((row) => row.name)).toEqual([fixture.baseline]);
    expect((await restoreFixture(fixture)).stdout).toContain('(already restored)');
  }, 60_000);

  it('rolls back a failed down statement and its ledger deletion, then retries with the same capture', async () => {
    const fixture = await prepareIntegrityFixture();
    const down = join(fixture.root, 'drizzle', fixture.first, 'down.sql');
    writeFileSync(
      down,
      "INSERT INTO first_table (id) VALUES ('marker');\n--> statement-breakpoint\nDROP TABLE missing_cleanup;\n--> statement-breakpoint\nDROP TABLE first_table;",
    );
    const recaptured = await runCliFrom(
      fixture.root,
      'migrate-status-cli.ts',
      fixture.dbPath,
      '--capture',
      ...fixture.identity,
    );
    expect(recaptured.exitCode).toBe(0);
    writeFileSync(fixture.capturePath, recaptured.stdout);
    expect((await runCliFrom(fixture.root, 'migrate-cli.ts', fixture.dbPath)).exitCode).toBe(0);
    const refused = await restoreFixture(fixture);
    expect(refused.exitCode).not.toBe(0);
    expect(refused.stderr).toContain(`rolling back ${fixture.first} failed`);
    expect(migrationLedgerAt(fixture.dbPath).map((row) => row.name)).toEqual([
      fixture.baseline,
      fixture.first,
    ]);
    const sqlite = openDatabase(fixture.dbPath);
    try {
      expect(sqlite.query('SELECT id FROM first_table').all()).toEqual([]);
      sqlite.run('CREATE TABLE missing_cleanup (id text)');
    } finally {
      sqlite.close();
    }
    const retried = await restoreFixture(fixture);
    expect(retried.exitCode).toBe(0);
    expect(migrationLedgerAt(fixture.dbPath).map((row) => row.name)).toEqual([fixture.baseline]);
  }, 60_000);

  it('refuses a changed baseline hash even when the restored migration names match', async () => {
    const fixture = await prepareIntegrityFixture();
    expect((await runCliFrom(fixture.root, 'migrate-cli.ts', fixture.dbPath)).exitCode).toBe(0);
    const alteredHash = '0'.repeat(64);
    const db = openDatabase(fixture.dbPath);
    try {
      db.run(`CREATE TRIGGER alter_remaining_hash AFTER DELETE ON __drizzle_migrations
        WHEN (SELECT COUNT(*) FROM __drizzle_migrations) = 1 BEGIN
          UPDATE __drizzle_migrations SET hash = '${alteredHash}';
        END`);
    } finally {
      db.close();
    }
    const refusal = await restoreFixture(fixture);
    expect(refusal.exitCode).not.toBe(0);
    expect(refusal.stderr).toContain('migration ledger differs from captured applied set');
    expect(fixture.captured.applied[0].hash).not.toBe(alteredHash);
    expect(migrationLedgerAt(fixture.dbPath).map(({ name, hash }) => ({ name, hash }))).toEqual([
      { name: fixture.baseline, hash: alteredHash },
    ]);
  }, 60_000);

  it('import the SQLite source runners without moving their app paths', () => {
    const expectedImports = new Map<string, readonly string[]>([
      ['migrate-cli.ts', ["from '@wbs/store-sqlite/migrate'"]],
      ['migrate-down-cli.ts', ["from '@wbs/store-sqlite/migrate-down'"]],
      [
        'migrate-status-cli.ts',
        ["from '@wbs/store-sqlite/db'", "from '@wbs/store-sqlite/migrate-down'"],
      ],
      [
        'backfill-step-codes-cli.ts',
        [
          "from '@wbs/store-sqlite/db'",
          "from '@wbs/store-sqlite/event-log'",
          "from '@wbs/store-sqlite/step-code-backfill'",
        ],
      ],
      [
        'typed-dependency-rollback-cli.ts',
        ["from '@wbs/store-sqlite/db'", "from '@wbs/store-sqlite/typed-dependency-rollback'"],
      ],
      [
        'work-item-status-facts-rollback-cli.ts',
        ["from '@wbs/store-sqlite/db'", "from '@wbs/store-sqlite/work-item-status-facts-rollback'"],
      ],
      [
        'space-rollback-cli.ts',
        ["from '@wbs/store-sqlite/db'", "from '@wbs/store-sqlite/space-rollback'"],
      ],
      [
        'work-package-rank-rollback-cli.ts',
        ["from '@wbs/store-sqlite/db'", "from '@wbs/store-sqlite/work-package-rank-rollback'"],
      ],
      [
        'step-node-attempt-rollback-cli.ts',
        ["from '@wbs/store-sqlite/db'", "from '@wbs/store-sqlite/step-node-attempt-rollback'"],
      ],
    ]);
    for (const [file, imports] of expectedImports) {
      const source = readFileSync(join(APP_ROOT, 'src', file), 'utf8');
      for (const expectedImport of imports) expect(source).toContain(expectedImport);
    }
  });

  it('applies, reports, and reverses the newest migration through the stable CLI paths', async () => {
    const root = mkdtempSync(join(tmpdir(), 'wbs-migration-cli-'));
    roots.push(root);
    const dbPath = join(root, 'plan.db');
    const latest = '20261206120000_add_organization_audit_vocabulary';
    const baseline = '20261118210000_add_step_retirements';
    migrateEmptyCatalogueFixture(
      { path: dbPath, directory: root, reportedAt: 1 },
      { hasUnknownOwner: false },
    );
    expect(migrationLedgerAt(dbPath).at(-1)?.name).toBe(latest);
    const prepared = await runCli('migrate-down-cli.ts', dbPath, `--to=${baseline}`);
    expect(prepared).toEqual({ exitCode: 0, stderr: '', stdout: `rolled back: ${latest}\n` });
    expect(migrationLedgerAt(dbPath).at(-1)?.name).toBe(baseline);
    const priorSchema = schemaAt(dbPath);

    // Proof: importing `@wbs/store-sqlite/migrate-missing` from migrate-cli.ts
    // made this production invocation exit 1 with `Cannot find module
    // '@wbs/store-sqlite/migrate-missing'` instead of applying `latest`.
    // Changing its folder from `./drizzle` to `../drizzle` separately made the
    // same invocation exit 1 with `ENOENT: scandir '../drizzle'`. Observed
    // 2026-09-10.
    const up = await runCli('migrate-cli.ts', dbPath);
    expect(up).toEqual({ exitCode: 0, stdout: 'migrations applied\n', stderr: '' });
    expect((await runCli('migrate-status-cli.ts', dbPath)).stdout.trim()).toBe(latest);

    const down = await runCli('migrate-down-cli.ts', dbPath, `--to=${baseline}`);
    expect(down.exitCode).toBe(0);
    expect(down.stderr).toBe('');
    expect(down.stdout).toContain(`rolled back: ${latest}`);
    expect(schemaAt(dbPath)).toEqual(priorSchema);
    expect((await runCli('migrate-status-cli.ts', dbPath)).stdout.trim()).toBe(baseline);
  }, 60_000);

  it('refuses to reverse add_claim over a claim after reversing the two binding migrations, each in its own transaction', async () => {
    const root = mkdtempSync(join(tmpdir(), 'wbs-claim-down-cli-'));
    roots.push(root);
    const dbPath = join(root, 'plan.db');
    const migrations = copyCliMigrations(root, INITIAL_ACCESS);
    runMigrations(dbPath, migrations);
    const sqlite = openDatabase(dbPath);
    try {
      sqlite.run("INSERT INTO users (id,username,password_hash,created_at) VALUES ('u','u','x',1)");
      sqlite.run(
        "INSERT INTO project (id,name,owner_id,revision,created_at) VALUES ('p','P','u',0,1)",
      );
      sqlite.run("INSERT INTO step (id,project_id,name,position) VALUES ('s','p','Dev',1)");
      sqlite.run(
        "INSERT INTO work_item (id,project_id,name,position,revision) VALUES ('w','p','W',1,0)",
      );
      sqlite.run("INSERT INTO person (id,name) VALUES ('claire','claire')");
      sqlite.run(
        "INSERT INTO claim (id,work_item_id,step_id,person_id,created_by) VALUES ('c','w','s','claire','u')",
      );
    } finally {
      sqlite.close();
    }
    const ledger = migrationLedgerAt(dbPath);
    // Proof: with down.sql's guard statements removed, this down exited 0 and
    // the claim table was gone with its row; watched 2026-10-19.
    const down = await runCliFrom(
      root,
      'migrate-down-cli.ts',
      dbPath,
      '--to=20261015110000_add_step_node_parallelism',
    );
    expect(down.exitCode).not.toBe(0);
    expect(down.stderr).toContain('claims exist');
    // The newer migrations reverse first, each in its own transaction,
    // so the guarded migration's refusal leaves them reversed.
    expect(migrationLedgerAt(dbPath)).toEqual(ledger.filter(({ name }) => name <= CLAIM));
    const after = openDatabase(dbPath);
    try {
      expect(after.query<{ id: string }, []>('SELECT id FROM claim').all()).toEqual([{ id: 'c' }]);
      after.run('DELETE FROM claim');
    } finally {
      after.close();
    }
    const empty = await runCliFrom(
      root,
      'migrate-down-cli.ts',
      dbPath,
      '--to=20261015110000_add_step_node_parallelism',
    );
    expect(empty.exitCode).toBe(0);
    expect(empty.stdout).toContain('rolled back: 20261019120000_add_claim');
    expect(schemaAt(dbPath).join('\n')).not.toContain('CREATE TABLE `claim`');
  }, 60_000);

  it('refuses to reverse add_resources while any resource row exists, then reverses and reapplies', async () => {
    const root = mkdtempSync(join(tmpdir(), 'wbs-resources-down-cli-'));
    roots.push(root);
    const dbPath = join(root, 'plan.db');
    const migrations = copyCliMigrations(root, INITIAL_ACCESS);
    runMigrations(dbPath, migrations);
    const sqlite = openDatabase(dbPath);
    try {
      sqlite.run("INSERT INTO users (id,username,password_hash,created_at) VALUES ('u','u','x',1)");
      sqlite.run(
        "INSERT INTO project (id,name,owner_id,revision,created_at) VALUES ('p','P','u',0,1)",
      );
      sqlite.run(
        "INSERT INTO work_item (id,project_id,name,position,revision) VALUES ('w','p','W',1,0)",
      );
      sqlite.run(
        "INSERT INTO resource (id,name,kind,unit_label) VALUES ('ram','h2puni ram','divisible','GB')",
      );
      sqlite.run(
        "INSERT INTO project_resource_capacity (project_id,resource_id,units) VALUES ('p','ram',32)",
      );
      sqlite.run(
        "INSERT INTO work_item_resource_demand (work_item_id,resource_id,units) VALUES ('w','ram',4)",
      );
    } finally {
      sqlite.close();
    }
    const ledger = migrationLedgerAt(dbPath);
    // Proof: with down.sql's guard statements removed, this down exited 0 and
    // the three tables were gone with their rows; watched 2026-10-20.
    const down = await runCliFrom(
      root,
      'migrate-down-cli.ts',
      dbPath,
      '--to=20261019120000_add_claim',
    );
    expect(down.exitCode).not.toBe(0);
    expect(down.stderr).toContain('resources exist');
    // The newer empty migrations reverse first before this guarded resource rollback.
    expect(migrationLedgerAt(dbPath)).toEqual(ledger.filter(({ name }) => name <= RESOURCES));
    const after = openDatabase(dbPath);
    try {
      after.run('DELETE FROM work_item_resource_demand');
      after.run('DELETE FROM project_resource_capacity');
    } finally {
      after.close();
    }
    const onlyResource = await runCliFrom(
      root,
      'migrate-down-cli.ts',
      dbPath,
      '--to=20261019120000_add_claim',
    );
    expect(onlyResource.exitCode).not.toBe(0);
    expect(onlyResource.stderr).toContain('resources exist');
    const cleared = openDatabase(dbPath);
    try {
      cleared.run('DELETE FROM resource');
    } finally {
      cleared.close();
    }
    const empty = await runCliFrom(
      root,
      'migrate-down-cli.ts',
      dbPath,
      '--to=20261019120000_add_claim',
    );
    expect(empty.exitCode).toBe(0);
    // The empty occupancy migration was reversed by the first, refused attempt.
    expect(empty.stdout).toContain('rolled back: 20261020120000_add_resources');
    const reversed = schemaAt(dbPath).join('\n');
    for (const table of [
      'resource',
      'resource_organization',
      'project_resource_capacity',
      'work_item_resource_demand',
    ])
      expect(reversed).not.toContain(`CREATE TABLE \`${table}\``);
    runMigrations(dbPath, migrations);
    expect(migrationLedgerAt(dbPath).at(-1)?.name).toBe(INITIAL_ACCESS);
    expect(schemaAt(dbPath).join('\n')).toContain('CREATE TABLE `work_item_resource_demand`');
  }, 60_000);

  it('previews organization selection read-only, and fails without a database', async () => {
    const root = mkdtempSync(join(tmpdir(), 'wbs-selection-preview-cli-'));
    roots.push(root);
    const dbPath = join(root, 'plan.db');
    runMigrations(dbPath, copyRecoveryPrefix(root, INITIAL_ACCESS));
    const previewed = await runCli('organization-selection-preview-cli.ts', dbPath);
    expect(previewed.exitCode).toBe(0);
    expect(JSON.parse(previewed.stdout)).toEqual({ marker: 'pre_activation', users: [] });
    const missing = await runCli('organization-selection-preview-cli.ts', join(root, 'none.db'));
    expect(missing.exitCode).not.toBe(0);
  }, 60_000);

  it('codes the steps an older release left uncoded, and codes nothing on a rerun', async () => {
    const root = mkdtempSync(join(tmpdir(), 'wbs-backfill-cli-'));
    roots.push(root);
    const dbPath = join(root, 'plan.db');
    runMigrations(dbPath, copyRecoveryPrefix(root, BEFORE_CATALOGUE));
    const sqlite = openDatabase(dbPath);
    try {
      sqlite.run(
        "INSERT INTO users (id, username, password_hash, created_at) VALUES ('u', 'owner', 'x', 1)",
      );
      sqlite.run("INSERT INTO organization (id,name,created_at) VALUES ('o','O',1)");
      seedPackage(sqlite);
      // The outgoing release's statement: it names no `code`.
      sqlite.run(
        "INSERT INTO step (id, work_package_id, name, position) VALUES ('s', 'p', 'Dev', 10)",
      );
    } finally {
      sqlite.close();
    }

    const first = await runCli('backfill-step-codes-cli.ts', dbPath);
    expect(first).toEqual({
      exitCode: 0,
      stdout: 'coded step s in work package p as dev\nstep codes backfilled: 1\n',
      stderr: '',
    });
    const again = await runCli('backfill-step-codes-cli.ts', dbPath);
    expect(again).toEqual({ exitCode: 0, stdout: 'step codes backfilled: 0\n', stderr: '' });
  }, 60_000);

  it('exits non-zero when the backfill cannot run', async () => {
    const root = mkdtempSync(join(tmpdir(), 'wbs-backfill-cli-'));
    roots.push(root);
    // An unmigrated file has no `step` table: the backfill must fail the
    // command, not report zero steps coded.
    const failed = await runCli('backfill-step-codes-cli.ts', join(root, 'empty.db'));
    expect(failed.exitCode).not.toBe(0);
    expect(failed.stderr).toContain('no such table: step');
  }, 60_000);

  it('saves, removes and restores spaces through the rollback CLI', async () => {
    const root = mkdtempSync(join(tmpdir(), 'wbs-spaces-cli-'));
    roots.push(root);
    const dbPath = join(root, 'plan.db');
    const savedPath = join(root, 'spaces.json');
    runMigrations(dbPath, copyRecoveryPrefix(root, BEFORE_CATALOGUE));
    const sqlite = openDatabase(dbPath);
    try {
      sqlite.run(
        "INSERT INTO users (id,username,password_hash,created_at) VALUES ('u','owner','x',1)",
      );
      sqlite.run("INSERT INTO organization (id,name,created_at) VALUES ('o','O',1)");
      sqlite.run(
        "INSERT INTO space (id,organization_id,name,revision,created_at,created_by) VALUES ('s','o','Q3',1,1,'u')",
      );
      sqlite.run(
        "INSERT INTO project (id,organization_id,name,created_at,created_by,space_id,space_position) VALUES ('p','o','Project',1,'u','s',10)",
      );
    } finally {
      sqlite.close();
    }
    expect(await runCli('space-rollback-cli.ts', dbPath, 'save', savedPath)).toEqual({
      exitCode: 0,
      stdout: 'spaces saved: 1\n',
      stderr: '',
    });
    expect(JSON.parse(readFileSync(savedPath, 'utf8'))).toMatchObject({
      format: 'space-save',
      version: 2,
      spaces: [{ id: 's', members: [{ projectId: 'p', position: 10 }] }],
    });
    expect(await runCli('space-rollback-cli.ts', dbPath, 'remove', savedPath)).toEqual({
      exitCode: 0,
      stdout: 'spaces removed: 1\n',
      stderr: '',
    });
    expect(await runCli('space-rollback-cli.ts', dbPath, 'restore', savedPath)).toEqual({
      exitCode: 0,
      stdout: 'spaces restored: 1\n',
      stderr: '',
    });
    const restored = openDatabase(dbPath);
    try {
      expect(
        restored.query("SELECT space_id, space_position FROM project WHERE id='p'").get(),
      ).toEqual({ space_id: 's', space_position: 10 });
    } finally {
      restored.close();
    }
    const invalid = await runCli('space-rollback-cli.ts', dbPath, 'erase', savedPath);
    expect(invalid.exitCode).not.toBe(0);
    expect(invalid.stderr).toContain('usage:');
    const missingArgument = await runCli('space-rollback-cli.ts', dbPath, 'restore');
    expect(missingArgument.exitCode).not.toBe(0);
    expect(missingArgument.stderr).toContain('usage:');
    const absentFile = await runCli(
      'space-rollback-cli.ts',
      dbPath,
      'remove',
      join(root, 'absent.json'),
    );
    expect(absentFile.exitCode).not.toBe(0);
    expect(absentFile.stderr).toContain('ENOENT');
  }, 60_000);

  it('requires an existing Space rollback database without creating a new file', async () => {
    const root = mkdtempSync(join(tmpdir(), 'wbs-spaces-missing-cli-'));
    roots.push(root);
    const dbPath = join(root, 'absent.db');
    const archive = join(root, 'spaces.json');
    const saved = await runCli('space-rollback-cli.ts', dbPath, 'save', archive);
    expect(saved.exitCode).not.toBe(0);
    expect(existsSync(dbPath)).toBe(false);
    expect(existsSync(archive)).toBe(false);
  }, 60_000);

  it('leaves a prior v2 archive untouched when a stored Space header cannot be decoded', async () => {
    const root = mkdtempSync(join(tmpdir(), 'wbs-space-invalid-header-cli-'));
    roots.push(root);
    const dbPath = join(root, 'plan.db');
    const archive = join(root, 'spaces.json');
    const priorArchive = '{"format":"space-save","version":2,"spaces":[]}';
    writeFileSync(archive, priorArchive);
    runMigrations(dbPath, copyRecoveryPrefix(root, BEFORE_CATALOGUE));
    const sqlite = openDatabase(dbPath);
    try {
      sqlite.run("INSERT INTO users (id,username,created_at) VALUES ('u','owner',1)");
      sqlite.run("INSERT INTO organization (id,name,created_at) VALUES ('o','O',1)");
      expect(
        sqlite.run(
          "INSERT INTO space (id,organization_id,name,revision,created_at,created_by) VALUES ('s','o','Q3',1.5,1,'u')",
        ).changes,
      ).toBe(1);
    } finally {
      sqlite.close();
    }
    const saved = await runCli('space-rollback-cli.ts', dbPath, 'save', archive);
    expect(saved.exitCode).not.toBe(0);
    expect(saved.stderr).toContain('invalid space save');
    expect(readFileSync(archive, 'utf8')).toBe(priorArchive);
  }, 60_000);

  it('creates private Space archives and refuses to overwrite another archive or the SQLite database', async () => {
    const root = mkdtempSync(join(tmpdir(), 'wbs-space-exclusive-archive-cli-'));
    roots.push(root);
    const dbPath = join(root, 'plan.db');
    const fresh = join(root, 'fresh.json');
    const occupied = join(root, 'occupied.json');
    const priorArchive = 'existing recovery bytes';
    writeFileSync(occupied, priorArchive);
    runMigrations(dbPath, copyRecoveryPrefix(root, BEFORE_CATALOGUE));
    const databaseBytes = readFileSync(dbPath);
    const saved = await runCli('space-rollback-cli.ts', dbPath, 'save', fresh);
    const refused = [
      await runCli('space-rollback-cli.ts', dbPath, 'save', occupied),
      await runCli('space-rollback-cli.ts', dbPath, 'save', dbPath),
    ];
    expect(saved).toEqual({ exitCode: 0, stdout: 'spaces saved: 0\n', stderr: '' });
    expect(refused.map(({ exitCode }) => exitCode)).toEqual([1, 1]);
    expect(refused.every(({ stderr }) => stderr.includes('EEXIST'))).toBe(true);
    expect(statSync(fresh).mode & 0o077).toBe(0);
    expect(readFileSync(occupied, 'utf8')).toBe(priorArchive);
    expect(readFileSync(dbPath)).toEqual(databaseBytes);
  }, 60_000);

  it('saves, removes and restores work package ranks through the rollback CLI', async () => {
    const root = mkdtempSync(join(tmpdir(), 'wbs-work-package-rank-cli-'));
    roots.push(root);
    const dbPath = join(root, 'plan.db');
    const savedPath = join(root, 'ranks.json');
    runMigrations(dbPath, copyRecoveryPrefix(root, BEFORE_CATALOGUE));
    const sqlite = openDatabase(dbPath);
    try {
      sqlite.run(
        "INSERT INTO users (id,username,password_hash,created_at) VALUES ('u','owner','x',1)",
      );
      sqlite.run("INSERT INTO organization (id,name,created_at) VALUES ('o','O',1)");
      seedPackage(sqlite);
      sqlite.run(
        "INSERT INTO work_package_rank (work_package_id,organization_id,position,created_at,updated_at,created_by) VALUES ('p','o',10,1,1,'u')",
      );
    } finally {
      sqlite.close();
    }
    expect(await runCli('work-package-rank-rollback-cli.ts', dbPath, 'save', savedPath)).toEqual({
      exitCode: 0,
      stdout: 'work package ranks saved: 1\n',
      stderr: '',
    });
    expect(JSON.parse(readFileSync(savedPath, 'utf8'))).toMatchObject({
      format: 'work-package-rank-save',
      version: 2,
      ranks: [{ workPackageId: 'p', organizationId: 'o', position: 10 }],
    });
    expect(await runCli('work-package-rank-rollback-cli.ts', dbPath, 'remove', savedPath)).toEqual({
      exitCode: 0,
      stdout: 'work package ranks removed: 1\n',
      stderr: '',
    });
    expect(await runCli('work-package-rank-rollback-cli.ts', dbPath, 'restore', savedPath)).toEqual(
      {
        exitCode: 0,
        stdout: 'work package ranks restored: 1\n',
        stderr: '',
      },
    );
    const savedBytes = readFileSync(savedPath, 'utf8');
    const current = JSON.parse(savedBytes) as {
      ranks: {
        workPackageId: string;
        organizationId: string;
        position: number;
        createdAt: number;
        updatedAt: number | null;
        createdBy: string;
      }[];
    };
    const legacy = {
      format: 'project-rank-save',
      version: 1,
      ranks: current.ranks.map(({ workPackageId, ...facts }) => ({
        projectId: workPackageId,
        ...facts,
      })),
    };
    const legacyPath = join(root, 'legacy-ranks1.json'),
      legacyBytes = JSON.stringify(legacy);
    writeFileSync(legacyPath, legacyBytes);
    expect(await runCli('work-package-rank-rollback-cli.ts', dbPath, 'remove', legacyPath)).toEqual(
      { exitCode: 0, stdout: 'work package ranks removed: 1\n', stderr: '' },
    );
    expect(
      await runCli('work-package-rank-rollback-cli.ts', dbPath, 'restore', legacyPath),
    ).toEqual({ exitCode: 0, stdout: 'work package ranks restored: 1\n', stderr: '' });
    const checked = openDatabase(dbPath);
    try {
      expect(checked.query('SELECT * FROM work_package_rank').all()).toEqual([
        {
          work_package_id: 'p',
          organization_id: 'o',
          position: 10,
          created_at: 1,
          updated_at: 1,
          created_by: 'u',
        },
      ]);
    } finally {
      checked.close();
    }
    expect(readFileSync(legacyPath, 'utf8')).toBe(legacyBytes);
    expect(readFileSync(savedPath, 'utf8')).toBe(savedBytes);
    const invalid = await runCli('work-package-rank-rollback-cli.ts', dbPath, 'erase', savedPath);
    expect(invalid.exitCode).not.toBe(0);
    expect(invalid.stderr).toContain('usage:');
    const missingArgument = await runCli('work-package-rank-rollback-cli.ts', dbPath, 'restore');
    expect(missingArgument.exitCode).not.toBe(0);
    expect(missingArgument.stderr).toContain('usage:');
  }, 60_000);

  it('guards the attempt rollback CLI usage and refuses a database without attempts', async () => {
    const root = mkdtempSync(join(tmpdir(), 'wbs-attempt-cli-'));
    roots.push(root);
    const dbPath = join(root, 'plan.db');
    const savedPath = join(root, 'attempts.json');
    runMigrations(dbPath, copyRecoveryPrefix(root, BEFORE_ATTEMPTS));
    const refused = await runCli('step-node-attempt-rollback-cli.ts', dbPath, 'save', savedPath);
    expect(refused.exitCode).not.toBe(0);
    expect(refused.stderr).toContain('step_node_attempt does not exist');
    expect(existsSync(savedPath)).toBe(false);
    const invalid = await runCli('step-node-attempt-rollback-cli.ts', dbPath, 'erase', savedPath);
    expect(invalid.exitCode).not.toBe(0);
    expect(invalid.stderr).toContain('usage:');
    const missingArgument = await runCli('step-node-attempt-rollback-cli.ts', dbPath, 'restore');
    expect(missingArgument.exitCode).not.toBe(0);
    expect(missingArgument.stderr).toContain('usage:');
  }, 60_000);

  it('guards the estimate unit rollback CLI usage and refuses a database without the unit column', async () => {
    const root = mkdtempSync(join(tmpdir(), 'wbs-estimate-unit-cli-'));
    roots.push(root);
    const dbPath = join(root, 'plan.db');
    const savedPath = join(root, 'units.json');
    runMigrations(dbPath, copyRecoveryPrefix(root, ATTEMPTS));
    const refused = await runCli('estimate-unit-rollback-cli.ts', dbPath, 'save', savedPath);
    expect(refused.exitCode).not.toBe(0);
    expect(refused.stderr).toContain('step.estimate_unit does not exist');
    expect(existsSync(savedPath)).toBe(false);
    const invalid = await runCli('estimate-unit-rollback-cli.ts', dbPath, 'erase', savedPath);
    expect(invalid.exitCode).not.toBe(0);
    expect(invalid.stderr).toContain('usage:');
    const missingArgument = await runCli('estimate-unit-rollback-cli.ts', dbPath, 'restore');
    expect(missingArgument.exitCode).not.toBe(0);
    expect(missingArgument.stderr).toContain('usage:');
  }, 60_000);

  it('saves, removes and restores minute-unit steps through the rollback CLI', async () => {
    const root = mkdtempSync(join(tmpdir(), 'wbs-unit-round-trip-'));
    roots.push(root);
    const dbPath = join(root, 'plan.db');
    const savedPath = join(root, 'units.json');
    runMigrations(dbPath, copyCliMigrations(root, ESTIMATE_UNIT));
    const read = () => {
      const sqlite = openDatabase(dbPath);
      try {
        return {
          steps: sqlite.query('SELECT id,estimate_unit FROM step ORDER BY id').all(),
          rows: sqlite.query('SELECT * FROM estimate ORDER BY work_item_id,step_id').all(),
        };
      } finally {
        sqlite.close();
      }
    };
    const sqlite = openDatabase(dbPath);
    try {
      sqlite.run(
        "INSERT INTO users (id,username,password_hash,created_at) VALUES ('u','owner','x',1)",
      );
      sqlite.run(
        "INSERT INTO project (id,name,owner_id,created_at) VALUES ('p','WorkPackage','u',1)",
      );
      sqlite.run(
        "INSERT INTO step (id,project_id,name,position,estimate_unit) VALUES ('dev','p','Dev',10,'minutes'),('qa','p','QA',20,'minutes')",
      );
      sqlite.run(
        "INSERT INTO work_item (id,project_id,position,name) VALUES ('a','p',1,'A'),('b','p',2,'B')",
      );
      sqlite.run(
        "INSERT INTO estimate (work_item_id,step_id,optimistic,realistic,pessimistic,created_at,updated_at,created_by) VALUES ('a','dev',30,40,90,1,2,'u'),('a','qa',4,5,6,3,4,'u'),('b','dev',10,12,15,5,6,'u'),('b','qa',0,0,0,7,8,'u')",
      );
    } finally {
      sqlite.close();
    }
    const before = read();
    expect(before.rows).toHaveLength(4);
    const save = await runCli('estimate-unit-rollback-cli.ts', dbPath, 'save', savedPath);
    expect(save.stderr).toBe('');
    expect(save.exitCode).toBe(0);
    const saved = (await Bun.file(savedPath).json()) as SavedEstimateUnits;
    const invalidPath = join(root, 'invalid.json');
    await Bun.write(invalidPath, JSON.stringify({ ...saved, version: 2 }));
    const malformed = await runCli('estimate-unit-rollback-cli.ts', dbPath, 'remove', invalidPath);
    expect(malformed.exitCode).not.toBe(0);
    expect(malformed.stderr).toContain('version');
    const changed = openDatabase(dbPath);
    try {
      changed.run("UPDATE estimate SET realistic=41 WHERE work_item_id='a' AND step_id='dev'");
    } finally {
      changed.close();
    }
    const stale = await runCli('estimate-unit-rollback-cli.ts', dbPath, 'remove', savedPath);
    expect(stale.exitCode).not.toBe(0);
    expect(stale.stderr).toContain('does not match');
    const reset = openDatabase(dbPath);
    try {
      reset.run("UPDATE estimate SET realistic=40 WHERE work_item_id='a' AND step_id='dev'");
    } finally {
      reset.close();
    }
    const withHistory = openDatabase(dbPath);
    withHistory.run(
      `INSERT INTO command_journal (id,project_id,user_id,seq,kind,payload,inverse,preconditions,undone,created_at) VALUES ('minute-history','p','u',1,'clear_estimate','{}','{}','{"expected":{},"from":{},"estimateUnits":{"dev":"minutes"}}',1,1)`,
    );
    const journalBefore = withHistory.query('SELECT * FROM command_journal').all();
    const journalRefusal = await runCli(
      'estimate-unit-rollback-cli.ts',
      dbPath,
      'remove',
      savedPath,
    );
    expect(journalRefusal.exitCode).not.toBe(0);
    expect(journalRefusal.stderr).toContain('minute journal');
    expect(read()).toEqual(before);
    expect(withHistory.query('SELECT * FROM command_journal').all()).toEqual(journalBefore);
    for (const preconditions of [
      'null',
      '[]',
      '123',
      'true',
      '"scalar"',
      '{broken',
      '{"estimateUnits":null}',
      '{"estimateUnits":[]}',
    ]) {
      withHistory.run('UPDATE command_journal SET preconditions = ?', [preconditions]);
      const damagedHistory = withHistory.query('SELECT * FROM command_journal').all();
      const columns = withHistory.query('PRAGMA table_info(step)').all();
      const refused = await runCli('estimate-unit-rollback-cli.ts', dbPath, 'remove', savedPath);
      expect(refused.exitCode).not.toBe(0);
      expect(read()).toEqual(before);
      expect(withHistory.query('SELECT * FROM command_journal').all()).toEqual(damagedHistory);
      expect(withHistory.query('PRAGMA table_info(step)').all()).toEqual(columns);
    }
    withHistory.run('UPDATE command_journal SET preconditions = ?', ['{"expected":{},"from":{}}']);
    const legacyHistory = withHistory.query('SELECT * FROM command_journal').all();
    withHistory.close();
    const remove = await runCli('estimate-unit-rollback-cli.ts', dbPath, 'remove', savedPath);
    expect(remove.stderr).toBe('');
    expect(remove.exitCode).toBe(0);
    const afterRemove = openDatabase(dbPath);
    expect(afterRemove.query('SELECT * FROM command_journal').all()).toEqual(legacyHistory);
    afterRemove.close();
    expect(read()).toEqual({
      steps: [
        { id: 'dev', estimate_unit: 'workdays' },
        { id: 'qa', estimate_unit: 'workdays' },
      ],
      rows: [],
    });
    const down = await runCliFrom(root, 'migrate-down-cli.ts', dbPath, `--to=${ATTEMPTS}`);
    expect(down.stderr).toBe('');
    expect(down.exitCode).toBe(0);
    expect((await runCliFrom(root, 'migrate-cli.ts', dbPath)).exitCode).toBe(0);
    for (const [fault, damaged, message] of [
      [
        'missing-step',
        { ...saved, steps: [...saved.steps, { id: 'gone', estimate_unit: 'minutes' }] },
        'missing or no longer workdays',
      ],
      [
        'orphan-row',
        { ...saved, rows: [{ ...saved.rows[0], step_id: 'gone' }] },
        'has no minute step',
      ],
    ] as const) {
      const damagedPath = join(root, `${fault}.json`);
      await Bun.write(damagedPath, JSON.stringify(damaged));
      const refused = await runCli('estimate-unit-rollback-cli.ts', dbPath, 'restore', damagedPath);
      expect(refused.exitCode).not.toBe(0);
      expect(refused.stderr).toContain(message);
      expect(read().rows).toEqual([]);
    }
    for (const [fault, figures] of [
      ['fractional', { optimistic: 1.5, realistic: 2, pessimistic: 3 }],
      ['unordered', { optimistic: 3, realistic: 2, pessimistic: 4 }],
      [
        'above-max',
        { optimistic: 21_474_836_161, realistic: 21_474_836_161, pessimistic: 21_474_836_161 },
      ],
      ['nonfinite', { optimistic: null, realistic: 2, pessimistic: 3 }],
    ] as const) {
      const invalidPath = join(root, `${fault}-trio.json`);
      await Bun.write(
        invalidPath,
        JSON.stringify({
          ...saved,
          rows: saved.rows.map((row, index) => (index === 0 ? { ...row, ...figures } : row)),
        }),
      );
      const beforeRefusal = read();
      const refused = await runCli('estimate-unit-rollback-cli.ts', dbPath, 'restore', invalidPath);
      expect(refused.exitCode).not.toBe(0);
      expect(read()).toEqual(beforeRefusal);
    }
    const occupied = openDatabase(dbPath);
    try {
      occupied.run(
        "INSERT INTO estimate (work_item_id,step_id,optimistic,realistic,pessimistic) VALUES ('a','dev',1,1,1)",
      );
    } finally {
      occupied.close();
    }
    const conflict = await runCli('estimate-unit-rollback-cli.ts', dbPath, 'restore', savedPath);
    expect(conflict.exitCode).not.toBe(0);
    expect(conflict.stderr).toContain('holds new estimates');
    const cleared = openDatabase(dbPath);
    try {
      cleared.run('DELETE FROM estimate');
    } finally {
      cleared.close();
    }
    const restore = await runCli('estimate-unit-rollback-cli.ts', dbPath, 'restore', savedPath);
    expect(restore.stderr).toBe('');
    expect(restore.exitCode).toBe(0);
    expect(read()).toEqual(before);
  }, 60000);

  it('saves, removes and restores attempts through the rollback CLI', async () => {
    const root = mkdtempSync(join(tmpdir(), 'wbs-attempt-round-trip-'));
    roots.push(root);
    const dbPath = join(root, 'plan.db');
    const savedPath = join(root, 'attempts.json');
    const baseline = BEFORE_ATTEMPTS;
    runMigrations(dbPath, copyCliMigrations(root, ATTEMPTS));
    const rows = [
      "('a','dev',1,100,150,'failed',NULL,'PR #11',NULL,1,2,'u')",
      "('a','dev',3,160,NULL,NULL,'kat',NULL,'retry',3,3,'u')",
      "('a','qa',1,170,180,'succeeded',NULL,NULL,NULL,4,5,'u')",
    ];
    const readAttempts = () => {
      const sqlite = openDatabase(dbPath);
      try {
        return {
          rows: sqlite
            .query('SELECT * FROM step_node_attempt ORDER BY step_id, attempt_number')
            .all(),
          marks: sqlite.query('SELECT * FROM step_node_attempt_issued ORDER BY step_id').all(),
        };
      } finally {
        sqlite.close();
      }
    };
    const sqlite = openDatabase(dbPath);
    try {
      sqlite.run(
        "INSERT INTO users (id,username,password_hash,created_at) VALUES ('u','owner','x',1)",
      );
      sqlite.run(
        "INSERT INTO project (id,name,owner_id,restricted,estimate_method,revision,created_at) VALUES ('p','WorkPackage','u',0,'pert',0,1)",
      );
      sqlite.run(
        "INSERT INTO step (id,project_id,name,position) VALUES ('dev','p','Dev',10),('qa','p','QA',20)",
      );
      sqlite.run(
        "INSERT INTO work_item (id,project_id,position,name,revision) VALUES ('a','p',1,'A',0)",
      );
      sqlite.run("INSERT INTO person (id,name) VALUES ('kat','Kat')");
      sqlite.run(
        `INSERT INTO step_node_attempt (work_item_id,step_id,attempt_number,started_at,ended_at,outcome,executor_person_id,reference,note,created_at,updated_at,created_by) VALUES ${rows.join(',')}`,
      );
      // QA's attempt 2 was removed while it was the highest: only its mark says so.
      sqlite.run(
        "INSERT INTO step_node_attempt_issued (work_item_id,step_id,issued) VALUES ('a','dev',3),('a','qa',2)",
      );
    } finally {
      sqlite.close();
    }
    const stored = readAttempts();
    expect(stored.rows).toHaveLength(3);
    expect(stored.marks).toEqual([
      { work_item_id: 'a', step_id: 'dev', issued: 3 },
      { work_item_id: 'a', step_id: 'qa', issued: 2 },
    ]);
    const refused = await runCliFrom(root, 'migrate-down-cli.ts', dbPath, `--to=${baseline}`);
    expect(refused.exitCode).not.toBe(0);
    expect(refused.stderr).toContain('step-node-attempt-rollback-cli.ts');
    expect(await runCli('step-node-attempt-rollback-cli.ts', dbPath, 'save', savedPath)).toEqual({
      exitCode: 0,
      stdout: 'step node attempts saved: 3, marks: 2\n',
      stderr: '',
    });
    expect(await runCli('step-node-attempt-rollback-cli.ts', dbPath, 'remove', savedPath)).toEqual({
      exitCode: 0,
      stdout: 'step node attempts removed: 3, marks: 2\n',
      stderr: '',
    });
    const down = await runCliFrom(root, 'migrate-down-cli.ts', dbPath, `--to=${baseline}`);
    expect(down.stderr).toBe('');
    expect(down.stdout).toContain('rolled back: 20261012120000_add_step_node_attempts');
    expect(await runCliFrom(root, 'migrate-cli.ts', dbPath)).toEqual({
      exitCode: 0,
      stdout: 'migrations applied\n',
      stderr: '',
    });
    // The file is checked before any write: a version-1 save carries no marks,
    // and a mark below 1 is not one the table could hold.
    // Proof, watched 2026-10-12: the `version !== 2` check removed, the first
    // restore exited 0; the `issued < 1` check removed, the second failed only
    // inside the transaction on `step_node_attempt_issued_number`, without the
    // named refusal.
    const saved = (await Bun.file(savedPath).json()) as { rows: unknown[]; marks: unknown[] };
    const versionOne = join(root, 'version-one.json');
    await Bun.write(
      versionOne,
      JSON.stringify({ format: 'step-node-attempt-save', version: 1, rows: saved.rows }),
    );
    const refusedOne = await runCli(
      'step-node-attempt-rollback-cli.ts',
      dbPath,
      'restore',
      versionOne,
    );
    expect(refusedOne.exitCode).not.toBe(0);
    expect(refusedOne.stderr).toContain('invalid step node attempt save format or version');
    const zeroMark = join(root, 'zero-mark.json');
    await Bun.write(
      zeroMark,
      JSON.stringify({
        format: 'step-node-attempt-save',
        version: 2,
        rows: saved.rows,
        marks: [{ work_item_id: 'a', step_id: 'qa', issued: 0 }],
      }),
    );
    const refusedZero = await runCli(
      'step-node-attempt-rollback-cli.ts',
      dbPath,
      'restore',
      zeroMark,
    );
    expect(refusedZero.exitCode).not.toBe(0);
    expect(refusedZero.stderr).toContain('issued must be at least 1');
    expect(readAttempts()).toEqual({ rows: [], marks: [] });
    expect(await runCli('step-node-attempt-rollback-cli.ts', dbPath, 'restore', savedPath)).toEqual(
      { exitCode: 0, stdout: 'step node attempts restored: 3, marks: 2\n', stderr: '' },
    );
    expect(readAttempts()).toEqual(stored);
  }, 60_000);

  it('saves, removes and restores readiness and holds through the rollback CLI', async () => {
    const root = mkdtempSync(join(tmpdir(), 'wbs-hold-cli-'));
    roots.push(root);
    const dbPath = join(root, 'plan.db');
    const savedPath = join(root, 'holds.json');
    runMigrations(dbPath, copyRecoveryPrefix(root, BEFORE_CATALOGUE));
    const sqlite = openDatabase(dbPath);
    try {
      sqlite.run(
        "INSERT INTO users (id,username,password_hash,created_at) VALUES ('u','owner','x',1)",
      );
      sqlite.run("INSERT INTO organization (id,name,created_at) VALUES ('o','O',1)");
      seedPackage(sqlite);
      sqlite.run(
        "INSERT INTO work_item (id,work_package_id,position,name,revision,hold) VALUES ('a','p',1,'A',0,'on_hold')",
      );
    } finally {
      sqlite.close();
    }
    expect(
      await runCli('work-item-status-facts-rollback-cli.ts', dbPath, 'save', savedPath),
    ).toEqual({
      exitCode: 0,
      stdout: 'work item status facts saved: 1\n',
      stderr: '',
    });
    expect(
      await runCli('work-item-status-facts-rollback-cli.ts', dbPath, 'remove', savedPath),
    ).toEqual({
      exitCode: 0,
      stdout: 'work item status facts removed: 1\n',
      stderr: '',
    });
    expect(
      await runCli('work-item-status-facts-rollback-cli.ts', dbPath, 'restore', savedPath),
    ).toEqual({
      exitCode: 0,
      stdout: 'work item status facts restored: 1\n',
      stderr: '',
    });
    const restored = openDatabase(dbPath);
    try {
      expect(
        restored
          .query<{ hold: string | null }, []>("SELECT hold FROM work_item WHERE id = 'a'")
          .get(),
      ).toEqual({ hold: 'on_hold' });
    } finally {
      restored.close();
    }
    const invalid = await runCli(
      'work-item-status-facts-rollback-cli.ts',
      dbPath,
      'erase',
      savedPath,
    );
    expect(invalid.exitCode).not.toBe(0);
    expect(invalid.stderr).toContain('usage:');
    const missingArgument = await runCli(
      'work-item-status-facts-rollback-cli.ts',
      dbPath,
      'restore',
    );
    expect(missingArgument.exitCode).not.toBe(0);
    expect(missingArgument.stderr).toContain('usage:');
  }, 60_000);

  it('saves, removes and restores typed rows through the rollback CLI', async () => {
    const root = mkdtempSync(join(tmpdir(), 'wbs-typed-cli-'));
    roots.push(root);
    const dbPath = join(root, 'plan.db');
    const savedPath = join(root, 'typed.json');
    runMigrations(dbPath, copyRecoveryPrefix(root, BEFORE_CATALOGUE));
    const sqlite = openDatabase(dbPath);
    try {
      sqlite.run(
        "INSERT INTO users (id,username,password_hash,created_at) VALUES ('u','owner','x',1)",
      );
      sqlite.run("INSERT INTO organization (id,name,created_at) VALUES ('o','O',1)");
      seedPackage(sqlite);
      sqlite.run(
        "INSERT INTO work_item (id,work_package_id,position,name,revision) VALUES ('a','p',1,'A',0),('b','p',2,'B',0)",
      );
      sqlite.run(
        "INSERT INTO typed_dependency (id,work_package_id,predecessor_work_item_id,predecessor_scope,successor_work_item_id,successor_scope,type,created_at) VALUES ('link','p','a','whole','b','whole','FS',12)",
      );
    } finally {
      sqlite.close();
    }
    expect(await runCli('typed-dependency-rollback-cli.ts', dbPath, 'save', savedPath)).toEqual({
      exitCode: 0,
      stdout: 'typed dependencies saved: 1\n',
      stderr: '',
    });
    expect(JSON.parse(readFileSync(savedPath, 'utf8'))).toMatchObject({
      format: 'typed-dependency-save',
      version: 1,
      rows: [{ id: 'link', createdAt: 12 }],
    });
    expect(await runCli('typed-dependency-rollback-cli.ts', dbPath, 'remove', savedPath)).toEqual({
      exitCode: 0,
      stdout: 'typed dependencies removed: 1\n',
      stderr: '',
    });
    expect(await runCli('typed-dependency-rollback-cli.ts', dbPath, 'restore', savedPath)).toEqual({
      exitCode: 0,
      stdout: 'typed dependencies restored: 1\n',
      stderr: '',
    });
    const restored = openDatabase(dbPath);
    try {
      expect(restored.query<{ id: string }, []>('SELECT id FROM typed_dependency').all()).toEqual([
        { id: 'link' },
      ]);
    } finally {
      restored.close();
    }
    const invalid = await runCli('typed-dependency-rollback-cli.ts', dbPath, 'erase', savedPath);
    expect(invalid.exitCode).not.toBe(0);
    expect(invalid.stderr).toContain('usage:');
    const missingArgument = await runCli('typed-dependency-rollback-cli.ts', dbPath, 'restore');
    expect(missingArgument.exitCode).not.toBe(0);
    expect(missingArgument.stderr).toContain('usage:');
    const absentFile = await runCli(
      'typed-dependency-rollback-cli.ts',
      dbPath,
      'remove',
      join(root, 'absent.json'),
    );
    expect(absentFile.exitCode).not.toBe(0);
    expect(absentFile.stderr).toContain('ENOENT');
    const unreadableFile = await runCli('typed-dependency-rollback-cli.ts', dbPath, 'remove', root);
    expect(unreadableFile.exitCode).not.toBe(0);
  }, 60_000);
});
