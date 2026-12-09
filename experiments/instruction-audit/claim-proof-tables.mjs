import { withCommandTables } from './command-tables.mjs';
import { projectCommandRuns } from './command-runs.mjs';
import assert from 'node:assert/strict';
import { Buffer } from 'node:buffer';
import { execFileSync } from 'node:child_process';
import console from 'node:console';
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import process from 'node:process';
import { fromMarkdown } from 'mdast-util-from-markdown';
import { historicalFaultTables } from '../../tools/tool-devsync/src/historical-fault-tables.ts';

const root = join(import.meta.dir, '../..');
const { baseline } = JSON.parse(readFileSync(join(import.meta.dir, 'protocol.json'), 'utf8'));
const [revision, ...reports] = readFileSync(
  join(root, 'tools/tool-devsync/fixtures/historical-fault-tables.tsv'),
  'utf8',
)
  .trimEnd()
  .split('\n');
assert.equal(revision, baseline);
// Keep every heading (including duplicate Slice headings) and its checked receipt links.
// Each section links back to its own lines so historic caveats travel with the evidence.
function lifetimeJournal(path, original, withReceipts) {
  const headings = (source) =>
    fromMarkdown(source).children.filter((node) => node.type === 'heading');
  const sourceSections = headings(original);
  const receiptSections = headings(withReceipts);
  assert.equal(sourceSections.length, receiptSections.length);
  const lines = original.trimEnd().split('\n');
  const baseUrl = `https://github.com/Prosperous-Unification/puni-00/blob/${baseline}/${path}`;
  const blocks = [];
  for (const [index, heading] of sourceSections.entries()) {
    const first = heading.position.start.line;
    const last = (sourceSections[index + 1]?.position.start.line ?? lines.length + 1) - 1;
    const title = original.slice(heading.position.start.offset, heading.position.end.offset);
    const receiptSection = receiptSections[index];
    assert.equal(
      withReceipts.slice(receiptSection.position.start.offset, receiptSection.position.end.offset),
      title,
    );
    blocks.push(title);
    if (index === 0) {
      blocks.push(`[Complete rollout journal](${baseUrl}) · [Completed tasks](tasks.md)`);
    }
    if (lines.slice(heading.position.end.line, last).some((line) => line.trim())) {
      blocks.push(
        `[Original observations, lines ${first}–${last}](${baseUrl}?plain=1#L${first}-L${last})`,
      );
    }
    const section = withReceipts.slice(
      receiptSection.position.end.offset,
      receiptSections[index + 1]?.position.start.offset ?? withReceipts.length,
    );
    blocks.push(
      ...section
        .split('\n')
        .filter((line) => /^\[Recorded (?:fault injections|command outcomes) \(\d+\)\]/.test(line)),
    );
  }
  return blocks.join('\n\n') + '\n';
}

const stats = { documents: 0, tables: 0, rows: 0, bytesRemoved: 0 };
for (const report of reports) {
  const [change, lines, inline = ''] = report.split('\t');
  const registered = lines.split(',').map(Number);
  const retained = inline.split(',').filter(Boolean).map(Number);
  assert.deepEqual(
    registered.filter((line) => retained.includes(line)),
    retained,
  );
  const starts = registered.filter((line) => !retained.includes(line));
  const path = `openspec/changes/${change}/verify.md`;
  const original = execFileSync('git', ['show', baseline + ':' + path], {
    cwd: root,
    encoding: 'utf8',
    maxBuffer: 16 * 1024 * 1024,
  });
  const edits = [];
  for (const { position, rows } of historicalFaultTables(original)) {
    const { start, end } = position;
    if (!starts.includes(start.line)) continue;
    const text = original.slice(start.offset, end.offset);
    assert.doesNotMatch(
      text,
      /\b(?:pending|not (?:yet )?(?:run|tested|executed|verified)|unverified|TODO|to be (?:tested|verified)|still (?:open|unresolved)|follow.up required|must still|needs? (?:verification|testing))\b/i,
    );
    const link = `[Recorded fault injections (${rows.length})](https://github.com/Prosperous-Unification/puni-00/blob/${baseline}/${path}?plain=1#L${start.line}-L${end.line})`;
    edits.push({ start: start.offset, end: end.offset, line: start.line, link });
    stats.rows += rows.length;
  }
  assert.deepEqual(
    edits.map((edit) => edit.line),
    starts,
    path,
  );
  let expected = original;
  for (const edit of edits.reverse())
    expected = expected.slice(0, edit.start) + edit.link + expected.slice(edit.end);
  // Exact comparison retains table order, surrounding caveats, tasks, screenshots and command receipts.
  let combined = withCommandTables(path, original, expected);
  if (change === 'agent-scalable-llm-wiki') {
    const start = combined.indexOf('Baseline `7851161');
    const end = combined.indexOf('The initial focused RED', start);
    assert(start > 0 && end > start);
    combined =
      combined.slice(0, start) +
      'The [baseline inventory](/docs/experiment-evidence/baseline-inventory.v1.json) records the selected commit. The [repository check](/tools/tool-devsync/src/wiki-baseline.test.ts) compares every path, mode and blob with that Git tree and rehashes the historical protocol and policy sources.\n\n' +
      combined.slice(end);
  }
  const isLifetimeJournal = change === 'adopt-frontend-lifetimes';
  const current = isLifetimeJournal ? lifetimeJournal(path, original, combined) : combined;
  if (isLifetimeJournal && process.argv[2] === '--write-lifetime-index')
    writeFileSync(join(root, path), current);
  assert.equal(
    readFileSync(join(root, path), 'utf8') === (await projectCommandRuns(path, original, current)),
    true,
    'Receipt link or surrounding evidence differs in ' + path,
  );
  stats.tables += edits.length;
  stats.documents++;
  stats.bytesRemoved += Buffer.byteLength(original) - Buffer.byteLength(expected);
}
console.log(JSON.stringify(stats));
