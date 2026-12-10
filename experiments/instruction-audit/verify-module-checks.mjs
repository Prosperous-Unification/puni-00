import assert from 'node:assert/strict';
import { Buffer } from 'node:buffer';
import { execFileSync } from 'node:child_process';
import console from 'node:console';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

function ledger(name) {
  return readFileSync(join(import.meta.dir, name), 'utf8')
    .trimEnd()
    .split('\n')
    .slice(1)
    .map((line) => line.split('\t'));
}
const files = ledger('files.tsv');
const edits = Map.groupBy(ledger('module-check-repetitions.tsv'), (row) => row[0]);
let removed = 0;
for (const [id, rows] of edits) {
  const [, snapshot, path, , oid] = files[+id - 1];
  assert.equal(snapshot, 'baseline');
  let bytes = execFileSync('git', ['cat-file', 'blob', oid]);
  const before = bytes.length;
  for (const [, low, high] of rows.toReversed()) {
    const text = bytes.subarray(+low, +high).toString();
    let start = +low,
      replacement = '';
    if (text.startsWith('The applicable check is the `wbs-core:test` target declared in')) {
      replacement = '`bunx nx run wbs-core:test`';
      if (bytes.subarray(+high).toString().startsWith('\nThe colocated broadcaster'))
        replacement += '\n';
    } else {
      assert.ok(
        text.startsWith('Its isolated type check is the `typecheck:module` target') ||
          text.startsWith(
            'Its graph check is `tools/tool-devsync/src/frontend-module-graph.test.ts`',
          ),
        path,
      );
      assert.equal(bytes.subarray(start - 2, start).toString(), '\n\n');
      start -= 2;
    }
    bytes = Buffer.concat([
      bytes.subarray(0, start),
      Buffer.from(replacement),
      bytes.subarray(+high),
    ]);
  }
  assert.deepEqual(readFileSync(join(import.meta.dir, '../..', path)), bytes, path);
  removed += before - bytes.length;
}
console.log(
  JSON.stringify({
    files: edits.size,
    paragraphs: [...edits.values()].flat().length,
    bytesRemoved: removed,
  }),
);
