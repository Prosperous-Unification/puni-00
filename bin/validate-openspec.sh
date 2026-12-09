#!/bin/bash
set -euo pipefail

if (( $# > 1 )); then
  echo 'Usage: bin/validate-openspec.sh [report-file]' >&2
  exit 64
fi
if (( $# )); then
  report=$1
else
  report=$(mktemp)
  trap 'rm -f -- "$report"' EXIT
fi

./node_modules/.bin/openspec validate --all --json | tee "$report"
# Proof: a failed item under a passing summary reached Nx and passed both CI jobs.
# Proof: replacing a valid change with a second copy of another, dropping its ID, or moving
# a pass between byType totals all left the earlier production gate green.
jq -s -e 'length == 1 and (.[0] |
  . as $report |
  (.items | type == "array" and length > 0 and all(.[];
    .valid == true and (.id | type == "string" and length > 0) and
    (.type == "change" or .type == "spec"))) and
  ((.items | unique_by([.type, .id]) | length) == (.items | length)) and
  all("change", "spec"; . as $kind |
    ($report.items | map(select(.type == $kind)) | length) as $count |
    $report.summary.byType[$kind] | .items == $count and .passed == $count and .failed == 0) and
  (.summary.totals.items == (.items | length)) and
  (.summary.totals.passed == .summary.totals.items) and
  (.summary.totals.failed == 0)
)' "$report" >/dev/null
