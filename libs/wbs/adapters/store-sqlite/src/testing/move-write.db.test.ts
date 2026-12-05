import { registerMoveWriteCases } from '@wbs/conformance';
import { registerMoveServiceCases } from '@wbs/conformance/stores/move-write';
import {
  expectMoveError,
  MOVE_PERSON,
  observeMoveFailure,
} from '@wbs/conformance/stores/move-write';
import type { SubtreeStore } from '@wbs/core';
import { workItemRow } from '@wbs/core/testing/work-item-fixture';
import { expect, spyOn, test } from 'bun:test';
import { sql } from 'drizzle-orm';
import { SQLiteDialect } from 'drizzle-orm/sqlite-core';

import { readStepBlockageActivation } from '../step-blockage-activation';
import { SubtreeRepository } from '../work-item';
import { seedExternalStorage } from './external-dependency-storage-fixture';
import { openSqliteStepCatalogueCase } from './step-catalogue-fixture';

async function openMoveFixture(external = false) {
  const fixture = await openSqliteStepCatalogueCase(
    'stepCatalogue.unbindStep:estimate-refusal-and-preview',
  );
  try {
    // Fixture-native admission on this isolated database; no host activation receipt is claimed.
    await fixture.source.uow.run(() => {
      fixture.source.db.run(sql`UPDATE step_blockage_activation SET state='ENABLED' WHERE id=1`);
      return Promise.resolve({ commit: true, value: undefined });
    });
    expect(readStepBlockageActivation(fixture.source.db)).toBe('ENABLED');
    expect(
      await fixture.source.stores.directory.addResource(
        { id: 'move-resource', name: 'Move resource', kind: 'divisible', unitLabel: 'units' },
        fixture.seed.stamp,
      ),
    ).toMatchObject({ ok: true });
    await fixture.source.stores.directory.mapInOrganization(
      'resources',
      'move-resource',
      fixture.seed.organizationId,
      'Move resource',
      fixture.seed.stamp,
    );
    const { seed } = fixture;
    expect(
      await fixture.source.stores.directory.addPerson(
        { id: MOVE_PERSON, name: 'Move person' },
        [],
        seed.stamp,
      ),
    ).toMatchObject({ ok: true });
    await fixture.source.stores.directory.mapInOrganization(
      'people',
      MOVE_PERSON,
      seed.organizationId,
      'Move person',
      seed.stamp,
    );
    if (external) await seedExternalStorage(fixture);
    return fixture;
  } catch (primary: unknown) {
    try {
      await fixture.close();
    } catch (cleanup: unknown) {
      throw new AggregateError([primary, cleanup], 'move setup and close failed', {
        cause: cleanup,
      });
    }
    throw primary;
  }
}

async function seedLateMoveFailure({ source, seed }: Awaited<ReturnType<typeof openMoveFixture>>) {
  for (const row of [
    workItemRow({
      id: 'move-destination',
      workPackageId: seed.workPackageId,
      readiness: 'ready',
      hold: 'on_hold',
    }),
    workItemRow({ id: 'move-existing', workPackageId: seed.workPackageId, position: 20 }),
    workItemRow({ id: 'move-sibling', workPackageId: seed.workPackageId, position: 30 }),
  ])
    await source.stores.workItems.insert(row, [], seed.stamp);
  expect(await source.stores.demands.set('move-destination', 'move-resource', 2, seed.stamp)).toBe(
    'written',
  );
  source.db.run(
    sql`CREATE TRIGGER owned_move_late_failure BEFORE UPDATE OF parent_id ON work_item WHEN NEW.id='move-existing' BEGIN SELECT RAISE(ABORT,'owned-move-late-failure'); END`,
  );
}

registerMoveWriteCases('sqlite', openMoveFixture, () => openMoveFixture(true));

test('sqlite owned move late native failure preserves its actual loan while unrelated work commits', async () => {
  const fixture = await openMoveFixture();
  const execution = await (async () => {
    const { source, seed } = fixture;
    await seedLateMoveFailure(fixture);
    await source.uow.run(async ({ stores }) => {
      expect(
        await stores.workItems.patch('move-sibling', { name: 'Unrelated survives' }, seed.stamp),
      ).toMatchObject({ ok: true });
      const before = fixture.readEvidence();
      await expectMoveError(
        stores.subtrees.writeMove(
          {
            workPackageId: seed.workPackageId,
            workItemId: 'move-existing',
            parentId: 'move-destination',
            position: 10,
            respaced: [],
          },
          seed.stamp,
        ),
        'Failed query',
      );
      expect(fixture.readEvidence()).toEqual(before);
      return { commit: true, value: undefined };
    });
    expect(await source.stores.workItems.findById('move-sibling')).toMatchObject({
      name: 'Unrelated survives',
    });
    expect(await source.stores.workItems.findById('move-existing')).toMatchObject({
      parentId: null,
      position: 20,
    });
    expect(await source.stores.workItems.findById('move-destination')).toMatchObject({
      readiness: 'ready',
      hold: 'on_hold',
    });
    expect(await source.stores.demands.listByWorkPackage(seed.workPackageId)).toEqual([
      { workItemId: 'move-destination', resourceId: 'move-resource', units: 2 },
    ]);
  })().then(
    () => ({ ok: true as const }),
    (cause: unknown) => ({ ok: false as const, cause }),
  );
  const closing = await fixture.close().then(
    () => ({ ok: true as const }),
    (cause: unknown) => ({ ok: false as const, cause }),
  );
  if (!execution.ok && !closing.ok)
    throw new AggregateError(
      [execution.cause, closing.cause],
      'move fault assertion and close failed',
      { cause: closing.cause },
    );
  if (!execution.ok) throw execution.cause;
  if (!closing.ok) throw closing.cause;
});

test('sqlite claimed source parent cannot mask a malformed destination statement', async () => {
  const fixture = await openMoveFixture();
  try {
    const { source, seed } = fixture;
    const { stores } = source;
    for (const row of [
      workItemRow({ id: 'claim-parent', workPackageId: seed.workPackageId, position: 10 }),
      workItemRow({
        id: 'claim-child',
        parentId: 'claim-parent',
        workPackageId: seed.workPackageId,
      }),
      workItemRow({ id: 'claim-destination', workPackageId: seed.workPackageId, position: 20 }),
    ])
      await stores.workItems.insert(row, [], seed.stamp);
    expect(
      await stores.claims.add(
        [
          {
            id: 'parent-reservation',
            workItemId: 'claim-parent',
            stepId: null,
            personId: MOVE_PERSON,
            runId: null,
            parentClaimId: null,
            accountId: seed.stamp.by,
          },
        ],
        [],
        seed.stamp,
        [],
      ),
    ).toBe('written');
    source.db.run(sql`PRAGMA ignore_check_constraints=ON`);
    try {
      source.db.run(sql`UPDATE work_item SET readiness='malformed' WHERE id='claim-destination'`);
    } finally {
      source.db.run(sql`PRAGMA ignore_check_constraints=OFF`);
    }
    const move = {
      workPackageId: seed.workPackageId,
      workItemId: 'claim-child',
      parentId: 'claim-destination',
      position: 10,
      respaced: [],
    };
    const corrupt = fixture.readEvidence();
    await expectMoveError(
      stores.subtrees.writeMove(move, seed.stamp),
      'move destination statements are malformed',
    );
    expect(fixture.readEvidence()).toEqual(corrupt);
    source.db.run(sql`UPDATE work_item SET readiness=NULL WHERE id='claim-destination'`);
    const repaired = fixture.readEvidence();
    expect(await stores.subtrees.writeMove(move, seed.stamp)).toEqual({
      kind: 'source_parent_claimed',
    });
    expect(fixture.readEvidence()).toEqual(repaired);
  } finally {
    await fixture.close();
  }
});

test('sqlite owned move fences outer commit after a failed savepoint rollback', async () => {
  const fixture = await openMoveFixture();
  try {
    const { source, seed } = fixture;
    const { db } = source;
    await seedLateMoveFailure(fixture);
    const before = fixture.readEvidence();
    const dialect = new SQLiteDialect();
    const runNative = db.run.bind(db);
    const cleanup = Error('owned move savepoint rollback failed');
    const controls: string[] = [];
    const run = spyOn(db, 'run').mockImplementation((query) => {
      const statement = typeof query === 'string' ? query : dialect.sqlToQuery(query.getSQL()).sql;
      controls.push(statement);
      if (statement === 'ROLLBACK TO SAVEPOINT subtree_write') throw cleanup;
      return runNative(query);
    });
    try {
      let caught: unknown;
      const settlement = await source.uow
        .run(async ({ stores }) => {
          expect(
            await stores.workItems.patch(
              'move-sibling',
              { name: 'Uncommitted sibling' },
              seed.stamp,
            ),
          ).toMatchObject({ ok: true });
          caught = await observeMoveFailure(
            stores.subtrees.writeMove(
              {
                workPackageId: seed.workPackageId,
                workItemId: 'move-existing',
                parentId: 'move-destination',
                position: 10,
                respaced: [],
              },
              seed.stamp,
            ),
          );
          if (!(caught instanceof AggregateError))
            throw new Error('Move did not retain both failures', { cause: caught });
          const causes: unknown[] = caught.errors;
          expect(causes).toHaveLength(2);
          expect(causes[0]).toBeInstanceOf(Error);
          if (!(causes[0] instanceof Error)) throw causes[0];
          expect(causes[0].cause).toMatchObject({ message: 'owned-move-late-failure' });
          expect(causes[1]).toBe(cleanup);
          expect(caught.cause).toBe(cleanup);
          return { commit: true, value: undefined };
        })
        .then(
          () => ({ committed: true }),
          (cause: unknown) => ({ committed: false, cause }),
        );
      expect(
        controls.filter((statement) =>
          ['ROLLBACK TO SAVEPOINT subtree_write', 'ROLLBACK', 'COMMIT'].includes(statement),
        ),
      ).toEqual(['ROLLBACK TO SAVEPOINT subtree_write', 'ROLLBACK']);
      expect(settlement).toEqual({ committed: false, cause: caught });
      expect(fixture.readEvidence()).toEqual(before);
    } finally {
      run.mockRestore();
    }
    await source.uow.run(async ({ stores }) => {
      expect(
        await stores.workItems.patch('move-sibling', { name: 'Recovered sibling' }, seed.stamp),
      ).toMatchObject({ ok: true });
      return { commit: true, value: undefined };
    });
    expect(await source.stores.workItems.findById('move-sibling')).toMatchObject({
      name: 'Recovered sibling',
    });
  } finally {
    await fixture.close();
  }
});

for (const kind of ['ordinary', 'repair'] as const) {
  test('sqlite refuses a move result held past its ' + kind + ' loan', async () => {
    const fixture = await openMoveFixture();
    const { source, seed } = fixture;
    const before = fixture.readEvidence();
    const held = Promise.withResolvers<undefined>();
    const reached = Promise.withResolvers<Awaited<ReturnType<SubtreeRepository['writeMove']>>>();
    const observed = spyOn(SubtreeRepository.prototype, 'writeMove');
    const original = observed.getMockImplementation();
    let pending: Promise<{ cause: unknown } | null> | undefined;
    try {
      if (original === undefined) throw Error('Missing actual SQLite move method');
      observed.mockImplementation(async function (this: SubtreeRepository, write, stamp) {
        const refusal = await original.call(this, write, stamp);
        reached.resolve(refusal);
        await held.promise;
        return refusal;
      });
      const observe = async (subtrees: SubtreeStore) => {
        pending = subtrees
          .writeMove(
            {
              workPackageId: seed.workPackageId,
              workItemId: 'absent',
              parentId: null,
              position: 1,
              respaced: [],
            },
            seed.stamp,
          )
          .then(
            () => null,
            (cause: unknown) => ({ cause }),
          );
        const outcome = await Promise.race([reached.promise, pending]);
        expect(outcome).toEqual({ kind: 'not_found' });
      };
      await source.uow.run<undefined>(async ({ stores }) => {
        if (kind === 'ordinary') {
          await observe(stores.subtrees);
          return { commit: false, value: undefined };
        }
        return {
          commit: false,
          value: undefined,
          afterRollback: ({ stores: repair }) => observe(repair.subtrees),
        };
      });
      held.resolve(undefined);
      const outcome = await pending;
      expect(outcome?.cause).toBeInstanceOf(Error);
      if (!(outcome?.cause instanceof Error))
        throw Error('SQLite move result escaped the expired loan');
      expect(outcome.cause.message).toContain('closed');
      expect(fixture.readEvidence()).toEqual(before);
    } finally {
      held.resolve(undefined);
      await pending;
      observed.mockRestore();
      await fixture.close();
    }
  });
}

registerMoveServiceCases('sqlite', openMoveFixture);
