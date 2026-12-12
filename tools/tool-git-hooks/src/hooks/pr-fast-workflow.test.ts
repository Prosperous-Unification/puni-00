import { mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { delimiter, dirname, join } from 'node:path';

import { scratchSync } from '@tools/test-scratch';
import { expect, test } from 'bun:test';

import { assertSmokeCases } from './pr-functional-smoke';

test('every CI event requires p10 target selection and execution, and schedules p30 daily', async () => {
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
  const smoke = job.steps.find((step) => step.name === 'Run p10 targets');
  expect(smoke?.run).toBe('bun run tools/tool-git-hooks/src/hooks/p10-selection.ts');
  expect(smoke?.if).toBeUndefined();
  expect(smoke?.['continue-on-error']).toBeUndefined();
  expect(smoke?.env?.['MERGE_GROUP_HEAD_SHA']).toBe('${{ github.event.merge_group.head_sha }}');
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

test('Step smoke requires both contract files and each named case from its own file', () => {
  const root = scratchSync('p10-step-contracts-');
  const domain = join(root, 'libs/wbs/domain/domain/src/step-catalogue/resolve-steps.test.ts');
  const backend = join(root, 'apps/wbs/be-01/src/service/replay-orchestrator.test.ts');
  const catalogue = join(
    root,
    'apps/wbs/be-01/src/controller/current-global-step-catalogue.controller.db.test.ts',
  );
  const mountedImport = join(
    root,
    'apps/wbs/be-01/src/controller/catalogue-import.controller.db.test.ts',
  );
  const sourceImport = join(
    root,
    'libs/wbs/adapters/store-sqlite/src/testing/catalogue-import.test.ts',
  );
  const manifest =
    'current global catalogue HTTP project manifest follows actual empty-project revision and ordered binding changes';
  const orderedRefusal =
    'mounted import rejects malformed definition flags and groups unknown codes without writes';
  const authority =
    'mounted import requires project settings for definition and binding, but reuse needs no extra edit grant';
  const sourceCases = [
    'actual SQLite catalogue import values',
    'actual SQLite catalogue import own-cycle',
    'actual SQLite catalogue import own-acyclic',
    'actual SQLite catalogue import legacy-graph-fault',
  ];
  const slicing = join(root, 'libs/wbs/application/core/src/service/per-leaf-slices.test.ts');
  const sliceCases = [
    'current slices follow each leaf order and keep a zero-step boundary',
    'current slicing refuses a missing required leaf inventory',
    'current slicing refuses unestimated step identities outside package policies',
    'current slicing refuses repeated identities within a leaf',
    'current slicing refuses a package-owned estimate outside its leaf resolution',
    'Fast and solver request share mixed descendant edges and zero-step boundaries',
    'holding every matching descendant suppresses that constraint without hiding its authored input',
    'held reduction does not hide a selector with no original matching descendants',
    'held reduction refuses a missing descendant owner instead of dropping an invalid constraint',
    'held reduction keeps remaining matching descendants as constraints',
    'held reduction refuses absent descendant slices even when another descendant matches',
  ];
  const memoryBirth = join(
    root,
    'libs/wbs/adapters/store-memory/src/testing/current-birth-response.test.ts',
  );
  const sqliteBirth = join(
    root,
    'libs/wbs/adapters/store-sqlite/src/testing/current-birth-response.db.test.ts',
  );
  const combinedBirth = join(
    root,
    'libs/wbs/adapters/store-sqlite/src/testing/current-project-birth.db.test.ts',
  );
  const emptyBirth =
    'current SQLite service birth returns actual catalogue steps (catalogue=false)';
  const sqliteBirthCases = [
    emptyBirth,
    'current SQLite service birth returns actual catalogue steps (catalogue=true)',
    'current SQLite service birth preserves its reply across an actual later catalogue rename',
  ];
  const writeCases = (file: string, names: string[], extra = '') => {
    writeFileSync(
      file,
      "import { test } from 'bun:test';" +
        names.map((name) => `test(${JSON.stringify(name)}, () => {});`).join('') +
        extra,
    );
  };
  const script = join(import.meta.dir, 'pr-functional-smoke.ts');
  const run = () =>
    Bun.spawnSync([process.execPath, script, 'steps'], {
      cwd: root,
      stdout: 'pipe',
      stderr: 'pipe',
    });
  try {
    for (const file of [
      domain,
      backend,
      catalogue,
      mountedImport,
      sourceImport,
      slicing,
      memoryBirth,
      sqliteBirth,
      combinedBirth,
    ])
      mkdirSync(dirname(file), { recursive: true });
    writeCases(domain, ['step identity']);
    writeCases(backend, ['step identity']);
    writeCases(
      catalogue,
      [manifest],
      "test('unrelated catalogue case', () => { throw new Error('filter lost'); });",
    );
    writeCases(mountedImport, [orderedRefusal, authority]);
    writeCases(sourceImport, sourceCases);
    writeCases(slicing, sliceCases);
    writeCases(memoryBirth, [
      'current Memory service birth preserves its reply across an actual later catalogue rename',
    ]);
    writeCases(sqliteBirth, sqliteBirthCases);
    writeCases(combinedBirth, [
      'current combined project birth returns actual inherited organization steps and creator authority',
      'current combined project birth rolls back its entire owner when newborn explicit values disappear',
    ]);
    const complete = run();
    expect(complete.exitCode, complete.stderr.toString()).toBe(0);
    writeCases(
      sqliteBirth,
      sqliteBirthCases.slice(1),
      `test.skip(${JSON.stringify(emptyBirth)}, () => {});`,
    );
    const skippedEmptyBirth = run();
    expect(skippedEmptyBirth.exitCode).not.toBe(0);
    expect(skippedEmptyBirth.stderr.toString()).toContain(emptyBirth);
    writeCases(sqliteBirth, sqliteBirthCases);
    const [values, ...otherSourceCases] = sourceCases;
    writeCases(sourceImport, otherSourceCases, `test.skip(${JSON.stringify(values)}, () => {});`);
    const skippedValues = run();
    expect(skippedValues.exitCode).not.toBe(0);
    expect(skippedValues.stderr.toString()).toContain('Step catalogue smoke');
    writeCases(sourceImport, otherSourceCases);
    writeCases(mountedImport, [orderedRefusal, authority, values]);
    const wrongFile = run();
    expect(wrongFile.exitCode).not.toBe(0);
    expect(wrongFile.stderr.toString()).toContain('outside its expected file');
    writeCases(sourceImport, sourceCases);
    writeCases(mountedImport, [orderedRefusal, authority]);
    writeCases(backend, ['step identity'], "test.skip('missing check', () => {});");
    const skipped = run();
    expect(skipped.exitCode).not.toBe(0);
    expect(skipped.stderr.toString()).toContain('Step contracts');
    writeFileSync(backend, '');
    const empty = run();
    expect(empty.exitCode).not.toBe(0);
    expect(empty.stderr.toString()).toContain('Step contracts');
    rmSync(backend);
    expect(run().exitCode).not.toBe(0);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test('MCP refresh smoke validates the two named cases despite native filtered skips', () => {
  const root = scratchSync('p10-mcp-refresh-');
  const file = join(root, 'apps/wbs/mcp-01/src/oauth.test.ts');
  const script = join(import.meta.dir, 'pr-functional-smoke.ts');
  const positive =
    'renews the client at each refresh, so it outlives a lapsed family for re-authorization';
  const negative = 'renews a client only on a successful refresh';
  const run = (definitions: string) => {
    writeFileSync(file, "import { test } from 'bun:test';\n" + definitions);
    return Bun.spawnSync([process.execPath, script, 'mcp-refresh'], {
      cwd: root,
      stdout: 'pipe',
      stderr: 'pipe',
    });
  };
  try {
    mkdirSync(dirname(file), { recursive: true });
    const first = "test('" + positive + "', () => {});\n";
    const second = "test('" + negative + "', () => {});\n";
    const filtered = "test('another OAuth test', () => { throw new Error('filter lost'); });\n";
    const complete = run(first + second + filtered);
    expect(complete.exitCode, complete.stderr.toString()).toBe(0);
    for (const fault of [
      first,
      first + second.replace('test(', 'test.skip('),
      first + second + second,
      first + second + "test('" + positive + " extra', () => {});",
    ]) {
      const response = run(fault);
      expect(response.exitCode).not.toBe(0);
      expect(response.stderr.toString()).toContain('MCP refresh smoke');
    }
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test('Performance smoke runs the named Devsync case with private scratch and refuses a skip', () => {
  const root = scratchSync('p10-performance-');
  const file = join(root, 'tools/tool-devsync/src/performance-level.test.ts');
  const preload = join(root, 'tools/test/scratch/preload.ts');
  const script = join(import.meta.dir, 'pr-functional-smoke.ts');
  const name =
    'passes one exact selection environment to child setup, services, discovery and execution despite mutation and descriptor overrides';
  const run = (definition: string) => {
    writeFileSync(file, `import { expect, test } from 'bun:test';\n${definition}`);
    return Bun.spawnSync([process.execPath, script, 'performance'], {
      cwd: root,
      stdout: 'pipe',
      stderr: 'pipe',
    });
  };
  try {
    mkdirSync(dirname(file), { recursive: true });
    mkdirSync(dirname(preload), { recursive: true });
    writeFileSync(preload, '');
    const passing = `test(${JSON.stringify(name)}, () => {
      expect(process.env.TMPDIR).toContain('/puni-functional-smoke-');
    });`;
    const complete = run(passing + "test('unrelated case', () => { throw Error('unexpected'); });");
    expect(complete.exitCode, complete.stderr.toString()).toBe(0);
    const skipped = run(passing.replace('test(', 'test.skip('));
    expect(skipped.exitCode).not.toBe(0);
    expect(skipped.stderr.toString()).toContain('Performance smoke did not pass');
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test('Kubernetes schema smoke runs the named cases with private scratch and refuses a skip', () => {
  const root = scratchSync('p10-k8s-schema-');
  const file = join(root, 'tools/tool-deploy/src/k8s/execute-adapter.test.ts');
  const preload = join(root, 'tools/test/scratch/preload.ts');
  const script = join(import.meta.dir, 'pr-functional-smoke.ts');
  const seed =
    'requires the explicit catalogue owner for a new k3s fixture before ordinary migration';
  const rollback = 'migrates, captures a verified snapshot and rolls back to the captured baseline';
  const run = (mode: 'test' | 'test.skip') => {
    writeFileSync(
      file,
      `import { expect, test } from 'bun:test';
      test(${JSON.stringify(seed)}, () => {
        expect(process.env.TMPDIR).toContain('/puni-functional-smoke-');
      });
      ${mode}(${JSON.stringify(rollback)}, () => {});`,
    );
    return Bun.spawnSync([process.execPath, script, 'schema'], {
      cwd: root,
      stdout: 'pipe',
      stderr: 'pipe',
    });
  };
  try {
    mkdirSync(dirname(file), { recursive: true });
    mkdirSync(dirname(preload), { recursive: true });
    writeFileSync(preload, '');
    const complete = run('test');
    expect(complete.exitCode, complete.stderr.toString()).toBe(0);
    const skipped = run('test.skip');
    expect(skipped.exitCode).not.toBe(0);
    expect(skipped.stderr.toString()).toContain('Kubernetes schema smoke did not pass');
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});
