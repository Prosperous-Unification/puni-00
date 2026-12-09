import assert from 'node:assert/strict';
import { Buffer } from 'node:buffer';
import { execFileSync } from 'node:child_process';
import console from 'node:console';
import { createHash } from 'node:crypto';
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import process from 'node:process';
import { gzipSync, gunzipSync } from 'node:zlib';
import { fromMarkdown } from 'mdast-util-from-markdown';
import { gfmTableFromMarkdown } from 'mdast-util-gfm-table';
import { gfmTable } from 'micromark-extension-gfm-table';

const directory = import.meta.dir;
const baseline = '646f8bdd175eeb6d70ae7931bf122c8c55404ec1';
const pathOf = (name) => join(directory, name);
function read(name) {
  const bytes = readFileSync(pathOf(name));
  return name.endsWith('.gz') ? gunzipSync(bytes) : bytes;
}
function rows(name) {
  return read(name).toString().trimEnd().split('\n').slice(1);
}
const options = { extensions: [gfmTable()], mdastExtensions: [gfmTableFromMarkdown()] };
const disqualifying =
  /\b(?:should|shall|must|would|will|could|might|need(?:s|ed)? to|hypothetical|illustrative|planned|expected|expectation|prospective|examples?|templates?|pending|unverified|skipped checks?|not (?:run|executed|yet)|if|unless|assume|to run|to do|proposal|plan for|verification plan|acceptance criteria)\b/i;
const command =
  /^(?:(?:[A-Z_]+=[\w./-]+|env|-u [A-Z_]+)\s+)*(?:bunx?|nx|git|openspec|prettier|eslint|tsc|bash)\s+[^\n`;&|<>]+$/;
const suite =
  /^(?:(?:[\w@./-]+\.(?:test|spec)\.[cm]?[jt]sx?)|(?:[\w@./-]+:(?:test|lint|typecheck|check|build|e2e)(?::[\w-]+)*))$/;
const plainSubjects =
  /\b(?:suite|tests?|target|regression|vitest|bun|openspec|prettier|eslint|typecheck|lint|formatting|whitespace|diff check|cases?|conformance)\b/i;
const number = String.raw`(?:\d{1,3}(?:,\d{3})+|\d+|zero)`;
const metric = String.raw`${number}\s+(?:pass(?:ed|es)?|fail(?:ed|ures?)?|skips?|skipped|todo|filtered(?: out)?|tests?(?: (?:passed|failed))?|assertions?|expectations?|expect\(\) calls?|files?|items?|errors?|warnings?|targets?|checks?)`;
const measures = new RegExp(
  String.raw`^(?:(?:passed|failed|succeeded|exit(?:ed)? \d{1,3})\s*[:,—-]?\s*)?(?:${metric})(?:(?:,\s*|\s*/\s*|\s+across\s+|\s+and\s+)(?:${metric}))*(?:[, ]+(?:in )?\d+(?:\.\d+)?\s*(?:ms|s|seconds?))?$`,
  'i',
);
const status =
  /^(?:passed|failed|succeeded|success|exit(?:ed)? \d{1,3}|(?:passed|failed) \d+\/\d+)$/i;
function isSubject(text) {
  // Inline code has to identify an actual command shape, named suite or Nx target.
  if (
    /\b(?:reported|proved|succeeded|passed|failed|exited|refused|found|means|requires?|still|should|currently|is|was)\b/i.test(
      text.replace(/`[^`]+`/g, ''),
    )
  )
    return false;
  const tokens = [...text.matchAll(/`([^`]+)`/g)];
  if (tokens.length) {
    const runIn = /^`([^`]+)` in `([\w./-]+)`$/.exec(text);
    if (runIn) return command.test(runIn[1]);
    const recognized = tokens.every((t) => command.test(t[1]) || suite.test(t[1]));
    const rest = text.replace(/`[^`]+`/g, '').trim();
    return recognized && /^(?:(?:,|and)\s*)*$/.test(rest);
  }
  return /^[\w()/-]+(?: [\w()/-]+){0,8}$/i.test(text) && plainSubjects.test(text);
}
function parse(text) {
  const normalized = text
    .trim()
    .replace(/^[-*+] /, '')
    .replaceAll('**', '')
    .replace(/\s+/g, ' ')
    .replace(/[.;]$/, '')
    .replace(
      /^(?:Checks?|Verification|Focused regression|Final focused regression|Restored):\s+(?=`)/i,
      '',
    )
    .replace(/\s+\(`(?:\/tmp\/|[\w/-]+\/)?[\w.-]+\.(?:log|txt|json)`\)$/, '');
  if (disqualifying.test(normalized) || normalized.includes(';')) return;
  // Separate at the outcome, never at a colon inside an executable target.
  const split =
    /^(.+?)(?:\s*:\s+|\s+[—→]\s+|\s+(?=(?:exited |passed(?: |$)|failed(?: |$)|succeeded$)))(.+)$/i.exec(
      normalized,
    );
  if (!split || !isSubject(split[1])) return;
  const outcome = split[2]
    .replace(/[,;]?\s+\(\d+(?:\.\d+)?\s*(?:s|ms)\)$/, '')
    .replace(/\s*[:,—]\s*$/, '');
  if (status.test(outcome)) {
    const namedCheck =
      /`|\b(?:bun|nx|prettier|eslint|openspec|vitest|typecheck|lint|diff checks?)\b/i.test(
        split[1],
      );
    if (namedCheck || /\d/.test(outcome)) return 'status';
    return;
  }
  if (measures.test(outcome) && /\b(?:pass(?:ed|es)?|fail(?:ed|ures?)?)\b/i.test(outcome))
    return 'counts';
}
function flat(node) {
  return node.value ?? (node.children ?? []).map(flat).join('');
}
function observations(source, claims = [], raw = Buffer.from(source)) {
  const lines = source.split('\n'),
    found = new Map(),
    headings = [];
  function put(node, anchor, kind) {
    const { start, end } = node.position;
    found.set(start.line, [end.line, anchor[0], anchor[1], kind]);
  }
  function body(node, anchor) {
    if (node.type === 'list') {
      for (const item of node.children) {
        if (item.children.length === 1 && item.checked == null) body(item.children[0], anchor);
      }
    }
    if (node.type === 'paragraph') {
      const { start, end } = node.position;
      const text = lines
        .slice(start.line - 1, end.line)
        .join(' ')
        .trim();
      const kind = parse(text);
      if (kind) put(node, anchor, kind);
      // A Markdown paragraph may span independently punctuated recorded sentences.
      // Match the complete inventory range, with an actual sentence boundary on both sides.
      if (
        !kind &&
        !disqualifying.test(text) &&
        !/[?]|\b(?:guide|instructions?|recipe|procedure)\b|(?:^|[.!;]\s+)(?:run|ship|deploy|ensure|verify|expect|use|require|keep|execute|install|delete|remove|add|check|set|allow|refuse)\s/i.test(
          text,
        )
      ) {
        for (let n = start.line; n <= end.line; n++)
          for (const [key, , last, lo, hi] of byStart.get(n) ?? []) {
            if (last > end.line) continue;
            const wording = raw.subarray(lo, hi).toString().trim();
            if (!wording.endsWith('.')) continue;
            const before = raw
              .subarray(lineOffsets[start.line - 1], lo)
              .toString()
              .trim();
            if (before && !/[.]$/.test(before)) continue;
            const after = raw
              .subarray(hi, lineOffsets[end.line] ?? raw.length)
              .toString()
              .trim();
            if (after && !/^(?:[A-Z`]|[-*] )/.test(after)) continue;
            const form = parse(wording);
            if (form) found.set(key, [last, anchor[0], anchor[1], 'sentence-' + form]);
          }
      }
    }
    if (node.type === 'table') {
      const [header, ...rest] = node.children;
      if (
        header.children.length !== 2 ||
        !/^(?:command|check|test|suite|target)$/i.test(flat(header.children[0]).trim()) ||
        !/^(?:result|observed result|outcome|observed outcome|status)$/i.test(
          flat(header.children[1]).trim(),
        )
      )
        return;
      for (const tr of rest) {
        if (tr.children.length !== 2 || tr.position.start.line !== tr.position.end.line) continue;
        const cells = lines[tr.position.start.line - 1]
          .trim()
          .replace(/^\||\|$/g, '')
          .split('|')
          .map((s) => s.trim());
        if (cells.length !== 2) continue;
        const kind = parse(cells[0] + ': ' + cells[1]);
        if (kind) put(tr, anchor, 'table-' + kind);
      }
    }
  }
  const byStart = new Map(),
    lineOffsets = [0];
  for (let n = raw.indexOf(10); n !== -1; n = raw.indexOf(10, n + 1)) lineOffsets.push(n + 1);
  for (const claim of claims) {
    if (!byStart.has(claim[1])) byStart.set(claim[1], []);
    byStart.get(claim[1]).push(claim);
  }
  let previous;
  for (const node of fromMarkdown(source, options).children) {
    if (node.type === 'heading') {
      headings.length = node.depth;
      const title = flat(node);
      const dates = title.match(/\b20\d\d-\d\d-\d\d\b/g) ?? [];
      const date =
        dates.length === 1 &&
        !Number.isNaN(Date.parse(dates[0])) &&
        new Date(dates[0]).toISOString().startsWith(dates[0])
          ? dates[0]
          : null;
      headings[node.depth - 1] = [node.position.start.line, date, title];
    } else {
      const anchor = headings.filter((h) => h?.[1]).at(-1);
      // A preceding "Expected:" or other lead-in may govern a complete following list/table.
      if (
        anchor &&
        !headings.some((h) => h && disqualifying.test(h[2])) &&
        !(
          previous?.type === 'paragraph' &&
          /:\s*$/.test(flat(previous)) &&
          disqualifying.test(flat(previous))
        )
      )
        body(node, anchor);
    }
    previous = node;
  }
  return found;
}
// A warning about a skipped rule establishes neither a suite run nor its outcome.
assert.equal(parse('Initial pre-graph lint warned that rule was skipped.'), undefined);
const fixture = '## Focused verification (2026-10-12)\n\n- `bun test src`: 13 pass, 0 fail.\n';
assert.equal(observations(fixture).get(3)?.at(-1), 'counts');
for (const bad of [
  fixture.replace('verification', 'verification plan'),
  fixture.replace('2026-10-12', '2026-02-31'),
  fixture.replace('2026-10-12', 'yesterday'),
  fixture.replace('- `', 'Expected results:\n\n- `'),
  fixture.replace('13 pass', 'should pass'),
  fixture.replace('0 fail.', '0 fail. Ship on success.'),
  fixture.replace('- `', '## Sibling\n\n- `'),
  fixture.replace('- `', '```text\n- `') + '```',
  fixture.replace('`bun test src`', 'sample'),
  fixture.replace('13 pass, 0 fail.', '`bun test src`'),
  fixture.replace('- `', '> - `'),
  fixture.replace('- `', '- [ ] `'),
])
  assert.equal(observations(bad).size, 0, bad);
function selectedSentence(continuation) {
  const sentence = '`bun test src`: 13 pass, 0 fail.';
  const prefix = '## Checks 2026-10-12\n\n';
  const lo = Buffer.byteLength(prefix),
    hi = lo + Buffer.byteLength(sentence);
  return observations(prefix + sentence + ' ' + continuation, [['candidate', 3, 3, lo, hi]]).get(
    'candidate',
  );
}
assert.equal(selectedSentence('Prettier passed.').at(-1), 'sentence-counts');
assert.equal(selectedSentence('Ship on success.'), undefined);
assert.equal(selectedSentence('Expected failure follows.'), undefined);
const tab =
  fixture.split('\n\n')[0] +
  '\n\n| Command | Observed result |\n| --- | --- |\n| `bun test src` | exited 1 |\n';
assert.equal(observations(tab).size, 1);
assert.equal(observations(tab.replace('Observed result', 'Expected result')).size, 0);

const files = rows('files.tsv').map((s) => s.split('\t')),
  journals = new Map();
for (const row of files)
  if (row[1] === 'baseline' && /^openspec\/changes\/[^/]+\/verify\.md$/.test(row[2]))
    journals.set(row[0], { row, claims: [] });
const frame = read('pending-sample-frame.bits.gz');
assert.equal(
  createHash('sha256').update(frame).digest('hex'),
  'aeb267cf34c9b3ea573b48605aa48f1439260350309cc81f793f8b16d7671f53',
);
const excluded = new Set([
  ...rows('pending-source-runs.tsv.gz').map((s) => s.split('\t', 1)[0]),
  ...rows('pending-structural-labels.tsv.gz').map((s) => s.split('\t', 1)[0]),
  ...rows('pending-sample.tsv').map((s) => s.split('\t')[5]),
]);
for (const s of rows('registry-journal-claims.tsv.gz')) {
  const [id, , , lo, hi] = s.split('\t');
  excluded.add(id + ':' + lo + '-' + hi);
}
const linked = new Map();
for (const s of rows('linked-outcomes.tsv.gz')) {
  const [id, , , line] = s.split('\t', 4);
  if (!linked.has(id)) linked.set(id, new Set());
  linked.get(id).add(+line);
}
let u = 0,
  pending = 0;
for (const s of rows('claims.tsv.gz')) {
  const [id, first, last, lo, hi, initial] = s.split('\t');
  if (initial !== 'U' || files[+id - 1][1] !== 'baseline') continue;
  const open = Boolean(frame[u >> 3] & (1 << (u % 8)));
  u++;
  const journal = journals.get(id);
  if (!journal || !open) continue;
  const key = id + ':' + lo + '-' + hi;
  if (excluded.has(key)) continue;
  journal.claims.push([key, +first, +last, +lo, +hi]);
  pending++;
}
assert.equal(u, 400003);
const emitted = [
  'span\tclassification\tgrade\tdate\tdate_heading_line\tfirst_line\tlast_line\tobservation',
];
const paths = new Set();
let priorParts = 0;
for (const [id, { row, claims }] of journals) {
  if (!claims.length) continue;
  const raw = execFileSync('git', ['show', baseline + ':' + row[2]], {
    maxBuffer: 10 * 1024 * 1024,
  });
  assert.equal(
    createHash('sha1')
      .update('blob ' + raw.length + '\0')
      .update(raw)
      .digest('hex'),
    row[4],
  );
  const source = raw.toString(),
    nodes = observations(source, claims, raw),
    lines = source.split('\n');
  for (const [key, first, last, lo, hi] of claims) {
    const sentence = nodes.get(key),
      node = sentence ?? nodes.get(first);
    if (!node || node[0] !== last) continue;
    const actual = raw.subarray(lo, hi).toString().trim();
    if (
      !sentence &&
      actual !==
        lines
          .slice(first - 1, last)
          .join('\n')
          .trim()
    )
      continue;
    if (
      Array.from({ length: last - first + 1 }, (_, n) => n + first).some((n) =>
        linked.get(id)?.has(n),
      )
    ) {
      priorParts++;
      continue;
    }
    emitted.push([key, 'H', 'whole', node[2], node[1], first, last, node[3]].join('\t'));
    paths.add(id);
  }
}
const output = Buffer.from(emitted.join('\n') + '\n');
const name = pathOf('dated-run-claims.tsv.gz');
if (process.argv[2] === '--write') writeFileSync(name, gzipSync(output));
else {
  assert.equal(process.argv.length, 2);
  assert.deepEqual(gunzipSync(readFileSync(name)), output);
}
console.log(
  JSON.stringify({
    journals: journals.size,
    pendingBeforeLineExclusions: pending,
    priorLinkedLinesSkipped: priorParts,
    whole: emitted.length - 1,
    files: paths.size,
  }),
);
