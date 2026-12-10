#!/usr/bin/env bash
set -euo pipefail

test "$#" -eq 2
log="$TMPDIR/evidence/$1.log"
test -f "$log"
last=$(tail -n 1 -- "$log")
test "$last" = "status=$2"
