import assert from 'node:assert/strict';
import { Buffer } from 'node:buffer';
import { execFileSync } from 'node:child_process';
import console from 'node:console';
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import process from 'node:process';
import { gzipSync, gunzipSync } from 'node:zlib';
import { fromMarkdown } from 'mdast-util-from-markdown';
import { gfmTaskListItemFromMarkdown } from 'mdast-util-gfm-task-list-item';
import { gfmTaskListItem } from 'micromark-extension-gfm-task-list-item';

const here = import.meta.dir;
const files = readFileSync(join(here, 'files.tsv'), 'utf8')
  .trimEnd()
  .split('\n')
  .slice(1)
  .map((line) => line.split('\t'))
  .filter((r) => r[1] === 'baseline');
const candidates = new Map();
const docs = files.filter((r) => r[3].startsWith('100') && r[2].endsWith('.md'));
const docIds = new Set(docs.map((r) => r[0]));
for (const line of gunzipSync(readFileSync(join(here, 'claims.tsv.gz')))
  .toString()
  .split('\n')) {
  const [id, first, last, start, end, initial] = line.split('\t');
  if (initial !== 'U' || !docIds.has(id) || first !== last || Number(end) - Number(start) > 350)
    continue;
  if (!candidates.has(id)) candidates.set(id, new Map());
  const pending = candidates.get(id);
  const number = Number(first);
  if (!pending.has(number)) pending.set(number, []);
  pending.get(number).push([Number(start), Number(end)]);
}
const labels = new Set([
  'Files:',
  'Interfaces:',
  'Goals:',
  'Non-Goals:',
  'Files',
  'Interfaces',
  'Non-Goals',
  'Verification',
  'Evidence',
  'Read first',
  'Stop conditions',
  'File plan',
  'Goal and non-goals',
  'Verified facts',
  'Ready to commit',
  'Out of lane',
  'Slices',
]);
const output = ['file_id\tstart_byte\tend_byte\tfirst_line\tclass\tkind\twitness'];
const kinds = {};
function inspect(id, bytes, pending) {
  const text = bytes.toString('utf8');
  const lines = [0];
  for (let i = bytes.indexOf(10); i >= 0; i = bytes.indexOf(10, i + 1)) lines.push(i + 1);
  function location(p) {
    return lines[p.line - 1] + Buffer.byteLength(text.slice(p.offset - p.column + 1, p.offset));
  }
  const hits = new Map();
  function add(node, end, kind, witness, match, classification = 'X') {
    const start = location(node.position.start);
    for (const [a, b] of pending.get(node.position.start.line) ?? []) {
      if (a < start || b > end || !match(bytes.toString('utf8', a, b))) continue;
      hits.set(a, [id, a, b, node.position.start.line, classification, kind, witness]);
    }
  }
  function walk(node) {
    if (node.type === 'listItem' && node.children.length) {
      const from = node.position.start.offset;
      const point = node.children[0].position.start;
      if (typeof node.checked === 'boolean' && point.line === node.position.start.line) {
        const prefix = /^[-*+] \[[ xX]\] [0-9]+\.(?=[ \t])/.exec(
          text.slice(from, node.position.end.offset),
        );
        if (prefix) {
          const marker = prefix[0];
          add(
            node,
            location(node.position.start) + Buffer.byteLength(marker),
            'recorded checklist state',
            node.checked ? 'GFM checked item' : 'GFM unchecked item',
            (s) => s === marker,
            'H',
          );
        }
      }
      if (
        point.line === node.position.start.line &&
        /^\d{1,9}[.)][ \t]+$/.test(text.slice(from, point.offset))
      ) {
        add(node, location(point), 'list ordinal', 'CommonMark ordered list item', (s) =>
          /^\d{1,9}[.)]$/.test(s.trim()),
        );
      }
    } else if (node.type === 'paragraph' || node.type === 'heading') {
      const kids = node.children;
      const only = kids.length === 1 && kids[0];
      if (only && (only.type === 'strong' || node.type === 'heading')) {
        const content =
          only.type === 'strong' && only.children.length === 1 ? only.children[0] : only;
        if (node.type === 'heading' && content.type === 'text') {
          const numbered = /^\d{1,3}[.)][ \t]+(.+)$/.exec(content.value);
          if (numbered && labels.has(numbered[1])) {
            add(
              node,
              location(node.position.end),
              'numbered section label',
              numbered[1],
              (wording) => wording === numbered[1],
            );
          }
        }
        if (content.type === 'text' && labels.has(content.value)) {
          const original = text.slice(node.position.start.offset, node.position.end.offset);
          add(
            node,
            location(node.position.end),
            'section label',
            content.value,
            (s) => s.trim() === original,
          );
        }
      }
    }
    if (node.children) for (const child of node.children) walk(child);
  }
  walk(
    fromMarkdown(text, {
      extensions: [gfmTaskListItem()],
      mdastExtensions: [gfmTaskListItemFromMarkdown()],
    }),
  );
  return [...hits.values()].sort((a, b) => a[1] - b[1]);
}

// Identical digits inside a fence or sentence carry no list-marker witness.
// Extending an ordinal into its instruction must also withdraw the structural classification.
const sample = Buffer.from(
  '1. Run the check.\n\n```\n1. inside code\n```\n\nVersion 1.\n\n**Files:**\n',
);
const positions = new Map([
  [
    1,
    [
      [0, 2],
      [0, 10],
    ],
  ],
  [4, [[sample.indexOf('1. inside'), sample.indexOf('1. inside') + 2]]],
  [7, [[sample.indexOf('1.\n\n**'), sample.indexOf('1.\n\n**') + 2]]],
  [9, [[sample.indexOf('**Files:**'), sample.indexOf('**Files:**') + 10]]],
]);
assert.deepEqual(
  inspect('fixture', sample, positions).map((row) => [row[1], row[2], row[5]]),
  [
    [0, 2, 'list ordinal'],
    [sample.indexOf('**Files:**'), sample.indexOf('**Files:**') + 10, 'section label'],
  ],
);
const checklist = Buffer.from(
  '- [x] 1. Fix it.\n- [ ] 2. Pending.\n\n```md\n- [x] 3. Example.\n```\n',
);
const checkboxRanges = new Map();
for (const [i, line] of checklist.toString().split('\n').entries()) {
  if (!line.startsWith('- [')) continue;
  const start = checklist.indexOf(line);
  checkboxRanges.set(i + 1, [
    [start, start + 8],
    [start, start + line.length],
  ]);
}
assert.deepEqual(
  inspect('fixture', checklist, checkboxRanges).map((row) => row.slice(4)),
  [
    ['H', 'recorded checklist state', 'GFM checked item'],
    ['H', 'recorded checklist state', 'GFM unchecked item'],
  ],
);
const numbered = Buffer.from(
  '## 2. Read first\n\n2. Read first\n\n## 3. Read first and install\n\n```md\n## 4. Read first\n```\n',
);
const numberedRanges = new Map();
for (const [line, text] of numbered.toString().split('\n').entries()) {
  const offset = text.indexOf('Read first');
  if (offset < 0) continue;
  const start =
    Buffer.byteLength(numbered.toString().split('\n').slice(0, line).join('\n')) +
    (line ? 1 : 0) +
    offset;
  numberedRanges.set(line + 1, [
    [start, start + 10],
    [start - 3, start + 10],
  ]);
}
assert.deepEqual(
  inspect('fixture', numbered, numberedRanges).map((row) => row.slice(1, 6)),
  [[6, 16, 1, 'X', 'numbered section label']],
);
const selected = docs.filter((r) => candidates.has(r[0]));
for (let i = 0; i < selected.length; i += 32) {
  const batch = selected.slice(i, i + 32);
  const pack = execFileSync('git', ['cat-file', '--batch'], {
    input: batch.map((r) => r[4] + '\n').join(''),
    maxBuffer: 128 * 1024 * 1024,
  });
  let offset = 0;
  for (const row of batch) {
    const split = pack.indexOf(10, offset),
      end = split + 1 + Number(row[5]);
    assert.equal(pack.toString('utf8', offset, split), row[4] + ' blob ' + row[5]);
    assert.equal(pack[end], 10);
    for (const entry of inspect(row[0], pack.subarray(split + 1, end), candidates.get(row[0]))) {
      output.push(entry.join('\t'));
      kinds[entry[5]] = (kinds[entry[5]] ?? 0) + 1;
    }
    offset = end + 1;
  }
  assert.equal(offset, pack.length);
}
const receipt = join(here, 'markdown-structure.tsv.gz');
const raw = output.join('\n') + '\n';
if (process.argv[2] === '--write') writeFileSync(receipt, gzipSync(raw));
else if (!process.argv[2]) assert.equal(gunzipSync(readFileSync(receipt)).toString(), raw);
else throw Error('usage: markdown-structure.mjs [--write]');
console.log(
  JSON.stringify({
    documents: docs.length,
    withCandidates: selected.length,
    wholeSpans: output.length - 1,
    kinds,
  }),
);
