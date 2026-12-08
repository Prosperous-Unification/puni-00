import {
  closeSync,
  constants,
  fstatSync,
  mkdirSync,
  openSync,
  readdirSync,
  readFileSync,
  realpathSync,
  statfsSync,
  writeFileSync,
} from 'node:fs';
import { basename, join } from 'node:path';

import type { CataloguedJob } from './catalogue';
import { linuxScopeTelemetry, type ScopeTelemetry, scopeUnitOf } from './scope';

export const gateRemoteRequest = 'DASH_JOB_REMOTE_QUALIFICATION';
export const gateRemoteScope = 'DASH_JOB_REMOTE_SCOPE';
export const gateOverlapReservation = { cpuCores: 6, memoryGib: 9 } as const;
const overlapLimits = { cpuCores: 5.5, memoryGib: 8.5, tasks: 4096 } as const;
const remoteLimits = { cpuCores: 4, memoryGib: 6, tasks: 2048 } as const;
const wbsLimits = { cpuCores: 2, memoryGib: 5, tasks: 2048 } as const;
const root = '/sys/fs/cgroup';
const payloadGroup = 'payload';
const controllers = '+cpu +memory +pids';
const gatePayload = 'bin/h2puni-gate-payload.sh';
const isolatedLeaves = [
  'model',
  'model-continuation',
  'source',
  'source-restoration',
  'participant-policy',
  'complete-activation',
  'storage',
];

/** Bind the Remote capability to the canonical launcher and the gate catalogue that selected it. */
export function verifyRemoteGateLauncher(catalogued: CataloguedJob, argv: readonly string[]) {
  const path = join(catalogued.checkout, gatePayload);
  if (
    argv.length !== 2 ||
    argv[0] !== path ||
    !/^[0-9a-f]{40}$/.test(argv[1]) ||
    catalogued.jobType.maxRuntimeMinutes !== 480 ||
    realpathSync(path) !== path
  )
    throw new Error(
      'Remote qualification requires the canonical gate payload, immutable head and 480-minute bound',
    );
  const committed = Bun.spawnSync(['git', 'show', `${catalogued.revision}:${gatePayload}`], {
    cwd: catalogued.checkout,
    stdout: 'pipe',
    stderr: 'pipe',
    timeout: 3000,
  });
  // Proof: removing byte equality let the modified-launcher test reach pool admission (73).
  if (committed.exitCode !== 0 || !readFileSync(path).equals(committed.stdout))
    throw new Error('Remote qualification requires the committed gate payload bytes');
}

function successfulLeaf(receipt: unknown, head: string): receipt is { leaf: string } {
  return (
    receipt !== null &&
    typeof receipt === 'object' &&
    'head' in receipt &&
    receipt.head === head &&
    'leaf' in receipt &&
    typeof receipt.leaf === 'string' &&
    'fresh' in receipt &&
    receipt.fresh === true &&
    'exitCode' in receipt &&
    receipt.exitCode === 0 &&
    'tests' in receipt &&
    typeof receipt.tests === 'number' &&
    Number.isSafeInteger(receipt.tests) &&
    receipt.tests > 0
  );
}

/** A successful gate payload must prove both the WBS phase and every fresh Remote receipt. */
export function verifyRemoteGateCoverage(values: Readonly<Record<string, string | undefined>>) {
  const { TMPDIR: scratch, DASH_JOB_REMOTE_HEAD: head, DASH_JOB_ID: job } = values;
  if (!scratch || !head || !job) throw new Error('Remote gate evidence lacks its launch identity');
  const file = openSync(
    join(scratch, 'remote-gate-coverage.json'),
    constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK,
  );
  let evidence: unknown;
  try {
    const status = fstatSync(file);
    if (!status.isFile() || status.size > 65536)
      throw new Error('Invalid Remote gate evidence file');
    evidence = JSON.parse(readFileSync(file, 'utf8'));
  } finally {
    closeSync(file);
  }
  // Proof: accepting a stale receipt or failed Caddy made the respective coverage fault pass.
  if (
    !evidence ||
    typeof evidence !== 'object' ||
    !('job' in evidence) ||
    evidence.job !== job ||
    !('head' in evidence) ||
    evidence.head !== head ||
    !('caddy' in evidence) ||
    evidence.caddy !== 'passed' ||
    // Proof: omitting the WBS witness let the incomplete coverage fixture pass.
    !('wbs' in evidence) ||
    evidence.wbs !== 'passed' ||
    !('rest' in evidence) ||
    !successfulLeaf(evidence.rest, head) ||
    evidence.rest.leaf !== 'rest' ||
    !('isolated' in evidence) ||
    !Array.isArray(evidence.isolated)
  )
    throw new Error('Remote gate evidence does not prove the admitted coverage');
  const covered = new Set<string>();
  const receipts: readonly unknown[] = evidence.isolated;
  for (const receipt of receipts) {
    // Proof: removing duplicate detection accepted a second receipt for the same leaf.
    if (
      !successfulLeaf(receipt, head) ||
      !isolatedLeaves.includes(receipt.leaf) ||
      covered.has(receipt.leaf)
    )
      throw new Error('Remote gate evidence has an invalid or repeated isolated leaf');
    covered.add(receipt.leaf);
  }
  // Proof: removing completeness accepted the coverage fixture with one isolated leaf missing.
  if (covered.size !== isolatedLeaves.length)
    throw new Error('Remote gate evidence is missing an isolated leaf');
}

/** Retain attribution to the native helper held open by the final status acknowledgement. */
export function hasRemoteGateKeeper(telemetry: ScopeTelemetry, scope: string, pid: number) {
  return telemetry.cgroupOf(pid) === join(scope, payloadGroup);
}

/** Provision within the admitted scope while the private gate controls still own startup. */
export function prepareRemoteGate(values: Record<string, string | undefined>): void {
  delete values['DASH_JOB_REMOTE_SCOPE'];
  delete values['DASH_JOB_REMOTE_LIMITS'];
  delete values['DASH_JOB_OVERLAP_LIMITS'];
  const selection = values['DASH_JOB_REMOTE_QUALIFICATION'];
  delete values['DASH_JOB_REMOTE_QUALIFICATION'];
  if (selection === undefined) return;
  const { DASH_JOB_ID: id, DASH_JOB_TYPE: type } = values;
  if (
    selection !== '1' ||
    type !== 'gate' ||
    !id ||
    !/^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/.test(id)
  )
    throw new Error('Remote qualification requires an admitted gate');
  const telemetry = linuxScopeTelemetry();
  const scope = telemetry.cgroupOf(process.pid);
  if (scope === null || basename(scope) !== `${scopeUnitOf(id)}.scope`)
    throw new Error('Remote qualification helper does not own the admitted gate scope');
  const directory = join(root, scope);
  if (
    statfsSync(directory).type !== 0x63677270 ||
    readFileSync(join(directory, 'cgroup.procs'), 'utf8').trim() !== String(process.pid) ||
    readdirSync(directory, { withFileTypes: true }).some((entry) => entry.isDirectory())
  )
    throw new Error('Remote qualification requires the original helper alone in a fresh scope');

  const payload = join(directory, payloadGroup);
  mkdirSync(payload);
  writeFileSync(join(payload, 'cgroup.procs'), String(process.pid));
  if (!hasRemoteGateKeeper(telemetry, scope, process.pid))
    throw new Error('Remote qualification helper did not enter its payload subgroup');
  writeFileSync(join(directory, 'cgroup.subtree_control'), controllers);

  // Proof: the old direct Remote child failed the native overlap path and limit witness.
  const overlap = join(directory, 'overlap');
  const shared = limitGroup(overlap, overlapLimits);
  writeFileSync(join(overlap, 'cgroup.subtree_control'), controllers);

  const remote = join(overlap, 'remote');
  const isolated = limitGroup(remote, remoteLimits);
  const wbs = limitGroup(join(overlap, 'wbs'), wbsLimits);
  values[gateRemoteScope] = remote;
  values['DASH_JOB_REMOTE_LIMITS'] = JSON.stringify(isolated);
  values['DASH_JOB_OVERLAP_LIMITS'] = JSON.stringify({ overlap: shared, wbs });
}

function limitGroup(
  group: string,
  { cpuCores, memoryGib, tasks }: { cpuCores: number; memoryGib: number; tasks: number },
) {
  mkdirSync(group);
  const limits = {
    'cpu.max': `${String(cpuCores * 100_000)} 100000`,
    'memory.max': String(memoryGib * 1024 ** 3),
    'memory.swap.max': '0',
    'pids.max': String(tasks),
  };
  for (const [name, value] of Object.entries(limits)) {
    const file = join(group, name);
    writeFileSync(file, value);
    if (readFileSync(file, 'utf8').trim() !== value)
      throw new Error('Remote qualification limit did not apply: ' + name);
  }
  return limits;
}
