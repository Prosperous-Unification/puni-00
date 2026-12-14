import { rejects } from 'node:assert/strict';
import { AsyncLocalStorage } from 'node:async_hooks';
import {
  chmod,
  copyFile,
  mkdir,
  mkdtemp,
  readdir,
  readFile,
  rename,
  rm,
  stat,
  symlink,
  unlink,
  utimes,
  writeFile,
} from 'node:fs/promises';
import { join } from 'node:path';

import {
  controllerAccountPlugin,
  copyControllerBun,
  mapControllerShell,
  verifyControllerFile,
} from '@tools/controller-account-fixture';
import { scratchAsync as processScratchAsync } from '@tools/test-scratch';
import { describe, expect, it as bunIt } from 'bun:test';

import { STALE_BOOT_EXIT_CODE } from './boot-convergence';
import { stageDevPoller } from './stage-dev-poller';

const pollerScratchContext = new AsyncLocalStorage<string>();

async function withPollerScratch(body: () => Promise<void>): Promise<void> {
  const root = await processScratchAsync('poller-case-');
  try {
    await pollerScratchContext.run(root, body);
  } finally {
    // Proof: leaving the directory in place failed the per-case ownership test.
    await rm(root, { recursive: true, force: true });
  }
}

function it(name: string, body: () => Promise<void>, timeout?: number): void {
  bunIt(name, () => withPollerScratch(body), timeout);
}

function inPollerCase<Args extends readonly unknown[]>(body: (...args: Args) => Promise<void>) {
  return (...args: Args) => withPollerScratch(() => body(...args));
}

async function scratchAsync(prefix: string): Promise<string> {
  const root = pollerScratchContext.getStore();
  if (root === undefined) throw new Error('Poller test scratch has no owner');
  return await mkdtemp(join(root, prefix));
}

bunIt('releases each poller case scratch on success and failure', async () => {
  const sibling = await processScratchAsync('poller-sibling-');
  const bodyError = new Error('fixture body failed');
  let completed: string | undefined;
  let failed: string | undefined;
  await Promise.all([
    withPollerScratch(async () => {
      completed = await scratchAsync('completed-');
      await writeFile(join(completed, 'fixture'), 'retained through the case');
    }),
    rejects(
      withPollerScratch(async () => {
        failed = await scratchAsync('failed-');
        await writeFile(join(failed, 'fixture'), 'retained until failure');
        throw bodyError;
      }),
      (error) => error === bodyError,
    ),
  ]);
  if (completed === undefined || failed === undefined) throw new Error('Missing probe fixtures');
  await rejects(stat(completed), { code: 'ENOENT' });
  await rejects(stat(failed), { code: 'ENOENT' });
  expect((await stat(sibling)).isDirectory()).toBe(true);
});

const ownedStateAnchor = '/__owned_poller_edge_state__';
const readerCompilation = await Bun.build({
  entrypoints: [
    new URL('../../tool-remote-scripts/src/solver-supervisor.ts', import.meta.url).pathname,
  ],
  target: 'bun',
  plugins: [
    controllerAccountPlugin(),
    {
      name: 'owned-poller-reader',
      setup(build) {
        build.onLoad({ filter: /solver-supervisor-install-contract\.ts$/ }, async (file) => {
          const source = await Bun.file(file.path).text();
          const anchor = "export const SOLVER_READER_STATE = '/home/puni1/wbs/state';";
          if (source.split(anchor).length !== 2) throw new Error('production state anchor differs');
          return {
            contents: source.replace(
              anchor,
              `export const SOLVER_READER_STATE = ${JSON.stringify(ownedStateAnchor)};`,
            ),
            loader: 'ts',
          };
        });
      },
    },
  ],
});
const readerOutput = readerCompilation.outputs.at(0);
if (
  !readerCompilation.success ||
  readerCompilation.outputs.length !== 1 ||
  readerOutput === undefined
)
  throw new Error('actual poller reader compilation failed');
const readerProgram = await readerOutput.text();
if (readerProgram.split(JSON.stringify(ownedStateAnchor)).length !== 2)
  throw new Error('compiled owned reader state anchor differs');

async function preparePollerCommand(
  argv: string[],
  state: string,
  env: Record<string, string>,
  reviewedTemplate?: string,
): Promise<string[]> {
  const sources = [
    new URL('../../../bin/dev-poll.sh', import.meta.url).pathname,
    new URL('../../../bin/dev-poll-sync.sh', import.meta.url).pathname,
  ];
  if (!argv.some((argument) => sources.some((source) => argument.includes(source)))) return argv;
  await writeFile(join(state, 'edge.lock'), '');
  const bun = join(state, 'fixed-bun');
  const reader = join(state, 'fixed-reader.js');
  copyControllerBun(bun);
  await writeFile(
    reader,
    readerProgram.replace(JSON.stringify(ownedStateAnchor), JSON.stringify(state)),
    { mode: 0o755 },
  );
  verifyControllerFile(reader);
  let stagedPoller: string | undefined;
  const installed = new Map(Object.entries(env)).get('WBS_DEV_BIN');
  if (installed !== undefined && argv.some((argument) => argument.includes(sources[0]))) {
    const generation = join(state, 'poller-generation');
    await stageDevPoller(generation);
    stagedPoller = await readFile(join(generation, 'poll.sh'), 'utf8');
    if (reviewedTemplate !== undefined) {
      const identity = new Bun.CryptoHasher('sha256').update(reviewedTemplate).digest('hex');
      if (identity !== 'f4b1a846118d78a45a05acac947454c1c95ebcb2a229798c29df1b5565d1c5b8')
        throw new Error('reviewed v1 poller fixture identity differs');
      const anchor = '__INITIAL_ACCESS_ADMISSION_SHA256__';
      if (reviewedTemplate.split(anchor).length !== 2)
        throw new Error('reviewed v1 digest anchor differs');
      const artifact = await readFile(join(generation, 'initial-access-admission.js'));
      const digest = new Bun.CryptoHasher('sha256').update(artifact).digest('hex');
      stagedPoller = reviewedTemplate.replace(anchor, digest);
    }

    await copyFile(
      join(generation, 'initial-access-admission.js'),
      join(installed, 'initial-access-admission.js'),
    );
    await copyFile(join(generation, 'bun'), join(installed, 'bun'));
    await chmod(join(installed, 'bun'), 0o755);
    await writeFile(
      env['WBS_DEV_BUN_VERSION_FILE'] ?? join(installed, 'bun-version'),
      Bun.version + '\n',
    );
    env['WBS_DEV_BUN'] = join(installed, 'bun');
    // Historical marker-machine fixtures emulate Git. Their admission inventory is
    // explicitly a dependency projection; the new installed-admission cases use real Git.
    if (!(await Bun.file(join(env['WBS_DEV_SRC'], '.git/HEAD')).exists())) {
      const originalGit = join(env['PATH'].split(':')[0], 'git');
      await writeFile(
        join(state, 'git'),
        `#!${process.execPath}
const args = process.argv.slice(2);
if (args[0] === '-C') {
  const root = 'c'.repeat(40), folder = 'd'.repeat(40), sql = 'e'.repeat(40);
  let output;
  if (args[2] === 'rev-parse' && args[3] === '--verify') output = args[4].slice(0, 40) + '\\n';
  else if (args[2] === 'ls-tree' && args[6] === 'apps/be-01/drizzle') output = '';
  else if (args[2] === 'ls-tree' && args[6] === 'apps/wbs/be-01/drizzle') output = '040000 tree ' + root + '\\tapps/wbs/be-01/drizzle\\0';
  else if (args[2] === 'ls-tree' && args[4] === root) output = '040000 tree ' + folder + '\\t0001_init\\0';
  else if (args[2] === 'ls-tree' && args[4] === folder) output = '100644 blob ' + sql + '\\tmigration.sql\\0';
  else if (args[2] === 'cat-file' && args[3] === 'blob' && args[4] === sql) output = 'CREATE TABLE historical_fixture (id TEXT);\\n';
  if (output !== undefined) { process.stdout.write(output); process.exit(0); }
}
const child = Bun.spawnSync([${JSON.stringify(originalGit)}, ...args], { stdout: 'inherit', stderr: 'inherit' });
process.exit(child.exitCode);
`,
      );
      await chmod(join(state, 'git'), 0o755);
      env['PATH'] = state + ':' + env['PATH'];
    }
  }
  const relocated = new Map<string, string>();
  for (const source of sources) {
    const body =
      source === sources[0] && stagedPoller !== undefined
        ? stagedPoller
        : await readFile(source, 'utf8');
    for (const anchor of [
      '/home/puni1/.local/lib/wbs-solver/bun',
      '/home/puni1/.local/lib/wbs-solver/solver-supervisor.js',
    ])
      if (body.split(anchor).length !== 2) throw new Error('fixed poller shell anchor differs');
    const path = join(state, source.split('/').at(-1)!);
    await writeFile(
      path,
      mapControllerShell(body)
        .replaceAll('/home/puni1/.local/lib/wbs-solver/bun', bun)
        .replaceAll('/home/puni1/.local/lib/wbs-solver/solver-supervisor.js', reader),
    );
    relocated.set(source, path);
  }
  return argv.map((argument) => {
    for (const [source, path] of relocated) argument = argument.replaceAll(source, path);
    return argument;
  });
}

interface CommandResult {
  code: number;
  stdout: string;
  stderr: string;
}

async function command(argv: string[], env: Record<string, string> = {}): Promise<CommandResult> {
  const state = await scratchAsync('edge-state-');
  const child = Bun.spawn(await preparePollerCommand(argv, state, env), {
    env: { ...process.env, WBS_EDGE_STATE: state, ...env },
    stdout: 'pipe',
    stderr: 'pipe',
  });
  const [stdout, stderr, code] = await Promise.all([
    new Response(child.stdout).text(),
    new Response(child.stderr).text(),
    child.exited,
  ]);
  return { code, stdout, stderr };
}

/** Reads a stream to its end while keeping what has arrived so far readable. */
function captureText(stream: ReadableStream<Uint8Array>): {
  read: () => string;
  done: Promise<string>;
} {
  const decoder = new TextDecoder();
  let text = '';
  const done = (async () => {
    for await (const chunk of stream) text += decoder.decode(chunk, { stream: true });
    text += decoder.decode();
    return text;
  })();
  return { read: () => text, done };
}

/**
 * Runs every argv at once and resolves only when all of them exit 0.
 *
 * A race fixture parks each run until its partner arrives, so a run that dies
 * early leaves the survivor waiting out its patience. {@link command} resolves
 * a nonzero exit as a value, and `Promise.all` over those values waited for the
 * survivor: the dead partner's exit was hidden behind a test timeout. Here the
 * first nonzero exit rejects at once with the run's index, code and the stderr
 * read so far, without waiting for a pipe a descendant may still hold. Each run
 * leads its own process group, and every group is killed on the way out, so a
 * parked fixture `git` does not outlive the test.
 *
 * Proof: with the fixture's second `clone` made to exit 5 once its partner had
 * parked in the barrier, the overlap case failed in 38ms on `overlapping run 0
 * exited 5: injected clone failure` (2026-09-27); through `command` and
 * `Promise.all` an early `clone` exit timed out at 30004ms. Under that fault,
 * one parked fake `git checkout` was still alive after the test with
 * `child.kill()` in place of the group kill, and none with it.
 */
async function requireOverlappingRuns(
  argvs: string[][],
  env: Record<string, string>,
): Promise<CommandResult[]> {
  // Each candidate-race fixture represents an independent host; shared-host exclusion
  // is exercised through the actual writer entrypoints in edge-admission.test.ts.
  const edgeStates = await Promise.all(argvs.map(() => scratchAsync('edge-state-')));
  const prepared = await Promise.all(
    argvs.map((argv, index) => preparePollerCommand(argv, edgeStates[index], { ...env })),
  );
  const children = prepared.map((argv, index) =>
    Bun.spawn(argv, {
      env: { ...process.env, WBS_EDGE_STATE: edgeStates[index], ...env },
      stdout: 'pipe',
      stderr: 'pipe',
      detached: true,
    }),
  );
  try {
    return await Promise.all(
      children.map(async (child, index) => {
        const stdout = captureText(child.stdout);
        const stderr = captureText(child.stderr);
        const code = await child.exited;
        if (code !== 0)
          throw new Error(
            `overlapping run ${String(index)} exited ${String(code)}: ${stderr.read()}`,
          );
        return { code, stdout: await stdout.done, stderr: await stderr.done };
      }),
    );
  } finally {
    for (const child of children) killProcessGroup(child.pid);
  }
}

/** Kills the group `leader` leads; a group whose members all exited is the clean case. */
function killProcessGroup(leader: number): void {
  try {
    process.kill(-leader, 'SIGKILL');
  } catch (failure) {
    if ((failure as NodeJS.ErrnoException).code !== 'ESRCH') throw failure;
  }
}

async function requireCommand(argv: string[]): Promise<string> {
  const result = await command(argv);
  if (result.code !== 0) throw new Error(`${argv.join(' ')}: ${result.stderr}`);
  return result.stdout.trim();
}

const HELPER = new URL('../../../bin/dev-poll-sync.sh', import.meta.url).pathname;
const DEPLOYER = 'tools/tool-devsync/src/sync.ts';

/** Where the loader lays a candidate's deployer, given the installed bin dir. */
function candidateDeployer(installed: string, sha: string): string {
  return join(installed, `sync.${sha}`, DEPLOYER);
}

/**
 * A fake `git` that materializes one deployer file when the loader checks out
 * its private clone. `body` runs first with the requested commit in `$sha` and
 * must set `CONTENT`; it may block, which is what the race cases use it for.
 *
 * The fake clone carries no `.git/info`: the loader has nothing to write there
 * since TASK-376 took the borrowed `node_modules` link out, and the exclude
 * that hid that link was the only thing that ever needed the directory.
 */
function fakeGitArchiving(body: string): string {
  return `#!/usr/bin/env bash
set -eu
if [ "$1" = clone ]; then
  candidate=$6
  mkdir -p "$candidate/tools/tool-devsync/src"
  exit 0
fi
if [ "$1" != -C ] || [ "$3" != checkout ] || [ "$4" != --quiet ] || [ "$5" != --detach ]; then exit 64; fi
candidate=$2
sha=$6
${body}
printf '%s\\n' "$CONTENT" > "$candidate/${DEPLOYER}"
`;
}

/**
 * The files a candidate clone carries in the shape the real repository has
 * them: the deployer's project, the contract it imports through an `@wbs/*`
 * path, and the root configs Bun resolves that path with.
 */
async function seedDeployerTree(source: string, contract: string, deployer: string): Promise<void> {
  await mkdir(join(source, 'tools/tool-devsync/src'), { recursive: true });
  await mkdir(join(source, 'tools/tool-remote-scripts/src/lib'), { recursive: true });
  await mkdir(join(source, 'libs'), { recursive: true });
  await writeFile(join(source, 'libs/.keep'), '');
  await writeFile(join(source, 'package.json'), '{ "name": "poller-fixture", "type": "module" }\n');
  await writeFile(
    join(source, 'tsconfig.base.json'),
    JSON.stringify({
      compilerOptions: {
        paths: { '@wbs/probe-contract': ['./tools/tool-remote-scripts/src/lib/probe-contract.ts'] },
      },
    }),
  );
  await writeFile(
    join(source, 'tools/tool-devsync/tsconfig.json'),
    JSON.stringify({ extends: '../../tsconfig.base.json' }),
  );
  await writeFile(join(source, 'tools/tool-remote-scripts/src/lib/probe-contract.ts'), contract);
  await writeFile(join(source, DEPLOYER), deployer);
}

async function initFixtureRepository(source: string): Promise<void> {
  await requireCommand(['git', 'init', '--quiet', '--initial-branch=main', source]);
  await requireCommand([
    'git',
    '-C',
    source,
    'config',
    'user.email',
    'poller-test@example.invalid',
  ]);
  await requireCommand(['git', '-C', source, 'config', 'user.name', 'poller test']);
}

async function commitAll(source: string, message: string): Promise<string> {
  await requireCommand(['git', '-C', source, 'add', '-A']);
  await requireCommand(['git', '-C', source, 'commit', '--quiet', '-m', message]);
  return await requireCommand(['git', '-C', source, 'rev-parse', 'HEAD']);
}

/** A shared source whose requested remote target is newer than its checked-out HEAD. */
async function seedBorrowedSource(root: string): Promise<{
  backing: string;
  source: string;
  base: string;
  target: string;
}> {
  const backing = join(root, 'backing');
  const source = join(root, 'src');
  await initFixtureRepository(backing);
  await seedDeployerTree(
    backing,
    "export const PROBE = 'base';\n",
    "import { PROBE } from '@wbs/probe-contract';\nconsole.log(PROBE);\n",
  );
  const base = await commitAll(backing, 'base');
  await writeFile(
    join(backing, 'tools/tool-remote-scripts/src/lib/probe-contract.ts'),
    "export const PROBE = 'borrowed target';\n",
  );
  const target = await commitAll(backing, 'target');
  await requireCommand(['git', 'clone', '--quiet', '--shared', backing, source]);
  await requireCommand(['git', '-C', source, 'reset', '--hard', '--quiet', base]);
  return { backing, source, base, target };
}

describe('durable dev poller', () => {
  it('guards the installed poller source shape for its interpreter, target ref, and proof hooks', async () => {
    const poller = await readFile(new URL('../../../bin/dev-poll.sh', import.meta.url), 'utf8');
    expect(poller).toContain('flock -n 9');
    expect(poller).toContain('git show "$remote_sha:bin/dev-poll-sync.sh"');
    expect(poller).not.toContain('"$BIN/dev-poll-sync.sh"');
    expect(poller).not.toContain('"$SRC/tools/tool-devsync/src/sync.ts"');
    expect(poller).toContain('BUN=${WBS_DEV_BUN:-/home/puni1/wbs-dev/bin/bun}');
    expect(poller).not.toContain('/wbs-dark/');
    expect(poller).toContain('git rev-parse refs/remotes/origin/main');
    expect(poller).not.toContain('git rev-parse FETCH_HEAD');
    expect(poller).toContain('read_served_commit');
    expect(poller).toContain('if [ "${served:-}" != "$remote_sha" ]');
    expect(poller).toContain('LAST_SYNCED="$STATE/last-synced"');
    expect(poller).toContain('git remote get-url origin');
    const loader = await readFile(
      new URL('../../../bin/dev-poll-sync.sh', import.meta.url),
      'utf8',
    );
    expect(loader).toContain('"${SYNC_ARGS[@]}"');
  });

  it('refuses an unexpected origin before fetching', async () => {
    const root = await scratchAsync('wbs-dev-poller-origin-');
    const source = join(root, 'src');
    const state = join(root, 'state');
    const installed = join(root, 'bin');
    const commands = join(root, 'commands');
    const observations = join(root, 'observations');
    await mkdir(source, { recursive: true });
    await mkdir(state, { recursive: true });
    await mkdir(installed, { recursive: true });
    await mkdir(commands, { recursive: true });
    await writeFile(join(installed, 'bun-version'), '1.3.14\n');
    await writeFile(
      join(commands, 'git'),
      `#!/usr/bin/env bash
if [ "$1" = remote ]; then printf '%s\\n' 'https://github.com/Prosperous-Unification/wbs-tool-v1.git'; exit 0; fi
printf 'fetch-reached\\n' >> "$OBSERVATIONS"
`,
    );
    await chmod(join(commands, 'git'), 0o755);

    const script = new URL('../../../bin/dev-poll.sh', import.meta.url).pathname;
    const result = await command(['bash', script], {
      PATH: `${commands}:${process.env['PATH'] ?? ''}`,
      WBS_DEV_SRC: source,
      WBS_DEV_BIN: installed,
      WBS_DEV_BUN_VERSION_FILE: join(installed, 'bun-version'),
      WBS_DEV_STATE: state,
      WBS_DEV_LOG: join(root, 'deploy.log'),
      OBSERVATIONS: observations,
    });
    expect(result.code).not.toBe(0);
    expect(result.stderr).toBe('');
    expect(await readFile(join(root, 'deploy.log'), 'utf8')).toContain(
      'expected https://github.com/Prosperous-Unification/puni-00.git',
    );
    expect(await Bun.file(observations).exists()).toBe(false);
  });

  // Proof: dropping the HTTP-status check makes the 503-with-commit case pass wrongly.
  // Dropping the JSON status check likewise makes the non-ok fixture pass wrongly.
  // Proof: reading `"commit"` again (the pre-2026-10-27 proof) printed the new
  // checkout commit for `stale process` and passed `no bootCommit` (watched 2026-10-27).
  const served = (commit: string, bootCommit: string | null) =>
    JSON.stringify({ status: 'ok', commit, bootCommit });
  bunIt.each([
    ['ok', served('a'.repeat(40), 'a'.repeat(40)), '200', 'a'.repeat(40)],
    ['mismatched', served('c'.repeat(40), 'c'.repeat(40)), '200', 'c'.repeat(40)],
    ['stale process', served('b'.repeat(40), 'a'.repeat(40)), '200', 'a'.repeat(40)],
    ['no bootCommit', '{"status":"ok","commit":"' + 'a'.repeat(40) + '"}', '200', null],
    ['null bootCommit', served('a'.repeat(40), null), '200', null],
    ['503-with-commit', served('a'.repeat(40), 'a'.repeat(40)), '503', null],
    ['malformed', '{"status":"ok","bootCommit":', '200', null],
    ['short SHA', served('a'.repeat(40), 'a'.repeat(39)), '200', null],
    [
      'non-ok status',
      JSON.stringify({ status: 'degraded', commit: 'a'.repeat(40), bootCommit: 'a'.repeat(40) }),
      '200',
      null,
    ],
  ])(
    'reads served commit fixture: %s',
    inPollerCase(async (_name, body, status, expected) => {
      const root = await scratchAsync('wbs-dev-poller-health-');
      const commands = join(root, 'commands');
      const fakeDocker = join(commands, 'docker');
      await mkdir(commands, { recursive: true });
      await writeFile(
        fakeDocker,
        '#!/usr/bin/env bash\nprintf "%s\\n%s\\n" "$FIXTURE_BODY" "$FIXTURE_STATUS"\n',
      );
      await chmod(fakeDocker, 0o755);

      const script = new URL('../../../bin/dev-poll.sh', import.meta.url).pathname;
      const result = await command(
        ['bash', '-c', 'DEV_POLL_SOURCE_ONLY=1 source "$1"; read_served_commit', '_', script],
        {
          PATH: `${commands}:${process.env['PATH'] ?? ''}`,
          FIXTURE_BODY: body,
          FIXTURE_STATUS: status,
        },
      );
      expect(result.code === 0).toBe(expected !== null);
      expect(result.stdout.trim()).toBe(expected ?? '');
    }),
  );

  it('retries proof on the next tick after checkout already reached the target', async () => {
    const root = await scratchAsync('wbs-dev-poller-proof-retry-');
    const source = join(root, 'src');
    const state = join(root, 'state');
    const installed = join(root, 'bin');
    const commands = join(root, 'commands');
    const fakeGit = join(commands, 'git');
    const fakeDocker = join(commands, 'docker');
    const headFile = join(root, 'head');
    const remoteFile = join(root, 'remote');
    const healthCount = join(root, 'health-count');
    const observations = join(root, 'observations');
    const log = join(root, 'deploy.log');
    const oldSha = 'a'.repeat(40);
    const targetSha = 'b'.repeat(40);

    await mkdir(source, { recursive: true });
    await mkdir(state, { recursive: true });
    await mkdir(installed, { recursive: true });
    await mkdir(commands, { recursive: true });
    await writeFile(join(installed, 'bun-version'), '1.3.14\n');
    await writeFile(headFile, `${oldSha}\n`);
    await writeFile(remoteFile, `${targetSha}\n`);
    await writeFile(healthCount, '0\n');
    await writeFile(
      fakeGit,
      `#!/usr/bin/env bash
set -eu
case "$1" in
  remote) printf '%s\\n' "$EXPECTED_ORIGIN" ;;
  fetch) exit 0 ;;
  rev-parse)
    if [ "$2" = HEAD ]; then cat "$HEAD_FILE"; else cat "$REMOTE_FILE"; fi ;;
  show)
    cat <<'LOADER'
#!/usr/bin/env bash
printf '%s\\n' "$REMOTE_SHA" > "$HEAD_FILE"
printf 'deploy\\n' >> "$OBSERVATIONS"
LOADER
    ;;
  *) exit 64 ;;
esac
`,
    );
    await writeFile(
      fakeDocker,
      `#!/usr/bin/env bash
set -eu
count=$(cat "$HEALTH_COUNT")
count=$((count + 1))
printf '%s\\n' "$count" > "$HEALTH_COUNT"
printf 'health\\n' >> "$OBSERVATIONS"
if [ "$count" -le 6 ]; then
  printf '{"status":"degraded","commit":"%s","bootCommit":"%s"}\\n200\\n' "$REMOTE_SHA" "$REMOTE_SHA"
else
  printf '{"status":"ok","commit":"%s","bootCommit":"%s"}\\n200\\n' "$REMOTE_SHA" "$REMOTE_SHA"
fi
`,
    );
    await chmod(fakeGit, 0o755);
    await chmod(fakeDocker, 0o755);

    const script = new URL('../../../bin/dev-poll.sh', import.meta.url).pathname;
    const env = {
      PATH: `${commands}:${process.env['PATH'] ?? ''}`,
      WBS_DEV_SRC: source,
      WBS_DEV_BIN: installed,
      WBS_DEV_BUN: join(installed, 'bun'),
      WBS_DEV_BUN_VERSION_FILE: join(installed, 'bun-version'),
      WBS_DEV_STATE: state,
      WBS_DEV_LOG: log,
      WBS_DEV_PROOF_RETRY_SECONDS: '0',
      WBS_DEV_REHEARSAL: '1',
      WBS_DEV_EXPECTED_ORIGIN: 'https://example.invalid/puni-00.git',
      EXPECTED_ORIGIN: 'https://example.invalid/puni-00.git',
      HEAD_FILE: headFile,
      REMOTE_FILE: remoteFile,
      REMOTE_SHA: targetSha,
      HEALTH_COUNT: healthCount,
      OBSERVATIONS: observations,
    };

    // Proof: restoring the old HEAD == origin/main early exit makes the second
    // invocation return without the seventh health observation or last-proven.
    expect((await command(['bash', script], env)).code).not.toBe(0);
    expect(await Bun.file(join(state, 'last-proven')).exists()).toBe(false);
    expect((await command(['bash', script], env)).code).toBe(0);
    expect((await readFile(join(state, 'last-proven'), 'utf8')).trim()).toBe(targetSha);
    expect((await readFile(observations, 'utf8')).trim().split('\n')).toEqual([
      'deploy',
      'health',
      'health',
      'health',
      'health',
      'health',
      'health',
      'health',
    ]);
  });

  it('re-runs sync instead of proving a checkout left by a failed sync', async () => {
    const root = await scratchAsync('wbs-dev-poller-sync-retry-');
    const source = join(root, 'src');
    const state = join(root, 'state');
    const installed = join(root, 'bin');
    const commands = join(root, 'commands');
    const headFile = join(root, 'head');
    const loaderCount = join(root, 'loader-count');
    const observations = join(root, 'observations');
    const oldSha = 'a'.repeat(40);
    const targetSha = 'b'.repeat(40);
    await mkdir(source, { recursive: true });
    await mkdir(state, { recursive: true });
    await mkdir(installed, { recursive: true });
    await mkdir(commands, { recursive: true });
    await writeFile(join(installed, 'bun-version'), '1.3.14\n');
    await writeFile(headFile, `${oldSha}\n`);
    await writeFile(loaderCount, '0\n');
    await writeFile(
      join(commands, 'git'),
      `#!/usr/bin/env bash
set -eu
case "$1" in
  remote) printf '%s\\n' "$EXPECTED_ORIGIN" ;;
  fetch) exit 0 ;;
  rev-parse)
    if [ "$2" = HEAD ]; then cat "$HEAD_FILE"; else printf '%s\\n' "$REMOTE_SHA"; fi ;;
  reset)
    printf '%s\\n' "$4" > "$HEAD_FILE"
    printf 'reset\\n' >> "$OBSERVATIONS" ;;
  show)
    cat <<'LOADER'
#!/usr/bin/env bash
count=$(cat "$LOADER_COUNT")
count=$((count + 1))
printf '%s\\n' "$count" > "$LOADER_COUNT"
printf '%s\\n' "$REMOTE_SHA" > "$HEAD_FILE"
printf 'sync\\n' >> "$OBSERVATIONS"
[ "$count" -gt 1 ]
LOADER
    ;;
  *) exit 64 ;;
esac
`,
    );
    await writeFile(
      join(commands, 'docker'),
      '#!/usr/bin/env bash\nprintf "{\\"status\\":\\"ok\\",\\"commit\\":\\"%s\\",\\"bootCommit\\":\\"%s\\"}\\n200\\n" "$REMOTE_SHA" "$REMOTE_SHA"\n',
    );
    await chmod(join(commands, 'git'), 0o755);
    await chmod(join(commands, 'docker'), 0o755);
    const script = new URL('../../../bin/dev-poll.sh', import.meta.url).pathname;
    const env = {
      PATH: `${commands}:${process.env['PATH'] ?? ''}`,
      WBS_DEV_SRC: source,
      WBS_DEV_BIN: installed,
      WBS_DEV_BUN: join(installed, 'bun'),
      WBS_DEV_BUN_VERSION_FILE: join(installed, 'bun-version'),
      WBS_DEV_STATE: state,
      WBS_DEV_LOG: join(root, 'deploy.log'),
      WBS_DEV_PROOF_RETRY_SECONDS: '0',
      WBS_DEV_REHEARSAL: '1',
      WBS_DEV_EXPECTED_ORIGIN: 'https://example.invalid/puni-00.git',
      EXPECTED_ORIGIN: 'https://example.invalid/puni-00.git',
      HEAD_FILE: headFile,
      LOADER_COUNT: loaderCount,
      REMOTE_SHA: targetSha,
      OBSERVATIONS: observations,
    };

    expect((await command(['bash', script], env)).code).not.toBe(0);
    expect((await readFile(join(state, 'last-synced'), 'utf8')).trim()).toBe(oldSha);
    expect(await Bun.file(join(state, 'last-proven')).exists()).toBe(false);
    expect((await command(['bash', script], env)).code).toBe(0);
    expect((await readFile(join(state, 'last-synced'), 'utf8')).trim()).toBe(targetSha);
    expect((await readFile(join(state, 'last-proven'), 'utf8')).trim()).toBe(targetSha);
    expect((await readFile(observations, 'utf8')).trim().split('\n')).toEqual([
      'sync',
      'reset',
      'sync',
    ]);
  });

  it('pins the stale-boot exit to the deployer constant', async () => {
    const script = new URL('../../../bin/dev-poll.sh', import.meta.url).pathname;
    const result = await command([
      'bash',
      '-c',
      'DEV_POLL_SOURCE_ONLY=1 source "$1"; printf %s "$STALE_BOOT_EXIT"',
      '_',
      script,
    ]);
    expect(result.stdout).toBe(String(STALE_BOOT_EXIT_CODE));
  });

  it('retries only the proof after a stale boot, never the reset or the restart', async () => {
    // The 2026-10-27 review's S1: a sync that throws after its reset left
    // last-synced behind, so every tick reset back, synced forward and
    // restarted the container again, on a host shared with prod.
    const root = await scratchAsync('wbs-dev-poller-stale-boot-');
    const source = join(root, 'src');
    const state = join(root, 'state');
    const installed = join(root, 'bin');
    const commands = join(root, 'commands');
    const headFile = join(root, 'head');
    const observations = join(root, 'observations');
    const oldSha = 'a'.repeat(40);
    const targetSha = 'b'.repeat(40);
    await mkdir(source, { recursive: true });
    await mkdir(state, { recursive: true });
    await mkdir(installed, { recursive: true });
    await mkdir(commands, { recursive: true });
    await writeFile(join(installed, 'bun-version'), '1.3.14\n');
    await writeFile(headFile, `${oldSha}\n`);
    await writeFile(
      join(commands, 'git'),
      `#!/usr/bin/env bash
set -eu
case "$1" in
  remote) printf '%s\\n' "$EXPECTED_ORIGIN" ;;
  fetch) exit 0 ;;
  rev-parse)
    if [ "$2" = HEAD ]; then cat "$HEAD_FILE"; else printf '%s\\n' "$REMOTE_SHA"; fi ;;
  reset)
    printf '%s\\n' "$4" > "$HEAD_FILE"
    printf 'reset\\n' >> "$OBSERVATIONS" ;;
  show)
    cat <<'LOADER'
#!/usr/bin/env bash
printf '%s\\n' "$REMOTE_SHA" > "$HEAD_FILE"
printf 'sync\\nrestart\\n' >> "$OBSERVATIONS"
exit 76
LOADER
    ;;
  diff) exit 0 ;;
  *) exit 64 ;;
esac
`,
    );
    // The stale process of 2026-10-26: the disk says the target, the code does not.
    await writeFile(
      join(commands, 'docker'),
      '#!/usr/bin/env bash\nprintf "{\\"status\\":\\"ok\\",\\"commit\\":\\"%s\\",\\"bootCommit\\":\\"%s\\"}\\n200\\n" "$REMOTE_SHA" "$OLD_SHA"\n',
    );
    await chmod(join(commands, 'git'), 0o755);
    await chmod(join(commands, 'docker'), 0o755);
    const script = new URL('../../../bin/dev-poll.sh', import.meta.url).pathname;
    const env = {
      PATH: `${commands}:${process.env['PATH'] ?? ''}`,
      WBS_DEV_SRC: source,
      WBS_DEV_BIN: installed,
      WBS_DEV_BUN: join(installed, 'bun'),
      WBS_DEV_BUN_VERSION_FILE: join(installed, 'bun-version'),
      WBS_DEV_STATE: state,
      WBS_DEV_LOG: join(root, 'deploy.log'),
      WBS_DEV_PROOF_RETRY_SECONDS: '0',
      WBS_DEV_REHEARSAL: '1',
      WBS_DEV_EXPECTED_ORIGIN: 'https://example.invalid/puni-00.git',
      EXPECTED_ORIGIN: 'https://example.invalid/puni-00.git',
      HEAD_FILE: headFile,
      REMOTE_SHA: targetSha,
      OLD_SHA: oldSha,
      OBSERVATIONS: observations,
    };

    for (let tick = 0; tick < 3; tick += 1) {
      expect((await command(['bash', script], env)).code).not.toBe(0);
    }

    // Proof: with the poller's stale-boot branch removed, the second tick
    // logged `reset`, `sync`, `restart` again (watched 2026-10-27).
    expect((await readFile(observations, 'utf8')).trim().split('\n')).toEqual(['sync', 'restart']);
    expect((await readFile(join(state, 'last-synced'), 'utf8')).trim()).toBe(targetSha);
    expect(await Bun.file(join(state, 'last-proven')).exists()).toBe(false);
    expect((await readFile(headFile, 'utf8')).trim()).toBe(targetSha);
    const log = await readFile(join(root, 'deploy.log'), 'utf8');
    expect(log).toContain('later ticks retry only the bootCommit proof');
    expect(log).toContain(`/health bootCommit still says '${oldSha}'`);
  });

  it('guards the manual deploy source shape that streams the candidate loader', async () => {
    const deploy = await readFile(new URL('../../../bin/dev-deploy.sh', import.meta.url), 'utf8');
    expect(deploy).toContain('< "$(dirname "${BASH_SOURCE[0]}")/dev-poll-sync.sh"');
    expect(deploy).not.toContain('/home/puni1/wbs-dev/bin/dev-poll-sync.sh');
    // Proof: restoring the remote preflight argument to `src/apps/mcp-01/.env`
    // failed this oracle on the exact namespaced environment path.
    expect(deploy).toContain('/home/puni1/wbs-dev/src/apps/wbs/mcp-01/.env');
  });

  it('names the managed Bun installation remedy before reading the target', async () => {
    const root = await scratchAsync('wbs-dev-poller-missing-bun-');
    const source = join(root, 'src');
    const installed = join(root, 'bin');
    const helper = new URL('../../../bin/dev-poll-sync.sh', import.meta.url).pathname;

    await requireCommand(['git', 'init', '--quiet', '--initial-branch=main', source]);
    const failed = await command([
      'bash',
      helper,
      source,
      installed,
      join(root, 'missing-bun'),
      'a'.repeat(40),
      '1.3.14',
    ]);

    expect(failed.code).not.toBe(0);
    expect(failed.stderr).toContain('missing managed Bun 1.3.14');
    expect(failed.stderr).toContain('install it with the poller pair');
    expect(failed.stderr).toContain('docs/runbook-dev-deploy.md');
  });

  it('removes its private candidate when target extraction fails', async () => {
    const root = await scratchAsync('wbs-dev-poller-extract-failure-');
    const source = join(root, 'src');
    const installed = join(root, 'bin');
    const commands = join(root, 'commands');
    const fakeGit = join(commands, 'git');
    const fakeBun = join(root, 'bun');
    const helper = new URL('../../../bin/dev-poll-sync.sh', import.meta.url).pathname;

    await requireCommand(['mkdir', '-p', source, commands]);
    await writeFile(fakeGit, '#!/usr/bin/env bash\nexit 17\n');
    await writeFile(
      fakeBun,
      '#!/usr/bin/env bash\nif [ "$1" = --version ]; then echo 1.3.14; exit 0; fi\nexit 64\n',
    );
    await chmod(fakeGit, 0o755);
    await chmod(fakeBun, 0o755);

    const failed = await command(
      ['bash', helper, source, installed, fakeBun, 'a'.repeat(40), '1.3.14'],
      { PATH: `${commands}:${process.env['PATH'] ?? ''}` },
    );

    expect(failed.code).toBe(17);
    expect(await readdir(installed)).toEqual([]);
  });

  it('prunes stale candidates while preserving a fresh interrupted candidate', async () => {
    const root = await scratchAsync('wbs-dev-poller-prune-');
    const source = join(root, 'src');
    const installed = join(root, 'bin');
    const commands = join(root, 'commands');
    const fakeGit = join(commands, 'git');
    const fakeBun = join(root, 'bun');
    const helper = new URL('../../../bin/dev-poll-sync.sh', import.meta.url).pathname;
    const sha = 'a'.repeat(40);
    const staleSha = 'b'.repeat(40);
    const staleInstalled = join(installed, `sync.${staleSha}`);
    const staleInterrupted = join(installed, `sync.${staleSha}.deadbeef`);
    const staleSingleFile = join(installed, `sync.${staleSha}.ts`);
    const freshInterrupted = join(installed, `sync.${'c'.repeat(40)}.deadbeef`);

    await requireCommand(['mkdir', '-p', source, installed, commands]);
    await writeFile(fakeGit, fakeGitArchiving('CONTENT=CURRENT'));
    await writeFile(
      fakeBun,
      '#!/usr/bin/env bash\nif [ "$1" = --version ]; then echo 1.3.14; fi\n',
    );
    await Promise.all([
      mkdir(join(staleInstalled, 'tools'), { recursive: true }),
      mkdir(staleInterrupted, { recursive: true }),
      mkdir(freshInterrupted, { recursive: true }),
      writeFile(staleSingleFile, 'a candidate the loader wrote before 2026-09-07'),
    ]);
    const staleTime = new Date(Date.now() - 25 * 60 * 60 * 1_000);
    await Promise.all([
      utimes(staleInstalled, staleTime, staleTime),
      utimes(staleInterrupted, staleTime, staleTime),
      utimes(staleSingleFile, staleTime, staleTime),
    ]);
    await chmod(fakeGit, 0o755);
    await chmod(fakeBun, 0o755);

    const result = await command(['bash', helper, source, installed, fakeBun, sha, '1.3.14'], {
      PATH: `${commands}:${process.env['PATH'] ?? ''}`,
    });

    // Proof: the prune glob narrowed back to `sync.*.ts` keeps both stale
    // directories and fails here on `Received + 2`: `sync.bbbb…` and
    // `sync.bbbb….deadbeef` beside the fresh candidate.
    expect(result.code).toBe(0);
    expect((await readdir(installed)).sort()).toEqual(
      [`sync.${'c'.repeat(40)}.deadbeef`, `sync.${sha}`].sort(),
    );
  });

  it('prunes stale candidates before refusing a managed Bun version mismatch', async () => {
    const root = await scratchAsync('wbs-dev-poller-prune-refusal-');
    const source = join(root, 'src');
    const installed = join(root, 'bin');
    const staleCandidate = join(installed, `sync.${'b'.repeat(40)}.deadbeef`);
    const freshCandidate = join(installed, `sync.${'c'.repeat(40)}.deadbeef`);
    const fakeBun = join(root, 'bun');
    const helper = new URL('../../../bin/dev-poll-sync.sh', import.meta.url).pathname;

    await Promise.all([
      mkdir(source, { recursive: true }),
      mkdir(staleCandidate, { recursive: true }),
      mkdir(freshCandidate, { recursive: true }),
      writeFile(fakeBun, '#!/usr/bin/env bash\necho 1.2.20\n'),
    ]);
    const staleTime = new Date(Date.now() - 25 * 60 * 60 * 1_000);
    await utimes(staleCandidate, staleTime, staleTime);
    await chmod(fakeBun, 0o755);

    const failed = await command([
      'bash',
      helper,
      source,
      installed,
      fakeBun,
      'a'.repeat(40),
      '1.3.14',
    ]);

    expect(failed.code).not.toBe(0);
    expect(failed.stderr).toContain('does not match 1.3.14');
    expect(await readdir(installed)).toEqual([`sync.${'c'.repeat(40)}.deadbeef`]);
  });

  it('a repaired target deployer replaces a broken candidate without bypassing sync', async () => {
    const root = await scratchAsync('wbs-dev-poller-');
    const source = join(root, 'src');
    const installed = join(root, 'bin');
    const fakeBun = join(root, 'bun');
    const helper = new URL('../../../bin/dev-poll-sync.sh', import.meta.url).pathname;

    await initFixtureRepository(source);
    const sync = join(source, DEPLOYER);
    await seedDeployerTree(source, '', 'BASE\n');
    const base = await commitAll(source, 'base');
    await writeFile(sync, 'BROKEN\n');
    const broken = await commitAll(source, 'broken');
    await writeFile(sync, 'FIXED\n');
    const fixed = await commitAll(source, 'fixed');
    await requireCommand(['git', '-C', source, 'reset', '--hard', '--quiet', base]);

    await writeFile(
      fakeBun,
      '#!/usr/bin/env bash\nset -eu\nif [ "$1" = --version ]; then echo 1.3.14; exit 0; fi\n' +
        // A fake Bun's `build` is a fake resolution guard that succeeds; this
        // case is about recovery, not about the candidate's import graph.
        'if [ "$1" = build ] || [ "$1" = -e ]; then exit 0; fi\n' +
        'if grep -qx BROKEN "$1"; then exit 23; fi\ngit -C "$POLL_TEST_SRC" reset --hard --quiet "$2"\n',
    );
    await chmod(fakeBun, 0o755);

    const failed = await command(['bash', helper, source, installed, fakeBun, broken, '1.3.14'], {
      POLL_TEST_SRC: source,
    });
    expect(failed.code).toBe(23);
    expect(await requireCommand(['git', '-C', source, 'rev-parse', 'HEAD'])).toBe(base);

    const recovered = await command(['bash', helper, source, installed, fakeBun, fixed, '1.3.14'], {
      POLL_TEST_SRC: source,
    });
    expect(recovered).toEqual({ code: 0, stdout: '', stderr: '' });
    expect(await requireCommand(['git', '-C', source, 'rev-parse', 'HEAD'])).toBe(fixed);
    expect(await readFile(candidateDeployer(installed, fixed), 'utf8')).toBe('FIXED\n');
  });

  it('runs the target deployer against the contract the target commit carries', async () => {
    const root = await scratchAsync('wbs-dev-poller-contract-');
    const source = join(root, 'src');
    const installed = join(root, 'bin');

    await initFixtureRepository(source);
    await seedDeployerTree(
      source,
      "export const PROBE = 'the contract as the checkout still has it';\n",
      "import { PROBE } from '@wbs/probe-contract';\nconsole.log(PROBE);\n",
    );
    const base = await commitAll(source, 'base');
    await writeFile(
      join(source, 'tools/tool-remote-scripts/src/lib/probe-contract.ts'),
      "export const PROBE = 'the contract the target was written against';\n",
    );
    const target = await commitAll(source, 'target');
    await requireCommand(['git', '-C', source, 'reset', '--hard', '--quiet', base]);

    // The managed interpreter is this test's own Bun, so the resolution under
    // test is the real resolver's and not a fake's.
    const run = await command([
      'bash',
      HELPER,
      source,
      installed,
      process.execPath,
      target,
      Bun.version,
    ]);

    // Proof: the loader extracting `sync.ts` alone into the bin dir, as it did
    // until 2026-09-07, fails here on stderr
    // `error: Cannot find module '@wbs/probe-contract' from '…/bin/sync.<sha>.ts'`;
    // extracting that one file into the checkout's own `tools/tool-devsync/src`
    // instead resolves the alias through the checkout and fails on
    // `Received "the contract as the checkout still has it"`.
    expect(run).toEqual({
      code: 0,
      stdout: 'the contract the target was written against\n',
      stderr: '',
    });
  });

  it('extracts everything the committed deployer imports, resolved by the real bundler', async () => {
    const root = await scratchAsync('wbs-dev-poller-repository-');
    const installed = join(root, 'bin');
    const out = join(root, 'out');
    const repository = new URL('../../../', import.meta.url).pathname;
    const head = await requireCommand(['git', '-C', repository, 'rev-parse', 'HEAD']);
    // Resolves the whole import graph of the candidate's deployer without
    // running it: an alias whose target the clone does not carry fails the
    // build. `build` is forwarded verbatim because the loader now runs its
    // own resolution guard through this same Bun before it runs the deployer.
    const bundlingBun = join(root, 'bun');
    await writeFile(
      bundlingBun,
      `#!/usr/bin/env bash
set -eu
if [ "$1" = --version ]; then echo ${Bun.version}; exit 0; fi
if [ "$1" = build ] || [ "$1" = -e ]; then exec ${process.execPath} "$@"; fi
exec ${process.execPath} build --target=bun --outdir=${out} "$1"
`,
    );
    await chmod(bundlingBun, 0o755);

    const built = await command([
      'bash',
      HELPER,
      repository,
      installed,
      bundlingBun,
      head,
      Bun.version,
    ]);

    // Proof: the single-file loader fails here on
    // `error: Could not resolve: "@tools/deploy-contract". Maybe you need to "bun install"?`
    // (observed 2026-09-07, when the candidate was an archive of pathspecs;
    // since TASK-326 it is a clone of the whole commit, so no pathspec can be
    // dropped any more).
    //
    // Since TASK-376 this is also the negative control for the removed
    // `node_modules` symlink: the candidate has no install in or above it, so
    // green here is the statement that the real deployer's whole graph
    // resolves from the clone alone.
    expect(built.stderr).not.toContain('Could not resolve');
    expect(built.code).toBe(0);
    expect(await readdir(out)).toEqual(['sync.js']);
  });

  it('refuses a target whose deployer needs a package the source install does not have', async () => {
    const root = await scratchAsync('wbs-dev-poller-thirdparty-');
    const source = join(root, 'source');
    const installed = join(root, 'bin');
    const ran = join(root, 'ran');
    await initFixtureRepository(source);
    // The target adds a real npm dependency to the deployer's graph. Nothing
    // about that is unreasonable; it is the case the loader has to survive.
    await seedDeployerTree(
      source,
      'export const PROBE = 1;\n',
      `import { PROBE } from '@wbs/probe-contract';\n` +
        `import { fixtureOnly } from 'fixture-only-dependency';\n` +
        `console.log(PROBE, fixtureOnly);\n`,
    );
    const head = await commitAll(source, 'deployer that needs a third-party package');
    // The source checkout's install is the one it had BEFORE that commit: the
    // pinned install can never contain a package the target just added. This
    // is the stale-install fixture the pre-TASK-376 symlink borrowed from.
    await mkdir(join(source, 'node_modules/already-installed'), { recursive: true });
    await writeFile(
      join(source, 'node_modules/already-installed/package.json'),
      '{ "name": "already-installed", "version": "1.0.0", "main": "index.js" }\n',
    );

    // Forwards the loader's resolution guard to the real bundler, and records
    // it if the deployer is ever reached. Reaching it is the defect.
    const recordingBun = join(root, 'bun');
    await writeFile(
      recordingBun,
      `#!/usr/bin/env bash
set -eu
if [ "$1" = --version ]; then echo ${Bun.version}; exit 0; fi
if [ "$1" = build ] || [ "$1" = -e ]; then exec ${process.execPath} "$@"; fi
echo deployed >> ${ran}
`,
    );
    await chmod(recordingBun, 0o755);

    const attempt = await command([
      'bash',
      HELPER,
      source,
      installed,
      recordingBun,
      head,
      Bun.version,
    ]);

    // Before TASK-376 the candidate linked `$SRC/node_modules`, the bare
    // specifier resolved against the pinned install or not at all, and the
    // loader ran the deployer regardless — so this file existed.
    expect(await command(['test', '-e', ran])).toMatchObject({ code: 1 });
    expect(attempt.code).not.toBe(0);
    expect(attempt.stderr).toContain('fixture-only-dependency');
    expect(attempt.stderr).toContain('@wbs/* aliases and Bun/Node builtins');
    // And it leaves nothing installed under the target's name to be re-run.
    expect(await readdir(installed)).toEqual([]);
  });

  it('refuses a target whose deployer hides its dependency behind an opaque dynamic import', async () => {
    const root = await scratchAsync('wbs-dev-poller-opaque-');
    const source = join(root, 'source');
    const installed = join(root, 'bin');
    const ran = join(root, 'ran');
    await initFixtureRepository(source);
    // Bun's default is `--allow-unresolved='*'`, so a specifier the bundler
    // cannot see through is waved past unless the guard rejects it. This is
    // the same defect as the static case wearing a disguise: a deployer that
    // reaches for a package no install under the candidate can supply.
    await seedDeployerTree(
      source,
      'export const PROBE = 1;\n',
      `import { PROBE } from '@wbs/probe-contract';\n` +
        `const name = ['fixture-only', 'dependency'].join('-');\n` +
        `console.log(PROBE, await import(name));\n`,
    );
    const head = await commitAll(source, 'deployer hiding a dependency behind a dynamic import');
    await mkdir(join(source, 'node_modules'), { recursive: true });

    const recordingBun = join(root, 'bun');
    await writeFile(
      recordingBun,
      `#!/usr/bin/env bash
set -eu
if [ "$1" = --version ]; then echo ${Bun.version}; exit 0; fi
if [ "$1" = build ] || [ "$1" = -e ]; then exec ${process.execPath} "$@"; fi
echo deployed >> ${ran}
`,
    );
    await chmod(recordingBun, 0o755);

    const attempt = await command([
      'bash',
      HELPER,
      source,
      installed,
      recordingBun,
      head,
      Bun.version,
    ]);

    // Without `--reject-unresolved` on the guard build this passes the guard
    // and the deployer runs, so this file exists.
    expect(await command(['test', '-e', ran])).toMatchObject({ code: 1 });
    expect(attempt.code).not.toBe(0);
    expect(attempt.stderr).toContain('@wbs/* aliases and Bun/Node builtins');
    expect(await readdir(installed)).toEqual([]);
  });

  it('refuses a target whose deployer reaches out of the candidate into the pinned install', async () => {
    const root = await scratchAsync('wbs-dev-poller-escape-');
    const source = join(root, 'source');
    const installed = join(root, 'bin');
    const ran = join(root, 'ran');
    await initFixtureRepository(source);
    // Resolving is not the same as staying home. This import resolves
    // perfectly — straight into the pinned checkout's install, which is the
    // borrowed stale dependency the whole task is about, arriving by absolute
    // path instead of by symlink.
    const borrowed = join(source, 'node_modules/borrowed/index.js');
    await seedDeployerTree(
      source,
      'export const PROBE = 1;\n',
      `import { PROBE } from '@wbs/probe-contract';\n` +
        `import { borrowed } from '${borrowed}';\n` +
        `console.log(PROBE, borrowed);\n`,
    );
    const head = await commitAll(source, 'deployer reaching into the pinned install');
    // Written after the commit: the install is never part of the archive, which
    // is exactly why the candidate cannot legitimately reach it.
    await mkdir(join(source, 'node_modules/borrowed'), { recursive: true });
    await writeFile(borrowed, 'export const borrowed = "stale";\n');

    const recordingBun = join(root, 'bun');
    await writeFile(
      recordingBun,
      `#!/usr/bin/env bash
set -eu
if [ "$1" = --version ]; then echo ${Bun.version}; exit 0; fi
if [ "$1" = build ] || [ "$1" = -e ]; then exec ${process.execPath} "$@"; fi
echo deployed >> ${ran}
`,
    );
    await chmod(recordingBun, 0o755);

    const attempt = await command([
      'bash',
      HELPER,
      source,
      installed,
      recordingBun,
      head,
      Bun.version,
    ]);

    // The build itself succeeds here — that is the point. Only the audit of
    // the resolved input set catches it.
    expect(await command(['test', '-e', ran])).toMatchObject({ code: 1 });
    expect(attempt.code).not.toBe(0);
    expect(attempt.stderr).toContain('resolves files outside the extracted candidate');
    // Named, so an operator reading a tick log sees which file escaped. Bun's
    // metafile reports it relative to the build root, hence the leading `../`
    // the audit keys on rather than the absolute path the source wrote.
    expect(attempt.stderr).toContain('../');
    expect(attempt.stderr).toContain('node_modules/borrowed/index.js');
    expect(await readdir(installed)).toEqual([]);
  });

  it('runs the deployer from a complete, clean, uninstalled target-revision tree', async () => {
    const root = await scratchAsync('wbs-dev-poller-build-tree-');
    const installed = join(root, 'bin');
    const probe = join(root, 'probe');
    const repository = new URL('../../../', import.meta.url).pathname;
    const head = await requireCommand(['git', '-C', repository, 'rev-parse', 'HEAD']);
    // Two contracts meet on the candidate. TASK-326 needs the target's whole
    // build context — Dockerfile, publisher, supervisor unit, lockfile — at
    // the target SHA, clean, with the deployer's cwd at its root. TASK-376
    // needs no install borrowed into it. The guard runs through the real Bun
    // against the real deployer, so green here is also the statement that
    // sync.ts's whole graph, solver preparation included, resolves from the
    // clone alone.
    const probingBun = join(root, 'bun');
    await writeFile(
      probingBun,
      `#!/usr/bin/env bash
set -eu
if [ "$1" = --version ]; then echo ${Bun.version}; exit 0; fi
if [ "$1" = build ] || [ "$1" = -e ]; then exec ${process.execPath} "$@"; fi
target_root=$(cd "$(dirname "$1")/../../.." && pwd)
[ "$PWD" = "$target_root" ] || { echo "wrong cwd: $PWD" >&2; exit 41; }
for required in apps/wbs/be-01/Dockerfile bin/publish-release.sh deploy/solver-supervisor/wbs-solver-supervisor.service bun.lock; do
  [ -f "$target_root/$required" ] || { echo "missing target file: $required" >&2; exit 42; }
done
[ "$(git -C "$target_root" rev-parse HEAD)" = "$2" ] || { echo 'wrong target HEAD' >&2; exit 43; }
[ -z "$(git -C "$target_root" status --porcelain)" ] || { echo 'target tree is dirty' >&2; exit 44; }
[ ! -e "$target_root/.git/objects/info/alternates" ] || { echo 'target objects still borrow source repository' >&2; exit 46; }
if [ -e "$target_root/node_modules" ] || [ -L "$target_root/node_modules" ]; then
  echo 'target tree borrows an install' >&2; exit 45
fi
printf '%s\n' "$target_root" > "$POLL_TARGET_PROBE"
`,
    );
    await chmod(probingBun, 0o755);

    const run = await command(
      ['bash', HELPER, repository, installed, probingBun, head, Bun.version],
      { POLL_TARGET_PROBE: probe },
    );

    // Proof, each watched failing on the merged loader (2026-09-09), all as
    // `Received` stderr on the `toEqual` below: the pre-TASK-326 `git archive`
    // of tools/libs/root configs — `missing target file: apps/be-01/Dockerfile`;
    // `cd "$SRC"` restored before the exec — `wrong cwd: <the source checkout>`;
    // the guard's `rm -rf` of its scratch removed — `target tree is dirty`;
    // restoring `git clone --shared` — `target objects still borrow source
    // repository`, because source gc could then invalidate the candidate;
    // the pre-TASK-376 `ln -s "$SRC/node_modules"` restored, with or without
    // the `.git/info/exclude` line that used to hide it — `target tree borrows
    // an install` (watched 2026-09-10, both variants). It reaches that check
    // rather than the dirty one because `.gitignore` now carries a bare
    // `node_modules` beside `node_modules/`: the slashed form matches a
    // directory only, so before that line a symlink was `?? node_modules` and
    // this failed one check earlier on `target tree is dirty` instead. The
    // borrows-an-install probe is what makes the guarantee hold either way,
    // which is the point — the dirty check could never see a symlink.
    //
    // Proof: retaining the pre-namespace `apps/be-01/Dockerfile` target input
    // made this production poller path exit 42 with
    // `missing target file: apps/be-01/Dockerfile` (52 pass / 4 fail).
    // Observed 2026-09-14.
    //
    // And `import '@dagger.io/dagger'` committed into sync.ts — the guard
    // refuses before the probe runs, on
    // `error: Could not resolve: "@dagger.io/dagger". Maybe you need to "bun install"?`.
    expect(run).toEqual({ code: 0, stdout: '', stderr: '' });
    expect(await readFile(probe, 'utf8')).toBe(`${join(installed, `sync.${head}`)}\n`);
  });

  it('keeps borrowed non-HEAD target objects readable without either source object store', async () => {
    const root = await scratchAsync('wbs-dev-poller-borrowed-target-');
    const { backing, source, base, target } = await seedBorrowedSource(root);
    const installed = join(root, 'bin');
    expect(await requireCommand(['git', '-C', source, 'rev-parse', 'HEAD'])).toBe(base);
    expect(await requireCommand(['git', '-C', source, 'rev-parse', 'origin/main'])).toBe(target);
    expect(await readFile(join(source, '.git/objects/info/alternates'), 'utf8')).toBe(
      `${backing}/.git/objects\n`,
    );

    const run = await command([
      'bash',
      HELPER,
      source,
      installed,
      process.execPath,
      target,
      Bun.version,
    ]);
    expect(run).toEqual({ code: 0, stdout: 'borrowed target\n', stderr: '' });

    const candidate = join(installed, `sync.${target}`);
    await rename(join(backing, '.git/objects'), join(root, 'backing-objects'));
    await rename(join(source, '.git/objects'), join(root, 'source-objects'));
    expect(
      await command([
        'git',
        '-C',
        candidate,
        'show',
        `${target}:tools/tool-remote-scripts/src/lib/probe-contract.ts`,
      ]),
    ).toEqual({ code: 0, stdout: "export const PROBE = 'borrowed target';\n", stderr: '' });
    expect(await command(['git', '-C', candidate, 'fsck', '--full'])).toEqual({
      code: 0,
      stdout: '',
      stderr: '',
    });
    expect(await Bun.file(join(candidate, '.git/objects/info/alternates')).exists()).toBe(false);
  });

  it('refuses and cleans a borrowed candidate when required object copying fails', async () => {
    const searchPath = process.env['PATH'];
    if (searchPath === undefined || searchPath === '') {
      throw new Error('PATH is required for the object-copy failure fixture');
    }
    const root = await scratchAsync('wbs-dev-poller-copy-failure-');
    const { source, target } = await seedBorrowedSource(root);
    const installed = join(root, 'bin');
    const commands = join(root, 'commands');
    const realGit = await requireCommand(['bash', '-c', 'command -v git']);
    await mkdir(commands);
    await writeFile(
      join(commands, 'git'),
      `#!/usr/bin/env bash
set -eu
if [ "$1" = -C ] && [ "$3" = repack ]; then
  echo 'injected required object copy failure' >&2
  exit 17
fi
exec "$POLL_REAL_GIT" "$@"
`,
    );
    await chmod(join(commands, 'git'), 0o755);

    const failed = await command(
      ['bash', HELPER, source, installed, process.execPath, target, Bun.version],
      { PATH: `${commands}:${searchPath}`, POLL_REAL_GIT: realGit },
    );
    expect(failed).toEqual({
      code: 17,
      stdout: '',
      stderr: 'injected required object copy failure\n',
    });
    expect(await readdir(installed)).toEqual([]);
  });

  it('keeps concurrent target candidates isolated by commit', async () => {
    const root = await scratchAsync('wbs-dev-poller-race-');
    const source = join(root, 'src');
    const installed = join(root, 'bin');
    const commands = join(root, 'commands');
    const fakeGit = join(commands, 'git');
    const fakeBun = join(root, 'bun');
    const started = join(root, 'started');
    const release = join(root, 'release');
    const observations = join(root, 'observations');
    const helper = new URL('../../../bin/dev-poll-sync.sh', import.meta.url).pathname;
    const firstSha = 'b'.repeat(40);
    const secondSha = 'c'.repeat(40);

    await requireCommand(['mkdir', '-p', source, commands]);
    await writeFile(
      fakeGit,
      fakeGitArchiving(`case "$sha" in
  ${firstSha})
    : > "$RACE_STARTED"
    waited=0
    while [ ! -e "$RACE_RELEASE" ]; do
      sleep 0.01
      waited=$((waited + 1))
      if [ "$waited" -ge "\${RACE_PATIENCE:-3000}" ]; then echo "race partner never arrived: $RACE_RELEASE" >&2; exit 97; fi
    done
    CONTENT=BROKEN
    ;;
  ${secondSha})
    waited=0
    while [ ! -e "$RACE_STARTED" ]; do
      sleep 0.01
      waited=$((waited + 1))
      if [ "$waited" -ge "\${RACE_PATIENCE:-3000}" ]; then echo "race partner never arrived: $RACE_STARTED" >&2; exit 97; fi
    done
    CONTENT=FIXED
    : > "$RACE_RELEASE"
    ;;
  *) exit 64;;
esac`),
    );
    // One append per observation, terminator included. Two of these run at once
    // by design, and `O_APPEND` makes each write atomic but not a pair of them:
    // with the record and its newline written separately, the other process
    // lands in between and both observations arrive as one line. That is how
    // this case read `cccc…:FIXEDbbbb…:BROKEN` in CI run 34169031212.
    await writeFile(
      fakeBun,
      '#!/usr/bin/env bash\nset -eu\nif [ "$1" = --version ]; then echo 1.3.14; exit 0; fi\n' +
        // The loader's resolution guard runs through this same fake Bun; only
        // the deployer invocation is an observation.
        'if [ "$1" = build ] || [ "$1" = -e ]; then exit 0; fi\n' +
        'printf "%s:%s\\n" "$2" "$(cat "$1")" >> "$POLL_OBSERVATIONS"\n',
    );
    await chmod(fakeGit, 0o755);
    await chmod(fakeBun, 0o755);

    const env = {
      PATH: `${commands}:${process.env['PATH'] ?? ''}`,
      POLL_OBSERVATIONS: observations,
      RACE_STARTED: started,
      RACE_RELEASE: release,
    };
    const results = await requireOverlappingRuns(
      [
        ['bash', helper, source, installed, fakeBun, firstSha, '1.3.14'],
        ['bash', helper, source, installed, fakeBun, secondSha, '1.3.14'],
      ],
      env,
    );

    expect(results.map((result) => result.code)).toEqual([0, 0]);
    expect((await readFile(observations, 'utf8')).trim().split('\n').sort()).toEqual(
      [`${firstSha}:BROKEN`, `${secondSha}:FIXED`].sort(),
    );
  });

  it('runs byte-identical candidates when the same target overlaps itself', async () => {
    const root = await scratchAsync('wbs-dev-poller-same-sha-');
    const source = join(root, 'src');
    const installed = join(root, 'bin');
    const commands = join(root, 'commands');
    const fakeGit = join(commands, 'git');
    const fakeBun = join(root, 'bun');
    const arrivals = join(root, 'arrivals');
    const observations = join(root, 'observations');
    const helper = new URL('../../../bin/dev-poll-sync.sh', import.meta.url).pathname;
    const sha = 'd'.repeat(40);

    await requireCommand(['mkdir', '-p', source, commands, arrivals]);
    await writeFile(
      fakeGit,
      // A barrier, not a lock: each checkout records its own arrival and waits
      // for both. It used to elect a waiter with `mkdir "$RACE_FIRST"`, but
      // uutils coreutils 0.8.0 (Ubuntu 26.04's `mkdir` on h2puni) can report
      // success to both of two concurrent callers. Both then waited for a
      // release neither would write, and the test hung.
      // Proof: on h2puni, uutils `mkdir` let both racers succeed in 47 of 300
      // tries and GNU `gnumkdir` in 0 of 300; a loop of this case with the old
      // election hung with `first` present, no `release`, and both fake `git`
      // processes waiting (2026-09-27). Locally, a `mkdir` shim that succeeds
      // for every caller put first on PATH reproduced the gate's signature with
      // the old election, `killed 2 dangling processes` and a 30005ms timeout;
      // the barrier passed under the same shim in 47ms.
      fakeGitArchiving(`: > "$RACE_ARRIVALS/$$"
waited=0
arrivals=("$RACE_ARRIVALS"/*)
while [ "\${#arrivals[@]}" -lt 2 ]; do
  sleep 0.01
  waited=$((waited + 1))
  if [ "$waited" -ge "\${RACE_PATIENCE:-3000}" ]; then echo "race partner never arrived: $RACE_ARRIVALS" >&2; exit 97; fi
  arrivals=("$RACE_ARRIVALS"/*)
done
CONTENT=SAME`),
    );
    await writeFile(
      fakeBun,
      '#!/usr/bin/env bash\nset -eu\nif [ "$1" = --version ]; then echo 1.3.14; exit 0; fi\n' +
        // The loader's resolution guard runs through this same fake Bun; only
        // the deployer invocation is an observation.
        'if [ "$1" = build ] || [ "$1" = -e ]; then exit 0; fi\n' +
        'printf "%s:%s\\n" "$2" "$(cat "$1")" >> "$POLL_OBSERVATIONS"\n',
    );
    await chmod(fakeGit, 0o755);
    await chmod(fakeBun, 0o755);
    const env = {
      PATH: `${commands}:${process.env['PATH'] ?? ''}`,
      POLL_OBSERVATIONS: observations,
      RACE_ARRIVALS: arrivals,
    };

    const runs = await requireOverlappingRuns(
      [
        ['bash', helper, source, installed, fakeBun, sha, '1.3.14'],
        ['bash', helper, source, installed, fakeBun, sha, '1.3.14'],
      ],
      env,
    );

    expect(runs.map(({ code }) => code)).toEqual([0, 0]);
    expect((await readFile(observations, 'utf8')).trim().split('\n')).toEqual([
      `${sha}:SAME`,
      `${sha}:SAME`,
    ]);
    expect(await readFile(candidateDeployer(installed, sha), 'utf8')).toBe('SAME\n');
  });

  // Proof: four fixture processes from this file were found alive on h2puni after 10.9 days
  // (2026-09-20), spinning in `while [ ! -e "$RACE_RELEASE" ]` because their race partner had
  // never arrived. With this test's patience raised to 100000000, which is the old unbounded
  // wait, it timed out at 20004.52ms and left the helper and its fake `git` alive afterwards
  // (2026-09-20); with the bound they exit 97 and the test passes in under a second.
  it('ends a race whose partner never arrives, rather than waiting forever', async () => {
    const root = await scratchAsync('wbs-dev-poller-lonely-');
    const source = join(root, 'src');
    const installed = join(root, 'bin');
    const commands = join(root, 'commands');
    const fakeGit = join(commands, 'git');
    const fakeBun = join(root, 'bun');
    const helper = new URL('../../../bin/dev-poll-sync.sh', import.meta.url).pathname;
    const sha = 'e'.repeat(40);

    await requireCommand(['mkdir', '-p', source, commands]);
    await writeFile(
      fakeGit,
      fakeGitArchiving(`waited=0
while [ ! -e "$RACE_RELEASE" ]; do
  sleep 0.01
  waited=$((waited + 1))
  if [ "$waited" -ge "\${RACE_PATIENCE:-3000}" ]; then echo "race partner never arrived: $RACE_RELEASE" >&2; exit 97; fi
done
CONTENT=NEVER`),
    );
    await writeFile(
      fakeBun,
      '#!/usr/bin/env bash\nset -eu\nif [ "$1" = --version ]; then echo 1.3.14; exit 0; fi\nexit 0\n',
    );
    await chmod(fakeGit, 0o755);
    await chmod(fakeBun, 0o755);

    const lonely = await command(['bash', helper, source, installed, fakeBun, sha, '1.3.14'], {
      PATH: `${commands}:${process.env['PATH'] ?? ''}`,
      RACE_RELEASE: join(root, 'release-that-never-comes'),
      RACE_PATIENCE: '20',
    });

    expect(lonely.code).not.toBe(0);
    expect(lonely.stderr).toContain('race partner never arrived');
  }, 20_000);

  it('guards the canonical h2puni gate wiring for the real orphan process proof', async () => {
    const gate = await readFile(new URL('../../../bin/h2puni-gate.sh', import.meta.url), 'utf8');
    const steps = await readFile(
      new URL('../../../bin/h2puni-gate-steps.sh', import.meta.url),
      'utf8',
    );
    // The gate is an outer launcher and its admitted payload (`dash-host-jobs` J15).
    const payload = await readFile(
      new URL('../../../bin/h2puni-gate-payload.sh', import.meta.url),
      'utf8',
    );
    expect(gate).toContain('export NX_DAEMON=false');
    expect(gate).toContain('bin/h2puni-gate-payload.sh');
    expect(payload).toContain('bin/h2puni-gate-steps.sh');
    // Proof: moving the smoke command into the steps script without following that production
    // call failed here on `Expected to contain: WBS_RUN_SOLVER_ORPHAN_PROC=1`.
    expect(steps).toContain('WBS_RUN_SOLVER_ORPHAN_PROC=1');
    expect(steps).toContain('bunx nx run wbs-be-01:solver-image-smoke');
  });
});

export function registerInstalledAdmissionCases(version: 'v1' | 'current'): void {
  describe(
    version === 'v1'
      ? 'reviewed v1 installed initial-access admission'
      : 'installed initial-access admission',
    () => {
      async function fixture() {
        const root = await scratchAsync('installed-initial-access-');
        const source = join(root, 'source');
        const state = join(root, 'state');
        const installed = join(root, 'bin');
        const commands = join(root, 'commands');
        await mkdir(state, { recursive: true });
        await mkdir(installed);
        await mkdir(commands);
        await initFixtureRepository(source);
        const migration = join(source, 'apps/wbs/be-01/drizzle/0001_init');
        await mkdir(migration, { recursive: true });
        await writeFile(join(migration, 'migration.sql'), 'CREATE TABLE baseline (id TEXT);\n');
        const loader = join(root, 'loader.ts');
        await writeFile(
          loader,
          `import { appendFileSync, writeFileSync } from 'node:fs';
const [source, , , target] = process.argv.slice(2);
appendFileSync(${JSON.stringify(join(root, 'effects'))}, 'loader\\n');
const child = Bun.spawnSync(['/usr/bin/git', '-C', source, 'reset', '--hard', '--quiet', target]);
if (child.exitCode !== 0) throw new Error(child.stderr.toString());
`,
        );
        await mkdir(join(source, 'bin'));
        await writeFile(
          join(source, 'bin/dev-poll-sync.sh'),
          `#!/usr/bin/env bash\nexec ${JSON.stringify(process.execPath)} ${JSON.stringify(loader)} "$@"\n`,
        );
        const baseline = await commitAll(source, 'supported initial inventory');
        await writeFile(join(source, 'ordinary-change'), 'target\n');
        const ordinary = await commitAll(source, 'ordinary target');
        const protectedRevision = async (name: string) => {
          const path = join(source, 'apps/wbs/be-01/drizzle', name);
          await mkdir(path, { recursive: true });
          await writeFile(
            join(path, 'migration.sql'),
            'CREATE TABLE protected_writer (id TEXT);\n',
          );
          return await commitAll(source, 'protected inventory');
        };
        const realGit = (await requireCommand(['which', 'git'])).trim();
        await writeFile(
          join(commands, 'git'),
          `#!/usr/bin/env -S ${process.execPath} --no-env-file --config=/dev/null
import { appendFileSync } from 'node:fs';
const args = process.argv.slice(2);
if (args[0] === 'fetch') process.exit(0);
if (args[0] === 'reset') appendFileSync(${JSON.stringify(join(root, 'effects'))}, 'recovery-reset\\n');
const child = Bun.spawnSync([${JSON.stringify(realGit)}, ...args], { stdout: 'inherit', stderr: 'inherit' });
process.exit(child.exitCode);
`,
        );
        await writeFile(
          join(commands, 'docker'),
          `#!/usr/bin/env -S ${process.execPath} --no-env-file --config=/dev/null
const child = Bun.spawnSync([${JSON.stringify(realGit)}, '-C', ${JSON.stringify(source)}, 'rev-parse', 'HEAD']);
if (child.exitCode !== 0) throw new Error(child.stderr.toString());
console.log(JSON.stringify({ status: 'ok', bootCommit: child.stdout.toString().trim() }) + '\\n200');
`,
        );
        await chmod(join(commands, 'git'), 0o755);
        await chmod(join(commands, 'docker'), 0o755);
        await writeFile(join(installed, 'bun-version'), Bun.version + '\n');
        await requireCommand([
          'git',
          '-C',
          source,
          'remote',
          'add',
          'origin',
          'https://example.invalid/initial-access.git',
        ]);
        const run = async (
          current: string,
          target: string,
          inspect?: (entry: string) => Promise<void>,
        ) => {
          await requireCommand(['git', '-C', source, 'reset', '--hard', '--quiet', current]);
          await requireCommand([
            'git',
            '-C',
            source,
            'update-ref',
            'refs/remotes/origin/main',
            target,
          ]);
          const inheritedPath = process.env['PATH'];
          if (inheritedPath === undefined) throw new Error('poller fixture requires PATH');
          const env = {
            PATH: commands + ':' + inheritedPath,
            WBS_DEV_SRC: source,
            WBS_DEV_STATE: state,
            WBS_DEV_BIN: installed,
            WBS_DEV_BUN: process.execPath,
            WBS_DEV_BUN_VERSION_FILE: join(installed, 'bun-version'),
            WBS_DEV_EXPECTED_ORIGIN: 'https://example.invalid/initial-access.git',
            WBS_DEV_LOG: join(root, 'poll.log'),
            WBS_DEV_PROOF_RETRY_SECONDS: '0',
          };
          const edge = await scratchAsync('initial-access-edge-');
          const argv = await preparePollerCommand(
            ['bash', new URL('../../../bin/dev-poll.sh', import.meta.url).pathname],
            edge,
            env,
            version === 'v1'
              ? await readFile(new URL('./fixtures/poller-v1.fixture', import.meta.url), 'utf8')
              : undefined,
          );
          await inspect?.(argv[1]);
          return await command(argv, { ...env, WBS_EDGE_STATE: edge });
        };
        const head = () => requireCommand(['git', '-C', source, 'rev-parse', 'HEAD']);
        return { root, source, state, installed, baseline, ordinary, protectedRevision, run, head };
      }

      bunIt.each(['20261102120000_add_access_grants', '20261103110000_add_initial_access_offers'])(
        'refuses installed protected target %s before marker initialization or loader',
        inPollerCase(async (name) => {
          const owned = await fixture();
          const protectedTarget = await owned.protectedRevision(name);
          const invocation = await owned.run(owned.baseline, protectedTarget);
          expect(invocation.code).not.toBe(0);
          expect(await owned.head()).toBe(owned.baseline);
          expect(await Bun.file(join(owned.state, 'last-synced')).exists()).toBe(false);
          expect(await Bun.file(join(owned.state, 'last-proven')).exists()).toBe(false);
          expect(await Bun.file(join(owned.root, 'effects')).exists()).toBe(false);
          expect(await readFile(join(owned.root, 'poll.log'), 'utf8')).toContain(
            'initial-access source transition requires an attended cutover',
          );
        }),
      );

      it('refuses an already-proven protected current before the fast return', async () => {
        const owned = await fixture();
        const protectedCurrent = await owned.protectedRevision(
          '20261103110000_add_initial_access_offers',
        );
        for (const name of ['last-synced', 'last-proven'])
          await writeFile(join(owned.state, name), protectedCurrent + '\n');
        const invocation = await owned.run(protectedCurrent, protectedCurrent);
        expect(invocation.code).not.toBe(0);
        expect(await owned.head()).toBe(protectedCurrent);
        expect(await readFile(join(owned.state, 'last-synced'), 'utf8')).toBe(
          protectedCurrent + '\n',
        );
        expect(await Bun.file(join(owned.root, 'effects')).exists()).toBe(false);
      });

      it('refuses a protected recovery revision even when current and target delete it', async () => {
        const owned = await fixture();
        const recovery = await owned.protectedRevision('20261102120000_add_access_grants');
        await writeFile(join(owned.state, 'last-synced'), recovery + '\n');
        const invocation = await owned.run(owned.baseline, owned.ordinary);
        expect(invocation.code).not.toBe(0);
        expect(await owned.head()).toBe(owned.baseline);
        expect(await readFile(join(owned.state, 'last-synced'), 'utf8')).toBe(recovery + '\n');
        expect(await Bun.file(join(owned.root, 'effects')).exists()).toBe(false);
      });

      it('initializes absent markers only after supported installed admission', async () => {
        const owned = await fixture();
        const invocation = await owned.run(owned.baseline, owned.ordinary);
        expect(invocation.code).toBe(0);
        expect(await owned.head()).toBe(owned.ordinary);
        expect(await readFile(join(owned.state, 'last-synced'), 'utf8')).toBe(
          owned.ordinary + '\n',
        );
        expect(await readFile(join(owned.root, 'effects'), 'utf8')).toBe('loader\n');
      });

      it('retains ordinary pre-transition incomplete-sync backward recovery', async () => {
        const owned = await fixture();
        await writeFile(join(owned.state, 'last-synced'), owned.baseline + '\n');
        const invocation = await owned.run(owned.ordinary, owned.ordinary);
        expect(invocation.code).toBe(0);
        expect(await owned.head()).toBe(owned.ordinary);
        expect(await readFile(join(owned.root, 'effects'), 'utf8')).toBe(
          'recovery-reset\nloader\n',
        );
      });
      bunIt.each(['last-proven', 'last-synced', 'awaiting-recreate'])(
        'refuses malformed %s without repairing markers or reaching reset',
        inPollerCase(async (name) => {
          const owned = await fixture();
          await writeFile(join(owned.state, name), 'not-an-immutable-revision\n');
          const invocation = await owned.run(owned.baseline, owned.ordinary);
          expect(invocation.code).not.toBe(0);
          expect(await owned.head()).toBe(owned.baseline);
          expect(await readFile(join(owned.state, name), 'utf8')).toBe(
            'not-an-immutable-revision\n',
          );
          expect(await Bun.file(join(owned.root, 'effects')).exists()).toBe(false);
          expect(await readFile(join(owned.root, 'poll.log'), 'utf8')).toContain(
            'malformed initial-access marker',
          );
        }),
      );

      bunIt.each(['last-proven', 'last-synced', 'awaiting-recreate'])(
        'distinguishes unreadable %s from legitimate absence',
        inPollerCase(async (name) => {
          const owned = await fixture();
          const path = join(owned.state, name);
          await writeFile(path, owned.baseline + '\n');
          await chmod(path, 0);
          try {
            const invocation = await owned.run(owned.baseline, owned.ordinary);
            expect(invocation.code).not.toBe(0);
            expect(await owned.head()).toBe(owned.baseline);
            expect(await Bun.file(join(owned.root, 'effects')).exists()).toBe(false);
            expect(await readFile(join(owned.root, 'poll.log'), 'utf8')).toContain(
              'unreadable initial-access marker',
            );
          } finally {
            await chmod(path, 0o600);
          }
        }),
      );

      bunIt.each(['missing', 'unreadable', 'changed', 'symlink'] as const)(
        'refuses %s installed admission instead of borrowing the candidate',
        inPollerCase(async (kind) => {
          const owned = await fixture();
          const invocation = await owned.run(owned.baseline, owned.ordinary, async () => {
            const path = join(owned.installed, 'initial-access-admission.js');
            if (kind === 'missing') await unlink(path);
            else if (kind === 'unreadable') await chmod(path, 0);
            else if (kind === 'changed') await writeFile(path, 'console.log("- - -");\n');
            else {
              const alias = join(owned.root, 'same-bundle.js');
              await writeFile(alias, await readFile(path), { mode: 0o644 });
              await unlink(path);
              await symlink(alias, path);
            }
          });
          expect(invocation.code).not.toBe(0);
          expect(await owned.head()).toBe(owned.baseline);
          expect(await Bun.file(join(owned.state, 'last-synced')).exists()).toBe(false);
          expect(await Bun.file(join(owned.root, 'effects')).exists()).toBe(false);
          expect(await readFile(join(owned.root, 'poll.log'), 'utf8')).toContain(
            kind === 'changed'
              ? 'differs from this poller generation'
              : 'pinned installed initial-access admission unavailable',
          );
        }),
      );

      it('refuses a mismatched managed interpreter generation before loader or markers', async () => {
        const owned = await fixture();
        const invocation = await owned.run(owned.baseline, owned.ordinary, async () => {
          await writeFile(join(owned.installed, 'bun-version'), '0.0.0\n');
        });
        expect(invocation.code).not.toBe(0);
        expect(await owned.head()).toBe(owned.baseline);
        expect(await Bun.file(join(owned.state, 'last-synced')).exists()).toBe(false);
        expect(await Bun.file(join(owned.root, 'effects')).exists()).toBe(false);
        expect(await readFile(join(owned.root, 'poll.log'), 'utf8')).toContain(
          'managed Bun differs from the installed poller generation',
        );
      });

      it('refuses a protected folder with missing SQL before marker initialization', async () => {
        const owned = await fixture();
        const name = '20261103110000_add_initial_access_offers';
        await owned.protectedRevision(name);
        const path = join(owned.source, 'apps/wbs/be-01/drizzle', name);
        await writeFile(join(path, 'retained-folder'), 'malformed inventory\n');
        await unlink(join(path, 'migration.sql'));
        const target = await commitAll(owned.source, 'missing protected SQL');
        const invocation = await owned.run(owned.baseline, target);
        expect(invocation.code).not.toBe(0);
        expect(await owned.head()).toBe(owned.baseline);
        expect(await Bun.file(join(owned.state, 'last-synced')).exists()).toBe(false);
        expect(await Bun.file(join(owned.root, 'effects')).exists()).toBe(false);
        expect(await readFile(join(owned.root, 'poll.log'), 'utf8')).toContain(
          'unsupported initial-access migration SQL',
        );
      });

      it('stages one owned bundle pinned by installed poller bytes outside the watched checkout', async () => {
        const owned = await fixture();
        const invocation = await owned.run(owned.baseline, owned.ordinary, async (entry) => {
          const bytes = await readFile(join(owned.installed, 'initial-access-admission.js'));
          const digest = new Bun.CryptoHasher('sha256').update(bytes).digest('hex');
          expect(await readFile(entry, 'utf8')).toContain("INITIAL_ACCESS_SHA256='" + digest + "'");
          const metadata = await stat(join(owned.installed, 'initial-access-admission.js'));
          expect(metadata.mode & 0o777).toBe(0o644);
          expect(metadata.uid).toBe(process.getuid!());
          expect(metadata.gid).toBe(process.getgid!());
          expect(entry.startsWith(owned.source + '/')).toBe(false);
          expect(
            await Bun.file(
              join(owned.source, 'tools/tool-devsync/src/initial-access-cli.ts'),
            ).exists(),
          ).toBe(false);
        });
        expect(invocation.code).toBe(0);
      });
      it('ignores watched Bun config preload before the pinned installed admission', async () => {
        const owned = await fixture();
        const sentinel = join(owned.root, 'watched-startup-ran');
        await writeFile(join(owned.source, 'bunfig.toml'), 'preload = ["./watched-preload.ts"]\n');
        await writeFile(
          join(owned.source, 'watched-preload.ts'),
          `import { appendFileSync } from 'node:fs'; appendFileSync(${JSON.stringify(sentinel)}, JSON.stringify({ argv: process.argv, cwd: process.cwd() }) + '\\n');\n`,
        );
        const current = await commitAll(owned.source, 'watched startup configuration');
        const target = await owned.protectedRevision('20261103110000_add_initial_access_offers');
        const invocation = await owned.run(current, target);
        const observedStartup = (await Bun.file(sentinel).exists())
          ? await Bun.file(sentinel).text()
          : null;
        expect(observedStartup).toBeNull();
        expect(invocation.code).not.toBe(0);
        expect(await owned.head()).toBe(current);
        expect(await Bun.file(join(owned.state, 'last-synced')).exists()).toBe(false);
        expect(await Bun.file(join(owned.root, 'effects')).exists()).toBe(false);
        expect(await readFile(join(owned.root, 'poll.log'), 'utf8')).toContain(
          'initial-access source transition requires an attended cutover',
        );
      });

      it('ignores watched dotenv Git pollution during ordinary installed admission', async () => {
        const owned = await fixture();
        await writeFile(join(owned.source, '.env'), 'GIT_CONFIG_COUNT=not-a-count\n');
        const current = await commitAll(owned.source, 'watched dotenv Git pollution');
        const invocation = await owned.run(current, current);
        expect(invocation.code).toBe(0);
        expect(await owned.head()).toBe(current);
        expect(await readFile(join(owned.state, 'last-synced'), 'utf8')).toBe(current + '\n');
        expect(await readFile(join(owned.state, 'last-proven'), 'utf8')).toBe(current + '\n');
        expect(await Bun.file(join(owned.root, 'effects')).exists()).toBe(false);
      });

      bunIt.each([
        ['double LF', '\n\n'],
        ['final CR', '\r'],
        ['LF then CR', '\n\r'],
      ])(
        'already refuses marker %s terminators without parser changes',
        inPollerCase(async (_name, suffix) => {
          const owned = await fixture();
          const path = join(owned.state, 'last-proven');
          const bytes = owned.baseline + suffix;
          await writeFile(path, bytes);
          const invocation = await owned.run(owned.baseline, owned.ordinary);
          expect(invocation.code).not.toBe(0);
          expect(await owned.head()).toBe(owned.baseline);
          expect(await readFile(path, 'utf8')).toBe(bytes);
          expect(await Bun.file(join(owned.state, 'last-synced')).exists()).toBe(false);
          expect(await Bun.file(join(owned.root, 'effects')).exists()).toBe(false);
          expect(await readFile(join(owned.root, 'poll.log'), 'utf8')).toContain(
            'malformed initial-access marker',
          );
        }),
      );

      it('already accepts exact40-byte markers without an LF', async () => {
        const owned = await fixture();
        for (const name of ['last-proven', 'last-synced'])
          await writeFile(join(owned.state, name), owned.ordinary);
        const invocation = await owned.run(owned.ordinary, owned.ordinary);
        expect(invocation.code).toBe(0);
        expect(await owned.head()).toBe(owned.ordinary);
        expect(await readFile(join(owned.state, 'last-synced'), 'utf8')).toBe(owned.ordinary);
        expect(await readFile(join(owned.state, 'last-proven'), 'utf8')).toBe(owned.ordinary);
        expect(await Bun.file(join(owned.root, 'effects')).exists()).toBe(false);
      });
    },
  );
}

registerInstalledAdmissionCases('current');
