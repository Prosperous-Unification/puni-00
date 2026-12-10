import assert from 'node:assert/strict';
import { Buffer } from 'node:buffer';
import { execFileSync, spawnSync } from 'node:child_process';
import console from 'node:console';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { basename, dirname, join, normalize } from 'node:path';
import process from 'node:process';
import { stripVTControlCharacters } from 'node:util';
import { gunzipSync, gzipSync } from 'node:zlib';
import { visitBlobs } from './blob-lines.mjs';

const study = import.meta.dir;
const suiteHeader = /^([\w@./-]+\.(?:test|spec)\.[cm]?[jt]sx?):$/;
const marker = /^(?:\((pass|fail|skip|todo)\)|(✓|✗)) .+/;
const countLine = /^\s*(\d+) (pass|fail|skip|todo|filtered out|expect\(\) calls)\s*$/;
const totals = /^Ran (\d+) tests? across (\d+) files?\. \[[\d.ms]+\]$/;

function inspect(lines) {
  const headers = lines.flatMap((line, index) =>
    /^bun test v\d+\.\d+\.\d+\S* \([a-f0-9]+\)$/.test(line) ? [index] : [],
  );
  const ends = lines.flatMap((line, index) => (totals.test(line) ? [index] : []));
  if (headers.length !== 1 || ends.length !== 1 || headers[0] >= ends[0]) return;
  const end = ends[0];
  const counts = new Map();
  let footer = end;
  while (footer > headers[0]) {
    const field = countLine.exec(lines[footer - 1]);
    if (!field) break;
    if (counts.has(field[2])) return;
    counts.set(field[2], Number(field[1]));
    footer--;
  }
  if (!counts.has('pass') || !counts.has('fail')) return;
  const outcomes = { pass: 0, fail: 0, skip: 0, todo: 0 };
  const suites = new Map();
  const promiseLines = new Set();
  let current;
  let pendingPromise;
  for (let i = headers[0] + 1; i < footer; i++) {
    const suite = suiteHeader.exec(lines[i]);
    if (suite) {
      if (suites.has(suite[1])) return;
      current = suite[1];
      suites.set(current, i);
      pendingPromise = undefined;
    }
    if (
      current &&
      lines[i] === 'Expected promise that rejects' &&
      lines[i + 1] === 'Received promise that resolved: Promise { <resolved> }' &&
      lines[i - 2]?.startsWith('error: expect(received).rejects.')
    )
      pendingPromise = i;
    const entry = marker.exec(lines[i]);
    if (!entry) continue;
    if (!current) return;
    const outcome = entry[1] ?? (entry[2] === '✓' ? 'pass' : 'fail');
    outcomes[outcome]++;
    if (
      pendingPromise !== undefined &&
      outcome === 'fail' &&
      lines
        .slice(pendingPromise + 2, i)
        .some((line) => line.includes(current + ':') && /^\s*at /.test(line))
    ) {
      promiseLines.add(pendingPromise);
      promiseLines.add(pendingPromise + 1);
    }
    pendingPromise = undefined;
  }
  for (const [outcome, seen] of Object.entries(outcomes))
    if (seen !== (counts.get(outcome) ?? 0)) return;
  const [, total, files] = totals.exec(lines[end]);
  if (
    Number(total) !== Object.values(outcomes).reduce((a, b) => a + b, 0) ||
    Number(files) !== suites.size
  )
    return;
  return { counts, suites, promiseLines, footer, end, total: Number(total) };
}

function verifyReporter() {
  const dir = mkdtempSync(join(tmpdir(), 'bun-run-claims-'));
  try {
    writeFileSync(
      join(dir, 'run.test.ts'),
      [
        "import { expect, test } from 'bun:test';",
        "test('pass', () => expect(4).toBe(4));",
        "test.skip('skip', () => {});",
        "test('fail', async () => { await expect(Promise.resolve()).rejects.toThrow('absent'); });",
      ].join('\n'),
    );
    const child = spawnSync(process.execPath, ['test', './run.test.ts'], {
      cwd: dir,
      encoding: 'utf8',
      env: { ...process.env, FORCE_COLOR: '0' },
    });
    assert.equal(child.status, 1, child.stderr);
    const lines = stripVTControlCharacters(child.stdout + '\n' + child.stderr).split(/\r?\n/);
    const run = inspect(lines);
    assert.equal(run?.counts.get('fail'), 1);
    assert.equal(run?.promiseLines.size, 2);
    for (const rewrite of [
      (line) => (/^\s*1 fail$/.test(line) ? ' 0 fail' : line),
      (line) => (totals.test(line) ? line.replace('1 file', '2 files') : line),
      (line) => (line.startsWith('(fail) ') ? line.replace('(fail)', '(pass)') : line),
    ])
      assert.equal(inspect(lines.map(rewrite)), undefined);
    assert.equal(
      inspect(lines.map((line) => (line === 'Expected promise that rejects' ? 'example' : line)))
        .promiseLines.size,
      0,
    );
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}
verifyReporter();

const files = readFileSync(join(study, 'files.tsv'), 'utf8')
  .trimEnd()
  .split('\n')
  .slice(1)
  .map((line) => line.split('\t'))
  .filter((row) => row[1] === 'baseline' && row[3].startsWith('100'));
const byPath = new Map(files.map((row) => [row[2], row]));
const evidence = files.filter((row) => row[6] === 'evidence-document' && row[2].endsWith('.md'));
const records = files.filter((row) => /\.(?:txt|log)$/.test(row[2]));
const eligible = new Set(
  [...evidence, ...records.filter((row) => row[6] === 'text-record')].map((row) => row[0]),
);
const claims = new Map();
for (const line of gunzipSync(readFileSync(join(study, 'claims.tsv.gz')))
  .toString()
  .trimEnd()
  .split('\n')
  .slice(1)) {
  const [id, first, last, low, high, initial] = line.split('\t');
  if (initial !== 'U' || !eligible.has(id)) continue;
  const group = claims.get(id) ?? [];
  group.push({ first: +first, last: +last, low: +low, high: +high });
  claims.set(id, group);
}
const rows = [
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
function emit(id, span, grade, owner, note, kind) {
  rows.push([id, span.low, span.high, span.first, span.last, grade, owner, note, kind, 'U']);
}
const summaries = new Map();
const scope = (path) => /^openspec\/changes\/[^/]+\//.exec(path)?.[0] ?? dirname(path) + '/';
const sourceSuffixes = new Map();
for (const file of files.filter((row) => /\.(?:test|spec)\.[cm]?[jt]sx?$/.test(row[2]))) {
  const pieces = file[2].split('/');
  for (let i = 0; i < pieces.length; i++) {
    const suffix = pieces.slice(i).join('/');
    sourceSuffixes.set(suffix, sourceSuffixes.has(suffix) ? null : file[2]);
  }
}
visitBlobs(records, (path, raw) => {
  const lines = raw.map(stripVTControlCharacters);
  const run = inspect(lines);
  if (!run) return;
  summaries.set(path, run);
  const id = byPath.get(path)[0];
  const fileLabels = new Map(
    [...run.suites].map(([name, line]) => [
      line,
      byPath.has(name) ? name : sourceSuffixes.get(name),
    ]),
  );
  for (const claim of claims.get(id) ?? []) {
    const { first, last } = claim;
    const owner = fileLabels.get(first - 1);
    if (first === last && owner)
      emit(
        id,
        claim,
        'qualified',
        owner,
        'Suite heading in a Bun record with matching case, file and outcome counts. The named path has one baseline match.',
        'X',
      );
    else if (
      first - 1 >= run.footer &&
      last - 1 <= run.end &&
      lines.slice(first - 1, last).some((s) => s.includes(' filtered out'))
    )
      emit(
        id,
        claim,
        'qualified',
        path,
        'Reported selection and summary counters. Independently enumerated result markers agree with the footer. Filtered and assertion counts are runner-reported.',
        'H',
      );
    else if (run.promiseLines.has(first - 1) && run.promiseLines.has(last - 1) && last - first <= 1)
      emit(
        id,
        claim,
        'qualified',
        path,
        'Bun printed a resolved-promise diagnostic before a matching test-file stack and failed case. The native runner fixture reproduces this message.',
        'H',
      );
  }
});

const shortNames = new Map();
for (const row of records) {
  const key = scope(row[2]) + basename(row[2]);
  shortNames.set(key, shortNames.has(key) ? null : row[2]);
}
function citedPath(path, ref) {
  const direct = normalize(join(dirname(path), ref));
  if (byPath.has(direct)) return direct;
  if (byPath.has(ref)) return ref;
  return ref === basename(ref) ? shortNames.get(scope(path) + ref) : undefined;
}
visitBlobs(
  evidence.filter((row) => claims.has(row[0])),
  (path, lines) => {
    const row = byPath.get(path);
    const normalized = Buffer.from(lines.join('\n'));
    const bytes =
      normalized.length === Number(row[5])
        ? normalized
        : execFileSync('git', ['cat-file', 'blob', row[4]], { maxBuffer: 64e6 });
    for (const claim of claims.get(row[0])) {
      const wording = bytes.subarray(claim.low, claim.high).toString();
      const names = new Set(
        [...wording.matchAll(/(?<![\w./-])([\w./-]+\.(?:txt|log))(?![\w./-])/g)].map(
          (hit) => hit[1],
        ),
      );
      if (names.size !== 1) continue;
      const owner = citedPath(path, [...names][0]);
      const run = summaries.get(owner);
      if (!run) continue;
      const counts = [
        ...wording.matchAll(
          /(?<![.\d])([\d,]+)\s+pass(?:ed)?(?:\s*[,/|;·]+\s*|\s+and\s+|\s+)([\d,]+)\s+fail(?:ed|ures?)?\b/gi,
        ),
      ];
      const fractions = [
        ...wording.matchAll(/\b(?:pass(?:ed|es)?|green)\s+[\s*[\]]*(\d+)\s*\/\s*(\d+)\b/gi),
      ];
      if (counts.length + fractions.length !== 1) continue;
      const [match] = counts.length ? counts : fractions;
      const [passed, other] = match.slice(1).map((v) => Number(v.replaceAll(',', '')));
      const assertions = /\b([\d,]+)\s+assertions\b/i.exec(wording);
      const assertedCalls = assertions ? Number(assertions[1].replaceAll(',', '')) : undefined;
      if (
        passed !== run.counts.get('pass') ||
        other !== (counts.length ? run.counts.get('fail') : run.total) ||
        (assertedCalls !== undefined && assertedCalls !== run.counts.get('expect() calls'))
      ) {
        emit(
          row[0],
          claim,
          'partial',
          owner,
          'Numerical disagreement with the named transcript: ' +
            run.counts.get('pass') +
            ' pass, ' +
            run.counts.get('fail') +
            ' fail, ' +
            run.total +
            ' total, ' +
            (run.counts.get('expect() calls') ?? 'unreported') +
            ' assertion calls. Inspect the historical attribution before amending the report.',
          'U',
        );
        continue;
      }
      emit(
        row[0],
        claim,
        'partial',
        owner,
        'The cited Bun record corroborates ' +
          match[0].replaceAll(/\s+/g, ' ') +
          (assertions ? ' and ' + assertions[0].replaceAll(/\s+/g, ' ') : '') +
          '. Other statements in this span require separate evidence.',
        'H',
      );
    }
  },
);
for (const row of rows)
  assert.ok(
    row.every((field) => !/[\t\n\r]/.test(String(field))),
    'Unexpected delimiter in claim ledger',
  );
const body = rows.map((row) => row.join('\t')).join('\n') + '\n';
const file = join(study, 'bun-run-claims.tsv.gz');
if (process.argv[2] === '--write') writeFileSync(file, gzipSync(body));
else if (process.argv[2] === '--verify')
  assert.equal(gunzipSync(readFileSync(file)).toString(), body);
else throw Error('Use --write or --verify');
console.log(
  JSON.stringify({
    records: summaries.size,
    whole: rows.filter((r) => r[5] === 'qualified').length,
    partial: rows.filter((r) => r[5] === 'partial').length,
    conflicting: rows.filter((r) => r[8] === 'U').length,
  }),
);
