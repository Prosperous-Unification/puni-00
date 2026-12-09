import assert from 'node:assert/strict';
import { Buffer } from 'node:buffer';
import console from 'node:console';
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import process from 'node:process';
import { stripVTControlCharacters } from 'node:util';
import { gunzipSync, gzipSync } from 'node:zlib';
import { fromMarkdown } from 'mdast-util-from-markdown';
import { gfmTableFromMarkdown } from 'mdast-util-gfm-table';
import { gfmTable } from 'micromark-extension-gfm-table';
import ts from 'typescript';
import { visitBlobs } from './blob-lines.mjs';

const audit = import.meta.dir;
const files = readFileSync(join(audit, 'files.tsv'), 'utf8')
  .trimEnd()
  .split('\n')
  .slice(1)
  .map((line) => line.split('\t'))
  .filter((row) => row[1] === 'baseline' && row[3].startsWith('100'));
const sourcePaths = new Set(files.map((row) => row[2]));
const titles = new Map();
const words = /[\p{L}\p{N}_]+/gu;
const options = { extensions: [gfmTable()], mdastExtensions: [gfmTableFromMarkdown()] };
const compact = (text) => text.replace(/\s+/gu, ' ').trim();
function evidence(title) {
  title = compact(title);
  if (title.length < 20 || !/^[\p{L}\p{N}_]/u.test(title) || [...title.matchAll(words)].length < 4)
    return;
  if (!titles.has(title)) titles.set(title, { title, declarations: [], runs: [] });
  return titles.get(title);
}
function declarations(path, lines, register = evidence) {
  const source = ts.createSourceFile(
    path,
    lines.join('\n'),
    ts.ScriptTarget.Latest,
    false,
    path.endsWith('x') ? ts.ScriptKind.TSX : ts.ScriptKind.TS,
  );
  function visit(node) {
    if (ts.isCallExpression(node) && ['it', 'test'].includes(node.expression.getText(source))) {
      const arg = node.arguments[0];
      if (arg && ts.isStringLiteralLike(arg) && node.arguments.length >= 2) {
        const line = source.getLineAndCharacterOfPosition(arg.getStart(source)).line + 1;
        register(arg.text)?.declarations.push({ path, line });
      }
    }
    ts.forEachChild(node, visit);
  }
  visit(source);
}
function failedRun(path, lines, register = evidence) {
  lines = lines.map(stripVTControlCharacters);
  if (
    lines.filter((l) => /^bun test v\d/.test(l)).length !== 1 ||
    !lines.some((l) => /^Ran \d+ tests? across \d+ files?\./.test(l))
  )
    return;
  const failed = lines.filter((l) => l.startsWith('(fail) '));
  const totals = lines.filter((l) => /^\s*\d+ fail\s*$/.test(l));
  if (totals.length !== 1 || !failed.length || parseInt(totals[0], 10) !== failed.length) return;
  let suite;
  for (const [index, line] of lines.entries()) {
    if (/^[^\s].*\.(?:spec|test)\.[cm]?[jt]sx?:$/.test(line)) suite = line.slice(0, -1);
    if (!suite || !line.startsWith('(fail) ')) continue;
    const name = line
      .slice(7)
      .replace(/\s+\[[\d.]+(?:ms|s)\]$/, '')
      .split(' > ')
      .at(-1);
    register(name)?.runs.push({ path, line: index + 1, suite });
  }
}
const fixtureTitle = 'compares the two projected dates';
const seenTitles = [];
const collect = (title) => {
  seenTitles.push(title);
  return { declarations: [], runs: [] };
};
declarations(
  'example.test.ts',
  [
    "it('" + fixtureTitle + "', () => {});",
    "it.skip('the skipped source title', () => {});",
    'test(titleFromFixture, () => {});',
    "// it('a commented-out test title', () => {});",
  ],
  collect,
);
assert.deepEqual(seenTitles, [fixtureTitle]);
const sample = [
  'bun test v1.4.4',
  'example.test.ts:',
  '(fail) projection > ' + fixtureTitle + ' [1.00ms]',
  ' 1 fail',
  'Ran 1 test across 1 file. [2.00ms]',
];
failedRun('example.log', sample, collect);
for (const invalid of [
  sample.slice(0, -1),
  sample.concat(sample),
  sample.map((l) => l.replace('1 fail', '0 fail')),
  sample.map((l) => l.replace('(fail)', '(pass)')),
])
  failedRun('example.log', invalid, collect);
assert.deepEqual(seenTitles, [fixtureTitle, fixtureTitle]);
visitBlobs(
  files.filter(
    (r) => /^(?:apps|libs|tools)\//.test(r[2]) && /\.(?:test|spec)\.[cm]?[jt]sx?$/.test(r[2]),
  ),
  declarations,
);
visitBlobs(
  files.filter(
    (r) =>
      /^openspec\/changes\/(?!archive\/)[^/]+\/evidence\//.test(r[2]) &&
      /(?:\.log(?:\.txt)?|\.out|\.txt)$/.test(r[2]),
  ),
  failedRun,
);

const byPrefix = new Map();
for (const entry of titles.values()) {
  const prefix = entry.title.match(words).slice(0, 2).join(' ');
  if (!byPrefix.has(prefix)) byPrefix.set(prefix, []);
  byPrefix.get(prefix).push(entry);
}
function mentioned(text) {
  text = compact(text);
  const tokens = [...text.matchAll(words)];
  const found = new Set();
  for (let i = 0; i + 1 < tokens.length; i++) {
    const at = tokens[i].index;
    for (const entry of byPrefix.get(tokens[i][0] + ' ' + tokens[i + 1][0]) ?? []) {
      if (
        text.startsWith(entry.title, at) &&
        !/[\p{L}\p{N}_]/u.test(text[at + entry.title.length] ?? '')
      )
        found.add(entry);
    }
  }
  return found;
}
function value(node) {
  return node.value ?? (node.children ?? []).map(value).join('');
}
const caseByLine = new Map();
const stepChange = 'openspec/changes/add-step-node-blocking';
const comparisonChange = 'openspec/changes/cross-project-dependencies';
const stepPacket = stepChange + '/evidence/persistence/receipts.json';
const comparisonPacket = comparisonChange + '/evidence/task-8-comparison-projection/mutations.json';
const packets = new Map();
visitBlobs(
  files.filter((row) => [stepPacket, comparisonPacket].includes(row[2])),
  (path, lines) => packets.set(path, JSON.parse(lines.join('\n'))),
);
function recordedCase(path, line, cells) {
  if (path === stepChange + '/verify.md' && line >= 128 && line <= 173) {
    const row = packets.get(stepPacket)[line - 128];
    const names = row.failed.map((f) =>
      f
        .slice(7)
        .split(' > ')
        .at(-1)
        .replace(/\s+\[[\d.]+(?:ms|s)\]$/, ''),
    );
    assert.deepEqual(cells, [
      row.fault,
      'Named guard/constraint/call removed or disabled',
      names.join('; ') + '; exit ' + row.exit,
    ]);
    return [
      stepPacket,
      'The fault, complete ordered failure names and exit code reproduce from its original receipt.',
    ];
  }
  if (path === comparisonChange + '/verify.md' && line >= 3467 && line <= 3475) {
    const row = packets.get(comparisonPacket)[line - 3467];
    const name = row.failures[0]
      .slice(7)
      .split(' > ')
      .at(-1)
      .replace(/\s+\[[\d.]+(?:ms|s)\]$/, '');
    if ([3471, 3475].includes(line)) {
      assert.ok(cells[1].includes('empty-diff'));
      assert.equal(
        name,
        'retains captured context and exact stage boundaries when the diff is empty',
      );
    } else assert.equal(cells[1], name);
    return [
      comparisonPacket,
      'The named injection records the quoted test or its empty-diff reference. The omitted-members case also reports two other failed tests.',
    ];
  }
}
const records = [
  [
    'report',
    'row',
    'observed_column',
    'test_title',
    'declaration',
    'same_change_failed_run',
    'run_suite',
  ],
];
const totals = {
  reports: 0,
  tables: 0,
  rows: 0,
  rowsWithTitle: 0,
  rowsWithDeclaration: 0,
  rowsWithRun: 0,
  rowsWithBothInSameFile: 0,
};
function inspect(path, lines) {
  totals.reports++;
  const headings = [];
  for (const node of fromMarkdown(lines.join('\n'), options).children) {
    if (node.type === 'heading') {
      headings.length = node.depth;
      headings[node.depth - 1] = value(node);
    }
    if (
      node.type !== 'table' ||
      headings.some((h) => /\b(?:example|hypothetical|planned|proposed|template)\b/i.test(h))
    )
      continue;
    const [header, ...body] = node.children;
    const labels = header.children.map(value);
    const observed = labels
      .map((l, i) => (/observed|failed|failing|watched/i.test(l) ? i : -1))
      .filter((i) => i >= 0);
    if (
      !observed.length ||
      !labels.some((l) => /fault|remov|mutat|inject|guard/i.test(l)) ||
      labels.some((l) => /\b(?:planned|must|expected|shall|proposed)\b/i.test(l))
    )
      continue;
    totals.tables++;
    for (const row of body) {
      if (row.children.length !== labels.length) continue;
      totals.rows++;
      const line = row.position.start.line;
      const titleOwners = [];
      const packet = recordedCase(path, line, row.children.map(value).map(compact));
      let hasTitle = false,
        hasDeclaration = false,
        hasRun = false,
        common = false;
      for (const i of observed)
        for (const entry of mentioned(value(row.children[i]))) {
          const runs = entry.runs.filter((r) =>
            r.path.startsWith(path.slice(0, -'verify.md'.length) + 'evidence/'),
          );
          if (!entry.declarations.length && !runs.length) continue;
          titleOwners.push({
            title: entry.title,
            owner: runs[0]?.path ?? entry.declarations[0].path,
            run: Boolean(runs.length),
          });
          hasTitle = true;
          hasDeclaration ||= Boolean(entry.declarations.length);
          hasRun ||= Boolean(runs.length);
          for (const run of runs.length ? runs : [undefined]) {
            const same = run && entry.declarations.filter((d) => d.path === run.suite);
            common ||= Boolean(same?.length);
            const declared = (same?.length ? same : entry.declarations)
              .map((d) => d.path + '#L' + d.line)
              .sort()
              .join('|');
            records.push([
              path,
              row.position.start.line,
              i + 1,
              entry.title,
              declared,
              run ? run.path + '#L' + run.line : '',
              run?.suite ?? '',
            ]);
          }
        }
      if (packet || titleOwners.length)
        caseByLine.set(path + '#' + line, { packet, titleOwners, raw: lines[line - 1] });
      totals.rowsWithTitle += Number(hasTitle);
      totals.rowsWithDeclaration += Number(hasDeclaration);
      totals.rowsWithRun += Number(hasRun);
      totals.rowsWithBothInSameFile += Number(common);
    }
  }
}
visitBlobs(
  files.filter((r) => /^openspec\/changes\/(?!archive\/)[^/]+\/verify\.md$/.test(r[2])),
  inspect,
);
assert.equal(totals.reports, 318);
assert.ok(
  records.slice(1).every((r) => sourcePaths.has(r[0]) && !r.some((v) => /[\t\r\n]/.test(v))),
);
function emit(name, rows) {
  const body = Buffer.from(rows.map((r) => r.join('\t')).join('\n') + '\n');
  const dest = join(audit, name);
  if (process.argv[2] === '--write') writeFileSync(dest, gzipSync(body, { level: 9 }));
  else assert.deepEqual(gunzipSync(readFileSync(dest)), body);
}
emit('proof-table-links.tsv.gz', records);
const proofs = [
  [
    'file_id',
    'start_byte',
    'end_byte',
    'first_line',
    'last_line',
    'scope',
    'owner',
    'observation',
    'class',
    'initial',
  ],
];
const filePaths = new Map(files.map((r) => [r[0], r[2]]));
const qualifiedRows = [...caseByLine.values()].filter((e) => e.packet).length;
assert.equal(qualifiedRows, 55);
for (const row of gunzipSync(readFileSync(join(audit, 'claims.tsv.gz')))
  .toString()
  .split('\n')
  .slice(1)) {
  const [id, first, last, start, end, initial] = row.split('\t');
  if (first !== last) continue;
  const at = caseByLine.get(filePaths.get(id) + '#' + first);
  if (!at) continue;
  if (at.packet) {
    proofs.push([id, start, end, first, last, 'qualified', ...at.packet, 'H', initial]);
    continue;
  }
  // Split sentences on the same table row keep their own evidence boundary.
  const lineBytes = Buffer.from(at.raw);
  if (Number(end) - Number(start) !== lineBytes.length) continue;
  const match = at.titleOwners.find((e) => e.run) ?? at.titleOwners[0];
  proofs.push([
    id,
    start,
    end,
    first,
    last,
    'partial',
    match.owner,
    match.run
      ? 'Exact test title in a failed Bun run in the same change. Its association with this particular fault remains unverified.'
      : 'Exact title of a static test declaration in the baseline. The declaration alone does not establish the historical injection or result.',
    'M',
    initial,
  ]);
}
emit('proof-table-claims.tsv.gz', proofs);
console.log(
  JSON.stringify({
    ...totals,
    qualifiedRows,
    wholeRanges: proofs.filter((r) => r[5] === 'qualified').length,
    partialRanges: proofs.filter((r) => r[5] === 'partial').length,
  }),
);
