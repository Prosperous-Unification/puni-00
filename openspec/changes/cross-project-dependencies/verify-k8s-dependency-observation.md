# Kubernetes dependency observation transport — B1 verification

Base: `278957849f7e204b87ddb228b8c4c885d9c10877`, isolated clone `/tmp/puni-b1-observation`.

This packet adds observation transport only. The release state machine, schema Jobs, migration capture, rollback, exposure and journal transitions are unchanged. Task 10.2 remains open for B2 storage fencing and B3 atomic admission/exposure/recovery integration. No deployment, activation or live Kubernetes runtime acceptance is claimed.

## TDD and source execution

Initial command/decoder and observation tests failed with missing-module errors before implementation (exit 1). The subsequent fresh-Job fixture and injected stale/foreign/replaced evidence cases passed after implementation. Adapter tests exercise `kubectlEffects` through a subprocess API fixture; those fixtures do not enforce Kubernetes mounts or run an actual image digest. Exact emitted command tests execute the real argument-free backend capability executable with inherited `DB_PATH` and verify no database creation. Store tests run all real migrations, then execute the emitted coordinator scanner against the source family. A committed dormant transition held only in retained WAL is observed; source main/WAL/SHM bytes and directory entries stay identical. ENABLED-empty, historical, absent, unreadable and malformed sources refuse. Non-root UID is asserted for unreadability.

## Watched failures

Each B1 mutation ran independently and produced exit 1. The [observation checks](evidence/b1-observation-checks.py) retain the suite, Bun title filter and reported failure count for each omitted guard. To compare these selectors with a restored run, execute from the repository root:

```sh
bun test --preload ./tools/test/scratch/preload.ts --timeout=10000 --reporter=junit --reporter-outfile=/tmp/b1-observation.xml tools/tool-deploy/src/k8s/dependency-observation.test.ts tools/tool-deploy/src/k8s/execute-adapter.test.ts tools/tool-remote-scripts/src/lib/dependency-preflight.test.ts
python3 openspec/changes/cross-project-dependencies/evidence/b1-observation-checks.py /tmp/b1-observation.xml
```

The last two columns distinguish how many cases failed under the historical mutation and how many pass under its selector today. The six capability mutations shared a broad selector. These fixtures exercise local transport rejection.

The completion-condition negative includes both Complete and FailureTarget flags so removal of the failure guard is not hidden by an unrelated incomplete-Job timeout. The task deadline negatives return valid support after the injected stall, and assert elapsed time, so a late decoder failure cannot masquerade as deadline enforcement.

## Commands and results

- `BUN_TMPDIR=/tmp bun install --frozen-lockfile`: exit 0, 1801 installs checked across 1648 packages. Initial install without the temp override failed on a read-only temporary directory.
- Final focused source/adapter suites: `cd tools/tool-deploy && bun test --preload ../test/scratch/preload.ts --timeout=10000 src/k8s/dependency-observation.test.ts src/k8s/execute-adapter.test.ts`: exit 0, 152 passed, 0 failed.
- `NX_DAEMON=false NX_ISOLATE_PLUGINS=false bunx nx run tool-deploy:test --outputStyle=stream`: sandbox run failed at local HTTP/socket fixtures; authorized outside-sandbox rerun exited 0, 916 tests passed, 0 failed at that checkpoint. Later edits add independent image/diagnostic tests and proof comments; final focused source/adapter checks cover those changes.
- `NX_DAEMON=false NX_ISOLATE_PLUGINS=false bunx nx run tool-remote-scripts:test --outputStyle=stream`: sandbox prerequisite failed on Docker socket access; authorized outside-sandbox rerun exited 0, 896 tests passed, 2 skipped, 0 failed, including the pinned Caddy prerequisite.
- Both Nx lint targets passed after project-graph generation. A preliminary direct ESLint invocation lacked the Nx project graph and was superseded by these target checks.

- `NX_DAEMON=false NX_ISOLATE_PLUGINS=false bunx nx run-many --targets=typecheck,build --projects=tool-deploy,tool-remote-scripts --outputStyle=stream`: exit 0, both projects and their seven prerequisite tasks passed.
- `bunx openspec validate cross-project-dependencies --json`: exit 0, valid.

- The remote target skipped its two opt-in real-Docker managed-solver cleanup cases: `removes a merely created container when timer setup fails` and `waits and removes after the real container has already stopped`. They are unrelated to B1 and are not claimed verified.
- Final shared source checks: `bun test tools/tool-remote-scripts/src/lib/dependency-capability.test.ts tools/tool-remote-scripts/src/lib/dependency-preflight.test.ts tools/tool-remote-scripts/src/lib/dependency-inventory.test.ts tools/tool-remote-scripts/src/lib/sqlite-probe.test.ts`: exit 0, 90 passed, 0 failed.
- `bunx openspec validate --all --json`: exit 0; the focused change reports valid with four requirement-length warnings.

## Explicitly unverified/deferred

`tool-deploy:test:k3s` with a B1 scenario, actual image execution attribution, Kubernetes API defaulting compatibility and effective recursive-readonly enforcement are deferred to B2/B3 integration. The current lab does not call these transport methods; running it would not establish those B1 facts. The transport deliberately refuses missing/unsupported runtime mount evidence, and unexpected defaulted security-relevant fields rather than widening acceptance without rehearsal. The h2puni/h4claw full integrated-SHA gate is not run for this isolated review commit. No live deployment or activation occurred.

## Shared and adapter production mutations

The same [selector catalogue](evidence/b1-observation-checks.py) records the six capability checks, both image substitutions, source-WAL omission and missing observation deadline. Each original fault was restored separately.

- Evidence persistence mutation: omitting the production `writeFileSync(..., {flag: 'wx'})` made `refuses a lost evidence directory before creating the observation Job` fail with `Received: resolved`, exit 1. Restored source; the unmodified missing-directory case refuses with ENOENT before create.

## Review follow-up: Kubernetes service-account alias

Astra High identified that ordinary Kubernetes PodSpec conversion repeats `serviceAccountName` in the deprecated JSON `serviceAccount` alias. The original closed comparison rejected that extra field in the Job create response before Pod polling. The comparator now removes only an alias that equals the pinned `serviceAccountName`; every other field still goes through the unchanged closed comparison. An absent alias remains valid. The design description now records this bounded normalization.

- RED: `cd tools/tool-deploy && bun test --preload ../test/scratch/preload.ts --timeout=10000 src/k8s/dependency-observation.test.ts -t 'accepts matching serviceAccount alias'` against the pre-fix comparator: exit 1, three positive cases failed (Job create response, Pod GET response and both).
- GREEN: the same test file filtered by `serviceAccount alias`: exit 0, five cases passed, including foreign aliases independently rejected at create response and Pod GET.
- Watched R5 mutation: remove only `assertEqual(spec['serviceAccount'], expected.serviceAccountName, 'serviceAccount alias')`, retaining alias deletion. The two `refuses mismatched serviceAccount alias` cases both failed with `Received: resolved`, exit 1. Restored the check and added the adjacent Proof comment.
- The subprocess kubectl adapter now emits the normal matching alias in both created Job templates and Pod GET specs, so its existing successful observation paths exercise real conversion shape rather than an alias-free fixture.
- Focused source/adapter command above without `-t`: exit 0, 157 passed, 0 failed. Shared command/decoder/scanner suites: exit 0, 90 passed, 0 failed.
- `NX_DAEMON=false NX_ISOLATE_PLUGINS=false bunx nx run-many --targets=lint,typecheck,build --projects=tool-deploy,tool-remote-scripts --outputStyle=stream`: exit 0; both projects and seven prerequisite tasks passed (10/13 tasks cached).

- `NX_DAEMON=false NX_ISOLATE_PLUGINS=false bunx nx run tool-deploy:test --outputStyle=stream`: authorized outside-sandbox run exited 0, 928 passed, 0 failed across 33 files.
- `bunx openspec validate --all --json`: exit 0, 268/268 entries valid.
- The full remote-scripts target was not repeated for this Kubernetes-only fix; the shared suites and both projects’ configured lint/typecheck/build checks above were rerun. Live k3s and integrated host gates remain deferred.

This fixes the known alias defaulting mismatch; live Kubernetes API/defaulting acceptance, recursive-readonly enforcement and the B1 k3s scenario remain unverified/deferred as above. There is no migration, rollout, rollback or activation authorization change.
