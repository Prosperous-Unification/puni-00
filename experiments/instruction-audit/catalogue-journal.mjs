import assert from 'node:assert/strict';
import { Buffer } from 'node:buffer';
import { execFileSync } from 'node:child_process';
import console from 'node:console';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import process from 'node:process';

import { stdout, write } from 'bun';

import { readIndexedJournal } from '../../tools/tool-devsync/src/historical-journal-location.ts';

const root = join(import.meta.dir, '../..');
const change = 'wbs-step-catalogue';
const journal = `openspec/changes/${change}/verify.md`;
const revision = '0d3cd30e30cbbab2202fdad57ce54cf5dd38f2a2';
const git = (...args) =>
  execFileSync('git', ['--no-replace-objects', ...args], { cwd: root, encoding: 'utf8' });
const original = git('show', `${revision}:${journal}`).split('\n');
const historicalUrl = `https://github.com/Prosperous-Unification/puni-00/blob/${revision}/${journal}?plain=1`;
const current = readIndexedJournal(root, change, historicalUrl);
const headingPattern = /^#{1,6} \S/;
const [header, ...rows] = readFileSync(
  join(import.meta.dir, 'catalogue-journal-ranges.tsv'),
  'utf8',
)
  .trimEnd()
  .split('\n');
assert.equal(header, 'section\tbaseline_lines\tclass\tevidence_sha256\treceipt');
assert.ok(rows.length > 0);

let previous = 0;
let removed = 0;
const sections = rows.map((row) => {
  const [title, range, classification, receivedDigest, receipt] = row.split('\t');
  assert.equal(classification, 'X', title);
  assert.match(range, /^[1-9][0-9]*-[1-9][0-9]*$/, title);
  const [first, last] = range.split('-').map(Number);
  assert.ok(first > previous && last > first && last < original.length, title);
  previous = last;
  const [heading, ...body] = original.slice(first - 1, last);
  assert.equal(heading.replace(/^#+ /, ''), title);
  assert.match(heading, headingPattern, title);
  assert.match(original[last], headingPattern, title);
  assert.ok(
    body.every((line) => !headingPattern.test(line)),
    title,
  );
  assert.equal(
    createHash('sha256')
      .update(body.join('\n') + '\n')
      .digest('hex'),
    receivedDigest,
    title,
  );
  const url = `${historicalUrl}#L${first}-L${last}`;
  let index = `${heading}\n\n[Original observations](${url})`;
  if (receipt !== '-') {
    assert.match(receipt, /^verification-[a-z0-9-]+\.json$/, title);
    assert.ok(
      body.some((line) => line.includes(receipt)),
      receipt,
    );
    const path = join(dirname(journal), receipt);
    const historical = git('show', `${revision}:${path}`);
    const currentReceipt = join(root, dirname(current.path), receipt);
    assert.equal(readFileSync(currentReceipt, 'utf8'), historical, currentReceipt);
    JSON.parse(historical);
    index += ` · [Run record](${receipt})`;
  }
  index += '\n\n';
  removed += Buffer.byteLength([heading, ...body, ''].join('\n')) - Buffer.byteLength(index);
  return { first, last, index };
});

if (process.argv[2] === '--render') {
  const revised = [...original];
  for (const { first, last, index } of sections.toReversed())
    revised.splice(first - 1, last - first + 1, index.slice(0, -1));
  await write(stdout, revised.join('\n'));
} else {
  assert.equal(process.argv.length, 2);
  let next = 0;
  for (const { index } of sections) {
    const start = current.body.indexOf(index, next);
    assert.ok(start >= 0, 'Historical catalogue journal links, order or headings changed');
    next = start + index.length;
  }
  console.log(
    `Verified ${sections.length} indexed historical sections. Removed ${removed} inline bytes.`,
  );
}
