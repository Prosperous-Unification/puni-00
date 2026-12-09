import assert from 'node:assert/strict';
import { Buffer } from 'node:buffer';
import { execFileSync } from 'node:child_process';
import console from 'node:console';
import { readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import process from 'node:process';
import { gzipSync, gunzipSync } from 'node:zlib';
import ts from 'typescript';

import { chooseTestBudget } from '../../tools/tool-devsync/src/test-budget.ts';

const root = resolve(import.meta.dir, '../..');
const doc = 'docs/test-budgets.md';
const fixture = 'tools/tool-devsync/fixtures/test-budgets-2026-09-27.tsv';
const calculator = 'tools/tool-devsync/src/test-budget.ts';
const checks = 'tools/tool-devsync/src/workspace-targets.test.ts';
const base = '646f8bdd175eeb6d70ae7931bf122c8c55404ec1';
const bunCommit = '2c046dbe5de0f22c9b2de5b59ce4ef6ac7621aa8';
const vitestCommit = 'c0140e6b326468cefbcd48a915beea4ca2da8539';
const caseCommit = 'c162adf8c';

const git = (...args) =>
  execFileSync('git', args, { cwd: root, encoding: 'utf8', maxBuffer: 32e6 });
const source = (rev, path) => git('show', rev + ':' + path);
const original = source(base, doc);
const lines = original.split('\n');
const published = [
  ...original.matchAll(/^\| ([^|]+?)\s*\|\s*(\d+\.\d+)\s*\|\s*(\d+\.\d+)\s*\|\s*(\d+)\s*\|$/gm),
].map(([, label, idle, loaded, assigned]) => [
  label.startsWith('`') ? 'wbs-fe-01' : label,
  label.startsWith('`') ? label.replaceAll('`', '') : 'Bun',
  idle,
  loaded,
  assigned,
]);
assert.equal(published.length, 37);
assert.deepEqual(
  readFileSync(resolve(root, fixture), 'utf8')
    .trimEnd()
    .split('\n')
    .slice(1)
    .map((line) => line.split('\t')),
  published,
);

function* commands(options) {
  if (!options || typeof options !== 'object') return;
  if (typeof options.command === 'string') yield options.command;
  if (Array.isArray(options.commands)) {
    for (const each of options.commands) {
      if (typeof each === 'string') yield each;
      else yield* commands(each);
    }
  }
  yield* commands(options.options);
  for (const variant of Object.values(options.configurations ?? {})) yield* commands(variant);
}
const bunProjects = new Map(
  published.filter((row) => row[1] === 'Bun').map((row) => [row[0], Number(row[4])]),
);
const measured = new Set();
let targets = 0;
for (const path of git('ls-tree', '-r', '--name-only', bunCommit)
  .split('\n')
  .filter((p) => p.endsWith('/project.json'))) {
  const project = JSON.parse(source(bunCommit, path));
  for (const target of Object.values(project.targets ?? {})) {
    const runs = [...commands(target)].filter((s) => /\bbun test\b/.test(s));
    if (!runs.length) continue;
    targets++;
    measured.add(project.name);
    for (const run of runs)
      assert.deepEqual(
        [...run.matchAll(/--timeout=(\d+)/g)].map((m) => Number(m[1])),
        [1000 * bunProjects.get(project.name)],
      );
  }
}
assert.deepEqual(measured, new Set(bunProjects.keys()));
assert.equal(targets, 56);
const front = JSON.parse(source(vitestCommit, 'apps/wbs/fe-01/project.json'));
const vitestRuns = Object.values(front.targets)
  .flatMap((t) => [...commands(t)])
  .flatMap((s) => s.split('&&'))
  .filter((s) => s.includes('vitest run'));
assert.equal(vitestRuns.length, 3);
for (const run of vitestRuns) {
  assert.match(run, /--testTimeout=30000\b/);
  assert.match(run, /--hookTimeout=30000\b/);
}
const frontMinima = published
  .filter((row) => row[0] === 'wbs-fe-01')
  .map(([, , idle, loaded]) => chooseTestBudget({ idle: Number(idle), loaded: Number(loaded) }));
assert.deepEqual(frontMinima, [30, 10, 10]);

function timedCases(rev, path) {
  const syntax = ts.createSourceFile(path, source(rev, path), ts.ScriptTarget.Latest, true);
  const records = [];
  function visit(node) {
    if (
      ts.isCallExpression(node) &&
      node.arguments.length === 3 &&
      ts.isNumericLiteral(node.arguments[2])
    ) {
      const callee = node.expression;
      const name = ts.isCallExpression(callee)
        ? callee.expression.getText(syntax)
        : callee.getText(syntax);
      if (name === 'test' || name === 'test.each' || name === 'it') {
        records.push([name, node.arguments[0].getText(syntax), Number(node.arguments[2].text)]);
      }
    }
    ts.forEachChild(node, visit);
  }
  visit(syntax);
  return records;
}
const adjustments = [];
for (const path of git(
  'diff',
  '--name-only',
  caseCommit + '^',
  caseCommit,
  '--',
  ':(glob)apps/twilight-structure/twilight-burokrat/cli/**/*.test.ts',
)
  .trimEnd()
  .split('\n')) {
  const before = timedCases(caseCommit + '^', path);
  const after = timedCases(caseCommit, path);
  assert.deepEqual(
    before.map(([name, title]) => [name, title]),
    after.map(([name, title]) => [name, title]),
  );
  for (const [index, [, , old]] of before.entries()) {
    const assigned = after[index][2];
    if (old !== assigned) adjustments.push({ path, old, assigned });
  }
}
assert.equal(adjustments.length, 57);
assert.equal(new Set(adjustments.map((r) => r.path)).size, 14);
assert.equal(
  adjustments.filter(
    (r) => (r.old === 15000 && r.assigned === 30000) || (r.old === 20000 && r.assigned === 45000),
  ).length,
  35,
);
const pilot = adjustments.filter((r) => r.path.endsWith('/policy/pilot-policy.test.ts'));
assert.deepEqual(
  pilot.map((r) => [r.old, r.assigned]).sort(),
  [...Array.from({ length: 7 }, () => [120000, 240000]), [180000, 420000]].sort(),
);

const individual = [
  ['tools/tool-devsync/src/repo-namespacing-handoff.test.ts', 10.1, 30, 60, 60],
  ['tools/tool-fleet/src/discover.test.ts', 5.7, 10, 30, 20],
  ['libs/wbs/adapters/store-sqlite/src/testing/source-conformance.db.test.ts', 17.2, 30, 120, 60],
  ['libs/wbs/adapters/store-sqlite/src/saved-plan-concurrency.db.test.ts', 4, 9, 30, 20],
];
for (const [path, idle, expired, assigned, minimum] of individual) {
  const before = timedCases(caseCommit + '^', path);
  const after = timedCases(caseCommit, path);
  assert.ok(
    before.some(
      ([name, title, ms]) =>
        ms === expired * 1000 &&
        after.some(
          ([newName, newTitle, newMs]) =>
            name === newName && title === newTitle && newMs === assigned * 1000,
        ),
    ),
    path,
  );
  assert.equal(chooseTestBudget({ idle, expired }), minimum);
}
const block = '^([0-9a-f]{40}) (\\d+) (\\d+)(?: \\d+)?$';
const attribution = new Map(
  [...git('blame', '--line-porcelain', base, '--', doc).matchAll(new RegExp(block, 'gm'))].map(
    (m) => [Number(m[3]), m[1]],
  ),
);
const expectedRows = new Set(published.map((r) => (r[1] === 'Bun' ? r[0] : r[1])));
function reading(first, last, wording) {
  const owner =
    [
      ...new Set(Array.from({ length: last - first + 1 }, (_, i) => attribution.get(first + i))),
    ].join(',') +
    ':' +
    doc;
  const checked = (kind, link, note) => [kind, 'qualified', link, note];
  const historical = (note) => ['H', 'partial', owner, note];
  if (wording.startsWith('#') || first === 51 || first === 188 || first === 50 || first === 187)
    return checked('X', doc, 'Section or table structure.');
  if ((first >= 52 && first <= 85) || (first >= 189 && first <= 191)) {
    const label = lines[first - 1].split('|')[1].trim().replaceAll('`', '');
    assert.ok(expectedRows.has(label));
    return checked(
      'H',
      fixture,
      'Published measurements match the fixture. The assignment matches the original project target commands. Raw historical runtimes were not remeasured.',
    );
  }
  if ([94, 96, 98, 99].includes(first)) {
    const [path, , expired, assigned, minimum] = individual[[94, 96, 98, 99].indexOf(first)];
    return [
      'H',
      'partial',
      caseCommit + ':' + path,
      `The case changed from ${expired} to ${assigned} s. The documented inputs imply a minimum of ${minimum} s. Source confirms the setting; the recorded timing is historical.`,
    ];
  }
  if (first === 103 && first === last)
    return checked(
      'M',
      caseCommit,
      'The syntax trees contain 57 changed case allowances across 14 files. The published file count is wrong.',
    );
  if (first === 103 || (first === 104 && first === last))
    return checked(
      'R',
      caseCommit,
      '35 of the 57 changes use the two common steps. Seven pilot cases moved from 120 to 240 seconds.',
    );
  if (first === 104)
    return historical(
      'The eighth pilot allowance changed from 180 to 420 seconds. The reported idle runtime is historical.',
    );
  if (first === 8 || first === 172)
    return checked(
      'M',
      checks,
      'The command sweep checks explicit budgets. A Bun zero or a later zero passed the original guard.',
    );
  if (
    first === 28 ||
    (first === 31 && last === 33) ||
    first === 33 ||
    (first === 178 && first === last) ||
    first === 204
  )
    return checked(
      'M',
      calculator,
      'The calculator selects and rounds the minimum. The expired and fully observed samples have distinct rules.',
    );
  if (
    first === 27 ||
    first === 29 ||
    (first === 31 && last === 31) ||
    (first === 178 && last === 179) ||
    (first === 214 && wording.includes('work items')) ||
    first === 195
  )
    return checked(
      'J',
      doc,
      'The author selects the sample population, treatment of cases and hooks, or follow-up work. A duration alone cannot make that decision.',
    );
  if (first === 48 || first === 184 || (first === 87 && last === 88))
    return checked(
      'H',
      fixture,
      'The published measurement scope is retained. All 34 Bun project assignments match all 56 target declarations in the historical graph inputs.',
    );
  if (first === 15 && first === last)
    return checked(
      'R',
      'tools/test/scratch/preload.ts',
      'The shared afterAll hook declares 60,000 ms.',
    );
  if (first === 18 || first === 156 || (first === 160 && first === last))
    return checked(
      'M',
      'tools/test/scratch/cleanup-budget.test.ts',
      'The remover fixture checks physical deletion, inherited and explicit hook overruns, and the separate ordinary timeout.',
    );
  if (first === 176 && last === 177)
    return checked(
      'M',
      'apps/wbs/fe-01/vitest-budget.test.ts',
      'The regression uses real test and hook hangs and checks both timeout diagnostics and process exit.',
    );
  if (first === 24 || first === 164)
    return checked(
      'R',
      first === 24
        ? 'openspec/changes/ci-scratch-cleanup-allowance/verify.md'
        : 'openspec/changes/ci-remote-capacity/verify.md',
      'The linked verification record exists at the baseline.',
    );
  if (
    first === 25 ||
    first === 26 ||
    (first === 160 && last === 161) ||
    (first === 203 && last === 204)
  )
    return checked(
      'J',
      doc,
      'The qualification limits what one may infer about another machine or an unobserved step.',
    );
  if (first === 180)
    return historical(
      'The historical serial flags are a configuration observation. The later node tier has a separate worker setting.',
    );
  if (first === 205 || first === 206 || first === 209)
    return [
      'R',
      'partial',
      'apps/wbs/fe-01/playwright-config.test.ts',
      'The current source names the child and case allowances, termination signal and late-response test. A numeric limit cannot guarantee scheduling order.',
    ];
  if (first === 193 && last === 194)
    return [
      'M',
      'partial',
      fixture,
      'The published rounded seconds reproduce 30. They do not reproduce the unrounded 10.4-second intermediate value.',
    ];
  if (
    first === 11 ||
    first === 12 ||
    first === 3 ||
    first === 34 ||
    first === 14 ||
    first === 16 ||
    first === 161 ||
    first === 162 ||
    first === 159
  )
    return [
      'M',
      'partial',
      'tools/test/scratch/scratch.test.ts',
      'The executable cases exercise finite examples under the installed runner. Historical versions, universal coverage or attribution of past host failures need separate evidence.',
    ];
  if (first === 168 && last === 168)
    return historical(
      'The statement describes the historical Vitest defaults. The mounted test exercises explicit overrides.',
    );
  if (first === 220 && last === 221)
    return [
      'M',
      'partial',
      '305a1de63',
      'The dated change replaces stopwatch-based oracles. The earlier benchmark and every loaded run were not independently replayed.',
    ];
  return historical(
    'Dated run, incident, configuration or causal interpretation. The introducing Git revision identifies the record, without certifying the historical execution.',
  );
}
const corpus = readFileSync(resolve(import.meta.dir, 'files.tsv'), 'utf8')
  .trimEnd()
  .split('\n')
  .map((line) => line.split('\t'));
const spans = gunzipSync(readFileSync(resolve(import.meta.dir, 'claims.tsv.gz')))
  .toString()
  .split('\n');
const file = corpus.find((r) => r[1] === 'baseline' && r[2] === doc);
assert.ok(file);
const bytes = Buffer.from(original);
const records = [
  'file_id\tstart_byte\tend_byte\tfirst_line\tlast_line\tscope\towner\tobservation\tclass\tinitial',
];
for (const row of spans) {
  const [id, first, last, low, high, initial] = row.split('\t');
  if (id !== file[0]) continue;
  const [kind, scope, owner, note] = reading(+first, +last, bytes.subarray(+low, +high).toString());
  records.push([id, low, high, first, last, scope, owner, note, kind, initial].join('\t'));
}
assert.equal(records.length - 1, Number(file[8]));
const fleet = JSON.parse(source(base, 'tools/tool-fleet/project.json'));
assert.match(fleet.targets['test:registry-hosts'].options.command, /--timeout=120000\b/);
assert.equal(chooseTestBudget({ idle: 4.56, expired: 10 }), 20);
const related = [
  [
    'docs/platform-map.md',
    'Budgets: every `bun test` target',
    'tools/tool-fleet/project.json',
    'Contradicted at the baseline. The registry-hosts target already declared 120 seconds, outside the published ladder.',
  ],
  [
    'openspec/changes/organization-ownership-and-access/verify.md',
    'Per `docs/test-budgets.md`, the minimum own budget is **20 s**',
    calculator,
    'The stated idle duration and expired allowance yield the published 20-second minimum.',
  ],
];
for (const [path, wording, owner, note] of related) {
  const file = corpus.find((r) => r[1] === 'baseline' && r[2] === path);
  assert.ok(file);
  const raw = Buffer.from(source(base, path));
  const lo = raw.indexOf(wording);
  assert.ok(lo >= 0 && raw.lastIndexOf(wording) === lo);
  const matches = spans.filter(
    (line) => line.startsWith(file[0] + '\t') && Number(line.split('\t')[3]) === lo,
  );
  assert.equal(matches.length, 1);
  const [id, first, last, low, high, initial] = matches[0].split('\t');
  records.push([id, low, high, first, last, 'qualified', owner, note, 'M', initial].join('\t'));
}
const ledger = resolve(import.meta.dir, 'test-budget-claims.tsv.gz');
const raw = records.join('\n') + '\n';
if (process.argv.length === 3 && process.argv[2] === '--write')
  writeFileSync(ledger, gzipSync(raw));
else if (process.argv.length === 2) assert.equal(gunzipSync(readFileSync(ledger)).toString(), raw);
else throw Error('Usage: bun test-budgets.mjs [--write]');
console.log(
  `${records.length - 1} ranges across three documents. 37 published rows, 56 Bun targets, three Vitest invocations; 57 case changes across 14 files.`,
);
