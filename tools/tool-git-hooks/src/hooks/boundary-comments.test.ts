import { execFileSync } from 'node:child_process';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';

import { scratchSync } from '@tools/test-scratch';
import { expect, test } from 'bun:test';

const hook = new URL('./boundary-comments.ts', import.meta.url).pathname;
function fixture() {
  const root = scratchSync('boundary-comments-');
  const git = (...args: string[]) =>
    execFileSync('git', args, { cwd: root, encoding: 'utf8' }).trim();
  git('init', '-q');
  git('config', 'user.name', 'Boundary test');
  git('config', 'user.email', 'boundary@example.invalid');
  function write(path: string, source: string) {
    mkdirSync(dirname(join(root, path)), { recursive: true });
    writeFileSync(join(root, path), source);
  }
  write('tsconfig.json', '{"compilerOptions":{"strict":true,"target":"es2022","types":[]}}');
  return {
    write,
    commit() {
      git('add', '.');
      git('commit', '-qm', 'fixture');
      return git('rev-parse', 'HEAD');
    },
    check(base: string) {
      return Bun.spawnSync([process.execPath, hook, base], { cwd: root });
    },
  };
}

test('CI rejects bare any, narrowing assertions, non-null expressions and undocumented lint suppressions', () => {
  const repo = fixture();
  const base = repo.commit();
  repo.write('src/types.ts', 'export type Parcel = { weight: number };');
  repo.write(
    'src/parse.ts',
    [
      "import type { Parcel } from './types';",
      'export function parse(wire: unknown, name?: string) {',
      '  const weight = (wire as Parcel).weight;',
      '  const count = (<number>wire);',
      '  const identity = name!;',
      '  const external: any = wire;',
      '  return [weight, count, identity, external];',
      '}',
      '',
    ].join('\n'),
  );
  repo.write('src/entry.mjs', '// eslint-disable-next-line no-console\nconsole.log("start");\n');
  repo.commit();
  const checked = repo.check(base);
  expect(checked.exitCode, checked.stderr.toString()).toBe(1);
  const output = checked.stderr.toString();
  for (const at of [
    'src/parse.ts:3:',
    'src/parse.ts:4:',
    'src/parse.ts:5:',
    'src/parse.ts:6:',
    'src/entry.mjs:1:',
  ])
    expect(output).toContain(at);
});

test('real narrowing and widening, const assertions, adjacent explanations, literals and test fixtures pass', () => {
  const repo = fixture();
  const base = repo.commit();
  repo.write(
    'src/parse.ts',
    [
      'export function parse(wire: unknown, name?: string) {',
      '  // The protocol reader checks the wire shape before entering this function.',
      '  const packet = wire as { weight: number };',
      '  const kind = "packet" as const;',
      '  const broad = kind as string;',
      '  const checked = typeof wire === "string" ? wire as string : broad;',
      '  const identity = name!; // Dispatch supplies the authenticated name.',
      '  /* eslint-disable-next-line @typescript-eslint/no-explicit-any -- The plugin ABI is dynamically typed. */',
      '  const plugin: any = packet;',
      '  return [identity, plugin, checked, "/* eslint-disable */"];',
      '}',
      '',
    ].join('\n'),
  );
  repo.write('src/legacy.spec.ts', 'export const external = "" as unknown as number;');
  repo.write('src/fixtures/missing.ts', 'export const external: any = {};');
  repo.commit();
  const checked = repo.check(base);
  expect(checked.exitCode, checked.stderr.toString()).toBe(0);
});

test('removing an explanation or changing an old cast fails, unchanged legacy sites survive an unrelated edit', () => {
  const repo = fixture();
  const path = 'src/legacy.ts';
  repo.write(
    path,
    [
      'declare const wire: unknown;',
      'const old = wire as string;',
      '// An upstream schema validates the receipt.',
      'const receipt = wire as { id: number };',
      'const changed = wire as { max: number };',
      'export { old, receipt, changed };',
    ].join('\n'),
  );
  const base = repo.commit();
  repo.write(
    path,
    [
      'declare const wire: unknown;',
      'const old = wire as string;',
      'const receipt = wire as { id: number };',
      'const changed = wire as { min: number };',
      'export { old, receipt, changed };',
    ].join('\n'),
  );
  repo.commit();
  const checked = repo.check(base);
  expect(checked.exitCode, checked.stderr.toString()).toBe(1);
  const output = checked.stderr.toString();
  expect(output).toContain('src/legacy.ts:3:');
  expect(output).toContain('src/legacy.ts:4:');
  expect(output).not.toContain('src/legacy.ts:2:');
});

test('the code CI path uses the selected comparison base', () => {
  expect(
    readFileSync(new URL('../../../../.github/workflows/ci.yml', import.meta.url), 'utf8').includes(
      'bun run tools/tool-git-hooks/src/hooks/boundary-comments.ts "$base"',
    ),
  ).toBe(true);
});

test('a standalone reason may sit next to the directive that applies to the following declaration', () => {
  const repo = fixture();
  const base = repo.commit();
  repo.write(
    'src/custom.ts',
    [
      '// The vendor callback can receive any of the extension-managed payload shapes.',
      '// eslint-disable-next-line @typescript-eslint/no-explicit-any',
      'export const receive = (payload: any) => Boolean(payload);',
      '',
    ].join('\n'),
  );
  repo.commit();
  const checked = repo.check(base);
  expect(checked.exitCode, checked.stderr.toString()).toBe(0);
});

test('a distant explanation, a trailing comment on another statement and a fixture-looking string do not excuse a production assertion', () => {
  const repo = fixture();
  const base = repo.commit();
  repo.write(
    'src/custom.ts',
    [
      'declare const external: unknown;',
      'const decoy = "/* a string, not a source comment */"; // Explanation of decoy.',
      'export const payload = external as { size: number };',
      '// The following declaration belongs to a different payload.',
      '',
      'export const count = external as number;',
      'export { decoy };',
      '',
    ].join('\n'),
  );
  repo.commit();
  const checked = repo.check(base);
  expect(checked.exitCode).toBe(1);
  expect(
    checked.stderr
      .toString()
      .trimEnd()
      .split('\n')
      .map((message) => message.split(':')[1]),
  ).toEqual(['3', '6']);
});

test('a chained assertion reports only the narrowing expression at a shared starting offset', () => {
  const repo = fixture();
  const base = repo.commit();
  repo.write('src/chain.ts', 'export const count = 12 as unknown as number;\n');
  repo.commit();
  const checked = repo.check(base);
  expect(checked.exitCode).toBe(1);
  expect(checked.stderr.toString().trimEnd().split('\n')).toHaveLength(1);
});

test('CI checks a production evidence processor and preserves historical evidence fixtures', () => {
  const repo = fixture();
  const base = repo.commit();
  repo.write(
    'apps/demo/src/evidence/read.ts',
    'export function parse(wire: any) { return wire; }\n',
  );
  repo.write('openspec/changes/demo/evidence/archived.ts', 'const wire: any = 0;\n');
  repo.commit();
  const checked = repo.check(base);
  expect(checked.exitCode, checked.stderr.toString()).toBe(1);
  expect(checked.stderr.toString()).toContain('apps/demo/src/evidence/read.ts:1:');
  expect(checked.stderr.toString()).not.toContain('archived.ts');
});
