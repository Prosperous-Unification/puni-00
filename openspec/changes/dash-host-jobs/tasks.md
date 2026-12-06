## 0. Dany reads J1 to J18 and the placement

- [x] 0.1 Dany, 2026-11-01: "go with your assumptions for now". J1 to J18, J2' and the placement
      stand as decided until he overturns one by id; slices proceed in order 1, 2, 3, 4, 5, 6,
      one PR each into `plan/dash-host-jobs`, Fable review per slice, an h2puni gate before the
      plan reaches main. Gate done 2026-11-02: `h2puni gate: running on 5061911cf…` (the content
      of plan head 27f3205fa), `GATE-EXIT 0`, every step green including `wbs-be-01:solver-image-smoke`;
      record in verify.md "Plan-head gate on h2puni".

## 1. Catalogue and rule (static; no host change)

- [x] 1.1 `infra/jobs/catalogue.json` with the four types of this repository (J2, J14) and
      `infra/jobs/README.md` naming the fields, the provisional heuristics of J9 and the
      `propose` → PR loop; each entrypoint script gains one comment naming its catalogue id;
      `puni-pr-00` gets its own catalogue with `website-dev-build` in a companion PR — test: the
      catalogue parses with the shared ArkType shape; an argv outside the argument profile is
      refused.
      Checked in slice 6e, all already on `main` (S6E-A4): `infra/jobs/catalogue.json` with
      the four types and `infra/jobs/README.md` (both `aadff2c3f`); the id comments in
      `bin/h2puni-gate.sh`, `bin/publish-release.sh` and `solver-binding-runtime.ts`;
      `puni-pr-00` #75 (merged `022a7e8b8`); the parse and argument-profile tests in
      `job-catalogue.test.ts` (Burokrat contracts).
- [x] 1.2 Burokrat rule `JOB-CATALOGUE` in observe mode through the existing rule framework:
      malformed entry, duplicate id, absent entrypoint, expired estimate against the supplied
      instant, envelope below calibrated p95, unbounded containers — test: one fixture per
      failure; negative: drop the `until` comparison and the 2026-12-02 fixture passes.
- [x] 1.3 Twilight glossary terms (J1), the names page note that a host pool is a capacity
      pool of one host, platform-map lines for reconciliation items 4, 8, 14 and 16, and the
      refactoring queue's heavy-lock item marked closed-for-enrolled-hosts.

## 2. Ledger extension and admission (needs 1.1; `src/resources/runtime.ts`)

- [x] 2.1 Extend the managed-resource ledger and configuration with `cpuCores` and `memoryGib`
      budgets and typed headroom, named exclusive units (distinct canonical paths), the pool
      mode and enrollment identity, and the use kind `host_job` admitted host-locally (J4, J5)
      — test: `ops pool init` refuses an existing ledger, a readable-by-others config, a budget
      above `MemTotal`, duplicate unit paths; an existing worktree use and a host job reserve
      from one vector; negative: drop the host-local path and watch the gate wait on a refusing
      WBS fixture. Done on `ResourceRuntime.initialize`, which `resources init` calls; the
      `ops pool init|inspect` spelling arrives with slice 3's `ops` namespace (verify.md
      Slice 2, A13).
- [x] 2.2 Admission: vector fit, exclusive units, exit 73, oldest-fitting-first with atomic
      overtake counting and the oldest barrier, deadlines, wait-zero refusal, dead-ticket
      reclaim (J5, J6) — test: the spec scenarios; `fc.asyncModelRun` over admissions, exits,
      deadline crossings, cancellations, simultaneous contenders, several barriers, calibration
      and crashes from several processes, with sabotage proofs (drop `BEGIN IMMEDIATE`, drop the
      unit check, drop the barrier, release on launcher death) each watched red before the slice
      lands (J18).
- [x] 2.3 Settlement per reservation entry with terminal evidence (J2'): process group terminal
      through the runtime's pidfd and `/proc` inspection, declared containers gone, tmp
      directory verified removed, `gate_tree` verified at its resting commit and clean; one
      transaction with the outbox event — test: the surviving-child and dirty-tree scenarios;
      negative: settle memory on exit code alone and watch the surviving-child test admit over it.

- [x] 2.4 Follow-up (seen in slice 6c's full `twilight-dash:test`): `host-jobs.test.ts`'s
      `a replaced tmp directory or symlink stays charged and untouched` failed once under
      full-suite load (expected `blocked`, received `released`), then passed alone three times.
      `rmdir` then `mkdir` can reuse the inode, so a tmp directory's device and inode identity
      does not prove it is the original. The identity should include ctime or birth time, or a
      content marker — test: replace the directory with one that reuses the inode; negative:
      compare dev and inode only and watch the replacement be released.
      Done in slice 6e: a content marker (`HostJob.tmpMarker`, `.dash-tmp-identity`, S6E-A1,
      S6E-A2); `a replacement directory that reuses the inode stays charged and untouched`.

## 3. Measured runs (needs 2)

- [x] 3.1 `ops job run`: scope through the runtime's FD-gated launch, counters read and identity
      persisted before the gate opens, `MemoryHigh`/`MemoryMax`, private `TMPDIR`, the
      environment of J7, ten-second samples, observation boundary alive through the final
      sample and durable record, telemetry and ledger-write failures recorded apart, exit code
      pass-through, 128 + signal — test: a real scope on the Linux runner reading its own
      `memory.peak`; a one-second payload; negative: stub `systemd-run` answering "Failed to
      connect to bus" and watch exit 70 before the payload (J8); make `memory.peak` unreadable
      at the gate and watch 70; tear the scope down early and watch the recording failure.
      Proven on the workstation and, through the fake scope seam, on any Linux runner; host-proven
      only once slice 6 runs it on h2puni (the gate hosts run systemd 259 and the `(sd-pam)` and
      `sshd-session` processes review F1 found). Follow-up: settlement still runs `git status`
      and a synchronous `docker ps` inside the ledger's write lock; move those reads before the
      transaction and re-check identities inside it (review F6; the launcher now polls once a
      second). Follow-up: `cli.ts` loads every command module before dispatch, so a delegated
      command's usage refusal and `ops job run` itself pay about 3 to 5 s of imports (the
      resource runtime and `@wbs/contracts` about 3 s, the activation store about 2 s,
      measured 2026-11-02); import each handler's module lazily, keeping the dispatcher
      canaries (review R6).
- [x] 3.2 Declared container bounds (J16): labelled and bounded containers sampled through the
      docker adapter's reading as advisory evidence; unlabelled or unbounded starts during the
      window recorded `attribution_incomplete` — test: a real short-lived bounded container and
      an unbounded one against a local daemon; negative: drop the bound check and the unbounded
      run counts as complete. The reading is `src/ops/containers.ts` over the compute module's
      exported client helpers: the docker adapter's parsers are module-private and
      `src/compute` belonged to slice 5's worker (verify.md Slice 3, S3-A9). `watch` still
      settles a declared-bound job with `declaredContainersOnly` (S3-A10).
- [x] 3.3 `ops job status` (J13) — test: the one-running-one-waiting scenario, exact lines,
      settlement state shown. The scenario's `with-heavy-lock.sh status` half landed with
      slice 6b's observe mode: `ops job status` prints the shell lock's own lines, holder
      `dash-job-<id> <label>` first (verify.md Slice 6b; S3-A12 resolved).

## 4. Calibration, proposal, audit (needs 3)

- [x] 4.1 `ops job calibrate` (drain, whole `allocatable`, no `MemoryHigh`, calibration record)
      and `ops job propose` (nearest-rank p95 per dimension over complete comparable records,
      throttled runs excluded from memory, three-calibration minimum, 1.25, record ids) — test:
      the spec scenarios; negative: lower the minimum to one and watch the refusal test fail;
      include a throttled run and watch the proposal drop. Calibration admission is a
      `calibration` flag on the runtime's host-job request and use (`runtime.ts`: drain fit,
      whole-vector reservation, every unit), not a second path; records gain `calibration` and
      a `toolchain` (`bun <version>+<revision>`). `propose` prints the replacement entry, not a
      JSON patch; duration is reported but has no catalogue field (verify.md Slice 4, S4-A1 to
      S4-A7). Review fixes (#814): each host job persists its `reserved` vector, a
      calibration holds every unit of its type's ids only (S4-A14), and the model generates
      calibrations (J18). Follow-up after #811: slice 5's `hostJobDeclaration` reads
      `job.reserved` and groups `job.units` by exclusive id.
- [x] 4.2 `ops job audit` with the four drift kinds, overruns kept until superseded, and the
      weekly timer units rendered beside the observation units — test: one fixture per kind,
      `no drift` on a clean ledger; negative: age overruns out after five runs and the
      eight-runs-later fixture passes. Units: `ops job render-audit-units` writes the systemd
      user service and weekly timer; installing them is the operator step in
      `docs/resources.md`. Nothing was installed on a host (S4-A8 to S4-A11).

## 5. WBS projection (needs 2; contracts, be-01, fe-01, Dash compute)

- [x] 5.1 `reservedUnits` on the capacity report (additive migration with `down.sql`), the
      `host_pool` binding source in `report-capacity` reading the ledger, re-observed on the
      ledger's change notification — test: reporter test with a fixture ledger; a pre-change body
      still stored; negative: let reservations overwrite `usageUnits` and watch the
      reserved-beside-measured scenario fail.
- [x] 5.2 `resourceRuntimeUse` v2 with `kind: 'host_job'`, optional planning links, authority
      ownership and reservation entries; `registered` from the outbox after admission,
      `release_verified` only with settlement evidence; deletion of a planning link keeps the use
      (J10) — test: the WBS-down scenario against a refusing fixture server; a v1 use still
      accepted; negative: require a planning link and watch a gate without one fail to register.
- [ ] 5.3 fe-01: reserved units and job names beside the measured figure, states unchanged —
      test: rendering states; eye review per the UI acceptance rule. Code and rendering tests
      landed in slice 5 (verify.md Slice 5, S5-A16); open only for Dany's eye review.

## 6. Transition on the gate hosts (operator and code)

- [x] 6.1 `run_heavy_job` in `bin/heavy-lock-lib.sh` (J12, J13): enrolled branch, type required,
      fixed path, config-missing-beside-ledger is 70, budgets forwarded as flags, outer shell
      returning status; the four launchers here and `puni-pr-00`'s `build-release.sh` call it —
      test: new `bin/heavy-lock.test.sh` cases for the enrolled branch; every existing case
      passes unchanged against `with_heavy_lock`; the gate's trap-runs-once scenario; negative:
      let a variable choose the mechanism and watch the opt-out case fail. Done for the four
      launchers here (cases 40 to 45; verify.md Slice 6a); `puni-pr-00`'s `build-release.sh` is
      owed by that repository. Observe mode itself (a Dash job under the complete shell-lock
      protocol, one wait budget) and the concurrent-mode singleton guard are Dash's side and
      landed in slice 6b: `ops job run` queues through the library's own `with_heavy_lock`
      (verify.md Slice 6b, S6B-A1). The fixed pool root `/home/puni1/.local/share/dash/host-pool`
      is what 6.3's role must write (S6-A1).
- [x] 6.2 Five-launcher conflict inventory (J3): canonical paths, ports, release artifacts,
      caches, build engines, cross-type pairs; each conflict isolated or an exclusive unit; the
      gate split into outer launcher and admitted payload reading `DASH_JOB_UNIT_GATE_TREE`
      (J15); the solver smoke's containers bounded and labelled (J16) — test: two gates and a
      gate beside a release build driven concurrently against real launchers with distinct
      trees; negative: remove the tree variable and watch the enrolled payload refuse 64. The
      inventory is `docs/infra/heavy-job-launchers.md`; the concurrency test is
      `src/ops/launchers.test.ts` (namespace, fake scope). Still serialised by J16 until bounded
      and labelled: the supervisor's managed solver containers, the orphan proc tests, Caddy in
      `mcp-body-limit.test.ts`; `dagger_engine` needs a token Git tree unit until Dash has a
      non-tree unit kind (S6-A7).
- [x] 6.3 `gate_host` role: linger on, pool config, ledger directory, second gate tree,
      `validate` runs `ops job audit`; h2puni disk cleaned first per the recorded order — proof:
      two converging applies, `changed=0` on the second, on both hosts, 2026-11-05; verify.md
      "2026-11-05 token-unit apply converged on both hosts".
- [x] 6.3a Code (slice 6c): the role turns linger on, creates the empty fixed pool root and
      `~/.config/dash`, the `dagger_engine` token unit and two more full clones with one frozen
      install each, `~/puni-00-gate-tbf2` (the second `gate_tree`) and the launcher-only
      `~/puni-00-gate-launcher`. It refuses to clone below 5 GiB free per missing checkout plus
      10 GiB. It writes `host-pool.json` only where `puni_gate_host_pool_enroll` is true, since
      the file enrolls the host. `validate` reads linger, the checkouts, the token unit, the
      configuration's mode, owner and shape, and the units, then runs `ops pool inspect` and
      `ops job audit` once a ledger exists. No host was touched; the apply, the h2puni cleanup
      and the converging proof stay in 6.3 (verify.md Slice 6c, S6C-A1 to S6C-A25).
  - [x] 6.3b h2puni sudo exception (2026-11-04, H2-A1): `puni1` on h2puni has passwordless
        sudo, which the dev poller and monitoring scripts use, so validate's no-sudo assertion
        would fail every apply. `puni_gate_account_may_sudo` (default false, set only on h2puni
        in the inventory) swaps it for an assertion requiring the state the strict check would refuse (the `sudo` group or
        `sudo -n` succeeding), so a stale
        exception fails. Debt: the gate-host isolation property does not hold on h2puni until
        those callers leave `puni1` and the flag is removed (verify.md, "2026-11-04 h2puni
        apply, blocked"). The delta MODIFIES the `gate-host` requirement that only the
        unarchived `gate-host-role` change defines, so archive `gate-host-role` before this
        change or the archive refuses the delta.
  - [x] 6.3c Authorized keys one per line (2026-11-04, H2-A7): apply 1 on h2puni wrote the
        five keys as one line and locked out all callers but the first; the role now renders
        `authorized_keys.j2` to a staged file, counts its `ssh-keygen -lf` fingerprints against
        the list before installing it, validate repeats the count on the live file, and
        `~/.cache` stays 0700 (verify.md, "2026-11-04 h2puni apply 1 — authorized_keys
        incident (H2-A7)").
  - [x] 6.3d Operator half on `main` `149e6e85b` (2026-11-05): h2puni converged (apply 1
        `changed=1`, apply 2 `changed=0`, validate `failed=0`), and h4claw was re-applied with the
        same numbers. Both stay unenrolled (verify.md, "2026-11-05 role converged on both hosts").
  - [x] 6.3e `docker_build` token unit and h2puni's launcher checkouts (PR #869): the role creates and validates a second token unit
        `~/.local/share/dash/units/docker_build` and lists it in `exclusiveUnits`, because
        puni-pr-00's `website-dev-build` declares it; h2puni's inventory sets
        `puni_gate_pool_launcher_checkouts` to the launcher checkout and `~/wbs-dev/src`. Applied
        at `main` `5150237fc` on h2puni and then h4claw (2026-11-05): apply 1 `changed=1` for the
        new unit only, apply 2 `changed=0`, validate `failed=0`; both still unenrolled, so
        `ops pool init`, which pins the unit list, comes after (verify.md, "2026-11-05 token-unit
        apply converged on both hosts").
- [ ] 6.7 A user-level systemd unit for `twilight-dash resources watch` on each gate host with
      `Restart=always` and `KillMode=process` (beside the observation units of 4.2). It
      lands before 6.4, because observe mode needs a running `watch` (review H1 of #818). A host
      job whose compute outlives its launcher keeps the shell lock until `watch`, or an
      operator's `resources sweep`, removes its hold file. The concurrent-mode guard's holder
      must outlive a restarted `watch`, which the default `KillMode=control-group` would kill
      (S6B-A8). A `watch` stopped by a refusal past the host-job retry bound (S5-A20), or by any
      other modelled stop, must come back, so the outbox and cleanup-request pulls do not
      stall. The deploy order (WBS before Dash) is in
      `apps/twilight-structure/twilight-dash/cli/docs/resources.md`. Proof: kill the process and
      watch systemd restart it with the guard holder surviving; a converging `gate_host` apply
      reports `changed=0` the second time.
      Open, state as of 2026-11-08 22:50Z. Limited observation on h4claw only (verify.md,
      "2026-11-08 h4claw enrolled in observe mode"): the watch unit was installed and running
      after enrollment, with `NRestarts=2` and one recorded 30 s `RestartSec` gap. This is not the
      proof. The kill was not observed, and two automatic restarts do not prove an operator kill
      (EV-A2). The holder-survives clause is vacuous in observe mode (EV-A3). A `--tags validate`
      is a read-only probe, not a converging apply (EV-A1). Owed on each gate host: an observed
      kill with its before and after `systemctl --user show` and `ops pool inspect`; the guard
      holder surviving a restart, which needs concurrent mode (6.5); and the PLAY RECAP of a
      second plain enrolled apply with `changed=0`. h2puni is not enrolled. The Restart decision
      is taken (2026-11-12): SIGTERM cancellation (exit 0, `resources/command.ts`) is a stop
      that must come back, so the template has `Restart=always`, and `systemctl --user stop` is
      the one modelled stop that stays down (`man systemd.service`, Restart=: a service "stopped
      with systemctl stop or an equivalent operation" is never restarted).
      `gate-host-pool.test.ts` pins `always`. A host keeps `on-failure` until its next
      converging apply, and the kill proof above is still owed under `always`.
      h4claw, 2026-11-12 (verify.md "2026-11-12 h4claw restart proof"): converging apply `changed=2`
      (the unit file and the daemon-reload) then `changed=0`; an observed `kill -9` of the watch's
      `MainPID` with systemd restarting it 30 s later (`NRestarts` 0 → 1) and `ops pool inspect`
      identical before and after; `--tags validate` `changed=0`. h2puni, 2026-11-17 (verify.md
      "2026-11-17 h2puni enrolled"): the same proof on the enrollment visit, `kill -9` at 20:44:54Z,
      active again at 20:45:24Z with `NRestarts` 0 → 1. Still owed: the guard holder surviving a
      restart (concurrent mode, 6.5).
- [x] 6.7a Code (slice 6c): the role installs `dash-resources-watch.service`
      (`Restart=always`; `on-failure` until 2026-11-12, see 6.7; h2puni's unit carries `always` since
      its 2026-11-17 apply; `RestartSec=30`, `KillMode=process`,
      skipped until the ledger exists) and the audit pair `ops job render-audit-units` renders. It enables them on an
      enrolled host and never starts them. The restart proof on a host stays in 6.7
      (verify.md Slice 6c).
- [ ] 6.4 Enroll h2puni and h4claw in observe mode, **only once 6.7's `watch` unit is installed
      and running on that host** (an observe-mode hold left by a dead launcher is released by
      `watch` or `resources sweep`, nothing else); run every launcher through `run_heavy_job`
      for a week; calibrate the five types cold and warm; open the catalogue PRs from `propose`.
      During the first observe-mode gates, measure the peak memory and CPU of the solver smoke's
      four bounded containers (`wbs-solver`, `registry:2`, the two clients; `docker stats` through
      the run record's container samples) before any type runs with `enforcement: cap`: their
      `--memory 1g --cpus 1` is the declared `gate` bound, applied only inside a Dash job and not
      yet measured (slice 6a review F4).
      Enrollment half DONE: h4claw 2026-11-08 (verify.md "2026-11-08 h4claw enrolled in observe
      mode"), h2puni 2026-11-17 (verify.md "2026-11-17 h2puni enrolled": apply `changed=4` then
      `changed=0`, `ops pool init`, units started, `--tags validate` `ok=31 changed=0`; allocatable
      6 cores, 9 GiB, 12 disk units, 4 slots). Open: the observe week on both hosts, the five
      calibrations (`gate` on h4claw: job 22ce2369 ended 2026-11-17 21:02Z, see 6.14; the armed watcher
      runs the three calibrations once its hold is reclaimed), the catalogue PRs. `gate` is
      calibrated on both hosts: h4claw 2026-11-20 (6.25), h2puni 2026-11-23, landed 2026-11-24
      (verify.md "2026-11-24 h2puni calibration landed (task 6.25 follow-up)",
      A-CAT-GATE-2HOSTS-1); the other four types are still estimates.
- [x] 6.5a Code (slice 6b): `ops pool switch-mode concurrent|observe`, with `--release-guard`
      and `--allow-empty`: the intake fence on new tickets (queued ones keep their place,
      S6B-A16), the pool and shell-lock drain, launcher shim verification (library, `bin/`
      clean, every `bin/*.sh` entrypoint calling `run_heavy_job`), the atomic flip with its
      operator record; the `resources watch` singleton guard, with the guard re-checked before
      launch and a lost guard marking the running jobs `attribution_incomplete`. In concurrent
      mode a job is admitted beside unreleased **compute** only when its type and every
      running type are in `concurrencyEligible`. Tree and tmp entries still charged do not
      count, since a job whose compute has settled is no longer running. An id that no
      launcher catalogue names is refused **64 at init and at every open**. Mode, guard,
      eligibility and the shell lock appear in `status` and `inspect` (verify.md Slice 6b).
- [ ] 6.5 Operator: `ops pool switch-mode concurrent` on each host after the five-launcher checklist,
      with the singleton guard held; two-job concurrent validation recorded in `verify.md`
      (planned proofs apart from observed evidence); decide when a failing `JOB-CATALOGUE`
      blocks `ops job run`; update `docs/runbook-h2-heavy-lock-owner.md`,
      `docs/infra/gate-hosts.md`, `AGENTS.md` Gate and `LLM_README.md`. The per-type
      concurrency flag the switch relies on (slice 6a review F3) is implemented in slice 6b
      (6.5a): `host-pool.json`'s `concurrencyEligible`, default `[]`, refused **64 at init and
      at every open** for an id no launcher catalogue names (S6B-A17, S6B-A22). `gate` and
      `test-queued` stay unlisted until their J16 gaps and their shared checkout `.nx` cache
      are covered (`docs/infra/heavy-job-launchers.md`; the shared cache closed by 6.12).
- [x] 6.6 Uninspectable same-user processes outside host jobs (review F1): hold inspection
      refuses any same-user process whose `/proc/<pid>/fd` is access-denied. Host-job settlement
      now records such a process outside the job's scope as `uninspectable_outside_scope`, but
      worktree cleanup and `ops pool init`'s unit check still throw `cannot inspect process PID`
      on every host where `(sd-pam)` or `sshd-session` runs as the account, which is every host
      with a user manager. Decide their rule (a worktree use has no scope to compare against),
      then prove it outside a namespace before slice 6 enrolls h2puni: `ops pool init` there
      refuses until this is done. Done by J19 (design.md): `resource-holds.test.ts` outside any
      namespace; `ops pool init` now succeeds beside this workstation's own `systemd --user`
      (PID 2327) and `(sd-pam)` (verify.md Slice 6a).
- [x] 6.9 A user timer that keeps `~/puni-00-gate-launcher` fresh (`git fetch` and
      `checkout --detach origin/main` while no job runs from it, then a watch restart); until it
      lands that is a manual operator step (`docs/infra/gate-hosts.md`, S6C-A20) — test: the
      timer refuses while a job launched from the checkout runs. Done (S6D-A4 to S6D-A7):
      `gate-launcher-refresh.timer` runs `bin/gate-launcher-refresh.sh`; proof: with its refusal
      removed, `gate-launcher-refresh.test.sh` case 1 moved the checkout under a working process
      (`want exit 75, got 0`). Owed: one converging role apply per host installs the refresh units;
      the timer is enabled at enrollment (step 5).
- [x] 6.10 A nested `run_heavy_job` inherits the outer job's `HEAVY_LOCK_LABEL`: a `test:queued`
      or solver publish started inside an admitted gate payload is labelled as the gate, on the
      legacy lock and in Dash alike (found by slice 6c's h2puni gate on 37ca6254a, where
      `launchers.test.ts` saw `--label gate:37ca6254`). `run_heavy_job` should refuse a nested
      call, or re-label it `<outer label>/<own type>` when `DASH_JOB_ID` is already set — test:
      a launcher run inside a fake admitted job records the derived label; negative: drop the
      check and watch it record the outer label. Done (S6D-A1): `run_nested_heavy_job` re-labels a
      type without exclusive units and refuses 70 one with units or outside its job's scope; proof:
      with the branch removed, case 49a got `gate:abc` and Dash's `--label gate:abc`.
  - [x] 6.10a Check admission, not only placement: the scope check passes a same-account
        `systemd-run --user --scope --unit dash-job-<id>` (review of #873). Ask the ledger for a
        running job with that id before running nested — test: a fake scope of that name with no
        such job is refused. Done in slice 6e: `ops job admission` (`ops/admission.test.ts`) and
        `bin/heavy-lock.test.sh` cases 49h–49k (S6E-A3).
- [x] 6.12 test-queued runs in a gate tree: a unit on the launcher checkout is impossible
      (`inspectHolds` refuses a unit any same-user process has as cwd, and the watch, the audit
      and every `ops job run` sit in `~/puni-00-gate-launcher`), and a new unit kind means
      re-enrolling every host (#925). Decided 2026-11-12: the type names `gate_tree` and the
      profile `<sha>`, and `bin/test-queued-payload.sh` resolves its tree and commit as the gate
      payload does, running the frozen install and `nx run-many -t test` there — test: an
      enrolled run lands in an admitted unit and returns it; negatives: 64 without the unit
      enrolled, for an inherited unit unenrolled, and for no, two or a non-commit argument; a
      nested `test-queued` is refused 70. Done in PR #928 (verify.md, task 6.12).
- [x] 6.8 Replace S5-A11's ledger-row settlement digest with the run record's: the run record
      (slice 3, #809) carries `descriptorDigest` and no durable locator, so this needs a locator
      for the run record and a decision on which digest WBS keeps — test: a returned host job's
      evidence names the run record; negative: send the ledger-row digest and watch WBS refuse it.
      Done in slice 6f (S6F-A1): locator `dash-host-job-run://<enrollmentId>/<jobId>`, digest the
      SHA-256 of the record's stored gate entry, `not_created` for a job with no run record;
      be-01 refuses the ledger-row evidence `400 invalid_body`.
  - [x] 6.8a An operator command that drops one permanently refused event from the authority
        outbox, naming it and the refusal (pre-existing gap; S6F-A4: a moved old-shape host-job
        event refused by a newer be-01 otherwise blocks every later event of the authority) —
        test: a refused event is dropped and the next one publishes; negative: the command
        refuses an event WBS has not refused. Done in slice 6g: `ops outbox drop` and ledger
        version 3 (`event_refusals`, `dropped_events`); later events take one sequence less
        (S6G-A1 to A6, `ops/outbox-drop.test.ts`).
    - [x] 6.8b Re-send the named event once and require a fresh `400` before dropping it (review
          of #878 F1): the stored refusal row is the only evidence today, and a `watch` that
          crashes between WBS accepting the event and the publish mark leaves it stale — test:
          an event WBS now accepts is published by the drop's re-send, not dropped. Done in
          slice 6h (S6H-A1 to A4): `2xx` marks it published, `409` refuses 64, no answer or
          another refusal 70; the journal's `refusal.confirmedAt` is the fresh `400`.
- [x] 6.11 Throttle detection and runtime bound (the h4claw gate held 58 h under `MemoryHigh`
      with nothing in Dash noticing; numbered 6.11 because 6.8 is the settlement digest): an
      `ops job audit` `throttled` drift, printed first; `throttled (memory.events high <n>)` on
      the `ops job status` line; an optional catalogue `maxRuntimeMinutes` that `ops job run`
      ends with SIGTERM, SIGKILL after the settle budget, and exit 124; `gate` bounded at 480 —
      tests: `audit.test.ts`, `status.test.ts`, `job-run.test.ts` (the runtime bound),
      Burokrat `job-catalogue.test.ts`; negatives in verify.md. Done in PR #927.
- [x] 6.13 Gate containers attributed (J16): the supervisor's managed solver containers, the
      orphan proof's callers and Caddy in `mcp-body-limit.test.ts` run bounded and labelled
      inside a Dash job, their argv unchanged outside one — test: each call site's argv carries
      `--cpus 1` (and `--memory 1g` where the starter sets no memory of its own) and
      `puni.job=abc` with `DASH_JOB_ID=abc`, and none of them without it; negative: drop the
      branch and watch it fail. Done in PR #929 (slice 6i): `host-job-container-bound.ts`
      in tool-remote-scripts. `docker build` stays unattributed, and the peaks stay unmeasured
      until 6.4, so `gate` stays out of `concurrencyEligible`.

- [x] 6.14 End a job cgroup-wide at the runtime bound, lifting `MemoryHigh` first (incident
      2026-11-17, h4claw job 22ce2369, verify.md): an operator `SIGTERM` to the launcher ended the
      launcher but left the scope active for hours with the payload in D state under
      `mem_cgroup_handle_over_high`, until `systemctl --user kill --signal=SIGKILL <scope>` ended
      it in 17 s. Two gaps: `killSession` is `process.kill(-pid, signal)`, which reaches the
      leader's process group only while the scope also holds `setsid`'d descendants (the nx
      daemon, a stray `git checkout`); and a handled or trapped SIGTERM under the `memory.high`
      throttle runs its handler at 2 s per return to user mode, so the settle budget passes before
      a clean exit. `ops job run` therefore ends a job at the bound in three steps: raise the
      scope's `MemoryHigh` to `infinity` (the operator form is
      `systemctl --user set-property --runtime <scope> MemoryHigh=infinity`), SIGTERM the
      process group, then after the settle budget
      `systemctl --user kill --signal=SIGKILL <scope>` (the cgroup-wide kill the runbook names)
      instead of a group SIGKILL; the operator runbook names the same three steps for
      a manual end. Test: a payload that `setsid`s a child in `job-run.test.ts`'s namespace leaves
      no process in the scope after the bound; negative: with the group kill restored the child
      survives and the test fails. Done (PR #942, verify.md 2026-11-18): `endPayload` lifts,
      SIGTERMs and SIGKILLs the scope, and `killLeftovers` SIGKILLs what is left once the leader
      exits; negatives `members` `[93]` and `[90]` against `[]`.
- [x] 6.15 `sweep` settles a dead launcher's job with real container evidence (incident 2026-11-17,
      h4claw job 22ce2369): after a cgroup-wide SIGKILL ended every process, the job stayed
      `running … settlement unknown` with 4 cores, 6 GiB and a gate tree reserved, because
      `ResourceRuntime.sweep` settled with `declaredContainersOnly`, which never clears a type that
      declares a containers bound; only `ops job run` read Docker. Now the runtime carries the
      evidence `useContainerEvidence` injects and `resources watch` / `resources sweep` inject
      Docker's reading when the CLI is on `PATH` (`resources/container-evidence.ts`, shared with
      `ops/containers.ts`). Test: `sweep-container-evidence.test.ts` (four cases, one through `runResources` with a
      stub `docker` on `PATH`); negative: with
      `declaredContainersOnly` restored in `sweep`, `Expected: "released" Received: "held"`.
- [x] 6.16 Tmp removal accepts hard links that stay inside the directory (incident 2026-11-17/18,
      h4claw, twice, PR #943): be-01 backup fixtures hardlink `wbs-backup-*/wbs.db` to its
      `.original` twin inside the gate's `$TMPDIR`, and the remover refused every `nlink>1` file,
      so every gate left its tmp entry `blocked` with its disk units charged. `removeDirectory`
      now surveys the tree first and refuses only an inode with a link outside it. Test:
      `host-jobs.test.ts` in-tree links released, an in-tree pair with an outside third link
      blocked and untouched; negative: with the single-pass guard restored, the first sees
      `descriptor-relative removal refused`.
- [x] 6.17 tool-fleet gate tests are host-independent: a registry host's root-owned /etc/puni
      (EACCES) and a test user whose gid differs from its uid (h4claw) no longer fail the gate
      (PR #944). `registry-managed-journal.test.ts` accepts `ENOENT` or `EACCES` only from the
      enrollment `realpath`; in `registry-maintenance-channel.test.ts` the acceptance case runs
      where uid == gid and a new same-uid, different-gid refusal case runs where uid != gid, so
      one of them runs on any host (lock verification itself is proven only where uid == gid);
      negatives: the two h4claw calibration failures, reproduced under `sg docker` (verify.md,
      2026-11-18).
- [x] 6.18 host gate payload skips the tool-remote-scripts canonical test batch (A-GATE-REMOTE-1;
      PR #946; issue #945): the hosts run the remote model family 2.5-4x over its fixed budgets,
      so the gate took 9+ h and failed deadline-bound cases. `bin/h2puni-gate-steps.sh` excludes
      `tool-remote-scripts` from the first `run-many` and runs its `lint`, `typecheck` and `build`
      on their own line; CI's isolated leaf jobs stay the authority. Test: `toolchain-pins.test.ts`
      pins both; negatives: the pre-6.18 script and the line deleted alone (verify.md, 2026-11-18).
- [x] 6.19 host gate payload runs nx with --parallel=1 (A-GATE-PARALLEL-1; PR #947): at
      `--parallel=2` the trimmed gate's true peak exceeds h4claw's 15 GiB (OOM kill 59 min into a
      calibration). `bin/h2puni-gate-steps.sh` runs all three `run-many` lines at `--parallel=1`.
      Test: `toolchain-pins.test.ts` pins the three lines; negatives: the `--parallel=2` script
      and each later line restored alone (verify.md, 2026-11-18).
- [x] 6.20 J19 hold tests start their predating holder outside the gate's own Dash job scope
      (PR #950): under the host gate the test process runs in a `dash-job-<uuid>.scope`, so a
      plainly spawned non-dumpable holder shared it, counted as Dash-owned work and was refused
      (h4claw calibration job 0650f314, main 4cace4ed9). When its own cgroup is a Dash job scope,
      `resource-holds.test.ts` starts the two predating holders in a fresh user scope
      `j19-holder-<uuid>` through `systemd-run --user --scope`, and skips with a reason naming
      the cgroup only when that is unavailable there; production code unchanged. Negative: the
      unmodified file under a fake `dash-job-<uuid>.scope` on the laptop failed both tests as on
      h4claw (verify.md, 2026-11-18).
- [x] 6.21 gate hosts install docker-buildx; the solver smoke refuses the legacy builder inside a
      job (PR #951): without the buildx plugin, Ubuntu's `docker.io` 29.1.3 runs the smoke's
      `docker build` on the legacy builder, whose per-step intermediate containers carry no
      `puni.job` label, so `ops job propose` excluded every gate record as "container attribution
      incomplete" (h4claw job ef8e1ce6). The `gate_host` role installs `docker-buildx` pinned at
      `puni_gate_docker_buildx_version`, asserts it with `dpkg-query` and validates
      `docker buildx version` as `puni1`; inside a Dash job `solver-image-smoke.sh` refuses to
      build when `docker buildx version` fails and forces `DOCKER_BUILDKIT=1`, and, since the
      smoke is the gate's last step, `bin/h2puni-gate.sh` refuses 70 on an enrolled host before
      queueing. Tests: `ansible.test.ts`,
      `solver-image-smoke.test.ts`, `launchers.test.ts`; negatives: the pre-6.21 role, the probe with its status
      masked, the smoke without its guard or export, and the launcher without its preflight (verify.md, 2026-11-19). A fleet apply on h2puni and
      h4claw follows the merge (S21-A2).
- [x] 6.22 host-service containers beside a job are attributed when labelled and bounded
      (A-ATTR-HOSTSVC-1; PR #952): h2puni's hourly goaccess cron and the `keinos/sqlite3`
      backups start containers without `puni.job`, so every gate longer than an hour recorded
      an unlabelled container. A container labelled `puni.host-service=<name>` with `--memory`
      and `--cpus` is now verdict `host-service` (name and bounds in the run record), leaves the
      attribution complete and is listed by `ops job audit`; without a bound it stays
      `unlabelled`; `puni.job` wins. Tests: `containers.test.ts`, `run-records.test.ts`,
      `audit.test.ts`, `propose.test.ts`, `job-run.test.ts`; negatives: each new check removed
      in turn (verify.md, 2026-11-19). Changing the host scripts follows the merge (S22-A2).
- [x] 6.23 tmp telemetry tolerates unreadable subtrees; completeness per dimension
      (A-TMP-TELEMETRY-1; PR #953): the gate's own be-01 test leaves a mode-0 `inaccessible`
      directory under `TMPDIR`, so the tmp walk's EACCES voided h4claw's first complete BuildKit
      calibration e15a97eb whole. The walk now lists unreadable subtrees (`tmpUnreadable`, at
      most 32, the rest counted) and counts the rest as a lower bound; the tmp directory itself
      absent or unreadable is still a telemetry failure. `dimensionStandings` (`measures.ts`)
      makes such a record complete for memory, CPU and duration and a tmp lower bound;
      `ops job propose` names it `tmp lower bound only` and falls back to lower bounds for
      tmp only below three measured records, never lowering the entry and marking the
      provenance `tmpDiskGibLowerBound: true` (Burokrat `JobType`); `ops job audit` notes the
      paths, keeps them out of `waste` and never judges tmp waste for a marked entry. Old
      samples load with no paths. Tests: `scope.test.ts`, `measures.test.ts`,
      `propose.test.ts`, `audit.test.ts`, `run-records.test.ts`, `job-run.test.ts`,
      Burokrat `job-catalogue.test.ts`; negatives: each new check removed in turn (verify.md, 2026-11-19).
- [x] 6.24 a job's leftover scope processes are ended before tmp settlement
      (A-SCOPE-LEFTOVER-1; PR #954): every gate calibration left `node serve.cjs` test servers
      in `dash-job-<id>.scope` after an exit 0, holding `TMPDIR`, so tmp stayed blocked until an
      operator SIGKILLed the scope. Once the leader has exited and its session has no live
      member, and after the run's end time and the ledger's exit are taken, `endLeftovers`
      (`ops/job-run.ts`, absorbing the bound's `killLeftovers`) counts the scope's cgroup
      subtree (`scopeSubtreeMembers`, `ops/scope.ts`), describes up to eight of its own members
      (`leftoverMembers`), sends SIGTERM to the scope, SIGKILL after 10 s, waits up to 20 s for
      it to empty, and records `leftoverProcesses` (`none`, `SIGTERM`, `SIGKILL`, `timeout`,
      or `signal-failed` and `unverified` with their failure); every other outcome than the
      first three leaves tmp blocked and says so. `ops job status` and `ops job audit` print the
      note. Tests: `scope.test.ts`, `run-records.test.ts`, `audit.test.ts`, `status.test.ts`,
      `job-run.test.ts` (fake seam, and the real seam outside the namespace); negatives: each
      new check removed in turn, Fable review fixes included (verify.md, 2026-11-19). The host
      proof follows the next calibration (S24-A3).
- [x] 6.25 the measured gate envelope, clamped to the pool (A-ENVELOPE-CLAMP-1; PR #955):
      three complete h4claw gate calibrations (29b8b406, 29d3503e, 43923656) proposed 13 GiB
      and 9 cores, which no enrolled pool holds and J5 would refuse 73 on every gate.
      `ops job propose` clamps a heuristic figure above the pool's largest admissible envelope
      (`ResourceRuntime.largestEnvelope`) and records `clampedToAllocatable` and `heuristic`
      (Burokrat `CalibratedProvenance`); `JOB-CATALOGUE` judges a clamped dimension's
      heuristic against its p95 and refuses an envelope above it or an unknown dimension;
      `ops job audit` marks an overrun of a clamped dimension expected, keeps it as drift,
      notes it, never judges it for waste and, up to its heuristic, exits 0 when it is the only
      drift. A clamped dimension reserves the pool's whole allocatable (S25-A7) and its type may
      not be concurrency-eligible; a clamped `memoryGib` runs under `MemoryHigh` at the lower of
      its heuristic and the pool's budget less `memoryBoundHeadroomGib` (default 2), pinned as
      `memoryBoundGib` (S25-A6); `cap` on it is refused by the lint and at launch;
      `CalibratedProvenance` gains `notes`. The `gate` entry lands clamped by hand to h2puni's
      pool: 6 cores, 9 GiB, 11 GiB tmp; MemoryHigh 13 GiB on h4claw, 12 on h2puni. Tests: `propose.test.ts`, `audit.test.ts`, `calibrate.test.ts`,
      `job-run.test.ts`, `status.test.ts`, `host-jobs.test.ts`, `host-pool-mode.test.ts`,
      Burokrat `job-catalogue.test.ts`
      (contract and rule); negatives: each new check removed in turn (verify.md, 2026-11-20).
- [x] 6.26 the gate payload pins the Node heap (A-NODE-HEAP-1; PR #956): Node sizes its
      default old space from the job scope's `MemoryHigh` (2240 MB under 13 GiB on h4claw against
      4288 MB plain), so the first ordinary gate under the measured entry (h4claw job f776195f)
      lost four lint tasks to a heap out of memory its unbounded calibrations never met.
      `bin/h2puni-gate-steps.sh` exports `NODE_OPTIONS` with `--max-old-space-size=4096`,
      keeping inherited options and refusing 78 another heap figure. Test:
      `bin/h2puni-gate.test.sh` case 48; negatives: the pin block deleted, the refusal branch
      deleted (verify.md, 2026-11-20). The host proof is the next gate on a launcher carrying
      this change (S26-A3).
- [x] 6.27 the host gate prunes the solver smoke's BuildKit cache (A-GATE-SMOKE-CACHE-1; PR #965):
      each gate's smoke left 3.72 GB of build cache on h2puni, whose calibration admission needs
      23.62 GB free, so a three-run calibration series refused its second run without an
      operator prune. `bin/h2puni-gate-steps.sh` keeps the smoke's status, runs
      `docker builder prune -af` whatever it was, and exits with the smoke's status, or non-zero
      naming the prune when the prune fails. Test: `bin/h2puni-gate.test.sh` case 49; negatives:
      the prune deleted, its status ignored, the smoke's status dropped, the prune moved above
      the smoke, the smoke unguarded (verify.md, 2026-11-21). Host proof: series 2026-11-22b cold
      on h2puni printed `Total: 3.735GB` after the smoke and warm1 was admitted (S27-A3).
- [x] 6.28 a host-service container removed before its bounds were read is attributed from its
      create and die events (A-ATTR-ENDED-1): h2puni's gate calibration e1b18304 (2026-11-22) recorded
      two `unverified` verdicts, `No such container`, for the hourly one-second
      `keinos/sqlite3` backup snapshots, already labelled and bounded, and was excluded. The
      watch now reads `die` events too; a container `docker inspect` no longer finds, without
      `puni.job` and with a named `puni.host-service`, whose create and die events date a
      lifetime within one sampling interval is verdict `lifetime-bounded`, leaves the
      attribution complete, prints an `attributed` line and is listed by `ops job audit`.
      Without either event time, with a die before its create, or after a longer life it stays
      `unverified`; the job's own removed containers stay `unverified` as before. Tests:
      `containers.test.ts` (stub and real Docker), `run-records.test.ts`, `audit.test.ts`,
      `propose.test.ts`; negatives: each new check removed in turn (verify.md, 2026-11-22). The
      host proof: series 2026-11-22b cold on h2puni, job ad0a8150, attributed the backup container
      from its create event with no attribution gap (verify.md, task 6.28 host proof).

## #945 Remote scratch trial

- [ ] 6.29 Prove the closed scratch selector and enforce verified per-worker tmpfs inside
      the existing private namespace. Keep terminal evidence on the original filesystem and bind
      the scratch medium and scope memory to the receipt. Exercise native wrong-mount, exhausted
      scratch, and scope-admission negatives. Verify the original disk route and compare the
      measured trial separately before considering use in the gate.
