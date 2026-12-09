# Scenario IDs in specifications and test declarations

At baseline `646f8bdd`, 20 live specifications and 466 active deltas contained 6,676 scenario headings. The repository’s CommonMark extractor found 274 live and 6,402 delta headings. Three live and 219 delta headings carried explicit IDs, all unique. The 6,454 other headings have no ID for this comparison. [Heading parser](../../apps/twilight-structure/twilight-burokrat/cli/src/rules/scenario-headings.ts) · [Identifier grammar](../../tools/tool-devsync/src/test-levels.ts)

Of the 222 identified headings, 83 occur only in literal runner titles, 18 in both literal and interpolated titles, and 10 only in interpolation fragments. The remaining 111 have no direct match. Across 2,371 tracked test files, the scanner found 299 literal declarations and 78 interpolated declarations. It resolves imported runner calls and their literal `each` registration, ignoring fixture text and shadowed names. Runtime-generated titles, uncited tests and further runner methods require other evidence. [Source/line ledger](scenario-citations.tsv.gz) · [Scanner](scenario-citations.mjs)

The original inventory reported seven matched IDs. Its directory filter excluded 29 production tests under Burokrat’s `src/evidence`, and its call filter omitted a real `test.each` pair testing duplicate case identities with equal and conflicting outcomes. Restoring the directory filter made ledger verification exit one. A title locates a case but cannot establish its assertions. [Duplicate-case regression](../../apps/twilight-structure/twilight-burokrat/cli/src/evidence/test-reports.test.ts)

## Assertions on active test-axes and Browser policy deltas

The review joins 382 original M ranges to 118 scenario IDs, including requirements for four shared Unit runners. Test-axes contributes 352 ranges and Browser policy preview 30. There are 85 whole predicates, 109 checked facets, 128 exercised input examples, one contradicted predicate, 39 structural rows and 20 unresolved ranges. The owners ledger pins declarations and actual Bun expectations in 25 test files. Each fixture or facet applies only to the named example. An observed refusal may leave the order of internal reads unknown. The unexecuted mounted-cell browser performance case carries no outcome credit here. [Range ledger](scenario-predicate-ranges.tsv.gz) · [Exact assertions and their scope](scenario-predicate-owners.tsv) · [Verifier](scenario-predicate-verify.mjs)

Pinned Bun passed 897 tagged cases and 40 shared runner cases offline, with 5,395 expectations. The receipt binds each file’s passing names and assertion count. For example, the Browser T2 partition checks sorted case records, malformed, inactive, missing and valid citations, the complete ledger and the digest. Disabling only the declared JUnit output-path equality made all four shared projects’ wrong-path tests fail because the verifier accepted the changed paths. [Run receipts](scenario-predicate-runs.json) · [Browser assertions](../../apps/twilight-structure/twilight-burokrat/cli/src/evidence/browser-t2.test.ts) · [Report-identity owner](../../tools/tool-devsync/src/test-levels.ts)

The initial shared-failures run recorded 21 named real cases. Its delta still specified twenty. Four projects now share the collection, stale-report, refusal and legacy-runner contract while keeping each target and its scenarios identifiable. The edit removes 1,690 bytes and preserves all requirement headings and all 158 scenario headings. Ordinary OpenSpec validation passed. Strict validation exited one at both revisions on length warnings, down from 35 to 31 with no new issues. [Active source](../../openspec/changes/test-axes/specs/test-axes/spec.md) · [Named case comparison](../../tools/tool-devsync/src/shared-failures-level.test.ts)

```sh
bun experiments/instruction-audit/scenario-predicate-verify.mjs
python3 experiments/instruction-audit/scenario-predicate-replay.py quick --bun "$(command -v bun)"
python3 experiments/instruction-audit/scenario-predicate-replay.py fault --bun "$(command -v bun)"
```

Use `all` for the complete 25-file replay. The runner checks Bun 1.4.4, fetches the pinned Git tree locally and uses installed dependencies. It needs working local subprocess pipes for the installed CLI cases.

## Live project assignment reads

The three direct production-path tests passed with 18 assertions. The two SQLite tests populate 41 projects, replay the queries issued by the actual service on the migrated fixture and inspect their query plans. The memory test checks the returned person IDs and names of two separately assigned projects. In an isolated checkout, removing the work-item predicate made scenario 002 fail on 40 materialized rows against a limit of one. The earlier archive records separate tree-query and memory-filter faults, including one that returned another project’s person. [SQLite tests](../../libs/wbs/adapters/store-sqlite/src/assignment-scope.db.test.ts) · [Memory test](../../libs/wbs/application/core/src/module/work-item/work-item.resource.test.ts) · [Archived fault observations](../../openspec/changes/archive/2026-09-08-project-assignment-reads/verify.md)

The live spec’s three scenario bodies shed 141 bytes of repeated wording. Its requirement text retains assigned fields, project isolation, forbidden scans, the indexed key, the bound on query parameters and subset compatibility. The examples still require indexed searches and undo. All requirement and scenario headings match the baseline byte for byte. The three scenario tests and two identifier-consumer tests passed together after the edit, and strict OpenSpec validation returned valid with zero issues. [Live specification](../../openspec/specs/project-assignment-reads/spec.md) · [Scenario allocation journal](../../openspec/scenario-allocations.json)

```sh
bun experiments/instruction-audit/scenario-citations.mjs --verify
bun test --test-name-pattern 'PROJECT-ASSIGNMENT-READS-|leaves no scenario without an identifier|allocates the identifiers once and in order' libs/wbs/adapters/store-sqlite/src/assignment-scope.db.test.ts libs/wbs/application/core/src/module/work-item/work-item.resource.test.ts tools/tool-devsync/src/test-levels.test.ts
bun test --test-name-pattern 'TEST-AXES-086' apps/twilight-structure/twilight-burokrat/cli/src/architecture-level.test.ts
bun node_modules/@fission-ai/openspec/bin/openspec.js validate project-assignment-reads --type spec --strict --json
```
