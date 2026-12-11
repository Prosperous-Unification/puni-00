import assert from 'node:assert/strict';
import { Buffer } from 'node:buffer';
import console from 'node:console';
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import process from 'node:process';
import { stdout, write } from 'bun';

const root = join(import.meta.dir, '../..');
const journal = 'openspec/changes/wbs-step-catalogue/verify.md';
const revision = '0d3cd30e30cbbab2202fdad57ce54cf5dd38f2a2';
const git = (...args) => execFileSync('git', args, { cwd: root, encoding: 'utf8' });
const sections = [
  [37, 44, 'verification-report-preflight-20261115.json'],
  [45, 73, 'verification-final-report-preflight-20261115.json'],
  [74, 81, 'verification-private-catalogue-kernel-20261117.json'],
  [82, 105],
  [106, 130, 'verification-private-sc13-connected-20261118.json'],
];

const original = git('show', `${revision}:${journal}`).split('\n');
function historicalSection([first, last, receipt]) {
  const [heading, ...body] = original.slice(first - 1, last);
  assert.match(heading, /^## \S/);
  assert.match(original[last], /^#{2,3} \S/);
  assert.ok(body.every((line) => !/^#{2,3} \S/.test(line)));
  const url = `https://github.com/Prosperous-Unification/puni-00/blob/${revision}/${journal}?plain=1#L${first}-L${last}`;
  let result = `${heading}\n\n[Original observations](${url})`;
  if (receipt) {
    assert.ok(
      body.some((line) => line.includes(receipt)),
      receipt,
    );
    const path = join(dirname(journal), receipt);
    const current = readFileSync(join(root, path), 'utf8');
    const historical = git('show', `${revision}:${path}`);
    assert.equal(current, historical, path);
    JSON.parse(historical);
    result += ` · [Run record](${receipt})`;
  }
  return `${result}\n\n`;
}

const start = sections[0][0] - 1;
const end = sections.at(-1)[1];
const index = sections.map(historicalSection).join('');
const historical = original.slice(start, end).join('\n') + '\n';

const header = 'section\tbaseline_lines\tclass\tevidence_sha256\treceipt';
const rows = sections.map(([first, last, receipt]) => {
  const [heading, ...body] = original.slice(first - 1, last);
  const digest = createHash('sha256')
    .update(body.join('\n') + '\n')
    .digest('hex');
  return [heading.slice(3), `${first}-${last}`, 'X', digest, receipt ?? '-'].join('\t');
});
const ranges = [header, ...rows, ''].join('\n');
if (process.argv[2] === '--ranges') {
  await write(stdout, ranges);
} else {
  assert.equal(process.argv.length, 2);
  assert.equal(readFileSync(join(import.meta.dir, 'catalogue-journal-ranges.tsv'), 'utf8'), ranges);
  const current = readFileSync(join(root, journal), 'utf8');
  assert.ok(current.includes(index), 'Historical catalogue journal links or headings changed');
  console.log(
    `Verified ${sections.length} indexed historical sections. Removed ${Buffer.byteLength(historical) - Buffer.byteLength(index)} inline bytes.`,
  );
}
