import { existsSync, mkdirSync, readFileSync, symlinkSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';

import { scratchSync } from '@tools/test-scratch';
import { describe, expect, test } from 'bun:test';

const workspaceRoot = resolve(import.meta.dir, '../../../..');
const planCli = join(import.meta.dir, 'ci-plan.ts');
const runtimeCli = join(import.meta.dir, 'ci-run-runtime.ts');

function write(root: string, path: string, content: string): void {
  mkdirSync(dirname(join(root, path)), { recursive: true });
  writeFileSync(join(root, path), content);
}

function git(root: string, ...args: string[]): string {
  const invocation = Bun.spawnSync(['git', '-C', root, ...args], {
    stdout: 'pipe',
    stderr: 'pipe',
  });
  if (invocation.exitCode !== 0) throw new Error(invocation.stderr.toString());
  return invocation.stdout.toString().trim();
}

function history(path: string, content?: string) {
  const root = scratchSync('ci-plan-');
  write(root, '.gitignore', 'node_modules/\n.nx/\n');
  write(root, 'package.json', JSON.stringify({ name: 'ci-plan-fixture', private: true }));
  write(
    root,
    'nx.json',
    JSON.stringify({ plugins: [], namedInputs: { default: ['{projectRoot}/**/*'] } }),
  );
  for (const project of [
    'core',
    'twilight-burokrat',
    'twilight-dash',
    'website-contracts',
    'wbs-be-01',
    'tool-remote-scripts',
    'wbs-fe-01',
    'tool-fleet',
    'tool-devsync',
    'wbs-store-sqlite',
    'wbs-core',
  ]) {
    const targets = Object.fromEntries(
      ['test', 'typecheck', 'build', 'lint', 'lint:source'].map((target) => [
        target,
        { executor: 'nx:run-commands', options: { command: 'echo checked' } },
      ]),
    );
    if (project === 'twilight-burokrat')
      Object.assign(targets['lint'], { inputs: ['{workspaceRoot}/**/*'] });
    if (project === 'tool-remote-scripts') {
      Object.assign(targets['test'], { inputs: ['default', '^production'] });
      for (const leaf of [
        'model',
        'model-continuation',
        'source',
        'source-restoration',
        'participant-policy',
        'complete-activation',
        'storage',
        'rest',
      ])
        Object.assign(targets, {
          [`test:ci:${leaf}`]: {
            executor: 'nx:run-commands',
            cache: false,
            inputs: ['default', '^production'],
            options: {
              command: `bun run tools/tool-remote-scripts/test/ci-leaf.ts . ${leaf}`,
              cwd: '.',
              env: { CLAUDECODE: '0', AGENT: '0' },
            },
            dependsOn: ['^build', ...(leaf === 'rest' ? ['test:caddy'] : [])],
          },
        });
    }
    const directory =
      project === 'website-contracts'
        ? 'libs/website/domain/contracts'
        : project === 'tool-remote-scripts'
          ? 'tools/tool-remote-scripts'
          : `modules/${project}`;
    write(root, `${directory}/project.json`, JSON.stringify({ name: project, targets }));
    const source =
      project === 'website-contracts' ? `${directory}/src/source.ts` : `${directory}/source.ts`;
    write(root, source, 'export const example = 1;\n');
    if (project === 'website-contracts') {
      write(
        root,
        `${directory}/src/source.test.ts`,
        "import { test, expect } from 'bun:test'; import { example } from './source'; test('source', () => expect(example).toBe(2));\n",
      );
      write(
        root,
        `${directory}/src/other.test.ts`,
        "import { test, expect } from 'bun:test'; test('independent', () => expect(1).toBe(1));\n",
      );
    }
  }
  write(root, 'docs/findings/report.md', '# Findings\n');
  symlinkSync(join(workspaceRoot, 'node_modules'), join(root, 'node_modules'), 'dir');
  git(root, 'init', '--quiet');
  git(root, 'config', 'user.name', 'CI plan test');
  git(root, 'config', 'user.email', 'ci-plan@example.test');
  git(root, 'add', '.');
  git(root, 'commit', '--quiet', '-m', 'base');
  const base = git(root, 'rev-parse', 'HEAD');
  write(
    root,
    path,
    content ?? (path.endsWith('.md') ? '# Updated findings\n' : 'export const example = 2;\n'),
  );
  git(root, 'add', '.');
  git(root, 'commit', '--quiet', '-m', 'candidate');
  return { root, base, head: git(root, 'rev-parse', 'HEAD') };
}

function invokePlan(candidate: ReturnType<typeof history>, env = {}) {
  return Bun.spawnSync(
    [process.execPath, planCli, candidate.base, candidate.head, candidate.root],
    {
      env: {
        ...process.env,
        EVENT_NAME: 'pull_request',
        CI_DISPATCH_SCOPE: '',
        DISPATCH_BASE_REF: '',
        ...env,
      },
      stdout: 'pipe',
      stderr: 'pipe',
      timeout: 20000,
    },
  );
}

const heavyProjects = ['tool-fleet', 'tool-devsync', 'wbs-core'];
const heavyLeaves = heavyProjects.map((project) => `heavy-${project}`);

const dedicatedInventory = [
  'wbs-be-01',
  'tool-remote-scripts',
  'wbs-fe-01',
  'tool-fleet',
  'tool-devsync',
  'wbs-store-sqlite',
  'wbs-core',
];

function invokeRuntime(
  candidate: ReturnType<typeof history>,
  part: string,
  fault = '0',
  mode = 'affected',
  projects = [
    'core',
    'twilight-burokrat',
    'twilight-dash',
    'website-contracts',
    'wbs-be-01',
    'tool-remote-scripts',
    'wbs-fe-01',
    'tool-fleet',
    'tool-devsync',
    'wbs-store-sqlite',
    'wbs-core',
    'new-runtime',
  ],
  env = {},
) {
  const harness = scratchSync('ci-nx-execution-');
  const calls = join(harness, 'calls');
  writeFileSync(
    join(harness, 'bunx'),
    '#!/bin/sh\nprintf "%s\n" "$*" >> "$NX_CALLS"\nif [ "$*" = "nx show projects --json" ]; then printf "%s\n" "$NX_PROJECTS"; exit "$NX_FAULT"; fi\nexit "$NX_FAULT"\n',
    { mode: 0o755 },
  );
  const path = process.env['PATH'];
  if (path === undefined) throw new Error('Test requires PATH');
  const invocation = Bun.spawnSync(
    [process.execPath, runtimeCli, part, candidate.base, candidate.head, candidate.root, mode],
    {
      env: {
        ...process.env,
        EVENT_NAME: 'pull_request',
        CI_DISPATCH_SCOPE: '',
        DISPATCH_BASE_REF: '',
        PATH: `${harness}:${path}`,
        NX_CALLS: calls,
        NX_FAULT: fault,
        NX_PROJECTS: JSON.stringify(projects),
        ...env,
      },
      stdout: 'pipe',
      stderr: 'pipe',
      timeout: 20000,
    },
  );
  return { invocation, calls };
}

describe('production CI plan and execution', () => {
  test('manual affected validation covers both commits with complete module targets', () => {
    const candidate = history('libs/website/domain/contracts/src/source.ts');
    write(candidate.root, 'modules/wbs-be-01/source.ts', 'export const secondChange = 2;\n');
    git(candidate.root, 'add', '.');
    git(candidate.root, 'commit', '--quiet', '-m', 'second candidate');
    const head = git(candidate.root, 'rev-parse', 'HEAD');
    const invocation = invokePlan(
      { ...candidate, head },
      { EVENT_NAME: 'workflow_dispatch', CI_DISPATCH_SCOPE: 'p20' },
    );
    expect(invocation.exitCode, invocation.stderr.toString()).toBe(0);
    expect(JSON.parse(invocation.stdout.toString()) as unknown).toMatchObject({
      base: candidate.base,
      head,
      projects: ['twilight-burokrat', 'wbs-be-01', 'website-contracts'],
      tests: [
        { mode: 'module', project: 'twilight-burokrat' },
        { mode: 'module', project: 'wbs-be-01' },
        { mode: 'module', project: 'website-contracts' },
      ],
    });
    const reviewed = history('libs/website/domain/contracts/src/source.ts');
    const runtime = invokeRuntime(reviewed, 'workspace', '0', 'affected', undefined, {
      EVENT_NAME: 'workflow_dispatch',
      CI_DISPATCH_SCOPE: 'p20',
    });
    expect(runtime.invocation.exitCode, runtime.invocation.stderr.toString()).toBe(0);
    const commands = readFileSync(runtime.calls, 'utf8');
    expect(commands).toContain('run-many -t test typecheck build -p website-contracts');
    expect(commands).not.toContain('test:selected');
  }, 20000);

  test('plans only documentation checks for reviewed prose', () => {
    const candidate = history('docs/findings/report.md');
    const invocation = invokePlan(candidate);
    expect(invocation.exitCode, invocation.stderr.toString()).toBe(0);
    expect(JSON.parse(invocation.stdout.toString()) as unknown).toMatchObject({
      schemaVersion: 1,
      base: candidate.base,
      head: candidate.head,
      mode: 'docs',
      twilight: 'skip',
      projects: [],
      workspaceProjects: [],
      twilightProjects: [],
    });
  }, 20000);

  test('separates unrelated validator lint from runtime projects', () => {
    const invocation = invokePlan(history('modules/core/source.ts'));
    expect(invocation.exitCode, invocation.stderr.toString()).toBe(0);
    expect(JSON.parse(invocation.stdout.toString()) as unknown).toMatchObject({
      mode: 'affected',
      projects: ['core'],
      workspaceProjects: ['core'],
      twilightProjects: [],
      twilight: 'skip',
    });
  }, 20000);

  test('keeps a required OpenSpec packet in code validation without unrelated runtime suites', () => {
    const candidate = history('openspec/changes/feature/.openspec.yaml', 'schema: sdd-lean\n');
    const invocation = invokePlan(candidate);
    expect(invocation.exitCode, invocation.stderr.toString()).toBe(0);
    expect(JSON.parse(invocation.stdout.toString()) as unknown).toMatchObject({
      mode: 'affected',
      projects: [],
      workspaceProjects: [],
      twilightProjects: [],
      twilight: 'skip',
    });
    const execution = invokeRuntime(candidate, 'workspace');
    expect(execution.invocation.exitCode, execution.invocation.stderr.toString()).toBe(0);
    const commands = readFileSync(execution.calls, 'utf8').trim().split('\n');
    expect(commands).toHaveLength(2);
    expect(commands[0]).toContain('affected -t lint');
    expect(commands[1]).toContain('run twilight-burokrat:lint:source');
    expect(execution.invocation.stdout.toString()).toContain(
      'Validated plan has no runtime projects',
    );
  }, 20000);

  test('selects source modules when their required OpenSpec packet is added in the same change', () => {
    const candidate = history('modules/core/source.ts');
    write(candidate.root, 'openspec/changes/feature/.openspec.yaml', 'schema: sdd-lean\n');
    write(
      candidate.root,
      'openspec/changes/feature/proposal.md',
      '## Why\n\nKeep the changed core module scoped.\n',
    );
    git(candidate.root, 'add', 'openspec');
    git(candidate.root, 'commit', '--quiet', '-m', 'required change packet');
    candidate.head = git(candidate.root, 'rev-parse', 'HEAD');
    const invocation = invokePlan(candidate);
    expect(invocation.exitCode, invocation.stderr.toString()).toBe(0);
    expect(JSON.parse(invocation.stdout.toString()) as unknown).toMatchObject({
      mode: 'affected',
      projects: ['core'],
      workspaceProjects: ['core'],
      twilightProjects: [],
      twilight: 'skip',
    });
  }, 20000);

  test('partitions a selected Twilight project exactly once', () => {
    const invocation = invokePlan(history('modules/twilight-burokrat/source.ts'));
    expect(invocation.exitCode, invocation.stderr.toString()).toBe(0);
    expect(JSON.parse(invocation.stdout.toString()) as unknown).toMatchObject({
      mode: 'affected',
      projects: ['twilight-burokrat'],
      workspaceProjects: [],
      twilightProjects: ['twilight-burokrat'],
      twilight: 'run',
    });
  }, 20000);

  test.each([
    ['wbs-be-01', 'backend'],
    ['tool-remote-scripts', 'remote'],
    ['wbs-fe-01', 'frontend'],
    ['tool-fleet', 'heavy'],
    ['wbs-store-sqlite', 'heavy'],
    ['wbs-core', 'heavy'],
  ])(
    'plans %s only in its dedicated %s partition',
    (project, partition) => {
      const candidate = history(
        project === 'tool-remote-scripts'
          ? 'tools/tool-remote-scripts/source.ts'
          : `modules/${project}/source.ts`,
      );
      const planned = invokePlan(candidate);
      expect(planned.exitCode, planned.stderr.toString()).toBe(0);
      const plan = JSON.parse(planned.stdout.toString()) as {
        partitions: Record<string, string[]>;
      };
      expect(plan.partitions[partition]).toEqual([project]);
      expect(Object.values(plan.partitions).flat()).toEqual([project]);
      const execution = invokeRuntime(
        candidate,
        partition === 'heavy'
          ? project === 'wbs-store-sqlite'
            ? 'heavy-wbs-store-sqlite-1'
            : `heavy-${project}`
          : partition,
      );
      expect(execution.invocation.exitCode, execution.invocation.stderr.toString()).toBe(0);
      expect(readFileSync(execution.calls, 'utf8')).toContain(`-p ${project}`);
    },
    20000,
  );

  test('executes selected runtime targets and retains independent workspace lint', () => {
    const { invocation, calls } = invokeRuntime(history('modules/core/source.ts'), 'workspace');
    expect(invocation.exitCode, invocation.stderr.toString()).toBe(0);
    const commands = readFileSync(calls, 'utf8').trim().split('\n');
    expect(commands).toHaveLength(3);
    expect(commands[0]).toContain('run-many -t test typecheck build -p core');
    expect(commands[1]).toContain('affected -t lint');
    expect(commands[1]).toContain('--exclude=twilight-burokrat ');
    expect(commands[1]).not.toContain('--exclude=twilight-burokrat,twilight-dash');
    expect(commands[2]).toContain('run twilight-burokrat:lint:source');
    expect(invocation.stdout.toString()).toContain('elapsedMs');
  }, 20000);

  test('executes only the selected Twilight module while workspace owns independent lint', () => {
    const { invocation, calls } = invokeRuntime(
      history('modules/twilight-burokrat/source.ts'),
      'twilight',
    );
    expect(invocation.exitCode, invocation.stderr.toString()).toBe(0);
    const commands = readFileSync(calls, 'utf8').trim().split('\n');
    expect(commands).toHaveLength(1);
    expect(commands[0]).toContain('run-many -t test typecheck build -p twilight-burokrat');
    expect(commands.join('\n')).not.toContain('twilight-dash');
  }, 20000);

  test('executes a reviewed file selection through Nx and retains build, types and independent lint', () => {
    const candidate = history('libs/website/domain/contracts/src/source.ts');
    const planned = invokePlan(candidate);
    expect(planned.exitCode, planned.stderr.toString()).toBe(0);
    expect(JSON.parse(planned.stdout.toString()) as unknown).toMatchObject({
      tests: [
        {
          mode: 'files',
          project: 'website-contracts',
          files: ['libs/website/domain/contracts/src/source.test.ts'],
        },
      ],
    });
    const { invocation, calls } = invokeRuntime(candidate, 'workspace');
    expect(invocation.exitCode, invocation.stderr.toString()).toBe(0);
    const commands = readFileSync(calls, 'utf8').trim().split('\n');
    expect(commands).toHaveLength(4);
    expect(commands[0]).toContain('run-many -t typecheck build -p website-contracts');
    expect(commands[1]).toContain(
      `run website-contracts:test:selected --base=${candidate.base} --head=${candidate.head}`,
    );
    expect(commands[2]).toContain('affected -t lint');
    expect(commands[3]).toContain('run twilight-burokrat:lint:source');
  }, 20000);

  test('propagates a failed selected Nx command and stops further execution', () => {
    const { invocation, calls } = invokeRuntime(
      history('modules/core/source.ts'),
      'workspace',
      '23',
    );
    expect(invocation.exitCode).toBe(23);
    expect(readFileSync(calls, 'utf8').trim().split('\n')).toHaveLength(1);
    expect(invocation.stdout.toString()).toContain('elapsedMs');
  }, 20000);

  test.each(['workspace', 'twilight'])(
    'refuses runtime execution for a docs plan: %s',
    (part) => {
      expect(invokeRuntime(history('docs/findings/report.md'), part).invocation.exitCode).not.toBe(
        0,
      );
    },
    20000,
  );

  test('refuses an unexplained Twilight invocation and invalid partition', () => {
    const candidate = history('modules/core/source.ts');
    expect(invokeRuntime(candidate, 'twilight').invocation.exitCode).not.toBe(0);
    expect(invokeRuntime(candidate, 'anything').invocation.exitCode).not.toBe(0);
    expect(invokeRuntime(candidate, 'workspace', '0', 'unknown').invocation.exitCode).not.toBe(0);
  }, 20000);

  test('full partitions cover every non-Twilight project with canonical targets', () => {
    const candidate = history('modules/core/source.ts');
    const commands = ['backend', 'remote', 'frontend', 'workspace', ...heavyLeaves].map((part) => {
      const { invocation, calls } = invokeRuntime(candidate, part, '0', 'full');
      expect(invocation.exitCode, `${part}: ${invocation.stderr.toString()}`).toBe(0);
      expect(invocation.stdout.toString()).toContain('elapsedMs');
      return readFileSync(calls, 'utf8').trim().split('\n');
    });
    expect(commands[0][1]).toContain(
      'run-many -t test lint typecheck build -p wbs-be-01 --parallel=2',
    );
    expect(commands[1][1]).toContain(
      'run-many -t test lint typecheck build -p tool-remote-scripts --parallel=2',
    );
    expect(commands[2][1]).toContain(
      'run-many -t test lint typecheck build -p wbs-fe-01 --parallel=2',
    );
    expect(commands[3][1]).toContain(
      'run-many -t test typecheck build -p core,website-contracts,new-runtime --parallel=2',
    );
    expect(commands[3][2]).toContain(
      'run-many -t lint -p core,website-contracts,new-runtime --parallel=1',
    );
    expect(commands[3]).toHaveLength(3);
    expect(commands[3].join('\n')).not.toMatch(/tool-fleet|tool-devsync|wbs-store-sqlite|wbs-core/);
    for (const [index, project] of heavyProjects.entries())
      expect(commands[4 + index].slice(1), project).toEqual([
        `nx run-many -t test lint typecheck build -p ${project} --parallel=1 --output-style=stream`,
      ]);
  }, 20000);

  // A-CI-WORKSPACE-MEMORY-3: one leaf per heavy project, each one task at a time; the workspace
  // shard keeps only their affected lint.
  test('each heavy leaf runs only its project one task at a time in affected and full modes', () => {
    const candidate = history('modules/tool-fleet/source.ts');
    const planned = invokePlan(candidate);
    expect(planned.exitCode, planned.stderr.toString()).toBe(0);
    const plan = JSON.parse(planned.stdout.toString()) as { partitions: Record<string, string[]> };
    expect(plan.partitions['heavy']).toEqual(['tool-fleet']);
    expect(plan.partitions['workspace']).toEqual([]);
    const affected = invokeRuntime(candidate, 'heavy-tool-fleet');
    expect(affected.invocation.exitCode, affected.invocation.stderr.toString()).toBe(0);
    expect(readFileSync(affected.calls, 'utf8').trim().split('\n')).toEqual([
      'nx run-many -t test typecheck build -p tool-fleet --parallel=1 --output-style=stream',
    ]);
    for (const unselected of ['heavy-tool-devsync', 'heavy-wbs-store-sqlite-2', 'heavy-wbs-core']) {
      const refused = invokeRuntime(candidate, unselected);
      expect(refused.invocation.exitCode, unselected).not.toBe(0);
      expect(refused.invocation.stderr.toString(), unselected).toContain(
        'Selected runtime partition has no projects',
      );
      expect(existsSync(refused.calls), unselected).toBe(false);
    }
    const workspace = invokeRuntime(candidate, 'workspace');
    expect(workspace.invocation.exitCode, workspace.invocation.stderr.toString()).toBe(0);
    const residual = readFileSync(workspace.calls, 'utf8').trim().split('\n');
    expect(residual).toHaveLength(2);
    expect(residual[0]).toContain('affected -t lint');
    expect(residual[1]).toContain('run twilight-burokrat:lint:source');
    for (const project of heavyProjects) {
      const full = invokeRuntime(candidate, `heavy-${project}`, '0', 'full');
      expect(full.invocation.exitCode, full.invocation.stderr.toString()).toBe(0);
      expect(readFileSync(full.calls, 'utf8').trim().split('\n').slice(1), project).toEqual([
        `nx run-many -t test lint typecheck build -p ${project} --parallel=1 --output-style=stream`,
      ]);
    }
  }, 30000);

  test('SQLite runs each disjoint Nx target once and owns every other required check once', () => {
    const candidate = history('modules/wbs-store-sqlite/source.ts');
    for (const mode of ['affected', 'full']) {
      for (const shard of ['1', '2', '3']) {
        const execution = invokeRuntime(candidate, 'heavy-wbs-store-sqlite-' + shard, '0', mode);
        expect(execution.invocation.exitCode, execution.invocation.stderr.toString()).toBe(0);
        const commands = readFileSync(execution.calls, 'utf8').trim().split('\n');
        expect(mode === 'full' ? commands.slice(1) : commands).toEqual([
          ...(shard === '1'
            ? [
                `nx run-many -t ${mode === 'full' ? 'lint ' : ''}typecheck build -p wbs-store-sqlite --parallel=1 --output-style=stream`,
              ]
            : []),
          `nx run tool-git-hooks:ci-sqlite-${shard} --skip-nx-cache --parallel=1 --output-style=stream`,
        ]);
      }
    }
  }, 30000);

  test('heavy leaves refuse an affected plan without their project and the retired bare partition', () => {
    const candidate = history('modules/core/source.ts');
    for (const part of [
      ...heavyLeaves,
      'heavy-wbs-store-sqlite',
      'heavy-wbs-store-sqlite-4',
      'heavy',
      'heavy-core',
      'heavy-',
    ]) {
      const { invocation, calls } = invokeRuntime(candidate, part);
      expect(invocation.exitCode, part).not.toBe(0);
      expect(invocation.stderr.toString(), part).toMatch(
        /Selected runtime partition has no projects|Unknown runtime partition/,
      );
      expect(existsSync(calls), part).toBe(false);
    }
    expect(invokeRuntime(candidate, 'heavy', '0', 'full').invocation.stderr.toString()).toContain(
      'Unknown runtime partition',
    );
  }, 30000);

  // A-CI-WORKSPACE-MEMORY-1: two concurrent type-aware eslints plus test workers can exhaust the
  // 16 GB hosted runner, which then dies without a log (docs/findings/checks-that-cannot-fail.md,
  // R5-32). Lint is the phase with the largest single heaps and recovers only minutes in parallel.
  test('workspace lint runs one task at a time in affected and full modes', () => {
    const candidate = history('modules/core/source.ts');
    for (const mode of ['affected', 'full']) {
      const { invocation, calls } = invokeRuntime(candidate, 'workspace', '0', mode);
      expect(invocation.exitCode, `${mode}: ${invocation.stderr.toString()}`).toBe(0);
      const lint = readFileSync(calls, 'utf8')
        .trim()
        .split('\n')
        .filter((line) => / -t (?:\S+ )*lint /.test(line));
      expect(lint, mode).toHaveLength(1);
      expect(lint[0], mode).toEndWith(' --parallel=1 --output-style=stream');
    }
  }, 20000);

  // The hosted full workspace exceeded one 20-second deadline for both modes.
  // Each mode owns all eight leaf assertions within its separate deadline.
  test.each(['affected', 'full'])(
    'fixed remote leaves retain one logical owner and explicit static/dependency execution in %s mode',
    (mode) => {
      const candidate = history('tools/tool-remote-scripts/source.ts');
      for (const part of [
        'remote-rest',
        'remote-model',
        'remote-model-continuation',
        'remote-source',
        'remote-source-restoration',
        'remote-participant-policy',
        'remote-complete-activation',
        'remote-storage',
      ]) {
        const { invocation, calls } = invokeRuntime(candidate, part, '0', mode);
        expect(invocation.exitCode, invocation.stderr.toString()).toBe(0);
        const commands = readFileSync(calls, 'utf8');
        expect(
          commands
            .trim()
            .split('\n')
            .filter((line) => line.includes(':test:ci:')),
        ).toHaveLength(1);
        expect(commands).toContain(
          `run tool-remote-scripts:test:ci:${part === 'remote-rest' ? 'rest' : part === 'remote-model' ? 'model' : part === 'remote-source' ? 'source' : part === 'remote-source-restoration' ? 'source-restoration' : part === 'remote-participant-policy' ? 'participant-policy' : part === 'remote-complete-activation' ? 'complete-activation' : part === 'remote-storage' ? 'storage' : 'model-continuation'} --head=${candidate.head} --skip-nx-cache --parallel=2`,
        );
        expect(commands).not.toContain('-t test ');
        if (part === 'remote-rest')
          expect(commands).toContain(
            `run-many -t ${mode === 'full' ? 'lint ' : ''}typecheck build -p tool-remote-scripts --parallel=2`,
          );
        else expect(commands).not.toContain('run-many');
      }
    },
    20000,
  );

  test.each([
    'remote-rest',
    'remote-model',
    'remote-model-continuation',
    'remote-source',
    'remote-source-restoration',
    'remote-participant-policy',
    'remote-complete-activation',
    'remote-storage',
  ])(
    'fixed remote leaf %s rejects wrong head, unknown mode and an excluded plan',
    (part) => {
      const candidate = history('tools/tool-remote-scripts/source.ts');
      const excluded = history('modules/core/source.ts');
      expect(
        invokeRuntime({ ...candidate, head: candidate.base }, part, '0', 'full').invocation
          .exitCode,
      ).not.toBe(0);
      expect(invokeRuntime(candidate, part, '0', 'unknown').invocation.exitCode).not.toBe(0);
      expect(invokeRuntime(excluded, part).invocation.exitCode).not.toBe(0);
    },
    20000,
  );

  test('full residual stays explicit when all configured projects are dedicated or Twilight', () => {
    const candidate = history('modules/core/source.ts');
    const selected = [
      'wbs-be-01',
      'tool-remote-scripts',
      'wbs-fe-01',
      'tool-fleet',
      'tool-devsync',
      'wbs-store-sqlite',
      'wbs-core',
      'twilight-burokrat',
    ];
    const { invocation, calls } = invokeRuntime(candidate, 'workspace', '0', 'full', selected);
    expect(invocation.exitCode, invocation.stderr.toString()).toBe(0);
    expect(readFileSync(calls, 'utf8').trim()).toBe('nx show projects --json');
    expect(invocation.stdout.toString()).toContain('Full inventory has no residual projects');
  }, 20000);

  test('full runner refuses stale head, missing owner and failed Nx inventory', () => {
    const candidate = history('modules/core/source.ts');
    const stale = invokeRuntime({ ...candidate, head: candidate.base }, 'backend', '0', 'full');
    expect(stale.invocation.exitCode).not.toBe(0);
    expect(existsSync(stale.calls)).toBe(false);
    const missing = invokeRuntime(candidate, 'backend', '0', 'full', ['core']);
    expect(missing.invocation.exitCode).not.toBe(0);
    expect(readFileSync(missing.calls, 'utf8')).not.toContain('run-many');
    // Proof: dropping HEAVY_TEST_PROJECTS from the inventory guard let a full heavy run with
    // tool-devsync missing reach run-many (2026-11-20).
    for (const omitted of ['tool-fleet', 'tool-devsync', 'wbs-store-sqlite', 'wbs-core']) {
      const heavy = invokeRuntime(
        candidate,
        'heavy-wbs-core',
        '0',
        'full',
        dedicatedInventory.filter((name) => name !== omitted),
      );
      expect(heavy.invocation.exitCode, omitted).not.toBe(0);
      expect(heavy.invocation.stderr.toString(), omitted).toContain(
        `Nx project inventory omits ${omitted}`,
      );
      expect(readFileSync(heavy.calls, 'utf8'), omitted).not.toContain('run-many');
    }
    const fault = invokeRuntime(candidate, 'backend', '23', 'full');
    expect(fault.invocation.exitCode).not.toBe(0);
    expect(readFileSync(fault.calls, 'utf8')).not.toContain('run-many');
    for (const names of [
      [...dedicatedInventory, '--skip-nx-cache'],
      [...dedicatedInventory, 'wbs-be-01'],
    ]) {
      const malformed = invokeRuntime(candidate, 'backend', '0', 'full', names);
      expect(malformed.invocation.exitCode).not.toBe(0);
      expect(readFileSync(malformed.calls, 'utf8')).not.toContain('run-many');
    }
  }, 20000);
});
