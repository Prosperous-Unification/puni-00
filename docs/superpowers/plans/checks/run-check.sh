#!/usr/bin/env bash
set -euo pipefail

test "$#" -ge 2
name=$1
shift
log="$TMPDIR/evidence/$name.log"

read -r profile < "$TMPDIR/check-summary"
case "$profile" in
  vitest) pattern='Test Files|Tests  |error TS|Found [0-9]+ error|^status=' ;;
  vitest-errors) pattern='Test Files|Tests  |Errors  |error TS|Found [0-9]+ error|^status=' ;;
  vitest-nx) pattern='Test Files|Tests  | pass$| fail$|error TS|Successfully ran|Failed tasks|^status=' ;;
  bun-nx) pattern='^ *[0-9]+ (pass|fail)$|Test Files|Tests  |Successfully ran|Failed tasks|^status=' ;;
  bun) pattern='^ *[0-9]+ (pass|fail)$|^Ran |Found [0-9]+ error|error TS|^status=' ;;
  *) printf 'Unknown check summary: %s\n' "$profile" >&2; exit 2 ;;
esac

exec 3> "$log"
if "$@" >&3 2>&1 3>&-; then status=0; else status=$?; fi
# Keep the trailer on a line of its own even when a child stops mid-line.
if [[ -s "$log" ]]; then
  newlines=$(tail -c 1 -- "$log" | wc -l)
  if (( newlines == 0 )); then printf '\n' >&3; fi
fi
printf 'status=%s\n' "$status" >&3
exec 3>&-

case "$profile" in
  vitest-nx|bun) summary=$(sed 's/\x1b\[[0-9;]*m//g' "$log" | grep -aE "$pattern") ;;
  *) summary=$(grep -E "$pattern" "$log") ;;
esac
if [[ "$profile" == bun ]]; then summary=$(printf '%s' "$summary" | tr -s ' '); fi
printf '%s | %s\n' "$name" "${summary//$'\n'/ }"
