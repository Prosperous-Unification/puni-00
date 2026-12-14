# Verification — organization ownership and access

## Slice 2.4A — browser credential evidence and explicit organization selection

The separate credential-evidence adapter uses verified OIDC claims, including a finite future `exp`, or a verified native session with a fresh `jti`; it hashes the exact verified token bytes. The identity-only OIDC port remains compatible. `GET /api/organization/memberships` never selects a sole membership. `POST /api/organization/active` selects a current membership and sets a purpose-specific signed cookie bound to local user, credential kind, digest and expiry. Both the browser access cookie and Bearer transport use the same verified-byte binding; an exact same-origin Origin is required even for Bearer-only selection. The SQLite access boundary rereads activation and membership on each resolution. Production composes evidence but still uses `NO_BOUND_ORGANIZATION` and refuses selection; 2.4B revocation and 2.4C stale-tab writes remain open.

Observed R5 faults on the isolated 2.4A branch:

[Verification evidence (faults, 20 rows)](https://github.com/Prosperous-Unification/puni-00/blob/6db46bae81162f9d9aaa9f30b3205d6357e25f80/openspec/changes/organization-ownership-and-access/verify.md?plain=1#L9-L30)

The proof comments adjacent to these checks identify the injected fault. The mounted real-JWKS case verifies an RS256 access cookie through the production OIDC verifier, joins its issuer/subject to a local SQLite account, selects a membership, and reads a protected route. It refuses invalid issuer, audience, signature, absent expiry, replacement credential and another account. Other negative cases exercise missing/malformed/past OIDC expiry, OIDC verifier infrastructure failure, native legacy/expired tokens, cookie tampering, cross-user and replacement-token substitution, duplicate/malformed organization carriers, ambiguous access carriers, foreign Origin, foreign selection and membership removal. OpenSpec targeted and all-item validation, typechecks and focused tests are recorded with final branch verification below.

Review rerun on the isolated 2.4A branch: `bun test` over `app.routes`, `http/elysia/identity`, `boot.db`, organization-selection and project-organization controllers, auth and OIDC integrations, the native runtime and organization cookie/credential units, OIDC evidence, and SQLite selection preview passed 170/170 across 12 files with 1665 assertions. The full `be-01` suite from its project directory passed 1604/1605 with one expected skip and 41868 assertions. Uncached `nx run-many -t typecheck lint -p wbs-be-01 wbs-auth wbs-store-sqlite wbs-contracts wbs-core --parallel=2 --skip-nx-cache` passed 12/12 tasks. Cached OpenSpec 1.12.0 `validate --all --json` passed 145/145 items (127 changes, 18 specs), and targeted `validate organization-ownership-and-access --json` passed 1/1. Changed-file Prettier and `git diff --check` passed. Canonical h2puni on `f6bbcb864375b76b723c788d1a8c1ccd9c2325fa` acquired the lock and printed that exact SHA, then failed at the two cross-project tests above while 119 Nx tasks passed. The cross-project corrections require a new-SHA gate.

After the cross-project corrections, the complete `wbs-contracts` suite passed 432/432 (1309 assertions), and the complete `wbs-mcp-01` suite passed 330/330 (1237 assertions). Removing either browser-selection exclusion independently made the production-document test fail (0/1 for GET, 0/1 for POST), then restoring both passed (1/1). Uncached `nx run-many -t typecheck lint -p wbs-mcp-01 wbs-contracts wbs-be-01 --parallel=2 --skip-nx-cache` passed all seven tasks. OpenSpec all-item and targeted validation, changed-file Prettier and `git diff --check` passed again.

Written as a spec-time plan; implementation slices record their observed evidence in their own sections below. Rows still marked Pending have no implementation yet; a check without an observed production-path failure is incomplete.

## Structural validation

- Spec-time `bunx @fission-ai/openspec@1.12.0 validate --all --json` exited 0: 127 items passed, 0 failed; this change had no issues. Other existing items emitted non-failing information and warnings.
- Round-2 `bunx @fission-ai/openspec@1.12.0 validate --all --json` exited 0: 127 passed, 0 failed; 27 informational archive-prerequisite notices and one unrelated `dev-deploy` purpose warning. `bunx prettier --write` and `bunx prettier --check` on all changed files, `git diff --check`, and the seven reviewed proposal intent counts (maximum 314 words) exited 0.

## Task completion and delta sync

- Tasks 1.2, 1.3, 1.4 and 1.5 are complete at the storage boundary (slice 1 below); every other checkbox remains open and archive is blocked.
- `organization-access`, `organization-onboarding`, `organization-domains`, `organization-realtime`, `organization-mcp` and `organization-migration` are new delta capabilities; main-spec sync is pending after implementation.

## R5 failure proofs — pending implementation

| Production-path check                        | Fault to inject                                                  | Test that must fail when broken               | Observed result |
| -------------------------------------------- | ---------------------------------------------------------------- | --------------------------------------------- | --------------- |
| Unique external identity and Dany resolution | Duplicate issuer/subject or Dany candidate                       | Mounted resolver and activation inventory     | Pending         |
| Complete legacy ownership/backfill           | Old writer creates unmapped project                              | Mixed-version activation preflight            | Pending         |
| Current membership and active organization   | Forge org context or remove member with live token               | Mounted be-01 read/write matrix               | Pending         |
| Cross-organization references                | Remove organization predicate in batch or import                 | Mounted foreign-reference write test          | Pending         |
| Role and final-owner guards                  | Bypass role check or demote final super-admin                    | Mounted role-action matrix                    | Pending         |
| Domain policy and TXT proof                  | Remove public-domain guard, use stale token, or lose policy file | DNS claim fixture through production service  | Pending         |
| Unique verified domain owner                 | Remove transactional uniqueness guard                            | Concurrent domain-claim test                  | Pending         |
| Invitation acceptance                        | Disable atomic consumption                                       | Expired/address-mismatch/replay mounted tests | Pending         |
| Join approval                                | Approve after domain suspension or twice                         | Mounted approval test                         | Pending         |
| Gateway admission/replay                     | Disable subscription or replay check                             | Live cross-org subscribe/replay test          | Pending         |
| Gateway revocation                           | Drop invalidation and remove lease/replay recheck                | Timed removed-member socket test              | Pending         |
| MCP delegation                               | Drop or forge org binding during upstream token translation      | End-to-end MCP-to-be-01 tool test             | Pending         |
| MCP current membership                       | Remove per-call check                                            | Removed-member live-token tool test           | Pending         |
| Rollback activation fence                    | Bypass durable marker check                                      | Actual swap-abort rollback test               | Pending         |

Additional production-path negatives are required separately for project, directory, step/allowance/schedule, dependency/batch, import/copy, and saved-plan/history/event authorization; each boundary must fail its own mounted foreign-resource fixture when its predicate is removed. Password-account email verification must fail when an unverified address is accepted; Auth0 linking must fail when email alone merges two local IDs. Domain checks must distinguish missing, unreadable and malformed policy, day-7 retained-proof success, day-14 suspension with retained owner, rotation and suspended-to-verified recovery. MCP cutover must refuse an active or restartable old writer before epoch advancement and fail old access, code and refresh use after restart, unbound direct-token fallback and a refresh-retry that loses delegation. Activation state must distinguish absent, unreadable and malformed marker/epoch, and the actual swap must refuse both WBS and MCP-store down migrations after activation. Record the observed command, injected fault and failed assertion for every task-specified guard; these are pending until implementation.

Every implemented guard needs an adjacent `Proof:` comment naming its injected fault and observed test. Test absence and unreadability separately wherever a policy file or trusted state distinguishes them. A command exit code alone does not prove the intended effect.

## Slice 1 — organization records (tasks 1.2, 1.3, 1.5)

Branch `batch-9/010-5-2-orgs`. One additive folder, `apps/wbs/be-01/drizzle/20260927120000_add_organization_records`, creates `external_identity`, `organization`, `organization_membership`, `organization_invitation`, `organization_join_request` and `organization_domain_claim`; its `down.sql` drops them children first. No route reads them, so the release is inert. Repository guards live in `libs/wbs/adapters/store-sqlite/src/{external-identity,organization,domain-claim}.ts`; the mounted-route halves of these proofs belong to tasks 2.3, 3.7 and 5.2.

[Verification evidence (faults, 5 rows)](https://github.com/Prosperous-Unification/puni-00/blob/6db46bae81162f9d9aaa9f30b3205d6357e25f80/openspec/changes/organization-ownership-and-access/verify.md?plain=1#L77-L83)

Each migration constraint (single legacy organization, invitation expiry and consumption, one pending join request, join-request resolution, domain challenge pair, previous-proof pair, owned proof) has its own `refuses a row that breaks …` case, and each failed alone when its constraint was removed. Removing the creation transaction left an organization behind (`Received: 1`); dropping the digest or expiry predicate from `promoteClaim` answered `verified` for a stale challenge.

Command: `env -u CLAUDECODE bun test libs/wbs/adapters/store-sqlite/src/organization-records.db.test.ts`, 21 pass with the faults restored.

Pre-activation rollback round trip: `rolls back before activation, taking only its tables and keeping users` passes; every existing rollback-list test now names the new folder.

## Slice 2 — ownership side tables (task 1.4)

Branch `batch-9/010-5-2-orgs-ownership`, stacked on slice 1. `apps/wbs/be-01/drizzle/20260927130000_add_organization_ownership` adds one `<root>_organization` side table per root (project, person, service_team, service, tag, work_item_type, external_system, saved_plan). The six catalog tables carry an organization-scoped `name` under `UNIQUE (organization_id, name)`. The legacy global name indexes are unchanged; Astra's design call was that no additive index can relax them. `ON DELETE CASCADE` lets the outgoing release delete a mapped root. `OrganizationOwnershipRepository.findUnmappedRoots` is the reconciliation that activation preflight (7.1) will require to be empty.

[Verification evidence (faults, 5 rows)](https://github.com/Prosperous-Unification/puni-00/blob/6db46bae81162f9d9aaa9f30b3205d6357e25f80/openspec/changes/organization-ownership-and-access/verify.md?plain=1#L95-L101)

`round-trips a populated previous schema, leaving every legacy row as it was` seeds the previous schema with linked roots, applies the migration, writes mappings and old-release inserts and deletes, reverses it, and compares every legacy table row for row.

The same-name case proves storage capability only; live two-organization naming belongs to task 3.2's mounted test. Pre-activation rollback keeps every root (`rolls back before activation, keeping every root`). Command: `env -u CLAUDECODE bun test libs/wbs/adapters/store-sqlite/src/organization-ownership.db.test.ts`: 19 pass. The earlier full `libs/wbs/adapters/store-sqlite/src` run had 789 pass and 1 fail; the failure is the `Bun.spawn` lock-holder case that also fails on an untouched main checkout on this host.

## Slice 3 — MCP store migration (task 1.6)

Branch `batch-9/010-5-2-orgs-2`, stacked on slice 2. `apps/wbs/mcp-01/drizzle/20260927120000_mcp_credential_binding` adds `organization_id`, `user_id`, `issuer` and `credential_epoch` to `mcp_family` and `mcp_session`, the `mcp_credential_epoch` singleton seeded at 0, and triggers for immutable bindings, session/family equality and the durable epoch. `src/store-migrations.ts` replaces the constructor's `CREATE TABLE IF NOT EXISTS` text with a checksummed `mcp_migration` ledger run under one IMMEDIATE transaction, exact-baseline adoption of pre-ledger stores, a fail-closed epoch reader and a preflighted rollback. `McpSessionStore` refuses startup at any epoch but 0 and copies each family's binding and epoch into its sessions. Nothing issues a bound credential yet (task 6.4).

Astra design call (2026-09-27): keep creating an **absent** path before activation so dev, k3s and local first starts keep working; treat an existing zero-byte or empty-schema file as partial and refuse it. Activation work must withdraw creation before the epoch advances.

[Verification evidence (faults, 11 rows)](https://github.com/Prosperous-Unification/puni-00/blob/6db46bae81162f9d9aaa9f30b3205d6357e25f80/openspec/changes/organization-ownership-and-access/verify.md?plain=1#L113-L125)

Dev store check (2026-09-27): the orchestrator read the dev mcp-01 store's `sqlite_master` read-only. Its five objects equal the baseline under the adoption normalisation, and `migrateMcpStore(db, false)` adopted a copy built from that text. Main's first-parent history shipped one constructor schema only (`git log --first-parent` on `session-store.ts`); the variant without `upstream_refreshed_at` lived only inside PR #27. `adopts the dev store schema read from its sqlite_master on 2026-09-27` pins the dev text; with `upstream_refreshed_at` removed from it the test failed with the baseline refusal.

IMMEDIATE is not claimed as a safety check: with a deferred transaction SQLite still refuses the stale writer, so `applies each migration once when two processes start on one absent store` passes either way. Command: `env -u CLAUDECODE bun test` in `apps/wbs/mcp-01`, 200 pass.

2026-09-28 gate follow-up: that two-process test exposed an intermittent earlier race at WAL setup. A local repeat captured one process refusing the other process's still-empty file while the creator received `SQLITE_BUSY` at `session-store.ts`'s `PRAGMA journal_mode = WAL`; neither opened. The creator now retries only that modeled WAL `SQLITE_BUSY` within a five-second monotonic retry window. An individual SQLite call can still consume its configured busy timeout. A deterministic child injection failed before the fix and passed after it; persistent busy stops at the deadline, while a pre-existing empty file does not retry or acquire a schema. The original concurrent-start test and all 216 MCP tests passed, and 100 repeated two-child starts each had an opener. Scoped ESLint, TypeScript no-emit and Prettier checks passed. This does not relax the existing-empty-file policy or make IMMEDIATE a claimed safety check.

## Slice 4 — durable activation marker (task 2.6)

Branch `batch-9/010-5-2-orgs-3`, stacked on slice 3. `apps/wbs/be-01/drizzle/20260927180000_add_organization_activation` adds the `organization_activation` singleton, seeded `pre_activation`, with CHECKs tying `activated_at` to the state and three triggers that make `activated` permanent (no update, no delete, no second insert, so `INSERT OR REPLACE` and upserts cannot replace it with `recursive_triggers` off). Its `down.sql` first proves one well-formed `pre_activation` row through a named `CHECK`, so an activated, missing or malformed marker refuses the reversal inside the runner's transaction. `readOrganizationActivation` in `@wbs/store-sqlite` throws `OrganizationActivationRefused` with `absent`, `unreadable` or `malformed` and never defaults. Nothing writes `activated` yet; activation is task 7.1.

Astra design call (2026-09-27): ship the marker and reader now, and do not wire a check into `swap.ts` from the target image: a missing CLI in an older green image proves nothing about database state. The swap-level refusal and its test move to 7.3, which must use a deploy-side checker independent of the target image and cover `abortSwap`.

[Verification evidence (faults, 8 rows)](https://github.com/Prosperous-Unification/puni-00/blob/6db46bae81162f9d9aaa9f30b3205d6357e25f80/openspec/changes/organization-ownership-and-access/verify.md?plain=1#L139-L148)

Command: `env -u CLAUDECODE bun test` over the eleven migration-listing suites in `libs/wbs/adapters/store-sqlite` plus `organization-activation.db.test.ts`.

## Slice 5 — legacy bridge (task 2.1)

Branch `batch-9/010-5-2-orgs-4`, stacked on slice 4. `apps/wbs/be-01/drizzle/20260927190000_add_organization_bridge` adds an `AFTER INSERT` trigger on each of the eight root tables and an `AFTER UPDATE OF name` trigger on the six catalogs. While the marker says `pre_activation` and a legacy organization exists, they map each new root to it and keep catalog side names equal. With no legacy organization they map nothing. After activation they map nothing and never touch display names. A missing or malformed marker aborts the root write. `OrganizationOwnershipRepository.backfillLegacyOwnership` maps every unmapped root in one immediate transaction and never overwrites. It refuses when no legacy organization exists, after activation, over a broken marker, or when any root is already owned by another organization. `findCatalogNameDrift` reports legacy side names that no longer equal their root's. Saved plans map to legacy like every other root. Their project-equality check, and the rest of task 2.2's dependent reconciliation, is the next slice.

[Verification evidence (faults, 9 rows)](https://github.com/Prosperous-Unification/puni-00/blob/6db46bae81162f9d9aaa9f30b3205d6357e25f80/openspec/changes/organization-ownership-and-access/verify.md?plain=1#L156-L166)

Command: `env -u CLAUDECODE bun test` over 22 store-sqlite files, including every migration-listing suite, `directory`, `import.service` and `saved-plan*`: 378 pass.

## Slice 6 — dependent reconciliation (task 2.2)

Branch `batch-9/010-5-2-orgs-5`, stacked on slice 5. Following Astra's 2.1 design call, dependents have no side tables: each takes its organization from the root it hangs off, so the slice 5 triggers already bridge their late writes. `OrganizationOwnershipRepository.findOwnershipConflicts` reports every dependent whose ends disagree:

- a saved plan owned apart from its project;
- a dependency whose endpoint lies in another project;
- a work item's parent in another project;
- a work item's team or service in another organization;
- a tag, team, type, service or external-ref link across organizations;
- an assignment to another organization's person, or an assignment, estimate, actual, step progress or step measure on another project's step;
- a person-team or team-service pair across organizations;
- a team capacity across organizations;
- a plan event naming another project's work item or step;
- an event stream (`event_sequencer` or `event_log`) that names no mapped project.

A deleted project's retained stream is reported rather than guessed. Its retention or purge is an open 7.1 decision. No allowance table exists. Command-journal payloads and captured schedule bodies are not parsed; 7.1 owns them.

[Verification evidence (faults, 2 rows)](https://github.com/Prosperous-Unification/puni-00/blob/6db46bae81162f9d9aaa9f30b3205d6357e25f80/openspec/changes/organization-ownership-and-access/verify.md?plain=1#L187-L190)

Command: `env -u CLAUDECODE bun test src/organization-reconciliation.db.test.ts`: 23 pass.

## Slice 7 — project boundary (task 3.1)

Branch `batch-9/010-5-2-orgs-6`, stacked on slice 6. Design call: Astra, saved in the lane records as `010-5-2-orgs-task-3.1-design.md`.

- Every project route (`list`, `read`, `opened`, `create`, `PATCH`, `export`, and the optimization `retry`) resolves `OrganizationAccess` before any lookup.
- `SqliteOrganizationAccess` re-reads the activation marker on every request:
  - an explicit `pre_activation` answers `legacy`, which is the old deployment-wide behaviour;
  - a broken marker throws, and the request answers 500;
  - after activation, the session's bound organization must still list the user. No binding answers typed 403 `no_active_organization`, and no current membership answers 403 `not_a_member`.
- Scoped reads, and the ownership predicate inside each scoped write (`updateInOrganization`, `recordOpenInOrganization`), go through `project_organization`. A foreign project and an absent one both answer the same 404. Scoped creation writes the ownership row in the project's own transaction.
- Viewers may read and open but not write. A restricted project stays creator-only.
- Inert: production wires `NO_BOUND_ORGANIZATION` until task 2.4. After activation every project route would answer 403, so activation (7.1) must wait for 2.4.
- Not in this slice:
  - The super-admin recovery override: it must be audited, so 3.7 owns it. Until then it fails closed.
  - `readBySolutionSlug`, and the saved-plan routes' project reads: 3.5 and 3.6.
  - Export's tree and references beyond the project itself: 3.5.
  - Solution links: slugs are still unique across the deployment, so a collision would reveal another organization's project. After activation, setting `solutionRef` is refused with 403 `forbidden` until 3.5 scopes solution references. Clearing a link stays allowed.
- A stored membership role outside the four known roles throws, and the request answers 500.
- No project delete endpoint exists.

[Verification evidence (faults, 16 rows)](https://github.com/Prosperous-Unification/puni-00/blob/6db46bae81162f9d9aaa9f30b3205d6357e25f80/openspec/changes/organization-ownership-and-access/verify.md?plain=1#L214-L231)

Commands, all under `env -u CLAUDECODE`:

- `bun test` in `apps/wbs/be-01`: 1157 pass, 0 fail (1158 tests across 98 files).
- wbs-core: 629 pass.
- store-sqlite: 929 pass. `audit.test.ts` exempts `projectOrganization`, which carries no audit columns.
- store-memory: 113 pass.
- domain: 692 pass.
- contracts: 397 pass.
- mcp-01: 212 pass.
- fe-01 vitest, 6 refusal and project files: 129 pass.

## Slice 8 — directory lists (task 3.2)

Branch `batch-9/010-5-2-orgs-7`, stacked on slice 7. Design call: Astra, saved in the lane records as `010-5-2-orgs-task-3.2-design.md`.

- The six directory list routes resolve `OrganizationAccess` before any read, using `DirectoryService.listWithin`.
- Under scoped access, `DirectoryStore.listInOrganization` reads only the organization's side-table rows, under their organization-local display names, ordered by them. Two organizations can each show `urgent` over distinct opaque root names.
- A person's `teamIds` and a team's `serviceIds` must be the organization's own. A crossing link is corrupt trusted state: the read throws and answers 500 rather than reveal a foreign id.
- No directory read takes an id. Directory commands, including activated create and rename and foreign-id 404, are 3.4.
- The mounted organization suites now share `apps/wbs/be-01/src/testing/organization-harness.ts`.

[Verification evidence (faults, 8 rows)](https://github.com/Prosperous-Unification/puni-00/blob/6db46bae81162f9d9aaa9f30b3205d6357e25f80/openspec/changes/organization-ownership-and-access/verify.md?plain=1#L254-L263)

Not a safety check: removing an ORDER BY does not fail `orders each list by the local name, not the root name, id or insertion`. SQLite already answers from the `(organization_id, name)` unique index in name order. The ORDER BY stays so the order does not depend on the query plan.

Commands, all under `env -u CLAUDECODE`:

- be-01 `bun test src`: 1163 pass and 1 fail before the tier check learned about `OrganizationHarness.open`. After that, the three organization and boot files pass 48 of 48, and `test-tiers.test.ts` passes.
- wbs-core `bun test src`: 629. store-sqlite: 929. store-memory: 113. contracts: 397. conformance: 35. mcp-01: 212.
- fe-01 vitest, 6 files: 149.
- tsc passes for core, be-01, store-sqlite, store-memory, contracts, conformance, fe-01 and mcp-01.

## Slice 9 — steps, calendar markers and the ownership freeze (task 3.3, part 1)

Branch `batch-9/010-5-2-orgs-8`, stacked on slice 8. Design call: Astra, saved in the lane records as `010-5-2-orgs-task-3.3-design.md`.

**Ownership freeze.** Migration `20260927200000_freeze_organization_ownership` adds 30 triggers over the eight side tables. The database refuses:

- an UPDATE of `resource_id` or `organization_id`;
- a DELETE while the root lives (the root's own cascade passes);
- an INSERT for an already-mapped root, which also stops `INSERT OR REPLACE`;
- on the six catalog tables, an INSERT or name UPDATE onto a display name another root of the organization holds, which stops `INSERT OR REPLACE` and `UPDATE OR REPLACE` from deleting that root's mapping through the `(organization_id, name)` index.

The migration is additive and its `down.sql` drops all 30 triggers. Reconciliation fixtures and the ownership migration's primary-key cases run below the freeze, because they build states the freeze refuses. What this proves is narrow: each tested statement shape is refused. It does not prove that no other statement can move ownership, for example a direct write with triggers dropped.

**Routes.**

- The three step routes and the four calendar-marker routes resolve `OrganizationAccess` first. `StepService` and `CalendarMarkerService` gain `…Within` methods, which use the shared `findProjectWithin` and `mayEditProjectWithin`.
- A foreign project is a 404 identical to an absent one. A foreign step or marker under the caller's own project path is a 404.
- `StepStore.rename` now takes the project and puts it in the UPDATE's own predicate, so a check made before the write cannot be outrun. `remove` already did.
- A viewer may list markers but not write.

**Accepted residual.** A client-minted marker id that collides with another organization's marker answers 409 `taken`. The foreign marker stays unchanged, which is tested. The answer reveals only that a v4 UUID the caller already holds exists. Scoping marker ids by project would need a non-additive key change. The mounted tests do not observe broadcasts.

[Verification evidence (faults, 10 rows)](https://github.com/Prosperous-Unification/puni-00/blob/6db46bae81162f9d9aaa9f30b3205d6357e25f80/openspec/changes/organization-ownership-and-access/verify.md?plain=1#L296-L307)

## Slice 10 — the schedule read (task 3.3, part 2)

Branch `batch-9/010-5-2-orgs-9`, stacked on slice 9.

- `GET /api/projects/:id/work-items` and `GET /api/projects/:id/step-references` resolve organization access first. Both then go through `WorkItemService.treeWithin` and `readAddressesWithin`.
- The project export and optimizer retry now use `treeWithin` and `scheduleInputWithin`.
- Under scoped access, `ProjectStore.findCrossReferences` runs one UNION over every relation the read follows. Owners compare with `IS NOT`, so an unowned catalog entry counts as crossing. Any hit throws, and the request answers 500 rather than scheduling on it.
- Legacy access is unchanged. Before activation a project with crossing rows still reads (tested), because inertness wins; activation reconciliation (2.2, 7.1) refuses such data first.
- Under scoped access, assignees carry their organization-local names.
- Still pending for 3.5: JSON export follows assignee→team→service links through global directory reads, so it needs a scoped closure check with JSON-export negatives before activation.

[Verification evidence (faults, 8 rows)](https://github.com/Prosperous-Unification/puni-00/blob/6db46bae81162f9d9aaa9f30b3205d6357e25f80/openspec/changes/organization-ownership-and-access/verify.md?plain=1#L320-L329)

## Slice 11 — command batches, undo and redo (task 3.4, part 1)

Branch `batch-9/010-5-2-orgs-10`, stacked on slice 10. Design call: Astra, 2026-09-27.

- `POST /api/projects/:id/commands`, `POST /api/directory/commands`, undo and redo resolve organization access first. They then run through `PlanCommandRunner.runWithin`, `runDirectoryWithin`, `undoWithin` and `redoWithin`.
- Under scoped access, each act's unit of work does the following:
  - Refuses a project the organization does not own with the same plain 404 as an absent one.
  - Refuses a viewer, or a non-creator of a restricted project, with a plain 403.
  - Fails closed with 500 when the project already crosses its organization.
- A batch holds every command to the organization in three ways:
  - **Directory commands** are refused as `forbidden` at their index until part 2.
  - **References outside the final state** are checked before the command runs: a predecessor, parent, sibling or step must be the project's own. These are references that a later closure check would not see.
  - **After each command,** `findCrossReferences` must stay empty. Otherwise the batch is refused at that index with the matching 404 code and rolled back.
- Undo and redo check the whole replay before writing anything. `referencesOf` collects, through nested batches, every row, claimed project, step and directory entry. A replay naming anything outside the project or organization answers `not_found` and discards nothing. A closure check after the replay stays as a backstop.
- `findCrossReferences` also reports references **into** the project: a per-step row of another project on its step, a child row in another project, and a dependency filed under another project. Admission fails closed on them, so a write here cannot change a foreign row.
- A capacity's team must be the organization's, clears included. A foreign team answers the same `not_found` as an absent one.
- Astra review 1: 2 Critical and 3 Important findings (replay write set, incoming dependency, capacity clear, nested replay, stale discard), all fixed above.
- Astra review 2: no Critical findings and 2 Important ones, both fixed. First, a patch's directory ids are checked against the organization before it runs, so a foreign id answers exactly as an absent one. Second, the replay collector now includes restored `typeIds`.
- `ProjectCrossReference.kind` is now the closed `PROJECT_CROSS_REFERENCE_KINDS`. `crossingRefusal` maps it exhaustively.
- Legacy access is unchanged (tested). The mounted suite runs over be-01's production composition (`OrganizationHarness.openComposed`), so rollback is real SQLite.

[Verification evidence (faults, 16 rows)](https://github.com/Prosperous-Unification/puni-00/blob/6db46bae81162f9d9aaa9f30b3205d6357e25f80/openspec/changes/organization-ownership-and-access/verify.md?plain=1#L352-L369)

## Slice 12 — organization-local directory writes (task 3.4, part 2)

Branch `batch-9/010-5-2-orgs-11`, stacked on slice 11.

- Under scoped access, every directory command (both endpoints) goes through `DirectoryService.addWithin`, `renameWithin`, `patchTeamWithin`, `addPersonWithin`, `patchPersonWithin` and `removeWithin`.
- **Creates** are idempotent by the organization-local name. Otherwise the root is inserted under an opaque name, its own id, retried on a collision up to three ids. It is then mapped with `mapInOrganization`.
- **Renames** move only the side name, through `renameInOrganization`, which also answers `not_found` for a foreign entry and `taken` for a local clash.
- **Links and targets.** A person's teams and a team's services must be the organization's. A foreign target answers exactly what an absent one does.
- **Removal usage** shows local names. A foreign project naming the entry fails closed before anything is shown or removed.
- Legacy access is unchanged. The in-memory directory rejects organization-local writes, which exist only over SQLite.
- Astra review 1: 3 Important findings, all fixed. First, a cascade or a non-rename patch could change links that a foreign person, team or project holds; every scoped write of an existing entry now calls `foreignReferencesTo` first. Second, an opaque-name collision could add memberships to the colliding person; the root is now created alone.
- Astra review 2: "One Important issue remains; no Critical issues found": the assignment arm ignored the step's organization. Fixed.

[Verification evidence (faults, 18 rows)](https://github.com/Prosperous-Unification/puni-00/blob/6db46bae81162f9d9aaa9f30b3205d6357e25f80/openspec/changes/organization-ownership-and-access/verify.md?plain=1#L384-L403)

## Slice 13 — import, JSON export and solution lookup (task 3.5, part 1)

Branch `batch-9/010-5-2-orgs-12`, stacked on slice 12.

- `PlanDocumentService.export` takes the caller's access. Under scoped access it reads `listInOrganization`, so every name is local and a crossing person-team or team-service link throws.
- `ImportService.import` takes the caller's access. Under scoped access:
  - a viewer answers 403 `forbidden`;
  - names resolve and create through `DirectoryService.listWithin` and the `*Within` writes (external systems included);
  - the project is created with `createInOrganization`;
  - a solution reference is `left-off`;
  - the `directory_changed` fan-out reaches only the organization's projects.
- `GET /plans/by-solution/:slug` resolves access and answers a foreign slug with the absent slug's 404.
- The import and solution contracts gain the organization refusals, and import gains `forbidden`.
- Astra review 1: 2 Important findings, both fixed. First, a foreign slug whose row is unreadable answered 500; the slug is now filtered by organization before any decoding, through `findBySolutionSlugInOrganization`. Second, the fan-out filter lacked a proof.

[Verification evidence (faults, 9 rows)](https://github.com/Prosperous-Unification/puni-00/blob/6db46bae81162f9d9aaa9f30b3205d6357e25f80/openspec/changes/organization-ownership-and-access/verify.md?plain=1#L420-L430)

## Slice 14 — saved plans and history (task 3.6)

Branch `batch-9/010-5-2-orgs-13`, stacked on slice 13.

- Save, list, compare and history read the project through `readWithin`: a foreign project answers exactly as an absent one.
- Read, rename and delete check the saved plan's project through `SavedPlanService.projectOf` and `readWithin`. Rename and delete also need a writing role under scoped access.
- `savePlan` takes the caller's access and applies `mayEditProjectWithin`.
- The SQLite save maps the new plan to its project's organization inside its own transaction. `NOT EXISTS` defers to the pre-activation bridge trigger.
- After activation, the save refuses a project without an owner and a plan already mapped elsewhere, and rolls back. Astra review 1 raised this as an Important finding.

[Verification evidence (faults, 8 rows)](https://github.com/Prosperous-Unification/puni-00/blob/6db46bae81162f9d9aaa9f30b3205d6357e25f80/openspec/changes/organization-ownership-and-access/verify.md?plain=1#L442-L451)

## Slice 15 — membership administration (task 3.7, part 1)

Branch `batch-9/010-5-2-orgs-14`, stacked on slice 14.

[Verification evidence (faults, 7 rows)](https://github.com/Prosperous-Unification/puni-00/blob/6db46bae81162f9d9aaa9f30b3205d6357e25f80/openspec/changes/organization-ownership-and-access/verify.md?plain=1#L457-L465)

## Slice 16 — audited recovery through the project PATCH (task 3.7, part 2a)

Branch `batch-9/010-5-2-orgs-15`, stacked on slice 15. Migration `20260927220000_add_organization_audit` sorts after every migration on main and in the queue (newest queued: `20260927213000_add_typed_dependency`).

[Verification evidence (faults, 12 rows)](https://github.com/Prosperous-Unification/puni-00/blob/6db46bae81162f9d9aaa9f30b3205d6357e25f80/openspec/changes/organization-ownership-and-access/verify.md?plain=1#L471-L484)

Astra review 1 raised 2 Important and 4 Minor findings, all fixed:

- **Important:** classification now happens inside the write's own transaction, which closes the restriction race.
- **Important:** the audit-failure rollback is now proven.
- **Minor:** an absent or foreign project answers null.
- **Minor:** the spec scenario is updated.
- **Minor:** the detail is typed as `RecoveryAuditDetail`.
- **Minor:** the classifier is renamed `classifyProjectEdit`.

## Slice 17 — organization selection preview (task 2.4 groundwork)

Branch `batch-9/010-5-2-orgs-15` (same PR as slice 16), a read-only dry run with no production access.

[Verification evidence (faults, 4 rows)](https://github.com/Prosperous-Unification/puni-00/blob/6db46bae81162f9d9aaa9f30b3205d6357e25f80/openspec/changes/organization-ownership-and-access/verify.md?plain=1#L499-L504)

The file is left byte for byte as it was (`leaves the database file byte for byte as it was`), and the CLI fails without a database (`migration-cli.db.test.ts`).

Astra review 1 raised 2 Important findings, both fixed: the references are now checked, and the read-only refusal is proven. Its 2 Minor findings were handled as follows:

- The spec scenario is added.
- The CLI header is kept. It follows the invocation comment on every sibling deploy CLI (`migrate-status-cli.ts`, `migrate-down-cli.ts`, `backfill-step-codes-cli.ts`), and a runbook entry belongs with the task 1.1 dry run.

## Slice 18 — solution slugs per organization (task 3.5, part 2)

Branch `batch-9/010-5-2-orgs-16`, stacked on slice 16/17 (#157). Design call: Astra, 2026-09-28.

- The additive migration `20260928010000_add_project_solution` adds:
  - a `project_solution` table, keyed by project and unique on (organization, slug);
  - a composite reference to `project_organization`, so a link's organization is always its project's owner;
  - a `down.sql` that refuses while any link exists or the marker is not one well-formed `pre_activation` row.
- A scoped PATCH or import writes the link there and clears any legacy pair. The legacy `project.solution_slug` keeps serving links made before activation, and a project holding both fails its read.
- Collisions are judged only among the organization's own projects, and only after authorization:
  - PATCH answers `409 solution_taken`, inside one `BEGIN IMMEDIATE` transaction;
  - import answers `left-off`.
- The scoped lookup matches both representations within the organization.
- Every project read joins the link, so capture, export and the project DTO carry the local slug.

[Verification evidence (faults, 9 rows)](https://github.com/Prosperous-Unification/puni-00/blob/6db46bae81162f9d9aaa9f30b3205d6357e25f80/openspec/changes/organization-ownership-and-access/verify.md?plain=1#L528-L538)

Store tests are in `project-solution.db.test.ts`. The mounted PATCH test in `project-organization.controller.db.test.ts` covers four cases: a viewer gets 403 and a foreign project gets 404, each before any collision is judged; a same-organization collision gets 409; and a slug held only in another organization links normally.

Astra review 1 raised 3 Important findings, all fixed with new negatives, each faulted and seen failing on 2026-09-28:

[Verification evidence (faults, 7 rows)](https://github.com/Prosperous-Unification/puni-00/blob/6db46bae81162f9d9aaa9f30b3205d6357e25f80/openspec/changes/organization-ownership-and-access/verify.md?plain=1#L544-L552)

Astra review 2 raised 1 Important finding, fixed: an empty solution slug or url in an imported document reached `project_solution`'s length checks as a 500. The plan-document schema now requires both to be non-empty, as a PATCH already did. Removing that made `refuses an empty solution slug or url as input, importing nothing` (`import-export-organization.controller.db.test.ts`) answer 500 instead of 400.

The race holder is a second `bun` process holding `BEGIN IMMEDIATE` while it inserts the competing link. The row-count predicate of the down check is shadowed by the marker's single-row trigger.

## Slice 19 — edit-admission seam (task 3.7, part 2b, mechanical)

Branch `batch-9/010-5-2-orgs-17` (#164), stacked on slice 18. `WorkItemService`, `CapacityService` and `PriorityBandService` ask an injected `EditAdmission` at their nine former `canEditProject` sites, and every graph passes `CREATOR_ADMISSION`. There is no behaviour change and no migration.

[Verification evidence (faults, 3 rows)](https://github.com/Prosperous-Unification/puni-00/blob/6db46bae81162f9d9aaa9f30b3205d6357e25f80/openspec/changes/organization-ownership-and-access/verify.md?plain=1#L562-L566)

## Slice 20 — audited recovery through command batches, undo and redo (task 3.7, part 2b)

Branch `batch-9/010-5-2-orgs-18`, stacked on slice 19. There is no migration, because slice 16's `organization_audit` table holds the records.

[Verification evidence (faults, 6 rows)](https://github.com/Prosperous-Unification/puni-00/blob/6db46bae81162f9d9aaa9f30b3205d6357e25f80/openspec/changes/organization-ownership-and-access/verify.md?plain=1#L572-L579)

The grant is refused for another actor or another project: dropping the project equality or the actor equality in `grantAdmission`, each alone, failed `admits the granted actor on the granted project only while its unit of work runs` (Astra review 1, Important; watched 2026-09-28). The mounted cases show three more things: a batch that fails at its second command, a refused batch and a failed undo each leave no record, and a creator's ordinary batch leaves none.

## Slice 21 — identity resolution after activation (task 2.3)

Branch `batch-9/010-5-2-orgs-19`, stacked on slice 20. There is no migration.

[Verification evidence (faults, 8 rows)](https://github.com/Prosperous-Unification/puni-00/blob/6db46bae81162f9d9aaa9f30b3205d6357e25f80/openspec/changes/organization-ownership-and-access/verify.md?plain=1#L587-L596)

Astra review 1 raised 3 Important findings, all fixed. Each fault below was watched failing on 2026-09-28:

[Verification evidence (faults, 5 rows)](https://github.com/Prosperous-Unification/puni-00/blob/6db46bae81162f9d9aaa9f30b3205d6357e25f80/openspec/changes/organization-ownership-and-access/verify.md?plain=1#L600-L606)

Three more cases have no dedicated guard, because SQLite already refuses them:

- a missing mapping table throws;
- a failed mapping insert keeps no account (`keeps no account when its mapping cannot be written`);
- two concurrent first logins of one pair create one account and one mapping.

A broken marker throws before any resolution (`throws on a broken marker instead of resolving as before activation`). The marker is read on every call (`reads the marker on every call, so activation needs no restart`).

## Slice 22 — delegation verifier (task 2.5, first slice)

Branch `batch-9/010-5-2-orgs-20`, stacked on slice 21. There is no migration and no configuration change. Production wires `REFUSE_DELEGATIONS`.

All faults were watched failing in `delegation.controller.db.test.ts` on 2026-09-28:

[Verification evidence (faults, 8 rows)](https://github.com/Prosperous-Unification/puni-00/blob/6db46bae81162f9d9aaa9f30b3205d6357e25f80/openspec/changes/organization-ownership-and-access/verify.md?plain=1#L622-L631)

Astra review 1 raised 4 Important and 2 Minor findings, all fixed. Each fault below was watched failing on 2026-09-28:

[Verification evidence (faults, 5 rows)](https://github.com/Prosperous-Unification/puni-00/blob/6db46bae81162f9d9aaa9f30b3205d6357e25f80/openspec/changes/organization-ownership-and-access/verify.md?plain=1#L635-L641)

A lifetime of zero or less is refused by JOSE's `exp` check combined with the `iat` check, so it has no guard of its own. The `jti` must be non-empty text. The Minor findings are also fixed: `lets no header select the organization` now covers an unbound session with forged headers (403), and the verifier's JSDoc now sits on `delegationVerifier`.

## Slice 23 — public domains are never claimable (task 5.1, first part)

Branch `batch-9/010-5-2-orgs-21`, stacked on slice 22. There is no migration.

[Verification evidence (faults, 6 rows)](https://github.com/Prosperous-Unification/puni-00/blob/6db46bae81162f9d9aaa9f30b3205d6357e25f80/openspec/changes/organization-ownership-and-access/verify.md?plain=1#L649-L656)

Astra review 1 raised 2 Important findings and 1 Minor:

- **Important, malformed A-labels such as `xn--a.com` passed as canonical:** fixed. A WHATWG URL host round trip now refuses them, and removing it made `throws on a domain that is not canonical` accept `xn--a.com`.
- **Important, a trailing newline passed:** rejected with a probe. JavaScript's `$` does not match before a final newline without the `m` flag (`/^a$/.test('a\n')` is false), and `gmail.com\n` is now a case of that test.
- **Minor, stale `promoteClaim` JSDoc:** fixed.

## Slice 24 — dependent recovery writes (task 3.7, part 2c)

Branch `batch-9/010-5-2-orgs-22`, stacked on slice 23. There is no migration. Before activation, the four families keep legacy authority. A combined step name and allowance PATCH now shares one unit of work in both modes. Scoped steps and markers classify inside their unit of work; saved-plan writes and optimizer Retry classify inside their own immediate SQLite write transactions. Retry also waits for the shared write coordinator before that transaction. Each successful recovery commits one audit row with the write. Announcements follow commit. A recovered saved-plan touch can reach another author's plan; ordinary touches still require its author or project creator.

TDD red was observed on 2026-09-28: mounted step add, saved-plan save and Retry each returned 403 before the recovery code; allowance recovery also returned 403 before its precommand lookup was opened. The mounted step/marker, saved-plan and project suites then passed with the implementation.

Every injected fault below was watched failing on 2026-09-28 and restored. Adjacent `Proof:` comments identify the production checks.

[Verification evidence (faults, 18 rows)](https://github.com/Prosperous-Unification/puni-00/blob/6db46bae81162f9d9aaa9f30b3205d6357e25f80/openspec/changes/organization-ownership-and-access/verify.md?plain=1#L672-L691)

Audit-insert abort triggers in the mounted suites also show that step, marker, saved-plan and Retry writes roll back with no published event. Ordinary creator writes leave no recovery audit. Removed super-admin, non-creator member/admin, viewer creator and foreign project cases are mounted negatives. The earlier step/marker removed-super-admin case revoked membership before the request, so it established access resolution refusal, not the write boundary's current-membership check.

### Review fixes (2026-09-28)

[Verification evidence (faults, 3 rows)](https://github.com/Prosperous-Unification/puni-00/blob/6db46bae81162f9d9aaa9f30b3205d6357e25f80/openspec/changes/organization-ownership-and-access/verify.md?plain=1#L697-L701)

Review verification commands and observed results:

[Verification evidence (checks, 8 rows)](https://github.com/Prosperous-Unification/puni-00/blob/6db46bae81162f9d9aaa9f30b3205d6357e25f80/openspec/changes/organization-ownership-and-access/verify.md?plain=1#L705-L714)

The full Nx gate and `h2puni-gate.sh` were not run because this slice's instruction forbids them. No migration files changed. No commit was attempted; this sandbox makes git metadata read-only.

Verification on 2026-09-28 (all Bun runs used `env -u CLAUDECODE`):

[Verification evidence (checks, 13 rows)](https://github.com/Prosperous-Unification/puni-00/blob/6db46bae81162f9d9aaa9f30b3205d6357e25f80/openspec/changes/organization-ownership-and-access/verify.md?plain=1#L720-L734)

No new test file was added, so the tool-devsync README index check was not triggered. The full Nx gate and `h2puni-gate.sh` were not run, as this slice's task instruction explicitly forbids the full gate.

### Second review (2026-09-28)

Astra's re-review confirmed the three fixes and found one new Important: the combined name-and-allowance PATCH skipped the command batch's calendar preflight, so a +200% allowance on a plan at the calendar's edge answered 200. The combined unit of work now runs the same preflight after `setStepAllowance` and refuses the way the allowance-only path does, rolling the rename back. Proof: skipping the preflight made `combined step patch refuses an allowance that pushes the plan past the calendar` in `step.routes.test.ts` resolve instead of rejecting (10 pass, 1 fail); restored, 11 pass.

Full suites outside the sandbox, `env -u CLAUDECODE bun test`, after main round 20 was merged: be-01 1362 pass, 0 fail; core 719 pass, 1 fail (the known Playwright spec collected by Bun); store-sqlite 1081 pass, 0 fail; store-memory 121 pass, 0 fail.

### Reconciled with main's batch prelude (2026-09-28)

Main (#161) now runs the combined name-and-allowance PATCH as one command batch with the rename as its `BatchPrelude`, and answers `calendar_range` as a typed 422. Slice 24's separate combined recovery write is dropped in favour of it. Under scoped access the batch's own unit of work classifies the edit and records one recovery (`{"commands":["setStepAllowance"]}`), and its graph carries the grant, so the prelude rename is admitted as recovery too.

The public `steps.findWithin` pre-check refused a recovering super-admin before the batch ran, including an allowance-only edit. It now runs inside the prelude through the batch's graph. Proof: skipping it made `refuses an allowance edit of a foreign step or project, changing nothing` fail (16 pass, 1 fail). `commits a combined recovered step patch once and rolls its rename back when allowance fails` and the allowance-only recovery case pass.

## Slice 26 — onboarding discovery, creation and join submission (tasks 4.3, 4.5 part, 4.6 part)

The additive `20260928020000_add_email_verification` migration adds `users.email_verified` as a checked, default-false boolean. The existing `organization_join_request` table from slice 1 is reused; no request table is added. Its paired down migration refuses activated databases or retained verification evidence. No email is sent: validated OIDC evidence alone updates verification; the password-account challenge (4.1), link flow (4.2), approval and denial (4.5) remain open.

Mounted routes are `GET /api/onboarding`, `POST /api/onboarding/organizations` and `POST /api/onboarding/join-requests`. The first has verification, selection, creation and matching-organization states; pending is carried in the matching-organization state. The two writes answer 201 for organization plus super-admin membership and for a pending request alone. The application reads activation and current evidence in SQLite, and each write uses an immediate transaction.

Observed targeted results, 2026-09-28:

- `env -u CLAUDECODE bun test` over the mounted onboarding, mounted OIDC, user OIDC, migration and solution rollback files: 60 passed, 0 failed across five files, including the malformed-marker case and the updated mapped-email collision contract.
- `env -u CLAUDECODE bun test` in `libs/wbs/domain/contracts`: 399 passed, 0 failed after adding the GET `invalid_body` refusal. In `libs/wbs/domain/domain`: 746 passed, 0 failed.
- `bunx @fission-ai/openspec@1.12.0 validate --all --json`: exit 0; all 13 spec items passed.
- `bun run tools/tool-git-hooks/src/hooks/migration-lint.ts apps/wbs/be-01/drizzle/20260928020000_add_email_verification/migration.sql`: exit 0.
- `bunx nx test wbs-fe-01` could not reach its browser tier: `test:unit` failed on sandbox `spawnSync EPERM` in unrelated process-spawning tests. Direct targeted Vitest for `onboarding-screen.test.tsx` and `app.test.tsx`: 27 passed, 0 failed, including the visible mutation-refusal case.
- `NX_DAEMON=false NX_ISOLATE_PLUGINS=false bunx nx run-many -t lint:fast typecheck -p wbs-store-sqlite wbs-core wbs-contracts wbs-domain wbs-be-01 wbs-fe-01 --parallel=1`: exit 0, all 15 tasks successful; one typecheck cache hit. `bunx prettier --check` on every changed TS, TSX and Markdown file: exit 0.
- Exact `env -u CLAUDECODE bun test` per Bun project: core 701 pass/1 fail (Bun collected a Playwright test); SQLite 1056 pass/2 fail (existing 5-second concurrency/conformance timeouts under load); contracts 399 pass/0 fail; domain 746 pass/0 fail; be-01 1275 pass/32 fail/1 skip (most boot/socket tests cannot listen in this sandbox; one prior mapped-email expectation was updated and its four-file callback suite now passes; remaining failures include process-handshake, hook-timeout and shared fixture setup). The targeted onboarding suite is green; a clean full be-01 run outside this sandbox remains unverified.
- The required Astra identity consultation exited 1 because workspace routing discovery and model refresh could not connect; no answer arrived. The selected behavior refuses a mapped callback with 409 if its refreshed verified address is another account's email or email-shaped username, preserves both accounts, and has mounted success and collision tests.
- `git add` for the first ordered migration commit exited 128 twice: `/home/df/wd/puni/puni-00/.git/worktrees/b9-010-5-2-orgs-8-s24/index.lock` is on a read-only filesystem. No commit or push was made. `git diff --check` passed; the implementation remains in this worktree for a writable Git metadata mount.

Production-path negative injections, all restored and watched failing on 2026-09-28:

[Verification evidence (faults, 16 rows)](https://github.com/Prosperous-Unification/puni-00/blob/6db46bae81162f9d9aaa9f30b3205d6357e25f80/openspec/changes/organization-ownership-and-access/verify.md?plain=1#L770-L787)

### Review fixes — 2026-09-28

The important review findings and the identity JSDoc correction were applied in the working tree. The review probes below use production routes or SQLite migrations. Each injected fault was restored after the named test failed.

[Verification evidence (faults, 8 rows)](https://github.com/Prosperous-Unification/puni-00/blob/6db46bae81162f9d9aaa9f30b3205d6357e25f80/openspec/changes/organization-ownership-and-access/verify.md?plain=1#L793-L802)

Commands and observed results:

- `env -u CLAUDECODE bun test` over the seven final focused mounted, route-inventory and SQLite files, excluding only the named raw-health listener case: 137 passed, 1 filtered out, 0 failed.
- `env -u CLAUDECODE bun test $(rg --files -g '*.test.ts' -g '*.test.tsx' .)` from `libs/wbs/application/core`: 715 passed, 0 failed; from `libs/wbs/domain/contracts`: 404 passed, 0 failed.
- The same command from `libs/wbs/adapters/store-sqlite`: 1092 passed, 0 failed. The initial be-01 project run: 1326 passed, 1 skipped, 35 failed. Isolated `oidc.integration.test.ts` exposed one real failure: the new onboarding writes used `signed-in` and the read-only route-table probe received `onboarding_inactive` instead of `insufficient_scope`. The policy is now `write-scope`; the named probe passes (1/1), and the pinned route-policy inventory was updated and passed in isolation (1/1). A final be-01 run excluding the four environment-blocked files and the named raw-health listener test passed 1320, skipped 1, failed 0 across 110 files.
- The excluded files were `boot.db.test.ts`, `health.db.test.ts`, `solver-image-smoke.test.ts` and `optimization-spawn-handshake.proc.db.test.ts`; the remaining raw-health listener case lives in `app.routes.test.ts`. The isolated health-listener probe reported `Bun.serve` `listen` EPERM; image smoke reported Unix `Bun.listen` EPERM. The process-handshake probe could not deliver its child verdict: a direct `Bun.spawn` pipe-write probe failed with `EPERM: operation not permitted, write`. Those checks need a host that permits listeners and child-pipe writes.
- `NX_DAEMON=false NX_ISOLATE_PLUGINS=false bunx nx run-many -t lint:fast typecheck -p wbs-be-01 wbs-store-sqlite wbs-core wbs-contracts --parallel=1`: 10 tasks passed, 0 failed.
- `bunx prettier --check` on touched TypeScript and OpenSpec files: exit 0.
- `bunx @fission-ai/openspec@1.12.0 validate --all --json`: 139 of 139 items valid, 0 failed.

### Second review — 2026-09-28

Astra's re-review confirmed findings 1–4 and 6 fixed and 5 now using separate processes, and found one new Important: fe-01 did not handle the new `insufficient_scope` refusal, so `wbs-fe-01:typecheck` failed and a read-only write would reach the Error Boundary. All three onboarding switches now show write-access copy. Proof: answering the generic retry copy made `renders a write-scope refusal on creation` fail in Vitest (1 failed, 4 passed); restored, 5 passed, and `wbs-fe-01` typecheck and lint:fast pass.

- Minor, activation proof text: corrected. Removing `readReady`'s activation read answers `email_verification_required` rather than `onboarding_inactive`, observed in `is inert before activation and throws on a broken marker`.
- Minor, contention timing: accepted. The separate-process test releases the lock after a fixed delay; a slow parent can run the two writes in sequence, which would make it pass without exercising overlap. The recheck-placement fault was still observed failing both contended cases.

Full suites outside the sandbox, `env -u CLAUDECODE bun test`, after main round 20 was merged: be-01 1362 pass, 0 fail; core 715 pass, 1 fail (the known Playwright spec collected by Bun); store-sqlite 1092 pass, 0 fail; contracts 404 pass, 0 fail.

## Slice 25 (2.5b) — inert issuance, gateway access and one-use delegations

Branch `batch-9/010-5-2-orgs-23`, based on `orgs-21`. `20260928030000_add_delegation_use` adds the `(issuer,jti)` primary-key use table and expiry index. Its paired down script refuses after activation or while an unexpired use remains. No key material is committed; every key in a test is generated at runtime. Production validates configured PKCS#8/SPKI keys before opening the listener but retains both refusing delegation ports.

Fault injections below were each run against the named production path, watched fail and restored on 2026-09-28. The adjacent `Proof:` comments identify the same injected faults.

[Verification evidence (faults, 19 rows)](https://github.com/Prosperous-Unification/puni-00/blob/6db46bae81162f9d9aaa9f30b3205d6357e25f80/openspec/changes/organization-ownership-and-access/verify.md?plain=1#L829-L849)

Targeted mounted verifier, issuer, key, configuration and migration tests passed after restoration. Final focused runs: be-01 delegation/configuration 41/41 before the resolver proof was added, then issuer/boot 3/3; route inventory 4/4; gateway client 2/2; store replay and indexes 7/7, then replay 6/6 with concurrent workers; core route and authentication 12/12; contracts HTTP shapes 21/21. `bunx nx run-many -t lint:fast typecheck -p wbs-be-01 wbs-gw-01 wbs-store-sqlite wbs-core wbs-contracts` passed all 12 targets after the resolver and worker changes. `bunx prettier --check` passed all touched TS/Markdown/JSON files. `bun run tools/tool-git-hooks/src/hooks/migration-lint.ts` on both new SQL files exited 0; `bun test --timeout 30000 tools/tool-devsync/src/module-labels.test.ts` passed 5 tests; `bunx @fission-ai/openspec@1.12.0 validate --all --json` reported 138/138 valid. Full project reruns against the final code: contracts 399/399 passed; store-sqlite 1,057/1,057 passed; be-01 1,276 passed, 1 skipped, 29 failed (listener `EPERM` and one process-spawn sandbox failure); gw-01 96 passed, 24 failed (listener `EPERM`); core 701 passed, 1 failed (Playwright spec collected by `bun test`). The earlier store-sqlite full run had timed out one unrelated saved-plan busy test under the five-second default; the isolated rerun passed 1/1, and the final full rerun passed all 1,057.

The requested Astra consultation on source trust was attempted with `codex exec -m gpt-6-astra -c model_reasoning_effort=high --skip-git-repo-check -s read-only`; it returned no answer because workspace routing discovery failed. A read-only review then found that accepting structural source claims directly would permit forgery if the signer were later activated. The issuer now accepts a credential reference and calls its injected trusted resolver before signing; no caller-supplied claims are accepted. The binding resolver adapter and activation remain deferred by the design call.

### Review fixes (2026-09-28)

- `SqliteDelegationUse.consume` now waits on the source's shared write coordinator and resolves after its transaction commits. `env -u CLAUDECODE bun test libs/wbs/adapters/store-sqlite/src/delegation-use.db.test.ts -t 'commits an admitted use'` failed before the change (`admitted` was already true), passed after it, then failed again when the gate was bypassed (the rolled-back use was accepted twice). Restored test passed.
- Removing the verifier's `await` on consumption made `env -u CLAUDECODE bun test apps/wbs/be-01/src/controller/delegation.controller.db.test.ts -t 'consumes an MCP delegation once'` fail: the replay answered 404 instead of 401. The await was restored.
- The boot test calls `running.delegationIssuer`. Replacing that returned binding with an accepting function made `env -u CLAUDECODE bun test apps/wbs/be-01/src/boot.db.test.ts -t 'validates configured delegation keys'` fail: the expected `inactive` refusal was absent. Restored test passed. The earlier proof for mutating the exported refusal constant did not prove the boot binding.
- Signed audience arrays and gateway bearer-plus-session-cookie requests have mounted negatives in `delegation.controller.db.test.ts`. Removing the scalar check made the array case answer 200 instead of 401; removing the gateway cookie condition made the cookie case answer 204 instead of 401. Both tests passed after restoration.
- The store proof texts now name executable faults. Changing conflict handling to `DO UPDATE ... RETURNING` made the two-worker test receive `[true, true]`; bypassing storage made the missing and read-only tests fail because admission resolved. Removing only the primary key instead causes an `ON CONFLICT` clause error, and removing only pruning leaves the insert to fail on missing/read-only storage.
- Focused command: `env -u CLAUDECODE bun test libs/wbs/adapters/store-sqlite/src/delegation-use.db.test.ts apps/wbs/be-01/src/controller/delegation.controller.db.test.ts apps/wbs/be-01/src/boot.db.test.ts -t 'commits an admitted|admits exactly one use|prunes expired uses|fails when the use table|prunes no more|refuses rollback|allows pre-activation|refuses a signed array|refuses a gateway bearer|validates configured delegation keys'` — 11 passed, 41 filtered, including all eight store-use cases.
- The full touched verifier and store files, `env -u CLAUDECODE bun test libs/wbs/adapters/store-sqlite/src/delegation-use.db.test.ts apps/wbs/be-01/src/controller/delegation.controller.db.test.ts`, passed 24/24 after restoration.
- A repeat of that two-file run first hit `SQLITE_BUSY_RECOVERY` while both race workers opened SQLite and set WAL at once. The test now waits for the first connection before opening the second, then releases both writers from the same barrier. The rerun passed 24/24; the race assertion still observes simultaneous write admission.
- Full project commands were attempted as requested: `env -u CLAUDECODE bun test libs/wbs/adapters/store-sqlite/src` — 1,116 passed, 209 failed, 62 errors; `env -u CLAUDECODE bun test apps/wbs/be-01/src` — 1,357 passed, 1 skipped, 139 failed, 103 errors. An isolated `organization-activation.db.test.ts` case that failed in the store run passed alone; `env -u CLAUDECODE bun test apps/wbs/be-01/src/test-tiers.test.ts` also passed 2/2 after failing in the be-01 project run. The be-01 run includes listener `EPERM` failures; the other broad-run failures remain unverified. Neither full run is claimed green.
- `NX_DAEMON=false NX_ISOLATE_PLUGINS=false bunx nx run-many -t lint:fast typecheck -p wbs-be-01 wbs-store-sqlite --outputStyle=static` passed all five targets; `bunx prettier --check` passed the touched files; `bunx @fission-ai/openspec@1.12.0 validate --all --json` returned 139 valid, zero invalid.

The commit is blocked in this session: `git add -A` failed to create the worktree `index.lock` with `Read-only file system`, and a direct write probe at that Git metadata path failed the same way. Source changes remain in the worktree, unstaged. No push or full Nx gate was attempted.

### Second review — 2026-09-28

Astra's re-review found no remaining Critical, Important or Minor finding: consumption waits on the shared write coordinator and survives a concurrent rollback, the boot proof calls `running.delegationIssuer`, and the audience-array and gateway-cookie negatives exist.

Full suites outside the sandbox, `env -u CLAUDECODE bun test`, after main round 20 was merged: be-01 1357 pass, 0 fail; gw-01 130 pass, 0 fail; core 715 pass, 1 fail (the known Playwright spec collected by Bun); store-sqlite 1087 pass, 0 fail; contracts 404 pass, 0 fail. The sandbox's broad-run failures recorded above do not reproduce outside it.

## Slice 28 — explicit Auth0 linking

`POST /api/auth/link/auth0` proves the existing first-party password cookie and a freshly entered password, then starts a separate five-minute Auth0 code flow with `prompt=login`, state, nonce and PKCE. `GET /api/auth/link/auth0/callback` requires the same cookie and one unspent browser binding; it consumes the link transaction before exchange and never enters normal login resolution. The SQLite link rechecks activation, password-account status, pair owner and email owner in an immediate transaction and preserves the local ID. Both routes are under the existing `/api/auth/*` MCP exclusion; the pinned 40-tool list is unchanged. No migration, production key, real email, DNS or activation was added. Tests use reserved addresses and generate a JWT key per mounted app. No mail adapter is invoked in this slice; the injected dev/test mail sink belongs to task 4.1's challenge flow. BLOCKED for production use: the link callback URI must be allowlisted at Auth0 and activation requires operator action. The first requested Astra consultation returned no answer because workspace routing discovery failed; a later Astra review produced the slice 28 findings addressed below.

Refusals: start gives 401 `invalid_credentials` for missing/invalid first-party or fresh password proof and 403 `onboarding_inactive` before activation; origin and request parsing remain typed. Callback gives bodyless 400 for malformed provider arrivals, bodyless 401 for missing/swapped/replayed or unverified proofs, bodyless 403 for inactive state, and bodyless 409 for pair or email ownership collision. Unexpected trusted marker and store faults throw.

The table below is the original slice 28 fault-injection record from 2026-09-28. This review-fix pass did not repeat every historical injection. The fresh injections and their observed results are recorded in **Review fixes** below.

[Verification evidence (faults, 20 rows)](https://github.com/Prosperous-Unification/puni-00/blob/6db46bae81162f9d9aaa9f30b3205d6357e25f80/openspec/changes/organization-ownership-and-access/verify.md?plain=1#L884-L905)

The original slice run recorded 76 focused passes and 14 Nx targets, but did not run the store audit suite or include the two subsequently reported full-run failures. Its green summary applied only to those focused files. Listener-based `app.routes.test.ts` was excluded by name because sandbox `listen` returns EPERM. No SQL was added, so migration lint is not applicable. The requested full Nx gate and commit were not attempted in this sandbox.

### Review fixes (2026-09-28)

[Verification evidence (faults, 7 rows)](https://github.com/Prosperous-Unification/puni-00/blob/6db46bae81162f9d9aaa9f30b3205d6357e25f80/openspec/changes/organization-ownership-and-access/verify.md?plain=1#L911-L919)

Fresh restored checks: `env -u CLAUDECODE bun test` across eight touched OIDC, store, audit and contract files: 139 passed, zero failed; `NX_DAEMON=false NX_ISOLATE_PLUGINS=false bunx nx run-many -t lint:fast typecheck -p wbs-be-01 wbs-store-sqlite wbs-core wbs-contracts --outputStyle=static`: all targets passed (three cache hits); `bunx prettier --check` across the touched files: passed; `bunx @fission-ai/openspec@1.12.0 validate --all --json`: 139 passed, zero failed; `git diff --check`: passed. The first post-extraction focused run failed six legacy OIDC tests because `user.ts` still needed its `normalizeEmail` import; the import was restored before the 139-pass run. The full Nx gate, listener tests and commit were not run in this sandbox.

### Second review (2026-09-28)

Astra's re-review confirmed findings 1 and 3–5 fixed and one Important open: link proof refused only an explicit `passwordSessions: false`, while ordinary authentication with OIDC configured refuses unless it is explicitly `true`. Link proof now applies the same policy. Proof: checking only an explicit `false` made `admits a password session as link proof only when password sessions are explicitly enabled` in `auth-service-null-password.test.ts` fail (4 pass, 1 fail); restored, it and `oidc-identity.controller.db.test.ts` pass (27 pass).

## Pending gate output

- Targeted unit, mounted API, socket, MCP, migration and browser tests: pending.
- Migration lint: slice 1's `migration.sql` passes `bun run tools/tool-git-hooks/src/hooks/migration-lint.ts`. Paired MCP-store rollback: `rollbackMcpStore` with preflight (slice 3); the swap-level MCP rollback is task 7.2.
- `bunx nx format:check --all` and `bunx nx run-many -t test lint typecheck build`: pending.
- `bin/h2puni-gate.sh <sha>`: pending a committed implementation SHA; record its printed running SHA and full outcome.
- Implementation commit range and host gate: per slice, recorded by the batch integration gate.

## Decision

Implementation verification is pending. Do not mark the change complete or archive it from this spec-time record.

## Astra consultation

The requested `codex exec -m gpt-6-astra -c model_reasoning_effort=high --skip-git-repo-check` review of the MCP epoch cutover was attempted during this spec pass. It exited 1 with model refresh and workspace routing connection failures; no answer was returned. The mixed-version writer gap was closed by requiring old mcp-01 processes to drain and be fenced from restart before epoch advancement, with a planned production-path overlap test.

## Slice 27 — credential adapters and bearer context

Task 2.5 remains open. `POST /api/auth/context` exchanges one verified native WBS session from a browser cookie or Bearer header for a five-minute-or-shorter, fixed-audience `wbs-be-01/direct` context in an explicitly enabled composition. Its signed `first_party` variant has no invented upstream identity, client or grant. Direct contexts are reusable until expiry and recheck current membership and the activation marker on every resource request. Production still uses `REFUSE_BEARER_CONTEXT`, `REFUSE_DELEGATIONS` and `REFUSE_DELEGATION_ISSUANCE`; configuration alone activates nothing. No migration, real key, real email, real DNS or production data was used. Tests generated ephemeral direct signing keys and an ephemeral native session key in the enabled harness.

Mounted and unit R5 faults, each watched failing on 2026-09-28 before restoration:

[Verification evidence (faults, 22 rows)](https://github.com/Prosperous-Unification/puni-00/blob/6db46bae81162f9d9aaa9f30b3205d6357e25f80/openspec/changes/organization-ownership-and-access/verify.md?plain=1#L949-L972)

Focused runs after restoration: be-01 six files 42/42; contracts two files 9/9; core two files 10/10; mcp-01 generated-document 6/6, with `postApiAuthContext` absent from the pinned 40 tools and `EXCLUDED_PATHS` unchanged. `app.routes.test.ts` selected binding, policy and reachability cases 4/4; its listener case was not run because this sandbox refuses sockets with EPERM. `NX_DAEMON=false NX_ISOLATE_PLUGINS=false bunx nx run-many -t lint:fast typecheck -p wbs-be-01 wbs-core wbs-contracts --outputStyle=static` passed all 8 targets on the final run (3 cached). `bunx @fission-ai/openspec@1.12.0 validate --all --json` passed 139/139. No SQL was added, so migration lint was not applicable.

The required `cd tools/tool-devsync && env -u CLAUDECODE bun test src/` ran 391 tests: 380 passed and 11 failed. The README index test failed because its child process cannot write Git's temporary index in this sandbox (`Read-only file system`); ten other child-process/deployment probe tests failed, with repeated dconf read-only and connection errors in the run. A focused rerun of the index test reproduced the Git-index failure. The remaining ten failures were not independently diagnosed; the full devsync check and README index remain unverified. The Astra identity-boundary question was attempted with the requested read-only command; model refresh and workspace routing discovery failed, so no answer was returned.

BLOCKED outside this inert slice: production activation and key provisioning require real owner-approved keys and inventory; production identity/rights selection requires Dany's decision. Task 2.4 still owns durable browser organization binding and selection routes. Tasks 6.4–6.6 still own MCP consent/family binding, epoch cutover, upstream-token refusal and refresh-retry delegation. Verified upstream bearer issuance additionally needs a credential-expiry-bearing trusted adapter; the current `OidcIdentity` port exposes no expiry.

### Review fixes (2026-09-28)

[Verification evidence (faults, 5 rows)](https://github.com/Prosperous-Unification/puni-00/blob/6db46bae81162f9d9aaa9f30b3205d6357e25f80/openspec/changes/organization-ownership-and-access/verify.md?plain=1#L982-L988)

The malformed-cookie decoder was separately faulted by rethrowing its `URIError`; `refuses ambiguous browser and bearer credentials` then threw for a malformed cookie without a Bearer header. Restoring the modeled invalid-credential return passed.

Final focused verification in this worktree: `env -u CLAUDECODE bun test` over the five be-01 suites passed 88/88; `NX_DAEMON=false NX_ISOLATE_PLUGINS=false bunx nx run-many -t lint:fast typecheck -p wbs-be-01 --outputStyle=static` passed all three executed targets, 0 cached; `bunx prettier --check` passed on the eight touched files; `bunx @fission-ai/openspec@1.12.0 validate --all --json` passed 139/139. The first Nx invocation returned exit 0 with only sandbox socket warnings and no target record, so it was not counted as verification. No full Nx gate or listener test was run in this sandbox.

#### Second-round review fixes (2026-09-28)

- **Direct-token consumption accepted ambiguous raw cookies.** New mounted assertions in `issues a native direct context only for its own current membership` received 200 instead of 401 for a signed direct Bearer beside a malformed session cookie. After the fix, replacing the raw check with the old decoded check received 200 for a valid cookie followed by a malformed duplicate. `delegatedOrSession` now uses the raw session-cookie cardinality check before verifying a declared delegation. The adjacent `Proof:` comment names the observed duplicate-cookie fault.
- **Duplicate-cookie Proof cited a nonbreaking mutation.** Removing only the duplicate-count clause left `refuses ambiguous browser and bearer credentials` passing because the exact-one decode condition still refused duplicates. Changing that condition to accept any positive count received `first` instead of null. The redundant clause was removed; the dated `Proof:` comment now sits beside the exact-one condition and names this observed mutation.

Focused verification after restoration: `env -u CLAUDECODE bun test` over four be-01 suites passed 34/34. `NX_DAEMON=false NX_ISOLATE_PLUGINS=false bunx nx run-many -t lint:fast typecheck -p wbs-be-01 --outputStyle=static` passed three targets (0 cached). `bunx prettier --check` passed for the four touched files, and `bunx @fission-ai/openspec@1.12.0 validate --all --json` passed 139/139. The earlier round's 88/88 result above is historical. No full Nx gate or listener test was run in this sandbox.

## Slice 29 — Password email verification (task 4.1)

The additive `20260928040000_add_email_challenge` migration has a paired down script. The new `POST /api/onboarding/email-challenges` and `/confirm` endpoints use a 30-minute, 256-bit opaque token stored only as SHA-256 digest. The test harness captures tokens in an injected sink. The running app binds an explicit refusing sink, so delivery answers typed `503 delivery_failed`; no real email was sent. Confirmation reads activation per request and consumes a delivered, current, account-bound challenge in the same immediate transaction that updates the existing user's address and durable verification flag. The new operations appear in the pinned 42-tool MCP document, retaining the onboarding refusal for delegated callers.

TDD red: `env -u CLAUDECODE bun test src/controller/email-verification.controller.db.test.ts` in be-01 initially failed `keeps the password account ID after a delivered single-use challenge` with 404 instead of 201. Focused final runs after restoration: be-01 mounted email plus route-policy/reachability cases 12 passed, 2 filtered; store migration/rollback 26 passed; core endpoint 2 passed; contracts document/refusal 18 passed; MCP generated-document 6 passed. The unfiltered be-01 `app.routes.test.ts` attempt had 12 passing cases and one listener `EPERM` failure; its focused non-listener cases passed. The initially attempted `onboarding-shapes.test.ts` did not exist; the actual contracts document/refusal files were run instead.

Observed production-path faults, each restored afterward:

- Removing the durable verification predicate in onboarding failed the mounted `keeps the password account ID after a delivered single-use challenge` test on its stored-but-unverified address.
- Removing the issue or confirmation marker read separately failed `refuses inactive writes and unauthenticated or delegated callers` and `requires a password account and checks activation on confirmation`.
- Bypassing each route's delegation guard separately failed `refuses delegated onboarding discovery and writes` with the wrong typed refusal.
- The original ASCII negative used `étienne@example.org`, which does not expose Unicode case folding. The review probe showed `K@example.org` became `k@example.org` and issuance returned 201. The review fix checks ASCII before lowercasing at both boundaries; removing the confirmation ASCII predicate made `rejects malformed addresses at both HTTP boundaries` fail with 409 instead of 400.
- Removing the password predicate or diverting the external-identity lookup separately failed `requires a password account and checks activation on confirmation`; querying a different address or omitting case folding at issue failed `refuses failed delivery and address conflict without verifying either account`.
- Storing the raw token failed `keeps the password account ID after a delivered single-use challenge`; accepting pending delivery, bypassing owner or requested-address binding, expiry or consumption failed the mounted mismatch/pending/wrong-account/sequential-replay test. That original `Promise.all` test used one connection and did not prove competing-writer serialization. Bypassing revocation or its write failed `revokes an earlier challenge when another is issued`.
- Marking a failed delivery as delivered failed `refuses failed delivery and address conflict without verifying either account`. Bypassing the confirmation address collision read or its case folding separately failed `rechecks address ownership when confirming after another account adopts it`.
- Deleting the pending row from the injected sink and bypassing the delivery update's changed-row check failed `throws when the pending challenge disappears during injected delivery`.
- An abort trigger on the user update left `consumed_at` null; omitting that update failed `rolls challenge consumption back when the account update aborts` and the ID-preservation test.
- Replacing the down migration's retained-row predicate with true failed `challenge migration rolls back empty before activation and refuses retained rows`; removing its activation predicate failed `challenge rollback refuses activation without retained challenge rows`.
- Replacing the unique digest index with a plain index or removing the delivery-state CHECK separately failed `challenge schema rejects duplicate digests and unknown delivery states`.

`bun run tools/tool-git-hooks/src/hooks/migration-lint.ts` on both new SQL files exited 0. The final `NX_DAEMON=false NX_ISOLATE_PLUGINS=false bunx nx run-many -t lint:fast typecheck -p wbs-be-01 wbs-core wbs-store-sqlite wbs-contracts wbs-mcp-01 --outputStyle=static` passed all 12 targets, with one cached. The final per-project focused tests passed: be-01 17/17 (18 filtered), store-sqlite 26/26, core 2/2, contracts 18/18 and mcp-01 6/6.

`cd tools/tool-devsync && env -u CLAUDECODE bun test src/` ran 391 tests: 380 passed, 11 failed. The output showed listener `EPERM`, cross-device Git hard-link errors, and Git metadata write failures in the affected child-process tests; those 11 cases were not each independently diagnosed, so the full devsync check remains unverified. The focused README sweep and migration blob inventory cases passed 2/2. The separate unfiltered `app.routes.test.ts` run had one listener `EPERM` failure; its non-listener focused cases passed. The full h2puni gate was not run because this slice remains uncommitted in the sandbox and the slice instructions prohibit it.

Final `bunx prettier --check` over touched TS/Markdown/JSON files and `git diff --check` exited 0. `bunx @fission-ai/openspec@1.12.0 validate --all --json` reported 139/139 valid. The paired migration lint and focused tool-devsync README/blob checks were rerun after the final artifact edit and exited 0.

### Review fixes

- **Queued expiry:** The route now passes the clock function to the repository; confirmation samples it after acquiring the immediate SQLite write lock. `refuses a challenge that expires while confirmation waits for a separate writer` first returned 200 on the old path, then returned typed 409. Moving the clock sample back before the transaction reproduced the 200 and was restored. The losing account stayed unverified and the challenge unconsumed.
- **Competing writers:** The former `Promise.all` case is identified as sequential replay. `serializes competing address confirmations across processes` starts two independent Bun processes and SQLite connections behind a release barrier. It observed one success, one typed `address_conflict`, and an unchanged losing account and challenge. Replacing `IMMEDIATE` with `DEFERRED` and holding both readers after lookup made a worker exit with `SQLITE_BUSY` and failed the named test; the mutation was restored.
- **ASCII before folding:** `K@example.org` now receives 400 at issuance and confirmation. The issuance test first received 201 on the old path; removing the confirmation ASCII predicate failed the same named test with 409 instead of 400. Both mutations were restored.

### Review fixes — full-suite follow-up (2026-09-28)

- **Rollback schema snapshots:** The calendar marker, organization records, and optimizer rollback tests initially retained `email_challenge` in their expected post-rollback table lists. Each failed when the paired challenge down migration removed that table. The expected lists now exclude it; the five focused store files passed 82/82 after restoration.
- **Latest applied migration:** `organization activation marker schema > rolls back before activation and reapplies with a fresh seed` received `20260928040000_add_email_challenge` instead of the older delegation-use name. The assertion now expects the applied challenge migration; the same focused run passed.
- **Audit writes:** `stamps every insert with auditOnCreate` and `stamps every update with auditOnUpdate` exposed challenge writes and the unstamped `users` confirmation update. `emailChallenge` has no audit columns and is exempted; injecting `auditColumns()` into its schema failed `exempts only tables that carry no audit columns`. Confirmation now applies `auditOnUpdate` to the user row. A mounted test first found `updated_at = 1` after confirmation, passed after the fix, and failed again when the helper spread was removed; the spread was restored. The adjacent dated `Proof:` comments name these faults.
- **Migration inventory:** Both challenge SQL blobs were already listed in `repo-namespacing/preflight-inventory.md`; `git hash-object` matched both recorded hashes. No inventory edit was needed.

The first broad store run was invalidated by edits during its performance certification: `keeps cached medians within ten percent on homogeneous and mixed paired workloads` reported repository HEAD or status changed during the run (1129 pass, 1 fail). With no edits during the rerun, `env -u CLAUDECODE bun test src/` in store-sqlite exited 0: 1130/1130 tests across 84 files. Final focused runs passed 14/14 mounted email tests and 85/85 store migration and audit tests. `NX_DAEMON=false NX_ISOLATE_PLUGINS=false bunx nx run-many -t lint:fast typecheck -p wbs-be-01 wbs-store-sqlite --outputStyle=static` passed all five targets after an import-order correction. Prettier checked all touched files, and OpenSpec validation passed all 126 changes and 13 specs. No full Nx gate or listener test was run in this sandbox.

After restoration, `env -u CLAUDECODE bun test src/controller/email-verification.controller.db.test.ts` in be-01 passed 14/14. `NX_DAEMON=false NX_ISOLATE_PLUGINS=false bunx nx run-many -t lint:fast typecheck -p wbs-be-01 wbs-core wbs-store-sqlite --outputStyle=static` passed all requested targets. `bunx prettier --check` on the five touched files, `git diff --check`, and `bunx @fission-ai/openspec@1.12.0 validate --all --json` passed; OpenSpec reported 126/126 changes and 13/13 specs valid. The full Nx gate was not run as instructed for this sandbox.

**BLOCKED:** Real-address delivery needs a reviewed production mail adapter and owner authorization; the requested dev/test sink does not provide either. Internationalized address support needs a canonicalization rule compatible with the existing SQLite `lower(email)` uniqueness index. The required read-only Astra consultation was attempted but failed on workspace-routing transport, so this slice refuses non-ASCII addresses with typed 400. Task 4.1 stays open. The rendered recovery path is task 4.6. Production activation, keys, inventory and DNS remain outside this slice.

## Slice 30 — Invitations (task 4.4)

GET/POST `/api/organization/invitations`, DELETE `/api/organization/invitations/:id`, and POST `/api/onboarding/invitations/accept` use the existing invitation table and the slice-29 injected mail port. The test harness captures a generated ephemeral token; production's refusing sink answers `503 delivery_failed` and revokes the undelivered row. No real email, DNS, key or production data was used. Issuance stores only the digest, defaults to seven days, and checks current administrator authority in an immediate transaction. Revocation checks the active organization and offered role; a foreign id is indistinguishable from an absent id. Acceptance reads the current durable verified email, consumes once in the same immediate transaction as membership creation, and retains any existing membership role. The activation marker is read on each store call. Delegations are refused on all four routes.

TDD red: `env -u CLAUDECODE bun test src/controller/invitation.controller.db.test.ts` in be-01 first failed the inactive issuance case with HTTP 404 instead of typed 403 and the acceptance case because no token was delivered. The final focused be-01 command (`bun test` over the invitation, delegation and route-inventory files, filtered to invitation, delegated onboarding, policy and reachability cases) passed 20/20: 16 invitation, one delegation and three policy/reachability cases. Its unrelated listener case fails `EPERM` in this sandbox. The generated MCP document now pins 46 tools and passed 6/6; the four invitation operations remain visible in that inventory and refuse delegated callers. Contracts `document-from-shapes.test.ts` passed 17/17 and core `endpoint.test.ts` passed 2/2. A store `organization-records.db.test.ts` run passed 24/25; its pre-existing rollback-list expectation omitted slice 29's `20260928040000_add_email_challenge`, unrelated to this migration-free slice. The task stays open for live delivery.

Observed production-path faults, each restored afterward; the adjacent source `Proof:` comments name the corresponding tests:

[Verification evidence (faults, 15 rows)](https://github.com/Prosperous-Unification/puni-00/blob/6db46bae81162f9d9aaa9f30b3205d6357e25f80/openspec/changes/organization-ownership-and-access/verify.md?plain=1#L1054-L1070)

No migration was added. **BLOCKED:** Production cannot deliver invitations until a reviewed real-mail adapter and owner authorization exist; the injected sink is dev/test only and the production sink intentionally refuses. Administration also requires task 2.4's session-bound active organization, which production has not yet wired. Production activation, keys, inventory and DNS are outside this slice. The full gate and commit were not attempted in this sandbox by instruction.

Final checks: `NX_DAEMON=false NX_ISOLATE_PLUGINS=false bunx nx run-many -t lint:fast typecheck -p wbs-be-01 wbs-core wbs-store-sqlite wbs-contracts wbs-mcp-01 --outputStyle=static` passed all 12 targets, one cached; direct be-01 ESLint and TypeScript reruns after the final test edit passed. `app.test.ts` passed 3/3. `bunx @fission-ai/openspec@1.12.0 validate --all --json` reported 139/139 valid. `bunx prettier --check` over touched files and `git diff --check` passed. `cd tools/tool-devsync && env -u CLAUDECODE bun test src/` ran 391 tests: 380 passed, 11 failed under sandbox restrictions (listener `EPERM`, cross-device Git hard links, and inability to write Git metadata); its focused README sweep and migration blob inventory passed 2/2. Migration lint was not run because this slice added no SQL.

### Review fixes (2026-09-28)

- **Queued expiry and stamp:** `refuses an invitation that expires while acceptance waits for the write gate` first accepted an offer queued at 100 and released at 300 after expiry 200. `records acceptance at the time the write gate opens` first wrote `consumed_at` and `updated_at` as 100 after opening at 300. Acceptance now samples the injected clock once inside its immediate transaction and uses that instant for expiry, consumption and audit. Moving the sample before `gate.enter` made both named tests fail again; the mutation was restored.
- **Scoped listing:** `lists only invitations in the active organization` reads one offer from each of two organizations. Removing the list predicate returned both addresses and failed the exact assertion; restoring it passed.
- **Independent replay:** The earlier two-request test used one app connection and one coordinator, so its name now says serialized replay. `consumes once across independent SQLite processes` uses two Bun processes and two connections against one WAL file. Removing consumption made both answer success; changing the acceptance transaction from IMMEDIATE to DEFERRED made a worker exit 1 instead of returning the expected refusal. The restored transaction and consumption passed.
- **Audit:** `stamps every update with auditOnUpdate` first reported `invitation.ts: update of organizationInvitation`. The failed-delivery update now spreads the helper; replacing it with direct `updatedAt` made the same audit case fail again. The audit suite also exposed existing slice-29 writes: `emailChallenge` has no audit columns and is now a schema-checked exemption, while verified-email updates now stamp `users.updated_at`. The invitation insert now places `auditOnCreate` in its write expression so the existing audit source check can see it. The rollback test's injected insert abort observed HTTP 500 and null `consumed_at`; it did not, by itself, demonstrate a failing mutation.

After restoration, `env -u CLAUDECODE bun test src/controller/invitation.controller.db.test.ts` passed 20/20, the email-verification controller suite passed 14/14, and `env -u CLAUDECODE bun test src/audit.test.ts` passed 6/6. An earlier parallel run of the two controller suites timed out at a five-second process barrier; the sequential reruns above passed. `NX_DAEMON=false NX_ISOLATE_PLUGINS=false bunx nx run-many -t lint:fast typecheck -p wbs-be-01 wbs-core wbs-store-sqlite --outputStyle=static` passed all requested targets with no cached results. `bunx prettier --check` on the eight touched files, `git diff --check`, and `bunx @fission-ai/openspec@1.12.0 validate --all --json` passed; OpenSpec reported 139/139 valid. The full Nx gate and commit were omitted by the sandbox instruction.

## Slice 31 — Join-request decisions (task 4.5)

GET `/api/organization/join-requests` and POST `/:id/approve|deny` are mounted through the current active-organization resolver and new SQLite repository. Approval creates a seven-day, digest-only viewer/member invitation and resolves the request in one immediate transaction after rechecking current administrator authority, the applicant's verified address and the organization's exact verified domain. Denial only resolves the request. Foreign and missing ids share a 404; resolved requests return 409. A failed injected mail delivery returns 503 and revokes the undelivered invitation. It reopens the request when the pending slot is free; when the applicant submitted a replacement meanwhile, that newer request remains pending and the original remains resolved with a revoked invitation. The test-only injected sink captures tokens; no real email was sent. Production binds the refusing sink. No migration, real DNS, production data or real key was used.

TDD red: the first mounted test received 404 for GET `/api/organization/join-requests` instead of 200. The original approve/deny `Promise.all` test used one connection with synchronous transactions: it checked sequential conflict outcomes, not competing-writer serialization. After implementation, `env -u CLAUDECODE bun test src/controller/join-request.controller.db.test.ts src/controller/invitation.controller.db.test.ts src/controller/delegation.controller.db.test.ts -t 'organization join request decisions|organization invitations|refuses delegated onboarding discovery and writes'` in be-01 passed 37/37 (join requests 20/20). The app route inventory, identity and origin policies, and both reachability cases passed 4/4. `env -u CLAUDECODE bun test src/http/document-from-shapes.test.ts` in contracts passed 17/17; `env -u CLAUDECODE bun test src/http/endpoint.test.ts` in core passed 2/2; and `env -u CLAUDECODE bun test src/generated-document.test.ts` in mcp-01 passed 6/6. The generated MCP inventory is 49 tools, including three new operations; each join-request operation refuses delegated callers.

Observed production-path faults, each restored afterward; adjacent `Proof:` comments identify the guards:

[Verification evidence (faults, 17 rows)](https://github.com/Prosperous-Unification/puni-00/blob/6db46bae81162f9d9aaa9f30b3205d6357e25f80/openspec/changes/organization-ownership-and-access/verify.md?plain=1#L1093-L1111)

### Review fixes (2026-09-28)

- Failed-delivery compensation now checks for a newer pending request in the same immediate transaction as invitation revocation. The delayed sink test first returned 500 with the invitation still live; after the fix it returns 503 with the invitation revoked and replacement pending. Bypassing the competing-request branch made that named test fail again.
- The new rollback test aborts the request UPDATE after invitation INSERT. It observes no invitation and a pending request; removing the approval transaction left the invitation inserted and made the test fail. The older insertion-abort test proves only that an insertion failure leaves the request pending.
- The earlier independent-connection `Promise.all` case observed one success and one `request_resolved` for each pair, but its synchronous transactions ran sequentially. Bypassing approval's pending-status branch made that replay case fail. The second-round process test below replaces it as the concurrency proof.
- The mounted listing test seeds a foreign request; removing the list's organization predicate made it fail. The claim test seeds a foreign verified claim and an own nonverified or wrong-domain claim; removing organization, domain, and status predicates separately made it fail each time.
- A callback corrupts the administrator role after active-organization resolution. The mounted list first returned 403, then 500 after repository validation; bypassing the new validation returned 403 and failed the named test.
- The approval authority Proof now cites `rechecks administrator authority after active organization resolution`; `refuses a removed administrator` stopped in the resolver and did not exercise the repository check. Bypassing the repository authority branch failed the cited test.
- The focused be-01 join-request, invitation and delegation run passed 46/46. `NX_DAEMON=false NX_ISOLATE_PLUGINS=false env -u CLAUDECODE bunx nx run-many -t lint:fast typecheck -p wbs-be-01 wbs-store-sqlite wbs-core --outputStyle=static` passed all eight targets, one from cache. `bunx prettier --check` passed for the six touched files. `bunx @fission-ai/openspec@1.12.0 validate --all --json` reported 139/139 valid. The full h2puni gate was not run under this sandbox instruction; no commit was made.

#### Second-round review fixes (2026-09-28)

- `serializes overlapping approve/approve decisions across processes` and `serializes overlapping approve/deny decisions across processes` now run two Bun processes with separate WAL connections. The parent holds a competing `BEGIN IMMEDIATE` lock until both workers report that they have crossed a shared release barrier and are about to call the repository. Each pair then returns exactly one success and one `request_resolved`, with a matching final request and invitation count.
- Changing approval's `IMMEDIATE` transaction to `DEFERRED` made both named tests fail with a worker `SQLITE_BUSY`. Restoring it made both pass. Changing only denial's transaction to `DEFERRED` made the approve/deny test fail with `SQLITE_BUSY`; restoring it made the pair pass. The adjacent transaction `Proof:` comments cite these individual mutations. The barrier proves both workers were released while the holder owned the write lock; it does not prove their instructions executed at the same instant.
- Fresh checks: `env -u CLAUDECODE bun test src/controller/join-request.controller.db.test.ts src/controller/invitation.controller.db.test.ts src/controller/delegation.controller.db.test.ts -t 'organization join request decisions|organization invitations|refuses delegated onboarding discovery and writes' --timeout 15000` passed 47/47 in be-01. `NX_DAEMON=false NX_ISOLATE_PLUGINS=false env -u CLAUDECODE bunx nx run-many -t lint:fast typecheck -p wbs-be-01 wbs-store-sqlite --outputStyle=static` passed all five targets with no cache hits. `bunx prettier --check` passed for the four files touched in this round; `bunx @fission-ai/openspec@1.12.0 validate --all --json` passed 139/139; `git diff --check` passed. The full h2puni gate was excluded by the user's sandbox instruction, and no commit was made.

`env -u CLAUDECODE bun test src/organization-records.db.test.ts -t 'join request|invitation'` in store-sqlite passed 4/4. The unfiltered `env -u CLAUDECODE bun test src/organization-records.db.test.ts` passed 24/25; its rollback-list case still expects the pre-slice-29 migration list and fails on `20260928040000_add_email_challenge`. This slice adds no SQL and does not alter that rollback-list test under the task-4.1-only migration rule. The full h2puni gate and commit were not attempted under the slice's sandbox instructions.

**BLOCKED:** Live approval delivery needs a reviewed real-mail adapter and owner authorization. Production active-organization binding remains task 2.4, so administration is fail-closed there. Production activation, keys, inventory and DNS remain outside this slice. Task 4.5 stays open until those dependencies are supplied and verified.

Final verification: `NX_DAEMON=false NX_ISOLATE_PLUGINS=false bunx nx run-many -t lint:fast typecheck -p wbs-be-01 wbs-core wbs-store-sqlite wbs-contracts wbs-mcp-01 --outputStyle=static` passed all 12 targets. `bunx prettier --check` over every modified or untracked file and `git diff --check` passed. `bunx @fission-ai/openspec@1.12.0 validate --all --json` reported 139/139 valid. `cd tools/tool-devsync && env -u CLAUDECODE bun test src/` ran 391 tests: 380 passed, 11 failed due this sandbox's listener `EPERM`, cross-device Git hard-link attempts and forbidden Git-metadata writes; its current-document README sweep passed. Migration lint was skipped because this slice adds no SQL. The final focused per-project commands are recorded above; fe-01 was untouched, so no Vitest run was needed.

## Slice 32 — Maintained policy and challenges

2026-09-28, task 5.1 remainder. No migration, real signing key, production data, email delivery or DNS lookup was used. The two mounted routes are `GET /api/organization/domains` and `POST /api/organization/domains/challenges`. Both refuse before activation and require current super-admin membership. The challenge route returns `_wbs-verification.<domain>` and an organization/domain-bound TXT value with 32 random bytes, stores only SHA-256, and replaces a pending digest in one immediate transaction. The policy is a checked MIT asset with revision `2026-09-28.1`, a SHA-256 manifest, and directly pinned `tldts@7.4.12` ICANN/private PSL rules. Provider/relay entries are curated, with the update procedure and coverage limit in `docs/runbook-public-email-policy.md`.

TDD RED was observed before implementation: `reissues a pending claim in place and invalidates its old digest` failed with `reissueClaim is not a function`; `never lets a public suffix or a top-level domain be claimed` failed (`Expected: false, Received: true`) for `co.in`. Both pass after implementation.

The mounted domain grammar test initially accepted `example.com\\evil.com` and `%65xample.com` with 201 instead of returning 400. Both negative cases passed after rejecting these URL-rewritten spellings at the request boundary.

[Verification evidence (faults, 15 rows)](https://github.com/Prosperous-Unification/puni-00/blob/6db46bae81162f9d9aaa9f30b3205d6357e25f80/openspec/changes/organization-ownership-and-access/verify.md?plain=1#L1143-L1159)

Focused restored runs: domain unit 5/5; store policy and organization records 30/30; contracts refusal and document 18/18; be-01 mounted domain and route inventory/reachability 10/10 before two additional mounted negatives; those later passed individually 1/1 each; mcp-01 generated document 6/6; existing be-01 onboarding 15/15. The be-01 `app.routes.test.ts` listener case was excluded from the focused route inventory run because `Bun.serve` reports `EPERM` in this sandbox. The attempted store path `libs/wbs/adapters/store-sqlite/src/onboarding.db.test.ts` does not exist; onboarding was verified by its mounted be-01 file instead.

`BUN_INSTALL=/tmp/bun-install BUN_TMPDIR=/tmp TMPDIR=/tmp bun install --frozen-lockfile --offline` checked 1602 installs across 1447 packages with no changes. `bunx @fission-ai/openspec@1.12.0 validate --all --json` reported 139/139 valid. `cd tools/tool-devsync && env -u CLAUDECODE bun test src/` reported 380 pass, 11 fail; its focused README/index test failed because it tried to create a Git index temporary file under read-only `.git` metadata. The other broad devsync failures include sandbox child/process probes and are not claimed green. No SQL was added, so migration lint is not applicable. No full Nx gate or commit was attempted, per slice instructions.

Final restored focused rerun after the delegated-caller and foreign-claim tests: `env -u CLAUDECODE bun test apps/wbs/be-01/src/controller/domain-organization.controller.db.test.ts apps/wbs/be-01/src/app.routes.test.ts -t 'mounted organization domain challenges|enforces the complete pinned|shared HTTP shape reachability|binds each shared'` passed 12/12; `env -u CLAUDECODE bun test libs/wbs/domain/domain/src/public-email-domain.test.ts libs/wbs/adapters/store-sqlite/src/public-email-policy.test.ts libs/wbs/adapters/store-sqlite/src/organization-records.db.test.ts` passed 35/35. `bunx prettier --check` passed all 53 touched TS/Markdown/JSON files. `bunx @fission-ai/openspec@1.12.0 validate --all --json` again reported 139/139 valid. `NX_DAEMON=false NX_ISOLATE_PLUGINS=false bunx nx run-many -t lint:fast typecheck -p wbs-domain wbs-contracts wbs-core wbs-store-sqlite wbs-be-01 wbs-mcp-01 --parallel=1 --outputStyle=static` passed every typecheck and all lint targets except be-01's new test import order; after sorting, `bunx nx run wbs-be-01:lint:fast` passed. A full combined rerun after that import-only fix was not attempted.

Post-review verification: after the import-order and URL-host grammar fixes, a fresh combined `NX_DAEMON=false NX_ISOLATE_PLUGINS=false bunx nx run-many -t lint:fast typecheck -p wbs-domain wbs-contracts wbs-core wbs-store-sqlite wbs-be-01 wbs-mcp-01 --parallel=1 --outputStyle=static` passed all 14 targets (5 Nx cache hits). The full mounted domain file passed 8/8; Prettier on the review fix and this artifact passed, and `git diff --check` found no whitespace errors.

### Review fixes (2026-09-28)

[Verification evidence (faults, 3 rows)](https://github.com/Prosperous-Unification/puni-00/blob/6db46bae81162f9d9aaa9f30b3205d6357e25f80/openspec/changes/organization-ownership-and-access/verify.md?plain=1#L1171-L1175)

The final combined focused `env -u CLAUDECODE bun test` run passed 41/41 across the store and mounted domain files. `bunx nx run-many -t lint:fast typecheck -p wbs-core wbs-store-sqlite wbs-be-01` passed all eight targets (two cache hits); `bunx prettier --check` passed on the eight touched files; OpenSpec validation passed 139/139; and `wbs-be-01:build` completed with its asset copy command. The source-mode policy tests still cover absent, unreadable, malformed and checksum-invalid state; those faults yielded 500 through the mounted route, but that response alone does not establish which internal read failed. No full Nx gate or listener test was run for these review fixes, per the worktree instructions and socket restriction.

## Slice 33 — DNS verification

2026-09-28, task 5.2 partial. `POST /api/organization/domains/:id/verify` uses a caller-injected authoritative TXT resolver and a five-second bound. The production composition deliberately supplies a refusing resolver, so no real DNS query occurs in this slice. An exact current token promotes its digest to retained proof under an immediate transaction that rechecks activation, super-admin membership, challenge snapshot and policy; the verified-owner unique index decides competing claims. Missing and foreign IDs share `404 not_found`; stale, mismatch and taken are typed 409; resolver failure, malformed response and timeout are `503 dns_unavailable`. The endpoint is listed in the pinned generated MCP document and tool count; `EXCLUDED_PATHS` is unchanged.

TDD RED: mounted `refuses verification when authoritative DNS is unavailable without promoting the claim` initially received `404 NOT_FOUND` instead of `503 dns_unavailable`. Mounted `refuses a claim whose domain changes during DNS lookup` initially promoted the renamed row (200 instead of 409), then passed after the snapshot check. The earlier restored mounted file passed 15/15; app route reachability 3/3; store organization records 27/27; contracts document/refusal plus MCP document 24/24.

[Verification evidence (faults, 10 rows)](https://github.com/Prosperous-Unification/puni-00/blob/6db46bae81162f9d9aaa9f30b3205d6357e25f80/openspec/changes/organization-ownership-and-access/verify.md?plain=1#L1185-L1196)

The final focused restored command `env -u CLAUDECODE bun test --timeout 10000 apps/wbs/be-01/src/controller/domain-organization.controller.db.test.ts apps/wbs/be-01/src/app.routes.test.ts -t 'mounted organization domain challenges|binds each shared HTTP shape once|shared HTTP shape reachability'` passed 20, with 3 filtered. The earlier `env -u CLAUDECODE bun test libs/wbs/adapters/store-sqlite/src/organization-records.db.test.ts` passed 27; the final rerun including the activation test is recorded below. `env -u CLAUDECODE bun test libs/wbs/domain/contracts/src/http/refusal.test.ts libs/wbs/domain/contracts/src/http/document-from-shapes.test.ts apps/wbs/mcp-01/src/generated-document.test.ts` passed 24. `bunx @fission-ai/openspec@1.12.0 validate --all --json` reported 139/139 valid. The first lint/typecheck run failed on the combined 403 refusal declaration; after splitting it and completing the fixtures, `NX_DAEMON=false NX_ISOLATE_PLUGINS=false bunx nx run-many -t lint:fast typecheck -p wbs-core wbs-contracts wbs-store-sqlite wbs-be-01 wbs-mcp-01 --parallel=1 --outputStyle=static` passed all 12 targets, with one cache hit. A subsequent targeted rerun for the domain snapshot passed all five store and be-01 targets. `bunx prettier --check` and `git diff --check` passed before the final store activation proof; final formatting and validation are recorded below. No SQL or new test file was added, so migration lint and tool-devsync's new-test index gate do not apply. No full Nx gate or commit was attempted, per slice instructions.

### Review fixes (2026-09-28)

- Queued expiry: store `refuses a challenge that expires while verification waits for the write gate` received `verified` with the pre-gate stamp; reading the injected clock inside the immediate transaction returns `stale` and leaves the row pending. The old after-lookup test did not cover gate wait time.
- Verify delegation: mounted `refuses a delegated caller even with current super-admin membership` now supplies a current claim and matching DNS. Removing only the verify guard returned 200 instead of 403; restoring it returned 403.
- Corrupt pending state at initial read: mounted `surfaces corrupt pending proof fields as a server error` received 409 when both pending proof fields were null before verification began. The initial-read guard yields the mounted 500 response. The initial assertion expected a JSON error, but Elysia's observed unmodeled-error body is `Internal Server Error`; the assertion was corrected to that response. This test did not exercise corruption during DNS lookup.
- Concurrent ownership: the earlier two-owner fixture called verify sequentially. The new mounted test holds both DNS lookups, releases them together, and checks one 200, one 409, and the loser's unchanged pending digest. Dropping `organization_domain_claim_owner` made both respond 200; restoring the index made the test pass.
- Commit-phase corrupt pending state: mounted `surfaces pending proof fields corrupted during DNS lookup as a server error` changes both nullable challenge fields to NULL inside the injected resolver, after the initial read and before the immediate transaction. It received 409 `stale` before the commit-phase guard, and again when that guard was removed. Restoring the guard yielded 500 `Internal Server Error` and left the row pending with no retained proof. A first attempted fixture nulled only one field, violating the database challenge-pair constraint; the resolver catch returned 503, so that attempt was not evidence of the commit-phase behavior.

Restored checks: `env -u CLAUDECODE bun test --timeout 10000 apps/wbs/be-01/src/controller/domain-organization.controller.db.test.ts libs/wbs/adapters/store-sqlite/src/organization-records.db.test.ts` passed 50/50. `NX_DAEMON=false NX_ISOLATE_PLUGINS=false bunx nx run-many -t lint:fast typecheck -p wbs-core wbs-store-sqlite wbs-be-01 --parallel=1 --outputStyle=static` passed all requested targets (one cache hit). `bunx prettier --check` passed the six touched files. `bunx @fission-ai/openspec@1.12.0 validate --all --json` reported 139/139 valid. `git diff --check` passed. No full Nx gate, commit, or socket listener was attempted, per slice instructions.

**BLOCKED:** production authoritative DNS resolver binding remains absent because this slice forbids real DNS. Task 5.2 remains unchecked; activation and production DNS verification remain unavailable. No real keys, production data, real email or DNS were used; email sending would use the existing injected dev/test sink in its own slice.

Final restored check after the activation-marker proofs: `env -u CLAUDECODE bun test libs/wbs/adapters/store-sqlite/src/organization-records.db.test.ts` passed 28/28. `NX_DAEMON=false NX_ISOLATE_PLUGINS=false bunx nx run-many -t lint:fast typecheck -p wbs-store-sqlite wbs-be-01 --parallel=1 --outputStyle=static` passed all five targets. Prettier on all 16 touched files and `git diff --check` passed. OpenSpec validation again passed 139/139. The mounted be-01 suite's final run passed 20/20 selected tests; contracts/MCP remained 24/24 from their focused run.

Second-round restored checks for the commit-phase corruption fix: `env -u CLAUDECODE bun test --timeout 10000 apps/wbs/be-01/src/controller/domain-organization.controller.db.test.ts libs/wbs/adapters/store-sqlite/src/organization-records.db.test.ts` passed 51/51. `NX_DAEMON=false NX_ISOLATE_PLUGINS=false bunx nx run-many -t lint:fast typecheck -p wbs-store-sqlite wbs-be-01 --parallel=1 --outputStyle=static` passed all five targets without cache hits. `bunx prettier --check` passed the three touched files; `git diff --check` passed. `bunx @fission-ai/openspec@1.12.0 validate --all --json` reported 139/139 valid. These checks did not exercise a real authoritative DNS resolver or a listening socket.

## Slice 34 — retained proof checks

2026-09-28, task 5.3 partial. The injected, dormant be-01 worker calls the core proof service; no timer starts in production. It selects verified claims seven days after their last check, hashes exact organization/domain-bound TXT records, and records check and success timestamps under an immediate transaction that rechecks activation, claim snapshot and maintained policy. Domain GET includes both timestamps and a `proofWarning` after a failed check. The initial 24-hour challenge expiry is never consulted for retained proof. No new route, migration, real DNS, real key, production data or email delivery was used; any later email delivery must use the injected dev/test mail sink.

TDD RED: mounted `shows retained proof check timestamps and a warning after a failed day-seven check` first lacked the GET fields, then failed because the worker entry point did not exist. Restored, four new mounted tests passed. Faults were injected separately, observed failing, and restored:

[Verification evidence (faults, 8 rows)](https://github.com/Prosperous-Unification/puni-00/blob/6db46bae81162f9d9aaa9f30b3205d6357e25f80/openspec/changes/organization-ownership-and-access/verify.md?plain=1#L1222-L1231)

Focused final commands: `env -u CLAUDECODE bun test --timeout 10000 src/controller/domain-organization.controller.db.test.ts` in be-01 passed 21/21; `env -u CLAUDECODE bun test src/organization-records.db.test.ts` in store-sqlite passed 28/28; `env -u CLAUDECODE bun test src/http` in core passed 31/31; contracts' `env -u CLAUDECODE bun test src/http/document-from-shapes.test.ts src/http/refusal.test.ts` passed 18/18; mcp-01's `env -u CLAUDECODE bun test src/generated-document.test.ts` passed 6/6 with no tool-list change. The initial unqualified be-01 file run passed 19 and timed out the existing five-second resolver test at Bun's five-second default; rerunning with the slice-33 ten-second bound passed.

**BLOCKED:** production authoritative DNS binding and automatic worker scheduling remain absent. Production's resolver still refuses, and the worker is not started until the activation path can supply and prove a real authoritative resolver. Task 5.3 remains unchecked. No SQL or new test file was added, so migration lint and tool-devsync's new-test README index check do not apply. The full Nx gate and commit were excluded by the slice instructions.

Final static checks: `NX_DAEMON=false NX_ISOLATE_PLUGINS=false bunx nx run-many -t lint:fast typecheck -p wbs-core wbs-contracts wbs-store-sqlite wbs-be-01 --parallel=1 --outputStyle=static` passed all ten tasks (three cache hits). `bunx @fission-ai/openspec@1.12.0 validate --all --json` passed 139/139; `git diff --check` passed. Prettier reported two formatting changes, which were applied before the final check.

### Review fixes (2026-09-28)

[Verification evidence (faults, 4 rows)](https://github.com/Prosperous-Unification/puni-00/blob/6db46bae81162f9d9aaa9f30b3205d6357e25f80/openspec/changes/organization-ownership-and-access/verify.md?plain=1#L1241-L1246)

Bypassing the moved seven-day due filter made mounted `shows retained proof check timestamps and a warning after a failed day-seven check` record a day-six check (`checked: 1` instead of `0`). All injected faults above were restored. The final `env -u CLAUDECODE bun test apps/wbs/be-01/src/controller/domain-organization.controller.db.test.ts libs/wbs/adapters/store-sqlite/src/organization-records.db.test.ts` passed 61/61; a targeted rerun after the test's lint correction passed 3/3. `NX_DAEMON=false NX_ISOLATE_PLUGINS=false bunx nx run-many -t lint:fast typecheck -p wbs-core wbs-store-sqlite wbs-be-01 --parallel=1 --outputStyle=static` passed all eight targets (two cache hits). Prettier passed on the five touched files, OpenSpec validation reported 139/139 valid, and `git diff --check` passed. The full Nx gate, commit, and socket listener checks were not run under this worktree's instructions and sandbox restrictions.

## Slice 35 — rotation and suspension

2026-09-28, task 5.4 partial. Mounted `POST /api/organization/domains/:id/rotate` issues a new bound TXT proof under an immediate transaction and current super-admin membership. The previous digest remains eligible for less than 24 hours. The dormant worker suspends after 14 days without a successful proof; the `verified`/`suspended` unique-owner index retains the owner, and memberships are untouched. The claim-side `isVerifiedDomain` check refuses suspended claims for task 4.5's approval path. No migration, real DNS, real key, production data or real email was used. Any email delivery belongs to the injected dev/test mail sink port.

TDD RED: mounted `rotates an owned proof and accepts the old proof only during overlap` received 404 before the route existed; `suspends without releasing domain ownership or memberships` found `verified` instead of `suspended` on day 14. The restored focused lifecycle tests passed.

[Verification evidence (faults, 9 rows)](https://github.com/Prosperous-Unification/puni-00/blob/6db46bae81162f9d9aaa9f30b3205d6357e25f80/openspec/changes/organization-ownership-and-access/verify.md?plain=1#L1256-L1266)

The mounted pre-activation route refused 403; the store-marker proof calls the production repository directly because `OrganizationAccess.resolve` refuses the HTTP request first. Mounted onboarding after worker suspension returned `create_organization` for a verified address on the suspended domain. The full 4.5 approval transaction is outside this slice and remains unverified.

Final focused checks: be-01 `env -u CLAUDECODE bun test --timeout 10000 src/controller/domain-organization.controller.db.test.ts src/app.routes.test.ts -t 'mounted organization domain challenges|binds each shared HTTP shape once|enforces the complete pinned identity|shared HTTP shape reachability'` passed 33 with 2 listener-bound tests filtered; core `env -u CLAUDECODE bun test src/http` passed 31; store-sqlite `env -u CLAUDECODE bun test src/organization-records.db.test.ts` passed 28; contracts' `env -u CLAUDECODE bun test src/http/document-from-shapes.test.ts src/http/refusal.test.ts` passed 18; mcp-01's `env -u CLAUDECODE bun test src/generated-document.test.ts` passed 6. The unfiltered be-01 run had one listener `EPERM` refusal from the sandbox; the policy-list test's ordering issue was fixed before the 33-test run. `NX_DAEMON=false NX_ISOLATE_PLUGINS=false bunx nx run-many -t lint:fast typecheck -p wbs-core wbs-contracts wbs-store-sqlite wbs-be-01 wbs-mcp-01 --parallel=1 --outputStyle=static` passed all 12 targets (one cache hit). `bunx prettier --check` on all touched files and `git diff --check` passed. `bunx @fission-ai/openspec@1.12.0 validate --all --json` reported 139/139 valid.

**BLOCKED:** production authoritative DNS binding and automatic worker scheduling remain absent. The 4.5 approval path is in another worktree; this slice provides only its claim-side status check. Task 5.4 remains unchecked. No SQL or new test file was added, so migration lint and tool-devsync's new-test README index check do not apply. The full Nx gate and commit were excluded by the slice instructions.

## Slice 36 — recovery and release

2026-09-28, task 5.5 backend slice. The existing mounted `POST /api/organization/domains/:id/verify` restores a suspended claim on exact retained or freshly rotated organization-bound TXT proof. `DELETE /api/organization/domains/:id` answers 204 after an immediate transaction rechecks the activation marker, current super-admin role, owning organization and verified/suspended status. It deletes the owner and all older pending claims for that exact domain, requiring a fresh challenge before transfer. The new MCP operation was added to the generated tool pin and README count (45); `EXCLUDED_PATHS` is unchanged. All DNS uses the injected resolver and clock. No real keys, production data, email or DNS were used; email delivery remains assigned to the injected dev/test mail sink port. No migration was added.

TDD RED: mounted suspended recovery first returned stale 409; release first returned route 404; suspended rotation first returned stale 409. The first release test reached the route but found a 500 due to a missing `EMPTY` representation; that reply was corrected before the full run.

[Verification evidence (faults, 11 rows)](https://github.com/Prosperous-Unification/puni-00/blob/6db46bae81162f9d9aaa9f30b3205d6357e25f80/openspec/changes/organization-ownership-and-access/verify.md?plain=1#L1280-L1292)

Focused verification: be-01 `env -u CLAUDECODE bun test --timeout 10000 src/controller/domain-organization.controller.db.test.ts src/app.routes.test.ts -t 'mounted organization domain challenges|binds each shared HTTP shape once|enforces the complete pinned identity|shared HTTP shape reachability'` passed 38, 2 listener-bound tests filtered. Core `env -u CLAUDECODE bun test src/http` passed 31; store-sqlite `env -u CLAUDECODE bun test src/organization-records.db.test.ts` passed 28; contracts `env -u CLAUDECODE bun test src/http/document-from-shapes.test.ts src/http/refusal.test.ts` passed 18; mcp-01 `env -u CLAUDECODE bun test src/generated-document.test.ts` passed 6 after correcting the pin's alphabetical order. `NX_DAEMON=false NX_ISOLATE_PLUGINS=false bunx nx run-many -t lint:fast typecheck -p wbs-core wbs-contracts wbs-store-sqlite wbs-be-01 wbs-mcp-01 --parallel=1 --outputStyle=static` passed all 12 targets. `bunx prettier --check` for touched code/spec/task files, `git diff --check`, and `bunx @fission-ai/openspec@1.12.0 validate --all --json` passed (139/139 valid). The first mounted run used Bun's default five-second deadline, so two existing five-second resolver timeout tests timed out; rerunning at ten seconds passed them. No SQL or new test file was added, so migration lint and tool-devsync's new-test README index check do not apply.

**BLOCKED:** production authoritative DNS binding and automatic worker scheduling from 5.3/5.4 remain unwired; task 5.5 stays unchecked until the activated lifecycle can be proved. Frontend integration is deferred to 4.6. The full Nx gate and commit were excluded by the slice instructions.

### Review fixes (2026-09-28)

[Verification evidence (faults, 8 rows)](https://github.com/Prosperous-Unification/puni-00/blob/6db46bae81162f9d9aaa9f30b3205d6357e25f80/openspec/changes/organization-ownership-and-access/verify.md?plain=1#L1300-L1309)

The earlier review's fault injections were restored, and its recorded focused run passed 71/71 at that point. The four new rows above record this review's observed failures; all injections were restored. The bystander row was re-observed at commit time (1 fail with the domain predicate removed). Final focused `env -u CLAUDECODE bun test --timeout 10000 apps/wbs/be-01/src/controller/domain-organization.controller.db.test.ts libs/wbs/adapters/store-sqlite/src/organization-records.db.test.ts` passed 82/82; `bunx nx run-many -t lint:fast typecheck -p wbs-core wbs-store-sqlite wbs-be-01` succeeded; Prettier passed on the six touched files. The full Nx gate is left to the integrator.

### Review fixes — Fable follow-up (2026-09-29)

[Verification evidence (faults, 3 rows)](https://github.com/Prosperous-Unification/puni-00/blob/6db46bae81162f9d9aaa9f30b3205d6357e25f80/openspec/changes/organization-ownership-and-access/verify.md?plain=1#L1315-L1319)

## Slice 39a — password email verification screens (task 4.6)

`EmailVerification` renders inside onboarding's `verification_required` state. Component tests drive the real `browserClient` through a stubbed `fetch`.

[Verification evidence (faults, 2 rows)](https://github.com/Prosperous-Unification/puni-00/blob/6db46bae81162f9d9aaa9f30b3205d6357e25f80/openspec/changes/organization-ownership-and-access/verify.md?plain=1#L1325-L1328)

Both faults were restored before commit.

## Slice 39b — invitations and the organization page (task 4.6)

[Verification evidence (faults, 3 rows)](https://github.com/Prosperous-Unification/puni-00/blob/6db46bae81162f9d9aaa9f30b3205d6357e25f80/openspec/changes/organization-ownership-and-access/verify.md?plain=1#L1334-L1338)

All faults were restored before commit.

## Slice 39c — join-request decisions (task 4.6)

[Verification evidence (faults, 2 rows)](https://github.com/Prosperous-Unification/puni-00/blob/6db46bae81162f9d9aaa9f30b3205d6357e25f80/openspec/changes/organization-ownership-and-access/verify.md?plain=1#L1344-L1347)

Both faults were restored before commit. `drops every panel when another panel loses access` covers a loss reported by the join-request panel clearing the invitation rows.

## Slice 39d — domain settings (task 4.6)

[Verification evidence (faults, 3 rows)](https://github.com/Prosperous-Unification/puni-00/blob/6db46bae81162f9d9aaa9f30b3205d6357e25f80/openspec/changes/organization-ownership-and-access/verify.md?plain=1#L1353-L1357)

All faults were restored before commit.

### Slice 39d review fixes (Fable, 2026-09-29)

[Verification evidence (faults, 2 rows)](https://github.com/Prosperous-Unification/puni-00/blob/6db46bae81162f9d9aaa9f30b3205d6357e25f80/openspec/changes/organization-ownership-and-access/verify.md?plain=1#L1363-L1366)

The invitation code input now sets `autoComplete="off"`. Both faults were restored before commit.

## Slice 39e — member list (task 4.6)

[Verification evidence (faults, 7 rows)](https://github.com/Prosperous-Unification/puni-00/blob/6db46bae81162f9d9aaa9f30b3205d6357e25f80/openspec/changes/organization-ownership-and-access/verify.md?plain=1#L1372-L1380)

All faults were restored before commit.

### Slice 39e review fixes (Fable, 2026-09-29)

Before this fix, a delegated `read write` token for a super-admin could administer memberships: PATCH answered 200 and DELETE answered 204. Both writes now refuse delegated callers with `insufficient_scope`, as every other administration route does.

[Verification evidence (faults, 2 rows)](https://github.com/Prosperous-Unification/puni-00/blob/6db46bae81162f9d9aaa9f30b3205d6357e25f80/openspec/changes/organization-ownership-and-access/verify.md?plain=1#L1388-L1391)

`refuses a removed administrator` now pins `not_a_member`. The MCP README says that the membership tools answer MCP clients 403. Both faults were restored before commit.

## Slice 39f — Auth0 link recovery (task 4.6)

[Verification evidence (faults, 7 rows)](https://github.com/Prosperous-Unification/puni-00/blob/6db46bae81162f9d9aaa9f30b3205d6357e25f80/openspec/changes/organization-ownership-and-access/verify.md?plain=1#L1397-L1405)

All faults were restored before commit. The existing mounted link tests now assert outcomes through `outcomeOf`, which also requires the fixed-path shape and the cookie clear on every callback they make.

### Slice 39f review fixes (Fable, 2026-09-29)

Before this fix, a forged cross-site GET to the link callback (forged state, malformed parameters, a polluted query or HEAD) cleared `__Host-wbs_link`, so the victim's honest callback was then refused. The cookie now clears only on consumption, on an absent binding and on `linked`.

[Verification evidence (faults, 3 rows)](https://github.com/Prosperous-Unification/puni-00/blob/6db46bae81162f9d9aaa9f30b3205d6357e25f80/openspec/changes/organization-ownership-and-access/verify.md?plain=1#L1413-L1417)

The honest callback in the forged-callback test sends the cookie the way a browser would and links. A throw after `links.consume` is left as the app's 500, as the comment on the callback handler explains, rather than caught into `?auth_link=failed`. All faults were restored before commit.

### Slice 2.4B1 implementation evidence

Architecture acceptance is recorded in `design.md`. This slice adds the shared authority and its checks to the explicitly enabled browser composition only; logout/rotation/refresh lifecycle wiring, production activation and task 2.4 remain open.

[Verification evidence (faults, 8 rows)](https://github.com/Prosperous-Unification/puni-00/blob/6db46bae81162f9d9aaa9f30b3205d6357e25f80/openspec/changes/organization-ownership-and-access/verify.md?plain=1#L1425-L1434)

Observed commands: `env -u CLAUDECODE bun test src --timeout=10000` from `apps/wbs/be-01` passed 1606, skipped 1, failed 0 (41,890 assertions). The same command from `libs/wbs/adapters/store-sqlite` passed 1201, failed 0 (10,443 assertions) with local subprocess access; its first sandboxed run had three `EPERM` child-stdin failures and migration-order fixtures that were updated without weakening their ordered assertions. These full runs preceded only the later test-only in-flight and unreadable-read additions. Their final focused rerun passed: mounted browser selection 8/8 (85 assertions) with local JWKS listener access, and runtime/store 7/7 (22 assertions). Initial sandboxed JWKS execution was refused at `Bun.serve` with `EPERM`; the same command passed with approved local access. `bun run tools/tool-git-hooks/src/hooks/migration-lint.ts` on the paired SQL files passed. Uncached `bunx nx run-many -t lint typecheck -p wbs-be-01 wbs-store-sqlite --parallel=2 --skip-nx-cache` passed five tasks. `module-labels.test.ts` and `service-kinds.test.ts` passed 23/23. Cached OpenSpec CLI 1.12.0 validated the targeted change 1/1 and all artifacts 145/145. `bunx nx format:check --all` and `git diff --check` passed. The canonical h2puni gate remains required on the final committed SHA; these local results do not claim it.

The first exact-SHA h2puni gate on `caff918986c5a1e0516cf286a381bfd1d7e15f56` exposed two cross-project checks. The repo-namespacing handoff compared all current migrations to its frozen historical inventory and reported the two new B1 SQL blobs as unexpected. The corrected test compares only inventoried paths, preserving its original moved-file/blob guard. A watched omission of the inventoried `add_spaces/down.sql` failed with that exact missing path and blob; the restored focused test passed 1/1 and its whole file passed 15/15. Uncached `tool-devsync` lint and typecheck passed. A local full devsync run passed 391/392; its unrelated poller fixture refused a target that borrowed source repository objects (code 46), while that poller case passed on h2puni's isolated gate tree. The backend tier audit also found that the new in-flight SQLite test was named `.test.ts` instead of `.db.test.ts`; after renaming, that audit and the test passed 3/3 together. The interim `990b0290bccafb93e76bc4e0ea78086ca2f7396a` gate was canceled while queued because that SHA still carried the naming fault.

Final B1 canonical gate evidence: `bin/h2puni-gate.sh a79aad949de839e9e93e8068832511e836f9b80f` printed `h2puni gate: running on a79aad949de839e9e93e8068832511e836f9b80f` and exited 0. OpenSpec validated 145/145; the Nx test/lint/typecheck/build matrix succeeded for 35 projects plus five dependencies; Twilight Burokrat test/typecheck/build and `lint:source` passed; `solver-image-smoke` passed 3/3. Full log: `/tmp/puni-01052-b1-h2puni-gate-a79aad94.log`. This local canonical gate does not satisfy the separate external trusted-wiki activation check; PR #257's exact-head lint failed before source lint because the three activation inputs were empty.

### Slice 2.4B2 planned verification

Architecture and coordinator defaults are recorded in `design.md`. B2.1 is reviewed and B2.2 is in progress; logout, UI acknowledgment, production activation and task 2.4/D2 remain open. Required production-path negatives:

| Acceptance                                        | Required observed failure when guard is removed or dependency is broken                                                                                          | Result  |
| ------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------- |
| Logout wins over paused refresh across processes  | Remove shared generation check; deferred provider response must recreate/issue credential and fail the test                                                      | Pending |
| Refresh commits before logout                     | Revoke only predecessor; successor replay must succeed and fail the test                                                                                         | Pending |
| Provider keeps unchanged refresh token            | Restore unconditional `TokenStore.save()` completion; logout race must be lost and test fail                                                                     | Pending |
| Provider rotates refresh token                    | Omit atomic predecessor-revoke/successor-association; old pair must remain usable and test fail                                                                  | Pending |
| Concurrent refresh completions                    | Remove conditional generation update; both callers must publish and test fail                                                                                    | Pending |
| Logout after refresh using predecessor credential | Drop historical tuple-to-lifecycle association or require logout's stale generation; successor remains usable                                                    | Pending |
| Refresh material replacement                      | Install before durable CAS or overwrite/delete a winning local record; controlled losing refresh changes the winner                                              | Pending |
| Provider rotation followed by local write failure | Retry the potentially consumed old refresh secret or issue a cookie; failure must be observed                                                                    | Pending |
| Provider returns identical access-token bytes     | Remove the identical-bytes refusal; refresh incorrectly returns `204` and a replacement `Set-Cookie` for the revoked tuple instead of requiring reauthentication | Pending |
| Cross-kind login replacement                      | Skip predecessor classification; a native credential remains usable after OIDC replacement, or a mismatched pair causes a side effect before refusal             | Pending |
| Independent sessions and users                    | Key fence/revocation by user alone; unrelated credential must fail                                                                                               | Pending |
| Mixed access/correlation pair and delegation      | Skip association/kind admission; observe side effect before refusal and fail                                                                                     | Pending |
| Durable failure before cookie or acknowledgment   | Acknowledge before transaction commit; injected write failure must produce success and test fail                                                                 | Pending |
| Provider logout failure after local commit        | Move local close after provider call; upstream fault must leave old pair usable and test fail                                                                    | Pending |
| Retry after committed logout/lost response        | Make close non-idempotent or require provider success again; proved retry must fail                                                                              | Pending |
| Native logout without OIDC lifecycle              | Skip exact B1 revocation or add user-wide revocation; exact native pair/independent credential test fails                                                        | Pending |
| Restart with absent process-local refresh secret  | Reconstruct refresh authority from caller claims; test must accept instead of requiring reauthentication                                                         | Pending |
| Browser sign-out waits for server outcome         | Bypass acknowledgment/failure state; UI must report signed-out after server refusal and test fail                                                                | Pending |
| Production remains unbound                        | Compose the enabled selector in production; boot refusal test must fail                                                                                          | Pending |

Replace `Pending` with exact commands, output and watched-fault observations after Sol medium implements the staged slices. Keep 2.4/D2 unchecked until backend lifecycle races and actual browser logout pass.

B2.2 local attempt correction on the isolated implementation branch: the mounted OIDC file (`cd apps/wbs/be-01 && bun test src/controller/oidc-identity.controller.db.test.ts --timeout=30000`) passed 43/43, 219 assertions before the final independent-correlation and cleanup-fault fixtures; those additional focused cases passed 1/1 each. `bun test libs/wbs/adapters/auth/src/oidc-store.test.ts libs/wbs/domain/contracts/src/http/auth-oidc-shapes.test.ts --timeout=10000` passed 21/21, 73 assertions. `bunx tsc --build --force apps/wbs/be-01/tsconfig.json libs/wbs/adapters/auth/tsconfig.json libs/wbs/domain/contracts/tsconfig.json` exited 0 after the `refresh_in_progress` refusal entered the shared contract. `BUN_INSTALL=/tmp/puni-bun-install /tmp/puni-openspec-cli/node_modules/.bin/openspec validate organization-ownership-and-access --json` passed 1/1. Final reruns and canonical gate are pending.

Watched faults on the mounted production path: removing the nonblocking exact-record claim changed the paused-after-CAS contender from expected 409 to 401; disabling spent-secret cleanup left `refresh-1` readable after JWKS failure instead of null; removing Authorization admission returned 204 instead of 401 for a delegated bearer plus correlation. The paused owner otherwise returned 204 and installed generation 2, while the 409 contender sent no `Set-Cookie` and made no provider call. A second correlation completed independently while the first provider was held (1/1, five assertions). Deleting the captured local record and closing the durable successor during an owner's post-CAS pause prevented its later installation (1/1, six assertions). Injecting a cleanup throw after a JWKS throw emitted one 500 diagnostic containing both fault messages, with no `Set-Cookie` (1/1, six assertions). Unit claim ownership negatives prove an old release cannot release a successor claim and logout invalidates a pending owner (2/2, ten assertions). These observations establish only B2.2's local-attempt slice, not B2.3 logout endpoint or cross-process UI behavior.

The stale-release mutation changed `RefreshAttempt.release()` to clear the latest stored record's claim rather than only its own; `bun test libs/wbs/adapters/auth/src/oidc-store.test.ts --timeout=10000 -t 'gives one exact refresh attempt ownership'` failed 0/1 at `Expected: "busy"`, receiving a new attempt object. The guard was restored.

Final B2.2 correction check matrix on the uncommitted isolated tree: `cd apps/wbs/be-01 && bun test src/controller/oidc-identity.controller.db.test.ts --timeout=30000` passed **47/47, 240 assertions**; `bun test libs/wbs/adapters/auth/src/oidc-store.test.ts libs/wbs/domain/contracts/src/http/auth-oidc-shapes.test.ts --timeout=10000` passed **21/21, 73 assertions**; and `cd apps/wbs/be-01 && bun test src/controller/auth-oidc-endpoints.test.ts src/controller/oidc.integration.test.ts src/http/elysia/auth-oidc.test.ts src/app.routes.test.ts --timeout=30000` passed **72/72, 1427 assertions** with approved local listener access. The first adjacent run had one environment-only `Bun.serve` EPERM and two old 2-cookie assertions despite B2.2's already-established third organization-cookie clear; the focused HTTP file passed 10/10 after those assertions were corrected, and the full four-file rerun passed. `bunx tsc --build --force apps/wbs/be-01/tsconfig.json libs/wbs/adapters/auth/tsconfig.json libs/wbs/domain/contracts/tsconfig.json` exited 0; ESLint on all seven changed TS files exited 0; Prettier check on all changed TS and OpenSpec files passed; `git diff --check` exited 0. Cache-backed OpenSpec `validate --all --json` passed **145/145** (127 changes, 18 specs). No exact-SHA canonical gate has run for this still-uncommitted correction; B2.3–B2.5 remain open.

## B2.3 mounted browser logout and replacement — implementation candidate

Enabled native-only password login still issues its credential in JSON. The mounted register/login response token is accepted for common logout only as a sole first-party native Authorization Bearer at the exact Origin, or as one native access cookie without Authorization/correlation. The OIDC route requires an access cookie plus its retained correlation. Password registration and login, and the OIDC sign-in callback, classify an offered predecessor before new-account creation or provider exchange and retire a proved predecessor before exposing a successful replacement. The identity-link callback is excluded. Enabled OIDC composition requires one defined identical lifecycle, TokenStore and provider revocation function; production remains `NO_BOUND_ORGANIZATION`.

The mounted full five-file BE command `cd apps/wbs/be-01 && bun test src/controller/oidc-identity.controller.db.test.ts src/controller/auth-oidc-endpoints.test.ts src/controller/oidc.integration.test.ts src/http/elysia/auth-oidc.test.ts src/app.routes.test.ts --timeout=30000` passed **138/138, 1775 assertions** with approved local listener access. Its preceding sandbox run had **134 pass, 1 EPERM** at the health-route test's `Bun.serve` listener; the exact rerun separated host permission from behavior. The mounted race pair `-t 'closes the lifecycle before a paused'` passed **2/2, 12 assertions** (logout wins while provider is paused), and `-t 'closes the committed'` passed **2/2, 14 assertions** (refresh CAS wins then logout closes/revokes successor before local installation). Each pair covered both unchanged and rotated refresh secrets. The late refresh returned 401 with no successor access cookie or local record; durable closure remained. These are same-process deterministic mounted proofs; separate-process/restart coverage remains B2.5.

Watched B2.3 faults on the mounted production path: omitting the defined lifecycle guard let an OIDC and browser authority with both lifecycle fields undefined construct successfully; the construction negative failed **0/1** before the guard was restored. Removing the mixed Bearer-plus-cookie check made a native logout return **204 instead of 401**, failing its carrier negative **0/1**; restored **1/1, 21 assertions** across mixed carriers, correlation, foreign/missing Origin, same-key delegated purpose, expired native credential, retired header and duplicate cookie, with zero B1 rows. Skipping B1 revoke made native logout return 204 with no revocation row and made an absent revocation table return 204 instead of 500 (**0/2**); restored negatives passed. A missing OIDC association table returned 500 with no cookie and retained local material. An invalid callback identity and failed native login left their predecessors unrevoked. Previously observed test-first reds included native-only logout 404 before mounting, OIDC predecessor logout leaving its refreshed successor live, registration/callback returning success without retiring the native predecessor, and native JSON login token receiving 401 at logout before sole Bearer admission. Focused suites for these cases passed after correction. Adjacent `Proof:` comments name the corresponding faults. This does not yet certify frontend acknowledgment or B2.5 cross-process races.

The adjacent root command `bun test apps/wbs/be-01/src/runtime/organization-credential.test.ts libs/wbs/adapters/auth/src/oidc-store.test.ts libs/wbs/domain/contracts/src/http/auth-oidc-shapes.test.ts libs/wbs/domain/contracts/src/http/auth-password-shapes.test.ts --timeout=10000` passed **29/29, 107 assertions** after the newly modeled registration 401 was added to the shape inventory. The first run failed one shape expectation (the old 400,403 list), which was corrected to include 401. `bunx tsc --build --force apps/wbs/be-01/tsconfig.json libs/wbs/adapters/auth/tsconfig.json libs/wbs/domain/contracts/tsconfig.json` exited 0; changed-file ESLint exited 0; changed-file Prettier check and `git diff --check` exited 0. The cache-backed OpenSpec targeted command passed 1/1 and `validate --all --json` passed **145/145** (127 changes, 18 specs). These are candidate-level checks on an uncommitted isolated tree, not an exact-SHA canonical gate. B2.4 frontend acknowledgment and B2.5 separate-process/restart proofs remain open.

Astra's first exact-tree B2.3 review exposed two browser roundtrip faults. A valid native Bearer with only an organization/UI cookie returned 401 because the adapter treated every Cookie header as a competing access carrier; the new mounted signed-control test failed 0/1 before the admission was narrowed to access/correlation cookies and then passed. The same sole-Bearer predecessor on account-switch login with organization/UI cookies passes. A cookie jar retaining old OIDC access, correlation and organization cookies after OIDC→native password login still held the old correlation/selection cookies, and its next logout was refused; the jar test failed 0/1, then passed after the response cleared those cookies alongside issuing its new access cookie. Removing the login clear again failed that jar assertion 0/1. Native-only JSON replacement now clears retired browser access/correlation/selection cookies, and an OIDC callback replacement clears organization selection. The mounted delegated/expired JWT fixtures now sign with the same UTF-8 key as production and include a valid otherwise-equivalent native JWT control. Removing only the native purpose check made the delegated mounted negative return 204 instead of 401 (0/1); the control returned 204 with exact B1 revocation. A state-bound OIDC GET callback has no Origin header by design; unsafe password/logout requests and Bearer proof require exact Origin.

After the cookie-roundtrip and signed-fixture corrections, the same mounted five-file command passed **138/138, 1775 assertions** with approved local listener access. Forced BE/auth/contracts TypeScript build, changed-file ESLint, changed-file Prettier and `git diff --check` each exited 0. Cache-backed OpenSpec `validate --all --json` passed **145/145** (127 changes, 18 specs). No commit, push or exact-SHA gate has yet validated this B2.3 candidate; B2.4/B2.5 remain open.

## B2.4 browser sign-out acknowledgment — implementation candidate

The FE adapter uses the shape-derived logout route with the captured nonempty native token as Authorization Bearer, or same-origin cookies when the session token is empty. One app-scoped coordinator serves the account menu and onboarding gesture in an explicitly enabled `server` mode. It calls local exit and dispatches logout in the gesture turn, joins local `signed-out` with a validated server `204`, suppresses stale acknowledgments by attempt revision, and renders pending/failure outside the live-services branch. The production bootstrap explicitly selects `local` mode and sends zero logout HTTP while backend `main.ts` does not enable the durable browser-session authority; server-mode tests exercise the B2.3 route contract and do not claim production activation. Enabled `404` is a visible refusal, not a fallback to local success.

Observed TDD: the API adapter cases failed **2/14** before `logout` existed and passed **14/14** after wiring. The mounted App acknowledgment case first failed because no `/api/auth/logout` request was sent, then passed with a held server `204`. The focused three-file command `cd apps/wbs/fe-01 && bunx vitest run src/runtime/browser-sign-out.test.ts src/lib/api.test.ts src/app.test.tsx --no-file-parallelism --maxWorkers=1` passed **43/43** after updating an obsolete local-only logout expectation. The mounted App/onboarding command `bunx vitest run src/app.test.tsx src/components/onboarding/onboarding-screen.test.tsx --no-file-parallelism --maxWorkers=1` passed **33/33**; the App's onboarding gesture waits for server acknowledgment, and the real onboarding button forwards its callback. A native password-login-to-account-menu roundtrip asserts the captured JSON token is the sole Bearer. Additional mounted 401/403/500/malformed/network negatives passed **31/31** in `app.test.tsx` with visible failure and no signed-out screen. The auth-form predecessor 401 is rendered distinctly from invalid credentials.

Watched R5 faults: temporarily treating a `401` refusal as successful acknowledgment made `app.test.tsx -t 'keeps a refused server logout visible'` fail **0/1** because the sign-in page appeared instead of the alert. Temporarily replacing the coordinator's `acceptSession` invalidation with a no-op made `browser-sign-out.test.ts -t 'suppresses a stale acknowledgment'` fail **0/1** because the old request was not aborted. Disabling the fatal/overtaken local-outcome check failed **0/1** because `signed-out` appeared after fatal retirement. Removing the native Authorization header failed the API adapter test **0/1** because the server request had no Bearer. All mutations were restored; adjacent `Proof:` comments identify them. Timeout, cancellation, unmount, overtaken and fatal outcomes have focused coordinator cases. B2.5 and production activation remain open.

The first focused affected command `cd apps/wbs/fe-01 && bunx vitest run src/app.test.tsx src/runtime/browser-sign-out.test.ts src/lib/api.test.ts src/components/onboarding/onboarding-screen.test.tsx src/components/auth/auth-form.test.tsx --no-file-parallelism --maxWorkers=1` passed **80/80** before the explicit rollout-mode correction. `bunx tsc --build --force apps/wbs/fe-01/tsconfig.json`, changed-file ESLint, changed-file Prettier check and `git diff --check` each exited 0 on that tree. Cached OpenSpec 1.12.0 validation passed the targeted change **1/1** and `validate --all --json` **145/145** (127 changes, 18 specs). This is still an uncommitted candidate, so the canonical exact-SHA gate and CI are not yet claimed.

Astra exact-tree review caught the production-compatibility mode, unexpected exit rejection and two missing mounted race proofs. The correction added a typed local/server bootstrap seam, fault state thrown into the App ErrorBoundary, an App-level held project-close failure after server `204`, an onboarding-only screen with no signed-in child, and a deferred Strict Mode `/me` response after logout. The held-fatal and no-child focused tests passed **2/2**. The Strict Mode test passed **1/1**; removing the startup request-currentness check made it fail **0/1** by remounting the old signed-in identity. Removing the explicit local-mode branch made the production-compatibility logout fail **0/1** instead of returning to sign-in. Those mutations were restored and have adjacent `Proof:` comments. The corrected six-file focused command including `test-tiers.test.ts` passed **90/90**; the new pure coordinator suite is inventoried in the node tier. A broader unscoped FE run started before these corrections was interrupted with exit **130** after timezone-sensitive Mermaid/short-date, port-shift, stale tier-inventory and outdated coordinator expectation failures; it is not cited as acceptance. Final corrected full-tier checks remain pending.

The final local-mode review added a mounted overtaken race: with a real project close held, a newer owner opened before the old exit settled; the local branch kept the owner live and emitted no global alert. Reinstating the old global-overtaken publication failed **0/1** by emptying the newer owner and rendering an alert. Its local continuation now also captures attempt revision and mount lifetime. The final focused six-file command passed **91/91**. With approved local child-process/listener access, the canonical FE node tier `cd apps/wbs/fe-01 && TZ=UTC bunx vitest run --config vitest.node.config.ts --testTimeout=30000 --hookTimeout=30000` passed **836/836** across 68 files; the zoned tier `TZ=Pacific/Auckland bunx vitest run --config vitest.zoned.config.ts --no-file-parallelism --maxWorkers=1 --testTimeout=30000 --hookTimeout=30000` passed **3/3** across two files. An initial sandboxed node-tier attempt failed five existing child-process/listener cases with `spawnSync bun/sh EPERM`; the approved rerun separated permission from behavior. The full jsdom tier `TZ=UTC bunx vitest run --no-file-parallelism --maxWorkers=1 --testTimeout=30000 --hookTimeout=30000` passed **3510/3510** across 171 files in 661 seconds with approved local access. It began before the final nonsemantic ref-capture lint correction; the focused 91/91 run covered the final source. Final forced FE TypeScript build, changed-file zero-warning ESLint, Prettier check, `git diff --check` and cached OpenSpec all-validation **145/145** exited 0. Exact-SHA canonical gate and CI remain unverified.

## B2.5 mounted separate-process and restart proofs — implementation candidate

The test-only worker at `apps/wbs/be-01/src/testing/browser-lifecycle-mounted.worker.ts` mounts the real `buildApp` browser lifecycle, organization selection/access and B1 stores over one migrated SQLite file. Each Bun child opens its own connection and has a fresh process-local `TokenStore`; parent lifecycle connections are explicitly closed. Newline-framed stdin/stdout JSON buffers split and coalesced frames, matches replies by ID, races readiness/replies against child exit and stderr, and sends SIGTERM then SIGKILL if needed before bounded reap/drain and database removal. Deterministic provider and post-CAS barriers establish commit order without sleeps. The protocol test proved injected exit 27 with stderr is reported promptly, held readiness stays pending after a separate child command was acknowledged, and split/coalesced success and error frames are distinguished. Disabling the exit race made the test fail **0/1** after its 10 s deadline; removing the held-ready condition made it fail **0/1** with `ready` true after the child-progress acknowledgment. Both mutations were restored.

Controlled cleanup fault: one worker's output drain rejected while a sibling deliberately held its barrier and ignored SIGTERM. The pre-removal callback observed the sibling already reaped and the SQLite file still present; the bounded cleanup escalated SIGKILL and observed exit 137. Mutating cleanup back to fail-fast `Promise.all` plus unconditional removal failed the focused test **0/1** (`siblingClosed` expected true, received false); restoring all-settled joins made it pass. The worker-close error was still reported after all children were reaped. The fixture leaves no child process behind.

The corrected adjacent mounted command `cd apps/wbs/be-01 && bun test src/controller/browser-lifecycle.mounted-process.db.test.ts src/controller/oidc-identity.controller.db.test.ts --timeout=30000` passed **78/78, 460 assertions** with approved local child-stdin access, including **11/11** new process tests. The first sandbox run of the new file failed with `EPERM` on child stdin flush; rerunning with local access exposed a test-fixture expiry mismatch, corrected to the signed JWT's exact verified `exp * 1000`. A selected old OIDC access/organization-cookie pair was 200 in warmed B before B's 204 logout, then 403 `no_active_organization` in A, warmed B and fresh C; membership list and reselection became 401 with no cookie. A distinct same-user credential and another user's pair stayed 200. For the actual restart proof, A held a seeded local secret and successfully refreshed 204 to a second verified access token. A was explicitly killed/reaped before B started with an empty TokenStore: B returned refresh 401/providerCalls 0, then accepted exact historical predecessor logout 204. B was reaped before fresh C accepted idempotent retry 204/providerCalls 0. Full retained association rows and B1 revocation rows, including timestamps, were identical before and after C's retry. Current and expired historical predecessor bytes were covered. Wrong digest, foreign correlation and delegation proof returned 401 without closing the active lifecycle.

For unchanged and rotated provider refresh secrets, A paused at provider IO while B's logout committed, then A returned **401**, issued no successor credential and left one association. In the reverse order A's CAS committed before its local install pause, B closed via the historical predecessor, and A returned **204** in the observed run. The successor's complete access/selection-cookie pair returned **403** in A, B and fresh C; A's next refresh returned 401 before a second provider call. These assertions do not claim B can clear A's process memory. Both race orderings and both secret variants passed **4/4, 36 assertions** in the filtered command `-t 'two-process OIDC refresh race'`.

Watched R5 faults on the mounted path were restored after each red: removing the selection-side shared revocation lookup made the old complete pair return **200 instead of 403** (**0/1**); bypassing lifecycle `replace` CAS made logout-first A return **204 instead of 401** (**0/1**); removing close's current-successor B1 insert made the CAS-first selected successor return **200 instead of 403** (**0/1**). Missing B1 table and unreadable existing B1 table were separate fresh-process faults. The unreadable case used a TEMP shadow view whose read fails while the main table stays intact; both fault cases returned 500 for membership, protected GET and logout with no logout cookie, no provider revoke and active lifecycle. A clean new worker could still read the intact table after the TEMP-view fault. Replacing the required revocation read with `false` made unreadable membership answer **200 instead of 500** (**0/1**); the restored pair passed **2/2, 15 assertions**.

An SQLite `BEFORE UPDATE OF state` trigger aborting lifecycle closure after the B1 insert made mounted logout return 500 with no Set-Cookie, no provider revoke, retained process-local material, active durable lifecycle and no partial B1 row from a fresh connection. Dropping the trigger made retry return 204. Removing close's transaction wrapper made the test fail **0/1** because its generation read found a persisted partial B1 row; restored focused test passed **1/1, eight assertions**. No production code, migrations or bootstrap activation changed in B2.5. Astra independently cleared the mounted-process proof and commit `bb41caa007946a9f73e44ba6106de7327b0476db` was pushed to draft PR #259. Canonical exact-SHA acceptance and 2.4/D2 remain open.

Additional candidate checks: `cd libs/wbs/adapters/store-sqlite && bun test src/browser-auth-lifecycle.db.test.ts src/browser-credential-revocations.db.test.ts src/migrate.db.test.ts src/migrate-down.db.test.ts --timeout=30000` passed **110/110, 500 assertions** with local child access. `bun test tools/tool-git-hooks/src/hooks/migration-lint.test.ts --timeout=30000` passed **17/17, 20 assertions**. Forced `bunx tsc --build --force apps/wbs/be-01/tsconfig.json libs/wbs/adapters/store-sqlite/tsconfig.json` exited 0; zero-warning ESLint on all four changed TypeScript files exited 0 after harness-only lint fixes; changed-file Prettier check and `git diff --check` exited 0. Cached OpenSpec 1.12.0 targeted validation passed **1/1** and `validate --all --json` passed **145/145** (127 changes, 18 specs). These checks preceded the B2.5 commit; the B2.6 exact-SHA gate remains open.

The first canonical `bin/h2puni-gate.sh bb41caa007946a9f73e44ba6106de7327b0476db` attempt exposed **25 failed / 1196 passed** store tests: older exact rollback inventories omitted the new additive lifecycle migration, and three table-preservation filters still expected its two tables after rolling past it. Its coverage task also failed the backend test-tier classifier because the new mounted suite opened SQLite but was named `.test.ts` rather than `.db.test.ts`. These are test-fixture/inventory failures; the gate is not accepted. On the isolated repair tree, adding the lifecycle name to all 25 exact expected locations and excluding its two rolled-back tables made the 19 affected migration files pass **329/329, 792 assertions**; the lifecycle/revocation/migrate/migrate-down regression files passed **110/110, 500 assertions**. Renaming the mounted suite to `.db.test.ts` made `cd apps/wbs/be-01 && bun test src/test-tiers.test.ts --timeout=30000` pass **2/2, three assertions**. Its renamed mounted-process file passed **11/11, 104 assertions** with approved local child-stdin access. The gate failures themselves are the watched-red evidence for these exact-inventory checks. `bun test tools/tool-git-hooks/src/hooks/migration-lint.test.ts --timeout=30000` passed **17/17, 20 assertions**; forced BE+store TypeScript build, zero-warning ESLint on changed TypeScript files, changed-file Prettier, and `git diff HEAD --check` exited 0. Cached OpenSpec 1.12.0 targeted validation passed **1/1** and all validation passed **145/145**. A fresh canonical gate on the repair SHA remains required.

PR #259 CI at `ea7025aceebf61807bc8a5d69d68066d96c5f4a6` then timed out the current-token mounted restart proof under `wbs-be-01:test`'s `--timeout=10000`. The test opens and reaps three real child processes, so both current and expired-historical parameterizations now declare a scoped 30 s Bun test budget per `docs/test-budgets.md`; the worker's per-operation 10 s failure bounds and all refusal, association, and idempotency assertions remain intact. The renamed file passed **11/11, 104 assertions** with `bun test src/controller/browser-lifecycle.mounted-process.db.test.ts --timeout=10000`. The full `bunx nx test wbs-be-01 --skip-nx-cache` target passed **1668/1669** with **one expected skip, zero failures, 42236 assertions**, in 4m43s; both restart parameterizations passed under the CI target flag. This is a test-only scheduling repair; fresh exact-head CI and canonical gate remain required.

PR #259 CI run `36905501779` at `511b29efff3f166f663920c950901f85072f8730` next reported **1667 pass, one skip, one fail**: the rotated refresh-wins race hit Bun's whole-case `--timeout=10000` at **10075.69 ms**. This was Bun's `this test timed out` outcome, not the harness's `worker deadline` error; CI output does not identify which phase consumed the extra time. Locally, `cd apps/wbs/be-01 && bun test src/controller/browser-lifecycle.mounted-process.db.test.ts --timeout=10000 -t 'two-process OIDC refresh race'` passed **4/4, 36 assertions** before the budget change: logout variants took 3.18/3.02 s and refresh variants 4.56/4.56 s. Both refresh-wins variants use a third mounted reader after CAS. Per `docs/test-budgets.md`, the minimum own budget is **20 s**: it exceeds three times the 4.56 s idle duration and doubles the timed-out 10 s target bound. Only those two cases received `20_000`; logout-wins remains 10 s and every worker operation retains its separate 10 s deadline.

With the scoped budget, the focused four-race command passed **4/4, 36 assertions**; the adjacent mounted lifecycle plus OIDC command under `--timeout=10000` passed **78/78, 460 assertions**; and `bunx nx test wbs-be-01 --skip-nx-cache` passed **1668 tests, one expected skip, zero failures, 42236 assertions**, across 137 files in 4m42s. Watched negative: withholding `release-refresh` in the rotated refresh-wins case failed **0/1** after 13.05 s with explicit `reply 4: worker deadline` at the harness's 10 s operation timer, before the 20 s outer budget. Its children were reaped, with none remaining in the process listing. Restoring the release made the exact case pass **1/1, 11 assertions** in 4.61 s. Fresh PR CI and the exact-SHA canonical gate remain required on the resulting commit.

## B2 integration onto main — batch 10, 2026-10-11

PR #259's branch merged `origin/main` at `a3b1526bd` (23 content conflicts: the mounted OIDC test and the SQLite rollback inventories). The mounted OIDC test keeps its lifecycle and `browserSession` wiring and gains main's required `projectRanks`; the test-only lifecycle worker gained the same option after `bunx nx run wbs-be-01:typecheck` failed with TS2741 on it. Both browser-auth table exclusions and the `project_rank` entry in `ALSO_ROLLED_BACK` are kept.

`20261001020000_add_browser_auth_lifecycle` sorted before main's `20261005110000_add_shared_people`, so a database already at `shared_people` would gain an older-stamped migration that `migrate-down --to=<newest captured>` cannot reverse. It never reached main or a deployed database and is restamped to `20261011120000_add_browser_auth_lifecycle`; rollback inventories now reverse it first, then `shared_people`, `browser_credential_revocations`, `project_rank`, `spaces`. Because each migration reverses in its own transaction, the shared-people column-refusal test first takes the empty lifecycle off and then asserts the refused step keeps its ledger.

Observed on `4f3a35a32` under `env -u CLAUDECODE -u CLAUDE_CODE_ENTRYPOINT`: `nx run wbs-store-sqlite:test` 1305 tests, 1 fail before the shared-people-mode correction, then that file 4/4; `nx run wbs-be-01:test` 1934 pass, 0 fail; `nx run-many -t test -p wbs-mcp-01,wbs-fe-01` passed (mcp-01 330/330, fe-01 Vitest 3542 and 848); typecheck for be-01, store-sqlite, fe-01, mcp-01, auth, contracts and core passed; `lint:fast` for the same seven passed; CI migration lint over `git ls-files '*.sql'` exited 0; OpenSpec 1.12.0 `validate --all --json` 158/158.

Omission negatives, each restored after: deleting the lifecycle entry from `project.db.test.ts`'s inventory failed that file 33 pass / 1 fail; deleting the `browser_auth_lifecycle` exclusion from the calendar-marker filter failed 2 pass / 1 fail; deleting `project_rank` from `ALSO_ROLLED_BACK` failed 17 pass / 1 fail; putting `shared_people` back ahead of the lifecycle in a `migrate-down` inventory failed 18 pass / 1 fail; removing the lifecycle migration folder made the mounted process and OIDC files fail 37 pass / 41 fail with `no such table: browser_auth_lifecycle`. Restored, those four store files passed 74/74 and the two mounted files 78/78, 460 assertions. The exact-SHA canonical gate (B2.6) has not run.

## Slice realtime-auth — gateway project authorization (6.1–6.3), batch 10, 2026-10-11

Commands: `env -u CLAUDECODE -u CLAUDE_CODE_ENTRYPOINT bun test` in `apps/wbs/gw-01`, `libs/wbs/domain/contracts`, `tools/tool-smoke`, and `bun test --timeout=10000 src/controller/gateway-browser.controller.db.test.ts` in `apps/wbs/be-01`; `bunx nx run-many -t lint:fast,typecheck` for the touched projects. Each fault below was injected into the production path, the named test watched fail, and the code restored.

[Verification evidence (faults, 26 rows)](https://github.com/Prosperous-Unification/puni-00/blob/6db46bae81162f9d9aaa9f30b3205d6357e25f80/openspec/changes/organization-ownership-and-access/verify.md?plain=1#L1544-L1571)

Organization cookie (review F1): with the harness's real selection binding, a selected member's own project is 204, a foreign project is 404 like an absent one, a removed member with their own still-valid cookie is 403 `not_a_member`, and another user's genuine cookie pasted beside one's own credential binds nothing (403 `no_active_organization`, not `not_a_member`: the cookie is bound to its owner's credential). Production honesty: be-01 still composes `NO_BOUND_ORGANIZATION`, so before activation every authenticated socket is granted every project (legacy, identical to HTTP reads) and after activation without the binding every subscribe would be refused.

Smoke (review F5): the backend hop now passes on be-01 refusing the unknown smoke principal; it no longer proves `/internal/resume` reads the log for a real principal, and a be-01 with a wrong session key passes it too.

Not done in this slice: forwarded-command authorization, membership-change notification fan-out (the lease alone meets the bound) and the batch access route (F4).

## Production composition — `BROWSER_SESSION_AUTHORITY`, batch 10, 2026-10-11

Branch `batch-10/010-5-2-production-wiring`, based on `origin/batch-10/integration-5` (58fbd325, which contains realtime-auth).

Commands (all under `env -u CLAUDECODE -u CLAUDE_CODE_ENTRYPOINT`):

- `bun test --timeout=10000` in `apps/wbs/be-01`: 2033 pass, 0 fail, 1 skip.
- `bun test --timeout=20000` in `apps/wbs/gw-01` (152/0) and `apps/wbs/mcp-01` (331/0).
- `bun test --timeout=20000` in `libs/wbs/adapters/store-sqlite`: 1305 pass and 1 fail. The failure was the performance suite's "repository HEAD or status changed during performance run" guard, because files were being edited during the run. That file is rerun on a clean tree (see the lane record).
- `bunx nx run-many -t test` for tool-bootstrap, tool-deploy, tool-secrets, tool-dev-setup, wbs-auth and tool-remote-scripts (372/0): green.
- fe-01 `vitest --config vitest.node.config.ts playwright-config`: 17/17.
- `typecheck` for wbs-auth, be-01, gw-01, fe-01, mcp-01, tool-remote-scripts, tool-deploy, tool-bootstrap, tool-secrets and tool-dev-setup: green. `lint:fast` for be-01, wbs-auth, fe-01, tool-remote-scripts and tool-deploy: green, after deleting a stale `.nx/eslintcache-wbs-be-01` that kept a pre-change `unbound-method` result for `boot.ts`.
- CI migration lint over `git ls-files '*.sql'`: exit 0. This slice adds no migration.
- OpenSpec 1.12.0 `validate --all --json`: 170/170.

[Verification evidence (faults, 10 rows)](https://github.com/Prosperous-Unification/puni-00/blob/6db46bae81162f9d9aaa9f30b3205d6357e25f80/openspec/changes/organization-ownership-and-access/verify.md?plain=1#L1594-L1605)

Pre-activation equivalence: `boot-browser-session.db.test.ts` runs one fixed request matrix against a disabled boot and an enabled boot and compares the normalized status and body of each answer. The matrix covers project and directory reads with Bearer, with access plus forged or malformed organization cookies, and with a `jti`-less native session; membership listing and selection; and gateway browser access.

Not run: `bin/h2puni-gate.sh <sha>` (B2.6), k3d lab tests, the full fe-01 Vitest suites, Playwright e2e.

Still open in this change: 1.1; 2.4 (2.4C/D3 stale-tab preconditions, the 4.6 switcher, an `enabled` deployment); 2.5; 4.1, 4.4, 4.5 and 4.6; 5.2–5.5; 6.1–6.6; 7.1–7.4.

## 2026-10-13 C1 expected organization (8.1–8.4)

Source: design-only `2a45b9a4b95aef1a8134e3344d1a2377602181df`; isolated implementation clone `/tmp/puni-org-context-c1`. No deployed activation or configuration changed. C2 runtime ownership, immutable clients, switcher and cross-tab recovery remain open. Manager authorized the minimal frontend exhaustive-refusal compatibility required by the new typed 409; it uses existing page-loss/error/refused states and does not retry mutations.

The shared shape policies explicitly classify all 105 operations: 43 organization mutations, 34 organization reads and 28 controls. `organization-route-inventory.ts` independently names their method/path/classification. The mounted inventory sends structurally valid requests to every mutation and read. Endpoint binding parses the expectation once into a precise union on a copied request principal; the same `SqliteOrganizationAccess.resolve` that supplies resource access checks it after membership and credential rules. Control flows and verified signed delegation retain their contracts. Resource-specific 409s remain distinct in the shared response unions, including import and export.

`GET /api/organization/active` checks browser credential/activation through selection discovery and current bound membership/role/credential rules through resource authority. It returns only current ID/name/role, selects nothing, sends no cookie, and uses no-store/Vary on success, refusal and boundary failure. Invalid/revoked credentials retain discovery's existing 401; a valid credential with a missing/replaced binding is 403 `no_active_organization`. Delegation is 403 `insufficient_scope`. Missing trusted activation state throws and is a no-store 500.

### Observed R5 faults

Each fault was applied independently, its named acceptance watched fail, and the original production source restored before the green checks below. `/tmp/c1-fault-*.log` held the transient command output during this handoff; the stable observed details are recorded here and adjacent to the changed checks.

[Verification evidence (faults, 14 rows)](https://github.com/Prosperous-Unification/puni-00/blob/6db46bae81162f9d9aaa9f30b3205d6357e25f80/openspec/changes/organization-ownership-and-access/verify.md?plain=1#L1625-L1640)

SQLite snapshots in the C1 mounted matrix compare every application table before and after refusals, covering resources, ownership, journal, audit, recency, credential administration and events. The boot proof independently compares project, team, journal, audit, event log and sequencer rows against real `bootBe01` composition, with a successful matching-context creation as control. OIDC tests use real signed upstream JWTs and a local JWKS verifier; these are disposable fixtures, not live Auth0 acceptance. Cookie and native/OIDC Bearer are covered. Matching expectation does not bypass SSO, session policy, viewer permission or removed membership. Signed delegation writes succeed without the browser expectation and cannot use discovery. Existing store tests distinguish missing and unreadable activation/revocation state.

### Commands and restored results

Nx commands used `NX_DAEMON=false NX_ISOLATE_PLUGINS=false`. The sandbox initially denied JWKS/HTTP fixture sockets; those suites passed when rerun with local socket permission. Initial Nx run-many commands stalled under the sandbox and were interrupted; the completed affected checks used local process/socket coordination. These initial attempts are not counted as passing checks.

- `bun test apps/wbs/be-01/src/controller/organization-context.controller.db.test.ts apps/wbs/be-01/src/organization-context.boot.db.test.ts apps/wbs/be-01/src/boot-browser-session.db.test.ts apps/wbs/mcp-01/src/generated-document.test.ts`: 23 passed, 0 failed. Includes the unchanged enabled/disabled preactivation matrix, zero/one/multiple membership discovery, current role, revocation, credential replacement and corrupt trusted state.
- `bun test apps/wbs/be-01/src/controller/organization-credential-rules.controller.db.test.ts apps/wbs/be-01/src/controller/delegation.controller.db.test.ts apps/wbs/be-01/src/app.routes.test.ts apps/wbs/be-01/src/controller/organization-selection.controller.db.test.ts`: 49 passed, 0 failed.
- `bun test apps/wbs/be-01/src/controller/{project,directory,directory-command,import-export,command,step-marker,saved-plan,space,membership,domain,schedule}-organization.controller.db.test.ts`: 289 passed, 0 failed. The initial run found two fixture regressions for intentionally missing credentials; the helper was corrected and the full suite rerun successfully.
- `bunx nx run wbs-contracts:test`: 470 passed, 0 failed, including shapes, client and generated OpenAPI tests.
- `bun test libs/wbs/application/core/src/http/endpoint.test.ts libs/wbs/adapters/store-sqlite/src/organization-activation.db.test.ts libs/wbs/adapters/store-sqlite/src/organization-credential-rules.db.test.ts libs/wbs/adapters/store-sqlite/src/browser-credential-revocations.db.test.ts apps/wbs/mcp-01/src/openapi-tools.test.ts apps/wbs/mcp-01/src/generated-document.test.ts`: 81 passed, 0 failed.
- Affected backend/contracts/core/store/MCP typechecks: `bunx nx run-many -t typecheck --projects=wbs-be-01,wbs-contracts,wbs-core,wbs-store-sqlite,wbs-mcp-01 --parallel=1 --outputStyle=stream`: passed all five projects and their two dependency tasks.
- `bunx nx run wbs-fe-01:typecheck`: passed including module checks after explicit refusal compatibility updates.
- `bunx nx run-many -t lint --projects=wbs-be-01,wbs-contracts,wbs-core,wbs-store-sqlite,wbs-mcp-01,wbs-fe-01 --parallel=2 --outputStyle=stream`: passed all six projects. Final frontend edits receive a further focused lint below.
- `bunx @fission-ai/openspec@1.12.0 validate --all --json`: 186 valid, 0 invalid. CLI is pinned because no unqualified `openspec` executable is on this checkout's PATH.

Pending exact-SHA review/gate: canonical `bin/h2puni-gate.sh <committed-sha>` is reserved for manager coordination after Astra review. No raw full Nx gate was run. Full frontend/browser acceptance, real-stack C2 organization browser cases, live Auth0/provider configuration, migration/deployment activation and rollback obligations were not run or closed by C1. Section 8.5–8.8 and all unrelated change tasks remain open.

Final compatibility checks (same checkout, restored production source):

- From `apps/wbs/fe-01`: `bunx vitest run src/modules/plan-writer/plan-writer.test.ts src/modules/saved-plans/saved-plans.feature.test.ts src/lib/wbs-api.test.ts src/lib/refusal.test.ts src/components/organization/credential-refusal-state.test.tsx src/components/spaces/space-page.test.tsx src/components/spaces/spaces-page.test.tsx src/components/wbs/saved-plans-panel.test.tsx src/lib/saved-plan-save.test.ts --no-file-parallelism --maxWorkers=1`: 169 passed, 0 failed across 9 files. Organization/space panels withdraw into existing loss states; saved-plan shelf/save use existing error states; the plan writer sends exactly once and returns `refused`.
- The final `wbs-fe-01:lint` run found only a `no-fallthrough` caused by placing a proof comment between empty case labels. Moved that comment above the switch; `bunx eslint apps/wbs/fe-01/src/modules/saved-plans/saved-plans.feature.ts` then exited 0. The earlier six-project lint was green; the normal commit hook checks every staged source after this correction.
- `git ls-files --modified --others --exclude-standard -z | xargs -0 bunx prettier --check`: all matched files use Prettier style. `git diff --check`: passed.
- Final post-evidence `bunx @fission-ai/openspec@1.12.0 validate --all --json`: 186 passed, 0 failed.

### C1 review correction: captured frontend R5 proofs

Astra's review of implementation `581b0ede90ca56677f70e222da0bb8e10ce1163c` found the four frontend fault logs were empty. The earlier in-process spawn-wrapper exit codes did not establish the named failures; this rerun supersedes those four frontend proof claims. No production or test behavior changed for this correction.

Each fault below was applied alone to its production source, then its named Vitest acceptance ran from `apps/wbs/fe-01` with shell redirection capturing both stdout and stderr. The original file was restored before applying the next fault. `git diff --exit-code --` over all four production files exited 0 after restoration.

Command pattern, with the concrete suite, exact test name and log in the table:

```sh
bunx vitest run <suite> -t '<test name>' --no-file-parallelism --maxWorkers=1 > <log> 2>&1
```

[Verification evidence (faults, 4 rows)](https://github.com/Prosperous-Unification/puni-00/blob/6db46bae81162f9d9aaa9f30b3205d6357e25f80/openspec/changes/organization-ownership-and-access/verify.md?plain=1#L1679-L1684)

The nonempty logs remain at those paths for reviewer inspection. SHA-256 captures their exact contents:

```text
ddfdbc347ce4cec21a3dbe1d1ca630fbbcab1e0027589fa9347d6a7dd596677f  /tmp/c1-fault-fe-mapper.log
6a45a1230b87ed24a6e74c331df8ffb46b2d2810cbfe2b36d716179b07ff2a69  /tmp/c1-fault-shelf-mapper.log
c414a16c342461d808d109e90735954c39d71969f7ad054f503168e57986d411  /tmp/c1-fault-organization-page.log
05771fdff445bcb572060fd94f3804070ad6e37ea25ab73b2f4e4f681a8174fa  /tmp/c1-fault-space-page.log
```

Restored command, from `apps/wbs/fe-01`:

```sh
bunx vitest run src/modules/plan-writer/plan-writer.test.ts src/modules/saved-plans/saved-plans.feature.test.ts src/components/organization/credential-refusal-state.test.tsx src/components/spaces/spaces-page.test.tsx --no-file-parallelism --maxWorkers=1 > /tmp/c1-fe-proof-restored.log 2>&1
```

Observed: exit 0, 4 files passed, 52 tests passed, 0 failed. Canonical gate, C2 and deployment obligations remain as recorded above.

### C1 CI fixture correction — 2026-10-13

PR #396's full CI backend run exposed two older selected-cookie setup writes that omitted the now-required expected organization. The gateway fixture now supplies an explicit organization ID with each project creation; the SCIM removal fixture supplies `org-a` and asserts its setup creation succeeds before decoding the project. Production enforcement is unchanged.

A complete local backend run also exposed the tier inventory omitting `OrganizationHarness.openComposedWith`. The opener inventory now recognizes this real SQLite composition. Its adjacent Proof names the observed failure; no suite is excluded from the audit.

- Baseline: `bun test apps/wbs/be-01/src/controller/gateway-browser-selection.controller.db.test.ts apps/wbs/be-01/src/controller/scim-deprovisioning.controller.db.test.ts --timeout=10000`: **6 pass, 9 fail**, with setup `organization_context_changed` refusals (`/tmp/c1-repair-red.log`).
- Restored targeted run plus `apps/wbs/be-01/src/test-tiers.test.ts`: **17 pass, 0 fail**, 67 expectations (`/tmp/c1-repair-green.log`). The full backend run independently observed the missing-opener audit failure before the inventory correction (`/tmp/c1-repair-backend.log`).
- `NX_DAEMON=false NX_ISOLATE_PLUGINS=false bunx nx run wbs-be-01:lint`: **pass**, 56.9 s (`/tmp/c1-repair-nx-lint.log`).
- `NX_DAEMON=false NX_ISOLATE_PLUGINS=false bunx nx run wbs-be-01:typecheck`: **pass**, including isolated modules, 18.2 s (`/tmp/c1-repair-types.log`).
- `bunx @fission-ai/openspec@1.12.0 validate organization-ownership-and-access --json`: **valid**, no issues (`/tmp/c1-repair-openspec.log`).
- Prettier applied to the three changed TypeScript files; normal commit hooks remain required.
- The full local backend run remains **pending at this commit**; its earlier tier audit failure is resolved by the targeted restored run. The manager requested the scoped repair be pushed now so GitHub CI can run the new exact head. No full-suite or canonical host-gate success is claimed here.

### C1 CI merge-base SSO correction — 2026-10-13

PR #396's CI run 38446983935 merged C1 `4eaf398c7d4e8cda4b26d589495543c725247b29` with a newer main and found three frontend typecheck reports at `sso-connections-panel.tsx:442`: the new `organization_context_changed` refusal reached `unreachable`. That panel was added to main after C1 branched. The repair checkout merged current main `db78a3244fa74fdc34e0e89317bbb261457d712d` onto the exact C1 commit before changing the panel, preserving C1 ancestry and testing the same combined shape as CI.

Production-path red: add a 409 `organization_context_changed` to both the SSO connection read and create cases, then run `bunx vitest run src/components/organization/sso-connections-panel.test.tsx -t 'authority loss' --no-file-parallelism --maxWorkers=1` from `apps/wbs/fe-01`. It failed 2/8 selected cases: the page loss callback had zero calls in each, and both paths raised `Unexpected response variant: object` through `setupRefusal`. The restored `setupRefusal` maps the code through existing `lostAccess`, with its adjacent `Proof:` comment. The full panel file then passed 27/27.

`NX_DAEMON=false NX_ISOLATE_PLUGINS=false bunx nx run wbs-fe-01:typecheck --outputStyle=static` passed both the module and application typechecks against the merged tree. Direct ESLint and Prettier checks of the two changed SSO panel files passed. `bunx @fission-ai/openspec@1.12.0 validate organization-ownership-and-access --json` reported one valid change, zero issues. Normal commit hooks, the new exact-SHA gate, CI and live provider acceptance are pending at this record.

### Cross-process logout CI budget correction — 2026-10-14

Hosted PR #405 run `38501869639` failed the existing mounted logout proof at
10,137.30 ms while waiting for a worker's ready frame. Three cold application
processes shared the target's 10 s total budget; neighboring three-process
restart cases already had scoped 30 s budgets and took about 9.5 s in that run.
The logout case now declares 30 s under `docs/test-budgets.md`. This is a test-only
scheduling correction to an existing behavior proof, so it needs no new delta spec.

All commands below ran in an isolated checkout based on main `8f324607`, with
`--timeout=10000` so the target's default remained in effect. Child-pipe execution
required approved local access after the sandbox rejected Bun `stdin.flush` with
`EPERM`. Temporary faults were restored before the final suite:

- Baseline selected test: **1 pass, 0 fail, 11 assertions**, 5,371.55 ms
  (`/tmp/puni-ci405-baseline.log`).
- Add `await Bun.sleep(3_500)` before each real worker's ready frame, original
  budget: **0 pass, 1 fail**, test timeout at 10,039.96 ms with
  `ready: worker exited 143`, reproducing the hosted signature
  (`/tmp/puni-ci405-delay-red.log`).
- Same injected readiness delay with the scoped 30 s budget: **1 pass, 0 fail,
  11 assertions**, 15,785.91 ms (`/tmp/puni-ci405-delay-green.log`).
- Increase only the injected readiness delay to 11 s: **0 pass, 1 fail** at
  10,152.62 ms with `ready: worker deadline`, proving the worker's operation
  deadline still fails before the broader total budget
  (`/tmp/puni-ci405-deadline-negative.log`).
- Restore the worker, then run
  `bun test apps/wbs/be-01/src/controller/browser-lifecycle.mounted-process.db.test.ts --timeout=10000`:
  **11 pass, 0 fail, 104 assertions**, 52.67 s
  (`/tmp/puni-ci405-mounted-green.log`).
- Direct zero-warning ESLint on the changed test passed; OpenSpec 1.12.0
  `validate organization-ownership-and-access --json` reported **1 valid, 0 issues**.

No application source changed. Full backend, frontend, build, typecheck, hosted CI,
and canonical exact-SHA gate were not rerun for this narrow test-budget commit;
they remain integration checks for its recipient.

### C2 organization runtime and real browser acceptance — 2026-10-13

The C2 checkout is stacked on repaired C1 `4eaf398c7d4e8cda4b26d589495543c725247b29`. The browser fixture starts real `bootBe01` with enabled browser-session authority and a disposable activated SQLite database. Native login, selection, protected reads and writes pass through the mounted backend. Two pages share its cookie jar. The case proves explicit initial choice, A→B replacement by the second tab, withdrawal of the first tab after the notice despite a delayed A discovery, stale A read/write 409, and an in-flight B directory mutation returning one 409 after an external selection to A that emits no notice. A later focus detects removed membership and withdraws the directory panel. The external selection is deliberately made after the directory request is captured so required focus reconciliation cannot remove its button before the click.

The first browser run failed because the test selected A externally before clicking a B form; a focus reconciliation withdrew the form, and Playwright timed out waiting for `Add team`. Holding the already-issued request at the Playwright route makes this ordering deterministic. The restored browser test passed 1/1 twice, most recently after the final test edit. The fixture does not use live Auth0, deployment, or a production tenant.

[Verification evidence (faults, 15 rows)](https://github.com/Prosperous-Unification/puni-00/blob/6db46bae81162f9d9aaa9f30b3205d6357e25f80/openspec/changes/organization-ownership-and-access/verify.md?plain=1#L1768-L1784)

Every named `/tmp/c2-fault-*.log` above is nonempty and contains its named Vitest `FAIL` line. The production guards carry adjacent `Proof:` comments. The SSO test exposed a real missing branch in the WIP owner; selection now retains `sso_required` and `reauthentication_required` bodies for the existing credential refusal UI.

Restored checks in this checkout:

- `bunx playwright test --config=apps/wbs/fe-01/playwright.organization.config.ts --reporter=line`: 1 passed, 0 failed with local listener permission.
- Focused six-file organization owner/context/resources/gate/onboarding/session Vitest run: 43 passed, 0 failed. Eleven affected organization/people/space/API files: 168 passed, 0 failed. Both used `--no-file-parallelism --maxWorkers=1`.
- `NX_DAEMON=false NX_ISOLATE_PLUGINS=false bunx nx run wbs-fe-01:typecheck --outputStyle=static`: passed module and application checks after importing the used `OrganizationRefusal` type.
- Direct ESLint over every changed frontend TypeScript file: passed after correcting an async test callback without an await and gate-test import order.
- `bunx @fission-ai/openspec@1.12.0 validate organization-ownership-and-access --json`: valid, 0 issues.

The full `wbs-fe-01:test` target twice exited 130 during its unit dependency without Vitest diagnostics; it is unverified. The full `wbs-fe-01:lint` target exited nonzero after 1m49s without ESLint diagnostics; scoped direct ESLint passed. The exact-SHA canonical gate remains pending until the implementation is committed and coordinated with the manager. Backend/contracts/core/store C1 checks are recorded above and have not been rerun after this frontend-only C2 work. Live provider, production activation and rollback remain outside this browser fixture.

### C2 review correction: browser collection and selection reconciliation

Astra reviewed `209d9986ddff5ad1d39e30b0ee3adc5bd728fbc6` and found that ordinary Playwright collected the activated fixture under an incompatible server stack. Before correction, `bunx playwright test --config=apps/wbs/fe-01/playwright.config.ts --list organization-context.real.spec.ts` listed one ordinary Chromium case. The new config assertion failed with `expected false to be true` before the ordinary project's exclusion was added. After correction, the same ordinary list reports zero tests and exits 1 with `No tests found`; the dedicated config owns the case. A new uncached `wbs-fe-01:e2e-organization` Nx target runs it, and CI pixels shard 1 invokes that target after its ordinary layout gate. The production workflow oracle failed 5 pass / 1 fail when the dedicated CI step was removed (`Expected: bunx nx run wbs-fe-01:e2e-organization; Received: undefined`) and passed 6/6 after restoration.

Astra also found that a focus or peer notice during local selection could let a read of old A publish while the B POST was pending, or let a held B confirmation publish after a peer selected C. Deterministic tests hold the selection POST and the confirmation read separately. Before the fix, the two held-POST cases failed because focus changed `switching` to `loading`. Reconciliation now queues while selection owns the transition. A successful POST rechecks the intended organization after it finishes; a refused POST leaves recovery visible. A notice during held confirmation prevents publication of its stale response. Sign-out clears queued reconciliation and fences the late selection response.

[Verification evidence (faults, 3 rows)](https://github.com/Prosperous-Unification/puni-00/blob/6db46bae81162f9d9aaa9f30b3205d6357e25f80/openspec/changes/organization-ownership-and-access/verify.md?plain=1#L1804-L1808)

Restored checks: owner/context/gate Vitest 22/22; Playwright config Vitest 18/18 with local child-process/socket permission (its sandboxed run had one `spawnSync bun EPERM`); pixels-workflow Bun test 6/6; `bunx tsc --build --force apps/wbs/fe-01/tsconfig.json` exited 0; `NX_DAEMON=false NX_ISOLATE_PLUGINS=false bunx nx run wbs-fe-01:e2e-organization --outputStyle=static` passed 1/1 against the real activated fixture. Ordinary Playwright's zero-case list confirms the incompatible test is excluded; it is not a full ordinary browser run. Full frontend Nx test/lint and the canonical exact-SHA gate remain as stated above.

### C1 main merge and C2 rebase — 2026-10-13

C1 repair commit `c14edd8c9126f13f186337de50a746e2ada4b0ef` has first parent C1 `4eaf398c7d4e8cda4b26d589495543c725247b29` and second parent main `db78a3244fa74fdc34e0e89317bbb261457d712d`. C2 was rebased onto that merge; the conflict in this file preserved both the C1 SSO correction record and C2 acceptance record. The C2 production and test files merged without manual conflict edits.

After rebase, the four focused frontend owner/context/gate/SSO files passed **49/49**, the pixels workflow passed **6/6**, and `NX_DAEMON=false NX_ISOLATE_PLUGINS=false bunx nx run wbs-fe-01:typecheck --outputStyle=static` passed both its module and app tasks with 0 cache hits. Targeted OpenSpec validation reported one valid change and zero issues. The first dedicated browser attempt was stopped by sandbox `Bun.serve` EPERM; the identical `wbs-fe-01:e2e-organization` target with local listener permission passed **1/1** with 0 cache hits. The Playwright config test initially reported 17 pass / 1 sandbox `spawnSync bun EPERM`; with local child-process permission it passed **18/18**. `NX_DAEMON=false NX_ISOLATE_PLUGINS=false bunx nx run wbs-fe-01:lint --outputStyle=static` passed with 0 cache hits. The exact-SHA host gate and CI remain pending.

### C2 merged SSO panel resource scope — 2026-10-13

Astra's review of the main-composed C2 tree found that the newly merged SSO panel still used a module-global unscoped browser client. The panel now obtains its client from `useResourceClient` with a stable SSO shape table, so both list reads and create retain the runtime's captured organization; a validated organization refusal reaches the runtime withdrawal callback, and a reply received after withdrawal is cancelled before publication.

Mounted active-scope SSO tests were run first against the unscoped implementation: **3 failed**, 27 skipped (`/tmp/c2-sso-red.log`). The captured-header test observed five missing headers; the context-refusal test observed zero runtime withdrawal calls; the late-response test rendered `stale-b-saml`. After the client change, the complete panel file passed **30/30** (`/tmp/c2-sso-green.log`). The adjacent page run initially failed six main-added credential-refusal tests because that test file rendered the page without the C2 resource provider; its harness now uses `organization-render`, as the other organization page suites do. The three affected page/panel/refusal files then passed **65/65** (`/tmp/c2-sso-affected.log`). The production `useResourceClient` call carries the adjacent Proof comment. Direct ESLint of both changed files passed; `wbs-fe-01:typecheck` passed both targets with zero cache hits; the dedicated real backend browser case passed **1/1** with zero cache hits and local listener permission. Targeted OpenSpec validation passed one change, zero issues. Exact-SHA host gate and CI remain pending.

### C2 invitation reachability repair — 2026-10-14

This repair starts at PR #405 head `e130f062d01f32492afecb5783176dec1e247b78`. Existing memberships cause onboarding to return `selection_required`, which routes directly to `OrganizationGate`; its selection and active switcher lacked invitation acceptance. The shared gate now offers the existing acceptance form and remounts only membership choices after success. It neither selects the invited organization nor replaces the active runtime. The zero-membership onboarding path is unchanged. No new change or delta requirement is needed: this restores the precise existing “Organization selection owns the frontend resource lifetime” requirement that invitation acceptance refreshes available memberships without automatically selecting one.

Mounted regressions use `OnboardingScreen`, the real `OrganizationGate` and browser clients with HTTP-boundary fixtures. Starting with membership A, they accept B from both initial selection and the active switcher, observe both choices and assert that the acceptance is the only POST. The active-switcher case also retains A's resource view; initial selection still exposes no organization resources.

Production-path negatives:

- Before adding acceptance, both cases failed at the absent invitation-code field (`/tmp/org-invite-p2-red.log`).
- Removing the membership-list revision key after adding acceptance failed both cases because `Choose Beta` never appeared (`/tmp/org-invite-p2-fault-refresh.log`, exit 1). Restored production code carries adjacent `Proof:` comments for both faults.

Focused UTC Vitest for gate, onboarding screen, invitation acceptance, membership choices and organization owner/context model suites passed **44/44**. `NX_DAEMON=false NX_ISOLATE_PLUGINS=false bunx nx run wbs-fe-01:typecheck --outputStyle=static` passed both module and application tasks with zero cache hits. Targeted OpenSpec validation (`bunx @fission-ai/openspec@1.12.0 validate organization-ownership-and-access --json`) passed one change with zero issues. The final restored six-suite run again passed **44/44**; scoped ESLint, Prettier and `git diff --check` passed. Repository hooks were installed with `tool-git-hooks:install`; normal commit-hook results are recorded by the candidate handoff. Checks used the workspace's existing dependency installation through an isolated checkout symlink; locked installation, the exact-SHA host gate, full frontend/browser suites and CI remain for the integration owner.

## Wave11 hosted gate repair

[Hosted run 38895348379](https://github.com/Prosperous-Unification/puni-00/actions/runs/38895348379)
on aggregate `37dbc32c8144ea2f1f37e003f3bd407865a93995` failed two workspace checks:

- Service-kind equality named newly extracted `command-fields.ts` and `compensating-command.ts`
  as missing classifications. Their callers remain command normalization and journal compensation.
  Both are now classified as application support with explicit owner/rationale, matching their
  extraction. The exact-inventory assertion is unchanged; its adjacent comment records the red.
- Mounted cleanup exhausted Bun's default 10-second outer test allowance after two serial app
  worker startups. The preceding protocol case took 8.276 seconds on CI. Worker143 and the injected
  output rejection were the timeout teardown cascade. The cleanup case alone now has a finite
  30-second total, justified by the controlled delayed-start run; the separate readiness and
  stop/reap bounds remain intact. This allowance is not a sum of every worst-case worker phase. Worker deadlines, process cleanup, join checks and production code are
  unchanged. No blanket suite timeout was raised.

Focused controlled proofs, run serially with `NODE_OPTIONS=--max-old-space-size=768`:

[Verification evidence (faults, 7 rows)](https://github.com/Prosperous-Unification/puni-00/blob/6db46bae81162f9d9aaa9f30b3205d6357e25f80/openspec/changes/organization-ownership-and-access/verify.md?plain=1#L1855-L1863)

All injections were restored. The only executable test change retained is this one test's
30-second allowance; adjacent proof comments record the observed negatives. Restored focused
checks, scoped static/OpenSpec and normal hooks are pending below. Full local Nx, full Burokrat,
browser and host gates were intentionally not run under the laptop RAM constraint. The previous
queued gate and hosted failures do not transfer acceptance to the repair head; PM must schedule
new exact-head CI and the canonical h2puni gate before release. No push/merge/deployment or WBS
status change is claimed by this repair.

Final restored controls passed with child-pipe permission: protocol plus cleanup **2 pass, 0 fail,
12 assertions**, 9.78 seconds total. The preceding sandbox attempt passed cleanup but failed
protocol at `child.stdin.flush()` with `EPERM: operation not permitted, write`, then reported the
expected teardown exit143. Running the same two cases with approved pipe access passed; no
protocol source change was made. The classification rationale distinguishes privately imported
CommandInput from reexported normalization error/constants.

Local receipts retained for coordinator review:

- `/tmp/wbs-wave11-kinds-red.log` and `/tmp/wbs-wave11-kinds-green.log`
- `/tmp/wbs-wave11-cleanup-baseline.log`
- `/tmp/wbs-wave11-cleanup-delay-red.log` and `/tmp/wbs-wave11-cleanup-delay-green.log`
- `/tmp/wbs-wave11-cleanup-withheld-red.log`
- `/tmp/wbs-wave11-cleanup-failfast-red.log`
- `/tmp/wbs-wave11-mounted-restored.log` (sandbox refusal)
- `/tmp/wbs-wave11-mounted-restored-elevated.log` (restored two-case pass)

Scoped ESLint and changed-file Prettier passed. ESLint skipped Nx module boundaries without a
cached graph and reported the preexisting unused eslint-disable directive in service-kinds.test.ts;
no lint error was reported. Pinned OpenSpec1.12.0 validated this change with1passed/0failed and no
issues. Explicit staged normal pre-commit jobs passed: lint, format, plaintext-secrets and
private-nesting. Tool Wiki reported inactive/uncertified without an external activation root.
Separate typecheck and broader suites were not run for this policy/test-budget repair; exact-head
CI and canonical host gate remain required. Independent Astra high review of the exact source
diff found no outstanding P0–P3 findings. Normal commit hooks remain enabled, with no bypass.

## Source and merge reconciliation — 2026-10-19

Read-only source inspection used `origin/main` at
`3e8d0742154e90a606b23d305dd6e424bb9c7d06`. GitHub reports
[PR #565](https://github.com/Prosperous-Unification/puni-00/pull/565) merged
on 2026-10-17 as `53dfef620fa8f065dbddb9a2d9184c3469829475`.
`git merge-base --is-ancestor <commit> <main-sha>` exited 0 separately for that
merge and each source checkpoint below:

| Merged checkpoint                                                                                    | Current source evidence                                                                                                                                                                    |
| ---------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| DNS adapter `0f6f8f279`, classification repair `5bc9c2b55`, terminal recursive negatives `e9fbd7675` | `bootBe01` binds configured `AuthoritativeDnsResolver`; the resolver requires supported terminal discovery evidence. Open PR #562 still points at the older adapter head, already in main. |
| Retained-proof scheduling `05fb0b0ba`                                                                | `bootBe01` owns configured proof scheduling and its disposal; both entrypoints use the failure supervisor.                                                                                 |
| Verification SMTP successor `17f83ffde`                                                              | `bootBe01` binds `createEmailDelivery`; its dispatcher admits verification only and refuses invitation/join purposes.                                                                      |
| Ownership preflight `a0ed2adf9`                                                                      | The read-only `organization-ownership-preflight-cli.ts` and snapshot report are present.                                                                                                   |

Earlier “unpublished”, “binding absent” and “scheduler unwired” annotations
describe their recorded checkpoints, not current main. Preserve their historical
commands, failures and proof limits. Source presence and merge ancestry do not
prove live configuration or activation; this reconciliation did not rerun CI,
canonical h2 gating, application tests, builds or live operations.

WBS010.5.4 (`cb49f5ad-c547-4e44-af06-d8ba795b9348`) remains in progress.
DNS resolver/egress authority, disposable-domain acceptance, live scheduler
observation, SMTP relay/sender/CA authority and inbox evidence remain operator
obligations. Invitation delivery requires a separate reviewed release under the
[eligibility prerequisite](/openspec/changes/organization-email-delivery/invitation-eligibility.md).
Organization/browser activation, complete inventory, gateway/MCP cutover and
attended acceptance remain open. No acceptance checkbox is changed.

Documentation checks: the ancestry checks also passed against the PR #565 merge
itself. Pinned OpenSpec 1.12.0 `validate <change> --strict --json` passed all six
affected changes with no issues; changed-file Prettier and `git diff --check`
passed. Existing installed dependencies supplied formatting/hooks; no frozen
install or application verification was performed for this documentation slice.

## Activation CLI — 2026-10-20

Task 7.1A, branch `feat/organization-activation-cli` from `origin/main` `a82d6fa9b`.
`apps/wbs/be-01/src/organization-activation-cli.ts` is a thin shell over
`activateLegacyOrganization` (`libs/wbs/adapters/store-sqlite/src/organization-legacy-activation.ts`),
which reuses `readOrganizationActivation`, `OrganizationOwnershipRepository.backfillLegacyOwnership`
(nested as a savepoint), `backfillExternalIdentities` and the preflight's three reconciliation
queries inside one `BEGIN IMMEDIATE`. The preflight's own `preflightOrganizationOwnership` opens a
`BEGIN DEFERRED` and cannot nest, so its three repository queries are called directly. Without
`--apply` the transaction is rehearsed and rolled back. No migration.

Reconciliation runs after the backfill because before it every event stream resolves to no mapped
project and every root is unmapped. Refusals are typed and exit 3 (activated), 4 (organization
exists), 5 (super-admin not exactly one user) or 6 (reconciliation); a broken marker, a half legacy
solution or identity pair and usage errors throw (exit 1).

Fixture: migrated disposable SQLite with three users (one with a legacy Auth0 pair), three
projects (one with a legacy solution pair), two people, two teams, a service, a tag, a type, an
external system, two saved plans, work items, a dependency, links, capacity and an event stream.

[Recorded command run (4)](https://github.com/Prosperous-Unification/puni-00/blob/646f8bdd175eeb6d70ae7931bf122c8c55404ec1/openspec/changes/organization-ownership-and-access/verify.md?plain=1#L1957-L1960)

[Verification evidence (checks, 1 rows)](https://github.com/Prosperous-Unification/puni-00/blob/6db46bae81162f9d9aaa9f30b3205d6357e25f80/openspec/changes/organization-ownership-and-access/verify.md?plain=1#L1957-L1959)

The rehearsal leaves every written table, the marker and the main database file byte for byte
unchanged. The apply maps each root kind's full row count, grants one `super_admin` and two
`member` rows, moves one solution pair and copies one identity. The booted test runs the CLI as a
separate process against the file `bootBe01` serves (`BROWSER_SESSION_AUTHORITY=enabled`), with no
restart. Afterwards the super-admin and a member each select their one membership and list both
legacy projects, a Bearer-only request and a stranger registered after activation get
`403 no_active_organization`, and under `disabled` the super-admin gets the same 403.

R5 faults, each watched failing and restored:

- Marker check removed: `refuses a second apply before touching the store` exited 4
  (`organization_exists`) instead of 3; `refuses an activated marker even when no organization
exists` reached the marker's no-revert trigger (exit 1).
- Reconciliation check removed: `refuses and rolls back over a root planted after the backfill`
  (bridge trigger dropped, tag inserted by a planted membership trigger) and `refuses an event
stream that resolves to no project` both exited 0 and committed the marker.
- Rehearsal committed: `rehearses without --apply` observed the identity, mappings and cleared
  legacy solution pair.
- Booted test run without `--apply`: the memberships read answered 403, not 200.

Not verified: the CLI has not run on dev or prod. Drain/fence of old processes, the MCP epoch,
trusted policy state and the release fence for `project_solution` remain 7.1B.

### Review round 1 (PR #582 at `419f8fe4`)

The queued gate on `419f8fe4` was cancelled before it started.

- S2-1: Deleting a project through the production drain (`beginOptimizationDrain` and
  `finishOptimizationDrain`) leaves its event stream behind. `organization-legacy-activation.db.test.ts`
  shows activation refusing it as an `event_stream` conflict. `--prune-retained-streams` (only
  with `--apply`) deletes, in the same transaction, the `event_sequencer`/`event_log` rows of
  `project:<id>` streams whose project row is gone, and lists them in `prunedStreams`.
  Faults:
  - With the `NOT EXISTS` project guard removed, both the store test and the CLI's
    `prunes a deleted project's retained stream only with --apply` also pruned the live
    project's stream.
  - With the without-`--apply` usage clause removed, both prune CLI tests exited 0.
- S3-1: The plan prints `members` as `{id, username, role}` by id, `externalIdentities` as
  `{userId, issuer, subject}`, and `solutionLinks` as `{projectId, slug, url}`. The dry-run test
  pins the plan's keys and lists. A mounted parity test shows that a `member` reads a
  restricted project it does not own and is refused its edit with the same 403 body before
  and after activation. Fault: granting `super_admin` instead of `member` made that edit answer
  200 and rename the project.
- S2-2, S2-3, S3-2: `docs/runbook-organization-activation.md` now has:
  - a Bearer and MCP loss statement naming tasks 2.5 and 6.4–6.6;
  - a step 0 that stops on `BROWSER_SESSION_AUTHORITY=disabled`, with what `enabled` changes
    before activation;
  - preflight and selection preview run on the backup before the dry run.
- S4: the `OrganizationRepository.addMember` JSDoc is corrected, and the `c` callback is renamed.

[Recorded command run (4)](https://github.com/Prosperous-Unification/puni-00/blob/646f8bdd175eeb6d70ae7931bf122c8c55404ec1/openspec/changes/organization-ownership-and-access/verify.md?plain=1#L2015-L2018)

### Gate on `fde00049` and the stderr fix

`h2puni gate: running on fde00049a830335f74097ea2f554b447ba60fe27` ended `GATE_EXIT=1`. The
only failed task was `wbs-be-01:test`, which had 7 failures. All of them were refusal cases
in `organization-activation-cli.db.test.ts`, each failing with
`JSON Parse error: Unrecognized token '\x1b'`. Under Nx, `FORCE_COLOR` is set, and Bun's
`console.error` wraps its output in `\x1b[0m\x1b[31m`. The local raw stderr of a refusal,
captured with `od -c`, began `033 [ 0 m 033 [ 3 1 m {` even with `FORCE_COLOR` empty. The CLI
now writes each refusal as one raw JSON line through `process.stderr.write`, and the plan
through `process.stdout.write`. The test runs the CLI with `FORCE_COLOR=1` and requires
stderr to be exactly one JSON object line. Fault: restoring `console.error` failed the same
7 tests locally, with 13 passing. Fixed run: the CLI and boot files gave 23 pass, 0 fail,
154 expect() calls.

## MCP delegation (2.5, 6.4, 6.6)

2026-10-21, branch `feat/mcp-organization-delegation`. be-01 issues single-use
`wbs-be-01/via-mcp-01` delegations to mcp-01 through three internal routes and, with a key
pair configured, boot composes the live verifier. mcp-01 binds each consent after activation
to one organization and calls be-01 only with delegations for that binding. Design:
`design.md`, "HTTP, gateway and MCP enforcement"; operator view:
`docs/auth-integration.md`, "MCP organization delegation".

### Observed R5 faults

Each fault was injected into production code, the named test was run and failed, and the
code was restored (`fault.py`-style exact replacement, then the same test passing again).

[Verification evidence (faults, 18 rows)](https://github.com/Prosperous-Unification/puni-00/blob/6db46bae81162f9d9aaa9f30b3205d6357e25f80/openspec/changes/organization-ownership-and-access/verify.md?plain=1#L2041-L2060)

One check was removed rather than kept: refusing a token that declares itself a delegation
before authenticating it as upstream. No fault in it could be observed, because a WBS
delegation verifies neither as an upstream nor as a session token and is refused as
`unauthenticated` anyway (`refuses a delegation presented as the upstream token`).

`boot.db.test.ts`'s configured-key case is renamed `... and keeps generic issuance inactive`:
it now asserts the live verifier and `mcpDelegation` are composed. The generic
`RunningBe.delegationIssuer` stays refusing, and the signed delegation it sends before
activation is still refused with 401. The table row above under Slice 25 that names the old
test describes the earlier composition.

### Commands and results

[Verification evidence (checks, 5 rows)](https://github.com/Prosperous-Unification/puni-00/blob/6db46bae81162f9d9aaa9f30b3205d6357e25f80/openspec/changes/organization-ownership-and-access/verify.md?plain=1#L2075-L2081)

The booted proof (`apps/wbs/mcp-01/src/organization-delegation.boot.test.ts`) runs mcp-01's
OAuth front, tool surface and authority client over real HTTP against
`apps/wbs/be-01/src/testing/mcp-delegation-backend.ts`, which is `bootBe01`'s composition
activated by `organization-activation-cli.ts`. In order:

1. Before activation an MCP session creates and lists a project exactly as before.
2. After activation the pre-activation session is refused with `no_active_organization`.
3. A new consent binds the one membership; the session lists the legacy project and runs a
   two-command batch.
4. Another organization's member creates a project; the first session reads it as 404, and an
   `organizationId` tool argument is refused as undeclared.
5. A raw upstream Bearer is refused through mcp-01 and directly at be-01.
6. An upstream token that expires under mcp-01 is refreshed once and the call succeeds with a
   new delegation.
7. A removed member's next request answers 401, and its refresh answers `invalid_grant`.

### Review fixes (Fable, 2026-10-21)

No S1 or S2. Fixed:

- S3-2: a be-01 401 counts as the user's token being refused only for `unauthenticated` or
  `unknown_identity`. A Basic-gate or proxy 401 is now a deployment defect and no longer ends
  sessions. Fault: the old deny-list made `reads each modeled delegation refusal and throws on
the rest` read a Basic challenge as `upstream_rejected`.
- S3-3: new negatives, each watched failing under its fault:
  - `refuses a cookie beside the upstream token and a malformed body` failed with the cookie
    refusal, the delegation body check or the authority body check removed.
  - `lists nothing and issues nothing before activation` now seeds a pre-activation membership.
    It failed with the authority marker check removed (admitted) and with the issue refusal
    removed (403 `no_active_organization`).
  - `answers delegation_inactive after activation without a key pair` failed with the list
    no-key check removed (memberships listed) and with the issue refusal removed (signing
    `TypeError`).
  - `refuses to forward for a bound family when no organization authority is installed`
    resolved `forwarded` with the throw replaced.
  - `ends a removed member's session` resolved with the missing-session `UpstreamRejected`
    replaced by forwarding.
- S3-4: `wbs-mcp-01` declares `implicitDependencies: ["wbs-be-01"]`, so a be-01-only change
  reruns the booted pair under `nx affected`.
- S3-1 and S4: the auth-integration and verify statements on enforced SSO now say the SSO pair
  is admitted. Proof wording, stale JSDoc in `oauth.ts` and `refresh-authority.ts`, and the
  superseded Slice 27 sentence are corrected. `issue` reads the clock once for the expiry check
  and the signer. The spec sentence now admits the implicit single membership.

Not taken:

- S4-4: narrowing each delegation to the tool's required scope. Some routes may check
  `editor` inside the handler; this needs a route audit first.
- The 3 s real sleep in the booted refresh-retry test.

### What 6.5 still needs

Answered by "MCP credential epoch (6.5)" below, including the activation CLI's check of the MCP
epoch (its review fixes).

- An epoch-advance operation: one MCP-store transaction that raises `mcp_credential_epoch`
  and revokes every epoch-0 family and session, with a durable acknowledgment the activation
  CLI waits for before committing the WBS marker. Today the CLI does not check it.
- Proof that every organization-unaware mcp-01 process has drained and is fenced from restart
  before that advance (deploy executor evidence, 7.1B).
- mcp-01 that runs at the new epoch: `SUPPORTED_CREDENTIAL_EPOCH` and `readFamilyAuthority`
  still accept only epoch 0, so this release cannot start after an advance. This change binds
  families at epoch 0, which the store CHECK allows.
- A durable epoch read before code exchange, tool calls and refresh in every process, and an
  epoch stamp on in-memory consents, codes and selections so that old ones are refused at
  exchange.
- The pre-activation down-migration preflight that refuses while new-format credentials live.

Until then, sessions consented before activation are refused by be-01 rather than revoked.

### Not done here

- Deployment wiring: no dev or prod environment, k8s overlay or `.env` sets mcp-01's
  `INTERNAL_AUTH_SECRET` or be-01's delegation key pair yet. Without them mcp-01 keeps
  forwarding and be-01 answers `delegation_inactive` after activation.
- Gateway signed-bearer issuance (rest of 2.5). An organization enforcing SSO admits only a
  delegation whose upstream subject carries its connection; a session policy refuses every MCP
  delegation, because no trusted grant-lifecycle evidence exists.

## MCP credential epoch (6.5)

2026-10-21, branch `feat/mcp-credential-epoch`, stacked on PR #622 (`555ab9c8d`). Operator view:
`docs/runbook-organization-activation.md`, step 2b; `apps/wbs/mcp-01/README.md`, "Credential
epoch".

Model: the store holds one durable epoch, 0 (pre-activation) or 1 (activated). mcp-01 opens
either and refuses a newer one. A session read (`familyForSession`) and both refresh reads
(`prepareRefresh`, `consumeRefresh`) compare the family's epoch with the durable row in the
same query, so an older credential reads as absent or `invalid`. That is the existing refusal
that makes a client reauthorize: 401 on a tool call, `invalid_grant` at the token endpoint. A
code carries the epoch it was issued at and is refused at exchange once the store has moved
on. At epoch 1 an unbound consent answers `temporarily_unavailable`, because be-01 is not yet
activated, and mcp-01 refuses to start without organization authority.
`readFamilyAuthority` refuses an epoch above `SUPPORTED_CREDENTIAL_EPOCH` (now 1) and an
unbound family above 0. `matchesRefreshAuthority` is unchanged: it still requires the reader
to echo the family's own epoch.

`credential-epoch-cli.ts` (over `advanceCredentialEpoch`) opens the existing store with
`locking_mode = EXCLUSIVE` and `busy_timeout = 0`. It refuses unless the store is WAL, is
exactly this release's schema and holds epoch 0 or 1. Then, in one IMMEDIATE transaction, it
revokes every unrevoked epoch-0 family, deletes every epoch-0 session and sets epoch 1. The
dry run rolls the same transaction back. Writer guard: on a WAL store every open connection
holds a shared lock while it is open, idle or not, so the CLI's first lock fails with
`SQLITE_BUSY` (exit 3) while any process has the store open. This was observed between two
local processes and within one process. It was not observed across Docker containers.

### Observed R5 faults

Each fault was an exact text replacement in production code. The named test was run under
`env -u CLAUDECODE bun test <file> --test-name-pattern <name>`, then the file was restored. All
runs were on 2026-10-21; the run was repeated after formatting and gave the same results.

[Verification evidence (faults, 19 rows)](https://github.com/Prosperous-Unification/puni-00/blob/6db46bae81162f9d9aaa9f30b3205d6357e25f80/openspec/changes/organization-ownership-and-access/verify.md?plain=1#L2195-L2215)

One fault did not fail its test, as expected. With both the family revocation and the session
deletion removed, the Red case `refuses access and refresh after the epoch advance, and an old
code after a reopen` still passed. The per-use epoch comparison refuses those credentials on
its own. So the CLI's revocation is proven by the state tests above, not by the access
refusals. It stays because the spec requires that revocation, and a revoked row is refused even by
a reader that skips the epoch comparison.

`preflightCredentialBindingDown` is unchanged; `MCP store rollback > refuses at an advanced
epoch` passes. Epoch 1 has no `down`: the epoch triggers refuse a decrease, and the only way
back is the store backup taken before step 2b.

### Commands and results

[Verification evidence (checks, 5 rows)](https://github.com/Prosperous-Unification/puni-00/blob/6db46bae81162f9d9aaa9f30b3205d6357e25f80/openspec/changes/organization-ownership-and-access/verify.md?plain=1#L2230-L2236)

### Not done or not observed

- No dev or prod run. Dev's live counts of families and sessions to revoke are unknown until
  the dry run there.
- The guard across containers (`docker run` beside a stopped or running `wbs-dev-src`) is
  inferred from the shared host bind mount, not observed.
- The activation CLI did not read the MCP epoch in the first revision; the review fixes below
  add it.
- Pending consents and organization selections carry no epoch. A selection that started at
  epoch 0 and completes after the advance issues a bound code at epoch 1. Only a
  pre-activation consent crossing the advance is refused.
- mcp-01 still creates an absent store at epoch 0 (task 1.6's exception, `migrateMcpStore`).
  A store file deleted after the advance would come back at epoch 0 and issue unbound
  sessions, which an activated be-01 refuses with `no_active_organization`. Withdrawing the
  exception is not part of this change.
- The workspace gate (`bin/h2puni-gate.sh`) was not run; only `wbs-mcp-01` targets ran
  locally (laptop RAM cap).

### Review (Fable, PR #624) and fixes — 2026-10-22

Verdict: merge after fixes. Fixed on the same branch:

- **S2-1:** `organization-activation-cli.ts` now requires `--mcp-store` and reads it through
  `readMcpEpochReadiness` (`apps/wbs/be-01/src/mcp-credential-epoch.ts`). be-01 cannot import
  mcp-01, which depends on it. The reader is therefore a read-only query that mirrors mcp-01's
  epoch validation and epoch-migration name. It returns the typed refusal
  `mcp_epoch_not_advanced` (exit 7) for an absent store (`absent`), a store without the epoch
  migration (`unmigrated`) and epoch 0 (`epoch_0`). It throws (exit 1) when the store cannot
  be opened or the epoch is malformed.
  - `--apply` refuses before opening the WBS database. The dry run prints its plan and then
    the refusal.
  - "Fully migrated" means the store holds the epoch migration. The epoch CLI already refuses
    any store that is not at its own release's newest migration.
  - The callers now pass an epoch-1 fixture store (`testing/mcp-store-fixture.ts`): the boot
    tests, the swarm rehearsal and mcp-01's booted backend. Dev was activated on 2026-10-21,
    before this check existed.
- **S2-2:** the comment at the CLI revocation states the non-proof.
- **S3-1:** without organization authority, the callback now refuses with
  `temporarily_unavailable` at epoch 1 before issuing a code. Before, a process started at
  epoch 0 issued an unbound code and failed the exchange on the store CHECK (500).
- **S3-2:** the guard's wording now says "has read or written the store through a still-open
  connection". A connection that was opened but never used holds no lock.
  `McpSessionStore`'s constructor always runs statements, so a running mcp-01 is always seen.
- **S3-3:** the runbook says devsync may `docker restart` the container during step 2b, that
  this is safe (the CLI exits 3), and what to do. The epoch step is renumbered 2b and placed
  before the activation dry run, because that dry run now reports the refusal.

Recorded, not changed:

- **S3-4:** this branch is coupled to #622. The epoch CLI's current-schema check expects the
  three migrations including `20261021120000_mcp_client`, and the code uses #622's
  `McpOAuthServer` and `protocolError`. Rebase after #622 merges, and rerun the mcp-01
  targets.
- **S3-5:** some `Proof:` comments name only the test, not its file. The table above names
  the file for each.

New faults observed, each restored afterwards:

[Verification evidence (faults, 8 rows)](https://github.com/Prosperous-Unification/puni-00/blob/6db46bae81162f9d9aaa9f30b3205d6357e25f80/openspec/changes/organization-ownership-and-access/verify.md?plain=1#L2296-L2305)

Fresh results after the review fixes (2026-10-22):

[Verification evidence (checks, 6 rows)](https://github.com/Prosperous-Unification/puni-00/blob/6db46bae81162f9d9aaa9f30b3205d6357e25f80/openspec/changes/organization-ownership-and-access/verify.md?plain=1#L2309-L2316)

Still not run: dev, prod, `bin/h2puni-gate.sh`, and any workspace-wide target.

### Gate of record for PR #624 (h4claw) — 2026-10-22

- `bin/h2puni-gate.sh 42fb0311c41b0188ae7ef5837e254096b9f5ed39` on h4claw (`~/gate-42fb0311.log`; the head is the review-fixed branch with main d504c9eae merged in): first Nx pass 49 projects + 9 dependents in 45m 22s, twilight pass 2 projects in 50m 27s, `solver-image-smoke` 3m 35s, `GATE_EXIT=0` at 02:02:21 UTC.
- CI on 42fb0311c: one `gate twilight` run failed `[TEST-AXES-146] real malformed absent and unreadable committed index refuse` (a Burokrat test over throwaway git repositories); the same suite passed on h4claw in the gate above and on main d504c9eae, so the job was rerun as a flake.
- Not observed live: the epoch CLI on dev (runbook step 2b) runs after this merge; its revocation counts will be recorded then.

### Epoch advance on dev — 2026-10-22 02:56 UTC

Runbook step 2b run on h2puni after main 1d143e932 reached dev: `docker stop wbs-dev-src`; store copied to `mcp-session.pre-epoch-20261022.sqlite{,-wal,-shm}` (modes kept, 644 on dev); one-off `wbs-dev-src:1` container, dry run `{"outcome":"planned","from":0,"to":1,"revokedFamilies":6,"removedSessions":2}`, `--apply` → `advanced` with the same counts, rerun → `{"outcome":"already_activated","epoch":1}`; `docker start`; read-only check afterwards: epoch 1, 6 of 6 families revoked, 0 sessions, 0 registered clients; be-01 and mcp-01 answer 401 inside the container. Observed consequence: every dev MCP client (including the coordinator's own wbs-dev MCP) had to re-authenticate. Not observed: the cross-container lock guard (the container was stopped, so no writer existed).
