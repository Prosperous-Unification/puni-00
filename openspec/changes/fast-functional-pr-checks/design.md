## Fast PR feedback

Use the current synthetic merge identity resolver and frozen Bun install. Reuse existing mounted Work Package operations and real Chromium Work Package open/import and scoped Step settings scenarios. Execute the existing repository checks for formatting, secrets, migration SQL and OpenSpec. The fast check is an independent, stable result and reports its executed coverage.

## Manual complete affected validation

A dispatch may supply a complete validated ancestor SHA distinct from the checked-out candidate. The existing CI scope and partitions consume this range. A manual affected run uses each selected module's complete tests, lint, typecheck and build. Its applicable browser shards use the same range. The ordinary manual full run still uses the full repository gate. The operator advances the base only after both required integration checks succeed on the exact candidate.

## Rollout

First publish the new check alongside the required gate and browser checks. Verify actual hosted execution and failure handling. Then update branch requirements for ordinary merges while keeping complete affected and full repository validation available. Record the ruleset change and rollback command in verification evidence.

## Priority execution

p10 is the always-run lane and reports the functional smoke and fast repository checks. p20 runs whole-module validation across the immutable affected range. p30 runs all existing workspace, browser and integration partitions once each day. The priority levels are cumulative. Ordinary PRs can use p10 alone after the staged cutover. Main pushes retain full validation because their exact push checks authorize Kubernetes release candidates. Merge-queue candidates and manual full runs keep the existing complete integration gate.

Enable p10-only routine runs with the `PUNI_CI_P10_ONLY` repository variable only after the hosted p10 check is green, its exact context is required and old required checks have been retired. Rollback restores both old required contexts and re-enables integration runs.
