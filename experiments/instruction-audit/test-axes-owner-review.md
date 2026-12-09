# Which test-axes claims have executable witnesses?

At `646f8bdd`, 570 ranges in this active delta had only an index entry. All were initially labeled M. They cover 339 requirement statements, 133 triggers or setup conditions, 81 expected branches and 17 scenario headings. The new ledger attaches each byte range to its native requirement, source owner and evidence grade. [Exact ranges](test-axes-indexed-ranges.tsv.gz) · [Scope of each of the 50 owners](test-axes-owner-readings.tsv)

| Evidence for the complete range                                       | Ranges |
| --------------------------------------------------------------------- | -----: |
| Freshly asserted example or implemented and observed                  |     33 |
| Freshly exercised setup or action                                     |     39 |
| Direct reading of executable behavior, without a rerun of that clause |      8 |
| Scenario identity verified by OpenSpec                                |     17 |
| Previously established complete case-specific reading                 |     30 |

The remaining 443 retain partial grades. They include design choices, proposed inputs and outcomes, checked facets, earlier readings and clauses for which only the implementation boundary was located. The ledger records the previous grade on all 86 overlapping case reviews. A setup row establishes what was exercised. A native scenario name records parser behavior. Neither establishes that the whole user-facing feature works. [Earlier case-specific readings](scenario-predicate-ranges.tsv.gz)

**Classification.** The shared classifier consumes evidence about declared membership. Its callers provide policy, Playwright configuration and frontend Node-suite membership. The delta now retains those authorities, its first-match order, the additive rollout constraint and the open naming decision. It links the executable suffix rules. This removed 2,603 bytes. In disposable copies, removing Conformance caused three failures, removing the database suffix caused one, and defaulting an unmatched file to Unit caused one. Restoring the classifier passed all five cases. The production collection test also named the target, foreign Conformance file and both levels when the API selector admitted that file. [Delta requirement](../../openspec/changes/test-axes/specs/test-axes/spec.md#requirement-every-test-resolves-to-exactly-one-level) · [Classifier](../../libs/shared/domain/test-levels/src/index.ts) · [Collection tests](../../tools/tool-devsync/src/test-levels.test.ts)

**Provenance and authority.** Registered tests rejected a candidate that erased an identifier retirement, omitted the external bootstrap, substituted Git objects or removed an adopted scenario. The Manual inspector reported the overdue scenario and the exact review date. The Browser fixture retained failed, skipped and unobserved rows. The Performance source inspector exposed the nested module owner while reporting unresolved level and absent authentication. Those cases provide no general authorization to certify coverage or substitute other CLI operands. The deployment of a real performance stack, every capability’s delivery-to-store chain, the sufficiency of a Manual disposition and all cross-level policies remain outside the observed results. [Case names and counts](test-axes-case-runs.json)

Pinned Bun 1.4.4 passed 49 selected cases with 387 assertions. OpenSpec 1.14.3 preserved all 50 requirement names and all 158 complete scenario names and bodies against the preceding audit snapshot `d683727`. Only the level-selection requirement text changed. Ordinary validation passed with 31 warnings, and strict validation exited one on the same 31 warnings at both revisions. No hosted gate was run.

Run `python3 experiments/instruction-audit/test-axes-review.py` to check the original byte joins and native scenario identities. With the pinned Bun on PATH, append `--tests` to repeat the registered cases and the three classifier faults. [Verifier](test-axes-review.py)
