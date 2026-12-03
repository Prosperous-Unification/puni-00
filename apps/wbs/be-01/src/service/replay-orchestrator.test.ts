import { EventLogService, replayStepIdentities } from '@wbs/core';
import { ReplayBuffer } from '@wbs/core/module/realtime/replay-buffer';
import { ReplayOrchestrator } from '@wbs/core/module/realtime/replay-orchestrator';
import { formatStepNodeId } from '@wbs/domain';
import { makeTestDb } from '@wbs/validation/fixtures';
import type { Database } from 'bun:sqlite';
import { afterEach, describe, expect, it } from 'bun:test';

import { DrizzleEventLogStore } from '../repository/event-log';
import { OPEN } from '../repository/gate';

const BOOT_SQL = `
  CREATE TABLE event_sequencer (subscription TEXT PRIMARY KEY, next_seq INTEGER NOT NULL DEFAULT 0);
  CREATE TABLE event_log (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    subscription TEXT NOT NULL,
    seq INTEGER NOT NULL,
    message TEXT NOT NULL,
    created_at INTEGER NOT NULL
  );
  CREATE UNIQUE INDEX event_log_sub_seq ON event_log(subscription, seq);
`;

const open: Database[] = [];

afterEach(() => {
  for (const client of open.splice(0)) client.close();
});

/**
 * A log, a buffer, and a way to record into both — the same pairing
 * `GatewayBroadcaster` makes at runtime.
 */
async function bootstrap(options: { maxEvents?: number; bufferSize?: number } = {}) {
  const db = await makeTestDb({ migrationsFolder: null });
  const client = (db as unknown as { $client: Database }).$client;
  client.run(BOOT_SQL);
  open.push(client);

  const log = new DrizzleEventLogStore(db, OPEN);
  const buffer = new ReplayBuffer({
    maxPerSubscription: options.bufferSize ?? 100,
    maxAgeMs: 5 * 60_000,
    now: () => 1_000,
  });
  const orchestrator = new ReplayOrchestrator({
    log: new EventLogService(log),
    buffer,
    maxEvents: options.maxEvents,
  });

  async function record(subscription: string, message: unknown): Promise<number> {
    const recorded = await log.recordEvent(subscription, message, 1_000);
    buffer.record(subscription, recorded.seq, message);
    return recorded.seq;
  }

  /** Records straight to the log, leaving the buffer without the event. */
  async function recordUnbuffered(subscription: string, message: unknown): Promise<number> {
    return (await log.recordEvent(subscription, message, 1_000)).seq;
  }

  return { orchestrator, record, recordUnbuffered, log, buffer };
}

describe('ReplayOrchestrator', () => {
  it('replays the events after the requested sequence, in order', async () => {
    const { orchestrator, record } = await bootstrap();
    await record('work-package:a', { n: 0 });
    await record('work-package:a', { n: 1 });
    await record('work-package:a', { n: 2 });

    const outcome = await orchestrator.replay({ 'work-package:a': 0 });

    expect(outcome['work-package:a']).toEqual({
      status: 'replaying',
      events: [
        { seq: 1, message: { n: 1 } },
        { seq: 2, message: { n: 2 } },
      ],
    });
  });

  it('replays nothing for a client that is already current', async () => {
    const { orchestrator, record } = await bootstrap();
    await record('work-package:a', { n: 0 });

    expect(await orchestrator.replay({ 'work-package:a': 0 })).toEqual({
      'work-package:a': { status: 'replaying', events: [] },
    });
  });

  it('replays nothing for a subscription that has never recorded an event', async () => {
    const { orchestrator } = await bootstrap();

    expect(await orchestrator.replay({ 'work-package:untouched': -1 })).toEqual({
      'work-package:untouched': { status: 'replaying', events: [] },
    });
  });

  it('falls back to the log when the buffer starts after the requested point', async () => {
    const { orchestrator, recordUnbuffered, record, buffer } = await bootstrap();
    await recordUnbuffered('work-package:a', { n: 0 });
    await recordUnbuffered('work-package:a', { n: 1 });
    await record('work-package:a', { n: 2 });

    // The buffer holds only the last event, so it cannot start at seq 1.
    expect(buffer.oldestSeq('work-package:a')).toBe(2);

    expect(await orchestrator.replay({ 'work-package:a': 0 })).toEqual({
      'work-package:a': {
        status: 'replaying',
        events: [
          { seq: 1, message: { n: 1 } },
          { seq: 2, message: { n: 2 } },
        ],
      },
    });
  });

  it('denies a range retention has already removed', async () => {
    const { orchestrator, log, recordUnbuffered } = await bootstrap();
    await recordUnbuffered('work-package:a', { n: 0 });
    await recordUnbuffered('work-package:a', { n: 1 });
    await recordUnbuffered('work-package:a', { n: 2 });
    await log.pruneBeyond(1);

    expect(await orchestrator.replay({ 'work-package:a': 0 })).toEqual({
      'work-package:a': { status: 'denied', reason: 'out_of_range' },
    });
  });

  it('denies a range larger than the cap rather than truncating it', async () => {
    const { orchestrator, record } = await bootstrap({ maxEvents: 3 });
    for (let n = 0; n < 5; n++) await record('work-package:a', { n });

    expect(await orchestrator.replay({ 'work-package:a': 0 })).toEqual({
      'work-package:a': { status: 'denied', reason: 'out_of_range' },
    });
  });

  it('replays a range exactly at the cap', async () => {
    const { orchestrator, record } = await bootstrap({ maxEvents: 3 });
    for (let n = 0; n < 4; n++) await record('work-package:a', { n });

    const outcome = await orchestrator.replay({ 'work-package:a': 0 });
    expect(outcome['work-package:a']).toMatchObject({ status: 'replaying' });
    expect((outcome['work-package:a'] as { events: unknown[] }).events).toHaveLength(3);
  });

  it('denies a client claiming a sequence the stream has never reached', async () => {
    const { orchestrator, record } = await bootstrap();
    await record('work-package:a', { n: 0 });

    // A restored database, or a client talking to the wrong deployment. Either
    // way it is behind something this server cannot produce, so it must refetch.
    expect(await orchestrator.replay({ 'work-package:a': 7 })).toEqual({
      'work-package:a': { status: 'denied', reason: 'out_of_range' },
    });
  });

  it('answers each subscription independently', async () => {
    const { orchestrator, record, recordUnbuffered, log } = await bootstrap();
    await record('work-package:fresh', { n: 0 });
    await recordUnbuffered('work-package:pruned', { n: 0 });
    await recordUnbuffered('work-package:pruned', { n: 1 });
    await log.pruneBeyond(1);

    expect(
      await orchestrator.replay({ 'work-package:fresh': -1, 'work-package:pruned': -1 }),
    ).toEqual({
      'work-package:fresh': { status: 'replaying', events: [{ seq: 0, message: { n: 0 } }] },
      'work-package:pruned': { status: 'denied', reason: 'out_of_range' },
    });
  });

  it('replays from the start when the client has seen nothing', async () => {
    const { orchestrator, record } = await bootstrap();
    await record('work-package:a', { n: 0 });
    await record('work-package:a', { n: 1 });

    const outcome = await orchestrator.replay({ 'work-package:a': -1 });
    expect(
      (outcome['work-package:a'] as { events: { seq: number }[] }).events.map((e) => e.seq),
    ).toEqual([0, 1]);
  });
});

describe('ReplayOrchestrator — cross-review findings', () => {
  it('serves from the log when the buffer has aged out of the range', async () => {
    // agy, critical. `covers` asked `oldestSeq`, which did not evict, so a
    // buffer holding only expired entries answered "I have your range" — and
    // `since`, which does evict, then returned nothing. The client was refused
    // a replay the event log could have served in full.
    const db = await makeTestDb({ migrationsFolder: null });
    const client = (db as unknown as { $client: Database }).$client;
    client.run(BOOT_SQL);
    open.push(client);

    let now = 1_000;
    const log = new DrizzleEventLogStore(db, OPEN);
    const buffer = new ReplayBuffer({
      maxPerSubscription: 100,
      maxAgeMs: 60_000,
      now: () => now,
    });
    const orchestrator = new ReplayOrchestrator({ log: new EventLogService(log), buffer });

    for (const n of [0, 1]) {
      const recorded = await log.recordEvent('work-package:a', { n }, now);
      buffer.record('work-package:a', recorded.seq, { n });
    }

    // Six minutes of nobody editing this work package.
    now += 6 * 60_000;

    expect(await orchestrator.replay({ 'work-package:a': 0 })).toEqual({
      'work-package:a': { status: 'replaying', events: [{ seq: 1, message: { n: 1 } }] },
    });
  });
});

describe('historical Step identities on reconnect', () => {
  const subscription = 'work-package:historical';
  const oldStep = 'a1000000-0000-4000-8000-000000000001';
  const survivor = 'b1000000-0000-4000-8000-000000000001';
  const workItemId = 'c1000000-0000-4000-8000-000000000001';
  const otherRootId = 'd1000000-0000-4000-8000-000000000001';
  const nodeId = (stepId: string) => formatStepNodeId({ workItemId, stepId });
  const identity = {
    kind: 'catalogue' as const,
    aliases: [{ oldStepId: oldStep, stepId: survivor }],
  };
  const stepKeys = [
    'estimates',
    'actuals',
    'progress',
    'charged',
    'finalDays',
    'assignees',
    'attempts',
    'spans',
    'nodeReadings',
    'blockages',
  ];
  const marks = (stepId: string) =>
    Object.fromEntries(stepKeys.map((key) => [key, { [stepId]: { label: oldStep } }]));
  const tree = (stepId: string) => ({
    type: 'tree_replaced',
    workItems: [
      {
        id: workItemId,
        name: oldStep,
        ...marks(stepId),
        measures: { [oldStep]: { [stepId]: 1 } },
        measureEstimates: { [oldStep]: { [stepId]: { expected: 2 } } },
        steps: [{ stepId, name: oldStep }],
        nodeResources: {
          [stepId]: {
            nodeId: nodeId(stepId),
            assignment: { kind: 'assumed', personId: oldStep, fromStepId: stepId },
          },
        },
        blockageCauses: {
          [stepId]: [
            { kind: 'work-item', workItemId: oldStep },
            { kind: 'step', nodeId: nodeId(stepId) },
            { kind: 'step', nodeId: formatStepNodeId({ workItemId: otherRootId, stepId }) },
          ],
        },
        budgets: { [oldStep]: { label: oldStep } },
        mixedRateCards: { [oldStep]: { label: oldStep } },
      },
    ],
  });
  const messages = (stepId: string) => [
    tree(stepId),
    { type: 'step_added', step: { id: stepId, name: oldStep } },
    { type: 'step_renamed', step: { id: stepId, name: oldStep } },
    { type: 'step_updated', step: { id: stepId, name: oldStep } },
    { type: 'step_removed', stepId },
    { type: 'schedule_optimized', inputHash: oldStep, stepId: oldStep },
  ];

  it.each(['buffer', 'log'] as const)(
    'translates typed fields from the %s after assembling one complete window',
    async (from) => {
      const { orchestrator, record, recordUnbuffered, log, buffer } = await bootstrap();
      const authored = messages(oldStep);
      for (const message of authored) {
        await (from === 'buffer' ? record : recordUnbuffered)(subscription, message);
      }
      const consulted: string[] = [];
      const outcome = await replayStepIdentities(
        orchestrator,
        (workPackageId) => {
          consulted.push(workPackageId);
          return Promise.resolve(identity);
        },
        { [subscription]: -1 },
      );

      expect(outcome[subscription]).toEqual({
        status: 'replaying',
        events: messages(survivor).map((message, seq) => ({ seq, message })),
      });
      expect(consulted).toEqual(['historical']);
      expect((await log.rangeSince(subscription, -1)).map(({ message }) => message)).toEqual(
        messages(oldStep),
      );
      if (from === 'buffer')
        expect(buffer.since(subscription, -1).map(({ message }) => message)).toEqual(
          messages(oldStep),
        );
      expect(authored).toEqual(messages(oldStep));
    },
  );

  it('requires no identity read for current or noncontiguous ranges', async () => {
    const { orchestrator, recordUnbuffered, log } = await bootstrap();
    await recordUnbuffered(subscription, tree(oldStep));
    await recordUnbuffered(subscription, tree(oldStep));
    await log.pruneBeyond(1);
    const readIdentity = () => {
      throw new Error('replay requested an unneeded alias read');
    };
    expect(await replayStepIdentities(orchestrator, readIdentity, { [subscription]: 1 })).toEqual({
      [subscription]: { status: 'replaying', events: [] },
    });
    expect(await replayStepIdentities(orchestrator, readIdentity, { [subscription]: -1 })).toEqual({
      [subscription]: { status: 'denied', reason: 'out_of_range' },
    });
  });

  it('keeps the pre-catalogue event dialect with its original identity', async () => {
    const { orchestrator, recordUnbuffered } = await bootstrap();
    const message = tree(oldStep);
    await recordUnbuffered(subscription, message);
    expect(
      await replayStepIdentities(orchestrator, () => Promise.resolve({ kind: 'pre_catalogue' }), {
        [subscription]: -1,
      }),
    ).toEqual({
      [subscription]: { status: 'replaying', events: [{ seq: 0, message }] },
    });
  });

  it('refuses a returned non-Work Package window before reading its aliases', async () => {
    const { orchestrator, recordUnbuffered } = await bootstrap();
    const retired = 'project:historical';
    await recordUnbuffered(retired, tree(oldStep));
    const failure = await replayStepIdentities(orchestrator, () => Promise.resolve(identity), {
      [retired]: -1,
    }).catch((cause: unknown) => cause);
    if (!(failure instanceof Error)) throw new Error('replay accepted corrupt history');
    expect(failure.message).toContain('no Work Package subscription');
  });

  it.each([
    [
      'two recorded Step keys',
      { estimates: { [oldStep]: 1, [survivor]: 2 } },
      'repeats a resolved Step',
    ],
    [
      'two recorded resolved Steps',
      { steps: [{ stepId: oldStep }, { stepId: survivor }] },
      'repeats a resolved Step',
    ],
    [
      'two blockage roots that resolve to the same Step node',
      {
        blockageCauses: {
          [oldStep]: [
            { kind: 'step', nodeId: nodeId(oldStep) },
            { kind: 'step', nodeId: nodeId(survivor) },
          ],
        },
      },
      'repeats a resolved Step',
    ],
    ['a malformed Step map', { actuals: null }, 'Step fields are malformed'],
    ['a malformed Step list', { steps: {} }, 'Step collection is malformed'],
    ['a malformed Step identity', { steps: [{ stepId: '' }] }, 'malformed Step identity'],
    [
      'a node resource whose embedded Step disagrees with its raw key',
      {
        id: workItemId,
        nodeResources: {
          [oldStep]: { nodeId: nodeId(survivor), assignment: { kind: 'unassigned' } },
        },
      },
      'node address disagrees with its recorded owner',
    ],
    [
      'a node resource whose address names another Work Item',
      {
        id: workItemId,
        nodeResources: {
          [oldStep]: {
            nodeId: formatStepNodeId({ workItemId: survivor, stepId: oldStep }),
            assignment: { kind: 'unassigned' },
          },
        },
      },
      'node address disagrees with its recorded owner',
    ],
    [
      'a malformed node address',
      {
        nodeResources: {
          [oldStep]: { nodeId: 'sn1.bad.address', assignment: { kind: 'unassigned' } },
        },
      },
      'malformed Step Node identity',
    ],
  ] as const)(
    'refuses %s before delivering a replay window',
    async (_description, workItem, diagnostic) => {
      const { orchestrator, recordUnbuffered } = await bootstrap();
      await recordUnbuffered(subscription, tree(oldStep));
      await recordUnbuffered(subscription, { type: 'tree_replaced', workItems: [workItem] });
      const failure = await replayStepIdentities(orchestrator, () => Promise.resolve(identity), {
        [subscription]: -1,
      }).catch((cause: unknown) => cause);
      if (!(failure instanceof Error)) throw new Error('replay accepted corrupt history');
      expect(failure.message).toContain(diagnostic);
    },
  );

  it('refuses a projected Step node address that cannot be represented', async () => {
    const { orchestrator, recordUnbuffered } = await bootstrap();
    await recordUnbuffered(subscription, tree(oldStep));
    const failure = await replayStepIdentities(
      orchestrator,
      () =>
        Promise.resolve({
          kind: 'catalogue',
          aliases: [{ oldStepId: oldStep, stepId: 'not-encodable' }],
        }),
      { [subscription]: -1 },
    ).catch((cause: unknown) => cause);
    if (!(failure instanceof Error)) throw new Error('replay accepted corrupt history');
    expect(failure.message).toContain('cannot be represented');
  });
});
