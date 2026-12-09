import { Buffer } from 'node:buffer';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath, URL } from 'node:url';
import { parseTaskLines } from '../../node_modules/@fission-ai/openspec/dist/utils/task-progress.js';
import console from 'node:console';
import process from 'node:process';
import { createHash } from 'node:crypto';
import { relative } from 'node:path';

const root = fileURLToPath(new URL('../../', import.meta.url));
const audit = import.meta.dir;
function rows(name) {
  return readFileSync(join(audit, name), 'utf8')
    .trimEnd()
    .split('\n')
    .slice(1)
    .map((line) => line.split('\t'));
}
const files = rows('files.tsv').filter((row) => row[1] === 'baseline');
const comments = Map.groupBy(rows('open-task-comments.tsv'), (row) => row[1]);
const changed = new Set();
const tasks = new Map();
const progress = new Map(rows('open-task-progress.tsv').map((row) => [row[0], row]));
for (const [id, , path, , blob] of files) {
  const match = /^openspec\/changes\/(?!archive\/)([^/]+)\/(tasks|verify)\.md$/.exec(path);
  if (!match) continue;
  const before = execFileSync('git', ['cat-file', 'blob', blob], {
    cwd: root,
    maxBuffer: 128 * 1024 * 1024,
  });
  const header = /^<!--[\s\S]*?-->/.exec(before.toString())?.[0];
  const selected =
    !!header?.includes('Only `- [ ]` checkboxes are tracked by the apply phase.') ||
    header === '<!--\nCommands, their output, and the failure-proof table R5 asks for.\n-->';
  if (selected !== comments.has(path)) throw Error('Incomplete comment selection: ' + path);
  if (match[2] === 'tasks' && progress.has(match[1])) {
    const original = parseTaskLines(before.toString());
    assert.deepEqual(parseTaskLines(readFileSync(join(root, path), 'utf8')), original, path);
    const [, total, done, remaining] = progress.get(match[1]);
    const count = original.filter((task) => task.done).length;
    assert.deepEqual(
      [original.length, count, original.length - count],
      [+total, +done, +remaining],
      path,
    );
    tasks.set(match[1], original.length);
  }
  if (!selected) continue;
  let end = 0;
  const preserved = [];
  for (const [file, , from, to, , owner] of comments.get(path)) {
    assert.equal(file, id);
    assert.ok(+from >= end && +to > +from && +to <= Buffer.byteLength(header) + 2, path);
    assert.ok(before.subarray(0, +to).toString().trimEnd().length <= header.length, path);
    assert.ok(
      owner.startsWith('openspec/config.yaml') || owner.startsWith('tools/tool-workflows/'),
      path,
    );
    preserved.push(before.subarray(end, +from));
    end = +to;
  }
  preserved.push(before.subarray(end));
  assert.deepEqual(Buffer.concat(preserved), readFileSync(join(root, path)), path);
  changed.add(match[1]);
}
assert.deepEqual(changed, new Set(progress.keys()));
assert.deepEqual(changed, new Set(tasks.keys()));
console.log(
  JSON.stringify({
    paths: comments.size,
    changes: changed.size,
    trackedTasks: [...tasks.values()].reduce((a, b) => a + b, 0),
  }),
);

if (process.argv.includes('--cli')) {
  const cli = join(root, 'node_modules/@fission-ai/openspec/bin/openspec.js');
  for (const [change, [, total, complete, remaining, state, digest]] of progress) {
    const output = JSON.parse(
      execFileSync(process.execPath, [cli, 'instructions', 'apply', '--change', change, '--json'], {
        cwd: root,
        env: { ...process.env, OPENSPEC_TELEMETRY: '0' },
        encoding: 'utf8',
        maxBuffer: 32 * 1024 * 1024,
      }),
    );
    assert.equal(output.state, state, change);
    assert.equal(output.taskTrackingConfigured, true, change);
    assert.deepEqual(output.unavailableTrackingFiles ?? [], [], change);
    assert.deepEqual(
      output.progress,
      { total: +total, complete: +complete, remaining: +remaining },
      change,
    );
    const locations = output.tasks.map((task) => [
      task.id,
      task.description,
      task.done,
      relative(root, task.sourcePath),
      readFileSync(task.sourcePath, 'utf8').split(/\r?\n/)[task.line - 1],
    ]);
    assert.equal(
      createHash('sha256').update(JSON.stringify(locations)).digest('hex'),
      digest,
      change,
    );
  }
  console.log(
    'OpenSpec apply state, task locations, descriptions and progress match the receipts.',
  );
}
