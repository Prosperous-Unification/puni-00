import { mkdir, mkdtemp, readFile, rm, symlink, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { expect, test } from 'bun:test';

test('native worker masks a disposable Docker config and refuses its symlink replacement', async () => {
  const scratch = await mkdtemp(join(tmpdir(), 'qualification-mount-'));
  const configuration = join(scratch, '.docker');
  try {
    await mkdir(configuration);
    const sentinel = join(configuration, 'config.json');
    await writeFile(sentinel, 'host sentinel');
    const probe = `
      import { existsSync, readFileSync, statfsSync } from 'node:fs';
      import { verifyMountMasks } from './tools/tool-remote-scripts/test/host-qualification';
      await verifyMountMasks();
      const status = readFileSync('/proc/self/status', 'utf8');
      if (
        existsSync(process.argv[1]) ||
        statfsSync('/run').type !== 0x01021994 ||
        !/^NoNewPrivs:\\s+1$/m.test(status)
      ) process.exit(9);
      console.log('masked');
    `;
    const bootstrap = `
      import { privateWorkerCommand } from './tools/tool-remote-scripts/test/host-qualification';
      const child = Bun.spawnSync(
        privateWorkerCommand(process.execPath, ['--eval', process.argv[1], process.argv[2]]),
        { stdout: 'inherit', stderr: 'inherit' },
      );
      process.exit(child.exitCode ?? 1);
    `;
    const invoke = () =>
      Bun.spawnSync([process.execPath, '--eval', bootstrap, probe, sentinel], {
        cwd: join(import.meta.dir, '../../..'),
        env: { HOME: scratch, PATH: process.env['PATH'] },
        stdout: 'pipe',
        stderr: 'pipe',
      });
    const child = invoke();
    expect(child.stderr.toString()).toBe('');
    expect(child.exitCode).toBe(0);
    expect(child.stdout.toString().trim()).toBe('masked');
    expect(await readFile(sentinel, 'utf8')).toBe('host sentinel');
    await rm(configuration, { recursive: true });
    await symlink(scratch, configuration);
    const refused = invoke();
    expect(refused.exitCode).not.toBe(0);
    expect(refused.stdout.length).toBe(0);
  } finally {
    await rm(scratch, { recursive: true, force: true });
  }
});
