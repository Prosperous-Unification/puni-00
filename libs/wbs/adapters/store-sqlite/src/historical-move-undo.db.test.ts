import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { servicesOver } from '@wbs/core/compose';
import { createPlanCommandRunner } from '@wbs/core/module/plan-commands/composition';
import { clockOf } from '@wbs/core/ports/clock';
import { LEGACY_EDIT_ADMISSION } from '@wbs/core/ports/edit-admission';
import { createLocalDependencyContext } from '@wbs/core/service/dependency-context';
import { recordingBroadcaster } from '@wbs/core/testing/broadcast-fixture';
import { localCommandAccess } from '@wbs/core/testing/organization-access-fixture';
import { fastScheduler } from '@wbs/core/testing/scheduler-fixture';
import { expect, test } from 'bun:test';
import { sql } from 'drizzle-orm';

import type { Drizzle } from './db';
import { openSqliteSource } from './source';
import { INCAPABLE_BACKEND_DEPENDENCY_CAPABILITY } from './testing/dependency-capability';
import {
  type LegacyMoveCase,
  MERGED_LEGACY_MOVE_STEP,
  prepareLegacyMoveDatabase,
} from './testing/legacy-move-database';

const packageId = 'legacy-package',
  author = 'legacy-author';
const cases: readonly LegacyMoveCase[] = ['restore-progress', 'restore-progress-blockage'];

function readState(db: Drizzle) {
  return {
    schema: db.all('SELECT type,name,tbl_name,sql FROM sqlite_master ORDER BY type,name'),
    tables: db
      .all<{ name: string }>("SELECT name FROM sqlite_master WHERE type='table' ORDER BY name")
      .map(({ name }) => ({
        name,
        rows: db.all('SELECT * FROM "' + name.replaceAll('"', '""') + '" ORDER BY rowid'),
      })),
  };
}

async function openFixture(kind: LegacyMoveCase, stepIdentity: 'original' | 'merged' = 'original') {
  const directory = mkdtempSync(join(tmpdir(), 'puni-historical-move-')),
    custody = { hasUnknownOwner: false };
  let source: ReturnType<typeof openSqliteSource> | undefined;
  try {
    const archived = prepareLegacyMoveDatabase(directory, kind, custody, stepIdentity),
      queries: string[] = [];
    let observeQuery: ((query: string) => void) | undefined;
    try {
      source = openSqliteSource({
        dbPath: archived.path,
        dependencyCapability: INCAPABLE_BACKEND_DEPENDENCY_CAPABILITY,
        logger: {
          logQuery(query) {
            queries.push(query);
            observeQuery?.(query);
          },
        },
      });
    } catch (cause: unknown) {
      custody.hasUnknownOwner = true;
      throw cause;
    }
    const opened = source,
      broadcast = recordingBroadcaster();
    let now = 1000;
    const clock = clockOf({ now: () => now, newId: () => crypto.randomUUID() });
    const compose = (
      stores: Parameters<typeof servicesOver>[0],
      announcements: Parameters<typeof servicesOver>[1]['broadcast'] = broadcast,
    ) =>
      servicesOver(stores, {
        dependencyContext: createLocalDependencyContext(stores),
        admission: LEGACY_EDIT_ADMISSION,
        clock,
        broadcast: announcements,
        scheduler: fastScheduler,
      });
    const runner = createPlanCommandRunner({
      commandAccess: localCommandAccess,
      uow: opened.uow,
      announcements: broadcast,
      publicServices: compose(opened.stores),
      batchServices: (scope, announcements) => compose(scope.stores, announcements),
    });
    if (kind === 'adjacent-progress') {
      expect(archived.producer).toMatchObject({
        schema: 'puni-genuine-adjacent-progress-v1',
        scenario: kind,
        sourceCommit: 'c8018843e6ff6827f7d97b67ff986cc717656578',
        before: {
          progress: [
            {
              work_item_id: 'destination',
              step_id: 'legacy-dev',
              state: 'in_progress',
              stated_at: 103,
            },
            { work_item_id: 'moving', step_id: 'legacy-dev', state: 'in_progress', stated_at: 11 },
          ],
        },
      });
      expect(archived.control).toMatchObject({
        scenario: kind,
        progress: { ok: true },
        move: { ok: true },
        afterProgress: {
          progress: [
            { work_item_id: 'destination', step_id: 'legacy-dev', state: 'done', stated_at: 104 },
            { work_item_id: 'moving', step_id: 'legacy-dev', state: 'in_progress', stated_at: 11 },
          ],
        },
        afterMove: {
          progress: [
            { work_item_id: 'moving', step_id: 'legacy-dev', state: 'in_progress', stated_at: 11 },
          ],
        },
      });
    } else {
      expect(archived.producer).toMatchObject({
        schema: 'puni-genuine-history-producer-v1',
        scenario: kind,
        sourceCommit: 'c8018843e6ff6827f7d97b67ff986cc717656578',
        expected: true,
        replay: 'undo',
        setupRefusal: null,
      });
      expect(archived.control).toMatchObject({
        scenario: kind,
        replay: 'undo',
        expected: true,
        outcome: { ok: true },
        before: {
          progress: [
            { work_item_id: 'moving', step_id: 'legacy-dev', state: 'in_progress', stated_at: 11 },
          ],
        },
      });
    }
    return {
      source: opened,
      runner,
      compose,
      queries,
      broadcast,
      observeQueries(observe: ((query: string) => void) | undefined) {
        observeQuery = observe;
      },
      setTime(value: number) {
        now = value;
      },
      async close() {
        try {
          await opened.close();
        } catch (cause: unknown) {
          custody.hasUnknownOwner = true;
          throw cause;
        }
        rmSync(directory, { recursive: true });
      },
    };
  } catch (primary: unknown) {
    if (source !== undefined)
      try {
        await source.close();
      } catch (cleanup: unknown) {
        throw new AggregateError(
          [primary, cleanup],
          'historical move setup and close failed; retained ' + directory,
          { cause: cleanup },
        );
      }
    if (custody.hasUnknownOwner)
      throw new Error('Historical move fixture retained at ' + directory, { cause: primary });
    rmSync(directory, { recursive: true });
    throw primary;
  }
}

for (const kind of cases) {
  for (const boundary of ['runner', 'borrowed'] as const)
    test(`genuine ${kind} keeps moving time, reapplied statement time and exact blockages through ${boundary} undo redo undo`, async () => {
      const fixture = await openFixture(kind);
      try {
        const { source } = fixture;
        const history = source.db.all('SELECT * FROM plan_event ORDER BY rowid');
        const recipes = () =>
          source.db.all('SELECT id,payload,inverse FROM command_journal ORDER BY seq');
        const originalRecipes = recipes();
        const progress = () =>
          source.db.all(
            'SELECT work_item_id,step_id,state,stated_at FROM step_progress ORDER BY work_item_id,step_id',
          );
        const blockages = () =>
          source.db.all(
            'SELECT work_item_id,step_id,blocked_at FROM step_blockage ORDER BY work_item_id,step_id',
          );
        const replay = async (direction: 'undo' | 'redo') =>
          boundary === 'runner'
            ? await fixture.runner[direction](packageId, author)
            : await source.uow.run(async ({ stores }) => {
                const outcome = await fixture
                  .compose(stores)
                  .workItems[direction](packageId, author);
                return { commit: outcome.ok, value: outcome };
              });
        expect(await replay('undo')).toMatchObject({ ok: true });
        expect(await source.stores.workItems.findById('moving')).toMatchObject({ parentId: null });
        // Proof: zeroing replay statement time failed the actual predecessor's1000/1002 assertions (genuine-move-fault-progress-time-v1).
        expect(progress()).toEqual([
          { work_item_id: 'destination', step_id: 'legacy-dev', state: 'done', stated_at: 1000 },
          { work_item_id: 'moving', step_id: 'legacy-dev', state: 'in_progress', stated_at: 11 },
        ]);
        expect(blockages()).toEqual(
          kind === 'restore-progress-blockage'
            ? [
                { work_item_id: 'destination', step_id: 'legacy-dev', blocked_at: -20 },
                { work_item_id: 'moving', step_id: 'legacy-dev', blocked_at: -10 },
              ]
            : [],
        );
        fixture.setTime(1001);
        expect(await replay('redo')).toMatchObject({ ok: true });
        expect(await source.stores.workItems.findById('moving')).toMatchObject({
          parentId: 'destination',
        });
        expect(progress()).toEqual([
          { work_item_id: 'moving', step_id: 'legacy-dev', state: 'in_progress', stated_at: 11 },
        ]);
        expect(blockages()).toEqual(
          kind === 'restore-progress-blockage'
            ? [{ work_item_id: 'moving', step_id: 'legacy-dev', blocked_at: -10 }]
            : [],
        );
        fixture.setTime(1002);
        expect(await replay('undo')).toMatchObject({ ok: true });
        expect(progress()).toEqual([
          { work_item_id: 'destination', step_id: 'legacy-dev', state: 'done', stated_at: 1002 },
          { work_item_id: 'moving', step_id: 'legacy-dev', state: 'in_progress', stated_at: 11 },
        ]);
        expect(source.db.all('SELECT * FROM plan_event ORDER BY rowid')).toEqual(history);
        expect(recipes()).toEqual(originalRecipes);
      } finally {
        await fixture.close();
      }
    });

  for (const drift of ['state', 'time', 'missing'] as const)
    test(`genuine ${kind} refuses native ${drift} drift before redo clears progress or blockage`, async () => {
      const fixture = await openFixture(kind);
      try {
        const { source } = fixture;
        expect(await fixture.runner.undo(packageId, author)).toMatchObject({ ok: true });
        const original = source.db
          .all<{
            work_item_id: string;
            step_id: string;
            state: string;
            stated_at: number;
            created_at: number;
            updated_at: number;
            created_by: string;
          }>(
            "SELECT * FROM step_progress WHERE work_item_id='destination' AND step_id='legacy-dev'",
          )
          .at(0);
        if (original === undefined)
          throw new Error('Genuine undo did not restore destination progress');
        // Isolated native stored-fact fault keeps row revisions exact, reaching the recorded snapshot guard rather than the ordinary write-version guard.
        if (drift === 'missing')
          source.db.run(
            "DELETE FROM step_progress WHERE work_item_id='destination' AND step_id='legacy-dev'",
          );
        else
          source.db.run(
            sql`UPDATE step_progress SET state=${drift === 'state' ? 'in_progress' : original.state}, stated_at=${drift === 'time' ? 456 : original.stated_at} WHERE work_item_id='destination' AND step_id='legacy-dev'`,
          );
        const before = readState(source.db);
        fixture.queries.length = 0;
        const refused = await source.uow.run(async ({ stores }) => ({
          commit: false,
          value: await fixture.compose(stores).workItems.redo(packageId, author),
        }));
        // Proof: bypassing the pre-batch snapshot accepted both genuine state drifts (genuine-move-fault-snapshot-v1).
        expect(refused).toMatchObject({
          ok: false,
          reason: 'stale_undo',
          detail: 'progress on a guarded work item changed since this command.',
        });
        expect(
          fixture.queries.filter((query) =>
            /^(insert into|update|delete from) "(work_item|step_progress|step_blockage)"/i.test(
              query,
            ),
          ),
        ).toEqual([]);
        expect(readState(source.db)).toEqual(before);
        source.db.run(
          "DELETE FROM step_progress WHERE work_item_id='destination' AND step_id='legacy-dev'",
        );
        source.db.run(
          sql`INSERT INTO step_progress(work_item_id,step_id,state,stated_at,created_at,updated_at,created_by) VALUES(${original.work_item_id},${original.step_id},${original.state},${original.stated_at},${original.created_at},${original.updated_at},${original.created_by})`,
        );
        expect(await fixture.runner.redo(packageId, author)).toMatchObject({ ok: true });
      } finally {
        await fixture.close();
      }
    });
}

for (const [statement, diagnostic, trigger] of [
  [
    'progress',
    'step progress write did not affect exactly one row',
    "CREATE TRIGGER suppress_replay_progress BEFORE INSERT ON step_progress WHEN NEW.work_item_id='destination' AND NEW.step_id='legacy-dev' BEGIN SELECT RAISE(IGNORE); END",
  ],
  [
    'revision',
    'step progress write did not advance its work item revision',
    "CREATE TRIGGER suppress_replay_progress BEFORE UPDATE OF revision ON work_item WHEN OLD.id='destination' AND EXISTS(SELECT 1 FROM step_progress WHERE work_item_id='destination' AND step_id='legacy-dev' AND stated_at=1000) BEGIN SELECT RAISE(IGNORE); END",
  ],
] as const)
  for (const boundary of ['runner', 'borrowed'] as const)
    test(`genuine move undo rolls back its earlier placement after suppressed native ${statement} in ${boundary}`, async () => {
      const fixture = await openFixture('restore-progress');
      try {
        const { source } = fixture;
        const placement = () =>
          source.db.get<{ parent_id: string | null }>(
            "SELECT parent_id FROM work_item WHERE id='moving'",
          );
        const statementOfDestination = () =>
          source.db.all<{ stated_at: number }>(
            "SELECT stated_at FROM step_progress WHERE work_item_id='destination' AND step_id='legacy-dev'",
          );
        const undo = () =>
          boundary === 'runner'
            ? fixture.runner.undo(packageId, author)
            : source.uow.run(async ({ stores }) => {
                const outcome = await fixture.compose(stores).workItems.undo(packageId, author);
                return { commit: outcome.ok, value: outcome };
              });
        expect(placement()).toEqual({ parent_id: 'destination' });
        expect(statementOfDestination()).toEqual([]);
        const cursor = () =>
          source.db.all<{ id: string; undone: number }>(
            'SELECT id,undone FROM command_journal ORDER BY seq',
          );
        const originalCursor = cursor();
        expect(originalCursor).toHaveLength(1);
        expect(originalCursor.at(0)?.undone).toBe(0);
        const original = readState(source.db);
        source.db.run(trigger);
        const before = readState(source.db);
        const placementsAtWrite: ReturnType<typeof placement>[] = [];
        const factsAtRevision: { stated_at: number }[][] = [];
        fixture.observeQueries((query) => {
          if (/^insert into "step_progress"/i.test(query)) placementsAtWrite.push(placement());
          if (statement === 'revision' && /^update "work_item" set "revision"/i.test(query)) {
            const pending = statementOfDestination();
            if (pending.length !== 0) factsAtRevision.push(pending);
          }
        });
        let failure: unknown;
        let completed = false;
        try {
          completed = (await undo()).ok;
        } catch (cause: unknown) {
          failure = cause;
        }
        fixture.observeQueries(undefined);
        expect(placementsAtWrite).toEqual([{ parent_id: null }]);
        expect(factsAtRevision).toEqual(statement === 'revision' ? [[{ stated_at: 1000 }]] : []);
        expect({
          completed,
          placement: placement(),
          cursor: cursor(),
          publications: fixture.broadcast.published.length,
        }).toEqual({
          completed: false,
          placement: { parent_id: 'destination' },
          cursor: originalCursor,
          publications: 0,
        });
        expect(failure).toHaveProperty('message', diagnostic);
        expect(statementOfDestination()).toEqual([]);
        expect(readState(source.db)).toEqual(before);
        source.db.run('DROP TRIGGER suppress_replay_progress');
        expect(readState(source.db)).toEqual(original);
        expect(await undo()).toMatchObject({ ok: true });
        expect(cursor()).toEqual(originalCursor.map((entry) => ({ ...entry, undone: 1 })));
        expect(placement()).toEqual({ parent_id: null });
        expect(statementOfDestination()).toEqual([{ stated_at: 1000 }]);
      } finally {
        await fixture.close();
      }
    }, 60000);

for (const kind of cases)
  for (const boundary of ['runner', 'borrowed'] as const)
    test(`genuine archived ${kind} resolves a merged Step with unchanged journal recipes through ${boundary}`, async () => {
      const fixture = await openFixture(kind, 'merged');
      try {
        const { source } = fixture;
        const progress = () =>
          source.db.all(
            'SELECT work_item_id,step_id,state,stated_at FROM step_progress ORDER BY work_item_id,step_id',
          );
        const blockages = () =>
          source.db.all(
            'SELECT work_item_id,step_id,blocked_at FROM step_blockage ORDER BY work_item_id,step_id',
          );
        const journal = () =>
          source.db.all<{
            id: string;
            payload: string;
            inverse: string;
            preconditions: string;
            undone: number;
          }>('SELECT id,payload,inverse,preconditions,undone FROM command_journal ORDER BY seq');
        const original = journal().at(0);
        if (original === undefined) throw new Error('archived move journal entry is absent');
        const events = source.db.all('SELECT * FROM plan_event ORDER BY rowid');
        expect(original.payload).toContain('"stepId":"legacy-dev"');
        expect(original.inverse).toContain('"stepId":"legacy-dev"');
        expect(original.undone).toBe(0);
        expect(
          source.db.all("SELECT id FROM step_definition WHERE id IN ('legacy-dev','a-legacy-dev')"),
        ).toEqual([{ id: MERGED_LEGACY_MOVE_STEP }]);
        const before = readState(source.db);
        expect(
          await source.stores.progress.set(
            { workItemId: 'moving', stepId: 'legacy-dev', state: 'done', statedAt: 444 },
            { by: author, at: 444 },
          ),
        ).toBe('unknown_step');
        expect(readState(source.db)).toEqual(before);
        const replay = (direction: 'undo' | 'redo') =>
          boundary === 'runner'
            ? fixture.runner[direction](packageId, author)
            : source.uow.run(async ({ stores }) => {
                const outcome = await fixture
                  .compose(stores)
                  .workItems[direction](packageId, author);
                return { commit: outcome.ok, value: outcome };
              });
        const preservedRecipe = {
          id: original.id,
          payload: original.payload,
          inverse: original.inverse,
        };
        const moving = {
          work_item_id: 'moving',
          step_id: MERGED_LEGACY_MOVE_STEP,
          state: 'in_progress',
          stated_at: 11,
        };
        for (const [direction, at] of [
          ['undo', 1000],
          ['redo', 1001],
          ['undo', 1002],
        ] as const) {
          fixture.setTime(at);
          expect(await replay(direction)).toMatchObject({ ok: true });
          expect(await source.stores.workItems.findById('moving')).toMatchObject({
            parentId: direction === 'undo' ? null : 'destination',
          });
          expect(progress()).toEqual(
            direction === 'undo'
              ? [
                  {
                    work_item_id: 'destination',
                    step_id: MERGED_LEGACY_MOVE_STEP,
                    state: 'done',
                    stated_at: at,
                  },
                  moving,
                ]
              : [moving],
          );
          expect(blockages()).toEqual(
            kind === 'restore-progress-blockage'
              ? [
                  ...(direction === 'undo'
                    ? [
                        {
                          work_item_id: 'destination',
                          step_id: MERGED_LEGACY_MOVE_STEP,
                          blocked_at: -20,
                        },
                      ]
                    : []),
                  { work_item_id: 'moving', step_id: MERGED_LEGACY_MOVE_STEP, blocked_at: -10 },
                ]
              : [],
          );
          const entries = journal();
          expect(entries).toHaveLength(1);
          expect(entries.at(0)).toMatchObject({
            ...preservedRecipe,
            undone: direction === 'undo' ? 1 : 0,
          });
          const rawProgress = source.db.get<{ stepId: string | null }>(
            "SELECT json_extract(preconditions, '$.moveProgress.destination[0].stepId') AS stepId FROM command_journal",
          );
          expect(rawProgress).toEqual({ stepId: direction === 'undo' ? 'legacy-dev' : null });
          expect(source.db.all('SELECT * FROM plan_event ORDER BY rowid')).toEqual(events);
        }
      } finally {
        await fixture.close();
      }
    }, 60000);

for (const [fault, diagnostic, inject] of [
  [
    'colliding progress facts',
    'journal progress repeats a resolved Step',
    (db: Drizzle) =>
      db.run(`UPDATE command_journal SET preconditions=json_set(preconditions, '$.moveProgress.destination', json_array(
        json_object('workItemId','destination','stepId','legacy-dev','state','done','statedAt',10),
        json_object('workItemId','destination','stepId','a-legacy-dev','state','done','statedAt',10)
      ))`),
  ],
  [
    'colliding revision keys',
    'journal metadata repeats a resolved Step key',
    (db: Drizzle) =>
      db.run(`UPDATE command_journal SET preconditions=json_set(preconditions,
        '$.expected."step:legacy-dev"',1,'$.expected."step:a-legacy-dev"',2
      )`),
  ],
  [
    'ambiguous original spellings',
    'journal entry has ambiguous historical Step identities',
    (db: Drizzle) => {
      db.run(
        "INSERT INTO step_identity_history(old_step_id,step_id,merged_at) VALUES('other-old-dev','a-legacy-dev',7)",
      );
      db.run(`UPDATE command_journal SET preconditions=json_set(preconditions, '$.moveProgress.destination', json_array(
        json_object('workItemId','destination','stepId','other-old-dev','state','done','statedAt',10)
      ))`);
    },
  ],
  [
    'missing identity history',
    'missing step_identity_history',
    (db: Drizzle) => db.run('DROP TABLE step_identity_history'),
  ],
] as const)
  test(`genuine merged move history refuses ${fault} before mutation`, async () => {
    const fixture = await openFixture('restore-progress', 'merged');
    try {
      inject(fixture.source.db);
      const before = readState(fixture.source.db);
      fixture.queries.length = 0;
      const refusal = await fixture.runner.undo(packageId, author).then(
        () => null,
        (cause: unknown) => cause,
      );
      expect(refusal).toHaveProperty('message', expect.stringContaining(diagnostic));
      expect(
        fixture.queries.filter((query) => /^(insert into|update|delete from) "/i.test(query)),
      ).toEqual([]);
      expect(readState(fixture.source.db)).toEqual(before);
      expect(fixture.broadcast.published).toEqual([]);
    } finally {
      await fixture.close();
    }
  }, 60000);

for (const boundary of ['runner', 'borrowed'] as const)
  test(`genuine older redo restamps its adjacent merged-Step move in the recorded spelling through ${boundary}`, async () => {
    const fixture = await openFixture('adjacent-progress', 'merged');
    try {
      const { source } = fixture;
      const recipes = () =>
        source.db.all('SELECT id,kind,payload,inverse FROM command_journal ORDER BY seq');
      const cursors = () => source.db.all('SELECT kind,undone FROM command_journal ORDER BY seq');
      const moveGuard = () =>
        source.db.all<{ stepId: string; state: string; statedAt: number; revision: number }>(
          `SELECT json_extract(preconditions, '$.moveProgress.destination[0].stepId') AS stepId,
          json_extract(preconditions, '$.moveProgress.destination[0].state') AS state,
          json_extract(preconditions, '$.moveProgress.destination[0].statedAt') AS statedAt,
          json_extract(preconditions, '$.expected.destination') AS revision
          FROM command_journal WHERE kind='move'`,
        );
      const statement = () =>
        source.db.all(
          "SELECT work_item_id,step_id,state,stated_at FROM step_progress WHERE work_item_id='destination'",
        );
      const originalRecipes = recipes();
      const originalEvents = source.db.all('SELECT * FROM plan_event ORDER BY rowid');
      const originalMoveGuard = moveGuard().at(0);
      if (originalMoveGuard === undefined)
        throw new Error('adjacent predecessor move guard is absent');
      expect(originalMoveGuard).toMatchObject({
        stepId: 'legacy-dev',
        state: 'done',
        statedAt: 102,
      });
      expect(cursors()).toEqual([
        { kind: 'progress', undone: 1 },
        { kind: 'move', undone: 1 },
      ]);
      expect(statement()).toEqual([
        {
          work_item_id: 'destination',
          step_id: MERGED_LEGACY_MOVE_STEP,
          state: 'in_progress',
          stated_at: 103,
        },
      ]);
      const redo = () =>
        boundary === 'runner'
          ? fixture.runner.redo(packageId, author)
          : source.uow.run(async ({ stores }) => {
              const outcome = await fixture.compose(stores).workItems.redo(packageId, author);
              return { commit: outcome.ok, value: outcome };
            });

      fixture.setTime(1000);
      expect(await redo()).toMatchObject({ ok: true });
      expect(cursors()).toEqual([
        { kind: 'progress', undone: 0 },
        { kind: 'move', undone: 1 },
      ]);
      expect(statement()).toEqual([
        {
          work_item_id: 'destination',
          step_id: MERGED_LEGACY_MOVE_STEP,
          state: 'done',
          stated_at: 1000,
        },
      ]);
      const destination = await source.stores.workItems.findById('destination');
      if (destination === null) throw new Error('historical destination is absent');
      expect(destination.revision).toBeGreaterThan(originalMoveGuard.revision);
      expect(moveGuard()).toEqual([
        { stepId: 'legacy-dev', state: 'done', statedAt: 1000, revision: destination.revision },
      ]);
      expect(recipes()).toEqual(originalRecipes);

      fixture.setTime(1001);
      expect(await redo()).toMatchObject({ ok: true });
      expect(cursors()).toEqual([
        { kind: 'progress', undone: 0 },
        { kind: 'move', undone: 0 },
      ]);
      expect(await source.stores.workItems.findById('moving')).toMatchObject({
        parentId: 'destination',
      });
      expect(statement()).toEqual([]);
      expect(recipes()).toEqual(originalRecipes);
      expect(source.db.all('SELECT * FROM plan_event ORDER BY rowid')).toEqual(originalEvents);
    } finally {
      await fixture.close();
    }
  }, 60000);
