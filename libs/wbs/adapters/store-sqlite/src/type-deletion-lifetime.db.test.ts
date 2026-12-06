import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import type { Source, TransactionalStores, WriteStamp } from '@wbs/core';
import type { DirectoryStore } from '@wbs/core/ports/directory-store';
import { fastScheduler } from '@wbs/core/testing/scheduler-fixture';
import { expect, test } from 'bun:test';
import { sql } from 'drizzle-orm';

import { openReadOnlyConnection } from './db';
import { openSqliteSource } from './source';
import { migrateEmptyCatalogueFixture } from './testing/catalogue-database';
import { INCAPABLE_BACKEND_DEPENDENCY_CAPABILITY } from './testing/dependency-capability';
import { seedLegacyPackageParent } from './testing/legacy-package-parent';

const stamp: WriteStamp = { by: 'type-author', at: 1 };
const type = { id: 'type', name: 'Type' };

async function withType(
  binding: 'plain' | 'bound',
  check: (source: Source<TransactionalStores>, unchanged: () => void) => Promise<void>,
) {
  const directory = mkdtempSync(join(tmpdir(), 'wbs-type-deletion-lifetime-'));
  const path = join(directory, 'source.db');
  try {
    migrateEmptyCatalogueFixture({ path, directory, reportedAt: 1 }, { hasUnknownOwner: false });
    seedLegacyPackageParent(path, 'type-organization', 'type-project');
    const sqlite = openSqliteSource({
      dbPath: path,
      dependencyCapability: INCAPABLE_BACKEND_DEPENDENCY_CAPABILITY,
    });
    try {
      const source =
        binding === 'bound' ? sqlite.bindLivePlans({ schedulerOf: () => fastScheduler }) : sqlite;
      await source.stores.users.create(
        { id: stamp.by, username: 'author', passwordHash: 'x', createdAt: 1 },
        stamp,
      );
      await source.stores.directory.addWorkItemType(type, stamp);
      await check(source, () => {
        const read = openReadOnlyConnection(path);
        try {
          expect(read.db.all(sql`SELECT id, name FROM work_item_type`)).toEqual([type]);
          expect(read.db.all(sql`SELECT id, revision FROM project`)).toEqual([
            { id: 'type-project', revision: 0 },
          ]);
        } finally {
          read.close();
        }
      });
    } finally {
      await sqlite.close();
    }
  } finally {
    rmSync(directory, { recursive: true, force: true });
  }
}

function observeDeletion(store: DirectoryStore, act: WriteStamp = stamp) {
  return store.removeWorkItemType(type.id, true, act).then(
    (removed) => removed,
    (cause: unknown) => cause,
  );
}

for (const binding of ['plain', 'bound'] as const) {
  for (const owner of ['ordinary', 'repair'] as const) {
    test(`${binding} SQLite ${owner} type deletion refuses when its live loan loses the Source`, async () => {
      await withType(binding, async (source, unchanged) => {
        const closing = Promise.withResolvers<undefined>();
        const deletion = Promise.withResolvers<unknown>();
        const revoke = async (store: DirectoryStore) => {
          const pending = observeDeletion(store);
          // Start closure inside the loan and await disposal after releasing the turn.
          closing.resolve(source.close().then(() => undefined));
          deletion.resolve(await pending);
        };
        await source.uow.run<undefined>(async (scope) => {
          if (owner === 'ordinary') {
            await revoke(scope.stores.directory);
            return { commit: true, value: undefined };
          }
          return {
            commit: false,
            value: undefined,
            afterRollback: (repair) => revoke(repair.stores.directory),
          };
        });
        const refused = await deletion.promise;
        await closing.promise;
        unchanged();
        expect(refused).toMatchObject({ message: 'SQLite source is closed' });
      });
    });

    test(`${binding} SQLite ${owner} type deletion refuses a settled loan before reading its stamp`, async () => {
      await withType(binding, async (source, unchanged) => {
        const loan = Promise.withResolvers<DirectoryStore>();
        await source.uow.run<undefined>((scope) => {
          if (owner === 'ordinary') {
            loan.resolve(scope.stores.directory);
            return Promise.resolve({ commit: true, value: undefined });
          }
          return Promise.resolve({
            commit: false,
            value: undefined,
            afterRollback(repair) {
              loan.resolve(repair.stores.directory);
              return Promise.resolve();
            },
          });
        });
        const refused = await observeDeletion(await loan.promise, {
          get by(): string {
            throw new Error('settled loan inspected write stamp');
          },
          at: stamp.at,
        });
        expect(refused).toMatchObject({ message: 'read snapshot is closed' });
        unchanged();
      });
    });

    test(`${binding} SQLite ${owner} type deletion rechecks the loan before its transaction`, async () => {
      await withType(binding, async (source, unchanged) => {
        const deletion = Promise.withResolvers<unknown>();
        const startDeletion = (store: DirectoryStore) => {
          // Run in the microtask before the UoW observes callback settlement.
          queueMicrotask(() => {
            deletion.resolve(observeDeletion(store));
          });
        };
        await source.uow.run<undefined>((scope) => {
          if (owner === 'ordinary') {
            startDeletion(scope.stores.directory);
            return Promise.resolve({ commit: true, value: undefined });
          }
          return Promise.resolve({
            commit: false,
            value: undefined,
            afterRollback(repair) {
              startDeletion(repair.stores.directory);
              return Promise.resolve();
            },
          });
        });
        const refused = await deletion.promise;
        unchanged();
        expect(refused).toMatchObject({ message: 'read snapshot is closed' });
      });
    });
  }

  test(`${binding} SQLite public type deletion rechecks its Source before the transaction`, async () => {
    await withType(binding, async (source, unchanged) => {
      const store = source.stores.directory;
      const remove = store.removeWorkItemType.bind(store);
      const deletion = observeDeletion(store);
      // Let the gate admit the writer before revoking the Source.
      await Promise.resolve();
      const closing = source.close();
      const refused = await deletion;
      await closing;
      unchanged();
      expect(refused).toMatchObject({ message: 'SQLite source is closed' });
      const retained = await remove(type.id, true, stamp).catch((cause: unknown) => cause);
      expect(retained).toMatchObject({ message: 'SQLite source is closed' });
    });
  });
}
