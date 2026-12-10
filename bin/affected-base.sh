#!/usr/bin/env bash

affected_base() {
  local repository=$1 reference=$2 head=$3 comparison base
  if [[ $(git -C "$repository" rev-parse --is-shallow-repository) != false ]] ||
    ! comparison=$(git -C "$repository" rev-parse --verify --quiet --end-of-options "${reference}^{commit}") ||
    ! base=$(git -C "$repository" merge-base --all "$comparison" "$head") ||
    [[ $base == *$'\n'* ]]; then
    printf 'Affected checks require full Git history and one merge base for %s and %s. Fetch the comparison ref and unshallow the checkout if needed.\n' \
      "$reference" "$head" >&2
    return 64
  fi
  printf '%s\n' "$base"
}
