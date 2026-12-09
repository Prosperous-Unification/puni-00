#!/usr/bin/env bash
set -euo pipefail

# Proof: removing this guard lost the usage diagnostic in the missing-scope CLI case.
if (( $# < 2 )); then
  echo 'usage: verify-commit.sh <mechanical-commit> <rename-path>...' >&2
  exit 2
fi
root=$(git rev-parse --show-toplevel)
commit=$(git rev-parse --verify --end-of-options "${1}^{commit}")
shift
# Proof: the CLI fixture reached the child process when --root was forwarded as a scope.
for scope do
  if [[ "$scope" == --root ]]; then
    echo 'verify-commit takes rename paths only; it supplies the scratch root' >&2
    exit 2
  fi
done
parents=$(git rev-list --parents -n 1 "$commit")
read -r _ parent extra <<< "$parents"
# Proof: bypassing the ancestry guard lost the single-parent diagnostic on the root commit.
if [[ -z "$parent" || -n "$extra" ]]; then
  echo 'expected a mechanical commit with exactly one parent' >&2
  exit 2
fi

scratch=$(mktemp -d)
scratch=$(cd -- "$scratch" && pwd -P)
trap 'rm -rf -- "$scratch"' EXIT
# Use the parent revision's tool and index even if invoked from a Git hook.
local_vars=$(git rev-parse --local-env-vars)
while IFS= read -r name; do unset "$name"; done <<< "$local_vars"
git clone --quiet --local --shared --no-checkout -- "$root" "$scratch"
cd "$scratch"
git checkout --quiet --detach "$parent"
if [[ -f bun.lock ]]; then
  bun install --frozen-lockfile --ignore-scripts
fi
bun tools/tool-rename-work-package/src/cli.ts apply --root "$PWD" "$@"
git add --update -- .
replayed=$(git write-tree)
expected=$(git rev-parse "${commit}^{tree}")
# Proof: accepting a different tree let a hand edit pass the CLI replay regression.
if [[ "$replayed" != "$expected" ]]; then
  git diff-tree --no-commit-id --name-status -r "$replayed" "$expected" >&2
  exit 1
fi
