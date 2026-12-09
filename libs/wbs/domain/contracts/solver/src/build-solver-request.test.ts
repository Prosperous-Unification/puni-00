import {
  chargedWorkdaysOf,
  DEFAULT_ESTIMATE_RULE,
  type DependencyEdge,
  NO_ALLOWANCE,
  type PlannedRow,
  SCHEDULER_CONTRACT_VERSION,
  type Slice,
  sliceKey,
  SOLVER_QUANTUM,
} from '@wbs/domain';
import { describe, expect, it } from 'bun:test';

import {
  buildSolverRequest,
  type SolverRequestPlan,
  type SolverSpawn,
} from './build-solver-request';
import { quantisedFastBaseline } from './quantised-baseline';
import { STAGE_BUDGET_SPLIT } from './stage-budget';
import { SOLVER_REQUEST_KEYS, SOLVER_WIRE_VERSION } from './wire-types';

const rowOf = (id: string, parentId: string | null, priority: number | null): PlannedRow => ({
  id,
  parentId,
  position: 0,
  frozenNumber: null,
  priority,
});

const sliceOf = (
  workItemId: string,
  stepId: string | null,
  days: number | null,
  extra: Partial<Slice> = {},
): Slice => ({
  workItemId,
  stepId,
  days,
  personId: null,
  width: 1,
  poolIds: [],
  ...extra,
});

/**
 * A parent with two leaves: `A` has two steps and one pool, `B` has one step
 * and a floor written on the parent.
 *
 * Small on purpose. This file proves the assembly — which seams run, in which
 * order, and what lands in which field — and every rule the seams hold is
 * proved in the seam's own test. A larger plan here would re-prove the
 * projection and hide the wiring.
 */
const rows: readonly PlannedRow[] = [
  rowOf('P', null, 5),
  rowOf('A', 'P', null),
  rowOf('B', 'P', 1),
];
const slices: readonly Slice[] = [
  sliceOf('A', 'design', 2, { poolIds: ['team-x'] }),
  sliceOf('A', 'dev', 4, { poolIds: ['team-x'], width: 2 }),
  sliceOf('B', 'dev', 3, { personId: 'ann' }),
];
const edges: readonly DependencyEdge[] = [{ predecessorId: 'A', successorId: 'B' }];

const planOf = (over: Partial<SolverRequestPlan> = {}): SolverRequestPlan => ({
  rows,
  edges,
  slices,
  notBefore: new Map([['P', 3]]),
  poolSizes: new Map([['team-x', 2]]),
  reach: 'whole-item',
  typed: [],
  deadlines: new Map(),
  ...over,
});

/**
 * The baseline from 2.11, over the same plan — an oracle rather than a literal.
 *
 * Hand-writing the offsets here would let this file agree with a builder that
 * keys its slices differently from the one the coordinator will actually feed,
 * which is the exact divergence the key-set refusal below exists to catch.
 */
const baselineOf = (plan: SolverRequestPlan) =>
  quantisedFastBaseline(
    plan.rows,
    plan.edges,
    plan.slices,
    plan.notBefore,
    plan.poolSizes,
    plan.reach,
    [],
  );

const spawnOf = (plan: SolverRequestPlan, over: Partial<SolverSpawn> = {}): SolverSpawn => ({
  baselineOffsets: baselineOf(plan),
  solverVersion: '0.4.0',
  budgetMs: 30_000,
  ...over,
});

/** The `ok: true` arm, or a failure the test did not ask for. */
const requestOf = (plan: SolverRequestPlan, spawn: SolverSpawn = spawnOf(plan)) => {
  const built = buildSolverRequest(plan, 'pri', spawn);
  if (!built.ok) throw new Error(`expected a request, got ${built.failure}: ${built.detail}`);
  return built.request;
};

describe('buildSolverRequest', () => {
  it('carries a plan whose people are booked elsewhere on wire 3', () => {
    const plan = planOf({
      elsewhere: new Map([
        ['ann', [{ start: 0, end: 5, workPackageId: 'platform', workItemId: 'x1' }]],
      ]),
    });
    expect(requestOf(plan).elsewhere).toEqual({ ann: [[0, 240]] });
    expect(requestOf(planOf({ elsewhere: new Map() })).elsewhere).toEqual({});
  });

  it('fills every member the schema requires, and no other', () => {
    // The schema's `required` lists all thirteen and the branch is
    // `additionalProperties: false`, so a missing one and an invented one are
    // the same class of fault and this is the assertion that sees both.
    expect(Object.keys(requestOf(planOf())).sort()).toEqual([...SOLVER_REQUEST_KEYS].sort());
  });

  it('carries the two constants and both halves of contractVersion', () => {
    const request = requestOf(planOf());
    expect(request.wireVersion).toBe(SOLVER_WIRE_VERSION);
    expect(request.quantum).toBe(SOLVER_QUANTUM);
    expect(request.solverVersion).toBe('0.4.0');
    // The solver's version alone would describe none of the durations, the leaf
    // expansion or the baseline — all of which Bun produced.
    expect(request.contractVersion).toBe(`${String(SCHEDULER_CONTRACT_VERSION)}+0.4.0`);
  });

  it('work packages the slices, the graph and only the pools the request names', () => {
    const request = requestOf(planOf());
    expect(request.slices.map((slice) => slice.key)).toEqual([
      sliceKey('A', 'design'),
      sliceKey('A', 'dev'),
      sliceKey('B', 'dev'),
    ]);
    // The chain first, then the join: A's LAST slice to B's FIRST, whole-item.
    expect(request.edges).toEqual([
      { predecessorKey: sliceKey('A', 'design'), successorKey: sliceKey('A', 'dev'), type: 'FS' },
      { predecessorKey: sliceKey('A', 'dev'), successorKey: sliceKey('B', 'dev'), type: 'FS' },
    ]);
    expect(request.pools).toEqual({ 'team-x': 2 });
    // `team-y` is sized in the work package and named by no slice, so it stays out:
    // the request is hashed as a cache key, and shipping it would invalidate
    // this plan's cached result on an edit to a team the plan does not use.
    const sizedTwice = planOf({
      poolSizes: new Map([
        ['team-x', 2],
        ['team-y', 9],
      ]),
    });
    expect(requestOf(sizedTwice).pools).toEqual({ 'team-x': 2 });
    // The floor is written on the PARENT and lands on both of its leaves, in
    // units: day 3 is a start bound, so `3 × quantum` with no `+ 1`.
    for (const slice of request.slices) {
      expect(slice.notBeforeUnits).toBe(3 * SOLVER_QUANTUM);
      expect(slice.deadlineUnits).toBeNull();
    }
  });

  it('sends the baseline twice, as the same map', () => {
    // Two different questions with one answer today — MOVEMENT's origin and the
    // search's starting assignment — and the wire keeps them apart so a later
    // warm start cannot silently move the objective's origin.
    const plan = planOf();
    const spawn = spawnOf(plan);
    const request = requestOf(plan, spawn);
    expect(request.baselineOffsets).toEqual(spawn.baselineOffsets);
    expect(request.fastHint).toEqual(spawn.baselineOffsets);
    expect(Object.keys(request.baselineOffsets).sort()).toEqual(
      request.slices.map((slice) => slice.key).sort(),
    );
  });

  it('keeps a weighted FF fallback and each finish inside the request horizon', () => {
    const typed = [
      {
        id: 'ff',
        predecessor: { scope: 'whole' as const, workItemId: 'A' },
        successor: { scope: 'whole' as const, workItemId: 'B' },
        type: 'FF' as const,
      },
    ];
    const plan = planOf({
      rows: [rowOf('A', null, null), rowOf('B', null, null)],
      edges: [],
      slices: [sliceOf('A', null, 1 / 48 + 1e-12), sliceOf('B', null, 0)],
      notBefore: new Map(),
      poolSizes: new Map(),
      typed,
    });
    const baselineOffsets = quantisedFastBaseline(
      plan.rows,
      plan.edges,
      plan.slices,
      plan.notBefore,
      plan.poolSizes,
      plan.reach,
      typed,
    );
    const request = requestOf(plan, spawnOf(plan, { baselineOffsets }));
    expect(request.edges).toEqual([
      {
        predecessorKey: sliceKey('A', null),
        successorKey: sliceKey('B', null),
        type: 'FF',
        startWeightUnits: 2,
      },
    ]);
    expect(request.baselineOffsets[sliceKey('B', null)]).toBe(2);
    expect(request.horizonUnits).toBe(2);
    for (const slice of request.slices) {
      expect(request.baselineOffsets[slice.key] + slice.durationUnits).toBeLessThanOrEqual(
        request.horizonUnits,
      );
    }
  });

  it('keeps the serial horizon when a deadline is already impossible at the floor', () => {
    const plan = planOf({
      rows: [rowOf('A', null, null)],
      edges: [],
      slices: [sliceOf('A', null, 2)],
      notBefore: new Map([['A', 3]]),
      poolSizes: new Map(),
      deadlines: new Map([['A', 1]]),
    });
    const request = requestOf(plan, spawnOf(plan));

    expect(request.slices).toMatchObject([
      { notBeforeUnits: 3 * SOLVER_QUANTUM, deadlineUnits: 2 * SOLVER_QUANTUM },
    ]);
    expect(request.horizonUnits).toBe(5 * SOLVER_QUANTUM);
  });

  it('changes exactly one field between the two objectives', () => {
    // PRI and Time are two runs over one canonical input. Anything else that
    // differed would be two plans being compared rather than two objectives.
    const plan = planOf();
    const spawn = spawnOf(plan);
    const pri = buildSolverRequest(plan, 'pri', spawn);
    const time = buildSolverRequest(plan, 'time', spawn);
    if (!pri.ok || !time.ok) throw new Error('expected two requests');
    expect(pri.request.objective).toBe('pri');
    expect(time.request.objective).toBe('time');
    expect({ ...pri.request, objective: 'time' }).toEqual(time.request);
  });

  it('defaults the stage split to the constant and refuses one that is not a split', () => {
    expect(requestOf(planOf()).stageBudgetSplit).toEqual(STAGE_BUDGET_SPLIT);
    const plan = planOf();
    expect(() =>
      buildSolverRequest(plan, 'pri', spawnOf(plan, { stageBudgetSplit: [0.5, 0.25, 0.15] })),
    ).toThrow('does not spend the budget exactly once');
  });

  it('returns the pre-spawn failure instead of a request, rather than throwing', () => {
    // A horizon past CP-SAT's own variable domain. The token is what the cached
    // row records, so it is a value and not an exception.
    const long = sliceOf('A', 'design', 100_000_000);
    const plan = planOf({ rows: [rowOf('A', null, null)], edges: [], slices: [long] });
    const built = buildSolverRequest(plan, 'pri', {
      baselineOffsets: { [sliceKey('A', 'design')]: 0 },
      solverVersion: '0.4.0',
      budgetMs: 30_000,
    });
    expect(built.ok).toBe(false);
    if (built.ok) throw new Error('expected a refusal');
    expect(built.failure).toBe('horizon-overflow');
  });

  it('refuses a baseline offset for a slice the request does not name', () => {
    // The direction `preflightSolverRequest` does not check: it throws on a
    // slice with no baseline, and this is a baseline with no slice. `fastHint`
    // is the solver's starting assignment, so a stale key is a hint about a
    // variable the model does not have.
    const plan = planOf();
    const stale = { ...baselineOf(plan), [sliceKey('A', 'gone')]: 0 };
    expect(() =>
      buildSolverRequest(plan, 'pri', spawnOf(plan, { baselineOffsets: stale })),
    ).toThrow('which this request has no slice for');
  });

  it('groups before it work packages, so a slice for a parent is refused as a plan fault', () => {
    // Ordering, not a new rule: `groupSlicesByLeaf` owns this refusal. Run the
    // grouping after the projection and the same slice is keyed first and
    // refused later by a message about positions in a group.
    const plan = planOf({ slices: [...slices, sliceOf('P', 'dev', 1)] });
    expect(() =>
      buildSolverRequest(plan, 'pri', {
        baselineOffsets: {},
        solverVersion: '0.4.0',
        budgetMs: 30_000,
      }),
    ).toThrow('slice for P, which is not a leaf of this work package');
  });

  it('computes durations as Fast does — null days zero, real days divided', () => {
    // A null `days` crosses as zero units, never as the Gantt's assumed
    // two-workday span (96 units), and 6 days across 3 people is 2 workdays,
    // which undivided would be 288.
    //
    // Proof: `durationOf` answering `ASSUMED_SLICE_WORKDAYS` for null days
    // again made this fail on `- 0 / + 96` for the `assumed` slice; watched
    // 2026-09-27.
    const plan = planOf({
      rows: [rowOf('A', null, null)],
      edges: [],
      slices: [
        sliceOf('A', 'assumed', null, { width: 3 }),
        sliceOf('A', 'measured', 6, { width: 3 }),
      ],
    });
    expect(requestOf(plan).slices.map((slice) => slice.durationUnits)).toEqual([
      0,
      2 * SOLVER_QUANTUM,
    ]);
  });

  it('draws a different graph under each reach, from identical rows', () => {
    // 2.6's third case. `A` has two steps and nobody estimated its first, so
    // `anchor-slice` leaves from `dev` while `whole-item` leaves from the last
    // slice — which here is also `dev`, so the pair that tells them apart is
    // the one where the reached slice is NOT the last.
    const rowsAB: readonly PlannedRow[] = [rowOf('A', null, null), rowOf('B', null, null)];
    const slicesAB: readonly Slice[] = [
      sliceOf('A', 'design', null),
      sliceOf('A', 'dev', 3),
      sliceOf('A', 'qa', null),
      sliceOf('B', 'dev', 2),
    ];
    const under = (reach: SolverRequestPlan['reach']) =>
      requestOf(planOf({ rows: rowsAB, slices: slicesAB, reach, poolSizes: new Map() })).edges.map(
        (edge) => `${edge.predecessorKey}->${edge.successorKey}`,
      );
    expect(under('whole-item')).not.toEqual(under('anchor-slice'));
    expect(under('whole-item')).toContain(`${sliceKey('A', 'qa')}->${sliceKey('B', 'dev')}`);
    expect(under('anchor-slice')).toContain(`${sliceKey('A', 'dev')}->${sliceKey('B', 'dev')}`);
  });

  it('resolves priority as a nearest-ancestor override, in both numeric directions', () => {
    // 2.6's fourth case and its watched red. Three leaves resolving to 5, 1 and
    // 7: leaf 5 under parent 1, leaf 1 under parent 5, and a null leaf under
    // parent 7 under grandparent 3. Distinct {1,5,7} dense-ranks to 3/2/1.
    //
    // **Watched red, 2026-09-04 on h2puni:** the import replaced by an inline
    // minimum-across-ancestors resolver gives 155 pass / 1 fail, this case.
    //
    // **What is observable here is the WEIGHT, not the priority**, and that
    // bounds what the red can prove. Under the minimum rule the three resolve
    // to 1, 1 and 3 instead of 5, 1 and 7, which also collapses the distinct
    // set from {1,5,7} to {1,3} — so the rank every leaf gets is recomputed and
    // no single entry of the vector can be read as one leaf's resolution. 2.6
    // promises "the first and third cases must fail"; that is a statement about
    // `priorityByLeaf`'s output, and through the dense rank it becomes one
    // failure of the whole vector. The resolver's own directional proof is
    // `libs/wbs/domain/domain`'s; what this asserts is that the builder IMPORTS it.
    const tree: readonly PlannedRow[] = [
      rowOf('p1', null, 1),
      rowOf('L1', 'p1', 5),
      rowOf('p5', null, 5),
      rowOf('L2', 'p5', 1),
      rowOf('g', null, 3),
      rowOf('p7', 'g', 7),
      rowOf('L3', 'p7', null),
    ];
    const leafSlices: readonly Slice[] = ['L1', 'L2', 'L3'].map((id) => sliceOf(id, 'dev', 1));
    const built = requestOf(
      planOf({ rows: tree, edges: [], slices: leafSlices, poolSizes: new Map() }),
    );
    expect(built.slices.map((slice) => slice.priorityWeight)).toEqual([2, 3, 1]);
  });

  it('weighs an unprioritised leaf 0, which is absence and not a low rank', () => {
    // The rest of 2.6's fourth case, separated because 0 is produced by a
    // different path: `priorityByLeaf` omits the leaf entirely and
    // `priorityWeightOf` reads that absence as 0. A plan where nobody set a
    // priority gives every slice 0, and no dense rank exists at all.
    const plan = planOf({
      rows: [rowOf('A', null, null)],
      edges: [],
      slices: [sliceOf('A', 'dev', 1)],
    });
    expect(requestOf(plan).slices.map((slice) => slice.priorityWeight)).toEqual([0]);
  });

  it('refuses a canonical input with no slices at all', () => {
    // `slices` is `minItems: 1`: a plan with no slices allocates nothing and
    // spawns nothing, so an empty array is a request this builder would have
    // written against the schema it validates with.
    const plan = planOf({ rows: [rowOf('A', null, null)], edges: [], slices: [] });
    expect(() =>
      buildSolverRequest(plan, 'pri', {
        baselineOffsets: {},
        solverVersion: '0.4.0',
        budgetMs: 30_000,
      }),
    ).toThrow('no slices');
  });
});

it('a 480-minute slice and a one-day slice send equal durationUnits', () => {
  const durations = [
    chargedWorkdaysOf(
      'minutes',
      { optimistic: 480, realistic: 480, pessimistic: 480 },
      DEFAULT_ESTIMATE_RULE,
      NO_ALLOWANCE,
    ),
    1,
  ];
  const requests = durations.map((days) =>
    requestOf(
      planOf({
        rows: [rowOf('A', null, null)],
        edges: [],
        slices: [sliceOf('A', 'agent', days)],
        notBefore: new Map(),
        poolSizes: new Map(),
      }),
    ),
  );
  expect(requests[0].slices[0].durationUnits).toBe(48);
  expect(requests[0].slices[0].durationUnits).toBe(requests[1].slices[0].durationUnits);
});
