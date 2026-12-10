import { createHash } from 'node:crypto';
import { copyFileSync, existsSync, mkdirSync, readdirSync, rmSync, symlinkSync } from 'node:fs';
import { chmodSync, readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { stripVTControlCharacters } from 'node:util';

import { scratchSync } from '@tools/test-scratch';
import { Database } from 'bun:sqlite';
import { afterEach, describe, expect, it } from 'bun:test';

import {
  CATALOGUE_LAB_SEED,
  LAB_PROJECT_ID,
  migrateCatalogueStore,
} from './catalogue-store.fixture';
import type { DependencyBinaryObservation } from './dependency-observation';
import {
  authorizationServerOfRendered,
  BACKEND_TASK_SCRIPT,
  backendTaskJob,
  type BackendTaskReport,
  captureFromReport,
  executeRelease,
  jobName,
  kubectlEffects,
  LeaseLostError,
  parseLease,
  parseTaskReport,
  run,
} from './execute';
import { CrashSignal, FakeCluster } from './fake-cluster';
import { fileJournal, type JournalRecord } from './journal';
import { sealMigrationCapture } from './migration-capture';
import type { ConfigDigestReader } from './registry';
import type { ReleaseIdentity, ReleaseRequest } from './release';

const CAPTURE_ID = {
  target: 'k8s:uid-lab:wbs-solver:wbs-data:/data/wbs.sqlite',
  attempt: 'tx',
  candidate: 'img',
};

const BACKEND = resolve(import.meta.dir, '../../../../apps/wbs/be-01');
const AUTHORIZATION_SERVER = 'https://wbs.example/mcp/oauth';
const FAULT_MIGRATION = '29991231010000_lab_rollback_failure';
const roots: string[] = [];
afterEach(() => {
  for (const root of roots.splice(0)) rmSync(root, { recursive: true, force: true });
});

/** Reads expected ledger identities from the checked-in SQL, ahead of any schema Job report. */
function migrationTree() {
  const drizzle = join(BACKEND, 'drizzle');
  const names = readdirSync(drizzle, { withFileTypes: true })
    .filter((entry) => entry.isDirectory())
    .map(({ name }) => name)
    .sort();
  return names.map((name) => {
    const stamp = /^(\d{4})(\d{2})(\d{2})(\d{2})(\d{2})(\d{2})_/.exec(name);
    if (stamp === null) throw new Error(`Expected a UTC migration timestamp in ${name}`);
    const [, year, month, day, hour, minute, second] = stamp;
    const created_at = Date.parse(`${year}-${month}-${day}T${hour}:${minute}:${second}Z`);
    if (!Number.isFinite(created_at)) throw new Error(`Invalid migration timestamp in ${name}`);
    const digest = (file: string) =>
      createHash('sha256')
        .update(readFileSync(join(drizzle, name, file)))
        .digest('hex');
    return { name, hash: digest('migration.sql'), created_at, downHash: digest('down.sql') };
  });
}

function task(env: Record<string, string>, cwd: string = BACKEND): BackendTaskReport {
  const child = Bun.spawnSync({
    cmd: ['bun', '-e', BACKEND_TASK_SCRIPT],
    cwd,
    env: { ...process.env, ...env },
    stdout: 'pipe',
    stderr: 'pipe',
  });
  if (child.exitCode !== 0) throw new Error(child.stderr.toString());
  return parseTaskReport(child.stdout.toString());
}

function taskError(env: Record<string, string>, cwd: string): string {
  try {
    task(env, cwd);
    return 'resolved';
  } catch (error: unknown) {
    return stripVTControlCharacters(error instanceof Error ? error.message : String(error));
  }
}

async function rejection(promise: Promise<unknown>): Promise<string> {
  return promise.then(
    () => 'resolved',
    (e: unknown) => (e instanceof Error ? e.message : String(e)),
  );
}

describe('BACKEND_TASK_SCRIPT against the real be-01 migrations', () => {
  function seedLabDatabase(path: string | undefined) {
    const env = { ...process.env };
    if (path === undefined) delete env['DB_PATH'];
    else env['DB_PATH'] = path;
    return Bun.spawnSync([process.execPath, ...CATALOGUE_LAB_SEED.slice(1)], {
      cwd: BACKEND,
      env,
      stdout: 'pipe',
      stderr: 'pipe',
    });
  }

  it('requires the explicit catalogue owner for a new k3s fixture before ordinary migration', () => {
    const root = scratchSync('wbs-k3s-seed-catalogue-');
    roots.push(root);
    const bare = join(root, 'bare.sqlite');
    const db = join(root, 'current.sqlite');
    new Database(bare).close();
    const ordinary = (path: string) => ({ DB_PATH: path, PUNI_TASK: 'migrate' });
    expect(taskError(ordinary(bare), BACKEND)).toContain(
      'requires the explicit atomic apply owner',
    );
    const before = new Database(bare, { readonly: true });
    try {
      expect(before.query("SELECT name FROM sqlite_schema WHERE type = 'table'").all()).toEqual([]);
    } finally {
      before.close();
    }
    const seeded = seedLabDatabase(db);
    expect(seeded.exitCode, seeded.stderr.toString()).toBe(0);
    const observed = new Database(db, { readonly: true });
    let ledger;
    try {
      ledger = observed
        .query<{ name: string; hash: string; created_at: number }, []>(
          'SELECT name, hash, created_at FROM __drizzle_migrations ORDER BY created_at, name',
        )
        .all();
      expect(
        observed
          .query(
            'SELECT project.id, organization.legacy FROM project JOIN organization ON organization.id=project.organization_id',
          )
          .all(),
      ).toEqual([{ id: LAB_PROJECT_ID, legacy: 1 }]);
      expect(observed.query('SELECT id FROM work_package').all()).toEqual([]);
    } finally {
      observed.close();
    }
    // Proof: omitting the audit row from the lab seed failed this comparison before ordinary migration.
    expect(ledger).toEqual(migrationTree().map(({ downHash, ...row }) => row));
    expect(task(ordinary(db)).applied).toEqual(ledger);
  }, 30_000);

  it('refuses an absent or empty k3s seed database path', () => {
    for (const path of [undefined, '']) {
      const refused = seedLabDatabase(path);
      expect(refused.exitCode).toBe(1);
      expect(refused.stderr.toString()).toContain('lab seed requires DB_PATH');
    }
  }, 30_000);

  it('refuses to replace an existing k3s fixture database before any catalogue work', () => {
    const root = scratchSync('wbs-k3s-seed-existing-');
    roots.push(root);
    const path = join(root, 'existing.sqlite');
    const existing = new Database(path);
    existing.run('CREATE TABLE already_owned (id INTEGER)');
    existing.run('INSERT INTO already_owned VALUES (42)');
    existing.close();
    const before = readFileSync(path);
    const refused = seedLabDatabase(path);
    expect(refused.exitCode).toBe(1);
    expect(refused.stderr.toString()).toContain('EEXIST');
    expect(readFileSync(path)).toEqual(before);
  });

  it('loads rollback admission below the schema Job memory limit', () => {
    // Proof: FORCE_COLOR=1 made numeric console.log output fail finite parsing (CI run 39935383258).
    const child = Bun.spawnSync({
      cmd: [
        'bun',
        '-e',
        "await import('@wbs/store-sqlite/migrate-down'); process.stdout.write(String(process.resourceUsage().maxRSS));",
      ],
      cwd: BACKEND,
      env: { ...process.env, FORCE_COLOR: '1' },
      stdout: 'pipe',
      stderr: 'pipe',
    });
    const stdout = child.stdout.toString();
    const diagnostic = JSON.stringify({
      exitCode: child.exitCode,
      signal: child.signalCode,
      stdout,
      stderr: child.stderr.toString(),
    });
    expect(child.exitCode, diagnostic).toBe(0);
    const peakKiB = Number(stdout);
    expect(Number.isFinite(peakKiB), diagnostic).toBe(true);
    expect(peakKiB, diagnostic).toBeGreaterThan(0);
    // Proof: restoring the contracts barrel import fails this actual rollback import budget.
    expect(peakKiB, diagnostic).toBeLessThan(384 * 1024);
  }, 30_000);

  it('refuses a legacy --to-only candidate before taking a capture snapshot', () => {
    const root = scratchSync('wbs-k3s-legacy-capability-');
    roots.push(root);
    const db = join(root, 'wbs.sqlite');
    const snapshots = join(root, 'snapshots');
    mkdirSync(join(root, 'src'));
    mkdirSync(join(root, 'drizzle'));
    new Database(db).close();
    writeFileSync(join(root, 'src', 'migrate-status-cli.ts'), "console.log('none');\n");
    writeFileSync(
      join(root, 'src', 'migrate-down-cli.ts'),
      "if (!process.argv.includes('--to=none')) throw new Error('legacy --to required');\n",
    );
    expect(
      taskError(
        {
          DB_PATH: db,
          PUNI_TASK: 'capture',
          PUNI_RELEASE: 'tx',
          PUNI_SNAPSHOT_DIR: snapshots,
          WBS_MCP_AUTHORIZATION_SERVER: AUTHORIZATION_SERVER,
        },
        root,
      ),
    ).toMatch(/^error: exact-set migration CLI capability probe failed:/m);
    expect(existsSync(snapshots)).toBe(false);
  });

  for (const kind of ['missing', 'unreadable'] as const) {
    it(`refuses ${kind === 'missing' ? 'a' : 'an'} ${kind} capability executable before database access`, () => {
      const root = scratchSync('wbs-k3s-capability-file-');
      roots.push(root);
      const db = join(root, 'absent.sqlite');
      const snapshots = join(root, 'snapshots');
      mkdirSync(join(root, 'src'));
      if (kind === 'unreadable') {
        const executable = join(root, 'src', 'migrate-capabilities-cli.ts');
        writeFileSync(executable, "console.log('unexpected');");
        chmodSync(executable, 0o000);
      }
      const refusal = taskError(
        { DB_PATH: db, PUNI_TASK: 'capture', PUNI_RELEASE: 'tx', PUNI_SNAPSHOT_DIR: snapshots },
        root,
      );
      expect(refusal).toMatch(/^error: exact-set migration CLI capability probe failed:/m);
      expect(refusal).toContain(kind === 'missing' ? 'Module not found' : 'EACCES reading');
      expect(() => readFileSync(db)).toThrow();
      expect(() => readFileSync(join(snapshots, 'tx.sqlite'))).toThrow();
    });
  }

  for (const [name, source] of [
    ['nonzero exit', "throw new Error('broken capability executable');"],
    ['malformed stdout', "console.log('none');"],
    [
      'extra stdout',
      "console.log('noise'); console.log(JSON.stringify({protocol:'wbs-migration',version:1,capabilities:['capture-v1','restore-v1-sha256']}));",
    ],
    ['null response', "console.log('null');"],
    [
      'non-array capabilities',
      "console.log(JSON.stringify({protocol:'wbs-migration',version:1,capabilities:{capture:true,restore:true}}));",
    ],
    [
      'wrong protocol',
      "console.log(JSON.stringify({protocol:'other',version:1,capabilities:['capture-v1','restore-v1-sha256']}));",
    ],
    [
      'wrong version',
      "console.log(JSON.stringify({protocol:'wbs-migration',version:2,capabilities:['capture-v1','restore-v1-sha256']}));",
    ],
    [
      'unknown field',
      "console.log(JSON.stringify({protocol:'wbs-migration',version:1,capabilities:['capture-v1','restore-v1-sha256'],legacy:true}));",
    ],
    [
      'duplicate capability',
      "console.log(JSON.stringify({protocol:'wbs-migration',version:1,capabilities:['capture-v1','restore-v1-sha256','restore-v1-sha256']}));",
    ],
    [
      'unknown capability',
      "console.log(JSON.stringify({protocol:'wbs-migration',version:1,capabilities:['capture-v1','legacy']}));",
    ],
    [
      'missing capture',
      "console.log(JSON.stringify({protocol:'wbs-migration',version:1,capabilities:['legacy','restore-v1-sha256']}));",
    ],
    [
      'missing restore',
      "console.log(JSON.stringify({protocol:'wbs-migration',version:1,capabilities:['capture-v1']}));",
    ],
  ] as const) {
    it(`refuses ${name} before opening SQLite or creating a snapshot`, () => {
      const root = scratchSync('wbs-k3s-capability-refusal-');
      roots.push(root);
      const db = join(root, 'absent.sqlite');
      const snapshots = join(root, 'snapshots');
      mkdirSync(join(root, 'src'));
      writeFileSync(join(root, 'src', 'migrate-capabilities-cli.ts'), source);
      const reason =
        name === 'nonzero exit'
          ? 'capability probe failed:'
          : ['malformed stdout', 'extra stdout'].includes(name)
            ? 'capability response is malformed'
            : [
                  'null response',
                  'non-array capabilities',
                  'wrong protocol',
                  'wrong version',
                  'unknown field',
                ].includes(name)
              ? 'capability response is unsupported'
              : 'capability response lacks required operations';
      expect(
        taskError(
          { DB_PATH: db, PUNI_TASK: 'capture', PUNI_RELEASE: 'tx', PUNI_SNAPSHOT_DIR: snapshots },
          root,
        ),
      ).toMatch(new RegExp(`^error: exact-set migration CLI ${reason}`, 'm'));
      expect(() => readFileSync(db)).toThrow();
      expect(() => readFileSync(join(snapshots, 'tx.sqlite'))).toThrow();
    });
  }

  it('accepts the two declared capabilities in either order', () => {
    const root = scratchSync('wbs-k3s-capability-order-');
    roots.push(root);
    const db = join(root, 'wbs.sqlite');
    const snapshots = join(root, 'snapshots');
    mkdirSync(join(root, 'src'));
    mkdirSync(join(root, 'drizzle'));
    new Database(db).close();
    writeFileSync(
      join(root, 'src', 'migrate-capabilities-cli.ts'),
      "console.log(JSON.stringify({protocol:'wbs-migration',version:1,capabilities:['restore-v1-sha256','capture-v1']}));",
    );
    const env = {
      DB_PATH: db,
      PUNI_TASK: 'capture',
      PUNI_RELEASE: 'tx',
      PUNI_SNAPSHOT_DIR: snapshots,
    };
    // This candidate ships no MCP preflight CLI, so only a declared older candidate captures.
    expect(task({ ...env, PUNI_OLDER_CANDIDATE: '1' }, root).snapshot?.path).toBe(
      join(snapshots, 'tx.sqlite'),
    );
  });

  it('refuses a candidate without the preflight CLIs unless an older candidate is declared', () => {
    const root = scratchSync('wbs-k3s-older-candidate-');
    roots.push(root);
    const db = join(root, 'wbs.sqlite');
    const snapshots = join(root, 'snapshots');
    mkdirSync(join(root, 'src'));
    mkdirSync(join(root, 'drizzle'));
    new Database(db).close();
    writeFileSync(
      join(root, 'src', 'migrate-capabilities-cli.ts'),
      "console.log(JSON.stringify({protocol:'wbs-migration',version:1,capabilities:['capture-v1','restore-v1-sha256']}));",
    );
    const env = {
      DB_PATH: db,
      PUNI_TASK: 'capture',
      PUNI_RELEASE: 'tx',
      PUNI_SNAPSHOT_DIR: snapshots,
    };
    expect(taskError(env, root)).toContain(
      'candidate image lacks src/mcp-service-settings-check-cli.ts',
    );
    expect(existsSync(snapshots)).toBe(false);
    expect(task({ ...env, PUNI_OLDER_CANDIDATE: '1' }, root).snapshot?.path).toBe(
      join(snapshots, 'tx.sqlite'),
    );
  });

  it('retains schema and ledger after a failing down script, then recovers with the same capture', () => {
    const root = scratchSync('wbs-k3s-down-fault-');
    roots.push(root);
    const db = join(root, 'wbs.sqlite');
    symlinkSync(join(BACKEND, 'src'), join(root, 'src'), 'dir');
    mkdirSync(join(root, 'drizzle'));
    const baseline = '20261005110000_newer_baseline';
    const baselineFolder = join(root, 'drizzle', baseline);
    mkdirSync(baselineFolder);
    writeFileSync(
      join(baselineFolder, 'migration.sql'),
      'CREATE TABLE baseline_table (id INTEGER);',
    );
    writeFileSync(join(baselineFolder, 'down.sql'), 'DROP TABLE baseline_table;');
    new Database(db).close();
    const before = task({ DB_PATH: db, PUNI_TASK: 'migrate' }, root).applied;
    const candidateFolder = join(root, 'drizzle', FAULT_MIGRATION);
    mkdirSync(candidateFolder);
    const fixture = resolve(
      import.meta.dir,
      '../../../../deploy/k8s/wbs/lab/rollback-fault/migrations',
      FAULT_MIGRATION,
    );
    copyFileSync(join(fixture, 'migration.sql'), join(candidateFolder, 'migration.sql'));
    copyFileSync(join(fixture, 'down.sql'), join(candidateFolder, 'down.sql'));
    const snapshots = join(root, 'snapshots');
    mkdirSync(snapshots);
    const capture = captureFromReport(
      task(
        {
          DB_PATH: db,
          PUNI_TASK: 'capture',
          PUNI_RELEASE: 'tx',
          PUNI_SNAPSHOT_DIR: snapshots,
          WBS_MCP_AUTHORIZATION_SERVER: AUTHORIZATION_SERVER,
        },
        root,
      ),
      CAPTURE_ID,
    ).capture;
    const migrated = task({ DB_PATH: db, PUNI_TASK: 'migrate' }, root).applied;
    const rollbackEnv = {
      DB_PATH: db,
      PUNI_TASK: 'rollback',
      PUNI_CAPTURE_BYTES: capture.bytes,
      PUNI_CAPTURE_SHA256: capture.sha256,
      PUNI_CAPTURE_TARGET: CAPTURE_ID.target,
      PUNI_CAPTURE_ATTEMPT: CAPTURE_ID.attempt,
      PUNI_CAPTURE_CANDIDATE: CAPTURE_ID.candidate,
    };
    expect(taskError(rollbackEnv, root)).toContain('CHECK constraint failed');
    expect(task({ DB_PATH: db, PUNI_TASK: 'status' }, root).applied).toEqual(migrated);
    const blocked = new Database(db);
    expect(blocked.query('SELECT allowed FROM lab_rollback_control WHERE id = 1').get()).toEqual({
      allowed: 0,
    });
    blocked.run('UPDATE lab_rollback_control SET allowed = 1 WHERE id = 1');
    blocked.close();
    expect(task(rollbackEnv, root).applied).toEqual(before);
    const restored = new Database(db, { readonly: true });
    expect(
      restored.query("SELECT name FROM sqlite_master WHERE name = 'lab_rollback_control'").all(),
    ).toEqual([]);
    restored.close();
  }, 60_000);

  it('reverses an older candidate migration after a newer baseline using the generated script', () => {
    const root = scratchSync('wbs-k3s-older-');
    roots.push(root);
    const db = join(root, 'wbs.sqlite');
    symlinkSync(join(BACKEND, 'src'), join(root, 'src'), 'dir');
    mkdirSync(join(root, 'drizzle'));
    const baseline = '20261005110000_newer_baseline';
    const candidate = '20261001020000_older_candidate';
    const addFolder = (name: string, table: string): void => {
      const folder = join(root, 'drizzle', name);
      mkdirSync(folder);
      writeFileSync(
        join(folder, 'migration.sql'),
        `CREATE TABLE ${table} (id INTEGER PRIMARY KEY);`,
      );
      writeFileSync(join(folder, 'down.sql'), `DROP TABLE ${table};`);
    };
    addFolder(baseline, 'baseline_table');
    Bun.spawnSync({ cmd: ['bun', '-e', `new (require('bun:sqlite').Database)('${db}').close()`] });
    expect(
      task({ DB_PATH: db, PUNI_TASK: 'migrate' }, root).applied.map((row) => row.name),
    ).toEqual([baseline]);
    const baselineDb = new Database(db);
    baselineDb.run('INSERT INTO baseline_table(id) VALUES (7)');
    baselineDb.close();
    addFolder(candidate, 'candidate_table');
    const snapshots = join(root, 'snapshots');
    mkdirSync(snapshots);
    const captured = captureFromReport(
      task(
        {
          DB_PATH: db,
          PUNI_TASK: 'capture',
          PUNI_RELEASE: 'tx',
          PUNI_SNAPSHOT_DIR: snapshots,
          WBS_MCP_AUTHORIZATION_SERVER: AUTHORIZATION_SERVER,
        },
        root,
      ),
      CAPTURE_ID,
    );
    expect(captured.capture.pending.map((row) => row.name)).toEqual([candidate]);
    expect(
      task({ DB_PATH: db, PUNI_TASK: 'migrate' }, root).applied.map((row) => row.name),
    ).toEqual([candidate, baseline]);
    const restored = task(
      {
        DB_PATH: db,
        PUNI_TASK: 'rollback',
        PUNI_CAPTURE_BYTES: captured.capture.bytes,
        PUNI_CAPTURE_SHA256: captured.capture.sha256,
        PUNI_CAPTURE_TARGET: CAPTURE_ID.target,
        PUNI_CAPTURE_ATTEMPT: CAPTURE_ID.attempt,
        PUNI_CAPTURE_CANDIDATE: CAPTURE_ID.candidate,
      },
      root,
    );
    expect(restored.applied.map(({ name, hash }) => ({ name, hash }))).toEqual([
      ...captured.capture.applied,
    ]);
    const restoredDb = new Database(db, { readonly: true });
    expect(restoredDb.query('SELECT id FROM baseline_table').all()).toEqual([{ id: 7 }]);
    expect(
      restoredDb.query("SELECT name FROM sqlite_master WHERE name = 'candidate_table'").all(),
    ).toEqual([]);
    restoredDb.close();
    task({ DB_PATH: db, PUNI_TASK: 'migrate' }, root);
    const effects = kubectlEffects({
      kubectl: 'kubectl',
      kubeconfig: null,
      context: 'lab',
      namespaces: { app: 'wbs', backend: 'wbs-solver' },
      stateDir: root,
      overlay: root,
      anonymousWorkPackagesStatus: 200,
      rolloutTimeoutSeconds: 5,
      jobTimeoutSeconds: 5,
      drainTimeoutMs: 1000,
      leaseDurationSeconds: 20,
      log: () => undefined,
    });
    const printed = effects.manualSchemaCommand('tx', 'img', CAPTURE_ID, captured.capture);
    expect(printed).toContain("'create' '-f'");
    const manifestPath = join(root, `${jobName('manual-rollback', 'tx')}.json`);
    const manifest = JSON.parse(readFileSync(manifestPath, 'utf8')) as {
      spec: {
        template: {
          spec: { containers: { image: string; env: { name: string; value: string }[] }[] };
        };
      };
    };
    const container = manifest.spec.template.spec.containers[0];
    expect(container.image).toBe('img');
    const manualEnv = Object.fromEntries(container.env.map(({ name, value }) => [name, value]));
    expect(manualEnv['PUNI_CAPTURE_SHA256']).toBe(captured.capture.sha256);
    expect(manualEnv['PUNI_CAPTURE_BYTES']).toBe(captured.capture.bytes);
    expect(
      task({ ...manualEnv, DB_PATH: db }, root).applied.map(({ name, hash }) => ({ name, hash })),
    ).toEqual([...captured.capture.applied]);
    const beforeTamper = task({ DB_PATH: db, PUNI_TASK: 'migrate' }, root);
    expect(() =>
      task(
        {
          ...manualEnv,
          DB_PATH: db,
          PUNI_CAPTURE_BYTES: captured.capture.bytes.replace('"pending"', '"tampered"'),
        },
        root,
      ),
    ).toThrow('migration capture SHA-256 differs from the recorded deploy attempt');
    expect(task({ DB_PATH: db, PUNI_TASK: 'status' }, root).applied).toEqual(beforeTamper.applied);
  }, 60_000);

  it('migrates, captures a verified snapshot and rolls back to the captured baseline', () => {
    const root = scratchSync('wbs-k3s-task-');
    roots.push(root);
    const db = join(root, 'wbs.sqlite');
    // The script refuses a missing database rather than creating an empty one.
    expect(() => task({ DB_PATH: db, PUNI_TASK: 'status' })).toThrow('does not exist');
    migrateCatalogueStore(db);

    // Start the schema Job at the completed catalogue and reverse every subsequent addition.
    const baseline = '20261115130000_add_step_catalogue';
    const tree = migrationTree();
    const boundary = tree.findIndex(({ name }) => name === baseline);
    expect(boundary).toBeGreaterThanOrEqual(0);
    const prefix = tree.slice(0, boundary + 1);
    const suffix = tree.slice(boundary + 1);
    expect(suffix.length).toBeGreaterThan(0);
    const baselineLedger = prefix.map(({ downHash, ...row }) => row);
    const legacy = Bun.spawnSync({
      cmd: ['bun', 'run', 'src/migrate-down-cli.ts', `--to=${baseline}`],
      cwd: BACKEND,
      env: { ...process.env, DB_PATH: db },
      stdout: 'pipe',
      stderr: 'pipe',
    });
    expect(legacy.exitCode, legacy.stderr.toString()).toBe(0);
    const predecessor = task({ DB_PATH: db, PUNI_TASK: 'status' });
    expect(predecessor.applied).toEqual(baselineLedger);
    mkdirSync(join(root, 'snapshots'));
    const captured = captureFromReport(
      task({
        DB_PATH: db,
        PUNI_TASK: 'capture',
        PUNI_RELEASE: 'r1',
        PUNI_SNAPSHOT_DIR: join(root, 'snapshots'),
        WBS_MCP_AUTHORIZATION_SERVER: AUTHORIZATION_SERVER,
      }),
      CAPTURE_ID,
    );
    expect(captured.capture.baseline).toBe(baseline);
    expect(captured.capture.applied).toEqual(prefix.map(({ name, hash }) => ({ name, hash })));
    // Proof: omitting the audit migration from the schema Job capture failed this comparison.
    expect(captured.capture.pending).toEqual(suffix.map(({ created_at, ...row }) => row));
    expect(captured.snapshot.path).toBe(join(root, 'snapshots', 'r1.sqlite'));
    expect(captured.snapshot.sha256).toMatch(/^[0-9a-f]{64}$/);

    const restored = task({ DB_PATH: db, PUNI_TASK: 'migrate' });
    expect(restored.applied).toEqual(tree.map(({ downHash, ...row }) => row));
    const rollbackEnv = {
      DB_PATH: db,
      PUNI_TASK: 'rollback',
      PUNI_CAPTURE_BYTES: captured.capture.bytes,
      PUNI_CAPTURE_SHA256: captured.capture.sha256,
      PUNI_CAPTURE_TARGET: CAPTURE_ID.target,
      PUNI_CAPTURE_ATTEMPT: CAPTURE_ID.attempt,
      PUNI_CAPTURE_CANDIDATE: CAPTURE_ID.candidate,
    };
    const missingCapture = Bun.spawnSync({
      cmd: ['bun', '-e', BACKEND_TASK_SCRIPT],
      cwd: BACKEND,
      env: { ...process.env, DB_PATH: db, PUNI_TASK: 'rollback' },
      stdout: 'pipe',
      stderr: 'pipe',
    });
    expect(missingCapture.exitCode).toBe(1);
    expect(stripVTControlCharacters(missingCapture.stderr.toString()).split('\n')).toContain(
      'error: exact-set rollback requires captured bytes, digest and caller identity',
    );
    expect(() =>
      task({
        ...rollbackEnv,
        PUNI_CAPTURE_BYTES: captured.capture.bytes.replace('"pending"', '"tampered"'),
      }),
    ).toThrow('migration capture SHA-256 differs from the recorded deploy attempt');
    expect(task({ DB_PATH: db, PUNI_TASK: 'status' }).applied).toEqual(restored.applied);
    expect(task(rollbackEnv).applied).toEqual(baselineLedger);
  }, 60_000);
});

describe('the capture Job audience preflight against the real be-01 CLI', () => {
  function legacyStore(): { db: string; snapshots: string } {
    const root = scratchSync('wbs-k3s-audience-');
    roots.push(root);
    const db = join(root, 'wbs.sqlite');
    migrateCatalogueStore(db);
    const sqlite = new Database(db);
    try {
      sqlite.run("INSERT INTO organization (id, name, created_at) VALUES ('org-a', 'org-a', 1)");
      sqlite.run(
        `INSERT INTO organization_trusted_issuer (id, organization_id, issuer, jwks_uri, default_audience, created_at)
         VALUES ('ti-legacy', 'org-a', 'https://ci.example', 'https://ci.example/jwks', 'wbs:org:org-a', 1)`,
      );
    } finally {
      sqlite.close();
    }
    return { db, snapshots: join(root, 'snapshots') };
  }

  it('refuses an unaccepted wbs:org registration before the snapshot', () => {
    const { db, snapshots } = legacyStore();
    const env = {
      DB_PATH: db,
      PUNI_TASK: 'capture',
      PUNI_RELEASE: 'tx',
      PUNI_SNAPSHOT_DIR: snapshots,
      WBS_MCP_AUTHORIZATION_SERVER: AUTHORIZATION_SERVER,
    };
    const refusal = taskError(env, BACKEND);
    expect(refusal).toContain('trusted issuer audience preflight refused (exit 3)');
    expect(refusal).toContain('not accepted: registration ti-legacy');
    expect(existsSync(snapshots)).toBe(false);
    expect(
      task({ ...env, WBS_ACCEPT_BREAKING_AUDIENCES: 'ti-legacy' }, BACKEND).snapshot?.path,
    ).toBe(join(snapshots, 'tx.sqlite'));
  }, 60_000);

  it('refuses a capture without the authorization server, before the snapshot', () => {
    const { db, snapshots } = legacyStore();
    const refusal = taskError(
      { DB_PATH: db, PUNI_TASK: 'capture', PUNI_RELEASE: 'tx', PUNI_SNAPSHOT_DIR: snapshots },
      BACKEND,
    );
    expect(refusal).toContain('WBS_MCP_AUTHORIZATION_SERVER must be set');
    expect(existsSync(snapshots)).toBe(false);
  }, 60_000);

  it("judges stored audiences against the candidate overlay's server, not the live one", () => {
    const { db, snapshots } = legacyStore();
    // A registration the live server admits, re-made under it after the legacy one was removed.
    const live = 'https://wbs-old.example/mcp/oauth';
    const sqlite = new Database(db);
    try {
      sqlite.run("DELETE FROM organization_trusted_issuer WHERE id = 'ti-legacy'");
      sqlite.run(
        `INSERT INTO organization_trusted_issuer (id, organization_id, issuer, jwks_uri, default_audience, created_at)
         VALUES ('ti-live', 'org-a', 'https://ci.example', 'https://ci.example/jwks', '${live}/org/org-a', 1)`,
      );
    } finally {
      sqlite.close();
    }
    const env = {
      DB_PATH: db,
      PUNI_TASK: 'capture',
      PUNI_RELEASE: 'tx',
      PUNI_SNAPSHOT_DIR: snapshots,
    };
    const refusal = taskError(
      { ...env, WBS_MCP_AUTHORIZATION_SERVER: AUTHORIZATION_SERVER },
      BACKEND,
    );
    expect(refusal).toContain('trusted issuer audience preflight refused (exit 3)');
    expect(refusal).toContain('registration ti-live');
    expect(existsSync(snapshots)).toBe(false);
    // The same store passes against the live server: only the candidate's value catches it.
    expect(task({ ...env, WBS_MCP_AUTHORIZATION_SERVER: live }, BACKEND).snapshot).not.toBeNull();
  }, 60_000);
});

describe('captureFromReport', () => {
  const report: BackendTaskReport = {
    applied: [{ name: '0001', hash: 'a'.repeat(64) }],
    folders: [
      { name: '0001', hash: 'a'.repeat(64), downSha256: 'c'.repeat(64) },
      { name: '0002', hash: 'b'.repeat(64), downSha256: 'd'.repeat(64) },
    ],
    snapshot: { path: '/data/snapshots/r.sqlite', sha256: 'f'.repeat(64) },
  };

  it('derives the baseline and pending down scripts', () => {
    expect(captureFromReport(report, CAPTURE_ID).capture).toEqual(
      sealMigrationCapture(
        CAPTURE_ID,
        [{ name: '0001', hash: 'a'.repeat(64) }],
        [{ name: '0002', hash: 'b'.repeat(64), downHash: 'd'.repeat(64) }],
      ),
    );
  });

  it('refuses a capture whose applied migration the candidate edited', () => {
    const edited = {
      ...report,
      folders: [{ name: '0001', hash: 'changed', downSha256: 'c'.repeat(64) }],
    };
    expect(() => captureFromReport(edited, CAPTURE_ID)).toThrow('carries a different migration');
  });

  it('refuses a pending migration without a down script', () => {
    const missing = {
      ...report,
      folders: [report.folders[0], { name: '0002', hash: 'b'.repeat(64), downSha256: null }],
    };
    expect(() => captureFromReport(missing, CAPTURE_ID)).toThrow('0002 has no down.sql');
  });
});

describe('parseTaskReport', () => {
  it('requires exactly one marked result line', () => {
    expect(() => parseTaskReport('migrations applied\n')).toThrow('0 result lines');
    const line = `PUNI_RESULT ${JSON.stringify({ applied: [], folders: [], snapshot: null })}`;
    expect(() => parseTaskReport(`${line}\n${line}\n`)).toThrow('2 result lines');
    expect(parseTaskReport(`noise\n${line}\n`).applied).toEqual([]);
  });
});

describe('backendTaskJob', () => {
  it('can never run a second pod beside the first and satisfies trusted admission', () => {
    const job = backendTaskJob(
      { namespaces: { app: 'wbs', backend: 'wbs-solver' } },
      'wbs-migrate-x',
      'img@sha256:1',
      {},
    );
    const spec = job['spec'] as Record<string, unknown>;
    expect(spec['backoffLimit']).toBe(0);
    expect(spec['podReplacementPolicy']).toBe('Failed');
    const pod = (spec['template'] as { spec: Record<string, unknown> }).spec;
    expect(pod['serviceAccountName']).toBe('wbs-backend');
    expect(pod['automountServiceAccountToken']).toBe(false);
    expect(pod['nodeSelector']).toEqual({ 'puni.dev/capability-product': 'true' });
  });

  it('keeps object names within the Kubernetes limit', () => {
    expect(
      jobName('manual-rollback', 'b'.repeat(12) + '-' + 'c'.repeat(12)).length,
    ).toBeLessThanOrEqual(63);
  });
});

describe('run', () => {
  it('kills a subprocess past its deadline', async () => {
    const started = Date.now();
    expect(await rejection(run(['sleep', '5'], null, 200))).toContain(
      'exceeded 200ms and was killed',
    );
    expect(Date.now() - started).toBeLessThan(2000);
  });
});

/** A kubectl stand-in: Jobs are absent, one backend pod runs, and every create is logged. */
function fakeKubectl(root: string): { path: string; log: string } {
  const path = join(root, 'kubectl');
  const log = join(root, 'calls.log');
  writeFileSync(
    path,
    [
      '#!/usr/bin/env bash',
      `echo "$*" >> ${log}`,
      'case "$*" in',
      '  *" get job "*) echo "Error from server (NotFound): jobs not found" >&2; exit 1 ;;',
      '  *" get pods "*) echo "pod/wbs-backend-5c9f-abcde" ;;',
      '  *) exit 0 ;;',
      'esac',
      '',
    ].join('\n'),
  );
  chmodSync(path, 0o755);
  writeFileSync(log, '');
  return { path, log };
}

describe('schema Jobs through the kubectl adapter', () => {
  it('prints an executable manual recovery command with the pinned kubeconfig and intact arguments', () => {
    const root = scratchSync('wbs-k3s-manual-');
    roots.push(root);
    const spaced = join(root, "manual state's files");
    mkdirSync(spaced);
    const kubectl = join(spaced, 'kubectl fake');
    const argumentLog = join(root, 'arguments.log');
    writeFileSync(kubectl, '#!/usr/bin/env bash\nprintf "%s\\n" "$@" > "$ARG_LOG"\n');
    chmodSync(kubectl, 0o755);
    const kubeconfig = join(spaced, 'credentials with spaces');
    const effects = kubectlEffects({
      kubectl,
      kubeconfig,
      context: 'same named context',
      namespaces: { app: 'wbs', backend: 'wbs-solver' },
      stateDir: spaced,
      overlay: root,
      anonymousWorkPackagesStatus: 200,
      rolloutTimeoutSeconds: 5,
      jobTimeoutSeconds: 5,
      drainTimeoutMs: 1000,
      leaseDurationSeconds: 20,
      log: () => undefined,
    });
    const command = effects.manualSchemaCommand(
      'tx',
      'img',
      CAPTURE_ID,
      sealMigrationCapture(CAPTURE_ID, [], []),
    );
    const invocation = Bun.spawnSync({
      cmd: ['bash', '-c', command],
      env: { ...process.env, ARG_LOG: argumentLog },
      stdout: 'pipe',
      stderr: 'pipe',
    });
    expect(invocation.exitCode).toBe(0);
    expect(readFileSync(argumentLog, 'utf8').trimEnd().split('\n')).toEqual([
      '--kubeconfig',
      kubeconfig,
      '--context',
      'same named context',
      'create',
      '-f',
      join(spaced, 'wbs-manual-rollback-tx.json'),
    ]);
  });

  it('refuses a foreign capture before rendering manual recovery or contacting the cluster', async () => {
    const root = scratchSync('wbs-k3s-kubectl-');
    roots.push(root);
    const kubectl = fakeKubectl(root);
    const effects = kubectlEffects({
      kubectl: kubectl.path,
      kubeconfig: null,
      context: 'lab',
      namespaces: { app: 'wbs', backend: 'wbs-solver' },
      stateDir: root,
      overlay: root,
      anonymousWorkPackagesStatus: 200,
      rolloutTimeoutSeconds: 5,
      jobTimeoutSeconds: 5,
      drainTimeoutMs: 1000,
      leaseDurationSeconds: 20,
      log: () => undefined,
    });
    const capture = sealMigrationCapture(CAPTURE_ID, [], []);
    const foreign = sealMigrationCapture({ ...CAPTURE_ID, target: 'another-target' }, [], []);
    expect(() => effects.manualSchemaCommand('tx', 'img', CAPTURE_ID, foreign)).toThrow(
      'belongs to another target, attempt or candidate',
    );
    expect(await rejection(effects.rollbackSchema('tx', 'img', CAPTURE_ID, foreign))).toContain(
      'belongs to another target, attempt or candidate',
    );
    expect(readFileSync(kubectl.log, 'utf8')).toBe('');
    expect(() => effects.manualSchemaCommand('tx', 'another-image', CAPTURE_ID, capture)).toThrow(
      'schema Job caller differs',
    );
    expect(
      await rejection(effects.rollbackSchema('another-attempt', 'img', CAPTURE_ID, capture)),
    ).toContain('schema Job caller differs');
  });

  for (const [name, start] of [
    ['migrate', (effects: ReturnType<typeof kubectlEffects>) => effects.migrate('tx', 'img')],
    [
      'observeDownMigrations',
      (effects: ReturnType<typeof kubectlEffects>) => effects.observeDownMigrations('tx', 'img'),
    ],
    [
      'rollbackSchema',
      (effects: ReturnType<typeof kubectlEffects>) =>
        effects.rollbackSchema('tx', 'img', CAPTURE_ID, sealMigrationCapture(CAPTURE_ID, [], [])),
    ],
    ['capture', (effects: ReturnType<typeof kubectlEffects>) => effects.capture(CAPTURE_ID, 'img')],
  ] as const) {
    it(`refuses every schema Job while a writer runs: ${name}`, async () => {
      const root = scratchSync('wbs-k3s-kubectl-');
      roots.push(root);
      const kubectl = fakeKubectl(root);
      const effects = kubectlEffects({
        kubectl: kubectl.path,
        kubeconfig: null,
        context: 'lab',
        namespaces: { app: 'wbs', backend: 'wbs-solver' },
        stateDir: root,
        overlay: root,
        anonymousWorkPackagesStatus: 200,
        rolloutTimeoutSeconds: 5,
        jobTimeoutSeconds: 5,
        drainTimeoutMs: 1000,
        leaseDurationSeconds: 20,
        candidateAuthorizationServer: AUTHORIZATION_SERVER,
        log: () => undefined,
      });
      expect(await rejection(start(effects))).toContain(
        'writer pods exist (pod/wbs-backend-5c9f-abcde)',
      );
      expect(readFileSync(kubectl.log, 'utf8')).not.toContain(' create ');
    });
  }
});

describe('the capture Job manifest', () => {
  it("passes the candidate overlay's server and the backend Secret, never the live ConfigMap", async () => {
    const root = scratchSync('wbs-k3s-capture-env-');
    roots.push(root);
    const kubectl = fakeKubectl(root);
    const effects = kubectlEffects({
      kubectl: kubectl.path,
      kubeconfig: null,
      context: 'lab',
      namespaces: { app: 'wbs', backend: 'wbs-solver' },
      stateDir: root,
      overlay: root,
      anonymousWorkPackagesStatus: 200,
      rolloutTimeoutSeconds: 5,
      jobTimeoutSeconds: 5,
      drainTimeoutMs: 1000,
      leaseDurationSeconds: 20,
      acceptBreakingAudiences: ['ti-legacy', 'ti-other'],
      candidateAuthorizationServer: AUTHORIZATION_SERVER,
      olderCandidateDeclared: true,
      log: () => undefined,
    });
    // The fake cluster has a writer, so the Job is rendered and kept, then refused.
    const candidate = `registry.example/be-01@sha256:${'a'.repeat(64)}`;
    await rejection(effects.capture({ ...CAPTURE_ID, candidate }, candidate));
    const job = JSON.parse(
      readFileSync(join(root, `${jobName('capture', CAPTURE_ID.attempt)}.json`), 'utf8'),
    ) as {
      spec: {
        template: { spec: { containers: { image: string; env: unknown[]; envFrom?: unknown }[] } };
      };
    };
    const [container] = job.spec.template.spec.containers;
    expect(container.image).toBe(candidate);
    expect(container.env).toContainEqual({
      name: 'WBS_ACCEPT_BREAKING_AUDIENCES',
      value: 'ti-legacy,ti-other',
    });
    expect(container.env).toContainEqual({
      name: 'WBS_MCP_AUTHORIZATION_SERVER',
      value: AUTHORIZATION_SERVER,
    });
    expect(container.env).toContainEqual({ name: 'PUNI_OLDER_CANDIDATE', value: '1' });
    expect(JSON.stringify(container)).not.toContain('configMapKeyRef');
    expect(container.envFrom).toEqual([{ secretRef: { name: 'wbs-backend-secrets' } }]);
    const migrate = backendTaskJob(
      { namespaces: { app: 'wbs', backend: 'wbs-solver' } },
      'wbs-migrate-x',
      'img',
      { PUNI_TASK: 'migrate' },
    ) as { spec: { template: { spec: { containers: Record<string, unknown>[] } } } };
    expect(migrate.spec.template.spec.containers[0]).not.toHaveProperty('envFrom');
  });
});

describe('authorizationServerOfRendered', () => {
  const configMap = (namespace: string, data: Record<string, string>) =>
    `---\napiVersion: v1\nkind: ConfigMap\nmetadata:\n  name: wbs-backend-config\n  namespace: ${namespace}\ndata:\n${Object.entries(
      data,
    )
      .map(([key, value]) => `  ${key}: ${value}`)
      .join('\n')}\n`;

  it("reads the backend ConfigMap's server", () => {
    expect(
      authorizationServerOfRendered(
        `---\nkind: Namespace\nmetadata:\n  name: wbs\n${configMap('wbs-solver', {
          AUTH_MODE: 'oidc',
          WBS_MCP_AUTHORIZATION_SERVER: AUTHORIZATION_SERVER,
        })}`,
        'wbs-solver',
      ),
    ).toBe(AUTHORIZATION_SERVER);
  });

  it('refuses a candidate overlay without the server', () => {
    expect(() =>
      authorizationServerOfRendered(configMap('wbs-solver', { AUTH_MODE: 'oidc' }), 'wbs-solver'),
    ).toThrow("the candidate overlay's wbs-backend-config lacks WBS_MCP_AUTHORIZATION_SERVER");
    expect(() =>
      authorizationServerOfRendered(
        configMap('wbs', { WBS_MCP_AUTHORIZATION_SERVER: AUTHORIZATION_SERVER }),
        'wbs-solver',
      ),
    ).toThrow('renders no wbs-solver/wbs-backend-config');
  });
});

describe('parseLease', () => {
  it('reads holder, renewal, duration, park state and journal', () => {
    const lease = parseLease(
      JSON.stringify({
        metadata: {
          uid: 'lease-uid',
          resourceVersion: '42',
          annotations: { 'puni.dev/journal': '/j.json', 'puni.dev/parked': 'rollback-failed' },
        },
        spec: {
          holderIdentity: 'tx#run',
          renewTime: '2026-09-18T05:00:00.000000Z',
          leaseDurationSeconds: 20,
        },
      }),
    );
    expect(lease).toEqual({
      uid: 'lease-uid',
      journalRequired: false,
      holder: 'tx#run',
      renewedAtMs: Date.parse('2026-09-18T05:00:00.000Z'),
      durationSeconds: 20,
      parked: 'rollback-failed',
      journal: '/j.json',
      version: '42',
    });
  });

  it('refuses a Lease without a renewal time', () => {
    expect(() =>
      parseLease(
        JSON.stringify({ metadata: { resourceVersion: '1' }, spec: { holderIdentity: 'x' } }),
      ),
    ).toThrow('lacks holderIdentity, renewTime');
  });
});

describe('backend rollouts through the kubectl adapter', () => {
  it('moves the backup CronJob with every backend rollout', async () => {
    const root = scratchSync('wbs-k3s-kubectl-');
    roots.push(root);
    const kubectl = fakeKubectl(root);
    const effects = kubectlEffects({
      kubectl: kubectl.path,
      kubeconfig: null,
      context: 'lab',
      namespaces: { app: 'wbs', backend: 'wbs-solver' },
      stateDir: root,
      overlay: root,
      anonymousWorkPackagesStatus: 200,
      rolloutTimeoutSeconds: 5,
      jobTimeoutSeconds: 5,
      drainTimeoutMs: 1000,
      leaseDurationSeconds: 20,
      log: () => undefined,
    });
    const image = (tier: string) => `registry.example/${tier}@sha256:${'1'.repeat(64)}`;
    await effects.rolloutTiers({
      sourceSha: 'a'.repeat(40),
      images: {
        backend: image('be'),
        gateway: image('gw'),
        frontend: image('fe'),
        mcp: image('mcp'),
      },
    });
    const calls = readFileSync(kubectl.log, 'utf8').split('\n');
    const cron = calls.findIndex((line) => line.includes('patch cronjob sqlite-backup'));
    expect(cron).toBeGreaterThanOrEqual(0);
    expect(calls[cron]).toContain(`"name":"backup","image":"${image('be')}"`);
    expect(cron).toBeLessThan(
      calls.findIndex((line) => line.includes('patch deployment wbs-backend')),
    );
    const verify = calls.findIndex((line) => line.includes('patch cronjob sqlite-backup-verify'));
    expect(calls[verify]).toContain(`"name":"verify","image":"${image('be')}"`);
    expect(verify).toBeLessThan(
      calls.findIndex((line) => line.includes('patch deployment wbs-backend')),
    );
  });
});

describe('replay Jobs through kubectl', () => {
  for (const task of ['inventory', 'capabilities'] as const) {
    for (const fault of [
      'none',
      'image',
      'command',
      'mount',
      'subPath',
      'subPathExpr',
      'readOnly',
      'mountPropagation',
      'recursiveReadOnly',
      'defaults',
      'status',
      'empty-logs',
      'diagnostic-exit',
      'diagnostic-spawn',
    ] as const) {
      it(`binds reused replay ${task} Job output to its image and command: ${fault}`, async () => {
        const root = scratchSync('wbs-replay-job-');
        roots.push(root);
        const image = `be@sha256:${'1'.repeat(64)}`;
        const kubectl = join(root, 'kubectl');
        const commands = await import('./replay-capability');
        const command =
          task === 'inventory'
            ? commands.buildReplayInventoryCommand()
            : commands.buildReplayCapabilitiesCommand();
        const observed: Record<string, unknown> = {
          ...backendTaskJob(
            { namespaces: { app: 'wbs', backend: 'wbs-solver' } },
            jobName(task === 'inventory' ? 'replay-inventory' : 'replay-kinds', 'tx'),
            image,
            {},
            command,
          ),
          status: ['status', 'empty-logs', 'diagnostic-exit', 'diagnostic-spawn'].includes(fault)
            ? { failed: 1 }
            : { succeeded: 1 },
        };
        const pod = (
          observed['spec'] as {
            template: {
              spec: {
                containers: {
                  image: string;
                  command: readonly string[];
                  volumeMounts: Record<string, unknown>[];
                }[];
                volumes: { persistentVolumeClaim: { claimName: string } }[];
              };
            };
          }
        ).template.spec;
        if (fault === 'image') pod.containers[0].image = `be@sha256:${'2'.repeat(64)}`;
        if (fault === 'command') pod.containers[0].command = ['echo', '[]'];
        if (fault === 'mount') pod.volumes[0].persistentVolumeClaim.claimName = 'foreign-database';
        const mount = pod.containers[0].volumeMounts[0];
        if (fault === 'subPath' || fault === 'subPathExpr')
          mount[fault] = 'foreign-database-directory';
        if (fault === 'readOnly') mount['readOnly'] = true;
        if (fault === 'mountPropagation') mount['mountPropagation'] = 'HostToContainer';
        if (fault === 'recursiveReadOnly') mount['recursiveReadOnly'] = 'Enabled';
        if (fault === 'defaults') {
          Object.assign(mount, {
            subPath: '',
            subPathExpr: '',
            readOnly: false,
            mountPropagation: 'None',
          });
          Object.assign(pod.containers[0], {
            imagePullPolicy: 'IfNotPresent',
            terminationMessagePath: '/dev/termination-log',
            terminationMessagePolicy: 'File',
          });
          Object.assign(pod, { dnsPolicy: 'ClusterFirst', schedulerName: 'default-scheduler' });
        }
        writeFileSync(join(root, 'observed.json'), JSON.stringify(observed));
        writeFileSync(
          kubectl,
          `#!/usr/bin/env bash\ncase "$*" in\n*"get job"*"-o name"*) echo job/reused ;;\n*"get job"*) cat '${root}/observed.json' ;;\n*"get pods"*) printf '%s\\n' "$@" > '${root}/pod-args'; ${fault === 'diagnostic-exit' ? "echo 'pod status API unavailable' >&2; exit 42" : "echo 'task-pod Failed task 137 OOMKilled'"} ;;\n*"logs"*) ${fault === 'empty-logs' ? ':' : fault === 'diagnostic-spawn' ? `rm '${kubectl}'; echo 'original task output'` : "echo '[]'"} ;;\n*) echo "unexpected $*" >&2; exit 1 ;;\nesac\n`,
        );
        chmodSync(kubectl, 0o755);
        const effects = kubectlEffects({
          kubectl,
          kubeconfig: null,
          context: 'lab',
          namespaces: { app: 'wbs', backend: 'wbs-solver' },
          stateDir: root,
          overlay: root,
          anonymousWorkPackagesStatus: 200,
          rolloutTimeoutSeconds: 1,
          jobTimeoutSeconds: 1,
          drainTimeoutMs: 1000,
          leaseDurationSeconds: 20,
          log: () => undefined,
        });
        const observe = () =>
          task === 'inventory'
            ? effects.observeReplayInventory('tx', image)
            : effects.observeReplayCapabilities('tx', image);
        if (fault === 'none' || fault === 'defaults')
          expect(await observe()).toEqual(task === 'inventory' ? [] : { image, capabilities: [] });
        else {
          const failure = await rejection(observe());
          expect(failure).toContain(
            ['status', 'empty-logs', 'diagnostic-exit', 'diagnostic-spawn'].includes(fault)
              ? `job ${jobName(task === 'inventory' ? 'replay-inventory' : 'replay-kinds', 'tx')} failed:`
              : 'replay Job',
          );
          if (fault === 'diagnostic-spawn') {
            expect(failure).toContain('original task output');
            expect(failure).toContain('pod status unavailable:');
            expect(failure).toContain('ENOENT');
          } else if (['status', 'empty-logs', 'diagnostic-exit'].includes(fault)) {
            expect(readFileSync(join(root, 'pod-args'), 'utf8').trim().split('\n')).toEqual([
              '--context',
              'lab',
              '-n',
              'wbs-solver',
              'get',
              'pods',
              '-l',
              `batch.kubernetes.io/job-name=${jobName(task === 'inventory' ? 'replay-inventory' : 'replay-kinds', 'tx')}`,
              '-o',
              'custom-columns=NAME:.metadata.name,PHASE:.status.phase,REASON:.status.reason,CONTAINER:.status.containerStatuses[*].name,EXIT:.status.containerStatuses[*].state.terminated.exitCode,TERMINATED:.status.containerStatuses[*].state.terminated.reason,WAITING:.status.containerStatuses[*].state.waiting.reason',
            ]);
            if (fault === 'diagnostic-exit') {
              expect(failure).toContain('[]');
              expect(failure).toContain('pod status (kubectl exit 42):');
              expect(failure).toContain('pod status API unavailable');
            } else {
              expect(failure).toContain('task-pod Failed task 137 OOMKilled');
            }
          }
        }
      });
    }
  }
});

/** API fixture executes the emitted command locally; it never pretends to enforce a Kubernetes mount. */
function observationKubectl(root: string, fault = '') {
  const path = join(root, 'kubectl-observation');
  const log = join(root, 'observation-calls.jsonl');
  writeFileSync(log, '');
  const backend = BACKEND;
  writeFileSync(
    path,
    `#!${process.execPath}
import {appendFileSync,chmodSync,existsSync,mkdirSync,readFileSync,writeFileSync} from 'node:fs';
import {join} from 'node:path';
const root=${JSON.stringify(root)};
const fault=existsSync(join(root,'observation-fault'))?readFileSync(join(root,'observation-fault'),'utf8'):${JSON.stringify(fault)};
const args=process.argv.slice(2);
appendFileSync(${JSON.stringify(log)},JSON.stringify(args)+'\\n');
const emit=(value)=>console.log(JSON.stringify(value));
if(args.includes('create')) {
 const job=JSON.parse(await Bun.stdin.text());
 if(existsSync(join(root,'admitted-images'))&&!JSON.parse(readFileSync(join(root,'admitted-images'),'utf8')).includes(job.spec.template.spec.containers[0].image)) throw new Error('image not admitted');
 job.metadata.uid='uid-'+job.metadata.name;
 job.spec.template.spec.serviceAccount=job.spec.template.spec.serviceAccountName;
 job.status={succeeded:1,failed:0,conditions:[{type:'Complete',status:'True'}]};
 writeFileSync(join(root,job.metadata.name+'.api.json'),JSON.stringify(job));
 writeFileSync(join(root,'last-job'),job.metadata.name);
 emit(job);
} else if(args.includes('get')&&args.includes('job')) {
 const name=args[args.indexOf('job')+1];
 const stored=join(root,name+'.api.json');
 if(!existsSync(stored)) {if(fault==='stale') emit({kind:'Job'});process.exit(0);}
 emit(JSON.parse(readFileSync(stored,'utf8')));
} else if(args.includes('get')&&args.includes('pods')) {
 const name=readFileSync(join(root,'last-job'),'utf8');
 const job=JSON.parse(readFileSync(join(root,name+'.api.json'),'utf8'));
 const spec=job.spec.template.spec;
 if(fault==='pod-image') spec.containers[0].image='foreign';
 const pod={metadata:{name:'pod-'+name,namespace:job.metadata.namespace,uid:'pod-uid-'+name,labels:job.spec.template.metadata.labels,ownerReferences:[{apiVersion:'batch/v1',kind:'Job',name,uid:job.metadata.uid,controller:true}]},spec,status:{phase:'Succeeded',containerStatuses:[{name:'task',image:spec.containers[0].image,imageID:'containerd://'+spec.containers[0].image,restartCount:0,state:{terminated:{exitCode:0,reason:'Completed'}},volumeMounts:[{name:'source',mountPath:'/data',readOnly:true,recursiveReadOnly:fault==='recursive-status'?'Disabled':'Enabled'}]}]}};
 if(fault==='config-status') pod.status.containerStatuses[0].image='sha256:'+(spec.containers[0].image.endsWith('a'.repeat(64))?'c':'d').repeat(64);
 emit({items:[pod]});
} else if(args.includes('logs')) {
 const name=readFileSync(join(root,'last-job'),'utf8');
 const job=JSON.parse(readFileSync(join(root,name+'.api.json'),'utf8'));
 const purpose=name.split('-')[2];
 if(fault==='malformed-'+purpose) {console.log('{}');process.exit(0);}
 if(fault==='stalled-'+purpose) {await Bun.sleep(5000);console.log(JSON.stringify({protocol:'wbs-dependency-runtime',version:1,role:'backend',semantics:[]}));process.exit(0);}
 if(fault==='failed-'+purpose) process.exit(7);
 let cwd=${JSON.stringify(backend)};
 if(fault==='missing-'+purpose||fault==='unreadable-'+purpose) {
  cwd=join(root,'binary-'+purpose);mkdirSync(join(cwd,'src'),{recursive:true});
  if(fault==='unreadable-'+purpose) {
   if(process.getuid()===0) throw new Error('unreadable fixture requires nonroot');
   const cli=join(cwd,'src/dependency-capabilities-cli.ts');
   writeFileSync(cli,'console.log("must not execute")');chmodSync(cli,0);
  }
 }
 const child=Bun.spawnSync(job.spec.template.spec.containers[0].command,{cwd,env:{...process.env,DB_PATH:join(root,'nonexistent.sqlite')},stdout:'pipe',stderr:'pipe'});
 if(child.exitCode!==0) {process.stderr.write(child.stderr);process.exit(child.exitCode);}
 process.stdout.write(child.stdout);
} else {throw new Error('unmodeled observation kubectl call '+JSON.stringify(args));}
`,
  );
  chmodSync(path, 0o755);
  return { path, log };
}
function observationEffects(
  root: string,
  fault = '',
  stateDir = root,
  readConfigDigest: ConfigDigestReader | undefined = () =>
    Promise.resolve(`sha256:${'c'.repeat(64)}`),
) {
  const kubectl = observationKubectl(root, fault);
  return {
    kubectl,
    effects: kubectlEffects({
      readConfigDigest,
      kubectl: kubectl.path,
      kubeconfig: null,
      context: 'lab',
      namespaces: { app: 'wbs', backend: 'wbs-solver' },
      stateDir,
      overlay: root,
      anonymousWorkPackagesStatus: 200,
      rolloutTimeoutSeconds: 5,
      jobTimeoutSeconds: 1,
      drainTimeoutMs: 1000,
      leaseDurationSeconds: 20,
      log: () => undefined,
    }),
  };
}
const dependencyImage = `registry/wbs-be-01@sha256:${'a'.repeat(64)}`;

/** Real executor and binary adapter; the remaining cluster effects retain their stateful model. */
function mountedBinaryRelease(root: string, equalImages = false) {
  const identity = (fill: string, backendFill = fill): ReleaseIdentity => ({
    sourceSha: fill.repeat(40),
    images: {
      backend: `registry/wbs-be-01@sha256:${backendFill.repeat(64)}`,
      gateway: `registry/wbs-gw-01@sha256:${fill.repeat(64)}`,
      frontend: `registry/wbs-fe-01@sha256:${fill.repeat(64)}`,
      mcp: `registry/wbs-mcp-01@sha256:${fill.repeat(64)}`,
    },
  });
  const previous = identity('a');
  const candidate = identity('b', equalImages ? 'a' : 'b');
  const request: ReleaseRequest = {
    environment: 'local',
    cluster: { context: 'lab', uid: 'uid-lab' },
    namespaces: { app: 'wbs', backend: 'wbs-solver' },
    release: candidate,
    expectedCurrent: previous,
    admission: { package: 'pkg', activation: 'act' },
    flux: {
      namespace: 'flux-system',
      kustomization: 'wbs',
      gitRepository: 'deploy',
      desiredRevision: 'c'.repeat(40),
      previousRevision: 'd'.repeat(40),
    },
    recovers: null,
  };
  const fake = new FakeCluster(previous, ['0001_init'], 'd'.repeat(40));
  fake.sourceImages.set('d'.repeat(40), previous);
  fake.sourceImages.set('c'.repeat(40), candidate);
  for (const image of [previous.images.backend, candidate.images.backend])
    fake.migrationsByImage.set(image, [
      { name: '0001_init', hash: 'hash-0001_init', downSha256: 'down-1' },
    ]);
  const { effects, kubectl } = observationEffects(root);
  writeFileSync(join(root, 'admitted-images'), '[]');
  const admit = fake.admitBackendImages.bind(fake);
  fake.admitBackendImages = async (images) => {
    await admit(images);
    writeFileSync(join(root, 'admitted-images'), JSON.stringify(images));
  };
  const observedWhileServing: boolean[] = [];
  const observations: DependencyBinaryObservation[] = [];
  fake.observeDependencyBinaries = async (attempt, incoming, retained) => {
    observedWhileServing.push(fake.backendReplicas === 1 && fake.writesOpen && !fake.fluxSuspended);
    const observed = await effects.observeDependencyBinaries(attempt, incoming, retained);
    observations.push(...observed);
    return observed;
  };
  const durable = fileJournal(join(root, 'release.json'));
  const journal = {
    path: durable.path,
    crashAfter: null as string | null,
    read: () => durable.read(),
    get stored() {
      return readFileSync(durable.path, 'utf8');
    },
    write(entry: JournalRecord) {
      durable.write(entry);
      if (this.crashAfter === entry.state.phase) {
        this.crashAfter = null;
        throw new CrashSignal(`crashed after ${entry.state.phase}`);
      }
    },
  };
  const execute = (heartbeatMs = 3_600_000) =>
    executeRelease(request, journal, fake, () => undefined, {
      clock: fake.clock,
      sleep: async (ms) => {
        fake.now += ms;
        await Promise.resolve();
      },
      heartbeatMs,
    });
  const manifests = () =>
    readFileSync(kubectl.log, 'utf8')
      .trim()
      .split('\n')
      .filter(Boolean)
      .map((line) => JSON.parse(line) as string[])
      .filter((call) => call.includes('create')).length;
  return {
    fake,
    journal,
    execute,
    request,
    kubectl,
    observedWhileServing,
    observations,
    manifests,
  };
}

describe('release binary preflight through the mounted kubectl adapter', () => {
  for (const equalImages of [false, true])
    it(`observes ${equalImages ? 'equal digests independently' : 'both exact digests'} before interrupting serving`, async () => {
      const root = scratchSync('k8s-release-binary-');
      roots.push(root);
      const fixture = mountedBinaryRelease(root, equalImages);
      expect((await fixture.execute()).phase).toBe('lease-released');
      expect(fixture.observedWhileServing).toEqual([true]);
      expect(fixture.manifests()).toBe(2);
      expect(fixture.observations.map((observation) => observation.capability)).toEqual([
        {
          image: fixture.request.release.images.backend,
          semantics: ['cross-project-dependencies-v1'],
        },
        {
          image: fixture.request.expectedCurrent.images.backend,
          semantics: ['cross-project-dependencies-v1'],
        },
      ]);
      for (const [index, role] of ['candidate', 'previous'].entries()) {
        const evidence = fixture.observations[index].evidence;
        expect(evidence.jobName).toStartWith(`wbs-dep-${role}-`);
        expect(evidence.jobUid).toBe(`uid-${evidence.jobName}`);
        expect(evidence.podUid).toBe(`pod-uid-${evidence.jobName}`);
        expect(evidence.commandSha256).toMatch(/^[a-f0-9]{64}$/);
      }
      expect(
        new Set(fixture.observations.map((observation) => observation.evidence.observationId)).size,
      ).toBe(2);
      expect(existsSync(join(root, 'nonexistent.sqlite'))).toBe(false);
    });

  it('refuses Lease loss during binary observation before protected effects', async () => {
    const root = scratchSync('k8s-release-binary-lease-');
    roots.push(root);
    const fixture = mountedBinaryRelease(root);
    const observe = fixture.fake.observeDependencyBinaries.bind(fixture.fake);
    fixture.fake.observeDependencyBinaries = async (...args) => {
      const observations = await observe(...args);
      fixture.fake.seedLease('foreign#run', '/state/foreign.json');
      return observations;
    };
    const refused = await fixture.execute().then(
      () => null,
      (cause: unknown) => cause,
    );
    expect(refused).toBeInstanceOf(LeaseLostError);
    expect(fixture.fake.calls.filter((call) => !call.endsWith('Lease'))).toEqual([
      'observeCluster',
      'admitBackendImages',
    ]);
    expect(fixture.journal.read()?.state.phase).toBe('images-admitted');
    expect(fixture.fake.backendReplicas).toBe(1);
    expect(fixture.fake.writesOpen).toBe(true);
    expect(fixture.fake.fluxSuspended).toBe(false);
    expect(fixture.fake.lease?.holder).toBe('foreign#run');
  });

  for (const resumes of [false, true])
    it(`retains sticky heartbeat loss after successful binary observation${resumes ? ' on interrupted resume' : ''}`, async () => {
      const root = scratchSync('k8s-release-binary-heartbeat-');
      roots.push(root);
      const fixture = mountedBinaryRelease(root);
      if (resumes) {
        fixture.journal.crashAfter = 'writes-closed';
        const interrupted = await fixture.execute().then(
          () => null,
          (cause: unknown) => cause,
        );
        expect(interrupted).toBeInstanceOf(CrashSignal);
      }
      let observing = false;
      let injected = false;
      let renewedAfterObservation = false;
      let retainedJournal = resumes ? fixture.journal.stored : '';
      const renew = fixture.fake.renewLease.bind(fixture.fake);
      fixture.fake.renewLease = async (holder) => {
        if (observing && !injected) {
          injected = true;
          throw new Error('heartbeat response lost during binary observation');
        }
        await renew(holder);
        if (injected && !observing) renewedAfterObservation = true;
      };
      const observe = fixture.fake.observeDependencyBinaries.bind(fixture.fake);
      fixture.fake.observeDependencyBinaries = async (...args) => {
        if (!resumes) retainedJournal = fixture.journal.stored;
        observing = true;
        const observations = await observe(...args);
        observing = false;
        return observations;
      };
      const serving = {
        images: { ...fixture.fake.images },
        replicas: fixture.fake.backendReplicas,
        open: fixture.fake.writesOpen,
        flux: fixture.fake.fluxSuspended,
      };
      fixture.fake.calls.splice(0);
      const refused = await fixture.execute(1).then(
        () => null,
        (cause: unknown) => cause,
      );
      expect(injected).toBe(true);
      expect(renewedAfterObservation).toBe(true);
      expect(refused).toBeInstanceOf(LeaseLostError);
      expect(fixture.fake.calls.filter((call) => !call.endsWith('Lease'))).toEqual(
        resumes ? ['admitBackendImages'] : ['observeCluster', 'admitBackendImages'],
      );
      expect(fixture.journal.stored).toBe(retainedJournal);
      expect({
        images: fixture.fake.images,
        replicas: fixture.fake.backendReplicas,
        open: fixture.fake.writesOpen,
        flux: fixture.fake.fluxSuspended,
      }).toEqual(serving);
    });

  for (const role of ['candidate', 'previous'])
    for (const fault of ['missing', 'unreadable', 'malformed', 'stalled'])
      it(`refuses ${fault} ${role} before serving interruption or generic rollback`, async () => {
        const root = scratchSync('k8s-release-binary-refusal-');
        roots.push(root);
        const fixture = mountedBinaryRelease(root, true);
        writeFileSync(join(root, 'observation-fault'), `${fault}-${role}`);
        const started = Date.now();
        expect(await rejection(fixture.execute())).not.toBe('resolved');
        expect(fixture.observedWhileServing).toEqual([true]);
        expect(fixture.fake.backendReplicas).toBe(1);
        expect(fixture.fake.writesOpen).toBe(true);
        expect(fixture.fake.fluxSuspended).toBe(false);
        expect(fixture.journal.read()?.state.phase).toBe('images-admitted');
        expect(fixture.fake.calls.filter((call) => !call.endsWith('Lease'))).toEqual([
          'observeCluster',
          'admitBackendImages',
        ]);
        expect(fixture.fake.lease).not.toBeNull();
        if (fault === 'stalled') expect(Date.now() - started).toBeLessThan(3000);
      });

  for (const phase of ['smoke-passed', 'writes-closed', 'rollback-started'])
    it(`reobserves and refreshes admission on resume from ${phase} before any protected effect`, async () => {
      const root = scratchSync('k8s-release-binary-resume-');
      roots.push(root);
      const fixture = mountedBinaryRelease(root);
      if (phase === 'rollback-started') fixture.fake.faults.set('migrate', new Error('abort'));
      fixture.journal.crashAfter = phase;
      const interrupted = await fixture.execute().then(
        () => null,
        (cause: unknown) => cause,
      );
      expect(interrupted).toBeInstanceOf(CrashSignal);
      expect(fixture.manifests()).toBe(2);
      const durable = fixture.journal.stored;
      const serving = {
        images: { ...fixture.fake.images },
        replicas: fixture.fake.backendReplicas,
        open: fixture.fake.writesOpen,
        flux: fixture.fake.fluxSuspended,
      };
      const leaseUid = fixture.fake.lease?.uid;
      fixture.fake.approved = [];
      writeFileSync(join(root, 'admitted-images'), '[]');
      writeFileSync(join(root, 'observation-fault'), 'missing-previous');
      fixture.fake.calls.splice(0);
      expect(await rejection(fixture.execute())).toMatch(/not found/i);
      expect(fixture.manifests()).toBe(4);
      expect(fixture.fake.approved).toEqual([
        fixture.request.release.images.backend,
        fixture.request.expectedCurrent.images.backend,
      ]);
      expect(fixture.journal.stored).toBe(durable);
      expect(fixture.fake.calls.filter((call) => !call.endsWith('Lease'))).toEqual([
        'admitBackendImages',
      ]);
      expect(fixture.fake.lease?.uid).toBe(leaseUid);
      expect(fixture.fake.lease?.parked).toBeNull();
      expect({
        images: fixture.fake.images,
        replicas: fixture.fake.backendReplicas,
        open: fixture.fake.writesOpen,
        flux: fixture.fake.fluxSuspended,
      }).toEqual(serving);
    });
});
describe('dependency observations through kubectlEffects', () => {
  it('passes the injected config reader to store observations before kubectl', async () => {
    const root = scratchSync('k8s-config-store-');
    roots.push(root);
    const { effects, kubectl } = observationEffects(root, '', root, () =>
      Promise.reject(new Error('store config unavailable')),
    );
    expect(await rejection(effects.observeDependencyStore('tx', dependencyImage))).toContain(
      'store config unavailable',
    );
    expect(readFileSync(kubectl.log, 'utf8')).toBe('');
  });

  it('resolves distinct verified configs for candidate and previous through the injected reader', async () => {
    const root = scratchSync('k8s-config-adapter-');
    roots.push(root);
    const previous = `registry/wbs-be-01@sha256:${'b'.repeat(64)}`;
    const reads: string[] = [];
    const { effects } = observationEffects(root, 'config-status', root, (ref, timeoutMs) => {
      expect(timeoutMs).toBeGreaterThan(0);
      expect(timeoutMs).toBeLessThanOrEqual(1000);
      reads.push(ref);
      return Promise.resolve(`sha256:${(ref === dependencyImage ? 'c' : 'd').repeat(64)}`);
    });
    expect(
      (await effects.observeDependencyBinaries('tx', dependencyImage, previous)).map(
        (observation) => observation.evidence.image,
      ),
    ).toEqual([dependencyImage, previous]);
    expect(reads).toEqual([dependencyImage, previous]);
  });
  it('refuses candidate config substitution for the retained image with matching imageID', async () => {
    const root = scratchSync('k8s-config-substitution-');
    roots.push(root);
    const { effects } = observationEffects(root, 'config-status');
    expect(
      await rejection(
        effects.observeDependencyBinaries(
          'tx',
          dependencyImage,
          `registry/wbs-be-01@sha256:${'b'.repeat(64)}`,
        ),
      ),
    ).toContain('status image differs');
  });

  it('independently invokes equal images with fresh roles while backend remains live', async () => {
    const root = scratchSync('k8s-dependency-adapter-');
    roots.push(root);
    const { effects, kubectl } = observationEffects(root);
    const observations = await effects.observeDependencyBinaries(
      'tx',
      dependencyImage,
      dependencyImage,
    );
    expect(observations.map((observation) => observation.capability)).toEqual([
      { image: dependencyImage, semantics: ['cross-project-dependencies-v1'] },
      { image: dependencyImage, semantics: ['cross-project-dependencies-v1'] },
    ]);
    expect(new Set(observations.map((observation) => observation.evidence.jobName)).size).toBe(2);
    expect(
      new Set(observations.map((observation) => observation.evidence.observationId)).size,
    ).toBe(2);
    const calls = readFileSync(kubectl.log, 'utf8')
      .trim()
      .split('\n')
      .map((line) => JSON.parse(line) as string[]);
    expect(calls.filter((call) => call.includes('create'))).toHaveLength(2);
    expect(
      calls
        .filter((call) => call.includes('logs'))
        .every(
          (call) =>
            call.includes('-c') &&
            !call.includes('--all-containers') &&
            call.some((argument) => argument.startsWith('pod-')),
        ),
    ).toBe(true);
    expect(
      calls.every(
        (call) => !call.some((argument) => /writer=true|scale|patch|delete|cronjob/.test(argument)),
      ),
    ).toBe(true);
    expect(existsSync(join(root, 'nonexistent.sqlite'))).toBe(false);
  });
  it('pins distinct candidate and previous images and preserves each manifest', async () => {
    const root = scratchSync('k8s-dependency-images-');
    roots.push(root);
    const { effects } = observationEffects(root);
    const previous = `registry/wbs-be-01@sha256:${'b'.repeat(64)}`;
    const observations = await effects.observeDependencyBinaries('tx', dependencyImage, previous);
    expect(observations.map((observation) => observation.evidence.image)).toEqual([
      dependencyImage,
      previous,
    ]);
    for (const observation of observations) {
      const manifest = JSON.parse(
        readFileSync(join(root, observation.evidence.jobName + '.json'), 'utf8'),
      ) as { spec: { template: { spec: { containers: { image: string }[] } } } };
      expect(manifest.spec.template.spec.containers[0]?.image).toBe(observation.evidence.image);
    }
  });
  it('refuses a lost evidence directory before creating the observation Job', async () => {
    const root = scratchSync('k8s-dependency-persist-');
    roots.push(root);
    const { effects, kubectl } = observationEffects(root, '', join(root, 'absent'));
    expect(
      await rejection(effects.observeDependencyBinaries('tx', dependencyImage, dependencyImage)),
    ).toContain('ENOENT');
    expect(readFileSync(kubectl.log, 'utf8')).not.toContain('"create"');
  });
  for (const role of ['candidate', 'previous'])
    for (const fault of ['malformed', 'missing', 'unreadable', 'failed', 'stalled'])
      it(`refuses independent ${fault} ${role}`, async () => {
        const root = scratchSync('k8s-dependency-adapter-fault-');
        roots.push(root);
        const { effects } = observationEffects(root, `${fault}-${role}`);
        const started = Date.now();
        expect(
          await rejection(
            effects.observeDependencyBinaries('tx', dependencyImage, dependencyImage),
          ),
        ).not.toBe('resolved');
        if (fault === 'stalled') expect(Date.now() - started).toBeLessThan(2500);
      });
  for (const fault of ['stale', 'pod-image'])
    it(`refuses ${fault} at adapter boundary`, async () => {
      const root = scratchSync('k8s-dependency-adapter-fault-');
      roots.push(root);
      const { effects } = observationEffects(root, fault);
      expect(
        await rejection(effects.observeDependencyBinaries('tx', dependencyImage, dependencyImage)),
      ).not.toBe('resolved');
    });
  it('requires effective recursive readonly evidence before reading source logs', async () => {
    const root = scratchSync('k8s-dependency-mount-');
    roots.push(root);
    const { effects, kubectl } = observationEffects(root, 'recursive-status');
    expect(await rejection(effects.observeDependencyStore('tx', dependencyImage))).toContain(
      'recursive readonly',
    );
    expect(readFileSync(kubectl.log, 'utf8')).not.toContain('"logs"');
  });
});
