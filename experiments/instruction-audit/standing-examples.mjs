import assert from 'node:assert/strict';
import { Buffer } from 'node:buffer';
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import process from 'node:process';
import { gunzipSync, gzipSync } from 'node:zlib';

const baseline = '646f8bdd175eeb6d70ae7931bf122c8c55404ec1';
const at = (name) => join(import.meta.dir, name);
function table(name) {
  const buf = readFileSync(at(name));
  return (name.endsWith('.gz') ? gunzipSync(buf) : buf)
    .toString()
    .trimEnd()
    .split('\n')
    .slice(1)
    .map((row) => row.split('\t'));
}
function digest(text) {
  return createHash('sha256').update(text).digest('hex');
}
const files = new Map(
  table('files.tsv')
    .filter(
      (r) =>
        r[1] === 'baseline' &&
        [
          'agent-rules',
          'agent-index',
          'skill',
          'skill-metadata',
          'generated-skill',
          'generated-command',
          'workflow-schema',
        ].includes(r[6]),
    )
    .map((r) => [r[0], r]),
);
const covered = new Map();
function add(path, kind, start, end) {
  if (!covered.has(path)) covered.set(path, []);
  covered.get(path).push([kind, start, end]);
}
function lineRanges(path, spec) {
  for (const piece of spec.split(',')) {
    const [a, b = a] = piece.split('-').map(Number);
    add(path, 'line', a, b);
  }
}
for (const [path, ranges] of table('skill-decisions.tsv')) lineRanges(path, ranges);
for (const [ranges] of table('index-claims.tsv')) lineRanges('LLM_README.md', ranges);
for (const [ranges] of table('root-claims.tsv')) lineRanges('AGENTS.md', ranges);
for (const [id, start, end] of table('apply-workflow-ranges.tsv'))
  if (files.has(id)) add(files.get(id)[2], 'bytes', +start, +end);
const selected = [];
const blobs = new Map();
for (const [id, first, last, low, high, kind, basis] of table('claims.tsv.gz')) {
  if (kind !== 'X' || !files.has(id)) continue;
  const row = files.get(id),
    path = row[2];
  if (
    (covered.get(path) ?? []).some(([what, a, b]) =>
      what === 'line' ? +first <= b && +last >= a : +low >= a && +high <= b,
    )
  )
    continue;
  if (!blobs.has(path)) {
    const buf = execFileSync('git', ['show', baseline + ':' + path]);
    assert.equal(
      execFileSync('git', ['rev-parse', baseline + ':' + path])
        .toString()
        .trim(),
      row[4],
    );
    blobs.set(path, buf);
  }
  selected.push({
    key: id + ':' + low + '-' + high,
    path,
    first: +first,
    basis,
    wording: blobs.get(path).subarray(+low, +high).toString().trim(),
  });
}
assert.equal(
  digest(selected.map((r) => r.key + '\n').join('')),
  '4760b6bf07101e1a4aaf5ebfa5565bdd16dd04236a14f66371f835d7246a521c',
);
const examples = [
  ...new Set(selected.filter((r) => r.basis === 'example-line').map((r) => r.wording)),
].sort((a, b) => Buffer.compare(Buffer.from(a), Buffer.from(b)));
assert.equal(
  digest(examples.join('\n') + '\n'),
  '4e67aed6e8c108aa5967beb10009c6b6492ffaf74b7de73de0242181aa2956c8',
);
const ord = new Map(examples.map((text, i) => [text, i + 1]));
// The byte-order digest above fixes these reviewed excerpts and prevents shifted ordinals.
const readings = new Map();
function group(spec, reading) {
  for (const piece of spec.split(',')) {
    const [a, b = a] = piece.split('-').map(Number);
    for (let i = a; i <= b; i++) {
      assert.ok(!readings.has(i), 'Overlapping reading ' + i);
      readings.set(i, reading);
    }
  }
}
group('223,226', 'masked-failure-repaired');
group('1-2', 'powershell-examples-retired');
group('3,51', 'configuration-or-template-label');
group('4-11,222,309-313,322-326,331,339-341', 'workflow-or-profile-assertion');
group(
  '12-46,48-50,52-55,57,67-69,75-83,88-90,125-129,139,150-153,157,161-163,174-176,208,216-220,262-265',
  'output-or-artifact-template',
);
group(
  '47,56,70-71,109-110,112-114,116,120,122,132,136-138,141-142,145-149,154-156,158-160,166,168,170,179-180,186-191,203-204,206-207,211-215,221,253-254,257-258,332',
  'learner-or-agent-guidance',
);
group(
  '58-66,91-92,130,135,140,169,172-173,177,181,196,199-202,240-252,255-256,259-261,266,299-308,314-321,327-330,333-338,342-356',
  'illustrative-layout-or-dialogue',
);
group('72-74', 'hypothetical-product-constraint');
group(
  '84-87,93-104,106-107,143-144,197-198,267-274,277-278,281-290,293-294,297-298',
  'provider-route-reference',
);
group('105,275-276,291-292', 'ff-scope-reading');
group(
  '108,111,115,117-119,121,123-124,131,133-134,164-165,167,171,178,182-185,205,209-210',
  'reported-or-modelled-workflow-state',
);
group('192-195,279-280,295-296', 'unshipped-provider-route-repaired');
group('224-225', 'archive-filesystem-operation');
group('227,235-236', 'state-changing-openspec-command');
group('228-231,233-234,237-239', 'read-only-openspec-command');
group('232', 'schema-specific-id-repaired');
assert.equal(readings.size, examples.length);
const logic = {
  'powershell-examples-retired': [
    'M',
    'commented alternative removed; no PowerShell execution',
    'source',
  ],
  'masked-failure-repaired': [
    'M',
    'watched-negative',
    'tools/tool-workflows/src/workflows.test.ts',
  ],
  'configuration-or-template-label': ['X', 'template', 'source'],
  'workflow-or-profile-assertion': ['U', 'scenario-specific; behavior not established', 'source'],
  'output-or-artifact-template': ['X', 'template or requested output shape', 'source'],
  'learner-or-agent-guidance': ['J', 'judgment or suggested interaction', 'source'],
  'illustrative-layout-or-dialogue': ['X', 'illustration; no execution', 'source'],
  'hypothetical-product-constraint': ['X', 'example requirement; not adopted policy', 'source'],
  'provider-route-reference': ['M', 'route target inspected; invocation not performed', 'provider'],
  'ff-scope-reading': [
    'M',
    'apply-prerequisite closure; not every schema artifact',
    'tools/tool-workflows/src/required-artifacts.ts',
  ],
  'reported-or-modelled-workflow-state': [
    'U',
    'illustrated state; actual candidate must supply evidence',
    'source',
  ],
  'unshipped-provider-route-repaired': [
    'M',
    'prior route absent; checked installed onboarding',
    'tools/tool-workflows/src/workflows.test.ts',
  ],
  'archive-filesystem-operation': ['M', 'example mutates files; no archive performed', 'source'],
  'state-changing-openspec-command': [
    'M',
    'native command; only disposable new-change executed',
    'native',
  ],
  'read-only-openspec-command': [
    'M',
    'native command; see probe outcome for exact scope',
    'native',
  ],
  'schema-specific-id-repaired': [
    'M',
    'fails on default schema; two ready IDs checked',
    'tools/tool-workflows/src/cli.integration.test.ts',
  ],
};
function attribute(row) {
  const { wording: t, path, basis, first } = row;
  const here = path + ':' + first;
  if (basis === 'example-line') {
    const kind = readings.get(ord.get(t));
    const [cls, status, witness] = logic[kind];
    let owner = witness === 'source' ? here : witness;
    if (witness === 'native') owner = 'tools/tool-workflows/src/cli.integration.test.ts';
    if (witness === 'provider') {
      const named = t.match(/\/(openspec-[a-z-]+|opsx:[a-z-]+)/)?.[1];
      assert.ok(named, t);
      owner = named.startsWith('opsx:')
        ? '.claude/commands/opsx/' + named.slice(5) + '.md'
        : '.agents/skills/' + named + '/SKILL.md';
      execFileSync('git', ['cat-file', '-e', baseline + ':' + owner]);
    }
    return [cls, kind, status, owner, ord.get(t)];
  }
  if (basis === 'fence-marker') return ['X', 'fence-marker', 'format boundary', here, '-'];
  if (basis === 'structured-input') {
    if (
      t === 'allowed-tools: Bash(openspec:*)' ||
      t === 'disable-model-invocation: true' ||
      t === 'allow_implicit_invocation: false'
    )
      return [
        'M',
        'tool-or-invocation-policy',
        'declared permission or invocation policy; no provider execution',
        here,
        '-',
      ];
    if (/^(?:display_name|name|tags|category):/.test(t) || t === 'agents')
      return [
        'M',
        'discovery-metadata',
        'identifier or catalog metadata; provider behavior not replayed',
        here,
        '-',
      ];
    return [
      'X',
      'descriptive-or-structural-metadata',
      'schema envelope, provenance or compatibility declaration',
      here,
      '-',
    ];
  }
  assert.equal(basis, 'markup-or-heading');
  if (/^(?:---|\*\*\*|\|[ |:-]+\|)$/.test(t))
    return ['X', 'markdown-structural-delimiter', 'horizontal or table delimiter', here, '-'];
  if (path.endsWith('.yaml')) {
    if (path.endsWith('/execution.yaml'))
      return [
        'U',
        'execution-profile-comment',
        'proposed design commentary in YAML; not a parsed setting',
        here,
        '-',
      ];
    if (/Proof:|failed on|reported tasks ready|Expected:|^# "blocked"/.test(t))
      return ['H', 'schema-probe-comment', 'historical diagnostic or proof attribution', here, '-'];
    return [
      'U',
      'schema-or-config-comment',
      'schema rationale or behavior assertion in YAML commentary',
      here,
      '-',
    ];
  }
  if (
    /^#{1,6} (?:Plan, don.t do|Refer by name|Offer ADRs sparingly|Testing strategy: replace, don.t layer|Use |Keep |Ask |Do not |Never |Always )/i.test(
      t,
    )
  )
    return ['J', 'directive-in-heading', 'heading expresses a judgment or procedure', here, '-'];
  if (/^#{1,6} (?:Scenario|Requirement):/.test(t))
    return [
      'X',
      'example-contract-heading',
      'specification grammar and placeholder; not independent acceptance',
      here,
      '-',
    ];
  if (
    /^#{1,6} (?:Phase [0-9]+:|Step [0-9]+[.:]|Check for context|Chart the map|Present Suggestions|Work through the map|Update CONTEXT|Check current|Create |Gather |Verify |Run )/.test(
      t,
    )
  )
    return [
      'J',
      'procedure-step-heading',
      'workflow step title; bodies determine actual execution',
      here,
      '-',
    ];
  return [
    'X',
    'section-or-example-heading',
    'navigation or output label; no executable command asserted',
    here,
    '-',
  ];
}
const report = ['span\tinitial_basis\tclass\tdisposition\tevidence_status\towner\texample_ordinal'];
const totals = {};
for (const row of selected) {
  const values = attribute(row);
  report.push([row.key, row.basis, ...values].join('\t'));
  totals[values[1]] = (totals[values[1]] ?? 0) + 1;
}
const output = Buffer.from(report.join('\n') + '\n'),
  dest = at('standing-example-ranges.tsv.gz');
if (process.argv[2] === '--write') writeFileSync(dest, gzipSync(output));
else {
  assert.equal(process.argv.length, 2);
  assert.ok(gunzipSync(readFileSync(dest)).equals(output), 'Standing example review differs');
}
process.stdout.write(
  JSON.stringify({ count: selected.length, examples: examples.length, totals }) + '\n',
);
