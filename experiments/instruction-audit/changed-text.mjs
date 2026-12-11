import { execFileSync } from 'node:child_process';
import console from 'node:console';
import { createHash } from 'node:crypto';
import { lstatSync, readFileSync, readlinkSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import process from 'node:process';

import { isAgentRule, isDocument } from './document-paths.mjs';

const folder = import.meta.dir;
const repo = resolve(folder, '../..');
const { baseline } = JSON.parse(readFileSync(join(folder, 'protocol.json'), 'utf8'));
const [mode, option] = process.argv.slice(2);
if (
  process.argv.length > 4 ||
  !['--write', '--verify', '--footprint'].includes(mode) ||
  (option && !(mode === '--footprint' && /^--base=[0-9a-f]{40}$/.test(option)))
)
  throw Error('Usage: changed-text.mjs --write|--verify|--footprint [--base=COMMIT]');
const base = option?.slice('--base='.length) ?? baseline;
const ledger = (name) =>
  readFileSync(join(folder, name), 'utf8')
    .trimEnd()
    .split('\n')
    .slice(1)
    .map((line) => line.split('\t'));
const originals = new Map(
  ledger('files.tsv')
    .filter(([, snapshot]) => snapshot === 'baseline')
    .map(([, , path, , oid, size]) => [path, { oid, bytes: Number(size) }]),
);
const paths = (args) =>
  execFileSync('git', args, { cwd: repo, encoding: 'utf8', maxBuffer: 16 * 1024 * 1024 })
    .split('\0')
    .filter(Boolean);
const baseEntries =
  base === baseline
    ? undefined
    : new Map(
        paths(['ls-tree', '-rlz', base]).map((record) => {
          const [, , oid, size, path] = /^(\d+) blob ([a-f0-9]{40}) +(\d+)\t(.+)$/s.exec(record);
          return [path, { oid, bytes: Number(size) }];
        }),
      );
const originalFor = (path) => (baseEntries ?? originals).get(path);
const changed = new Set([
  ...paths(['diff', '--no-renames', '--name-only', '-z', base, '--']),
  ...paths(['ls-files', '--others', '--exclude-standard', '-z']),
]);
const rows = ['path\tkind\tbefore_bytes\tafter_bytes\tdelta_bytes\tbefore_blob\tafter_blob'];
const totals = {};
for (const path of [...changed].sort()) {
  if (path.startsWith('experiments/instruction-audit/')) continue;
  let kind;
  if (/\.md$/i.test(path)) kind = 'markdown';
  else if (isAgentRule(path)) kind = 'agent-rules';
  else if (isDocument(path)) kind = 'document';
  else if (path === '.claude/settings.json') kind = 'client-settings';
  else if (path.endsWith('.yaml') && path.startsWith('.agents/skills/')) kind = 'skill-policy';
  else if (
    path === 'openspec/config.yaml' ||
    (path.startsWith('openspec/schemas/') && path.endsWith('.yaml'))
  )
    kind = 'authoring-schema';
  else continue;
  const original = originalFor(path);
  const before = original?.bytes ?? 0;
  const local = join(repo, path);
  const entry = lstatSync(local, { throwIfNoEntry: false });
  const bytes = entry?.isSymbolicLink()
    ? readlinkSync(local, { encoding: 'buffer' })
    : entry
      ? readFileSync(local)
      : undefined;
  const after = bytes?.length ?? 0;
  const id = bytes
    ? createHash('sha1')
        .update('blob ' + after + '\0')
        .update(bytes)
        .digest('hex')
    : '-';
  rows.push([path, kind, before, after, after - before, original?.oid ?? '-', id].join('\t'));
  totals[kind] ??= { files: 0, before: 0, after: 0 };
  totals[kind].files++;
  totals[kind].before += before;
  totals[kind].after += after;
}
const output = rows.join('\n') + '\n';
const target = join(folder, 'text-changes.tsv');
if (process.argv[2] === '--write') writeFileSync(target, output);
else if (process.argv[2] === '--verify') {
  if (output !== readFileSync(target, 'utf8'))
    throw Error('Audited text differs from the saved byte and blob ledger');
} else if (process.argv[2] === '--footprint') {
  const inScope = [...changed];
  const study = inScope.filter((path) => path.startsWith('experiments/instruction-audit/'));
  const research = study.filter((path) => /\.md$/i.test(path));
  function byteDelta(selection) {
    return selection.reduce((sum, path) => {
      const size = lstatSync(join(repo, path), { throwIfNoEntry: false })?.size ?? 0;
      return sum + size - (originalFor(path)?.bytes ?? 0);
    }, 0);
  }
  const researchDelta = byteDelta(research);
  const markdown = totals.markdown ?? { after: 0, before: 0 };
  const productionDelta = markdown.after - markdown.before;
  console.log(
    JSON.stringify({
      base,
      changedStudyFiles: study.length,
      totalStudyDelta: byteDelta(study),
      entireRepositoryDelta: byteDelta(inScope),
      changedResearchMarkdown: research.length,
      researchMarkdownDelta: researchDelta,
      productionMarkdownDelta: productionDelta,
      combinedMarkdownDelta: productionDelta + researchDelta,
    }),
  );
}
if (process.argv[2] !== '--footprint') console.log(JSON.stringify(totals));
