# WBS 090/100 local diagnostic inventory

The October 2026 survey of candidate `a478c109d13233ffb61df874adf90c23fc583e75` found 42 debt findings and ten unevaluated rules. The global verdict refused certification. The latest WBS readings available to the survey were revision 12, with 090 and 100 both blocked by proxy and certification prerequisite 030.6 outstanding. The [full verdict](evidence/candidate-a478c109/full.stdout.txt) and [WBS observations](evidence/candidate-74ce3c8b/live-wbs.json) retain the evidence.

## Candidate, tool and policy

The survey ran the source CLI against the candidate from checkout `84b98a87b9b0185c41d29306ca18f1ddce40be67`, using the first survey’s frozen runtime modules. The [identity record](evidence/candidate-a478c109/identity.json) identifies the tool, lockfile, compiler and policy digests. The [diagnostic policy](evidence/candidate-a478c109/diagnostic-policy.json.txt) lists the observed selectors and limits. Adoption stayed empty.

The earlier [74ce3c8b survey](evidence/candidate-74ce3c8b/verify.md.txt) and [a61ce440 survey](evidence/candidate-a61ce440/verify.md.txt) retain their original records. The reported review of `394d7d964d92ea566a4621fd713cc4dcd263cbca` preceded the final rerun. The [original final survey](https://github.com/Prosperous-Unification/puni-00/blob/704749c18acb87a862f2a7bfaac6fce4b852051d/openspec/changes/wbs-burokrat-evaluation/verify.md) preserves its full historical narrative.

## Commands and outcome

The [full invocation](evidence/candidate-a478c109/full.command.json) exited 1. The [rule inventory](evidence/candidate-a478c109/inventory.json) records findings, clean evaluations and prerequisite refusals. F7 and MOD-LAYOUT reported debt with exit 0. The [candidate directory](evidence/candidate-a478c109) contains the eight individual invocations and their stdout and stderr.

## Projection meaning and follow-up

[090](evidence/candidate-a478c109/wbs-090.json) covers the backend apps and WBS/shared libraries. [100](evidence/candidate-a478c109/wbs-100.json) covers the frontend, WBS domain and shared libraries. Their scopes overlap. Both retain the global refusal and all ten unevaluated rules. The [executable comparison](/tools/tool-devsync/src/wbs-survey-evidence.test.ts) checks each projection against the raw verdict.

The recorded follow-ups cover the TanStack type boundary, website binary classification, reviewed performance configuration, competing leaf-status specs, module layout and over-ceiling source files. The test-axes ledgers and obligations without dedicated evaluation remain open. The [import-preparation extraction](evidence/import-values-boundary/README.md) records its separate focused checks and pending hosted proof.

## Validation and limits

The [OpenSpec run](evidence/candidate-a478c109/openspec-validate.stdout.txt) passed 185 items. The [historical checker](evidence/candidate-a478c109/check-evidence.py.txt) records which runtime identities and outputs it inspected. Application tests, browser measurements, the host gate, activation and deployment were outside this diagnostic. Release acceptance and certification remained open.
