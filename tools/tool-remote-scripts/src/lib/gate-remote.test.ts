import { stripVTControlCharacters } from 'node:util';

import { expect, test } from 'bun:test';
import { createProjectGraphAsync } from 'nx/src/project-graph/project-graph';

import { phases, verifyGatePlan } from '../../test/gate-plan';

test('Remote gate command refuses a present Caddy binary override before starting workers', () => {
  const head = 'a'.repeat(40);
  const script = new URL('../../test/gate-remote.ts', import.meta.url).pathname;
  const child = Bun.spawnSync([process.execPath, script, head], {
    env: {
      ...process.env,
      DASH_JOB_REMOTE_HEAD: head,
      DASH_JOB_ID: 'gate-job',
      DASH_JOB_REMOTE_SCOPE: '/admitted',
      TMPDIR: '/unreachable',
      MCP_CADDY_BINARY: '/bin/true',
    },
    stdout: 'pipe',
    stderr: 'pipe',
  });
  expect(child.exitCode).toBe(1);
  // Proof: forced CI color hid the text of the real Caddy refusal without normalization.
  expect(stripVTControlCharacters(child.stderr.toString())).toMatch(
    /^error: Remote gate requires the pinned Caddy container$/m,
  );
  expect(child.stdout.toString()).toBe('');
});

test('qualified gate steps refuse a legacy scope before reaching tool setup', () => {
  const script = new URL('../../../../bin/h2puni-gate-steps.sh', import.meta.url).pathname;
  const env: NodeJS.ProcessEnv = {
    ...process.env,
    DASH_JOB_REMOTE_SCOPE: '/legacy/remote',
    NODE_OPTIONS: '--max-old-space-size=256',
  };
  delete env['DASH_JOB_OVERLAP_LIMITS'];
  const child = Bun.spawnSync(['bash', script, import.meta.dir, 'a'.repeat(40)], {
    env,
    stdout: 'pipe',
    stderr: 'pipe',
  });
  expect(child.exitCode).toBe(64);
  expect(child.stderr.toString()).toContain('refresh the launcher for the Remote overlap layout');
});

test('qualified workspace phases preserve every Nx owner and reject missing or late prerequisites', async () => {
  const graph = await createProjectGraphAsync();
  const complete = Object.values(phases);
  expect(() => {
    verifyGatePlan(graph, complete);
  }).not.toThrow();

  expect(() => {
    verifyGatePlan(
      graph,
      complete.filter((phase) => phase !== phases.frontend),
    );
  }).toThrow('Missing workspace gate task wbs-fe-01:test');
  expect(() => {
    verifyGatePlan(graph, [...complete, phases.frontend]);
  }).toThrow('Repeated workspace gate task wbs-fe-01:test');
  const late = complete.filter((phase) => phase !== phases.prepare);
  expect(() => {
    verifyGatePlan(graph, [...late, phases.prepare]);
  }).toThrow(
    'Workspace gate task wbs-be-01:test requires wbs-be-01:prepare-mcp-document before it runs',
  );
  const noFrontendTest = structuredClone(graph);
  const frontendTargets = noFrontendTest.nodes['wbs-fe-01'].data.targets;
  if (!frontendTargets?.['test']) throw new Error('Missing frontend fixture target');
  delete frontendTargets['test'];
  expect(() => {
    verifyGatePlan(noFrontendTest, complete);
  }).toThrow('Missing required gate target wbs-fe-01:test');

  const noCaddyEdge = structuredClone(graph);
  const rest = noCaddyEdge.nodes['tool-remote-scripts'].data.targets?.['test:ci:rest'];
  if (!rest) throw new Error('Missing Remote rest fixture target');
  rest.dependsOn = ['^build'];
  expect(() => {
    verifyGatePlan(noCaddyEdge, complete);
  }).toThrow('Remote rest does not require Caddy');

  const altered = structuredClone(graph);
  const remote = altered.nodes['tool-remote-scripts'];
  const storage = remote.data.targets?.['test:ci:storage'];
  if (!storage) throw new Error('Missing canonical storage target');
  storage.dependsOn = [{ projects: ['tool-fleet'], target: 'test' }];
  expect(() => {
    verifyGatePlan(altered, complete);
  }).toThrow('Isolated Remote requires tool-fleet:test before concurrent tests');
});

test('late gate peers cannot depend on the other peer or an unplanned preparation task', async () => {
  const graph = await createProjectGraphAsync();
  for (const [project, target, prerequisite, required] of [
    ['tool-remote-scripts', 'test:ci:rest', 'twilight-dash', 'test'],
    ['twilight-dash', 'test', 'tool-remote-scripts', 'test:caddy'],
    ['tool-remote-scripts', 'test:ci:rest', 'tool-fleet', 'lint'],
    ['twilight-dash', 'test', 'wbs-core', 'typecheck'],
  ] as const) {
    const altered = structuredClone(graph);
    const task = altered.nodes[project].data.targets?.[target];
    if (!task) throw new Error('Missing late gate fixture target ' + project + ':' + target);
    task.dependsOn = [...(task.dependsOn ?? []), { projects: [prerequisite], target: required }];
    expect(() => {
      verifyGatePlan(altered);
    }).toThrow(
      `Late gate task ${project}:${target} requires ${prerequisite}:${required} before it runs`,
    );
  }
});

test('the late gate refuses a repeated Caddy owner, a live prerequisite, or an absent Twilight build', async () => {
  const graph = await createProjectGraphAsync();
  const repeated = structuredClone(graph);
  const fleetTest = repeated.nodes['tool-fleet'].data.targets?.['test'];
  if (!fleetTest) throw new Error('Missing Fleet fixture test');
  fleetTest.dependsOn = [
    ...(fleetTest.dependsOn ?? []),
    { projects: ['tool-remote-scripts'], target: 'test:caddy' },
  ];
  expect(() => {
    verifyGatePlan(repeated);
  }).toThrow('Repeated late gate task tool-remote-scripts:test:caddy');
  const concurrent = structuredClone(graph);
  const check = concurrent.nodes['tool-fleet'].data.targets?.['lint'];
  if (!check) throw new Error('Missing Fleet fixture lint');
  check.dependsOn = [
    ...(check.dependsOn ?? []),
    { projects: ['tool-remote-scripts'], target: 'test:caddy' },
  ];
  expect(() => {
    verifyGatePlan(concurrent);
  }).toThrow('Repeated late gate task tool-remote-scripts:test:caddy');

  const live = structuredClone(graph);
  const rest = live.nodes['tool-remote-scripts'].data.targets?.['test:ci:rest'];
  const fleetLint = live.nodes['tool-fleet'].data.targets?.['lint'];
  if (!rest || !fleetLint) throw new Error('Missing live prerequisite fixture targets');
  fleetLint.continuous = true;
  rest.dependsOn = [...(rest.dependsOn ?? []), { projects: ['tool-fleet'], target: 'lint' }];
  expect(() => {
    verifyGatePlan(live);
  }).toThrow(
    'Late gate task tool-remote-scripts:test:ci:rest requires continuous task tool-fleet:lint',
  );

  const unbuilt = structuredClone(graph);
  for (const [source, edges] of Object.entries(unbuilt.dependencies))
    unbuilt.dependencies[source] = edges.filter((edge) => edge.target !== 'twilight-burokrat');
  expect(() => {
    verifyGatePlan(unbuilt);
  }).toThrow('Missing Twilight build before the late gate peers: twilight-burokrat');
});
