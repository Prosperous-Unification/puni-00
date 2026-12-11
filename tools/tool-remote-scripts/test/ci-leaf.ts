import { accessSync, constants, lstatSync, readFileSync, realpathSync } from 'node:fs';
import { homedir } from 'node:os';
import { join, resolve } from 'node:path';
import { isDeepStrictEqual, stripVTControlCharacters } from 'node:util';

import { CommandFailure, runGraphTests, successfulTestCounts } from './run-tests';

const PROJECT = 'tools/tool-remote-scripts';
const GRAPH_FILE = 'src/lib/initial-handoff-graph.test.ts';
const NATIVE_CUSTODY_FILE = 'acceptance/dependency-owner-custody.test.ts';
const MODEL = 'src/lib/dependency-product-process-model.test.ts';
const CONTINUATION = 'src/lib/dependency-participant-continuation-model.test.ts';
const RESTORATION = 'src/lib/dependency-source-restoration.test.ts';
const POLICY = 'src/lib/dependency-participant-policy-restoration.test.ts';
const COMPLETE = 'src/lib/complete-dependency-exclusion.test.ts';
const STORAGE = 'src/lib/dependency-activation-storage.test.ts';
const SOURCE = [
  'src/lib/source-role-process.test.ts',
  'src/lib/source-inner-command.test.ts',
  'src/lib/source-inner-program.test.ts',
  'src/lib/source-inner-transport.test.ts',
  'src/lib/source-frontend-http.test.ts',
  'src/lib/source-frontend-profile.test.ts',
  // Proof: omitting this parent failed the actual canonical source-union consumer; restored membership passed (2026-10-29).
  'src/lib/source-readiness.test.ts',
];
const DISCOVERY = [
  'src',
  'test/edge-init.test.ts',
  'test/solver-drain-transport.test.ts',
  'test/solver-drain-fixture.test.ts',
  'test/source-exclusion-transport.test.ts',
  'test/source-exclusion-topology.test.ts',
  'test/source-exclusion-native.test.ts',
  'test/fixture-failure.test.ts',
];
const OPTIONS = ['--preload', '../test/scratch/preload.ts', '--timeout=10000'];

type Leaf =
  | 'model'
  | 'model-continuation'
  | 'source'
  | 'source-restoration'
  | 'participant-policy'
  | 'complete-activation'
  | 'storage'
  | 'rest';

class TestFailure extends Error {
  constructor(readonly status: number) {
    super(`Remote test leaf exited ${String(status)}`);
  }
}

function requireRecord(value: unknown): Record<string, unknown> {
  if (typeof value !== 'object' || value === null || Array.isArray(value))
    throw new Error('Remote execution requires object configuration');
  return value as Record<string, unknown>; // Boundary: the object/null/array guard establishes this JSON record.
}

function readConfiguration(repository: string, path: string): Record<string, unknown> {
  const value: unknown = JSON.parse(readFileSync(join(repository, path), 'utf8'));
  return requireRecord(value);
}

/** Refuses missing, unreadable, nonregular or aliased required files before Bun filter fallback. */
function requireFile(path: string): void {
  // Proof: bypassing presence/alias/readability guards made each-leaf file refusal tests fail.
  const status = lstatSync(path);
  if (!status.isFile() || realpathSync(path) !== path)
    throw new Error('Remote execution requires canonical regular files');
  accessSync(path, constants.R_OK);
}

/** Absence is the only supported optional discovery configuration; permission failures propagate. */
function refuseConfiguration(path: string): void {
  // Proof: omitting configuration refusal let the real Bun bunfig override negative succeed.
  try {
    lstatSync(path);
  } catch (cause) {
    if (cause instanceof Error && 'code' in cause && cause.code === 'ENOENT') return;
    throw cause;
  }
  throw new Error('Remote execution does not support Bun discovery configuration overrides');
}

/**
 * Validates the reviewed canonical contract before changing only its fixed whole-file ownership.
 * Positional `src` remains Bun's substring filter; the literal no-dot ignore is root-relative.
 * Nx executes these noncached leaf targets with explicit canonical inputs/env and its ordinary
 * executor environment (including PATH, FORCE_COLOR, dotenv and task metadata).
 */
function executionArguments(repository: string, leaf: Leaf): string[] {
  const project = readConfiguration(repository, `${PROJECT}/project.json`);
  const targets = requireRecord(project['targets']);
  const canonical = requireRecord(targets['test']);
  const options = requireRecord(canonical['options']);
  const expectedCommand = 'bun run test/run-tests.ts canonical';
  // Proof: omitting command/dependency/target-shape refusals admitted their actual-runner negatives.
  if (
    !isDeepStrictEqual(Object.keys(canonical).sort(), [
      'dependsOn',
      'executor',
      'inputs',
      'options',
    ]) ||
    canonical['executor'] !== 'nx:run-commands' ||
    !isDeepStrictEqual(options, { command: expectedCommand, cwd: PROJECT }) ||
    !isDeepStrictEqual(canonical['dependsOn'], ['test:caddy']) ||
    !Array.isArray(canonical['inputs']) ||
    canonical['inputs'].length < 2 ||
    !canonical['inputs'].every((input: unknown) => typeof input === 'string') ||
    !canonical['inputs'].includes('default') ||
    !canonical['inputs'].includes('^production')
  )
    throw new Error('Unsupported canonical remote test contract');
  const nx = readConfiguration(repository, 'nx.json');
  const targetDefaults = requireRecord(nx['targetDefaults']);
  const selectorPriorities = new Map([
    ['test-*', 'p20'],
    ['test:*', 'p20'],
    ['test:ci:*', 'p30'],
    ['e2e-*', 'p30'],
    ['e2e:*', 'p30'],
  ]);
  // The known selectors assign scheduling priority. Execution defaults still require review.
  for (const [name, configuration] of Object.entries(targetDefaults)) {
    if (name === 'nx:run-commands') throw new Error('Unsupported remote leaf target defaults');
    if (!name.startsWith('test:ci:') && !name.includes('*')) continue;
    const priority = selectorPriorities.get(name);
    if (priority === undefined || !isDeepStrictEqual(configuration, { metadata: { priority } }))
      throw new Error('Unsupported remote leaf target defaults');
  }
  const defaults = requireRecord(targetDefaults['test']);
  const environment = { CLAUDECODE: '0', AGENT: '0' };
  // Proof: omitting default-env validation admitted changed test defaults in the real child test.
  if (
    !isDeepStrictEqual(defaults, {
      metadata: { priority: 'p20' },
      cache: true,
      inputs: ['default', '^production'],
      outputs: ['{projectRoot}/coverage'],
      options: { env: environment },
    })
  )
    throw new Error('Unsupported canonical remote test environment');
  // Proof: omitting continuation target validation let actual malformed-target negatives execute tests (2026-10-29).
  // Proof: excluding source validation admitted the absent-source-target actual-runner negative (2026-10-29).
  // Proof: omitting only the restoration target entry ran the actual model child
  // despite its missing target; the new target-refusal assertion failed, then passed restored.
  for (const name of [
    'model',
    'model-continuation',
    'source',
    'source-restoration',
    'participant-policy',
    // Proof: N2 complete-target entry omission failed the malformed-target tests
    // on the first model exit0; restored passed. Later faulted leaves were not reached (2026-11-02).
    'complete-activation',
    // Proof: omitting storage validation let the first model child run for each malformed
    // storage target; all three refusal cases passed after restoration (2026-11-05).
    'storage',
    'rest',
  ] as const) {
    const target = requireRecord(targets[`test:ci:${name}`]);
    // Proof: removing this check admitted missing inputs and a changed leaf env in actual-runner tests.
    if (
      !isDeepStrictEqual(target, {
        executor: 'nx:run-commands',
        cache: false,
        inputs: canonical['inputs'],
        options: {
          command: `bun run tools/tool-remote-scripts/test/ci-leaf.ts . ${name}`,
          cwd: '.',
          env: environment,
        },
        dependsOn: ['^build', ...(name === 'rest' ? ['test:caddy'] : [])],
      })
    )
      throw new Error('Unsupported remote leaf inputs, environment or dependencies');
  }
  // Proof: omitting this check let a hostile ambient env execute tiny tests before refusal.
  if (process.env['CLAUDECODE'] !== '0' || process.env['AGENT'] !== '0')
    throw new Error('Remote leaf did not receive the canonical test environment');
  // Proof: omitting this boundary admitted BUN_TEST_TIMEOUT in the actual selection-env negative.
  for (const name of Object.keys(process.env))
    if (name === 'BUN_OPTIONS' || name.startsWith('BUN_TEST_'))
      throw new Error('Unsupported Bun test selection environment');
  for (const path of [
    join(repository, 'bunfig.toml'),
    join(repository, PROJECT, 'bunfig.toml'),
    join(homedir(), '.bunfig.toml'),
  ])
    refuseConfiguration(path);
  // Proof: removing the pin check ran actual tiny tests against a substituted 0.0.0 pin.
  if (readFileSync(join(repository, '.bun-version'), 'utf8').trim() !== Bun.version)
    throw new Error('Remote leaf requires the pinned Bun version');
  // Proof: omitting the continuation file requirement made the actual missing-owner refusal fail (2026-10-29).
  // Proof: omitting SOURCE presence admitted an aliased parent in the actual source-owner refusal (2026-10-29).
  // Proof: omitting RESTORATION launched Bun for its missing parent. The actual
  // child marker broke the pre-dispatch assertion, then passed restored; Bun's later refusal is separate.
  for (const path of [
    MODEL,
    CONTINUATION,
    ...SOURCE,
    RESTORATION,
    POLICY,
    // Proof: N1 complete-owner entry omission failed the owner-refusal tests:
    // missing/unreadable dispatch-marker assertions and alias exit0 at the first complete
    // attempt; restored passed. The markers prove attempts, not inner PIDs (2026-11-02).
    COMPLETE,
    // Proof: omitting storage ownership reached the child-start marker for missing/unreadable
    // files and admitted the alias; all three cases passed after restoration (2026-11-05).
    STORAGE,
    ...DISCOVERY.slice(1),
  ])
    requireFile(join(repository, PROJECT, path));
  requireFile(join(repository, 'tools/test/scratch/preload.ts'));
  if (leaf === 'rest') requireFile(join(repository, PROJECT, GRAPH_FILE));
  // Proof: dotted/widened ignores and a dropped discovery token broke real canonical union/disjointness.
  // Proof: dropping only the continuation ignore duplicated its actual Bun coverage in rest (2026-10-29).
  // Proof: dropping six source ignores duplicated their actual canonical union/disjoint coverage (2026-10-29).
  return leaf === 'model'
    ? ['test', `./${MODEL}`, ...OPTIONS]
    : leaf === 'model-continuation'
      ? ['test', `./${CONTINUATION}`, ...OPTIONS]
      : leaf === 'source'
        ? ['test', ...SOURCE.map((path) => `./${path}`), ...OPTIONS]
        : // Proof: dispatching this singleton to MODEL broke actual tiny-Bun membership;
          // exact restoration passed the same canonical-union consumer.
          leaf === 'source-restoration'
          ? ['test', `./${RESTORATION}`, ...OPTIONS]
          : leaf === 'participant-policy'
            ? ['test', `./${POLICY}`, ...OPTIONS]
            : leaf === 'complete-activation'
              ? // Proof: N3 widening the complete filename failed the canonical-discovery
                // test at receipt refusal after forty cases/two files; restored passed (2026-11-02).
                ['test', `./${COMPLETE}`, ...OPTIONS]
              : leaf === 'storage'
                ? // Proof: routing storage to model failed its actual Bun receipt before union
                  // assertions; restored execution reached the union and collision checks (2026-11-05).
                  ['test', `./${STORAGE}`, ...OPTIONS]
                : [
                    'test',
                    ...DISCOVERY,
                    ...OPTIONS,
                    `--path-ignore-patterns=${MODEL}`,
                    `--path-ignore-patterns=${CONTINUATION}`,
                    ...SOURCE.map((path) => `--path-ignore-patterns=${path}`),
                    // Proof: omitting this literal duplicated the actual restoration parent
                    // in rest; disjointness failed, then passed after exact restoration.
                    `--path-ignore-patterns=${RESTORATION}`,
                    `--path-ignore-patterns=${POLICY}`,
                    // Proof: N4 complete-ignore omission failed the canonical-discovery
                    // test's complement exclusion assertion; restored passed (2026-11-02).
                    `--path-ignore-patterns=${COMPLETE}`,
                    // Proof: omitting this exact storage ignore failed the actual remainder's
                    // storage-exclusion assertion; restored union/disjointness passed (2026-11-05).
                    `--path-ignore-patterns=${STORAGE}`,
                    `--path-ignore-patterns=${GRAPH_FILE}`,
                    // Proof: omitting this literal ran the native custody marker;
                    // widening to acceptance/* hid the ordinary marker and failed census.
                    `--path-ignore-patterns=${NATIVE_CUSTODY_FILE}`,
                  ];
}

/**
 * Executes one fresh CI leaf, preserving child status and streaming logs with only a bounded
 * summary tail retained in memory. The final contiguous outer summary keeps pass, fail and
 * file counts together after nested parent-child output; its terminal boundary refuses
 * malformed final output rather than falling back to an earlier child. A successful child must have
 * actually run nonempty tests. The restoration (23), policy (8), complete activation (39), and storage (69) singleton receipts require their
 * complete assigned pass/test counts and no outer skip, todo or filtering; nested summaries
 * cannot supply that terminal receipt. Rest first awaits the module-bound complete graph receipt;
 * only its successful return permits the historical disjoint remainder. Its final tests/files sum
 * actual graph callbacks/unique graph files with the actual qualified remainder counts. Known graph
 * nonzero preserves status; UNKNOWN remains pending and cannot start remainder or publish fresh success.
 */
export async function runRemoteTests(
  repositoryPath: string,
  leafName: string,
  head: string,
): Promise<void> {
  const repository = resolve(repositoryPath);
  if (
    repository !== resolve(import.meta.dir, '../../..') ||
    realpathSync(repository) !== repository
  )
    throw new Error('Remote leaf module/root binding differs');
  // Proof: omitting the leaf allowlist admitted unknown as the complementary actual Bun execution.
  if (
    leafName !== 'model' &&
    leafName !== 'model-continuation' &&
    leafName !== 'source' &&
    leafName !== 'source-restoration' &&
    leafName !== 'participant-policy' &&
    leafName !== 'complete-activation' &&
    // Proof: omitting storage admission rejected the valid storage fixture before Bun selection;
    // restored canonical discovery passed. This is valid-input support (2026-11-05).
    leafName !== 'storage' &&
    leafName !== 'rest'
  )
    throw new Error('Unknown remote test leaf');
  const checkedOut = Bun.spawnSync(['git', 'rev-parse', 'HEAD'], {
    cwd: repository,
    stdout: 'pipe',
    stderr: 'pipe',
  });
  // Proof: dropping HEAD equality executed real tiny tests for the wrong immutable head.
  if (
    !/^[a-f0-9]{40}$/.test(head) ||
    checkedOut.exitCode !== 0 ||
    checkedOut.stdout.toString().trim() !== head
  )
    throw new Error('Remote leaf checkout does not match the immutable head');
  const args = executionArguments(repository, leafName);
  const started = performance.now();
  async function runGraphComposition() {
    try {
      return await runGraphTests(repository);
    } catch (cause) {
      if (cause instanceof CommandFailure) throw new TestFailure(cause.status);
      throw cause;
    }
  }
  const graph = leafName === 'rest' ? await runGraphComposition() : undefined;
  if (graph !== undefined) process.stdout.write(JSON.stringify(graph) + '\n');
  const child = Bun.spawn([process.execPath, ...args], {
    cwd: join(repository, PROJECT),
    env: process.env,
    stdout: 'pipe',
    stderr: 'pipe',
  });
  let tail = '';
  async function stream(
    source: ReadableStream<Uint8Array>,
    destination: NodeJS.WriteStream,
  ): Promise<void> {
    const decoder = new TextDecoder();
    for await (const frame of source) {
      const chunk = decoder.decode(frame, { stream: true });
      destination.write(chunk);
      if (destination === process.stderr) tail = (tail + chunk).slice(-16384);
    }
    const final = decoder.decode();
    destination.write(final);
    if (destination === process.stderr) tail = (tail + final).slice(-16384);
  }
  const [status] = await Promise.all([
    child.exited,
    stream(child.stdout, process.stdout),
    stream(child.stderr, process.stderr),
  ]);
  // Proof: omitting status propagation changed the actual child's exit 23 to 1.
  if (status !== 0) throw new TestFailure(status);
  // Proof: the rest leaf previously published success with zero tests, zero files, or an unsafe count.
  const receipt = successfulTestCounts(stripVTControlCharacters(tail));
  const expectedCases =
    leafName === 'source-restoration'
      ? 23
      : leafName === 'participant-policy'
        ? 8
        : leafName === 'complete-activation'
          ? // Proof: N5 complete-count entry omission failed the complete outer-receipts
            // test at its first pass-count transformation (exit0, expected1); restored passed.
            // This proves the grouped registration, not individual parser predicates (2026-11-02).
            39
          : leafName === 'storage'
            ? // Proof: omitting the 69-case registration admitted the first transformed 68-pass
              // outer receipt; restored execution rejected all seven transforms (2026-11-05).
              69
            : undefined;
  // Proof: bypassing the source file count admitted an actual six-parent receipt transformed exactly once from six to five (2026-10-29).
  // Proof: dropping the positive-pass check accepted an actual empty Bun file as fresh success.
  if (
    receipt === undefined ||
    (expectedCases !== undefined &&
      (receipt.passed !== expectedCases ||
        receipt.tests !== expectedCases ||
        receipt.selection !== 'absent')) ||
    (leafName !== 'rest' && receipt.files !== (leafName === 'source' ? SOURCE.length : 1))
  )
    throw new Error('Remote leaf produced no successful nonempty execution receipt');
  process.stdout.write(
    `${JSON.stringify({ head, leaf: leafName, fresh: true, tests: receipt.tests + (graph === undefined ? 0 : graph.callbacks), files: receipt.files + (graph === undefined ? 0 : graph.uniqueGraphFiles), elapsedMs: Math.round(performance.now() - started), exitCode: status })}\n`,
  );
}

if (import.meta.main) {
  const args = process.argv.slice(2);
  const repository = args.at(0);
  const leaf = args.at(1);
  const headFlag = args.at(2);
  if (
    process.argv.length !== 5 ||
    repository === undefined ||
    leaf === undefined ||
    headFlag?.startsWith('--head=') !== true
  )
    throw new Error(
      'Usage: ci-leaf.ts <repository> <model|model-continuation|source|source-restoration|participant-policy|complete-activation|storage|rest> --head=<sha>',
    );
  try {
    await runRemoteTests(repository, leaf, headFlag.slice('--head='.length));
  } catch (cause) {
    if (!(cause instanceof TestFailure)) throw cause;
    process.stderr.write(`${cause.message}\n`);
    process.exitCode = cause.status;
  }
}
