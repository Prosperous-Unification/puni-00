import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import type { WriteStamp } from '@wbs/core';
import { workItemRow } from '@wbs/core/testing/work-item-fixture';
import { workPackageRow } from '@wbs/store-memory/work-package-fixture';
import { afterEach, beforeEach, describe, expect, it } from 'bun:test';
import { sql } from 'drizzle-orm';

import { type Drizzle, openConnection, openExistingConnection } from './db';
import { EstimateRepository } from './estimate';
import { OPEN } from './gate';
import { runMigrations } from './migrate';
import { rollbackTo } from './migrate-down';
import { SpaceRepository } from './space';
import { removeSavedSpaces, restoreSpaces, saveSpaces } from './space-rollback';
import { isSqliteCleanupUnknown } from './sqlite-cleanup';
import { StepCatalogueRepository } from './step-catalogue';
import { copyRecoveryPrefix } from './testing/recovery-state';
import { MIGRATIONS_FOLDER as FOLDER, openSpaceDatabase } from './testing/space-database';
import { WorkItemRepository } from './work-item';
import { WorkPackageRepository } from './work-package';

const BEFORE_SPACES = '20260928200000_add_work_item_status_facts';
const SPACE_WINDOW = '20261110120100_space_holds_projects_people_teams';
const FIRST_PROJECT = 'fixture-parent-org-a';
const SECOND_PROJECT = 'rollback-second-org-a';
const OTHER_PROJECT = 'fixture-parent-org-b';
const wrote: WriteStamp = { at: 1, by: 'ada' };

describe('space rollback save, remove and restore', () => {
  let dir: string | undefined;
  let path: string | undefined;
  const uncertain: unknown[] = [];

  function acquireConnection(options?: Parameters<typeof openConnection>[1]) {
    if (path === undefined) throw new Error('space rollback database is absent');
    try {
      return options === undefined ? openExistingConnection(path) : openConnection(path, options);
    } catch (cause: unknown) {
      if (isSqliteCleanupUnknown(cause)) uncertain.push(cause);
      throw cause;
    }
  }

  function withinStore<T>(
    use: (db: Drizzle) => T,
    options?: Parameters<typeof openConnection>[1],
  ): T {
    const connection = acquireConnection(options);
    let value: T;
    try {
      value = use(connection.db);
    } catch (primary: unknown) {
      try {
        connection.close();
      } catch (cleanup: unknown) {
        uncertain.push(cleanup);
        throw new AggregateError([primary, cleanup], 'space rollback operation and close failed', {
          cause: cleanup,
        });
      }
      throw primary;
    }
    try {
      connection.close();
    } catch (cause: unknown) {
      uncertain.push(cause);
      throw cause;
    }
    return value;
  }

  async function withSpaceStore<T>(
    use: (store: SpaceRepository, db: Drizzle) => Promise<T>,
  ): Promise<T> {
    const connection = acquireConnection();
    let value: T;
    try {
      value = await use(new SpaceRepository(connection.db, OPEN), connection.db);
    } catch (primary: unknown) {
      try {
        connection.close();
      } catch (cleanup: unknown) {
        uncertain.push(cleanup);
        throw new AggregateError([primary, cleanup], 'space rollback repository and close failed', {
          cause: cleanup,
        });
      }
      throw primary;
    }
    try {
      connection.close();
    } catch (cause: unknown) {
      uncertain.push(cause);
      throw cause;
    }
    return value;
  }

  /** Keeps the public operator path; an unexpected wrapper failure retains the fixture. */
  function rollBackSpaces(folder: string): void {
    if (path === undefined) throw new Error('space rollback database is absent');
    try {
      rollbackTo(path, folder, BEFORE_SPACES);
    } catch (cause: unknown) {
      const expected =
        'rolling back ' +
        SPACE_WINDOW +
        ' failed: space project rollback requires restoring the verified window snapshot';
      if (!(cause instanceof Error) || cause.message !== expected) uncertain.push(cause);
      throw cause;
    }
  }

  beforeEach(async () => {
    if (dir !== undefined || uncertain.length !== 0)
      throw new Error('previous space rollback fixture is unsettled');
    dir = mkdtempSync(join(tmpdir(), 'wbs-space-rollback-'));
    try {
      path = await openSpaceDatabase(dir);
      withinStore((db) => {
        db.run(
          "INSERT INTO project(id,organization_id,name,created_at,created_by) VALUES('rollback-second-org-a','org-a','Rollback second',1,'ada')",
        );
        db.run("UPDATE work_package SET project_id='rollback-second-org-a' WHERE id='a2'");
        expect(
          db.all("SELECT id,project_id FROM work_package WHERE id IN ('a1','a2','b1') ORDER BY id"),
        ).toEqual([
          { id: 'a1', project_id: FIRST_PROJECT },
          { id: 'a2', project_id: SECOND_PROJECT },
          { id: 'b1', project_id: OTHER_PROJECT },
        ]);
        expect(db.all('PRAGMA foreign_key_check')).toEqual([]);
      });
      await withSpaceStore(async (store) => {
        expect(
          (await store.create({ id: 's-1', organizationId: 'org-a', name: 'Q3' }, wrote)).ok,
        ).toBe(true);
        expect(
          (await store.create({ id: 's-2', organizationId: 'org-b', name: 'Launch' }, wrote)).ok,
        ).toBe(true);
        expect(await store.addProject('org-a', 's-1', SECOND_PROJECT, null, wrote)).toEqual({
          ok: true,
          position: 10,
        });
        expect(
          await store.addProject('org-a', 's-1', FIRST_PROJECT, null, { at: 2, by: 'ada' }),
        ).toEqual({ ok: true, position: 5 });
        expect(await store.addProject('org-b', 's-2', OTHER_PROJECT, null, wrote)).toEqual({
          ok: true,
          position: 10,
        });
      });
    } catch (cause: unknown) {
      // A setup failure may precede a returned fixture owner; retain its directory for reconciliation.
      uncertain.push(cause);
      throw cause;
    }
  });

  afterEach(() => {
    if (dir === undefined) return;
    if (uncertain.length !== 0)
      throw new AggregateError(
        [...uncertain],
        'unsettled space rollback fixture retained at ' + dir,
        { cause: uncertain[0] },
      );
    rmSync(dir, { recursive: true });
    dir = undefined;
    path = undefined;
  });

  const snapshot = () =>
    withinStore((db) => ({
      spaces: db.all('SELECT * FROM space ORDER BY id'),
      assignments: db.all(
        'SELECT id AS project_id,organization_id,space_id,space_position FROM project WHERE space_id IS NOT NULL ORDER BY space_id,space_position,id',
      ),
    }));
  const fullSnapshot = () =>
    withinStore((db) => ({
      schema: db.all('SELECT type,name,tbl_name,sql FROM sqlite_master ORDER BY type,name'),
      tables: db
        .all<{ name: string }>("SELECT name FROM sqlite_master WHERE type='table' ORDER BY name")
        .map(({ name }) => ({
          name,
          rows: db.all('SELECT * FROM "' + name.replaceAll('"', '""') + '"').sort((left, right) => {
            const a = JSON.stringify(left),
              b = JSON.stringify(right);
            return a < b ? -1 : a > b ? 1 : 0;
          }),
        })),
    }));
  const ledger = () =>
    withinStore((db) =>
      db.all<{ name: string | null; hash: string }>(
        'SELECT name,hash FROM __drizzle_migrations ORDER BY created_at,name',
      ),
    );
  /** Independent filesystem names/raw SHA256s, without the rollback selector or saved ledger as its oracle. */
  const expectedLedger = (through?: string) =>
    readdirSync(FOLDER, { withFileTypes: true })
      .filter(
        (entry) => entry.isDirectory() && existsSync(join(FOLDER, entry.name, 'migration.sql')),
      )
      .map((entry) => entry.name)
      .filter((name) => through === undefined || name <= through)
      .sort()
      .map((name) => ({
        name,
        hash: createHash('sha256')
          .update(readFileSync(join(FOLDER, name, 'migration.sql')))
          .digest('hex'),
      }));

  it('roundtrips current-format spaces and exact project assignments without reversing a guarded window', () => {
    const before = snapshot();
    const projects = withinStore((db) => db.all('SELECT * FROM project ORDER BY id'));
    expect(withinStore((db) => db.all('SELECT * FROM space_person'))).toEqual([]);
    expect(withinStore((db) => db.all('SELECT * FROM space_team'))).toEqual([]);
    const saved = withinStore(saveSpaces);
    expect(saved).toMatchObject({ format: 'space-save', version: 2 });
    expect(saved.spaces.map(({ id, members }) => ({ id, members }))).toEqual([
      {
        id: 's-1',
        members: [
          { projectId: FIRST_PROJECT, position: 5 },
          { projectId: SECOND_PROJECT, position: 10 },
        ],
      },
      { id: 's-2', members: [{ projectId: OTHER_PROJECT, position: 10 }] },
    ]);
    expect(ledger()).toEqual(expectedLedger());
    const beforeLedger = ledger();
    expect(withinStore((db) => removeSavedSpaces(db, JSON.parse(JSON.stringify(saved))))).toBe(2);
    expect(snapshot()).toEqual({ spaces: [], assignments: [] });
    if (path === undefined) throw new Error('space rollback database is absent');
    try {
      runMigrations(path, FOLDER);
    } catch (cause: unknown) {
      if (isSqliteCleanupUnknown(cause)) uncertain.push(cause);
      throw cause;
    }
    expect(ledger()).toEqual(beforeLedger);
    expect(withinStore((db) => restoreSpaces(db, JSON.parse(JSON.stringify(saved))))).toBe(2);
    expect(snapshot()).toEqual(before);
    expect(withinStore((db) => db.all('SELECT * FROM project ORDER BY id'))).toEqual(projects);
    expect(ledger()).toEqual(beforeLedger);
  });

  it('saves headers and Project placements from one SQLite snapshot during a concurrent write', () => {
    const before = withinStore(saveSpaces);
    withinStore((writer) => {
      let wroteDuringSave = false;
      const saved = withinStore(saveSpaces, {
        logQuery(query) {
          if (wroteDuringSave || !query.startsWith('select ') || !query.includes('from "project"'))
            return;
          writer.transaction((tx) => {
            expect(tx.run("UPDATE space SET name='Committed rename' WHERE id='s-1'").changes).toBe(
              1,
            );
            expect(
              tx.run("UPDATE project SET space_position=25 WHERE id='rollback-second-org-a'")
                .changes,
            ).toBe(1);
          });
          wroteDuringSave = true;
        },
      });
      expect(saved).toEqual(before);
      expect(wroteDuringSave).toBe(true);
    });
    expect(withinStore(saveSpaces).spaces.at(0)).toMatchObject({
      id: 's-1',
      name: 'Committed rename',
      members: [
        { projectId: FIRST_PROJECT, position: 5 },
        { projectId: SECOND_PROJECT, position: 25 },
      ],
    });
  });

  const rollbackStep = 'a2000000-0000-4000-8000-000000000177';
  const rollbackLeaf = 'operator-protected-leaf';

  async function bindSpaceStep(
    db: Drizzle,
    organizationId: string,
    spaceId: string,
    stepId: string,
  ): Promise<void> {
    expect(
      await new StepCatalogueRepository(db, OPEN, 'owned').defineAndBindStep(
        organizationId,
        {
          id: stepId,
          code: 'rollback-step',
          name: 'Rollback Step',
          position: 10,
          defaultEstimateUnit: 'workdays',
          defaultAllowancePercent: 5,
        },
        {
          bindingId: 'operator-space-binding-' + spaceId,
          scopeKind: 'space',
          scopeId: spaceId,
          workItemTypeId: null,
          position: 10,
        },
        wrote,
      ),
    ).toMatchObject({ ok: true });
  }

  async function estimateLeaf(
    db: Drizzle,
    workPackageId: string,
    id: string,
    name: string,
    stepId: string,
    position = 10,
  ): Promise<void> {
    await new WorkItemRepository(db, OPEN).insert(
      workItemRow({ id, workPackageId, name, position }),
      [],
      wrote,
    );
    expect(
      await new EstimateRepository(db, OPEN).set(
        { workItemId: id, stepId, optimistic: 1, realistic: 2, pessimistic: 3 },
        wrote,
      ),
    ).toBe('written');
  }

  async function authorSpaceStep(hasEstimate: boolean): Promise<void> {
    await withSpaceStore(async (_spaces, db) => {
      await bindSpaceStep(db, 'org-a', 's-1', rollbackStep);
      if (hasEstimate)
        await estimateLeaf(db, 'a2', rollbackLeaf, 'Protected operator leaf', rollbackStep);
    });
  }

  it('refuses operator removal with the actual protected pair written after a matching v2 save', async () => {
    const saved = withinStore(saveSpaces);
    const savedPlacement = snapshot();
    await authorSpaceStep(true);
    expect(snapshot()).toEqual(savedPlacement);
    const before = fullSnapshot();
    let failure: unknown;
    try {
      withinStore((db) => removeSavedSpaces(db, saved));
    } catch (cause: unknown) {
      failure = cause;
    }
    expect(failure).toMatchObject({
      reason: 'step_nodes_in_use',
      count: 1,
      pairs: [
        {
          id: rollbackLeaf,
          name: 'Protected operator leaf',
          workPackageId: 'a2',
          stepId: rollbackStep,
          facts: ['estimate'],
        },
      ],
    });
    expect(fullSnapshot()).toEqual(before);
  });

  it('orders the exact combined capped list across Spaces and organizations by package bytes', async () => {
    const saved = withinStore(saveSpaces);
    const earlier = '\uE000';
    const later = '😀';
    const secondStep = 'a2000000-0000-4000-8000-000000000178';
    await withSpaceStore(async (_spaces, db) => {
      const packages = new WorkPackageRepository(db, OPEN);
      for (const [id, owner, projectId] of [
        [later, 'org-a', FIRST_PROJECT],
        [earlier, 'org-b', OTHER_PROJECT],
      ] as const) {
        await packages.createInOrganization(
          workPackageRow({ id, name: id, projectId }),
          [],
          wrote,
          owner,
          { id: crypto.randomUUID(), auditId: crypto.randomUUID() },
        );
      }
      await bindSpaceStep(db, 'org-a', 's-1', rollbackStep);
      await bindSpaceStep(db, 'org-b', 's-2', secondStep);
      for (let position = 1; position <= 200; position++)
        await estimateLeaf(
          db,
          later,
          'rank-' + String(position),
          'Rank ' + String(position),
          rollbackStep,
          position,
        );
      await estimateLeaf(db, earlier, 'earliest-package', 'Earliest package', secondStep);
    });
    const before = fullSnapshot();
    let failure: unknown;
    try {
      withinStore((db) => removeSavedSpaces(db, saved));
    } catch (cause: unknown) {
      failure = cause;
    }
    expect(failure).toMatchObject({
      reason: 'step_nodes_in_use',
      count: 201,
      pairs: [
        {
          id: 'earliest-package',
          name: 'Earliest package',
          workPackageId: earlier,
          stepId: secondStep,
          facts: ['estimate'],
        },
        ...Array.from({ length: 199 }, (_, index) => ({
          id: 'rank-' + String(index + 1),
          name: 'Rank ' + String(index + 1),
          workPackageId: later,
          stepId: rollbackStep,
          facts: ['estimate'],
        })),
      ],
    });
    expect(fullSnapshot()).toEqual(before);
  });

  it('refuses an unused Space Step binding that v2 cannot replay and changes no rows', async () => {
    const saved = withinStore(saveSpaces);
    await authorSpaceStep(false);
    const before = fullSnapshot();
    expect(() => withinStore(saveSpaces)).toThrow(/Space Step binding.*verified.*snapshot/);
    expect(() => withinStore((db) => removeSavedSpaces(db, saved))).toThrow(
      /Space Step binding.*verified.*snapshot/,
    );
    expect(fullSnapshot()).toEqual(before);
  });

  it('refuses to adopt a Step binding left orphaned by an old operator removal', async () => {
    const saved = withinStore(saveSpaces);
    await authorSpaceStep(false);
    withinStore((db) => {
      expect(
        db.run('UPDATE project SET space_id=NULL,space_position=NULL WHERE space_id IS NOT NULL')
          .changes,
      ).toBe(3);
      expect(db.run('DELETE FROM space').changes).toBe(2);
      expect(db.all("SELECT id FROM step_binding WHERE scope_kind='space'")).toEqual([
        { id: 'operator-space-binding-s-1' },
      ]);
    });
    const before = fullSnapshot();
    expect(() => withinStore((db) => restoreSpaces(db, saved))).toThrow(
      /Space Step binding.*verified.*snapshot/,
    );
    expect(fullSnapshot()).toEqual(before);
  });

  it('refuses to adopt a dangling Project assignment when restoring a saved empty Space', async () => {
    await withSpaceStore(async (store) => {
      expect(
        await store.create({ id: 's-3', organizationId: 'org-a', name: 'Empty' }, wrote),
      ).toMatchObject({ ok: true });
    });
    const saved = withinStore(saveSpaces);
    expect(saved.spaces.find(({ id }) => id === 's-3')?.members).toEqual([]);
    expect(withinStore((db) => removeSavedSpaces(db, saved))).toBe(3);
    withinStore((db) => {
      expect(
        db.run(
          "INSERT INTO project(id,organization_id,name,created_at,created_by) VALUES('unarchived-project','org-b','Unarchived Project',1,'ada')",
        ).changes,
      ).toBe(1);
      db.run('DROP TRIGGER project_space_organization_update');
      db.run('PRAGMA foreign_keys=OFF');
      expect(
        db.run("UPDATE project SET space_id='s-3',space_position=20 WHERE id='unarchived-project'")
          .changes,
      ).toBe(1);
      db.run('PRAGMA foreign_keys=ON');
      expect(db.get<{ foreign_keys: number }>('PRAGMA foreign_keys')).toEqual({ foreign_keys: 1 });
      expect(db.all('PRAGMA foreign_key_check')).toEqual([
        { table: 'project', rowid: 4, parent: 'space', fkid: 0 },
      ]);
    });
    const before = fullSnapshot();
    expect(() => withinStore((db) => restoreSpaces(db, saved))).toThrow(
      /saved Space s-3.*dangling Project unarchived-project/,
    );
    expect(fullSnapshot()).toEqual(before);
  });

  for (const beforeRetirement of [
    '20261115130000_add_step_catalogue',
    '20261118180000_add_resource_use_locations',
  ]) {
    it('recognizes a genuine pre-retirement catalogue at ' + beforeRetirement, async () => {
      const saved = withinStore(saveSpaces);
      await authorSpaceStep(true);
      if (path === undefined) throw new Error('space rollback database is absent');
      rollbackTo(path, FOLDER, beforeRetirement);
      expect(ledger()).toEqual(expectedLedger(beforeRetirement));
      const before = fullSnapshot();
      expect(() => withinStore((db) => removeSavedSpaces(db, saved))).toThrow(
        /Space Step binding.*verified.*snapshot/,
      );
      expect(fullSnapshot()).toEqual(before);
    });
  }

  it('refuses a missing binding table when the catalogue ledger records it', () => {
    const saved = withinStore(saveSpaces);
    withinStore((db) => db.run('DROP TABLE step_binding'));
    const before = fullSnapshot();
    expect(() => withinStore((db) => removeSavedSpaces(db, saved))).toThrow(
      'saved step identity schema disagrees with its catalogue ledger',
    );
    expect(fullSnapshot()).toEqual(before);
  });

  it('refuses inconsistent current retirement evidence rather than recognizing the older profile', async () => {
    const saved = withinStore(saveSpaces);
    await authorSpaceStep(true);
    withinStore((db) => db.run('DROP TABLE step_retirement'));
    const before = fullSnapshot();
    expect(() => withinStore((db) => removeSavedSpaces(db, saved))).toThrow(
      /retirement.*(absent|missing|schema|table)/i,
    );
    expect(fullSnapshot()).toEqual(before);
  });

  it('refuses a physically stored Project assigned to another organization’s Space', () => {
    const saved = withinStore(saveSpaces);
    withinStore((db) => {
      db.run('DROP TRIGGER project_space_organization_update');
      expect(
        db.run(
          "UPDATE project SET space_id='s-1',space_position=20 WHERE id='fixture-parent-org-b'",
        ).changes,
      ).toBe(1);
    });
    const before = fullSnapshot();
    expect(() => withinStore(saveSpaces)).toThrow(
      'saved Project assignment belongs to another organization',
    );
    expect(() => withinStore((db) => removeSavedSpaces(db, saved))).toThrow(
      'saved Project assignment belongs to another organization',
    );
    expect(fullSnapshot()).toEqual(before);
  });

  for (const [kind, statements] of [
    [
      'person engagement',
      [
        "INSERT INTO person(id,name) VALUES('rollback-person','Rollback Person')",
        "INSERT INTO person_organization(resource_id,organization_id,name) VALUES('rollback-person','org-a','Rollback Person')",
        "INSERT INTO space_person(space_id,person_id,organization_id,created_at,created_by) VALUES('s-1','rollback-person','org-a',1,'ada')",
      ],
    ],
    [
      'team engagement',
      [
        "INSERT INTO service_team(id,name) VALUES('rollback-team','Rollback Team')",
        "INSERT INTO service_team_organization(resource_id,organization_id,name) VALUES('rollback-team','org-a','Rollback Team')",
        "INSERT INTO space_team(space_id,service_team_id,organization_id,created_at,created_by) VALUES('s-1','rollback-team','org-a',1,'ada')",
      ],
    ],
    [
      'setting',
      [
        "INSERT INTO setting_value(scope_kind,scope_id,key,value_json,created_at,created_by) VALUES('space','s-1','timezone','\"UTC\"',1,'ada')",
      ],
    ],
    [
      'calendar marker',
      [
        "INSERT INTO calendar_marker(id,scope_kind,scope_id,date,name,created_at) VALUES('rollback-marker','space','s-1','2026-12-01','Rollback marker',1)",
      ],
    ],
  ] as const) {
    it('refuses to lose an unarchived Space ' + kind, () => {
      const saved = withinStore(saveSpaces);
      withinStore((db) => {
        for (const statement of statements) expect(db.run(statement).changes).toBe(1);
      });
      const before = fullSnapshot();
      const refusal = new RegExp('Space ' + kind + '.*verified.*snapshot');
      expect(() => withinStore(saveSpaces)).toThrow(refusal);
      expect(() => withinStore((db) => removeSavedSpaces(db, saved))).toThrow(refusal);
      expect(fullSnapshot()).toEqual(before);
    });
  }

  it('roundtrips valid v2 metadata IDs in arbitrary array order across native collations', async () => {
    await withSpaceStore(async (store) => {
      expect(
        await store.create({ id: '\uE000', organizationId: 'org-a', name: 'BMP' }, wrote),
      ).toMatchObject({ ok: true });
      expect(
        await store.create({ id: '😀', organizationId: 'org-a', name: 'Supplementary' }, wrote),
      ).toMatchObject({ ok: true });
    });
    const before = fullSnapshot();
    const saved = withinStore(saveSpaces);
    expect(
      withinStore((db) => removeSavedSpaces(db, { ...saved, spaces: saved.spaces.toReversed() })),
    ).toBe(4);
    expect(withinStore((db) => restoreSpaces(db, saved))).toBe(4);
    expect(fullSnapshot()).toEqual(before);
  });

  it('refuses duplicate saved Space and Project identities before restoration', () => {
    const saved = withinStore(saveSpaces);
    const first = saved.spaces.at(0);
    const second = saved.spaces.at(1);
    if (first === undefined || second === undefined)
      throw new Error('operator fixture needs two Spaces');
    const firstMember = first.members.at(0);
    if (firstMember === undefined) throw new Error('operator fixture needs a Project');
    expect(withinStore((db) => removeSavedSpaces(db, saved))).toBe(2);
    const before = fullSnapshot();
    for (const spaces of [
      [first, { ...second, id: first.id }],
      [first, { ...second, members: [firstMember] }],
    ]) {
      expect(() => withinStore((db) => restoreSpaces(db, { ...saved, spaces }))).toThrow(
        'invalid space save',
      );
      expect(fullSnapshot()).toEqual(before);
    }
  });

  for (const [phase, trigger, failure] of [
    [
      'remove',
      "CREATE TRIGGER suppress_late_space_write BEFORE UPDATE OF space_id ON project WHEN OLD.id='rollback-second-org-a' BEGIN SELECT RAISE(IGNORE); END",
      /detach every saved Project/,
    ],
    [
      'remove',
      "CREATE TRIGGER suppress_late_space_write BEFORE DELETE ON space WHEN OLD.id='s-2' BEGIN SELECT RAISE(IGNORE); END",
      /remove every saved Space/,
    ],
    [
      'restore',
      "CREATE TRIGGER suppress_late_space_write BEFORE INSERT ON space WHEN NEW.id='s-2' BEGIN SELECT RAISE(IGNORE); END",
      /restore saved Space s-2/,
    ],
    [
      'restore',
      "CREATE TRIGGER suppress_late_space_write BEFORE UPDATE OF space_id ON project WHEN OLD.id='rollback-second-org-a' BEGIN SELECT RAISE(IGNORE); END",
      /restore saved Project rollback-second-org-a/,
    ],
  ] as const) {
    it('rolls back earlier changes when a native receipt cannot ' + failure.source, () => {
      const saved = withinStore(saveSpaces);
      if (phase === 'restore') expect(withinStore((db) => removeSavedSpaces(db, saved))).toBe(2);
      withinStore((db) => db.run(trigger));
      const before = fullSnapshot();
      expect(() =>
        withinStore((db) => (phase === 'restore' ? restoreSpaces : removeSavedSpaces)(db, saved)),
      ).toThrow(failure);
      expect(fullSnapshot()).toEqual(before);
    });
  }

  it('refuses the full old rollback with authored projects and engagements, retaining every schema row and full ledger', async () => {
    if (dir === undefined) throw new Error('space rollback fixture directory is absent');
    const windowDirectory = join(dir, 'space-window');
    mkdirSync(windowDirectory);
    const folder = copyRecoveryPrefix(windowDirectory, SPACE_WINDOW);
    path = join(windowDirectory, 'store.db');
    try {
      runMigrations(path, folder);
    } catch (cause: unknown) {
      if (isSqliteCleanupUnknown(cause)) uncertain.push(cause);
      throw cause;
    }
    withinStore((db) => {
      db.run("INSERT INTO users(id,username,created_at) VALUES('ada','ada',1)");
      db.run("INSERT INTO organization(id,name,created_at) VALUES('org-a','A',1),('org-b','B',1)");
      db.run(
        "INSERT INTO project(id,organization_id,name,created_at,created_by) VALUES('fixture-parent-org-a','org-a','Fixture A',1,'ada'),('rollback-second-org-a','org-a','Rollback second',1,'ada'),('fixture-parent-org-b','org-b','Fixture B',1,'ada')",
      );
      db.run(
        "INSERT INTO work_package(id,project_id,name,created_at,created_by) VALUES('a1','fixture-parent-org-a','A1',1,'ada'),('a2','rollback-second-org-a','A2',1,'ada'),('a3','fixture-parent-org-a','A3',1,'ada'),('a4','fixture-parent-org-a','A4',1,'ada'),('b1','fixture-parent-org-b','B1',1,'ada')",
      );
      db.run(
        "INSERT INTO work_package_organization(resource_id,organization_id) VALUES('a1','org-a'),('a2','org-a'),('a3','org-a'),('a4','org-a'),('b1','org-b')",
      );
      db.run("INSERT INTO person(id,name) VALUES('rollback-person','Rollback Person')");
      db.run(
        "INSERT INTO person_organization(resource_id,organization_id,name) VALUES('rollback-person','org-a','Rollback Person')",
      );
      db.run("INSERT INTO service_team(id,name) VALUES('rollback-team','Rollback Team')");
      db.run(
        "INSERT INTO service_team_organization(resource_id,organization_id,name) VALUES('rollback-team','org-a','Rollback Team')",
      );
    });
    await withSpaceStore(async (store) => {
      expect(
        (await store.create({ id: 's-1', organizationId: 'org-a', name: 'Q3' }, wrote)).ok,
      ).toBe(true);
      expect(
        (await store.create({ id: 's-2', organizationId: 'org-b', name: 'Launch' }, wrote)).ok,
      ).toBe(true);
      withinStore((db) => {
        // The historical rollback fixture only admits SPACE_WINDOW, before the current Step catalogue.
        for (const [projectId, spaceId, position, updatedAt] of [
          [SECOND_PROJECT, 's-1', 10, 1],
          [FIRST_PROJECT, 's-1', 5, 2],
          [OTHER_PROJECT, 's-2', 10, 1],
        ] as const) {
          expect(
            db.run(
              sql`UPDATE project SET space_id=${spaceId}, space_position=${position}, revision=1, updated_at=${updatedAt} WHERE id=${projectId}`,
            ).changes,
          ).toBe(1);
        }
        expect(db.run("UPDATE space SET revision=2, updated_at=2 WHERE id='s-1'").changes).toBe(1);
        expect(db.run("UPDATE space SET revision=1, updated_at=1 WHERE id='s-2'").changes).toBe(1);
      });
      expect(await store.addPerson('org-a', 's-1', 'rollback-person', wrote)).toBe(true);
      expect(await store.addTeam('org-a', 's-1', 'rollback-team', wrote)).toBe(true);
    });
    const expected = expectedLedger(SPACE_WINDOW);
    expect(ledger()).toEqual(expected);
    expect(ledger().at(-1)?.name).toBe(SPACE_WINDOW);
    const before = fullSnapshot();
    expect(() => {
      rollBackSpaces(folder);
    }).toThrow(
      'rolling back ' +
        SPACE_WINDOW +
        ' failed: space project rollback requires restoring the verified window snapshot',
    );
    expect(fullSnapshot()).toEqual(before);
    expect(ledger()).toEqual(expected);
  });

  it('refuses to remove a save that no longer matches, deleting nothing', async () => {
    const saved = withinStore(saveSpaces);
    expect(
      await withSpaceStore((store) =>
        store.moveProject('org-a', 's-1', SECOND_PROJECT, null, { at: 3, by: 'ada' }),
      ),
    ).toEqual({ ok: true, position: 2 });
    const moved = snapshot();
    // Historical version1 comparison evidence; this control now mutates an actual project assignment.
    // Proof, observed 2026-09-29: with the comparison reduced to the count of
    // spaces, this remove deleted both spaces instead of throwing.
    expect(() => withinStore((db) => removeSavedSpaces(db, saved))).toThrow(/does not match/);
    expect(snapshot()).toEqual(moved);

    await withSpaceStore((store) =>
      store.create({ id: 's-3', organizationId: 'org-a', name: 'Later' }, wrote),
    );
    expect(() => withinStore((db) => removeSavedSpaces(db, saveSpaces(db)))).not.toThrow();
    expect(snapshot()).toEqual({ spaces: [], assignments: [] });
  });

  it('refuses the whole restore when a saved project is gone', () => {
    const saved = withinStore(saveSpaces);
    withinStore((db) => removeSavedSpaces(db, saved));
    withinStore((db) => {
      db.run("DELETE FROM work_package WHERE id='a2'");
      db.run("DELETE FROM project WHERE id='rollback-second-org-a'");
      expect(db.all('PRAGMA foreign_key_check')).toEqual([]);
    });
    const before = fullSnapshot();
    // Historical version1 package-owner proof; this current control addresses the saved project.
    // Proof, observed 2026-09-29: with the ownership check skipped, this
    // restore threw drizzle's `Failed query: insert into "space_work_package" …`
    // instead; the check is what makes the refusal name the work package and owner.
    // Either way nothing was written, which the snapshot below holds.
    expect(() => withinStore((db) => restoreSpaces(db, saved))).toThrow(
      /project rollback-second-org-a, which organization org-a no longer owns/,
    );
    expect(fullSnapshot()).toEqual(before);
    expect(snapshot()).toEqual({ spaces: [], assignments: [] });
  });

  it('refuses the whole restore when a saved project has changed organization', () => {
    const saved = withinStore(saveSpaces);
    withinStore((db) => removeSavedSpaces(db, saved));
    withinStore((db) => {
      db.run("DELETE FROM work_package WHERE id='a2'");
      db.run("UPDATE project SET organization_id='org-b' WHERE id='rollback-second-org-a'");
      expect(db.all('PRAGMA foreign_key_check')).toEqual([]);
    });
    const before = fullSnapshot();
    expect(() => withinStore((db) => restoreSpaces(db, saved))).toThrow(
      /project rollback-second-org-a, which organization org-a no longer owns/,
    );
    expect(fullSnapshot()).toEqual(before);
    expect(snapshot()).toEqual({ spaces: [], assignments: [] });
  });

  it('refuses the whole restore, naming it, over a name now taken', async () => {
    const saved = withinStore(saveSpaces);
    withinStore((db) => removeSavedSpaces(db, saved));
    await withSpaceStore((store) =>
      store.create({ id: 's-9', organizationId: 'org-a', name: 'Q3' }, wrote),
    );
    const before = fullSnapshot();
    expect(() => withinStore((db) => restoreSpaces(db, saved))).toThrow(
      /saved space s-1 is named Q3, which organization org-a already holds/,
    );
    expect(fullSnapshot()).toEqual(before);
    expect(snapshot().spaces).toHaveLength(1);
  });

  it('refuses the whole restore, naming it, when an author is no longer a user', () => {
    const saved = withinStore(saveSpaces);
    withinStore((db) => removeSavedSpaces(db, saved));
    const ghostly = {
      ...saved,
      spaces: saved.spaces.map((each) =>
        each.id === 's-2' ? { ...each, createdBy: 'ghost' } : each,
      ),
    };
    const before = fullSnapshot();
    expect(() => withinStore((db) => restoreSpaces(db, ghostly))).toThrow(
      /saved space s-2 was created by ghost, who is no longer a user/,
    );
    expect(fullSnapshot()).toEqual(before);
    expect(snapshot()).toEqual({ spaces: [], assignments: [] });
  });

  it('refuses to remove a save whose one field differs, deleting nothing', () => {
    const saved = withinStore(saveSpaces);
    const edited = {
      ...saved,
      spaces: saved.spaces.map((each) =>
        each.id === 's-1'
          ? { ...each, members: each.members.map((member) => ({ ...member, position: 99 })) }
          : each,
      ),
    };
    const before = fullSnapshot();
    expect(() => withinStore((db) => removeSavedSpaces(db, edited))).toThrow(/does not match/);
    expect(fullSnapshot()).toEqual(before);
    expect(snapshot().spaces).toHaveLength(2);
  });

  it('refuses version1 member-author history and malformed current saves before touching the database', () => {
    const saved = withinStore(saveSpaces);
    const legacy = {
      format: 'space-save',
      version: 1,
      spaces: [
        {
          id: 's-2',
          organizationId: 'org-b',
          name: 'Launch',
          revision: 1,
          createdAt: 1,
          updatedAt: 1,
          createdBy: 'ada',
          members: [
            {
              workPackageId: 'b1',
              position: 10,
              createdAt: 1,
              updatedAt: null,
              createdBy: 'ghost',
            },
          ],
        },
      ],
    };
    const before = fullSnapshot();
    for (const malformed of [
      null,
      legacy,
      { ...saved, format: 'typed-dependency-save' },
      { ...saved, spaces: [{ id: 's-1' }] },
      { ...saved, extra: true },
      {
        ...saved,
        spaces: saved.spaces.map((each) => ({
          ...each,
          members: each.members.map((member) => ({ ...member, createdBy: 'ghost' })),
        })),
      },
    ]) {
      expect(() => withinStore((db) => removeSavedSpaces(db, malformed))).toThrow(
        /invalid space save/,
      );
      expect(() => withinStore((db) => restoreSpaces(db, malformed))).toThrow(/invalid space save/);
      expect(fullSnapshot()).toEqual(before);
    }
    expect(snapshot().spaces).toHaveLength(2);
  });
});
