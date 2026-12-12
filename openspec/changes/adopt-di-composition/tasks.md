## 1. No-sideways preparations

- [x] 1.1 Move the project write gate to the domain library as `canEditProject`, point Calendar
      marker, Capacity, Priority band, Step, Work item and `savePlan` at it, and keep `canEdit` as a
      compatibility export of the Project resource. Proof: `libs/wbs/domain/domain/src/project-ownership.test.ts`;
      negative: `announces nothing for a write it refused` in
      `libs/wbs/application/core/src/service/broadcast.test.ts` with the rule forced to `true`.
- [x] 1.2 Split `broadcast.ts`: `ProjectEvent`, `Broadcaster` and `subscriptionFor` to a neutral
      application event port; `AnnouncementCollector` and `HeldAnnouncement` stay in
      `service/broadcast.ts` as an implementation of the neutral `Broadcaster` port shared by the
      two admitting features, Plan commands and Plan import; barred from either feature by K6.
      Negative: the port-unregistered form is Plan commands' own
      `names itself when a host omits a requirement` (`module/plan-commands/module.test.ts`, which
      omits `announcements`); the five announcing resource modules (Calendar marker, Capacity,
      Priority band, Step, Work item) watch their broadcaster edge in their
      `announces … through the broadcaster install<Name> wires` test with that edge replaced
      (task 5.1); Directory and Project take the port but watch another edge; the
      resource-level port-unregistered form named here was never written.
      Port landed 2026-09-22 as `libs/wbs/application/core/src/ports/project-event.ts`, with
      `ports/event-port-boundaries.test.ts` as its checked rule. The collector stays in
      `service/broadcast.ts` and was to move with 5.2 (superseded below);
      `module/plan-import/plan-import.feature.ts:148` builds one too, so Plan commands cannot own it
      privately before that module exists without a K6 feature-to-feature edge.
      **Decided 2026-09-24, with the Plan commands module landed (5.2): the collector is not Plan
      commands' private class.** `module/plan-commands/plan-commands.feature.ts` and
      `module/plan-import/plan-import.feature.ts` each build one `AnnouncementCollector` per
      admitted act over the neutral `Broadcaster` port, so a private owner would make the other
      import a sibling feature (K6), and a copy would be a second class definition. The backend
      module map's "Plan commands' private collector" was wrong because it did not see Plan
      import's use; this task's wording is corrected accordingly. `AnnouncementCollector` stays in
      `service/broadcast.ts` as an implementation of the neutral `Broadcaster` port shared by the
      two admitting features; barred from either feature by K6.
      `ports/event-port-boundaries.test.ts` keeps pinning it there, and its `kinds.json`
      disposition says so. Its end state is beside that port under `ports/`, when
      `collectorHome` moves; the design's three-way rule for support does not admit a port
      implementation shared by two features, a known limit owned by the kind rules.
- [x] 1.3 Change Plan document's marker read to an owner-neutral read port and move
      `CalendarMarkerListOutcome` out of the Calendar marker service file. Landed 2026-09-22 as
      `libs/wbs/application/core/src/ports/calendar-marker-read.ts`, with `CalendarMarkerReader` as the
      contract `PlanDocumentServiceOptions.markers` now names; the service keeps every name as a
      compatibility re-export. Checked by `ports/sideways-type-boundaries.test.ts`.
- [x] 1.4 Move the actor and principal types `runCommandBatch`, `replay`, `savePlan` and
      `retention-sweep.ts` share to a neutral contract location so none of them imports Authentication.
      Landed 2026-09-22: `AuthenticatedUser` and `InternalIdentity` are declared in
      `libs/wbs/domain/contracts/src/principal.ts`. `service/auth.service.ts` re-exports
      `AuthenticatedUser` only; `http/endpoint.ts` re-exports both and keeps `Identity` built from them.
      `service/retention-timer.ts` moved with the use cases. Checked by
      `ports/sideways-type-boundaries.test.ts`.
- [x] 1.5 Move the Optimization spawn and child interfaces into the Optimization contract; keep the
      Supervisor request/attempt mapper private beside the Supervisor client and amend its
      classification to adapter-private support. Landed 2026-09-24: `ReservedSpawnRequest`,
      `ReservedSolverChild`, `ReservedSolverTerminal`, `ReservedSpawner` and the child port
      `SolverChildProcess` are declared in `apps/wbs/be-01/src/module/optimization/contract.ts`
      over the contract's own `OptimizationCacheKey` and `ReservedSolverAdmission`, so the port
      names no `@wbs/store-sqlite` row type and nothing of the private child lifecycle. The mapper
      moved into `apps/wbs/be-01/src/module/solver-supervisor/` as `solver-supervisor-spawner.ts`,
      private support of the Supervisor repository module, and imports the port from that
      contract; its `kinds.json` repository row is removed rather than rewritten, because no path
      under `service/` remains to classify (88 to 87 entries). Checked by
      `apps/wbs/be-01/src/module-boundaries.test.ts`: the contract reaching a repository file or the
      lifecycle, and the Supervisor reaching the feature or the coordinator's compatibility path,
      each watched failing.
- [x] 1.6 Import `SolverObjectiveName` from `@wbs/domain` and replace the repository hash shim with
      an injected cache-key port backed by SQLite's existing SHA-256. First half landed 2026-09-22:
      `apps/wbs/be-01/src/service/optimization-coordinator.ts` and `…/optimized-plan-read.test.ts` take
      `SolverObjectiveName` from `@wbs/domain`, and the coordinator takes `ProjectEvent` from `@wbs/core`
      rather than through `service/broadcast.ts`. No rule prevents the repository-schema path returning:
      be-01 has no type-identity boundary check, and the Optimization module of 3.6 owns that rule. The
      cache-key port is still owed. Second half landed 2026-09-24: the coordinator hashes an input
      through the injected cache-key port `hashInput`, typed `ScheduleInputHasher` in the Optimization
      contract, which `apps/wbs/be-01/src/services.ts` backs with `@wbs/store-sqlite`'s
      `scheduleInputHash`; the feature no longer imports the repository hash shim.
      `apps/wbs/be-01/src/module-boundaries.test.ts` is the owed rule: any file of the Optimization
      module reaching the repository schema or the repository hash helper, through be-01's shims or
      `@wbs/store-sqlite` directly, fails it — watched on the tree before the port and on two injected
      schema imports. It resolves module specifiers and identifiers; a member selected by string key
      out of an allowed barrel is a stated residual.
- [x] 1.7 Wire or delete `saved-plan-retry.ts` under the accepted saved-plans obligation. Deleted
      2026-09-23, with its unit test, be-01's re-export shim and its database test, its barrel
      export, its `service/service-boundaries.test.ts` entry and both `kinds.json` rows (95 to 93
      entries). `saveWithBoundedRetry` never had a production caller, and no archived
      specification requires a caller retry: the saved-plans delta only lets a later save succeed
      as a fresh save, which `SavedPlanService.save` already does on every call. Wiring it into
      the save route would change how long a contended save waits, an observable change no
      accepted task asks for. Recorded against saved-plans task 4.5.
- [x] 1.8 Correct the four `kinds.json` capability values to `wbs-domain` and `plan-import`. Done
      2026-09-22 over **five** entries, not four: Plan history's row became a shim under 2.1, and Plan
      commands and Saved plans each carry two rows (the service and its use case). `wbs-domain` is a
      requirement group of 123 archived deltas and is not a synced main spec — `openspec spec list` does
      not name it — so the value is checkable against those deltas only; syncing it is its own change.

## 2. The first sealed module

- [x] 2.1 Extract Plan history as the pattern-setter: module directory, contract, labelled
      `module.ts`, composition check, and the compatibility re-export at the former service path.
      Proof: the module's own tests; negatives: the installer leaking its bag, the private binding
      exported, and the label dropped.
- [x] 2.2 Install it from `composeServices` and keep every `@wbs/core` export. Proof: the core and
      be-01 suites unchanged, and `wbs-core:build:portable` still bundling for the browser.

## 3. The remaining process modules

- [x] 3.1 Bounded replay sweep, borrowing the timer `bootBe01` starts and stops. Proof: the
      module's own tests; negatives: the installer leaking its bag, the private
      `retentionOptions` binding exported, and the label dropped. Landed 2026-09-23 as
      `libs/wbs/application/core/src/module/bounded-replay-sweep/`, with
      `use-cases/retention-sweep.ts`, `service/retention-timer.ts` and `service/retention-job.ts`
      kept as compatibility re-export shims, and `docs/code-organization/kinds.json`'s three rows
      for them rewritten in place (95 entries, unchanged) rather than added or removed, because
      `tools/tool-devsync/src/service-kinds.ts`'s `SERVICE_ROOTS` does not scan `src/module`.
- [x] 3.2 Realtime, implementing the neutral event port. Proof: the module's own tests;
      negatives: the installer leaking its bag, either private binding
      (`broadcasterOptions`/`replayOptions`) exported independently, and the label dropped. The
      `Broadcaster` composition question packet E's own section 9 raised is answered by
      measurement, not by a contract change: `GatewayBroadcaster` is exported as the concrete
      class (`apps/wbs/be-01/src/services.ts` needs its `pushRecorded` method, beyond the neutral
      port), and `compose.ts`'s `OptimizerTriggerBroadcaster` decoration is byte-for-byte
      unchanged. Landed 2026-09-23 as `libs/wbs/application/core/src/module/realtime/`, with
      `use-cases/replay.ts`, `service/gateway-broadcaster.ts`, `service/replay-buffer.ts` and
      `service/replay-orchestrator.ts` kept as compatibility re-export shims, and
      `docs/code-organization/kinds.json`'s four rows for them rewritten in place (95 entries,
      unchanged) rather than added or removed, because
      `tools/tool-devsync/src/service-kinds.ts`'s `SERVICE_ROOTS` does not scan `src/module`.
- [ ] 3.3 Saved plans, absorbing project and admission checks and the publication after save,
      rename and delete. Sealed 2026-09-23 as `libs/wbs/application/core/src/module/saved-plans/`,
      with `service/saved-plan.service.ts`, `service/saved-plan-integrity.ts`,
      `service/saved-plan-schedule.ts` and `use-cases/save-plan.ts` kept as compatibility
      re-export shims and their four `kinds.json` rows rewritten in place (93 entries,
      unchanged). The save path's project, admission and publication checks now live in the
      module's own `save-plan.ts`. **Not yet done, so not ticked:** rename and delete still read
      the project and publish `saved_plans_changed` inline in `http/saved-plan.routes.ts`. The
      contract's `plans` and `capture` stores are preserved K3 debt, tracked under 7.4. Proof: the
      module's own tests; negatives for the installer leaking its bag, its resolver leaking
      through the returned `SavedPlanService`, the private `savedPlanOptions` binding exported,
      the label dropped, the optional quota dropped, and the two composition names given two
      instances. Wiki registration (task 7.5) IS landed for this module; see 7.5's own note below.
- [x] 3.4 Plan import, with its per-scope factory. Landed 2026-09-23 as
      `libs/wbs/application/core/src/module/plan-import/`, with `service/import.service.ts` and
      `service/prepare-import.ts` kept as compatibility re-export shims, and
      `docs/code-organization/kinds.json`'s two rows for them rewritten in place (95 entries,
      unchanged). The per-scope `ImportServices` factory (`batchServices`) is passed through as a
      requirement, unresolved, exactly as the map's Plan import row names — the module builds no
      resource graph of its own. `ImportService`'s existing K3 debt (direct calls into
      `scope.stores.projects.create`, `priorityBands.replace`, `capacity.set` and
      `subtrees.insertSubtree`) is preserved rather than fixed and is tracked under task 7.4.
      Proof: negatives for the installer leaking its bag, its resolver leaking through the
      returned `ImportService`, the private `importOptions` binding exported, and the label
      dropped. Wiki registration (task 7.5) is **not** landed for this module; see 7.5's own note
      below.
- [x] 3.5 Authentication, absorbing the login throttle and covering the password-only and OIDC
      graphs; the accountless graph exports neither. Landed 2026-09-23 as
      `libs/wbs/application/core/src/module/authentication/`, with `service/auth.service.ts` and
      `service/login-throttle.ts` kept as compatibility re-export shims, and
      `docs/code-organization/kinds.json`'s two rows for them rewritten in place (95 entries,
      unchanged). `loginThrottle` moved off `CommonServices` onto `AccountfulServices`, alongside
      `auth`, so the accountless graph exports neither, watched by a new `@ts-expect-error`
      negative in `compose.test.ts`. The module's own `AuthenticationRequirements['account']`
      requires `users: UserStore & OidcIdentityStore` unconditionally — the map's own "verifier
      without identity store is unrepresentable" requirement — watched by a compile-negative
      fixture; `identities` is always derived from that combined store, never supplied separately.
      `auth` and `loginThrottle` remain two current compatibility values rather than one
      `Authentication` feature contract; the map's own single-contract target and the delivery-side
      throttle-orchestration move (K2) are not this task's scope. Proof: negatives for the
      installer leaking its bag, its resolver leaking through the returned `AuthService`, each of
      the two private bindings (`authOptions`, `throttleOptions`) exported independently, and the
      label dropped. Wiki registration (task 7.5) IS landed for this module; see 7.5's own note
      below.
- [x] 3.6 Optimization, with its repository ports and event projections. Sealed 2026-09-24 as
      `apps/wbs/be-01/src/module/optimization/` (`module.backend.optimization`): the moved
      `optimization.feature.ts`, its private `solver-child-lifecycle.ts` and
      `optimized-schedule-reader.ts`, a module exporting only `optimizer`, and `buildServices`
      installing it through `installOptimization`; the three former `service/` paths are
      compatibility re-export shims and their `kinds.json` rows are rewritten in place. The three
      outcome events are contract projections over the neutral `ProjectEvent`, and the feature no
      longer re-exports `@wbs/store-sqlite`'s `storeOptimizedOutcomeAndRecord`. Proof: the module's
      own tests; negatives for the installer leaking its bag, its resolver leaking through the
      returned coordinator, the private `optimizationOptions` binding exported, the label dropped, and
      the supplied contract version, error sink and cache-key port each replaced;
      `apps/wbs/be-01/src/service/clock.test.ts` now scans every backend module directory, watched
      failing. Repository ports and the SQLite adapter landed 2026-09-27 with a
      production-backed interleaving model and observed generation, acquisition,
      cancellation, release, queued-recovery and restart negatives. The remaining K3
      debt is the feature's repository-port dependency, tracked under 7.4.

## 4. Plan document and the adapter-side modules

- [x] 4.1 Plan document as a resource module over the neutral marker read port from 1.3. Landed
      2026-09-23 as `libs/wbs/application/core/src/module/plan-document/`, with
      `service/plan-document.ts` kept as a compatibility re-export shim, its `kinds.json` row
      rewritten in place (93 entries, unchanged) and `plan-document.test.ts` moved beside it.
      `http/project.routes.ts` installs it through `installPlanDocument` where it used to construct
      `PlanDocumentService`; moving that construction into composition, the map's delivery
      hazard, is K2 debt tracked under 7.4, not done here. `ports/sideways-type-boundaries.test.ts`
      carries a module-directory row beside the shim's own. Proof: the module's own tests;
      negatives for the installer leaking its bag, its resolver leaking through the returned
      `PlanDocumentService`, the private `planDocumentOptions` binding exported, the label
      dropped, the supplied clock replaced, and the moved resource importing the Calendar marker
      service. Wiki registration (7.5) is not landed for this module; see 7.5's own note below.
- [x] 4.2 Local solver launcher as a standalone repository module; Supervisor as a repository
      module with the request/attempt mapper private to it. Local solver launcher landed
      2026-09-23 as `apps/wbs/be-01/src/module/solver-launcher/`, identified
      `module.backend.solver-launcher` rather than `local-solver-launcher` because
      `apps/wbs/be-01/src/production-entrypoint.test.ts` refuses any `local-solver` string in the
      production bundle and `main.ts` reads the solver version through this module.
      `service/solver-launcher-process.ts` is a compatibility re-export shim and its `kinds.json`
      row is rewritten in place (93 entries, unchanged). Proof: the module's own tests; negatives
      for the installer leaking its bag, its resolver leaking through the returned launcher, the
      private `launcherSeams` binding exported, the label dropped, the supplied probe bypassed,
      and the moved file keeping its pre-move source-module depth. **Supervisor was not landed
      then:** `solver-supervisor-spawner.ts`, the mapper that would become its private
      support, imports `ReservedSpawner` and `ReservedSolverChild` from
      `optimization-coordinator.ts`, the Optimization feature, which a repository module may not
      do (K5). Task 1.5 moves those types into the Optimization contract, which does not exist
      before 3.6, and they still name `@wbs/store-sqlite`'s `SpawnRequest` and
      `SolverSlotAdmission` and Optimization's private `SolverChildProcess`. Supervisor landed
      2026-09-24, after 1.5, as `apps/wbs/be-01/src/module/solver-supervisor/`
      (`module.backend.solver-supervisor`): the moved `solver-supervisor.repository.ts`, its private
      request/attempt mapper `solver-supervisor-spawner.ts`, a module exporting only the adapted
      launcher port `spawner`, and `main.ts` installing it through `installSolverSupervisor`.
      `service/solver-supervisor-client.ts` is a compatibility re-export shim for the two
      diagnostic scripts, whose `connectSolverSupervisor` stays a TypeScript diagnostic and test
      surface rather than a second DI service; its `kinds.json` row is rewritten in place. Proof:
      the module's own tests; negatives for the installer leaking its bag, its resolver leaking
      through the returned port, the private `supervisorOptions` binding exported, the label dropped
      and the supplied worker request replaced; its K5 edge is 1.5's check.

## 5. The per-admission modules

- [x] 5.1 Install the seven resource responsibilities per supplied scope inside `servicesOver`.
      Negative: two admitted batches sharing staged stores. Six of the seven landed 2026-09-24 as
      the `calendar-marker`, `capacity`, `directory`, `priority-band`, `project` and `step`
      directories under `libs/wbs/application/core/src/module/`, each a sealed resource module
      that `servicesOver` installs through its own installer on every call, over the stores it
      is handed; each former `service/<name>.service.ts` is a compatibility re-export shim and
      its `kinds.json` row is rewritten in place (93 entries, unchanged). `compose.test.ts`
      builds two `servicesOver` graphs over distinct memory sources and proves, per resource,
      that the second never reads the first one's writes. Proof: a module-level memo reusing one
      installation across scopes failed each resource's own case; per module, negatives for the
      installer leaking its bag, its resolver leaking through the returned service, the private
      options binding exported, the label dropped and one real provider edge replaced. The same
      slices extend `apps/wbs/be-01/src/service/clock.test.ts`'s scan to every sealed core
      module's directory and add a Calendar marker row to `ports/sideways-type-boundaries.test.ts`,
      both watched failing. The seventh, Work item, landed 2026-09-24 as
      `libs/wbs/application/core/src/module/work-item/`: the moved `work-item.resource.ts` and its
      98-test `work-item.resource.test.ts`, a module over fifteen requirements (twelve stores under
      `<name>Store` host keys, the broadcaster, the scheduler and the clock), and
      `servicesOver` installing it through `installWorkItem` on every call; the former path is a
      compatibility re-export shim and its `kinds.json` row is rewritten in place (93 entries).
      Proof: the same memo fault failed its own `compose.test.ts` case, and the module has the same
      five negatives, its provider edge being the broadcaster. `clock.test.ts`'s `coreWorkItems`
      now names the moved file, watched failing on the shim first. No `servicesOver` resource is
      constructed with `new` any more.
- [x] 5.2 Plan commands, with Working plan private to it and the announcement collector left
      shared (see 1.2). Landed 2026-09-24 as
      `libs/wbs/application/core/src/module/plan-commands/`: the moved `plan-commands.feature.ts`,
      its use case `run-command-batch.ts` and its private `command-bindings.ts`, a module exporting
      only `commands`, and `composeServices` installing it once as `commands` over the per-batch
      `batch` factory; `service/plan-commands.ts`, `service/command-bindings.ts` and
      `use-cases/run-command-batch.ts` are compatibility re-export shims and their `kinds.json`
      rows are rewritten in place. The Working plan is private to the module as
      `working-plan.resource.ts` with its five implementation files, which keep no former path
      (their five `kinds.json` rows are removed, 93 to 88 entries); `service/working-plan.ts` stays
      a shim only because `@wbs/core`'s barrel exports `createWorkingPlan` to one SQLite database
      test. The announcement collector stays in `service/broadcast.ts`, an implementation of the
      neutral `Broadcaster` port shared by Plan commands and Plan import: the backend module map's
      "Plan commands' private collector" did not see Plan import's use, and the task was reworded
      2026-09-24 (see 1.2).
      Proof: the module's own tests; negatives for the installer leaking its bag, its resolver
      leaking through the returned runner, the private `planCommandOptions` binding exported, the
      label dropped, the supplied broadcaster replaced, and every batch handed the direct
      broadcaster instead of its own collector; `compose.test.ts`'s own case failed when the
      installed batch factory memoized the first batch's graph; three
      `ports/sideways-type-boundaries.test.ts` rows follow `run-command-batch.ts` out of
      `use-cases/`, each watched failing. be-01's `mountedEndpoints` still constructs its own
      `PlanCommandRunner` (the map's composition hazard), tracked under 7.4.

## 6. Domain moves the map names

- [x] 6.1 The fourteen portable-core domain moves: `assumed-assignee.ts`, `clean-name.ts`,
      `command-normalizers.ts`, `compensating.ts`, `dependency.ts`, `directory-usage.ts`,
      `numbered-work-item.ts`, `plan-command.ts`, `roll-up.ts`, `saved-plan-default-name.ts`,
      `saved-plan-input.ts`, `saved-plan-quota.ts`, `saved-plan-schedule-body.ts`,
      `smoke.service.ts`. **Amended 2026-10-11 (decision A12 and its Fable review):** nine moved
      and five were reclassified. `clean-name.ts`, `saved-plan-default-name.ts`,
      `saved-plan-quota.ts` and `saved-plan-schedule-body.ts` moved to `libs/wbs/domain/domain/src/`
      with their tests; `smoke.service.ts` became the pure `echoSmokeText` there. `assumed-assignee.ts`
      (with its test), `dependency.ts`, `roll-up.ts` and `saved-plan-input.ts` followed, together with
      the value records they read: `Assignment` (`assignment.ts`), the epoch-ms `StoredEstimate`,
      `StoredActual`, `StoredMeasure` and `StoredProgress` facts (`step-values.ts`), and the whole
      `saved-plan-capture-values.ts`. The ports re-export each name. `WorkItem`, `LabelledWorkItem` and
      `WorkItemPatch` stay port types, so `dependency.ts` reads the domain's `PlannedRow` and
      `DependencyEdge` and `roll-up.ts` reads `ParentedRow` (option B); `Days` moved with
      `roll-up.ts`. `compensating.ts` (inverse store writes), `command-normalizers.ts` and
      `plan-command.ts` (request-body normalization through the core's `http/` parsers),
      `directory-usage.ts` (projections over the `DirectoryUsageRows` store read) and
      `numbered-work-item.ts` (a reader value extending `LabelledWorkItem`) are application code:
      `kinds.json` reclassifies them in place, naming `module/work-item`, `module/plan-commands` or
      `module/directory` as each one's owner. The `dependency.test.ts` and `roll-up.test.ts` suites
      moved with their owners onto `PlannedRow` and `ParentedRow` literals. Importers name
      `@wbs/domain`; the `@wbs/core` barrel keeps compatibility exports until task 7.1.
      `libs/wbs/domain/domain/src/domain-ring-boundary.test.ts` lints every moved rule and refuses a
      port or core parser import inside one.
- [x] 6.2 The two backend domain moves: `solver-exit-outcome.ts`, `solver-request-pair.ts`.
      Landed 2026-10-11 in the domain-ring solver contracts,
      `libs/wbs/domain/contracts/solver/src/`, beside the request builder and revalidation they
      compose, with their tests and the aliases `@wbs/contracts/solver/solver-exit-outcome` and
      `@wbs/contracts/solver/solver-request-pair`. `OptimizationOutcome` moved with them; the
      Optimization contract re-exports it. Their `kinds.json` rows are removed (28 to 26).
- [ ] 6.3 Delete `push-client.ts` once callers import `@wbs/runtime-portable` directly.

## 7. Ledger and closure

- [ ] 7.1 Move each test with its owner and delete the re-export shims whose callers are gone.
      `service-boundaries.test.ts`'s list is what decides when a shim may go. **Open on 2026-09-24,
      owned by a follow-up that retires the shims.** Every module moved its own unit tests, but
      tests of moved code remain under `service/` and reach it through the shims, and `kinds.json`
      still carries 33 shim rows naming a module. A module-specifier scan that day found no
      importer of eight be-01 forwarding shims under `apps/wbs/be-01/src/service/`
      (`assumed-assignee.ts`, `clean-name.ts`, `compensating.ts`, `dependency.ts`,
      `directory-usage.ts`, `history.service.ts`, `optimizer-trigger-broadcaster.ts`,
      `retention-timer.ts`). Deleting a shim is a code change with its own `kinds.json` rows and
      checks, not a ledger entry; besides `service-boundaries.test.ts`, the be-01 `clock.test.ts`
      list `AGE_THEIR_OWN_ENTRIES` names `retention-timer.ts`. **2026-09-27:** those eight are
      deleted with their `kinds.json` rows (59 shim rows remain, 33 of them naming a module).
      `AGE_THEIR_OWN_ENTRIES` keeps `retention-timer.ts`: it matches by file name, and the owner
      `module/bounded-replay-sweep/retention-timer.ts` keeps that name. The task stays open for
      the shims that still have importers. **2026-09-29:** every remaining re-export shim is
      deleted: their importers name the owning module file (or `@wbs/core`,
      `@wbs/runtime-portable`, or a core service file) directly, and `kinds.json` drops all 56
      `re-export shim` rows (80 entries become 24). Only the `auth.service.ts`,
      `saved-plan.service.ts` and `saved-plan-schedule.ts` compatibility adapters stay, since
      direct callers still construct them from stores. The task stays open for its first half:
      tests of moved code (`gateway-broadcaster.test.ts`, the two `replay-buffer` suites,
      `retention-timer.test.ts`, `prepare-import.test.ts` and `saved-plan-input.test.ts` (it reaches Saved plans' `saved-plan-schedule.ts`) under `service/`, and
      `use-cases/admission.test.ts`, and be-01 `service/` suites such as `retention-job.test.ts`
      and `replay-orchestrator.test.ts`) still live outside their owners' modules.
- [x] 7.2 Update `docs/code-organization/kinds.json` for every moved and suffix-declared file: a
      suffix-declared path carries no entry, and a retained unsuffixed shim keeps one. Closed
      2026-09-24 by evidence: both halves hold on this tree under
      `tools/tool-devsync/src/service-kinds.test.ts`, and task 7.6 checks that every shim row naming
      a module names the one whose files export what it re-exports. A moved file without a suffix
      inside a module directory carries no row, because `SERVICE_ROOTS` does not scan `src/module`;
      its module's README index names it instead, a known limit owned by the kind rules.
- [x] 7.3 Give every module a `tsconfig.json` and an Nx `typecheck:module` target, so the isolated
      type check the design names actually runs. Closed 2026-09-27: both normal `typecheck` targets
      depend on discovered per-module checks; all eighteen injected contract errors and a missing
      module config failed the production target. See `verify.md`.
- [x] 7.4 Record, per module, which K2 and K3 obligations it does not close and where they are
      tracked. Full K2 closure stays outside this change. Recorded 2026-09-24 as `design.md`'s
      "Layering debt ledger": per module, the K2 and K3 obligations its `contract.ts` states and
      who closes them — the feature owners this change leaves outside its claim, a K3
      resource-services follow-up, task 3.6's repository ports, Plan document's composition
      export (it changes `AppOptions`) and task 6.1. The contracts' "tracked under task 7.4"
      sentences resolve to that table.
- [x] 7.5 Register each sealed module's directory as a wiki index: a `<!-- module-index -->` block
      that carries the module identifier and files. The [pilot policy tests](/apps/twilight-structure/twilight-burokrat/cli/src/policy/pilot-policy.test.ts) check the mapping, selected boundary and index together.
      The [registration check](/tools/tool-devsync/src/module-labels.test.ts) requires a matching pilot row and boundary for every discovered module. A newly created directory without a frozen predecessor uses its creation revision.
      [Original reviewed detail](https://github.com/Prosperous-Unification/puni-00/blob/0faf66e04eef18f02b0d9bf40c337fad37795d1f/openspec/changes/adopt-di-composition/tasks.md?plain=1#L356-L459).

- [x] 7.6 Label agreement: every sealed module's DI Bag label, the identifier its location implies,
      its README index, pilot registration and named shims must agree. The
      [runtime module tests](/tools/tool-devsync/src/module-labels.test.ts) read the sealed module's own label and check registration and shim ownership.
      Library-forwarding shims still have a separate form and target-existence check. See the design for that limit.
      [Original reviewed detail](https://github.com/Prosperous-Unification/puni-00/blob/0faf66e04eef18f02b0d9bf40c337fad37795d1f/openspec/changes/adopt-di-composition/tasks.md?plain=1#L461-L476).

## 2026-09-26 follow-up

- [x] 7.7 Close K3 resource-service debt for Plan history, Realtime, Bounded replay sweep,
      Authentication, and Saved plans (WBS 040.10). Their features now depend on resource
      services that own repository access. The resolved-symbol boundary test rejects direct
      repository-port references and keeps Plan import in a live debt ledger, beside Plan commands,
      whose feature still imports work-item value types from `ports/work-item-store.ts` and
      handles the store-bearing `Scope` (recorded in its contract and the design ledger). Plan import is
      deferred because its admitted initialization surface and both memory and SQLite source
      contracts need a separate slice. The production-path negatives and commands are recorded
      in `verify.md`.
- [x] 7.8 Close the remaining K3 debt of Plan import and Plan commands (WBS 040.11) and empty the
      shrink-only ledger in `module-boundaries.test.ts`. Plan import writes through a private
      `ImportedPlanResource` that `runImportAdmission` builds over the admitted scope. Plan commands
      holds each admitted scope only as a private `AdmittedScope` resource (graph, Working plan,
      organization admission, cross-reference kinds), and its Working plan parts carry the
      `.resource.ts` suffix they always had in role. Entity values the features name move into
      neutral `ports/*-values.ts` files behind store re-exports. Behaviour is unchanged: the memory
      and SQLite import source contracts and the organization import and command database tests
      pass unchanged. Proofs and commands are in `verify.md`.
- [x] 7.9 Colocate the remaining Realtime broadcaster and replay-buffer tests (WBS 040.07).
      Move `gateway-broadcaster.test.ts`, `replay-buffer.test.ts`, and
      `replay-buffer.property.test.ts` from `service/` into `module/realtime/`, update their
      relative imports and the module index, and retain their production-path fault proofs.
      The pilot wiki membership is a directory prefix, so its registration needs no change.
      Baseline, moved-suite, module, typecheck, lint, and fault outcomes are recorded in `verify.md`.

The label inference limit recorded in task 7 is closed by `di-bag-label-surface` (WBS `cc9361f6`): the check reads the scanned module's `moduleLabel` getter on di-bag 0.5.1. Historical task evidence remains dated.
