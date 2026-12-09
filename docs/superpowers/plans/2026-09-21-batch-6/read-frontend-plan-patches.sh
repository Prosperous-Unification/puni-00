#!/usr/bin/env bash
set -euo pipefail
packet=${1:?packet path required}
destination=${2:?existing extraction directory required}
case "${packet##*/}" in
  050-7-f2-delivery-call-sites.md) digest=ec638e717c0f772b2527423aa737a81aea1aec44304140ee3f03de890f9663fc ;;
  050-7-g-project-prerequisites.md) digest=c68a4358a192434fc03d05b25d2a7bafb973fa269cd03d4d731d9c4a4706d683 ;;
  050-7-i-session-runtime.md) digest=db1982e63b9ea6543f7517ff543544a5f633f7b08d9e43474fb9547207bb906f ;;
  050-7-e2a-hmr-amendment.md) digest=e48001c841a8ea32a03c56b3e5bb0db153dbd3258d9692429c65ecc8ff6cf418 ;;
  050-7-f1-theme-hook-model.md) digest=194999904b428a5dfceb6c19065814533560d1e647fe477e8cba393665f61fd4 ;;
  050-7-j-project-runtime.md) digest=4b870d04162cebcf87c91cb17c262b8d3c21570e275c7cf5fdfa5fd784c4bf34 ;;
  050-7-k-log-out.md) digest=e821b664a583ca2c32a716cca45dd634886e84c822d04ab6d6238edfca9c689d ;;
  050-7-l-isolated-checks-and-architecture.md) digest=8c571f80b124c36392df94928ef4715bdde33d6a9957cf527a067398a4ed92b6 ;;
  050-7-m-project-replacement.md) digest=17806814f3dd75544d07f1a1c776170c8f276c9fe024a76c24936f863173cbd0 ;;
  140-1-2-report-libraries-migration.md) digest=75632d80d0d428dc5925839f7fdcb7dab8964ba8db75d2e2415232dff4aed887 ;;
  suite-directory-move.md) digest=5b7afb5363fa426856cac80850a1a3632871e49dfd496397dcabec3d205f11d9 ;;
  *) echo 'Unknown frontend patch packet' >&2; exit 2 ;;
esac
case "${packet##*/}:${3:-}" in
  suite-directory-move.md:suite-inputs) members=() ;; # This rehearsal consumes every member together.
  suite-directory-move.md:*) echo 'Unknown suite move fixture group' >&2; exit 2 ;;
  *:patches|*:mutations) members=("$3") ;;
  050-7-e2a-hmr-amendment.md:flat-patches) members=(--strip-components=1 patches) ;;
  050-7-j-project-runtime.md:editors) members=(suites-over-client.ts table-regions.ts) ;;
  *) echo 'Unknown packet fixture group' >&2; exit 2 ;;
esac
bundle="${packet%.md}-patches.tar.gz"
# Proof: substituting n2 for n1 kept all 35 fault filenames. Without the digest check the retry test received exit 0.
printf '%s  %s\n' "$digest" "$bundle" | sha256sum --check --quiet
# Read only the requested stage. Replacing its named files keeps retries applicable.
tar -xzf "$bundle" -C "$destination" "${members[@]}"
