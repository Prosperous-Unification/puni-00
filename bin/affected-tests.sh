#!/usr/bin/env bash
set -euo pipefail

root=$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)
cd "$root"
# shellcheck source=bin/affected-base.sh
source bin/affected-base.sh

if [[ $# != 1 ]]; then
  printf 'Usage: %s smoke|final\n' "$0" >&2
  exit 64
fi

head=$(git rev-parse --verify HEAD)
base=$(affected_base "$root" "${NX_BASE:-origin/main}" "$head")
# Nx includes working-tree changes only when --head and NX_HEAD are absent.
unset NX_HEAD
export NX_DAEMON=false
deadline=timeout
if command -v gtimeout >/dev/null; then deadline=gtimeout; fi

case $1 in
  smoke)
    exec "$deadline" --verbose --kill-after=15s 5m \
      bun run tools/tool-git-hooks/src/hooks/p10-selection.ts --worktree "$base"
    ;;
  final)
    exec "$deadline" --verbose --kill-after=15s 30m \
      bun ./node_modules/.bin/nx affected -t test --base="$base" --nxBail --output-style=stream
    ;;
  *)
    printf 'Usage: %s smoke|final\n' "$0" >&2
    exit 64
    ;;
esac
