import { appendFile, copyFile, mkdir, readFile, symlink, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

import { scratchAsync } from '@tools/test-scratch';
import { expect, test } from 'bun:test';

const CHECKOUT = fileURLToPath(new URL('../../../', import.meta.url));
const NX = fileURLToPath(import.meta.resolve('nx/bin/nx.js'));
const TARGET_TIMEOUT_MS = 300_000;
const TEST_TIMEOUT_MS = TARGET_TIMEOUT_MS + 30_000;

function runGit(repository: string, args: string[]): string {
  const invocation = Bun.spawnSync(['git', '-C', repository, ...args], {
    env: { ...process.env, GIT_CONFIG_GLOBAL: '/dev/null', GIT_CONFIG_SYSTEM: '/dev/null' },
    stdout: 'pipe',
    stderr: 'pipe',
  });
  expect(invocation.exitCode, invocation.stderr.toString()).toBe(0);
  return invocation.stdout.toString().trim();
}

async function createRepository(): Promise<string> {
  const parent = await scratchAsync('document-target-');
  const repository = join(parent, 'repository');
  runGit(CHECKOUT, ['clone', '--quiet', '--shared', '--no-hardlinks', CHECKOUT, repository]);
  for (const path of [
    'tools/tool-git-hooks/src/hooks/ci-runtime-selection.ts',
    'tools/tool-devsync/project.json',
    'tools/tool-devsync/src/current-documents.ts',
    'tools/tool-devsync/src/check-documents.ts',
    'tools/tool-devsync/src/check-documents-target.test.ts',
  ]) {
    await copyFile(join(CHECKOUT, path), join(repository, path));
  }
  await symlink(join(CHECKOUT, 'node_modules'), join(repository, 'node_modules'), 'dir');
  runGit(repository, ['add', '--all']);
  return repository;
}

async function invokeTarget(repository: string): Promise<{ code: number; output: string }> {
  const invocation = Bun.spawn(
    [
      process.execPath,
      NX,
      'run',
      'tool-devsync:check:docs',
      '--skip-nx-cache',
      '--output-style=stream',
      // Each mutation exercises the structural commands. The evidence dependency runs once in CI.
      '--excludeTaskDependencies',
    ],
    {
      cwd: repository,
      env: {
        ...process.env,
        GIT_CONFIG_GLOBAL: '/dev/null',
        GIT_CONFIG_SYSTEM: '/dev/null',
        NX_DAEMON: 'false',
        NX_ISOLATE_PLUGINS: 'false',
      },
      stdout: 'pipe',
      stderr: 'pipe',
      timeout: TARGET_TIMEOUT_MS,
    },
  );
  const [stdout, stderr, code] = await Promise.all([
    new Response(invocation.stdout).text(),
    new Response(invocation.stderr).text(),
    invocation.exited,
  ]);
  return { code, output: stdout + stderr };
}

// Proof: removing test.dependsOn in a clone failed this assertion on the missing replay target.
test('both docs and Devsync integration schedule the evidence replay', async () => {
  const commands: unknown = expect.arrayContaining([
    'bun experiments/instruction-audit/scenario-copy-probes.mjs --verify',
  ]);
  const project: unknown = JSON.parse(
    await readFile(join(CHECKOUT, 'tools/tool-devsync/project.json'), 'utf8'),
  );
  expect(project).toMatchObject({
    targets: {
      'check:docs': { dependsOn: ['check:docs:evidence'] },
      'check:docs:evidence': { options: { commands } },
      test: { dependsOn: ['check:docs:evidence'] },
    },
  });
});

test(
  'the actual docs target executes documents, ADRs, retired roots and root provenance',
  async () => {
    const repository = await createRepository();
    const invocation = await invokeTarget(repository);
    expect(invocation.code, invocation.output).toBe(0);
    expect(invocation.output).toContain('Verified current documents and indexes');
    expect(invocation.output).toContain('ADR numbers are unique and contiguous from 0001');
    expect(invocation.output).toContain('no current file names the retired');
    expect(invocation.output).toContain('"migrationId":"root-knowledge.v1"');
  },
  TEST_TIMEOUT_MS,
);

// Proof: the former selector graph location made the actual docs target reject nine untracked
// .nx/ci-runtime-selection files. Disabling global exclusions keeps this boundary visible.
test(
  'runtime selection leaves the actual docs target a clean candidate tree',
  async () => {
    const repository = await createRepository();
    runGit(repository, ['config', 'core.excludesFile', '/dev/null']);
    const base = runGit(repository, ['rev-parse', 'HEAD']);
    const source = join(repository, 'tools/tool-devsync/src/check-documents.ts');
    await writeFile(source, (await readFile(source, 'utf8')) + '\n');
    runGit(repository, ['add', '--all']);
    runGit(repository, [
      '-c',
      'user.name=CI selection test',
      '-c',
      'user.email=ci-selection@example.invalid',
      'commit',
      '--quiet',
      '-m',
      'code candidate',
    ]);
    const head = runGit(repository, ['rev-parse', 'HEAD']);
    const plan = Bun.spawnSync(
      [
        process.execPath,
        join(repository, 'tools/tool-git-hooks/src/hooks/ci-plan.ts'),
        base,
        head,
        repository,
      ],
      {
        cwd: repository,
        env: { ...process.env, GIT_CONFIG_GLOBAL: '/dev/null', GIT_CONFIG_SYSTEM: '/dev/null' },
        stdout: 'pipe',
        stderr: 'pipe',
        timeout: 20_000,
      },
    );
    expect(plan.exitCode, plan.stderr.toString()).toBe(0);
    const selected: unknown = JSON.parse(plan.stdout.toString());
    expect(selected).toMatchObject({ mode: 'affected' });

    const invocation = await invokeTarget(repository);
    expect(invocation.code, invocation.output).toBe(0);
    expect(invocation.output).toContain('Verified current documents and indexes');
    expect(runGit(repository, ['ls-files', '--others', '--exclude-standard'])).toBe('');
  },
  TEST_TIMEOUT_MS,
);

test.each([
  // Proof: removing the documents command let the missing local link pass this actual
  // Nx target; the negative failed on exit 0 (2026-10-22).
  [
    'local link',
    'docs/capacity.md',
    '\n[Fault](missing-ci-document.md)\n',
    'absent docs/missing-ci-document.md',
  ],
  // Proof: removing only the ADR test path let duplicate 0001 numbers pass the actual
  // Nx target; this negative failed on exit 0 (2026-10-22).
  [
    'ADR numbering',
    'docs/adr/0001-ci-fault.md',
    '# Duplicate ADR\n',
    'ADR numbers are unique and contiguous from 0001',
  ],
  [
    'unnumbered ADR',
    'docs/adr/decision-without-number.md',
    '# Unnumbered decision\n',
    'expected NNNN-slug.md decision file',
  ],
  [
    'context ADR gap',
    'libs/context/docs/adr/0002-no-first.md',
    '# Missing first decision\n',
    'expected ADR number 0001',
  ],
  // Proof: removing only the retired-root test path made this negative and the target's
  // positive execution evidence fail; retired prose exited 0 (2026-10-22).
  [
    'retired root',
    'docs/findings/checks-that-cannot-fail-puni-00.md',
    '\nRetired ' + ['apps', 'wi' + 'ki'].join('/') + ' path.\n',
    'no current file names the retired',
  ],
])(
  'the actual docs target refuses broken %s',
  async (_name, path, fault, diagnostic) => {
    const repository = await createRepository();
    await mkdir(dirname(join(repository, path)), { recursive: true });
    await appendFile(join(repository, path), fault);
    runGit(repository, ['add', '--all']);
    const invocation = await invokeTarget(repository);
    expect(invocation.code, invocation.output).not.toBe(0);
    expect(invocation.output).toContain(diagnostic);
  },
  TEST_TIMEOUT_MS,
);

// Proof: removing the root-migration command let a preserved findings payload change pass
// the actual Nx target; this negative failed on exit 0 (2026-10-22).
test(
  'the actual docs target refuses changed root-migration payloads',
  async () => {
    const repository = await createRepository();
    const path = join(repository, 'docs/findings/current.md');
    const source = await readFile(path, 'utf8');
    const changed = source.replace(
      'replaced only on the click',
      'replaced incorrectly on the click',
    );
    expect(changed).not.toBe(source);
    await writeFile(path, changed);
    const invocation = await invokeTarget(repository);
    expect(invocation.code, invocation.output).not.toBe(0);
    expect(invocation.output).toContain(
      'mapped destination block mismatch: docs/findings/current.md#router-landmines-001',
    );
  },
  TEST_TIMEOUT_MS,
);
