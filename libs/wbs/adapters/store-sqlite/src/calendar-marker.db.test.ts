import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import type { CalendarMarkerStore, WriteStamp } from '@wbs/core';
import { expectClaimFailure } from '@wbs/core/testing/current-claim-observation';
import { fastScheduler } from '@wbs/core/testing/scheduler-fixture';
import { workPackageRow } from '@wbs/store-memory/work-package-fixture';
import { afterEach, beforeEach, describe, expect, it } from 'bun:test';
import { asc, sql } from 'drizzle-orm';

import { CalendarMarkerRepository } from './calendar-marker';
import type { Connection } from './db';
import { openConnection } from './db';
import { OPEN } from './gate';
import { calendarMarker } from './schema';
import { openSqliteSource } from './source';
import { seedCurrentProjectFixture } from './testing/current-project-fixture';
import { INCAPABLE_BACKEND_DEPENDENCY_CAPABILITY } from './testing/dependency-capability';
import { WorkPackageRepository } from './work-package';

const wrote: WriteStamp = { at: 1, by: 'owner' };

/**
 * **2026-08-24, not a workday number.** The work package fixtures across this suite
 * start Monday 2026-08-10, and a marker on the first working week would land at
 * the same x under the calendar axis and under the workday axis — so it would
 * prove nothing about which of the two the date means. Every marker date in
 * this change sits past the first weekend for that reason;
 * `openspec/changes/gantt-calendar-markers/tasks.md` states it once at the top
 * and this is the storage end of it.
 */
const PAST_THE_WEEKEND = '2026-08-24';

describe('calendar_marker', () => {
  let dir: string;
  let path: string;
  let conn: Connection;

  let custody: { hasUnknownOwner: boolean; connection?: Connection };
  beforeEach(async () => {
    custody = { hasUnknownOwner: false };
    dir = mkdtempSync(join(tmpdir(), 'wbs-calendar-marker-'));
    path = join(dir, 'test.db');
    await seedCurrentProjectFixture(
      {
        path,
        directory: dir,
        organizationId: 'fixture-legacy-org',
        projectId: 'fixture-project',
        stamp: wrote,
        definitions: [
          {
            id: 'st-1',
            name: 'Build',
            code: 'build',
            position: 10,
            defaultAllowancePercent: 0,
            defaultEstimateUnit: 'workdays',
          },
        ],
      },
      custody,
    );
    const seed = openConnection(path);
    try {
      expect(
        await new WorkPackageRepository(seed.db, OPEN).create(
          workPackageRow({ id: 'p1', name: 'Rewire the shed', projectId: 'fixture-project' }),
          [],
          wrote,
        ),
      ).toMatchObject({ id: 'p1', projectId: 'fixture-project' });
    } finally {
      seed.close();
    }
    conn = openConnection(path);
    custody.connection = conn;
  });

  afterEach(() => {
    custody.connection?.close();
    if (!custody.hasUnknownOwner) rmSync(dir, { recursive: true, force: true });
  });

  it('rolls back a borrowed scope edit when a trigger suppresses the final addition', async () => {
    const owned = {
      id: 'owned-marker',
      date: PAST_THE_WEEKEND,
      name: 'Original',
      color: null,
      createdAt: 1,
    };
    const scope = { level: 'work_package', id: 'p1' } as const;
    const store = new CalendarMarkerRepository(conn.db, OPEN);
    await store.create({ ...owned, workPackageId: scope.id });
    conn.db.run(sql`CREATE TRIGGER refuse_marker_add BEFORE INSERT ON calendar_marker
      WHEN NEW.id = 'refused-marker' BEGIN SELECT RAISE(IGNORE); END`);

    conn.db.run(sql`BEGIN IMMEDIATE`);
    try {
      await expectClaimFailure(
        () =>
          store.editScope(scope, { remove: [owned.id], add: [{ ...owned, id: 'refused-marker' }] }),
        'Calendar marker addition did not write its own set',
      );
      await store.create({ ...owned, id: 'unrelated-marker', workPackageId: scope.id });
      conn.db.run(sql`COMMIT`);
    } catch (cause) {
      conn.db.run(sql`ROLLBACK`);
      throw cause;
    }
    expect((await store.listFor(scope.id)).map(({ id }) => id)).toEqual([
      'owned-marker',
      'unrelated-marker',
    ]);
  });

  it('rejects a clear or list edit whose deletes were suppressed by SQLite', async () => {
    const store = new CalendarMarkerRepository(conn.db, OPEN);
    const scope = { level: 'work_package', id: 'p1' } as const;
    const marker = {
      id: 'kept-marker',
      date: PAST_THE_WEEKEND,
      name: 'Keep',
      color: null,
      createdAt: 1,
    };
    await store.create({ ...marker, workPackageId: scope.id });
    conn.db.run(sql`CREATE TRIGGER refuse_marker_remove BEFORE DELETE ON calendar_marker
      WHEN OLD.id = 'kept-marker' BEGIN SELECT RAISE(IGNORE); END`);
    for (const edit of [null, { add: [{ ...marker, id: 'unrelated' }], remove: [marker.id] }]) {
      await expectClaimFailure(
        () => store.editScope(scope, edit),
        'Calendar marker removal did not remove its own set',
      );
      expect(await store.listFor(scope.id)).toEqual([{ ...marker, workPackageId: scope.id }]);
    }
  });

  for (const mode of ['plain', 'bound'] as const) {
    for (const owner of ['ordinary', 'repair'] as const) {
      it('expires the ' + mode + ' ' + owner + ' borrowed marker writer', async () => {
        const sqlite = openSqliteSource({
          dbPath: path,
          dependencyCapability: INCAPABLE_BACKEND_DEPENDENCY_CAPABILITY,
        });
        try {
          const source =
            mode === 'plain' ? sqlite : sqlite.bindLivePlans({ schedulerOf: () => fastScheduler });
          const scope = { level: 'work_package', id: 'p1' } as const;
          const marker = {
            id: 'kept-marker',
            date: PAST_THE_WEEKEND,
            name: 'Keep',
            color: null,
            createdAt: 1,
            workPackageId: scope.id,
          };
          await source.stores.calendarMarkers.create(marker);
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
          await expectClaimFailure(
            () => borrowed.editScope(scope, null),
            'read snapshot is closed',
          );
          expect(await source.stores.calendarMarkers.listFor(scope.id)).toEqual([marker]);
        } finally {
          await sqlite.close();
        }
      });
    }
  }

  it('writes a scoped marker set beyond SQLite’s single-statement binding capacity', async () => {
    const store = new CalendarMarkerRepository(conn.db, OPEN);
    const scope = { level: 'work_package', id: 'p1' } as const;
    const add = Array.from({ length: 36_000 }, (_, index) => ({
      id: 'bulk-' + String(index),
      date: PAST_THE_WEEKEND,
      name: 'Scheduled point',
      color: null,
      createdAt: 1,
    }));
    expect(await store.editScope(scope, { add, remove: [] })).toEqual({ ok: true });
    expect(
      conn.db.all<{ amount: number }>(sql`SELECT count(*) AS amount FROM calendar_marker`),
    ).toEqual([{ amount: add.length }]);
    expect(await store.editScope(scope, { add: [], remove: add.map(({ id }) => id) })).toEqual({
      ok: true,
    });
    expect(
      conn.db.all<{ amount: number }>(sql`SELECT count(*) AS amount FROM calendar_marker`),
    ).toEqual([{ amount: 0 }]);
  });

  it('round-trips a marker', async () => {
    await conn.db.insert(calendarMarker).values({
      id: 'cm-1',
      scopeKind: 'work_package',
      scopeId: 'p1',
      date: PAST_THE_WEEKEND,
      name: 'Client demo',
      color: '#3b82f6',
      createdAt: 1_756_000_000,
    });

    const rows = await conn.db.select().from(calendarMarker);

    expect(rows).toEqual([
      {
        id: 'cm-1',
        scopeKind: 'work_package',
        scopeId: 'p1',
        date: PAST_THE_WEEKEND,
        name: 'Client demo',
        color: '#3b82f6',
        createdAt: 1_756_000_000,
      },
    ]);
  });

  it('stores a chosen colour as null when it is automatic', async () => {
    // `NULL` means automatic, and the column is nullable precisely so that a
    // marker whose colour was never chosen stays distinguishable from one that
    // was. Materialising the derived value here would freeze today's palette
    // into storage — design.md §5.
    await conn.db.insert(calendarMarker).values({
      id: 'cm-auto',
      scopeKind: 'work_package',
      scopeId: 'p1',
      date: PAST_THE_WEEKEND,
      name: 'Automatic',
      color: null,
      createdAt: 1_756_000_001,
    });

    const rows = await conn.db.select().from(calendarMarker);

    expect(rows[0]?.color).toBeNull();
  });

  it('accepts a second marker on the same date', async () => {
    // **The one property of this table nothing else in the change can
    // observe.** A demo and an external deadline can land on one day, and the
    // render carries the stacked case. The round-trip above passes with the
    // index made unique, so this is the assertion that holds it open.
    //
    // Proof: with `index('calendar_marker_work_package_date')` in `schema.ts` and the
    // `CREATE INDEX` in `20260905090000_add_calendar_marker/migration.sql` both
    // replaced by a `uniqueIndex` / `CREATE UNIQUE INDEX`, this case fails on
    // the second insert with `UNIQUE constraint failed:
    // calendar_marker.work_package_id, calendar_marker.date`, and every other case in
    // this file still passes. Named as a replacement rather than as "a
    // `.unique()` added to the index" because drizzle's `IndexBuilder` has no
    // such method and that mutation would not compile.
    await conn.db.insert(calendarMarker).values({
      id: 'cm-demo',
      scopeKind: 'work_package',
      scopeId: 'p1',
      date: PAST_THE_WEEKEND,
      name: 'Client demo',
      color: null,
      createdAt: 1_756_000_000,
    });
    await conn.db.insert(calendarMarker).values({
      id: 'cm-deadline',
      scopeKind: 'work_package',
      scopeId: 'p1',
      date: PAST_THE_WEEKEND,
      name: 'Grant deadline',
      color: null,
      createdAt: 1_756_000_001,
    });

    const rows = await conn.db.select().from(calendarMarker).orderBy(asc(calendarMarker.createdAt));

    expect(rows.map((r) => r.name)).toEqual(['Client demo', 'Grant deadline']);
  });

  it('stores the date as the exact IsoDate text it was given', async () => {
    // `date` is `text`, and the text that goes in is the text that comes out —
    // no time component appears, no zone is applied, and nothing is reparsed. A
    // marker means one absolute calendar day, so a storage layer that
    // round-tripped it through a Date would be free to move it across a zone
    // boundary.
    await conn.db.insert(calendarMarker).values({
      id: 'cm-exact',
      scopeKind: 'work_package',
      scopeId: 'p1',
      date: PAST_THE_WEEKEND,
      name: 'Exactly this day',
      color: null,
      createdAt: 1_756_000_000,
    });

    const rows = await conn.db.select().from(calendarMarker);

    expect(rows[0]?.date).toBe('2026-08-24');
  });
});
