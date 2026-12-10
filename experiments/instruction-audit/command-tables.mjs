import console from 'node:console';
import process from 'node:process';
import { Buffer } from 'node:buffer';
import assert from 'node:assert/strict';
import { projectCommandRuns } from './command-runs.mjs';
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fromMarkdown } from 'mdast-util-from-markdown';
import { gfmTableFromMarkdown } from 'mdast-util-gfm-table';
import { gfmTable } from 'micromark-extension-gfm-table';

const folder = import.meta.dir;
const root = join(folder, '../..');
const { baseline } = JSON.parse(readFileSync(join(folder, 'protocol.json')));
const grammar = { extensions: [gfmTable()], mdastExtensions: [gfmTableFromMarkdown()] };
const ledger = readFileSync(
  join(root, 'tools/tool-devsync/fixtures/historical-command-tables.tsv'),
  'utf8',
)
  .trimEnd()
  .split('\n')
  .slice(1)
  .map((line) => line.split('\t'));
const byPath = Map.groupBy(ledger, (row) => row[1]);
const content = (node) => node.value ?? node.children.map(content).join('');

function commandTables(path, original) {
  const entries = byPath.get(path) ?? [];
  if (!entries.length) return [];
  const source = fromMarkdown(original, grammar);
  return entries.map(([, , first, last, count, sha]) => {
    const table = source.children.find(
      (node) => node.type === 'table' && node.position.start.line === +first,
    );
    assert(table, path + ' has no table at ' + first);
    assert.equal(table.position.end.line, +last);
    const [header, ...body] = table.children;
    assert.match(
      header.children.map(content).join('|'),
      /^Command\|(?:Observed )?(?:result|outcome|output)$/i,
    );
    assert.equal(body.length, +count);
    const cells = body.map((row) => {
      assert.equal(row.children.length, 2);
      return row.children.map((cell) => {
        assert(cell.children.length > 0);
        return original.slice(
          cell.children[0].position.start.offset,
          cell.children.at(-1).position.end.offset,
        );
      });
    });
    const raw = original.slice(table.position.start.offset, table.position.end.offset);
    assert.equal(createHash('sha256').update(raw).digest('hex'), sha);
    const link =
      '[Recorded command outcomes (' +
      count +
      ')](https://github.com/Prosperous-Unification/puni-00/blob/' +
      baseline +
      '/' +
      path +
      '?plain=1#L' +
      first +
      '-L' +
      last +
      ')';
    return { raw, link, cells, first: +first };
  });
}

/** Compose reviewed substitutions with earlier disjoint changes to the same report. */
export function withCommandTables(path, original, previous) {
  for (const { raw, link } of commandTables(path, original)) {
    assert(
      previous.includes(raw) && previous.indexOf(raw) === previous.lastIndexOf(raw),
      'Missing or repeated historical table in ' + path,
    );
    previous = previous.replace(raw, () => link);
  }
  return previous;
}

if (import.meta.main) {
  const mode = process.argv[2];
  assert(['--write', '--verify', '--rows'].includes(mode));
  const faults = new Set(
    readFileSync(join(root, 'tools/tool-devsync/fixtures/historical-fault-tables.tsv'), 'utf8')
      .trimEnd()
      .split('\n')
      .slice(1)
      .map((line) => line.split('\t')[0]),
  );
  let bytes = 0,
    rows = 0;
  if (mode === '--rows') console.log('path\trow_line\tcommand\tobserved');
  for (const path of byPath.keys()) {
    const original = execFileSync('git', ['show', baseline + ':' + path], {
      cwd: root,
      encoding: 'utf8',
    });
    const current = readFileSync(join(root, path), 'utf8');
    let restored = await projectCommandRuns(path, original, current, true);
    const tables = commandTables(path, original);
    for (const { raw, link, cells, first } of tables) {
      if (mode === '--rows')
        cells.forEach(([command, observed], i) =>
          console.log(
            [path, first + i + 2, JSON.stringify(command), JSON.stringify(observed)].join('\t'),
          ),
        );
      bytes += Buffer.byteLength(raw) - Buffer.byteLength(link);
      rows += cells.length;
      if (restored.includes(link)) {
        assert.equal(restored.indexOf(link), restored.lastIndexOf(link));
        restored = restored.replace(link, () => raw);
      } else if (mode === '--verify') throw Error('Missing command receipt in ' + path);
    }
    // The fault-table replay separately verifies the complete bytes of a report
    // with both kinds of edit, including the section and order of each link.
    if (!faults.has(path.split('/')[2])) assert.equal(restored === original, true, path);
    const revised = await projectCommandRuns(
      path,
      original,
      withCommandTables(path, original, restored),
    );
    if (mode === '--write') writeFileSync(join(root, path), revised);
    else if (mode === '--verify') assert.equal(current === revised, true, path);
  }
  if (mode !== '--rows')
    console.log(
      byPath.size,
      'reports',
      ledger.length,
      'tables',
      rows,
      'outcomes',
      bytes,
      'bytes removed',
    );
}
