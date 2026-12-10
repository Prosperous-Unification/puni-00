import { randomUUID } from 'node:crypto';
import {
  readdirSync,
  readFileSync,
  readlinkSync,
  renameSync,
  statfsSync,
  writeFileSync,
} from 'node:fs';
import {
  lstat,
  mkdir,
  mkdtemp,
  open,
  readFile,
  realpath,
  rmdir,
  writeFile,
} from 'node:fs/promises';
import { homedir } from 'node:os';
import { basename, dirname, isAbsolute, join, resolve } from 'node:path';

import { sourceRestorationTrial } from '../src/fixtures/participant-source-restoration-cases';
import { storageQualificationTrial } from '../src/fixtures/storage-qualification-profile';
import { runRemoteTests } from './ci-leaf';

const modelLeaves = [
  'model',
  'model-continuation',
  'source',
  'source-restoration',
  'participant-policy',
] as const;
export const leaves = [
  'model',
  'source-restoration',
  'model-continuation',
  'storage',
  'source',
  'complete-activation',
  'participant-policy',
] as const;
type Leaf = (typeof leaves)[number];
type ScratchMedium = 'host' | 'tmpfs';
type QualificationKind = 'standalone' | 'gate';
const repository = resolve(import.meta.dir, '../../..');
const hierarchy = '/sys/fs/cgroup';
const controllers = ['cpu', 'memory', 'pids'];
const scratchBytes = 768 * 1024 * 1024;
const scratchInodes = 65536;
const standaloneWorkerLimitMs = 75 * 60000;
const tmpfsMagic = 0x01021994;
const memoryFilesystems = [tmpfsMagic, 0x858458f6, 0x958458f6];

function isLeaf(name: string): name is Leaf {
  return leaves.some((leaf) => leaf === name);
}

/** Admits only named existing isolated leaves. Remote rest owns separate Caddy and host prerequisites. */
export function qualificationArguments(args: string[]) {
  const kind = args[0] === '--gate' ? 'gate' : 'standalone';
  if (kind === 'gate' && args.length !== 3)
    throw new Error('Expected gate head and evidence directory');
  const [head, scratch, count, ...selection] = args.slice(kind === 'gate' ? 1 : 0);
  const medium: ScratchMedium = selection.at(-1) === '--scratch=tmpfs' ? 'tmpfs' : 'host';
  const requested = medium === 'tmpfs' ? selection.slice(0, -1) : selection;
  if (kind === 'gate') requested.push(...leaves);
  if (
    !head ||
    !/^[a-f0-9]{40}$/.test(head) ||
    !scratch ||
    !isAbsolute(scratch) ||
    resolve(scratch) !== scratch ||
    (kind === 'standalone' && count !== '1' && count !== '2') ||
    requested.length === 0 ||
    !requested.every(isLeaf) ||
    new Set(requested).size !== requested.length
  )
    throw new Error(
      'Expected immutable head, absolute private scratch, 1 or 2 lanes, and unique isolated leaf names',
    );
  // Proof: bypassing this check admitted storage in the memory-selector test.
  if (medium === 'tmpfs') assertMemoryScratchLeaves(requested);
  return {
    head,
    scratch,
    // Proof: restoring two gate lanes stopped before admitting the third worker in the cancellation test.
    lanes: kind === 'gate' ? 3 : Number(count),
    leaves: requested,
    kind,
    medium: kind === 'gate' ? 'mixed' : medium,
  } as const;
}

function assertMemoryScratchLeaves(requested: Leaf[]) {
  if (requested.some((leaf) => !modelLeaves.some((model) => model === leaf)))
    throw new Error('Memory-backed scratch requires model leaves');
}

/** Accepts only the terminal line emitted by the existing leaf owner, after the caller proves process settlement. */
export function readLeafReceipt(stdout: string, head: string, leaf: Leaf) {
  if (!stdout.endsWith('\n')) throw new Error('Incomplete qualification leaf receipt');
  const lines = stdout.slice(0, -1).split('\n');
  const receipt: unknown = JSON.parse(lines[lines.length - 1]);
  if (
    !receipt ||
    typeof receipt !== 'object' ||
    Array.isArray(receipt) ||
    Object.keys(receipt).sort().join(',') !== 'elapsedMs,exitCode,files,fresh,head,leaf,tests' ||
    !(
      'head' in receipt &&
      // Proof: removing head equality accepted the transformed terminal receipt.
      receipt.head === head &&
      'leaf' in receipt &&
      receipt.leaf === leaf &&
      'fresh' in receipt &&
      receipt.fresh === true &&
      'exitCode' in receipt &&
      receipt.exitCode === 0 &&
      'files' in receipt &&
      positive(receipt.files) &&
      'tests' in receipt &&
      positive(receipt.tests) &&
      'elapsedMs' in receipt &&
      typeof receipt.elapsedMs === 'number' &&
      Number.isSafeInteger(receipt.elapsedMs) &&
      receipt.elapsedMs >= 0
    )
  )
    throw new Error('Invalid qualification leaf receipt');
  return {
    head,
    leaf,
    fresh: true,
    files: receipt.files,
    tests: receipt.tests,
    elapsedMs: receipt.elapsedMs,
    exitCode: 0,
  };
}

function positive(value: unknown): value is number {
  return typeof value === 'number' && Number.isSafeInteger(value) && value > 0;
}

function command(argv: string[]) {
  const child = Bun.spawnSync(argv, {
    cwd: repository,
    stdin: 'ignore',
    stdout: 'pipe',
    stderr: 'pipe',
  });
  if (child.exitCode !== 0) throw new Error('Qualification prerequisite failed: ' + argv[0]);
  return child.stdout.toString().trim();
}

function checkSource(head: string) {
  if (Object.keys(process.env).some((name) => name.startsWith('GIT_')))
    throw new Error('Qualification requires an unredirected Git checkout');
  const git = ['git', '--no-optional-locks', '-c', 'core.fsmonitor=false', '-C', repository];
  if (
    command([...git, 'rev-parse', '--show-toplevel']) !== repository ||
    command([...git, 'rev-parse', 'HEAD']) !== head ||
    command([
      ...git,
      'status',
      '--porcelain=v1',
      '--untracked-files=all',
      '--ignore-submodules=none',
    ]) !== ''
  )
    throw new Error('Qualification requires the clean exact checkout');
}

export function membership() {
  const entries = readFileSync('/proc/self/cgroup', 'utf8').trim().split('\n');
  if (entries.length !== 1 || !entries[0].startsWith('0::/'))
    throw new Error('Qualification requires unified cgroup membership');
  const suffix = entries[0].slice(3);
  if (resolve('/', suffix) !== suffix) throw new Error('Unsupported cgroup path');
  return join(hierarchy, suffix);
}

function values(file: string): Record<string, number> {
  const readings: Record<string, number> = {};
  for (const line of readFileSync(file, 'utf8').trim().split('\n')) {
    const pair = /^([a-z_][a-z0-9_.]*) ([0-9]+)$/.exec(line);
    if (!pair || Object.hasOwn(readings, pair[1]) || !Number.isSafeInteger(Number(pair[2])))
      throw new Error('Malformed cgroup counters: ' + file);
    readings[pair[1]] = Number(pair[2]);
  }
  return readings;
}

function count(file: string) {
  const raw = readFileSync(file, 'utf8').trim();
  if (!/^\d+$/.test(raw) || !Number.isSafeInteger(Number(raw)))
    throw new Error('Malformed cgroup count: ' + file);
  return Number(raw);
}

export function usage(group: string) {
  const memoryEvents = values(join(group, 'memory.events'));
  const pidEvents = values(join(group, 'pids.events'));
  const cpu = values(join(group, 'cpu.stat'));
  if (
    !Object.hasOwn(memoryEvents, 'oom_kill') ||
    !Object.hasOwn(pidEvents, 'max') ||
    !Object.hasOwn(cpu, 'usage_usec')
  )
    throw new Error('Required cgroup counters absent');
  return {
    memoryPeakBytes: count(join(group, 'memory.peak')),
    tasksPeak: count(join(group, 'pids.peak')),
    memoryEvents,
    pidEvents,
    cpu,
  };
}

export function populated(group: string) {
  const populated = values(join(group, 'cgroup.events'))['populated'];
  if (populated !== 0 && populated !== 1) throw new Error('Missing cgroup population evidence');
  return populated === 1;
}

/** Distinguishes an unsuccessful worker process from incomplete cgroup settlement. */
export function assertLeafSettlement(
  leaf: Leaf,
  status: number,
  signal: string | null,
  group: string,
) {
  try {
    // Proof: replacing the exit guard let the real worker exiting 23 pass this check.
    if (status !== 0 || signal !== null)
      throw new Error(
        `Remote leaf ${leaf} process failed (exit=${String(status)}, signal=${signal ?? 'none'})`,
      );
    // Proof: replacing the population guard let the populated cgroup fixture pass.
    if (populated(group))
      throw new Error(
        `Remote leaf ${leaf} cgroup remained populated after successful process exit`,
      );
  } catch (cause) {
    // Proof: removing the report left the terminal evidence test with zero stderr calls.
    console.error('Remote qualification terminal check failed:', cause);
    throw cause;
  }
}

function enable(group: string) {
  const available = readFileSync(join(group, 'cgroup.controllers'), 'utf8').trim().split(/\s+/);
  if (!controllers.every((name) => available.includes(name)))
    throw new Error('Qualification requires delegated cpu, memory and pids');
  writeFileSync(
    join(group, 'cgroup.subtree_control'),
    controllers.map((name) => '+' + name).join(' '),
  );
}

/** Prove the Remote child belongs to the actual gate's shared overlap group. */
export function admittedGateRemoteScope(payload: string, env: Readonly<NodeJS.ProcessEnv>) {
  const { DASH_JOB_ID: id, DASH_JOB_TYPE: type, DASH_JOB_REMOTE_SCOPE: remote } = env;
  const scope = dirname(payload);
  if (
    !scope.startsWith(hierarchy + '/') ||
    resolve(scope) !== scope ||
    !id ||
    !/^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/.test(id) ||
    type !== 'gate' ||
    basename(scope) !== `dash-job-${id}.scope` ||
    basename(payload) !== 'payload' ||
    join(scope, 'overlap', 'remote') !== remote
  )
    throw new Error('Remote qualification requires the admitted Dash gate subtree');
  return remote;
}

function verifyLimits(scope: string, limits: unknown, label: string) {
  if (!limits || typeof limits !== 'object')
    throw new Error('Malformed admitted Dash ' + label + ' limits');
  const files = ['cpu.max', 'memory.max', 'memory.swap.max', 'pids.max'];
  const entries = Object.entries(limits);
  // Proof: comparing only lengths accepted a changed finite limit in the worker-limit test.
  if (
    entries.length !== files.length ||
    entries.some(
      ([file, limit]) =>
        !files.includes(file) ||
        typeof limit !== 'string' ||
        limit !== readFileSync(join(scope, file), 'utf8').trim(),
    )
  )
    throw new Error('Dash ' + label + ' limits differ from admission');
}

/** Compare every admitted worker cap with the live kernel values, including after all joins. */
export function verifyAdmittedRemoteLimits(scope: string, declared: string | undefined) {
  if (declared === undefined) throw new Error('Missing admitted Dash Remote limits');
  verifyLimits(scope, JSON.parse(declared), 'Remote');
}

/** Verify both live limits that guard concurrent workspace and Remote execution. */
export function verifyAdmittedOverlapLimits(overlap: string, declared: string | undefined) {
  if (declared === undefined) throw new Error('Missing admitted Dash overlap limits');
  const limits: unknown = JSON.parse(declared);
  if (
    !limits ||
    typeof limits !== 'object' ||
    !('overlap' in limits) ||
    !('wbs' in limits) ||
    Object.keys(limits).length !== 2
  )
    throw new Error('Malformed admitted Dash overlap limits');
  // Proof: dropping either comparison let the altered aggregate memory or WBS CPU cap pass.
  verifyLimits(overlap, limits.overlap, 'overlap');
  verifyLimits(join(overlap, 'wbs'), limits.wbs, 'WBS');
}

function verifyScope(scope: string, kind: QualificationKind) {
  if (
    (kind === 'standalone' &&
      !/^puni-remote-qualify-[a-zA-Z0-9-]+\.scope$/.test(basename(scope))) ||
    statfsSync(scope).type !== 0x63677270 ||
    readFileSync(join(scope, 'cgroup.procs'), 'utf8').trim() !== String(process.pid) ||
    readdirSync(scope, { withFileTypes: true }).some((entry) => entry.isDirectory())
  )
    throw new Error('Qualification requires sole membership of a fresh delegated scope');
  // The launcher owns the scope and its cap. A shared session or uncapped scope cannot authorize a trial.
  if (!positive(count(join(scope, 'memory.max'))))
    throw new Error('Qualification scope lacks a memory limit');
  const cpuLimit = readFileSync(join(scope, 'cpu.max'), 'utf8').trim();
  if (!/^[1-9][0-9]* [1-9][0-9]*$/.test(cpuLimit))
    throw new Error('Qualification scope lacks a CPU quota');
}

/** Refuses a memory trial whose capacity or swap settings could hide its scratch cost. */
export function verifyMemoryScratchScope(scope: string, lanes: number) {
  // Proof: omitting any term admitted the two-lane capacity, swap-limit or swap-peak fault.
  if (
    count(join(scope, 'memory.max')) <= scratchBytes * lanes ||
    count(join(scope, 'memory.swap.max')) !== 0 ||
    count(join(scope, 'memory.swap.peak')) !== 0
  )
    throw new Error('Memory-backed scratch requires capacity for every lane and disabled swap');
}

export async function settle(group: string) {
  if (!populated(group)) return;
  writeFileSync(join(group, 'cgroup.kill'), '1');
  const end = performance.now() + 10000;
  while (populated(group)) {
    if (performance.now() >= end)
      throw new Error('Qualification cgroup settlement unknown: ' + group);
    await Bun.sleep(25);
  }
}

async function tail(path: string) {
  const file = await open(path, 'r');
  try {
    const { size } = await file.stat();
    const buffer = Buffer.alloc(Math.min(size, 16384));
    const { bytesRead } = await file.read(buffer, 0, buffer.length, size - buffer.length);
    if (bytesRead !== buffer.length) throw new Error('Incomplete terminal qualification stdout');
    return buffer.toString();
  } finally {
    await file.close();
  }
}

/** Builds the fixed native namespace entry used before the leaf and its bounded kernel proof. */
export function privateWorkerCommand(executable: string, args: string[], memoryScratch = '') {
  const setup = [
    'parent_mount=$1; home_directory=$2; memory_scratch=$3; shift 3',
    '[ "$(/usr/bin/readlink /proc/self/ns/mnt)" != "$parent_mount" ]',
    '[ "$(/usr/bin/realpath -e -- "$home_directory")" = "$home_directory" ]',
    'mask_directory() { /usr/bin/mount -t tmpfs -o ro,nosuid,nodev,noexec,size=4k,mode=0555 puni-remote-qualification "$1"; }',
    'mask_directory /run',
    'config_root="$home_directory/.docker"',
    '[ ! -L "$config_root" ]',
    // Proof: omitting the optional mask failed the native config sentinel at mount verification.
    'if [ -e "$config_root" ]; then [ -d "$config_root" ]; mask_directory "$config_root"; fi',
    'if [ -n "$memory_scratch" ]; then',
    '  [ -d "$memory_scratch" ] && [ ! -L "$memory_scratch" ]',
    `  /usr/bin/mount -t tmpfs -o rw,nosuid,nodev,size=${String(scratchBytes)},nr_inodes=${String(scratchInodes)},mode=0700 puni-remote-scratch "$memory_scratch"`,
    'fi',
    '/usr/sbin/ip link set lo up',
    'exec /usr/bin/setpriv --bounding-set=-all --inh-caps=-all --ambient-caps=-all --no-new-privs "$@"',
  ].join('\n');
  return [
    '/usr/bin/unshare',
    '--user',
    '--map-current-user',
    '--keep-caps',
    '--mount',
    '--propagation',
    'private',
    '--net',
    '/bin/sh',
    '-ec',
    setup,
    'sh',
    readlinkSync('/proc/self/ns/mnt'),
    homedir(),
    memoryScratch,
    executable,
    ...args,
  ];
}

/** Binds the reported worker filesystem and namespaces to the admitted scratch medium. */
export function readWorkerEvidence(evidence: string, medium: ScratchMedium) {
  const [namespace, mountNamespace, observedMedium, rawFilesystem, ...extra] = evidence
    .trim()
    .split('\n');
  const filesystem = Number(rawFilesystem);
  if (
    extra.length ||
    !/^mnt:\[\d+\]$/.test(mountNamespace) ||
    !/^net:\[\d+\]$/.test(namespace) ||
    // Proof: omitting medium equality admitted a relabelled ext4 receipt.
    observedMedium !== medium ||
    !/^[0-9]+$/.test(rawFilesystem) ||
    !positive(filesystem) ||
    // Proof: omitting the filesystem check admitted a memory-backed receipt labelled host.
    (medium === 'tmpfs' ? filesystem !== tmpfsMagic : memoryFilesystems.includes(filesystem))
  )
    throw new Error('Missing worker namespace or scratch evidence');
  return { namespace, mountNamespace, scratch: { medium, filesystem } };
}

/** Selects the worker deadline from the admitted qualification kind. */
export function qualificationWorkerSignal(
  kind: QualificationKind,
  parent: AbortSignal,
  standaloneDeadline = (limitMs: number) => AbortSignal.timeout(limitMs),
): AbortSignal {
  // Proof: applying the expired standalone timer to gate workers aborted the admitted lifetime test.
  // Dash owns the absolute runtime bound of the admitted gate and its descendant scopes.
  return kind === 'gate'
    ? parent
    : AbortSignal.any([parent, standaloneDeadline(standaloneWorkerLimitMs)]);
}

function restorationProfileForWorker(kind: QualificationKind, leaf: Leaf) {
  // Proof: the owned worker environment test fails without selection or with an adjacent leaf.
  return kind === 'gate' && leaf === 'source-restoration' ? sourceRestorationTrial : undefined;
}

function storageProfileForWorker(kind: QualificationKind, leaf: Leaf) {
  // Proof: omitting selection or supplying it to a sibling fails the owned Storage worker test.
  return kind === 'gate' && leaf === 'storage' ? storageQualificationTrial : undefined;
}

/** Supply each measured fixture profile to its admitted worker. */
export function qualificationWorkerEnvironment(
  kind: QualificationKind,
  leaf: Leaf,
  temporary: string,
  environment: NodeJS.ProcessEnv = process.env,
): NodeJS.ProcessEnv {
  const restoration = restorationProfileForWorker(kind, leaf);
  const storage = storageProfileForWorker(kind, leaf);
  return {
    ...environment,
    TMPDIR: temporary,
    TMP: temporary,
    TEMP: temporary,
    CLAUDECODE: '0',
    AGENT: '0',
    ...(restoration === undefined ? {} : { PUNI_SOURCE_RESTORATION_PROFILE: restoration }),
    ...(storage === undefined ? {} : { PUNI_STORAGE_TEST_PROFILE: storage }),
  };
}

/** Confirm the isolated test process received the profile selected by its admitted owner. */
export function verifyWorkerProfiles(
  kind: QualificationKind,
  leaf: Leaf,
  environment: NodeJS.ProcessEnv,
): void {
  // Proof: the worker admission test injects a missing, substituted, or wrongly scoped profile.
  if (environment['PUNI_SOURCE_RESTORATION_PROFILE'] !== restorationProfileForWorker(kind, leaf))
    throw new Error('Worker source restoration profile differs from qualification');
  // Proof: absent, substituted, neighboring and standalone selectors fail worker admission.
  if (environment['PUNI_STORAGE_TEST_PROFILE'] !== storageProfileForWorker(kind, leaf))
    throw new Error('Worker Storage test profile differs from qualification');
}

async function runLeaf(
  group: string,
  directory: string,
  head: string,
  leaf: Leaf,
  medium: ScratchMedium,
  kind: QualificationKind,
  parentSignal: AbortSignal,
  start: number,
) {
  const signal = qualificationWorkerSignal(kind, parentSignal);
  await mkdir(group);
  await mkdir(directory, { mode: 0o700 });
  const temporary = medium === 'tmpfs' ? join(directory, 'scratch') : directory;
  if (medium === 'tmpfs') await mkdir(temporary, { mode: 0o700 });
  const stdout = join(directory, 'stdout.log');
  const stderr = join(directory, 'stderr.log');
  const output = await open(stdout, 'wx', 0o600);
  try {
    const errors = await open(stderr, 'wx', 0o600);
    try {
      signal.throwIfAborted();
      const started = performance.now();
      const environment = qualificationWorkerEnvironment(kind, leaf, temporary);
      const child = Bun.spawn(
        [
          '/bin/sh',
          '-ec',
          'printf "%s\\n" "$$" > "$1/cgroup.procs"; shift; exec "$@"',
          'sh',
          group,
          ...privateWorkerCommand(
            process.execPath,
            [
              import.meta.path,
              '--worker',
              head,
              leaf,
              group,
              String(process.getuid?.()),
              String(process.getgid?.()),
              processMask(),
              readlinkSync('/proc/self/ns/net'),
              readlinkSync('/proc/self/ns/mnt'),
              directory,
              medium,
              kind,
            ],
            medium === 'tmpfs' ? temporary : '',
          ),
        ],
        {
          cwd: repository,
          env: environment,
          stdin: 'ignore',
          stdout: output.fd,
          stderr: errors.fd,
        },
      );
      // Kill the bootstrap too: it may not yet have installed itself in the new cgroup.
      const stop = () => {
        child.kill('SIGKILL');
      };
      signal.addEventListener('abort', stop, { once: true });
      try {
        const status = await child.exited;
        // Record real process status even when a later admission or receipt check fails.
        await writeFile(
          join(directory, 'exit.json'),
          JSON.stringify({
            status,
            signal: child.signalCode,
            startedAfterMs: Math.round(started - start),
            wallMs: Math.round(performance.now() - started),
          }) + '\n',
          { flag: 'wx', mode: 0o600 },
        );
        signal.throwIfAborted();
        assertLeafSettlement(leaf, status, child.signalCode, group);
        const metrics = usage(group);
        if (metrics.memoryEvents['oom_kill'] || metrics.pidEvents['max'])
          throw new Error('Qualification resource limit reached: ' + leaf);
        const receipt = readLeafReceipt(await tail(stdout), head, leaf);
        const workerEvidence = readWorkerEvidence(
          await readFile(join(directory, 'namespace'), 'utf8'),
          medium,
        );
        return {
          receipt,
          ...workerEvidence,
          sourceRestorationProfile: environment['PUNI_SOURCE_RESTORATION_PROFILE'],
          storageTestProfile: environment['PUNI_STORAGE_TEST_PROFILE'],
          metrics,
          startedAfterMs: Math.round(started - start),
          wallMs: Math.round(performance.now() - started),
        };
      } finally {
        signal.removeEventListener('abort', stop);
        await settle(group);
      }
    } finally {
      await errors.close();
    }
  } finally {
    await output.close();
  }
}

/** Refuses host Docker selection and inherited Unix socket access before the model starts. */
export async function assertNoDockerAccess() {
  if (
    Object.keys(process.env).some(
      (name) =>
        name.startsWith('DOCKER_') ||
        name === 'CONTAINER_HOST' ||
        name === 'CONTAINER_CONNECTION' ||
        name === 'TESTCONTAINERS_DOCKER_SOCKET_OVERRIDE',
    )
  )
    throw new Error('Inherited container service configuration is not admitted');
  const paths = [
    ...(process.env['XDG_RUNTIME_DIR']
      ? [join(process.env['XDG_RUNTIME_DIR'], 'docker.sock')]
      : []),
    '/var/run/docker.sock',
    '/run/docker.sock',
    join('/run/user', String(process.getuid?.()), 'docker.sock'),
    join(homedir(), '.docker/run/docker.sock'),
    join(homedir(), '.docker/desktop/docker.sock'),
  ];
  for (const path of [...paths, join(homedir(), '.docker/config.json')]) {
    try {
      await lstat(path);
    } catch (cause) {
      if (cause instanceof Error && 'code' in cause && cause.code === 'ENOENT') continue;
      throw cause;
    }
    // Proof: ignoring the occupied endpoint let the isolated Bun probe pass.
    throw new Error('Container service path present: ' + path);
  }
  for (const fd of readdirSync('/proc/self/fd')) {
    let link: string;
    try {
      link = readlinkSync('/proc/self/fd/' + fd);
    } catch (cause) {
      if (cause instanceof Error && 'code' in cause && cause.code === 'ENOENT') continue;
      throw cause;
    }
    if (link.startsWith('socket:['))
      throw new Error('Qualification refuses an inherited socket descriptor');
  }
}

/** Requires the exact read-only private mask mount, including the optional Docker configuration root when present. */
export async function verifyMountMasks() {
  const required = ['/run'];
  const configuration = join(homedir(), '.docker');
  try {
    const entry = await lstat(configuration);
    if (!entry.isDirectory()) throw new Error('Unsafe Docker configuration root');
    required.push(configuration);
  } catch (cause) {
    if (!(cause instanceof Error && 'code' in cause && cause.code === 'ENOENT')) throw cause;
  }
  const mounts = readFileSync('/proc/self/mountinfo', 'utf8').trim().split('\n');
  for (const path of required) {
    const encoded = path.replace(
      /[\\ \t\n]/g,
      (char) => '\\' + char.charCodeAt(0).toString(8).padStart(3, '0'),
    );
    const mount = mounts.findLast((line) => line.split(' ')[4] === encoded);
    if (
      !mount ||
      !mount.includes(' - tmpfs puni-remote-qualification ') ||
      !['ro', 'nosuid', 'nodev', 'noexec'].every((flag) =>
        mount.split(' ')[5].split(',').includes(flag),
      )
    )
      throw new Error('Missing read-only qualification mount mask: ' + path);
  }
}

/** Checks the live mount after privilege drop, before allowing test work on memory-backed fixtures. */
export async function verifyMemoryScratch(path: string) {
  const status = await lstat(path);
  const fs = statfsSync(path);
  const encoded = path.replace(
    /[\\ \t\n]/g,
    (char) => '\\' + char.charCodeAt(0).toString(8).padStart(3, '0'),
  );
  const entry = readFileSync('/proc/self/mountinfo', 'utf8')
    .split('\n')
    .findLast((line) => line.split(' ')[4] === encoded);
  const flags = entry?.split(' ')[5].split(',');
  if (
    !status.isDirectory() ||
    (await realpath(path)) !== path ||
    status.uid !== process.getuid?.() ||
    status.gid !== process.getgid?.() ||
    (status.mode & 0o777) !== 0o700 ||
    fs.type !== tmpfsMagic ||
    // Proof: ignoring size admitted the native proof's 128 MiB mount past the worker check.
    fs.bsize * fs.blocks !== scratchBytes ||
    fs.files !== scratchInodes ||
    !entry?.includes(' - tmpfs puni-remote-scratch ') ||
    !flags?.includes('rw') ||
    !flags.includes('nosuid') ||
    !flags.includes('nodev') ||
    flags.includes('noexec')
  )
    throw new Error('Invalid memory-backed qualification scratch: ' + path);
}

/** Keeps evidence and the default worker outside the known memory-backed filesystems. */
export function verifyHostScratch(path: string) {
  const filesystem = statfsSync(path).type >>> 0;
  if (memoryFilesystems.includes(filesystem))
    throw new Error('Qualification evidence requires host-backed scratch: ' + path);
  return filesystem;
}

function processMask() {
  const mask = /^Umask:\s+([0-7]{4})$/m.exec(readFileSync('/proc/self/status', 'utf8'));
  if (!mask) throw new Error('Missing kernel umask');
  return mask[1];
}

async function worker(args: string[]) {
  const [head, name, group, uid, gid, mask, originalNet, originalMount, directory, medium, kind] =
    args;
  const temporary = medium === 'tmpfs' ? join(directory, 'scratch') : directory;
  const scope = dirname(dirname(group));
  if (
    args.length !== 11 ||
    !isLeaf(name) ||
    !/^[0-9a-f]{40}$/.test(head) ||
    membership() !== group ||
    basename(group) !== name ||
    !/^leaves-[0-9a-f-]{36}$/.test(basename(dirname(group))) ||
    (kind !== 'gate' && kind !== 'standalone') ||
    (kind === 'standalone' &&
      !/^puni-remote-qualify-[a-zA-Z0-9-]+\.scope$/.test(basename(scope))) ||
    (kind === 'gate' &&
      admittedGateRemoteScope(join(dirname(dirname(scope)), 'payload'), process.env) !== scope) ||
    basename(directory) !== name ||
    (medium !== 'host' && medium !== 'tmpfs') ||
    ['TMPDIR', 'TMP', 'TEMP'].some((name) => process.env[name] !== temporary) ||
    (await realpath(directory)) !== directory ||
    String(process.getuid?.()) !== uid ||
    String(process.geteuid?.()) !== uid ||
    uid === '0' ||
    String(process.getgid?.()) !== gid ||
    String(process.getegid?.()) !== gid ||
    processMask() !== mask
  )
    throw new Error('Worker qualification identity differs');
  verifyWorkerProfiles(kind, name, process.env);
  const status = readFileSync('/proc/self/status', 'utf8');
  for (const field of ['CapInh', 'CapPrm', 'CapEff', 'CapBnd', 'CapAmb'])
    if (!new RegExp('^' + field + ':\\s+0+$', 'm').test(status))
      throw new Error('Worker retained capabilities');
  if (!/^NoNewPrivs:\s+1$/m.test(status))
    throw new Error('Worker privilege escalation remains possible');
  const net = readlinkSync('/proc/self/ns/net');
  const links = command(['/usr/sbin/ip', '-o', 'link', 'show']);
  if (
    net === originalNet ||
    links.split('\n').length !== 1 ||
    !/^\d+: lo: <[^>]*\bLOOPBACK\b[^>]*>/.test(links) ||
    !/<[^>]*\bUP\b[^>]*>/.test(links)
  )
    throw new Error('Private loopback validation failed');
  const mountNamespace = readlinkSync('/proc/self/ns/mnt');
  if (mountNamespace === originalMount) throw new Error('Missing private worker mount mask');
  await verifyMountMasks();
  await assertNoDockerAccess();
  const hostFilesystem = verifyHostScratch(directory);
  if (medium === 'tmpfs') {
    assertMemoryScratchLeaves([name]);
    await verifyMemoryScratch(temporary);
  }
  checkSource(head);
  const filesystem = medium === 'tmpfs' ? statfsSync(temporary).type : hostFilesystem;
  const evidence = [net, mountNamespace, medium, String(filesystem)].join('\n');
  await writeFile(join(directory, 'namespace'), evidence + '\n', {
    flag: 'wx',
    mode: 0o600,
  });
  await runRemoteTests(repository, name, head);
}

/** Stops further admission at first failure and joins every in-flight sibling before returning. */
export async function joinLanes(
  requested: readonly Leaf[],
  width: number,
  controller: AbortController,
  run: (leaf: Leaf) => Promise<void>,
) {
  let next = 0;
  async function lane() {
    try {
      while (next < requested.length && !controller.signal.aborted) await run(requested[next++]);
    } catch (cause) {
      controller.abort(cause);
      throw cause;
    }
  }
  // Proof: Promise.all returned on the first rejection before the sibling settled.
  const outcomes = await Promise.allSettled(
    Array.from({ length: Math.min(width, requested.length) }, lane),
  );
  const errors: unknown[] = [];
  for (const outcome of outcomes) if (outcome.status === 'rejected') errors.push(outcome.reason);
  if (errors.length) throw new AggregateError(errors, 'Remote qualification lane failed');
  controller.signal.throwIfAborted();
}

export const gateWbsComplete = 1;

/** Join the other workers before admitting Storage against a settled WBS scope. */
export async function joinGateLanes(
  lanes: number,
  controller: AbortController,
  input: ReadableStream<Uint8Array>,
  scopes: { wbs: string; workers: string },
  run: (leaf: Leaf) => Promise<void>,
) {
  // Proof: skipping the join dispatched Storage while the last worker was still held.
  await joinLanes(
    leaves.filter((leaf) => leaf !== 'storage'),
    lanes,
    controller,
    run,
  );
  const signal = controller.signal;
  signal.throwIfAborted();
  const reader = input.getReader();
  const interrupted = Promise.withResolvers<undefined>();
  const interrupt = () => {
    interrupted.resolve(undefined);
  };
  signal.addEventListener('abort', interrupt, { once: true });
  try {
    let released = false;
    for (;;) {
      // Proof: without the interrupt race, the cancellation test timed out on the open pipe.
      const next = await Promise.race([reader.read(), interrupted.promise]);
      if (next === undefined) throw signal.reason;
      if (next.done) break;
      for (const byte of next.value) {
        // Proof: accepting a repeat or wrong byte dispatched Storage in the release-refusal test.
        if (released || byte !== gateWbsComplete) throw new Error('Invalid WBS completion');
        released = true;
      }
    }
    // Proof: accepting EOF without the release dispatched Storage in the release-refusal test.
    if (!released) throw new Error('Missing WBS completion');
  } finally {
    signal.removeEventListener('abort', interrupt);
    try {
      await reader.cancel();
    } finally {
      reader.releaseLock();
    }
  }
  // Proof: omitting either population check dispatched Storage with a live peer.
  if (populated(scopes.wbs) || populated(scopes.workers))
    throw new Error('Storage requires both gate peer cgroups to be empty');
  await joinLanes(['storage'], 1, controller, run);
}

/** Concurrent leaves must report distinct kernel network namespace identities. */
export function assertPrivateNamespaces(
  completed: readonly {
    namespace: string;
    mountNamespace: string;
    startedAfterMs: number;
    wallMs: number;
  }[],
) {
  for (const [index, first] of completed.entries()) {
    for (const second of completed.slice(index + 1)) {
      if (
        // Proof: disabling identity equality admitted overlapping receipts in the same namespace.
        (first.namespace === second.namespace || first.mountNamespace === second.mountNamespace) &&
        first.startedAfterMs < second.startedAfterMs + second.wallMs &&
        second.startedAfterMs < first.startedAfterMs + first.wallMs
      )
        throw new Error('Overlapping leaf workers reported one network or mount namespace');
    }
  }
}

async function qualify(args: string[]) {
  const { head, scratch, lanes, leaves, medium, kind } = qualificationArguments(args);
  // Proof: omitting the profile fence reached scratch validation and lost the refusal diagnostic.
  if (Object.hasOwn(process.env, 'PUNI_SOURCE_RESTORATION_PROFILE'))
    throw new Error('Qualification rejects a caller-supplied source restoration profile');
  // Proof: omitting the Storage fence reached scratch validation instead of refusing the caller.
  if (Object.hasOwn(process.env, 'PUNI_STORAGE_TEST_PROFILE'))
    throw new Error('Qualification rejects a caller-supplied Storage test profile');
  const owner = await lstat(scratch);
  if (
    (await realpath(scratch)) !== scratch ||
    !owner.isDirectory() ||
    owner.uid !== process.getuid?.() ||
    (owner.mode & 0o777) !== 0o700 ||
    scratch === repository ||
    scratch.startsWith(repository + '/')
  )
    throw new Error('Expected a private user-owned scratch directory outside checkout');
  // Proof: omitting this check let the native tmpfs-evidence fault reach checkout admission.
  verifyHostScratch(scratch);
  if (
    kind === 'gate' &&
    (process.env['DASH_JOB_REMOTE_HEAD'] !== head ||
      process.env['DASH_JOB_UNIT_GATE_TREE'] !== repository ||
      (await realpath(repository)) !== repository)
  )
    throw new Error('Remote qualification requires the admitted gate checkout and head');
  const current = membership();
  const scope = kind === 'gate' ? admittedGateRemoteScope(current, process.env) : current;
  if (kind === 'gate') {
    verifyAdmittedRemoteLimits(scope, process.env['DASH_JOB_REMOTE_LIMITS']);
    verifyAdmittedOverlapLimits(dirname(scope), process.env['DASH_JOB_OVERLAP_LIMITS']);
    if (statfsSync(scope).type !== 0x63677270 || populated(scope))
      throw new Error('The admitted Dash Remote subtree is not idle');
    writeFileSync(join(scope, 'cgroup.procs'), String(process.pid));
  }
  verifyScope(scope, kind);
  // Proof: an earlier Git check started a blocking child in the payload cgroup.
  checkSource(head);
  if (medium !== 'host') verifyMemoryScratchScope(scope, Math.min(lanes, leaves.length));
  const directory = await mkdtemp(join(scratch, 'remote-qualify-'));
  console.error('Qualification evidence: ' + directory);
  const manager = join(scope, 'manager');
  const group = join(scope, 'leaves-' + randomUUID());
  await mkdir(manager);
  writeFileSync(join(manager, 'cgroup.procs'), String(process.pid));
  enable(scope);
  await mkdir(group);
  enable(group);
  const controller = new AbortController();
  const interrupt = () => {
    controller.abort(new Error('Qualification interrupted'));
  };
  process.on('SIGTERM', interrupt);
  process.on('SIGINT', interrupt);
  const completed: Awaited<ReturnType<typeof runLeaf>>[] = [];
  const start = performance.now();
  const failures: unknown[] = [];
  try {
    async function run(leaf: Leaf) {
      const started = performance.now();
      try {
        const qualified = await runLeaf(
          join(group, leaf),
          join(directory, leaf),
          head,
          leaf,
          medium === 'mixed'
            ? modelLeaves.some((model) => model === leaf)
              ? 'tmpfs'
              : 'host'
            : medium,
          kind,
          controller.signal,
          start,
        );
        completed.push(qualified);
        console.error(
          'Remote qualification leaf passed: ' +
            JSON.stringify({
              ...qualified.receipt,
              sourceRestorationProfile: qualified.sourceRestorationProfile,
              storageTestProfile: qualified.storageTestProfile,
              wallMs: qualified.wallMs,
            }),
        );
      } catch (cause) {
        const outcome =
          controller.signal.aborted && cause === controller.signal.reason ? 'cancelled' : 'failed';
        const wallMs = Math.round(performance.now() - started);
        const detail = cause instanceof Error ? `${cause.name}: ${cause.message}` : String(cause);
        throw new Error(
          `Remote qualification leaf ${leaf} ${outcome} after ${String(wallMs)} ms: ${detail}`,
          { cause },
        );
      }
    }
    if (kind === 'gate')
      await joinGateLanes(
        lanes,
        controller,
        Bun.stdin.stream(),
        { wbs: join(dirname(scope), 'wbs'), workers: group },
        run,
      );
    else await joinLanes(leaves, lanes, controller, run);
    controller.signal.throwIfAborted();
    checkSource(head);
    assertPrivateNamespaces(completed);
    if (populated(group) || completed.length !== leaves.length)
      throw new Error('Incomplete qualification coverage');
  } catch (cause) {
    failures.push(cause);
  }
  try {
    await settle(group);
    const combined = usage(group);
    const scopeUsage = usage(scope);
    const evidence = {
      head,
      leaves,
      lanes,
      medium,
      completed,
      wallMs: Math.round(performance.now() - start),
      combined,
      scope: scopeUsage,
      memoryLimitBytes: count(join(scope, 'memory.max')),
      cpuQuota: readFileSync(join(scope, 'cpu.max'), 'utf8').trim(),
      ...(medium !== 'host'
        ? {
            scratchLimitBytes: scratchBytes,
            scratchLimitInodes: scratchInodes,
            swapPeakBytes: count(join(scope, 'memory.swap.peak')),
          }
        : {}),
    };
    const serialized = JSON.stringify(evidence) + '\n';
    writeFileSync(join(directory, 'settlement.json'), serialized, { flag: 'wx', mode: 0o600 });
    for (const child of readdirSync(group, { withFileTypes: true }).filter((entry) =>
      entry.isDirectory(),
    )) {
      if (!leaves.some((leaf) => leaf === child.name))
        throw new Error('Unexpected qualification cgroup');
      await rmdir(join(group, child.name));
    }
    await rmdir(group);
    controller.signal.throwIfAborted();
    if (
      [combined, scopeUsage].some(
        (sample) => sample.memoryEvents['oom_kill'] || sample.pidEvents['max'],
      ) ||
      !positive(combined.tasksPeak) ||
      !positive(combined.memoryPeakBytes)
    )
      throw new Error('Qualification cgroup has incomplete or exhausted resource evidence');
    if (medium !== 'host') verifyMemoryScratchScope(scope, Math.min(lanes, leaves.length));
    if (kind === 'gate') {
      verifyAdmittedRemoteLimits(scope, process.env['DASH_JOB_REMOTE_LIMITS']);
      verifyAdmittedOverlapLimits(dirname(scope), process.env['DASH_JOB_OVERLAP_LIMITS']);
    }
    if (!failures.length) {
      writeFileSync(join(directory, 'qualified.pending'), serialized, { flag: 'wx', mode: 0o600 });
      renameSync(join(directory, 'qualified.pending'), join(directory, 'qualified.json'));
      process.stdout.write(serialized);
    }
  } catch (cause) {
    failures.push(cause);
  } finally {
    process.off('SIGTERM', interrupt);
    process.off('SIGINT', interrupt);
  }
  if (failures.length) throw new AggregateError(failures, 'Remote qualification failed');
  // systemd collects the live manager subgroup when this process exits.
}

if (import.meta.main) {
  if (process.argv[2] === '--worker') await worker(process.argv.slice(3));
  else await qualify(process.argv.slice(2));
}
