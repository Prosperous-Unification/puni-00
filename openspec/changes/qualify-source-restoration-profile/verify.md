# Verification

## Scope and identity

Worktree /home/df/.codex/worktrees/5965/puni-00 on base75d2662099d64af64602d783b28d6a2a9612ebfd. Bun1.4.4 at /tmp/puni-leaf-delivery-bin/bun. Dependency symlink reuses identical bun.lock SHA256983e79b374f112b2be6971188d9ad3e8cdfec29f50c0340fa23b62dafc28c9c6. Private evidence: /tmp/puni-945-profile-proof. No commit, push, live host run or gate invocation by this implementer.

The selector is PUNI_SOURCE_RESTORATION_PROFILE=source-qualification-trial-v1. Absence preserves standard timing. It is explicit trial configuration, not authenticated host qualification. The separate qualification CLI owner was notified and currently refuses ambient use of this variable until authorized profile-aware receipts exist. No default CI/host launcher sets it here.

## Local checks

- Baseline: bun test tools/tool-remote-scripts/src/lib/participant-restoration-profile.test.ts tools/tool-remote-scripts/src/lib/dependency-source-restoration-parent.test.ts —22 passed,160 assertions (baseline.log).
- New TDD: same profile test plus source-restoration-trial.test.ts —10 passed,7 failed,130 assertions on the original implementation (red-final.log). Failures cover the requested trial bounds, malformed selectors, hardcoded source operation duration and parent/child environment mismatch.
- Final: bun test tools/tool-remote-scripts/src/lib/source-restoration-trial.test.ts tools/tool-remote-scripts/src/lib/participant-restoration-profile.test.ts tools/tool-remote-scripts/src/lib/dependency-source-restoration-parent.test.ts —33 passed,0 failed,208 assertions (final-tests.log). Includes all original23/eight tiny ownership cases, actual parent registration and child/AbortSignal budgets, original process/EOF custody cases, real model/fixture preparation-boundary probes for default/trial/policy, and direct parent/fixture malformed-selector entry.
- bun node_modules/.bin/tsc --build --force tools/tool-remote-scripts/tsconfig.json —exit0 (typecheck-final.log).
- Changed-file ESLint, Prettier check, openspec validate qualify-source-restoration-profile --strict and git diff --check —all exit0 (checks.json and named logs).

The origin probes retain the actual model and fixture, with explicit preparation/factory dependencies modeled to inspect the passed deadline and stop before authority or network effects. Parent probes run the actual copied parent against original tiny Bun children and the real owned byte-peer creation. These prove plumbing/origins, not live full restoration capacity.

## R5 observations

Four isolated fault classes were restored after assertion RED:

| Fault                                                         | Owning observation                                                                                                                       |
| ------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------- |
| Omit closed selector refusal                                  | Actual malformed parent and fixture entries crossed the acquisition dependency; selector-red-corrected.log/json                          |
| Restore hardcoded300000 in original fixture preparation       | Source-trial origin failed with the actual preparation-boundary wrong-deadline error; faults/source-operation.log                        |
| Omit child environment normalization                          | Both default and trial parent/child pinning failed after peer acquisition substituted the ambient selector; faults/child-propagation.log |
| Re-read ambient selector instead of retained module selection | Same original-child pinning negatives failed; faults/selector-snapshot.log                                                               |

Fault receipts and restored-source hashes are in faults/receipts.json and faults/restored.json. The first combined selector-fault run had a bad fixture dependency mock, so it earns only parent credit; the corrected selector-red-corrected.json supersedes that row for both-entry proof. Healthy33 ran after correction and restoration. Adjacent Proof comments name the observed faults. Product observers/timers remain byte-identical to base; final manifest records their hashes.

## Failed setup and repaired checks

The first origin-test rewrite mishandled a literal regex end anchor in JavaScript replacement text, causing syntax errors (red.log/red-corrected.log). It was rebuilt from baseline using a literal replacement callback; red-final.log has no setup error and is the TDD evidence. The added direct-fixture negative initially omitted a required export from its byte-transport dependency mock; green-expanded.log records32 passes/one setup failure. Correcting that mock produced33 passes before rerunning the selector fault. Initial TypeScript environment-index types and lint import/template/delete complaints were fixed, then fresh checks passed. None of these setup failures is counted as product refusal proof.

## Named h4claw validation

The default-profile ready and admission parents failed at the original gateway
restoration phase on the #1083 tree, at 269.22 and 269.82 seconds. A separate
scratch trace observed the original backend observer refuse with 22.70 seconds
left at its existing 40-second admission reserve.

The private scratch timing trial passed ready and admission in 395.62 and
404.47 seconds at the explicit larger source allocation. The committed profile
implementation at `67b7a27024c4aabf80f3aa5314420ceaf36b2a6a` then passed the
h4claw admission parent with the selector in 412.68 seconds. The original child
passed 599 assertions and delivered exit 0, a null signal and both EOF joins.
The parent passed seven assertions. These runs used private scratch and the
host lock with the existing product deadlines and observer limits. Whole-leaf
timing and the supported gate's 480-minute envelope remain open in #945.
