import console from 'node:console';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import {
  mkdtempSync,
  readFileSync,
  realpathSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { gunzipSync } from 'node:zlib';

const root = resolve(import.meta.dir, '../..');
const file = 'libs/wbs/domain/contracts/src/commands/definitions.ts';
const scratch = mkdtempSync(join(tmpdir(), 'plan-command-kinds-'));
const baseline = '646f8bdd175eeb6d70ae7931bf122c8c55404ec1';
const changes = [
  ['add-work-item-statuses', 'd0154814d05d633fe9ac8cc65c0e08f5335fb8fd', []],
  ['estimate-units', 'c504639bbcaee8ef52345df3d1c55513691a3332', []],
  [
    'step-node-attempts',
    'c9bde993bf3737c85fe0c3f8a9f9eb2ab226112d',
    ['endAttempt', 'removeAttempt', 'startAttempt'],
  ],
];

async function loadKinds(revision) {
  const sha = execFileSync('git', ['rev-parse', revision + '^{commit}'], {
    cwd: root,
    encoding: 'utf8',
  }).trim();
  const source = execFileSync('git', ['show', sha + ':' + file], { cwd: root });
  const target = join(scratch, sha + '.ts');
  writeFileSync(target, source);
  const { PLAN_COMMAND_KINDS, commandDefinitions } = await import(pathToFileURL(target).href);
  const schemaKinds = Object.values(commandDefinitions).map(
    (definition) => definition.schema.toJsonSchema().properties.kind.const,
  );
  assert.deepEqual([...PLAN_COMMAND_KINDS].sort(), schemaKinds.sort());
  return new Set(PLAN_COMMAND_KINDS);
}

try {
  symlinkSync(realpathSync(join(root, 'node_modules')), join(scratch, 'node_modules'), 'dir');
  for (const [change, revision, added] of changes) {
    const before = await loadKinds(revision + '^');
    const after = await loadKinds(revision);
    const difference = [...after].filter((kind) => !before.has(kind)).sort();
    assert.deepEqual(difference, added, change);
    assert.deepEqual(
      [...before].filter((kind) => !after.has(kind)),
      [],
      change,
    );
    console.log(change, before.size, after.size, JSON.stringify(difference));
  }
  const atAudit = await loadKinds(baseline);
  assert.equal(atAudit.has('applySizeTemplate'), false);
  console.log('measures-vocabulary-and-size-templates', 'absent at audit baseline', atAudit.size);
} finally {
  rmSync(scratch, { recursive: true, force: true });
}

const report = 'openspec/changes/plan-command-registry/verify.md';
const reportRevision = 'e13d884b21cf62996c8aa24414a0819c564b1768';
const original = execFileSync('git', ['show', reportRevision + ':' + report], { cwd: root });
const condensed = readFileSync(join(root, report), 'utf8');
const sections = gunzipSync(readFileSync(join(import.meta.dir, 'command-registry-journal.tsv.gz')))
  .toString()
  .trimEnd()
  .split('\n')
  .slice(1);
let end = original.indexOf('## Current path map\n');
let nextLine = original.subarray(0, end).toString().split('\n').length;
assert.ok(end > 0);
for (const row of sections) {
  const [, start, stop, first, last, depth, heading, hash] = row.split('\t');
  assert.equal(Number(start), end);
  assert.equal(Number(first), nextLine);
  end = Number(stop);
  const bytes = original.subarray(Number(start), end);
  const text = bytes.toString();
  nextLine += text.split('\n').length - 1;
  assert.equal(Number(last), nextLine - 1);
  assert.equal(createHash('sha256').update(bytes).digest('hex'), hash);
  assert.ok(text.startsWith('#'.repeat(Number(depth)) + ' ' + heading + '\n'));
  const link =
    'https://github.com/Prosperous-Unification/puni-00/blob/' +
    reportRevision +
    '/' +
    report +
    '#L' +
    first +
    '-L' +
    last;
  assert.ok(
    condensed.includes('#'.repeat(Number(depth)) + ' [' + heading + '](' + link + ')'),
    heading,
  );
}
const integration = original.subarray(end).toString();
assert.ok(integration.startsWith('## Current-main integration and host gate'));
assert.ok(condensed.endsWith(integration));
console.log(
  'Historical sections verified against their Git blobs and line links:',
  sections.length,
);
