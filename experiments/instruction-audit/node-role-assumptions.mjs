import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import console from 'node:console';
import process from 'node:process';

import { fromMarkdown } from 'mdast-util-from-markdown';
import { gfmTableFromMarkdown } from 'mdast-util-gfm-table';
import { toString } from 'mdast-util-to-string';
import { gfmTable } from 'micromark-extension-gfm-table';

const root = join(import.meta.dir, '../..');
const design = 'openspec/changes/separate-node-roles/design.md';
const revision = 'aafa40fcf0b97ade1f57f3da11103c1686a1d32f';
const options = { extensions: [gfmTable()], mdastExtensions: [gfmTableFromMarkdown()] };
const original = execFileSync('git', ['--no-replace-objects', 'show', `${revision}:${design}`], {
  cwd: root,
  encoding: 'utf8',
});
const current = readFileSync(resolve(root, process.argv[2] ?? design), 'utf8');

function assumptions(source) {
  const nodes = fromMarkdown(source, options).children;
  const start = nodes.findIndex(
    (node) => node.type === 'heading' && node.depth === 2 && toString(node) === 'Assumptions',
  );
  assert.notEqual(start, -1, 'No Assumptions heading');
  const end = nodes.findIndex((node, index) => index > start && node.type === 'heading');
  assert.ok(end > start, 'No heading follows the assumptions');
  const section = nodes.slice(start + 1, end);
  const tables = section.filter((node) => node.type === 'table');
  assert.equal(tables.length, 1, 'Expected one assumptions table');
  return { nodes: section, table: tables[0] };
}

const before = assumptions(original);
const after = assumptions(current);
const sourcePosition = before.table.position;
const url = `https://github.com/Prosperous-Unification/puni-00/blob/${revision}/${design}?plain=1#L${sourcePosition.start.line}-L${sourcePosition.end.line}`;
const links = after.nodes
  .flatMap((node) => node.children ?? [])
  .filter((node) => node.type === 'link');
assert.equal(
  links.filter((link) => link.url === url).length,
  1,
  'Original alternatives link differs',
);
const oldRows = before.table.children.map((row) => row.children);
const newRows = after.table.children.map((row) => row.children);
assert.equal(oldRows.length, 45);
assert.equal(newRows.length, oldRows.length);
function originalCells(source, cells) {
  return cells.map(({ position }) =>
    source.slice(position.start.offset, position.end.offset).trim(),
  );
}
for (const [index, row] of oldRows.entries()) {
  const selected = newRows[index];
  assert.equal(row.length, 3);
  assert.equal(selected.length, 2);
  assert.deepEqual(
    originalCells(current, selected).map((cell) => cell.replace(/^\|\s*|\s*\|$/g, '')),
    originalCells(original, row.slice(0, 2)).map((cell) => cell.replace(/^\|\s*|\s*\|$/g, '')),
  );
}
console.log(JSON.stringify({ decisions: newRows.length - 1, alternatives: oldRows.length - 1 }));
