import { formatStepNodeId, parseStepNodeId, type StepIdentityRead } from '@wbs/domain';

import { workPackageIdOfSubscription } from '../../ports/work-package-event';
import type { ReplayOrchestrator } from './replay-orchestrator';

type ResolveStep = (id: string) => string;

/**
 * Resolves typed Step identities in the complete windows already admitted for reconnect.
 * Authorization and continuity precede any alias read. A rejected projection emits no frames.
 * Catalogue maintenance runs with publishers stopped, so captured sequences are independent of
 * the committed alias read and can come from either the live buffer or the durable log.
 */
export async function replayStepIdentities(
  replay: Pick<ReplayOrchestrator, 'replay'>,
  readIdentity: (workPackageId: string) => Promise<StepIdentityRead>,
  points: Record<string, number>,
): ReturnType<ReplayOrchestrator['replay']> {
  const windows = await replay.replay(points);
  for (const [subscription, window] of Object.entries(windows)) {
    // Proof: omitting either cutoff separately requested an alias read for a current or pruned replay window.
    if (window.status === 'denied' || window.events.length === 0) continue;
    const workPackageId = workPackageIdOfSubscription(subscription);
    // Proof: omitting this boundary let a recorded retired project stream replay.
    if (workPackageId === null) throw new Error('replay window has no Work Package subscription');
    // Proof: replacing the admitted package ID sent the durable-window test to the wrong identity owner.
    const identity = await readIdentity(workPackageId);
    // Proof: omitting the pre-catalogue arm accessed an absent roster on a retained pre-catalogue event.
    if (identity.kind === 'pre_catalogue' || identity.aliases.length === 0) continue;
    const aliases = new Map(identity.aliases.map(({ oldStepId, stepId }) => [oldStepId, stepId]));
    const resolve = (id: string) => aliases.get(id) ?? id;
    windows[subscription] = {
      ...window,
      events: window.events.map((event) => ({
        ...event,
        message: projectMessage(event.message, resolve),
      })),
    };
  }
  return windows;
}

/** Only the Step-bearing fields of the published event dialect participate in resolution. */
function projectMessage(message: unknown, resolve: ResolveStep): unknown {
  if (!isRecord(message)) return message;
  switch (message['type']) {
    case 'step_added':
    case 'step_renamed':
    case 'step_updated': {
      const step = readRecord(message['step']);
      return { ...message, step: { ...step, id: resolve(readStepId(step['id'])) } };
    }
    case 'step_removed':
      return { ...message, stepId: resolve(readStepId(message['stepId'])) };
    case 'tree_replaced':
      return {
        ...message,
        workItems: readList(message['workItems']).map((workItem) =>
          projectWorkItem(readRecord(workItem), resolve),
        ),
      };
    default:
      return message;
  }
}

const stepMaps = [
  'estimates',
  'actuals',
  'progress',
  'charged',
  'finalDays',
  'assignees',
  'attempts',
  'spans',
  'nodeReadings',
] as const;

/** Containing rows, outer measure keys and unrelated authored values keep their recorded spelling. */
function projectWorkItem(row: Record<string, unknown>, resolve: ResolveStep) {
  const projected = { ...row };
  for (const field of stepMaps)
    if (Object.hasOwn(row, field)) projected[field] = projectStepMap(row[field], resolve);
  for (const field of ['measures', 'measureEstimates'] as const) {
    if (!Object.hasOwn(row, field)) continue;
    projected[field] = Object.fromEntries(
      Object.entries(readRecord(row[field])).map(([key, values]) => [
        key,
        projectStepMap(values, resolve),
      ]),
    );
  }
  if (Object.hasOwn(row, 'steps')) {
    const seen = new Set<string>();
    projected['steps'] = readList(row['steps']).map((value) => {
      const step = readRecord(value);
      const stepId = resolve(readStepId(step['stepId']));
      // Proof: omitting the uniqueness check returned two entries for the same surviving Step.
      assertUniqueIdentity(seen, stepId);
      return { ...step, stepId };
    });
  }
  if (Object.hasOwn(row, 'blockages'))
    projected['blockages'] = projectStepMap(row['blockages'], resolve);
  if (Object.hasOwn(row, 'nodeResources'))
    projected['nodeResources'] = projectStepMap(row['nodeResources'], resolve, (value, stepId) =>
      projectNodeResources(readRecord(value), resolve, { workItemId: row['id'], stepId }),
    );
  if (Object.hasOwn(row, 'blockageCauses'))
    projected['blockageCauses'] = projectStepMap(row['blockageCauses'], resolve, (value) =>
      projectBlockageRoots(value, resolve),
    );
  return projected;
}

/** Each list is a set of root addresses, so independent recorded roots cannot coalesce. */
function projectBlockageRoots(value: unknown, resolve: ResolveStep) {
  const seen = new Set<string>();
  return readList(value).map((entry) => {
    const root = readRecord(entry);
    if (root['kind'] !== 'step') return root;
    const nodeId = projectNodeId(root['nodeId'], resolve);
    // Proof: omitting the set check emitted two captured roots at one surviving node.
    assertUniqueIdentity(seen, nodeId);
    return { ...root, nodeId };
  });
}

interface RecordedNodeOwner {
  readonly workItemId: unknown;
  readonly stepId: string;
}

function projectNodeResources(
  resources: Record<string, unknown>,
  resolve: ResolveStep,
  owner: RecordedNodeOwner,
) {
  const assignment = readRecord(resources['assignment']);
  return {
    ...resources,
    nodeId: projectNodeId(resources['nodeId'], resolve, owner),
    assignment:
      assignment['kind'] === 'assumed'
        ? { ...assignment, fromStepId: resolve(readStepId(assignment['fromStepId'])) }
        : assignment,
  };
}

function projectStepMap(
  value: unknown,
  resolve: ResolveStep,
  projectValue: (value: unknown, rawStepId: string) => unknown = (current) => current,
): Record<string, unknown> {
  const names = new Set<string>();
  return Object.fromEntries(
    Object.entries(readRecord(value)).map(([key, entry]) => {
      // Proof: retaining raw map keys failed the buffered replay of the captured Step fields.
      const stepId = resolve(readStepId(key));
      // Proof: omitting the uniqueness check admitted a corrupt estimate map with 200 instead of 500.
      assertUniqueIdentity(names, stepId);
      return [stepId, projectValue(entry, key)];
    }),
  );
}

function assertUniqueIdentity(seen: Set<string>, identity: string): void {
  if (seen.has(identity)) throw new Error('replayed event repeats a resolved Step identity');
  seen.add(identity);
}

function projectNodeId(value: unknown, resolve: ResolveStep, owner?: RecordedNodeOwner): string {
  const parsed = parseStepNodeId(readStepId(value));
  // Proof: omitting the input check substituted a property-access error for the malformed-node refusal.
  if (!parsed.ok) throw new Error('replayed event has a malformed Step Node identity');
  // Proof: omitting either raw owner component accepted a recorded resource tied to a different Step or Work Item.
  if (
    owner !== undefined &&
    (owner.workItemId !== parsed.ref.workItemId || owner.stepId !== parsed.ref.stepId)
  )
    throw new Error('replayed node address disagrees with its recorded owner');
  const projected = formatStepNodeId({ ...parsed.ref, stepId: resolve(parsed.ref.stepId) });
  // Proof: omitting the output check returned a node address containing an unencodable surviving ID.
  if (!parseStepNodeId(projected).ok)
    throw new Error('resolved replay Step Node identity cannot be represented');
  return projected;
}

function readStepId(value: unknown): string {
  // Proof: omitting this check replayed the captured empty operand instead of rejecting it.
  if (typeof value !== 'string' || value.length === 0)
    throw new Error('replayed event has a malformed Step identity');
  return value;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function readRecord(value: unknown): Record<string, unknown> {
  // Proof: omitting this check deferred the null-map refusal to an incidental Object.entries error.
  if (!isRecord(value)) throw new Error('replayed event Step fields are malformed');
  return value;
}

function readList(value: unknown): unknown[] {
  // Proof: omitting this check deferred the invalid-list refusal to an incidental map error.
  if (!Array.isArray(value)) throw new Error('replayed event Step collection is malformed');
  return value;
}
