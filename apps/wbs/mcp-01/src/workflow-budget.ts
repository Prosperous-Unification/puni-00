import { createHash } from 'node:crypto';

import { type CallToolResult, CallToolResultSchema } from '@modelcontextprotocol/sdk/types.js';
import {
  encodeRuntimeRequestAtVersion,
  lookupRuntimeReceipt,
  matchesRuntimeClaim,
  matchesRuntimeReceipt,
  readRuntimeState,
  type RuntimeAuthority,
  type RuntimeClaim,
  type RuntimeScope,
  type RuntimeWriteRequest,
  validateSchema,
  type WriteReceipt,
} from '@wbs/contracts';

import budget from '../workflow-progress-budget.json';

type CountTokens = (context: string) => number;
interface Tool {
  name: string;
  description?: string;
  inputSchema: object;
}
type Call = (name: string, input: Record<string, unknown>) => Promise<unknown>;
type Allowance = Readonly<{ toolCalls: number; contextTokens: number }>;
type Context = Readonly<Record<string, string | number | null>>;
type Usage = Readonly<{
  toolCalls: number;
  contextTokens: number;
  modelContext: readonly Context[];
}>;

/** The host passes these definitions to the model and keeps the full SDK tool schemas. */
export function progressUpdateTools(tools: readonly Tool[], countTokens: CountTokens) {
  const profile = budget.discovery.tools.map((name) => {
    const tool = tools.find((candidate) => candidate.name === name);
    if (tool === undefined) throw new Error(`WBS progress profile requires ${name}`);
    const { description, inputSchema } = tool;
    return { name, description, inputSchema };
  });
  const tokens = countTokens(JSON.stringify(profile));
  if (tokens > budget.discovery.tokens) throw new Error('WBS progress discovery budget exhausted');
  return { tools: profile, tokens };
}

type Update = Readonly<{
  id: string;
  personId: string;
  expectedLedgerId: string;
  authority: RuntimeAuthority;
  claim: RuntimeClaim;
  commandId: string;
  state: 'in_progress' | 'done';
}>;

type Result = Usage &
  (
    | { outcome: 'accepted'; receipt: WriteReceipt; via: 'write' | 'receipt' }
    | { outcome: 'budget_exhausted'; dimension: keyof Allowance }
    | { outcome: 'refused'; reason: string }
    | { outcome: 'unavailable' }
    | { outcome: 'uncertain'; request: RuntimeWriteRequest; scope: RuntimeScope }
  );

const progress = budget.progressUpdate;
const allowance = {
  toolCalls: progress.calls + progress.recoveryCalls,
  contextTokens: progress.tokens + progress.recoveryTokens,
};
const omitted = { outcome: 'context_omitted' };

function refusal(reply: CallToolResult | undefined): string | undefined {
  if (reply?.isError !== true) return undefined;
  const { refusal, status } = reply.structuredContent ?? {};
  if (typeof status !== 'number' || status < 400 || status > 499) return undefined;
  if (typeof refusal !== 'object' || refusal === null || !('error' in refusal)) return undefined;
  return typeof refusal.error === 'string' ? refusal.error : undefined;
}

function result(reply: CallToolResult | undefined): unknown {
  return reply?.isError === true ? undefined : reply?.structuredContent?.['result'];
}

async function verifiedWriteReceipt(
  reply: CallToolResult | undefined,
  scope: RuntimeScope,
  request: RuntimeWriteRequest,
): Promise<WriteReceipt | undefined> {
  const decoded = await validateSchema(lookupRuntimeReceipt.responses[0].schema, result(reply));
  if (decoded.issues !== undefined || decoded.value.acceptance.kind !== 'write') return undefined;
  const receipt = decoded.value;
  try {
    const bytes = encodeRuntimeRequestAtVersion(receipt.schemaVersion, scope, request);
    const digest = createHash('sha256').update(bytes).digest('hex');
    return matchesRuntimeReceipt(scope, request, digest, receipt)
      ? { ...receipt, acceptance: decoded.value.acceptance }
      : undefined;
  } catch {
    return undefined;
  }
}

/**
 * Reference host for a fresh update against one established runtime claim. A durable runner
 * can stage the exact admitted scope and request before sending and use its existing journal
 * on restart. The model sees only the returned modelContext. An uncertain result retains the
 * exact request for reconciliation, and a missing receipt never triggers a second write.
 */
export async function runBudgetedProgressUpdate(
  call: Call,
  update: Update,
  countTokens: CountTokens,
  remaining: Allowance = allowance,
  beforeWrite?: (scope: RuntimeScope, request: RuntimeWriteRequest) => Promise<void>,
): Promise<Result> {
  let toolCalls = 0;
  const measure = (context: readonly Context[]) =>
    context.length === 0 ? 0 : countTokens(JSON.stringify(context));
  const usage = (modelContext: readonly Context[] = []): Usage => ({
    toolCalls,
    contextTokens: measure(modelContext),
    modelContext,
  });
  const normalLimit = Math.min(progress.tokens, remaining.contextTokens - progress.recoveryTokens);
  if (!Number.isSafeInteger(remaining.toolCalls) || remaining.toolCalls < allowance.toolCalls)
    return { outcome: 'budget_exhausted', dimension: 'toolCalls', ...usage() };
  if (!Number.isSafeInteger(remaining.contextTokens) || normalLimit < measure([omitted]))
    return { outcome: 'budget_exhausted', dimension: 'contextTokens', ...usage() };

  const invoke = async (name: string, input: Record<string, unknown>) => {
    toolCalls++;
    try {
      const decoded = CallToolResultSchema.safeParse(await call(name, input));
      return decoded.success ? decoded.data : undefined;
    } catch {
      return undefined;
    }
  };
  const bounded = (entries: readonly Context[], fallback: readonly Context[], limit: number) =>
    usage(measure(entries) <= limit ? entries : fallback);

  const {
    id,
    personId,
    expectedLedgerId,
    commandId,
    authority,
    claim,
    state: nextProgress,
  } = structuredClone(update);
  const pins = { id, personId, expectedLedgerId };
  const read = await invoke('readRuntimeState', pins);
  const readRefusal = refusal(read);
  if (readRefusal !== undefined)
    return {
      outcome: 'refused',
      reason: readRefusal,
      ...bounded([{ error: readRefusal }], [omitted], normalLimit),
    };
  const decoded = await validateSchema(readRuntimeState.responses[0].schema, result(read));
  if (decoded.issues !== undefined) return { outcome: 'unavailable', ...usage() };
  const state = decoded.value;
  const { workItemId, stepId } = claim;
  const item = state.facts.workItems.find((row) => row.id === workItemId);
  const step = state.facts.steps.find((row) => row.id === stepId);
  if (
    state.ledgerId !== expectedLedgerId ||
    state.scope.workPackageId !== id ||
    state.scope.personId !== personId ||
    state.authority.kind !== 'held' ||
    state.authority.generation !== authority.generation ||
    state.authority.ownerId !== authority.ownerId ||
    item === undefined ||
    step === undefined ||
    !state.claims.some(
      (live) => live.kind === 'runtime' && matchesRuntimeClaim(live.binding, claim),
    )
  )
    return {
      outcome: 'refused',
      reason: 'runtime_target_changed',
      ...bounded([{ error: 'runtime_target_changed' }], [omitted], normalLimit),
    };

  const target = {
    workItemId,
    stepId,
    stepCode: step.code,
    workItemRevision: item.revision,
    workPackageRevision: state.facts.workPackageRevision,
  };
  if (measure([target, omitted]) > normalLimit)
    return { outcome: 'budget_exhausted', dimension: 'contextTokens', ...usage() };

  const request: RuntimeWriteRequest = {
    schemaVersion: 1,
    commandId,
    expectedLedgerId,
    authority,
    expectedBasis: state.basis,
    action: {
      kind: 'write',
      claim,
      commands: [{ kind: 'setProgress', workItemId, stepId, state: nextProgress }],
    },
  };
  await beforeWrite?.(state.scope, request);
  const write = await invoke('applyRuntimeCommands', { id, personId, ...request });
  const writeRefusal = refusal(write);
  if (writeRefusal !== undefined)
    return {
      outcome: 'refused',
      reason: writeRefusal,
      ...bounded([target, { error: writeRefusal }], [target, omitted], normalLimit),
    };
  const accepted = (receipt: WriteReceipt, via: 'write' | 'receipt', limit: number): Result => ({
    outcome: 'accepted',
    via,
    receipt,
    ...bounded(
      [target, { commandId, state: nextProgress, basisAfter: receipt.acceptance.basisAfter }],
      [target, omitted],
      limit,
    ),
  });
  const delivered = await verifiedWriteReceipt(write, state.scope, request);
  if (delivered !== undefined) return accepted(delivered, 'write', normalLimit);

  const recoveryLimit = normalLimit + progress.recoveryTokens;
  const lookup = await invoke('lookupRuntimeReceipt', { ...pins, commandId });
  const recovered = await verifiedWriteReceipt(lookup, state.scope, request);
  return recovered === undefined
    ? {
        outcome: 'uncertain',
        request,
        scope: state.scope,
        ...bounded([target, { outcome: 'uncertain' }], [target, omitted], recoveryLimit),
      }
    : accepted(recovered, 'receipt', recoveryLimit);
}
