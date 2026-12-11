import assert from 'node:assert/strict';
import { Buffer } from 'node:buffer';
import { execFileSync } from 'node:child_process';
import console from 'node:console';
import { join } from 'node:path';
import process from 'node:process';

import { stdout, write } from 'bun';
import { fromMarkdown } from 'mdast-util-from-markdown';
import { gfmTableFromMarkdown } from 'mdast-util-gfm-table';
import { toString } from 'mdast-util-to-string';
import { gfmTable } from 'micromark-extension-gfm-table';

import { readIndexedJournal } from '../../tools/tool-devsync/src/historical-journal-location.ts';

const root = join(import.meta.dir, '../..');
const change = 'wbs-work-packages';
const journal = `openspec/changes/${change}/verify.md`;
const revision = 'f553511cd7b0c9aecc13b1a88f7743e118e953ca';
const historicalUrl = `https://github.com/Prosperous-Unification/puni-00/blob/${revision}/${journal}?plain=1`;
const starts = new Set([
  24, 1851, 1870, 1902, 1933, 1953, 1969, 1994, 2011, 2045, 2065, 2116, 2136, 2167, 2218, 2240,
  2280, 2405, 2424, 2447, 2491, 2513, 2535, 2562, 3119, 3159, 3186, 3222, 3252,
]);
const grammar = { extensions: [gfmTable()], mdastExtensions: [gfmTableFromMarkdown()] };
const labelPrefix = 'Recorded Work Package checks';

export function readOriginal() {
  return execFileSync('git', ['--no-replace-objects', 'show', `${revision}:${journal}`], {
    cwd: root,
    encoding: 'utf8',
  });
}

function selections(source) {
  const selected = [];
  let heading = '';
  for (const node of fromMarkdown(source, grammar).children) {
    if (node.type === 'heading') heading = toString(node);
    const span = node.position;
    if (node.type !== 'table' || !span || !starts.has(span.start.line)) continue;
    const [header, ...rows] = node.children;
    const width = header.children.length;
    assert.ok(heading && rows.length > 0 && width > 1, String(span.start.line));
    assert.ok(
      rows.every((row) => row.children.length === width),
      String(span.start.line),
    );
    const label = `${labelPrefix} (${rows.length} rows)`;
    const url = `${historicalUrl}#L${span.start.line}-L${span.end.line}`;
    selected.push({ heading, label, url, span, rows: rows.length });
  }
  assert.equal(selected.length, starts.size);
  return selected;
}

export function renderJournal(original) {
  let text = original;
  for (const { label, url, span } of selections(original).reverse()) {
    text = text.slice(0, span.start.offset) + `[${label}](${url})` + text.slice(span.end.offset);
  }
  return text;
}

export function verifyJournal(original, current) {
  const selected = selections(original);
  const links = [];
  let heading = '';
  for (const node of fromMarkdown(current).children) {
    if (node.type === 'heading') heading = toString(node);
    if (node.type !== 'paragraph' || node.children.length !== 1) continue;
    const [link] = node.children;
    if (link.type !== 'link') continue;
    const label = toString(link);
    if (label.startsWith(labelPrefix)) links.push({ heading, label, url: link.url });
  }
  assert.deepEqual(
    links,
    selected.map(({ heading, label, url }) => ({ heading, label, url })),
  );
  return {
    tables: links.length,
    rows: selected.reduce((sum, table) => sum + table.rows, 0),
    bytesRemoved: Buffer.byteLength(original) - Buffer.byteLength(renderJournal(original)),
  };
}

if (import.meta.main) {
  const original = readOriginal();
  if (process.argv.length === 3 && process.argv[2] === '--render') {
    await write(stdout, renderJournal(original));
  } else {
    assert.equal(process.argv.length, 2);
    const report = readIndexedJournal(root, change, `[${labelPrefix} (`);
    console.log(JSON.stringify(verifyJournal(original, report.body)));
  }
}
