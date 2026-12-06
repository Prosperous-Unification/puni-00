import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { expect, test } from 'bun:test';

import {
  assertPrivateNamespaces,
  joinLanes,
  qualificationArguments,
  readLeafReceipt,
  readWorkerEvidence,
  verifyMemoryScratchScope,
} from '../../test/host-qualification';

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
  const child = Bun.spawnSync(
    [process.execPath, join(import.meta.dir, '../../test/host-qualification.ts'), ...valid],
    { env: { ...process.env, PUNI_SOURCE_RESTORATION_PROFILE: 'trial' }, stderr: 'pipe' },
  );
  expect(child.exitCode).not.toBe(0);
  expect(child.stderr.toString()).toContain(
    'Qualification requires the default source restoration profile',
  );
});
