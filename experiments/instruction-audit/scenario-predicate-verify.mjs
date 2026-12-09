import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { gunzipSync } from 'node:zlib';
import process from 'node:process';
import { parseForESLint } from '@typescript-eslint/parser';

const directory = import.meta.dirname;
const root = resolve(directory, '../..');
const baseline = '646f8bdd175eeb6d70ae7931bf122c8c55404ec1';
function rows(name) {
  const bytes = readFileSync(resolve(directory, name));
  const text = name.endsWith('.gz') ? gunzipSync(bytes).toString() : bytes.toString();
  return text
    .trimEnd()
    .split('\n')
    .slice(1)
    .map((line) => line.split('\t'));
}
const owners = rows('scenario-predicate-owners.tsv');
const spans = rows('scenario-predicate-ranges.tsv.gz');
const tests = new Map();
function parseTests(path) {
  const source = execFileSync('git', ['show', baseline + ':' + path], {
    cwd: root,
    encoding: 'utf8',
  });
  if (source !== readFileSync(resolve(root, path), 'utf8'))
    throw Error('Review changed test bytes in ' + path);
  const parsed = parseForESLint(source, { filePath: path, loc: true, sourceType: 'module' });
  const test = new Set(),
    expect = new Set(),
    functions = new Map(),
    declarations = new Map();
  for (const scope of parsed.scopeManager.scopes)
    for (const variable of scope.variables) {
      for (const definition of variable.defs) {
        if (definition.type === 'ImportBinding' && definition.parent.source.value === 'bun:test') {
          const name = definition.node.imported?.name;
          if (['it', 'test', 'expect'].includes(name))
            for (const ref of variable.references)
              (name === 'expect' ? expect : test).add(ref.identifier);
        }
        const fn = definition.type === 'FunctionName' ? definition.node : definition.node.init;
        if (
          fn?.body &&
          ['FunctionDeclaration', 'FunctionExpression', 'ArrowFunctionExpression'].includes(fn.type)
        )
          for (const ref of variable.references) functions.set(ref.identifier, fn.body);
      }
    }
  function visit(node, callback) {
    callback(node);
    for (const key of parsed.visitorKeys[node.type] ?? []) {
      const children = node[key];
      if (Array.isArray(children)) {
        for (const child of children) if (child) visit(child, callback);
      } else if (children) visit(children, callback);
    }
  }
  visit(parsed.ast, (node) => {
    if (
      node.type === 'CallExpression' &&
      (test.has(node.callee) ||
        (node.callee.type === 'CallExpression' &&
          node.callee.callee.type === 'MemberExpression' &&
          !node.callee.callee.computed &&
          node.callee.callee.property.name === 'each' &&
          test.has(node.callee.callee.object))) &&
      node.arguments[1]?.body
    )
      declarations.set(node.loc.start.line, node.arguments[1].body);
  });
  return (lines) => {
    const reached = new Set(),
      assertions = new Set();
    function follow(body) {
      if (reached.has(body)) return;
      reached.add(body);
      visit(body, (node) => {
        if (node.type !== 'CallExpression') return;
        if (functions.has(node.callee)) follow(functions.get(node.callee));
        if (node.callee.type !== 'MemberExpression' || !node.callee.property.name?.startsWith('to'))
          return;
        let receiver = node.callee.object;
        while (receiver.type === 'MemberExpression') receiver = receiver.object;
        if (receiver.type === 'CallExpression' && expect.has(receiver.callee))
          assertions.add(node.loc.start.line);
      });
    }
    for (const line of lines) {
      if (!declarations.has(line))
        throw Error('Missing Bun test declaration at ' + path + ':' + line);
      follow(declarations.get(line));
    }
    return assertions;
  };
}
const ids = new Set();
for (const [id, path, declarations, locations] of owners) {
  if (ids.has(id)) throw Error('Repeated owner ' + id);
  ids.add(id);
  if (!tests.has(path)) tests.set(path, parseTests(path));
  const reachable = tests.get(path)(declarations.split(',').map(Number));
  for (const line of locations.split(',').map(Number))
    if (!reachable.has(line))
      throw Error('Unreachable expectation for ' + id + ' at ' + path + ':' + line);
}
const keys = new Set(spans.map(([f, b, e]) => [f, b, e].join(':')));
if (keys.size !== spans.length) throw Error('Repeated byte range');
const initial = new Set(
  rows('claims.tsv.gz')
    .filter((r) => r[5] === 'M')
    .map((r) => [r[0], r[3], r[4]].join(':')),
);
const paths = new Map(
  rows('files.tsv')
    .filter((r) => r[1] === 'baseline')
    .map((r) => [r[0], r[2]]),
);
const specs = new Map();
for (const [file, start, end, line, role, scope, id] of spans) {
  if (!initial.has([file, start, end].join(':')) || !ids.has(id))
    throw Error('Unknown original M range or owner ' + [file, start, end, id].join(':'));
  if (!specs.has(file))
    specs.set(file, execFileSync('git', ['show', baseline + ':' + paths.get(file)], { cwd: root }));
  const bytes = specs.get(file);
  const excerpt = bytes.subarray(Number(start), Number(end)).toString();
  if (bytes.subarray(0, Number(start)).toString().split('\n').length !== Number(line))
    throw Error('Wrong baseline line ' + id);
  if (!['requirement', 'heading'].includes(role) && !excerpt.startsWith('- **' + role + '**'))
    throw Error('Wrong step ' + id);
  if (role === 'heading' && (!excerpt.includes('[' + id + ']') || scope !== 'structural'))
    throw Error('Wrong heading ' + id);
  if (!['heading', 'requirement'].includes(role)) {
    const heading = [
      ...bytes
        .subarray(0, Number(start))
        .toString()
        .matchAll(/^#{3,4} .+$/gm),
    ].at(-1)?.[0];
    if (!heading?.includes('[' + id + ']')) throw Error('Wrong scenario ' + id);
  }
}
process.stdout.write(
  JSON.stringify({
    scenarios: ids.size,
    files: specs.size,
    ranges: keys.size,
    testFiles: tests.size,
  }) + '\n',
);
