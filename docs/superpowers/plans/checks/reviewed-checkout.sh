#!/usr/bin/env bash
# Proof: disabling pipefail accepted a Git status exit 68 with an empty receipt.
set -euo pipefail

if [[ $# -lt 1 || $# -gt 2 || ! ${1:-} =~ ^[0-9a-f]{40}$ ]]; then
  printf 'Usage: reviewed-checkout.sh REVIEWED_SHA [FAST_CHECK_VERSION]\n' >&2
  exit 2
fi

evidence="${TMPDIR:?}/evidence"
mkdir -p "$evidence"
head=$(git rev-parse --verify HEAD)
printf 'base=%s\n' "$head" | tee "$evidence/base.txt"
# Proof: removing this check accepted a wrong full SHA in the independent SHA test.
if [[ "$head" != "$1" ]]; then
  printf 'HEAD %s does not match reviewed commit %s\n' "$head" "$1" >&2
  exit 1
fi

git status --porcelain --untracked-files=all | tee "$evidence/status-before.txt"
# Proof: removing this check accepted tracked and nested untracked changes in the dirty listing test.
if [[ -s "$evidence/status-before.txt" ]]; then
  printf 'checkout is dirty\n' >&2
  exit 1
fi

if [[ $# -eq 2 ]]; then
  package=node_modules/fast-check/package.json
  if [[ ! -f "$package" ]]; then
    printf 'missing %s\n' "$package" >&2
    exit 1
  fi
  version=$(bun -e 'const { version } = await Bun.file(Bun.argv[1]).json();
if (typeof version !== "string" || version.length === 0) throw Error("invalid fast-check version");
console.log(version);' "$package")
  printf 'fast-check=%s\n' "$version" | tee "$evidence/fast-check.txt"
  # Proof: removing this check accepted fast-check 4.8.0 in the version mismatch test.
  if [[ "$version" != "$2" ]]; then
    printf 'expected fast-check %s, found %s\n' "$2" "$version" >&2
    exit 1
  fi
fi
