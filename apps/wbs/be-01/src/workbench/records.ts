import { type } from 'arktype';

export const identifier = type('/^[A-Za-z0-9][A-Za-z0-9_-]{0,63}$/');
export const objectId = type('/^(?:[0-9a-f]{40}|[0-9a-f]{64})$/');

export const artifact = type({
  id: identifier,
  title: '0 < string <= 200',
  commit: objectId,
  path: '0 < string <= 512',
  format: "'markdown' | 'diff' | 'json' | 'text'",
});

export const decisionRequest = type({
  version: '1',
  id: identifier,
  organizationId: '0 < string <= 200',
  assigneeId: '0 < string <= 200',
  title: '0 < string <= 200',
  whyNow: '0 < string <= 4000',
  impact: '0 < string <= 4000',
  options: type({ id: identifier, label: '0 < string <= 200' })
    .array()
    .atLeastLength(2)
    .atMostLength(20),
  artifacts: artifact.array().atLeastLength(1).atMostLength(20),
});

export const answerInput = type({
  '+': 'reject',
  requestVersion: objectId,
  submissionId: identifier,
  optionId: identifier,
  rationale: '0 < string <= 4000',
});

export const decisionAnswer = answerInput.merge({
  version: '1',
  actorId: '0 < string <= 200',
  answeredAt: 'string.date.iso',
});

export const decision = type({
  request: decisionRequest,
  requestVersion: objectId,
  answer: decisionAnswer.or('null'),
});

export type Decision = typeof decision.infer;
export type AnswerInput = typeof answerInput.infer;
export type Artifact = typeof artifact.infer;

export interface DecisionActor {
  readonly organizationId: string;
  readonly accountId: string;
}

export function readRequest(text: string, id: string): typeof decisionRequest.infer {
  const request = decisionRequest.assert(JSON.parse(text));
  if (
    request.id !== id ||
    new Set(request.options.map((option) => option.id)).size !== request.options.length ||
    new Set(request.artifacts.map((item) => item.id)).size !== request.artifacts.length ||
    request.artifacts.some(
      ({ path }) =>
        path.split('/').some((part) => part === '' || part === '.' || part === '..') ||
        Array.from(path).some((character) => {
          const code = character.charCodeAt(0);
          return code < 32 || code === 127;
        }),
    )
  ) {
    throw new Error('Invalid workbench decision record');
  }
  return request;
}
