import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import {
  closeSync,
  cpSync,
  openSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import process from 'node:process';
import { gunzipSync } from 'node:zlib';
import { parse } from 'yaml';

const root = resolve(import.meta.dir, '../..');
const study = import.meta.dir;
const baseline = '646f8bdd175eeb6d70ae7931bf122c8c55404ec1';
const bytes = (path) => execFileSync('git', ['show', baseline + ':' + path], { cwd: root });
const hash = (body) => createHash('sha256').update(body).digest('hex');
function tab(path) {
  const compressed = readFileSync(join(study, path));
  const [head, ...rows] = (path.endsWith('.gz') ? gunzipSync(compressed) : compressed)
    .toString()
    .trimEnd()
    .split('\n');
  const fields = head.split('\t');
  return rows.map((row) => {
    const values = row.split('\t');
    assert.equal(values.length, fields.length, row);
    return Object.fromEntries(fields.map((field, index) => [field, values[index]]));
  });
}
function checkRanges() {
  const before = tab('standing-example-ranges.tsv.gz').filter((row) => row.class === 'U');
  const reviewed = tab('standing-refinements.tsv.gz');
  assert.deepEqual(reviewed.map((r) => r.span).sort(), before.map((r) => r.span).sort());
  assert.equal(new Set(reviewed.map((r) => r.span)).size, 215);
  const previous = new Map(before.map((r) => [r.span, r.disposition]));
  const files = new Map(tab('files.tsv').map((r) => [r.file_id, r.path]));
  const blobs = new Map();
  function blob(path) {
    if (!blobs.has(path)) blobs.set(path, bytes(path));
    return blobs.get(path);
  }
  for (const row of reviewed) {
    assert.equal(row.prior_disposition, previous.get(row.span));
    const [, id, lo, hi] = /^(\d+):(\d+)-(\d+)$/.exec(row.span) ?? [];
    assert.ok(files.has(id), row.span);
    assert.equal(hash(blob(files.get(id)).subarray(Number(lo), Number(hi))), row.sha256);
    assert.match(row.class, /^[RMJHXU]$/);
    assert.match(row.grade, /^(whole|partial)$/);
    for (const owner of row.owner.split(';')) {
      const [, path, line] = /^(.+):(\d+)$/.exec(owner) ?? [];
      assert.ok(blob(path).toString().split('\n')[Number(line) - 1]?.trim(), owner);
    }
  }
  return reviewed.length;
}
const scratch = mkdtempSync(join(tmpdir(), 'standing-refinement-'));
const cli = join(root, 'node_modules/@fission-ai/openspec/bin/openspec.js');
function run(code, ...args) {
  const capture = join(scratch, 'native-stdout');
  const diagnostic = join(scratch, 'native-stderr');
  const out = openSync(capture, 'w'),
    err = openSync(diagnostic, 'w');
  let exit;
  try {
    exit = spawnSync(process.execPath, [cli, ...args], {
      cwd: scratch,
      env: { ...process.env, OPENSPEC_TELEMETRY: '0', XDG_CONFIG_HOME: join(scratch, 'xdg') },
      stdio: ['ignore', out, err],
    }).status;
  } finally {
    closeSync(out);
    closeSync(err);
  }
  const stdout = readFileSync(capture, 'utf8');
  assert.equal(
    exit,
    code,
    JSON.stringify({ args, stdout, stderr: readFileSync(diagnostic, 'utf8') }),
  );
  return args.includes('--json') ? JSON.parse(stdout) : stdout.trim();
}
try {
  const reviewed = checkRanges();
  const dir = (path) => join(scratch, path);
  mkdirSync(dir('openspec/changes'), { recursive: true });
  mkdirSync(dir('openspec/specs'), { recursive: true });
  execFileSync('git', ['init', '-q'], { cwd: scratch });
  const hooks = dir('actual-hooks');
  mkdirSync(hooks);
  execFileSync('git', ['config', 'core.hooksPath', hooks], { cwd: scratch });
  for (const schema of ['twilight-v1', 'sdd-plus-superpowers'])
    cpSync(join(root, 'openspec/schemas', schema), dir('openspec/schemas/' + schema), {
      recursive: true,
    });
  assert.equal(run(0, '--version'), '1.14.3');
  writeFileSync(
    dir('openspec/config.yaml'),
    'schema: twilight-v1\nrules:\n  design:\n    - DISTINCT-GLOBAL-RULE\n',
  );
  run(0, 'new', 'change', 'twilight');
  const fetch = (cmd, ...args) => run(0, cmd, ...args, '--change', 'twilight', '--json');
  const status = fetch('status');
  const design = fetch('instructions', 'design');
  assert.deepEqual(design.rules, ['DISTINCT-GLOBAL-RULE']);
  const path = 'openspec/schemas/twilight-v1/execution.yaml';
  const original = bytes(path).toString();
  const plain = original
    .split('\n')
    .filter((s) => !/^\s*#/.test(s))
    .join('\n');
  assert.deepEqual(parse(original), parse(plain));
  assert.notEqual(hash(original), hash(plain));
  assert.equal(parse(original).version, 10);
  for (const replacement of [plain, '[malformed\n', null]) {
    if (replacement === null) rmSync(dir(path));
    else writeFileSync(dir(path), replacement);
    assert.deepEqual(fetch('status'), status);
    assert.deepEqual(fetch('instructions', 'design'), design);
  }
  const template = dir('openspec/schemas/twilight-v1/templates/design.md');
  writeFileSync(template, readFileSync(template, 'utf8') + '\nDISTINCT-LOCAL-TEMPLATE\n');
  const observed = fetch('instructions', 'design');
  assert.match(observed.template, /DISTINCT-LOCAL-TEMPLATE/);
  assert.deepEqual(observed.rules, design.rules);
  run(0, 'new', 'change', 'plus', '--schema', 'sdd-plus-superpowers');
  const plus = run(0, 'status', '--change', 'plus', '--json');
  for (const [id, requires] of Object.entries({
    brainstorm: [],
    proposal: ['brainstorm'],
    design: ['brainstorm'],
    specs: ['proposal'],
    tasks: ['specs'],
    plan: ['tasks'],
    verify: ['plan'],
  })) {
    assert.deepEqual(plus.artifacts.find((r) => r.id === id)?.requires, requires, id);
  }
  assert.equal(plus.artifacts.find((r) => r.status === 'ready').id, 'brainstorm');
  assert.deepEqual(readdirSync(dir('openspec/changes/plus')), ['.openspec.yaml']);
  assert.deepEqual(
    run(0, 'instructions', 'design', '--change', 'plus', '--json').rules,
    design.rules,
  );
  // Use a real passing published validation command as well as a failing malformed delta.
  const delta =
    '## ADDED Requirements\n\n### Requirement: Check\nThe system SHALL report readiness.\n\n#### Scenario: Asked\n- **WHEN** requested\n- **THEN** readiness is reported\n';
  for (const name of ['twilight', 'plus']) {
    const folder = dir('openspec/changes/' + name + '/specs/probe');
    mkdirSync(folder, { recursive: true });
    writeFileSync(join(folder, 'spec.md'), delta);
  }
  assert.equal(run(0, 'validate', '--all', '--json').summary.totals.passed, 2);
  assert.deepEqual(readdirSync(hooks), []);
  const doc = dir('openspec/changes/plus/proposal.md');
  writeFileSync(doc, '## Why\n\nA.\n\n## What Changes\n\nReturn status.\n');
  assert.equal(run(0, 'validate', '--all', '--json').summary.totals.passed, 2);
  const spec = dir('openspec/changes/plus/specs/probe/spec.md');
  writeFileSync(spec, delta.replace('SHALL', 'should'));
  assert.equal(run(0, 'validate', '--all', '--json').summary.totals.passed, 2);
  assert.equal(run(1, 'validate', '--all', '--strict', '--json').summary.totals.failed, 1);
  writeFileSync(dir('openspec/changes/plus/specs/probe/spec.md'), delta.split('#### Scenario:')[0]);
  assert.equal(run(1, 'validate', '--all', '--json').summary.totals.failed, 1);
  assert.deepEqual(readdirSync(hooks), []);
  process.stdout.write(
    reviewed +
      ' byte ranges and baseline owners verified. OpenSpec 1.14.3: three execution-file perturbations preserved status and design instructions; template sentinel changed instructions; global rule crossed two schemas; 2 valid changes passed, one missing scenario failed; zero hooks installed.\n',
  );
} finally {
  rmSync(scratch, { recursive: true, force: true });
}
