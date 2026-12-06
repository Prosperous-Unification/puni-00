import { constants, copyFileSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { expect, test } from 'bun:test';
import { sql } from 'drizzle-orm';

import { type Drizzle, openReadOnlyConnection } from './db';
import { OPEN } from './gate';
import { PlanEventRepository } from './plan-event';
import { openSqliteSource, type SqliteSource } from './source';
import { INCAPABLE_BACKEND_DEPENDENCY_CAPABILITY } from './testing/dependency-capability';
import { MERGED_LEGACY_MOVE_STEP, prepareLegacyMoveDatabase } from './testing/legacy-move-database';

const workPackageId = 'legacy-package';
const author = 'legacy-author';
const organizationId = 'legacy-org';
const foreignOrganizationId = 'foreign-archive-org';

async function withArchivedPlanEvents(
  epoch: 'pre_catalogue' | 'catalogue',
  read: (source: SqliteSource, statements: string[]) => Promise<void>,
) {
  const directory = mkdtempSync(join(tmpdir(), 'puni-historical-plan-event-'));
  const custody = { hasUnknownOwner: false };
  const statements: string[] = [];
  try {
    const archive = prepareLegacyMoveDatabase(directory, 'adjacent-progress', custody, 'merged');
    const path = epoch === 'pre_catalogue' ? join(directory, 'epoch116.db') : archive.path;
    if (epoch === 'pre_catalogue')
      copyFileSync(join(directory, 'before-catalogue.db'), path, constants.COPYFILE_EXCL);
    let source: SqliteSource;
    try {
      source = openSqliteSource({
        dbPath: path,
        dependencyCapability: INCAPABLE_BACKEND_DEPENDENCY_CAPABILITY,
        openReadOnlyConnection: (file) =>
          openReadOnlyConnection(file, {
            logQuery(query) {
              statements.push(query);
            },
          }),
      });
    } catch (cause: unknown) {
      custody.hasUnknownOwner = true;
      throw cause;
    }
    const outcome = await read(source, statements).then(
      () => ({ ok: true as const }),
      (cause: unknown) => ({ ok: false as const, cause }),
    );
    try {
      await source.close();
    } catch (cause: unknown) {
      custody.hasUnknownOwner = true;
      if (!outcome.ok)
        throw new AggregateError([outcome.cause, cause], 'Plan Event read and close failed', {
          cause,
        });
      throw cause;
    }
    if (!outcome.ok) throw outcome.cause;
  } finally {
    if (!custody.hasUnknownOwner) rmSync(directory, { recursive: true });
  }
}

function recordedEvents(db: Drizzle) {
  return db.all<{
    id: string;
    workPackageId: string;
    userId: string;
    kind: string;
    label: string;
    workItemId: string | null;
    stepId: string | null;
    before: string;
    after: string;
    beforeBytes: string;
    afterBytes: string;
    createdAt: number;
  }>(sql`
    SELECT id,work_package_id AS workPackageId,user_id AS userId,kind,label,
           work_item_id AS workItemId,step_id AS stepId,before,after,
           hex(before) AS beforeBytes,hex(after) AS afterBytes,created_at AS createdAt
    FROM plan_event WHERE work_package_id=${workPackageId}
    ORDER BY created_at DESC,id DESC
  `);
}

function scopedRead(source: SqliteSource, activeOrganizationId: string) {
  const observation = source.createWorkPackageObservation({
    activeOrganizationOf: () => () => Promise.resolve(activeOrganizationId),
    now: () => 1000,
  });
  return () =>
    observation.readHistory(
      {
        kind: 'human',
        principal: {
          id: author,
          username: author,
          scopes: ['read'],
          authentication: { kind: 'first_party', issuedAt: 1 },
        },
        expectedAccess: {
          kind: 'scoped',
          principal: { id: author },
          scope: { organizationId: activeOrganizationId, userId: author, cap: null },
        },
      },
      workPackageId,
      { kinds: ['progress'] },
    );
}

function expectNoWrites(statements: readonly string[]) {
  expect(
    statements.filter((statement) => /^(insert|update|delete|replace)\b/i.test(statement.trim())),
  ).toEqual([]);
}

test('reads genuine historical Plan Events unchanged at the epoch116 backup boundary', async () => {
  await withArchivedPlanEvents('pre_catalogue', async (source, statements) => {
    const { db } = source;
    expect(db.all('SELECT name FROM __drizzle_migrations ORDER BY name')).toHaveLength(116);
    expect(
      db.all("SELECT name FROM sqlite_master WHERE name IN ('step','step_identity_history')"),
    ).toEqual([{ name: 'step' }]);
    const original = recordedEvents(db);
    expect(original.map(({ kind, stepId }) => ({ kind, stepId }))).toEqual([
      { kind: 'move', stepId: 'legacy-dev' },
      { kind: 'progress', stepId: 'legacy-dev' },
    ]);
    const observation = source.createWorkPackageObservation({
      activeOrganizationOf: () => () => Promise.resolve(null),
      now: () => 1000,
    });
    expect(
      await observation.readHistory({ kind: 'legacy', actorId: author }, workPackageId, {}),
    ).toEqual({
      ok: true,
      value: original.map(({ before, after, beforeBytes, afterBytes, ...event }) => ({
        ...event,
        before: JSON.parse(before) as unknown,
        after: JSON.parse(after) as unknown,
      })),
    });
    expectNoWrites(statements);
    expect(recordedEvents(db)).toEqual(original);
  });
}, 60_000);

test('reads only admitted local historical Step identities under an activated scope', async () => {
  await withArchivedPlanEvents('catalogue', async (source, statements) => {
    const { db } = source;
    db.run(sql`
      INSERT INTO organization(id,name,legacy,created_at)
      VALUES(${foreignOrganizationId},'Foreign archive',0,1)
    `);
    db.run(sql`
      INSERT INTO organization_membership(organization_id,user_id,role,created_at)
      VALUES(${organizationId},${author},'member',1),(${foreignOrganizationId},${author},'member',1)
    `);
    db.run("UPDATE organization_activation SET state='activated',activated_at=1 WHERE singleton=1");
    db.run(sql`
      INSERT INTO step_definition(id,organization_id,code,name,estimate_unit,default_allowance_bps,
                                  position,defined_at_scope_kind,defined_at_scope_id,origin)
      VALUES('foreign-dev',${foreignOrganizationId},'dev','Dev','workdays',0,1,
             'organization',${foreignOrganizationId},'authored')
    `);
    db.run("INSERT INTO step_identity_history VALUES('foreign-retired-dev','foreign-dev',1)");
    expect(db.all('PRAGMA foreign_key_check')).toEqual([]);
    const original = recordedEvents(db);
    const aliases = () => db.all('SELECT * FROM step_identity_history ORDER BY old_step_id');
    const storedAliases = aliases();
    const readLocal = scopedRead(source, organizationId);
    const readForeign = scopedRead(source, foreignOrganizationId);
    expect(await readLocal()).toEqual({ ok: true, value: null });
    expect(await readForeign()).toEqual({ ok: true, value: null });
    expect(
      statements.filter((statement) => /\b(?:plan_event|step_identity_history)\b/i.test(statement)),
    ).toEqual([]);

    db.run(sql`
      INSERT INTO access_grant(id,organization_id,scope_kind,scope_id,subject_kind,subject_id,
                               role_id,origin,created_at)
      VALUES('archive-reader',${organizationId},'work_package',${workPackageId},'user',${author},
             'package-viewer','route',1)
    `);
    expect(await readLocal()).toMatchObject({
      ok: true,
      value: [
        {
          kind: 'progress',
          label: 'finish work on “destination”',
          stepId: MERGED_LEGACY_MOVE_STEP,
          before: {
            do: 'set_progress',
            workItemId: 'destination',
            stepId: MERGED_LEGACY_MOVE_STEP,
            state: 'in_progress',
          },
          after: {
            do: 'set_progress',
            workItemId: 'destination',
            stepId: MERGED_LEGACY_MOVE_STEP,
            state: 'done',
          },
        },
      ],
    });
    expectNoWrites(statements);
    expect(recordedEvents(db)).toEqual(original);
    expect(aliases()).toEqual(storedAliases);
  });
}, 60_000);

test('keeps Plan Event rows and Step aliases on one snapshot across a rival commit', async () => {
  await withArchivedPlanEvents('catalogue', async (source) => {
    const { db } = source;
    const path = db.get<{ file: string } | undefined>(
      "SELECT file FROM pragma_database_list WHERE name='main'",
    );
    if (path === undefined) throw new Error('archive path is absent');
    const original = recordedEvents(db);
    let changes = 0;
    const statements: string[] = [];
    const reader = openReadOnlyConnection(path.file, {
      logQuery(query) {
        statements.push(query);
        if (changes === 0 && /\bFROM sqlite_master\b/i.test(query)) {
          db.run("DELETE FROM step_identity_history WHERE old_step_id='legacy-dev'");
          changes += 1;
        }
      },
    });
    try {
      const events = new PlanEventRepository(reader.db, OPEN);
      expect(await events.listFor('absent-work-package', {})).toEqual([]);
      expect(changes).toBe(0);
      expect(await events.listFor(workPackageId, { limit: 1 })).toMatchObject([
        { kind: 'move', stepId: MERGED_LEGACY_MOVE_STEP },
      ]);
      expect(changes).toBe(1);
      expect(await events.listFor(workPackageId, { limit: 1 })).toMatchObject([
        { kind: 'move', stepId: 'legacy-dev' },
      ]);
      expectNoWrites(statements);
      expect(recordedEvents(db)).toEqual(original);
    } finally {
      reader.close();
    }
  });
}, 60_000);
