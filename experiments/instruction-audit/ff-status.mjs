import assert from 'node:assert/strict';
import { Buffer } from 'node:buffer';
import { spawn, file } from 'bun';
import { execFileSync } from 'node:child_process';
import console from 'node:console';
import { createHash } from 'node:crypto';
import { mkdir, mkdtemp, readFile, readdir, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import process from 'node:process';
import { format, resolveConfig } from 'prettier';

const base = '646f8bdd175eeb6d70ae7931bf122c8c55404ec1';
const repo = resolve(import.meta.dir, '../..');
const cli = join(repo, 'node_modules/@fission-ai/openspec/bin/openspec.js');
const helper = join(repo, 'tools/tool-workflows/src/required-artifacts.ts');
const helperDigest = async () =>
  createHash('sha256')
    .update(await readFile(helper))
    .digest('hex');
const helperSha256 = await helperDigest();
const [mode, capture] = process.argv.slice(2);
assert.ok(['--verify', '--write', '--compare'].includes(mode));
assert.equal(!!capture, mode === '--compare');
assert.equal(process.versions.bun, '1.4.4');
const owned = !capture;
const scratch = capture ?? (await mkdtemp(join(tmpdir(), 'ff-status-')));
const cwd = join(scratch, 'baseline'),
  saved = join(scratch, 'native'),
  settings = join(scratch, 'settings');
const env = {
  HOME: settings,
  XDG_CONFIG_HOME: join(settings, 'config'),
  XDG_DATA_HOME: join(settings, 'data'),
  PATH: '/usr/bin:/bin',
  OPENSPEC_TELEMETRY: '0',
};
const io = await mkdtemp(join(tmpdir(), 'ff-status-io-'));
let call = 0;
async function run(args, input) {
  const path = join(io, String(++call));
  if (input !== undefined) await writeFile(path + '.in', input);
  const child = spawn([process.execPath, ...args], {
    env,
    cwd,
    stdin: input === undefined ? 'ignore' : file(path + '.in'),
    stdout: file(path + '.out'),
    stderr: file(path + '.err'),
  });
  assert.equal(await child.exited, 0, await readFile(path + '.err', 'utf8'));
  return readFile(path + '.out', 'utf8');
}
// Fixed-point set expansion followed by stable topological selection in the native row order.
function required(roots, artifacts) {
  const selected = new Set(roots);
  for (let n = -1; n !== selected.size;) {
    n = selected.size;
    for (const row of artifacts)
      if (selected.has(row.id)) for (const dep of row.requires) selected.add(dep);
  }
  const placed = new Set(),
    ordered = [];
  while (placed.size < selected.size) {
    const row = artifacts.find(
      (a) => selected.has(a.id) && !placed.has(a.id) && a.requires.every((d) => placed.has(d)),
    );
    assert.ok(row, 'unknown or cyclic native prerequisites');
    placed.add(row.id);
    ordered.push(row);
  }
  return ordered;
}
const count = (o, k) => {
  o[k] = (o[k] ?? 0) + 1;
};
try {
  if (owned) {
    await Promise.all([mkdir(cwd), mkdir(saved), mkdir(settings)]);
    const archive = join(scratch, 'openspec.tar');
    const git = spawn(['git', '-C', repo, 'archive', base, 'openspec'], { stdout: file(archive) });
    assert.equal(await git.exited, 0);
    execFileSync('tar', ['-xf', archive, '-C', cwd]);
  }
  assert.equal((await run([cli, '--version'])).trim(), '1.14.3');
  const names = execFileSync(
    'git',
    ['-C', repo, 'ls-tree', '--name-only', base + ':openspec/changes'],
    { encoding: 'utf8' },
  )
    .trim()
    .split('\n')
    .filter((name) => name !== 'archive')
    .sort();
  const listed = JSON.parse(await run([cli, 'list', '--json']))
    .changes.map((c) => c.name)
    .sort();
  assert.deepEqual(listed, names);
  const deltas = new Map();
  const entries = execFileSync(
    'git',
    ['-C', repo, 'ls-tree', '-r', '--name-only', '-z', base, 'openspec/changes/'],
    { encoding: 'utf8', maxBuffer: 16 * 1024 * 1024 },
  );
  for (const path of entries.split('\0')) {
    const match = /^openspec\/changes\/(?!archive\/)([^/]+)\/specs\/((?:[^/]+\/)+spec\.md)$/.exec(
      path,
    );
    if (!match) continue;
    const pairs = deltas.get(match[1]) ?? [];
    pairs.push({ delta: join(cwd, path), main: join(cwd, 'openspec/specs', match[2]) });
    deltas.set(match[1], pairs);
  }
  let next = 0;
  const all = new Map();
  async function worker() {
    for (;;) {
      const name = names[next++];
      if (!name) return;
      const file = join(saved, name + '.json');
      if (owned) await writeFile(file, await run([cli, 'status', '--change', name, '--json']));
      const text = await readFile(file, 'utf8'),
        native = JSON.parse(text);
      assert.equal(native.changeName, name);
      assert.equal(native.changeRoot, join(cwd, 'openspec/changes', name));
      const { artifacts, ...envelope } = native;
      const rows = required(native.applyRequires, artifacts);
      const pending = rows
        .filter((row) => ['ready', 'blocked'].includes(row.status))
        .map((row) => row.id);
      const expected = { ...envelope, requiredArtifacts: rows, pendingArtifacts: pending };
      assert.deepEqual(JSON.parse(await run([helper], text)), expected, name);
      const sync = JSON.parse(
        await run([join(repo, 'tools/tool-workflows/src/sync-paths.ts')], text),
      );
      assert.deepEqual(
        sync.sort((a, b) => Buffer.compare(Buffer.from(a.delta), Buffer.from(b.delta))),
        deltas.get(name) ?? [],
        name,
      );
      all.set(name, {
        native,
        rows,
        pending,
        normalized: JSON.stringify(native).replaceAll(cwd, '<baseline>'),
      });
    }
  }
  for (const job of await Promise.allSettled(Array.from({ length: 6 }, worker))) {
    if (job.status === 'rejected') throw job.reason;
  }
  assert.deepEqual((await readdir(saved)).sort(), names.map((n) => n + '.json').sort());
  const schemas = {},
    included = {},
    excluded = {},
    pendingByChange = {},
    skipped = [],
    holes = [];
  const digest = createHash('sha256');
  for (const name of names) {
    const { native, rows, pending, normalized } = all.get(name);
    digest.update(name + '\0' + normalized + '\n');
    count(schemas, native.schemaName);
    if (pending.length) pendingByChange[name] = pending;
    for (const row of native.artifacts) {
      const inClosure = rows.some((a) => a.id === row.id);
      count(inClosure ? included : excluded, row.status);
      if (row.status === 'skipped') skipped.push({ name, id: row.id, inClosure });
      if (inClosure && row.status === 'done') {
        const missing = required(row.requires, native.artifacts)
          .filter((a) => pending.includes(a.id))
          .map((a) => a.id);
        if (missing.length) holes.push({ name, id: row.id, missing });
      }
    }
  }
  assert.equal(await helperDigest(), helperSha256);
  const summary = {
    base,
    helperSha256,
    bun: process.versions.bun,
    openspec: '1.14.3',
    changes: names.length,
    schemas,
    included,
    excluded,
    pendingByChange,
    skipped,
    holes,
    nativeSha256: digest.digest('hex'),
  };
  const destination = join(import.meta.dir, 'ff-status.json');
  const rendered = await format(JSON.stringify(summary), {
    ...(await resolveConfig(destination)),
    filepath: destination,
  });
  if (mode === '--write') await writeFile(destination, rendered);
  else if (mode === '--verify')
    assert.deepEqual(JSON.parse(await readFile(destination, 'utf8')), summary);
  console.log(rendered.trimEnd());
} finally {
  await rm(io, { recursive: true });
  if (owned) await rm(scratch, { recursive: true });
}
