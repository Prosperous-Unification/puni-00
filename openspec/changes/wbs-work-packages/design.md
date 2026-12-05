## Context

Read on 2026-10-24 on `main` at `1de277850` (fresh worktree; counts are `git grep` on that
tree, the schema is the be-01 migrations applied in memory in order, all of them cleanly).
_Re-derived 2026-10-24 after the Fable review (WP-6) on `origin/main` at `0b1dddaa0`:_ 93
migrations, newest `20261023170000_add_work_item_budget`; the table rows below carry those
counts (schema from the 93 migrations applied in memory; routes and operationIds from the
document `emit-openapi-cli.ts` writes). Every count in this design is **indicative**:
`tool-rename-work-package report` re-derives it on the slice 1 branch, and that output, not
this table, is what slice 1 is reviewed against.

_Implementation reconciliation, 2026-11-09, `origin/main` d49fdad84:_ the table is the dated
planning snapshot, not the current version inventory. Current plan document/input versions
are still 11/9; scheduler contract is 18 and solver wire is 5. Wire v5 now carries real
connected-scope project fields. E10/E26 and tasks 1.3/1.6 below supersede the earlier
unchanged-hash/wire-v4 assumptions. Astra reviewed the current serializers, frozen wire
shapes and persisted connected formats; its conclusions are incorporated here.

| Need                    | Exists today                                                                                                                                                                                                                                                                                                                                                                    | Missing                                                |
| ----------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------ |
| The old level           | `project` (23 columns: name, owner, restricted, estimate method, PERT weights, rounding, dep reach, start date, solution ref, optimization, engine, objective, timezone, budget factor, revision, audit) and 8 more `project*` tables; 19 tables carry `project_id`; 25 indexes and 9 triggers carry it in their name, 16 triggers name it in their body                        | the word for it                                        |
| The engagement level    | nothing; `organization` owns roots through `*_organization` side tables; `space` is a lens (ADR 0033)                                                                                                                                                                                                                                                                           | `project` in the new sense                             |
| Settings                | columns on `project`; `calendar_marker.project_id`; `step.code` unique per project; `work_item_type` global per organization; `project_priority_band`, `project_team_capacity`, `project_resource_capacity` per project                                                                                                                                                         | a catalogue, inheritance, provenance                   |
| Routes                  | 27 `/api/projects…` paths (among them `/api/projects/:id/budget-headroom`), 4 more `/api` paths with a `projects` segment (`/api/spaces/:id/projects…` ×3, `/api/organization/projects/:id/rank`), 2 `/internal/gateway/projects/:projectId/…` paths, plus `/api/organization/project-rank`; 40 operationIds containing `Project`; 91 MCP tools derived from them               | `/api/work-packages`, `/api/projects` in the new sense |
| Documents               | `PLAN_DOCUMENT_VERSION = 11` (budgets, #663, merged) with top-level `project` carrying `settings.budgetFactor`; import classifier reads 1–11; `CANONICAL_PLAN_INPUT_SCHEMA_VERSION = 9` (saved-plan input, `CanonicalProject`); `SCHEDULE_BODY_SCHEMA_VERSION = 1`; `SCHEDULER_CONTRACT_VERSION = 17`; `SOLVER_WIRE_VERSION = 4`, whose wire names only `personId`/`resourceId` | the bumps                                              |
| Realtime                | gw-01 subscription `project:<id>` (presence rosters hang off it); events `project_settings_changed`, `project_changed`; fe-01 `lib/project-stream.ts`                                                                                                                                                                                                                           | the renamed names                                      |
| Audit                   | `organization_audit.subject_kind` CHECK includes `project`; action `restricted_project_recovery`                                                                                                                                                                                                                                                                                | a CHECK rebuild                                        |
| Non-additive migrations | lint forbids `RENAME COLUMN`, `DROP TABLE`, `DROP COLUMN`; `WAIVERS` keyed by folder with a required gate script; precedent `20260831120000_rename_role_to_step` gated by `bin/assert-no-prod-release.sh`; `backup-db-cli.ts` writes a verified snapshot (path, sha256, bytes, migrations)                                                                                      | a window exception with a writer barrier (E36–E39)     |
| Deploy                  | dev: one container `wbs-dev-src`, migrates at boot, poller follows `main`; prod: blue/green image swap; the organization-activation runbook already stops the container, backs up and restarts                                                                                                                                                                                  | a stop-the-world procedure for a rename                |
| Twilight readers        | Navigator `plan-reference.ts` reads `document.project.id` (fixtures v7–v10) and names `POST /api/projects/:id/commands`; Dash also consumes WBS SDK/runtime records; Burokrat's Nx project ids stay unchanged                                                                                                                                                                   | a v12 reader                                           |
| puni-plan tooling       | no live script calls `/api/projects` (90 files mention it: RESUME, batch notes, evidence); the wbs-dev MCP client lists tools by name                                                                                                                                                                                                                                           | nothing to build; names to relearn                     |

## Goals / Non-Goals

**Goals:** the old level is called work package on every surface at once; a project is the
engagement and owns its work packages; one configuration layering model with provenance
across organization → space → project → work package; spaces are the organization's
structure (departments and teams): each project sits in one space or none, and a space holds
persons and teams and carries settings for its projects; dev data survives each slice;
everything that breaks is named here. _Revised 2026-10-25 by Dany (E23); was: spaces group
projects and hold persons and teams._

**Non-Goals:** per-project access (`wbs-permissions`); space-scope grants (declared, unfilled,
`wbs-permissions` P14); nested spaces (additive later, E24); budgets themselves
(`wbs-measure-budgets`, merged; this change only moves its budget factor to the project, E18
and E20); cross-work-package dependencies themselves; the step catalogue per work item type
(`wbs-step-catalogue`, E21); calendar date ranges (`wbs-calendar-ranges`, E19); any
compatibility layer, alias, redirect or dual-version writer. _Revised 2026-10-25 by Dany:
was also "a space-level override of anything", now allowed where E18 says._

## Decisions

### Owner decisions (Dany, 2026-10-23/24; not reopened here)

- **E1. Space stays purely organizational.** A grouping of projects with no authority.
  Organization configuration overridable per space is a later non-goal. _Amended
  2026-10-24 after the Fable review (WP-9):_ the belonging of persons and teams to spaces
  was planner content and moved to E31. _Revised 2026-10-25 by Dany:_ a space is the
  organization's structure (a department or a team) and a settings level: a project sits in
  one space or none, and a space's value resolves for the projects beneath it (E18, E23,
  E24); it still grants nothing (space-scope grants stay declared and unfilled,
  `wbs-permissions` P14). Was: a grouping with no authority, and organization configuration
  overridable per space a later non-goal.
- **E2. Project is the engagement.** A collection of work packages; it owns the shared
  settings (timezone, calendar markers, PERT weights, budget factor, step codes, work item
  types), cross-work-package dependencies (the `feat/cross-project-dependencies` work), budgets
  that bound several work packages, and project roll-ups.
- **E3. Work package is today's `Project`.** One WBS: work items, steps, restriction, claims,
  saved plans, exports, history, all tracking. Renamed everywhere; "project" at the old level
  disappears.
- **E4. Break everything at once, in two slices.** Slice 1 is the rename on every surface
  (SQLite, routes, MCP tool names, plan document with a version bump and no dual-version
  branch, saved plan schema, audit vocabulary, realtime events, fe-01 words, `CONTEXT.md`,
  the Twilight readers); slice 2 is the project entity above work packages. No users, so no
  compatibility layer and no legacy names; dev data still migrates (the dev SQLite is live and
  auto-deploys from `main`).
- **E5. Migration.** Slice 2 puts every work package of an organization into one ordinary
  project named "Migrated work packages", created only in organizations that hold work
  packages (E15, E30); a curated regrouping happens by hand on dev afterwards through
  `moveWorkPackage`, not in the migration. Before it, dev's ~330 QA leftovers are deleted
  (assumed; Dany may overturn) and the eight real ones are regrouped into "PUNI platform",
  "WBS product", "Twilight agentic workflows" and "[KWLA] Kill WL Admin". _Revised
  2026-10-25 by Dany (E30); was: one "Default project" per organization._
- **E6. Settings inheritance.** A work package may override timezone, calendar markers and
  PERT weights (unset means inherited; reads say which); step codes, work item types and
  budget factor are project-wide and not overridable.
- **E7. Permissions are a separate change** (`wbs-permissions`). Out of scope; the entity
  shape leaves room: every work package has exactly one project, every project exactly one
  organization, ids are stable, nothing here invents per-project access.
- **E8. No compatibility burden** until the first external tenant: prefer the breaking
  change and say what breaks.
- **E9. One configuration layering model across all four levels.** Every configurable value
  is defined at a level and inherited downward through organization → space → project → work
  package; a level may override a value only where that setting's definition allows it; every
  read of a resolved value states its provenance (level and id). The same chain later serves
  access grants (strongest-wins instead of nearest-wins), measure definitions and limits, and
  belonging. Space is in the chain from day one although nothing is overridable there yet;
  enabling a space override later is a per-setting flag, not a redesign. Settings are not
  ad-hoc columns per level. Per-setting table: timezone, calendar markers, PERT weights
  overridable at work package; step codes, work item types, budget factor fixed at project;
  nothing overridable at space. Slice 1's migration is unchanged by E9. _Amended 2026-10-24
  after the Fable review (WP-9):_ the catalogue and `resolveSetting` shape was planner
  content and moved to E32. _Revised 2026-10-25 by Dany:_ the space level is no longer inert;
  timezone, calendar markers and allowed work item types are overridable at space (E18).
  Was: nothing overridable at space, the space step inert.

### Assumed decisions (E10 onward; each the reading closest to E1–E9; Dany overturns by id)

- **E10. Allocated numbers.** Migration folders are
  `<merge-date>100000_rename_project_to_work_package` (slice 1),
  `<merge-date>100000_add_project` and `<merge-date>100100_widen_organization_audit_projects`
  (slice 2), `<merge-date>100000_add_setting_value` and
  `<merge-date>100100_space_holds_projects_people_teams` (slice 3a),
  `<merge-date>100000_lift_steps_to_project` (slice 3b). _Slice 3 split 2026-10-24 after the
  Fable review (WP-3):_ 3a is settings, markers and spaces; 3b is steps as project entities
  (E21), the riskiest re-key, in its own window.
  _Stamps revised 2026-10-24 after review:_ each slice's migration is stamped with the real
  date it merges, never a future date, and newer than every folder applied on dev (checked
  that day). Reason: `libs/wbs/adapters/store-sqlite/src/migrate.ts` applies pending folders in
  sorted order and does not refuse a pending folder that sorts before an applied one, so a
  future stamp applied on dev before later real-dated migrations splits dev's order from a
  fresh database's order and can make the `--capture` rollback refuse. Newest on `main` at
  `0b1dddaa0` is `20261023170000_add_work_item_budget` (93 folders; WP-6).
  Document allocations: published ordinary11/connected12 remain frozen; slice1 writes
  ordinary13/connected14. Reserve15/16 for the changed slice2 owner/project-parent shape
  and17/18 for slice3a settings, as ordinary/connected pairs; materialize each only with
  its actual shape change. Slice3b bumps nothing unless serialized meaning changes.
  _Plan document versions revised 2026-10-24 after review:_ the budgets change (#663,
  `wbs-measure-budgets`) holds version 11 (`PLAN_DOCUMENT_VERSION = 11`,
  `LEGACY_PLAN_DOCUMENT_VERSION = 10`) and has landed on `main` (`1bb1cb392`); this change
  keeps its v11 classifier branch and builds on it. _Current-code reconciliation2026-11-11:_ base canonical input9 and published stored input10 (the dependencyHistory wrapper) both already exist. Slice1 emits fresh stored/current input11, slice2 takes12 for owner retirement and the new project parent, and slice3a takes13 for resolved settings. The legacy1–9→legacy9→published10 chain stays frozen; an explicit10→11 conversion performs the rename without rewriting original bytes/hashes. Historical types and the legacy normalizer ceiling9 do not inherit renamed current types or defaults. Current11 assembly requires explicit captured dependencyHistory, including known-local evidence. The observed production saved-plan capture is version10; reusing10 for renamed fields was rejected. SOLVER_WIRE_VERSION remains5 through explicit internal boundary mapping (E26).
  `SCHEDULER_CONTRACT_VERSION` advances 18 → 19 because current elsewhere and connected-stage
  canonical host inputs carry project keys that the rename changes. Numerical scheduling
  behavior and quantum stay unchanged; canonical hashes and cache identities change. Landing order: budgets #663 before slice
  1 (done, merged), `feat/cross-project-dependencies` renumbering after.
  Rejected: one document bump at the end (E4 wants slice 1 shipped renamed, and a document
  that still says `project` at the old level would be a dual vocabulary for weeks).
  _Retained recovery identity reconciliation2026-11-11:_ published shared-people-save1 keeps its original projectId rank vocabulary and exact canonical digest. New writers emit shared-people-save2 with workPackageId. Decode and hash the declared wire generation before a separate current-row projection; host fencing and diagnostics retain that original versioned snapshot across awaits and read the file once. Existing operation, approval, receipt and consumption rows/digests remain untouched through111. Equivalent logical state in2 cannot reuse1 approvals; completed1 cold retries return original facts without replay. Complete-state removal compares every validated mode/rank/audit fact across generations. Standalone rank files admit only historical project-rank-save1/projectId and current work-package-rank-save2/workPackageId; unshipped work-package-rank-save1 and mixed/future pairs refuse. This necessary compatibility repair adds explicit codecs/caller tests rather than rehashing or retargeting retained recovery authority. It belongs to coupled1.3–1.6 and precedes Navigator1.7 readiness. No approval schema or migration rewrite is required.
- **E11. The rename vocabulary** is one ordered map, applied by case family and word boundary:
  `project` → `work_package` (SQL), `workPackage` (identifiers, JSON keys, document fields),
  `WorkPackage` (types, operationId segments), `work-package` (paths, module directories,
  route segments as `work-packages`, realtime prefix `work-package:`), "work package" (prose,
  UI words); `projects` → the plural of each; `projectId` → `workPackageId`; `project_id` →
  `work_package_id`; `project:<id>` → `work-package:<id>`; `project_settings_changed` →
  `work_package_settings_changed`; `project_changed` → `work_package_changed`; audit subject
  `project` → `work_package`, action `restricted_project_recovery` →
  `restricted_work_package_recovery`; tables `project_access`, `project_organization`,
  `project_priority_band`, `project_rank`, `project_resource_capacity`, `project_solution`,
  `project_team_capacity`, `space_project` → `work_package_*` and `space_work_package` (the
  last is replaced again in slice 3a, E23); core module `module/project` → `module/work-package`
  and fe-01 `modules/project` → `modules/work-package` (both carry indexed READMEs); fe-01
  preference key `lastOpenedProject` → `lastOpenedWorkPackage` (the old key is ignored, so the
  first load after the deploy opens nothing; accepted). **Excluded from the map:** Nx
  vocabulary (`project.json`, `projectType`, `nx run <project>`, `tool-devsync`'s project
  names and Burokrat's Nx `projectId`), Dash's published config/attribution/ledger and retained runtime-record keys, every existing
  `migration.sql`/`down.sql` (rollback refuses an edited migration), `openspec/changes/**`
  other than this change, dated records (`docs/findings/**` proof details,
  `docs/superpowers/**`, `docs/plans/**`, `docs/wbs/testing/**`, `*-history.md`, evidence
  logs, older plan-export fixtures), and `CONTEXT.md` terms that keep the word in its new
  sense (E24). Prose that names the engagement ("a client project") is a hand decision.
  _Exclusions added 2026-10-24 after the Fable review:_ (WP-2) **identifiers already in the
  new sense**, which `wbs-permissions` slices 1–2 land before this slice 1: the
  `ScopeChain` value type (a union discriminated by level since 2026-10-25, E42) and every
  read of its `projectId`, the permission ids `organization.create_project` and `project.*`
  (`project.read`, `project.manage_packages`, …), the project role names, the access target
  `{ kind: 'project'; chain }` and grant rows whose scope kind is `project`, plus anything
  else those slices add (listed from their landed code on the slice 1 branch); each is a
  path/context-qualified protected character span in `allow-list.ts` (E12), never a blanket permission-file or mixed-line exclusion. (WP-13) the frozen Python0.4.0 implementation, package metadata/locks/tests and solver-image build inputs, plus solver-wire.v1–v5 JSON and both schema copies, remain byte-identical. The Python implementation and TypeScript wire boundary contain live `projectId`/`projects`/`foreignProjectId` keys, not merely comments. TypeScript host DTOs still rename; only exact wire occurrences remain protected and host-to-wire mappings make the distinction (E26). (WP-8) the scenario ids `[PROJECT-ASSIGNMENT-READS-00n]`, which tests in
  store-sqlite and core cite by id.
- **E12. The rename is a committed, rerunnable script**: Nx project `tool-rename-work-package`
  under `tools/tool-rename-work-package/` with `src/rename-map.ts` (the map above, as data),
  `src/allow-list.ts` (excluded paths and per-line patterns, as data), and `src/cli.ts` with
  three modes: `apply` (path moves through `git mv`, then content replacement file by file,
  idempotent), `check` (exit 1 listing every residual match of
  `\bprojects?\b|projectId|ProjectId|project_id` outside the allow-list, with path and line),
  `report` (the inventory table below, regenerated). Tests: the map's families are consistent
  (every key has all five spellings and none collides with an existing identifier); `check`
  fails on an injected residual in a non-excluded file and passes on an excluded one (R5
  negative, watched); `apply` twice equals `apply` once. _New-sense rule added 2026-10-24
  after the Fable review (WP-2), refined from current permission callers in2026-11:_ genuine prose/Nx whole-line rules remain; permission and frozen-wire exceptions use explicit protected character spans. A closed permission/role literal or exact new identifier is protected without protecting unrelated old tokens on its line. Overloaded parent fields and kind tokens require an exact path plus named structural enclosure and captured token offsets; arbitrary chain/scope property access is never exempt. Both original and moved paths select the same intended rule. Missing or ambiguous required witnesses refuse. Apply, residual checking and target-collision detection consume the same spans. Each rule has actual tracked witnesses, mixed old/new-line controls and removed-rule negatives; an outlived witness fails instead of silently widening protection. Whole-line permission guards were rejected because a `work_package` kind could hide an old planning argument; global property guards were rejected because an unrelated captured.chain.projectId still means the old package. This bounded lexical qualification does not introduce a semantic TypeScript refactoring engine. The reviewer reruns `check` on the PR
  head. _Review rule added 2026-10-24 after review:_ the mechanical component is reproducible: the reviewer runs `tool-rename-work-package apply` on its recorded exact parent and retains the generated patch/tree and composed formatting recipe. The named mechanical component, rather than every subsequent semantic repair, is byte-identical to that reproduction. The reproduction recipe includes the pinned local Bun-run formatter over the exact generated supported-file list, after apply and before the mechanical commit. Preserve the raw generated patch/hashes, formatter argv/version/config identity and a formatter-only executable bridge; independently reproduce apply plus formatting from the exact parent. This bounded correction is required because the observed actual apply produced686 format refusals while normal commit hooks require formatting. Hooks are never bypassed. Semantic hand fixes (articles, plural grammar, field ownership, historical codecs and compatibility repairs) are always a separately archived and reviewed diff from the sealed formatted tree. Prefer a separate commit when normal hooks permit it. The actual required staged-lint adapter refused the mechanical quoted host keys with six error-typed diagnostics; therefore the ordinary implementation commit may compose the reproducible mechanical component with that explicitly separate repair diff. The complete parent-to-final tree must equal that composition. Never call the combined commit purely mechanical, never bypass hooks, and never present semantic repairs as formatting or add them to the rename engine.
  Rejected: a one-off sed in a PR description (not
  rerunnable, not testable).
  **Readiness boundary:** tasks1.3–1.6 are coupled. The exact-parent mechanical checkpoint may record dependent REDs, but saved-plan/import compatibility requires the explicit legacy9/10→current11 and published document11/12→ordinary13/connected14 upgrades, preserving historical reader keys/bytes. Solver compatibility also requires current-host→frozen-wire mapping and stored connected DTO upgrades. Scheduler18→19 and old-cache rejection do not substitute for those boundaries. ScheduleBody advances only if its actual serialized timing shape changes. Database JSON rewrites address owned old-package keys, never global text replacement or stable grant/replay permission meanings.
- **E13. Slice 1 migration.** One `migration.sql`: `ALTER TABLE … RENAME TO` for the
  thirteen old-level tables, `ALTER TABLE … RENAME COLUMN` for 28 old-level columns
  (26 exact `project_id` plus external dependency `predecessor_project_id` and
  `successor_project_id`), `DROP INDEX`/`CREATE INDEX` and `DROP TRIGGER`/`CREATE TRIGGER`
  for the 23 explicit indexes and 13 triggers whose names carry `project`, under their new
  names, plus DROP VIEW/CREATE VIEW for the allocator view
  `project_abbreviation_candidate` → `work_package_abbreviation_candidate` (the bodies of all 25 triggers
  that name the old level follow SQLite's rename rewriting; task 1.3 checks explicit and
  automatic indexes and every trigger name/body for old-level residuals, preserving new-sense
  permission/scope literals). Historical inline FK/CHECK labels are the exact object+constraint-token set in fixtures/schema-exceptions.json (22 tokens across17 tables), plus one exact dated stored comment; these metadata tokens alone stay old. No whole-line or project_* pattern is allowed, and an old table/column reference under an allowed label still fails. SQLite ALTER does not rename these labels; rebuilding the tables solely for metadata names and writable_schema were rejected. Four additional blockage/parallel triggers retain their predicates/FK behavior but change active RAISE prose to work package mismatch. Actual invalid inserts, FK integrity and row preservation are checked. Counts come from the complete 110-migration schema at local
  `b0d2df4eb608827a4933f0840b05300e06158d8a` (latest
  `20261103110000_add_initial_access_offers`, observed 2026-11-10); earlier 9/19 counts remain
  dated historical evidence rather than active expectations. The migration also includes a rebuild of `organization_audit` with the renamed CHECK
  vocabulary (the `widen_organization_audit_*` shape) and `UPDATE`s of its `subject_kind` and
  `action` values; a `CHECK (violations = 0)` guard table refuses while any work package lacks
  an organization row. _Reconciled against current typed-dependency/incident callers in2026-11:_ stored commands now contain package identities. The SQL rewrite owns only command_journal.payload.forward, command_journal.inverse and plan_event.before/after command roots; it follows batch.steps and transition_incident_nodes.structural. It renames transition.projectId, typed dependency owner and predecessor/successor projectId fields (when present), transition receipt from/to dependency fields, and restore_subtree.rows[*].projectId. It separately renames preconditions.externalRevisions expected/from entry projectId fields. Legacy dependency endpoints without an explicit package stay absent. Recognized owned shapes and old/new-key collisions are validated before writes; malformed/unknown command shapes refuse the whole migration with the stored row identity. Null or non-command historical event roots require their own explicit current-writer classification, not recursive key guessing.

  The rewrite preserves payload.authorization (including policy version1 and stable workPackageId requirements), project permission/role/scope literals, labels, user text, opaque references and revision-map tuple keys. It never recursively renames arbitrary JSON keys. Saved-plan input bodies remain their original schema1–10 bytes and hashes; the reader preserves legacy1–9→9→published10 meaning, then explicitly upgrades10→renamed11 without rewriting persisted bodies (E10; E33 is superseded by wbs-step-catalogue SC13).

  Transport replay is a one-time namespace reset, not a frame migration. Old project:* event_log and event_sequencer rows remain byte-identical under their old keys, subject to normal retention. New work-package:* subscriptions start independently; no old sequence number is copied or translated and no old frame is relabeled. The gateway refuses the old prefix. The current client ignores obsolete full-subscription tracker keys and establishes a fresh anchored full read before new replay, including the old-seq0/new-seq0 collision and denied resume/refetch controls. plan_event durable user history remains separate and preserved. This reset is part of readiness, not proved by inaccessible old keys alone.

  Organization activation inventories both exact stored namespaces against work_package_organization without enabling legacy replay. Existing explicit orphan cleanup covers project:<id> and work-package:<id> only when the corresponding live work_package row is absent. Live unmapped packages remain reconciliation failures; their histories are not orphan cleanup candidates. Unknown namespaces remain conflicts and are never pruned. Both live buffers retain complete raw rows and independent sequencer values. Optional pruning stays after ownership backfill and before reconciliation in the same transaction; any refusal rolls back every write, including provisional orphan deletions. The CLI still requires --apply for --prune-retained-streams, and durable plan_event history is outside transport cleanup.

  Historical runtime identity-bearing representations are outside this SQL command rewrite. Persisted event evidence and host-job reading leaves validate the complete original tagged/legacy identity before extracting only consumed proof/display fields; they do not project unused owner fields. A retained resource-use terminal event requires its recorded release proof; corruption throws inside the existing owner, while invalid or mismatched incoming proof keeps modeled4xx. Immutable runtime declarations/fingerprints, version1 canonical runtime requests, digests, accepted envelopes and original receipts stay exact. Named persisted codecs map old projections to current internal names and compare current requests in the retained row's actual format; mixed/unknown shapes refuse. A changed current public/canonical wire shape gets an explicit next version with version1 decoding, never a reinterpretation/re-hash of version1. Manual resource-use fingerprints and runtime rb1 bases are positional and do not change solely because host property names change. Resource-use stored snapshots/original responses are decoded as their historical projections without consulting a current plan or changing revision/state/attribution. These changes are part of the coupled1.3–1.6 readiness boundary and must be proved before claiming replay/storage compatibility; they are not permanent lexical exemptions. The physical runtime schema capability check changes to the new table/column names while retaining original applied-migration hashes.

  Runtime current canonical envelope, stored acceptance, public receipt and state each advance1→2 because each owns renamed scope. Ledger marker1, incoming operation-body1, authority/claim structures and positional rb1 remain unchanged. Read raw discriminated acceptance1|2; only current2 may enter insertion ports. Frozen1 decoders validate original scope/command/ledger/receipt correspondence and recanonicalize in original format before current semantic projection. Hash the ORIGINAL canonical string. Replay encodes the incoming semantic request explicitly in the retained format, compares exact bytes and returns the retained receipt1|2 unchanged. A projected legacy record is never a writable current record.

  _Dash consumer frontier, reconciled2026-11-11:_ a fresh live Dash broad typecheck before private Navigator3 integration reports648 diagnostics across75 paths. Its published local scopeCodec and runtime snapshots1/2/3 retain projectId; importing the mutable current WBS RuntimeScope does not make those stored fields current wire. Current WBS endpoints/SDK names and scope/state DTOs require explicit boundary mapping. Before runtime repairs, distinguish own retained records from current internal observation views and strictly validated original1/current2 request, state and receipt representations. Original canonical strings, independent digests, original receipts, config/attribution keys and physical scope-key tuples must remain exact; no global rename, casts, fallback aliases, rehash or silent retag of versions1/2/3 is allowed. A fresh local writer version is required only if its own serialized shape actually changes. The source-grounded choice between frozen owned representation plus boundary maps and such a new version is reviewed before deeper runtime edits; RuntimeAuthority, verified principal/credential/source and existing admission stay unchanged. These are coupled1.3–1.6 readiness obligations, separate from private Navigator-owned PlanTasks3/record-progress work.

  _Native authority clarification,2026-11-12:_ runtime acquisition, exact replay, receipt lookup and state all require current package.write permission. Retained membership plus package.read permits ordinary work-package GET but does not grant runtime reconciliation. Credential read scope is a separate transport limit: an otherwise authorized package writer can lookup with read scope, while acquisition requires credential write scope. Native tests preserve that distinction; historical receipts never create current permission.

  _Accepted Dash R1–R5 boundary,2026-11-11:_ local RuntimeScope uses the public immutable RuntimeScope1 representation; pin1, snapshots1/2/3, preparation observation1, manifests/config/attribution and the ordered SQLite scope-key tuple stay byte-compatible. Compare all organization/owner/person fields; explicit complete maps separate local projectId from current WBS workPackageId. The public canonical1|2 parser validates original format/bytes before a named local view; new encoders/API requests map complete current scope and write canonical envelope2 with body1. Never regenerate a retained intent with a current encoder or rehash its original bytes. Raw receipts remain original1|2; only their validated scope meaning is projected for local correspondence.

  Retained state uses full frozen state1 and current state2 grammars, selected by original tag; live readRuntimeState remains2-only. The complete historical scope, ledger/rb1, revision, work-item/external-ref, step, authority and ordinary/runtime-claim inventory is validated before projection, preserving published additive public fields while refusing known mixed owner/revision spellings. Artifact media/reference snapshot/original bytes-length-digest/fatal UTF8 precede the decoder. A separately named unversioned view may carry current scope/workPackageRevision; it is not wire evidence or a writable record. Recovery embedded types, codec and independent artifact reader change together: RecoveryExchangeValue.body.value stays the original fully validated raw state1|2 or raw receipt1|2, including allowed additions, so artifact-derived pair deep equality remains exact. No projected view enters that stored value, no old artifact reference is replaced, and no history supplies current authority.

  Ordered proof leaves are local scope/request view; raw receipts/accessors; full state/recovery pair; fresh encoder/API maps; native old-to-current cold/deleted-reference replay. Genuine outgoing7b producer capture, malformed/mixed/unknown negatives, complete same-org/person different-owner comparison, raw body-value equality and current authorization refusals are mandatory. Existing actor/credential/source, grant, owner renewal and lifetime rules remain unchanged. These leaves do not authorize private Navigator files, a new snapshot4 without an actual own wire change, or broad readiness.

  Resource runtime identity formats are separate: new explicitly tagged stored envelope2, strict untagged published reader for old admission/event/declaration strings. Old unlinked host jobs have no owner spelling discriminator. Current→retained comparison maps only owned use.projectId/workPackageId and optional host-job owner, retaining raw JSON property order and absent fields. No key sorting, deep-equality replacement, old-string rewriting or live planning lookup is introduced. Historical resource-use snapshots/responses project observed names/attribution without consulting current/deleted planning rows.

  `down.sql` exists because the lint and `migrate-down-cli.ts` require one, and it refuses
  (E38); the rollback of record is the snapshot (E14, E38). Lint: a `WAIVERS` entry for the
  folder with labels `ALTER TABLE ... RENAME COLUMN` and `DROP TABLE` (the audit rebuild) and
  gate script `bin/assert-rename-window.ts` (E39). _Revised 2026-10-25 after the Codex review
  (F1, F3): was a `down.sql` reversing every rename and a waiver for `RENAME COLUMN` only._ Rejected: expand/contract with views and `INSTEAD OF`
  triggers (`steps-schema-rename` D2): nine views and dozens of triggers alive for one
  release, for nobody (E8).

- **E14. Stop-the-world window with the backup as rollback.** _Revised 2026-10-25 after the
  Codex review (F1, F2): was a gate passing when no prod release was recorded **or** a backup
  report named the live `DB_PATH` with an equal hash, a report the CLI did not produce, a
  rollback by file copy, a prod path through the ordinary swap tooling, and slices 2 and 3a
  under the compatible-rebuild exemption._ The windows of slices 1, 2 and 3a (and 3b, once
  `wbs-step-catalogue` defines it) are a documented exception to the additive rule (E36).
  `bin/assert-rename-window.ts <state-dir> --backup-report=<file> --snapshot-path=<file> --db-path=<file> --container=<name> --candidate-image=<image>` passes
  only when all hold: the Bun host gate directly reads an existing readable state directory and finds no be/gw/fe release record (prod is not in
  scope until an activation change defines its window, E36), the named container is not
  running (the writer barrier, E36), and `assert-window-cli.ts` accepts the report against
  the live database (E37). The report is always required. Procedure, dev (`wbs-dev-src`,
  `/data/wbs.db`, under the heavy lock, the organization-activation runbook's shape): establish
  the authenticated immutable-snapshot read handoff; pause the poller; stop all live-store
  owners; run
  `backup-db-cli.ts --report=<file> /data/pre-<slice>.db` from a one-off container on the
  same volumes; run the gate; merge; gate the exact final merged candidate SHA again if
  it differs from the already-gated SHA; reset the host checkout to that candidate;
  retain the complete baseline ledger and candidate/store attribution while the barrier
  remains held; apply the exact candidate migrations through the explicitly admitted,
  stopped one-off transition owned by permissions 6.4b/6.4e; validate the expected complete
  post-ledger and current schema; only then start the current candidate for health and
  authenticated read checks while grant/write exposure remains fenced. Retire old HTTP/WS
  authorizers before that exposure, and resume the poller only after the supported handoff.
  The compatible immutable-snapshot authenticated read handoff precedes stopping live-store
  owners and remains through migration (permissions 6.4). Unknown, failed or interrupted
  transition prevents startup and resumption. The backup verifier or raw path-based
  migrate-cli is not transition admission. Normal startup is not the rename transition.
  _Implementation reconciliation 2026-11-13:_ the former boot-migration step cannot cross
  strict current-only inspection of old durable authority. This explicit stopped phase
  preserves that refusal; its positive requires the actual transition owner and old/current
  correspondence, not a new startup fallback. No one-off execution is qualified yet.
  Rollback is E38's, subject to permissions 6.4f's exposure/retirement conditions. Lint is E39's: every window migration carries an explicit waiver, and
  none claims the compatible-rebuild exemption. Rejected: running a window migration under
  the blue/green swap (the outgoing colour would fail every query the instant the rename
  commits).
- **E15. Slice 2 storage.** `project(id PK, organization_id NOT NULL → organization, name NOT
NULL CHECK (length(name) > 0), revision, created_at NOT NULL, updated_at, created_by)` with
  `UNIQUE (organization_id, name)` and `UNIQUE (id, organization_id)`; born
  organization-aware like `space` (no side table). _Revised 2026-10-24 after review:_
  `created_by` is nullable, with the JSDoc "null = the migration back-fill (no actor)";
  reason: the back-fill has no actor and inventing one would be a made-up default (R5); every
  project created through `createProject` carries its real actor. `work_package.project_id NOT
NULL → project(id)` through a table rebuild of `work_package` under the window's waiver
  (E39; `ADD COLUMN … NOT NULL` without a default is refused and a default would be a made-up
  owner, R5). Back-fill inside the migration: for every organization that holds at least
  one work package, one ordinary project named "Migrated work packages" with a fresh uuid,
  then every work package of that organization points at it; an organization without work
  packages gets no project (E30). A guard refuses while any work package lacks an
  organization row. Trigger pair `work_package_project_organization_insert/update` refuses a work package
  whose project belongs to another organization than its `work_package_organization` row (the
  `claim_step_project_*` device). `down.sql` refuses unconditionally (E38; _revised
  2026-10-25 after the Codex review (F1): was a refusal while a project with a non-null
  `created_by` existed, then a rebuild without the column_). Ids are uuids generated in SQL the way the
  organization back-fill did (task 3.1 verifies the precedent). _Revised 2026-10-25 by Dany
  (E30): was, after the 2026-10-24 revision, one "Default project" for every organization,
  empty ones included, marked through an `organization_default_project` table, with
  `down.sql` refusing while an organization held a project other than its default._
  _Owner column, added 2026-10-25 by Dany (E25):_ the same rebuild drops
  `work_package.owner_id`. Before the drop it copies `owner_id` into `created_by` where
  `created_by` is null (the owner is the creating account, so this records a known fact, not
  a made-up one), and a guard then refuses while any `created_by` is still null, so the
  rebuilt column is `NOT NULL` (E40). The migration requires `wbs-permissions`' `add_access_grants` to be applied
  first, because P6's backfill reads `owner_id`: its guard reads `access_grant`, and a
  database without that table fails the migration before anything is rebuilt. The project
  gains no `space_id` here; it lands nullable in slice 3a (E23).
- **E16. Projects are ordinary; deletion refuses while packages remain.** _Revised
  2026-10-25 by Dany: the `409 last_project` refusal goes, because it only protected E30's
  withdrawn invariant. History: 2026-10-24 (WP-4) replaced the original narrowing (no
  marked project after the back-fill, none for a new organization, `projectId` required)
  with an optional `projectId` landing in a marked per-organization project; 2026-10-25
  restores the required `projectId` (E30)._ "Ordinary" means no kind column, no system flag
  and no protected row: every project, the back-filled "Migrated work packages" included, is
  renamed, emptied and deleted by the same rules, and an organization may hold no project at
  all. `deleteProject` refuses `409 not_empty` while any actual work package remains.
  The raw offline store retains its complete child-ID administration fact. The authorized
  public response carries only the current caller's readable child IDs, possibly empty,
  with no hidden total; its decision and filtering share the same admitted write owner.
  Empty deletion removes its direct project grants, audits each actual revoke and the project
  deletion in the same owner, and enforces permissions CP14 even for a zero-grant cascade.
  No current direct user built-in organization super-admin means `409 last_super_admin`
  after rollback, with no project/grant/audit effects. This does not protect a last project.
  `createWorkPackage` and the import routes require `projectId`: absent or `null` answers
  `422 project_required`, malformed answers `422 invalid_body`, foreign or missing answers
  `404` (E44). Rejected: a `kind` column or a
  side table marking one project (one more thing permissions would have to reason about,
  E7, and a concept the domain does not have, E30).
- **E17. Project commands are organization-level HTTP routes, not plan-command batch
  commands** (batches are per work package).
  `POST /api/projects { name, workPackage?: { name } }` → 201 / 409 `name_taken` (with
  `workPackage`, the project and its first work package
  are written in one transaction, E30, so a refusal leaves neither); `GET /api/projects` (the
  caller's organization, with readable work package counts); `GET /api/projects/:id` (its
  readable work package entries and their count, captured with current authority in one
  coherent read snapshot); `PATCH /api/projects/:id {name}` → 200 / 409 `name_taken` / 404; `DELETE
/api/projects/:id` → 204 / 409 `not_empty` / 404 (deleting an organization's only project
  is allowed, E16); `POST
/api/work-packages/:id/move {projectId}` → 200 / 404 (either side, organization-scoped, so a
  foreign target is 404) / 409 `type_not_allowed_in_project { typeIds }` (E22, from slice
  3a); the store-level `cross_organization` refusal stays unreachable through HTTP. Actual
  dependencies now exist, so this move slice enforces `409 dependency_crosses_project`
  in both incident directions; step-code matching remains deferred (E45). _Revised
  2026-10-25 after the Codex review (F9): was also `409 cross_organization` at HTTP,
  `409 dependency_crosses_project` once dependencies exist, `409 step_code_not_in_project`
  and a re-key of per-step rows by code on every applied move._
  _Revised 2026-10-25 by Dany: was also `409 last_project` on delete and the organization
  route of E34 (withdrawn); the optional `workPackage` on create is the combined dialog's
  route (E30)._ Each write is one
  immediate transaction under the write coordinator, bumps the revision of every project it
  writes by one (a move writes two: the source and the target; corrected 2026-10-24, WP-11,
  to agree with the spec's "both revisions") and appends one `organization_audit` row
  (`project_created`, `project_renamed`, `project_deleted`, `work_package_moved`; subject kind
  `project` in the new sense, unambiguous
  because slice 1 rewrote the old rows to `work_package`). _Audit vocabulary migration added
  2026-10-24 after the Fable review (WP-7):_ slice 1's `organization_audit` rebuild removes
  `project` from the `subject_kind` CHECK, so slice 2 ships
  `<merge-date>100100_widen_organization_audit_projects` in the `widen_organization_audit_*`
  compatible-rebuild shape, re-admitting subject kind `project` and adding those four
  actions (_revised 2026-10-25 by Dany: was five, with the withdrawn E34's
  `default_project_changed`_); before it an insert of `project_created` is refused by the
  CHECK (task 3.1's R5 negative). Authority until `wbs-permissions` 3.4 is E41's interim
  rule (project writes and `moveWorkPackage` need `organization.create_project` at the
  organization; `moveWorkPackage` also needs `package.write` on the work package, which on a
  restricted package comes from grants only, E25); every member lists projects (E7's "plain
  membership sees nothing" arrives with `wbs-permissions`). The combined create also writes
  the creator grants and their audit rows in its transaction (E41). mcp-01 derives the
  tools (`postApiProjects`, `postApiWorkPackagesByIdMove`, …). The work package read gains
  `projectId`; the plan document gains `project: { id, name }` at versions15/16, informational on
  import: the import request names the target project (`422 project_required` when it names
  none, E30), never the file.
- **E18. The setting catalogue (E9).** `@wbs/domain` `settings/catalogue.ts`: `settingCatalogue`
  entries keyed by setting name with `{ value (ArkType), definedAt: 'project', overridableAt: ReadonlySet<Level> }`
  (plus `resolution` and `storage` since 2026-10-25, E43) for `timezone` (IANA zone; overridable at `work_package`), `pertWeights` (three nonnegative coefficients whose sum is finite and strictly positive,
  using the existing `PertWeights` grammar; `work_package`), `calendarMarkers` (a set, E19; `work_package`),
  `allowedWorkItemTypes` (a set of directory type ids, empty meaning all; fixed at project;
  E22), `budgetFactor` (a positive number ≤ 1000, the bound of today's `budget_factor`
  CHECK; catalogue default 1; fixed at project, overridable nowhere; E6); the step set is a
  project entity, not a setting (E21). _`budgetFactor` added 2026-10-24 after the Fable
  review (WP-1); was: reserved by name for a budgets change under a name that does not exist. The
  merged change is `wbs-measure-budgets` (#663); its `budget_factor` column on today's
  `project` becomes `work_package.budget_factor` in slice 1 and moves to the project in slice
  3a (E20)._ The budgets surfaces ride the rename like any other: `GET
/api/projects/:id/budget-headroom` becomes `GET /api/work-packages/:id/budget-headroom` in
  slice 1, `work_item_budget` keeps its name (it is per work item) and its
  `project_organization_keys_work_item_budgets` trigger is renamed with the others; from
  slice 3a the headroom read resolves `budgetFactor` through `resolveSetting` instead of
  reading a column. Levels: `organization | space | project | work_package`. _Space level
  added 2026-10-25 by Dany (E23):_ `space` joins `overridableAt` for `timezone`,
  `calendarMarkers` and `allowedWorkItemTypes`; because a space sits above the project,
  those three keys are also writable at `organization` (an organization-wide value for a
  space to refine; assumed, overrulable with E18). `allowedWorkItemTypes` stays not
  overridable at `work_package` (E6); `pertWeights` and `budgetFactor` gain no space level.
  Was: nothing overridable at space.
  Storage of the nearest-resolved keys (every key but `calendarMarkers`, which lives in
  `calendar_marker`, E43): `setting_value(scope_kind, scope_id, key, value_json, revision, created_at,
updated_at, created_by)` PK `(scope_kind, scope_id, key)`, `scope_kind` CHECK over the
  levels; a write of a key at a level the catalogue does not allow is refused at the boundary
  (`409 not_overridable_here`), and a value that fails the key's type is `422`. Resolution:
  The core reader captures setting rows under its admitted read owner; pure
  `resolveSetting(chain, key, snapshot)` in `@wbs/domain`, `chain: ScopeChain`, walks from the chain's own level
  upward (work package → project → the project's space when it has one → organization →
  catalogue default; a space chain starts at the space, an organization chain at the
  organization, E42) and answers `{ value, provenance: { level, id } | { level: 'default' } }`
  for a nearest key and one provenance per marker for `calendarMarkers` (E43)
  (_revised 2026-10-25 by Dany, E24: was "spaces", with a refusal when two spaces of the
  chain disagreed; a project now has at most one space, so that rule is moot and gone_).
  Reads: `GET /api/work-packages/:id/settings`, `GET /api/projects/:id/settings`,
  `GET /api/spaces/:id/settings` and `GET /api/organization/settings` answer every
  catalogue key resolved with provenance (the last two added 2026-10-25 for the space
  level; their permissions are `wbs-permissions` P19, which adds `organization.manage_settings`
  and so raises that change's permission count by one, to 22 in this tree's
  `permission-matrix.md`; the count after #724 is that change's to state and is not verified
  here, _revised 2026-10-25 after the Codex review (F11): was "28 once #724 lands"_);
  writes: `PATCH …/settings { key: value | null }` where `null` clears the override (back to
  inherited). _Shared chain type, added 2026-10-24 after review:_ this change and
  `wbs-permissions` use one `ScopeChain` value type in `@wbs/domain`, a union discriminated
  by `level` that ends at organization, space, project or work package (E42; was
  `{ organizationId, spaceId, projectId, workPackageId? }`, and before that `spaceIds`),
  defined by whichever change lands first (expected:
  `wbs-permissions` slice 1); `resolveSetting(chain, key, snapshot)` (nearest wins, provenance
  `{ level, id }`) and `effectiveRoleAt(chain)` (strongest wins) both take it, so the chain
  is built once per request and never twice with different rules. Rejected: nullable columns
  per level (E9 names that as the thing not to do); a settings JSON blob per row (no per-key
  provenance or type).
- **E19. Calendar markers are a set that adds, never hides.** `calendar_marker(scope_kind,
scope_id, date, name, color, …)` replaces `work_package_id`; a work package's calendar is
  its project's markers plus its own, each read with its provenance; a work package cannot
  remove a project marker (that is a project write). "Override" for a set means adding.
  Rejected: a work package's own set replacing the project's (holidays vanish the moment a
  work package adds one marker). _Space level added 2026-10-25 by Dany:_ `scope_kind` admits
  `organization`, `space`, `project` and `work_package`; a work package's calendar is the
  union of its organization's, its project's space's (when it has one), its project's and its
  own markers, and no level removes a marker of a level above it. Was: the project's plus
  the work package's own. _Scoped 2026-10-25 by Dany:_ these are point markers only; date
  ranges with logic are a separate design, `wbs-calendar-ranges`. _Storage and writes pinned
  2026-10-25 after the Codex review (F7):_ markers are the catalogue's one additive key; they
  live only in `calendar_marker`, each read carries its own provenance, and a level's write
  adds or removes only its own markers (E43).
  _Generalised 2026-10-25 by Dany:_ multi-day calendar periods with scheduling kinds, at
  every level, are designed in `openspec/changes/wbs-calendar-ranges` (PR #726, term
  **Calendar period**, migration inside slice 3a's window per its CR11); until it lands,
  slice 3a ships point markers as described here.
- **E20. What the slice 3a migration lifts.** `work_package.timezone` and the three
  `pert_weight_*` columns move into `setting_value` rows at the work package level **only
  where the stored value differs from the catalogue default** (`UTC`; 1, 4, 1); equal values
  get no row and read as inherited from the default. No project-, space- or
  organization-level row is invented: the migrated project cannot be given the "right" zone
  when its work packages disagree, and the curated regrouping lifts values to projects or
  spaces by hand afterwards. Every work package reads
  exactly the value it read before. _Budget factor added 2026-10-24 after the Fable review
  (WP-1):_ `work_package.budget_factor` is fixed at project (E6), so it cannot stay a
  work-package override; the migration lifts it to its project: where every work package of
  a project holds the same value, that value becomes one project-level row (none when it is
  the catalogue default 1); where they disagree, a `CHECK (violations = 0)` guard refuses the
  migration naming the project, and the runbook's precondition is that the operator sets one
  value across that project's packages before the window (a project is never given a
  made-up value). Every work package reads exactly the value it read before. The columns
  (timezone, PERT weights, budget factor) are then dropped (table rebuild, slice 3a's
  window). `estimateMethod`, `estimateRounding`, `depReach`, `startDate`, engine, objective and
  optimization stay work-package columns: E6 names them nowhere, and they are plan inputs, not
  shared configuration. Rejected: keeping the columns as a cache (two sources of truth).
- **E21. Steps are project entities.** _Deferred 2026-10-25 by Dany to `wbs-step-catalogue`:_
  steps per work item type, configured at the organization and added at space and project,
  become a separate design (PR #725, `openspec/changes/wbs-step-catalogue`). Slice 3b is blocked on
  it; the text below stays as the input that design starts from, not as this change's
  decision. E33 is superseded by that design's SC11–SC13 (Dany, 2026-10-25): every step keeps its id and merged ids are translated on read, never rewritten. _Revised 2026-10-24 after review (option a; was: a
  project-wide code vocabulary over per-work-package step rows, refusing a fresh code with
  `code_not_in_project`)._ The step set (code, name, order) is defined once on the project;
  a work package holds one row per project step for what genuinely differs per package, its
  allowance and its estimate unit, keyed by the project's step id. There is no second
  vocabulary table and no `code_not_in_project` refusal: creating, renaming or reordering a
  step is a project write, visible to every work package of the project at once. Reason: E6's
  "project-wide, not overridable" means one step vocabulary per engagement, which is also what
  #601's `twib validate workflow-binding --steps <codes>` wants (one list per engagement).
  Migration (slice 3b, `<merge-date>100000_lift_steps_to_project`; _re-keying enumerated
  2026-10-24 after the Fable review, WP-3_): for each project (by then the migrated projects
  and whatever the curated regrouping made), today's per-work-package steps are lifted into
  project steps deduplicated by code in first-occurrence order (work packages by
  `created_at` then id, then steps by order; the first occurrence's name wins, and the first
  occurrence's step id becomes the project step's id, so its rows need no re-key).
  Storage: `step` is rebuilt keyed by `project_id` (new sense) with `UNIQUE (project_id,
code)` and `UNIQUE (project_id, name)`; the per-package columns move to
  `work_package_step(work_package_id, step_id → step(id), allowance_bps,
allowance_revision, estimate_unit)` with PK `(work_package_id, step_id)`, one row per
  project step per package (a step added later gets allowance 0 and the column default
  `workdays` unit for every package). **Every column holding a step id** is re-keyed from
  the merged step id to the kept first-occurrence id, by `UPDATE` through a map the
  migration builds in a `TEMP` table and drops before it commits: the twelve tables with a
  foreign key to `step(id)` on `main` at `0b1dddaa0` (`actual`, `assignment`, `claim`,
  `estimate`, `measure_estimate`, `step_blockage`, `step_measure`, `step_node_attempt`,
  `step_node_attempt_issued`, `step_parallel`, `step_progress`, and `typed_dependency` on
  both `predecessor_step_id` and `successor_step_id`), plus `plan_event.step_id` (a column
  without a foreign key). The map is injective inside one work package (codes are unique per
  package today, `step_project_code`), so no per-work-item unique key can collide. _Superseded 2026-10-25 by `wbs-step-catalogue` SC13 with E33; kept as input text only (revised 2026-10-24 by E33; was: a permanent `step_lift_alias` table read at replay):_
  the same migration rewrites, once, every step id inside `command_journal.payload` and
  `command_journal.inverse` and inside saved-plan input bodies (`saved_plan_body.bytes`,
  kind `input`) with `json_set`, the device E13 already names, mapping each lifted id to the
  kept id; a payload whose shape the rewrite does not recognise makes the migration refuse
  through its `CHECK (violations = 0)` guard naming the journal row id or saved-plan id,
  never passing it through unchanged (R5). After the window no reader knows a step was ever
  merged. Rollback is the pre-deploy backup (`wbs-measure-budgets` D72, E14), not `down.sql`
  reversing the rewrite. Rejected: the permanent alias table (every journal replay and
  saved-plan read would depend on a table forever, and it is the alias the Non-Goals rule
  out). The six triggers that compare
  a step's owner with the work item's package (`claim_step_*`, `step_blockage_owner_*`,
  `step_parallel_owner_*`, under their slice 1 names) are dropped and recreated to require
  that the step belongs to the project of the work item's work package. **Code-less and
  clashing steps:** `step.code` is nullable; a `CHECK (violations = 0)` guard refuses the
  migration naming each work package that holds a step without a code, and, for two
  distinct codes carrying one name in a project, refuses `step_name_clash { projectId, name,
codes, workPackageIds }` naming the project and the packages holding them; the runbook precondition is
  `backfill-step-codes-cli.ts` (codes) and a hand rename (names) before the window. Import
  into a project adds the file's codes the project lacks as project steps (appended in file
  order) and takes the project's name and order for the codes it has; the new package's
  rows carry the file's allowance and unit. `moveWorkPackage` refuses
  `step_code_not_in_project { codes }` while the target lacks a code the package uses, and
  re-keys by code when it applies. Merging step rows across work
  packages is thereby decided, not a non-goal.
- **E22. Work item types stay directory-global; a project allows a subset.** _Revised
  2026-10-24 after review (was: project-scoped types with `work_item_type.project_id`)._
  Types stay named globally and unique across the directory (`CONTEXT.md`), directory
  commands stay organization-level and #699's matrix is unchanged. The project holds an
  allow-list of directory type ids as the `allowedWorkItemTypes` setting resolved through
  `resolveSetting` (E18), fixed at project; an empty list allows every type. Assigning a type
  outside the list on create or update, and `moveWorkPackage` into a project whose list lacks
  a type a work item of the package carries, refuse `409 type_not_allowed_in_project
{ typeIds }`. Back-fill: no row (after it, no organization, space or project narrows the
  list). _Revised 2026-10-25 by Dany:_ the allow-list is also settable at the organization
  and at space (E18), nearest wins; still never at the work package. A write that would
  leave existing work outside the resolved list refuses `409 types_in_use { count, workItems }`, listing the work items, and `dryRun: true` previews it (E48, settled 2026-10-25). ADR 0009 (a type does
  not inherit) is untouched. Rejected: project-scoped types (it splits one directory word into
  one per project and breaks the organization-level directory commands).
- **E23. A project sits in one space or none; persons and teams belong to spaces.** _Revised
  2026-10-25 by Dany: spaces are the organization's structure (departments or teams) and a
  settings level (E18), so a project belongs to one space or to none. Was: slice 3a replaces
  `space_work_package` with a many-to-many `space_project(space_id, project_id,
organization_id, position, …)`, back-filled by mapping each space's work packages to their
  projects, deduplicated in first-occurrence order._ Slice 3a adds `project.space_id`
  (nullable → `space(id)`) and `project.space_position` (nullable; a CHECK requires both null
  or both set) through a compatible rebuild of `project`. Null means an organization-level
  project: an explicit modeled state every read names (`spaceId: null`), not a default. A
  trigger pair refuses a `space_id` whose space belongs to another organization (checked
  against `space`'s `UNIQUE (id, organization_id)`). Back-fill: the kept space, the
  renumbering and the report are E46's total order (_revised 2026-10-25 after the Codex
  review (F10): was "the earliest entry with the lowest position, ties by
  `space.created_at`, then `space.id`", which left several packages per pair and tied
  projects unordered_). Every other (project, space) pair is written to
  `space_project_dropped(project_id, space_id, kept_space_id, organization_id, position)`,
  a report table the migration keeps and the slice 3a runbook
  prints into `verify.md`: dropped memberships are reported, never silently lost (R5). Then
  `space_work_package` is dropped. Routes keep their shape and go
  `/api/spaces/:id/work-packages…` (slice 1) → `/api/spaces/:id/projects…` (slice 3a, new
  sense; a second break, stated): `POST /api/spaces/:id/projects { projectId }` sets the
  project's space and answers `409 project_in_other_space { spaceId }` while it sits in
  another (remove it there first, so no move is silent), `DELETE …/:projectId` sets none,
  `POST …/:projectId/move` reorders within the space. Deleting a space returns its projects
  to none in the same transaction; a space owns no project lifecycle and grants no access,
  and it holds its own local settings. [ADR 0063](../../../docs/adr/0063-a-space-is-an-organizational-unit.md)
  (written 2026-10-25) supersedes ADR 0033 ("A space is a lens", many spaces per
  project). `GET /api/spaces/:id/roll-ups` answers one row
  per project folded from its work packages' roll-ups (earliest start, latest finish, summed
  days and counts, folded status) with the work package rows beneath; `in-progress` keeps its
  meaning over the space's projects' work packages; the `all` space is the caller's projects,
  in a space or not.
  The grouped `SpaceRead` port resolves retained caller evidence, current grants, space
  contents and actual readable package DTOs through one Source-owned committed read loan.
  Named groups preserve the captured project membership order. `all` orders visible
  projects by binary `(name, id)` and includes projects outside named spaces. Each group's
  identity contains only actual `id`/`name`; position and readable package children belong
  to the group, so package-only readers receive no project metadata. `project.read` admits
  empty projects; a package-only reader sees a parent only with a readable child. Counts
  derive from these admitted groups and children. Child ordering is binary `(name, id)`.
  `writable` uses the same authority snapshot and is false for virtual `all`. Before durable
  activation, legacy readers retain deployment-wide visibility and named-space legacy
  ownership. Acquisition is lazy; Source close refuses new loans, while an already lent
  observation finishes its captured snapshot and releases its physical connection.
  `GET /api/spaces/:id` carries `projects: [{ project: { id, name }, position,
workPackages: [...] }]`, required membership identity arrays and the readable
  `space.projectCount`. Its obsolete flat `rows` member is forbidden. The browser renders
  one project row, including empty projects, with arrange controls on that row and child
  package links/figures beneath it. A later project catalogue read cannot offer a project
  already present in the captured groups. Project figures come from the per-project
  roll-up endpoint specified above, never a client fold across independent child chunks.
  The Source roll-up purpose retains the full caller and selected project IDs before waiting.
  It admits requested groups using that same committed space view, then captures every readable
  child's scheduling inputs, installed cache selection and live row metadata on the existing
  loan. Unknown, foreign, out-of-space or invisible project IDs refuse the complete query as
  `not_found`. Required hidden dependency endpoints also refuse the complete query before private
  capture. Local scheduling and the canonical tree presenter finish after the loan closes.
  Empty admitted projects have `{ kind: 'empty' }`. One unavailable child makes the parent
  `{ kind: 'unavailable' }` while child figures remain individually available. Any child schedule
  error suppresses the parent date span; known effort, status and counts still fold. Otherwise
  dates span the dated children and totals/counts add. Status uses the normal parent fold,
  including unknown empty packages. Parent figures invent no single engine, revision or event
  sequence. The bound Source installs the actual scheduling configuration; an unbound child
  capture throws explicitly. This purpose does not admit optimizer work.
  Belonging: `space_person(space_id, person_id, organization_id, created_*)` and
  `space_team(space_id, service_team_id, organization_id, created_*)`, `POST`/`DELETE
/api/spaces/:id/people/:personId` and `/teams/:teamId`, listed in the space read; no effect
  on access, capacity or scheduling (E1, E31). Rejected: a polymorphic `space_member(kind, id)`
  table (three foreign keys cannot be expressed on one column).
- **E24. The chain is a list.** _Revised 2026-10-25 by Dany: was "the chain and several
  spaces": a project could sit in many spaces, `chain.spaceIds` was the set, the space step
  was inert, and two spaces with different values were to resolve with a named ambiguity
  refusal. With one space or none that rule is moot and gone, and so is the "no home space
  column" rule (`project.space_id` is that column, E23)._ _Revised again 2026-10-25 with
  `wbs-permissions` P14: was "`ScopeChain.spaceIds` keeps its list shape and holds zero or
  one id"._ `ScopeChain.spaceId: string | null` holds the project's one space, null for an
  organization-level project, and `resolveSetting` skips the space level when it is null.
  _Since 2026-10-25 (E42) the chain is a union by level, so an organization or a space with
  no project is a chain of its own._
  Spaces stay flat; nesting is additive later: the slot widens to the space's ancestors,
  nearest first, and the walk gains those levels without changing what it does today. `CONTEXT.md` terms that keep the word in its new sense:
  **Project**, **Project roll-up**, **Project settings**, **All projects**; **Project rank**,
  **Project entry** and **Project timezone** become work package terms; the owner terms go
  (E25).
- **E25. What stays on the work package; no owner.** _Revised 2026-10-25 by Dany: the owner
  concept is dropped on both levels. Was: owner and `restricted` stay on the work package,
  the owner renamed **Work package owner**._ `created_by` stays, as on every other table;
  `restricted` stays on the work package, and edit rights on a restricted package come from
  grants only (`wbs-permissions` P5, P6). Slice 2's rebuild of `work_package` drops
  `owner_id` (E15) after `wbs-permissions`' `add_access_grants` backfill has read it (P6
  writes a `package-manager` grant per owner) and after that change's task 3.3 retires its
  last reader (`canEditProject`); the order is the "Dependency graph" below (E41; was the
  sequence `wbs-permissions` slice 1, this slice 1, `wbs-permissions` 3.3, this slice 2).
  Every other owner reader and the display that replaces it are E40's. Also staying: `work_package_access` (last opened), the
  solution ref, the rank over shared people
  (`work_package_rank`: it orders what books people), the abbreviation of
  `feat/cross-project-dependencies` (addresses `PUNI.080.39` name a work package); that branch
  rebases onto the slice 1 names before it lands and its dependency rows become
  cross-work-package rows inside one project (E2). A project has no owner either (E7).
- **E26. Frozen solver wire v5 is an explicit internal vocabulary exception.**
  _Reconciled 2026-11-09 against d49fdad84 after Astra review:_ cross-project dependencies
  added real wire keys `projectId`, `projects` and `foreignProjectId`; the earlier claim
  that no project id crosses the solver wire is obsolete. Current host/domain/client types
  use work-package terminology. Solver boundary code maps them explicitly to wire v5 keys
  and validates response scope/input/question identity before returning host outcomes.
  Both schema copies v1–v5 remain byte-identical, and Python solver 0.4.0, its package and
  image stay unchanged. Protect only frozen protocol keys in explicit wire types, validators,
  serializers and historical readers; do not exclude whole solver TypeScript modules.

  Canonical host scheduler serialization adopts work-package keys, so scheduler contract
  advances 18 → 19 and current cache identities change. Complete request bytes are not
  unchanged: `contractVersion`, connected `inputHash` and `questionHash` legitimately
  change; ordinary wire fields and numerical scheduling/quantization semantics do not.
  The mechanical pass leaves only the golden corpus manifest and request/response JSON paths outside its map; no neighboring TypeScript helper is excluded. Unchanged Python tests consume the manifest and fixed filenames. This is not an immutable-byte claim for the corpus: explicit owned metadata updates and both consumer suites govern the next step. The current25-file corpus contains no project-named filename or projectId/projects/foreignProjectId key, so controlled future-shaped cases are distinguished from actual current witnesses.

  Corpus contract prefixes become `19+0.4.0`. Old contract-18 cache rows miss before
  current codec decoding, including plans whose input hash happens to remain equal.

  Connected host-shaped persisted/public formats get separate versions: stored stage DTO
  1 → 2, successful durable outcome DTO 2 → 3, boundary certificate DTO 1 → 2, and public
  `wbs-connected-stage` boundary 1 → 2. Stored schedule cache DTO 4 → 5 fences renamed
  `elsewhereHolder.workPackageId`; the result envelope and infeasible DTO remain version1
  because their own fields have not changed. Local, connected-success and certificate
  readers independently prove contract19 misses contract18 rows before decoding, with
  matching input hashes, current generation and healthy current-key controls. Current-contract
  stale DTOs retain their modeled corrupt/throw outcomes. New connected plan export14 carries renamed nested
  `question.stageBytes` and `boundary.canonical` contents as well as renamed top-level
  fields. Supported historical documents/saved evidence validate original bytes/hashes
  before read-time upgrades; stored body/header hashes and historical bytes are never rewritten.

- **E27. Dev cleanup is an operator step, not a migration.** `work-package-cleanup-cli.ts
report|apply <rules.json> --expect-count=N` in be-01: a work package is doomed when its
  owner's `users.username` is one of `claire-qa-22aug`, `planner-qa-0822`, `ada` or matches
  `^claire-reg-`, **or** its name matches `^TASK-\d+\b`, `^New project$` or
  `^resume check \d+$`. _Wording fixed 2026-10-24 after the Fable review (WP-12):_ the table
  is `users` and the column `username`. _Confirmed 2026-10-25 by Dany:_ the owner rule
  reads `work_package.owner_id`, which still exists at that point (slice 2 drops it, E25).
  `New project` is fe-01's placeholder name
  (`PLACEHOLDER_PROJECT_NAME` in `project-page.tsx`) given to every package created from the
  page and never renamed, so the pattern dooms every such untouched package, real or not;
  the runbook says so and Dany reads the list before `apply`. Slice 1's script renames the
  placeholder to `New work package`, so packages created after slice 1 do not match. `report` prints the doomed list (id, name, owner, counts) and the
  survivors; `apply` refuses unless `--expect-count` equals the report's count (a changed
  dataset refuses) and deletes through the existing work-package deletion path, in one
  transaction per work package, after `backup-db-cli.ts`. It runs after slice 1 is deployed
  and before slice 2's window. The survivors' regrouping is a list of `moveWorkPackage` calls
  in the runbook with ids filled in on the day; the four project names come from E5.
- **E28. fe-01.** Words and module names through the script; no URL changes (there is no
  `/projects` URL; the open work package is a remembered preference). Slice 2 adds a project
  group to the picker, a projects page, a required project picker on "New work package" and a
  "New project" dialog that creates the project and its first work package together (E30);
  the picker's entry meta and hover card show the creator (`createdByName`) where they
  showed the owner (E40);
  an organization with no project shows the projects page's empty state with "New project"
  as its action. Slice 3a shows provenance in the settings modal ("inherited from space S",
  "inherited from project X"), one provenance per calendar marker (E43) and a "clear
  override" control, a space settings page, and the
  spaces page lists each space's projects with their work packages, persons and teams, plus
  the organization-level projects (no space) as their own group. _Revised 2026-10-25 by
  Dany; was: the project group, the projects page and project provenance only._
- **E29. The synced specs under `openspec/specs/`** (10 files, 80 lines, and the folder
  `project-assignment-reads`) take the new vocabulary in the slice 1 PR, by hand, with
  `openspec validate --all --json` output recorded in slice 1's `verify.md`; archived changes
  are never edited. This change's delta spec is `work-packages` only. _Revised 2026-10-24
  after the Fable review (WP-8); was: renamed when this change is archived._ Reason for the
  hand sync over `## RENAMED`/`## MODIFIED` blocks, tried on this tree: a probe generated
  RENAMED and MODIFIED blocks for the 23 old-sense requirements of those ten specs (the
  three Nx-sense requirements of `core-lib-extraction` left out) and `openspec validate
wbs-work-packages` refused six of them, because a MODIFIED block cannot rename a
  scenario ("omits scenario(s) the current spec still has"), and seven scenario titles say
  "project" in the old sense; a capability folder (`project-assignment-reads`) and a
  `## Purpose` paragraph have no delta operation at all; and a MODIFIED block replaces the
  whole requirement at archive, so a copy written now would silently revert whatever another
  change syncs into those requirements before archive. The slice 1 PR therefore edits
  `openspec/specs/**` in place (in the script's scope, with the scenario ids allow-listed,
  E11), moves `project-assignment-reads` to `work-package-assignment-reads` with `git mv`,
  and this change's archive syncs only `work-packages`.

### Assumed decisions added after the Fable reviews (2026-10-24)

- **E30. A project is mandatory.** _Revised 2026-10-25 by Dany: there is no default
  project. Was (assumed 2026-10-24, resolving WP-4): every organization has exactly one default
  project, created at organization activation and onboarding and back-filled for every
  organization, empty ones included, marked in an `organization_default_project` table,
  receiving every create and import that names no project, and refusing deletion while it
  held packages or was the only project. Why (Dany): a default project is wrong from the
  domain standpoint; a project needs a scope or mission, and the migration project is a
  one-time landing zone, not a concept._ `POST /api/work-packages` and the import routes
  refuse `422 project_required` when the body has no `projectId` (the contract marks it
  required; its absence answers this named code, not a generic validation error); a foreign
  or missing project answers `404`. Organization activation and onboarding create no
  project, and nothing marks one project as special. fe-01's "New work package" carries a
  required project picker, and a "New project" dialog creates the project and its first work
  package together through `POST /api/projects { name, workPackage: { name } }` in one
  immediate transaction, so a refusal leaves neither (the route shape is assumed,
  overrulable with E30; the creator grants are `wbs-permissions` P6's, written in that same
  transaction with their audit rows by this change's slice 2, E41 and E49). The mcp-01 create
  and import tools take `projectId`; an agent lists projects (`getApiProjects`) first, and
  mcp-01's README says so. The slice-2 back-fill creates one ordinary project named
  "Migrated work packages" only in organizations that hold work packages (E15); it is
  ordinary in every way (E16). Callers updated to name a project, each by a named test
  (tasks 3.3, 3.5, 3.6): fe-01's create (`project-page.tsx`) and import
  (`apps/wbs/fe-01/src/components/wbs/import-with-ai.ts`, `src/lib/wbs-api.ts`), mcp-01's
  create and import tools (`postApiWorkPackages`, `postApiWorkPackagesImport` after slice
  1), and the e2e seeding (`apps/wbs/fe-01/e2e/create-project.ts`), which creates a project
  first. `wbs-permissions` P16 gates creation before this slice 2; its slice 3 check at the
  named project always has a named project now (cross-referenced here, not edited).
- **E31. Persons and teams belong to spaces** (resolves WP-9; moved out of E1). A person or
  team may belong to one or several spaces (new, cheap link). The link carries no authority,
  capacity or scheduling effect (E1); its storage and routes are E23's.
- **E35. There is no persons-team entity** (resolved 2026-10-25 by the planner, not a
  question for Dany). WBS has no team of persons: `/api/teams` are **Service teams**, labels
  on work, and `space_team` links a service team to a space. Dany's "departments and teams"
  are both spaces; a team of people is a space that holds persons.
- **E33. Superseded by `wbs-step-catalogue` SC11–SC13 (Dany, 2026-10-25).** Every step keeps
  its id, only operator-ruled or identical shared codes merge, and merged ids are translated
  on read through `step_identity_history`; stored JSON is never rewritten. Was: the step lift
  rewrites stored JSON once; no alias table (session decision 2026-10-24, on the Fable
  re-check of #714). Slice 3b's migration rewrites step ids in
  `command_journal.payload`/`inverse` and saved-plan input bodies with `json_set`, refusing
  on an unrecognised payload shape naming the row; the permanent `step_lift_alias` table is
  rejected as the compatibility layer the Non-Goals forbid. Detail in E21.
- **E34. Withdrawn.** _Withdrawn 2026-10-25 by Dany with E30's revision: there is no
  default project to choose. Was "the default project is chosen by an explicit route"
  (session decision 2026-10-24, on the Fable re-check of #714):
  `PATCH /api/organization/default-project { projectId }` moved the mark to another project
  of the caller's organization (`404 not_found` otherwise) in one transaction appending a
  `default_project_changed` audit row, with a hand-over to the oldest project as the
  fallback on deleting an empty default, and needed a new `wbs-permissions` matrix row._
  Neither the route, the audit action nor the matrix row exists in this change.
- **E32. The settings catalogue and `resolveSetting`** (resolves WP-9; moved out of E9).
  Settings use a small catalogue (key, value type, overridable-at levels) and pure
  `resolveSetting(scope, key, snapshot)` in `@wbs/domain`, composed over a core-owned snapshot;
  E18 gives the catalogue's entries and storage and
  the shared `ScopeChain` it resolves over.

### Decisions after the Codex review (2026-10-25)

The Codex design review of #723 (F1–F11) led to these planner decisions; Dany overrules any
of them by id. E47, E48 and E49 answer the review's three product-owner questions with
planner assumptions; all three were settled on 2026-10-25 (E48 by Dany's rule, E47 and E49
by adopting the recommendation).

- **E36. The windows are an exception to the additive rule, behind a writer barrier** (F1).
  `AGENTS.md` keeps forward migrations additive so that blue and green can share SQLite in
  the middle of a swap. Slices 1, 2 and 3a break that rule on purpose (Dany's E4 "break
  everything at once" and E14 "the backup is the rollback"), so no process may write while
  their migrations apply, and none may run the previous code afterwards. The barrier is the
  application stopped, and the gate proves it rather than assuming it. On dev, under the
  heavy lock, the window pauses the poller: puni1's crontab line for `poll.sh` is saved and
  removed, so neither the checkout reset nor devsync's `docker restart wbs-dev-src` can start
  a writer. Then it stops `wbs-dev-src`. `assert-rename-window.ts` refuses unless
  full Docker inspection identifies exactly one nonrunning, nonpaused, nonrestarting exited
  container; the backup checkpoint refuses a blocking reader/writer (E37), not an idle connection. Prod is out of scope
  until an activation change defines its own window. The Bun gate reads release state directly;
  it never calls Bash or inherits the historical skeleton override. Every be/gw/fe record,
  missing state directory or unreadable directory blocks the window whatever the report says.
  No window migration ever runs under the blue/green swap.
- **E37. The backup report proves the source, the snapshot and the ledger** (F2).
  `backup-db-cli.ts --report=<file> <snapshot-path>` is a new mode; without the flag the CLI
  prints what it prints today, and the swap's `backup-db` step is unchanged. The new mode
  opens `DB_PATH` and runs `PRAGMA wal_checkpoint(TRUNCATE)`. It refuses unless the pragma
  answers `busy = 0` and the `-wal` file is afterwards absent or empty. This proves
  checkpoint completion, not the absence of idle connections or future writers; E36's
  stopped application, paused poller and held heavy lock remain the process barrier. It hashes the
  main file, takes and verifies the `VACUUM INTO` snapshot (`snapshotDatabase`), and writes
  one JSON object atomically, never over an existing file, with the fields `version` (1),
  `sourcePath`, `sourceSha256`, `sourceBytes`, `snapshotPath`, `snapshotSha256`,
  `snapshotBytes` and `migrations`.
  `migrations` holds `{ name, hash }` pairs, read the way `migrate-status-cli.ts --capture`
  reads them (`captureAppliedMigrationSet`). The snapshot carries its own hash, because
  `VACUUM INTO` writes new bytes, while the source hash is the checkpointed main file's. The
  gate runs `assert-window-cli.ts --report=<file>` (be-01) in a one-off container on the
  same volume, and the CLI refuses, naming the field, when:
  - the report is missing, unreadable or malformed (ArkType at the boundary; an unknown
    `version` counts as malformed);
  - `sourcePath` differs from `DB_PATH`;
  - the source or snapshot `-wal` file is nonempty or nonregular;
  - the live main file's sha256 differs from `sourceSha256`;
  - the live ledger's name and hash set differs from `migrations`;
  - the snapshot is absent, or its sha256 differs from `snapshotSha256`.

  The checkpoint owner settles and closes before the existing VACUUM INTO snapshot owner
  starts. Source bytes/hash/WAL and the complete name/hash ledger are compared again after
  snapshot completion; source and snapshot ledgers must both match. The verifier checks source
  and snapshot WAL before opening the corresponding SQLite file and after readonly observations,
  and never checkpoints either. Version1 source/snapshot wire paths must be absolute. Artifact
  destinations must not overlap either SQLite namespace (main, -wal, -shm, -journal), including
  existing parent aliases. Missing/unreadable source/snapshot acquisition names its report field
  and preserves the native cause.
  Source ledger observations use a specifically named window-only immutable readonly opener,
  with empty/nonregular-WAL guards immediately before acquisition and after close. This lets
  a WAL-header source with absent sidecars be read on readonly media; it never retries a normal
  reader or acquires a creating/writable mode. Snapshot and ordinary/capture readers keep their
  existing recovery behavior. SQLite immutable skips locking/change detection, so it asserts
  E36's independently held process barrier and cannot establish that barrier or replace the
  before/after file/WAL/ledger checks. URI paths use URL encoding, preserving ?, #, % and spaces.
  See [SQLite immutable semantics](https://sqlite.org/uri.html#uriimmutable) and
  [Bun readonly acquisition](https://bun.sh/docs/runtime/sqlite).

  A narrow borrowed applied-identity reader supplies no owner or fabricated deployment identity;
  reports reject absent/empty/malformed ledgers even though empty capture remains valid for
  the older migration-capture protocol.

  In report mode both requested destinations use exclusive publication. A private staging
  directory on the destination filesystem isolates the unchanged snapshot helper's partial
  file; only a successfully settled, verified snapshot is linked without replacement to its
  requested path and its parent synced. Report staging is exclusive, synced, published without
  replacement and parent-synced. An existing or competing destination is never overwritten.
  A report failure retains the verified snapshot. The new wrapper never removes staging
  directories/links or unlinks a report, on success or failure: a pathname can be rebound after
  any identity observation, and ordinary Bun filesystem deletion cannot condition removal on
  that observed inode. Descriptor owners still close each acquired descriptor once and preserve
  paired operation/close failures. Publication is unknown before a final-link attempt until its
  sync/close settles; failures never promise absence. A lower SnapshotCleanupUnknown propagates
  unchanged, with its possibly live staging evidence.
  The operation returns the unchanged report plus separate artifact metadata, and report-mode
  CLI stderr prints that metadata even on success. Stage records describe observed created or
  possibly retained locations (including an acquisition parent when no pathname was returned),
  not current inode ownership or deletion authority. Successful snapshots remain usable.
  Retained staging hard links do not copy DB blocks, but prevent reclamation after a final link
  is deleted; an operator must reconcile and clean them only under exclusive namespace control.
  The eight-field report/stdout and no-flag snapshot protocol remain unchanged. See
  [window operations](../../../docs/runbook-work-package-windows.md).
  No window is invoked after a nonzero backup command, even if an uncertain artifact remains.

  The new gate is import-safe Bun, with required state directory, stopped container, candidate
  image, DB_PATH, snapshot path and report arguments. It does not call Bash or inherit the historical skeleton
  override. The named container's actual DB/report/snapshot mounts are pinned readonly into a
  one-off candidate verifier; the source bind is not copied with --volumes-from. Resolve the
  candidate image to an immutable ID, use /usr/local/bin/bun as entrypoint and
  /app/apps/wbs/be-01 as workdir, and run src/assert-window-cli.ts without the app CMD.
  Select the deepest segment-boundary mount covering each artifact, narrow to its directory
  and deduplicate only identical source coverage. Conflicting overlap, unsupported/file-only
  mounts and destinations equal/below/above protected candidate roots (/app, /usr, /bin, /sbin,
  /lib, /lib64, /etc, /proc, /sys, /dev, /run) refuse. Unknown inspect state/mounts/images/tools
  refuse; stopped state, selected mappings and release records are rechecked after verification.
  Verified source/snapshot paths must equal the explicit arguments. Fake-Docker controls
  prove argv and refusal flow, not a live host/mount/barrier certificate.
  This point-in-time proof does not replace the enduring E36 process barrier.

  SQLite's [checkpoint contract](https://sqlite.org/pragma.html#pragma_wal_checkpoint) does
  not exclude idle connections; its [VACUUM contract](https://sqlite.org/lang_vacuum.html)
  excludes a transaction on the connection performing VACUUM. No nested transaction is added.

  Tests run in task 1.2:
  - the pass case feeds the real CLI's output to the gate; no report is written by hand;
  - a WAL-only write after the report, by a connection with `wal_autocheckpoint = 0` that
    stays open;
  - a write checkpointed after the report;
  - a report that names another database;
  - malformed and unreadable reports;
  - an unreadable state directory beside a valid report, refused by E36's conjunction.

- **E38. Rollback is the snapshot and the previous code; window `down.sql` files refuse**
  (F1). For this change's slice 1, slice 2 and slice 3a non-additive windows in E39, lint
  requires a `down.sql` and each one refuses unconditionally. The separate step-catalogue
  transition follows its later, specific SC14 guarded reversal contract; its runbook rollback
  of record remains the verified snapshot and matching previous code. It uses a `CHECK (violations = 0)` guard on a temporary table (the
  `20260927170000_add_step_allowance` device), and its comment names the restore step. A
  partial reversal would be a second rollback path that no rehearsal covers. Slice 3a's
  could not reverse the overrides it creates anyway. If a window migration ever reached the
  swap, its abort would hit that refusal and report loudly with the pinned manual command,
  which is the intended failure. For a combined permissions transition, the following
  old-code restore is allowed only under the supported permissions 6.4f recovery owner
  before possible upgraded-writer exposure. Possible or unknown exposure/retirement does
  not permit automatic old-role-authorizer restoration; retain recovery-required state.
  Rollback on dev, when that recovery is admitted, runs in this order:
  1. Keep the poller paused and `wbs-dev-src` stopped, so the new code cannot restart and
     migrate again, and the old code cannot start against the new schema.
  2. Run `restore-db-cli.ts <snapshot>` from a one-off container. It moves `wbs.db`, `-wal`
     and `-shm` aside and verifies the copy.
  3. Reset the host checkout to the window's parent commit, and merge a revert of the slice
     on `main` (the poller would otherwise reset dev to the slice).
  4. Start `wbs-dev-src`. `/health` must show the parent commit, and the ledger must equal
     the report's `migrations`.
  5. Resume the poller only once `origin/main` is the revert.

  Each window's runbook section is rehearsed before the real window, on a copy of the dev
  database with non-default settings: a work package timezone override, PERT weights, a
  budget factor, a calendar marker and a restricted package. The rehearsal deploys the
  slice, injects a failed `/health` (be-01 started with a `DB_PATH` it refuses), runs the
  rollback, and proves that the restored file's sha256 equals the snapshot's and that every
  work package reads its pre-window values. `verify.md` records it.

- **E39. Every window migration and its waiver** (F3). The
  `-- migration-lint: compatible-table-rebuild` marker says that the outgoing colour can
  still read the table. These migrations make no such claim, so none carries the marker;
  each keeps the migrator's `-- foreign-keys-off-rebuild` marker and has an explicit
  `WAIVERS` entry whose gate is `bin/assert-rename-window.ts`. `ALTER TABLE … RENAME TO`,
  `DROP INDEX` and `DROP TRIGGER` are not on the lint's forbidden list.

  | Slice | Folder                                             | Forbidden statements                                                                                | Waiver labels                                 | `down.sql`                                                      |
  | ----- | -------------------------------------------------- | --------------------------------------------------------------------------------------------------- | --------------------------------------------- | --------------------------------------------------------------- |
  | 1     | `20261110100000_rename_project_to_work_package`    | 28 `RENAME COLUMN`; `DROP TABLE organization_audit` (CHECK rebuild)                                 | `ALTER TABLE ... RENAME COLUMN`, `DROP TABLE` | refuses (E38)                                                   |
  | 2     | `20261110110000_add_project`                       | `DROP TABLE work_package` (rebuild: `owner_id` out, `project_id NOT NULL` in)                       | `DROP TABLE`                                  | refuses (E38)                                                   |
  | 2     | `20261110110100_widen_organization_audit_projects` | `DROP TABLE organization_audit`, in the compatible rebuild form: it only widens a CHECK             | none; the exemption holds                     | refuses while a new-vocabulary row exists (the `widen_*` shape) |
  | 3a    | `20261110120000_add_setting_value`                 | `DROP TABLE work_package` (five columns out), `DROP TABLE calendar_marker` (re-scoped)              | `DROP TABLE`                                  | refuses (E38)                                                   |
  | 3a    | `20261110120100_space_holds_projects_people_teams` | `DROP TABLE project` (rebuild adding `space_id`, `space_position`), `DROP TABLE space_work_package` | `DROP TABLE`                                  | refuses (E38)                                                   |
  | 3b    | `<merge-date>100000_lift_steps_to_project`         | blocked (E21); listed when `wbs-step-catalogue` lands                                               | —                                             | —                                                               |

  These exact task 1.2 fixture/waiver reservations create no semantic migration. At actual
  materialization, recheck current applied ordering and the real merge date (E10); a required
  stamp change updates the exact waiver/fixture and repeats its proofs, never a suffix wildcard.
  Compatible audit widening has no waiver, and the step lift stays deferred. Full SQL-shape
  fixtures preserve current complete DDL/constraints and planned rebuild/backfill/audit/index/
  trigger operations; they prove lint classification, not migration execution or a live window.

  `migration-lint.test.ts` gains one fixture per folder, each with that migration's
  complete planned statement shape. Each fixture passes with its waiver and gate script
  present, and is refused once the waiver entry is removed. Each of the two-drop shapes is
  also refused when the compatible-rebuild marker replaces its waiver, because the
  exemption requires exactly one dropped table, equal to the `_NEW` target
  (`compatibleRebuildTarget` in `migration-lint.ts`).

- **E40. The owner leaves every surface in slice 2** (F4). The owner readers on `main`:
  - storage and store: `work_package.owner_id` (dropped, E15), and in
    `store-sqlite/src/project.ts` the `ownerId` select, the `users` join that produces
    `ownerName`, and the `restricted, ownerId` read behind `canEditProject`;
  - ports: `Project.ownerId` and the list entry's `ownerName`
    (`core/src/ports/project-values.ts`); `ProjectResource.create(name, ownerId)` and plan
    import's `ownerId: actorId`, which now pass the actor as `createdBy`;
  - contracts: `ownerId` in `project-response.ts`, the required `ownerName` in
    `project-shapes.ts`' list metadata, and `ownerName` on `space-shapes.ts`' space rows;
  - domain: `canEditProject` in `project-ownership.ts`, which `wbs-permissions` 3.3 removes;
  - saved plans: `CanonicalProject.ownerId` in `canonical-plan-input.ts`, the matching reads
    in `saved-plan-input.ts` and `saved-plan-capture-values.ts`, and the field category
    `ownerId: 'ownership'` in `diff-plans.ts`;
  - fe-01: `project-picker.ts`' entry meta, `(<created> · <ownerName>)`, its hover card's
    ownership row, and the test fixtures `testing/views.ts`, `testing/refusing-api.ts` and
    `e2e/spaces-stub.ts`.

  Owner retirement also removes live `SavedPlanPrincipals.workPackageOwnerId` and its
  SQLite/memory projections. No current permission comes from package owner/creator metadata.
  Explicit preactivation saved-plan rename/delete remains usable only by the saved plan's
  nonnull author, `saved_plan.created_by_id` (`createdById`), never the package's
  `created_by`, a display name or retired document/canonical owner. A null saved-plan author
  grants no legacy identity right. This supersedes the earlier saved-plans creator-or-owner
  requirement/design A-8 for current ownerless packages without rewriting that historical
  design or its recorded Proof history. Scoped touch keeps exactly current readable-package
  admission and `package.write`, plus saved-plan authorship or effective
  `package.manage_settings`, rechecked in the same writer; authorship bypasses neither write
  permission nor current membership/credential restrictions. Authorized rename/delete remains
  header-only, so corrupt stored bodies need not decode before maintenance. Legacy touch
  retains explicit actor/context before queueing; the actual touch owner rereads the current
  activation marker and `saved_plan.created_by_id` before changing the header. Only current
  preactivation and that same nonnull author admit the act. Queued activation or author
  changes refuse with no effects. A separate Resource principals read or another request
  resolution does not substitute for these owner-time checks. Existing `snapshot_busy`
  handling and the scoped path remain unchanged.

  Existing current packages under explicit preactivation legacy admission retain ordinary
  authenticated/write-scope edits only while unrestricted. Restricted packages refuse the
  existing modeled forbidden outcome, even for their creator or former owner. No package
  owner/creator or historical document field grants legacy ordinary edit authority. Scoped
  paths retain current membership, credential caps and actual package permissions including
  P5. Admitted creation/import remains separate and may create a restricted package; later
  legacy ordinary edits still refuse. Reads/navigation and the separately specified saved-plan
  author-only header maintenance rule stay unchanged. Expected legacy access does not replace
  the actual owner's current activation decision. The domain predicate is
  `canEditLegacyWorkPackage({ restricted })`; `LEGACY_EDIT_ADMISSION` replaces the
  retired creator-named injection without changing scoped granted admissions.

  Full memory sources model explicit activation as real source-owned state staged with their
  other state, read inside the same creation/import/touch owner. A legacy organization flag
  identifies the mapping destination, not preactivation authority. Caller booleans, environment
  flags, legacy-organization presence and missing-state defaults cannot supply current mode;
  missing modeled activation throws. Isolated old `inMemoryStores` fixture admission does not
  establish full-source current-mode parity.

  Wherever a name is shown, `createdByName` replaces `ownerName`. It is the `users.username`
  behind `work_package.created_by`. The slice 2 rebuild copies the owner into a null
  `created_by` and makes the column `NOT NULL`, and a missing user row throws, as the
  `ownerName` join does today. The hover card's row reads "created by". Actual published
  documents13/14 embed the required `ownerId` through `documentWorkPackage`. Freeze their
  complete owner-bearing schema closure independently of current live responses. Slice2 writes
  ordinary15/connected16 without owner, with mandatory `workPackage.projectId` and informational
  `project: { id, name }`. Every supported export mode, including explicit pre-activation
  legacy and scoped isolated/shared/connected, captures the package, tree, parent and document
  facts in one source-owned observation and requires their parent identities to agree. Legacy
  capture validates actual mapped organization/parent ownership without inventing scoped
  human authority. The durable pre_activation marker establishes this mode, including for
  packages mapped to nonlegacy organizations; organization.legacy remains birth metadata,
  never an additional legacy read-admission condition. A required purpose-specific `PlanExportReader` reaches the route and
  `WorkItemService.exportWithin`; ordinary `stores.livePlans` remains optional. SQLite reuses
  its configured snapshot reader; memory captures its actual detached committed state. Pure
  serializers receive required project metadata; independent asynchronous exporter reads and
  the route's later package/tree fallback retire. Scoped export checks actual `package.read`
  on the target in that observation before topology/capture, using the current interim
  organization/leaf grant chain. Complete shared/connected export additionally requires every
  retained chain/component member readable by the same principal in that observation. This
  conservative closed-success rule intentionally refuses some shared captures whose member
  contributes no final holder label; it avoids inventing an emitted-fact filtering framework.
  Any invisible required member returns the same opaque not_found without IDs, counts or
  permission detail. Never trim evidence, rewrite retained stage bytes or reschedule a reduced
  component. Legacy export and general read/scheduler behavior remain separate. Memory uses
  its actual finite built-in role/grant state, not creator/member-only admission or a fake
  global decision port; selected unsupported custom/group state and corrupt roles throw.
  Current ownerless capture/input12 integration
  precedes or co-lands with this all-mode capture. The importer explicitly retains13/14 when
  current constants advance; only12/14/16 admit connected external endpoints at this slice.
  Full exports carry the parent metadata; writable import projections need not supply read-only
  response metadata. The outer import body's parent alone selects the destination (E44).

  Saved plans: slice2 writes current input12, and slice3a takes13. Freeze actual input11
  grammar and semantic validation independently of current write types. Fresh12 removes
  `ownerId` and requires nonempty captured `workPackage.projectId`; creator audit metadata
  does not enter canonical authored facts. Original byte/hash/header/schedule-link validation
  precedes a detached internal comparison view. Supported original1–11 have unrecorded parent
  evidence; original12 has recorded parent evidence. No historical parent or creator is read
  from live state, and an old body without parent evidence cannot be serialized as raw12.
  Explicit historical10→11 rename decoding remains separate from this comparison projection.
  Frozen owner-bearing document13/14 and input1–11 validation, original bytes/hashes and
  recorded Proof history remain unchanged. Their owner is historical comparison evidence
  only, never live authority or an owner-to-createdBy compatibility alias. Current fixture
  authorization successors are explicit; original migration/codec fixtures stay exact.

  The comparison view retains an actually captured old owner as `retired: { ownerId }`,
  including recorded null, and compares it only when both sides carry it under
  `retired-field`. One-sided retirement reports no owner change. Parent identities compare
  only when both sides recorded them; differing recorded parents report `reparented` at
  `workPackage.projectId`. Unrecorded-versus-recorded parent is provenance uncertainty,
  not an inferred move or equality of original bytes. Each comparison side exposes required
  recorded/unrecorded parent evidence separately from dependency provenance, even when the
  planning diff is empty. Pre10 dependency-history uncertainty remains independent. All
  other authored facts stay in the generic walk, including
  assignments, person teams, team services, work item teams and services under `ownership`.
  Tests:
  - original11 and a fresh12 capture with unchanged authored facts compare without a
    fabricated owner/parent change, preserving original identities and parent provenance;
  - two pre-retirement bodies with different captured owners report `retired-field`;
  - one-sided retirement reports no owner difference; two recorded different parents report
    `reparented`, while an unrecorded parent is never fabricated from today's rows;
  - original13/14 documents retain owner-bearing validation and bytes; new15/16 require
    coherent captured parent metadata and contain no owner.

  Negatives, each watched: dropping retained owner evidence makes the two-owner case report
  nothing; dropping the one-side rule invents an owner change; bypassing required current
  parent or original integrity validation admits its named negative. No proof is inferred
  from these planned tests.

- **E41. Landing order is a graph; the combined create writes its grants and audit rows in
  one transaction** (F5). The graph is the "Dependency graph" section below. The combined
  create belongs to this change's slice 2, not to `wbs-permissions` 3.4.
  `POST /api/projects { name, workPackage? }` writes, in one immediate transaction under the
  write coordinator:
  - the project;
  - the work package, when the body names one;
  - a `project-manager` grant at the project for the creator (origin `creation`);
  - with a work package, a `package-manager` grant at it for the creator (origin `creation`);
  - the audit rows `project_created` and one `access_granted` per grant.

  The transaction needs `wbs-permissions` 1.4 (the grant store) and 4.1
  (`widen_organization_audit_access`, which admits `access_granted`) applied first, and the
  graph orders them so. A failed insert rolls everything back. Tests:
  - an injected failure of each insert (the project, the package, each grant, each audit
    row) leaves no project, package, grant or audit row behind;
  - after a successful create, the creator, an `org-admin`, restricts the new package and
    can still write it through the `package-manager` grant (`wbs-permissions` 3.3's
    evaluator), while another `org-admin` cannot.

  Interim authority, from this slice 2 until `wbs-permissions` 3.4: project writes and
  `moveWorkPackage` need `organization.create_project` at the organization (today's admin);
  `moveWorkPackage` additionally needs current `package.write` on W, including an actual
  reaching grant when W is restricted (E17). Create and import follow P16; every member reads projects through the backfilled
  organization-scope rows. Slice 2 writes the creator's `project-manager` grant, and 3.4 is
  where it is first consulted. Before projects exist, `wbs-permissions` 3.1 to 3.3 address a
  work package through `InterimPackageChain` (organization and work package ids only,
  permissions P13), which 3.4 removes.

- **E42. `ScopeChain` is a union that ends at its own level** (F6). It is discriminated by
  `level`:
  - `{ level: 'organization'; organizationId }`;
  - `{ level: 'space'; organizationId; spaceId }`;
  - `{ level: 'project'; organizationId; spaceId: string | null; projectId }`;
  - `{ level: 'work_package'; organizationId; spaceId: string | null; projectId; workPackageId }`.

  `wbs-permissions` P13 defines it. `resolveSetting(chain, key, snapshot)` walks upward from the
  chain's own level and skips a null space. `GET /api/organization/settings` builds an
  organization chain and `GET /api/spaces/:id/settings` a space chain, so an empty
  organization and an empty space resolve without any project (their scenarios are in the
  spec), with no fabricated id and no cast.

- **E43. Each catalogue entry names its resolution and its storage** (F7). Entries gain
  `resolution: 'nearest' | 'additive'` and `storage: 'setting_value' | 'calendar_marker'`.
  - Nearest keys (`timezone`, `pertWeights`, `allowedWorkItemTypes`, `budgetFactor`) have one
    value and one provenance, live in `setting_value`, and `null` clears that level's row.
  - The one additive key, `calendarMarkers`, is the union over every level of the chain;
    each marker reads as `{ marker, provenance }`. It lives only in `calendar_marker`, and the
    `setting_value` write path refuses an additive key, which a test proves.
  - Marker writes at any level are
    `PATCH …/settings { calendarMarkers: { add?: Marker[]; remove?: string[] } }`. `remove`
    names only that level's own markers (a marker of another level answers
    `404 not_found`), and `calendarMarkers: null` deletes that level's own markers. Neither
    touches an inherited marker. The work package's existing marker routes keep writing the
    same rows, and no endpoint is added.
  - Plan documents17/18 export the union with provenance. Import writes only the markers whose
    provenance is `work_package` into the new package, as with every other setting (E18).
  - Trusted state is never read as "no override": a stored `value_json` that fails its key's
    type, an unknown key in `setting_value`, or a scope row naming a missing entity throws,
    naming the row.
- **E44. The import request is an envelope** (F8). `POST /api/work-packages/import` takes
  `{ projectId: string, document: unknown }`. The document classifier runs on `document`
  only, and the document's own `project` (v15/16 and later) is informational. The create and
  import routes share the parent boundary classifier, `classifyParentBodyFailure` in
  `work-package-parent.ts`; generic PATCH/retry classification stays separate:
  - a structural failure whose only issue is a missing or `null` `projectId` answers
    `422 project_required`;
  - any other structural failure, a non-string or malformed id included, answers
    `422 invalid_body`;
  - a well-formed id that names no project of the caller's organization, foreign or
    nonexistent, answers `404 not_found` with the absent-id body.

  Every current create/import API, including an explicitly legacy internal call, requires a
  supplied nonempty parent ID. The actual queued owner revalidates admission and resolves
  that parent in the current scoped organization or, before activation, in the actual legacy
  organization whose bridge maps the package. Missing and foreign parents have the same
  not-found outcome; missing/malformed trusted marker or legacy organization throws. A stale
  legacy expectation cannot bypass activation. Explicit preactivation package/import
  admission stays usable; activated unbound and preactivation delegation refusals stay as
  before. No first, migrated, automatic or document-derived parent is selected. Internal and
  memory callers seed real organization/project identities and pass the parent explicitly;
  an organization with no project cannot create a package until an explicit parent exists.
  This grants no legacy engagement-project CRUD and changes no scoped grant/credential rule.

  Proof: mutating the classifier so that the missing case falls through to `invalid_body`
  must fail the mounted HTTP test of that case (watched). This replaces task 3.3's earlier
  fault, "remove the check and see a `500` from `NOT NULL`", which cannot happen once the
  contract requires the field. mcp-01's low-level `Server` passes arguments through without
  validating them (`server.ts`), so the missing case also runs through the MCP transport (an
  in-memory client against a mounted be-01). There it answers a tool error naming
  `project_required` and creates nothing.

- **E45. The move: current boundary and deferred policies** (F9). After actual caller/context
  admission, resolve organization-scoped W and its current package.read visibility first:
  missing or unreadable W answers identical `404 not_found`. Next resolve the requested
  destination by ID and actual organization: missing or foreign destination answers that
  same404. Only then check current `organization.create_project`, followed by
  `package.write` on W, using the unchanged resolved principal and credential intersection.
  Permission refusal precedes dependency or other content details. Resolve W's actual
  current parent/map inside this same owner; missing or malformed trusted state throws.
  The store keeps `cross_organization` and the independent trigger pair (E15); this
  internal refusal remains unreachable through the prior scoped HTTP lookup.

  An authorized same-parent move answers200 with current revisions and performs no write
  or audit. A real move increments W's own revision and each distinct source/destination
  project's revision exactly once, with one retained instant; validate revisions/overflow
  before mutation. Preserve package identity, creation metadata, direct grants, steps,
  addresses and historical journal/saved/receipt bytes. Success is explicitly
  `{ workPackageId, projectId, revision, sourceProject: { id, revision }, targetProject: { id, revision } }`;
  these are committed revisions, unchanged for the authorized no-op. The real move appends
  one `work_package_moved` audit with subject kind `project`, destination subjectId, and
  flat detail `workPackageId`, `fromProjectId`, `toProjectId`, `workPackageRevision`,
  `sourceProjectRevision`, `targetProjectRevision`. Actor/organization come from actual
  resolved access; no names or credentials enter detail. The package/project updates,
  validated reply and audit settle in one owner; failure rolls all back, preserving any
  original/rollback failure pair rather than normalizing it into a modeled refusal.

  Cross-work-package dependencies are now real current state: this slice checks every
  incident typed relationship in both directions for a genuine move, projecting W's parent
  to the destination while keeping each counterpart's actual parent. An edge whose endpoints
  would differ refuses `409 dependency_crosses_project { dependencyIds }`; IDs are unique
  and deterministic UTF-8/BINARY order, without remote names/endpoints. Local edges and an
  edge whose counterpart is already in the destination do not block; authored held edges
  still count, and unreadability of a counterpart does not drop an incident blocker after
  W's visibility and both permissions passed. Missing/malformed counterpart parent or
  ownership evidence throws. The old conditional dependency deferral is fulfilled; neither
  the historical branch nor a fixture flag proves this move check. This is not a global ban
  on dependency creation across projects. Step-code matching/re-keying remain with
  `wbs-step-catalogue` (E21); settings/type allow-list policy starts only in its actual
  persistence/resolution slice, including slice3a's `409 type_not_allowed_in_project`.

- **E46. The kept space is a total order** (F10). For each pair of a project P and a space S
  in which any of P's work packages sits in `space_work_package`, the candidate position is
  the lowest `position` among P's packages in S; several packages of P in S make one
  candidate. P keeps the first of its candidates ordered by (candidate position,
  `space.created_at`, `space.id`). A project with no candidate gets `space_id` null. Within
  each space, the kept projects are renumbered `space_position = rank × POSITION_STEP` (the
  step `place-sibling.ts` appends with), with the 1-based rank ordered by (candidate
  position, `project.created_at`, `project.id`), so equal positions and equal timestamps
  still order. `space_project_dropped` holds one row per pair that was not kept, and its
  `position` is that pair's candidate position, the original value from before the
  renumbering. A guard refuses unless the dropped rows plus the kept projects equal the
  distinct pairs. The spec's scenarios cover several packages per pair, equal positions
  across spaces, equal positions and timestamps within one space, a project with no
  memberships, the renumbering and the report's completeness.
- **E47. Settled 2026-10-25 by adopting the recommendation (review Q1): the migration chooses the kept space by itself.** E46's
  order decides without a mapping file, so slice 3a's migration stays runnable unattended.
  `space_project_dropped`, printed in `verify.md`, lets Dany re-home a project by hand
  afterwards (remove it from its space, then `POST /api/spaces/:id/projects`). Rejected
  alternative: stopping the migration until an explicit mapping is supplied.
- **E48. Settled by Dany 2026-10-25 (review Q2): inherited changes apply at once; a change that would break existing work lists what breaks, and is refused until that is cleared.** Resolution happens at read and nothing is cached. So a settings write at the organization, a space or a project, a project entering or leaving a space, and a space deletion each change every resolved value beneath them immediately. After the commit, each affected work package gets `work_package_settings_changed` and the optimizer's ordinary re-plan trigger. Saved plans keep their captured inputs and show the new values as `settings` differences on compare. Any of those writes that would leave a work item carrying a type outside its work package's resolved `allowedWorkItemTypes` is refused with `409 types_in_use { count, workItems }` and changes nothing: `workItems` lists each such work item (`id`, `name`, `typeId`, `workPackageId`, `projectId`), the first 200 by project, package and rank, with `count` the total, so a person or an agent sees exactly what to re-type and where. Dany (2026-10-25): "if changing configs breaks smth - must list what will be broken before change can happen". Preview: every one of those writes accepts `dryRun: true` in its body; it runs the same code in a transaction that is rolled back and answers `200 { wouldRefuse: 'types_in_use', count, workItems }` or `200 { wouldRefuse: null, affectedWorkPackages }` (the packages that would receive `work_package_settings_changed`), under the same permission as the write and never writing or announcing. The later Step Catalogue move-preview contract keeps the move's own `409 type_not_allowed_in_project { typeIds }` on preview and apply. Nothing is grandfathered. Rejected: a separate preview route per write (two code paths whose answers can drift) and a count-only refusal (the caller must hunt for the items).
- **E49. Settled 2026-10-25 by adopting the recommendation (review Q3): the combined create succeeds only as a whole.** The
  create succeeds only when the project, the package, both creator grants and their audit
  rows commit together (E41); otherwise nothing is written. Where the owner was displayed,
  the creator is shown (`createdByName`, E40).

- **E50. Ordinary browser evidence uses an explicit current-organization fixture cohort.**
  The real cohort uses native registration/login (the issued body token is explicitly
  bridged into the hardened access cookie), actual membership plus direct organization
  grants, verified organization selection and an API-created explicit parent. This bridge
  does not prove GUI cookie issuance. UI creation/import selects that captured parent after
  navigation; raw helper writes carry it and the actual expected-organization header,
  preserving declared protected dependency-client semantics. No first/default parent,
  fake Project success, auth bypass or automatic re-login after refusal is permitted.

  Compose the real GW cookie/origin/selection access checks and the same actual optimizer
  launcher/runtime-version/spawner settings and `superviseBe` lifecycle as main, including
  required HOSTNAME and solver socket/configuration. Required missing runtime dependencies
  visibly refuse the affected cohort; an optimizer-free boot or checkbox alone is not its
  optimizer proof. One exclusive fresh private run store retains its owner identity through
  controlled restart with identical complete MCP/browser/solver settings; an arbitrary
  existing path is not resume authority. The BE may listen for native bootstrap, but run
  readiness follows actual account/grant/activation/store verification. Preserve primary
  and cleanup failures; close actual resources once, and remove only owned nodes after
  known settlement. Failed/unknown shutdown retains evidence, not recursive deletion.

  Publish private cookie state then exclusive metadata last, bound to the actual run/store,
  origin/endpoints and exact state path after login/selection/parent readback. Discovery
  `--list` performs no login/state read/server startup; actual workers reject absent,
  malformed/stale/mismatched state before mutation. Manual contexts explicitly inherit
  required state/baseURL; destructive logout cases obtain independent native credentials
  from empty jars before authenticated navigation and never revoke shared bootstrap state.
  Keep explicit legacy quiet-load/refusal/layout and dedicated organization/dependency
  profiles separate. Activated measure fixtures retain real organization discovery and
  alter only their intended measure surface. Newly observed known-unavailable Project
  discovery needs an owning state-boundary regression/correction, not warning suppression.
  Keep declared budgets, workers1/retries0 and Performance120s with its1200-cell bound and
  unchanged row/step/measurement denominator. This disposable fixture activation proves no
  operational activation, installed runtime, whole-suite readiness or parent-task closure.

## Dependency graph

Each row lands as its own PR and merges only after every row it depends on has merged on
`main` and, where that row has a window, after the window has run on dev. "P" is
`wbs-permissions`; the other rows are this change's tasks. _Added 2026-10-25 after the Codex
review (F5), E41._

| Task                                                                                                                         | Depends on                                   |
| ---------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------- |
| P 1.1–1.4: grant tables, the catalogue's 22 permissions, `ScopeChain` and `InterimPackageChain`, decisions port, grant store | —                                            |
| P 2.1–2.3 and 2.4a: current write grants and transaction-local security; used compatibility helpers retained                 | P 1                                          |
| P 4.1: audit widening in current project vocabulary and deferred atomic grant-store/operator audit writes                    | P 1                                          |
| P 2.5: membership and audited initial grants                                                                                 | P 2.4a, P 4.1                                |
| P 2.4b: remaining direct role authority, compatibility fields and helpers removed                                            | P 2.5 and all remaining role-reader families |
| 1.1–1.9: the rename and its window                                                                                           | P 2 (E11's new-sense identifiers)            |
| P 3.1: the 404 rule                                                                                                          | P 2, 1.9                                     |
| P 3.3: restricted packages, package creator grants, `canEditProject` retired                                                 | P 3.1, P 4.1                                 |
| 2.1–2.3: dev cleanup                                                                                                         | 1.9                                          |
| 3.1–3.8: the project entity, the combined create with its grants and audit rows, the owner removal, its window               | P 1.4, P 3.3, P 4.1, 2.3                     |
| P 3.2, P 3.4: listing and project rules; `ProjectChain` replaces `InterimPackageChain`                                       | 3.8                                          |
| 4.1–4.9: settings, markers and spaces, and their window                                                                      | 3.8, P 3.4                                   |
| P 4.2 onward                                                                                                                 | as `wbs-permissions`' tasks order them       |
| 5.1–5.4: steps                                                                                                               | `wbs-step-catalogue`                         |

The 2026-11-09 implementation review resolved the old 2.5→rename→4.1→2.5 cycle by
landing the additive audit foundation before membership rewiring. Task 1.3's audit rebuild
must retain all `access_*` and membership audit actions/subjects/indexes from that
foundation while changing only the old project vocabulary. No grant is committed
without its required audit to satisfy ordering. The security-first/final-cleanup split
of 2.4 retains compatibility helpers only until their actual callers are converted.

## Rename inventory (a)

`git grep -c -i -E '\bprojects?\b'` on `main` at `1de277850`, summed per surface; "Nx-ish"
is the share of those lines that mention Nx vocabulary (`nx run`, `project.json`,
`projectType`, `affected`, project graph) and is excluded by the allow-list (E11).

| Surface                                           | Files |  Lines | Treatment in slice 1                                                                    |
| ------------------------------------------------- | ----: | -----: | --------------------------------------------------------------------------------------- |
| be-01 migrations (`apps/wbs/be-01/drizzle`)       |    73 |    236 | untouched history; one new migration renames the live schema                            |
| store-sqlite                                      |   172 |  2,401 | script                                                                                  |
| store-memory                                      |    30 |    463 | script                                                                                  |
| conformance                                       |    35 |    330 | script                                                                                  |
| core                                              |   261 |  3,009 | script; `module/project` → `module/work-package` (indexed README)                       |
| contracts                                         |    63 |    356 | script; 33 + 1 paths, 40 operationIds, document and saved-plan shapes, versions         |
| domain + validation                               |    92 |    445 | script; `CanonicalProject`, roll-up, contract versions                                  |
| realtime adapter + other adapters                 |    22 |     37 | script; the solver wire is untouched (E26)                                              |
| be-01 `src` and tests                             |   186 |  4,108 | script                                                                                  |
| gw-01                                             |    26 |    237 | script; `work-package:<id>`                                                             |
| mcp-01                                            |    15 |     77 | script; tool names follow operationIds; its own store names no project                  |
| fe-01                                             |   341 |  3,319 | script; `modules/project` → `modules/work-package` (indexed README), stream, preference |
| twilight-structure                                |   106 |    833 | Navigator only (reader, JSDoc, README, a v12 fixture); the rest is Nx-ish               |
| libs/shared + libs/website                        |    26 |     66 | hand check; expected Nx-ish or unrelated                                                |
| tools, deploy, infra, ops, bin                    |   134 |  1,204 | 536 Nx-ish; the rest hand-checked (devsync, smoke, fleet manifests)                     |
| docs                                              |   230 |  5,585 | 573 Nx-ish; current docs by script, dated records excluded (E11)                        |
| `CONTEXT.md` and root `*.md`                      |     6 |    152 | hand (terms, E24); `LLM_README.md` tables line                                          |
| openspec/specs                                    |    10 |     80 | by hand in the slice 1 PR (E29)                                                         |
| openspec/changes (non-archive)                    | 1,429 |  8,537 | untouched (history)                                                                     |
| openspec/changes/archive                          |   369 |  2,039 | untouched                                                                               |
| **Code surfaces the script rewrites** (rows 2–12) | 1,243 | 14,782 |                                                                                         |
| **Whole tree**                                    | 3,701 | 33,804 |                                                                                         |

Case-sensitive identifier families outside the archive: `projectId` 935 files / 11,263
lines; `project_id` 210 / 1,043; `Project` 324 / 842; `projects` 1,211 / 6,213. The live
schema: 9 `project*` tables, 20 `project_id` columns, 25 indexes, 10 triggers (at
`1de277850`; at `0b1dddaa0`: 9 tables, 19 columns, 25 indexes, 9 triggers by name and 16 by
body, WP-6). The per-surface table above was not re-summed at `0b1dddaa0`; it is indicative,
and `report` re-derives it on the slice 1 branch.

Live callers of `/api/projects` outside `apps/wbs`: twilight-navigator (`receipt-to-commands.ts`
JSDoc, `README.md`), the wbs-dev MCP client (tool names), puni-plan's `ui-review` capture
script text. This is a dated lexical survey, not a complete consumer frontier: current Dash claim/runtime/preparation SDK callers and retained artifact readers depend on renamed WBS contracts even where no literal route is present. Burokrat's Nx identifiers remain unrelated.

## Document and saved-plan bumps (b)

- Published ordinary11 and connected12 are historical formats. Slice1 writes ordinary13
  and connected14 with workPackage/workPackageId names. The classifier reads explicit1–14;
  version15+ refuses before field validation. Only12 and14 permit external endpoints and
  mappings. Published12 leaves validate projectId/display.projectName before explicit
  projection; mixed spellings refuse. Read-only connected history remains discarded on
  import. Resources and measures stay pinned to their original thresholds10 and11.
- Frozen strict11/10 factories preserve the published response schemas without eager
  contracts-boot compilation; Navigator7–11 uses frozen11. Its13/14 support remains task1.7.
- Freeze the complete published owner-bearing13/14 closure. Slice2 writes ordinary15/connected16
  with ownerless parent-bearing work packages and coherent captured engagement metadata,
  informational on import. Retain explicit historical13/14 classification; connected formats
  become12/14/16. Writable imports still use the outer required parent.
- Reserve ordinary17/connected18 for slice3a settings provenance; import writes only own
  overrides and preserves inherited values. Later allocations depend on actual shape.
- Saved inputs: legacy base9 and published dependencyHistory body10 remain frozen; freeze
  renamed input11 before slice2 writes12 (owner removed and captured parent required, E40)
  and slice3a writes13 (resolved settings). Original body/header/link hashes validate before
  internal comparison projection and stay unchanged. Old unrecorded parents are not raw12.
- Saved schedules: the actual engine→body serializer emits plain1 with slices.boundBy:projectStart and elsewhereHolder.projectId, so this rename changes its serialized shape. Connected2 is already published and also contains old owner fields. Allocate current plain3 and connected4; freeze original1/2 readers/bytes/hashes, with separate1→3 and2→4 projections. Only owned boundBy/holder and connected-evidence names change; numerical timing, calendar projection, ordering and algorithm identity stay unchanged. Do not route connected2 through the plain3 decoder or reuse2 for a new plain format. This allocation is separate from input11, document13/14 and scheduler19.

## Slice 1 migration and deploy (c)

E13, E14 and E36–E39. Blue/green is not used for any window migration: each slice is one
commit, one window, one backup. Migration lint keeps refusing every other rename; each
waiver names its folder and requires the gate script to exist, and the gate refuses unless
the window is proven: no prod release recorded, the application stopped, and a backup
report whose source hash, snapshot hash and migration ledger match the live database.
_Revised 2026-10-25 after the Codex review (F1, F2); was "no prod release, or a fresh
verified backup"._

## Slice 2: the project entity (d)

E15–E17, E25, E30. Every work package is created inside a named project (`422 project_required`
otherwise); reads of a work package carry `projectId`; the project read lists entries;
`work_package.owner_id` goes; nothing about who may see which project changes (E7).

## Settings inheritance (E9) and what moves up

E18–E22, E32. Slice 2 moves only ownership; slice 3a brings the catalogue, `setting_value`,
`resolveSetting` over organization → space → project → work package, provenance on every
settings read, the budget factor lifted to the project, the marker scope and the work item
type allow-list. The settled [`wbs-step-catalogue`](../wbs-step-catalogue/design.md) design
replaces slice 3b and owns its separate migration and window; the original E21 deferral
is historical.

## Spaces (e)

E23–E24, E31. A space is an organizational unit (department or team): a project sits in one
space or none, persons and teams belong to spaces, and a space carries settings its projects
resolve (E18). Spaces stay flat.

## What breaks (f)

- Every `/api/projects…` route, 40 operationIds and therefore every MCP tool name; clients
  re-list tools (the wbs-dev MCP client, Navigator's documentation, puni-plan notes).
- `project:<id>` subscriptions and the two event names; an old fe-01 tab reconnects to
  nothing and must reload.
- Plan documents: exports write ordinary13/connected14; imports still read explicit historical1–12.
- Saved plans read through the explicit legacy10→current11 upgrade; nothing is lost.
- Navigator: `document.project.id` becomes `document.workPackage.id` at13/14; frozen7–11
  readers stay, with explicit12 and current13/14 support tracked by task1.7. Dash's current WBS SDK/DTO calls need explicit work-package boundary adapters; its published config, attribution and retained runtime-record keys/identities stay in their original format. Burokrat's Nx project identities remain unchanged.
- The solver wire: nothing (E26).
- fe-01: the remembered open work package is forgotten once.
- The integrated connected-dependency boundary uses the renamed work-package vocabulary.
  Frozen connected version 12 remains readable; current connected exports use version 14.
  The earlier E10 note about rebasing the branch at version 10 is historical.
- Audit history reads `work_package` for old rows; the `restricted_project_recovery` action
  name changes.
- Spaces' member routes break twice (slice 1, slice 3a); from slice 3a a project sits in at
  most one space, `POST /api/spaces/:id/projects` refuses `409 project_in_other_space`, and
  every membership the back-fill could not keep is listed in `space_project_dropped`.
- `POST /api/work-packages` and the import routes without `projectId` answer
  `422 project_required` (slice 2), and the import body becomes `{ projectId, document }`
  (E44); a move into a foreign project answers `404`, never `409 cross_organization` (E45); fe-01's "New work package" needs a project picked in its
  picker (or the "New project" dialog), and the mcp-01 create and import tools need a
  `projectId`, so an agent lists projects first. A new organization starts with no project.
- `work_package.owner_id` and the owner word go (slice 2); edit on a restricted work package
  comes from grants only (E25). `ownerId` leaves the work package read and `ownerName` the
  list and space rows, replaced by `createdByName`; saved-plan input12 retires `ownerId`
  (E40).

## Dev cleanup (g)

E27, as a runbook section in `docs/runbook-dev-deploy.md` (`Work package cleanup and
regrouping`): backup, `report`, Dany reads the doomed list, `apply --expect-count`, then the
slice 2 window, then the `moveWorkPackage` list and the project-level settings lifted by
hand. Numbers (~330 doomed, 8 survivors) are the owner's and are re-read by `report` on the
day.

## Risks / Trade-offs

- Four windows on dev (slices 1, 2, 3a, 3b), each minutes long, each with a backup report,
  a rehearsal and a refusing `down.sql`; accepted under E8 and E36 and documented in one
  runbook section.
- The script cannot decide prose that means the engagement; the allow-list and the hand diff
  are reviewed, and `check` lists what is left rather than hiding it.
- _Deferred 2026-10-25 by Dany (E21):_ the next two bullets describe the step design that
  `wbs-step-catalogue` takes over; they stay as its input.
- E21 changes authoring flows (adding, renaming or reordering a step is a project write
  that every work package of the project sees); E22 adds one refusal on type assignment
  when a project narrows its allow-list. Both revised after review; flagged for Dany.
- The step migration (`wbs-step-catalogue`, replacing slice 3b) re-points thirteen foreign-key columns for merged ids and rewrites no stored JSON (SC11–SC13; E33 superseded); it gets its own window so a failure there rolls back only the step migration, never the settings of slice 3a.
- Whether prod records a release could not be read from this machine. The gate refuses
  when one is recorded or the state cannot be read: prod's window is out of scope until an
  activation change defines it (E36). _Revised 2026-10-25 after the Codex review (F1); was
  "the procedure covers both outcomes"._

## Open Questions

- E5's deletion list: Dany confirms the owner logins and name patterns in E27 before `apply`.
- _Settled 2026-10-25 by Dany: E30 revised (a project is mandatory; was: one default project
  per organization) and E34 withdrawn (was: an explicit route choosing that default, needing
  a `wbs-permissions` matrix row)._ E31 and E32 only move planner content out of E1 and E9.
- Assumed on 2026-10-25 and overrulable by id: the combined create's route shape (E30);
  `timezone`, `calendarMarkers` and `allowedWorkItemTypes` also writable at the organization
  (E18); the kept-space rule and `space_project_dropped` (E23, E46).
- Settled 2026-10-25 (E48 by Dany's rule, E47 and E49 by adopting the recommendation): E47
  (the migration picks the kept space by itself), E48 (inherited changes
  apply at once; a narrowing that existing work violates is refused) and E49 (the combined
  create succeeds only as a whole; the creator is displayed where the owner was).
- _Settled 2026-10-25 after the Codex review (F11):_ the matrix rows for the space and
  organization settings routes and for `POST /api/projects` with a first work package exist
  in `wbs-permissions` (P19, permission-matrix.md); the stale question saying they did not
  is removed.
- E5's "the owner logins" in E27 means owners' `users.username`.
- The initial read-only dependency inspection (abbreviation side table, stable endpoint
  identities and typed external rows) is historical. The current allocation and comparison
  reconciliation below governs the integrated work-package rename.

**Current document allocation and comparison reconciliation (2026-11-11).** Actual published constants already reserve ordinary11 and connected12; the earlier single12/13/14 plan is superseded. Rename uses ordinary13/connected14, and later changed shapes allocate above14. Stored input remains independent11 and schedules plain3/connected4.

Saved-side comparison has a narrow pairwise adapter before generic all-field diffing. Pre10 synthetic local context is not a captured change; it remains unknown in summaries. Explicit v1/v2 stage decoding creates a comparison-only current meaning while originals stay immutable. Derived hash/format spelling is omitted ONLY for a corresponding cross-format pair; exact18→19 with identical solver suffix is the sole contract-prefix normalization. Every other known and unknown field remains compared. Algorithm changes and optional-field absence are meaningful, so arbitrary older schedules are not promised equal to current output. Rejected alternatives: reserializing/rehashing historical identities, suppressing entire connection/question objects, or weakening the generic diff coverage bound.

### Navigator task1.7 allocation (accepted2026-11-11)

This section records the completed slice1 allocation and its observed proof history. Its current13/14 decoder selection and15+ refusal describe that epoch; the task3.4 successor below governs slice2 consumers. Original captures, persisted artifacts and Proof observations are not rewritten or promoted to new-version evidence.

Navigator preserves published7–11 projection bytes and task schemas1/2. Newly supported12–14 emit PlanTasks3, whose required document-level typedDependencies preserves each authored edge once in input order, including parent successors. Leaf tasks retain native estimates and legacy dependsOn, and omit per-task typedDependencies. Endpoints discriminate internal/local references from external workPackageId/workItemId/stepId identities and complete display labels. Frozen12 explicitly maps projectId/projectName to workPackageId/workPackageName after complete validation; current13 tags local endpoints internal and14 retains current names. No detached connected relationships become authored edges or receipt targets.

The version table is6/7→1,8–11→2,12–14→3; Navigator input6 and15+ refuse. Reference schema1 and receipt schemas1/2 remain unchanged. Complete frozen12 derives only from immutable published declarations, including required connected history, old projectRevision/holder/scope/question names and boundary1; current13/14 reuse one selected requestSchema(public planDocument) through validateSchema. Historical factories are selected lazily. Original input bytes bind exportDigest before projection. History-only changes can preserve tasks but change referenceDigest, so an older bound receipt refuses. External-only work items refuse as receipt targets; a cross-owner ID collision denotes the local leaf only. Command batch id remains the selected work package and grants no external write or scheduling authority.

Task1.7 strict-current ruling2026-11-11: public planDocumentResponse intentionally uses responseSchema and accepts nested undeclared keys (observed genuine14 positive plus injected unknown history key). Navigator instead lazily constructs and caches exactly one requestSchema(public planDocument) and uses public validateSchema for13/14. This supersedes the earlier no-additional-current-graph optimization: canonical declarations remain authoritative, existing HTTP tolerance stays intact, and no SchemaShape cast or handwritten descriptor walker is introduced. The selected strict graph has a measured memory/latency cost; historical reads and module boot must not construct it.

Complete historical12 also uses lazy requestSchema(frozen12)+validateSchema: the raw ArkType factory accepted an array-valued estimate dictionary; the existing descriptor boundary refuses it as a non-object. This closes the newly admitted response boundary without changing frozen7–11 parser behavior or eager public boot.

### Current document consumers (task3.4 successor)

Slice2 consumers admit ordinary15/connected16 while preserving Navigator7–14 behavior and original persisted identities. Freeze13/14 strict reads against the public owner-bearing versioned declarations; they must not follow the mutable current `planDocument` union. Select and cache their `requestSchema` decoder separately from the current15/16 strict public declaration, using `validateSchema` in both branches. Frozen12 retains its complete selected historical decoder. Construct request graphs only on selection; preserve the existing boot-memory bound and HTTP response tolerance. Writable import grammar is not a full export decoder.

Current15/16 require ownerless work-package metadata and the captured parent object. The consumer checks `workPackage.projectId === project.id` after complete version-specific validation. This is document consistency only: no live parent lookup, creator/role inference or permission grant follows. `workPackage.id` remains the plan and command-batch destination even though the document also has a root `project.id`. Historical13/14 retain required owner grammar and do not acquire fabricated parent metadata.

The exact persisted pairs become6/7→PlanTasks1,8–11→PlanTasks2,12–16→PlanTasks3; Navigator input6 and17+ refuse. Parent metadata changes no authored task or dependency semantics, so task3 remains unchanged. Reference1 and receipt1/2 retain their meanings. Original export bytes bind `exportDigest`; tasks bind their canonical digest; receipt2 binds the complete reference and selected-reference admission still requires the exact accepted reference. Parent identity/name-only or detached-history-only changes may leave tasks equal while invalidating an earlier bound receipt. Receipt1 remains available to historical conversion and refused by selected-reference admission. External-only receipt targets refuse; cross-owner collisions denote only the local leaf. No engagement parent or external owner becomes a command destination.

Task3.4 delivery requires the complete provider chain, not only Navigator header admission. Burokrat's strict reference and exact task-pair checks and Dash's receipt producer must consume the same upgraded contracts. After coordinating the active CLI write lease, compose the complete versioned provider/contracts changes with the PUNI CLI root, then qualify one newly built installed artifact outside its source checkout. Exercise current15/16 and retained12/13/14 through canonical `puni navigator`, `puni burokrat` and `puni dash` commands and their aliases. Source verification alone does not establish installed PUNI delivery. Current help/docs updates, including the work-package export route, belong to that composed CLI step. Preserve offline validation, installed asset/closure checks and no source fallback; do not allocate a new activation/package-manifest schema or rewrite historical trust artifacts.

Ordinary TDD covers frozen owner versus current ownerless validation, missing/mismatched parents, connected history, strict unknown/mixed fields, future versions, exact pairing, raw-byte/reference identity and local destinations. Preserve historical fixture bytes and original proof text; label newly constructed controls honestly. New or changed checks need a separately reviewed finite R5 plan and observed first-own failures before adjacent new Proof credit. Lazy-memory, owning type/lint checks and installed composition verification remain required; this amendment records no execution or task closure.

### Dash runtime identity bounded closing (2026-11-12)

The five Dash local/receipt/state/current-API/native obligations above are supported by the accepted63-attempt record and current owning checks in verification-1.6-dash-runtime.json. This is a later comment/test/document epoch, preserving original proof/capture archives. It does not close the broader coupled rename, remaining CI consumers or task1.8.

### Current people and service-team membership owners

Under standing authorization, task4.6 exposes E31's existing POST/DELETE paths with
bodyless/queryless requests and204 success. Adds are idempotent; absent removals answer404.
Both use the existing space write admission and current organization.manage_spaces grant,
not membership roles or the membership being created. Wrong-kind, foreign and absent
members/spaces answer404 after current admission; virtual all mutations answer409.

Space reads add required personIds and serviceTeamIds arrays. They are explicit empty
arrays for an empty named space or virtual all and sort by binary identity. Names remain
the directory's separate observation. A new SpaceStore.readContents captures the space
header, project membership and both identity sets together. Memory copies one actual
committed/staged graph; SQLite public Source reads use its existing committed read pool,
while admitted loans read their own transaction. Required owner checks cover invocation,
continuation and retained loan expiry. This prevents a revision from one membership
epoch being paired with another epoch's lists.

Membership creation/removal changes only actual membership rows and the space revision.
No package revision, effective setting, schedule input, grant, journal, plan event or
optimizer work changes. Native revision failure rolls back the membership as part of
its existing writer transaction. Directory deletion/cascade parity and revision behavior,
project-folded reads/UI and formal review remain in task4.6; neither the four mutation
routes nor flat membership IDs alone complete the whole space scope. New safety checks
need observed production-path omissions and adjacent Proof comments before closure.

Current directory writers remove person/team memberships and advance affected space
revisions in the same existing owner. SQLite captures linked space IDs before its root
delete cascades those rows, then uses the shared exact-row-count revision update inside
the same transaction. Memory removes links from its staged/committed graph and advances
only spaces that actually held the root. No new schema migration or trigger is introduced;
this behavior belongs to the current DirectoryStore writer, not arbitrary raw SQL.
Memory team removal also preserves the existing consent and child-cascade contract:
members and primary/secondary labels refuse without consent; confirmation clears those
labels, advances their row revisions, removes the deleted team's capacity and owned
service links, and retains unrelated constraints. Its usage carries the whole affected
package trees and validated current step labels. Zero effective steps require zero value
rows; the missing-values control therefore binds an actual step before removing its values.
Raw WorkItemStore.patch revision behavior differs between the fixture adapters; the
deletion check measures one additional revision from each actual pre-removal value.
That separate broader Source parity gap is not resolved by this slice.

### Combined project birth after the catalogue transition

Current creation resolves steps from actual catalogue bindings and explicit package values.
The retained first-package Step array remains validated legacy input; it cannot author a
definition or override current defaults. The SQL writer therefore no longer inserts it
into the retired step table. Historical producers and persisted codecs remain unchanged.

The standalone Memory project twin carries real catalogue and type maps alongside its
existing project/package state. Its existing queued synchronous owner captures the graph,
writes both headers, materializes the complete reached union before grants finish, reads
the current step reply and publishes values with the same graph. A failed materialization
or later grant/audit write publishes nothing. Publishing preserves older packages' explicit
values when defaults have changed. Compatibility step rows remain empty.

The Source catalogue and project twin share the existing materialization implementation.
Its narrower read/materialization scope requires actual organization, project, space,
package, type, ownership and retirement-user maps. Catalogue mutations retain the full
protected-fact context; no missing evidence is supplied as synthetic empty usage. The
standalone twin does not add projects or directory to the current Memory Source contract.
Move/delete catalogue consequences and the full SC17 contract remain separate work.

Both project fixtures now use the real116/report/backup/private117/additive118/119 path.
Research assertions author a current Research definition whose identity, unit and allowance
differ from the legacy draft, then verify the reply and an independent committed read.
An empty-catalogue case is additional coverage rather than a replacement for Research.
The offline Dev/QA fixture preserves its two grants, three audits, authority decisions and
rollback cases; its late step failure now targets the second actual explicit-value insert.
The transaction-count observation excludes the two catalogue preparation transactions.
Migration/acquisition/close uncertainty retains the fixture directory and prevents a later
setup from forgetting it. This test custody supplies no operator transition authority.

These are task3.2 integration details under the already settled catalogue model. They do
not close its parent, the historical guarantees, the full product gate or required Astra
source/proof review.

### Warm project rollup investigation — 2026-11-21

The ordinary unchanged30-package/300-row fixture still fails: warm935.9ms exceeds400ms.
A private preload that reuses detached plan inputs on a matching physical SQLite
connection/state reduces warm time to432.4ms; retaining an input fingerprint alongside
those inputs reaches326.4ms once, with equal replies,20cold/0warm canonical presentations
and unchanged120/400ms bounds. These are feasibility measurements,not an installed fix.
Commands,terminal receipts,source pins and limitations live in
[the V113 evidence](verification-rollup-epoch-investigation-20261121.json).

The cache boundary must stay below fresh authority,membership,graph admission and resolved
work-package/settings reads. Installed optimization selection and clock-sensitive liveness
remain fresh on the same snapshot; live metadata remains freshly captured. Historical
readers and connected capture keep their existing behavior initially. A configured capture
read seam must still run. Fingerprints cover every independent row fact plus fresh package
settings; revisions and event cursors cannot replace complete invalidation. Retained values
are detached,bounded and cloned at both insertion and read. No loan capability enters them.

The native owner must supply an opaque connection identity and validated snapshot evidence.
SQLite documents [connection-local data_version](https://www.sqlite.org/pragma.html#pragma_data_version)
and [own row-change counts](https://www.sqlite.org/c3ref/total_changes.html). Eleven installed
runtime diagnostics cover stable reads,rival commits with unchanged revision,held snapshots,
stamp-first reads,own writes/rollback/DDL,loan wrappers and TEMP state. They demonstrate a
necessary additional boundary: readonly main connections can create TEMP views. Main
data_version,main schema_version and total_changes can all remain equal while an
unqualified read changes,and the TEMP shadow survives pool release/reuse. The three-part
prototype stamp is therefore insufficient. Production evidence must account for TEMP schema
and attachment changes or visibly decline this optional optimization. Native access stays
inside db.ts; unsupported or malformed evidence must never become a fabricated cache hit.

This investigation does not amend E48's fresh settings resolution or establish cache safety.
Implementation,production-path negative proofs,current capture/space/Source/controller
checks,types/lint,native performance,Astra review and exact-SHA host gates remain required.
No task is completed by the private pass.

### Current-input memo implementation — V114

The bound local current reader now reuses detached row input only on matching registered
readonly native-owner evidence. Identity stays inside db.ts and survives pool wrappers;
main data_version,main/TEMP schema_version and total_changes participate. Attachments,
unregistered owners and missing transactions explicitly decline optional reuse; malformed
required native evidence throws. Fresh settings/ownership/parent validation,authority,
membership,graph admission,clock-sensitive optimization selection and live metadata remain
on the held snapshot. Historical readers omit memo,connected capture remains unchanged,
and configured capture seams disable it.

The cache retains at most32packages and8MiB of serialized input per weak native identity,
with clones at insertion and read. This does not bound actual heap or transient capture
allocation. Row fingerprints include every independent captured field and combine with
fresh package/settings evidence. Local ask.input derives from those reads; rollup keys
retain the selected optimization,metadata and child DTO alongside that evidence.

[Commands,results,18finite negatives and limitations](verification-current-input-memo-20261121.json)
record a production native warm pass at328.6ms under the unchanged400ms bound,
65focused cases,seven-root types/lint and precise proof credit. The redundant newly added
final lifetime assertion was removed; the existing post-resource guard protects publication
and its omission observes five late native queries. This supersedes V113's production-still-
failing finding for this local fixture only. Full Source/fact/history/current-settings,
physical collision/TEMP-DML consumers,clock-only expiry,seam qualification,Astra and host
gates remain. No parent task closes from this scoped result.
