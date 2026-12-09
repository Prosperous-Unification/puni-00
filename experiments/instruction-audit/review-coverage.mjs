import { wholeClaimLedgers } from './claim-parts.mjs';
import { allDesignLedgers } from './design-ledgers.mjs';
import { Buffer } from 'node:buffer';
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { gzipSync, gunzipSync } from 'node:zlib';
import process from 'node:process';

function rows(name) {
  const bytes = readFileSync(join(import.meta.dir, name));
  return (name.endsWith('.gz') ? gunzipSync(bytes) : bytes)
    .toString()
    .trimEnd()
    .split('\n')
    .slice(1);
}
const files = rows('files.tsv').map((line) => line.split('\t'));
const byPath = new Map(files.filter((row) => row[1] === 'baseline').map((row) => [row[2], row[0]]));
const currentSources = new Set(
  files
    .filter((row) => row[1] === 'baseline' && row[6] === 'other' && Number(row[5]) > 40)
    .map((row) => row[4]),
);
const copies = new Set(rows('historical-source-copies.tsv').map((line) => line.split('\t')[0]));
for (const [id, snapshot, , , blob, , role] of files)
  if (snapshot === 'baseline' && role === 'text-record' && currentSources.has(blob)) copies.add(id);
const spans = new Set();
for (const name of [
  'domain-claims.tsv.gz',
  'product-prompt-claims.tsv.gz',
  'text-record-claims.tsv.gz',
  'captured-markdown-spans.tsv.gz',
  'markdown-receipts.tsv.gz',
  'dom-receipt-claims.tsv.gz',
  'bun-diff-receipts.tsv.gz',
  'skill-spans.tsv.gz',
  'delta-contract-claims.tsv.gz',
  'other-text-claims.tsv',
  'dated-run-claims.tsv.gz',
  'pending-source-runs.tsv.gz',
  'pending-structural-labels.tsv.gz',
  'mcp-catalog-claims.tsv',
])
  for (const line of rows(name)) spans.add(line.split('\t', 1)[0]);
// Proof: a shifted source line and misplaced ledger columns both passed the former coverage report.
const originalReadings = new Map();
for (const ledger of wholeClaimLedgers) {
  for (const line of rows(ledger)) {
    const [id, start, end, first, last, grade, , , , initial] = line.split('\t');
    const key = id + ':' + start + '-' + end;
    const source = [first, last, initial].join(':');
    const earlier = originalReadings.get(key);
    if (earlier && earlier !== source) throw Error(ledger + ' disagrees on original range ' + key);
    originalReadings.set(key, source);
    if (grade === 'qualified' && initial === 'U') spans.add(key);
  }
}
for (const line of rows('pending-sample-readings.tsv.gz')) {
  const [key, , grade] = line.split('\t');
  if (grade === 'whole') spans.add(key);
}
for (const line of rows('connected-graph-ranges.tsv.gz')) {
  const [id, low, high, initial, , decision] = line.split('\t');
  if (initial === 'U' && decision === 'structure') spans.add(id + ':' + low + '-' + high);
}
for (const line of rows('root-migration-ranges.tsv.gz')) {
  const [id, , , low, high, initial, , , , grade] = line.split('\t');
  if (initial === 'U' && ['qualified', 'record', 'custody'].includes(grade))
    spans.add(id + ':' + low + '-' + high);
}
for (const line of rows('returned-error-claims.tsv')) {
  const [id, low, high, initial] = line.split('\t');
  if (initial === 'U') spans.add(id + ':' + low + '-' + high);
}
for (const line of rows('record-custody-claims.tsv.gz')) {
  const [id, , , low, high, , , , grade] = line.split('\t');
  if (grade === 'qualified') spans.add(id + ':' + low + '-' + high);
}
for (const line of rows('archive-origin-spans.tsv.gz')) {
  const [span, , , predecessor, , current, template, , classification] = line.split('\t');
  if (predecessor || current || template || classification) spans.add(span);
}
const designSpans = new Set(
  allDesignLedgers.flatMap(rows).map((line) => {
    const [id, start, end] = line.split('\t');
    return id + ':' + start + '-' + end;
  }),
);
for (const line of rows('parity-report-claims.tsv.gz')) {
  const [id, low, high, , , , , , coverage] = line.split('\t');
  if (coverage === 'complete') spans.add(id + ':' + low + '-' + high);
}
for (const ledger of ['archive-tail-claims.tsv.gz', 'evidence-breadth-claims.tsv.gz']) {
  for (const line of rows(ledger)) {
    const [id, , , start, end] = line.split('\t');
    spans.add(id + ':' + start + '-' + end);
  }
}
for (const line of rows('research-boundary-claims.tsv.gz')) {
  const [id, , , low, high, , , , , , grade] = line.split('\t');
  if (grade === 'qualified') spans.add(id + ':' + low + '-' + high);
}
for (const line of rows('registry-journal-claims.tsv.gz')) {
  const [id, , , low, high, , , , , grade] = line.split('\t');
  if (grade === 'qualified') spans.add(id + ':' + low + '-' + high);
}
for (const line of rows('delta-owner-spans.tsv')) {
  const [id, low, high, , initial, , , grade] = line.split('\t');
  if (initial === 'U' && grade === 'qualified') spans.add(id + ':' + low + '-' + high);
}
for (const line of [...rows('markdown-structure.tsv.gz'), ...rows('recorded-faults.tsv.gz')]) {
  const [id, start, end] = line.split('\t');
  spans.add(id + ':' + start + '-' + end);
}
for (const ledger of [
  'local-setup-claims.tsv',
  'refactor-guidance.tsv',
  'plan-patch-claims.tsv.gz',
  'plan-project-port-claims.tsv.gz',
  'init-brief-claims.tsv',
]) {
  for (const line of rows(ledger)) {
    const [id, start, end] = line.split('\t');
    designSpans.add(id + ':' + start + '-' + end);
  }
}
for (const line of rows('decision-claims.tsv')) {
  const [id, start, end] = line.split('\t');
  spans.add(id + ':' + start + '-' + end);
}
for (const line of rows('change-design-claims.tsv.gz')) {
  const [id, low, high, , , , , , , grade] = line.split('\t');
  if (grade === 'qualified') designSpans.add(id + ':' + low + '-' + high);
}
for (const line of rows('http-contract-claims.tsv.gz')) {
  const [id, low, high, , , , , , , grade] = line.split('\t');
  if (grade === 'qualified') designSpans.add(id + ':' + low + '-' + high);
}
for (const ledger of [
  'task-review-claims.tsv.gz',
  'runbook-audit-claims.tsv.gz',
  'cross-project-task-claims.tsv.gz',
]) {
  for (const line of rows(ledger)) {
    const [id, , low, high, , initial] = line.split('\t');
    if (initial === 'U') spans.add(id + ':' + low + '-' + high);
  }
}
for (const line of rows('retained-plan-labels.tsv'))
  for (const key of line.split('\t')[7].split(' ')) designSpans.add(key);
for (const line of rows('live-contract-claims.tsv')) {
  const [id, , , , start, end] = line.split('\t');
  spans.add(id + ':' + start + '-' + end);
}
const lineRanges = new Map();
const byteRanges = new Map();
function addRange(ranges, id, low, high) {
  if (!id) throw Error('Missing baseline file');
  if (!ranges.has(id)) ranges.set(id, []);
  ranges.get(id).push([Number(low), Number(high)]);
}
for (const [path, ledger] of [
  ['AGENTS.md', 'root-claims.tsv'],
  ['LLM_README.md', 'index-claims.tsv'],
]) {
  for (const line of rows(ledger))
    for (const range of line.split('\t', 1)[0].split(',')) {
      const [low, high = low] = range.split('-');
      addRange(lineRanges, byPath.get(path), low, high);
    }
}
for (const line of rows('fence-dispositions.tsv')) {
  const [path, low, high] = line.split('\t');
  addRange(lineRanges, byPath.get(path), low, high);
}
for (const line of [
  'plan-frontend-patch-members.tsv.gz',
  'plan-remaining-patch-members.tsv.gz',
].flatMap(rows)) {
  const [path, , , low, high] = line.split('\t');
  addRange(byteRanges, byPath.get(path), low, high);
}
for (const line of ['plan-instructions.tsv', 'source-excerpts.tsv'].flatMap(rows)) {
  const [id, low, high] = line.split('\t');
  addRange(byteRanges, id, low, high);
}
for (const line of rows('module-check-repetitions.tsv')) {
  const [id, low, high] = line.split('\t');
  addRange(byteRanges, id, low, high);
}
for (const line of rows('journal-output-copy.tsv')) {
  const [key] = line.split('\t');
  const [id, low, high] = key.split(/[:-]/);
  addRange(byteRanges, id, low, high);
}
for (const line of rows('verify-repeat-edits.tsv.gz')) {
  const [id, low, high] = line.split('\t');
  addRange(byteRanges, id, low, high);
}
for (const line of rows('open-task-comments.tsv')) {
  const [id, , low, high] = line.split('\t');
  addRange(byteRanges, id, low, high);
}
for (const line of rows('proposal-claims.tsv.gz')) {
  const [id, low, high] = line.split('\t');
  addRange(byteRanges, id, low, high);
}
for (const line of rows('plan-exact.tsv')) {
  for (const locator of line.split('\t')[4].split(' ')) {
    const [id, low, high] = locator.split(':');
    addRange(byteRanges, id, low, high);
  }
}
function contains(ranges, id, start, end) {
  return (
    ranges.get(id)?.some(([low, high]) => low <= Number(start) && high >= Number(end)) ?? false
  );
}
const groups = new Map();
const mode = process.argv[2];
const pending = mode === '--write-pending' || mode === '--verify-pending';
const ranges = mode === '--pending-ranges';
if (mode && mode !== '--paths' && !pending && !ranges)
  throw Error(
    'Usage: review-coverage.mjs [--paths|--pending-ranges|--write-pending|--verify-pending]',
  );
const pendingBits = [];
let ordinal = 0;
const perFile = pending || mode === '--paths';
for (const row of rows('claims.tsv.gz')) {
  const [id, first, last, low, high, label] = row.split('\t');
  const [, snapshot, path, , , , role] = files[Number(id) - 1];
  const key = id + ':' + low + '-' + high;
  if (originalReadings.has(key)) {
    if (originalReadings.get(key) !== [first, last, label].join(':'))
      throw Error('Review differs from original inventory at ' + path + ' ' + key);
    originalReadings.delete(key);
  }
  if (label !== 'U' || snapshot !== 'baseline') continue;
  const index = ordinal++;
  const byte = Math.floor(index / 8);
  if (pending && index % 8 === 0) pendingBits.push(0);
  const group = perFile ? path : role;
  const counts = groups.get(group) ?? { count: 0, supplemental: 0 };
  counts.count++;
  if (
    spans.delete(id + ':' + low + '-' + high) ||
    designSpans.has(id + ':' + low + '-' + high) ||
    copies.has(id) ||
    contains(lineRanges, id, first, last) ||
    contains(byteRanges, id, low, high)
  )
    counts.supplemental++;
  else {
    if (pending) pendingBits[byte] |= 1 << (index % 8);
    if (ranges) process.stdout.write([role, id, low, high, first, last, path].join('\t') + '\n');
  }
  groups.set(group, counts);
}
if (originalReadings.size)
  throw Error('Missing original claim for ' + originalReadings.keys().next().value);
if (spans.size)
  throw Error('Unknown baseline review locators: ' + [...spans].slice(0, 4).join(', '));
function formatCoverage(totals, label, onlyPending = false) {
  const order = [...totals]
    .filter(([, r]) => !onlyPending || r.count > r.supplemental)
    .sort(
      ([a, x], [b, y]) =>
        (onlyPending ? y.count - y.supplemental - (x.count - x.supplemental) : 0) ||
        a.localeCompare(b, 'en'),
    );
  return (
    [
      label + '\tinitial_U\twith_review_or_copy_evidence\toutside_supplements',
      ...order.map(([key, r]) =>
        [key, r.count, r.supplemental, r.count - r.supplemental].join('\t'),
      ),
    ].join('\n') + '\n'
  );
}
const output = formatCoverage(groups, perFile ? 'path' : 'role', pending);
if (pending) {
  const file = join(import.meta.dir, 'pending-by-file.tsv.gz');
  const bitFile = join(import.meta.dir, 'pending-current.bits.gz');
  const bits = Buffer.from(pendingBits);
  const roles = new Map();
  for (const [path, counts] of groups) {
    const role = files[Number(byPath.get(path)) - 1][6];
    const roleCounts = roles.get(role) ?? { count: 0, supplemental: 0 };
    roleCounts.count += counts.count;
    roleCounts.supplemental += counts.supplemental;
    roles.set(role, roleCounts);
  }
  const roleFile = join(import.meta.dir, 'review-coverage.tsv');
  const roleTable = formatCoverage(roles, 'role');
  if (mode === '--write-pending') {
    writeFileSync(roleFile, roleTable);
    writeFileSync(file, gzipSync(output));
    writeFileSync(bitFile, gzipSync(bits));
  } else if (readFileSync(roleFile, 'utf8') !== roleTable)
    throw Error('Role coverage differs from scoped evidence');
  else if (!gunzipSync(readFileSync(bitFile)).equals(bits))
    throw Error('Pending range membership differs from scoped evidence');
  else if (gunzipSync(readFileSync(file)).toString() !== output)
    throw Error('Pending file ledger differs from scoped evidence');
} else if (!ranges) process.stdout.write(output);
