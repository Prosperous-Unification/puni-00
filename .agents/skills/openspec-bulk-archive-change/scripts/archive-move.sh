#!/usr/bin/env bash
set -eu

if [[ $# != 2 || ! -d $1 || ! -d $2 ]]; then
  echo 'Usage: archive-move.sh <existing changeRoot> <existing planningHome.changesDir>' >&2
  exit 1
fi
change=${1%/}
changes=${2%/}
# Proof: the published command moved the fixture from the local store into the selected external store.
if [[ ! $change/.. -ef $changes || -L $change ]]; then
  printf 'Change %s is not a directory directly in the selected store %s\n' "$change" "$changes" >&2
  exit 1
fi
name=${change##*/}
if [[ -z $name || $name == . || $name == .. || $name == archive ]]; then
  printf 'Invalid change directory: %s\n' "$change" >&2
  exit 1
fi
if [[ ! $name =~ ^[0-9]{4}-[0-9]{2}-[0-9]{2}- ]]; then
  day=$(date +%F)
  name="$day-$name"
fi

archive="$changes/archive"
target="$archive/$name"
mkdir -p -- "$archive"
# Proof: a silent no-clobber skip plus a concurrent removal falsely reported the existing target as ours.
if ! moved=$(mv -vnT -- "$change" "$target") || [[ -z $moved || -e $change || -L $change || ! -d $target ]]; then
  printf 'Could not archive %s at %s\n' "$change" "$target" >&2
  exit 1
fi
printf '%s\n' "$target"
