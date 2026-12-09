import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import console from 'node:console';
import { readFileSync } from 'node:fs';
import process from 'node:process';
import { fileURLToPath, URL } from 'node:url';
import { gunzipSync } from 'node:zlib';
import { parseDeltaBlocks } from './delta-context.mjs';
import { deltaCapability } from './delta-path.mjs';

const revision = '646f8bdd175eeb6d70ae7931bf122c8c55404ec1';
const folder = fileURLToPath(new URL('./', import.meta.url));
const ledger = process.argv[2] ?? folder + 'delta-additional.tsv.gz';

function rows(path) {
  const bytes = readFileSync(path);
  return (path.endsWith('.gz') ? gunzipSync(bytes) : bytes)
    .toString('utf8')
    .trimEnd()
    .split('\n')
    .slice(1);
}

const tree = new Map(
  execFileSync('git', ['ls-tree', '-r', revision], { encoding: 'utf8', maxBuffer: 16e6 })
    .trimEnd()
    .split('\n')
    .map((line) => {
      const [header, path] = line.split('\t');
      return [path, header.split(' ')[2]];
    }),
);
const sources = new Map();
function readSources(paths) {
  const missing = [...new Set(paths)].filter((path) => !sources.has(path));
  if (!missing.length) return;
  const input =
    missing
      .map((path) => {
        assert.ok(tree.has(path), 'missing baseline owner ' + path);
        return tree.get(path);
      })
      .join('\n') + '\n';
  const bytes = execFileSync('git', ['cat-file', '--batch'], { input, maxBuffer: 128e6 });
  let offset = 0;
  for (const path of missing) {
    const end = bytes.indexOf(10, offset);
    const [sha, type, length] = bytes.subarray(offset, end).toString().split(' ');
    assert.equal(sha, tree.get(path));
    assert.equal(type, 'blob');
    const contents = bytes.subarray(end + 1, end + 1 + Number(length));
    sources.set(path, { bytes: contents, lines: contents.toString('utf8').split(/\r?\n/) });
    offset = end + 2 + Number(length);
  }
}

const specs = new Map();
for (const row of rows(folder + 'files.tsv')) {
  const [id, snapshot, path, , blob] = row.split('\t');
  if (
    snapshot !== 'baseline' ||
    !(deltaCapability(path) || /^openspec\/specs\/.+\/spec\.md$/.test(path))
  )
    continue;
  assert.equal(tree.get(path), blob, path);
  specs.set(id, { path, live: !deltaCapability(path) });
}
readSources([...specs.values()].map((f) => f.path));
for (const spec of specs.values()) {
  spec.blocks = parseDeltaBlocks(spec.path, sources.get(spec.path).bytes.toString('utf8'));
}
const initial = new Map(),
  targets = new Set();
for (const row of rows(folder + 'claims.tsv.gz')) {
  const [id, startLine, endLine, start, end, original] = row.split('\t');
  const spec = specs.get(id);
  if (!spec) continue;
  const key = id + ':' + start + '-' + end;
  const span = {
    spec,
    start: Number(start),
    end: Number(end),
    startLine: Number(startLine),
    endLine: Number(endLine),
    original,
  };
  initial.set(key, span);
  if (!spec.live && (original === 'M' || original === 'J')) targets.add(key);
}
const liveReviews = new Map();
for (const row of rows(folder + 'live-contract-additional.tsv.gz')) {
  const [id, start, end, , , kind, status, owners, rationale] = row.split('\t');
  liveReviews.set(id + ':' + start + '-' + end, {
    kind,
    status,
    owners: owners.split(';'),
    rationale,
  });
}
for (const row of rows(folder + 'live-contract-claims.tsv')) {
  const [id, , , , start, end, , kind, status, owners, , rationale] = row.split('\t');
  liveReviews.set(id + ':' + start + '-' + end, {
    kind,
    status,
    owners: owners.split(/\s+\|\s+/),
    rationale,
  });
}
function groupOf(span) {
  return span.spec.blocks.find(
    (b) => span.startLine >= b.line && span.endLine < b.line + b.lines.length,
  );
}
const liveGroups = new Map();
for (const spec of specs.values())
  if (spec.live)
    for (const block of spec.blocks)
      liveGroups.set(block.key, (liveGroups.get(block.key) ?? 0) + 1);
const reviewed = rows(ledger).map((l) => l.split('\t'));
const sourceNames = new Set();
for (const row of reviewed) {
  assert.equal(row.length, 10, 'ledger shape');
  for (const ref of row[7].split(';')) {
    const name = /^(.+):([1-9]\d*)$/.exec(ref);
    assert.ok(name, 'invalid owner ' + ref);
    sourceNames.add(name[1]);
  }
}
readSources(sourceNames);
const grades = {},
  seen = new Set(),
  sourceTests = new Set();
let transferred = 0,
  originalJudgments = 0;
for (const row of reviewed) {
  const [id, start, end, line, last, kind, status, owners, reason, grade] = row;
  const key = id + ':' + start + '-' + end,
    span = initial.get(key);
  assert.ok(targets.has(key) && !seen.has(key), 'unexpected or duplicate ' + key);
  seen.add(key);
  assert.equal(span.startLine, Number(line));
  assert.equal(span.endLine, Number(last));
  assert.ok(
    reason.trim() && ['R', 'M', 'J', 'U', 'X'].includes(kind),
    'invalid disposition ' + key,
  );
  assert.ok(
    ['qualified', 'proposed-oracle', 'indexed'].includes(grade),
    'invalid evidence grade ' + key,
  );
  assert.ok(grade !== 'indexed' || kind === 'U', 'indexed row carries a semantic verdict ' + key);
  if (span.original === 'J') {
    assert.equal(grade, 'qualified', 'unreviewed initial judgment ' + key);
    originalJudgments++;
  }
  grades[grade] = (grades[grade] ?? 0) + 1;
  const refs = owners.split(';');
  for (const ref of refs) {
    const [, path, num] = /^(.+):([1-9]\d*)$/.exec(ref);
    assert.ok(
      sources.get(path).lines[Number(num) - 1]?.trim(),
      'empty or out-of-range owner ' + ref,
    );
    if (/\.(?:test|spec)\.tsx?$/.test(path)) sourceTests.add(path);
  }
  if (status.startsWith('exact live context / ')) {
    const match = /^Live (\d+:\d+-\d+)\. /.exec(reason);
    assert.ok(match, 'missing live span ' + key);
    const peer = initial.get(match[1]);
    const review = liveReviews.get(match[1]);
    assert.ok(peer?.spec.live && review, 'missing reviewed live range ' + key);
    const a = groupOf(span),
      b = groupOf(peer);
    assert.ok(a && b, 'missing contract context ' + key);
    assert.ok(
      /^## (?:ADDED|MODIFIED) Requirements(?:$|\s)/.test(a.operation),
      'wrong delta direction ' + key,
    );
    assert.ok(a.scenario || a.lines.slice(1).some((s) => s.trim()), 'empty requirement ' + key);
    assert.equal(a.key, b.key, 'changed governing text or capability ' + key);
    assert.equal(liveGroups.get(a.key), 1, 'ambiguous live context ' + key);
    assert.equal(span.startLine - a.line, peer.startLine - b.line);
    assert.equal(span.endLine - span.startLine, peer.endLine - peer.startLine);
    assert.ok(
      sources
        .get(span.spec.path)
        .bytes.subarray(span.start, span.end)
        .equals(sources.get(peer.spec.path).bytes.subarray(peer.start, peer.end)),
      'changed source bytes ' + key,
    );
    assert.equal(kind, review.kind);
    assert.equal(status, 'exact live context / ' + review.status);
    assert.equal(reason, 'Live ' + match[1] + '. ' + review.rationale.replace(/\s+/g, ' ').trim());
    assert.ok(
      review.owners.filter((ref) => ref && ref !== '-').every((ref) => refs.includes(ref)),
      'missing live evidence owner ' + key,
    );
    assert.ok(refs.includes(peer.spec.path + ':' + peer.startLine));
    transferred++;
  }
  if (status.startsWith('same scenario ID / ')) {
    const id = /^#### Scenario:\s*\[([A-Z0-9-]+)\]/.exec(groupOf(span)?.scenario ?? '')?.[1];
    assert.ok(id && reason.includes('[' + id + ']'), 'missing case ID ' + key);
    const named = refs.some((ref) => {
      const [, p, n] = /^(.+):(\d+)$/.exec(ref);
      if (!/\.(?:test|spec)\.tsx?$/.test(p)) return false;
      return sources
        .get(p)
        .lines.slice(Number(n) - 1, Number(n) + 3)
        .join(' ')
        .includes('[' + id + ']');
    });
    assert.ok(named, 'missing tagged test declaration ' + key);
  }
}
assert.equal(specs.size, 486);
assert.equal(targets.size, 25742);
assert.equal(seen.size, targets.size);
assert.equal(originalJudgments, 21);
assert.equal(transferred, 117);
console.log(
  JSON.stringify({
    targets: seen.size,
    transferred,
    originalJudgments,
    grades,
    ownerFiles: sourceNames.size,
    testFiles: sourceTests.size,
  }),
);
