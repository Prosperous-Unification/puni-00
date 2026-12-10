import assert from 'node:assert/strict';
import { Buffer } from 'node:buffer';
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import process from 'node:process';
import console from 'node:console';
import { gzipSync, gunzipSync } from 'node:zlib';
import { diffArrays } from 'diff';

const audit = import.meta.dir;
function rows(name) {
  const bytes = readFileSync(join(audit, name));
  return (name.endsWith('.gz') ? gunzipSync(bytes) : bytes)
    .toString()
    .trimEnd()
    .split('\n')
    .slice(1)
    .map((line) => line.split('\t'));
}
const files = new Map(
  rows('files.tsv')
    .filter((row) => row[1] === 'baseline')
    .map((row) => [row[0], row]),
);
const byPath = new Map([...files.values()].map((row) => [row[2], row]));
const baseline = JSON.parse(readFileSync(join(audit, 'protocol.json'), 'utf8')).baseline;
const blobCache = new Map();
function blob(oid) {
  if (!blobCache.has(oid))
    blobCache.set(
      oid,
      execFileSync('git', ['cat-file', 'blob', oid], { maxBuffer: 16 * 1024 * 1024 }),
    );
  return blobCache.get(oid);
}
const captures = rows('text-record-files.tsv.gz').filter((row) => row[1] === 'digest-bound-prose');
const captureIds = new Set(captures.map((row) => row[0]));
const claims = new Map();
for (const line of gunzipSync(readFileSync(join(audit, 'claims.tsv.gz')))
  .toString()
  .split('\n')) {
  const [id, first, last, start, end, prior] = line.split('\t');
  if (prior !== 'U' || !captureIds.has(id)) continue;
  if (!claims.has(id)) claims.set(id, []);
  claims.get(id).push({ first: +first, last: +last, start: +start, end: +end });
}
const sources = [
  'file_id\tpath\tmanifest_entries\tbytes\tU\tmatched\tcanonical_path\texact_historical_revision',
];
const receipts = [
  'span\tcanonical_file_id\tcanonical_start_byte\tcanonical_end_byte\tmanifest_entries',
];
const history = new Map();
function revisions(path) {
  if (!history.has(path)) {
    const log = execFileSync('git', ['log', '--format=%H', baseline, '--', path], {
      encoding: 'utf8',
    }).trim();
    const revisions = log ? log.split('\n') : [];
    const info = execFileSync('git', ['cat-file', '--batch-check=%(objectname) %(objecttype)'], {
      encoding: 'utf8',
      input: revisions.map((revision) => revision + ':' + path + '\n').join(''),
    })
      .trimEnd()
      .split('\n');
    const versions = new Map();
    for (const [i, line] of info.entries()) {
      const [oid, type] = line.split(' ');
      if (type === 'blob' && !versions.has(oid)) versions.set(oid, revisions[i]);
    }
    history.set(path, versions);
  }
  return history.get(path);
}
for (const [id, , locators] of captures) {
  const [, , path, , oid] = files.get(id);
  const bytes = blob(oid);
  const digest = createHash('sha256').update(bytes).digest('hex');
  const origins = new Set();
  for (const locator of locators.split(',')) {
    const [manifest, index] = locator.split(':');
    const packet = JSON.parse(blob(files.get(manifest)[4]));
    const entry = packet.entries[Number(index)];
    assert.equal(entry.bytes, bytes.length, locator);
    assert.equal(
      entry.sha256 ?? entry.testedSHA256 ?? entry.semanticEpochSHA256 ?? entry.proofEpochSHA256,
      digest,
      locator,
    );
    if (entry.originalPath.endsWith('.md')) origins.add(entry.originalPath);
  }
  const paths = new Set(
    [...origins]
      .map((origin) => origin.match(/(?:^|\/)(openspec\/changes\/.+)$/)?.[1])
      .filter(Boolean),
  );
  const rows = claims.get(id) ?? [];
  let matched = 0;
  let revision;
  const canonical = paths.size === 1 && byPath.get([...paths][0]);
  if (canonical) {
    revision = revisions(canonical[2]).get(oid);
    const original = blob(canonical[4]);
    const lines = bytes.toString().match(/[^\n]*\n|[^\n]+$/g) ?? [];
    const current = original.toString().match(/[^\n]*\n|[^\n]+$/g) ?? [];
    let before = 0,
      after = 0;
    for (const block of diffArrays(lines, current)) {
      const length = Buffer.byteLength(block.value.join(''));
      if (!block.added && !block.removed && block.value.filter((line) => line.trim()).length >= 3) {
        for (const claim of rows) {
          if (claim.start < before || claim.end > before + length) continue;
          const low = after + claim.start - before,
            high = after + claim.end - before;
          assert.ok(
            bytes.subarray(claim.start, claim.end).equals(original.subarray(low, high)),
            path,
          );
          receipts.push(
            [id + ':' + claim.start + '-' + claim.end, canonical[0], low, high, locators].join(
              '\t',
            ),
          );
          matched++;
        }
      }
      if (!block.added) before += length;
      if (!block.removed) after += length;
    }
    assert.deepEqual([before, after], [bytes.length, original.length], path);
  }
  sources.push(
    [
      id,
      path,
      locators,
      bytes.length,
      rows.length,
      matched,
      canonical ? canonical[2] : '-',
      revision ?? '-',
    ].join('\t'),
  );
}
for (const [name, lines] of [
  ['captured-markdown-files.tsv', sources],
  ['captured-markdown-spans.tsv.gz', receipts],
]) {
  const content = lines.join('\n') + '\n';
  const path = join(audit, name);
  if (process.argv[2] === '--verify') {
    const actual = readFileSync(path);
    assert.equal((name.endsWith('.gz') ? gunzipSync(actual) : actual).toString(), content, name);
  } else if (process.argv[2] === '--write')
    writeFileSync(path, name.endsWith('.gz') ? gzipSync(content) : content);
  else throw Error('Usage: captured-markdown.mjs --verify|--write');
}
console.log(
  JSON.stringify({ digestBoundMarkdown: captures.length, byteIdenticalSpans: receipts.length - 1 }),
);
