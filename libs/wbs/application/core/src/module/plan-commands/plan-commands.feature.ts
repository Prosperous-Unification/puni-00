import type { PlanCommandKind } from '@wbs/contracts';
import {
  type AcceptedStepWorkflowEvidence,
  actingPersonOf,
  type AuthenticatedUser,
  type ClaimReceipt,
  type CredentialPin,
  credentialPinOf,
  isWriteReceipt,
  type RuntimeClaimRequest,
  type RuntimeReply,
  type RuntimeWriteRequest,
  type WriteReceipt,
} from '@wbs/contracts';
import type {
  BudgetExhausted,
  ExecutionPrerequisite,
  LeaseStanding,
  MeasureDefinition,
  MixedRateCards,
  Permission,
  ResourceUnits,
  WorkItemStatus,
} from '@wbs/domain';

import { AnnouncementCollector } from '../../ports/announcement-collector';
import type { CommandCaller } from '../../ports/command-access';
import type {
  Person,
  PersonWithTeams,
  Resource,
  ServiceTeam,
  TeamWithServices,
} from '../../ports/directory-values';
import {
  type EditAdmission,
  grantAdmission,
  type GrantedAdmission,
  LEGACY_EDIT_ADMISSION,
  NO_ADMISSION,
} from '../../ports/edit-admission';
import {
  type RefusedOrganizationAccess,
  type ResourceAccess,
} from '../../ports/organization-access';
import type { Digest } from '../../ports/runtime';
import type { StepNodesInUse } from '../../ports/step-catalogue';
import type { Service, Tag, WorkItemType } from '../../ports/work-item-values';
import type { Broadcaster } from '../../ports/work-package-event';
import { normalizeCommand } from '../../service/command-normalizers';
import type { DirectoryUsage, ResourceUsageCounts } from '../../service/directory-usage';
import { MOST_COMMANDS_IN_A_BATCH, type PlanCommand } from '../../service/plan-command';
import type { ResourceCapacityOutcome } from '../capacity/capacity.resource';
import type {
  DirectoryOutcome,
  RemoveDirectoryOutcome,
  RemoveResourceOutcome,
} from '../directory/directory.resource';
import type {
  NamedClaimHolder,
  NamedOccupancyHolder,
  PlainClaimReason,
  ReassignedClaimedStep,
} from '../work-item/claims';
import type {
  BudgetExhaustedOutcome,
  Collected,
  MoveWorkItem,
  UndoOutcome,
  WorkItemOutcome,
} from '../work-item/work-item.resource';
import type {
  CommandAdmission,
  CommandDecision,
  CommandTransaction,
} from './admitted-scope.resource';
import { applyCommand, bindCommands, CommandContext, CommandRefused } from './command-bindings';
import { crossingRefusal, type PlainReason, validateReferences } from './command-references';
import type { PlanCommandServices } from './plan-command-graph';
import type { RuntimeAdmission } from './runtime-authority';
import { prepareRuntimeClaim } from './runtime-claim';
import type { PendingRuntimeCommands, RuntimeMutationReceipt } from './runtime-command';
import { parseRuntimeClaimRequest, parseRuntimeWriteRequest } from './runtime-request';
import type { RuntimeContext } from './runtime-state';
import { prepareRuntimeWrite } from './runtime-write';

export type { PlanCommandServices } from './plan-command-graph';

/**
 * The services a command batch can invoke, and `steps` for the
 * {@link BatchPrelude} a step edit renames through.
 */
/**
 * What one step of an applied batch produced: the id of anything it created,
 * and for a directory create or patch the entry as its list route shows it —
 * the browser's `addTeam`/`renameTag` answer with the row, and a second read
 * for what the batch just wrote would be the round trip this route removes.
 */
export interface AppliedBase {
  index: number;
  ref?: string;
  id?: string;
}
interface CommandEntities {
  createTeam: ServiceTeam;
  // Proof: widening to ServiceTeam made the actual producer type fixture report TS2578.
  patchTeam: TeamWithServices;
  // Proof: widening to ServiceTeam made the missing-person-kind type fixture report TS2578.
  createPerson: Person;
  patchPerson: PersonWithTeams;
  createTag: Tag;
  patchTag: Tag;
  createService: Service;
  patchService: Service;
  createWorkItemType: WorkItemType;
  patchWorkItemType: WorkItemType;
  createResource: Resource;
  patchResource: Resource;
  createMeasure: MeasureDefinition;
  patchMeasure: MeasureDefinition;
}
type EntityKind = keyof CommandEntities;
type PlainKind = Exclude<PlanCommandKind, EntityKind>;
type MintedKind =
  | 'createWorkItem'
  | 'duplicateWorkItem'
  | 'addTypedDependency'
  | Extract<EntityKind, `create${string}`>;
// Proof: making minted id optional produced two TS2578 diagnostics in the created-result fixtures.
export type MintedBase = AppliedBase & { id: string };
/** Internal kind identifies the producer's exact entity contract; controllers erase it from the unchanged wire. */
export type AppliedCommand =
  | (AppliedBase & {
      kind: Exclude<PlainKind, MintedKind | 'claimWorkItem' | 'assignSubtree'>;
      entity?: never;
      alreadyHeld?: never;
    })
  /** A subtree assignment names the leaf steps it reassigned while someone else held their claim (issue #669 F6). */
  | (AppliedBase & {
      kind: 'assignSubtree';
      entity?: never;
      alreadyHeld?: never;
      reassignedClaimedSteps: ReassignedClaimedStep[];
    })
  /** A claim says whether it wrote nothing and which claims hold the steps. */
  | (AppliedBase & {
      kind: 'claimWorkItem';
      entity?: never;
      alreadyHeld: boolean;
      claimIds: string[];
      assignedStepIds: string[];
      /** The units the claim newly acquired (`wbs-resources` R3, R4): past a leaf's first claim, only what its ask adds. */
      acquired: ResourceUnits[];
    })
  | (MintedBase & { kind: Extract<PlainKind, MintedKind>; entity?: never })
  | {
      [K in EntityKind]: (K extends MintedKind ? MintedBase : AppliedBase) & {
        kind: K;
        entity: CommandEntities[K];
      };
    }[EntityKind];

export type Refusal =
  | { reason: 'type_not_allowed_in_project'; detail: { typeIds: string[] } }
  | { reason: 'step_nodes_in_use'; detail: StepNodesInUse }
  | { reason: 'forbidden'; permission: Permission; detail?: never }
  | { reason: PlainReason; detail?: never }
  | {
      reason: 'deadline_before_work_package_start';
      detail: { workItemId: string; workPackageDayZero: string };
    }
  | {
      reason: 'descendant_step_on_leaf' | 'node_on_parent' | 'referenced_by_external_dependency';
      detail: { dependencyIds: string[] };
    }
  | {
      reason: 'referenced_by_step_parallel';
      detail: { nodes: { workItemId: string; stepId: string }[] };
    }
  | { reason: 'taken'; detail: { name: string } }
  /** A sum across two rate cards (`wbs-measure-budgets` D44), both named, null unpriced. */
  | { reason: 'mixed_rate_cards'; detail: { bases: MixedRateCards } }
  | { reason: 'in_use'; detail: { usage: DirectoryUsage } }
  /** A resource removal's refusal also counts what names it (`wbs-resources` R8). */
  | { reason: 'in_use'; detail: { usage: DirectoryUsage; counts: ResourceUsageCounts } }
  | { reason: PlainClaimReason; detail?: never }
  | { reason: 'not_startable'; detail: { status: WorkItemStatus } }
  | {
      reason: 'prerequisites_unmet';
      detail: { stepIds: string[]; blockers: ExecutionPrerequisite[] };
    }
  | { reason: 'step_done'; detail: { stepIds: string[] } }
  | {
      reason: 'already_claimed' | 'destination_claimed' | 'children_claimed';
      detail: { holders: NamedClaimHolder[] };
    }
  | {
      reason: 'inside_subtree_claim' | 'overlaps_subtree_claim';
      detail: { holder: NamedClaimHolder };
    }
  | {
      reason: 'below_declared_demand';
      detail: { resourceId: string; asked: number; declared: number };
    }
  | {
      reason: 'below_held_occupancy';
      detail: { resourceId: string; asked: number; held: number };
    }
  | {
      reason: 'resources_exhausted';
      detail: {
        resourceId: string;
        asked: number;
        free: number;
        holders: NamedOccupancyHolder[];
        hiddenHolders?: { readonly units: number };
        /** Every short resource in resource-id order; the fields above repeat the first. */
        resources: {
          resourceId: string;
          asked: number;
          free: number;
          holders: NamedOccupancyHolder[];
          hiddenHolders?: { readonly units: number };
        }[];
      };
    }
  /** One more agent person than the organization's cap allows (`wbs-organization-limits` L9). */
  | { reason: 'agent_person_limit'; detail: { cap: number; current: number; added: number } }
  /** One more bound claim than the organization's cap allows (`wbs-organization-limits` L9). */
  | { reason: 'claim_limit'; detail: { cap: number; current: number } }
  /** More stated units of a resource than the organization's cap allows (`wbs-organization-limits` L9). */
  | {
      reason: 'capacity_limit';
      detail: { resourceId: string; cap: number; declared: number; asked: number };
    }
  /** A start a strict budget refuses (`wbs-measure-budgets` D69). */
  | { reason: 'budget_exhausted'; detail: BudgetExhausted };
/** A runtime refusal always carries its command index and recognized kind. */
export type BatchRefusal = { ok: false; at: number; kind: PlanCommandKind } & Refusal;
export type ServiceRefusal =
  | { ok: false; reason: 'type_not_allowed_in_project'; typeIds: string[] }
  | ({ ok: false; reason: 'step_nodes_in_use' } & StepNodesInUse)
  | {
      ok: false;
      reason: 'referenced_by_step_parallel';
      nodes: readonly { workItemId: string; stepId: string }[];
    }
  | {
      ok: false;
      reason: 'destination_claimed' | 'children_claimed';
      holders: readonly NamedClaimHolder[];
    }
  | Extract<WorkItemOutcome<never>, { ok: false }>
  | BudgetExhaustedOutcome
  | { ok: false; reason: PlainReason }
  | {
      ok: false;
      reason: 'deadline_before_work_package_start';
      workItemId?: string;
      workPackageDayZero?: string;
    }
  | Extract<
      | DirectoryOutcome<never>
      | RemoveDirectoryOutcome
      | RemoveResourceOutcome
      | ResourceCapacityOutcome,
      { ok: false }
    >;

export type BatchOutcome =
  { ok: true; results: AppliedCommand[]; undoable: boolean; redoable: boolean } | BatchRefusal;

/**
 * A batch refused whole under scoped access, before any command ran: the
 * organization does not own the work package (answered exactly as for an absent
 * one), or the caller's role or the restricted-creator rule forbids writing.
 */
export type WholeBatchRefusal =
  | { readonly ok: false; readonly refusal: 'not_found' }
  | { readonly ok: false; readonly refusal: 'forbidden'; readonly permission?: Permission };

/** A whole-request refusal, retaining any credential-rule body from current admission. */
export type AuthorityRefusal =
  RefusedOrganizationAccess | { readonly ok: false; readonly error: 'insufficient_scope' };
/** A replay refusal from current authority or the conditional journal operation. */
export type ScopedUndoOutcome = UndoOutcome | AuthorityRefusal;
/** A command batch outcome or its whole-request authority refusal. */
export type ScopedBatchOutcome = BatchOutcome | WholeBatchRefusal | AuthorityRefusal;

interface PreviewAccepted {
  ok: true;
  preview: true;
}

export type PreviewOutcome = PreviewAccepted | Exclude<ScopedBatchOutcome, { ok: true }>;

/**
 * A write that is not a command but must settle with a batch: a step rename
 * sent in the same edit as its allowance. It runs first, in the batch's unit
 * of work and through the batch's own graph, so what it announces leaves only
 * if the batch commits. It answers null to let the batch run, or a refusal,
 * which rolls it back and answers instead of the batch. It is not journalled.
 * Its access is freshly resolved in this transaction, before the prelude runs.
 */
export type BatchPrelude<R> = (
  graph: PlanCommandServices,
  access: ResourceAccess,
) => Promise<R | null>;

/** A batch whose {@link BatchPrelude} refused: nothing it or the batch wrote remains. */
export interface PreludeRefusal<R> {
  ok: false;
  prelude: R;
}

interface RuntimeExecutionReply {
  runtime: RuntimeReply<RuntimeMutationReceipt>;
}
type RuntimeCommandsPrelude = (
  scope: CommandAdmission,
) => Promise<RuntimeExecutionReply | PendingRuntimeCommands>;

/** Runtime identity is detached by the caller before this preparation can queue. */
interface RuntimeCommandCaller {
  readonly kind: 'runtime';
  readonly actorId: string;
  readonly actingPersonId: string | null;
  readonly prepare: RuntimeCommandsPrelude;
}

/**
 * Detaches complete plain request evidence before the writer can queue it.
 * Database authority is freshly resolved in the admitted turn against this
 * same principal and expected context; runtime evidence is already detached.
 */
function retainCaller<T extends CommandCaller | RuntimeCommandCaller>(caller: T): T {
  // Proof: omitting this snapshot let revoked A replaced by valid B reach fan-out capture in all four queued batch/prelude/undo/redo controls (2026-10-26).
  return caller.kind === 'human' ? structuredClone(caller) : caller;
}

export interface PlanCommandRunnerOptions {
  /** Required host hash capability for runtime mutation; ordinary callers may omit it. */
  digest?: Digest;
  /** Maps each admitted turn to command resources without exposing its source. */
  transaction: CommandTransaction;
  /**
   * The process graph used after the unit of work settles: reads and broadcasts
   * here observe the committed source and take their own turn.
   */
  publicServices: PlanCommandServices;
  /**
   * Where a batch's collected announcements go once it has committed and let go
   * of its turn. The **direct** broadcaster: nothing between the runner and the
   * gateway holds anything back.
   */
  announcements: Broadcaster;
}

/**
 * Commands that can lengthen or reorder the placed plan's calendar horizon.
 * Proof: without `setStepAllowance` here, `is a typed 422 over HTTP and in a
 * batch, and changes nothing` (step-allowance-edit.controller.db.test.ts)
 * stored +1000% and answered 200; watched 2026-09-28.
 */
const CALENDAR_AFFECTING_KINDS: ReadonlySet<PlanCommandKind> = new Set([
  'patchWorkItem',
  'duplicateWorkItem',
  'setEstimate',
  'setAssignee',
  // Proof: left out, `refuses assignSubtree with calendar_range and writes
  // nothing` (assignee-calendar.test.ts) applied the batch; watched 2026-10-20.
  'assignSubtree',
  'addDependency',
  // Proof: omitting setCapacity admitted a one-slot team whose three leaves exceed the calendar.
  'setCapacity',
  'setStepAllowance',
]);

/**
 * Commands that can change the combined step-node dependency graph: its
 * edges, its tree, or which node a dynamic legacy anchor lands on. Each is
 * followed by a graph check that refuses at its own index.
 *
 * `removeDependency`, directory and field commands are absent because
 * removing an edge or renaming a row cannot close a cycle.
 */
const GRAPH_AFFECTING_KINDS: ReadonlySet<PlanCommandKind> = new Set([
  'createWorkItem',
  'moveWorkItem',
  'duplicateWorkItem',
  'deleteWorkItem',
  'setEstimate',
  'clearEstimate',
  'addDependency',
  'removeDependency',
  'addTypedDependency',
  'updateTypedDependency',
  'removeTypedDependency',
]);

/**
 * Applies a {@link Command batch}: every step through the service it belongs
 * to, as one {@link Unit of work} — one {@link Turn} at the source's write
 * coordinator, and every write settled together — then
 * one journal entry and one broadcast — `plan-commands` D2–D4 and ADR 0007.
 *
 * Refs are the batch's {@link CommandContext}: a create's id is remembered
 * under its `ref`, and any `…Ref` field is replaced by that id before the
 * bound service sees the step. A ref nobody minted, or minted twice, refuses
 * the batch at that step.
 *
 * Undo and redo run through here too, for the same reason a batch does: a
 * batch's inverse is many steps, and only the outer transaction can make a
 * step that fails midway take the ones before it back.
 */
export class PlanCommandRunner {
  constructor(private readonly opts: PlanCommandRunnerOptions) {}

  /**
   * Under legacy access, with no credential: before activation no machine
   * credential admits a request, so none is pinned.
   */
  run(
    workPackageId: string,
    actorId: string,
    commands: readonly PlanCommand[],
  ): Promise<ScopedBatchOutcome> {
    return this.execute(workPackageId, { kind: 'legacy', actorId }, commands);
  }

  /**
   * {@link run} through the caller's access. Under scoped access the work package
   * and the role are checked inside the batch's own unit of work, and every
   * command is held to the organization: see {@link applyAll}.
   *
   * Request evidence is detached before queuing; current authority is resolved
   * in the writer turn. The same retained principal selects the acting person's
   * journal stack for the entry and its undoable/redoable answer.
   */
  runWithin(
    workPackageId: string,
    actor: AuthenticatedUser,
    commands: readonly PlanCommand[],
    expectedAccess: ResourceAccess,
  ): Promise<ScopedBatchOutcome> {
    return this.execute(
      workPackageId,
      { kind: 'human', principal: actor, expectedAccess },
      commands,
    );
  }

  /** Evaluates one retype using normal batch admission and discards the entire candidate. */
  previewTypeChangeWithin(
    workPackageId: string,
    workItemId: string,
    actor: AuthenticatedUser,
    choice: { typeId: string | null } | { typeName: string },
    expectedAccess: ResourceAccess,
  ): Promise<PreviewOutcome> {
    const selected: readonly PlanCommand[] =
      'typeId' in choice
        ? [
            {
              kind: 'patchWorkItem',
              workItemId,
              patch: { typeIds: choice.typeId === null ? [] : [choice.typeId] },
            },
          ]
        : [
            { kind: 'createWorkItemType', ref: 'type', name: choice.typeName },
            { kind: 'patchWorkItem', workItemId, patch: { typeRefs: ['type'] } },
          ];
    return this.execute(
      workPackageId,
      { kind: 'human', principal: actor, expectedAccess },
      selected,
      undefined,
      true,
    );
  }

  /** Evaluates the directory deletion with its current write authority and rolls it back. */
  previewTypeDeletionWithin(
    typeId: string,
    actor: AuthenticatedUser,
    cascade: boolean,
    expectedAccess: ResourceAccess,
  ): Promise<PreviewOutcome> {
    return this.execute(
      null,
      { kind: 'human', principal: actor, expectedAccess },
      [{ kind: 'deleteWorkItemType', typeId, cascade }],
      undefined,
      true,
    );
  }

  /** Evaluates the actual move under its write permission and rolls back the whole candidate. */
  previewMoveWithin(
    workPackageId: string,
    workItemId: string,
    actor: AuthenticatedUser,
    { parentId, afterId }: MoveWorkItem,
    expectedAccess: ResourceAccess,
  ): Promise<PreviewOutcome> {
    return this.execute(
      workPackageId,
      { kind: 'human', principal: actor, expectedAccess },
      [{ kind: 'moveWorkItem', workItemId, parentId, afterId }],
      undefined,
      true,
    );
  }

  /** Claims one exact target atomically with its immutable binding and acceptance receipt. */
  async claimRuntime(
    context: RuntimeContext,
    candidate: RuntimeClaimRequest,
  ): Promise<RuntimeReply<ClaimReceipt>> {
    const request = parseRuntimeClaimRequest(candidate);
    const personId = context.personId;
    const command: PlanCommand = {
      kind: 'claimWorkItem',
      workItemId: request.action.workItemId,
      personId,
      steps: [request.action.stepId],
      runId: request.action.execution.sessionId,
      ...(request.action.parentClaimId === null
        ? {}
        : { parentClaim: request.action.parentClaimId }),
    };

    const reply = await this.runRuntimeCommands(context, [command], (admitted, digest) =>
      prepareRuntimeClaim(admitted, request, digest),
    );
    if (!reply.ok) return reply;
    if (reply.value.acceptance.kind !== 'claim')
      throw new Error('runtime claim receipt kind mismatch');
    return { ok: true, value: { ...reply.value, acceptance: reply.value.acceptance } };
  }

  /** Applies one exact claimed batch atomically with its retained acceptance. */
  async writeRuntime(
    context: RuntimeContext,
    candidate: RuntimeWriteRequest,
    verifiedCompletion?: AcceptedStepWorkflowEvidence,
  ): Promise<RuntimeReply<WriteReceipt>> {
    const request = parseRuntimeWriteRequest(candidate);
    // Proof (semantic boundary): P5-35/48 bypassed normalization; invalid refs reached typed ordinary unknown_system instead of throwing before admission.
    const commands = request.action.commands.map((command) =>
      normalizeCommand(command.kind, { ...command }),
    );
    const reply = await this.runRuntimeCommands(context, commands, (admitted, digest) =>
      prepareRuntimeWrite(admitted, request, digest, verifiedCompletion),
    );
    if (!reply.ok) return reply;
    if (!isWriteReceipt(reply.value)) throw new Error('runtime write receipt kind mismatch');
    return { ok: true, value: reply.value };
  }

  /** Shared runtime admission snapshots identity before the existing command transaction queues. */
  private async runRuntimeCommands(
    context: RuntimeContext,
    commands: readonly PlanCommand[],
    prepare: (
      admitted: RuntimeAdmission,
      digest: Digest,
    ) => Promise<RuntimeReply<RuntimeMutationReceipt> | PendingRuntimeCommands>,
  ): Promise<RuntimeReply<RuntimeMutationReceipt>> {
    const digest = this.opts.digest;
    // Proof (diagnostic): P4-12/P5-40 omission changed the missing-capability negative to an incidental digest.sha256 TypeError.
    if (digest === undefined) throw new Error('runtime command digest is missing');
    // Proof: P4-10/P5-38 omission let the production read-only request accept.
    if (!context.actor.scopes.includes('write')) return { ok: false, error: 'insufficient_scope' };
    // Proof (diagnostic): P4-11/P5-39 omission changed the legacy typed-refusal test to a scope.organizationId TypeError.
    if (context.access.kind === 'legacy') return { ok: false, reason: 'runtime_scope_unavailable' };
    const { workPackageId, personId } = context;
    // Proof: P5-37 read the caller's actor again inside admission; the queued request lost its original authorized identity.
    const actorId = context.actor.id;
    const organizationId = context.access.scope.organizationId;
    // Proof: dropping this verified pin made six machine/consent public claim, write and replay cases
    // in runtime-credential-pin.db.test.ts accept another bound agent (200 instead of 403), 2026-10-22.
    // Proof: RCAP-03 retained the caller alias; all eight queued machine/consent claim,
    // write and claim/write replay cases in runtime-principal-cap.db.test.ts succeeded instead of forbidden.
    const authentication =
      context.actor.authentication === undefined ? undefined : { ...context.actor.authentication };
    const credential = credentialPinOf(authentication);

    const outcome = await this.execute(
      workPackageId,
      {
        kind: 'runtime',
        actorId,
        actingPersonId: actingPersonOf(authentication),
        prepare: async (scope) => {
          const admitted = await scope.authorizeRuntime({
            organizationId,
            workPackageId,
            personId,
            actorId,
            authentication,
            credential,
          });
          if ('ok' in admitted) return { runtime: admitted };
          const prepared = await prepare(admitted, digest);
          return 'ok' in prepared ? { runtime: prepared } : prepared;
        },
      },
      commands,
    );
    if ('runtime' in outcome) return outcome.runtime;
    if (outcome.ok) throw new Error('runtime command completed without acceptance');
    if ('refusal' in outcome)
      return outcome.refusal === 'forbidden'
        ? // Proof: runtime-second-permission-projection fault failed 'second current grant denial at runtime command admission' (command-permission.controller.db.test.ts); restored GREEN, 2026-11-09.
          {
            ok: false,
            reason: 'forbidden',
            ...(outcome.permission === undefined ? {} : { permission: outcome.permission }),
          }
        : { ok: false, reason: 'not_found' };
    return outcome;
  }

  /**
   * {@link runWithin}, with `prelude` written first in the same unit of work:
   * the batch and the prelude's write settle together or not at all.
   */
  runAfterWithin<R>(
    workPackageId: string,
    actor: AuthenticatedUser,
    prelude: BatchPrelude<R>,
    commands: readonly PlanCommand[],
    expectedAccess: ResourceAccess,
  ): Promise<ScopedBatchOutcome | PreludeRefusal<R>> {
    return this.execute(
      workPackageId,
      { kind: 'human', principal: actor, expectedAccess },
      commands,
      prelude,
    );
  }

  /**
   * {@link runDirectory} through the caller's access. Under scoped access a
   * viewer is refused, and every directory command writes only the
   * organization's own entries under their organization-local names: see
   * `DirectoryService.addWithin` and its siblings.
   */
  runDirectoryWithin(
    actor: AuthenticatedUser,
    commands: readonly PlanCommand[],
    expectedAccess: ResourceAccess,
  ): Promise<ScopedBatchOutcome> {
    return this.execute(null, { kind: 'human', principal: actor, expectedAccess }, commands);
  }

  /**
   * A batch with no work package: directory commands only, for the directory page
   * and for a model editing the directory on its own. Same turn, same unit of
   * work, and nothing is journalled — the directory has no undo. A plan
   * command in it has no work package to land in and refuses the batch as
   * `work_package_required` at its index.
   */
  runDirectory(actorId: string, commands: readonly PlanCommand[]): Promise<ScopedBatchOutcome> {
    return this.execute(null, { kind: 'legacy', actorId }, commands);
  }

  /**
   * The turn covers the unit of work and nothing after it: the broadcast is a
   * push to gw-01 over the network, and a turn held across it would let one
   * slow gateway stall every write in the process. Proof:
   * `plan-commands.test.ts` › lets go of the write lock before the broadcast
   * leaves — with the announce inside `lock.run` the second batch waited on a
   * publish held open and the test timed out.
   *
   * That rule used to be this method's alone, and three services it calls broke
   * it by publishing from inside `applyAll`. They publish through
   * this batch's own {@link AnnouncementCollector} now, held for the length of
   * the unit of work and drained here — so the rule is one mechanism rather
   * than four conventions.
   *
   * **The hold sits inside `lock.run`, not around it**, and that is not a
   * detail: `execute` runs concurrently for every queued batch and only the lock
   * makes one-at-a-time true. Held around the lock, a second batch opened a hold
   * while the first still waited for it, and the queue is process-wide.
   * Proof: with `hold` moved outside, `lets go of the write lock before the
   * broadcast leaves` and `applies a rename queued behind a refused batch, after
   * it` both failed on `error: a batch is already holding announcements`;
   * watched 2026-09-02. That *symptom* is gone since TASK-256 made the queue
   * per-caller — two concurrent holds now each get their own — but the ordering
   * is unchanged and for a second reason the symptom never named: the hold has
   * to open inside the unit of work's act and close before its decision, so
   * what it collects is exactly the writes that decision is about.
   */
  private execute(
    workPackageId: string | null,
    caller: CommandCaller,
    commands: readonly PlanCommand[],
  ): Promise<ScopedBatchOutcome>;
  private execute<R>(
    workPackageId: string | null,
    caller: CommandCaller,
    commands: readonly PlanCommand[],
    prelude: BatchPrelude<R>,
  ): Promise<ScopedBatchOutcome | PreludeRefusal<R>>;
  private execute(
    workPackageId: string | null,
    caller: RuntimeCommandCaller,
    commands: readonly PlanCommand[],
  ): Promise<BatchOutcome | WholeBatchRefusal | RuntimeExecutionReply>;
  private execute(
    workPackageId: string | null,
    caller: CommandCaller,
    commands: readonly PlanCommand[],
    prelude: undefined,
    dryRun: true,
  ): Promise<PreviewOutcome>;
  private async execute<R>(
    workPackageId: string | null,
    caller: CommandCaller | RuntimeCommandCaller,
    commands: readonly PlanCommand[],
    prelude?: BatchPrelude<R>,
    dryRun?: true,
  ): Promise<ScopedBatchOutcome | PreludeRefusal<R> | RuntimeExecutionReply | PreviewAccepted> {
    caller = retainCaller(caller);
    // Proof: replacing ordinary person derivation with null left Codex renamed after its undo; runtime null derivation wrote [null,null] for both machine and consent (R13, 2026-10-26).
    const actingPersonId =
      caller.kind === 'runtime'
        ? caller.actingPersonId
        : caller.kind === 'human'
          ? actingPersonOf(caller.principal.authentication)
          : null;
    // Proof: removing this branch admitted the real direct read-only runner in command-current-authority.controller.db.test.ts.
    if (caller.kind === 'human' && !caller.principal.scopes.includes('write'))
      return { ok: false, error: 'insufficient_scope' };
    const actorId = caller.kind === 'human' ? caller.principal.id : caller.actorId;
    const credential =
      caller.kind === 'human' ? credentialPinOf(caller.principal.authentication) : null;
    // This batch's own collector and its own graph over it. Two batches never
    // share either, and no route's graph is built over this one.
    // Proof: reusing a constructor-owned collector made compose.test.ts receive
    // the same AnnouncementCollector for two batches at its identity assertion.
    const collector = new AnnouncementCollector(this.opts.announcements);
    interface RuntimeApplied {
      runtimeApplied: RuntimeMutationReceipt;
      collected: Collected<AppliedCommand[]>;
    }
    type Applied =
      | ScopedBatchOutcome
      | PreludeRefusal<R>
      | RuntimeExecutionReply
      | PreviewAccepted
      | RuntimeApplied
      | Collected<AppliedCommand[]>;
    // Scoped writes are admitted only through this act's own grant; a
    // directory batch names no work package and is granted none.
    let grant: GrantedAdmission | null = null;
    const done = await this.opts.transaction
      .run<Applied>(
        async (scope): Promise<CommandDecision<Applied>> => {
          // Ordinary requests revalidate retained evidence; runtime contexts use their own detached admission.
          const resolved =
            caller.kind === 'runtime'
              ? await caller.prepare(scope)
              : await scope.resolveAccess(caller);
          // Proof: P4-24/P5-47 ran ordinary admission before this replay return and hit forbidden capture.
          // Proof: introducing graph entry here hit the isolated runtime replay graph tripwire (R10, 2026-10-26).
          if ('runtime' in resolved) return { commit: false, value: resolved };
          if ('ok' in resolved && !resolved.ok) return { commit: false, value: resolved };
          const prepared = 'admitted' in resolved ? resolved : null;
          const commandAccess = 'admitted' in resolved ? resolved.admitted.access : resolved.access;
          const commandCredential = prepared === null ? credential : prepared.admitted.credential;
          if (commandAccess.kind === 'scoped') {
            // Proof: skipping this admission made `answers 404 alike for a foreign
            // and an absent work package` in `command-organization.controller.db.test.ts`
            // answer 200 instead of 404; watched 2026-09-27.
            const refusal = await scope.refuseOutsideScope(
              workPackageId,
              actorId,
              commandAccess,
              {
                commands: commands.map(({ kind }) => kind),
              },
              commands,
            );
            if (refusal !== null)
              return refusal.reason === 'not_found'
                ? { commit: false, value: { ok: false, refusal: 'not_found' } }
                : {
                    commit: false,
                    value: { ok: false, refusal: 'forbidden', permission: refusal.permission },
                  };
            if (workPackageId !== null) grant = grantAdmission(workPackageId, actorId);
          }
          const workingPlan = scope.openCommandGraph(workPackageId, collector, {
            workPackageId,
            actorId,
            access: commandAccess,
            admission: admissionOf(commandAccess, grant),
          });
          // Proof: building from publicServices let the refused write survive:
          // expected [], received ["rolled back"] (2026-09-09).
          // Proof: caching the first graph made the subsequent batch omit `later`:
          // expected ["kept", "later"], received ["kept"] (2026-09-09).
          try {
            // Proof: retaining the first working graph across SQLite batches made
            // the second undo restore stale 4/5/6 figures instead of an intervening
            // ordinary write's 7/8/9 figures.
            const graph = workingPlan.services;
            // Proof: admitting one extra command returned404 instead of400 in the mounted cap-order case.
            const over = commands.at(MOST_COMMANDS_IN_A_BATCH);
            if (over !== undefined) {
              return {
                // Nothing was written, so there is nothing to undo — but the unit of
                // work opened for this act all the same, and `commit: false` is how
                // it is told to close without keeping anything. The transaction is
                // the unit of work's to open and to close; this method no longer
                // decides *when*, only *whether*.
                commit: false,
                value: {
                  ok: false,
                  at: MOST_COMMANDS_IN_A_BATCH,
                  kind: over.kind,
                  reason: 'too_many_commands',
                },
              };
            }
            // Proof: running the batch past a refused prelude set the allowance to
            // 30 in `writes no allowance when the rename is refused`
            // (step-allowance-edit.controller.db.test.ts); watched 2026-09-28.
            const preludeRefusal =
              prelude === undefined ? null : await prelude(graph, commandAccess);
            if (preludeRefusal !== null) {
              return { commit: false, value: { ok: false, prelude: preludeRefusal } };
            }
            let applied: Applied;
            const collected = await graph.workItems.collect(() =>
              this.applyAll(
                graph,
                scope,
                workPackageId,
                actorId,
                commands,
                commandAccess,
                commandCredential,
                actingPersonId,
                prepared !== null,
              ),
            );
            if (workPackageId !== null) {
              // A claim that also assigns changes assignments as setAssignee
              // does; one that does not leaves the calendar alone.
              // Proof: with the claim arm replaced by `false`, `refuses a claim
              // that assigns past the calendar` (assignee-calendar.test.ts)
              // applied the claim; watched 2026-10-20.
              const needsCalendarPreflight = commands.some(
                (command) =>
                  CALENDAR_AFFECTING_KINDS.has(command.kind) ||
                  (command.kind === 'claimWorkItem' && command.assign === true),
              );
              const tree = needsCalendarPreflight
                ? await graph.workItems.tree(workPackageId)
                : null;
              if (needsCalendarPreflight && tree === null)
                throw new Error(
                  `Work package ${workPackageId} disappeared inside its command batch`,
                );
              if (tree !== null && !('kind' in tree) && tree.scheduleError === 'calendar_range') {
                const last = commands.at(-1);
                if (last === undefined)
                  throw new Error('A calendar-affecting batch completed without a command');
                applied = {
                  ok: false,
                  at: commands.length - 1,
                  kind: last.kind,
                  reason: 'calendar_range',
                };
              } else {
                // Proof: with commit:true, the mounted `preview rolls back the candidate
                // type, including a proposed new directory entry` test detected changed rows.
                // Proof: commit:true also changed placement and revisions in both
                // `clean move preview rolls back placement, revisions, journal and events without publishing`
                // and the Memory runner's last-child blockage hand-up test.
                // Proof: returning before calendar preflight answered 200 instead of 422 in
                // the mounted `preview applies the command calendar preflight` test.
                if (dryRun === true) return { commit: false, value: { ok: true, preview: true } };
                // Onto the stack of the person the credential acts as, so an
                // agent's batch never lands on its human's own undo.
                // Proof: with `null` for the person, every case of
                // `undo-acting-person.controller.db.test.ts` failed (0 pass,
                // 5 fail); watched 2026-10-26.
                await graph.workItems.recordCollected(
                  { workPackageId, userId: actorId, personId: actingPersonId },
                  collected.recordings,
                );
                applied = collected;
              }
            } else {
              // Proof: deleting this branch in the mounted clean type deletion preview
              // committed type, label and binding changes, advanced revisions and sent two pushes.
              if (dryRun === true) return { commit: false, value: { ok: true, preview: true } };
              applied = collected;
            }
            // A committed batch by an agent renews its leases in this same
            // transaction, so the renewal takes no write turn of its own
            // (`wbs-claim-leases` L4).
            // Proof: with this renewal skipped, `renews an agent's lease on
            // every committed write, and not on a refused one`
            // (claim-lease.db.test.ts) read the old expiry (9 pass, 1 fail);
            // watched 2026-10-23.
            // Proof: replacing all four renewal guard/call commandCredential references with
            // outer credential skipped renewal (outer null). `rolls back renewed leases and
            // announcements after a late runtime receipt failure` (runtime-write.db.test.ts)
            // reached the receipt INSERT but saw "missing staged renewal or progress" instead
            // of "after lease renewal" (full 61: 57 pass, 4 fail). Exact restoration passed the
            // same 61 tests with 364 expectations; watched 2026-10-28.
            if (!('ok' in applied) && commandCredential !== null) {
              // Only the grant's own run when it opted in (M15); every lease
              // of the person otherwise.
              // Proof: with `null` for the run here, `a run-scoped write renews
              // only its run` (machine-grant-run.controller.db.test.ts) renewed
              // run b's lease too; watched 2026-10-27.
              // Proof: replacing the run argument with null made `adds a successor-owned link
              // and renews due A and pre-opt-in leases, leaving B unchanged`
              // (machine-grant-run.controller.db.test.ts) renew B too (full 17: 15 pass, 2 fail).
              // Exact restoration passed the same 17 tests with 57 expectations; watched 2026-10-27.
              const renewal = await graph.workItems.renewLeases(
                commandCredential.personId,
                commandCredential.runId ?? null,
              );
              // The renewal moves the agent's leases in every work package. Each
              // moved work package hears `claims_changed` through the collector, so
              // only after the commit and never for a rolled-back batch
              // (`wbs-claim-display` C19), except the batch's own work package when
              // the batch is dirty: its `tree_replaced` refreshes the claims.
              // A batch that changed no row (empty, directory-only) announces
              // no tree, so its own work package hears `claims_changed` too.
              // Proof (claim-lease.controller.db.test.ts, watched 2026-10-23):
              // with this loop removed, three announcing cases recorded none
              // (8 pass, 3 fail); with the own-work-package filter removed, `announces
              // once to each other work package, none extra to its own` recorded the
              // batch's work package too (9/2); with the dirty test removed,
              // `announces its own workPackage for a batch that changed no row`
              // recorded none (10/1); with the SQLite store answering its due
              // work packages before its write, `announces nothing when the batch
              // rolls back` recorded one. Publishing through the outer
              // broadcaster in place of the collector left every case green:
              // the ordinary-only runner then had no receipt hook after renewal.
              // That historical run did not prove the collector's after-commit send.
              // Proof: F2 published renewal through this.opts.announcements; `rolls back renewed
              // leases and announcements after a late runtime receipt failure` (runtime-write.db.test.ts)
              // reached the intended receipt INSERT cause and SQL rollback equality, then saw
              // one escaped a2 claims_changed (0 pass, 1 fail); watched 2026-10-25.
              for (const renewedWorkPackageId of renewal.renewedWorkPackageIds)
                if (renewedWorkPackageId !== workPackageId || !applied.dirty)
                  await collector.publish(renewedWorkPackageId, { type: 'claims_changed' });
            }
            // Proof: committing a refused estimate returned 422 but left Glacier in the SQLite plan.
            if ('ok' in applied) return { commit: false, value: applied };
            if (prepared !== null) {
              const accepted = await prepared.finishCommands(applied.result);
              if ('ok' in accepted) return { commit: false, value: { runtime: accepted } };
              return { commit: true, value: { runtimeApplied: accepted, collected: applied } };
            }
            return { commit: true, value: applied };
          } catch (cause) {
            if (cause instanceof CommandRefused) {
              return {
                commit: false,
                value: { ok: false, at: cause.at, kind: cause.kind, ...cause.refusal },
              };
            }
            throw cause;
          } finally {
            // Proof: omitting this close let callbacks retained from successful,
            // refused and throwing batches keep reading after settlement.
            workingPlan.close();
          }
        },
        // Proof: see `admissionOf`.
        () => grant?.expire(),
      )
      .finally(() => grant?.expire());
    if ('ok' in done || 'runtime' in done) return done;
    const collected = 'runtimeApplied' in done ? done.collected : done;
    // After the commit and after the turn is let go, which is what the whole
    // collector is for.
    await collector.send();
    if (workPackageId === null)
      return { ok: true, results: collected.result, undoable: false, redoable: false };
    // Through the public graph, because this runs after the collector has been
    // drained and the unit of work has settled. A staged graph may now name
    // discarded stores; its collector will never be drained again.
    const afterCommit = this.opts.publicServices;
    if (collected.dirty) await afterCommit.workItems.announceTreeNow(workPackageId);
    if ('runtimeApplied' in done) return { runtime: { ok: true, value: done.runtimeApplied } };
    // Proof: with `null` for the person, `agent B's edit keeps agent A's redo,
    // and the human's` (undo-acting-person.controller.db.test.ts) read the
    // account's redoable stack (4 pass, 1 fail); watched 2026-10-26.
    const state = await afterCommit.workItems.undoState({
      workPackageId,
      userId: actorId,
      personId: actingPersonId,
    });
    return { ok: true, results: collected.result, ...state };
  }

  /**
   * Releases the work package's claims whose lease has run out, as one unit of
   * work of its own (`wbs-claim-leases` L7): expiry is read inside the turn,
   * so a renewal admitted before it has moved the lease and one admitted after
   * finds the claim gone. It admits no user's write (`NO_ADMISSION`): what it
   * writes is the coordinator's, recorded in history alone. Its announcement
   * leaves after the commit, as a batch's does. Answers the claims released.
   */
  async releaseExpiredLeases(workPackageId: string): Promise<number> {
    const collector = new AnnouncementCollector(this.opts.announcements);
    const released = await this.opts.transaction.run<number>(
      async (scope): Promise<CommandDecision<number>> => {
        const count = await scope.releaseExpiredLeases(workPackageId, collector);
        return { commit: true, value: count };
      },
    );
    await collector.send();
    return released;
  }

  /**
   * Renews `personId`'s leases (only those of `runId` when given, M15)
   * outside any batch: the heartbeat route's
   * write, through the public graph, which reads first and takes the write
   * turn only when a lease is due (L4). Once the renewal has committed and let
   * go of the turn, it announces one type-only `claims_changed` to each
   * work package in which it moved a lease (`wbs-claim-display` C4); a renewal
   * that moved nothing, or threw, announces nothing. A batch's own renewal
   * is announced by the batch (C19). Each announcement is transient (C21).
   *
   * The work packages are announced in turn: a publish that throws answers 500
   * although the renewal committed, and leaves the later work packages
   * unannounced until their next heartbeat. In production it does not throw:
   * the gateway broadcaster reports and swallows a failed transient push.
   */
  async renewLeases(personId: string, runId: string | null): Promise<LeaseStanding> {
    const renewal = await this.opts.publicServices.workItems.renewLeases(personId, runId);
    // Proof (claim-lease.controller.db.test.ts, watched 2026-10-23): with the
    // SQLite store answering its due work packages before its turn and not awaiting
    // the write (announced before the commit), `announces nothing when the
    // renewal rolls back` recorded one (7 pass, 4 fail); answering every
    // work package the person holds a lease in, moved or not (announced
    // unconditionally), `announces nothing for a heartbeat within the minute,
    // nor a refused one` recorded a second (4 pass, 7 fail).
    for (const workPackageId of renewal.renewedWorkPackageIds)
      await this.opts.announcements.publish(workPackageId, { type: 'claims_changed' });
    return renewal.standing;
  }

  undo(workPackageId: string, actorId: string): Promise<ScopedUndoOutcome> {
    return this.walk(workPackageId, { kind: 'legacy', actorId }, 'undo');
  }

  redo(workPackageId: string, actorId: string): Promise<ScopedUndoOutcome> {
    return this.walk(workPackageId, { kind: 'legacy', actorId }, 'redo');
  }

  /** Replays only under the principal's current authority in the writer's turn. */
  undoWithin(
    workPackageId: string,
    actor: AuthenticatedUser,
    expectedAccess: ResourceAccess,
  ): Promise<ScopedUndoOutcome> {
    return this.walk(workPackageId, { kind: 'human', principal: actor, expectedAccess }, 'undo');
  }

  /** Reapplies only under the principal's current authority in the writer's turn. */
  redoWithin(
    workPackageId: string,
    actor: AuthenticatedUser,
    expectedAccess: ResourceAccess,
  ): Promise<ScopedUndoOutcome> {
    return this.walk(workPackageId, { kind: 'human', principal: actor, expectedAccess }, 'redo');
  }

  /**
   * One undo or redo as its own unit of work. A refusal rolls everything back —
   * a batch inverse that failed at step three has taken steps one and two back
   * too — and then discards the stale entry again through `afterRollback`,
   * because the service's own discard went with the rollback.
   */
  private async walk(
    workPackageId: string,
    caller: CommandCaller,
    journal: 'undo' | 'redo',
  ): Promise<ScopedUndoOutcome> {
    caller = retainCaller(caller);
    const actingPersonId =
      caller.kind === 'human' ? actingPersonOf(caller.principal.authentication) : null;
    // Proof: removing this branch let the direct read-only undo/redo assertion receive ok:true (current-authority HTTP suite).
    if (caller.kind === 'human' && !caller.principal.scopes.includes('write'))
      return { ok: false, error: 'insufficient_scope' };
    const actorId = caller.kind === 'human' ? caller.principal.id : caller.actorId;
    const collector = new AnnouncementCollector(this.opts.announcements);
    let grant: GrantedAdmission | null = null;
    // The step's own broadcast is collected rather than sent, for the reason
    // `execute` gives: the push happens after the turn is let go.
    const walked = await this.opts.transaction
      .run<Collected<ScopedUndoOutcome>>(
        async (scope): Promise<CommandDecision<Collected<ScopedUndoOutcome>>> => {
          // Proof: using request access instead admitted both queued revoked undo and redo (HTTP current-authority matrix).
          const resolved = await scope.resolveAccess(caller);
          if (!resolved.ok)
            return { commit: false, value: { result: resolved, recordings: [], dirty: false } };
          const access = resolved.access;
          // Proof: projecting only reason dropped package.write in both mounted viewer undo/redo admission tests; watched RED and restored GREEN, 2026-11-09.
          const refuse = (refusal: {
            readonly reason: 'not_found' | 'forbidden';
            readonly permission?: Permission;
          }) => ({
            commit: false as const,
            value: {
              // Proof: walk-permission-projection fault failed 'visible viewer is denied.*admission' (command-permission.controller.db.test.ts); restored GREEN, 2026-11-09.
              result: { ok: false as const, ...refusal, detail: null },
              recordings: [],
              dirty: false,
            },
          });
          if (access.kind === 'scoped') {
            // Proof: skipping this admission made `refuses undo and redo of a
            // foreign work package as of an absent one` in
            // `command-organization.controller.db.test.ts` answer the foreign
            // undo with 409 instead of 404; watched 2026-09-27.
            const refusal = await scope.refuseOutsideScope(workPackageId, actorId, access, {
              journal,
            });
            if (refusal !== null) return refuse(refusal);
            grant = grantAdmission(workPackageId, actorId);
          }
          const graph = scope.openCommandGraph(null, collector, {
            workPackageId,
            actorId,
            access,
            admission: admissionOf(access, grant),
          });
          try {
            const { workItems } = graph.services;
            const collected = await workItems.collect(() =>
              caller.kind === 'legacy'
                ? journal === 'undo'
                  ? workItems.undo(workPackageId, actorId)
                  : workItems.redo(workPackageId, actorId)
                : journal === 'undo'
                  ? workItems.undoWithin(
                      { workPackageId, userId: actorId, personId: actingPersonId },
                      access,
                    )
                  : workItems.redoWithin(
                      { workPackageId, userId: actorId, personId: actingPersonId },
                      access,
                    ),
            );
            if (collected.result.ok && access.kind === 'scoped') {
              // A backstop behind `undoWithin`'s own reference check, which refuses
              // every case the suite plants first.
              // Proof: skipping this closure check together with that reference
              // check made `rolls back an undo that would restore a foreign label`
              // in `command-organization.controller.db.test.ts` answer 200 instead
              // of 404; watched 2026-09-27.
              const crossing = await scope.listCrossReferenceKinds(
                workPackageId,
                access.scope.organizationId,
              );
              if (crossing.length > 0) return refuse({ reason: 'not_found' });
            }
            if (collected.result.ok) return { commit: true, value: collected };
            const entryId = collected.result.entryId;
            return {
              // Proof: commit:true left B notes/revision changed despite HTTP 409 in both
              // synthetic mounted compound remote-cycle replay tests (2026-10-23).
              commit: false,
              value: { ...collected, dirty: false },
              // The discard the refusal owes, in the one window it can be made: the
              // service's own went back with the rollback, and a discard issued
              // after `run` returns would be a second batch queueing behind this
              // one (D28).
              //
              afterRollback:
                entryId === undefined
                  ? undefined
                  : async (repair) => {
                      // Proof: discarding through the rolled-back graph made the
                      // memory composition throw `no journal entry id-5` instead
                      // of consuming the committed stale entry (compose.test.ts).
                      // The repair writes no work package, so it is granted nothing.
                      // Proof: skipping this repair retained exactly the selected stale row in both
                      // synthetic mounted compound remote-cycle journal snapshots (2026-10-23).
                      await repair.discardEntry(entryId);
                    },
            };
          } finally {
            // Proof: missing close made both real SQLite replay-settlement tests
            // retain usable capabilities before the writer observation ended.
            graph.close();
          }
        },
        () => grant?.expire(),
      )
      .finally(() => grant?.expire());
    await collector.send();
    // The direct broadcaster, for `execute`'s reason: the collector has been
    // drained and will not be again.
    if (walked.dirty) {
      await this.opts.publicServices.workItems.announceTreeNow(workPackageId);
    }
    return walked.result;
  }

  /**
   * Applies every command in order. Under scoped access each command is also
   * held to the organization: a directory command writes through the
   * caller's access (see {@link CommandContext.access}), every work item, step,
   * parent, sibling and predecessor it names must be this work package's, and after
   * it runs the work package may reference nothing outside the organization — the
   * closure the schedule read checks — or the batch is refused at its index.
   */
  private async applyAll(
    graph: PlanCommandServices,
    scope: CommandAdmission,
    workPackageId: string | null,
    actorId: string,
    commands: readonly PlanCommand[],
    access: ResourceAccess,
    credential: CredentialPin | null,
    actingPersonId: string | null,
    runtimeGuarded: boolean,
  ): Promise<AppliedCommand[]> {
    const refs = new Map<string, string>();
    const bindings = bindCommands(
      graph,
      runtimeGuarded || access.kind !== 'scoped' || workPackageId === null
        ? undefined
        : async (workItemId, stepId) =>
            (await scope.readStepWorkflow(
              { workPackageId, organizationId: access.scope.organizationId },
              { workItemId, stepId },
            )) !== null,
    );
    const applied: AppliedCommand[] = [];
    for (const [index, command] of commands.entries()) {
      const context = new CommandContext(
        actorId,
        workPackageId,
        index,
        command.kind,
        refs,
        access,
        credential,
        // Proof: with null here, `claims and releases as an API key's own agent
        // person` (claim-own-person.controller.db.test.ts) answered 400
        // person_required; watched 2026-10-26.
        actingPersonId,
      );
      // Proof: removing this check made the mounted cross-work-package estimate test fail:
      // Expected: 404 / Received: 200 (2026-09-27).
      if (workPackageId !== null && ('workItemId' in command || 'workItemRef' in command)) {
        // Proof: checking the literal ID before resolving this context made a batch-created
        // ref plus ignored missing ID return 404 instead of 200 (mounted, 2026-09-27).
        const workItemId = context.id(
          'workItemId' in command && typeof command.workItemId === 'string'
            ? command.workItemId
            : undefined,
          'workItemRef' in command && typeof command.workItemRef === 'string'
            ? command.workItemRef
            : undefined,
        );
        if (
          workItemId !== null &&
          !(await graph.workItems.hasWorkItemInWorkPackage(workPackageId, workItemId))
        ) {
          context.refuse({ reason: 'not_found' });
        }
      }
      if (workPackageId !== null && 'addressedBy' in command && command.addressedBy === 'node') {
        // Proof: skipping this validation made mounted clearEstimate cases return 200
        // for a parent (expected 409) and an unknown step (expected 404), 2026-09-27.
        const refusal = await graph.workItems.validateStepNode(
          workPackageId,
          context.required(command.workItemId, command.workItemRef),
          command.stepId,
        );
        if (refusal !== null) context.refuse({ reason: refusal });
      }
      if (access.kind === 'scoped') {
        if (workPackageId !== null) {
          await validateReferences(graph, workPackageId, command, context, access);
        }
      }
      applied.push(await applyCommand(bindings, command, context));
      // Asked of the state this command left, inside the batch's transaction:
      // the refusal names this command and rolls every write back.
      // Proof: this check skipped made the mounted `refuses a legacy link that
      // closes a step-node cycle`, `refuses an estimate clearing that moves a
      // legacy anchor into a cycle` and `refuses a move that brings a
      // successor under its own whole predecessor` fail on `Expected: 409,
      // Received: 200`; watched 2026-09-27.
      // Proof: bypassing addDependency's service cycle refusal still left `refuses a
      // later legacy add that closes an SS cycle and rolls back the batch` at 409;
      // also omitting addDependency from this runner guard made it receive 200
      // instead of 409. Both faults restored; watched 2026-09-28.
      // Proof: omitting the type-edit arm committed a cycle-closing type patch in the actual SQLite batch test (2026-11-20).
      if (
        workPackageId !== null &&
        (GRAPH_AFFECTING_KINDS.has(command.kind) ||
          (command.kind === 'patchWorkItem' &&
            (command.patch.typeIds !== undefined || command.patch.typeRefs !== undefined)))
      ) {
        const cycle = await graph.workItems.findDependencyCycle(workPackageId, actorId);
        if (cycle !== null) {
          context.refuse({ reason: cycle.kind === 'self_node' ? 'self_node' : 'cycle' });
        }
      }
      if (access.kind === 'scoped' && workPackageId !== null) {
        // Proof: skipping this check made `refuses a foreign service, team,
        // tag, type, person and predecessor, all or none` in
        // `command-organization.controller.db.test.ts` answer 200 instead of
        // 404 `unknown_service` for the first case; watched 2026-09-27.
        const crossing = await scope.listCrossReferenceKinds(
          workPackageId,
          access.scope.organizationId,
        );
        const first = crossing.at(0);
        if (first !== undefined) context.refuse({ reason: crossingRefusal(first) });
      }
    }
    return applied;
  }
}

/**
 * The admission a batch or journal walk's graph is built with: the creator
 * rule under legacy access; under scoped access the unit of work's own grant,
 * or {@link NO_ADMISSION} when it granted none. Scoped access never falls back
 * to the creator rule.
 *
 * Proof, watched 2026-09-28: answering `CREATOR_ADMISSION` for scoped access
 * made `recovers a restricted workPackage through a batch, undo and redo, one
 * record each` in `command-organization.controller.db.test.ts` answer 403 and
 * `never falls back to the creator rule under scoped access` in
 * `plan-command-admission.test.ts` fail; skipping either `expire`, or granting
 * the journal repair, failed that file's grant-lifetime cases.
 */
function admissionOf(access: ResourceAccess, grant: GrantedAdmission | null): EditAdmission {
  if (access.kind === 'legacy') return LEGACY_EDIT_ADMISSION;
  return grant === null ? NO_ADMISSION : grant.admission;
}
