import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { cpSync, mkdirSync, mkdtempSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import process from 'node:process';

const root = resolve(import.meta.dir, '../..'),
  cli = join(root, 'node_modules/@fission-ai/openspec/bin/openspec.js');
const scratch = mkdtempSync(join(tmpdir(), 'standing-examples-'));
const env = { ...process.env, OPENSPEC_TELEMETRY: '0', XDG_CONFIG_HOME: join(scratch, 'xdg') };
function run(expected, ...args) {
  const invoked = spawnSync(process.execPath, [cli, ...args], {
    cwd: scratch,
    env,
    encoding: 'utf8',
  });
  assert.equal(
    invoked.status,
    expected,
    JSON.stringify({ args, stdout: invoked.stdout, stderr: invoked.stderr }),
  );
  return args.includes('--json') ? JSON.parse(invoked.stdout) : invoked.stdout.trim();
}
try {
  const name = 'audit-probe',
    change = join(scratch, 'openspec/changes', name);
  for (const path of ['changes', 'specs'])
    mkdirSync(join(scratch, 'openspec', path), { recursive: true });
  cpSync(join(root, 'openspec/schemas/sdd-lean'), join(scratch, 'openspec/schemas/sdd-lean'), {
    recursive: true,
  });
  writeFileSync(join(scratch, 'openspec/config.yaml'), 'schema: sdd-lean\n');
  assert.equal(run(0, '--version'), '1.14.3');
  run(0, 'new', 'change', name);
  assert.deepEqual(readdirSync(change), ['.openspec.yaml']);
  assert.ok(run(0, 'list', '--json').changes.some((entry) => entry.name === name));
  const status = run(0, 'status', '--change', name, '--json');
  assert.equal(status.changeRoot, change);
  assert.equal(status.schemaName, 'sdd-lean');
  const ready = status.artifacts.find((row) => row.status === 'ready');
  assert.equal(ready.id, 'intent');
  const instructions = (id) => run(0, 'instructions', id, '--change', name, '--json');
  assert.equal(instructions(ready.id).resolvedOutputPath, join(change, 'proposal.md'));
  assert.match(
    run(1, 'instructions', 'proposal', '--change', name, '--json').status[0].message,
    /Artifact 'proposal' not found/,
  );
  assert.equal(instructions('specs').artifactId, 'specs');
  assert.equal(instructions('apply').state, 'blocked');
  assert.equal(instructions('archive').changeName, name);
  assert.equal(run(1, 'validate', '--all', '--json').summary.totals.failed, 1);
  assert.deepEqual(readdirSync(change), ['.openspec.yaml']);
  process.stdout.write(
    'OpenSpec 1.14.3: version, new, list, status, intent, missing proposal, specs, blocked apply, archive inputs and invalid empty change matched.\n',
  );
} finally {
  rmSync(scratch, { recursive: true, force: true });
}
