import type { StepIdentityAlias } from '@wbs/domain';

import type { StoredProgress } from '../ports/progress-store';
import {
  type CompensatingCommand,
  type Preconditions,
  stepOfRevisionKey,
  stepRevisionKey,
} from './compensating';

/** A local sparse recipe is projected together with its metadata, or kept entirely captured. */
function supportsProjection(command: CompensatingCommand): boolean {
  // Proof: dropping either budget direction left the genuine merged four-command undo stale.
  switch (command.do) {
    case 'set_estimate':
    case 'clear_estimate':
    case 'set_actual':
    case 'clear_actual':
    case 'set_measure_estimate':
    case 'clear_measure_estimate':
    case 'set_budget':
    case 'clear_budget':
    case 'set_progress':
    case 'clear_progress':
    case 'replace_blockage':
    case 'move':
    case 'patch':
    case 'set_demand':
    case 'set_positions':
    case 'set_frozen':
      return true;
    case 'batch':
      return command.steps.every(supportsProjection);
    default:
      return false;
  }
}

/** Projects the Step addresses in admitted local recipes. */
function projectCommand(
  command: CompensatingCommand,
  resolve: (stepId: string) => string,
): CompensatingCommand {
  switch (command.do) {
    case 'set_estimate':
    case 'clear_estimate':
    case 'set_actual':
    case 'clear_actual':
    case 'set_measure_estimate':
    case 'clear_measure_estimate':
    case 'set_progress':
    case 'clear_progress':
    case 'replace_blockage':
      // Proof: dropping each estimate, actual, or measure-estimate arm independently broke native replay.
      // Proof: keeping the captured command id made all four merged SQLite replays refuse.
      return { ...command, stepId: resolve(command.stepId) };
    case 'move':
      return command.expectedProgress === undefined
        ? command
        : {
            ...command,
            expectedProgress: projectProgress(command.expectedProgress, ({ stepId }) =>
              resolve(stepId),
            ),
          };
    case 'batch':
      return { ...command, steps: command.steps.map((nested) => projectCommand(nested, resolve)) };
    default:
      return command;
  }
}

/** Rejects two captured identities which now name the same persisted progress fact. */
function projectProgress(
  facts: readonly StoredProgress[],
  resolve: (fact: StoredProgress) => string,
): StoredProgress[] {
  const steps = new Set<string>();
  return facts.map((fact) => {
    const stepId = resolve(fact);
    // Proof: dropping this check made the native duplicate-progress replay return instead of throwing.
    if (steps.has(stepId)) throw new Error('journal progress repeats a resolved Step');
    steps.add(stepId);
    return { ...fact, stepId };
  });
}

function projectKeys<Value>(
  values: Record<string, Value>,
  resolve: (key: string) => string,
): Record<string, Value> {
  const projected = new Map<string, Value>();
  for (const [key, value] of Object.entries(values)) {
    const name = resolve(key);
    // Proof: dropping this check made the native duplicate-revision replay return instead of throwing.
    if (projected.has(name)) throw new Error('journal metadata repeats a resolved Step key');
    projected.set(name, value);
  }
  return Object.fromEntries(projected);
}

function projectRevisionKey(key: string, resolve: (stepId: string) => string): string {
  const step = stepOfRevisionKey(key);
  return step === null ? key : stepRevisionKey(resolve(step));
}

function projectPreconditions(
  checks: Preconditions,
  revision: (key: string, section: 'expected' | 'from') => string,
  estimateUnit: (stepId: string) => string,
  progress: (fact: StoredProgress) => string,
): Preconditions {
  return {
    ...checks,
    expected: projectKeys(checks.expected, (key) => revision(key, 'expected')),
    from: projectKeys(checks.from, (key) => revision(key, 'from')),
    ...(checks.estimateUnits === undefined
      ? {}
      : { estimateUnits: projectKeys(checks.estimateUnits, estimateUnit) }),
    ...(checks.moveProgress === undefined
      ? {}
      : {
          moveProgress: Object.fromEntries(
            Object.entries(checks.moveProgress).map(([owner, facts]) => [
              owner,
              projectProgress(facts, progress),
            ]),
          ),
        }),
  };
}

/**
 * Resolves a journal entry's admitted local recipe without changing its raw command.
 * Capture spelling per entry so newly sampled replay preconditions can keep the old identity
 * they describe. One survivor may have multiple aliases in the organization, while a
 * historical Work Package had only one identity for that Step.
 */
export function projectReplayStepIdentity(
  forward: CompensatingCommand,
  inverse: CompensatingCommand,
  stored: Preconditions,
  aliases: readonly StepIdentityAlias[],
) {
  // Proof: bypassing both recipe checks projected a mixed progress and deferred measure batch.
  if (aliases.length === 0 || !supportsProjection(forward) || !supportsProjection(inverse))
    return {
      forward,
      inverse,
      preconditions: stored,
      encodePreconditions: (checks: Preconditions) => checks,
    };

  const survivors = new Map(aliases.map(({ oldStepId, stepId }) => [oldStepId, stepId]));
  const authored = new Map<string, string>();
  const resolve = (oldStepId: string): string => {
    const stepId = survivors.get(oldStepId);
    if (stepId === undefined) return oldStepId;
    const original = authored.get(stepId);
    // Proof: removing this refusal made the native two-originals replay return instead of throwing.
    if (original !== undefined && original !== oldStepId)
      throw new Error('journal entry has ambiguous historical Step identities');
    authored.set(stepId, oldStepId);
    return stepId;
  };
  const preconditions = projectPreconditions(
    stored,
    (key) => projectRevisionKey(key, resolve),
    resolve,
    ({ stepId }) => resolve(stepId),
  );
  const projectedForward = projectCommand(forward, resolve);
  const projectedInverse = projectCommand(inverse, resolve);
  const choose = (stepId: string, oldIds: Iterable<string>): string => {
    for (const id of oldIds) if ((survivors.get(id) ?? id) === stepId) return id;
    // Proof: removing the fallback wrote a-legacy-dev to the recaptured empty destination slot in all four archived undo cases.
    return authored.get(stepId) ?? stepId;
  };
  const storedProgress = new Map(Object.entries(stored.moveProgress ?? {}));
  const storedRevisions = {
    expected: Object.keys(stored.expected).flatMap((key) => stepOfRevisionKey(key) ?? []),
    from: Object.keys(stored.from).flatMap((key) => stepOfRevisionKey(key) ?? []),
  };
  return {
    forward: projectedForward,
    inverse: projectedInverse,
    preconditions,
    encodePreconditions(checks: Preconditions): Preconditions {
      if (authored.size === 0) return checks;
      return projectPreconditions(
        checks,
        (key, section) =>
          projectRevisionKey(key, (stepId) => choose(stepId, storedRevisions[section])),
        (stepId) => choose(stepId, Object.keys(stored.estimateUnits ?? {})),
        ({ stepId, workItemId }) =>
          choose(
            stepId,
            (storedProgress.get(workItemId) ?? []).map((fact) => fact.stepId),
          ),
      );
    },
  };
}
