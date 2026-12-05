import { lstat, mkdir, mkdtemp, readFile, rm, symlink, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { basename, dirname, join } from 'node:path';

import { expect } from 'bun:test';

import { readBrowserPublication, runBrowserLevel } from './browser-level';
import { createPerformanceProcessOwner } from './performance-processes';
import { processOwnerTest } from './process-owner-test';

const test = processOwnerTest(import.meta.path);

async function awaitReceipt(path: string): Promise<string> {
  for (let attempt = 0; attempt < 400; attempt++) {
    try {
      return await readFile(path, 'utf8');
    } catch (cause) {
      if (!(cause instanceof Error) || Reflect.get(cause, 'code') !== 'ENOENT') throw cause;
      await Bun.sleep(25);
    }
  }
  throw new Error('Timed out waiting for the Browser fixture receipt: ' + path);
}

async function expectAbsent(path: string): Promise<void> {
  const [observed] = await Promise.allSettled([lstat(path)]);
  if (observed.status !== 'rejected') throw new Error('Expected an absent path: ' + path);
  expect(observed.reason).toHaveProperty('code', 'ENOENT');
}

for (const [label, fails, retains] of [
  ['a passing case cannot publish with retained fixture state', false, true],
  ['a failed case also reports retained fixture state', true, true],
  ['a failed case still publishes after clean release', true, false],
] as const) {
  test('ordinary Browser ' + label, async () => {
    const root = await mkdtemp(join(tmpdir(), 'puni-ordinary-custody-test-'));
    const candidate = join(root, 'repo');
    const receipt = join(root, 'observed');
    const specRoot = join(candidate, 'apps/wbs/fe-01/e2e');
    let checkout: string | undefined;
    let database: string | undefined;
    const git = (args: string[]) => {
      const command = Bun.spawnSync(['git', '-C', candidate, ...args], {
        env: { ...process.env, GIT_CONFIG_GLOBAL: '/dev/null', GIT_CONFIG_NOSYSTEM: '1' },
        stdout: 'pipe',
        stderr: 'pipe',
      });
      if (command.exitCode !== 0) throw new Error(command.stderr.toString());
    };
    try {
      await mkdir(specRoot, { recursive: true });
      await mkdir(join(candidate, 'tools/dev'), { recursive: true });
      await writeFile(join(candidate, '.gitignore'), 'tmp/\nnode_modules\ntest-results/\n');
      await writeFile(join(candidate, 'tools/dev/setup.ts'), 'export {};\n');
      await writeFile(
        join(specRoot, '../playwright.config.ts'),
        "import { defineConfig } from '@playwright/test';\n" +
          "export default defineConfig({ testDir: './e2e', workers: 1, projects: [{ name: 'chromium' }] });\n",
      );
      await writeFile(
        join(specRoot, 'custody.spec.ts'),
        `import { test } from '@playwright/test';
import { mkdirSync, symlinkSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
test('controlled fixture release', () => {
  const database = process.env['E2E_TEST_DATABASE'] ?? resolve('tmp/custody.db');
  if (${String(retains)}) {
    mkdirSync(dirname(database), {recursive: true});
    writeFileSync(database, 'synthetic DB', { flag: 'wx' });
    writeFileSync(database + '-wal', 'synthetic WAL', { flag: 'wx' });
    symlinkSync('absent', database + '-shm');
    mkdirSync(database + '.ordinary');
    writeFileSync(database + '.ordinary/sentinel', 'synthetic state', { flag: 'wx' });
  }
  writeFileSync(${JSON.stringify(receipt)}, process.cwd() + '\\n' + database + '\\n', { flag: 'wx' });
  if (${String(fails)}) throw new Error('controlled failing case');
});
`,
      );
      git(['init', '--quiet']);
      git(['add', '.']);
      git([
        '-c',
        'user.name=Browser Fixture',
        '-c',
        'user.email=browser.fixture@example.invalid',
        'commit',
        '--quiet',
        '-m',
        'ordinary browser custody fixture',
      ]);
      const [settled] = await Promise.allSettled([runBrowserLevel(candidate, 'ordinary')]);
      [checkout, database] = (await readFile(receipt, 'utf8')).split('\n');
      if (!checkout || !database) throw new Error('Browser fixture observation is incomplete');
      const [publication] = await Promise.allSettled([
        readBrowserPublication(candidate, 'ordinary'),
      ]);
      if (retains) {
        expect(publication.status).toBe('rejected');
        if (publication.status !== 'rejected')
          throw new Error('Browser published retained fixture state');
        expect(String(publication.reason)).toContain('ENOENT');
        expect(settled.status).toBe('rejected');
        if (settled.status !== 'rejected')
          throw new Error('Browser accepted retained fixture state');
        expect(String(settled.reason)).toContain('retained');
        if (fails) {
          const refusal: unknown = settled.reason;
          if (!(refusal instanceof AggregateError))
            throw new Error('Browser lost combined refusal');
          const failures: unknown[] = refusal.errors;
          expect(failures.map(String).join('\n')).toContain('Browser ordinary cases failed');
        }
        expect((await lstat(database + '-shm')).isSymbolicLink()).toBe(true);
        expect(await readFile(database + '.ordinary/sentinel', 'utf8')).toBe('synthetic state');
        expect((await lstat(checkout)).isDirectory()).toBe(true);
      } else {
        expect(settled.status).toBe('rejected');
        if (settled.status !== 'rejected') throw new Error('Browser accepted a failing case');
        expect(String(settled.reason)).toContain('Browser ordinary cases failed');
        if (publication.status !== 'fulfilled') throw new Error('Failed Browser evidence was lost');
        expect(publication.value.report).toContain('tests="1" failures="1"');
        await expectAbsent(checkout);
        await expectAbsent(database);
      }
    } finally {
      const registered = Bun.spawnSync(['git', '-C', candidate, 'worktree', 'list', '--porcelain']);
      if (
        checkout !== undefined &&
        registered.stdout
          .toString()
          .split('\n')
          .includes('worktree ' + checkout)
      ) {
        git(['worktree', 'remove', '--force', checkout]);
        await rm(dirname(checkout), { recursive: true });
      }
      if (database !== undefined && basename(database) === 'browser.db') {
        const directory = dirname(database);
        if (
          dirname(directory) === tmpdir() &&
          basename(directory).startsWith('puni-ordinary-fixture-')
        )
          await rm(directory, { recursive: true, force: true });
      }
      await rm(root, { recursive: true, force: true });
    }
  });
}

test('ordinary Browser wrapper waits for interrupted Playwright before fixture release', async () => {
  const root = await mkdtemp(join(tmpdir(), 'puni-ordinary-interrupt-test-'));
  const specRoot = join(root, 'apps/wbs/fe-01/e2e');
  const receipt = join(root, 'running');
  const workspace = join(import.meta.dir, '../../..');
  const owner = createPerformanceProcessOwner();
  try {
    await mkdir(specRoot, { recursive: true });
    await symlink(join(workspace, 'node_modules'), join(root, 'node_modules'), 'dir');
    await writeFile(
      join(specRoot, '../playwright.config.ts'),
      "import { defineConfig } from '@playwright/test';" +
        "export default defineConfig({ testDir: './e2e', workers: 1, retries: 0, timeout: 30_000 });",
    );
    await writeFile(
      join(specRoot, 'interrupt.spec.ts'),
      `import { test } from '@playwright/test';
import { writeFileSync } from 'node:fs';
test('waits for cancellation', async () => {
  writeFileSync(${JSON.stringify(receipt)}, process.env['E2E_TEST_DATABASE']);
  await new Promise(resolve => setTimeout(resolve, 25_000));
});
`,
    );
    const wrapper = owner.spawn(
      [
        process.execPath,
        join(workspace, 'libs/shared/adapters/browser-fixture/src/ordinary-browser.ts'),
      ],
      root,
      { ...process.env, TMPDIR: root },
      { stdout: 1, stderr: 2 },
    );
    const database = await awaitReceipt(receipt);
    wrapper.kill('SIGTERM');
    const settled = await Promise.race([wrapper.exited, Bun.sleep(8000).then(() => null)]);
    expect(settled).not.toBeNull();
    expect(settled).not.toBe(0);
    await expectAbsent(dirname(database));
  } finally {
    await owner.stop();
    await rm(root, { recursive: true });
  }
});

test('ordinary Browser refuses interruption during the fixture release check', async () => {
  const root = await mkdtemp(join(tmpdir(), 'puni-ordinary-release-interrupt-'));
  const specRoot = join(root, 'apps/wbs/fe-01/e2e');
  const receipt = join(root, 'releasing');
  const resume = join(root, 'resume');
  const interrupted = join(root, 'interrupted');
  const preload = join(root, 'delay-release.ts');
  const workspace = join(import.meta.dir, '../../..');
  const owner = createPerformanceProcessOwner();
  try {
    await mkdir(specRoot, { recursive: true });
    await symlink(join(workspace, 'node_modules'), join(root, 'node_modules'), 'dir');
    await writeFile(
      join(specRoot, '../playwright.config.ts'),
      "import { defineConfig } from '@playwright/test';" +
        "export default defineConfig({ testDir: './e2e', workers: 1, retries: 0 });",
    );
    await writeFile(
      join(specRoot, 'control.spec.ts'),
      "import { test } from '@playwright/test'; test('discovered control', () => {});",
    );
    await writeFile(
      preload,
      `import { existsSync, writeFileSync } from 'node:fs';
import * as native from 'node:fs/promises';
import { mock } from 'bun:test';
const remove = native.rmdir;
process.on('SIGTERM', () => writeFileSync(${JSON.stringify(interrupted)}, 'SIGTERM'));
mock.module('node:fs/promises', () => ({
  ...native,
  async rmdir(path) {
    if (typeof path === 'string' && path.includes('puni-ordinary-fixture-')) {
      writeFileSync(${JSON.stringify(receipt)}, path);
      while (!existsSync(${JSON.stringify(resume)})) await Bun.sleep(5);
    }
    return remove(path);
  }
}));
`,
    );
    const wrapper = owner.spawn(
      [
        process.execPath,
        '--preload',
        preload,
        join(workspace, 'libs/shared/adapters/browser-fixture/src/ordinary-browser.ts'),
        '--list',
      ],
      root,
      { ...process.env, TMPDIR: root },
      { stdout: 1, stderr: 2 },
    );
    const directory = await awaitReceipt(receipt);
    wrapper.kill('SIGTERM');
    await awaitReceipt(interrupted);
    await writeFile(resume, '');
    const settled = await Promise.race([wrapper.exited, Bun.sleep(4000).then(() => null)]);
    expect(settled).not.toBeNull();
    expect(settled).not.toBe(0);
    await expectAbsent(directory);
  } finally {
    await writeFile(resume, '');
    await owner.stop();
    await rm(root, { recursive: true });
  }
});
