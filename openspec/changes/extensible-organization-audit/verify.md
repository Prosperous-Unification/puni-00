# Verification

## Identity and scope

Started on a7ce4f740f15f433d709be724b6b724d0fd0118c; integrated #1084 without candidate-file overlap onto bda71c70ee40350db3f041e948a5607fe1ab8c20. Worktree /home/df/.codex/worktrees/3bee/puni-00. Bun 1.4.4 at /tmp/puni-leaf-delivery-bin/bun. Dependencies reused from identical bun.lock SHA256 983e79b374f112b2be6971188d9ad3e8cdfec29f50c0340fa23b62dafc28c9c6. No deployed database, commit, push, hosted job or extension activation.

Commands below use that Bun from the repository root. Private raw logs, exact invocation scripts and fault receipts are in /tmp/puni-632-proof. This is scoped implementation validation, not a full product release gate.

## Healthy checks

| Command / scope                                                                                                                                                                  | Observed outcome                                                                                                               | Private log                   |
| -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------ | ----------------------------- |
| bun test organization-audit-reader.db.test.ts organization-audit-vocabulary.db.test.ts testing/current-catalogue-database.db.test.ts (store-sqlite src paths)                    | 42 passed, 0 failed, 106 assertions after final SQL Proof annotations; native/private template schema and seed parity included | final-focused.log             |
| bun test project-administration.db.test.ts enterprise-sso-stores.db.test.ts (store-sqlite src paths)                                                                             | 77 passed, 0 failed, 508 assertions                                                                                            | consumer-repair-final.log     |
| bun test backend current catalogue fixture plus organization-audit-completeness, compute-provider, machine-credential-admin, resource-use and runtime-authority controller files | 152 passed, 0 failed, 972 assertions                                                                                           | backend-consumers.log         |
| bun test apps/wbs/be-01/src/migration-cli.db.test.ts --test-name-pattern 'applies, reports, and reverses the newest migration'                                                   | 1 passed, 0 failed, 10 assertions; actual CLI apply/status/down and restored schema                                            | migration-cli-final.log       |
| bun test libs/wbs/adapters/store-sqlite/src/migrate-down.db.test.ts --test-name-pattern 'pairs every migration on disk'                                                          | 1 passed, 0 failed, 121 assertions                                                                                             | migration-inventory-final.log |
| bun node_modules/.bin/tsc --build --force libs/wbs/adapters/store-sqlite/tsconfig.json apps/wbs/be-01/tsconfig.json                                                              | exit 0                                                                                                                         | typecheck-integrated.log      |
| bun node_modules/eslint/bin/eslint.js (all changed TypeScript files)                                                                                                             | exit 0 after final Proof annotations                                                                                           | lint-integrated.log           |
| bun tools/tool-git-hooks/src/hooks/migration-lint.ts (new migration.sql and down.sql)                                                                                            | exit 0; additive forward SQL, paired guarded rollback                                                                          | migration-lint-final.log      |
| bun node_modules/.bin/openspec validate extensible-organization-audit --strict                                                                                                   | valid, exit 0                                                                                                                  | openspec-final.log            |

Final format, migration lint, OpenSpec, exact source pins and diff checks are also captured by final-static.json / manifest.json in the private evidence directory.

## R5 observations

The corrected baseline reader ran against real SQLite and failed the future-vocabulary contract before implementation (reader-red.log). Missing additive schema failed the new vocabulary suite (vocabulary-red.log). Replacement through the view initially replaced legacy evidence under INSERT OR REPLACE; the negative failed before the explicit cross-store identity guard (view-replace-red.log). Malformed-envelope cases failed before their boundary validation (envelope-red.log).

Twenty-seven isolated production guard/dependency faults each exited 1 on an expectation failure, followed by exact source restoration: proofs/receipts.json, per-fault logs and source-identities.json. They cover vocabulary identity/storage CHECKs; frozen legacy routing, machine-token routing and vocabulary replacement/update/retention; extension admission, organization FK, append-only mutation and ID collisions in both directions; view replacement/admission and union reads; retained-evidence rollback refusal; reader envelope/JSON/object/flat-detail checks, opaque detail omission, organization scope/order; and the existing shared secret refusal on a future append. Two additional dispatch INSERT omissions separately failed current and future transaction-writer assertions (dispatch-proofs/receipts.json). All 29 fault variants were restored; adjacent Proof comments record these observations. Subsequent edits to these runtime/SQL sources add Proof comments only. Final healthy focused tests ran with those annotations.

Rollback tests use the real migrator and rollbackTo. They compare the complete physical recovery state and full name/hash ledger before and after refusal over retained extension evidence, absent down.sql, a directory in place of down.sql, and a changed applied migration hash. The directory is the deliberately unreadable-script boundary, not a chmod claim under a privileged user. Successful rollback preserves original legacy schema/indexes, original rows and legacy rows written after upgrade; it removes the temporary refusal table/trigger. No fallback, row deletion or historical rewrite is exercised.

## Failures and repairs

Baseline existing audit/project suites passed 90 tests / 726 assertions. An initial new reader fixture used incorrect Drizzle construction; that setup failure earns no proof credit, and the proper original-reader RED was rerun after correction. Initial types/lint/format failures were corrected and freshly checked. The first OpenSpec lookup used proposal; sdd-lean names the artifact intent, and the corrected lookup succeeded. A private final-check launcher initially used unsupported Bun stderr forwarding and failed before launching tests; corrected pipe collection produced final-tests.json.

The broader eight-file adapter regression initially reported 200 passes / 17 failures / 4203 assertions. Sixteen failures were current Project administration writers on the intentionally retained Space115 fixture without the new view; one was an SSO failure matcher naming the old INSERT. The Space fixture now overlays only additive audit120 and asserts that exact sparse ledger, preserving its legacy-step epoch. The first overlay edit missed its expected-ledger filter (51 setup failures); correcting that yielded the 77-test healthy run above. SSO still injects the actual legacy audit trigger failure and checks full transactional rollback; its SQL matcher now names the unified append boundary. The other six adapter files passed in the broad run, including current project/conformance and machine-token quota paths. No successful full eight-file rerun is claimed.

The newly merged current fixture initially exposed two old119 latest-name assertions; these were updated to120. Current runtime/resource-use rollback inventories and the stable CLI latest/baseline pair were updated. Genuine legacy replay, step-retirement and custody-specific predecessor lanes remain pinned; no production schema-absence fallback was introduced.

## Rollout boundary and remaining work

This completes the bridge implementation slice, including a tested transaction writer and guarded rollback. It does not remove the immutable legacy CHECKs: future extension pairs require only additive vocabulary inserts and matching guarded deletes, after compatible readers are deployed. No extension vocabulary is admitted now, and no existing action changes physical storage. Special machine-token counters and direct legacy writers remain unchanged.

#632's operational activation is still staged: deployment must establish that every serving audit reader and rollback candidate is bridge-compatible before a later widening. Existing migration capability discovery cannot prove that. No live readiness, blue/green rehearsal, full repository gate, browser run, hosted CI or newer-main integration is claimed. Parent integration owns the newer main and release checks; this worktree remains pinned to the tested base above.

### Broader SQLite suite after integration

The native SQLite CI shard trial exposed audit test assertions that still
expected the legacy insert or an unqualified missing-table error. The repaired
assertions identify the underlying SQLite refusal and continue comparing the
complete pre/post state. The move preview checks its actual audit-view insert
and rollback.

The retirement119 tests now establish the historical schema before taking
their snapshots and reapply its exact migration prefix. Replacing the prefix
with the current folder added audit120 and made the reapply ledger assertion
fail. The restored focused audit and retirement files passed 141 cases.
