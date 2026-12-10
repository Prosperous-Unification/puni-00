import assert from 'node:assert/strict';
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import process from 'node:process';
import { gunzipSync } from 'node:zlib';

const folder = import.meta.dir;
const receipt = JSON.parse(
  gunzipSync(readFileSync(join(folder, 'delta-owner-assertions.json.gz'))),
);
const file = readFileSync(join(folder, 'files.tsv'), 'utf8')
  .split('\n')
  .map((row) => row.split('\t'))
  .find((r) => r[1] === 'baseline' && r[2] === receipt.spec);
assert.ok(file, receipt.spec);
const steps = receipt.scenarios.flatMap((scenario) => scenario.steps.filter((step) => step.status));
const byLine = new Map(steps.map((step) => [step.line, step]));
assert.equal(steps.length, byLine.size);
const rows = ['file_id\tstart_byte\tend_byte\tline\tinitial\tstatus\tclass\tgrade\tassertions'];
const covered = new Set();
for (const line of gunzipSync(readFileSync(join(folder, 'claims.tsv.gz')))
  .toString()
  .split('\n')) {
  const [id, first, last, start, end, initial] = line.split('\t');
  if (file[0] !== id || first !== last) continue;
  const step = byLine.get(Number(first));
  if (!step) continue;
  assert.ok(step.range[0] <= Number(start) && step.range[1] >= Number(end), id + ':' + start);
  assert.ok(['checked', 'partial', 'superseded', 'scope'].includes(step.status));
  rows.push(
    [
      id,
      start,
      end,
      first,
      initial,
      step.status,
      step.status === 'scope' ? 'J' : 'M',
      step.status === 'partial' ? 'partial' : 'qualified',
      step.links.length,
    ].join('\t'),
  );
  covered.add(step.line);
}
assert.equal(covered.size, steps.length);
const raw = rows.join('\n') + '\n';
const path = join(folder, 'delta-owner-spans.tsv');
if (process.argv[2] === '--write') writeFileSync(path, raw);
else if (!process.argv[2]) assert.equal(readFileSync(path, 'utf8'), raw);
else throw Error('Usage: delta-owner-spans.mjs [--write]');
