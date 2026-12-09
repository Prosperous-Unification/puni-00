import { LEGACY_EDIT_ADMISSION, type OptimizedScheduleAdapter } from '@wbs/core';
import { servicesOver } from '@wbs/core/compose';
import { WorkItemService } from '@wbs/core/module/work-item/work-item.resource';
import { WorkPackageService } from '@wbs/core/module/work-package/work-package.resource';
import { INACTIVE_EXTERNAL_DEPENDENCIES } from '@wbs/core/ports/external-dependency-authoring';
import type { SubtreeStore } from '@wbs/core/ports/subtree-store';
import type { Scope } from '@wbs/core/ports/unit-of-work';
import { readCommand } from '@wbs/core/service/compensating';
import type { DeleteSubtree, RestoreSubtree } from '@wbs/core/service/compensating-command';
import { createLocalDependencyContext } from '@wbs/core/service/dependency-context';
import { bindFixtureSteps } from '@wbs/core/testing/bound-package-fixture';
import { fastScheduler } from '@wbs/core/testing/scheduler-fixture';
import { builtByNonOwner, MAX_ESTIMATE_DAYS, type Schedule, schedule } from '@wbs/domain';
import { openMemorySourceFixture } from '@wbs/store-memory/source';
import { ownTestSource } from '@wbs/store-memory/testing/owned-source-fixture';
import { testStepParallels } from '@wbs/store-memory/testing/service-fixtures';
import { describe, expect, it } from 'bun:test';

import { buildApp } from '../app';
import type { OptimizationVariantState } from '../module/optimization/optimized-schedule-reader';
import { optimizerWiring } from '../service/optimizer-wiring';
import { testAuthService } from '../testing/auth-fixture';
import { recordingBroadcaster } from '../testing/broadcast-fixture';
import { testCalendarMarkerService } from '../testing/calendar-marker-fixture';
import { testCapacityService } from '../testing/capacity-fixture';
import { testClock } from '../testing/clock-fixture';
import { testDirectoryService } from '../testing/directory-fixture';
import {
  refusingEmailVerification,
  refusingInvitations,
  refusingJoinRequests,
  refusingTestEmailDelivery,
} from '../testing/email-verification-fixture';
import { createTestServices } from '../testing/harness';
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
import { refusingPlanExports } from '../testing/plan-export-fixture';
import { testPriorityBandService } from '../testing/priority-band-fixture';
import { refusingProjects } from '../testing/project-fixture';
import { testReplay } from '../testing/replay-fixture';
import { testSavedPlanService } from '../testing/saved-plan-fixture';
import { refusingSpaceRead, refusingSpaces } from '../testing/space-fixture';
import { testStepService } from '../testing/step-fixture';
import { refusingWorkPackageAddressSearch } from '../testing/work-package-address-search-fixture';
import { createLegacyWorkPackageObservation } from '../testing/work-package-fixture';
import { refusingWorkPackageRanks } from '../testing/work-package-rank-fixture';
import { testWrites } from '../testing/writes-fixture';

const PROJECT_ID = 'http-fixture-parent';

/** Actual preactivation Source with an explicit parent, authored bindings and fixture-owned directory rows; no standalone package writer supplies current birth. */
function buildHarness(optimized?: OptimizedScheduleAdapter['readCaptured']) {
  const fixture = openMemorySourceFixture();
  const source = ownTestSource(fixture.source);
  const organizationId = 'http-fixture-legacy';
  fixture.addOrganization(organizationId, { legacy: true });
  fixture.seedPackageParent({
    id: PROJECT_ID,
    organizationId,
    name: PROJECT_ID,
    revision: 0,
    createdAt: 1,
    createdBy: null,
    updatedAt: null,
    spaceId: null,
    spacePosition: null,
  });
  const users = source.stores.users;
  const plan = createTestServices(source);
  const {
    workPackages: workPackageStore,
    directory: directoryStore,
    measures: measureStore,
  } = plan.stores;
  const directory = testDirectoryService({
    ...directoryStore,
    async addPerson(person, teamIds, stamp) {
      const added = await directoryStore.addPerson(person, teamIds, stamp);
      if (added.ok) fixture.ownPersonInOrganization(added.person.id, organizationId, []);
      return added;
    },
  });
  const capacity = testCapacityService();
  const priorityBands = testPriorityBandService();
  const workPackages = new WorkPackageService({
    dependencyContext: createLocalDependencyContext(plan.stores),
    clock: testClock,
    workPackages: workPackageStore,
    broadcast: recordingBroadcaster(),
    ...(optimized === undefined ? {} : { optimizerAvailable: () => true }),
  });
  const steps = testStepService(source.stores.workPackages, source.stores.steps);
  const calendarMarkers = testCalendarMarkerService();
  const workItems =
    optimized === undefined
      ? new WorkItemService({
          dependencyContext: createLocalDependencyContext(plan.stores),
          externalDependencyAuthoring: INACTIVE_EXTERNAL_DEPENDENCIES,
          admission: LEGACY_EDIT_ADMISSION,
          clock: testClock,
          ...plan.stores,
          broadcast: plan.broadcast,
          scheduler: plan.scheduler,
        })
      : new WorkItemService({
          dependencyContext: createLocalDependencyContext(plan.stores),
          externalDependencyAuthoring: INACTIVE_EXTERNAL_DEPENDENCIES,
          admission: LEGACY_EDIT_ADMISSION,
          clock: testClock,
          ...plan.stores,
          broadcast: plan.broadcast,
          scheduler: optimizerWiring({
            readLive: (ask) => Promise.resolve(optimized(ask)),
            readCaptured: optimized,
          }).scheduler,
        });
  // The batch writes through the **same** services the routes do: on the
  // in-memory fixtures there is one set of stores and no turn to hold, so the
  // two graphs the composition root keeps apart are one object here. Given a
  // second set, a `createWorkItem` command would land in stores nothing reads.
  const writes = testWrites(undefined, {
    workItems,
    directory,
    capacity,
    priorityBands,
    workPackages,
    steps,
    calendarMarkers,
  });
  let firstChildBoundary: ((scope: Scope) => SubtreeStore) | undefined;
  const runCounted = writes.uow.run.bind(writes.uow);
  const buildCounted = writes.batch.bind(writes);
  writes.uow.run = (act) =>
    firstChildBoundary === undefined ? runCounted(act) : source.uow.run(act);
  writes.batch = (scope, broadcast) => {
    if (firstChildBoundary === undefined) return buildCounted(scope, broadcast);
    const stores = { ...scope.stores, subtrees: firstChildBoundary(scope) };
    return servicesOver(stores, {
      admission: LEGACY_EDIT_ADMISSION,
      dependencyContext: createLocalDependencyContext(stores),
      clock: testClock,
      broadcast,
      scheduler: fastScheduler,
    });
  };
  /** Selects a test-owned boundary before the next batch enters the actual Source's borrowed writer. */
  function setFirstChildBoundary(boundary: (scope: Scope) => SubtreeStore): void {
    firstChildBoundary = boundary;
  }
  const history = testHistoryService();
  const app = buildApp({
    projects: refusingProjects,
    planExports: refusingPlanExports,
    workPackageObservation: createLegacyWorkPackageObservation(workPackages, history),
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
    appOrigin: 'http://localhost',
    // **One** directory, shared with the work item service below. Two would
    // both look healthy while a person created through a `createPerson`
    // command was invisible to the assignment that names them — which is
    // exactly what this harness did until the write began reading the person
    // it writes.
    directory,
    capacity,
    priorityBands,
    history,
    stepParallels: testStepParallels(),
    calendarMarkers,
    auth: testAuthService(users),
    workPackages,
    steps,
    workItems,
    savedPlans: testSavedPlanService(),
    replay: testReplay().replay,
    admitDependencyClient: () => null,
    probeDatabase: () => 'ok',
    internalAuthSecret: 'x'.repeat(32),
    writes,
    migrationsApplied: true,
  });

  let hasAuthoredSteps = false;
  async function register(username: string): Promise<string> {
    const res = await app.handle(
      new Request('http://localhost/api/auth/register', {
        method: 'POST',
        headers: { origin: 'http://localhost', 'content-type': 'application/json' },
        body: JSON.stringify({ username, password: 'correct-horse' }),
      }),
    );
    const token = ((await res.json()) as { token: string }).token;
    if (!hasAuthoredSteps) {
      const actor = await users.findByUsername(username);
      if (actor === null) throw new Error('fixture step author is absent');
      await bindFixtureSteps(
        source,
        organizationId,
        (
          [
            ['dev', 'Dev', 10],
            ['qa', 'QA', 20],
          ] as const
        ).map(([code, name, position]) => ({
          definition: {
            id: crypto.randomUUID(),
            code,
            name,
            position,
            defaultEstimateUnit: 'workdays' as const,
            defaultAllowancePercent: 0,
          },
          binding: {
            bindingId: code + '-binding',
            scopeKind: 'project' as const,
            scopeId: PROJECT_ID,
            workItemTypeId: null,
            position,
          },
        })),
        { at: 1, by: actor.id },
      );
      hasAuthoredSteps = true;
    }
    return token;
  }

  function send(
    path: string,
    token: string,
    init: { method?: string; body?: string } = {},
  ): Promise<Response> {
    return app.handle(
      new Request(`http://localhost${path}`, {
        ...init,
        headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json' },
      }),
    );
  }

  // The measure store rides out with the harness because **nothing reads these
  // figures back through the API yet** — the tree payload carries them in
  // section 5, and until it does a route test that asserted through a read
  // would be asserting against a read that does not exist. Every other store
  // stays private, as it should: this one is temporary and section 5 takes it
  // out again.
  return {
    register,
    send,
    measures: measureStore,
    directoryStore,
    journal: plan.stores.journal,
    users,
    workItems,
    workPackages: workPackageStore,
    source,
    fixture,
    writes,
    setFirstChildBoundary,
  };
}

type Send = (
  path: string,
  token: string,
  init?: { method?: string; body?: string },
) => Promise<Response>;

async function setup(optimized?: OptimizedScheduleAdapter['readCaptured']) {
  const {
    register,
    send,
    measures,
    directoryStore,
    journal,
    users,
    workItems,
    workPackages,
    source,
    fixture,
    writes,
    setFirstChildBoundary,
  } = buildHarness(optimized);
  const token = await register('owner');
  const actor = await users.findByUsername('owner');
  if (actor === null) throw new Error('registered owner is missing');
  const created = await send('/api/work-packages', token, {
    method: 'POST',
    body: JSON.stringify({ projectId: PROJECT_ID, name: 'Rewire the shed' }),
  });
  const body = (await created.json()) as {
    workPackage: { id: string };
    steps: { id: string; name: string }[];
  };
  // The seeded steps' real ids. Estimates and assignees are refused for a step
  // the work package does not hold, so a literal `step-dev` would be asserting
  // against a write production answers 404 to.
  const devId = body.steps.find((each) => each.name === 'Dev')?.id;
  const qaId = body.steps.find((each) => each.name === 'QA')?.id;
  if (devId === undefined || qaId === undefined)
    throw new Error('a work package without its steps');
  return {
    token,
    send,
    measures,
    directoryStore,
    journal,
    workItems,
    workPackages,
    source,
    fixture,
    writes,
    setFirstChildBoundary,
    actorId: actor.id,
    workPackageId: body.workPackage.id,
    devId,
    qaId,
  };
}

/**
 * One plan command as a batch of one — the request every retired single-item
 * route became. The ids the old path carried are fields of the step.
 */
function command(
  send: Send,
  token: string,
  workPackageId: string,
  step: Record<string, unknown>,
): Promise<Response> {
  return send(`/api/work-packages/${workPackageId}/commands`, token, {
    method: 'POST',
    body: JSON.stringify({ commands: [step] }),
  });
}

/** One directory command as a batch of one, at the directory's own route. */
function directoryCommand(
  send: Send,
  token: string,
  step: Record<string, unknown>,
): Promise<Response> {
  return send('/api/directory/commands', token, {
    method: 'POST',
    body: JSON.stringify({ commands: [step] }),
  });
}

/**
 * The id a batch of one create minted. Throws on a refused batch, so a broken
 * setup names itself here rather than as a failed JSON read three assertions on.
 */
async function mintedId(res: Response): Promise<string> {
  const body = (await res.json()) as { results?: { id?: string }[] };
  const id = body.results?.[0]?.id;
  if (id === undefined) {
    throw new Error(`a create that minted no id: ${String(res.status)} ${JSON.stringify(body)}`);
  }
  return id;
}

async function addWorkItem(
  send: Send,
  token: string,
  workPackageId: string,
  fields: { parentId: string | null; afterId?: string | null; name: string },
): Promise<string> {
  return mintedId(
    await command(send, token, workPackageId, {
      kind: 'createWorkItem',
      parentId: fields.parentId,
      afterId: fields.afterId ?? null,
      name: fields.name,
    }),
  );
}

async function addToDirectory(
  send: Send,
  token: string,
  kind: 'createTeam' | 'createPerson' | 'createService',
  name: string,
): Promise<string> {
  return mintedId(await directoryCommand(send, token, { kind, name }));
}

/**
 * The tree's first row. The command route answers `results`, never the row the
 * retired `PATCH` echoed, so every field a write is supposed to have changed is
 * read back from here — the plan as the batch left it.
 */
async function firstRow(
  send: Send,
  token: string,
  workPackageId: string,
): Promise<Record<string, unknown>> {
  const tree = await send(`/api/work-packages/${workPackageId}/work-items`, token);
  const { workItems } = (await tree.json()) as { workItems: Record<string, unknown>[] };
  const first = workItems.at(0);
  if (first === undefined) throw new Error('an empty tree where a row was expected');
  return first;
}

describe('work item routes', () => {
  it('resolves canonical and alias references to the nodes in the work-item read', async () => {
    const { token, send, workPackageId, source, actorId } = await setup();
    await bindFixtureSteps(
      source,
      'http-fixture-legacy',
      [
        {
          definition: {
            id: crypto.randomUUID(),
            code: 'review',
            name: 'Review',
            position: 30,
            defaultEstimateUnit: 'workdays',
            defaultAllowancePercent: 0,
          },
          binding: {
            bindingId: 'review-binding',
            scopeKind: 'project',
            scopeId: PROJECT_ID,
            workItemTypeId: null,
            position: 30,
          },
        },
      ],
      { at: 1, by: actorId },
    );
    expect(
      source.uow.run(async ({ stores }) => {
        await stores.stepCatalogue.defineAndBindStep(
          'http-fixture-legacy',
          {
            id: 'uncoded',
            code: '',
            name: 'Legacy',
            position: 40,
            defaultEstimateUnit: 'workdays',
            defaultAllowancePercent: 0,
          },
          {
            bindingId: 'uncoded-binding',
            scopeKind: 'project',
            scopeId: PROJECT_ID,
            workItemTypeId: null,
            position: 40,
          },
          { at: 1, by: actorId },
        );
        return { commit: true, value: undefined };
      }),
    ).rejects.toThrow('catalogue new step code is malformed or reserved');
    const firstId = await addWorkItem(send, token, workPackageId, {
      parentId: null,
      name: 'First',
    });
    const parentId = await addWorkItem(send, token, workPackageId, {
      parentId: null,
      afterId: firstId,
      name: 'Parent',
    });
    const childId = await addWorkItem(send, token, workPackageId, { parentId, name: 'Child one' });
    const nestedId = await addWorkItem(send, token, workPackageId, {
      parentId,
      afterId: childId,
      name: 'Child two',
    });
    const tree = (await (
      await send(`/api/work-packages/${workPackageId}/work-items`, token)
    ).json()) as {
      addressRevision: string;
      stepNodes: { id: string; workItemId: string; stepId: string; reference: string | null }[];
    };
    const resolve = async (reference: string) => {
      const query = new URLSearchParams({ reference, revision: tree.addressRevision });
      const response = await send(
        `/api/work-packages/${workPackageId}/step-references?${query}`,
        token,
      );
      return { status: response.status, body: (await response.json()) as unknown };
    };
    const dev = tree.stepNodes.find(
      (node) => node.workItemId === firstId && node.reference === '010.s1-dev',
    );
    const review = tree.stepNodes.find(
      (node) => node.workItemId === nestedId && node.reference === '020.2.s3-review',
    );
    if (dev === undefined || review === undefined)
      throw new Error(`expected coded nodes absent: ${JSON.stringify(tree.stepNodes)}`);
    expect(tree.stepNodes.every((node) => node.reference !== null)).toBe(true);
    expect(await resolve('010.dev')).toEqual({
      status: 200,
      body: {
        stepNodeId: dev.id,
        workItemId: firstId,
        stepId: dev.stepId,
        reference: '010.s1-dev',
      },
    });
    expect(await resolve('020.2.review')).toEqual({
      status: 200,
      body: {
        stepNodeId: review.id,
        workItemId: nestedId,
        stepId: review.stepId,
        reference: '020.2.s3-review',
      },
    });
    for (const reference of ['010.s1-dev', '010.s01-dev']) {
      expect(await resolve(reference)).toEqual({
        status: 200,
        body: {
          stepNodeId: dev.id,
          workItemId: firstId,
          stepId: dev.stepId,
          reference: '010.s1-dev',
        },
      });
    }
    const unversioned = await send(
      `/api/work-packages/${workPackageId}/step-references?reference=010.s01-dev`,
      token,
    );
    expect(unversioned.status).toBe(400);
    for (const [reference, reason] of [
      ['010.s2-dev', 'alias_mismatch'],
      ['010.s02-dev', 'alias_mismatch'],
      ['010.s99-dev', 'alias_mismatch'],
      ['010.s00-dev', 'malformed'],
      ['010.s999999999999999999999-dev', 'malformed'],
      ['010.missing', 'unknown_code'],
      ['020.dev', 'parent'],
      ['999.dev', 'unknown_work_item'],
      ['010.legacy', 'unknown_code'],
      ['nonsense', 'malformed'],
    ]) {
      expect(await resolve(reference)).toEqual({
        status: 422,
        body: { error: 'unresolvable_reference', reason },
      });
    }
  });

  it('refuses an old revision after a renumbering move and reports the current revision', async () => {
    const { token, send, workPackageId } = await setup();
    const firstId = await addWorkItem(send, token, workPackageId, {
      parentId: null,
      name: 'First',
    });
    const secondId = await addWorkItem(send, token, workPackageId, {
      parentId: null,
      afterId: firstId,
      name: 'Second',
    });
    const before = (await (
      await send(`/api/work-packages/${workPackageId}/work-items`, token)
    ).json()) as {
      addressRevision: string;
    };
    const moved = await command(send, token, workPackageId, {
      kind: 'moveWorkItem',
      workItemId: firstId,
      parentId: null,
      afterId: secondId,
    });
    expect(moved.status).toBe(200);
    const after = (await (
      await send(`/api/work-packages/${workPackageId}/work-items`, token)
    ).json()) as {
      addressRevision: string;
    };
    expect(after.addressRevision).not.toBe(before.addressRevision);
    const query = new URLSearchParams({ reference: '010.dev', revision: before.addressRevision });
    const response = await send(
      `/api/work-packages/${workPackageId}/step-references?${query}`,
      token,
    );
    expect(response.status).toBe(409);
    expect(await response.json()).toEqual({
      error: 'stale_address_revision',
      addressRevision: after.addressRevision,
    });
    const malformed = new URLSearchParams({
      reference: 'nonsense',
      revision: before.addressRevision,
    });
    const defective = await send(
      `/api/work-packages/${workPackageId}/step-references?${malformed}`,
      token,
    );
    expect(defective.status).toBe(422);
    expect(await defective.json()).toEqual({
      error: 'unresolvable_reference',
      reason: 'malformed',
    });
  });

  it('answers the same not-found refusal as the work-item read for an unknown work package', async () => {
    const { token, send } = await setup();
    const query = new URLSearchParams({ reference: '010.dev', revision: 'ar1:missing' });
    const response = await send(`/api/work-packages/missing/step-references?${query}`, token);
    expect(response.status).toBe(404);
    expect(await response.json()).toEqual({ error: 'not_found' });
  });

  it('reads leaf step nodes and address revision without nodes on parents', async () => {
    const { token, send, workPackageId } = await setup();
    const parentId = await addWorkItem(send, token, workPackageId, {
      parentId: null,
      name: 'Parent',
    });
    const leafId = await addWorkItem(send, token, workPackageId, { parentId, name: 'Leaf' });

    const response = await send(`/api/work-packages/${workPackageId}/work-items`, token);
    expect(response.status).toBe(200);
    const body = (await response.json()) as {
      addressRevision?: string;
      stepNodes?: { id: string; workItemId: string; stepId: string; reference: string | null }[];
      workItems: { id: string; number: string }[];
      steps: { id: string; code: string | null }[];
    };
    expect(body.addressRevision).toMatch(/^ar2:[0-9a-f]{64}$/);
    expect(body.stepNodes?.filter((node) => node.workItemId === parentId)).toEqual([]);
    const number = body.workItems.find((row) => row.id === leafId)?.number;
    if (number === undefined) throw new Error('leaf absent from the tree');
    expect(body.stepNodes).toEqual(
      body.steps.map((step, stepAt) => ({
        id: `sn1.${leafId}.${step.id}`,
        workItemId: leafId,
        stepId: step.id,
        reference:
          step.code === null
            ? null
            : `${number}.s${String(stepAt + 1).padStart(String(body.steps.length).length, '0')}-${step.code}`,
      })),
    );
  });

  it('hands a first child every Dev fact and Ann, then restores the original node on undo', async () => {
    const { token, send, workPackageId, devId, qaId, measures, journal, actorId } = await setup();
    const parentId = await addWorkItem(send, token, workPackageId, {
      parentId: null,
      name: 'Parent',
    });
    const personId = await addToDirectory(send, token, 'createPerson', 'Ann');
    for (const step of [
      {
        kind: 'setEstimate',
        workItemId: parentId,
        stepId: devId,
        days: { optimistic: 1, realistic: 2, pessimistic: 3 },
      },
      { kind: 'setActual', workItemId: parentId, stepId: devId, days: 1 },
      { kind: 'setProgress', workItemId: parentId, stepId: devId, state: 'in_progress' },
      {
        kind: 'setMeasure',
        workItemId: parentId,
        stepId: devId,
        metric: 'token_actual',
        value: 42,
      },
      { kind: 'setAssignee', workItemId: parentId, stepId: devId, personId },
    ])
      expect((await command(send, token, workPackageId, step)).status).toBe(200);

    const read = async () =>
      (await (await send(`/api/work-packages/${workPackageId}/work-items`, token)).json()) as {
        stepNodes: { id: string; workItemId: string; stepId: string }[];
        workItems: {
          id: string;
          estimates: Record<string, unknown>;
          actuals: Record<string, number>;
          progress: Record<string, string>;
          assignees: Record<string, string>;
          doesEveryStep: string | null;
        }[];
      };
    const originalNodeId = (await read()).stepNodes.find(
      (node) => node.workItemId === parentId && node.stepId === devId,
    )?.id;
    expect(originalNodeId).toBe(`sn1.${parentId}.${devId}`);
    if (originalNodeId === undefined) throw new Error('original Dev node absent');
    const childId = await addWorkItem(send, token, workPackageId, { parentId, name: 'Child' });
    const childNodeId = `sn1.${childId}.${devId}`;
    const entry = (await journal.entriesFor({ workPackageId, userId: actorId, personId: null })).at(
      -1,
    );
    expect(entry?.payload).toMatchObject({
      forward: {
        do: 'transition_incident_nodes',
        workPackageId,
        fromWorkItemId: parentId,
        toWorkItemId: childId,
        receipts: [],
        structural: {
          do: 'transition_first_child',
          direction: 'down',
          record: {
            version: 2,
            child: { id: childId, parentId, workPackageId },
            stepIds: [devId, qaId],
          },
        },
      },
    });
    expect(entry?.inverse).toMatchObject({
      do: 'transition_incident_nodes',
      workPackageId,
      fromWorkItemId: childId,
      toWorkItemId: parentId,
      receipts: [],
      structural: {
        do: 'transition_first_child',
        direction: 'up',
        record: {
          version: 2,
          child: { id: childId, parentId, workPackageId },
          stepIds: [devId, qaId],
        },
      },
    });
    const expectFacts = async (ownerId: string, nodeId: string) => {
      const tree = await read();
      const owner = tree.workItems.find((row) => row.id === ownerId);
      expect(
        tree.stepNodes.find((node) => node.workItemId === ownerId && node.stepId === devId)?.id,
      ).toBe(nodeId);
      expect(owner?.estimates[devId]).toEqual({ optimistic: 1, realistic: 2, pessimistic: 3 });
      expect(owner?.actuals[devId]).toBe(1);
      expect(owner?.progress[devId]).toBe('in_progress');
      expect(owner?.assignees[devId]).toBe(personId);
      expect(owner?.doesEveryStep).toBe(personId);
      expect(
        (await measures.listByWorkPackage(workPackageId)).find(
          (measure) =>
            measure.workItemId === ownerId &&
            measure.stepId === devId &&
            measure.metric === 'token_actual',
        )?.value,
      ).toBe(42);
    };
    await expectFacts(childId, childNodeId);
    expect((await read()).stepNodes.some((node) => node.workItemId === parentId)).toBe(false);
    expect(
      (await read()).workItems.find((row) => row.id === parentId)?.assignees[devId],
    ).toBeUndefined();
    expect(
      (
        await command(send, token, workPackageId, {
          kind: 'moveWorkItem',
          workItemId: childId,
          parentId,
          afterId: null,
        })
      ).status,
    ).toBe(200);
    expect(
      (await read()).stepNodes.find((node) => node.workItemId === childId && node.stepId === devId)
        ?.id,
    ).toBe(childNodeId);
    expect(
      (await send(`/api/work-packages/${workPackageId}/undo`, token, { method: 'POST' })).status,
    ).toBe(200);
    expect(
      (await send(`/api/work-packages/${workPackageId}/undo`, token, { method: 'POST' })).status,
    ).toBe(200);
    expect((await read()).workItems.some((row) => row.id === childId)).toBe(false);
    await expectFacts(parentId, originalNodeId);
    expect(
      (await send(`/api/work-packages/${workPackageId}/redo`, token, { method: 'POST' })).status,
    ).toBe(200);
    await expectFacts(childId, childNodeId);
  });

  it('keeps a moved leaf node ID and folds facts onto a parent after its last child is deleted', async () => {
    const { token, send, workPackageId, devId } = await setup();
    const first = await addWorkItem(send, token, workPackageId, { parentId: null, name: 'First' });
    const second = await addWorkItem(send, token, workPackageId, {
      parentId: null,
      name: 'Second',
    });
    const leaf = await addWorkItem(send, token, workPackageId, { parentId: first, name: 'Leaf' });
    const nodes = async () =>
      (await (await send(`/api/work-packages/${workPackageId}/work-items`, token)).json()) as {
        stepNodes: { id: string; workItemId: string; stepId: string }[];
        workItems: { id: string; estimates: Record<string, unknown> }[];
      };
    const nodeId = (await nodes()).stepNodes.find(
      (node) => node.workItemId === leaf && node.stepId === devId,
    )?.id;
    expect(
      (
        await command(send, token, workPackageId, {
          kind: 'moveWorkItem',
          workItemId: leaf,
          parentId: second,
          afterId: null,
        })
      ).status,
    ).toBe(200);
    expect(
      (await nodes()).stepNodes.find((node) => node.workItemId === leaf && node.stepId === devId)
        ?.id,
    ).toBe(nodeId);
    expect(
      (
        await command(send, token, workPackageId, {
          kind: 'setEstimate',
          workItemId: leaf,
          stepId: devId,
          days: { optimistic: 1, realistic: 2, pessimistic: 3 },
        })
      ).status,
    ).toBe(200);
    expect(
      (await command(send, token, workPackageId, { kind: 'deleteWorkItem', workItemId: leaf }))
        .status,
    ).toBe(200);
    const folded = await nodes();
    expect(
      folded.stepNodes.find((node) => node.workItemId === second && node.stepId === devId)?.id,
    ).toBe(`sn1.${second}.${devId}`);
    expect(folded.workItems.find((row) => row.id === second)?.estimates[devId]).toEqual({
      optimistic: 1,
      realistic: 2,
      pessimistic: 3,
    });
  });

  it('replays a modeled legacy create journal without a node mapping', async () => {
    const { token, send, workPackageId, journal, actorId, source } = await setup();
    const parent = await addWorkItem(send, token, workPackageId, {
      parentId: null,
      name: 'Parent',
    });
    const child = await addWorkItem(send, token, workPackageId, {
      parentId: parent,
      name: 'Child',
    });
    const entry = (await journal.entriesFor({ workPackageId, userId: actorId, personId: null })).at(
      -1,
    );
    if (entry === undefined) throw new Error('create journal absent');
    const childRow = await source.stores.workItems.findById(child);
    if (childRow === null) throw new Error('modeled legacy create child is absent');
    // Modeled published RestoreSubtree/DeleteSubtree recipes, not retained producer captures.
    // RestoreSubtree requires assignments; only its stepNodeMapping is optional for older creates.
    const forward = {
      do: 'restore_subtree',
      rows: [childRow],
      rootPosition: childRow.position,
      reparented: [],
      estimates: [],
      actuals: [],
      progress: [],
      measures: [],
      assignments: [],
      internalDependencies: [],
      externalDependencies: [],
      removedEstimates: [],
      removedActuals: [],
      removedProgress: [],
      removedMeasures: [],
    } satisfies RestoreSubtree;
    const inverse = {
      do: 'delete_subtree',
      rootId: child,
      expectedSubtree: [child],
      remove: [child],
      reparented: [],
      setEstimates: [],
      setActuals: [],
      setProgress: [],
      setMeasures: [],
    } satisfies DeleteSubtree;
    expect(Object.hasOwn(forward, 'stepNodeMapping')).toBe(false);
    expect(forward.assignments).toEqual([]);
    expect(readCommand(forward)).toEqual(forward);
    expect(readCommand(inverse)).toEqual(inverse);
    const modeledId = crypto.randomUUID();
    const label = 'modeled legacy create';
    await journal.append(
      {
        id: modeledId,
        workPackageId,
        userId: actorId,
        personId: null,
        kind: 'create',
        payload: { label, forward },
        inverse,
        preconditions: entry.preconditions,
        createdAt: testClock.now(),
      },
      {
        id: crypto.randomUUID(),
        workPackageId,
        userId: actorId,
        kind: 'create',
        label,
        workItemId: child,
        stepId: null,
        before: inverse,
        after: forward,
        createdAt: testClock.now(),
      },
    );
    expect(
      (await send(`/api/work-packages/${workPackageId}/undo`, token, { method: 'POST' })).status,
    ).toBe(200);
    expect(await source.stores.workItems.findById(child)).toBeNull();
    expect(
      (await send(`/api/work-packages/${workPackageId}/redo`, token, { method: 'POST' })).status,
    ).toBe(200);
    const tree = (await (
      await send(`/api/work-packages/${workPackageId}/work-items`, token)
    ).json()) as {
      stepNodes: { workItemId: string }[];
    };
    expect(tree.stepNodes.some((node) => node.workItemId === child)).toBe(true);
    expect(await source.stores.workItems.findById(child)).toMatchObject({
      id: child,
      parentId: parent,
      workPackageId,
      name: 'Child',
    });
    const replayed = (
      await journal.entriesFor({ workPackageId, userId: actorId, personId: null })
    ).find(({ id }) => id === modeledId);
    expect(replayed?.payload).toEqual({ label, forward });
  });

  it('reports a failed assignment hand-down instead of recording a successful create', async () => {
    const { token, send, workPackageId, devId, setFirstChildBoundary, journal, actorId } =
      await setup();
    const parentId = await addWorkItem(send, token, workPackageId, {
      parentId: null,
      name: 'Parent',
    });
    const personId = await addToDirectory(send, token, 'createPerson', 'Ann');
    expect(
      (
        await command(send, token, workPackageId, {
          kind: 'setAssignee',
          workItemId: parentId,
          stepId: devId,
          personId,
        })
      ).status,
    ).toBe(200);
    const stack = { workPackageId, userId: actorId, personId: null };
    const beforeTree: unknown = await (
      await send(`/api/work-packages/${workPackageId}/work-items`, token)
    ).json();
    const beforeJournal = await journal.entriesFor(stack);
    let isArmed = true;
    let injected = 0;
    let delegated = 0;
    setFirstChildBoundary((scope) => {
      const original = scope.stores.subtrees;
      return {
        ...original,
        async writeFirstChild(...parameters: Parameters<typeof original.writeFirstChild>) {
          const [write] = parameters;
          if (write.kind !== 'fresh') throw new Error('fixture expects a fresh first child');
          expect(write.child.parentId).toBe(parentId);
          expect(await scope.stores.directory.assignmentsFor(parentId)).toEqual([
            { workItemId: parentId, stepId: devId, personId },
          ]);
          if (isArmed) {
            injected += 1;
            throw new Error('injected atomic assignment hand-down failure');
          }
          delegated += 1;
          return original.writeFirstChild(...parameters);
        },
      };
    });
    const created = await command(send, token, workPackageId, {
      kind: 'createWorkItem',
      parentId,
      afterId: null,
      name: 'Child',
    });
    expect(created.status).toBe(500);
    expect(injected).toBe(1);
    expect(delegated).toBe(0);
    expect(
      await (await send(`/api/work-packages/${workPackageId}/work-items`, token)).json(),
    ).toEqual(beforeTree);
    expect(await journal.entriesFor(stack)).toEqual(beforeJournal);
    isArmed = false;
    expect(
      (
        await command(send, token, workPackageId, {
          kind: 'createWorkItem',
          parentId,
          afterId: null,
          name: 'Child',
        })
      ).status,
    ).toBe(200);
    expect(injected).toBe(1);
    expect(delegated).toBe(1);
    expect(await journal.entriesFor(stack)).toHaveLength(beforeJournal.length + 1);
  });

  // Proof: with `describeAddressSpace` throwing on a shared number again, this
  // read failed on `Expected: 200, Received: 500` (`Error: dup` from
  // `readStepAddresses`); watched 2026-09-27 (Astra review of the read slice).
  it('still reads a work package where a moved frozen number is shown twice', async () => {
    const { token, send, workPackageId } = await setup();
    const first = await addWorkItem(send, token, workPackageId, { parentId: null, name: 'First' });
    const second = await addWorkItem(send, token, workPackageId, {
      parentId: null,
      afterId: first,
      name: 'Second',
    });
    const frozen = await addWorkItem(send, token, workPackageId, {
      parentId: first,
      name: 'Frozen',
    });
    expect((await command(send, token, workPackageId, { kind: 'freezeWorkPackage' })).status).toBe(
      200,
    );
    const moved = await command(send, token, workPackageId, {
      kind: 'moveWorkItem',
      workItemId: frozen,
      parentId: second,
      afterId: null,
    });
    expect(moved.status).toBe(200);
    const sibling = await addWorkItem(send, token, workPackageId, { parentId: first, name: 'New' });

    const response = await send(`/api/work-packages/${workPackageId}/work-items`, token);
    expect(response.status).toBe(200);
    const body = (await response.json()) as {
      workItems: { id: string; number: string }[];
      addressRevision?: string;
      stepNodes?: { workItemId: string; reference: string | null }[];
    };
    const numberOf = (id: string) => body.workItems.find((row) => row.id === id)?.number;
    expect(numberOf(frozen)).toBe(numberOf(sibling));
    expect(body.stepNodes?.some((node) => node.workItemId === sibling)).toBe(true);

    const shared = body.stepNodes?.find((node) => node.workItemId === sibling)?.reference;
    if (shared === undefined || shared === null)
      throw new Error('the new sibling has no reference');
    const query = new URLSearchParams({ reference: shared, revision: body.addressRevision ?? '' });
    const resolved = await send(
      `/api/work-packages/${workPackageId}/step-references?${query}`,
      token,
    );
    expect(resolved.status).toBe(422);
    expect(await resolved.json()).toEqual({
      error: 'unresolvable_reference',
      reason: 'ambiguous_work_item',
    });
  });

  it('refuses a directly stored optimized work package when this runtime has no adapter', async () => {
    const { workPackages, workPackageId, send, token } = await setup();
    await workPackages.update(
      workPackageId,
      { optimizationEnabled: true, scheduleEngine: 'optimized' },
      { at: 1, by: 'owner' },
    );

    const response = await send(`/api/work-packages/${workPackageId}/work-items`, token);

    expect(response.status).toBe(409);
    expect(response.headers.get('content-type')).toContain('application/json');
    expect(await response.json()).toEqual({ error: 'engine_unavailable', engine: 'optimized' });
  });

  it('serializes every optimizer variant state and keeps empty plans idle', async () => {
    type Variants = Readonly<Record<'pri' | 'time', OptimizationVariantState>>;
    let variants: Variants = { pri: { state: 'pending' }, time: { state: 'pending' } };
    let serve = false;
    const optimized: OptimizedScheduleAdapter['readCaptured'] = (ask) => {
      const empty = ask.input.slices.length === 0;
      const fast = schedule(
        ask.input.rows,
        ask.input.edges,
        ask.input.slices,
        ask.input.notBefore,
        ask.input.poolSizes,
        ask.input.reach,
      );
      let served: Schedule | null = null;
      if (serve && !empty) {
        const slices = new Map(fast.slices);
        const workItems = new Map(fast.workItems);
        let index = 0;
        for (const [key, placed] of slices) {
          const start = 2 + index / 4;
          const width = placed.earliestFinish - placed.earliestStart;
          slices.set(key, {
            ...placed,
            earliestStart: start,
            earliestFinish: start + width,
            latestStart: start,
            latestFinish: start + width,
            boundBy: 'optimizer',
          });
          const item = workItems.get(placed.workItemId);
          if (item !== undefined) {
            workItems.set(placed.workItemId, {
              ...item,
              earliestStart: start,
              earliestFinish: start + width,
              latestStart: start,
              latestFinish: start + width,
            });
          }
          index += 1;
        }
        served = { ...fast, slices, workItems };
      }
      return {
        inputHash: 'controller-input-hash',
        generation: empty ? null : 7,
        contractVersion: '7+controller',
        budgetMs: 60_000,
        variants: empty ? { pri: { state: 'idle' }, time: { state: 'idle' } } : variants,
        schedules: { pri: served, time: served },
      };
    };
    const { token, send, workPackageId } = await setup(optimized);

    const empty = await send(`/api/work-packages/${workPackageId}/work-items`, token);
    expect((await empty.json()) as unknown).toMatchObject({
      workItems: [],
      slices: [],
      optimization: {
        inputHash: 'controller-input-hash',
        generation: null,
        displayed: 'fast',
        variants: { pri: { state: 'idle' }, time: { state: 'idle' } },
      },
    });

    const transient = await addWorkItem(send, token, workPackageId, {
      parentId: null,
      name: 'Transient',
    });
    await command(send, token, workPackageId, {
      kind: 'deleteWorkItem',
      workItemId: transient,
    });
    const emptyAgain = await send(`/api/work-packages/${workPackageId}/work-items`, token);
    expect((await emptyAgain.json()) as unknown).toMatchObject({
      workItems: [],
      slices: [],
      optimization: {
        generation: null,
        displayed: 'fast',
        variants: { pri: { state: 'idle' }, time: { state: 'idle' } },
      },
    });

    const first = await addWorkItem(send, token, workPackageId, { parentId: null, name: 'First' });
    await addWorkItem(send, token, workPackageId, { parentId: null, name: 'Second' });
    const enabled = await send(`/api/work-packages/${workPackageId}`, token, {
      method: 'PATCH',
      body: JSON.stringify({ optimizationEnabled: true, scheduleEngine: 'optimized' }),
    });
    expect(enabled.status).toBe(200);

    const terminalItems = [
      { ownerWorkItemId: 'parent', boundWorkItemId: first, effectiveDeadlineOffset: 11 },
    ];
    const states: Variants[] = [
      { pri: { state: 'pending' }, time: { state: 'pending' } }, // cold admission
      { pri: { state: 'pending' }, time: { state: 'pending' } }, // durable queue
      { pri: { state: 'retrying' }, time: { state: 'idle' } },
      { pri: { state: 'failed', reason: 'timeout' }, time: { state: 'idle' } },
      { pri: { state: 'corrupt', message: 'bad dto' }, time: { state: 'idle' } },
      {
        pri: { state: 'plan-infeasible', items: terminalItems },
        time: { state: 'idle' },
      },
    ];
    for (const state of states) {
      variants = state;
      serve = false;
      const response = await send(`/api/work-packages/${workPackageId}/work-items`, token);
      const body = (await response.json()) as {
        optimization: {
          displayed: string;
          variants: Variants;
          finishDays: Record<string, number>;
          sameOrderAsFast: Record<string, boolean>;
        };
      };
      expect(body.optimization.displayed).toBe('fast');
      expect(body.optimization.variants).toEqual(state);
      // The reader serves no schedule in this half, so Fast's finish is the
      // only figure there is to send however the variants label themselves —
      // the comparison is measured off schedules, never off states.
      expect(Object.keys(body.optimization.finishDays)).toEqual(['fast']);
      expect(body.optimization.sameOrderAsFast).toEqual({});
    }

    for (const state of [
      { pri: { state: 'ready', proof: 'proven' }, time: { state: 'failed', reason: 'timeout' } },
      { pri: { state: 'ready', proof: 'proven' }, time: { state: 'ready', proof: 'proven' } },
    ] satisfies Variants[]) {
      variants = state;
      serve = true;
      const response = await send(`/api/work-packages/${workPackageId}/work-items`, token);
      const body = (await response.json()) as {
        optimization: {
          displayed: string;
          variants: Variants;
          finishDays: { fast: number; pri?: number; time?: number };
          sameOrderAsFast: { pri?: boolean; time?: boolean };
        };
        slices: { boundBy: string }[];
      };
      expect(body.optimization.displayed).toBe('pri');
      expect(body.optimization.variants).toEqual(state);
      // Both variants are served the same reordered schedule here, so both
      // carry a finish and both report a reorder — including the one whose
      // *variant state* is `failed`, which is the whole point of measuring
      // from the schedules: the wire carries a comparison for every schedule
      // this read holds rather than for the one on screen.
      expect(typeof body.optimization.finishDays.fast).toBe('number');
      expect(typeof body.optimization.finishDays.pri).toBe('number');
      expect(typeof body.optimization.finishDays.time).toBe('number');
      expect(body.optimization.sameOrderAsFast).toEqual({ pri: false, time: false });
      expect(body.slices.every(({ boundBy }) => boundBy === 'optimizer')).toBe(true);
    }
  });

  it('answers 400 for a ref nobody minted, and 404 for a row that is not there', async () => {
    // The one exception in `statusForRefusal`'s `unknown_*` family, and until
    // 2026-09-02 nothing asserted it: `unknown_ref` is a mistake **inside the
    // batch the caller wrote**, while every other `unknown_*` names something
    // that is not there. Both codes reach the same route through the same
    // ladder, so the two have to be asked for together.
    //
    // Proof: the `unknown_ref` arm deleted from `statusForRefusal`, watched
    // failing on `expect(received).toEqual(expected) · - 400 · + 404` — and
    // the whole store and unit tiers stayed green under that fault, which is
    // how an arm nobody asks about survives a rewrite. Observed 2026-09-02.
    const { token, send, workPackageId, devId } = await setup();

    const unmintedRef = await command(send, token, workPackageId, {
      kind: 'createWorkItem',
      parentRef: 'nobody-minted-this',
      afterId: null,
      name: 'Orphan',
    });
    const absentRow = await command(send, token, workPackageId, {
      kind: 'setEstimate',
      workItemId: 'no-such-row',
      stepId: devId,
      days: { optimistic: 1, realistic: 2, pessimistic: 3 },
    });

    expect([unmintedRef.status, absentRow.status]).toEqual([400, 404]);
    expect(await unmintedRef.json()).toEqual({
      error: 'unknown_ref',
      at: 0,
      kind: 'createWorkItem',
    });
  });

  it('refuses target work items from another work package for estimate and patch commands', async () => {
    const { token, send, workPackageId, writes, source, fixture, actorId } = await setup();
    fixture.seedPackageParent({
      id: 'foreign-parent',
      organizationId: 'http-fixture-legacy',
      name: 'Foreign parent',
      revision: 0,
      createdAt: 1,
      createdBy: actorId,
      updatedAt: null,
      spaceId: null,
      spacePosition: null,
    });
    await bindFixtureSteps(
      source,
      'http-fixture-legacy',
      [
        {
          definition: {
            id: crypto.randomUUID(),
            code: 'foreign-dev',
            name: 'Foreign Dev',
            position: 10,
            defaultEstimateUnit: 'workdays',
            defaultAllowancePercent: 0,
          },
          binding: {
            bindingId: 'foreign-dev-binding',
            scopeKind: 'project',
            scopeId: 'foreign-parent',
            workItemTypeId: null,
            position: 10,
          },
        },
      ],
      { at: 1, by: actorId },
    );
    const created = await send('/api/work-packages', token, {
      method: 'POST',
      body: JSON.stringify({ projectId: 'foreign-parent', name: 'Other plan' }),
    });
    const other = (await created.json()) as {
      workPackage: { id: string };
      steps: { id: string; name: string }[];
    };
    const otherStepId = other.steps.find(({ name }) => name === 'Foreign Dev')?.id;
    if (otherStepId === undefined) throw new Error('other work package has no Dev step');
    const otherWorkItemId = await addWorkItem(send, token, other.workPackage.id, {
      parentId: null,
      name: 'Other row',
    });
    const localWorkItemId = await addWorkItem(send, token, workPackageId, {
      parentId: null,
      name: 'Local row',
    });
    const foreignStep = await command(send, token, workPackageId, {
      kind: 'setEstimate',
      workItemId: localWorkItemId,
      stepId: otherStepId,
      days: { optimistic: 1, realistic: 2, pessimistic: 3 },
    });
    expect(foreignStep.status, await foreignStep.clone().text()).toBe(422);
    expect(await foreignStep.json()).toEqual({
      error: 'step_not_resolved',
      at: 0,
      kind: 'setEstimate',
    });
    for (const commandBody of [
      {
        kind: 'setEstimate',
        workItemId: otherWorkItemId,
        stepId: otherStepId,
        days: { optimistic: 1, realistic: 2, pessimistic: 3 },
      },
      { kind: 'patchWorkItem', workItemId: otherWorkItemId, patch: { name: 'Wrong plan' } },
      {
        kind: 'setEstimate',
        stepNodeId: `sn1.${otherWorkItemId}.${otherStepId}`,
        days: { optimistic: 1, realistic: 2, pessimistic: 3 },
      },
    ]) {
      const refusal = await command(send, token, workPackageId, commandBody);
      expect(refusal.status).toBe(404);
      expect(await refusal.json()).toEqual({ error: 'not_found', at: 0, kind: commandBody.kind });
    }
    const rolledBack = await send(`/api/work-packages/${workPackageId}/commands`, token, {
      method: 'POST',
      body: JSON.stringify({
        commands: [
          {
            kind: 'createWorkItem',
            ref: 'aborted',
            parentId: null,
            afterId: null,
            name: 'Aborted',
          },
          { kind: 'patchWorkItem', workItemId: otherWorkItemId, patch: { name: 'Wrong plan' } },
        ],
      }),
    });
    expect(rolledBack.status).toBe(404);
    expect(await rolledBack.json()).toEqual({ error: 'not_found', at: 1, kind: 'patchWorkItem' });
    expect(writes.uow.calls.slice(-2)).toEqual(['begin', 'rollback']);
    const otherRead = await send(`/api/work-packages/${other.workPackage.id}/work-items`, token);
    const otherTree = (await otherRead.json()) as {
      workItems: { id: string; name: string; estimates: Record<string, unknown> }[];
    };
    expect(otherTree.workItems.find(({ id }) => id === otherWorkItemId)?.name).toBe('Other row');
    expect(otherTree.workItems.find(({ id }) => id === otherWorkItemId)?.estimates).toEqual({});
    const firstRead = await send(`/api/work-packages/${workPackageId}/work-items`, token);
    const firstTree = (await firstRead.json()) as {
      workItems: { estimates: Record<string, unknown> }[];
    };
    expect(firstTree.workItems.every(({ estimates }) => Object.keys(estimates).length === 0)).toBe(
      true,
    );
  });

  it('writes step commands by the node ID returned in the work-item read and undoes one edit', async () => {
    const { token, send, workPackageId, devId, measures } = await setup();
    const workItemId = await addWorkItem(send, token, workPackageId, {
      parentId: null,
      name: 'Node row',
    });
    const pairWorkItemId = await addWorkItem(send, token, workPackageId, {
      parentId: null,
      name: 'Pair row',
    });
    const personId = await addToDirectory(send, token, 'createPerson', 'Ann');
    const read = await send(`/api/work-packages/${workPackageId}/work-items`, token);
    const tree = (await read.json()) as {
      stepNodes: { id: string; workItemId: string; stepId: string }[];
      workItems: {
        id: string;
        estimates: Record<string, unknown>;
        actuals: Record<string, unknown>;
        progress: Record<string, unknown>;
        assignees: Record<string, string>;
      }[];
    };
    const stepNodeId = tree.stepNodes.find(
      (node) => node.workItemId === workItemId && node.stepId === devId,
    )?.id;
    if (stepNodeId === undefined) throw new Error('read omitted the requested node');
    const cases = [
      { kind: 'setEstimate', days: { optimistic: 1, realistic: 2, pessimistic: 3 } },
      { kind: 'clearEstimate' },
      { kind: 'setActual', days: 3 },
      { kind: 'setMeasure', metric: 'token_actual', value: 5 },
      { kind: 'setProgress', state: 'done' },
      { kind: 'setAssignee', personId },
    ];
    for (const fields of cases) {
      const reply = await command(send, token, workPackageId, { ...fields, stepNodeId });
      expect(reply.status).toBe(200);
      expect(((await reply.json()) as { results: unknown[] }).results).toEqual([{ index: 0 }]);
      const paired = await command(send, token, workPackageId, {
        ...fields,
        workItemId: pairWorkItemId,
        stepId: devId,
      });
      expect(paired.status).toBe(200);
    }
    const after = await send(`/api/work-packages/${workPackageId}/work-items`, token);
    const afterTree = (await after.json()) as typeof tree;
    const row = afterTree.workItems.find(({ id }) => id === workItemId);
    expect(row?.estimates).toEqual({});
    expect(row?.actuals[devId]).toBe(3);
    expect(row?.progress[devId]).toBe('done');
    const pairRow = afterTree.workItems.find(({ id }) => id === pairWorkItemId);
    expect({
      estimates: row?.estimates,
      actuals: row?.actuals,
      progress: row?.progress,
      assignees: row?.assignees,
    }).toEqual({
      estimates: pairRow?.estimates,
      actuals: pairRow?.actuals,
      progress: pairRow?.progress,
      assignees: pairRow?.assignees,
    });
    const recorded = await measures.listByWorkPackage(workPackageId);
    const nodeMeasure = recorded.find(({ workItemId: id }) => id === workItemId);
    const pairMeasure = recorded.find(({ workItemId: id }) => id === pairWorkItemId);
    expect(nodeMeasure).toMatchObject({ stepId: devId, metric: 'token_actual', value: 5 });
    expect({
      stepId: nodeMeasure?.stepId,
      metric: nodeMeasure?.metric,
      value: nodeMeasure?.value,
    }).toEqual({
      stepId: pairMeasure?.stepId,
      metric: pairMeasure?.metric,
      value: pairMeasure?.value,
    });

    const set = await command(send, token, workPackageId, {
      kind: 'setEstimate',
      stepNodeId,
      days: { optimistic: 1, realistic: 2, pessimistic: 3 },
    });
    expect(set.status).toBe(200);
    const undone = await send(`/api/work-packages/${workPackageId}/undo`, token, {
      method: 'POST',
    });
    expect(undone.status).toBe(200);
    const reverted = await send(`/api/work-packages/${workPackageId}/work-items`, token);
    const revertedTree = (await reverted.json()) as typeof tree;
    expect(revertedTree.workItems.find(({ id }) => id === workItemId)?.estimates).toEqual({});
  });

  it('refuses conflicting and invalid node addresses with command context', async () => {
    const { token, send, workPackageId, devId } = await setup();
    const workItemId = await addWorkItem(send, token, workPackageId, {
      parentId: null,
      name: 'Node row',
    });
    const stepNodeId = `sn1.${workItemId}.${devId}`;
    for (const [address, error] of [
      [{ stepNodeId, workItemId, stepId: devId }, 'conflicting_step_address'],
      [{ stepNodeId, workItemRef: 'earlier' }, 'conflicting_step_address'],
      [{ stepNodeId, stepId: devId }, 'conflicting_step_address'],
      [{}, 'stepId_must_be_text'],
      [{ stepNodeId: 'broken' }, 'invalid_step_node_id'],
      [{ stepNodeId: 7 }, 'invalid_step_node_id'],
      [{ stepNodeId: stepNodeId.replace('sn1.', 'sn2.') }, 'unknown_step_node_encoding'],
    ] as const) {
      const reply = await command(send, token, workPackageId, {
        kind: 'setEstimate',
        ...address,
        days: { optimistic: 1, realistic: 2, pessimistic: 3 },
      });
      expect(reply.status).toBe(400);
      expect(await reply.json()).toEqual({ error, at: 0, kind: 'setEstimate' });
    }
    const read = await send(`/api/work-packages/${workPackageId}/work-items`, token);
    const tree = (await read.json()) as {
      workItems: { id: string; estimates: Record<string, unknown> }[];
    };
    expect(tree.workItems.find(({ id }) => id === workItemId)?.estimates).toEqual({});
  });

  it('keeps node service refusals and old-shape assignment', async () => {
    const { token, send, workPackageId, devId } = await setup();
    const parentId = await addWorkItem(send, token, workPackageId, {
      parentId: null,
      name: 'Parent',
    });
    const childId = await addWorkItem(send, token, workPackageId, { parentId, name: 'Child' });
    for (const [stepNodeId, status, error] of [
      [`sn1.${parentId}.${devId}`, 409, 'rolled_up'],
      [`sn1.${childId}.${crypto.randomUUID()}`, 404, 'unknown_step'],
    ] as const) {
      const refusal = await command(send, token, workPackageId, {
        kind: 'setEstimate',
        stepNodeId,
        days: { optimistic: 1, realistic: 2, pessimistic: 3 },
      });
      expect(refusal.status).toBe(status);
      expect(await refusal.json()).toEqual({ error, at: 0, kind: 'setEstimate' });
    }
    const oldShape = await command(send, token, workPackageId, {
      kind: 'setAssignee',
      workItemId: childId,
      stepId: devId,
      personId: null,
    });
    expect(oldShape.status).toBe(200);
    expect(((await oldShape.json()) as { results: unknown[] }).results).toEqual([{ index: 0 }]);
  });

  it('refuses parent and unknown-step node addresses for clears and assignment', async () => {
    const { token, send, workPackageId, devId } = await setup();
    const parentId = await addWorkItem(send, token, workPackageId, {
      parentId: null,
      name: 'Parent',
    });
    const childId = await addWorkItem(send, token, workPackageId, { parentId, name: 'Child' });
    for (const [stepNodeId, status, error] of [
      [`sn1.${childId}.${crypto.randomUUID()}`, 404, 'unknown_step'],
      [`sn1.${parentId}.${devId}`, 409, 'rolled_up'],
    ] as const) {
      for (const fields of [
        { kind: 'clearEstimate' },
        { kind: 'clearActual' },
        { kind: 'clearProgress' },
        { kind: 'clearMeasure', metric: 'hours' },
        { kind: 'setAssignee', personId: null },
      ]) {
        const refusal = await command(send, token, workPackageId, { ...fields, stepNodeId });
        expect(refusal.status).toBe(status);
        expect(await refusal.json()).toEqual({ error, at: 0, kind: fields.kind });
      }
    }
    const legacy = await command(send, token, workPackageId, {
      kind: 'clearEstimate',
      workItemId: parentId,
      stepId: devId,
    });
    expect(legacy.status).toBe(200);
  });

  it('checks membership of a batch ref before an ignored literal work-item ID', async () => {
    const { token, send, workPackageId, devId } = await setup();
    const reply = await send(`/api/work-packages/${workPackageId}/commands`, token, {
      method: 'POST',
      body: JSON.stringify({
        commands: [
          { kind: 'createWorkItem', ref: 'new', parentId: null, afterId: null, name: 'New' },
          {
            kind: 'setEstimate',
            workItemRef: 'new',
            workItemId: crypto.randomUUID(),
            stepId: devId,
            days: { optimistic: 1, realistic: 2, pessimistic: 3 },
          },
        ],
      }),
    });
    expect(reply.status).toBe(200);
  });

  it('applies a command batch, answering the id each ref became and the undo state', async () => {
    const { token, send, workPackageId, devId } = await setup();
    const res = await send(`/api/work-packages/${workPackageId}/commands`, token, {
      method: 'POST',
      body: JSON.stringify({
        commands: [
          { kind: 'createWorkItem', ref: 'strip', parentId: null, afterId: null, name: 'Strip' },
          { kind: 'createWorkItem', ref: 'sand', parentId: null, afterRef: 'strip', name: 'Sand' },
          {
            kind: 'setEstimate',
            workItemRef: 'sand',
            stepId: devId,
            days: { optimistic: 1, realistic: 2, pessimistic: 3 },
          },
          { kind: 'addDependency', workItemRef: 'sand', predecessorRef: 'strip' },
        ],
      }),
    });
    expect(res.status).toBe(200);
    const body = (await res.json()) as {
      results: { index: number; ref?: string; id?: string }[];
      undoable: boolean;
      redoable: boolean;
    };
    expect(body.results.map((each) => [each.index, each.ref ?? null, typeof each.id])).toEqual([
      [0, 'strip', 'string'],
      [1, 'sand', 'string'],
      [2, null, 'undefined'],
      [3, null, 'undefined'],
    ]);
    expect(body.undoable).toBe(true);
    expect(body.redoable).toBe(false);

    const tree = await send(`/api/work-packages/${workPackageId}/work-items`, token);
    const rows = (await tree.json()) as { workItems: { number: string; name: string }[] };
    expect(rows.workItems.map((w) => [w.number, w.name])).toEqual([
      ['010', 'Strip'],
      ['020', 'Sand'],
    ]);
  });

  it('has no payload field named roleId', async () => {
    const { token, send, workPackageId, devId } = await setup();
    await send(`/api/work-packages/${workPackageId}/commands`, token, {
      method: 'POST',
      body: JSON.stringify({
        commands: [
          { kind: 'createWorkItem', ref: 'strip', parentId: null, afterId: null, name: 'Strip' },
          {
            kind: 'setEstimate',
            workItemRef: 'strip',
            stepId: devId,
            days: { optimistic: 1, realistic: 2, pessimistic: 3 },
          },
        ],
      }),
    });

    const tree = await send(`/api/work-packages/${workPackageId}/work-items`, token);
    const plan: unknown = await tree.json();

    /*
      Every key at every depth, because the wire is the contract and a single
      surviving `roleId` on one nested shape is the whole of what design D3
      refused to ship a compatibility layer for. The **values** are ids the
      work package generated, so only the names are read.

      Proof: `scheduledSlices` in `work-item.service.ts` given the old spelling
      back — `.map(([id, placed]) => ({ id, roleId: placed.stepId, ...placed }))`.
      This failed on `expect(received).toEqual(expected)` with
      `+ [ "slices[0].roleId", "slices[1].roleId" ]`. Watched 2026-08-29.

      The **first** site tried was `slicesOf`'s own push, and that one passed:
      the payload's slices are rebuilt from the scheduler's placement, so a
      field added before the schedule never reaches the wire. A negative has to
      be injected where the fault would live.
    */
    const stale: string[] = [];
    const walk = (node: unknown, at: string): void => {
      if (Array.isArray(node)) {
        node.forEach((each, index) => {
          walk(each, `${at}[${String(index)}]`);
        });
        return;
      }
      if (node === null || typeof node !== 'object') return;
      for (const [key, value] of Object.entries(node)) {
        const here = at === '' ? key : `${at}.${key}`;
        if (/^(role|roles|roleId|roleIds)$/.test(key)) stale.push(here);
        // The estimate and actual records are keyed by a step's **id**, so
        // their keys are the work package's uuids and not names to be read. Their
        // values still are.
        walk(value, here);
      }
    };
    walk(plan, '');

    expect(stale).toEqual([]);
    // And the payload really was walked, so the emptiness above is a reading
    // rather than a shape nobody entered.
    expect(JSON.stringify(plan)).toContain('stepId');
  });

  it('refuses a batch at the failing command, naming its index and kind, with nothing applied', async () => {
    const { token, send, workPackageId, writes } = await setup();
    const initialOwners = writes.uow.calls.length;
    const res = await send(`/api/work-packages/${workPackageId}/commands`, token, {
      method: 'POST',
      body: JSON.stringify({
        commands: [
          { kind: 'createWorkItem', ref: 'a', parentId: null, afterId: null, name: 'A' },
          {
            kind: 'setEstimate',
            workItemRef: 'a',
            stepId: 'no-such-step',
            days: { optimistic: 1, realistic: 2, pessimistic: 3 },
          },
        ],
      }),
    });
    expect(res.status).toBe(404);
    expect(await res.json()).toEqual({ error: 'unknown_step', at: 1, kind: 'setEstimate' });
    // The stores here are the in-memory fixtures, which no rollback can undo;
    // what this layer can prove is that the route opened one unit of work and
    // refused it. That the rollback takes the create with it is
    // `plan-commands.test.ts`'s and the kit's, on real SQLite.
    expect(writes.uow.calls.slice(initialOwners)).toEqual(['begin', 'rollback']);
  });

  it('applies a directory batch at its own route, no work package in the path', async () => {
    const { token, send } = await setup();
    const res = await send('/api/directory/commands', token, {
      method: 'POST',
      body: JSON.stringify({ commands: [{ kind: 'createTag', ref: 't', name: 'regulatory' }] }),
    });
    expect(res.status).toBe(200);
    const body = (await res.json()) as {
      results: { ref?: string; id?: string; entity?: unknown }[];
    };
    expect(body.results[0]?.ref).toBe('t');
    expect(body.results[0]?.entity).toMatchObject({ name: 'regulatory' });
    const tags = await send('/api/tags', token);
    expect(((await tags.json()) as { tags: { name: string }[] }).tags.map((t) => t.name)).toEqual([
      'regulatory',
    ]);
  });

  it('validates each command with the write’s own parser, refusing by index and code', async () => {
    // The single routes' hand parsers are the API's input validation, and a
    // batch goes through the same ones: a parent that is not an id, a priority
    // below one, a malformed estimate, a negative actual, an unknown delete
    // strategy, a team name that is not text — each refused as its route
    // refused it, with the command's index beside the code.
    // Proof: the per-kind dispatch replaced by the bare `kind` check, every
    // case below answered 200 or a service refusal instead. Watched,
    // 2026-08-29.
    const { token, send, workPackageId, devId } = await setup();
    const refused = async (step: Record<string, unknown>, error: string) => {
      const res = await command(send, token, workPackageId, step);
      expect(res.status, error).toBe(400);
      expect(await res.json(), error).toEqual({ error, at: 0, kind: step['kind'] });
    };
    await refused({ kind: 'createWorkItem', parentId: 5 }, 'parentId_must_be_id_or_null');
    await refused(
      { kind: 'patchWorkItem', workItemId: 'w', patch: { priority: 0 } },
      'priority_must_be_a_whole_number_from_1',
    );
    await refused(
      { kind: 'setEstimate', workItemId: 'w', stepId: devId, days: { optimistic: 'x' } },
      'invalid_estimate',
    );
    await refused(
      { kind: 'setActual', workItemId: 'w', stepId: devId, days: -1 },
      'invalid_actual',
    );
    await refused(
      { kind: 'deleteWorkItem', workItemId: 'w', strategy: 'nuke' },
      'unknown_strategy',
    );
    await refused({ kind: 'createTeam', name: 5 }, 'name_must_be_text');
    await refused(
      { kind: 'setCapacity', teamId: 't', size: 0 },
      'size_must_be_a_whole_number_from_1',
    );
    await refused({ kind: 'setPriorityBands', bands: [] }, 'bands_must_number_5');
  });

  it('refuses a batch that is not a list of known commands before applying any', async () => {
    // Proof: the cap dropped from the runner, the 201 case answered 200.
    // Watched, 2026-08-29.
    const { token, send, workPackageId } = await setup();
    const shape = await command(send, token, workPackageId, { kind: 'renameEverything' });
    expect(shape.status).toBe(400);
    expect(await shape.json()).toEqual({ error: 'unknown_kind', at: 0 });

    const derived = await command(send, token, workPackageId, {
      kind: 'createWorkItem',
      name: 'X',
      number: '010',
    });
    expect(derived.status).toBe(400);
    expect(await derived.json()).toEqual({
      error: 'number_is_derived',
      at: 0,
      kind: 'createWorkItem',
    });

    const many = await send(`/api/work-packages/${workPackageId}/commands`, token, {
      method: 'POST',
      body: JSON.stringify({
        commands: Array.from({ length: 201 }, (_, n) => ({
          kind: 'createWorkItem',
          name: `Row ${String(n)}`,
        })),
      }),
    });
    expect(many.status).toBe(400);
    expect(await many.json()).toEqual({
      error: 'too_many_commands',
      at: 200,
      kind: 'createWorkItem',
    });
    const tree = await send(`/api/work-packages/${workPackageId}/work-items`, token);
    expect(((await tree.json()) as { workItems: unknown[] }).workItems).toEqual([]);
  });

  it('creates a work item and reads it back numbered', async () => {
    const { token, send, workPackageId } = await setup();

    const created = await command(send, token, workPackageId, {
      kind: 'createWorkItem',
      parentId: null,
      afterId: null,
      name: 'Strip',
    });
    expect(created.status).toBe(200);

    const tree = await send(`/api/work-packages/${workPackageId}/work-items`, token);
    const body = (await tree.json()) as { workItems: { number: string; name: string }[] };
    expect(body.workItems.map((w) => [w.number, w.name])).toEqual([['010', 'Strip']]);
  });

  it('tells the reader how much of the plan is waiting for a person', async () => {
    // The schedule header's "N tasks wait for a person" reads this. It rides on
    // the tree because that is the read that happens after every change which
    // could move it — and it has to leave be-01 to be of any use, which is what
    // this asserts and the service tests cannot.
    const { token, send, workPackageId, devId } = await setup();
    const first = await addWorkItem(send, token, workPackageId, { parentId: null, name: 'Strip' });
    const second = await addWorkItem(send, token, workPackageId, { parentId: null, name: 'Sand' });
    // Through the directory route, because the assignment write reads the
    // person inside its own transaction and refuses an id the directory does
    // not hold.
    const personId = await addToDirectory(send, token, 'createPerson', 'Ada');
    for (const [id, days] of [
      [first, 3],
      [second, 2],
    ] as const) {
      const res = await send(`/api/work-packages/${workPackageId}/commands`, token, {
        method: 'POST',
        body: JSON.stringify({
          commands: [
            {
              kind: 'setEstimate',
              workItemId: id,
              stepId: devId,
              days: { optimistic: days, realistic: days, pessimistic: days },
            },
            { kind: 'setAssignee', workItemId: id, stepId: devId, personId },
          ],
        }),
      });
      expect(res.status).toBe(200);
    }

    const tree = await send(`/api/work-packages/${workPackageId}/work-items`, token);
    const body = (await tree.json()) as {
      waitingForPerson: number;
      workItems: { name: string; schedule: { earliestStart: number } }[];
      slices: {
        id: string;
        workItemId: string;
        boundBy: string;
        resourcePredecessorId: string | null;
      }[];
    };

    expect(body.waitingForPerson).toBe(1);
    // The slices leave the process, not merely the service: the route spreads
    // the tree, so this is what says the array survives serialisation to JSON
    // and the ids in it still refer to each other on the other side.
    const held = body.slices.filter((one) => one.boundBy === 'person');
    // One work item: Ada does all four slices, and the two `QA`s nobody
    // estimated take no schedule time and occupy nobody. Her day is `Strip`
    // Dev 0→3 then `Sand` Dev 3→5, so only `Sand`'s Dev waits for her.
    expect(held.map((one) => one.workItemId)).toEqual([second]);
    // Named rather than indexed: the assertion is about `Sand`'s Dev, which is
    // the slice the original claim was about, and an index would follow
    // whichever slice the payload happened to list first.
    const sandsDev = held.find((one) => one.workItemId === second);
    expect(sandsDev?.resourcePredecessorId).toBe(
      body.slices.find((one) => one.workItemId === first && one.boundBy === 'workPackageStart')
        ?.id ?? null,
    );
    // In tree order, which is the reverse of the order they were added: each
    // was created with no `afterId` and therefore in front of the other.
    expect(body.workItems.map((w) => [w.name, w.schedule.earliestStart])).toEqual([
      ['Sand', 3],
      ['Strip', 0],
    ]);
  });

  it('reports the sequence the tree was read at', async () => {
    // The client subscribes after this read, so without a sequence it has no
    // baseline to resume from and an edit landing between the two is lost.
    const { token, send, workPackageId } = await setup();

    const fresh = await send(`/api/work-packages/${workPackageId}/work-items`, token);
    expect(((await fresh.json()) as { seq: number }).seq).toBe(-1);

    // Two batches, not one batch of two: a batch is one broadcast, and the
    // sequence counts broadcasts.
    await addWorkItem(send, token, workPackageId, { parentId: null, name: 'Strip' });
    await addWorkItem(send, token, workPackageId, { parentId: null, name: 'Sand' });

    const after = await send(`/api/work-packages/${workPackageId}/work-items`, token);
    expect(((await after.json()) as { seq: number }).seq).toBe(1);
  });

  it('refuses an earliest start that is not a calendar day', async () => {
    // The column is text, so a stored non-day would throw on every later read
    // of the work package. A 400 on one request is the cheap end of that.
    const { token, send, workPackageId } = await setup();
    const id = await addWorkItem(send, token, workPackageId, { parentId: null, name: 'Strip' });

    for (const bad of ['next tuesday', '2026-02-31', '06/08/2026', 7]) {
      const res = await command(send, token, workPackageId, {
        kind: 'patchWorkItem',
        workItemId: id,
        patch: { startNoEarlierThan: bad },
      });
      expect([res.status, JSON.stringify(bad)]).toEqual([400, JSON.stringify(bad)]);
    }
  });

  it('takes an earliest start and gives it back, and clears it', async () => {
    const { token, send, workPackageId } = await setup();
    const id = await addWorkItem(send, token, workPackageId, { parentId: null, name: 'Strip' });

    const set = await command(send, token, workPackageId, {
      kind: 'patchWorkItem',
      workItemId: id,
      patch: { startNoEarlierThan: '2026-08-12' },
    });
    expect(set.status).toBe(200);
    expect(await firstRow(send, token, workPackageId)).toMatchObject({
      startNoEarlierThan: '2026-08-12',
    });

    const cleared = await command(send, token, workPackageId, {
      kind: 'patchWorkItem',
      workItemId: id,
      patch: { startNoEarlierThan: null },
    });
    expect(cleared.status).toBe(200);
    expect(await firstRow(send, token, workPackageId)).toMatchObject({ startNoEarlierThan: null });
  });

  it('takes the words beside the date, and gives them back', async () => {
    // The sentence this whole change exists to make sayable: *"blocked until the
    // 12th, waiting on client sign-off"*, as one date and one reason and no new
    // state anywhere.
    const { token, send, workPackageId } = await setup();
    const id = await addWorkItem(send, token, workPackageId, { parentId: null, name: 'Strip' });

    const set = await command(send, token, workPackageId, {
      kind: 'patchWorkItem',
      workItemId: id,
      patch: {
        startNoEarlierThan: '2026-09-12',
        startNoEarlierThanReason: 'waiting on client sign-off',
      },
    });

    expect(set.status).toBe(200);
    expect(await firstRow(send, token, workPackageId)).toMatchObject({
      startNoEarlierThan: '2026-09-12',
      startNoEarlierThanReason: 'waiting on client sign-off',
    });
  });

  it("refuses a deadline before the work package's first working day, naming the row and day zero", async () => {
    // 6.1's only deadline-specific rejection, through the route, because the
    // status is half the answer: **422 and not 400**, over the batch route's own
    // 400 default. The body parses, the row exists and the date is a real
    // `IsoDate` — what is wrong is the value against this work package, and a 400
    // would send a client back to check its syntax.
    //
    // Day zero is the **first workday on or after** the work package start, not the
    // start itself: 2026-03-01 is a Sunday, so a deadline on the Friday before
    // is refused against 2026-03-02.
    const { token, send, workPackageId } = await setup();
    const started = await send(`/api/work-packages/${workPackageId}`, token, {
      method: 'PATCH',
      body: JSON.stringify({ startDate: '2026-03-01' }),
    });
    expect(started.status).toBe(200);
    const id = await addWorkItem(send, token, workPackageId, { parentId: null, name: 'Strip' });

    const early = await command(send, token, workPackageId, {
      kind: 'patchWorkItem',
      workItemId: id,
      patch: { deadline: '2026-02-27' },
    });

    expect(early.status).toBe(422);
    expect(await early.json()).toEqual({
      error: 'deadline_before_work_package_start',
      workItemId: id,
      workPackageDayZero: '2026-03-02',
      at: 0,
      kind: 'patchWorkItem',
    });
    expect(await firstRow(send, token, workPackageId)).toMatchObject({ deadline: null });

    // And day zero itself is taken, so the refusal is a boundary rather than a
    // ban: a check written with `<=` would refuse this too.
    const onDayZero = await command(send, token, workPackageId, {
      kind: 'patchWorkItem',
      workItemId: id,
      patch: { deadline: '2026-03-02' },
    });

    expect(onDayZero.status).toBe(200);
    expect(await firstRow(send, token, workPackageId)).toMatchObject({ deadline: '2026-03-02' });

    for (const deadline of ['2026-03-01', '0000-01-02', '0000-01-01']) {
      const refused = await command(send, token, workPackageId, {
        kind: 'patchWorkItem',
        workItemId: id,
        patch: { deadline },
      });
      expect(refused.status).toBe(422);
      expect(await refused.json()).toEqual({
        error: 'deadline_before_work_package_start',
        workItemId: id,
        workPackageDayZero: '2026-03-02',
        at: 0,
        kind: 'patchWorkItem',
      });
    }
    expect(await firstRow(send, token, workPackageId)).toMatchObject({ deadline: '2026-03-02' });
  });

  it('refuses a deadline that is not a date, the way every other malformed field is refused', async () => {
    // 6.1's other half, and the one the plan text got wrong: a non-`IsoDate`
    // goes through the **existing** malformed-payload path, and that path
    // answers **400**, not 422 — `asOptionalDate` throws `BadRequest` and the
    // batch route's own default is 400. Asserted rather than assumed, because
    // "the existing path" is the requirement and its status is whatever the
    // existing path already says. See `tasks.md` 6.1, corrected against this.
    const { token, send, workPackageId } = await setup();
    const id = await addWorkItem(send, token, workPackageId, { parentId: null, name: 'Strip' });

    const malformed = await command(send, token, workPackageId, {
      kind: 'patchWorkItem',
      workItemId: id,
      patch: { deadline: 'the end of March' },
    });

    expect(malformed.status).toBe(400);
    expect(await malformed.json()).toEqual({
      error: 'deadline_must_be_a_date',
      at: 0,
      kind: 'patchWorkItem',
    });
    expect(await firstRow(send, token, workPackageId)).toMatchObject({ deadline: null });
  });

  it('denies restricted legacy deadlines to creator and stranger', async () => {
    // This legacy fixture uses LEGACY_EDIT_ADMISSION: creator metadata grants
    // no restricted write authority. Both accounts must leave the deadline unset.
    const { register, send } = buildHarness();
    const owner = await register('owner');
    const stranger = await register('stranger');
    const created = await send('/api/work-packages', owner, {
      method: 'POST',
      body: JSON.stringify({ projectId: PROJECT_ID, name: 'Restricted' }),
    });
    const { workPackage } = (await created.json()) as { workPackage: { id: string } };
    const id = await addWorkItem(send, owner, workPackage.id, { parentId: null, name: 'Strip' });
    await send(`/api/work-packages/${workPackage.id}`, owner, {
      method: 'PATCH',
      body: JSON.stringify({ restricted: true }),
    });

    const mine = await command(send, owner, workPackage.id, {
      kind: 'patchWorkItem',
      workItemId: id,
      patch: { deadline: '2026-03-31' },
    });
    expect(mine.status).toBe(403);
    expect(await mine.json()).toEqual({
      error: 'forbidden',
      at: 0,
      kind: 'patchWorkItem',
    });
    expect(await firstRow(send, owner, workPackage.id)).toMatchObject({ deadline: null });

    // The stranger receives the same batch refusal and cannot set the deadline.
    const theirs = await command(send, stranger, workPackage.id, {
      kind: 'patchWorkItem',
      workItemId: id,
      patch: { deadline: '2026-04-30' },
    });
    expect(theirs.status).toBe(403);
    expect(await theirs.json()).toEqual({
      error: 'forbidden',
      at: 0,
      kind: 'patchWorkItem',
    });
    expect(await firstRow(send, owner, workPackage.id)).toMatchObject({ deadline: null });

    // The half that bites, and the one an owner-only gate would fail: on an
    // **unrestricted** work package the existing authorization lets any signed-in
    // account edit a work item, so it must let that account set a deadline. The
    // 403 above alone would pass under a new owner-only rule; this will not.
    const open = await send('/api/work-packages', owner, {
      method: 'POST',
      body: JSON.stringify({ projectId: PROJECT_ID, name: 'Open' }),
    });
    const { workPackage: openWorkPackage } = (await open.json()) as { workPackage: { id: string } };
    const openId = await addWorkItem(send, owner, openWorkPackage.id, {
      parentId: null,
      name: 'Strip',
    });

    const byStranger = await command(send, stranger, openWorkPackage.id, {
      kind: 'patchWorkItem',
      workItemId: openId,
      patch: { deadline: '2026-04-30' },
    });

    expect(byStranger.status).toBe(200);
    expect(await firstRow(send, stranger, openWorkPackage.id)).toMatchObject({
      deadline: '2026-04-30',
    });
  });

  it('refuses a reason with no date, and takes the pair away together', async () => {
    // Both halves of the pair rule through the route, because the status is half
    // the answer: 400 and not 409 — there is no state of the plan in which words
    // about a floor that is not there mean anything, so the request is malformed
    // rather than out of date.
    const { token, send, workPackageId } = await setup();
    const id = await addWorkItem(send, token, workPackageId, { parentId: null, name: 'Strip' });
    const patch = (fields: Record<string, unknown>) =>
      command(send, token, workPackageId, { kind: 'patchWorkItem', workItemId: id, patch: fields });

    const orphan = await patch({ startNoEarlierThanReason: 'waiting on client sign-off' });
    expect(orphan.status).toBe(400);
    expect(await orphan.json()).toEqual({
      error: 'not_before_reason_needs_a_date',
      at: 0,
      kind: 'patchWorkItem',
    });

    await patch({
      startNoEarlierThan: '2026-09-12',
      startNoEarlierThanReason: 'waiting on client sign-off',
    });

    // The date pulled out from under the words: the request a client makes by
    // forgetting, and the one the Not before cell has to get right.
    const halfCleared = await patch({ startNoEarlierThan: null });
    expect(halfCleared.status).toBe(400);
    expect(await halfCleared.json()).toEqual({
      error: 'not_before_reason_needs_a_date',
      at: 0,
      kind: 'patchWorkItem',
    });

    const cleared = await patch({ startNoEarlierThan: null, startNoEarlierThanReason: null });
    expect(cleared.status).toBe(200);
    expect(await firstRow(send, token, workPackageId)).toMatchObject({
      startNoEarlierThan: null,
      startNoEarlierThanReason: null,
    });
  });

  it('refuses a reason that is not text, and one longer than a sentence', async () => {
    // The boundary checks, which are the only ones there are: the column is
    // `text` and SQLite counts no characters, so a paragraph pasted here would
    // be stored whole and cover the chart it was meant to explain.
    const { token, send, workPackageId } = await setup();
    const id = await addWorkItem(send, token, workPackageId, { parentId: null, name: 'Strip' });
    const patch = (fields: Record<string, unknown>) =>
      command(send, token, workPackageId, { kind: 'patchWorkItem', workItemId: id, patch: fields });
    await patch({ startNoEarlierThan: '2026-09-12' });

    for (const bad of [7, true, { text: 'waiting' }, ['waiting']]) {
      const res = await patch({ startNoEarlierThanReason: bad });
      expect([res.status, JSON.stringify(bad)]).toEqual([400, JSON.stringify(bad)]);
    }

    const tooLong = await patch({ startNoEarlierThanReason: 'x'.repeat(201) });
    expect(tooLong.status).toBe(400);
    expect(await tooLong.json()).toEqual({
      error: 'startNoEarlierThanReason_must_be_at_most_200_characters',
      at: 0,
      kind: 'patchWorkItem',
    });

    const atTheEdge = await patch({ startNoEarlierThanReason: 'x'.repeat(200) });
    expect(atTheEdge.status).toBe(200);
  });

  it('stores a blank reason as no reason at all, and trims the rest', async () => {
    // One spelling per fact. Emptying the field is how a reader takes the words
    // off, and a stored `''` would be a second spelling of "nobody has said"
    // that every reader would have to fold — and that the pair rule would then
    // refuse to let anybody clear the date beside.
    //
    // The blank arrives on a row that has a date, so what is being tested is the
    // normalisation and not the pair rule: `''` becoming `null` is legal here
    // either way.
    const { token, send, workPackageId } = await setup();
    const id = await addWorkItem(send, token, workPackageId, { parentId: null, name: 'Strip' });
    const patch = (fields: Record<string, unknown>) =>
      command(send, token, workPackageId, { kind: 'patchWorkItem', workItemId: id, patch: fields });
    await patch({ startNoEarlierThan: '2026-09-12' });

    const trimmed = await patch({ startNoEarlierThanReason: '  waiting on client sign-off  ' });
    expect(trimmed.status).toBe(200);
    expect(await firstRow(send, token, workPackageId)).toMatchObject({
      startNoEarlierThanReason: 'waiting on client sign-off',
    });

    for (const blank of ['', '   ', '\n\t']) {
      const res = await patch({ startNoEarlierThanReason: blank });
      expect([res.status, JSON.stringify(blank)]).toEqual([200, JSON.stringify(blank)]);
      expect(await firstRow(send, token, workPackageId)).toMatchObject({
        startNoEarlierThanReason: null,
      });
    }
  });

  it('refuses a priority that is not a whole number of 1 or more', async () => {
    // The column is an integer and the leveller reads it as a priority, so a 0, a
    // negative or a fraction is a number nobody could have meant — and a priority
    // nothing else in the system would ever question. Refused here, where the
    // request is still one request, rather than found later in a queue order
    // nobody can explain.
    const { token, send, workPackageId } = await setup();
    const id = await addWorkItem(send, token, workPackageId, { parentId: null, name: 'Strip' });
    const patch = (fields: Record<string, unknown>) =>
      command(send, token, workPackageId, { kind: 'patchWorkItem', workItemId: id, patch: fields });
    await patch({ priority: 3 });

    // No `NaN` and no infinity here: JSON has no literal for either, and
    // `JSON.stringify` sends `null` for both — which is a request to clear the
    // priority and is accepted. `Number.isSafeInteger` still refuses them for any
    // caller that is not a request body. `1e20` is the reachable end of the
    // same question: a number JSON carries and an integer column cannot.
    for (const bad of [0, -1, 1.5, '2', true, 1e20]) {
      const res = await patch({ priority: bad });
      // The value is carried into the assertion so a failure names which of
      // them got through, rather than reporting `400 !== 200` seven times.
      expect([res.status, String(bad)]).toEqual([400, String(bad)]);
    }

    // Nothing was written by any of them: the work item still holds the priority it
    // had before the refusals.
    const tree = await send(`/api/work-packages/${workPackageId}/work-items`, token);
    const { workItems } = (await tree.json()) as { workItems: { priority: number | null }[] };
    expect(workItems[0]?.priority).toBe(3);
  });

  it('takes a name per external ref, and bounds its length', async () => {
    // Dany, 2026-09-09: *"every link must have a name"*. The round trip is the
    // whole of what the wire has to promise — the name is the reader's own words
    // and nothing derives, fetches or normalises it — plus the one thing the
    // shape cannot say, which is how long it may be.
    const { token, send, workPackageId } = await setup();
    const id = await addWorkItem(send, token, workPackageId, { parentId: null, name: 'Strip' });
    const patch = (fields: Record<string, unknown>) =>
      command(send, token, workPackageId, { kind: 'patchWorkItem', workItemId: id, patch: fields });
    const refs = async (): Promise<
      { id: string; systemId: string; url: string; name: string }[]
    > => {
      const row = await firstRow(send, token, workPackageId);
      return row['externalRefs'] as {
        id: string;
        systemId: string;
        url: string;
        name: string;
      }[];
    };

    const named = await patch({
      externalRefs: [
        {
          systemId: 'sys-jira-issue',
          url: 'https://acme.atlassian.net/browse/SHED-9',
          name: 'SHED-9 Strip the walls',
        },
      ],
    });
    expect(named.status).toBe(200);
    // The minted id is the store's and this route never states one, so it is
    // read off the row rather than asserted: what the round trip has to promise
    // is the three fields the caller sent.
    expect((await refs()).map(({ systemId, url, name }) => ({ systemId, url, name }))).toEqual([
      {
        systemId: 'sys-jira-issue',
        url: 'https://acme.atlassian.net/browse/SHED-9',
        name: 'SHED-9 Strip the walls',
      },
    ]);
    expect((await refs())[0]?.id).toMatch(/./);

    // A ref stated with no name at all is stored with `''` rather than refused:
    // naming a link is the reader's to do, and the card draws `refLabelOf(url)`
    // until they do.
    const unnamed = await patch({
      externalRefs: [{ systemId: 'sys-github-pr', url: 'https://github.com/o/r/pull/1' }],
    });
    expect(unnamed.status).toBe(200);
    expect((await refs()).map((each) => each.name)).toEqual(['']);

    // The cap, which is the only thing this route asserts about a name. The
    // `typeof` beside it in `asOptionalExternalRefs` is narrowing — the command
    // shape refuses a non-string first, and the case below records which of the
    // two answers a client actually meets.
    //
    // Proof: the length arm removed, and this failed on `Expected: 400 /
    // Received: 200` — the 301-character name accepted and stored. Watched
    // 2026-09-09.
    const tooLong = await patch({
      externalRefs: [
        {
          systemId: 'sys-github-pr',
          url: 'https://github.com/o/r/pull/2',
          name: 'x'.repeat(301),
        },
      ],
    });
    expect(tooLong.status).toBe(400);
    expect(await tooLong.json()).toEqual({
      error: 'externalRefs_entry_name_is_too_long',
      at: 0,
      kind: 'patchWorkItem',
    });
    // Exactly at the cap is a name somebody may honestly have, so it is stored.
    const atCap = await patch({
      externalRefs: [
        {
          systemId: 'sys-github-pr',
          url: 'https://github.com/o/r/pull/3',
          name: 'y'.repeat(300),
        },
      ],
    });
    expect(atCap.status).toBe(200);
    expect((await refs()).map((each) => each.name.length)).toEqual([300]);

    // **Which boundary answers what, measured rather than assumed.** The command
    // shape declares `'name?': 'string'`, which looks like it would refuse a
    // number before the parser ran. It does not: the shape refuses an unknown
    // **key** and lets a mistyped **value** through, so the parser is where a
    // non-text name stops. Both answers below came off `buildApp` in a probe on
    // 2026-09-09 and are written here so the next reader does not have to guess
    // which layer owns which.
    //
    // Proof: the `typeof` arm removed, and this failed on `- "error":
    // "externalRefs_entry_name_is_not_text" / + "error": "invalid_body"`. The
    // fault does not fall through to the length refusal, which is the third
    // thing this probe corrected: `(7).length` is `undefined`, `undefined >
    // 300` is false, so the ref is **written** with a number in its name column
    // and the tree read then fails its own response schema. A 400 either way and
    // a stored row that no reader can name. Watched 2026-09-09.
    for (const notText of [7, true, { key: 'SHED-9' }, ['SHED-9'], null]) {
      const res = await patch({
        externalRefs: [
          { systemId: 'sys-github-pr', url: 'https://github.com/o/r/pull/9', name: notText },
        ],
      });
      expect([res.status, JSON.stringify(notText)]).toEqual([400, JSON.stringify(notText)]);
      expect(await res.json()).toEqual({
        error: 'externalRefs_entry_name_is_not_text',
        at: 0,
        kind: 'patchWorkItem',
      });
    }
    // The key the shape does own, kept beside it so the split is visible rather
    // than described.
    const surprising = await patch({
      externalRefs: [
        { systemId: 'sys-github-pr', url: 'https://github.com/o/r/pull/9', surprise: true },
      ],
    });
    expect(surprising.status).toBe(400);
    expect(await surprising.json()).toEqual({ error: 'invalid_body' });

    // And nothing the refusals touched was written: the row still holds the ref
    // the last accepted patch left on it.
    expect((await refs()).map((each) => each.url)).toEqual(['https://github.com/o/r/pull/3']);
  });

  it('takes teamIds as a bounded whole set, including empty and duplicate payloads', async () => {
    // Dropping the parser arm makes the first write return 200 while the tree
    // remains empty. Dropping the cap makes the eleven-id request return 404
    // for an unknown member instead of refusing the malformed payload here.
    const { token, send, workPackageId } = await setup();
    const id = await addWorkItem(send, token, workPackageId, { parentId: null, name: 'Strip' });
    const alpha = await addToDirectory(send, token, 'createTeam', 'Alpha');
    const beta = await addToDirectory(send, token, 'createTeam', 'Beta');
    const patch = (fields: Record<string, unknown>) =>
      command(send, token, workPackageId, { kind: 'patchWorkItem', workItemId: id, patch: fields });

    const set = await patch({ teamIds: [beta, alpha, beta] });
    expect(set.status).toBe(200);
    let tree = await send(`/api/work-packages/${workPackageId}/work-items`, token);
    let body = (await tree.json()) as { workItems: { teamIds: string[] }[] };
    expect(body.workItems[0]?.teamIds).toEqual([alpha, beta].sort());

    const cleared = await patch({ teamIds: [] });
    expect(cleared.status).toBe(200);
    tree = await send(`/api/work-packages/${workPackageId}/work-items`, token);
    body = (await tree.json()) as { workItems: { teamIds: string[] }[] };
    expect(body.workItems[0]?.teamIds).toEqual([]);

    for (const bad of [null, alpha, [alpha, 7], { id: alpha }]) {
      const res = await patch({ teamIds: bad });
      expect([res.status, JSON.stringify(bad)]).toEqual([400, JSON.stringify(bad)]);
      expect(await res.json()).toEqual({
        error: 'teamIds_must_be_a_list_of_ids',
        at: 0,
        kind: 'patchWorkItem',
      });
    }

    const overCap = await patch({ teamIds: Array.from({ length: 11 }, () => alpha) });
    expect(overCap.status).toBe(400);
    expect(await overCap.json()).toEqual({
      error: 'teamIds_must_be_at_most_10',
      at: 0,
      kind: 'patchWorkItem',
    });
  });

  it('refuses mixed team arms before either can change the row', async () => {
    // Removing only the mutual-exclusion guard changes this exact 400 to a
    // 200 and lets request order decide which spelling wins.
    const { token, send, workPackageId } = await setup();
    const id = await addWorkItem(send, token, workPackageId, { parentId: null, name: 'Strip' });
    const alpha = await addToDirectory(send, token, 'createTeam', 'Alpha');
    const beta = await addToDirectory(send, token, 'createTeam', 'Beta');
    const patch = (fields: Record<string, unknown>) =>
      command(send, token, workPackageId, { kind: 'patchWorkItem', workItemId: id, patch: fields });
    await patch({ serviceTeamId: alpha });

    const mixed = await patch({ teamIds: [beta], serviceTeamId: beta });
    expect(mixed.status).toBe(400);
    expect(await mixed.json()).toEqual({
      error: 'cannot_send_both_teamIds_and_serviceTeamId',
      at: 0,
      kind: 'patchWorkItem',
    });
    const tree = await send(`/api/work-packages/${workPackageId}/work-items`, token);
    const { workItems } = (await tree.json()) as { workItems: { teamIds: string[] }[] };
    expect(workItems[0]?.teamIds).toEqual([alpha]);
  });

  it('answers 404 for an unknown teamIds member and leaves the set alone', async () => {
    const { token, send, workPackageId } = await setup();
    const id = await addWorkItem(send, token, workPackageId, { parentId: null, name: 'Strip' });
    const res = await command(send, token, workPackageId, {
      kind: 'patchWorkItem',
      workItemId: id,
      patch: { teamIds: [crypto.randomUUID()] },
    });
    expect(res.status).toBe(404);
    expect(await res.json()).toEqual({ error: 'unknown_team', at: 0, kind: 'patchWorkItem' });
    const tree = await send(`/api/work-packages/${workPackageId}/work-items`, token);
    const { workItems } = (await tree.json()) as { workItems: { teamIds: string[] }[] };
    expect(workItems[0]?.teamIds).toEqual([]);
  });

  it('refuses a service that is not an id, and writes the one that is', async () => {
    // The parse guard: a non-string is **400** — the body is malformed and no
    // plan anywhere would take it. The other half, an id the directory no longer
    // holds, is 404 and has its own test below.
    const { token, send, workPackageId } = await setup();
    const id = await addWorkItem(send, token, workPackageId, { parentId: null, name: 'Strip' });
    const patch = (fields: Record<string, unknown>) =>
      command(send, token, workPackageId, { kind: 'patchWorkItem', workItemId: id, patch: fields });

    // A bare id is among them since task 10.2 and is the addition worth naming:
    // the field takes a **list**, so the string that used to be the only legal
    // value is now the client sending one id where a set belongs — accepted, it
    // would write a join row per character.
    for (const bad of [7, true, 'one-service-id', { id: 'a' }]) {
      const res = await patch({ serviceIds: bad });
      // The value is carried into the assertion so a failure names which of
      // them got through rather than reporting `400 !== 200` four times.
      expect([res.status, JSON.stringify(bad)]).toEqual([400, JSON.stringify(bad)]);
      expect(await res.json()).toEqual({
        error: 'serviceIds_must_be_a_list_of_ids',
        at: 0,
        kind: 'patchWorkItem',
      });
    }

    // Nothing was written by any of them, and the field is on the wire at all —
    // an assertion of `toBeNull` alone would pass just as well against a route
    // that has never heard of it.
    const still = await send(`/api/work-packages/${workPackageId}/work-items`, token);
    const { workItems } = (await still.json()) as { workItems: { serviceIds: string[] }[] };
    expect(workItems[0]).toHaveProperty('serviceIds', []);

    // And a well-formed id goes through the parse, the service and the store to
    // the row: without it the four refusals above would pass over a route that
    // drops the field entirely. It caught exactly that — the in-memory fixture
    // merged every field but this one.
    //
    // The service is **created through the directory** rather than invented,
    // because since section 4 the store checks it: a random id is now the 404
    // the next test is about, and asserting a 200 on one would be asserting the
    // absence of the check.
    const serviceId = await addToDirectory(send, token, 'createService', 'Payments');
    const ok = await patch({ serviceIds: [serviceId] });
    expect(ok.status).toBe(200);
    // Read back off the tree: the command route answers `results`, never the
    // row — and when the retired `PATCH` did echo the row, its `service_id` was
    // the outgoing release's column, which this release no longer writes (task
    // 10.2). The tree is where the set lives, so the tree is what proves the
    // write.
    const tree = await send(`/api/work-packages/${workPackageId}/work-items`, token);
    const { workItems: written } = (await tree.json()) as { workItems: { serviceIds: string[] }[] };
    expect(written[0]).toHaveProperty('serviceIds', [serviceId]);
  });

  it('answers 404 for a service the directory does not hold, and writes nothing', async () => {
    // **Task 4.6, owed by section 3 and paid here.** `statusFor` maps
    // `unknown_service` onto 404 beside `unknown_team` and `unknown_tag`, and
    // until the directory could make a service that mapping was code no test
    // over this route ran: the in-memory work item store took any id at all, so
    // every patch naming a service came back 200. The refusal itself was already
    // proved over real SQLite in `undo.test.ts`; what was missing was the
    // **status** a client branches on, and this is it.
    const { token, send, workPackageId } = await setup();
    const id = await addWorkItem(send, token, workPackageId, { parentId: null, name: 'Strip' });

    const res = await command(send, token, workPackageId, {
      kind: 'patchWorkItem',
      workItemId: id,
      patch: { serviceIds: [crypto.randomUUID()] },
    });

    expect(res.status).toBe(404);
    expect(await res.json()).toEqual({ error: 'unknown_service', at: 0, kind: 'patchWorkItem' });

    // 404 and **nothing written**: a refusal that had already emptied and
    // rewritten the join would leave the row delivering a service the directory
    // cannot name.
    const still = await send(`/api/work-packages/${workPackageId}/work-items`, token);
    const { workItems } = (await still.json()) as { workItems: { serviceIds: string[] }[] };
    expect(workItems[0]).toHaveProperty('serviceIds', []);
  });

  it('records a service the row’s team does not own, rather than refusing it', async () => {
    // **Task 5.4.** The mismatch signals never block a write, and "we decided
    // not to validate" is invisible in a diff — an absent refusal looks exactly
    // like a refusal nobody has written yet. So the decision is asserted from
    // the outside: the patch that creates a mismatch comes back **200**, and
    // the mismatch is then readable from what the route stored.
    //
    // Dany's reason, 2026-08-20 23:18: the point is to "flag where teams build
    // something they do not own". A plan that refuses to record it cannot flag
    // it, and a tool that refuses what happened is a tool people work around.
    const { token, send, workPackageId } = await setup();
    const id = await addWorkItem(send, token, workPackageId, { parentId: null, name: 'Strip' });
    const patch = (fields: Record<string, unknown>) =>
      command(send, token, workPackageId, { kind: 'patchWorkItem', workItemId: id, patch: fields });

    const teamId = await addToDirectory(send, token, 'createTeam', 'Platform');
    const owns = await addToDirectory(send, token, 'createService', 'Auth');
    const doesNotOwn = await addToDirectory(send, token, 'createService', 'Payments');
    const owned = await directoryCommand(send, token, {
      kind: 'patchTeam',
      teamId,
      patch: { serviceIds: [owns] },
    });
    expect(owned.status).toBe(200);

    /**
     * The domain rule, run over what the route stored and what the directory
     * answers — the same pair fe-01 will filter on, rather than a second copy
     * of the rule written here.
     */
    const mismatchOf = async (workItemId: string): Promise<boolean> => {
      const tree = await send(`/api/work-packages/${workPackageId}/work-items`, token);
      const { workItems } = (await tree.json()) as {
        workItems: { id: string; teamIds: string[]; serviceIds: string[] }[];
      };
      const stored = workItems.find((each) => each.id === workItemId);
      const teams = await send('/api/teams', token);
      const { teams: listed } = (await teams.json()) as {
        teams: { id: string; serviceIds: string[] }[];
      };
      // The fold is gone, which is what task 10.2 named this line for: the tree
      // carries `serviceIds` off the join, so the rule is handed the stored set
      // rather than a set of nought or one built out of a column here.
      return builtByNonOwner({
        serviceIds: stored?.serviceIds ?? [],
        teamIds: stored?.teamIds ?? [],
        ownedServicesByTeam: new Map(listed.map((each) => [each.id, each.serviceIds])),
      });
    };

    // The **owned** service first, so this case can tell a working ownership
    // map from an absent one. Without it, `builtByNonOwner` below answers true
    // whether the map came back right or came back empty — the over-broad
    // report chunk 5's usage red exposed, one route over.
    const owning = await patch({ serviceTeamId: teamId, serviceIds: [owns] });

    expect(owning.status).toBe(200);
    expect(await mismatchOf(id)).toBe(false);

    const patched = await patch({ serviceIds: [doesNotOwn] });

    expect(patched.status).toBe(200);

    // And the mismatch is real in what came back, not merely unrefused: the row
    // reads back carrying the service its team does not own, and the rule says
    // so over the stored pair.
    const tree = await send(`/api/work-packages/${workPackageId}/work-items`, token);
    const { workItems } = (await tree.json()) as {
      workItems: { id: string; teamIds: string[]; serviceIds: string[] }[];
    };

    expect(workItems.find((each) => each.id === id)).toMatchObject({
      serviceIds: [doesNotOwn],
      teamIds: [teamId],
    });
    expect(await mismatchOf(id)).toBe(true);
  });

  // C2's landmine test — `puts a capacity floor on the wire, which nothing this
  // change ships can draw` — lived here, and its landmine is spent: C3 (#57)
  // taught `floorWordsOf` the word, and `capacity-per-work-package` retired the
  // `PATCH /api/teams/:id/size` it reached the floor through. Its successor is
  // `capacity-body.test.ts`'s `puts a capacity floor on the wire, which
  // fe-01 has been able to draw since C3`, over the route that replaced it.

  it('refuses a parallelism that is not a whole number of 1 or more', async () => {
    // The floor is load-bearing rather than tidy. The engine's duration is
    // `effort / width` and `width` is clamped from this number, so a stored 0
    // is a plan of `Infinity` dates with nothing on screen to say why — and
    // this validation is the whole of what stands between the two.
    const { token, send, workPackageId } = await setup();
    const id = await addWorkItem(send, token, workPackageId, { parentId: null, name: 'Strip' });
    const patch = (fields: Record<string, unknown>) =>
      command(send, token, workPackageId, { kind: 'patchWorkItem', workItemId: id, patch: fields });
    await patch({ maxParallel: 3 });

    for (const bad of [0, -1, 1.5, '3', true, 1e20]) {
      const res = await patch({ maxParallel: bad });
      // The value rides into the assertion so a failure names which of them got
      // through rather than reporting `400 !== 200` six times.
      expect([res.status, String(bad)]).toEqual([400, String(bad)]);
    }

    // `1e999` written straight into the body rather than through
    // `JSON.stringify`, which turns an `Infinity` into `null` — a request to
    // reset, and a perfectly legal one. `JSON.parse` does not: it reads the
    // literal as `Infinity`, and `Number.isSafeInteger(Infinity)` is false.
    // **This case cannot see the ceiling** — that is what `1001` below is for,
    // and writing only this one is how a range check that cannot fail has
    // shipped here before.
    const infinite = await send(`/api/work-packages/${workPackageId}/commands`, token, {
      method: 'POST',
      body: `{"commands":[{"kind":"patchWorkItem","workItemId":"${id}","patch":{"maxParallel":1e999}}]}`,
    });
    expect(infinite.status).toBe(400);

    const tree = await send(`/api/work-packages/${workPackageId}/work-items`, token);
    const { workItems } = (await tree.json()) as { workItems: { maxParallel: number }[] };
    expect(workItems[0]?.maxParallel).toBe(3);
  });

  it('refuses a parallelism above what a plan can mean', async () => {
    // A thousand is a product limit and is honest about being one. Injected
    // apart from the integer guard above because neither probe can see the
    // other's line: `1e999` is refused by `Number.isSafeInteger` whether or not
    // a ceiling exists, and `1001` passes the integer guard cleanly.
    const { token, send, workPackageId } = await setup();
    const id = await addWorkItem(send, token, workPackageId, { parentId: null, name: 'Strip' });
    const patch = (fields: Record<string, unknown>) =>
      command(send, token, workPackageId, { kind: 'patchWorkItem', workItemId: id, patch: fields });

    const refused = await patch({ maxParallel: 1001 });
    expect(refused.status).toBe(400);
    expect(await refused.json()).toEqual({
      error: 'maxParallel_must_be_at_most_1000',
      at: 0,
      kind: 'patchWorkItem',
    });

    const allowed = await patch({ maxParallel: 1000 });
    expect(allowed.status).toBe(200);
  });

  it('takes a parallelism and gives it back, resets it, and leaves it alone', async () => {
    const { token, send, workPackageId } = await setup();
    const id = await addWorkItem(send, token, workPackageId, { parentId: null, name: 'Strip' });
    const patch = (fields: Record<string, unknown>) =>
      command(send, token, workPackageId, { kind: 'patchWorkItem', workItemId: id, patch: fields });

    const set = await patch({ maxParallel: 4 });
    expect(set.status).toBe(200);
    expect(await firstRow(send, token, workPackageId)).toMatchObject({ maxParallel: 4 });

    // A patch that names something else leaves it standing: absent is not the
    // same request as null.
    const renamed = await patch({ name: 'Strip out' });
    expect(renamed.status).toBe(200);
    expect(await firstRow(send, token, workPackageId)).toMatchObject({
      name: 'Strip out',
      maxParallel: 4,
    });

    // `null` **resets** where a priority's clears: 1 and unset are one fact.
    const reset = await patch({ maxParallel: null });
    expect(reset.status).toBe(200);
    expect(await firstRow(send, token, workPackageId)).toMatchObject({ maxParallel: 1 });
  });

  it('refuses a parallelism on a row that has children', async () => {
    // A row with children has no slices of its own — `slicesOf` skips it — so a
    // number stored there decides nothing and would sit on screen looking as
    // though it did.
    const { token, send, workPackageId } = await setup();
    const id = await addWorkItem(send, token, workPackageId, { parentId: null, name: 'Strip' });
    await addWorkItem(send, token, workPackageId, { parentId: id, name: 'Sand' });

    const refused = await command(send, token, workPackageId, {
      kind: 'patchWorkItem',
      workItemId: id,
      patch: { maxParallel: 3 },
    });

    // 400 rather than `rolled_up`'s 409: nothing is rolled up here — a parent's
    // parallelism is not the sum of its children's — and the cell for it is
    // read-only on every parent row, so a client sending one is sending a field
    // it was never offered.
    expect(refused.status).toBe(400);
    expect(await refused.json()).toEqual({ error: 'has_children', at: 0, kind: 'patchWorkItem' });
    // And nothing was written: a refusal that answered 400 having stored the
    // number anyway would be the worse half of the same bug.
    const tree = await send(`/api/work-packages/${workPackageId}/work-items`, token);
    const { workItems } = (await tree.json()) as {
      workItems: { id: string; maxParallel: number }[];
    };
    expect(workItems.find((each) => each.id === id)?.maxParallel).toBe(1);
  });

  it('leaves an inert parallelism standing on a leaf that gains a child', async () => {
    // The other direction of the same rule, and deliberately **not** a cascade:
    // the write was legal when it was made, and rewriting somebody's number
    // because a row moved beneath it would be this tool editing a field nobody
    // asked it to. The number stops deciding anything and C3's cell says so.
    const { token, send, workPackageId } = await setup();
    const id = await addWorkItem(send, token, workPackageId, { parentId: null, name: 'Strip' });
    await command(send, token, workPackageId, {
      kind: 'patchWorkItem',
      workItemId: id,
      patch: { maxParallel: 3 },
    });

    await addWorkItem(send, token, workPackageId, { parentId: id, name: 'Sand' });

    const tree = await send(`/api/work-packages/${workPackageId}/work-items`, token);
    const { workItems } = (await tree.json()) as {
      workItems: { id: string; maxParallel: number }[];
    };
    expect(workItems.find((each) => each.id === id)?.maxParallel).toBe(3);
  });

  it('takes a priority and gives it back, and clears it', async () => {
    const { token, send, workPackageId } = await setup();
    const id = await addWorkItem(send, token, workPackageId, { parentId: null, name: 'Strip' });
    const patch = (fields: Record<string, unknown>) =>
      command(send, token, workPackageId, { kind: 'patchWorkItem', workItemId: id, patch: fields });
    const set = await patch({ priority: 42 });
    expect(set.status).toBe(200);
    expect(await firstRow(send, token, workPackageId)).toMatchObject({ priority: 42 });

    // No ceiling: `1 to infinity` was the ask, and a number a planner picks is
    // not the system's to bound.
    const big = await patch({ priority: 1_000_000 });
    expect(big.status).toBe(200);
    expect(await firstRow(send, token, workPackageId)).toMatchObject({ priority: 1_000_000 });

    const cleared = await patch({ priority: null });
    expect(cleared.status).toBe(200);
    expect(await firstRow(send, token, workPackageId)).toMatchObject({ priority: null });
  });

  it('refuses a client that tries to choose the number', async () => {
    // Numbers are the system's to decide. Accepting one silently would let a
    // client write a label that the next derivation overwrites without warning.
    const { token, send, workPackageId } = await setup();

    const res = await command(send, token, workPackageId, {
      kind: 'createWorkItem',
      parentId: null,
      afterId: null,
      name: 'Strip',
      number: '999',
    });

    expect(res.status).toBe(400);
    const tree = await send(`/api/work-packages/${workPackageId}/work-items`, token);
    expect(((await tree.json()) as { workItems: unknown[] }).workItems).toEqual([]);
  });

  it('refuses deleting a parent without a strategy', async () => {
    const { token, send, workPackageId } = await setup();
    const parentId = await addWorkItem(send, token, workPackageId, {
      parentId: null,
      name: 'Strip',
    });
    await addWorkItem(send, token, workPackageId, { parentId, name: 'Sockets' });

    const res = await command(send, token, workPackageId, {
      kind: 'deleteWorkItem',
      workItemId: parentId,
    });

    expect(res.status).toBe(400);
    expect(await res.json()).toEqual({
      error: 'strategy_required',
      at: 0,
      kind: 'deleteWorkItem',
    });
    const tree = await send(`/api/work-packages/${workPackageId}/work-items`, token);
    expect(((await tree.json()) as { workItems: unknown[] }).workItems).toHaveLength(2);
  });

  it('renames through a patchWorkItem command', async () => {
    const { token, send, workPackageId } = await setup();
    const id = await addWorkItem(send, token, workPackageId, { parentId: null, name: 'Strip' });

    const res = await command(send, token, workPackageId, {
      kind: 'patchWorkItem',
      workItemId: id,
      patch: { name: 'Strip the old wiring' },
    });

    expect(res.status).toBe(200);
    const tree = await send(`/api/work-packages/${workPackageId}/work-items`, token);
    const body = (await tree.json()) as { workItems: { name: string }[] };
    expect(body.workItems[0]?.name).toBe('Strip the old wiring');
  });

  it('refuses an out-of-order estimate at be-01, with no front end involved', async () => {
    // Called directly, so fe-01's copy of the schema is not in the path. This is
    // what proves the two tiers are independently guarded rather than be-01
    // trusting a client that shares its validation library.
    const { token, send, workPackageId, devId } = await setup();
    const id = await addWorkItem(send, token, workPackageId, { parentId: null, name: 'Strip' });

    const res = await command(send, token, workPackageId, {
      kind: 'setEstimate',
      workItemId: id,
      stepId: devId,
      days: { optimistic: 1, realistic: 5, pessimistic: 3 },
    });

    expect(res.status).toBe(400);
    expect(await res.json()).toEqual({ error: 'invalid_estimate', at: 0, kind: 'setEstimate' });
  });

  it('refuses the first estimate beyond the solver horizon and keeps the plan readable', async () => {
    const { token, send, workPackageId, devId } = await setup();
    const id = await addWorkItem(send, token, workPackageId, { parentId: null, name: 'Strip' });
    const days = MAX_ESTIMATE_DAYS + 1;

    const refused = await command(send, token, workPackageId, {
      kind: 'setEstimate',
      workItemId: id,
      stepId: devId,
      days: { optimistic: days, realistic: days, pessimistic: days },
    });

    expect(refused.status).toBe(422);
    expect(await refused.json()).toEqual({ error: 'invalid_estimate', at: 0, kind: 'setEstimate' });
    const tree = await send(`/api/work-packages/${workPackageId}/work-items`, token);
    expect(tree.status).toBe(200);
    expect(
      ((await tree.json()) as { workItems: { estimates: Record<string, unknown> }[] }).workItems[0]
        ?.estimates,
    ).toEqual({});
  });

  it('refuses a plan-level calendar overflow while preserving its legal control and recovery', async () => {
    const { token, send, workItems, actorId, workPackageId, devId } = await setup();
    const started = await send(`/api/work-packages/${workPackageId}`, token, {
      method: 'PATCH',
      body: JSON.stringify({ startDate: '2026-01-05' }),
    });
    expect(started.status).toBe(200);
    const first = await addWorkItem(send, token, workPackageId, { parentId: null, name: 'First' });
    const second = await addWorkItem(send, token, workPackageId, {
      parentId: null,
      name: 'Second',
    });
    const third = await addWorkItem(send, token, workPackageId, { parentId: null, name: 'Third' });
    for (const [workItemId, predecessorId] of [
      [second, first],
      [third, second],
    ]) {
      expect(
        (
          await command(send, token, workPackageId, {
            kind: 'addDependency',
            workItemId,
            predecessorId,
          })
        ).status,
      ).toBe(200);
    }
    const estimate = { optimistic: 30_000_000, realistic: 30_000_000, pessimistic: 30_000_000 };
    expect(
      (
        await command(send, token, workPackageId, {
          kind: 'setEstimate',
          workItemId: first,
          stepId: devId,
          days: estimate,
        })
      ).status,
    ).toBe(200);
    expect(
      (
        await command(send, token, workPackageId, {
          kind: 'setEstimate',
          workItemId: second,
          stepId: devId,
          days: estimate,
        })
      ).status,
    ).toBe(200);

    const control = await send(`/api/work-packages/${workPackageId}/work-items`, token);
    expect(control.status).toBe(200);
    const controlBody = (await control.json()) as {
      scheduleError: string | null;
      workItems: { id: string; dates: { startsOn: string; endsOn: string } | null }[];
    };
    expect(controlBody.scheduleError).toBeNull();
    expect(controlBody.workItems.find((row) => row.id === first)?.dates).toEqual({
      startsOn: '2026-01-05',
      endsOn: '+117018-02-06',
    });
    expect(controlBody.workItems.find((row) => row.id === second)?.dates).toEqual({
      startsOn: '+117018-02-09',
      endsOn: '+232010-03-12',
    });

    // Proof: removing the transaction's calendar-range preflight makes this
    // return 200 and leaves the following read in `calendar_range`.
    const refused = await command(send, token, workPackageId, {
      kind: 'setEstimate',
      workItemId: third,
      stepId: devId,
      days: estimate,
    });
    expect(refused.status).toBe(422);
    expect(await refused.json()).toEqual({ error: 'calendar_range', at: 0, kind: 'setEstimate' });

    // Seed the historical state through the service, which deliberately
    // bypasses the command transaction's new-plan guard. Its read is modeled,
    // and clearing the estimate is the recovery path a stranded work package needs.
    expect((await workItems.setEstimate(third, actorId, devId, estimate)).ok).toBe(true);
    const stranded = await send(`/api/work-packages/${workPackageId}/work-items`, token);
    expect(stranded.status).toBe(200);
    const unavailable = (await stranded.json()) as typeof controlBody;
    expect(unavailable.scheduleError).toBe('calendar_range');
    expect(unavailable.workItems.map(({ id }) => id).sort()).toEqual([first, second, third].sort());
    expect(unavailable.workItems.map(({ dates }) => dates)).toEqual([null, null, null]);
    expect(
      (
        await command(send, token, workPackageId, {
          kind: 'clearEstimate',
          workItemId: third,
          stepId: devId,
        })
      ).status,
    ).toBe(200);
    const recovered = await send(`/api/work-packages/${workPackageId}/work-items`, token);
    expect(recovered.status).toBe(200);
    const restored = (await recovered.json()) as typeof controlBody;
    expect(restored.scheduleError).toBeNull();
    expect(restored.workItems.map(({ id, dates }) => ({ id, dates }))).toEqual(
      controlBody.workItems.map(({ id, dates }) => ({ id, dates })),
    );
  });

  it('accepts an ordered estimate and rolls it into the parent', async () => {
    const { token, send, workPackageId, devId } = await setup();
    const parentId = await addWorkItem(send, token, workPackageId, {
      parentId: null,
      name: 'Strip',
    });
    const childId = await addWorkItem(send, token, workPackageId, { parentId, name: 'Sockets' });

    const res = await command(send, token, workPackageId, {
      kind: 'setEstimate',
      workItemId: childId,
      stepId: devId,
      days: { optimistic: 1, realistic: 2, pessimistic: 3 },
    });

    expect(res.status).toBe(200);
    const tree = await send(`/api/work-packages/${workPackageId}/work-items`, token);
    const body = (await tree.json()) as {
      workItems: { name: string; rolledUp: boolean; estimates: Record<string, unknown> }[];
    };
    const strip = body.workItems.find((w) => w.name === 'Strip');
    expect(strip?.rolledUp).toBe(true);
    expect(strip?.estimates[devId]).toEqual({
      optimistic: 1,
      realistic: 2,
      pessimistic: 3,
    } as never);
  });

  it('refuses an unauthenticated caller', async () => {
    const { send, workPackageId } = await setup();
    const res = await send(`/api/work-packages/${workPackageId}/work-items`, 'not-a-token');
    expect(res.status).toBe(401);
  });
});

describe('clearing an estimate', () => {
  /** A leaf under a parent, with the parent's id, so a roll-up is observable. */
  async function parentAndTwoLeaves() {
    const { token, send, workPackageId, devId, qaId } = await setup();
    const parentId = await addWorkItem(send, token, workPackageId, {
      parentId: null,
      name: 'Strip',
    });
    const sockets = await addWorkItem(send, token, workPackageId, { parentId, name: 'Sockets' });
    const boxes = await addWorkItem(send, token, workPackageId, { parentId, name: 'Back boxes' });
    const estimate = (workItemId: string, stepId: string, days: Record<string, number>) =>
      command(send, token, workPackageId, { kind: 'setEstimate', workItemId, stepId, days });
    const clear = (workItemId: string, stepId: string, as: string = token) =>
      command(send, as, workPackageId, { kind: 'clearEstimate', workItemId, stepId });
    return { token, send, workPackageId, parentId, sockets, boxes, devId, qaId, estimate, clear };
  }

  const estimatesOf = async (send: Send, token: string, workPackageId: string, name: string) => {
    const tree = await send(`/api/work-packages/${workPackageId}/work-items`, token);
    const body = (await tree.json()) as {
      workItems: { name: string; estimates: Record<string, unknown> }[];
    };
    return body.workItems.find((w) => w.name === name)?.estimates;
  };

  it('refuses an unauthenticated caller and leaves the estimate alone', async () => {
    // The same guard every command carries. Without the assertion on the tree
    // afterwards this would pass against a route that answered 401 *after*
    // having already cleared the row.
    const { token, send, workPackageId, sockets, devId, estimate, clear } =
      await parentAndTwoLeaves();
    await estimate(sockets, devId, { optimistic: 1, realistic: 2, pessimistic: 3 });

    const res = await clear(sockets, devId, 'not-a-token');

    expect(res.status).toBe(401);
    expect(await estimatesOf(send, token, workPackageId, 'Sockets')).toEqual({
      [devId]: { optimistic: 1, realistic: 2, pessimistic: 3 },
    });
  });

  it('takes the trio out of the tree, and clearing it again is still a success', async () => {
    const { token, send, workPackageId, sockets, devId, estimate, clear } =
      await parentAndTwoLeaves();
    await estimate(sockets, devId, { optimistic: 1, realistic: 2, pessimistic: 3 });

    const first = await clear(sockets, devId);
    // Idempotent on purpose: two browsers can empty the same three boxes, and
    // "it is already gone" is the state that was asked for, not a conflict.
    const again = await clear(sockets, devId);

    expect([first.status, again.status]).toEqual([200, 200]);
    expect(await estimatesOf(send, token, workPackageId, 'Sockets')).toEqual({});
  });

  it('leaves the other step on the same work item alone', async () => {
    const { token, send, workPackageId, sockets, devId, qaId, estimate, clear } =
      await parentAndTwoLeaves();
    for (const stepId of [devId, qaId]) {
      await estimate(sockets, stepId, { optimistic: 1, realistic: 2, pessimistic: 3 });
    }

    await clear(sockets, devId);

    expect(await estimatesOf(send, token, workPackageId, 'Sockets')).toEqual({
      [qaId]: { optimistic: 1, realistic: 2, pessimistic: 3 },
    });
  });

  it('drops the parent’s rolled-up figure to what is left below it', async () => {
    // Nothing is stored on the parent — it is summed on read — so this is the
    // test that says the sum actually re-read. Two leaves, not one: a parent
    // whose only estimate vanished would also satisfy "the figure changed".
    const { token, send, workPackageId, sockets, boxes, devId, estimate, clear } =
      await parentAndTwoLeaves();
    await estimate(sockets, devId, { optimistic: 1, realistic: 2, pessimistic: 3 });
    await estimate(boxes, devId, { optimistic: 10, realistic: 20, pessimistic: 30 });
    expect(await estimatesOf(send, token, workPackageId, 'Strip')).toEqual({
      [devId]: { optimistic: 11, realistic: 22, pessimistic: 33 },
    });

    await clear(sockets, devId);

    expect(await estimatesOf(send, token, workPackageId, 'Strip')).toEqual({
      [devId]: { optimistic: 10, realistic: 20, pessimistic: 30 },
    });
  });

  it('answers this route’s own 404 for a work item that is not there', async () => {
    // The body, not just the status. Elysia answers an *unmatched* route with a
    // 404 of its own, so a status-only assertion here passed with the whole
    // DELETE route deleted — watched, and it is the reason this reads the body:
    // `{ error: 'not_found', at, kind }` can only have come from the runner.
    const { devId, clear } = await parentAndTwoLeaves();
    const res = await clear(crypto.randomUUID(), devId);
    expect(res.status).toBe(404);
    expect(await res.json()).toEqual({ error: 'not_found', at: 0, kind: 'clearEstimate' });
  });
});

describe('duplicating a work item', () => {
  const namesOf = async (send: Send, token: string, workPackageId: string) => {
    const tree = await send(`/api/work-packages/${workPackageId}/work-items`, token);
    return ((await tree.json()) as { workItems: { id: string; name: string }[] }).workItems;
  };

  it('answers the id of the copy, and the next tree read holds it', async () => {
    const { token, send, workPackageId } = await setup();
    const strip = await addWorkItem(send, token, workPackageId, { parentId: null, name: 'Strip' });
    await addWorkItem(send, token, workPackageId, { parentId: strip, name: 'Sockets' });

    const res = await command(send, token, workPackageId, {
      kind: 'duplicateWorkItem',
      workItemId: strip,
    });

    expect(res.status).toBe(200);
    const id = await mintedId(res);
    const rows = await namesOf(send, token, workPackageId);
    expect(rows.find((w) => w.id === id)?.name).toBe('Strip (copy)');
    expect(rows).toHaveLength(4);
  });

  it('refuses an unauthenticated caller, and copies nothing', async () => {
    // The tree afterwards, not only the status: without it this would pass
    // against a route that answered 401 having already written the copy.
    const { token, send, workPackageId } = await setup();
    const strip = await addWorkItem(send, token, workPackageId, { parentId: null, name: 'Strip' });

    const res = await command(send, 'not-a-token', workPackageId, {
      kind: 'duplicateWorkItem',
      workItemId: strip,
    });

    expect(res.status).toBe(401);
    expect(await namesOf(send, token, workPackageId)).toHaveLength(1);
  });

  it('answers this route’s own 404 for a work item that is not there', async () => {
    // The body, not the status alone: Elysia answers an unmatched route with a
    // 404 of its own, so a status-only assertion passes with the route deleted.
    const { token, send, workPackageId } = await setup();

    const res = await command(send, token, workPackageId, {
      kind: 'duplicateWorkItem',
      workItemId: crypto.randomUUID(),
    });

    expect(res.status).toBe(404);
    expect(await res.json()).toEqual({ error: 'not_found', at: 0, kind: 'duplicateWorkItem' });
  });

  it('answers 403 to an account that may not edit a restricted work package', async () => {
    const { register, send } = buildHarness();
    const owner = await register('owner');
    const stranger = await register('stranger');
    const create = await send('/api/work-packages', owner, {
      method: 'POST',
      body: JSON.stringify({ projectId: PROJECT_ID, name: 'Restricted' }),
    });
    const { workPackage } = (await create.json()) as { workPackage: { id: string } };
    const strip = await addWorkItem(send, owner, workPackage.id, { parentId: null, name: 'Strip' });
    await send(`/api/work-packages/${workPackage.id}`, owner, {
      method: 'PATCH',
      body: JSON.stringify({ restricted: true }),
    });

    const res = await command(send, stranger, workPackage.id, {
      kind: 'duplicateWorkItem',
      workItemId: strip,
    });

    expect(res.status).toBe(403);
    expect(await res.json()).toEqual({ error: 'forbidden', at: 0, kind: 'duplicateWorkItem' });
    expect(await namesOf(send, owner, workPackage.id)).toHaveLength(1);
  });
});

describe('dependency commands', () => {
  const dependsOnOf = async (send: Send, token: string, workPackageId: string, id: string) => {
    const tree = await send(`/api/work-packages/${workPackageId}/work-items`, token);
    const body = (await tree.json()) as { workItems: { id: string; dependsOn: string[] }[] };
    return body.workItems.find((w) => w.id === id)?.dependsOn;
  };

  it('records a dependency and reports it with the tree', async () => {
    const { token, send, workPackageId } = await setup();
    const strip = await addWorkItem(send, token, workPackageId, { parentId: null, name: 'Strip' });
    const sand = await addWorkItem(send, token, workPackageId, { parentId: null, name: 'Sand' });

    const res = await command(send, token, workPackageId, {
      kind: 'addDependency',
      workItemId: sand,
      predecessorId: strip,
    });

    expect(res.status).toBe(200);
    expect(await dependsOnOf(send, token, workPackageId, sand)).toEqual([strip]);
  });

  it('answers 409 for a cycle and writes nothing', async () => {
    const { token, send, workPackageId } = await setup();
    const strip = await addWorkItem(send, token, workPackageId, { parentId: null, name: 'Strip' });
    const sand = await addWorkItem(send, token, workPackageId, { parentId: null, name: 'Sand' });
    await command(send, token, workPackageId, {
      kind: 'addDependency',
      workItemId: sand,
      predecessorId: strip,
    });

    const res = await command(send, token, workPackageId, {
      kind: 'addDependency',
      workItemId: strip,
      predecessorId: sand,
    });

    expect(res.status).toBe(409);
    expect(await res.json()).toEqual({ error: 'cycle', at: 0, kind: 'addDependency' });
    expect(await dependsOnOf(send, token, workPackageId, strip)).toEqual([]);
  });

  it('answers 409 for an edge onto an ancestor', async () => {
    const { token, send, workPackageId } = await setup();
    const parent = await addWorkItem(send, token, workPackageId, { parentId: null, name: 'Step' });
    const childId = await addWorkItem(send, token, workPackageId, {
      parentId: parent,
      name: 'Task',
    });

    const res = await command(send, token, workPackageId, {
      kind: 'addDependency',
      workItemId: childId,
      predecessorId: parent,
    });

    expect(res.status).toBe(409);
    expect(await res.json()).toEqual({ error: 'ancestor', at: 0, kind: 'addDependency' });
  });

  describe('a move that would break an existing dependency', () => {
    const parentsOf = async (send: Send, token: string, workPackageId: string) => {
      const tree = await send(`/api/work-packages/${workPackageId}/work-items`, token);
      const body = (await tree.json()) as { workItems: { id: string; parentId: string | null }[] };
      return body.workItems.map((w) => [w.id, w.parentId]);
    };

    it('answers 409 ancestor for a move under its own predecessor and moves nothing', async () => {
      // Sent straight to the command route, as no drag would: the refusal has
      // to be be-01's, because a client that skips its own preview reaches here.
      const { token, send, workPackageId } = await setup();
      const strip = await addWorkItem(send, token, workPackageId, {
        parentId: null,
        name: 'Strip',
      });
      const sand = await addWorkItem(send, token, workPackageId, { parentId: null, name: 'Sand' });
      await command(send, token, workPackageId, {
        kind: 'addDependency',
        workItemId: sand,
        predecessorId: strip,
      });
      const before = await parentsOf(send, token, workPackageId);

      const res = await command(send, token, workPackageId, {
        kind: 'moveWorkItem',
        workItemId: sand,
        parentId: strip,
        afterId: null,
      });

      expect(res.status).toBe(409);
      expect(await res.json()).toEqual({ error: 'ancestor', at: 0, kind: 'moveWorkItem' });
      expect(await parentsOf(send, token, workPackageId)).toEqual(before);
    });

    it('answers 409 cycle for a move whose expanded graph loops and moves nothing', async () => {
      // Rel waits for Sand, Sand for Strip, Strip for Paint. Under Rel, Paint
      // inherits Rel's wait for Sand, so Paint → Sand → Strip → Paint closes a
      // loop that no single edge closes on its own.
      const { token, send, workPackageId } = await setup();
      const release = await addWorkItem(send, token, workPackageId, {
        parentId: null,
        name: 'Rel',
      });
      await addWorkItem(send, token, workPackageId, { parentId: release, name: 'Ship' });
      const sand = await addWorkItem(send, token, workPackageId, { parentId: null, name: 'Sand' });
      const strip = await addWorkItem(send, token, workPackageId, {
        parentId: null,
        name: 'Strip',
      });
      const paint = await addWorkItem(send, token, workPackageId, {
        parentId: null,
        name: 'Paint',
      });
      for (const [workItemId, predecessorId] of [
        [release, sand],
        [sand, strip],
        [strip, paint],
      ]) {
        const added = await command(send, token, workPackageId, {
          kind: 'addDependency',
          workItemId,
          predecessorId,
        });
        expect(added.status).toBe(200);
      }
      const before = await parentsOf(send, token, workPackageId);

      const res = await command(send, token, workPackageId, {
        kind: 'moveWorkItem',
        workItemId: paint,
        parentId: release,
        afterId: null,
      });

      expect(res.status).toBe(409);
      expect(await res.json()).toEqual({ error: 'cycle', at: 0, kind: 'moveWorkItem' });
      expect(await parentsOf(send, token, workPackageId)).toEqual(before);
    });

    it('still moves a row whose dependencies stay valid', async () => {
      const { token, send, workPackageId } = await setup();
      const strip = await addWorkItem(send, token, workPackageId, {
        parentId: null,
        name: 'Strip',
      });
      const sand = await addWorkItem(send, token, workPackageId, { parentId: null, name: 'Sand' });
      const paint = await addWorkItem(send, token, workPackageId, {
        parentId: null,
        name: 'Paint',
      });
      await command(send, token, workPackageId, {
        kind: 'addDependency',
        workItemId: sand,
        predecessorId: strip,
      });

      const res = await command(send, token, workPackageId, {
        kind: 'moveWorkItem',
        workItemId: sand,
        parentId: paint,
        afterId: null,
      });

      expect(res.status).toBe(200);
    });
  });

  it('answers 400 when no predecessor is named', async () => {
    // Missing targets reach runner semantics; misspelled fields are now a
    // structural invalid_body refusal at the shared request boundary.
    const { token, send, workPackageId } = await setup();
    const strip = await addWorkItem(send, token, workPackageId, { parentId: null, name: 'Strip' });

    const res = await command(send, token, workPackageId, {
      kind: 'addDependency',
      workItemId: strip,
    });

    expect(res.status).toBe(400);
    expect(await res.json()).toEqual({ error: 'missing_id', at: 0, kind: 'addDependency' });
  });

  it('removes a dependency', async () => {
    const { token, send, workPackageId } = await setup();
    const strip = await addWorkItem(send, token, workPackageId, { parentId: null, name: 'Strip' });
    const sand = await addWorkItem(send, token, workPackageId, { parentId: null, name: 'Sand' });
    await command(send, token, workPackageId, {
      kind: 'addDependency',
      workItemId: sand,
      predecessorId: strip,
    });

    const res = await command(send, token, workPackageId, {
      kind: 'removeDependency',
      workItemId: sand,
      predecessorId: strip,
    });

    expect(res.status).toBe(200);
    expect(await dependsOnOf(send, token, workPackageId, sand)).toEqual([]);
  });

  it('reports a schedule with the tree', async () => {
    const { token, send, workPackageId } = await setup();
    const strip = await addWorkItem(send, token, workPackageId, { parentId: null, name: 'Strip' });

    const tree = await send(`/api/work-packages/${workPackageId}/work-items`, token);
    const body = (await tree.json()) as {
      workItems: { id: string; schedule: { earliestStart: number; estimated: boolean } }[];
    };

    expect(body.workItems.find((w) => w.id === strip)?.schedule).toMatchObject({
      earliestStart: 0,
      estimated: false,
    });
  });
});

describe('recording the days a step actually spent', () => {
  const actualsOf = async (send: Send, token: string, workPackageId: string, name: string) => {
    const tree = await send(`/api/work-packages/${workPackageId}/work-items`, token);
    const body = (await tree.json()) as {
      workItems: { name: string; actuals: Record<string, number> }[];
    };
    return body.workItems.find((w) => w.name === name)?.actuals;
  };

  it('records the days and carries them on the tree, rolled into the parent', async () => {
    const { token, send, workPackageId, devId } = await setup();
    const strip = await addWorkItem(send, token, workPackageId, { parentId: null, name: 'Strip' });
    const sockets = await addWorkItem(send, token, workPackageId, {
      parentId: strip,
      name: 'Sockets',
    });

    const res = await command(send, token, workPackageId, {
      kind: 'setActual',
      workItemId: sockets,
      stepId: devId,
      days: 8,
    });

    expect(res.status).toBe(200);
    expect(((await res.json()) as { results: unknown[] }).results).toEqual([{ index: 0 }]);
    expect(await actualsOf(send, token, workPackageId, 'Sockets')).toEqual({ [devId]: 8 });
    // Summed on the parent, never stored there.
    expect(await actualsOf(send, token, workPackageId, 'Strip')).toEqual({ [devId]: 8 });
  });

  it('refuses a body that is not a finite number of days, and one below zero', async () => {
    // `days: 0` is deliberately **not** here: recording zero is a person saying
    // the work took no days, and the command accepts it. Absence is
    // `clearActual`.
    const { token, send, workPackageId, devId } = await setup();
    const strip = await addWorkItem(send, token, workPackageId, { parentId: null, name: 'Strip' });

    for (const given of [{}, { days: '8' }, { days: -1 }, { days: null }]) {
      const label = JSON.stringify(given);
      const res = await command(send, token, workPackageId, {
        kind: 'setActual',
        workItemId: strip,
        stepId: devId,
        ...given,
      });
      expect([label, res.status]).toEqual([label, 400]);
      expect(await res.json()).toEqual({ error: 'invalid_actual', at: 0, kind: 'setActual' });
    }

    const zero = await command(send, token, workPackageId, {
      kind: 'setActual',
      workItemId: strip,
      stepId: devId,
      days: 0,
    });
    expect(zero.status).toBe(200);
    expect(await actualsOf(send, token, workPackageId, 'Strip')).toEqual({ [devId]: 0 });
  });

  it('refuses a row that has children with 409, and a step that is not there with 404', async () => {
    const { token, send, workPackageId, devId } = await setup();
    const strip = await addWorkItem(send, token, workPackageId, { parentId: null, name: 'Strip' });
    const sockets = await addWorkItem(send, token, workPackageId, {
      parentId: strip,
      name: 'Sockets',
    });

    const rolled = await command(send, token, workPackageId, {
      kind: 'setActual',
      workItemId: strip,
      stepId: devId,
      days: 4,
    });
    // On the **leaf**: the parent would answer `rolled_up` first, which is the
    // order `setEstimate` guards in, and a case that read 409 twice would say
    // nothing about the step check at all.
    const unknown = await command(send, token, workPackageId, {
      kind: 'setActual',
      workItemId: sockets,
      stepId: crypto.randomUUID(),
      days: 4,
    });

    expect([rolled.status, unknown.status]).toEqual([409, 404]);
    expect(await rolled.json()).toEqual({ error: 'rolled_up', at: 0, kind: 'setActual' });
    expect(await unknown.json()).toEqual({ error: 'unknown_step', at: 0, kind: 'setActual' });
  });

  it('refuses an unauthenticated caller on both verbs, and leaves the figure alone', async () => {
    // Without the read afterwards this passes against a route that answers 401
    // *after* having already written or cleared the row.
    const { token, send, workPackageId, devId } = await setup();
    const strip = await addWorkItem(send, token, workPackageId, { parentId: null, name: 'Strip' });
    await command(send, token, workPackageId, {
      kind: 'setActual',
      workItemId: strip,
      stepId: devId,
      days: 8,
    });

    const written = await command(send, 'not-a-token', workPackageId, {
      kind: 'setActual',
      workItemId: strip,
      stepId: devId,
      days: 99,
    });
    const cleared = await command(send, 'not-a-token', workPackageId, {
      kind: 'clearActual',
      workItemId: strip,
      stepId: devId,
    });

    expect([written.status, cleared.status]).toEqual([401, 401]);
    expect(await actualsOf(send, token, workPackageId, 'Strip')).toEqual({ [devId]: 8 });
  });

  it('clears back to absence, and clearing again is still a success', async () => {
    const { token, send, workPackageId, devId, qaId } = await setup();
    const strip = await addWorkItem(send, token, workPackageId, { parentId: null, name: 'Strip' });
    for (const stepId of [devId, qaId]) {
      await command(send, token, workPackageId, {
        kind: 'setActual',
        workItemId: strip,
        stepId,
        days: 5,
      });
    }

    const first = await command(send, token, workPackageId, {
      kind: 'clearActual',
      workItemId: strip,
      stepId: devId,
    });
    const again = await command(send, token, workPackageId, {
      kind: 'clearActual',
      workItemId: strip,
      stepId: devId,
    });

    expect([first.status, again.status]).toEqual([200, 200]);
    expect(((await first.json()) as { results: unknown[] }).results).toEqual([{ index: 0 }]);
    // The other step is untouched, and the cleared one is **absent** rather
    // than zero.
    expect(await actualsOf(send, token, workPackageId, 'Strip')).toEqual({ [qaId]: 5 });
  });

  it('answers this route’s own 404 for a work item that is not there', async () => {
    // The body, not just the status: Elysia answers an unmatched route with a
    // 404 of its own, so a status-only assertion passes with the route deleted.
    const { token, send, workPackageId, devId } = await setup();
    const res = await command(send, token, workPackageId, {
      kind: 'clearActual',
      workItemId: crypto.randomUUID(),
      stepId: devId,
    });

    expect(res.status).toBe(404);
    expect(await res.json()).toEqual({ error: 'not_found', at: 0, kind: 'clearActual' });
  });
});

describe('recording what a step’s work cost in tokens and hours', () => {
  /**
   * Read off the store, not off the tree: the payload carries these figures in
   * section 5 and does not yet. Without the `recordedAt` — the moment is the
   * clock's, and asserting it here would be asserting about `Date.now()`.
   */
  const stored = (rows: { workItemId: string; stepId: string; metric: string; value: number }[]) =>
    rows.map(({ workItemId, stepId, metric, value }) => ({ workItemId, stepId, metric, value }));

  it('records a figure in each unit against one pair, and clears one without touching the others', async () => {
    const { token, send, measures, workPackageId, devId } = await setup();
    const strip = await addWorkItem(send, token, workPackageId, { parentId: null, name: 'Strip' });

    for (const [metric, value] of [
      ['token_estimate', 400_000],
      ['token_actual', 512_345],
      ['hours_actual', 6],
    ] as const) {
      const res = await command(send, token, workPackageId, {
        kind: 'setMeasure',
        workItemId: strip,
        stepId: devId,
        metric,
        value,
      });
      expect([metric, res.status]).toEqual([metric, 200]);
      expect(((await res.json()) as { results: unknown[] }).results).toEqual([{ index: 0 }]);
    }

    // Three rows on one pair, each in its own unit — the whole point of the
    // metric on the command reaching the write, rather than one row overwritten
    // three times.
    expect(stored(await measures.listByWorkPackage(workPackageId))).toEqual([
      { workItemId: strip, stepId: devId, metric: 'hours_actual', value: 6 },
      { workItemId: strip, stepId: devId, metric: 'token_actual', value: 512_345 },
      { workItemId: strip, stepId: devId, metric: 'token_estimate', value: 400_000 },
    ]);

    const cleared = await command(send, token, workPackageId, {
      kind: 'clearMeasure',
      workItemId: strip,
      stepId: devId,
      metric: 'token_actual',
    });

    expect(cleared.status).toBe(200);
    expect(((await cleared.json()) as { results: unknown[] }).results).toEqual([{ index: 0 }]);
    expect(stored(await measures.listByWorkPackage(workPackageId))).toEqual([
      { workItemId: strip, stepId: devId, metric: 'hours_actual', value: 6 },
      { workItemId: strip, stepId: devId, metric: 'token_estimate', value: 400_000 },
    ]);
  });

  it('refuses a body that is not a finite figure, and one below zero', async () => {
    // `value: 0` is deliberately not in the list: recording zero says the work
    // cost nothing in this unit, and the command accepts it. Absence is
    // `clearMeasure`.
    const { token, send, measures, workPackageId, devId } = await setup();
    const strip = await addWorkItem(send, token, workPackageId, { parentId: null, name: 'Strip' });

    for (const given of [{}, { value: '400000' }, { value: -1 }, { value: null }, { tokens: 5 }]) {
      const label = JSON.stringify(given);
      const res = await command(send, token, workPackageId, {
        kind: 'setMeasure',
        workItemId: strip,
        stepId: devId,
        metric: 'token_actual',
        ...given,
      });
      expect([label, res.status]).toEqual([label, 400]);
      expect(await res.json()).toEqual({ error: 'invalid_measure', at: 0, kind: 'setMeasure' });
    }
    expect(await measures.listByWorkPackage(workPackageId)).toEqual([]);

    const zero = await command(send, token, workPackageId, {
      kind: 'setMeasure',
      workItemId: strip,
      stepId: devId,
      metric: 'token_actual',
      value: 0,
    });
    expect(zero.status).toBe(200);
    expect(stored(await measures.listByWorkPackage(workPackageId))).toEqual([
      { workItemId: strip, stepId: devId, metric: 'token_actual', value: 0 },
    ]);
  });

  // Proof: with the `derived_measure`/`scale_mismatch` arm removed from
  // work-item.routes.ts, this case answered 500; watched 2026-10-23.
  // Proof: with the scheduling test removed from decideMeasureFact, this case
  // answered 500 for `time` (the store threw on a key no organization
  // defines) instead of 409; watched 2026-10-23.
  it('answers 409 for a derived measure, the scheduling measure and a fraction of an integer one, storing nothing', async () => {
    const { token, send, measures, workPackageId, devId } = await setup();
    const strip = await addWorkItem(send, token, workPackageId, { parentId: null, name: 'Strip' });

    const derived = await command(send, token, workPackageId, {
      kind: 'setMeasure',
      workItemId: strip,
      stepId: devId,
      metric: 'agent_minutes',
      value: 30,
    });
    const fraction = await command(send, token, workPackageId, {
      kind: 'setMeasure',
      workItemId: strip,
      stepId: devId,
      metric: 'tokens',
      value: 1.5,
    });

    const scheduling = await command(send, token, workPackageId, {
      kind: 'setMeasure',
      workItemId: strip,
      stepId: devId,
      metric: 'time',
      value: 2,
    });

    expect([derived.status, fraction.status, scheduling.status]).toEqual([409, 409, 409]);
    expect(await scheduling.json()).toEqual({
      error: 'scheduling_measure_fact',
      at: 0,
      kind: 'setMeasure',
    });
    expect(await derived.json()).toEqual({ error: 'derived_measure', at: 0, kind: 'setMeasure' });
    expect(await fraction.json()).toEqual({ error: 'scale_mismatch', at: 0, kind: 'setMeasure' });
    expect(await measures.listByWorkPackage(workPackageId)).toEqual([]);
  });

  // Proof: with the `scheduling_measure_estimate`/`three_point_forbidden`
  // arm removed from work-item.routes.ts, this case answered 500 for both;
  // watched 2026-10-23.
  it('answers 409 for a trio in time or hours and 400 for an unordered one, and reads a stored trio back with its expected measure', async () => {
    const { token, send, workPackageId, devId } = await setup();
    const strip = await addWorkItem(send, token, workPackageId, { parentId: null, name: 'Strip' });
    const trio = (measure: string, estimate: Record<string, number>) =>
      command(send, token, workPackageId, {
        kind: 'setMeasureEstimate',
        workItemId: strip,
        stepId: devId,
        measure,
        estimate,
      });
    const TRIO = { optimistic: 100, realistic: 200, pessimistic: 600 };

    const scheduling = await trio('time', TRIO);
    const twoPoint = await trio('hours', TRIO);
    const unordered = await trio('tokens', { optimistic: 5, realistic: 2, pessimistic: 9 });
    expect([scheduling.status, twoPoint.status, unordered.status]).toEqual([409, 409, 400]);
    expect(await scheduling.json()).toEqual({
      error: 'scheduling_measure_estimate',
      at: 0,
      kind: 'setMeasureEstimate',
    });
    expect(await twoPoint.json()).toEqual({
      error: 'three_point_forbidden',
      at: 0,
      kind: 'setMeasureEstimate',
    });
    expect(await unordered.json()).toEqual({
      error: 'invalid_estimate',
      at: 0,
      kind: 'setMeasureEstimate',
    });

    expect((await trio('tokens', TRIO)).status).toBe(200);
    const read = (await (
      await send(`/api/work-packages/${workPackageId}/work-items`, token)
    ).json()) as {
      workItems: { id: string; measureEstimates?: unknown }[];
    };
    expect(read.workItems.find((row) => row.id === strip)?.measureEstimates).toEqual({
      tokens: { [devId]: { ...TRIO, singlePoint: false, expected: 250 } },
    });
  });

  // Proof: with the `scheduling_measure_budget`/`rate_card_forbidden` arms
  // removed from work-item-shapes.ts, this case answered 500 for both;
  // watched 2026-10-23.
  it('answers 409 for a budget in time and a rate card on tokens, 400 for a negative cap, and reads a budget back', async () => {
    const { token, send, workPackageId, devId } = await setup();
    const parent = await addWorkItem(send, token, workPackageId, {
      parentId: null,
      name: 'Parent',
    });
    const run = (body: Record<string, unknown>) => command(send, token, workPackageId, body);
    const budget = (measure: string, cap: number) =>
      run({ kind: 'setBudget', workItemId: parent, measure, cap, policy: 'strict' });

    const scheduling = await budget('time', 5);
    const forbidden = await run({
      kind: 'setMeasure',
      workItemId: parent,
      stepId: devId,
      metric: 'tokens',
      value: 10,
      rateCardDigest: 'card-a',
    });
    const negative = await budget('tokens', -1);
    expect([scheduling.status, forbidden.status, negative.status]).toEqual([409, 409, 400]);
    expect(await scheduling.json()).toEqual({
      error: 'scheduling_measure_budget',
      at: 0,
      kind: 'setBudget',
    });
    expect(await forbidden.json()).toEqual({
      error: 'rate_card_forbidden',
      at: 0,
      kind: 'setMeasure',
    });
    expect(await negative.json()).toEqual({ error: 'invalid_budget', at: 0, kind: 'setBudget' });

    expect((await budget('tokens', 1000)).status).toBe(200);
    const read = (await (
      await send(`/api/work-packages/${workPackageId}/work-items`, token)
    ).json()) as {
      workItems: { id: string; budgets?: unknown }[];
    };
    expect(read.workItems.find((row) => row.id === parent)?.budgets).toEqual({
      tokens: { cap: 1000, policy: 'strict', source: 'stated', remaining: 1000, exceeded: false },
    });
  });

  it('answers 404 for a unit it does not keep, on both verbs, and stores nothing', async () => {
    // The refusal this command pair has and the actuals' does not. 404 rather
    // than 400 — the step names a unit, and this release keeps no such unit;
    // `statusForBatch` maps every `unknown_*` but `unknown_ref` there, beside
    // `unknown_step`. The clear half matters on its own: a clear of a metric
    // that does not exist is not the idempotent clear of a row that is not
    // there.
    const { token, send, measures, workPackageId, devId } = await setup();
    const strip = await addWorkItem(send, token, workPackageId, { parentId: null, name: 'Strip' });

    const written = await command(send, token, workPackageId, {
      kind: 'setMeasure',
      workItemId: strip,
      stepId: devId,
      metric: 'tokens_estimate',
      value: 12_000,
    });
    const cleared = await command(send, token, workPackageId, {
      kind: 'clearMeasure',
      workItemId: strip,
      stepId: devId,
      metric: 'story_points',
    });

    expect([written.status, cleared.status]).toEqual([404, 404]);
    expect(await written.json()).toEqual({ error: 'unknown_measure', at: 0, kind: 'setMeasure' });
    expect(await cleared.json()).toEqual({ error: 'unknown_measure', at: 0, kind: 'clearMeasure' });
    expect(await measures.listByWorkPackage(workPackageId)).toEqual([]);
  });

  it('refuses a row that has children with 409, and a step that is not there with 404', async () => {
    const { token, send, workPackageId, devId } = await setup();
    const strip = await addWorkItem(send, token, workPackageId, { parentId: null, name: 'Strip' });
    const sockets = await addWorkItem(send, token, workPackageId, {
      parentId: strip,
      name: 'Sockets',
    });

    const rolled = await command(send, token, workPackageId, {
      kind: 'setMeasure',
      workItemId: strip,
      stepId: devId,
      metric: 'token_actual',
      value: 900,
    });
    // On the leaf, for the actuals' reason: the parent answers `rolled_up`
    // first, so a case that read 409 twice would say nothing about the step.
    const unknown = await command(send, token, workPackageId, {
      kind: 'setMeasure',
      workItemId: sockets,
      stepId: crypto.randomUUID(),
      metric: 'token_actual',
      value: 900,
    });

    expect([rolled.status, unknown.status]).toEqual([409, 404]);
    expect(await rolled.json()).toEqual({ error: 'rolled_up', at: 0, kind: 'setMeasure' });
    expect(await unknown.json()).toEqual({ error: 'unknown_step', at: 0, kind: 'setMeasure' });
  });

  it('refuses an unauthenticated caller on both verbs, and leaves the figure alone', async () => {
    // Without the read afterwards this passes against a route that answers 401
    // *after* having written or cleared the row.
    const { token, send, measures, workPackageId, devId } = await setup();
    const strip = await addWorkItem(send, token, workPackageId, { parentId: null, name: 'Strip' });
    await command(send, token, workPackageId, {
      kind: 'setMeasure',
      workItemId: strip,
      stepId: devId,
      metric: 'token_actual',
      value: 512_345,
    });

    const written = await command(send, 'not-a-token', workPackageId, {
      kind: 'setMeasure',
      workItemId: strip,
      stepId: devId,
      metric: 'token_actual',
      value: 1,
    });
    const cleared = await command(send, 'not-a-token', workPackageId, {
      kind: 'clearMeasure',
      workItemId: strip,
      stepId: devId,
      metric: 'token_actual',
    });

    expect([written.status, cleared.status]).toEqual([401, 401]);
    expect(stored(await measures.listByWorkPackage(workPackageId))).toEqual([
      { workItemId: strip, stepId: devId, metric: 'token_actual', value: 512_345 },
    ]);
  });

  it('answers this route’s own 404 for a work item that is not there', async () => {
    // The body, not just the status: Elysia answers an unmatched route with a
    // 404 of its own, so a status-only assertion passes with the route deleted.
    const { token, send, workPackageId, devId } = await setup();
    const res = await command(send, token, workPackageId, {
      kind: 'clearMeasure',
      workItemId: crypto.randomUUID(),
      stepId: devId,
      metric: 'token_actual',
    });

    expect(res.status).toBe(404);
    expect(await res.json()).toEqual({ error: 'not_found', at: 0, kind: 'clearMeasure' });
  });
});

describe('saying where a step’s work has got to', () => {
  const rowOf = async (send: Send, token: string, workPackageId: string, name: string) => {
    const tree = await send(`/api/work-packages/${workPackageId}/work-items`, token);
    const body = (await tree.json()) as {
      workItems: { name: string; progress: Record<string, string>; state: string }[];
    };
    return body.workItems.find((w) => w.name === name);
  };

  it('states the step and carries it on the tree, folded into the parent', async () => {
    const { token, send, workPackageId, devId } = await setup();
    const strip = await addWorkItem(send, token, workPackageId, { parentId: null, name: 'Strip' });
    const sockets = await addWorkItem(send, token, workPackageId, {
      parentId: strip,
      name: 'Sockets',
    });

    const res = await command(send, token, workPackageId, {
      kind: 'setProgress',
      workItemId: sockets,
      stepId: devId,
      state: 'done',
    });

    expect(res.status).toBe(200);
    expect(((await res.json()) as { results: unknown[] }).results).toEqual([{ index: 0 }]);
    expect(await rowOf(send, token, workPackageId, 'Sockets')).toMatchObject({
      progress: { [devId]: 'done' },
      status: 'done',
    });
    // Folded on the parent, never stored there.
    expect(await rowOf(send, token, workPackageId, 'Strip')).toMatchObject({
      progress: { [devId]: 'done' },
      status: 'done',
    });
  });

  it('refuses a state outside the two a step may be put in, not_started included', async () => {
    // `not_started` is refused with the nonsense, and that is the point: the way
    // to say it is `clearProgress`, because the absence of a row is how it is
    // spelled everywhere else in this tool.
    //
    // Proof: `isStepState` replaced by a `typeof state === 'string'` check in
    // `parseProgress`, and this fails with 200 for `{"state":"not_started"}` —
    // a value written into a column whose `CHECK` would then refuse it, turning
    // a 400 into a 500; watched 2026-08-18.
    const { token, send, workPackageId, devId } = await setup();
    const strip = await addWorkItem(send, token, workPackageId, { parentId: null, name: 'Strip' });

    for (const given of [
      {},
      { state: 'not_started' },
      { state: 'blocked' },
      { state: true },
      { state: null },
    ]) {
      const label = JSON.stringify(given);
      const res = await command(send, token, workPackageId, {
        kind: 'setProgress',
        workItemId: strip,
        stepId: devId,
        ...given,
      });
      expect([label, res.status]).toEqual([label, 400]);
      expect(await res.json()).toEqual({ error: 'invalid_progress', at: 0, kind: 'setProgress' });
    }

    expect(await rowOf(send, token, workPackageId, 'Strip')).toMatchObject({
      progress: {},
      status: 'unknown',
    });
  });

  it('refuses a row that has children with 409, and a step that is not there with 404', async () => {
    const { token, send, workPackageId, devId } = await setup();
    const strip = await addWorkItem(send, token, workPackageId, { parentId: null, name: 'Strip' });
    const sockets = await addWorkItem(send, token, workPackageId, {
      parentId: strip,
      name: 'Sockets',
    });

    const rolled = await command(send, token, workPackageId, {
      kind: 'setProgress',
      workItemId: strip,
      stepId: devId,
      state: 'done',
    });
    // On the **leaf**, for the actuals' reason: the parent answers `rolled_up`
    // first, and a case that read 409 twice would say nothing about the step
    // check at all.
    const unknown = await command(send, token, workPackageId, {
      kind: 'setProgress',
      workItemId: sockets,
      stepId: crypto.randomUUID(),
      state: 'done',
    });

    expect([rolled.status, unknown.status]).toEqual([409, 404]);
    expect(await rolled.json()).toEqual({ error: 'rolled_up', at: 0, kind: 'setProgress' });
    expect(await unknown.json()).toEqual({ error: 'unknown_step', at: 0, kind: 'setProgress' });
  });

  it('refuses an unauthenticated caller on both verbs, and leaves the statement alone', async () => {
    // Without the read afterwards this passes against a route that answers 401
    // *after* having already written or cleared the row.
    const { token, send, workPackageId, devId } = await setup();
    const strip = await addWorkItem(send, token, workPackageId, { parentId: null, name: 'Strip' });
    await command(send, token, workPackageId, {
      kind: 'setProgress',
      workItemId: strip,
      stepId: devId,
      state: 'done',
    });

    const written = await command(send, 'not-a-token', workPackageId, {
      kind: 'setProgress',
      workItemId: strip,
      stepId: devId,
      state: 'in_progress',
    });
    const cleared = await command(send, 'not-a-token', workPackageId, {
      kind: 'clearProgress',
      workItemId: strip,
      stepId: devId,
    });

    expect([written.status, cleared.status]).toEqual([401, 401]);
    expect(await rowOf(send, token, workPackageId, 'Strip')).toMatchObject({
      progress: { [devId]: 'done' },
    });
  });

  it('clears back to absence, and clearing again is still a success', async () => {
    const { token, send, workPackageId, devId, qaId } = await setup();
    const strip = await addWorkItem(send, token, workPackageId, { parentId: null, name: 'Strip' });
    for (const stepId of [devId, qaId]) {
      await command(send, token, workPackageId, {
        kind: 'setProgress',
        workItemId: strip,
        stepId,
        state: 'done',
      });
    }

    const first = await command(send, token, workPackageId, {
      kind: 'clearProgress',
      workItemId: strip,
      stepId: devId,
    });
    const again = await command(send, token, workPackageId, {
      kind: 'clearProgress',
      workItemId: strip,
      stepId: devId,
    });

    expect([first.status, again.status]).toEqual([200, 200]);
    expect(((await first.json()) as { results: unknown[] }).results).toEqual([{ index: 0 }]);
    // The other step is untouched and the cleared one is **absent** rather than
    // `unknown`.
    //
    // The row still reads `done`, and that is the rule rather than a leak: Dev
    // has no estimate and no recorded day on this row, so retracting the only
    // thing anybody ever said about it leaves Dev with no work here at all — and
    // `done` is unanimous across the steps that *have* work. A Dev estimate on
    // the row makes the same clear read `in_progress`, which is the case in
    // `service/progress.test.ts`.
    expect(await rowOf(send, token, workPackageId, 'Strip')).toMatchObject({
      progress: { [qaId]: 'done' },
      status: 'done',
    });
  });

  it('answers this route’s own 404 for a work item that is not there', async () => {
    // The body, not just the status: Elysia answers an unmatched route with a
    // 404 of its own, so a status-only assertion passes with the route deleted.
    const { token, send, workPackageId, devId } = await setup();
    const res = await command(send, token, workPackageId, {
      kind: 'clearProgress',
      workItemId: crypto.randomUUID(),
      stepId: devId,
    });

    expect(res.status).toBe(404);
    expect(await res.json()).toEqual({ error: 'not_found', at: 0, kind: 'clearProgress' });
  });
});

/**
 * What a JSON **array** body reaches on this route module, measured rather than
 * argued.
 *
 * `asRecord` is spelled `typeof body !== 'object' || body === null`, and
 * `typeof [] === 'object'`, so it admits an array where the `t.Object(...)`
 * schema it replaced refused one. That exact spelling is what let a JSON `[]`
 * write a saved plan earlier on this branch, and the terminal Gemini review
 * flagged this copy of it as a **possible live hole** rather than a comment.
 * The peer review read the same code and concluded no write path is unlocked.
 *
 * Two reviews disagreeing about whether a hole exists is what a test is for.
 * These are the four ways an array can reach `asRecord` from the wire — the
 * whole body of each batch route, a command entry inside a batch, and a
 * command's nested `patch` — and every one of them is refused. `undo` and
 * `redo` read no body at all.
 *
 * The third case was **red** when it was written — 200, not 400 — so `asRecord`
 * now uses `isFieldBag`, the predicate the rest of this branch already uses.
 * These assert a refusal rather than the code that produces it, so a later
 * narrowing keeps them green; a future field that reads `raw[...]` without a
 * required check is what puts the third one back in the red.
 */
describe('a JSON array body on the work-item routes', () => {
  it('is refused as the whole batch, at both command routes', async () => {
    const { token, send, workPackageId } = await setup();

    const plan = await send(`/api/work-packages/${workPackageId}/commands`, token, {
      method: 'POST',
      body: JSON.stringify([]),
    });
    const directory = await send('/api/directory/commands', token, {
      method: 'POST',
      body: JSON.stringify([]),
    });

    // 400 and `expected_object`, not `commands_must_be_a_list`: `asRecord`
    // refuses the array itself, one check earlier than the missing `commands`.
    // The body matters — a status-only assertion here would pass against the
    // route answering its framework's 400 instead.
    expect(plan.status).toBe(400);
    expect(await plan.json()).toEqual({ error: 'expected_object' });
    expect(directory.status).toBe(400);
    expect(await directory.json()).toEqual({ error: 'expected_object' });
  });

  it('is refused as one command inside a batch', async () => {
    const { token, send, workPackageId } = await setup();

    const res = await send(`/api/work-packages/${workPackageId}/commands`, token, {
      method: 'POST',
      body: JSON.stringify({ commands: [[]] }),
    });

    // `at` names which command, which is the whole reason a batch refusal
    // carries it: an array entry has no `kind`, so it is refused before any
    // write is attempted.
    expect(res.status).toBe(400);
    expect(await res.json()).toMatchObject({ at: 0 });
  });

  it('is refused as a command’s nested patch, before any write is attempted', async () => {
    const { token, send, workPackageId } = await setup();
    const created = await command(send, token, workPackageId, {
      kind: 'createWorkItem',
      name: 'Array patch probe',
    });
    const workItemId = await mintedId(created);

    const res = await send(`/api/work-packages/${workPackageId}/commands`, token, {
      method: 'POST',
      body: JSON.stringify({ commands: [{ kind: 'patchWorkItem', workItemId, patch: [] }] }),
    });

    // **This is the case that measured the hole.** Before `asRecord` was
    // narrowed it answered **200**: every field read `undefined` off `[]`,
    // `present()` dropped all of them, and an empty patch reached the service
    // as a no-op write and was journalled. Both terminal reviews saw this code
    // and disagreed about it; the run that turned the disagreement into a
    // request got 200 back.
    expect(res.status).toBe(400);
    expect(await res.json()).toMatchObject({ error: 'expected_object', at: 0 });
    // Nothing was written, structurally rather than by a second read: the
    // route is `commands.run(id, user, parseBatch(body))`, so a refusal
    // `parseBatch` throws happens before the service is called at all.
  });
});

describe('setting a row’s status as one act', () => {
  interface Row {
    name: string;
    progress: Record<string, string>;
    status: string;
    factStart: string | null;
    factEnd: string | null;
  }
  const rowOf = async (send: Send, token: string, workPackageId: string, name: string) => {
    const tree = await send(`/api/work-packages/${workPackageId}/work-items`, token);
    const body = (await tree.json()) as { workItems: Row[] };
    return body.workItems.find((w) => w.name === name);
  };

  it('marks a row done: every step, the status, and the fact end, in one command', async () => {
    const { token, send, workPackageId, devId, qaId } = await setup();
    const strip = await addWorkItem(send, token, workPackageId, { parentId: null, name: 'Strip' });

    const res = await command(send, token, workPackageId, {
      kind: 'setStatus',
      workItemId: strip,
      status: 'done',
      on: '2026-09-12',
    });

    expect(res.status).toBe(200);
    expect(((await res.json()) as { results: unknown[] }).results).toEqual([{ index: 0 }]);
    expect(await rowOf(send, token, workPackageId, 'Strip')).toMatchObject({
      progress: { [devId]: 'done', [qaId]: 'done' },
      status: 'done',
      factStart: null,
      factEnd: '2026-09-12',
    });
  });

  it('round-trips every writable leaf status through the commands and tree routes', async () => {
    const { token, send, workPackageId, devId, qaId } = await setup();
    const id = await addWorkItem(send, token, workPackageId, { parentId: null, name: 'Strip' });
    const on = '2026-10-01';

    const transitions = [
      ['draft', { readiness: 'draft', progress: {} }],
      ['ready', { readiness: 'ready', progress: {} }],
      ['on_hold', { hold: 'on_hold', readiness: 'ready' }],
      ['blocked', { hold: 'blocked', readiness: 'ready' }],
      ['in_progress', { progress: { [devId]: 'in_progress' }, factStart: on, hold: null }],
      ['done', { progress: { [devId]: 'done', [qaId]: 'done' }, factEnd: on }],
      ['unknown', { progress: {}, readiness: null, hold: null, factStart: null, factEnd: null }],
      ['in_progress', { progress: { [devId]: 'in_progress' }, factStart: on }],
      ['unknown', { progress: {}, factStart: on, factEnd: null }],
    ] as const;
    for (const [status, facts] of transitions) {
      const posted = await command(send, token, workPackageId, {
        kind: 'setStatus',
        workItemId: id,
        status,
        on,
      });
      expect(posted.status).toBe(200);
      expect(await posted.json()).toMatchObject({ results: [{ index: 0 }] });
      const row = await rowOf(send, token, workPackageId, 'Strip');
      expect(row).toMatchObject({ status, ...facts });
      if ('progress' in facts) expect(row?.progress).toEqual(facts.progress);
    }
  });

  it('refuses a status nobody may set, blocked_by_proxy and not_started included', async () => {
    // The shape guards the keys and this guards the value (`AGENTS.md`): a
    // mistyped value reaches the parser, and `parseStatus` is what answers it.
    //
    // Proof: `parseStatus` replaced by a cast, and `blocked_by_proxy` was
    // answered `invalid_body` without its `at` and `kind` — the command's own
    // refusal lost to a later shape check; watched 2026-09-29.
    const { token, send, workPackageId } = await setup();
    const strip = await addWorkItem(send, token, workPackageId, { parentId: null, name: 'Strip' });

    for (const status of ['blocked_by_proxy', 'not_started', 'finished', 7, null]) {
      const res = await command(send, token, workPackageId, {
        kind: 'setStatus',
        workItemId: strip,
        status,
      });
      expect([status, res.status]).toEqual([status, 400]);
      expect(await res.json()).toEqual({ error: 'invalid_status', at: 0, kind: 'setStatus' });
    }
    expect(await rowOf(send, token, workPackageId, 'Strip')).toMatchObject({
      progress: {},
      status: 'unknown',
      factEnd: null,
    });
  });

  it('refuses an on that is not a date', async () => {
    const { token, send, workPackageId } = await setup();
    const strip = await addWorkItem(send, token, workPackageId, { parentId: null, name: 'Strip' });

    const res = await command(send, token, workPackageId, {
      kind: 'setStatus',
      workItemId: strip,
      status: 'done',
      on: 'yesterday',
    });

    expect(res.status).toBe(400);
    expect(await res.json()).toEqual({ error: 'on_must_be_a_date', at: 0, kind: 'setStatus' });
    expect(await rowOf(send, token, workPackageId, 'Strip')).toMatchObject({ status: 'unknown' });
  });

  it('fills the fact start a mark names, and refuses one that is not a date', async () => {
    const { token, send, workPackageId } = await setup();
    const strip = await addWorkItem(send, token, workPackageId, { parentId: null, name: 'Strip' });

    const refused = await command(send, token, workPackageId, {
      kind: 'setStatus',
      workItemId: strip,
      status: 'done',
      on: '2026-09-12',
      factStart: 'last week',
    });
    expect(refused.status).toBe(400);
    // Proof: `parseFactStart` replaced by a pass-through, and this fails on
    // `expected 200 to be 400` — a non-date written into a date column; watched
    // 2026-09-13.
    expect(await refused.json()).toEqual({
      error: 'factStart_must_be_a_date',
      at: 0,
      kind: 'setStatus',
    });

    const marked = await command(send, token, workPackageId, {
      kind: 'setStatus',
      workItemId: strip,
      status: 'done',
      on: '2026-09-12',
      factStart: '2026-09-08',
    });
    expect(marked.status).toBe(200);
    expect(await rowOf(send, token, workPackageId, 'Strip')).toMatchObject({
      status: 'done',
      factStart: '2026-09-08',
      factEnd: '2026-09-12',
    });
  });

  it('writes the two facts through the ordinary patch and refuses a non-date', async () => {
    const { token, send, workPackageId } = await setup();
    const strip = await addWorkItem(send, token, workPackageId, { parentId: null, name: 'Strip' });

    const written = await command(send, token, workPackageId, {
      kind: 'patchWorkItem',
      workItemId: strip,
      patch: { factStart: '2026-09-08', factEnd: '2026-09-12' },
    });
    expect(written.status).toBe(200);
    expect(await rowOf(send, token, workPackageId, 'Strip')).toMatchObject({
      factStart: '2026-09-08',
      factEnd: '2026-09-12',
    });

    const refused = await command(send, token, workPackageId, {
      kind: 'patchWorkItem',
      workItemId: strip,
      patch: { factStart: 'yesterday' },
    });
    expect(refused.status).toBe(400);
    expect(await refused.json()).toEqual({
      error: 'factStart_must_be_a_date',
      at: 0,
      kind: 'patchWorkItem',
    });
    expect(await rowOf(send, token, workPackageId, 'Strip')).toMatchObject({
      factStart: '2026-09-08',
    });
  });
});

describe('a work item takes one type', () => {
  async function typeNamed(send: Send, token: string, name: string): Promise<string> {
    return mintedId(await directoryCommand(send, token, { kind: 'createWorkItemType', name }));
  }

  async function typesOf(send: Send, token: string, workPackageId: string): Promise<string[][]> {
    const tree = await send(`/api/work-packages/${workPackageId}/work-items`, token);
    const { workItems } = (await tree.json()) as { workItems: { typeIds: string[] }[] };
    return workItems.map((each) => each.typeIds);
  }

  it('refuses two typeIds or two typeRefs with work_item_takes_one_type and writes nothing', async () => {
    const { token, send, workPackageId } = await setup();
    const id = await addWorkItem(send, token, workPackageId, { parentId: null, name: 'Strip' });
    const story = await typeNamed(send, token, 'Story');
    const spike = await typeNamed(send, token, 'Spike');
    const patch = (fields: Record<string, unknown>) =>
      command(send, token, workPackageId, { kind: 'patchWorkItem', workItemId: id, patch: fields });
    expect((await patch({ typeIds: [story] })).status).toBe(200);

    const twoIds = await patch({ typeIds: [story, spike] });
    expect(twoIds.status).toBe(400);
    expect(await twoIds.json()).toEqual({
      error: 'work_item_takes_one_type',
      at: 0,
      kind: 'patchWorkItem',
    });
    const twoRefs = await patch({ typeRefs: ['a', 'b'] });
    expect(twoRefs.status).toBe(400);
    expect(await twoRefs.json()).toEqual({
      error: 'work_item_takes_one_type',
      at: 0,
      kind: 'patchWorkItem',
    });
    expect(await typesOf(send, token, workPackageId)).toEqual([[story]]);
  });

  it('refuses two types at the parser, before any command in the batch applies', async () => {
    // These in-memory stores have no rollback, so a rename before the refused
    // patch survives unless the parser refused the batch before running it.
    const { token, send, workPackageId } = await setup();
    const id = await addWorkItem(send, token, workPackageId, { parentId: null, name: 'Strip' });
    const story = await typeNamed(send, token, 'Story');
    const spike = await typeNamed(send, token, 'Spike');
    for (const patch of [{ typeIds: [story, spike] }, { typeRefs: ['a', 'b'] }]) {
      const res = await send(`/api/work-packages/${workPackageId}/commands`, token, {
        method: 'POST',
        body: JSON.stringify({
          commands: [
            { kind: 'patchWorkItem', workItemId: id, patch: { name: 'Renamed' } },
            { kind: 'patchWorkItem', workItemId: id, patch },
          ],
        }),
      });
      expect([res.status, await res.json()]).toEqual([
        400,
        { error: 'work_item_takes_one_type', at: 1, kind: 'patchWorkItem' },
      ]);
      expect((await firstRow(send, token, workPackageId))['name']).toBe('Strip');
    }
  });

  it('replaces with one, clears with none, and keeps the second of two successive patches', async () => {
    const { token, send, workPackageId } = await setup();
    const id = await addWorkItem(send, token, workPackageId, { parentId: null, name: 'Strip' });
    const story = await typeNamed(send, token, 'Story');
    const spike = await typeNamed(send, token, 'Spike');
    const epic = await typeNamed(send, token, 'Epic');
    const patch = (fields: Record<string, unknown>) =>
      command(send, token, workPackageId, { kind: 'patchWorkItem', workItemId: id, patch: fields });

    expect((await patch({ typeIds: [story] })).status).toBe(200);
    expect(await typesOf(send, token, workPackageId)).toEqual([[story]]);
    // A duplicate names one type, and the store deduplicates it.
    expect((await patch({ typeIds: [spike, spike] })).status).toBe(200);
    expect(await typesOf(send, token, workPackageId)).toEqual([[spike]]);
    expect((await patch({ typeIds: [] })).status).toBe(200);
    expect(await typesOf(send, token, workPackageId)).toEqual([[]]);

    const batch = await send(`/api/work-packages/${workPackageId}/commands`, token, {
      method: 'POST',
      body: JSON.stringify({
        commands: [
          { kind: 'patchWorkItem', workItemId: id, patch: { typeIds: [spike] } },
          { kind: 'patchWorkItem', workItemId: id, patch: { typeIds: [epic] } },
        ],
      }),
    });
    expect(batch.status).toBe(200);
    expect(await typesOf(send, token, workPackageId)).toEqual([[epic]]);
  });

  it('refuses a batch whose third command binds two types, naming that command', async () => {
    const { token, send, workPackageId } = await setup();
    const story = await typeNamed(send, token, 'Story');
    const res = await send(`/api/work-packages/${workPackageId}/commands`, token, {
      method: 'POST',
      body: JSON.stringify({
        commands: [
          { kind: 'createWorkItem', ref: 'w', parentId: null, afterId: null, name: 'Strip' },
          { kind: 'createWorkItemType', ref: 't', name: 'Spike' },
          // One id and one ref resolve to two types only after refs are bound,
          // so this reaches the service's own check rather than the parser's.
          { kind: 'patchWorkItem', workItemRef: 'w', patch: { typeIds: [story], typeRefs: ['t'] } },
        ],
      }),
    });
    expect(res.status).toBe(400);
    expect(await res.json()).toEqual({
      error: 'work_item_takes_one_type',
      at: 2,
      kind: 'patchWorkItem',
    });
    // Atomicity needs real rollback, which these in-memory stores do not have:
    // `a command batch` in plan-commands.db.test.ts asserts it on SQLite.
  });
});
