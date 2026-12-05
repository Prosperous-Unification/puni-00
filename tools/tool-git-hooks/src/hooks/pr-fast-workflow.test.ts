import { delimiter, dirname } from 'node:path';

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
        steps: {
          name?: string;
          run?: string;
          if?: string;
          env?: Record<string, string>;
          'continue-on-error'?: boolean;
        }[];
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
  const corpus = job.steps.find((step) => step.name === 'Routine corpus version');
  expect(corpus?.if).toBe(
    "${{ github.event_name == 'pull_request' || github.event_name == 'push' }}",
  );
  expect(corpus?.env?.['PUSH_BEFORE']).toBe('${{ github.event.before }}');
  expect(corpus?.run).toContain('bun run tools/tool-git-hooks/src/hooks/corpus-version-base.ts');
});

test('routine main smoke routing preserves dispatches, schedules, and merge groups', async () => {
  const workflow = Bun.YAML.parse(
    await Bun.file(new URL('../../../../.github/workflows/ci.yml', import.meta.url)).text(),
  ) as {
    on: { push: { branches: string[] } };
    jobs: Partial<Record<'p10' | 'gate_mode' | 'gate' | 'pixels', { if?: string }>>;
  };
  const integration =
    "(vars.PUNI_CI_P10_ONLY != 'true' || github.event_name != 'pull_request') && " +
    "(vars.PUNI_CI_MAIN_P10_ONLY != 'true' || github.event_name != 'push')";
  expect(workflow.on.push.branches).toEqual(['main']);
  expect(workflow.jobs.p10?.if).toBeUndefined();
  expect(workflow.jobs.gate_mode?.if).toBe('${{ ' + integration + ' }}');
  for (const name of ['gate', 'pixels'] as const) {
    expect(workflow.jobs[name]?.if, name).toBe('${{ always() && ' + integration + ' }}');
  }
});

test('only a complete main p30 execution can publish full release evidence', async () => {
  const workflow = Bun.YAML.parse(
    await Bun.file(new URL('../../../../.github/workflows/ci.yml', import.meta.url)).text(),
  ) as {
    'run-name'?: string;
    jobs: {
      p30_evidence?: {
        name: string;
        if: string;
        needs: string[];
        steps: { name?: string; run?: string; env?: Record<string, string> }[];
      };
    };
  };
  expect(workflow['run-name']).toBe(
    "${{ (github.event_name == 'schedule' || (github.event_name == 'workflow_dispatch' && inputs.scope == 'p30')) && 'PUNI p30 full validation' || 'PUNI CI' }}",
  );
  const evidence = workflow.jobs.p30_evidence;
  if (evidence === undefined) throw new Error('p30 evidence job is missing');
  expect(evidence.name).toBe('p30 full evidence');
  expect(evidence.if).toBe(
    "${{ always() && github.ref == 'refs/heads/main' && (github.event_name == 'schedule' || (github.event_name == 'workflow_dispatch' && inputs.scope == 'p30')) }}",
  );
  expect(evidence.needs).toEqual(['gate_mode', 'gate', 'pixels']);
  const step = evidence.steps.find(({ name }) => name === 'Require completed full validation');
  const script = step?.run;
  if (script === undefined) throw new Error('p30 evidence has no validation script');
  expect(step?.env).toEqual({
    EVENT_NAME: '${{ github.event_name }}',
    DISPATCH_SCOPE: '${{ inputs.scope }}',
    MODE: '${{ needs.gate_mode.outputs.mode }}',
    MODE_RESULT: '${{ needs.gate_mode.result }}',
    GATE_RESULT: '${{ needs.gate.result }}',
    PIXELS_RESULT: '${{ needs.pixels.result }}',
  });
  const full = {
    EVENT_NAME: 'workflow_dispatch',
    DISPATCH_SCOPE: 'p30',
    GITHUB_REF: 'refs/heads/main',
    MODE: 'full',
    MODE_RESULT: 'success',
    GATE_RESULT: 'success',
    PIXELS_RESULT: 'success',
  };
  const run = (override: Partial<typeof full> = {}) =>
    Bun.spawnSync(['bash', '-c', script], {
      env: {
        PATH: dirname(process.execPath) + delimiter + (process.env['PATH'] ?? ''),
        ...full,
        ...override,
      },
      stdout: 'pipe',
      stderr: 'pipe',
    });
  expect(run().exitCode).toBe(0);
  expect(run({ EVENT_NAME: 'schedule', DISPATCH_SCOPE: '' }).exitCode).toBe(0);
  for (const fault of [
    { EVENT_NAME: 'push' },
    { DISPATCH_SCOPE: 'p20' },
    { GITHUB_REF: 'refs/heads/side' },
    { MODE: 'affected' },
    { MODE_RESULT: 'failure' },
    { GATE_RESULT: 'skipped' },
    { PIXELS_RESULT: 'cancelled' },
  ])
    expect(run(fault).exitCode, JSON.stringify(fault)).toBe(1);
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
