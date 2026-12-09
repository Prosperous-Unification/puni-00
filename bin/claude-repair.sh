#!/usr/bin/env bash
set -euo pipefail

usage() {
  echo "Usage: bin/claude-repair.sh {calendar-date|skill-links} 'repair request'" >&2
  exit 64
}

[[ $# == 2 && -n $2 ]] || usage
case "$1" in
  calendar-date) implementation=libs/wbs/domain/domain/src/workday.ts ;;
  skill-links) implementation=tools/tool-devsync/src/current-documents.ts ;;
  *) usage ;;
esac
regression=${implementation%.ts}.test.ts
repository=$(git -C "$(dirname "${BASH_SOURCE[0]}")" rev-parse --show-toplevel)
repair_dir=$(mktemp -d)
trap 'rm -rf -- "$repair_dir"' EXIT

for path in "$implementation" "$regression"; do
  mkdir -p "$repair_dir/before/$(dirname "$path")" "$repair_dir/candidate/$(dirname "$path")"
  cp -- "$repository/$path" "$repair_dir/before/$path"
  cp -- "$repair_dir/before/$path" "$repair_dir/candidate/$path"
done

(
  cd "$repair_dir/candidate"
  printf '%s\n\nEdit %s and its regression file %s as needed. The caller runs the tests.\n' "$2" "$implementation" "$regression" |
    claude --print --model sonnet --effort medium --no-session-persistence \
      --safe-mode --restricted --strict-mcp-config --setting-sources '' --disable-slash-commands \
      --permission-mode dontAsk --tools 'Read,Glob,Edit' \
      --allowedTools "Read(./$implementation)" "Read(./$regression)" \
        "Edit(./$implementation)" "Edit(./$regression)" Glob \
      --append-system-prompt $'# Repository\n\nUse Bun and Nx for workspace commands.\n' \
      > /dev/null || {
        status=$?
        printf 'Claude failed (exit %s). No patch was produced.\n' "$status" >&2
        exit "$status"
      }
)

for path in "$implementation" "$regression"; do
  if diff -u --label "a/$path" --label "b/$path" \
      "$repair_dir/before/$path" "$repair_dir/candidate/$path" >> "$repair_dir/change.patch"; then
    continue
  else
    status=$?
    [[ $status == 1 ]] || exit "$status"
  fi
done
if [[ ! -s $repair_dir/change.patch ]]; then
  echo 'Claude produced no change to either repair file.' >&2
  exit 1
fi
git -C "$repository" apply --check -- "$repair_dir/change.patch"
cat "$repair_dir/change.patch"
