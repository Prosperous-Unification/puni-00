import { randomUUID } from 'node:crypto';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir, userInfo } from 'node:os';
import { join } from 'node:path';

import { createLaunch } from '@shared/bun-startup';
import { expect, test } from 'bun:test';

import { monotonicClock, wallClock } from '../../clock';
import { ampleHost, fixtureGit, hostPoolFixture } from '../../resources/host-pool.test.fixture';
import { privateLegacyLock } from '../../resources/legacy-lock.test.fixture';
import { opsHandlers } from '../commands';
import { gateRemoteScope, prepareRemoteGate, verifyRemoteGateCoverage } from '../gate-remote-scope';
import { runHostJob } from '../job-run';
import { catalogueCheckout, catalogueOf } from '../ops.test.fixture';
import { OpsRefusal } from '../refusal';
import { HostJobRunRecords } from '../run-records';
import { linuxScopeTelemetry, scopeUnitOf } from '../scope';

test('an ordinary helper does not pass on a supplied Remote scope', () => {
  const values: Record<string, string> = {
    [gateRemoteScope]: '/outside',
    DASH_JOB_OVERLAP_LIMITS: '{}',
  };
  prepareRemoteGate(values);
  expect(values).toEqual({});
});

test('Remote gate evidence rejects missing, repeated, stale or failed coverage', () => {
  const scratch = mkdtempSync(join(tmpdir(), 'gate-remote-coverage-'));
  const head = 'a'.repeat(40);
  const job = randomUUID();
  const env = { TMPDIR: scratch, DASH_JOB_REMOTE_HEAD: head, DASH_JOB_ID: job };
  const receipt = (leaf: string) => ({ head, leaf, fresh: true, exitCode: 0, tests: 1 });
  const isolated = [
    'model',
    'model-continuation',
    'source',
    'source-restoration',
    'participant-policy',
    'complete-activation',
    'storage',
  ].map(receipt);
  const rest = receipt('rest');
  const run = (overrides: Record<string, unknown> = {}) => {
    writeFileSync(
      join(scratch, 'remote-gate-coverage.json'),
      JSON.stringify({
        head,
        job,
        isolated,
        rest,
        caddy: 'passed',
        wbs: 'passed',
        ...overrides,
      }),
    );
    verifyRemoteGateCoverage(env);
  };
  try {
    expect(() => {
      verifyRemoteGateCoverage(env);
    }).toThrow('ENOENT');
    expect(run).not.toThrow();
    expect(() => {
      run({ isolated: isolated.slice(1) });
    }).toThrow('missing');
    expect(() => {
      run({ isolated: [...isolated, isolated[0]] });
    }).toThrow('repeated');
    expect(() => {
      run({ rest: { ...rest, head: 'b'.repeat(40) } });
    }).toThrow('admitted coverage');
    expect(() => {
      run({ caddy: 'failed' });
    }).toThrow('admitted coverage');
    expect(() => {
      run({ wbs: undefined });
    }).toThrow('admitted coverage');
    expect(() => {
      run({ wbs: 'failed' });
    }).toThrow('admitted coverage');
    expect(() => {
      run({ job: randomUUID() });
    }).toThrow('admitted coverage');
  } finally {
    rmSync(scratch, { recursive: true, force: true });
  }
});

test('native Dash scope keeps attribution to the original helper after delegation', () => {
  const script = `
    import { readFileSync } from 'node:fs';
    import { gateRemoteRequest, gateRemoteScope, hasRemoteGateKeeper, prepareRemoteGate } from ${JSON.stringify(join(import.meta.dir, '../gate-remote-scope.ts'))};
    import { isDelegatedScope, linuxScopeTelemetry, scopeSubtreeMembers } from ${JSON.stringify(join(import.meta.dir, '../scope.ts'))};
    const [id, unit, fault] = process.argv.slice(1);
    if (!isDelegatedScope(unit, process.env)) throw Error('native scope is not delegated');
    const telemetry = linuxScopeTelemetry();
    const scope = telemetry.cgroupOf(process.pid);
    const values = { [gateRemoteRequest]: '1', [gateRemoteScope]: '/outside', DASH_JOB_ID: fault === 'identity' ? 'a'.repeat(32) : id, DASH_JOB_TYPE: 'gate' };
    prepareRemoteGate(values);
    const remote = values[gateRemoteScope];
    const overlap = '/sys/fs/cgroup' + scope + '/overlap';
    if (remote !== overlap + '/remote' || gateRemoteRequest in values)
      throw Error('Remote scope handoff is not bound to its overlap group');
    const limits = JSON.parse(values.DASH_JOB_OVERLAP_LIMITS);
    const expected = {
      [overlap]: ['550000 100000', '9126805504', '0', '4096'],
      [overlap + '/remote']: ['400000 100000', '6442450944', '0', '2048'],
      [overlap + '/wbs']: ['200000 100000', '5368709120', '0', '2048'],
    };
    const names = ['cpu.max', 'memory.max', 'memory.swap.max', 'pids.max'];
    for (const [path, values] of Object.entries(expected)) {
      for (const [index, name] of names.entries()) {
        if (readFileSync(path + '/' + name, 'utf8').trim() !== values[index])
          throw Error('Unexpected native overlap limit: ' + name);
      }
    }
    if (limits.overlap['memory.max'] !== expected[overlap][1] ||
        limits.wbs['cpu.max'] !== expected[overlap + '/wbs'][0])
      throw Error('Overlap handoff differs from its live controls');
    if (telemetry.members(scope).length !== 0 || !hasRemoteGateKeeper(telemetry, scope, process.pid))
      throw Error('Remote keeper is not at its exact payload subgroup');
    const counters = telemetry.read(scope);
    if (counters.memoryPeak < 1 || counters.pidsCurrent < 1) throw Error('root measurements are absent');
    if (readFileSync(remote + '/memory.swap.max','utf8').trim() !== '0') throw Error('unexpected swap');
    const former = Bun.spawn([process.execPath, '-e', ''], { stdout: 'ignore', stderr: 'ignore' });
    if (await former.exited !== 0) throw Error('former worker did not exit normally');
    const descendant = Bun.spawn([process.execPath, '-e', 'await Bun.stdin.text()'], { stdin: 'pipe' });
    try {
      if (!scopeSubtreeMembers(telemetry, scope, id).includes(descendant.pid)) throw Error('surviving worker absent');
      if (hasRemoteGateKeeper(telemetry, scope, former.pid)) throw Error('other members concealed keeper loss');
    } finally {
      descendant.stdin.end();
      await descendant.exited;
    }
    console.log('qualified scope and keeper');
  `;
  const run = (fault: 'none' | 'identity' | 'delegate') => {
    const id = randomUUID();
    const unit = scopeUnitOf(id);
    return Bun.spawnSync(
      [
        'systemd-run',
        '--user',
        '--quiet',
        '--scope',
        '--collect',
        '--unit',
        unit,
        ...(fault === 'delegate' ? [] : ['-p', 'Delegate=yes']),
        '--',
        process.execPath,
        '--eval',
        script,
        id,
        unit,
        fault,
      ],
      { stdout: 'pipe', stderr: 'pipe', timeout: 10_000, killSignal: 'SIGKILL' },
    );
  };
  const admitted = run('none');
  expect(admitted.exitCode, admitted.stderr.toString()).toBe(0);
  expect(admitted.stdout.toString().trim()).toBe('qualified scope and keeper');
  const unrelated = run('identity');
  expect(unrelated.exitCode).toBe(1);
  expect(unrelated.stderr.toString()).toContain('requires an admitted gate');
  const ordinary = run('delegate');
  expect(ordinary.exitCode).toBe(1);
  expect(ordinary.stderr.toString()).toContain('native scope is not delegated');
});

test('protected Remote gate settles a complete witness and refuses a zero exit without coverage', async () => {
  const pool = hostPoolFixture({
    cpuCores: 6,
    memoryGib: 9,
    headroom: { cpuCores: 0, memoryGib: 0 },
    gateTrees: 0,
    credential: `wbs_mk_${randomUUID()}.${'k'.repeat(43)}`,
  });
  try {
    const checkout = catalogueCheckout(join(pool.base, 'launcher'), [
      { id: 'gate', cpuCores: 6, memoryGib: 9, argumentProfile: '<sha>', maxRuntimeMinutes: 480 },
    ]);
    const payload = join(checkout, 'bin/h2puni-gate-payload.sh');
    writeFileSync(
      payload,
      '#!/bin/bash\nset -euo pipefail\nexec "$PROOF_BUN" "$PWD/witness.ts" "$1"\n',
      {
        mode: 0o755,
      },
    );
    writeFileSync(
      join(checkout, 'witness.ts'),
      `
      import { readFileSync, writeFileSync } from 'node:fs';
      import { join } from 'node:path';
      const head = process.argv[2];
      const { DASH_JOB_ID: job, DASH_JOB_REMOTE_HEAD: selected,
        DASH_JOB_REMOTE_SCOPE: scope, TMPDIR: scratch, PROOF_WITNESS: witness } = process.env;
      if (!job || !scope || !scratch || selected !== head || 'DASH_JOB_REMOTE_QUALIFICATION' in process.env)
        throw Error('invalid Remote handoff');
      if (!readFileSync('/proc/self/cgroup', 'utf8').trim().endsWith('/payload') ||
          readFileSync(join(scope, 'memory.swap.max'), 'utf8').trim() !== '0')
        throw Error('invalid Remote scope');
      const receipt = (leaf: string) => ({ head, leaf, fresh: true, exitCode: 0, tests: 1 });
      const isolated = ['model', 'model-continuation', 'source', 'source-restoration',
        'participant-policy', 'complete-activation', 'storage'].map(receipt);
      if (witness === 'missing-leaf') isolated.pop();
      if (witness !== 'absent') writeFileSync(join(scratch, 'remote-gate-coverage.json'),
        JSON.stringify({ head, job, isolated, rest: receipt('rest'), caddy: 'passed',
          wbs: witness === 'missing-wbs' ? undefined : 'passed' }));
    `,
    );
    fixtureGit(checkout, 'add', 'bin/h2puni-gate-payload.sh', 'witness.ts');
    fixtureGit(checkout, 'commit', '--quiet', '-m', 'Synthetic gate settlement fixture');
    const head = fixtureGit(checkout, 'rev-parse', 'HEAD');
    const lock = privateLegacyLock(pool.base);
    const report: string[] = [];
    const deps = {
      clock: wallClock(),
      monotonic: monotonicClock(),
      cwd: checkout,
      environment: process.env,
      host: ampleHost,
      user: userInfo().username,
      telemetry: linuxScopeTelemetry(),
      helperPrefix: createLaunch(process.execPath, join(import.meta.dir, '../../entrypoint.ts')),
    };
    expect(
      opsHandlers['pool init'](
        { command: 'ops', words: 'pool init', config: pool.config },
        {
          ...deps,
          stdout: (line) => report.push(line),
          stderr: (line) => report.push(line),
          legacyLock: () => lock,
          connect: () => {
            throw Error('unexpected WBS connection');
          },
        },
      ),
    ).toBe(0);
    const run = (witness: string, revision = head) =>
      runHostJob(
        {
          config: pool.config,
          type: 'gate',
          label: 'proof:remote:' + witness,
          waitSeconds: 0,
          pollSeconds: 1,
          argv: [payload, revision],
          remoteQualification: true,
        },
        {
          ...deps,
          environment: { ...process.env, PROOF_BUN: process.execPath, PROOF_WITNESS: witness },
          report: (line) => report.push(line),
          legacyLock: lock,
          sampleIntervalMs: 500,
          settleBudgetMs: 10000,
        },
      );
    expect(await run('complete'), report.join('\n')).toBe(0);
    const refuseCoverage = (cause: unknown) => {
      if (!(cause instanceof OpsRefusal)) throw cause;
      expect(cause.message).toContain('private payload status is not qualified');
      return cause.exitCode;
    };
    expect(await run('absent').catch(refuseCoverage)).toBe(70);
    expect(await run('missing-leaf').catch(refuseCoverage)).toBe(70);
    expect(await run('missing-wbs').catch(refuseCoverage)).toBe(70);
    const records = HostJobRunRecords.open(pool.root, true);
    try {
      const runs = records.list();
      expect(runs.map((run) => run.exitCode)).toEqual([0, null, null, null]);
      expect(runs[0]?.telemetryFailure).toBeNull();
      expect(runs[0]?.attributionIncomplete).toBe(false);
      expect(report.filter((line) => line.includes('tmp released'))).toHaveLength(4);
    } finally {
      records.close();
    }
    for (const [cpuCores, memoryGib] of [
      [5, 9],
      [6, 8],
    ]) {
      const type = {
        id: 'gate',
        cpuCores,
        memoryGib,
        argumentProfile: '<sha>',
        maxRuntimeMinutes: 480,
      };
      const catalogue = 'infra/jobs/catalogue.json';
      writeFileSync(join(checkout, catalogue), JSON.stringify(catalogueOf([type])));
      fixtureGit(checkout, 'add', catalogue);
      fixtureGit(checkout, 'commit', '--quiet', '-m', 'Insufficient overlap reservation');
      const revision = fixtureGit(checkout, 'rev-parse', 'HEAD');
      const refused = await run('complete', revision).catch((cause: unknown) => {
        if (!(cause instanceof OpsRefusal)) throw cause;
        expect(cause.message).toBe(
          'ops job run: gate reservation cannot hold the Remote qualification limits',
        );
        return cause.exitCode;
      });
      expect(refused).toBe(73);
    }
  } finally {
    pool.remove();
  }
}, 30000);
