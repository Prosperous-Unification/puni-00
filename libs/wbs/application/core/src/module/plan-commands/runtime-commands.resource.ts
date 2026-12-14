import type {
  AcceptedStepWorkflowEvidence,
  RuntimeAuthority,
  RuntimeClaim,
  RuntimeReceipt2,
  RuntimeScope,
  StepExplanation,
  StepWorkflowBinding,
  StepWorkflowEvent,
  StepWorkflowEvents,
} from '@wbs/contracts';
import { stepWorkflowEvent } from '@wbs/contracts';

import type { EventLogStore } from '../../ports/event-log-store';
import type { RuntimeCommandStore } from '../../ports/runtime-command-store';
import type {
  RuntimeLedger,
  StepWorkflowAttempt,
  StepWorkflowNode,
  StoredRuntimeAcceptance,
} from '../../ports/runtime-command-values';

/**
 * Persistence operations fixed to one admitted organization/work-package/person.
 * The borrowed store never escapes, and feature helpers retain all receiver guards.
 * Proof: exposing #store publicly made the unchanged production module audit reject RuntimeAdmission.commands.
 */
export class RuntimeCommands {
  readonly #store: RuntimeCommandStore;
  readonly #scope: RuntimeScope;

  constructor(
    store: RuntimeCommandStore,
    scope: RuntimeScope,
    private readonly events: EventLogStore,
    private readonly now: () => number,
  ) {
    this.#store = store;
    this.#scope = { ...scope };
  }

  private subscription(): string {
    const { organizationId, workPackageId, personId } = this.#scope;
    return `step-workflow:${JSON.stringify([organizationId, workPackageId, personId])}`;
  }

  async recordStepWorkflowEvent(kind: StepWorkflowEvent['kind'], claim: RuntimeClaim) {
    const event: StepWorkflowEvent = {
      kind,
      claimId: claim.claimId,
      workItemId: claim.workItemId,
      stepId: claim.stepId,
      runId: claim.execution.runId,
    };
    await this.events.recordEvent(this.subscription(), event, this.now());
  }

  async readStepWorkflowEvents(ledgerId: string, after: number): Promise<StepWorkflowEvents> {
    const subscription = this.subscription();
    const latest = await this.events.latestSeq(subscription);
    const oldest = await this.events.oldestSeq(subscription);
    if (after > latest || (oldest === null ? after < latest : after < oldest - 1))
      return { ledgerId, next: latest, resync: true, events: [] };
    const rows = await this.events.rangeSince(subscription, after, 32);
    const events = rows.map(({ message, seq }) => ({ ...stepWorkflowEvent.assert(message), seq }));
    return { ledgerId, next: events.at(-1)?.seq ?? after, resync: false, events };
  }

  inspectLedger(): Promise<RuntimeLedger> {
    return this.#store.inspectLedger();
  }

  assertAbsentHistory(): Promise<void> {
    return this.#store.assertAbsentHistory();
  }

  readAuthority(): Promise<RuntimeAuthority | null> {
    return this.#store.readAuthority(this.#scope);
  }

  compareAuthority(
    expectedGeneration: number | null,
    ownerId: string,
  ): Promise<RuntimeAuthority | null> {
    return this.#store.compareAuthority(this.#scope, expectedGeneration, ownerId);
  }

  readBinding(claimId: string): Promise<RuntimeClaim | null> {
    return this.#store.readBinding(this.#scope, claimId);
  }

  readAttemptBinding(storeId: string, attemptId: string): Promise<RuntimeClaim | null> {
    return this.#store.readAttemptBinding(this.#scope, storeId, attemptId);
  }

  insertBinding(claim: RuntimeClaim): Promise<void> {
    return this.#store.insertBinding(this.#scope, claim);
  }

  readAcceptance(commandId: string): Promise<StoredRuntimeAcceptance | null> {
    return this.#store.readAcceptance(this.#scope, commandId);
  }

  readStepWorkflow(node: StepWorkflowNode): Promise<StepWorkflowBinding | null> {
    return this.#store.readStepWorkflow(this.#scope, node);
  }

  writeStepWorkflow(binding: StepWorkflowBinding) {
    return this.#store.writeStepWorkflow(this.#scope, binding);
  }

  readStepWorkflowAttempt(claimId: string): Promise<StepWorkflowAttempt | null> {
    return this.#store.readStepWorkflowAttempt(this.#scope, claimId);
  }

  async readLatestStepWorkflowAttempt(
    node: StepWorkflowNode,
  ): Promise<Omit<NonNullable<StepExplanation['attempt']>, 'state'> | null> {
    const latest = await this.#store.readLatestStepWorkflowAttempt(this.#scope, node);
    if (latest === null) return null;
    return {
      claimId: latest.claim.claimId,
      runId: latest.claim.execution.runId,
      definition: latest.binding.definition,
      completionRule: latest.binding.completion,
      completion: latest.completion,
    };
  }

  pinStepWorkflowAttempt(claimId: string, binding: StepWorkflowBinding) {
    return this.#store.pinStepWorkflowAttempt(this.#scope, claimId, binding);
  }

  acceptStepWorkflowEvidence(claimId: string, evidence: AcceptedStepWorkflowEvidence) {
    return this.#store.acceptStepWorkflowEvidence(this.#scope, claimId, evidence);
  }

  insertAcceptance(
    accepted: Readonly<{
      schemaVersion: 2;
      commandId: string;
      canonicalRequest: string;
      requestDigest: string;
      receipt: RuntimeReceipt2;
    }>,
  ): Promise<void> {
    return this.#store.insertAcceptance({ ...accepted, scope: this.#scope });
  }
}
