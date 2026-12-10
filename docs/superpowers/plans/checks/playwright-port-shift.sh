#!/usr/bin/env bash
set -euo pipefail

# A read-only check of the backend, gateway and frontend listener ports.
for ((port_shift = 300; port_shift <= 3000; port_shift += 300)); do
  # Proof: accepting the listing after ss exited 2 failed the inspection failure test.
  if ports=$(ss -ltn 2>&1); then
    :
  else
    status=$?
    printf 'ss failed to inspect listening ports (exit %s); refusing to guess port availability\n' "$status" >&2
    exit 1
  fi
  backend=":$((3100 + port_shift)) "
  gateway=":$((3200 + port_shift)) "
  frontend=":$((4200 + port_shift)) "
  # Proof: omitting each service port failed its occupied-first-candidate test.
  if [[ "$ports" =~ $backend || "$ports" =~ $gateway || "$ports" =~ $frontend ]]; then
    continue
  fi
  printf '%s\n' "$port_shift"
  exit 0
done

# Proof: returning success after exhaustion failed the all-candidates-occupied test.
printf 'no free port shift found up to 3000\n' >&2
exit 1
