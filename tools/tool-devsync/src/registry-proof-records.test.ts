import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';

import { expect, test } from 'bun:test';

const root = join(import.meta.dir, '../../..');
const change = 'registry-policy-journal-foundation';
const packets = [change, `archive/*-${change}`].flatMap((folder) =>
  Array.from(
    new Bun.Glob(`openspec/changes/${folder}/evidence/failure-proofs.json`).scanSync({ cwd: root }),
  ),
);

test('the registry foundation proof packet is discoverable before and after archive', () => {
  expect(packets.length).toBeGreaterThan(0);
});

for (const path of packets) {
  const packet = readFileSync(join(root, path));
  const reader = join(root, dirname(path), 'fault-observations.jq');
  const project = (bytes: Uint8Array) =>
    Bun.spawnSync(['jq', '-er', '-f', reader], { stdin: bytes, stderr: 'pipe', stdout: 'pipe' });

  test(`reads all 84 ordered foundation fault observations in ${path}`, () => {
    const read = project(packet);
    expect(read.exitCode, read.stderr.toString()).toBe(0);
    const rows = read.stdout.toString().trimEnd().split('\n');
    expect(rows).toHaveLength(84);
    expect(rows[0]).toBe(
      'P01 safe counts\tregistry-policy.ts\tpublication admission > rejects missing capacity, zero budgets and fractional counts\t1',
    );
  });

  for (const [fault, message] of [
    ['.faults[1:3] |= reverse', 'incomplete fault roster'],
    ['del(.faults[0])', 'incomplete fault roster'],
    ['.faults[0].name = .faults[1].name', 'incomplete fault roster'],
    ['.faults[0].exit = 0', 'incomplete recorded observation'],
    ['.faults[0].failedTests = []', 'incomplete recorded observation'],
    ['.faults[0].sourceSha256After = {}', 'incomplete recorded observation'],
    ['del(.sourcePins["tools/tool-fleet/src/registry-policy.ts"])', 'incomplete source pins'],
  ] as const) {
    test(`rejects ${fault} in ${path}`, () => {
      const changed = Bun.spawnSync(['jq', fault], {
        stdin: packet,
        stdout: 'pipe',
        stderr: 'pipe',
      });
      expect(changed.exitCode, changed.stderr.toString()).toBe(0);
      const read = project(changed.stdout);
      expect(read.exitCode).not.toBe(0);
      expect(read.stderr.toString()).toContain(message);
    });
  }
}
