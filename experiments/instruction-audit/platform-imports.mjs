import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import console from 'node:console';
import { resolve } from 'node:path';
import ts from 'typescript';

const revision = '415fd79026239a7641a15bd44188915121fed84b';
const root = resolve(import.meta.dir, '../..');
const git = (...args) =>
  execFileSync('git', args, { cwd: root, encoding: 'utf8', maxBuffer: 16e6 });
const imports = (source) =>
  ts
    .preProcessFile(source, true, true)
    .importedFiles.filter(({ fileName }) => /^@wbs\/(realtime|validation)(\/|$)/.test(fileName));

const example = [
  '// import "@wbs/realtime"',
  'const message = "@wbs/realtime";',
  'import type { T } from "@wbs/validation";',
  'export * from "@wbs/validation/fixtures";',
  'import("@wbs/realtime");',
].join('\n');
assert.deepEqual(
  imports(example).map((entry) => entry.fileName),
  ['@wbs/validation', '@wbs/validation/fixtures', '@wbs/realtime'],
);

const paths = git(
  'grep',
  '-lz',
  '-F',
  '-e',
  '@wbs/validation',
  '-e',
  '@wbs/realtime',
  revision,
  '--',
  '*.ts',
  '*.tsx',
  '*.mts',
  '*.cts',
  '*.js',
  '*.jsx',
  '*.mjs',
  '*.cjs',
)
  .split('\0')
  .filter(Boolean);
const sites = [];
for (const spec of paths) {
  const source = git('show', spec);
  for (const { fileName, pos } of imports(source)) {
    const path = spec.slice(revision.length + 1);
    assert.match(path, /^(apps|libs)\/wbs\//);
    sites.push({ alias: fileName, path, line: source.slice(0, pos).split('\n').length });
  }
}
assert.deepEqual(
  Object.fromEntries(
    Object.entries(Object.groupBy(sites, (entry) => entry.alias)).map(([alias, matches]) => [
      alias,
      matches.length,
    ]),
  ),
  { '@wbs/validation': 41, '@wbs/validation/fixtures': 2 },
);
console.log(JSON.stringify(sites));
