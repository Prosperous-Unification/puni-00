import { cpSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

import { scratchSync } from '@tools/test-scratch';
import { describe, expect, it } from 'bun:test';

import { HISTORICAL_TREE as REPO } from './historical-tree.spec';
import { git } from './tree';

const CLI = fileURLToPath(new URL('./cli.ts', import.meta.url));
const VERIFY_COMMIT = fileURLToPath(new URL('../verify-commit.sh', import.meta.url));

/** A scratch git repository holding `files` (repo-relative path to content), all staged. */
function scratchRepo(files: Readonly<Record<string, string>>): string {
  const root = scratchSync('rename-work-package-');
  git(root, ['init', '-q']);
  for (const [path, content] of Object.entries(files)) {
    mkdirSync(dirname(join(root, path)), { recursive: true });
    writeFileSync(join(root, path), content);
  }
  git(root, ['add', '-A']);
  return root;
}

function runCli(args: readonly string[]): { exitCode: number; stdout: string } {
  const run = Bun.spawnSync(['bun', CLI, ...args], { stdout: 'pipe', stderr: 'pipe' });
  const diagnostic = run.stderr.toString();
  if (run.exitCode === 2 || diagnostic !== '') throw new Error(diagnostic);
  return { exitCode: run.exitCode, stdout: run.stdout.toString() };
}

/** Every tracked path with its content, for comparing two trees. */
function snapshotOf(root: string): Record<string, string> {
  return Object.fromEntries(
    git(root, ['ls-files', '-z'])
      .split('\0')
      .filter(Boolean)
      .map((path) => [path, readFileSync(join(root, path), 'utf8')]),
  );
}

it('reports the current schema through the catalogue migration', () => {
  const root = fileURLToPath(new URL('../../../', import.meta.url));
  const { exitCode, stdout } = runCli(['report', '--root', root]);
  expect(exitCode).toBe(0);
  expect(stdout).toMatch(/\| columns named project +\| +[1-9]\d* +\|/);
  expect(stdout).toMatch(/\| paths naming project in a segment +\| +[1-9]\d* +\|/);
}, 30_000);

it('reports a historical checkout that predates catalogue preparation', () => {
  const root = scratchRepo({
    'apps/wbs/be-01/drizzle/0001_project/migration.sql':
      'CREATE TABLE project (id TEXT PRIMARY KEY);',
    'apps/wbs/be-01/src/openapi/emit-openapi-cli.ts':
      'console.log(JSON.stringify({ paths: { "/api/projects": {} } }));',
  });
  const { exitCode, stdout } = runCli(['report', '--root', root]);
  expect(exitCode).toBe(0);
  expect(stdout).toMatch(/\| tables named project +\| +1 +\|/);
  expect(stdout).toMatch(/\| paths with a projects segment +\| +1 +\|/);
});

describe('check', () => {
  const RESIDUAL = 'const projectId = x;\n';

  // Proof: prepending `{ glob: '**' }` to EXCLUDED_PATHS (the allow-list matching every path)
  // made this case receive "0 residuals outside the allow-list" instead of the
  // `src/store.ts:2` line, and the path case below fail the same way (2026-10-25).
  it('exits 1 listing an injected residual outside the allow-list', () => {
    const root = scratchRepo({
      'src/store.ts': `const a = 1;\n${RESIDUAL}${RESIDUAL}`,
      'src/project/row.ts': RESIDUAL,
      'docs/findings/proof.md': RESIDUAL,
    });
    const { exitCode, stdout } = runCli(['check', '--root', root]);
    expect(stdout.trimEnd().split('\n').sort()).toEqual(
      [
        'src/project/row.ts: path',
        'src/project/row.ts:1: const projectId = x;',
        'src/store.ts:2: const projectId = x;',
        'src/store.ts:3: const projectId = x;',
        '4 residuals outside the allow-list',
      ].sort(),
    );
    expect(exitCode).toBe(1);
  });

  // Proof: removing the `client projects` line pattern failed this case on README.md (2026-10-25).
  it('exits 0 on the same residual inside an excluded path or on a protected line', () => {
    const root = scratchRepo({
      'docs/findings/proof.md': RESIDUAL,
      'experiments/instruction-audit/files.tsv': RESIDUAL,
      'apps/wbs/be-01/drizzle/0001_x/migration.sql': 'CREATE TABLE project (id text);\n',
      'README.md': 'Built for client projects.\n',
    });
    const { exitCode, stdout } = runCli(['check', '--root', root]);
    expect(stdout).toBe('0 residuals outside the allow-list\n');
    expect(exitCode).toBe(0);
  });

  it('reports a path that still names the word', () => {
    const root = scratchRepo({ 'src/project/index.ts': 'export {};\n' });
    expect(runCli(['check', '--root', root]).stdout).toContain('src/project/index.ts: path');
  });
});

describe('apply', () => {
  // Proof: respelling the plural path target `work-packages` as `work-projects` (a target that
  // still holds an old word) made the second apply print "rewrote 1 files" (2026-10-25).
  it('equals itself run twice on a scratch copy of both modules it moves, and leaves check at 0', () => {
    const modules = [
      'libs/wbs/application/core/src/module/project',
      'apps/wbs/fe-01/src/modules/project',
    ];
    const historicalPath = 'experiments/instruction-audit/files.tsv';
    const historicalRow = 'src/project/row.ts\toriginal projectId\n';
    const root = scratchRepo({
      'docs/findings/kept.md': 'The project stays.\n',
      [historicalPath]: historicalRow,
    });
    for (const module of modules) {
      cpSync(join(REPO, module), join(root, module), { recursive: true });
    }
    git(root, ['add', '-A']);
    const scopes = ['libs', 'apps', 'docs', 'experiments'];

    expect(runCli(['apply', '--root', root, ...scopes]).exitCode).toBe(0);
    const once = snapshotOf(root);
    expect(runCli(['apply', '--root', root, ...scopes]).stdout).toBe(
      'moved 0 paths, rewrote 0 files\n',
    );
    expect(snapshotOf(root)).toEqual(once);

    expect(Object.keys(once).some((path) => path.includes('/module/work-package/'))).toBe(true);
    expect(once[historicalPath]).toBe(historicalRow);
    expect(once['docs/findings/kept.md']).toBe('The project stays.\n');
    expect(runCli(['check', '--root', root])).toEqual({
      exitCode: 0,
      stdout: '0 residuals outside the allow-list\n',
    });
  }, 30_000);

  it.each(['src/project', 'src/project/row.ts'])(
    'moves and rewrites exactly the original scope %s',
    (scope) => {
      const source = 'export const projectId = 1;\n';
      const root = scratchRepo({
        'src/project/row.ts': source,
        'src/project-extra/other.ts': source,
      });
      expect(runCli(['apply', '--root', root, scope])).toEqual({
        exitCode: 0,
        stdout: 'moved 1 paths, rewrote 1 files\n',
      });
      expect(snapshotOf(root)).toEqual({
        'src/work-package/row.ts': 'export const workPackageId = 1;\n',
        'src/project-extra/other.ts': source,
      });
    },
  );

  it('refuses to run without a path to rename under', () => {
    const run = Bun.spawnSync(['bun', CLI, 'apply', '--root', scratchRepo({})], { stderr: 'pipe' });
    expect(run.stderr.toString()).toContain('apply needs at least one path');
    expect(run.exitCode).toBe(2);
  });
});

it('refuses a stale required span witness before changing paths or file bytes', () => {
  const source = readFileSync(join(REPO, 'libs/wbs/domain/domain/src/access-role.ts'), 'utf8');
  const root = scratchRepo({
    'libs/wbs/domain/domain/src/access-role.ts': source.replace(
      'export interface ProjectChain {',
      'export interface MissingParentChain {',
    ),
    'src/project/index.ts': 'export const projectId = 1;\n',
  });
  const before = snapshotOf(root);
  const child = Bun.spawnSync(['bun', CLI, 'apply', '--root', root, 'libs', 'src'], {
    stdout: 'pipe',
    stderr: 'pipe',
  });
  expect(child.exitCode).toBe(2);
  expect(child.stderr.toString()).toContain('protected enclosure must occur exactly once');
  expect(snapshotOf(root)).toEqual(before);
});

it('apply and check share token protection without hiding a mixed-line residual', () => {
  const root = scratchRepo({
    'src/permission.ts': "authorize(principal, 'project.manage_budgets', projectId);\n",
    'README.md': '[window](../old-project/work-package-windows.md)\n',
  });
  const before = runCli(['check', '--root', root]);
  expect(before.exitCode).toBe(1);
  expect(before.stdout).toContain('src/permission.ts:1:');
  expect(before.stdout).toContain('README.md:1:');
  expect(runCli(['apply', '--root', root, 'src', 'README.md']).exitCode).toBe(0);
  expect(readFileSync(join(root, 'src/permission.ts'), 'utf8')).toBe(
    "authorize(principal, 'project.manage_budgets', workPackageId);\n",
  );
  expect(readFileSync(join(root, 'README.md'), 'utf8')).toBe(
    '[window](../old-work-package/work-package-windows.md)\n',
  );
  expect(runCli(['check', '--root', root]).exitCode).toBe(0);
});

describe('mechanical commit verification', () => {
  it('requires scopes and exactly one parent', () => {
    const root = scratchRepo({ 'row.ts': 'export {};\n' });
    const identity = ['-c', 'user.name=Fixture', '-c', 'user.email=fixture@example.invalid'];
    git(root, [...identity, 'commit', '-qm', 'root']);
    const parent = git(root, ['rev-parse', 'HEAD']).trim();
    git(root, [...identity, 'commit', '--allow-empty', '-qm', 'child']);
    const merge = git(root, [
      ...identity,
      'commit-tree',
      'HEAD^{tree}',
      '-p',
      parent,
      '-p',
      'HEAD',
      '-m',
      'merge fixture',
    ]).trim();
    for (const { args, diagnostic } of [
      { args: ['HEAD'], diagnostic: 'usage:' },
      { args: ['HEAD', '--root', root, 'src'], diagnostic: 'paths only' },
      { args: [parent, '.'], diagnostic: 'exactly one parent' },
      { args: [merge, '.'], diagnostic: 'exactly one parent' },
    ]) {
      const run = Bun.spawnSync(['bash', VERIFY_COMMIT, ...args], {
        cwd: root,
        stdout: 'pipe',
        stderr: 'pipe',
      });
      expect(run.exitCode).toBe(2);
      expect(run.stderr.toString()).toContain(diagnostic);
    }
  });

  it('replays the parent tool, detects a hand edit and preserves the working tree', () => {
    const root = scratchRepo({ 'src/project.ts': 'export const projectId = 1;\n' });
    const toolDirectory = 'tools/tool-rename-work-package/src';
    cpSync(import.meta.dir, join(root, toolDirectory), { recursive: true });
    git(root, ['add', '-A']);
    const commit = (...flags: string[]): void => {
      git(root, [
        '-c',
        'user.name=Fixture',
        '-c',
        'user.email=fixture@example.invalid',
        'commit',
        '-qm',
        'fixture',
        ...flags,
      ]);
    };
    commit();
    expect(runCli(['apply', '--root', root, 'src']).exitCode).toBe(0);
    git(root, ['add', '-u']);
    commit();
    const verify = () =>
      Bun.spawnSync(['bash', VERIFY_COMMIT, 'HEAD', 'src'], {
        cwd: root,
        env: {
          ...process.env,
          NODE_PATH: fileURLToPath(new URL('../../../node_modules', import.meta.url)),
        },
        stdout: 'pipe',
        stderr: 'pipe',
      });

    // A reviewer may have unrelated local edits, including to the tool itself.
    writeFileSync(join(root, toolDirectory, 'cli.ts'), 'throw new Error("local tool");\n');
    const replay = verify();
    expect(replay.exitCode, replay.stderr.toString()).toBe(0);
    const target = join(root, 'src/work-package.ts');
    writeFileSync(target, 'export const workPackageId = 2;\n');
    git(root, ['add', '--', 'src/work-package.ts']);
    commit('--amend');
    writeFileSync(target, 'local edit\n');
    const mismatch = verify();
    expect(mismatch.exitCode).toBe(1);
    expect(mismatch.stderr.toString()).toContain('src/work-package.ts');
    expect(readFileSync(target, 'utf8')).toBe('local edit\n');
    expect(readFileSync(join(root, toolDirectory, 'cli.ts'), 'utf8')).toContain('local tool');
  });
});
