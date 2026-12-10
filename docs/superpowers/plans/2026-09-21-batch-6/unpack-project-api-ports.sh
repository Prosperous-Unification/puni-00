#!/usr/bin/env bash
set -euo pipefail
destination=${1:?Usage: unpack-project-api-ports.sh EXISTING_DIRECTORY}
bundle="$(dirname -- "$0")/050-7-h-project-api-ports-fixtures.tar.gz"
# Repacking all 23 names after altering the markers editor fails before destination writes.
printf '%s  %s\n' '10a29299a27c982a8fe90306a6af63a0990c343653c51cefbeef3ad60e566e51' "$bundle" | sha256sum --check --quiet
tar -xzf "$bundle" -C "$destination"
