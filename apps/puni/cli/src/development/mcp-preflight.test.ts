import { chmod, mkdir, mkdtemp, rm, symlink, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { afterEach, expect, it } from 'bun:test';

import { main } from '../entrypoint';

const roots: string[] = [];
const environment = [
  'PORT=3300',
  'MCP_AUTH_MODE=standalone',
  'WBS_API_URL=http://localhost:3100',
  'MCP_PUBLIC_URL=https://wbs.test/mcp',
  'MCP_SIGNING_KEY_CURRENT=fixture-signing',
  'MCP_STORE_KEY_CURRENT=fixture-store',
  'MCP_STORE_PATH=/data/mcp-session.sqlite',
  'MCP_ACCESS_TOKEN_TTL=3600',
  'MCP_TRUSTED_PROXY_HOPS=1',
].join('\n');

afterEach(async () => {
  for (const root of roots.splice(0)) await rm(root, { recursive: true, force: true });
});

async function fixture(contents = environment) {
  const directory = await mkdtemp(join(tmpdir(), 'puni MCP preflight '));
  roots.push(directory);
  const env = join(directory, 'MCP environment');
  const state = join(directory, 'exposure marker');
  await writeFile(env, contents, { mode: 0o600 });
  return { directory, env, state };
}

async function invoke(
  namespace: string,
  paths: Awaited<ReturnType<typeof fixture>>,
  environmentPath = 'MCP environment',
) {
  const stdout: string[] = [];
  const stderr: string[] = [];
  const completion = await main(
    [
      namespace,
      'dev-preflight',
      'mcp',
      '--environment',
      environmentPath,
      '--exposure-state',
      'exposure marker',
    ],
    {
      installation: {
        directory: '/absent PUNI installation',
        entrypoint: '/absent PUNI installation/puni.mjs',
      },
      lookup: { directory: '/absent lookup', path: '/absent tools' },
      callerDirectory: paths.directory,
      runtime: process.execPath,
      temporaryDirectory: tmpdir(),
      environment: {},
      stdout: (chunk) => stdout.push(Buffer.from(chunk).toString()),
      stderr: (chunk) => stderr.push(Buffer.from(chunk).toString()),
    },
  );
  return { completion, stdout: stdout.join(''), stderr: stderr.join('') };
}

for (const namespace of ['dash', 'd']) {
  it(`${namespace} reports the real optional MCP exposure marker`, async () => {
    const paths = await fixture();
    expect(await invoke(namespace, paths)).toEqual({
      completion: { kind: 'drain', status: 0 },
      stdout: '0\n',
      stderr: '',
    });
    await writeFile(paths.state, 'enabled\n\n');
    expect(await invoke(namespace, paths)).toEqual({
      completion: { kind: 'drain', status: 0 },
      stdout: '1\n',
      stderr: '',
    });
  });
}

for (const fault of [
  'missing environment',
  'mode 600',
  'unreadable MCP environment',
  'unreadable MCP exposure state',
  'malformed MCP exposure state',
] as const) {
  it(`refuses ${fault} before printing an exposure verdict`, async () => {
    const paths = await fixture();
    switch (fault) {
      case 'missing environment':
        await rm(paths.env);
        break;
      case 'mode 600':
        await chmod(paths.env, 0o644);
        break;
      case 'unreadable MCP environment': {
        const target = join(paths.directory, 'linked environment');
        await writeFile(target, environment, { mode: 0o600 });
        await rm(paths.env);
        await symlink(target, paths.env);
        break;
      }
      case 'unreadable MCP exposure state':
        await mkdir(paths.state);
        break;
      case 'malformed MCP exposure state':
        await writeFile(paths.state, 'enabled\r\n');
        break;
    }
    const checked = await invoke('dash', paths);
    expect(checked.completion).toEqual({ kind: 'drain', status: 1 });
    expect(checked.stdout).toBe('');
    expect(checked.stderr).toContain(
      fault === 'missing environment' ? 'missing MCP environment' : fault,
    );
  });
}

it.each([
  ['MCP_TRUSTED_PROXY_HOPS=1', '', 'exactly one non-empty MCP_TRUSTED_PROXY_HOPS'],
  ['PORT=3300', 'PORT=3300\n export PORT = 3301', 'exactly one non-empty PORT'],
  ['MCP_AUTH_MODE=standalone', 'MCP_AUTH_MODE=', 'exactly one non-empty MCP_AUTH_MODE'],
  [
    'MCP_AUTH_MODE=standalone',
    'export MCP_AUTH_MODE=standalone',
    'exactly one non-empty MCP_AUTH_MODE',
  ],
  [
    'MCP_STORE_PATH=/data/mcp-session.sqlite',
    'MCP_STORE_PATH=./session.sqlite',
    'MCP_STORE_PATH must appear exactly once',
  ],
])('refuses an invalid %s deployment assignment', async (original, replacement, diagnostic) => {
  const paths = await fixture(environment.replace(original, replacement));
  const checked = await invoke('d', paths);
  expect(checked.completion).toEqual({ kind: 'drain', status: 1 });
  expect(checked.stdout).toBe('');
  expect(checked.stderr).toContain(diagnostic);
  expect(checked.stderr).not.toContain('fixture-signing');
});

it('refuses a device in place of the MCP exposure marker', async () => {
  const paths = await fixture();
  await symlink('/dev/null', paths.state);
  const checked = await invoke('d', paths);
  expect(checked.completion).toEqual({ kind: 'drain', status: 1 });
  expect(checked.stdout).toBe('');
  expect(checked.stderr).toContain('unreadable MCP exposure state');
});

it('refuses an unreadable MCP exposure marker without treating it as absent', async () => {
  const paths = await fixture();
  await writeFile(paths.state, 'enabled\n', { mode: 0o600 });
  await chmod(paths.state, 0o000);
  const checked = await invoke('d', paths);
  expect(checked.completion).toEqual({ kind: 'drain', status: 1 });
  expect(checked.stdout).toBe('');
  expect(checked.stderr).toContain('unreadable MCP exposure state');
});

it('refuses an MCP exposure FIFO with no producer without blocking', async () => {
  const paths = await fixture();
  const mkfifo = Bun.which('mkfifo');
  if (mkfifo === null) throw new Error('MCP FIFO proof requires mkfifo');
  const created = Bun.spawnSync([mkfifo, paths.state], { stdout: 'pipe', stderr: 'pipe' });
  expect(created.exitCode, created.stderr.toString()).toBe(0);
  const entry = new URL('../entrypoint.ts', import.meta.url).pathname;
  const owned = Bun.spawnSync(
    [
      process.execPath,
      '--no-env-file',
      '--config=/dev/null',
      entry,
      'd',
      'dev-preflight',
      'mcp',
      '--environment',
      paths.env,
      '--exposure-state',
      paths.state,
    ],
    { cwd: paths.directory, stdin: 'ignore', stdout: 'pipe', stderr: 'pipe', timeout: 3000 },
  );
  expect(owned.exitCode, owned.stderr.toString()).toBe(1);
  expect(owned.stdout.toString()).toBe('');
  expect(owned.stderr.toString()).toContain('unreadable MCP exposure state');
});

it.each(['relative', 'absolute'])(
  'keeps the %s path through a symlink and parent operation',
  async (style) => {
    const paths = await fixture();
    const other = join(paths.directory, 'other');
    await mkdir(join(other, 'child'), { recursive: true });
    await writeFile(join(other, 'MCP environment'), 'PORT=3300', { mode: 0o600 });
    await symlink(join(other, 'child'), join(paths.directory, 'pivot'));
    const operand = 'pivot/../MCP environment';
    const checked = await invoke(
      'dash',
      paths,
      style === 'relative' ? operand : paths.directory + '/' + operand,
    );
    expect(checked.completion).toEqual({ kind: 'drain', status: 1 });
    expect(checked.stdout).toBe('');
    expect(checked.stderr).toContain('exactly one non-empty MCP_AUTH_MODE');
  },
);

it('refuses a dangling MCP exposure symlink as unreadable', async () => {
  const paths = await fixture();
  await symlink(join(paths.directory, 'missing exposure target'), paths.state);
  const checked = await invoke('d', paths);
  expect(checked.completion).toEqual({ kind: 'drain', status: 1 });
  expect(checked.stdout).toBe('');
  expect(checked.stderr).toContain('unreadable MCP exposure state');
});

it('refuses special permission bits even when normal permissions are 600', async () => {
  const paths = await fixture();
  await chmod(paths.env, 0o1600);
  const checked = await invoke('d', paths);
  expect(checked.completion).toEqual({ kind: 'drain', status: 1 });
  expect(checked.stdout).toBe('');
  expect(checked.stderr).toContain('mode 600');
});
