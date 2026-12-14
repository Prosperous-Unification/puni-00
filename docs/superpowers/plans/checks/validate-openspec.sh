#!/usr/bin/env bash
set -euo pipefail

report=${1:?report path or --evidence label required}
totals=
if [[ "$report" == --evidence ]]; then
  label=${2:?evidence label required}
  totals=${3:-}
  if [[ ! "$label" =~ ^[a-z0-9]+(-[a-z0-9]+)*$ ||
        ( $# -ne 2 && ( $# -ne 3 || "$totals" != --totals ) ) ]]; then
    printf 'Usage: validate-openspec.sh --evidence LABEL [--totals]\n' >&2
    exit 2
  fi
  evidence="${TMPDIR:?evidence scratch directory required}/evidence"
  mkdir -p -- "$evidence"
  report=$(mktemp "$evidence/openspec-$label.XXXXXX.json")
fi
OPENSPEC_TELEMETRY=0 bunx @fission-ai/openspec@1.12.0 validate --all --json | tee -- "$report"
jq -s -e -f bin/openspec-validation.jq "$report" >/dev/null
if [[ "$totals" == --totals ]]; then
  jq -c '.summary.totals' "$report"
fi
