import type {
  ActualStore,
  DemandStore,
  DependencyStore,
  DirectoryStore,
  EstimateStore,
  MeasureStore,
  StepProgressStore,
  SubtreeStore,
  SubtreeWriteOutcome,
  WorkItem,
  WorkItemStore,
} from '@wbs/core';

/**
 * A SubtreeStore that writes a copy through the eight in-memory stores it is
 * given, in the order the real foreign keys force.
 *
 * **It is not atomic, and cannot be.** Maps have no transaction to roll back,
 * so a fixture claiming atomicity here would be a check that cannot fail —
 * exactly what R5 forbids. The claim is proved where it is real, against
 * SQLite, in `repository/work-item.test.ts`: the last write is given a broken
 * foreign key and nothing lands.
 *
 * What it does keep is the ordering, because that part *is* observable: the
 * copy fixture throws on a reparented row it cannot find, and every store
 * here would accept the writes in any order the real database refuses.
 */
export function inMemorySubtrees(
  stores: {
    workItems: WorkItemStore;
    estimates: EstimateStore;
    actuals: ActualStore;
    progress: StepProgressStore;
    measures: MeasureStore;
    dependencies: DependencyStore;
    directory: DirectoryStore;
    demands: DemandStore;
  },
  workItemRows: Map<string, WorkItem>,
  afterFinalSatellite: (satelliteKeys: readonly string[]) => void = () => undefined,
): Pick<SubtreeStore, 'insertSubtree'> {
  return {
    async insertSubtree(copy, stamp): Promise<SubtreeWriteOutcome> {
      const satelliteKeys: string[] = [];
      // The respacing rides with the first row, which is how `WorkItemStore.insert`
      // takes it — one call applies both, as the one transaction does.
      for (const [index, row] of copy.rows.entries()) {
        await stores.workItems.insert(row, index === 0 ? copy.respaced : [], stamp);
        if (row.teamIds !== undefined) {
          const written = await stores.workItems.patch(row.id, { teamIds: row.teamIds }, stamp);
          // Proof: `rolls back a copied row when its explicit team set is refused`
          // failed here without this guard: Expected promise that rejects;
          // Received promise that resolved: Promise { <resolved> }.
          if (!written.ok)
            throw new Error(`cannot restore team set for ${row.id}: ${written.reason}`);
        }
        if (row.typeIds !== undefined && row.typeIds.length > 0) {
          // The store's own patch, not the authored service path: a copy carries
          // a type conflict unchanged, less a type the directory no longer holds
          // (the SQLite store's rule, argued there).
          const held = new Set((await stores.directory.listWorkItemTypes()).map((each) => each.id));
          const typeIds = row.typeIds.filter((typeId) => held.has(typeId));
          const typed = await stores.workItems.patch(row.id, { typeIds }, stamp);
          if (!typed.ok) throw new Error(`cannot restore type set for ${row.id}: ${typed.reason}`);
        }
      }
      // Reattach children after the restored rows exist and before restoring their facts.
      for (const { id, parentId, position } of copy.reparented) {
        const row = workItemRows.get(id);
        // Proof: omitting the absent-child check resolved the fixture-local
        // missing-child restore. Omitting the write left the child at its original placement.
        if (row === undefined) throw new Error(`cannot move unknown ${id}`);
        workItemRows.set(id, { ...row, parentId, position });
      }
      for (const estimate of copy.estimates) {
        const written = await stores.estimates.set(estimate, stamp);
        if (written !== 'written')
          throw new Error('non-atomic subtree fixture cannot restore estimate: ' + written);
        satelliteKeys.push(`${estimate.workItemId}:${estimate.stepId}`);
      }
      for (const recorded of copy.actuals) {
        const written = await stores.actuals.set(recorded, stamp);
        if (written !== 'written')
          throw new Error('non-atomic subtree fixture cannot restore actuals: ' + written);
      }
      for (const said of copy.progress) {
        const written = await stores.progress.set(said, stamp);
        if (written !== 'written')
          throw new Error('non-atomic subtree fixture cannot restore progress: ' + written);
      }
      for (const measured of copy.measures) {
        const written = await stores.measures.set(measured, stamp);
        if (written !== 'written')
          throw new Error('non-atomic subtree fixture cannot restore measures: ' + written);
      }
      for (const assigned of copy.assignments) {
        await stores.directory.assign(
          assigned.workItemId,
          assigned.stepId,
          assigned.personId,
          stamp,
        );
      }
      // Proof: with this loop skipped, `undo of a delete puts the demands back
      // exactly` and `duplicate copies the demands with the subtree`
      // (resource-occupancy.db.test.ts) failed on memory only; watched 2026-10-20.
      for (const demand of copy.demands) {
        const written = await stores.demands.set(
          demand.workItemId,
          demand.resourceId,
          demand.units,
          stamp,
        );
        // The caller checked every resource; SQLite's foreign key throws here too.
        if (written !== 'written')
          throw new Error(`cannot write the demand of ${demand.workItemId}: ${written}`);
      }
      for (const edge of copy.dependencies) await stores.dependencies.add(edge, stamp);
      for (const taken of copy.removedEstimates) {
        await stores.estimates.remove(taken.workItemId, taken.stepId, stamp);
      }
      for (const taken of copy.removedActuals) {
        await stores.actuals.remove(taken.workItemId, taken.stepId, stamp);
      }
      for (const taken of copy.removedProgress) {
        await stores.progress.remove(taken.workItemId, taken.stepId, stamp);
      }
      for (const taken of copy.removedMeasures) {
        await stores.measures.remove(taken.workItemId, taken.stepId, taken.metric, stamp);
      }
      afterFinalSatellite(satelliteKeys);
      return 'written';
    },
  };
}
