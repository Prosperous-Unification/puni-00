import { expect, test } from 'bun:test';

test('native overlap joins successful peers and retires both scopes on any failure', () => {
  const module = JSON.stringify(new URL('./gate-overlap.ts', import.meta.url).pathname);
  const gateModule = JSON.stringify(new URL('./gate-remote.ts', import.meta.url).pathname);
  const script = `
    import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
    import { join } from 'node:path';
    import { runOverlap, scopedCommand } from ${module};
    import { gatePeerGroup } from ${gateModule};
    const relative = readFileSync('/proc/self/cgroup','utf8').trim().split(':').at(-1);
    const scope = '/sys/fs/cgroup' + relative;
    const payload = join(scope,'payload');
    const overlap = join(scope,'overlap');
    mkdirSync(payload);
    writeFileSync(join(payload,'cgroup.procs'), String(process.pid));
    writeFileSync(join(scope,'cgroup.subtree_control'), '+cpu +memory +pids');
    mkdirSync(overlap);
    const peer = (name, code) => {
      const group = join(overlap,name);
      mkdirSync(group, { recursive: true });
      return {
        scope: group,
        env: process.env,
        argv: scopedCommand(group, [process.execPath, '-e', code]),
      };
    };
    const wbs = peer('wbs', 'await Bun.sleep(50)');
    const released = 'const input = new Uint8Array(await Bun.stdin.arrayBuffer());' +
      'if (input.length !== 1 || input[0] !== 1) throw Error("missing native WBS completion");' +
      'if (!(await Bun.file(' + JSON.stringify(join(wbs.scope,'cgroup.events')) +
      ').text()).includes("populated 0")) throw Error("WBS was still active at release");';
    const remote = peer('remote', released + 'console.log("fresh Remote output")');
    if ((await runOverlap(overlap, remote, wbs)).trim() !== 'fresh Remote output')
      throw Error('Remote witness missing');
    const command = (workload, code) => ({
      ...workload,
      argv: scopedCommand(workload.scope, [process.execPath, '-e', code]),
    });
    const detach =
      'Bun.spawn(["/usr/bin/setsid","/bin/sleep","60"],{stdout:"inherit",stderr:"inherit"}).unref();';
    const linger = 'await Bun.sleep(60_000)';
    async function refuse(remote, wbs, expected, mode) {
      try {
        await runOverlap(overlap, remote, wbs, mode);
        throw Error('both peers unexpectedly succeeded');
      } catch (cause) {
        if (!String(cause).includes(expected)) throw cause;
      }
      if (!readFileSync(join(overlap,'cgroup.events'),'utf8').includes('populated 0'))
        throw Error('native overlap scope still contains descendants');
    }
    await refuse(command(remote, 'await Bun.sleep(150); process.exit(23)'),
      command(wbs, detach + linger), 'Remote exited 23');
    await refuse(remote, command(wbs, 'await Bun.sleep(150); process.exit(24)'), 'WBS exited 24');
    await refuse(remote, command(wbs, detach + 'process.exit(0)'),
      'WBS left members in its gate scope after exit');
    await refuse(command(remote, detach + 'process.exit(0)'), command(wbs, linger),
      'Remote left members in its gate scope after exit');
    await refuse(command(remote, linger),
      { ...wbs, argv: ['/nonexistent/puni-gate-proof'] }, '/nonexistent/puni-gate-proof');
    writeFileSync(join(overlap, 'cgroup.subtree_control'), '+cpu +memory +pids');
    mkdirSync(join(remote.scope, 'manager'));
    writeFileSync(join(remote.scope, 'cgroup.subtree_control'), '+cpu +memory +pids');
    const restGroup = gatePeerGroup({ remote: remote.scope, wbs: wbs.scope }, '--rest');
    const lateRemote = (code) => ({
      ...remote, argv: scopedCommand(restGroup, [process.execPath, '-e', code]),
    });
    const rest = lateRemote(
      'if ((await Bun.stdin.arrayBuffer()).byteLength !== 0) throw Error("received a Storage release");' +
      'console.log("fresh Remote rest output")');
    if ((await runOverlap(overlap, rest, wbs, 'independent')).trim() !== 'fresh Remote rest output')
      throw Error('Remote rest witness missing');
    await refuse(lateRemote('process.exit(23)'), command(wbs, detach + linger),
      'Remote exited 23', 'independent');
    await refuse(lateRemote(detach + linger), command(wbs, 'process.exit(24)'),
      'Workspace and Twilight exited 24', 'independent');
    console.log('native peers settled');
  `;
  const child = Bun.spawnSync(
    [
      'systemd-run',
      '--user',
      '--quiet',
      '--scope',
      '--collect',
      '-p',
      'Delegate=yes',
      '--',
      process.execPath,
      '--eval',
      script,
    ],
    { stdout: 'pipe', stderr: 'pipe', timeout: 20000, killSignal: 'SIGKILL' },
  );
  expect(child.exitCode, child.stderr.toString()).toBe(0);
  expect(child.stdout.toString()).toContain('native peers settled');
  expect(
    child.stdout
      .toString()
      .split('\n')
      .filter((line) => line === 'fresh Remote output'),
  ).toHaveLength(1);
}, 30000);

test('the Remote checkout subprocess starts inside its assigned cgroup', () => {
  const overlapModule = new URL('./gate-overlap.ts', import.meta.url).pathname;
  const remoteModule = new URL('./host-qualification.ts', import.meta.url).pathname;
  const dashModule = new URL(
    '../../../apps/twilight-structure/twilight-dash/cli/src/ops/gate-remote-scope.ts',
    import.meta.url,
  ).pathname;
  const id = crypto.randomUUID();
  const script = `
    import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
    import { tmpdir } from 'node:os';
    import { dirname, join } from 'node:path';
    import { prepareRemoteGate } from ${JSON.stringify(dashModule)};
    import { runOverlap, scopedCommand } from ${JSON.stringify(overlapModule)};
    const scratch = mkdtempSync(join(tmpdir(), 'gate-overlap-startup-'));
    const witness = join(scratch, 'git-membership');
    const head = 'a'.repeat(40);
    const env = {
      ...process.env,
      DASH_JOB_ID: ${JSON.stringify(id)},
      DASH_JOB_TYPE: 'gate',
      DASH_JOB_REMOTE_HEAD: head,
      DASH_JOB_UNIT_GATE_TREE: process.cwd(),
      DASH_JOB_REMOTE_QUALIFICATION: '1',
      PATH: scratch + ':' + process.env.PATH,
      PROOF_WITNESS: witness,
    };
    delete env.NODE_OPTIONS;
    delete env.BUN_OPTIONS;
    for (const name of Object.keys(env)) if (name.startsWith('GIT_')) delete env[name];
    prepareRemoteGate(env);
    const remote = env.DASH_JOB_REMOTE_SCOPE;
    const overlap = dirname(remote);
    const wbs = join(overlap, 'wbs');
    const git = [
      '#!' + process.execPath,
      'import { readFileSync, writeFileSync } from "node:fs";',
      'const membership = readFileSync("/proc/self/cgroup","utf8").trim().slice(3);',
      'writeFileSync(process.env.PROOF_WITNESS, JSON.stringify({ path: "/sys/fs/cgroup" + membership, pid: process.pid }));',
      'await Bun.sleep(60_000);',
    ].join('\\n');
    writeFileSync(join(scratch, 'git'), git + '\\n', { mode: 0o700 });
    const failAfterGit = [
      'import { existsSync } from "node:fs";',
      'const until = performance.now() + 5000;',
      'while (!existsSync(process.env.PROOF_WITNESS) && performance.now() < until) await Bun.sleep(25);',
      'process.exit(existsSync(process.env.PROOF_WITNESS) ? 24 : 25);',
    ].join('\\n');
    try {
      try {
        await runOverlap(overlap, {
          scope: remote, env, argv: [process.execPath, ${JSON.stringify(remoteModule)}, '--gate', head, scratch],
        }, {
          scope: wbs, env, argv: scopedCommand(wbs, [process.execPath, '-e', failAfterGit]),
        });
        throw Error('both peers unexpectedly succeeded');
      } catch (cause) {
        if (!String(cause).includes('WBS exited 24')) throw cause;
      }
      const { path, pid } = JSON.parse(readFileSync(witness, 'utf8'));
      if (path !== remote) {
        if (existsSync('/proc/' + pid)) process.kill(pid, 'SIGKILL');
        throw Error('Git checkout subprocess started outside the Remote cgroup: ' + path);
      }
      console.log('Remote startup settled');
    } finally {
      rmSync(scratch, { recursive: true, force: true });
    }
  `;
  const child = Bun.spawnSync(
    [
      'systemd-run',
      '--user',
      '--quiet',
      '--scope',
      '--collect',
      '--unit=dash-job-' + id,
      '-p',
      'Delegate=yes',
      '--',
      process.execPath,
      '--eval',
      script,
    ],
    { stdout: 'pipe', stderr: 'pipe', timeout: 20000, killSignal: 'SIGKILL' },
  );
  expect(child.exitCode, child.stderr.toString()).toBe(0);
  expect(child.stdout.toString()).toContain('Remote startup settled');
}, 30000);
