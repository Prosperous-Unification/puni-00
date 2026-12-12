#!/usr/bin/env bash
set -euo pipefail

checks=$(dirname -- "${BASH_SOURCE[0]}")
scratch=${TMPDIR:?proof scratch directory is required}

run_fault() (
  id=$1 file=$2 suite=$3 title=$4
  [[ "$id" =~ ^[[:alnum:]_-]+$ && -n "$suite" && -n "$title" ]]
  test -f "$file" && test ! -L "$file"

  patch="$scratch/mutations/$id.diff"
  statistics=$(git apply --numstat "$patch")
  summary=$(git apply --summary "$patch")
  IFS=$'\t' read -r _ _ patched_file <<< "$statistics"
  if [[ "$statistics" == *$'\n'* || "$patched_file" != "$file" ||
        -n "$summary" ]]; then
    printf '%s: expected a content-only patch to %s\n' "$id" "$file" >&2
    exit 1
  fi
  git apply --check "$patch"

  passing="$scratch/$id.passing"
  cp -p -- "$file" "$passing"
  trap 'cp -p -- "$passing" "$file" && cmp -- "$file" "$passing"' EXIT
  trap 'exit 130' INT
  trap 'exit 143' TERM
  git apply "$patch"
  if diff -u -- "$passing" "$file" > "$scratch/evidence/$id.patch"; then
    printf '%s: nothing was injected\n' "$id" >&2
    exit 1
  else
    test "$?" -eq 1
  fi

  run_probe() {
    bash "$checks/run-check.sh" "$1" bash -c 'cd apps/wbs/fe-01 && TZ=UTC bunx vitest run "$@"' vitest "$suite" -t "$title" >/dev/null
  }

  run_probe "$id"
  cp -p -- "$passing" "$file"
  cmp -- "$file" "$passing"
  trap - EXIT
  if ! bash "$checks/expect-status.sh" "$id" 1; then
    printf '%s: injected test did not exit 1\n' "$id" >&2
    exit 1
  fi
  run_probe "$id.green"
  bash "$checks/expect-status.sh" "$id.green" 0
  summary=$(grep -E '^ +Tests ' "$scratch/evidence/$id.log")
  printf '%s | %s\n' "$id" "$summary"
)

while IFS= read -r id <&4; do
  IFS= read -r file <&4
  IFS= read -r suite <&4
  IFS= read -r title <&4
  run_fault "$id" "$file" "$suite" "$title" < /dev/null 4<&-
done 4< "$scratch/proofs.txt"
