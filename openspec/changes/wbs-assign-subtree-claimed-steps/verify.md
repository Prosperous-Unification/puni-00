## Commands

Run on the Linux laptop, on `fix/wbs-assign-subtree-claimed` off `24602e8d6`, every bun test
with `env -u CLAUDECODE`, one heavy target at a time, after the Fable review of #715.

[Recorded verification (commands, 13 rows)](https://github.com/Prosperous-Unification/puni-00/blob/6db46bae81162f9d9aaa9f30b3205d6357e25f80/openspec/changes/wbs-assign-subtree-claimed-steps/verify.md?plain=1#L6-L20)

### Not run, and why

- `nx run wbs-be-01:test` (full suite) and `wbs-mcp-01:lint`: another heavy agent shares the
  laptop; the be-01 files that exercise `assignSubtree` ran directly above, and no mcp-01
  source changed. CI runs the full gate on the PR.
- `bin/h2puni-gate.sh`: the brief asks for a PR; CI runs the full gate, and done waits on it.

### Archive order

Archive after `wbs-resources`: the delta modifies a requirement that change adds, so until
then `openspec validate` reports "Archive would refuse … target spec does not exist".

## Proofs (R5)

The listing is a reported outcome, not a safety check; each slice was still watched red
first, and each condition of `findReassignedClaimedSteps` was broken on the production path,
the test watched failing, and the fault reverted. Watched 2026-10-24.

[Recorded verification (faults, 8 rows)](https://github.com/Prosperous-Unification/puni-00/blob/6db46bae81162f9d9aaa9f30b3205d6357e25f80/openspec/changes/wbs-assign-subtree-claimed-steps/verify.md?plain=1#L40-L49)

## Decisions

- Report, never refuse; only a claim on the assigned step counts; the holder is named by
  claim id, person id and run (see the proposal).
- The `claim_step` unique index on `(work_item_id, step_id)` allows one step claim per step,
  so each entry has exactly one holder.
- A service built without a claim store throws: every production composition
  (`servicesOver` in `compose.ts`) wires one.
