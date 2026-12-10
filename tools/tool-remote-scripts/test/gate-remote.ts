import { readFileSync, statfsSync } from 'node:fs';
import { mkdtemp, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { stripVTControlCharacters } from 'node:util';

import { createProjectGraphAsync } from 'nx/src/project-graph/project-graph';

import { runOverlap, scopedCommand } from './gate-overlap';
import { latePhases, phases, verifyGatePlan, workspaceCommand } from './gate-plan';
import {
  admittedGateRemoteScope,
  membership,
  populated,
  usage,
  verifyAdmittedOverlapLimits,
  verifyAdmittedRemoteLimits,
} from './host-qualification';

async function run(argv: string[], workspace = false) {
  const env: NodeJS.ProcessEnv = {
    ...process.env,
    FORCE_COLOR: '0',
    NO_COLOR: '1',
    PYTHON_COLORS: '0',
  };
  if (!workspace) {
    delete env['NODE_OPTIONS'];
    delete env['BUN_OPTIONS'];
  }
  const child = Bun.spawn(argv, { env, stdin: 'ignore', stdout: 'pipe', stderr: 'inherit' });
  async function consume() {
    const decoder = new TextDecoder();
    let tail = '';
    for await (const chunk of child.stdout) {
      process.stdout.write(chunk);
      tail = (tail + decoder.decode(chunk, { stream: true })).slice(-65536);
    }
    return tail + decoder.decode();
  }
  const [code, tail] = await Promise.all([child.exited, consume()]);
  if (code !== 0 || child.signalCode !== null)
    throw new Error('Required Remote gate command failed: ' + argv.join(' '));
  return stripVTControlCharacters(tail);
}

function isolatedReceipts(output: string): readonly unknown[] {
  const summary: unknown = JSON.parse(output.trimEnd().split('\n').at(-1) ?? '');
  if (
    !summary ||
    typeof summary !== 'object' ||
    !('completed' in summary) ||
    !Array.isArray(summary.completed)
  )
    throw new Error('Remote workers did not publish their terminal evidence');
  const workers: readonly unknown[] = summary.completed;
  return workers.map((worker) => {
    if (!worker || typeof worker !== 'object' || !('receipt' in worker))
      throw new Error('Remote worker terminal receipt is absent');
    return worker.receipt;
  });
}

/** Extract the fresh receipt from the existing Nx stream output. */
export function readRestReceipt(output: string, head: string): unknown {
  const matches = stripVTControlCharacters(output)
    .split('\n')
    .flatMap((line) => {
      const start = line.indexOf('{"head":');
      if (start < 0 || !line.includes('"leaf":"rest"')) return [];
      const receipt: unknown = JSON.parse(line.slice(start));
      if (!receipt || typeof receipt !== 'object' || !('head' in receipt) || receipt.head !== head)
        throw new Error('Remote rest receipt has the wrong head');
      return [receipt];
    });
  if (matches.length !== 1) throw new Error('Remote rest did not produce one fresh receipt');
  return matches[0];
}

function overlapScopes(payload: string) {
  const remote = admittedGateRemoteScope(payload, process.env);
  return { remote, overlap: dirname(remote), wbs: join(dirname(remote), 'wbs') };
}

function verifyOverlap(scopes: ReturnType<typeof overlapScopes>) {
  for (const scope of Object.values(scopes)) {
    if (statfsSync(scope).type !== 0x63677270 || populated(scope))
      throw new Error('Expected an empty admitted overlap cgroup: ' + scope);
  }
  verifyAdmittedRemoteLimits(scopes.remote, process.env['DASH_JOB_REMOTE_LIMITS']);
  verifyAdmittedOverlapLimits(scopes.overlap, process.env['DASH_JOB_OVERLAP_LIMITS']);
}

function verifyOverlapUsage(scopes: ReturnType<typeof overlapScopes>, label: string) {
  for (const [name, scope] of Object.entries(scopes)) {
    const metrics = usage(scope);
    if (
      !Object.hasOwn(metrics.memoryEvents, 'oom') ||
      metrics.memoryEvents['oom'] !== 0 ||
      metrics.memoryEvents['oom_kill'] !== 0 ||
      metrics.pidEvents['max'] !== 0 ||
      readFileSync(join(scope, 'memory.swap.peak'), 'utf8').trim() !== '0' ||
      metrics.memoryPeakBytes <= 0 ||
      metrics.tasksPeak <= 0 ||
      metrics.cpu['usage_usec'] <= 0
    )
      throw new Error('Incomplete or exhausted gate overlap resources: ' + name);
    console.error(label + JSON.stringify({ name, ...metrics }));
  }
}

type GatePeer = '--wbs' | '--rest' | '--checks';

export function gatePeerGroup(scopes: { remote: string; wbs: string }, peer: GatePeer) {
  // Proof: the native reuse test failed to write cgroup.procs on the Remote parent
  // after isolated qualification enabled its child controllers.
  return peer === '--rest' ? join(scopes.remote, 'manager') : scopes.wbs;
}

async function runPeer(peer: GatePeer, head: string | undefined) {
  const remote = process.env['DASH_JOB_REMOTE_SCOPE'];
  if (!head || head !== process.env['DASH_JOB_REMOTE_HEAD'] || !remote)
    throw new Error('Gate peer requires the admitted head and Remote scope');
  const scopes = overlapScopes(join(dirname(dirname(remote)), 'payload'));
  const scope = gatePeerGroup(scopes, peer);
  if (membership() !== scope || process.cwd() !== process.env['DASH_JOB_UNIT_GATE_TREE'])
    throw new Error('Gate peer requires its admitted checkout and cgroup');
  if (peer === '--rest') {
    await run([...workspaceCommand(latePhases.rest), `--head=${head}`]);
    return;
  }
  if (peer === '--checks') {
    await run(workspaceCommand(phases.checks), true);
    await run(workspaceCommand(phases.types), true);
    await run(workspaceCommand(phases.modules), true);
    await run(workspaceCommand(latePhases.twilight), true);
    await run(workspaceCommand(latePhases.burokratLint), true);
    await run(workspaceCommand(latePhases.dashLint), true);
    return;
  }
  await run(workspaceCommand(phases.backend), true);
  await run(workspaceCommand(phases.frontend), true);
}

async function lateWorkload(
  peer: '--rest' | '--checks',
  head: string,
  scopes: ReturnType<typeof overlapScopes>,
  scratch: string,
) {
  const temporary = await mkdtemp(join(scratch, peer === '--rest' ? 'gate-rest-' : 'gate-checks-'));
  return {
    scope: peer === '--rest' ? scopes.remote : scopes.wbs,
    argv: scopedCommand(gatePeerGroup(scopes, peer), [
      process.execPath,
      import.meta.path,
      peer,
      head,
    ]),
    env: {
      ...process.env,
      TMPDIR: temporary,
      TMP: temporary,
      TEMP: temporary,
      NX_CACHE_DIRECTORY: join(temporary, 'nx-cache'),
      NX_WORKSPACE_DATA_DIRECTORY: join(temporary, 'nx-workspace'),
    },
  };
}

/** Reuse the closed worker roster and the ordinary Nx rest target, including its Caddy edge. */
async function qualify(head: string | undefined) {
  const {
    TMPDIR: scratch,
    DASH_JOB_ID: job,
    DASH_JOB_REMOTE_SCOPE: scope,
    DASH_JOB_REMOTE_HEAD: admittedHead,
  } = process.env;
  if (!head || !/^[0-9a-f]{40}$/.test(head) || head !== admittedHead || !scratch || !job || !scope)
    throw new Error('Remote gate requires the admitted scope, head and evidence directory');
  // Proof: removing the override refusal reached scratch creation and failed with ENOENT.
  if (process.env['MCP_CADDY_BINARY'] !== undefined)
    throw new Error('Remote gate requires the pinned Caddy container');
  const scopes = overlapScopes(membership());
  verifyOverlap(scopes);
  verifyGatePlan(await createProjectGraphAsync());
  await run(workspaceCommand(phases.build), true);
  await run(workspaceCommand(phases.prepare), true);
  await run(
    workspaceCommand({
      targets: ['lint', 'typecheck', 'build'],
      projects: ['tool-remote-scripts'],
      prepared: true,
    }),
    true,
  );

  const evidence = await mkdtemp(join(scratch, 'gate-remote-'));
  const temporary = await mkdtemp(join(scratch, 'gate-wbs-'));
  const env = { ...process.env };
  delete env['NODE_OPTIONS'];
  delete env['BUN_OPTIONS'];
  verifyOverlap(scopes);
  const isolated = isolatedReceipts(
    await runOverlap(
      scopes.overlap,
      {
        argv: [
          process.execPath,
          join(import.meta.dir, 'host-qualification.ts'),
          '--gate',
          head,
          evidence,
        ],
        scope: scopes.remote,
        env,
      },
      {
        argv: scopedCommand(scopes.wbs, [process.execPath, import.meta.path, '--wbs', head]),
        scope: scopes.wbs,
        env: { ...process.env, TMPDIR: temporary, TMP: temporary, TEMP: temporary },
      },
    ),
  );
  verifyOverlap(scopes);
  verifyOverlapUsage(scopes, 'Remote gate overlap usage: ');
  await run(workspaceCommand(phases.remaining), true);
  // Caddy owns a Docker container outside the test cgroups. Keep its cleanup serial.
  await run(workspaceCommand(latePhases.caddy));
  verifyOverlap(scopes);
  const [remote, ordinary] = await Promise.all([
    lateWorkload('--rest', head, scopes, scratch),
    lateWorkload('--checks', head, scopes, scratch),
  ]);
  const remoteOutput = await runOverlap(scopes.overlap, remote, ordinary, 'independent');
  verifyOverlap(scopes);
  verifyOverlapUsage(scopes, 'Remote gate late overlap usage: ');
  const rest = readRestReceipt(remoteOutput, head);
  // Proof: the admitted WBS child's 5 GiB cap killed all five forced solutions.
  // Dispatch them serially in the admitted payload after both peers drain.
  await run(workspaceCommand(phases.solutions), true);
  await writeFile(
    join(scratch, 'remote-gate-coverage.json'),
    JSON.stringify({
      head,
      job,
      isolated,
      rest,
      caddy: 'passed',
      wbs: 'passed',
    }) + '\n',
    { flag: 'wx', mode: 0o600 },
  );
}

if (import.meta.main) {
  const peer = process.argv[2];
  if (peer === '--wbs' || peer === '--rest' || peer === '--checks')
    await runPeer(peer, process.argv[3]);
  else await qualify(peer);
}
