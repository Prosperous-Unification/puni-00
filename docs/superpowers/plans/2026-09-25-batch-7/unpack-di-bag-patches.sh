#!/usr/bin/env bash
set -euo pipefail
destination=${1:?Usage: unpack-di-bag-patches.sh EXISTING_DIRECTORY}
bundle="$(dirname -- "$0")/140-3-di-bag-patches.tar.gz"
# Proof: replay changes one patch while preserving all 176 member names and valid gzip/tar data.
printf '%s  %s\n' 'c291925f1404cc55f987f757c673dbb7b4a01379a1a904c94da26d50fc3ae3d0' "$bundle" | sha256sum --check --quiet
tar -xzf "$bundle" -C "$destination"
