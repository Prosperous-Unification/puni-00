import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import console from 'node:console';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import process from 'node:process';
import { gzipSync, gunzipSync } from 'node:zlib';
import ts from 'typescript';
import { visitBlobs } from './blob-lines.mjs';

const audit = import.meta.dir;
const primary = new Set([2322, 2339, 2345, 2578, 2683, 2722, 2741, 2749, 2769, 4111, 7006, 18048]);
const continuations = new Set([
  2322, 2326, 2328, 2339, 2345, 2411, 2542, 2677, 2684, 2739, 2740, 2741, 2769, 2772, 4104,
]);
const catalog = new Map();
for (const { code, message } of Object.values(ts.Diagnostics)) {
  if (!primary.has(code) && !continuations.has(code)) continue;
  const parts = message.split(/(\{\d+\})/);
  const seen = new Set();
  const pattern = parts
    .map((part) => {
      if (!/^\{\d+\}$/.test(part)) return part.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
      const name = 'v' + part.slice(1, -1);
      if (seen.has(name)) return '\\k<' + name + '>';
      seen.add(name);
      return '(?<' + name + '>.+?)';
    })
    .join('');
  catalog.set(code, new RegExp('^' + pattern + '$'));
}

function recordedDiagnostics(lines) {
  const found = new Map();
  let root;
  for (const [index, line] of lines.entries()) {
    const header = /^([\w./@-]+\.tsx?)\(([1-9]\d*),([1-9]\d*)\): error TS(\d+): (.+)$/.exec(line);
    if (header) {
      const code = Number(header[4]);
      root =
        primary.has(code) && catalog.get(code)?.test(header[5])
          ? { line: index + 1, code, source: header[1], row: header[2], column: header[3] }
          : undefined;
    } else if (
      !root ||
      !/^ {2}(?: {2})*\S/.test(line) ||
      ![...continuations].some((code) => catalog.get(code)?.test(line.trimStart()))
    ) {
      root = undefined;
    }
    if (root) found.set(index + 1, root);
  }
  return found;
}

function probe() {
  const cwd = mkdtempSync(join(tmpdir(), 'ts-receipt-'));
  try {
    writeFileSync(
      join(cwd, 'probe.ts'),
      [
        'declare const dict: Record<string, number>;',
        'dict.unlisted;',
        'declare function take(n: number): void;',
        'take(false);',
        'const missing: { name: string } = {};',
        'const wrong: number = "text";',
        'declare function choose(n: number): number;',
        'declare function choose(s: string): string;',
        'choose(false);',
        '({ allowed: 1 }).absent;',
        '// @ts-expect-error',
        'const good = 1;',
        'function owner() { return this; }',
        'declare const maybeCall: (() => void) | undefined;',
        'maybeCall();',
        'const Marker = { label: "mark" };',
        'let marker: Marker;',
        'function accept(value) { return value; }',
        'declare const maybeLabel: { label: string } | undefined;',
        'maybeLabel.label;',
      ].join('\n'),
    );
    writeFileSync(
      join(cwd, 'tsconfig.json'),
      JSON.stringify({
        compilerOptions: {
          types: [],
          noEmit: true,
          strict: true,
          noPropertyAccessFromIndexSignature: true,
        },
        files: ['probe.ts'],
      }),
    );
    const run = spawnSync(
      join(audit, '../../node_modules/.bin/tsc'),
      ['-p', '.', '--pretty', 'false'],
      { cwd, encoding: 'utf8' },
    );
    assert.equal(run.status, 1, run.stderr + run.stdout);
    const lines = run.stdout.trimEnd().split('\n');
    assert.deepEqual(new Set([...recordedDiagnostics(lines).values()].map((r) => r.code)), primary);
    const header = lines.find((line) => line.includes('error TS4111:'));
    assert.equal(recordedDiagnostics([header.replace('TS4111', 'TS2322')]).size, 0);
    assert.equal(recordedDiagnostics([header.replace("['unlisted']", "['another']")]).size, 0);
    const unused = lines.find((line) => line.includes('error TS2578:'));
    assert.equal(recordedDiagnostics([unused.replace('Unused', 'Used')]).size, 0);
    assert.equal(recordedDiagnostics([unused.replace('TS2578', 'TS2339')]).size, 0);
    assert.equal(
      recordedDiagnostics([
        header,
        '  hand-written conclusion',
        "    Type 'a' is not assignable to type 'b'.",
      ]).size,
      1,
    );
  } finally {
    rmSync(cwd, { recursive: true, force: true });
  }
}
probe();
const files = readFileSync(join(audit, 'files.tsv'), 'utf8')
  .trimEnd()
  .split('\n')
  .slice(1)
  .map((line) => line.split('\t'));
const selected = files.filter(
  (r) =>
    r[1] === 'baseline' &&
    ['text-record', 'log'].includes(r[6]) &&
    r[2].includes('/evidence/') &&
    /\.(?:txt|log)$/.test(r[2]),
);
const byPath = new Map(selected.map((r) => [r[2], r]));
const documents = new Map();
const records = [
  'path\tgit_blob\toutput_line\tcompiler_code\tsource\tsource_line\tsource_column\tmatched_lines',
];
visitBlobs(selected, (path, lines) => {
  const matched = recordedDiagnostics(lines);
  if (!matched.size) return;
  const source = byPath.get(path);
  documents.set(source[0], { path, matched });
  const sizes = new Map();
  for (const record of matched.values()) sizes.set(record, (sizes.get(record) ?? 0) + 1);
  for (const [record, size] of sizes) {
    records.push(
      [
        path,
        source[4],
        record.line,
        record.code,
        record.source,
        record.row,
        record.column,
        size,
      ].join('\t'),
    );
  }
});
const output = [
  'file_id\tstart_byte\tend_byte\tfirst_line\tlast_line\tcoverage\towner\treading\tclass\tinitial_class',
];
const revision = JSON.parse(readFileSync(join(audit, 'protocol.json'), 'utf8')).baseline;
for (const entry of gunzipSync(readFileSync(join(audit, 'claims.tsv.gz')))
  .toString()
  .trimEnd()
  .split('\n')
  .slice(1)) {
  const [id, lo, hi, start, end, initial] = entry.split('\t');
  const document = documents.get(id);
  if (!document) continue;
  const root = document.matched.get(+lo);
  if (!root) continue;
  let covered = true;
  for (let line = +lo; line <= +hi; line++)
    if (document.matched.get(line) !== root) covered = false;
  if (!covered) continue;
  const owner = revision + ':' + document.path + '#L' + root.line;
  output.push(
    [
      id,
      start,
      end,
      lo,
      hi,
      'qualified',
      owner,
      'Recorded TS' +
        root.code +
        ' diagnostic. Its code and message template match the installed compiler. This establishes the reported diagnostic, not the correctness of that historical build.',
      'H',
      initial,
    ].join('\t'),
  );
}
const content = output.join('\n') + '\n';
const ledger = join(audit, 'compiler-receipt-ranges.tsv.gz');
const catalogFile = join(audit, 'compiler-receipt-catalog.tsv');
const catalogText = records.join('\n') + '\n';
if (process.argv.length === 3 && process.argv[2] === '--write') {
  writeFileSync(ledger, gzipSync(content));
  writeFileSync(catalogFile, catalogText);
} else if (process.argv.length === 2) {
  assert.equal(gunzipSync(readFileSync(ledger)).toString(), content);
  assert.equal(readFileSync(catalogFile, 'utf8'), catalogText);
} else throw new Error('Usage: compiler-receipts.mjs [--write]');
console.log({
  catalog: ts.version,
  files: documents.size,
  headers: records.length - 1,
  ranges: output.length - 1,
});
