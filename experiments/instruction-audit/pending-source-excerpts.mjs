import assert from 'node:assert/strict';
import { Buffer } from 'node:buffer';
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { readFileSync, writeFileSync } from 'node:fs';
import { basename, dirname, join, relative } from 'node:path';
import process from 'node:process';
const baseline = '646f8bdd175eeb6d70ae7931bf122c8c55404ec1';
const packets = new Set([
  '010-6-templates.md',
  '010-7-rules.md',
  '040-4-plan-feed.md',
  '040-5-observability-serializer.md',
  '040-9-gateway-boundary.md',
  '040-6-b-broadcast-event-port.md',
]);
const location = (name) => join(import.meta.dir, name);
function git(...args) {
  return execFileSync('git', args);
}
const sourceRows = readFileSync(location('fence-dispositions.tsv'), 'utf8')
  .trimEnd()
  .split('\n')
  .slice(1);
const report = [
  'packet\topening_line\tclosing_line\towner\tfirst\tlast\tblob\tpayload_sha256\tremoved_bytes\treplacement_bytes',
];
const edits = new Map();
const apply = process.argv[2] === '--apply';
assert.ok(apply || process.argv.length === 2);
for (const line of sourceRows) {
  const [path, opening, closing, language, , sites, reading, disposition] = line.split('\t');
  if (
    !packets.has(basename(path)) ||
    sites !== '1' ||
    disposition !== 'dated plan or design record' ||
    !['ts', 'tsx'].includes(language)
  )
    continue;
  const original = git('show', baseline + ':' + path);
  const lines = original.toString().match(/[^\n]*\n|[^\n]+$/g);
  const open = Number(opening) - 1,
    close = Number(closing) - 1;
  const fence = lines[open].match(/^( *)(?:`{3})(?:ts|tsx)\n$/);
  if (!fence || !/^ *`{3}\n$/.test(lines[close])) continue;
  const [owner, first, last] = /^(.+):([0-9]+)-([0-9]+)$/.exec(reading).slice(1);
  const oid = git('rev-parse', baseline + ':' + owner)
    .toString()
    .trim();
  const source = git('cat-file', 'blob', oid)
    .toString()
    .match(/[^\n]*\n|[^\n]+$/g);
  const payload = source.slice(Number(first) - 1, Number(last)).join('');
  if (lines.slice(open + 1, close).join('') !== payload) continue;
  const removed = lines.slice(open, close + 1).join('');
  const replacement =
    fence[1] +
    '[Lines ' +
    first +
    '–' +
    last +
    ' of ' +
    basename(owner) +
    '](' +
    relative(dirname(path), owner) +
    ') at Git blob `' +
    oid +
    '`.\n';
  if (Buffer.byteLength(removed) - Buffer.byteLength(replacement) < 64) continue;
  assert.ok(readFileSync(owner).length > 0); // Current navigation target; the cited blob owns the historical contents.
  if (!edits.has(path)) edits.set(path, { original, changes: [] });
  edits.get(path).changes.push({ open, close, removed, replacement });
  report.push(
    [
      path,
      opening,
      closing,
      owner,
      first,
      last,
      oid,
      createHash('sha256').update(payload).digest('hex'),
      Buffer.byteLength(removed),
      Buffer.byteLength(replacement),
    ].join('\t'),
  );
}
let before = 0,
  after = 0;
assert.equal(edits.size, packets.size);
for (const [path, { original, changes }] of edits) {
  const lines = original.toString().match(/[^\n]*\n|[^\n]+$/g);
  for (const edit of changes.toReversed())
    lines.splice(edit.open, edit.close - edit.open + 1, edit.replacement);
  const updated = Buffer.from(lines.join(''));
  const current = readFileSync(path);
  if (apply && current.equals(original)) writeFileSync(path, updated);
  else {
    // Later edits can retire the rest of the packet. Each relocated source still has
    // exactly one pinned link, and its former fence must stay removed.
    const document = current.toString();
    for (const { removed, replacement } of changes) {
      assert.equal(
        document.split(replacement).length,
        2,
        'Missing or repeated source excerpt: ' + path,
      );
      if (!updated.includes(Buffer.from(removed)))
        assert.ok(!document.includes(removed), 'Reinserted source listing: ' + path);
    }
  }
  let restored = updated.toString();
  for (const { removed, replacement } of changes) {
    assert.equal(restored.split(replacement).length, 2);
    restored = restored.replace(replacement, () => removed);
  }
  assert.deepEqual(Buffer.from(restored), original);
  before += original.length;
  after += updated.length;
}
const text = report.join('\n') + '\n',
  path = location('pending-source-excerpts.tsv');
if (apply) writeFileSync(path, text);
else assert.equal(readFileSync(path, 'utf8'), text);
process.stdout.write(
  JSON.stringify({ packets: edits.size, excerpts: report.length - 1, saved: before - after }) +
    '\n',
);
