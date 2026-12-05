import { readFileSync } from 'node:fs';
import { dirname } from 'node:path';

import { readCommand, readPayload, readPreconditions } from '@wbs/core/service/compensating';
import type { CompensatingCommand } from '@wbs/core/service/compensating-command';
import { historicalFirstChildPair } from '@wbs/core/service/historical-first-child-pair';
import { projectReplayStepIdentity } from '@wbs/core/service/replay-step-identity';
import { parseStepNodeId } from '@wbs/domain';
import { openDatabase } from '@wbs/store-sqlite/db';
import { runMigrations } from '@wbs/store-sqlite/migrate';
import {
  applyHistoricalCatalogueFixture,
  seedHistoricalStepSurvivor,
} from '@wbs/store-sqlite/testing/historical-catalogue';
import { expect, test } from 'bun:test';

import { legacyStepFixtures, prepareArchive } from '../testing/legacy-step-replay-fixture';
import { OrganizationHarness } from '../testing/organization-harness';

interface Archive {
  ledgerEntries: number;
  database: { file: string; sha256: string; gzipSha256: string };
  producer: { file: string; sha256: string };
  capture: {
    workPackageId: string;
    parentId: string;
    childId: string;
    stepId: string;
    resourceId: string;
    organizationId: string;
    username: string;
    userId: string;
    entryId: string;
    typeId?: string;
  };
}

function archive(name: string): Archive {
  return JSON.parse(
    readFileSync(
      new URL('legacy-claimed-first-child-' + name + '.json', legacyStepFixtures),
      'utf8',
    ),
  ) as Archive;
}

const rich = archive('rich');
const typed = archive('typed');
const running = archive('running');
const survivor = '00000000-0000-4000-8000-000000000001';

function history(db: ReturnType<typeof openDatabase>) {
  return {
    recipes: db
      .query<{ id: string; payload: string; inverse: string }, []>(
        'SELECT id,payload,inverse FROM command_journal ORDER BY seq',
      )
      .all(),
    plans: db.query('SELECT * FROM plan_event ORDER BY rowid').all(),
    broadcasts: db.query('SELECT * FROM event_log ORDER BY id').all(),
    sequencer: db.query('SELECT * FROM event_sequencer ORDER BY subscription').all(),
  };
}

async function mounted(
  archive: Archive,
  merged: boolean,
  exercise: (app: OrganizationHarness, route: string, liveStep: string) => Promise<void> | void,
) {
  const { organizationId, username, userId, workPackageId, stepId } = archive.capture;
  const app = OrganizationHarness.openComposedWith({
    migrate: (path) => {
      prepareArchive(path, archive);
      const saved = openDatabase(path);
      const captured = (() => {
        try {
          expect(saved.query('SELECT name FROM __drizzle_migrations').all()).toHaveLength(
            archive.ledgerEntries,
          );
          return history(saved);
        } finally {
          saved.close();
        }
      })();
      if (merged) seedHistoricalStepSurvivor(path, workPackageId, stepId, survivor);
      expect(applyHistoricalCatalogueFixture(path, dirname(path), {}).rows).toEqual(
        merged
          ? [
              {
                kind: 'shared_code_identical',
                organizationId,
                code: 'dev',
                survivorStepId: survivor,
                stepIds: [survivor, stepId],
              },
            ]
          : [],
      );
      runMigrations(path, new URL('../../drizzle', import.meta.url).pathname);
      const current = openDatabase(path);
      try {
        expect(history(current)).toEqual(captured);
      } finally {
        current.close();
      }
    },
  });
  try {
    await app.signIn(username);
    expect(app.userId(username)).toBe(userId);
    app.bind(username, organizationId);
    await exercise(app, '/api/work-packages/' + workPackageId, merged ? survivor : stepId);
  } finally {
    await app.closeComposed();
  }
}

async function peer(app: OrganizationHarness, organization: string): Promise<string> {
  const editor = 'other-first-child-editor';
  await app.register(editor);
  app.member(organization, editor, 'member');
  app.grant(organization, editor, 'org-admin');
  app.bind(editor, organization);
  return editor;
}

function motion(db: ReturnType<typeof openDatabase>, { parentId, childId }: Archive['capture']) {
  const claims = () =>
    db
      .query<
        {
          id: string;
          workItemId: string;
          personId: string;
          stepId: string;
          run: string;
          createdAt: number;
        },
        [string, string]
      >(
        `SELECT id,work_item_id AS workItemId,person_id AS personId,step_id AS stepId,
    run_id AS run, created_at AS createdAt FROM claim WHERE work_item_id IN (?,?) ORDER BY id`,
      )
      .all(parentId, childId);
  const occupancy = () =>
    db.query('SELECT * FROM claim_occupancy ORDER BY claim_id, resource_id').all();
  const progress = () =>
    db
      .query<
        { workItemId: string; stepId: string; state: string; statedAt: number },
        [string, string]
      >(
        'SELECT work_item_id AS workItemId,step_id AS stepId,state,stated_at AS statedAt FROM step_progress WHERE work_item_id IN (?,?) ORDER BY step_id',
      )
      .all(parentId, childId);
  const demands = () =>
    db
      .query(
        'SELECT work_item_id AS workItemId,resource_id AS resourceId,units FROM work_item_resource_demand WHERE work_item_id IN (?,?)',
      )
      .all(parentId, childId);
  const issued = () =>
    db
      .query(
        'SELECT work_item_id AS workItemId,step_id AS stepId,issued FROM step_node_attempt_issued WHERE work_item_id IN (?,?) ORDER BY work_item_id',
      )
      .all(parentId, childId);
  return { claims, occupancy, progress, demands, issued };
}

async function apply(
  app: OrganizationHarness,
  user: string,
  route: string,
  action: string,
  body?: unknown,
) {
  const reply = await app.call(user, 'POST', route + '/' + action, body);
  expect(reply.status).toBe(200);
}

for (const merged of [false, true]) {
  test(
    merged
      ? 'first-child structural history moves all facts through the surviving Step'
      : 'unmerged first-child history keeps its original behavior',
    async () => {
      await mounted(rich, merged, async (app, route, liveStep) => {
        const { parentId, childId, resourceId, username } = rich.capture;
        const db = app.sqlite;
        const held = motion(db, rich.capture);
        const claims = held.claims();
        const occupancy = held.occupancy();
        const progress = held.progress();
        const before = history(db);
        const tables = [
          'estimate',
          'actual',
          'step_measure',
          'measure_estimate',
          'assignment',
          'step_node_attempt',
        ] as const;
        const writeAudit = new Set(['created_at', 'created_by', 'updated_at', 'updated_by']);
        const readFacts = (table: (typeof tables)[number]) =>
          db
            .query<Record<string, unknown>, [string, string]>(
              'SELECT * FROM ' + table + ' WHERE work_item_id IN (?,?)',
            )
            .all(parentId, childId)
            .map((row) =>
              Object.fromEntries(Object.entries(row).filter(([key]) => !writeAudit.has(key))),
            );
        const ordered = (rows: Record<string, unknown>[]) =>
          rows.toSorted((a, b) => JSON.stringify(a).localeCompare(JSON.stringify(b)));
        const facts = tables.map((table) => ({
          table,
          rows: readFacts(table),
        }));
        expect(facts.every(({ rows }) => rows.length > 0)).toBe(true);
        const budgets = () =>
          db
            .query('SELECT * FROM work_item_budget WHERE work_item_id IN (?,?)')
            .all(parentId, childId);
        const retainedBudget = budgets();
        expect(retainedBudget).toMatchObject([{ work_item_id: parentId }]);
        expect(claims).toMatchObject([{ workItemId: childId, stepId: liveStep }]);
        expect(occupancy).toHaveLength(1);
        for (const [action, owner] of [
          ['undo', parentId],
          ['redo', childId],
          ['undo', parentId],
          ['redo', childId],
        ] as const) {
          await apply(app, username, route, action);
          expect(held.claims()).toEqual(claims.map((row) => ({ ...row, workItemId: owner })));
          expect(held.occupancy()).toEqual(occupancy);
          expect(held.progress()).toEqual(progress.map((row) => ({ ...row, workItemId: owner })));
          expect(held.demands()).toEqual([{ workItemId: owner, resourceId, units: 4 }]);
          expect(budgets()).toEqual(retainedBudget);
          for (const { table, rows } of facts)
            expect(ordered(readFacts(table))).toEqual(
              ordered(rows.map((row) => ({ ...row, work_item_id: owner }))),
            );
          const marks = owner === childId ? [parentId, childId].sort() : [parentId];
          expect(held.issued()).toEqual(
            marks.map((workItemId) => ({ workItemId, stepId: liveStep, issued: 2 })),
          );
        }
        const after = history(db);
        expect(after.recipes).toEqual(before.recipes);
        expect(after.plans.slice(0, before.plans.length)).toEqual(before.plans);
        expect(after.broadcasts.slice(0, before.broadcasts.length)).toEqual(before.broadcasts);
      });
    },
  );
}

test('a later sibling leaves the historical child and claim intact', async () => {
  await mounted(rich, true, async (app, route) => {
    const { parentId, username, organizationId, entryId } = rich.capture;
    const editor = await peer(app, organizationId);
    await apply(app, editor, route, 'commands', {
      commands: [{ kind: 'createWorkItem', parentId, name: 'Peer sibling after initial split' }],
    });
    const db = app.sqlite;
    const held = motion(db, rich.capture);
    const children = () =>
      db.query('SELECT * FROM work_item WHERE parent_id=? ORDER BY id').all(parentId);
    const snapshot = () => ({
      claims: held.claims(),
      occupancy: held.occupancy(),
      progress: held.progress(),
      demands: held.demands(),
      issued: held.issued(),
      children: children(),
      history: history(db),
    });
    const before = snapshot();
    expect(before.children).toHaveLength(2);
    const undo = await app.call(username, 'POST', route + '/undo');
    expect(undo).toMatchObject({ status: 409, body: { error: 'stale_undo' } });
    expect(snapshot()).toEqual({
      ...before,
      history: {
        ...before.history,
        recipes: before.history.recipes.filter(({ id }) => id !== entryId),
      },
    });
  });
});

test('a narrower binding preserves protected facts and the historical redo can be retried', async () => {
  await mounted(typed, true, async (app, route, liveStep) => {
    const { parentId, childId, workPackageId, username, typeId } = typed.capture;
    if (typeId === undefined) throw new Error('typed archive has no parent Work Item type');
    const db = app.sqlite;
    const held = motion(db, typed.capture);
    const claim = held.claims().at(0);
    if (claim === undefined) throw new Error('archive omitted its claim');
    await apply(app, username, route, 'undo');
    const binding = db
      .query<{ id: string; scopeId: string }, [string, string]>(
        `SELECT id,scope_id AS scopeId
       FROM step_binding WHERE step_id=? AND scope_kind='project'
       AND scope_id=(SELECT project_id FROM work_package WHERE id=?)`,
      )
      .get(liveStep, workPackageId);
    if (binding === null) throw new Error('archive omitted a Project binding');
    const bindingRequest = { stepId: liveStep, scopeKind: 'project', scopeId: binding.scopeId };
    expect(
      (
        await app.call(username, 'POST', '/api/organization/step-bindings', {
          ...bindingRequest,
          workItemTypeId: typeId,
          position: 101,
        })
      ).status,
    ).toBe(201);
    expect(
      (
        await app.call(username, 'DELETE', '/api/organization/step-bindings/' + binding.id, {
          dryRun: false,
        })
      ).status,
    ).toBe(204);
    const snapshot = () => ({
      history: history(db),
      claims: held.claims(),
      progress: held.progress(),
      occupancy: held.occupancy(),
      demands: held.demands(),
      journal: db.query('SELECT * FROM command_journal ORDER BY seq').all(),
    });
    const before = snapshot();
    const refused = await app.call(username, 'POST', route + '/redo');
    expect(refused).toMatchObject({
      status: 409,
      body: {
        error: 'step_nodes_in_use',
        count: 1,
        pairs: [{ id: parentId, stepId: liveStep, facts: ['progress', 'claim'] }],
      },
    });
    expect(snapshot()).toEqual(before);
    expect(
      (
        await app.call(username, 'POST', '/api/organization/step-bindings', {
          ...bindingRequest,
          workItemTypeId: null,
          position: 102,
        })
      ).status,
    ).toBe(201);
    await apply(app, username, route, 'redo');
    expect(held.claims()).toEqual([{ ...claim, workItemId: childId }]);
  });
});

test('a later attempt reservation survives both directions and the next number advances', async () => {
  await mounted(rich, true, async (app, route, liveStep) => {
    const { parentId, childId, username } = rich.capture;
    const db = app.sqlite;
    const held = motion(db, rich.capture);
    const attempts = () =>
      db
        .query(
          'SELECT attempt_number AS n FROM step_node_attempt WHERE work_item_id=? AND step_id=? ORDER BY attempt_number',
        )
        .all(childId, liveStep);
    const start = () =>
      apply(app, username, route, 'commands', {
        commands: [{ kind: 'startAttempt', workItemId: childId, stepId: liveStep }],
      });
    await start();
    expect(attempts()).toEqual([{ n: 1 }, { n: 3 }]);
    await apply(app, username, route, 'undo');
    expect(attempts()).toEqual([{ n: 1 }]);
    await apply(app, username, route, 'undo');
    expect(held.issued()).toEqual([{ workItemId: parentId, stepId: liveStep, issued: 3 }]);
    await apply(app, username, route, 'redo');
    expect(held.issued()).toEqual(
      [parentId, childId].sort().map((workItemId) => ({ workItemId, stepId: liveStep, issued: 3 })),
    );
    await start();
    expect(attempts()).toEqual([{ n: 1 }, { n: 4 }]);
  });
});

test('live progress restamping survives a historical hand-up and hand-down', async () => {
  await mounted(rich, true, async (app, route, liveStep) => {
    const { parentId, childId, username } = rich.capture;
    const held = motion(app.sqlite, rich.capture);
    const archived = held.progress().at(0);
    if (archived === undefined) throw new Error('archive omitted its original progress statement');
    await apply(app, username, route, 'commands', {
      commands: [{ kind: 'setProgress', workItemId: childId, stepId: liveStep, state: 'done' }],
    });
    await apply(app, username, route, 'undo');
    const newer = held.progress().at(0);
    if (newer === undefined)
      throw new Error('current undo omitted the restamped progress statement');
    expect(newer.statedAt).not.toBe(archived.statedAt);
    expect(newer.state).toBe(archived.state);
    await apply(app, username, route, 'undo');
    expect(held.progress()).toEqual([{ ...newer, workItemId: parentId }]);
    await apply(app, username, route, 'redo');
    expect(held.progress()).toEqual([newer]);
  });
});

test('an unrelated current relationship remains unchanged during both replay directions', async () => {
  await mounted(rich, true, async (app, route) => {
    const { workPackageId, username, organizationId } = rich.capture;
    const editor = await peer(app, organizationId);
    await apply(app, editor, route, 'commands', {
      commands: [
        { kind: 'createWorkItem', ref: 'from', name: 'Other predecessor', parentId: null },
        { kind: 'createWorkItem', ref: 'to', name: 'Other successor', parentId: null },
        {
          kind: 'addTypedDependency',
          predecessor: { scope: 'whole', workItemRef: 'from' },
          successor: { scope: 'whole', workItemRef: 'to' },
          type: 'FS',
        },
      ],
    });
    const relationships = () =>
      app.sqlite
        .query('SELECT * FROM typed_dependency WHERE work_package_id=? ORDER BY id')
        .all(workPackageId);
    const rows = relationships();
    expect(rows).toHaveLength(1);
    await apply(app, username, route, 'undo');
    expect(relationships()).toEqual(rows);
    await apply(app, username, route, 'redo');
    expect(relationships()).toEqual(rows);
  });
});

test('attempt cleanup follows its live location while the reported resource-use address stays captured', async () => {
  await mounted(running, true, async (app, route, liveStep) => {
    const { parentId, childId, resourceId, username } = running.capture;
    const db = app.sqlite;
    const claim = motion(db, running.capture).claims().at(0);
    const attempt = db
      .query<{ n: number }, [string, string]>(
        'SELECT attempt_number AS n FROM step_node_attempt WHERE work_item_id=? AND step_id=? AND ended_at IS NULL',
      )
      .get(childId, liveStep);
    if (claim === undefined || attempt === null)
      throw new Error('running archive omitted its claim or attempt');
    const registered = await app.call(username, 'POST', route + '/resource-uses', {
      requestId: crypto.randomUUID(),
      resourceId,
      workItemId: childId,
      stepId: liveStep,
      attemptNumber: attempt.n,
      agentRun: claim.run,
      responsiblePersonId: claim.personId,
      locator: '/fixture/worktree',
      units: 3,
    });
    expect(registered.status).toBe(201);
    const useId = (registered.body as { use: { id: string } }).use.id;
    const stored = () => db.query('SELECT * FROM resource_use WHERE id=?').get(useId);
    const locations = () =>
      db
        .query(
          'SELECT kind,work_item_id AS workItemId FROM resource_use_location WHERE use_id=? ORDER BY kind',
        )
        .all(useId);
    const original = stored();
    expect(original).toMatchObject({ state: 'active', work_item_id: childId });
    expect(locations()).toEqual([
      { kind: 'attempt', workItemId: childId },
      { kind: 'claim', workItemId: childId },
    ]);
    await apply(app, username, route, 'undo');
    expect(locations()).toEqual([
      { kind: 'attempt', workItemId: parentId },
      { kind: 'claim', workItemId: parentId },
    ]);
    expect(stored()).toEqual(original);
    await apply(app, username, route, 'commands', {
      commands: [
        { kind: 'endAttempt', workItemId: parentId, stepId: liveStep, outcome: 'succeeded' },
      ],
    });
    expect(stored()).toMatchObject({ state: 'cleanup_pending', work_item_id: childId });
  });
});

test('historical hand-up refuses to relocate a typed relationship written later on the child', async () => {
  await mounted(rich, true, async (app, route, liveStep) => {
    const { workPackageId, childId, username, organizationId, entryId } = rich.capture;
    const editor = await peer(app, organizationId);
    await apply(app, editor, route, 'commands', {
      commands: [
        { kind: 'createWorkItem', ref: 'other', name: 'Later dependent Work Item', parentId: null },
        {
          kind: 'addTypedDependency',
          predecessor: { scope: 'node', workItemId: childId, stepId: liveStep },
          successor: { scope: 'whole', workItemRef: 'other' },
          type: 'FS',
        },
      ],
    });
    const db = app.sqlite;
    // Isolate the later relationship refusal from the earlier item-revision check.
    const child = db
      .query<{ revision: number }, [string]>('SELECT revision FROM work_item WHERE id=?')
      .get(childId);
    const original = db
      .query<{ preconditions: string }, [string]>(
        'SELECT preconditions FROM command_journal WHERE id=?',
      )
      .get(entryId);
    if (child === null || original === null)
      throw new Error('fixture omitted its child or replay entry');
    const preconditions = readPreconditions(JSON.parse(original.preconditions));
    db.run('UPDATE command_journal SET preconditions=? WHERE id=?', [
      JSON.stringify({
        ...preconditions,
        expected: { ...preconditions.expected, [childId]: child.revision },
      }),
      entryId,
    ]);
    const held = motion(db, rich.capture);
    const snapshot = () => ({
      history: history(db),
      claims: held.claims(),
      progress: held.progress(),
      occupancy: held.occupancy(),
      rows: db
        .query('SELECT * FROM work_item WHERE work_package_id=? ORDER BY id')
        .all(workPackageId),
      relationships: db
        .query('SELECT * FROM typed_dependency WHERE work_package_id=? ORDER BY id')
        .all(workPackageId),
    });
    const before = snapshot();
    expect(before.relationships).toHaveLength(1);
    const refused = await app.call(username, 'POST', route + '/undo');
    expect(refused).toEqual({
      status: 409,
      body: {
        error: 'stale_undo',
        detail: 'claims or relationships on the historical hand-off changed since this command.',
      },
    });
    expect(snapshot()).toEqual({
      ...before,
      history: {
        ...before.history,
        recipes: before.history.recipes.filter(({ id }) => id !== entryId),
      },
    });
  });
});

test('admission requires the reciprocal archived shape and translates both encoded owners', async () => {
  await mounted(rich, true, (app) => {
    const { parentId, childId, stepId, entryId } = rich.capture;
    const entry = app.sqlite
      .query<{ payload: string; inverse: string; preconditions: string }, [string]>(
        'SELECT payload,inverse,preconditions FROM command_journal WHERE id=?',
      )
      .get(entryId);
    if (entry === null) throw new Error('archive omitted the first-child entry');
    const { forward } = readPayload(JSON.parse(entry.payload));
    const inverse = readCommand(JSON.parse(entry.inverse));
    const checks = readPreconditions(JSON.parse(entry.preconditions));
    if (forward.do !== 'batch' || inverse.do !== 'batch')
      throw new Error('archive omitted reciprocal batches');
    expect(historicalFirstChildPair(forward, inverse)).toMatchObject({ parentId, childId });
    const aliases = [{ oldStepId: stepId, stepId: survivor }];
    const projected = projectReplayStepIdentity(forward, inverse, checks, aliases);
    if (projected.forward.do !== 'batch') throw new Error('projected command omitted its batch');
    const restore = projected.forward.steps.find((command) => command.do === 'restore_subtree');
    expect(
      restore?.stepNodeMapping?.map(({ from, to }) => [parseStepNodeId(from), parseStepNodeId(to)]),
    ).toContainEqual([
      { ok: true, ref: { workItemId: parentId, stepId: survivor } },
      { ok: true, ref: { workItemId: childId, stepId: survivor } },
    ]);

    const archivedRestore = forward.steps.find((command) => command.do === 'restore_subtree');
    const mapping = archivedRestore?.stepNodeMapping?.at(0);
    if (mapping === undefined) throw new Error('archive omitted its first mapping');
    for (const [stepNodeMapping, message] of [
      [[{ ...mapping, from: 'malformed' }], /malformed Step Node/],
      [[{ ...mapping, from: mapping.to }], /different owner or Step/],
      [[mapping, mapping], /repeats a resolved Step Node/],
    ] as const) {
      const malformed = {
        ...forward,
        steps: forward.steps.map((command) =>
          command.do === 'restore_subtree'
            ? { ...command, stepNodeMapping: [...stepNodeMapping] }
            : command,
        ),
      };
      expect(() => projectReplayStepIdentity(malformed, inverse, checks, aliases)).toThrow(message);
    }
    expect(() =>
      projectReplayStepIdentity(forward, inverse, checks, [
        { oldStepId: stepId, stepId: 'malformed' },
      ]),
    ).toThrow(/cannot be represented/);

    const subtreeClaim = (command: CompensatingCommand): CompensatingCommand =>
      command.do === 'move_claims'
        ? { ...command, claims: command.claims.map((claim) => ({ ...claim, stepId: null })) }
        : command;
    const shapes: readonly [CompensatingCommand, CompensatingCommand][] = [
      [
        forward,
        {
          ...inverse,
          steps: inverse.steps.map((command) =>
            command.do === 'delete_subtree' ? { ...command, setProgress: [] } : command,
          ),
        },
      ],
      [
        forward,
        {
          ...inverse,
          steps: inverse.steps.map((command) =>
            command.do === 'delete_subtree'
              ? {
                  ...command,
                  setProgress: command.setProgress.map((fact) => ({
                    ...fact,
                    statedAt: fact.statedAt + 1,
                  })),
                }
              : command,
          ),
        },
      ],
      [
        { ...forward, steps: forward.steps.map(subtreeClaim) },
        { ...inverse, steps: inverse.steps.map(subtreeClaim) },
      ],
      [
        {
          ...forward,
          steps: forward.steps.map((command) =>
            command.do === 'set_demand' && command.units !== null
              ? { ...command, units: command.units + 1 }
              : command,
          ),
        },
        inverse,
      ],
      [
        {
          ...forward,
          steps: forward.steps.map((command) =>
            command.do === 'restore_subtree'
              ? {
                  ...command,
                  deletionState: {
                    parentId,
                    blockages: [],
                    parentBlockages: [],
                    restoredParentProgress: [],
                  },
                }
              : command,
          ),
        },
        inverse,
      ],
    ];
    for (const [candidate, counterpart] of shapes) {
      expect(historicalFirstChildPair(candidate, counterpart)).toBeNull();
      const retained = projectReplayStepIdentity(candidate, counterpart, checks, aliases);
      expect(retained.forward).toBe(candidate);
      expect(retained.inverse).toBe(counterpart);
      expect(retained.preconditions).toBe(checks);
    }
  });
});

test('decoded reciprocal pairs cannot repeat a captured claim ID', async () => {
  await mounted(rich, true, (app) => {
    const { entryId, stepId } = rich.capture;
    const entry = app.sqlite
      .query<{ payload: string; inverse: string; preconditions: string }, [string]>(
        'SELECT payload,inverse,preconditions FROM command_journal WHERE id=?',
      )
      .get(entryId);
    if (entry === null) throw new Error('archive omitted the first-child entry');
    const { forward } = readPayload(JSON.parse(entry.payload));
    const inverse = readCommand(JSON.parse(entry.inverse));
    const checks = readPreconditions(JSON.parse(entry.preconditions));
    const malformed = (recipe: CompensatingCommand): CompensatingCommand => {
      if (recipe.do !== 'batch') throw new Error('archive omitted reciprocal batches');
      return {
        ...recipe,
        steps: recipe.steps.map((command) => {
          if (command.do !== 'move_claims') return command;
          const claim = command.claims.at(0);
          if (claim === undefined) throw new Error('archive omitted the captured point claim');
          return { ...command, claims: [claim, claim] };
        }),
      };
    };
    const recordedForward = readCommand(JSON.parse(JSON.stringify(malformed(forward))));
    const recordedInverse = readCommand(JSON.parse(JSON.stringify(malformed(inverse))));
    expect(historicalFirstChildPair(recordedForward, recordedInverse)).toBeNull();
    const retained = projectReplayStepIdentity(recordedForward, recordedInverse, checks, [
      { oldStepId: stepId, stepId: survivor },
    ]);
    expect(retained.forward).toBe(recordedForward);
    expect(retained.inverse).toBe(recordedInverse);
    expect(retained.preconditions).toBe(checks);
  });
});
