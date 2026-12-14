import type {
  AcceptedStepWorkflowEvidence,
  RuntimeAuthority,
  RuntimeClaim,
  RuntimeScope,
  StepWorkflowBinding,
} from '@wbs/contracts';

import type {
  RuntimeLedger,
  StepWorkflowAttempt,
  StepWorkflowNode,
  StepWorkflowScope,
  StoredRuntimeAcceptance,
  StoredRuntimeAcceptance2,
} from './runtime-command-values';

export type {
  RuntimeLedger,
  StepWorkflowAttempt,
  StepWorkflowNode,
  StepWorkflowScope,
  StoredRuntimeAcceptance,
  StoredRuntimeAcceptance2,
} from './runtime-command-values';
export type {
  ExecutionIdentity,
  RuntimeAuthority,
  RuntimeClaim,
  RuntimeReceipt,
  RuntimeScope,
} from '@wbs/contracts';

/**
 * Borrowed transactional persistence primitives, not application acceptance.
 * Mutations update rows and retained counts atomically; records have no delete API.
 * Reads throw for missing, malformed or inconsistent trusted installation state.
 * Public admission must inspect the ledger and compare the caller's pinned identity.
 */
export interface RuntimeCommandStore {
  /** Fully audits constrained schema, installation identity, retained counts and records. */
  inspectLedger(): Promise<RuntimeLedger>;
  /** Rechecks retained counts before a caller declares authoritative absence. */
  assertAbsentHistory(): Promise<void>;
  readAuthority(scope: RuntimeScope): Promise<RuntimeAuthority | null>;
  /** Null is a CAS mismatch; a successful initialization starts at generation 1. */
  compareAuthority(
    scope: RuntimeScope,
    expectedGeneration: number | null,
    ownerId: string,
  ): Promise<RuntimeAuthority | null>;
  readBinding(scope: RuntimeScope, claimId: string): Promise<RuntimeClaim | null>;
  readAttemptBinding(
    scope: RuntimeScope,
    storeId: string,
    attemptId: string,
  ): Promise<RuntimeClaim | null>;
  /** Throws for an unexpected duplicate claim or scope/store/attempt identity. */
  insertBinding(scope: RuntimeScope, claim: RuntimeClaim): Promise<void>;
  readAcceptance(scope: RuntimeScope, commandId: string): Promise<StoredRuntimeAcceptance | null>;
  /** Throws for an unexpected command collision; never overwrites its immutable reply. */
  insertAcceptance(stored: StoredRuntimeAcceptance2): Promise<void>;
  readStepWorkflow(
    scope: StepWorkflowScope,
    node: StepWorkflowNode,
  ): Promise<StepWorkflowBinding | null>;
  writeStepWorkflow(scope: StepWorkflowScope, binding: StepWorkflowBinding): Promise<void>;
  readStepWorkflowAttempt(
    scope: RuntimeScope,
    claimId: string,
  ): Promise<StepWorkflowAttempt | null>;
  readLatestStepWorkflowAttempt(
    scope: RuntimeScope,
    node: StepWorkflowNode,
  ): Promise<(StepWorkflowAttempt & { readonly claim: RuntimeClaim }) | null>;
  /** Pins the policy on a newly created retained claim in the same borrowed transaction. */
  pinStepWorkflowAttempt(
    scope: RuntimeScope,
    claimId: string,
    binding: StepWorkflowBinding,
  ): Promise<void>;
  /** Changes only the once-written completion on the pinned attempt. */
  acceptStepWorkflowEvidence(
    scope: RuntimeScope,
    claimId: string,
    evidence: AcceptedStepWorkflowEvidence,
  ): Promise<void>;
}
