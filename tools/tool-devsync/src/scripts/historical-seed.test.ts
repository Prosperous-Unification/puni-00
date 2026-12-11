import { join } from 'node:path';

import { expect, test } from 'bun:test';

test('exports all 302 dated executable candidates with the original classifications', () => {
  const entry = join(import.meta.dir, 'historical-seed.ts');
  const result = Bun.spawnSync([process.execPath, entry]);
  expect(result.exitCode, result.stderr.toString()).toBe(0);
  const { sourceCommit, entries } = JSON.parse(result.stdout.toString()) as {
    sourceCommit: string;
    entries: { path: string; classification: string }[];
  };
  expect(sourceCommit).toBe('d49fdad843aeb3e0de8fd20662793690fc4ec42a');
  expect(entries).toHaveLength(302);
  expect(new Set(entries.map(({ path }) => path)).size).toBe(302);
  const counts: Record<string, number> = {};
  for (const { classification } of entries)
    counts[classification] = (counts[classification] ?? 0) + 1;
  expect(counts).toEqual({
    runtime: 256,
    configuration: 7,
    browser: 14,
    verification: 22,
    historical: 3,
  });
  expect(entries[0]).toEqual({
    path: 'apps/twilight-structure/twilight-burokrat/cli/src/architecture-level.ts',
    classification: 'runtime',
  });
});
