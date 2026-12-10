import { expect, test } from 'bun:test';

import { type JobRunDependencies, runHostJob } from './job-run';

test('Dash refuses retired Remote qualification before reading any host dependency', async () => {
  const dependencies = new Proxy({} as JobRunDependencies, {
    get() {
      throw new Error('the retired request reached host dependencies');
    },
  });
  await expect(
    runHostJob(
      {
        config: '/unused-host-pool.json',
        type: 'gate',
        label: 'retired qualification fixture',
        waitSeconds: 0,
        pollSeconds: 1,
        remoteQualification: true,
        argv: ['bin/h2puni-gate-payload.sh', '1'.repeat(40)],
      },
      dependencies,
    ),
  ).rejects.toMatchObject({
    exitCode: 64,
    message: expect.stringContaining('qualification is retired'),
  });
});
