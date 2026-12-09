import type {
  CapturedScheduleAsk,
  LiveScheduleAsk,
  OptimizationVariantState,
  OptimizedScheduleRead,
  ScheduleAsk,
} from '@wbs/core';
import {
  resolveScheduleInput,
  type Schedule,
  ScheduleCycleError,
  scheduleResolved,
} from '@wbs/domain';
import type { ScheduleInput } from '@wbs/domain/canonical-schedule-input';
import { describe, expect, it } from 'bun:test';

import { createScheduler } from './scheduler';

const INPUT: ScheduleInput = {
  rows: [{ id: 'leaf', parentId: null, position: 10, frozenNumber: null, priority: 7 }],
  edges: [{ predecessorId: 'before', successorId: 'leaf' }],
  slices: [
    {
      workItemId: 'leaf',
      stepId: 'dev',
      days: 3,
      personId: 'person',
      width: 2,
      poolIds: ['team'],
    },
  ],
  notBefore: new Map([['leaf', 4]]),
  poolSizes: new Map([['team', 2]]),
  reach: 'whole-item',
  // Non-empty, so a Fast call that dropped the eighth argument is told apart
  // from one that passed an empty list.
  typed: [
    {
      id: 'r1',
      predecessor: { scope: 'whole', workItemId: 'before' },
      successor: { scope: 'whole', workItemId: 'leaf' },
      type: 'FS',
    },
  ],
  deadlines: new Map([['leaf', 9]]),
};

function scheduleAt(day: number): Schedule {
  return {
    slices: new Map(),
    workItems: new Map([
      [
        'leaf',
        {
          duration: 1,
          estimated: true,
          earliestStart: day,
          earliestFinish: day + 1,
          latestStart: day,
          latestFinish: day + 1,
          float: 0,
          critical: true,
        },
      ],
    ]),
    waitingForPerson: 0,
    waitingForCapacity: 0,
    eventsVisited: day,
  };
}

const FAST = scheduleAt(1);
const PRI = scheduleAt(2);
const TIME = scheduleAt(3);

function ask(overrides: Partial<CapturedScheduleAsk> & { mode: 'capture' }): CapturedScheduleAsk;
function ask(overrides?: Partial<LiveScheduleAsk>): LiveScheduleAsk;
function ask(overrides: Partial<ScheduleAsk> = {}): ScheduleAsk {
  return {
    workPackageId: 'work_package',
    input: INPUT,
    engine: 'fast',
    objective: 'pri',
    enabled: true,
    mode: 'live',
    ...overrides,
  };
}

function optimizedRead(
  pri: OptimizationVariantState = { state: 'ready', proof: 'proven' },
  time: OptimizationVariantState = { state: 'ready', proof: 'proven' },
): OptimizedScheduleRead {
  return {
    inputHash: 'input-hash',
    generation: 4,
    contractVersion: '8+test',
    budgetMs: 60_000,
    variants: { pri, time },
    schedules: {
      pri: pri.state === 'ready' ? PRI : null,
      time: time.state === 'ready' ? TIME : null,
    },
  };
}

describe('createScheduler', () => {
  it('reports installed capabilities and refuses a selected missing adapter before Fast runs', async () => {
    let fastCalls = 0;
    const scheduler = createScheduler(() => {
      fastCalls += 1;
      return FAST;
    }, scheduleResolved);

    expect(scheduler.supports('fast')).toBe(true);
    expect(scheduler.supports('optimized')).toBe(false);
    expect(await scheduler.read(ask({ engine: 'optimized' }))).toEqual({
      kind: 'engine_unavailable',
      error: 'engine_unavailable',
      engine: 'optimized',
    });
    expect(fastCalls).toBe(0);
    expect(await scheduler.read(ask({ engine: 'optimized', enabled: false }))).toEqual({
      kind: 'scheduled',
      fast: FAST,
      optimization: null,
    });
    expect(fastCalls).toBe(1);
  });

  it('forwards all seven Fast arguments and selects the live or captured optimized reader', async () => {
    const fastCalls: unknown[][] = [];
    const liveAsks: unknown[] = [];
    const capturedAsks: unknown[] = [];
    const optimization = optimizedRead();
    const scheduler = createScheduler(
      (...args) => {
        fastCalls.push(args);
        return FAST;
      },
      scheduleResolved,
      {
        readLive: (optimizationAsk) => {
          liveAsks.push(optimizationAsk);
          return Promise.resolve(optimization);
        },
        readCaptured: (optimizationAsk) => {
          capturedAsks.push(optimizationAsk);
          return optimization;
        },
      },
    );

    expect(scheduler.supports('optimized')).toBe(true);
    expect(await scheduler.read(ask({ engine: 'fast', objective: 'pri' }))).toEqual({
      kind: 'scheduled',
      fast: FAST,
      optimization,
    });
    expect(
      scheduler.read(ask({ engine: 'optimized', objective: 'time', mode: 'capture' })),
    ).toEqual({
      kind: 'scheduled',
      fast: FAST,
      optimization,
    });
    expect(
      await scheduler.read(ask({ engine: 'optimized', objective: 'time', enabled: false })),
    ).toEqual({ kind: 'scheduled', fast: FAST, optimization });
    expect(fastCalls).toEqual([
      [
        INPUT.rows,
        INPUT.edges,
        INPUT.slices,
        INPUT.notBefore,
        INPUT.poolSizes,
        INPUT.reach,
        INPUT.deadlines,
        INPUT.typed,
        new Map(),
        new Map(),
      ],
      [
        INPUT.rows,
        INPUT.edges,
        INPUT.slices,
        INPUT.notBefore,
        INPUT.poolSizes,
        INPUT.reach,
        INPUT.deadlines,
        INPUT.typed,
        new Map(),
        new Map(),
      ],
      [
        INPUT.rows,
        INPUT.edges,
        INPUT.slices,
        INPUT.notBefore,
        INPUT.poolSizes,
        INPUT.reach,
        INPUT.deadlines,
        INPUT.typed,
        new Map(),
        new Map(),
      ],
    ]);
    expect(liveAsks).toEqual([
      { workPackageId: 'work_package', input: INPUT, objective: 'pri', enabled: true },
      { workPackageId: 'work_package', input: INPUT, objective: 'time', enabled: false },
    ]);
    expect(capturedAsks).toEqual([
      { workPackageId: 'work_package', input: INPUT, objective: 'time', enabled: true },
    ]);
  });

  it('hands the bookings elsewhere to Fast', () => {
    const elsewhere = new Map([
      ['ana', [{ start: 0, end: 2, workPackageId: 'platform', workItemId: 'x1' }]],
    ]);
    const seen: unknown[] = [];
    const scheduler = createScheduler((...args) => {
      seen.push(args[8]);
      return FAST;
    }, scheduleResolved);
    void scheduler.read(ask({ input: { ...INPUT, elsewhere } }));
    expect(seen).toEqual([elsewhere]);
  });

  it('hands the resource capacities to Fast', () => {
    const resourceCapacities = new Map([['staging', 1]]);
    const seen: unknown[] = [];
    const scheduler = createScheduler((...args) => {
      seen.push(args[9]);
      return FAST;
    }, scheduleResolved);
    void scheduler.read(ask({ input: { ...INPUT, resourceCapacities } }));
    void scheduler.read(ask({ input: INPUT }));
    expect(seen).toEqual([resourceCapacities, new Map()]);
  });

  // Proof: omitting idle previously compiled and ran six passing cases. The typecheck now rejects it.
  const states = {
    ready: { state: 'ready', proof: 'proven' },
    pending: { state: 'pending' },
    retrying: { state: 'retrying' },
    failed: { state: 'failed', reason: 'timeout' },
    corrupt: { state: 'corrupt', message: 'bad payload' },
    'plan-infeasible': { state: 'plan-infeasible', items: [] },
    idle: { state: 'idle' },
  } satisfies { [Variant in OptimizationVariantState as Variant['state']]: Variant };

  it.each(Object.values(states))(
    'retains the installed selected variant state %#',
    async (state) => {
      const optimization = optimizedRead(state);
      const scheduler = createScheduler(() => FAST, scheduleResolved, {
        readLive: () => Promise.resolve(optimization),
        readCaptured: () => optimization,
      });
      expect(await scheduler.read(ask({ engine: 'optimized' }))).toEqual({
        kind: 'scheduled',
        fast: FAST,
        optimization,
      });
    },
  );

  it('throws when a ready optimized variant carries no schedule', async () => {
    const malformed = { ...optimizedRead(), schedules: { pri: null, time: TIME } };
    const scheduler = createScheduler(() => FAST, scheduleResolved, {
      readLive: () => Promise.resolve(malformed),
      readCaptured: () => malformed,
    });
    const failure = await scheduler.read(ask({ engine: 'optimized' })).then(
      () => null,
      (error: unknown) => error,
    );
    expect(failure).toMatchObject({
      message: 'optimized scheduler reported ready without a pri schedule',
    });
  });

  it('preserves unexpected adapter failures and domain cycles', () => {
    const outage = new Error('cache unavailable');
    const broken = createScheduler(() => FAST, scheduleResolved, {
      readLive: () => {
        throw outage;
      },
      readCaptured: () => optimizedRead(),
    });
    expect(() => broken.read(ask())).toThrow(outage);

    const cycle = new ScheduleCycleError();
    const cyclic = createScheduler(() => {
      throw cycle;
    }, scheduleResolved);
    expect(() => cyclic.read(ask())).toThrow(cycle);
  });
});

it('runs the installed resolved Fast engine without an optimizer read', () => {
  const input = resolveScheduleInput({ ...INPUT, edges: [], typed: [] });
  const scheduler = createScheduler(
    () => {
      throw new Error('local Fast must not run');
    },
    scheduleResolved,
    {
      readLive: () => {
        throw new Error('optimizer admission');
      },
      readCaptured: () => {
        throw new Error('optimizer cache read');
      },
    },
  );
  expect(scheduler.readResolvedFast(input)).toEqual(scheduleResolved(input));
});
