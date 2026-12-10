import { renameSync, statSync } from 'node:fs';
import { dirname } from 'node:path';

import type { ScheduleRead } from '@wbs/core';
import { formatStepNodeId, serializeSchedule } from '@wbs/domain';
import { canonicalScheduleInput } from '@wbs/domain/canonical-schedule-input';
import type { CatalogueFixtureCustody } from '@wbs/store-sqlite/testing/catalogue-database';
import { prepareLegacyDeleteDatabase } from '@wbs/store-sqlite/testing/legacy-delete-database';
import { prepareLegacyMoveDatabase } from '@wbs/store-sqlite/testing/legacy-move-database';
import { prepareLegacyReplayDatabase } from '@wbs/store-sqlite/testing/legacy-replay-database';
import { readRecoveryState } from '@wbs/store-sqlite/testing/recovery-state';
import { activateTestStepBlockages } from '@wbs/store-sqlite/testing/step-blockage-activation';
import { afterEach, beforeEach, describe, expect, it, spyOn } from 'bun:test';

import { SubtreeRepository } from '../repository/work-item';
import { fastScheduler } from '../service/optimizer-wiring';
import { bindDevQaFixture } from '../testing/dev-qa-fixture';
import { type Answer, OrganizationHarness } from '../testing/organization-harness';

/**
 * The three attempt commands (`step-node-attempts` D2) through the commands
 * route, over real SQLite and the composed services: the refusals at their
 * command index, the batch's roll-back, and the undo — each decided by rows,
 * the partial index and the order `CHECK` included.
 */
let h: OrganizationHarness;
let workPackage: string;
let projectId: string;
let dev: string;
let qa: string;
let strip: string;

beforeEach(async () => {
  h = OrganizationHarness.openComposed();
  await populate();
});

/**
 * Parses the current project-create response before authoring catalogue fixtures.
 * Proof: null-envelope and blank-ID faults after real project creation reached
 * the precise refusals; removing each guard lost that refusal, and exact
 * restoration recovered it before catalogue/package writes (2026-11-22).
 * The actual creator grant, audit and composed close were also observed by
 * `refuses node_done, attempt_running and attempt_in_future at their command index`.
 */
function projectIdOf(body: unknown): string {
  if (typeof body !== 'object' || body === null || Array.isArray(body) || !('project' in body))
    throw new Error('fixture project response is absent or malformed');
  const project = body.project;
  if (
    typeof project !== 'object' ||
    project === null ||
    Array.isArray(project) ||
    !('id' in project) ||
    typeof project.id !== 'string' ||
    project.id.trim() === ''
  )
    throw new Error('fixture project identity is absent or malformed');
  return project.id;
}

async function populate(): Promise<void> {
  activateTestStepBlockages(h.sqlite.filename);
  await h.register('ada');
  h.organization('org-a');
  h.member('org-a', 'ada', 'member', ['project-contributor', 'org-viewer']);
  h.grantPermissions('org-a', 'ada', ['organization.create_project', 'package.manage_settings']);
  h.bind('ada', 'org-a');
  h.activate();
  const parent = await h.call('ada', 'POST', '/api/projects', { name: 'Attempt command fixture' });
  expect(parent.status).toBe(201);
  projectId = projectIdOf(parent.body);
  await h.publicWrites().uow.run(async ({ stores }) => {
    await bindDevQaFixture(stores.stepCatalogue, 'org-a', projectId, {
      at: Date.now(),
      by: h.userId('ada'),
    });
    return { commit: true, value: undefined };
  });
  const created = await h.call('ada', 'POST', '/api/work-packages', {
    name: 'Rewire the shed',
    projectId,
  });
  if (created.status !== 200) throw new Error(`create refused: ${JSON.stringify(created)}`);
  const body = created.body as {
    workPackage: { id: string };
    steps: { id: string; name: string }[];
  };
  workPackage = body.workPackage.id;
  dev = stepNamed(body.steps, 'Dev');
  qa = stepNamed(body.steps, 'QA');
  const leaf = await batch([
    { kind: 'createWorkItem', ref: 'strip', parentId: null, afterId: null, name: 'Strip' },
  ]);
  const id = (leaf.body as { results?: { id?: string }[] }).results?.[0]?.id;
  if (id === undefined) throw new Error(`no leaf: ${JSON.stringify(leaf)}`);
  strip = id;
}

const ARCHIVED_PACKAGE = 'legacy-package';
const ARCHIVED_DEV = 'legacy-dev';

function archivedRows(path: string) {
  const { tables } = readRecoveryState(path);
  return [
    'command_journal',
    'event_log',
    'event_sequencer',
    'plan_event',
    'step_progress',
    'step_blockage',
    'work_item',
    'organization_membership',
    'access_grant',
    'organization_activation',
  ].map((name) => {
    const table = tables.find((candidate) => candidate.name === name);
    if (table === undefined) throw new Error('archived replay is missing table ' + name);
    return table;
  });
}

/** Mounts genuine migrated history and authenticates its original command actor. */
async function withArchivedReplay(
  prepare: (directory: string, custody: CatalogueFixtureCustody) => string,
  read: (mounted: OrganizationHarness, actor: string) => Promise<void>,
): Promise<void> {
  let expected: ReturnType<typeof archivedRows> | undefined;
  const mounted = OrganizationHarness.openComposedWith({
    migrate(path) {
      const archived = prepare(dirname(path), { hasUnknownOwner: false });
      expected = archivedRows(archived);
      for (const suffix of ['-wal', '-journal']) {
        const sidecar = statSync(archived + suffix, { throwIfNoEntry: false });
        if (sidecar !== undefined && sidecar.size !== 0)
          throw new Error('archived replay has unsettled SQLite state: ' + suffix);
      }
      renameSync(archived, path);
    },
  });
  try {
    if (expected === undefined) throw new Error('archived replay did not acquire a database');
    expect(archivedRows(mounted.sqlite.filename)).toEqual(expected);
    const actor = mounted.sqlite
      .query<{ id: string; username: string }, []>(
        'SELECT id,username FROM users WHERE id=(SELECT user_id FROM command_journal ORDER BY seq DESC LIMIT 1)',
      )
      .get();
    if (actor === null) throw new Error('archived replay has no command actor');
    expect(
      mounted.sqlite
        .query('UPDATE users SET password_hash=? WHERE id=?')
        .run(await Bun.password.hash('correct-horse'), actor.id).changes,
    ).toBe(1);
    await mounted.signIn(actor.username);
    expect(mounted.userId(actor.username)).toBe(actor.id);
    expect(archivedRows(mounted.sqlite.filename)).toEqual(expected);
    await read(mounted, actor.username);
  } finally {
    await mounted.closeComposed();
  }
}

function archivedReplay(mounted: OrganizationHarness, actor: string, direction: 'undo' | 'redo') {
  return mounted.call(actor, 'POST', `/api/work-packages/${ARCHIVED_PACKAGE}/${direction}`);
}

afterEach(async () => {
  await h.closeComposed();
});

function stepNamed(steps: readonly { id: string; name: string }[], name: string): string {
  const step = steps.find((each) => each.name === name);
  if (step === undefined) throw new Error(`a work package without its seed step ${name}`);
  return step.id;
}

const batch = (commands: unknown[]): Promise<Answer> =>
  h.call('ada', 'POST', `/api/work-packages/${workPackage}/commands`, { commands });

/** One node's stored attempts, ascending, as the table holds them. */
function stored(stepId: string) {
  return h.sqlite
    .query<
      {
        attempt_number: number;
        ended_at: number | null;
        outcome: string | null;
        reference: string | null;
      },
      [string, string]
    >(
      `SELECT attempt_number, ended_at, outcome, reference FROM step_node_attempt
        WHERE work_item_id = ? AND step_id = ? ORDER BY attempt_number`,
    )
    .all(strip, stepId);
}

describe('the work package timezone on the tree read', () => {
  /**
   * The zone a step card formats attempt instants in arrives with the plan it
   * draws (`step-node-attempts` D7), so a card never reads a second request.
   */
  it('carries UTC by default and the patched zone after a PATCH', async () => {
    const zoneOfTree = async (): Promise<unknown> => {
      const read = await h.call('ada', 'GET', `/api/work-packages/${workPackage}/work-items`);
      if (read.status !== 200) throw new Error(`read refused: ${JSON.stringify(read)}`);
      return (read.body as { timezone?: unknown }).timezone;
    };
    expect(await zoneOfTree()).toBe('UTC');
    const patched = await h.call('ada', 'PATCH', `/api/work-packages/${workPackage}`, {
      timezone: 'Europe/Kyiv',
    });
    expect(patched.status).toBe(200);
    expect(await zoneOfTree()).toBe('Europe/Kyiv');
  });
});

describe('the attempt commands', () => {
  /**
   * Proof, watched 2026-10-12: the service's `node_done` refusal removed made
   * the first start answer 200; its `attempt_running` refusal removed still
   * answered 409 from the store's own (the partial index's face, as D1
   * intends), and with the store's removed too it answered 500, never 200;
   * the `attempt_in_future` check removed made the third answer 200.
   */
  it('refuses node_done, attempt_running and attempt_in_future at their command index', async () => {
    await batch([{ kind: 'setProgress', workItemId: strip, stepId: dev, state: 'done' }]);

    expect(await batch([{ kind: 'startAttempt', workItemId: strip, stepId: dev }])).toEqual({
      status: 409,
      body: { error: 'node_done', at: 0, kind: 'startAttempt' },
    });
    await batch([{ kind: 'setProgress', workItemId: strip, stepId: dev, state: 'in_progress' }]);
    expect((await batch([{ kind: 'startAttempt', workItemId: strip, stepId: dev }])).status).toBe(
      200,
    );

    expect(await batch([{ kind: 'startAttempt', workItemId: strip, stepId: dev }])).toEqual({
      status: 409,
      body: { error: 'attempt_running', at: 0, kind: 'startAttempt' },
    });
    expect(stored(dev)).toHaveLength(1);

    const later = Date.now() + 3_600_000;
    expect(
      await batch([{ kind: 'startAttempt', workItemId: strip, stepId: qa, at: later }]),
    ).toEqual({
      status: 422,
      body: { error: 'attempt_in_future', at: 0, kind: 'startAttempt' },
    });
    expect(stored(qa)).toEqual([]);
  });

  /**
   * Proof, watched 2026-10-12: the service's `no_running_attempt` refusal
   * removed made the first end answer 500 (a null running attempt read); its
   * `attempt_ends_before_start` refusal removed made the second answer 500,
   * `CHECK constraint failed: step_node_attempt_order`.
   */
  it('refuses no_running_attempt and attempt_ends_before_start, and stores the end given', async () => {
    expect(
      await batch([{ kind: 'endAttempt', workItemId: strip, stepId: qa, outcome: 'failed' }]),
    ).toEqual({ status: 409, body: { error: 'no_running_attempt', at: 0, kind: 'endAttempt' } });

    const began = Date.now() - 60_000;
    await batch([{ kind: 'startAttempt', workItemId: strip, stepId: qa, at: began }]);
    expect(
      await batch([
        { kind: 'endAttempt', workItemId: strip, stepId: qa, outcome: 'failed', at: began - 1 },
      ]),
    ).toEqual({
      status: 422,
      body: { error: 'attempt_ends_before_start', at: 0, kind: 'endAttempt' },
    });
    expect(
      (
        await batch([
          {
            kind: 'endAttempt',
            workItemId: strip,
            stepId: qa,
            outcome: 'failed',
            reference: 'PR #12',
          },
        ])
      ).status,
    ).toBe(200);
    expect(stored(qa)).toMatchObject([
      { attempt_number: 1, outcome: 'failed', reference: 'PR #12' },
    ]);
  });

  /** Proof: the service answering `ok` for a missing number made this answer 200; watched 2026-10-12. */
  it('refuses unknown_attempt', async () => {
    expect(
      await batch([{ kind: 'removeAttempt', workItemId: strip, stepId: dev, attemptNumber: 4 }]),
    ).toEqual({ status: 404, body: { error: 'unknown_attempt', at: 0, kind: 'removeAttempt' } });
  });

  it('refuses at the index and rolls the batch back: the rename is absent', async () => {
    expect(
      await batch([
        { kind: 'patchWorkItem', workItemId: strip, patch: { name: 'Strip the walls' } },
        { kind: 'endAttempt', workItemId: strip, stepId: dev, outcome: 'failed' },
      ]),
    ).toEqual({ status: 409, body: { error: 'no_running_attempt', at: 1, kind: 'endAttempt' } });
    const row = h.sqlite
      .query<{ name: string }, [string]>('SELECT name FROM work_item WHERE id = ?')
      .get(strip);
    expect(row?.name).toBe('Strip');
  });

  it('starts an attempt by step node ID with a reference, as an MCP client sends it, and one undo removes it', async () => {
    // The body the derived `postApiWorkPackagesByIdCommands` tool forwards.
    const started = await batch([
      {
        kind: 'startAttempt',
        stepNodeId: formatStepNodeId({ workItemId: strip, stepId: dev }),
        reference: 'https://ci.example/run/7',
      },
    ]);
    expect(started.status).toBe(200);
    expect(stored(dev)).toEqual([
      { attempt_number: 1, ended_at: null, outcome: null, reference: 'https://ci.example/run/7' },
    ]);

    expect(await h.call('ada', 'POST', `/api/work-packages/${workPackage}/undo`)).toMatchObject({
      status: 200,
      body: { done: 'started attempt 1 of 010.s1-dev' },
    });
    expect(stored(dev)).toEqual([]);
  });

  it("hands a leaf's attempts to its first child, and one undo gives them back verbatim", async () => {
    await batch([{ kind: 'startAttempt', workItemId: strip, stepId: dev, reference: 'PR #1' }]);
    await batch([{ kind: 'endAttempt', workItemId: strip, stepId: dev, outcome: 'failed' }]);
    await batch([{ kind: 'startAttempt', workItemId: strip, stepId: dev }]);
    const held = stored(dev);
    const created = await batch([
      { kind: 'createWorkItem', parentId: strip, afterId: null, name: 'Back boxes' },
    ]);
    expect(created.status).toBe(200);
    expect(stored(dev)).toEqual([]);

    expect((await h.call('ada', 'POST', `/api/work-packages/${workPackage}/undo`)).status).toBe(
      200,
    );
    expect(stored(dev)).toEqual(held);
  });

  /**
   * Proof: `attempts` left out of the delete's inverse `restore_subtree` made
   * this case read `[]` after the undo (`- Expected - 8 / + Received + 1`);
   * watched 2026-10-12.
   */
  it('puts a deleted leaf back with its attempts, verbatim', async () => {
    await batch([{ kind: 'startAttempt', workItemId: strip, stepId: dev, reference: 'PR #1' }]);
    await batch([{ kind: 'endAttempt', workItemId: strip, stepId: dev, outcome: 'cancelled' }]);
    const held = stored(dev);
    await batch([{ kind: 'deleteWorkItem', workItemId: strip }]);
    expect(stored(dev)).toEqual([]);

    expect((await h.call('ada', 'POST', `/api/work-packages/${workPackage}/undo`)).status).toBe(
      200,
    );
    expect(stored(dev)).toEqual(held);
  });
});

/** The attempt numbers A42 holds: a number once issued at a node is never issued again. */
describe('attempt numbers are never reused', () => {
  const numbersAt = (workItemId: string) =>
    h.sqlite
      .query<{ attempt_number: number }, [string, string]>(
        `SELECT attempt_number FROM step_node_attempt WHERE work_item_id = ? AND step_id = ?
          ORDER BY attempt_number`,
      )
      .all(workItemId, dev)
      .map((row) => row.attempt_number);

  const twoEnded = async () => {
    for (const outcome of ['failed', 'succeeded']) {
      await batch([{ kind: 'startAttempt', workItemId: strip, stepId: dev }]);
      await batch([{ kind: 'endAttempt', workItemId: strip, stepId: dev, outcome }]);
    }
  };

  const removeSecond = async () => {
    const removed = await batch([
      { kind: 'removeAttempt', workItemId: strip, stepId: dev, attemptNumber: 2 },
    ]);
    expect(removed.status).toBe(200);
  };

  const call = (route: 'undo' | 'redo') =>
    h.call('ada', 'POST', `/api/work-packages/${workPackage}/${route}`);

  it('numbers count up and never reuse: remove 2 of {1, 2}, the next start is 3', async () => {
    await twoEnded();
    await removeSecond();

    expect((await batch([{ kind: 'startAttempt', workItemId: strip, stepId: dev }])).status).toBe(
      200,
    );
    expect(numbersAt(strip)).toEqual([1, 3]);
  });

  it('puts a removed attempt back under its own number on undo, renumbering nothing', async () => {
    await twoEnded();
    const held = stored(dev);
    await removeSecond();

    expect(await call('undo')).toMatchObject({
      status: 200,
      body: { done: 'removed attempt 2 of 010.s1-dev' },
    });
    expect(stored(dev)).toEqual(held);
    await batch([{ kind: 'startAttempt', workItemId: strip, stepId: dev }]);
    expect(numbersAt(strip)).toEqual([1, 2, 3]);
  });

  it('leaves an undone start’s number issued: the next start takes the one after it', async () => {
    await twoEnded();
    await batch([{ kind: 'startAttempt', workItemId: strip, stepId: dev }]);
    expect((await call('undo')).status).toBe(200);
    expect(numbersAt(strip)).toEqual([1, 2]);

    await batch([{ kind: 'startAttempt', workItemId: strip, stepId: dev }]);
    expect(numbersAt(strip)).toEqual([1, 2, 4]);
  });

  it('skips a number removed before the first child, across the create’s undo and redo', async () => {
    await twoEnded();
    await removeSecond();
    const created = await batch([
      { kind: 'createWorkItem', parentId: strip, afterId: null, name: 'Back boxes' },
    ]);
    const child = (created.body as { results?: { id?: string }[] }).results?.[0]?.id;
    if (child === undefined) throw new Error(`no child: ${JSON.stringify(created)}`);
    expect(numbersAt(child)).toEqual([1]);

    expect((await call('undo')).status).toBe(200);
    expect(numbersAt(strip)).toEqual([1]);
    expect((await call('redo')).status).toBe(200);
    expect(numbersAt(child)).toEqual([1]);

    await batch([{ kind: 'startAttempt', workItemId: child, stepId: dev }]);
    expect(numbersAt(child)).toEqual([1, 3]);
  });

  it('gives the parent back its numbers when the first child’s create is undone', async () => {
    await twoEnded();
    await removeSecond();
    await batch([{ kind: 'createWorkItem', parentId: strip, afterId: null, name: 'Back boxes' }]);
    expect((await call('undo')).status).toBe(200);

    await batch([{ kind: 'startAttempt', workItemId: strip, stepId: dev }]);
    expect(numbersAt(strip)).toEqual([1, 3]);
  });

  it('puts a deleted leaf back still skipping its removed highest number', async () => {
    await twoEnded();
    await removeSecond();
    await batch([{ kind: 'deleteWorkItem', workItemId: strip }]);
    expect((await call('undo')).status).toBe(200);
    expect(numbersAt(strip)).toEqual([1]);

    await batch([{ kind: 'startAttempt', workItemId: strip, stepId: dev }]);
    expect(numbersAt(strip)).toEqual([1, 3]);
  });
});

describe('the work-item read', () => {
  interface ReadRow {
    name: string;
    attempts?: Record<string, { attemptNumber: number; endedAt: number | null }[]>;
    spans?: Record<string, { start: number; end: number | null }>;
    span?: { start: number; end: number | null };
  }

  async function readRows(): Promise<Map<string, ReadRow>> {
    const read = await h.call('ada', 'GET', `/api/work-packages/${workPackage}/work-items`);
    if (read.status !== 200) throw new Error(`read refused: ${JSON.stringify(read)}`);
    return new Map(
      (read.body as { workItems: ReadRow[] }).workItems.map((row) => [row.name, row] as const),
    );
  }

  /**
   * The spec's "a running attempt leaves the span open" and "no attempts, no
   * span", read through both live-plan paths: the isolated read and the shared
   * observation `readLiveWorkPackageIn` captures.
   */
  for (const mode of ['isolated', 'shared'] as const) {
    it(`reads attempts ascending and derived spans per node and leaf (${mode})`, async () => {
      if (mode === 'shared') {
        h.close();
        h = OrganizationHarness.openComposedWith({
          supportedCapacityModes: ['isolated', 'shared'],
        });
        await populate();
        h.sqlite.run("UPDATE organization SET shared_people = 1 WHERE id = 'org-a'");
      }
      await batch([{ kind: 'createWorkItem', parentId: null, afterId: strip, name: 'Plaster' }]);
      const now = Date.now();
      const first = now - 7_200_000;
      const firstEnd = now - 5_400_000;
      const second = now - 3_600_000;
      const qaStart = now - 6_000_000;
      const qaEnd = now - 4_000_000;
      for (const commands of [
        [{ kind: 'startAttempt', workItemId: strip, stepId: dev, at: first }],
        [{ kind: 'endAttempt', workItemId: strip, stepId: dev, outcome: 'failed', at: firstEnd }],
        [{ kind: 'startAttempt', workItemId: strip, stepId: dev, at: second }],
        [{ kind: 'startAttempt', workItemId: strip, stepId: qa, at: qaStart }],
        [{ kind: 'endAttempt', workItemId: strip, stepId: qa, outcome: 'succeeded', at: qaEnd }],
      ]) {
        const answered = await batch(commands);
        if (answered.status !== 200) throw new Error(`refused: ${JSON.stringify(answered)}`);
      }

      const rows = await readRows();
      const leaf = rows.get('Strip');
      expect(leaf?.attempts?.[dev]).toMatchObject([
        { attemptNumber: 1, startedAt: first, endedAt: firstEnd, outcome: 'failed' },
        { attemptNumber: 2, startedAt: second, endedAt: null, outcome: null },
      ]);
      expect(leaf?.attempts?.[qa]).toMatchObject([
        { attemptNumber: 1, startedAt: qaStart, endedAt: qaEnd, outcome: 'succeeded' },
      ]);
      expect(leaf?.spans).toEqual({
        [dev]: { start: first, end: null },
        [qa]: { start: qaStart, end: qaEnd },
      });
      expect(leaf?.span).toEqual({ start: first, end: null });

      const silent = rows.get('Plaster');
      expect(silent).toBeDefined();
      expect(silent !== undefined && 'attempts' in silent).toBe(false);
      expect(silent !== undefined && 'spans' in silent).toBe(false);
      expect(silent !== undefined && 'span' in silent).toBe(false);
    });
  }
});

describe('node readings on the work-item read', () => {
  type Readings = Record<string, string>;

  /** Every row's readings by name; a parent carries none. */
  async function readingsByName(): Promise<Map<string, Readings | undefined>> {
    const read = await h.call('ada', 'GET', `/api/work-packages/${workPackage}/work-items`);
    if (read.status !== 200) throw new Error(`read refused: ${JSON.stringify(read)}`);
    const rows = (read.body as { workItems: { name: string; nodeReadings?: Readings }[] })
      .workItems;
    return new Map(rows.map((row) => [row.name, row.nodeReadings] as const));
  }

  async function run(commands: unknown[]): Promise<string[]> {
    const answered = await batch(commands);
    if (answered.status !== 200) throw new Error(`refused: ${JSON.stringify(answered)}`);
    return ((answered.body as { results?: { id?: string }[] }).results ?? []).flatMap((each) =>
      each.id === undefined ? [] : [each.id],
    );
  }

  async function leaf(name: string): Promise<string> {
    const id = (await run([{ kind: 'createWorkItem', parentId: null, afterId: strip, name }])).at(
      0,
    );
    if (id === undefined) throw new Error(`no leaf ${name}`);
    return id;
  }

  /**
   * The spec's "QA waits on a finished Dev" through the workflow edge, and an
   * authored node-scoped edge into a first node, read through both live-plan
   * paths. `Paint`'s Dev has no predecessor node at all and stays unknown.
   *
   * Proof: predecessors taken from step order instead of the graph (the
   * previous step's node in the same leaf) and both cases failed on
   * `Plaster`'s Dev, `- "waiting"` / `+ "unknown"` — the authored edge unseen;
   * watched 2026-10-12.
   */
  for (const mode of ['isolated', 'shared'] as const) {
    it(`reads readings per node from the resolved step graph (${mode})`, async () => {
      if (mode === 'shared') {
        h.close();
        h = OrganizationHarness.openComposedWith({
          supportedCapacityModes: ['isolated', 'shared'],
        });
        await populate();
        h.sqlite.run("UPDATE organization SET shared_people = 1 WHERE id = 'org-a'");
      }
      const plaster = await leaf('Plaster');
      await leaf('Paint');
      await run([
        { kind: 'setProgress', workItemId: strip, stepId: dev, state: 'done' },
        {
          kind: 'addTypedDependency',
          predecessor: { scope: 'node', workItemId: strip, stepId: dev },
          successor: { scope: 'node', workItemId: plaster, stepId: dev },
          type: 'FS',
        },
      ]);

      const readings = await readingsByName();
      expect(readings.get('Strip')).toMatchObject({ [dev]: 'done', [qa]: 'waiting' });
      expect(readings.get('Plaster')).toMatchObject({ [dev]: 'waiting', [qa]: 'unknown' });
      expect(readings.get('Paint')).toMatchObject({ [dev]: 'unknown', [qa]: 'unknown' });
    });
  }

  it('a running attempt reads in progress, and waiting once it ends failed', async () => {
    await run([{ kind: 'setProgress', workItemId: strip, stepId: dev, state: 'done' }]);
    await run([{ kind: 'startAttempt', workItemId: strip, stepId: qa }]);

    expect((await readingsByName()).get('Strip')).toMatchObject({ [qa]: 'in_progress' });

    await run([{ kind: 'endAttempt', workItemId: strip, stepId: qa, outcome: 'failed' }]);
    expect((await readingsByName()).get('Strip')).toMatchObject({ [qa]: 'waiting' });
  });

  it("the row's hold shows on its nodes, and in progress once it is cleared", async () => {
    await run([{ kind: 'setProgress', workItemId: strip, stepId: dev, state: 'in_progress' }]);
    await run([{ kind: 'setStatus', workItemId: strip, status: 'on_hold' }]);

    expect((await readingsByName()).get('Strip')).toMatchObject({ [dev]: 'on_hold' });

    await run([{ kind: 'setStatus', workItemId: strip, status: 'in_progress' }]);
    expect((await readingsByName()).get('Strip')).toMatchObject({ [dev]: 'in_progress' });
  });

  for (const mode of ['isolated', 'shared'] as const) {
    it(`keeps row proxy independent of an unblocked typed step endpoint (${mode})`, async () => {
      if (mode === 'shared') {
        h.close();
        h = OrganizationHarness.openComposedWith({
          supportedCapacityModes: ['isolated', 'shared'],
        });
        await populate();
        h.sqlite.run("UPDATE organization SET shared_people = 1 WHERE id = 'org-a'");
      }
      const successor = await leaf('Successor');
      await run([
        { kind: 'setProgress', workItemId: strip, stepId: dev, state: 'done' },
        { kind: 'setProgress', workItemId: strip, stepId: qa, state: 'in_progress' },
        { kind: 'setStatus', workItemId: strip, status: 'on_hold' },
        {
          kind: 'addTypedDependency',
          predecessor: { scope: 'node', workItemId: strip, stepId: dev },
          successor: { scope: 'node', workItemId: successor, stepId: dev },
          type: 'FS',
        },
      ]);
      const read = await h.call('ada', 'GET', `/api/work-packages/${workPackage}/work-items`);
      expect(read.status).toBe(200);
      const rows = (
        read.body as { workItems: { id: string; status: string; nodeReadings: Readings }[] }
      ).workItems;
      const downstream = rows.find((row) => row.id === successor);
      expect(downstream?.status).toBe('blocked_by_proxy');
      expect(downstream?.nodeReadings).toEqual({ [dev]: 'waiting', [qa]: 'unknown' });
    });
  }

  for (const mode of ['isolated', 'shared'] as const) {
    it(`refuses a corrupt current parent point and preserves the lawful row fold (${mode})`, async () => {
      await h.closeComposed();
      const logs: string[] = [];
      h = OrganizationHarness.openComposedWith({
        supportedCapacityModes: mode === 'shared' ? ['isolated', 'shared'] : ['isolated'],
        logDestination: {
          write: (chunk) => {
            logs.push(chunk);
          },
        },
      });
      await populate();
      if (mode === 'shared')
        h.sqlite.run("UPDATE organization SET shared_people = 1 WHERE id = 'org-a'");
      const child = (
        await run([{ kind: 'createWorkItem', parentId: strip, afterId: null, name: 'Child' }])
      ).at(0);
      if (child === undefined) throw new Error('no child');
      await run([{ kind: 'setProgress', workItemId: child, stepId: dev, state: 'in_progress' }]);
      const before = await h.call('ada', 'GET', `/api/work-packages/${workPackage}/work-items`);
      expect(before.status).toBe(200);
      // The catalogue migration refuses live predecessor parent points. This direct write
      // exercises persisted corruption after cutover, separately from legacy-parent-migration.db.test.ts.
      h.sqlite.run(
        "INSERT INTO step_progress (work_item_id, step_id, state, stated_at) VALUES (?, ?, 'done', 1)",
        [strip, dev],
      );
      const corrupt = readRecoveryState(h.sqlite.filename);
      expect(await h.call('ada', 'GET', `/api/work-packages/${workPackage}/work-items`)).toEqual({
        status: 500,
        body: 'Internal Server Error',
      });
      expect(logs.join('\n')).toContain('stored progress names a parent work item');
      expect(readRecoveryState(h.sqlite.filename)).toEqual(corrupt);
      expect(
        h.sqlite
          .query(
            'DELETE FROM step_progress WHERE work_item_id=? AND step_id=? RETURNING state,stated_at',
          )
          .all(strip, dev),
      ).toEqual([{ state: 'done', stated_at: 1 }]);
      const after = await h.call('ada', 'GET', `/api/work-packages/${workPackage}/work-items`);
      expect(after.status).toBe(200);
      interface Row {
        id: string;
        status: string;
        progress: Record<string, string>;
        nodeReadings: Readings;
      }
      const workPackageRows = (answer: Answer) =>
        (answer.body as { workItems: Row[] }).workItems.map(
          ({ id, status, progress, nodeReadings }) => ({ id, status, progress, nodeReadings }),
        );
      expect(workPackageRows(after)).toEqual(workPackageRows(before));
      expect(workPackageRows(after).find((row) => row.id === strip)?.nodeReadings).toBeUndefined();
      expect(workPackageRows(after).find((row) => row.id === child)?.progress[dev]).toBe(
        'in_progress',
      );
    });
  }

  for (const mode of ['isolated', 'shared'] as const) {
    for (const hasHold of [false, true]) {
      it(`reads a stored dependency cycle with downstream nodes, hold=${String(hasHold)} (${mode})`, async () => {
        if (mode === 'shared') {
          h.close();
          h = OrganizationHarness.openComposedWith({
            supportedCapacityModes: ['isolated', 'shared'],
          });
          await populate();
          h.sqlite.run("UPDATE organization SET shared_people = 1 WHERE id = 'org-a'");
        }
        const other = await leaf('Other');
        const downstream = await leaf('Downstream');
        if (hasHold) await run([{ kind: 'setStatus', workItemId: strip, status: 'blocked' }]);
        h.sqlite.run(
          'INSERT INTO dependency (id, work_package_id, predecessor_id, successor_id) VALUES (?, ?, ?, ?), (?, ?, ?, ?), (?, ?, ?, ?)',
          [
            crypto.randomUUID(),
            workPackage,
            strip,
            other,
            crypto.randomUUID(),
            workPackage,
            other,
            strip,
            crypto.randomUUID(),
            workPackage,
            other,
            downstream,
          ],
        );
        const read = await h.call('ada', 'GET', `/api/work-packages/${workPackage}/work-items`);
        expect(read.status).toBe(200);
        const tree = read.body as {
          scheduleError: string;
          workItems: { id: string; nodeReadings: Readings }[];
        };
        expect(tree.scheduleError).toBe('cycle');
        expect(tree.workItems).toHaveLength(3);
        for (const row of tree.workItems) {
          const reading = hasHold ? (row.id === strip ? 'blocked' : 'blocked_by_proxy') : 'unknown';
          expect(row.nodeReadings).toEqual({ [dev]: reading, [qa]: reading });
        }
      });
    }
  }

  it('a first node is unknown', async () => {
    expect((await readingsByName()).get('Strip')).toEqual({ [dev]: 'unknown', [qa]: 'unknown' });
  });

  /**
   * The spec's "skipped is not produced yet", over a plan where every other
   * reading is present, so the absence is not an accident of a small plan.
   */
  it('no node reads skipped', async () => {
    const held = await leaf('Held');
    const blocked = await leaf('Blocked');
    const proxied = await leaf('Proxied');
    const running = await leaf('Running');
    await leaf('Untouched');
    await run([
      { kind: 'setProgress', workItemId: strip, stepId: dev, state: 'done' },
      { kind: 'setStatus', workItemId: held, status: 'on_hold' },
      { kind: 'setStatus', workItemId: blocked, status: 'blocked' },
      {
        kind: 'addTypedDependency',
        predecessor: { scope: 'whole', workItemId: blocked },
        successor: { scope: 'whole', workItemId: proxied },
        type: 'FS',
      },
      { kind: 'startAttempt', workItemId: running, stepId: dev },
    ]);

    const readings = await readingsByName();
    const every = new Set([...readings.values()].flatMap((each) => Object.values(each ?? {})));
    expect([...every].sort()).toEqual(
      [
        'blocked',
        'blocked_by_proxy',
        'done',
        'in_progress',
        'on_hold',
        'unknown',
        'waiting',
      ].sort(),
    );
    expect(every.has('skipped')).toBe(false);
  });
});

describe('persisted step blockage on the live work-item read', () => {
  for (const mode of ['isolated', 'shared'] as const) {
    it(`keeps the actual Fast request, full result and displayed schedule byte-identical (${mode})`, async () => {
      if (mode === 'shared') {
        h.close();
        h = OrganizationHarness.openComposedWith({
          supportedCapacityModes: ['isolated', 'shared'],
        });
        await populate();
        h.sqlite.run("UPDATE organization SET shared_people = 1 WHERE id = 'org-a'");
      }
      const created = await batch([
        { kind: 'createWorkItem', parentId: null, afterId: strip, name: 'Successor' },
      ]);
      if (created.status !== 200) throw new Error(`create refused: ${JSON.stringify(created)}`);
      const successor = (created.body as { results?: { id?: string }[] }).results?.[0]?.id;
      if (successor === undefined) throw new Error('missing successor');
      const estimated = await batch([
        {
          kind: 'setEstimate',
          workItemId: strip,
          stepId: dev,
          days: { optimistic: 1, realistic: 2, pessimistic: 3 },
        },
        {
          kind: 'setEstimate',
          workItemId: successor,
          stepId: dev,
          days: { optimistic: 1, realistic: 2, pessimistic: 3 },
        },
        {
          kind: 'addTypedDependency',
          predecessor: { scope: 'node', workItemId: strip, stepId: dev },
          successor: { scope: 'node', workItemId: successor, stepId: dev },
          type: 'FS',
        },
      ]);
      expect(estimated.status).toBe(200);
      const observed = spyOn(fastScheduler, 'read');
      try {
        const capture = async () => {
          const beforeCalls = observed.mock.calls.length;
          const answer = await h.call('ada', 'GET', `/api/work-packages/${workPackage}/work-items`);
          if (answer.status !== 200) throw new Error(`read refused: ${JSON.stringify(answer)}`);
          const call = observed.mock.calls
            .slice(beforeCalls)
            .find(([ask]) => ask.workPackageId === workPackage);
          if (call === undefined) throw new Error('live Fast scheduler request was not captured');
          const index = observed.mock.calls.indexOf(call);
          // Bun spy metadata loses the scheduler overload's return type at this test boundary.
          const returned = (await Promise.resolve(observed.mock.results[index]?.value)) as
            ScheduleRead | undefined;
          if (returned?.kind !== 'scheduled')
            throw new Error('live Fast scheduler did not return a schedule');
          const tree = answer.body as {
            workItems: {
              id: string;
              schedule: unknown;
              dates: unknown;
              nodeReadings: Record<string, string>;
            }[];
            slices: unknown[];
          };
          const { input } = call[0];
          return {
            requestInput: structuredClone({
              ...input,
              // The journal advances the row revision on each successful change.
              rows: input.rows.map((row) => {
                if (!('revision' in row)) return row;
                const { revision, ...scheduledRow } = row;
                return scheduledRow;
              }),
            }),
            input: canonicalScheduleInput(input),
            fast: JSON.stringify(serializeSchedule(returned.fast)),
            displayed: JSON.stringify({
              rows: tree.workItems.map(({ id, schedule, dates }) => ({ id, schedule, dates })),
              slices: tree.slices,
            }),
            tree,
          };
        };
        const baseline = await capture();
        expect(baseline.tree.slices.length).toBeGreaterThan(1);

        const setBlocked = (isBlocked: boolean) =>
          batch([{ kind: 'setStepBlocked', workItemId: strip, stepId: dev, isBlocked }]);
        expect((await setBlocked(true)).status).toBe(200);
        const blocked = await capture();
        expect(blocked.tree.workItems.find((row) => row.id === strip)?.nodeReadings[dev]).toBe(
          'blocked',
        );
        expect(blocked.tree.workItems.find((row) => row.id === successor)?.nodeReadings[dev]).toBe(
          'blocked_by_proxy',
        );
        expect((await setBlocked(false)).status).toBe(200);
        const cleared = await capture();
        // Proof: forcing the command binding to set blockage even on clear failed in both modes.
        expect(
          cleared.tree.workItems.map(({ id, nodeReadings }) => ({ id, nodeReadings })),
        ).toEqual(baseline.tree.workItems.map(({ id, nodeReadings }) => ({ id, nodeReadings })));
        // Proof: removing the isolated/shared fact read left the blocked reading `unknown`;
        // filtering blocked nodes before Fast or its displayed projection must fail these bytes.
        // Copying the row revision into an extra scheduler field failed the request comparison in both modes.
        expect([blocked.requestInput, cleared.requestInput]).toEqual([
          baseline.requestInput,
          baseline.requestInput,
        ]);
        expect([blocked.input, cleared.input]).toEqual([baseline.input, baseline.input]);
        expect([blocked.fast, cleared.fast]).toEqual([baseline.fast, baseline.fast]);
        expect([blocked.displayed, cleared.displayed]).toEqual([
          baseline.displayed,
          baseline.displayed,
        ]);
      } finally {
        observed.mockRestore();
      }
    });
  }
  for (const mode of ['isolated', 'shared'] as const) {
    it(`reads a direct timestamp and the exact downstream root (${mode})`, async () => {
      if (mode === 'shared') {
        h.close();
        h = OrganizationHarness.openComposedWith({
          supportedCapacityModes: ['isolated', 'shared'],
        });
        await populate();
        h.sqlite.run("UPDATE organization SET shared_people = 1 WHERE id = 'org-a'");
      }
      const created = await batch([
        { kind: 'createWorkItem', parentId: null, afterId: strip, name: 'Successor' },
      ]);
      if (created.status !== 200) throw new Error(`create refused: ${JSON.stringify(created)}`);
      const successor = (created.body as { results?: { id?: string }[] }).results?.[0]?.id;
      if (successor === undefined) throw new Error('missing successor');
      const linked = await batch([
        {
          kind: 'addTypedDependency',
          predecessor: { scope: 'node', workItemId: strip, stepId: qa },
          successor: { scope: 'node', workItemId: successor, stepId: dev },
          type: 'FS',
        },
      ]);
      expect(linked.status).toBe(200);
      const read = async () => {
        const answer = await h.call('ada', 'GET', `/api/work-packages/${workPackage}/work-items`);
        if (answer.status !== 200) throw new Error(`read refused: ${JSON.stringify(answer)}`);
        return (
          answer.body as {
            workItems: {
              id: string;
              status: string;
              nodeReadings: Record<string, string>;
              blockages?: Record<string, { blockedAt: number }>;
              blockageCauses?: Record<string, { kind: string; nodeId?: string }[]>;
            }[];
          }
        ).workItems;
      };
      const baseline = await read();

      h.sqlite.run(
        'INSERT INTO step_blockage (work_item_id, step_id, blocked_at) VALUES (?, ?, ?)',
        [strip, qa, 123456],
      );
      const blocked = await read();
      expect(blocked.find((row) => row.id === strip)?.blockages).toEqual({
        [qa]: { blockedAt: 123456 },
      });
      expect(blocked.find((row) => row.id === strip)?.nodeReadings[qa]).toBe('blocked');
      expect(blocked.find((row) => row.id === successor)?.nodeReadings[dev]).toBe(
        'blocked_by_proxy',
      );
      expect(blocked.find((row) => row.id === successor)?.blockageCauses?.[dev]).toEqual([
        { kind: 'step', nodeId: formatStepNodeId({ workItemId: strip, stepId: qa }) },
      ]);
      expect(blocked.map((row) => [row.id, row.status])).toEqual(
        baseline.map((row) => [row.id, row.status]),
      );
      h.sqlite.run('DELETE FROM step_blockage WHERE work_item_id = ? AND step_id = ?', [strip, qa]);
      const cleared = await read();
      expect(cleared.find((row) => row.id === strip)?.blockages).toEqual({});
      expect(cleared.find((row) => row.id === successor)?.nodeReadings[dev]).toBe(
        baseline.find((row) => row.id === successor)?.nodeReadings[dev],
      );
    });
  }
  for (const mode of ['isolated', 'shared'] as const) {
    it(`keeps parent metadata absent and done and running nodes ahead of blockage (${mode})`, async () => {
      if (mode === 'shared') {
        h.close();
        h = OrganizationHarness.openComposedWith({
          supportedCapacityModes: ['isolated', 'shared'],
        });
        await populate();
        h.sqlite.run("UPDATE organization SET shared_people = 1 WHERE id = 'org-a'");
      }
      const created = await batch([
        { kind: 'createWorkItem', parentId: strip, afterId: null, name: 'Child' },
      ]);
      expect(created.status).toBe(200);
      const child = (created.body as { results?: { id?: string }[] }).results?.[0]?.id;
      if (child === undefined) throw new Error('missing child');
      const progressed = await batch([
        { kind: 'setProgress', workItemId: child, stepId: dev, state: 'done' },
      ]);
      expect(progressed.status).toBe(200);

      h.sqlite.run(
        'INSERT INTO step_blockage (work_item_id, step_id, blocked_at) VALUES (?, ?, ?)',
        [child, dev, 111],
      );
      const read = async () => {
        const answer = await h.call('ada', 'GET', `/api/work-packages/${workPackage}/work-items`);
        if (answer.status !== 200) throw new Error(`read refused: ${JSON.stringify(answer)}`);
        return (
          answer.body as {
            workItems: {
              id: string;
              status: string;
              nodeReadings?: Record<string, string>;
              blockages?: Record<string, { blockedAt: number }>;
              blockageCauses?: Record<string, unknown[]>;
            }[];
          }
        ).workItems;
      };
      const done = await read();
      expect(done.find((row) => row.id === strip)?.blockages).toBeUndefined();
      expect(done.find((row) => row.id === strip)?.blockageCauses).toBeUndefined();
      expect(done.find((row) => row.id === child)?.nodeReadings?.[dev]).toBe('done');
      expect(done.find((row) => row.id === child)?.blockages?.[dev]).toEqual({ blockedAt: 111 });
      h.sqlite.run('DELETE FROM step_blockage WHERE work_item_id = ? AND step_id = ?', [
        child,
        dev,
      ]);
      const reopened = await batch([
        { kind: 'setProgress', workItemId: child, stepId: dev, state: 'in_progress' },
      ]);
      expect(reopened.status).toBe(200);
      const started = await batch([{ kind: 'startAttempt', workItemId: child, stepId: dev }]);
      expect(started.status).toBe(200);
      const siblingCreated = await batch([
        { kind: 'createWorkItem', parentId: null, afterId: strip, name: 'Sibling' },
      ]);
      expect(siblingCreated.status).toBe(200);
      const sibling = (siblingCreated.body as { results?: { id?: string }[] }).results?.[0]?.id;
      if (sibling === undefined) throw new Error('missing sibling');
      const linked = await batch([
        {
          kind: 'addTypedDependency',
          predecessor: { scope: 'node', workItemId: sibling, stepId: qa },
          successor: { scope: 'node', workItemId: child, stepId: dev },
          type: 'FS',
        },
      ]);
      expect(linked.status).toBe(200);
      const unblockedRunning = await read();

      h.sqlite.run(
        'INSERT INTO step_blockage (work_item_id, step_id, blocked_at) VALUES (?, ?, ?)',
        [sibling, qa, 222],
      );
      const running = await read();
      expect(running.find((row) => row.id === child)?.nodeReadings?.[dev]).toBe('in_progress');
      expect(running.find((row) => row.id === child)?.blockageCauses?.[dev]).toEqual([]);
      expect(running.find((row) => row.id === sibling)?.blockages?.[qa]).toEqual({
        blockedAt: 222,
      });
      expect(running.map((row) => [row.id, row.status])).toEqual(
        unblockedRunning.map((row) => [row.id, row.status]),
      );
    });
  }
});

describe('the plan document carries the zone and the attempts', () => {
  interface DocumentRow {
    name: string;
    attempts?: Record<string, Record<string, unknown>[]>;
    spans?: unknown;
  }
  interface Document {
    document: { version: number };
    settings: { timezone: string };
    workItems: DocumentRow[];
    directory: { people: { name: string }[] };
  }

  const began = Date.UTC(2026, 9, 10, 8, 0);
  const failed = Date.UTC(2026, 9, 10, 9, 30);
  const retried = Date.UTC(2026, 9, 10, 10, 0);

  /** `Strip` in a Kyiv work package: Dev attempt 1 failed by Ana, attempt 2 running. */
  async function attemptedExport(): Promise<Document> {
    expect(
      (
        await h.call('ada', 'PATCH', `/api/work-packages/${workPackage}`, {
          timezone: 'Europe/Kyiv',
        })
      ).status,
    ).toBe(200);
    h.sqlite.run("INSERT INTO person (id, name) VALUES ('pe-ana', 'root-Ana')");
    h.sqlite.run(
      "INSERT INTO person_organization (resource_id, organization_id, name) VALUES ('pe-ana', 'org-a', 'Ana')",
    );
    for (const commands of [
      [
        {
          kind: 'startAttempt',
          workItemId: strip,
          stepId: dev,
          at: began,
          executorPersonId: 'pe-ana',
          reference: 'PR #11',
          note: 'first go',
        },
      ],
      [{ kind: 'endAttempt', workItemId: strip, stepId: dev, outcome: 'failed', at: failed }],
      [{ kind: 'startAttempt', workItemId: strip, stepId: dev, at: retried }],
    ]) {
      const answered = await batch(commands);
      if (answered.status !== 200) throw new Error(`refused: ${JSON.stringify(answered)}`);
    }
    const exported = await h.call(
      'ada',
      'GET',
      `/api/work-packages/${workPackage}/export?format=json`,
    );
    if (exported.status !== 200) throw new Error(`export refused: ${JSON.stringify(exported)}`);
    return exported.body as Document;
  }

  const importDocument = (document: Document) =>
    h.call('ada', 'POST', '/api/work-packages/import', {
      projectId,
      defineMissing: false,
      document,
    });

  const workPackageCount = () =>
    h.sqlite.query<{ n: number }, []>('SELECT count(*) AS n FROM work_package').get()?.n;

  it('round-trips a Kyiv work package whose 010.dev holds attempts 1 failed and 2 running', async () => {
    const document = await attemptedExport();
    expect(document.document.version).toBe(15);
    expect(document.settings.timezone).toBe('Europe/Kyiv');
    const row = document.workItems.find((each) => each.name === 'Strip');
    expect(row?.spans).toBeUndefined();
    expect(row?.attempts).toEqual({
      dev: [
        {
          number: 1,
          startedAt: '2026-10-10T08:00:00.000Z',
          endedAt: '2026-10-10T09:30:00.000Z',
          outcome: 'failed',
          executor: 'Ana',
          reference: 'PR #11',
          note: 'first go',
        },
        {
          number: 2,
          startedAt: '2026-10-10T10:00:00.000Z',
          endedAt: null,
          outcome: null,
          executor: null,
          reference: null,
          note: null,
        },
      ],
    });
    expect(document.directory.people.map(({ name }) => name)).toContain('Ana');

    const imported = await importDocument(document);
    expect(imported.status).toBe(201);
    const copy = (imported.body as { workPackageId: string }).workPackageId;
    const read = await h.call('ada', 'GET', `/api/work-packages/${copy}`);
    expect((read.body as { workPackage: { timezone: string } }).workPackage.timezone).toBe(
      'Europe/Kyiv',
    );
    const tree = await h.call('ada', 'GET', `/api/work-packages/${copy}/work-items`);
    const body = tree.body as {
      steps: { id: string; code: string }[];
      workItems: (DocumentRow & { id: string; attempts?: Record<string, unknown[]> })[];
    };
    const copiedDev = body.steps.find((step) => step.code === 'dev')?.id ?? '';
    const copied = body.workItems.find((each) => each.name === 'Strip');
    expect(copied?.attempts?.[copiedDev]).toMatchObject([
      {
        attemptNumber: 1,
        startedAt: began,
        endedAt: failed,
        outcome: 'failed',
        executorPersonId: 'pe-ana',
        reference: 'PR #11',
        note: 'first go',
      },
      { attemptNumber: 2, startedAt: retried, endedAt: null, outcome: null },
    ]);
    // The document carries no removed numbers, so the copy's mark is its
    // highest imported number (A42).
    expect(
      h.sqlite
        .query<{ issued: number }, [string, string]>(
          'SELECT issued FROM step_node_attempt_issued WHERE work_item_id = ? AND step_id = ?',
        )
        .all(copied?.id ?? '', copiedDev),
    ).toEqual([{ issued: 2 }]);
  });

  it('imports a version-6 document as UTC with no attempts', async () => {
    const document = await attemptedExport();
    document.document.version = 6;
    const imported = await importDocument(document);
    expect(imported.status).toBe(201);
    const copy = (imported.body as { workPackageId: string }).workPackageId;
    const read = await h.call('ada', 'GET', `/api/work-packages/${copy}`);
    expect((read.body as { workPackage: { timezone: string } }).workPackage.timezone).toBe('UTC');
    const rows = h.sqlite
      .query<{ n: number }, [string]>(
        `SELECT count(*) AS n FROM step_node_attempt
          JOIN work_item ON work_item.id = step_node_attempt.work_item_id
          WHERE work_item.work_package_id = ?`,
      )
      .get(copy);
    expect(rows?.n).toBe(0);
  });

  /**
   * Each refusal answers `400 invalid_body` at its path and creates no
   * work package. Proofs, watched 2026-10-12, each check in `classifyPlanDocument`
   * disabled in turn: recorded beside the check.
   */
  it('refuses an unknown zone, an unknown outcome, an end before its start, two running and a running attempt not the highest', async () => {
    const document = await attemptedExport();
    const at = document.workItems.findIndex((each) => each.name === 'Strip');
    const attempts = (edit: (dev: Record<string, unknown>[]) => void): Document => {
      const changed = structuredClone(document);
      const row = changed.workItems[at];
      const dev = row.attempts?.['dev'];
      if (dev === undefined) throw new Error('the export lost the attempts');
      edit(dev);
      return changed;
    };
    const zone = structuredClone(document);
    zone.settings.timezone = 'Kyiv';
    const cases: [string, Document, string][] = [
      ['an unknown zone', zone, 'settings.timezone'],
      [
        'an unknown outcome',
        attempts((dev) => {
          Object.assign(dev[0], { outcome: 'won' });
        }),
        `workItems[${String(at)}].attempts.dev[0]`,
      ],
      [
        'an end before its start',
        attempts((dev) => {
          Object.assign(dev[0], { endedAt: '2026-10-10T07:00:00.000Z' });
        }),
        `workItems[${String(at)}].attempts.dev[0].endedAt`,
      ],
      [
        'two running on one node',
        attempts((dev) => {
          Object.assign(dev[0], { endedAt: null, outcome: null });
        }),
        `workItems[${String(at)}].attempts.dev`,
      ],
      [
        'a running attempt not the highest',
        attempts((dev) => {
          dev.push({
            number: 3,
            startedAt: '2026-10-10T11:00:00.000Z',
            endedAt: '2026-10-10T11:30:00.000Z',
            outcome: 'cancelled',
            executor: null,
            reference: null,
            note: null,
          });
        }),
        `workItems[${String(at)}].attempts.dev`,
      ],
    ];
    const before = workPackageCount();
    const answers = [];
    for (const [named, file] of cases) {
      const refused = await importDocument(file);
      answers.push({ named, status: refused.status, body: refused.body });
    }
    expect(answers).toEqual(
      cases.map(([named, , path]) => ({
        named,
        status: 400,
        body: { error: 'invalid_body', path, detail: null },
      })),
    );
    expect(workPackageCount()).toBe(before);
  });

  it('refuses an attempt executor the directory does not name, creating no work package', async () => {
    const document = await attemptedExport();
    const at = document.workItems.findIndex((each) => each.name === 'Strip');
    const first = document.workItems[at]?.attempts?.['dev']?.[0];
    if (first === undefined) throw new Error('the export lost the attempts');
    first['executor'] = 'Nobody';
    const before = workPackageCount();
    const refused = await importDocument(document);
    expect(refused).toEqual({
      status: 400,
      body: {
        error: 'unknown_ref',
        path: `workItems[${String(at)}].attempts[0].executor`,
        detail: null,
      },
    });
    expect(workPackageCount()).toBe(before);
  });
});

describe('first-child blockage preservation', () => {
  const facts = () =>
    h.sqlite
      .query<{ workItemId: string; stepId: string; blockedAt: number }, []>(
        'SELECT work_item_id AS workItemId, step_id AS stepId, blocked_at AS blockedAt FROM step_blockage ORDER BY blocked_at',
      )
      .all();

  it('preserves exact blockage and progress through mounted first-child create undo redo', async () => {
    expect(
      (await batch([{ kind: 'setProgress', workItemId: strip, stepId: dev, state: 'in_progress' }]))
        .status,
    ).toBe(200);

    h.sqlite.run('INSERT INTO step_blockage (work_item_id, step_id, blocked_at) VALUES (?, ?, ?)', [
      strip,
      dev,
      123,
    ]);

    h.sqlite.run('INSERT INTO step_blockage (work_item_id, step_id, blocked_at) VALUES (?, ?, ?)', [
      strip,
      qa,
      789,
    ]);
    const created = await batch([
      { kind: 'createWorkItem', parentId: strip, afterId: null, name: 'Back boxes' },
    ]);
    expect(created.status).toBe(200);
    const child = (created.body as { results: { id: string }[] }).results.at(0)?.id;
    expect(child).toBeDefined();
    if (child === undefined) throw new Error('first child missing');
    expect(facts()).toEqual([
      { workItemId: child, stepId: dev, blockedAt: 123 },
      { workItemId: child, stepId: qa, blockedAt: 789 },
    ]);
    const owners = () =>
      h.sqlite
        .query<{ work_item_id: string; state: string }, []>(
          'SELECT work_item_id, state FROM step_progress',
        )
        .all();
    expect(owners()).toEqual([{ work_item_id: child, state: 'in_progress' }]);
    expect((await h.call('ada', 'POST', `/api/work-packages/${workPackage}/undo`)).status).toBe(
      200,
    );
    expect(facts()).toEqual([
      { workItemId: strip, stepId: dev, blockedAt: 123 },
      { workItemId: strip, stepId: qa, blockedAt: 789 },
    ]);
    expect(owners()).toEqual([{ work_item_id: strip, state: 'in_progress' }]);
    expect(
      h.sqlite
        .query<{ count: number }, [string]>(
          'SELECT count(*) AS count FROM work_item WHERE parent_id = ?',
        )
        .get(strip)?.count,
    ).toBe(0);
    expect((await h.call('ada', 'POST', `/api/work-packages/${workPackage}/redo`)).status).toBe(
      200,
    );
    expect(facts()).toEqual([
      { workItemId: child, stepId: dev, blockedAt: 123 },
      { workItemId: child, stepId: qa, blockedAt: 789 },
    ]);
    expect(owners()).toEqual([{ work_item_id: child, state: 'in_progress' }]);
  });

  /**
   * Proof: bypassing exact-fact comparison returned 200 in both directions.
   * Committing a refused UOW lost the first step fact before the second refused.
   * Both faults failed these tests; watched 2026-10-14.
   */
  it.each(['undo', 'redo'] as const)(
    'refuses changed blockage atomically during first-child %s',
    async (direction) => {
      h.sqlite.run(
        'INSERT INTO step_blockage (work_item_id, step_id, blocked_at) VALUES (?, ?, ?)',
        [strip, dev, 123],
      );

      h.sqlite.run(
        'INSERT INTO step_blockage (work_item_id, step_id, blocked_at) VALUES (?, ?, ?)',
        [strip, qa, 789],
      );
      const created = await batch([
        { kind: 'createWorkItem', parentId: strip, afterId: null, name: 'Back boxes' },
      ]);
      expect(created.status).toBe(200);
      const child = (created.body as { results: { id: string }[] }).results.at(0)?.id;
      if (child === undefined) throw new Error('first child missing');
      if (direction === 'redo')
        expect((await h.call('ada', 'POST', `/api/work-packages/${workPackage}/undo`)).status).toBe(
          200,
        );
      const owner = direction === 'undo' ? child : strip;
      // Direct SQL changes no owner revision: the conditional fact comparison must refuse.
      h.sqlite.run(
        'UPDATE step_blockage SET blocked_at = 456 WHERE work_item_id = ? AND step_id = ?',
        [owner, qa],
      );
      const snapshot = () =>
        ['work_item', 'step_progress', 'step_blockage', 'event_log', 'event_sequencer'].map(
          (table) => h.sqlite.query(`SELECT * FROM ${table} ORDER BY rowid`).all(),
        );
      const before = snapshot();
      expect(
        (await h.call('ada', 'POST', `/api/work-packages/${workPackage}/${direction}`)).status,
      ).toBe(409);
      expect(snapshot()).toEqual(before);
      expect(facts()).toEqual([
        { workItemId: owner, stepId: dev, blockedAt: 123 },
        { workItemId: owner, stepId: qa, blockedAt: 456 },
      ]);
    },
  );

  /** The pre-catalogue proof caught a committed parent clear (2026-10-14). The current trigger aborts after the actual blockage transfer. */
  it('rolls back child insertion and restores the parent blockage when its transfer fails', async () => {
    h.sqlite.run('INSERT INTO step_blockage (work_item_id, step_id, blocked_at) VALUES (?, ?, ?)', [
      strip,
      dev,
      123,
    ]);
    const snapshot = () =>
      [
        'work_item',
        'step_progress',
        'step_blockage',
        'command_journal',
        'event_log',
        'event_sequencer',
      ].map((table) => h.sqlite.query(`SELECT * FROM ${table} ORDER BY rowid`).all());
    const before = snapshot();
    h.sqlite.run(
      "CREATE TRIGGER refuse_child AFTER UPDATE OF work_item_id ON step_blockage WHEN EXISTS (SELECT 1 FROM work_item WHERE id = NEW.work_item_id AND parent_id = OLD.work_item_id) BEGIN SELECT RAISE(ABORT, 'injected first-child blockage transfer failure'); END",
    );
    const created = await batch([
      { kind: 'createWorkItem', parentId: strip, afterId: null, name: 'Back boxes' },
    ]);
    expect(created.status).toBe(500);
    h.sqlite.run('DROP TRIGGER refuse_child');
    expect(facts()).toEqual([{ workItemId: strip, stepId: dev, blockedAt: 123 }]);
    expect(snapshot()).toEqual(before);
  });
});

describe('move blockage closure', () => {
  const snapshot = (journal = false) =>
    [
      'work_item',
      'step_progress',
      'step_blockage',
      ...(journal ? ['command_journal'] : []),
      'event_log',
      'event_sequencer',
    ].map((table) => h.sqlite.query(`SELECT * FROM ${table} ORDER BY rowid`).all());
  const facts = () =>
    h.sqlite
      .query<{ work_item_id: string; step_id: string; blocked_at: number }, []>(
        'SELECT work_item_id, step_id, blocked_at FROM step_blockage ORDER BY work_item_id, step_id',
      )
      .all();
  const block = (owner: string, step: string, at: number) =>
    h.sqlite.run('INSERT INTO step_blockage (work_item_id, step_id, blocked_at) VALUES (?, ?, ?)', [
      owner,
      step,
      at,
    ]);
  async function create(name: string, parentId: string | null = null): Promise<string> {
    const created = await batch([{ kind: 'createWorkItem', parentId, afterId: null, name }]);
    expect(created.status).toBe(200);
    const id = (created.body as { results?: { id?: string }[] }).results?.[0]?.id;
    if (id === undefined) throw new Error('move fixture row missing');
    return id;
  }
  async function move(owner: string, parentId: string | null) {
    return batch([{ kind: 'moveWorkItem', workItemId: owner, parentId, afterId: null }]);
  }
  async function arranged() {
    const moving = await create('Moving', strip);
    const destination = await create('Destination');
    block(moving, dev, -10);
    block(destination, dev, -20);
    block(destination, qa, -30);
    expect(
      (
        await batch([
          { kind: 'setProgress', workItemId: moving, stepId: dev, state: 'in_progress' },
          { kind: 'setProgress', workItemId: destination, stepId: dev, state: 'done' },
        ])
      ).status,
    ).toBe(200);
    return { moving, destination };
  }

  it('refuses protected destination points and preserves move facts through lawful undo redo', async () => {
    const { moving, destination } = await arranged();
    const empty = await create('Empty destination');
    const persisted = readRecoveryState(h.sqlite.filename);
    const pair = { id: destination, name: 'Destination', workPackageId: workPackage };
    expect(await move(moving, destination)).toEqual({
      status: 409,
      body: {
        error: 'step_nodes_in_use',
        at: 0,
        kind: 'moveWorkItem',
        count: 2,
        pairs: [
          { ...pair, stepId: dev, facts: ['progress', 'blockage'] },
          { ...pair, stepId: qa, facts: ['blockage'] },
        ],
      },
    });
    expect(readRecoveryState(h.sqlite.filename)).toEqual(persisted);
    const before = facts();
    const states = () =>
      h.sqlite
        .query(
          'SELECT work_item_id,step_id,state,stated_at FROM step_progress ORDER BY work_item_id',
        )
        .all();
    const progress = states();
    expect(await move(moving, empty)).toMatchObject({ status: 200 });
    const after = facts();
    expect(after).toContainEqual({ work_item_id: strip, step_id: dev, blocked_at: -10 });
    expect(after.filter((row) => row.work_item_id !== strip)).toEqual(before);
    expect(states()).toEqual(progress);
    expect((await h.call('ada', 'POST', `/api/work-packages/${workPackage}/undo`)).status).toBe(
      200,
    );
    expect(facts()).toEqual(before);
    expect(states()).toEqual(progress);
    expect((await h.call('ada', 'POST', `/api/work-packages/${workPackage}/redo`)).status).toBe(
      200,
    );
    expect(facts()).toEqual(after);
    expect(states()).toEqual(progress);
  });

  it('hands up each mounted step only when every former leaf has a direct fact', async () => {
    const moving = await create('Branch', strip);
    const first = await create('First', moving);
    const second = await create('Second', moving);
    block(first, dev, -30);
    block(second, dev, -10);
    block(first, qa, 123);
    expect(
      (await batch([{ kind: 'setProgress', workItemId: first, stepId: dev, state: 'done' }]))
        .status,
    ).toBe(200);
    const incoming = facts();
    expect((await move(moving, null)).status).toBe(200);
    expect(
      h.sqlite
        .query('SELECT step_id, blocked_at FROM step_blockage WHERE work_item_id = ?')
        .all(strip),
    ).toEqual([{ step_id: dev, blocked_at: -10 }]);
    expect(h.sqlite.query('SELECT * FROM step_progress WHERE work_item_id = ?').all(strip)).toEqual(
      [],
    );
    expect((await h.call('ada', 'POST', `/api/work-packages/${workPackage}/undo`)).status).toBe(
      200,
    );
    expect(facts()).toEqual(incoming);
    expect((await h.call('ada', 'POST', `/api/work-packages/${workPackage}/redo`)).status).toBe(
      200,
    );
    expect(
      h.sqlite
        .query('SELECT step_id, blocked_at FROM step_blockage WHERE work_item_id = ?')
        .all(strip),
    ).toEqual([{ step_id: dev, blocked_at: -10 }]);
  });

  it('preserves genuine last-child move history when restoring the parent would create a point', async () => {
    await withArchivedReplay(
      (directory, custody) =>
        prepareLegacyReplayDatabase(directory, 'parent-last-child', custody).path,
      async (mounted, actor) => {
        const before = archivedRows(mounted.sqlite.filename);
        expect(await archivedReplay(mounted, actor, 'undo')).toEqual({
          status: 409,
          body: {
            error: 'step_nodes_in_use',
            count: 1,
            pairs: [
              {
                id: 'parent',
                name: 'parent',
                stepId: ARCHIVED_DEV,
                workPackageId: ARCHIVED_PACKAGE,
                facts: ['progress'],
              },
            ],
          },
        });
        expect(archivedRows(mounted.sqlite.filename)).toEqual(before);
      },
    );
  });

  it.each(['state', 'time', 'extra', 'missing'] as const)(
    'refuses genuine parent %s drift during mounted move undo at unchanged revisions',
    async (fault) => {
      await withArchivedReplay(
        (directory, custody) =>
          prepareLegacyReplayDatabase(directory, 'parent-last-child', custody).path,
        async (mounted, actor) => {
          const writes = {
            state:
              "UPDATE step_progress SET state='in_progress' WHERE work_item_id='parent' AND step_id=?",
            time: "UPDATE step_progress SET stated_at=456 WHERE work_item_id='parent' AND step_id=?",
            missing: "DELETE FROM step_progress WHERE work_item_id='parent' AND step_id=?",
            extra:
              "INSERT INTO step_progress(work_item_id,step_id,state,stated_at) VALUES('parent',?,'done',456)",
          };
          expect(
            mounted.sqlite.query(writes[fault]).run(fault === 'extra' ? 'legacy-qa' : ARCHIVED_DEV)
              .changes,
          ).toBe(1);
          const before = archivedRows(mounted.sqlite.filename);
          expect(await archivedReplay(mounted, actor, 'undo')).toEqual({
            status: 409,
            body: {
              error: 'stale_undo',
              detail: 'the destination leaf progress changed since this move.',
            },
          });
          expect(archivedRows(mounted.sqlite.filename)).toEqual(
            before.map((table) =>
              table.name === 'command_journal' ? { ...table, rows: [] } : table,
            ),
          );
        },
      );
    },
  );

  it('excludes unrelated owner revisions from current last-child move replay', async () => {
    const unrelated = await create('Unrelated');
    const moving = await create('Child', strip);
    expect(
      (await batch([{ kind: 'setProgress', workItemId: moving, stepId: dev, state: 'done' }]))
        .status,
    ).toBe(200);
    expect((await move(moving, null)).status).toBe(200);
    const progress = h.sqlite.query('SELECT * FROM step_progress ORDER BY rowid').all();
    for (const direction of ['undo', 'redo'] as const)
      expect(
        (await h.call('ada', 'POST', `/api/work-packages/${workPackage}/${direction}`)).status,
      ).toBe(200);
    h.sqlite.run('UPDATE work_item SET revision = revision + 1 WHERE id = ?', [unrelated]);
    expect((await h.call('ada', 'POST', `/api/work-packages/${workPackage}/undo`)).status).toBe(
      200,
    );
    expect(h.sqlite.query('SELECT * FROM step_progress ORDER BY rowid').all()).toEqual(progress);
  });

  it('refuses genuine last-child replay with leaf progress and an omitted snapshot', async () => {
    await withArchivedReplay(
      (directory, custody) =>
        prepareLegacyReplayDatabase(directory, 'parent-last-child', custody).path,
      async (mounted, actor) => {
        const without = mounted.sqlite.run(
          "UPDATE command_journal SET inverse=json_remove(inverse,'$.steps[0].expectedProgress') WHERE kind='move' AND json_type(inverse,'$.steps[0].expectedProgress')='array'",
        );
        expect(without.changes).toBe(1);
        const before = archivedRows(mounted.sqlite.filename);
        expect(await archivedReplay(mounted, actor, 'undo')).toMatchObject({
          status: 409,
          body: { error: 'stale_undo' },
        });
        expect(archivedRows(mounted.sqlite.filename)).toEqual(
          before.map((table) =>
            table.name === 'command_journal' ? { ...table, rows: [] } : table,
          ),
        );
      },
    );
  });

  it('compares historical progress order before protecting both former-parent facts', async () => {
    await withArchivedReplay(
      (directory, custody) =>
        prepareLegacyReplayDatabase(directory, 'parent-last-child', custody).path,
      async (mounted, actor) => {
        // Inject a second lawful leaf point and its captured row into a copy of the actual inverse.
        // Keep the physical point rows and the prior command's owner revisions observable.
        mounted.sqlite.run(
          "INSERT INTO step_progress(work_item_id,step_id,state,stated_at,created_at,updated_at,created_by) VALUES('parent','legacy-qa','in_progress',-30,1,2,?)",
          [mounted.userId(actor)],
        );
        for (const reverse of [true, false]) {
          const points = [
            { workItemId: 'parent', stepId: ARCHIVED_DEV, state: 'done', statedAt: 123 },
            { workItemId: 'parent', stepId: 'legacy-qa', state: 'in_progress', statedAt: -30 },
          ];
          if (reverse) points.reverse();
          expect(
            mounted.sqlite.run(
              "UPDATE command_journal SET inverse=json_set(inverse,'$.steps[0].expectedProgress',json(?)) WHERE kind='move'",
              [JSON.stringify(points)],
            ).changes,
          ).toBe(1);
          const before = archivedRows(mounted.sqlite.filename);
          expect(await archivedReplay(mounted, actor, 'undo')).toEqual({
            status: 409,
            body: {
              error: 'step_nodes_in_use',
              count: 2,
              pairs: [ARCHIVED_DEV, 'legacy-qa'].map((stepId) => ({
                id: 'parent',
                name: 'parent',
                stepId,
                workPackageId: ARCHIVED_PACKAGE,
                facts: ['progress'],
              })),
            },
          });
          expect(archivedRows(mounted.sqlite.filename)).toEqual(before);
        }
      },
    );
  });

  it.each(['owner', 'step', 'state', 'time', 'duplicate'] as const)(
    'refuses malformed persisted historical move progress (%s)',
    async (fault) => {
      const moving = await create('Child', strip);
      expect((await move(moving, null)).status).toBe(200);
      const historical = { workItemId: strip, stepId: dev, state: 'done', statedAt: 123 };
      const malformed =
        fault === 'owner'
          ? { ...historical, workItemId: moving }
          : fault === 'step'
            ? { ...historical, stepId: 7 }
            : fault === 'state'
              ? { ...historical, state: 'unknown' }
              : fault === 'time'
                ? { ...historical, statedAt: 1.5 }
                : historical;
      h.sqlite.run('UPDATE command_journal SET inverse = ? WHERE kind = ?', [
        JSON.stringify({
          do: 'move',
          workItemId: moving,
          parentId: strip,
          afterId: null,
          expectedProgress: fault === 'duplicate' ? [historical, historical] : [malformed],
        }),
        'move',
      ]);
      const before = snapshot(true);
      expect((await h.call('ada', 'POST', `/api/work-packages/${workPackage}/undo`)).status).toBe(
        500,
      );
      expect(snapshot(true)).toEqual(before);
    },
  );

  it('refuses a historical move snapshot naming a step outside the work package', async () => {
    const moving = await create('Child', strip);
    expect((await move(moving, null)).status).toBe(200);
    h.sqlite.run('UPDATE command_journal SET inverse = ? WHERE kind = ?', [
      JSON.stringify({
        do: 'move',
        workItemId: moving,
        parentId: strip,
        afterId: null,
        expectedProgress: [
          { workItemId: strip, stepId: 'foreign-step', state: 'done', statedAt: 123 },
        ],
      }),
      'move',
    ]);
    const before = snapshot(true);
    expect((await h.call('ada', 'POST', `/api/work-packages/${workPackage}/undo`)).status).toBe(
      404,
    );
    expect(snapshot(true)).toEqual(before);
  });

  it('rebases neighboring parent edits across a lawful last-child move', async () => {
    const moving = await create('Child', strip);
    expect(
      (await batch([{ kind: 'setProgress', workItemId: moving, stepId: dev, state: 'done' }]))
        .status,
    ).toBe(200);
    block(moving, dev, 234);
    expect(
      (await batch([{ kind: 'patchWorkItem', workItemId: strip, patch: { name: 'Renamed' } }]))
        .status,
    ).toBe(200);
    const progress = h.sqlite.query('SELECT * FROM step_progress').all();
    expect((await move(moving, null)).status).toBe(200);
    for (const direction of ['undo', 'undo', 'redo', 'redo', 'undo'] as const) {
      expect(
        (await h.call('ada', 'POST', `/api/work-packages/${workPackage}/${direction}`)).status,
      ).toBe(200);
      expect(h.sqlite.query('SELECT * FROM step_progress').all()).toEqual(progress);
    }
  });

  it('refuses a guarded historical move snapshot without a destination', async () => {
    const moving = await create('Child', strip);
    expect((await move(moving, null)).status).toBe(200);
    h.sqlite.run('UPDATE command_journal SET inverse = ? WHERE kind = ?', [
      JSON.stringify({
        do: 'move',
        workItemId: moving,
        parentId: null,
        afterId: null,
        expectedProgress: [],
      }),
      'move',
    ]);
    const before = snapshot(true);
    expect((await h.call('ada', 'POST', `/api/work-packages/${workPackage}/undo`)).status).toBe(
      500,
    );
    expect(snapshot(true)).toEqual(before);
  });

  it('tracks the current former-parent revision after redo before the second undo', async () => {
    const moving = await create('Child', strip);
    expect((await move(moving, null)).status).toBe(200);
    expect((await h.call('ada', 'POST', `/api/work-packages/${workPackage}/undo`)).status).toBe(
      200,
    );
    expect((await h.call('ada', 'POST', `/api/work-packages/${workPackage}/redo`)).status).toBe(
      200,
    );
    h.sqlite.run('UPDATE work_item SET revision = revision + 1 WHERE id = ?', [strip]);
    const before = snapshot();
    expect((await h.call('ada', 'POST', `/api/work-packages/${workPackage}/undo`)).status).toBe(
      409,
    );
    expect(snapshot()).toEqual(before);
  });

  it.each(['undo', 'redo'] as const)(
    'refuses residual leaf progress atomically on move %s despite unchanged revisions',
    async (direction) => {
      const moving = await create('Moving', strip);
      const destination = await create('Destination');
      block(moving, dev, 123);
      expect((await move(moving, destination)).status).toBe(200);
      if (direction === 'redo')
        expect((await h.call('ada', 'POST', `/api/work-packages/${workPackage}/undo`)).status).toBe(
          200,
        );
      const owner = direction === 'undo' ? strip : destination;
      h.sqlite.run(
        'INSERT INTO step_progress (work_item_id, step_id, state, stated_at) VALUES (?, ?, ?, ?)',
        [owner, qa, 'done', 456],
      );
      const before = snapshot();
      expect(
        (await h.call('ada', 'POST', `/api/work-packages/${workPackage}/${direction}`)).status,
      ).toBe(409);
      expect(snapshot()).toEqual(before);
    },
  );

  it.each(['undo', 'redo'] as const)(
    'refuses other-step residual leaf blockage atomically on move %s despite unchanged revisions',
    async (direction) => {
      const moving = await create('Moving', strip);
      const destination = await create('Destination');
      block(moving, dev, 123);
      expect((await move(moving, destination)).status).toBe(200);
      if (direction === 'redo')
        expect((await h.call('ada', 'POST', `/api/work-packages/${workPackage}/undo`)).status).toBe(
          200,
        );
      block(direction === 'undo' ? strip : destination, qa, 456);
      const before = snapshot();
      expect(
        (await h.call('ada', 'POST', `/api/work-packages/${workPackage}/${direction}`)).status,
      ).toBe(409);
      expect(snapshot()).toEqual(before);
    },
  );

  it('refuses changed handed blockage atomically on current move undo', async () => {
    const moving = await create('Moving', strip);
    const destination = await create('Destination');
    block(moving, dev, -10);
    expect((await move(moving, destination)).status).toBe(200);
    const changed = h.sqlite.run(
      'UPDATE step_blockage SET blocked_at = 456 WHERE work_item_id = ? AND step_id = ?',
      [strip, dev],
    );
    expect(changed.changes).toBe(1);
    const before = snapshot();
    expect((await h.call('ada', 'POST', `/api/work-packages/${workPackage}/undo`)).status).toBe(
      409,
    );
    expect(snapshot()).toEqual(before);
  });

  it.each(['state', 'time', 'missing', 'blockage'] as const)(
    'refuses changed archived destination %s before mounted redo clears it',
    async (fault) => {
      await withArchivedReplay(
        (directory, custody) =>
          prepareLegacyMoveDatabase(directory, 'restore-progress-blockage', custody).path,
        async (mounted, actor) => {
          expect((await archivedReplay(mounted, actor, 'undo')).status).toBe(200);
          const statements = {
            state:
              "UPDATE step_progress SET state='in_progress' WHERE work_item_id='destination' AND step_id=?",
            time: "UPDATE step_progress SET stated_at=456 WHERE work_item_id='destination' AND step_id=?",
            missing: "DELETE FROM step_progress WHERE work_item_id='destination' AND step_id=?",
            blockage:
              "UPDATE step_blockage SET blocked_at=456 WHERE work_item_id='destination' AND step_id=?",
          };
          expect(mounted.sqlite.query(statements[fault]).run(ARCHIVED_DEV).changes).toBe(1);
          const before = archivedRows(mounted.sqlite.filename);
          expect(await archivedReplay(mounted, actor, 'redo')).toMatchObject({
            status: 409,
            body: {
              error: 'stale_undo',
              detail:
                fault === 'blockage'
                  ? 'that step blockage changed since this command.'
                  : 'progress on a guarded work item changed since this command.',
            },
          });
          expect(archivedRows(mounted.sqlite.filename)).toEqual(
            before.map((table) =>
              table.name === 'command_journal' ? { ...table, rows: [] } : table,
            ),
          );
        },
      );
    },
  );

  function replaceMoveProgress(moveProgress: unknown): void {
    const row = h.sqlite
      .query<{ id: string; preconditions: string }, []>(
        "SELECT id, preconditions FROM command_journal WHERE kind = 'move' ORDER BY seq DESC LIMIT 1",
      )
      .get();
    if (row === null) throw new Error('move history missing');
    const preconditions = JSON.parse(row.preconditions) as Record<string, unknown>;
    h.sqlite.run('UPDATE command_journal SET preconditions = ? WHERE id = ?', [
      JSON.stringify({ ...preconditions, moveProgress }),
      row.id,
    ]);
  }

  it.each(['map', 'owner', 'duplicate'] as const)(
    'refuses malformed persisted destination progress preconditions (%s)',
    async (fault) => {
      const moving = await create('Moving', strip);
      const destination = await create('Destination');
      expect((await move(moving, destination)).status).toBe(200);
      const fact = { workItemId: destination, stepId: dev, state: 'done', statedAt: 123 };
      replaceMoveProgress(
        fault === 'map'
          ? null
          : { [destination]: fault === 'owner' ? [{ ...fact, workItemId: moving }] : [fact, fact] },
      );
      const before = snapshot(true);
      expect((await h.call('ada', 'POST', `/api/work-packages/${workPackage}/undo`)).status).toBe(
        500,
      );
      expect(snapshot(true)).toEqual(before);
    },
  );

  it('scopes destination progress metadata step references before replay', async () => {
    const moving = await create('Moving', strip);
    const destination = await create('Destination');
    expect((await move(moving, destination)).status).toBe(200);
    replaceMoveProgress({
      [destination]: [
        { workItemId: destination, stepId: 'foreign-step', state: 'done', statedAt: 123 },
      ],
    });
    const before = snapshot(true);
    expect((await h.call('ada', 'POST', `/api/work-packages/${workPackage}/undo`)).status).toBe(
      404,
    );
    expect(snapshot(true)).toEqual(before);
  });

  it('keeps a stale move revision through neighboring leaf progress undo and redo', async () => {
    const moving = await create('Incoming');
    const destination = await create('Empty destination');
    expect(
      (await batch([{ kind: 'setProgress', workItemId: moving, stepId: dev, state: 'done' }]))
        .status,
    ).toBe(200);
    expect((await move(moving, destination)).status).toBe(200);
    expect((await h.call('ada', 'POST', `/api/work-packages/${workPackage}/undo`)).status).toBe(
      200,
    );
    const path = `$.expected."${moving}"`;
    const injected = h.sqlite.run(
      "UPDATE command_journal SET preconditions = json_set(preconditions, ?, json_extract(preconditions, ?) - 1) WHERE kind='move' AND json_type(preconditions, ?)='integer'",
      [path, path, path],
    );
    expect(injected.changes).toBe(1);
    const readExpectedRevision = () => {
      const revision = h.sqlite
        .query<{ revision: number | null }, [string]>(
          "SELECT json_extract(preconditions, ?) AS revision FROM command_journal WHERE kind='move'",
        )
        .get(path)?.revision;
      if (typeof revision !== 'number' || !Number.isSafeInteger(revision))
        throw new Error('move replay fixture has no expected revision');
      return revision;
    };
    const expected = readExpectedRevision();
    expect((await h.call('ada', 'POST', `/api/work-packages/${workPackage}/undo`)).status).toBe(
      200,
    );
    expect((await h.call('ada', 'POST', `/api/work-packages/${workPackage}/redo`)).status).toBe(
      200,
    );
    expect(readExpectedRevision()).toBe(expected);
    const before = snapshot();
    expect((await h.call('ada', 'POST', `/api/work-packages/${workPackage}/redo`)).status).toBe(
      409,
    );
    expect(snapshot()).toEqual(before);
  });

  it('guards destination progress before a collected move replay batch', async () => {
    const moving = await create('Moving', strip);
    const destination = await create('Destination');
    block(moving, dev, -10);
    expect(
      (
        await batch([
          { kind: 'moveWorkItem', workItemId: moving, parentId: destination, afterId: null },
          {
            kind: 'patchWorkItem',
            workItemId: destination,
            patch: { name: 'Renamed destination' },
          },
        ])
      ).status,
    ).toBe(200);
    expect((await h.call('ada', 'POST', `/api/work-packages/${workPackage}/undo`)).status).toBe(
      200,
    );
    h.sqlite.run(
      "INSERT INTO step_progress (work_item_id, step_id, state, stated_at) VALUES (?, ?, 'in_progress', 456)",
      [destination, dev],
    );
    const before = snapshot();
    expect((await h.call('ada', 'POST', `/api/work-packages/${workPackage}/redo`)).status).toBe(
      409,
    );
    expect(snapshot()).toEqual(before);
  });

  it('scopes empty destination progress metadata owners before replay', async () => {
    const moving = await create('Moving', strip);
    const destination = await create('Destination');
    expect((await move(moving, destination)).status).toBe(200);
    const foreignWorkPackage = await h.call('ada', 'POST', '/api/work-packages', {
      name: 'Other plan',
      projectId,
    });
    expect(foreignWorkPackage.status).toBe(200);
    const foreignId = (foreignWorkPackage.body as { workPackage: { id: string } }).workPackage.id;
    const created = await h.call('ada', 'POST', `/api/work-packages/${foreignId}/commands`, {
      commands: [
        { kind: 'createWorkItem', parentId: null, afterId: null, name: 'Other destination' },
      ],
    });
    expect(created.status).toBe(200);
    const owner = (created.body as { results: { id: string }[] }).results.at(0)?.id;
    if (owner === undefined) throw new Error('foreign metadata fixture missing');
    replaceMoveProgress({ [owner]: [] });
    const before = snapshot(true);
    expect((await h.call('ada', 'POST', `/api/work-packages/${workPackage}/undo`)).status).toBe(
      404,
    );
    expect(snapshot(true)).toEqual(before);
  });

  it('rolls back historical destination progress clear when a later blockage replacement refuses', async () => {
    await withArchivedReplay(
      (directory, custody) =>
        prepareLegacyMoveDatabase(directory, 'restore-progress-blockage', custody).path,
      async (mounted, actor) => {
        expect((await archivedReplay(mounted, actor, 'undo')).status).toBe(200);
        expect(
          mounted.sqlite.run(
            "UPDATE step_blockage SET blocked_at=456 WHERE work_item_id='destination' AND step_id=?",
            [ARCHIVED_DEV],
          ).changes,
        ).toBe(1);
        const before = archivedRows(mounted.sqlite.filename);
        mounted.sqlite.run(
          "CREATE TRIGGER replay_progress_clear_witness BEFORE DELETE ON step_progress WHEN OLD.work_item_id='destination' BEGIN SELECT RAISE(ABORT,'earlier historical progress clear reached'); END",
        );
        try {
          expect((await archivedReplay(mounted, actor, 'redo')).status).toBe(500);
          expect(archivedRows(mounted.sqlite.filename)).toEqual(before);
        } finally {
          mounted.sqlite.run('DROP TRIGGER replay_progress_clear_witness');
        }
        expect(await archivedReplay(mounted, actor, 'redo')).toMatchObject({
          status: 409,
          body: { error: 'stale_undo', detail: 'that step blockage changed since this command.' },
        });
        expect(archivedRows(mounted.sqlite.filename)).toEqual(
          before.map((table) =>
            table.name === 'command_journal' ? { ...table, rows: [] } : table,
          ),
        );
      },
    );
  });

  /** The pre-catalogue proof caught a committed destination clear (2026-10-14). This legal move reaches the current parent write before the injected abort. */
  it('rolls back a lawful move when the SQLite parent_id write fails', async () => {
    const { moving } = await arranged();
    const destination = await create('Empty destination');
    const before = snapshot(true);
    h.sqlite.run(
      "CREATE TRIGGER refuse_move AFTER UPDATE OF parent_id ON work_item WHEN NEW.parent_id IS NOT NULL AND NOT EXISTS (SELECT 1 FROM step_blockage WHERE work_item_id = NEW.parent_id) AND NOT EXISTS (SELECT 1 FROM step_progress WHERE work_item_id = NEW.parent_id) BEGIN SELECT RAISE(ABORT, 'injected move failure'); END",
    );
    expect((await move(moving, destination)).status).toBe(500);
    h.sqlite.run('DROP TRIGGER refuse_move');
    expect(snapshot(true)).toEqual(before);
  });
});

describe('deletion blockage preservation', () => {
  async function create(name: string, parentId: string | null): Promise<string> {
    const answer = await batch([{ kind: 'createWorkItem', parentId, afterId: null, name }]);
    if (answer.status !== 200) throw new Error(`create refused: ${JSON.stringify(answer)}`);
    const owner = (answer.body as { results: { id: string }[] }).results.at(0)?.id;
    if (owner === undefined) throw new Error('missing created owner');
    return owner;
  }
  function block(owner: string, step: string, at: number): void {
    h.sqlite.run('INSERT INTO step_blockage (work_item_id, step_id, blocked_at) VALUES (?, ?, ?)', [
      owner,
      step,
      at,
    ]);
  }
  const facts = () =>
    h.sqlite
      .query<{ work_item_id: string; step_id: string; blocked_at: number }, []>(
        'SELECT work_item_id, step_id, blocked_at FROM step_blockage ORDER BY work_item_id, step_id',
      )
      .all();
  const states = () =>
    h.sqlite
      .query(
        'SELECT work_item_id, step_id, state, stated_at FROM step_progress ORDER BY work_item_id, step_id',
      )
      .all();
  const snapshot = () => ({
    facts: facts(),
    states: states(),
    rows: h.sqlite.query('SELECT * FROM work_item ORDER BY id').all(),
    events: h.sqlite.query('SELECT * FROM event_log ORDER BY seq').all(),
    journal: h.sqlite.query('SELECT * FROM command_journal ORDER BY seq').all(),
  });
  const remove = (owner: string, strategy: 'cascade' | 'promote' | null = null) =>
    batch([
      { kind: 'deleteWorkItem', workItemId: owner, ...(strategy === null ? {} : { strategy }) },
    ]);
  const undo = () => h.call('ada', 'POST', `/api/work-packages/${workPackage}/undo`);
  const redo = () => h.call('ada', 'POST', `/api/work-packages/${workPackage}/redo`);

  it('preserves root leaf exact done blockage and time through mounted delete undo redo', async () => {
    expect(
      (await batch([{ kind: 'setProgress', workItemId: strip, stepId: dev, state: 'done' }]))
        .status,
    ).toBe(200);
    block(strip, dev, -30);
    const before = { facts: facts(), states: states() };
    expect((await remove(strip)).status).toBe(200);
    expect(facts()).toEqual([]);
    expect((await undo()).status).toBe(200);
    expect({ facts: facts(), states: states() }).toEqual(before);
    expect((await redo()).status).toBe(200);
    expect(facts()).toEqual([]);
  });

  it('folds deletion progress while handing up only unanimous direct blockage including negative times', async () => {
    const branch = await create('Branch', strip);
    const first = await create('First', branch);
    const second = await create('Second', branch);
    block(first, dev, -30);
    block(second, dev, -10);
    block(first, qa, 123);
    expect(
      (
        await batch([
          { kind: 'setProgress', workItemId: first, stepId: dev, state: 'done' },
          { kind: 'setProgress', workItemId: second, stepId: dev, state: 'done' },
        ])
      ).status,
    ).toBe(200);
    const before = { facts: facts(), states: states() };
    expect((await remove(branch, 'cascade')).status).toBe(200);
    expect(facts()).toEqual([{ work_item_id: strip, step_id: dev, blocked_at: -10 }]);
    expect(states()).toMatchObject([{ work_item_id: strip, step_id: dev, state: 'done' }]);
    expect((await undo()).status).toBe(200);
    expect({ facts: facts(), states: states() }).toEqual(before);
    expect((await redo()).status).toBe(200);
    expect(facts()).toEqual([{ work_item_id: strip, step_id: dev, blocked_at: -10 }]);
  });

  it.each(['state', 'time', 'extra', 'missing'] as const)(
    'refuses parent progress %s before undo removal with unchanged revisions',
    async (fault) => {
      const leaf = await create('Child', strip);
      block(leaf, dev, 10);
      expect(
        (await batch([{ kind: 'setProgress', workItemId: leaf, stepId: dev, state: 'done' }]))
          .status,
      ).toBe(200);
      expect((await remove(leaf)).status).toBe(200);
      if (fault === 'state')
        h.sqlite.run("UPDATE step_progress SET state = 'in_progress' WHERE work_item_id = ?", [
          strip,
        ]);
      if (fault === 'time')
        h.sqlite.run('UPDATE step_progress SET stated_at = -44 WHERE work_item_id = ?', [strip]);
      if (fault === 'extra')
        h.sqlite.run(
          "INSERT INTO step_progress (work_item_id, step_id, state, stated_at) VALUES (?, ?, 'done', 44)",
          [strip, qa],
        );
      if (fault === 'missing')
        h.sqlite.run('DELETE FROM step_progress WHERE work_item_id = ?', [strip]);
      const before = snapshot();
      expect((await undo()).status).toBe(409);
      const after = snapshot();
      expect({ ...after, journal: [] }).toEqual({ ...before, journal: [] });
      expect(after.journal).toHaveLength(before.journal.length - 1);
    },
  );

  it.each(['changed', 'missing', 'extra'] as const)(
    'refuses subtree blockage %s on redo without losing facts',
    async (fault) => {
      block(strip, dev, 10);
      expect((await remove(strip)).status).toBe(200);
      expect((await undo()).status).toBe(200);
      if (fault === 'changed')
        h.sqlite.run('UPDATE step_blockage SET blocked_at = 20 WHERE work_item_id = ?', [strip]);
      if (fault === 'missing')
        h.sqlite.run('DELETE FROM step_blockage WHERE work_item_id = ?', [strip]);
      if (fault === 'extra') block(strip, qa, 30);
      const before = snapshot();
      expect((await redo()).status).toBe(409);
      expect({ ...snapshot(), journal: [] }).toEqual({ ...before, journal: [] });
    },
  );

  it('refuses unrecorded parent blockage before undo changes a leaf into a parent', async () => {
    const leaf = await create('Child', strip);
    block(leaf, dev, 10);
    expect((await remove(leaf)).status).toBe(200);
    block(strip, qa, 20);
    const before = snapshot();
    expect((await undo()).status).toBe(409);
    expect({ ...snapshot(), journal: [] }).toEqual({ ...before, journal: [] });
  });

  it('refuses a genuine deletion inverse that would restore parent progress', async () => {
    await withArchivedReplay(
      (directory, custody) => prepareLegacyDeleteDatabase(directory, 'parent-progress', custody),
      async (mounted, actor) => {
        const before = archivedRows(mounted.sqlite.filename);
        expect(await archivedReplay(mounted, actor, 'undo')).toMatchObject({
          status: 409,
          body: {
            error: 'stale_undo',
            detail:
              'that deletion recorded progress on a parent, which cannot be restored as a current step node.',
          },
        });
        expect(archivedRows(mounted.sqlite.filename)).toEqual(
          before.map((table) =>
            table.name === 'command_journal' ? { ...table, rows: [] } : table,
          ),
        );
      },
    );
  });

  it('preserves child blockage while deleting and undoing its parent by promotion', async () => {
    const child = await create('Child', strip);
    block(child, dev, 10);
    const before = facts();
    expect((await remove(strip, 'promote')).status).toBe(200);
    expect(facts()).toEqual(before);
    expect((await undo()).status).toBe(200);
    expect(facts()).toEqual(before);
    expect((await redo()).status).toBe(200);
    expect(facts()).toEqual(before);
  });

  it('rolls back a mixed delete batch after a later refusal', async () => {
    block(strip, dev, 10);
    const before = snapshot();
    expect(
      (
        await batch([
          { kind: 'deleteWorkItem', workItemId: strip },
          { kind: 'patchWorkItem', workItemId: 'missing', patch: { name: 'Lost' } },
        ])
      ).status,
    ).toBe(404);
    expect(snapshot()).toEqual(before);
  });

  it('rolls back all restore writes after a blockage insertion fails midway', async () => {
    block(strip, dev, 10);
    block(strip, qa, 20);
    expect((await remove(strip)).status).toBe(200);
    const before = snapshot();
    h.sqlite.run(
      `CREATE TRIGGER fail_blockage BEFORE INSERT ON step_blockage WHEN NEW.step_id = '${qa}' BEGIN SELECT RAISE(ABORT, 'injected blockage failure'); END`,
    );
    expect((await undo()).status).toBe(500);
    expect(snapshot()).toEqual(before);
  });
  it('rebases parent rename and progress through deletion flip and neighboring replay', async () => {
    const leaf = await create('Child', strip);
    block(leaf, dev, 10);
    expect(
      (
        await batch([
          { kind: 'patchWorkItem', workItemId: strip, patch: { name: 'Before deletion' } },
        ])
      ).status,
    ).toBe(200);
    expect((await remove(leaf)).status).toBe(200);
    for (const direction of ['undo', 'undo', 'redo', 'redo', 'undo'] as const) {
      expect(
        (await h.call('ada', 'POST', `/api/work-packages/${workPackage}/${direction}`)).status,
      ).toBe(200);
    }
    expect(facts()).toEqual([{ work_item_id: leaf, step_id: dev, blocked_at: 10 }]);
  });

  it('preserves a collected mounted deletion and parent patch as one undo unit', async () => {
    const leaf = await create('Child', strip);
    block(leaf, dev, 10);
    const before = facts();
    expect(
      (
        await batch([
          { kind: 'deleteWorkItem', workItemId: leaf },
          { kind: 'patchWorkItem', workItemId: strip, patch: { name: 'After deletion' } },
        ])
      ).status,
    ).toBe(200);
    expect((await undo()).status).toBe(200);
    expect(facts()).toEqual(before);
    expect((await redo()).status).toBe(200);
    expect(facts()).toEqual([{ work_item_id: strip, step_id: dev, blocked_at: 10 }]);
  });

  it('refuses deletion replay whose complete parent progress snapshot was removed', async () => {
    const leaf = await create('Child', strip);
    expect((await remove(leaf)).status).toBe(200);
    h.sqlite.run(
      "UPDATE command_journal SET preconditions = json_remove(preconditions, '$.moveProgress') WHERE kind = 'delete'",
    );
    const before = snapshot();
    expect((await undo()).status).toBe(500);
    expect(snapshot()).toEqual(before);
  });
  it.each(['null', 'owner', 'time', 'duplicate', 'parent', 'progress'] as const)(
    'refuses malformed persisted deletion metadata %s without writes',
    async (fault) => {
      block(strip, dev, 10);
      expect((await remove(strip)).status).toBe(200);
      const journal = h.sqlite
        .query<{ id: string; inverse: string }, []>(
          "SELECT id, inverse FROM command_journal WHERE kind = 'delete' ORDER BY seq DESC LIMIT 1",
        )
        .get();
      if (journal === null) throw new Error('missing deletion journal');
      const inverse = JSON.parse(journal.inverse) as {
        deletionState: {
          blockages: { workItemId: string; stepId: string; blockedAt: number }[];
          parentId: string | null;
          restoredParentProgress: unknown;
        } | null;
      };
      const metadata = inverse.deletionState;
      if (metadata === null) throw new Error('missing deletion state');
      const first = metadata.blockages.at(0);
      if (first === undefined) throw new Error('missing recorded blockage');
      if (fault === 'null') inverse.deletionState = null;
      if (fault === 'owner') first.workItemId = 'stray';
      if (fault === 'time') first.blockedAt = 1.5;
      if (fault === 'duplicate') metadata.blockages.push({ ...first });
      if (fault === 'parent') metadata.parentId = '';
      if (fault === 'progress') metadata.restoredParentProgress = null;
      h.sqlite.run('UPDATE command_journal SET inverse = ? WHERE id = ?', [
        JSON.stringify(inverse),
        journal.id,
      ]);
      const before = snapshot();
      const inserting = spyOn(SubtreeRepository.prototype, 'insertSubtree');
      try {
        expect((await undo()).status).toBe(500);
        expect(inserting).not.toHaveBeenCalled();
        expect(snapshot()).toEqual(before);
      } finally {
        inserting.mockRestore();
      }
    },
  );

  it('refuses deletion metadata that names a different removal parent', async () => {
    const other = await create('Other', null);
    expect((await remove(strip)).status).toBe(200);
    expect((await undo()).status).toBe(200);
    const journal = h.sqlite
      .query<{ id: string; payload: string; preconditions: string }, []>(
        "SELECT id, payload, preconditions FROM command_journal WHERE kind = 'delete' ORDER BY seq DESC LIMIT 1",
      )
      .get();
    if (journal === null) throw new Error('missing delete entry');
    const payload = JSON.parse(journal.payload) as {
      forward: { deletionState: { parentId: string | null } };
    };
    const preconditions = JSON.parse(journal.preconditions) as Record<string, unknown>;
    payload.forward.deletionState.parentId = other;
    h.sqlite.run('UPDATE command_journal SET payload = ?, preconditions = ? WHERE id = ?', [
      JSON.stringify(payload),
      JSON.stringify({ ...preconditions, moveProgress: { [other]: [] } }),
      journal.id,
    ]);
    const before = snapshot();
    expect((await redo()).status).toBe(500);
    expect(snapshot()).toEqual(before);
  });
  it('keeps an empty deletion parent revision tracked after flip', async () => {
    const leaf = await create('Child', strip);
    expect((await remove(leaf)).status).toBe(200);
    expect((await undo()).status).toBe(200);
    h.sqlite.run("UPDATE work_item SET name = 'Peer edit', revision = revision + 1 WHERE id = ?", [
      strip,
    ]);
    const before = snapshot();
    expect((await redo()).status).toBe(409);
    expect({ ...snapshot(), journal: [] }).toEqual({ ...before, journal: [] });
  });

  it('rebases deletion parent timestamps only through neighboring progress writes', async () => {
    const leaf = await create('Child', strip);
    expect(
      (await batch([{ kind: 'setProgress', workItemId: leaf, stepId: dev, state: 'done' }])).status,
    ).toBe(200);
    expect((await remove(leaf)).status).toBe(200);
    expect(
      (await batch([{ kind: 'setProgress', workItemId: strip, stepId: dev, state: 'in_progress' }]))
        .status,
    ).toBe(200);
    for (const direction of ['undo', 'undo', 'redo', 'redo'] as const)
      expect(
        (await h.call('ada', 'POST', `/api/work-packages/${workPackage}/${direction}`)).status,
      ).toBe(200);
    expect(states()).toMatchObject([{ work_item_id: strip, step_id: dev, state: 'in_progress' }]);
  });
});

describe('work-package-step blockage deletion', () => {
  const block = () =>
    h.sqlite.run('INSERT INTO step_blockage (work_item_id, step_id, blocked_at) VALUES (?, ?, ?)', [
      strip,
      dev,
      -52,
    ]);
  const bindingPath = () => {
    const binding = h.sqlite
      .query<{ id: string }, [string, string]>(
        "SELECT id FROM step_binding WHERE scope_kind = 'project' AND scope_id = ? AND step_id = ?",
      )
      .get(projectId, dev);
    if (binding === null) throw new Error('project Dev binding missing');
    return '/api/organization/step-bindings/' + binding.id;
  };

  async function unbindWithoutJournal() {
    // A current unbind requires that no live point still reaches the binding.
    // The external write leaves the replay stack so the recorded point can be tested.
    await h.publicWrites().uow.run(async ({ stores }) => {
      const stamp = { at: 200, by: h.userId('ada') };
      const live = (await stores.blockages.listByWorkPackage(workPackage)).filter(
        ({ stepId }) => stepId === dev,
      );
      for (const point of live) await stores.blockages.remove(point.workItemId, dev, stamp);
      return { commit: true, value: undefined };
    });
    const path = bindingPath();
    expect(await h.call('ada', 'DELETE', path, { dryRun: false })).toEqual({
      status: 204,
      body: null,
    });
    expect(
      h.sqlite
        .query('SELECT step_id FROM work_package_step WHERE work_package_id=? AND step_id=?')
        .all(workPackage, dev),
    ).toEqual([{ step_id: dev }]);
  }

  it.each(['unknown', 'done'])(
    'previews and refuses unbinding direct blockage beneath %s progress',
    async (state) => {
      block();
      if (state === 'done')
        expect(
          (await batch([{ kind: 'setProgress', workItemId: strip, stepId: dev, state }])).status,
        ).toBe(200);
      const path = bindingPath();
      const before = readRecoveryState(h.sqlite.filename);
      const pairs = [
        {
          id: strip,
          name: 'Strip',
          stepId: dev,
          workPackageId: workPackage,
          facts: state === 'done' ? ['progress', 'blockage'] : ['blockage'],
        },
      ];
      expect(await h.call('ada', 'DELETE', path, { dryRun: true })).toEqual({
        status: 200,
        body: { wouldRefuse: 'step_nodes_in_use', count: 1, pairs },
      });
      expect(readRecoveryState(h.sqlite.filename)).toEqual(before);
      expect(await h.call('ada', 'DELETE', path, { dryRun: false })).toEqual({
        status: 409,
        body: { error: 'step_nodes_in_use', count: 1, pairs },
      });
      expect(readRecoveryState(h.sqlite.filename)).toEqual(before);
      expect((await batch([{ kind: 'deleteWorkItem', workItemId: strip }])).status).toBe(200);
      expect(h.sqlite.query('SELECT * FROM step_blockage').all()).toEqual([]);
      const values = () =>
        h.sqlite
          .query('SELECT * FROM work_package_step WHERE work_package_id = ? AND step_id = ?')
          .all(workPackage, dev);
      const retained = values();
      expect(retained).toHaveLength(1);
      expect(await h.call('ada', 'DELETE', path, { dryRun: false })).toEqual({
        status: 204,
        body: null,
      });
      expect(values()).toEqual(retained);
      expect(h.sqlite.query('SELECT id FROM step_definition WHERE id = ?').all(dev)).toEqual([
        { id: dev },
      ]);
      expect(
        h.sqlite
          .query("SELECT step_id FROM step_binding WHERE scope_kind='project' AND scope_id=?")
          .all(projectId),
      ).toEqual([{ step_id: qa }]);
    },
  );

  it('rolls back the mounted unbind when its project revision write fails', async () => {
    const path = bindingPath();
    h.sqlite.run(
      "CREATE TRIGGER refuse_project_bump AFTER UPDATE OF revision ON project BEGIN SELECT RAISE(ABORT, 'injected project bump failure'); END",
    );
    try {
      const before = readRecoveryState(h.sqlite.filename);
      expect((await h.call('ada', 'DELETE', path, { dryRun: false })).status).toBe(500);
      expect(readRecoveryState(h.sqlite.filename)).toEqual(before);
    } finally {
      h.sqlite.run('DROP TRIGGER refuse_project_bump');
    }
    expect(await h.call('ada', 'DELETE', path, { dryRun: false })).toEqual({
      status: 204,
      body: null,
    });
  });

  it.each(['undo', 'redo'] as const)(
    'refuses deletion %s history after safe unbinding of its recorded step',
    async (direction) => {
      block();
      expect((await batch([{ kind: 'deleteWorkItem', workItemId: strip }])).status).toBe(200);
      if (direction === 'redo')
        expect((await h.call('ada', 'POST', `/api/work-packages/${workPackage}/undo`)).status).toBe(
          200,
        );
      await unbindWithoutJournal();
      h.sqlite.run(
        "UPDATE command_journal SET preconditions = json_set(preconditions, '$.expected', json('{}'))",
      );
      const before = readRecoveryState(h.sqlite.filename);
      expect(
        (await h.call('ada', 'POST', `/api/work-packages/${workPackage}/${direction}`)).status,
      ).toBe(404);
      expect(readRecoveryState(h.sqlite.filename)).toEqual(before);
    },
  );

  it.each(['undo', 'redo'] as const)(
    'refuses first-child %s after safe unbinding of its recorded step',
    async (direction) => {
      block();
      const created = await batch([
        { kind: 'createWorkItem', parentId: strip, afterId: null, name: 'Child' },
      ]);
      expect(created.status).toBe(200);
      if (direction === 'redo')
        expect((await h.call('ada', 'POST', `/api/work-packages/${workPackage}/undo`)).status).toBe(
          200,
        );
      await unbindWithoutJournal();
      // Remove revision evidence so step reference validation must itself refuse replay.
      h.sqlite.run(
        "UPDATE command_journal SET preconditions = json_set(preconditions, '$.expected', json('{}'))",
      );
      const before = readRecoveryState(h.sqlite.filename);
      expect(
        (await h.call('ada', 'POST', `/api/work-packages/${workPackage}/${direction}`)).status,
      ).toBe(404);
      expect(readRecoveryState(h.sqlite.filename)).toEqual(before);
    },
  );
});

function admissionSnapshot() {
  return Object.fromEntries(
    ['work_item', 'step_blockage', 'command_journal', 'plan_event', 'work_package'].map((table) => [
      table,
      h.sqlite.query(`SELECT * FROM ${table} ORDER BY rowid`).all(),
    ]),
  );
}

it('refuses mounted deletion with retained facts atomically while writer admission is disabled', async () => {
  h.sqlite.run('INSERT INTO step_blockage (work_item_id,step_id,blocked_at) VALUES (?,?,?)', [
    strip,
    dev,
    17,
  ]);
  h.sqlite.run("UPDATE step_blockage_activation SET state='DISABLED'");
  const before = admissionSnapshot();
  const refused = await batch([
    { kind: 'patchWorkItem', workItemId: strip, patch: { name: 'changed' } },
    { kind: 'deleteWorkItem', workItemId: strip },
  ]);
  expect(refused.status).toBe(409);
  expect(refused.body).toEqual({ error: 'step_blockage_inactive' });
  expect(admissionSnapshot()).toEqual(before);
});

it('refuses mounted undo and redo of empty nested structural snapshots without cursor or revision changes', async () => {
  const deleted = await batch([{ kind: 'deleteWorkItem', workItemId: strip }]);
  expect(deleted.status).toBe(200);
  h.sqlite.run("UPDATE step_blockage_activation SET state='DISABLED'");
  const deletedState = admissionSnapshot();
  const refusedUndo = await h.call('ada', 'POST', `/api/work-packages/${workPackage}/undo`);
  expect(refusedUndo.status).toBe(409);
  expect(refusedUndo.body).toEqual({ error: 'step_blockage_inactive' });
  expect(admissionSnapshot()).toEqual(deletedState);
  activateTestStepBlockages(h.sqlite.filename);
  const undone = await h.call('ada', 'POST', `/api/work-packages/${workPackage}/undo`);
  expect(undone.status).toBe(200);
  h.sqlite.run("UPDATE step_blockage_activation SET state='DISABLED'");
  const restoredState = admissionSnapshot();
  const refusedRedo = await h.call('ada', 'POST', `/api/work-packages/${workPackage}/redo`);
  expect(refusedRedo.status).toBe(409);
  expect(refusedRedo.body).toEqual({ error: 'step_blockage_inactive' });
  expect(admissionSnapshot()).toEqual(restoredState);
});
