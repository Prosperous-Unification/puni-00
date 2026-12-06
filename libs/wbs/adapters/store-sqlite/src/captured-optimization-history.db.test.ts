import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { deserialize } from 'node:v8';

import {
  decodeOptimizedResult,
  encodeOptimizedResult,
} from '@wbs/contracts/solver/optimized-result';
import type { OptimizedScheduleAsk } from '@wbs/core';
import { encodeSchedule } from '@wbs/domain';
import { describe, expect, it } from 'bun:test';

import { capturedOptimizationReaderOf } from './captured-optimization-reader';
import { hasSqliteTransaction, openConnection, openDatabase } from './db';
import { runMigrations } from './migrate';
import { readOptimizedPair } from './optimized-schedule-cache';
import { scheduleInputHash } from './schedule-input-hash';
import {
  applyHistoricalCatalogueFixture,
  seedHistoricalStepSurvivor,
} from './testing/historical-catalogue';

interface Publication {
  input_hash: string;
  objective: string;
  contract_version: string;
  budget_ms: number;
  generation: number;
  status: string;
  failure_reason: string | null;
}

interface Archive {
  ledgerEntries: number;
  producer: { file: string; sha256: string; variant: string };
  database: { file: string; sha256: string; gzipSha256: string };
  ask: { encoding: string; bytes: string; sha256: string; inputHash: string };
  capture: {
    workPackageId: string;
    stepId: string;
    organizationId: string;
    published: (Publication & { sha256: string })[];
  };
}

function sha256(bytes: Uint8Array | string) {
  return new Bun.CryptoHasher('sha256').update(bytes).digest('hex');
}

function publicationEvidence(db: ReturnType<typeof openDatabase>, workPackageId: string) {
  return db
    .query<Publication & { result_json: string }, [string]>(
      'SELECT input_hash,objective,contract_version,budget_ms,generation,status,failure_reason,result_json FROM optimized_schedule_cache WHERE work_package_id=? ORDER BY objective',
    )
    .all(workPackageId)
    .map(({ result_json, ...row }) => ({ ...row, sha256: sha256(result_json) }));
}

const MIGRATIONS = new URL('../../../../../apps/wbs/be-01/drizzle', import.meta.url).pathname;

const SURVIVOR = '00000000-0000-4000-8000-000000000001';
const RETIRED = '0f269414-e68d-4e77-a34f-5930b925e47d';
const VARIANTS = ['person', 'capacity'] as const;
const OLD_CONTRACT = '19+0.4.0';
const CURRENT_CONTRACT = '20+0.4.0';
const BUDGET = 60_000;

async function fixture(variant: (typeof VARIANTS)[number], rivalOnIdentity?: () => void) {
  const fixtures = new URL('./testing/fixtures/', import.meta.url);
  const archive = (await Bun.file(
    new URL('legacy-captured-optimization-' + variant + '.json', fixtures),
  ).json()) as Archive;
  expect(archive.producer.variant).toBe(variant);
  const producer = await Bun.file(new URL(archive.producer.file, fixtures)).bytes();
  expect(sha256(producer)).toBe(archive.producer.sha256);
  const compressed = await Bun.file(new URL(archive.database.file, fixtures)).bytes();
  expect(sha256(compressed)).toBe(archive.database.gzipSha256);
  const databaseBytes = Bun.gunzipSync(compressed);
  expect(sha256(databaseBytes)).toBe(archive.database.sha256);
  expect(archive.ask.encoding).toBe('v8.base64');
  const askBytes = Buffer.from(archive.ask.bytes, 'base64');
  expect(sha256(askBytes)).toBe(archive.ask.sha256);
  const ask = deserialize(askBytes) as OptimizedScheduleAsk;
  expect(ask.workPackageId).toBe(archive.capture.workPackageId);
  expect(scheduleInputHash(ask.input)).toBe(archive.ask.inputHash);
  const directory = mkdtempSync(join(tmpdir(), 'optimized-history-'));
  const database = join(directory, 'fixture.sqlite');
  try {
    writeFileSync(database, databaseBytes);
    const original = openDatabase(database);
    try {
      expect(original.query('SELECT name FROM __drizzle_migrations').all()).toHaveLength(
        archive.ledgerEntries,
      );
      expect(publicationEvidence(original, ask.workPackageId)).toEqual(archive.capture.published);
    } finally {
      original.close();
    }
    seedHistoricalStepSurvivor(database, ask.workPackageId, archive.capture.stepId, SURVIVOR);
    expect(applyHistoricalCatalogueFixture(database, directory, {}).rows).toEqual([
      {
        kind: 'shared_code_identical',
        organizationId: archive.capture.organizationId,
        code: 'qa',
        survivorStepId: SURVIVOR,
        stepIds: [SURVIVOR, archive.capture.stepId],
      },
    ]);
    runMigrations(database, MIGRATIONS);
    const migrated = openDatabase(database);
    try {
      expect(publicationEvidence(migrated, ask.workPackageId)).toEqual(archive.capture.published);
    } finally {
      migrated.close();
    }
  } catch (error) {
    rmSync(directory, { recursive: true, force: true });
    throw error;
  }
  const statements: { cache: boolean; identity: boolean; snapshot: boolean }[] = [];
  const connection = openConnection(database, {
    logQuery(query) {
      const cache = query.includes('optimized_schedule_cache');
      const identity = query.includes('step_identity_history');
      if (cache || identity)
        statements.push({ cache, identity, snapshot: hasSqliteTransaction(connection.db) });
      if (identity && query.includes('FROM step_identity_history')) rivalOnIdentity?.();
    },
  });
  const raw = openDatabase(database);
  const read = (contractVersion = OLD_CONTRACT) =>
    capturedOptimizationReaderOf(connection.db, {
      budgetMs: BUDGET,
      now: () => 100,
      contractVersion,
    })(ask);
  const captured = () =>
    readOptimizedPair(connection.db, {
      workPackageId: ask.workPackageId,
      inputHash: scheduleInputHash(ask.input),
      contractVersion: OLD_CONTRACT,
      budgetMs: BUDGET,
    });
  const rows = () =>
    raw
      .query<{ input_hash: string }, [string]>(
        `select objective, input_hash, contract_version, budget_ms, generation, status, result_json, failure_reason
     from optimized_schedule_cache where work_package_id=? order by objective`,
      )
      .all(ask.workPackageId);
  const close = () => {
    raw.close();
    connection.close();
    rmSync(directory, { recursive: true, force: true });
  };
  return { ask, raw, read, captured, rows, close, statements };
}

describe('captured optimizer Step history', () => {
  for (const variant of VARIANTS) {
    it(
      'projects the survivor and ' + variant + ' predecessor from unchanged published bytes',
      async () => {
        const archived = await fixture(variant);
        try {
          const before = archived.rows();
          const captured = archived.captured();
          archived.statements.length = 0;
          const read = archived.read();
          expect(read).toMatchObject({
            contractVersion: OLD_CONTRACT,
            budgetMs: BUDGET,
            generation: 1,
            variants: {
              pri: { state: 'ready', proof: 'proven' },
              time: { state: 'ready', proof: 'proven' },
            },
          });
          expect(read.inputHash).toBe(before[0]?.input_hash);
          for (const objective of ['pri', 'time'] as const) {
            const schedule = read.schedules[objective];
            if (!schedule) throw new Error('the genuine archive did not produce a schedule');
            const slices = [...schedule.slices];
            expect(slices.some(([, slice]) => slice.stepId === RETIRED)).toBe(false);
            const survivors = slices.filter(([, slice]) => slice.stepId === SURVIVOR);
            expect(survivors).toHaveLength(2);
            expect(survivors.every(([key]) => key.endsWith('\u0000' + SURVIVOR))).toBe(true);
            const predecessors = slices.flatMap(([, slice]) =>
              variant === 'person'
                ? (slice.resourcePredecessorId ?? [])
                : slice.capacityPredecessorIds,
            );
            expect(predecessors).toHaveLength(1);
            const [predecessor] = predecessors;
            expect(predecessor.endsWith('\u0000' + SURVIVOR)).toBe(true);
            expect(schedule.slices.has(predecessor)).toBe(true);
            expect(JSON.stringify(encodeSchedule(schedule))).not.toContain(RETIRED);
          }
          expect(archived.rows()).toEqual(before);
          expect(archived.statements.some(({ cache }) => cache)).toBe(true);
          expect(archived.statements.some(({ identity }) => identity)).toBe(true);
          expect(archived.statements.every(({ snapshot }) => snapshot)).toBe(true);
          expect(archived.captured()).toEqual(captured);
          for (const outcome of Object.values(captured)) {
            if (outcome.kind !== 'ok')
              throw new Error('captured archive did not retain both outcomes');
            expect(
              [...outcome.result.schedule.slices.values()].some(
                (slice) => slice.stepId === RETIRED,
              ),
            ).toBe(true);
          }

          archived.statements.length = 0;
          const current = archived.read(CURRENT_CONTRACT);
          expect(current.inputHash).toBe(read.inputHash);
          expect(current.generation).toBeNull();
          expect(current.variants).toEqual({ pri: { state: 'idle' }, time: { state: 'idle' } });
          expect(current.schedules).toEqual({ pri: null, time: null });
          expect(archived.statements.some(({ identity }) => identity)).toBe(false);
        } finally {
          archived.close();
        }
      },
    );
  }

  it('uses the outcome snapshot even when a rival changes Step history during the read', async () => {
    let rival: ReturnType<typeof openDatabase> | undefined;
    let rivalCommits = 0;
    const archived = await fixture('person', () => {
      if (rivalCommits !== 0) return;
      if (rival === undefined) throw new Error('test did not prepare the rival writer');
      const mutation = rival.run('delete from step_identity_history where old_step_id=?', [
        RETIRED,
      ]);
      expect(mutation.changes).toBe(1);
      rivalCommits++;
    });
    try {
      rival = archived.raw;
      const before = archived.rows();
      const schedule = archived.read().schedules.pri;
      if (!schedule) throw new Error('the genuine archive did not produce a schedule');
      expect(rivalCommits).toBe(1);
      expect([...schedule.slices.values()].some((slice) => slice.stepId === SURVIVOR)).toBe(true);
      expect([...schedule.slices.values()].some((slice) => slice.stepId === RETIRED)).toBe(false);
      const later = archived.read().schedules.pri;
      if (!later) throw new Error('the archive lost the preexisting publication');
      expect([...later.slices.values()].some((slice) => slice.stepId === RETIRED)).toBe(true);
      expect(archived.rows()).toEqual(before);
    } finally {
      archived.close();
    }
  });

  it.each([...VARIANTS])(
    'refuses a missing %s predecessor that a Step alias would invent',
    async (variant) => {
      const archived = await fixture(variant);
      try {
        const captured = archived.raw
          .query<{ result_json: string }, [string]>(
            "SELECT result_json FROM optimized_schedule_cache WHERE work_package_id=? AND objective='pri'",
          )
          .get(archived.ask.workPackageId);
        if (captured === null)
          throw new Error('the genuine archive did not produce a priority row');
        const outcome = decodeOptimizedResult(JSON.parse(captured.result_json));
        const slices = new Map(outcome.schedule.slices);
        const dependency = [...slices].find(([, slice]) =>
          variant === 'person'
            ? slice.resourcePredecessorId !== null
            : slice.capacityPredecessorIds.length > 0,
        );
        if (dependency === undefined) throw new Error('the genuine archive has no predecessor');
        const [key, slice] = dependency;
        const predecessor =
          variant === 'person' ? slice.resourcePredecessorId : slice.capacityPredecessorIds.at(0);
        if (!predecessor?.endsWith(RETIRED))
          throw new Error('the genuine predecessor does not name the retired Step');
        const unrecorded = predecessor.slice(0, -RETIRED.length) + SURVIVOR;
        expect(slices.has(predecessor)).toBe(true);
        expect(slices.has(unrecorded)).toBe(false);
        slices.set(key, {
          ...slice,
          ...(variant === 'person'
            ? { resourcePredecessorId: unrecorded }
            : { capacityPredecessorIds: [unrecorded] }),
        });
        archived.raw.run(
          "UPDATE optimized_schedule_cache SET result_json=? WHERE work_package_id=? AND objective='pri'",
          [
            JSON.stringify(
              encodeOptimizedResult({ ...outcome, schedule: { ...outcome.schedule, slices } }),
            ),
            archived.ask.workPackageId,
          ],
        );
        const before = archived.rows();
        expect(() => archived.read()).toThrow(/step_identity_slice_predecessor/);
        expect(archived.rows()).toEqual(before);
      } finally {
        archived.close();
      }
    },
  );

  it('refuses a forced collapse of two distinct recorded slices without modifying the injected rows', async () => {
    const archived = await fixture('capacity');
    try {
      const injectedAlias = '00000000-0000-4000-8000-000000000002';
      const captured = archived.raw
        .query<{ result_json: string }, [string]>(
          "select result_json from optimized_schedule_cache where work_package_id=? and objective='pri'",
        )
        .get(archived.ask.workPackageId);
      if (!captured) throw new Error('the genuine archive did not produce a priority row');
      const outcome = decodeOptimizedResult(JSON.parse(captured.result_json));
      const merged = [...outcome.schedule.slices.values()].find(
        (slice) => slice.stepId === RETIRED,
      );
      if (!merged) throw new Error('the selected fixture never mentioned the retired Step');
      const slices = new Map(outcome.schedule.slices);
      slices.set(merged.workItemId + '\u0000' + injectedAlias, {
        ...merged,
        stepId: injectedAlias,
      });
      // The corruption is deliberate. Actual solver archives only contain distinct resolved slices.
      archived.raw.run('insert into step_identity_history values (?, ?, ?)', [
        injectedAlias,
        SURVIVOR,
        1,
      ]);
      archived.raw.run(
        "update optimized_schedule_cache set result_json=? where work_package_id=? and objective='pri'",
        [
          JSON.stringify(
            encodeOptimizedResult({ ...outcome, schedule: { ...outcome.schedule, slices } }),
          ),
          archived.ask.workPackageId,
        ],
      );
      const before = archived.rows();
      expect(() => archived.read()).toThrow(/step_identity_collision/);
      expect(archived.rows()).toEqual(before);
    } finally {
      archived.close();
    }
  });
});
