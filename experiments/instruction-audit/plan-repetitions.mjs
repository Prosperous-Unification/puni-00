import { Buffer } from 'node:buffer';
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import process from 'node:process';
import { fromMarkdown } from 'mdast-util-from-markdown';

const rows = readFileSync(resolve(import.meta.dir, 'files.tsv'), 'utf8')
  .trimEnd()
  .split('\n')
  .slice(1)
  .map((line) => line.split('\t'))
  .filter(([, snapshot, , , , , role]) => snapshot === 'baseline' && role === 'plan-or-design');
const blocks = new Map();
for (const [id, , , , oid, bytes] of rows) {
  const blob = execFileSync('git', ['cat-file', 'blob', oid]);
  if (blob.length !== Number(bytes)) throw new Error(`Unexpected byte length for file ${id}`);
  const source = blob.toString('utf8');
  const lineBytes = [0];
  for (let i = blob.indexOf(10); i !== -1; i = blob.indexOf(10, i + 1)) lineBytes.push(i + 1);
  function byteOffset(point) {
    const before = source.slice(point.offset - point.column + 1, point.offset);
    return lineBytes[point.line - 1] + Buffer.byteLength(before);
  }
  function indexBlock(kind, start, end) {
    const from = byteOffset(start);
    const to = byteOffset(end);
    const length = to - from;
    if (length < 100) return;
    const raw = blob.subarray(from, to);
    if (raw.toString() !== source.slice(start.offset, end.offset))
      throw new Error(`CommonMark range disagrees with UTF-8 bytes at ${id}:${from}`);
    const sha = createHash('sha256').update(raw).digest('hex');
    const key = kind + ':' + sha;
    const hit = blocks.get(key) ?? {
      kind,
      sha,
      length,
      files: new Set(),
      locators: [],
    };
    hit.files.add(id);
    hit.locators.push(`${id}:${from}:${to}`);
    blocks.set(key, hit);
  }
  const nodes = fromMarkdown(source).children;
  for (const [i, node] of nodes.entries()) {
    if (node.type === 'heading') {
      let end = i + 1;
      while (
        end < nodes.length &&
        !(nodes[end].type === 'heading' && nodes[end].depth <= node.depth)
      )
        end++;
      if (end > i + 1)
        indexBlock('section', nodes[i + 1].position.start, nodes[end - 1].position.end);
    } else if (['paragraph', 'blockquote', 'list', 'code'].includes(node.type)) {
      indexBlock(node.type, node.position.start, node.position.end);
    }
  }
}

const shared = [...blocks.values()]
  .filter((block) => block.files.size >= 2)
  .sort(
    (a, b) =>
      b.length * b.locators.length - a.length * a.locators.length ||
      a.sha.localeCompare(b.sha) ||
      a.kind.localeCompare(b.kind),
  );
const records = ['kind\tsha256\tbytes_each\toccurrences\tfile_id:start_byte:end_byte'];
for (const { kind, sha, length, locators } of shared)
  records.push([kind, sha, length, locators.length, locators.join(' ')].join('\t'));
const ledger = records.join('\n') + '\n';
if (process.argv.length === 2) {
  process.stdout.write(ledger);
} else if (process.argv.length === 3 && process.argv[2] === '--verify') {
  // Proof: appending the retired sample column to a copied header made --verify exit 1.
  if (readFileSync(resolve(import.meta.dir, 'plan-exact.tsv'), 'utf8') !== ledger)
    throw new Error('plan-exact.tsv differs from the source block hashes and byte ranges');
  process.stdout.write(`Verified ${shared.length} plan repetition groups\n`);
} else {
  throw new Error('usage: bun plan-repetitions.mjs [--verify]');
}
