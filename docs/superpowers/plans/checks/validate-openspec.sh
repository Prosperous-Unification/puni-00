#!/usr/bin/env bash
set -euo pipefail

report=${1:?report path required}
OPENSPEC_TELEMETRY=0 bunx @fission-ai/openspec@1.12.0 validate --all --json | tee -- "$report"
jq -s -e -f bin/openspec-validation.jq "$report" >/dev/null
