import { readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { gzipSync, gunzipSync } from 'node:zlib';
import process from 'node:process';
import { parseForESLint } from '@typescript-eslint/parser';

import { SCENARIO_IDENTIFIER } from '../../tools/tool-devsync/src/test-levels.ts';
import { extractScenarioHeadings } from '../../apps/twilight-structure/twilight-burokrat/cli/src/rules/scenario-headings.ts';
import { visitBlobs } from './blob-lines.mjs';
import { deltaCapability } from './delta-path.mjs';

const files = readFileSync(resolve(import.meta.dir, 'files.tsv'), 'utf8')
  .trimEnd()
  .split('\n')
  .slice(1)
  .map((line) => line.split('\t'))
  .filter((row) => row[1] === 'baseline');
const specs = files.filter(
  (row) => deltaCapability(row[2]) || /^openspec\/specs\/.+\/spec\.md$/.test(row[2]),
);
// Proof: restoring the blanket evidence-directory exclusion drops real Burokrat Bun tests and fails --verify.
const tests = files.filter(
  (row) =>
    /\.(?:test|spec)\.[cm]?[jt]sx?$/.test(row[2]) &&
    !/^(?:docs|openspec)\//.test(row[2]) &&
    !/(?:^|\/)(?:__fixtures__|fixtures?|archive)(?:\/|$)/.test(row[2]),
);
const headings = [];
const identifiers = new Set();
const calls = new Map();
const headingCounts = { live: 0, delta: 0 };

visitBlobs(specs, (path, lines) => {
  const markdown = lines.join('\n');
  const scope = deltaCapability(path) ? 'delta' : 'live';
  let previous = 0,
    line = 1;
  for (const heading of extractScenarioHeadings(markdown)) {
    line += markdown.slice(previous, heading.titleStart).split('\n').length - 1;
    previous = heading.titleStart;
    headingCounts[scope]++;
    const id = SCENARIO_IDENTIFIER.exec(heading.title)?.[1];
    if (id) {
      identifiers.add(id);
      headings.push([scope, path, line, id]);
    }
  }
});

const runners = new Set([
  'bun:test',
  '@playwright/test',
  'playwright/test',
  'node:test',
  'vitest',
  '@jest/globals',
]);
const idTokens = /(?<![A-Za-z0-9-])[A-Z][A-Z0-9-]*-\d{3,}(?![A-Za-z0-9-])/g;
visitBlobs(tests, (path, lines) => {
  const source = lines.join('\n');
  // An escape can spell an identifier without its raw characters appearing in the file.
  if (
    !source.includes('\\') &&
    !Array.from(source.matchAll(idTokens), ([id]) => id).some((id) => identifiers.has(id))
  )
    return;
  const parsed = parseForESLint(source, { filePath: path, sourceType: 'module', loc: true });
  const references = new Set();
  for (const scope of parsed.scopeManager.scopes) {
    for (const variable of scope.variables) {
      if (variable.name !== 'test' && variable.name !== 'it') continue;
      const imported = variable.defs.some(
        (definition) =>
          definition.type === 'ImportBinding' &&
          definition.node.type === 'ImportSpecifier' &&
          ['it', 'test'].includes(definition.node.imported.name) &&
          runners.has(definition.parent.source.value),
      );
      if (imported) for (const ref of variable.references) references.add(ref.identifier);
    }
  }
  function visit(node) {
    if (
      node.type === 'CallExpression' &&
      (references.has(node.callee) ||
        (node.callee.type === 'CallExpression' &&
          node.callee.callee.type === 'MemberExpression' &&
          !node.callee.callee.computed &&
          node.callee.callee.property.name === 'each' &&
          references.has(node.callee.callee.object))) &&
      node.arguments.length >= 2
    ) {
      const title = node.arguments[0];
      let kind = 'literal',
        parts = [];
      if (title.type === 'Literal' && typeof title.value === 'string') parts = [title.value];
      if (title.type === 'TemplateLiteral') {
        if (title.expressions.length) kind = 'interpolated';
        parts = title.quasis.map((quasi) => quasi.value.cooked ?? '');
      }
      for (const id of new Set(
        parts.flatMap((part) => Array.from(part.matchAll(idTokens), ([token]) => token)),
      )) {
        if (!identifiers.has(id)) continue;
        if (!calls.has(id)) calls.set(id, []);
        calls.get(id).push([kind, path + ':' + node.loc.start.line]);
      }
    }
    for (const key of parsed.visitorKeys[node.type] ?? []) {
      const children = node[key];
      if (Array.isArray(children)) {
        for (const child of children) if (child) visit(child);
      } else if (children) visit(children);
    }
  }
  if (references.size) visit(parsed.ast);
});

const records = [
  'scope\tspec\theading_line\tscenario_id\tdirect_literal_declarations\tinterpolated_title_declarations',
];
for (const [scope, path, line, id] of headings) {
  const declarations = calls.get(id) ?? [];
  records.push(
    [
      scope,
      path,
      line,
      id,
      ...['literal', 'interpolated'].map((kind) =>
        declarations
          .filter(([status]) => status === kind)
          .map(([, where]) => where)
          .join(' | '),
      ),
    ].join('\t'),
  );
}
const table = records.join('\n') + '\n';
const saved = resolve(import.meta.dir, 'scenario-citations.tsv.gz');
if (process.argv[2] === '--write') writeFileSync(saved, gzipSync(table));
else if (process.argv[2] === '--verify') {
  if (gunzipSync(readFileSync(saved)).toString() !== table)
    throw Error('Baseline scenario citation ledger differs');
} else throw Error('Expected --write or --verify');
process.stdout.write(
  JSON.stringify({
    specs: specs.length,
    tests: tests.length,
    headingCounts,
    identifiedHeadings: headings.length,
    uniqueIdentifiers: identifiers.size,
    referencedIds: calls.size,
    declarations: [...calls.values()].flat().length,
  }) + '\n',
);
