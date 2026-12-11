import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

import { scratchSync } from '@tools/test-scratch';
import { describe, expect, it } from 'bun:test';

import {
  type AnsibleReport,
  assertStrictYaml,
  type CheckRunner,
  fleetShellScripts,
  judgeAnsibleSyntax,
  judgeExecutables,
  judgeInventories,
  judgeKernelSettings,
  judgeTraefikEdge,
  kustomizationDirectories,
  parseIndexEntries,
} from './check';
import { runChecked } from './check-cli';
import { installLockedCrane, installLockedTool, resolveController } from './check-provision';

const unsafe = (value: string) => ({ __ansible_unsafe: value });

function host(ip: string, id: string, logical: string) {
  return {
    ansible_host: unsafe(ip),
    puni_private_ipv4: unsafe(ip),
    puni_instance_id: unsafe(id),
    puni_logical_node: unsafe(logical),
    puni_cluster: unsafe('platform'),
    puni_operation_id: unsafe('op-check'),
    puni_provider_state: unsafe('running'),
  };
}

function inventoryReport(
  overrides: Partial<AnsibleReport['inventories'][number]> = {},
): AnsibleReport {
  return {
    syntax: [{ playbook: 'playbooks/join.yml', exitCode: 0, stderr: '' }],
    inventories: [
      {
        file: 'inventory/platform.hcloud.yml',
        cluster: 'platform',
        exitCode: 0,
        stderr: '',
        selectors: ['puni-fleet=puni,puni-cluster=platform'],
        listed: {
          _meta: {
            hostvars: {
              bootstrap: host('10.0.0.11', '11', 'server-1'),
              joiner: host('10.0.0.12', '12', 'server-2'),
              agent: host('10.0.0.13', '13', 'agent-1'),
            },
          },
          k3s_bootstrap_servers: { hosts: ['bootstrap'] },
          k3s_join_servers: { hosts: ['joiner'] },
          k3s_agents: { hosts: ['agent'] },
        },
        ...overrides,
      },
    ],
    kernelSettings: [],
    hostRenders: [],
  };
}

describe('ansible judgements', () => {
  it('accepts the fixture fleet listed in its groups with its facts', () => {
    expect(judgeInventories(inventoryReport())).toEqual([]);
  });

  it('refuses an inventory that lists a foreign-cluster host', () => {
    const report = inventoryReport();
    const listed = report.inventories[0].listed as { _meta: { hostvars: Record<string, unknown> } };
    listed._meta.hostvars['foreigner'] = host('10.1.0.14', '14', 'agent-9');
    expect(judgeInventories(report)).toEqual([
      'inventory/platform.hcloud.yml lists hosts [agent, bootstrap, foreigner, joiner], not bootstrap, joiner, agent',
    ]);
  });

  it('refuses a host reachable at anything but its private address', () => {
    const report = inventoryReport();
    const listed = report.inventories[0].listed as {
      _meta: { hostvars: Record<string, Record<string, unknown>> };
    };
    delete listed._meta.hostvars['agent']['ansible_host'];
    expect(judgeInventories(report)).toContain(
      'inventory/platform.hcloud.yml: agent.ansible_host is undefined, not 10.0.0.13',
    );
  });

  it('refuses an inventory the plugin could not parse, naming its cause', () => {
    const report = inventoryReport({
      exitCode: 1,
      listed: null,
      stderr:
        "[WARNING]: Failed to parse inventory with 'auto' plugin: 'hcloud_private_ipv4' is undefined\n",
    });
    expect(judgeInventories(report)).toEqual([
      "inventory/platform.hcloud.yml does not parse against the fixture API: 'hcloud_private_ipv4' is undefined",
    ]);
  });

  it('refuses a selector for another cluster, and an empty report', () => {
    expect(judgeInventories(inventoryReport({ selectors: ['puni-fleet=puni'] }))[0]).toContain(
      'not puni-fleet=puni,puni-cluster=platform',
    );
    expect(
      judgeInventories({ syntax: [], inventories: [], kernelSettings: [], hostRenders: [] }),
    ).toEqual(['no hcloud inventories were validated']);
    expect(
      judgeAnsibleSyntax({ syntax: [], inventories: [], kernelSettings: [], hostRenders: [] }),
    ).toEqual(['no playbooks were syntax-checked']);
  });

  it('reports a playbook that fails --syntax-check', () => {
    const report = inventoryReport();
    const syntax = [{ playbook: 'playbooks/retire.yml', exitCode: 4, stderr: 'no module\n' }];
    expect(judgeAnsibleSyntax({ ...report, syntax })).toEqual([
      'playbooks/retire.yml fails --syntax-check: no module',
    ]);
  });
});

describe('executable ownership', () => {
  const targets = [{ project: 'p', commands: ['shellcheck -s bash bin/owned.sh'] }];

  it('accepts executables shellchecked by a target, by this check, or in the baseline', () => {
    expect(
      judgeExecutables(
        ['bin/owned.sh', 'infra/x.sh', 'bin/legacy.sh'],
        targets,
        ['infra/x.sh'],
        ['bin/legacy.sh'],
      ),
    ).toEqual([]);
  });

  it('refuses a new executable no target shellchecks', () => {
    expect(judgeExecutables(['bin/owned.sh', 'infra/new.bash'], targets, [], [])).toEqual([
      'infra/new.bash is executable but no Nx target shellchecks it',
    ]);
  });

  it('refuses a stale baseline entry so the baseline only shrinks', () => {
    expect(
      judgeExecutables(['bin/owned.sh'], targets, [], ['bin/owned.sh', 'bin/gone.sh']),
    ).toEqual([
      'bin/owned.sh is in check-tools.json uncheckedExecutables but is checked or gone; remove it',
      'bin/gone.sh is in check-tools.json uncheckedExecutables but is checked or gone; remove it',
    ]);
  });

  it('does not count a target that names a script without shellchecking it', () => {
    expect(
      judgeExecutables(['bin/run.sh'], [{ project: 'p', commands: ['bash bin/run.sh'] }], [], []),
    ).toEqual(['bin/run.sh is executable but no Nx target shellchecks it']);
  });
});

describe('tree inventory helpers', () => {
  it('parses git index entries and refuses anything else', () => {
    expect(parseIndexEntries([`100755 ${'a'.repeat(40)} 0\tbin/x.sh`])).toEqual([
      { mode: '100755', path: 'bin/x.sh' },
    ]);
    expect(() => parseIndexEntries(['garbage'])).toThrow('unexpected git ls-files line');
  });

  it('owns infra and deploy shell scripts plus the release and heavy-job launchers', () => {
    expect(fleetShellScripts(['infra/ci/a.sh', 'deploy/b.sh', 'bin/c.sh', 'infra/d.bash'])).toEqual(
      [
        'apps/twilight-structure/twilight-dash/cli/fixtures/activation/check-v10.sh',
        'bin/affected-base.sh',
        'bin/affected-tests.sh',
        'bin/claude-repair.sh',
        'bin/gate-launcher-refresh.sh',
        'bin/gate-launcher-refresh.test.sh',
        'bin/h2puni-gate-payload.sh',
        'bin/publish-release-payload.sh',
        'bin/publish-release.sh',
        'bin/solver-image-publish-payload.sh',
        'bin/solver-image-publish.sh',
        'bin/test-queued-payload.sh',
        'bin/test-queued.sh',
        'bin/validate-openspec.sh',
        'deploy/b.sh',
        'docs/superpowers/plans/2026-09-21-batch-6/read-frontend-plan-patches.sh',
        'docs/superpowers/plans/2026-09-21-batch-6/unpack-project-api-ports.sh',
        'docs/superpowers/plans/2026-09-25-batch-7/unpack-di-bag-patches.sh',
        'experiments/instruction-audit/repair-profile/replay.sh',
        'infra/ci/a.sh',
        'openspec/changes/observability-environment-parity/evidence/source-sha256.sh',
        'tools/tool-rename-work-package/verify-commit.sh',
      ],
    );
  });

  it('finds kustomizations under infra and deploy/k8s only', () => {
    expect(
      kustomizationDirectories([
        'infra/platform/policy/kustomization.yaml',
        'deploy/k8s/wbs/base/kustomization.yaml',
        'apps/x/kustomization.yaml',
      ]),
    ).toEqual(['deploy/k8s/wbs/base', 'infra/platform/policy']);
  });

  it('refuses duplicate keys and malformed YAML', () => {
    expect(() => {
      assertStrictYaml('a.yaml', 'kind: A\nkind: B\n');
    }).toThrow('a.yaml:');
    expect(() => {
      assertStrictYaml('b.yaml', 'a: [1\n');
    }).toThrow('b.yaml:');
    expect(() => {
      assertStrictYaml('c.yaml', '---\nkind: A\n---\nkind: B\n');
    }).not.toThrow();
  });
});

describe('locked tool provisioning', () => {
  it('refuses a download whose digest differs from the lock, installing nothing', async () => {
    const served = new TextEncoder().encode('#!/bin/sh\necho tampered\n');
    const server = Bun.serve({ port: 0, fetch: () => new Response(served) });
    const cache = scratchSync('fleet-check-tools-');
    try {
      const artifact = {
        name: 'probe',
        version: '1.0.0',
        url: `http://127.0.0.1:${String(server.port)}/probe`,
        sha256: 'b'.repeat(64),
        member: null,
      };
      const outcome = await installLockedTool(artifact, cache, runChecked).then(
        () => 'installed',
        (e: unknown) => String(e),
      );
      expect(outcome).toContain(
        `has sha256 ${createHash('sha256').update(served).digest('hex')}; the lock requires ${'b'.repeat(64)}`,
      );
      expect(existsSync(join(cache, 'probe-1.0.0', 'probe'))).toBe(false);
      const exact = { ...artifact, sha256: createHash('sha256').update(served).digest('hex') };
      expect(await installLockedTool(exact, cache, runChecked)).toBe(
        join(cache, 'probe-1.0.0', 'probe'),
      );
    } finally {
      await server.stop(true);
    }
  });
});

describe('the locked crane client', () => {
  function serveCraneArchive() {
    const source = scratchSync('fleet-crane-release-');
    const executable = new TextEncoder().encode('#!/bin/sh\necho 0.22.1\n');
    writeFileSync(join(source, 'crane'), executable, { mode: 0o755 });
    writeFileSync(join(source, 'gcrane'), 'other client\n', { mode: 0o755 });
    const archive = join(source, 'go-containerregistry_Linux_x86_64.tar.gz');
    const packed = Bun.spawnSync(['tar', '-czf', archive, '-C', source, 'crane', 'gcrane']);
    if (packed.exitCode !== 0) throw new Error(packed.stderr.toString());
    const bytes = Bun.file(archive);
    const server = Bun.serve({ port: 0, fetch: () => new Response(bytes) });
    return { server, executable, archive };
  }

  async function lockFor(archive: string, port: number | undefined, executableSha256: string) {
    return {
      version: 'v0.22.1',
      url: `http://127.0.0.1:${String(port)}/go-containerregistry_Linux_x86_64.tar.gz`,
      sha256: createHash('sha256')
        .update(await Bun.file(archive).bytes())
        .digest('hex'),
      executableSha256,
      os: 'linux' as const,
      arch: 'amd64' as const,
    };
  }

  it('refuses an extracted crane whose digest differs from the lock, leaving no crane', async () => {
    const { server, archive } = serveCraneArchive();
    const cache = scratchSync('fleet-crane-cache-');
    try {
      const lock = await lockFor(archive, server.port, 'c'.repeat(64));
      const outcome = await installLockedCrane(lock, cache, runChecked).then(
        () => 'installed',
        (e: unknown) => String(e),
      );
      expect(outcome).toContain(`the lock requires ${'c'.repeat(64)}`);
      expect(existsSync(join(cache, 'crane-v0.22.1', 'crane'))).toBe(false);
      expect(existsSync(join(cache, 'crane-v0.22.1', 'extracted'))).toBe(false);
    } finally {
      await server.stop(true);
    }
  });

  for (const mismatch of ['archive', 'executable'] as const) {
    it(`removes an earlier crane at the canonical path when the ${mismatch} differs`, async () => {
      const { server, executable, archive } = serveCraneArchive();
      const cache = scratchSync('fleet-crane-cache-');
      try {
        const digest = createHash('sha256').update(executable).digest('hex');
        const exact = await lockFor(archive, server.port, digest);
        const lock =
          mismatch === 'archive'
            ? { ...exact, sha256: 'e'.repeat(64) }
            : { ...exact, executableSha256: 'c'.repeat(64) };
        mkdirSync(join(cache, 'crane-v0.22.1'), { recursive: true });
        writeFileSync(join(cache, 'crane-v0.22.1', 'crane'), '#!/bin/sh\necho planted\n', {
          mode: 0o755,
        });
        const outcome = await installLockedCrane(lock, cache, runChecked).then(
          () => 'installed',
          (e: unknown) => String(e),
        );
        expect(outcome).toContain('the lock requires');
        expect(existsSync(join(cache, 'crane-v0.22.1', 'crane'))).toBe(false);
      } finally {
        await server.stop(true);
      }
    });
  }

  it('installs the locked crane member and returns its path', async () => {
    const { server, executable, archive } = serveCraneArchive();
    const cache = scratchSync('fleet-crane-cache-');
    try {
      const digest = createHash('sha256').update(executable).digest('hex');
      const lock = await lockFor(archive, server.port, digest);
      const installed = await installLockedCrane(lock, cache, runChecked);
      expect(installed).toBe(join(cache, 'crane-v0.22.1', 'crane'));
      expect(
        createHash('sha256')
          .update(await Bun.file(installed).bytes())
          .digest('hex'),
      ).toBe(digest);
      expect(existsSync(join(cache, 'crane-v0.22.1', 'extracted'))).toBe(false);
      expect(existsSync(join(cache, 'crane-v0.22.1', 'gcrane'))).toBe(false);
    } finally {
      await server.stop(true);
    }
  });
});

describe('the loaded controller image', () => {
  async function archive(manifestDigestOverride?: string) {
    const directory = scratchSync('fleet-controller-oci-');
    const config = '{"architecture":"amd64"}';
    const configDigest = `sha256:${createHash('sha256').update(config).digest('hex')}`;
    const manifest = JSON.stringify({ schemaVersion: 2, config: { digest: configDigest } });
    const manifestDigest = `sha256:${createHash('sha256').update(manifest).digest('hex')}`;
    await Bun.write(join(directory, 'layout/blobs/sha256', configDigest.slice(7)), config);
    await Bun.write(join(directory, 'layout/blobs/sha256', manifestDigest.slice(7)), manifest);
    await Bun.write(
      join(directory, 'layout/index.json'),
      JSON.stringify({ manifests: [{ digest: manifestDigestOverride ?? manifestDigest }] }),
    );
    const tarball = join(directory, 'controller.oci');
    const packed = await runChecked(
      ['tar', '-cf', tarball, '-C', join(directory, 'layout'), 'index.json', 'blobs'],
      {
        timeoutMs: 30_000,
      },
    );
    if (packed.exitCode !== 0) throw new Error(packed.stderr);
    return { tarball, configDigest, manifestDigest };
  }

  /** Docker without RepoDigests (overlay2 after `docker load`): only the image ID resolves. */
  const classicDocker =
    (loadedId: string): CheckRunner =>
    async (argv, options) => {
      if (argv[0] !== 'docker') return runChecked(argv, options);
      if (argv.includes('--format') && argv.at(-1) === loadedId) {
        return { exitCode: 0, stdout: `${loadedId}\n`, stderr: '' };
      }
      return { exitCode: 1, stdout: '', stderr: 'No such image' };
    };

  it('resolves the loaded image by the config digest the locked manifest names', async () => {
    const { tarball, configDigest, manifestDigest } = await archive();
    expect(
      await resolveController(
        'ghcr.io/x/fleet-controller:0.1.0',
        manifestDigest,
        tarball,
        classicDocker(configDigest),
      ),
    ).toBe(configDigest);
  });

  it('refuses a loaded archive whose manifest is not the locked digest', async () => {
    const other = `sha256:${'9'.repeat(64)}`;
    const { tarball, configDigest, manifestDigest } = await archive(other);
    expect(
      await resolveController(
        'ghcr.io/x/fleet-controller:0.1.0',
        manifestDigest,
        tarball,
        classicDocker(configDigest),
      ).then(
        () => 'resolved',
        (e: unknown) => String(e),
      ),
    ).toContain(`names manifest ${other}, not the locked ${manifestDigest}`);
  });
});

describe('the k3s kernel settings judgement', () => {
  const baseline = 'net.ipv4.ip_forward = 1\n';
  const lowered = `${baseline}net.ipv4.ip_unprivileged_port_start = 0\n`;
  const entry = (host: string, capabilities: unknown, rendered: string | null) => ({
    inventory: 'inventory/production-existing-hosts.yml',
    host,
    capabilities,
    rendered,
    error: null,
  });
  const report = (kernelSettings: AnsibleReport['kernelSettings']): AnsibleReport => ({
    syntax: [],
    inventories: [],
    kernelSettings,
    hostRenders: [],
  });

  it('accepts the port floor on ingress hosts only', () => {
    expect(
      judgeKernelSettings(
        report([
          entry('h4claw', ['control-plane', 'product', 'ingress'], lowered),
          entry('h3mon', ['observability'], baseline),
        ]),
      ),
    ).toEqual([]);
  });

  it('requires the port floor on ingress hosts only', () => {
    expect(
      judgeKernelSettings(
        report([
          entry('h4claw', ['control-plane', 'product', 'ingress'], baseline),
          entry('h3mon', ['observability'], lowered),
        ]),
      ),
    ).toEqual([
      'inventory/production-existing-hosts.yml h4claw is an ingress host but k3s-sysctl lacks net.ipv4.ip_unprivileged_port_start = 0',
      'inventory/production-existing-hosts.yml h3mon is not an ingress host but k3s-sysctl lowers the unprivileged port floor',
    ]);
  });

  it('refuses a render error, a missing capability list and an empty report', () => {
    expect(
      judgeKernelSettings(
        report([
          { ...entry('h4claw', null, null), error: "'puni_node_capabilities' is undefined" },
          entry('h3mon', undefined, baseline),
        ]),
      ),
    ).toEqual([
      "inventory/production-existing-hosts.yml h4claw does not render k3s-sysctl.conf.j2: 'puni_node_capabilities' is undefined",
      'inventory/production-existing-hosts.yml h3mon has no puni_node_capabilities list',
    ]);
    expect(judgeKernelSettings(report([]))).toEqual([
      'no static inventory host rendered k3s-sysctl',
    ]);
  });
});

describe('the Traefik edge judgement', () => {
  const render = (options: { web: string; websecure: string; redirect: boolean; type: string }) =>
    [
      'kind: Service',
      'spec:',
      `  type: ${options.type}`,
      '---',
      'kind: DaemonSet',
      'spec:',
      '  template:',
      '    spec:',
      '      hostNetwork: true',
      '      containers:',
      '        - name: traefik',
      '          args:',
      `            - --entryPoints.web.address=:${options.web}/tcp`,
      `            - --entryPoints.websecure.address=:${options.websecure}/tcp`,
      ...(options.redirect
        ? [
            '            - --entryPoints.web.http.redirections.entryPoint.to=:443',
            '            - --entryPoints.web.http.redirections.entryPoint.scheme=https',
            '            - --entryPoints.web.http.redirections.entryPoint.permanent=true',
          ]
        : []),
      '          ports:',
      `            - { containerPort: ${options.web}, name: web }`,
      `            - { containerPort: ${options.websecure}, name: websecure }`,
      '',
    ].join('\n');

  it('accepts host ports 80 and 443 with a permanent redirect behind a ClusterIP Service', () => {
    expect(
      judgeTraefikEdge(render({ web: '80', websecure: '443', redirect: true, type: 'ClusterIP' })),
    ).toEqual([]);
  });

  it('refuses a Traefik render on the chart default ports', () => {
    expect(
      judgeTraefikEdge(
        render({ web: '8000', websecure: '8443', redirect: false, type: 'LoadBalancer' }),
      ),
    ).toEqual([
      'traefik container lacks --entryPoints.web.address=:80/tcp',
      'traefik container lacks --entryPoints.websecure.address=:443/tcp',
      'traefik container lacks --entryPoints.web.http.redirections.entryPoint.to=:443',
      'traefik container lacks --entryPoints.web.http.redirections.entryPoint.scheme=https',
      'traefik container lacks --entryPoints.web.http.redirections.entryPoint.permanent=true',
      'traefik container does not expose port 80',
      'traefik container does not expose port 443',
      'traefik Service is LoadBalancer, not ClusterIP',
    ]);
  });

  it('refuses a render without exactly one DaemonSet and one Service', () => {
    expect(judgeTraefikEdge('kind: ConfigMap\n')).toEqual([
      'traefik rendered 0 DaemonSets and 0 Services, not one of each',
    ]);
  });
});
