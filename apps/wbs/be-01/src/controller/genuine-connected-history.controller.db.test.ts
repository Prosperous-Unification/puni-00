import { copyFileSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { compareSavedPlans, readSavedPlan, validateSchema } from '@wbs/contracts';
import { readSavedConnectedScheduleBody } from '@wbs/domain';
import { openDatabase } from '@wbs/store-sqlite/db';
import { runMigrations } from '@wbs/store-sqlite/migrate';
import { applyHistoricalCatalogueFixture } from '@wbs/store-sqlite/testing/historical-catalogue';
import { expect, test } from 'bun:test';

import { OrganizationHarness } from '../testing/organization-harness';

const fixtures = new URL(
  '../../../../../libs/wbs/adapters/store-sqlite/src/testing/fixtures/',
  import.meta.url,
);
const migrations = new URL('../../drizzle', import.meta.url).pathname;

interface OptimizationRow {
  objective: string;
  input_hash: string;
  contract_version: string;
  budget_ms: number;
  generation: number;
  status: string;
  failure_reason: string | null;
  result_json: string;
}

interface StoredBody {
  kind: string;
  bytes: string;
}

interface Archive {
  predecessor: string;
  migrations: number;
  producer: { file: string; sha256: string };
  archive: { file: string; gzipSha256: string; sha256: string };
  capture: {
    actor: string;
    organization: string;
    workPackageId: string;
    savedPlanId: string;
    upstreamStepId: string;
    downstreamStepId: string;
    input: { version: number; sha256: string };
    schedule: { version: number; sha256: string };
    outcomes: (Omit<OptimizationRow, 'result_json'> & { sha256: string })[];
  };
}

const sha256 = (bytes: Uint8Array | string) =>
  new Bun.CryptoHasher('sha256').update(bytes).digest('hex');

function storedRows(db: ReturnType<typeof openDatabase>, capture: Archive['capture']) {
  return {
    bodies: db
      .query<StoredBody, [string]>(
        'SELECT kind,bytes FROM saved_plan_body WHERE saved_plan_id=? ORDER BY kind',
      )
      .all(capture.savedPlanId),
    cache: db
      .query<OptimizationRow, [string]>(
        `SELECT objective,input_hash,contract_version,budget_ms,generation,status,failure_reason,result_json
      FROM optimized_schedule_cache WHERE work_package_id=? ORDER BY objective`,
      )
      .all(capture.workPackageId),
  };
}

test('compares an original optimized connected saved plan after merging its Step identities', async () => {
  const fixture = (await Bun.file(
    new URL('legacy-connected-captured-schedule.json', fixtures),
  ).json()) as Archive;
  const { capture } = fixture;
  expect(fixture.predecessor).toBe('8c9b223a226b12ef62c5f47ff35b3d47ab15e012');
  const producer = await Bun.file(new URL(fixture.producer.file, fixtures)).bytes();
  const compressed = await Bun.file(new URL(fixture.archive.file, fixtures)).bytes();
  const bytes = Bun.gunzipSync(compressed);
  expect(sha256(producer)).toBe(fixture.producer.sha256);
  expect(sha256(compressed)).toBe(fixture.archive.gzipSha256);
  expect(sha256(bytes)).toBe(fixture.archive.sha256);

  const folder = mkdtempSync(join(tmpdir(), 'connected-saved-history-'));
  const path = join(folder, 'historical.db');
  let mounted: OrganizationHarness | undefined;
  try {
    writeFileSync(path, bytes);
    const predecessor = openDatabase(path);
    const original = (() => {
      try {
        expect(predecessor.query('SELECT name FROM __drizzle_migrations').all()).toHaveLength(
          fixture.migrations,
        );
        return storedRows(predecessor, capture);
      } finally {
        predecessor.close();
      }
    })();
    expect(
      original.cache.map(({ result_json, ...row }) => ({ ...row, sha256: sha256(result_json) })),
    ).toEqual(capture.outcomes);
    expect(
      original.cache.map(({ objective, contract_version, status }) => ({
        objective,
        contract_version,
        status,
      })),
    ).toEqual([
      { objective: 'pri', contract_version: '19+0.4.0', status: 'ok' },
      { objective: 'time', contract_version: '19+0.4.0', status: 'ok' },
    ]);
    const capturedBody = original.bodies.find(({ kind }) => kind === 'schedule');
    if (capturedBody === undefined) throw new Error('Historical Source omitted the schedule body');
    const captured = readSavedConnectedScheduleBody(JSON.parse(capturedBody.bytes));
    const stage = captured.connection.stages.at(-1);
    if (stage?.variants?.pri.state !== 'ready' || stage.variants.time.state !== 'ready')
      throw new Error('Historical Source omitted a ready connected variant');
    const { pri, time } = stage.variants;
    expect(stage.workPackageId).toBe(capture.workPackageId);
    for (const candidate of [pri.candidate, time.candidate]) {
      const { stageBytes, ...identity } = candidate.question;
      const row = original.cache.find(({ objective }) => objective === identity.objective);
      if (row === undefined) throw new Error('Historical Source omitted the published objective');
      const published = JSON.parse(row.result_json) as {
        identity: unknown;
        response: { offsets: Record<string, number>; status: string };
      };
      expect(published.identity).toEqual(identity);
      expect(published.response.status).toBe('feasible');
      expect(sha256(stageBytes)).toBe(identity.inputHash);
      expect(
        candidate.starts.some(([key]) => key.endsWith('\u0000' + capture.downstreamStepId)),
      ).toBe(true);
      expect(
        Object.fromEntries(candidate.starts.map(([key, start]) => [key, start * identity.quantum])),
      ).toEqual(published.response.offsets);
    }
    const report = applyHistoricalCatalogueFixture(path, folder, {});
    const merge = report.rows.find(
      (row) => row.kind === 'shared_code_identical' && row.code === 'dev',
    );
    expect(merge).toMatchObject({
      kind: 'shared_code_identical',
      organizationId: capture.organization,
      survivorStepId: capture.upstreamStepId,
      stepIds: [capture.downstreamStepId, capture.upstreamStepId],
    });
    runMigrations(path, migrations);

    let solverLaunches = 0;
    const harness = OrganizationHarness.openComposedWith({
      withOptimizer: true,
      solverVersion: '0.4.0',
      migrate: (copy) => {
        copyFileSync(path, copy);
      },
      spawn: () => {
        solverLaunches += 1;
        return Promise.reject(new Error('Historical comparison tried to start a solver'));
      },
    });
    mounted = harness;
    expect(storedRows(harness.sqlite, capture)).toEqual(original);
    await harness.signIn(capture.actor);
    harness.bind(capture.actor, capture.organization);
    const readPath = '/api/saved-plans/' + capture.savedPlanId;
    const read = await harness.call(capture.actor, 'GET', readPath);
    expect(read.status).toBe(200);
    const decoded = await validateSchema(readSavedPlan.responses[0].schema, read.body);
    if (decoded.issues !== undefined)
      throw new Error('Historical read did not satisfy its response contract');
    const { input, schedule } = decoded.value.savedPlan;
    if (!schedule.present) throw new Error('Historical schedule is absent');
    expect({ version: input.schemaVersion, sha256: sha256(input.bytes) }).toEqual(capture.input);
    expect({ version: schedule.body.schemaVersion, sha256: sha256(schedule.body.bytes) }).toEqual(
      capture.schedule,
    );
    expect([
      { kind: 'input', bytes: input.bytes },
      { kind: 'schedule', bytes: schedule.body.bytes },
    ]).toEqual(original.bodies);
    expect(schedule.body.bytes).toContain(capture.downstreamStepId);

    const comparison = await harness.call(
      capture.actor,
      'GET',
      `/api/work-packages/${capture.workPackageId}/saved-plans/compare?left=${capture.savedPlanId}&right=current`,
    );
    expect(comparison.status).toBe(200);
    const checked = await validateSchema(compareSavedPlans.responses[0].schema, comparison.body);
    if (checked.issues !== undefined)
      throw new Error('Historical comparison did not satisfy its response contract');
    const { diff } = checked.value;
    // An alias alone is immaterial. The captured ready result and current idle question are different.
    expect(diff.input).toEqual([]);
    const fields = new Map(diff.schedule.map(({ path, left, right }) => [path, [left, right]]));
    expect([
      fields.get('schedule.body.connection.stages[1].observation.contractVersion'),
      fields.get('schedule.body.connection.stages[1].variants.pri.state'),
      fields.get('schedule.body.connection.stages[1].variants.time.state'),
    ]).toEqual([
      ['19+0.4.0', '20+0.4.0'],
      ['ready', 'idle'],
      ['ready', 'idle'],
    ]);
    expect(diff.schedule.map(({ path }) => path)).toEqual(
      [
        'observation.contractVersion',
        'selected',
        'variants.pri.candidate',
        'variants.pri.decision',
        'variants.pri.proof',
        'variants.pri.state',
        'variants.time.candidate',
        'variants.time.decision',
        'variants.time.proof',
        'variants.time.state',
      ].map((field) => 'schedule.body.connection.stages[1].' + field),
    );
    expect(solverLaunches).toBe(0);
    expect(storedRows(harness.sqlite, capture)).toEqual(original);

    const update = harness.sqlite.query(
      "UPDATE saved_plan_body SET bytes=? WHERE saved_plan_id=? AND kind='schedule'",
    );
    expect(update.run(schedule.body.bytes + ' ', capture.savedPlanId).changes).toBe(1);
    const corrupt = await harness.call(capture.actor, 'GET', readPath);
    expect(corrupt).toMatchObject({
      status: 422,
      body: { error: 'corrupt', refusal: { reason: 'body_hash_mismatch', body: 'schedule' } },
    });
    expect(update.run(schedule.body.bytes, capture.savedPlanId).changes).toBe(1);
    expect(await harness.call(capture.actor, 'GET', readPath)).toEqual(read);
    expect(storedRows(harness.sqlite, capture)).toEqual(original);
  } finally {
    try {
      await mounted?.closeComposed();
    } finally {
      rmSync(folder, { recursive: true, force: true });
    }
  }
});
