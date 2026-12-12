import { resolve } from 'node:path';

import { expect, test } from 'bun:test';

import { readSelectionGraph } from './ci-runtime-selection';
import { runSmokeTargets, selectSmokeTargets, smokeBase, smokePaths } from './p10-selection';

test('actual Nx selects frontend smoke, follows backend dependence into Chromium, refuses unrelated changes and missing inventory', async () => {
  const {
    graph,
    nxJson: nx,
    packageJson: pkg,
  } = await readSelectionGraph(resolve(import.meta.dir, '../../../..'));
  const select = (path: string) => selectSmokeTargets(graph, [path], nx, pkg);
  for (const [owner, target, command] of [
    [
      'tool-remote-scripts',
      'p10-exec',
      'bun run tools/tool-git-hooks/src/hooks/pr-functional-smoke.ts remote-exec',
    ],
    [
      'tool-devsync',
      'p10-performance',
      'bun run tools/tool-git-hooks/src/hooks/pr-functional-smoke.ts performance',
    ],
    [
      'tool-deploy',
      'p10-schema',
      'bun run tools/tool-git-hooks/src/hooks/pr-functional-smoke.ts schema',
    ],
    ['wbs-be-01', 'p10-http', 'bun run tools/tool-git-hooks/src/hooks/pr-functional-smoke.ts http'],
    [
      'wbs-fe-01',
      'p10-browser',
      'bun run tools/tool-git-hooks/src/hooks/pr-functional-smoke.ts browser',
    ],
    [
      'wbs-mcp-01',
      'p10-refresh',
      'bun run tools/tool-git-hooks/src/hooks/pr-functional-smoke.ts mcp-refresh',
    ],
    [
      'wbs-be-01',
      'p10-steps',
      'bun run tools/tool-git-hooks/src/hooks/pr-functional-smoke.ts steps',
    ],
    [
      'twilight-burokrat',
      'p10-catalogue',
      'bun run apps/twilight-structure/twilight-burokrat/cli/src/architecture/job-catalogue-smoke.ts',
    ],
  ]) {
    expect(graph.nodes[owner].data.targets?.[target]).toMatchObject({
      cache: false,
      metadata: { priority: 'p10', smoke: true },
      executor: 'nx:run-commands',
      options: { command },
    });
  }
  for (const path of [
    'tools/tool-remote-scripts/src/lib/dependency-participant-opener.model.ts',
    'tools/tool-remote-scripts/src/lib/dependency-product-process-model.model.ts',
    'tools/tool-remote-scripts/src/lib/docker-exec.test.ts',
  ])
    expect(await select(path)).toEqual([
      'tool-remote-scripts:p10-exec',
      'tool-devsync:p10-performance',
      'tool-deploy:p10-schema',
    ]);
  expect(
    await selectSmokeTargets(
      graph,
      [
        'tools/tool-remote-scripts/src/lib/dependency-participant-opener.model.ts',
        'tools/tool-remote-scripts/src/lib/dependency-product-process-model.model.ts',
        'openspec/changes/dash-host-jobs/verify.md',
      ],
      nx,
      pkg,
    ),
  ).toEqual([
    'tool-remote-scripts:p10-exec',
    'tool-devsync:p10-performance',
    'tool-deploy:p10-schema',
  ]);
  expect(await select('apps/wbs/fe-01/src/main.tsx')).toEqual(['wbs-fe-01:p10-browser']);
  expect(await select('infra/jobs/catalogue.json')).toEqual(['twilight-burokrat:p10-catalogue']);
  expect(await select('openspec/changes/wbs-work-packages/design.md')).toEqual([
    'tool-rename-work-package:p10-rename',
    'wbs-store-sqlite:p10-rename-migration',
  ]);
  expect(
    await select('openspec/changes/wbs-work-packages/fixtures/schema-exceptions.json'),
  ).toEqual(['wbs-store-sqlite:p10-rename-migration']);
  expect(graph.nodes['tool-rename-work-package'].data.targets?.['p10-rename']).toMatchObject({
    executor: 'nx:noop',
    dependsOn: ['test', { projects: ['tool-git-hooks'], target: 'test:window-lint' }],
  });
  expect(await select('openspec/changes/wbs-step-catalogue/specs/step-catalogue/spec.md')).toEqual([
    'wbs-be-01:p10-steps',
  ]);
  expect(await select('openspec/changes/observability-environment-parity/design.md')).toEqual([
    'tool-fleet:p10-velero-policy',
  ]);
  for (const environment of ['local', 'production']) {
    expect(await select(`infra/platform/backup/velero/${environment}/velero.yaml`)).toContain(
      'tool-fleet:p10-velero-policy',
    );
  }
  for (const path of [
    '.agents/skills/openspec-apply-change/agents/openai.yaml',
    '.agents/skills/source-command-opsx-apply/agents/openai.yaml',
    '.claude/skills/openspec-apply-change/SKILL.md',
    '.claude/commands/opsx/apply.md',
    'tools/tool-workflows/src/generate.ts',
  ]) {
    expect(await select(path)).toContain('tool-workflows:check');
  }
  expect(await select('experiments/instruction-audit/revision-reviews.mjs')).toEqual([
    'tool-git-hooks:p10-audit-revision-ledgers',
  ]);
  for (const path of [
    'openspec/config.yaml',
    'openspec/config.yml',
    'tools/tool-git-hooks/src/hooks/intent-cap.ts',
  ]) {
    expect(await select(path)).toContain('tool-git-hooks:p10-intent-cap');
  }
  expect(await select('tools/tool-devsync/src/performance-level.test.ts')).toEqual([
    'tool-devsync:p10-performance',
    'tool-deploy:p10-schema',
  ]);
  expect(await select('tools/tool-deploy/src/k8s/execute-adapter.test.ts')).toEqual([
    'tool-deploy:p10-schema',
  ]);
  expect(
    await select(
      'apps/wbs/be-01/drizzle/20261206120000_add_organization_audit_vocabulary/down.sql',
    ),
  ).toContain('tool-deploy:p10-schema');
  expect(
    await select('apps/twilight-structure/twilight-dash/cli/src/test-levels/performance.ts'),
  ).toContain('tool-devsync:p10-performance');
  expect(await select('apps/wbs/be-01/src/service/replay-orchestrator.ts')).toEqual([
    'wbs-be-01:p10-http',
    'wbs-fe-01:p10-browser',
    'wbs-be-01:p10-steps',
    'wbs-mcp-01:p10-refresh',
    'wbs-mcp-01:p10-workflow-budget',
    'tool-remote-scripts:p10-exec',
    'tool-devsync:p10-performance',
    'tool-deploy:p10-schema',
  ]);
  for (const path of [
    'infra/ansible/tests/node-roles.test.ts',
    'infra/ansible/tasks/fresh-connection.yml',
    'infra/access/policy.hujson',
    'openspec/changes/separate-node-roles/tasks.md',
  ]) {
    expect(await select(path)).toEqual(['tool-fleet:p10-node-roles']);
  }
  for (const path of [
    'infra/fleet/desired.yaml',
    'infra/platform/observability/production/otlp-ingress.yaml',
    'deploy/k8s/wbs/base/backend.yaml',
    'bin/heavy-lock-lib.sh',
    'tools/test/scratch/preload.ts',
  ]) {
    expect(await select(path)).toContain('tool-fleet:p10-node-roles');
  }
  expect(
    await select('openspec/changes/cross-project-dependencies/specs/project-addresses/spec.md'),
  ).toEqual(['wbs-store-sqlite:p10-address-evidence']);
  expect(
    await select('libs/wbs/adapters/store-sqlite/src/work-package-abbreviation-sql.ts'),
  ).toContain('wbs-store-sqlite:p10-address-evidence');
  const full = await selectSmokeTargets(graph, null, nx, pkg);
  expect([...full].sort()).toEqual(
    [
      'wbs-be-01:p10-http',
      'wbs-fe-01:p10-browser',
      'wbs-be-01:p10-steps',
      'twilight-burokrat:p10-catalogue',
      'twilight-burokrat:p10-architecture-report',
      'wbs-mcp-01:p10-refresh',
      'wbs-mcp-01:p10-workflow-budget',
      'tool-remote-scripts:p10-exec',
      'tool-devsync:p10-performance',
      'tool-deploy:p10-schema',
      'tool-git-hooks:p20-affected-policy',
      'wbs-contracts:p10-wire',
      'tool-fleet:p10-node-roles',
      'tool-fleet:p10-velero-policy',
      'tool-rename-work-package:p10-rename',
      'wbs-store-sqlite:p10-address-evidence',
      'wbs-store-sqlite:p10-rename-migration',
      'tool-git-hooks:p10-audit-revision-ledgers',
      'tool-git-hooks:p10-intent-cap',
      'tool-workflows:check',
    ].sort(),
  );
  for (const path of [
    'apps/wbs/mcp-01/src/oauth.ts',
    'apps/wbs/mcp-01/src/oauth.test.ts',
    'apps/wbs/mcp-01/src/session-store.ts',
    'apps/wbs/mcp-01/workflow-progress-budget.json',
  ])
    expect(await select(path)).toEqual([
      'wbs-mcp-01:p10-refresh',
      'wbs-mcp-01:p10-workflow-budget',
    ]);
  for (const path of [
    'openspec/changes/mcp-oauth-client-persistence/specs/mcp-session/spec.md',
    'openspec/changes/mcp-oauth-client-persistence/verify.md',
  ])
    expect(await select(path)).toEqual(['wbs-mcp-01:p10-refresh']);
  expect(graph.nodes['wbs-mcp-01'].data.targets?.['p10-workflow-budget']).toMatchObject({
    cache: true,
    metadata: { priority: 'p10', smoke: true },
    options: {
      command: 'bun run tools/tool-git-hooks/src/hooks/pr-functional-smoke.ts mcp-workflow-budget',
    },
  });
  for (const path of [
    'openspec/changes/dual-optimized-scheduler/design.md',
    'openspec/changes/dual-optimized-scheduler/specs/scheduler-optimization/spec.md',
    'openspec/changes/dual-optimized-scheduler/tasks.md',
  ]) {
    expect(await select(path)).toEqual(['wbs-contracts:p10-wire']);
  }
  expect(await select('libs/wbs/domain/contracts/solver/solver-wire.v5.json')).toContain(
    'wbs-contracts:p10-wire',
  );
  const tags = structuredClone(graph);
  const tag = tags.nodes['wbs-be-01'].data.targets?.['p10-http'];
  if (tag === undefined) throw new Error('Missing HTTP fixture target');
  tag.metadata = { priority: 'p10', smoke: false };
  expect(await selectSmokeTargets(tags, null, nx, pkg)).not.toContain('wbs-be-01:p10-http');
  tag.metadata = { priority: 'p20', smoke: true };
  expect(await selectSmokeTargets(tags, null, nx, pkg)).toContain('wbs-be-01:p10-http');
  const extraSmoke = {
    executor: 'nx:run-commands',
    metadata: { priority: 'p30', smoke: true },
  };
  const taggedTargets = tags.nodes['wbs-be-01'].data.targets;
  if (taggedTargets === undefined) throw new Error('Missing backend fixture targets');
  taggedTargets['p30-extra-smoke'] = extraSmoke;
  expect(await selectSmokeTargets(tags, null, nx, pkg)).toContain('wbs-be-01:p30-extra-smoke');
  expect(await select('.github/workflows/ci.yml')).toEqual(
    full.filter((id) => id !== 'tool-git-hooks:p20-affected-policy'),
  );
  expect(await select('libs/wbs/domain/domain/src/step-catalogue/resolve-steps.ts')).toEqual([
    'wbs-be-01:p10-http',
    'wbs-fe-01:p10-browser',
    'wbs-be-01:p10-steps',
    'wbs-mcp-01:p10-refresh',
    'wbs-mcp-01:p10-workflow-budget',
    'tool-remote-scripts:p10-exec',
    'tool-devsync:p10-performance',
    'tool-deploy:p10-schema',
    'wbs-store-sqlite:p10-address-evidence',
    'wbs-store-sqlite:p10-rename-migration',
    'wbs-contracts:p10-wire',
  ]);
  expect(await select('tools/dev/setup.ts')).toContain('wbs-fe-01:p10-browser');
  expect(await select('apps/wbs/gw-01/src/main.ts')).toContain('wbs-fe-01:p10-browser');
  expect(selectSmokeTargets(graph, [], nx, pkg)).rejects.toThrow('No affected p10 target');
  for (const change of [
    'observability-environment-parity',
    'bound-registry-storage',
    'cross-project-dependencies',
  ]) {
    expect(await select(`openspec/changes/${change}/verify.md`)).toEqual([
      'tool-git-hooks:p10-audit-revision-ledgers',
    ]);
  }
  expect((await select('openspec/changes/test-axes/verify.md')).sort()).toEqual([
    'tool-git-hooks:p10-audit-revision-ledgers',
    'twilight-burokrat:p10-architecture-report',
  ]);
  expect(
    await select('apps/twilight-structure/twilight-burokrat/cli/src/architecture-level.ts'),
  ).toContain('twilight-burokrat:p10-architecture-report');
  expect(await select('openspec/changes/automatic-trusted-activation/verify.md')).toContain(
    'tool-git-hooks:p10-audit-revision-ledgers',
  );
  expect(select('docs/findings/unrelated.md')).rejects.toThrow('No affected p10 target');
  const malformed = structuredClone(graph);
  Object.assign(malformed.nodes['wbs-be-01'].data.targets!['p10-http'], { inputs: null });
  expect(selectSmokeTargets(malformed, null, nx, pkg)).rejects.toThrow('project graph wbs-be-01');
  for (const app of ['be-01', 'gw-01', 'fe-01', 'mcp-01']) {
    expect(await select('apps/wbs/' + app + '/.env.example')).toContain('wbs-fe-01:p10-browser');
  }
  const backend = graph.nodes['wbs-be-01'];
  const targets = { ...backend.data.targets };
  delete targets['p10-http'];
  const broken = {
    ...graph,
    nodes: { ...graph.nodes, 'wbs-be-01': { ...backend, data: { ...backend.data, targets } } },
  };
  expect(selectSmokeTargets(broken, null, nx, pkg)).rejects.toThrow('wbs-be-01:p10-http');
  const extra = {
    ...graph,
    nodes: {
      ...graph.nodes,
      'wbs-be-01': {
        ...backend,
        data: {
          ...backend.data,
          targets: {
            ...backend.data.targets,
            'p10-new': { executor: 'nx:run-commands', options: { command: 'bun --version' } },
          },
        },
      },
    },
  };
  expect(selectSmokeTargets(extra, null, nx, pkg)).rejects.toThrow('wbs-be-01:p10-new');
});

test('uses immutable event ranges and reserves comparisons without a base for p30', () => {
  const base = 'a'.repeat(40);
  const head = 'b'.repeat(40);
  expect(smokeBase({ EVENT_NAME: 'schedule' })).toBeNull();
  expect(smokeBase({ EVENT_NAME: 'workflow_dispatch', CI_DISPATCH_SCOPE: 'p30' })).toBeNull();
  expect(smokeBase({ EVENT_NAME: 'push', PUSH_BEFORE: base })).toBe(base);
  expect(
    smokeBase({
      EVENT_NAME: 'merge_group',
      MERGE_GROUP_BASE_SHA: base,
      MERGE_GROUP_HEAD_SHA: head,
      GITHUB_SHA: head,
    }),
  ).toBe(base);
  expect(() =>
    smokeBase({
      EVENT_NAME: 'merge_group',
      MERGE_GROUP_BASE_SHA: base,
      MERGE_GROUP_HEAD_SHA: base,
      GITHUB_SHA: head,
    }),
  ).toThrow('Merge group head');
  expect(() => smokeBase({ EVENT_NAME: 'push', PUSH_BEFORE: 'HEAD^' })).toThrow();
  expect(() =>
    smokeBase({
      EVENT_NAME: 'workflow_dispatch',
      CI_DISPATCH_SCOPE: 'p20',
      DISPATCH_BASE_REF: 'origin/main',
    }),
  ).toThrow('DISPATCH_BASE_REF');
  expect(() => smokeBase({ EVENT_NAME: 'workflow_dispatch', CI_DISPATCH_SCOPE: 'p200' })).toThrow();
  expect(() => smokeBase({ EVENT_NAME: 'pull_request' })).toThrow('GITHUB_SHA');
  expect(() => smokeBase({ EVENT_NAME: 'unknown' })).toThrow();
});

test('deleting or renaming an old owner widens even when another changed path selects Chromium', () => {
  const frontend = {
    status: 'M',
    oldMode: '100644',
    newMode: '100644',
    oldPath: 'apps/wbs/fe-01/a.ts',
    newPath: 'apps/wbs/fe-01/a.ts',
  };
  expect(smokePaths([frontend])).toEqual(['apps/wbs/fe-01/a.ts']);
  expect(
    smokePaths([frontend, { ...frontend, status: 'D', oldPath: 'former/location', newPath: null }]),
  ).toBeNull();
  expect(
    smokePaths([frontend, { ...frontend, status: 'R', oldPath: 'former/location' }]),
  ).toBeNull();
});

test('runs only selected targets, installs Chromium when selected, and propagates an actual command failure', async () => {
  const commands: string[][] = [];
  const observe = (command: string[]) => {
    commands.push(command);
    return Promise.resolve();
  };
  await runSmokeTargets(['wbs-be-01:p10-http'], observe);
  expect(commands).toEqual([[process.execPath, 'x', 'nx', 'run', 'wbs-be-01:p10-http']]);
  commands.length = 0;
  await runSmokeTargets(['wbs-fe-01:p10-browser'], observe);
  expect(commands).toEqual([
    [process.execPath, 'x', 'playwright', 'install', '--with-deps', 'chromium'],
    [process.execPath, 'x', 'nx', 'run', 'wbs-fe-01:p10-browser'],
  ]);
  expect(runSmokeTargets([], observe)).rejects.toThrow('No p10 execution');
  expect(runSmokeTargets(['p10-test-does-not-exist'])).rejects.toThrow('exited');
});
