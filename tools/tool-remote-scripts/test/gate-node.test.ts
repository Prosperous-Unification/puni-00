import { mkdir, mkdtemp, rm, symlink, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';

import { expect, test } from 'bun:test';

const steps = resolve(import.meta.dir, '../../../bin/h2puni-gate-steps.sh');

test('the qualified Remote gate checks Node identity and version before frozen install', async () => {
  const jq = Bun.which('jq');
  const readlink = Bun.which('readlink');
  const timeout = Bun.which('timeout');
  if (!jq || !readlink || !timeout)
    throw new Error('Expected jq, readlink and timeout for the gate preflight');
  const scratch = await mkdtemp(join(tmpdir(), 'gate-node-'));
  try {
    for (const fault of [
      'none',
      'wrong-version',
      'failed-probe',
      'wrapper',
      'shim',
      'symlink',
      'missing',
      'missing-lock',
      'unreadable-lock',
    ]) {
      const root = join(scratch, fault);
      const bin = join(root, 'bin');
      const installed = join(root, '.node-24.20.0/bin');
      const node = join(installed, 'node');
      const lock = join(root, 'infra/versions/toolchain.json');
      const calls = join(root, 'calls');
      await mkdir(bin, { recursive: true });
      await mkdir(installed, { recursive: true });
      await mkdir(join(root, 'infra/versions'), { recursive: true });
      await symlink(jq, join(bin, 'jq'));
      await symlink(readlink, join(bin, 'readlink'));
      await symlink(timeout, join(bin, 'timeout'));
      if (fault !== 'missing-lock')
        await writeFile(lock, '{"binaries":{"gateNode":{"version":"24.20.0"}}}', {
          mode: fault === 'unreadable-lock' ? 0 : 0o600,
        });
      const runtime = ['symlink', 'wrapper'].includes(fault) ? join(bin, 'node-actual') : node;
      if (fault !== 'missing') {
        const version = fault === 'wrong-version' ? 'v24.18.1' : 'v24.20.0';
        const status = fault === 'failed-probe' ? 23 : 0;
        await writeFile(
          runtime,
          '#!/bin/bash\nif [[ $1 == -p ]]; then printf "%s\\n" "$0"; fi\nprintf "%s\\n" ' +
            version +
            '\nexit ' +
            String(status) +
            '\n',
          { mode: 0o700 },
        );
        if (fault === 'symlink') await symlink(runtime, node);
      }
      if (fault === 'shim' || fault === 'wrapper')
        await writeFile(
          fault === 'shim' ? join(bin, 'node') : node,
          '#!/bin/bash\nexec "$NODE_FIXTURE" "$@"\n',
          { mode: 0o700 },
        );
      await writeFile(
        join(bin, 'bun'),
        '#!/bin/bash\nprintf "%s\\n" "$*" >"$INSTALL_FIXTURE"\nexit 87\n',
        { mode: 0o700 },
      );

      const run = Bun.spawnSync(['/bin/bash', steps, root, 'HEAD'], {
        env: {
          HOME: root,
          PATH: bin + ':' + installed,
          DASH_JOB_REMOTE_SCOPE: '/fixture',
          DASH_JOB_OVERLAP_LIMITS: 'fixture',
          NODE_FIXTURE: runtime,
          INSTALL_FIXTURE: calls,
        },
      });
      if (fault === 'none') {
        expect(run.exitCode).toBe(87);
        expect(await Bun.file(calls).text()).toBe('install --frozen-lockfile\n');
      } else {
        expect(run.exitCode, fault).toBe(78);
        expect(run.stderr.toString(), fault).toContain(
          fault.endsWith('-lock')
            ? 'the qualified gate requires the locked Node version'
            : 'qualified Remote requires Node v24.20.0',
        );
        expect(await Bun.file(calls).exists(), fault).toBe(false);
      }
    }
  } finally {
    await rm(scratch, { recursive: true, force: true });
  }
});
