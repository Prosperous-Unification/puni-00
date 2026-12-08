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
