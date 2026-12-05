import type { CalendarMarkerStore } from '@wbs/core';
import { expectClaimFailure } from '@wbs/core/testing/current-claim-observation';
import { expect, test } from 'bun:test';

import { openMemoryStepCatalogueSourceFixture } from './testing/step-catalogue-fixture';

test('Memory retains both parts of a marker edit while queued behind a write', async () => {
  const {
    fixture: { source },
    seed,
  } = await openMemoryStepCatalogueSourceFixture();
  const entered = Promise.withResolvers<undefined>();
  const release = Promise.withResolvers<undefined>();
  try {
    const original = { level: 'work_package', id: seed.workPackageId } as const;
    const scope: { level: 'work_package'; id: string } = { ...original };
    const store = source.stores.calendarMarkers;
    const marker = {
      id: 'original-marker',
      date: '2026-12-05',
      name: 'Original',
      color: null,
      createdAt: 1,
    };
    await store.create({ ...marker, workPackageId: original.id });
    const next = { ...marker, id: 'added-marker' };
    const remove = [marker.id];
    const add = [next];
    const held = source.uow.run(async () => {
      entered.resolve(undefined);
      await release.promise;
      return { commit: false, value: undefined };
    });
    await entered.promise;
    const editing = store.editScope(scope, { add, remove });
    scope.id = 'other';
    remove[0] = 'different-marker';
    next.name = 'Changed';
    add.push({ ...next, id: 'unexpected-marker' });
    release.resolve(undefined);
    await held;
    expect(await editing).toEqual({ ok: true });
    expect(await store.listFor(original.id)).toEqual([
      { ...marker, id: 'added-marker', workPackageId: original.id },
    ]);
    expect(await store.listFor('other')).toEqual([]);
  } finally {
    release.resolve(undefined);
    await source.close();
  }
});

for (const owner of ['ordinary', 'repair'] as const) {
  test('Memory expires the ' + owner + ' borrowed marker writer', async () => {
    const {
      fixture: { source },
      seed,
    } = await openMemoryStepCatalogueSourceFixture();
    const scope = { level: 'work_package', id: seed.workPackageId } as const;
    const marker = {
      id: 'kept-marker',
      date: '2026-12-05',
      name: 'Keep',
      color: null,
      createdAt: 1,
    };
    try {
      await source.stores.calendarMarkers.create({ ...marker, workPackageId: scope.id });
      const retained = Promise.withResolvers<CalendarMarkerStore>();
      await source.uow.run<undefined>(({ stores }) => {
        if (owner === 'ordinary') {
          retained.resolve(stores.calendarMarkers);
          return Promise.resolve({ commit: true, value: undefined });
        }
        return Promise.resolve({
          commit: false,
          value: undefined,
          afterRollback: ({ stores: repair }) => {
            retained.resolve(repair.calendarMarkers);
            return Promise.resolve();
          },
        });
      });
      const borrowed = await retained.promise;
      await expectClaimFailure(() => borrowed.editScope(scope, null), 'loan is closed');
      expect(await source.stores.calendarMarkers.listFor(scope.id)).toEqual([
        { ...marker, workPackageId: scope.id },
      ]);
    } finally {
      await source.close();
    }
  });
}

test('Memory refuses a marker edit that queued before Source closure', async () => {
  const {
    fixture: { source },
    seed,
  } = await openMemoryStepCatalogueSourceFixture();
  const entered = Promise.withResolvers<undefined>();
  const release = Promise.withResolvers<undefined>();
  const held = source.uow.run(async () => {
    entered.resolve(undefined);
    await release.promise;
    return { commit: false, value: undefined };
  });
  await entered.promise;
  const editing = source.stores.calendarMarkers.editScope(
    {
      level: 'work_package',
      id: seed.workPackageId,
    },
    null,
  );
  try {
    await source.close();
  } finally {
    release.resolve(undefined);
  }
  await expectClaimFailure(() => held, 'source is closed');
  await expectClaimFailure(() => editing, 'source is closed');
});
