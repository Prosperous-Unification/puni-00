import { readFileSync } from 'node:fs';

import { expect, test } from 'bun:test';

import { legacyStepFixtures, withLegacyStepReplay } from '../testing/legacy-step-replay-fixture';
import type { OrganizationHarness } from '../testing/organization-harness';

const author = 'legacy-author';
const peer = 'allowance-peer';
const organization = 'legacy-org';
const workPackage = 'legacy-package';
const sibling = 'merge-package';
const oldStep = 'legacy-dev';
const survivor = 'a-legacy-dev';
const revisionKey = 'step:' + oldStep;
const route = '/api/work-packages/' + workPackage;
const capture = JSON.parse(
  readFileSync(new URL('legacy-allowance-history.json', legacyStepFixtures), 'utf8'),
) as {
  ledgerEntries: number;
  database: { file: string; sha256: string; gzipSha256: string };
  producer: { file: string; sha256: string; commandIds: string[] };
};

function readJournal(app: OrganizationHarness) {
  return app.sqlite
    .query<
      { id: string; payload: string; inverse: string; preconditions: string; undone: number },
      [string, string]
    >(
      'SELECT id,payload,inverse,preconditions,undone FROM command_journal WHERE work_package_id=? AND user_id=? ORDER BY seq',
    )
    .all(workPackage, author);
}

function readEvents(app: OrganizationHarness) {
  return app.sqlite.query('SELECT * FROM plan_event ORDER BY rowid').all();
}

function readState(app: OrganizationHarness) {
  return [
    'project',
    'work_package',
    'work_package_step',
    'step_definition',
    'step_identity_history',
    'command_journal',
    'plan_event',
    'event_log',
    'event_sequencer',
  ].map((table) => app.sqlite.query('SELECT * FROM ' + table + ' ORDER BY rowid').all());
}

function readAllowances(app: OrganizationHarness) {
  return app.sqlite
    .query(
      'SELECT work_package_id,step_id,allowance_bps,allowance_revision FROM work_package_step WHERE step_id=? ORDER BY work_package_id',
    )
    .all(survivor);
}

function allowanceRow(packageId: string, basisPoints: number, revision: number) {
  return {
    work_package_id: packageId,
    step_id: survivor,
    allowance_bps: basisPoints,
    allowance_revision: revision,
  };
}

function grantSettings(app: OrganizationHarness, username: string, packageId: string): void {
  app.grant(organization, username, 'package-manager', 'work_package', packageId);
}

async function admitPeer(app: OrganizationHarness, packageId: string): Promise<void> {
  await app.register(peer);
  app.member(organization, peer, 'member');
  grantSettings(app, peer, packageId);
  app.bind(peer, organization);
}

function changeAllowance(app: OrganizationHarness, packageId: string, basisPoints: number) {
  return app.call(peer, 'PATCH', '/api/work-packages/' + packageId + '/steps/' + survivor, {
    allowanceBps: basisPoints,
  });
}

function replay(app: OrganizationHarness, direction: 'undo' | 'redo') {
  return app.call(author, 'POST', route + '/' + direction);
}

test('replays both captured allowance edits against the selected package’s merged Step', async () => {
  await withLegacyStepReplay(capture, async (app) => {
    const commands = readJournal(app).map(({ id, payload, inverse }) => ({ id, payload, inverse }));
    expect(commands.map(({ id }) => id)).toEqual(capture.producer.commandIds);
    const events = readEvents(app);
    expect(events).toMatchObject([{ step_id: oldStep }, { step_id: oldStep }]);
    expect(readAllowances(app)).toEqual([
      allowanceRow(workPackage, 3000, 2),
      allowanceRow(sibling, 3000, 2),
    ]);

    grantSettings(app, author, sibling);
    const before = readState(app);
    expect(await replay(app, 'undo')).toEqual({
      status: 403,
      body: { error: 'forbidden', permission: 'package.manage_settings' },
    });
    expect(readState(app)).toEqual(before);
    grantSettings(app, author, workPackage);

    await admitPeer(app, sibling);
    expect(await changeAllowance(app, sibling, 4500)).toMatchObject({ status: 200 });
    const siblingAllowance = allowanceRow(sibling, 4500, 3);
    expect(readAllowances(app)).toEqual([allowanceRow(workPackage, 3000, 2), siblingAllowance]);

    const transitions = [
      {
        direction: 'undo',
        basisPoints: 1500,
        revision: 3,
        entries: [
          [3, 0, 0],
          [3, 2, 1],
        ],
      },
      {
        direction: 'undo',
        basisPoints: 0,
        revision: 4,
        entries: [
          [4, 3, 1],
          [3, 2, 1],
        ],
      },
      {
        direction: 'redo',
        basisPoints: 1500,
        revision: 5,
        entries: [
          [5, 4, 0],
          [5, 2, 1],
        ],
      },
      {
        direction: 'redo',
        basisPoints: 3000,
        revision: 6,
        entries: [
          [5, 4, 0],
          [6, 5, 0],
        ],
      },
    ] as const;
    for (const { direction, basisPoints, revision, entries } of transitions) {
      expect(await replay(app, direction)).toMatchObject({ status: 200 });
      expect(readAllowances(app)).toEqual([
        allowanceRow(workPackage, basisPoints, revision),
        siblingAllowance,
      ]);
      const journal = readJournal(app);
      expect(journal.map(({ id, payload, inverse }) => ({ id, payload, inverse }))).toEqual(
        commands,
      );
      expect(
        journal.map(({ preconditions, undone }) => {
          const revisions: unknown = JSON.parse(preconditions);
          return { preconditions: revisions, undone };
        }),
      ).toEqual(
        entries.map(([expected, from, undone]) => ({
          preconditions: {
            expected: { [revisionKey]: expected },
            from: { [revisionKey]: from },
            estimateUnits: {},
          },
          undone,
        })),
      );
      expect(readEvents(app).slice(0, events.length)).toEqual(events);
    }
  });
}, 60_000);

test('rejects old allowance replay when a peer changed the selected package away and back', async () => {
  await withLegacyStepReplay(capture, async (app) => {
    grantSettings(app, author, workPackage);
    await admitPeer(app, workPackage);
    for (const basisPoints of [4000, 3000])
      expect(await changeAllowance(app, workPackage, basisPoints)).toMatchObject({ status: 200 });
    const allowances = readAllowances(app);
    expect(allowances).toEqual([
      allowanceRow(workPackage, 3000, 4),
      allowanceRow(sibling, 3000, 2),
    ]);
    const events = readEvents(app);
    const journal = readJournal(app);
    expect(journal.map(({ id }) => id)).toEqual(capture.producer.commandIds);
    expect(await replay(app, 'undo')).toEqual({
      status: 409,
      body: { error: 'stale_undo', detail: 'that step’s allowance has changed since then.' },
    });
    expect(readAllowances(app)).toEqual(allowances);
    expect(readEvents(app)).toEqual(events);
    expect(readJournal(app)).toEqual(journal.slice(0, 1));
  });
}, 60_000);

test.each([
  [
    'missing expected revision',
    `preconditions=json_remove(preconditions, '$.expected."step:legacy-dev"')`,
  ],
  ['missing from revision', `preconditions=json_remove(preconditions, '$.from."step:legacy-dev"')`],
  ['a mismatched original Step operand', `inverse=json_set(inverse, '$.stepId', 'a-legacy-dev')`],
  [
    'a competing survivor revision key',
    `preconditions=json_set(json_remove(preconditions, '$.expected."step:legacy-dev"'), '$.expected."step:a-legacy-dev"', 2)`,
  ],
  [
    'a fractional original allowance revision',
    `preconditions=json_set(preconditions, '$.from."step:legacy-dev"', 0.25)`,
  ],
  [
    'an extra inverse allowance operand',
    `inverse=json_object('do', 'batch', 'steps', json_array(json_set(inverse, '$.stepId', 'legacy-qa'), json(inverse)))`,
  ],
  [
    'missing expected revision in both wrapped directions',
    `payload=json_set(payload, '$.forward', json_object('do', 'batch', 'steps', json_array(json_extract(payload, '$.forward')))), inverse=json_object('do', 'batch', 'steps', json_array(json(inverse))), preconditions=json_remove(preconditions, '$.expected."step:legacy-dev"')`,
  ],
  [
    'an empty operand in both directions with matching revision keys',
    `payload=json_set(payload, '$.forward.stepId', ''), inverse=json_set(inverse, '$.stepId', ''), preconditions=json_set(json_remove(preconditions, '$.expected."step:legacy-dev"', '$.from."step:legacy-dev"'), '$.expected."step:"', 2, '$.from."step:"', 1)`,
  ],
  [
    'a missing operand in both directions with matching revision keys',
    `payload=json_remove(payload, '$.forward.stepId'), inverse=json_remove(inverse, '$.stepId'), preconditions=json_set(json_remove(preconditions, '$.expected."step:legacy-dev"', '$.from."step:legacy-dev"'), '$.expected."step:undefined"', 2, '$.from."step:undefined"', 1)`,
  ],
  [
    'a negative original allowance revision',
    `preconditions=json_set(preconditions, '$.expected."step:legacy-dev"', -1)`,
  ],
])(
  'fails closed on corrupt captured allowance with %s',
  async (_fault, update) => {
    await withLegacyStepReplay(capture, async (app) => {
      expect(app.sqlite.run('UPDATE command_journal SET ' + update + ' WHERE seq=2').changes).toBe(
        1,
      );
      const before = readState(app);
      expect(await replay(app, 'undo')).toEqual({
        status: 403,
        body: { error: 'forbidden', permission: 'package.manage_settings' },
      });
      expect(readState(app)).toEqual(before);

      grantSettings(app, author, workPackage);
      expect(await replay(app, 'undo')).toMatchObject({ status: 500 });
      expect(readState(app)).toEqual(before);
    });
  },
  60_000,
);

test('refuses to restamp a neighboring allowance with missing original revision evidence', async () => {
  await withLegacyStepReplay(capture, async (app) => {
    grantSettings(app, author, workPackage);
    expect(
      app.sqlite.run(
        `UPDATE command_journal SET preconditions=json_remove(preconditions, '$.from."step:legacy-dev"') WHERE seq=1`,
      ).changes,
    ).toBe(1);
    const before = readState(app);

    expect(await replay(app, 'undo')).toMatchObject({ status: 500 });
    expect(readState(app)).toEqual(before);
  });
}, 60_000);

test('replays a current batch with repeated allowance Steps in inverse order', async () => {
  await withLegacyStepReplay(capture, async (app) => {
    grantSettings(app, author, workPackage);
    const commands = [survivor, survivor, 'legacy-qa'].map((stepId, index) => ({
      kind: 'setStepAllowance',
      stepId,
      allowancePercent: 35 + index,
    }));
    expect(await app.call(author, 'POST', route + '/commands', { commands })).toMatchObject({
      status: 200,
    });
    const batch = readJournal(app).at(-1);
    if (!batch) throw new Error('the live batch did not record a journal entry');
    const forward: unknown = JSON.parse(batch.payload);
    const inverse: unknown = JSON.parse(batch.inverse);
    expect(forward).toMatchObject({
      forward: { do: 'batch', steps: commands.map(({ stepId }) => ({ stepId })) },
    });
    expect(inverse).toMatchObject({
      do: 'batch',
      steps: commands.toReversed().map(({ stepId }) => ({ stepId })),
    });

    expect(await replay(app, 'undo')).toMatchObject({ status: 200 });
    expect(readAllowances(app)[0]).toMatchObject({ allowance_bps: 3000 });
    expect(await replay(app, 'redo')).toMatchObject({ status: 200 });
    expect(readAllowances(app)[0]).toMatchObject({ allowance_bps: 3600 });
    expect(readJournal(app).at(-1)).toMatchObject({
      payload: batch.payload,
      inverse: batch.inverse,
      undone: 0,
    });
  });
}, 60_000);
