import type { StepIdentityAlias } from '@wbs/domain';

import type { Claim } from '../ports/claim-store';
import type { StoredProgress } from '../ports/progress-store';
import {
  type CompensatingCommand,
  type Preconditions,
  stepOfRevisionKey,
  stepRevisionKey,
} from './compensating';
import { historicalFirstChildPair } from './historical-first-child-pair';
import { projectDelete, projectRestore } from './structural-replay-step-operands';

/** A local sparse recipe is projected together with its metadata, or kept entirely captured. */
function supportsProjection(
  command: CompensatingCommand,
  structural: ReadonlySet<CompensatingCommand>,
): boolean {
  // Proof: omitting allowance eligibility made the mounted merged undo stale, 409 instead of 200.
  // Proof: dropping either budget direction left the genuine merged four-command undo stale.
  // Proof: removing either measure eligibility made the mounted archived undo return 404.
  // Proof: dropping assignment eligibility made the mounted archived undo return 404.
  // Proof: making either attempt recipe ineligible kept archived merged undo at 404.
  // Proof: dropping either claim recipe from this list made mounted archived release undo return 404.
  switch (command.do) {
    case 'set_step_allowance':
    case 'set_estimate':
    case 'clear_estimate':
    case 'set_actual':
    case 'clear_actual':
    case 'set_measure':
    case 'clear_measure':
    case 'restore_attempt':
    case 'remove_attempt':
    case 'add_claims':
    case 'remove_claims':
    case 'assign':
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
      return command.steps.every((step) => supportsProjection(step, structural));
    case 'restore_subtree':
    case 'delete_subtree':
    case 'move_claims':
      return structural.has(command);
    default:
      return false;
  }
}

/** Projects the Step addresses in admitted local recipes. */
function projectCommand(
  command: CompensatingCommand,
  resolve: (stepId: string) => string,
  resolveClaimStep: (stepId: string) => string,
  resolvePointStep: (stepId: string) => string,
): CompensatingCommand {
  const projectClaim = (claim: Claim): Claim =>
    claim.stepId === null ? claim : { ...claim, stepId: resolveClaimStep(claim.stepId) };
  // Proof: omitting allowance address projection made the mounted merged undo stale, 409 instead of 200.
  // Proof: leaving either old measure operand made the mounted replay return 404.
  // Proof: leaving the captured assignment address made the mounted archived undo return 404.
  switch (command.do) {
    case 'set_step_allowance':
    case 'set_estimate':
    case 'clear_estimate':
    case 'set_actual':
    case 'clear_actual':
    case 'set_measure':
    case 'clear_measure':
    case 'remove_attempt':
    case 'set_measure_estimate':
    case 'clear_measure_estimate':
    case 'replace_blockage':
    case 'assign':
    case 'set_progress':
    case 'clear_progress':
      // Proof: dropping each estimate, actual, or measure-estimate arm independently broke native replay.
      // Proof: keeping the captured command id made all four merged SQLite replays refuse.
      return { ...command, stepId: resolvePointStep(command.stepId) };
    // Proof: omitting either attempt Step projection left mounted archived undo at 404.
    case 'restore_attempt':
      return {
        ...command,
        attempt: { ...command.attempt, stepId: resolvePointStep(command.attempt.stepId) },
      };
    // Proof: omitting either claim-row address or either progress address caused
    // an independent 404 during the mounted historical claim and release cycle.
    case 'add_claims':
      return {
        ...command,
        claims: command.claims.map(projectClaim),
        stated: command.stated.map((key) => ({ ...key, stepId: resolveClaimStep(key.stepId) })),
      };
    case 'remove_claims':
      return {
        ...command,
        claims: command.claims.map(projectClaim),
        cleared: command.cleared.map((key) => ({ ...key, stepId: resolveClaimStep(key.stepId) })),
      };
    case 'restore_subtree':
      return projectRestore(command, resolvePointStep);
    case 'delete_subtree':
      return projectDelete(command, resolvePointStep);
    case 'move_claims':
      return { ...command, claims: command.claims.map(projectClaim) };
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
      return {
        ...command,
        steps: command.steps.map((nested) =>
          projectCommand(nested, resolve, resolveClaimStep, resolvePointStep),
        ),
      };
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

/** Reads the captured allowance operands in command order. */
function listAllowanceSteps(command: CompensatingCommand): string[] {
  switch (command.do) {
    case 'set_step_allowance':
      // Proof: omitting the subject check let mounted replay discard corrupt empty or missing Steps as stale.
      if (typeof command.stepId !== 'string' || command.stepId.length === 0)
        throw new Error('journal allowance command has no recorded Step');
      return [command.stepId];
    case 'batch':
      // Proof: omitting batch descent let mounted undo accept wrapped commands with missing revisions.
      return command.steps.flatMap(listAllowanceSteps);
    case 'transition_incident_nodes':
      // Proof: without this descent, a decoded incident with missing allowance revisions reached projection.
      return listAllowanceSteps(command.structural);
    default:
      return [];
  }
}

/**
 * Validate the raw allowance subjects before aliases can collapse distinct Step IDs.
 * Apply and neighbor restamping rely on both captured package-local revision maps.
 */
function checkAllowanceReplay(
  forward: CompensatingCommand,
  inverse: CompensatingCommand,
  stored: Preconditions,
): void {
  const steps = listAllowanceSteps(forward);
  // Proof: omitting inverse reversal refused the mounted repeated-Step batch with 500.
  const reversed = listAllowanceSteps(inverse).toReversed();
  // Proof: omitting either the count or the raw Step match admitted a malformed mounted undo with 200.
  if (steps.length !== reversed.length || steps.some((step, index) => step !== reversed[index]))
    throw new Error('journal allowance commands disagree on their recorded Steps');
  if (steps.length === 0) return;

  const touched = new Set(steps.map(stepRevisionKey));
  // Proof: skipping from let mounted undo restamp a malformed neighbor with 200.
  for (const [section, revisions] of [
    ['expected', stored.expected],
    ['from', stored.from],
  ] as const) {
    const recorded = Object.entries(revisions).filter(([key]) => stepOfRevisionKey(key) !== null);
    // Proof: omitting the count, raw key match, integer check or nonnegative check admitted
    // mounted undo with 200 for, respectively, missing, survivor-spelled, fractional or negative evidence.
    if (
      recorded.length !== touched.size ||
      recorded.some(
        ([key, revision]) => !touched.has(key) || !Number.isSafeInteger(revision) || revision < 0,
      )
    )
      throw new Error(`journal allowance ${section} revisions do not match the recorded Steps`);
  }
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
  checkAllowanceReplay(forward, inverse, stored);
  // Proof: removing either direction check projected its mixed progress and deferred claim-move batch.
  const pair = historicalFirstChildPair(forward, inverse);
  const structural = new Set<CompensatingCommand>(
    pair === null ? [] : [pair.restore, pair.deleting, pair.down, pair.up],
  );
  if (
    aliases.length === 0 ||
    !supportsProjection(forward, structural) ||
    !supportsProjection(inverse, structural)
  )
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
  const claimSpellings = new Map<string, string>();
  const resolveClaimStep = (recordedStep: string): string => {
    const stepId = resolve(recordedStep);
    const spelling = claimSpellings.get(stepId);
    // Proof: the two opposite claim/release spellings were admitted without this refusal.
    if (spelling !== undefined && spelling !== recordedStep)
      throw new Error('journal claim has ambiguous historical Step identities');
    claimSpellings.set(stepId, recordedStep);
    return stepId;
  };
  const siblingSpellings = new Map<string, Set<string>>();
  const resolvePointStep = (recordedStep: string): string => {
    const stepId = resolve(recordedStep);
    const spellings = siblingSpellings.get(stepId) ?? new Set<string>();
    spellings.add(recordedStep);
    siblingSpellings.set(stepId, spellings);
    return stepId;
  };
  const projectedForward = projectCommand(forward, resolve, resolveClaimStep, resolvePointStep);
  const projectedInverse = projectCommand(inverse, resolve, resolveClaimStep, resolvePointStep);
  for (const [stepId, spelling] of claimSpellings) {
    const siblings = siblingSpellings.get(stepId);
    // Proof: omitting this check admitted inconsistent point keys in both recorded claim directions.
    if (siblings !== undefined && (siblings.size !== 1 || !siblings.has(spelling)))
      throw new Error('journal claim has ambiguous historical Step identities');
  }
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
