import {
  formatStepNodeId,
  isDependencyEndpointScope,
  parseStepNodeId,
  type StepIdentityAlias,
} from '@wbs/domain';

/**
 * One command somebody ran on one work package: a row of the plan's history.
 *
 * The fields are the ones `WorkItemService.record` already holds. `before` and
 * `after` are the compensating and forward commands as objects — the store
 * serialises them on the way in and parses them on the way out, the way it does
 * the journal's three JSON columns, and they come back `unknown` for the same
 * reason: a cast here would be a claim about rows written by a release that may
 * no longer exist.
 *
 * There is no `NewPlanEvent` twin of this, unlike {@link NewJournalEntry}: the
 * store assigns nothing. A journal entry's `seq` is chosen by the database
 * inside the insert, so what goes in genuinely is not what comes back; here the
 * row is written exactly as the caller states it.
 *
 * See `plan_event` in `schema.ts` for what this is and — more importantly — what
 * it is not.
 */
export interface PlanEvent {
  id: string;
  workPackageId: string;
  userId: string;
  kind: string;
  /** The sentence `record` built, stored rather than re-derived; see {@link JournalPayload}. */
  label: string;
  /** The one work item the command was aimed at, or null when it named many. */
  workItemId: string | null;
  /** The step, for the kinds that carry one. */
  stepId: string | null;
  before: unknown;
  after: unknown;
  createdAt: number;
}

/** What narrows a work package's history to the part somebody asked for. */
export interface PlanEventFilter {
  /**
   * One work item's own events. Omitted is every item's, and not "the events
   * that name no item" — those are the plan-wide ones, and they are in the
   * work package's history rather than any row's.
   */
  workItemId?: string;
  /**
   * The kinds to keep. Omitted — or empty — is every kind: an empty list names
   * no kind, which is the same question as asking for no filter at all, and it
   * is the only reading that cannot surprise a caller.
   *
   * A kind nothing was ever recorded under answers nothing, and that is not an
   * error. `plan_event.kind` is a string rather than an enumeration precisely so
   * that H2's `actual` lands here without a migration, so there is no closed set
   * to refuse a name against.
   */
  kinds?: readonly string[];
  /**
   * Widens a non-empty {@link kinds} list with the `batch` events whose stored
   * `after` holds, at any depth, an object whose `do` names one of these
   * commands: a claim or release run beside other commands in one batch is
   * recorded as one `batch` event (`WorkItemService.recordCollected`), and the
   * claim history read must find it before {@link limit} cuts the list.
   * Ignored when `kinds` is omitted or empty, which already keeps every kind.
   */
  batchesHolding?: readonly string[];
  /**
   * At most this many of the newest events that pass the other filters.
   * Omitted is every event: the plan history read has no limit, the claim
   * history read always passes one. A store throws for anything but a whole
   * number of at least 1, rather than reading `-1` as "no limit" (SQLite) or
   * as "all but one" (`Array.slice`).
   */
  limit?: number;
}

/**
 * Whether `value` holds, at any depth, an object whose `do` names one of
 * `commands`: the memory twin of SQLite's `json_tree` predicate for
 * {@link PlanEventFilter.batchesHolding}. Every key named `do` counts,
 * wherever it sits, as `json_tree` visits every node; a string that merely
 * mentions `add_claims` does not.
 */
export function holdsCommand(value: unknown, commands: readonly string[]): boolean {
  // Proof: with a text match on the serialised value in front of this walk,
  // `planEvents.listFor:batches-limit` (conformance) kept the batch whose
  // rename merely mentions `add_claims`; watched 2026-10-24.
  if (Array.isArray(value)) return value.some((each) => holdsCommand(each, commands));
  if (typeof value !== 'object' || value === null) return false;
  return Object.entries(value).some(
    ([key, each]) =>
      (key === 'do' && typeof each === 'string' && commands.includes(each)) ||
      holdsCommand(each, commands),
  );
}

/**
 * Checks a {@link PlanEventFilter.limit} before a store applies it.
 *
 * @throws for a limit that is not a whole number of at least 1.
 */
export function checkPlanEventLimit(limit: number | undefined): void {
  if (limit !== undefined && (!Number.isInteger(limit) || limit < 1))
    throw new Error(`a plan event limit must be a whole number of at least 1: ${String(limit)}`);
}

/**
 * How long a recorded event lives.
 *
 * By **age**, and never by count. Pruning a history table by count is deletion
 * of exactly the thing being asked for: an afternoon's editing on one plan would
 * evict the morning, which is the property that already rules `command_journal`
 * out as a history. A year is long enough that the question "how did this
 * estimate move" has an answer for any plan anybody is still running, and short
 * enough that the table does not grow forever in the file the domain lives in.
 *
 * A constant rather than configuration, for `EVENT_LOG_MAX_PER_SUBSCRIPTION`'s
 * reason: nothing about an environment changes the right answer, and a knob
 * nobody sets is a knob nobody keeps correct.
 */
export const PLAN_EVENT_RETENTION_DAYS = 365;

/** Projects detached events using the local catalogue's historical aliases. Opaque values remain as captured. */
export function projectPlanEvents(
  events: PlanEvent[],
  aliases: readonly StepIdentityAlias[],
): PlanEvent[] {
  if (aliases.length === 0) return events;
  const steps = new Map(aliases.map(({ oldStepId, stepId }) => [oldStepId, stepId]));
  const resolve = (id: string) => steps.get(id) ?? id;
  const command = createCommandProjection(resolve);
  return events.map((event) => {
    try {
      return {
        ...event,
        stepId: event.stepId === null ? null : resolve(readStepId(event.stepId)),
        before: command(event.before),
        after: command(event.after),
      };
    } catch (cause: unknown) {
      const diagnostic = cause instanceof Error ? cause.message : String(cause);
      throw new Error(`plan event ${event.id}: ${diagnostic}`, { cause });
    }
  });
}

type ValueProjection = (value: unknown) => unknown;

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function projectList(project: ValueProjection): ValueProjection {
  return (value) => {
    // Proof: Replacing the array guard let the native malformed batch miss its Step collection refusal.
    if (!Array.isArray(value)) throw new Error('plan event Step collection is malformed');
    return value.map(project);
  };
}

/** Overlay only typed fields, retaining the archived object's field names, optional absence and extensions. */
function projectFields(
  value: unknown,
  required: Readonly<Record<string, ValueProjection>>,
  optional: Readonly<Record<string, ValueProjection>> = {},
): Record<string, unknown> {
  // Proof: Omitting the record guard lost the native malformed attempt refusal.
  if (!isRecord(value)) throw new Error('plan event Step facts are malformed');
  const projected = { ...value };
  for (const [key, project] of Object.entries(required)) projected[key] = project(value[key]);
  for (const [key, project] of Object.entries(optional))
    // Proof: Visiting absent collections made the role-era Plan Event example throw.
    if (Object.hasOwn(value, key)) projected[key] = project(value[key]);
  return projected;
}

function readStepId(value: unknown): string {
  // Proof: Dropping the identity guard let an actual recorded empty Step resolve.
  if (typeof value !== 'string' || value === '')
    throw new Error('plan event has a malformed Step identity');
  return value;
}

/** Only these command fields contain Step identities. Unknown commands and opaque payloads carry no known sites. */
function createCommandProjection(resolve: (id: string) => string): ValueProjection {
  const step = (value: unknown) => resolve(readStepId(value));
  const stepFacts = projectList((value) => projectFields(value, { stepId: step }));
  // The physical role-to-Step rename kept command JSON in its recorded dialect.
  const projectRoleEraFact = (value: unknown) =>
    isRecord(value) && !Object.hasOwn(value, 'stepId') && Object.hasOwn(value, 'roleId')
      ? projectFields(value, { roleId: step })
      : projectFields(value, { stepId: step });
  const roleEraFacts = projectList(projectRoleEraFact);
  const claims = projectList((value) =>
    projectFields(value, { stepId: (id) => (id === null ? null : step(id)) }),
  );
  const deletion = (value: unknown) =>
    projectFields(
      value,
      { blockages: stepFacts, parentBlockages: stepFacts, restoredParentProgress: stepFacts },
      { handedBlockages: stepFacts },
    );
  const node = (value: unknown) => {
    const parsed = parseStepNodeId(readStepId(value));
    // Proof: Dropping the Step Node parse guard lost the native malformed identity refusal.
    if (!parsed.ok) throw new Error('plan event has a malformed Step Node identity');
    const stepId = resolve(parsed.ref.stepId);
    const projected = formatStepNodeId({ ...parsed.ref, stepId });
    // Proof: Omitting the output check let the native UUID loser return an invalid Step Node ID.
    if (!parseStepNodeId(projected).ok)
      throw new Error('resolved Step Node identity cannot be represented');
    return projected;
  };
  const endpoint = (value: unknown) => {
    // Proof: Omitting the scope guard lost the native malformed dependency endpoint refusal.
    if (!isRecord(value) || !isDependencyEndpointScope(value['scope']))
      throw new Error('plan event has a malformed dependency endpoint');
    return value['scope'] === 'whole' ? value : projectFields(value, { stepId: step });
  };
  const dependency = (value: unknown) =>
    projectFields(value, { predecessor: endpoint, successor: endpoint });
  const receipt = (value: unknown) => projectFields(value, { dependency });
  const projectFirstChild = (record: unknown) => {
    // Proof: The prior projector returned a recorded first-child V3 instead of refusing it.
    if (!isRecord(record) || (record['version'] !== 1 && record['version'] !== 2))
      throw new Error('unrecognized first-child history version');
    const stepIds = projectList(step);
    return record['version'] === 1
      ? projectFields(record, { stepIds })
      : projectFields(record, { stepIds, blockages: stepFacts });
  };
  const command: ValueProjection = (value) => {
    if (!isRecord(value)) return value;
    switch (value['do']) {
      case 'set_estimate':
      case 'clear_estimate':
      case 'set_actual':
      case 'clear_actual':
      case 'set_measure':
      case 'clear_measure':
      case 'set_progress':
      case 'clear_progress':
      case 'assign':
        return projectRoleEraFact(value);
      case 'set_measure_estimate':
      case 'clear_measure_estimate':
      case 'replace_blockage':
      case 'remove_attempt':
      case 'set_step_allowance':
        return projectFields(value, { stepId: step });
      case 'batch':
        return projectFields(value, { steps: projectList(command) });
      case 'move':
        return projectFields(value, {}, { expectedProgress: stepFacts });
      case 'restore_attempt':
        return projectFields(value, {
          attempt: (attempt) => projectFields(attempt, { stepId: step }),
        });
      case 'add_claims':
        return projectFields(value, { claims, stated: stepFacts });
      case 'remove_claims':
        return projectFields(value, { claims, cleared: stepFacts });
      case 'move_claims':
        return projectFields(value, { claims });
      case 'delete_subtree':
        return projectFields(
          value,
          { setEstimates: roleEraFacts },
          {
            setActuals: roleEraFacts,
            setProgress: roleEraFacts,
            setMeasures: roleEraFacts,
            setAttempts: stepFacts,
            setMeasureEstimates: stepFacts,
            deletionState: deletion,
          },
        );
      case 'restore_subtree':
        return projectFields(
          value,
          { estimates: roleEraFacts, assignments: roleEraFacts, removedEstimates: roleEraFacts },
          {
            actuals: roleEraFacts,
            progress: roleEraFacts,
            measures: roleEraFacts,
            removedActuals: roleEraFacts,
            removedProgress: roleEraFacts,
            removedMeasures: roleEraFacts,
            attempts: stepFacts,
            issuedAttemptNumbers: stepFacts,
            removedAttempts: stepFacts,
            measureEstimates: stepFacts,
            removedMeasureEstimates: stepFacts,
            stepNodeMapping: projectList((mapping) =>
              projectFields(mapping, { from: node, to: node }),
            ),
            deletionState: deletion,
          },
        );
      case 'add_typed_dependency':
      case 'remove_typed_dependency':
        return projectFields(value, { dependency });
      case 'update_typed_dependency':
        return projectFields(value, { from: dependency, to: dependency });
      case 'transition_first_child':
        return projectFields(value, {
          record: projectFirstChild,
          localDependencies: projectList(dependency),
        });
      case 'transition_incident_nodes':
        return projectFields(value, {
          structural: command,
          receipts: projectList((pair) => projectFields(pair, { from: receipt, to: receipt })),
        });
      default:
        return value;
    }
  };
  return command;
}
