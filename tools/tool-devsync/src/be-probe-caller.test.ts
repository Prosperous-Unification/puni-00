import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';

import { afterEach, expect, it } from 'bun:test';

const workspace = resolve(import.meta.dir, '../../..');
const roots: string[] = [];
afterEach(() => {
  for (const root of roots.splice(0)) rmSync(root, { recursive: true });
});

function createFixture(continueDeployment = false, exposure = '0') {
  const root = mkdtempSync(join(tmpdir(), 'backend deployment caller '));
  roots.push(root);
  const tools = join(root, 'controlled tools');
  mkdirSync(tools);
  symlinkSync(process.execPath, join(tools, 'bun'));
  const gitCalls = join(root, 'git-calls');
  const sshCalls = join(root, 'ssh-calls');
  const prelude = '#!' + process.execPath + '\nimport{appendFileSync}from"node:fs";';
  writeFileSync(
    join(tools, 'git'),
    prelude +
      'const args=process.argv.slice(2);appendFileSync(' +
      JSON.stringify(gitCalls) +
      ',JSON.stringify(args)+"\\n");if(args[0]==="rev-parse")process.stdout.write(args.includes("--abbrev-ref")?"main\\n":"1111111111111111111111111111111111111111\\n");else if(args[0]==="branch")process.stdout.write("origin/main\\n");else if(args[0]!=="diff"&&args[0]!=="ls-files")throw new Error("Unexpected controlled Git operation");\n',
    { mode: 0o700 },
  );
  writeFileSync(
    join(tools, 'ssh'),
    prelude +
      'appendFileSync(' +
      JSON.stringify(sshCalls) +
      ',"controlled SSH reached\\n");' +
      (continueDeployment
        ? 'const{readFileSync}=await import("node:fs");if(readFileSync(' +
          JSON.stringify(sshCalls) +
          ',"utf8").trim().split("\\n").length===1)process.stdout.write(' +
          JSON.stringify(exposure + '\n') +
          ');'
        : 'process.exit(75);') +
      '\n',
    { mode: 0o700 },
  );
  writeFileSync(
    join(tools, 'curl'),
    '#!' +
      process.execPath +
      '\nconst url=process.argv.at(-1);if(url==="https://dev.wbs.bulletpoints.club/")process.stdout.write("200");else if(url==="https://dev.wbs.bulletpoints.club/api/health"||url==="https://dev.wbs.bulletpoints.club/ws")process.stdout.write("404");else throw new Error("Unexpected controlled curl endpoint");\n',
    { mode: 0o700 },
  );
  return { root, tools, gitCalls, sshCalls };
}

function deploy(
  fixture: ReturnType<typeof createFixture>,
  selection?: string,
  supplied: Readonly<Record<string, string>> = {},
) {
  const environment: Record<string, string> = {
    ...supplied,
    PATH: fixture.tools + ':/usr/bin:/bin',
  };
  if (selection !== undefined) environment['PUNI_EXECUTABLE'] = selection;
  const bash = Bun.which('bash');
  if (bash === null)
    throw new Error('The legacy deployment caller control requires Bash until its port completes');
  return Bun.spawnSync([bash, join(workspace, 'bin/dev-deploy.sh')], {
    cwd: fixture.root,
    env: environment,
    stdin: 'ignore',
    stdout: 'pipe',
    stderr: 'pipe',
    timeout: 10000,
    killSignal: 'SIGKILL',
    maxBuffer: 1024 * 1024,
  });
}

for (const selection of [undefined, 'relative-puni.mjs', '/absent reviewed PUNI/main.mjs']) {
  it(
    'manual deployment refuses PUNI selection ' + String(selection) + ' before deployment effects',
    () => {
      const fixture = createFixture();
      const child = deploy(fixture, selection);
      expect(child.signalCode, child.stderr.toString()).toBeUndefined();
      expect(child.exitedDueToTimeout).toBe(false);
      expect(existsSync(fixture.sshCalls)).toBe(false);
      expect(existsSync(fixture.gitCalls)).toBe(false);
      expect(child.exitCode).toBe(1);
      expect(child.stderr.toString()).toContain('backend probe caller:');
    },
  );
}

it('manual deployment enters its controlled existing path only after silent selected PUNI grammar preflight', () => {
  const fixture = createFixture();
  const selected = join(fixture.root, 'reviewed PUNI.mjs');
  const captured = join(fixture.root, 'preflight.jsonl');
  writeFileSync(
    selected,
    'import{appendFileSync}from"node:fs";export function main(args,context){if(process.env.NODE_OPTIONS!==undefined)throw new Error("startup option reached selected PUNI");appendFileSync(' +
      JSON.stringify(captured) +
      ',JSON.stringify(args)+"\\n");context.stdout("suppressed help bytes");return {kind:"drain",status:0}}\n',
  );
  const child = deploy(fixture, selected, { NODE_OPTIONS: '--no-warnings' });
  expect(child.signalCode, child.stderr.toString()).toBeUndefined();
  expect(child.exitedDueToTimeout).toBe(false);
  expect(child.exitCode, child.stderr.toString()).toBe(75);
  expect(existsSync(captured)).toBe(true);
  expect(readInvocations(captured)).toEqual([
    ['dash', 'dev-probe', 'be', '--help'],
    ['dash', 'dev-probe', 'mcp', '--help'],
  ]);
  expect(child.stdout.toString()).not.toContain('suppressed help bytes');
  expect(existsSync(fixture.gitCalls)).toBe(true);
  expect(readFileSync(fixture.sshCalls, 'utf8')).toBe('controlled SSH reached\n');
});

for (const source of [
  'export const main=7;',
  'export function main(){return {kind:"wrong",status:0}}',
  'export function main(){return {kind:"drain",status:1}}',
]) {
  it(
    'manual deployment refuses unusable selected PUNI before deployment effects: ' + source,
    () => {
      const fixture = createFixture();
      const selected = join(fixture.root, 'unusable selected PUNI.mjs');
      writeFileSync(selected, source);
      const child = deploy(fixture, selected);
      expect(child.signalCode).toBeUndefined();
      expect(child.exitedDueToTimeout).toBe(false);
      expect(child.exitCode).toBe(1);
      expect(existsSync(fixture.gitCalls)).toBe(false);
      expect(existsSync(fixture.sshCalls)).toBe(false);
    },
  );
}

for (const healthStatus of [0, 1, 37]) {
  it(
    'manual deployment preserves selected backend health status ' +
      String(healthStatus) +
      ' through its final verdict',
    () => {
      const fixture = createFixture(true);
      const selected = join(fixture.root, 'selected PUNI.mjs'),
        captured = join(fixture.root, 'invocations.jsonl');
      writeFileSync(
        selected,
        'import{appendFileSync}from"node:fs";export function main(args){appendFileSync(' +
          JSON.stringify(captured) +
          ',JSON.stringify(args)+"\\n");return {kind:"drain",status:args.at(-1)==="--help"||args[2]==="mcp"?0:' +
          String(healthStatus) +
          '}}',
      );
      const child = deploy(fixture, selected);
      expect(child.signalCode, child.stderr.toString()).toBeUndefined();
      expect(child.exitedDueToTimeout).toBe(false);
      expect(child.exitCode, child.stderr.toString()).toBe(healthStatus === 0 ? 0 : 1);
      expect(
        readFileSync(captured, 'utf8')
          .trim()
          .split('\n')
          .map((line) => {
            const invocation: unknown = JSON.parse(line);
            return invocation;
          }),
      ).toEqual([
        ['dash', 'dev-probe', 'be', '--help'],
        ['dash', 'dev-probe', 'mcp', '--help'],
        ['dash', 'dev-probe', 'be', 'https://dev.wbs.bulletpoints.club'],
        ['dash', 'dev-probe', 'mcp', 'https://dev.wbs.bulletpoints.club', '--exposure', '0'],
      ]);
      expect(readFileSync(fixture.sshCalls, 'utf8').trim().split('\n')).toHaveLength(2);
      expect(child.stdout.toString() + child.stderr.toString()).toContain(
        healthStatus === 0 ? 'dev healthy at' : 'dev is NOT healthy at',
      );
    },
  );
}

it('refuses a selected PUNI lacking MCP health before Git and SSH', () => {
  const fixture = createFixture();
  const selected = join(fixture.root, 'stale selected PUNI.mjs');
  const captured = join(fixture.root, 'invocations.jsonl');
  writeFileSync(
    selected,
    'import{appendFileSync}from"node:fs";export function main(args){appendFileSync(' +
      JSON.stringify(captured) +
      ',JSON.stringify(args)+"\\n");return {kind:"drain",status:args[2]==="be"?0:1}}',
  );
  const child = deploy(fixture, selected);
  expect(child.signalCode).toBeUndefined();
  expect(child.exitedDueToTimeout).toBe(false);
  expect(child.exitCode, child.stderr.toString()).toBe(1);
  expect(existsSync(fixture.gitCalls)).toBe(false);
  expect(existsSync(fixture.sshCalls)).toBe(false);
  expect(readInvocations(captured)).toEqual([
    ['dash', 'dev-probe', 'be', '--help'],
    ['dash', 'dev-probe', 'mcp', '--help'],
  ]);
});

function readInvocations(path: string): unknown[] {
  return readFileSync(path, 'utf8')
    .trim()
    .split('\n')
    .map((line) => {
      const invocation: unknown = JSON.parse(line);
      return invocation;
    });
}

it.each([
  ['passes enabled exposure', '1', 0, 0],
  ['propagates MCP health failure', '1', 37, 1],
  ['refuses invalid exposure', 'invalid', 0, 1],
  ['refuses extra exposure line feed', '0\n', 0, 1],
  ['refuses NUL in exposure', '1\0', 0, 1],
] as const)('manual deployment %s', (_description, exposure, mcpStatus, expectedExit) => {
  const fixture = createFixture(true, exposure);
  const selected = join(fixture.root, 'reviewed PUNI.mjs');
  const captured = join(fixture.root, 'invocations.jsonl');
  writeFileSync(
    selected,
    'import{appendFileSync}from"node:fs";export function main(args){appendFileSync(' +
      JSON.stringify(captured) +
      ',JSON.stringify(args)+"\\n");return {kind:"drain",status:args[2]==="mcp"&&args.at(-1)!=="--help"?' +
      String(mcpStatus) +
      ':0}}',
  );
  const child = deploy(fixture, selected);
  expect(child.signalCode).toBeUndefined();
  expect(child.exitedDueToTimeout).toBe(false);
  expect(child.exitCode, child.stderr.toString()).toBe(expectedExit);
  const preparation = [
    ['dash', 'dev-probe', 'be', '--help'],
    ['dash', 'dev-probe', 'mcp', '--help'],
  ];
  if (exposure !== '1') {
    expect(readInvocations(captured)).toEqual(preparation);
    expect(readFileSync(fixture.sshCalls, 'utf8').trim().split('\n')).toHaveLength(1);
    expect(child.stderr.toString()).toContain('invalid MCP exposure');
  } else {
    expect(readInvocations(captured)).toEqual([
      ...preparation,
      ['dash', 'dev-probe', 'be', 'https://dev.wbs.bulletpoints.club'],
      ['dash', 'dev-probe', 'mcp', 'https://dev.wbs.bulletpoints.club', '--exposure', exposure],
    ]);
    expect(readFileSync(fixture.sshCalls, 'utf8').trim().split('\n')).toHaveLength(2);
    expect(child.stdout.toString() + child.stderr.toString()).toContain(
      expectedExit === 0 ? 'dev healthy at' : 'dev is NOT healthy at',
    );
  }
});

it.each([
  ['uses supplied MCP deadline', { MCP_PROBE_DEADLINE_SECONDS: '17' }, '17'],
  [
    'makes one MCP pass when requested',
    { MCP_PROBE_DEADLINE_SECONDS: '17', MCP_PROBE_ONCE: '1' },
    '0',
  ],
] as const)('manual deployment %s', (_description, environment, deadline) => {
  const fixture = createFixture(true, '1');
  const selected = join(fixture.root, 'reviewed PUNI.mjs');
  const captured = join(fixture.root, 'invocations.jsonl');
  writeFileSync(
    selected,
    'import{appendFileSync}from"node:fs";export function main(args){appendFileSync(' +
      JSON.stringify(captured) +
      ',JSON.stringify(args)+"\\n");return {kind:"drain",status:0}}',
  );
  const child = deploy(fixture, selected, environment);
  expect(child.signalCode).toBeUndefined();
  expect(child.exitedDueToTimeout).toBe(false);
  expect(child.exitCode, child.stderr.toString()).toBe(0);
  expect(readInvocations(captured).at(-1)).toEqual([
    'dash',
    'dev-probe',
    'mcp',
    'https://dev.wbs.bulletpoints.club',
    '--exposure',
    '1',
    '--deadline-seconds',
    deadline,
  ]);
});
