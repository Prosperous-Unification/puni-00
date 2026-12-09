import { execFileSync } from 'node:child_process';

export function visitBlobs(selected, visit) {
  for (let cursor = 0; cursor < selected.length; cursor += 64) {
    const batch = selected.slice(cursor, cursor + 64);
    const pack = execFileSync('git', ['cat-file', '--batch'], {
      input: batch.map((row) => row[4] + '\n').join(''),
      maxBuffer: 128 * 1024 * 1024,
    });
    let offset = 0;
    for (const row of batch) {
      const header = pack.indexOf(10, offset);
      const end = header + 1 + Number(row[5]);
      if (pack.toString('ascii', offset, header) !== row[4] + ' blob ' + row[5] || pack[end] !== 10)
        throw Error('Blob mismatch ' + row[2]);
      visit(
        row[2],
        pack
          .toString('utf8', header + 1, end)
          .replaceAll('\r\n', '\n')
          .split('\n'),
      );
      offset = end + 1;
    }
    if (offset !== pack.length) throw Error('Unexpected content after selected Git blobs');
  }
}
