import type { FirstChildWrite, FirstChildWriteOutcome } from '../step-catalogue/first-child';
import type { FirstChildDecision } from '../step-catalogue/first-child-decision';
import type { MoveWrite, MoveWriteOutcome } from '../step-catalogue/move';
import type { ActualKey, StoredActual } from './actual-store';
import type { Demand } from './demand-store';
import type { StoredDependency } from './dependency-store';
import type { Assignment } from './directory-store';
import type { StoredEstimate } from './estimate-store';
import type { MeasureKey, StoredMeasure } from './measure-store';
import type { ProgressKey, StoredProgress } from './progress-store';
import type { SubtreeWriteOutcome } from './subtree-values';
import type { Reparented, Repositioned, WorkItem } from './work-item-store';
import type { WriteStamp } from './write-stamp';

export type { SubtreeWriteOutcome } from './subtree-values';

/**
 * A duplicated subtree, ready to be written: every copied row and everything
 * that hangs off it, already carrying its new ids.
 *
 * It arrives as one value because it is written as one act — see
 * {@link SubtreeStore.insertSubtree}. The caller has already decided every id,
 * so nothing here is generated on the way in.
 */
export interface SubtreeCopy {
  /**
   * The copies, **parents before children**. `work_item.parent_id` references
   * `work_item.id`, so any other order is refused by the database rather than
   * silently reordered.
   */
  rows: readonly (WorkItem & {
    teamIds?: readonly string[];
    /**
     * The row's types, copied exactly (WBS 010.4.10): a type conflict is carried
     * unchanged, never resolved, because a copy is not an authored type write.
     * Absent writes no types.
     */
    typeIds?: readonly string[];
  })[];
  /** Existing siblings of the copied root whose positions the placement moved. */
  respaced: readonly Repositioned[];
  /**
   * Rows already in the tree that this write moves back **under** one of
   * `rows`, with the position each had before.
   *
   * Empty for a duplication, which invents every row it writes. It is what
   * makes restoring a promoted deletion one act: the deleted parent comes back
   * and the children that were promoted out of it go back beneath it, and a
   * reader can never land between the two and see the same work twice.
   *
   * Applied after `rows`, because `parent_id` references a row that must
   * already be there.
   */
  reparented: readonly Reparented[];
  estimates: readonly StoredEstimate[];
  /**
   * The days already recorded against the rows being written.
   *
   * **Empty for a duplication, and that is a decision rather than an
   * omission.** A duplicate is work that has not been done yet: copying the
   * original's actuals would tell the plan that a fortnight nobody has worked
   * was already spent, and the copy's variance would read as finished work the
   * moment it appeared. Estimates copy because an estimate is a description of
   * work; actuals do not because an actual is a record of a week.
   *
   * Non-empty for a **restore**, which is the other caller: an undo of a delete
   * has to put back what the delete took, and the actuals went with the rows.
   */
  actuals: readonly StoredActual[];
  /**
   * Where the work on the rows being written had got to, put back with them.
   *
   * **Empty for a duplication, for {@link SubtreeCopy.actuals}' reason and one
   * of its own.** A duplicate is work that has not been done, so copying a
   * `done` would hand the plan a branch that reports itself finished the moment
   * it appears — the same lie the copied actual would tell, in a stronger
   * tense. Estimates copy because an estimate describes work; neither of these
   * does, because both are records of what happened to it.
   *
   * Non-empty for a **restore**: an undo of a delete has to put back what the
   * delete took, and the statements went with the rows.
   */
  progress: readonly StoredProgress[];
  /**
   * The tokens and hours on the rows being written, in every metric that may be
   * on them.
   *
   * **The one field here a duplication fills selectively, and the first place
   * the single discriminated table costs something.** Every other collection on
   * this interface is copied whole or not at all, because each names one kind of
   * thing; this one names three, and the copy rule's line is drawn through the
   * middle of it. `token_estimate` is a description of work and copies for
   * {@link SubtreeCopy.estimates}' reason exactly — a duplicate that carried the
   * days plan and not the token plan would be half-planned in a way the reader
   * can see. `token_actual` and `hours_actual` are records of what a particular
   * piece of work cost, and do not copy for {@link SubtreeCopy.actuals}' reason
   * exactly. See `openspec/changes/token-tracking/design.md` D1 and D8.
   *
   * Non-empty in every metric for a **restore**: an undo of a delete has to put
   * back what the delete took, and the measures went with the rows.
   */
  measures: readonly StoredMeasure[];
  assignments: readonly Assignment[];
  /**
   * The units of each resource the rows being written state they need
   * (`wbs-resources` R1), each on a row of `rows`.
   *
   * **Copied whole by a duplication**, for {@link SubtreeCopy.estimates}'
   * reason: a demand describes the work, so a copy that dropped it would be
   * planned as if it needed nothing. **Put back whole by a restore**: the
   * demands went with the rows through the cascade, and an undo of a delete
   * that returned the rows without them would level the branch as free.
   *
   * Every resource named here is one the directory holds; the caller checks
   * that before writing, so a missing one throws.
   */
  demands: readonly Demand[];
  /** Only the edges with both ends inside the subtree, remapped to the copies. */
  dependencies: readonly StoredDependency[];
  /**
   * Estimates to take off a work item **outside** `rows`, in the same write.
   *
   * Empty for a duplication. It exists for the mirror of the rule in
   * `WorkItemService.remove`: deleting a parent's last child hands that child's
   * figures up to the parent, so putting the child back has to take them off
   * again, or the same days are counted twice — once on the restored leaf and
   * once on the parent that is no longer a leaf.
   */
  removedEstimates: readonly EstimateKey[];
  /** Actuals to take off a work item **outside** `rows`, for {@link SubtreeCopy.removedEstimates}' reason. */
  removedActuals: readonly ActualKey[];
  /** Statements to take off a work item **outside** `rows`, for {@link SubtreeCopy.removedEstimates}' reason. */
  removedProgress: readonly ProgressKey[];
  /**
   * Figures to take off a work item **outside** `rows`, for
   * {@link SubtreeCopy.removedEstimates}' reason, one key per metric.
   *
   * Keyed by the triple rather than the pair, because the row's identity is the
   * triple: the parent may hold a figure in a metric this restore is not
   * putting back, and taking the pair away wholesale would delete it.
   */
  removedMeasures: readonly MeasureKey[];
}

/** One estimate row's whole identity: the pair its primary key is. */
export interface EstimateKey {
  workItemId: string;
  stepId: string;
}

export interface SubtreeStore {
  /**
   * Checks the complete current first-child usage before prospective graph slicing,
   * without mutating rows or facts. Retains inputs before admission and uses the
   * same Source/ordinary/repair lifetime as the actual writer. A ready decision is
   * detached evidence, never authority: writeFirstChild must recapture it.
   */
  inspectFirstChild(write: FirstChildWrite, stamp: WriteStamp): Promise<FirstChildDecision>;
  /**
   * The current writer for moving an existing subtree. Atomically refuses lost
   * protected step nodes before changing placement, sibling positions or a newly
   * nonleaf destination's statements and demands.
   */
  writeMove(write: MoveWrite, stamp: WriteStamp): Promise<MoveWriteOutcome>;
  /**
   * Moves current protected work and allocator reservations in one method-local
   * atomic first-child transition. Both directions validate the candidate's own
   * direct type and full relationship evidence before publishing. A modeled
   * refusal rolls back locally even when its caller later commits unrelated work.
   * Claims retain their identities, current leases, revocation and occupancy.
   * Unknown cleanup rejects with retained causes through the existing writer owner.
   */
  writeFirstChild(write: FirstChildWrite, stamp: WriteStamp): Promise<FirstChildWriteOutcome>;
  /**
   * Writes a whole {@link SubtreeCopy} in one transaction, across all four
   * tables it touches.
   *
   * Wider than any other store here on purpose. A copy applied in pieces can
   * fail between them and leave rows that look like real work with no
   * estimates and nobody assigned — a plan that is quietly wrong rather than
   * visibly incomplete, and nothing in the tree says which rows they are.
   *
   * Expected estimate or point applicability refusals return their payload kind/pair/reason
   * after the entire candidate is rolled back, including inside a borrowed loan.
   * Unexpected failures throw. A confirmed rollback leaves no method-local
   * writes, as the deliberately broken foreign-key owner in `work-item.test.ts`
   * requires. Unknown rollback/release failure instead retains its causes and
   * fences the writer; rejection alone does not certify restored persistence.
   */
  insertSubtree(copy: SubtreeCopy, stamp: WriteStamp): Promise<SubtreeWriteOutcome>;
}
