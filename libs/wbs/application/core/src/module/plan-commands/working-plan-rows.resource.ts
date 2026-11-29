import type { LabelledWorkItem, WorkItemStore } from '../../ports/work-item-store';

interface RetainedWorkItemReads {
  all(): ReturnType<WorkItemStore['listByWorkPackage']>;
  byIds(ids: readonly string[]): ReturnType<WorkItemStore['listByIds']>;
  placements(ids: readonly string[]): ReturnType<WorkItemStore['listPlacements']>;
}

/**
 * Builds the work-item part of a batch-owned working plan.
 *
 * Successful row mutations refresh every directly or structurally affected
 * identity before resolving. Refused patches leave the retained rows exactly
 * as they were before the store call.
 *
 * Existing-work moves use the working plan's subtree facade.
 * Proof: restoring the raw row wrapper failed the retained-plan work-item
 * port absence case on both actual Sources.
 */
export function createWorkingPlanRows(
  source: () => WorkItemStore,
  reads: RetainedWorkItemReads,
  assertOpen: () => void,
  refreshRows: (ids: readonly string[], insertedIds?: readonly string[]) => Promise<void>,
): WorkItemStore {
  const guarded =
    <Arguments extends readonly unknown[], Value>(
      operation: (...parameters: Arguments) => Promise<Value>,
    ): ((...parameters: Arguments) => Promise<Value>) =>
    (...parameters) => {
      assertOpen();
      return operation(...parameters);
    };

  return {
    resolveStepOrders: guarded((workPackageId, projection) =>
      source().resolveStepOrders(workPackageId, projection),
    ),
    listTreeByWorkPackage: guarded((workPackageId) =>
      source().listTreeByWorkPackage(workPackageId),
    ),
    listByWorkPackage: async () => reads.all(),
    listUpdateInstants: guarded((workPackageId) => source().listUpdateInstants(workPackageId)),
    listByIds: async (_work_packageId, ids) => reads.byIds(ids),
    listPlacements: async (_work_packageId, ids) => reads.placements(ids),
    findById: guarded((id) => source().findById(id)),
    insert: guarded(async (workItem, respaced, stamp) => {
      await source().insert(workItem, respaced, stamp);
      await refreshRows(
        [
          workItem.id,
          ...(workItem.parentId === null ? [] : [workItem.parentId]),
          ...respaced.map(({ id }) => id),
        ],
        [workItem.id],
      );
    }),
    patch: guarded(async (id, patch, stamp) => {
      const written = await source().patch(id, patch, stamp);
      if (written.ok) await refreshRows([id]);
      return written;
    }),
    setPositions: guarded(async (placements, moved, stamp) => {
      await source().setPositions(placements, moved, stamp);
      // Proof: removing this refresh made the runner regression freeze B="020",
      // A="010" after setPositions had stored B@10, A@20.
      await refreshRows(placements.map(({ id }) => id));
    }),
    setFrozenNumbers: guarded(async (updates, stamp) => {
      await source().setFrozenNumbers(updates, stamp);
      await refreshRows(updates.map(({ id }) => id));
    }),
    remove: guarded(async (ids, promoted, stamp) => {
      const before = await reads.byIds([...ids, ...promoted.map(({ id }) => id)]);
      await source().remove(ids, promoted, stamp);
      await refreshRows([
        ...ids,
        ...promoted.map(({ id }) => id),
        ...before.flatMap(({ parentId }) => (parentId === null ? [] : [parentId])),
        ...promoted.flatMap(({ parentId }) => (parentId === null ? [] : [parentId])),
      ]);
    }),
  };
}

/**
 * Detaches a retained row deeply enough that a borrowed before-image cannot
 * rewrite the cache or an inverse already collected from another answer.
 */
export function cloneWorkItem(workItem: LabelledWorkItem): LabelledWorkItem {
  return {
    ...workItem,
    teamIds: [...workItem.teamIds],
    tagIds: [...workItem.tagIds],
    serviceIds: [...workItem.serviceIds],
    typeIds: [...workItem.typeIds],
    externalRefs: workItem.externalRefs.map((reference) => ({ ...reference })),
  };
}
