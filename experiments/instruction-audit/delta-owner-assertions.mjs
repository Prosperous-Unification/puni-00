import { execFileSync } from 'node:child_process';
import { readFileSync, writeFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { resolve } from 'node:path';
import process from 'node:process';
import { Buffer } from 'node:buffer';
import { gunzipSync, gzipSync } from 'node:zlib';
import { parseForESLint } from '@typescript-eslint/parser';
import { fromMarkdown } from 'mdast-util-from-markdown';

const directory = import.meta.dirname;
const repo = resolve(directory, '../..');
const baseline = '646f8bdd175eeb6d70ae7931bf122c8c55404ec1';
const spec = 'openspec/changes/cross-project-dependencies/specs/cross-project-dependencies/spec.md';
const be = 'apps/wbs/be-01/src/';
const gw = 'apps/wbs/gw-01/src/';
const fe = 'apps/wbs/fe-01/src/';
const paths = {
  http: be + 'http/elysia/dependency-client.db.test.ts',
  scim: be + 'controller/scim-dependency-client.controller.db.test.ts',
  quota: be + 'controller/scim-authentication.controller.db.test.ts',
  edge: be + 'http/elysia/retained-gateway-dependency.db.test.ts',
  upgrade: gw + 'dependency-admission.integration.test.ts',
  negotiation: gw + 'service/dependency-admission.test.ts',
  forward: gw + 'service/dependency-forwarding.test.ts',
  retained: gw + 'retained-admission.integration.test.ts',
  retire: gw + 'retirement.integration.test.ts',
  delivery: gw + 'delivery.integration.test.ts',
  fifo: gw + 'service/delivery.test.ts',
  presence: gw + 'service/presence.test.ts',
  client: 'libs/wbs/domain/contracts/src/http/client.test.ts',
  view: fe + 'components/wbs/plan-read-and-write.test.tsx',
  browser: fe + 'runtime/organization-context.model.test.ts',
};
const digest = (source) => createHash('sha256').update(source).digest('hex');
const sourceAt = (path) =>
  execFileSync('git', ['-C', repo, 'show', baseline + ':' + path], { encoding: 'utf8' });
function interval(source, start, end) {
  return [Buffer.byteLength(source.slice(0, start)), Buffer.byteLength(source.slice(0, end))];
}
function owners(path) {
  const source = sourceAt(path);
  const parsed = parseForESLint(source, {
    filePath: path,
    sourceType: 'module',
    loc: true,
    range: true,
  });
  const test = new Set(),
    expect = new Set(),
    roles = [];
  for (const scope of parsed.scopeManager.scopes)
    for (const variable of scope.variables) {
      for (const definition of variable.defs) {
        if (
          definition.type !== 'ImportBinding' ||
          definition.node.type !== 'ImportSpecifier' ||
          !['bun:test', 'vitest'].includes(definition.parent.source.value)
        )
          continue;
        const name = definition.node.imported.name;
        if (!['test', 'it', 'expect'].includes(name)) continue;
        for (const ref of variable.references)
          (name === 'expect' ? expect : test).add(ref.identifier);
      }
      if (variable.name === 'itDom') roles.push(variable);
    }
  // This mounted suite has an explicit conditional runner. Only the jsdom run can exercise it.
  for (const variable of roles) {
    const init = variable.defs[0]?.node.init;
    if (
      path !== paths.view ||
      init?.type !== 'ConditionalExpression' ||
      !test.has(init.consequent) ||
      !test.has(init.alternate.object) ||
      init.alternate.property.name !== 'skip' ||
      init.test.name !== 'hasDom' ||
      !source.includes("const hasDom = typeof document !== 'undefined';")
    )
      throw Error('Unknown conditional test runner');
    for (const ref of variable.references) test.add(ref.identifier);
  }
  const assertions = new Map();
  function visit(node, parentTest) {
    let callback = parentTest;
    if (node.type === 'CallExpression' && test.has(node.callee)) {
      const fn = node.arguments[1];
      if (fn?.type === 'ArrowFunctionExpression' || fn?.type === 'FunctionExpression')
        callback = {
          range: interval(source, ...node.range),
          title: source.slice(...node.arguments[0].range),
          body: fn.range,
        };
    }
    if (
      callback &&
      node.type === 'CallExpression' &&
      node.callee.type === 'MemberExpression' &&
      node.range[0] >= callback.body[0] &&
      node.range[1] <= callback.body[1]
    ) {
      let root = node.callee.object;
      while (root.type === 'MemberExpression') root = root.object;
      if (
        root.type === 'CallExpression' &&
        expect.has(root.callee) &&
        node.callee.property.name.startsWith('to')
      ) {
        const line = node.loc.start.line;
        if (assertions.has(line)) throw Error('Ambiguous expectation at ' + path + ':' + line);
        assertions.set(line, {
          callback: callback.range,
          title: callback.title,
          line,
          range: interval(source, ...node.range),
          assertion: digest(source.slice(...node.range)),
        });
      }
    }
    for (const key of parsed.visitorKeys[node.type] ?? []) {
      const children = node[key];
      if (Array.isArray(children)) {
        for (const child of children) if (child) visit(child, callback);
      } else if (children) visit(children, callback);
    }
  }
  visit(parsed.ast);
  return { sha256: digest(source), assertions };
}
const original = sourceAt(spec);
const doc = fromMarkdown(original);
const stepByLine = new Map(),
  headings = [];
let scenario;
for (const node of doc.children) {
  if (node.type === 'heading' && node.depth <= 4) {
    scenario = undefined;
    if (node.depth === 4 && node.children[0]?.value?.startsWith('Scenario:')) {
      scenario = {
        line: node.position.start.line,
        title: node.children[0].value,
        start: node.position.start.offset,
        steps: [],
      };
      headings.push(scenario);
    }
  }
  if (!scenario || node.type !== 'list') continue;
  for (const item of node.children) {
    const term = item.children[0]?.children?.[0];
    const keyword = term?.type === 'strong' && term.children[0]?.value;
    if (!['GIVEN', 'WHEN', 'THEN', 'AND'].includes(keyword)) continue;
    const { start, end } = item.position;
    const step = { line: start.line, keyword, range: interval(original, start.offset, end.offset) };
    scenario.steps.push(step);
    stepByLine.set(start.line, { scenario, step });
  }
}
const section = headings.filter((h) => h.line >= 756 && h.line <= 934);
const corpus = Object.fromEntries(Object.entries(paths).map(([id, path]) => [id, owners(path)]));
const report = new Map(
  section.map((s) => [
    s.line,
    {
      line: s.line,
      title: s.title,
      range: [Buffer.byteLength(original.slice(0, s.start)), s.steps.at(-1).range[1]],
      steps: s.steps,
    },
  ]),
);
const reviewPath = process.argv[3] ?? resolve(directory, 'delta-owner-review.tsv');
const reviews = readFileSync(reviewPath, 'utf8').trimEnd().split('\n').slice(1);
const observed = new Set();
for (const row of reviews) {
  const [position, status, refs, review] = row.split('\t');
  const line = Number(position),
    pair = stepByLine.get(line);
  if (!pair || !report.has(pair.scenario.line) || observed.has(line))
    throw Error('Unrecognized or duplicate step ' + line);
  observed.add(line);
  const links = [];
  if (refs !== '-')
    for (const ref of refs.split(';')) {
      const [id, locators] = ref.split(':');
      for (const loc of locators.split(',')) {
        const assertion = corpus[id]?.assertions.get(Number(loc));
        if (!assertion)
          throw Error('Expected runner-bound assertion at ' + id + ':' + loc + ' for ' + line);
        links.push({ owner: paths[id], ...assertion });
      }
    }
  if (
    !['checked', 'partial', 'superseded', 'scope'].includes(status) ||
    !review ||
    (status === 'scope') !== !links.length
  )
    throw Error('Invalid review at ' + line);
  Object.assign(pair.step, { status, links, review });
}
for (const s of section) {
  let outcome = false;
  for (const step of s.steps) {
    if (step.keyword === 'THEN') outcome = true;
    if (outcome !== observed.has(step.line))
      throw Error('Unreviewed outcome or setup mislabeled at ' + step.line);
  }
  const states = s.steps.filter((step) => step.status).map((step) => step.status);
  report.get(s.line).status = states.includes('superseded')
    ? 'superseded'
    : states.includes('partial')
      ? 'partial'
      : states.includes('scope')
        ? 'checked-with-scope'
        : 'checked';
}
const evidence = {
  baseline,
  spec,
  sha256: digest(original),
  allScenarios: headings.length,
  testSourceDigests: Object.fromEntries(
    Object.entries(paths).map(([id, path]) => [path, corpus[id].sha256]),
  ),
  scenarios: [...report.values()],
};
const bytes = JSON.stringify(evidence);
const target = resolve(directory, 'delta-owner-assertions.json.gz');
if (process.argv[2] === '--write') writeFileSync(target, gzipSync(bytes));
else if (process.argv[2] !== '--verify' || gunzipSync(readFileSync(target)).toString() !== bytes)
  throw Error('Baseline assertion evidence differs');
const counts = (values) =>
  Object.fromEntries([...new Set(values)].map((v) => [v, values.filter((s) => s === v).length]));
process.stdout.write(
  JSON.stringify({
    scenarios: counts(evidence.scenarios.map((s) => s.status)),
    outcomes: counts(
      section.flatMap((s) => s.steps.filter((step) => step.status).map((step) => step.status)),
    ),
    sourceScenarios: headings.length,
  }) + '\n',
);
