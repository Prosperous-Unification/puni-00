import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { gunzipSync } from 'node:zlib';
import { fileURLToPath, URL } from 'node:url';
import console from 'node:console';
import process from 'node:process';

const revision = '646f8bdd175eeb6d70ae7931bf122c8c55404ec1';
const design = 'docs/superpowers/specs/2026-09-19-code-organization-design.md';
const folder = new URL('./', import.meta.url);
const review = process.argv[2] ?? fileURLToPath(new URL('architecture-design-claims.tsv', folder));
const additional =
  process.argv[3] ?? fileURLToPath(new URL('architecture-design-additional.tsv', folder));
const fileId = '3138';
const blob = 'a7c90e16e9f5e953b5fe43501a80417f7c3d684b';

function splitRows(bytes) {
  return bytes.toString('utf8').trimEnd().split('\n').slice(1);
}

const inventory = splitRows(readFileSync(new URL('files.tsv', folder)))
  .map((row) => row.split('\t'))
  .find(([id]) => id === fileId);
if (inventory?.[1] !== 'baseline' || inventory[2] !== design || inventory[4] !== blob) {
  throw new Error('Design inventory does not match the pinned file');
}
if (
  execFileSync('git', ['rev-parse', revision + ':' + design], { encoding: 'utf8' }).trim() !== blob
) {
  throw new Error('Pinned design blob differs');
}
const bytes = execFileSync('git', ['cat-file', 'blob', blob]);
const initial = splitRows(gunzipSync(readFileSync(new URL('claims.tsv.gz', folder))))
  .filter((row) => row.startsWith(fileId + '\t'))
  .map((row) => row.split('\t'));
const unresolved = initial.filter((fields) => fields[5] === 'U');
const remainder = initial.filter((fields) => fields[5] !== 'U');
if (initial.length !== 347 || unresolved.length !== 279 || remainder.length !== 68) {
  throw new Error('Expected one review per initially U span of the pinned design');
}

function lineAt(offset) {
  return 1 + bytes.subarray(0, offset).filter((byte) => byte === 10).length;
}

const sources = new Map();
function checkOwner(locator) {
  const match = /^([^:]+):([1-9]\d*)$/.exec(locator);
  if (!match) throw new Error('Invalid owner ' + locator);
  const [, path, number] = match;
  if (!sources.has(path)) {
    const source = execFileSync('git', ['show', revision + ':' + path], { encoding: 'utf8' });
    sources.set(path, source.trimEnd().split('\n'));
  }
  if (!sources.get(path)[Number(number) - 1]?.trim()) {
    throw new Error('Empty or absent owner line ' + locator);
  }
}

const covered = new Set();
function verifyLedger(path, expected, scope) {
  const rows = splitRows(readFileSync(path));
  if (rows.length !== expected.length)
    throw new Error('Expected one review per ' + scope + ' span of the pinned design');
  const counts = { R: 0, M: 0, J: 0, X: 0, U: 0 };
  for (const [index, row] of rows.entries()) {
    const [id, start, end, first, last, disposition, status, owners, rationale, ...extra] =
      row.split('\t');
    const [originalId, originalFirst, originalLast, originalStart, originalEnd] = expected[index];
    // Proof: a scratch ledger missing its last record refused the coverage count. Swapping
    // two equal-length records, or replacing an owner with a nonexistent line, also refused.
    if (
      id !== originalId ||
      first !== originalFirst ||
      last !== originalLast ||
      start !== originalStart ||
      end !== originalEnd ||
      lineAt(Number(start)) !== Number(first) ||
      lineAt(Number(end) - 1) !== Number(last)
    ) {
      throw new Error('Baseline byte/line identity differs at ' + start);
    }
    if (!Object.hasOwn(counts, disposition) || !status || !owners || !rationale || extra.length) {
      throw new Error('Incomplete review at ' + start);
    }
    for (const owner of owners.split(';')) checkOwner(owner);
    const locator = [id, start, end].join(':');
    if (covered.has(locator)) throw new Error('Repeated covered span ' + locator);
    covered.add(locator);
    counts[disposition]++;
  }
  return counts;
}

const counts = verifyLedger(review, unresolved, 'initially U');
const additionalCounts = verifyLedger(additional, remainder, 'previously classified');
if (covered.size !== initial.length) throw new Error('Incomplete coverage of the design');
const totalCounts = Object.fromEntries(
  Object.entries(counts).map(([key, count]) => [key, count + additionalCounts[key]]),
);
console.log(
  JSON.stringify({
    revision,
    design,
    blob,
    initial: initial.length,
    reviewed: unresolved.length,
    counts,
    additional: remainder.length,
    additionalCounts,
    total: covered.size,
    totalCounts,
  }),
);
