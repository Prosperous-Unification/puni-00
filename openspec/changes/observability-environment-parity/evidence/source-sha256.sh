#!/usr/bin/env bash
set -euo pipefail

case "${1-}" in
  diagnosis)
    revision=682db5b6cbf4a1a6d246dcc8c3bafd8c77f07a65
    paths=(
      tools/tool-fleet/src/platform-common-resources.ts
      tools/tool-fleet/src/platform-manifests.ts
      tools/tool-fleet/src/platform.ts
      tools/tool-fleet/src/observability-workload.ts
      tools/tool-fleet/src/observability-preflight.ts
      tools/tool-fleet/src/observability-preflight-cli.ts
      infra/platform/observability/prometheus/blackbox-exporter.yaml
      infra/platform/backup/local/object-store.yaml
    )
    ;;
  image-identity)
    revision=e63541ebfee29cf7eca3749293dad8d73bbc1d73
    paths=(
      tools/tool-fleet/src/image-identity.ts
      tools/tool-fleet/src/docker-image-identity.ts
      tools/tool-fleet/src/contracts.ts
      tools/tool-fleet/src/creation-resources.ts
      tools/tool-fleet/src/k3d-creation.ts
      tools/tool-fleet/src/k3d-helper-images.ts
      tools/tool-fleet/src/k3d-lab.ts
      tools/tool-fleet/src/k3d-resource-runtime.ts
    )
    ;;
  platform)
    revision=96a0033618e8be00b551370f479ac637e58f8a1f
    paths=(
      tools/tool-fleet/src/docker-image-platform.ts
      tools/tool-fleet/src/docker-image-identity.ts
      tools/tool-fleet/src/creation-resources.ts
      tools/tool-fleet/src/k3d-creation.ts
      tools/tool-fleet/src/k3d-resource-runtime.ts
    )
    ;;
  *) printf 'Usage: %s {diagnosis|image-identity|platform}\n' "$0" >&2; exit 2 ;;
esac

for path in "${paths[@]}"; do
  digest=$(git cat-file blob "$revision:$path" | sha256sum)
  printf '%s  %s\n' "${digest%% *}" "$path"
done
