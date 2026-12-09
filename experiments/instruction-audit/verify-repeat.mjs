import { withArchiveLinks } from './packet-links.mjs';
import assert from 'node:assert/strict';
import { Buffer } from 'node:buffer';
import { execFileSync } from 'node:child_process';
import console from 'node:console';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import process from 'node:process';
import { gunzipSync } from 'node:zlib';
import { fromMarkdown } from 'mdast-util-from-markdown';

const base = '646f8bdd175eeb6d70ae7931bf122c8c55404ec1',
  audit = import.meta.dir;
function table(file) {
  const b = readFileSync(file);
  return (file.endsWith('.gz') ? gunzipSync(b) : b)
    .toString()
    .trimEnd()
    .split('\n')
    .slice(1)
    .map((l) => l.split('\t'));
}
const files = new Map(
  table(audit + '/files.tsv')
    .filter((f) => f[1] === 'baseline')
    .map((f) => [f[0], f]),
);
const reports = [...files.values()].filter((f) =>
  /^openspec\/changes\/(?!archive\/)[^/]+\/verify\.md$/.test(f[2]),
);
assert.equal(reports.length, 318);
const raw = new Map(),
  hash = (b) => createHash('sha256').update(b).digest('hex');
function blob(path) {
  if (!raw.has(path))
    raw.set(path, execFileSync('git', ['show', base + ':' + path], { maxBuffer: 64e6 }));
  return raw.get(path);
}
const matches = table(process.argv[3] ?? audit + '/verify-repeat-matches.tsv.gz'),
  groups = new Set();
for (const [group, id, a, b, peer, lo, hi, mode, decision, digest] of matches) {
  const p = files.get(id)[2],
    other = files.get(peer)[2];
  assert.notEqual(id, peer);
  assert.ok(reports.some((f) => f[0] === id));
  assert.ok(decision && Number(b) > Number(a) && Number(hi) > Number(lo));
  const normalize = (t) => (mode === 'whitespace-normalized' ? t.replace(/\s+/g, ' ') : t);
  assert.ok(['whitespace-normalized', 'exact-block'].includes(mode));
  const t = normalize(blob(p).subarray(+a, +b).toString());
  assert.equal(t, normalize(blob(other).subarray(+lo, +hi).toString()));
  assert.equal(hash(t), digest);
  groups.add(group);
}
assert.equal(matches.length, 99);
assert.equal(groups.size, 47);
// Recheck the exact-block census across every active report, including reports without matches.
const documents = new Map();
for (const f of reports) {
  const source = blob(f[2]).toString();
  for (const node of fromMarkdown(source).children) {
    if (node.type === 'heading') continue;
    const literal = source.slice(node.position.start.offset, node.position.end.offset);
    if (literal.length <= 75 || /^\|[\s:|-]+\|$/.test(literal)) continue;
    const digest = hash(literal);
    if (!documents.has(digest)) documents.set(digest, new Set());
    documents.get(digest).add(f[0]);
  }
}
const repeated = new Set(
  [...documents].filter(([, paths]) => paths.size > 1).map(([digest]) => digest),
);
assert.deepEqual(repeated, new Set(matches.filter((r) => r[7] === 'exact-block').map((r) => r[9])));

const edits = table(process.argv[2] ?? audit + '/verify-repeat-edits.tsv.gz');
const byId = Map.groupBy(edits, (r) => r[0]);
assert.equal(byId.size, 8);
assert.equal(edits.length, 13);
function headingLines(s) {
  return fromMarkdown(s)
    .children.filter((n) => n.type === 'heading')
    .map((n) => s.slice(n.position.start.offset, n.position.end.offset));
}
let saved = 0;
for (const [id, records] of byId) {
  const path = files.get(id)[2],
    original = blob(path);
  let changed = original,
    limit = original.length;
  for (const [, a, b, l, m, decision, owner, oldHash, encoded] of records.toSorted(
    (a, b) => Number(b[1]) - Number(a[1]),
  )) {
    assert.ok(decision && +b <= limit && +b > +a);
    limit = +a;
    const old = original.subarray(+a, +b);
    assert.equal(hash(old), oldHash);
    assert.equal(original.subarray(0, +a).toString().split('\n').length, +l);
    assert.equal(+l + old.toString().split('\n').length - 1, +m);
    assert.ok(blob(owner).length > 0);
    const body = JSON.parse(encoded);
    for (const match of body.matchAll(/\[[^\]]+\]\(([^)]+)\)/g)) {
      const [target, anchor] = match[1].split('#');
      const dest = resolve(dirname(path), target);
      const src = readFileSync(dest, 'utf8');
      if (anchor)
        assert.ok(
          headingLines(src).some(
            (h) =>
              h
                .replace(/^#+\s+/, '')
                .toLowerCase()
                .replace(/[^\p{L}\p{N}\s_-]/gu, '')
                .replace(/ /g, '-') === anchor,
          ),
          match[1],
        );
    }
    changed = Buffer.concat([changed.subarray(0, +a), Buffer.from(body), changed.subarray(+b)]);
  }
  assert.deepEqual(headingLines(changed.toString()), headingLines(original.toString()));
  let checkpoint = changed;
  if (path === 'openspec/changes/add-step-node-blocking/verify.md') {
    // The later fault-table audit replaced these 50 recorded lines with their checked receipt.
    const oldLines = changed.toString().split('\n');
    const index = oldLines.findIndex((line) => line.startsWith('- [Persistence fault receipts]'));
    const oldTable = oldLines.slice(index, index + 50).join('\n') + '\n';
    assert.equal(
      hash(oldTable),
      'b3bb0906daf2c791be623e4eb34719d940a1f3ea58df247338bbbf70008e35be',
    );
    const receipt =
      readFileSync(path, 'utf8')
        .split('\n')
        .find((line) => line.startsWith('- The [persistence receipts]')) + '\n';
    assert.equal(hash(receipt), 'e01365b0786bbe23031eb16327411fd8f4db0165a1b5e52a200970952b643c6f');
    checkpoint = Buffer.from(changed.toString().replace(oldTable, receipt));
  }
  assert.deepEqual(readFileSync(path), await withArchiveLinks(path, checkpoint), path);
  saved += original.length - changed.length;
}
const pkg = 'openspec/changes/burokrat-serial-legacy-compiler/evidence/';
const evidence = (folder, name) => JSON.parse(blob(pkg + folder + '/' + name + '.json.txt'));
const local = 'final-installed-surveys',
  hosted = 'hosted-full-surveys';
const lm = evidence(local, 'manifest'),
  hm = evidence(hosted, 'manifest'),
  lp = evidence(local, 'raw-streams').payloads,
  hp = evidence(hosted, 'raw-streams');
assert.equal(lm.sourceRevision, hm.sourceCommit);
assert.notEqual(lm.localArchiveSha256, hm.sourceArchiveSha256);
assert.equal(hm.runId, '39343674302');
for (const f of Object.values(lm.files)) {
  const content = Buffer.from(lp[f.sha256]);
  assert.equal(content.length, f.bytes);
  assert.equal(hash(content), f.sha256);
}
const transported = hm.entries.filter((f) => f.path !== 'proof-inputs/inputs/faults.bundle');
assert.equal(Object.keys(hp).length, transported.length);
for (const f of transported) {
  const content = Buffer.from(hp[f.path]);
  assert.equal(content.length, f.bytes);
  assert.equal(hash(content), f.sha256);
}
const codes = ['INV-CLASSIFY', 'PERF-THRESHOLD', 'SPEC-SCENARIOS'];
for (const name of ['base', 'reference', 'reference-fault', 'estimate', 'estimate-fault']) {
  const rawName = 'full-' + name + '.stdout',
    localReport = JSON.parse(lp[lm.files['runs/' + rawName].sha256]),
    hostedReport = JSON.parse(hp[rawName]),
    f7 = JSON.parse(hp['f7-' + name + '.stdout']);
  assert.deepEqual(localReport, hostedReport);
  assert.equal(localReport.allowed, false);
  assert.equal(localReport.certifies, false);
  assert.deepEqual(localReport.unevaluated.map((r) => r.ruleId).sort(), codes);
  const restored = name === 'base' || name.endsWith('-fault');
  assert.equal(localReport.findings.length, restored ? 41 : 40);
  assert.equal(f7.findings.length, restored ? 29 : 28);
  assert.equal(f7.allowed, true);
  assert.equal(f7.certifies, false);
}
console.log(
  JSON.stringify({
    reports: reports.length,
    matchingPairs: matches.length,
    groups: groups.size,
    editedReports: byId.size,
    bytesSaved: saved,
    localStreams: Object.keys(lm.files).length,
    hostedStreams: transported.length,
  }),
);
