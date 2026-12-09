# Mechanical and judgment candidates in active deltas

[Additional ledger](delta-additional.tsv.gz) covers all 25,721 initially M and 21 initially J ranges across 466 active specs. Join it to the frozen inventory on file ID and both byte offsets. Column ten qualifies the disposition. The 200 adjudications include 11 unresolved claims. Another 841 locate a proposed oracle or related tagged test. The remaining 24,701 only have a contextual index. The later [HTTP review](http-contract-review.md) refines selected rows. The [initial U review](delta-contract-review.md) covers a separate population.

## Conditions for transferring live evidence

A transfer requires a unique, complete live block with matching capability path, requirement title and body, scenario title and body when present, line position and identical span bytes. Only added or modified requirements qualify. Fences cannot establish headings. The parser normalizes line endings and trailing blank lines around blocks. The 117 transfers preserve the live grade, including partial tests and two historical Gantt statements. [Parser](delta-context.mjs) · [Live readings](live-contract-additional.tsv.gz)

Of the 21 original J rows, 12 have a mechanical oracle, seven involve judgment and two restate editor configuration. For example, duplicate display numbers have a testable refusal, while choosing a non-dominated cost/quality option requires judgment. A local diagnostic trial passed five cases across three exact scenario IDs. A matching title and assertion may still miss other clauses, including preservation of state after refusal. [Address test](../../apps/wbs/be-01/src/controller/project-address-search.controller.db.test.ts) · [Diagnostic cases](../../apps/twilight-structure/twilight-burokrat/cli/src/evidence/test-reports.test.ts)

## Two predecessor contracts

- **Solver duration.** The successor makes the duration of an unestimated step zero and requires the predecessor to archive first. Restoring the old two-day assumption made the real wire-builder test return 96 units instead of zero. Historical v1 keeps its original semantics. The selected v5 schema and package-copy test have their own owners. [Archive order](../../openspec/changes/unestimated-steps-take-no-schedule-time/proposal.md) · [Selected schema](../../libs/wbs/domain/contracts/solver/solver-wire.v5.json) · [Package parity](../../libs/wbs/adapters/solver-py/tests/test_schema_copy.py)
- **CI browser budget.** Four shards and 35 minutes belonged to the predecessor. The successor uses eight shards, 55 minutes and distinct phase budgets. Restoring 35 made the production-workflow test fail its 50-minute minimum. The restored workflow passed 11 tests. This was a local workflow check. [Predecessor](../../openspec/changes/ci-browser-budget/specs/ci-browser-budget/spec.md) · [Successor](../../openspec/changes/separate-browser-setup-budget/specs/browser-validation-budget/spec.md)

The verifier accepts an optional alternate gzip ledger. Removing a row, substituting another capability’s live range or supplying an out-of-range owner each failed.

```sh
bun experiments/instruction-audit/verify-delta-context.mjs
bun test libs/wbs/domain/contracts/solver/src/build-solver-request.test.ts -t 'computes durations as Fast does'
bun test --preload ./tools/test/scratch/preload.ts tools/tool-git-hooks/src/hooks/pixels-workflow.test.ts --timeout=10000
bun test apps/twilight-structure/twilight-burokrat/cli/src/evidence/test-reports.test.ts -t '\[TEST-AXES-04[456]\]' --timeout=30000
```
