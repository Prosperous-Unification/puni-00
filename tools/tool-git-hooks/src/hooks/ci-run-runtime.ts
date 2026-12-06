import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { isDeepStrictEqual } from 'node:util';

import { createGatePlan } from './ci-plan';
import {
  DEDICATED_RUNTIME_PROJECTS,
  HEAVY_TEST_PROJECTS,
  partitionRuntimeProjects,
  type RuntimePartition,
} from './ci-runtime-partitions';
import { isAffectedDispatch } from './pr-merge-base';

/** A selected command's modeled failure, preserving the exit status for the CI gate. */
class CommandFailure extends Error {
  constructor(readonly status: number) {
    super(`Selected Nx command failed with exit status ${String(status)}`);
  }
}

function isProjectNames(names: unknown): names is string[] {
  return (
    Array.isArray(names) &&
    names.every(
      (name: unknown) => typeof name === 'string' && /^(?!-)[a-zA-Z0-9@_./-]+$/.test(name),
    )
  );
}

/**
 * Workspace lint runs one task at a time (A-CI-WORKSPACE-MEMORY-1), a cheap narrowing lever for
 * the silent hosted-runner losses (R5-32 in docs/findings/checks-that-cannot-fail.md), not a
 * localised fix. Full-mode workspace lints peak at 2.8 GiB (wbs-core) and 3.0 GiB (tool-fleet).
 * Affected lint already ran after the tests, and no timing places a loss in lint. Parallel lint
 * saved about four minutes. Test, typecheck and build stay at two.
 * Proof (2026-11-20): restoring `--parallel=2` here failed ci-plan.test.ts in affected mode
 * (`workspace lint runs one task at a time…`, received `--parallel=2`) and in full mode
 * (`full partitions cover…`); folding lint back into the full run-many failed both again.
 */
const WORKSPACE_LINT_PARALLELISM = '--parallel=1';

/**
 * Nx parallelism for an owner's test, typecheck and build. Each heavy leaf runs its project's
 * memory- and time-heavy `bun test` suite one task at a time (A-CI-WORKSPACE-MEMORY-2, -3).
 * Proof (2026-11-21): returning `--parallel=2` for heavy failed ci-plan.test.ts `each heavy leaf
 * runs only its project one task at a time…` in affected and full modes.
 */
function selectTaskParallelism(owner: string): string {
  return owner === 'heavy' ? '--parallel=1' : '--parallel=2';
}

const sqliteShards = [
  'heavy-wbs-store-sqlite-1',
  'heavy-wbs-store-sqlite-2',
  'heavy-wbs-store-sqlite-3',
];
const heavyPartitions = [
  ...HEAVY_TEST_PROJECTS.filter((project) => project !== 'wbs-store-sqlite').map(
    (project) => 'heavy-' + project,
  ),
  ...sqliteShards,
];

/**
 * The heavy project a `heavy-<project>` leaf partition owns, or undefined for any other partition
 * (A-CI-WORKSPACE-MEMORY-3: one job per heavy project).
 */
function selectHeavyLeaf(partition: string): string | undefined {
  return HEAVY_TEST_PROJECTS.find((project) => partition === `heavy-${project}`);
}

/** Shard one owns the project-wide checks. Each fixed target runs one uncached native file shard. */
async function runSqliteShard(repository: string, shard: number, mode: string) {
  if (shard === 1) {
    await runNx(repository, [
      'run-many',
      '-t',
      ...(mode === 'full' ? ['lint'] : []),
      'typecheck',
      'build',
      '-p',
      'wbs-store-sqlite',
      '--parallel=1',
      '--output-style=stream',
    ]);
  }
  await runNx(repository, [
    'run',
    `tool-git-hooks:ci-sqlite-${String(shard)}`,
    '--skip-nx-cache',
    '--parallel=1',
    '--output-style=stream',
  ]);
}

/** Runs one Nx command and records its real duration and exit status even when the command fails. */
async function runNx(repository: string, args: string[]): Promise<void> {
  const started = performance.now();
  const child = Bun.spawn(['bunx', 'nx', ...args], {
    cwd: repository,
    // Nx's pinned task-timings lifecycle prints each completed task's duration at endCommand.
    // The streamed log retains partial task output when the finite phase is cancelled.
    env: { ...process.env, NX_PERF_LOGGING: 'true' },
    stdout: 'inherit',
    stderr: 'inherit',
  });
  const status = await child.exited;
  process.stdout.write(
    `${JSON.stringify({ command: ['nx', ...args], elapsedMs: Math.round(performance.now() - started), exitCode: status })}\n`,
  );
  // Proof: suppressing nonzero command status made the production CLI failure regression fail (exit 23 became 0).
  if (status !== 0) throw new CommandFailure(status);
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/** Refuses raw target drift before Nx can resolve an absent compound target as canonical test. */
function requireRemoteTarget(repository: string, leaf: string): void {
  const project: unknown = JSON.parse(
    readFileSync(join(repository, 'tools/tool-remote-scripts/project.json'), 'utf8'),
  );
  if (!isRecord(project) || !isRecord(project['targets']))
    throw new Error('Unsupported selected remote leaf target');
  const targets = project['targets'];
  const canonical = targets['test'];
  if (!isRecord(canonical)) throw new Error('Unsupported selected remote leaf target');
  const inputs = canonical['inputs'];
  if (
    !Array.isArray(inputs) ||
    !inputs.every((input: unknown) => typeof input === 'string') ||
    !inputs.includes('default') ||
    !inputs.includes('^production') ||
    !isDeepStrictEqual(targets[`test:ci:${leaf}`], {
      executor: 'nx:run-commands',
      cache: false,
      inputs,
      options: {
        command: `bun run tools/tool-remote-scripts/test/ci-leaf.ts . ${leaf}`,
        cwd: '.',
        env: { CLAUDECODE: '0', AGENT: '0' },
      },
      dependsOn: ['^build', ...(leaf === 'rest' ? ['test:caddy'] : [])],
    })
  )
    throw new Error('Unsupported selected remote leaf target');
}

/** Schedules only the reviewed remote execution exception after logical owner validation. */
async function runRemoteLeaf(
  repository: string,
  head: string,
  leaf:
    | 'model'
    | 'model-continuation'
    | 'source'
    | 'source-restoration'
    | 'participant-policy'
    | 'complete-activation'
    | 'storage'
    | 'rest',
  mode: string,
): Promise<void> {
  if (leaf === 'rest')
    await runNx(repository, [
      'run-many',
      '-t',
      ...(mode === 'full' ? ['lint'] : []),
      'typecheck',
      'build',
      '-p',
      'tool-remote-scripts',
      '--parallel=2',
      '--output-style=stream',
    ]);
  // Proof: omitting or duplicating this dispatch failed the exact-one-leaf production CLI test.
  // Leaf targets are noncached and retain explicit canonical inputs/env and dependency builds.
  // Only rest owns test:caddy; no leaf depends on the canonical unsplit test target.
  await runNx(repository, [
    'run',
    `tool-remote-scripts:test:ci:${leaf}`,
    `--head=${head}`,
    '--skip-nx-cache',
    // Proof: dropping this bound failed actual fixed-leaf dispatch; nx.json otherwise allows four.
    '--parallel=2',
    '--output-style=stream',
  ]);
}

/**
 * Recomputes the immutable plan in the execution checkout before narrowing work. Runtime target
 * selection and independent lint use their respective inputs; the canonical full targets remain
 * unchanged. Package tests are a separately required workflow phase when Burokrat is selected.
 */
export async function runRuntime(
  repository: string,
  base: string,
  head: string,
  partition: string,
  mode = 'affected',
): Promise<void> {
  // Proof: removing this guard accepted an unknown partition in the production CLI regression.
  if (
    ![
      'workspace',
      'backend',
      'remote',
      'remote-rest',
      'remote-model',
      'remote-model-continuation',
      'remote-source',
      'remote-source-restoration',
      'remote-participant-policy',
      'remote-complete-activation',
      // Proof: omitting storage admission rejected the affected-mode storage command;
      // restored affected/full command ledgers passed (2026-11-05).
      'remote-storage',
      'frontend',
      // Proof: omitting the heavy leaves refused every heavy-leaf CLI case in ci-plan.test.ts.
      ...heavyPartitions,
      'twilight',
    ].includes(partition)
  )
    throw new Error('Unknown runtime partition');
  // Proof: removing this refusal made the unknown-mode CLI case execute affected work and fail.
  if (mode !== 'affected' && mode !== 'full') throw new Error('Unknown runtime mode');
  // Proof: mapping continuation to core failed exact production CLI dispatch in affected/full modes (2026-10-29).
  // Proof: routing source to continuation failed the exact production CLI source-dispatch consumer (2026-10-29).
  const remoteLeaf =
    partition === 'remote-model'
      ? 'model'
      : partition === 'remote-model-continuation'
        ? 'model-continuation'
        : partition === 'remote-source'
          ? 'source'
          : // Proof: routing restoration to source broke the actual affected-mode
            // CLI ledger; exact restoration passed affected/full. No separate full-mode fault is claimed.
            partition === 'remote-source-restoration'
            ? 'source-restoration'
            : partition === 'remote-participant-policy'
              ? 'participant-policy'
              : partition === 'remote-complete-activation'
                ? // Proof: N7 misrouting complete to policy failed the fixed-leaf command test
                  // in affected mode; restored passed affected/full. No faulted full-mode claim (2026-11-02).
                  'complete-activation'
                : partition === 'remote-storage'
                  ? // Proof: misrouting storage to model failed the affected-mode recorded Nx
                    // command; restored affected/full ledgers passed (2026-11-05).
                    'storage'
                  : partition === 'remote-rest'
                    ? 'rest'
                    : undefined;
  // Proof: N6 admission-call omission failed the absent-selected-target test:
  // actual Nx ran the sentinel before the marker assertion; restored passed.
  // This witnesses the missing-target surface only (2026-11-02).
  // Proof: omitting this call for selected storage let actual Nx run the canonical fallback
  // marker in full mode; restored storage refusal passed (2026-11-05).
  if (remoteLeaf !== undefined) requireRemoteTarget(repository, remoteLeaf);
  const sqliteShard = sqliteShards.indexOf(partition) + 1;
  const heavyLeaf = sqliteShard > 0 ? 'wbs-store-sqlite' : selectHeavyLeaf(partition);
  const owner = remoteLeaf !== undefined ? 'remote' : heavyLeaf !== undefined ? 'heavy' : partition;
  // Proof: dropping this filter let a heavy leaf run every heavy project; the per-leaf ledgers failed.
  const ownedBy = (selected: string[]) =>
    heavyLeaf === undefined ? selected : selected.filter((project) => project === heavyLeaf);
  if (mode === 'full') {
    if (partition === 'twilight') throw new Error('Twilight retains its existing full runner');
    const checkedOut = Bun.spawnSync(['git', 'rev-parse', 'HEAD'], {
      cwd: repository,
      stdout: 'pipe',
      stderr: 'pipe',
    });
    // Proof: the full-runner wrong-head CLI negative failed before inventory or Nx work.
    if (checkedOut.exitCode !== 0 || checkedOut.stdout.toString().trim() !== head)
      throw new Error('Full runtime checkout does not match the immutable head');
    const configured = Bun.spawn(['bunx', 'nx', 'show', 'projects', '--json'], {
      cwd: repository,
      stdout: 'pipe',
      stderr: 'pipe',
    });
    const [stdout, stderr, status] = await Promise.all([
      new Response(configured.stdout).text(),
      new Response(configured.stderr).text(),
      configured.exited,
    ]);
    if (status !== 0) throw new Error(`Nx project inventory failed: ${stderr}`);
    const names: unknown = JSON.parse(stdout);
    // Proof: removing the name-shape guard let a `--skip-nx-cache` project reach run-many;
    // `full runner refuses stale head, missing owner and failed Nx inventory` failed.
    if (!isProjectNames(names) || new Set(names).size !== names.length)
      throw new Error('Nx project inventory is malformed');
    for (const project of [...Object.values(DEDICATED_RUNTIME_PROJECTS), ...HEAVY_TEST_PROJECTS])
      if (!names.includes(project)) throw new Error(`Nx project inventory omits ${project}`);
    const owned = partitionRuntimeProjects(
      names.filter((name) => name !== 'twilight-burokrat' && name !== 'twilight-dash'),
    );
    // Boundary: the initial partition allowlist and full-mode Twilight refusal restrict this key.
    const projects = ownedBy(owned[owner as RuntimePartition]);
    process.stdout.write(
      `${JSON.stringify({ mode, head, partition, projects, targets: ['test', 'lint', 'typecheck', 'build'] })}\n`,
    );
    if (projects.length === 0) {
      // Proof: the dedicated-owner omission test refuses, while the empty-residual full
      // fixture records the omitted runtime target instead of invoking `nx -p ''`.
      if (partition !== 'workspace') throw new Error('Full runtime partition has no projects');
      process.stdout.write(
        `${JSON.stringify({ partition, omitted: ['test', 'lint', 'typecheck', 'build'], reason: 'Full inventory has no residual projects' })}\n`,
      );
      return;
    }
    if (sqliteShard > 0) {
      await runSqliteShard(repository, sqliteShard, mode);
      return;
    }
    if (remoteLeaf !== undefined) {
      await runRemoteLeaf(repository, head, remoteLeaf, mode);
      return;
    }
    if (partition !== 'workspace') {
      await runNx(repository, [
        'run-many',
        '-t',
        'test',
        'lint',
        'typecheck',
        'build',
        '-p',
        projects.join(','),
        selectTaskParallelism(owner),
        '--output-style=stream',
      ]);
      return;
    }
    await runNx(repository, [
      'run-many',
      '-t',
      'test',
      'typecheck',
      'build',
      '-p',
      projects.join(','),
      '--parallel=2',
      '--output-style=stream',
    ]);
    await runNx(repository, [
      'run-many',
      '-t',
      'lint',
      '-p',
      projects.join(','),
      WORKSPACE_LINT_PARALLELISM,
      '--output-style=stream',
    ]);
    return;
  }
  // Proof: omitting the dispatch mode ran test:selected in the p20 runtime CLI test.
  const plan = await createGatePlan(repository, base, head, isAffectedDispatch(process.env));
  // Proof: removing this guard let documentation plans execute runtime commands in both partition regressions.
  if (plan.mode !== 'affected') throw new Error('Runtime execution requires an affected code plan');
  const projects =
    partition === 'twilight'
      ? plan.twilightProjects
      : // Boundary: the initial partition allowlist restricts every remaining key.
        ownedBy(plan.partitions[owner as RuntimePartition]);
  // Proof: removing this guard made the unexplained Twilight invocation regression falsely succeed.
  if (partition !== 'workspace' && projects.length === 0)
    throw new Error('Selected runtime partition has no projects');
  process.stdout.write(`${JSON.stringify({ selection: plan, partition })}\n`);
  if (sqliteShard > 0) {
    await runSqliteShard(repository, sqliteShard, mode);
    return;
  }
  if (remoteLeaf !== undefined) {
    await runRemoteLeaf(repository, head, remoteLeaf, mode);
    return;
  }
  const selected = plan.tests.filter(
    (test) => test.mode === 'files' && projects.includes(test.project),
  );
  const complete = projects.filter((project) => !selected.some((test) => test.project === project));
  if (complete.length > 0) {
    await runNx(repository, [
      'run-many',
      '-t',
      'test',
      'typecheck',
      'build',
      '-p',
      complete.join(','),
      selectTaskParallelism(owner),
      '--output-style=stream',
    ]);
  }
  for (const test of selected) {
    await runNx(repository, [
      'run-many',
      '-t',
      'typecheck',
      'build',
      '-p',
      test.project,
      selectTaskParallelism(owner),
      '--output-style=stream',
    ]);
    await runNx(repository, [
      'run',
      `${test.project}:test:selected`,
      `--base=${base}`,
      `--head=${head}`,
      '--output-style=stream',
    ]);
  }
  if (projects.length === 0) {
    process.stdout.write(
      `${JSON.stringify({ partition, omitted: ['test', 'typecheck', 'build'], reason: 'Validated plan has no runtime projects in this partition' })}\n`,
    );
  }
  if (partition === 'workspace') {
    await runNx(repository, [
      'affected',
      '-t',
      'lint',
      `--base=${base}`,
      `--head=${head}`,
      '--exclude=twilight-burokrat',
      WORKSPACE_LINT_PARALLELISM,
      '--output-style=stream',
    ]);
    // Proof: tying source lint to runtime selection omitted it for shared lint-loader edits;
    // the independent workspace-lint command regressions failed before this separation.
    // Burokrat's global lint target is inactive in CI; preserve its active source-lint command.
    await runNx(repository, [
      'run',
      'twilight-burokrat:lint:source',
      '--skip-nx-cache',
      '--output-style=stream',
    ]);
  }
}

if (import.meta.main) {
  const args = process.argv.slice(2);
  const partition = args.at(0);
  const base = args.at(1);
  const head = args.at(2);
  const repository = args.at(3);
  const mode = args.at(4) ?? 'affected';
  if (
    (args.length !== 4 && args.length !== 5) ||
    partition === undefined ||
    base === undefined ||
    head === undefined ||
    repository === undefined
  ) {
    throw new Error(
      'Usage: ci-run-runtime.ts <workspace|backend|remote|remote-rest|remote-model|remote-model-continuation|remote-source|remote-source-restoration|remote-participant-policy|remote-complete-activation|remote-storage|frontend|heavy-<project>|twilight> <base-sha> <head-sha> <repository> [affected|full]',
    );
  }
  try {
    await runRuntime(repository, base, head, partition, mode);
  } catch (error) {
    if (!(error instanceof CommandFailure)) throw error;
    process.stderr.write(`${error.message}\n`);
    process.exitCode = error.status;
  }
}
