import { createGitHubReadTransport, type GitHubDeliveryFetch } from '@shared/delivery-github';
import {
  githubStepCompletionCandidate,
  githubStepCompletionRule,
  type VerifyStepWorkflowCompletion,
} from '@wbs/contracts';
import { type } from 'arktype';

const revision = type.string.matching(/^[a-f0-9]{40}$/u);
const positiveInteger = type('0 < number.integer <= 9007199254740991');
const repository = type.string.matching(/^[a-zA-Z0-9][a-zA-Z0-9-]*\/[a-zA-Z0-9_][a-zA-Z0-9_.-]*$/u);
const pullShape = type({
  number: positiveInteger,
  head: { sha: revision },
  base: { repo: { full_name: repository } },
});
const checksShape = type({
  total_count: '0 <= number.integer <= 9007199254740991',
  check_runs: type({
    id: positiveInteger,
    name: 'string',
    head_sha: revision,
    status: 'string',
    conclusion: 'string | null',
    app: type({ id: positiveInteger }).or('null'),
  }).array(),
});

/** Independently verifies one configured GitHub check. The runner supplies only a PR number and head. */
export function createGitHubStepCompletionReader(
  fetcher: GitHubDeliveryFetch = fetch,
): VerifyStepWorkflowCompletion {
  return async (rule, candidate) => {
    const configured = githubStepCompletionRule.assert(rule);
    const submitted = githubStepCompletionCandidate(candidate);
    if (submitted instanceof type.errors) return { outcome: 'invalid_candidate' };
    const { pullNumber, head } = submitted;
    const { repository: repo, checkName, appId } = configured;
    const { get } = createGitHubReadTransport(fetcher, Date.now, AbortSignal.timeout(15_000));
    const root = `/repos/${repo}`;
    const pullPath = `${root}/pulls/${String(pullNumber)}`;
    const query = new URLSearchParams({
      check_name: checkName,
      app_id: String(appId),
      filter: 'latest',
      per_page: '100',
    });
    const matchesPull = (pull: typeof pullShape.infer) =>
      pull.number === pullNumber && pull.base.repo.full_name.toLowerCase() === repo.toLowerCase();
    try {
      const before = pullShape(await get(pullPath));
      if (before instanceof type.errors || !matchesPull(before))
        return { outcome: 'provider_unavailable' };
      if (before.head.sha !== head) return { outcome: 'stale_head' };
      const checks = checksShape(
        await get(`${root}/commits/${head}/check-runs?${query.toString()}`),
      );
      if (checks instanceof type.errors) return { outcome: 'provider_unavailable' };
      const check = checks.check_runs.at(0);
      if (
        checks.total_count !== 1 ||
        checks.check_runs.length !== 1 ||
        check?.name !== checkName ||
        check.app?.id !== appId ||
        check.head_sha !== head ||
        check.status !== 'completed' ||
        check.conclusion !== 'success'
      )
        return { outcome: 'check_unverified' };
      const after = pullShape(await get(pullPath));
      if (after instanceof type.errors || !matchesPull(after))
        return { outcome: 'provider_unavailable' };
      if (after.head.sha !== head) return { outcome: 'stale_head' };
      return { outcome: 'verified', pullNumber, head, checkRunId: check.id, appId };
    } catch {
      return { outcome: 'provider_unavailable' };
    }
  };
}
