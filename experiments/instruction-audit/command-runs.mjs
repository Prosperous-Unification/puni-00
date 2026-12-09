import console from 'node:console';
import process from 'node:process';
import assert from 'node:assert/strict';
import { Buffer } from 'node:buffer';
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { format } from 'prettier';
import { fromMarkdown } from 'mdast-util-from-markdown';
import { gfmTableFromMarkdown } from 'mdast-util-gfm-table';
import { toString } from 'mdast-util-to-string';
import { gfmTable } from 'micromark-extension-gfm-table';
import { historicalCommandRuns } from '../../tools/tool-devsync/src/historical-command-runs.ts';

const root = join(import.meta.dir, '../..');
const { baseline } = JSON.parse(readFileSync(join(import.meta.dir, 'protocol.json'), 'utf8'));
const grammar = { extensions: [gfmTable()], mdastExtensions: [gfmTableFromMarkdown()] };

function verifyRows(edit, path) {
  const [table] = fromMarkdown(edit.raw, grammar).children;
  const [header, ...rows] = table.children;
  const cells = (row) =>
    JSON.stringify(row.children, (key, value) => (key === 'position' ? undefined : value));
  const restored = [];
  for (const node of fromMarkdown(edit.condensed, grammar).children) {
    if (node.type === 'table') {
      const [remainingHeader, ...remaining] = node.children;
      assert.equal(cells(remainingHeader), cells(header));
      restored.push(...remaining.map(cells));
    } else {
      assert.equal(node.type, 'paragraph');
      assert.equal(node.children.length, 1);
      const [link] = node.children;
      assert.equal(link.type, 'link');
      const anchor = /#L(\d+)-L(\d+)$/.exec(link.url);
      assert(anchor);
      const first = Number(anchor[1]),
        last = Number(anchor[2]);
      assert.equal(
        link.url,
        `https://github.com/Prosperous-Unification/puni-00/blob/${baseline}/${path}?plain=1#L${first}-L${last}`,
      );
      assert.equal(link.children[0].value, `Recorded command run (${last - first + 1})`);
      const offset = edit.runs[0].tableFirst + 2;
      restored.push(...rows.slice(first - offset, last - offset + 1).map(cells));
    }
  }
  assert.deepEqual(restored, rows.map(cells), path);
  return rows;
}
const index = new Map(
  readFileSync(join(root, 'tools/tool-devsync/fixtures/historical-command-runs.tsv'), 'utf8')
    .trimEnd()
    .split('\n')
    .slice(1)
    .map((row) => {
      const [change, numbers] = row.split('\t');
      return ['openspec/changes/' + change + '/verify.md', numbers.split(',').map(Number)];
    }),
);

export async function commandTableProjections(path, original, starts = index.get(path)) {
  if (!starts) return [];
  const lines = original.split('\n');
  const byTable = Map.groupBy(historicalCommandRuns(original), (run) => run.tableFirst);
  const edits = [];
  for (const start of starts) {
    const runs = byTable.get(start);
    assert(runs?.length, path + ':' + start);
    const last = runs[0].tableLast;
    let cursor = start + 2;
    const pieces = [];
    const remainingTable = async (until) => {
      if (cursor >= until) return;
      const fragment = [
        ...lines.slice(start - 1, start + 1),
        ...lines.slice(cursor - 1, until - 1),
      ];
      pieces.push((await format(fragment.join('\n'), { parser: 'markdown' })).trimEnd());
    };
    for (const run of runs) {
      await remainingTable(run.first);
      pieces.push(
        `[Recorded command run (${run.last - run.first + 1})](https://github.com/Prosperous-Unification/puni-00/blob/${baseline}/${path}?plain=1#L${run.first}-L${run.last})`,
      );
      cursor = run.last + 1;
    }
    await remainingTable(last + 1);
    edits.push({
      raw: lines.slice(start - 1, last).join('\n'),
      condensed: pieces.join('\n\n'),
      runs,
    });
  }
  return edits;
}

/** Recompose the narrow substitutions when replaying another audit of the same report. */
export async function projectCommandRuns(path, original, current, restore = false) {
  for (const { raw, condensed } of await commandTableProjections(path, original)) {
    const [before, after] = restore ? [condensed, raw] : [raw, condensed];
    assert(
      current.includes(before) && current.indexOf(before) === current.lastIndexOf(before),
      path + ' lost a unique command table',
    );
    current = current.replace(before, () => after);
  }
  return current;
}

export async function restoreCommandRuns(path, current) {
  if (!index.has(path)) return current;
  const original = execFileSync('git', ['cat-file', 'blob', baseline + ':' + path], {
    cwd: root,
    encoding: 'utf8',
    maxBuffer: 16 * 1024 * 1024,
  });
  return Buffer.from(await projectCommandRuns(path, original, current.toString(), true));
}

if (import.meta.main) {
  assert(['--verify', '--rows'].includes(process.argv[2]));
  let tables = 0,
    rows = 0,
    saved = 0;
  for (const path of index.keys()) {
    const original = execFileSync('git', ['cat-file', 'blob', baseline + ':' + path], {
      cwd: root,
      encoding: 'utf8',
      maxBuffer: 16 * 1024 * 1024,
    });
    const current = readFileSync(join(root, path), 'utf8');
    const restored = await projectCommandRuns(path, original, current, true);
    assert.equal(await projectCommandRuns(path, original, restored), current);
    for (const edit of await commandTableProjections(path, original)) {
      const entries = verifyRows(edit, path);
      tables++;
      saved += Buffer.byteLength(edit.raw) - Buffer.byteLength(edit.condensed);
      for (const { first, last } of edit.runs) rows += last - first + 1;
      if (process.argv[2] === '--rows')
        for (const entry of entries) {
          const line = edit.runs[0].tableFirst + entry.position.start.line - 1;
          const archived = edit.runs.some(({ first, last }) => first <= line && line <= last);
          const [command, outcome] = entry.children.map((cell) => toString(cell));
          console.log(JSON.stringify({ path, line, archived, command, outcome }));
        }
    }
  }
  if (process.argv[2] === '--verify') console.log({ reports: index.size, tables, rows, saved });
}
