# Verification

## Independent consumer audit, 2026-11-09

Astra performed a read-only audit in the isolated CLI worktree while the root completed startup commit f582d4810. The observed discovery inputs were 18,958 tracked paths, 302 seed entries, 67 shebang files (12 absent from the seed), 133 Python files (none seeded), 56 Nx manifests, seven package manifests and five GitHub workflows. These are discovery counts, not a complete classification or a passing acceptance receipt.

Confirmed active gaps in the seed include the extensionless solver CRI peer helper installed through Ansible/sudoers, the Git attribution hook invoked by lefthook, the installed Burokrat bin and two Nx-invoked Python registry verification runners. Website browser-directory classification also mixed actual browser modules with Bun host verification runners and a fixture service.

The installed Dash closure still resolves checkout bin/heavy-lock-lib.sh, embeds a shell holder loop and checks that library during mode switching. Its resource runtime also embeds Python pidfd signaling and descriptor-relative guarded filesystem removal. Those operations must port with lock/process/filesystem lifetime proofs; wrapping the old bodies or packaging shell as another asset does not satisfy this change.

Generated execution requires separate graph nodes: encoded SSH programs, ConfigMap bodies/probes, nested Ansible scripts, container startup/health logic, installers, systemd units, workflow copies and Burokrat consumer templates. The inventory checker must discover current execution/advertisement roots independently from the operation manifest, traverse generation/copy/package edges and refuse unknown active bodies. A finite filename or keyword scan is insufficient. The complete audit and proposed discovery/mutation oracles are retained in the ignored task recovery records; implementation acceptance remains task 1.1, not this audit.

The frozen Python solver application, its version-locked launcher, package/image and wire schemas remain protected by wbs-work-packages E26. This does not exempt first-party Python orchestration or verification around the service. Documented gate/dev/deploy/application-administration/registry/observability operations belong on the installed Dash client surface under PUNI C8, even when their current sources live in bin, tools or application directories.

No repository scripts were ported by the audit. No tests, generated-artifact rehearsals, package builds, native Bun feasibility probes, remotes, deployments or gates were run for it. There is no claim of a complete inventory or zero remaining Shell/Node/Python implementations.

## Shared startup extraction, 2026-11-09

The C10 startup constructors now live in `libs/shared/adapters/bun-startup` with alias `@shared/bun-startup`. PUNI re-exports them. The implementation is byte-identical to fc660790b's former PUNI module (SHA256 c05b2164ab3d6a48ea6f9422aba2a47c51d82a44fc9043a29ceed74c876217c0); the thirteen executable/helper tests moved with it. No scope/product/ring exemption was added. ADR 0087 links to the single owner. Task 1.2 remains open because the broader process lifetime ports are not implemented.

The new shared test initially failed with absent ./index, exit 1 (0 pass, 1 fail/error; /tmp/puni-shared-startup-red.log). After extraction the thirteen process tests passed. The first combined boundary run passed 29 and failed 3 because the cached Nx graph lacked the new library; that is a recorded failed attempt, not evidence of effective rejection. Tests now build the actual graph in a bounded fresh Bun child, force both NX_DAEMON and NX_FORCE_REUSE_CACHED_GRAPH false before loading Nx, assert the shared project's complete tags/root and the actual PUNI import edge, then exercise three app imports and three forbidden shared-to-product/infra imports alongside the existing composition fence.

The combined shared-startup/boundary suite passed 32 tests / 97 assertions, exit 0 (/tmp/puni-shared-startup-green2.log). Astra identified that its initial in-process graph setup could inherit forced reuse; after the fresh-child correction, running the final boundary file with parent NX_FORCE_REUSE_CACHED_GRAPH=true passed 19 tests / 56 assertions, exit 0 (/tmp/puni-shared-startup-forced-cache2.log). One intermediate setup failed because Bun's synchronous child has no signalCode property; the final test requires its exact exit code 0 and reports stderr instead (/tmp/puni-shared-startup-forced-cache.log).

All eleven existing production-path startup faults were reinjected into the relocated implementation. Every named covering test failed, each fault restored, and the clean process suite then passed 13 tests / 41 assertions (/tmp/puni-shared-startup-mutations.log, /tmp/puni-shared-startup-mutation-receipt.json, /tmp/puni-shared-startup-restored.log). Faults retain each startup variable, enable dotenv/config, split the config flag, use a bare helper, or bypass absolute-runtime/absolute-entrypoint/runtime-assignment refusal. Existing adjacent Proof comments moved unchanged.

The source-only composition/shared-startup/boundary/ADR regression passed 342 tests / 1111 assertions across six files, exit 0 (/tmp/puni-shared-startup-regression2.log), before the fresh-child refinement; the final boundary rerun above covers that refinement. The first broad command used substring directory filters and additionally collected generated dist test JavaScript: 368 pass, 4 fail/errors from unresolved workspace aliases (/tmp/puni-shared-startup-regression.log). The corrected command used explicit ./ source paths; generated output was not changed to mask that invocation error. Ten relevant workspace target contracts passed / 60 assertions (/tmp/puni-shared-startup-workspace.log).

Initial owned lint found two unnecessary optional chains in graph assertions; these were replaced with direct matcher assertions. Astra independently confirmed byte identity, tag/alias/build placement and inspected the logs; it did not independently rerun tests or faults. These checks exercise generated startup bytes, not a newly packaged standalone PUNI. Future delivered helpers must bundle the shared implementation: raw TypeScript output retains the workspace alias. Toolkit/activation format migration, actual installed helpers, Mac startup, token budget and canonical host gate remain unverified.

Final owned lint passed (/tmp/puni-shared-startup-lint4.log); an intermediate matcher typed as any was replaced with direct unknown-field assertions after lint3 refused it. TypeScript builds for shared-startup, PUNI and tool-devsync (including their specs) passed, exit 0 (/tmp/puni-shared-startup-final-types.log). Final forced-cache boundary tests passed 19 / 56 again after that matcher cleanup (/tmp/puni-shared-startup-forced-cache-final.log). Thirteen owned files passed formatting and git diff --check (/tmp/puni-shared-startup-final-format.log). OpenSpec passed all 343 items (/tmp/puni-shared-startup-openspec.json). No canonical host gate was run for this component checkpoint.

The actual new Nx target also ran uncached under Bun: 13 pass / 41 assertions, scratch cleanup returned and Nx printed successful target completion (/tmp/puni-shared-startup-nx-target-bun.log). An earlier Node-hosted Nx invocation returned zero with an empty receipt; it is not counted as test evidence.

## Versioned reader foundation, 2026-11-09

The [PUNI reader checkpoint](/openspec/changes/puni-cli/verify.md#versioned-toolkit-and-activation-readers-2026-11-09) records toolkit1/2 and activation3/4 verification, exact versioned role types, current-format execution refusal,49 restored faults and existing consumer regressions. Production writers and launchers remain legacy in this component checkpoint; this does not close script-port task3.1 or demonstrate a Bun-only installed client.

## Import-safe selected snapshotter, 2026-11-09

The existing snapshotter.ts now exports typed snapshotValidator(SnapshotRequest) and runs its unchanged four-path protocol only as the main module. Artifact capture, complete-closure comparison, captured-byte Bun build plugin and awaited output retain their order and behavior. The selected caller owns the destination and protected startup; this API does not substitute installed snapshot code for the authenticated activation role. The existing during-build race fixture explicitly calls the typed API after installing its Bun.build interception, preserving the actual adversarial selected-role path.

The new API tests started2 pass/2 fail: importing the old module consumed argv/started work. After extraction they passed4/0 /13 assertions. Astra identified missing excess-argument coverage; the final five-test suite passed5/0 /17 assertions (/tmp/puni-snapshot-api-green3.log), including five otherwise valid role arguments refusing before destination creation. That test initially missed its existsSync import (4 pass/1 fail); the missing test import was fixed without changing production behavior. Existing gate snapshot/dependency/startup selection passed6/0 /17 assertions,52 filtered out (/tmp/puni-snapshot-api-gate-regression.log). This includes the during-build dependency swap, post-snapshot original replacement, omitted dependency and candidate startup controls; it is not the full58-case gate adapter suite.

Four production faults reached named assertion failures, restored the source, reran the same test GREEN and matched its original SHA256: force import-time main execution; bypass short argument count; weaken exact arity to admit a fifth argument; reopen dependency paths during Bun.build instead of consuming captured bytes. Receipt /tmp/puni-snapshot-api-mutations.json records4 pairs and restored true, hash2c9beb4787710060b6d5e5fde6b664b350a25d560b1a071a93dda1d163cf3e25. Adjacent observed Proof comments were added afterward. The initial harness stopped after the main fault's actual assertion failure because Bun's custom-message assertion prints Expected/Received rather than expect(received); source was restored and the initial empty receipt was not counted (/tmp/puni-snapshot-api-mutations-attempt1.log). The corrected harness recognizes both assertion forms and re-ran all4 RED/GREEN pairs (/tmp/puni-snapshot-api-mutations3.log).

Commands: bun test ./apps/twilight-structure/twilight-burokrat/cli/src/policy/snapshot-validator.test.ts --timeout=30000; bun test ./apps/twilight-structure/twilight-burokrat/cli/src/policy/gate-entrypoints.test.ts --test-name-pattern='snapshot|captured|dependency|trusted Bun ignores' --timeout=30000; bun /tmp/puni-snapshot-api-mutate.ts. Initial owned3-file ESLint and the provider's TypeScript/spec solution passed0 (/tmp/puni-snapshot-api-lint.log, /tmp/puni-snapshot-api-types.log); final checks follow the extra test and Proof comments.

Astra source-reviewed the unchanged capture/build ordering, import guard and updated race wrapper, and inspected the6-case gate log; it did not independently rerun tests/faults. The API's later-original-replacement test proves independence after bundle creation; the existing during-build swap supplies the stronger capture evidence. This component does not establish new Bun launcher production, protected startup/delivery of that launcher, new artifact writers, final installed PUNI, Mac startup, token budget, certification or the canonical host gate. Script-port task3.1 remains open.

Final API and gate-control subset passed11/0 /34 assertions,52 filtered out (/tmp/puni-snapshot-api-final-tests.log). Final owned3-file lint and provider library/spec TypeScript solution passed0 (/tmp/puni-snapshot-api-final-lint.log, /tmp/puni-snapshot-api-final-types.log). OpenSpec passed343/0 (/tmp/puni-snapshot-api-openspec.json). Final five owned files are checked by Prettier and git diff --check before committing; normal hooks run without bypass. No full gate adapter suite or canonical host gate ran for this extraction.

## Standalone Bun lint ownership, 2026-11-10

The [C14 checkpoint](/openspec/changes/puni-cli/verify.md#standalone-bun-lint-process-ownership-2026-11-10) records the private Bun launcher, activation4 writer, selected snapshot/validator chain, physical authority/PATH boundaries, asynchronous group/output ownership and169 restored fault proofs. Real native closed/stalled-stream controls and the strict package clock guard pass. Production producers/self-check/bootstrap/CI consumers still require their coherent current-format switch; this component does not close task3.1 or establish installed PUNI/Bun-only acceptance.

## Shared native heavy-lock primitive, 2026-11-10

C29 adds the shared Bun adapter @shared/heavy-lock with holdLock and readEpochNanoseconds. Its lazy native backend owns a real nonblocking exclusive flock through awaited work, closes before returning to caller cleanup and preserves original/aggregate failures. The mutex is never unlinked, replaced or truncated. Regular-file, descriptor, native status/errno, clock and supported-host boundaries refuse unknown state. Canonical paths, compatible queues/status, record cleanup, signals and descendant settlement remain higher-level responsibilities; their current callers are unchanged. The trusted mutex pathname namespace must remain stable.

The final native25-case baseline passes128 assertions. The annotated native/startup/effective-boundary group passes80/0,292 assertions across3 files in11.08s. The actual new Nx test target runs uncached under Bun and passes25/0,128 assertions, with scratch cleanup and successful Nx completion. Forced shared-project types pass0. Actual tests cover independent-process contention, awaited lifetime, SIGKILL release, unchanged inode/bytes, child descriptor absence, a genuinely cleared CLOEXEC bit, ready and readerless FIFOs, and real-close-then-throw failure identity/aggregation.

[The C29 record](verification-c29-native.json) preserves23 canonical distinct mutant/restoration pairs and46 logs with26 exact failed/restored names across10 frozen inputs. Twenty-four adjacent Proof notes retain identical compiled output. Astra independently reconstructs the final epoch. The await-work RED observes premature in-process independent descriptor acquisition before its external-peer assertion. Null errno-pointer/flock-error proofs are diagnostic; the platform proof observes loading order. Readerless FIFO blocking is detected by controlled child137 and an ordinary parent assertion, never a Bun test timeout. Earlier naming and import-sort epochs are retained and excluded from final totals.

The new shared project is discovered with its actual Nx root/tags. Its use of Bun FFI is experimental and remains a pinned runtime/platform qualification boundary. The exploratory four-observation ABI probe and production-path tests qualify only the current Linux/x64 environment. A sandboxed plain child reproduced the initial stdout EPERM independently of FFI; outside the managed sandbox the same native probe passed. The first guessed old Nx entry path was absent; the installed Nx23.2.1 manifest supplied dist/bin/nx.js, which ran under Bun. No Darwin/arm64, canonical-host or deployment qualification is inferred. Shared queue/status compatibility, detached helpers, all caller/script ports, inventory acceptance, parent2.1 and the whole entities/PUNI goal remain open.

## Compatible Bun queue and status, 2026-11-11

C30 adds runQueuedWork, the captured process runtime, canonical path selection and the compatible observational readStatus/renderStatus API to @shared/heavy-lock. Complete hidden drafts publish exclusively without overwriting tickets; queue order precedes native admission, wait0 receives its first attempt, and monotonic budgets remain separate from epoch deadlines. Known holder files publish label before PID, active callbacks settle before record cleanup and native release, and each cleanup action is attempted independently. Unknown record content remains a refusal. Stable trusted namespaces and cooperating writers are required; pathname deletion is not an atomic identity check against hostile replacement.

The [C30 record](verification-c30-queue.json) preserves53 canonical distinct faults,106 logs and17 pinned inputs with73 exact failed names per fault and75 restored pass occurrences. Astra independently reconstructs the archived inputs, mutations, log hashes/lengths and named joins. Fifty-three adjacent Proof notes retain identical comment-free compiled output across the17-input snapshot. The earlier31-attempt rehearsal is excluded: its live-holder test named the process PID, so the strict cross-process name join refused the pair; only that title/formatting changed before all53 faults reran.

The final annotated native/queue/status/startup/effective-boundary group passes162/0,515 assertions across7 files in14.54s. The restored adapter alone passes107/0,351 assertions. Actual uncached Bun-hosted Nx target execution passes107/0,351 assertions, completes scratch cleanup and prints successful target completion with cache skipped. Forced shared library/spec types and source lint pass0. Actual old Bash/Perl and Bun holders exclude each other in both directions; the old reader consumes Bun's pending positional ticket. Independent Bun processes polling2s and1s run in arrival order after a real holder releases. Removing the head check reverses their actual work log.

Evidence remains bounded by the reached assertion. Removing queue await first exposes premature API settlement while work is pending; its later holder/kernel assertions are not reached. The exclusive-publication and recursive-unknown-content faults first expose erroneous admission; later byte-preservation assertions are not reached. Early own-ticket presence proves mutex-creation ordering because a later native guard still refuses. Some PID/stamp/label/wait checks prove ordering or diagnostics while secondary guards remain. Listener release is structurally observed; injected close failures perform real close before throwing. A readerless metadata FIFO is bounded by a parent kill and fails through ordinary child-exit137 assertion when NONBLOCK is removed, never through a Bun test timeout.

Only current Linux/x64 Bun1.4.4 is qualified. Status creates no mutex, performs no reclamation and conveys no native ownership authority. Only ESRCH proves death; EPERM and unexpected cleanup failures throw. Cancellation stops admission, while entered work settles under the lock; executable signal-code mapping and descendant settlement belong to the later helper/caller slice. Internal task2.1b closes at this scope; parent2.1, installed helpers, default callers, all script/client coverage, host gates/deployments and the whole entities/PUNI goal remain open.

The initial final style pass refused formatting in the two newly annotated source files; lint, OpenSpec and diff passed. That failed receipt remains /tmp/puni-c30b-final-style.json. Formatting only those files preserves their exact comment-free executable output against the canonical archived source; the post-format comparison and separate fresh metadata receipt discharge Astra's conditional clearance.

## Script inventory foundation, 2026-11-11

C31 adds readWorkspace, discoverConsumers and checkInventory. Git capture includes tracked current bytes and repository-unignored new files, including dot directories and unknown suffixes. Native root comparison, index provenance, physical ancestor/descriptor observations, fatal UTF8, bounded Git execution and suppressed external Git configuration keep ambiguous trusted state explicit. This is an observed capture under trusted stable namespaces, not an atomic repository or hostile-path snapshot.

Finite collectors cover independent executable/shebang/index candidates, package scripts/bin/embedded Nx, Nx command/options/configuration/default contexts, GitHub workflows and local composite/Node actions. Whole command bodies and inherited execution context contribute to identity. Literal program references register candidates without relying on filename suffixes. Metadata references stay separate from program-caller authority. Unsupported syntax, wrappers, dynamic/custom environments, missing/ignored/outside/link targets, Docker/reusable workflows and unmodeled executors remain explicit unresolved boundaries. Strict JSON/JSONC/YAML decoding rejects duplicate keys, warnings, merge/cyclic/non-JSON forms and malformed parser state.

Declarations must match discovered identity, ownership, actual caller evidence, runtime observations, disposition and PUNI client metadata. Acceptance and Bun compliance remain separate: known Node/shell/Python execution remains recorded conversion work; historical disposition cannot hide active callers. No client-route delivery is inferred from declaration metadata. Generated/remote/container/infra/runbook collectors, the actual full-repository manifest and enforcement remain open under parent1.1.

An initial read-only observation of the current uncommitted repository captures19196 entries and discovers756 consumers:584 command fields,71 references and101 entrypoints. It retains530 unresolved boundaries. Observed runtime labels are347 unknown,69 external,255 Bun,11 Python and74 shell. These are initial-family observations, not accepted declarations, completed conversions, proof of no Node execution, or a complete census; omitted families remain open.

The [C31 record](verification-c31-inventory.json) preserves135 canonical distinct mutants,270 logs and23 frozen inputs with146 matched failed-name occurrences across the faults and178 restored pass occurrences. Astra independently reconstructs every mutant, input hash, log hash/length, status and exact named join. All135 adjacent Proof comments preserve identical comment-free executable output; formatting preserves output across all9 frozen TypeScript inputs. A mid-ternary comment initially changed emitter whitespace; relocating it before the containing declaration restored exact output before final checks.

Qualifications follow reached assertions. Duplicate discovery remains refused by later caller evidence, so its proof is diagnostic/order only. Options/job context mutants first change cwd targets; later environment assertions are not reached. Glob-default, historical-active and caller-evidence faults stop before later fixtures in their tests. Known Bun with an ignored target actually reaches erroneous bun-compatible admission; its wrapper peer pins the earlier consumer diagnostic. Invalid filename decoding actually admits replacement-shadow bytes. A readerless FIFO is bounded by an owned child kill and ordinary exit137 assertion; disabled Git deadline returns valid state after12s and fails expected refusal. Neither receives test-timeout credit. Broken parser/cycle/regular-file/steps-array controls may retain later refusals and prove contextual diagnostics only.

Two prior epochs are retained and excluded:88 attempts/87 superseded qualified observations stopped because Bun omitted elapsed time from a zero-time restored pass;101 attempts/100 superseded qualified observations exposed a broad unresolved diagnostic matching a later runtime refusal. The corrected parser accepts timed and untimed exact names; the strengthened ignored-target oracle then reran all135 canonical faults. Initial review/fixture/typecheck failures remain recorded in task logs and receive no proof credit. Two pre-existing boundary assertions gained explicit unknown-record matcher types to restore the current Bun type contract without changing their assertions.

The first full uncached tool-devsync run fails1262pass/10fail,5858 assertions across58files in925.36s; it is retained as failed evidence. Integration repair adds exact shared-project inventories, a six-edge provider roster and per-kind importer ownership, startup-only PUNI/shared manifest paths, the self-contained permission-vocabulary leaf/config to the MCP preparation closure and restart regression, legacy lock-peer test inputs, and missing permission/replay service classifications. New sources are staged for the existing tracked-document checker. Two actual permission-source/config Git-reset cases first fail because production reports watchers without rerunning the document producer. All six affected integration files then pass157/0,512 assertions after repairs; a complete broad rerun remains deferred to the remaining ports. Twelve additional canonical integration faults produce24 logs across36 frozen inputs; all12 named failures pass restored and Astra independently reconstructs them. Six restart faults first fail absent producer output before later Docker/artifact assertions, so they prove scheduling after real reset, without a changed permission vocabulary/artifact claim. Five graph faults cover exact importer/type ownership with graph/file-map cache explicitly disabled; automatic cache invalidation is unqualified. The cache-input fault covers the ordinary cached test only. A seven-attempt initial integration epoch is excluded after its seventh fault correctly failed but a stale file-map still failed restoration. The canonical runner disables that cache and reruns all12. Twelve adjacent notes preserve executable output across all19 frozen TypeScript inputs. These observations and bounded interpretations live in the same machine record.

Final focused inventory/effective-boundary and integration tests pass333/0,924 assertions across10 files. The initial actual uncached tool-devsync Nx target records1262pass/10fail,5858 assertions and completes scratch cleanup. Its observed failures are repaired by the focused integration cases; no complete broad rerun or successful broad target is claimed at this checkpoint. Forced tool library/spec types and scoped lint pass0. Only current Linux/x64 Bun1.4.4/Git2.43 is qualified. Internal1.1a closes; the complete inventory, script/helper/caller ports, PUNI delivery/default cutovers, canonical host gates/deployments, entity scope and whole goal remain open.

The exact19-path validation receipt records format, scoped lint, all343 OpenSpec items and diff checks with no source drift. A parallel document-index check refused an observed changing Git index; the subsequent sequential check passes2/0. The concurrency-sensitive refusal is retained at /tmp/puni-c31c-final-index.log; no isolated cause beyond the observed index change is claimed. Final metadata serialization receives its own style and sequential index receipts before commit.

## C32 native CLI ownership

Task2.1c is implemented and locally verified. PUNI Dash owns foreground lock run/status and the protected Bun durable helper; its callers use captured executable prefixes and explicit clocks. The guard watcher serializes adoption, retirement, lost-authority recording and shutdown with ledger writes. Resource commands preserve primary and independent cleanup failures and retain signal handlers through owned settlement. The canonical shell gate and host defaults have not switched; parent2.1 and the whole change remain open.

The durable protocol arbitrates Ready, cancellation and retirement through one exclusive tagged decision. Complete helper identity survives log-first generation cleanup. New work requires current Ready; existing legacy continuity remains separate. Dead-guard recovery records lost authority without releasing charged compute or reservations. See [ADR0085](/docs/adr/0085-durable-holds-retain-helper-identities.md). ADR0084 and its window runbook were copied byte-for-byte from the accepted entity-branch prerequisite; this CLI checkpoint does not claim that window implementation or activation.

| Check                                                          | Observed output                                    |
| -------------------------------------------------------------- | -------------------------------------------------- |
| Final forced PUNI/Dash/Burokrat/devsync types, lint and format | exit0 across101 paths/88 TypeScript inputs         |
| Actual complete `tool-devsync:test`, cache skipped             | 1339 pass,0 fail,6074 assertions,62 files,1037.30s |
| Changed-client regression                                      | 556 pass,0 fail,1940 assertions,37 files,422.67s   |
| Fresh actual build/pack/Bun-add/install and provider discovery | 197 pass,0 fail,958 assertions,2 files,56.43s      |
| Parent controls after final two test imports                   | 45 pass,0 fail,45 assertions,2 files,22.50s        |
| OpenSpec all                                                   | 343 passed,0 failed                                |

The complete suites and installed artifact precede the final two reviewed test additions. Their production delta is Proof comments with byte-identical emitted JavaScript; their tests pass the final45-case focused suite and the final forced types/lint/format checks. The complete-suite receipts retain their actual source epoch. The installed test uses exact isolated source, replaces only the fixed canonical inode literal, deletes the source/build output before client operations, and supplies only Bun and Git on PATH. It qualifies that controlled artifact, not the real host pathname or final published revision.

The [canonical verification record](verification-c32-native-cli.json) embeds the final49-property-group census, all older22 claim mappings,30 exact current emitted-JavaScript bridge groups and33 production-module snapshots. Astra clears the bounded proof packages and integration review. Group counts are not summed into a unique-guard total. Fatal UTF8 and PID syntax observations remain validation-stage claims; prefix assertions remain structural. The current command transport proof asserts transport close before signal restoration; its earlier listener-first observation remains preserved with that narrower claim.

Initial full1322/6 and client547/1 failures remain recorded. Required graph caching was restored for nested lint fixtures, the ADR collision was resolved through the actual shared sequence, and the namespace setup was ported to Bun to isolate the foreign UID home while preserving the caller checkout. Missing-module, unmatched/zero-test, timeout, earlier-capture, redundant-diagnostic and survived-mutant attempts receive no authority-proof credit. The corrected Ready publication and native Retired-callback oracles retain exact prior exclusions.

A real creator draft unlink can change ctime during observation: the parent throws and retains the generation, without a retry or invented ownership verdict. Native helper termination alone does not prove compute descendants ended. Exact-commit host gates, CI secrets/migration checks, publication, live activation and main integration remain unclaimed; the remaining gate, payload, bootstrap, development, infrastructure and client-script ports continue under their open tasks.

## C33 admitted checkout primitive

Task2.2a introduces the private typed Dash checkout/restoration operation and closing direct-child capability. The caller pins an available full SHA, canonical effective Git root and trusted Git/PATH before admission. Native ownership encloses checkout, HEAD verification, work, direct-child settlement, recovery and callback reporting. A referenced owner spans pending callbacks and late cleanup reports. No public route, protected installed worker, fetch, full steps, enrolled dispatcher, refresh or default changes are included; parent2.2 and canonical host qualification remain open.

The first recorded native/external interruption stays visible independently of status. A first interruption at the final admitted checkpoint rechecks one-shot recovery before callback capture; the moved-branch/report companion retains restoration74. Every independent child nonzero remains in the failure list even after another status wins. Actual failed restoration74 outranks operational/report/release70 and ordinary work/refusal nonzero; interruption supplies130/143 only over otherwise0. Genuinely late queue-close failure/interruption retains the already-settled tree and never starts post-release Git mutation. The child port proves direct-child native termination only; later installer/Nx/verifier composition must establish complete descendant ownership.

The [C33 machine record](verification-c33-checkout.json) retains the exact source/plan/runner/frozen-input epoch,54 reconstructed distinct production mutants,60 independently accepted observation pairs,180 raw logs and exact failed-to-restored named joins. Astra independently accepts60/rejects0. All423 freeze checks report no mismatch and all128 original frozen inputs restore exactly. The source is then annotated by52 adjacent Proof notes covering those54 recipes; all four code/test files preserve byte-identical Bun-emitted JavaScript. The committed8a936ade document base preserves C32's completed record and is a separate documentation epoch.

Proof scope follows the first reached inner assertion. G06 admits configured filters into work but does not execute its helper. G03 reaches exit41, not an independent signal arm; G14 observes ambient erasure, not a separate cwd proof. M01 reaches66 refusal before later preservation assertions. Physical traversal/descriptor faults prove the observed outside-file mode write. R05 proves final74 classification while the earlier branch comparison remains dominated/unproved; the withdrawn S04 isolated claim stays withdrawn. C08 proves missing-callback diagnostics only. Pending-owner faults stop at process lifetime assertions, with no later mutex credit; late cleanup is process/report retention after mutex close. Native supervisors stop/reap before fixture removal; no timeout, wrapper, setup or later-unreached assertion receives credit.

The old V3 flight stops at G09 after11 attempts and10 provisional candidates, all0canonical: the unquoted spaced fsmonitor command was never invoked even though Git returned0. Independent Git controls then show quoted protocol2 invocation with clean status/stderr. The corrected fixture proves that unprotected invocation, clears its marker, then detects each protected helper independently. Its authoring pair and all earlier source/runner repairs remain separate from the fresh complete V4 canonical flight. Historical65/0/198 and71/0/218 receipts retain their actual source/test epochs rather than qualifying later files by implication.

Final coherent private checks use one exclusively created numeric log descriptor for stdout/stderr, joined through native settlement and close. All pass on the annotated source epoch:

| Check                                                            | Observed output                              |
| ---------------------------------------------------------------- | -------------------------------------------- |
| Whole owned Dash/tool checkout suite                             | 71 pass,0 fail,222 assertions,2 files,27.01s |
| Forced Dash and tool-devsync type roots                          | exit0                                        |
| Exact four TypeScript source/test files lint                     | exit0                                        |
| Four code/test and five owned OpenSpec/verification files format | exit0                                        |
| All OpenSpec items                                               | 343 passed,0 failed                          |

The final metadata serialization and exact additive import patch receive their own style/OpenSpec/apply receipts in the closing packet. All seven direct private runtime/test dependencies produce byte-identical Bun-emitted JavaScript to committed8a936ade. Complete1339-case tool-devsync, installed delivery, public/default/host gates and whole-goal completion are not inferred from this bounded primitive. Root review, exact live import, post-import checks and normal-hook commit remain separate next steps.

## C35 control extraction: ordinary source/API handoff

Ordered2.2b remains unchecked. This bounded step extracts the Dash-local executable control/lifetime owner through the existing standalone checkout. It adds no admission/core split, public route, shared stage, enrolled evidence, fetch, C34 transport, default switch or host operation. BASE and current HEAD are c108edb5a90c38fa238d07289033f2ebdf14da01; source changes remain unstaged for review.

All Dash focused commands run from apps/twilight-structure/twilight-dash/cli with both src/runs/testing/format4-lifetime-preload.ts and format5-lifetime-preload.ts and timeout60000. Native commands run from the repository root with tools/test/scratch/preload.ts and timeout30000. The existing Tools runner bounds each isolated supervisor to16000ms, each case to20000ms and marker convergence to6000ms. Its Linux subreaper/pidfd owner is stopped/reaped once before successful fixture deletion. Outer command stdout/stderr share one exclusively created numeric descriptor, closed after command settlement. Existing intentionally ignored native fixture streams carry no receipt claims.

| Actual ordinary check                                                       | Observed receipt                                                                                                       |
| --------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------- |
| Baseline standalone checkout                                                | 48 pass,0 fail,199 assertions,12.92s                                                                                   |
| Baseline native supervisor suite                                            | 23 pass,0 fail,23 outer assertions,16.07s                                                                              |
| Initial behaviorless constructor scaffold                                   | 3 reached failures: pre-aborted external wake, native listener registration, and no-control status refusal             |
| Extracted C33 latch before subscription delivery                            | 3 pass,3 reached event-delivery failures: native/external delivery, sequence/replay and subscription during queue wake |
| First extracted-owner/standalone GREEN                                      | 54 pass,0 fail,225 assertions,11.16s                                                                                   |
| Repaired new native preflight/recovery cases                                | 2 pass,0 fail,23 filtered,929ms                                                                                        |
| Complete native suite after fixture repair                                  | 25 pass,0 fail,25 outer assertions,16.53s                                                                              |
| Final added external-first then TERM covering test                          | 55 pass,0 fail,229 assertions,14.10s                                                                                   |
| Forced affected Dash/tool-devsync strict roots before lint-only owner edits | exit0                                                                                                                  |

Two initial RED invocations used the root cwd and matched no Dash tests; they receive no RED credit. The first native GREEN attempt passed24 cases and failed preflight-term after marker convergence timed out following release. A separate Bun observation measured namespaceRetainsOriginal=false after mock.module: the wrapper called the replaced live namespace recursively. Capturing the original queue function repaired that test-only wrapper. This timeout is excluded authoring failure, not a production negative or proof. Initial exact source lint reported two unbound-method annotations, import ordering and equivalent nullish-latch syntax; those authoring findings receive no R5 credit.

The preflight case pauses the queue adapter before entry without top-level-await or another lifetime backstop. The recovery-signals case pauses failure reporting after actual restoration while the callback and mutex remain held. Existing pending-cleanup still distinguishes process/report retention after native mutex close from admitted lock retention. Native TERM143 remains covered by term-signal; independent external cancellation remains130 even when later native TERM is observed. No direct-child or descendant-settlement guarantee is inferred from queue wake or these control events.

Historical S01/S07 first-latch/TERM mapping and L01/L02 referenced-retention/retirement guards move from gate-checkout.ts to gate-control.ts. Their old adjacent annotations are removed rather than copied as new claims. The C33 machine verification index and immutable capsules remain unchanged. S02/S03/S05/S06/S08 and all other retained checkout guards keep their historical scope and original source epoch; ordinary regressions do not automatically requalify any of the54 C33 mutants. New sequence/replay, wake-subscription ordering and subscription disposal require a separately reviewed finite proof handoff. No formal mutants or new Proof comments were executed or added here.

The ignored task-1-report.md, task-1-diff.patch, source manifests/preimages and per-command JSON/log files in .superpowers/sdd/puni-c35-control-extraction-plan preserve the review packet. RED logs retain their actual scaffold/partial-delivery epochs; the later source capsule is not represented as a contemporaneous RED freeze. Exact finite recipes, root/Astra source acceptance and GO, formal negatives, new adjacent Proof notes, staging/commit/publication and host qualification remain separate and unclaimed.

Final owning checks after lint-driven latch syntax and before the final type-only property declaration polish: focused Dash55/0/229 in13.50s and native preflight/recovery/INT/TERM/five-pending covering subset9/0 in4.29s. Final readonly function-property API strict Dash/tool-devsync type roots and exact six-file lint pass. A fresh graph was generated with NX_DAEMON=false and NX_ISOLATE_PLUGINS=false, with graph/cache directory overrides removed. Exact ten-file formatting passes and all OpenSpec343 items pass. A transient this:void lint conflict, an unused declaration left while reverting an unnecessary diagnostic-capture experiment, and the lint import autofix's spacing were corrected; those authoring failures remain excluded. Full native25-case evidence retains its pre-lint-syntax epoch rather than being represented as a later full-suite rerun. Full Dash/Tools suites, builds/installed artifacts, host gates, CI secrets/migration checks and formal proof qualification were not run for this bounded handoff.

## C35 source/API fix round1: reentrant control delivery

Astra source/API review requested changes for F1: queue-wake or observer cancellation could dispatch event2 before event1. Root fixed the registration contract before future stage use: each subscribe call is independent even for the same function, removal suppresses not-yet-delivered notifications including a captured current cohort, cohorts are captured at observation, and first replay stays synchronous with no history replay. The cost if that choice is wrong is new API caller expectations only; the present C33 checkout does not subscribe.

The original report/diff/metadata and source capsule remain preserved. Actual pre-fix source/dependency inputs and the new RED source/test inputs were copied before RED execution in fix-round1/pre-fix and red-inputs. The ordinary owner RED reached6 failures with8 passes: queue-wake event inversion, earlier-observer reentrancy, wake-time late subscription ordering, current-cohort removal during wake/notification and collapsed duplicate registrations. The notification-time replay preserving case already passed and receives no RED credit. No missing import, no-match, setup failure or timeout occurred.

The bounded fix enqueues each newly allocated event/cohort and drains FIFO without nested dispatch overtaking the current cohort. Each subscription is a separate active token checked immediately before delivery; removal retires only that token. First latch, native/external reason/status, same-object replay, single native listener owner and referenced operation remain unchanged. Ordinary owner GREEN14/0/47 passed in3.31s on captured green-inputs. This is source/API correction evidence only. No formal mutants, new Proof claims, old54 requalification, C34/core/admission/public-route change, stage/commit/default/host operation or broader C35 acceptance is claimed.

Fix round1 covering checks: combined owner/checkout62 pass,0 fail,250 assertions in13.80s; native preflight/recovery/INT/TERM/five-pending subset9 pass,0 fail with16 filtered in4.50s; forced Dash/tool-devsync strict roots exit0; scoped two-file lint exit0; six changed-file format exit0; all OpenSpec343 passed; diff whitespace exit0. A test-only unnecessary optional-chain lint finding was corrected by reading later.at(1), preserving the explicit missing-event guard. Final owner14/0/47 and Dash strict types pass after that test-only correction; the combined62/native9 receipts retain their immediately prior test-indexing epoch. No production source changed after those covering passes. Original source/API artifacts remain preserved, and fix-round1 contains exact pre-fix/RED/GREEN/final input pins, scoped/full diffs and actual receipts for the same Astra reviewer’s scoped rereview. Root source acceptance, a literal finite plan and separate GO remain pending.

## C35 finite-plan preparation: cleared source and executable disposal oracle

Astra clears bounded F1 source/spec and quality in its fix1 report; that is not finite-plan/mutation or completion GO. Production gate-control.ts remains byte-identical at dc78f096a0394269a3a3721de83ca3c2d27bb333ebe2aa12ae72e3b65efef9bd. The sole test overlay adds an ordinary executable-facade owner that closes its own control during queue wake, so an already captured undelivered registration must remain silent. It passes with the existing correct retirement loop: owner15 pass,0 fail,48 assertions in3.42s. No ordinary RED was fabricated. Before/after test inputs and the actual positive receipt are retained separately.

A distinct finite-plan-v1 source/tooling preparation preserves the older source/API/C33 capsules. It proposes small semantic property families and literal inert candidate bytes only; no production fault has been applied or run. Diagnostic calibration uses isolated intentional assertion failures to observe actual Bun scalar/array/identity/subset/throw/native-wrapper rendering. In particular the expected arrayContaining needle appears in source context but is absent from the rendered assertion diagnostic. The strict oracle therefore binds the first owned assertion source/line and matcher, not a guessed serialized expected needle. Parser QA9/0/28 covers actual calibrated diagnostics and rejects wrong status/location/setup/no-match/timeout/unhandled forms. An initial runner typecheck identified optional uid/gid APIs; explicit native-boundary refusal restored strict typecheck0. These are tooling authoring/calibration observations, not R5 proof or source-mutant credit. Literal finite plan and root/same-Astra review remain pending before any production faults or Proof notes.

## Accepted bounded2.2b Task1a control-owner evidence

Root and same-Astra accept23 scoped joins across17 recipes from formal-v2-flight1, with no rejected join or required correction. Root acceptance SHA256 c1b64b64eb6ae1001b28c7671667b91308fd99669e1f36c070e364e25d18b91f binds the exact actual-review and packet epochs. The compact [control-owner record](verification-c35-control.json) retains recipe/case scopes, all46 receipt/raw hashes and source/tooling/native-input manifest descriptors without embedding full logs, JavaScript or file censuses.

Each accepted negative exits1/null at its exact first owned assertion; each restored command exits0/null. Full source restoration/freeze follows every recipe and ordinary restoration under the pinned runner. Source382/tooling51 live/copied bindings,250 absences and462 captured native-input files were independently checked. These are bounded first-assertion and control-flow stop/reap/close observations, not syscall, abrupt-controller-death, descendant/resource absence, installed/enrolled gate or host certificates.

Scope stays precise: C10 reaches first duplicate delivery only; C12 observes the selected already-aborted cancellation before admission; C15 reaches first INT count only; C16 reaches pending process lifetime with no later lock/head negative credit; C17 reaches ordinary ended-versus-pending within500ms and receives no runner/test-timeout credit. Relocated S01/S07/L01/L02 map freshly to C01/C03/C16/C17. Retained48 correspondence and the old54-mutant C33 record are not requalified. The immutable C33 index is unchanged.

Closing preparation adds adjacent scope-limited annotations and compares every owned code/test file's exact Bun-emitted bytes before/after comments. Final owning checks and bridge descriptors are recorded below and in the new compact record. No behavior/test/selector fix or full Nx host gate was performed. Root and same-Astra clear bounded Task1a integration after D1 removes only the evidence-limit AND from the product cancellation scenario; the qualification remains here, in the JSON record and adjacent comments. Only2.2b is checked; parent2.2 and whole C35 remain open.

Final comment-only owning epoch: exact Bun.Transpiler(loader=ts,target=bun) output is byte-identical for all six owned code/test files; only gate-control.ts source bytes gain17 accepted scoped notes. Focused owner/checkout63 pass,0 fail,251 assertions in12.95s; focused native checkout25 pass,0 fail,25 outer assertions in17.48s. Both forced strict roots pass. Fresh graph plus exact six-file boundary lint passes without skipped-boundary warnings; all343 OpenSpec items pass. Runtime fixtures retain their existing preloads/budgets and awaited native cleanup. Exact final source/doc/record hashes, explicit final formatting/OpenSpec/diff receipts and additive patch are sealed in the closing review packet. Full suites/build/installed/host/CI checks remain skipped and unclaimed. The later root final instruction conditionally authorizes only the exact11 owned paths for staging and a normal-hook local commit after explicit affected-metadata format/OpenSpec/diff/patch checks and an actual uncached staged tool-devsync:check:docs. The earlier read-only receipt itself grants no staging authority. All six code/test hashes remain at this checked epoch, so no runtime/type/lint rerun is required for D1 and status metadata. The private closing-task1a-v2 packet records the exact final metadata, checks and local commit outcome. Publication/default/host decisions remain separate.

## C35 Task1b private admitted checkout source/API handoff (ordered2.2c)

Task1b starts from committed Task1a HEAD5a52563394660c50e402fc6bdedbddb129c8fbe6. Root adopts Astra P1/P2 before implementation: mandatory fully awaited trusted callback, immutable registry-owned admission metadata and one live-identity validation at core entry outside modeled recovery; no per-Git or abandoned-operation containment claim. Facade-owned synchronous capture remains at early/final return sites before core umask finally. A fresh borrowed signal/readStatus object carries no disposer. Only actual local queue callbacks mint; no enrolled adapter or test mint exists. The revised private plan/addendum and exact source/test epochs remain in the ignored task1b-source-api-v1 packet; preparation1 and prior accepted C33/C35 artifacts are preserved.

New tests precede the real-queue extraction scaffold. The scaffold intentionally lacks runtime admission authentication; ordinary tests reach10 assertion failures with2 passes/24 assertions for forged/plain-metadata/stale identity and mutable metadata. No missing import, no-match or timeout receives behavioral RED credit. The registry implementation then passes12/0/38 before a small test-only post-await observation and final formatting. The real native contender and borrowed-owner cases already passed the scaffold and receive no fabricated RED.

An initial finalizer baseline command uses the wrong root cwd and matches no tests; it is excluded. Correct-cwd pre-extraction baseline passes early cancellation and reaches an authoring failure in the work-case's second asymmetric matcher. Its diagnostic observes the failure array replaced by a matcher after the first assertion; one combined assertion avoids that mutation. These finalizer authoring failures are not production negatives or proof. Final covering receipts and exact source/test pins are recorded in the source/API report; any later formatting/lint correction retains its actual epoch.

No formal counterfactuals or new Proof comments are executed/added in Task1b. Existing annotations moving with the private transaction retain historical source scope, not new qualification. C33 retained48/historical54 and Task1a accepted23/17, including C10/C12/C15/C16/C17 restrictions, remain unchanged. Ordered2.2c and parent2.2 stay open pending source/API review and a separate approved finite proof plan. No stage/commit/push, enrolled/identity/fetch/shared stage/verifier/installed/full gate/public route/default/host operation is authorized here.

Final source/API owning checks: combined owner/checkout/admission/core77 pass,0 fail,296 assertions in13.82s before type-only/test-authoring polish. Final new admission/core12 pass,0 fail,45 assertions in5.22s and finalizer regressions2 pass,0 fail,6 assertions in4.52s cover that polish. All25 unchanged native checkout cases pass with25 outer assertions in17.63s under the original scratch preload/30000ms and inner16000/20000/6000ms budgets. Actual Bun-emitted bytes for the three production modules are identical between combined77 and final source; this is per-file type-only continuity, not a bundled/installed claim. Final affected strict Dash/Tools roots and refreshed-graph exact six-file boundary lint pass0, with no skipped-boundary warnings. Initial strict typing (literal inference/closure narrowing) and12 scoped test-authoring lint findings remain preserved as authoring failures, not proof. Explicit final owned format/OpenSpec/diff/patch receipts and hashes are sealed in the private source/API packet. Full suites/build/installed artifacts/CI secrets/migrations/raw full Nx/host checks remain skipped and unclaimed.

## Accepted bounded2.2c Task1b admitted-checkout evidence

Root and same-Astra accept9 scoped joins across8 recipes from the single formal-flight-v1. Root acceptance SHA2569cdd3d3b414a650322e12781c3c255df08016c1f37c456d2a15df56955c987ef binds actual review/independent checks and the exact packet. All9 negatives return parent1/null and each owning restored positive0/null, with no STOP/retry, setup/timeout substitute or baseline salvage. The [compact admitted-checkout record](verification-c35-admitted-checkout.json) retains all18 raw/receipt hashes and manifest descriptors without embedding complete raw logs/file censuses.

Scope stays bounded: B01/B03 first Error-instance refusal only; B02 aheadAtArrival only; B04 early registry retirement, not native mutex release; B05/B06 first parent expected0/received1 plus controlled pre-comment core633 finalizer stage; B07/B08 reached returned classification/status subset, not every receipt member. Per-test expectation counts remain metadata. Only B07/B08 archive runtime fixture inputs (132 entries total); other cases retain frozen static builders/argv/native premises without invented equivalent ephemeral history. Control-flow stop/reap/one parent-close is not an independent syscall, arbitrary descendant/resource absence or controller-death certificate.

Actual execution used the frozen HOST namespace. Root's earlier default-sandbox namespace refusal preceded GO and is not a flight retry; no guard was relaxed. Q1 preserves owned callback settlement on a failing mutex assertion and its independent cleanup causes; the approved post-await not.toThrow observes membership lifetime even when outer adoption still holds the mutex. Source/API packet1, Q1 original/cleanup-only/final epochs, raw authoring failures and immutable old capsules remain preserved.

Closing adds exactly8 honest notes and whole-module Bun-emission comparisons for all6 owned source/test files, with unchanged test bytes. The accepted body relocation bridge and all48 historical annotations are correspondence only: no old48/54 or Task1a23 renewal. Final owning receipts/hashes will be sealed in the closing packet after appropriate focused checks. Only2.2c is under closing review; it remains unchecked pending final integration approval. No behavior/test/selector fix, fault replay, C34 import, parent2.2 or whole C35 closure, stage/commit/push/default/host operation is authorized by this preparation. Full suites/build/installed/CI/full Nx/host gates remain skipped and unclaimed.

Final comment-only Task1b owning epoch: whole-module Bun.Transpiler(loader=ts,target=bun) output matches for all6 owned source/test files before/after8 notes, and test bytes remain unchanged. Focused77 pass,0 fail,303 assertions in14.13s; native queued/preflight-term/recovery-signals/pending-work/pending-cleanup5 pass,0 fail,5 outer assertions with20filtered in3.13s. Both strict Dash/Tools roots pass. A fresh graph with explicit cache-directory override removal precedes exact six-file boundary lint0 with empty raw output/no skipped boundary. The compact record retains actual command/receipt/raw hashes. Explicit final11-file format/OpenSpec/diff/patch checks and exact final snapshots are recorded in the closing packet. No full25/helper/fault replay or unrelated broad test was added; full-suite/build/installed/CI/staged-doc/full Nx/host checks remain unclaimed.

Root and same-Astra clear bounded Task1b integration. Only2.2c closes; parent2.2 and whole C35 remain open. The compact record retains the reviewed proof/closing epoch; this later acceptance and subsequent exact11-path local commit use a separate private closing-v2 snapshot. Staged-document and normal-hook outcomes must be recorded from actual execution.

## C34 private accepted observations and closing boundary

The private implementation retains the8a936ade archive base and captured fixture commit23a9dcd3a3cd068475912b75ffa059cf1c819765. Actual buildPackage/buildPuniAssets, tarball and outside-consumer installation bind PUNI SHA25652f2a71eb9e5a1b1036a5c814cb2a460337e100cb69b153b14e4070366ba5bb3. Earlier source-bundle/native/systemd/package/namespace-emulation groups keep their own epochs; this is no new installed/default/host qualification.

Root and same Astra accepted72 canonical scoped negative/restored-positive pairs, plus separately human-selected report-text17 and encoder-policy40. The [compact C34 record](/apps/twilight-structure/twilight-dash/cli/docs/gated-payload-proof.md) maps every ID to acceptance/evidence SHA256 and retained limits. These are74 scoped observations, not74 independent guards or all Boolean arms. Original17/old23/40/46/47 absent originalGREENS, formal02 setup, the unused API GOv1, preparation failures and unreproduced composition stall remain immutable. NUL API2 never pairs with old native46/47.

Private closing adds only scope-limited adjacent comments, current documentation and a measured nine-module actual Bun-emission bridge. Candidate shared docs are append-only against C35 commit5a52563394660c50e402fc6bdedbddb129c8fbe6, preserving all its Task1a/2.2a/2.2b bytes and reserving2.2c; C34 uses2.2d. Do not replace newer shared files with this private older-base document. Final current-source scoped QA and closing Astra/root review are pending at this entry's authoring epoch and will be recorded below. Parent1.1/2.1/2.2, full script migration, live import/default/enrollment, publication and host gates remain open.

### C34 observed private closing checks (2026-11-12)

The closing change affects twelve paths: six production modules contain only scope-limited comments, four private OpenSpec documents change, the resources runbook changes, and the compact proof record is new. All nine production modules were actually transpiled before and after with Bun1.4.4: every emitted JavaScript byte is identical. The bridge is `/tmp/puni-c34-private-closing-js-bridge-v2.json` (SHA256 `9b7d7171df6e592843dec3d4c982aaa21bdbb50c32ed2bb83220edaac1606b11`). Three production source files are also byte-identical; six have comment-only source deltas. Tests and harnesses do not change during closing.

| Current private check                                                                                                           | Observed outcome                                                                                     |
| ------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------- |
| Exact selected Tools native API/transport/payload/FD4/native-authority cases, scratch preload, declared 30000ms per-test budget | 34 pass, 0 fail, 34 expectations, 5 files, 23.29s; all five actual systemd controls passed, no skips |
| Codec, composition/grammar and runtime-facade files, both lifetime preloads, declared 60000ms per-test budget                   | 48 pass, 0 fail, 80 expectations, 3 files, 6.66s                                                     |
| Four owning strict roots, forced build (PUNI, Dash, devsync, bun-output)                                                        | Exit0; all eight lib/spec referenced configurations covered                                          |
| Fresh Nx graph and uncached C34 TypeScript lint                                                                                 | Elevated graph v2 exit0, lint exit0; the initial sandbox graph socket-denial log is retained         |
| Current45 C34 paths, scoped Prettier check                                                                                      | Exit0; all matched files formatted                                                                   |
| OpenSpec all                                                                                                                    | 343 passed, 0 failed; bun-scripts has no issues                                                      |

The exact commands, native outcomes and captured stream hashes are in `/tmp/puni-c34-private-closing-focused-v1/receipts.json`. Both outer commands used one exclusive shared numericFD for stdout/stderr, closed it once, observed actual native exit0/null, and completed exactly one process-owner stop/reap without cleanup failure before proceeding. The Tools lane built current source bundle `dc97186dbaec5bab9f8766563681d3aa5da6b108894d0543605803247842ef29`; this is not a newly installed tarball. The earlier installed52f artifact retains its own qualification epoch. These ordinary checks introduce no new negative proof, widened deadline, formal retry or broad191/223 replay.

The first typecheck completion metadata was lost in a truncated tool response; its empty log is retained and the identical forced command was explicitly re-observed as v2 exit0. The first fresh-graph attempt wrote a graph while emitting sandbox Unix-socket denials; only the separately observed elevated v2 graph qualifies the clean fresh-graph claim. An initial documentation-writer syntax error occurred before execution and wrote no files; the corrected metadata writer and its log are retained. None supplies safety-proof credit.

The final closing packet binds current path/source hashes, the full private-base patch, closing-only patch and append-only5a documentation candidate. Task2.2d.5 remains pending final closing Astra/root acceptance. No current C35 Task1b composition, live import, installed recapture, host gate, publication, default change or parent2.2 closure is implied.

The corrected v2 bridge records actual Bun.version `1.4.4` separately from Node-compatibility process.version `v26.3.0`. Its predecessor remains immutable with the mislabeled runtime field explicitly historical. The three closing corrections change only metadata, bridge references and the JSON refusal-stage comment: JSON.parse remains unchanged, and that proof does not claim excerpt privacy or payload admission. The existing34/48 healthy observations carry only through exact current emitted-program identity and unchanged test/harness hashes; no runtime replay occurred for these corrections.

### C34 live composition acceptance epoch

Root and same Astra accepted bounded private C34 closing v3 before this import (`/tmp/puni-c34-private-closing-root-accepted-v3.json`, SHA256 `fe34804a6a1c8a3f80163f2609d3d25f894140b6a0a96e868a356fb5ca1b7071`). Earlier pending-private-acceptance wording in the sealed suffix is historical and is preserved. C34 now composes onto the actual C35 Task1b checkpoint58967cb0808939f1e5c8318e9c3139a260d72739, preserving its closed2.2c and all earlier Task1a/C33 records. Current combined caller/native-exit checks and fresh installed-package recapture are pending at this import epoch; private positives and the earlier installed52f artifact do not qualify that composition. Task2.2d.5 remains open for combined closing review. Parent2.2, defaults, enrollment, full gate, publication, host activation and the whole migration remain open.

### C34 actual combined589 composition checks

The actual isolated CLI tree starts from committed Task1b58967cb0808939f1e5c8318e9c3139a260d72739. Fresh preflight found18 exact source/test/runbook preimages and23 absent additions, with no conflict. The import installs only the41 accepted private-v3 bytes. Four current Task1b documents retain their entire original bytes before the exact sealed C34 suffix; the new tasks/verify DTV paragraphs explicitly distinguish accepted private closing from combined review. Task1b2.2c and all C33/Task1a history remain preserved. No source implementation or test file changed after this exact import.

| Actual composed-source or installed check                                                                                                         | Observed outcome                                                                                                                                                                                                                                                   |
| ------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Tools C34 native34 plus owned C35 checkout25, scratch preload and declared30000ms per-test target budget                                          | 59 pass,0 fail,59 expectations,6 files,44.69s; all five actual systemd transport controls passed                                                                                                                                                                   |
| Four gate/core/admission/control files, native-exit and three C34 codec/composition/facade files, both lifetime preloads and60000ms target budget | 151 pass,0 fail,409 expectations,8 files,16.47s                                                                                                                                                                                                                    |
| Named host-job/calibration callers inside real same-UID/GID user+PID namespace and private proc mount                                             | 15 pass,5 skip,0 fail,85 expectations,2 files,10.53s; five real-scope cases explicitly unavailable because that namespace could not connect to the user bus                                                                                                        |
| Fresh native helper suite with installed and source-boundary controls                                                                             | 27 pass,0 fail,27 expectations,1 file,10.58s;25 installed controls, including the available installed real-systemd case;2 source-boundary controls: `queued-before-transition` and `environment-close-fault`                                                       |
| Installed protected executable with poisoned startup inputs and Bun/Git-only PATH                                                                 | 15 commands passed their exact expected statuses, including namespace aliases, private help/completion/refusal and actual Burokrat/Dash/Navigator operations; preload sentinel absent                                                                              |
| Installed helper in a measured separate user+mount+PID namespace with fixed common shell paths denied                                             | Actual dash/bash EACCES, node path realpath ENOENT, healthy installed native helper0; no spawned-node-probe or universal executable-absence claim                                                                                                                  |
| Installed helper through current shared run and calibration callers                                                                               | Both payload statuses37, two released job records and exact original argv; explicit emulated scope counters, separate from actual systemd controls                                                                                                                 |
| Real C35 local admission/core→tracked native Bun worker→installed C34 run/calibration                                                             | One pass,0 fail,20 expectations,6.89s under unchanged12000ms bound: worker37 and both nonzero work/child causes, original attachedHEAD restoration, queue-token withdrawal, independent native owned/value reacquisition and released job/argv records all reached |

Every successful outer command receipt records actual native0/null, a single exclusive numericFD for stdout/stderr, one parent close and exactly one completed process-owner stop/reap. Native fixtures remain retained for evidence until cleanup has completed. Synchronous installed alias probes separately record the actual optional signalCode field as absent/undefined, with timeout/max-buffer false; they are not mislabeled as asynchronous native-null observations. No direct-child status, native EOF or wrapper result becomes descendant/cgroup/hold/resource release authority.

The fresh package capture is an owned disposable fixture commit75533004d26f701d7457fb22590d8972a3413399, tree df6b6237d18b24b124b0f01b69626f8702543f20, containing the589 archive plus45 current overlays. Actual buildPackage/buildPuniAssets, local tarball packing and outside-consumer installation each completed. New tarball SHA256 is c8f9532da1ed605ea46b1deecaba9a35d481a443227074753749fd2db1f691d8. Its installed PUNI SHA256 is52f2a71eb9e5a1b1036a5c814cb2a460337e100cb69b153b14e4070366ba5bb3: this byte identity with the earlier artifact is an observed new deterministic build/install, not borrowed earlier proof or a published revision. Seven programs and thirteen delivered asset/manifest/document files match their freshly built counterparts; delivered sourceRevision and toolkit identity bind755. The exact pack/install argv, source overlays and asset pins are in `/tmp/puni-c34-live-artifact-provenance-v1.json`, SHA256 `a4a96f8b1c0a9496a59490bb5398ebff70fd33b80592bfc906196b588c6c69a8`.

The current plain test source bundle e59b997fc1df83c2797fbb4b8b056f2242335365234554b693c49ef3cb92dd96 and the earlier private source bundle dc97186dbaec5bab9f8766563681d3aa5da6b108894d0543605803247842ef29 retain distinct source epochs. Their direct Bun.build mode is separate from the installed producer's committed closed-module capture, virtual import plan, env:disable, whitespace minification, compiler pins/transforms, seven-program assets and protected hashbang. Source-bundle success is not installed proof. No public installed C35 gate route is added or claimed; the new real composition is a bounded trusted closed-API orchestration.

The post-DTV source freeze records7622 code/configuration inputs; all remained byte-identical through the actual runtime/build checks. Only the two newly appended DTV paragraph separators needed formatting, with both Task1b prefixes and sealed C34 suffixes verified byte-exact. Final verification text is a later documentation-only addition, outside those code/configuration inputs; it changes neither the nine accepted C34 programs nor the captured package README/LICENSE/NOTICE. Forced four strict roots/eight referenced configurations, fresh Nx graph, uncached owned lint, OpenSpec343/0 and Git diff checks passed at their recorded epochs. The final appended document receives its own scoped format/OpenSpec/diff check.

Excluded orchestration/oracle attempts remain explicit: the original named job selector matched0 because the owning files register outer namespace tests; corrected orchestration establishes the actual namespace before selecting inner tests. Initial format warnings named only the two new DTV separators. Installed alias wrapperv1 wrongly required synchronous signalCode null; v2 incorrectly expected a literal -- in Optique help; v3 omitted the candidate Git-init prerequisite before bootstrap. The corrected v4 uses the existing contracts and actual fixture prerequisite. The direct composition v1 wrongly expected no failure records for nonzero37; v2 confused low-level native owned with queue completed. Their actual0-pass/1-fail captures and saved outcomes are retained, never relabeled as product failures, safety negatives or original GREENS. The final fresh v3 asserts the exact established two work37 causes and native owned/value contract. No source fix, formal mutant, deadline widening or replay of the passed59/151/27 suites was used for those corrections.

The compact final review packet is `/tmp/puni-c34-live-integration-review-package-v1.json`; it binds the actual current45 paths, Task1b preservation, complete patch, source/package identities, successful and excluded epochs and scoped QA. The accepted72 canonical negative pairs plus separate human17/40 observations retain their earlier private scope and exclusions; these new ordinary positives do not add a guard count. Final combined Astra/root review, local commit and any wider integration remain pending. Parent2.2, enrollment, default changes, full gates, publication, host activation and the whole migration stay open.

### C34 bounded integration acceptance

Root and same Astra accepted the actual combined source, new local build/install provenance and genuine closed-API checkout-to-installed-job composition at the recorded limits. F1 is addressed: the fresh27/0 helper suite contains25 installed controls and2 named source-boundary controls; no raw outcome or prior proof was renewed. Root independently verified the original107 pinned artifacts,7622 live and captured code/configuration inputs,45 snapshots,41 accepted private files,10 native receipts and13 delivered asset pairs. Its F1 check verified96 current pinned references,44 unchanged source files and patch sections, and the exact single-row correction. The final source packet is `/tmp/puni-c34-live-integration-review-package-v2.json` (SHA256 `9e83854454430335af2e551c742e74702eac056a6c01025a80ef802077b4a987`); the final scoped Astra review is `/tmp/puni-c34-live-integration-f1-astra-review.json` (SHA256 `1ab50306d07a5991dff0608c84701a2fd8a1f8293a210e1a43a1f369600bc571`).

Only task2.2d.5 closes. The two-file status update intentionally changes that checkbox/acceptance sentence and appends these current dispositions after the preserved reviewed epoch. Production/tests, all six excluded orchestration attempts, actual namespace skips, explicit emulated-counter limits and historical72 scoped pairs plus human17/40 retain their exact qualifications. Local commit checks are recorded separately; no public installed C35 gate, host/default/enrollment/activation/publication, parent2.2 or whole-goal closure follows.

## C35 borrowed host-job control ordinary implementation (bounded2.2e)

BASE remains c8018843e6ff6827f7d97b67ff986cc717656578 in the isolated feat/puni-cli-composition tree. Run and calibration borrow only a captured subscription; ordinary CLI dispatch still supplies none. Historical2.2a–d and all existing proof bytes/claims remain historical. This record grants no new R5 credit and closes neither parent2.2 nor task2.2e.5.

The connected behavioral RED used `PUNI_C35_JOB_CONTROL_CAPTURE=/tmp/puni-c35-task1-evidence/red-authorized-native bun test --preload ./tools/test/scratch/preload.ts tools/tool-devsync/src/job-control.test.ts --timeout=30000`: both actual run/calibration failed the duplicate-owner assertion, expected INT/TERM/HUP counts[1,1,0], observed[2,2,1]. Earlier fractional-poll and sandbox-EPERM setup epochs are excluded. The raw RED log and native exits are preserved in that evidence directory; the first wrapper printed the log and did not persist Bun's own exit code.

Final connected ordinary GREEN uses the same command with capture `/tmp/puni-c35-task1-evidence/sealed-native`:16 pass,0 fail,48 expectations. It covers actual run/calibration listener ownership/parent usability, actual startup INT/TERM and standalone HUP, actual synchronous gate INT, independent pool/native-holder cancellation, external TERM transport with qualified payload143 versus parent130, sequence replay/new INT receipts, held actual FD4 observations for both operations, and separately labeled transport/report and native-callback dependency emulations. Every owning native receipt records exit0/signal null, and every owning cleanup receipt reports settled with no failures. The twelve-second observation watchdog and eight-second owner cleanup remain unchanged. One intervening startup-term watchdog expired before fixture pool-path/checkpoint creation with empty output and null native fields; its owner settled, and that epoch receives zero behavioral/R5 credit.

Dash `bun test --preload ./src/runs/testing/format4-lifetime-preload.ts --preload ./src/runs/testing/format5-lifetime-preload.ts src/ops/job-control.test.ts src/ops/gate-control.test.ts --timeout=60000` reports23 pass/0 fail. Actual inner namespace execution of job-run, calibrate and host-pool-mode with both preloads and60000ms per test reports106 pass/11 skip/0 fail; all11 skips cite unavailable user systemd bus. The final native queue simplification separately reran the actual inner holder/deadline consumers:2 pass/43 filtered/0 fail. Existing Tools gated-observation tests with scratch preload and30000ms report12 pass/0 fail. These are ordinary regressions, not renewed C34 fault proof or installed observations.

Owned uncached ESLint uses a freshly generated readable default Nx graph with NX_DAEMON=false/NX_ISOLATE_PLUGINS=false and no graph/cache/root overrides. Dash discovers both new files under src, Tools' existing repository-wide inputs include its new runner and Dash fixture, and default/^production inputs remain. No project, dependency, boundary allowance, provider route or default changed. Four strict roots, scoped format and all-OpenSpec validation commands, full outputs, SHA256 pins and the complete patch are bound by `.superpowers/sdd/puni-c35-borrowed-job-control-plan/task-1-report.md`.

All borrowed controls are source-boundary. No fresh PUNI build/install receipt, installed borrowed caller, real systemd lane, shell-absence lane, h2/h4 gate, host action, mutation fault, new Proof comment, commit or push occurred. Existing shell-backed fakeSystemdRun is emulated telemetry and does not prove shell absence. The earlier C34 distinction of25 installed helper controls plus2 source-boundary controls remains unchanged and is not renewed. Independent source/API review and a separate finite R5 decision must precede any fault or commit.

## Bounded2.2e ordinary review repair round1 (F1/F2)

The original ordinary packet at /tmp/puni-c35-task1-evidence remains unchanged. Its complete patch526bc0738146a9f5e819f884f347ff84d1eb30a0618bc61c33376fe69af9f615 and source-pins32416618f8b8b948f9a08ff578b00b808e739b659f289982bd5307d148ec2a8d identify the reviewed predecessor. The original report is archived exactly as task-1-report.ordinary-v1.md (SHA256583f6aa594b5cb73f887f647304c8485a904f11ee6b9434d69d3d4a7449ca64e); the sibling task-1-report.md appends the successor report. BASE remains c8018843e6ff6827f7d97b67ff986cc717656578.

Root adopted the two bounded P2 findings from the same-Astra source/API review (Markdown SHA256f760196407a046b35cebf3bec7fc067cb5ade7f14a6161c9ee45724563b4a146). F1 showed that a throwing retirement callback replaced captured operation/deferred-delivery causes. F2 showed that cancelled-without-control threw before checked withdrawal of this known admitted-but-unprepared target. Both are explicitly broken-dependency cases; the current healthy cancellation producer was not observed leaking or losing causes. F2 qualifies the earlier broad withdrawal-authority wording for that invariant-failure branch.

New evidence is exclusively /tmp/puni-c35-task1-fix1-evidence. Before each source repair, the Tools owning command with scratch preload,30000ms per test and existing12000ms native observation/8000ms cleanup captured its first causal RED. Selector retirement-operation produced0 pass/2 fail because the operation/retirement identity assertion received only the retirement Error. After F1 repair, selector retirement-|operation-failure- produced8 pass/0 fail, covering concurrent operation/retirement, delivery/retirement and unchanged sole causes for both entrypoints. Then selector missing-provenance-(run|calibration) produced0 pass/2 fail at known-unlaunched withdrawal: expected released, observed starting. After F2 repair, selector missing-provenance- produced4 pass/0 fail, including concurrent checked-withdrawal failure. Every RED/GREEN Bun exit is persisted; no shell-wrapper status substitutes for it.

The F2 projection returns cancelled at the existing native-lock module boundary after actual admission but starts no target native helper and observes no control. It therefore claims no target native cancellation/termination. The independent holder is actual and remains intact; fixture cleanup of a failed/unchanged unlaunched reservation is separately performed through the original checked API after the owning assertion. The concurrent-withdrawal case retains missing-control plus the original withdrawal Error and keeps the reservation charged until that separate fixture cleanup. No source change releases prepared/launched jobs or catches arbitrary native acquisition throws.

Current full owning native suite reports28 pass/0 fail/84 expectations (78.70s). All original16 positive/retention scenarios remain and12 new F1/F2 cases are included. The new narrow lease test plus existing GateControl/adapter tests report24 pass/0 fail/92 expectations. Fresh actual inner job-run/calibrate/host-pool-mode with both lifetime preloads and60000ms per test reports106 pass/11 skip/0 fail; all11 skips retain user-systemd-bus unavailability. Current strict roots, uncached owned ESLint with a fresh readable default Nx graph, nine-path format and all-OpenSpec validation are pinned with the exact reviewed-to-current delta and full BASE patch in the appended task report.

The old12s pre-fixture startup exclusion and all previous partial epochs remain historical and unexplained; no watchdog budget changed or received proof credit. No formal production mutation, new Proof annotation, Git index write, commit, push, host action or default/public-route change occurred. This ordinary dependency RED/GREEN does not authorize a guard-removal recipe. The successor task-1-r5-proposal.md remains NON-GO and now accounts for retirement-cause preservation and the actual J12 ordinary design. Independent successor source/API review, finite R5 approval and fresh standalone installed readiness remain open; all borrowed controls are source-boundary. Task2.2e.5, parent2.2 and the whole goal remain active.

## Browser runner Bun integration (2026-11-17)

The CLI worktree now carries the existing WBS Browser implementation and its actual dispatch control. The production change is JSDoc plus the two inner Playwright launches selecting `process.execPath` instead of `node`; all three Browser modes share those calls. Both existing files were outside selected956, so their explicit preimages extend the source record to958. The tested runtime cohort is `4f9dea79a480835f7709af61a76aa2139d6827e6a99846712340e70cc3437400`.

Root applied the test first. Actual portable fixture creation, committed Git checkout, Bun build and Playwright discovery/execution completed before the intended assertion failed at line763: both executable positions were `node` rather than the selected Bun path. The test deliberately supplies a node-named Bun alias to reach this observation; this is not real Node execution or evidence of operation without a node name. After the two runtime selections changed, the same test passed and checked the resulting non-certifying publication.

The selected command was `bun test --preload ./tools/test/scratch/preload.ts ./tools/tool-devsync/src/browser-level.test.ts --test-name-pattern '^uses the selected Bun executable for real Browser discovery and execution$' --timeout=30000`. The body also has an explicit30000ms budget; the outer observation was180000ms. Full-file execution omitted the selector. Root used escalated local test permissions for native pipe/Git/Playwright access; no network install or browser page was requested by this fixture.

| Check                                  | Actual result                                                               | Raw SHA-256                                                        |
| -------------------------------------- | --------------------------------------------------------------------------- | ------------------------------------------------------------------ |
| Old runtime, new control               | 0pass/1fail/15filtered/4assertions; first failure was the executable vector | `a3a0a15952d03580bcb4bedf9a6b948e3bb490e11001e7ba8fbc553be14c476e` |
| Bun runtime, selected control          | 1pass/0fail/15filtered/12assertions                                         | `42b92937f161cde944b5ee551dc819110db0afc33883eac0a67d8f65028dd35b` |
| Full Browser runner file               | 16pass/0fail/110assertions in3.65s                                          | `bc70927c598f7e200c3a3b171f49ce5e54a85c31cc60fc2561aca858bc3167e2` |
| Strict ESLint, both files              | 0errors/0warnings                                                           | `88b28a840361b1ddefb4927f57197417e02aab5eac0b084885c0171d32be7078` |
| Configured Prettier, both files        | all matched                                                                 | `17aa973d3f004560237d9a95171210b0671deff23d61628eecf7322ff5938f20` |
| Normal tool-devsync lib/spec typecheck | exit0, empty output                                                         | `e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855` |

Exact original commands, logs, settled/reaped receipts, closed transcript descriptors and matching958/602/371 source checks remain under `/tmp/puni-cli-browser-bun-live-v1/{red,selected,full,lint,format,types}/native.*`. Astra source review is `/tmp/puni-cli-browser-bun-integration-astra-v2.md` (`dba57c34255e5a88189081e68547d26a6ad53f4135796ace1fabb5e6200d528d`).

This establishes the shared Browser runtime selection and its existing runner tests. The fixture exercises portable collection with a process-level Playwright case, not a WBS browser page or a fresh ordinary/packaged mode run. It adds no installed client command. Performance still needs its coherent current-WBS service/native-session dependencies, rather than an isolated runtime-word substitution. The remaining owned-script ports, actual operation-failure controls, client embedding, C35 closing proofs, public heavy-gate cutover and full host gates remain open; no parent checklist entry is closed by this record.

## Forge coherent candidate first-observation boundary

[Forge first-observation receipts](/openspec/changes/puni-cli/verify.md#forge-coherent-candidate-first-observation-boundary) record the pre-change observations and the checks still unrun.

### Current source-cold-v2 first owner (2026-11-18; implementation checkpoint unrun)

The selected real public request decoder ran under /tmp/puni-cli-cold-request-first-live-v3/coldRequest/native.{log,receipt.json,validation.json}: 0pass/1fail/19filtered,3expects,86ms. Historical decoding and both independent golden digests passed before the new current request reached the old source readClosed refusal. Later current-request negative tails were unreached. This is feature absence at the complete request boundary, not a removed-guard observation.

The current source implementation checkpoint preserves source-startup-manifest.ts byte for byte and provides a separate current producer/router and consumers. Its new tree/image owners and implementation types/lint/runtime are unrun. Current HTTP/container/PUNI-Nx custody, loaded supervisor closure, remaining shell/client/CI retirement and parent2.3d.3c stay open. Earlier installed, marker and historical source observations retain their original epochs and scope.

### Private current Bun startup checkpoint — 2026-11-18

The reviewed25-file current routing/physical installation checkpoint passes19 selected tests134 assertions: current request1, exact public packaging importer1, real installed-tree mutation controls5 and numeric-user Bun image controls12. Its normal PUNI/remote-scripts/devsync/Burokrat type roots pass atd642adc3. The frozen historical source module remains exact; current readiness/runtime asset closure is still incomplete.

An earlier8-file regression group passes109 tests351 assertions with diagnostic Nx instrumentation, and real supervisor TERM passes1/17. Removing the instrumentation reproduces the poisoned-state waiting failure; Linux cleanup completes, but task ownership cause remains open. The loaded-SDK owner currently fails SETUP after25 assertions at copied-graph dynamic/package resolution, before any SDK-change feature verdict. Original Bun compiler output/metafile206inputs is retained to repair that fixture without inventing graph completeness.

[Self-contained original commands, transcripts, receipts and source epochs](verification-private-current-startup-20261118.json) retain the exact scope. Loaded/runtime/native asset qualification, current HTTP/container readiness, shell retirement, remaining faults/quality/gates and integration remain required. No parent task tick or full-goal completion.

## 2026-11-21 — Compose service inventory discovery (partial1.1)

The independent consumer collector now finds standard Compose filenames and override variants
in arbitrary and hidden directories. It records service command/entrypoint and post_start/pre_stop
bodies at their structural locations, preserving null, empty strings/vectors, exact arguments and
complete configuration identity. It neither evaluates interpolation nor treats container operands
as host files. Root and service references retain image inheritance and include-only execution.
All Compose sites remain unresolved pending image, mount and merge qualification. The current
output scope extends to entrypoint-package-nx-github-compose; declaration schema1 stays exact.

Evidence: [verification-compose-inventory-20261121.json](verification-compose-inventory-20261121.json).

| Check                                        | Observed                                                                          |
| -------------------------------------------- | --------------------------------------------------------------------------------- |
| Complete consumer/inventory/workspace suites | 162 pass,0 fail;3 files;378 assertions                                            |
| Strict types and lint                        | Six source/test roots and six owned TS files pass                                 |
| Controlled faults                            | 17 independent omissions fail and restore exact bytes/modes                       |
| Actual repository consumer capture           | 767 sites,547 unresolved,including three dev Compose sites;not accepted inventory |
| PUNI root help with file-backed output       | Native exit0,normal owner/descriptor settlement                                   |
| Existing CLI parser/process cohort           | 69 pass,13 fail;pipe-output EPERM remains a separate blocker                      |

The initial Compose feature run has17 selected failures before discovery exists. A separate
null-hook RED proves a required lifecycle command cannot inherit an image. Ordinary cases cover
current command forms, hidden override names, exact metacharacter/empty operands, entrypoints,
lifecycle hooks, inherited/include-only references, malformed service/hook/vector input and
changed image/mount/environment/unknown settings with unchanged command bodies. An active Bun
declaration cannot qualify the actual captured container command site.

Faults independently remove family/field/hook discovery, scalar/vector/hook/service validation,
configuration identity, unresolved admission, inherited/root references, explicit null capture
and the native parser diagnostic witness. Scalar, hook-array, hook-object and missing-command
controls prove contextual diagnostics while later rejection remains. The unresolved-admission
control assesses one actual command site; it is not complete-graph acceptance evidence. Every
owner settles before restoration. Final lexical bridges ignore comments/whitespace and one
explicitly observed optional argument trailing comma in the parser probe; no broad token
normalization or repeated native fault sweep is used. Formal Astra review remains pending.

The first consumer cohort also exposed three existing parser probes failing async process output
under pinned Bun1.4.4. Their saved pre-change source reproduces all three failures. Synchronous
descriptor writes restore their unchanged output and malformed-parser assertions. Adding the
complete workspace suite then exposes eight old native Git/FIFO-proxy failures before their
intended oracles. Its source matches V110 exactly before repair; generated tiny diagnostic and
NUL-framed byte writes now use writeSync, retaining every test, guard and expected refusal. The
final full162-test run passes. These fixture repairs do not qualify the distinct CLI output path.

The temporary type configuration first omitted absolute typeRoots; its two missing-type-library
diagnostics are setup failure, followed by a successful corrected strict run. PUNI's82-case parser
cohort separately has13 pipe-backed native failures with EPERM, while in-process grammar cases
and actual file-backed root help pass. No CLI runtime source is changed and no installed alias,
signal/output or artifact-delivery completion is inferred. That pipe path still needs diagnosis.

The implementation follows the documented command/entrypoint inheritance distinction and
lifecycle fields in the [Docker container specification](https://docs.docker.com/reference/compose-file/container-spec/)
and [service reference](https://docs.docker.com/reference/compose-file/services/). Discovery remains
a bounded service-field reader,not a complete Compose parser or container execution certificate.
Dockerfile,Kubernetes/Ansible,generated/remote/runbook and launch-selected custom Compose files
still require collectors and qualification. Counts do not establish owner/replacement/client
coverage or Bun compliance. Tasks1.1/1.1b remain open,as does the whole PUNI/entities goal.

All nine original obligations,all13 fact families/all15 historical guarantees,WBS/settings/catalogue
closure,warm rollup performance,frozen scheduler identity,installed CLI aliases/Bun client migration,
exact-SHA h2/h4 gates and authorized delivery remain. Astra remains unavailable until recorded
2026-11-22 10:09AM,timezone unspecified;no new agent or retry occurred. No protected archive/MCP,
WBS runtime,CLI runtime,historical identity,public commit/push/PR/merge/deploy or host gate changed.

## 2026-11-21 — native output environment correction

The earlier pipe-output failures are sandbox restrictions. Original probes are restored while Compose coverage remains; the proper native cohort passes244/0. Two copied Git guard omissions expose false greens inside restriction and fail as intended outside. See [the primary record](/openspec/changes/puni-cli/verification-native-output-environment-20261121.json) and [incident catalogue](/docs/findings/checks-that-cannot-fail.md) for source-bound evidence and qualifications. All inventory/client/container/review/gate obligations remain open.

### Docker execution inventory — 2026-11-21

Dockerfile/Containerfile discovery now retains complete unresolved build/image files and ordinary RUN, CMD, ENTRYPOINT, HEALTHCHECK and ONBUILD physical spans. Continued lines and CRLF bytes stay exact; heredocs, escape directives and custom frontends remain whole-file opaque boundaries. No image operand is resolved against a host file. The output scope is entrypoint-package-nx-github-compose-docker; declaration schema1 remains unchanged.

Final actual-workspace consumer/inventory regression passes175tests/455assertions across3files; all5 changed roots pass types and effective lint. Ten independent omissions fail at their own named assertions, restore exact bytes/modes after reaping/descriptor closure, and each restored control passes. The unresolved-reason proof is diagnostic-order evidence: the later unknown-runtime guard still refuses. [The compact record](verification-docker-inventory-20261121.json) owns receipts, source identities and limits.

Actual current capture finds803sites/583unresolved, including36Docker sites across12files:24instruction bodies and12whole-file references. This is additional visible migration work, not accepted exhaustive inventory or Bun compliance. Task1.1c stays unchecked pending formal Astra review and qualification; custom build-file selections, image/stage/frontend/mount semantics, other infrastructure/generated/remote/runbook collectors and actual script conversion remain.

Fresh PUNI package integration builds, packs and installs, then source selection refuses duplicate raw PAX identities (3pass/1fail,32assertions,50.74s). The protected archive implementation is unchanged; later source/installed Browser, Performance, aliases and client checks are unreached. The original complete objective and host/delivery gates remain open.

## V123 — Bun backend probe and refreshed inventory

The historical PAX refusal above is superseded byV119's complete package success and
the freshV123 success, not by weakening archive validation.
[The current probe record](/openspec/changes/puni-cli/verification-backend-probe-20261121.json)
owns all receipts, source identities, eleven qualified fault/restoration pairs,
temporary-storage premises and exclusions. `puni dash|d dev-probe be ORIGIN` now
embeds the former backend auth-probe behavior in Bun HTTP with the same HTTP200,
anonymous-user and feature requirements. Both aliases execute healthy/HTTP201/
authenticated cases from the actual freshly packed/installed package after deleting
its producer checkout/output. Whole package4/0/549, source/root114/0 and actual
standalone Dash134/0 pass; scoped types/lint/format and343OpenSpec entries pass.

The finite table lives in that change's verify record. Removing response validation,
individual user/type/dependency checks, HTTP status, redirect policy, timeout, exact
endpoint, typed dispatch or blank-origin grammar fails each named owning assertion;
every restored case passes. The timeout negative settles through the fixture's20s
release instead of abandoning pending IO. Envelope omission is not per-conjunct proof.

Fresh current discovery still finds803sites/583unresolved:264observed Bun,73shell,
11Python,69external and386unknown. This remains the finite entrypoint/package/Nx/
GitHub/Compose/Docker collector scope; other infrastructure/generated/remote/runbook
collectors and typed declarations remain incomplete. It is neither accepted complete
inventory nor Bun compliance. No old script is hidden or classified away: the
backend shell/deployment caller remains until explicit installed selection migrates,
alongside MCP probes and the remaining script families. Parent2.3/1.1, formal Astra
review, all nine original requirements, real clients, full gates and delivery remain
open. No public commit, push, PR update, merge, deployment or activation follows.

## V124 — retire the backend probe's Bash entrypoint

The [PUNI caller verification record](/openspec/changes/puni-cli/verification-backend-caller-20261121.json)
and its adjacent failure-proof table own the complete evidence. `bin/dev-be-probe.sh`
is removed; its protected Bun replacement forwards to explicitly selected installed
PUNI. The actual manual deployment caller preflights the grammar before Git/SSH and
uses the embedded operation for later health. Forty-eight source/caller tests pass,
and the genuine current package session passes4/0/558, including installed caller
preflight/HTTP health after producer checkout/output removal. Scoped types/lint,
deployment shellcheck and343OpenSpec entries pass.

Twenty-two current variants fail their owning assertions and pass restored; two
repeated startup flights add actual preload-marker evidence, for24flights. Earlier
pre-rename pairs and a classifier failure receive no additional current-variant
credit. Diagnostic-only file/main cases, whole-boundary completion coverage, ABI
versus installed semantics, native timer/pipe limits and selected-code trust premises
remain explicit. This adapter is not a sandbox for arbitrary selected module code.

The real deployment body and MCP helpers still contain unported Bash. Discovery
finds803sites/583unresolved, with264Bun/72shell/11Python/69external/387unknown.
Its protected env-S Bun entrypoint has resolved program identity but unknown static
runtime; full prefix qualification and the remaining collectors/declarations remain
owed. Two broader workspace checks still fail on agent output and missing fixture
inputs; all assertions and historical frontend captures remain. Formal Astra review,
the nine original requirements, real clients, whole gates and delivery remain open.

# Bounded Nx repair and pause — 2026-11-21 (V125)

The final workspace/backend caller regression is 79 pass, 0 fail, 331
assertions after declaring actual fixture/provider inputs and local E2E
agent-output settings. Two equivalent frontend-relative path expressions avoid
phantom cache inputs without changing their values or any assertion. See
`../puni-cli/verification-nx-inputs-20261121.json` and the V125 section in
`../puni-cli/verify.md` for commands and audit evidence.

The separate frozen-frontend setup refusal is reproduced with all seven edits
absent; its 22 selected cases remain unverified past setup. Historical profiles,
captures and pins remain unchanged. Complete inventory (803 sites, 583
unresolved), Bun/client conversion and host acceptance remain open. The user
requested completion of this bounded work followed by replanning; the broader
goal is paused. Proposed execution order lives in
`docs/superpowers/plans/2026-11-21-puni-completion-replan.md`.

## V139 — retained frontend selector fixtures during delivery repair

The complete historical profile owner now passes 176 tests and 600 assertions.
Its three setup sites use the existing authenticated retained materializer; its
four literal reconstruction readers use the same retained package/lock assets.
The unchanged materializer, selector, original pins, mixed-input refusals and
reconstruction checks still own admission. The no-Vite HTTP selection case also
passes through that materializer. The initial setup failure and intermediate
170-pass/6-fail run are preserved in the
[native verification record](verification-retained-profile-20261122.json).

This repairs fixture dependence on moving workspace inputs. It does not qualify
the actual Vite producer, reconstruct a complete historical source closure,
close the remaining legacy HTTP cases, establish complete script conversion or
complete the full host gate. Those checks and formal Astra review remain open.
