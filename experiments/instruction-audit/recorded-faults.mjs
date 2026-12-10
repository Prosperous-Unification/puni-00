import assert from 'node:assert/strict';
import console from 'node:console';
import { readFileSync, writeFileSync } from 'node:fs';
import { basename, join } from 'node:path';
import process from 'node:process';
import { gzipSync, gunzipSync } from 'node:zlib';
import { fromMarkdown } from 'mdast-util-from-markdown';
import { gfmTableFromMarkdown } from 'mdast-util-gfm-table';
import { gfmTable } from 'micromark-extension-gfm-table';
import { visitBlobs } from './blob-lines.mjs';

const directory = import.meta.dir;
const files = readFileSync(join(directory, 'files.tsv'), 'utf8')
  .trimEnd()
  .split('\n')
  .slice(1)
  .map((line) => line.split('\t'))
  .filter((row) => row[1] === 'baseline');
const fileIds = new Map(files.map((r) => [r[2], r[0]]));
const tests = new Map();
for (const entry of files.filter((r) => /\.(?:test|spec)\.[cm]?[jt]sx?$/.test(r[2]))) {
  const name = basename(entry[2]);
  const siblings = tests.get(name) ?? [];
  siblings.push(entry);
  tests.set(name, siblings);
}
function sources(text) {
  const owners = new Set();
  for (const [path] of text.matchAll(/[\w./@-]+\.(?:test|spec)\.[cm]?[jt]sx?\b/g)) {
    const exact = fileIds.get(path);
    const siblings = tests.get(basename(path))?.filter((r) => r[2].endsWith('/' + path)) ?? [];
    if (exact) owners.add(exact);
    else if (siblings.length === 1) owners.add(siblings[0][0]);
  }
  return [...owners].sort((a, b) => Number(a) - Number(b)).join(',');
}

const faultHeading =
  /^(?:(?:deliberate|injected|single|production|one-at-a-time|r5|removed|mutated|controlled) )*(?:fault|mutation|sabotage)(?: injected| applied| \(watched\))?$/;
const outcomeHeading =
  /^(?:observed(?: (?:result|outcome|failure|negative|effect|output|production-path failure|production-oracle failure))?|literal fragment observed|what (?:the run reported|failed)|watched failure)$/;
const otherHeading =
  /^(?:#|id|where|check(?: \(file(?::line)?\))?|guard|test that observed (?:it|it failing|the failure)|focused test|production-path test|test that went red)$/;
const prospective =
  /\b(?:should|must|shall|would|will|pending|unverified|planned|proposed|not run|not yet|not executed|to be tested|to be run|needs? to)\b/i;
const observed =
  /\b(?:fail(?:ed|s|ure)?|pass(?:ed)?|rejected|refused|returned|received|reported|threw|timed out|exited|exit(?: code)? [012]|restored|assertionerror|typeerror|ts\d{4})\b/i;
const options = { extensions: [gfmTable()], mdastExtensions: [gfmTableFromMarkdown()] };
function plain(node) {
  return typeof node.value === 'string' ? node.value : (node.children ?? []).map(plain).join('');
}
function observations(text) {
  const rows = new Map();
  if (!/^\s*\|[^\n]*\b(?:fault|mutation|sabotage)\b/im.test(text)) return rows;
  const section = [];
  const hypothetical =
    /\b(?:examples?|templates?|expected|planned|prospective|hypothetical|to run|still required)\b/i;
  for (const node of fromMarkdown(text, options).children) {
    if (node.type === 'heading') {
      section.length = node.depth;
      section[node.depth - 1] = plain(node);
    }
    if (node.type !== 'table' || section.some((heading) => hypothetical.test(heading))) continue;
    const [header, ...body] = node.children;
    const headings = header.children.map((c) => plain(c).trim().toLowerCase());
    const faults = headings.filter((h) => faultHeading.test(h));
    const outcomes = headings.filter((h) => outcomeHeading.test(h));
    if (
      faults.length !== 1 ||
      outcomes.length !== 1 ||
      headings.some(
        (h) => !faultHeading.test(h) && !outcomeHeading.test(h) && !otherHeading.test(h),
      )
    )
      continue;
    const outcome = headings.indexOf(outcomes[0]);
    const fault = headings.indexOf(faults[0]);
    for (const tr of body) {
      const cells = tr.children.map((c) => plain(c).trim());
      if (
        cells.length !== headings.length ||
        tr.position.start.line !== tr.position.end.line ||
        cells.some((c) => !c || /^(?:same|ditto|n\/a|none|[-—])$/i.test(c)) ||
        cells.some((c) => prospective.test(c)) ||
        !observed.test(cells[outcome]) ||
        cells[fault].length < 4
      )
        continue;
      rows.set(tr.position.start.line, [
        header.position.start.line,
        faults[0],
        outcomes[0],
        sources(cells.join(' ')),
      ]);
    }
  }
  return rows;
}
const fixture =
  '| Fault injected | Observed failure |\n| --- | --- |\n| Remove clock read | clock.test.ts returned 0 |';
assert.equal(observations(fixture).size, 1);
for (const negative of [
  fixture.replace('Observed failure', 'Expected failure'),
  '## Example\n\n' + fixture,
  fixture.replace('returned 0', 'would have failed'),
  fixture.replace('Remove clock read', 'not run'),
  '```md\n' + fixture + '\n```',
  fixture.replace('|\n', '| Future plan |\n'),
])
  assert.equal(observations(negative).size, 0);
const claims = new Map();
const documents = files.filter((r) => r[3].startsWith('100') && r[2].endsWith('.md'));
const documentsById = new Set(documents.map((r) => r[0]));
for (const line of gunzipSync(readFileSync(join(directory, 'claims.tsv.gz')))
  .toString()
  .split('\n')) {
  const [id, first, last, start, end, label] = line.split('\t');
  if (label !== 'U' || !documentsById.has(id) || first !== last) continue;
  if (!claims.has(id)) claims.set(id, []);
  claims.get(id).push([Number(first), start, end]);
}
const ledger = [
  'file_id\tstart_byte\tend_byte\trow_line\tclass\theader_line\tfault_column\tobserved_column\tresolved_test_file_ids',
];
const outcomes = new Set();
const cited = new Set();
visitBlobs(
  documents.filter((r) => claims.has(r[0])),
  (path, lines) => {
    const id = fileIds.get(path);
    const found = observations(lines.join('\n'));
    for (const [line, start, end] of claims.get(id)) {
      const row = found.get(line);
      if (!row) continue;
      ledger.push([id, start, end, line, 'H', ...row].join('\t'));
      outcomes.add(id + ':' + line);
      if (row[3]) cited.add(id + ':' + line);
    }
  },
);
const encoded = ledger.join('\n') + '\n';
const destination = join(directory, 'recorded-faults.tsv.gz');
if (process.argv[2] === '--write') writeFileSync(destination, gzipSync(encoded));
else if (process.argv[2] === '--verify')
  assert.equal(gunzipSync(readFileSync(destination)).toString(), encoded);
else throw Error('Usage: recorded-faults.mjs --write|--verify');
console.log(
  JSON.stringify({
    spans: ledger.length - 1,
    rows: outcomes.size,
    rowsWithLocatedTest: cited.size,
  }),
);
