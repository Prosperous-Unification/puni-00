import type {
  AssignmentWritten,
  AuditedAct,
  DirectoryCapacitySet,
  DirectoryCatalog,
  DirectoryCatalogRows,
  DirectoryRemoved,
  DirectoryStore,
  DirectoryUsageRows,
  ExternalRef,
  ExternalSystem,
  MachineCredentialReach,
  MeasureAdded,
  MeasureRemoved,
  MeasureWritten,
  NamedCatalog,
  OrganizationRenamed,
  PersonAdded,
  PersonInsert,
  PersonPatch,
  PersonRemoved,
  PersonWithTeams,
  PersonWritten,
  Resource,
  ResourceAdded,
  ResourcePatch,
  ResourceProviderSet,
  ResourceRemoved,
  ResourceUsageRows,
  ResourceWritten,
  Service,
  ServiceTeam,
  ServiceTeamWritten,
  ServiceWritten,
  StepFactAddress,
  Tag,
  TagWritten,
  TeamPatch,
  TeamWithServices,
  WorkItemType,
  WorkItemTypeRemoved,
  WorkItemTypeWritten,
  WriteStamp,
} from '@wbs/core';
import { readCatalogueId, retainCatalogueStamp } from '@wbs/core/step-catalogue/step-catalogue';
import { projectTypeDeletionUsage } from '@wbs/core/step-catalogue/step-usage';
import type { MeasureDefinition, MeasureUsage, ResourceCapacity } from '@wbs/domain';
import { and, asc, eq, inArray, isNull, type SQL, sql } from 'drizzle-orm';
import type { SQLiteBunDatabase } from 'drizzle-orm/bun-sqlite';

import { appendGrantAudit } from './access-audit';
import { deleteGrantsOfCredentials } from './access-grant';
import { auditOnCreate, auditOnUpdate } from './audit';
import { isUniqueViolation, UNIQUE_INDEXES } from './constraint';
import type { Drizzle } from './db';
import { projectSqliteStepFactsIn } from './estimate-reads';
import type { Gate } from './gate';
import {
  deleteMeasure,
  insertMeasure,
  legacyOrganizationOf,
  listMeasuresIn,
  updateMeasure,
  usageOfMeasureIn,
} from './measure-definition';
import { appendOrganizationAudit } from './organization-audit-log';
import { bumpedWorkItem, bumpWorkItems } from './revision';
import { resourceUseRecord } from './schema';
import {
  assignment,
  claim,
  claimOccupancy,
  computeProvider,
  externalIdentity,
  externalSystem,
  externalSystemOrganization,
  machineCredential,
  machineCredentialSecret,
  organizationMembership,
  person,
  personOrganization,
  personTeam,
  resource,
  resourceCapacityReport,
  resourceDirectoryCapacity,
  resourceOrganization,
  service,
  serviceOrganization,
  serviceTeam,
  serviceTeamOrganization,
  spacePerson,
  spaceTeam,
  stepBinding,
  stepDefinition,
  tag,
  tagOrganization,
  teamService,
  users,
  workItem,
  workItemExternalRef,
  workItemResourceDemand,
  workItemService,
  workItemTag,
  workItemTeam,
  workItemType,
  workItemTypeOrganization,
  workItemWorkItemType,
  workPackage,
  workPackageOrganization,
  workPackageResourceCapacity,
  workPackageTeamCapacity,
} from './schema';
import { bumpSpaceRevision } from './space';
import { readCatalogueStepsIn } from './step';
import { captureOrganizationStepUsageIn } from './step-catalogue';
import {
  captureCatalogueProjectIdsIn,
  mergeCatalogueTargets,
  touchCatalogueTargetsIn,
} from './step-catalogue-touch';
import { LastSuperAdmin, requireSuperAdminIn } from './super-admin';
import { WORK_ITEM_COLUMNS } from './work-item';

/** Nothing points at it: the empty usage, with both halves present as the spec requires. */
const NOTHING_POINTS_AT_IT: DirectoryUsageRows = {
  workItems: [],
  workPackages: [],
  assignments: [],
  steps: [],
  people: [],
  members: [],
  claims: [],
  machineCredentials: 0,
  capacityOf: new Map(),
};

/** A reader that is either the connection or an open transaction — see {@link usageRowsIn}. */
type Reader = Pick<SQLiteBunDatabase, 'select' | 'all'>;

/**
 * Validates retained point rows through {@link projectSqliteStepFactsIn} on the
 * supplied read/writer, preserving duplicate detection. Subtree claims require
 * an actual row but are not step facts.
 * Proof: deduplicating actual retained claim rows made the duplicate-claim
 * Source read resolve (current-directory-effect-duplicate-preservation-v2).
 */
function requireUsageFactsIn(
  reader: Reader,
  rows: Pick<DirectoryUsageRows, 'workItems'>,
  facts: readonly { readonly workItemId: string; readonly stepId: string | null }[],
  family: 'assignment' | 'claim',
): void {
  const packageOf = new Map(rows.workItems.map(({ id, workPackageId }) => [id, workPackageId]));
  const grouped = new Map<string, StepFactAddress[]>();
  for (const fact of facts) {
    const workPackageId = packageOf.get(fact.workItemId);
    // Proof: skipping this actual orphan claim made its first Source usage read
    // resolve (current-directory-effect-claim-row-v2); the removal tail was unreached.
    if (workPackageId === undefined)
      throw new Error('directory ' + family + ' work item is absent from usage');
    if (fact.stepId === null) continue;
    let pairs = grouped.get(workPackageId);
    if (pairs === undefined) {
      pairs = [];
      grouped.set(workPackageId, pairs);
    }
    pairs.push({ workItemId: fact.workItemId, stepId: fact.stepId });
  }
  for (const [workPackageId, pairs] of grouped)
    projectSqliteStepFactsIn(reader, workPackageId, pairs, family);
}

/**
 * Everything the refusal needs about the work packages `workPackageIds` names, plus the
 * `members` the caller worked out.
 *
 * Takes the reader so the refusal can read it inside the transaction that
 * refused — the same shape `StepRepository`'s `assignmentsIn` takes, and for
 * the same reason.
 */
function usageRowsIn(
  reader: Reader,
  workPackageIds: readonly string[],
  members: readonly { id: string; name: string }[],
  /**
   * The team being removed, or null for a person's usage. Read here rather than
   * handed in as a number, because what the confirmation needs is one number
   * **per work package** — see {@link DirectoryUsageRows.capacityOf}.
   */
  teamId: string | null = null,
): DirectoryUsageRows {
  // `inArray` with an empty list becomes `IN ()`, which SQLite refuses — and a
  // removal touching no work package has no tree to number.
  if (workPackageIds.length === 0) return { ...NOTHING_POINTS_AT_IT, members };
  const ids = [...workPackageIds];
  // The rows and the teams they are joined to, because the usage is computed
  // through `effectiveTeamsOf` — the join is the read since `team-sets`, and
  // rows handed over without their sets would report no effect at all.
  // Named rather than bare, which is this folder's rule and is argued at
  // `DirectoryRepository`'s own doc: a bare `select()` reads every column
  // drizzle knows about, and these rows are folded into the usage preview a
  // person is shown before consenting to a removal.
  //
  // **Ordered by `work_item.id`, and the order is a promise rather than a
  // property of the query plan** — the same contract `WorkItemRepository.
  // listByWorkPackage` states and ADR 0016 argues, applied to the one select in
  // this function that was missing it while the five below all order
  // explicitly. This is a preview a person reads before consenting to a
  // removal, so two reads of unchanged data returning two different orders is
  // a defect in what they are shown, not a cosmetic one.
  //
  // It was latent until an index made it visible: `work_item_work_package_id_id`
  // — `(work_package_id, id)`, added with that contract — can serve this
  // `WHERE work_package_id IN (…)` on its own, and an index read comes back in key
  // order where the table scan it replaced came back in rowid order, i.e. in
  // insertion order. CI run 34020910596 at `44463938` failed on exactly that
  // flip (`work-item-type.db.test.ts:265`, the two ids swapped into ascending
  // id order) at bytes whose only change was merging the index in.
  const rows = reader
    .select(WORK_ITEM_COLUMNS)
    .from(workItem)
    .where(inArray(workItem.workPackageId, ids))
    .orderBy(asc(workItem.id))
    .all();
  const joined = reader
    .select({ workItemId: workItemTeam.workItemId, teamId: workItemTeam.teamId })
    .from(workItemTeam)
    .innerJoin(workItem, eq(workItemTeam.workItemId, workItem.id))
    .where(inArray(workItem.workPackageId, ids))
    .orderBy(asc(workItemTeam.teamId))
    .all();
  const tagged = reader
    .select({ workItemId: workItemTag.workItemId, tagId: workItemTag.tagId })
    .from(workItemTag)
    .innerJoin(workItem, eq(workItemTag.workItemId, workItem.id))
    .where(inArray(workItem.workPackageId, ids))
    .orderBy(asc(workItemTag.tagId))
    .all();
  // And the services, for the same reason one line down: `directoryUsageOfService`
  // reads the set off the row it is handed, so a row arriving without one would
  // report a removal that touches nothing.
  const serviced = reader
    .select({ workItemId: workItemService.workItemId, serviceId: workItemService.serviceId })
    .from(workItemService)
    .innerJoin(workItem, eq(workItemService.workItemId, workItem.id))
    .where(inArray(workItem.workPackageId, ids))
    .orderBy(asc(workItemService.serviceId))
    .all();
  const teamsOf = new Map<string, string[]>();
  for (const each of joined) {
    teamsOf.set(each.workItemId, [...(teamsOf.get(each.workItemId) ?? []), each.teamId]);
  }
  // Read in the same transaction for the reason every other read here is: a
  // removal's confirmation must count what is there now. Both dimensions come
  // back on the row because `DirectoryUsageRows` is what both usage functions
  // read — `directoryUsageOfTag` asks the same question of the other one.
  const tagsOf = new Map<string, string[]>();
  for (const each of tagged) {
    tagsOf.set(each.workItemId, [...(tagsOf.get(each.workItemId) ?? []), each.tagId]);
  }
  const servicesOf = new Map<string, string[]>();
  for (const each of serviced) {
    servicesOf.set(each.workItemId, [...(servicesOf.get(each.workItemId) ?? []), each.serviceId]);
  }
  // And the types, for the same reason as the three above: `LabelledWorkItem`
  // carries four dimensions and a row handed over without one would report a
  // removal that touches nothing. This one needs no walk on the way out — a
  // type does not inherit, so what the row states is what it has.
  const typed = reader
    .select({ workItemId: workItemWorkItemType.workItemId, typeId: workItemWorkItemType.typeId })
    .from(workItemWorkItemType)
    .innerJoin(workItem, eq(workItemWorkItemType.workItemId, workItem.id))
    .where(inArray(workItem.workPackageId, ids))
    .orderBy(asc(workItemWorkItemType.typeId))
    .all();
  const typesOf = new Map<string, string[]>();
  for (const each of typed) {
    typesOf.set(each.workItemId, [...(typesOf.get(each.workItemId) ?? []), each.typeId]);
  }
  // The refs, read in the same transaction as the three label dimensions and
  // for the same reason: `LabelledWorkItem` carries them, and a row handed over
  // without its refs would report a removal that touches nothing. Ordered by
  // `position` so the list reads as it was built.
  const referenced = reader
    .select({
      id: workItemExternalRef.id,
      workItemId: workItemExternalRef.workItemId,
      systemId: workItemExternalRef.systemId,
      url: workItemExternalRef.url,
      name: workItemExternalRef.name,
    })
    .from(workItemExternalRef)
    .innerJoin(workItem, eq(workItemExternalRef.workItemId, workItem.id))
    .where(inArray(workItem.workPackageId, ids))
    .orderBy(asc(workItemExternalRef.position))
    .all();
  const refsOf = new Map<string, ExternalRef[]>();
  for (const each of referenced) {
    refsOf.set(each.workItemId, [
      ...(refsOf.get(each.workItemId) ?? []),
      { id: each.id, systemId: each.systemId, url: each.url, name: each.name },
    ]);
  }
  const workItems = rows.map((row) => ({
    ...row,
    teamIds: teamsOf.get(row.id) ?? [],
    tagIds: tagsOf.get(row.id) ?? [],
    serviceIds: servicesOf.get(row.id) ?? [],
    typeIds: typesOf.get(row.id) ?? [],
    externalRefs: refsOf.get(row.id) ?? [],
  }));
  const workPackages = reader
    .select({ id: workPackage.id, name: workPackage.name })
    .from(workPackage)
    .where(inArray(workPackage.id, ids))
    .all();
  const assignments = reader
    .select({
      workItemId: assignment.workItemId,
      stepId: assignment.stepId,
      personId: assignment.personId,
    })
    .from(assignment)
    .innerJoin(workItem, eq(assignment.workItemId, workItem.id))
    .where(inArray(workItem.workPackageId, ids))
    .all();
  const steps = [
    // Proof: removing deduplication or selecting global definitions failed both
    // actual label arrays (current-directory-effect-label-{dedup,scope}-v2).
    // Bypassing validated package reads made separate resource refusal/cascade
    // owners resolve without required values, with no point facts to mask this
    // boundary (current-directory-effect-label-validation-v2).
    ...new Map(
      ids.flatMap((workPackageId) =>
        readCatalogueStepsIn(reader, workPackageId).map(
          ({ id, name }) => [id, { id, name }] as const,
        ),
      ),
    ).values(),
  ];
  const named = [...new Set(assignments.map((each) => each.personId))];
  const people =
    named.length === 0
      ? []
      : reader
          .select({ id: person.id, name: person.name, kind: person.kind })
          .from(person)
          .where(inArray(person.id, named))
          .all();
  // Read in the same transaction as the rows above, so the numbers the
  // confirmation prints are the numbers the removal is about to release. A second
  // read afterwards would answer for a deployment that had moved on.
  const stated =
    teamId === null
      ? []
      : reader
          .select({
            workPackageId: workPackageTeamCapacity.workPackageId,
            size: workPackageTeamCapacity.size,
          })
          .from(workPackageTeamCapacity)
          .where(
            and(
              eq(workPackageTeamCapacity.serviceTeamId, teamId),
              inArray(workPackageTeamCapacity.workPackageId, ids),
            ),
          )
          .all();
  const usage: DirectoryUsageRows = {
    workItems,
    workPackages,
    assignments,
    steps,
    people,
    members,
    claims: [],
    machineCredentials: 0,
    capacityOf: new Map(stated.map((row) => [row.workPackageId, row.size])),
  };
  // Proof: omitting this boundary let the actual unresolved assignment read
  // resolve (current-directory-effect-assignment-validation-v2), before its removal tail.
  requireUsageFactsIn(reader, usage, assignments, 'assignment');
  return usage;
}

/**
 * The unrevoked machine credentials pinned to one person
 * (`machine_credential.person_id`, `wbs-machine-credentials`), with what their
 * revocation's audit row names.
 */
function liveMachineCredentialsOf(reader: Reader, personId: string) {
  return reader
    .select({
      id: machineCredential.id,
      organizationId: machineCredential.organizationId,
      source: machineCredential.source,
      issuedBy: machineCredential.issuedBy,
      issuer: machineCredential.issuer,
    })
    .from(machineCredential)
    .where(and(eq(machineCredential.personId, personId), isNull(machineCredential.revokedAt)))
    .all();
}

/**
 * A person's usage: what reaches their work packages, every claim their removal
 * takes, and the credentials pinned to them.
 */
function personUsageIn(
  reader: Reader,
  workPackageIds: readonly string[],
  personId: string,
): DirectoryUsageRows {
  const usage = usageRowsIn(reader, workPackageIds, []);
  const claims = claimsTakenWith(reader, personId);
  // Proof: omitting this boundary let the actual unresolved claim read resolve
  // (current-directory-effect-claim-validation-v2), before its removal tail.
  requireUsageFactsIn(reader, usage, claims, 'claim');
  return {
    ...usage,
    claims,
    machineCredentials: liveMachineCredentialsOf(reader, personId).length,
  };
}

/**
 * Every claim deleting `personId` takes: their own, and every claim delegated
 * under one of those, transitively (`parent_claim_id ON DELETE CASCADE`).
 * Ordered by work item, then step. A chain is as deep as the tree, and each
 * round reads one level by the `claim_by_parent` index.
 *
 * Proof: with the loop never entered, the SQLite certification's
 * `directory.removePerson:delegated-claims` case read the superagent's claim
 * alone in the usage; watched 2026-10-20.
 */
function claimsTakenWith(
  reader: Reader,
  personId: string,
): { workItemId: string; stepId: string | null; personId: string }[] {
  const columns = {
    id: claim.id,
    workItemId: claim.workItemId,
    stepId: claim.stepId,
    personId: claim.personId,
  };
  const taken = reader.select(columns).from(claim).where(eq(claim.personId, personId)).all();
  const seen = new Set(taken.map(({ id }) => id));
  for (let frontier = [...seen]; frontier.length > 0;) {
    const under = reader
      .select(columns)
      .from(claim)
      .where(inArray(claim.parentClaimId, frontier))
      .all()
      .filter(({ id }) => !seen.has(id));
    for (const each of under) seen.add(each.id);
    taken.push(...under);
    frontier = under.map(({ id }) => id);
  }
  return taken
    .map(({ workItemId, stepId, personId: holder }) => ({ workItemId, stepId, personId: holder }))
    .sort(
      (left, right) =>
        left.workItemId.localeCompare(right.workItemId) ||
        (left.stepId ?? '').localeCompare(right.stepId ?? ''),
    );
}

/**
 * Each catalog's root table and ownership side table, by name. Written out
 * rather than derived: the organization-local writes address them as raw SQL,
 * because the six side tables share a shape drizzle cannot express as one
 * parameter type.
 */
const CATALOG_TABLES: Readonly<
  Record<DirectoryCatalog, { readonly root: string; readonly side: string }>
> = {
  people: { root: 'person', side: 'person_organization' },
  teams: { root: 'service_team', side: 'service_team_organization' },
  services: { root: 'service', side: 'service_organization' },
  tags: { root: 'tag', side: 'tag_organization' },
  workItemTypes: { root: 'work_item_type', side: 'work_item_type_organization' },
  externalSystems: { root: 'external_system', side: 'external_system_organization' },
  resources: { root: 'resource', side: 'resource_organization' },
};

/** The work packages holding a work item this removal would touch, with no duplicates. */
function workPackagesOf(rows: readonly { workPackageId: string }[]): string[] {
  return [...new Set(rows.map((each) => each.workPackageId))];
}

/**
 * The global directory: teams, people, who belongs to which, and who is doing
 * what.
 *
 * One repository rather than three because the three are read together on
 * every request that needs any of them — a picker offers people grouped by
 * team, and splitting them would mean three round trips to answer one
 * question.
 *
 * Both `addTeam` and `addPerson` are idempotent **by name**, at the database
 * rather than by asking first: this list is typed into by everybody, two
 * people adding `Platform` at the same moment both pass a check-then-insert,
 * and only a constraint stops the second one.
 */
export class DirectoryRepository implements DirectoryStore {
  constructor(
    private readonly db: SQLiteBunDatabase,
    private readonly gate: Gate,
    private readonly assertTypeDeletionOpen?: () => void,
  ) {}

  legacyOrganizationId(): Promise<string | null> {
    return Promise.resolve(legacyOrganizationOf(this.db));
  }

  listMeasures(organizationId: string): Promise<MeasureDefinition[]> {
    return Promise.resolve(listMeasuresIn(this.db, organizationId));
  }

  async addMeasure(
    organizationId: string,
    toAdd: MeasureDefinition,
    stamp: WriteStamp,
  ): Promise<MeasureAdded> {
    return await this.gate.enter(() =>
      Promise.resolve(insertMeasure(this.db, organizationId, toAdd, stamp)),
    );
  }

  async patchMeasure(
    organizationId: string,
    next: MeasureDefinition,
    stamp: WriteStamp,
  ): Promise<MeasureWritten> {
    return await this.gate.enter(() =>
      Promise.resolve(updateMeasure(this.db, organizationId, next, stamp)),
    );
  }

  /** The facts keyed by the definition; see {@link usageOfMeasureIn}. */
  usageOfMeasure(organizationId: string, measureId: string): Promise<MeasureUsage> {
    return Promise.resolve(usageOfMeasureIn(this.db, organizationId, measureId));
  }

  async removeMeasure(
    organizationId: string,
    measureId: string,
    _stamp: WriteStamp,
  ): Promise<MeasureRemoved> {
    return await this.gate.enter(() =>
      Promise.resolve(deleteMeasure(this.db, organizationId, measureId)),
    );
  }

  inspectMissingOwnership(catalog: NamedCatalog, resourceId: string): Promise<void> {
    const { root, side } = CATALOG_TABLES[catalog];
    const present = this.db
      .all<{ id: string }>(sql`SELECT id FROM ${sql.raw(root)} WHERE id = ${resourceId}`)
      .at(0);
    if (present === undefined) return Promise.resolve();
    const owners = this.db.all<{ organization_id: string }>(
      sql`SELECT organization_id FROM ${sql.raw(side)} WHERE resource_id = ${resourceId}`,
    );
    // Proof: coercing this missing-map branch to absence made a present scoped
    // orphan answer not_found instead of throwing in the standalone DB test.
    if (owners.length === 0) throw new Error(`present ${catalog} directory row lacks ownership`);
    if (owners.length !== 1)
      throw new Error(`present ${catalog} directory row has conflicting ownership`);
    return Promise.resolve();
  }

  /**
   * One organization's catalog, read from its ownership side table: the side
   * row is both the ownership and the organization-local display name, so the
   * legacy root name is never read here. Ordered by that name; SQLite already
   * answers in that order from the `(organization_id, name)` unique index, and
   * the explicit ORDER BY keeps the order independent of the plan.
   *
   * Proof: each of the six organization predicates removed alone, and the tags
   * read switched to the root table, failed `lists only the organization's own
   * entries under their local names` in
   * `directory-organization.controller.db.test.ts`; watched 2026-09-27.
   */
  listInOrganization<C extends DirectoryCatalog>(
    catalog: C,
    organizationId: string,
  ): Promise<DirectoryCatalogRows[C]> {
    const readers: { [K in DirectoryCatalog]: () => Promise<DirectoryCatalogRows[K]> } = {
      people: () => this.listPeopleIn(organizationId),
      teams: () => this.listTeamsIn(organizationId),
      services: () => this.listNamedIn('services', organizationId),
      tags: () => this.listNamedIn('tags', organizationId),
      workItemTypes: () => this.listNamedIn('workItemTypes', organizationId),
      externalSystems: () => this.listNamedIn('externalSystems', organizationId),
      resources: () => this.listResourcesIn(organizationId),
    };
    return readers[catalog]();
  }

  /**
   * One organization's resources under their local names, the kind and unit
   * read off the root; ordered by the local name, as every catalog here is.
   */
  private async listResourcesIn(organizationId: string): Promise<Resource[]> {
    // Proof: returning the lazy query ran its SQL after queued borrowed snapshot expiry.
    return await Promise.resolve(
      this.db
        .select({
          id: resourceOrganization.resourceId,
          name: resourceOrganization.name,
          kind: resource.kind,
          unitLabel: resource.unitLabel,
        })
        .from(resourceOrganization)
        .innerJoin(resource, eq(resource.id, resourceOrganization.resourceId))
        .where(eq(resourceOrganization.organizationId, organizationId))
        .orderBy(asc(resourceOrganization.name))
        .all(),
    );
  }

  // One query per side table rather than one generic over them: the six side
  // tables share a shape drizzle cannot express as one parameter type.
  private listNamedIn(
    catalog: 'services' | 'tags' | 'workItemTypes' | 'externalSystems' | 'teams',
    organizationId: string,
  ): Promise<{ id: string; name: string }[]> {
    switch (catalog) {
      case 'services':
        return this.db
          .select({ id: serviceOrganization.resourceId, name: serviceOrganization.name })
          .from(serviceOrganization)
          .where(eq(serviceOrganization.organizationId, organizationId))
          .orderBy(asc(serviceOrganization.name));
      case 'tags':
        return this.db
          .select({ id: tagOrganization.resourceId, name: tagOrganization.name })
          .from(tagOrganization)
          .where(eq(tagOrganization.organizationId, organizationId))
          .orderBy(asc(tagOrganization.name));
      case 'workItemTypes':
        return this.db
          .select({ id: workItemTypeOrganization.resourceId, name: workItemTypeOrganization.name })
          .from(workItemTypeOrganization)
          .where(eq(workItemTypeOrganization.organizationId, organizationId))
          .orderBy(asc(workItemTypeOrganization.name));
      case 'externalSystems':
        return this.db
          .select({
            id: externalSystemOrganization.resourceId,
            name: externalSystemOrganization.name,
          })
          .from(externalSystemOrganization)
          .where(eq(externalSystemOrganization.organizationId, organizationId))
          .orderBy(asc(externalSystemOrganization.name));
      case 'teams':
        return this.db
          .select({ id: serviceTeamOrganization.resourceId, name: serviceTeamOrganization.name })
          .from(serviceTeamOrganization)
          .where(eq(serviceTeamOrganization.organizationId, organizationId))
          .orderBy(asc(serviceTeamOrganization.name));
    }
  }

  /**
   * @throws when a team owns a service of another organization.
   *
   * Proof: skipping the owner comparison made `refuses a team-service link
   * that crosses organizations` in `directory-organization.controller.db.test.ts`
   * answer 200 instead of 500, and an inner join on the service's owner made
   * `refuses a team-service link whose service has no owner` answer 200;
   * watched 2026-09-27.
   */
  private async listTeamsIn(organizationId: string): Promise<TeamWithServices[]> {
    const teams = await this.listNamedIn('teams', organizationId);
    const links = await this.db
      .select({
        teamId: teamService.teamId,
        serviceId: teamService.serviceId,
        serviceOwner: serviceOrganization.organizationId,
      })
      .from(teamService)
      .innerJoin(
        serviceTeamOrganization,
        eq(serviceTeamOrganization.resourceId, teamService.teamId),
      )
      .leftJoin(serviceOrganization, eq(serviceOrganization.resourceId, teamService.serviceId))
      .where(eq(serviceTeamOrganization.organizationId, organizationId))
      .orderBy(asc(teamService.serviceId));
    const servicesOf = new Map<string, string[]>();
    for (const link of links) {
      if (link.serviceOwner !== organizationId) {
        throw new Error(`a team of organization "${organizationId}" owns a foreign service`);
      }
      servicesOf.set(link.teamId, [...(servicesOf.get(link.teamId) ?? []), link.serviceId]);
    }
    return teams.map((each) => ({ ...each, serviceIds: servicesOf.get(each.id) ?? [] }));
  }

  /**
   * @throws when a person belongs to a team of another organization.
   *
   * Proof: skipping the owner comparison made `refuses a membership that
   * crosses organizations` in `directory-organization.controller.db.test.ts`
   * answer 200 instead of 500, and an inner join on the team's owner made
   * `refuses a membership whose team has no owner` answer 200; watched
   * 2026-09-27.
   */
  private async listPeopleIn(organizationId: string): Promise<PersonWithTeams[]> {
    const people = await this.db
      .select({
        id: personOrganization.resourceId,
        name: personOrganization.name,
        kind: person.kind,
        accountId: person.accountId,
      })
      .from(personOrganization)
      .innerJoin(person, eq(person.id, personOrganization.resourceId))
      .where(eq(personOrganization.organizationId, organizationId))
      .orderBy(asc(personOrganization.name));
    const memberships = await this.db
      .select({
        personId: personTeam.personId,
        serviceTeamId: personTeam.serviceTeamId,
        teamOwner: serviceTeamOrganization.organizationId,
      })
      .from(personTeam)
      .innerJoin(personOrganization, eq(personOrganization.resourceId, personTeam.personId))
      .leftJoin(
        serviceTeamOrganization,
        eq(serviceTeamOrganization.resourceId, personTeam.serviceTeamId),
      )
      .where(eq(personOrganization.organizationId, organizationId));
    const teamsOf = new Map<string, string[]>();
    for (const row of memberships) {
      if (row.teamOwner !== organizationId) {
        throw new Error(`a person of organization "${organizationId}" belongs to a foreign team`);
      }
      teamsOf.set(row.personId, [...(teamsOf.get(row.personId) ?? []), row.serviceTeamId]);
    }
    return people.map((each) => ({ ...each, teamIds: teamsOf.get(each.id) ?? [] }));
  }

  /**
   * Every team, by name.
   *
   * **The projection is written out**, and that is the point of it: a bare
   * `select()` reads every column drizzle knows about, so the retired
   * `service_team.size` used to travel from here into `/api/teams` without the
   * string `serviceTeam.size` appearing anywhere for a grep to find. Naming the
   * two columns is what makes `verify.md`'s grep for readers of that column
   * decisive — `capacity-per-work-package` D4, and this file is the one place the
   * column could still have been read by accident.
   *
   * Every other read of this table below is projected for the same reason.
   */
  async listTeams(): Promise<TeamWithServices[]> {
    const teams = await this.db
      .select({ id: serviceTeam.id, name: serviceTeam.name })
      .from(serviceTeam)
      .orderBy(asc(serviceTeam.name));
    // Two queries rather than a join, exactly as `listPeople` reads
    // memberships: a join would repeat each team's row once per service it
    // owns, and the caller would have to fold them back. The map is
    // directory-sized on both axes.
    const owned = await this.db
      .select({ teamId: teamService.teamId, serviceId: teamService.serviceId })
      .from(teamService)
      .orderBy(asc(teamService.serviceId));
    const servicesOf = new Map<string, string[]>();
    for (const row of owned) {
      servicesOf.set(row.teamId, [...(servicesOf.get(row.teamId) ?? []), row.serviceId]);
    }
    // A team owning nothing is the empty array rather than an absent field: the
    // signal reads "no team here owns this service", and an undefined would
    // make that sentence depend on which teams happened to have rows.
    return teams.map((each) => ({ ...each, serviceIds: servicesOf.get(each.id) ?? [] }));
  }

  async addTeam(toAdd: ServiceTeam, stamp: WriteStamp): Promise<ServiceTeam> {
    return await this.gate.enter(async () => {
      await this.db
        .insert(serviceTeam)
        .values({ ...toAdd, ...auditOnCreate(stamp) })
        .onConflictDoNothing();
      // The row that is there now, which is the earlier one when two arrived at
      // once. Returning `toAdd` would hand back an id nothing holds.
      const rows = await this.db
        .select({ id: serviceTeam.id, name: serviceTeam.name })
        .from(serviceTeam)
        .where(eq(serviceTeam.name, toAdd.name))
        .limit(1);
      const found = rows.at(0);
      if (found === undefined) throw new Error(`team vanished after insert: ${toAdd.name}`);
      return found;
    });
  }

  /** Maps a new owned root atomically with type-set manifest revision invalidation; other catalogs preserve project counters. */
  async mapInOrganization(
    catalog: DirectoryCatalog,
    resourceId: string,
    organizationId: string,
    name: string,
    stamp: WriteStamp,
  ): Promise<void> {
    const act = retainCatalogueStamp(stamp);
    await this.gate.enter(async () => {
      await Promise.resolve();
      // Proof: omitting this transaction retained a mapped type/advanced project after
      // caught native failure and unrelated outer commit; exact restore passed
      // (verification-project-manifest-20261119.json).
      this.db.transaction((tx) => {
        const { side } = CATALOG_TABLES[catalog];
        tx.run(
          sql`INSERT INTO ${sql.raw(side)} (resource_id, organization_id, name) VALUES (${resourceId}, ${organizationId}, ${name})`,
        );
        // Proof: omission left empty project revision2instead of3 after actual mapped
        // type creation; exact restore passed (verification-project-manifest-20261119.json).
        if (catalog === 'workItemTypes') {
          const projectIds = captureCatalogueProjectIdsIn(tx, organizationId, {
            scopeKind: 'organization',
            scopeId: organizationId,
          });
          touchCatalogueTargetsIn(tx, { workPackageIds: [], projectIds }, act);
        }
      });
    });
  }

  /**
   * Proof, each watched 2026-09-27 in
   * `directory-command-organization.controller.db.test.ts`:
   * - Finding the entry by resource id alone made `answers a foreign entry
   *   exactly as an absent one, changing nothing` answer 200 and rename B's
   *   tag.
   * - Skipping the name check made `renames only the organization-local
   *   name, refusing one another entry holds` answer 500, from the freeze
   *   trigger, instead of 409.
   * - Skipping the foreign-work-package check made `fails closed on a directory
   *   entry a foreign workPackage names` answer the rename with 200 instead of
   *   500.
   */
  async renameInOrganization(
    catalog: NamedCatalog,
    resourceId: string,
    organizationId: string,
    name: string,
    stamp: WriteStamp,
  ): Promise<OrganizationRenamed> {
    return await this.gate.enter(async () => {
      await Promise.resolve();
      const { root, side } = CATALOG_TABLES[catalog];
      return this.db.transaction((tx) => {
        const held = tx.get<{ id: string } | undefined>(
          sql`SELECT resource_id AS id FROM ${sql.raw(side)} WHERE resource_id = ${resourceId} AND organization_id = ${organizationId}`,
        );
        if (held === undefined) return { ok: false, reason: 'not_found' };
        const clash = tx.get<{ id: string } | undefined>(
          sql`SELECT resource_id AS id FROM ${sql.raw(side)} WHERE organization_id = ${organizationId} AND name = ${name} AND resource_id != ${resourceId}`,
        );
        if (clash !== undefined) return { ok: false, reason: 'taken' };
        tx.run(sql`UPDATE ${sql.raw(side)} SET name = ${name} WHERE resource_id = ${resourceId}`);
        tx.run(
          sql`UPDATE ${sql.raw(root)} SET updated_at = ${auditOnUpdate(stamp).updatedAt} WHERE id = ${resourceId}`,
        );
        const touched: Record<NamedCatalog, () => string[]> = {
          people: () => this.workPackagesReaching(tx, resourceId),
          teams: () => this.workPackagesLabelled(tx, resourceId),
          services: () => this.workPackagesServiced(tx, resourceId),
          tags: () => this.workPackagesTagged(tx, resourceId),
          workItemTypes: () => this.workPackagesTyped(tx, resourceId),
          resources: () => this.workPackagesNamingResource(tx, resourceId),
        };
        const workPackageIds = touched[catalog]();
        const outside = this.workPackagesOutsideIn(tx, workPackageIds, organizationId);
        if (outside.length > 0) {
          throw new Error(
            `${catalog} entry "${resourceId}" of organization "${organizationId}" is named by a foreign work package`,
          );
        }
        return { ok: true, workPackageIds };
      });
    });
  }

  /**
   * Proof, each arm disabled alone, watched 2026-09-27 against `fails closed on
   * an entry another organization reaches, whatever the write` in
   * `directory-command-organization.controller.db.test.ts` (200 instead of
   * 500):
   * - Failed alone: the assignment, capacity, a team's foreign member, a
   *   service's foreign owning team, and both scalar label arms.
   * - Failed only together with `renameInOrganization`'s foreign-work-package
   *   check, which also guards those renames: the work item team, service, tag
   *   and type label arms.
   * - Not observable alone: a person in a foreign team and a team owning a
   *   foreign service. `listInOrganization` already throws on such a link
   *   before any scoped write reads its target.
   */
  async foreignReferencesTo(
    catalog: NamedCatalog,
    resourceId: string,
    organizationId: string,
  ): Promise<string[]> {
    await Promise.resolve();
    const id = resourceId;
    const o = organizationId;
    const foreignWorkPackage = (column: string) =>
      sql.raw(
        `(SELECT organization_id FROM work_package_organization WHERE resource_id = ${column})`,
      );
    const foreignOwner = (side: string, column: string) =>
      sql.raw(`(SELECT organization_id FROM ${side} WHERE resource_id = ${column})`);
    const labelled = (relation: string, table: string, column: string) => sql`
      SELECT ${relation} || ':' || l.work_item_id AS ref FROM ${sql.raw(table)} AS l
        JOIN work_item AS w ON w.id = l.work_item_id
        WHERE l.${sql.raw(column)} = ${id} AND ${foreignWorkPackage('w.work_package_id')} IS NOT ${o}`;
    const scalar = (relation: string, column: string) => sql`
      SELECT ${relation} || ':' || w.id AS ref FROM work_item AS w
        WHERE w.${sql.raw(column)} = ${id} AND ${foreignWorkPackage('w.work_package_id')} IS NOT ${o}`;
    const arms: Record<NamedCatalog, SQL[]> = {
      people: [
        // Definitions can span packages in one organization; foreign definition ownership
        // still makes an assignment foreign even when its work item belongs here.
        // Proof: omitting either owner predicate made its current-directory foreign-reach
        // regression return [] instead of the assignment (delivery-directory-foreign-*-omission-v236).
        sql`SELECT 'assignment:' || l.work_item_id AS ref FROM assignment AS l
          JOIN work_item AS w ON w.id = l.work_item_id
          WHERE l.person_id = ${id} AND (${foreignWorkPackage('w.work_package_id')} IS NOT ${o}
            OR (SELECT organization_id FROM step_definition WHERE id = l.step_id) IS NOT ${o})`,
        sql`SELECT 'person_team:' || m.service_team_id AS ref FROM person_team AS m
          WHERE m.person_id = ${id} AND ${foreignOwner('service_team_organization', 'm.service_team_id')} IS NOT ${o}`,
      ],
      teams: [
        labelled('work_item_team', 'work_item_team', 'team_id'),
        scalar('work_item_service_team', 'service_team_id'),
        sql`SELECT 'work_package_team_capacity:' || c.work_package_id AS ref FROM work_package_team_capacity AS c
          WHERE c.service_team_id = ${id} AND ${foreignWorkPackage('c.work_package_id')} IS NOT ${o}`,
        sql`SELECT 'person_team:' || m.person_id AS ref FROM person_team AS m
          WHERE m.service_team_id = ${id} AND ${foreignOwner('person_organization', 'm.person_id')} IS NOT ${o}`,
        sql`SELECT 'team_service:' || t.service_id AS ref FROM team_service AS t
          WHERE t.team_id = ${id} AND ${foreignOwner('service_organization', 't.service_id')} IS NOT ${o}`,
      ],
      services: [
        labelled('work_item_service', 'work_item_service', 'service_id'),
        scalar('work_item_service_id', 'service_id'),
        sql`SELECT 'team_service:' || t.team_id AS ref FROM team_service AS t
          WHERE t.service_id = ${id} AND ${foreignOwner('service_team_organization', 't.team_id')} IS NOT ${o}`,
      ],
      tags: [labelled('work_item_tag', 'work_item_tag', 'tag_id')],
      workItemTypes: [labelled('work_item_type', 'work_item_work_item_type', 'type_id')],
      resources: [
        labelled('work_item_resource_demand', 'work_item_resource_demand', 'resource_id'),
        sql`SELECT 'work_package_resource_capacity:' || c.work_package_id AS ref FROM work_package_resource_capacity AS c
          WHERE c.resource_id = ${id} AND ${foreignWorkPackage('c.work_package_id')} IS NOT ${o}`,
      ],
    };
    return this.db
      .all<{ ref: string }>(sql.join(arms[catalog], sql` UNION ALL `))
      .map((row) => row.ref);
  }

  async workPackagesOutside(
    workPackageIds: readonly string[],
    organizationId: string,
  ): Promise<string[]> {
    await Promise.resolve();
    return this.workPackagesOutsideIn(this.db, workPackageIds, organizationId);
  }

  private workPackagesOutsideIn(
    reader: Pick<SQLiteBunDatabase, 'all'>,
    workPackageIds: readonly string[],
    organizationId: string,
  ): string[] {
    if (workPackageIds.length === 0) return [];
    const owned = new Set(
      reader
        .all<{ id: string }>(
          sql`SELECT resource_id AS id FROM work_package_organization WHERE organization_id = ${organizationId} AND resource_id IN (${sql.join(
            workPackageIds.map((id) => sql`${id}`),
            sql`, `,
          )})`,
        )
        .map((row) => row.id),
    );
    return workPackageIds.filter((id) => !owned.has(id));
  }

  /** Every resource in the global directory, by name. */
  async listResources(): Promise<Resource[]> {
    return this.db
      .select({
        id: resource.id,
        name: resource.name,
        kind: resource.kind,
        unitLabel: resource.unitLabel,
      })
      .from(resource)
      .orderBy(asc(resource.name));
  }

  /**
   * Adds a resource, or answers `taken` when the unique name index refuses it.
   * Not idempotent, unlike {@link DirectoryRepository.addTeam}: the row already
   * holding the name may carry another kind and unit.
   *
   * Proof: with the unique-violation branch removed, the conformance case
   * `directory.addResource:taken` failed SQLite certification on the escaped
   * unique violation; watched 2026-10-20.
   */
  async addResource(toAdd: Resource, stamp: WriteStamp): Promise<ResourceAdded> {
    return await this.gate.enter(async () => {
      await Promise.resolve();
      try {
        this.db
          .insert(resource)
          .values({ ...toAdd, ...auditOnCreate(stamp) })
          .run();
      } catch (err) {
        if (isUniqueViolation(err, UNIQUE_INDEXES.resourceName))
          return { ok: false, reason: 'taken' };
        throw err;
      }
      return { ok: true, resource: { ...toAdd } };
    });
  }

  /**
   * Renames a resource or changes its unit label, answering the work packages whose
   * demands or capacities name it. No work item is bumped: a rename changes
   * what a resource is called, not what any row states about it.
   */
  async patchResource(
    resourceId: string,
    patch: ResourcePatch,
    stamp: WriteStamp,
  ): Promise<ResourceWritten> {
    return await this.gate.enter(async () => {
      await Promise.resolve();
      try {
        return this.db.transaction((tx) => {
          const rows = tx
            .update(resource)
            .set({ ...patch, ...auditOnUpdate(stamp) })
            .where(eq(resource.id, resourceId))
            .returning({
              id: resource.id,
              name: resource.name,
              kind: resource.kind,
              unitLabel: resource.unitLabel,
            })
            .all();
          const patched = rows.at(0);
          if (patched === undefined) return { ok: false, reason: 'not_found' };
          return {
            ok: true,
            resource: patched,
            workPackageIds: this.workPackagesNamingResource(tx, resourceId),
          };
        });
      } catch (err) {
        if (isUniqueViolation(err, UNIQUE_INDEXES.resourceName))
          return { ok: false, reason: 'taken' };
        throw err;
      }
    });
  }

  /**
   * Sets or clears a resource's provider reference in one transaction with
   * its checks (`compute-providers` P3); a changed reference deletes the
   * report the old instance sent.
   */
  async setResourceProvider(
    resourceId: string,
    providerId: string | null,
    organizationId: string | null,
    stamp: WriteStamp,
  ): Promise<ResourceProviderSet> {
    return await this.gate.enter(async () => {
      await Promise.resolve();
      return this.db.transaction((tx): ResourceProviderSet => {
        const held = tx
          .select({ providerId: resource.providerId })
          .from(resource)
          .where(eq(resource.id, resourceId))
          .get();
        if (held === undefined) return { ok: false, reason: 'not_found' };
        if (providerId !== null) {
          const instance = tx
            .select({ organizationId: computeProvider.organizationId })
            .from(computeProvider)
            .where(eq(computeProvider.id, providerId))
            .get();
          // Proof: with this check removed, `refuses an id no instance holds,
          // unchanged` in `compute-provider.controller.db.test.ts` failed on
          // the foreign key with 500 instead of 404; watched 2026-10-22.
          if (instance === undefined) return { ok: false, reason: 'unknown_provider' };
          // Proof: with this check removed, `refuses a stranger's instance,
          // unchanged` in `compute-provider.controller.db.test.ts` stored B's
          // instance on A's resource; watched 2026-10-22.
          if (instance.organizationId !== organizationId)
            return { ok: false, reason: 'provider_not_in_organization' };
        }
        if (held.providerId !== providerId) {
          tx.update(resource)
            .set({ providerId, ...auditOnUpdate(stamp) })
            .where(eq(resource.id, resourceId))
            .run();
          // Proof: with this deletion removed, `drops the old instance report
          // when the reference moves` in `compute-provider.controller.db.test.ts`
          // kept one report; watched 2026-10-22.
          tx.delete(resourceCapacityReport)
            .where(eq(resourceCapacityReport.resourceId, resourceId))
            .run();
        }
        return { ok: true, workPackageIds: this.workPackagesNamingResource(tx, resourceId) };
      });
    });
  }

  /** The stated directory capacities of `resourceIds`, on this repository's connection. */
  async directoryCapacitiesOf(resourceIds: readonly string[]): Promise<ResourceCapacity[]> {
    if (resourceIds.length === 0) return [];
    // Proof: yielding before SQL let the capacity dispatch cross the borrowed commit.
    const rows = this.db
      .select({
        resourceId: resourceDirectoryCapacity.resourceId,
        units: resourceDirectoryCapacity.units,
      })
      .from(resourceDirectoryCapacity)
      .where(inArray(resourceDirectoryCapacity.resourceId, [...resourceIds]))
      .orderBy(asc(resourceDirectoryCapacity.resourceId))
      .all();
    return await Promise.resolve(rows);
  }

  /**
   * States or clears a directory capacity with its audit row in one
   * transaction (`wbs-shared-occupancy` S1, S11). The organization is the
   * resource's own `resource_organization` row: a legacy resource has none
   * and is refused `organization_required` (S2). The work packages it answers for
   * the announce (S7) are those that demand, state or hold the resource, the
   * holders being the organization's work packages whose claims occupy units of it
   * (review S3-1): a claim's `resources` can name a resource no demand or
   * capacity of its work package does.
   *
   * Proof: with the audit append removed, `writes one audit row per change,
   * never a journal entry` (directory-capacity.controller.db.test.ts) found no
   * row; with the organization refusal removed, the SQLite certification's
   * `directory.setDirectoryCapacity:state-clear-remove` failed on the audit
   * insert for the unowned stage; watched 2026-10-25.
   */
  async setDirectoryCapacity(
    resourceId: string,
    units: number | null,
    act: AuditedAct,
  ): Promise<DirectoryCapacitySet> {
    return await this.gate.enter(async () => {
      await Promise.resolve();
      return this.db.transaction((tx): DirectoryCapacitySet => {
        const held = tx
          .select({ organizationId: resourceOrganization.organizationId })
          .from(resource)
          .leftJoin(resourceOrganization, eq(resourceOrganization.resourceId, resource.id))
          .where(eq(resource.id, resourceId))
          .get();
        if (held === undefined) return { ok: false, reason: 'not_found' };
        const { organizationId } = held;
        if (organizationId === null) return { ok: false, reason: 'organization_required' };
        const before =
          tx
            .select({ units: resourceDirectoryCapacity.units })
            .from(resourceDirectoryCapacity)
            .where(eq(resourceDirectoryCapacity.resourceId, resourceId))
            .get()?.units ?? null;
        if (units === null)
          tx.delete(resourceDirectoryCapacity)
            .where(eq(resourceDirectoryCapacity.resourceId, resourceId))
            .run();
        else
          tx.insert(resourceDirectoryCapacity)
            .values({ resourceId, units, ...auditOnCreate(act.stamp) })
            .onConflictDoUpdate({
              target: resourceDirectoryCapacity.resourceId,
              set: { units, ...auditOnUpdate(act.stamp) },
            })
            .run();
        appendOrganizationAudit(tx, {
          id: act.auditId,
          organizationId,
          actorId: act.actor,
          action: 'directory_capacity_changed',
          subjectKind: 'resource',
          subjectId: resourceId,
          detail: { before, after: units },
          at: act.stamp.at,
        });
        return {
          ok: true,
          before,
          after: units,
          organizationId,
          // Proof: with the holders left out, `announces directory_changed to a
          // work package that holds the resource only through a claim`
          // (directory-capacity.controller.db.test.ts) found no announce for C,
          // and the SQLite certification's
          // `directory.setDirectoryCapacity:state-clear-remove` read `[]`;
          // watched 2026-11-01.
          workPackageIds: [
            ...new Set([
              ...this.workPackagesNamingResource(tx, resourceId),
              ...this.workPackagesHoldingResource(tx, resourceId, organizationId),
            ]),
          ].sort(),
        };
      });
    });
  }

  /**
   * What names one resource right now — a fast path for the confirmation.
   * {@link DirectoryRepository.removeResource} decides.
   */
  async usageOfResource(resourceId: string): Promise<ResourceUsageRows> {
    return await Promise.resolve(this.resourceUsageIn(this.db, resourceId));
  }

  /**
   * Counts, decides and deletes in one transaction — `removeTag`'s shape. The
   * demands and capacities are not deleted here: both cascade from the
   * resource, so the outgoing release's plain delete could not hit a constraint
   * it cannot see. The work items that lose a demand are bumped explicitly,
   * because a cascade moves no revision.
   *
   * Occupancies go by cascade too (`claim_occupancy.resource_id`); the claims
   * that held them stand, holding nothing of the removed resource.
   *
   * Proof: with the in-use refusal removed, the conformance case
   * `directory.removeResource:in-use-cascade` failed SQLite certification; with
   * `bumpWorkItems` removed, `moves the revision of every row a cascaded removal
   * takes a demand from` (resource.db.test.ts) read revision 1; both watched 2026-10-20.
   */
  async removeResource(
    resourceId: string,
    cascade: boolean,
    stamp: WriteStamp,
  ): Promise<ResourceRemoved> {
    return await this.gate.enter(async () => {
      await Promise.resolve();
      return this.db.transaction((tx) => {
        const usage = this.resourceUsageIn(tx, resourceId);
        const inUse =
          usage.demands.length > 0 ||
          usage.capacities.length > 0 ||
          usage.occupancies > 0 ||
          usage.directoryCapacity !== null;
        // Proof: removing outstandingUses admitted cascade deletion with unresolved runtime responsibility (2026-10-25).
        if ((!cascade && inUse) || (usage.outstandingUses ?? 0) > 0)
          return { ok: false, reason: 'in_use', usage };
        const demanded = [...new Set(usage.demands.map((each) => each.workItemId))];
        bumpWorkItems(tx, demanded, stamp);
        // Read before the delete cascades the occupancy away: a work package whose
        // only link is a standing claim's units is told too.
        // Proof: with this left out, `refuses deleting a resource a claim holds,
        // counting it, and cascades on confirmation` (resource-occupancy.db.test.ts)
        // announced no work package on SQLite; watched 2026-10-20.
        const occupying = tx
          .selectDistinct({ workPackageId: workItem.workPackageId })
          .from(claimOccupancy)
          .innerJoin(claim, eq(claim.id, claimOccupancy.claimId))
          .innerJoin(workItem, eq(workItem.id, claim.workItemId))
          .where(eq(claimOccupancy.resourceId, resourceId))
          .all();
        const removed = tx
          .delete(resource)
          .where(eq(resource.id, resourceId))
          .returning({ id: resource.id })
          .all();
        if (removed.length === 0) return { ok: false, reason: 'not_found' };
        return {
          ok: true,
          removal: {
            workItemIds: demanded,
            workPackageIds: [
              ...new Set([
                ...usage.rows.workPackages.map((each) => each.id),
                ...usage.capacities.map((each) => each.workPackageId),
                ...occupying.map((each) => each.workPackageId),
              ]),
            ].sort(),
          },
        };
      });
    });
  }

  /** The demands, capacities and work package rows that name one resource, read through `reader`. */
  private resourceUsageIn(reader: Reader, resourceId: string): ResourceUsageRows {
    // Proof: without pending acknowledgments, the late-cause regression deleted this resource with status 200 (2026-10-25).
    const tracked = reader
      .select({ count: sql<number>`count(*)` })
      .from(resourceUseRecord)
      .where(
        sql`json_extract(${resourceUseRecord.snapshot},'$.resourceId')=${resourceId} AND json_extract(${resourceUseRecord.snapshot},'$.source')='runtime' AND (${resourceUseRecord.state}!='release_verified' OR json_extract(${resourceUseRecord.snapshot},'$.pendingCleanupRequest')=1)`,
      )
      .get();
    if (tracked === undefined) throw new Error('runtime use count is absent');

    const demands = reader
      .select({
        workItemId: workItemResourceDemand.workItemId,
        resourceId: workItemResourceDemand.resourceId,
        units: workItemResourceDemand.units,
        workPackageId: workItem.workPackageId,
      })
      .from(workItemResourceDemand)
      .innerJoin(workItem, eq(workItem.id, workItemResourceDemand.workItemId))
      .where(eq(workItemResourceDemand.resourceId, resourceId))
      .orderBy(asc(workItemResourceDemand.workItemId))
      .all();
    const capacities = reader
      .select({
        workPackageId: workPackageResourceCapacity.workPackageId,
        units: workPackageResourceCapacity.units,
      })
      .from(workPackageResourceCapacity)
      .where(eq(workPackageResourceCapacity.resourceId, resourceId))
      .orderBy(asc(workPackageResourceCapacity.workPackageId))
      .all();
    const referenced = reader
      .select({ providerId: resource.providerId })
      .from(resource)
      .where(eq(resource.id, resourceId))
      .get();
    const occupying = reader
      .select({ workItemId: claim.workItemId })
      .from(claimOccupancy)
      .innerJoin(claim, eq(claim.id, claimOccupancy.claimId))
      .where(eq(claimOccupancy.resourceId, resourceId))
      .all();
    return {
      rows: usageRowsIn(reader, workPackagesOf(demands), []),
      demands: demands.map(({ workItemId, units }) => ({ workItemId, resourceId, units })),
      capacities,
      // Proof: with 0 here, the SQLite certification's
      // `directory.removeResource:in-use-cascade` case read no occupancy and
      // `refuses deleting a resource a claim holds` (resource-occupancy.db.test.ts)
      // deleted it; watched 2026-10-20.
      occupancies: new Set(occupying.map(({ workItemId }) => workItemId)).size,
      // A resource read away mid-removal names no instance; the removal's own
      // not-found answer covers it.
      // Proof: with null answered here, `names the resource's instance when
      // its removal is refused in_use` in `compute-provider.controller.db.test.ts`
      // read `providerId: null`; watched 2026-10-22.
      providerId: referenced?.providerId ?? null,
      // Proof: with null answered here, `refuses removing a resource with a
      // stated directory capacity, counting it` (directory-capacity.controller.db.test.ts)
      // and the SQLite certification's `directory.setDirectoryCapacity:state-clear-remove`
      // failed; watched 2026-10-25.
      directoryCapacity:
        reader
          .select({ units: resourceDirectoryCapacity.units })
          .from(resourceDirectoryCapacity)
          .where(eq(resourceDirectoryCapacity.resourceId, resourceId))
          .get()?.units ?? null,
      ...(tracked.count > 0 ? { outstandingUses: tracked.count } : {}),
    };
  }

  /** Every work package whose demands or capacities name the resource. */
  private workPackagesNamingResource(reader: Reader, resourceId: string): string[] {
    const demanding = reader
      .select({ workPackageId: workItem.workPackageId })
      .from(workItemResourceDemand)
      .innerJoin(workItem, eq(workItem.id, workItemResourceDemand.workItemId))
      .where(eq(workItemResourceDemand.resourceId, resourceId))
      .all();
    const stating = reader
      .select({ workPackageId: workPackageResourceCapacity.workPackageId })
      .from(workPackageResourceCapacity)
      .where(eq(workPackageResourceCapacity.resourceId, resourceId))
      .all();
    return [...new Set(workPackagesOf([...demanding, ...stating]))].sort();
  }

  /**
   * Every work package of `organizationId` whose claims hold units of the resource
   * (`claim_occupancy → claim → work_item → work_package_organization`), the
   * holders `ClaimStore.organizationOccupancyOf` counts; a holder in
   * another organization's work package is skipped as that read skips it.
   *
   * Proof: with the organization condition removed, the SQLite certification's
   * `directory.setDirectoryCapacity:state-clear-remove` also announced the
   * other organization's holder; watched 2026-11-01.
   */
  private workPackagesHoldingResource(
    reader: Reader,
    resourceId: string,
    organizationId: string,
  ): string[] {
    const holding = reader
      .select({ workPackageId: workItem.workPackageId })
      .from(claimOccupancy)
      .innerJoin(claim, eq(claim.id, claimOccupancy.claimId))
      .innerJoin(workItem, eq(workItem.id, claim.workItemId))
      .innerJoin(
        workPackageOrganization,
        eq(workPackageOrganization.resourceId, workItem.workPackageId),
      )
      .where(
        and(
          eq(claimOccupancy.resourceId, resourceId),
          eq(workPackageOrganization.organizationId, organizationId),
        ),
      )
      .all();
    return [...new Set(holding.map(({ workPackageId }) => workPackageId))];
  }

  /** Every tag in the global directory, by name — {@link DirectoryStore.listTeams}' shape. */
  async listTags(): Promise<Tag[]> {
    return this.db.select({ id: tag.id, name: tag.name }).from(tag).orderBy(asc(tag.name));
  }

  /**
   * Adds a tag, idempotently **by name**, and answers the row that is there.
   *
   * `addTeam`'s shape and `addTeam`'s argument: this list is typed into by
   * everybody, two people adding `regulatory` at the same moment both pass a
   * check-then-insert, and only the unique index stops the second one. What
   * comes back is the row the table holds — the *earlier* one when two arrived
   * at once — because returning `toAdd` would hand a caller an id nothing has.
   *
   * The projection is written out for `listTeams`' reason: a bare `select()`
   * would carry whatever columns this table grows, and a tag is deliberately
   * two of them.
   */
  async addTag(toAdd: Tag, stamp: WriteStamp): Promise<Tag> {
    return await this.gate.enter(async () => {
      await this.db
        .insert(tag)
        .values({ ...toAdd, ...auditOnCreate(stamp) })
        .onConflictDoNothing();
      const rows = await this.db
        .select({ id: tag.id, name: tag.name })
        .from(tag)
        .where(eq(tag.name, toAdd.name))
        .limit(1);
      const found = rows.at(0);
      if (found === undefined) throw new Error(`tag vanished after insert: ${toAdd.name}`);
      return found;
    });
  }

  /** Every service in the global directory, by name — {@link DirectoryStore.listTeams}' shape. */
  async listServices(): Promise<Service[]> {
    return this.db
      .select({ id: service.id, name: service.name })
      .from(service)
      .orderBy(asc(service.name));
  }

  /**
   * Adds a service, idempotently **by name**, and answers the row that is there
   * — {@link DirectoryRepository.addTag}'s shape and every one of its reasons.
   */
  async addService(toAdd: Service, stamp: WriteStamp): Promise<Service> {
    return await this.gate.enter(async () => {
      await this.db
        .insert(service)
        .values({ ...toAdd, ...auditOnCreate(stamp) })
        .onConflictDoNothing();
      const rows = await this.db
        .select({ id: service.id, name: service.name })
        .from(service)
        .where(eq(service.name, toAdd.name))
        .limit(1);
      const found = rows.at(0);
      if (found === undefined) throw new Error(`service vanished after insert: ${toAdd.name}`);
      return found;
    });
  }

  /**
   * Renames one team and replaces the services it owns, or reports the name
   * being held, the row being gone, or a service that is not there.
   *
   * A refused patch writes nothing. The team carries no revision of its own —
   * it is global rather than a satellite of any work package — so what tells an open
   * work package about the new name is the event the service publishes after this
   * commits, not a counter moved here. **The ownership map moves no revision
   * either, and that is the rule rather than an omission:** it labels no work
   * item and the scheduler never reads it, so a plan rendered a second ago is
   * still correct.
   *
   * **The services are validated before anything is written, inside the same
   * transaction** — `patchPerson`'s rule and its reason: returning from a
   * drizzle transaction callback *commits* it, so a refusal decided after the
   * name had been set would answer `unknown_service` and leave the rename in the
   * database. The ids are deduplicated here rather than trusted from the
   * caller, because the primary key would turn a client naming a service twice
   * into a 500 for a patch that means exactly what it says.
   *
   * Proof: with the `teamName` unique-violation branch removed, `refuses a name
   * another team holds, naming the survivor` fails with the raw
   * `SQLITE_CONSTRAINT_UNIQUE` instead of a refusal — the 500 this translation
   * exists to prevent. With the empty-`returning` branch reporting success,
   * `refuses a team that is not there` answers `ok` about a row nothing holds.
   * Both watched 2026-08-09.
   */
  async patchTeam(
    teamId: string,
    patch: TeamPatch,
    stamp: WriteStamp,
  ): Promise<ServiceTeamWritten> {
    return await this.gate.enter(async () => {
      await Promise.resolve();
      const wanted = patch.serviceIds === undefined ? null : [...new Set(patch.serviceIds)];
      try {
        return this.db.transaction((tx) => {
          const held = tx
            .select({ id: serviceTeam.id, name: serviceTeam.name })
            .from(serviceTeam)
            .where(eq(serviceTeam.id, teamId))
            .all();
          const team = held.at(0);
          if (team === undefined) return { ok: false, reason: 'not_found' };
          if (wanted !== null && wanted.length > 0) {
            const found = tx
              .select({ id: service.id })
              .from(service)
              .where(inArray(service.id, wanted))
              .all();
            if (found.length !== wanted.length) return { ok: false, reason: 'unknown_service' };
          }
          if (patch.name !== undefined) {
            tx.update(serviceTeam)
              .set({ name: patch.name, ...auditOnUpdate(stamp) })
              .where(eq(serviceTeam.id, teamId))
              .run();
          }
          if (wanted !== null) {
            // Whole-set semantics: the rows that were there go, whichever they
            // were. Deleting and re-inserting rather than diffing because the map
            // has no payload beyond the pair — there is nothing in a surviving row
            // worth keeping.
            tx.delete(teamService).where(eq(teamService.teamId, teamId)).run();
            if (wanted.length > 0) {
              tx.insert(teamService)
                .values(wanted.map((serviceId) => ({ teamId, serviceId, ...auditOnCreate(stamp) })))
                .run();
            }
          }
          const rows = tx
            .select({ id: serviceTeam.id, name: serviceTeam.name })
            .from(serviceTeam)
            .where(eq(serviceTeam.id, teamId))
            .all();
          const patched = rows.at(0);
          if (patched === undefined) throw new Error(`team vanished mid-patch: ${teamId}`);
          const serviceIds = tx
            .select({ serviceId: teamService.serviceId })
            .from(teamService)
            .where(eq(teamService.teamId, teamId))
            .orderBy(asc(teamService.serviceId))
            .all();
          // Read here rather than afterwards: these are the very rows the patch
          // is about, and a second read would answer for a directory that had
          // already moved on.
          return {
            ok: true,
            team: { ...patched, serviceIds: serviceIds.map((row) => row.serviceId) },
            workPackageIds: this.workPackagesLabelled(tx, teamId),
          };
        });
      } catch (err) {
        if (isUniqueViolation(err, UNIQUE_INDEXES.teamName)) return { ok: false, reason: 'taken' };
        throw err;
      }
    });
  }

  /**
   * Renames one tag, or reports the name being held or the row being gone —
   * {@link DirectoryRepository.renameTeam}'s shape exactly.
   *
   * A refused rename writes nothing. The tag carries no revision of its own, so
   * what tells an open work package about the new name is the event the service
   * publishes after this commits; the **work items** are not bumped, and that is
   * deliberate — a rename changes what a label is called, not which rows carry
   * it, so no journal entry is made stale by it.
   */
  async renameTag(tagId: string, name: string, stamp: WriteStamp): Promise<TagWritten> {
    return await this.gate.enter(async () => {
      await Promise.resolve();
      try {
        return this.db.transaction((tx) => {
          const rows = tx
            .update(tag)
            .set({ name, ...auditOnUpdate(stamp) })
            .where(eq(tag.id, tagId))
            .returning({ id: tag.id, name: tag.name })
            .all();
          const renamed = rows.at(0);
          if (renamed === undefined) return { ok: false, reason: 'not_found' };
          return { ok: true, tag: renamed, workPackageIds: this.workPackagesTagged(tx, tagId) };
        });
      } catch (err) {
        if (isUniqueViolation(err, UNIQUE_INDEXES.tagName)) return { ok: false, reason: 'taken' };
        throw err;
      }
    });
  }

  /**
   * Renames one service — {@link DirectoryRepository.renameTag}'s shape exactly,
   * including what it deliberately does **not** do.
   *
   * The work items are not bumped. A rename changes what a service is called,
   * not which rows deliver it, so no journal entry is made stale by it and no
   * undo has to refuse afterwards. What tells an open plan about the new name is
   * the event the service publishes once this commits.
   */
  async renameService(serviceId: string, name: string, stamp: WriteStamp): Promise<ServiceWritten> {
    return await this.gate.enter(async () => {
      await Promise.resolve();
      try {
        return this.db.transaction((tx) => {
          const rows = tx
            .update(service)
            .set({ name, ...auditOnUpdate(stamp) })
            .where(eq(service.id, serviceId))
            .returning({ id: service.id, name: service.name })
            .all();
          const renamed = rows.at(0);
          if (renamed === undefined) return { ok: false, reason: 'not_found' };
          return {
            ok: true,
            service: renamed,
            workPackageIds: this.workPackagesServiced(tx, serviceId),
          };
        });
      } catch (err) {
        if (isUniqueViolation(err, UNIQUE_INDEXES.serviceName))
          return { ok: false, reason: 'taken' };
        throw err;
      }
    });
  }

  async listPeople(): Promise<PersonWithTeams[]> {
    // Projected, as every read that crosses this boundary is: the audit columns
    // are recorded and not published, and a bare `select()` would put three
    // fields nobody asked for into `Person` and from there into the payload.
    const people = await this.db
      .select({ id: person.id, name: person.name, kind: person.kind, accountId: person.accountId })
      .from(person)
      .orderBy(asc(person.name));
    const memberships = await this.db
      .select({ personId: personTeam.personId, serviceTeamId: personTeam.serviceTeamId })
      .from(personTeam);
    const teamsOf = new Map<string, string[]>();
    for (const row of memberships) {
      teamsOf.set(row.personId, [...(teamsOf.get(row.personId) ?? []), row.serviceTeamId]);
    }
    // A person with no memberships is a free agent, and that is the empty
    // array rather than a magic team id — see `personTeam`'s note.
    return people.map((each) => ({ ...each, teamIds: teamsOf.get(each.id) ?? [] }));
  }

  /**
   * Adds a person and their memberships in **one** transaction, with the teams
   * read inside it.
   *
   * Still idempotent by name — two people typing `Kat` at the same moment must
   * not make two of her — but the memberships no longer ride behind the insert
   * on their own: `person_team.service_team_id` is a foreign key, so a team
   * removed while somebody had the picker open used to reach it and answer 500.
   *
   * Proof: with the `unknown_team` read removed, `refuses the whole create when
   * a teamId names a team that has been removed` fails on a 500 whose body is
   * not even JSON — the raw constraint failure this replaces; watched
   * 2026-08-09.
   */
  async addPerson(
    toAdd: PersonInsert,
    teamIds: readonly string[],
    stamp: WriteStamp,
  ): Promise<PersonAdded> {
    return await this.gate.enter(async () => {
      await Promise.resolve();
      const wanted = [...new Set(teamIds)];
      return this.db.transaction((tx) => {
        if (wanted.length > 0) {
          const held = tx
            .select({ id: serviceTeam.id })
            .from(serviceTeam)
            .where(inArray(serviceTeam.id, wanted))
            .all();
          if (held.length !== wanted.length) return { ok: false, reason: 'unknown_team' };
        }
        tx.insert(person)
          .values({ ...toAdd, ...auditOnCreate(stamp) })
          .onConflictDoNothing()
          .run();
        // The row that is there now, which is the earlier one when two arrived at
        // once. Returning `toAdd` would hand back an id nothing holds.
        const rows = tx
          .select({ id: person.id, name: person.name, kind: person.kind })
          .from(person)
          .where(eq(person.name, toAdd.name))
          .all();
        const found = rows.at(0);
        if (found === undefined) throw new Error(`person vanished after insert: ${toAdd.name}`);
        if (wanted.length > 0) {
          tx.insert(personTeam)
            .values(
              wanted.map((serviceTeamId) => ({
                personId: found.id,
                serviceTeamId,
                ...auditOnCreate(stamp),
              })),
            )
            .onConflictDoNothing()
            .run();
        }
        return { ok: true, person: found };
      });
    });
  }

  /**
   * Renames a person, marks them a person or an agent, and replaces their
   * memberships, in one transaction.
   *
   * **The teams are validated before anything is written, inside the same
   * transaction.** Returning from a drizzle transaction callback *commits* it,
   * so a refusal decided after the name had been set would answer
   * `unknown_team` and leave the rename in the database — the half-applied
   * state the spec says is not observable. Validating first is what makes the
   * refusal write nothing without needing a rollback.
   *
   * The ids are deduplicated here rather than trusted from the caller: the
   * primary key would refuse the second copy, turning a client sending a team
   * twice into a 500 for a patch that means exactly what it says.
   *
   * Proof: with the team validation moved below the name update, `refuses the
   * whole patch for a team that is not there, rename included` fails — `Katrin`
   * survived a patch that answered `unknown_team`. With the present-person
   * guard removed, `refuses a name of whitespace alone, and a person that is
   * not there` answers `ok` for an id nothing holds — a patch of no rows
   * reporting a person. With the
   * `personName` unique-violation branch removed, `refuses a name another person
   * holds, naming the survivor` fails with the raw `SQLITE_CONSTRAINT_UNIQUE`.
   * All watched 2026-08-09.
   */
  async patchPerson(
    personId: string,
    patch: PersonPatch,
    stamp: WriteStamp,
  ): Promise<PersonWritten> {
    return await this.gate.enter(async () => {
      await Promise.resolve();
      const wanted = patch.teamIds === undefined ? null : [...new Set(patch.teamIds)];
      try {
        return this.db.transaction((tx) => {
          const held = tx
            .select({ id: person.id })
            .from(person)
            .where(eq(person.id, personId))
            .all();
          if (held.length === 0) return { ok: false, reason: 'not_found' };
          if (wanted !== null && wanted.length > 0) {
            const found = tx
              .select({ id: serviceTeam.id })
              .from(serviceTeam)
              .where(inArray(serviceTeam.id, wanted))
              .all();
            if (found.length !== wanted.length) return { ok: false, reason: 'unknown_team' };
          }
          if (typeof patch.accountId === 'string' && !accountMayBind(tx, personId, patch.accountId))
            return { ok: false, reason: 'unknown_account' };
          if (patch.accountId !== undefined || patch.kind !== undefined) {
            const current = tx
              .select({ accountId: person.accountId, kind: person.kind })
              .from(person)
              .where(eq(person.id, personId))
              .get();
            if (current === undefined) throw new Error(`person "${personId}" vanished mid-patch`);
            const machines = liveMachineCredentialsOf(tx, personId).length;
            // Proof: with the account comparison removed, `refuses unbinding or
            // rebinding a person a live machine credential acts through` in
            // `machine-credential-admin.controller.db.test.ts` unbound the
            // person; with the kind comparison removed, `refuses turning an
            // agent with a live machine credential into a person` changed its
            // kind (200); watched 2026-10-22.
            const rebinds = patch.accountId !== undefined && patch.accountId !== current.accountId;
            const rekinds = patch.kind !== undefined && patch.kind !== current.kind;
            if ((rebinds || rekinds) && machines > 0)
              return { ok: false, reason: 'in_use', machineCredentials: machines };
          }
          // One `set`, not one per field: two updates would be two revisions of
          // the same row for a patch the caller sent as one thing, and the second
          // would have to be skipped when only the first field was named anyway.
          const columns = {
            ...(patch.name === undefined ? {} : { name: patch.name }),
            ...(patch.kind === undefined ? {} : { kind: patch.kind }),
            ...(patch.accountId === undefined ? {} : { accountId: patch.accountId }),
          };
          if (Object.keys(columns).length > 0) {
            // The stamp rides inside the guard, not outside it: this row's
            // `updated_at` moves when this row's own columns move, and a patch
            // that only re-drew the team map wrote nothing here to date.
            tx.update(person)
              .set({ ...columns, ...auditOnUpdate(stamp) })
              .where(eq(person.id, personId))
              .run();
          }
          if (wanted !== null) {
            tx.delete(personTeam).where(eq(personTeam.personId, personId)).run();
            if (wanted.length > 0) {
              tx.insert(personTeam)
                .values(
                  wanted.map((serviceTeamId) => ({
                    personId,
                    serviceTeamId,
                    ...auditOnCreate(stamp),
                  })),
                )
                .run();
            }
          }
          const rows = tx
            .select({
              id: person.id,
              name: person.name,
              kind: person.kind,
              accountId: person.accountId,
            })
            .from(person)
            .where(eq(person.id, personId))
            .all();
          const patched = rows.at(0);
          if (patched === undefined) throw new Error(`person vanished mid-patch: ${personId}`);
          const teamIds = tx
            .select({ serviceTeamId: personTeam.serviceTeamId })
            .from(personTeam)
            .where(eq(personTeam.personId, personId))
            .all();
          return {
            ok: true,
            person: { ...patched, teamIds: teamIds.map((row) => row.serviceTeamId) },
            workPackageIds: this.workPackagesReaching(tx, personId),
          };
        });
      } catch (err) {
        if (isUniqueViolation(err, UNIQUE_INDEXES.personName))
          return { ok: false, reason: 'taken' };
        throw err;
      }
    });
  }

  /**
   * {@link DirectoryStore.boundAccountOf}: `person.account_id`.
   *
   * @throws when no person has this id.
   */
  async boundAccountOf(personId: string): Promise<string | null> {
    await Promise.resolve();
    const row = this.db
      .select({ accountId: person.accountId })
      .from(person)
      .where(eq(person.id, personId))
      .get();
    if (row === undefined) throw new Error(`no person "${personId}" to read the binding of`);
    return row.accountId;
  }

  /**
   * The work packages a person's assignments reach into, read for the refusal that
   * names them.
   *
   * A **fast path**, never the authority: see {@link DirectoryStore.usageOfPerson}.
   * `members` is empty by construction — a person's own memberships name nobody
   * else, so a removal that would drop only them has nothing to warn about.
   */
  async usageOfPerson(personId: string): Promise<DirectoryUsageRows> {
    await Promise.resolve();
    return personUsageIn(this.db, this.workPackagesReaching(this.db, personId), personId);
  }

  /**
   * What points at one tag right now — a **fast path** for the confirmation,
   * never the authority for it. {@link DirectoryRepository.removeTag} decides.
   *
   * No `teamId` argument and so no capacity read: a tag has no pool, so
   * `capacityOf` stays empty and `directoryUsageOfTag` has nothing to release.
   * That the parameter is simply absent is the model rule in the signature.
   */
  async usageOfTag(tagId: string): Promise<DirectoryUsageRows> {
    await Promise.resolve();
    return usageRowsIn(this.db, this.workPackagesTagged(this.db, tagId), []);
  }

  /**
   * Counts, decides and deletes in **one** transaction — `removeTeam`'s shape
   * and `removeTeam`'s argument: the count *is* the decision, so a labelling
   * written between an unconfirmed caller's own count and this statement
   * refuses the removal rather than being deleted by it.
   *
   * **Two statements shorter than the team's**, and both absences are the
   * design. There is no `UPDATE … SET tagId = null`, because there is no column
   * — the labelling is rows in `work_item_tag` and the foreign key's cascade
   * takes them when the `tag` row goes. And there is no membership table to
   * clear: nobody belongs to a tag.
   *
   * The work items are still bumped, and that is not optional: their tag sets
   * changed, so a journal entry holding the old revision must not undo against
   * a plan whose labelling has moved under it. The cascade does not move a
   * revision, so this does it explicitly.
   *
   * Proof: `bumpWorkItems` removed and `moves the revision of every row that
   * lost a tag` fails on the row coming back at the revision it had — a stale
   * undo that this repo has already shipped once, for people. Watched
   * 2026-08-20.
   */
  async removeTag(tagId: string, cascade: boolean, stamp: WriteStamp): Promise<DirectoryRemoved> {
    return await this.gate.enter(async () => {
      await Promise.resolve();
      return this.db.transaction((tx) => {
        const labelled = tx
          .select({ id: workItem.id, workPackageId: workItem.workPackageId })
          .from(workItemTag)
          .innerJoin(workItem, eq(workItemTag.workItemId, workItem.id))
          .where(eq(workItemTag.tagId, tagId))
          .all();
        if (!cascade && labelled.length > 0) {
          return {
            ok: false,
            reason: 'in_use',
            usage: usageRowsIn(tx, workPackagesOf(labelled), []),
          };
        }
        bumpWorkItems(
          tx,
          labelled.map((each) => each.id),
          stamp,
        );
        // The `work_item_tag` rows are **not** deleted here: `tag_id` cascades,
        // which is the one place this dimension deliberately differs from
        // `step_progress`. See the migration for why a label may be taken by the
        // database where a statement about somebody's work may not.
        const removed = tx.delete(tag).where(eq(tag.id, tagId)).returning({ id: tag.id }).all();
        if (removed.length === 0) return { ok: false, reason: 'not_found' };
        return {
          ok: true,
          removal: {
            workItemIds: labelled.map((each) => each.id),
            workPackageIds: workPackagesOf(labelled),
          },
        };
      });
    });
  }

  /** Every external system in the global directory, by name. */
  async listExternalSystems(): Promise<ExternalSystem[]> {
    return this.db
      .select({ id: externalSystem.id, name: externalSystem.name })
      .from(externalSystem)
      .orderBy(asc(externalSystem.name));
  }

  /** Adds an archival vocabulary row, resolving a concurrent same-name insert. */
  async addExternalSystem(toAdd: ExternalSystem, stamp: WriteStamp): Promise<ExternalSystem> {
    return await this.gate.enter(async () => {
      await this.db
        .insert(externalSystem)
        .values({ ...toAdd, ...auditOnCreate(stamp) })
        .onConflictDoNothing();
      const rows = await this.db
        .select({ id: externalSystem.id, name: externalSystem.name })
        .from(externalSystem)
        .where(eq(externalSystem.name, toAdd.name))
        .limit(1);
      const found = rows.at(0);
      // Proof: querying a deliberately suffixed name made the SQLite import contract
      // fail here with `external system vanished after insert: Tracker`.
      if (found === undefined)
        throw new Error(`external system vanished after insert: ${toAdd.name}`);
      return found;
    });
  }

  /**
   * Every work item type in the global directory, by name —
   * {@link DirectoryRepository.listTags}' shape.
   */
  async listWorkItemTypes(): Promise<WorkItemType[]> {
    return this.db
      .select({ id: workItemType.id, name: workItemType.name })
      .from(workItemType)
      .orderBy(asc(workItemType.name));
  }

  /**
   * Adds a work item type, idempotently **by name**, answering the row that is
   * there — {@link DirectoryRepository.addTag}'s shape and every one of its
   * reasons, including returning the *earlier* row when two callers raced.
   */
  async addWorkItemType(toAdd: WorkItemType, stamp: WriteStamp): Promise<WorkItemType> {
    return await this.gate.enter(async () => {
      await this.db
        .insert(workItemType)
        .values({ ...toAdd, ...auditOnCreate(stamp) })
        .onConflictDoNothing();
      const rows = await this.db
        .select({ id: workItemType.id, name: workItemType.name })
        .from(workItemType)
        .where(eq(workItemType.name, toAdd.name))
        .limit(1);
      const found = rows.at(0);
      if (found === undefined)
        throw new Error(`work item type vanished after insert: ${toAdd.name}`);
      return found;
    });
  }

  /**
   * Renames one work item type — {@link DirectoryRepository.renameTag}'s shape
   * exactly, including what it deliberately does **not** do: the work items are
   * not bumped, because a rename changes what a label is called and not which
   * rows carry it, so no journal entry is made stale by it.
   */
  async renameWorkItemType(
    typeId: string,
    name: string,
    stamp: WriteStamp,
  ): Promise<WorkItemTypeWritten> {
    return await this.gate.enter(async () => {
      await Promise.resolve();
      try {
        return this.db.transaction((tx) => {
          const rows = tx
            .update(workItemType)
            .set({ name, ...auditOnUpdate(stamp) })
            .where(eq(workItemType.id, typeId))
            .returning({ id: workItemType.id, name: workItemType.name })
            .all();
          const renamed = rows.at(0);
          if (renamed === undefined) return { ok: false, reason: 'not_found' };
          return {
            ok: true,
            workItemType: renamed,
            workPackageIds: this.workPackagesTyped(tx, typeId),
          };
        });
      } catch (err) {
        if (isUniqueViolation(err, UNIQUE_INDEXES.workItemTypeName))
          return { ok: false, reason: 'taken' };
        throw err;
      }
    });
  }

  /**
   * What points at one work item type right now — a **fast path** for the
   * confirmation, never the authority for it.
   * {@link DirectoryRepository.removeWorkItemType} decides.
   *
   * No `teamId` argument and so no capacity read, for {@link usageOfTag}'s
   * reason: a type has no pool and nothing about it is ever spent.
   */
  async usageOfWorkItemType(typeId: string): Promise<DirectoryUsageRows> {
    await Promise.resolve();
    return usageRowsIn(this.db, this.workPackagesTyped(this.db, typeId), []);
  }

  /**
   * Counts what carries the type, refuses an unconfirmed removal that would
   * unlabel anything, and otherwise deletes the type — all in one transaction.
   * {@link DirectoryRepository.removeTag}'s shape and its argument.
   *
   * Typed bindings are released only if no protected Step would vanish. Definitions
   * and explicit package Step values retain their own lifetime.
   * Throws before SQLite access if the Source or loan has expired.
   *
   * The work items are still bumped, and that is not optional: their type sets
   * changed, so a journal entry holding the old revision must not undo against a
   * plan whose labelling has moved under it. The cascade does not move a
   * revision, so this does it explicitly.
   *
   * Proof: `bumpWorkItems` removed and `moves the revision of every row that
   * lost a type` fails on the row coming back at the revision it had — the same
   * stale undo `removeTag` carries a proof for, watched 2026-08-30.
   */
  async removeWorkItemType(
    typeId: string,
    cascade: boolean,
    stamp: WriteStamp,
  ): Promise<WorkItemTypeRemoved> {
    // Proof: removing admission made all four settled loans inspect the stamp getter
    // instead of rejecting for expiry (type-deletion-lifetime.db.test.ts).
    this.assertTypeDeletionOpen?.();
    const act = retainCatalogueStamp(stamp);
    return await this.gate.enter(async () => {
      await Promise.resolve();
      // Proof: removing the continuation check deleted the type in all six expired
      // public and borrowed transactions (type-deletion-lifetime.db.test.ts).
      this.assertTypeDeletionOpen?.();
      // Proof: omission retained type deletion/project advancement after caught native
      // failure and an unrelated outer commit; exact restore passed
      // (verification-project-manifest-20261119.json).
      return this.db.transaction((tx) => {
        const root = tx
          .select({ id: workItemType.id, organizationId: workItemTypeOrganization.organizationId })
          .from(workItemType)
          .leftJoin(
            workItemTypeOrganization,
            eq(workItemTypeOrganization.resourceId, workItemType.id),
          )
          .where(eq(workItemType.id, typeId))
          .get();
        if (root === undefined) return { ok: false, reason: 'not_found' };
        const labelled = tx
          .select({
            id: workItem.id,
            workPackageId: workItem.workPackageId,
            revision: workItem.revision,
          })
          .from(workItemWorkItemType)
          .innerJoin(workItem, eq(workItemWorkItemType.workItemId, workItem.id))
          .where(eq(workItemWorkItemType.typeId, typeId))
          .all();
        // An unowned root is the explicit legacy directory case; current scoped
        // removal has already admitted its actual organization mapping.
        const organizationId =
          root.organizationId === null
            ? null
            : readCatalogueId(root.organizationId, 'removed type organization');
        const labelledPackages = workPackagesOf(labelled);
        // Proof: skipping this check exposed in_use in the raw corrupted-foreign-label test.
        if (
          organizationId !== null &&
          this.workPackagesOutsideIn(tx, labelledPackages, organizationId).length > 0
        )
          throw new Error('catalogue work item type is carried by a foreign work package');
        if (!cascade && labelled.length > 0) {
          return {
            ok: false,
            reason: 'in_use',
            usage: usageRowsIn(tx, labelledPackages, []),
          };
        }
        const released = this.removeTypeBindingsIn(tx, typeId, organizationId);
        if (!released.ok) return released;
        if (labelled.length > 0) {
          const revisions = new Map(labelled.map(({ id, revision }) => [id, revision + 1]));
          // Proof: forwarding stamp here wrote 900 rather than the retained 300
          // in the queued type removal audit test.
          const advanced = tx
            .update(workItem)
            .set({ revision: bumpedWorkItem, ...auditOnUpdate(act) })
            .where(inArray(workItem.id, [...revisions.keys()]))
            .returning({ id: workItem.id, revision: workItem.revision })
            .all();
          // Proof: bypassing the receipt committed the cascade without advancing
          // the labelled row in the native UPDATE suppression control.
          if (
            advanced.length !== revisions.size ||
            advanced.some(({ id, revision }) => revisions.get(id) !== revision)
          )
            throw new Error('work item type label revision did not advance');
        }
        // The `work_item_work_item_type` rows are **not** deleted here: `type_id`
        // cascades, for `work_item_tag`'s reason unchanged — a label may be taken
        // by the database where a statement about somebody's work may not.
        const removed = tx
          .delete(workItemType)
          .where(eq(workItemType.id, typeId))
          .returning({ id: workItemType.id })
          .all();
        // Proof: treating a suppressed legacy DELETE as not_found advanced the
        // labelled row from revision 2 to 3 while the outer writer committed.
        if (removed.length !== 1 || removed.at(0)?.id !== root.id)
          throw new Error('work item type did not delete');
        // Proof: omission left empty project revision3instead of4 after successful
        // unused-type deletion; exact restore passed (verification-project-manifest-20261119.json).
        if (organizationId !== null) {
          const projectIds = captureCatalogueProjectIdsIn(tx, organizationId, {
            scopeKind: 'organization',
            scopeId: organizationId,
          });
          // Proof: omitting package targets left both revisions unchanged in the bound-unused deletion test.
          touchCatalogueTargetsIn(tx, { workPackageIds: released.workPackageIds, projectIds }, act);
        }
        return {
          ok: true,
          removal: {
            workItemIds: labelled.map((each) => each.id),
            workPackageIds: [...new Set([...labelledPackages, ...released.workPackageIds])],
          },
        };
      });
    });
  }

  /** Releases typed bindings only after testing the simultaneous label and binding removal. */
  private removeTypeBindingsIn(db: Drizzle, typeId: string, organizationId: string | null) {
    const stored = db
      .select({ id: stepBinding.id })
      .from(stepBinding)
      .where(eq(stepBinding.workItemTypeId, typeId))
      .all();
    if (stored.length === 0) return { ok: true, workPackageIds: [] } as const;
    // Proof: bypassing this check replaced the raw unowned-binding diagnostic.
    if (organizationId === null) throw new Error('catalogue binding has an unowned work item type');
    const captured = captureOrganizationStepUsageIn(db, organizationId);
    const bindings = captured.bindings.filter((binding) => binding.workItemTypeId === typeId);
    // Proof: skipping this check reached the native FK error instead of the
    // ownership diagnostic in the raw foreign-binding test.
    if (bindings.length !== stored.length)
      throw new Error('catalogue work item type bindings are foreign');
    const usage = projectTypeDeletionUsage(captured, typeId);
    // Proof: skipping this refusal made the mounted estimate case succeed with HTTP 200.
    if (usage.count > 0) return { ok: false, reason: 'step_nodes_in_use', ...usage } as const;
    const targets = mergeCatalogueTargets(
      bindings.map((binding) => ({
        projectIds: [],
        workPackageIds: captured.chains
          .filter(
            (chain) =>
              binding.scopeKind === 'organization' ||
              (binding.scopeKind === 'project' && binding.scopeId === chain.projectId) ||
              (binding.scopeKind === 'space' && binding.scopeId === chain.spaceId),
          )
          .map((chain) => chain.workPackageId),
      })),
    );
    const deleted = db
      .delete(stepBinding)
      .where(
        and(eq(stepBinding.organizationId, organizationId), eq(stepBinding.workItemTypeId, typeId)),
      )
      .returning({ id: stepBinding.id })
      .all();
    const released = new Set(deleted.map(({ id }) => id));
    // Proof: without the receipt check, a suppressed binding DELETE hit the
    // root FK instead of the targeted native diagnostic.
    if (
      released.size !== bindings.length ||
      bindings.some(({ bindingId }) => !released.has(bindingId))
    )
      throw new Error('catalogue work item type bindings did not delete');
    return { ok: true, workPackageIds: targets.workPackageIds } as const;
  }

  /**
   * What points at one service right now — a **fast path** for the
   * confirmation, never the authority for it.
   * {@link DirectoryRepository.removeService} decides.
   *
   * No `teamId` argument and so no capacity read, for {@link usageOfTag}'s
   * reason: a service has no pool. The `team_service` rows the removal will also
   * take are deliberately not read here either — losing an ownership claim about
   * a service that is going is not an effect on any plan (design.md D7).
   */
  async usageOfService(serviceId: string): Promise<DirectoryUsageRows> {
    await Promise.resolve();
    return usageRowsIn(this.db, this.workPackagesServiced(this.db, serviceId), []);
  }

  /**
   * Counts, decides and deletes in **one** transaction —
   * {@link DirectoryRepository.removeTag}'s shape and its argument: the count is
   * **itself** the decision, so a labelling written between an unconfirmed
   * caller's own count and this statement refuses the removal rather than being
   * deleted by it.
   *
   * There is no `UPDATE work_item SET service_id = null` here and that is the
   * design, not an omission: the column's `ON DELETE SET NULL` clears it, which
   * is the one place this dimension differs from the tag's cascade-of-rows. The
   * `team_service` rows go the same way, on their own foreign key.
   *
   * The work items **are** bumped explicitly, because neither a `SET NULL` nor a
   * cascade moves a revision, and a journal entry holding the old one must not
   * undo against a row whose service has changed under it. `removeTag`'s
   * argument, and the stale undo this repo has already shipped once for people.
   */
  async removeService(
    serviceId: string,
    cascade: boolean,
    stamp: WriteStamp,
  ): Promise<DirectoryRemoved> {
    return await this.gate.enter(async () => {
      await Promise.resolve();
      return this.db.transaction((tx) => {
        // Off the join since task 10.2, `removeTag`'s read exactly. The column is
        // not consulted: a row this release labelled has no `service_id` to find,
        // so the old read would have bumped no revision and confirmed no usage for
        // exactly the rows the removal actually empties.
        const labelled = tx
          .select({ id: workItem.id, workPackageId: workItem.workPackageId })
          .from(workItemService)
          .innerJoin(workItem, eq(workItemService.workItemId, workItem.id))
          .where(eq(workItemService.serviceId, serviceId))
          .all();
        if (!cascade && labelled.length > 0) {
          return {
            ok: false,
            reason: 'in_use',
            usage: usageRowsIn(tx, workPackagesOf(labelled), []),
          };
        }
        bumpWorkItems(
          tx,
          labelled.map((each) => each.id),
          stamp,
        );
        const removed = tx
          .delete(service)
          .where(eq(service.id, serviceId))
          .returning({ id: service.id })
          .all();
        if (removed.length === 0) return { ok: false, reason: 'not_found' };
        return {
          ok: true,
          removal: {
            workItemIds: labelled.map((each) => each.id),
            workPackageIds: workPackagesOf(labelled),
          },
        };
      });
    });
  }

  /** The same for a team: the work packages it labels work in, the people in it, and its own row. */
  async usageOfTeam(teamId: string): Promise<DirectoryUsageRows> {
    await Promise.resolve();
    return usageRowsIn(
      this.db,
      this.workPackagesLabelled(this.db, teamId),
      this.membersOf(this.db, teamId),
      teamId,
    );
  }

  /**
   * Counts, decides and deletes in **one** transaction. The raw stamp and reach
   * capability are detached before the write turn; reach is not an actor identity.
   *
   * The count is inside because it *is* the decision, not a report about it —
   * the rule `StepRepository.remove` sets out at length. An assignment written
   * between an unconfirmed caller's own count and this statement refuses the
   * removal rather than being deleted by it: the usage that caller was shown
   * never mentioned it.
   *
   * The assignments are deleted **explicitly** although `assignment.person_id`
   * cascades, and the memberships although `person_team.person_id` does, so
   * that what this reports having removed is what these statements removed
   * rather than what the database did behind them.
   *
   * Proof, both watched 2026-08-09: with this transaction's own count made
   * unreachable, so that only the caller's earlier read decides, `refuses a
   * removal when an assignment lands after the count` deletes the person and
   * the assignment the caller was never shown. With `bumpWorkItems` removed,
   * `removes a person on the second, explicit call, and moves what lost a row`
   * fails on the work item's revision — a journal entry holding the old number
   * would have undone against a directory that had changed under it.
   */
  async removePerson(
    personId: string,
    cascade: boolean,
    stamp: WriteStamp,
    reach: MachineCredentialReach,
  ): Promise<PersonRemoved> {
    // Proof: directory-stamp-snapshot: removing this boundary failed `retains raw directory stamp and reach before the queued removal owner`;
    // restored GREEN with the named diagnostic (task-4.1 guard-faults receipt, 2026-11-10).
    stamp = structuredClone(stamp);
    // Proof: directory-reach-snapshot: removing this boundary failed `refuses raw directory reach escalation while its removal waits for the owner`;
    // restored GREEN with the named diagnostic (task-4.1 guard-faults receipt, 2026-11-10).
    reach = structuredClone(reach);
    return await this.gate
      .enter(async () => {
        await Promise.resolve();
        return this.db.transaction((tx): PersonRemoved => {
          const held = tx
            .select({ workItemId: assignment.workItemId })
            .from(assignment)
            .where(eq(assignment.personId, personId))
            .all();
          // Own and delegated: the delegated go by the parent cascade, and their
          // work items' revisions move with the rest.
          const claimed = claimsTakenWith(tx, personId);
          const machines = liveMachineCredentialsOf(tx, personId);
          // Proof: with `claimed` left out of this test, the SQLite certification's
          // `directory.removePerson:claims-in-use` case failed; watched 2026-10-19.
          // Proof: with `machines` left out of this test, `refuses removing a
          // person with a live machine credential unless cascaded` in
          // `machine-credential-admin.controller.db.test.ts` removed the person
          // unconfirmed; watched 2026-10-22.
          if (!cascade && (held.length > 0 || claimed.length > 0 || machines.length > 0)) {
            return {
              ok: false,
              reason: 'in_use',
              usage: personUsageIn(tx, this.workPackagesReaching(tx, personId), personId),
            };
          }
          // Proof: with this refusal removed, `refuses a member's cascade over
          // another account's agent's credential` and `refuses a machine key's
          // cascade over its own person` in
          // `machine-credential-admin.controller.db.test.ts` removed the person
          // and revoked the credentials (200); watched 2026-10-22.
          if (machines.length > 0 && !reachesPerson(tx, personId, reach))
            return { ok: false, reason: 'forbidden' };
          const workPackageIds = this.workPackagesReaching(tx, personId);
          tx.delete(assignment).where(eq(assignment.personId, personId)).run();
          // Delegated claims under these go with them: `parent_claim_id` cascades.
          tx.delete(claim).where(eq(claim.personId, personId)).run();
          // The rows the retired operator link pinned to this person admit
          // nothing (`wbs-machine-credentials` A18) and go with it, unasked:
          // `external_identity.person_id` has no `ON DELETE` action. This write
          // is the column's last use until a cleanup change drops it.
          // Proof: with this delete removed, `removes a person with a pinned row
          // unconfirmed, taking the inert row with it`
          // (`fleet-credential.controller.db.test.ts`) answered 500 on the
          // foreign key; watched 2026-10-25.
          tx.delete(externalIdentity).where(eq(externalIdentity.personId, personId)).run();
          // Proof: without this, the confirmed removals in `refuses removing a
          // person with a live machine credential unless cascaded` and `removes a
          // person whose credentials are all revoked …` failed on the
          // `machine_credential.person_id` foreign key (500); watched 2026-10-22.
          removeMachineCredentialsOf(tx, personId, machines, stamp);
          tx.delete(personTeam).where(eq(personTeam.personId, personId)).run();
          // Capture before the parent delete cascades its links; revision updates share this transaction.
          const spaces = tx
            .select({ id: spacePerson.spaceId })
            .from(spacePerson)
            .where(eq(spacePerson.personId, personId))
            .orderBy(asc(spacePerson.spaceId))
            .all();
          const removed = tx.delete(person).where(eq(person.id, personId)).returning().all();
          // Nothing was deleted, so there was nothing here to delete: somebody
          // else's removal committed first. This request changed nothing and must
          // move no revision — the two deletes above touched nothing for the same
          // reason.
          if (removed.length === 0) return { ok: false, reason: 'not_found' };
          for (const space of spaces) bumpSpaceRevision(tx, space.id, stamp.at);
          // Proof: with `claimed` read as the person's own claims alone, the
          // SQLite `directory.removePerson:delegated-claims` case found the
          // worker's work item missing from the removal; watched 2026-10-20.
          const workItemIds = [...new Set([...held, ...claimed].map((each) => each.workItemId))];
          bumpWorkItems(tx, workItemIds, stamp);
          return { ok: true, removal: { workItemIds, workPackageIds } };
        });
      })
      .catch((failure: unknown) => {
        /* Proof: aggregate-classification-directory-remove: broken owner dependency propagates aggregate; distinct from native paired-failure control.
         * preserves an unexpected aggregate from the actual owner dependency at directory-remove
         * failed with the injected fault and passed after restoration (task-2.5 current receipt). */
        if (failure instanceof LastSuperAdmin)
          return { ok: false, reason: 'last_super_admin' } as const;
        throw failure;
      });
  }

  /**
   * Removes a team and revises every work item losing its join membership once.
   * The legacy singleton is cleared separately, without a second revision bump.
   *
   * Proof: restoring legacy-only revision stamping made `stamps each affected
   * row once when removing team zzz` fail (revision 1, expected 2; updatedAt 1,
   * expected 42), and `refuses a rename undo after removal of a secondary team`
   * fail with `expected a refusal, got: rename “Renamed”`.
   *
   * `work_item.service_team_id` carries a foreign key with no `ON DELETE`
   * action — measured 2026-08-14, against what this comment claimed — so the
   * database refuses this delete outright while any work item still names the
   * team, and cleans up nothing. The `UPDATE` below is what makes the removal
   * possible at all; without it the team can never be deleted, which is the
   * same bug wearing the opposite hat. The join rows need no statement: they
   * cascade.
   *
   * Proof, both watched 2026-08-09: with the label update removed, `a cascade
   * nulls every label and moves those work items' revisions` fails on the
   * dangling id the test reads back off the work item — the dangle nothing else
   * would ever have reported. With this transaction's own count made
   * unreachable, `refuses a team removal when a membership or a label lands
   * after the count` takes both with it.
   */
  async removeTeam(teamId: string, cascade: boolean, stamp: WriteStamp): Promise<DirectoryRemoved> {
    return await this.gate.enter(async () => {
      await Promise.resolve();
      return this.db.transaction((tx) => {
        // Through the join, which is where a work item's teams live since
        // `team-sets`. The `UPDATE` below still nulls the column beside it, and
        // the join rows go by the cascade.
        const labelled = tx
          .select({ id: workItem.id, workPackageId: workItem.workPackageId })
          .from(workItemTeam)
          .innerJoin(workItem, eq(workItemTeam.workItemId, workItem.id))
          .where(eq(workItemTeam.teamId, teamId))
          .all();
        const members = this.membersOf(tx, teamId);
        if (!cascade && (labelled.length > 0 || members.length > 0)) {
          return {
            ok: false,
            reason: 'in_use',
            // The capacity rows are read in this same transaction as the count
            // that refused, so the numbers the confirmation names are the ones
            // that were in force when the removal was refused — see
            // {@link DirectoryUsageRows.capacityOf}. Per work package since
            // `capacity-per-work-package`: the team row this used to read carried one
            // number for every plan, and there is no such number now.
            usage: usageRowsIn(tx, workPackagesOf(labelled), members, teamId),
          };
        }
        bumpWorkItems(
          tx,
          labelled.map((each) => each.id),
          stamp,
        );
        tx.update(workItem)
          .set({ serviceTeamId: null, ...auditOnUpdate(stamp) })
          .where(eq(workItem.serviceTeamId, teamId))
          .run();
        tx.delete(personTeam).where(eq(personTeam.serviceTeamId, teamId)).run();
        // Capture before the parent delete cascades its links; revision updates share this transaction.
        const spaces = tx
          .select({ id: spaceTeam.spaceId })
          .from(spaceTeam)
          .where(eq(spaceTeam.serviceTeamId, teamId))
          .orderBy(asc(spaceTeam.spaceId))
          .all();
        const removed = tx
          .delete(serviceTeam)
          .where(eq(serviceTeam.id, teamId))
          .returning({ id: serviceTeam.id })
          .all();
        if (removed.length === 0) return { ok: false, reason: 'not_found' };
        for (const space of spaces) bumpSpaceRevision(tx, space.id, stamp.at);
        return {
          ok: true,
          removal: {
            workItemIds: labelled.map((each) => each.id),
            workPackageIds: workPackagesOf(labelled),
          },
        };
      });
    });
  }

  /** Every work package holding a work item this person is assigned on or holds a claim on. */
  private workPackagesReaching(reader: Reader, personId: string): string[] {
    return workPackagesOf([
      ...reader
        .select({ workPackageId: workItem.workPackageId })
        .from(assignment)
        .innerJoin(workItem, eq(assignment.workItemId, workItem.id))
        .where(eq(assignment.personId, personId))
        .all(),
      ...reader
        .select({ workPackageId: workItem.workPackageId })
        .from(claim)
        .innerJoin(workItem, eq(claim.workItemId, workItem.id))
        .where(eq(claim.personId, personId))
        .all(),
    ]);
  }

  /**
   * Every work package holding a work item labelled with this team — **any** row,
   * leaves and parents alike.
   *
   * The "any row" is the load-bearing word, and it is what makes inheritance
   * need no widening anywhere: a leaf draws its pool from the nearest labelled
   * ancestor, `effectiveTeamOf` walks `parentId` and never leaves a work package, so
   * a work package with an inheriting leaf always holds the labelled ancestor and is
   * already in this list.
   *
   * Proof: narrowed to rows nothing calls a parent, and
   * `tells a workPackage the team reaches only through inheritance` failed with
   * `[]` where one `directory_changed` was owed — a plan whose every date had
   * just moved, and nobody told. Watched 2026-08-12.
   */
  private workPackagesLabelled(reader: Reader, teamId: string): string[] {
    return workPackagesOf(
      reader
        .select({ workPackageId: workItem.workPackageId })
        .from(workItemTeam)
        .innerJoin(workItem, eq(workItemTeam.workItemId, workItem.id))
        .where(eq(workItemTeam.teamId, teamId))
        .all(),
    );
  }

  /** {@link workPackagesLabelled} for the other dimension: the work packages holding a tagged row. */
  private workPackagesTagged(reader: Reader, tagId: string): string[] {
    return workPackagesOf(
      reader
        .select({ workPackageId: workItem.workPackageId })
        .from(workItemTag)
        .innerJoin(workItem, eq(workItemTag.workItemId, workItem.id))
        .where(eq(workItemTag.tagId, tagId))
        .all(),
    );
  }

  /**
   * {@link workPackagesTagged} for the fourth dimension: the work packages holding a row
   * that carries this type, read through the join because there is no column.
   * That method line for line, and the sameness is deliberate — the two
   * dimensions are stored alike and differ only in whether a *read* walks the
   * tree, which this query does not do for either.
   */
  private workPackagesTyped(reader: Reader, typeId: string): string[] {
    return workPackagesOf(
      reader
        .select({ workPackageId: workItem.workPackageId })
        .from(workItemWorkItemType)
        .innerJoin(workItem, eq(workItemWorkItemType.workItemId, workItem.id))
        .where(eq(workItemWorkItemType.typeId, typeId))
        .all(),
    );
  }

  /**
   * {@link workPackagesTagged} for the third dimension: the work packages holding a row
   * that names this service.
   *
   * `workPackagesTagged` line for line since task 10.2. The sentence that stood here
   * — "no join to read, the label is a column, so this is the only one of the
   * three that asks `work_item` alone" — was the singleton's, and reading the
   * column now would name the work packages the *outgoing* release labelled and miss
   * every row this one has written.
   */
  private workPackagesServiced(reader: Reader, serviceId: string): string[] {
    return workPackagesOf(
      reader
        .select({ workPackageId: workItem.workPackageId })
        .from(workItemService)
        .innerJoin(workItem, eq(workItemService.workItemId, workItem.id))
        .where(eq(workItemService.serviceId, serviceId))
        .all(),
    );
  }

  /** The people in one team, by name, which is the order a confirmation reads them in. */
  private membersOf(reader: Reader, teamId: string): { id: string; name: string }[] {
    return reader
      .select({ id: person.id, name: person.name })
      .from(person)
      .innerJoin(personTeam, eq(personTeam.personId, person.id))
      .where(eq(personTeam.serviceTeamId, teamId))
      .orderBy(asc(person.name))
      .all();
  }

  /**
   * Joins only this work package's assignments and their person names in one statement.
   * The work-item work-package/id index leads into the assignment and person primary keys.
   *
   * Proof: restoring the unfiltered assignment read and filtering its answer
   * afterward made `materializes only assigned workPackage rows and names during a
   * tiny tree read` fail on 41 materialized rows, expected at most 1. Making
   * work package equality unindexable with `work_package_id || ''` preserved the payload
   * but failed that test on `SCAN assignment`, expected no scanned tables.
   */
  async assignmentsInWorkPackage(
    workPackageId: string,
  ): ReturnType<DirectoryStore['assignmentsInWorkPackage']> {
    const rows = await this.db
      .select({
        workItemId: assignment.workItemId,
        stepId: assignment.stepId,
        personId: assignment.personId,
        name: person.name,
      })
      .from(workItem)
      .innerJoin(assignment, eq(assignment.workItemId, workItem.id))
      .innerJoin(person, eq(person.id, assignment.personId))
      .where(eq(workItem.workPackageId, workPackageId))
      .orderBy(asc(person.name));
    return {
      assignments: rows.map(({ workItemId, stepId, personId }) => ({
        workItemId,
        stepId,
        personId,
      })),
      people: [
        ...new Map(rows.map(({ personId, name }) => [personId, { id: personId, name }])).values(),
      ],
    };
  }

  /**
   * One primary-key read per distinct id, never a directory scan nor an
   * unbounded IN list.
   *
   * Proof: reading `listPeople()` here and filtering made `materializes only
   * the assignee and the claim holder during a tiny startable read`
   * (startable-scope.db.test.ts) fail on a `SCAN person`; watched 2026-10-20.
   */
  async namesOf(
    catalog: 'people' | 'teams',
    ids: readonly string[],
  ): ReturnType<DirectoryStore['namesOf']> {
    const table = catalog === 'people' ? person : serviceTeam;
    const named: { id: string; name: string }[] = [];
    // Proof: a lazy name query issued SQL after its borrowed unit settled.
    for (const id of new Set(ids)) {
      const found = this.db
        .select({ id: table.id, name: table.name })
        .from(table)
        .where(eq(table.id, id))
        .all();
      named.push(...found);
    }
    return await Promise.resolve(named);
  }

  /** Uses the organization side table so root aliases and foreign names stay outside the read. */
  async personNamesInOrganization(
    organizationId: string,
    ids: readonly string[],
  ): ReturnType<DirectoryStore['personNamesInOrganization']> {
    const named: { id: string; name: string }[] = [];
    // Proof: a lazy name query issued SQL after its borrowed unit settled.
    for (const id of new Set(ids)) {
      const person = this.db
        .select({ id: personOrganization.resourceId, name: personOrganization.name })
        .from(personOrganization)
        // Proof: removing the owner predicate returned the local foreign alias for a requested foreign id.
        .where(
          and(
            eq(personOrganization.organizationId, organizationId),
            eq(personOrganization.resourceId, id),
          ),
        )
        .all();
      named.push(...person);
    }
    return await Promise.resolve(named);
  }

  /**
   * Reads through the leading work-item column of the assignment primary key.
   *
   * Proof: removing the predicate made `uses an indexed prior assignment read
   * during one assignment write` fail on 40 materialized rows, expected at most
   * 1. Replacing the key by `work_item_id || ''` kept the answer but failed the
   * query-plan SEARCH assertion: expected true, received false.
   */
  async assignmentsFor(workItemId: string): ReturnType<DirectoryStore['assignmentsFor']> {
    return this.db
      .select({
        workItemId: assignment.workItemId,
        stepId: assignment.stepId,
        personId: assignment.personId,
      })
      .from(assignment)
      .where(eq(assignment.workItemId, workItemId));
  }

  /** Preserves subset callers without a global scan or an unbounded parameter list. */
  async assignmentsOf(workItemIds: readonly string[]): ReturnType<DirectoryStore['assignmentsOf']> {
    const assigned: Awaited<ReturnType<DirectoryStore['assignmentsOf']>> = [];
    for (const workItemId of new Set(workItemIds)) {
      assigned.push(...(await this.assignmentsFor(workItemId)));
    }
    return assigned;
  }

  /**
   * An assignment is a satellite of the work item it is on, so setting or
   * clearing one moves that work item's revision in the same transaction.
   * The person named has none of their own: they are a directory entry rather
   * than part of any plan.
   *
   * **The person is read in this same transaction as the write.** Otherwise a
   * client holding a picker rendered before somebody was removed reaches
   * `assignment.person_id`'s foreign key and is answered a 500 for a request
   * whose only fault is being out of date. A precheck one statement earlier
   * would not do: the removal fits in the gap between the two.
   *
   * Proof: with the `unknown_person` read removed, `refuses an assignment
   * naming a person who has been removed` fails with
   * `SQLiteError: FOREIGN KEY constraint failed` — the 500 this exists to
   * prevent; watched 2026-08-09.
   */
  async assign(
    workItemId: string,
    stepId: string,
    personId: string | null,
    stamp: WriteStamp,
  ): Promise<AssignmentWritten> {
    const act = { ...stamp };
    return this.gate.enter(() =>
      Promise.resolve(
        this.db.transaction((tx): AssignmentWritten => {
          if (personId === null) {
            // First-child hand-down also clears the previously assigned pair on its new parent.
            tx.delete(assignment)
              .where(and(eq(assignment.workItemId, workItemId), eq(assignment.stepId, stepId)))
              .run();
          } else {
            const held = tx
              .select({ id: person.id })
              .from(person)
              .where(eq(person.id, personId))
              .get();
            if (held === undefined) return { ok: false, reason: 'unknown_person' };
            const defined = tx
              .select({ id: stepDefinition.id })
              .from(stepDefinition)
              .where(eq(stepDefinition.id, stepId))
              .get();
            // Proof: omitting this decision made the production Source missing-step case throw
            // the native foreign-key violation instead of returning unknown_step.
            if (defined === undefined) return { ok: false, reason: 'unknown_step' };
            tx.insert(assignment)
              .values({ workItemId, stepId, personId, ...auditOnCreate(act) })
              .onConflictDoUpdate({
                target: [assignment.workItemId, assignment.stepId],
                set: { personId, ...auditOnUpdate(act) },
              })
              .run();
          }
          bumpWorkItems(tx, [workItemId], act);
          return { ok: true };
        }),
      ),
    );
  }
}

type Transaction = Parameters<Parameters<SQLiteBunDatabase['transaction']>[0]>[0];

/**
 * Whether `accountId` may be bound to act as `personId`: the account exists
 * and, when the person belongs to an organization, is a member of it. Read in
 * the patch's own transaction, so a membership removed after a preflight
 * cannot slip between the check and the write.
 *
 * Proof: answering true made `directory.patchPerson:account-binding` in the
 * SQLite certification fail on the raw `Failed query: update "person" set
 * "account_id"` foreign-key error instead of `unknown_account` (watched 2026-10-19).
 */
function accountMayBind(tx: Transaction, personId: string, accountId: string): boolean {
  const owner = tx
    .select({ organizationId: personOrganization.organizationId })
    .from(personOrganization)
    .where(eq(personOrganization.resourceId, personId))
    .get();
  if (owner === undefined)
    return (
      tx.select({ id: users.id }).from(users).where(eq(users.id, accountId)).get() !== undefined
    );
  return (
    tx
      .select({ userId: organizationMembership.userId })
      .from(organizationMembership)
      .where(
        and(
          eq(organizationMembership.organizationId, owner.organizationId),
          eq(organizationMembership.userId, accountId),
        ),
      )
      .get() !== undefined
  );
}

/**
 * Revokes `machines` with one `machine_credential_revoked` audit row each, then
 * deletes every machine credential of `personId`, revoked ones included, and
 * their secrets, so the person's row can go (`machine_credential.person_id`
 * has no `ON DELETE` action). The audit rows outlive them: `subject_id`
 * references nothing.
 */
function removeMachineCredentialsOf(
  tx: Transaction,
  personId: string,
  machines: ReturnType<typeof liveMachineCredentialsOf>,
  stamp: WriteStamp,
): void {
  for (const machine of machines)
    appendOrganizationAudit(tx, {
      id: crypto.randomUUID(),
      organizationId: machine.organizationId,
      actorId: stamp.by,
      action: 'machine_credential_revoked',
      subjectKind: 'machine_credential',
      subjectId: machine.id,
      detail: {
        source: machine.source,
        personId,
        issuedBy: machine.issuedBy,
        issuer: machine.issuer,
        cascade: true,
      },
      at: stamp.at,
    });
  const credentials = tx
    .select({ id: machineCredential.id, organizationId: machineCredential.organizationId })
    .from(machineCredential)
    .where(eq(machineCredential.personId, personId))
    .all();
  const credentialIds = credentials.map(({ id }) => id);
  if (credentialIds.length === 0) return;
  // A removed credential leaves no grant naming it (`wbs-permissions` P17).
  // Proof: with this call removed, `deletes every grant naming the removed
  // person’s credentials (wbs-permissions P17)` in
  // `machine-credential-admin.controller.db.test.ts` kept both grant rows;
  // watched 2026-11-08.
  const removedGrants = deleteGrantsOfCredentials(tx, credentialIds);
  for (const grant of removedGrants)
    // Proof: cascade-directory-removeMachineCredentialsOf: removing this boundary failed `deletes every grant naming the removed person’s credentials (wbs-permissions P17)`;
    // restored GREEN with the named diagnostic (task-4.1 guard-faults receipt, 2026-11-10).
    appendGrantAudit(tx, {
      grant,
      action: 'access_revoked',
      auditId: crypto.randomUUID(),
      actorId: stamp.by,
      at: stamp.at,
      origin: 'cascade',
    });
  tx.delete(machineCredentialSecret)
    .where(inArray(machineCredentialSecret.credentialId, credentialIds))
    .run();
  tx.delete(machineCredential).where(inArray(machineCredential.id, credentialIds)).run();
  /* Proof: cp14-directory-orgs: removed/changed production boundary.
   * checks every affected credential organization during raw person cleanup at revoked
   * failed with the injected fault and passed after restoration (task-2.5 current receipt). */
  for (const organizationId of new Set(credentials.map((credential) => credential.organizationId)))
    requireSuperAdminIn(tx, organizationId);
}

/**
 * Whether `reach` covers `personId`'s machine credentials
 * (`wbs-machine-credentials` A24): `own` only while the person is bound to
 * that account now.
 */
function reachesPerson(tx: Transaction, personId: string, reach: MachineCredentialReach): boolean {
  if (reach.kind === 'every') return true;
  if (reach.kind === 'none') return false;
  const bound = tx
    .select({ accountId: person.accountId })
    .from(person)
    .where(eq(person.id, personId))
    .get();
  return bound?.accountId === reach.accountId;
}
