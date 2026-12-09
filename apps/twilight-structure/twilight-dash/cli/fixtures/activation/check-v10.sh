#!/usr/bin/env bash
set -euo pipefail

fixtures=$(cd -- "$(dirname -- "$0")" && pwd -P)
root=$(cd "$fixtures/../../../../../.." && pwd -P)
legacy=apps/twilight-structure/twilight-burokrat/cli
scratch=$(mktemp -d)
trap 'rm -rf -- "$scratch"' EXIT
scratch=$(cd "$scratch" && pwd -P)
output=$scratch/output

(
  cd "$fixtures"
  printf '%s  pre-relocation-activation.tar\n' "$(< archive.sha256)" | sha256sum --check --strict -
)
tar -xf "$fixtures/pre-relocation-activation.tar" -C "$scratch"
printf '%s\n' '{"compilerOptions":{"paths":{"@shared/validation":["./libs/shared/domain/validation/src/index.ts"]}}}' > "$scratch/tsconfig.json"
ln -s "$root/node_modules" "$scratch/node_modules"
mkdir -m 700 "$output"
cp "$fixtures/produce-v10.ts.in" "$scratch/$legacy/src/activation-controller/produce-v10.ts"
(
  cd "$scratch/$legacy"
  GOLDEN_OUTPUT=$output bun src/activation-controller/produce-v10.ts
)
sqlite3 "$output/fresh/activation.sqlite" .schema > "$output/activation.v10.sqlite-dump"
sqlite3 "$output/written/activation.sqlite" .dump > "$output/burokrat-written-v10.sqlite-dump"
for file in activation.v10.sqlite-dump burokrat-written-v10.sqlite-dump; do
  printf 'PRAGMA user_version=10;\n' >> "$output/$file"
done
for file in activation.v10.sqlite-dump burokrat-written-v10.sqlite-dump burokrat-written-v10.state.json; do
  cmp -- "$fixtures/$file" "$output/$file"
  sha256sum "$output/$file"
done
