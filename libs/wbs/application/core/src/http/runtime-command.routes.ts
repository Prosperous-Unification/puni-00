import {
  acquireRuntimeAuthority,
  applyRuntimeCommands,
  applyWorkPackageCommands,
  type ClaimReceipt,
  commandParserRefusal,
  explainStep,
  lookupRuntimeReceipt,
  readNextRuntimeStepWorkflow,
  readRuntimeState,
  readRuntimeStepWorkflow,
  readRuntimeStepWorkflowEvents,
  type Refusal,
  type RuntimeCommandRefusal,
  type RuntimeReceipt,
  type RuntimeReply,
  type RuntimeState,
  type StepExplanation,
  type StepWorkflowBinding,
  type StepWorkflowEvents,
  validateSchema,
  type VerifyStepWorkflowCompletion,
  writeRuntimeStepWorkflow,
} from '@wbs/contracts';

import type { PlanCommandRunner } from '../module/plan-commands/plan-commands.feature';
import type { RuntimeReceiver } from '../module/plan-commands/runtime-authority';
import type { WorkItemService } from '../module/work-item/work-item.resource';
import type { OrganizationAccess } from '../ports/organization-access';
import { CommandNormalizationError, normalizeCommand } from '../service/command-normalizers';
import { hasRepeatedKey } from '../service/list-query';
import { bind, type HttpReply } from './endpoint';
import { organizationRefusal } from './organization-refusal';

/** Translates modeled runtime outcomes; trusted producer/store failures remain exceptions. */
async function answerRuntime<
  T extends
    | RuntimeReceipt
    | RuntimeState
    | StepWorkflowBinding
    | StepWorkflowEvents
    | StepExplanation
    | { candidate: StepWorkflowBinding | null },
>(outcome: RuntimeReply<T>) {
  if (outcome.ok) return { ok: true, status: 200, body: outcome.value } as const;
  if ('error' in outcome)
    return { ok: false, status: 403, body: { error: outcome.error } } as const;
  if ('at' in outcome) return answerCommandRefusal(outcome);
  switch (outcome.reason) {
    case 'runtime_scope_unavailable':
      return { ok: false, status: 403, body: { error: outcome.reason } } as const;
    case 'forbidden':
      // Proof: omitting this projection lost package.write in the mounted current-runtime-scope refusal test, 2026-11-09.
      // Proof: runtime-permission-projection fault failed 'package.write on current runtime scope refusal' (command-permission.controller.db.test.ts); restored GREEN, 2026-11-09.
      return {
        ok: false,
        status: 403,
        body: {
          error: outcome.reason,
          ...(outcome.permission === undefined ? {} : { permission: outcome.permission }),
        },
      } as const;
    case 'person_not_bound':
      return { ok: false, status: 403, body: { error: outcome.reason } } as const;
    case 'credential_not_for_person':
      return { ok: false, status: 403, body: { error: outcome.reason } } as const;
    case 'not_found':
      return { ok: false, status: 404, body: { error: outcome.reason } } as const;
    case 'unknown_person':
      return { ok: false, status: 404, body: { error: outcome.reason } } as const;
    case 'runtime_receipt_not_found':
      return { ok: false, status: 404, body: { error: outcome.reason } } as const;
    case 'runtime_command_target_mismatch':
    case 'runtime_command_not_supported':
      return { ok: false, status: 400, body: { error: outcome.reason } } as const;
    case 'runtime_generation_conflict':
    case 'runtime_authority_stale':
    case 'runtime_revision_conflict':
    case 'runtime_claim_mismatch':
    case 'runtime_claim_unmanaged':
    case 'runtime_attempt_bound':
    case 'runtime_command_conflict':
    case 'runtime_ledger_mismatch':
    case 'step_workflow_mismatch':
    case 'step_workflow_completion_required':
    case 'step_workflow_completion_unverified':
      return { ok: false, status: 409, body: { error: outcome.reason } } as const;
  }
}

/** Existing closed declarations own the status and required holder/resource detail. */
async function answerCommandRefusal(
  outcome: RuntimeCommandRefusal,
): Promise<Extract<HttpReply<typeof applyWorkPackageCommands>, { ok: false }>> {
  const body = { error: outcome.reason, at: outcome.at, kind: outcome.kind, ...outcome.detail };
  for (const declaration of applyWorkPackageCommands.refusals) {
    const checked = await validateSchema<Refusal>(declaration.schema, body);
    // Proof: P6-14 bypassed this validation; malformed trusted holder detail
    // lost this producer diagnostic and reached the mounted response backstop.
    if (checked.issues === undefined) {
      // This heterogeneous table boundary has validated the body against the
      // very declaration supplying its status, preserving their correlation.
      return { ok: false, status: declaration.status, body: checked.value } as Extract<
        HttpReply<typeof applyWorkPackageCommands>,
        { ok: false }
      >;
    }
  }
  throw new Error('invalid runtime command refusal producer');
}

/** The complete runtime channel shares ordinary current access, semantic parsers and admission. */
export function runtimeCommandRoutes(
  receiver: RuntimeReceiver,
  commands: PlanCommandRunner,
  organizations: OrganizationAccess,
  verifyCompletion: VerifyStepWorkflowCompletion,
  workItems: Pick<WorkItemService, 'readStartableWithin'>,
) {
  return [
    bind(
      readNextRuntimeStepWorkflow,
      async ({
        params,
        query,
        principal,
        request,
      }): Promise<HttpReply<typeof readNextRuntimeStepWorkflow>> => {
        if (hasRepeatedKey(request.url))
          return { ok: false, status: 400, body: { error: 'invalid_query' } };
        const resolved = await organizations.resolve(principal);
        if (!resolved.ok) return organizationRefusal(resolved);
        const startable = await workItems.readStartableWithin(
          params.id,
          principal.id,
          resolved.access,
          null,
        );
        if (startable.kind === 'access_refused') return organizationRefusal(startable.refusal);
        if (startable.kind !== 'ready')
          return { ok: false, status: 404, body: { error: 'not_found' } };
        const nodes = startable.value.leaves.flatMap((leaf) =>
          leaf.subtreeClaim === null
            ? leaf.stepIds.flatMap((stepId) => {
                const assignee = leaf.assignees.find((person) => person.stepId === stepId);
                return assignee === undefined || assignee.personId === query.personId
                  ? [{ workItemId: leaf.workItemId, stepId }]
                  : [];
              })
            : [],
        );
        return answerRuntime(
          await receiver.pickStepWorkflow(
            {
              workPackageId: params.id,
              personId: query.personId,
              actor: principal,
              access: resolved.access,
            },
            nodes,
            query.workflow,
            query.definitionDigest,
          ),
        );
      },
    ),
    bind(
      readRuntimeStepWorkflowEvents,
      async ({
        params,
        query,
        principal,
        request,
      }): Promise<HttpReply<typeof readRuntimeStepWorkflowEvents>> => {
        const after = Number(query.after ?? '-1');
        if (
          hasRepeatedKey(request.url) ||
          !Number.isSafeInteger(after) ||
          (after >= 0 && query.expectedLedgerId === undefined)
        )
          return { ok: false, status: 400, body: { error: 'invalid_query' } };
        const resolved = await organizations.resolve(principal);
        if (!resolved.ok) return organizationRefusal(resolved);
        return answerRuntime(
          await receiver.readWorkflowEvents(
            {
              workPackageId: params.id,
              personId: query.personId,
              actor: principal,
              access: resolved.access,
            },
            query.expectedLedgerId,
            after,
          ),
        );
      },
    ),
    bind(
      readRuntimeState,
      async ({
        params,
        query,
        principal,
        request: metadata,
      }): Promise<HttpReply<typeof readRuntimeState>> => {
        // Proof: P6-12 omitted this check; duplicate personId returned 200 instead of 400.
        if (hasRepeatedKey(metadata.url))
          return { ok: false, status: 400, body: { error: 'invalid_query' } };
        const resolved = await organizations.resolve(principal);
        if (!resolved.ok) return organizationRefusal(resolved);
        const { personId, ...request } = query;
        return answerRuntime(
          await receiver.readRuntimeState(
            { workPackageId: params.id, personId, actor: principal, access: resolved.access },
            request,
          ),
        );
      },
    ),
    bind(
      acquireRuntimeAuthority,
      async ({ params, body, principal }): Promise<HttpReply<typeof acquireRuntimeAuthority>> => {
        const resolved = await organizations.resolve(principal);
        if (!resolved.ok) return organizationRefusal(resolved);
        const { personId, ...request } = body;
        return answerRuntime(
          await receiver.acquireRuntimeAuthority(
            { workPackageId: params.id, personId, actor: principal, access: resolved.access },
            request,
          ),
        );
      },
    ),
    bind(
      readRuntimeStepWorkflow,
      async ({
        params,
        query,
        principal,
        request,
      }): Promise<HttpReply<typeof readRuntimeStepWorkflow>> => {
        if (hasRepeatedKey(request.url))
          return { ok: false, status: 400, body: { error: 'invalid_query' } };
        const resolved = await organizations.resolve(principal);
        if (!resolved.ok) return organizationRefusal(resolved);
        const { id, ...node } = params;
        return answerRuntime(
          await receiver.readStepWorkflow(
            {
              workPackageId: id,
              personId: query.personId,
              actor: principal,
              access: resolved.access,
            },
            node,
          ),
        );
      },
    ),
    bind(
      explainStep,
      async ({ params, query, principal, request }): Promise<HttpReply<typeof explainStep>> => {
        if (hasRepeatedKey(request.url))
          return { ok: false, status: 400, body: { error: 'invalid_query' } };
        const resolved = await organizations.resolve(principal);
        if (!resolved.ok) return organizationRefusal(resolved);
        const { id, ...node } = params;
        return answerRuntime(
          await receiver.explainStep(
            {
              workPackageId: id,
              personId: query.personId,
              actor: principal,
              access: resolved.access,
            },
            node,
          ),
        );
      },
    ),
    bind(
      writeRuntimeStepWorkflow,
      async ({ params, body, principal }): Promise<HttpReply<typeof writeRuntimeStepWorkflow>> => {
        const resolved = await organizations.resolve(principal);
        if (!resolved.ok) return organizationRefusal(resolved);
        return answerRuntime(
          await receiver.writeStepWorkflow(
            {
              workPackageId: params.id,
              personId: body.personId,
              actor: principal,
              access: resolved.access,
            },
            body.binding,
          ),
        );
      },
    ),
    bind(
      applyRuntimeCommands,
      async ({ params, body, principal }): Promise<HttpReply<typeof applyRuntimeCommands>> => {
        const resolved = await organizations.resolve(principal);
        if (!resolved.ok) return organizationRefusal(resolved);
        // The mounted shape has validated the complete body before personId is removed.
        const { personId, ...request } = body;
        if (request.action.kind === 'write') {
          for (const [at, command] of request.action.commands.entries()) {
            try {
              normalizeCommand(command.kind, { ...command });
            } catch (cause) {
              if (!(cause instanceof CommandNormalizationError)) throw cause;
              const checked = await validateSchema(commandParserRefusal, {
                error: cause.reason,
                at,
                kind: command.kind,
              });
              // Proof: P6-15 omitted this guard; the unregistered-parser test
              // received the mounted response diagnostic instead of this one.
              if (checked.issues !== undefined)
                throw new Error('invalid runtime parser refusal', { cause });
              return { ok: false, status: 400, body: checked.value };
            }
          }
        }
        const context = {
          workPackageId: params.id,
          personId,
          actor: principal,
          access: resolved.access,
        };
        if (request.action.kind === 'claim')
          return answerRuntime<ClaimReceipt>(
            await commands.claimRuntime(context, { ...request, action: request.action }),
          );
        const write = { ...request, action: request.action };
        const completion = write.action.completion;
        if (completion === undefined)
          return answerRuntime(await commands.writeRuntime(context, write));
        const prior = await receiver.lookupRuntimeReceipt(context, {
          commandId: request.commandId,
          expectedLedgerId: request.expectedLedgerId,
        });
        if (prior.ok) return answerRuntime(await commands.writeRuntime(context, write));
        if (!('reason' in prior) || prior.reason !== 'runtime_receipt_not_found')
          return answerRuntime(prior);
        const attempt = await receiver.readLiveStepWorkflowAttempt(
          context,
          write.action.claim.claimId,
          write.expectedLedgerId,
        );
        if (!attempt.ok) return answerRuntime(attempt);
        const result = await verifyCompletion(attempt.value.binding.completion, completion);
        if (result.outcome !== 'verified')
          return { ok: false, status: 409, body: { error: 'step_workflow_completion_unverified' } };
        return answerRuntime(await commands.writeRuntime(context, write, result));
      },
    ),
    bind(
      lookupRuntimeReceipt,
      async ({
        params,
        query,
        principal,
        request: metadata,
      }): Promise<HttpReply<typeof lookupRuntimeReceipt>> => {
        // Proof: P6-13 omitted this check; duplicate receipt query returned 404 instead of 400.
        if (hasRepeatedKey(metadata.url))
          return { ok: false, status: 400, body: { error: 'invalid_query' } };
        const resolved = await organizations.resolve(principal);
        if (!resolved.ok) return organizationRefusal(resolved);
        return answerRuntime(
          await receiver.lookupRuntimeReceipt(
            {
              workPackageId: params.id,
              personId: query.personId,
              actor: principal,
              access: resolved.access,
            },
            { commandId: params.commandId, expectedLedgerId: query.expectedLedgerId },
          ),
        );
      },
    ),
  ] as const;
}
