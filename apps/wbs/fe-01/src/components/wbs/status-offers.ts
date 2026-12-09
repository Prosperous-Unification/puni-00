import {
  type Hold,
  type Readiness,
  SETTABLE_STATUSES,
  type SettableStatus,
  type StepState,
  type WorkItemStatus,
} from '@wbs/domain/progress';

export const STATUS_MENU_ORDER = SETTABLE_STATUSES;

/** What {@link statusOffersOf} reads of a row: its status, its statements, and its children. */
export interface StatusRow {
  status: WorkItemStatus;
  readiness: Readiness | null;
  hold: Hold | null;
  progress: Record<string, StepState>;
  subRows: readonly StatusRow[];
}

function leavesOf(row: StatusRow): StatusRow[] {
  return row.subRows.length === 0 ? [row] : row.subRows.flatMap(leavesOf);
}

const hasSpoken = (row: StatusRow): boolean => Object.keys(row.progress).length > 0;

/**
 * Offers applicable writes in domain menu order. A parent action applies to its leaves.
 *
 * Proof: the filter on the row's own status removed made `offers no hold on
 * done work, and In progress to reopen it` fail with `done` offered on a done
 * row; the hold comparison replaced by `true` made `offers a parent a hold
 * while any unfinished leaf beneath does not already hold it` fail on
 * `expected [ 'on_hold', … ] to not include 'on_hold'`; watched 2026-09-29.
 */
export function statusOffersOf(row: StatusRow, hasSteps: boolean): SettableStatus[] {
  const leaves = leavesOf(row);
  const isParent = row.subRows.length > 0;
  const offered = (status: SettableStatus): boolean => {
    switch (status) {
      case 'draft':
      case 'ready':
        return (
          !leaves.some(hasSpoken) &&
          leaves.some((each) => each.readiness !== status || each.hold !== null)
        );
      case 'in_progress':
        return (
          hasSteps &&
          (!isParent || row.status === 'done' || leaves.some((each) => !hasSpoken(each)))
        );
      case 'on_hold':
      case 'blocked':
        return (
          row.status !== 'done' &&
          leaves.some((each) =>
            each.status === 'done' ? each.hold !== null : each.hold !== status,
          )
        );
      case 'done':
        return hasSteps;
      case 'unknown':
        return leaves.some(
          (each) => hasSpoken(each) || each.readiness !== null || each.hold !== null,
        );
    }
  };
  return STATUS_MENU_ORDER.filter((status) => status !== row.status && offered(status));
}
