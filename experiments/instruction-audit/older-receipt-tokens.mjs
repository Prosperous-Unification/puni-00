import console from 'node:console';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { getEncoding } from 'js-tiktoken';
import { historicalFaultTables } from '../../tools/tool-devsync/src/historical-fault-tables.ts';

const root = join(import.meta.dir, '../..');
const fixture = (name) =>
  readFileSync(join(root, 'tools/tool-devsync/fixtures', name), 'utf8')
    .trimEnd()
    .split('\n');
const [revision, ...reports] = fixture('historical-fault-tables.tsv');
const original = (path) =>
  execFileSync('git', ['cat-file', 'blob', revision + ':' + path], {
    cwd: root,
    encoding: 'utf8',
    maxBuffer: 16 * 1024 * 1024,
  });
const encodings = ['cl100k_base', 'o200k_base'].map((rank) => getEncoding(rank));
let linked = 0;
let inline = 0;
function check(path, first, last, rows, label, raw, retained) {
  const link =
    '[Recorded ' +
    label +
    ' (' +
    rows +
    ')](https://github.com/Prosperous-Unification/puni-00/blob/' +
    revision +
    '/' +
    path +
    '?plain=1#L' +
    first +
    '-L' +
    last +
    ')';
  const cheaper = encodings.every(
    (encoding) => encoding.encode(link, [], []).length < encoding.encode(raw, [], []).length,
  );
  assert.equal(cheaper, !retained, path + ':' + first);
  if (cheaper) linked++;
  else inline++;
}
function checkFaultReports(records) {
  for (const report of records) {
    const [change, starts, retained = ''] = report.split('\t');
    const path = 'openspec/changes/' + change + '/verify.md';
    const source = original(path);
    const tables = new Map(
      historicalFaultTables(source).map((table) => [String(table.position.start.line), table]),
    );
    for (const first of starts.split(',')) {
      const { position, rows } = tables.get(first);
      check(
        path,
        first,
        position.end.line,
        rows.length,
        'fault injections',
        source.slice(position.start.offset, position.end.offset),
        retained.split(',').includes(first),
      );
    }
  }
}
checkFaultReports(reports);
for (const line of fixture('historical-command-tables.tsv').slice(1)) {
  const [, path, first, last, rows] = line.split('\t');
  check(
    path,
    first,
    last,
    rows,
    'command outcomes',
    original(path)
      .split('\n')
      .slice(Number(first) - 1, Number(last))
      .join('\n'),
    false,
  );
}
assert.deepEqual({ linked, inline }, { linked: 261, inline: 13 });
const originalLinks = linked;
checkFaultReports(fixture('historical-fault-matrices.tsv'));
console.log({ linked, inline, supplemental: linked - originalLinks });
