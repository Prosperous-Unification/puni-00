# Command authority checkpoint

Worktree: /tmp/puni-cross-command-authority; branch feat/cross-project-command-authority; implementation base dd7456145. No Git metadata mutations, commits, pushes, WBS or OpenSpec edits. WorkItemService and the other workers' new files were not edited. This report freezes only the first ordered command-admission slice for root commit and independent Astra review.

## Implemented

- Required CommandCaller/CommandAccess port, principal-based authenticated runner entrypoints, actor/credential derivation inside the runner, explicit legacy wrappers and current legacy-activation refusal.
- SqliteCommandAccess uses the real composed SqliteOrganizationAccess on the process writer. Original verified delegation, binding, authentication and organization-operation evidence is passed intact. It preserves credential-rule refusal fields, compares expected kind/organization/identity, and returns fresh role/access. The redundant current-user equality is identified as defensive redundancy beside the comparison.
- Current resolution occurs inside the existing UoW before project recovery audit, cross-reference checks, fan-out capture, service-graph construction, prelude, compensation or mutation. Authority refusals remain whole-request outcomes; HTTP mappers preserve their typed bodies. Core and mounted app runner constructions both receive the required same commandAccess instance.
- Boot builds browser/organization authority before services, on source.db with the same clock/cookie verifier/revocation reader; auth-dependent native browser verification is attached after services exist. There is no mutable resolver slot, new SQLite connection, nested public UoW, account-store widening or generic Scope authority field.
- Required direct step recovery boundary resolves the principal in its existing transaction and passes fresh access to add/rename/removal operations. Direct admitted project and bare-step wrappers do the same. Calendar-marker callers received the mechanical signature/fresh-access propagation required by the shared recovery boundary; their legacy routing policy is retained.
- Repair discards directly through the fresh repair scope journal; it builds no service graph and receives no broadcaster capability.
- Explicit localCommandAccess fixtures supply local-only tests. They are never a production default. Required caller/type fixtures were updated, including SQLite consumers and portable composition.

## Fresh verification

| Check                                                                                                                    | Outcome                                                                                                | Evidence                                                                     |
| ------------------------------------------------------------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------ | ---------------------------------------------------------------------------- |
| Core command, module, composition, transaction boundary, HTTP step/project/work-item/marker and admission tests          | 191 passed                                                                                             | /tmp/command-final-core-tests.log                                            |
| Mounted current-authority + command/directory/step/replay/context/fan-out regressions and backend command service tests  | 188 passed across 8 files                                                                              | /tmp/command-final-backend-tests.log                                         |
| Final strengthened current-authority suite (capture tripwire and push assertions)                                        | 61 passed; 416 assertions                                                                              | /tmp/command-final-authority-tests.log                                       |
| SQLite authority/UoW/coordinator/claim/resource/working-plan regressions                                                 | 149 passed; 1 existing explicit skip                                                                   | /tmp/command-final-sqlite-tests.log                                          |
| Socket-bound credential-rule regression suite, rerun with scoped escalation                                              | 15 passed                                                                                              | /tmp/command-credential-regressions.log                                      |
| Boot/browser-session regressions, rerun with scoped escalation                                                           | 36 passed                                                                                              | /tmp/command-final-boot-tests.log                                            |
| Actual Nx dedicated types: wbs-core, wbs-store-sqlite, wbs-be-01, wbs-store-memory; core/backend module targets included | All 6 tasks passed, no cache hits                                                                      | /tmp/command-verified-types.log                                              |
| Generated Nx graph                                                                                                       | Created /tmp/command-nx-graph.json; socket restriction used Nx's documented in-process plugin fallback | /tmp/command-nx-graph.log                                                    |
| Changed-path ESLint                                                                                                      | Passed; final new test receives an additional isolated lint check                                      | /tmp/command-final-lint.log; /tmp/command-final-authority-lint.log           |
| Changed-path Prettier and git diff --check                                                                               | Passed; final new test also checked separately                                                         | /tmp/command-final-format-check.log; /tmp/command-final-authority-format.log |

Core test command selected explicit source files via rg --files and ./ prefixes. Backend command selected ./apps/... test files. SQLite command selected ./libs/... test files. Dedicated type command: NX_DAEMON=false bunx nx run-many -t typecheck -p wbs-core,wbs-store-sqlite,wbs-be-01,wbs-store-memory --parallel=2. Formatting/lint used the exact /tmp/command-changed-paths.txt manifest.

## Production-boundary proof evidence

The real composed app uses a held writer turn. Request admission finishes first; the harness's separate rival SQLite connection then revokes the exact binding, removes/demotes membership, or installs a session policy. An injected clock moves pending work across cookie expiry or policy expiry. Releasing the same app's writer yields typed refusal before observation. The matrix includes project batch, directory batch, undo, redo, step prelude, project patch, step add/rename/remove, bare admitted step removal and direct core runner. It snapshots every non-SQLite-internal table after the injected authority change and compares it after refusal, including both relationship tables, all revisions, recovery audit, journal/history and event/sequencer rows. Its final strengthening arms a throwing fan-out capture and asserts no gateway push. Real direct-runner tests cover expected kind/org/user mismatch, read scope, legacy-after-activation, missing trusted marker and malformed membership.

Initial TDD reds: direct read-only runner returned ok:true instead of insufficient_scope; direct admitted-write authority was ignored and reached a throwing graph. Both restored green before broader checks.

Independent watched mutations (all restored, each selected assertion failed):

- Execute current resolver replaced by request access: batch/directory/prelude/direct queued revocation produced 4 failing assertions.
- Replay current resolver replaced by request access: queued undo and redo produced 2 failing assertions.
- Direct project current resolver bypass: queued project revocation failed its mounted status assertion.
- Recovery step current resolver bypass: queued step revocation failed its mounted status assertion.
- Legacy marker comparison forced pre-activation: explicit legacy-after-activation assertion received success.
- Expected-kind comparison removed: scoped expectation/current legacy assertion received success.
- Expected-organization comparison removed: exact context assertion received success.
- Expected-user comparison removed: exact context assertion received success.
- Execute and replay write-scope guards removed independently: real direct read-only assertions failed.
- Fresh repair journal discard omitted: the next undo stayed stale instead of answering nothing_to_undo.

Logs: /tmp/command-proof-*.log; summaries /tmp/command-proofs.log and /tmp/command-scope-proofs.log. Adjacent Proof comments identify the relevant injected fault and tests. The current-user check is explicit defensive redundancy because the real SqliteOrganizationAccess derives current identity from the same principal; it is not claimed as independently necessary policy.

## Failures corrected and setup limits

- Required port/signature changes initially exposed fixture type errors. All named actual dedicated type targets are now green.
- Initial matrix fixture mistakes (project create status, session-policy required columns/minimum bound) were corrected before their cases were claimed. Attempts to mutate immutable organization ownership/activation were rejected by existing production constraints and were discarded as invalid fault models. Expected-context comparison is tested directly using real verified principal evidence; it is not represented as a legal database downgrade.
- The boot fan-out fixture previously replaced only request organizations with a permissive stub. Current revalidation correctly refused that inconsistency. The fixture now uses an explicit trusted direct-context local identity and real SQLite request/transaction authority; 36 boot/browser cases pass.
- Existing organization-activation rollback expectations omitted the already checked-in 20261022211000_add_external_dependencies migration. Actual failure is retained in /tmp/command-sqlite-regressions.log. The only correction adds that exact name to the complete rollback list and updates the exact reapplied last name; no migration source or identity/hash/set assertion was weakened. Final SQLite suite is green.
- The socket-restricted sandbox initially prevented the credential-rule JWKS Bun.serve setup (EPERM), then cleanup also failed. The focused suite was rerun successfully with scoped escalation. Boot socket fixtures likewise ran with scoped escalation.
- A first broad Bun path-filter invocation collected newly emitted dist/out-tsc test JavaScript and failed import resolution there. Explicit ./ source file selection removed that test-invocation ambiguity; the final source run has 191 passing tests.
- Initial changed-path lint/import order and one final Prettier line-wrap failure were corrected; final checks are green.

## Deliberately not claimed

The existing skipped case is assignSubtree on the memory store, beyond the batch > refuses a stale undo once another account changed one of its leaves; it was not changed. The working-plan performance fixture was typechecked after its required resolver injection; no new benchmark claim is made.

No full host gate, build, e2e, deployment, publication or merge was run; root owns the normal-hook commit and final isolated host gate. Endpoint projectId wire additions, checked remote endpoint evidence/context, connected graph facade/derivation/fan-out, remote revision history/replay, external authoring, live wrapper integration and activation remain later ordered slices. Existing local-only foreign-reference guards and external-authoring dormancy are preserved. This is not feature completion or mounted external-positive proof.

Final manifest verified with sha256sum -c /tmp/puni-command-authority-sha256.txt: every path OK. Implementation files are frozen for review.

## Frozen path manifest (61 files; SHA-256)

The [captured checksums](task-4-authority-proofs/puni-command-authority-sha256.txt) are in `sha256sum` format. From this evidence directory, replay the recorded source bytes with `python3 check-source-manifest.py authority`.
