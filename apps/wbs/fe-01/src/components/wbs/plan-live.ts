import type { SettableStatus } from '@wbs/domain/progress';
import type { IsoDate } from '@wbs/domain/workday';
import type * as React from 'react';

import type { RunPlanWrite } from '@/lib/local-write';
import type { TypeChoice } from '@/lib/wbs-api';
import type { DependencyLookup } from '@/modules/dependency-lookup/contract';
import type { PlanCommands } from '@/modules/plan-commands/contract';

import { type CellCards } from './cell-card-store';
import { type DepLights } from './dep-light-store';
import type { PickerEntry } from './dep-picker';
import type { DependencySelection } from './dependency-selection';
import type {
  DependencyDraftCapture,
  DependencyTokenObservation,
} from './dependency-token-bindings';
import { type DropHint } from './drag-drop';
import { type CellElement } from './editable-grid';
import type { FocusIntent } from './live-editing';
import { type CommitOutcome } from './live-editing';
import type { StatusRow } from './status-offers';
import type { Toast } from './toasts';
import { type TreeRow } from './wbs-rows';

/**
 * Current event capabilities and external stores. WbsTable replaces current on
 * every render so stable column components invoke the latest action without
 * closing over it. Display values belong to `PlanRowReadings`; adding one here
 * would bypass the cell memo's explicit input contract.
 */
export interface PlanLiveValues {
  workPackageId: string;
  dependencyLookup: DependencyLookup;
  pushToast: (toast: Toast) => void;
  focusIntent: React.RefObject<FocusIntent>;
  gridElement: React.RefObject<HTMLElement | null>;
  commands: PlanCommands;
  run: RunPlanWrite;
  duplicateRow: (id: string) => Promise<CommitOutcome>;
  addChild: (parent: TreeRow) => Promise<CommitOutcome>;
  /** Opens the Move under… picker over a row — the keyboard's and the phone's reparent. */
  openMoveUnder: (rowId: string) => void;
  /** Opens the row's Measures panel (`wbs-measure-budgets` task 4.3). */
  openMeasures: (rowId: string) => void;
  /** Opens a leaf's Resources panel (`wbs-resources` 1.5). */
  openDemands: (rowId: string) => void;
  /** Claims the row for a person, from the row menu (`wbs-claim-display` 11.2). */
  claimRow: (rowId: string, personId: string) => void;
  /** Releases every claim the person holds on the row. */
  releaseRow: (rowId: string, personId: string, delegated: number) => void;
  deleteRow: (row: TreeRow) => Promise<CommitOutcome>;
  commitNameCell: (rowId: string, typed: string, baseline: string) => Promise<CommitOutcome>;
  onKeyDown: (event: React.KeyboardEvent, row: TreeRow) => void;
  onTabKey: (event: React.KeyboardEvent, rowId: string, columnId: string) => void;
  onArrowKey: (event: React.KeyboardEvent<CellElement>, rowId: string, columnId: string) => void;
  onAltMove: (event: React.KeyboardEvent, row: TreeRow, columnId: string) => void;
  onCommandKey: (event: React.KeyboardEvent, row: TreeRow, columnId: string) => void;
  setDragging: React.Dispatch<React.SetStateAction<string | null>>;
  setDropHint: React.Dispatch<React.SetStateAction<DropHint | null>>;
  dependOn: (
    successorId: string,
    typed: string,
    observations: readonly DependencyTokenObservation[],
    draftCapture: DependencyDraftCapture,
  ) => void;
  setDepPicker: React.Dispatch<
    React.SetStateAction<{
      rowId: string;
      typed: string;
      highlightId: string | null;
      stepId?: string;
    } | null>
  >;
  openStepDependency: (rowId: string, stepId: string) => void;
  depLights: DepLights;
  setOpenMenuRowId: React.Dispatch<React.SetStateAction<string | null>>;
  depEntriesFor: (
    forRow: { id: string; dependsOn: readonly string[] },
    typed: string,
  ) => PickerEntry[];
  pickDependency: (
    successorId: string,
    selection: DependencySelection,
    draftCapture: DependencyDraftCapture,
  ) => Promise<CommitOutcome>;
  moveDepHighlight: (rowId: string, delta: 1 | -1, entryIds: readonly string[]) => void;
  commitEstimate: (
    row: TreeRow,
    stepId: string,
    point: 'optimistic' | 'realistic' | 'pessimistic',
    typed: string,
  ) => Promise<CommitOutcome>;
  commitCombinedEstimate: (
    row: TreeRow,
    stepId: string,
    typed: string,
    baseline: string,
  ) => Promise<CommitOutcome>;
  enterFoldedCell: (box: CellElement) => void;
  readFoldedCell: (rowId: string, stepId: string, box: CellElement) => void;
  closeMention: () => void;
  leaveFoldedCell: () => void;
  /**
   * Which cell's hover card is on screen, and the two writers that decide.
   *
   * A store rather than three values on this contract since R10: a card is a
   * pointer reading, and a pointer reading held in {@link WbsTable}'s state
   * re-rendered every cell in the table on every boundary the pointer crossed.
   * A cell that draws a card subscribes with {@link useCardOpenOn}; nothing
   * reads the open key off this object during a render.
   */
  cellCards: CellCards;
  setNotBefore: (id: string, day: string | null, reason?: string | null) => void;
  setNotBeforeReason: (id: string, typed: string) => void;
  setDeadline: (id: string, day: string | null) => void;
  /**
   * Sets or clears one fact date — the day the work began or finished — as an
   * ordinary field edit. `null` takes the record off.
   */
  setFactStart: (id: string, day: string | null) => void;
  setFactEnd: (id: string, day: string | null) => void;
  /**
   * Sets the row's status as one act, on the day given. `done` and
   * `in_progress` reach this only through the completion prompt, which is where
   * the days come from; every other status sends the reader's day, which be-01
   * reads only for those two.
   */
  /**
   * Starts the next attempt at one leaf's step node, now (`step-node-attempts`
   * D7). One journalled act: the plan's Undo removes it again.
   */
  startAttempt: (rowId: string, stepId: string) => void;
  /** Opens the dialog that ends the node's running attempt with an outcome and a reference. */
  openEndAttempt: (rowId: string, stepId: string) => void;
  /** Removes one attempt by its number; the plan's Undo puts it back verbatim. */
  removeAttempt: (rowId: string, stepId: string, attemptNumber: number) => void;
  setStatus: (
    id: string,
    status: SettableStatus,
    on: IsoDate,
    factStart?: IsoDate,
  ) => Promise<CommitOutcome>;
  /**
   * What choosing a status on a row does: `Done` and `In progress` open the
   * completion prompt, which asks for their days before anything is written;
   * every other status is sent at once.
   */
  chooseStatus: (rowId: string, status: SettableStatus) => void;
  /** The statuses a row's menu and Status cell offer ({@link statusOffersOf}). */
  statusOffers: (row: StatusRow) => SettableStatus[];
  setPriority: (id: string, typed: string) => Promise<CommitOutcome>;
  setParallelism: (id: string, typed: string) => Promise<CommitOutcome>;
  openNotBefore: (rowId: string) => void;
  closeNotBefore: (rowId: string) => void;
  openDeadline: (rowId: string) => void;
  closeDeadline: (rowId: string) => void;
  openFactStart: (rowId: string) => void;
  closeFactStart: (rowId: string) => void;
  openFactEnd: (rowId: string) => void;
  closeFactEnd: (rowId: string) => void;
  setRefsEditing: React.Dispatch<React.SetStateAction<string | null>>;
  setTeamOf: (id: string, teamIds: readonly string[]) => Promise<CommitOutcome>;
  setTagsOf: (id: string, tagIds: readonly string[]) => Promise<CommitOutcome>;
  setServicesOf: (id: string, serviceIds: readonly string[]) => Promise<CommitOutcome>;
  setTypesOf: (id: string, typeIds: readonly string[]) => Promise<CommitOutcome>;
  previewTypeChange: (id: string, choice: TypeChoice) => Promise<string | null>;
  createTeamFor: (id: string, name: string, current: readonly string[]) => Promise<CommitOutcome>;
  createServiceFor: (
    id: string,
    name: string,
    current: readonly string[],
  ) => Promise<CommitOutcome>;
  createTagFor: (id: string, name: string, current: readonly string[]) => Promise<CommitOutcome>;
  createTypeFor: (id: string, name: string) => Promise<CommitOutcome>;
  assignTo: (id: string, stepId: string, personId: string | null) => void;
  createPersonFor: (row: TreeRow, stepId: string, name: string) => void;
  toggleStep: (stepId: string) => void;
}
export type PlanLive = React.RefObject<PlanLiveValues>;
