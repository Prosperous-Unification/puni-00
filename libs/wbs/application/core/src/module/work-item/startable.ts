import type { StepExplanation } from '@wbs/contracts';
import {
  deriveNumbers,
  effectiveTeamsOf,
  type ExecutionPrerequisite,
  type HiddenHolders,
  indexTree,
  isStartableStatus,
  leafOccupancyOf,
  occupancyByResource,
  type OccupancyScope,
  refuseOccupancy,
  type Resource,
  type ResourceKind,
  sliceKey,
  treeOrder,
  type WorkItemStatus,
  workPackageExecutionBlockers,
} from '@wbs/domain';

import type { StampedClaim } from '../../ports/claim-store';
import type { ExecutionReads as StartableReads } from '../../ports/execution-read-values';
import type { LabelledWorkItem } from '../../ports/work-item-store';
import type { DirectoryTotals } from '../../ports/work-package-report-store';
import type { NamedOccupancyHolder } from './claims';
import { nameOccupancyHolder, sharedHolders } from './shared-holders';
import { directoryTotalsOf } from './work-package-resources';

/** A person as the startable read names them: id and the caller's display name. */
export interface NamedPerson {
  readonly personId: string;
  readonly name: string;
}

/** A team in force on a leaf, and the row whose label puts it there. */
export interface TeamInForce {
  readonly teamId: string;
  readonly name: string;
  /** The leaf itself, or the nearest ancestor stating a team set (`effectiveTeamsOf`). */
  readonly fromId: string;
}

/** The subtree claim nearest above a leaf, and who holds it. */
export interface SubtreeClaimAbove {
  readonly claimId: string;
  readonly workItemId: string;
  readonly holder: NamedPerson;
  readonly runId: string | null;
  readonly parentClaimId: string | null;
}

/** How a work item is addressed: its frozen number, or the derived one when none is frozen. */
export interface WorkItemAddress {
  readonly workItemId: string;
  readonly number: string;
  readonly numberIsFrozen: boolean;
  readonly name: string;
}

/** One leaf with at least one **Startable** step, before its demand is weighed. */
export interface LeafSteps extends WorkItemAddress {
  /** In this leaf's resolved execution order. */
  readonly stepIds: string[];
  /** The assignee of each startable step that has one, in step order. */
  readonly assignees: (NamedPerson & { readonly stepId: string })[];
  readonly teams: TeamInForce[];
  /** Predecessor leaves, over every authored dependency, that are not `done`. */
  readonly unfinishedPredecessorIds: string[];
  readonly subtreeClaim: SubtreeClaimAbove | null;
}

/** A leaf whose startable steps fit now: its demand passes {@link refuseOccupancy}. */
export interface StartableLeaf extends LeafSteps {
  readonly fits: true;
}

/**
 * A leaf whose steps are otherwise startable but whose demand the available
 * units do not cover, listed apart from {@link StartableWork.leaves}.
 */
export interface UnfitLeaf extends LeafSteps {
  readonly fits: false;
  readonly exhausted: Shortfall;
}

/**
 * The first resource, in resource-id order, a leaf's demand does not fit:
 * `free` is the binding capacity minus what the other leaves in that scope
 * hold, and `shortfall` is `asked - free`.
 */
export type Shortfall = {
  readonly resourceId: string;
  readonly name: string;
  readonly unitLabel: string;
  readonly asked: number;
  readonly free: number;
  readonly shortfall: number;
} & (
  | {
      /** The binding scope can already be known before holder enrichment. */
      readonly scope?: OccupancyScope;
      readonly holders?: never;
      readonly hiddenHolders?: never;
    }
  | {
      readonly scope: OccupancyScope;
      readonly holders: NamedOccupancyHolder[];
      readonly hiddenHolders: HiddenHolders;
    }
);

/**
 * A resource this work package states a capacity for, or a resource with a directory
 * capacity demanded by one of the work package's leaves. `occupied` counts the work package's
 * leaves. `free` is limited by each stated capacity and may be negative after lowering.
 */
export type ResourceFree = {
  readonly resourceId: string;
  readonly name: string;
  readonly unitLabel: string;
  readonly kind: ResourceKind;
  readonly capacity: number;
  readonly occupied: number;
  readonly free: number;
} & (
  | { readonly occupancyScope: 'work_package'; readonly directory: null }
  | { readonly occupancyScope: 'organization'; readonly directory: DirectoryTotals }
);

/** A claimed step of a leaf the read covers, so an operator sees silent claims. */
export interface ClaimedStep extends WorkItemAddress {
  readonly stepId: string;
  readonly claimId: string;
  readonly holder: NamedPerson;
  /** The step's assignee, shown beside the claim and never in its place (D1). */
  readonly assignee: NamedPerson | null;
  readonly runId: string | null;
  readonly parentClaimId: string | null;
  /** When the claim was written, epoch milliseconds. */
  readonly claimedAt: number;
  /** When its lease runs out, epoch milliseconds; null for a claim no agent renews. */
  readonly leaseExpiresAt: number | null;
}

/** A subtree claim in force anywhere in the work package, so a silent one shows too. */
export interface HeldSubtree extends WorkItemAddress {
  readonly claimId: string;
  readonly holder: NamedPerson;
  readonly runId: string | null;
  readonly parentClaimId: string | null;
  /** When the claim was written, epoch milliseconds. */
  readonly claimedAt: number;
  /** When its lease runs out, epoch milliseconds; null for a claim no agent renews. */
  readonly leaseExpiresAt: number | null;
}

/** Current prerequisite truth for a target step; started work remains observable after upstream edits. */
export interface StepPrerequisites {
  readonly workItemId: string;
  readonly stepId: string;
  readonly started: boolean;
  readonly canStart: boolean;
  readonly canFinish: boolean;
  readonly startBlockers: ExecutionPrerequisite[];
  readonly finishBlockers: ExecutionPrerequisite[];
}

/**
 * The startable read: leaves with startable steps that fit now, and apart the
 * leaves that do not fit, the claimed steps of those leaves and every subtree
 * claim of the work package, with the resource summary across applicable scopes.
 */
export interface StartableWork {
  readonly prerequisites: StepPrerequisites[];
  readonly leaves: StartableLeaf[];
  /** Otherwise startable leaves whose demand exceeds the free units, each with its shortfall. */
  readonly doesNotFit: UnfitLeaf[];
  readonly claimed: ClaimedStep[];
  readonly subtreeClaims: HeldSubtree[];
  /** Work package capacity statements and shared leaf demands, in resource-id order. */
  readonly resources: ResourceFree[];
  /**
   * The `resources` summary counts this work package's occupancy. Fit also checks
   * organization occupancy when a resource has a directory capacity.
   */
  readonly occupancyScope: 'work_package';
}

export type { ExecutionReads as StartableReads } from '../../ports/execution-read-values';

/** Use the same assignment, prerequisite, occupancy, and capacity facts as dispatch. */
export function explainStepReadiness(
  reads: StartableReads,
  node: Pick<StepExplanation, 'workItemId' | 'stepId'>,
  personId: string,
  active: boolean,
): StepExplanation['next'] {
  const matches = (value: { workItemId: string; stepId: string }) =>
    value.workItemId === node.workItemId && value.stepId === node.stepId;
  const status = reads.statuses.get(node.workItemId);
  if (status === 'blocked' || status === 'on_hold') return { action: 'wait', reason: 'blocked' };
  const work = findStartableWork(reads);
  const prerequisites = work.prerequisites.find(matches);
  const blocker = active
    ? prerequisites?.finishBlockers.at(0)
    : prerequisites?.started === false
      ? prerequisites.startBlockers.at(0)
      : undefined;
  if (blocker !== undefined)
    return {
      action: 'wait',
      reason: active ? 'finish_prerequisite' : 'prerequisite',
      prerequisite: { workItemId: blocker.workItemId, stepId: blocker.stepId },
    };
  if (active) return { action: 'resume' };
  if (work.claimed.some(matches)) return { action: 'wait', reason: 'occupied' };
  const contains = (leaf: LeafSteps) =>
    leaf.workItemId === node.workItemId && leaf.stepIds.includes(node.stepId);
  const leaf = work.leaves.find(contains);
  if (leaf?.subtreeClaim != null) return { action: 'wait', reason: 'occupied' };
  const assignee = reads.assignments.find(matches);
  if (assignee !== undefined && assignee.personId !== personId)
    return { action: 'wait', reason: 'assigned_elsewhere' };
  if (leaf !== undefined) return { action: 'start' };
  if (work.doesNotFit.some(contains)) return { action: 'wait', reason: 'capacity' };
  return { action: 'inspect_plan', reason: 'not_startable' };
}

/**
 * Which steps may be started now, grouped by leaf in tree order
 * (`wbs-team-claims` spec `startable-work`).
 *
 * A step is startable when its leaf passes {@link isStartableStatus} — the
 * same test a claim applies — its stated progress is not `done`, and no claim
 * holds it. An unstarted step must also pass its resolved execution prerequisites;
 * prior actual start evidence keeps continuing work visible after upstream edits. With a team, only leaves whose effective team set holds it are
 * read: the team's **Allotment**. Leaves without a startable step are left out
 * of `leaves`; every claimed step of a leaf the filter keeps is in `claimed`,
 * whatever the leaf's status, so a claim on work that has since stopped shows.
 * A subtree claim never hides a step; the nearest one above the leaf is named,
 * and every subtree claim of the work package is listed in `subtreeClaims`, team or
 * not, so one over work that has all stopped still shows. A claimed step carries
 * its assignee beside its holder.
 *
 * Fit (`wbs-resources` R6): a leaf with startable steps is in `leaves` when
 * what a claim on it would carry with no `resources` ask passes
 * {@link refuseOccupancy} against the work package's stated capacities and
 * occupancy, and in `doesNotFit` with the first exhausted resource otherwise.
 * An unheld leaf carries its declared demand; a leaf some claim already holds
 * carries its standing copy, so it always fits. An unstated capacity never excludes; a stated 0 excludes any
 * demand on it. A resource with a directory capacity is also counted across
 * the organization, exactly as the claim counts it (`wbs-shared-occupancy` S3).
 *
 * @throws when required execution evidence, a status, a person name, a team name or a stated capacity's
 * resource is missing: each is read from the same observation as the rows, so
 * a miss is corrupt trusted state, never an empty answer.
 */
export function findStartableWork(reads: StartableReads): StartableWork {
  const { rows, statuses, teamId } = reads;
  const index = indexTree(rows);
  const order = treeOrder(rows);
  const numbers = deriveNumbers(rows);
  const teams = effectiveTeamsOf(rows);
  const predecessors = reads.predecessorIdsByLeaf;
  const byId = new Map(rows.map((row) => [row.id, row]));
  const statusFor = (id: string): WorkItemStatus => {
    const status = statuses.get(id);
    if (status === undefined) throw new Error(`work item ${id} has no derived status`);
    return status;
  };
  const personOf = (personId: string): NamedPerson => {
    const name = reads.personNames.get(personId);
    if (name === undefined) throw new Error(`person ${personId} has no name in this read`);
    return { personId, name };
  };
  const addressOf = (row: LabelledWorkItem): WorkItemAddress => {
    const number = numbers.get(row.id);
    if (number === undefined) throw new Error(`work item ${row.id} has no number`);
    return {
      workItemId: row.id,
      number,
      numberIsFrozen: row.frozenNumber !== null,
      name: row.name,
    };
  };
  const done = new Set(
    reads.stated
      .filter((each) => each.state === 'done')
      .map((each) => `${each.workItemId}\u0000${each.stepId}`),
  );
  const stepClaims = new Map(
    reads.claims
      .filter((each): each is StampedClaim & { readonly stepId: string } => each.stepId !== null)
      .map((each) => [`${each.workItemId}\u0000${each.stepId}`, each]),
  );
  const subtreeClaims = new Map(
    reads.claims.filter((each) => each.stepId === null).map((each) => [each.workItemId, each]),
  );
  const assignees = new Map(
    reads.assignments.map((each) => [`${each.workItemId}\u0000${each.stepId}`, each.personId]),
  );

  const assigneeOf = (workItemId: string, stepId: string): NamedPerson | null => {
    const personId = assignees.get(`${workItemId}\u0000${stepId}`);
    return personId === undefined ? null : personOf(personId);
  };
  const placeOf = (id: string): number => {
    const place = order.get(id);
    if (place === undefined) throw new Error(`work item ${id} has no place in tree order`);
    return place;
  };
  const byPlace = (left: string, right: string): number => placeOf(left) - placeOf(right);
  const leafIds = [...index.leafIds].sort(byPlace);
  const resourceOf = (resourceId: string): Resource => {
    const resource = reads.resources.get(resourceId);
    if (resource === undefined) throw new Error(`resource ${resourceId} is not in this read`);
    return resource;
  };
  const demandOf = new Map<string, { resourceId: string; units: number }[]>();
  for (const { workItemId, resourceId, units } of reads.demands)
    demandOf.set(workItemId, [...(demandOf.get(workItemId) ?? []), { resourceId, units }]);
  const claimedLeafIds = new Set(reads.claims.map((each) => each.workItemId));
  const exhaustedOf = (workItemId: string): Shortfall | null => {
    const refusal = refuseOccupancy({
      workItemId,
      // As `decideClaim` carries it with no `resources` ask: a held leaf's
      // later claim carries its standing copy (`expandedUnitsOf(held, null)`),
      // so it always fits; an unheld leaf asks its declared demand.
      // Proof: with the declared demand asked of a held leaf too, `fits a
      // held leaf whose demand was raised past the free units`
      // (startable.test.ts) listed it apart; watched 2026-10-20.
      asked: claimedLeafIds.has(workItemId)
        ? leafOccupancyOf(reads.occupancy, workItemId)
        : (demandOf.get(workItemId) ?? []),
      capacities: reads.capacities,
      occupancy: reads.occupancy,
      // The claim's own inputs, so a leaf listed as fitting is one a claim
      // admits, across the organization too (`wbs-shared-occupancy` S6).
      // Proof: with both answered empty, `agrees with the claim across
      // work packages` (shared-occupancy.db.test.ts) listed B's leaf as startable
      // and its claim was refused resources_exhausted, on both stores;
      // watched 2026-10-25.
      directoryCapacities: reads.directoryCapacities,
      organizationOccupied: reads.organizationOccupied,
    });
    if (refusal === null) return null;
    const { name, unitLabel } = resourceOf(refusal.resourceId);
    return {
      resourceId: refusal.resourceId,
      name,
      unitLabel,
      asked: refusal.asked,
      free: refusal.free,
      shortfall: refusal.asked - refusal.free,
      ...(refusal.scope === undefined ? {} : { scope: refusal.scope }),
    };
  };
  const prerequisites: StepPrerequisites[] = [];
  const leaves: StartableLeaf[] = [];
  const doesNotFit: UnfitLeaf[] = [];
  const claimed: ClaimedStep[] = [];
  for (const leafId of leafIds) {
    const stepIds = reads.leafSteps.get(leafId);
    // Proof: current-execution-fault-startable-absence-v1 silently accepted missing empty-leaf metadata with an empty-list fallback.
    if (stepIds === undefined) throw new Error(`execution leaf step order is absent for ${leafId}`);
    const row = byId.get(leafId);
    if (row === undefined) throw new Error(`leaf ${leafId} is not a row of this read`);
    const inForce = teams.get(leafId);
    // Proof: with this filter replaced by `false`, `lists a team's allotment,
    // its claimed leaf apart, and omits the unlabelled leaf` and two more cases
    // of startable.test.ts failed; watched 2026-10-19.
    if (teamId !== null && inForce?.teamIds.includes(teamId) !== true) continue;
    for (const stepId of stepIds) {
      const key = sliceKey(leafId, stepId);
      const eligibility = reads.eligibilityByNode.get(key);
      const evidence = reads.evidenceByNode.get(key);
      if (eligibility === undefined || evidence === undefined)
        throw new Error(`missing execution reading ${key}`);
      // Proof: dropping finishBlockers failed mounted `FF permits start` (task-6-3-admission-proofs/finish-projection.log).
      prerequisites.push({
        workItemId: leafId,
        stepId,
        started: evidence.started,
        canStart: eligibility.canStart,
        canFinish: eligibility.canFinish,
        startBlockers: workPackageExecutionBlockers(eligibility.startBlockers),
        finishBlockers: workPackageExecutionBlockers(eligibility.finishBlockers),
      });
    }
    const address = addressOf(row);
    const free: string[] = [];
    for (const stepId of stepIds) {
      const key = `${leafId}\u0000${stepId}`;
      const holding = stepClaims.get(key);
      // Proof: with a held step also counted free, the allotment, no-team and
      // subtree cases of startable.test.ts failed; watched 2026-10-19.
      if (holding !== undefined) {
        claimed.push({
          ...address,
          stepId,
          claimId: holding.id,
          holder: personOf(holding.personId),
          // Proof: with `null` here, `shows a claimed step beside its assignee`
          // failed; watched 2026-10-20.
          assignee: assigneeOf(leafId, stepId),
          runId: holding.runId,
          parentClaimId: holding.parentClaimId,
          claimedAt: holding.claimedAt,
          leaseExpiresAt: holding.leaseExpiresAt,
        });
      } else if (!done.has(key)) {
        const nodeKey = sliceKey(leafId, stepId);
        const eligibility = reads.eligibilityByNode.get(nodeKey);
        const evidence = reads.evidenceByNode.get(nodeKey);
        if (eligibility === undefined || evidence === undefined)
          throw new Error(`missing execution reading ${nodeKey}`);
        // Proof: bypassing this filter made mounted `remote unfinished FS` advertise the blocked step (task-6-3-admission-proofs/startable-filter.log).
        if (!evidence.started && !eligibility.canStart) continue;
        // Proof: with `!done.has(key)` removed (a done step counted free),
        // `leaves a done step out and keeps the other` failed; watched 2026-10-20.
        free.push(stepId);
      }
    }
    // Proof: with `statusFor(leafId)` replaced by the stored readiness
    // (`row.readiness ?? 'unknown'`), `leaves a ready leaf behind an unfinished
    // held predecessor out` listed the blocked-by-proxy leaf; watched 2026-10-19.
    if (free.length === 0 || !isStartableStatus(statusFor(leafId))) continue;
    const steps: LeafSteps = {
      ...address,
      stepIds: free,
      assignees: free.flatMap((stepId) => {
        const assignee = assigneeOf(leafId, stepId);
        return assignee === null ? [] : [{ stepId, ...assignee }];
      }),
      teams:
        inForce === undefined
          ? []
          : inForce.teamIds.map((each) => {
              const name = reads.teamNames.get(each);
              if (name === undefined) throw new Error(`team ${each} has no name in this read`);
              return { teamId: each, name, fromId: inForce.fromId };
            }),
      // A leaf with no authored predecessor is absent from the map: none.
      // Proof: with the `!== 'done'` filter removed, the predecessor listing
      // test (then named `names the unfinished predecessors...`) failed;
      // watched 2026-10-20.
      unfinishedPredecessorIds: [...(predecessors.get(leafId) ?? [])].filter(
        (each) => statusFor(each) !== 'done',
      ),
      subtreeClaim: nearestSubtreeClaim(row.parentId, byId, subtreeClaims, personOf),
    };
    const exhausted = exhaustedOf(leafId);
    // Proof: with `exhaustedOf` answering null, `lists a leaf whose demand
    // exceeds the free units apart, with its shortfall`, the stated-0 and the
    // team-filter fit cases (startable.test.ts) failed; watched 2026-10-20.
    if (exhausted === null) leaves.push({ ...steps, fits: true });
    else doesNotFit.push({ ...steps, fits: false, exhausted });
  }
  // Proof: answering `[]` in place of this list failed `lists a silent subtree
  // claim whose every leaf has stopped` and the subtree-holder case; watched 2026-10-20.
  const held: HeldSubtree[] = [...subtreeClaims.values()]
    .sort((left, right) => byPlace(left.workItemId, right.workItemId))
    .map((holding) => {
      const row = byId.get(holding.workItemId);
      if (row === undefined) throw new Error(`claim ${holding.id} is on no row of this read`);
      return {
        ...addressOf(row),
        claimId: holding.id,
        holder: personOf(holding.personId),
        runId: holding.runId,
        parentClaimId: holding.parentClaimId,
        claimedAt: holding.claimedAt,
        leaseExpiresAt: holding.leaseExpiresAt,
      };
    });
  const occupied = new Map(
    occupancyByResource(reads.occupancy).map((each) => [each.resourceId, each.occupied]),
  );
  const capacityOf = new Map(reads.capacities.map((each) => [each.resourceId, each.units]));
  const directory = directoryTotalsOf(reads.directoryCapacities, reads.organizationOccupied);
  const resourceIds = [...new Set([...capacityOf.keys(), ...directory.keys()])].sort();
  const resources = resourceIds.map((resourceId): ResourceFree => {
    const { name, unitLabel, kind } = resourceOf(resourceId);
    const local = capacityOf.get(resourceId);
    const held = occupied.get(resourceId) ?? 0;
    const shared = directory.get(resourceId);
    // Proof: substituting directory occupied made the two-store report show 12 local units where it held 4.
    const resource = { resourceId, name, unitLabel, kind, occupied: held };
    if (shared !== undefined)
      return {
        ...resource,
        capacity: local ?? shared.capacity,
        // Proof: using local free alone reported 6 instead of 4 while the shortage remained correct.
        free: local === undefined ? shared.free : Math.min(local - held, shared.free),
        // Proof: using work package scope here failed the actual shared summaries on both stores.
        occupancyScope: 'organization',
        directory: shared,
      };
    if (local === undefined) throw new Error(`resource ${resourceId} has no stated capacity`);
    return {
      ...resource,
      capacity: local,
      free: local - held,
      occupancyScope: 'work_package',
      directory: null,
    };
  });
  return {
    prerequisites,
    leaves,
    doesNotFit,
    claimed,
    subtreeClaims: held,
    resources,
    occupancyScope: 'work_package',
  };
}

/** The subtree claim on the nearest ancestor holding one, walking up from `parentId`. */
function nearestSubtreeClaim(
  parentId: string | null,
  byId: ReadonlyMap<string, LabelledWorkItem>,
  subtreeClaims: ReadonlyMap<string, StampedClaim>,
  personOf: (personId: string) => NamedPerson,
): SubtreeClaimAbove | null {
  // No cycle guard: `deriveNumbers` has already thrown for a parent cycle or an
  // orphan, so this walk ends at a root.
  for (let at = parentId; at !== null;) {
    const row = byId.get(at);
    if (row === undefined) throw new Error(`work item ${at} is not a row of this read`);
    const holding = subtreeClaims.get(at);
    if (holding !== undefined) {
      return {
        claimId: holding.id,
        workItemId: at,
        holder: personOf(holding.personId),
        runId: holding.runId,
        parentClaimId: holding.parentClaimId,
      };
    }
    at = row.parentId;
  }
  return null;
}

/** Adds holder names and unit-only denied aggregates after the actual fit calculation. */
export async function startableWithHolders(
  work: StartableWork,
  authority: Parameters<typeof sharedHolders>[0] & {
    readonly holderNames: (ids: readonly string[]) => Promise<ReadonlyMap<string, string>>;
  },
): Promise<StartableWork> {
  const shortages = work.doesNotFit.flatMap(({ exhausted }) =>
    exhausted.scope === undefined
      ? []
      : [{ resourceId: exhausted.resourceId, scope: exhausted.scope }],
  );
  if (shortages.length === 0) return work;
  const projectHolders = await sharedHolders(authority, shortages);
  const enriched = work.doesNotFit.map((leaf) => {
    const { exhausted } = leaf;
    if (exhausted.scope === undefined) return { leaf, projection: null };
    return {
      leaf,
      projection: {
        scope: exhausted.scope,
        ...projectHolders(
          { resourceId: exhausted.resourceId, scope: exhausted.scope },
          leaf.workItemId,
        ),
      },
    };
  });
  const ids = [
    ...new Set(
      enriched.flatMap(
        ({ projection }) => projection?.holders.map(({ personId }) => personId) ?? [],
      ),
    ),
  ];
  const names = ids.length === 0 ? new Map<string, string>() : await authority.holderNames(ids);
  return {
    ...work,
    doesNotFit: enriched.map(({ leaf, projection }) =>
      projection === null
        ? leaf
        : {
            ...leaf,
            exhausted: {
              ...leaf.exhausted,
              scope: projection.scope,
              hiddenHolders: projection.hiddenHolders,
              holders: projection.holders.map((holder) => nameOccupancyHolder(holder, names)),
            },
          },
    ),
  };
}
