import { expect, test } from 'bun:test';

test('Remote gate command refuses a present Caddy binary override before starting workers', () => {
  const head = 'a'.repeat(40);
  const script = new URL('../../test/gate-remote.ts', import.meta.url).pathname;
  const child = Bun.spawnSync([process.execPath, script, head], {
    env: {
      ...process.env,
      DASH_JOB_REMOTE_HEAD: head,
      DASH_JOB_ID: 'gate-job',
      DASH_JOB_REMOTE_SCOPE: '/admitted',
      TMPDIR: '/unreachable',
      MCP_CADDY_BINARY: '/bin/true',
    },
    stdout: 'pipe',
    stderr: 'pipe',
  });
  expect(child.exitCode).toBe(1);
  expect(child.stderr.toString()).toMatch(
    /^error: Remote gate requires the pinned Caddy container$/m,
  );
  expect(child.stdout.toString()).toBe('');
});
