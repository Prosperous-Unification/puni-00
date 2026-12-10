#!/usr/bin/env bash
# Tests for the gate's head pinning.
#
# The bug these exist for was WATCHED, not theorised (TASK-328): every lane
# gates in one shared checkout on h2puni and each checked its own sha into that
# tree BEFORE calling the gate, so the checkout sat outside the mutex the gate
# steps run under. On 2026-09-07 lane b checked 9235c40d into ~/wbs-t267 26
# seconds into another lane's already-running gate; that gate then reported
# green about lane b's head, silently, and nothing failed loudly.
#
# Case 2 is the negative control: with the checkout back outside the lock it
# passes trivially, because moving the head while another run holds the lock is
# exactly what the old shape did.
#
# No heavy work runs here — the gate steps are an argument, so every case runs
# in well under a second against a scratch git repo.
set -uo pipefail

repo_root=$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)
gate_lib="$repo_root/bin/h2puni-gate-lib.sh"

failures=0
fail() {
  printf '  FAIL: %s\n' "$1" >&2
  failures=$((failures + 1))
}
pass() { printf '  ok: %s\n' "$1"; }

expect_status() {
  local want=$1 got=$2 what=$3
  if [[ $got -eq $want ]]; then pass "$what (exit $got)"; else fail "$what: want exit $want, got $got"; fi
}

expect_equal() {
  local want=$1 got=$2 what=$3
  if [[ $want == "$got" ]]; then pass "$what"; else fail "$what: want '$want', got '$got'"; fi
}

# A scratch repo with two commits, so a test can ask for one head while the
# working tree sits on the other.
make_repo() {
  local dir=$1
  git init -q -b main "$dir"
  git -C "$dir" config user.email gate-test@example.invalid
  git -C "$dir" config user.name 'gate test'
  printf 'a\n' >"$dir/f"
  git -C "$dir" add f
  git -C "$dir" commit -qm a
  printf 'b\n' >"$dir/f"
  git -C "$dir" commit -qam b
}

# The library entry point, given the lock path as an argument.
#
# The seam is that argument and nothing else, for the reason `heavy-lock-lib.sh`
# records: a caller able to choose its own lock path through the ENVIRONMENT is
# a caller able to opt out of the lock. Production takes the canonical path from
# `resolve_heavy_lock_path`.
run_gate() {
  local repo=$1 lock=$2 sha=$3
  shift 3
  # shellcheck disable=SC2016 # Single quotes are the point: `$1`/`$@` belong to
  # the inner shell, not to this one.
  local inner='source "$1"; shift; gate_with_pinned_head "$@"'
  HEAVY_LOCK_WAIT_SECONDS="${HEAVY_LOCK_WAIT_SECONDS:-0}" \
    bash -c "$inner" h2puni-gate-test "$gate_lib" "$repo" "$lock" "$sha" -- "$@"
}

run_launcher_resolution() {
  local activation_root=$1 candidate_root=$2
  bash -c 'source "$1"; resolve_tool_wiki_launcher "$2" "$3"' \
    h2puni-launcher-resolution "$gate_lib" "$activation_root" "$candidate_root"
}

run_modules_resolution() {
  local activation_root=$1 candidate_root=$2 modules_input=${3:-}
  bash -c 'source "$1"; resolve_tool_wiki_modules "$2" "$3" "$4"' \
    h2puni-modules-resolution "$gate_lib" "$activation_root" "$candidate_root" "$modules_input"
}

prepare_gate_steps_path() {
  local fixture_root=$1 include_jq=$2 include_tee=${3:-yes} include_bun=${4:-yes}
  mkdir -p "$fixture_root/bin" "$fixture_root/reports" "$fixture_root/node_modules/.bin"
  make_repo "$fixture_root"
  ln -s "$(type -P git)" "$fixture_root/bin/git"
  ln -s "$(type -P dirname)" "$fixture_root/bin/dirname"
  printf '#!/bin/bash\nexit 0\n' >"$fixture_root/bin/bwrap"
  chmod +x "$fixture_root/bin/bwrap"
  ln -s "$(type -P mktemp)" "$fixture_root/bin/mktemp"
  ln -s "$(type -P rm)" "$fixture_root/bin/rm"
  ln -s "$repo_root/bin/validate-openspec.sh" "$fixture_root/bin/validate-openspec.sh"
  if [[ $include_jq == yes ]]; then
    ln -s "$(type -P jq)" "$fixture_root/bin/jq"
  fi
  if [[ $include_tee == yes ]]; then
    ln -s "$(type -P tee)" "$fixture_root/bin/tee"
  fi
  if [[ $include_bun == yes ]]; then
    # shellcheck disable=SC2016 # These variables belong to the generated fake, not this process.
    printf '%s\n' \
      '#!/bin/bash' \
      'printf '\''bun %s\n'\'' "$*" >>"$GATE_CALL_LOG"' \
      'if [[ ${GATE_BUN_MODE:-ok} == fail ]]; then' \
      '  printf '\''error: lockfile had changes, but lockfile is frozen\n'\'' >&2' \
      '  exit 1' \
      'fi' \
      >"$fixture_root/bin/bun"
    chmod +x "$fixture_root/bin/bun"
  fi
  cat >"$fixture_root/node_modules/.bin/openspec" <<'VALIDATOR'
#!/bin/bash
printf './node_modules/.bin/openspec %s\n' "$*" >>"$GATE_CALL_LOG"
report() {
  printf '{"items":[{"type":"change","id":"fixture","valid":%s}],"summary":{"totals":{"items":1,"passed":%s,"failed":%s},"byType":{"change":{"items":1,"passed":%s,"failed":%s},"spec":{"items":0,"passed":0,"failed":0}}}}\n' "$1" "$2" "$3" "$2" "$3"
}
case $GATE_OPEN_SPEC_MODE in
  failed) report false 0 1 ;;
  empty) printf '%s\n' '{"items":[],"summary":{"totals":{"items":0,"passed":0,"failed":0}}}' ;;
  string) report true '"1"' 0 ;;
  fractional) report true 1.5 0 ;;
  multiple) report false 0 1; report true 1 0 ;;
  contradictory) report false 1 0 ;;
  supplied) printf '%s\n' "$(<validation-input.json)" ;;
  missing) exit 127 ;;
  passed) report true 1 0 ;;
  *) exit 64 ;;
esac
VALIDATOR
  chmod +x "$fixture_root/node_modules/.bin/openspec"
  # shellcheck disable=SC2016 # These variables belong to the generated fake, not this process.
  printf '%s\n' \
    '#!/bin/bash' \
    'printf '\''%s\n'\'' "$*" >>"$GATE_CALL_LOG"' \
    'printf '\''%s\n'\'' "${NODE_OPTIONS-unset}" >>"$GATE_NODE_OPTIONS_LOG"' \
    'printf '\''later\n'\'' >"$GATE_LATER_MARKER"' \
    'if [[ $* == "nx show projects "* ]]; then printf '\''%s\n'\'' '\''["wbs-be-01"]'\''; fi' \
    'if [[ $* == "nx run wbs-be-01:solver-image-smoke" ]]; then exit "${GATE_SMOKE_STATUS:-0}"; fi' \
    >"$fixture_root/bin/bunx"
  chmod +x "$fixture_root/bin/bunx"
  # The host daemon's BuildKit prune after the smoke (task 6.27), printing Docker's own total. On a
  # host buildx prints a table of pruned records before `Total:`; the gate parses neither.
  # shellcheck disable=SC2016 # These variables belong to the generated fake, not this process.
  printf '%s\n' \
    '#!/bin/bash' \
    'printf '\''docker %s\n'\'' "$*" >>"$GATE_CALL_LOG"' \
    'if [[ ${GATE_DOCKER_MODE:-ok} == fail ]]; then' \
    '  printf '\''Cannot connect to the Docker daemon\n'\'' >&2' \
    '  exit 1' \
    'fi' \
    'printf '\''Total:\t3.72GB\n'\''' \
    >"$fixture_root/bin/docker"
  chmod +x "$fixture_root/bin/docker"
}

# The fourth argument is the NODE_OPTIONS the steps inherit, empty by default so a caller's own
# environment never reaches the fixture. The fifth is the solver smoke's exit status and the sixth
# the fake Docker's mode (`ok` or `fail`).
run_gate_steps_fixture() {
  local fixture_root=$1 mode=$2 bun_mode=${3:-ok} node_options=${4:-}
  local smoke_status=${5:-0} docker_mode=${6:-ok}
  NX_BASE="${FIXTURE_NX_BASE:-HEAD^}" \
  GATE_CALL_LOG="$fixture_root/calls" \
    GATE_NODE_OPTIONS_LOG="$fixture_root/node-options" \
    NODE_OPTIONS="$node_options" \
    GATE_LATER_MARKER="$fixture_root/later" \
    GATE_OPEN_SPEC_MODE="$mode" \
    GATE_BUN_MODE="$bun_mode" \
    GATE_SMOKE_STATUS="$smoke_status" \
    GATE_DOCKER_MODE="$docker_mode" \
    PATH="$fixture_root/bin" \
    TMPDIR="$fixture_root/reports" \
    /bin/bash "$repo_root/bin/h2puni-gate-steps.sh" "$fixture_root" HEAD \
    >"$fixture_root/stdout" 2>"$fixture_root/stderr"
}

scratch="${TMPDIR:-/tmp}/wbs-h2puni-gate-test.$$"
rm -rf "$scratch"
mkdir -p "$scratch"
trap 'rm -rf "$scratch"' EXIT

lock="$scratch/lock"
repo="$scratch/repo"
make_repo "$repo"
sha_a=$(git -C "$repo" rev-parse HEAD~1)
sha_b=$(git -C "$repo" rev-parse HEAD)

status=0

# 1. The steps run on the sha the caller asked for, not on whatever head the
# shared tree happened to be left on. This is the whole point: the tree is at B,
# the gate was asked for A, and the steps must see A.
# shellcheck disable=SC2016 # Single quotes are the point: `$0` is the path this
# passes to the inner shell, not a variable of this one. Every such payload below
# carries the same directive for the same reason.
run_gate "$repo" "$lock" "$sha_a" bash -c 'git rev-parse HEAD >"$0"' "$scratch/seen-1" || status=$?
expect_status 0 "$status" 'gate on a pinned sha succeeds'
expect_equal "$sha_a" "$(cat "$scratch/seen-1" 2>/dev/null)" 'steps run on the requested sha, not the tree head'
expect_equal "$sha_a" "$(git -C "$repo" rev-parse HEAD)" 'the tree is left on the gated sha'

# 2. NEGATIVE CONTROL, and the case that fails when the checkout moves back
# outside the lock. Someone else holds the lock, so a refused gate must not have
# touched the head at all — under the old shape the caller had already checked
# its sha in before the gate was ever invoked, which is how one lane's gate came
# to report about another lane's head.
git -C "$repo" checkout -q --detach "$sha_b"
mkdir -p "$lock.d"
printf '%s\n' "$$" >"$lock.d/holder" # this test process is alive, so not stale
status=0
HEAVY_LOCK_WAIT_SECONDS=0 run_gate "$repo" "$lock" "$sha_a" true 2>/dev/null || status=$?
expect_status 75 "$status" 'a gate refused for a held lock exits 75'
expect_equal "$sha_b" "$(git -C "$repo" rev-parse HEAD)" 'a refused gate leaves the head where it found it'
rm -rf "$lock.d"

# 3. The interleaving, closed: two gates race for one shared tree and each one's
# steps see its own sha. The second queues rather than refusing, which is what
# `HEAVY_LOCK_WAIT_SECONDS` buys.
(
  # shellcheck disable=SC2016 # Single quotes are the point: see case 1.
  run_gate "$repo" "$lock" "$sha_a" bash -c 'git rev-parse HEAD >"$0"; sleep 3' "$scratch/seen-first"
) &
first=$!
# Wait for the first to actually hold the lock before racing it, rather than
# assuming a sleep is long enough.
for _ in $(seq 1 50); do
  [[ -d $lock.d ]] && break
  sleep 0.1
done
status=0
# shellcheck disable=SC2016 # Single quotes are the point: see case 1.
HEAVY_LOCK_WAIT_SECONDS=30 run_gate "$repo" "$lock" "$sha_b" bash -c 'git rev-parse HEAD >"$0"' "$scratch/seen-second" || status=$?
wait "$first"
expect_status 0 "$status" 'the second gate queues behind the first and runs'
expect_equal "$sha_a" "$(cat "$scratch/seen-first" 2>/dev/null)" 'the first gate ran on its own sha'
expect_equal "$sha_b" "$(cat "$scratch/seen-second" 2>/dev/null)" 'the second gate ran on its own sha, not the first one'

# 4. A sha that is not a commit in this repo is refused before the lock is taken,
# so a typo cannot park the host-wide mutex for the length of a gate.
status=0
run_gate "$repo" "$lock" 0000000000000000000000000000000000000000 true 2>/dev/null || status=$?
expect_status 64 "$status" 'an unknown sha is refused'
if [[ -d $lock.d ]]; then fail 'an unknown sha took the lock'; else pass 'an unknown sha never took the lock'; fi

# 5. Contract check: the shipped gate queues by default. A gate that refuses
# immediately burns the caller's whole run box (see the comment at that line).
if grep -q 'HEAVY_LOCK_WAIT_SECONDS:=[1-9]' "$repo_root/bin/h2puni-gate.sh"; then
  pass 'bin/h2puni-gate.sh defaults to queueing, not refusing'
else
  fail 'bin/h2puni-gate.sh does not set a non-zero HEAVY_LOCK_WAIT_SECONDS default'
fi

# 6. A pinned head is not a pinned tree. `checkout --detach` leaves
# non-conflicting tracked edits and every untracked file in place, and Nx reads
# the tree — so the gate must refuse rather than report a verdict about bytes the
# commit does not contain. Both shapes are checked, because they survive a
# checkout for different reasons.
git -C "$repo" checkout -q --detach "$sha_b"
printf 'local edit\n' >>"$repo/f"
status=0
# shellcheck disable=SC2016 # Single quotes are the point: see case 1.
run_gate "$repo" "$lock" "$sha_b" bash -c 'echo ran >"$0"' "$scratch/ran-dirty" 2>/dev/null || status=$?
expect_status 65 "$status" 'a tracked edit surviving the checkout is refused'
if [[ -e $scratch/ran-dirty ]]; then fail 'the steps ran over a modified tracked file'; else pass 'the steps never ran over a modified tracked file'; fi
git -C "$repo" checkout -q -- f

# 400 untracked files, so the refusal has to truncate. The status must still be
# the documented 65 and the listing must be bounded: an earlier cut of this code
# truncated with `printf … | head -10`, where a large enough listing makes the
# builtin `printf` take SIGPIPE and `set -euo pipefail` report 141 instead — the
# refusal replaced by a signal on the dirtiest trees. There is no pipe there now.
#
# This case is a real guard here, not merely a contract pin: restoring
# `printf "  %s\n" $dirty | head -10` in h2puni-gate-lib.sh was watched on this
# workstation failing three of its own assertions —
#   FAIL: an untracked file the commit does not contain is refused: want exit 65, got 141
#   FAIL: a 400-file refusal lists ten paths and says how many more: want '11', got '10'
#   FAIL: the refusal did not report the remaining count
# — at these 400 files with 200-character names, well under the 4,000,151-byte
# listing the round-3 peer needed. Observed 2026-09-10; the earlier note saying
# an 88 KB listing did not reproduce it is about a different pipe buffer, not
# about this case being unable to fail.
long_name=$(printf 'u%.0s' $(seq 1 200))
for i in $(seq 1 400); do printf 'stray\n' >"$repo/untracked-$i-$long_name.ts"; done
status=0
# shellcheck disable=SC2016 # Single quotes are the point: see case 1.
run_gate "$repo" "$lock" "$sha_b" bash -c 'echo ran >"$0"' "$scratch/ran-untracked" 2>"$scratch/refusal-stderr" || status=$?
expect_status 65 "$status" 'an untracked file the commit does not contain is refused'
if [[ -e $scratch/ran-untracked ]]; then fail 'the steps ran over an untracked file'; else pass 'the steps never ran over an untracked file'; fi
listed=$(grep -c '^  ' "$scratch/refusal-stderr" || true)
# Ten paths plus the "… and N more" line: bounded, and it says what it hid.
expect_equal 11 "$listed" 'a 400-file refusal lists ten paths and says how many more'
if grep -q '… and 390 more' "$scratch/refusal-stderr"; then pass 'the refusal counts the paths it did not print'; else fail 'the refusal did not report the remaining count'; fi
rm -f "$repo"/untracked-*.ts

# 7. Contract check: that default reaches the lock as a shell variable and stops
# there. Exported, it would enter every gate step's environment, and
# `bin/heavy-lock.test.sh`'s refusal cases forward `${HEAVY_LOCK_WAIT_SECONDS:-0}`
# from theirs — under a gate they would inherit 1800 and spin for half an hour
# instead of asserting an immediate refusal. That false red has been watched once
# already, from the command-line recipe (`tools/tool-dagger/src/heavy-lock.test.ts:54`).
if grep -q '^[[:space:]]*export[[:space:]]\+HEAVY_LOCK_WAIT_SECONDS' "$repo_root/bin/h2puni-gate.sh"; then
  fail 'bin/h2puni-gate.sh exports its wait default into the gate steps'
else
  pass 'the wait default stops at the lock and never enters the steps environment'
fi

# 8. A rejected candidate cannot become the checkout the next invocation trusts.
git -C "$repo" checkout -q main
status=0
run_gate "$repo" "$lock" "$sha_a" false 2>"$scratch/rejected-stderr" || status=$?
expect_status 1 "$status" 'a rejected candidate preserves its command status'
expect_equal main "$(git -C "$repo" symbolic-ref --short HEAD)" 'a rejected gate restores the pre-gate branch'
expect_equal "$sha_b" "$(git -C "$repo" rev-parse HEAD)" 'a rejected gate restores the pre-gate commit'
status=0
# shellcheck disable=SC2016 # Single quotes are the point: see case 1.
run_gate "$repo" "$lock" "$sha_a" bash -c 'test "$(git rev-parse HEAD)" = "$1"' gate-second "$sha_a" || status=$?
expect_status 0 "$status" 'a second gate starts from restored trusted checkout state'

git -C "$repo" checkout -q --detach "$sha_b"
status=0
run_gate "$repo" "$lock" "$sha_a" false 2>/dev/null || status=$?
expect_status 1 "$status" 'a rejected candidate from detached state preserves its status'
if git -C "$repo" symbolic-ref -q HEAD >/dev/null; then
  fail 'a rejected gate changed the original detached checkout into a branch'
else
  pass 'a rejected gate preserves detached checkout shape'
fi
expect_equal "$sha_b" "$(git -C "$repo" rev-parse HEAD)" 'a rejected gate restores detached commit'

# 9. A branch may move independently while the gate runs. Recovery must not overwrite that
# newer ref or silently restore different bytes: it leaves the exact saved commit detached and
# reports that the original symbolic state could not be reconstructed.
git -C "$repo" checkout -q main
status=0
# shellcheck disable=SC2016 # Single quotes are the point: see case 1.
run_gate "$repo" "$lock" "$sha_a" bash -c 'git update-ref refs/heads/main "$1"; exit 1' \
  gate-move "$sha_a" 2>"$scratch/ref-move-failure" || status=$?
expect_status 74 "$status" 'a concurrently moved original branch is a loud restore failure'
expect_equal "$sha_a" "$(git -C "$repo" rev-parse refs/heads/main)" 'restore does not overwrite the concurrently moved branch'
expect_equal "$sha_b" "$(git -C "$repo" rev-parse HEAD)" 'restore preserves the exact saved commit after a branch move'
if git -C "$repo" symbolic-ref -q HEAD >/dev/null; then
  fail 'a moved branch left the checkout attached to different bytes'
else
  pass 'a moved branch leaves the saved commit recoverable in detached state'
fi
if grep -q 'original branch moved during gate' "$scratch/ref-move-failure"; then
  pass 'concurrent ref movement names the failed symbolic restore'
else
  fail 'concurrent ref movement did not name the failed symbolic restore'
fi

# 10. Restore is required state recovery, so losing its ref must replace the candidate failure.
git -C "$repo" update-ref refs/heads/main "$sha_b"
git -C "$repo" checkout -q main
status=0
run_gate "$repo" "$lock" "$sha_a" bash -c 'git branch -D main >/dev/null; exit 1' \
  2>"$scratch/restore-failure" || status=$?
expect_status 74 "$status" 'a failed checkout restore is loud'
if grep -q 'failed to restore pre-gate checkout' "$scratch/restore-failure"; then
  pass 'restore failure names the lost safety recovery'
else
  fail 'restore failure did not name the lost safety recovery'
fi

# 11. Activation-package descriptors are relative to their activation root. The transport root
# holds a preserved bootstrap launcher beside its descriptor, so resolution must not depend on the
# candidate checkout or the caller's current directory.
activation_root="$scratch/activation"
candidate_root="$scratch/candidate"
mkdir -p "$activation_root" "$candidate_root"
printf 'tool-wiki-active-v1\n' >"$activation_root/active-v1"
printf 'bootstrap-launcher.sh\n' >"$activation_root/launcher-path"
printf '#!/usr/bin/env bash\nexit 0\n' >"$activation_root/bootstrap-launcher.sh"
chmod 0555 "$activation_root/bootstrap-launcher.sh"
status=0
resolved=$(cd "$candidate_root" && run_launcher_resolution "$activation_root" "$candidate_root") || status=$?
expect_status 0 "$status" 'a relative launcher descriptor resolves from its activation root'
expect_equal "$(realpath "$activation_root/bootstrap-launcher.sh")" "$resolved" 'launcher resolution is independent of caller cwd'

# 12. Prefixing relative descriptors must retain the existing external-trust boundary: a symlink
# back into the candidate is refused before any candidate launcher can run.
printf '#!/usr/bin/env bash\nexit 0\n' >"$candidate_root/candidate-launcher.sh"
ln -s "$candidate_root/candidate-launcher.sh" "$activation_root/candidate-link.sh"
printf 'candidate-link.sh\n' >"$activation_root/launcher-path"
status=0
run_launcher_resolution "$activation_root" "$candidate_root" >/dev/null 2>"$scratch/launcher-refusal" || status=$?
expect_status 78 "$status" 'a relative launcher symlink into the candidate is refused'
if grep -q 'launcher must be outside the candidate checkout' "$scratch/launcher-refusal"; then
  pass 'candidate-contained launcher refusal names the trust boundary'
else
  fail 'candidate-contained launcher refusal did not name the trust boundary'
fi

# 13. A marker is an exact activation decision, not an existence flag. A malformed marker must
# fail before any descriptor or launcher is considered.
printf 'not-active\n' >"$activation_root/active-v1"
status=0
run_launcher_resolution "$activation_root" "$candidate_root" >/dev/null 2>"$scratch/marker-refusal" || status=$?
expect_status 78 "$status" 'a malformed activation marker is refused'
if grep -q 'marker is missing, unreadable, or malformed' "$scratch/marker-refusal"; then
  pass 'malformed marker refusal names the invalid activation decision'
else
  fail 'malformed marker refusal did not name the invalid activation decision'
fi

# 14. An unreadable descriptor cannot silently select a default launcher.
printf 'tool-wiki-active-v1\n' >"$activation_root/active-v1"
chmod 000 "$activation_root/launcher-path"
status=0
run_launcher_resolution "$activation_root" "$candidate_root" >/dev/null 2>"$scratch/descriptor-refusal" || status=$?
expect_status 78 "$status" 'an unreadable launcher descriptor is refused'
if grep -q 'no readable launcher descriptor' "$scratch/descriptor-refusal"; then
  pass 'unreadable descriptor refusal names the missing authority'
else
  fail 'unreadable descriptor refusal did not name the missing authority'
fi
chmod 0644 "$activation_root/launcher-path"

# 15. A descriptor naming a directory is not an executable authority artifact.
printf '.\n' >"$activation_root/launcher-path"
status=0
run_launcher_resolution "$activation_root" "$candidate_root" >/dev/null 2>"$scratch/file-refusal" || status=$?
expect_status 78 "$status" 'a launcher descriptor naming a directory is refused'
if grep -q 'launcher is not a readable regular file' "$scratch/file-refusal"; then
  pass 'non-file launcher refusal names the invalid artifact shape'
else
  fail 'non-file launcher refusal did not name the invalid artifact shape'
fi

# 16. Trust roots are external state. Even an outward-pointing launcher cannot make a root inside
# the candidate checkout authoritative.
candidate_activation="$candidate_root/activation"
mkdir -p "$candidate_activation"
printf 'tool-wiki-active-v1\n' >"$candidate_activation/active-v1"
printf '%s\n' "$activation_root/bootstrap-launcher.sh" >"$candidate_activation/launcher-path"
status=0
run_launcher_resolution "$candidate_activation" "$candidate_root" >/dev/null 2>"$scratch/root-refusal" || status=$?
expect_status 78 "$status" 'an activation root inside the candidate is refused'
if grep -q 'activation root must be outside the candidate checkout' "$scratch/root-refusal"; then
  pass 'candidate-contained activation root refusal names the trust boundary'
else
  fail 'candidate-contained activation root refusal did not name the trust boundary'
fi

# 17. The production host entrypoint must propagate resolver refusal before it takes the heavy
# lock. A candidate-contained launcher is selected through a real external descriptor.
host_activation="$scratch/host-activation"
mkdir -p "$host_activation"
printf 'tool-wiki-active-v1\n' >"$host_activation/active-v1"
ln -s "$repo_root/bin/h2puni-gate.sh" "$host_activation/candidate-link.sh"
printf 'candidate-link.sh\n' >"$host_activation/launcher-path"
status=0
TOOL_WIKI_ACTIVATION_ROOT="$host_activation" \
  bash "$repo_root/bin/h2puni-gate.sh" HEAD >"$scratch/host-entrypoint-stdout" \
  2>"$scratch/host-entrypoint-stderr" || status=$?
expect_status 78 "$status" 'the host entrypoint propagates a candidate-launcher refusal'
if grep -q 'launcher must be outside the candidate checkout' "$scratch/host-entrypoint-stderr"; then
  pass 'the host entrypoint names the external launcher boundary'
else
  fail 'the host entrypoint did not name the external launcher boundary'
fi
if grep -q 'h2puni gate: running on' "$scratch/host-entrypoint-stderr"; then
  fail 'the host entrypoint took the heavy gate after resolver refusal'
else
  pass 'the host entrypoint refuses before taking the heavy gate'
fi

# 18. Once an activation root is configured, losing its marker is a provisioning failure rather
# than permission to silently fall back to an uncertified candidate-only gate.
missing_marker_activation="$scratch/missing-marker-activation"
mkdir -p "$missing_marker_activation"
status=0
TOOL_WIKI_ACTIVATION_ROOT="$missing_marker_activation" \
  bash "$repo_root/bin/h2puni-gate.sh" HEAD >"$scratch/missing-marker-stdout" \
  2>"$scratch/missing-marker-stderr" || status=$?
expect_status 78 "$status" 'a configured host activation with no marker is refused'
if grep -q 'configured activation has no external marker' "$scratch/missing-marker-stderr"; then
  pass 'the missing host marker names the lost provisioning state'
else
  fail 'the missing host marker was treated as an inactive rollout'
fi
if grep -q 'h2puni gate: running on' "$scratch/missing-marker-stderr"; then
  fail 'the host entrypoint took the heavy gate after losing its activation marker'
else
  pass 'the missing host marker is refused before taking the heavy gate'
fi

# 19. A relocated archive carries its external TypeScript runtime below the activation root, so
# the active host gate has a usable default without trusting the candidate checkout's install.
runtime_root="$scratch/runtime-activation"
mkdir -p "$runtime_root/trusted-node-modules/typescript"
printf '{}\n' >"$runtime_root/trusted-node-modules/typescript/package.json"
status=0
resolved=$(run_modules_resolution "$runtime_root" "$candidate_root") || status=$?
expect_status 0 "$status" 'the host runtime defaults below the external activation root'
expect_equal "$(realpath "$runtime_root/trusted-node-modules")" "$resolved" 'the default runtime is relocatable and external'

# 20. An archive that loses its runtime is incomplete activation state, not permission to fall
# back to the candidate's node_modules.
missing_runtime_root="$scratch/missing-runtime-activation"
mkdir -p "$missing_runtime_root"
status=0
run_modules_resolution "$missing_runtime_root" "$candidate_root" >/dev/null \
  2>"$scratch/missing-runtime-stderr" || status=$?
expect_status 78 "$status" 'a missing external TypeScript runtime is refused'
if grep -q 'trusted TypeScript runtime modules are not provisioned' "$scratch/missing-runtime-stderr"; then
  pass 'the missing runtime refusal names the lost provisioning state'
else
  fail 'the missing runtime refusal did not name the lost provisioning state'
fi

# 21. An explicit override remains external authority; configuration cannot select modules from
# the candidate checkout and thereby make reviewed relationship extraction execute candidate bytes.
mkdir -p "$candidate_root/node_modules/typescript"
printf '{}\n' >"$candidate_root/node_modules/typescript/package.json"
status=0
run_modules_resolution "$runtime_root" "$candidate_root" "$candidate_root/node_modules" \
  >/dev/null 2>"$scratch/candidate-runtime-stderr" || status=$?
expect_status 78 "$status" 'candidate-owned TypeScript runtime modules are refused'
if grep -q 'runtime modules must be outside the candidate checkout' "$scratch/candidate-runtime-stderr"; then
  pass 'the candidate runtime refusal names the trust boundary'
else
  fail 'the candidate runtime refusal did not name the trust boundary'
fi

# 22. OpenSpec reports its contract in JSON even when the process exits zero. A failed spec must
# stop the real production steps before Nx work begins.
failed_spec_fixture="$scratch/failed-spec"
prepare_gate_steps_path "$failed_spec_fixture" yes
status=0
run_gate_steps_fixture "$failed_spec_fixture" failed || status=$?
expect_status 1 "$status" 'an exit-zero OpenSpec report with a failed spec refuses the gate steps'
expect_equal './node_modules/.bin/openspec validate --all --json' \
  "$(sed -n 2p "$failed_spec_fixture/calls" 2>/dev/null)" 'the gate invokes the pinned validator contract'
if [[ -e $failed_spec_fixture/later ]]; then
  fail 'the failed OpenSpec report allowed later Nx work'
else
  pass 'the failed OpenSpec report stops before later Nx work'
fi
if compgen -G "$failed_spec_fixture/reports/*" >/dev/null; then
  fail 'the failed OpenSpec report left its temporary file behind'
else
  pass 'the failed OpenSpec report cleans its temporary file'
fi

contradictory_fixture="$scratch/contradictory-spec"
prepare_gate_steps_path "$contradictory_fixture" yes
status=0
run_gate_steps_fixture "$contradictory_fixture" contradictory || status=$?
expect_status 1 "$status" 'a passing summary cannot override a failed OpenSpec item'
if [[ -e $contradictory_fixture/later ]]; then
  fail 'the failed OpenSpec item reached later Nx work'
else
  pass 'the failed OpenSpec item stops before later Nx work'
fi

# 23. Zero failures is insufficient when no spec was validated.
empty_spec_fixture="$scratch/empty-spec"
prepare_gate_steps_path "$empty_spec_fixture" yes
status=0
run_gate_steps_fixture "$empty_spec_fixture" empty || status=$?
expect_status 1 "$status" 'an OpenSpec report with no passing specs refuses the gate steps'
if [[ -e $empty_spec_fixture/later ]]; then
  fail 'the empty OpenSpec report allowed later Nx work'
else
  pass 'the empty OpenSpec report stops before later Nx work'
fi

# 24. A missing validator is a required-tool failure, not permission to continue.
missing_validator_fixture="$scratch/missing-validator"
prepare_gate_steps_path "$missing_validator_fixture" yes
rm "$missing_validator_fixture/node_modules/.bin/openspec"
status=0
run_gate_steps_fixture "$missing_validator_fixture" missing || status=$?
expect_status 127 "$status" 'a missing OpenSpec validator refuses the gate steps'
if [[ -e $missing_validator_fixture/later ]]; then
  fail 'the missing validator allowed later Nx work'
else
  pass 'the missing validator stops before later Nx work'
fi

# 25. JSON is accepted only through jq; losing that parser must fail closed.
missing_jq_fixture="$scratch/missing-jq"
prepare_gate_steps_path "$missing_jq_fixture" no
status=0
run_gate_steps_fixture "$missing_jq_fixture" passed || status=$?
expect_status 127 "$status" 'a missing jq refuses the gate steps'
if [[ -e $missing_jq_fixture/later ]]; then
  fail 'the missing jq allowed later Nx work'
else
  pass 'the missing jq stops before later Nx work'
fi

# 26. JSON type ordering must not let a string total satisfy numeric acceptance.
string_spec_fixture="$scratch/string-spec"
prepare_gate_steps_path "$string_spec_fixture" yes
status=0
run_gate_steps_fixture "$string_spec_fixture" string || status=$?
expect_status 1 "$status" 'a string OpenSpec pass total refuses the gate steps'
if [[ -e $string_spec_fixture/later ]]; then
  fail 'the string OpenSpec pass total allowed later Nx work'
else
  pass 'the string OpenSpec pass total stops before later Nx work'
fi

# 27. Totals are counts, so even numeric fractions are malformed.
fractional_spec_fixture="$scratch/fractional-spec"
prepare_gate_steps_path "$fractional_spec_fixture" yes
status=0
run_gate_steps_fixture "$fractional_spec_fixture" fractional || status=$?
expect_status 1 "$status" 'a fractional OpenSpec pass total refuses the gate steps'
if [[ -e $fractional_spec_fixture/later ]]; then
  fail 'the fractional OpenSpec pass total allowed later Nx work'
else
  pass 'the fractional OpenSpec pass total stops before later Nx work'
fi

# 28. A later passing JSON document cannot overwrite an earlier failed report's jq exit status.
multiple_spec_fixture="$scratch/multiple-spec"
prepare_gate_steps_path "$multiple_spec_fixture" yes
status=0
run_gate_steps_fixture "$multiple_spec_fixture" multiple || status=$?
expect_status 1 "$status" 'two sequential OpenSpec reports refuse the gate steps'
if [[ -e $multiple_spec_fixture/later ]]; then
  fail 'two sequential OpenSpec reports allowed later Nx work'
else
  pass 'two sequential OpenSpec reports stop before later Nx work'
fi

# 29. Losing the command-output retention tool must fail before validation can be hidden.
missing_tee_fixture="$scratch/missing-tee"
prepare_gate_steps_path "$missing_tee_fixture" yes no
status=0
run_gate_steps_fixture "$missing_tee_fixture" passed || status=$?
expect_status 127 "$status" 'a missing tee refuses the gate steps'
if [[ -e $missing_tee_fixture/later ]]; then
  fail 'the missing tee allowed later Nx work'
else
  pass 'the missing tee stops before later Nx work'
fi

# 30. A non-empty, failure-free report admits the remaining production steps and remains visible.
passed_spec_fixture="$scratch/passed-spec"
prepare_gate_steps_path "$passed_spec_fixture" yes
status=0
run_gate_steps_fixture "$passed_spec_fixture" passed || status=$?
expect_status 0 "$status" 'a passing OpenSpec report admits the remaining gate steps'
expect_equal '{"items":[{"type":"change","id":"fixture","valid":true}],"summary":{"totals":{"items":1,"passed":1,"failed":0},"byType":{"change":{"items":1,"passed":1,"failed":0},"spec":{"items":0,"passed":0,"failed":0}}}}' \
  "$(sed '/^Total:/d' "$passed_spec_fixture/stdout")" 'the passing OpenSpec JSON remains in gate output'
if [[ -e $passed_spec_fixture/later ]]; then
  pass 'the passing OpenSpec report reaches later Nx work'
else
  fail 'the passing OpenSpec report did not reach later Nx work'
fi
if compgen -G "$passed_spec_fixture/reports/*" >/dev/null; then
  fail 'the passing OpenSpec report left its temporary file behind'
else
  pass 'the passing OpenSpec report cleans its temporary file'
fi

fixture_base=$(git -C "$passed_spec_fixture" rev-parse HEAD^)
fixture_head=$(git -C "$passed_spec_fixture" rev-parse HEAD)
if grep -Eq "^nx affected .*--base=$fixture_base --head=$fixture_head .*" "$passed_spec_fixture/calls" &&
  ! grep -Eq '^nx .*\b(run-many|--all|--skip-nx-cache)\b' "$passed_spec_fixture/calls"; then
  pass 'gate uses cached affected commands against the exact revisions'
else
  fail 'gate runs validation beyond its affected scope or disables the cache'
fi

missing_history_fixture="$scratch/missing-history"
prepare_gate_steps_path "$missing_history_fixture" yes
status=0
FIXTURE_NX_BASE=missing-base run_gate_steps_fixture "$missing_history_fixture" passed || status=$?
expect_status 64 "$status" 'a missing comparison commit refuses the gate'
if [[ -e $missing_history_fixture/calls ]]; then
  fail 'the gate installed dependencies or reached Nx without the comparison commit'
else
  pass 'the gate checks Git history before dependency installation'
fi

# An updated launcher fails closed even when asked to run a pre-policy revision.
status=0
bash -c 'source "$1"; resolve_affected_gate_base "$2" "$2" "$3"' \
  h2puni-baseline "$gate_lib" "$repo" "$sha_a" >"$scratch/legacy-gate-out"   2>"$scratch/legacy-gate-err" || status=$?
expect_status 64 "$status" 'the current launcher refuses legacy full-gate revisions'

for fault in missing unusable; do
  native_fixture="$scratch/native-$fault"
  prepare_gate_steps_path "$native_fixture" yes
  if [[ $fault == missing ]]; then
    rm "$native_fixture/bin/bwrap"
    expected_native_status=127
  else
    printf '#!/bin/bash\nexit 74\n' >"$native_fixture/bin/bwrap"
    expected_native_status=74
  fi
  status=0
  run_gate_steps_fixture "$native_fixture" passed || status=$?
  expect_status "$expected_native_status" "$status" "a $fault bubblewrap refuses the gate steps"
  if [[ -e $native_fixture/later ]]; then
    fail "the $fault bubblewrap allowed later Nx work"
  else
    pass "the $fault bubblewrap stops before later Nx work"
  fi
done

# One change and one spec may have the same name. A repeated (type, id) within one report is ambiguous.
report_fixture="$scratch/report-identities"
prepare_gate_steps_path "$report_fixture" yes
jq '.items += [.items[0] + {type: "spec"}] |
    .summary.byType.spec = .summary.byType.change |
    .summary.totals = {items:2,passed:2,failed:0}' "$passed_spec_fixture/stdout" >"$scratch/valid-pair.json"
cp "$scratch/valid-pair.json" "$report_fixture/validation-input.json"
status=0
run_gate_steps_fixture "$report_fixture" supplied || status=$?
expect_status 0 "$status" 'a spec and change with the same ID both count'

for fault in duplicate missing-id wrong-subtotal; do
  case $fault in
    duplicate) edit='.items[1] = .items[0] | .summary.byType.change = .summary.totals | .summary.byType.spec = {items:0,passed:0,failed:0}' ;;
    missing-id) edit='del(.items[0].id)' ;;
    wrong-subtotal) edit='.summary.byType.change = .summary.totals | .summary.byType.spec = {items:0,passed:0,failed:0}' ;;
  esac
  jq "$edit" "$scratch/valid-pair.json" >"$report_fixture/validation-input.json"
  rm -f "$report_fixture/later"
  status=0
  run_gate_steps_fixture "$report_fixture" supplied || status=$?
  expect_status 1 "$status" "OpenSpec rejects $fault"
  if [[ -e $report_fixture/later ]]; then
    fail "OpenSpec $fault reached Nx"
  fi
done

# 31. The gate reports what it QUEUED FOR, before it reports what it runs on.
#
# A lane waiting behind another lane's gate is indistinguishable from a wedged
# one from the outside, which is how a 50-minute starvation went unnoticed long
# enough to reach an audit. Only the library knows how long it queued and how
# many tickets were ahead, so the line is printed there and the gate's own
# `running on` line — printed inside the locked payload — necessarily follows it.
# Order is the assertion, not mere presence: a wait reported after the verdict is
# a wait nobody reads.
wait_lock="$scratch/lock-queue-wait"
wait_stderr="$scratch/queue-wait-stderr"
# The dummy holder takes the lock through the library rather than by hand: a
# hand-made lock directory holding a dead pid is RECLAIMED as stale, and this
# case needs the gate to actually wait.
bash -c 'source "$1"; shift; with_heavy_lock "$@"' \
  h2puni-gate-dummy-holder "$repo_root/bin/heavy-lock-lib.sh" "$wait_lock" -- sleep 3 &
dummy_holder=$!
# The hold is OBSERVED. `claim_heavy_lock` writes its pid after `mkdir`, so
# waiting on the directory alone would let the gate race past an unclaimed lock
# and the case would assert a wait that never happened.
for _ in $(seq 1 50); do
  [[ -s $wait_lock.d/holder ]] && break
  sleep 0.1
done
git -C "$repo" checkout -q --detach "$sha_b"
status=0
HEAVY_LOCK_WAIT_SECONDS=30 run_gate "$repo" "$wait_lock" "$sha_a" true 2>"$wait_stderr" || status=$?
wait "$dummy_holder"
expect_status 0 "$status" 'a gate queued behind a holder runs once the holder releases'
waited_line=$(grep -n '^heavy lock: waited [0-9][0-9]*s behind [0-9][0-9]* tickets$' "$wait_stderr" | head -1 | cut -d: -f1)
running_line=$(grep -n '^h2puni gate: running on ' "$wait_stderr" | head -1 | cut -d: -f1)
if [[ -n $waited_line && -n $running_line && $waited_line -lt $running_line ]]; then
  pass 'the queue wait is reported before the head being gated'
else
  fail "the queue wait is not reported before the head being gated (wait line '$waited_line', running line '$running_line')"
fi
# Whole seconds, and at least one of them: the holder above held for three, so a
# `0s` here would mean the gate never queued and the case asserted nothing.
waited_seconds=$(sed -n 's/^heavy lock: waited \([0-9][0-9]*\)s behind [0-9][0-9]* tickets$/\1/p' "$wait_stderr" | head -1)
if [[ $waited_seconds =~ ^[0-9]+$ ]] && [[ $waited_seconds -ge 1 ]]; then
  pass "the wait is reported in whole seconds (${waited_seconds}s behind a 3s holder)"
else
  fail "the wait is not reported as a whole number of seconds: '$waited_seconds'"
fi

# 32. Contract check, in the shape cases 5 and 7 use: the shipped gate names its
# lane after the commit it gates, so `bin/with-heavy-lock.sh status` says which
# sha is holding the host up rather than a bare pid. Read off the script because
# the production gate cannot be run here — it takes the canonical host lock and
# runs the real steps. The label must come from the RESOLVED commit: a caller
# that typed `HEAD` would otherwise label its lane `gate:HEAD`, which names every
# lane identically and is exactly what the label exists to distinguish.
# shellcheck disable=SC2016 # Single quotes are the point: this is the literal
# text being searched for in another file, not an expansion.
if grep -q 'export HEAVY_LOCK_LABEL="gate:\${gate_sha:0:8}"' "$repo_root/bin/h2puni-gate.sh"; then
  pass 'bin/h2puni-gate.sh labels its heavy-lock lane with the gated sha'
else
  fail 'bin/h2puni-gate.sh does not label its heavy-lock lane with the gated sha'
fi
# shellcheck disable=SC2016 # Single quotes are the point: see above.
if grep -q 'gate_sha=\$(git -C "\$repo_root" rev-parse --verify --quiet' "$repo_root/bin/h2puni-gate.sh"; then
  pass 'the lane label is built from the resolved commit, not the caller argument'
else
  fail 'the lane label is not built from a resolved commit'
fi

# 33. A gate refused while it was queued still cleans up after itself.
#
# `bin/h2puni-gate.sh` copies the trusted wiki launcher into an mktemp directory
# and installs `trap 'rm -rf -- "$trusted_launcher_dir"' EXIT` before it calls the
# gate. `with_heavy_lock` installs its own EXIT trap, and a plain `trap … EXIT`
# REPLACES that one. Before the queue existed the damage was bounded — the lock's
# trap went in only after the lock was claimed, so a refused gate still ran its
# own cleanup — but a queueing run traps before it waits, so every gate that
# exits 75 at its 30-minute budget would leave a directory behind on a host
# several lanes share.
#
# The fixture below is `bin/h2puni-gate.sh`'s shape, not a paraphrase: the same
# trap string, installed before the same call.
launcher_dir="$scratch/trusted-launcher"
mkdir -p "$launcher_dir"
# shellcheck disable=SC2016 # Single quotes are the point: every line below is
# source for the generated fixture, whose `$1`-`$5` are its own arguments.
printf '%s\n' \
  '#!/bin/bash' \
  'set -euo pipefail' \
  'source "$1"' \
  'trusted_launcher_dir=$2' \
  'trap '\''rm -rf -- "$trusted_launcher_dir"'\'' EXIT' \
  'gate_with_pinned_head "$3" "$4" "$5" -- true' \
  >"$scratch/queued-gate.sh"
mkdir -p "$lock.d"
printf '%s\n' "$$" >"$lock.d/holder" # this test process is alive, so not stale
printf 'test-holder\n' >"$lock.d/label"
status=0
HEAVY_LOCK_WAIT_SECONDS=0 bash "$scratch/queued-gate.sh" \
  "$gate_lib" "$launcher_dir" "$repo" "$lock" "$sha_a" 2>/dev/null || status=$?
expect_status 75 "$status" 'a gate refused for a held lock exits 75 while queued'
if [[ -d $launcher_dir ]]; then
  fail 'a gate refused while queued leaked its trusted-launcher directory'
else
  pass 'a gate refused while queued still ran its own EXIT trap'
fi
rm -rf "$lock.d" "$lock.queue"

# 34. The gate tree is a long-lived shared checkout whose node_modules is whatever an earlier gate
# left there. On 2026-09-20 that was 2026-09-18's install, missing di-bag, application-exception and
# caught-object-report-json; the first batch 2 group gate failed
# apps/wbs/be-01/src/production-entrypoint.test.ts on `Could not resolve: "di-bag"`, and every host
# gate since batch 1 had reported a verdict about dependencies the commit does not describe. The
# steps install the locked dependencies themselves, first, before anything reads node_modules.
install_order_fixture="$scratch/install-order"
prepare_gate_steps_path "$install_order_fixture" yes
status=0
run_gate_steps_fixture "$install_order_fixture" passed || status=$?
expect_status 0 "$status" 'a passing install and report admit the remaining gate steps'
if grep -qx 'bun install --frozen-lockfile' "$install_order_fixture/calls"; then
  pass 'the gate installs against the frozen lockfile'
else
  fail 'the gate does not install against the frozen lockfile'
fi
install_line=$(grep -n '^bun install' "$install_order_fixture/calls" | head -1 | cut -d: -f1)
validate_line=$(grep -n '^\./node_modules/\.bin/openspec validate' "$install_order_fixture/calls" | head -1 | cut -d: -f1)
if [[ -n $install_line && -n $validate_line && $install_line -lt $validate_line ]]; then
  pass 'the install precedes OpenSpec validation'
else
  fail "the install does not precede OpenSpec validation (install line '$install_line', validate line '$validate_line')"
fi

# 35. A lockfile that disagrees with the manifests is a gate failure with the installer's own
# message, never a gate that carries on against whatever is already unpacked.
failed_install_fixture="$scratch/failed-install"
prepare_gate_steps_path "$failed_install_fixture" yes
status=0
run_gate_steps_fixture "$failed_install_fixture" passed fail || status=$?
expect_status 1 "$status" 'a refused frozen install refuses the gate steps'
if grep -q 'lockfile is frozen' "$failed_install_fixture/stderr"; then
  pass 'the refused install keeps the installer message in gate output'
else
  fail 'the refused install hid the installer message'
fi
if grep -q '^\./node_modules/\.bin/openspec' "$failed_install_fixture/calls"; then
  fail 'the refused install allowed OpenSpec validation'
else
  pass 'the refused install stops before OpenSpec validation'
fi
if [[ -e $failed_install_fixture/later ]]; then
  fail 'the refused install allowed later Nx work'
else
  pass 'the refused install stops before later Nx work'
fi

# 36. An absent installer is a required-tool failure, not permission to gate an uninstalled tree.
missing_bun_fixture="$scratch/missing-bun"
prepare_gate_steps_path "$missing_bun_fixture" yes yes no
status=0
run_gate_steps_fixture "$missing_bun_fixture" passed || status=$?
expect_status 127 "$status" 'a missing installer refuses the gate steps'
if grep -q '^\./node_modules/\.bin/openspec' "$missing_bun_fixture/calls" 2>/dev/null; then
  fail 'the missing installer allowed OpenSpec validation'
else
  pass 'the missing installer stops before OpenSpec validation'
fi
if [[ -e $missing_bun_fixture/later ]]; then
  fail 'the missing installer allowed later Nx work'
else
  pass 'the missing installer stops before later Nx work'
fi

# 37. The gate tree is also the Docker build context, and the legacy builder copies file modes
# verbatim; solver-image-smoke then reads those files as the host uid, not as root. A caller whose
# umask is 077 (the puni-site-dev scripts on h2puni set exactly that) must still produce a
# world-readable checkout, or every file the pinned sha changes lands in the image as 0600.
perm_repo="$scratch/perm-repo"
make_repo "$perm_repo"
perm_a=$(git -C "$perm_repo" rev-parse HEAD~1)
perm_b=$(git -C "$perm_repo" rev-parse HEAD)
git -C "$perm_repo" checkout -q --detach "$perm_a"
status=0
# shellcheck disable=SC2016 # Single quotes are the point: see case 1.
(umask 077 && run_gate "$perm_repo" "$lock" "$perm_b" bash -c 'find f -perm -0004 >"$0"' "$scratch/perm-readable") 2>/dev/null || status=$?
expect_status 0 "$status" 'a gate launched under umask 077 still runs'
# Proof: removing `umask 022` from the locked payload in h2puni-gate-lib.sh was watched failing
# both assertions here: git rewrote f as 0600, so case 38's refusal fired (exit 66) and the steps
# never listed f.
expect_equal f "$(cat "$scratch/perm-readable" 2>/dev/null)" 'a file the checkout rewrites is world-readable under a 077 caller'

# 38. A tracked input that an earlier out-of-gate checkout left unreadable is not rewritten by a
# checkout that does not change it, so the gate refuses it by name instead of letting
# solver-image-smoke time out 25 seconds later with no cause in its log.
mkdir "$perm_repo/sub"
printf 'nested\n' >"$perm_repo/sub/g"
git -C "$perm_repo" add sub/g
git -C "$perm_repo" commit -qm nested
perm_c=$(git -C "$perm_repo" rev-parse HEAD)
chmod 0600 "$perm_repo/f"
status=0
# shellcheck disable=SC2016 # Single quotes are the point: see case 1.
run_gate "$perm_repo" "$lock" "$perm_c" bash -c 'echo ran >"$0"' "$scratch/ran-unreadable" 2>"$scratch/unreadable-stderr" || status=$?
# Proof: deleting the unreadable-input refusal in h2puni-gate-lib.sh was watched failing here
# with exit 0 and the steps running over the 0600 file.
expect_status 66 "$status" 'a tracked file unreadable to other users is refused'
if [[ -e $scratch/ran-unreadable ]]; then fail 'the steps ran over an unreadable tracked file'; else pass 'the steps never ran over an unreadable tracked file'; fi
if grep -q '^  f$' "$scratch/unreadable-stderr"; then pass 'the refusal names the unreadable file'; else fail 'the refusal did not name the unreadable file'; fi
chmod 0644 "$perm_repo/f"
chmod 0700 "$perm_repo/sub"
status=0
# shellcheck disable=SC2016 # Single quotes are the point: see case 1.
run_gate "$perm_repo" "$lock" "$perm_c" bash -c 'echo ran >"$0"' "$scratch/ran-closed-dir" 2>"$scratch/closed-dir-stderr" || status=$?
# Proof: dropping the directory half of the check was watched failing here with exit 0.
expect_status 66 "$status" 'a tracked directory closed to other users is refused'
if grep -q '^  sub$' "$scratch/closed-dir-stderr"; then pass 'the refusal names the closed directory'; else fail 'the refusal did not name the closed directory'; fi
chmod 0755 "$perm_repo/sub"

# 39. A scan that fails is a gate failure, not an empty listing. Only the file scan is broken
# here, because a later scan that succeeds is what would hide it if both shared one substitution.
shim_dir="$scratch/find-shim"
mkdir -p "$shim_dir"
real_find=$(command -v find)
cat >"$shim_dir/find" <<SHIM
#!/usr/bin/env bash
for arg in "\$@"; do
  if [[ \$arg == -type ]]; then next_is_type=1; continue; fi
  if [[ \${next_is_type:-} == 1 && \$arg == f ]]; then exit 42; fi
  next_is_type=
done
exec "$real_find" "\$@"
SHIM
chmod 0755 "$shim_dir/find"
git -C "$perm_repo" checkout -q main
status=0
# shellcheck disable=SC2016 # Single quotes are the point: see case 1.
PATH="$shim_dir:$PATH" run_gate "$perm_repo" "$lock" "$perm_c" bash -c 'echo ran >"$0"' "$scratch/ran-failed-scan" 2>/dev/null || status=$?
# 123 is the xargs status for a command that exited 1-125.
# Proof: folding both scans into one substitution was watched exiting 0 here and running the steps.
expect_status 123 "$status" 'a failing file scan fails the gate'
if [[ -e $scratch/ran-failed-scan ]]; then fail 'the steps ran after a failed scan'; else pass 'the steps never ran after a failed scan'; fi
expect_equal main "$(git -C "$perm_repo" symbolic-ref --short HEAD 2>/dev/null)" 'a failed scan restores the pre-gate branch'

# 40. The opt-in repair widens tracked regular files and directories under the lock, then lets the
# steps run; it never follows a tracked symlink out of the tree.
outside="$scratch/outside-secret"
printf 'secret\n' >"$outside"
chmod 0600 "$outside"
git -C "$perm_repo" checkout -q --detach "$perm_c"
ln -s "$outside" "$perm_repo/link"
git -C "$perm_repo" add link
git -C "$perm_repo" commit -qm link
perm_d=$(git -C "$perm_repo" rev-parse HEAD)
chmod 0600 "$perm_repo/f"
chmod 0700 "$perm_repo/sub"
status=0
# shellcheck disable=SC2016 # Single quotes are the point: see case 1.
H2PUNI_GATE_REPAIR_MODES=1 run_gate "$perm_repo" "$lock" "$perm_d" bash -c 'echo ran >"$0"' "$scratch/ran-repaired" 2>/dev/null || status=$?
# Proof: removing the repair branch from h2puni-gate-lib.sh was watched failing here with exit 66.
expect_status 0 "$status" 'the opt-in repair lets the gate run'
if [[ -e $scratch/ran-repaired ]]; then pass 'the steps ran after the repair'; else fail 'the steps did not run after the repair'; fi
expect_equal f "$(cd "$perm_repo" && find f -perm -0004)" 'the repair widened the tracked file'
expect_equal sub "$(cd "$perm_repo" && find sub -maxdepth 0 -perm -0005)" 'the repair opened the tracked directory'
expect_equal '' "$(find "$outside" -perm -0004)" 'the repair did not follow a tracked symlink out of the tree'

# 44. The tree the gate payload gates (`dash-host-jobs` J15): the admitted unit on an enrolled
# host and nothing else; the launcher's checkout on an unenrolled one, never a variable nobody
# admitted.
run_tree_resolution() {
  # shellcheck disable=SC2016 # Single quotes are the point: `$1`-`$3` belong to the inner shell.
  bash -c 'source "$1"; resolve_gate_tree "$2" "$3"' h2puni-tree-resolution "$gate_lib" "$@"
}
unit_tree="$scratch/unit-tree"
make_repo "$unit_tree"
status=0
# shellcheck disable=SC2016 # Single quotes are the point: the inner shell expands them.
env -u DASH_JOB_UNIT_GATE_TREE bash -c 'source "$1"; resolve_gate_tree "$2" enrolled' \
  h2puni-tree-resolution "$gate_lib" "$repo" >/dev/null 2>"$scratch/tree-stderr" || status=$?
expect_status 64 "$status" '44a: an enrolled payload without DASH_JOB_UNIT_GATE_TREE is refused'
if grep -q 'DASH_JOB_UNIT_GATE_TREE is not set' "$scratch/tree-stderr"; then
  pass '44a: the refusal names the variable'
else fail "44a: the refusal did not name the variable: $(cat "$scratch/tree-stderr")"; fi
status=0
DASH_JOB_UNIT_GATE_TREE="$unit_tree/." run_tree_resolution "$repo" enrolled >/dev/null 2>&1 || status=$?
expect_status 64 "$status" '44b: a non-canonical admitted tree is refused'
status=0
DASH_JOB_UNIT_GATE_TREE="$repo" run_tree_resolution "$repo" enrolled >/dev/null 2>"$scratch/tree-stderr" || status=$?
expect_status 64 "$status" "44c: an admitted tree that is the launcher's checkout is refused"
status=0
DASH_JOB_UNIT_GATE_TREE="$unit_tree" run_tree_resolution "$repo" unenrolled >/dev/null 2>&1 || status=$?
expect_status 64 "$status" '44d: an unenrolled payload refuses an inherited DASH_JOB_UNIT_GATE_TREE'
expect_equal "$unit_tree" "$(DASH_JOB_UNIT_GATE_TREE="$unit_tree" run_tree_resolution "$repo" enrolled 2>/dev/null)" \
  '44e: an enrolled payload gates the admitted tree'
# shellcheck disable=SC2016 # Single quotes are the point: the inner shell expands them.
expect_equal "$repo" "$(env -u DASH_JOB_UNIT_GATE_TREE bash -c 'source "$1"; resolve_gate_tree "$2" unenrolled' \
  h2puni-tree-resolution "$gate_lib" "$repo" 2>/dev/null)" "44f: an unenrolled payload gates the launcher's checkout"

# 44g. An admitted tree that lacks the gated commit fetches it from the launcher's checkout.
# Proof: with the fetch removed from `resolve_gate_commit`, 44g got '' and the refusal; with its
# refusal replaced by printing the sha, 44h exited 0 (2026-11-02, review F6).
git -C "$repo" commit -q --allow-empty -m 'only in the launcher checkout'
launcher_only=$(git -C "$repo" rev-parse HEAD)
git -C "$repo" reset -q --hard HEAD~1
expect_equal "$launcher_only" \
  "$(bash -c 'source "$1"; resolve_gate_commit "$2" "$3" "$4"' h2puni-commit "$gate_lib" "$unit_tree" "$repo" "$launcher_only" 2>/dev/null)" \
  '44g: the admitted tree fetched the commit only the launcher checkout had'
status=0
bash -c 'source "$1"; resolve_gate_commit "$2" "$3" "$4"' h2puni-commit "$gate_lib" "$unit_tree" "$repo" \
  0000000000000000000000000000000000000000 >/dev/null 2>&1 || status=$?
expect_status 64 "$status" '44h: a commit neither tree has is refused'

# 45. An enrolled gate returns its unit to the commit it rested on, pass or fail, so settlement
# can release it; an unenrolled gate keeps the gated commit after a pass, as it always has.
rest_tree="$scratch/rest-tree"
make_repo "$rest_tree"
rest_b=$(git -C "$rest_tree" rev-parse HEAD)
rest_a=$(git -C "$rest_tree" rev-parse HEAD~1)
status=0
bash -c 'source "$1"; shift; run_pinned_checkout "$@"' h2puni-settle "$gate_lib" \
  "$rest_tree" "$rest_a" restore true 2>/dev/null || status=$?
expect_status 0 "$status" '45a: a passing enrolled gate passes'
expect_equal "$rest_b refs/heads/main" \
  "$(git -C "$rest_tree" rev-parse HEAD) $(git -C "$rest_tree" symbolic-ref -q HEAD)" \
  '45a: the enrolled gate tree is back at its resting commit'
status=0
bash -c 'source "$1"; shift; run_pinned_checkout "$@"' h2puni-settle "$gate_lib" \
  "$rest_tree" "$rest_a" restore false 2>/dev/null || status=$?
expect_status 1 "$status" '45b: a failing enrolled gate keeps its status'
expect_equal "$rest_b" "$(git -C "$rest_tree" rev-parse HEAD)" '45b: the failed enrolled gate restored its tree'
status=0
bash -c 'source "$1"; shift; run_pinned_checkout "$@"' h2puni-settle "$gate_lib" \
  "$rest_tree" "$rest_a" keep true 2>/dev/null || status=$?
expect_status 0 "$status" '45c: a passing unenrolled gate passes'
expect_equal "$rest_a" "$(git -C "$rest_tree" rev-parse HEAD)" '45c: the unenrolled gate keeps the gated commit'
git -C "$rest_tree" checkout -q main
status=0
bash -c 'source "$1"; shift; run_pinned_checkout "$@"' h2puni-settle "$gate_lib" \
  "$rest_tree" "$rest_a" later true 2>/dev/null || status=$?
expect_status 64 "$status" '45d: a settle mode that is neither keep nor restore is refused'

# 44i. An enrollment verdict that is neither is refused rather than read as either.
status=0
DASH_JOB_UNIT_GATE_TREE="$unit_tree" run_tree_resolution "$repo" maybe >/dev/null 2>&1 || status=$?
# Proof: with the refusal removed, `maybe` fell through to the enrolled branch and gated the
# admitted tree — `44i … want exit 64, got 0` (2026-11-02, review F6).
expect_status 64 "$status" '44i: an enrollment that is neither enrolled nor unenrolled is refused'

# 46. An enrolled gate over a tracked path closed to other users names the unit to repair: a rerun
# with H2PUNI_GATE_REPAIR_MODES=1 may be admitted to the other gate tree (review F7).
closed_tree="$scratch/closed-tree"
make_repo "$closed_tree"
closed_b=$(git -C "$closed_tree" rev-parse HEAD)
chmod 0600 "$closed_tree/f"
status=0
bash -c 'source "$1"; shift; run_pinned_checkout "$@"' h2puni-closed "$gate_lib" \
  "$closed_tree" "$closed_b" restore true 2>"$scratch/closed-stderr" || status=$?
expect_status 66 "$status" '46: an enrolled gate over a closed tracked file is refused'
if grep -q "repair this unit itself while no gate holds it: chmod -R go+rX -- $closed_tree" "$scratch/closed-stderr" &&
  ! grep -q 'Rerun as H2PUNI_GATE_REPAIR_MODES=1' "$scratch/closed-stderr"; then
  pass '46: the enrolled refusal names the unit to repair'
else fail "46: the enrolled refusal names the unit to repair: $(cat "$scratch/closed-stderr")"; fi
chmod 0644 "$closed_tree/f"

# 47. The real launcher refuses a target that names no commit, before any lock or admission.
status=0
TOOL_WIKI_ACTIVATION_ROOT='' bash "$repo_root/bin/h2puni-gate.sh" not-a-commit \
  >/dev/null 2>"$scratch/launcher-stderr" || status=$?
# Proof: with the launcher's refusal removed, the gate went on to `run_heavy_job`, which on this
# workstation refused the absent canonical lock directory — `47 … want exit 64, got 70`
# (2026-11-02, review F6).
expect_status 64 "$status" '47: the real launcher refuses a target that names no commit'
if grep -q "h2puni gate: not-a-commit is not a commit in $repo_root" "$scratch/launcher-stderr"; then
  pass '47: the refusal names the target and the checkout'
else fail "47: the refusal did not name the target: $(cat "$scratch/launcher-stderr")"; fi

status=0
TOOL_WIKI_ACTIVATION_ROOT='' H2PUNI_REMOTE_QUALIFICATION=1 DASH_JOB_ID= \
  bash "$repo_root/bin/h2puni-gate.sh" HEAD >"$scratch/retired-gate-out"   2>"$scratch/retired-gate-err" || status=$?
expect_status 64 "$status" 'the retired Remote qualification refuses before admission'
if grep -q 'full Remote qualification is retired' "$scratch/retired-gate-err"; then
  pass 'the refusal names the retired qualification'
else
  fail 'the legacy override reached the previous gate routing'
fi

# 48. Every Node process the steps start runs with the pinned 4096 MiB heap (A-NODE-HEAP-1,
# `dash-host-jobs` task 6.26). Node sizes its default heap from the job scope's MemoryHigh, so on
# 2026-11-20 h4claw job f776195f lost four lint tasks at ~2017 MB that its unbounded calibrations
# had passed. Inherited options are kept; another heap figure is refused before any work.
# Proof (2026-11-20): with the pin block deleted from bin/h2puni-gate-steps.sh, `48: every Nx call
# ran with the pinned heap` failed for the empty and kept-options inputs and both conflicting
# inputs exited 0; with only its refusal branch deleted, both conflicting inputs failed `want exit
# 78, got 0`.
expect_heap_pinned() {
  local fixture_root=$1 want=$2 what=$3 seen
  seen=$(sort -u "$fixture_root/node-options" 2>/dev/null)
  if [[ -s $fixture_root/node-options && $seen == "$want" ]]; then
    pass "48: every Nx call ran with the pinned heap ($what)"
  else
    fail "48: every Nx call ran with the pinned heap ($what): want '$want', got '$seen'"
  fi
}
for heap_case in empty kept pinned; do
  heap_fixture="$scratch/node-heap-$heap_case"
  prepare_gate_steps_path "$heap_fixture" yes
  case $heap_case in
    empty) inherited='' want='--max-old-space-size=4096' ;;
    kept) inherited='--enable-source-maps' want='--enable-source-maps --max-old-space-size=4096' ;;
    pinned) inherited='--max-old-space-size=4096' want='--max-old-space-size=4096' ;;
  esac
  status=0
  run_gate_steps_fixture "$heap_fixture" passed ok "$inherited" || status=$?
  expect_status 0 "$status" "48: the gate steps run with NODE_OPTIONS '$inherited'"
  expect_heap_pinned "$heap_fixture" "$want" "$heap_case"
done
for conflict in '--enable-source-maps --max-old-space-size=2048' '--max_old_space_size=1024'; do
  heap_fixture="$scratch/node-heap-conflict-${conflict##*=}"
  prepare_gate_steps_path "$heap_fixture" yes
  status=0
  run_gate_steps_fixture "$heap_fixture" passed ok "$conflict" || status=$?
  expect_status 78 "$status" "48: a conflicting heap size refuses the gate steps ('$conflict')"
  if grep -q "NODE_OPTIONS already sets ${conflict##* }; the gate pins --max-old-space-size=4096" \
    "$heap_fixture/stderr"; then
    pass '48: the refusal names the inherited and the pinned heap'
  else
    fail "48: the refusal did not name the heap sizes: $(cat "$heap_fixture/stderr")"
  fi
  if [[ -e $heap_fixture/calls || -e $heap_fixture/later ]]; then
    fail '48: the conflicting heap size allowed the install or later Nx work'
  else
    pass '48: the conflicting heap size stops before the install'
  fi
done

# 49. After the solver smoke the steps prune the host daemon's BuildKit cache, which the smoke's
# builds left at 3.72 GB on h2puni on 2026-11-20 (A-GATE-SMOKE-CACHE-1, `dash-host-jobs` task 6.27).
# The prune runs whatever the smoke's result; the smoke's status is never masked, and a failed
# prune fails the gate naming the prune.
# Proof (2026-11-21): see the Proof comment above the prune in bin/h2puni-gate-steps.sh.
expect_pruned_after_smoke() {
  local fixture_root=$1 what=$2 smoke_line prune_line
  smoke_line=$(grep -n '^nx run wbs-be-01:solver-image-smoke$' "$fixture_root/calls" | cut -d: -f1)
  prune_line=$(grep -n '^docker builder prune -af$' "$fixture_root/calls" | cut -d: -f1)
  if [[ -n $smoke_line && -n $prune_line && $prune_line -gt $smoke_line ]] &&
    [[ $(grep -c '^docker ' "$fixture_root/calls") -eq 1 ]]; then
    pass "49: the gate prunes the BuildKit cache after the smoke ($what)"
  else
    fail "49: the gate prunes the BuildKit cache after the smoke ($what): smoke line '$smoke_line', prune line '$prune_line', calls: $(tr '\n' '|' <"$fixture_root/calls")"
  fi
}
prune_fixture="$scratch/smoke-prune-passed"
prepare_gate_steps_path "$prune_fixture" yes
status=0
run_gate_steps_fixture "$prune_fixture" passed || status=$?
expect_status 0 "$status" '49: a passing smoke and prune pass the gate'
expect_pruned_after_smoke "$prune_fixture" 'passing smoke'
# The log carries Docker's output unparsed; a host's record table before `Total:` is not checked.
if grep -qx $'Total:\t3.72GB' "$prune_fixture/stdout"; then
  pass '49: the reclaimed total reaches the gate log'
else
  fail "49: the reclaimed total did not reach the gate log: $(cat "$prune_fixture/stdout")"
fi

prune_fixture="$scratch/smoke-prune-smoke-failed"
prepare_gate_steps_path "$prune_fixture" yes
status=0
run_gate_steps_fixture "$prune_fixture" passed ok '' 3 || status=$?
expect_status 3 "$status" '49: a failed smoke still fails the gate with its own status'
expect_pruned_after_smoke "$prune_fixture" 'failed smoke'

prune_fixture="$scratch/smoke-prune-failed"
prepare_gate_steps_path "$prune_fixture" yes
status=0
run_gate_steps_fixture "$prune_fixture" passed ok '' 0 fail || status=$?
expect_status 1 "$status" '49: a failed prune fails the gate'
if grep -q 'h2puni gate: docker builder prune -af failed (exit 1) after the solver smoke exited 0' \
  "$prune_fixture/stderr"; then
  pass '49: the failure names the prune and the smoke status'
else
  fail "49: the failure did not name the prune: $(cat "$prune_fixture/stderr")"
fi

prune_fixture="$scratch/smoke-prune-both-failed"
prepare_gate_steps_path "$prune_fixture" yes
status=0
run_gate_steps_fixture "$prune_fixture" passed ok '' 3 fail || status=$?
expect_status 3 "$status" '49: a failed smoke and prune fail the gate with the smoke status'
if grep -q 'docker builder prune -af failed (exit 1) after the solver smoke exited 3' \
  "$prune_fixture/stderr"; then
  pass '49: the double failure names the prune beside the smoke status'
else
  fail "49: the double failure did not name the prune: $(cat "$prune_fixture/stderr")"
fi

prune_fixture="$scratch/smoke-prune-no-docker"
prepare_gate_steps_path "$prune_fixture" yes
rm "$prune_fixture/bin/docker"
status=0
run_gate_steps_fixture "$prune_fixture" passed || status=$?
expect_status 1 "$status" '49: a missing docker fails the gate after the smoke'
if grep -q 'docker builder prune -af failed (exit 127)' "$prune_fixture/stderr"; then
  pass '49: the missing docker is named as a failed prune'
else
  fail "49: the missing docker was not named: $(cat "$prune_fixture/stderr")"
fi

if ((failures)); then
  printf '\n%d failing case(s)\n' "$failures" >&2
  exit 1
fi
printf '\nall cases passed\n'
