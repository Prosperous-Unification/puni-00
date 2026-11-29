import type {
  Demand,
  MeasureDefinition,
  MeasureUsage,
  PersonKind,
  ResourceCapacity,
} from '@wbs/domain';

import type {
  Assignment,
  DirectoryCatalog,
  DirectoryCatalogRows,
  NamedCatalog,
  Person,
  PersonWithTeams,
  Resource,
  ResourcePatch,
  ServiceTeam,
  TeamPatch,
  TeamWithServices,
} from './directory-values';
import type { AuditedAct } from './organization-audit';
import type { StepNodesInUse } from './step-catalogue';
import type {
  AssignmentWritten,
  ExternalSystem,
  LabelledWorkItem,
  Service,
  ServiceWritten,
  Tag,
  TagWritten,
  WorkItemType,
  WorkItemTypeWritten,
} from './work-item-store';
import type { WriteStamp } from './write-stamp';
export type {
  Assignment,
  DirectoryCatalog,
  DirectoryCatalogRows,
  NamedCatalog,
  Person,
  PersonWithTeams,
  Resource,
  ResourcePatch,
  ResourcePatchInput,
  ServiceTeam,
  TeamPatch,
  TeamWithServices,
} from './directory-values';

/**
 * What an insert of a person may name, which is **not** what a read of one
 * carries: `kind` is optional here and required on {@link Person}.
 *
 * The asymmetry is the column's, not a convenience. `NOT NULL DEFAULT 'person'`
 * means a two-column insert is a legal insert — that is exactly what lets the
 * outgoing release keep writing people across a blue/green swap — while every
 * row that comes back out has a kind whether or not anybody sent one.
 *
 * `kind` is on the type rather than left off because the table takes it, not
 * because a caller sends it today: `DirectoryService.addPerson` omits it, and
 * the API's way to make an agent is `PATCH /people/:id` (4.4). A store method is
 * the table's contract, and `adds an agent when the insert names one` in
 * `directory.test.ts` holds the store to it.
 */
export interface PersonInsert {
  id: string;
  name: string;
  kind?: PersonKind;
}

/**
 * What a directory write answered.
 *
 * `taken` is the unique index on the name refusing a second row, translated
 * rather than thrown — two people renaming towards the same name is an ordinary
 * race, not a fault. `not_found` is an id the directory no longer holds, which
 * is the loser of two removals and a client working from a stale picker.
 */
type DirectoryWriteRefusal = 'not_found' | 'taken';

/**
 * Every work package a directory write touched, collected **inside the write's own
 * transaction** — the work packages holding a work item that carries the renamed
 * team or an assignment naming the renamed person.
 *
 * It rides on the outcome rather than being read again afterwards because the
 * rows it is read from are exactly the rows the write is about: a second read
 * would be answering a question about a directory that had already moved on.
 */
export type TouchedWorkPackages = readonly string[];

/**
 * What a team patch answered.
 *
 * The team comes back **with its owned set**, for {@link PersonWritten}'s
 * reason: the caller has just replaced it, and a client that had to re-read the
 * directory to see what it wrote would render the set it sent rather than the
 * set that is there.
 *
 * `unknown_service` refuses the **whole** patch, rename included —
 * `team_service.service_id` is a foreign key, so the alternative is a raw
 * constraint failure, and a half-applied patch is not an observable state.
 */
export type ServiceTeamWritten =
  | { ok: true; team: TeamWithServices; workPackageIds: TouchedWorkPackages }
  | { ok: false; reason: DirectoryWriteRefusal | 'unknown_service' };

/**
 * A change to one person: a new name, a new set of memberships, or both.
 *
 * `teamIds` is a **full replacement**, so an absent field and an empty array
 * mean different things: absent leaves the memberships alone, empty makes the
 * person a free agent.
 *
 * `kind` is how a person becomes an agent and back again, and patching it back
 * is the **only** undo it has: the directory journals nothing — no call to
 * `record` anywhere in `directory.service.ts` — and it cannot, because
 * `plan_event.work_package_id` is `NOT NULL REFERENCES workPackage(id) ON DELETE
 * CASCADE` while the directory belongs to no work package. A person's history would
 * have to be filed under an invented work package and would vanish with it.
 * `openspec/changes/token-tracking/tasks.md` 4.4 carries the whole argument.
 */
export interface PersonPatch {
  name?: string;
  teamIds?: readonly string[];
  kind?: PersonKind;
  /**
   * Binds the person to the account that may act as them, or unbinds them
   * with null (`wbs-team-claims` D5). Who may send it is the resource's rule;
   * the store refuses `unknown_account` for an account that does not exist or,
   * when the person belongs to an organization, is not its member.
   */
  accountId?: string | null;
}

/**
 * `in_use`: the patch would unbind or rebind a person that unrevoked machine
 * credentials act through (`wbs-machine-credentials` A12), counted.
 */
export type PersonWritten =
  | { ok: true; person: PersonWithTeams; workPackageIds: TouchedWorkPackages }
  | { ok: false; reason: DirectoryWriteRefusal | 'unknown_team' | 'unknown_account' }
  | { ok: false; reason: 'in_use'; machineCredentials: number };

/**
 * What a create answered.
 *
 * `unknown_team` refuses the **whole** create rather than making the person and
 * dropping the membership: `person_team.service_team_id` is a foreign key, so
 * the alternative is not a partial success but a raw constraint failure — a 500
 * for a client whose picker was rendered a moment too early.
 */
export type PersonAdded = { ok: true; person: Person } | { ok: false; reason: 'unknown_team' };

/**
 * The rows a refused directory removal is described from, read in one place for
 * both the fast path and the transaction that decides.
 *
 * **Whole work packages, not only the touched rows.** A work item's number is
 * derived from the tree it sits in, so naming `3.1` needs every sibling and
 * ancestor around it; reading only the rows that point at the entity would name
 * them by a number nobody's screen shows.
 *
 * `assignments` are every assignment in those work packages rather than the ones
 * naming the entity, for the reason {@link StepUsageRows} gives: whether a work
 * item's **assumed assignee** moves depends on what it holds for the *other*
 * steps.
 */
export interface DirectoryUsageRows {
  /**
   * Labelled, because the usage is computed through `effectiveTeamsOf` — which
   * reads the join and never the column — and a row without its set would make
   * every effect the confirmation names come out empty.
   */
  workItems: readonly LabelledWorkItem[];
  workPackages: readonly { id: string; name: string }[];
  assignments: readonly Assignment[];
  steps: readonly { id: string; name: string }[];
  /** Every person an assignment above names, so an effect can say who rather than which id. */
  people: readonly Person[];
  /**
   * People whose membership the removal would drop, **other than the entity
   * being removed**. Empty for a person: their own memberships name nobody
   * else and go with them, so they force no confirmation.
   *
   * Named rather than {@link Person}, the shape `workPackages` and `steps` above
   * already use: the confirmation prints who loses the membership, and
   * `directory-usage.ts` narrows this to `{ id, name }` before it leaves the
   * service. Widening it to a whole person would mean reading a `kind` column
   * to satisfy a type, which is the tail wagging the query.
   */
  members: readonly { id: string; name: string }[];
  /**
   * Every claim a person's removal takes (`wbs-team-claims`): their own and
   * every claim delegated under one, transitively, whoever holds it, since the
   * parent reference cascades. It is refused `in_use` without `cascade` exactly
   * as an assignment refuses it. Empty for any other entry, never absent.
   */
  claims: readonly { workItemId: string; stepId: string | null; personId: string }[];
  /**
   * How many unrevoked machine credentials are pinned to the person being
   * removed (`machine_credential.person_id`, `wbs-machine-credentials`); 0 for
   * a team. Like an assignment it refuses an unconfirmed removal `in_use`; a confirmed
   * removal revokes them, auditing each, and removes them with the person.
   */
  machineCredentials: number;
  /**
   * What each work package in this usage has stated about the team being removed, as
   * `workPackageId -> slots`. Empty when the usage is a person's.
   *
   * Carried because removing a team a work package has **stated a capacity for** does
   * more than null a label: it takes a pool constraint away, and every row whose
   * effective team is this one moves. The reader cannot tell that from the work
   * items alone, and a confirmation that says only "the label goes" about a
   * removal that also moves every date is a confirmation of the wrong thing.
   *
   * **Per work package, and that is the change `capacity-per-work-package` made here.** The
   * same team may be stated at four on one plan and unstated on the next, so a
   * single number for the whole confirmation would name a bound that does not
   * apply to half the rows it is printed on.
   */
  capacityOf: ReadonlyMap<string, number>;
}

/** What one confirmed directory removal took with it. */
export interface DirectoryRemoval {
  /** Every work item that lost an assignment or a label, and whose revision therefore moved. */
  workItemIds: readonly string[];
  /** Every work package affected by the removal, including one reached by a removed typed binding. */
  workPackageIds: readonly string[];
}

/**
 * What a removal's own transaction decided, which is the only answer that
 * counts.
 *
 * `in_use` carries the usage the **transaction** read, not the usage anybody
 * counted earlier: an assignment written between a caller's count and its
 * confirmation is what this refusal is for.
 */
export type DirectoryRemoved =
  | { ok: true; removal: DirectoryRemoval }
  | { ok: false; reason: 'not_found' }
  | { ok: false; reason: 'in_use'; usage: DirectoryUsageRows };

/** A type can also be retained by applicable Step facts. */
export type WorkItemTypeRemoved =
  DirectoryRemoved | ({ ok: false; reason: 'step_nodes_in_use' } & StepNodesInUse);

/**
 * A person removal: {@link DirectoryRemoved}, or `forbidden` when a cascade
 * would remove machine credentials the caller's {@link MachineCredentialReach}
 * does not reach (`wbs-machine-credentials` A24).
 */
export type PersonRemoved =
  DirectoryRemoved | { ok: false; reason: 'forbidden' } | { ok: false; reason: 'last_super_admin' };

/**
 * Whose machine credentials a person removal may revoke (`wbs-machine-credentials`
 * A24), the reach `DELETE /api/organization/machine-credentials/:id` has: an
 * admin every person's, a member only a person bound to their own account,
 * a delegation or machine credential none.
 */
export type MachineCredentialReach =
  | { readonly kind: 'every' }
  | { readonly kind: 'own'; readonly accountId: string }
  | { readonly kind: 'none' };

/**
 * What a resource create answered. **Not idempotent by name**, unlike a team:
 * a second `h2puni ram` would answer the first one's id with whatever kind and
 * unit it was created with, so the name is refused `taken` instead.
 */
export type ResourceAdded = { ok: true; resource: Resource } | { ok: false; reason: 'taken' };

/**
 * What setting a resource's provider reference answered (`compute-providers`
 * P3): the work packages whose demands or capacities name the resource, or why it
 * was refused: `unknown_provider` for an id no instance holds,
 * `provider_not_in_organization` for another organization's instance (or any
 * instance under legacy access, which has no organization).
 */
export type ResourceProviderSet =
  | { ok: true; workPackageIds: TouchedWorkPackages }
  | { ok: false; reason: 'not_found' | 'unknown_provider' | 'provider_not_in_organization' };

/**
 * What stating or clearing a resource's **Directory capacity** answered
 * (`wbs-shared-occupancy` S1, S2): the units before and after, the
 * organization the resource belongs to, and the work packages whose demands or
 * capacities name it; or `not_found`, or `organization_required` for a
 * resource no organization owns.
 */
export type DirectoryCapacitySet =
  | {
      ok: true;
      before: number | null;
      after: number | null;
      organizationId: string;
      workPackageIds: TouchedWorkPackages;
    }
  | { ok: false; reason: 'not_found' | 'organization_required' };

/** What a resource patch answered, with the work packages whose demands or capacities name it. */
export type ResourceWritten =
  | { ok: true; resource: Resource; workPackageIds: TouchedWorkPackages }
  | { ok: false; reason: DirectoryWriteRefusal };

/**
 * What points at one resource (`wbs-resources` R8): every demand on it with the
 * work packages they sit in, for naming, and every stated capacity of it.
 * `occupancies` counts the leaves whose claims hold units of it
 * (`claim_occupancy`, task 2.2): one per leaf, however many claims share it.
 */
export interface ResourceUsageRows {
  /** The work packages holding a demand, read as a removal's usage is, for naming the rows. */
  rows: DirectoryUsageRows;
  demands: readonly Demand[];
  capacities: readonly { workPackageId: string; units: number }[];
  occupancies: number;
  outstandingUses?: number;
  /** The provider instance the resource names, or null (`compute-providers` P3). */
  providerId: string | null;
  /** The resource's stated directory capacity, or null (`wbs-shared-occupancy` S8). */
  directoryCapacity: number | null;
}

/** What a resource removal's own transaction decided; `in_use` carries what it read. */
export type ResourceRemoved =
  | { ok: true; removal: DirectoryRemoval }
  | { ok: false; reason: 'not_found' }
  | { ok: false; reason: 'in_use'; usage: ResourceUsageRows };

/** What an organization-local rename answered; see {@link DirectoryStore.renameInOrganization}. */
export type OrganizationRenamed =
  { ok: true; workPackageIds: TouchedWorkPackages } | { ok: false; reason: 'not_found' | 'taken' };

/**
 * What a measure definition create answered (`wbs-measure-budgets` D1, D2):
 * the stored row, or the store's unique index refusing it. The batch decides
 * both refusals first from the definitions it read in the same unit of work;
 * these are the backstop a raced or mistaken read still meets.
 */
export type MeasureAdded =
  | { ok: true; measure: MeasureDefinition }
  | { ok: false; reason: 'measure_key_taken' | 'second_scheduling_measure' };

/**
 * What a measure definition patch answered: the stored row, `not_found` for an
 * id the organization does not hold (another organization's included), or the
 * one-scheduling-measure index refusing it.
 */
export type MeasureWritten =
  | { ok: true; measure: MeasureDefinition }
  | { ok: false; reason: 'not_found' | 'second_scheduling_measure' };

/** What a measure definition removal answered; `not_found` as for {@link MeasureWritten}. */
export type MeasureRemoved = { ok: true } | { ok: false; reason: 'not_found' };

export interface DirectoryStore {
  /**
   * The organization marked legacy, which owns the measure definitions legacy
   * access reads and writes (`wbs-measure-budgets` D9); null when none is
   * marked, which the directory answers `organization_required`.
   */
  legacyOrganizationId(): Promise<string | null>;
  /**
   * One organization's measure definitions, ordered by `order` then `key`.
   * Empty only for an organization the store does not hold: every held
   * organization has its five seeded definitions from its first moment.
   */
  listMeasures(organizationId: string): Promise<MeasureDefinition[]>;
  /** Stores `measure` in `organizationId`; see {@link MeasureAdded}. */
  addMeasure(
    organizationId: string,
    measure: MeasureDefinition,
    stamp: WriteStamp,
  ): Promise<MeasureAdded>;
  /**
   * Rewrites every field of the organization's definition `measure.id` except
   * its key, which never changes; see {@link MeasureWritten}.
   */
  patchMeasure(
    organizationId: string,
    measure: MeasureDefinition,
    stamp: WriteStamp,
  ): Promise<MeasureWritten>;
  /**
   * What references the organization's definition `measureId`: nothing in
   * slice 1, so `{ references: 0 }`. The hook the later slices extend with
   * `step_measure.measure_id`, `measure_estimate` and `work_item_budget`.
   */
  usageOfMeasure(organizationId: string, measureId: string): Promise<MeasureUsage>;
  /**
   * Removes the organization's definition `measureId`. The caller has refused
   * a seeded or referenced one from reads in the same unit of work.
   */
  removeMeasure(
    organizationId: string,
    measureId: string,
    stamp: WriteStamp,
  ): Promise<MeasureRemoved>;
  /**
   * On an addressed miss, distinguish a missing/foreign entry from a present
   * trusted root whose ownership mapping is absent or conflicting. Optional
   * for older in-memory readers; persistent public writers provide it.
   * @throws for missing or conflicting trusted ownership of a present root.
   */
  inspectMissingOwnership?(catalog: NamedCatalog, resourceId: string): Promise<void>;
  /**
   * One catalog as one organization sees it: only the entries it owns, under
   * their organization-local display names, ordered by that name. A person's
   * teams and a team's services are the organization's own.
   *
   * @throws when a stored membership or team-service link crosses into another
   * organization. That is corrupt trusted state, and answering it would reveal
   * a foreign id.
   */
  listInOrganization<C extends DirectoryCatalog>(
    catalog: C,
    organizationId: string,
  ): Promise<DirectoryCatalogRows[C]>;
  /**
   * Maps a root that has just been created to `organizationId` under its
   * organization-local display name. The root itself carries an opaque name.
   * A work-item type mapping advances every actual organization project revision
   * once on this same writer, including empty projects, using the retained stamp.
   * Other catalog mappings preserve project revisions. A failure rolls back the
   * mapping and all proposed revision changes; explicit package values are untouched.
   *
   * @throws when the root is already mapped or another root of the
   * organization holds the name: the ownership freeze refuses both, and the
   * caller checked the name inside the same unit of work.
   */
  mapInOrganization(
    catalog: DirectoryCatalog,
    resourceId: string,
    organizationId: string,
    name: string,
    stamp: WriteStamp,
  ): Promise<void>;
  /**
   * Renames one entry's organization-local display name; the root keeps its
   * opaque name. `not_found` for an entry the organization does not own, alike
   * for a foreign and an absent one; `taken` for a name another of its entries
   * holds. Answers the work packages whose rows name the entry, for the
   * announcement.
   *
   * @throws when a work package outside the organization names the entry: corrupt
   * trusted state, never a work package to announce to.
   */
  renameInOrganization(
    catalog: NamedCatalog,
    resourceId: string,
    organizationId: string,
    name: string,
    stamp: WriteStamp,
  ): Promise<OrganizationRenamed>;
  /**
   * Every reference to one of the organization's entries from outside it:
   * a work item, assignment or capacity of a work package the organization does
   * not own, a membership of a person or team it does not own, or a service
   * ownership by a team it does not own. Each as `relation:id`. Empty for an
   * entry only its organization reaches.
   */
  foreignReferencesTo(
    catalog: NamedCatalog,
    resourceId: string,
    organizationId: string,
  ): Promise<string[]>;
  /** Which of `workPackageIds` the organization does not own. */
  workPackagesOutside(workPackageIds: readonly string[], organizationId: string): Promise<string[]>;
  /** Every tag in the global directory, by name. */
  listTags(): Promise<Tag[]>;
  /**
   * Adds a tag idempotently **by name**, answering the row that is there — which
   * is the earlier one when two callers added the same name at once.
   */
  addTag(toAdd: Tag, stamp: WriteStamp): Promise<Tag>;
  /** Renames one tag, refusing a name another tag holds. */
  renameTag(tagId: string, name: string, stamp: WriteStamp): Promise<TagWritten>;
  /**
   * What points at one tag right now — a fast path for the confirmation, never
   * the authority for it. {@link DirectoryStore.removeTag} decides.
   */
  usageOfTag(tagId: string): Promise<DirectoryUsageRows>;
  /**
   * Counts what carries the tag, refuses an unconfirmed removal that would
   * unlabel anything, and otherwise deletes the tag — letting the cascade take
   * the labelling — all in one transaction, bumping every row that lost one.
   */
  removeTag(tagId: string, cascade: boolean, stamp: WriteStamp): Promise<DirectoryRemoved>;
  /** Every work item type in the global directory, by name. */
  listWorkItemTypes(): Promise<WorkItemType[]>;
  /**
   * Adds a work item type idempotently **by name**, answering the row that is
   * there — {@link DirectoryStore.addTag}'s rule and its reason: the list is
   * typed into by everybody, two people adding `Bug` at the same moment both
   * pass a check-then-insert, and only the unique index stops the second.
   */
  addWorkItemType(toAdd: WorkItemType, stamp: WriteStamp): Promise<WorkItemType>;
  /** Renames one work item type, refusing a name another type holds. */
  renameWorkItemType(typeId: string, name: string, stamp: WriteStamp): Promise<WorkItemTypeWritten>;
  /**
   * What points at one work item type right now — a fast path for the
   * confirmation, never the authority for it.
   * {@link DirectoryStore.removeWorkItemType} decides.
   */
  usageOfWorkItemType(typeId: string): Promise<DirectoryUsageRows>;
  /**
   * Requires consent to remove existing labels, and refuses removal when the
   * simultaneous loss of labels and typed Step bindings would strand a fact.
   * A successful removal releases those labels and bindings on the same writer;
   * Step definitions, explicit package Step values and history are retained.
   */
  removeWorkItemType(
    typeId: string,
    cascade: boolean,
    stamp: WriteStamp,
  ): Promise<WorkItemTypeRemoved>;
  /**
   * Every external system in the global directory, by name.
   *
   * The vocabulary starts with the systems the URL classifier knows. Archival
   * import may add a name learned on another deployment, but there is no public
   * create route, rename or removal: removing a system takes every **link** with
   * it rather than a label off a row.
   */
  listExternalSystems(): Promise<ExternalSystem[]>;
  /**
   * Adds an external-system vocabulary row idempotently by name.
   *
   * The built-in URL classifiers seed their known systems, while an archival
   * import may carry a vocabulary name from another compatible deployment.
   */
  addExternalSystem(toAdd: ExternalSystem, stamp: WriteStamp): Promise<ExternalSystem>;
  /** Every service in the global directory, by name. */
  listServices(): Promise<Service[]>;
  /**
   * Adds a service idempotently **by name**, answering the row that is there —
   * {@link DirectoryStore.addTag}'s rule and its reason.
   */
  addService(toAdd: Service, stamp: WriteStamp): Promise<Service>;
  /** Renames one service, refusing a name another service holds. */
  renameService(serviceId: string, name: string, stamp: WriteStamp): Promise<ServiceWritten>;
  /**
   * What points at one service right now — a fast path for the confirmation,
   * never the authority for it. {@link DirectoryStore.removeService} decides.
   */
  usageOfService(serviceId: string): Promise<DirectoryUsageRows>;
  /**
   * Counts what names the service, refuses an unconfirmed removal that would
   * unlabel anything, and otherwise deletes the service — letting
   * `work_item.service_id`'s `ON DELETE SET NULL` clear the column and
   * `team_service`'s cascade take the ownership rows — all in one transaction,
   * bumping every row that lost its label.
   */
  removeService(serviceId: string, cascade: boolean, stamp: WriteStamp): Promise<DirectoryRemoved>;
  /**
   * Every team with the services it owns — the ownership map ships **whole**,
   * on the row where it is edited (design D4).
   *
   * One read rather than a second endpoint because both mismatch signals need
   * the map per row, and a client that had to ask twice would render a tree
   * against a map from a moment ago.
   */
  listTeams(): Promise<TeamWithServices[]>;
  /**
   * Adds a team, or returns the one that already has that name.
   *
   * Idempotent by name at the database rather than by asking first: this list
   * is typed into by everybody, and two people adding `Platform` at once both
   * pass a check-then-insert.
   */
  addTeam(team: ServiceTeam, stamp: WriteStamp): Promise<ServiceTeam>;
  /**
   * Renames one team and replaces the services it owns, in **one** transaction,
   * or says why it could not.
   *
   * A rename is refused by the unique index rather than by asking first,
   * exactly as {@link DirectoryStore.addTeam} is: two clients renaming towards
   * `Platform` at the same moment both pass a check-then-update. The owned set
   * is validated **before** anything is written, for
   * {@link DirectoryStore.patchPerson}'s reason: returning from a drizzle
   * transaction callback commits it, so a refusal decided after the name had
   * been set would answer `unknown_service` and leave the rename behind.
   */
  patchTeam(teamId: string, patch: TeamPatch, stamp: WriteStamp): Promise<ServiceTeamWritten>;
  listPeople(): Promise<PersonWithTeams[]>;
  /**
   * Adds a person, or returns the one with that name, joining them to
   * `teamIds` — the person and every membership in **one** transaction, with
   * the teams read inside it. See {@link PersonAdded}.
   *
   * Takes a {@link PersonInsert} rather than a {@link Person}: the kind may be
   * omitted on the way in and never is on the way out.
   */
  addPerson(
    toAdd: PersonInsert,
    teamIds: readonly string[],
    stamp: WriteStamp,
  ): Promise<PersonAdded>;
  /**
   * Renames a person and replaces their memberships, in **one** transaction.
   *
   * The two are one write because a caller may send both and the spec forbids
   * them being observable half-applied. A `teamIds` entry naming a team the
   * directory no longer holds refuses the whole patch as `unknown_team` and
   * writes nothing — the id is read in the same transaction as the writes, so
   * a team removed after some earlier check cannot slip between them.
   */
  patchPerson(personId: string, patch: PersonPatch, stamp: WriteStamp): Promise<PersonWritten>;
  /**
   * The account bound to act as this person, or null when the person is
   * unbound (`wbs-team-claims` D5).
   *
   * @throws when no person has this id: the caller names a person it already
   * holds, so its absence is a fault, not an unbound person.
   */
  boundAccountOf(personId: string): Promise<string | null>;
  /**
   * What points at this person right now — a **fast path** for the refusal,
   * never the authority for it. Between this answer and any delete, anybody may
   * assign them. {@link DirectoryStore.removePerson} is what decides.
   */
  usageOfPerson(personId: string): Promise<DirectoryUsageRows>;
  /** The same, for a team: the work items labelled with it and the people in it. */
  usageOfTeam(teamId: string): Promise<DirectoryUsageRows>;
  /**
   * Counts what points at the person, refuses an unconfirmed removal that would
   * take any of it, and otherwise drops their assignments, their claims, the
   * machine credentials pinned to them (revoked, see
   * {@link DirectoryUsageRows.machineCredentials}), their memberships and the
   * person — all in **one** transaction, moving the revision of every work item
   * that lost an assignment or a claim. Its named-space memberships are removed
   * in the same owner and each affected surviving space advances once; a refused
   * or rolled-back removal preserves the memberships and their revisions.
   *
   * The count lives inside the transaction because it *is* the decision: a
   * caller that asked without `cascade` consented to nothing, so an assignment
   * written after that caller's own count must refuse the removal rather than
   * be deleted by it.
   */
  removePerson(
    personId: string,
    cascade: boolean,
    stamp: WriteStamp,
    reach: MachineCredentialReach,
  ): Promise<PersonRemoved>;
  /**
   * The same for a team, and it **nulls the labels itself**:
   * `work_item.service_team_id` carries a foreign key with no `ON DELETE`
   * action, so deleting the team row while any work item still names it is
   * refused outright by SQLite. The join rows in `work_item_team` go the other
   * way and need no statement at all — they cascade.
   * Its named-space memberships also disappear and revise each affected surviving
   * space once, within the same removal owner.
   */
  /**
   * Stamped, unlike its four sibling removals, because this one **updates**
   * surviving rows as well as deleting: it nulls `work_item.serviceTeamId` on
   * every work item the team labelled. A delete has no column left to stamp; an
   * update to a row that stays does.
   */
  removeTeam(teamId: string, cascade: boolean, stamp: WriteStamp): Promise<DirectoryRemoved>;
  /** Every resource in the global directory, by name. */
  listResources(): Promise<Resource[]>;
  /** Adds a resource, refusing a name another resource holds — see {@link ResourceAdded}. */
  addResource(toAdd: Resource, stamp: WriteStamp): Promise<ResourceAdded>;
  /**
   * Renames a resource or changes its unit label, refusing a name another holds.
   * The kind is not patchable here, by type: it never changes.
   */
  patchResource(
    resourceId: string,
    patch: ResourcePatch,
    stamp: WriteStamp,
  ): Promise<ResourceWritten>;
  /**
   * Sets or clears the provider instance that fulfils a resource
   * (`compute-providers` P3), checking in the same transaction that the
   * instance is `organizationId`'s (null under legacy access). A changed or
   * cleared reference deletes the resource's capacity report, which was the
   * old instance's. Nothing in planning reads the reference (P4).
   */
  setResourceProvider(
    resourceId: string,
    providerId: string | null,
    organizationId: string | null,
    stamp: WriteStamp,
  ): Promise<ResourceProviderSet>;
  /**
   * The stated directory capacities of `resourceIds`, in resource-id order; an
   * unstated resource, or one not held, has no entry. Read on the store's own
   * connection, uncached: inside a batch, the batch's.
   */
  directoryCapacitiesOf(resourceIds: readonly string[]): Promise<ResourceCapacity[]>;
  /**
   * States (`units`) or clears (`null`) a resource's directory capacity and
   * appends one `organization_audit` row, `directory_capacity_changed` on
   * subject kind `resource` with the units before and after, in one
   * transaction. Never journalled. Who may is the caller's to decide.
   */
  setDirectoryCapacity(
    resourceId: string,
    units: number | null,
    act: AuditedAct,
  ): Promise<DirectoryCapacitySet>;
  /**
   * What points at one resource right now — a fast path for the confirmation,
   * never the authority for it. {@link DirectoryStore.removeResource} decides.
   */
  usageOfResource(resourceId: string): Promise<ResourceUsageRows>;
  /**
   * Counts what names the resource, refuses an unconfirmed removal while any
   * demand, capacity or occupancy does, and otherwise deletes it — letting the
   * cascades take its demands and capacities — in one transaction, moving the
   * revision of every work item that lost a demand.
   */
  removeResource(resourceId: string, cascade: boolean, stamp: WriteStamp): Promise<ResourceRemoved>;
  /** Assignments and their current person names, read together within one work package. */
  assignmentsInWorkPackage(workPackageId: string): Promise<{
    assignments: Assignment[];
    people: { id: string; name: string }[];
  }>;
  /**
   * The root names of exactly these people or teams, one primary-key read
   * each, in no promised order; an id the directory does not hold is absent.
   * For reads that must not materialize the whole directory (spec
   * `work-package-assignment-reads`), such as the startable read's claim holders.
   */
  namesOf(
    catalog: 'people' | 'teams',
    ids: readonly string[],
  ): Promise<{ id: string; name: string }[]>;
  /** The organization-local display names of only these people, read by distinct id. */
  personNamesInOrganization(
    organizationId: string,
    ids: readonly string[],
  ): Promise<{ id: string; name: string }[]>;
  /** Assignments on one work item, bounded by its indexed key. */
  assignmentsFor(workItemId: string): Promise<Assignment[]>;
  /** Subset consumer compatibility; each distinct work item uses its indexed key. */
  assignmentsOf(workItemIds: readonly string[]): Promise<Assignment[]>;
  /**
   * Sets, replaces or (with `null`) removes one work item's assignee for one
   * step, validating the person **inside the write's own transaction** — see
   * {@link AssignmentWritten}.
   */
  assign(
    workItemId: string,
    stepId: string,
    personId: string | null,
    stamp: WriteStamp,
  ): Promise<AssignmentWritten>;
}
