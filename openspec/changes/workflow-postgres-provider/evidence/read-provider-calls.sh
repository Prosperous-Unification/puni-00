#!/usr/bin/env bash
set -euo pipefail
cd -- "$(dirname -- "$0")"
packet=provider-acceptance-inventory-v3.json.gz
# Proof: a valid gzip adding an unpublished method fails before it can print a view.
jq -er --arg packet "$packet" 'select(.file == $packet) | "\(.sha256)  \(.file)"' inventory-manifest.json |
  sha256sum --check --quiet >&2
gzip -cd -- "$packet" | jq -ce '
  .methods[] | {
    operation: (.port + "." + .method), declaration: {path, line},
    shared: (.directSharedCalls | length),
    examples: (.directSharedCalls[:2] | map({path, line})),
    ordinary: (.directOrdinaryTestCalls | length)
  }'
