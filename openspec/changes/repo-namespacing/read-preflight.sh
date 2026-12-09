#!/usr/bin/env bash
set -euo pipefail
repo=$(git -C "$(dirname -- "$0")" rev-parse --show-toplevel)
cd -- "$repo"
snapshot=6ca89944d37ee1bdaed7f7290df0fc4272847d81
export LC_ALL=C
if [[ $# != 1 ]]; then echo "Expected one preflight section." >&2; exit 2; fi
case "$1" in
  configs|reads)
    scratch=$(mktemp -d)
    trap 'rm -rf -- "$scratch"' EXIT
    inputs=(':(glob)apps/**/project.json' ':(glob)libs/**/project.json' ':(glob)tools/**/project.json')
    if [[ $1 == configs ]]; then
      inputs+=(':(glob)apps/**/tsconfig*.json' ':(glob)libs/**/tsconfig*.json')
    else
      inputs+=(':(glob)apps/**/src/**/*.test.ts' ':(glob)libs/**/src/**/*.test.ts' ':(glob)tools/**/src/**/*.test.ts')
    fi
    git archive "$snapshot" -- "${inputs[@]}" | tar -x -C "$scratch"
    bun openspec/changes/repo-namespacing/read-snapshot.ts "$1" "$scratch"
    ;;
  projects)
    git ls-tree -r --name-only "$snapshot" -- apps libs tools |
      awk '/\/project\.json$/ { print }' |
      while IFS= read -r manifest; do
        git cat-file blob "$snapshot:$manifest" |
          jq -er --arg root "${manifest%/project.json}" '[$root, .name, (.tags | join(","))] | @tsv'
      done
    ;;
  tokens)
    git grep -IlE '(apps|libs)/|PROJECT_GROUPS' "$snapshot" -- . \
      ':(exclude)docs/**' ':(exclude)openspec/**' ':(exclude).superpowers/**' ':(exclude)notes/**' |
      cut -d: -f2- | sort
    ;;
  documents)
    git grep -IlE '(^|[^[:alnum:]_])(apps|libs)/(be-01|fe-01|gw-01|mcp-01|auth|config|conformance|contracts|core|domain|observability|realtime|runtime-portable|solver-py|store-memory|store-sqlite|validation)(/|\b)' \
      "$snapshot" -- ':(glob)docs/**/*.md' | cut -d: -f2- | sort
    ;;
  selectors)
    git grep -InP '(?:nx\s+run\s+|(?:-p|--projects=)\s*)(?:be-01|fe-01|gw-01|mcp-01|auth|config|conformance|contracts|solver-supervisor-protocol|core|domain|observability|realtime|runtime-portable|solver-py|store-memory|store-sqlite|validation)\b' \
      "$snapshot" -- package.json bin .github tools apps libs ':(exclude)*.md' | cut -d: -f2-
    ;;
  targets)
    git grep -InP '(?:be-01|fe-01|gw-01|mcp-01|auth|config|conformance|contracts|solver-supervisor-protocol|core|domain|observability|realtime|runtime-portable|solver-py|store-memory|store-sqlite|validation):(?:serve|serve-local-solver|e2e|e2e-packaged|solver-image-smoke|setup-macos|test(?::(?:unit|store|conformance))?|lint(?::fast)?|typecheck|build|deploy|push)\b' \
      "$snapshot" -- package.json bin .github tools apps libs ':(exclude)*.md' | cut -d: -f2-
    ;;
  aliases)
    git cat-file blob "$snapshot:tsconfig.base.json" | jq -er '.compilerOptions.paths | keys[]'
    ;;
  migrations)
    git ls-tree -r --format='%(objectname)%x09%(path)' \
      2f0b426ab5af66d685e939959cc052a5cf9d2253:apps/wbs/be-01/drizzle
    ;;
  *)
    echo 'Expected projects, tokens, configs, documents, selectors, targets, reads, aliases or migrations.' >&2
    exit 2
    ;;
esac
