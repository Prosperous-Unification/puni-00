import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { encodeOptimizedResult } from '@wbs/contracts/solver/optimized-result';
import type { CapturedScheduleAsk, LiveScheduleAsk, ScheduleAsk, ScheduleRead } from '@wbs/core';
import { readChain, scheduleInputOfCaptured, SharedPeopleReader } from '@wbs/core';
import { SavedPlanResource } from '@wbs/core/module/saved-plans/saved-plan.resource';
import { SavedPlanService } from '@wbs/core/module/saved-plans/saved-plans.feature';
import { scheduleResolved } from '@wbs/domain';
import { schedule, sliceKey } from '@wbs/domain';
import { canonicalScheduleInput } from '@wbs/domain/canonical-schedule-input';
import { createScheduler } from '@wbs/runtime-portable';
import { afterEach, beforeEach, describe, expect, it, spyOn } from 'bun:test';
import { sql } from 'drizzle-orm';

import { capturedOptimizationReaderOf } from './captured-optimization-reader';
import {
  ChainSnapshotRepository,
  createChainSnapshotStore,
  createLivePlanStore,
  readChainSnapshotIn,
} from './chain-snapshot';
import { drizzleReadTransaction, openConnection, openDatabase, openReadOnlyConnection } from './db';
import { DirectoryRepository } from './directory';
import { DrizzleEventLogStore } from './event-log';
import { OPEN } from './gate';
import { reserveSolverSlot } from './optimization-admission';
import { allocateGeneration } from './optimization-generation';
import { readGeneration } from './optimization-generation';
import { storeOptimizedOutcomeAndRecord } from './optimized-outcome';
import { createReadSnapshotLifetime } from './read-snapshot-lifetime';
import { SavedPlanRepository } from './saved-plan';
import { SavedPlanCaptureRepository } from './saved-plan-capture';
import { scheduleInputHash } from './schedule-input-hash';
import {
  eventLog,
  optimizationGeneration,
  optimizedScheduleCache,
  solverQueue,
  solverSlot,
} from './schema';
import { StepParallelRepository } from './step-parallel';
import { seedPackageParent } from './testing/legacy-package-parent';
import { nodeDigest } from './testing/node-digest';
import { openSpaceDatabase } from './testing/space-database';
import { activateTestStepBlockages } from './testing/step-blockage-activation';
import { WorkPackageRepository } from './work-package';
import { WorkPackageRankRepository } from './work-package-rank';

let dir: string;
let path: string;
let closed: number;
const principal = { id: 'ada' };
const admitted = {
  principal: { id: 'ada' },
  kind: 'scoped',
  scope: { cap: null, organizationId: 'org-a', userId: 'ada', role: 'member' },
} as const;
const fast = createScheduler(
  (rows, edges, slices, floors, pools, reach, deadlines, typed, elsewhere) =>
    schedule(rows, edges, slices, floors, pools, reach, deadlines, typed, undefined, elsewhere),
  scheduleResolved,
);

function write(statement: string): void {
  const client = openDatabase(path);
  try {
    client.run(statement);
  } finally {
    client.close();
  }
}

beforeEach(async () => {
  dir = mkdtempSync(join(tmpdir(), 'wbs-chain-'));
  path = await openSpaceDatabase(dir);
  closed = 0;
  write("UPDATE organization SET shared_people = 1 WHERE id = 'org-a'");
  write("UPDATE organization_activation SET state = 'activated', activated_at = 1");
  for (const personId of ['ana', 'ben']) {
    write(`INSERT INTO person (id, name) VALUES ('${personId}', '${personId}')`);
    write(
      `INSERT INTO person_organization (resource_id, organization_id, name) VALUES ('${personId}', 'org-a', '${personId}')`,
    );
  }
  for (const [workPackageId, people] of [
    ['a1', ['ana']],
    ['a2', ['ana', 'ben']],
    ['a3', ['ben']],
  ] as const) {
    const projectId = 'project-' + workPackageId;
    seedPackageParent(path, 'org-a', projectId);
    write(
      `UPDATE work_package SET project_id = '${projectId}', start_date = '2026-10-05', estimate_rounding = 'exact' WHERE id = '${workPackageId}'`,
    );
    write(
      `INSERT INTO work_item (id, work_package_id, position, name) VALUES ('${workPackageId}', '${workPackageId}', 10, '${workPackageId}')`,
    );
    for (const [index, personId] of people.entries()) {
      const stepId = `${workPackageId}-s${String(index)}`;
      const position = String(index * 10);
      write(
        `INSERT INTO step_definition (id,organization_id,code,name,estimate_unit,default_allowance_bps,position,defined_at_scope_kind,defined_at_scope_id,origin) VALUES ('${stepId}','org-a','${stepId}','${stepId}','workdays',0,${position},'project','${projectId}','authored')`,
      );
      write(
        `INSERT INTO step_binding (id,organization_id,scope_kind,scope_id,step_id,position,origin) VALUES ('binding-${stepId}','org-a','project','${projectId}','${stepId}',${position},'authored')`,
      );
      write(
        `INSERT INTO work_package_step (work_package_id,step_id,estimate_unit,allowance_bps,allowance_revision) VALUES ('${workPackageId}','${stepId}','workdays',0,0)`,
      );
      write(
        `INSERT INTO estimate (work_item_id, step_id, optimistic, realistic, pessimistic) VALUES ('${workPackageId}', '${stepId}', 1, 1, 1)`,
      );
      write(
        `INSERT INTO assignment (work_item_id, step_id, person_id) VALUES ('${workPackageId}', '${stepId}', '${personId}')`,
      );
    }
  }
  write("UPDATE work_item SET start_no_earlier_than = '2026-10-07' WHERE id = 'a3'");
});

afterEach(() => {
  rmSync(dir, { recursive: true, force: true });
});

function snapshots(
  afterFirstRead = () => Promise.resolve(),
  afterAuthority = () => Promise.resolve(),
): ChainSnapshotRepository {
  return new ChainSnapshotRepository(
    {
      openConnection: () => {
        const connection = openReadOnlyConnection(path);
        return {
          db: connection.db,
          close: () => {
            connection.db.run(sql`BEGIN`);
            connection.db.run(sql`ROLLBACK`);
            closed++;
            connection.close();
          },
        };
      },
      activeOrganizationOf: () => async () => {
        await afterAuthority();
        return 'org-a';
      },
      now: Date.now,
      optimization: { contractVersion: '17+0.3.0', budgetMs: 1000, now: () => 100 },
      schedulerOf: (readCaptured) =>
        createScheduler(
          (rows, edges, slices, floors, pools, reach, deadlines, typed, elsewhere) =>
            schedule(
              rows,
              edges,
              slices,
              floors,
              pools,
              reach,
              deadlines,
              typed,
              undefined,
              elsewhere,
            ),
          scheduleResolved,
          readCaptured === undefined
            ? undefined
            : {
                readCaptured,
                readLive: () => {
                  throw new Error('live read inside snapshot');
                },
              },
        ),
    },
    { afterFirstRead },
  );
}

async function start(reader = new SharedPeopleReader(snapshots())) {
  const answer = await reader.read('a3', principal);
  if (
    !answer.ok ||
    answer.value.kind !== 'scheduled' ||
    answer.value.scheduled.kind !== 'scheduled'
  )
    throw new Error('expected scheduled chain');
  return answer.value.scheduled.fast.slices.get(sliceKey('a3', 'a3-s0'))?.earliestStart;
}

function savedService(chain: SharedPeopleReader) {
  return new SavedPlanService({
    digest: nodeDigest,
    newId: () => 'saved-chain',
    now: () => 100,
    resource: new SavedPlanResource({
      digest: nodeDigest,
      capture: new SavedPlanCaptureRepository({ openConnection: () => openConnection(path) }),
      plans: new SavedPlanRepository({ openConnection: () => openConnection(path) }),
    }),
    scheduler: fast,
    captureSharedPlan: async (workPackageId, _access, snapshotOpened) => {
      snapshotOpened?.();
      const answer = await chain.read(workPackageId, principal);
      if (!answer.ok) throw new Error(answer.refusal);
      return answer.value;
    },
  });
}

async function failureOf(operation: Promise<unknown>): Promise<Error> {
  try {
    await operation;
  } catch (failure) {
    if (!(failure instanceof Error)) throw failure;
    return failure;
  }
  throw new Error('expected operation to throw');
}

describe('the chain snapshot', () => {
  it('shared runtime selects mode within its authorized snapshot', async () => {
    expect(await start()).toBe(3);
    write("UPDATE organization SET shared_people = 0 WHERE id = 'org-a'");
    const isolated = await new SharedPeopleReader(snapshots()).read('a3', principal);
    if (!isolated.ok || isolated.value.kind !== 'scheduled') throw new Error('expected isolated');
    expect(isolated.value.influencers).toEqual([]);
    expect(canonicalScheduleInput(isolated.value.input)).toBe(
      canonicalScheduleInput(scheduleInputOfCaptured(isolated.value.reads)),
    );
    expect(await start()).toBe(2);
    write("UPDATE organization SET shared_people = 1 WHERE id = 'org-a'");
    write('DROP TRIGGER organization_activation_no_revert');
    write("UPDATE organization_activation SET state = 'pre_activation', activated_at = NULL");
    const legacy = await new SharedPeopleReader(snapshots()).read('a3', principal);
    if (!legacy.ok || legacy.value.kind !== 'scheduled') throw new Error('expected legacy');
    expect(legacy.value.influencers).toEqual([]);
    expect(canonicalScheduleInput(legacy.value.input)).toBe(
      canonicalScheduleInput(isolated.value.input),
    );
  });

  it('resolves background reads from actual ownership and activation', async () => {
    const reader = new SharedPeopleReader(snapshots());
    write("DELETE FROM organization_membership WHERE user_id = 'ada'");
    expect(await reader.read('a3', principal)).toEqual({ ok: false, refusal: 'not_a_member' });
    const shared = await reader.readWorkPackage('a3');
    if (shared.kind !== 'scheduled' || shared.scheduled.kind !== 'scheduled')
      throw new Error('expected shared');
    expect(shared.influencers.map((each) => each.workPackageId)).toEqual(['a1', 'a2']);
    expect(await reader.readWorkPackage('absent')).toEqual({ kind: 'not_found' });
    write('DROP TRIGGER work_package_organization_frozen_update');
    write(
      "UPDATE work_package_organization SET organization_id = 'org-b' WHERE resource_id = 'a3'",
    );
    // Keep abbreviation metadata coherent while the target parent belongs to the old owner.
    write(
      "UPDATE work_package_abbreviation SET namespace = 'org:org-b' WHERE work_package_id = 'a3'",
    );
    expect((await failureOf(reader.readWorkPackage('a3'))).message).toContain(
      'settings target parent is absent, malformed or foreign',
    );
    write(
      "UPDATE work_package_organization SET organization_id = 'org-a' WHERE resource_id = 'a3'",
    );
    write(
      "UPDATE work_package_abbreviation SET namespace = 'org:org-a' WHERE work_package_id = 'a3'",
    );
    write('DROP TRIGGER organization_activation_no_revert');
    write("UPDATE organization_activation SET state = 'pre_activation', activated_at = NULL");
    const legacy = await reader.readWorkPackage('a3');
    if (legacy.kind !== 'scheduled') throw new Error('expected legacy');
    expect(legacy.influencers).toEqual([]);
    expect(canonicalScheduleInput(legacy.input)).toBe(
      canonicalScheduleInput(scheduleInputOfCaptured(legacy.reads)),
    );
  });

  it('refuses corrupt mode and broken background ownership', async () => {
    const reader = new SharedPeopleReader(snapshots());
    expect(await start(reader)).toBe(3);
    const client = openDatabase(path);
    try {
      client.run('PRAGMA ignore_check_constraints = ON');
      client.run("UPDATE organization SET shared_people = 7 WHERE id = 'org-a'");
    } finally {
      client.close();
    }
    expect((await failureOf(reader.read('a3', principal))).message).toContain(
      'invalid stored shared_people',
    );
    expect((await failureOf(reader.readWorkPackage('a3'))).message).toContain(
      'invalid stored shared_people',
    );
    write("UPDATE organization SET shared_people = 1 WHERE id = 'org-a'");
    write('DROP TRIGGER work_package_organization_frozen_delete');
    write("DELETE FROM work_package_organization WHERE resource_id = 'a3'");
    // An unmapped root uses the legacy namespace; ownership itself is the injected fault.
    write("UPDATE work_package_abbreviation SET namespace = 'legacy' WHERE work_package_id = 'a3'");
    expect((await failureOf(reader.readWorkPackage('a3'))).message).toContain(
      'settings organization mapping is absent or malformed',
    );
  });

  it('borrows staged mode without committing or closing the caller transaction', async () => {
    const connection = openConnection(path);
    const transaction = drizzleReadTransaction(connection.db);
    const lifetime = createReadSnapshotLifetime();
    transaction.begin();
    try {
      connection.db.run(sql`UPDATE organization SET shared_people = 0 WHERE id = 'org-a'`);
      const readable = await new WorkPackageRepository(connection.db, OPEN).listForInOrganization(
        'ada',
        'org-a',
      );
      const snapshot = await readChainSnapshotIn(
        connection.db,
        { kind: 'scoped', scope: { organizationId: 'org-a' } },
        readable,
        'a3',
        { schedulerOf: () => fast },
        lifetime,
      );
      const isolated = await readChain(snapshot, 'a3');
      if (isolated.kind !== 'scheduled') throw new Error('expected isolated staged read');
      expect(isolated.influencers).toEqual([]);
      expect(canonicalScheduleInput(isolated.input)).toBe(
        canonicalScheduleInput(scheduleInputOfCaptured(isolated.reads)),
      );
      lifetime.expire();
      transaction.rollback();
      expect(await start()).toBe(3);
    } finally {
      lifetime.expire();
      connection.close();
    }
  });

  it('refuses a broken work-package-owned readable dependency', async () => {
    const broken = spyOn(WorkPackageRepository.prototype, 'findInOrganization').mockResolvedValue(
      null,
    );
    try {
      expect(
        (await failureOf(new SharedPeopleReader(snapshots()).readWorkPackage('a3'))).message,
      ).toContain('rank names an unreadable work package');
      expect(closed).toBe(1);
    } finally {
      broken.mockRestore();
    }
  });

  it('never materializes upstream assignments for isolated or legacy targets', async () => {
    write("UPDATE organization SET shared_people = 0 WHERE id = 'org-a'");
    const original = Object.getOwnPropertyDescriptor(
      DirectoryRepository.prototype,
      'assignmentsInWorkPackage',
    )?.value as DirectoryRepository['assignmentsInWorkPackage'];
    const blocked = spyOn(
      DirectoryRepository.prototype,
      'assignmentsInWorkPackage',
    ).mockImplementation(function (this: DirectoryRepository, workPackageId) {
      if (workPackageId !== 'a3') throw new Error('upstream isolated assignment read');
      return original.call(this, workPackageId);
    });
    try {
      expect(await start()).toBe(2);
      const background = await new SharedPeopleReader(snapshots()).readWorkPackage('a3');
      expect(background.kind).toBe('scheduled');
      write('DROP TRIGGER organization_activation_no_revert');
      write("UPDATE organization_activation SET state = 'pre_activation', activated_at = NULL");
      expect(await start()).toBe(2);
      expect((await new SharedPeopleReader(snapshots()).readWorkPackage('a3')).kind).toBe(
        'scheduled',
      );
    } finally {
      blocked.mockRestore();
    }
  });

  it('never lists organization work packages or ranks for isolated or legacy targets', async () => {
    write("UPDATE organization SET shared_people = 0 WHERE id = 'org-a'");
    const blocked = ['list', 'listFor', 'listForInOrganization'].map((method) =>
      spyOn(WorkPackageRepository.prototype, method as 'list').mockImplementation(() => {
        throw new Error('isolated work package list');
      }),
    );
    const rank = spyOn(WorkPackageRankRepository.prototype, 'orderIn').mockImplementation(() => {
      throw new Error('isolated rank list');
    });
    try {
      expect(await start()).toBe(2);
      expect((await new SharedPeopleReader(snapshots()).readWorkPackage('a3')).kind).toBe(
        'scheduled',
      );
      write('DROP TRIGGER organization_activation_no_revert');
      write("UPDATE organization_activation SET state = 'pre_activation', activated_at = NULL");
      expect(await start()).toBe(2);
      expect((await new SharedPeopleReader(snapshots()).readWorkPackage('a3')).kind).toBe(
        'scheduled',
      );
    } finally {
      for (const blockedList of blocked) blockedList.mockRestore();
      rank.mockRestore();
    }
  });

  it('reads mode on the authorized connection before a concurrent authority-bound edit', async () => {
    let edited = false;
    const reader = new SharedPeopleReader(
      snapshots(undefined, () => {
        if (!edited) {
          edited = true;
          write("UPDATE organization SET shared_people = 0 WHERE id = 'org-a'");
        }
        return Promise.resolve();
      }),
    );
    expect(await start(reader)).toBe(3);
    expect(await start()).toBe(2);
  });

  it('keeps background mode assignments and dates coherent and closes on throw', async () => {
    let edited = false;
    const reader = new SharedPeopleReader(
      snapshots(() => {
        if (!edited) {
          edited = true;
          write("UPDATE organization SET shared_people = 0 WHERE id = 'org-a'");
          write("UPDATE assignment SET person_id = 'ben' WHERE work_item_id = 'a1'");
          write("UPDATE work_package SET start_date = '2026-10-12' WHERE id = 'a2'");
        }
        return Promise.resolve();
      }),
    );
    const shared = await reader.readWorkPackage('a3');
    if (shared.kind !== 'scheduled' || shared.scheduled.kind !== 'scheduled')
      throw new Error('expected shared background');
    expect(shared.scheduled.fast.slices.get(sliceKey('a3', 'a3-s0'))?.earliestStart).toBe(3);
    expect(closed).toBe(1);
    const broken = new SharedPeopleReader(
      snapshots(() => {
        throw new Error('background capture fault');
      }),
    );
    expect((await failureOf(broken.readWorkPackage('a3'))).message).toContain(
      'background capture fault',
    );
    expect(closed).toBe(2);
  });

  it('refuses writes through the production read-only factory', async () => {
    const store = createChainSnapshotStore({
      dbPath: path,
      schedulerOf: () => fast,
      now: Date.now,
      activeOrganizationOf: (db) => async () => {
        db.run(sql`UPDATE work_package SET name = 'unsafe' WHERE id = 'a4'`);
        return Promise.resolve('org-a');
      },
    });
    expect(
      (await failureOf(store.withSnapshot(principal, 'a3', () => ({ kind: 'not_found' })))).cause,
    ).toMatchObject({ code: 'SQLITE_READONLY' });
    const client = openDatabase(path);
    try {
      expect(client.query("SELECT name FROM work_package WHERE id = 'a4'").get()).toEqual({
        name: 'a4',
      });
    } finally {
      client.close();
    }
  });

  it('refuses a borrowed capture capability outside its readable work package list', async () => {
    expect(
      (
        await failureOf(
          snapshots().withSnapshot(principal, 'a3', (snapshot) =>
            snapshot.capturePlan('b1').then(() => ({ kind: 'not_found' as const })),
          ),
        )
      ).message,
    ).toContain('chain capture names an unreadable work package');
    expect(closed).toBe(1);
  });

  it('throws when rank and its trusted readable-list dependency disagree', async () => {
    const broken = spyOn(
      WorkPackageRepository.prototype,
      'listForInOrganization',
    ).mockResolvedValue([]);
    try {
      expect(
        (await failureOf(snapshots().withSnapshot(principal, 'a3', () => ({ kind: 'not_found' }))))
          .message,
      ).toContain('rank names an unreadable work package');
      expect(closed).toBe(1);
    } finally {
      broken.mockRestore();
    }
  });

  it('throws when its trusted capture dependency loses a ranked work package', async () => {
    const broken = spyOn(WorkPackageRepository.prototype, 'findInOrganization').mockResolvedValue(
      null,
    );
    try {
      expect(
        (await failureOf(new SharedPeopleReader(snapshots()).read('a3', principal))).message,
      ).toContain('ranked work package disappeared inside its snapshot');
      expect(closed).toBe(1);
    } finally {
      broken.mockRestore();
    }
  });

  it('schedules transitive bookings and closes with no runtime writes', async () => {
    expect(await start()).toBe(3);
    expect(closed).toBe(1);
    const client = openDatabase(path);
    try {
      for (const table of ['optimization_generation', 'solver_slot', 'solver_queue', 'event_log'])
        expect(client.query(`SELECT * FROM ${table}`).all()).toEqual([]);
    } finally {
      client.close();
    }
  });

  it('keeps concurrent rank, assignment and date edits outside its snapshot', async () => {
    let edited = false;
    const reader = new SharedPeopleReader(
      snapshots(() => {
        if (edited) return Promise.resolve();
        edited = true;
        write("UPDATE organization SET shared_people = 0 WHERE id = 'org-a'");
        write("UPDATE assignment SET person_id = 'ben' WHERE work_item_id = 'a1'");
        write("UPDATE work_package SET start_date = '2026-10-12' WHERE id = 'a2'");
        write(
          "INSERT INTO work_package_rank (work_package_id, organization_id, position, created_at, created_by) VALUES ('a3', 'org-a', 1, 1, 'ada')",
        );
        return Promise.resolve();
      }),
    );
    expect(await start(reader)).toBe(3);
    expect(await start()).toBe(2);
    expect(closed).toBe(2);
  });

  it('selects cache publication from the same snapshot and never calls live admission', async () => {
    write(
      "UPDATE work_package SET optimization_enabled = 1, schedule_engine = 'optimized' WHERE id = 'a1'",
    );
    write("UPDATE work_item SET start_no_earlier_than = '2026-10-06' WHERE id = 'a2'");
    write("UPDATE work_item SET start_no_earlier_than = '2026-10-08' WHERE id = 'a3'");
    let published = false;
    const capture = new SavedPlanCaptureRepository({ openConnection: () => openConnection(path) });
    const reads = await capture.readPlanInput('a1');
    if (reads === null) throw new Error('missing influencer');
    const input = scheduleInputOfCaptured(reads);
    const planned = schedule(
      input.rows,
      input.edges,
      input.slices,
      new Map([['a1', 1]]),
      input.poolSizes,
      input.reach,
      input.deadlines,
      input.typed,
    );
    const reader = new SharedPeopleReader(
      snapshots(() => {
        if (published) return Promise.resolve();
        published = true;
        const connection = openConnection(path);
        try {
          const inputHash = scheduleInputHash(input);
          const generation = allocateGeneration(connection.db, 'a1', '17+0.3.0', inputHash, 1);
          connection.db
            .insert(optimizedScheduleCache)
            .values({
              workPackageId: 'a1',
              inputHash,
              generation,
              contractVersion: '17+0.3.0',
              budgetMs: 1000,
              objective: 'pri',
              status: 'ok',
              failureReason: null,
              createdAt: 1,
              resultJson: JSON.stringify(
                encodeOptimizedResult({
                  publication: 'solver',
                  objectiveValues: {
                    makespan: { value: 5, stageValue: 5, bound: 5, status: 'optimal' },
                    priority: { value: 0, stageValue: 0, bound: 0, status: 'optimal' },
                    movement: { value: 0, stageValue: 0, bound: 0, status: 'optimal' },
                  },
                  schedule: planned,
                }),
              ),
            })
            .run();
        } finally {
          connection.close();
        }
        return Promise.resolve();
      }),
    );
    expect(await start(reader)).toBe(3);
    expect(await start()).toBe(4);
    expect(closed).toBe(2);
    write(
      "UPDATE optimized_schedule_cache SET status = 'failed', failure_reason = 'timeout', result_json = NULL WHERE work_package_id = 'a1'",
    );
    expect(await start()).toBe(3);
  });

  it('stores an eligible old shared result only at H1 and never serves it for captured H2', async () => {
    write(
      "UPDATE work_package SET optimization_enabled = 1, schedule_engine = 'optimized' WHERE id = 'a3'",
    );
    const chain = new SharedPeopleReader(snapshots());
    const capture = async () => {
      const observed = await chain.read('a3', principal);
      if (
        !observed.ok ||
        observed.value.kind !== 'scheduled' ||
        observed.value.scheduled.kind !== 'scheduled'
      )
        throw new Error('expected captured shared target');
      return { input: observed.value.input, scheduled: observed.value.scheduled };
    };
    const first = await capture();
    const h1 = scheduleInputHash(first.input);
    const connection = openConnection(path);
    try {
      const db = connection.db;
      const generation = allocateGeneration(db, 'a3', '17+0.3.0', h1, 1);
      const admission = reserveSolverSlot(db, {
        workPackageId: 'a3',
        contractVersion: '17+0.3.0',
        generation,
        objective: 'pri',
        budgetMs: 1000,
        ownerId: 'coordinator-a',
        attemptToken: 'h1-attempt',
        now: 2,
      });
      if (admission.kind !== 'reserved') throw new Error(`unexpected admission ${admission.kind}`);

      write("UPDATE estimate SET realistic = 4 WHERE work_item_id = 'a1'");
      const second = await capture();
      const h2 = scheduleInputHash(second.input);
      expect(h2).not.toBe(h1);
      expect(second.scheduled.fast.slices.get(sliceKey('a3', 'a3-s0'))?.earliestStart).not.toBe(
        first.scheduled.fast.slices.get(sliceKey('a3', 'a3-s0'))?.earliestStart,
      );
      expect(readGeneration(db, 'a3', '17+0.3.0')).toMatchObject({ generation, inputHash: h1 });
      const state = () => ({
        generations: db.select().from(optimizationGeneration).all(),
        cache: db.select().from(optimizedScheduleCache).all(),
        slots: db.select().from(solverSlot).all(),
        queue: db.select().from(solverQueue).all(),
        events: db.select().from(eventLog).all(),
      });
      const beforeLookup = state();
      const current = await capture();
      expect(scheduleInputHash(current.input)).toBe(h2);
      expect(current.scheduled.optimization?.variants.pri).toEqual({ state: 'pending' });
      expect(current.scheduled.optimization?.schedules.pri).toBeNull();
      expect(state()).toEqual(beforeLookup);

      const outcome = {
        claim: {
          workPackageId: 'a3',
          contractVersion: '17+0.3.0',
          generation,
          objective: 'pri' as const,
          budgetMs: 1000,
          ownerId: 'coordinator-a',
          attemptToken: admission.attemptToken,
        },
        inputHash: h1,
        admittedCancelEpoch: admission.admittedCancelEpoch,
        outcome: {
          kind: 'ok' as const,
          result: {
            publication: 'solver' as const,
            objectiveValues: {
              makespan: { value: 5, stageValue: 5, bound: 5, status: 'optimal' as const },
              priority: { value: 0, stageValue: 0, bound: 0, status: 'optimal' as const },
              movement: { value: 0, stageValue: 0, bound: 0, status: 'optimal' as const },
            },
            schedule: first.scheduled.fast,
          },
        },
        now: 3,
      };
      const events = new DrizzleEventLogStore(db, OPEN);
      const published = storeOptimizedOutcomeAndRecord(db, events, outcome);
      if (published.result !== 'stored' || published.recorded === undefined)
        throw new Error(`unexpected publication ${published.result}`);
      expect(published.result).toBe('stored');
      expect(published.event).toEqual({
        type: 'schedule_optimized',
        workPackageId: 'a3',
        generation,
        inputHash: h1,
        objective: 'pri',
        contractVersion: '17+0.3.0',
        budgetMs: 1000,
      });
      expect(storeOptimizedOutcomeAndRecord(db, events, outcome).result).toBe('already-recorded');
      const afterPublication = state();
      expect(afterPublication.cache.map((row) => row.inputHash)).toEqual([h1]);
      expect(afterPublication.events).toHaveLength(1);
      expect(await events.rangeSince('work-package:a3', -1)).toEqual([published.recorded]);
      expect(readGeneration(db, 'a3', '17+0.3.0')).toMatchObject({ generation, inputHash: h1 });
      const lookup = capturedOptimizationReaderOf(db, {
        contractVersion: '17+0.3.0',
        budgetMs: 1000,
        now: () => 100,
      });
      const oldKey = lookup({
        workPackageId: 'a3',
        objective: 'pri',
        input: first.input,
        enabled: true,
      });
      expect(oldKey.inputHash).toBe(h1);
      expect(oldKey.variants.pri).toEqual({ state: 'ready', proof: 'proven' });
      expect(oldKey.schedules.pri).toEqual(first.scheduled.fast);
      const old = new SharedPeopleReader(snapshots());
      const h2Observed = await old.read('a3', principal);
      if (
        !h2Observed.ok ||
        h2Observed.value.kind !== 'scheduled' ||
        h2Observed.value.scheduled.kind !== 'scheduled'
      )
        throw new Error('expected H2 target');
      expect(scheduleInputHash(h2Observed.value.input)).toBe(h2);
      expect(h2Observed.value.scheduled.optimization?.variants.pri).toEqual({ state: 'pending' });
      expect(h2Observed.value.scheduled.optimization?.schedules.pri).toBeNull();
      expect(state()).toEqual(afterPublication);
    } finally {
      connection.close();
    }
  });

  it('refuses removed membership and foreign targets without naming them', async () => {
    const reader = new SharedPeopleReader(snapshots());
    expect(await reader.read('b1', principal)).toEqual({ ok: true, value: { kind: 'not_found' } });
    write("DELETE FROM organization_membership WHERE user_id = 'ada'");
    expect(await reader.read('a3', principal)).toEqual({ ok: false, refusal: 'not_a_member' });
    expect(closed).toBe(2);
  });

  it('keeps pending target optimization absent under the saved S4 policy', async () => {
    write(
      "UPDATE work_package SET optimization_enabled = 1, schedule_engine = 'optimized' WHERE id = 'a3'",
    );
    const saved = savedService(new SharedPeopleReader(snapshots()));
    const written = await saved.save({
      workPackageId: 'a3',
      createdBy: 'Ada',
      createdById: 'ada',
      access: admitted,
    });
    expect(written.outcome).toBe('saved');
    if (written.outcome !== 'saved') throw new Error('expected saved target');
    expect(written.record.schedule).toEqual({ present: false, absentReason: 'pending' });
    const client = openDatabase(path);
    try {
      for (const table of ['optimization_generation', 'solver_slot', 'solver_queue', 'event_log'])
        expect(client.query(`SELECT * FROM ${table}`).all()).toEqual([]);
    } finally {
      client.close();
    }
  });

  it('keeps an unrepresentable shared target infeasible under the saved S4 policy', async () => {
    write(
      "UPDATE estimate SET optimistic = 80000000, realistic = 80000000, pessimistic = 80000000 WHERE work_item_id = 'a3'",
    );
    const written = await savedService(new SharedPeopleReader(snapshots())).save({
      workPackageId: 'a3',
      createdBy: 'Ada',
      createdById: 'ada',
      access: admitted,
    });
    if (written.outcome !== 'saved') throw new Error('expected saved target');
    expect(written.record.schedule).toEqual({ present: false, absentReason: 'infeasible' });
  });

  it('uses ranked ties before the unranked tail', async () => {
    write(
      "INSERT INTO work_package_rank (work_package_id, organization_id, position, created_at, created_by) VALUES ('a2', 'org-a', 10, 1, 'ada'), ('a1', 'org-a', 10, 1, 'ada')",
    );
    const answer = await new SharedPeopleReader(snapshots()).read('a3', principal);
    if (!answer.ok || answer.value.kind !== 'scheduled') throw new Error('expected target');
    expect(answer.value.influencers.map((each) => each.workPackageId)).toEqual(['a1', 'a2']);
    expect(await start()).toBe(3);
  });

  it('rejects a crossing assignee and captures only organization-local directory entries', async () => {
    write("INSERT INTO person (id, name) VALUES ('foreign', 'Foreign')");
    write(
      "INSERT INTO person_organization (resource_id, organization_id, name) VALUES ('foreign', 'org-b', 'Foreign')",
    );
    const reader = new SharedPeopleReader(snapshots());
    const answer = await reader.read('a3', principal);
    if (!answer.ok || answer.value.kind !== 'scheduled') throw new Error('expected target');
    expect(answer.value.reads.people.map((each) => each.id)).toEqual(['ana', 'ben']);
    write("UPDATE assignment SET person_id = 'foreign' WHERE work_item_id = 'a3'");
    expect((await failureOf(reader.read('a3', principal))).message).toContain(
      'references outside its organization',
    );
  });

  it('stores detached shared dates that survive upstream edits and deletion', async () => {
    const chain = new SharedPeopleReader(snapshots());
    const saved = savedService(chain);
    const written = await saved.save({
      workPackageId: 'a3',
      createdBy: 'Ada',
      createdById: 'ada',
      access: admitted,
    });
    expect(written.outcome).toBe('saved');
    if (written.outcome !== 'saved' || !written.record.schedule.present)
      throw new Error('expected saved dates');
    expect(written.record.schedule.body.bytes).toContain('"earliestStart":3');
    const current = await saved.workPackageCurrentPlan('a3', admitted);
    if (!current?.schedule.present) throw new Error('expected current dates');
    expect(JSON.stringify(current.schedule.body)).toContain('"earliestStart":3');
    const bytes = written.record.schedule.body.bytes;
    write("UPDATE estimate SET realistic = 9 WHERE work_item_id = 'a1'");
    write("DELETE FROM assignment WHERE work_item_id = 'a1'");
    write("DELETE FROM estimate WHERE work_item_id = 'a1'");
    write("DELETE FROM work_item WHERE work_package_id = 'a1'");
    write("DELETE FROM step_binding WHERE step_id = 'a1-s0'");
    write("DELETE FROM work_package_step WHERE work_package_id = 'a1'");
    write("DELETE FROM step_definition WHERE id = 'a1-s0'");
    write("DELETE FROM work_package WHERE id = 'a1'");
    const read = await saved.read('saved-chain');
    expect(read.outcome).toBe('read');
    if (read.outcome !== 'read' || !read.plan.schedule.present)
      throw new Error('expected historical dates');
    expect(read.plan.schedule.body.bytes).toBe(bytes);
  });

  it('closes and preserves a concurrent committed edit when capture throws', async () => {
    const reader = new SharedPeopleReader(
      snapshots(() => {
        write("UPDATE work_package SET name = 'survives' WHERE id = 'a4'");
        throw new Error('injected capture failure');
      }),
    );
    expect((await failureOf(reader.read('a3', principal))).message).toContain(
      'injected capture failure',
    );
    expect(closed).toBe(1);
    const client = openDatabase(path);
    try {
      expect(client.query("SELECT name FROM work_package WHERE id = 'a4'").get()).toEqual({
        name: 'survives',
      });
    } finally {
      client.close();
    }
  });
});

describe('borrowed directory capacity preview', () => {
  const defaults = {
    maxAgentPersons: 50,
    maxConcurrentClaims: 200,
    maxCapacityUnitsPerResource: 64,
  };
  const admin = {
    kind: 'scoped',
    scope: { organizationId: 'org-a', userId: 'ada', cap: null },
    principal: { id: 'ada' },
  } as const;

  beforeEach(() => {
    write(
      "UPDATE organization_membership SET role = 'admin' WHERE organization_id = 'org-a' AND user_id = 'ada'",
    );
    write(
      "INSERT INTO access_grant (id, organization_id, scope_kind, scope_id, subject_kind, subject_id, role_id, origin, created_at) VALUES ('preview-admin', 'org-a', 'organization', 'org-a', 'user', 'ada', 'org-admin', 'route', 1)",
    );
    write(
      "INSERT INTO resource (id, name, kind, unit_label) VALUES ('preview-ram', 'Preview RAM', 'divisible', 'GB')",
    );
    write(
      "INSERT INTO resource_organization (resource_id, organization_id, name) VALUES ('preview-ram', 'org-a', 'Preview RAM')",
    );
    write(
      "INSERT INTO resource_directory_capacity (resource_id, units) VALUES ('preview-ram', 16)",
    );
    write(
      "INSERT INTO work_package_resource_capacity (work_package_id, resource_id, units) VALUES ('a1', 'preview-ram', 48)",
    );
  });

  it.each(['catalog', 'gauge'] as const)(
    'stops SQL dispatch after the borrowed %s read expires',
    async (expiry) => {
      const lifetime = createReadSnapshotLifetime();
      let expired = false;
      const late: string[] = [];
      const connection = openConnection(path, {
        logQuery(query) {
          if (expired) late.push(query);
          if (
            (expiry === 'catalog' && query.includes('from "resource_organization"')) ||
            (expiry === 'gauge' && query.includes('sum("work_package_resource_capacity"."units")'))
          ) {
            lifetime.expire();
            expired = true;
          }
        },
      });
      const store = createLivePlanStore({
        kind: 'borrowed',
        db: connection.db,
        lifetime,
        organizationDefaultLimits: defaults,
        schedulerOf: () => fast,
      });
      try {
        const failure = await failureOf(
          store.previewDirectoryCapacityWithin('preview-ram', null, 'ada', admin),
        );
        expect(failure.message).toContain('read snapshot is closed');
        expect(expired).toBe(true);
        expect(late).toEqual([]);
      } finally {
        connection.close();
      }
    },
  );

  it('starts grant SQL before yielding and keeps the expired borrow away from the resource catalog', async () => {
    const lifetime = createReadSnapshotLifetime();
    let memberRead = false;
    let expired = false;
    let queued = false;
    const grantQueries: boolean[] = [];
    const catalogQueries: boolean[] = [];
    const connection = openConnection(path, {
      logQuery(query) {
        if (query.includes('from "organization_membership"')) memberRead = true;
        if (query.includes('CROSS JOIN access_grant')) grantQueries.push(expired);
        if (query.includes('from "resource_organization"')) catalogQueries.push(expired);
      },
    });
    const fenced = {
      assertOpen() {
        lifetime.assertOpen();
        if (memberRead && !queued) {
          queued = true;
          queueMicrotask(() => {
            expired = true;
            lifetime.expire();
          });
        }
      },
    };
    try {
      const store = createLivePlanStore({
        kind: 'borrowed',
        db: connection.db,
        lifetime: fenced,
        organizationDefaultLimits: defaults,
        schedulerOf: () => fast,
      });
      const failure = await failureOf(
        store.previewDirectoryCapacityWithin('preview-ram', null, 'ada', admin),
      );
      expect(failure.message).toContain('read snapshot is closed');
      expect(queued).toBe(true);
      expect(grantQueries).toEqual([false]);
      expect(catalogQueries).toEqual([]);
    } finally {
      connection.close();
    }
  });

  it('predicts a clear using the borrowed cap and directory value, with rollback isolated', async () => {
    const lifetime = createReadSnapshotLifetime();
    const connection = openConnection(path);
    const store = createLivePlanStore({
      kind: 'borrowed',
      db: connection.db,
      lifetime,
      organizationDefaultLimits: defaults,
      schedulerOf: () => fast,
    });
    const publicStore = createLivePlanStore({
      kind: 'owned',
      openConnection: () => openReadOnlyConnection(path),
      organizationDefaultLimits: defaults,
      schedulerOf: () => fast,
    });
    try {
      connection.db.run(sql`BEGIN IMMEDIATE`);
      try {
        connection.db.run(sql`INSERT INTO organization_limits
          (organization_id, max_agent_persons, max_concurrent_claims, max_capacity_units_per_resource, created_at)
          VALUES ('org-a', 50, 200, 32, 1)`);
        connection.db.run(
          sql`UPDATE resource_directory_capacity SET units = 0 WHERE resource_id = 'preview-ram'`,
        );
        expect(
          await store.previewDirectoryCapacityWithin('preview-ram', null, 'ada', admin),
        ).toMatchObject({
          ok: true,
          value: {
            before: 0,
            after: null,
            workPackages: [{ workPackageId: 'a1', units: 0 }],
            refusal: {
              error: 'capacity_limit',
              resourceId: 'preview-ram',
              cap: 32,
              declared: 48,
              asked: 0,
            },
          },
        });
      } finally {
        lifetime.expire();
        connection.db.run(sql`ROLLBACK`);
      }
      expect(
        await publicStore.previewDirectoryCapacityWithin('preview-ram', null, 'ada', admin),
      ).toMatchObject({ ok: true, value: { before: 16, refusal: null } });
      expect(
        await publicStore.previewDirectoryCapacityWithin('preview-ram', 65, 'ada', admin),
      ).toMatchObject({
        ok: true,
        value: { refusal: { error: 'capacity_limit', cap: 64, declared: 0, asked: 65 } },
      });
    } finally {
      connection.close();
    }
  });

  it('fails closed on missing gauge composition or unreadable configured caps', async () => {
    const common = {
      kind: 'owned',
      openConnection: () => openReadOnlyConnection(path),
      schedulerOf: () => fast,
    } as const;
    const unconfigured = createLivePlanStore(common);
    const missing = await failureOf(
      unconfigured.previewDirectoryCapacityWithin('preview-ram', 15, 'ada', admin),
    );
    expect(missing.message).toContain('admitted without organization limits');
    write('DROP TABLE organization_limits');
    const configured = createLivePlanStore({ ...common, organizationDefaultLimits: defaults });
    const unreadable = await failureOf(
      configured.previewDirectoryCapacityWithin('preview-ram', 15, 'ada', admin),
    );
    expect(unreadable.message).toContain('organization_limits');
  });
});

describe('detached live snapshot guards', () => {
  function livePlans() {
    return createLivePlanStore({
      kind: 'owned',
      openConnection: () => {
        const connection = openReadOnlyConnection(path);
        return {
          ...connection,
          close() {
            try {
              connection.db.run(sql`BEGIN`);
              connection.db.run(sql`ROLLBACK`);
              closed++;
            } finally {
              connection.close();
            }
          },
        };
      },
      schedulerOf: () => fast,
    });
  }
  const access = {
    principal: { id: 'ada' },
    kind: 'scoped',
    scope: { cap: null, organizationId: 'org-a', userId: 'ada', role: 'member' },
  } as const;
  it('refuses a legacy aggregate read after activation', async () => {
    expect(await livePlans().readAggregate('ada', { kind: 'legacy' })).toEqual({
      kind: 'access_refused',
      refusal: 'no_active_organization',
    });
  });
  it('reuses captured scheduling across aggregate target closures', async () => {
    let schedules = 0;
    function read(ask: CapturedScheduleAsk): ScheduleRead;
    function read(ask: LiveScheduleAsk): Promise<ScheduleRead>;
    function read(ask: ScheduleAsk): ScheduleRead | Promise<ScheduleRead> {
      schedules++;
      return ask.mode === 'capture' ? fast.read(ask) : fast.read(ask);
    }
    const store = createLivePlanStore({
      kind: 'owned',
      openConnection: () => openReadOnlyConnection(path),
      schedulerOf: () => ({
        supports: (engine) => fast.supports(engine),
        read,
        readResolvedFast: fast.readResolvedFast,
      }),
    });
    const observed = await store.readAggregate('ada', access);
    expect(observed.kind).toBe('shared');
    if (observed.kind !== 'shared') throw new Error('aggregate observation unavailable');
    expect(observed.entries.map(({ workPackageId }) => workPackageId)).toEqual([
      'a1',
      'a2',
      'a3',
      'a4',
    ]);
    expect(schedules).toBe(4);
  });
  it('captures persisted blockage facts in the aggregate entry from its snapshot', async () => {
    activateTestStepBlockages(path);
    write(
      "INSERT INTO step_blockage (work_item_id, step_id, blocked_at) VALUES ('a2', 'a2-s0', 123456)",
    );
    const observed = await livePlans().readAggregate('ada', access);
    if (observed.kind !== 'shared') throw new Error('aggregate observation unavailable');
    const upstream = observed.entries.find(({ workPackageId }) => workPackageId === 'a1');
    const target = observed.entries.find(({ workPackageId }) => workPackageId === 'a2');
    if (upstream?.plan.kind !== 'shared' || target?.plan.kind !== 'shared')
      throw new Error('expected ordinary shared members');
    expect(target.plan.blockages).toEqual([
      { workItemId: 'a2', stepId: 'a2-s0', blockedAt: 123456 },
    ]);
    expect(upstream.plan.blockages).toEqual([]);
  });
  it('keeps the incoming basis and full input identity across rename and unrelated rank changes', async () => {
    const store = livePlans();
    const target = async () => {
      const observed = await store.readAggregate('ada', access);
      if (observed.kind !== 'shared') throw new Error('aggregate observation unavailable');
      const entry = observed.entries.find(({ workPackageId }) => workPackageId === 'a3');
      if (entry?.plan.kind !== 'shared' || entry.plan.chain.kind !== 'scheduled')
        throw new Error('target schedule unavailable');
      return { basis: entry.basis, inputHash: scheduleInputHash(entry.plan.chain.input) };
    };
    const before = await target();
    write("UPDATE work_package SET name = 'Renamed A' WHERE id = 'a1'");
    write("UPDATE work_package_rank SET position = 25 WHERE work_package_id = 'a4'");
    expect(await target()).toEqual(before);
    write("UPDATE work_package SET start_date = '2026-10-06' WHERE id = 'a1'");
    const moved = await target();
    expect(moved.basis).not.toBe(before.basis);
    expect(moved.inputHash).not.toBe(before.inputHash);
  });
  it('copies sparse adapter rows into private export evidence', async () => {
    write(
      "INSERT INTO step_parallel (work_item_id, step_id, max_parallel) VALUES ('a2', 'a2-s0', 1)",
    );
    // eslint-disable-next-line @typescript-eslint/unbound-method -- invokes the real repository with its original receiver.
    const list = StepParallelRepository.prototype.listByWorkPackage;
    const retained: Awaited<ReturnType<typeof list>>[] = [];
    const borrowing = spyOn(
      StepParallelRepository.prototype,
      'listByWorkPackage',
    ).mockImplementation(async function (this: StepParallelRepository, workPackageId) {
      const rows = await list.call(this, workPackageId);
      retained.push(rows);
      return rows;
    });
    try {
      const observed = await livePlans().readExport('a2', access);
      if (observed.kind !== 'shared') throw new Error('shared export observation unavailable');
      for (const rows of retained) for (const fact of rows) fact.maxParallel = 1000;
      expect(observed.document.stepParallels).toEqual([
        { workItemId: 'a2', stepId: 'a2-s0', maxParallel: 1 },
      ]);
    } finally {
      borrowing.mockRestore();
    }
  });
  it('detaches sparse export evidence before closing its owned snapshot', async () => {
    write(
      "INSERT INTO step_parallel (work_item_id, step_id, max_parallel) VALUES ('a2', 'a2-s0', 1)",
    );
    const observed = await livePlans().readExport('a2', access);
    expect(closed).toBe(1);
    if (observed.kind !== 'shared') throw new Error('shared export observation unavailable');
    expect(observed.document.stepParallels).toEqual([
      { workItemId: 'a2', stepId: 'a2-s0', maxParallel: 1 },
    ]);
    write("DELETE FROM step_parallel WHERE work_item_id = 'a2'");
    expect(observed.document.stepParallels).toEqual([
      { workItemId: 'a2', stepId: 'a2-s0', maxParallel: 1 },
    ]);
    const cleared = await livePlans().readExport('a2', access);
    if (cleared.kind !== 'shared') throw new Error('shared export observation unavailable');
    expect(cleared.document.stepParallels).toEqual([]);
  });
  it('closes its owned connection after successful detached projection', async () => {
    expect((await livePlans().read('a3', access)).kind).toBe('shared');
    expect(closed).toBe(1);
  });
  it('closes its owned connection after authorization refusal', async () => {
    write("DELETE FROM organization_membership WHERE user_id = 'ada'");
    expect(await livePlans().read('a3', access)).toEqual({
      kind: 'access_refused',
      refusal: 'not_a_member',
    });
    expect(closed).toBe(1);
  });
  it('closes its owned connection after dependency failure', async () => {
    const broken = spyOn(WorkPackageRankRepository.prototype, 'orderIn').mockImplementation(() =>
      Promise.reject(new Error('injected rank failure')),
    );
    try {
      expect((await failureOf(livePlans().read('a3', access))).message).toBe(
        'injected rank failure',
      );
      expect(closed).toBe(1);
    } finally {
      broken.mockRestore();
    }
  });
  it('rejects an unreadable ranked live work package', async () => {
    // eslint-disable-next-line @typescript-eslint/unbound-method -- fault calls original with the actual repository receiver.
    const original = WorkPackageRepository.prototype.findInOrganization;
    const broken = spyOn(WorkPackageRepository.prototype, 'findInOrganization').mockImplementation(
      function (this: WorkPackageRepository, workPackageId, organizationId) {
        return workPackageId === 'a1'
          ? Promise.resolve(null)
          : original.call(this, workPackageId, organizationId);
      },
    );
    try {
      expect((await failureOf(livePlans().read('a3', access))).message).toBe(
        'rank names an unreadable work package',
      );
    } finally {
      broken.mockRestore();
    }
  });
  it('rejects a live target omitted by its rank dependency', async () => {
    // eslint-disable-next-line @typescript-eslint/unbound-method -- fault calls original with the actual repository receiver.
    const original = WorkPackageRankRepository.prototype.orderIn;
    const broken = spyOn(WorkPackageRankRepository.prototype, 'orderIn').mockImplementation(
      async function (this: WorkPackageRankRepository, organizationId) {
        return (await original.call(this, organizationId)).filter(
          (ranked) => ranked.workPackageId !== 'a3',
        );
      },
    );
    try {
      expect((await failureOf(livePlans().read('a3', access))).message).toBe(
        'live target disappeared inside its snapshot',
      );
    } finally {
      broken.mockRestore();
    }
  });
});
