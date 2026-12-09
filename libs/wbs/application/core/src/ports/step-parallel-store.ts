import type { StoredStepParallel } from '@wbs/domain';

import type { WriteStamp } from './write-stamp';
export type { StoredStepParallel } from '@wbs/domain';

/**
 * Sparse authored facts. Set replaces one pair even when equal to the row default;
 * remove restores absence. Reads refuse corrupt references, values and duplicates.
 * Writes participate in the source unit of work; missing references throw.
 * This internal foundation has no public writer or scheduling consumer yet.
 */
export interface StepParallelStore {
  listByWorkPackage(workPackageId: string): Promise<StoredStepParallel[]>;
  listByWorkItems(workPackageId: string, ids: readonly string[]): Promise<StoredStepParallel[]>;
  /** Captures the supplied pair and maximum once and persists those validated values. */
  set(parallel: StoredStepParallel, stamp: WriteStamp): Promise<void>;
  remove(workItemId: string, stepId: string, stamp: WriteStamp): Promise<void>;
}
