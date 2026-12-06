import { formatStepNodeId, parseStepNodeId } from '@wbs/domain';

import type { DeleteSubtree, DeletionState, RestoreSubtree } from './compensating-command';

type ResolveStep = (stepId: string) => string;

function projectFacts<Fact extends { readonly stepId: string }>(
  rows: readonly Fact[],
  resolve: ResolveStep,
): Fact[] {
  return rows.map((row) => ({ ...row, stepId: resolve(row.stepId) }));
}

function projectDeletion(state: DeletionState, resolve: ResolveStep): DeletionState {
  return {
    ...state,
    blockages: projectFacts(state.blockages, resolve),
    parentBlockages: projectFacts(state.parentBlockages, resolve),
    restoredParentProgress: projectFacts(state.restoredParentProgress, resolve),
    ...(state.handedBlockages === undefined
      ? {}
      : { handedBlockages: projectFacts(state.handedBlockages, resolve) }),
  };
}

function projectMappings(command: RestoreSubtree, resolve: ResolveStep) {
  const parents = new Map(command.rows.map(({ id, parentId }) => [id, parentId]));
  const seen = new Set<string>();
  return (command.stepNodeMapping ?? []).map(({ from, to }) => {
    const source = parseStepNodeId(from);
    const target = parseStepNodeId(to);
    if (!source.ok || !target.ok)
      throw new Error('journal restore has a malformed Step Node mapping');
    if (
      parents.get(target.ref.workItemId) !== source.ref.workItemId ||
      source.ref.stepId !== target.ref.stepId
    )
      throw new Error('journal restore Step Node mapping names a different owner or Step');
    const stepId = resolve(source.ref.stepId);
    const sourceNode = formatStepNodeId({ ...source.ref, stepId });
    const targetNode = formatStepNodeId({ ...target.ref, stepId });
    if (!parseStepNodeId(sourceNode).ok || !parseStepNodeId(targetNode).ok)
      throw new Error('resolved journal Step Node mapping cannot be represented');
    if (seen.has(targetNode))
      throw new Error('journal restore repeats a resolved Step Node mapping');
    seen.add(targetNode);
    return { from: sourceNode, to: targetNode };
  });
}

/** Projects the typed Step operands of a recognized historical first-child pair without changing their owners. */
export function projectRestore(command: RestoreSubtree, resolve: ResolveStep): RestoreSubtree {
  return {
    ...command,
    estimates: projectFacts(command.estimates, resolve),
    actuals: projectFacts(command.actuals, resolve),
    progress: projectFacts(command.progress, resolve),
    measures: projectFacts(command.measures, resolve),
    assignments: projectFacts(command.assignments, resolve),
    removedEstimates: projectFacts(command.removedEstimates, resolve),
    removedActuals: projectFacts(command.removedActuals, resolve),
    removedProgress: projectFacts(command.removedProgress, resolve),
    removedMeasures: projectFacts(command.removedMeasures, resolve),
    ...(command.attempts === undefined
      ? {}
      : { attempts: projectFacts(command.attempts, resolve) }),
    ...(command.issuedAttemptNumbers === undefined
      ? {}
      : { issuedAttemptNumbers: projectFacts(command.issuedAttemptNumbers, resolve) }),
    ...(command.measureEstimates === undefined
      ? {}
      : { measureEstimates: projectFacts(command.measureEstimates, resolve) }),
    ...(command.removedAttempts === undefined
      ? {}
      : { removedAttempts: projectFacts(command.removedAttempts, resolve) }),
    ...(command.removedMeasureEstimates === undefined
      ? {}
      : { removedMeasureEstimates: projectFacts(command.removedMeasureEstimates, resolve) }),
    ...(command.stepNodeMapping === undefined
      ? {}
      : { stepNodeMapping: projectMappings(command, resolve) }),
    ...(command.deletionState === undefined
      ? {}
      : { deletionState: projectDeletion(command.deletionState, resolve) }),
  };
}

export function projectDelete(command: DeleteSubtree, resolve: ResolveStep): DeleteSubtree {
  return {
    ...command,
    setEstimates: projectFacts(command.setEstimates, resolve),
    setActuals: projectFacts(command.setActuals, resolve),
    setProgress: projectFacts(command.setProgress, resolve),
    setMeasures: projectFacts(command.setMeasures, resolve),
    ...(command.setAttempts === undefined
      ? {}
      : { setAttempts: projectFacts(command.setAttempts, resolve) }),
    ...(command.setMeasureEstimates === undefined
      ? {}
      : { setMeasureEstimates: projectFacts(command.setMeasureEstimates, resolve) }),
    ...(command.deletionState === undefined
      ? {}
      : { deletionState: projectDeletion(command.deletionState, resolve) }),
  };
}
