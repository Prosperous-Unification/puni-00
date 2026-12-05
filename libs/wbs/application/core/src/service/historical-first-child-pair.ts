import type { CompensatingCommand } from './compensating-command';

type ClaimMove = Extract<CompensatingCommand, { do: 'move_claims' }>;

function matchMoves(down: ClaimMove, up: ClaimMove, parentId: string, childId: string): boolean {
  // Proof: omitting this check admitted decoded reciprocal recipes with a repeated claim ID.
  const claimIds = new Set(down.claims.map(({ id }) => id));
  if (claimIds.size !== down.claims.length) return false;
  return (
    down.fromWorkItemId === parentId &&
    down.toWorkItemId === childId &&
    up.fromWorkItemId === childId &&
    up.toWorkItemId === parentId &&
    down.claims.length === up.claims.length &&
    down.claims.every((claim, index) => {
      const restored = up.claims.at(index);
      return (
        restored?.id === claim.id &&
        restored.workItemId === childId &&
        claim.workItemId === parentId &&
        claim.stepId !== null &&
        restored.stepId === claim.stepId &&
        restored.personId === claim.personId &&
        restored.runId === claim.runId &&
        restored.parentClaimId === claim.parentClaimId &&
        restored.accountId === claim.accountId
      );
    })
  );
}

interface StepFact {
  readonly workItemId: string;
  readonly stepId: string;
}

function capturedFactValue(fact: StepFact): string {
  return JSON.stringify(
    Object.entries(fact)
      .filter(([name]) => name !== 'workItemId')
      .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0)),
  );
}

/** Original transfers agree before the live writer can substitute current values. */
function matchesTransferredFacts<Fact extends StepFact, Key extends StepFact>(
  down: readonly Fact[],
  up: readonly Fact[],
  removed: readonly Key[],
  identify: (entry: Fact | Key) => string,
): boolean {
  if (down.length !== up.length || down.length !== removed.length) return false;
  const handedUp = new Map(up.map((entry) => [identify(entry), capturedFactValue(entry)]));
  const parentKeys = new Set(removed.map(identify));
  if (handedUp.size !== down.length || parentKeys.size !== down.length) return false;
  const visited = new Set<string>();
  for (const entry of down) {
    const key = identify(entry);
    if (visited.has(key) || !parentKeys.has(key) || handedUp.get(key) !== capturedFactValue(entry))
      return false;
    visited.add(key);
  }
  return true;
}

const node = (fact: StepFact) => fact.stepId;

/** Recognizes the paired local first-child writer with a point claim moving in place. */
export function historicalFirstChildPair(
  forward: CompensatingCommand,
  inverse: CompensatingCommand,
) {
  if (forward.do !== 'batch' || inverse.do !== 'batch') return null;
  const restore = forward.steps.at(0);
  const removeAt = inverse.steps.findIndex(({ do: name }) => name === 'delete_subtree');
  if (removeAt < 1) return null;
  const deleting = inverse.steps.at(removeAt);
  if (restore?.do !== 'restore_subtree' || deleting?.do !== 'delete_subtree') return null;
  const down = forward.steps.at(1);
  const up = inverse.steps.at(0);
  if (down?.do !== 'move_claims' || up?.do !== 'move_claims') return null;
  const child = restore.rows.at(0);
  if (!child?.parentId || restore.rows.length !== 1) return null;
  const parentId = child.parentId;
  const childId = child.id;
  const tail = forward.steps.slice(2);
  const assignAt = tail.findIndex(({ do: name }) => name === 'assign');
  const forwardDemands = assignAt < 0 ? tail : tail.slice(0, assignAt);
  const forwardAssignments = assignAt < 0 ? [] : tail.slice(assignAt);
  const inverseAssignments = inverse.steps.slice(removeAt + 1);
  const matchingAssignments =
    restore.assignments.length === forwardAssignments.length &&
    restore.assignments.length === inverseAssignments.length &&
    restore.assignments.every(({ workItemId, stepId, personId }, index) => {
      const clear = forwardAssignments.at(index);
      const set = inverseAssignments.at(index);
      return (
        workItemId === childId &&
        clear?.do === 'assign' &&
        set?.do === 'assign' &&
        clear.workItemId === parentId &&
        clear.stepId === stepId &&
        clear.personId === null &&
        set.workItemId === parentId &&
        set.stepId === stepId &&
        set.personId === personId
      );
    });
  const inverseDemands = inverse.steps.slice(1, removeAt);
  const matchingDemands =
    forwardDemands.length === 2 * inverseDemands.length &&
    inverseDemands.every((up, index) => {
      const childWrite = forwardDemands.at(index * 2);
      const parentClear = forwardDemands.at(index * 2 + 1);
      return (
        up.do === 'set_demand' &&
        up.workItemId === parentId &&
        up.units !== null &&
        childWrite?.do === 'set_demand' &&
        childWrite.workItemId === childId &&
        childWrite.resourceId === up.resourceId &&
        childWrite.units === up.units &&
        parentClear?.do === 'set_demand' &&
        parentClear.workItemId === parentId &&
        parentClear.resourceId === up.resourceId &&
        parentClear.units === null
      );
    });
  // Proof: bypassing the reciprocal comparison admitted a missing inverse progress row
  // and failed the mounted archive admission case.
  const matchingFacts =
    matchesTransferredFacts(
      restore.estimates,
      deleting.setEstimates,
      restore.removedEstimates,
      node,
    ) &&
    matchesTransferredFacts(restore.actuals, deleting.setActuals, restore.removedActuals, node) &&
    matchesTransferredFacts(
      restore.progress,
      deleting.setProgress,
      restore.removedProgress,
      node,
    ) &&
    matchesTransferredFacts(
      restore.measures,
      deleting.setMeasures,
      restore.removedMeasures,
      ({ stepId, metric }) => JSON.stringify([stepId, metric]),
    ) &&
    matchesTransferredFacts(
      restore.attempts ?? [],
      deleting.setAttempts ?? [],
      restore.removedAttempts ?? [],
      ({ stepId, attemptNumber }) => JSON.stringify([stepId, attemptNumber]),
    ) &&
    matchesTransferredFacts(
      restore.measureEstimates ?? [],
      deleting.setMeasureEstimates ?? [],
      restore.removedMeasureEstimates ?? [],
      ({ stepId, key }) => JSON.stringify([stepId, key]),
    );
  const restoredFacts = [
    ...restore.estimates,
    ...restore.actuals,
    ...restore.progress,
    ...restore.measures,
    ...restore.assignments,
    ...(restore.attempts ?? []),
    ...(restore.issuedAttemptNumbers ?? []),
    ...(restore.measureEstimates ?? []),
  ];
  const parentFacts = [
    ...restore.removedEstimates,
    ...restore.removedActuals,
    ...restore.removedProgress,
    ...restore.removedMeasures,
    ...(restore.removedAttempts ?? []),
    ...(restore.removedMeasureEstimates ?? []),
    ...deleting.setEstimates,
    ...deleting.setActuals,
    ...deleting.setProgress,
    ...deleting.setMeasures,
    ...(deleting.setAttempts ?? []),
    ...(deleting.setMeasureEstimates ?? []),
  ];
  if (
    restore.reparented.length !== 0 ||
    restore.internalDependencies.length !== 0 ||
    restore.externalDependencies.length !== 0 ||
    restore.deletionState !== undefined ||
    deleting.deletionState !== undefined ||
    (restore.budgets?.length ?? 0) !== 0 ||
    (restore.demands?.length ?? 0) !== 0 ||
    (child.teamIds?.length ?? 0) !== 0 ||
    (child.typeIds?.length ?? 0) !== 0 ||
    restoredFacts.some(({ workItemId }) => workItemId !== childId) ||
    parentFacts.some(({ workItemId }) => workItemId !== parentId) ||
    deleting.rootId !== childId ||
    deleting.expectedSubtree.length !== 1 ||
    deleting.expectedSubtree[0] !== childId ||
    deleting.remove.length !== 1 ||
    deleting.remove[0] !== childId ||
    deleting.reparented.length !== 0 ||
    !matchingDemands ||
    !matchingFacts ||
    !matchingAssignments ||
    !matchMoves(down, up, parentId, childId)
  )
    return null;
  return { parentId, childId, restore, deleting, down, up };
}
