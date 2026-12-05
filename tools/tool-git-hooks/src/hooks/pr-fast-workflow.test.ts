import { expect, test } from 'bun:test';

import { assertSmokeCases } from './pr-functional-smoke';

test('the fast workflow runs functional smoke for every CI event and schedules p30 daily', async () => {
  const workflow = Bun.YAML.parse(
    await Bun.file(new URL('../../../../.github/workflows/ci.yml', import.meta.url)).text(),
  ) as {
    on: { schedule: { cron: string }[]; pull_request: unknown; workflow_dispatch: unknown };
    jobs: {
      p10: {
        name: string;
        if?: string;
        steps: { name?: string; run?: string; if?: string; 'continue-on-error'?: boolean }[];
      };
    };
  };
  expect(workflow.on.schedule).toEqual([{ cron: '27 3 * * *' }]);
  expect(Object.keys(workflow.on)).toContain('pull_request');
  expect(Object.keys(workflow.on)).toContain('workflow_dispatch');
  const job = workflow.jobs.p10;
  expect(job.name).toBe('p10 smoke');
  expect(job.if).toBeUndefined();
  const smoke = job.steps.find((step: { name?: string }) => step.name === 'Functional smoke');
  if (smoke === undefined) throw new Error('Functional smoke step is missing');
  expect(smoke.run).toBe('bun run tools/tool-git-hooks/src/hooks/pr-functional-smoke.ts');
  expect(smoke.if).toBeUndefined();
  expect(smoke['continue-on-error']).toBeUndefined();
});

test('requires every expected functional case to pass once', () => {
  const expected = ['opens a package', 'imports a plan'];
  const passing = expected.map((name) => ({ name, outcome: 'passed' }));
  expect(() => {
    assertSmokeCases('browser', expected, passing);
  }).not.toThrow();
  expect(() => {
    assertSmokeCases('browser', expected, []);
  }).toThrow(/browser smoke/);
  expect(() => {
    assertSmokeCases('browser', expected, passing.slice(1));
  }).toThrow(/browser smoke/);
  expect(() => {
    assertSmokeCases('browser', expected, [passing[0], passing[0]]);
  }).toThrow(/browser smoke/);
  for (const outcome of ['failed', 'skipped']) {
    expect(() => {
      assertSmokeCases('browser', expected, [passing[0], { name: expected[1], outcome }]);
    }).toThrow(/browser smoke/);
  }
});
