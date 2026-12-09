import console from 'node:console';
import process from 'node:process';
import { TextDecoder } from 'node:util';
import assert from 'node:assert/strict';
import { Buffer } from 'node:buffer';
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { lstatSync, readFileSync, readlinkSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { gzipSync, gunzipSync } from 'node:zlib';
import { getEncoding } from 'js-tiktoken';

const [mode, rank] = process.argv.slice(2);
if (!['--write', '--verify'].includes(mode) || !['o200k_base', 'cl100k_base'].includes(rank))
  throw Error('Usage: text-tokens.mjs --write|--verify o200k_base|cl100k_base');
const root = join(import.meta.dir, '../..');
const inventory = readFileSync(join(import.meta.dir, 'text-changes.tsv'), 'utf8')
  .trimEnd()
  .split('\n')
  .slice(1);
const encoding = getEncoding(rank);
const cache = new Map();
const utf8 = new TextDecoder('utf-8', { fatal: true, ignoreBOM: true });
function tokens(oid, size, read) {
  if (oid === '-') {
    assert.equal(size, 0);
    return 0;
  }
  const bytes = read();
  assert.equal(bytes.length, size);
  assert.equal(
    createHash('sha1')
      .update('blob ' + size + '\0')
      .update(bytes)
      .digest('hex'),
    oid,
  );
  if (!cache.has(oid)) {
    cache.set(oid, encoding.encode(utf8.decode(bytes), [], []).length);
  }
  return cache.get(oid);
}
const rows = ['path\tbefore_blob\tafter_blob\tbefore_tokens\tafter_tokens'];
let beforeTotal = 0,
  afterTotal = 0,
  increased = 0,
  shorterButCostlier = 0;
for (const row of inventory) {
  const [path, , beforeBytes, afterBytes, , original, candidate] = row.split('\t');
  const current = join(root, path);
  const before = tokens(original, +beforeBytes, () =>
    execFileSync('git', ['cat-file', 'blob', original], { cwd: root, maxBuffer: 32 * 1024 * 1024 }),
  );
  const after = tokens(candidate, +afterBytes, () =>
    lstatSync(current).isSymbolicLink()
      ? readlinkSync(current, { encoding: 'buffer' })
      : readFileSync(current),
  );
  rows.push([path, original, candidate, before, after].join('\t'));
  beforeTotal += before;
  afterTotal += after;
  if (after > before) {
    increased++;
    if (+afterBytes < +beforeBytes) shorterButCostlier++;
  }
}
const body = Buffer.from(rows.join('\n') + '\n');
const ledger = join(import.meta.dir, 'text-tokens-' + rank + '.tsv.gz');
if (mode === '--write') writeFileSync(ledger, gzipSync(body));
else assert.deepEqual(body, gunzipSync(readFileSync(ledger)));
console.log({
  rank,
  files: inventory.length,
  beforeTotal,
  afterTotal,
  increased,
  shorterButCostlier,
});
