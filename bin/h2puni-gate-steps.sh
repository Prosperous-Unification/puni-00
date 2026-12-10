#!/usr/bin/env bash
set -euo pipefail

repo=${1:?repository is required}
revision=${2:?committed revision is required}
script_dir=$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)
# shellcheck source=bin/affected-base.sh
source "$script_dir/affected-base.sh"
cd "$repo"

head=$(git rev-parse --verify --end-of-options "${revision}^{commit}")
base=$(affected_base "$repo" "${3:-${NX_BASE:-origin/main}}" "$head")
if [[ $base == "$head" ]]; then
  printf 'The pinned revision equals the comparison base. Set NX_BASE to an earlier baseline.\n' >&2
  exit 64
fi
scope=(--base="$base" --head="$head" --parallel=1 --nxBail)

# Proof: without the handoff check, the legacy fixture reached Node tool setup and exited 78.
if [[ -n ${DASH_JOB_REMOTE_SCOPE+set} && -z ${DASH_JOB_OVERLAP_LIMITS:-} ]]; then
  printf 'h2puni gate: refresh the launcher for the Remote overlap layout\n' >&2
  exit 64
fi

# Every Node process the gate starts (Nx itself, `bunx eslint`, `bunx vitest` and its forks, all
# `#!/usr/bin/env node`) runs with a 4096 MiB old space (assumption A-NODE-HEAP-1, `dash-host-jobs`
# task 6.26, awaiting Dany). Node sizes its default heap from the cgroup's memory constraint, and
# libuv's constrained memory honours `memory.high`: on h4claw (Node 24.18.1, 15.2 GiB) the heap
# limit is 4288 MB in a plain shell and 2240 MB under `systemd-run --user --scope -p
# MemoryHigh=13G`, with or without `MemoryMax=infinity`; h2puni (15.24 GiB) gives 4288 MB plain
# and 2240 MB under 12G. V8 doubles its default only at 15360 MiB of constrained or physical
# memory and above, so a host below 15 GiB would get 2240 MB even unbounded: the pin is a constant
# so that heap sizing depends on neither host RAM nor the cgroup. MemoryHigh still throttles the
# scope, so a runaway process stays bounded by the cgroup. The `gate` entry was measured by three
# calibrations, which run with no MemoryHigh and so with the plain default; the first ordinary
# gate under its 13 GiB bound (h4claw job f776195f, 2026-11-20, launcher main 1730d911f) lost
# wbs-core, wbs-be-01, tool-fleet and wbs-fe-01 lint to `JavaScript heap out of memory` at
# ~2017 MB. Pinning makes bounded and unbounded runs alike. The trade-off: vitest still fans out
# by nproc and each worker may grow to 4 GiB, exactly as in the calibrations, so the measured
# envelope still describes this payload. `bun test` and Bun-run scripts ignore NODE_OPTIONS (Bun
# has its own heap); a Node child they spawn inherits it. Another heap figure already in
# NODE_OPTIONS would make the gate unlike its calibration, so it is refused rather than overridden.
# Revert by deleting this block. See docs/infra/gate-hosts.md.
# Proof (2026-11-20): with this block deleted, h2puni-gate.test.sh case 48 failed `48: every Nx
# call ran with the pinned heap`; with only the refusal branch deleted, `48: a conflicting heap
# size refuses the gate steps: want exit 78, got 0`.
gate_node_heap='--max-old-space-size=4096'
read -ra node_options <<<"${NODE_OPTIONS:-}"
heap_pinned=no
for option in "${node_options[@]}"; do
  case $option in
    "$gate_node_heap" | --max_old_space_size=4096) heap_pinned=yes ;;
    --max-old-space-size* | --max_old_space_size*)
      printf 'h2puni gate: NODE_OPTIONS already sets %s; the gate pins %s (A-NODE-HEAP-1)\n' \
        "$option" "$gate_node_heap" >&2
      exit 78
      ;;
  esac
done
if [[ $heap_pinned == no ]]; then
  NODE_OPTIONS="${NODE_OPTIONS:+$NODE_OPTIONS }$gate_node_heap"
fi
export NODE_OPTIONS

# The gate tree is a long-lived shared checkout, so its node_modules is whatever an earlier gate
# left behind; on 2026-09-20 that was 2026-09-18's install and the first batch 2 group gate failed
# apps/wbs/be-01/src/production-entrypoint.test.ts on `Could not resolve: "di-bag"`. Frozen,
# because a lockfile that disagrees with the manifests is a gate failure, not something to
# resolve on the host.
# Proof: 2026-09-21. Deleting this line made h2puni-gate.test.sh fail ten cases, among them
# `the gate does not install against the frozen lockfile` and `a refused frozen install refuses
# the gate steps: want exit 1, got 0`. Dropping `--frozen-lockfile` failed only the first of
# those; moving the line below the OpenSpec block failed `the install does not precede OpenSpec
# validation (install line '2', validate line '1')`; appending `|| true` failed the second; and
# guarding it with `command -v bun` failed `a missing installer refuses the gate steps: want
# exit 127, got 0`; and validating before exiting 127 when bun is absent failed only
# `the missing installer allowed OpenSpec validation`.
bun install --frozen-lockfile

openspec_report=$(mktemp)
trap 'rm -f -- "$openspec_report"' EXIT
# Proof: h2puni-gate.test.sh injects failed=1, passed="0", passed=1.5 and failed-then-passing
# documents. The loose jq check admitted the latter three and reached Nx; this exact contract
# refuses every injected fault before Nx while retaining the validator JSON in gate output.
# Proof: h2puni-gate.test.sh case 22 observed the obsolete 1.3.0 invocation instead
# of the required 1.12.0 contract; the real gate also rejected three legacy Twilight changes.
# Proof: on 2026-10-20, 1.14.3 validated a disposable change, then rejected the same
# change with `#### Scenario` changed to `### Scenario`: exit 1, failed=1, passed=0.
# Proof: h2puni-gate.test.sh removes the local executable. The earlier bunx
# invocation reached later work; this path exits 127 before Nx can run.
./node_modules/.bin/openspec validate --all --json | tee "$openspec_report"
jq -s -e '
  length == 1 and
  (.[0] | type == "object") and
  (.[0].summary.totals.failed | type == "number" and floor == . and . == 0) and
  (.[0].summary.totals.passed | type == "number" and floor == . and . > 0)
' "$openspec_report" >/dev/null
rm -f -- "$openspec_report"
trap - EXIT

# Proof: removing this probe made h2puni-gate.test.sh admit missing and exit-74 bubblewrap fixtures into later Nx work.
bwrap --die-with-parent --new-session --unshare-all --uid 1000 --gid 1000 \
  --ro-bind / / --dev /dev --proc /proc /bin/true

bunx nx format:check --base="$base" --head="$head"
# The host uses one Nx task at a time to stay within its memory budget. The
# Remote model suites run in their dedicated CI partitions.
bunx nx affected -t test "${scope[@]}" --exclude=tool-remote-scripts
bunx nx affected -t typecheck build "${scope[@]}"
bunx nx affected -t lint "${scope[@]}" --exclude=twilight-burokrat
bunx nx affected -t lint:source "${scope[@]}"

solver_scope=$(bunx nx show projects --affected --base="$base" --head="$head" --with-target=solver-image-smoke --json)
if ! jq -e 'type == "array" and (length == 0 or . == ["wbs-be-01"])' <<< "$solver_scope" >/dev/null; then
  printf 'Invalid affected solver smoke scope\n' >&2
  exit 64
fi
if jq -e 'length == 0' <<< "$solver_scope" >/dev/null; then exit 0; fi
# The solver smoke's BuildKit cache is pruned after every gate, whatever the smoke's result
# (assumption A-GATE-SMOKE-CACHE-1, `dash-host-jobs` task 6.27, awaiting Dany). The pool admits a
# calibration on h2puni (150 GB disk) only with 23.62 GB free: the pool's pinned diskBudgetUnits
# of 12 units of 1 GiB, all of which a calibration reserves, plus 10 GiB headroom. On 2026-11-20 the cold calibration started at 25.2 GB free and left 16.9 GB, with
# `docker system df` showing Build Cache 3.72 GB, all of it reclaimable, beside ~2 GB of images; on
# 2026-11-21 `docker builder prune -af` reclaimed 3.72 GB and lifted the host from 20 to 23 GiB
# free. Without the prune a three-run calibration series refuses its second run for lack of disk
# unless an operator prunes between runs. The trade-off: no gate starts with a warm BuildKit cache,
# and `-a` also drops cache other `docker build` users of the host daemon left, which on h2puni is
# puni-pr-00's `website-dev-build` (its next build runs cold). The prune cannot be narrowed to the
# smoke: build cache records carry no image labels, and `docker builder prune --filter` matches
# only id, parent, type, description, inuse, shared, private and until. No website build can
# overlap the prune today: puni-pr-00's build-release.sh takes the same canonical heavy lock
# (with-heavy-lock.sh) that the gate holds through run_heavy_job, until the lock retires (Phase 7).
# No `docker image prune` runs: every image the smoke tags is unique to its attempt
# and removed by the smoke itself, which fails if a tag survives, so it leaves no dangling image;
# what stays (registry:2 and other pulled images) is tagged and `image prune -f` would not touch
# it. The alternatives are a larger disk or a Dash post-job hook. The smoke's status is kept: a
# failed prune fails the gate loudly, and a failed smoke still fails it with the smoke's own exit.
# Revert by restoring the smoke as the last line. See docs/infra/gate-hosts.md.
# Proof (2026-11-21), h2puni-gate.test.sh case 49: with the prune deleted it failed `49: the gate
# prunes the BuildKit cache after the smoke (passing smoke): ... prune line ''` and `49: a failed
# prune fails the gate: want exit 1, got 0`; with the prune's status ignored, that second message;
# with the smoke's status dropped, `49: a failed smoke still fails the gate with its own status:
# want exit 3, got 0`; with the prune moved above the smoke, `smoke line '10', prune line '9'`;
# with the smoke unguarded, so `set -e` skips the prune, `(failed smoke): ... prune line ''`.
smoke_status=0
WBS_RUN_SOLVER_ORPHAN_PROC=1 bunx nx run wbs-be-01:solver-image-smoke || smoke_status=$?
prune_status=0
docker builder prune -af || prune_status=$?
if ((prune_status != 0)); then
  printf 'h2puni gate: docker builder prune -af failed (exit %s) after the solver smoke exited %s; its BuildKit cache is still on disk (A-GATE-SMOKE-CACHE-1)\n' \
    "$prune_status" "$smoke_status" >&2
  if ((smoke_status != 0)); then exit "$smoke_status"; fi
  exit 1
fi
exit "$smoke_status"
