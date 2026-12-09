import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import console from 'node:console';
import { readFileSync } from 'node:fs';
import process from 'node:process';
import { fileURLToPath, URL } from 'node:url';
import { gunzipSync } from 'node:zlib';
import { parseDeltaBlocks } from './delta-context.mjs';
import { deltaCapability } from './delta-path.mjs';

const base = '646f8bdd175eeb6d70ae7931bf122c8c55404ec1';
const folder = fileURLToPath(new URL('./', import.meta.url));
const statusToken =
  /\b(?:HTTP(?:\/\d(?:\.\d)?\s*)?[ /-]*)?(?:1(?:00|01|02|03)|2(?:00|01|02|03|04|05|06|07|08|26)|3(?:00|01|02|03|04|05|07|08)|4(?:00|01|02|03|04|05|06|07|08|09|10|11|12|13|14|15|16|17|18|21|22|23|24|25|26|28|29|31|51)|5(?:00|01|02|03|04|05|06|07|08|10|11)|[2345][xX]{2})\b/i;
function lines(path) {
  const bytes = readFileSync(path);
  return (path.endsWith('.gz') ? gunzipSync(bytes) : bytes)
    .toString()
    .trimEnd()
    .split('\n')
    .slice(1);
}
const witnessRows = lines(process.argv[2] ?? folder + 'http-contract-witnesses.tsv.gz').map((s) =>
  s.split('\t'),
);
const reviewedRows = lines(process.argv[3] ?? folder + 'http-contract-claims.tsv.gz').map((s) =>
  s.split('\t'),
);
const fileIds = new Map();
for (const line of lines(folder + 'files.tsv')) {
  const [id, snapshot, path] = line.split('\t');
  if (snapshot === 'baseline' && deltaCapability(path)) fileIds.set(id, path);
}
const sourcePaths = new Set(fileIds.values());
for (const row of reviewedRows)
  for (const owner of row[7].split(';')) sourcePaths.add(owner.slice(0, owner.lastIndexOf(':')));
for (const row of witnessRows)
  for (const owner of row.slice(13, 16))
    if (owner !== '-') sourcePaths.add(owner.slice(0, owner.lastIndexOf(':')));
const raw = execFileSync('git', ['cat-file', '--batch'], {
  input: [...sourcePaths].map((p) => base + ':' + p).join('\n') + '\n',
  maxBuffer: 128e6,
});
const sources = new Map();
let offset = 0;
for (const path of sourcePaths) {
  const newline = raw.indexOf(10, offset);
  const [, type, length] = raw.subarray(offset, newline).toString().split(' ');
  assert.equal(type, 'blob', path);
  const bytes = raw.subarray(newline + 1, newline + 1 + Number(length));
  sources.set(path, { bytes, lines: bytes.toString().split(/\r?\n/) });
  offset = newline + 2 + Number(length);
}
const blocks = new Map(
  [...fileIds].map(([id, p]) => [id, parseDeltaBlocks(p, sources.get(p).bytes.toString())]),
);
function locate(owner) {
  const match = /^(.+):([1-9]\d*)$/.exec(owner);
  assert.ok(match, owner);
  const [, path, line] = match;
  const source = sources.get(path);
  assert.ok(source?.lines[Number(line) - 1]?.trim(), owner);
  return { path, line: Number(line), source };
}
const exact = new Map();
for (const row of lines(folder + 'claims.tsv.gz')) {
  const [id, l, m, a, b] = row.split('\t');
  if (!fileIds.has(id)) continue;
  if (
    statusToken.test(sources.get(fileIds.get(id)).bytes.subarray(Number(a), Number(b)).toString())
  )
    exact.set([id, a, b].join(':'), [l, m]);
}
const associations = new Map();
const visited = new Set();
for (const row of witnessRows) {
  assert.equal(row.length, 18);
  const [
    ref,
    id,
    sc,
    first,
    last,
    method,
    path,
    input,
    code,
    a,
    b,
    start,
    end,
    operation,
    typed,
    test,
    scope,
    additional,
  ] = row;
  assert.ok(!visited.has(ref) && /^H\d+$/.test(ref), ref);
  visited.add(ref);
  const expected = [id, start, end].join(':');
  assert.ok(exact.has(expected), expected);
  const source = sources.get(fileIds.get(id));
  const block = blocks.get(id).find((g) => g.line === Number(sc));
  assert.ok(block?.scenario, ref);
  assert.ok(
    Number(sc) < Number(first) &&
      Number(first) <= Number(last) &&
      Number(last) < block.line + block.lines.length,
    ref,
  );
  const setup = source.lines.slice(Number(first) - 1, Number(last)).join('\n');
  assert.match(setup, /\*\*WHEN\*\*/i);
  assert.doesNotMatch(setup, /\*\*THEN\*\*/i);
  const [l, m] = exact.get(expected).map(Number);
  assert.ok(l > Number(last) && m < block.line + block.lines.length, ref);
  assert.ok(Number(start) <= Number(a) && Number(b) <= Number(end), ref);
  assert.match(code, /^[1-5]\d\d$/);
  assert.equal(source.bytes.subarray(Number(a), Number(b)).toString(), code, ref);
  assert.ok(input.trim().length > 5);
  const route = locate(operation);
  const pair = new RegExp(
    '\\b' +
      method +
      '\\s+[`\'"]?' +
      path.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') +
      '(?=$|[^A-Za-z0-9_/:.-])',
  );
  assert.match(route.source.lines[route.line - 1], pair, ref);
  if (typed !== '-') {
    const owner = locate(typed);
    const declaration = owner.source.lines.slice(owner.line - 1, owner.line + 2).join('\n');
    assert.ok(declaration.includes("method: '" + method + "'"), ref);
    const target = /path: '([^']+)'/.exec(declaration)?.[1];
    const normalized = (s) => s?.replace(/:[\w]+/g, ':').replace(/\/(?:P|W|S|S1)(?=\/|$)/g, '/:');
    assert.equal(normalized(target), normalized(path), ref);
  }
  if (test !== '-') assert.match(locate(test).path, /\.test\.[cm]?[jt]sx?$/);
  assert.ok(['full', 'facet', 'conflict', 'all-obligations'].includes(scope));
  assert.equal(scope === 'all-obligations', additional !== '-');
  const sibling = associations.get(expected) ?? [];
  sibling.push(row);
  associations.set(expected, sibling);
}
// Independently checked multi-operation counterexamples. The neighboring GET describes provider state.
// Proof: changing the stream witness to that valid GET (and its real route owner) trips this check.
for (const [id, sc, method, path, code] of [
  ['8281', '218', 'POST', '/conversation/stream', '503'],
  ['8283', '7', 'POST', '/conversation/stream', '503'],
  ['16664', '176', 'POST', '/internal/mcp/machine-grants', '401'],
  ['14217', '102', 'GET', '/health', '503'],
  ['14217', '107', 'GET', '/health', '200'],
  ['8281', '50', 'POST', '/conversation/stream', '429'],
]) {
  const selected = witnessRows.filter((w) => w[1] === id && w[2] === sc);
  assert.equal(selected.length, 1);
  assert.deepEqual([selected[0][5], selected[0][6], selected[0][8]], [method, path, code]);
}
const counts = {};
const seen = new Set();
for (const row of reviewedRows) {
  assert.equal(row.length, 10);
  const [id, a, b, l, m, kind, status, owners, why, grade] = row;
  const key = [id, a, b].join(':');
  assert.ok(!seen.has(key));
  seen.add(key);
  assert.deepEqual(exact.get(key), [l, m], key);
  for (const owner of owners.split(';')) locate(owner);
  const evidence = associations.get(key) ?? [];
  if (grade === 'indexed') {
    assert.equal(kind, 'U');
    assert.equal(evidence.length, 0);
  } else if (grade === 'partial') {
    assert.equal(kind, 'U');
    assert.ok(evidence.length && evidence.every((w) => w[16] === 'facet'));
  } else {
    assert.equal(kind, 'M');
    assert.ok(evidence.length && evidence.every((w) => w[16] !== 'facet'));
    if (grade === 'qualified') {
      assert.ok(evidence.every((w) => w[15] !== '-'));
      assert.ok(['mounted-oracle', 'verified-superseded-payload'].includes(status));
    } else {
      assert.equal(grade, 'proposed-oracle');
      assert.equal(status, 'specified-oracle');
    }
  }
  assert.ok(why.length > 15);
  counts[grade] = (counts[grade] ?? 0) + 1;
}
assert.equal(seen.size, exact.size);
assert.equal(fileIds.size, 466);
assert.equal(witnessRows.length, 151);
console.log(
  JSON.stringify({
    files: fileIds.size,
    candidates: seen.size,
    witnesses: witnessRows.length,
    coverage: counts,
  }),
);
