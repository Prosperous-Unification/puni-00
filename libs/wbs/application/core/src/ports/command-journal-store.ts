import type { StepIdentityAlias } from '@wbs/domain';

import type { UndoStack, UndoState } from './command-journal-values';
import type { PlanEvent } from './plan-event-store';
export type { UndoStack, UndoState } from './command-journal-values';

/**
 * One command an account ran on one work package, and what it takes to reverse it.
 *
 * The three JSON fields arrive parsed. `readCommand` checks discriminators
 * recursively and validates conditional blockage fields; legacy command fields
 * remain trusted writes from this process.
 */
export interface JournalEntry {
  id: string;
  workPackageId: string;
  userId: string;
  /** The acting person whose stack holds this entry; see {@link UndoStack}. */
  personId: string | null;
  /**
   * This entry's place among every entry of its work package and account; higher is
   * newer. Shared by the account's stacks, so one stack's numbers have gaps.
   */
  seq: number;
  kind: string;
  /** `{label, forward}` — what to say about it, and what a redo re-applies. */
  payload: unknown;
  /** The compensating command an undo applies, carrying its before-state. */
  inverse: unknown;
  /** `{workItemId: revision}` at the revisions the command left them at. */
  preconditions: unknown;
  /** True once undone: the entry has left the undo stack and joined the redo one. */
  undone: boolean;
  createdAt: number;
}

/** A journal entry on its way in, before the store decides where it sits in the stack. */
export interface NewJournalEntry {
  id: string;
  workPackageId: string;
  userId: string;
  personId: string | null;
  kind: string;
  payload: unknown;
  inverse: unknown;
  preconditions: unknown;
  createdAt: number;
}

/**
 * The last {@link JOURNAL_DEPTH} commands on each {@link UndoStack}.
 *
 * Deep enough to walk back through a working session, shallow enough that the
 * table does not grow without bound on a plan somebody edits every day. A
 * number rather than a setting: nothing about an environment changes the right
 * answer.
 */
export const JOURNAL_DEPTH = 50;

export interface CommandJournalStore {
  /**
   * Appends a command to the entry's {@link UndoStack} and the same command to
   * the work package's history, **clearing that stack's redo branch** and pruning
   * that stack past {@link JOURNAL_DEPTH}, in one transaction.
   *
   * The redo branch goes because it describes a future that no longer exists:
   * having undone a rename and then typed something else, re-applying the
   * rename would put back a value computed from a plan that has moved on. Only
   * this stack's branch goes: an agent's edit leaves its human's redo, and the
   * prune counts this stack's entries alone, so a busy agent never evicts its
   * human's history.
   *
   * **`event` is a second argument rather than a second call**, and that is the
   * one thing this signature exists to guarantee. Two calls are two
   * transactions, and the second can fail: a plan would then gain an undo entry
   * for a change absent from its history, which is a history that is quietly
   * short rather than visibly incomplete. `record` is already called after the
   * mutation and after the broadcast — see `WorkItemService.record` for why —
   * so widening that window with a second statement of its own is the failure
   * this refuses to be able to have.
   */
  append(entry: NewJournalEntry, event: PlanEvent): Promise<void>;
  /**
   * Appends `event` to the work package's history and nothing to any account's
   * stack: no redo branch is cleared and nothing is pruned. For an act no
   * account pressed — the coordinator releasing a claim whose lease ran out
   * (`wbs-claim-leases` L10) — so nobody's undo reaches it.
   */
  appendEvent(event: PlanEvent): Promise<void>;
  /**
   * The whole of one {@link UndoStack}, **oldest first**.
   *
   * All of it rather than just the end being asked for, because applying one
   * entry re-stamps its neighbours: an undo is a write, and the entries below
   * it hold revisions that this stack's own undo has just walked past. It is
   * bounded by {@link JOURNAL_DEPTH}, so this is fifty rows at worst.
   */
  entriesFor(stack: UndoStack): Promise<JournalEntry[]>;
  /** Organization-local migration evidence, read inside the admitted replay transaction. */
  readReplayStepAliases(workPackageId: string): Promise<readonly StepIdentityAlias[]>;
  /**
   * Moves one entry between the two halves of the stack, and records the
   * revisions the direction just applied left behind.
   *
   * The two go together because they describe one act. An entry that changed
   * sides while keeping the preconditions of the direction it came from would
   * be checked against revisions the tree has deliberately moved past — every
   * redo would read as stale, and the redo half of the stack would be
   * decorative.
   *
   * @throws when `id` is not an entry of `stack`: the caller read it from that
   * stack, so a miss is another actor's entry or a lost one, never a no-op.
   */
  flip(stack: UndoStack, id: string, undone: boolean, preconditions: unknown): Promise<void>;
  /**
   * Rewrites one entry's preconditions where it stands, without moving it
   * between the halves of the stack.
   *
   * For the neighbours of an entry that was just applied — see
   * `Preconditions` in `service/compensating.ts` for when a neighbour may be
   * re-stamped and when it must be left to refuse.
   */
  restamp(id: string, preconditions: unknown): Promise<void>;
  /**
   * Throws an entry away for good.
   *
   * What happens to an entry whose preconditions no longer hold: it can never
   * apply again — the state it described is gone — and leaving it at the top
   * would jam the stack, refusing every later press of the key for a change
   * nobody can reach any more.
   */
  discard(id: string): Promise<void>;
  /** Whether either half of the stack has anything in it. */
  stateOf(stack: UndoStack): Promise<UndoState>;
}
