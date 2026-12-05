import { parseDependencyReceipt } from '@wbs/contracts/dependency-runtime';
import { expect } from 'bun:test';
import { sql } from 'drizzle-orm';

import type { openSqliteStepCatalogueCase } from './step-catalogue-fixture';

export async function seedExternalStorage(
  fixture: Awaited<ReturnType<typeof openSqliteStepCatalogueCase>>,
): Promise<void> {
  const { source } = fixture;
  // Complete fixture-only persisted state, following the existing activation repository fixtures.
  // This does not exercise activateDependencies or prove participant/host authorization.
  const receipt = parseDependencyReceipt({
    protocol: 'wbs-dependency-activation',
    version: 1,
    activationId: 'usage-fixture',
    databaseIdentity: fixture.fixtureId,
    candidateImage: 'wbs@sha256:' + 'a'.repeat(64),
    rollbackImage: 'wbs@sha256:' + 'b'.repeat(64),
    participantProofSha256: 'c'.repeat(64),
    migrationCaptureSha256: 'd'.repeat(64),
    activatedAt: 100,
  });
  const triggers = source.db.all<{ name: string; sql: string }>(
    sql`SELECT name,sql FROM sqlite_master WHERE type='trigger' AND name IN ('external_dependency_admit_insert','external_dependency_admit_update','external_dependency_admit_delete') ORDER BY name`,
  );
  expect(triggers.map(({ name }) => name)).toEqual([
    'external_dependency_admit_delete',
    'external_dependency_admit_insert',
    'external_dependency_admit_update',
  ]);
  for (const trigger of triggers) expect(trigger.sql).toContain('external_dependencies_inactive');
  await source.uow.run(() => {
    source.db.run(
      sql`INSERT INTO cross_work_package_dependency_activation_receipt(id,receipt) VALUES(1,${JSON.stringify(receipt)})`,
    );
    source.db.run(
      sql`UPDATE cross_work_package_dependency_activation SET state='ENABLED' WHERE id=1`,
    );
    return Promise.resolve({ commit: true, value: undefined });
  });
  expect(source.db.all(sql`SELECT id,state FROM cross_work_package_dependency_activation`)).toEqual(
    [{ id: 1, state: 'ENABLED' }],
  );
  expect(
    source.db.all(sql`SELECT id,receipt FROM cross_work_package_dependency_activation_receipt`),
  ).toEqual([{ id: 1, receipt: JSON.stringify(receipt) }]);
  expect(
    source.db.all(
      sql`SELECT name,sql FROM sqlite_master WHERE type='trigger' AND name IN ('external_dependency_admit_insert','external_dependency_admit_update','external_dependency_admit_delete') ORDER BY name`,
    ),
  ).toEqual(triggers);
  expect(source.db.all(sql`PRAGMA foreign_key_check`)).toEqual([]);
}
