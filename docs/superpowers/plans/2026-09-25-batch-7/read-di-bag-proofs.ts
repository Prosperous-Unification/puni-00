import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';

const [slice, view, ...extra] = process.argv.slice(2);
if (
  !slice ||
  !['3', '4', '5'].includes(slice) ||
  !view ||
  !['records', 'ids'].includes(view) ||
  extra.length
) {
  throw new Error('Usage: read-di-bag-proofs.ts {3|4|5} {records|ids}');
}
const manifest = readFileSync(new URL('./di-bag-proof-records.tsv', import.meta.url));
// Proof: removing one whole record succeeded in the plan's extractor. Both views now refuse it before writing.
if (
  createHash('sha256').update(manifest).digest('hex') !==
  '73fec0f814696de1373070e7a62e2fd5c58242f71b49f52f94d06e5a7414eda5'
) {
  throw new Error('DI Bag proof manifest differs from the reviewed rehearsal');
}
const output: string[] = [];
for (const row of manifest.toString('utf8').trimEnd().split('\n').slice(1)) {
  const [owner, ids, ...fields] = row.split('\t');
  if (owner !== slice) continue;
  for (const id of ids.split(' ')) {
    output.push(id);
    if (view === 'records') output.push(...fields);
  }
}
process.stdout.write(output.join('\n') + '\n');
