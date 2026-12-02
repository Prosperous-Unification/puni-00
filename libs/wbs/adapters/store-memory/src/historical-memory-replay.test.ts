import { servicesOver } from '@wbs/core/compose';
import { createPlanCommandRunner } from '@wbs/core/module/plan-commands/composition';
import { clockOf } from '@wbs/core/ports/clock';
import { LEGACY_EDIT_ADMISSION } from '@wbs/core/ports/edit-admission';
import { createLocalDependencyContext } from '@wbs/core/service/dependency-context';
import { recordingBroadcaster } from '@wbs/core/testing/broadcast-fixture';
import { localCommandAccess } from '@wbs/core/testing/organization-access-fixture';
import { fastScheduler } from '@wbs/core/testing/scheduler-fixture';
import { workItemRow } from '@wbs/core/testing/work-item-fixture';
import { expect, test } from 'bun:test';

import type { MemorySourceFixture } from './source';
import { memoryLateWriteControl, openMemoryFixtureWithFault } from './testing/faults';
import {
  decodeLegacyMemoryHistory,
  type LegacyMemoryPhase,
  openLegacyMemoryHistory,
  prepareLegacyMemoryHistory,
  readLegacyMemoryHistory,
} from './testing/legacy-memory-history';
import { workPackageRow } from './work-package-fixture';

function makeRunner(
  source: MemorySourceFixture['source'],
  broadcast = recordingBroadcaster(),
  now = () => 1000,
) {
  const clock = clockOf({ now, newId: () => crypto.randomUUID() });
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
  return createPlanCommandRunner({
    commandAccess: localCommandAccess,
    uow: source.uow,
    announcements: broadcast,
    publicServices: compose(source.stores),
    batchServices: (scope, announcements) => compose(scope.stores, announcements),
  });
}

async function createOtherHistory(
  prepared: Awaited<ReturnType<typeof prepareLegacyMemoryHistory>>,
) {
  const { source, workPackageId, author } = prepared;
  const original = await source.stores.workPackages.findById(workPackageId);
  if (original === null) throw new Error('Current archive package is absent');
  const otherId = 'history-other-package',
    stamp = { at: 1, by: author };
  const created = await source.stores.workPackages.createWithSteps(
    workPackageRow({ id: otherId, projectId: original.projectId, abbreviation: 'OTHER' }),
    stamp,
    { kind: 'legacy' },
  );
  if (typeof created === 'string')
    throw new Error('Other actual history package refused: ' + created);
  await source.stores.workItems.insert(
    workItemRow({ id: 'other-history-leaf', workPackageId: otherId }),
    [],
    stamp,
  );
  expect(
    await makeRunner(source).run(otherId, author, [
      {
        kind: 'patchWorkItem',
        workItemId: 'other-history-leaf',
        patch: { notes: 'Independent current record' },
      },
    ]),
  ).toMatchObject({ ok: true });
  return {
    workPackageId: otherId,
    entries: await source.stores.journal.entriesFor({
      workPackageId: otherId,
      userId: author,
      personId: null,
    }),
    events: await prepared.fixture.journalHistoryFor(otherId),
    rows: await source.stores.workItems.listByWorkPackage(otherId),
  };
}

async function expectRejection(pending: Promise<unknown>, message: string) {
  const observed = await pending.then(
    () => ({ ok: true as const }),
    (cause: unknown) => ({ ok: false as const, cause }),
  );
  expect(observed.ok).toBe(false);
  if (observed.ok) throw new Error('Expected historical fixture rejection');
  expect(observed.cause).toBeInstanceOf(Error);
  if (!(observed.cause instanceof Error)) throw observed.cause;
  expect(observed.cause.message).toContain(message);
}

for (const collision of ['entry', 'event', 'none'] as const)
  test(
    'historical restore checks existing cross-package ' +
      collision +
      ' identities and preserves unrelated history',
    async () => {
      const prepared = await prepareLegacyMemoryHistory('rename', 'after-move');
      try {
        const { fixture, source, checkpoint, author } = prepared;
        const other = await createOtherHistory(prepared);
        if (collision === 'entry') {
          const target = checkpoint.entries.at(0),
            existing = other.entries.at(0);
          if (target === undefined || existing === undefined)
            throw new Error('Actual journal collision rows absent');
          target.id = existing.id;
        } else if (collision === 'event') {
          const target = checkpoint.events.at(0),
            existing = other.events.at(0);
          if (target === undefined || existing === undefined)
            throw new Error('Actual history collision rows absent');
          target.id = existing.id;
        }
        const before = fixture.stepCatalogueEvidence().snapshot;
        if (collision === 'none') await fixture.restoreCommandHistory(checkpoint);
        else {
          await expectRejection(
            fixture.restoreCommandHistory(checkpoint),
            collision === 'entry' ? 'entry identity or sequence' : 'event identity',
          );
          expect(fixture.stepCatalogueEvidence().snapshot).toEqual(before);
        }
        expect(
          await source.stores.journal.entriesFor({
            workPackageId: other.workPackageId,
            userId: author,
            personId: null,
          }),
        ).toEqual(other.entries);
        expect(await fixture.journalHistoryFor(other.workPackageId)).toEqual(other.events);
        expect(await source.stores.workItems.listByWorkPackage(other.workPackageId)).toEqual(
          other.rows,
        );
      } finally {
        await prepared.close();
      }
    },
  );

for (const [kind, drift] of [
  ['rename', 'state'],
  ['progress', 'state'],
  ['progress', 'time'],
  ['progress', 'missing'],
  ['progress', 'none'],
  ['extra-qa', 'extra'],
  ['mixed-progress-patch', 'state'],
] as const) {
  const title =
    drift === 'none'
      ? 'genuine Memory progress history restamps Dev and preserves untouched QA'
      : 'genuine Memory ' +
        kind +
        ' history refuses laundering after current prior undo and redo' +
        (drift === 'state' ? '' : ' with QA ' + drift + ' drift');
  test(title, async () => {
    const fixture = await openLegacyMemoryHistory(kind, 'after-move');
    try {
      const { source, workPackageId, author } = fixture;
      const broadcast = recordingBroadcaster();
      let now = 1000;
      const runner = makeRunner(source, broadcast, () => now);
      const stack = { workPackageId, userId: author, personId: null };
      const recorded = await fixture.fixture.journalHistoryFor(workPackageId);
      expect(recorded).toEqual(fixture.checkpoint.events);
      expect(await source.stores.journal.entriesFor(stack)).toEqual(fixture.checkpoint.entries);
      const move = fixture.checkpoint.entries.at(-1);
      if (move === undefined) throw new Error('Genuine Memory move entry is absent');
      const moveId = move.id;
      async function readMoveProgress(): Promise<unknown> {
        const preconditions = (await source.stores.journal.entriesFor(stack)).find(
          ({ id }) => id === moveId,
        )?.preconditions;
        if (
          typeof preconditions !== 'object' ||
          preconditions === null ||
          !('moveProgress' in preconditions)
        )
          throw new Error('Genuine Memory move progress is absent');
        return structuredClone(preconditions.moveProgress);
      }

      expect(await runner.undo(workPackageId, author)).toMatchObject({ ok: true });
      const destination = () =>
        source.stores.progress.listByWorkItems(workPackageId, ['destination']);
      const before = await destination();
      const dev = fixture.selected.metadata.steps.find(({ code }) => code === 'dev');
      const qa = fixture.selected.metadata.steps.find(({ code }) => code === 'qa');
      if (dev === undefined || qa === undefined)
        throw new Error('Genuine Memory destination step is absent');
      const changed = before.find(({ stepId }) => stepId === (kind === 'rename' ? dev.id : qa.id));
      if ((drift === 'extra') !== (changed === undefined))
        throw new Error('Genuine Memory destination progress differs from the archive premise');
      const guarded = await readMoveProgress();
      expect(guarded).toEqual({ destination: before });

      const stamp = { at: 2, by: author };
      if (changed === undefined) {
        expect(
          await source.stores.progress.set(
            { workItemId: 'destination', stepId: qa.id, state: 'in_progress', statedAt: 456 },
            stamp,
          ),
        ).toBe('written');
      } else if (drift === 'missing') {
        await source.stores.progress.remove(changed.workItemId, changed.stepId, stamp);
      } else if (drift === 'state' || drift === 'time') {
        const injected = {
          ...changed,
          state: drift === 'state' ? ('in_progress' as const) : changed.state,
          statedAt: drift === 'time' ? 456 : changed.statedAt,
        };
        expect(injected).not.toEqual(changed);
        expect(await source.stores.progress.set(injected, stamp)).toBe('written');
        expect((await destination()).find(({ stepId }) => stepId === changed.stepId)).toEqual(
          injected,
        );
      }
      now = 1001;
      expect(await runner.undo(workPackageId, author)).toMatchObject({ ok: true });
      if (kind === 'mixed-progress-patch')
        expect(await source.stores.workItems.findById('destination')).toMatchObject({
          name: 'Rewire the shed',
        });
      if (drift === 'none')
        expect((await destination()).filter(({ stepId }) => stepId === qa.id)).toEqual(
          before.filter(({ stepId }) => stepId === qa.id),
        );
      now = 1002;
      expect(await runner.redo(workPackageId, author)).toMatchObject({ ok: true });
      if (kind === 'mixed-progress-patch')
        expect(await source.stores.workItems.findById('destination')).toMatchObject({
          name: 'Renamed',
        });

      if (drift === 'none') {
        const originalDev = before.find(({ stepId }) => stepId === dev.id);
        if (originalDev === undefined || changed === undefined)
          throw new Error('Genuine Memory destination progress is absent');
        expect(originalDev.statedAt).not.toBe(now);
        const restampedDev = { ...originalDev, statedAt: now };
        expect((await destination()).filter(({ stepId }) => stepId === qa.id)).toEqual(
          before.filter(({ stepId }) => stepId === qa.id),
        );
        expect(await readMoveProgress()).toEqual({ destination: [changed, restampedDev] });
        expect(await runner.redo(workPackageId, author)).toMatchObject({ ok: true });
        expect(await destination()).toEqual([]);
      } else {
        expect(await readMoveProgress()).toEqual(guarded);
        const unchanged = await fixture.snapshot(),
          publicationCount = broadcast.published.length;
        // Proof: bypassing the actual progress snapshot admitted stale replay in both genuine cases (memory-history-fault-snapshot-v1).
        expect(await runner.redo(workPackageId, author)).toMatchObject({
          ok: false,
          reason: 'stale_undo',
          detail: 'progress on a guarded work item changed since this command.',
          entryId: moveId,
        });
        expect(await fixture.snapshot()).toEqual(unchanged);
        expect(broadcast.published).toHaveLength(publicationCount);
      }
      expect(await fixture.fixture.journalHistoryFor(workPackageId)).toEqual(recorded);
    } finally {
      await fixture.close();
    }
  });
}

for (const fault of [
  'missing-package',
  'missing-organization',
  'foreign-entry',
  'foreign-event',
  'unknown-entry-actor',
  'unknown-event-actor',
  'duplicate-entry',
  'duplicate-event',
  'duplicate-sequence',
  'zero-sequence',
  'fractional-sequence',
  'unsafe-sequence',
] as const) {
  test(
    'current historical journal restore refuses ' + fault + ' without changing any persisted state',
    async () => {
      const prepared = await prepareLegacyMemoryHistory('rename', 'after-move');
      try {
        const { fixture, checkpoint, workPackageId } = prepared;
        const first = checkpoint.entries.at(0),
          second = checkpoint.entries.at(1),
          event = checkpoint.events.at(0);
        if (first === undefined || second === undefined || event === undefined)
          throw new Error('Genuine checkpoint rows absent');
        let message: string;
        switch (fault) {
          case 'missing-package':
            checkpoint.workPackageId = 'absent-package';
            for (const entry of checkpoint.entries) entry.workPackageId = 'absent-package';
            for (const record of checkpoint.events) record.workPackageId = 'absent-package';
            message = 'target package or organization is absent';
            break;
          case 'missing-organization':
            fixture.removeWorkPackageOrganization(workPackageId);
            message = 'target package or organization is absent';
            break;
          case 'foreign-entry':
            first.workPackageId = 'foreign-package';
            message = 'current package/account';
            break;
          case 'foreign-event':
            event.workPackageId = 'foreign-package';
            message = 'current package/account';
            break;
          case 'unknown-entry-actor':
            first.userId = 'absent-account';
            message = 'current package/account';
            break;
          case 'unknown-event-actor':
            event.userId = 'absent-account';
            message = 'current package/account';
            break;
          case 'duplicate-entry':
            second.id = first.id;
            message = 'entry identity or sequence';
            break;
          case 'duplicate-event':
            checkpoint.events.push(structuredClone(event));
            message = 'event identity';
            break;
          case 'duplicate-sequence':
            second.seq = first.seq;
            message = 'entry identity or sequence';
            break;
          case 'zero-sequence':
            first.seq = 0;
            message = 'entry identity or sequence';
            break;
          case 'fractional-sequence':
            first.seq = 0.5;
            message = 'entry identity or sequence';
            break;
          case 'unsafe-sequence':
            first.seq = Number.MAX_SAFE_INTEGER + 1;
            message = 'entry identity or sequence';
            break;
        }
        const before = fixture.stepCatalogueEvidence().snapshot;
        await expectRejection(fixture.restoreCommandHistory(checkpoint), message);
        expect(fixture.stepCatalogueEvidence().snapshot).toEqual(before);
        expect(await fixture.journalHistoryFor(workPackageId)).toEqual([]);
      } finally {
        await prepared.close();
      }
    },
  );
}

for (const keepJournal of [true, false])
  test(
    'historical restore preserves existing current ' +
      (keepJournal ? 'journal and events' : 'history-only events'),
    async () => {
      const prepared = await prepareLegacyMemoryHistory('rename', 'after-move');
      try {
        const { fixture, source, workPackageId, author, checkpoint } = prepared;
        expect(
          await makeRunner(source).run(workPackageId, author, [
            {
              kind: 'patchWorkItem',
              workItemId: 'destination',
              patch: { notes: 'Current recorded prefix' },
            },
          ]),
        ).toMatchObject({ ok: true });
        if (!keepJournal) {
          const entries = await source.stores.journal.entriesFor({
            workPackageId,
            userId: author,
            personId: null,
          });
          const entry = entries.at(0);
          if (entry === undefined) throw new Error('Actual current journal entry missing');
          await source.stores.journal.discard(entry.id);
        }
        const before = fixture.stepCatalogueEvidence().snapshot;
        await expectRejection(
          fixture.restoreCommandHistory(checkpoint),
          'already has recorded history',
        );
        expect(fixture.stepCatalogueEvidence().snapshot).toEqual(before);
      } finally {
        await prepared.close();
      }
    },
  );

test('historical restore retains the complete caller checkpoint before queued admission', async () => {
  const prepared = await prepareLegacyMemoryHistory('rename', 'after-move');
  try {
    const { fixture, source, checkpoint, workPackageId, author } = prepared,
      original = structuredClone(checkpoint);
    let observed: Promise<PromiseSettledResult<void>[]> | undefined;
    await source.uow.run(() => {
      observed = Promise.allSettled([fixture.restoreCommandHistory(checkpoint)]);
      checkpoint.workPackageId = 'mutated-after-queue';
      checkpoint.entries.splice(0);
      checkpoint.events.splice(0);
      return Promise.resolve({ commit: false as const, value: undefined });
    });
    if (observed === undefined) throw new Error('Historical restore did not queue');
    expect(await observed).toEqual([{ status: 'fulfilled', value: undefined }]);
    expect(
      await source.stores.journal.entriesFor({ workPackageId, userId: author, personId: null }),
    ).toEqual(original.entries);
    expect(await fixture.journalHistoryFor(workPackageId)).toEqual(original.events);
  } finally {
    await prepared.close();
  }
});

for (const mode of ['closed', 'queued-before-close'] as const)
  test('historical restore refuses ' + mode + ' Source ownership', async () => {
    const prepared = await prepareLegacyMemoryHistory('rename', 'after-move');
    try {
      const { fixture, source, checkpoint } = prepared;
      if (mode === 'closed') {
        await source.close();
        await expectRejection(
          Promise.resolve().then(() => fixture.restoreCommandHistory(checkpoint)),
          'memory source is closed',
        );
      } else {
        let observed: Promise<PromiseSettledResult<void>[]> | undefined;
        await expectRejection(
          source.uow.run(async () => {
            observed = Promise.allSettled([fixture.restoreCommandHistory(checkpoint)]);
            await source.close();
            return { commit: false, value: undefined };
          }),
          'memory source is closed',
        );
        if (observed === undefined) throw new Error('Historical restore did not queue');
        const settled = await observed;
        expect(settled).toHaveLength(1);
        const only = settled.at(0);
        if (only === undefined) throw new Error('Queued historical outcome is absent');
        expect(only.status).toBe('rejected');
        if (only.status !== 'rejected')
          throw new Error('Closed queued history unexpectedly restored');
        const failure: unknown = only.reason;
        expect(failure).toBeInstanceOf(Error);
      }
    } finally {
      await prepared.close();
    }
  });

test('historical journal late failure rolls back entries, events and all unrelated state', async () => {
  const control = memoryLateWriteControl('journal-history-insert'),
    fixture = openMemoryFixtureWithFault(control);
  const prepared = await prepareLegacyMemoryHistory('rename', 'after-move', fixture);
  try {
    const before = fixture.stepCatalogueEvidence().snapshot;
    control.arm();
    await expectRejection(
      fixture.restoreCommandHistory(prepared.checkpoint),
      'injected memory fault at journal-history-insert',
    );
    expect(control.reached()).toBe(true);
    expect(control.observedJournalEventIds()).toEqual(
      prepared.checkpoint.events.map(({ id }) => id),
    );
    expect(fixture.stepCatalogueEvidence().snapshot).toEqual(before);
  } finally {
    await prepared.close();
  }
});

test('actual Memory history codec refuses unsupported schema', () => {
  const version = readLegacyMemoryHistory('rename');
  Reflect.set(version, 'schema', 'unsupported');
  expect(() => decodeLegacyMemoryHistory(version)).toThrow();
});

test('actual Memory history codec refuses unrecorded joined labels', () => {
  const joined = readLegacyMemoryHistory('rename'),
    row = joined.chronology.at(1)?.facts.rows.at(0);
  if (row === undefined) throw new Error('Genuine old work item absent');
  Reflect.set(row.typeIds, '0', 'unrecorded-type');
  expect(() => decodeLegacyMemoryHistory(joined)).toThrow();
});

test('actual Memory history opener refuses a missing checkpoint with its source context', async () => {
  // External-call fault: a typed caller cannot request this unrecorded phase.
  await expectRejection(
    openLegacyMemoryHistory('rename', 'unrecorded-phase' as LegacyMemoryPhase),
    'Genuine Memory checkpoint is missing',
  );
});

for (const kind of ['rename', 'progress', 'extra-qa', 'mixed-progress-patch'] as const)
  for (const boundary of ['runner', 'borrowed'] as const)
    test(
      'genuine final ' +
        kind +
        ' checkpoint refuses current ' +
        boundary +
        ' replay without rewriting facts/events',
      async () => {
        const prepared = await openLegacyMemoryHistory(kind, 'before-final-redo');
        try {
          const { source, fixture, workPackageId, author } = prepared,
            before = await prepared.snapshot();
          const broadcast = recordingBroadcaster();
          const outcome =
            boundary === 'runner'
              ? await makeRunner(source).redo(workPackageId, author)
              : await source.uow.run(async ({ stores }) => ({
                  commit: false,
                  value: await servicesOver(stores, {
                    dependencyContext: createLocalDependencyContext(stores),
                    admission: LEGACY_EDIT_ADMISSION,
                    clock: clockOf({ now: () => 1000, newId: () => crypto.randomUUID() }),
                    broadcast,
                    scheduler: fastScheduler,
                  }).workItems.redo(workPackageId, author),
                }));
          expect(outcome).toMatchObject({
            ok: false,
            reason: 'stale_undo',
            detail: 'progress on a guarded work item changed since this command.',
          });
          expect(await prepared.snapshot()).toEqual(before);
          expect(await fixture.journalHistoryFor(workPackageId)).toEqual(
            prepared.checkpoint.events,
          );
          if (boundary === 'borrowed')
            expect(
              await source.stores.journal.entriesFor({
                workPackageId,
                userId: author,
                personId: null,
              }),
            ).toEqual(prepared.checkpoint.entries);
        } finally {
          await prepared.close();
        }
      },
    );

test('genuine Memory journal resolves a captured progress Step on its current Source', async () => {
  const prepared = await prepareLegacyMemoryHistory('progress', 'after-move', undefined, 'merged');
  try {
    const { fixture, source, checkpoint, author, workPackageId } = prepared;
    await fixture.restoreCommandHistory(checkpoint);
    const stack = { workPackageId, userId: author, personId: null };
    const runner = makeRunner(source);
    expect(await runner.undo(workPackageId, author)).toMatchObject({ ok: true });
    expect(
      await source.stores.progress.listByWorkItems(workPackageId, ['destination']),
    ).toContainEqual({
      workItemId: 'destination',
      stepId: 'memory-merged-dev',
      state: 'in_progress',
      statedAt: 1000,
    });
    const entries = await source.stores.journal.entriesFor(stack);
    expect(entries.map(({ payload, inverse }) => ({ payload, inverse }))).toEqual(
      checkpoint.entries.map(({ payload, inverse }) => ({ payload, inverse })),
    );
    expect(JSON.stringify(entries.at(-1)?.preconditions)).toContain(
      '"stepId":"legacy-memory-progress-dev"',
    );
    expect(await fixture.journalHistoryFor(workPackageId)).toEqual(checkpoint.events);
  } finally {
    await prepared.close();
  }
});

test('projects genuine merged Memory Plan Events and detaches their returned commands', async () => {
  const prepared = await prepareLegacyMemoryHistory('progress', 'after-move', undefined, 'merged');
  try {
    const { fixture, source, selected, checkpoint, author, workPackageId } = prepared;
    await fixture.restoreCommandHistory(checkpoint);
    const { organizationId } = selected.metadata;
    fixture.seedPackageExportGrant({
      id: 'historical-event-reader',
      organizationId,
      scope: { kind: 'work_package', workPackageId },
      subject: { kind: 'user', userId: author },
      roleId: 'package-viewer',
      origin: 'route',
      createdAt: 1,
      createdBy: author,
    });
    await fixture.activateOrganizationIsolation();
    expect(
      (
        await source.createPlanExports(fastScheduler).readExport(workPackageId, {
          kind: 'scoped',
          principal: { id: author },
          scope: { organizationId, userId: author, cap: null },
        })
      ).kind,
    ).toBe('local');

    const original = await fixture.journalHistoryFor(workPackageId);
    expect(original).toEqual(checkpoint.events);
    const progress = original.at(0),
      move = original.at(1);
    if (progress?.kind !== 'progress' || move?.kind !== 'move')
      throw new Error('Genuine Memory progress and move events are absent');
    expect([progress.stepId, move.stepId]).toEqual([
      'legacy-memory-progress-dev',
      'legacy-memory-progress-dev',
    ]);
    const stepId = 'memory-merged-dev';
    const dev = { workItemId: 'destination', stepId };
    const qa = { workItemId: 'destination', stepId: 'legacy-memory-progress-qa' };
    const parent = { workItemId: 'parent', stepId };
    const expected = [
      {
        ...move,
        stepId,
        before: {
          do: 'batch',
          steps: [
            {
              do: 'replace_blockage',
              ...parent,
              expectedBlockedAt: -10,
              replacementBlockedAt: null,
            },
            {
              do: 'move',
              workItemId: 'moving',
              parentId: 'parent',
              afterId: null,
              expectedProgress: [],
            },
            { do: 'set_progress', ...dev, state: 'in_progress' },
            { do: 'set_progress', ...qa, state: 'done' },
            { do: 'replace_blockage', ...dev, expectedBlockedAt: null, replacementBlockedAt: -20 },
          ],
        },
        after: {
          do: 'batch',
          steps: [
            { do: 'clear_progress', ...dev },
            { do: 'clear_progress', ...qa },
            { do: 'replace_blockage', ...dev, expectedBlockedAt: -20, replacementBlockedAt: null },
            { do: 'move', workItemId: 'moving', parentId: 'destination', afterId: null },
            {
              do: 'replace_blockage',
              ...parent,
              expectedBlockedAt: null,
              replacementBlockedAt: -10,
            },
          ],
        },
      },
      {
        ...progress,
        stepId,
        before: { do: 'set_progress', ...dev, state: 'done' },
        after: { do: 'set_progress', ...dev, state: 'in_progress' },
      },
    ];
    const read = () =>
      source.stores.planEvents.listFor(workPackageId, { workItemId: 'destination' });
    const observed = await read();
    expect(await fixture.journalHistoryFor(workPackageId)).toEqual(original);
    expect(observed).toEqual(expected);

    const returned = observed.at(0);
    if (
      returned === undefined ||
      typeof returned.after !== 'object' ||
      returned.after === null ||
      !('steps' in returned.after) ||
      !Array.isArray(returned.after.steps)
    )
      throw new Error('Expected the returned Memory move batch');
    const command: unknown = returned.after.steps.at(0);
    if (typeof command !== 'object' || command === null)
      throw new Error('Expected a nested Memory Plan Event command');
    returned.label = 'Changed by the reader';
    Object.assign(command, { stepId: 'changed-by-reader' });
    expect(await fixture.journalHistoryFor(workPackageId)).toEqual(original);
    expect(await read()).toEqual(expected);
  } finally {
    await prepared.close();
  }
});

for (const identity of ['original', 'merged'] as const)
  test(`detaches opaque Memory Plan Event fields with ${identity} Step identity`, async () => {
    const prepared = await prepareLegacyMemoryHistory(
      'progress',
      'after-move',
      undefined,
      identity,
    );
    try {
      const { fixture, source, checkpoint, workPackageId } = prepared;
      const recorded = checkpoint.events.at(0);
      if (recorded === undefined) throw new Error('archived event is absent');
      const opaque = {
        ...recorded,
        kind: 'archived-extension',
        before: { extension: { note: 'recorded' } },
      };
      await fixture.restoreCommandHistory({ ...checkpoint, events: [opaque] });
      const read = () => source.stores.planEvents.listFor(workPackageId, {});
      const mutate = (events: Awaited<ReturnType<typeof read>>) => {
        const view = events.at(0);
        if (
          typeof view?.before !== 'object' ||
          view.before === null ||
          !('extension' in view.before) ||
          typeof view.before.extension !== 'object' ||
          view.before.extension === null
        )
          throw new Error('opaque archived field was lost');
        Object.assign(view.before.extension, { note: 'edited by the reader' });
      };
      mutate(await read());
      expect(await fixture.journalHistoryFor(workPackageId)).toEqual([opaque]);
      await source.uow.run(async ({ stores }) => {
        mutate(await stores.planEvents.listFor(workPackageId, {}));
        return { commit: true, value: undefined };
      });
      expect(await fixture.journalHistoryFor(workPackageId)).toEqual([opaque]);
      expect((await read()).map(({ before }) => before)).toEqual([opaque.before]);
    } finally {
      await prepared.close();
    }
  });
