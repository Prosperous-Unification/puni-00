import { deepStrictEqual, ok, strictEqual } from 'node:assert';
import { execFileSync, spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import {
  mkdtempSync,
  readFileSync,
  realpathSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import process from 'node:process';
import { gunzipSync } from 'node:zlib';

const baseline = '646f8bdd175eeb6d70ae7931bf122c8c55404ec1';
const change = 'openspec/changes/bound-registry-storage/';
const journal = change + 'verify.md';
const contract = change + 'specs/registry-storage-lifecycle/spec.md';
const source = 'tools/tool-fleet/src/';
const id = '8194';
const digest = (bytes) => createHash('sha256').update(bytes).digest('hex');
const sha = (name) => execFileSync('git', ['rev-parse', name], { encoding: 'utf8' }).trim();
const cache = new Map();
function contents(ref, path) {
  const key = ref + ':' + path;
  if (!cache.has(key)) cache.set(key, execFileSync('git', ['show', key], { maxBuffer: 4 << 20 }));
  return cache.get(key);
}
const history = new Map();
function lines(ref, path) {
  const key = ref + ':' + path;
  if (!history.has(key)) history.set(key, contents(ref, path).toString().split('\n'));
  return history.get(key);
}
function tsv(path) {
  return gunzipSync(readFileSync(path)).toString().trimEnd().split('\n').slice(1);
}
function rows(name) {
  return tsv(join(import.meta.dir, name));
}
function counts(values) {
  const histogram = {};
  for (const value of values) histogram[value] = (histogram[value] ?? 0) + 1;
  return histogram;
}
const flags = process.argv.slice(2);
ok(
  flags.every((arg) => ['--sections', '--fault-control'].includes(arg)),
  'unknown flag',
);
const original = lines(baseline, journal);
strictEqual(sha(baseline + ':' + journal), 'a87c09dde80611b0ad0eb697818f5f50a41dd8ab');
const header =
  'file_id start_line end_line start_byte end_byte class status section_line witness grade origin'
    .split(' ')
    .join('\t');
const studyPath = join(import.meta.dir, 'registry-journal-claims.tsv.gz');
const review = gunzipSync(readFileSync(studyPath)).toString().trimEnd().split('\n');
strictEqual(review.shift(), header);
const earlier = new Set();
for (const row of rows('markdown-receipts.tsv.gz')) {
  const key = row.split('\t', 1)[0];
  if (key.startsWith(id + ':')) earlier.add(key);
}
for (const [file, lowCol] of [
  ['markdown-structure.tsv.gz', 1],
  ['evidence-breadth-claims.tsv.gz', 3],
]) {
  for (const row of rows(file)) {
    const fields = row.split('\t');
    if (fields[0] === id) earlier.add(id + ':' + fields[lowCol] + '-' + fields[lowCol + 1]);
  }
}
strictEqual(earlier.size, 95);
const population = rows('claims.tsv.gz')
  .filter((row) => row.startsWith(id + '\t'))
  .map((row) => row.split('\t'))
  .filter(
    ([file, , , low, high, label]) => label === 'U' && !earlier.has(file + ':' + low + '-' + high),
  );
strictEqual(population.length, 7010);
strictEqual(review.length, population.length);

const sections = new Map();
let currentSection;
const sectionFor = original.map((line, index) => {
  if (/^#{2,3} /.test(line)) {
    currentSection = index + 1;
    sections.set(currentSection, []);
  }
  return currentSection;
});
const blame = execFileSync('git', ['blame', '--line-porcelain', baseline, '--', journal], {
  encoding: 'utf8',
  maxBuffer: 12 << 20,
});
const originFor = new Map();
for (const hit of blame.matchAll(/^([\da-f]{40}) (\d+) (\d+)(?: \d+)?$/gm))
  originFor.set(Number(hit[3]), hit[1] + ':' + hit[2]);
const allOrigins = new Set();
const classes = [];
const grades = [];
for (const [index, row] of review.entries()) {
  const fields = row.split('\t');
  strictEqual(fields.length, 11);
  const [, first, last, low, high, cl, status, section, witness, grade, origins] = fields;
  deepStrictEqual(
    fields.slice(0, 5),
    population[index].slice(0, 5),
    'exact undecided baseline range',
  );
  const at = Number(first);
  const sectionLine = Number(section);
  strictEqual(sectionLine, sectionFor[at]);
  ok(['qualified', 'partial', 'open'].includes(grade));
  ok(grade === 'qualified' ? /^[RMJX]$/.test(cl) : cl === 'U');
  strictEqual(grade === 'open', status === 'origin-only');
  let next = at;
  for (const origin of origins.split(';')) {
    const [, commit, start, finish] = /^([\da-f]{40}):(\d+)(?:-(\d+))?$/.exec(origin) ?? [];
    ok(commit, 'origin missing');
    allOrigins.add(commit);
    const old = lines(commit, journal);
    for (let n = Number(start); n <= Number(finish ?? start); n++) {
      strictEqual(originFor.get(next), commit + ':' + n, 'pinned blame locator');
      strictEqual(old[n - 1], original[next - 1], 'original journal line');
      next++;
    }
  }
  strictEqual(next, Number(last) + 1);
  for (const locator of witness === '-' ? [] : witness.split(';')) {
    if (/^[\da-f]{40}:/.test(locator)) {
      const [commit, path] = locator.split(':');
      strictEqual(status, 'matched-file-pin');
      ok(original[at - 1].includes(digest(contents(commit, path))), 'incorrect source hash');
      execFileSync('git', ['merge-base', '--is-ancestor', commit, baseline]);
    } else {
      const [, path, line] = /^(.+):(\d+)$/.exec(locator) ?? [];
      const dest = lines(baseline, path)[Number(line) - 1];
      ok(dest?.trim(), 'empty witness ' + locator);
      if (at >= 8421 && at <= 8457 && status === 'named-fault-receipt') {
        // The table sometimes splits one name at a semicolon. Match this
        // span's own text to the pinned declaration, including parameter cases.
        const name = dest.match(/['`](.+?)['`]/)?.[1];
        ok(name, 'test name missing');
        const span = contents(baseline, journal).subarray(Number(low), Number(high)).toString();
        if (name.includes('${')) {
          const pieces = name.split(/\$\{\w+\}/);
          ok(
            pieces.every((piece) => span.includes(piece)),
            'parameterized test differs: ' + span,
          );
          const fault = span.match(
            /modeled (bytes|inodes) pressure|authority: (durable-(?:missing|delete))/,
          );
          ok(fault, 'unrecognized parameterized case');
          const token = fault[1] ?? fault[2];
          ok(
            lines(baseline, path)
              .slice(Number(line) - 8, Number(line))
              .some((t) => t.includes("'" + token + "'")),
            'case absent from test inputs',
          );
        } else ok(span.includes(name), 'named test differs: ' + span);
      }
      if (at >= 505 && at <= 523)
        strictEqual(dest, '### Requirement: ' + original[at - 1].split('|')[1].trim());
      if (at >= 534 && at <= 588)
        strictEqual(dest, '#### Scenario: ' + original[at - 1].match(/\[([^\]]+)\]/)[1]);
    }
  }
  ok(Number(high) > Number(low));
  sections.get(sectionLine).push(grade);
  classes.push(cl);
  grades.push(grade);
}
const tableRequirements = original.slice(504, 523).map((line) => line.split('|')[1].trim());
const tableScenarios = original.slice(533, 588).map((line) => line.match(/\[([^\]]+)\]/)[1]);
for (const [ref, expected] of [
  [baseline, [23, 61]],
  [originFor.get(500).split(':')[0], [21, 57]],
]) {
  const active = lines(ref, contract);
  const names = (prefix) =>
    active.filter((t) => t.startsWith(prefix)).map((t) => t.slice(prefix.length));
  for (const [index, [prefix, titles]] of [
    ['### Requirement: ', tableRequirements],
    ['#### Scenario: ', tableScenarios],
  ].entries()) {
    const complete = names(prefix);
    strictEqual(complete.length, expected[index]);
    ok(titles.every((title) => complete.includes(title)));
    strictEqual(new Set(titles).size, index === 0 ? 19 : 55);
  }
}
const current = readFileSync(journal, 'utf8');
for (const [first, repeats, n, title, anchor] of [
  [7745, [7919, 8160, 8485], 7, 'Owning command list', 'owning-command-list'],
  [7794, [7981, 8207, 8536], 3, 'Pinned restic test command', 'pinned-restic-test-command'],
]) {
  const initial = original.slice(first - 1, first - 1 + n);
  for (const subsequent of repeats)
    deepStrictEqual(original.slice(subsequent - 1, subsequent - 1 + n), initial);
  const canonical = '#### ' + title + '\n\n' + initial.join('\n');
  strictEqual(current.split(canonical).length - 1, 1, 'canonical command and anchor');
  const reference = '[' + title + '](#' + anchor + ').';
  for (const line of repeats) {
    const previous = original.slice(0, line - 1).findLast((text) => text.startsWith('## '));
    ok(previous, 'historical section');
    strictEqual(current.split(previous).length - 1, 1, 'unique current section');
    const section = current.slice(current.indexOf(previous) + previous.length).split('\n## ')[0];
    ok(section.includes(reference) && !section.includes(initial.join('\n')), previous);
  }
}

function faultControl() {
  // Only the pure local policy and its tests enter the scratch copy.
  const folder = mkdtempSync(join(tmpdir(), 'registry-proportion-control-'));
  const module = 'registry-policy.ts';
  const test = 'registry-policy.test.ts';
  const exact = contents(baseline, source + module).toString();
  const expression = 'Number((BigInt(capacity) * BigInt(percent) + 99n) / 100n)';
  strictEqual(exact.split(expression).length, 2);
  try {
    symlinkSync(
      realpathSync(join(import.meta.dir, '../../node_modules')),
      join(folder, 'node_modules'),
    );
    writeFileSync(join(folder, test), contents(baseline, source + test));
    for (const [variant, expected] of [
      [exact, 4],
      [exact.replace(expression, 'Math.ceil((capacity * percent) / 100)'), 0],
      [exact, 4],
    ]) {
      writeFileSync(join(folder, module), variant);
      const run = spawnSync(process.execPath, ['test', '-t', 'safe-integer', './' + test], {
        cwd: folder,
        encoding: 'utf8',
        env: { ...process.env, FORCE_COLOR: '0', NO_COLOR: '1' },
      });
      if (run.error) throw run.error;
      const output = run.stdout + run.stderr;
      strictEqual(run.status, expected === 4 ? 0 : 1, output);
      ok(output.includes(expected + ' pass') && output.includes(4 - expected + ' fail'), output);
      process.stdout.write(
        'safe-integer cases: ' + expected + ' pass, ' + (4 - expected) + ' fail\n',
      );
    }
  } finally {
    rmSync(folder, { recursive: true, force: true });
  }
}
if (flags.includes('--fault-control')) faultControl();
if (flags.includes('--sections')) {
  process.stdout.write('section_line\tqualified\tpartial\topen\theading\n');
  for (const [n, entries] of sections) {
    const histogram = counts(entries);
    process.stdout.write(
      [
        n,
        histogram.qualified ?? 0,
        histogram.partial ?? 0,
        histogram.open ?? 0,
        original[n - 1],
      ].join('\t') + '\n',
    );
  }
}
process.stdout.write(
  JSON.stringify({
    rows: review.length,
    sections: sections.size,
    originCommits: allOrigins.size,
    classes: counts(classes),
    grades: counts(grades),
  }) + '\n',
);
