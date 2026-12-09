import type { PlanDocument, PlanDocumentImport } from '@wbs/contracts';
import { SEEDED_MEASURE_DEFINITIONS, suggestStepCode } from '@wbs/domain';
import { describe, expect, it } from 'bun:test';

import { servicesOver } from '../compose';
import {
  classifyPlanDocument,
  PlanDocumentService,
} from '../module/plan-document/plan-document.resource';
import { createImportService } from '../module/plan-import/composition';
import type { ImportService } from '../module/plan-import/plan-import.feature';
import { clockOf } from '../ports/clock';
import { LEGACY_EDIT_ADMISSION } from '../ports/edit-admission';
import { INACTIVE_EXTERNAL_DEPENDENCIES } from '../ports/external-dependency-authoring';
import { LEGACY_ACCESS } from '../ports/organization-access';
import type { PlanExportReader } from '../ports/plan-export-reader';
import type { SettingStore, SettingTarget, SettingWrite } from '../ports/setting-store';
import type { Source } from '../ports/source';
import type { TransactionalStores } from '../ports/stores';
import type { UnitOfWork } from '../ports/unit-of-work';
import type { WorkItemStore } from '../ports/work-item-store';
import type { Broadcaster, WorkPackageEvent } from '../ports/work-package-event';
import type { NewWorkPackage } from '../ports/work-package-store';
import type { WorkPackageStore } from '../ports/work-package-store';
import { createLocalDependencyContext } from '../service/dependency-context';
import { type RecordingBroadcaster, recordingBroadcaster } from './broadcast-fixture';
import { localCommandAccess } from './organization-access-fixture';
import { planDocumentFixture } from './plan-document-fixture';
import { fastScheduler } from './scheduler-fixture';

const ACTOR = 'import-owner';
const STAMP = { at: 1_757_851_200_000, by: ACTOR };

interface ImportHarnessOptions {
  announcements?: Broadcaster;
  uow?: UnitOfWork<TransactionalStores>;
}

function importService(
  source: Source<TransactionalStores>,
  options: ImportHarnessOptions = {},
): ImportService {
  let next = 0;
  const clock = clockOf({
    now: () => STAMP.at,
    newId: () => `imported-${String(++next)}`,
  });
  const announcements = options.announcements ?? recordingBroadcaster();
  return createImportService({
    commandAccess: localCommandAccess,
    externalDependencies: INACTIVE_EXTERNAL_DEPENDENCIES,
    clock,
    scheduler: fastScheduler,
    uow: options.uow ?? source.uow,
    announcements,
    batchServices: (scope, broadcast) =>
      servicesOver(scope.stores, {
        dependencyContext: createLocalDependencyContext(scope.stores),
        admission: LEGACY_EDIT_ADMISSION,
        clock,
        broadcast,
        scheduler: fastScheduler,
      }),
  });
}

interface RecordedSettingWrite {
  readonly target: SettingTarget;
  readonly change: SettingWrite;
}

/** Observes calls while retaining the actual admitted catalog and its transaction capability. */
function recordingSettingsWrites(
  source: Source<TransactionalStores>,
  writes: RecordedSettingWrite[],
): UnitOfWork<TransactionalStores> {
  return {
    run: (act) =>
      source.uow.run((scope) => {
        const stored = scope.stores.settings;
        const settings: SettingStore = {
          readTarget: stored.readTarget.bind(stored),
          packageIds: (target) => stored.packageIds(target),
          touchPackages: (target, stamp) => stored.touchPackages(target, stamp),
          capture: (target) => stored.capture(target),
          write: (target, change, stamp) => {
            writes.push(structuredClone({ target, change }));
            return stored.write(target, change, stamp);
          },
        };
        return act({ ...scope, stores: { ...scope.stores, settings } });
      }),
  };
}

interface Deferred<T> {
  promise: Promise<T>;
  resolve: (value: T) => void;
}

function deferred<T>(): Deferred<T> {
  let resolve = (_value: T): void => {
    throw new Error('deferred resolved before initialization');
  };
  const promise = new Promise<T>((settle) => {
    resolve = settle;
  });
  return { promise, resolve };
}

/**
 * Fails at a missed actual stage rather than waiting on an already settled import.
 * Proof: creation and publisher omission faults failed immediately at their named stages
 * without timeout; import-stage-faults-qualified-v1 records both restored native runs.
 */
async function beforeImportSettles<Value>(
  stage: Promise<Value>,
  importing: Promise<unknown>,
  label: string,
): Promise<Value> {
  return await Promise.race([
    stage,
    importing.then(() => {
      throw new Error('import settled before ' + label);
    }),
  ]);
}

function workPackageFixture(id: string, name: string, projectId: string): NewWorkPackage {
  return {
    id,
    name,
    projectId,
    restricted: false,
    estimateMethod: 'pert',
    depReach: 'whole-item',
    pertWeights: { optimistic: 1, realistic: 4, pessimistic: 1 },
    estimateRounding: 'ceil',
    startDate: null,
    solutionRef: null,
    revision: 0,
    createdAt: STAMP.at,
  };
}

function heldBroadcaster(
  publishing: Deferred<undefined>,
  continuePublishing: Promise<void>,
): RecordingBroadcaster {
  const published: { workPackageId: string; event: WorkPackageEvent }[] = [];
  let held = false;
  return {
    published,
    async publish(workPackageId, event) {
      published.push({ workPackageId, event });
      if (held) return;
      held = true;
      publishing.resolve(undefined);
      await continuePublishing;
    },
    latestSeq: (workPackageId) =>
      Promise.resolve(
        published.filter((entry) => entry.workPackageId === workPackageId).length - 1,
      ),
  };
}

function roundTripFixture(): PlanDocumentImport {
  const document = planDocumentFixture();
  document.settings = {
    ...document.settings,
    name: 'Round trip plan',
    restricted: true,
    estimateMethod: 'pessimistic',
    depReach: 'anchor-slice',
    pertWeights: { optimistic: 2, realistic: 3, pessimistic: 5 },
    estimateRounding: 'round',
    solutionRef: {
      slug: 'round-trip-solution',
      url: 'https://example.test/solutions/round-trip',
    },
    optimizationEnabled: false,
    scheduleEngine: 'optimized',
    scheduleObjective: 'time',
  };
  document.steps = [
    {
      estimateUnit: 'workdays' as const,
      id: 'step-discover',
      name: 'Discover',
      position: 10,
      allowancePercent: 0,
      code: 'discover',
    },
    {
      estimateUnit: 'workdays' as const,
      id: 'step-build',
      name: 'Build',
      position: 30,
      allowancePercent: 12.5,
      code: 'impl',
    },
    {
      estimateUnit: 'workdays' as const,
      id: 'step-verify',
      name: 'Verify',
      position: 70,
      allowancePercent: 30,
      code: 'verify',
    },
  ];
  document.calendarMarkers = [
    {
      id: 'marker-release',
      date: '2026-09-21',
      name: 'Release train',
      color: '#f70100',
    },
  ];
  const root = document.workItems.at(0);
  if (root === undefined) throw new Error('plan document fixture has no root work item');
  root.name = 'Release';
  root.notes = 'Parent notes';
  root.frozenNumber = 'ROUND-1';
  root.maxParallel = 3;
  root.estimates = { 'step-discover': { optimistic: 10, realistic: 20, pessimistic: 30 } };
  root.actuals = { 'step-discover': 12 };
  root.progress = { 'step-discover': 'done' };
  root.measures = { hours_actual: { 'step-discover': 18 } };
  root.assignees = {};
  document.workItems.push(
    {
      ...structuredClone(root),
      id: 'row-build',
      parentId: root.id,
      position: 10,
      name: 'Build release',
      notes: 'Leaf notes',
      frozenNumber: null,
      startNoEarlierThan: '2026-09-15',
      startNoEarlierThanReason: 'Environment opens',
      deadline: '2026-09-17',
      factStart: '2026-09-15',
      factEnd: '2026-09-16',
      priority: 7,
      maxParallel: 2,
      externalRefs: [
        {
          id: 'external-build-a',
          systemId: 'system-1',
          url: 'https://example.test/issues/2',
          name: 'ISSUE-2',
        },
        {
          id: 'external-build-b',
          systemId: 'system-1',
          url: 'https://example.test/issues/3',
          name: 'ISSUE-3',
        },
      ],
      estimates: { 'step-build': { optimistic: 2, realistic: 4, pessimistic: 8 } },
      actuals: { 'step-build': 3 },
      progress: { 'step-build': 'in_progress' },
      measures: {
        token_estimate: { 'step-build': 1200 },
        token_actual: { 'step-build': 900 },
        hours_actual: { 'step-build': 6 },
      },
      dependsOn: [],
      assignees: { 'step-verify': 'person-1' },
    },
    {
      ...structuredClone(root),
      id: 'row-verify',
      parentId: root.id,
      position: 20,
      name: 'Verify release',
      notes: 'Dependency successor',
      frozenNumber: null,
      serviceTeamId: null,
      serviceId: null,
      teamIds: [],
      tagIds: [],
      serviceIds: [],
      typeIds: [],
      externalRefs: [],
      estimates: { 'step-verify': { optimistic: 1, realistic: 2, pessimistic: 5 } },
      actuals: {},
      progress: {},
      measures: {},
      dependsOn: ['row-build'],
      assignees: {},
    },
  );
  return document;
}

function authoredSnapshot(document: PlanDocumentImport): unknown {
  const aliases = new Map<string, string>();
  const alias = (kind: string, id: string, name: string): void => {
    aliases.set(id, `${kind}:${name}`);
  };
  for (const step of document.steps) alias('step', step.id, step.name);
  for (const row of document.workItems) alias('work-item', row.id, row.name);
  for (const team of document.directory.teams) alias('team', team.id, team.name);
  for (const person of document.directory.people) alias('person', person.id, person.name);
  for (const tag of document.directory.tags) alias('tag', tag.id, tag.name);
  for (const service of document.directory.services) alias('service', service.id, service.name);
  for (const type of document.directory.types) alias('type', type.id, type.name);
  for (const system of document.directory.externalSystems)
    alias('external-system', system.id, system.name);
  for (const marker of document.calendarMarkers)
    alias('marker', marker.id, `${marker.date}:${marker.name}`);
  for (const row of document.workItems) {
    for (const reference of row.externalRefs)
      alias('external-ref', reference.id, `${reference.url}:${reference.name}`);
  }

  const authored = structuredClone(document);
  authored.document.exportedAt = '<export-stamp>';
  authored.settings.solutionRef = null;
  const replaceIds = (value: unknown): unknown => {
    if (typeof value === 'string') return aliases.get(value) ?? value;
    if (Array.isArray(value)) return value.map(replaceIds);
    if (value === null || typeof value !== 'object') return value;
    return Object.fromEntries(
      Object.entries(value).map(([key, field]) => [aliases.get(key) ?? key, replaceIds(field)]),
    );
  };
  return replaceIds(authored);
}

type LaterFault = { kind: 'refused' } | { kind: 'thrown'; cause: Error };

interface AdmittedImportState {
  workPackageId: string;
  rowIds: string[];
  teamId: string;
}

function faultedUnitOfWork(
  source: Source<TransactionalStores>,
  fault: LaterFault,
  admitted: Deferred<AdmittedImportState>,
  continueWrite: Promise<void>,
): UnitOfWork<TransactionalStores> {
  return {
    run: (act) =>
      source.uow.run(async (scope) => {
        const stored = scope.stores.workItems;
        let faulted = false;
        const patch: WorkItemStore['patch'] = async (id, changes, stamp) => {
          if (faulted) return stored.patch(id, changes, stamp);
          faulted = true;
          const workPackage = (await scope.stores.workPackages.list()).find(
            ({ name }) => name === 'Portable plan',
          );
          const team = (await scope.stores.directory.listTeams()).find(
            ({ name }) => name === 'Billing',
          );
          if (workPackage === undefined || team === undefined)
            throw new Error(
              'import did not create its work package and team before the later write',
            );
          admitted.resolve({
            workPackageId: workPackage.id,
            rowIds: (await stored.listByWorkPackage(workPackage.id)).map(({ id: rowId }) => rowId),
            teamId: team.id,
          });
          await continueWrite;
          if (fault.kind === 'thrown') throw fault.cause;
          return { ok: false, reason: 'unknown_tag' };
        };
        const workItems: WorkItemStore = {
          listTreeByWorkPackage: (workPackageId) => stored.listTreeByWorkPackage(workPackageId),
          resolveStepOrders: (workPackageId, projection) =>
            stored.resolveStepOrders(workPackageId, projection),
          listByWorkPackage: (workPackageId) => stored.listByWorkPackage(workPackageId),
          listUpdateInstants: (workPackageId) => stored.listUpdateInstants(workPackageId),
          listByIds: (workPackageId, ids) => stored.listByIds(workPackageId, ids),
          listPlacements: (workPackageId, ids) => stored.listPlacements(workPackageId, ids),
          findById: (id) => stored.findById(id),
          insert: (workItem, respaced, stamp) => stored.insert(workItem, respaced, stamp),
          patch,
          setPositions: (placements, moved, stamp) => stored.setPositions(placements, moved, stamp),
          setFrozenNumbers: (updates, stamp) => stored.setFrozenNumbers(updates, stamp),
          remove: (ids, promoted, stamp) => stored.remove(ids, promoted, stamp),
        };
        return act({ stores: { ...scope.stores, workItems } });
      }),
  };
}

function heldSolutionUnitOfWork(
  source: Source<TransactionalStores>,
  creationHeld: Deferred<undefined>,
  secondStarted: Deferred<undefined>,
  continueCreate: Promise<void>,
): UnitOfWork<TransactionalStores> {
  let invocation = 0;
  return {
    run: (act) => {
      invocation += 1;
      const current = invocation;
      if (current === 2) secondStarted.resolve(undefined);
      return source.uow.run(async (scope) => {
        if (current !== 1) return act(scope);
        const stored = scope.stores.workPackages;
        let held = false;
        const workPackages: WorkPackageStore = {
          async createWithSteps(...args) {
            if (!held) {
              held = true;
              creationHeld.resolve(undefined);
              await continueCreate;
            }
            return stored.createWithSteps(...args);
          },
          create: (workPackage, steps, stamp) => stored.create(workPackage, steps, stamp),
          createInOrganization: (workPackage, steps, stamp, organizationId, creatorGrant) =>
            stored.createInOrganization(workPackage, steps, stamp, organizationId, creatorGrant),
          findById: (id) => stored.findById(id),
          findInOrganization: (id, organizationId) => stored.findInOrganization(id, organizationId),
          editInOrganization: (id, patch, stamp, organizationId, editor) =>
            stored.editInOrganization(id, patch, stamp, organizationId, editor),
          findCrossReferences: (workPackageId, organizationId) =>
            stored.findCrossReferences(workPackageId, organizationId),
          listForInOrganization: (userId, organizationId) =>
            stored.listForInOrganization(userId, organizationId),
          findBySolutionSlug: (slug) => stored.findBySolutionSlug(slug),
          findBySolutionSlugInOrganization: (slug, organizationId) =>
            stored.findBySolutionSlugInOrganization(slug, organizationId),
          list: () => stored.list(),
          listFor: (userId) => stored.listFor(userId),
          recordOpen: (workPackageId, stamp) => stored.recordOpen(workPackageId, stamp),
          recordOpenInOrganization: (workPackageId, stamp, organizationId) =>
            stored.recordOpenInOrganization(workPackageId, stamp, organizationId),
          recordReadableOpenInOrganization: (...args) =>
            stored.recordReadableOpenInOrganization(...args),
          update: (id, changes, stamp) => stored.update(id, changes, stamp),
          stepsOf: (workPackageId) => stored.stepsOf(workPackageId),
          setStepUnit: (...args) => stored.setStepUnit(...args),
          setStepAllowance: (workPackageId, stepId, percent, stamp) =>
            stored.setStepAllowance(workPackageId, stepId, percent, stamp),
          stepAllowanceRevisions: (workPackageId) => stored.stepAllowanceRevisions(workPackageId),
          timezoneOf: (workPackageId) => stored.timezoneOf(workPackageId),
          setTimezone: (workPackageId, timezone, stamp) =>
            stored.setTimezone(workPackageId, timezone, stamp),
        };
        return act({ stores: { ...scope.stores, workPackages } });
      });
    },
  };
}

/** Runs the import-directory contract against one real source implementation. */
export function importServiceSourceContract<TSource extends Source<TransactionalStores>>(
  openSource: () => Promise<TSource>,
  projectId: string,
  planExportsOf: (source: TSource) => PlanExportReader,
  holdingProjectId: string,
) {
  async function exportDocument(source: TSource, workPackageId: string): Promise<PlanDocument> {
    const clock = clockOf({ now: () => STAMP.at, newId: () => crypto.randomUUID() });
    const graph = servicesOver(source.stores, {
      dependencyContext: createLocalDependencyContext(source.stores),
      admission: LEGACY_EDIT_ADMISSION,
      clock,
      broadcast: recordingBroadcaster(),
      scheduler: fastScheduler,
    });
    const captured = await graph.workItems.exportWithin(
      workPackageId,
      LEGACY_ACCESS,
      planExportsOf(source),
    );
    if (
      captured.kind === 'not_found' ||
      captured.kind === 'access_refused' ||
      captured.kind === 'engine_unavailable'
    )
      throw new Error('imported work package export capture refused: ' + captured.kind);
    const serializer = new PlanDocumentService({ clock });
    const exported =
      captured.kind === 'connected'
        ? serializer.exportConnectedCaptured(
            captured.workPackage,
            captured.tree,
            captured.observation,
          )
        : serializer.exportCaptured(captured.workPackage, captured.tree, captured.document);
    if (!exported.ok) throw new Error('imported work package export refused: ' + exported.error);
    return exported.value;
  }
  async function exportWorkPackage(
    source: TSource,
    workPackageId: string,
  ): Promise<PlanDocumentImport> {
    const classified = await classifyPlanDocument(await exportDocument(source, workPackageId));
    if (!classified.ok) throw new Error('exported work package refused at ' + classified.path);
    return classified.value;
  }

  describe('ImportService admitted writes', () => {
    async function ownedSource(): Promise<TSource> {
      const source = await openSource();
      if ((await source.stores.users.findById(ACTOR)) !== null) return source;
      const created = await source.stores.users.create(
        { id: ACTOR, username: ACTOR, passwordHash: 'x', createdAt: STAMP.at },
        STAMP,
      );
      if (created === null) throw new Error('test owner name was already held');
      return source;
    }

    for (const mode of ['omitted', 'false'] as const) {
      it(`refuses unknown catalogue codes without authoring consent (${mode})`, async () => {
        const source = await ownedSource();
        try {
          const target = await source.stores.settings.readTarget(
            { level: 'project', id: projectId },
            null,
          );
          if (target === null) throw new Error('Actual import destination is absent');
          const organizationId = target.chain.organizationId;
          const before = await source.stores.stepCatalogue.readCatalogue(organizationId);
          if (before === null) throw new Error('Actual organization catalogue is absent');
          expect(before).toEqual({ definitions: [], bindings: [] });
          const manifest = await source.stores.stepCatalogue.readManifest(
            organizationId,
            projectId,
          );
          const announcements = recordingBroadcaster();
          const service = importService(source, { announcements });
          const refused =
            mode === 'omitted'
              ? await service.import(
                  planDocumentFixture(),
                  { kind: 'legacy', actorId: ACTOR },
                  projectId,
                )
              : await service.import(
                  planDocumentFixture(),
                  { kind: 'legacy', actorId: ACTOR },
                  projectId,
                  { defineMissing: false },
                );
          expect(refused).toEqual({ ok: false, code: 'unknown_step_codes', codes: ['impl', 'qa'] });
          expect(await source.stores.stepCatalogue.readCatalogue(organizationId)).toEqual(before);
          expect(await source.stores.stepCatalogue.readManifest(organizationId, projectId)).toEqual(
            manifest,
          );
          expect(await source.stores.workPackages.list()).toEqual([]);
          expect(await source.stores.directory.listTeams()).toEqual([]);
          expect(announcements.published).toEqual([]);
        } finally {
          await source.close();
        }
      });
    }

    it('reuses an existing tag by name', async () => {
      const source = await ownedSource();
      try {
        await source.stores.directory.addTag({ id: 'held-tag', name: 'Release' }, STAMP);
        const document = planDocumentFixture();

        const imported = await importService(source).import(
          document,
          {
            kind: 'legacy',
            actorId: ACTOR,
          },
          projectId,
          { defineMissing: true },
        );

        expect(imported).toMatchObject({
          ok: true,
          rows: 1,
          created: {
            teams: ['Billing'],
            people: ['Kat'],
            tags: [],
            services: ['Billing API'],
            types: ['Milestone'],
            externalSystems: ['Tracker'],
          },
          solutionRef: 'none',
        });

        expect(await source.stores.directory.listTags()).toEqual([
          { id: 'held-tag', name: 'Release' },
        ]);
        expect(
          (await source.stores.directory.listExternalSystems()).map(({ name }) => name),
        ).toContain('Tracker');
      } finally {
        await source.close();
      }
    });

    it('keeps an existing person byte-equivalent when the file disagrees', async () => {
      const source = await ownedSource();
      try {
        const heldTeam = await source.stores.directory.addTeam(
          { id: 'held-team', name: 'Existing team' },
          STAMP,
        );
        const added = await source.stores.directory.addPerson(
          { id: 'held-person', name: 'Kat', kind: 'person' },
          [heldTeam.id],
          STAMP,
        );
        if (!added.ok) throw new Error('test person membership was refused');
        const before = (await source.stores.directory.listPeople()).find(
          ({ id }) => id === added.person.id,
        );
        if (before === undefined) throw new Error('test person vanished before import');
        const beforeBytes = JSON.stringify(before);
        const document = planDocumentFixture();

        const imported = await importService(source).import(
          document,
          { kind: 'legacy', actorId: ACTOR },
          projectId,
          { defineMissing: true },
        );
        expect(imported).toMatchObject({ ok: true, rows: 1 });
        if (!imported.ok)
          throw new Error('Person preservation requires an actual successful import');
        expect(await source.stores.workPackages.findById(imported.workPackageId)).not.toBeNull();

        const after = (await source.stores.directory.listPeople()).find(
          ({ id }) => id === added.person.id,
        );
        expect(JSON.stringify(after)).toBe(beforeBytes);
      } finally {
        await source.close();
      }
    });

    it('restores a new agent kind and memberships', async () => {
      const source = await ownedSource();
      try {
        const document = planDocumentFixture();

        await importService(source).import(
          document,
          { kind: 'legacy', actorId: ACTOR },
          projectId,
          { defineMissing: true },
        );

        const team = (await source.stores.directory.listTeams()).find(
          ({ name }) => name === 'Billing',
        );
        const person = (await source.stores.directory.listPeople()).find(
          ({ name }) => name === 'Kat',
        );
        if (team === undefined) throw new Error('imported team was not stored');
        if (person === undefined) throw new Error('imported person was not stored');
        expect(person).toEqual({
          id: person.id,
          name: 'Kat',
          kind: 'agent',
          teamIds: [team.id],
          accountId: null,
        });
      } finally {
        await source.close();
      }
    });

    it('leaves off a solution slug already held inside admission', async () => {
      const source = await ownedSource();
      try {
        await source.stores.workPackages.create(
          {
            id: 'held-work-package',
            name: 'Held solution',
            projectId,
            restricted: false,
            estimateMethod: 'pert',
            depReach: 'whole-item',
            pertWeights: { optimistic: 1, realistic: 4, pessimistic: 1 },
            estimateRounding: 'ceil',
            startDate: null,
            solutionRef: { slug: 'held-solution', url: 'https://example.test/held' },
            revision: 0,
            createdAt: STAMP.at,
          },
          [],
          STAMP,
        );
        const document = planDocumentFixture();
        document.settings.solutionRef = {
          slug: 'held-solution',
          url: 'https://example.test/imported',
        };

        const imported = await importService(source).import(
          document,
          {
            kind: 'legacy',
            actorId: ACTOR,
          },
          projectId,
          { defineMissing: true },
        );

        expect(imported).toMatchObject({ ok: true, solutionRef: 'left-off' });
      } finally {
        await source.close();
      }
    });

    it('stores exact work package settings, nondefault step order, capacity, bands, and marker', async () => {
      const source = await ownedSource();
      try {
        const document = planDocumentFixture();
        document.settings.name = 'Exact imported plan';
        document.settings.restricted = true;
        document.settings.estimateMethod = 'pessimistic';
        document.settings.depReach = 'anchor-slice';
        document.settings.pertWeights = { optimistic: 2, realistic: 3, pessimistic: 5 };
        document.settings.estimateRounding = 'round';
        document.settings.scheduleEngine = 'optimized';
        document.settings.scheduleObjective = 'time';
        document.steps = [
          {
            estimateUnit: 'workdays' as const,
            id: 'step-discover',
            name: 'Discover',
            position: 10,
            allowancePercent: 0,
            code: null,
          },
          {
            estimateUnit: 'workdays' as const,
            id: 'step-build',
            name: 'Build',
            position: 30,
            allowancePercent: 0,
            code: null,
          },
          {
            estimateUnit: 'workdays' as const,
            id: 'step-verify',
            name: 'Verify',
            position: 70,
            allowancePercent: 0,
            code: null,
          },
        ];
        const row = document.workItems.at(0);
        if (row === undefined) throw new Error('plan document fixture has no work item');
        row.estimates = {
          'step-discover': { optimistic: 1, realistic: 2, pessimistic: 3 },
        };
        row.actuals = {};
        row.progress = {};
        row.measures = {};
        row.assignees = { 'step-build': 'person-1' };
        document.calendarMarkers = [
          {
            id: 'file-marker',
            date: '2026-09-21',
            name: 'Release train',
            color: '#f70100',
          },
        ];

        const imported = await importService(source).import(
          document,
          {
            kind: 'legacy',
            actorId: ACTOR,
          },
          projectId,
          { defineMissing: true },
        );
        if (!imported.ok) throw new Error(`valid import refused at ${JSON.stringify(imported)}`);
        const workPackage = await source.stores.workPackages.findById(imported.workPackageId);
        const steps = await source.stores.workPackages.stepsOf(imported.workPackageId);
        const teams = await source.stores.directory.listTeams();
        const billing = teams.find(({ name }) => name === 'Billing');
        if (billing === undefined) throw new Error('imported capacity team was not stored');

        expect(
          steps.map(({ name, code, estimateUnit, allowancePercent }) => ({
            name,
            code,
            estimateUnit,
            allowancePercent,
          })),
        ).toEqual([
          { name: 'Discover', code: 'discover', estimateUnit: 'workdays', allowancePercent: 0 },
          { name: 'Build', code: 'build', estimateUnit: 'workdays', allowancePercent: 0 },
          { name: 'Verify', code: 'verify', estimateUnit: 'workdays', allowancePercent: 0 },
        ]);
        const target = await source.stores.settings.readTarget(
          { level: 'project', id: projectId },
          null,
        );
        if (target === null) throw new Error('import destination is absent');
        const catalogue = await source.stores.stepCatalogue.readCatalogue(
          target.chain.organizationId,
        );
        if (catalogue === null) throw new Error('import destination catalogue is absent');
        expect(catalogue.definitions.map(({ code, position }) => ({ code, position }))).toEqual([
          { code: 'discover', position: 10 },
          { code: 'build', position: 30 },
          { code: 'verify', position: 70 },
        ]);
        expect(workPackage).toEqual({
          id: imported.workPackageId,
          name: 'Exact imported plan',
          abbreviation: 'EXA',
          projectId,
          restricted: true,
          estimateMethod: 'pessimistic',
          depReach: 'anchor-slice',
          pertWeights: { optimistic: 2, realistic: 3, pessimistic: 5 },
          estimateRounding: 'round',
          startDate: '2026-09-14',
          solutionRef: null,
          // The document's explicit UTC override is one settings write.
          revision: 1,
          createdAt: STAMP.at,
          optimizationEnabled: false,
          scheduleEngine: 'optimized',
          scheduleObjective: 'time',
          // The export carries no budget factor (`wbs-measure-budgets` D38).
          budgetFactor: 1,
        });
        expect(await source.stores.priorityBands.listFor(imported.workPackageId)).toEqual([
          { startsAt: 1, defaultValue: 10, label: 'Critical' },
          { startsAt: 21, defaultValue: 30, label: 'High' },
          { startsAt: 41, defaultValue: 50, label: 'Medium' },
          { startsAt: 61, defaultValue: 70, label: 'Low' },
          { startsAt: 81, defaultValue: 90, label: 'Lowest' },
        ]);
        expect(await source.stores.capacity.listFor(imported.workPackageId)).toEqual([
          { serviceTeamId: billing.id, size: 2 },
        ]);
        const markers = await source.stores.calendarMarkers.listFor(imported.workPackageId);
        const marker = markers.at(0);
        if (marker === undefined) throw new Error('imported calendar marker was not stored');
        expect(markers).toHaveLength(1);
        expect(marker.id).not.toBe('file-marker');
        expect({
          workPackageId: marker.workPackageId,
          date: marker.date,
          name: marker.name,
          color: marker.color,
          createdAt: marker.createdAt,
        }).toEqual({
          workPackageId: imported.workPackageId,
          date: '2026-09-21',
          name: 'Release train',
          color: '#f70100',
          createdAt: STAMP.at,
        });
      } finally {
        await source.close();
      }
    });

    it('stores a fresh complete tree while reusing catalogue codes and preserving rows that own the file ids', async () => {
      const source = await ownedSource();
      try {
        const document = planDocumentFixture();
        const root = document.workItems.at(0);
        if (root === undefined) throw new Error('plan document fixture has no root work item');
        root.notes = 'Exact parent notes';
        root.frozenNumber = 'IMPORT-7';
        root.maxParallel = 3;
        root.estimates = { 'step-1': { optimistic: -1, realistic: -1, pessimistic: -1 } };
        root.actuals = { 'step-1': -1 };
        root.progress = { 'step-1': 'done' };
        root.measures = { hours_actual: { 'step-1': -1 } };
        root.assignees = {};
        root.externalRefs = [];
        document.workItems.push(
          {
            ...structuredClone(root),
            id: 'row-2',
            parentId: 'row-1',
            position: 10,
            name: 'Build release',
            notes: 'Exact leaf notes',
            frozenNumber: null,
            startNoEarlierThan: '2026-09-15',
            startNoEarlierThanReason: 'Environment opens',
            deadline: '2026-09-17',
            factStart: '2026-09-15',
            factEnd: '2026-09-16',
            priority: 7,
            maxParallel: 2,
            teamIds: [],
            tagIds: [],
            serviceIds: [],
            typeIds: [],
            externalRefs: [
              {
                id: 'external-ref-2a',
                systemId: 'system-1',
                url: 'https://example.test/issues/2',
                name: 'ISSUE-2',
              },
              {
                id: 'external-ref-2b',
                systemId: 'system-1',
                url: 'https://example.test/issues/3',
                name: 'ISSUE-3',
              },
            ],
            estimates: { 'step-1': { optimistic: 2, realistic: 4, pessimistic: 8 } },
            actuals: { 'step-1': 3 },
            progress: { 'step-1': 'in_progress' },
            measures: {
              token_estimate: { 'step-1': 1200 },
              token_actual: { 'step-1': 900 },
              hours_actual: { 'step-1': 6 },
            },
            dependsOn: [],
            assignees: { 'step-2': 'person-1' },
          },
          {
            ...structuredClone(root),
            id: 'row-3',
            parentId: 'row-1',
            position: 20,
            name: 'Verify release',
            notes: 'Dependency successor',
            teamIds: [],
            tagIds: [],
            serviceIds: [],
            typeIds: [],
            estimates: {},
            actuals: {},
            progress: {},
            measures: {},
            dependsOn: ['row-2'],
            assignees: {},
          },
        );
        const holdingTarget = await source.stores.settings.readTarget(
          { level: 'project', id: holdingProjectId },
          null,
        );
        if (holdingTarget === null) throw new Error('holding project is absent');
        for (const step of document.steps) {
          const defined = await source.stores.stepCatalogue.defineAndBindStep(
            holdingTarget.chain.organizationId,
            {
              id: step.id,
              code: step.code ?? suggestStepCode(step.name, new Set()),
              name: step.name.trim(),
              position: step.position,
              defaultEstimateUnit: step.estimateUnit,
              defaultAllowancePercent: step.allowancePercent,
            },
            {
              bindingId: 'holding-' + step.id,
              scopeKind: 'project',
              scopeId: holdingProjectId,
              workItemTypeId: null,
              position: step.position,
            },
            STAMP,
          );
          if (!defined.ok)
            throw new Error('holding definition refused: ' + JSON.stringify(defined));
        }
        const born = await source.stores.workPackages.createWithSteps(
          workPackageFixture('source-work-package', 'Rows holding file ids', holdingProjectId),
          STAMP,
          { kind: 'legacy' },
        );
        if (typeof born === 'string') throw new Error('holding package refused: ' + born);
        const holdingSteps = await source.stores.workPackages.stepsOf('source-work-package');
        const heldDefinitions = (
          await source.stores.stepCatalogue.readCatalogue(holdingTarget.chain.organizationId)
        )?.definitions;
        if (heldDefinitions === undefined) throw new Error('holding catalogue is absent');
        await source.stores.subtrees.insertSubtree(
          {
            rows: document.workItems.map(({ id, parentId, position, name }) => ({
              id,
              workPackageId: 'source-work-package',
              parentId,
              position,
              name: `Original ${name}`,
              notes: `Original notes ${id}`,
              frozenNumber: null,
              startNoEarlierThan: null,
              startNoEarlierThanReason: null,
              deadline: null,
              factStart: null,
              factEnd: null,
              readiness: null,
              hold: null,
              priority: null,
              serviceTeamId: null,
              serviceId: null,
              maxParallel: 1,
              revision: 0,
              teamIds: [],
            })),
            respaced: [],
            reparented: [],
            estimates: [],
            actuals: [],
            progress: [],
            measures: [],
            demands: [],
            assignments: [],
            dependencies: [],
            removedEstimates: [],
            removedActuals: [],
            removedProgress: [],
            removedMeasures: [],
          },
          STAMP,
        );
        const originals = await source.stores.workItems.listByWorkPackage('source-work-package');

        const imported = await importService(source).import(
          document,
          {
            kind: 'legacy',
            actorId: ACTOR,
          },
          projectId,
          { defineMissing: true },
        );
        if (!imported.ok) throw new Error(`valid import refused at ${JSON.stringify(imported)}`);
        const [rows, steps, estimates, actuals, progress, measures, dependencies, assigned] =
          await Promise.all([
            source.stores.workItems.listByWorkPackage(imported.workPackageId),
            source.stores.workPackages.stepsOf(imported.workPackageId),
            source.stores.estimates.listByWorkPackage(imported.workPackageId),
            source.stores.actuals.listByWorkPackage(imported.workPackageId),
            source.stores.progress.listByWorkPackage(imported.workPackageId),
            source.stores.measures.listByWorkPackage(imported.workPackageId),
            source.stores.dependencies.listByWorkPackage(imported.workPackageId),
            source.stores.directory.assignmentsInWorkPackage(imported.workPackageId),
          ]);
        const importedRoot = rows.find(({ name }) => name === 'Ship');
        const importedLeaf = rows.find(({ name }) => name === 'Build release');
        const importedSuccessor = rows.find(({ name }) => name === 'Verify release');
        if (
          importedRoot === undefined ||
          importedLeaf === undefined ||
          importedSuccessor === undefined
        )
          throw new Error('imported hierarchy is incomplete');
        const build = steps.find(({ name }) => name === 'Build');
        const qa = steps.find(({ name }) => name === 'QA');
        if (build === undefined || qa === undefined)
          throw new Error('imported steps are incomplete');
        const teams = await source.stores.directory.listTeams();
        const tags = await source.stores.directory.listTags();
        const services = await source.stores.directory.listServices();
        const types = await source.stores.directory.listWorkItemTypes();
        const systems = await source.stores.directory.listExternalSystems();
        const people = await source.stores.directory.listPeople();
        const billing = teams.find(({ name }) => name === 'Billing');
        const release = tags.find(({ name }) => name === 'Release');
        const billingApi = services.find(({ name }) => name === 'Billing API');
        const milestone = types.find(({ name }) => name === 'Milestone');
        const tracker = systems.find(({ name }) => name === 'Tracker');
        const kat = people.find(({ name }) => name === 'Kat');
        if (
          billing === undefined ||
          release === undefined ||
          billingApi === undefined ||
          milestone === undefined ||
          tracker === undefined ||
          kat === undefined
        )
          throw new Error('imported directory is incomplete');

        expect(await source.stores.workItems.listByWorkPackage('source-work-package')).toEqual(
          originals,
        );
        expect(imported.workPackageId).not.toBe('source-work-package');
        expect(billing.id).not.toBe('team-1');
        expect(release.id).not.toBe('tag-1');
        expect(billingApi.id).not.toBe('service-1');
        expect(milestone.id).not.toBe('type-1');
        expect(tracker.id).not.toBe('system-1');
        expect(kat.id).not.toBe('person-1');
        expect(rows.map(({ id }) => id)).not.toContain('row-1');
        expect(rows.map(({ id }) => id)).not.toContain('row-2');
        expect(rows.map(({ id }) => id)).not.toContain('row-3');
        expect(steps.map(({ id }) => id)).toEqual(document.steps.map(({ id }) => id));
        expect(await source.stores.workPackages.stepsOf('source-work-package')).toEqual(
          holdingSteps,
        );
        expect(
          (await source.stores.stepCatalogue.readCatalogue(holdingTarget.chain.organizationId))
            ?.definitions,
        ).toEqual(heldDefinitions);
        expect(importedLeaf.externalRefs.map(({ id }) => id)).not.toContain('external-ref-2a');
        expect(importedLeaf.externalRefs.map(({ id }) => id)).not.toContain('external-ref-2b');
        expect(importedRoot).toMatchObject({
          parentId: null,
          position: 10,
          notes: 'Exact parent notes',
          frozenNumber: 'IMPORT-7',
          startNoEarlierThan: '2026-09-14',
          startNoEarlierThanReason: 'Release window',
          deadline: '2026-09-18',
          priority: 2,
          serviceTeamId: billing.id,
          serviceId: billingApi.id,
          maxParallel: 3,
          teamIds: [billing.id],
          tagIds: [release.id],
          serviceIds: [billingApi.id],
          typeIds: [milestone.id],
        });
        expect(importedLeaf).toMatchObject({
          parentId: importedRoot.id,
          position: 10,
          notes: 'Exact leaf notes',
          startNoEarlierThan: '2026-09-15',
          startNoEarlierThanReason: 'Environment opens',
          deadline: '2026-09-17',
          factStart: '2026-09-15',
          factEnd: '2026-09-16',
          priority: 7,
          maxParallel: 2,
          teamIds: [],
          tagIds: [],
          serviceIds: [],
          typeIds: [],
        });
        expect(importedSuccessor.parentId).toBe(importedRoot.id);
        expect(
          importedLeaf.externalRefs.map(({ systemId, url, name }) => ({ systemId, url, name })),
        ).toEqual([
          {
            systemId: tracker.id,
            url: 'https://example.test/issues/2',
            name: 'ISSUE-2',
          },
          {
            systemId: tracker.id,
            url: 'https://example.test/issues/3',
            name: 'ISSUE-3',
          },
        ]);
        expect(estimates).toEqual([
          {
            workItemId: importedLeaf.id,
            stepId: build.id,
            optimistic: 2,
            realistic: 4,
            pessimistic: 8,
          },
        ]);
        expect(actuals).toEqual([
          { workItemId: importedLeaf.id, stepId: build.id, days: 3, recordedAt: STAMP.at },
        ]);
        expect(progress).toEqual([
          {
            workItemId: importedLeaf.id,
            stepId: build.id,
            state: 'in_progress',
            statedAt: STAMP.at,
          },
        ]);
        expect(
          Object.fromEntries(measures.map(({ metric, ...measure }) => [metric, measure])),
        ).toEqual({
          token_estimate: {
            workItemId: importedLeaf.id,
            stepId: build.id,
            value: 1200,
            recordedAt: STAMP.at,
          },
          token_actual: {
            workItemId: importedLeaf.id,
            stepId: build.id,
            value: 900,
            recordedAt: STAMP.at,
          },
          hours_actual: {
            workItemId: importedLeaf.id,
            stepId: build.id,
            value: 6,
            recordedAt: STAMP.at,
          },
        });
        expect(assigned.assignments).toEqual([
          { workItemId: importedLeaf.id, stepId: qa.id, personId: kat.id },
        ]);
        const dependency = dependencies.at(0);
        if (dependency === undefined) throw new Error('imported dependency was not stored');
        expect(dependencies).toEqual([
          {
            id: dependency.id,
            workPackageId: imported.workPackageId,
            predecessorId: importedLeaf.id,
            successorId: importedSuccessor.id,
          },
        ]);
        expect(dependency.id).not.toBe('row-2');
        expect(dependency.id).not.toBe('row-3');
      } finally {
        await source.close();
      }
    });

    it('imports direct blockage facts with both identities remapped and exact time', async () => {
      const source = await ownedSource();
      try {
        const document = planDocumentFixture();
        Reflect.set(document, 'stepBlockages', [
          { workItemId: 'row-1', stepId: 'step-1', blockedAt: -17 },
        ]);
        const imports = importService(source);
        const admitted = await imports.import(
          document,
          { kind: 'legacy', actorId: ACTOR },
          projectId,
          { defineMissing: true },
        );
        expect(admitted.ok).toBe(true);
        if (!admitted.ok) return;
        const rows = await source.stores.workItems.listByWorkPackage(admitted.workPackageId);
        const steps = await source.stores.workPackages.stepsOf(admitted.workPackageId);
        const owner = rows.find(({ name }) => name === 'Ship');
        const step = steps.find(({ name }) => name === 'Build');
        expect(owner).toBeDefined();
        expect(step).toBeDefined();
        if (owner === undefined || step === undefined)
          throw new Error('missing imported owner or step');
        expect(owner.id).not.toBe('row-1');
        expect(step.id).not.toBe('step-1');
        expect(await source.stores.blockages.listByWorkPackage(admitted.workPackageId)).toEqual([
          { workItemId: owner.id, stepId: step.id, blockedAt: -17 },
        ]);
        const exported = await exportDocument(source, admitted.workPackageId);
        expect(exported.stepBlockages).toEqual([
          { workItemId: owner.id, stepId: step.id, blockedAt: -17 },
        ]);
        const classified = await classifyPlanDocument(exported);
        expect(classified.ok).toBe(true);
        if (!classified.ok) return;
        const copied = await imports.import(
          classified.value,
          { kind: 'legacy', actorId: ACTOR },
          projectId,
          { defineMissing: true },
        );
        expect(copied.ok).toBe(true);
        if (!copied.ok) return;
        const copiedFacts = await source.stores.blockages.listByWorkPackage(copied.workPackageId);
        expect(copiedFacts).toHaveLength(1);
        expect(copiedFacts[0]?.blockedAt).toBe(-17);
        expect(copiedFacts[0]?.workItemId).not.toBe(owner.id);
        expect(copiedFacts[0]?.stepId).toBe(step.id);
        await source.stores.blockages.remove(owner.id, step.id, STAMP);
        const unblocked = await exportDocument(source, admitted.workPackageId);
        expect(unblocked.slices).toEqual(exported.slices);
        expect(unblocked.scheduleError).toEqual(exported.scheduleError);
        expect(
          unblocked.workItems.map(({ schedule, dates, status, progress }) => ({
            schedule,
            dates,
            status,
            progress,
          })),
        ).toEqual(
          exported.workItems.map(({ schedule, dates, status, progress }) => ({
            schedule,
            dates,
            status,
            progress,
          })),
        );
      } finally {
        await source.close();
      }
    });

    it('retains an imported direct blockage on a done step without changing progress', async () => {
      const source = await ownedSource();
      try {
        const document = planDocumentFixture();
        const row = document.workItems.at(0);
        if (row === undefined) throw new Error('missing fixture row');
        row.progress = { 'step-1': 'done' };
        document.stepBlockages = [{ workItemId: row.id, stepId: 'step-1', blockedAt: -17 }];
        const imported = await importService(source).import(
          document,
          {
            kind: 'legacy',
            actorId: ACTOR,
          },
          projectId,
          { defineMissing: true },
        );
        if (!imported.ok) throw new Error(`import refused at ${JSON.stringify(imported)}`);
        const exported = await exportDocument(source, imported.workPackageId);
        expect(exported.stepBlockages).toHaveLength(1);
        expect(exported.stepBlockages[0]?.blockedAt).toBe(-17);
        expect(Object.values(exported.workItems[0]?.progress ?? {})).toContain('done');
      } finally {
        await source.close();
      }
    });

    for (const mode of ['refused', 'second-write'] as const) {
      it(`rolls back direct blockage import after ${mode}`, async () => {
        const source = await ownedSource();
        try {
          const document = planDocumentFixture();
          document.stepBlockages = [
            { workItemId: 'row-1', stepId: 'step-1', blockedAt: -17 },
            { workItemId: 'row-1', stepId: 'step-2', blockedAt: 31 },
          ];
          const announcements = recordingBroadcaster();
          let written = 0;
          const uow: UnitOfWork<TransactionalStores> = {
            run: (act) =>
              source.uow.run((scope) =>
                act({
                  stores: {
                    ...scope.stores,
                    blockages: {
                      ...scope.stores.blockages,
                      listByWorkPackage: (id) => scope.stores.blockages.listByWorkPackage(id),
                      listByWorkItems: (id, ids) => scope.stores.blockages.listByWorkItems(id, ids),
                      remove: (owner, step, stamp) =>
                        scope.stores.blockages.remove(owner, step, stamp),
                      moveAll: (from, to, stamp) => scope.stores.blockages.moveAll(from, to, stamp),
                      set: async (fact, stamp) => {
                        written++;
                        if (mode === 'refused') return 'unknown_step';
                        if (written === 2) throw new Error('injected second blockage write');
                        return scope.stores.blockages.set(fact, stamp);
                      },
                    },
                  },
                }),
              ),
          };
          const thrown: unknown = await importService(source, { uow, announcements })
            .import(document, { kind: 'legacy', actorId: ACTOR }, projectId, {
              defineMissing: true,
            })
            .catch((cause: unknown) => cause);
          expect(thrown).toBeInstanceOf(Error);
          expect(String(thrown)).toMatch(
            mode === 'refused' ? /refused its blockage/ : /second blockage write/,
          );
          expect(written).toBe(mode === 'refused' ? 1 : 2);
          expect(await source.stores.workPackages.list()).toEqual([]);
          expect(await source.stores.directory.listTeams()).toEqual([]);
          expect(announcements.published).toEqual([]);
        } finally {
          await source.close();
        }
      });
    }

    for (const fault of [
      { kind: 'refused' } as const,
      { kind: 'thrown', cause: new Error('injected later source failure') } as const,
    ]) {
      it(`rolls back visible admitted writes after a later store ${fault.kind}`, async () => {
        const source = await ownedSource();
        try {
          const admitted = deferred<AdmittedImportState>();
          const release = deferred<undefined>();
          const announcements = recordingBroadcaster();
          const service = importService(source, {
            announcements,
            uow: faultedUnitOfWork(source, fault, admitted, release.promise),
          });
          const settled = service
            .import(planDocumentFixture(), { kind: 'legacy', actorId: ACTOR }, projectId, {
              defineMissing: true,
            })
            .then(
              (outcome) => ({ kind: 'returned' as const, outcome }),
              (cause: unknown) => ({ kind: 'threw' as const, cause }),
            );

          let visible: AdmittedImportState;
          try {
            visible = await Promise.race([
              admitted.promise,
              settled.then((terminal) => {
                if (terminal.kind === 'threw') throw terminal.cause;
                throw new Error(
                  'import settled before its held late write: ' + JSON.stringify(terminal),
                );
              }),
            ]);
          } finally {
            release.resolve(undefined);
            await settled;
          }
          const terminal = await settled;
          expect(visible.rowIds).toHaveLength(1);
          expect(visible.teamId).not.toBe('team-1');
          if (fault.kind === 'refused') {
            expect(terminal).toEqual({
              kind: 'returned',
              outcome: {
                ok: false,
                code: 'source_refused',
                path: 'workItems[0]',
                detail: 'unknown_tag',
              },
            });
          } else {
            expect(terminal).toEqual({ kind: 'threw', cause: fault.cause });
          }
          expect(
            (await source.stores.directory.listTeams()).some(({ name }) => name === 'Billing'),
          ).toBe(false);
          expect(await source.stores.workPackages.findById(visible.workPackageId)).toBeNull();
          expect(await source.stores.workItems.listByWorkPackage(visible.workPackageId)).toEqual(
            [],
          );
          expect(announcements.published).toEqual([]);
        } finally {
          await source.close();
        }
      });
    }

    it('serializes concurrent imports competing for one free solution slug', async () => {
      const source = await ownedSource();
      try {
        const creationHeld = deferred<undefined>();
        const secondStarted = deferred<undefined>();
        const release = deferred<undefined>();
        const service = importService(source, {
          uow: heldSolutionUnitOfWork(source, creationHeld, secondStarted, release.promise),
        });
        const firstDocument = planDocumentFixture();
        firstDocument.settings.name = 'First concurrent import';
        firstDocument.settings.solutionRef = {
          slug: 'shared-free-solution',
          url: 'https://example.test/solutions/first',
        };
        const secondDocument = planDocumentFixture();
        secondDocument.settings.name = 'Second concurrent import';
        secondDocument.settings.solutionRef = {
          slug: 'shared-free-solution',
          url: 'https://example.test/solutions/second',
        };

        const first = service.import(firstDocument, { kind: 'legacy', actorId: ACTOR }, projectId, {
          defineMissing: true,
        });
        let second: ReturnType<ImportService['import']> | undefined;
        try {
          await beforeImportSettles(creationHeld.promise, first, 'current package creation');
          second = service.import(secondDocument, { kind: 'legacy', actorId: ACTOR }, projectId, {
            defineMissing: true,
          });
          await beforeImportSettles(secondStarted.promise, second, 'second writer admission');
        } finally {
          release.resolve(undefined);
          await Promise.allSettled(second === undefined ? [first] : [first, second]);
        }
        const [firstOutcome, secondOutcome] = await Promise.all([first, second]);
        if (!firstOutcome.ok || !secondOutcome.ok)
          throw new Error('valid concurrent import was refused');

        expect(firstOutcome.solutionRef).toBe('kept');
        expect(secondOutcome.solutionRef).toBe('left-off');
        expect(firstOutcome.workPackageId).not.toBe(secondOutcome.workPackageId);
        expect(await source.stores.workPackages.findById(firstOutcome.workPackageId)).toMatchObject(
          {
            name: 'First concurrent import',
            solutionRef: {
              slug: 'shared-free-solution',
              url: 'https://example.test/solutions/first',
            },
          },
        );
        expect(
          await source.stores.workPackages.findById(secondOutcome.workPackageId),
        ).toMatchObject({
          name: 'Second concurrent import',
          solutionRef: null,
        });
      } finally {
        await source.close();
      }
    });

    it('publishes directory, work package, and tree refreshes without writing history', async () => {
      const source = await ownedSource();
      try {
        const existingWorkPackageId = 'existing-subscriber-work-package';
        await source.stores.workPackages.create(
          workPackageFixture(existingWorkPackageId, 'Existing subscriber', projectId),
          [],
          STAMP,
        );
        const published: { workPackageId: string; event: WorkPackageEvent }[] = [];
        const subscriberReads: string[][] = [];
        const announcements: Broadcaster = {
          async publish(workPackageId, event) {
            published.push({ workPackageId, event });
            if (workPackageId === existingWorkPackageId && event.type === 'directory_changed') {
              subscriberReads.push(
                (await source.stores.directory.listTeams()).map(({ name }) => name),
              );
            }
          },
          latestSeq: () => Promise.resolve(-1),
        };

        const imported = await importService(source, { announcements }).import(
          planDocumentFixture(),
          { kind: 'legacy', actorId: ACTOR },
          projectId,
          { defineMissing: true },
        );
        if (!imported.ok) throw new Error(`valid import refused at ${JSON.stringify(imported)}`);

        expect(subscriberReads).toEqual([['Billing']]);
        expect(
          published
            .filter(({ workPackageId }) => workPackageId === imported.workPackageId)
            .map(({ event }) => event.type),
        ).toEqual(['directory_changed', 'work_package_settings_changed', 'tree_replaced']);
        expect(
          published.find(
            ({ workPackageId, event }) =>
              workPackageId === imported.workPackageId &&
              event.type === 'work_package_settings_changed',
          ),
        ).toEqual({
          workPackageId: imported.workPackageId,
          event: {
            type: 'work_package_settings_changed',
            optimizationEnabled: false,
            scheduleEngine: 'fast',
            scheduleObjective: 'pri',
          },
        });
        const tree = published.find(
          ({ workPackageId, event }) =>
            workPackageId === imported.workPackageId && event.type === 'tree_replaced',
        );
        if (tree?.event.type !== 'tree_replaced')
          throw new Error('import did not announce its tree');
        expect(tree.event.workItems.map(({ name }) => name)).toEqual(['Ship']);
        // Nothing on the account's own stack, nor on an agent person's: an
        // import journals on no undo stack at all.
        for (const personId of [null, 'import-agent'])
          expect(
            await source.stores.journal.entriesFor({
              workPackageId: imported.workPackageId,
              userId: ACTOR,
              personId,
            }),
          ).toEqual([]);
        expect(await source.stores.planEvents.listFor(imported.workPackageId, {})).toEqual([]);
      } finally {
        await source.close();
      }
    });

    it('releases admission before a held publisher settles', async () => {
      const source = await ownedSource();
      try {
        const publishing = deferred<undefined>();
        const release = deferred<undefined>();
        const announcements = heldBroadcaster(publishing, release.promise);
        const importing = importService(source, { announcements }).import(
          planDocumentFixture(),
          {
            kind: 'legacy',
            actorId: ACTOR,
          },
          projectId,
          { defineMissing: true },
        );
        try {
          await beforeImportSettles(publishing.promise, importing, 'post-commit publication');
          const ordinary = source.uow.run(async (scope) => {
            await scope.stores.workPackages.create(
              workPackageFixture('ordinary-work-package', 'Ordinary write', projectId),
              [],
              STAMP,
            );
            return { commit: true, value: undefined };
          });
          await ordinary;
          expect(await source.stores.workPackages.findById('ordinary-work-package')).not.toBeNull();
        } finally {
          release.resolve(undefined);
          await Promise.allSettled([importing]);
        }
        const imported = await importing;
        expect(imported.ok).toBe(true);
      } finally {
        await source.close();
      }
    });

    it.each([
      [1, ['discover', 'build', 'verify']],
      [2, ['discover', 'build', 'verify']],
      [3, ['discover', 'impl', 'verify']],
    ] as const)(
      'round trips a version-%d file’s step codes, suggesting those it does not keep',
      async (version, codes) => {
        const source = await ownedSource();
        try {
          const file: unknown = structuredClone(roundTripFixture());
          const header: unknown = Reflect.get(file as object, 'document');
          Reflect.set(header as object, 'version', version);
          if (version === 3)
            Reflect.set(file as object, 'typedDependencies', [
              {
                id: 'ignored',
                predecessor: { scope: 'node', workItem: 'absent', step: 'absent' },
                successor: { scope: 'whole', workItem: 'absent' },
                type: 'SS',
              },
            ]);
          if (version === 1)
            for (const step of Reflect.get(file as object, 'steps') as object[])
              Reflect.deleteProperty(step, 'allowancePercent');
          const classified = await classifyPlanDocument(file);
          if (!classified.ok) throw new Error(`version ${String(version)} refused`);

          const imported = await importService(source).import(
            classified.value,
            {
              kind: 'legacy',
              actorId: ACTOR,
            },
            projectId,
            { defineMissing: true },
          );
          if (!imported.ok) throw new Error(`import refused at ${JSON.stringify(imported)}`);
          const exported = await exportDocument(source, imported.workPackageId);

          expect(exported.document.version).toBe(15);
          expect(exported.typedDependencies).toEqual([]);
          expect(exported.steps.map(({ name, code }) => [name, code])).toEqual([
            ['Discover', codes[0]],
            ['Build', codes[1]],
            ['Verify', codes[2]],
          ]);
          // The copy's nodes follow its own work item and step IDs.
          const stepIds = new Set(exported.steps.map(({ id }) => id));
          const rowIds = new Set(exported.workItems.map(({ id }) => id));
          for (const node of exported.stepNodes) {
            expect(stepIds.has(node.stepId) && rowIds.has(node.workItemId)).toBe(true);
            expect(node.id).toBe(`sn1.${node.workItemId}.${node.stepId}`);
          }
          expect(exported.stepNodes.length).toBeGreaterThan(0);
        } finally {
          await source.close();
        }
      },
    );

    it('round trips SS and FF step links and a legacy link with fresh identities, including parallel FS step links', async () => {
      const source = await ownedSource();
      try {
        const file = roundTripFixture();
        file.document.version = 5;
        Reflect.set(file, 'typedDependencies', [
          {
            id: 'node-link',
            predecessor: { scope: 'node', workItem: 'row-build', step: 'step-build' },
            successor: { scope: 'node', workItem: 'row-verify', step: 'step-verify' },
            type: 'SS',
          },
          {
            id: 'whole-link',
            predecessor: { scope: 'whole', workItem: 'row-build' },
            successor: { scope: 'whole', workItem: 'row-verify' },
            type: 'FF',
          },
          ...['step-build', 'step-verify'].map((step) => ({
            id: 'fs-' + step,
            predecessor: { scope: 'node', workItem: 'row-build', step },
            successor: { scope: 'node', workItem: 'row-verify', step },
            type: 'FS',
          })),
        ]);
        const classified = await classifyPlanDocument(file);
        if (!classified.ok) throw new Error(`classification refused at ${classified.path}`);
        const imported = await importService(source).import(
          classified.value,
          {
            kind: 'legacy',
            actorId: ACTOR,
          },
          projectId,
          { defineMissing: true },
        );
        if (!imported.ok) throw new Error(`import refused at ${JSON.stringify(imported)}`);
        const exported = await exportDocument(source, imported.workPackageId);
        const build = exported.workItems.find(({ name }) => name === 'Build release');
        const verify = exported.workItems.find(({ name }) => name === 'Verify release');
        const buildStep = exported.steps.find(({ code }) => code === 'impl');
        const verifyStep = exported.steps.find(({ code }) => code === 'verify');
        if (
          build === undefined ||
          verify === undefined ||
          buildStep === undefined ||
          verifyStep === undefined
        )
          throw new Error('round-trip relationship references disappeared');
        expect(exported.document.version).toBe(15);
        expect(exported.typedDependencies).toHaveLength(4);
        expect(new Set(exported.typedDependencies.map(({ id }) => id)).size).toBe(4);
        const links = exported.typedDependencies.map(({ predecessor, successor, type }) => ({
          predecessor,
          successor,
          type,
        }));
        expect(links.filter(({ type }) => type !== 'FS')).toEqual([
          {
            predecessor: { scope: 'node', workItem: build.id, step: buildStep.id },
            successor: { scope: 'node', workItem: verify.id, step: verifyStep.id },
            type: 'SS',
          },
          {
            predecessor: { scope: 'whole', workItem: build.id },
            successor: { scope: 'whole', workItem: verify.id },
            type: 'FF',
          },
        ]);
        for (const step of [buildStep.id, verifyStep.id]) {
          expect(links).toContainEqual({
            predecessor: { scope: 'node', workItem: build.id, step },
            successor: { scope: 'node', workItem: verify.id, step },
            type: 'FS',
          });
        }
        const originalIds = ['node-link', 'whole-link', 'fs-step-build', 'fs-step-verify'];
        for (const link of exported.typedDependencies) expect(originalIds).not.toContain(link.id);
        expect(verify.dependsOn).toContain(build.id);
        expect(exported.settings.depReach).toBe('anchor-slice');
      } finally {
        await source.close();
      }
    });

    it('round-trips a version-6 readiness and hold, and reads a version-5 file with neither', async () => {
      const source = await ownedSource();
      try {
        const file = roundTripFixture();
        file.document.version = 6;
        const leaf = file.workItems.find(
          (row) => !file.workItems.some((child) => child.parentId === row.id),
        );
        if (leaf === undefined) throw new Error('round-trip fixture has no leaf');
        Reflect.set(leaf, 'readiness', 'ready');
        Reflect.set(leaf, 'hold', 'blocked');
        const classified = await classifyPlanDocument(file);
        if (!classified.ok) throw new Error(`classification refused at ${classified.path}`);
        const imported = await importService(source).import(
          classified.value,
          {
            kind: 'legacy',
            actorId: ACTOR,
          },
          projectId,
          { defineMissing: true },
        );
        if (!imported.ok) throw new Error(`import refused at ${JSON.stringify(imported)}`);
        const exported = await exportDocument(source, imported.workPackageId);
        expect(exported.workItems.find(({ name }) => name === leaf.name)).toMatchObject({
          readiness: 'ready',
          hold: 'blocked',
        });

        file.document.version = 5;
        const older = await classifyPlanDocument(file);
        if (!older.ok) throw new Error(`version 5 refused at ${older.path}`);
        expect(
          older.value.workItems.every(({ readiness, hold }) => readiness === null && hold === null),
        ).toBe(true);
      } finally {
        await source.close();
      }
    });

    it('re-imports its own export of a leaf held and then marked done (add-work-item-statuses)', async () => {
      const source = await ownedSource();
      try {
        const service = importService(source);
        const file = roundTripFixture();
        file.settings.restricted = false;
        file.document.version = 6;
        const leaf = file.workItems.find(
          (row) => !file.workItems.some((child) => child.parentId === row.id),
        );
        if (leaf === undefined) throw new Error('round-trip fixture has no leaf');
        Reflect.set(leaf, 'hold', 'on_hold');
        const classified = await classifyPlanDocument(file);
        if (!classified.ok) throw new Error(`classification refused at ${classified.path}`);
        const imported = await service.import(
          classified.value,
          {
            kind: 'legacy',
            actorId: ACTOR,
          },
          projectId,
          { defineMissing: true },
        );
        if (!imported.ok) throw new Error(`import refused at ${JSON.stringify(imported)}`);

        const graph = servicesOver(source.stores, {
          dependencyContext: createLocalDependencyContext(source.stores),
          admission: LEGACY_EDIT_ADMISSION,
          clock: clockOf({ now: () => STAMP.at, newId: () => crypto.randomUUID() }),
          broadcast: recordingBroadcaster(),
          scheduler: fastScheduler,
        });
        const tree = await graph.workItems.tree(imported.workPackageId);
        if (tree === null || 'kind' in tree) throw new Error('imported work package has no tree');
        const held = tree.workItems.find(({ name }) => name === leaf.name);
        if (held === undefined) throw new Error('imported leaf is missing');
        for (const step of tree.steps) {
          const marked = await graph.workItems.setProgress(held.id, ACTOR, step.id, 'done');
          if (!marked.ok) throw new Error(`cannot mark ${step.id} done`);
        }

        const exported = await exportDocument(source, imported.workPackageId);
        expect(exported.workItems.find(({ name }) => name === leaf.name)).toMatchObject({
          hold: 'on_hold',
        });
        const again = await classifyPlanDocument(exported);
        expect(again.ok).toBe(true);
        if (!again.ok) return;
        const reimported = await service.import(
          again.value,
          {
            kind: 'legacy',
            actorId: ACTOR,
          },
          projectId,
          { defineMissing: true },
        );
        if (!reimported.ok) throw new Error(`re-import refused at ${JSON.stringify(reimported)}`);
        const reread = await graph.workItems.tree(reimported.workPackageId);
        if (reread === null || 'kind' in reread)
          throw new Error('re-imported work package has no tree');
        expect(reread.workItems.find(({ name }) => name === leaf.name)).toMatchObject({
          status: 'done',
          hold: 'on_hold',
        });
      } finally {
        await source.close();
      }
    });

    it('refuses a missing typed step before any work package write', async () => {
      const source = await ownedSource();
      try {
        const file = roundTripFixture();
        file.document.version = 4;
        Reflect.set(file, 'typedDependencies', [
          {
            id: 'missing-step',
            predecessor: { scope: 'node', workItem: 'row-build', step: 'absent' },
            successor: { scope: 'whole', workItem: 'row-verify' },
            type: 'FS',
          },
        ]);
        const before = await source.stores.workPackages.list();
        const classified = await classifyPlanDocument(file);
        if (!classified.ok) throw new Error(`classification refused at ${classified.path}`);
        expect(
          await importService(source).import(
            classified.value,
            { kind: 'legacy', actorId: ACTOR },
            projectId,
          ),
        ).toMatchObject({
          ok: false,
          code: 'invalid_typed_dependency',
          path: 'typedDependencies[0].predecessor.step',
        });
        expect(await source.stores.workPackages.list()).toEqual(before);
      } finally {
        await source.close();
      }
    });

    it('refuses a shuffled-step relationship cyclic in position order before writing', async () => {
      const source = await ownedSource();
      try {
        const file = roundTripFixture();
        file.document.version = 4;
        const verify = file.workItems.find(({ id }) => id === 'row-verify');
        if (verify === undefined) throw new Error('fixture verification leaf disappeared');
        verify.dependsOn = [];
        file.steps.reverse();
        Reflect.set(file, 'typedDependencies', [
          {
            id: 'backward-step',
            predecessor: { scope: 'node', workItem: 'row-build', step: 'step-verify' },
            successor: { scope: 'node', workItem: 'row-build', step: 'step-build' },
            type: 'FS',
          },
        ]);
        const before = await source.stores.workPackages.list();
        const classified = await classifyPlanDocument(file);
        if (!classified.ok) throw new Error(`classification refused at ${classified.path}`);

        expect(
          await importService(source).import(
            classified.value,
            { kind: 'legacy', actorId: ACTOR },
            projectId,
            { defineMissing: true },
          ),
        ).toMatchObject({
          ok: false,
          code: 'invalid_typed_dependency',
          path: 'typedDependencies[0]',
          detail: 'cycle',
        });
        expect(await source.stores.workPackages.list()).toEqual(before);
      } finally {
        await source.close();
      }
    });

    it('imports a shuffled-step relationship valid in position order', async () => {
      const source = await ownedSource();
      try {
        const file = roundTripFixture();
        file.document.version = 4;
        const verify = file.workItems.find(({ id }) => id === 'row-verify');
        if (verify === undefined) throw new Error('fixture verification leaf disappeared');
        verify.dependsOn = [];
        file.steps.reverse();
        Reflect.set(file, 'typedDependencies', [
          {
            id: 'forward-step',
            predecessor: { scope: 'node', workItem: 'row-build', step: 'step-build' },
            successor: { scope: 'node', workItem: 'row-build', step: 'step-verify' },
            type: 'FS',
          },
        ]);
        const classified = await classifyPlanDocument(file);
        if (!classified.ok) throw new Error(`classification refused at ${classified.path}`);

        const imported = await importService(source).import(
          classified.value,
          {
            kind: 'legacy',
            actorId: ACTOR,
          },
          projectId,
          { defineMissing: true },
        );
        if (!imported.ok) throw new Error(`import refused at ${JSON.stringify(imported)}`);
        expect(
          (await exportDocument(source, imported.workPackageId)).typedDependencies,
        ).toHaveLength(1);
      } finally {
        await source.close();
      }
    });

    it('imports distinct relationships whose work-item and step IDs share a delimiter spelling', async () => {
      const source = await ownedSource();
      try {
        const file = roundTripFixture();
        file.document.version = 4;
        const first = file.workItems.find(({ id }) => id === 'row-build');
        const target = file.workItems.find(({ id }) => id === 'row-verify');
        if (first === undefined || target === undefined)
          throw new Error('fixture leaves disappeared');
        first.id = 'a:b';
        target.dependsOn = [];
        file.workItems.push({ ...structuredClone(target), id: 'a', position: 30, name: 'Other' });
        file.steps.push(
          {
            estimateUnit: 'workdays' as const,
            id: 'c',
            name: 'C',
            position: 80,
            allowancePercent: 0,
            code: 'c',
          },
          {
            estimateUnit: 'workdays' as const,
            id: 'b:c',
            name: 'BC',
            position: 90,
            allowancePercent: 0,
            code: 'bc',
          },
        );
        Reflect.set(file, 'typedDependencies', [
          {
            id: 'first',
            predecessor: { scope: 'node', workItem: 'a:b', step: 'c' },
            successor: { scope: 'whole', workItem: 'row-verify' },
            type: 'FS',
          },
          {
            id: 'second',
            predecessor: { scope: 'node', workItem: 'a', step: 'b:c' },
            successor: { scope: 'whole', workItem: 'row-verify' },
            type: 'FS',
          },
        ]);
        const classified = await classifyPlanDocument(file);
        if (!classified.ok) throw new Error(`classification refused at ${classified.path}`);

        const imported = await importService(source).import(
          classified.value,
          {
            kind: 'legacy',
            actorId: ACTOR,
          },
          projectId,
          { defineMissing: true },
        );
        if (!imported.ok)
          throw new Error(
            `import refused at ${JSON.stringify(imported)}: ${JSON.stringify(imported)}`,
          );
        expect(
          (await exportDocument(source, imported.workPackageId)).typedDependencies,
        ).toHaveLength(2);
      } finally {
        await source.close();
      }
    });

    it.each([
      [
        'unknown scope',
        {
          id: 'bad',
          predecessor: { scope: 'elsewhere', workItem: 'row-build' },
          successor: { scope: 'whole', workItem: 'row-verify' },
          type: 'FS',
        },
      ],
      [
        'unknown type',
        {
          id: 'bad',
          predecessor: { scope: 'whole', workItem: 'row-build' },
          successor: { scope: 'whole', workItem: 'row-verify' },
          type: 'SS',
        },
      ],
      [
        'version-5 SF type',
        {
          id: 'bad',
          predecessor: { scope: 'whole', workItem: 'row-build' },
          successor: { scope: 'whole', workItem: 'row-verify' },
          type: 'SF',
        },
      ],
      [
        'unknown work item',
        {
          id: 'bad',
          predecessor: { scope: 'whole', workItem: 'absent' },
          successor: { scope: 'whole', workItem: 'row-verify' },
          type: 'FS',
        },
      ],
      [
        'node on parent',
        {
          id: 'bad',
          predecessor: { scope: 'node', workItem: 'row-1', step: 'step-build' },
          successor: { scope: 'whole', workItem: 'row-verify' },
          type: 'FS',
        },
      ],
      [
        'descendant step on leaf',
        {
          id: 'bad',
          predecessor: { scope: 'descendant-step', workItem: 'row-build', step: 'step-build' },
          successor: { scope: 'whole', workItem: 'row-verify' },
          type: 'FS',
        },
      ],
      [
        'duplicate relationship',
        {
          id: 'bad',
          predecessor: { scope: 'whole', workItem: 'row-build' },
          successor: { scope: 'whole', workItem: 'row-verify' },
          type: 'FS',
        },
      ],
      [
        'combined cycle',
        {
          id: 'bad',
          predecessor: { scope: 'whole', workItem: 'row-verify' },
          successor: { scope: 'whole', workItem: 'row-build' },
          type: 'FS',
        },
      ],
      [
        'self node',
        {
          id: 'bad',
          predecessor: { scope: 'node', workItem: 'row-build', step: 'step-build' },
          successor: { scope: 'node', workItem: 'row-build', step: 'step-build' },
          type: 'FS',
        },
      ],
    ] as const)('refuses a %s without a partial plan write', async (fault, relationship) => {
      const source = await ownedSource();
      try {
        const file = roundTripFixture();
        file.document.version = fault === 'version-5 SF type' ? 5 : 4;
        Reflect.set(
          file,
          'typedDependencies',
          fault === 'duplicate relationship'
            ? [relationship, { ...relationship, id: 'also-bad' }]
            : [relationship],
        );
        const before = await source.stores.workPackages.list();
        const classified = await classifyPlanDocument(file);
        const refusal = classified.ok
          ? await importService(source).import(
              classified.value,
              { kind: 'legacy', actorId: ACTOR },
              projectId,
              { defineMissing: true },
            )
          : classified;
        expect(refusal).toMatchObject({ ok: false, code: 'invalid_typed_dependency' });
        if (fault === 'version-5 SF type')
          expect(refusal).toMatchObject({ path: 'typedDependencies[0].type' });
        expect(await source.stores.workPackages.list()).toEqual(before);
      } finally {
        await source.close();
      }
    });

    it('refuses a version-3 file with a duplicate step code, writing no work package', async () => {
      const source = await ownedSource();
      try {
        const before = await source.stores.workPackages.list();
        const duplicated = roundTripFixture();
        const verify = duplicated.steps.at(2);
        if (verify === undefined) throw new Error('round-trip fixture lacks its third step');
        verify.code = 'impl';

        const refused = await importService(source).import(
          duplicated,
          {
            kind: 'legacy',
            actorId: ACTOR,
          },
          projectId,
        );

        expect(refused).toMatchObject({
          ok: false,
          code: 'invalid_body',
          path: 'steps[2].code',
          detail: 'impl',
        });
        expect(await source.stores.workPackages.list()).toEqual(before);
      } finally {
        await source.close();
      }
    });

    it('round-trips resources, their capacities and demands (wbs-resources)', async () => {
      const source = await ownedSource();
      try {
        const service = importService(source);
        const file = roundTripFixture();
        file.document.version = 10;
        file.directory.resources = [
          { id: 'res-ram', name: 'h2puni ram', kind: 'divisible', unitLabel: 'GB' },
          { id: 'res-stage', name: 'staging', kind: 'exclusive', unitLabel: 'env' },
        ];
        file.resourceCapacities = [
          { resourceId: 'res-ram', units: 32 },
          { resourceId: 'res-stage', units: 0 },
        ];
        // The parent's demand travels as stated and charges nothing: demands are not inherited.
        file.demands = [
          { workItemId: 'row-1', resourceId: 'res-ram', units: 2 },
          { workItemId: 'row-build', resourceId: 'res-ram', units: 4 },
          { workItemId: 'row-verify', resourceId: 'res-stage', units: 1 },
        ];
        const imported = await service.import(
          file,
          {
            kind: 'legacy',
            actorId: ACTOR,
          },
          projectId,
          { defineMissing: true },
        );
        if (!imported.ok) throw new Error(`import refused at ${JSON.stringify(imported)}`);
        const exported = await exportDocument(source, imported.workPackageId);
        const resourceName = new Map(
          exported.directory.resources.map(({ id, name }) => [id, name]),
        );
        const rowName = new Map(exported.workItems.map(({ id, name }) => [id, name]));
        expect(exported.document.version).toBe(15);
        expect(
          exported.directory.resources.map(({ name, kind, unitLabel }) => ({
            name,
            kind,
            unitLabel,
          })),
        ).toEqual([
          { name: 'h2puni ram', kind: 'divisible', unitLabel: 'GB' },
          { name: 'staging', kind: 'exclusive', unitLabel: 'env' },
        ]);
        expect(
          exported.resourceCapacities
            .map(({ resourceId, units }) => ({ resource: resourceName.get(resourceId), units }))
            .sort((left, right) => String(left.resource).localeCompare(String(right.resource))),
        ).toEqual([
          { resource: 'h2puni ram', units: 32 },
          { resource: 'staging', units: 0 },
        ]);
        expect(
          exported.demands
            .map(({ workItemId, resourceId, units }) => ({
              row: rowName.get(workItemId),
              resource: resourceName.get(resourceId),
              units,
            }))
            .sort((left, right) => String(left.row).localeCompare(String(right.row))),
        ).toEqual([
          { row: 'Build release', resource: 'h2puni ram', units: 4 },
          { row: 'Release', resource: 'h2puni ram', units: 2 },
          { row: 'Verify release', resource: 'staging', units: 1 },
        ]);
        // A second import of the export reuses both resources by name.
        const again = await service.import(
          await exportWorkPackage(source, imported.workPackageId),
          { kind: 'legacy', actorId: ACTOR },
          projectId,
          { defineMissing: true },
        );
        if (!again.ok) throw new Error(`re-import refused at ${JSON.stringify(again)}`);
        expect((await source.stores.directory.listResources()).map(({ name }) => name)).toEqual([
          'h2puni ram',
          'staging',
        ]);
      } finally {
        await source.close();
      }
    });

    it('refuses a resource the directory holds under another kind, writing no work package', async () => {
      const source = await ownedSource();
      try {
        await source.stores.directory.addResource(
          { id: 'held-stage', name: 'staging', kind: 'divisible', unitLabel: 'env' },
          STAMP,
        );
        const before = await source.stores.workPackages.list();
        const file = roundTripFixture();
        file.document.version = 10;
        file.directory.resources = [
          { id: 'res-stage', name: 'staging', kind: 'exclusive', unitLabel: 'env' },
        ];
        file.demands = [{ workItemId: 'row-verify', resourceId: 'res-stage', units: 1 }];

        const refused = await importService(source).import(
          file,
          {
            kind: 'legacy',
            actorId: ACTOR,
          },
          projectId,
          { defineMissing: true },
        );

        expect(refused).toEqual({
          ok: false,
          code: 'source_refused',
          path: 'directory.resources[0].kind',
          detail: 'kind_is_immutable',
        });
        expect(await source.stores.workPackages.list()).toEqual(before);
      } finally {
        await source.close();
      }
    });

    /** The file at version 11 with a tokens trio, two budgets and a factor of 2.5. */
    function measuredFixture(): PlanDocumentImport {
      const file = roundTripFixture();
      file.document.version = 11;
      file.settings.budgetFactor = 2.5;
      file.measureDefinitions = SEEDED_MEASURE_DEFINITIONS.filter(({ key }) =>
        ['tokens', 'agent_minutes'].includes(key),
      ).map((each) => ({ ...each }));
      // On the leaf without the legacy token estimate, which `row-build` holds
      // and which travels as its single-point trio (design D28).
      file.measureEstimates = [
        {
          workItemId: 'row-verify',
          stepId: 'step-verify',
          measure: 'tokens',
          optimistic: 100,
          realistic: 200,
          pessimistic: 600,
          basis: null,
        },
      ];
      file.budgets = [
        {
          workItemId: 'row-1',
          measure: 'tokens',
          cap: 5000,
          policy: 'strict',
          holdPerAttempt: 300,
        },
        {
          workItemId: 'row-build',
          measure: 'agent_minutes',
          cap: 120,
          policy: 'advisory',
          holdPerAttempt: null,
        },
      ];
      return file;
    }

    async function setDestinationFactor(source: TSource, factor: number) {
      const target = await source.stores.settings.readTarget(
        { level: 'project', id: projectId },
        null,
      );
      if (target === null) throw new Error('actual import destination project is absent');
      expect(
        await source.stores.settings.write(target, { key: 'budgetFactor', value: factor }, STAMP),
      ).toEqual({ ok: true });
      return target;
    }

    it('round-trips a version-11 plan’s trios, budgets and factor byte for byte (wbs-measure-budgets)', async () => {
      const source = await ownedSource();
      try {
        await setDestinationFactor(source, 2.5);
        const service = importService(source);
        const imported = await service.import(
          measuredFixture(),
          {
            kind: 'legacy',
            actorId: ACTOR,
          },
          projectId,
          { defineMissing: true },
        );
        if (!imported.ok) throw new Error(`import refused: ${JSON.stringify(imported)}`);
        const first = await exportWorkPackage(source, imported.workPackageId);
        const again = await service.import(first, { kind: 'legacy', actorId: ACTOR }, projectId, {
          defineMissing: true,
        });
        if (!again.ok) throw new Error(`re-import refused: ${JSON.stringify(again)}`);
        const second = await exportWorkPackage(source, again.workPackageId);
        const rowName = new Map(first.workItems.map(({ id, name }) => [id, name]));
        expect({
          version: first.document.version,
          factor: first.settings.budgetFactor,
          definitions: first.measureDefinitions.map(({ key }) => key),
          trios: first.measureEstimates.map(({ workItemId, measure, pessimistic }) => ({
            row: rowName.get(workItemId),
            measure,
            pessimistic,
          })),
          budgets: first.budgets.map(({ workItemId, measure, cap, policy, holdPerAttempt }) => ({
            row: rowName.get(workItemId),
            measure,
            cap,
            policy,
            holdPerAttempt,
          })),
        }).toEqual({
          version: 15,
          factor: 2.5,
          definitions: ['tokens', 'agent_minutes'],
          // The single-point trio stays `row-build`'s legacy token estimate.
          trios: [{ row: 'Verify release', measure: 'tokens', pessimistic: 600 }],
          budgets: [
            { row: 'Release', measure: 'tokens', cap: 5000, policy: 'strict', holdPerAttempt: 300 },
            {
              row: 'Build release',
              measure: 'agent_minutes',
              cap: 120,
              policy: 'advisory',
              holdPerAttempt: null,
            },
          ],
        });
        expect(JSON.stringify(authoredSnapshot(second))).toBe(
          JSON.stringify(authoredSnapshot(first)),
        );
      } finally {
        await source.close();
      }
    });

    it('imports a defined measure into its actual legacy organization and refuses incompatible shapes without writes', async () => {
      const source = await ownedSource();
      try {
        await setDestinationFactor(source, 2.5);
        const before = await source.stores.workPackages.list();
        const service = importService(source);
        const defined = measuredFixture();
        defined.measureDefinitions.push({
          key: 'gpu_minutes',
          name: 'GPU minutes',
          unit: 'minutes',
          kind: 'duration',
          scale: 'integer',
          threePoint: true,
          showByDefault: false,
          schedulesWork: false,
          derived: false,
          order: 6,
          currency: null,
        });
        defined.budgets.push({
          workItemId: 'row-1',
          measure: 'gpu_minutes',
          cap: 10,
          policy: 'advisory',
          holdPerAttempt: null,
        });
        const reshaped = measuredFixture();
        const tokens = reshaped.measureDefinitions.at(0);
        if (tokens === undefined) throw new Error('measured fixture lost its tokens definition');
        tokens.unit = 'kilotokens';

        // Historical unknown_measure control assumed an unowned destination. The explicit parent now names the actual legacy organization.
        const imported = await service.import(
          defined,
          { kind: 'legacy', actorId: ACTOR },
          projectId,
          { defineMissing: true },
        );
        expect(imported.ok).toBe(true);
        if (!imported.ok)
          throw new Error('defined measure import refused: ' + JSON.stringify(imported));
        const definitions = await source.stores.measures.definitionsFor(imported.workPackageId);
        if (definitions === null)
          throw new Error('actual legacy organization has no definition catalog');
        const storedDefinition = definitions.find((definition) => definition.key === 'gpu_minutes');
        expect(storedDefinition).toBeDefined();
        if (storedDefinition === undefined) throw new Error('new measure definition disappeared');
        const { id: definitionId, ...definitionFields } = storedDefinition;
        expect(definitionId.length).toBeGreaterThan(0);
        expect(definitionFields).toEqual(defined.measureDefinitions[2]);
        const exported = await exportDocument(source, imported.workPackageId);
        const anyWorkItemId: unknown = expect.any(String);
        expect(exported.budgets).toContainEqual<unknown>({
          workItemId: anyWorkItemId,
          measure: 'gpu_minutes',
          cap: 10,
          policy: 'advisory',
          holdPerAttempt: null,
        });
        const afterSuccess = structuredClone(await source.stores.workPackages.list());
        const definitionsAfterSuccess = structuredClone(definitions);
        expect(afterSuccess).toHaveLength(before.length + 1);
        expect(
          await service.import(reshaped, { kind: 'legacy', actorId: ACTOR }, projectId, {
            defineMissing: true,
          }),
        ).toEqual({
          ok: false,
          code: 'source_refused',
          path: 'measureDefinitions[0].unit',
          detail: 'measure_shape_mismatch',
        });
        expect(await source.stores.workPackages.list()).toEqual(afterSuccess);
        expect(await source.stores.measures.definitionsFor(imported.workPackageId)).toEqual(
          definitionsAfterSuccess,
        );
      } finally {
        await source.close();
      }
    });

    for (const mode of ['equal', 'mismatched'] as const) {
      it(`preserves actual destination settings and sibling for ${mode} version-11 factor`, async () => {
        const source = await ownedSource();
        let primary: { cause: unknown } | null = null;
        try {
          const target = await setDestinationFactor(source, 2.5);
          const organization = await source.stores.settings.readTarget(
            { level: 'organization', id: target.chain.organizationId },
            null,
          );
          if (organization === null)
            throw new Error('actual import destination organization is absent');
          // Populate the destination catalogue before this factor-only observation;
          // new bindings would legitimately advance the sibling revision.
          for (const [index, step] of measuredFixture().steps.entries()) {
            const code = step.code ?? suggestStepCode(step.name, new Set());
            const defined = await source.stores.stepCatalogue.defineAndBindStep(
              target.chain.organizationId,
              {
                id: 'factor-definition-' + String(index),
                code,
                name: step.name,
                position: step.position,
                defaultEstimateUnit: step.estimateUnit,
                defaultAllowancePercent: step.allowancePercent,
              },
              {
                bindingId: 'factor-binding-' + String(index),
                scopeKind: 'project',
                scopeId: projectId,
                workItemTypeId: null,
                position: (index + 1) * 10,
              },
              STAMP,
            );
            if (!defined.ok)
              throw new Error('factor fixture catalogue refused: ' + JSON.stringify(defined));
          }
          const siblingId = 'factor-sibling';
          await source.stores.workPackages.create(
            workPackageFixture(siblingId, 'Factor sibling', projectId),
            [],
            STAMP,
          );
          const sibling = await source.stores.workPackages.findById(siblingId);
          if (sibling === null) throw new Error('actual import destination sibling is absent');
          expect(sibling.budgetFactor).toBe(2.5);
          const projectBefore = structuredClone(await source.stores.settings.capture(target));
          const organizationBefore = structuredClone(
            await source.stores.settings.capture(organization),
          );
          const packagesBefore = structuredClone(await source.stores.workPackages.list());
          expect(projectBefore.values.filter(({ key }) => key === 'budgetFactor')).toEqual([
            { scope: { level: 'project', id: projectId }, key: 'budgetFactor', value: 2.5 },
          ]);
          const writes: RecordedSettingWrite[] = [];
          const announcements = recordingBroadcaster();
          const document = measuredFixture();
          document.settings.budgetFactor = mode === 'equal' ? 2.5 : 3.5;
          const imported = await importService(source, {
            uow: recordingSettingsWrites(source, writes),
            announcements,
          }).import(document, { kind: 'legacy', actorId: ACTOR }, projectId, {
            defineMissing: true,
          });
          if (mode === 'mismatched') {
            expect(imported).toEqual({
              ok: false,
              code: 'import_settings_conflict',
              key: 'budgetFactor',
            });
            expect(await source.stores.workPackages.list()).toEqual(packagesBefore);
            expect(announcements.published).toEqual([]);
          } else {
            expect(imported.ok).toBe(true);
            if (!imported.ok)
              throw new Error('equal factor import refused: ' + JSON.stringify(imported));
            const importedPackage = await source.stores.workPackages.findById(
              imported.workPackageId,
            );
            if (importedPackage === null) throw new Error('equal factor import package is absent');
            expect(importedPackage.budgetFactor).toBe(2.5);
            expect(await source.stores.workPackages.list()).toHaveLength(packagesBefore.length + 1);
            const importedTarget = await source.stores.settings.readTarget(
              { level: 'work_package', id: imported.workPackageId },
              target.chain.organizationId,
            );
            if (importedTarget === null) throw new Error('equal factor import target is absent');
            expect(
              (await source.stores.settings.capture(importedTarget)).values.filter(
                ({ key }) => key === 'budgetFactor',
              ),
            ).toEqual(projectBefore.values.filter(({ key }) => key === 'budgetFactor'));
            expect(
              announcements.published.filter(
                ({ workPackageId, event }) =>
                  workPackageId === imported.workPackageId &&
                  event.type === 'work_package_settings_changed',
              ),
            ).toHaveLength(1);
            expect(
              announcements.published.filter(
                ({ workPackageId, event }) =>
                  workPackageId === siblingId && event.type === 'work_package_settings_changed',
              ),
            ).toEqual([]);
          }
          expect(await source.stores.settings.capture(target)).toEqual(projectBefore);
          expect(await source.stores.settings.capture(organization)).toEqual(organizationBefore);
          expect(await source.stores.workPackages.findById(siblingId)).toEqual(sibling);
          expect(
            writes.filter(({ target: writtenTarget }) => writtenTarget.kind !== 'work_package'),
          ).toEqual([]);
        } catch (cause) {
          primary = { cause };
        }
        let closure: { cause: unknown } | null = null;
        try {
          await source.close();
        } catch (cause) {
          closure = { cause };
        }
        if (primary !== null && closure !== null)
          throw new AggregateError(
            [primary.cause, closure.cause],
            'import factor contract and source close failed',
            { cause: primary.cause },
          );
        if (primary !== null) throw primary.cause;
        if (closure !== null) throw closure.cause;
      });
    }

    it('round trips every authored input while storing leaf values only', async () => {
      const source = await ownedSource();
      try {
        const service = importService(source);
        const seeded = await service.import(
          roundTripFixture(),
          { kind: 'legacy', actorId: ACTOR },
          projectId,
          { defineMissing: true },
        );
        if (!seeded.ok) throw new Error(`round-trip seed refused at ${JSON.stringify(seeded)}`);
        const exported = await exportWorkPackage(source, seeded.workPackageId);
        const directoryBefore = {
          teams: await source.stores.directory.listTeams(),
          people: await source.stores.directory.listPeople(),
          tags: await source.stores.directory.listTags(),
          services: await source.stores.directory.listServices(),
          types: await source.stores.directory.listWorkItemTypes(),
          systems: await source.stores.directory.listExternalSystems(),
        };

        const restored = await service.import(
          exported,
          { kind: 'legacy', actorId: ACTOR },
          projectId,
          { defineMissing: true },
        );
        if (!restored.ok)
          throw new Error(`round-trip restore refused at ${JSON.stringify(restored)}`);
        expect(restored.solutionRef).toBe('left-off');
        const reexported = await exportWorkPackage(source, restored.workPackageId);
        expect({
          teams: await source.stores.directory.listTeams(),
          people: await source.stores.directory.listPeople(),
          tags: await source.stores.directory.listTags(),
          services: await source.stores.directory.listServices(),
          types: await source.stores.directory.listWorkItemTypes(),
          systems: await source.stores.directory.listExternalSystems(),
        }).toEqual(directoryBefore);

        const rows = await source.stores.workItems.listByWorkPackage(restored.workPackageId);
        const parent = rows.find(({ name }) => name === 'Release');
        const build = rows.find(({ name }) => name === 'Build release');
        const verify = rows.find(({ name }) => name === 'Verify release');
        if (parent === undefined || build === undefined || verify === undefined)
          throw new Error('round-trip hierarchy is incomplete');
        const [estimates, actuals, progress, measures] = await Promise.all([
          source.stores.estimates.listByWorkPackage(restored.workPackageId),
          source.stores.actuals.listByWorkPackage(restored.workPackageId),
          source.stores.progress.listByWorkPackage(restored.workPackageId),
          source.stores.measures.listByWorkPackage(restored.workPackageId),
        ]);
        // Proof: admitting exported parent roll-ups made each source table name
        // the parent here. The second export still matched because its roll-up
        // masks those duplicate stored facts, so the source-table check is the
        // assertion that observed the fault.
        expect({
          parentFacts: {
            estimates: estimates.some(({ workItemId }) => workItemId === parent.id),
            actuals: actuals.some(({ workItemId }) => workItemId === parent.id),
            progress: progress.some(({ workItemId }) => workItemId === parent.id),
            measures: measures.some(({ workItemId }) => workItemId === parent.id),
          },
          reexported: authoredSnapshot(reexported),
        }).toEqual({
          parentFacts: { estimates: false, actuals: false, progress: false, measures: false },
          reexported: authoredSnapshot(exported),
        });
        expect(new Set(estimates.map(({ workItemId }) => workItemId))).toEqual(
          new Set([build.id, verify.id]),
        );
      } finally {
        await source.close();
      }
    });
  });
}
