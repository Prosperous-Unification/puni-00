import console from 'node:console';
import assert from 'node:assert/strict';
import { Buffer } from 'node:buffer';
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { getEncoding } from 'js-tiktoken';
import { commandTableProjections } from './command-runs.mjs';

const local = (name) => readFileSync(join(import.meta.dir, name), 'utf8');
const registration = JSON.parse(local('command-run-token-protocol.json'));
const observed = JSON.parse(local('command-run-token-results.json'));
const scores = local('command-run-token-scores.tsv')
  .trimEnd()
  .split('\n')
  .slice(1)
  .map((row) => row.split('\t'));
const root = join(import.meta.dir, '../..');
const { baseline } = JSON.parse(local('protocol.json'));
const tables = [];
for (const [path, rows] of Map.groupBy(scores, (row) => row[0])) {
  const source = execFileSync('git', ['cat-file', 'blob', baseline + ':' + path], {
    cwd: root,
    encoding: 'utf8',
    maxBuffer: 16 * 1024 * 1024,
  });
  const edits = await commandTableProjections(
    path,
    source,
    rows.map((row) => Number(row[1])),
  );
  for (const [i, edit] of edits.entries())
    tables.push({
      path,
      start: edit.runs[0].tableFirst,
      original: edit.raw,
      compact: edit.condensed,
      scores: rows[i],
    });
}
assert.equal(tables.length, registration.tables);
tables.sort((a, b) => (a.path < b.path ? -1 : a.path > b.path ? 1 : a.start - b.start));
const payloads = {
  original: registration.prefix,
  compact: registration.prefix,
  shipped: registration.prefix,
};
const selected = [];
for (const table of tables) {
  const prefix = '\n' + table.path + '#L' + table.start + '\n\n';
  const use = table.scores[6] === 'use';
  if (use) selected.push(table.path + ':' + table.start);
  for (const variant of Object.keys(payloads)) {
    const field = variant === 'shipped' ? (use ? 'compact' : 'original') : variant;
    payloads[variant] += prefix + table[field] + '\n';
  }
}
const active = readFileSync(
  join(root, 'tools/tool-devsync/fixtures/historical-command-runs.tsv'),
  'utf8',
)
  .trimEnd()
  .split('\n')
  .slice(1)
  .flatMap((line) => {
    const [change, numbers] = line.split('\t');
    return numbers.split(',').map((n) => 'openspec/changes/' + change + '/verify.md:' + n);
  });
assert.deepEqual(selected, active);
assert.equal(selected.length, observed.selectedTables);
for (const [variant, payload] of Object.entries(payloads)) {
  const expected =
    variant === 'shipped'
      ? { bytes: observed.finalBytes, sha256: observed.finalSha256 }
      : registration.inputs[variant];
  assert.equal(createHash('sha256').update(payload).digest('hex'), expected.sha256);
  assert.equal(Buffer.byteLength(payload), expected.bytes);
}
const ranks = ['cl100k_base', 'o200k_base'];
const keep = new Map(tables.map((t) => [t, true]));
for (const [i, rank] of ranks.entries()) {
  const enc = getEncoding(rank);
  const length = (text) => enc.encode(text, [], []).length;
  for (const table of tables) {
    const before = length(table.original),
      after = length(table.compact);
    assert.deepEqual([before, after], table.scores.slice(2 + 2 * i, 4 + 2 * i).map(Number));
    keep.set(table, keep.get(table) && after < before);
  }
  for (const [variant, payload] of Object.entries(payloads))
    assert.equal(length(payload), observed.ranks[rank][variant]);
  assert(observed.ranks[rank].compact < observed.ranks[rank].original);
}
for (const table of tables) assert.equal(keep.get(table), table.scores[6] === 'use');
console.log(observed);
