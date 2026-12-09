import assert from 'node:assert/strict';
import { Buffer } from 'node:buffer';
import { execFileSync } from 'node:child_process';
import console from 'node:console';
import { createHash } from 'node:crypto';
import { readFileSync, writeFileSync } from 'node:fs';
import process from 'node:process';
import { gunzipSync, gzipSync } from 'node:zlib';
import { fromMarkdown } from 'mdast-util-from-markdown';

import {
  journalCommandBlocks,
  journalExcerpts,
  journalLinks,
  journalPath,
} from '../../tools/tool-devsync/src/parity-journal.ts';

const base = '646f8bdd175eeb6d70ae7931bf122c8c55404ec1',
  folder = import.meta.dir;
const report = journalPath,
  id = '13893';
const git = (...args) => execFileSync('git', args, { maxBuffer: 16e6 });
const blob = (path, revision = base) => git('show', revision + ':' + path);
const hash = (bytes) => createHash('sha256').update(bytes).digest('hex');
const bytes = blob(report),
  source = bytes.toString(),
  lines = source.split('\n');
assert.equal(
  git('rev-parse', base + ':' + report)
    .toString()
    .trim(),
  'cf847f4b3fba3169135c1c6c31081c4dfa70e7ef',
);
if (['--restore-excerpts', '--measure-commands'].includes(process.argv[2])) {
  const current = readFileSync(process.argv[3] ?? folder + '/../../' + report, 'utf8');
  const blocks = journalCommandBlocks(source);
  const registration = JSON.parse(
    readFileSync(folder + '/parity-command-registration.json', 'utf8'),
  );
  assert.deepEqual(
    blocks.map(({ first }) => first),
    registration.originalStarts,
  );
  let restored = current;
  for (const { body, url } of blocks) {
    const link = '[Recorded commands](' + url + ')';
    // Older snapshots can already contain the command. Exactly one representation must be present.
    assert.equal(restored.split(link).length + restored.split(body).length, 3);
    restored = restored.replace(link, () => body);
  }
  if (process.argv[2] === '--measure-commands') {
    const { getEncoding } = await import('js-tiktoken');
    for (const rank of ['cl100k_base', 'o200k_base']) {
      const encoding = getEncoding(rank);
      const size = (text) => encoding.encode(text, [], []).length;
      for (const { body, url } of blocks) {
        const link = '[Recorded commands](' + url + ')';
        assert.ok(current.includes(link) && size(link) < size(body));
      }
      const before = size(restored),
        after = size(current);
      assert.ok(after < before);
      console.log({ rank, before, after });
    }
    console.log({
      blocks: blocks.length,
      beforeBytes: Buffer.byteLength(restored),
      afterBytes: Buffer.byteLength(current),
      restoredSha256: hash(restored),
    });
    process.exit(0);
  }
  const excerpts = journalExcerpts(source);
  assert.deepEqual(
    journalLinks(current),
    excerpts.map(({ heading, label, url }) => ({ heading, label, url })),
  );
  for (const { first, last, label, url } of excerpts) {
    const link = '[' + label + '](' + url + ')';
    assert.equal(restored.split(link).length, 2);
    restored = restored.replace(link, () => lines.slice(first - 1, last).join('\n'));
  }
  // Proof: an immediate exit sent only 65,536 bytes of the 1,166,822-byte report through a pipe.
  await new Promise((resolve, reject) => {
    process.stdout.write(restored, (error) => (error ? reject(error) : resolve()));
  });
  process.exit(0);
}
const regions = fromMarkdown(source).children;
const blocks = regions
  .filter((n) => ['paragraph', 'list', 'blockquote', 'code'].includes(n.type))
  .map((n) => source.slice(n.position.start.offset, n.position.end.offset))
  .filter((s) => Buffer.byteLength(s) >= 40);
assert.equal(new Set(blocks).size, blocks.length, 'duplicate complete report block needs review');
const ranges = gunzipSync(readFileSync(folder + '/claims.tsv.gz'))
  .toString()
  .split('\n')
  .filter((r) => r.startsWith(id + '\t'))
  .map((r) => {
    const [, first, last, a, b, k] = r.split('\t');
    return {
      first: +first,
      last: +last,
      a: +a,
      b: +b,
      k,
      wording: bytes.subarray(+a, +b).toString(),
    };
  })
  .filter((r) => r.k === 'U');
const blame = new Map(
  [
    ...git('blame', '--porcelain', base, '--', report)
      .toString()
      .matchAll(/^([\da-f]{40}) \d+ (\d+)(?: \d+)?$/gm),
  ].map((m) => [+m[2], m[1]]),
);
const reachable = new Set(git('rev-list', base).toString().trimEnd().split('\n'));
const findings = new Map();
function record(q, kind, status, witness, grade = 'complete') {
  assert.ok(q);
  assert.ok(!findings.has(q.a), q.a);
  findings.set(q.a, [id, q.a, q.b, q.first, q.last, kind, status, witness, grade]);
}
const cells = (l) =>
  l
    .trim()
    .slice(1, -1)
    .split(/(?<!\\)\|/)
    .map((s) => s.trim().replace(/^`(.*)`$/, '$1'));
const numeric = /^\d+(?:\.\d+)?(?:ms|s)?$/;
const name = /^[a-zA-Z0-9.,_-]+$/;
const scalarTables = new Map([
  [928, ['Removed refusal', 'Pattern', 'Observed test exit', 'Seconds']],
  [2492, ['Fault', 'Exact test filter', 'Failed tests', 'Process seconds']],
  [
    2674,
    ['Fault', 'Changed production file', 'Production-path negative pattern', 'Exit / duration'],
  ],
  [2802, ['Fault', 'Exact filter or command', 'Failed tests', 'Seconds']],
  [3207, ['Injected fault', 'Behavioral failing tests', 'Wall time', 'Raw receipt']],
  [3338, ['Fault', 'Injection kind', 'Behavioral failing tests', 'Wall time', 'Raw receipt']],
  [5007, ['Raw log basename', 'Exact command', 'Exit', 'Seconds', 'Output SHA256']],
  [
    5844,
    ['Receipt', 'Exit', 'Pass', 'Fail', 'Filtered', 'Assertions', 'Bun time', 'Parent seconds'],
  ],
  [5954, ['Raw receipt', 'Exit', 'Parent elapsed seconds']],
]);
function isObservation(line, values) {
  const [label, op, third, fourth, fifth] = values;
  if (!name.test(label)) return false;
  switch (line) {
    case 928:
    case 2492:
    case 2802:
      return op.length > 0 && numeric.test(third) && numeric.test(fourth);
    case 2674:
      return /\.ts$/.test(op) && third.length > 0 && /^1 \/ [\d.]+s$/.test(fourth);
    case 3207:
      return numeric.test(op) && numeric.test(third) && fourth.endsWith('/' + label + '.log');
    case 3338:
      return (
        name.test(op) &&
        numeric.test(third) &&
        numeric.test(fourth) &&
        fifth.endsWith('/' + label + '.log')
      );
    case 5007:
      return (
        label.endsWith('.log') &&
        /^(?:bun|git)/.test(op) &&
        /^[01]$/.test(third) &&
        numeric.test(fourth) &&
        /^[\da-f]{64}$/.test(fifth)
      );
    case 5844:
    case 5954:
      return /^[01]$/.test(op) && values.slice(2).every((s) => numeric.test(s));
    default:
      return false;
  }
}
for (const [line, header] of scalarTables) {
  assert.deepEqual(cells(lines[line - 1]), header);
  // The named columns are historical parameters, elapsed times, or scalar outcomes. A narrative result column requires independent reading.
  assert.match(lines[line], /^\|\s*[:-]+\s*\|/);
  for (let i = line + 1; lines[i]?.startsWith('|'); i++) {
    const values = cells(lines[i]);
    if (values.length !== header.length || !isObservation(line, values)) continue;
    for (const q of ranges.filter((q) => q.first === i + 1 && q.last === i + 1))
      record(q, 'H', 'reported-row', report + ':' + line + ',' + (i + 1));
  }
}
for (const [i, line] of lines.entries()) {
  const m =
    /^\|\s*`((?:apps|libs|tools|infra|deploy|bin|openspec)\/[\w./-]+)`\s*\|\s*`([0-9a-f]{64})`\s*\|\s*$/.exec(
      line,
    );
  if (!m) continue;
  const commit = blame.get(i + 1);
  assert.ok(reachable.has(commit));
  assert.equal(hash(blob(m[1], commit)), m[2], m[1]);
  for (const q of ranges.filter((q) => q.first === i + 1 && q.last === i + 1))
    record(q, 'X', 'historical-source-digest', commit + ':' + m[1]);
}
const evidence = report.replace('verify.md', 'evidence/task25c4a/');
const receipt = (p) => blob(evidence + p).toString();
const summary = JSON.parse(receipt('proofs.json'));
const qAt = (a) => ranges.find((r) => r.a === a);
const proof = qAt(534652);
assert.equal(new Set(summary.map((r) => r.fault)).size, summary.length);
for (const r of summary) {
  assert.equal(r.exit, 1);
  const log = receipt(r.fault + '.log');
  assert.deepEqual(
    log.split('\n').filter((l) => l.startsWith('(fail)')),
    r.failedTests,
  );
  assert.ok(r.failedTests.length);
}
const failures = summary.reduce((n, r) => n + r.failedTests.length, 0),
  seconds = summary.reduce((n, r) => n + r.seconds, 0).toFixed(3);
assert.ok(
  proof.wording.includes('[' + summary.length + ' isolated production-path mutations]') &&
    proof.wording.includes('**' + failures + ' failed test cases in ' + seconds + 's**'),
);
record(proof, 'H', 'matched-mutation-logs', evidence + 'proofs.json');
const combined = qAt(536148);
const labels = [
  ...combined.wording.matchAll(
    /\[(\d+) pass \/ (?:(\d+) filtered \/ )?(\d+) fail, (\d+) assertions, ([\d.]+s)\]\(evidence\/task25c4a\/([\w-]+\.log)\)/g,
  ),
];
assert.equal(labels.length, 2);
for (const [, pass, filtered, fail, assertions, time, file] of labels) {
  const log = receipt(file);
  const fields = log.split('\n').map((l) => l.trim());
  assert.ok(
    fields.includes(pass + ' pass') &&
      fields.includes(fail + ' fail') &&
      fields.includes(assertions + ' expect() calls'),
  );
  if (filtered) assert.ok(fields.includes(filtered + ' filtered out'));
  assert.ok(log.trimEnd().endsWith('[' + time + ']'));
}
record(combined, 'H', 'matched-bun-summaries', labels.map((m) => evidence + m[6]).join(';'));
const app = 'tools/tool-observability-stack/src/dev/',
  test = app + 'runtime.test.ts',
  cli = app + 'runtime-cli.ts',
  runtime = app + 'runtime.ts';
for (const [a, file, line, anchor, testLine] of [
  [789843, runtime, 463, 'sourceRevision.length !== 40', 68],
  [789936, runtime, 499, 'sourceRevision.slice(0, 9)', 21],
  [790047, cli, 13, "operation === 'units'", 13],
  [790095, cli, 12, 'remaining.length > 0', 86],
  [790119, test, 37, 'selected executable and version', 41],
]) {
  const owner = blob(file).toString().split('\n');
  assert.ok(owner[line - 1].includes(anchor), file + ':' + line);
  assert.ok(blob(test).toString().split('\n')[testLine - 1].trim());
  record(qAt(a), 'R', 'tested-source', file + ':' + line + ';' + test + ':' + testLine);
}
const journal = report.replace('verify.md', 'evidence/');
function journalRow(start, name, phrase, grade = 'complete') {
  const q = qAt(start),
    path = journal + name,
    receipt = JSON.parse(blob(path));
  assert.ok(
    !q.wording.includes('](evidence/') || q.wording.includes('](evidence/' + name + ')'),
    name,
  );
  assert.ok(
    phrase(receipt).every((token) => q.wording.includes(token)),
    name,
  );
  record(q, grade === 'complete' ? 'H' : 'U', 'structured-ci-receipt', path, grade);
}
journalRow(1139952, 'ci-compatibility-hosted-9034be7a2-20261106.json', (r) => [
  'infra' + r.run,
  'terminal' + r.conclusion,
  r.tests.passed + 'pass/' + r.tests.skipped + 'skip/' + r.tests.failed + 'fail',
  'in' + r.tests.seconds + 's',
]);
journalRow(
  1151065,
  'ci-compatibility-hosted-5c5fecd58-20261106.json',
  (r) => [
    'infra' + r.run,
    r.conclusion.toUpperCase(),
    r.pass + 'pass/' + r.skip + 'existing skips/' + r.fail + 'fail',
    r.tests + 'tests' + r.files + 'files' + r.assertions + 'assertions' + r.seconds + 's',
  ],
  'partial',
);
journalRow(
  1154888,
  'ci-compatibility-hosted-b4b574edf-20261106.json',
  (r) => [
    r.pass + 'pass/' + r.skip + 'existing skips/' + r.fail + 'staging failures',
    r.seconds + 's',
  ],
  'partial',
);
const workspace = 'ci-workspace-021a6ac3b-20261107.json';
journalRow(1158463, workspace, (r) => {
  const f = r.workspace.fleet;
  return [
    f.pass +
      'passes/' +
      f.existingOptInSkips +
      'existing skips/' +
      f.fail +
      'failure across' +
      f.tests +
      'tests',
  ];
});
journalRow(1158657, workspace, (r) => {
  assert.deepEqual(
    [r.otherVerdicts.twilight, r.otherVerdicts.pixels, r.otherVerdicts.infraCheck],
    ['success', 'success', 'success'],
  );
  return ['Twilight, pixels and the independent infrastructure workflow passed'];
});
journalRow(1158726, workspace, (r) => [
  'selected' +
    r.workspace.selectedProjects +
    'projects plus' +
    r.workspace.dependencyTasks +
    'dependency tasks',
]);
journalRow(1158782, workspace, (r) => [
  'took' + r.workspace.nxCommandElapsedMilliseconds + 'ms',
  'with' + r.workspace.cacheHits + '/' + r.workspace.cacheTasks + 'cache hits',
]);

// Commit existence only certifies the identity substring. A commit cannot authenticate a claimed test, review, deployment, runtime state or author.
for (const q of ranges) {
  if (findings.has(q.a)) continue;
  const matches = [...q.wording.matchAll(/(?<![a-f\d])([a-f\d]{40})(?![a-f\d])/g)].filter((m) =>
    reachable.has(m[1]),
  );
  if (!matches.length) continue;
  const refs = matches.map((m) => {
    const a = q.a + Buffer.byteLength(q.wording.slice(0, m.index));
    return m[1] + '@' + a + '-' + (a + 40);
  });
  record(q, 'U', 'reachable-commit-facet', refs.join(';'), 'partial');
}
const output =
  'file_id\tstart_byte\tend_byte\tstart_line\tend_line\treading\tstatus\twitness\tcoverage\n' +
  [...findings.values()]
    .sort((a, b) => a[1] - b[1])
    .map((row) => row.join('\t'))
    .join('\n') +
  '\n';
const target = process.argv[3] ?? folder + '/parity-report-claims.tsv.gz';
if (process.argv[2] === '--write') writeFileSync(target, gzipSync(output, { level: 9 }));
else {
  assert.equal(process.argv[2], '--verify');
  assert.equal(gunzipSync(readFileSync(target)).toString(), output);
}
const counts = {};
for (const row of findings.values()) counts[row[6]] = (counts[row[6]] ?? 0) + 1;
console.log(JSON.stringify(counts));
