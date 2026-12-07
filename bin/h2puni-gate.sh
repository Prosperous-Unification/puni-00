#!/usr/bin/env bash
set -euo pipefail

repo_root=$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)
cd "$repo_root"

# shellcheck source=bin/h2puni-gate-lib.sh
# shellcheck disable=SC1091 # The `source=` directive above names the file; SC1091
# is shellcheck saying it will only FOLLOW it under `-x`, which is a fact about
# the invocation, not about this script. Without this, `shellcheck bin/*.sh` on
# any set that omits the library exits 1 on an info.
source "$repo_root/bin/h2puni-gate-lib.sh"

# Remote gates must not leave Nx daemon children behind when SSH disconnects.
# Exported deliberately, unlike HEAVY_LOCK_WAIT_SECONDS below: this one has to
# reach the Nx processes the gate steps launch, which is the whole point.
export NX_DAEMON=false

# The head to gate. Pass the sha explicitly — `bin/h2puni-gate.sh <sha>` — and
# do NOT check it out yourself first: the point of the argument is that the
# checkout happens inside the heavy lock, where no other lane sharing this tree
# can move the head out from under the steps. Checking out separately and then
# calling the gate re-opens exactly the hole this closes.
#
# Defaulting to `HEAD` keeps the no-argument callers in AGENTS.md and the
# runbooks working, and they lose nothing: the head is resolved here, once, and
# that resolved sha is what gets checked out under the lock.
is_calibration=false
if [[ ${1:-} == --calibrate ]]; then
  # Proof: the extra-argument and empty-target fixture faults independently reached a
  # calibration and returned 0 where the outer launcher must refuse 64.
  if [[ $# -ne 2 || -z ${2:-} ]]; then
    printf 'usage: %s --calibrate <sha>\n' "${0##*/}" >&2
    exit 64
  fi
  is_calibration=true
  shift
fi
target=${1:-HEAD}

# The lane's name in the heavy lock's queue, which `bin/with-heavy-lock.sh
# status` prints beside its pid. A pid alone says a lane is holding the host; it
# does not say WHICH gate, and on a box where several lanes gate all day that is
# the only thing the next lane needs to know.
#
# Resolved here rather than left to `gate_with_pinned_head`, because the label
# has to exist before `with_heavy_lock` runs and the resolution lives inside it.
# It must be the resolved commit: every caller that types `HEAD` would otherwise
# label its lane `gate:HEAD`, naming every lane identically.
#
# Exported, unlike HEAVY_LOCK_WAIT_SECONDS below, and for the opposite reason: a
# nested heavy run started by a gate step is named after the gate rather than
# `unlabeled` — on the legacy lock under the gate's own name, and inside an
# admitted Dash job as `gate:<sha>/<its type>` (`run_nested_heavy_job`). It is a
# name, not a budget, so nothing downstream can act on it.
#
# A target that names no commit is refused below, after the activation checks
# and before the job is queued, exit 64, with the path and the target named.
# Resolved ONCE, and the resolved sha is what gets gated: the payload receives
# the sha, never the caller's `HEAD`, so the label cannot name one commit and the
# gate pin another, which a branch moving between two resolutions would give. An
# unresolvable target keeps its ORIGINAL spelling here, so the refusal names
# what the caller actually typed.
if gate_sha=$(git -C "$repo_root" rev-parse --verify --quiet "${target}^{commit}"); then
  export HEAVY_LOCK_LABEL="gate:${gate_sha:0:8}"
  target=$gate_sha
else
  export HEAVY_LOCK_LABEL="gate:unresolved"
fi

# Queue rather than refuse. `heavy-lock-lib.sh` defaults to refusing with exit 75
# to preserve the contract this script was written against, and documents
# `HEAVY_LOCK_WAIT_SECONDS` as what "several agents sharing one Mac" want — which
# is exactly what these lanes are. The cost of refusing is not a retry: a worker
# has a 75-minute run box, a gate takes 14-18 minutes, and a worker that takes
# exit 75 and gives up burns the whole box having shipped nothing. Waiting 30
# minutes for a 15-minute gate ahead of us still leaves room to gate and land.
# Set it explicitly to override, including to 0 for the old refuse-now behaviour.
#
# NOT exported, deliberately. `with_heavy_lock` is a function in this same shell,
# so a plain shell variable reaches it while staying out of the environment the
# gate steps run under. Exporting it would put 1800 into every process the gate
# launches, and `bin/heavy-lock.test.sh`'s refusal cases forward
# `${HEAVY_LOCK_WAIT_SECONDS:-0}` from their environment — under a gate they
# would inherit 1800 and spin for half an hour instead of asserting an immediate
# refusal. `tools/tool-dagger/src/heavy-lock.test.ts:54` records that exact false
# red happening once already, from a lane launching the gate with the value set
# on its command line.
: "${HEAVY_LOCK_WAIT_SECONDS:=1800}"
# Assignment retains an inherited variable's export attribute. Keep its value for
# the same-shell lock function, but remove that attribute before spawning steps.
# Proof: omitting this line made the actual-entrypoint 0/7200 override tests leak
# child=0/7200 instead of child=unset (tools/tool-dagger/src/heavy-lock.test.ts).
export -n HEAVY_LOCK_WAIT_SECONDS

trusted_launcher_dir=$(mktemp -d)
trusted_launcher="$trusted_launcher_dir/tool-wiki-lint.sh"
trap 'rm -rf -- "$trusted_launcher_dir"' EXIT
activation_root=${TOOL_WIKI_ACTIVATION_ROOT:-}
if [[ -n "$activation_root" ]]; then
  if [[ ! -e "$activation_root/active-v1" ]]; then
    printf 'h2puni gate: configured activation has no external marker\n' >&2
    exit 78
  fi
  launcher_source=$(resolve_tool_wiki_launcher "$activation_root" "$repo_root")
  cp "$launcher_source" "$trusted_launcher"
  chmod 0555 "$trusted_launcher"
  # Proof: h2puni-gate.test.sh cases 19-21 exercise the production resolver's default,
  # missing-runtime refusal, and candidate-containment refusal.
  TOOL_WIKI_TRUSTED_NODE_MODULES=$(resolve_tool_wiki_modules \
    "$activation_root" "$repo_root" "${TOOL_WIKI_TRUSTED_NODE_MODULES:-}")
  export TOOL_WIKI_TRUSTED_NODE_MODULES
  export TOOL_WIKI_REQUIRE_CERTIFIED=1
else
  trusted_launcher=
fi

# The launcher bytes are captured before checkout. Candidate gate steps remain the ordinary
# repository gate, but cannot run until the preserved external-trust verifier has accepted HEAD.
# Proof: gate-entrypoints.test.ts commits exit-0 replacements for both candidate scripts and
# observes the externally selected launcher reject obligation.application before either runs.
#
# The copy reaches the payload through the environment because the payload is a job of type
# `gate`, whose argument profile is the sha alone; this launcher's EXIT trap removes it once,
# whichever mechanism ran the payload (`dash-host-jobs` J13).
export H2PUNI_GATE_TRUSTED_LAUNCHER="$trusted_launcher"

# Refused before the job is queued or admitted, as `gate_with_pinned_head` refuses before its
# lock: a sha that names no commit is a typo in the caller.
# Proof (observed 2026-11-02): removed, `bin/h2puni-gate.sh not-a-commit` reached `run_heavy_job`
# and was refused 70 for the absent canonical lock instead — `47 … want exit 64, got 70`
# (bin/h2puni-gate.test.sh, case 47).
# Proof: removing this refusal sent an empty SHA to Dash in the unresolvable calibration case.
if [[ -z ${gate_sha:-} ]]; then
  printf 'h2puni gate: %s is not a commit in %s\n' "$target" "$repo_root" >&2
  exit 64
fi

# On an enrolled host the payload runs as a Dash job, and the solver smoke, the gate's last step
# (bin/h2puni-gate-steps.sh), refuses the legacy Docker builder there, whose per-step
# intermediate containers are unlabelled (`dash-host-jobs` task 6.21). Refusing here, before the
# job is queued, keeps a host without BuildKit from spending a whole gate to reach that refusal.
# Exit 70, as for the other host prerequisites this launcher and heavy-lock-lib.sh check.
# Proof: with this call removed, launchers.test.ts `refuses an enrolled gate without BuildKit
# before admission` failed for the gate and the calibration (2026-11-19).
require_buildkit_when_enrolled() {
  local enrollment
  enrollment=$(read_host_pool_enrollment)
  [[ $enrollment == enrolled ]] || return 0
  if ! docker buildx version >/dev/null; then
    printf 'h2puni gate: docker buildx version failed on this enrolled host: the solver smoke, the last gate step, would refuse the legacy builder, whose intermediate containers would be unlabelled; install docker-buildx (apply playbooks/gate-host.yml, docs/infra/gate-hosts.md)\n' >&2
    exit 70
  fi
}

# The outer launcher ends here (`dash-host-jobs` J15): `run_heavy_job` takes the heavy lock on
# an unenrolled host and runs the payload in this checkout, or, on an enrolled one, asks Dash to
# admit a `gate` job, which hands the payload its own gate tree as `DASH_JOB_UNIT_GATE_TREE`.
# Job type `gate` in infra/jobs/catalogue.json.
if [[ -n ${H2PUNI_REMOTE_QUALIFICATION+set} ]]; then
  # Proof: removing the nested-job check returned 70 instead of the pre-dispatch refusal 64.
  if [[ $H2PUNI_REMOTE_QUALIFICATION != 1 || $is_calibration == true || -n ${DASH_JOB_ID+set} ]]; then
    printf 'h2puni gate: Remote qualification requires a top-level ordinary gate with H2PUNI_REMOTE_QUALIFICATION=1\n' >&2
    exit 64
  fi
  enrollment=$(read_host_pool_enrollment)
  # Proof: bypassing enrollment ran the legacy gate and returned zero in the launcher fixture.
  if [[ $enrollment != enrolled ]]; then
    printf 'h2puni gate: Remote qualification requires an enrolled host\n' >&2
    exit 70
  fi
fi

if [[ $is_calibration == true ]]; then
  # Proof: dropping this guard let the set-but-empty Dash identity fixture calibrate and exit 0.
  if [[ -n ${DASH_JOB_ID+set} ]]; then
    printf 'h2puni gate: calibration must start outside a Dash job\n' >&2
    exit 70
  fi
  enrollment=$(read_host_pool_enrollment)
  # Proof: omitting this branch made the unenrolled calibration case submit to Dash.
  if [[ $enrollment != enrolled ]]; then
    printf 'h2puni gate: calibration requires an enrolled host\n' >&2
    exit 70
  fi
  require_buildkit_when_enrolled
  # Proof: the verb, payload and SHA faults failed the one-submission argv check independently.
  # Dropping the trusted copy from this call refused at the verifier handoff fixture.
  run_enrolled_heavy_job calibrate gate "$repo_root/bin/h2puni-gate-payload.sh" "$gate_sha"
else
  require_buildkit_when_enrolled
  HEAVY_LOCK_JOB_TYPE=gate run_heavy_job -- "$repo_root/bin/h2puni-gate-payload.sh" "$gate_sha"
fi
