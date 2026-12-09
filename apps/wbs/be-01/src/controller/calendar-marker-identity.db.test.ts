import { openReadOnlyConnection as openPackageObservationConnection } from '@wbs/store-sqlite/db';
import { NO_BOUND_ORGANIZATION } from '@wbs/store-sqlite/organization-access';
import { refusingSavedCurrentCapture } from '@wbs/store-sqlite/saved-current-capture';
import { SqliteWorkPackageObservation } from '@wbs/store-sqlite/work-package-observation';

import { refusingPlanExports } from '../testing/plan-export-fixture';
import { seedLegacyProject } from '../testing/project-fixture';
const PROJECT_ID = 'http-fixture-parent';
import { readFileSync } from 'node:fs';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { clockOf } from '@wbs/core';
import { LEGACY_EDIT_ADMISSION } from '@wbs/core';
import { CalendarMarkerService } from '@wbs/core/module/calendar-marker/calendar-marker.resource';
import { StepService } from '@wbs/core/module/step/step.resource';
import { WorkItemService } from '@wbs/core/module/work-item/work-item.resource';
import { WorkPackageService } from '@wbs/core/module/work-package/work-package.resource';
import { INACTIVE_EXTERNAL_DEPENDENCIES } from '@wbs/core/ports/external-dependency-authoring';
import { AuthService } from '@wbs/core/service/auth.service';
import { createLocalDependencyContext } from '@wbs/core/service/dependency-context';
import { testStepParallels } from '@wbs/store-memory/testing/service-fixtures';
import { MeasureEstimateRepository } from '@wbs/store-sqlite/measure-estimate';
import { DemandRepository, ResourceCapacityRepository } from '@wbs/store-sqlite/resource';
import { StepBlockageRepository } from '@wbs/store-sqlite/step-blockage';
import { StepCatalogueRepository } from '@wbs/store-sqlite/step-catalogue';
import { StepNodeAttemptRepository } from '@wbs/store-sqlite/step-node-attempt';
import { StepParallelRepository } from '@wbs/store-sqlite/step-parallel';
import { TypedDependencyRepository } from '@wbs/store-sqlite/typed-dependency';
import { WorkItemBudgetRepository } from '@wbs/store-sqlite/work-item-budget';
import { afterEach, beforeEach, describe, expect, it } from 'bun:test';

import { buildApp } from '../app';
import { ActualRepository } from '../repository/actual';
import { CalendarMarkerRepository } from '../repository/calendar-marker';
import { CommandJournalRepository } from '../repository/command-journal';
import { openDrizzle } from '../repository/db';
import { DependencyRepository } from '../repository/dependency';
import { DirectoryRepository } from '../repository/directory';
import { EstimateRepository } from '../repository/estimate';
import { OPEN } from '../repository/gate';
import { StepRepository } from '../repository/step';
import { StepMeasureRepository } from '../repository/step-measure';
import { StepProgressRepository } from '../repository/step-progress';
import { UserRepository } from '../repository/user';
import { SubtreeRepository, WorkItemRepository } from '../repository/work-item';
import { WorkPackageRepository } from '../repository/work-package';
import { bunPasswordHasher, joseTokenCodec } from '../runtime/bun-runtime';
import { fastScheduler } from '../service/optimizer-wiring';
import { TEST_JWT_KEY } from '../testing/auth-fixture';
import { recordingBroadcaster } from '../testing/broadcast-fixture';
import { inMemoryCapacity, testCapacityService } from '../testing/capacity-fixture';
import { testClock } from '../testing/clock-fixture';
import { sqliteDependencyContext } from '../testing/dependency-graph-fixture';
import { bindDevQaFixture } from '../testing/dev-qa-fixture';
import { testDirectoryService } from '../testing/directory-fixture';
import {
  refusingEmailVerification,
  refusingInvitations,
  refusingJoinRequests,
  refusingTestEmailDelivery,
} from '../testing/email-verification-fixture';
import { testHistoryService } from '../testing/history-fixture';
import { testLoginThrottle } from '../testing/login-throttle-fixture';
import { refusingOnboarding } from '../testing/onboarding-fixture';
import {
  legacyOrganizationAccess,
  refusingDomains,
  refusingEnterpriseConnections,
  refusingMemberships,
  refusingRestoreApprovals,
} from '../testing/organization-access-fixture';
import { migrateOrganizationCatalogueFixture } from '../testing/organization-catalogue-fixture';
import { inMemoryPriorityBands, testPriorityBandService } from '../testing/priority-band-fixture';
import { refusingProjects } from '../testing/project-fixture';
import { testReplay } from '../testing/replay-fixture';
import { testSavedPlanService } from '../testing/saved-plan-fixture';
import { refusingSpaceRead, refusingSpaces } from '../testing/space-fixture';
import { refusingWorkPackageAddressSearch } from '../testing/work-package-address-search-fixture';
import { refusingWorkPackageRanks } from '../testing/work-package-rank-fixture';
import { testWrites } from '../testing/writes-fixture';

/** The day the seeded plan starts on — a Monday, so the span opens on a workday. */
const START_DATE = '2026-08-17';

/**
 * The five dates the markers land on, all **inside** the seeded plan's span.
 *
 * A marker outside the span would be a weaker fixture in exactly the direction
 * that matters: the projection this file compares is built from dates, and a
 * marker the plan's own window never reaches is one a naive fold could ignore
 * for free. Two of the five (`2026-08-22`, `2026-08-23`) are the first weekend,
 * because a weekend day is the one axis position the schedule already treats
 * specially and so the likeliest place for a fold to be mistaken for a
 * calendar rule.
 */
const MARKER_DATES = ['2026-08-18', '2026-08-20', '2026-08-22', '2026-08-23', '2026-08-25'];

/** The estimate every seeded row carries, so the span is workdays wide and not a point. */
const DAYS = { optimistic: 1, realistic: 2, pessimistic: 3 };

describe('the schedule identity guarantee', () => {
  let dir: string;
  let app: ReturnType<typeof buildApp>;

  // One Drizzle connection records both the marker writes and the subsequent schedule read.
  const statements: string[] = [];

  const as = (path: string, token: string, init: { method?: string; body?: string } = {}) =>
    app.handle(
      new Request(`http://localhost${path}`, {
        ...init,
        headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json' },
      }),
    );

  beforeEach(async () => {
    dir = mkdtempSync(join(tmpdir(), 'wbs-marker-identity-'));
    const dbPath = join(dir, 'test.db');
    migrateOrganizationCatalogueFixture(dbPath);
    seedLegacyProject(dbPath, 'http-fixture-legacy', PROJECT_ID);
    statements.length = 0;
    const db = openDrizzle(dbPath, {
      logQuery(query) {
        statements.push(query);
      },
    });
    const users = new UserRepository(db, OPEN);
    const author = await users.create(
      { id: 'calendar-author', username: 'calendar-author', passwordHash: null, createdAt: 1 },
      { at: 1, by: 'calendar-author' },
    );
    if (author === null) throw new Error('calendar catalogue author already exists');
    await bindDevQaFixture(
      new StepCatalogueRepository(db, OPEN, 'owned'),
      'http-fixture-legacy',
      PROJECT_ID,
      { at: 1, by: author.id },
    );
    const broadcast = recordingBroadcaster();

    const workPackages = new WorkPackageRepository(db, OPEN);

    const writing = {
      workPackages: new WorkPackageService({
        dependencyContext: sqliteDependencyContext(db, workPackages),
        clock: testClock,
        workPackages,
        broadcast,
      }),
      steps: new StepService({
        dependencyContext: sqliteDependencyContext(db, workPackages),
        clock: testClock,
        workPackages,
        steps: new StepRepository(db, OPEN),
        broadcast,
      }),
      workItems: new WorkItemService({
        dependencyContext: createLocalDependencyContext({
          workPackages: workPackages,
          workItems: new WorkItemRepository(db, OPEN),
          estimates: new EstimateRepository(db, OPEN),
          dependencies: new DependencyRepository(db, OPEN),
          typedDependencies: new TypedDependencyRepository(db, OPEN),
        }),
        externalDependencyAuthoring: INACTIVE_EXTERNAL_DEPENDENCIES,
        admission: LEGACY_EDIT_ADMISSION,
        scheduler: fastScheduler,
        clock: testClock,
        workItems: new WorkItemRepository(db, OPEN),
        workPackages,
        estimates: new EstimateRepository(db, OPEN),
        actuals: new ActualRepository(db, OPEN),
        measures: new StepMeasureRepository(db, OPEN),
        measureEstimates: new MeasureEstimateRepository(db, OPEN),
        budgets: new WorkItemBudgetRepository(db, OPEN),
        progress: new StepProgressRepository(db, OPEN),
        attempts: new StepNodeAttemptRepository(db, OPEN),
        blockages: new StepBlockageRepository(db, OPEN),
        stepParallels: new StepParallelRepository(db, OPEN),
        dependencies: new DependencyRepository(db, OPEN),
        typedDependencies: new TypedDependencyRepository(db, OPEN),
        directory: new DirectoryRepository(db, OPEN),
        capacity: inMemoryCapacity(),
        demands: new DemandRepository(db, OPEN),
        resourceCapacity: new ResourceCapacityRepository(db, OPEN),
        priorityBands: inMemoryPriorityBands(),
        subtrees: new SubtreeRepository(db, OPEN),
        journal: new CommandJournalRepository(db, OPEN),
        broadcast,
      }),
      directory: testDirectoryService(),
      capacity: testCapacityService(),
      priorityBands: testPriorityBandService(),
      // The real store and the real service, because the claim is about what a
      // marker write does to the database the schedule is read from. A double
      // that never writes a row would make "nothing moved" true for the wrong
      // reason.
      stepParallels: testStepParallels(),
      calendarMarkers: new CalendarMarkerService({
        workPackages,
        broadcast,
        markers: new CalendarMarkerRepository(db, OPEN),
        clock: clockOf({ now: () => Date.now(), newId: () => crypto.randomUUID() }),
      }),
    };
    app = buildApp({
      projects: refusingProjects,
      planExports: refusingPlanExports,
      workPackageObservation: new SqliteWorkPackageObservation({
        currentCapture: refusingSavedCurrentCapture,
        openConnection: () => openPackageObservationConnection(dbPath),
        activeOrganizationOf: () => NO_BOUND_ORGANIZATION,
        now: () => testClock.now(),
      }),
      workPackageAddressSearch: refusingWorkPackageAddressSearch,
      organizations: legacyOrganizationAccess,
      memberships: refusingMemberships,
      sharedPeopleRestoreApprovals: refusingRestoreApprovals,
      domains: refusingDomains,
      enterpriseConnections: refusingEnterpriseConnections,
      emailVerification: refusingEmailVerification,
      invitations: refusingInvitations,
      joinRequests: refusingJoinRequests,
      spaces: refusingSpaces,
      spaceRead: refusingSpaceRead,
      workPackageRanks: refusingWorkPackageRanks,
      emailDelivery: refusingTestEmailDelivery,
      onboarding: refusingOnboarding,
      loginThrottle: testLoginThrottle(),
      clock: testClock,
      ...writing,
      appOrigin: 'http://localhost',
      auth: new AuthService({
        clock: testClock,
        users,
        tokens: joseTokenCodec(TEST_JWT_KEY),
        passwords: bunPasswordHasher,
      }),
      savedPlans: testSavedPlanService(),
      history: testHistoryService(),
      replay: testReplay().replay,
      admitDependencyClient: () => null,
      probeDatabase: () => 'ok',
      internalAuthSecret: 'x'.repeat(32),
      writes: testWrites(broadcast, writing),
      migrationsApplied: true,
    });
  });

  afterEach(() => {
    rmSync(dir, { recursive: true, force: true });
  });

  async function register(username: string): Promise<string> {
    const res = await app.handle(
      new Request('http://localhost/api/auth/register', {
        method: 'POST',
        headers: { origin: 'http://localhost', 'content-type': 'application/json' },
        body: JSON.stringify({ username, password: 'correct-horse' }),
      }),
    );
    return ((await res.json()) as { token: string }).token;
  }

  /** One plan-command batch of one, the only way to write to a plan. */
  async function command(token: string, workPackageId: string, step: object): Promise<string> {
    const res = await as(`/api/work-packages/${workPackageId}/commands`, token, {
      method: 'POST',
      body: JSON.stringify({ commands: [step] }),
    });
    if (res.status !== 200)
      throw new Error(`${JSON.stringify(step)} answered ${String(res.status)}`);
    const { results } = (await res.json()) as { results: { id?: string }[] };
    return results[0]?.id ?? '';
  }

  /** The whole projection, as the route answers it. */
  async function projection(
    token: string,
    workPackageId: string,
  ): Promise<Record<string, unknown>> {
    const res = await as(`/api/work-packages/${workPackageId}/work-items`, token);
    expect(res.status).toBe(200);
    return (await res.json()) as Record<string, unknown>;
  }

  /**
   * A work package on the calendar with two estimated, dependent rows — so the
   * projection under comparison carries real spans, real dates and a real
   * critical path rather than the degenerate `UNSCHEDULED` shape an
   * unestimated plan returns.
   */
  async function seed(token: string): Promise<string> {
    const created = await as('/api/work-packages', token, {
      method: 'POST',
      body: JSON.stringify({ projectId: PROJECT_ID, name: 'Rewire the shed' }),
    });
    const workPackageId = ((await created.json()) as { workPackage: { id: string } }).workPackage
      .id;

    const dated = await as(`/api/work-packages/${workPackageId}`, token, {
      method: 'PATCH',
      body: JSON.stringify({ startDate: START_DATE }),
    });
    expect(dated.status).toBe(200);

    // The step ids are the work package's own, read off the payload the route
    // already answers rather than invented — `setEstimate` refuses an
    // `unknown_step`, so a guessed id would fail the seed rather than the test.
    const before = await projection(token, workPackageId);
    const stepId = (before['steps'] as { id: string }[])[0]?.id ?? '';
    expect(stepId).not.toBe('');

    const strip = await command(token, workPackageId, {
      kind: 'createWorkItem',
      parentId: null,
      afterId: null,
      name: 'Strip',
    });
    const sand = await command(token, workPackageId, {
      kind: 'createWorkItem',
      parentId: null,
      afterId: null,
      name: 'Sand',
    });
    await command(token, workPackageId, {
      kind: 'setEstimate',
      workItemId: strip,
      stepId,
      days: DAYS,
    });
    await command(token, workPackageId, {
      kind: 'setEstimate',
      workItemId: sand,
      stepId,
      days: DAYS,
    });
    await command(token, workPackageId, {
      kind: 'addDependency',
      workItemId: sand,
      predecessorId: strip,
    });

    return workPackageId;
  }

  it('passes the scheduler exactly its own argument tuple, and the engine names no marker', () => {
    const scheduler = readFileSync(
      join(import.meta.dir, '../../../../../libs/wbs/adapters/runtime-portable/src/scheduler.ts'),
      'utf8',
    );

    // (a) The single production Fast call, arguments parsed rather than matched.
    const call = /const fastSchedule = fast\(([^)]*)\);/.exec(scheduler);
    expect(call).not.toBeNull();
    const args = (call?.[1] ?? '')
      .replaceAll(/\/\/.*$/gm, '')
      .split(',')
      .map((each) => each.trim())
      .filter((each) => each !== '');
    // Proof: removing `ask.input.deadlines` from the production Fast call
    // failed here with the six received fields and this seventh one missing.
    expect(args).toEqual([
      'ask.input.rows',
      'ask.input.edges',
      'ask.input.slices',
      'ask.input.notBefore',
      'ask.input.poolSizes',
      'ask.input.reach',
      'ask.input.deadlines',
      // The eighth since typed dependencies (WBS 010.4.6).
      'ask.input.typed',
      // The ninth since bookings elsewhere (WBS 010.4.16).
      'ask.input.elsewhere ?? NOWHERE',
      'ask.input.resourceCapacities ?? NO_CAPACITIES',
    ]);

    // (b) The engine itself. Both halves matter: an import of the marker module
    // is the mechanical fault, and a bare occurrence of the type name catches a
    // structural type declared inline to dodge the import.
    const engine = readFileSync(
      join(import.meta.dir, '../../../../../libs/wbs/domain/domain/src/schedule.ts'),
      'utf8',
    );
    expect(engine).not.toContain('marker');
    expect(engine).not.toContain('Marker');
  });

  it('five markers move nothing in the whole work-items projection', async () => {
    const token = await register('owner');
    const workPackageId = await seed(token);

    const before = await projection(token, workPackageId);
    // The fixture is only a fixture if the plan it captures is scheduled: an
    // all-`UNSCHEDULED` payload is one a marker fold could leave alone for
    // free, so the precondition is asserted rather than assumed.
    expect((before['workItems'] as unknown[]).length).toBe(2);
    expect(before['slices'] as unknown[]).not.toHaveLength(0);

    for (const [index, date] of MARKER_DATES.entries()) {
      const res = await as(`/api/work-packages/${workPackageId}/calendar-markers`, token, {
        method: 'POST',
        body: JSON.stringify({ name: `Marker ${String(index)}`, date }),
      });
      expect(res.status).toBe(201);
    }

    // The markers really are in the store — otherwise "nothing moved" is a
    // claim about a work package with no markers on it.
    const listed = await as(`/api/work-packages/${workPackageId}/calendar-markers`, token);
    expect(((await listed.json()) as { markers: unknown[] }).markers).toHaveLength(
      MARKER_DATES.length,
    );

    const after = await projection(token, workPackageId);

    const { seq: beforeSeq, ...beforeSchedule } = before;
    const { seq: afterSeq, ...afterSchedule } = after;
    if (typeof beforeSeq !== 'number') throw new Error('Schedule response is missing its sequence');
    // Proof: omitting the marker broadcaster left seq at 4 after five successful creates; expected 9.
    expect(afterSeq).toBe(beforeSeq + MARKER_DATES.length);
    // Proof: shifting the project start only when a marker existed changed the mounted response.
    expect(afterSchedule).toEqual(beforeSchedule);
  });

  it('reads markers only through the settings snapshot in the work-items projection', async () => {
    const token = await register('owner');
    const workPackageId = await seed(token);

    for (const [index, date] of MARKER_DATES.entries()) {
      const res = await as(`/api/work-packages/${workPackageId}/calendar-markers`, token, {
        method: 'POST',
        body: JSON.stringify({ name: `Marker ${String(index)}`, date }),
      });
      expect(res.status).toBe(201);
    }

    const markerTable = /\bcalendar_marker\b/i;
    expect(statements.some((query) => markerTable.test(query))).toBe(true);
    statements.length = 0;
    const body = await projection(token, workPackageId);
    expect((body['workItems'] as unknown[]).length).toBe(2);

    expect(statements.some((each) => each.includes('work_item'))).toBe(true);
    const markerReads = statements.filter((statement) => markerTable.test(statement));
    expect(markerReads).toHaveLength(1);
    expect(markerReads.at(0)).toMatch(
      /FROM calendar_marker marker\s+JOIN json_each\(\?\) selected/i,
    );
  });
});
