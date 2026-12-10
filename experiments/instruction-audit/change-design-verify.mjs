import { withArchiveLinks } from './packet-links.mjs';
import assert from 'node:assert/strict';
import { Buffer } from 'node:buffer';
import { execFileSync } from 'node:child_process';
import console from 'node:console';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import process from 'node:process';
import { fileURLToPath, URL } from 'node:url';
import { gunzipSync } from 'node:zlib';
import { Database } from 'bun:sqlite';
import { fromMarkdown } from 'mdast-util-from-markdown';
import { visitBlobs } from './blob-lines.mjs';

const folder = fileURLToPath(new URL('./', import.meta.url));
const root = resolve(folder, '../..');
const revision = '646f8bdd175eeb6d70ae7931bf122c8c55404ec1';
const designPath = /^openspec\/changes\/(?!archive\/)[^/]+\/design\.md$/;
function rows(path) {
  const bytes = readFileSync(path);
  return (path.endsWith('.gz') ? gunzipSync(bytes) : bytes)
    .toString('utf8')
    .trimEnd()
    .split('\n')
    .slice(1)
    .map((l) => l.split('\t'));
}
const files = rows(folder + 'files.tsv').filter(([, snapshot]) => snapshot === 'baseline');
const byPath = new Map(files.map((f) => [f[2], f]));
const designs = files.filter((f) => designPath.test(f[2]));
const byId = new Map(designs.map((f) => [f[0], f]));
const allTree = new Map(
  execFileSync('git', ['ls-tree', '-r', revision], { cwd: root, encoding: 'utf8', maxBuffer: 12e6 })
    .trimEnd()
    .split('\n')
    .map((l) => l.split('\t'))
    .map(([h, p]) => [p, h.split(' ')[2]]),
);
const tree = new Map([...allTree].filter(([p]) => designPath.test(p)));
assert.equal(tree.size, 174);
assert.equal(designs.length, tree.size);
for (const f of designs) assert.equal(tree.get(f[2]), f[4], f[2]);
const ledger = rows(process.argv[2] ?? folder + 'change-design-claims.tsv.gz');
const catalog = rows(folder + 'change-design-files.tsv.gz');
const edits = rows(process.argv[3] ?? folder + 'change-design-edits.tsv');
const sources = new Set(designs.map((f) => f[2]));
for (const row of ledger) {
  assert.equal(row.length, 10);
  for (const ref of row[7].split(';')) {
    const m = /^(.+):([1-9]\d*)$/.exec(ref);
    assert.ok(m, 'malformed owner ' + ref);
    sources.add(m[1]);
  }
}
const lines = new Map();
visitBlobs(
  [...sources].map((p) => {
    const f = byPath.get(p);
    assert.ok(f, 'missing file ' + p);
    assert.equal(allTree.get(p), f[4], 'wrong pinned owner ' + p);
    return f;
  }),
  (p, ls) => lines.set(p, ls),
);
const initial = new Map();
for (const [id, lo, hi, start, end, kind] of rows(folder + 'claims.tsv.gz'))
  if (byId.has(id)) initial.set(id + ':' + start + '-' + end, [lo, hi, kind]);
const aggregate = {},
  idCoverage = new Map(),
  listed = new Set(),
  adjudicated = new Map();
for (const [id, low, high, first, last, k, status, owners, why, grade] of ledger) {
  const key = id + ':' + low + '-' + high,
    prior = initial.get(key);
  assert.ok(prior && !listed.has(key), 'unexpected or repeated span ' + key);
  listed.add(key);
  assert.equal(first, prior[0]);
  assert.equal(last, prior[1]);
  assert.ok(
    ['qualified', 'proposed-oracle', 'indexed'].includes(grade) &&
      ['R', 'M', 'J', 'X', 'U'].includes(k) &&
      status &&
      why,
    'invalid grade ' + key,
  );
  assert.ok(grade !== 'indexed' || k === 'U');
  assert.ok(grade !== 'proposed-oracle' || k === 'M');
  const refs = owners.split(';');
  assert.ok(refs.includes(byId.get(id)[2] + ':' + first), 'missing local locator ' + key);
  for (const ref of refs) {
    const [, p, n] = /^(.+):(\d+)$/.exec(ref);
    assert.ok(lines.get(p)[Number(n) - 1]?.trim(), 'invalid pinned owner ' + ref);
  }
  if (grade === 'qualified') adjudicated.set(id + ':' + low + ':' + k, first);
  idCoverage.set(id, (idCoverage.get(id) ?? 0) + 1);
  aggregate[grade] = (aggregate[grade] ?? 0) + 1;
}
assert.equal(initial.size, 30086);
assert.equal(listed.size, initial.size, 'missing design range');
assert.equal(idCoverage.size, 174);

const catalogByPath = new Map(catalog.map((row) => [row[1], row]));
assert.equal(catalogByPath.size, 174);
assert.equal(catalog.length, 174);
function headings(source) {
  const declared = [];
  function walk(n) {
    if (n.type === 'heading')
      declared.push([n.position.start.line, source[n.position.start.line - 1].trim()]);
    for (const child of n.children ?? []) walk(child);
  }
  walk(fromMarkdown(source.join('\n')));
  return declared;
}
for (const [
  id,
  p,
  hash,
  bytes,
  spans,
  headCount,
  schema,
  selected,
  line,
  kind,
  ,
  heads,
] of catalog) {
  const f = byId.get(id);
  assert.ok(
    f && f[2] === p && f[4] === hash && f[5] === bytes && idCoverage.get(id) === Number(spans),
  );
  assert.ok(byPath.has(schema));
  assert.equal(
    adjudicated.get(id + ':' + selected + ':' + kind),
    line,
    'missing selected adjudication ' + p,
  );
  assert.ok(lines.get(p)[Number(line) - 1].trim());
  const expected = headings(lines.get(p));
  assert.equal(expected.length, Number(headCount));
  assert.deepEqual(JSON.parse(heads), expected);
}
const edited = new Map();
const digest = (b) => createHash('sha256').update(b).digest('hex');
for (const [id, p, first, last, start, end, oldHash, newHash, newJSON] of edits) {
  assert.ok(byId.get(id)?.[2] === p);
  const replacement = JSON.parse(newJSON);
  assert.equal(digest(replacement), newHash);
  const ls = lines.get(p);
  const content = ls.slice(Number(first) - 1, Number(last)).join('\n') + '\n';
  assert.equal(digest(content), oldHash);
  const at = Buffer.byteLength(ls.slice(0, Number(first) - 1).join('\n') + '\n');
  assert.equal(Number(start), at);
  assert.equal(Number(end), at + Buffer.byteLength(content));
  const chunks = edited.get(p) ?? [];
  chunks.push([Number(start), Number(end), replacement]);
  edited.set(p, chunks);
  for (const link of replacement.matchAll(/\]\(([^)]+)\)/g)) {
    const [relative, fragment] = link[1].split('#');
    const pathname = relative.startsWith('/')
      ? resolve(root, '.' + relative)
      : resolve(root, dirname(p), relative);
    const checked = readFileSync(pathname, 'utf8');
    if (fragment) {
      const slugs = headings(checked.split('\n')).map(([, s]) =>
        s
          .replace(/^#+\s*/, '')
          .toLowerCase()
          .replace(/[^\p{L}\p{N} -]/gu, '')
          .replace(/ /g, '-'),
      );
      assert.ok(slugs.includes(fragment), 'missing target heading ' + link[1]);
    }
  }
}
let removed = 0;
for (const [p, chunks] of edited) {
  const base = Buffer.from(lines.get(p).join('\n'));
  const beforeHeadings = headings(lines.get(p)).map(([, h]) => h);
  const out = [];
  let pos = 0;
  for (const [a, b, replacement] of chunks.sort((aa, bb) => aa[0] - bb[0])) {
    assert.ok(a >= pos, 'overlapping changes');
    out.push(base.subarray(pos, a), Buffer.from(replacement));
    pos = b;
  }
  out.push(base.subarray(pos));
  const expected = Buffer.concat(out),
    actual = readFileSync(resolve(root, p));
  let revised = await withArchiveLinks(p, expected);
  if (p === 'openspec/changes/gantt-calendar-markers/design.md') {
    // The later marker-zoom review removed this second copy of the band limits.
    const band = Buffer.from(lines.get(p).slice(163, 171).join('\n') + '\n');
    assert.equal(digest(band), '9d62757f6d86e7f630eefc39040a35ec4dce370628caa6acc92d815b7576219b');
    const start = revised.indexOf(band);
    assert.ok(start >= 0 && start === revised.lastIndexOf(band));
    revised = Buffer.concat([revised.subarray(0, start), revised.subarray(start + band.length)]);
    const bodyStart =
      revised.indexOf('## 8. Why the identity guarantee is structural\n') +
      Buffer.byteLength('## 8. Why the identity guarantee is structural\n');
    const bodyEnd = revised.indexOf('## Assumptions', bodyStart);
    assert.equal(
      digest(revised.subarray(bodyStart, bodyEnd)),
      '7d072c9853eb4170b9bbfe3c250f4664d791f5c2716fe6bb0d1e6394c50ccd07',
    );
    const currentStart =
      actual.indexOf('## 8. Why the identity guarantee is structural\n') +
      Buffer.byteLength('## 8. Why the identity guarantee is structural\n');
    const currentEnd = actual.indexOf('## Assumptions', currentStart);
    const summary = actual.subarray(currentStart, currentEnd);
    assert.equal(
      digest(summary),
      '33b90df29708701f79f4928fc022ccdccfb5c5a322cbf8b7868b30f1f264e753',
    );
    revised = Buffer.concat([revised.subarray(0, bodyStart), summary, revised.subarray(bodyEnd)]);
  }
  assert.ok(revised.equals(actual), 'unexpected bytes outside approved design edit ' + p);
  assert.deepEqual(
    headings(actual.toString().split('\n')).map(([, h]) => h),
    beforeHeadings,
    'heading changed ' + p,
  );
  const savings = base.length - expected.length;
  assert.equal(savings, Number(catalogByPath.get(p)[10]));
  removed += savings;
}
assert.equal(edited.size, 10);
for (const [p, row] of catalogByPath) if (!edited.has(p)) assert.equal(row[10], '0');
const website = 'openspec/changes/website-abuse-guardrails/design.md',
  schemaPath = 'libs/website/adapters/store-sqlite/src/migrations/009_guardrails/';
const sql = lines.get(website).slice(175, 210).join('\n');
const readPinned = (p) =>
  execFileSync('git', ['show', revision + ':' + p], { cwd: root, encoding: 'utf8' });
const canonical = readPinned(schemaPath + 'migration.sql'),
  rollback = readPinned(schemaPath + 'down.sql');
const statements = (s) =>
  s
    .split('\n')
    .map((l) => l.trim())
    .filter((l) => l && !l.startsWith('--'));
assert.deepEqual(statements(sql), statements(canonical));
function inspectSql(program, undo) {
  const database = new Database(':memory:');
  try {
    database.exec(program);
    if (undo) database.exec(undo);
    return database
      .query(
        "SELECT type,name,sql FROM sqlite_schema WHERE name NOT LIKE 'sqlite_%' ORDER BY type,name",
      )
      .all();
  } finally {
    database.close();
  }
}
const original = inspectSql(sql);
assert.deepEqual(original, inspectSql(canonical));
assert.equal(original.filter((r) => r.type === 'table').length, 4);
assert.equal(original.filter((r) => r.type === 'index').length, 2);
assert.deepEqual(inspectSql(canonical, rollback), []);
// Proof: disabling the production index changes the introspected schema, even with matching table names.
const fault = canonical.replace(/^CREATE UNIQUE INDEX inference_pause_open[^\n]+$/m, '');
assert.notEqual(fault, canonical);
assert.notDeepEqual(original, inspectSql(fault));
console.log(
  JSON.stringify({
    designs: designs.length,
    spans: listed.size,
    coverage: aggregate,
    ownerFiles: sources.size,
    edited: edited.size,
    bytesRemoved: removed,
    validatedSqlObjects: original.length,
  }),
);
