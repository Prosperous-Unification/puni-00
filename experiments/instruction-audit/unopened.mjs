import assert from 'node:assert/strict';
import console from 'node:console';
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import process from 'node:process';
import { gzipSync, gunzipSync } from 'node:zlib';
import { allowed } from './skill-links-trial/worker.mjs';

function table(name) {
  const bytes = readFileSync(join(import.meta.dir, name));
  const rows = (name.endsWith('.gz') ? gunzipSync(bytes) : bytes).toString().trimEnd().split('\n');
  const header = rows.shift().split('\t');
  return rows.map((line) =>
    Object.fromEntries(line.split('\t').map((value, i) => [header[i], value])),
  );
}

const calendar = new Map(
  table('strict-exposure-paths.tsv.gz')
    .filter((row) => row.snapshot === 'baseline')
    .map((row) => [row.path, row]),
);
const checker = new Map(
  table('skill-links-trial/exposure-paths.tsv.gz').map((row) => [row.arm + ' ' + row.path, row]),
);
const inventory = table('files.tsv');
const documents = inventory.filter(
  (row) => row.snapshot === 'baseline' && row.path.endsWith('.md'),
);
const arms = ['A', 'B', 'C'];
const fullReport = process.argv[2] === '--all-paths';
const columns = [
  'snapshot',
  'path',
  'bytes',
  'role',
  'arm',
  'calendar_tree',
  'calendar_readers',
  'checker_view',
  'checker_readers',
  'calendar_injections',
  'checker_injections',
  'calendar_catalog',
  'checker_catalog',
  'calendar_globs',
  'checker_globs',
];
if (fullReport) process.stdout.write(columns.join('\t') + '\n');
let nonMarkdownText = 0,
  nonMarkdownCheckerMounted = 0,
  nonMarkdownRead = 0;
for (const { snapshot, path, git_mode, bytes, role } of inventory) {
  const baseline = snapshot === 'baseline';
  const cal = baseline ? calendar.get(path) : undefined;
  if (baseline) assert.ok(cal, 'No calendar exposure for ' + path);
  const mountedKind =
    allowed(path) && (git_mode !== '120000' || ['CLAUDE.md', 'GEMINI.md'].includes(path));
  const auditedText = baseline && !path.endsWith('.md') && !['log', 'other'].includes(role);
  let readers = 0;
  for (const arm of arms) {
    const tree = cal?.[arm + '_availability'] ?? 'outside-snapshot';
    const check = baseline ? checker.get(arm + ' ' + path) : undefined;
    if (baseline && mountedKind)
      assert.ok(check, 'Missing checker visibility: ' + arm + ' ' + path);
    if (!mountedKind) assert.equal(check, undefined, path);
    const present = check?.present === '1';
    if (check) assert.equal(present, tree !== 'absent', arm + ' ' + path);
    const view = !baseline
      ? 'outside-snapshot'
      : present
        ? 'mounted'
        : mountedKind
          ? 'absent'
          : 'outside-view';
    const calendarReaders = Number(cal?.[arm + '_reader_sessions'] ?? 0);
    const checkerReaders = Number(check?.readers ?? 0);
    if (!present) assert.equal(checkerReaders, 0, path);
    if (['absent', 'outside-snapshot'].includes(tree)) assert.equal(calendarReaders, 0, path);
    readers += calendarReaders + checkerReaders;
    if (auditedText && arm === 'A' && present) nonMarkdownCheckerMounted++;
    if (fullReport) {
      process.stdout.write(
        [
          snapshot,
          path,
          bytes,
          role,
          arm,
          tree,
          calendarReaders,
          view,
          checkerReaders,
          cal?.[arm + '_root_injections'] ?? 0,
          check?.root_injections ?? 0,
          cal?.[arm + '_catalog_entries'] ?? 0,
          check?.catalog_mentions ?? 0,
          cal?.[arm + '_glob_names'] ?? 0,
          check?.glob_mentions ?? 0,
        ].join('\t') + '\n',
      );
    }
  }
  if (auditedText) {
    nonMarkdownText++;
    if (readers) nonMarkdownRead++;
  }
}
if (!fullReport) reportMarkdown();

function reportMarkdown() {
  const out = [
    'path\tbytes\trole\tcalendar_A_readers\tchecker_A_readers\treaders_all_arms_both_tasks\tA_root_injections_both_tasks\tA_catalog_mentions_both_tasks\tA_glob_mentions_both_tasks',
  ];
  let fullUnopened = 0,
    allUnopened = 0,
    skillBodies = 0,
    skillsUnopened = 0;
  for (const { path, bytes, role } of documents) {
    const cal = calendar.get(path);
    const check = checker.get('A ' + path);
    assert.ok(cal && cal.A_availability !== 'absent' && check?.present === '1', path);
    const readers = ['A', 'B', 'C'].reduce((n, arm) => {
      const entry = checker.get(arm + ' ' + path);
      assert.ok(entry, path);
      return n + Number(cal[arm + '_reader_sessions']) + Number(entry.readers);
    }, 0);
    const untouched = Number(cal.A_reader_sessions) + Number(check.readers) === 0;
    if (untouched) fullUnopened++;
    if (!readers) allUnopened++;
    if (path.endsWith('/SKILL.md')) {
      skillBodies++;
      if (untouched) skillsUnopened++;
    }
    out.push(
      [
        path,
        bytes,
        role,
        cal.A_reader_sessions,
        check.readers,
        readers,
        Number(cal.A_root_injections) + Number(check.root_injections),
        Number(cal.A_catalog_entries) + Number(check.catalog_mentions),
        Number(cal.A_glob_names) + Number(check.glob_mentions),
      ].join('\t'),
    );
  }
  const result = out.join('\n') + '\n';
  const destination = join(import.meta.dir, 'cross-task-reads.tsv.gz');
  if (process.argv[2] === '--write') writeFileSync(destination, gzipSync(result));
  else if (process.argv[2] === '--verify')
    assert.equal(gunzipSync(readFileSync(destination)).toString(), result);
  else throw Error('Usage: unopened.mjs --write|--verify|--all-paths');
  console.log(
    JSON.stringify({
      markdown: documents.length,
      fullUnopened,
      allUnopened,
      skillBodies,
      skillsUnopened,
      nonMarkdownText,
      nonMarkdownCheckerMounted,
      nonMarkdownRead,
    }),
  );
}
