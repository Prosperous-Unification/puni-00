import assert from 'node:assert/strict';
import { Buffer } from 'node:buffer';
import console from 'node:console';
import { createHash } from 'node:crypto';
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import process from 'node:process';
import { gzipSync, gunzipSync } from 'node:zlib';
import { fromMarkdown } from 'mdast-util-from-markdown';
import { parseTaskLines } from '../../node_modules/@fission-ai/openspec/dist/utils/task-progress.js';
import { visitBlobs } from './blob-lines.mjs';

const dir = import.meta.dir;
const tsv = (raw) =>
  raw
    .toString()
    .trimEnd()
    .split('\n')
    .slice(1)
    .map((line) => line.split('\t'));
const files = tsv(readFileSync(join(dir, 'files.tsv'))).filter((r) => r[1] === 'baseline');
const receipts = new Map(
  tsv(gunzipSync(readFileSync(join(dir, 'task-review-native.tsv.gz')))).map((r) => [r[0], r]),
);
const selected = files.filter((r) => receipts.has(r[2]));
assert.equal(selected.length, receipts.size);
const ids = new Map(selected.map((r) => [r[2], r[0]]));
function continuations(text) {
  const items = new Map();
  function visit(node) {
    if (node.type === 'listItem' && node.children[0]?.type === 'paragraph') {
      items.set(node.position.start.line, node.children[0].position.end.line);
    }
    for (const child of node.children ?? []) visit(child);
  }
  visit(fromMarkdown(text));
  return items;
}

const sample = '- [ ] Confirm the request\n  fails on missing input.\n  - [ ] Capture the result.';
assert.equal(parseTaskLines(sample)[0].description, 'Confirm the request');
assert.deepEqual(
  [...continuations(sample)],
  [
    [1, 2],
    [3, 3],
  ],
);
const rows = [
  'file_id\ttask_id\tline\tdone\tdescription_start_byte\tdescription_end_byte\tparagraph_end_line\tcontinuation_bytes',
];
let descriptions = 0,
  wrapped = 0,
  continuationBytes = 0,
  pendingWrapped = 0;
visitBlobs(selected, (path, lines) => {
  const receipt = receipts.get(path),
    content = lines.join('\n');
  const hash = (s) => createHash('sha256').update(s).digest('hex');
  assert.equal(hash(content), receipt[1], path);
  const paragraphs = continuations(content);
  const offsets = [0];
  for (const line of lines) offsets.push(offsets.at(-1) + Buffer.byteLength(line) + 1);
  const identities = createHash('sha256');
  let id = 0;
  for (const [i, line] of lines.entries()) {
    const [task] = parseTaskLines(line);
    if (!task?.description) continue;
    const lineNo = i + 1;
    const taskId = String(++id);
    identities.update(JSON.stringify([taskId, path, lineNo, task.description, task.done]) + '\n');
    const start = line.trimEnd().length - task.description.length;
    assert.equal(line.slice(start).trimEnd(), task.description, path + ':' + lineNo);
    const lo = offsets[i] + Buffer.byteLength(line.slice(0, start));
    const hi = lo + Buffer.byteLength(task.description);
    const last = paragraphs.get(lineNo) ?? lineNo;
    const suffix = last > lineNo ? offsets[last] - offsets[lineNo] - 1 : 0;
    if (suffix) {
      wrapped++;
      continuationBytes += suffix;
      if (!task.done) pendingWrapped++;
    }
    rows.push([ids.get(path), taskId, lineNo, task.done ? 1 : 0, lo, hi, last, suffix].join('\t'));
  }
  assert.equal(id, Number(receipt[8]), path);
  assert.equal(identities.digest('hex'), receipt[11], path);
  descriptions += id;
});
const raw = rows.join('\n') + '\n';
const ledger = join(dir, 'task-description-exposure.tsv.gz');
if (process.argv[2] === '--write') writeFileSync(ledger, gzipSync(raw));
else if (process.argv[2] === '--verify')
  assert.equal(gunzipSync(readFileSync(ledger)).toString(), raw);
else throw Error('Usage: task-description-exposure.mjs --write|--verify');
console.log(
  JSON.stringify({
    files: selected.length,
    descriptions,
    wrapped,
    pendingWrapped,
    continuationBytes,
  }),
);
