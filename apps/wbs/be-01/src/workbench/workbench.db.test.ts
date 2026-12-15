import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { afterEach, beforeEach, expect, test } from 'bun:test';

import { OrganizationHarness } from '../testing/organization-harness';
import { GitWorkbenchRecords } from './git-records';
import { type Decision, decision } from './records';

const queue = '/api/workbench/decisions';
const detail = `${queue}/import-scope`;
const answer = `${detail}/answer`;
const requestFile = 'dash/workbench/requests/import-scope.json';
const answerFile = 'dash/workbench/answers/import-scope.json';
const longPlan = 'A paragraph from the accepted plan.\n'.repeat(32_000);
let root: string;
let source: string;
let bare: string;
let records: GitWorkbenchRecords;
let harnessToClose: OrganizationHarness | undefined;
let harness: OrganizationHarness;
let current: Decision;

function git(directory: string, ...args: string[]): string {
  const result = Bun.spawnSync(['git', '-C', directory, ...args]);
  if (result.exitCode !== 0) throw new Error(result.stderr.toString());
  return result.stdout.toString().trim();
}

function commit(directory: string, message: string): string {
  git(directory, 'add', '.');
  git(
    directory,
    '-c',
    'user.name=Fixture',
    '-c',
    'user.email=fixture@puni.invalid',
    'commit',
    '-m',
    message,
  );
  return git(directory, 'rev-parse', 'HEAD');
}

beforeEach(async () => {
  root = mkdtempSync(join(tmpdir(), 'workbench-test-'));
  source = join(root, 'source');
  bare = join(root, 'records.git');
  git(root, 'init', '-b', 'main', source);
  writeFileSync(join(source, 'plan.md'), '# Import plan\n');
  writeFileSync(join(source, 'long-plan.md'), longPlan);
  const artifactCommit = commit(source, 'File plan');
  git(root, 'clone', '--bare', source, bare);
  records = new GitWorkbenchRecords(
    { directory: bare, branch: 'main' },
    () => new Date('2026-12-15T12:00:00Z'),
  );
  await records.check();
  harness = OrganizationHarness.open({ workbenchRecords: records });
  harnessToClose = harness;
  for (const name of ['ada', 'other', 'foreign']) await harness.register(name);
  harness.organization('org-a');
  harness.organization('org-b');
  for (const [name, org] of [
    ['ada', 'org-a'],
    ['other', 'org-a'],
    ['foreign', 'org-b'],
  ] as const) {
    harness.member(org, name, 'member');
    harness.bind(name, org);
  }
  harness.activate();
  mkdirSync(join(source, 'dash/workbench/requests'), { recursive: true });
  writeFileSync(
    join(source, requestFile),
    JSON.stringify({
      version: 1,
      id: 'import-scope',
      organizationId: 'org-a',
      assigneeId: harness.userId('ada'),
      title: 'Choose import scope',
      whyNow: 'Build is waiting on scope.',
      impact: 'Changes two implementation steps.',
      options: [
        { id: 'all', label: 'All records' },
        { id: 'recent', label: 'Recent records' },
      ],
      artifacts: [
        {
          id: 'plan',
          title: 'Import plan',
          commit: artifactCommit,
          path: 'plan.md',
          format: 'markdown',
        },
        {
          id: 'long-plan',
          title: 'Full plan',
          commit: artifactCommit,
          path: 'long-plan.md',
          format: 'markdown',
        },
      ],
    }),
  );
  commit(source, 'Request decision');
  git(source, 'push', bare, 'main');
  const response = await harness.call('ada', 'GET', detail);
  if (response.status !== 200) throw new Error(JSON.stringify(response));
  current = decision.assert(response.body);
});

afterEach(() => {
  harnessToClose?.close();
  harnessToClose = undefined;
  rmSync(root, { recursive: true, force: true });
});

test('lists assigned work, renders its pinned artifact, and commits a single replayable answer', async () => {
  const api = await harness.request('/api/openapi.json');
  expect(api.status).toBe(200);
  expect(await api.json()).toMatchObject({
    paths: {
      '/api/workbench/decisions': { get: { operationId: 'listWorkbenchDecisions' } },
      '/api/workbench/decisions/{id}/answer': { post: { operationId: 'answerWorkbenchDecision' } },
    },
  });
  expect(await harness.call('ada', 'GET', queue)).toEqual({
    status: 200,
    body: { decisions: [current] },
  });
  const artifact = `${detail}/${current.requestVersion}/artifacts/plan`;
  expect((await harness.respond('ada', 'GET', artifact)).headers.get('cache-control')).toBe(
    'private, no-store',
  );
  writeFileSync(join(source, 'plan.md'), '# Changed at the branch tip\n');
  commit(source, 'Update plan text');
  git(source, 'push', bare, 'main');
  expect(await harness.call('ada', 'GET', artifact)).toEqual({
    status: 200,
    body: { id: 'plan', title: 'Import plan', format: 'markdown', content: '# Import plan\n' },
  });
  const fullPlan = await harness.call(
    'ada',
    'GET',
    `${detail}/${current.requestVersion}/artifacts/long-plan`,
  );
  expect(fullPlan).toMatchObject({ status: 200, body: { content: longPlan } });
  for (const stranger of ['other', 'foreign']) {
    expect(await harness.call(stranger, 'GET', queue)).toEqual({
      status: 200,
      body: { decisions: [] },
    });
    expect((await harness.call(stranger, 'GET', detail)).status).toBe(404);
    expect((await harness.call(stranger, 'GET', artifact)).status).toBe(404);
    expect((await harness.call(stranger, 'POST', answer, submission())).status).toBe(404);
  }
  expect((await harness.request(detail)).status).toBe(401);
  expect((await harness.call('ada', 'GET', `${queue}/invalid.id`)).status).toBe(400);
  expect(
    (await harness.call('ada', 'POST', answer, { ...submission(), actorId: 'forged' })).status,
  ).toBe(400);
  const chosen = await harness.call('ada', 'POST', answer, submission());
  expect(chosen.status).toBe(200);
  expect(decision.assert(chosen.body).answer).toEqual({
    ...submission(),
    version: 1,
    actorId: harness.userId('ada'),
    answeredAt: '2026-12-15T12:00:00.000Z',
  });
  const committed = git(bare, 'rev-parse', 'main');
  expect(JSON.parse(git(bare, 'show', `main:${answerFile}`))).toEqual(
    decision.assert(chosen.body).answer,
  );
  expect(await harness.call('ada', 'POST', answer, submission())).toEqual(chosen);
  expect(git(bare, 'rev-parse', 'main')).toBe(committed);
  expect(await harness.call('ada', 'GET', queue)).toEqual({ status: 200, body: { decisions: [] } });
  const reopened = new GitWorkbenchRecords({ directory: bare, branch: 'main' }, () => new Date());
  expect(
    await reopened.read(
      { organizationId: 'org-a', accountId: harness.userId('ada') },
      'import-scope',
    ),
  ).toEqual(decision.assert(chosen.body));
});

test('rejects a changed request version and admits only one concurrent answer', async () => {
  writeFileSync(
    join(source, requestFile),
    JSON.stringify({ ...current.request, impact: 'Changes one step.' }),
  );
  const revisedHead = commit(source, 'Revise pending decision');
  git(source, 'push', bare, 'main');
  expect((await harness.call('ada', 'POST', answer, submission())).status).toBe(409);
  expect(
    (await harness.call('ada', 'GET', `${detail}/${current.requestVersion}/artifacts/plan`)).status,
  ).toBe(409);
  expect(git(bare, 'rev-parse', 'main')).toBe(revisedHead);
  current = decision.assert((await harness.call('ada', 'GET', detail)).body);
  expect(
    (await harness.call('ada', 'POST', answer, { ...submission(), optionId: 'missing' })).status,
  ).toBe(400);
  const replies = await Promise.all([
    harness.call('ada', 'POST', answer, submission()),
    harness.call('ada', 'POST', answer, {
      ...submission(),
      optionId: 'all',
      submissionId: 'answer-two',
    }),
  ]);
  expect(replies.map(({ status }) => status).sort()).toEqual([200, 409]);
  expect(git(bare, 'rev-parse', 'main^')).toBe(revisedHead);
});

function submission() {
  return {
    requestVersion: current.requestVersion,
    submissionId: 'answer-one',
    optionId: 'recent',
    rationale: 'The pilot needs a bounded import.',
  };
}
