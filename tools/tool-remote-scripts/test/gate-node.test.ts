import { resolve } from 'node:path';

import { expect, test } from 'bun:test';

const steps = resolve(import.meta.dir, '../../../bin/h2puni-gate-steps.sh');

test('the retired Remote gate refuses before looking up tools or installing dependencies', () => {
  const run = Bun.spawnSync(['/bin/bash', steps], {
    env: {
      PATH: '/unavailable',
      DASH_JOB_REMOTE_SCOPE: '/fixture',
      DASH_JOB_OVERLAP_LIMITS: 'fixture',
    },
    stdout: 'pipe',
    stderr: 'pipe',
  });

  expect(run.exitCode).toBe(64);
  expect(run.stderr.toString()).toContain('full Remote qualification is retired');
});
