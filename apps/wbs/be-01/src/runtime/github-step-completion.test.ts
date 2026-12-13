import { expect, test } from 'bun:test';

import { createGitHubStepCompletionReader } from './github-step-completion';

const head = 'a'.repeat(40);
const next = 'b'.repeat(40);
const rule = { repository: 'example/work', checkName: 'unit', appId: 5 };
const candidate = { pullNumber: 42, head };
const pull = (revision = head) => ({
  number: 42,
  head: { sha: revision },
  base: { repo: { full_name: 'example/work' } },
});
const check = (appId = 5) => ({
  id: 173,
  head_sha: head,
  name: 'unit',
  status: 'completed',
  conclusion: 'success',
  app: { id: appId },
  details_url: 'https://github.com/example/work/actions/runs/17',
});

function fixture(responses: unknown[]) {
  const requests: string[] = [];
  const read = createGitHubStepCompletionReader((url, init) => {
    expect(init.redirect).toBe('manual');
    requests.push(url);
    return Promise.resolve(Response.json(responses.shift()));
  });
  return { read, requests };
}

test('verifies an exact PR head and check publisher, then checks the head again', async () => {
  const { read, requests } = fixture([pull(), { total_count: 1, check_runs: [check()] }, pull()]);
  expect(await read(rule, candidate)).toEqual({
    outcome: 'verified',
    pullNumber: 42,
    head,
    checkRunId: 173,
    appId: 5,
  });
  expect(requests).toEqual([
    'https://api.github.com/repos/example/work/pulls/42',
    `https://api.github.com/repos/example/work/commits/${head}/check-runs?check_name=unit&app_id=5&filter=latest&per_page=100`,
    'https://api.github.com/repos/example/work/pulls/42',
  ]);
});

test('rejects a stale head, a concurrent head change, and a check from another publisher', async () => {
  const checks = { total_count: 1, check_runs: [check()] };
  expect(await fixture([pull(next)]).read(rule, candidate)).toEqual({ outcome: 'stale_head' });
  expect(await fixture([pull(), checks, pull(next)]).read(rule, candidate)).toEqual({
    outcome: 'stale_head',
  });
  expect(
    await fixture([pull(), { total_count: 1, check_runs: [check(6)] }]).read(rule, candidate),
  ).toEqual({ outcome: 'check_unverified' });
});

test('refuses incomplete and ambiguous check results', async () => {
  for (const result of [
    { total_count: 102, check_runs: [check()] },
    { total_count: 2, check_runs: [check(), { ...check(), id: 174 }] },
    { total_count: 1, check_runs: [{ ...check(), conclusion: 'failure' }] },
  ])
    expect(await fixture([pull(), result]).read(rule, candidate)).toEqual({
      outcome: 'check_unverified',
    });
});
