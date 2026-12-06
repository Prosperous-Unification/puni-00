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

test('native memory-backed scratch is private, executable and bounded', async () => {
  const home = await mkdtemp(join(tmpdir(), 'qualification-scratch-'));
  const scratch = join(home, 'scratch');
  const sentinel = join(scratch, 'sentinel');
  try {
    await mkdir(scratch, { mode: 0o700 });
    await writeFile(sentinel, 'outside the worker');
    const invoke = `
      import { privateWorkerCommand } from './tools/tool-remote-scripts/test/host-qualification';
      const check = \`import { statfsSync, existsSync } from 'node:fs';
        import { dirname } from 'node:path';
        import { verifyHostScratch, verifyMemoryScratch } from './tools/tool-remote-scripts/test/host-qualification';
        const [scratch, sentinel, fault] = process.argv.slice(1);
        verifyHostScratch(dirname(scratch));
        if (fault === 'host') verifyHostScratch(scratch);
        if (fault === 'qualifier') {
          const args = [process.execPath, './tools/tool-remote-scripts/test/host-qualification.ts',
            'a'.repeat(40), scratch, '1', 'storage'];
          process.exit(Bun.spawnSync(args, { stdout: 'inherit', stderr: 'inherit' }).exitCode ?? 1);
        }
        await verifyMemoryScratch(scratch);
        const fs = statfsSync(scratch);
        if (fs.type !== 0x01021994 || fs.bsize * fs.blocks !== 768 * 1024 * 1024 ||
            fs.files !== 65536 || existsSync(sentinel)) process.exit(9);
        const script = scratch + '/exec';
        await Bun.write(script, ['#!/bin/sh', 'exit 42', ''].join(String.fromCharCode(10)));
        const { chmod } = await import('node:fs/promises');
        await chmod(script, 0o700);
        if (Bun.spawnSync([script]).exitCode !== 42) process.exit(10);
        if (fault === 'space') {
          const fill = Bun.spawnSync(['/usr/bin/fallocate', '-l', '769M', scratch + '/fill'], {
            env: { LC_ALL: 'C' }, stderr: 'pipe',
          });
          if (fill.exitCode === 0 || !fill.stderr.toString().includes('No space left on device'))
            process.exit(11);
          console.error('scratch space exhausted');
          process.exit(fill.exitCode);
        }
        console.log('private scratch verified');\`;
      const [scratch, sentinel, fault] = process.argv.slice(1);
      const argv = privateWorkerCommand(process.execPath, ['--eval', check, scratch, sentinel, fault],
        fault === 'missing' ? '' : scratch);
      const adjusted = fault === 'size' ? argv.map((arg) =>
        arg.replace('size=805306368', 'size=134217728')) : argv;
      const child = Bun.spawnSync(adjusted, { stdout: 'inherit', stderr: 'inherit' });
      process.exit(child.exitCode ?? 1);
    `;
    const run = (fault: string) =>
      Bun.spawnSync([process.execPath, '--eval', invoke, scratch, sentinel, fault], {
        cwd: join(import.meta.dir, '../../..'),
        env: { HOME: home, PATH: process.env['PATH'] },
        stdout: 'pipe',
        stderr: 'pipe',
      });
    const child = run('none');
    expect(child.stderr.toString()).toBe('');
    expect(child.exitCode).toBe(0);
    expect(child.stdout.toString().trim()).toBe('private scratch verified');
    for (const fault of ['missing', 'size']) {
      const failed = run(fault);
      expect(failed.exitCode).not.toBe(0);
      expect(failed.stderr.toString()).toContain('Invalid memory-backed qualification scratch');
    }
    for (const fault of ['host', 'qualifier']) {
      const failed = run(fault);
      expect(failed.exitCode).not.toBe(0);
      expect(failed.stderr.toString()).toContain(
        'Qualification evidence requires host-backed scratch',
      );
    }
    const exhausted = run('space');
    expect(exhausted.exitCode).toBe(1);
    expect(exhausted.stderr.toString()).toContain('scratch space exhausted');
    expect(exhausted.stdout.length).toBe(0);
    expect(await readFile(sentinel, 'utf8')).toBe('outside the worker');
  } finally {
    await rm(home, { recursive: true, force: true });
  }
});
