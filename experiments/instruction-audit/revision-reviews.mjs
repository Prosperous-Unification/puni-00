import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import process from 'node:process';
import { TextDecoder } from 'node:util';
import { gunzipSync } from 'node:zlib';

const coordinateColumns = [
  'original_commit',
  'original_path',
  'start_byte',
  'end_byte',
  'line',
  'initial_class',
];
const utf8 = new TextDecoder('utf-8', { fatal: true });
const exactWording = new TextDecoder('utf-8', { fatal: true, ignoreBOM: true });

export function repositoryGitEnvironment() {
  const local = execFileSync('git', ['rev-parse', '--local-env-vars'], { encoding: 'utf8' });
  const gitVariables = new Set(local.trimEnd().split('\n'));
  return Object.fromEntries(
    Object.entries(process.env).filter(([name]) => !gitVariables.has(name)),
  );
}

export function* revisionReviews(repo) {
  const env = repositoryGitEnvironment();
  const policy = JSON.parse(readFileSync(join(repo, 'docs/wiki-policy/policy.json'), 'utf8'));
  const sources = new Map();
  const declarations = policy.classificationPolicy.binaryDeclarations;
  for (const { path: ledger, consumer, regenerationAuthority } of declarations) {
    if (
      consumer !== 'experiments/instruction-audit/README.md' ||
      regenerationAuthority.kind !== 'external' ||
      !/^experiments\/instruction-audit\/[a-z0-9-]+-claims\.tsv\.gz$/.test(ledger)
    )
      continue;
    const [header, ...lines] = utf8
      .decode(gunzipSync(readFileSync(join(repo, ledger))))
      .replace(/\n$/, '')
      .split('\n');
    const columns = header.split('\t');
    assert.ok(
      coordinateColumns.every((column, index) => columns[index] === column),
      ledger + ': invalid coordinate header',
    );
    assert.equal(new Set(columns).size, columns.length, ledger + ': duplicate columns');
    assert.ok(['review_disposition', 'review_class'].includes(columns[6]), ledger);
    for (const [index, line] of lines.entries()) {
      const values = line.split('\t');
      const location = ledger + ':' + (index + 2);
      assert.equal(values.length, columns.length, location);
      const [revision, path, lo, hi, lineno, initialClass, disposition] = values;
      assert.match(revision, /^[a-f0-9]{40}$/, location);
      assert.ok(path && !path.includes('\0') && initialClass && disposition, location);
      for (const n of [lo, hi, lineno]) assert.match(n, /^(0|[1-9][0-9]*)$/, location);
      const [start, end, firstLine] = [lo, hi, lineno].map(Number);
      assert.ok([start, end, firstLine].every(Number.isSafeInteger), location);
      const key = revision + ':' + path;
      let source = sources.get(key);
      if (source === undefined) {
        source = execFileSync('git', ['--no-replace-objects', 'cat-file', 'blob', key], {
          cwd: repo,
          env,
          maxBuffer: 64 * 1024 * 1024,
        });
        sources.set(key, source);
      }
      assert.ok(start < end && end <= source.length, location);
      assert.equal(
        source.subarray(0, start).filter((byte) => byte === 10).length + 1,
        firstLine,
        location,
      );
      const details = Object.fromEntries(
        columns.slice(7).map((column, j) => [column, values[j + 7]]),
      );
      yield {
        ledger,
        ledgerLine: index + 2,
        revision,
        path,
        start,
        end,
        firstLine,
        initialClass,
        disposition,
        wording: exactWording.decode(source.subarray(start, end)),
        details,
      };
    }
  }
}
