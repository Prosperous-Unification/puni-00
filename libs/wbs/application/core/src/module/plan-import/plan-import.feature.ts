import type { PlanDocumentImport } from '@wbs/contracts';
import {
  attemptOf,
  type CapacityLimitCrossed,
  decideMeasureCreate,
  definitionsOrUnowned,
  type LimitCrossed,
  type MeasureDefinition,
  type Permission,
} from '@wbs/domain';

import { AnnouncementCollector } from '../../ports/announcement-collector';
import type { Clock } from '../../ports/clock';
import type { CommandCaller } from '../../ports/command-access';
import type { RefusedOrganizationAccess, ResourceAccess } from '../../ports/organization-access';
import type { Scheduler } from '../../ports/scheduler';
import type { Broadcaster } from '../../ports/work-package-event';
import type {
  ImportDependencyRefusal,
  ImportedPlanResource,
  ImportSettingsConflict,
  ImportTransaction,
} from './imported-plan.resource';
import type { ImportCatalogueRefusal } from './imported-steps.resource';
import {
  type ImportPreparation,
  type PreparedImport,
  type PreparedNamedEntry,
  type PreparedWorkItem,
  prepareImport,
} from './prepare-import';
import { resolveImportDependencies } from './resolve-import-dependencies';

/** Omission preserves the default refusal of codes absent from the actual catalogue. */
export interface ImportOptions {
  readonly defineMissing: boolean;
}

export interface ImportServiceOptions {
  clock: Clock;
  scheduler: Scheduler;
  transaction: ImportTransaction;
  announcements: Broadcaster;
}

export interface ImportAdmission {
  ok: true;
  workPackageId: string;
  rows: number;
  created: {
    teams: string[];
    people: string[];
    tags: string[];
    services: string[];
    types: string[];
    externalSystems: string[];
  };
  solutionRef: 'kept' | 'left-off' | 'none';
}

/** A typed store refusal encountered after preparation and admission. */
export interface ImportSourceRefusal {
  ok: false;
  code:
    | 'not_found'
    | 'source_refused'
    | 'abbreviation_taken'
    | 'abbreviation_exhausted'
    | 'external_dependencies_inactive'
    | 'unknown_step'
    | 'step_not_resolved'
    | 'type_conflict';
  path: string;
  detail: string | null;
}

/** A viewer's import after activation: reading an organization is not importing into it. */
export interface ImportForbidden {
  ok: false;
  code: 'forbidden';
  readonly permission?: Permission;
  /** The whole document: nothing in it was read. */
  path: '';
  detail: null;
}

/**
 * The import would make the organization hold more agent persons than its cap
 * allows (`wbs-organization-limits` L9): `added` is every agent the import
 * would create, counted once, and nothing is written.
 */
export type ImportLimitRefusal =
  | ({ ok: false; code: 'agent_person_limit' } & LimitCrossed)
  /**
   * A capacity the import would state crosses the organization's cap on that
   * resource (L9): the first such, in the file's order; nothing is written.
   */
  | ({ ok: false; code: 'capacity_limit' } & CapacityLimitCrossed);

export type ImportOutcome =
  | ImportAdmission
  | RefusedOrganizationAccess
  | { readonly ok: false; readonly error: 'insufficient_scope' }
  | ImportSourceRefusal
  | ImportForbidden
  | ImportLimitRefusal
  | ImportSettingsConflict
  | ImportCatalogueRefusal
  | Extract<ImportPreparation, { ok: false }>;

type AdmittedImportOutcome =
  | ImportAdmission
  | ImportSourceRefusal
  | ImportForbidden
  | ImportDependencyRefusal
  | ImportLimitRefusal
  | ImportSettingsConflict
  | ImportCatalogueRefusal;

function existingIds(rows: readonly { id: string; name: string }[]): Map<string, string> {
  return new Map(rows.map(({ id, name }) => [name, id]));
}

function importsNewName(
  entries: ReadonlyMap<string, { name: string }>,
  held: readonly { name: string }[],
): boolean {
  const heldNames = new Set(held.map(({ name }) => name));
  return [...entries.values()].some(({ name }) => !heldNames.has(name));
}

function createdNames(
  entries: ReadonlyMap<string, { name: string }>,
  held: readonly { name: string }[],
): string[] {
  const heldNames = new Set(held.map(({ name }) => name));
  return [...entries.values()].flatMap(({ name }) => (heldNames.has(name) ? [] : [name]));
}

function resolvedId(
  idsByFileId: ReadonlyMap<string, string>,
  fileId: string,
  kind: string,
): string {
  const id = idsByFileId.get(fileId);
  if (id === undefined) throw new Error(`prepared ${kind} mapping disappeared: ${fileId}`);
  return id;
}

/**
 * Orders prepared rows for the subtree insert's parent foreign key.
 *
 * `prepareImport` guarantees every non-null parent is in this collection and
 * the hierarchy is acyclic. Failure to make progress therefore means that
 * preparation's admitted invariant disappeared and is an internal error.
 */
function parentsFirst(rows: readonly PreparedWorkItem[]): PreparedWorkItem[] {
  const remaining = new Map(rows.map((row) => [row.fileId, row] as const));
  const ordered: PreparedWorkItem[] = [];
  while (remaining.size > 0) {
    let admittedParent = false;
    for (const [fileId, row] of remaining) {
      if (row.parentFileId !== null && remaining.has(row.parentFileId)) continue;
      ordered.push(row);
      remaining.delete(fileId);
      admittedParent = true;
    }
    if (!admittedParent) throw new Error('prepared hierarchy lost its parents-first order');
  }
  return ordered;
}

/**
 * The fields that decide what a measure's figures mean (`wbs-measure-budgets`
 * design D63). A held definition differing in any of them is refused rather
 * than remapped; its name, order and default visibility are the
 * organization's own and stay as they are.
 */
const MEASURE_SHAPE_FIELDS = [
  'kind',
  'scale',
  'unit',
  'currency',
  'threePoint',
  'derived',
  'schedulesWork',
] as const satisfies readonly (keyof MeasureDefinition)[];

/**
 * Matches every measure definition the file names by key among the
 * organization's and defines the ones it lacks (`wbs-measure-budgets` design
 * D63, D65). Under legacy access the organization is the legacy one, which
 * owns the created work package before activation; only when none exists is the
 * created work package owned by no organization, so the file's definitions are
 * matched against the seeded four it answers and none is defined (design D19).
 *
 * Every fact, trio and budget was checked against the file's definitions by
 * `prepareImport`; a matched definition has the same shape, so the figures
 * hold in the organization too, and the stores throw on a key they do not
 * hold as the backstop.
 *
 * The answer is the definitions the created work package holds (null when no
 * organization owns it), or the first refusal in file order, which rolls the
 * import back: a held definition of another shape (`measure_shape_mismatch`,
 * at the first differing field), one no organization would own
 * (`unknown_measure`), or a definition the organization refuses
 * (`decideMeasureCreate`'s reasons, `derived_measure`).
 */
async function resolveMeasures(
  writes: ImportedPlanResource,
  prepared: PreparedImport,
  access: ResourceAccess,
  stamp: { at: number; by: string },
  newId: () => string,
): Promise<
  | { ok: true; definitions: MeasureDefinition[] | null; created: boolean }
  | { ok: false; refusal: ImportSourceRefusal | ImportForbidden }
> {
  const refused = (path: string, detail: string) =>
    ({ ok: false, refusal: { ok: false, code: 'source_refused', path, detail } }) as const;
  const owned = await writes.measureDefinitionsWithin(access);
  const held = owned === null ? null : [...owned];
  let created = false;
  for (const [at, definition] of prepared.measureDefinitions.entries()) {
    const path = `measureDefinitions[${String(at)}]`;
    const found = definitionsOrUnowned(held).find(({ key }) => key === definition.key);
    if (found !== undefined) {
      // Proof: with this refusal skipped, `refuses a defined measure under
      // legacy access, writing no work package` (import-service-source-contract.ts,
      // memory source) imported tokens counted in kilotokens; watched 2026-10-23.
      const differing = MEASURE_SHAPE_FIELDS.find((field) => found[field] !== definition[field]);
      if (differing !== undefined) return refused(`${path}.${differing}`, 'measure_shape_mismatch');
      continue;
    }
    // Proof: with this refusal skipped, `refuses a defined measure under
    // legacy access, writing no work package` (import-service-source-contract.ts)
    // threw from `addMeasureWithin` instead; watched 2026-10-23.
    if (held === null) return refused(`${path}.key`, 'unknown_measure');
    // Defining a measure is an admin's act (design D70), whichever way it arrives.
    // Proof: with this refusal skipped, `refuses a member's import that would
    // define a measure, writing nothing` (measure-export.controller.db.test.ts)
    // answered 201 with gpu_minutes defined; watched 2026-10-24.
    // Proof: import-measure-grant fault failed 'import defining measure rows' (command-permission.controller.db.test.ts); restored GREEN, 2026-11-09.
    if (access.kind === 'scoped' && !(await writes.mayDefineDirectory()))
      return {
        ok: false,
        refusal: {
          ok: false,
          code: 'forbidden',
          path: '',
          detail: null,
          permission: 'organization.manage_directory',
        },
      };
    if (definition.derived) return refused(`${path}.derived`, 'derived_measure');
    const measure: MeasureDefinition = { id: newId(), ...definition };
    const decided = decideMeasureCreate(held, measure);
    if (decided !== null) return refused(path, decided);
    const added = await writes.addMeasureWithin(access, measure, stamp);
    if (!added.ok) return refused(path, added.reason);
    held.push(measure);
    created = true;
  }
  return { ok: true, definitions: held, created };
}

async function resolveNamed(
  entries: ReadonlyMap<string, PreparedNamedEntry>,
  existing: Map<string, string>,
  create: (
    name: string,
  ) => Promise<{ ok: true; value: { id: string } } | { ok: false; reason: string }>,
): Promise<Map<string, string>> {
  const resolved = new Map<string, string>();
  for (const entry of entries.values()) {
    const held = existing.get(entry.name);
    if (held !== undefined) {
      resolved.set(entry.fileId, held);
      continue;
    }
    const created = await create(entry.name);
    if (!created.ok) throw new Error(`prepared directory creation was refused: ${created.reason}`);
    resolved.set(entry.fileId, created.value.id);
  }
  return resolved;
}

/**
 * Admits one prepared archival plan and reconciles its deployment-global names.
 *
 * Every directory read, create, ownership write and membership write uses the
 * graph composed over this import's admitted transaction,
 * and every other repository write goes through that scope's
 * {@link ImportedPlanResource}. Existing entries are authoritative and are never patched;
 * only entries created by this import receive file-owned metadata.
 * Successful admission records actual shared-person consequences in the same
 * unit of work, delivers those rows after release, then publishes collected
 * directory, work-package-settings and full-tree refreshes. Import creation does
 * not append undo or plan-history rows.
 */
export class ImportService {
  constructor(private readonly opts: ImportServiceOptions) {}

  /**
   * Imports a plan document using retained caller evidence and current writer authority.
   * The mapped transaction supplies current access for every callback operation.
   * Persisted binding freshness does not reverify API secret rotation or
   * upstream/delegation expiry; production external authoring remains inactive.
   * Under scoped access the work package is the organization's, every directory
   * name resolves among the organization's own entries under their local
   * names and anything missing is created there, a solution reference is left
   * off (slugs are still unique across the deployment, so keeping one would
   * reveal another organization's), and only the organization's work packages are
   * told the directory changed.
   *
   * Proof: reading the tags through legacy access made `imports into the
   * organization, resolving names among its own entries` in
   * `import-export-organization.controller.db.test.ts` create a second
   * `Release` tag instead of resolving A's own; watched 2026-09-27.
   */
  async import(
    document: PlanDocumentImport,
    caller: CommandCaller,
    projectId: string,
    options: ImportOptions = { defineMissing: false },
  ): Promise<ImportOutcome> {
    const defineMissing = options.defineMissing;
    // Proof: omission lost the four programmatic input refusals (catalogue-import-fault-options-v1).
    if (typeof defineMissing !== 'boolean')
      throw new TypeError('import defineMissing must be boolean');
    if (typeof projectId !== 'string' || projectId.trim() === '')
      throw new Error('package import parent is missing');
    // Proof: removing this snapshot admitted owning-account grants after queued machine evidence removal; queued import admission fault/restored pass, 2026-11-09.
    caller = structuredClone(caller);
    // Proof: omitting this guard let the direct read-scope integration import enter the writer and commit (2026-10-22).
    if (caller.kind === 'human' && !caller.principal.scopes.includes('write'))
      return { ok: false, error: 'insufficient_scope' };
    const actorId = caller.kind === 'human' ? caller.principal.id : caller.actorId;
    const preparation = prepareImport(document, this.opts.scheduler, 'catalogue');
    if (!preparation.ok) return preparation;
    const collector = new AnnouncementCollector(this.opts.announcements);
    const admitted = await this.opts.transaction.run<AdmittedImportOutcome>(
      caller,
      projectId,
      (permission) => ({
        ok: false,
        code: 'forbidden',
        path: '',
        detail: null,
        ...(permission === undefined ? {} : { permission }),
      }),
      collector,
      async ({ writes, services: graph }, access) => {
        const external = preparation.value.externalDependencies.at(0);
        if (external !== undefined) {
          const dormant = writes.checkExternalAuthoring(external.path);
          if (dormant !== null) return { commit: false, value: dormant };
        }
        const settingsConflict = await writes.checkBudgetFactor(
          preparation.value.settings.budgetFactor,
        );
        if (settingsConflict !== null) return { commit: false, value: settingsConflict };
        const stamp = this.opts.clock.stampFor(actorId);
        const reconciled = await writes.resolveSteps(
          preparation.value.steps,
          defineMissing,
          stamp,
          () => this.opts.clock.newId(),
        );
        if (!reconciled.ok) return { commit: false, value: reconciled };
        const directory = graph.directory;
        const [services, teams, people, tags, types, systems, resources] = await Promise.all([
          directory.listWithin('services', access),
          directory.listWithin('teams', access),
          directory.listWithin('people', access),
          directory.listWithin('tags', access),
          directory.listWithin('workItemTypes', access),
          directory.listWithin('externalSystems', access),
          directory.listWithin('resources', access),
        ]);
        const prepared = preparation.value;
        // Every agent the import would create, against the cap once and before
        // anything is created: the import is all or none (L9), and a name the
        // organization already holds keeps its own kind, so it adds nothing.
        // Proof, each watched 2026-10-22 in agent-person-limit.controller.db.test.ts:
        // with this whole-import check removed, `refuses an import of three
        // agents at 6 of 8, writing nothing` answered 500 from the third
        // agent's own refusal in `addPersonWithin` instead of 409 with added 3;
        // counting the file's agents the organization already holds made
        // `imports at the cap when every agent of the file is already held`
        // refuse (11 pass, 1 fail each).
        const heldPersonNames = new Set(people.map(({ name }) => name));
        const addedAgents = new Set(
          [...prepared.personByFileId.values()]
            .filter((person) => person.kind === 'agent' && !heldPersonNames.has(person.name))
            .map(({ name }) => name),
        ).size;
        if (addedAgents > 0) {
          const crossed = await directory.refuseAgentPersonsWithin(access, addedAgents);
          if (crossed !== null)
            return { commit: false, value: { ok: false, code: 'agent_person_limit', ...crossed } };
        }
        const created = {
          services: createdNames(prepared.serviceByFileId, services),
          teams: createdNames(prepared.teamByFileId, teams),
          people: createdNames(prepared.personByFileId, people),
          tags: createdNames(prepared.tagByFileId, tags),
          types: createdNames(prepared.typeByFileId, types),
          externalSystems: createdNames(prepared.externalSystemByFileId, systems),
        };
        const directoryChanged =
          importsNewName(prepared.serviceByFileId, services) ||
          importsNewName(prepared.teamByFileId, teams) ||
          importsNewName(prepared.personByFileId, people) ||
          importsNewName(prepared.tagByFileId, tags) ||
          importsNewName(prepared.typeByFileId, types) ||
          importsNewName(prepared.externalSystemByFileId, systems) ||
          importsNewName(prepared.resourceByFileId, resources);
        // Proof: import-directory-grant fault failed 'import defining directory rows' (command-permission.controller.db.test.ts); restored GREEN, 2026-11-09.
        if (directoryChanged && !(await writes.mayDefineDirectory()))
          return {
            commit: false,
            value: {
              ok: false,
              code: 'forbidden',
              path: '',
              detail: null,
              permission: 'organization.manage_directory',
            },
          };
        const servicesByFileId = await resolveNamed(
          prepared.serviceByFileId,
          existingIds(services),
          async (name) => await directory.addWithin('services', actorId, name, access),
        );
        const heldTeams = existingIds(teams);
        const teamsByFileId = new Map<string, string>();
        for (const team of prepared.teamByFileId.values()) {
          const held = heldTeams.get(team.name);
          if (held !== undefined) {
            teamsByFileId.set(team.fileId, held);
            continue;
          }
          const created = await directory.addWithin('teams', actorId, team.name, access);
          if (!created.ok) throw new Error(`prepared team creation was refused: ${created.reason}`);
          const serviceIds = team.serviceFileIds.map((fileId) => {
            const id = servicesByFileId.get(fileId);
            if (id === undefined)
              throw new Error(`prepared service mapping disappeared: ${fileId}`);
            return id;
          });
          const patched = await directory.patchTeamWithin(
            created.value.id,
            actorId,
            { serviceIds },
            access,
          );
          if (!patched.ok) throw new Error(`created team metadata was refused: ${patched.reason}`);
          teamsByFileId.set(team.fileId, created.value.id);
        }
        const heldPeople = existingIds(people);
        const peopleByFileId = new Map<string, string>();
        for (const person of prepared.personByFileId.values()) {
          const held = heldPeople.get(person.name);
          if (held !== undefined) {
            // Proof: patching this row with the file's kind and team ids made both source
            // contract runs replace `person/held-team` with `agent/imported-2` byte-for-byte.
            peopleByFileId.set(person.fileId, held);
            continue;
          }
          const teamIds = person.teamFileIds.map((fileId) => {
            const id = teamsByFileId.get(fileId);
            if (id === undefined) throw new Error(`prepared team mapping disappeared: ${fileId}`);
            return id;
          });
          const created = await directory.addPersonWithin(
            actorId,
            person.name,
            teamIds,
            access,
            person.kind,
          );
          if (!created.ok)
            throw new Error(`created person metadata was refused: ${created.reason}`);
          peopleByFileId.set(person.fileId, created.value.id);
        }
        const tagsByFileId = await resolveNamed(
          prepared.tagByFileId,
          existingIds(tags),
          async (name) => await directory.addWithin('tags', actorId, name, access),
        );
        const typesByFileId = await resolveNamed(
          prepared.typeByFileId,
          existingIds(types),
          async (name) => await directory.addWithin('workItemTypes', actorId, name, access),
        );
        const systemsByFileId = await resolveNamed(
          prepared.externalSystemByFileId,
          existingIds(systems),
          async (name) => await directory.addWithin('externalSystems', actorId, name, access),
        );
        // Resources resolve by name like every catalog, and an existing one is
        // authoritative for its unit label; one of another kind is refused,
        // because every demand on it was checked against the file's kind.
        // Proof: with the kind comparison removed, `refuses a resource the
        // directory holds under another kind, writing no work package`
        // (import-service-source-contract.ts, memory source) imported the plan
        // onto the divisible resource; watched 2026-10-20.
        const heldResources = new Map(resources.map((each) => [each.name, each] as const));
        const resourcesByFileId = new Map<string, string>();
        for (const [at, resource] of [...prepared.resourceByFileId.values()].entries()) {
          const held = heldResources.get(resource.name);
          if (held !== undefined) {
            if (held.kind !== resource.kind)
              return {
                commit: false,
                value: {
                  ok: false,
                  code: 'source_refused',
                  path: `directory.resources[${String(at)}].kind`,
                  detail: 'kind_is_immutable',
                },
              };
            resourcesByFileId.set(resource.fileId, held.id);
            continue;
          }
          const created = await directory.addResourceWithin(
            actorId,
            { name: resource.name, kind: resource.kind, unitLabel: resource.unitLabel },
            access,
          );
          if (!created.ok) throw new Error(`created resource was refused: ${created.reason}`);
          resourcesByFileId.set(resource.fileId, created.value.id);
        }
        const requested = prepared.settings.solutionRef;
        const solutionRef =
          requested === null
            ? 'none'
            : // Proof: skipping this admitted lookup made concurrent memory imports both
              // answer `kept` and leaked SQLite's `workPackage.solution_slug` uniqueness error.
              (await writes.isSolutionSlugHeld(requested.slug, access))
              ? 'left-off'
              : 'kept';
        const measures = await resolveMeasures(writes, prepared, access, stamp, () =>
          this.opts.clock.newId(),
        );
        if (!measures.ok) return { commit: false, value: measures.refusal };
        const workPackageId = this.opts.clock.newId();
        const settings = prepared.settings;
        const stepsByFileId = reconciled.stepIds;
        // Proof: routing this through WorkPackageService.create made the source contract
        // read `[Dev@10, QA@20]` instead of `[Discover@10, Build@30, Verify@70]`.
        const workPackage = {
          id: workPackageId,
          name: settings.name,
          projectId,
          restricted: settings.restricted,
          estimateMethod: settings.estimateMethod,
          depReach: settings.depReach,
          pertWeights: settings.pertWeights,
          estimateRounding: settings.estimateRounding,
          startDate: settings.startDate,
          solutionRef: requested !== null && solutionRef === 'kept' ? requested : null,
          revision: 0,
          createdAt: stamp.at,
          optimizationEnabled: settings.optimizationEnabled,
          scheduleEngine: settings.scheduleEngine,
          scheduleObjective: settings.scheduleObjective,
          // Historical scalar-field lineage, before project inheritance:
          // Version 11 states it; earlier versions read as 1 (design D63).
          // Proof: with the factor left off, `round-trips a version-11 plan’s
          // trios, budgets and factor byte for byte`
          // (import-service-source-contract.ts, memory source) failed; watched
          // 2026-10-23.
          // The inherited project factor was checked above; import never writes its ancestor.
        };
        const creatorGrant =
          access.kind === 'scoped'
            ? { id: this.opts.clock.newId(), auditId: this.opts.clock.newId() }
            : null;
        const creationRefusal = await writes.createWorkPackage(
          workPackage,
          stamp,
          access,
          creatorGrant,
        );
        // Proof: forcing commit:true leaked new directory, ownership and person_team rows in both mounted counter/family exhaustion tests (2026-10-22).
        if (creationRefusal !== null)
          return {
            commit: false,
            value: { ok: false, code: creationRefusal, path: 'work_package', detail: null },
          };
        await writes.initializeStepValues(workPackageId, stamp);
        await writes.replacePriorityBands(workPackageId, prepared.priorityBands, stamp);
        for (const capacity of prepared.capacity) {
          const teamId = teamsByFileId.get(capacity.teamFileId);
          if (teamId === undefined)
            throw new Error(`prepared capacity team mapping disappeared: ${capacity.teamFileId}`);
          await writes.setCapacity(workPackageId, teamId, capacity.size, stamp);
        }
        // Every capacity against the cap before any is written, and the import
        // whole: a refusal rolls back the work package and directory entries
        // written above (L9). A file states each resource at most once.
        // Proof, watched 2026-10-22 in capacity-limit.controller.db.test.ts:
        // with this check removed, `refuses an import stating past the cap,
        // writing nothing` and the import beside another workPackage were
        // admitted (10 pass, 2 fail); with the other work packages' sum read as 0 in
        // `refuseCapacityWithin`, `refuses an import that would state past the
        // cap beside another work package, the export’s source among them` was
        // admitted (11 pass, 1 fail).
        const capacities = prepared.resourceCapacities.map((stated) => ({
          resourceId: resolvedId(resourcesByFileId, stated.resourceFileId, 'capacity resource'),
          units: stated.units,
        }));
        for (const { resourceId, units } of capacities) {
          const crossed = await writes.refuseCapacityWithin(
            access,
            workPackageId,
            resourceId,
            units,
          );
          if (crossed !== null)
            return { commit: false, value: { ok: false, code: 'capacity_limit', ...crossed } };
        }
        for (const { resourceId, units } of capacities)
          await writes.setResourceCapacity(workPackageId, resourceId, units, stamp);
        for (const marker of prepared.calendarMarkers) {
          await writes.createCalendarMarker({
            id: this.opts.clock.newId(),
            workPackageId,
            date: marker.date,
            name: marker.name,
            color: marker.color,
            createdAt: stamp.at,
          });
        }
        // Proof: mapping each row to its file id made the in-memory source replace
        // the original work package's three snapshotted rows; its reread became `[]`.
        const rowsByFileId = new Map(
          prepared.workItems.map((row) => [row.fileId, this.opts.clock.newId()] as const),
        );
        const inserted = await writes.insertSubtree(
          {
            rows: parentsFirst(prepared.workItems).map((row) => ({
              id: resolvedId(rowsByFileId, row.fileId, 'work item'),
              workPackageId,
              parentId:
                row.parentFileId === null
                  ? null
                  : resolvedId(rowsByFileId, row.parentFileId, 'parent work item'),
              position: row.position,
              name: row.name,
              // Proof: omitting this field made the source contract read `''` instead
              // of `Exact parent notes` and `Exact leaf notes` from the stored tree.
              notes: row.notes,
              frozenNumber: row.frozenNumber,
              startNoEarlierThan: row.startNoEarlierThan,
              startNoEarlierThanReason: row.startNoEarlierThanReason,
              deadline: row.deadline,
              factStart: row.factStart,
              factEnd: row.factEnd,
              // Plan document v6 carries both; earlier versions read as null.
              // Proof: both written as null here made `round-trips a version-6
              // readiness and hold…` fail with the imported row holding neither;
              // watched 2026-09-29.
              readiness: row.readiness,
              hold: row.hold,
              priority: row.priority,
              serviceTeamId:
                row.serviceTeamFileId === null
                  ? null
                  : resolvedId(teamsByFileId, row.serviceTeamFileId, 'service team'),
              serviceId:
                row.serviceFileId === null
                  ? null
                  : resolvedId(servicesByFileId, row.serviceFileId, 'service'),
              maxParallel: row.maxParallel,
              revision: 0,
              teamIds: row.teamFileIds.map((fileId) =>
                resolvedId(teamsByFileId, fileId, 'team label'),
              ),
              typeIds: row.typeFileIds.map((fileId) =>
                resolvedId(typesByFileId, fileId, 'type label'),
              ),
            })),
            respaced: [],
            reparented: [],
            estimates: prepared.workItems.flatMap((row) =>
              row.estimates.map((estimate) => ({
                workItemId: resolvedId(rowsByFileId, row.fileId, 'estimated work item'),
                stepId: resolvedId(stepsByFileId, estimate.stepFileId, 'estimate step'),
                optimistic: estimate.optimistic,
                realistic: estimate.realistic,
                pessimistic: estimate.pessimistic,
              })),
            ),
            actuals: prepared.workItems.flatMap((row) =>
              row.actuals.map((actual) => ({
                workItemId: resolvedId(rowsByFileId, row.fileId, 'actual work item'),
                stepId: resolvedId(stepsByFileId, actual.stepFileId, 'actual step'),
                days: actual.days,
                recordedAt: stamp.at,
              })),
            ),
            progress: prepared.workItems.flatMap((row) =>
              row.progress.map((progress) => ({
                workItemId: resolvedId(rowsByFileId, row.fileId, 'progress work item'),
                stepId: resolvedId(stepsByFileId, progress.stepFileId, 'progress step'),
                state: progress.state,
                statedAt: stamp.at,
              })),
            ),
            measures: [
              ...prepared.workItems.flatMap((row) =>
                row.measures.map((measure) => ({
                  workItemId: resolvedId(rowsByFileId, row.fileId, 'measured work item'),
                  stepId: resolvedId(stepsByFileId, measure.stepFileId, 'measure step'),
                  metric: measure.metric,
                  value: measure.value,
                  recordedAt: stamp.at,
                })),
              ),
              // Facts in defined measures, addressed by key with their basis
              // (design D63); `resolveMeasures` has defined every key.
              ...prepared.measureFacts.map(({ workItemId, stepId, measure, value, basis }) => ({
                workItemId: resolvedId(rowsByFileId, workItemId, 'measured work item'),
                stepId: resolvedId(stepsByFileId, stepId, 'measure step'),
                metric: measure,
                value,
                recordedAt: stamp.at,
                ...(basis === null ? {} : { basis }),
              })),
            ],
            // Written below through `setDemand`, which answers the file's resource ids.
            demands: [],
            assignments: prepared.workItems.flatMap((row) =>
              row.assignments.map((assignment) => ({
                workItemId: resolvedId(rowsByFileId, row.fileId, 'assigned work item'),
                stepId: resolvedId(stepsByFileId, assignment.stepFileId, 'assignment step'),
                personId: resolvedId(peopleByFileId, assignment.personFileId, 'assigned person'),
              })),
            ),
            dependencies: prepared.dependencies.map((dependency) => ({
              id: this.opts.clock.newId(),
              workPackageId,
              predecessorId: resolvedId(
                rowsByFileId,
                dependency.predecessorFileId,
                'dependency predecessor',
              ),
              successorId: resolvedId(
                rowsByFileId,
                dependency.successorFileId,
                'dependency successor',
              ),
            })),
            removedEstimates: [],
            removedActuals: [],
            removedProgress: [],
            removedMeasures: [],
          },
          stamp,
        );
        if (inserted !== 'written' && inserted.kind === 'type_not_allowed_in_project') {
          // Proof: projection in insertion order reported workItems[1] for the child-first import.
          const refusedRows = new Set(inserted.workItemIds);
          const rowIndex = prepared.workItems.findIndex((row) =>
            refusedRows.has(resolvedId(rowsByFileId, row.fileId, 'work item')),
          );
          if (rowIndex < 0) throw new Error('Refused imported type has no prepared row');
          return {
            commit: false,
            value: {
              ok: false,
              code: 'source_refused',
              path: 'workItems[' + String(rowIndex) + ']',
              detail: inserted.kind,
            },
          };
        }
        if (inserted !== 'written') {
          const rowIndex = prepared.workItems.findIndex(
            (row) => rowsByFileId.get(row.fileId) === inserted.workItemId,
          );
          const row = prepared.workItems.at(rowIndex);
          if (rowIndex < 0 || row === undefined)
            throw new Error('refused imported step value has no prepared row');
          const section =
            inserted.kind === 'estimate_refused'
              ? 'estimates'
              : inserted.fact === 'actual'
                ? 'actuals'
                : inserted.fact === 'progress'
                  ? 'progress'
                  : 'measures';
          const valueIndex = row[section].findIndex(
            (point) => stepsByFileId.get(point.stepFileId) === inserted.stepId,
          );
          let path: string;
          if (valueIndex >= 0)
            path =
              'workItems[' + String(rowIndex) + '].' + section + '[' + String(valueIndex) + ']';
          else {
            if (section !== 'measures')
              throw new Error('refused imported step value has no prepared field');
            const measureIndex = prepared.measureFacts.findIndex(
              (point) =>
                rowsByFileId.get(point.workItemId) === inserted.workItemId &&
                stepsByFileId.get(point.stepId) === inserted.stepId,
            );
            if (measureIndex < 0) throw new Error('refused imported measure has no prepared field');
            path = 'measureFacts[' + String(measureIndex) + ']';
          }
          return { commit: false, value: { ok: false, code: inserted.reason, path, detail: null } };
        }
        // After the tree, whose legacy token estimates are the single-point
        // tokens trios (design D28); preparation refused a trio beside one.
        // Proof: with either loop below skipped, `round-trips a version-11
        // plan’s trios, budgets and factor byte for byte`
        // (import-service-source-contract.ts, memory source) failed; watched
        // 2026-10-23.
        for (const trio of prepared.measureEstimates)
          await writes.setMeasureEstimate(
            {
              workItemId: resolvedId(rowsByFileId, trio.workItemId, 'estimated work item'),
              stepId: resolvedId(stepsByFileId, trio.stepId, 'measure estimate step'),
              key: trio.measure,
              optimistic: trio.optimistic,
              realistic: trio.realistic,
              pessimistic: trio.pessimistic,
              singlePoint: false,
              ...(trio.basis === null ? {} : { basis: trio.basis }),
            },
            stamp,
          );
        for (const budget of prepared.budgets)
          await writes.setBudget(
            {
              workItemId: resolvedId(rowsByFileId, budget.workItemId, 'budgeted work item'),
              key: budget.measure,
              cap: budget.cap,
              policy: budget.policy,
              holdPerAttempt: budget.holdPerAttempt,
            },
            stamp,
          );
        for (const demand of prepared.demands)
          await writes.setDemand(
            resolvedId(rowsByFileId, demand.workItemFileId, 'demanding work item'),
            resolvedId(resourcesByFileId, demand.resourceFileId, 'demanded resource'),
            demand.units,
            stamp,
          );
        // Proof: omitting the write, either ID remap, or exact time failed the memory source-contract remap/time test (2026-10-14).
        // Proof: borrowing committed memory state or replacing SQLite rollback with COMMIT failed import rollback negatives after the first fact (2026-10-14).
        for (const fact of prepared.stepBlockages) {
          await writes.restoreBlockage(
            {
              workItemId: resolvedId(rowsByFileId, fact.workItemId, 'blocked work item'),
              stepId: resolvedId(stepsByFileId, fact.stepId, 'blocked step'),
              blockedAt: fact.blockedAt,
            },
            stamp,
          );
        }
        // Legacy documents name an explicit zone, including UTC, which may differ from inheritance.
        // Historical non-UTC override evidence; explicit UTC has a separate inherited-parent control.
        // Proof: this write skipped made `round-trips a Kyiv workPackage whose
        // 010.dev holds attempts…` read the copy's zone as `UTC` for
        // `Europe/Kyiv`; watched 2026-10-12.
        await writes.setTimezone(workPackageId, settings.timezone, stamp);
        for (const row of prepared.workItems) {
          for (const { stepFileId, personFileId, ...attempt } of row.attempts) {
            await writes.restoreAttempt(
              {
                ...attemptOf({
                  ...attempt,
                  executorPersonId:
                    personFileId === null
                      ? null
                      : resolvedId(peopleByFileId, personFileId, 'attempt executor'),
                }),
                workItemId: resolvedId(rowsByFileId, row.fileId, 'attempted work item'),
                stepId: resolvedId(stepsByFileId, stepFileId, 'attempt step'),
              },
              stamp,
            );
          }
        }
        // Proof: the former per-edge allocation failed SQLite `allocates every relationship before the first insert` (2026-10-22).
        const relationships = resolveImportDependencies(
          prepared,
          workPackageId,
          rowsByFileId,
          stepsByFileId,
          () => this.opts.clock.newId(),
        );
        const dependencyRefusal = await writes.writeDependencies(
          workPackageId,
          relationships,
          stamp,
        );
        // Proof: commit:true here leaked work-package/directory/fact rows after concealed missing-reference refusals (real SQLite, 2026-10-22).
        if (dependencyRefusal !== null) return { commit: false, value: dependencyRefusal };
        for (const [at, row] of prepared.workItems.entries()) {
          const written = await writes.labelWorkItem(
            resolvedId(rowsByFileId, row.fileId, 'labelled work item'),
            {
              tagIds: row.tagFileIds.map((fileId) => resolvedId(tagsByFileId, fileId, 'tag label')),
              serviceIds: row.serviceFileIds.map((fileId) =>
                resolvedId(servicesByFileId, fileId, 'service label'),
              ),
              typeIds: row.typeFileIds.map((fileId) =>
                resolvedId(typesByFileId, fileId, 'type label'),
              ),
              externalRefs: row.externalRefs.map((reference) => ({
                systemId: resolvedId(systemsByFileId, reference.systemFileId, 'external system'),
                url: reference.url,
                name: reference.name,
              })),
            },
            stamp,
          );
          if (!written.ok) {
            // Proof: returning `commit:true` here made the rollback contract leak
            // the created `Billing` team after its modeled `unknown_tag` refusal.
            return {
              commit: false,
              value: {
                ok: false,
                code: 'source_refused',
                path: `workItems[${String(at)}]`,
                detail: written.reason,
              },
            };
          }
        }
        for (const id of reconciled.workPackageIds)
          await collector.publish(id, { type: 'step_catalogue_changed' });
        if (directoryChanged || measures.created) {
          // Proof: omitting this fan-out left an existing work package's subscriber
          // with no refresh, so its post-import directory read never saw `Billing`.
          for (const told of await writes.listToldWorkPackageIds(actorId, access)) {
            await collector.publish(told, { type: 'directory_changed' });
          }
        }
        await collector.publish(workPackageId, {
          type: 'work_package_settings_changed',
          optimizationEnabled: settings.optimizationEnabled,
          scheduleEngine: settings.scheduleEngine,
          scheduleObjective: settings.scheduleObjective,
        });
        await graph.workItems.announceTreeNow(workPackageId);
        return {
          commit: true,
          value: {
            ok: true,
            workPackageId,
            rows: prepared.workItems.length,
            created,
            solutionRef,
          },
        };
      },
    );
    // Proof: moving this drain inside the unit of work made the held-publisher
    // contract time out while its queued ordinary work package write waited for admission.
    if (admitted.ok) await collector.send();
    return admitted;
  }
}
