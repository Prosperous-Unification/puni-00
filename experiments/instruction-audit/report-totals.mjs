import { execFileSync } from 'node:child_process';
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import process from 'node:process';
import { gunzipSync } from 'node:zlib';

import { wholeClaimLedgers } from './claim-parts.mjs';

const local = (name) => join(import.meta.dir, name);
const rows = (name) =>
  (name.endsWith('.gz')
    ? gunzipSync(readFileSync(local(name))).toString()
    : readFileSync(local(name), 'utf8')
  )
    .trimEnd()
    .split('\n')
    .slice(1)
    .map((line) => line.split('\t'));
const format = (n) => n.toLocaleString('en-US');
const sizes = rows('text-changes.tsv');
const byteReduction = sizes.reduce((total, row) => total + Number(row[2]) - Number(row[3]), 0);
const coverage = rows('review-coverage.tsv');
const aggregate = (column) => coverage.reduce((total, row) => total + Number(row[column]), 0);
const remaining = aggregate(3);
const reviewed = aggregate(2);
const unresolved = aggregate(1);
if (reviewed + remaining !== unresolved) throw Error('Coverage counts do not balance');
const delta = rows('delta-additional.tsv.gz');
const grades = { qualified: 0, 'proposed-oracle': 0, partial: 0, indexed: 0 };
const priority = ['indexed', 'partial', 'proposed-oracle', 'qualified'];
const key = (row) => row.slice(0, 3).join(':');
const httpGrades = new Map(rows('http-contract-claims.tsv.gz').map((row) => [key(row), row[9]]));
const predicateGrade = new Map([
  ...[
    'existing-inspected',
    'existing-exercised',
    'audit-exercised',
    'superseded-exercised',
    'contradicted-by-exercised-source',
    'superseded-inspected',
    'prior-mounted-oracle',
    'prior-exact live context / scenario test inspected',
    'human-decision',
    'prior-historical timeout superseded',
  ].map((status) => [status, 'qualified']),
  ...[
    'existing-partial',
    'mounted-working-partial',
    'prior-partial-http',
    'mixed-or-incomplete-oracle',
    'prior-exact live context / partial coverage',
    'historical-measurement',
    'historical-test-observation',
    'historical-unverified',
  ].map((status) => [status, 'partial']),
  ['no-test-mapped', 'proposed-oracle'],
]);
const predicateGrades = new Map(
  rows('delta-predicates-claims.tsv.gz').map((r) => {
    if (!predicateGrade.has(r[8])) throw Error('Unknown predicate review grade: ' + r[8]);
    return [[r[0], r[2], r[3]].join(':'), predicateGrade.get(r[8])];
  }),
);
const assertionGrades = new Map(rows('delta-owner-spans.tsv').map((r) => [key(r), r[7]]));
const graphScope = {
  checked: 'qualified',
  clarified: 'qualified',
  partial: 'partial',
  structure: 'indexed',
};
const graphGrades = new Map(
  ['connected-graph-ranges.tsv.gz', 'migration-protocol-claims.tsv.gz'].flatMap(rows).map((r) => {
    if (!Object.hasOwn(graphScope, r[5])) throw Error('Unknown graph review grade: ' + r[5]);
    return [key(r), graphScope[r[5]]];
  }),
);
const scenarioScope = {
  complete: 'qualified',
  contradicted: 'qualified',
  'asserted-facet': 'partial',
  'example-input': 'partial',
  structural: 'indexed',
  unresolved: 'indexed',
};
const scenarioGrades = new Map(
  rows('scenario-predicate-ranges.tsv.gz').map((r) => {
    if (!Object.hasOwn(scenarioScope, r[5])) throw Error('Unknown assertion scope: ' + r[5]);
    return [key(r), scenarioScope[r[5]]];
  }),
);
const ownerGrade = new Map();
for (const [span, , , , reading, scope] of rows('test-axes-indexed-ranges.tsv.gz')) {
  if (!['whole', 'partial'].includes(scope)) throw Error('Unexpected test-axes scope: ' + scope);
  // A native heading authenticates the scenario identity alone.
  const grade =
    reading === 'native heading' ? 'indexed' : scope === 'whole' ? 'qualified' : 'partial';
  ownerGrade.set(span.replace('-', ':'), grade);
}
const deltaKeys = new Set(delta.map(key));
for (const ledger of [...wholeClaimLedgers, 'screen-catalogue-ranges.tsv']) {
  for (const row of rows(ledger)) {
    const span = key(row);
    if (!deltaKeys.has(span)) continue;
    // UX heading receipts establish identity only.
    if (ledger === 'ux-binding-workflow-claims.tsv.gz' && !['M', 'J'].includes(row[8])) continue;
    if (!priority.includes(row[5])) throw Error('Unknown delta grade in ' + ledger + ': ' + row[5]);
    const previous = ownerGrade.get(span) ?? 'indexed';
    if (priority.indexOf(row[5]) > priority.indexOf(previous)) ownerGrade.set(span, row[5]);
  }
}
const exportGrades = process.argv[2] === '--delta-grades';
const paths = exportGrades
  ? new Map(
      rows('files.tsv')
        .filter((r) => r[1] === 'baseline')
        .map((r) => [r[0], r[2]]),
    )
  : undefined;
if (exportGrades)
  process.stdout.write('path\tfile_id\tstart_byte\tend_byte\tstart_line\tend_line\tgrade\n');
for (const row of delta) {
  const extra = httpGrades.get(key(row)) ?? 'indexed';
  if (!Object.hasOwn(grades, row[9]) || !Object.hasOwn(grades, extra))
    throw Error('Unknown delta evidence grade');
  const grade =
    priority[
      Math.max(
        priority.indexOf(row[9]),
        priority.indexOf(extra),
        priority.indexOf(predicateGrades.get(key(row)) ?? 'indexed'),
        priority.indexOf(assertionGrades.get(key(row)) ?? 'indexed'),
        priority.indexOf(scenarioGrades.get(key(row)) ?? 'indexed'),
        priority.indexOf(graphGrades.get(key(row)) ?? 'indexed'),
        priority.indexOf(ownerGrade.get(key(row)) ?? 'indexed'),
      )
    ];
  grades[grade]++;
  if (paths) {
    const path = paths.get(row[0]);
    if (!path) throw Error('No baseline file for ' + row[0]);
    process.stdout.write([path, ...row.slice(0, 5), grade].join('\t') + '\n');
  }
}
function tokenTotals(rank) {
  const ledger = rows('text-tokens-' + rank + '.tsv.gz');
  if (ledger.length !== sizes.length) throw Error('Incomplete token census for ' + rank);
  let before = 0,
    after = 0,
    costlier = 0;
  for (const [i, [path, original, current, oldTokens, newTokens]] of ledger.entries()) {
    const [name, , oldBytes, newBytes, , oldBlob, newBlob] = sizes[i];
    if (name !== path || original !== oldBlob || current !== newBlob)
      throw Error('Mismatched token census for ' + path);
    before += Number(oldTokens);
    after += Number(newTokens);
    if (+newBytes < +oldBytes && +newTokens > +oldTokens) costlier++;
  }
  return { before: format(before), after: format(after), costlier };
}
const firstTokens = tokenTotals('cl100k_base');
const secondTokens = tokenTotals('o200k_base');
const passages = {
  tokens: `Reading each of the ${sizes.length} changed files once went from ${firstTokens.before} to ${firstTokens.after} tokens under \`cl100k_base\` and from ${secondTokens.before} to ${secondTokens.after} under \`o200k_base\`. The census encodes each file separately against its exact Git bytes. Despite shrinking in bytes, ${firstTokens.costlier} files cost more tokens under the first encoding and ${secondTokens.costlier} under the second. The trial transcripts above record actual session exposure. [First encoding by file](text-tokens-cl100k_base.tsv.gz) · [Second encoding by file](text-tokens-o200k_base.tsv.gz) · [Replay](text-tokens.mjs)`,
  deltas: `Across the ${format(delta.length)} initially mechanical or judgment candidates in active change specifications, ${format(grades.qualified)} have a qualified reading, ${format(grades['proposed-oracle'])} have a proposed check, and ${format(grades.partial)} are partially reviewed. The other **${format(grades.indexed)} are indexed only**. These totals use the strongest whole-range evidence from the contract, assertion and owner reviews. [Contract review](delta-contract-review.md) · [Scenario owners and evidence](test-axes-owner-review.md)`,
  bytes: `The ${sizes.length} changed Markdown, authoring YAML, skill-policy and client settings files shed **${format(byteReduction)} bytes net**, including new governance documents and the policies needed to keep commands callable. Research receipts are excluded. [File sizes and Git identities](text-changes.tsv) · [Byte-count verifier](changed-text.mjs)`,
  coverage: `**${format(reviewed)} of the ${format(unresolved)} initially unresolved spans have a focused review or exact-copy evidence. The other ${format(remaining)} remain outside those passes.** These counts include historical, proposed and still-uncertain findings. [Coverage by role](review-coverage.tsv)`,
};
if (['--write', '--verify'].includes(process.argv[2])) {
  const probeRows = ['task\tregistered_check\tfull_passes\tdomain_passes\tminimal_passes'];
  for (const [task, registration, checksKey, scorecard, entriesKey] of [
    ['calendar', 'protocol.json', 'automatedPoints', 'strict/scorecard.json', 'rows'],
    [
      'skill-links',
      'skill-links-trial/registration.json',
      'autoPoints',
      'skill-links-trial/scorecard.json',
      'entries',
    ],
  ]) {
    const checks = JSON.parse(readFileSync(local(registration), 'utf8'))[checksKey];
    const entries = JSON.parse(readFileSync(local(scorecard), 'utf8'))[entriesKey];
    if (checks.length !== 8 || entries.length !== 9)
      throw Error('Incomplete registered scores for ' + task);
    const totals = ['A', 'B', 'C'].map((arm) => {
      const scores = entries
        .filter((entry) => entry.arm === arm)
        .map((entry) => {
          const points = [...entry.probePoints, entry.submittedRegression];
          if (
            points.length !== checks.length ||
            !points.every((point) => point === 0 || point === 1) ||
            points.reduce((sum, point) => sum + point, 0) !== entry.automated
          )
            throw Error('Invalid automated score for ' + entry.worker);
          return points;
        });
      if (scores.length !== 3) throw Error('Incomplete arm ' + arm + ' for ' + task);
      return checks.map((_, i) => scores.reduce((sum, points) => sum + points[i], 0));
    });
    checks.forEach((check, i) =>
      probeRows.push([task, check, ...totals.map((points) => points[i])].join('\t')),
    );
  }
  const probeReport = probeRows.join('\n') + '\n';
  const probePath = local('probe-by-condition.tsv');
  if (process.argv[2] === '--write') writeFileSync(probePath, probeReport);
  else if (readFileSync(probePath, 'utf8') !== probeReport)
    throw Error('Per-condition probe counts differ from sealed scores');
  const exposure = JSON.parse(
    execFileSync('python3', [local('pruning-exposure.py'), process.argv[2]], { encoding: 'utf8' }),
  );
  const direct = exposure['read-or-root'];
  const unseen = exposure['no-direct-observation'];
  passages.exposure = `In the six full-context runs, workers received body text from **${format(direct.files)} of the ${format(sizes.length)} changed files** through a Read or root injection. Of ${format(direct.direct_bytes)} distinct original bytes delivered from those files, ${format(direct.changed_line_bytes)} were on lines subsequently removed or rewritten. ${format(unseen.files)} changed paths had no recorded direct read, root injection, catalog mention or filename listing in those runs. Their net reduction was ${format(unseen.reduction)} bytes. Descriptions, filenames, indirect quotations and files added after the trial are distinguished in the [path attribution](pruning-exposure.tsv.gz) and [indirect exposure audit](indirect-exposure.tsv.gz). The [source-span receipts](pruning-exposure-spans.tsv.gz) identify the passages returned. These figures describe original exposure and checkout edits. A fresh worker may choose different reads.`;
}
const report = local('README.md');
const original = readFileSync(report, 'utf8');
let revised = original;
for (const [name, passage] of Object.entries(passages)) {
  const start = `<!-- ${name}-from-ledger -->`;
  const end = `<!-- /${name}-from-ledger -->`;
  const low = revised.indexOf(start),
    high = revised.indexOf(end);
  if (
    low < 0 ||
    high < low ||
    low !== revised.lastIndexOf(start) ||
    high !== revised.lastIndexOf(end)
  )
    throw Error('Missing or duplicated report markers: ' + name);
  revised = revised.slice(0, low + start.length) + '\n\n' + passage + '\n\n' + revised.slice(high);
}
if (process.argv[2] === '--write') writeFileSync(report, revised);
else if (process.argv[2] === '--verify') {
  if (original !== revised) throw Error('Report totals differ from audited ledgers');
} else if (!exportGrades) throw Error('Usage: report-totals.mjs --write|--verify|--delta-grades');
