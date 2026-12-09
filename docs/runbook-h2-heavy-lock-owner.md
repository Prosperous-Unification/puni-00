# Who holds h2puni's heavy lock?

For running and queued Dash jobs on an enrolled host, run this in the gate launcher checkout:

```sh
bun apps/twilight-structure/twilight-dash/cli/src/entrypoint.ts ops job status --config ~/.config/dash/host-pool.json
```

To identify the process and checkout holding h2puni's shared lock, run the following from a machine
with the `h2puni` SSH alias. It reads lock status, the process table and the checkout. Repeat the
lookup for current ownership.

```sh
ssh h2puni 'bash -s' <<'SH'
set -euo pipefail
lock_status=/home/puni1/puni-00-gate-launcher/bin/with-heavy-lock.sh
before=$($lock_status status)
printf '%s\n' "$before"
line=${before%%$'\n'*}
case "$line" in
  'heavy lock: holder none') exit 0 ;;
  'heavy lock: holder claiming')
    printf 'Holder claim is in progress; rerun to identify the process.\n' >&2
    exit 75
    ;;
esac
if [[ $line =~ ^heavy\ lock:\ holder\ pid\ ([0-9]+)\ label\ (.+)$ ]]; then
  pid=${BASH_REMATCH[1]}
  label=${BASH_REMATCH[2]}
else
  printf 'Unrecognized holder status; do not infer an owner.\n' >&2
  exit 70
fi
if ! process=$(ps -p "$pid" -o lstart=,pid=,ppid=,user=,stat=,args=); then
  printf 'Recorded holder PID %s is gone; status may have changed:\n' "$pid" >&2
  $lock_status status >&2
  exit 75
fi
if ! started=$(ps -p "$pid" -o lstart=); then
  printf 'Recorded holder PID %s exited during lookup; status now:\n' "$pid" >&2
  $lock_status status >&2
  exit 75
fi
if ! checkout=$(readlink -f "/proc/$pid/cwd"); then
  printf 'Cannot read holder PID %s cwd; status now:\n' "$pid" >&2
  $lock_status status >&2
  exit 70
fi
printf 'Process: %s\nCheckout cwd: %s\n' "$process" "$checkout"
source_known=0
if root=$(git -C "$checkout" rev-parse --show-toplevel 2>/dev/null) &&
   sha=$(git -C "$checkout" rev-parse --verify HEAD 2>/dev/null) &&
   refs=$(git -C "$checkout" for-each-ref --points-at="$sha" --format='%(refname:short)' refs/heads refs/remotes); then
  printf 'Repository: %s\nHEAD: %s\n' "$root" "$sha"
  if [[ -n $refs ]]; then
    printf 'Refs at HEAD (branch hints, not launch identity):\n%s\n' "$refs"
  else
    printf 'Refs at HEAD: none (launch branch unknown)\n'
  fi
  source_known=1
else
  printf 'Git checkout/HEAD/refs: unknown; do not infer fleet from this process.\n' >&2
fi
after=$($lock_status status)
after_line=${after%%$'\n'*}
if ! current_started=$(ps -p "$pid" -o lstart=) ||
   [[ $after_line != "$line" || $current_started != "$started" ]]; then
  printf 'Holder changed or exited during lookup; discard attribution and rerun. Current status:\n%s\n' "$after" >&2
  exit 75
fi
if [[ $source_known -eq 1 ]] && [[ $(git -C "$checkout" rev-parse --verify HEAD) != "$sha" ]]; then
  printf 'Checkout HEAD changed during lookup; rerun.\n' >&2
  exit 75
fi
if [[ $source_known -eq 1 && $label =~ ^gate:([0-9a-f]{8})$ ]]; then
  requested_prefix=${BASH_REMATCH[1]}
  if [[ ${sha:0:8} != "$requested_prefix" ]]; then
    printf 'Gate label %s disagrees with checkout HEAD %s; checkout may still be moving. Rerun.\n' "$label" "$sha" >&2
    exit 75
  fi
fi
printf 'Holder recheck: %s\n' "$after_line"
if [[ $source_known -ne 1 ]]; then
  exit 70
fi
SH
```

The first line comes from `bin/with-heavy-lock.sh status`, the canonical status
reader for the host-wide `flock` protocol. It reads the lock record and lists
waiters in queue order. `holder none` means the record showed no holder at that
instant; `holder claiming` means the record is still being written. Exit 75
means the holder may have changed during the lookup, so rerun.
Exit 70 means the process or source could not be identified; do not convert that
to “no holder.” The final status and process-start check reduce the chance of
attributing a gate that exited while being inspected. They are two snapshots,
not an atomic view of a moving host.

For a gate, the process arguments name the requested SHA. Its checkout can
still show a previous HEAD while the gate starts. The gate log's
`h2puni gate: running on <sha>` line confirms which SHA it actually checked out
under the lock; do not call the requested SHA tested before that marker appears.
The lookup refuses a stable `gate:<8sha>` label whose prefix differs from HEAD.

Refs pointing at HEAD are branch hints: a detached gate can show none, and even
one matching remote ref may be incidental or stale. They do not prove which
branch launched the process. The current coordination contract reserves
`task-*` for Claire; `integration/*`, `batch-10/*`, `ui-review/*`, `feat/*`,
`refactor/*`, `docs/*`, `wip/*` and `plan/*` belong to the other fleet. Apply
that mapping only to a launch branch established by separate lane or launcher
evidence. Without that context, report the process and SHA but leave fleet
attribution unknown. The queue's label names the run, not an individual. The
`puni1` Unix account and `dany-fedorov` GitHub author are shared; neither
identifies a human or an agent.

You may look up a branch's PR with:

```sh
gh pr list --repo Prosperous-Unification/puni-00 --state all \
  --head <branch> --json number,headRefName,headRefOid,url,state
```

Compare `headRefOid` with the holder's
exact `HEAD`: PRs can move after a gate starts, and several refs or PRs can point
to related commits. A branch or PR association alone cannot prove which commit
the running gate is testing.

## Launchers enter through `run_heavy_job`

`bin/h2puni-gate.sh`, `bin/publish-release.sh`, `bun run test:queued <sha>` and solver image
publishing call `run_heavy_job` in `bin/heavy-lock-lib.sh`. On an unenrolled host, the payload takes the legacy lock.
If the pool ledger exists but its configuration is missing, the launcher refuses with exit 70.
On an enrolled host, the lookup covers the observe-mode queue or a held concurrent-mode singleton guard.
See [heavy job launchers](infra/heavy-job-launchers.md) for routing and enrollment.
