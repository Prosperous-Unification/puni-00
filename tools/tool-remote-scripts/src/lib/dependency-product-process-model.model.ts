import { rejects } from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { chmod, lstat, mkdir, readdir, readFile, rename, rm, writeFile } from 'node:fs/promises';
import { join } from 'node:path';

import { afterEach, expect, mock, test } from 'bun:test';

import { productProcessFixture } from '../fixtures/dependency-product-process';
import { productBytes } from '../fixtures/participant-process-bytes';
import { assertProductByteTransportFixture } from '../fixtures/product-byte-transport';
import { assertReadinessByteTransportFixture } from '../fixtures/product-readiness-byte-transport';
import { roots } from '../fixtures/source-startup';
import {
  consumePreparedDependencyActivation,
  prepareActivatedParticipantsUnderOwner,
  releasePreparedDependencyActivation,
} from './complete-dependency-exclusion';
import type { FinalizedParticipantRestorationContext } from './dependency-participant-preparation';
import { runDockerExec } from './docker-exec';
import { withDependencyOwner } from './edge-ownership';
import { readFields } from './managed-cohort';
import { GROUP_PROGRAM } from './mount-exec-program';

type ObserverOperation =
  | 'list owner intents'
  | 'read owner intents'
  | 'create peer directory'
  | 'write peer receipt'
  | 'verify peer executable'
  | 'stream Docker exec'
  | 'check peer settlement';

interface Audit {
  readonly nonce: string;
  readonly cleanup: boolean;
  readonly path: string;
  readonly tokens: string[];
  transportFailure: string | null;
  localReturn: { readonly pid: number; readonly alive: boolean; readonly tokens: number } | null;
}

async function captureLocalTransportReturn(audit: Audit, pidPath: string): Promise<void> {
  const pid = Number(await readFile(pidPath, 'utf8'));
  let alive = true;
  try {
    process.kill(pid, 0);
  } catch (cause) {
    if (!(cause instanceof Error) || !('code' in cause) || cause.code !== 'ESRCH') throw cause;
    alive = false;
  }
  audit.localReturn = { pid, alive, tokens: audit.tokens.length };
}

export function assertLocalTransportSettled(audit: Audit): void {
  const settlement = audit.localReturn;
  if (settlement === null) throw new Error('local byte transport settlement evidence absent');
  expect(Number.isSafeInteger(settlement.pid)).toBe(true);
  expect(settlement.alive).toBe(false);
  expect(settlement.tokens).toBe(audit.tokens.length);
  expect(() => process.kill(settlement.pid, 0)).toThrow('No such process');
}

export async function assertAuditContent(audit: Audit): Promise<void> {
  const receiptSha256 = createHash('sha256')
    .update(Buffer.from(audit.tokens.join('\0') + '\0'))
    .digest('hex');
  const expected = JSON.stringify({
    nonce: audit.nonce,
    session: { pid: '70001', ticks: '80001' },
    done: true,
    reaped: true,
    receiptSha256,
  });
  expect(JSON.parse(await readFile(audit.path, 'utf8'))).toEqual({
    responseSha256: createHash('sha256').update(expected).digest('hex'),
  });
}

type Role = 'backend' | 'gateway';
type Fault =
  | 'none'
  | 'host-map'
  | 'mount'
  | 'init-argv'
  | 'init-cwd'
  | 'init-object'
  | 'wrapper-object'
  | 'application-object'
  | 'wrapper-argv'
  | 'wrapper-cwd'
  | 'listener-owner'
  | 'missing-reap'
  | 'retained-group'
  | 'missing-done'
  | 'duplicate-done'
  | 'oversized-receipt'
  | 'private-stderr'
  | 'cleanup-failure';
export const current = {
  fault: 'none' as Fault,
  wrapper: false,
  execs: 0,
  readinessTransport: false,
};
// This isolated mock supplies independently constructed host proc bytes. Production uses the
// real bounded file reader; neither the observer API nor its context receives a proc override.
await mock.module('./product-host-proc', () => ({
  readProductHostProc: (path: string) => {
    return productBytes.read(path, current);
  },
}));

const { observeSelectedProductRole } = await import('./dependency-product-process');
const { observeProductParticipantReadiness } = await import('./dependency-participant-readiness');

function feed(consume: (token: string) => boolean, ...tokens: string[]): boolean {
  let acknowledged = false;
  for (const token of tokens) acknowledged = consume(token) || acknowledged;
  return acknowledged;
}

const processFrames = (role: Role, label: 'before' | 'after') =>
  productBytes.frames(role, label, current);

afterEach(async () => {
  for (const root of roots.splice(0)) await rm(root, { recursive: true, force: true });
  delete process.env['WBS_EDGE_STATE'];
  current.fault = 'none';
  current.wrapper = false;
  current.execs = 0;
  current.readinessTransport = false;
});

export async function withModelContext(
  inspect: (
    context: FinalizedParticipantRestorationContext,
    fixture: Awaited<ReturnType<typeof productProcessFixture>>,
    audits: readonly Audit[],
    observerDiagnostic: () => string,
  ) => Promise<void>,
  prepare?: (fixture: Awaited<ReturnType<typeof productProcessFixture>>) => void,
  startRoles: readonly Role[] = ['backend', 'gateway'],
): Promise<void> {
  const fixture = await productProcessFixture();
  prepare?.(fixture);
  const audits: Audit[] = [];
  let firstFailure: string | undefined;
  let entered = 0;
  process.env['WBS_EDGE_STATE'] = fixture.root;
  await withDependencyOwner(
    fixture.request.owner,
    async (owner) => {
      const prepared = await prepareActivatedParticipantsUnderOwner(
        owner,
        fixture.request,
        fixture.layouts,
        performance.now() + 300000,
        fixture.root,
        fixture.ports,
      );
      try {
        const context = await consumePreparedDependencyActivation(owner, prepared);
        for (const [role, rootPid] of [
          ['backend', 40001],
          ['gateway', 50001],
        ] as const) {
          if (!startRoles.includes(role)) continue;
          const container = role === 'backend' ? fixture.backend : fixture.gateway;
          Object.assign(container.State, {
            Running: true,
            Status: 'running',
            Pid: rootPid,
            StartedAt: '2026-10-24T08:00:00Z',
          });
          fixture.setTop(
            `PID PPID\n${String(rootPid)} 1\n${String(rootPid + 1)} ${String(rootPid)}\n${current.wrapper ? `${String(rootPid + 2)} ${String(rootPid + 1)}\n` : ''}`,
            container.Id,
          );
        }
        Object.assign(fixture.ports, {
          execDocker: async (
            args: readonly string[],
            nonce: string,
            receive: (token: string) => boolean,
            signal?: AbortSignal,
          ) => {
            current.execs++;
            const cleanup = args.includes(GROUP_PROGRAM);
            entered++;
            async function observe<T>(
              operation: ObserverOperation,
              work: () => Promise<T>,
            ): Promise<T> {
              try {
                return await work();
              } catch (cause) {
                // The CLI may put private stderr in an Error. Only fixed operation and reason labels leave this model.
                // Proof: classifying only the outer AggregateError lost the real peer's private stderr refusal.
                const failures: readonly unknown[] =
                  cause instanceof AggregateError ? cause.errors : [cause];
                const messages = failures.map((failure) =>
                  failure instanceof Error ? failure.message : '',
                );
                const reason = signal?.aborted
                  ? 'signal aborted'
                  : messages.some((message) =>
                        message.startsWith('exec metadata command reported stderr: '),
                      )
                    ? 'stderr received'
                    : messages.includes('exec receipt is incomplete')
                      ? 'incomplete receipt'
                      : 'operation failed';
                firstFailure ??= `${cleanup ? 'cleanup' : 'observe'}: ${operation}: ${reason}`;
                throw cause;
              }
            }
            const names = await observe('list owner intents', () => readdir(fixture.root));
            const intents = await observe('read owner intents', () =>
              Promise.all(
                names
                  .filter((name) => name.endsWith('-intent.json'))
                  .map(async (name) => ({
                    name,
                    bytes: await readFile(join(fixture.root, name), 'utf8'),
                  })),
              ),
            );
            const intent = intents.find(({ bytes }) => bytes.includes(nonce));
            if (intent === undefined) {
              firstFailure ??= `${cleanup ? 'cleanup' : 'observe'}: locate owner intent: missing`;
              throw new Error('actual exec owner intent missing');
            }
            const audit: Audit = {
              nonce,
              cleanup,
              path: join(fixture.root, intent.name.replace('-intent.json', '-readback.json')),
              tokens: [],
              transportFailure: null,
              localReturn: null,
            };
            audits.push(audit);
            const consume = (token: string) => {
              audit.tokens.push(token);
              return receive(token);
            };
            if (
              current.readinessTransport ||
              (!cleanup && current.fault === 'private-stderr') ||
              (cleanup && current.fault === 'cleanup-failure')
            ) {
              const directory = join(fixture.root, `local-byte-transport-${nonce}`);
              await observe('create peer directory', () => mkdir(directory));
              const pidPath = join(directory, 'pid');
              const role: Role = args.includes(fixture.backend.Id) ? 'backend' : 'gateway';
              const receiptPath = join(directory, 'receipt');
              await observe('write peer receipt', () =>
                Bun.write(
                  receiptPath,
                  [
                    'SESSION',
                    nonce,
                    '70001',
                    '70001',
                    '70001',
                    '80001',
                    ...(cleanup
                      ? []
                      : [...processFrames(role, 'before'), ...processFrames(role, 'after')]),
                    'DONE',
                    nonce,
                    '2',
                  ].join('\0') + '\0',
                ),
              );
              await observe(
                'verify peer executable',
                current.readinessTransport
                  ? assertReadinessByteTransportFixture
                  : assertProductByteTransportFixture,
              );
              try {
                await observe('stream Docker exec', () =>
                  runDockerExec(
                    current.readinessTransport
                      ? ['--', nonce, receiptPath, pidPath]
                      : ['--', nonce, receiptPath, pidPath, cleanup ? 'eof' : 'stderr'],
                    nonce,
                    consume,
                    signal,
                  ),
                );
              } catch (cause) {
                audit.transportFailure =
                  cause instanceof Error ? cause.message : 'non-error transport failure';
                throw cause;
              } finally {
                await observe('check peer settlement', () =>
                  captureLocalTransportReturn(audit, pidPath),
                );
              }
              if (current.readinessTransport) return;
              throw new Error('incomplete local byte transport accepted');
            }
            feed(consume, 'SESSION', nonce, '70001', '70001', '70001', '80001');
            let acknowledged: boolean;
            if (cleanup) {
              if (current.fault === 'retained-group')
                feed(consume, 'MEMBER', '/proc/70001/stat', 'S', '80001');
              acknowledged = feed(consume, 'DONE', nonce, '2');
            } else {
              const role: Role = args.includes(fixture.backend.Id) ? 'backend' : 'gateway';
              if (current.fault === 'oversized-receipt')
                feed(consume, 'PASS', 'before', 'X'.repeat(4 * 1024 * 1024 + 1));
              feed(consume, ...processFrames(role, 'before'), ...processFrames(role, 'after'));
              acknowledged =
                current.fault === 'missing-done' ? false : feed(consume, 'DONE', nonce, '2');
              if (current.fault === 'duplicate-done') feed(consume, 'DONE', nonce, '2');
            }
            if (acknowledged && (cleanup || current.fault !== 'missing-reap'))
              feed(consume, 'REAPED', nonce);
            return Promise.resolve();
          },
        });
        await inspect(
          context,
          fixture,
          audits,
          () =>
            firstFailure ??
            `no modeled Docker exec failure captured across ${String(entered)} calls`,
        );
      } finally {
        releasePreparedDependencyActivation(owner, prepared);
      }
    },
    fixture.root,
  );
}

test('modeled raw IO reaches both role successes, stable binding, and mount refusal', async () => {
  await withModelContext(async (context, fixture, audits) => {
    current.fault = 'host-map';
    await rejects(observeSelectedProductRole(context, 'backend'), {
      message: 'product process observation refused',
    });
    expect(current.execs).toBe(0);
    current.fault = 'none';
    const originalPath = fixture.backend.Path;
    fixture.backend.Path = '/foreign';
    await rejects(observeSelectedProductRole(context, 'backend'), {
      message: 'product process observation refused',
    });
    expect(current.execs).toBe(0);
    fixture.backend.Path = originalPath;
    const backend = await observeSelectedProductRole(context, 'backend');
    const gateway = await observeSelectedProductRole(context, 'gateway');
    expect(backend.process.pid).toBe(40002);
    expect(gateway.process.pid).toBe(50002);
    expect(backend.listeners[0]?.inode).toBe('12345');
    expect(Object.isFrozen(backend.runtime.native)).toBe(true);
    expect(Object.isFrozen(backend.process)).toBe(true);
    expect(Object.isFrozen(backend.process.executable)).toBe(true);
    expect(Object.isFrozen(backend.namespaces)).toBe(true);
    expect(Object.isFrozen(backend.localAddresses)).toBe(true);
    expect(Object.isFrozen(backend.listeners)).toBe(true);
    expect(Object.isFrozen(backend.listeners[0])).toBe(true);
    expect(Reflect.set(backend.process, 'pid', 99999)).toBe(false);
    expect((await observeSelectedProductRole(context, 'backend')).process.pid).toBe(40002);
    for (const audit of audits) await assertAuditContent(audit);
    current.fault = 'mount';
    await rejects(observeSelectedProductRole(context, 'backend'), {
      message: 'product process observation refused',
    });
    expect(current.execs).toBe(8);
  });
}, 300000);

test('modeled first binding refuses same-byte init executable object replacement', async () => {
  await withModelContext(async (context) => {
    await observeSelectedProductRole(context, 'backend');
    current.fault = 'init-object';
    await rejects(observeSelectedProductRole(context, 'backend'), {
      message: 'product process observation refused',
    });
    expect(current.execs).toBe(4);
  });
}, 300000);

test('modeled first observation refuses application mount namespace mismatch', async () => {
  await withModelContext(async (context) => {
    current.fault = 'mount';
    await rejects(observeSelectedProductRole(context, 'backend'), {
      message: 'product process observation refused',
    });
    expect(current.execs).toBe(2);
  });
}, 300000);

for (const fault of ['init-argv', 'init-cwd'] as const) {
  test(`modeled first observation refuses ${fault} drift`, async () => {
    await withModelContext(async (context) => {
      current.fault = fault;
      await rejects(observeSelectedProductRole(context, 'backend'), {
        message: 'product process observation refused',
      });
      expect(current.execs).toBe(2);
    });
  }, 300000);
}

test('modeled admitted init directory is retained and later cwd drift refuses', async () => {
  await withModelContext(async (context) => {
    expect((await observeSelectedProductRole(context, 'backend')).process.pid).toBe(40002);
    current.fault = 'init-cwd';
    await rejects(observeSelectedProductRole(context, 'backend'), {
      message: 'product process observation refused',
    });
    expect(current.execs).toBe(4);
  });
}, 300000);

test('modeled listener inode owned by init is refused after successful binding', async () => {
  await withModelContext(async (context, fixture) => {
    await observeSelectedProductRole(context, 'backend');
    current.fault = 'listener-owner';
    await rejects(observeSelectedProductRole(context, 'backend'), {
      message: 'product process observation refused',
    });
    expect(current.execs).toBe(4);
    const requests = fixture.requests.length;
    current.fault = 'none';
    await rejects(observeSelectedProductRole(context, 'gateway'), {
      message: 'product process observation refused',
    });
    expect(fixture.requests.length).toBe(requests);
    expect(current.execs).toBe(4);
  });
}, 300000);

test('modeled three-process wrapper object replacement cannot rebind', async () => {
  current.wrapper = true;
  await withModelContext(async (context) => {
    expect((await observeSelectedProductRole(context, 'backend')).process.pid).toBe(40003);
    current.fault = 'wrapper-object';
    await rejects(observeSelectedProductRole(context, 'backend'), {
      message: 'product process observation refused',
    });
    expect(current.execs).toBe(4);
  });
}, 300000);

test('modeled three-process wrapper allowed argv spelling cannot rebind', async () => {
  current.wrapper = true;
  await withModelContext(async (context) => {
    expect((await observeSelectedProductRole(context, 'backend')).process.pid).toBe(40003);
    current.fault = 'wrapper-argv';
    await rejects(observeSelectedProductRole(context, 'backend'), {
      message: 'product process observation refused',
    });
    expect(current.execs).toBe(4);
  });
}, 300000);

test('modeled lost exec reap prevents acceptance and all later effects', async () => {
  await withModelContext(async (context) => {
    current.fault = 'missing-reap';
    await rejects(observeSelectedProductRole(context, 'backend'), {
      message: 'product process observation refused',
    });
    expect(current.execs).toBe(2);
    await rejects(observeSelectedProductRole(context, 'gateway'));
    expect(current.execs).toBe(2);
  });
}, 300000);

test('modeled retained private supervisor group prevents acceptance and later effects', async () => {
  await withModelContext(async (context) => {
    current.fault = 'retained-group';
    await rejects(observeSelectedProductRole(context, 'backend'), {
      message: 'product process observation refused',
    });
    expect(current.execs).toBe(2);
    await rejects(observeSelectedProductRole(context, 'gateway'));
    expect(current.execs).toBe(2);
  });
}, 300000);

for (const fault of [
  'missing-done',
  'duplicate-done',
  'oversized-receipt',
  'private-stderr',
  'cleanup-failure',
] as const) {
  test(`modeled ${fault} refuses privately and blocks later effects`, async () => {
    await withModelContext(async (context, fixture, audits, observerDiagnostic) => {
      current.fault = fault;
      await rejects(observeSelectedProductRole(context, 'backend'), (cause: unknown) => {
        expect(cause).toBeInstanceOf(Error);
        if (cause instanceof Error) {
          expect(cause.message).toBe('product process observation refused');
          expect(cause.cause).toBeUndefined();
          expect(String(cause)).not.toContain('PRIVATE_');
        }
        return true;
      });
      expect(current.execs).toBe(2);
      const requests = fixture.requests.length;
      current.fault = 'none';
      await rejects(observeSelectedProductRole(context, 'gateway'));
      expect(current.execs).toBe(2);
      expect(fixture.requests.length).toBe(requests);
      if (fault === 'cleanup-failure') {
        const cleanup = audits.find((audit) => audit.cleanup);
        if (cleanup === undefined) throw new Error('failed local cleanup transport audit absent');
        // Proof: omitting production byte framing accepted ACK then truncated EOF; this assertion failed with transportFailure null.
        assertLocalTransportSettled(cleanup);
        expect(cleanup.transportFailure).toBe('exec receipt is incomplete');
        await rejects(readFile(cleanup.path, 'utf8'), { code: 'ENOENT' });
        expect(cleanup.tokens.slice(-3)).toEqual(['DONE', cleanup.nonce, '2']);
        expect(cleanup.tokens).not.toContain('REAPED');
      }
      if (fault === 'private-stderr') {
        expect(observerDiagnostic()).toBe('observe: stream Docker exec: stderr received');
        const observe = audits.find((audit) => !audit.cleanup);
        if (observe === undefined) throw new Error('failed local transport audit absent');
        assertLocalTransportSettled(observe);
        await rejects(readFile(observe.path, 'utf8'), { code: 'ENOENT' });
        expect(observe.tokens.slice(0, 6)).toEqual([
          'SESSION',
          observe.nonce,
          '70001',
          '70001',
          '70001',
          '80001',
        ]);
        expect(observe.tokens.slice(-3)).toEqual(['DONE', observe.nonce, '2']);
        expect(observe.tokens).not.toContain('REAPED');
      }
    });
  }, 300000);
}

for (const fault of ['none', 'after-health', 'after-capability'] as const)
  test(`readiness actual HTTP and full observer brackets: ${fault}`, async () => {
    current.readinessTransport = true;
    let healthRequests = 0;
    let capabilityRequests = 0;
    const backend = Bun.serve({
      hostname: '127.0.0.1',
      port: 3100,
      fetch(request) {
        const path = new URL(request.url).pathname;
        if (path === '/health') {
          healthRequests++;
          if (fault === 'after-health') current.fault = 'init-object';
          return Response.json({ status: 'ok', commit: null, bootCommit: null });
        }
        if (path === '/api/runtime/dependency-capability') {
          capabilityRequests++;
          if (fault === 'after-capability') current.fault = 'init-object';
          return Response.json({
            protocol: 'wbs-dependency-runtime',
            version: 1,
            role: 'backend',
            semantics: ['cross-project-dependencies-v1'],
          });
        }
        return new Response('fixture path absent', { status: 404 });
      },
    });
    const gateway = Bun.serve({
      hostname: '127.0.0.1',
      port: 3200,
      fetch: () => Response.json({ status: 'ok' }),
    });
    try {
      await withModelContext(
        async (context, fixture, audits) => {
          if (fault === 'none') {
            const backendReady = await observeProductParticipantReadiness(context, 'backend');
            expect(backendReady.role).toBe('backend');
            expect(backendReady.observation.process.pid).toBe(40002);
            expect(backendReady.healthSha256).toMatch(/^[a-f0-9]{64}$/);
            expect(backendReady.capabilitySha256).toMatch(/^[a-f0-9]{64}$/);
            expect(Object.isFrozen(backendReady)).toBe(true);
            const gatewayReady = await observeProductParticipantReadiness(context, 'gateway');
            expect(gatewayReady.role).toBe('gateway');
            expect(gatewayReady.observation.process.pid).toBe(50002);
            expect(gatewayReady.capabilitySha256).toBeNull();
            expect(current.execs).toBe(10);
            expect(healthRequests).toBe(1);
            expect(capabilityRequests).toBe(1);
            for (const audit of audits) {
              assertLocalTransportSettled(audit);
              await assertAuditContent(audit);
            }
          } else {
            await rejects(observeProductParticipantReadiness(context, 'backend'), {
              message: 'product participant readiness refused',
            });
            expect(healthRequests).toBe(1);
            expect(capabilityRequests).toBe(fault === 'after-health' ? 0 : 1);
            expect(
              fixture.commands.some((args) => ['start', 'restart', 'rm'].includes(args[0])),
            ).toBe(false);
            for (const audit of audits) assertLocalTransportSettled(audit);
          }
        },
        (fixture) => {
          for (const member of [fixture.backend, fixture.gateway]) {
            const network = readFields(
              readFields(readFields(member)['NetworkSettings'])['Networks'],
            );
            Object.assign(readFields(network[fixture.layouts.prod.network]), {
              IPAddress: '127.0.0.1',
              GlobalIPv6Address: '',
            });
          }
        },
      );
    } finally {
      await backend.stop(true);
      await gateway.stop(true);
    }
  }, 300000);

type ReadinessBarrierFault =
  | 'pre-evidence'
  | 'pre-artifact'
  | 'pre-stores'
  | 'post-evidence'
  | 'post-artifact'
  | 'post-stores'
  | 'post-ingress'
  | 'post-context';

async function replaceReadinessFile(path: string, held: string): Promise<void> {
  const original = await lstat(path, { bigint: true });
  const contents = await readFile(path);
  await rename(path, held);
  await writeFile(path, contents, { flag: 'wx', mode: Number(original.mode & 0o7777n) });
  const replacement = await lstat(path, { bigint: true });
  const retained = await lstat(held, { bigint: true });
  expect(`${String(replacement.dev)}:${String(replacement.ino)}`).not.toBe(
    `${String(original.dev)}:${String(original.ino)}`,
  );
  expect(`${String(retained.dev)}:${String(retained.ino)}`).toBe(
    `${String(original.dev)}:${String(original.ino)}`,
  );
  expect(await readFile(path)).toEqual(contents);
  expect(replacement.mode & 0o7777n).toBe(original.mode & 0o7777n);
}

async function injectReadinessBarrierFault(
  fault: ReadinessBarrierFault,
  context: FinalizedParticipantRestorationContext,
  fixture: Awaited<ReturnType<typeof productProcessFixture>>,
): Promise<void> {
  if (fault === 'pre-evidence' || fault === 'post-evidence') {
    await replaceReadinessFile(
      join(context.directory, `dependency-activation-${context.attempt}`, 'prod.before.sqlite'),
      join(context.directory, 'PRIVATE-held-backup.sqlite'),
    );
  } else if (fault === 'pre-artifact' || fault === 'post-artifact') {
    const path = join(
      context.directory,
      'dependency-artifacts',
      context.request.migrations.manifestSha256,
      'drizzle',
    );
    const original = await lstat(path, { bigint: true });
    const mode = Number(original.mode & 0o7777n);
    if (mode !== 0o700 && mode !== 0o755) throw new Error('original artifact mode unavailable');
    const changed = mode === 0o700 ? 0o755 : 0o700;
    await chmod(path, changed);
    const observed = await lstat(path, { bigint: true });
    expect(observed.dev).toBe(original.dev);
    expect(observed.ino).toBe(original.ino);
    expect(Number(observed.mode & 0o7777n)).toBe(changed);
    expect(changed).not.toBe(mode);
  } else if (fault === 'pre-stores' || fault === 'post-stores') {
    await replaceReadinessFile(
      fixture.prodPath,
      join(context.directory, 'PRIVATE-held-main.sqlite'),
    );
  } else if (fault === 'post-ingress') {
    const path = context.layouts.prod.siteCaddyPath;
    const original = await readFile(path, 'utf8');
    await writeFile(path, original + '\n# PRIVATE_RETAINED_SITE_DRIFT\n');
    expect(await readFile(path, 'utf8')).not.toBe(original);
  } else {
    await replaceReadinessFile(
      context.fencedComplete.path,
      join(context.directory, 'PRIVATE-held-fenced-complete.json'),
    );
  }
}

for (const fault of [
  'pre-evidence',
  'pre-artifact',
  'pre-stores',
  'post-evidence',
  'post-artifact',
  'post-stores',
  'post-ingress',
  'post-context',
] as const)
  test(`readiness retained state barrier: ${fault}`, async () => {
    current.readinessTransport = true;
    let healthRequests = 0;
    let capabilityRequests = 0;
    let adminReads = 0;
    let injected = false;
    let afterFinalHttp = false;
    let inject: (() => Promise<void>) | undefined;
    const backend = Bun.serve({
      hostname: '127.0.0.1',
      port: 3100,
      async fetch(request) {
        const path = new URL(request.url).pathname;
        if (path === '/health') {
          healthRequests++;
          return Response.json({ status: 'ok', commit: null, bootCommit: null });
        }
        if (path === '/api/runtime/dependency-capability') {
          capabilityRequests++;
          if (!fault.startsWith('pre-')) {
            afterFinalHttp = true;
            if (fault !== 'post-context') {
              if (inject === undefined) throw new Error('actual readiness fault injector absent');
              await inject();
            }
          }
          return Response.json({
            protocol: 'wbs-dependency-runtime',
            version: 1,
            role: 'backend',
            semantics: ['cross-project-dependencies-v1'],
          });
        }
        return new Response('fixture path absent', { status: 404 });
      },
    });
    try {
      await withModelContext(
        async (context, fixture, audits) => {
          inject = async () => {
            if (injected) throw new Error('readiness fault injected twice');
            await injectReadinessBarrierFault(fault, context, fixture);
            injected = true;
          };
          const originalDocker = fixture.ports.docker;
          Object.assign(fixture.ports, {
            docker: async (...args: Parameters<typeof originalDocker>) => {
              const response = await originalDocker(...args);
              if (afterFinalHttp && args[0][0] === 'exec' && args[0].includes('wget')) {
                adminReads++;
                if (fault === 'post-context') {
                  if (inject === undefined) throw new Error('actual context fault injector absent');
                  await inject();
                }
              }
              return response;
            },
          });
          if (fault.startsWith('pre-')) await inject();
          let refusal: unknown;
          try {
            await observeProductParticipantReadiness(context, 'backend');
          } catch (cause) {
            refusal = cause;
          }
          expect(injected).toBe(true);
          if (fault.startsWith('pre-')) {
            expect(healthRequests).toBe(0);
            expect(capabilityRequests).toBe(0);
          } else {
            expect(healthRequests).toBe(1);
            expect(capabilityRequests).toBe(1);
          }
          expect(refusal).toBeInstanceOf(Error);
          if (!(refusal instanceof Error)) throw new Error('actual retained-state refusal absent');
          expect(refusal.message).toBe('product participant readiness refused');
          expect(refusal.cause).toBeUndefined();
          expect(String(refusal)).not.toContain('PRIVATE_');
          if (fault === 'post-context') expect(adminReads).toBe(1);
          expect(
            fixture.commands.some((args) => ['start', 'restart', 'rm'].includes(args[0])),
          ).toBe(false);
          for (const audit of audits) assertLocalTransportSettled(audit);
        },
        (fixture) => {
          for (const member of [fixture.backend, fixture.gateway]) {
            const networks = readFields(
              readFields(readFields(member)['NetworkSettings'])['Networks'],
            );
            Object.assign(readFields(networks[fixture.layouts.prod.network]), {
              IPAddress: '127.0.0.1',
              GlobalIPv6Address: '',
            });
          }
        },
      );
    } finally {
      await backend.stop(true);
    }
  }, 300000);
