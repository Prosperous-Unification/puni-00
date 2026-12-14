import { type } from 'arktype';

const identity = type('string > 0');
const positiveInteger = type('0 < number.integer <= 9007199254740991');
const githubRevision = type.string.matching(/^[a-f0-9]{40}$/u);
const githubRepository = type.string.matching(
  /^[a-zA-Z0-9][a-zA-Z0-9-]*\/[a-zA-Z0-9_][a-zA-Z0-9_.-]*$/u,
);

export const stepWorkflowDefinition = type({
  workflow: '0 < string <= 255',
  definitionDigest: /^[a-f0-9]{64}$/u,
});

export const githubStepCompletionRule = type({
  repository: githubRepository,
  checkName: '0 < string <= 255',
  appId: positiveInteger,
});

export const githubStepCompletionCandidate = type({
  pullNumber: positiveInteger,
  head: githubRevision,
});

export const acceptedStepWorkflowEvidence = type({
  outcome: "'verified'",
  pullNumber: positiveInteger,
  head: githubRevision,
  checkRunId: positiveInteger,
  appId: positiveInteger,
}).onDeepUndeclaredKey('reject');

/** Editable binding for a concrete Step Node. Each started attempt retains a copy. */
export const stepWorkflowBinding = type({
  workItemId: identity,
  stepId: identity,
  definition: stepWorkflowDefinition,
  completion: githubStepCompletionRule,
}).onDeepUndeclaredKey('reject');

const workflowEventFields = {
  kind: '"claimed" | "started" | "completed" | "blocked" | "released" | "claim_expired"',
  claimId: identity,
  workItemId: identity,
  stepId: identity,
  runId: identity,
} as const;

export const stepWorkflowEvent = type(workflowEventFields).onDeepUndeclaredKey('reject');

export const stepWorkflowEvents = type({
  ledgerId: identity,
  next: '-1 <= number.integer <= 9007199254740991',
  resync: 'boolean',
  events: type({ ...workflowEventFields, seq: '0 <= number.integer <= 9007199254740991' }).array(),
}).onDeepUndeclaredKey('reject');

/** A bounded, current explanation scoped to one person and one resolved Step. */
export const stepExplanation = type({
  workItemId: identity,
  stepId: identity,
  configured: stepWorkflowDefinition.or('null'),
  attempt: type({
    claimId: identity,
    runId: identity,
    definition: stepWorkflowDefinition,
    completionRule: githubStepCompletionRule,
    state: '"active" | "inactive" | "completed"',
    completion: acceptedStepWorkflowEvidence.or('null'),
  }).or('null'),
  next: type({ action: '"start" | "resume" | "none"' }).or({
    action: '"wait" | "inspect_plan" | "configure"',
    reason:
      '"unbound" | "blocked" | "prerequisite" | "finish_prerequisite" | "capacity" | "occupied" | "assigned_elsewhere" | "not_startable" | "readiness_unavailable"',
    'prerequisite?': type({ workItemId: identity, stepId: identity.or('null') }),
  }),
}).onDeepUndeclaredKey('reject');

export type StepExplanation = typeof stepExplanation.infer;

export type StepWorkflowEvents = typeof stepWorkflowEvents.infer;
export type StepWorkflowEvent = typeof stepWorkflowEvent.infer;

export type StepWorkflowDefinition = typeof stepWorkflowDefinition.infer;
export type StepWorkflowBinding = typeof stepWorkflowBinding.infer;
export type GitHubStepCompletionRule = typeof githubStepCompletionRule.infer;
export type GitHubStepCompletionCandidate = typeof githubStepCompletionCandidate.infer;
export type AcceptedStepWorkflowEvidence = typeof acceptedStepWorkflowEvidence.infer;

export type GitHubStepCompletionVerification =
  | AcceptedStepWorkflowEvidence
  | Readonly<{
      outcome: 'invalid_candidate' | 'stale_head' | 'check_unverified' | 'provider_unavailable';
    }>;

export type VerifyStepWorkflowCompletion = (
  rule: GitHubStepCompletionRule,
  candidate: GitHubStepCompletionCandidate,
) => Promise<GitHubStepCompletionVerification>;
