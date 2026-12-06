import { PERMISSIONS } from '@wbs/domain/access-role';
import { type Type, type } from 'arktype';

import type { PlanCommandKind } from '../commands/definitions';
import { commandKindsType, commandParserRefusal } from './command-parser-refusal';
import { defineEndpointShape } from './endpoint-shape';
import {
  capacityLimitCrossed,
  claimLimitCrossed,
  limitCrossed,
} from './organization-limits-shapes';
import { organizationContextRefusal, organizationRefusal } from './organization-refusal';
import { planCommandsBody } from './plan-command-shapes';
import { engineUnavailableRefusal } from './scheduler-shapes';
import { requestSchema, responseSchema } from './schema-shape';
import { stepBlockageInactiveRefusal } from './step-blockage-refusal';
import { protectedUsage, stepInUsePairSchema } from './step-usage-shapes';
import { treeResponseSchema } from './tree-response-schema';
import { WORK_ITEM_OUTLINE } from './work-item-fields';
import { mixedBases, numberedWorkItem, workItemSlice, workItemTree } from './work-item-response';

export { commandParserRefusal } from './command-parser-refusal';

const context = { at: 'number', kind: commandKindsType } as const;
/**
 * The batch refusals that carry nothing beside their code and command context,
 * as one object over the enumerated codes rather than one arm per code: each
 * arm repeated the whole command-kind enumeration, and arktype's compile of
 * the 78 arms held about 60 MB more at load (design D47, the mcp-01 pod limit).
 * `.as` restates the per-code union the arms declared: the runtime shape is
 * that union, and TypeScript expands an object with a union property into its
 * variants only up to 25 members.
 *
 * Measured, not guarded on its own: restoring these arms alone loads the
 * shapes in 430 MB against 370 MB, inside the 500 MB bound of
 * `contracts-boot-memory.test.ts`, which the parser collapse is what holds.
 */
function plainRefusals<const C extends readonly string[]>(
  ...codes: C
): Type<{ [K in C[number]]: { at: number; kind: PlanCommandKind; error: K } }[C[number]]> {
  // Safe for the reason above: the same object, typed as the union it validates.
  return type({ ...context, error: type.enumerated(...codes) }) as unknown as Type<
    { [K in C[number]]: { at: number; kind: PlanCommandKind; error: K } }[C[number]]
  >;
}
const named = type({ id: 'string', name: 'string' });
const effect = type({ kind: "'assignment_dropped'", step: named })
  .or({ kind: "'claim_released'", step: named.or('null') })
  .or({ kind: "'label_nulled'" })
  .or({ kind: "'label_removed'" })
  .or({ kind: "'capacity_released'", size: 'number', fromId: 'string' })
  .or({ kind: "'demand_removed'", units: 'number' })
  .or({
    kind: "'assumed_assignee_changed'",
    assumedNow: 'string | null',
    assumedAfter: 'string | null',
  });
const usage = type({
  workPackages: type({
    id: 'string',
    name: 'string',
    workItems: type({
      id: 'string',
      number: 'string',
      name: 'string',
      effects: effect.array(),
    }).array(),
  }).array(),
  members: named.array(),
  // Optional on the wire: a be-01 older than `wbs-machine-credentials`
  // slice 2 omits it; every later release sends it, 0 for a team.
  'machineCredentials?': 'number',
});
/**
 * The wire omits the producer kind. Known fields are reserved across variants;
 * unknown additive fields remain readable. The binding checks producer-specific
 * required fields before erasing its internal kind. An untagged client cannot
 * infer that a missing membership belongs to a patch response.
 */
const appliedResults = type({
  results: type({
    index: 'number',
    'id?': 'string',
    'ref?': 'string',
    // Proof: widening known kind/serviceIds admitted malformed fields on createTeam,200 instead of500 in the mounted results case.
    'entity?': {
      id: 'string',
      name: 'string',
      // A person's kind, a resource's (`createResource`, `patchResource`), or a
      // measure definition's (`createMeasure`, `patchMeasure`).
      'kind?': "'person' | 'agent' | 'exclusive' | 'divisible' | 'duration' | 'count' | 'money'",
      'serviceIds?': 'string[]',
      'teamIds?': 'string[]',
      'unitLabel?': 'string',
      // A measure definition's other fields (`wbs-measure-budgets` D1).
      'key?': 'string',
      'unit?': 'string',
      'scale?': "'integer' | 'real'",
      'threePoint?': 'boolean',
      'showByDefault?': 'boolean',
      'schedulesWork?': 'boolean',
      'derived?': 'boolean',
      'order?': 'number',
      'currency?': 'string | null',
    },
    // A `claimWorkItem` result: whether it wrote nothing, the claims holding the steps, and
    // the steps `assign: true` assigned (empty for a subtree claim, alreadyHeld or no assign).
    'alreadyHeld?': 'boolean',
    'claimIds?': 'string[]',
    'assignedStepIds?': 'string[]',
    // The units its claim newly acquired (`wbs-resources` R3, R4): past a leaf's first claim, what its ask adds.
    'acquired?': type({ resourceId: 'string', units: 'number' }).array(),
    // An `assignSubtree` result: each leaf step it reassigned while another person held the
    // step's one claim (issue #669 F6), with the assignee before and that claim's holder.
    // Proof: before this field existed, `assignSubtree replies declare each claimed step they
    // reassigned` (work-item-shapes.test.ts) accepted a malformed entry; watched 2026-10-24.
    'reassignedClaimedSteps?': type({
      workItemId: 'string',
      stepId: 'string',
      previousPersonId: 'string | null',
      holder: { claimId: 'string', personId: 'string', runId: 'string | null' },
    }).array(),
  }).array(),
});
const claimHolder = type({
  claimId: 'string',
  personId: 'string',
  name: 'string',
  runId: 'string | null',
});
/** Held units from unreadable origins, without identifying fields. */
export const hiddenHolderUnits = type({ units: 'number.integer >= 0' });

/** Who holds units of an exhausted resource: one claimant and run on one leaf. */
export const occupancyHolder = type({
  personId: 'string',
  name: 'string',
  runId: 'string | null',
  workItemId: 'string',
  // `wbs-shared-occupancy` S5: a holder in another work package of the organization.
  'workPackageId?': 'string',
});
/** One short resource of `resources_exhausted`: asked, free and its holders. */
const resourceShortage = {
  resourceId: 'string',
  asked: 'number',
  free: 'number',
  holders: occupancyHolder.array(),
  'hiddenHolders?': hiddenHolderUnits,
  // `wbs-shared-occupancy` S3: only where the resource states a directory capacity.
  'scope?': "'work_package' | 'organization'",
} as const;
export const commandResults = responseSchema(appliedResults);
const readPolicies = [{ kind: 'identity', require: 'signed-in' }] as const;
// Proof: removing origin or weakening write scope reached malformed JSON,400 instead of403 in the mounted policy cases.
const writePolicies = [
  { kind: 'origin', when: 'always-unsafe-with-session-cookie' },
  { kind: 'identity', require: 'write-scope' },
] as const;
const params = requestSchema(type({ id: 'string' }));
const genericRefusals = [
  {
    status: 400,
    schema: responseSchema(
      type({ error: "'invalid_params' | 'invalid_query' | 'invalid_body' | 'invalid_json'" }),
    ),
  },
  { status: 401, schema: responseSchema(type({ error: "'unauthenticated'" })) },
] as const;
const writeRefusals = [
  ...genericRefusals,
  {
    status: 403,
    schema: responseSchema(type({ error: "'invalid_origin' | 'insufficient_scope'" })),
  },
] as const;
/**
 * A batch refused whole, before any command: the caller's organization does
 * not own the work package (the same 404 as an absent one) or its role may not
 * write there. Answered only after organization activation.
 */
const scopedBatchRefusals = [
  organizationRefusal,
  organizationContextRefusal,
  {
    status: 403,
    schema: responseSchema(
      type({
        error: "'forbidden'",
        'permission?': type.enumerated(...PERMISSIONS.map(({ id }) => id)),
      }),
    ),
  },
  { status: 404, schema: responseSchema(type({ error: "'not_found'" })) },
] as const;
const batchRefusals = [
  ...writeRefusals,
  ...scopedBatchRefusals,
  { status: 400, schema: commandParserRefusal },
  {
    status: 400,
    schema: responseSchema(
      type.or(
        plainRefusals(
          'too_many_commands',
          'work_package_required',
          'unknown_ref',
          'missing_id',
          'person_required',
          'duplicate_ref',
          'name_required',
          'strategy_required',
          'has_children',
          'not_before_reason_needs_a_date',
          'work_item_takes_one_type',
          'invalid_kind',
          'nothing_to_change',
        ),
      ),
    ),
  },
  {
    status: 403,
    schema: responseSchema(
      type.or(
        type({
          ...context,
          error: "'forbidden'",
          'permission?': type.enumerated(...PERMISSIONS.map(({ id }) => id)),
        }),
        plainRefusals(
          // `claimWorkItem`/`releaseWorkItem`: the caller may not act as the person named.
          'person_not_bound',
          'credential_not_for_person',
          // An opted-in run's claim or release for its own person under another run.
          'run_mismatch',
          'parent_claim_foreign',
        ),
      ),
    ),
  },
  {
    status: 404,
    schema: responseSchema(
      type.or(
        plainRefusals(
          'not_found',
          'parent_claim_unknown',
          'unknown_step',
          'unknown_dependency',
          // Retired by `wbs-measure-budgets` slice 2 and kept for the swap, like
          // `frozen` below: an outgoing be-01 still answers it.
          'unknown_metric',
          'unknown_measure',
          'unknown_person',
          'unknown_team',
          'unknown_tag',
          'unknown_service',
          'unknown_type',
          'unknown_system',
          'unknown_resource',
          // `patchResource.providerId` naming no provider instance.
          'unknown_provider',
          'unknown_attempt',
          // `patchPerson.accountId` naming no member of the person's organization.
          'unknown_account',
        ),
      ),
    ),
  },
  {
    status: 409,
    schema: responseSchema(
      type.or(
        plainRefusals(
          'type_conflict',
          'cycle',
          'source_parent_claimed',
          'last_super_admin',
          // `patchResource.providerId` naming another organization's instance.
          'provider_not_in_organization',
          // Retired at ADR 0023 and deliberately kept: no release since refuses a
          // move for a frozen number, but an outgoing be-01 can answer a browser
          // holding the incoming fe-01 for the length of a swap, and an arm this
          // union lacks is a 409 the client cannot parse at all.
          'frozen',
          // `arrangeBySchedule` while the work package's selected optimized variant is
          // still solving, and on a deployment with no optimizer installed.
          'arrangement_positions_unavailable',
          'dependency_calendar_missing',
          'external_dependencies_inactive',
          'work_package_deleting',
          'schedule_not_ready',
          'engine_unavailable',
          'rolled_up',
          // `setMeasure` on a derived measure, or a fraction on an integer one.
          'derived_measure',
          'scheduling_measure_fact',
          'scale_mismatch',
          // `setMeasureEstimate` in `time`, or on a definition without three points.
          // Proof: with these two arms removed, `answers 409 for a trio in time
          // or hours …` (be-01 work-item.controller.test.ts) answered 500; watched 2026-10-23.
          'scheduling_measure_estimate',
          'three_point_forbidden',
          // `setBudget`/`clearBudget` in `time`; a rate card missing on money or
          // sent on another measure (`wbs-measure-budgets` D35, D43).
          // Proof: with these three arms removed, `answers 409 for a budget in
          // time and a cost fact without a rate card, 422 for a negative cap`
          // (be-01 work-item.controller.test.ts) answered 500; watched 2026-10-23.
          'scheduling_measure_budget',
          'rate_card_required',
          'rate_card_forbidden',
          'ancestor',
          // A typed dependency whose endpoints resolve a step node onto itself.
          'self_node',
          'not_a_parent',
          'duplicate_dependency',
          'too_large',
          // `setStatus` refusals (`add-work-item-statuses`).
          'readiness_after_progress',
          'cannot_hold_done',
          'no_steps',
          // Attempt refusals (`step-node-attempts` D2).
          'node_done',
          'attempt_running',
          'no_running_attempt',
          // Claim refusals that carry nothing beside their reason (`wbs-team-claims`).
          'parent_claim_not_ancestor',
          'item_done',
          'steps_on_subtree',
          'resources_on_subtree',
          'not_claimed_by',
        ),
      ),
    ),
  },
  // Measure definition refusals (`wbs-measure-budgets` D1, D2): the
  // organization's own definitions stand in the way, or legacy access has no
  // legacy organization to own one.
  // Proof: with this arm removed, three cases of
  // measure-organization.controller.db.test.ts answered 500 "returned an
  // undeclared refusal" (4 pass, 3 fail); watched 2026-10-23.
  {
    status: 409,
    schema: responseSchema(
      type.or(
        plainRefusals(
          'organization_required',
          'measure_key_taken',
          'measure_key_immutable',
          'measure_shape_immutable',
          'second_scheduling_measure',
          'scheduling_measure_fixed',
          'currency_required',
          'currency_forbidden',
          'unit_required',
          'measure_in_use',
        ),
      ),
    ),
  },
  {
    status: 409,
    schema: responseSchema(
      type.or(
        type({ ...context, error: "'not_startable'", status: 'string' }),
        type({
          ...context,
          // Proof: removing this arm failed the shared refusal validator and generated MCP prerequisite document tests (task-6-3-admission-proofs/refusal-shape.log).
          error: "'prerequisites_unmet'",
          stepIds: 'string[]',
          blockers: type({
            workItemId: 'string',
            stepId: 'string | null',
            type: "'FS' | 'SS' | 'FF'",
            provenance: "'workflow' | 'legacy' | 'authored'",
            relationshipId: 'string | null',
          }).array(),
        }),
        type({ ...context, error: "'step_done'", stepIds: 'string[]' }),
        type({ ...context, error: "'already_claimed'", holders: claimHolder.array() }),
        type({ ...context, error: "'destination_claimed'", holders: claimHolder.array() }),
        type({ ...context, error: "'children_claimed'", holders: claimHolder.array() }),
        type({ ...context, error: "'inside_subtree_claim'", holder: claimHolder }),
        type({ ...context, error: "'overlaps_subtree_claim'", holder: claimHolder }),
        // `claimWorkItem` occupancy (`wbs-resources` R3, R4).
        type({
          ...context,
          error: "'below_declared_demand'",
          resourceId: 'string',
          asked: 'number',
          declared: 'number',
        }),
        type({
          ...context,
          error: "'below_held_occupancy'",
          resourceId: 'string',
          asked: 'number',
          held: 'number',
        }),
        type({
          ...context,
          error: "'resources_exhausted'",
          ...resourceShortage,
          resources: type(resourceShortage).array(),
        }),
        // An organization limit (`wbs-organization-limits` L9).
        // Proof: with this arm removed, the three directory refusals of
        // agent-person-limit.controller.db.test.ts answered 500 "returned an
        // undeclared refusal"; watched 2026-10-22.
        type({ ...context, error: "'agent_person_limit'", ...limitCrossed }),
        // Proof: with this arm removed, `refuses the forty-first bound claim`
        // and five more cases of claim-limit.controller.db.test.ts answered 500
        // "returned an undeclared refusal" (7 pass, 6 fail); watched 2026-10-22.
        type({ ...context, error: "'claim_limit'", ...claimLimitCrossed }),
        // Proof: with this arm removed, `refuses a statement past the cap,
        // naming the four numbers and writing nothing` and the other refusals of
        // capacity-limit.controller.db.test.ts answered 500 "returned an
        // undeclared refusal" (6 pass, 6 fail); watched 2026-10-22.
        type({ ...context, error: "'capacity_limit'", ...capacityLimitCrossed }),
        // A strict budget refusing a start (`wbs-measure-budgets` D69).
        // Proof: with this arm removed, `refuses the second start of a strict
        // 500 holding 300, naming the budget` (budget-admission.controller.db.test.ts)
        // answered 500 "returned an undeclared refusal"; watched 2026-10-24.
        type({
          ...context,
          error: "'budget_exhausted'",
          workItemId: 'string',
          measure: 'string',
          remaining: 'number | null',
          hold: 'number',
          blocked: 'boolean',
        }),
      ),
    ),
  },
  { status: 409, schema: responseSchema(type({ ...context, error: "'taken'", name: 'string' })) },
  // A sum across two rate cards (`wbs-measure-budgets` D44); null is unpriced.
  {
    status: 409,
    schema: responseSchema(
      type({
        ...context,
        error: "'mixed_rate_cards'",
        bases: mixedBases,
      }),
    ),
  },
  {
    status: 409,
    schema: responseSchema(
      type({
        ...context,
        error: "'in_use'",
        usage,
        // Present on a resource removal (`wbs-resources` R8), absent on every other.
        'counts?': {
          demands: 'number',
          capacities: 'number',
          occupancies: 'number',
          'outstandingUses?': 'number',
          // `compute-providers` P3; absent from an outgoing be-01 mid-swap.
          'providerId?': 'string | null',
          // `wbs-shared-occupancy` S8; absent from an outgoing be-01 mid-swap.
          'directoryCapacity?': 'number | null',
        },
      }),
    ),
  },
  {
    status: 409,
    schema: responseSchema(
      type.or(
        // Proof: removing this arm made mounted create/batch refusals return 500, 2026-10-17.
        type({
          ...context,
          error: "'referenced_by_step_parallel'",
          nodes: type({ workItemId: 'string', stepId: 'string' }).array(),
        }),
        type({
          ...context,
          error: "'step_nodes_in_use'",
          count: 'number.integer >= 1',
          pairs: stepInUsePairSchema.array(),
        }),
        type({ ...context, error: "'type_not_allowed_in_project'", typeIds: 'string[]' }),
        type({ ...context, error: "'node_on_parent'", dependencyIds: 'string[]' }),
        type({ ...context, error: "'descendant_step_on_leaf'", dependencyIds: 'string[]' }),
        type({
          ...context,
          error: "'referenced_by_external_dependency'",
          dependencyIds: 'string[]',
        }),
      ),
    ),
  },
  {
    status: 422,
    schema: responseSchema(
      type.or(
        plainRefusals(
          'step_not_resolved',
          'minutes_not_integer',
          'minutes_above_max',
          'invalid_estimate',
          'calendar_range',
          'unsupported_relationship_type',
          'attempt_in_future',
          'attempt_ends_before_start',
          'exclusive_demand_is_one',
        ),
        type({
          ...context,
          error: "'deadline_before_work_package_start'",
          workItemId: 'string',
          workPackageDayZero: 'string',
        }),
      ),
    ),
  },
] as const;

/**
 * Reads the complete tree, the caller's own conditional undo state (its account
 * and acting person), and current
 * step addresses. The two address fields are optional on the wire because a
 * newer client can read an older be-01 during blue/green swap or after rollback.
 * Every be-01 that knows these fields sends both; they stay outside
 * {@link workItemTree} so embedded plan documents retain their existing shape.
 *
 * Proof: with both address fields required, `tree boundary refuses missing core
 * producer fields while allowing additive metadata` failed on `must have
 * required property 'addressRevision'` and `must have required property
 * 'stepNodes'`; watched 2026-09-27. With `addressRevision` and `reference`
 * widened to `unknown`, the same test's malformed-present cases failed on
 * `Expected issues, Received: undefined`; watched 2026-09-27.
 */
export const getWorkItems = defineEndpointShape({
  method: 'GET',
  path: '/api/work-packages/:id/work-items',
  operationId: 'getApiWorkPackagesByIdWork-items',
  policies: [...readPolicies, { kind: 'organization-resource', operation: 'read' }],
  params,
  // `full=true` names today's whole dump explicitly and answers it byte for
  // byte; the paged read is getWorkItemRows. Callers that must also reach a
  // be-01 older than this query keep sending nothing: that be-01 refuses it.
  query: requestSchema(type({ 'full?': "'true'" })),
  responses: [
    {
      kind: 'json',
      status: 200,
      schema: treeResponseSchema(
        responseSchema(
          workItemTree.and({
            undoable: 'boolean',
            redoable: 'boolean',
            'addressRevision?': 'string',
            'stepNodes?': type({
              id: 'string',
              workItemId: 'string',
              stepId: 'string',
              reference: 'string | null',
            }).array(),
            // The zone a step card reads attempt instants in
            // (`step-node-attempts` D7); optional for an older be-01 mid-swap.
            'timezone?': 'string',
          }),
        ),
      ),
    },
  ],
  refusals: [
    ...genericRefusals,
    { status: 404, schema: responseSchema(type({ error: "'not_found'" })) },
    organizationRefusal,
    organizationContextRefusal,
    engineUnavailableRefusal,
  ],
  document: {
    summary: 'Read the whole work package work-item tree, every field included.',
    description:
      'Answers every work item with notes, schedule and slices, plus the work package’s steps and settings: hundreds of KB on a large work package. full=true answers the same dump. Use list work-item rows (getApiWorkPackagesByIdWork-item-rows) for paged reads; this tool is for export only. For a page of work items use getApiWorkPackagesByIdWork-item-rows; for one work item in full use getApiWorkPackagesByIdWork-itemsByWorkItemId.',
  },
});

/**
 * A work-item page row: the outline always, every other tree field only when
 * its field group was named, and `slices` only for the `slices` group.
 */
export const workItemRow = numberedWorkItem
  .pick(...WORK_ITEM_OUTLINE)
  .and({ updatedAt: 'number | null', 'slices?': workItemSlice.array() })
  .and(numberedWorkItem.omit(...WORK_ITEM_OUTLINE).partial());

/**
 * One page of a work package's work items in tree order (spec `list-reads`). Tree
 * order and every derived field are computed over the whole work package before any
 * filter; the cursor names the last row answered. A cursor whose work item has
 * left the work package answers 409 `stale_cursor`; a `parentId` naming no work item
 * of the work package answers 404 `unknown_parent`.
 */
export const getWorkItemRows = defineEndpointShape({
  method: 'GET',
  path: '/api/work-packages/:id/work-item-rows',
  operationId: 'getApiWorkPackagesByIdWork-item-rows',
  policies: [...readPolicies, { kind: 'organization-resource', operation: 'read' }],
  params,
  query: requestSchema(
    type({
      'q?': 'string',
      'status?': 'string',
      'parentId?': 'string',
      'depth?': 'string',
      'updatedSince?': 'string',
      'fields?': 'string',
      'limit?': 'string',
      'cursor?': 'string',
    }),
  ),
  responses: [
    {
      kind: 'json',
      status: 200,
      schema: responseSchema(
        type({
          rows: workItemRow.array(),
          nextCursor: 'string | null',
          workPackageRevision: 'number',
        }),
      ),
    },
  ],
  refusals: [
    ...genericRefusals,
    { status: 404, schema: responseSchema(type({ error: "'not_found'" })) },
    { status: 404, schema: responseSchema(type({ error: "'unknown_parent'" })) },
    organizationRefusal,
    organizationContextRefusal,
    engineUnavailableRefusal,
    { status: 409, schema: responseSchema(type({ error: "'stale_cursor'" })) },
  ],
  document: {
    summary: 'Read a page of a work package’s work items in tree order, outline fields by default.',
    description:
      'Each row has id, workPackageId, parentId, number, name, status, dates, revision and updatedAt. fields adds comma-separated groups: notes, schedule, slices, estimates, constraints, labels. Filters: q (name contains, case-insensitive), status (comma-separated statuses), parentId (rows below that work item) with depth (levels below it, or below the top), updatedSince (epoch ms, inclusive; filters the row’s own last write (its stamp also moves when siblings are respaced), not re-derived number, status or dates). limit is 1-200, default 25; pass nextCursor back as cursor until it is null.',
  },
});

/** One work item with every whole-tree field, its own slices and its update instant. */
export const getWorkItem = defineEndpointShape({
  method: 'GET',
  path: '/api/work-packages/:id/work-items/:workItemId',
  operationId: 'getApiWorkPackagesByIdWork-itemsByWorkItemId',
  policies: [...readPolicies, { kind: 'organization-resource', operation: 'read' }],
  params: requestSchema(type({ id: 'string', workItemId: 'string' })),
  responses: [
    {
      kind: 'json',
      status: 200,
      schema: responseSchema(
        type({
          workItem: numberedWorkItem.and({
            updatedAt: 'number | null',
            slices: workItemSlice.array(),
          }),
          workPackageRevision: 'number',
        }),
      ),
    },
  ],
  refusals: [
    ...genericRefusals,
    { status: 404, schema: responseSchema(type({ error: "'not_found'" })) },
    organizationRefusal,
    organizationContextRefusal,
    engineUnavailableRefusal,
  ],
  document: { summary: 'Read one work item in full, with its own slices.' },
});

/** Resolves a readable step address against the revision returned by the work-item read. */
export const getStepReference = defineEndpointShape({
  method: 'GET',
  path: '/api/work-packages/:id/step-references',
  operationId: 'getApiWorkPackagesByIdStep-references',
  policies: [...readPolicies, { kind: 'organization-resource', operation: 'read' }],
  params,
  query: requestSchema(type({ reference: 'string', revision: 'string' })),
  responses: [
    {
      kind: 'json',
      status: 200,
      schema: responseSchema(
        type({ stepNodeId: 'string', workItemId: 'string', stepId: 'string', reference: 'string' }),
      ),
    },
  ],
  refusals: [
    ...genericRefusals,
    { status: 404, schema: responseSchema(type({ error: "'not_found'" })) },
    organizationRefusal,
    organizationContextRefusal,
    {
      status: 409,
      schema: responseSchema(
        type({ error: "'stale_address_revision'", addressRevision: 'string' }),
      ),
    },
    {
      status: 422,
      schema: responseSchema(
        type({
          error: "'unresolvable_reference'",
          reason:
            "'malformed' | 'unknown_work_item' | 'ambiguous_work_item' | 'parent' | 'unknown_code' | 'alias_mismatch'",
        }),
      ),
    },
  ],
  document: {
    summary:
      'Resolve a step reference such as 010.s1-dev to its step node ID. Pass the addressRevision the work-item read returned (not workPackageRevision). A 409 means addresses changed since that read: read the work items again and re-check which step you mean before resolving.',
  },
});

/** Applies every command kind atomically; semantic parsing precedes the 200-command cap. */
export const applyWorkPackageCommands = defineEndpointShape({
  method: 'POST',
  path: '/api/work-packages/:id/commands',
  operationId: 'postApiWorkPackagesByIdCommands',
  policies: [...writePolicies, { kind: 'organization-resource', operation: 'mutation' }],
  params,
  body: planCommandsBody,
  responses: [
    {
      kind: 'json',
      status: 200,
      schema: responseSchema(appliedResults.and({ undoable: 'boolean', redoable: 'boolean' })),
    },
  ],
  refusals: [...batchRefusals, stepBlockageInactiveRefusal],
  document: { summary: 'Apply a batch of commands to a work package, all or none.' },
});

const stepUsagePreviewResponses = [
  {
    kind: 'json',
    status: 200,
    schema: responseSchema(
      type({ wouldRefuse: 'null' }).or({
        wouldRefuse: "'step_nodes_in_use'",
        ...protectedUsage,
      }),
    ),
  },
] as const;

/** Exactly one selector, kept nested for the generated MCP tool. */
// Proof: permitting typeName on the typeId branch accepted both with HTTP 200 in the mounted
// `preview requires the actual write permissions and obscures foreign or missing targets` test.
const typeChangeChoice = type({ typeId: type('string > 0').or('null') }).or({
  typeName: 'string',
});

/** Evaluates the existing type-change commands with their write permissions and rolls them back. */
export const previewWorkItemTypeChange = defineEndpointShape({
  method: 'POST',
  path: '/api/work-packages/:id/work-items/:workItemId/type-preview',
  operationId: 'previewWorkItemTypeChange',
  // Proof: classifying this as a read gave the missing-expectation browser request HTTP 404
  // instead of 409 in the mounted `covers every mounted organization mutation` test.
  policies: [...writePolicies, { kind: 'organization-resource', operation: 'mutation' }],
  params: requestSchema(type({ id: 'string > 0', workItemId: 'string > 0' })),
  // Proof: widening dryRun to boolean admitted false with HTTP 200 in the mounted
  // `preview requires the actual write permissions and obscures foreign or missing targets` test.
  body: requestSchema(type({ dryRun: 'true', choice: typeChangeChoice })),
  responses: stepUsagePreviewResponses,
  refusals: applyWorkPackageCommands.refusals,
  document: {
    summary: 'Preview a work item type change without writing.',
    description:
      'Set dryRun to true. Choose an existing typeId, null to clear, or typeName to preview creating or reusing a directory entry and selecting it. Requires the permissions of the corresponding commands. Returns protected Step facts that would block the change.',
  },
});

/** Evaluates a work-item move with the normal write permission and rolls it back. */
export const previewWorkItemMove = defineEndpointShape({
  method: 'POST',
  path: '/api/work-packages/:id/work-items/:workItemId/move-preview',
  operationId: 'previewWorkItemMove',
  // Proof: classifying this as a read returned 404 instead of 409 for a missing
  // browser organization expectation in `covers every mounted organization mutation`.
  policies: [...writePolicies, { kind: 'organization-resource', operation: 'mutation' }],
  params: requestSchema(type({ id: 'string > 0', workItemId: 'string > 0' })),
  // Proof: boolean dryRun admitted false, and making either placement field optional
  // admitted its omission in the mounted move preview permission and precedence test.
  body: requestSchema(
    type({ dryRun: 'true', parentId: 'string | null', afterId: 'string | null' }),
  ),
  responses: stepUsagePreviewResponses,
  refusals: applyWorkPackageCommands.refusals,
  document: {
    summary: 'Preview moving a work item without writing.',
    description:
      'Set dryRun to true. Set parentId to null for a root placement and afterId to null for first position. Requires the permission to move the work item. Returns protected Step facts that would block the move.',
  },
});

/** Directory requests retain plan kinds so work_package_required keeps its command index. */
export const applyDirectoryCommands = defineEndpointShape({
  policies: [...writePolicies, { kind: 'organization-resource', operation: 'mutation' }],
  method: 'POST',
  path: '/api/directory/commands',
  operationId: 'postApiDirectoryCommands',
  body: planCommandsBody,
  responses: [{ kind: 'json', status: 200, schema: commandResults }],
  refusals: [...batchRefusals, stepBlockageInactiveRefusal],
  document: { summary: 'Apply a batch of directory commands, all or none.' },
});
/** Evaluates removal of the type, its direct labels and its typed Step bindings in a rolled-back directory command. */
export const previewWorkItemTypeDeletion = defineEndpointShape({
  method: 'POST',
  path: '/api/work-item-types/:typeId/delete-preview',
  operationId: 'previewWorkItemTypeDeletion',
  // Proof: a read scope reached body validation (400 instead of 403) in the mounted OIDC write matrix.
  // A read operation omitted the expected organization and reached 404 instead of 409 in the mounted mutation matrix.
  // Omitting origin protection admitted a cross-origin cookie as far as a 404 instead of 403 in the mounted policy inventory.
  policies: [...writePolicies, { kind: 'organization-resource', operation: 'mutation' }],
  params: requestSchema(type({ typeId: 'string > 0' })),
  // Proof: optional or boolean dryRun admitted a missing flag or false with 200.
  // Optional cascade reached 409 and string cascade returned 200, both instead of the mounted 400.
  body: requestSchema(type({ dryRun: 'true', cascade: 'boolean' })),
  responses: stepUsagePreviewResponses,
  refusals: applyDirectoryCommands.refusals,
  document: {
    summary: 'Preview deleting a Work Item Type without writing.',
    description:
      'Set dryRun to true. Set cascade to true to allow removing direct labels, or false to keep the in_use refusal for a labelled type. Requires directory management and settings permission on every scope with a binding to the type. Returns protected Step facts that would block deletion. Re-read the Work Item Type directory and affected work packages after applying a deletion.',
  },
});
const undoResponses = [
  {
    kind: 'json',
    status: 200,
    schema: responseSchema(type({ done: 'string', detail: 'string | null' })),
  },
] as const;
const undoRefusals = [
  {
    status: 409,
    schema: responseSchema(type({ error: "'type_not_allowed_in_project'", typeIds: 'string[]' })),
  },
  stepBlockageInactiveRefusal,
  // Proof (schema validators): omitting this arm failed both undo/redo positive conflict payloads. Accepting count0 or dropping integer validation failed their independent malformed-count negatives.
  {
    status: 409,
    schema: responseSchema(
      type({
        error: "'step_nodes_in_use'",
        count: 'number.integer >= 1',
        pairs: stepInUsePairSchema.array(),
      }),
    ),
  },
  ...writeRefusals,
  organizationRefusal,
  organizationContextRefusal,
  {
    status: 403,
    schema: responseSchema(
      type({
        error: "'forbidden'",
        'permission?': type.enumerated(...PERMISSIONS.map(({ id }) => id)),
      }),
    ),
  },
  { status: 404, schema: responseSchema(type({ error: "'not_found'" })) },
  {
    status: 409,
    schema: responseSchema(
      type({
        error:
          "'nothing_to_undo' | 'replay_provenance_unavailable' | 'stale_undo' | 'external_dependencies_inactive'",
        detail: 'string | null',
      }),
    ),
  },
] as const;
/**
 * Reverses the caller's own last unchanged work package batch: its account's, or the agent person's
 * when a machine or consent credential acts (`actingPersonOf`), never another actor's.
 * A live protected-node conflict returns its count/pairs while retaining the entry.
 */
export const undoWorkPackage = defineEndpointShape({
  method: 'POST',
  path: '/api/work-packages/:id/undo',
  operationId: 'postApiWorkPackagesByIdUndo',
  policies: [...writePolicies, { kind: 'organization-resource', operation: 'mutation' }],
  params,
  responses: undoResponses,
  refusals: undoRefusals,
  document: { summary: 'Undo your own last work package batch; an agent key has its own stack.' },
});
/** Reapplies the caller's own last reversed work package batch; see {@link undoWorkPackage}. */
export const redoWorkPackage = defineEndpointShape({
  method: 'POST',
  path: '/api/work-packages/:id/redo',
  operationId: 'postApiWorkPackagesByIdRedo',
  policies: [...writePolicies, { kind: 'organization-resource', operation: 'mutation' }],
  params,
  responses: undoResponses,
  refusals: undoRefusals,
  document: {
    summary: 'Redo your own last undone work package batch; an agent key has its own stack.',
  },
});
