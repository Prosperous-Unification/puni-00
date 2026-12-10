import { Buffer } from 'node:buffer';
import { execFileSync } from 'node:child_process';
import console from 'node:console';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { parseForESLint } from '@typescript-eslint/parser';

const read = (file) => JSON.parse(readFileSync(join(import.meta.dir, file), 'utf8'));
const { baseline } = read('protocol.json');
const { sessions } = read('strict-exposure.json');
const ranges = new Map();
for (const { reads } of sessions) {
  for (const { path, from, to, bytes } of reads) {
    const key = path + ':' + from + '-' + to;
    if (ranges.has(key)) continue;
    const source = execFileSync('git', ['show', baseline + ':' + path], { encoding: 'utf8' });
    const lines = source.split('\n');
    const start = lines.slice(0, from - 1).reduce((total, line) => total + line.length + 1, 0);
    const end = start + lines.slice(from - 1, to).join('\n').length;
    if (Buffer.byteLength(source.slice(start, end)) !== bytes)
      throw Error('Exposure mismatch: ' + key);
    const { ast } = parseForESLint(source, { filePath: path, comment: true, range: true });
    let commentBytes = 0;
    for (const { range } of ast.comments) {
      const low = Math.max(start, range[0]);
      const high = Math.min(end, range[1]);
      if (low < high) commentBytes += Buffer.byteLength(source.slice(low, high));
    }
    ranges.set(key, { path, from, to, bytes, commentBytes });
  }
}
console.log(JSON.stringify([...ranges.values()], null, 2));
