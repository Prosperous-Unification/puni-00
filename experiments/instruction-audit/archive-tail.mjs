import assert from 'node:assert/strict';
import { Buffer } from 'node:buffer';
import { execFileSync } from 'node:child_process';
import console from 'node:console';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import process from 'node:process';
import { gunzipSync } from 'node:zlib';

const audit = import.meta.dir,
  root = resolve(audit, '../..'),
  base = '646f8bdd175eeb6d70ae7931bf122c8c55404ec1';
const git = (...args) => execFileSync('git', ['-C', root, ...args], { maxBuffer: 90e6 });
const archived = 'openspec/changes/archive/2026-09-07-http-endpoint-port/',
  active = 'openspec/changes/http-endpoint-port/';
const read = (name) => readFileSync(join(audit, name));
const tsv = (bytes) =>
  bytes
    .toString()
    .trimEnd()
    .split('\n')
    .slice(1)
    .map((line) => line.split('\t'));
const files = new Map(
  tsv(read('files.tsv'))
    .filter((r) => r[1] === 'baseline')
    .map((r) => [r[0], r]),
);
const decode = (file) => JSON.parse(gunzipSync(readFileSync(file)));
const proof = decode(process.argv[3] ?? join(audit, 'archive-tail-objects.json.gz')),
  objects = new Map();
for (const [oid, [type, b64]] of Object.entries(proof.objects)) {
  const bytes = Buffer.from(b64, 'base64');
  assert.equal(
    createHash('sha1')
      .update(type + ' ' + bytes.length + '\0')
      .update(bytes)
      .digest('hex'),
    oid,
    'Git object preimage',
  );
  objects.set(oid, { type, bytes });
}
const head = '0f2fefc5fe531340caa997bfdd6143cd4ccb5ba4';
const archive = '83e17f0671eb864a63b398770c459d2474bcff86',
  predecessor = '97b3c3c08ab1ff2fc1e29dcce156c312b9350036';
assert.ok(git('show', base + ':docs/state/TASK-347-http-endpoint-port.md').includes(head));
assert.equal(proof.chain[0], head);
assert.deepEqual(proof.chain.slice(-2), [archive, predecessor]);
function object(oid, type) {
  const entry = objects.get(oid);
  assert.equal(entry?.type, type);
  return entry.bytes;
}
for (let i = 1; i < proof.chain.length; i++)
  assert.ok(
    object(proof.chain[i - 1], 'commit')
      .toString()
      .split('\n\n')[0]
      .split('\n')
      .includes('parent ' + proof.chain[i]),
  );
function treeEntry(revision, path) {
  const commit = object(revision, 'commit').toString();
  let oid = commit.match(/^tree ([a-f0-9]{40})$/m)[1];
  for (const segment of path.split('/')) {
    const tree = object(oid, 'tree');
    let next;
    for (let offset = 0; offset < tree.length;) {
      const space = tree.indexOf(32, offset),
        nul = tree.indexOf(0, space + 1);
      assert.ok(nul > space && space >= offset);
      if (tree.subarray(space + 1, nul).toString() === segment) {
        next = tree.subarray(nul + 1, nul + 21).toString('hex');
        break;
      }
      offset = nul + 21;
    }
    if (!next) return;
    oid = next;
  }
  return oid;
}
const expected = new Set();
for (const [key, , , before, , current, template, , label] of tsv(
  gunzipSync(read('archive-origin-spans.tsv.gz')),
))
  if (!before && !current && !template && !label) expected.add(key);
for (const [id, lo, hi] of tsv(gunzipSync(read('markdown-structure.tsv.gz'))))
  expected.delete(id + ':' + lo + '-' + hi);
assert.equal(expected.size, 2135);
const inputs = new Map();
for (const r of tsv(gunzipSync(read('claims.tsv.gz')))) {
  const key = r[0] + ':' + r[3] + '-' + r[4];
  if (expected.has(key)) {
    assert.equal(r[5], 'U');
    inputs.set(key, r.slice(0, 5));
  }
}
const loaded = new Map();
function content(revision, path) {
  const spec = revision + ':' + path;
  if (!loaded.has(spec)) loaded.set(spec, git('show', spec));
  return loaded.get(spec);
}
const historical = 'cbad68af4',
  endPoints = content(historical, 'apps/be-01/src/app.routes.test.ts').toString();
const oidc = new Set(
  endPoints
    .match(/const OIDC_SHAPES = [^\n]+\(\[([^\]]+)\]/)[1]
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean),
);
assert.match(
  endPoints,
  /shapes: mode === 'oidc' \? httpShapes : httpShapes.filter\(\(shape\) => !OIDC_SHAPES.has\(shape\)\)/,
);
const registry = content(historical, 'libs/contracts/src/http/shapes.ts')
  .toString()
  .split('export const httpShapes = [')[1]
  .split(']')[0];
const totals = {},
  grades = {},
  roleCounts = {};
const ledger = tsv(
  gunzipSync(readFileSync(process.argv[2] ?? join(audit, 'archive-tail-claims.tsv.gz'))),
);
let historicalSpans = 0;
for (const row of ledger) {
  const [id, , , a, b, label, status, owner, from, grade] = row,
    key = id + ':' + a + '-' + b,
    file = files.get(id);
  assert.equal(row.length, 10);
  assert.equal(file[6], 'archived-change');
  assert.ok(expected.delete(key), key);
  assert.deepEqual(row.slice(0, 5), inputs.get(key));
  const raw = content(base, file[2]),
    slice = raw.subarray(+a, +b);
  assert.ok(slice.length === +b - +a && slice.length > 0);
  if (file[2].startsWith(archived)) {
    assert.equal(from, predecessor.slice(0, 9));
    assert.equal(treeEntry(predecessor, active + file[2].slice(archived.length)), file[4]);
    assert.equal(treeEntry(archive, file[2]), file[4]);
    historicalSpans++;
  } else assert.equal(from, '-');
  assert.ok(['M', 'R', 'J', 'X', 'U'].includes(label));
  assert.ok(status.length > 1);
  assert.equal(grade, label !== 'U' ? 'semantic' : from !== '-' ? 'origin-only' : 'open');
  if (owner !== '-') {
    const colon = owner.lastIndexOf(':'),
      source = owner.slice(0, colon),
      n = Number(owner.slice(colon + 1)),
      [rev, path] = source.includes(':')
        ? source.split(':')
        : [base, files.get(source)?.[2] ?? source];
    assert.ok(n > 0 && content(rev, path).toString().split('\n')[n - 1]?.trim(), owner);
    if (label === 'R') {
      const rowMatch = slice
        .toString()
        .trim()
        .match(
          /^\|\s*(\w+)\s*\|\s*`([^`]+)`\s*\|\s*`([^`]+)`\s*\|\s*(always|conditional OIDC)\s*\|$/,
        );
      assert.ok(rowMatch);
      const decl = content(rev, path)
        .toString()
        .split('\n')
        .slice(n - 1, n + 5)
        .join('\n')
        .match(
          /^export const (\w+) = defineEndpointShape\(\{\s*method: '([^']+)',\s*path: '([^']+)',\s*operationId: '([^']+)'/,
        );
      assert.ok(decl, owner);
      assert.ok(new RegExp('\\b' + decl[1] + '\\b').test(registry));
      assert.deepEqual(
        [
          decl[2],
          decl[3].replace(/:(\w+)/g, '{$1}'),
          decl[4],
          oidc.has(decl[1]) ? 'conditional OIDC' : 'always',
        ],
        rowMatch.slice(1),
      );
    }
  } else assert.equal(label, 'U');
  totals[label] = (totals[label] ?? 0) + 1;
  grades[grade] = (grades[grade] ?? 0) + 1;
  const role = file[2].split('/').at(-1);
  roleCounts[role] = (roleCounts[role] ?? 0) + 1;
}
assert.equal(expected.size, 0);
assert.equal(historicalSpans, 1703);
const queuePath = 'docs/refactoring/tasks.md',
  queue = readFileSync(join(root, queuePath), 'utf8');
const closeout = queue.split('## R1–R9 archival closeout\n')[1].split('\n## ')[0];
const rows = [...closeout.matchAll(/^\d+\. \[([^\]]+)\]\(([^)]+)\)/gm)];
assert.deepEqual(
  rows.map((r) => r[1]),
  [
    'account-store-failures',
    'login-admission',
    'websocket-ingress',
    'scoped-presence',
    'team-removal-revisions',
    'project-assignment-reads',
    'bounded-replay-sweep',
    'gateway-request-deadlines',
    'plan-refresh',
  ],
);
for (const [, name, link] of rows) {
  assert.equal(link, '../../openspec/changes/archive/2026-09-08-' + name + '/verify.md');
  const p = resolve(root, dirname(queuePath), link);
  assert.ok(readFileSync(p).equals(content(base, p.slice(root.length + 1))));
}
assert.ok(queue.includes('](../../openspec/specs/http-endpoint-port/spec.md)'));
assert.ok(queue.includes('](r1-r9-spec-inventory.md)'));
console.log({
  claims: ledger.length,
  historicalSpans,
  grades,
  classes: totals,
  roleCounts,
  queueBytesSaved: content(base, queuePath).length - Buffer.byteLength(queue),
});
