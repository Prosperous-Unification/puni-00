## Commands

Run on the Linux laptop, on `feat/wbs-create-agent-and-exhaustion-detail` off `937da8cb5`,
every one with `env -u CLAUDECODE`, one heavy target at a time.

[Recorded command run (5)](https://github.com/Prosperous-Unification/puni-00/blob/646f8bdd175eeb6d70ae7931bf122c8c55404ec1/openspec/changes/wbs-create-agent-and-exhaustion-detail/verify.md?plain=1#L12-L16)

| Command                                                                                                                                                                                                     | Result         |
| ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------- |
| claim-occupancy-race, resource-organization, swarm-rehearsal, directory and directory-command-organization controllers, directory.resource, plan-commands, command-bindings, definitions, MCP openapi-tools | each 0 fail    |
| `nx run <lib>:typecheck` for the 13 WBS projects of the brief, one at a time                                                                                                                                | each succeeded |
| `nx run wbs-{domain,contracts,core,store-sqlite,be-01}:lint`                                                                                                                                                | each succeeded |

[Recorded command run (2)](https://github.com/Prosperous-Unification/puni-00/blob/646f8bdd175eeb6d70ae7931bf122c8c55404ec1/openspec/changes/wbs-create-agent-and-exhaustion-detail/verify.md?plain=1#L20-L21)

| Command                                    | Result                                                                                                                                |
| ------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------- |
| `nx run tool-devsync:test --skip-nx-cache` | exit 0 on the committed tree (a first run, before `verify.md` was tracked, failed only the index-checker case on that untracked path) |

### Not run, and why

- `bin/h2puni-gate.sh` and the h4claw gate: the brief asks for a PR, not a gate; CI runs
  the full gate on the PR.
- fe-01 tests: fe-01 is unchanged. `plan-refusal.ts` maps `resources_exhausted` by code
  alone and reads no detail field, so the additive `resources` reaches no fe-01 branch.

## Proofs (R5)

Each fault was injected into the production path, the named test watched failing, and the
fault reverted; watched 2026-10-23.

[Recorded fault injections (7)](https://github.com/Prosperous-Unification/puni-00/blob/646f8bdd175eeb6d70ae7931bf122c8c55404ec1/openspec/changes/wbs-create-agent-and-exhaustion-detail/verify.md?plain=1#L36-L44)

## Decisions

- `resources_exhausted` stays additive: the top-level fields are the first short resource,
  as before, and `resources` lists every one. No reader had to change.
- `createPerson` naming a held person keeps that person's kind, as the plan import does;
  the answer's `entity.kind` says which kind was kept. Changing a kind stays
  `patchPerson`'s job.
- `personKind` is validated as `patchPerson.patch.kind` is (`string` on the wire,
  `invalid_kind` in the service), so the refusal stays reachable through the API.
- The obsolete sentence in `wbs-organization-limits`' delta is replaced by this change's
  MODIFIED requirement, not edited there: both changes are unarchived, and this one must be
  archived after it.
