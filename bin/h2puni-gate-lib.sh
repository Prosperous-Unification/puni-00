#!/usr/bin/env bash
set -euo pipefail

# Runs the gate steps on a head that cannot move while they run.
#
# `heavy-lock-lib.sh` serialises the STEPS. It never serialised the checkout the
# steps read, and on h2puni every lane gates in one shared tree (~/wbs-t267 is
# the one several lanes use), each checking its own sha in before invoking the
# gate. Two facts, one hole: lane X holds the lock and runs `nx run-many` in a
# tree whose head lane Y moved a second ago, and the gate reports green or red
# about a head nobody asked it about. Watched on 2026-09-07 — lane b checked
# 9235c40d into that tree 26 seconds into another lane's already-running gate,
# and nothing failed loudly. That is the whole problem. Lanes are Claire's v1
# mechanism (docs/lanes-are-claire-v1.md); the exact-sha-under-the-lock contract
# this file enforces is what any replacement for it still owes the gate.
#
# The fix is to make the checkout the first thing that happens INSIDE the mutex,
# so there is no window between choosing the head and reading it that another
# lane can reach. `bin/h2puni-gate.test.sh` case 2 is the negative control.

gate_lib_dir=$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)
# shellcheck source=bin/heavy-lock-lib.sh
source "$gate_lib_dir/heavy-lock-lib.sh"

# Resolves the preserved launcher named by an externally provisioned activation root. Activation
# descriptors are relocatable and therefore relative to their root; interpreting one against the
# caller cwd makes the same archive behave differently depending on where the gate was launched.
resolve_tool_wiki_launcher() {
  local activation_root=${1:?activation root is required}
  local candidate_root=${2:?candidate root is required}
  local trusted_root
  local candidate
  if ! trusted_root=$(realpath -- "$activation_root") || [[ ! -d $trusted_root ]]; then
    printf 'h2puni gate: active tool-wiki root is not a readable directory\n' >&2
    return 78
  fi
  if ! candidate=$(realpath -- "$candidate_root") || [[ ! -d $candidate ]]; then
    printf 'h2puni gate: candidate checkout is not a readable directory\n' >&2
    return 78
  fi
  # Proof: h2puni-gate.test.sh case 16 places the activation root inside the candidate while its
  # launcher points outward; resolution must exit 78 before returning that launcher.
  case "$trusted_root" in
    "$candidate" | "$candidate"/*)
      printf 'h2puni gate: activation root must be outside the candidate checkout\n' >&2
      return 78
      ;;
  esac
  local marker="$trusted_root/active-v1"
  # Proof: h2puni-gate.test.sh case 13 writes a malformed marker and observes exit 78 plus this
  # specific refusal before any launcher can be selected.
  if [[ ! -f $marker ]] || [[ ! -r $marker ]] || [[ $(<"$marker") != tool-wiki-active-v1 ]]; then
    printf 'h2puni gate: active tool-wiki marker is missing, unreadable, or malformed\n' >&2
    return 78
  fi
  local launcher_descriptor="$trusted_root/launcher-path"
  # Proof: h2puni-gate.test.sh case 14 removes read permission from the descriptor and observes
  # exit 78 instead of a default or candidate-owned launcher.
  if [[ ! -r $launcher_descriptor ]]; then
    printf 'h2puni gate: active tool-wiki rollout has no readable launcher descriptor\n' >&2
    return 78
  fi
  local launcher_source
  launcher_source=$(<"$launcher_descriptor")
  if [[ $launcher_source != /* ]]; then launcher_source="$trusted_root/$launcher_source"; fi
  # Proof: h2puni-gate.test.sh case 15 names a directory and observes exit 78 with this artifact
  # shape refusal.
  if ! launcher_source=$(realpath -- "$launcher_source") || [[ ! -f $launcher_source ]] || [[ ! -r $launcher_source ]]; then
    printf 'h2puni gate: active tool-wiki launcher is not a readable regular file\n' >&2
    return 78
  fi
  # Proof: h2puni-gate.test.sh case 12 resolves a symlink into the candidate and observes exit 78
  # before the candidate launcher can run.
  case "$launcher_source" in
    "$candidate"/*)
      printf 'h2puni gate: active tool-wiki launcher must be outside the candidate checkout\n' >&2
      return 78
      ;;
  esac
  printf '%s\n' "$launcher_source"
}

# Selects the TypeScript runtime from external activation state. The relocatable archive carries
# its reviewed runtime below the root by default; an operator may instead name another external
# path explicitly, but a candidate-owned path can never become trusted by configuration.
resolve_tool_wiki_modules() {
  local activation_root=${1:?activation root is required}
  local candidate_root=${2:?candidate root is required}
  local modules_input=${3:-}
  local trusted_root
  local candidate
  if ! trusted_root=$(realpath -- "$activation_root") || [[ ! -d $trusted_root ]]; then
    printf 'h2puni gate: active tool-wiki root is not a readable directory\n' >&2
    return 78
  fi
  if ! candidate=$(realpath -- "$candidate_root") || [[ ! -d $candidate ]]; then
    printf 'h2puni gate: candidate checkout is not a readable directory\n' >&2
    return 78
  fi
  if [[ -z $modules_input ]]; then modules_input="$trusted_root/trusted-node-modules"; fi
  local trusted_modules
  # Proof: h2puni-gate.test.sh case 20 omits the default runtime directory and observes exit 78
  # before the heavy gate can run.
  if ! trusted_modules=$(realpath -- "$modules_input") || [[ ! -d $trusted_modules ]] ||
    [[ ! -f $trusted_modules/typescript/package.json ]]; then
    printf 'h2puni gate: trusted TypeScript runtime modules are not provisioned: %s\n' \
      "$modules_input" >&2
    return 78
  fi
  # Proof: h2puni-gate.test.sh case 21 selects candidate-owned modules explicitly and observes
  # exit 78 before they can become validator authority.
  case "$trusted_modules" in
    "$candidate" | "$candidate"/*)
      printf 'h2puni gate: trusted TypeScript runtime modules must be outside the candidate checkout\n' >&2
      return 78
      ;;
  esac
  printf '%s\n' "$trusted_modules"
}

# The tree the gate payload checks out and gates, given the launcher's checkout `$1` and the
# host's enrollment `$2` (`dash-host-jobs` J15). `$3` names the launcher the enrolled refusal
# sends its caller to, `bin/h2puni-gate.sh` when omitted: the `test-queued` payload shares the
# gate's trees (task 6.12) and names `bin/test-queued.sh`.
#
# On an enrolled host it is the gate tree the admission handed the job as
# `DASH_JOB_UNIT_GATE_TREE`, and nothing else: 64 without it, because gating the launcher's
# own checkout there would move a tree no admission reserved, under a job beside which another
# gate may already run. It must be a canonical directory other than the launcher's checkout:
# Dash reads the job catalogue at that checkout's HEAD and refuses the job if the HEAD moved,
# so a launcher started from one of the pool's own units is refused here rather than racing a
# gate that checks that unit out. On an unenrolled host it is the launcher's checkout, as it
# always was, and a `DASH_JOB_UNIT_GATE_TREE` nobody admitted is refused rather than believed.
#
# Proof (observed 2026-11-02): with the enrolled refusal removed, the payload gated the
# launcher's checkout without the variable — `44a: want exit 64, got 0`; with the unenrolled
# refusal removed, an inherited variable chose the tree — `44d: want exit 64, got 0`; with the
# launcher-checkout refusal removed, the launcher's own checkout was accepted as the admitted
# tree — `44c: want exit 64, got 0` (bin/h2puni-gate.test.sh, case 44).
resolve_gate_tree() {
  local checkout=${1:?checkout is required}
  local enrollment=${2:?enrollment is required}
  local launcher=${3:-bin/h2puni-gate.sh}
  local admitted=${DASH_JOB_UNIT_GATE_TREE:-}
  if [[ $enrollment == unenrolled ]]; then
    if [[ -n $admitted ]]; then
      printf 'h2puni gate: DASH_JOB_UNIT_GATE_TREE is %s on a host that is not enrolled; no admission handed it out\n' \
        "$admitted" >&2
      return 64
    fi
    printf '%s\n' "$checkout"
    return 0
  fi
  # Proof (observed 2026-11-02): removed, `maybe` was read as enrolled and gated the admitted
  # tree — `44i … want exit 64, got 0` (bin/h2puni-gate.test.sh, case 44i).
  if [[ $enrollment != enrolled ]]; then
    printf 'h2puni gate: enrollment %q is neither enrolled nor unenrolled\n' "$enrollment" >&2
    return 64
  fi
  if [[ -z $admitted ]]; then
    printf 'h2puni gate: this host is enrolled and DASH_JOB_UNIT_GATE_TREE is not set; the payload runs only in the gate tree its admission hands it, so launch %s <sha> rather than its payload\n' \
      "$launcher" >&2
    return 64
  fi
  local canonical
  if ! canonical=$(realpath -e -- "$admitted" 2>/dev/null) || [[ $canonical != "$admitted" || ! -d $admitted ]]; then
    printf 'h2puni gate: DASH_JOB_UNIT_GATE_TREE %s is not a canonical directory\n' "$admitted" >&2
    return 64
  fi
  if [[ $canonical == "$(realpath -e -- "$checkout")" ]]; then
    printf 'h2puni gate: the admitted gate tree %s is the launcher checkout itself; launch from a checkout that is not one of the host pool units\n' \
      "$admitted" >&2
    return 64
  fi
  printf '%s\n' "$admitted"
}

# The full commit id of `$3` in tree `$1`, fetched from the launcher's checkout `$2` when the
# tree does not have it yet: an admitted gate tree is a separate clone, and the sha the launcher
# resolved need not be in it. 64 when neither has it.
#
# Proof (observed 2026-11-02): with the fetch removed, an admitted tree without the commit was
# refused — `44g … want '<sha>', got ''`; with the refusal replaced by printing the sha, a commit
# neither tree has was handed to the checkout — `44h … want exit 64, got 0`
# (bin/h2puni-gate.test.sh, case 44).
resolve_gate_commit() {
  local tree=${1:?tree is required}
  local checkout=${2:?checkout is required}
  local sha=${3:?sha is required}
  local pinned
  if pinned=$(git -C "$tree" rev-parse --verify --quiet "${sha}^{commit}"); then
    printf '%s\n' "$pinned"
    return 0
  fi
  if [[ $tree != "$checkout" ]] &&
    git -C "$tree" fetch --quiet --no-tags "$checkout" "$sha" &&
    pinned=$(git -C "$tree" rev-parse --verify --quiet "${sha}^{commit}"); then
    printf '%s\n' "$pinned"
    return 0
  fi
  printf 'h2puni gate: %s is not a commit in %s\n' "$sha" "$tree" >&2
  return 64
}

# Resolve the launcher-side baseline before checkout and import it into the
# admitted tree when necessary. An old candidate can still contain unbounded
# gate steps, so refuse it before invoking any candidate code.
# Proof: the gate fixture exercises an older pinned commit without the scoped entrypoint.
resolve_affected_gate_base() {
  local tree=$1 checkout=$2 pinned=$3
  local reference=${NX_BASE:-origin/main} comparison base
  if ! git -C "$tree" cat-file -e "$pinned:bin/affected-tests.sh" 2>/dev/null; then
    printf 'Revision %s predates affected validation. Run bun run test:final from an updated checkout.\n' "$pinned" >&2
    return 64
  fi
  comparison=$(git -C "$checkout" rev-parse --verify --end-of-options "${reference}^{commit}") || return 64
  comparison=$(resolve_gate_commit "$tree" "$checkout" "$comparison") || return $?
  # shellcheck source=bin/affected-base.sh
  source "$checkout/bin/affected-base.sh"
  base=$(affected_base "$tree" "$comparison" "$pinned") || return $?
  if [[ $base == "$pinned" ]]; then
    printf 'The pinned revision equals the comparison base. Set NX_BASE to an earlier baseline.\n' >&2
    return 64
  fi
  printf '%s\n' "$base"
}

# Check `$sha` out in `$repo` under the heavy lock at `$lock_path`, then run
# `command [arg ...]` there with that head pinned for the whole run.
#
# The lock path is an argument for the reason `heavy-lock-lib.sh` gives at
# length: a caller that can name its own lock is a caller that can opt out of
# the lock, so there is no environment override. This is the fixture primitive
# `bin/h2puni-gate.test.sh` drives; production enters through
# `bin/h2puni-gate.sh`, whose payload calls {@link run_pinned_checkout} under
# `run_heavy_job`.
gate_with_pinned_head() {
  local repo=${1:?repo is required}
  local lock_path=${2:?lock path is required}
  local sha=${3:?sha is required}
  shift 3
  if [[ ${1:-} != -- || $# -lt 2 ]]; then
    printf 'usage: gate_with_pinned_head repo lock sha -- command [arg ...]\n' >&2
    return 64
  fi
  shift

  # Resolved BEFORE the lock. A sha that does not name a commit is a typo in the
  # caller, and finding that out after queueing would park the host-wide mutex
  # for as long as a gate to print a message the caller could have had at once.
  local pinned
  if ! pinned=$(git -C "$repo" rev-parse --verify --quiet "${sha}^{commit}"); then
    printf 'h2puni gate: %s is not a commit in %s\n' "$sha" "$repo" >&2
    return 64
  fi

  with_heavy_lock "$lock_path" -- run_pinned_checkout "$repo" "$pinned" keep "$@"
}

# Check commit `$2` out in tree `$1`, refuse a tree whose bytes are not that
# commit's, then run `command [arg ...]` there; `$3` is `keep` to leave the tree
# at that commit after a pass, as an unenrolled gate always has, or `restore` to
# return it to the commit it rested on before (`dash-host-jobs` J15): an enrolled
# gate tree is a host pool unit, and settlement returns it only at its resting
# commit. A failed run restores it either way. Called inside the heavy lock or,
# on an enrolled host, as the admitted payload; never on its own.
#
# Proof (observed 2026-11-02): with `restore` read as `keep`, an enrolled gate
# left its unit detached at the gated commit, where settlement keeps it charged —
# `45a: the enrolled gate tree is back at its resting commit` failed
# (bin/h2puni-gate.test.sh, case 45).
run_pinned_checkout() {
  local repo=${1:?tree is required}
  local pinned=${2:?commit is required}
  local settle=${3:?settle mode is required}
  shift 3
  if [[ $settle != keep && $settle != restore ]]; then
    printf 'usage: run_pinned_checkout tree commit keep|restore command [arg ...]\n' >&2
    return 64
  fi
  # `git checkout` runs inside the locked payload, not before it. Everything the
  # steps read is therefore chosen and consumed under one mutex.
  #
  # The head is echoed after the checkout rather than before: what a gate result
  # is ABOUT is the head the tree actually had when the steps ran, and printing
  # the intended sha instead is how a report can be honest and wrong at once.
  # `git checkout --detach` pins HEAD; it does not pin the BYTES. Non-conflicting
  # tracked edits survive it and untracked files are not touched at all, and Nx
  # reads the tree, not the commit — so a gate can report `running on <sha>` over
  # a lint failure in a file that sha does not contain. That verdict is worse
  # than a red one, because it is attributed to a commit.
  #
  # The refusal truncates its listing WITHOUT a pipe. `printf … | head -10` reads
  # naturally and is wrong here: `head` exits on the eleventh line, the builtin
  # `printf` takes SIGPIPE on a listing large enough to fill the pipe, and `set
  # -euo pipefail` then reports 141 where automation was promised 65 — the
  # refusal replaced by a signal, on exactly the dirtiest trees. The round-3 peer
  # reproduced that at a 4,000,151-byte listing (pipeline statuses `141,0`); an
  # 88 KB one did not, because the pipe on this host takes up to 1 MiB — so a
  # `|| true` beside the pipe would have been certified by a regression case that
  # never reaches its own failure. A `while read` over a here-doc rather than
  # `mapfile`, because macOS ships bash 3.2 as /bin/bash and has no `mapfile`.
  #
  # Nothing inside the payload may contain an apostrophe: it is a single-quoted
  # `bash -c` string, and one in a comment there was watched ending the quote and
  # breaking the file with `syntax error near unexpected token fi`. That is why
  # this note lives out here.
  #
  # Refused rather than cleaned: `git clean -fd` in a tree several lanes share
  # deletes work nobody asked us to delete, and this runs unattended. The gate
  # gates a COMMIT; anything else in the tree is a caller error with a name
  # printed next to it. Raised by the peer review of 75408058 (TASK-328).
  #
  # The tree is also the Docker build context, and solver-image-smoke reads it as
  # the host uid through root-owned image files, so every tracked path must stay
  # readable by other users. The payload fixes its own umask, which covers every
  # path a checkout rewrites, and exits 66 naming tracked paths still closed to
  # other users, which only an out-of-gate checkout can leave behind. The repair
  # is opt-in, `H2PUNI_GATE_REPAIR_MODES=1`, so it runs under this same lock on
  # the pinned tree and widens only tracked regular files and directories. See
  # openspec/changes/gate-readable-checkout.
  # Proof: h2puni-gate.test.sh case 37 failed with the umask line removed; case 38
  # exited 0 over a 0600 file with the file scan removed and over a 0700
  # directory with the directory scan removed; case 39 exited 0 and ran the steps
  # when a failing file scan was folded into one substitution with the directory
  # scan; case 40 exited 66 with the repair branch removed.
  # Proof (observed 2026-11-02): with the enrolled remedy removed, an enrolled
  # payload over a 0600 tracked file told its caller to rerun with
  # H2PUNI_GATE_REPAIR_MODES=1, which may be admitted to the other tree — case 46
  # failed on `the enrolled refusal names the unit to repair`.
  bash -c '
    set -euo pipefail
    repo=$1
    pinned=$2
    settle=$3
    shift 3
    umask 022
    original_commit=$(git -C "$repo" rev-parse HEAD)
    original_ref=
    if branch_ref=$(git -C "$repo" symbolic-ref --quiet HEAD); then
      original_ref=$branch_ref
    fi
    restore_saved_detached() {
      git -C "$repo" checkout --detach --quiet "$original_commit" || return 1
      if git -C "$repo" symbolic-ref --quiet HEAD >/dev/null; then return 1; fi
      [[ $(git -C "$repo" rev-parse HEAD) == "$original_commit" ]]
    }
    restore_rejected_checkout() {
      status=$?
      trap - EXIT
      if [[ $status -ne 0 || $settle == restore ]]; then
        if [[ -n $original_ref ]]; then
          current_ref_commit=$(git -C "$repo" rev-parse --verify --quiet "${original_ref}^{commit}") || current_ref_commit=
          if [[ $current_ref_commit != "$original_commit" ]]; then
            if ! restore_saved_detached; then
              printf "h2puni gate: failed to preserve saved commit %s after original branch moved during gate: %s\n" "$original_commit" "$original_ref" >&2
              exit 74
            fi
            # Proof: h2puni-gate.test.sh moves the original branch during the production gate;
            # recovery leaves its new ref untouched, restores the saved commit detached, and exits 74.
            if [[ -z $current_ref_commit ]]; then
              printf "h2puni gate: failed to restore pre-gate checkout because original branch is missing; saved commit restored detached: %s at %s\n" "$original_ref" "$original_commit" >&2
            else
              printf "h2puni gate: original branch moved during gate; saved commit restored detached: %s was %s, now %s\n" "$original_ref" "$original_commit" "$current_ref_commit" >&2
            fi
            exit 74
          fi
          if ! restore_saved_detached ||
            ! git -C "$repo" symbolic-ref HEAD "$original_ref" ||
            [[ $(git -C "$repo" symbolic-ref --quiet HEAD) != "$original_ref" ]] ||
            [[ $(git -C "$repo" rev-parse HEAD) != "$original_commit" ]]; then
            if ! restore_saved_detached; then
              printf "h2puni gate: failed to preserve saved commit %s after checkout restore failure: %s\n" "$original_commit" "$original_ref" >&2
              exit 74
            fi
            printf "h2puni gate: failed to restore pre-gate checkout %s at %s; saved commit restored detached\n" "$original_ref" "$original_commit" >&2
            exit 74
          fi
        elif ! restore_saved_detached; then
          printf "h2puni gate: failed to restore pre-gate checkout detached at %s\n" "$original_commit" >&2
          exit 74
        fi
      fi
      exit "$status"
    }
    # Proof: h2puni-gate.test.sh rejects branch and detached candidates and observes both
    # exact checkout shapes restored; deleting the saved branch makes recovery exit 74 loudly.
    # No pipe here, and no apostrophes either: see the two notes above this
    # call, both of which are load-bearing and both of which were watched.
    list_bounded() {
      shown=0
      while IFS= read -r line; do
        printf "  %s\n" "$line" >&2
        shown=$((shown + 1))
        if [[ $shown -ge 10 ]]; then
          break
        fi
      done <<EOF
$1
EOF
      total=$(printf "%s\n" "$1" | wc -l)
      if [[ $total -gt $shown ]]; then
        printf "  … and %s more\n" "$((total - shown))" >&2
      fi
    }
    trap restore_rejected_checkout EXIT
    git -C "$repo" checkout --detach --quiet "$pinned"
    dirty=$(git -C "$repo" status --porcelain --untracked-files=normal)
    if [[ -n $dirty ]]; then
      printf "h2puni gate: %s is dirty after checking out %s; refusing to report a verdict about bytes that commit does not contain:\n" "$repo" "$pinned" >&2
      list_bounded "$dirty"
      exit 65
    fi
    if [[ ${H2PUNI_GATE_REPAIR_MODES:-} == 1 ]]; then
      (
        cd "$repo"
        git ls-tree -r -t -z --name-only HEAD |
          xargs -0 -r sh -c "find -P \"\$@\" -maxdepth 0 \( -type f -o -type d \) -exec chmod go+rX {} +" repair-modes
      )
    fi
    unreadable_files=$(
      cd "$repo"
      git ls-tree -r -z --name-only HEAD |
        xargs -0 -r sh -c "find -P \"\$@\" -maxdepth 0 -type f ! -perm -0004 -print" find-unreadable-files
    )
    closed_directories=$(
      cd "$repo"
      git ls-tree -r -d -z --name-only HEAD |
        xargs -0 -r sh -c "find -P \"\$@\" -maxdepth 0 -type d ! -perm -0005 -print" find-closed-directories
    )
    if [[ -n $unreadable_files || -n $closed_directories ]]; then
      if [[ $settle == restore ]]; then
        printf "h2puni gate: %s has tracked paths other users cannot read after checking out %s; containers that run as the host uid would not see them. This host is enrolled and a rerun may be admitted to the other gate tree, so repair this unit itself while no gate holds it: chmod -R go+rX -- %s\n" "$repo" "$pinned" "$repo" >&2
      else
        printf "h2puni gate: %s has tracked paths other users cannot read after checking out %s; containers that run as the host uid would not see them. Rerun as H2PUNI_GATE_REPAIR_MODES=1 bin/h2puni-gate.sh %s to widen them under the lock:\n" "$repo" "$pinned" "$pinned" >&2
      fi
      if [[ -n $unreadable_files ]]; then list_bounded "$unreadable_files"; fi
      if [[ -n $closed_directories ]]; then list_bounded "$closed_directories"; fi
      exit 66
    fi
    printf "h2puni gate: running on %s\n" "$(git -C "$repo" rev-parse HEAD)" >&2
    cd "$repo"
    "$@"
  ' h2puni-gate-under-lock "$repo" "$pinned" "$settle" "$@"
}
