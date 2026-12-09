import { rejects } from 'node:assert/strict';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { parseOrThrow } from '@shared/validation';
import { Database } from 'bun:sqlite';
import { expect, test } from 'bun:test';

import { createRun as generateRun } from '../create-run';
import { CommandIdCodec } from '../record-codecs';
import { decodeAdmission } from '../record-codecs';
import { decodeDecision, decodeExecutionFact, decodeReceipt } from '../record-codecs';
import { organizationId, ownerId, projectId, runId, workItemId } from '../record-codecs';
import type { Ownership } from '../records';
import type { RecoveryBeginCall } from '../recovery-records';
import {
  createCompletion,
  createExecutionCommand,
  prepareTurn,
  stageFixtureTurn,
} from '../testing/fixtures';
import { createManifest, createRun, FixtureClock, unwrapReply } from '../testing/fixtures';
import { bootstrapFormat5Stores, openFormat5Stores } from '../testing/format5-fixture';
import { createMemoryStores } from '../testing/memory-stores';
import { createRecoveryResolveCall } from '../testing/recovery-contract';
import { authorityRequest, runtimePin, runtimeScope } from '../testing/runtime-history-contract';
import { createStoreDirectory } from '../testing/store-directory';
import { MIGRATIONS } from './format';
import { bootstrapSqliteStores, openSqliteStores } from './open-stores';

const identities = ['\ud800', '\ud801', '\udc00', '\ufffd', '\\ud800', '\0', '🪁'];
const boundedIdentities = [...identities, ' ', ' \t\n ', 'x'.repeat(256), '🪁'.repeat(128)];

const identityStores = ['memory', 'sqlite', 'current SQLite'] as const;

for (const provider of identityStores)
  test(`${provider} preserves distinct UTF-16 run identities through save read and retry`, async () => {
    const fixture = await createIdentityFixture(provider);
    const { stores } = fixture;
    try {
      const ownership = unwrapReply(await stores.runs.acquireOwnership(ownerId('owner'), 0));
      unwrapReply(await stores.runs.retainManifest(ownership, createManifest()));
      // Proof: normalizing current SQLite keys to NFC made the decomposed ID return identity_conflict.
      const runIdentities = [...boundedIdentities, '\u00e9', 'e\u0301'];
      for (const identity of runIdentities) {
        const run = createRun({ runId: runId(identity) });
        expect(await stores.runs.createRun(ownership, run)).toEqual({
          kind: 'applied',
          value: run,
        });
        expect((await stores.runs.readRun(run.runId)).run).toEqual(run);
        expect(await stores.runs.createRun(ownership, run)).toEqual({
          kind: 'duplicate',
          value: run,
        });
      }
      for (const identity of runIdentities)
        expect((await stores.runs.readRun(runId(identity))).run.runId).toBe(runId(identity));
      if (provider !== 'memory') {
        await stores.close();
        const reopened = await fixture.reopen();
        for (const identity of runIdentities)
          expect<string>((await reopened.runs.readRun(runId(identity))).run.runId).toBe(identity);
      }
    } finally {
      await fixture.close();
    }
  });

type TurnCause = NonNullable<Parameters<typeof stageFixtureTurn>[1]>;
type IdentityTurn = Pick<
  Awaited<
    ReturnType<typeof prepareTurn<Awaited<ReturnType<typeof bootstrapSqliteStores>>['runs']>>
  >,
  'admission' | 'claim' | 'currentGuard' | 'quiescence' | 'run' | 'runs'
>;

async function createIdentityFixture(
  provider: (typeof identityStores)[number] = 'sqlite',
  capacity = 10,
) {
  const directory = mkdtempSync(join(tmpdir(), 'identity-keys-proof-'));
  const owner = createStoreDirectory(directory, { recursive: true });
  const options = {
    path: join(directory, 'runs.sqlite'),
    organizationId: organizationId('organization'),
    capacity,
    leaseMilliseconds: 100,
    clock: new FixtureClock(),
    maxBusyAttempts: 10,
    busyDelayMilliseconds: 1,
  };
  // Existing migration cases exercise the pinned format5 provider.
  const bootstrap = provider === 'current SQLite' ? bootstrapSqliteStores : bootstrapFormat5Stores;
  const open = provider === 'current SQLite' ? openSqliteStores : openFormat5Stores;
  const stores = retain(
    provider === 'memory' ? createMemoryStores(options) : await bootstrap(options),
  );
  function retain<Bundle extends { close(): Promise<void> }>(bundle: Bundle) {
    let closing: Promise<void> | undefined;
    return owner.retainStore({
      ...bundle,
      close(): Promise<void> {
        closing ??= (async () => {
          await bundle.close();
        })();
        return closing;
      },
    });
  }
  return {
    options,
    stores,
    async prepareTurn(ownership: Ownership, suffix: string) {
      const bundle = { ...stores, clock: options.clock };
      const context = { ownership, suffix };
      if ('sourceDirectory' in stores) {
        // The verified format-5 fixture produces the v1 request accepted by these stores.
        const loaded: unknown = await import(
          join(
            stores.sourceDirectory,
            'apps/twilight-structure/twilight-dash/cli/src/runs/testing/fixtures.ts',
          )
        );
        // The source verification pins both functions and their historical fixture ABI.
        const predecessor = loaded as {
          prepareTurn: (
            bundle: typeof stores & { clock: FixtureClock },
            selection: typeof context,
          ) => Promise<IdentityTurn>;
          stageFixtureTurn: (turn: IdentityTurn, cause: TurnCause, key: string) => Promise<unknown>;
        };
        const turn = await predecessor.prepareTurn(bundle, context);
        return {
          ...turn,
          stage: (cause: TurnCause, key: string) => predecessor.stageFixtureTurn(turn, cause, key),
        };
      }
      const turn = await prepareTurn({ ...stores, clock: options.clock }, context);
      return {
        ...turn,
        stage: (cause: TurnCause, key: string) => stageFixtureTurn(turn, cause, key),
      };
    },
    reopen: async () => retain(await open(options)),
    close: () => owner.close(),
  };
}

test('SQLite persists the same production UUID run through read retry and real reopen', async () => {
  const fixture = await createIdentityFixture();
  try {
    const ownership = unwrapReply(await fixture.stores.runs.acquireOwnership(ownerId('owner'), 0));
    const manifest = createManifest();
    unwrapReply(await fixture.stores.runs.retainManifest(ownership, manifest));
    const run = generateRun({
      projectId: projectId('project-17'),
      workItemId: workItemId('work-42'),
      manifestDigest: manifest.digest,
      maxAttempts: 3,
    });
    expect(run.runId).toMatch(
      /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/,
    );
    expect(await fixture.stores.runs.createRun(ownership, run)).toEqual({
      kind: 'applied',
      value: run,
    });
    const snapshot = await fixture.stores.runs.readRun(run.runId);
    expect(snapshot.run).toEqual(run);
    expect(await fixture.stores.runs.createRun(ownership, run)).toEqual({
      kind: 'duplicate',
      value: run,
    });
    await fixture.stores.close();
    const reopened = await fixture.reopen();
    expect(await reopened.runs.readRun(run.runId)).toEqual(snapshot);
    expect(await reopened.runs.createRun(ownership, run)).toEqual({
      kind: 'duplicate',
      value: run,
    });
  } finally {
    await fixture.close();
  }
});

for (const provider of ['sqlite', 'current SQLite'] as const)
  for (const fault of ['noncanonical', 'mismatch'] as const)
    test(`${provider} public read refuses ${fault} physical identity with logical guards installed`, async () => {
      const fixture = await createIdentityFixture(provider);
      const database = new Database(fixture.options.path);
      try {
        const ownership = unwrapReply(
          await fixture.stores.runs.acquireOwnership(ownerId('owner'), 0),
        );
        unwrapReply(await fixture.stores.runs.retainManifest(ownership, createManifest()));
        unwrapReply(
          await fixture.stores.runs.createRun(ownership, createRun({ runId: runId('a') })),
        );
        const recordTable = provider === 'sqlite' ? 'run5_record' : 'run6_record';
        database
          .query(`UPDATE ${recordTable} SET run_id=?`)
          .run(fault === 'noncanonical' ? '"\\u0061"' : '"b"');
        await rejects(
          fault === 'noncanonical'
            ? fixture.stores.runs.readManifest(createManifest().digest)
            : fixture.stores.runs.readRun(runId('b')),
          fault === 'noncanonical' ? /noncanonical sqlite identity key/ : /corrupt run identity/,
        );
      } finally {
        database.close();
        await fixture.close();
      }
    });

for (const fault of ['suppressed', 'absent', 'invalid'] as const)
  test(`applied ownership rolls back when usage marking is ${fault} after audit`, async () => {
    const fixture = await createIdentityFixture();
    const database = new Database(fixture.options.path);
    try {
      const before = database.query('SELECT * FROM run_meta').all();
      if (fault === 'suppressed')
        database.run(
          'CREATE TRIGGER lose_usage BEFORE UPDATE ON run5_usage BEGIN SELECT RAISE(IGNORE); END',
        );
      else {
        if (fault === 'invalid') database.run('PRAGMA ignore_check_constraints=ON');
        database.run(
          `CREATE TRIGGER lose_usage AFTER UPDATE OF ownership ON run_meta BEGIN ${fault === 'absent' ? 'DELETE FROM run5_usage' : 'UPDATE run5_usage SET used=2'}; END`,
        );
      }
      await rejects(fixture.stores.runs.acquireOwnership(ownerId('owner'), 0));
      expect(database.query('SELECT * FROM run_meta').all()).toEqual(before);
      expect(database.query('SELECT * FROM run5_usage').all()).toEqual([{ singleton: 1, used: 0 }]);
    } finally {
      database.close();
      await fixture.close();
    }
  });

for (const fault of ['absent', 'invalid', 'used'] as const)
  test(`direct identity down refuses ${fault} usage without dropping tables`, async () => {
    const fixture = await createIdentityFixture();
    const database = new Database(fixture.options.path);
    try {
      if (fault === 'absent') database.run('DELETE FROM run5_usage');
      if (fault === 'invalid') {
        database.run('PRAGMA ignore_check_constraints=ON');
        database.run('UPDATE run5_usage SET used=2');
        database.run('PRAGMA ignore_check_constraints=OFF');
      }
      if (fault === 'used')
        unwrapReply(await fixture.stores.runs.acquireOwnership(ownerId('owner'), 0));
      database.run('BEGIN IMMEDIATE');
      try {
        expect(() => {
          for (const statement of MIGRATIONS[4].down
            .split('--> statement-breakpoint')
            .map((statement) => statement.trim())
            .filter(Boolean))
            database.run(statement);
        }).toThrow();
      } finally {
        database.run('ROLLBACK');
      }
      expect(
        database.query("SELECT name FROM sqlite_schema WHERE name='run5_record'").all(),
      ).toEqual([{ name: 'run5_record' }]);
    } finally {
      database.close();
      await fixture.close();
    }
  });

for (const provider of identityStores)
  for (const identity of [...boundedIdentities, 'long-' + 'x'.repeat(512)])
    test(`${provider} preserves runtime and recovery identity ${JSON.stringify(identity)}`, async () => {
      const fixture = await createIdentityFixture(provider);
      try {
        const ownership = unwrapReply(
          await fixture.stores.runs.acquireOwnership(ownerId('owner'), 0),
        );
        unwrapReply(await fixture.stores.runs.pinRuntimeScope(ownership, runtimePin));
        const original = unwrapReply(
          await fixture.stores.runs.stageRuntimeRequest(
            { ownership, scope: runtimeScope, expectedRevision: 0 },
            authorityRequest(identity, 2),
          ),
        );
        const begin: RecoveryBeginCall = {
          kind: 'authority',
          guard: {
            ownership,
            scope: runtimeScope,
            expectedRevision: 1,
            expectedRecoveryRevision: 0,
          },
          intent: {
            version: 1,
            recoveryId: 'recovery-' + identity,
            target: { kind: 'authority', original },
            begunScopeRevision: 1,
            resolver: { ownerId: ownership.ownerId, epoch: ownership.epoch },
          },
        };
        const begun = unwrapReply(await fixture.stores.runs.beginRecovery(begin));
        const pending = await fixture.stores.runs.readRuntimeScope(runtimeScope);
        if (pending.kind !== 'pinned' || pending.version !== (provider === 'sqlite' ? 2 : 3))
          throw new Error('expected pinned runtime');
        expect(pending.recoveries).toHaveLength(1);
        expect(await fixture.stores.runs.beginRecovery(begin)).toEqual({
          kind: 'duplicate',
          value: begun,
        });

        const call = await createRecoveryResolveCall(
          fixture.stores,
          begin,
          true,
          undefined,
          undefined,
          'fence-' + identity,
        );
        const closed = unwrapReply(await fixture.stores.runs.resolveRecovery(call));
        expect(await fixture.stores.runs.resolveRecovery(call)).toEqual({
          kind: 'duplicate',
          value: closed,
        });
        const before = await fixture.stores.runs.readRuntimeScope(runtimeScope);
        expect(closed.recoveryId).toBe('recovery-' + identity);
        expect(original.commandId).toBe(identity);
        if (before.kind !== 'pinned' || before.version !== (provider === 'sqlite' ? 2 : 3))
          throw new Error('expected closed pinned runtime');
        expect(before.recoveries.map((recovery) => recovery.intent.recoveryId)).toEqual([
          'recovery-' + identity,
        ]);
        for (const recovery of before.recoveries)
          for (const fence of recovery.fences)
            expect(JSON.parse(fence.canonicalRequest)).toMatchObject({
              commandId: 'fence-' + identity,
            });
        if (provider !== 'memory') {
          await fixture.stores.close();
          const reopened = await fixture.reopen();
          expect(await reopened.runs.readRuntimeScope(runtimeScope)).toEqual(before);
        }
      } finally {
        await fixture.close();
      }
    });

for (const provider of identityStores)
  for (const [index, identity] of boundedIdentities.entries())
    test(`${provider} preserves execution decision consumption completion and receipt keys ${JSON.stringify(identity)}`, async () => {
      const fixture = await createIdentityFixture(provider);
      try {
        const ownership = unwrapReply(
          await fixture.stores.runs.acquireOwnership(ownerId('owner'), 0),
        );
        const setup = await fixture.prepareTurn(
          ownership,
          identity.length === 256 ? String(index) : identity,
        );
        const command = createExecutionCommand(
          decodeExecutionFact({
            kind: 'waiting',
            wait: {
              version: 1,
              correlationKey: identity,
              prompt: setup.quiescence.evidence,
              choices: ['yes'],
            },
            quiescence: setup.quiescence,
          }),
          identity,
        );
        const waitingGuard = await setup.currentGuard();
        const waiting = unwrapReply(await setup.runs.recordExecution(waitingGuard, command));
        expect(await setup.runs.recordExecution(waitingGuard, command)).toEqual({
          kind: 'duplicate',
          value: waiting,
        });
        const decision = decodeDecision({
          version: 1,
          decisionId: identity,
          attemptId: setup.admission.attemptId,
          correlationKey: identity,
          choice: 'yes',
          actorId: 'actor',
          authorizationEvidence: setup.quiescence.evidence,
        });
        unwrapReply(await setup.runs.receiveDecision(ownership, decision));
        expect(await setup.runs.receiveDecision(ownership, decision)).toEqual({
          kind: 'duplicate',
          value: decision,
        });
        const consumptionGuard = await setup.currentGuard();
        const resumed = unwrapReply(
          await setup.runs.consumeDecision(consumptionGuard, decision.decisionId),
        );
        expect(await setup.runs.consumeDecision(consumptionGuard, decision.decisionId)).toEqual({
          kind: 'duplicate',
          value: resumed,
        });
        await setup.stage({ kind: 'decision', decisionId: decision.decisionId }, 'continuation');
        const secondWaiting = createExecutionCommand(
          decodeExecutionFact({
            kind: 'waiting',
            wait: {
              version: 1,
              correlationKey: 'second-correlation',
              prompt: setup.quiescence.evidence,
              choices: ['yes'],
            },
            quiescence: setup.quiescence,
          }),
          'second-waiting',
        );
        unwrapReply(await setup.runs.recordExecution(await setup.currentGuard(), secondWaiting));
        const secondDecision = decodeDecision({
          ...decision,
          decisionId: 'second-decision',
          correlationKey: 'second-correlation',
        });
        unwrapReply(await setup.runs.receiveDecision(ownership, secondDecision));
        unwrapReply(
          await setup.runs.consumeDecision(await setup.currentGuard(), secondDecision.decisionId),
        );
        await setup.stage(
          { kind: 'decision', decisionId: secondDecision.decisionId },
          'second-continuation',
        );
        const initial = createCompletion(setup.claim, setup.quiescence);
        const completion = createCompletion(setup.claim, setup.quiescence, {
          intent: { ...initial.intent, commandId: parseOrThrow(CommandIdCodec, identity) },
        });
        const completionGuard = await setup.currentGuard();
        const pending = unwrapReply(await setup.runs.commitOutcome(completionGuard, completion));
        expect(await setup.runs.commitOutcome(completionGuard, completion)).toEqual({
          kind: 'duplicate',
          value: pending,
        });
        expect((await setup.runs.readRun(setup.run.runId)).pendingIntents).toEqual([
          completion.intent,
        ]);
        const receipt = decodeReceipt({
          version: 2,
          commandId: identity,
          commandDigest: completion.intent.commandDigest,
          claim: setup.claim,
          acceptedWbsRevision: 'wbs-2',
          evidence: setup.quiescence.evidence,
        });
        const receiptGuard = await setup.currentGuard();
        const terminal = unwrapReply(await setup.runs.reconcileReceipt(receiptGuard, receipt));
        expect(await setup.runs.reconcileReceipt(receiptGuard, receipt)).toEqual({
          kind: 'duplicate',
          value: terminal,
        });
        const before = await setup.runs.readRun(setup.run.runId);
        const history = await setup.runs.readExecutionHistory(
          setup.run.runId,
          setup.admission.attemptId,
        );
        expect<readonly string[]>([...before.consumedDecisionIds].sort()).toEqual(
          [identity, 'second-decision'].sort(),
        );
        expect(
          [...before.decisions].sort((left, right) =>
            left.decisionId.localeCompare(right.decisionId),
          ),
        ).toEqual(
          [decision, secondDecision].sort((left, right) =>
            left.decisionId.localeCompare(right.decisionId),
          ),
        );
        expect(before.receipts).toEqual([receipt]);
        expect(
          history.executions.find((execution) => execution.command.commandId === identity)?.command,
        ).toEqual(command);
        expect(history.executions.map((execution) => execution.reply.attempt.revision)).toEqual([
          1, 2, 3, 4, 5, 6, 8, 9, 11,
        ]);
        expect(history.consumptions.map((consumption) => consumption.reply.revision)).toEqual([
          7, 10,
        ]);
        expect(
          history.consumptions.map((consumption) => [
            consumption.decisionId,
            consumption.wait.correlationKey,
          ]),
        ).toEqual<unknown>([
          [identity, identity],
          ['second-decision', 'second-correlation'],
        ]);
        if (provider !== 'memory') {
          await fixture.stores.close();
          const reopened = await fixture.reopen();
          expect(await reopened.runs.readRun(setup.run.runId)).toEqual(before);
          expect(
            await reopened.runs.readExecutionHistory(setup.run.runId, setup.admission.attemptId),
          ).toEqual(history);
        }
      } finally {
        await fixture.close();
      }
    });

for (const fault of ['suppressed used marker', 'reset marker'] as const)
  test(`applied renewal refuses ${fault} independently`, async () => {
    const fixture = await createIdentityFixture();
    const database = new Database(fixture.options.path);
    try {
      const ownership = unwrapReply(
        await fixture.stores.runs.acquireOwnership(ownerId('owner'), 0),
      );
      const before = database.query('SELECT * FROM run_meta').all();
      database.run(
        fault === 'suppressed used marker'
          ? 'CREATE TRIGGER lose_usage BEFORE UPDATE ON run5_usage BEGIN SELECT RAISE(IGNORE); END'
          : 'CREATE TRIGGER lose_usage AFTER UPDATE ON run5_usage WHEN NEW.used=1 BEGIN UPDATE run5_usage SET used=0; END',
      );
      fixture.options.clock.advance(1);
      await rejects(
        fixture.stores.runs.renewOwnership(ownership),
        /identity usage marker was not updated/,
      );
      expect(database.query('SELECT * FROM run_meta').all()).toEqual(before);
      expect(database.query('SELECT used FROM run5_usage').get()).toEqual({ used: 1 });
    } finally {
      database.close();
      await fixture.close();
    }
  });

for (const fault of ['absent', 'invalid', 'extra'] as const)
  test(`public manifest read refuses ${fault} usage marker`, async () => {
    const fixture = await createIdentityFixture();
    const database = new Database(fixture.options.path);
    try {
      const ownership = unwrapReply(
        await fixture.stores.runs.acquireOwnership(ownerId('owner'), 0),
      );
      const manifest = createManifest();
      unwrapReply(await fixture.stores.runs.retainManifest(ownership, manifest));
      database.run('PRAGMA ignore_check_constraints=ON');
      if (fault === 'absent') database.run('DELETE FROM run5_usage');
      if (fault === 'invalid') database.run('UPDATE run5_usage SET used=2');
      if (fault === 'extra') database.run('INSERT INTO run5_usage VALUES (2,0)');
      await rejects(fixture.stores.runs.readManifest(manifest.digest));
    } finally {
      database.close();
      await fixture.close();
    }
  });

test('SQLite retains exact bounded admissions and decoded occurrence ordering as memory', async () => {
  const fixture = await createIdentityFixture('sqlite', boundedIdentities.length);
  const memory = createMemoryStores(fixture.options);
  try {
    const snapshots = [];
    for (const stores of [memory, fixture.stores]) {
      const ownership = unwrapReply(await stores.runs.acquireOwnership(ownerId('owner'), 0));
      unwrapReply(await stores.runs.retainManifest(ownership, createManifest()));
      const run = createRun();
      unwrapReply(await stores.runs.createRun(ownership, run));
      for (const [index, identity] of boundedIdentities.entries()) {
        const admission = decodeAdmission({
          attemptId: identity,
          identity: {
            version: 1,
            runId: run.runId,
            occurrenceId: identity,
            operationKey: 'operation',
          },
          ordinal: 1,
        });
        const guard = { ownership, runId: run.runId, expectedRevision: index };
        const attempt = unwrapReply(await stores.runs.admitAttempt(guard, admission));
        expect(await stores.runs.admitAttempt(guard, admission)).toEqual({
          kind: 'duplicate',
          value: attempt,
        });
        expect<string>(attempt.attemptId).toBe(identity);
        expect(attempt.identity).toEqual<unknown>({
          version: 1,
          runId: run.runId,
          occurrenceId: identity,
          operationKey: 'operation',
        });
      }
      const snapshot = await stores.runs.readRun(run.runId);
      expect<readonly string[]>(
        snapshot.attempts.map((attempt) => attempt.attemptId).sort(),
      ).toEqual([...boundedIdentities].sort());
      snapshots.push(snapshot);
    }
    const expected = snapshots.at(0);
    if (expected === undefined) throw new Error('memory snapshot missing');
    const actual = snapshots.at(1);
    if (actual === undefined) throw new Error('SQLite snapshot missing');
    expect(actual.attempts).toEqual(
      [...expected.attempts].sort(
        (left, right) =>
          left.identity.occurrenceId.localeCompare(right.identity.occurrenceId) ||
          left.ordinal - right.ordinal,
      ),
    );
    if (expected.version !== 4 || actual.version !== 3)
      throw new Error('expected current memory and genuine5 SQLite snapshots');
    const { version: memoryVersion, writeObligations, writeReceipts, ...memorySnapshot } = expected;
    const { version: sqliteVersion, ...sqliteSnapshot } = actual;
    expect({ version: memoryVersion, writeObligations, writeReceipts }).toEqual({
      version: 4,
      writeObligations: [],
      writeReceipts: [],
    });
    expect(sqliteVersion).toBe(3);
    expect(Object.hasOwn(actual, 'writeObligations')).toBe(false);
    expect(Object.hasOwn(actual, 'writeReceipts')).toBe(false);
    expect({ ...sqliteSnapshot, attempts: [] }).toEqual({ ...memorySnapshot, attempts: [] });
    await fixture.stores.close();
    const reopened = await fixture.reopen();
    expect(await reopened.runs.readRun(createRun().runId)).toEqual(actual);
  } finally {
    await memory.close();
    await fixture.close();
  }
});

test('public manifest read refuses extra successor runtime counter marker', async () => {
  const fixture = await createIdentityFixture();
  const database = new Database(fixture.options.path);
  try {
    const ownership = unwrapReply(await fixture.stores.runs.acquireOwnership(ownerId('owner'), 0));
    const manifest = createManifest();
    unwrapReply(await fixture.stores.runs.retainManifest(ownership, manifest));
    database.run('PRAGMA ignore_check_constraints=ON');
    database.run('INSERT INTO run5_runtime_format VALUES (2,0,0,0)');
    await rejects(
      fixture.stores.runs.readManifest(manifest.digest),
      /corrupt runtime count marker/,
    );
  } finally {
    database.close();
    await fixture.close();
  }
});

test('encoded completion ordering cannot admit a collision across two completed attempts', async () => {
  const fixture = await createIdentityFixture();
  try {
    const ownership = unwrapReply(await fixture.stores.runs.acquireOwnership(ownerId('owner'), 0));
    const completed = [];
    for (const identity of ['\0', 'A']) {
      const setup = await fixture.prepareTurn(ownership, identity);
      const initial = createCompletion(setup.claim, setup.quiescence);
      const completion = createCompletion(setup.claim, setup.quiescence, {
        intent: { ...initial.intent, commandId: parseOrThrow(CommandIdCodec, identity) },
      });
      unwrapReply(await setup.runs.commitOutcome(await setup.currentGuard(), completion));
      completed.push({ setup, completion });
    }
    const first = completed.at(0);
    const second = completed.at(1);
    if (first === undefined || second === undefined) throw new Error('missing completed fixtures');
    for (const [own, other] of [
      [first, second],
      [second, first],
    ] as const) {
      const before = await own.setup.runs.readRun(own.setup.run.runId);
      const collision = createCompletion(own.setup.claim, own.setup.quiescence, {
        intent: { ...own.completion.intent, commandId: other.completion.intent.commandId },
      });
      expect(await own.setup.runs.commitOutcome(await own.setup.currentGuard(), collision)).toEqual(
        { kind: 'refused', reason: 'identity_conflict' },
      );
      expect(await own.setup.runs.readRun(own.setup.run.runId)).toEqual(before);
    }
  } finally {
    await fixture.close();
  }
});
