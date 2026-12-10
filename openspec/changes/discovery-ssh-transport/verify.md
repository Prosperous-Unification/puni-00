# Verification

All runs were on the lane worktree `batch-10/070-05-discovery-transport` on the operator
workstation and contacted no real host, cluster or cloud API. Bun tests ran under
`env -u CLAUDECODE -u CLAUDE_CODE_ENTRYPOINT`.

## Tests

[Recorded command outcomes (5)](https://github.com/Prosperous-Unification/puni-00/blob/646f8bdd175eeb6d70ae7931bf122c8c55404ec1/openspec/changes/discovery-ssh-transport/verify.md?plain=1#L9-L15)

## Fault injection

Each fault was applied alone to the production source, `ssh-transport.test.ts`,
`discover.test.ts` and `lab-provider.test.ts` were run, and the source was restored. Every row
failed at least one test; none passed.

[Recorded fault injections (21)](https://github.com/Prosperous-Unification/puni-00/blob/646f8bdd175eeb6d70ae7931bf122c8c55404ec1/openspec/changes/discovery-ssh-transport/verify.md?plain=1#L23-L45)

### Decision A28: API forward and `.invalid` clusters

The same procedure, with `api-forward.test.ts` and `contracts.test.ts` added to the run.

[Recorded fault injections (11)](https://github.com/Prosperous-Unification/puni-00/blob/646f8bdd175eeb6d70ae7931bf122c8c55404ec1/openspec/changes/discovery-ssh-transport/verify.md?plain=1#L51-L63)

## Rehearsal through the locked controller

A scratch script rendered the transport with `readSshTransport`, `renderControllerTransport` and
`renderSshDiscoveryVariables` and ran exactly the `docker run … timeout … ansible-playbook
infra/ansible/playbooks/discover.yml --inventory <address>, --extra-vars …` shape of
`buildControllerCommand` and `buildSshDiscoveryCommand` in the controller
`ghcr.io/prosperous-unification/fleet-controller:0.1.0@sha256:372f6f43…62de`. Targets were
disposable `oven/bun:1.4.2-alpine` containers with OpenSSH and Python (target 172.17.0.3, jump
172.17.0.4, user `fleet`), the key held only in a local `ssh-agent`. Both containers and the agent
were removed afterwards.

| Case                                                  | Result                                                                                                 |
| ----------------------------------------------------- | ------------------------------------------------------------------------------------------------------ |
| pinned key                                            | `PUNI_MACHINE_FACT={"machineId": "0123…cdef", "address": "172.17.0.3", …}`, `ok=3 changed=0`, exit 0   |
| `known_hosts` pins another key for the target         | `Host key for 172.17.0.3 has changed and you have requested strict checking.` `unreachable=1`, exit 4  |
| same, with `ANSIBLE_HOST_KEY_CHECKING=False` injected | connected and emitted the fact, exit 0: Ansible's `StrictHostKeyChecking=no` wins over the common args |
| jump via the target itself                            | fact emitted; sshd logged the session from 172.17.0.3, the jump                                        |
| separate pinned jump                                  | fact emitted; the target logged `Accepted publickey for fleet from 172.17.0.4`                         |
| jump pinned to another key                            | `Connection closed by UNKNOWN port 65535`, `unreachable=1`, exit 4; jump logged `[preauth]` close      |

The third row is why `ANSIBLE_HOST_KEY_CHECKING=True` is rendered rather than left to the image or
an Ansible configuration file.

### API forward (A28)

A second scratch script called the production `readSshTransport` and `openSshApiForward` with
the locked controller against a disposable sshd (172.17.0.3) whose loopback served TLS on 6443
with `openssl s_server`, then ran the forwarded `kubectl --context platform --server
https://127.0.0.1:<port> --tls-server-name 172.17.0.3 get nodes -o json` in the controller with
a kubeconfig holding the rehearsal CA.

| Case                               | Result                                                                                                 |
| ---------------------------------- | ------------------------------------------------------------------------------------------------------ |
| certificate with SAN 172.17.0.3    | forward opened; TLS verified; kubectl then failed on the non-Kubernetes body (`invalid character '<'`) |
| certificate with SAN 10.9.9.9 only | `tls: failed to verify certificate: x509: certificate is valid for 10.9.9.9, not 172.17.0.3`           |
| `known_hosts` pins another key     | `forward refused: SSH API forward to 172.17.0.3 exited 255: … Host key verification failed.`           |
| after each close                   | `docker ps --filter name=puni-fleet-forward` listed none                                               |

## Not run

- Discovery against h4claw or h3mon: lanes never touch production hosts; task 8 belongs to a host
  lane run from h2puni.
- The full `tool-fleet:discover` command against the sshd containers: its provider and Kubernetes
  sources need an hcloud inventory and a cluster; the CLI wiring is covered by the fixture test.
- The container user: the controller runs as uid 1000, so the operator's owner-only
  `known_hosts` and agent socket must be readable by uid 1000 (true on the workstation here; the
  playbook procedure has the same constraint on h2puni). The runbook states it.
- An empty agent: discovery checks only that `SSH_AUTH_SOCK` is a socket; an agent without the
  key fails at login, not as a typed refusal.
- A forwarded `kubectl get nodes` against h4claw: not run; lanes do not contact production.
