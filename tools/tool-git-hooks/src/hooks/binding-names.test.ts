import { execFileSync } from 'node:child_process';
import { mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';

import { scratchSync } from '@tools/test-scratch';
import { expect, test } from 'bun:test';

const hook = new URL('binding-names.ts', import.meta.url).pathname;
const workspace = new URL('../../../../', import.meta.url);

function checkout() {
  const root = scratchSync('binding-names-');
  const git = (...args: string[]) =>
    execFileSync('git', args, { cwd: root, encoding: 'utf8' }).trim();
  git('init', '-q');
  git('config', 'user.name', 'Binding test');
  git('config', 'user.email', 'binding@example.invalid');
  return {
    rename(from: string, to: string) {
      renameSync(join(root, from), join(root, to));
    },
    write(path: string, source: string) {
      mkdirSync(dirname(join(root, path)), { recursive: true });
      writeFileSync(join(root, path), source);
    },
    commit() {
      git('add', '.');
      git('commit', '--allow-empty', '-qm', 'fixture');
      return git('rev-parse', 'HEAD');
    },
    check(base: string) {
      return Bun.spawnSync([process.execPath, hook, base], { cwd: root });
    },
  };
}

test('CI rejects all six new bindings while retaining public property names and legacy declarations', () => {
  const repo = checkout();
  const path = 'apps/demo/src/demo.tsx';
  repo.write(path, 'const data = 1;\nexport const legacy = data;\n');
  const base = repo.commit();
  repo.write(
    path,
    [
      'const data = 1;',
      'export const legacy = data;',
      'interface Wire { data: string; result: string; item: number }',
      'export const view = (wire: Wire) => <span data={wire.data}>{wire.item}</span>;',
      'const {data: domainName} = { data: legacy };',
      'export function plan({fields: {data}}, [result], ...tmp: number[]) {',
      '  const {wire: obj} = {wire: domainName};',
      '  try { return {data, result, obj, tmp}; } catch (handle) { throw handle; }',
      '}',
      'import { dependency as item } from "./package";',
      '',
    ].join('\n'),
  );
  repo.write('libs/demo/src/names.test.ts', 'const item = 1;');
  repo.commit();
  const check = repo.check(base);
  expect(check.exitCode).toBe(1);
  const messages = check.stderr.toString().trimEnd().split('\n');
  for (const name of ['data', 'result', 'obj', 'tmp', 'item', 'handle'])
    expect(messages.filter((line) => line.endsWith('binding ' + name))).toHaveLength(1);
  expect(messages).toHaveLength(6);
});

test('an unchanged spelling that changes from property to binding and a replaced allowance are both rejected', () => {
  const repo = checkout();
  const path = 'libs/demo/src/tasks.mts';
  const legacy = ['const wire = {', '  item,', '};', 'function former() { const result = 1; }'];
  repo.write(path, legacy.join('\n'));
  const base = repo.commit();
  repo.write(
    path,
    [
      'const {',
      '  item,',
      '} = payload;',
      'function current(result: number) { return result; }',
    ].join('\n'),
  );
  repo.commit();
  const check = repo.check(base);
  expect(check.exitCode).toBe(1);
  expect(check.stderr.toString()).toContain('binding item');
  expect(check.stderr.toString()).toContain('binding result');
});

test('a change outside a legacy declaration and wire-name aliases pass', () => {
  const repo = checkout();
  const path = 'tools/demo/src/legacy.cts';
  repo.write(path, 'const handle = 1;\nexport {handle};\n');
  const base = repo.commit();
  repo.write(path, 'const start = 0;\nconst handle = 1;\nexport {handle};\n');
  repo.write(
    'libs/demo/src/wire.ts',
    'import {data as report} from "./wire"; const {item: row} = report; export {row as result};',
  );
  repo.write('apps/demo/src/fixtures/example.ts', 'const tmp = 0;');
  repo.commit();
  const check = repo.check(base);
  expect(check.exitCode, check.stderr.toString()).toBe(0);
});

test('a pure rename retains a legacy binding, but moving fixture code into production checks it', () => {
  const repo = checkout();
  repo.write('apps/demo/src/old.ts', 'export const tmp = 1;\n');
  repo.write('apps/demo/src/fixtures/wire.ts', 'export const data = 2;\n');
  const base = repo.commit();
  repo.rename('apps/demo/src/old.ts', 'apps/demo/src/new.ts');
  repo.rename('apps/demo/src/fixtures/wire.ts', 'apps/demo/src/wire.ts');
  repo.commit();
  const check = repo.check(base);
  expect(check.exitCode).toBe(1);
  expect(check.stderr.toString().trimEnd().split('\n')).toEqual([
    'apps/demo/src/wire.ts:1:14: rename binding data',
  ]);
});

test('reindentation and an initializer change preserve the existing binding', () => {
  const repo = checkout();
  const path = 'libs/demo/src/plans.ts';
  repo.write(path, 'export function plan() {\n const result = 1;\n return result;\n}\n');
  const base = repo.commit();
  repo.write(path, 'export function plan() {\n  const result = 2;\n  return result;\n}\n');
  repo.commit();
  const check = repo.check(base);
  expect(check.exitCode, check.stderr.toString()).toBe(0);
});

test('the runtime CI path invokes binding names with its selected base', () => {
  const ci = readFileSync(new URL('.github/workflows/ci.yml', workspace), 'utf8');
  expect(ci).toContain('bun run tools/tool-git-hooks/src/hooks/binding-names.ts "$base"');
});

test('CI checks bindings in ordinary JavaScript and in evidence-processing source', () => {
  const repo = checkout();
  const base = repo.commit();
  const paths = [
    'apps/demo/src/panel.jsx',
    'tools/demo/src/load.cjs',
    'tools/demo/src/scan.mjs',
    'apps/demo/src/evidence/receipt.ts',
  ];
  for (const path of paths) repo.write(path, 'function parse(data) { return data; }\n');
  repo.write('openspec/changes/demo/evidence/archived.ts', 'const tmp = 0;\n');
  repo.commit();
  const checked = repo.check(base);
  expect(checked.exitCode, checked.stderr.toString()).toBe(1);
  expect(checked.stderr.toString().trim().split('\n').sort()).toEqual(
    paths.sort().map((path) => path + ':1:16: rename binding data'),
  );
});
