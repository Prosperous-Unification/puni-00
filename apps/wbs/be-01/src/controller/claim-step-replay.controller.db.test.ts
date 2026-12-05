import { readFileSync } from 'node:fs';
import { dirname } from 'node:path';

import { readCommand } from '@wbs/core/service/compensating';
import { type Claim, CLAIM_LEASE_MS } from '@wbs/domain';
import { openDatabase } from '@wbs/store-sqlite/db';
import { runMigrations } from '@wbs/store-sqlite/migrate';
import {
  applyHistoricalCatalogueFixture,
  seedHistoricalStepSurvivor,
} from '@wbs/store-sqlite/testing/historical-catalogue';
import { expect, test } from 'bun:test';

import { legacyStepFixtures, prepareArchive } from '../testing/legacy-step-replay-fixture';
import { issueApiKey } from '../testing/machine-credential-fixture';
import { callForwarded, forwardingMachineGrants } from '../testing/mcp-forwarded-call';
import { OrganizationHarness } from '../testing/organization-harness';

interface Archive {
  ledgerEntries: number;
  database: { file: string; sha256: string; gzipSha256: string };
  producer: { file: string; sha256: string };
  capture: {
    workPackageId: string;
    stepId: string;
    workItemId: string;
    organizationId: string;
    username: string;
    userId: string;
    commandIds: string[];
    agentPersonId?: string;
    parentId?: string;
    descendantId?: string;
    middleId?: string;
    moveId?: string;
    destinationId?: string;
    assignedPersonId?: string;
    clock?: number;
  };
}

const variants = ['history', 'delegated', 'leased'] as const;
const archives = variants.map(
  (variant) =>
    JSON.parse(
      readFileSync(new URL('legacy-claim-' + variant + '.json', legacyStepFixtures), 'utf8'),
    ) as Archive,
);
const survivor = '00000000-0000-4000-8000-000000000001';

function readHistory(db: ReturnType<typeof openDatabase>) {
  return {
    recipes: db
      .query<{ id: string; kind: string; payload: string; inverse: string }, []>(
        'SELECT id,kind,payload,inverse FROM command_journal ORDER BY seq',
      )
      .all(),
    planEvents: db.query('SELECT * FROM plan_event ORDER BY rowid').all(),
    broadcasts: db.query('SELECT * FROM event_log ORDER BY id').all(),
    sequencer: db.query('SELECT * FROM event_sequencer ORDER BY subscription').all(),
  };
}

function claimRows(db: ReturnType<typeof openDatabase>) {
  return db
    .query<Claim, []>(
      `SELECT id, work_item_id AS workItemId, step_id AS stepId, person_id AS personId,
      run_id AS runId, parent_claim_id AS parentClaimId, created_by AS accountId
      FROM claim ORDER BY step_id,id`,
    )
    .all();
}

function occupancyRows(db: ReturnType<typeof openDatabase>) {
  return db
    .query('SELECT claim_id AS claimId, resource_id AS resourceId, units FROM claim_occupancy')
    .all();
}

function progressRows(db: ReturnType<typeof openDatabase>, workItemId: string) {
  return db
    .query('SELECT step_id AS stepId, state FROM step_progress WHERE work_item_id=?')
    .all(workItemId);
}

async function withArchive(
  archive: Archive,
  merged: boolean,
  exercise: (app: OrganizationHarness, now: () => number, tick: () => void) => Promise<void>,
) {
  const { workPackageId, stepId, organizationId, username, userId, clock } = archive.capture;
  let current = (clock ?? 1_900_000_000_000) + 2 * CLAIM_LEASE_MS;
  const now = () => current;
  const app = OrganizationHarness.openComposedWith({
    now,
    machineGrants: await forwardingMachineGrants(),
    migrate: (path) => {
      prepareArchive(path, archive);
      const saved = openDatabase(path);
      const original = (() => {
        try {
          expect(saved.query('SELECT name FROM __drizzle_migrations').all()).toHaveLength(
            archive.ledgerEntries,
          );
          return readHistory(saved);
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
      const migrated = openDatabase(path);
      try {
        expect(readHistory(migrated)).toEqual(original);
      } finally {
        migrated.close();
      }
    },
  });
  try {
    await app.signIn(username);
    expect(app.userId(username)).toBe(userId);
    app.bind(username, organizationId);
    await exercise(app, now, () => {
      current += 60_000;
    });
  } finally {
    await app.closeComposed();
  }
}

function recordedRelease(db: ReturnType<typeof openDatabase>, commandIds: readonly string[]) {
  const release = readHistory(db).recipes.find(
    ({ id, kind }) => kind === 'release' && commandIds.includes(id),
  );
  if (release === undefined) throw new Error('archive omitted its recorded release');
  const command = readCommand(JSON.parse(release.inverse));
  if (command.do !== 'add_claims') throw new Error('recorded release lacks its claim inverse');
  return command;
}

for (const archive of archives) {
  for (const merged of [false, true]) {
    test(archive.database.file + (merged ? ' merged replay' : ' unmerged replay'), async () => {
      await withArchive(archive, merged, async (app, now, tick) => {
        const {
          stepId,
          workPackageId,
          workItemId,
          commandIds,
          agentPersonId,
          organizationId,
          userId,
          username,
        } = archive.capture;
        const db = app.sqlite;
        const route = '/api/work-packages/' + workPackageId;
        const credential =
          agentPersonId === undefined
            ? null
            : await issueApiKey(db, {
                organizationId,
                personId: agentPersonId,
                issuedBy: userId,
                name: 'Archived claim replay',
              });
        if (credential !== null) {
          db.run(
            `INSERT INTO access_grant(id,organization_id,scope_kind,scope_id,subject_kind,subject_id,role_id,origin,created_at)
            VALUES(?,?,'organization',?,'machine_credential',?,'project-contributor','route',1)`,
            ['archived-replay-worker', organizationId, organizationId, credential.id],
          );
        }
        const archived = readHistory(db);
        const { assignedPersonId } = archive.capture;
        const release = recordedRelease(db, commandIds);
        if (release.occupancy === undefined) throw new Error('capture omitted occupancy evidence');
        const liveStep = merged ? survivor : stepId;
        const claims = release.claims.map((claim) =>
          claim.stepId === null ? claim : { ...claim, stepId: liveStep },
        );
        const subtree = claims.filter((claim) => claim.stepId === null);
        expect(claims.length).toBe(commandIds.length - 1);
        const undo = subtree.length === 0 ? [claims, []] : [claims, subtree, []];
        const redo = subtree.length === 0 ? [claims, []] : [subtree, claims, []];
        const scenarios = [
          ...undo.map((expected) => ({ action: 'undo', expected })),
          ...redo.map((expected) => ({ action: 'redo', expected })),
        ];
        expect(claimRows(db)).toEqual([]);
        expect(occupancyRows(db)).toEqual([]);
        for (const { action, expected } of scenarios) {
          tick();
          const reply =
            credential === null
              ? await app.call(username, 'POST', route + '/' + action)
              : await callForwarded(app, credential.key, 'POST', route + '/' + action, undefined, {
                  now: now(),
                });
          expect(reply.status).toBe(200);
          expect(claimRows(db)).toEqual(expected);
          expect(occupancyRows(db)).toEqual(
            expected.length === claims.length ? release.occupancy : [],
          );
          const progress =
            expected.length !== claims.length && (action !== 'redo' || expected.length !== 0)
              ? []
              : [{ stepId: liveStep, state: 'in_progress' }];
          expect(progressRows(db, workItemId)).toEqual(progress);
          if (assignedPersonId !== undefined) {
            const assignments = db
              .query(
                'SELECT step_id AS stepId, person_id AS personId FROM assignment WHERE work_item_id=?',
              )
              .all(workItemId);
            expect(assignments).toEqual(
              progress.length === 0 ? [] : [{ stepId: liveStep, personId: assignedPersonId }],
            );
          }
          if (credential !== null) {
            const leases = db.query('SELECT lease_expires_at AS at FROM claim').all();
            expect(leases).toEqual(expected.length === 0 ? [] : [{ at: now() + CLAIM_LEASE_MS }]);
          }
        }
        const after = readHistory(db);
        expect(after.recipes).toEqual(archived.recipes);
        expect(after.planEvents.slice(0, archived.planEvents.length)).toEqual(archived.planEvents);
        expect(after.broadcasts.slice(0, archived.broadcasts.length)).toEqual(archived.broadcasts);
      });
    });
  }
}

test('a retired Step remains invalid for a live claim and a current inapplicable Step refuses archived redo', async () => {
  const archive = archives.at(0);
  if (archive === undefined) throw new Error('missing ordinary claimed leaf archive');
  await withArchive(archive, true, async (app) => {
    const { workPackageId, workItemId, stepId, username, commandIds } = archive.capture;
    const db = app.sqlite;
    const route = '/api/work-packages/' + workPackageId;
    const original = readHistory(db);
    const release = recordedRelease(db, commandIds);
    const personId = release.claims.at(0)?.personId;
    if (personId === undefined) throw new Error('archive omitted its claimant');

    const live = await app.call(username, 'POST', route + '/commands', {
      commands: [{ kind: 'claimWorkItem', workItemId, personId, steps: [stepId] }],
    });
    expect(live.status).toBe(404);
    expect(readHistory(db)).toEqual(original);
    expect(claimRows(db)).toEqual([]);

    for (let count = 0; count < 2; count += 1) {
      expect((await app.call(username, 'POST', route + '/undo')).status).toBe(200);
    }
    expect(progressRows(db, workItemId)).toEqual([]);
    const binding = db
      .query<{ id: string; scopeKind: 'project'; scopeId: string }, [string, string]>(
        `SELECT id, scope_kind AS scopeKind, scope_id AS scopeId
        FROM step_binding WHERE step_id = ? AND scope_kind = 'project'
        AND scope_id = (SELECT project_id FROM work_package WHERE id = ?)`,
      )
      .get(survivor, workPackageId);
    if (binding === null) throw new Error('migrated work package lost its project binding');
    const created = await app.call(username, 'POST', '/api/directory/commands', {
      commands: [{ kind: 'createWorkItemType', name: 'Other claim type' }],
    });
    expect(created.status).toBe(200);
    const workItemTypeId = (created.body as { results: { id: string }[] }).results.at(0)?.id;
    if (workItemTypeId === undefined) throw new Error('type creation returned no type');
    expect(
      (
        await app.call(username, 'POST', '/api/organization/step-bindings', {
          stepId: survivor,
          scopeKind: binding.scopeKind,
          scopeId: binding.scopeId,
          workItemTypeId,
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
      history: readHistory(db),
      claims: claimRows(db),
      occupancy: occupancyRows(db),
      progress: progressRows(db, workItemId),
      journal: db.query<{ id: string }, []>('SELECT * FROM command_journal ORDER BY seq').all(),
      workItem: db.query('SELECT * FROM work_item WHERE id=?').get(workItemId),
      owner: db.query('SELECT * FROM work_package WHERE id=?').get(workPackageId),
      bindings: db.query('SELECT * FROM step_binding ORDER BY id').all(),
    });
    const before = snapshot();
    const stale = await app.call(username, 'POST', route + '/redo');
    expect(stale).toEqual({
      status: 409,
      body: {
        error: 'stale_undo',
        detail: 'that Step is no longer applicable to the claimed Work Item.',
      },
    });
    const selected = commandIds[0];
    expect(snapshot()).toEqual({
      ...before,
      history: {
        ...before.history,
        recipes: before.history.recipes.filter(({ id }) => id !== selected),
      },
      journal: before.journal.filter(({ id }) => id !== selected),
    });
  });
});

for (const scenario of [
  {
    archiveIndex: 0,
    name: 'a peer ancestor claim prevents archived leaf restoration without delegation',
    reason: 'inside_subtree_claim',
  },
  {
    archiveIndex: 1,
    name: 'a peer descendant claim prevents archived subtree restoration',
    reason: 'overlaps_subtree_claim',
  },
] as const) {
  test(scenario.name, async () => {
    const archive = archives.at(scenario.archiveIndex);
    if (archive === undefined) throw new Error('missing claim custody archive');
    await withArchive(archive, true, async (app) => {
      const {
        workPackageId,
        workItemId,
        parentId,
        descendantId,
        organizationId,
        username,
        commandIds,
      } = archive.capture;
      const laterWorkItemId = scenario.reason === 'inside_subtree_claim' ? parentId : descendantId;
      if (laterWorkItemId === undefined)
        throw new Error('archive omitted the Work Item for the peer claim');
      const db = app.sqlite;
      const route = '/api/work-packages/' + workPackageId;
      const peer = 'historical-peer-editor';
      await app.register(peer);
      app.member(organizationId, peer, 'member');
      app.grant(organizationId, peer, 'org-admin');
      app.bind(peer, organizationId);
      const directory = await app.call(peer, 'POST', '/api/directory/commands', {
        commands: [{ kind: 'createPerson', name: 'Later subtree holder', teamIds: [] }],
      });
      expect(directory.status).toBe(200);
      const personId = (directory.body as { results: { id: string }[] }).results.at(0)?.id;
      if (personId === undefined) throw new Error('person creation returned no person');
      const later = await app.call(peer, 'POST', route + '/commands', {
        commands: [{ kind: 'claimWorkItem', workItemId: laterWorkItemId, personId }],
      });
      expect(later.status).toBe(200);
      const snapshot = () => ({
        ...readHistory(db),
        claims: claimRows(db),
        occupancy: occupancyRows(db),
        progress: progressRows(db, workItemId),
        assignment: db.query('SELECT * FROM assignment WHERE work_item_id=?').all(workItemId),
        journal: db.query<{ id: string }, []>('SELECT * FROM command_journal ORDER BY seq').all(),
      });
      const before = snapshot();
      expect(before.claims).toMatchObject([
        { workItemId: laterWorkItemId, stepId: null, personId },
      ]);
      const undo = await app.call(username, 'POST', route + '/undo');
      expect(undo).toEqual({
        status: 409,
        body: { error: 'stale_undo', detail: scenario.reason },
      });
      const selected = commandIds.at(-1);
      expect(snapshot()).toEqual({
        ...before,
        recipes: before.recipes.filter(({ id }) => id !== selected),
        journal: before.journal.filter(({ id }) => id !== selected),
      });
    });
  });
}

test('an archived delegation cannot be restored across a current branch move', async () => {
  const archive = archives.at(1);
  if (archive === undefined) throw new Error('missing delegated claim archive');
  await withArchive(archive, true, async (app) => {
    const { workPackageId, workItemId, middleId, organizationId, username, commandIds } =
      archive.capture;
    if (middleId === undefined) throw new Error('archive omitted the intermediate Work Item');
    const db = app.sqlite;
    const route = '/api/work-packages/' + workPackageId;
    const peer = 'historical-branch-editor';
    await app.register(peer);
    app.member(organizationId, peer, 'member');
    app.grant(organizationId, peer, 'org-admin');
    app.bind(peer, organizationId);
    const moved = await app.call(peer, 'POST', route + '/commands', {
      commands: [{ kind: 'moveWorkItem', workItemId: middleId, parentId: null }],
    });
    expect(moved.status).toBe(200);
    const snapshot = () => ({
      ...readHistory(db),
      claims: claimRows(db),
      occupancy: occupancyRows(db),
      progress: progressRows(db, workItemId),
      journal: db.query<{ id: string }, []>('SELECT * FROM command_journal ORDER BY seq').all(),
      workItems: db
        .query('SELECT * FROM work_item WHERE work_package_id=? ORDER BY id')
        .all(workPackageId),
    });
    const before = snapshot();
    expect(before.claims).toEqual([]);
    expect(await app.call(username, 'POST', route + '/undo')).toEqual({
      status: 409,
      body: {
        error: 'stale_undo',
        detail: 'the claim it was delegated under is no longer on an ancestor.',
      },
    });
    const selected = commandIds.at(-1);
    expect(snapshot()).toEqual({
      ...before,
      recipes: before.recipes.filter(({ id }) => id !== selected),
      journal: before.journal.filter(({ id }) => id !== selected),
    });
  });
});

const nestedDelegatesArchive = JSON.parse(
  readFileSync(new URL('legacy-claim-nested-delegates.json', legacyStepFixtures), 'utf8'),
) as Archive;

for (const nested of [false, true]) {
  test(
    nested
      ? 'refuses to restore two sibling delegates after current edits nest their subtrees'
      : 'restores all captured subtree delegates while they still occupy separate branches',
    async () => {
      const archive = nestedDelegatesArchive;
      await withArchive(archive, true, async (app) => {
        const { workPackageId, organizationId, username, commandIds, moveId, destinationId } =
          archive.capture;
        if (moveId === undefined || destinationId === undefined)
          throw new Error('archive omitted the peer branch move addresses');
        const db = app.sqlite;
        const route = '/api/work-packages/' + workPackageId;
        if (nested) {
          const peer = 'historical-nesting-editor';
          await app.register(peer);
          app.member(organizationId, peer, 'member');
          app.grant(organizationId, peer, 'org-admin');
          app.bind(peer, organizationId);
          const moved = await app.call(peer, 'POST', route + '/commands', {
            commands: [{ kind: 'moveWorkItem', workItemId: moveId, parentId: destinationId }],
          });
          expect(moved.status).toBe(200);
        }
        const snapshot = () => ({
          ...readHistory(db),
          claims: claimRows(db),
          occupancy: occupancyRows(db),
          progress: db.query('SELECT * FROM step_progress ORDER BY work_item_id,step_id').all(),
          journal: db.query<{ id: string }, []>('SELECT * FROM command_journal ORDER BY seq').all(),
          workItems: db
            .query('SELECT * FROM work_item WHERE work_package_id=? ORDER BY id')
            .all(workPackageId),
        });
        const before = snapshot();
        expect(before.claims).toEqual([]);
        const undo = await app.call(username, 'POST', route + '/undo');
        if (nested) {
          expect(undo).toEqual({
            status: 409,
            body: { error: 'stale_undo', detail: 'overlaps_subtree_claim' },
          });
          const selected = commandIds.at(-1);
          expect(snapshot()).toEqual({
            ...before,
            recipes: before.recipes.filter(({ id }) => id !== selected),
            journal: before.journal.filter(({ id }) => id !== selected),
          });
          return;
        }
        expect(undo.status).toBe(200);
        const restored = claimRows(db);
        const original = recordedRelease(db, commandIds).claims;
        expect(restored).toHaveLength(3);
        expect(restored).toEqual(
          original.map((claim) => ({ ...claim })).sort((a, b) => a.id.localeCompare(b.id)),
        );
        expect((await app.call(username, 'POST', route + '/redo')).status).toBe(200);
        const after = snapshot();
        expect(after.claims).toEqual([]);
        expect(after.recipes).toEqual(before.recipes);
        expect(after.planEvents.slice(0, before.planEvents.length)).toEqual(before.planEvents);
        expect(after.broadcasts.slice(0, before.broadcasts.length)).toEqual(before.broadcasts);
      });
    },
  );
}

test('a released subtree cannot be restored after the claimed Work Item becomes a leaf', async () => {
  const archive = nestedDelegatesArchive;
  await withArchive(archive, true, async (app) => {
    const { workPackageId, organizationId, username, moveId, destinationId } = archive.capture;
    if (moveId === undefined || destinationId === undefined)
      throw new Error('archive omitted the two branches of the claimed subtree');
    const db = app.sqlite;
    const route = '/api/work-packages/' + workPackageId;
    for (const command of ['release', 'delegation batch']) {
      const undone = await app.call(username, 'POST', route + '/undo');
      if (undone.status !== 200) throw new Error('could not undo captured ' + command);
    }
    const subtree = claimRows(db).at(0);
    if (subtree === undefined) throw new Error('archive omitted the restored root claim');
    expect(subtree.stepId).toBeNull();
    const release = await app.call(username, 'POST', route + '/commands', {
      commands: [
        { kind: 'releaseWorkItem', workItemId: subtree.workItemId, personId: subtree.personId },
      ],
    });
    expect(release.status).toBe(200);
    const peer = 'historical-leaf-editor';
    await app.register(peer);
    app.member(organizationId, peer, 'member');
    app.grant(organizationId, peer, 'org-admin');
    app.bind(peer, organizationId);
    const moved = await app.call(peer, 'POST', route + '/commands', {
      commands: [
        { kind: 'moveWorkItem', workItemId: moveId, parentId: null },
        { kind: 'moveWorkItem', workItemId: destinationId, parentId: null },
      ],
    });
    expect(moved.status).toBe(200);
    const selected = db
      .query<{ id: string }, []>(
        "SELECT id FROM command_journal WHERE kind='release' ORDER BY seq DESC LIMIT 1",
      )
      .get();
    if (selected === null) throw new Error('current release omitted its journal recipe');
    const before = readHistory(db);
    expect(await app.call(username, 'POST', route + '/undo')).toEqual({
      status: 409,
      body: { error: 'stale_undo', detail: 'the claimed Work Item no longer has a subtree.' },
    });
    expect(claimRows(db)).toEqual([]);
    expect(readHistory(db)).toEqual({
      ...before,
      recipes: before.recipes.filter(({ id }) => id !== selected.id),
    });
  });
});
