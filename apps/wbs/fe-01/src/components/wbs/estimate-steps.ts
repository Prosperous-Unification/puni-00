import type { StepView } from '@/lib/wbs-api';

import type { TreeRow } from './wbs-rows';

/**
 * Reads a leaf's own estimate Steps from the same tree as the shared columns.
 * @throws when current resolution is absent, duplicates a Step or names a Step outside the package.
 */
export function readEstimateSteps(
  row: TreeRow,
  columns: readonly StepView[],
  stepsById: ReadonlyMap<string, { step: StepView; column: number }>,
  isPerLeaf: boolean,
): { steps: readonly StepView[]; ids: ReadonlySet<string> | null; notice: string | null } {
  if (row.rolledUp) return { steps: columns, ids: null, notice: null };
  if (row.steps === undefined) {
    // Proof: allowing the uniform fallback made the missing-steps View case fail on the wrong boundary diagnostic.
    if (isPerLeaf) throw new Error(`Missing estimate steps for leaf ${row.id}`);
    return { steps: columns, ids: null, notice: null };
  }
  const ids = new Set(row.steps.map(({ stepId }) => stepId));
  // Proof: removing the uniqueness check let the duplicate-step View case render the plan.
  if (ids.size !== row.steps.length) throw new Error(`Duplicate estimate steps for leaf ${row.id}`);
  if (row.steps.length === 0) {
    return {
      steps: [],
      ids,
      notice: row.typeIds.length > 1 ? 'Conflicting work item types' : 'No applicable steps',
    };
  }
  const ordered = row.steps.map(({ stepId }) => {
    const estimate = stepsById.get(stepId);
    // Proof: skipping the unknown Step let the unknown-step View case render the plan.
    if (estimate === undefined) throw new Error(`Missing estimate column for step ${stepId}`);
    return estimate;
  });
  const steps = ordered.map(({ step }) => step);
  const differs = ordered.some(({ column }, index) => {
    const next = ordered.at(index + 1);
    return next !== undefined && column > next.column;
  });
  return {
    steps,
    ids,
    notice: differs ? `Step order: ${steps.map(({ name }) => name).join(' → ')}` : null,
  };
}
