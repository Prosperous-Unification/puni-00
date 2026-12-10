import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { copyFileSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { gunzipSync, gzipSync } from 'node:zlib';

import { expect, test } from 'bun:test';

const evidence = resolve(
  import.meta.dir,
  '../../../openspec/changes/workflow-postgres-provider/evidence',
);
const reader = 'read-operation-order.ts';
const archive = 'postgres-operation-order.json.gz';
// The independently published packet supplies the expected fields for all 28 projections.
const packet = JSON.parse(gunzipSync(readFileSync(join(evidence, archive))).toString()) as {
  source: { commit: string };
  rows: {
    method: string;
    mode: string;
    port: unknown;
    implementation: { path: string; startLine: number; endLine: number };
    orderedStages: unknown[];
    helpers: unknown[];
    primarySuites: unknown[];
    focusedTests: unknown[];
    notes: string[];
  }[];
};
const run = (directory: string, ...args: string[]) =>
  spawnSync(process.execPath, [join(directory, reader), ...args], { encoding: 'utf8' });

test('every published operation is discoverable and exposes its complete evidence in order', () => {
  const names = run(evidence, '--list');
  expect(names.status).toBe(0);
  expect(names.stdout.trim().split('\n')).toEqual(
    packet.rows.map((row: { method: string }) => row.method),
  );
  expect(new Set(names.stdout.trim().split('\n')).size).toBe(28);
  for (const row of packet.rows) {
    const selected = run(evidence, row.method);
    expect(selected.status).toBe(0);
    const { path, startLine, endLine } = row.implementation;
    expect(JSON.parse(selected.stdout) as unknown).toEqual({
      source: packet.source.commit,
      method: row.method,
      mode: row.mode,
      stages: row.orderedStages,
      port: row.port,
      implementation: { path, startLine, endLine },
      helpers: row.helpers,
      suites: row.primarySuites,
      tests: row.focusedTests,
      notes: row.notes,
    });
  }
});

test('missing, unknown and ambiguous selections identify the error', () => {
  for (const [args, diagnostic] of [
    [[], 'Expected --list'],
    [['stageWrit'], 'Unknown operation'],
    [['--list', 'readRun'], 'Expected --list'],
  ] as const) {
    const failed = run(evidence, ...args);
    expect(failed.status).toBe(1);
    expect(failed.stderr).toContain(diagnostic);
    expect(failed.stdout).toBe('');
  }
});

test('unavailable or altered publication cannot return a successful view', () => {
  const scratch = mkdtempSync(join(tmpdir(), 'operation-packet-'));
  try {
    copyFileSync(join(evidence, reader), join(scratch, reader));
    const missing = run(scratch, '--list');
    expect(missing.status).toBe(1);
    expect(missing.stderr).toContain(archive);
    const altered = structuredClone(packet);
    const first = altered.rows.at(0);
    if (!first) throw new Error('Missing operation for the fault injection');
    first.orderedStages.reverse();
    writeFileSync(join(scratch, archive), gzipSync(JSON.stringify(altered)));
    const changed = run(scratch, 'stageWrite');
    expect(changed.status).toBe(1);
    expect(changed.stderr).toContain('digest');
    expect(changed.stdout).toBe('');
  } finally {
    rmSync(scratch, { recursive: true, force: true });
  }
});

test('provider call inventory retains every published count and source example', () => {
  const calls = spawnSync('bash', [join(evidence, 'read-provider-calls.sh')], { encoding: 'utf8' });
  expect(calls.status).toBe(0);
  const rows = calls.stdout.trimEnd().split('\n');
  expect(rows).toHaveLength(28);
  expect(createHash('sha256').update(calls.stdout).digest('hex')).toBe(
    'bc1c7484aaa460d158627b654afc552d6744f3769c6de3ea9f2b89a0ce118764',
  );
  const scratch = mkdtempSync(join(tmpdir(), 'provider-references-'));
  try {
    for (const path of ['read-provider-calls.sh', 'inventory-manifest.json']) {
      copyFileSync(join(evidence, path), join(scratch, path));
    }
    const name = 'provider-acceptance-inventory-v3.json.gz';
    writeFileSync(
      join(scratch, name),
      gzipSync(
        JSON.stringify({
          methods: [
            {
              port: 'RunStore',
              method: 'unpublished',
              path: 'example.ts',
              line: 7,
              directSharedCalls: [],
              directOrdinaryTestCalls: [],
            },
          ],
        }),
      ),
    );
    const altered = spawnSync('bash', [join(scratch, 'read-provider-calls.sh')], {
      encoding: 'utf8',
    });
    expect(altered.status).toBe(1);
    expect(altered.stderr).toContain('checksum');
    expect(altered.stdout).toBe('');
  } finally {
    rmSync(scratch, { recursive: true, force: true });
  }
});
