## Native investigation

A delegated transient local scope held the original helper in `payload` and an actual worker
in `remote/model`. Dash's existing subtree reader saw both PIDs and hierarchical memory and CPU
counters. Killing that exact worker subtree returned SIGKILL and EOF without affecting the
helper. A mismatched job ID refused before dispatch. This private probe did not run a gate.

On the tree merged in #1091, the Nx graph check found 218 tasks in the ordinary first gate phase
and 20 tasks in the rest route. The existing phase owns all 18 build and setup tasks. The two
remaining owners are Caddy and rest. No Remote test was selected by the first phase.

## Rest suite blockers found during qualification

The scheduled Remote rest job on `2105c61d` ran 4,132 cases, with 4,129 passes, two skips, and one
failure at the fixed 119-migration expectation. PR #1092 compared both stores and their manifests
to the full current ledger and kept the backup tied to the named catalogue predecessor. Both
focused suites passed all 71 tests. Removing the newest applied migration in a disposable fixture
failed exact ledger equality.

The separate H2 rest run on `873f2a1f` took 1h11m27s. It ran 4,138 cases and reported 4,126 passes,
two skips, and ten failures. One matched the ledger regression. The other nine were diagnostic
text assertions on colorized output. PR #1093 normalized terminal control codes in the test
assertions, preserving child statuses and the expected text. Forced-color fixture and supervisor
verification passed 98 cases. The captured H2 traceback only matched its expected diagnostic after
normalization. The H2 baseline measurement predates both corrections and is not qualified evidence.

## Candidate admission and terminal evidence

The selected route accepts the canonical gate payload path, checks the actual reserved capacity
and pinned checkout, and provisions a nested scope only after the private start handshake. Its
coverage file checks the terminal results produced by the selected, authorized gate source. The
preserved launcher remains responsible for external source verification. The coverage check binds
job identity and commit, and refuses absent, repeated, stale, or unsuccessful results.

The full launcher fixture passed 42 cases and 226 assertions in a private Linux namespace. It
exercised normal launchers and confirmed that the selected gate sends an explicit Dash option
and gives the resolved commit to the pinned checkout's gate steps. Suppressing the Dash option
failed the argv assertion. Passing the wiki operand made the stage receive `HEAD` in place of
the exact commit. A focused launch also refused both a nested request and an unenrolled host.
Removing the nested check returned 70 in place of 64. Bypassing enrollment ran the legacy steps
and returned zero. Two catalogue admission cases rejected an alternate executable and a modified
copy at the canonical path. Removing file-byte equality moved the latter refusal from 64 to the
fixture pool's later capacity refusal 73.

The native private-pool proof used real user systemd, the production protected helper and a small
synthetic workload. The workload observed the exact payload subgroup and the no-swap worker cap.
Complete coverage produced a recorded zero with final telemetry. A zero-exiting workload
with no coverage file or with one leaf absent received refusal 70 and an incomplete run record.
The three private resources were released. Isolated evidence faults also confirmed that removing
completeness, duplicate detection, head equality or the Caddy verdict check would admit the
corresponding invalid witness. The finite-cap fault was accepted when the check compared only
lengths. Disabling the Caddy-override guard reached scratch creation and returned ENOENT in
place of the required diagnostic. Bypassing coverage at the protected helper returned zero
when the witness was absent.

The actual uncached Nx fixture invoked dependency builds and one Caddy acceptance through the
Remote rest graph. The gate parser read one fresh rest receipt at the selected head from that
invocation's stdout. The scoped Dash, Git hooks and Remote TypeScript checks passed. OpenSpec
validated all 370 entries. These receipts qualify the integration boundaries. Ticket #945
also requires an entire eligible h2puni gate with canonical Remote workloads within 480 minutes.

## Admitted worker lifetime

On 2026-12-07, h2puni job `a2635adf-da86-461d-92dd-5fe02ce872ad` ran exact
`8220cd2c72c12cbe37204bf9d8642f0fe2f449e3`. The ordinary Nx phase passed in 260m41s,
and Remote lint, typecheck and build passed in 55s. The two initial isolated workers
were still logging passing cases before the qualifier failed 75 minutes into its run.
Dash recorded exit 1 after 20,445,232 ms and released compute, scratch, the tree and the
lock. The repeated anonymous timeout messages do not identify which leaf expired first.

The worker now uses the enclosing Dash lifetime in the admitted gate and the existing
75-minute cap in a standalone trial. Restoring the shared local timer made the focused
admitted lifetime assertion fail with an unexpectedly aborted worker. The restored worker
tests passed 13 cases and 66 assertions. They also covered standalone expiry, parent
cancellation and stopping new dispatch while a failed lane's sibling settles. Nine existing
Dash timeout cases passed with 68 assertions under a simulated monotonic deadline, including
recording exit 124 and terminating descendants. The runtime envelope and all canonical
workloads still require the complete actual host qualification.

## Storage worker terminal evidence

On 2026-12-08, h2puni job `e99ac803-61f0-46e7-841f-ca73161706cf` on
`74d9af8df3a586b88025f494b21c7d7c57a5f4a5` passed the ordinary Nx phase and three
isolated Remote workers. Its storage worker failed after 5,238,660 ms, the source sibling was
cancelled, and Dash released the gate. The shared terminal diagnostic did not distinguish a
process error from a populated cgroup, and cleanup removed the private worker logs.

A real Bun child exiting 23 reproduced the shared message before the change. The production
verdict now reports the child exit and signal, or identifies members remaining after a successful
process exit. It emits the diagnostic before worker settlement. A synthetic cgroup events file
exercised populated and missing counters. Disabling either guard or removing stderr reporting
failed the focused test. All 14 focused tests passed with 74 assertions. The
historical storage failure's exact cause and full host coverage remain unverified.

## Workspace phase coverage

The existing ordinary workspace graph resolved 218 task owners and 83 prerequisite edges.
The isolated Remote roots have 18 build prerequisites that belong to the workspace build phase.
The qualified plan computes the ordinary and phased graphs with the pinned Nx task-graph API.
It credits the MCP preparation edges only when the preparation phase precedes both concurrent
workloads. The frontend unit target stays in the frontend test graph.

With phase verification absent, the focused test accepted a missing frontend phase. With
verification restored, the actual workspace graph passed. Removing or duplicating frontend
coverage, moving MCP preparation after its consumers, and requiring a late Fleet task from
the storage worker all refused. The phase check has yet to run through the full host entrypoint.

## Overlap scope admission

A native delegated user-systemd run observed the original keeper in its payload subgroup,
with Remote and WBS children under the aggregate cgroup. The old direct Remote layout failed
that proof. The native fixture checked all three scopes' CPU, memory, swap and process limits.
The original keeper still supplies final attribution after another member survives.

Restoring the earlier Remote-only reservation checks admitted synthetic 5-CPU and 8-GiB
gate requests that the overlap route must refuse. Removing either worker-side comparison
also accepted a changed aggregate memory limit or WBS CPU limit. These are scope checks.
The concurrent workloads and final gate duration still require an actual qualified run.

## Handoff compatibility

Without the committed layout check, a qualified launcher successfully ran steps from a
different revision that lacked the overlap layout. The private launcher namespace test
now refuses that revision before dispatching its steps and runs a distinct supported
revision. Without the reciprocal check, a legacy handoff reached the conflicting Node
heap setup. The restored guard refuses it before tool setup.

## Concurrent completion

The disposable user-systemd overlap fixture joined two successful peers and drained their
outputs. It also refused a late WBS exit, a Remote exit while the
WBS peer held a detached descendant, a zero Remote exit with a surviving descendant, and a
failed second launch. Each failure settled the actual aggregate cgroup before returning.

The protected gate fixture submitted a zero payload exit with a complete Remote and Caddy
witness but without WBS completion. Before the WBS check, the witness was accepted. The
restored check refuses this payload and keeps its exit unqualified. The protected fixture
still accepts the complete witness and refuses a missing file or missing isolated leaf.

A blocking Git fixture confirmed the production Remote startup originally spawned Git in
the keeper's payload cgroup. The same native test now observes the Git subprocess inside
the Remote child before failing the WBS peer and settling the aggregate. The planner
also refuses the actual project graph when the frontend test target is removed or the
Remote rest target loses its Caddy dependency. Both mutations previously passed.

## Storage scheduling

On 2026-12-08, h2puni job `df60e51d-c6ef-499f-aa83-2bfdf694fe64` on `ee06d7d8`
ran Storage alongside SQLite and the other Remote workers. The two positive prod+dev cases
each reached the 180-second Bun deadline. The same two cases completed in about 156 seconds
each in the earlier h2puni standalone storage run. Host counters showed CPU contention and
little I/O pressure during overlap. A local diagnostic extending only Bun's deadline reached
the independently enforced solver scope deadline. An experiment extending the caller deadline
still had one refusal. The test budgets are unchanged.

The admitted gate now overlaps six Remote leaves with WBS. The Storage coordinator requires
an exact byte and EOF from the gate after the WBS process and output settle. It independently
checks both settled cgroups before starting Storage. All seven leaves retain their one
admission, and Storage retains host-backed scratch. The scoped Bun verification passed 19
tests and 127 assertions, including both completion orders and cancellation on an open pipe.
Removing the other workers' join dispatched Storage while a worker was still held. Accepting
an absent, repeated or wrong byte each dispatched Storage in its refused-input test.
Removing either population check admitted a live peer. Removing the abort race made the
open-pipe cancellation case time out.

The delegated user-systemd proof initially rejected the missing release on the gate's pipe.
After the change the native peer received one byte and proved WBS had left its cgroup. The
fixture also refused a WBS process that exited successfully with a surviving descendant.
Both native tests passed. The full h2puni gate still has to measure this scheduling change
through completion within the existing deadline.

## Source runtime preflight

The h2puni trial on `d9cbef1e` recorded 11 Source failures. The nine cleanup cases
reported Node 24.18.1 where their pinned evidence requires 24.20.0. Two namespace
parents refused the Volta shim selected by the service's login shell. The same 11
parents passed with the real Node 24.20.0 binary in a focused native Bun run, with
230 assertions and 71 unrelated cases filtered. The release archive and extracted
binary each matched their verified SHA-256 values.

The parsed hosted workflow test failed with the former gate host version and passed
with the synchronized lock. The actual qualified gate steps reached the fixture
installer without the preflight on wrong, shadowed, or missing runtimes. Independently
weakening the wrapper identity, symlink identity, or probe exit checks each reached
the installer and failed the focused fixture. The restored smoke passed the correct
runtime through to frozen install and refused wrong-version, failed, wrapper, shim,
symlink and missing runtimes, and missing and unreadable locks before install.

## Admitted Source Restoration fixture timing

After the runtime pin, the default h2puni attempt at `80218989` reached original
solver, backend and gateway readiness. The genuine Source-ready case then refused
at 264.88 seconds. A separate disposable h2puni diagnostic reproduced the refusal
by inserting a fixed delay before the original Source continuation. Its retained
gateway observer reported 29,515 ms remaining against its 40,000 ms reserve. The
original child exited 1 with both output streams joined.

The gate now assigns the existing measured profile only to its owned Source
Restoration worker. The selector, worker admission and original-child timing
suites passed 38 tests and 314 assertions. Assigning the profile to a neighboring
leaf or omitting it failed the worker environment test. Inverting the worker
profile check failed its admission test. Removing the coordinator's inherited
selector check failed the exact child diagnostic assertion before scratch validation.
Production observation reserves, the original 23 Source Restoration cases and
Dash's whole-gate deadline remain in force.

## Admitted Storage fixture timing

The exact h2puni qualification of `270bc63d3352c569a71897cac4ee9b0d51aa5af5`
passed all four WBS suites and the six prerequisite Remote leaves. After WBS
drained, the two prod+dev Storage success cases each hit Bun's 180-second
limit. The same tests passed inside the hosted 69-case Storage leaf. The
replay on h2puni used Node 24.20.0, Bun 1.4.4, private mount and network
namespaces, host-backed scratch, four CPUs and 6 GiB of memory. With an
80-second wait inside the fixture's caller deadline, its default authority
test reproduced the timeout at 180.51 seconds. With the same delay,
the trial used a 420-second caller budget and a 450-second Bun budget. The
authority and initial handoff cases passed in 258.97 and 252.41 seconds
respectively, with 502 assertions. The bounded replay service exited zero.

The routing checksum still covers all 42 inline callback bodies. An AST
comparison found 40 byte-identical callbacks and two callbacks whose only
semantic edit was substituting the fixture deadline. Changing the timed
authority case's owner assertion failed the updated checksum. Omitting the
worker or coordinator profile check failed its scope or caller rejection
test. Omitting the fixture selector check admitted malformed selection
and failed its timing test.

The actual candidate profile passed both prod+dev tests locally with 502
assertions. Admission and routing passed 24 tests. The whole-gate test still
requires the committed source and an exact terminal record.

## Three isolated workers and the late peers

On 2026-12-08–09, h2puni job `b0bb52ca-be53-431a-aede-85c5e3ea0c04` ran
`084bac2fb8e4448b26916f14e2f8bbcf55cef608`. All seven isolated workers and the
four WBS suites passed. The 53-project workspace test phase took 109m21s. Fleet's
ten missing-interpreter fixture failures and PUNI's one installed Forge observation
failure stopped the gate before the remaining checks. Dash recorded exit 1 at
394m11s and released compute, scratch, checkout and lock. The separate fixture
repairs were verified in PRs #1118 and #1119.

Restoring two gate workers made the gated admission and cancellation tests fail to
start the third worker. In the new test, one failure stops further admission and
waits for each of the two existing siblings. The original Storage tests continue to
exercise both orders of prerequisite settlement and the wrong-release and occupied-scope
refusals. Standalone qualification still refuses three workers.

Using the first-stage Storage protocol for independent peers sent an unwanted byte
to the native Rest peer. Moving the native Rest peer to the already delegated Remote
parent failed the kernel PID write. The restored fixture creates the same controller
layout and exercises the real manager leaf. It accepts distinct settled output and
checks cleanup after failure on each side. Caddy runs before this overlap so peer
cancellation cannot interrupt its Docker cleanup.

The actual Nx graph verifies the earlier owner of both Twilight builds and refuses
late cross-peer prerequisites. Independently removing the duplicate, continuous,
Twilight-build or cross-peer ownership checks accepted the corresponding injected
fault. The actual Rest Nx command forwards the exact head and rejected a deliberately
different checkout identity before executing the suite. The local proof covers the
production boundaries. Native duration and full terminal coverage for this schedule
still require one eligible host run.

### Forced WBS solution typechecks

On 2026-12-09, h2puni job `3f5e8810-2477-4bd4-b72a-57ab24ab621b` on
`bdfc1236be9706c74d6e28af1d04c042dc8f17ae` passed all seven isolated Remote
leaves, all WBS suites, the 53-project workspace test phase and Caddy. The
kernel recorded five `tsc` memory kills at the WBS child's 5 GiB limit in
the late phase. The same five forced Nx targets passed locally with the
pinned Node heap and no Nx cache, in 105.09 seconds combined. The largest
per-command maximum resident set size was 10,587,928 KiB. The candidate puts
the five jobs in the admitted payload after the late peers drain.

The actual Nx graph retains each workspace lint and module prerequisite
once. Adding the deferred Core solution as a Twilight test prerequisite
was accepted by the old graph check and rejected by the restored test.
Time and resource use for the entire candidate remain native gate
measurements.
