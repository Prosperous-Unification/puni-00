import assert from 'node:assert/strict';
import { Buffer } from 'node:buffer';
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import process from 'node:process';
import { gzipSync, gunzipSync } from 'node:zlib';

const baseline = '646f8bdd175eeb6d70ae7931bf122c8c55404ec1';
const mapPath = 'docs/findings/root-migration.v1.json';
const frozenMap = blob(baseline, mapPath);
assert.deepEqual(readFileSync(mapPath), frozenMap);
const map = JSON.parse(frozenMap);
const native = 'apps/twilight-structure/twilight-burokrat/cli/src/indexes/root-migration.ts';
const findings = 'docs/findings/README.md';
const blocks = [];
const paths = new Map();
const ids = new Set();
const sourceRows = [
  'file_id\tmarker_start\tpayload_start\tpayload_end\tsource_id\tdestination_anchor\tsource_path\tsource_revision\tsource_blob\tsource_start\tsource_end\tsha256\tcontext',
];
const rangeRows = [
  'file_id\tstart_line\tend_line\tstart_byte\tend_byte\tinitial\tclass\tstatus\tblock_or_owner\tgrade',
];
const write = process.argv.slice(2);
assert.ok(!write.length || (write.length === 1 && write[0] === '--write'));
function git(...args) {
  return execFileSync('git', args);
}
function blob(revision, path) {
  return git('cat-file', 'blob', revision + ':' + path);
}
function ledger(name) {
  return join(import.meta.dir, name);
}
function lines(bytes) {
  return bytes.toString().trimEnd().split('\n').slice(1);
}
function locate(bytes, needle, offset = 0) {
  const position = bytes.indexOf(needle, offset);
  assert.ok(position >= 0, 'missing bytes: ' + String(needle).slice(0, 80));
  return position;
}
const inventory = lines(readFileSync(ledger('files.tsv'))).map((line) => line.split('\t'));
for (const section of map.sources) {
  const [id, , , , oid] = inventory.find(
    (row) => row[1] === 'baseline' && row[2] === section.destinationPath,
  );
  const before = blob(baseline, section.destinationPath);
  assert.equal(
    git('rev-parse', baseline + ':' + section.destinationPath)
      .toString()
      .trim(),
    oid,
  );
  paths.set(id, before);
  const current = readFileSync(section.destinationPath);
  assert.equal(
    git('rev-parse', section.sourceRevision + ':' + section.sourcePath)
      .toString()
      .trim(),
    section.sourceBlob,
  );
  const history = blob(section.sourceRevision, section.sourcePath);
  const heading = Buffer.from('## ' + section.sourceHeading);
  const start = locate(history, Buffer.concat([heading, Buffer.from('\n')]));
  assert.ok(start === 0 || history[start - 1] === 10);
  const next = history.indexOf('\n## ', start + heading.length);
  const sectionBytes = history.subarray(start, next < 0 ? history.length : next);
  const paragraphs = sectionBytes.toString().trimEnd().split(/\n\n+/);
  assert.equal(paragraphs.length, section.blocks.length);
  let cursor = start;
  for (const [i, entry] of section.blocks.entries()) {
    assert.equal(i, entry.locator.kind === 'heading' ? 0 : entry.locator.ordinal);
    const payload = Buffer.from(paragraphs[i]);
    const original = locate(history, payload, cursor);
    cursor = original + payload.length;
    assert.ok(cursor <= start + sectionBytes.length);
    assert.equal(createHash('sha256').update(payload).digest('hex'), entry.sha256);
    const marker = Buffer.from(
      '<a id="' +
        entry.destinationAnchor +
        '"></a>\n<!-- root-source:' +
        entry.sourceId +
        ' -->\n\n',
    );
    const mark = locate(before, marker);
    for (const candidate of [before, current]) {
      const at = locate(candidate, marker);
      assert.equal(candidate.indexOf(marker, at + 1), -1);
      const lo = at + marker.length;
      assert.ok(candidate.subarray(lo, lo + payload.length).equals(payload), entry.sourceId);
      const tail = candidate.subarray(lo + payload.length);
      assert.ok(
        tail.equals(Buffer.from('\n')) || tail.toString('utf8', 0, 9).startsWith('\n\n<a id="'),
      );
    }
    const low = mark + marker.length,
      high = low + payload.length;
    assert.ok(!ids.has(entry.sourceId));
    ids.add(entry.sourceId);
    const context =
      i === 0
        ? 'heading'
        : section.sourceHeading === 'Landmines'
          ? 'historical-operator-guidance'
          : section.sourceHeading === 'Open findings'
            ? 'historical-finding'
            : i === 51
              ? 'historical-r5-instruction'
              : i === 50
                ? 'historical-incident-lesson'
                : 'historical-incident-and-lessons';
    blocks.push({ id, mark, low, high, source: entry.sourceId, context });
    sourceRows.push(
      [
        id,
        mark,
        low,
        high,
        entry.sourceId,
        entry.destinationAnchor,
        section.sourcePath,
        section.sourceRevision,
        section.sourceBlob,
        original,
        cursor,
        entry.sha256,
        context,
      ].join('\t'),
    );
  }
}
assert.equal(map.sources.length, 3);
assert.equal(blocks.length, 58);
assert.equal(paths.size, 2);

function unmapped(id, first, last, original) {
  if (id === '2937' && first >= 22 && first <= 46)
    return [
      'U',
      'throw-matcher-separate-review',
      'docs/findings/checks-that-cannot-fail.md:22',
      'excluded',
    ];
  if ((id === '2940' && first === 3) || [74, 75, 179, 181].includes(first))
    return ['M', 'migration-boundary-enforced', native + ':235', 'qualified'];
  if (id === '2940' && first === 5)
    return ['X', 'historical-count-and-continuation', findings + ':24', 'qualified'];
  if (id === '2937' && first >= 82 && first <= 114)
    return [
      'X',
      'incident-index',
      first < 111 ? findings + ':23' : 'docs/findings/checks-that-cannot-fail.md:' + first,
      'qualified',
    ];
  if (first === 77 || original === 'X') return ['X', 'unmapped-heading', '-', 'qualified'];
  if (first === 79 && last === 79)
    return [
      'J',
      'retain-permanent-incident-keys',
      'docs/findings/checks-that-cannot-fail.md:79',
      'qualified',
    ];
  if (first === 79 || first === 80)
    return [
      'X',
      'incident-key-convention',
      'docs/findings/checks-that-cannot-fail.md:84',
      'qualified',
    ];
  if (first === 17)
    return [
      'J',
      'select-emitted-diagnostic',
      'docs/findings/checks-that-cannot-fail.md:3',
      'qualified',
    ];
  if (first >= 3 && first <= 16)
    return [
      'X',
      'dated-fault-and-interpretation',
      'openspec/changes/twilight-agentic-workflows/verify.md',
      'record',
    ];
  if (first >= 50 && first <= 70)
    return first >= 57 && first <= 62
      ? [
          'U',
          'supported-down-contract-needs-behavior-review',
          'openspec/changes/twilight-agentic-workflows/runtime-authority-design.md',
          'partial',
        ]
      : [
          'X',
          'dated-sqlite-experiment',
          'openspec/changes/twilight-agentic-workflows/verify.md',
          'record',
        ];
  if (first >= 118 && first <= 157)
    return (first >= 134 && first <= 139) || first === 124 || first === 143
      ? [
          'U',
          'cleanup-implementation-or-mixed',
          'docs/findings/checks-that-cannot-fail.md:134',
          'partial',
        ]
      : [
          'X',
          'reported-cleanup-trials-and-limits',
          'docs/findings/checks-that-cannot-fail.md:118',
          'record',
        ];
  if (first >= 161 && first <= 175)
    return first === 168 || first === 169
      ? ['U', 'staged-and-live-checks', 'infra/ansible/tests/gate-host-assertions.py', 'partial']
      : first === 173
        ? ['J', 'select-a-falsifiable-probe', 'AGENTS.md:23', 'qualified']
        : [
            'X',
            'dated-lockout-and-evaluator-trials',
            'openspec/changes/dash-host-jobs/verify.md',
            'record',
          ];
  if (first >= 184 && first <= 211) {
    const owner =
      first < 197
        ? 'apps/twilight-structure/twilight-burokrat/cli/src/policy/release-cli.ts'
        : 'libs/wbs/domain/domain/src/schedule.ts';
    if ([189, 192, 194, 202, 210].includes(first))
      return ['J', 'explicit-retention-or-proof-judgment', owner, 'qualified'];
    return ['U', 'unreachable-check-or-mixed-evidence', owner, 'partial'];
  }
  throw Error('unreviewed ' + id + ':' + first);
}
for (const row of lines(gunzipSync(readFileSync(ledger('claims.tsv.gz'))))) {
  const fields = row.split('\t'),
    [id, first, , rawLow, rawHigh, initial] = fields;
  if (!paths.has(id)) continue;
  const bytes = paths.get(id);
  let lo = Number(rawLow),
    hi = Number(rawHigh);
  assert.ok(hi > lo && hi <= bytes.length);
  while (lo < hi && /\s/.test(String.fromCharCode(bytes[lo])) && bytes[lo] < 128) lo++;
  while (hi > lo && /\s/.test(String.fromCharCode(bytes[hi - 1])) && bytes[hi - 1] < 128) hi--;
  const hit = blocks.find((block) => block.id === id && lo >= block.mark && hi <= block.high);
  let status;
  if (hit) {
    assert.ok(hi <= hit.low || lo >= hit.low, 'mixed marker and quotation');
    status =
      hi <= hit.low
        ? ['X', 'machine-marker', hit.source, 'qualified']
        : ['X', hit.context, hit.source, 'custody'];
  } else {
    assert.ok(
      !blocks.some((block) => block.id === id && lo < block.high && hi > block.mark),
      'crosses block',
    );
    status = unmapped(id, Number(first), Number(fields[2]), initial);
  }
  rangeRows.push([...fields.slice(0, 6), ...status].join('\t'));
}
assert.equal(rangeRows.length - 1, 503);
for (const [name, rows] of [
  ['root-migration-blocks.tsv', sourceRows],
  ['root-migration-ranges.tsv.gz', rangeRows],
]) {
  const rendered = Buffer.from(rows.join('\n') + '\n');
  if (write.length)
    writeFileSync(ledger(name), name.endsWith('.gz') ? gzipSync(rendered) : rendered);
  else
    assert.deepEqual(
      name.endsWith('.gz') ? gunzipSync(readFileSync(ledger(name))) : readFileSync(ledger(name)),
      rendered,
    );
}
process.stdout.write(
  '3 historical sections, 2 destination files, 58 exact blocks, 503 claim ranges\n',
);
