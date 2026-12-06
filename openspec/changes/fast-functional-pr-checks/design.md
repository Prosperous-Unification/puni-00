## Fast PR feedback

Use the current synthetic merge identity resolver and frozen Bun install. Reuse existing mounted Work Package operations and real Chromium Work Package open/import and scoped Step settings scenarios. Execute the existing repository checks for formatting, secrets, migration SQL and OpenSpec. The fast check is an independent, stable result and reports its executed coverage.

## Manual complete affected validation

A dispatch may supply a complete validated ancestor SHA distinct from the checked-out candidate. The existing CI scope and partitions consume this range. A manual affected run uses each selected module's complete tests, lint, typecheck and build. Its applicable browser shards use the same range. The ordinary manual full run still uses the full repository gate. The operator advances the base only after both required integration checks succeed on the exact candidate.

## Rollout

First publish the new check alongside the required gate and browser checks. Verify actual hosted execution and failure handling. Then update branch requirements for ordinary merges while keeping complete affected and full repository validation available. Record the ruleset change and rollback command in verification evidence.

## Priority execution

p10 is the always-run lane and reports the functional smoke and fast repository checks. p20 runs whole-module validation across the immutable affected range. p30 runs all existing workspace, browser and integration partitions once each day. The priority levels are cumulative. Ordinary PRs can use p10 alone after the staged cutover. Main pushes retain full validation because their exact push checks authorize Kubernetes release candidates. Merge-queue candidates and manual full runs keep the existing complete integration gate.

Enable p10-only routine runs with the `PUNI_CI_P10_ONLY` repository variable only after the hosted p10 check is green, its exact context is required and old required checks have been retired. Rollback restores both old required contexts and re-enables integration runs.

## Uncouple routine main feedback from full release qualification

Stage an explicit full-run identity ahead of changing main-push routing. Scheduled and explicitly dispatched p30 runs use a fixed title. Their affirmative job requires the default branch, complete selected mode and successful repository and browser reducers. The job does not appear as passing evidence for PR, push or p20. Keep per-push corpus version validation in p10 because a full run at a later revision sees a different comparison range.

Compose and Kubernetes release readers must admit the exact workflow, repository, main branch, immutable SHA and complete p30 evidence from the selected execution. An eligible newer pending or failing full run cannot be masked by an older success. Preserve valid historical full-push evidence for established release descriptors. Limit routine main pushes to p10 only after the supported release consumers and hosted full-run proof are in place. Keep manual complete affected and daily full integrations independently available.

## Affected smoke

Routine p10 uses the PR synthetic merge’s first parent, push-before SHA, or merge-group base and head. Manual p20 validates its immutable ancestor and runs full smoke as an integration prerequisite, including on tooling-only ranges. Its integration jobs still run only the Nx-affected modules. Full p30 executes all smoke targets. Project each smoke target with its Nx task prerequisites separately before computing affected projects, so unrelated validation targets cannot widen the smoke selection. A deletion or rename selects all smoke targets because the candidate graph cannot prove the former consumers, even when another changed path selects a narrower cohort. Selection and execution share a required process that awaits each Nx target exit. Keep repository and corpus checks independent. A confirmed empty selection is a supported comparison for which Nx proves zero affected smoke targets. It fails the required context, including for routine prose-only changes. Missing former ownership triggers full smoke as described above. The full p30 run validates its own checkout and supplies no substitute verdict for a failed PR.
