import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { stripVTControlCharacters } from 'node:util';

import { expect, spyOn, test } from 'bun:test';

import {
  admittedGateRemoteScope,
  assertLeafSettlement,
  assertPrivateNamespaces,
  joinGateLanes,
  joinLanes,
  leaves,
  qualificationArguments,
  qualificationWorkerEnvironment,
  qualificationWorkerSignal,
  readLeafReceipt,
  readWorkerEvidence,
  verifyAdmittedOverlapLimits,
  verifyAdmittedRemoteLimits,
  verifyMemoryScratchScope,
  verifyWorkerProfiles,
} from '../../test/host-qualification';
import { storageFixtureTiming } from '../fixtures/storage-qualification-profile';

const head = 'a'.repeat(40);
const valid = [head, '/tmp/private-evidence', '2', 'source', 'storage'];
test('qualification owns a nonempty unique selection of existing isolated leaves under one exact Git head', () => {
  expect(qualificationArguments(valid)).toMatchObject({
    lanes: 2,
    leaves: ['source', 'storage'],
    medium: 'host',
  });
  for (const args of [
    [],
    ['main', ...valid.slice(1)],
    [head, '../scratch', ...valid.slice(2)],
    [head, '/tmp', '3', 'source'],
    valid.slice(0, 3),
    [...valid, 'source'],
    [...valid, 'rest'],
    [...valid, '--timeout=999999'],
  ])
    expect(() => qualificationArguments(args)).toThrow();
});

test('the gate selects the complete canonical isolated roster with no caller overrides', () => {
  expect(qualificationArguments(['--gate', head, '/tmp/private-evidence'])).toMatchObject({
    kind: 'gate',
    lanes: 3,
    medium: 'mixed',
    leaves: [
      'model',
      'source-restoration',
      'model-continuation',
      'storage',
      'source',
      'complete-activation',
      'participant-policy',
    ],
  });
  expect(() =>
    qualificationArguments(['--gate', head, '/tmp/private-evidence', 'storage']),
  ).toThrow();
  expect(() => qualificationArguments(['--gate', head, '/tmp/private-evidence', '4'])).toThrow();
});

test('only the admitted gate Source Restoration worker receives the measured profile', () => {
  const caller = { PATH: '/usr/bin:/bin' };
  for (const kind of ['gate', 'standalone'] as const)
    for (const leaf of leaves) {
      const env = qualificationWorkerEnvironment(kind, leaf, '/tmp/qualified-worker', caller);
      expect(env['PATH']).toBe(caller.PATH);
      expect(env['TMPDIR']).toBe('/tmp/qualified-worker');
      const selector = env['PUNI_SOURCE_RESTORATION_PROFILE'];
      if (kind === 'gate' && leaf === 'source-restoration')
        expect(selector).toBe('source-qualification-trial-v1');
      else expect(selector).toBeUndefined();
    }
  expect(caller).toEqual({ PATH: '/usr/bin:/bin' });
});

test('native worker admission checks the exact owned restoration profile', () => {
  const trial = { PUNI_SOURCE_RESTORATION_PROFILE: 'source-qualification-trial-v1' };
  expect(() => {
    verifyWorkerProfiles('gate', 'source-restoration', trial);
  }).not.toThrow();
  expect(() => {
    verifyWorkerProfiles('standalone', 'source-restoration', {});
  }).not.toThrow();
  for (const [kind, leaf, env] of [
    ['gate', 'source-restoration', {}],
    ['gate', 'source-restoration', { PUNI_SOURCE_RESTORATION_PROFILE: 'substituted' }],
    ['gate', 'source', trial],
    ['standalone', 'source-restoration', trial],
  ] as const)
    expect(() => {
      verifyWorkerProfiles(kind, leaf, env);
    }).toThrow('Worker source restoration profile differs from qualification');
});

test('Storage fixture timing extends only its two-environment success cases', () => {
  const ordinary = { operationMs: 180_000, testMs: 180_000 } as const;
  const trial = 'storage-qualification-trial-v1';
  expect(storageFixtureTiming(undefined, 1)).toEqual(ordinary);
  expect(storageFixtureTiming(undefined, 2)).toEqual(ordinary);
  expect(storageFixtureTiming(trial, 1)).toEqual(ordinary);
  expect(storageFixtureTiming(trial, 2)).toEqual({ operationMs: 420_000, testMs: 450_000 });
  for (const invalid of ['', 'substituted', trial + ' ']) {
    expect(() => storageFixtureTiming(invalid, 2)).toThrow('Unknown Storage test profile');
  }
});

test('only admitted Storage receives its measured fixture timing', () => {
  const caller = { PATH: '/usr/bin:/bin' };
  const profile = { PUNI_STORAGE_TEST_PROFILE: 'storage-qualification-trial-v1' };
  for (const kind of ['gate', 'standalone'] as const) {
    for (const leaf of leaves) {
      const environment = qualificationWorkerEnvironment(
        kind,
        leaf,
        '/tmp/qualified-worker',
        caller,
      );
      expect(environment['PUNI_STORAGE_TEST_PROFILE']).toBe(
        kind === 'gate' && leaf === 'storage' ? profile.PUNI_STORAGE_TEST_PROFILE : undefined,
      );
    }
  }
  expect(() => {
    verifyWorkerProfiles('gate', 'storage', profile);
  }).not.toThrow();
  for (const [kind, leaf, env] of [
    ['gate', 'storage', {}],
    ['gate', 'storage', { PUNI_STORAGE_TEST_PROFILE: 'substituted' }],
    ['gate', 'source', profile],
    ['standalone', 'storage', profile],
  ] as const) {
    expect(() => {
      verifyWorkerProfiles(kind, leaf, env);
    }).toThrow('Worker Storage test profile differs from qualification');
  }
});

test('qualification rejects inherited Storage timing before checkout or scope admission', () => {
  const env: NodeJS.ProcessEnv = { ...process.env, FORCE_COLOR: '1' };
  delete env['NO_COLOR'];
  delete env['PUNI_SOURCE_RESTORATION_PROFILE'];
  for (const args of [valid, ['--gate', head, '/tmp/private-evidence']]) {
    for (const profile of ['', 'trial', 'storage-qualification-trial-v1']) {
      const child = Bun.spawnSync(
        [process.execPath, join(import.meta.dir, '../../test/host-qualification.ts'), ...args],
        { env: { ...env, PUNI_STORAGE_TEST_PROFILE: profile }, stderr: 'pipe' },
      );
      expect(child.exitCode).not.toBe(0);
      expect(stripVTControlCharacters(child.stderr.toString())).toMatch(
        /^error: Qualification rejects a caller-supplied Storage test profile$/m,
      );
    }
  }
});

test('admitted gate workers use the parent lifetime and standalone workers keep a local deadline', () => {
  const parent = new AbortController();
  const deadline = new DOMException('Standalone work expired', 'TimeoutError');
  const limits: number[] = [];
  const expired = (limitMs: number) => {
    limits.push(limitMs);
    return AbortSignal.abort(deadline);
  };
  const gate = qualificationWorkerSignal('gate', parent.signal, expired);
  expect(gate.aborted).toBe(false);
  expect(limits).toEqual([]);
  const standalone = qualificationWorkerSignal('standalone', parent.signal, expired);
  expect(standalone.reason).toBe(deadline);
  expect(limits).toEqual([4_500_000]);
  const standaloneBeforeExpiry = qualificationWorkerSignal(
    'standalone',
    parent.signal,
    () => new AbortController().signal,
  );
  const interrupted = new Error('Parent cancelled');
  parent.abort(interrupted);
  expect(gate.reason).toBe(interrupted);
  expect(standaloneBeforeExpiry.reason).toBe(interrupted);
});

test('the gate accepts only the exact Remote child of its overlap group', () => {
  const id = '08d1f1fc-998f-480b-a36b-6e9f9fe5fb8b';
  const scope = `/sys/fs/cgroup/user.slice/dash-job-${id}.scope`;
  const env = {
    DASH_JOB_ID: id,
    DASH_JOB_TYPE: 'gate',
    DASH_JOB_REMOTE_SCOPE: `${scope}/overlap/remote`,
  };
  expect(admittedGateRemoteScope(`${scope}/payload`, env)).toBe(env.DASH_JOB_REMOTE_SCOPE);
  expect(() =>
    admittedGateRemoteScope(`${scope}/payload`, {
      ...env,
      DASH_JOB_REMOTE_SCOPE: `${scope}/remote`,
    }),
  ).toThrow();
  expect(() => admittedGateRemoteScope(`${scope}/other`, env)).toThrow();
  expect(() =>
    admittedGateRemoteScope(`${scope}/payload`, { ...env, DASH_JOB_ID: 'another' }),
  ).toThrow();
  expect(() =>
    admittedGateRemoteScope(`${scope}/payload`, { ...env, DASH_JOB_TYPE: 'test-queued' }),
  ).toThrow();
});

test('a changed finite worker limit differs from the admitted limits', async () => {
  const scope = await mkdtemp(join(tmpdir(), 'gate-remote-limits-'));
  const caps = {
    'cpu.max': '400000 100000',
    'memory.max': '6442450944',
    'memory.swap.max': '0',
    'pids.max': '2048',
  };
  try {
    for (const [file, value] of Object.entries(caps)) await writeFile(join(scope, file), value);
    expect(() => {
      verifyAdmittedRemoteLimits(scope, JSON.stringify(caps));
    }).not.toThrow();
    await writeFile(join(scope, 'cpu.max'), '200000 100000');
    expect(() => {
      verifyAdmittedRemoteLimits(scope, JSON.stringify(caps));
    }).toThrow('differ from admission');
  } finally {
    await rm(scope, { recursive: true, force: true });
  }
});

test('overlap caps prove both the aggregate and the WBS child before execution', async () => {
  const overlap = await mkdtemp(join(tmpdir(), 'gate-overlap-limits-'));
  const wbs = join(overlap, 'wbs');
  const aggregate = {
    'cpu.max': '550000 100000',
    'memory.max': '9126805504',
    'memory.swap.max': '0',
    'pids.max': '4096',
  };
  const ordinary = {
    'cpu.max': '200000 100000',
    'memory.max': '5368709120',
    'memory.swap.max': '0',
    'pids.max': '2048',
  };
  const declared = JSON.stringify({ overlap: aggregate, wbs: ordinary });
  try {
    await mkdir(wbs);
    for (const [group, limits] of [
      [overlap, aggregate],
      [wbs, ordinary],
    ] as const)
      for (const [file, value] of Object.entries(limits)) await writeFile(join(group, file), value);
    expect(() => {
      verifyAdmittedOverlapLimits(overlap, declared);
    }).not.toThrow();
    expect(() => {
      verifyAdmittedOverlapLimits(overlap, undefined);
    }).toThrow('Missing admitted Dash overlap limits');
    await writeFile(join(overlap, 'memory.max'), '9663676416');
    expect(() => {
      verifyAdmittedOverlapLimits(overlap, declared);
    }).toThrow('Dash overlap limits differ from admission');
    await writeFile(join(overlap, 'memory.max'), aggregate['memory.max']);
    await writeFile(join(wbs, 'cpu.max'), '300000 100000');
    expect(() => {
      verifyAdmittedOverlapLimits(overlap, declared);
    }).toThrow('Dash WBS limits differ from admission');
  } finally {
    await rm(overlap, { recursive: true, force: true });
  }
});

test('memory-backed scratch is explicit and restricted to the model leaves', () => {
  expect(qualificationArguments([...valid.slice(0, 4), '--scratch=tmpfs'])).toMatchObject({
    medium: 'tmpfs',
    leaves: ['source'],
  });
  for (const name of ['storage', 'complete-activation', 'rest']) {
    expect(() =>
      qualificationArguments([head, '/tmp/private-evidence', '1', name, '--scratch=tmpfs']),
    ).toThrow();
  }
  expect(() =>
    qualificationArguments([...valid.slice(0, 4), '--scratch=tmpfs', '--scratch=tmpfs']),
  ).toThrow();
});

test('worker scratch evidence rejects relabelled or mismatched filesystems', () => {
  const worker = 'net:[1234]\nmnt:[4321]\n';
  const ext4 = 0xef53;
  const tmpfs = 0x01021994;
  const evidence = (medium: string, filesystem: number) =>
    `${worker}${medium}\n${String(filesystem)}\n`;
  expect(readWorkerEvidence(evidence('host', ext4), 'host').scratch).toEqual({
    medium: 'host',
    filesystem: ext4,
  });
  expect(readWorkerEvidence(evidence('tmpfs', tmpfs), 'tmpfs').scratch).toEqual({
    medium: 'tmpfs',
    filesystem: tmpfs,
  });
  expect(() => readWorkerEvidence(evidence('tmpfs', tmpfs), 'host')).toThrow();
  expect(() => readWorkerEvidence(evidence('tmpfs', ext4), 'host')).toThrow();
  expect(() => readWorkerEvidence(evidence('host', tmpfs), 'host')).toThrow();
  expect(() => readWorkerEvidence(evidence('tmpfs', ext4), 'tmpfs')).toThrow();
  expect(() => readWorkerEvidence(`${worker}tmpfs\n`, 'tmpfs')).toThrow();
});

test('memory-backed scratch requires reserved room and no swap in its actual scope', async () => {
  const scope = await mkdtemp(join(tmpdir(), 'qualification-memory-'));
  try {
    const memory = join(scope, 'memory.max');
    const swap = join(scope, 'memory.swap.max');
    const peak = join(scope, 'memory.swap.peak');
    await writeFile(memory, String(1536 * 1024 * 1024));
    await writeFile(swap, '0');
    await writeFile(peak, '0');
    expect(() => {
      verifyMemoryScratchScope(scope, 1);
    }).not.toThrow();
    expect(() => {
      verifyMemoryScratchScope(scope, 2);
    }).toThrow('capacity');
    await writeFile(memory, String(2 * 1024 * 1024 * 1024));
    expect(() => {
      verifyMemoryScratchScope(scope, 2);
    }).not.toThrow();
    await writeFile(swap, '4096');
    expect(() => {
      verifyMemoryScratchScope(scope, 2);
    }).toThrow('disabled swap');
    await writeFile(swap, '0');
    await writeFile(peak, '4096');
    expect(() => {
      verifyMemoryScratchScope(scope, 2);
    }).toThrow('disabled swap');
    await rm(peak);
    expect(() => {
      verifyMemoryScratchScope(scope, 2);
    }).toThrow('ENOENT');
  } finally {
    await rm(scope, { recursive: true, force: true });
  }
});

test('worker failures retain the child exit and distinguish surviving cgroup members', async () => {
  const scope = await mkdtemp(join(tmpdir(), 'qualification-exit-'));
  const events = join(scope, 'cgroup.events');
  const report = spyOn(console, 'error').mockImplementation(() => undefined);
  try {
    await writeFile(events, 'populated 0\n');
    const exited = Bun.spawn([process.execPath, '-e', 'process.exit(23)']);
    const status = await exited.exited;
    expect(() => {
      assertLeafSettlement('storage', status, exited.signalCode, scope);
    }).toThrow('Remote leaf storage process failed (exit=23, signal=none)');
    expect(() => {
      assertLeafSettlement('storage', 143, 'SIGTERM', scope);
    }).toThrow('Remote leaf storage process failed (exit=143, signal=SIGTERM)');
    expect(() => {
      assertLeafSettlement('storage', 0, null, scope);
    }).not.toThrow();
    await writeFile(events, 'populated 1\n');
    expect(() => {
      assertLeafSettlement('storage', 0, null, scope);
    }).toThrow('Remote leaf storage cgroup remained populated after successful process exit');
    await rm(events);
    expect(() => {
      assertLeafSettlement('storage', 0, null, scope);
    }).toThrow('ENOENT');
    expect(report).toHaveBeenCalledTimes(4);
    expect(report).toHaveBeenNthCalledWith(
      1,
      'Remote qualification terminal check failed:',
      new Error('Remote leaf storage process failed (exit=23, signal=none)'),
    );
    expect(report).toHaveBeenNthCalledWith(
      3,
      'Remote qualification terminal check failed:',
      new Error('Remote leaf storage cgroup remained populated after successful process exit'),
    );
  } finally {
    report.mockRestore();
    await rm(scope, { recursive: true, force: true });
  }
});

test('only the terminal genuine leaf receipt shape can join a successful process and empty cgroup', () => {
  const receipt = {
    head,
    leaf: 'source' as const,
    fresh: true,
    tests: 7,
    files: 7,
    elapsedMs: 1,
    exitCode: 0,
  };
  const text = (record: unknown) => 'child output\n' + JSON.stringify(record) + '\n';
  expect(readLeafReceipt(text(receipt), head, 'source')).toEqual(receipt);
  for (const delta of [
    { head: 'b'.repeat(40) },
    { leaf: 'model' },
    { fresh: false },
    { tests: 0 },
    { files: 0 },
    { tests: 1.5 },
    { elapsedMs: -1 },
    { exitCode: 1 },
    { invented: true },
  ])
    expect(() => readLeafReceipt(text({ ...receipt, ...delta }), head, 'source')).toThrow();
  for (const bad of ['', text(receipt) + 'afterwards\n', JSON.stringify(receipt)])
    expect(() => readLeafReceipt(bad, head, 'source')).toThrow();
});

test('qualification refuses an occupied rootless Docker endpoint path before opening it', async () => {
  const scratch = await mkdtemp(join(tmpdir(), 'qualifier-docker-'));
  const socket = join(scratch, 'docker.sock');
  try {
    await writeFile(socket, 'occupied');
    const child = Bun.spawnSync(
      [
        process.execPath,
        '--eval',
        "import {assertNoDockerAccess} from './tools/tool-remote-scripts/test/host-qualification'; await assertNoDockerAccess()",
      ],
      {
        cwd: join(import.meta.dir, '../../../..'),
        env: { HOME: scratch, XDG_RUNTIME_DIR: scratch, PATH: process.env['PATH'] },
        stderr: 'pipe',
      },
    );
    expect(child.exitCode).not.toBe(0);
    expect(child.stderr.toString()).toContain('Container service path present: ' + socket);
  } finally {
    await rm(scratch, { recursive: true, force: true });
  }
});

test('a failed lane stops further leaf admission and waits for live sibling settlement', async () => {
  const controller = new AbortController();
  const joined: string[] = [];
  const admissions: string[] = [];
  let failure: unknown;
  try {
    await joinLanes(['source', 'storage', 'model'], 2, controller, async (leaf) => {
      admissions.push(leaf);
      if (leaf === 'source') {
        await Bun.sleep(5);
        throw new Error('source fault');
      }
      await new Promise<void>((resolve) => {
        controller.signal.addEventListener(
          'abort',
          () => {
            resolve();
          },
          { once: true },
        );
      });
      await Bun.sleep(10);
      joined.push(leaf);
    });
  } catch (cause) {
    failure = cause;
  }
  expect(admissions).toEqual(['source', 'storage']);
  expect(joined).toEqual(['storage']);
  expect(failure).toBeInstanceOf(AggregateError);
  expect(controller.signal.reason).toEqual(new Error('source fault'));
});

test('the gate stops admission and drains both siblings after one of three workers fails', async () => {
  const { lanes } = qualificationArguments(['--gate', head, '/tmp/private-evidence']);
  const gate = new AbortController();
  const source = Promise.withResolvers<undefined>();
  const model = Promise.withResolvers<undefined>();
  const continuation = Promise.withResolvers<undefined>();
  const cancelled = Promise.withResolvers<undefined>();
  gate.signal.addEventListener(
    'abort',
    () => {
      cancelled.resolve(undefined);
    },
    { once: true },
  );
  const calls: string[] = [];
  let settled = false;
  const running = joinGateLanes(
    lanes,
    gate,
    new ReadableStream({
      start(controller) {
        controller.close();
      },
    }),
    { wbs: '/not-used', workers: '/not-used' },
    (leaf) => {
      calls.push(leaf);
      if (leaf === 'model') return model.promise;
      if (leaf === 'model-continuation') return continuation.promise;
      return source.promise;
    },
  ).then(
    () => 'unexpected success',
    (cause: unknown) => {
      settled = true;
      return String(cause);
    },
  );
  try {
    expect(calls).toEqual(['model', 'source-restoration', 'model-continuation']);
    source.reject(new Error('restoration failed'));
    await cancelled.promise;
    model.resolve(undefined);
    await Bun.sleep(0);
    expect(settled).toBe(false);
    expect(calls).toHaveLength(3);
    continuation.resolve(undefined);
    expect(await running).toContain('Remote qualification lane failed');
    expect(calls).toHaveLength(3);
  } finally {
    source.resolve(undefined);
    model.resolve(undefined);
    continuation.resolve(undefined);
    await running;
  }
});

test('overlapping receipts require distinct kernel namespace identities', () => {
  const first = {
    namespace: 'net:[123]',
    mountNamespace: 'mnt:[321]',
    startedAfterMs: 10,
    wallMs: 15,
  };
  expect(() => {
    assertPrivateNamespaces([first, { ...first, startedAfterMs: 24 }]);
  }).toThrow('one network or mount namespace');
  expect(() => {
    assertPrivateNamespaces([first, { ...first, startedAfterMs: 25 }]);
  }).not.toThrow();
  expect(() => {
    assertPrivateNamespaces([
      first,
      { ...first, namespace: 'net:[456]', mountNamespace: 'mnt:[654]' },
    ]);
  }).not.toThrow();
});

test('qualification rejects inherited restoration profiles before checkout or scope admission', () => {
  const env: NodeJS.ProcessEnv = { ...process.env, FORCE_COLOR: '1' };
  delete env['NO_COLOR'];
  for (const args of [valid, ['--gate', head, '/tmp/private-evidence']])
    for (const profile of ['', 'trial', 'source-qualification-trial-v1']) {
      const child = Bun.spawnSync(
        [process.execPath, join(import.meta.dir, '../../test/host-qualification.ts'), ...args],
        { env: { ...env, PUNI_SOURCE_RESTORATION_PROFILE: profile }, stderr: 'pipe' },
      );
      expect(child.exitCode).not.toBe(0);
      // Proof: the hosted Remote rest job failed this exact diagnostic with forced Bun colors.
      expect(stripVTControlCharacters(child.stderr.toString())).toMatch(
        /^error: Qualification rejects a caller-supplied source restoration profile$/m,
      );
    }
});

test('Storage runs only after six Remote workers settle and WBS releases it, in either order', async () => {
  const root = await mkdtemp(join(tmpdir(), 'remote-storage-barrier-'));
  try {
    const wbs = join(root, 'wbs');
    const workers = join(root, 'workers');
    await mkdir(wbs);
    await mkdir(workers);
    await writeFile(join(wbs, 'cgroup.events'), 'populated 0\n');
    await writeFile(join(workers, 'cgroup.events'), 'populated 0\n');
    for (const wbsFirst of [true, false]) {
      const calls: string[] = [];
      const release = Promise.withResolvers<ReadableStreamDefaultController<Uint8Array>>();
      const waiting = Promise.withResolvers<undefined>();
      const input = new ReadableStream<Uint8Array>(
        {
          start(controller) {
            release.resolve(controller);
          },
          pull() {
            waiting.resolve(undefined);
          },
        },
        { highWaterMark: 0 },
      );
      const dispatched = Promise.withResolvers<undefined>();
      const settle = Promise.withResolvers<undefined>();
      const running = joinGateLanes(2, new AbortController(), input, { wbs, workers }, (leaf) => {
        calls.push(leaf);
        if (calls.length === 6) {
          dispatched.resolve(undefined);
          return settle.promise;
        }
        return Promise.resolve();
      });
      await dispatched.promise;
      if (!wbsFirst) {
        settle.resolve(undefined);
        await waiting.promise;
      }
      expect(calls).toHaveLength(6);
      expect(calls).not.toContain('storage');
      const writer = await release.promise;
      writer.enqueue(Uint8Array.of(1));
      writer.close();
      if (wbsFirst) {
        await Bun.sleep(0);
        expect(calls).not.toContain('storage');
        settle.resolve(undefined);
      }
      await running;
      expect(calls).toHaveLength(7);
      expect(calls.at(-1)).toBe('storage');
    }
  } finally {
    await rm(root, { recursive: true });
  }
});

test('invalid WBS release, a live peer or cancellation suppresses Storage', async () => {
  const root = await mkdtemp(join(tmpdir(), 'remote-storage-refusal-'));
  try {
    const wbs = join(root, 'wbs');
    const workers = join(root, 'workers');
    await mkdir(wbs);
    await mkdir(workers);
    for (const [bytes, active, expected] of [
      [[], undefined, 'WBS completion'],
      [[2], undefined, 'WBS completion'],
      [[1, 1], undefined, 'WBS completion'],
      [[1], wbs, 'gate peer'],
      [[1], workers, 'gate peer'],
    ] as const) {
      await writeFile(join(wbs, 'cgroup.events'), `populated ${String(active === wbs ? 1 : 0)}\n`);
      await writeFile(
        join(workers, 'cgroup.events'),
        `populated ${String(active === workers ? 1 : 0)}\n`,
      );
      const calls: string[] = [];
      const input = new ReadableStream<Uint8Array>({
        start(controller) {
          if (bytes.length) controller.enqueue(Uint8Array.from(bytes));
          controller.close();
        },
      });
      const failure = await joinGateLanes(
        2,
        new AbortController(),
        input,
        { wbs, workers },
        (leaf) => {
          calls.push(leaf);
          return Promise.resolve();
        },
      ).then(
        () => 'unexpected success',
        (cause: unknown) => String(cause),
      );
      expect(failure).toContain(expected);
      expect(calls).toHaveLength(6);
      expect(calls).not.toContain('storage');
    }
    const gate = new AbortController();
    const requested = Promise.withResolvers<undefined>();
    const input = new ReadableStream<Uint8Array>(
      {
        pull() {
          requested.resolve(undefined);
        },
      },
      { highWaterMark: 0 },
    );
    const calls: string[] = [];
    const running = joinGateLanes(2, gate, input, { wbs, workers }, (leaf) => {
      calls.push(leaf);
      return Promise.resolve();
    }).then(
      () => 'unexpected success',
      (cause: unknown) => String(cause),
    );
    await requested.promise;
    gate.abort(new Error('gate cancelled'));
    expect(await running).toContain('gate cancelled');
    expect(calls).not.toContain('storage');
  } finally {
    await rm(root, { recursive: true });
  }
});
