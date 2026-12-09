import {
  seedCurrentClaimObservation,
  withinClaimFixture,
} from '@wbs/core/testing/current-claim-observation';
import { assertCurrentSavedPlan } from '@wbs/core/testing/current-saved-plan';
import { expect, test } from 'bun:test';
import { sql } from 'drizzle-orm';

import { openSqliteStepCatalogueCase } from './testing/step-catalogue-fixture';

for (const hasDistinctSets of [false, true])
  for (const purpose of ['schedule', 'save'] as const)
    test(
      'current SQLite ' +
        purpose +
        ' retains actual own leaf sets and order ' +
        String(hasDistinctSets),
      async () => {
        const fixture = await openSqliteStepCatalogueCase(
          'stepCatalogue.unbindStep:estimate-refusal-and-preview',
        );
        await withinClaimFixture(
          () => fixture.close(),
          () =>
            assertCurrentSavedPlan(
              fixture.source,
              fixture.seed,
              hasDistinctSets,
              purpose,
              'scoped',
            ),
        );
      },
    );

test('SQLite Source notifies the save observer after pinning the read snapshot', async () => {
  const fixture = await openSqliteStepCatalogueCase(
    'stepCatalogue.unbindStep:estimate-refusal-and-preview',
  );
  await withinClaimFixture(
    () => fixture.close(),
    async () => {
      await seedCurrentClaimObservation(fixture.source, fixture.seed);
      let observations = 0;
      const captured = await fixture.source.history.savedPlanCapture.readPlanInput(
        fixture.seed.workPackageId,
        () => {
          observations += 1;
          fixture.source.db.run(
            sql`UPDATE work_item SET name = 'Committed after opening' WHERE id = 'claim-first'`,
          );
        },
      );
      expect(observations).toBe(1);
      expect(captured?.workItems.find(({ id }) => id === 'claim-first')?.name).toBe('claim-first');
      expect((await fixture.source.stores.workItems.findById('claim-first'))?.name).toBe(
        'Committed after opening',
      );
    },
  );
});

for (const purpose of ['refuse-missing', 'refuse-parent', 'refuse-foreign'] as const)
  test('current SQLite inventory ' + purpose, async () => {
    const fixture = await openSqliteStepCatalogueCase(
      'stepCatalogue.unbindStep:estimate-refusal-and-preview',
    );
    await withinClaimFixture(
      () => fixture.close(),
      () => assertCurrentSavedPlan(fixture.source, fixture.seed, false, purpose, 'scoped'),
    );
  });
