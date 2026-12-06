import { rejects } from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { existsSync } from 'node:fs';
import { readFile, writeFile } from 'node:fs/promises';
import { stripVTControlCharacters } from 'node:util';

import { scratchSync } from '@tools/test-scratch';
import { expect, spyOn, test } from 'bun:test';

import { AUTHORITY_COLLECTOR } from './installed-authority-collector';
import {
  AuthorityCleanupUnknown,
  joinAuthoritySupervisor,
} from './installed-authority-supervision';
import { AUTHORITY_SUPERVISOR } from './installed-authority-supervisor';
import { readClosed } from './managed-cohort';
import { observeSolverProcess } from './solver-host';

async function request() {
  const names = [
    'prod-swap',
    'prod-smoke',
    'dev-swap',
    'dev-smoke',
    'dev-poller',
    'dev-loader',
    'dev-interpreter',
    'declared-manual-launcher',
    'declared-bootstrap',
    'declared-configure',
    'shared-launch-authority',
    'shared-restart-authority',
  ];
  const fixed = [
    '/home/puni1/wbs/bin/swap.js',
    '/home/puni1/wbs/bin/smoke.js',
    '/home/puni1/wbs-dev/bin/swap.js',
    '/home/puni1/wbs-dev/bin/smoke.js',
    '/home/puni1/wbs-dev/bin/poll.sh',
    '/home/puni1/wbs-dev/bin/dev-poll-sync.sh',
    '/home/puni1/wbs-dev/bin/bun',
  ];
  return {
    nonce: 'a'.repeat(64),
    writerManifestSha256: 'b'.repeat(64),
    solver: null,
    coordinator: await observeSolverProcess(process.pid),
    databases: [],
    layouts: ['prod', 'dev'],
    writerPaths: names.map((member, index) => ({
      member,
      path: fixed[index] ?? '/fixture/' + member,
    })),
  };
}
function exists(pid: number): boolean {
  try {
    process.kill(pid, 0);
    return true;
  } catch (error) {
    if (error instanceof Error && 'code' in error && error.code === 'ESRCH') return false;
    throw error;
  }
}
test.each([
  'normal',
  'child',
  'grandchild',
  'setsid',
  'term-ignored',
  'saturation',
  'worker-exit',
] as const)(
  'real finite supervisor joins and cleans %s descendants',
  async (fault) => {
    const root = scratchSync('authority-supervisor-');
    const pidPath = root + '/pids';
    await writeFile(pidPath, '');
    const worker = String.raw`
def fixture_worker(request,host):
    fault=${JSON.stringify(fault)}
    if fault=='normal':return {'observed':'fresh'}
    if fault=='saturation':os.write(1,b' '*(33*1024*1024));return {}
    if fault=='setsid':
        worker_pid=os.getpid();worker_group=os.getpgrp()
        acknowledgement=list(os.pipe())
        def close_acknowledgement(index):
            if acknowledgement[index]>=0:os.close(acknowledgement[index]);acknowledgement[index]=-1
        def publish_participant(role):
            record={'role':role,'pid':os.getpid(),'pgid':os.getpgrp(),'sid':os.getsid(0),'workerPid':worker_pid,'workerPgid':worker_group}
            contents=(json.dumps(record)+'\n').encode()
            require(len(contents)<=512,'fixture participant record oversized')
            descriptor=os.open(${JSON.stringify(pidPath)},os.O_WRONLY|os.O_APPEND)
            try:require(os.write(descriptor,contents)==len(contents),'fixture participant record incomplete')
            finally:os.close(descriptor)
        # Proof: neutralizing only this block under genuine pending supervisor TERM
        # lost participation (>0 got0); restoring it published both roles and cleaned them.
        prior_mask=signal.pthread_sigmask(signal.SIG_BLOCK,{signal.SIGTERM})
        try:pid=os.fork()
        except BaseException:
            signal.pthread_sigmask(signal.SIG_SETMASK,prior_mask)
            close_acknowledgement(0);close_acknowledgement(1)
            raise
        if pid!=0:
            signal.pthread_sigmask(signal.SIG_SETMASK,prior_mask)
            close_acknowledgement(0);close_acknowledgement(1)
            time.sleep(0.1)
            return {'observed':'worker-ended'}
        try:
            os.setsid()
            grandchild=os.fork()
            if grandchild==0:
                try:
                    close_acknowledgement(0)
                    publish_participant('grandchild')
                    require(os.write(acknowledgement[1],b'R')==1,'fixture participation acknowledgement incomplete')
                finally:
                    try:close_acknowledgement(1)
                    finally:signal.pthread_sigmask(signal.SIG_SETMASK,prior_mask)
                time.sleep(30);os._exit(0)
            close_acknowledgement(1)
            publish_participant('leader')
            remaining=host.deadline-time.monotonic()
            require(remaining>0,'fixture participation deadline exceeded')
            ready,_,_=select.select([acknowledgement[0]],[],[],remaining)
            require(ready and os.read(acknowledgement[0],1)==b'R','fixture grandchild participation absent')
        finally:
            try:close_acknowledgement(0);close_acknowledgement(1)
            finally:signal.pthread_sigmask(signal.SIG_SETMASK,prior_mask)
        os._exit(0)
    pid=os.fork()
    if pid==0:
        if fault=='grandchild':
            grandchild=os.fork()
            if grandchild!=0:os._exit(0)
        if fault=='term-ignored':signal.signal(signal.SIGTERM,signal.SIG_IGN)
        with open(${JSON.stringify(pidPath)},'a') as stream:stream.write(str(os.getpid())+'\n');stream.flush()
        time.sleep(30);os._exit(0)
    time.sleep(0.1)
    if fault=='worker-exit':os._exit(3)
    return {'observed':'worker-ended'}
supervisor_entry(fixture_worker)
`;
    const child = spawn(
      '/usr/bin/python3',
      ['-I', '-c', AUTHORITY_COLLECTOR + '\n' + AUTHORITY_SUPERVISOR + '\n' + worker],
      { stdio: ['pipe', 'pipe', 'pipe'] },
    );
    const inputs = await request();
    let refusal = '';
    let output = '';
    try {
      output = await joinAuthoritySupervisor(child, inputs, inputs.nonce, performance.now() + 2000);
    } catch (error) {
      refusal = String(error);
    }
    if (fault === 'normal') {
      expect(refusal).toBe('');
      expect(JSON.parse(output)).toEqual({ observed: 'fresh' });
    } else expect(refusal).toContain('complete descendant cleanup');
    const lines = (await readFile(pidPath, 'utf8')).trim().split('\n').filter(Boolean);
    const participants =
      fault === 'setsid'
        ? lines.map(
            (line) =>
              JSON.parse(line) as {
                role: string;
                pid: number;
                pgid: number;
                sid: number;
                workerPid: number;
                workerPgid: number;
              },
          )
        : [];
    const pids = fault === 'setsid' ? participants.map(({ pid }) => pid) : lines.map(Number);
    if (!['normal', 'saturation'].includes(fault)) expect(pids.length).toBeGreaterThan(0);
    if (fault === 'setsid') {
      expect(participants).toHaveLength(2);
      expect(participants.map(({ role }) => role).sort()).toEqual(['grandchild', 'leader']);
      const leader = participants.find(({ role }) => role === 'leader');
      const grandchild = participants.find(({ role }) => role === 'grandchild');
      if (leader === undefined || grandchild === undefined)
        throw new Error('setsid fixture participation absent');
      for (const participant of participants) {
        expect(Object.keys(participant).sort()).toEqual([
          'pgid',
          'pid',
          'role',
          'sid',
          'workerPgid',
          'workerPid',
        ]);
        for (const identity of [
          participant.pid,
          participant.pgid,
          participant.sid,
          participant.workerPid,
          participant.workerPgid,
        ]) {
          expect(Number.isSafeInteger(identity)).toBe(true);
          expect(identity).toBeGreaterThan(0);
        }
        expect(participant.workerPid).toBe(participant.workerPgid);
        expect(participant.workerPid).toBe(leader.workerPid);
        expect(participant.pgid).not.toBe(participant.workerPgid);
      }
      expect(leader.sid).toBe(leader.pid);
      expect(leader.pgid).toBe(leader.pid);
      expect(grandchild.sid).toBe(leader.pid);
      expect(grandchild.pgid).toBe(leader.pid);
      expect(grandchild.pid).not.toBe(leader.pid);
    }
    for (const pid of pids) expect(exists(pid)).toBe(false);
    if (fault === 'setsid')
      console.log(
        JSON.stringify({ fixture: 'setsid-participation', participants, cleanup: 'complete' }),
      );
  },
  5000,
);

test.each([
  'before-fork',
  'after-fork',
  'closed-control',
  'supervisor-death',
  'partial-ack',
] as const)(
  'real supervisor %s keeps cleanup refusal explicit and unrelated processes alive',
  async (fault) => {
    const root = scratchSync('authority-cancel-');
    const pidPath = root + '/pid';
    await writeFile(pidPath, '');
    const controller = new AbortController();
    if (fault === 'before-fork') controller.abort();
    const worker = String.raw`
def fixture_worker(request,host):
    signal.signal(signal.SIGTERM,signal.SIG_IGN)
    with open(${JSON.stringify(pidPath)},'w') as stream:stream.write(str(os.getpid()));stream.flush()
    time.sleep(30)
    return {}
`;
    const killReady = String.raw`
original_write=os.write
def kill_after_ready(descriptor,contents):
    count=original_write(descriptor,contents)
    if descriptor==1 and b'ready' in contents:os.kill(os.getpid(),signal.SIGKILL)
    return count
os.write=kill_after_ready
`;
    const program =
      AUTHORITY_COLLECTOR +
      '\n' +
      AUTHORITY_SUPERVISOR +
      '\n' +
      worker +
      (fault === 'supervisor-death' ? killReady : '') +
      (fault === 'partial-ack'
        ? 'os.write(1,bytes([123,34,112]));os._exit(1)'
        : '\nsupervisor_entry(fixture_worker)\n');
    const child = spawn('/usr/bin/python3', ['-I', '-c', program], {
      stdio: ['pipe', 'pipe', 'pipe'],
    });
    const unrelated = spawn('/usr/bin/python3', ['-I', '-c', 'import time;time.sleep(30)'], {
      stdio: ['pipe', 'pipe', 'pipe'],
    });
    const inputs = await request();
    const joined = joinAuthoritySupervisor(
      child,
      inputs,
      inputs.nonce,
      performance.now() + 2000,
      controller.signal,
    );
    if (fault === 'after-fork' || fault === 'closed-control') {
      for (let attempt = 0; attempt < 100; attempt++) {
        if ((await readFile(pidPath, 'utf8')).length > 0) break;
        await Bun.sleep(5);
      }
      if (fault === 'closed-control') child.stdin.end();
      else controller.abort();
    }
    let refusal = '';
    try {
      await joined;
    } catch (error) {
      refusal = String(error);
    }
    try {
      expect(refusal).toContain(
        ['supervisor-death', 'partial-ack'].includes(fault)
          ? 'cleanup unknown'
          : 'complete descendant cleanup',
      );
      const recorded = (await readFile(pidPath, 'utf8')).trim();
      if (recorded !== '') expect(exists(Number(recorded))).toBe(false);
      if (unrelated.pid === undefined) throw new Error('unrelated fixture failed to launch');
      expect(exists(unrelated.pid)).toBe(true);
    } finally {
      unrelated.kill('SIGKILL');
      await new Promise<void>((resolve) =>
        unrelated.once('close', () => {
          resolve();
        }),
      );
    }
  },
  5000,
);

test.each(['wrong-coordinator', 'cleanup-gate', 'missing-echild'] as const)(
  'finite supervisor requires %s convergence',
  async (fault) => {
    const root = scratchSync('authority-converge-');
    const pidPath = root + '/pid';
    await writeFile(pidPath, '');
    const worker = String.raw`
def fixture_worker(request,host):
    with open(${JSON.stringify(pidPath)},'w') as stream:stream.write(str(os.getpid()));stream.flush()
    if ${JSON.stringify(fault)}=='missing-echild':return {}
    signal.signal(signal.SIGTERM,signal.SIG_IGN);time.sleep(30);return {}
`;
    const gate = String.raw`
opened_at=time.monotonic()+0.4
original_signal=signal.pidfd_send_signal;original_group=os.killpg
signal.pidfd_send_signal=lambda *args:original_signal(*args) if time.monotonic()>=opened_at else None
os.killpg=lambda *args:original_group(*args) if time.monotonic()>=opened_at else None
`;
    const absent = String.raw`
original_wait=os.waitpid
def missing_echild(*args):
    try:return original_wait(*args)
    except ChildProcessError:return 0,0
os.waitpid=missing_echild
`;
    const program =
      AUTHORITY_COLLECTOR +
      '\n' +
      AUTHORITY_SUPERVISOR +
      '\n' +
      worker +
      (fault === 'cleanup-gate' ? gate : fault === 'missing-echild' ? absent : '') +
      '\nsupervisor_entry(fixture_worker)\n';
    const child = spawn('/usr/bin/python3', ['-I', '-c', program], {
      stdio: ['pipe', 'pipe', 'pipe'],
    });
    const coordinator = spawn('/usr/bin/python3', ['-I', '-c', 'import time;time.sleep(30)'], {
      stdio: ['pipe', 'pipe', 'pipe'],
    });
    if (coordinator.pid === undefined) throw new Error('coordinator fixture not spawned');
    const inputs = await request();
    if (fault === 'wrong-coordinator')
      inputs.coordinator = await observeSolverProcess(coordinator.pid);
    const abort = new AbortController();
    const started = performance.now();
    const joined = joinAuthoritySupervisor(
      child,
      inputs,
      inputs.nonce,
      performance.now() + (fault === 'missing-echild' ? 450 : 2000),
      abort.signal,
    );
    if (fault !== 'missing-echild' && fault !== 'wrong-coordinator') {
      for (let attempt = 0; attempt < 100; attempt++) {
        if ((await readFile(pidPath, 'utf8')).length > 0) break;
        await Bun.sleep(5);
      }
      abort.abort();
    }
    let refusal = '';
    try {
      await joined;
    } catch (error) {
      refusal = String(error);
    }
    try {
      expect(refusal).toContain(
        fault === 'missing-echild' || fault === 'wrong-coordinator'
          ? 'cleanup unknown'
          : 'complete descendant cleanup',
      );
      if (fault === 'cleanup-gate') expect(performance.now() - started).toBeGreaterThan(300);
      const recorded = await readFile(pidPath, 'utf8');
      if (fault === 'wrong-coordinator') expect(recorded).toBe('');
      else expect(exists(Number(recorded))).toBe(false);
    } finally {
      {
        coordinator.kill('SIGKILL');
        await new Promise<void>((resolve) =>
          coordinator.once('close', () => {
            resolve();
          }),
        );
      }
    }
  },
  5000,
);

test.each(['subreaper-unavailable', 'retained-pipe'] as const)(
  'supervisor refuses %s without a clean terminal acknowledgement',
  async (fault) => {
    const worker = '\ndef fixture_worker(request,host):return {}\n';
    const unavailable = String.raw`
from types import SimpleNamespace
ctypes.CDLL=lambda *args,**kwargs:SimpleNamespace(prctl=lambda *arguments:-1)
`;
    const pipe = String.raw`
original_pipe=os.pipe;original_close=os.close;write_ends=set()
def retained_pipe():
    reading,writing=original_pipe();write_ends.add(writing);return reading,writing
def retained_close(descriptor):
    if descriptor not in write_ends:original_close(descriptor)
os.pipe=retained_pipe;os.close=retained_close
`;
    const child = spawn(
      '/usr/bin/python3',
      [
        '-I',
        '-c',
        AUTHORITY_COLLECTOR +
          '\n' +
          AUTHORITY_SUPERVISOR +
          worker +
          (fault === 'subreaper-unavailable' ? unavailable : pipe) +
          '\nsupervisor_entry(fixture_worker)\n',
      ],
      { stdio: ['pipe', 'pipe', 'pipe'] },
    );
    const inputs = await request();
    let refusal = '';
    try {
      await joinAuthoritySupervisor(child, inputs, inputs.nonce, performance.now() + 500);
    } catch (error) {
      refusal = String(error);
    }
    expect(refusal).toContain('cleanup unknown');
  },
  5000,
);

test('a retained pidfd refuses an exited identity and leaves a replacement process alive', async () => {
  const program = String.raw`
import os,signal,subprocess
first=subprocess.Popen(['/bin/sleep','30']);descriptor=os.pidfd_open(first.pid)
first.kill();first.wait()
replacement=subprocess.Popen(['/bin/sleep','30'])
try:
    try:signal.pidfd_send_signal(descriptor,signal.SIGKILL,None,0)
    except ProcessLookupError:pass
    else:raise AssertionError('recycled an exited pidfd identity')
    assert replacement.poll() is None
finally:os.close(descriptor);replacement.kill();replacement.wait()
print('ok')
`;
  const child = Bun.spawn(['/usr/bin/python3', '-I', '-c', program], {
    stdout: 'pipe',
    stderr: 'pipe',
  });
  const [stdout, stderr, code] = await Promise.all([
    new Response(child.stdout).text(),
    new Response(child.stderr).text(),
    child.exited,
  ]);
  expect(code).toBe(0);
  expect(stdout).toBe('ok\n');
  expect(stderr).toBe('');
});

test.each([
  'exact',
  'wrong-invocation',
  'wrong-executable',
  'wrong-start',
  'wrong-cgroup',
  'identity-drift',
  'ended-internal',
] as const)(
  'native sudo-shaped transport enforces %s and rejects same-executable outsiders',
  async (fault) => {
    const launcher =
      'import subprocess,sys;child=subprocess.Popen(sys.argv[2:]);raise SystemExit(child.wait())';
    const fixedExecutable = "TRANSPORT_EXECUTABLE='/usr/bin/sudo'";
    const fixedPrefix = "TRANSPORT_PREFIX=['/usr/bin/sudo','-n']";
    if (
      !AUTHORITY_SUPERVISOR.includes(fixedExecutable) ||
      !AUTHORITY_SUPERVISOR.includes(fixedPrefix)
    )
      throw new Error('fixture rejected changed fixed transport fragments');
    let supervisor = AUTHORITY_SUPERVISOR.replace(
      fixedExecutable,
      "TRANSPORT_EXECUTABLE='/usr/bin/python3'",
    ).replace(
      fixedPrefix,
      'TRANSPORT_PREFIX=' + JSON.stringify(['/usr/bin/python3', '-I', '-c', launcher, '-n']),
    );
    if (fault === 'wrong-invocation')
      supervisor = supervisor.replace('TRANSPORT_PREFIX=', "TRANSPORT_PREFIX= ['unexpected']+");
    if (fault === 'wrong-executable')
      supervisor = supervisor.replace(
        "TRANSPORT_EXECUTABLE='/usr/bin/python3'",
        "TRANSPORT_EXECUTABLE='/bin/sleep'",
      );
    if (fault === 'wrong-start' || fault === 'wrong-cgroup')
      supervisor += `\noriginal_bind=bind_transport\ndef bind_transport(request,transport,host):\n    transport=dict(transport)\n    transport[${JSON.stringify(fault === 'wrong-start' ? 'startTime' : 'cgroup')}]=${JSON.stringify(fault === 'wrong-start' ? '0' : '/foreign/transport')}\n    return original_bind(request,transport,host)\n`;
    const worker = String.raw`
def fixture_worker(request,host):
    known=validate_request(request);seen=[];host.fd_count=0
    if ${JSON.stringify(fault)}=='ended-internal':
        ended=subprocess.Popen(['/usr/bin/python3','-I','-c','import time;time.sleep(30)'],stdin=subprocess.DEVNULL,stdout=subprocess.DEVNULL,stderr=subprocess.DEVNULL)
        host.internal_processes[ended.pid]=capture_internal_process(host,ended.pid)['identity']
        ended.kill();ended.wait();assert_internal_processes(host);return {'seen':[]}
    if ${JSON.stringify(fault)}=='identity-drift':
        for pid in host.internal_processes:
            if pid not in [os.getpid(),os.getppid()]:host.internal_processes[pid]['argvSha256']='0'*64
    for pid in sorted(host.internal_processes):
        observed,openers,relevant=observe_process(host,pid,[],known,request['coordinator'])
        require(relevant and not openers,'native exact transport identity was not observed');seen.append(pid)
    outsider=subprocess.Popen(['/usr/bin/python3','-I','-c','import time;time.sleep(30)',os.readlink('/proc/self/exe'),str(known)],stdin=subprocess.DEVNULL,stdout=subprocess.DEVNULL,stderr=subprocess.DEVNULL)
    try:
        try:observe_process(host,outsider.pid,[],known,request['coordinator'])
        except Refusal:pass
        else:raise AssertionError('blanket-exempted same-executable outsider')
    finally:outsider.kill();outsider.wait()
    return {'seen':seen}
supervisor_entry(fixture_worker)
`;
    const program = AUTHORITY_COLLECTOR + '\n' + supervisor + '\n' + worker;
    const child = spawn(
      '/usr/bin/python3',
      ['-I', '-c', launcher, '-n', '/usr/bin/python3', '-I', '-c', program],
      { stdio: ['pipe', 'pipe', 'pipe'] },
    );
    const inputs = await request();
    let output = '';
    let refusal = '';
    try {
      output = await joinAuthoritySupervisor(child, inputs, inputs.nonce, performance.now() + 3000);
    } catch (error) {
      refusal = String(error);
    }
    if (fault !== 'exact') {
      expect(refusal).toContain(
        fault === 'identity-drift' || fault === 'ended-internal'
          ? 'complete descendant cleanup'
          : 'cleanup unknown',
      );
      return;
    }
    expect(refusal).toBe('');
    const observed: unknown = JSON.parse(output);
    if (
      observed === null ||
      typeof observed !== 'object' ||
      !('seen' in observed) ||
      !Array.isArray(observed.seen)
    )
      throw new Error('native transport fixture inventory missing');
    expect(observed.seen).toHaveLength(3);
    expect(observed.seen).toContain(child.pid);
  },
  5000,
);

test.each(['normal', 'driver-error'] as const)(
  'native coordinator death cleans the bound supervisor worker and is fully reaped by its scratch parent (%s)',
  async (fault) => {
    const root = scratchSync('authority-native-coordinator-');
    const pidPath = root + '/pids';
    const pendingPath = root + '/pids.pending';
    const openedPath = root + '/opened';
    const releasePath = root + '/release';
    const reapedPath = root + '/reaped';
    const diagnosticsPath = root + '/coordinator-stderr';
    await writeFile(diagnosticsPath, '', { flag: 'wx' });
    // Proof: writing the final path before this held JSON write failed both native
    // variants with "PID inventory published before complete write"; sibling rename passed.
    const worker = String.raw`
def fixture_worker(request,host):
    with open(${JSON.stringify(pendingPath)},'x') as stream:
        with open(${JSON.stringify(openedPath)},'x'):pass
        while not os.path.exists(${JSON.stringify(releasePath)}):time.sleep(0.01)
        json.dump(list(host.internal_processes),stream);stream.flush()
    os.rename(${JSON.stringify(pendingPath)},${JSON.stringify(pidPath)})
    time.sleep(30);return {}
supervisor_entry(fixture_worker)
`;
    const program = AUTHORITY_COLLECTOR + '\n' + AUTHORITY_SUPERVISOR + '\n' + worker;
    const inputs = await request();
    const harness = `import {spawn} from 'node:child_process';import {joinAuthoritySupervisor} from ${JSON.stringify(import.meta.dir + '/installed-authority-supervision.ts')};import {observeSolverProcess} from ${JSON.stringify(import.meta.dir + '/solver-host.ts')};const request=${JSON.stringify(inputs)};request.coordinator=await observeSolverProcess(process.pid);const child=spawn('/usr/bin/python3',['-I','-c',${JSON.stringify(program)}],{stdio:['pipe','pipe','pipe']});await joinAuthoritySupervisor(child,request,request.nonce,performance.now()+3500);`;
    const driver = String.raw`
import ctypes,os,subprocess,time,json,signal
libc=ctypes.CDLL(None);assert libc.prctl(36,1,0,0,0)==0
diagnostics=open(${JSON.stringify(diagnosticsPath)},'wb')
coordinator=subprocess.Popen([${JSON.stringify(process.execPath)},'-e',${JSON.stringify(harness)}],stdin=subprocess.DEVNULL,stdout=subprocess.DEVNULL,stderr=diagnostics)
try:
    deadline=time.monotonic()+3
    while not os.path.exists(${JSON.stringify(openedPath)}):
        assert coordinator.poll() is None and time.monotonic()<deadline
        time.sleep(0.01)
    assert not os.path.exists(${JSON.stringify(pidPath)}),'PID inventory published before complete write'
    with open(${JSON.stringify(releasePath)},'x'):pass
    while not os.path.exists(${JSON.stringify(pidPath)}):
        assert coordinator.poll() is None and time.monotonic()<deadline
        time.sleep(0.01)
    with open(${JSON.stringify(pidPath)}) as stream:pids=json.load(stream)
    if ${JSON.stringify(fault)}=='driver-error':raise RuntimeError('injected driver failure after publication')
finally:
    if coordinator.poll() is None:coordinator.kill()
    coordinator.wait()
    diagnostics.close()
    deadline=time.monotonic()+4
    while True:
        try:pid,status=os.waitpid(-1,os.WNOHANG)
        except ChildProcessError:break
        assert time.monotonic()<deadline
        if pid==0:time.sleep(0.01)
    with open(${JSON.stringify(reapedPath)},'x') as stream:stream.write('reaped\n')
assert all(not os.path.exists('/proc/'+str(pid)) for pid in pids)
print('ok')
`;
    const child = Bun.spawn(['/usr/bin/python3', '-I', '-c', driver], {
      stdout: 'pipe',
      stderr: 'pipe',
    });
    const [stdout, stderr, code] = await Promise.all([
      new Response(child.stdout).text(),
      new Response(child.stderr).text(),
      child.exited,
    ]);
    const coordinatorStderr = await readFile(diagnosticsPath, 'utf8');
    const driverReported =
      fault === 'normal'
        ? stderr === ''
        : stripVTControlCharacters(stderr).includes(
            'RuntimeError: injected driver failure after publication',
          );
    if (!driverReported || coordinatorStderr !== '' || code !== (fault === 'normal' ? 0 : 1))
      throw new Error(
        'Unexpected coordinator fixture outcome ' +
          JSON.stringify({ code, stderr, coordinatorStderr }),
      );
    expect(stdout).toBe(fault === 'normal' ? 'ok\n' : '');
    expect(await readFile(reapedPath, 'utf8')).toBe('reaped\n');
    const pids: unknown = JSON.parse(await readFile(pidPath, 'utf8'));
    if (!Array.isArray(pids) || pids.length === 0)
      throw new Error('fixture PID inventory is absent');
    const recorded: readonly unknown[] = pids;
    for (const pid of recorded) {
      if (typeof pid !== 'number' || !Number.isSafeInteger(pid) || pid <= 0)
        throw new Error('fixture PID inventory is malformed');
      expect(exists(pid)).toBe(false);
    }
  },
  8000,
);

for (const fault of ['envelope-size', 'serialization', 'expired'] as const) {
  test(`strict initial envelope retains unsent child custody: ${fault}`, async () => {
    const root = scratchSync('authority-strict-');
    const receivedPath = root + '/received';
    const child = spawn(
      '/usr/bin/python3',
      [
        '-I',
        '-c',
        `
import select,sys
ready,_,_=select.select([sys.stdin.buffer],[],[],2)
contents=sys.stdin.buffer.readline() if ready else b'NO_EOF'
open(${JSON.stringify(receivedPath)},'wb').write(contents)
`,
      ],
      { stdio: ['pipe', 'pipe', 'pipe'] },
    );
    let serializations = 0;
    const small = { owned: 'deadline-fixture' };
    let supplied: unknown =
      fault === 'envelope-size'
        ? { padding: 'x'.repeat(65480) }
        : {
            toJSON() {
              serializations++;
              return small;
            },
          };
    if (fault === 'serialization') {
      const cycle: Record<string, unknown> = {};
      cycle['self'] = cycle;
      supplied = cycle;
    }
    const deadline = performance.now() + (fault === 'expired' ? -1 : 4000);
    let refusal: unknown;
    try {
      await joinAuthoritySupervisor(child, supplied, 'a'.repeat(64), deadline, undefined, {
        initialEnvelope: 'bounded',
      });
    } catch (cause) {
      refusal = cause;
    }
    expect(refusal).toBeInstanceOf(AuthorityCleanupUnknown);
    expect((await readFile(receivedPath)).byteLength).toBe(0);
    if (fault === 'expired') {
      expect(Buffer.byteLength(JSON.stringify(small))).toBeLessThan(65536);
      expect(serializations).toBe(0);
    }
  }, 10000);
}

test('strict supervisor cancels an abort delivered after transport observation before listener registration', async () => {
  const root = scratchSync('authority-strict-abort-');
  const entryPath = root + '/worker-entry';
  const inputs = await request();
  const controller = new AbortController();
  const supplied = {
    ...inputs,
    toJSON() {
      controller.abort();
      return inputs;
    },
  };
  const worker = `\ndef fixture_worker(request,host):\n    open(${JSON.stringify(entryPath)},'w').write('entered')\n    return {'observed':'fresh'}\n`;
  const child = spawn(
    '/usr/bin/python3',
    [
      '-I',
      '-c',
      AUTHORITY_COLLECTOR +
        '\n' +
        worker +
        '\n' +
        AUTHORITY_SUPERVISOR +
        '\nsupervisor_entry(fixture_worker)\n',
    ],
    { stdio: ['pipe', 'pipe', 'pipe'] },
  );
  let refused = false;
  try {
    await joinAuthoritySupervisor(
      child,
      supplied,
      inputs.nonce,
      performance.now() + 3000,
      controller.signal,
      { initialEnvelope: 'bounded' },
    );
  } catch (cause) {
    expect(String(cause)).toContain('refused after complete descendant cleanup');
    refused = true;
  }
  expect(refused).toBe(true);
  expect(await Bun.file(entryPath).exists()).toBe(false);
});

test('strict actual supervisor transmits one exact UTF-8 envelope and joins clean terminal and EOF', async () => {
  const root = scratchSync('authority-strict-valid-');
  const receivedPath = root + '/received';
  const inputs = await request();
  const needle = inputs.writerPaths.at(7);
  if (needle === undefined) throw new Error('fixture writer slot missing');
  needle.path = '/fixture/é"\\launch';
  let serializations = 0;
  const supplied = {
    ...inputs,
    toJSON() {
      serializations++;
      return inputs;
    },
  };
  const fixture = `
_original_read=os.read
_initial=bytearray()
_recorded=False
def fixture_read(descriptor,limit):
    global _recorded
    content=_original_read(descriptor,limit)
    if descriptor==0 and not _recorded:
        _initial.extend(content)
        if b'\\n' in _initial:
            open(${JSON.stringify(receivedPath)},'wb').write(_initial)
            _recorded=True
    return content
os.read=fixture_read
def fixture_worker(request,host):return {'observed':'fresh'}
`;
  const child = spawn(
    '/usr/bin/python3',
    [
      '-I',
      '-c',
      AUTHORITY_COLLECTOR +
        '\n' +
        fixture +
        '\n' +
        AUTHORITY_SUPERVISOR +
        '\nsupervisor_entry(fixture_worker)\n',
    ],
    { stdio: ['pipe', 'pipe', 'pipe'] },
  );
  if (child.pid === undefined) throw new Error('fixture child PID missing');
  const transport = await observeSolverProcess(child.pid);
  const output = await joinAuthoritySupervisor(
    child,
    supplied,
    inputs.nonce,
    performance.now() + 3000,
    undefined,
    { initialEnvelope: 'bounded' },
  );
  expect(JSON.parse(output)).toEqual({ observed: 'fresh' });
  expect(serializations).toBe(1);
  const bytes = await readFile(receivedPath);
  const decoded: unknown = JSON.parse(bytes.toString('utf8'));
  const envelope = readClosed(decoded, ['request', 'transport', 'budgetSeconds']);
  expect(envelope['transport']).toEqual(transport);
  expect(envelope['request']).toEqual(inputs);
  expect(
    bytes.equals(
      Buffer.from(
        JSON.stringify({ request: inputs, transport, budgetSeconds: envelope['budgetSeconds'] }) +
          '\n',
      ),
    ),
  ).toBe(true);
  expect(bytes.byteLength).toBeGreaterThan(bytes.toString('utf8').length);
});

test('strict ready expiry cancels without renewing original deadline or entering actual worker', async () => {
  const root = scratchSync('authority-strict-ready-expiry-');
  const readyPath = root + '/ready';
  const entryPath = root + '/entry';
  const inputs = await request();
  const fixture = `
_original_write=os.write
def fixture_write(descriptor,content):
    if descriptor==1 and b'"phase":"ready"' in content:open(${JSON.stringify(readyPath)},'w').write('ready')
    return _original_write(descriptor,content)
os.write=fixture_write
def fixture_worker(request,host):
    open(${JSON.stringify(entryPath)},'w').write('entered')
    return {'observed':'fresh'}
`;
  const child = spawn(
    '/usr/bin/python3',
    [
      '-I',
      '-c',
      AUTHORITY_COLLECTOR +
        '\n' +
        fixture +
        '\n' +
        AUTHORITY_SUPERVISOR +
        '\nsupervisor_entry(fixture_worker)\n',
    ],
    { stdio: ['pipe', 'pipe', 'pipe'] },
  );
  const now = performance.now.bind(performance);
  const deadline = now() + 3000;
  const clock = spyOn(performance, 'now').mockImplementation(() =>
    existsSync(readyPath) ? deadline + 1 : now(),
  );
  try {
    await rejects(
      joinAuthoritySupervisor(child, inputs, inputs.nonce, deadline, undefined, {
        initialEnvelope: 'bounded',
      }),
      /refused after complete descendant cleanup/,
    );
    expect(existsSync(readyPath)).toBe(true);
    expect(existsSync(entryPath)).toBe(false);
  } finally {
    clock.mockRestore();
  }
});

test('strict original exit retains a real descendant pipe until attended retirement and never fabricates clean terminal', async () => {
  const root = scratchSync('authority-strict-pipe-');
  const releasePath = root + '/retire';
  const child = spawn(
    '/usr/bin/python3',
    [
      '-I',
      '-c',
      `
import os,sys,time
sys.stdin.buffer.readline()
if os.fork()==0:
    while not os.path.exists(${JSON.stringify(releasePath)}):time.sleep(0.01)
    os._exit(0)
os._exit(0)
`,
    ],
    { stdio: ['pipe', 'pipe', 'pipe'] },
  );
  const exited = new Promise<void>((settle) => {
    child.once('exit', () => {
      settle();
    });
  });
  let settled = false;
  const joined = joinAuthoritySupervisor(
    child,
    { owned: 'fixture' },
    'a'.repeat(64),
    performance.now() + 200,
    undefined,
    { initialEnvelope: 'bounded' },
  ).then(
    () => {
      settled = true;
      throw new Error('unexpected strict success');
    },
    (cause: unknown) => {
      settled = true;
      return cause;
    },
  );
  try {
    await exited;
    await Bun.sleep(250);
    expect(settled).toBe(false);
  } finally {
    await writeFile(releasePath, 'attended fixture retirement');
  }
  expect(await joined).toBeInstanceOf(AuthorityCleanupUnknown);
});

for (const byteLength of [65536, 65537]) {
  test(`strict actual envelope accounts for transport budget and newline at ${String(byteLength)} UTF-8 bytes`, async () => {
    const root = scratchSync('authority-strict-boundary-');
    const receivedPath = root + '/received';
    const child = spawn(
      '/usr/bin/python3',
      [
        '-I',
        '-c',
        `import sys;open(${JSON.stringify(receivedPath)},'wb').write(sys.stdin.buffer.readline())`,
      ],
      { stdio: ['pipe', 'pipe', 'pipe'] },
    );
    if (child.pid === undefined) throw new Error('fixture PID missing');
    const transport = await observeSolverProcess(child.pid);
    const overhead = Buffer.byteLength(
      JSON.stringify({ request: { padding: '' }, transport, budgetSeconds: 3 }) + '\n',
    );
    const supplied = { padding: 'x'.repeat(byteLength - overhead) };
    expect(Buffer.byteLength(JSON.stringify(supplied))).toBeLessThan(65536);
    const clock = spyOn(performance, 'now').mockReturnValue(1000);
    try {
      await rejects(
        joinAuthoritySupervisor(child, supplied, 'a'.repeat(64), 4000, undefined, {
          initialEnvelope: 'bounded',
        }),
        AuthorityCleanupUnknown,
      );
      expect((await readFile(receivedPath)).byteLength).toBe(byteLength === 65536 ? 65536 : 0);
    } finally {
      clock.mockRestore();
    }
  });
}

test('strict encoding that exhausts original deadline transmits zero bytes after one serialization', async () => {
  const root = scratchSync('authority-strict-encoding-expiry-');
  const receivedPath = root + '/received';
  const child = spawn(
    '/usr/bin/python3',
    [
      '-I',
      '-c',
      `import sys;open(${JSON.stringify(receivedPath)},'wb').write(sys.stdin.buffer.readline())`,
    ],
    { stdio: ['pipe', 'pipe', 'pipe'] },
  );
  let serialized = 0;
  const clock = spyOn(performance, 'now').mockReturnValue(1000);
  const supplied = {
    toJSON() {
      serialized++;
      clock.mockReturnValue(4001);
      return { owned: 'fixture' };
    },
  };
  try {
    await rejects(
      joinAuthoritySupervisor(child, supplied, 'a'.repeat(64), 4000, undefined, {
        initialEnvelope: 'bounded',
      }),
      AuthorityCleanupUnknown,
    );
    expect(serialized).toBe(1);
    expect((await readFile(receivedPath)).byteLength).toBe(0);
  } finally {
    clock.mockRestore();
  }
});

test('strict ready crossing expiry sends cancellation and no actual start frame', async () => {
  const root = scratchSync('authority-strict-crossing-');
  const readyPath = root + '/ready';
  const controlPath = root + '/controls';
  await writeFile(controlPath, '');
  const inputs = await request();
  const fixture = `
_original_write=os.write
_original_read=os.read
_received_initial=False
def fixture_write(descriptor,content):
    if descriptor==1 and b'"phase":"ready"' in content:open(${JSON.stringify(readyPath)},'w').write('ready')
    return _original_write(descriptor,content)
def fixture_read(descriptor,limit):
    global _received_initial
    content=_original_read(descriptor,limit)
    if descriptor==0:
        if _received_initial:open(${JSON.stringify(controlPath)},'ab').write(content)
        elif b'\\n' in content:_received_initial=True
    return content
os.write=fixture_write
os.read=fixture_read
def fixture_worker(request,host):return {'observed':'fresh'}
`;
  const child = spawn(
    '/usr/bin/python3',
    [
      '-I',
      '-c',
      AUTHORITY_COLLECTOR +
        '\n' +
        fixture +
        '\n' +
        AUTHORITY_SUPERVISOR +
        '\nsupervisor_entry(fixture_worker)\n',
    ],
    { stdio: ['pipe', 'pipe', 'pipe'] },
  );
  const now = performance.now.bind(performance);
  const deadline = now() + 3000;
  let readyReads = 0;
  const clock = spyOn(performance, 'now').mockImplementation(() => {
    if (!existsSync(readyPath)) return now();
    readyReads++;
    return readyReads === 1 ? deadline - 1 : deadline + 1;
  });
  try {
    await rejects(
      joinAuthoritySupervisor(child, inputs, inputs.nonce, deadline, undefined, {
        initialEnvelope: 'bounded',
      }),
      /refused after complete descendant cleanup/,
    );
    const controls = await readFile(controlPath, 'utf8');
    expect(readyReads).toBeGreaterThanOrEqual(2);
    expect(controls).not.toMatch(/^start /m);
    expect(controls).toMatch(/^cancel /m);
  } finally {
    clock.mockRestore();
  }
});
