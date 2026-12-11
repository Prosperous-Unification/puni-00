import { chmod, mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { describe, expect, it } from 'bun:test';
import { parse } from 'yaml';

import {
  decodeMachineId,
  decodeMachineList,
  decodeSecureK3sToken,
  decodeSshHostKey,
  type LabMachine,
  parseLabRequest,
  planLabOperation,
  readOrCreateClusterToken,
  renderCloudInit,
  requireAnsibleLayout,
  requireMultipassVersion,
  requireSshPrivateKey,
  requireSshPublicKey,
  requireStableRecap,
  runLabCommand,
} from './lab';

describe('the disposable Ubuntu VM lab', () => {
  it('refuses before launch when the bootstrap playbook is absent', async () => {
    const root = await mkdtemp(join(tmpdir(), 'fleet-ansible-layout-'));
    await mkdir(join(root, 'infra/ansible/playbooks'), { recursive: true });
    await writeFile(join(root, 'infra/ansible/ansible.cfg'), '[defaults]\n');
    await writeFile(join(root, 'infra/ansible/playbooks/join.yml'), '---\n');
    await writeFile(join(root, 'infra/ansible/playbooks/validate-enrollment.yml'), '---\n');

    expect(requireAnsibleLayout(root)).rejects.toThrow(/bootstrap\.yml.*required/i);
  });

  it('derives every machine name from a bounded lab identity', () => {
    const request = parseLabRequest([
      'up',
      '--lab-id',
      'review-42',
      '--profile',
      'workers',
      '--ssh-public-key',
      '/keys/lab.pub',
      '--ssh-private-key',
      '/keys/lab',
    ]);
    const operation = planLabOperation(request, []);

    expect(operation.prefix).toBe('puni-fleet-review-42-workers-');
    expect(operation.commands).toHaveLength(3);
    expect(operation.commands[0]?.arguments).toContain('puni-fleet-review-42-workers-server-1');
    expect(operation.commands[1]?.arguments).toContain('puni-fleet-review-42-workers-agent-1');
    expect(operation.commands[2]?.arguments).toContain('puni-fleet-review-42-workers-agent-2');
    expect(() =>
      parseLabRequest(['status', '--lab-id', '../prod', '--profile', 'platform']),
    ).toThrow(/lab id/i);
    expect(() =>
      parseLabRequest(['down', '--lab-id', 'prod', '--profile', 'platform', 'arbitrary-host']),
    ).toThrow(/position/i);
    const restart = planLabOperation(request, [
      {
        name: 'puni-fleet-review-42-workers-server-1',
        state: 'Stopped',
        ipv4: [],
      },
    ]);
    expect(restart.commands[0]?.arguments).toEqual([
      'start',
      'puni-fleet-review-42-workers-server-1',
    ]);
  });

  it('rejects malformed lifecycle requests at one production boundary', () => {
    for (const arguments_ of [
      [],
      ['create', '--lab-id', 'review', '--profile', 'platform'],
      ['status', '--lab-id'],
      ['status', '--unknown', 'value', '--lab-id', 'review', '--profile', 'platform'],
      ['status', '--lab-id', 'review', '--lab-id', 'again', '--profile', 'platform'],
      ['status', '--lab-id', 'review', '--profile', 'other'],
      ['up', '--lab-id', 'review', '--profile', 'platform'],
      ['status', '--lab-id', 'review', '--profile', 'platform', '--ssh-private-key', '/key'],
    ]) {
      expect(() => parseLabRequest(arguments_)).toThrow(/fleet lab/i);
    }
  });

  it('rejects malformed provider inventory and SSH host-key evidence', () => {
    expect(decodeMachineList('{"list":[]}')).toEqual([]);
    expect(() => decodeMachineList('{')).toThrow(/malformed JSON/i);
    expect(() => decodeMachineList('{}')).toThrow(/missing.*machine list/i);
    expect(() => decodeMachineList('{"list":[7]}')).toThrow(/machine 0.*malformed/i);
    expect(() => decodeMachineList('{"list":[{"name":"lab"}]}')).toThrow(/machine 0.*incomplete/i);
    expect(() =>
      decodeMachineList('{"list":[{"name":"lab","state":"Running","ipv4":["999.0.0.1"]}]}'),
    ).toThrow(/machine 0.*incomplete/i);
    expect(decodeSshHostKey('ssh-ed25519 AAAATEST host\n', 'lab')).toEqual({
      kind: 'ssh-ed25519',
      encoded: 'AAAATEST',
    });
    expect(() => decodeSshHostKey('', 'lab')).toThrow(/host key/i);
    expect(() => decodeSshHostKey('ssh-rsa AAAATEST', 'lab')).toThrow(/host key/i);
    expect(() => decodeSshHostKey('ssh-ed25519 ***', 'lab')).toThrow(/host key/i);
    expect(decodeMachineId('0123456789abcdef0123456789abcdef\n', 'lab')).toBe(
      '0123456789abcdef0123456789abcdef',
    );
    expect(() => decodeMachineId('different-host', 'lab')).toThrow(/machine identity/i);
  });

  it('rejects key material that could escape cloud-init or fail after launch', () => {
    expect(() => {
      requireSshPublicKey('ssh-ed25519 AAAATEST review');
      requireSshPrivateKey(
        new TextEncoder().encode(['-----BEGIN OPENSSH', ' PRIVATE KEY-----\nAAAA\n'].join('')),
      );
    }).not.toThrow();
    expect(() => {
      requireSshPublicKey('ssh-ed25519 AAAATEST\nusers: [root]');
    }).toThrow(/public key.*malformed/i);
    expect(() => {
      requireSshPublicKey('ssh-ed25519 AAAATEST label: injected');
    }).toThrow(/public key.*malformed/i);
    expect(() => {
      requireSshPrivateKey(new TextEncoder().encode('not a private key'));
    }).toThrow(/private key.*malformed/i);
    expect(renderCloudInit('key: __PUNI_SSH_PUBLIC_KEY__\n', 'ssh-ed25519 AAAATEST')).toContain(
      'key: ssh-ed25519 AAAATEST',
    );
    expect(() => renderCloudInit('users: []\n', 'ssh-ed25519 AAAATEST')).toThrow(/exactly one/i);
    expect(() =>
      renderCloudInit(
        'first: __PUNI_SSH_PUBLIC_KEY__\nsecond: __PUNI_SSH_PUBLIC_KEY__\n',
        'ssh-ed25519 AAAATEST',
      ),
    ).toThrow(/exactly one/i);
  });

  it('requires the pinned provider version and a bounded subprocess', () => {
    expect(() => {
      requireMultipassVersion('multipass 1.16.4\nmultipassd 1.16.4\n');
    }).not.toThrow();
    expect(() => {
      requireMultipassVersion('multipass 1.17.0\n');
    }).toThrow(/1\.16\.4 is required/i);
    expect(() => {
      requireMultipassVersion('multipass 1.16.40\n');
    }).toThrow(/1\.16\.4 is required/i);
    expect(runLabCommand(process.execPath, ['-e', 'await Bun.sleep(100)'], 1)).rejects.toThrow(
      /timed out after 1ms/i,
    );
  });

  it('kills the subprocess group before a timed-out mutation can continue', async () => {
    const directory = await mkdtemp(join(tmpdir(), 'fleet-lab-timeout-'));
    const sentinel = join(directory, 'survived');
    expect(
      runLabCommand(
        '/bin/sh',
        ['-c', '(sleep 0.08; printf survived > "$1") & sleep 1', 'fleet-timeout', sentinel],
        20,
      ),
    ).rejects.toThrow(/timed out after 20ms/i);
    await Bun.sleep(150);
    expect(Bun.file(sentinel).size).toBe(0);
  });

  it('deletes only exact-prefix machines and refuses ambiguous provider names', () => {
    const request = parseLabRequest(['down', '--lab-id', 'review-42', '--profile', 'platform']);
    const machines: readonly LabMachine[] = [
      { name: 'puni-fleet-review-42-platform-server-1', state: 'Running', ipv4: ['10.0.0.2'] },
      { name: 'puni-fleet-review-42-platform-agent-1', state: 'Stopped', ipv4: ['10.0.0.3'] },
      { name: 'puni-fleet-review-420-platform-server-1', state: 'Running', ipv4: ['10.0.0.4'] },
      { name: 'production-server', state: 'Running', ipv4: ['10.0.0.5'] },
    ];

    expect(planLabOperation(request, machines).commands).toEqual([
      {
        executable: 'multipass',
        arguments: [
          'delete',
          '--purge',
          'puni-fleet-review-42-platform-agent-1',
          'puni-fleet-review-42-platform-server-1',
        ],
      },
    ]);
    expect(() =>
      planLabOperation(request, [
        { name: 'puni-fleet-review-42-platform-unknown', state: 'Running', ipv4: [] },
      ]),
    ).toThrow(/unexpected owned machine/i);
  });

  it('requires complete second-pass recaps with only modeled probe changes', () => {
    expect(() => {
      requireStableRecap(
        'PLAY RECAP\nserver : ok=20 changed=0 unreachable=0 failed=0',
        ['server'],
        0,
      );
    }).not.toThrow();
    expect(() => {
      requireStableRecap(
        'PLAY RECAP\nserver : ok=20 changed=1 unreachable=0 failed=0',
        ['server'],
        0,
      );
    }).toThrow(/unexpectedly/i);
    expect(() => {
      requireStableRecap(
        'PLAY RECAP\nserver : ok=19 changed=0 unreachable=0 failed=1',
        ['server'],
        0,
      );
    }).toThrow(/failed host/i);
    expect(() => {
      requireStableRecap('no recap', ['server'], 0);
    }).toThrow(/missing PLAY RECAP/i);
    expect(() => {
      requireStableRecap('PLAY RECAP\n', ['server'], 0);
    }).toThrow(/every expected host/i);
    expect(() => {
      requireStableRecap(
        'PLAY RECAP\nserver : ok=20 changed=1 unreachable=0 failed=0',
        ['server'],
        1,
      );
    }).not.toThrow();
  });

  it('never invents a replacement token for existing machines', async () => {
    const stateDirectory = await mkdtemp(join(tmpdir(), 'fleet-lab-token-'));
    expect(readOrCreateClusterToken(stateDirectory, false)).rejects.toThrow(/missing.*existing/i);
    const token = await readOrCreateClusterToken(stateDirectory, true);
    expect(token).toMatch(/^[0-9a-f]{64}$/);
    expect(await readOrCreateClusterToken(stateDirectory, false)).toBe(token);
    await writeFile(join(stateDirectory, 'cluster-token'), 'malformed\n');
    expect(readOrCreateClusterToken(stateDirectory, false)).rejects.toThrow(/malformed/i);
  });

  it('accepts only CA-bound k3s enrollment tokens for the intended principal', () => {
    const caHash = 'a'.repeat(64);
    const credential = 'b'.repeat(64);
    const agentToken = `K10${caHash}::node:${credential}`;
    const serverToken = `K10${caHash}::server:${credential}`;

    expect(decodeSecureK3sToken(`${agentToken}\n`, 'node')).toBe(agentToken);
    expect(decodeSecureK3sToken(serverToken, 'server')).toBe(serverToken);
    expect(() => decodeSecureK3sToken(credential, 'node')).toThrow(/CA-bound.*node/i);
    expect(() => decodeSecureK3sToken(agentToken, 'server')).toThrow(/CA-bound.*server/i);
    expect(() => decodeSecureK3sToken(`K10${'g'.repeat(64)}::node:${credential}`, 'node')).toThrow(
      /CA-bound.*node/i,
    );
  });

  it('retrieves generated tokens from the created server before joining', async () => {
    const repositoryRoot = join(import.meta.dir, '../../..');
    const root = await mkdtemp(join(tmpdir(), 'fleet-lab-generated-token-'));
    const executableDirectory = join(root, 'bin');
    const providerState = join(root, 'provider-state');
    const providerLog = join(root, 'provider-log');
    const publicKeyPath = join(root, 'id.pub');
    const privateKeyPath = join(root, 'id');
    await mkdir(join(root, 'infra/ansible/playbooks'), { recursive: true });
    await mkdir(join(root, 'infra/local'), { recursive: true });
    await mkdir(join(root, 'infra/versions'), { recursive: true });
    await mkdir(executableDirectory);
    await writeFile(join(root, 'infra/ansible/ansible.cfg'), '[defaults]\n');
    for (const playbook of ['bootstrap.yml', 'join.yml', 'validate-enrollment.yml']) {
      await writeFile(join(root, 'infra/ansible/playbooks', playbook), '---\n');
    }
    await writeFile(
      join(root, 'infra/local/cloud-init.yaml'),
      '#cloud-config\nssh_authorized_keys:\n  - __PUNI_SSH_PUBLIC_KEY__\n',
    );
    await writeFile(
      join(root, 'infra/versions/toolchain.json'),
      await readFile(join(repositoryRoot, 'infra/versions/toolchain.json')),
    );
    await writeFile(publicKeyPath, 'ssh-ed25519 AAAATEST fleet-lab\n');
    await writeFile(privateKeyPath, ['-----BEGIN OPENSSH', ' PRIVATE KEY-----\nAAAA\n'].join(''));
    const multipass = join(executableDirectory, 'multipass');
    await writeFile(
      multipass,
      `#!/usr/bin/env bun
import { appendFileSync, existsSync, readFileSync } from 'node:fs';
const arguments_ = process.argv.slice(2);
appendFileSync(process.env.FLEET_FAKE_LOG, JSON.stringify(arguments_) + '\\n');
if (arguments_[0] === 'version') process.stdout.write('multipass 1.16.4\\nmultipassd 1.16.4\\n');
else if (arguments_[0] === 'launch') appendFileSync(process.env.FLEET_FAKE_STATE, arguments_[arguments_.indexOf('--name') + 1] + '\\n');
else if (arguments_[0] === 'list') {
  const names = existsSync(process.env.FLEET_FAKE_STATE) ? readFileSync(process.env.FLEET_FAKE_STATE, 'utf8').trim().split('\\n').filter(Boolean) : [];
  process.stdout.write(JSON.stringify({ list: names.map((name, position) => ({ name, state: 'Running', ipv4: [\`10.55.0.\${String(position + 11)}\`] })) }));
} else if (arguments_[0] === 'exec') {
  const machine = arguments_[1];
  const command = arguments_.slice(3).join(' ');
  if (command.includes('/etc/ssh/ssh_host_ed25519_key.pub')) process.stdout.write('ssh-ed25519 AAAATEST\\n');
  else if (command.includes('ip -j route get')) process.stdout.write('[{"dev":"ens4"}]\\n');
  else if (command.includes('/etc/machine-id')) process.stdout.write(machine.includes('server') ? 'a'.repeat(32) + '\\n' : 'b'.repeat(32) + '\\n');
  else if (command.includes('/server/node-token')) process.stdout.write('K10' + 'c'.repeat(64) + '::server:' + 'd'.repeat(64) + '\\n');
  else if (command.includes('/server/agent-token')) process.stdout.write('K10' + 'c'.repeat(64) + '::node:' + 'e'.repeat(64) + '\\n');
  else if (command.includes('/etc/rancher/k3s/k3s.yaml')) process.stdout.write('apiVersion: v1\\nclusters:\\n- cluster:\\n    certificate-authority-data: Q0E=\\n    server: https://127.0.0.1:6443\\n  name: default\\ncontexts:\\n- context:\\n    cluster: default\\n    user: default\\n  name: default\\ncurrent-context: default\\nkind: Config\\nusers:\\n- name: default\\n  user:\\n    client-certificate-data: Q0VSVA==\\n    client-key-data: S0VZ\\n');
  else process.exit(41);
} else process.exit(42);
`,
    );
    const docker = join(executableDirectory, 'docker');
    await writeFile(
      docker,
      `#!/usr/bin/env bun
const command = process.argv.slice(2).join(' ');
const host = command.includes('join.yml') ? 'puni-fleet-review-platform-agent-1' : 'puni-fleet-review-platform-server-1';
const changed = command.includes('validate-enrollment.yml') ? 2 : 0;
process.stdout.write(\`PLAY RECAP\\n\${host} : ok=20 changed=\${String(changed)} unreachable=0 failed=0\\n\`);
`,
    );
    await chmod(multipass, 0o700);
    await chmod(docker, 0o700);
    const runnerPath = join(root, 'run-lab.ts');
    await writeFile(
      runnerPath,
      `import { runVmLab } from ${JSON.stringify(join(repositoryRoot, 'tools/tool-fleet/src/lab.ts'))};
await runVmLab(${JSON.stringify([
        'up',
        '--lab-id',
        'review',
        '--profile',
        'platform',
        '--ssh-public-key',
        publicKeyPath,
        '--ssh-private-key',
        privateKeyPath,
      ])}, ${JSON.stringify(root)});
`,
    );
    const invocation = Bun.spawnSync({
      cmd: [process.execPath, runnerPath],
      env: {
        ...process.env,
        PATH: `${executableDirectory}:${process.env['PATH'] ?? ''}`,
        FLEET_FAKE_STATE: providerState,
        FLEET_FAKE_LOG: providerLog,
      },
      stdout: 'pipe',
      stderr: 'pipe',
    });
    expect(invocation.stderr.toString()).toBe('');
    expect(invocation.exitCode).toBe(0);
    const invocations = await readFile(providerLog, 'utf8');
    expect(invocations).toContain('puni-fleet-review-platform-server-1');
    expect(invocations).not.toContain('platform--server-1');
    expect(invocations).toContain('/var/lib/rancher/k3s/server/node-token');
    expect(invocations).toContain('/var/lib/rancher/k3s/server/agent-token');
  });

  it('wires ownership refusal through the production lab command', () => {
    for (const arguments_ of [
      ['status', '--lab-id', '../prod', '--profile', 'platform'],
      ['down', '--lab-id', 'review-42', '--profile', 'platform', 'production-server'],
    ]) {
      const invocation = Bun.spawnSync([
        process.execPath,
        join(import.meta.dir, 'entrypoint.ts'),
        'lab',
        ...arguments_,
      ]);
      expect(invocation.exitCode).not.toBe(0);
      expect(invocation.stderr.toString()).toMatch(/lab id|position/i);
    }
  });

  it('propagates a provider failure through the production lab command', async () => {
    const executableDirectory = await mkdtemp(join(tmpdir(), 'fleet-fake-provider-'));
    const multipassPath = join(executableDirectory, 'multipass');
    await writeFile(multipassPath, '#!/bin/sh\nexit 42\n');
    await chmod(multipassPath, 0o700);
    const invocation = Bun.spawnSync({
      cmd: [
        process.execPath,
        join(import.meta.dir, 'entrypoint.ts'),
        'lab',
        'status',
        '--lab-id',
        'review-42',
        '--profile',
        'platform',
      ],
      env: { ...process.env, PATH: `${executableDirectory}:${process.env['PATH'] ?? ''}` },
    });

    expect(invocation.exitCode).toBe(1);
    expect(invocation.stderr.toString()).toMatch(/multipass version failed with exit 42/i);
  });
});

describe('the Ansible host and k3s contract', () => {
  it('renders an actual newline and a valid sudoers boundary', async () => {
    const root = join(import.meta.dir, '../../..');
    const template = await readFile(
      join(root, 'infra/ansible/roles/base/templates/operator-sudoers.j2'),
      'utf8',
    );
    const rendered = template.replace('{{ puni_operator_name }}', 'puni');
    const directory = await mkdtemp(join(tmpdir(), 'fleet-sudoers-'));
    const sudoersPath = join(directory, 'puni');
    await writeFile(sudoersPath, rendered);

    expect(rendered).toBe('puni ALL=(root) NOPASSWD: ALL\n');
    const validation = Bun.spawnSync(['/usr/sbin/visudo', '-cf', sudoersPath]);
    expect(validation.exitCode).toBe(0);
  });

  it('keeps required inputs explicit and bootstraps and joins separately', async () => {
    const root = join(import.meta.dir, '../../..');
    await requireAnsibleLayout(root);
    const bootstrap = await readFile(join(root, 'infra/ansible/playbooks/bootstrap.yml'), 'utf8');
    const joinPlaybook = await readFile(join(root, 'infra/ansible/playbooks/join.yml'), 'utf8');
    const base = await readFile(join(root, 'infra/ansible/roles/base/tasks/main.yml'), 'utf8');
    const network = await readFile(
      join(root, 'infra/ansible/roles/network/tasks/main.yml'),
      'utf8',
    );
    const firewall = await readFile(
      join(root, 'infra/ansible/roles/network/templates/k3s.nft.j2'),
      'utf8',
    );
    const firewallService = await readFile(
      join(root, 'infra/ansible/roles/network/templates/puni-k3s-firewall.service.j2'),
      'utf8',
    );
    const serverService = await readFile(
      join(root, 'infra/ansible/roles/k3s_server/templates/k3s.service.j2'),
      'utf8',
    );
    const agentService = await readFile(
      join(root, 'infra/ansible/roles/k3s_agent/templates/k3s-agent.service.j2'),
      'utf8',
    );
    const server = await readFile(
      join(root, 'infra/ansible/roles/k3s_server/tasks/main.yml'),
      'utf8',
    );
    const agent = await readFile(
      join(root, 'infra/ansible/roles/k3s_agent/tasks/main.yml'),
      'utf8',
    );
    const labSource = await readFile(join(root, 'tools/tool-fleet/src/lab.ts'), 'utf8');

    expect(bootstrap).toContain('k3s_bootstrap_servers');
    expect(bootstrap).toContain('puni_k3s_cluster_init: true');
    expect(joinPlaybook).toContain('k3s_join_servers');
    expect(joinPlaybook).toContain('puni_k3s_cluster_init: false');
    expect(joinPlaybook).toContain('k3s_agents');
    const operator = await readFile(
      join(root, 'infra/ansible/roles/base/tasks/operator.yml'),
      'utf8',
    );
    expect(base).toContain('ansible.builtin.include_tasks: operator.yml');
    expect(operator).toContain('puni_operator_authorized_keys is not string');
    expect(operator).toContain('ansible.builtin.include_tasks: ../../../tasks/authorized-keys.yml');
    expect(base).toContain('puni_swap_file_mib is defined');
    expect(base).toContain("ansible_distribution_version in ['24.04', '26.04']");
    expect(base).toContain('- jq');
    expect(base).toContain('path: /etc/systemd/journald.conf.d');
    expect(network).toContain('nft -c -f');
    expect(network).toContain('puni-k3s-firewall');
    expect(network).toContain('notify: Restart fleet firewall');
    expect(network).toContain('-M do');
    expect(firewall).toContain('destroy table inet puni_k3s');
    expect(firewall).toContain('ip saddr @cluster_ipv4 tcp dport { 6443, 10250 } accept');
    expect(firewall).toContain('tcp dport { 6443, 2379, 2380, 10250 } reject');
    expect(firewall).toContain('udp dport 8472 drop');
    expect(firewallService).toContain('WantedBy=multi-user.target');
    expect(serverService).toContain('Requires=puni-k3s-firewall.service');
    expect(agentService).toContain('Requires=puni-k3s-firewall.service');
    expect(server).toContain("checksum: 'sha256:{{ puni_k3s_sha256 }}'");
    expect(server).toContain("puni_k3s_server_credential is match('^[0-9a-f]{64}$')");
    expect(server).toContain("puni_k3s_server_token is match('^K10[0-9a-f]{64}::server:");
    expect(server).toContain('no_log: true');
    expect(agent).toContain("checksum: 'sha256:{{ puni_k3s_sha256 }}'");
    expect(agent).toContain("puni_k3s_agent_token is match('^K10[0-9a-f]{64}::node:");
    expect(agent).toContain('notify: Restart k3s agent');
    expect(agent).toContain('no_log: true');
    expect(labSource).toContain('`${operation.prefix}server-1`');
    expect(labSource).toContain('observeK3sEnrollmentTokens(provider, serverName)');
    expect(labSource).toContain("'--kill-after=0.1s'");
  });

  it('runs the solver supervisor as the backend pod uid from one asserted value', async () => {
    const root = join(import.meta.dir, '../../..');
    const vars = parse(
      await readFile(join(root, 'infra/ansible/roles/solver/vars/main.yml'), 'utf8'),
    ) as { puni_solver_uid: number };
    const backend = (await readFile(join(root, 'deploy/k8s/wbs/base/backend.yaml'), 'utf8'))
      .split('\n---\n')
      .map(
        (document) =>
          parse(document) as {
            kind?: string;
            spec?: { template?: { spec?: { securityContext?: Record<string, number> } } };
          },
      )
      .find((document) => document.kind === 'Deployment');
    const context = backend?.spec?.template?.spec?.securityContext;
    // Proof: changing either value made this test fail; the pod reaches the supervisor's 0700
    // runtime directory only as the same uid.
    expect(context?.['runAsUser']).toBe(vars.puni_solver_uid);
    expect(context?.['runAsGroup']).toBe(vars.puni_solver_uid);
    const tasks = await readFile(join(root, 'infra/ansible/roles/solver/tasks/main.yml'), 'utf8');
    expect(tasks).toContain("name: ['docker.io={{ puni_solver_docker_version }}', unzip]");
    expect(tasks).toContain(
      "creates: '/var/cache/puni-bun-{{ puni_solver_bun_sha256 }}/bun-linux-x64/bun'",
    );
    const sudoers = /content: "(wbs-solver ALL=\(root\) NOPASSWD: [^"]+)\\n"/.exec(tasks)?.[1];
    expect(sudoers).toBe(
      'wbs-solver ALL=(root) NOPASSWD: /usr/local/libexec/puni-cri-peer ^[0-9a-f]{64}$',
    );
  });

  it('lets the root CRI identity helper run only for one exact container id', () => {
    const helper = join(import.meta.dir, '../../../infra/ansible/roles/solver/files/puni-cri-peer');
    // Proof: removing the helper's argument check made these reach /usr/local/bin/k3s (exit 127).
    for (const argv of [
      [],
      ['a'.repeat(63)],
      [`${'a'.repeat(64)} --runtime-endpoint x`],
      ['a'.repeat(64), 'b'],
    ]) {
      expect(Bun.spawnSync(['bash', helper, ...argv]).exitCode).toBe(64);
    }
  });

  it('caps the kubelet below host memory and keeps pods off swap', async () => {
    const root = join(import.meta.dir, '../../..');
    for (const role of ['k3s_server', 'k3s_agent']) {
      const config = await readFile(
        join(root, `infra/ansible/roles/${role}/templates/config.yaml.j2`),
        'utf8',
      );
      const tasks = await readFile(
        join(root, `infra/ansible/roles/${role}/tasks/main.yml`),
        'utf8',
      );
      expect(config).toContain('  - fail-swap-on=false');
      expect(config).toContain('system-reserved=memory={{ puni_kubelet_system_reserved_memory }}');
      expect(config).toContain('kube-reserved=memory={{ puni_kubelet_kube_reserved_memory }}');
      // Overriding one hard-eviction signal resets the omitted ones to zero.
      expect(config).toContain(
        'eviction-hard=memory.available<{{ puni_kubelet_eviction_memory }},nodefs.available<10%,imagefs.available<15%,nodefs.inodesFree<5%',
      );
      expect(tasks).toContain("puni_kubelet_system_reserved_memory is match('^[0-9]+Mi$')");
    }
  });

  it('removes k3s rules only through a checked save and restore', async () => {
    const script = join(
      import.meta.dir,
      '../../../infra/ansible/playbooks/files/puni-remove-k3s-rules.sh',
    );
    const bin = await mkdtemp(join(tmpdir(), 'fleet-rules-'));
    const restored = join(bin, 'restored');
    const fake = async (saveExit: number, restoreExit: number, rules: string) => {
      await writeFile(
        join(bin, 'iptables-save'),
        `#!/bin/sh\nprintf '%s\\n' '${rules}'\nexit ${String(saveExit)}\n`,
        { mode: 0o755 },
      );
      await writeFile(
        join(bin, 'iptables-restore'),
        `#!/bin/sh\ncat > '${restored}'\nexit ${String(restoreExit)}\n`,
        { mode: 0o755 },
      );
      await rm(restored, { force: true });
      return Bun.spawnSync(['bash', script, 'iptables'], {
        env: { PATH: `${bin}:/usr/bin:/bin` },
        stdout: 'pipe',
        stderr: 'pipe',
      });
    };
    const docker = '-A FORWARD -j DOCKER-USER';
    const kube = '-A FORWARD -j KUBE-FORWARD';

    const removed = await fake(0, 0, `${docker}\n${kube}`);
    expect(removed.exitCode).toBe(0);
    expect(removed.stdout.toString()).toBe('changed\n');
    expect(await readFile(restored, 'utf8')).toBe(`${docker}\n`);

    const clean = await fake(0, 0, docker);
    expect(clean.exitCode).toBe(0);
    expect(clean.stdout.toString()).toBe('');
    expect(await Bun.file(restored).exists()).toBe(false);

    // Proof: the former inline `if save | grep -q` form exited 0 with no output for both faults.
    const saveFailed = await fake(3, 0, kube);
    expect(saveFailed.exitCode).not.toBe(0);
    expect(await Bun.file(restored).exists()).toBe(false);
    const restoreFailed = await fake(0, 4, `${docker}\n${kube}`);
    expect(restoreFailed.exitCode).not.toBe(0);
    expect(restoreFailed.stdout.toString()).toBe('');

    expect(Bun.spawnSync(['bash', script, 'ebtables']).exitCode).toBe(64);
  });

  it('keeps the host preflight free of mutating modules', async () => {
    const root = join(import.meta.dir, '../../..');
    const preflight = await readFile(join(root, 'infra/ansible/playbooks/preflight.yml'), 'utf8');
    const modules = [...preflight.matchAll(/^\s+(ansible\.builtin\.[a-z_]+):/gm)].map(
      ([, module]) => module,
    );
    // The QEMU drill in enroll-existing-hosts/verify.md found no file changed by a run; this
    // keeps writers such as file, copy, template, lineinfile, apt or service out of the play.
    expect(new Set(modules)).toEqual(
      new Set([
        'ansible.builtin.assert',
        'ansible.builtin.slurp',
        'ansible.builtin.command',
        'ansible.builtin.stat',
        'ansible.builtin.shell',
        'ansible.builtin.getent',
        'ansible.builtin.set_fact',
        'ansible.builtin.debug',
      ]),
    );
    expect(preflight).not.toMatch(
      /docker (?:inspect|exec|stop|start|rm|run)|systemctl (?:start|stop|restart)/,
    );
  });

  // Proof: deleting bubblewrap and busybox separately from the actual apt task
  // failed this consumer; no synthetic replacement package list is used.
  it('installs both system sandbox tools required by canonical gates', async () => {
    const tasks = parse(
      await readFile(
        join(import.meta.dir, '../../../infra/ansible/roles/gate_host/tasks/main.yml'),
        'utf8',
      ),
    ) as { name: string; 'ansible.builtin.apt'?: { name?: string[] } }[];
    const prerequisites = tasks.find(({ name }) => name === 'Install gate prerequisites');
    expect(prerequisites?.['ansible.builtin.apt']?.name).toContain('bubblewrap');
    expect(prerequisites?.['ansible.builtin.apt']?.name).toContain('busybox');
    expect(prerequisites?.['ansible.builtin.apt']?.name).toContain('gcc');
    expect(prerequisites?.['ansible.builtin.apt']?.name).toContain('libc6-dev');
  });

  // H2-A7 (2026-11-04): `content: |` with `join('\\n')` wrote h2puni's five keys as one line and
  // locked out every caller but the first; the evaluator's E11 to E13 render both forms. The keys
  // are staged and counted before they replace the live file, so a bad render never reaches it.
  // Proof: restoring that copy task failed the staging expectation, moving the install above the
  // staged count failed the order expectation, and dropping the count condition failed the last.
  it('stages the authorized keys, counts them, then installs them', async () => {
    const role = join(import.meta.dir, '../../../infra/ansible/roles/gate_host');
    interface Task {
      name: string;
      changed_when?: boolean;
      register?: string;
      vars?: Record<string, string>;
      'ansible.builtin.import_tasks'?: string;
      'ansible.builtin.copy'?: Record<string, unknown>;
      'ansible.builtin.template'?: Record<string, string>;
      'ansible.builtin.file'?: Record<string, string>;
      'ansible.builtin.command'?: { argv: string[] };
      'ansible.builtin.assert'?: { that: string[] };
    }
    const tasks = parse(await readFile(join(role, 'tasks/main.yml'), 'utf8')) as Task[];
    const staged = '{{ puni_gate_home }}/.ssh/authorized_keys.staged';
    const names = tasks.map(({ name }) => name);
    const first = names.indexOf('Stage the exact gate authorized keys');
    expect(names.slice(first, first + 4)).toEqual([
      'Stage the exact gate authorized keys',
      'Count the staged gate authorized keys',
      'Install the exact gate authorized keys',
      'Remove the staged gate authorized keys',
    ]);
    const [stage, count, install, remove] = tasks.slice(first, first + 4);
    expect(stage['ansible.builtin.template']).toEqual({
      src: 'authorized_keys.j2',
      dest: staged,
      owner: '{{ puni_gate_user }}',
      group: '{{ puni_gate_user }}',
      mode: '0600',
    });
    expect(count['ansible.builtin.import_tasks']).toBe('authorized-keys-count.yml');
    expect(count.vars).toEqual({ puni_gate_keys_file: staged });
    expect(install['ansible.builtin.copy']).toEqual({
      src: staged,
      dest: '{{ puni_gate_home }}/.ssh/authorized_keys',
      remote_src: true,
      owner: '{{ puni_gate_user }}',
      group: '{{ puni_gate_user }}',
      mode: '0600',
    });
    expect(remove['ansible.builtin.file']).toEqual({ path: staged, state: 'absent' });
    expect(await readFile(join(role, 'templates/authorized_keys.j2'), 'utf8')).toBe(
      '{% for key in puni_gate_authorized_keys %}{{ key }}\n{% endfor %}\n',
    );
    // h2puni's own mode; the role had widened it to 0755 on apply 1.
    expect(
      tasks.find(({ name }) => name === 'Create the heavy-lock directory')?.[
        'ansible.builtin.file'
      ]?.['mode'],
    ).toBe('0700');
    const validate = parse(await readFile(join(role, 'tasks/validate.yml'), 'utf8')) as Task[];
    const live = validate.find(({ name }) => name === 'Count the live gate authorized keys');
    expect(live?.['ansible.builtin.import_tasks']).toBe('authorized-keys-count.yml');
    expect(live?.vars).toEqual({
      puni_gate_keys_file: '{{ puni_gate_home }}/.ssh/authorized_keys',
    });
    const counted = parse(
      await readFile(join(role, 'tasks/authorized-keys-count.yml'), 'utf8'),
    ) as Task[];
    expect(counted[0]?.['ansible.builtin.command']?.argv).toEqual([
      'ssh-keygen',
      '-lf',
      '{{ puni_gate_keys_file }}',
    ]);
    expect(counted[0]?.register).toBe('puni_gate_keys_probe');
    expect(counted[0]?.changed_when).toBe(false);
    expect(counted[1]?.['ansible.builtin.assert']?.that).toEqual([
      'puni_gate_keys_probe.stdout_lines | length == puni_gate_authorized_keys | length',
    ]);
  });

  it('requires system resolutions and both literal BusyBox paths in gate validation', async () => {
    const tasks = parse(
      await readFile(
        join(import.meta.dir, '../../../infra/ansible/roles/gate_host/tasks/validate.yml'),
        'utf8',
      ),
    ) as {
      name: string;
      become_user?: string;
      changed_when?: boolean;
      'ansible.builtin.command'?: { argv: string[] };
      'ansible.builtin.assert'?: { that: string[] };
    }[];
    expect(
      tasks.find(({ name }) => name === 'Require system sandbox tools')?.['ansible.builtin.assert']
        ?.that,
    ).toEqual([
      "puni_gate_sandbox_probe.stdout_lines[0] == '/usr/bin/bwrap'",
      "puni_gate_sandbox_probe.stdout_lines[1] is match('^bubblewrap [0-9]')",
      "puni_gate_sandbox_probe.stdout_lines[2] == '/usr/bin/busybox'",
    ]);
    for (const path of ['/bin/busybox', '/usr/bin/busybox']) {
      const probe = tasks.find((task) => task['ansible.builtin.command']?.argv[0] === path);
      expect(probe?.['ansible.builtin.command']?.argv).toEqual([path, 'true']);
      expect(probe?.become_user).toBe('{{ puni_gate_user }}');
      expect(probe?.changed_when).toBe(false);
    }
  });

  // This executes the unchanged parsed command with controlled PATH binaries.
  // Healthy output proves shell propagation, not the separate system-path assert.
  for (const fault of [
    'healthy',
    'bwrap-missing',
    'bwrap-nonexecutable',
    'bwrap-failed',
    'busybox-missing',
    'busybox-nonexecutable',
    'busybox-failed',
  ] as const) {
    it(`propagates ${fault} from the exact gate sandbox PATH probe`, async () => {
      const tasks = parse(
        await readFile(
          join(import.meta.dir, '../../../infra/ansible/roles/gate_host/tasks/validate.yml'),
          'utf8',
        ),
      ) as {
        name: string;
        become_user?: string;
        changed_when?: boolean;
        'ansible.builtin.command'?: { argv: string[] };
      }[];
      const probe = tasks.find(
        ({ name }) => name === 'Resolve sandbox tools the way a remote gate does',
      );
      const argv = probe?.['ansible.builtin.command']?.argv;
      expect(argv).toBeDefined();
      if (argv === undefined) throw Error('Required gate sandbox probe absent');
      expect(probe?.become_user).toBe('{{ puni_gate_user }}');
      expect(probe?.changed_when).toBe(false);
      const home = await mkdtemp(join(tmpdir(), 'gate-sandbox-probe-'));
      try {
        const bin = join(home, 'bin');
        await mkdir(bin);
        await writeFile(join(home, '.bashrc'), 'export PATH="$PROBE_BIN"\n');
        const log = join(home, 'probes');
        for (const tool of ['bwrap', 'busybox']) {
          if (fault === `${tool}-missing`) continue;
          const path = join(bin, tool);
          await writeFile(
            path,
            `#!/bin/sh\nprintf '%s\\n' '${tool}' >> "$PROBE_LOG"\n${fault === `${tool}-failed` ? 'exit 74' : tool === 'bwrap' ? "printf 'bubblewrap 0.0.0\\n'" : 'exit 0'}\n`,
          );
          await chmod(path, fault === `${tool}-nonexecutable` ? 0o600 : 0o700);
        }
        const execution = Bun.spawnSync(argv, {
          env: { ...process.env, HOME: home, PROBE_BIN: bin, PROBE_LOG: log },
          stdout: 'pipe',
          stderr: 'pipe',
          timeout: 5000,
        });
        if (fault === 'healthy') {
          expect(execution.exitCode).toBe(0);
          expect(execution.stdout.toString().trim().split('\n')).toEqual([
            join(bin, 'bwrap'),
            'bubblewrap 0.0.0',
            join(bin, 'busybox'),
          ]);
          expect(await readFile(log, 'utf8')).toBe('bwrap\nbusybox\n');
        } else {
          expect(execution.exitCode).not.toBe(0);
          if (fault.endsWith('-failed')) expect(execution.exitCode).toBe(74);
          if (fault.startsWith('bwrap-'))
            expect(execution.stdout.toString()).not.toContain(join(bin, 'busybox'));
        }
      } finally {
        await rm(home, { recursive: true });
      }
    });
  }

  // Without the buildx plugin `docker build` uses the legacy builder, whose per-step intermediate
  // containers carry no `puni.job` label, so every gate record was attribution incomplete
  // (dash-host-jobs task 6.21). Proof: against the role before task 6.21 this test failed (no
  // install task, no pin in the defaults).
  it('installs the pinned docker-buildx package and asserts its version', async () => {
    const role = join(import.meta.dir, '../../../infra/ansible/roles/gate_host');
    const defaults = parse(await readFile(join(role, 'defaults/main.yml'), 'utf8')) as Record<
      string,
      unknown
    >;
    expect(defaults['puni_gate_docker_buildx_version']).toBe('0.30.1-0ubuntu1');
    const tasks = parse(await readFile(join(role, 'tasks/main.yml'), 'utf8')) as {
      name: string;
      register?: string;
      changed_when?: boolean;
      tags?: string[];
      'ansible.builtin.apt'?: { name?: string[]; state?: string };
      'ansible.builtin.command'?: { argv: string[] };
      'ansible.builtin.assert'?: { that: string[] };
    }[];
    const names = tasks.map(({ name }) => name);
    const install = names.indexOf('Install the pinned docker-buildx package');
    expect(names.slice(install, install + 3)).toEqual([
      'Install the pinned docker-buildx package',
      'Read the installed docker-buildx package version',
      'Require the pinned docker-buildx package',
    ]);
    // After the Docker group read (the role adds the plugin to an existing engine), before
    // validation. Proof: moving the tasks above that read failed the first expectation.
    expect(install).toBeGreaterThan(names.indexOf('Read the Docker group'));
    expect(install).toBeLessThan(names.indexOf('Prove the gate account can run a gate'));
    const [apt, read, pinned] = tasks.slice(install, install + 3);
    expect(apt['ansible.builtin.apt']?.name).toEqual([
      'docker-buildx={{ puni_gate_docker_buildx_version }}',
    ]);
    expect(apt['ansible.builtin.apt']?.state).toBe('present');
    expect(read['ansible.builtin.command']?.argv).toEqual([
      'dpkg-query',
      '--showformat=${Version}',
      '--show',
      'docker-buildx',
    ]);
    expect(read.changed_when).toBe(false);
    expect(read.tags).toContain('validate');
    expect(pinned['ansible.builtin.assert']?.that).toEqual([
      `${read.register ?? 'unregistered'}.stdout == puni_gate_docker_buildx_version`,
    ]);
    expect(pinned.tags).toContain('validate');
  });

  for (const fault of ['healthy', 'buildx-missing', 'docker-missing'] as const) {
    it(`propagates ${fault} from the exact gate BuildKit probe`, async () => {
      const tasks = parse(
        await readFile(
          join(import.meta.dir, '../../../infra/ansible/roles/gate_host/tasks/validate.yml'),
          'utf8',
        ),
      ) as {
        name: string;
        become_user?: string;
        changed_when?: boolean;
        'ansible.builtin.command'?: { argv: string[] };
      }[];
      const probe = tasks.find(
        ({ name }) => name === 'Resolve BuildKit the way the solver smoke does',
      );
      const argv = probe?.['ansible.builtin.command']?.argv;
      if (argv === undefined) throw Error('Required gate BuildKit probe absent');
      expect(probe?.become_user).toBe('{{ puni_gate_user }}');
      expect(probe?.changed_when).toBe(false);
      const home = await mkdtemp(join(tmpdir(), 'gate-buildx-probe-'));
      try {
        const bin = join(home, 'bin');
        await mkdir(bin);
        await writeFile(join(home, '.bashrc'), 'export PATH="$PROBE_BIN"\n');
        if (fault !== 'docker-missing') {
          await writeFile(
            join(bin, 'docker'),
            fault === 'buildx-missing'
              ? '#!/bin/sh\necho "docker: unknown command: docker $1" >&2\nexit 1\n'
              : "#!/bin/sh\n[ \"$1 $2\" = 'buildx version' ] || exit 2\necho 'github.com/docker/buildx 0.30.1'\n",
          );
          await chmod(join(bin, 'docker'), 0o700);
        }
        const execution = Bun.spawnSync(argv, {
          env: { ...process.env, HOME: home, PROBE_BIN: bin },
          stdout: 'pipe',
          stderr: 'pipe',
          timeout: 5000,
        });
        if (fault === 'healthy') {
          expect(execution.exitCode).toBe(0);
          expect(execution.stdout.toString()).toBe('github.com/docker/buildx 0.30.1\n');
        } else {
          expect(execution.exitCode).not.toBe(0);
        }
      } finally {
        await rm(home, { recursive: true });
      }
    });
  }

  it('configures a gate host whose lock and toolchain match the gate scripts', async () => {
    const root = join(import.meta.dir, '../../..');
    const defaults = parse(
      await readFile(join(root, 'infra/ansible/roles/gate_host/defaults/main.yml'), 'utf8'),
    ) as Record<string, string>;
    const tasks = await readFile(
      join(root, 'infra/ansible/roles/gate_host/tasks/main.yml'),
      'utf8',
    );
    const bashrc = await readFile(
      join(root, 'infra/ansible/roles/gate_host/templates/bashrc.j2'),
      'utf8',
    );
    const lockLibrary = await readFile(join(root, 'bin/heavy-lock-lib.sh'), 'utf8');
    const inventory = parse(
      await readFile(join(root, 'infra/ansible/inventory/production-existing-hosts.yml'), 'utf8'),
    ) as { all: { children: Partial<Record<string, { hosts: Record<string, unknown> }>> } };
    const linuxLock = /Linux\) printf '%s\\n' (\S+) ;;/.exec(lockLibrary)?.[1];
    // Proof: setting puni_gate_home to /home/puni-gate failed this expectation (the library's
    // Linux path stayed /home/puni1/...); it takes no override, so the home is the only route.
    expect(linuxLock).toBe(`${defaults['puni_gate_home']}/.cache/wbs-heavy-work.lock`);
    expect(defaults['puni_gate_user']).toBe('puni1');
    expect(Object.keys(inventory.all.children['gate_hosts']?.hosts ?? {})).toEqual([
      'h4claw',
      'h2puni',
    ]);
    expect(Object.keys(inventory.all.children['k3s_bootstrap_servers']?.hosts ?? {})).toEqual([
      'h4claw',
    ]);
    // The sudo exception is opt-in per host and only h2puni carries it (gate-hosts.md, step 0).
    // Proof: setting the default to true, and adding the flag to h4claw, each failed this.
    expect(defaults['puni_gate_account_may_sudo']).toBe<boolean>(false);
    expect(
      Object.entries(inventory.all.children['gate_hosts']?.hosts ?? {})
        .filter(
          ([, host]) =>
            (host as Record<string, unknown> | null)?.['puni_gate_account_may_sudo'] === true,
        )
        .map(([name]) => name),
    ).toEqual(['h2puni']);
    // Only h2puni launches from a second checkout: its dev poller runs solver-image-publish from
    // ~/wbs-dev/src, which `ops pool switch-mode concurrent` must verify (gate-hosts.md, step 0).
    // Proof: dropping ~/wbs-dev/src from h2puni's list, and giving h4claw the same list, each
    // failed this.
    const poolDefaults: Record<string, unknown> = defaults;
    expect(poolDefaults['puni_gate_pool_launcher_checkouts']).toEqual([
      '{{ puni_gate_launcher_checkout }}',
    ]);
    expect(
      Object.fromEntries(
        Object.entries(inventory.all.children['gate_hosts']?.hosts ?? {}).map(([name, host]) => [
          name,
          (host as Record<string, unknown> | null)?.['puni_gate_pool_launcher_checkouts'],
        ]),
      ),
    ).toEqual({
      h4claw: undefined,
      h2puni: ['/home/puni1/puni-00-gate-launcher', '/home/puni1/wbs-dev/src'],
    });
    // The second token unit beside the Dagger one, created and read by the same looped tasks.
    // Proof: dropping `docker_build` from the exclusive units, and the loop from either task,
    // each failed this.
    expect(poolDefaults['puni_gate_pool_exclusive_units']).toEqual({
      gate_tree: ['{{ puni_gate_checkout }}', '{{ puni_gate_second_checkout }}'],
      dagger_engine: ['{{ puni_gate_pool_dagger_unit }}'],
      docker_build: ['{{ puni_gate_pool_docker_build_unit }}'],
    });
    expect(defaults['puni_gate_pool_docker_build_unit']).toBe(
      '{{ puni_gate_pool_units_root }}/docker_build',
    );
    expect(poolDefaults['puni_gate_pool_token_units']).toEqual([
      '{{ puni_gate_pool_dagger_unit }}',
      '{{ puni_gate_pool_docker_build_unit }}',
    ]);
    const tokenTasks = await Promise.all(
      (
        [
          ['host-pool.yml', 'Create the token units'],
          ['validate.yml', 'Read the token units'],
        ] as const
      ).map(async ([file, name]) => {
        const roleTasks = parse(
          await readFile(join(root, 'infra/ansible/roles/gate_host/tasks', file), 'utf8'),
        ) as {
          name: string;
          loop?: string;
          when?: string;
          'ansible.builtin.command'?: { argv: string[] };
        }[];
        const found = roleTasks.find((candidate) => candidate.name === name);
        return [found?.loop, found?.['ansible.builtin.command']?.argv.at(-1), found?.when];
      }),
    );
    expect(tokenTasks).toEqual([
      ['{{ puni_gate_pool_token_units }}', '{{ item }}', undefined],
      ['{{ puni_gate_pool_token_units }}', '{{ item }}', undefined],
    ]);
    // The configuration enrolls the host, so only an enrolled host gets it (S6C-A2).
    // Proof: removing that task's `when` failed this (`Received: undefined`).
    const poolTasks = parse(
      await readFile(join(root, 'infra/ansible/roles/gate_host/tasks/host-pool.yml'), 'utf8'),
    ) as { name: string; when?: string }[];
    expect(
      poolTasks.find((candidate) => candidate.name === 'Write the host pool configuration')?.when,
    ).toBe('puni_gate_host_pool_enroll');
    // The launcher refresh pair (dash-host-jobs 6.9) is installed on every gate host, like the
    // other Dash units, and only its timer is enabled, and only where the host is enrolled.
    // Proof: dropping either refresh unit from the install loop, the timer from the enable loop,
    // or the enable task's `when`, each failed this (verify.md Slice 6d, 6d-F8).
    const unitTasks = Object.fromEntries(
      (poolTasks as { name: string; when?: string; loop?: string[] }[])
        .filter((candidate) =>
          [
            'Install the Dash user units',
            'Enable the Dash user units on an enrolled host',
          ].includes(candidate.name),
        )
        .map((candidate) => [candidate.name, { loop: candidate.loop, when: candidate.when }]),
    );
    expect(unitTasks).toEqual({
      'Install the Dash user units': {
        loop: [
          'dash-resources-watch.service',
          'dash-job-audit.service',
          'dash-job-audit.timer',
          'gate-launcher-refresh.service',
          'gate-launcher-refresh.timer',
        ],
        when: undefined,
      },
      'Enable the Dash user units on an enrolled host': {
        loop: [
          'dash-resources-watch.service',
          'dash-job-audit.timer',
          'gate-launcher-refresh.timer',
        ],
        when: 'puni_gate_host_pool_enroll',
      },
    });
    const poolTemplate = await readFile(
      join(root, 'infra/ansible/roles/gate_host/templates/host-pool.json.j2'),
      'utf8',
    );
    expect(poolTemplate).toContain(
      '"launcherCheckouts": {{ puni_gate_pool_launcher_checkouts | to_json }}',
    );
    // The non-interactive SSH shell a remote gate runs in stops at the guard, so the pinned PATH
    // has to precede it. Proof: moving the PATH line below the guard failed (351 not < 309).
    expect(bashrc.indexOf('export PATH=')).toBeGreaterThan(-1);
    expect(bashrc.indexOf('export PATH=')).toBeLessThan(bashrc.indexOf('case $- in'));
    // The gate owns the tree's head after the first clone; Ansible must never move it.
    expect(tasks).toContain('update: false');
    expect(tasks).toContain("checksum: 'sha256:{{ puni_gate_bun_lock.sha256 }}'");
    // Nx's bin is `#!/usr/bin/env node`: a gate host without a pinned Node on the gate PATH exits
    // 127 at the first Nx script (h4claw's first live gate, 2026-10-21). Proof: dropping the
    // `.node-` segment from the template's PATH failed the second expectation locally.
    expect(tasks).toContain("checksum: 'sha256:{{ puni_gate_node_lock.sha256 }}'");
    expect(bashrc).toContain('{{ puni_gate_home }}/.node-{{ puni_gate_node_version }}/bin');
    // twilight-dash's activation tests hash and run /usr/bin/gh; a gate host without it fails 60
    // cases with ENOENT (h4claw live gate, 2026-10-21). Proof: dropping the checksum line from
    // the gh fetch task failed this expectation.
    expect(tasks).toContain("checksum: 'sha256:{{ puni_gate_gh_lock.sha256 }}'");
    expect(tasks).toContain("deb: '/var/cache/puni-gate-gh-{{ puni_gate_gh_lock.sha256 }}.deb'");
    expect(tasks).toContain('extra_args: --require-hashes');
    // Proof: `groups: [docker, sudo]` and the string form `groups: docker,sudo` both failed this.
    expect(tasks).not.toMatch(/groups:.*sudo/);
  });

  it('appends the enrollment toleration to CoreDNS and keeps the packaged ones', async () => {
    const root = join(import.meta.dir, '../../..');
    const play = parse(
      await readFile(join(root, 'infra/ansible/playbooks/validate-enrollment.yml'), 'utf8'),
    ) as {
      tasks: { name: string; when?: string; args?: { stdin?: string }; [key: string]: unknown }[];
    }[];
    const task = play[0].tasks.find(
      ({ name }) => name === 'Allow CoreDNS to start while enrollment remains restricted',
    );
    // A strategic patch replaces `tolerations`, which has no merge key, and drops the packaged
    // CriticalAddonsOnly toleration a platform-services server needs (slice 1.2).
    // Proof: a malformed --type=json-extra flag passed the substring check.
    const args = String(task?.['ansible.builtin.command']).trim().split(/\s+/);
    expect(args).toContain('--type=json');
    expect(JSON.parse(task?.args?.stdin ?? 'null')).toEqual([
      {
        op: 'add',
        path: '/spec/template/spec/tolerations/-',
        value: { key: 'puni.io/enrollment', operator: 'Exists', effect: 'NoSchedule' },
      },
    ]);
    expect(task?.when).toContain("selectattr('key', 'equalto', 'puni.io/enrollment')");
  });

  it('creates the operator before the network role in firewall.yml', async () => {
    const root = join(import.meta.dir, '../../..');
    const read = async (path: string) =>
      parse(await readFile(join(root, 'infra/ansible', path), 'utf8')) as unknown;
    const [play] = (await read('playbooks/firewall.yml')) as {
      tasks: {
        when?: string;
        'ansible.builtin.include_role'?: { name: string; tasks_from?: string };
      }[];
    }[];
    const included = play.tasks.map((task) => task['ansible.builtin.include_role']);
    const operator = included.findIndex((role) => role?.tasks_from === 'operator.yml');
    const network = included.findIndex((role) => role?.name === 'network');
    // The fresh login that confirms a separated firewall logs in as this operator, and A26 runs
    // before base (A3) creates it otherwise.
    expect(operator).toBeGreaterThanOrEqual(0);
    expect(operator).toBeLessThan(network);
    expect(play.tasks[operator].when).toBe('puni_public_ports is defined');
    // The key check compares against the very list operator.yml installs.
    const installs = (
      (await read('roles/base/tasks/operator.yml')) as { vars?: { puni_keys?: string } }[]
    ).find((task) => task.vars?.puni_keys !== undefined)?.vars?.puni_keys;
    const checks = (
      (await read('roles/network/tasks/inputs.yml')) as {
        vars?: { puni_fresh_authorized_keys?: string };
      }[]
    ).find((task) => task.vars?.puni_fresh_authorized_keys !== undefined)?.vars
      ?.puni_fresh_authorized_keys;
    expect(installs).toBe('{{ puni_operator_authorized_keys }}');
    expect(checks).toBe(installs);
  });

  it("gives the bastion's jump user no login shell", async () => {
    const root = join(import.meta.dir, '../../..');
    const tasks = parse(
      await readFile(join(root, 'infra/ansible/roles/bastion/tasks/main.yml'), 'utf8'),
    ) as Record<string, { name?: string; shell?: string } | undefined>[];
    const jump = tasks
      .map((task) => task['ansible.builtin.user'])
      .find((user) => user?.name === 'jump');
    expect(jump?.shell).toBe('/usr/sbin/nologin');
  });

  it('ships no role defaults for required security or identity state', async () => {
    const root = join(import.meta.dir, '../../..');
    for (const role of ['base', 'network', 'storage', 'k3s_server', 'k3s_agent', 'bastion']) {
      const defaults = Bun.file(join(root, `infra/ansible/roles/${role}/defaults/main.yml`));
      expect(await defaults.exists()).toBe(false);
    }
  });

  it('keeps token files private and enrollment taints until validation', async () => {
    const root = join(import.meta.dir, '../../..');
    const serverConfig = await readFile(
      join(root, 'infra/ansible/roles/k3s_server/templates/config.yaml.j2'),
      'utf8',
    );
    const agentConfig = await readFile(
      join(root, 'infra/ansible/roles/k3s_agent/templates/config.yaml.j2'),
      'utf8',
    );
    const validation = await readFile(
      join(root, 'infra/ansible/playbooks/validate-enrollment.yml'),
      'utf8',
    );

    expect(serverConfig).toContain('token-file: /etc/rancher/k3s/server-token');
    expect(agentConfig).toContain('token-file: /etc/rancher/k3s/agent-token');
    expect(serverConfig).toContain('puni.io/enrollment=pending:NoSchedule');
    expect(agentConfig).toContain('puni.io/enrollment=pending:NoSchedule');
    expect(validation).toContain('kubectl wait --for=condition=Ready');
    expect(validation).toContain('deployment/coredns');
    expect(validation).toContain('kubectl patch deployment coredns');
    expect(validation).toContain('--patch-file=/dev/stdin');
    expect(validation).toContain('exec busybox inetd -f /inetd.conf');
    expect(validation).toContain('"key":"puni.io/enrollment"');
    expect(validation.match(/key: puni\.io\/worker-control-plane/g)).toHaveLength(2);
    expect(validation).toContain('../tasks/require-enrollment-identity.yml');
    expect(validation).toContain('puni_node_identity.1.content | b64decode | trim');
    expect(validation).toContain('hostvars[puni_node_identity.0.item].ansible_host');
    expect(validation).toContain(
      'dns-network-{{ ansible_loop.index }}-{{ puni_validation_run_id }}',
    );
    expect(validation).toContain('puni.io/enrollment:NoSchedule-');
    expect(validation).toContain('Remove the validation receiver after the probes passed');
    const server = await readFile(
      join(root, 'infra/ansible/roles/k3s_server/tasks/main.yml'),
      'utf8',
    );
    expect(server).toContain('argv: [k3s, kubectl, create, namespace, puni-system]');
    expect(serverConfig).toContain('puni.dev/capability-{{ capability }}=true');
    expect(agentConfig).toContain('puni.dev/capability-{{ capability }}=true');
  });
});
