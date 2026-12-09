# 050.7 j — the project runtime: one owner for the selected project's plan services

|             |                                                                                                                                                                                                                                                                                                                     |
| ----------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Work item   | 050.7 "Three lifetimes with DI Bag and the runtime owner: application, session, project" — **thirteenth packet**                                                                                                                                                                                                    |
| Size class  | M — three slices, each one executor attempt                                                                                                                                                                                                                                                                         |
| Predecessor | [050.7h](050-7-h-project-api-ports.md) — `ProjectServices`, `PlanCommands` and the project composition root, and its section 12, "Hand-over to the next packet"                                                                                                                                                     |
| Advances    | OpenSpec task **10** of `adopt-frontend-lifetimes` — **not ticked**: every service it names but saved plans moves into the project runtime, and the box stays unchecked with a dated note naming saved plans as the outcome still owed (section 3.8). Item 4 of the lifetime map's "Required implementation order". |
| Revision    | Third. Rounds 1 and 2 said READY AFTER FIXES; sections 16 and 17 dispose of their findings.                                                                                                                                                                                                                         |
| Schema      | OpenSpec change `adopt-frontend-lifetimes`, already `sdd-lean`. One new requirement with three scenarios, one per slice; packet g's presence scenario amended in slice 3; task 10 annotated, not ticked.                                                                                                            |

## 1. Goal, non-goals, and the cut

**Goal.** The selected project's plan services are **one DI Bag project runtime**, built outside React
and owned by **one project owner** that `ProjectPage` holds above the header and the table: the
delivered plan, busy, presence, the refusal and command-issued channels, the plan feed, the calendar
marker gestures, the plan writer and the plan commands, one of each per selected project. The owner
withdraws the current runtime **synchronously** when the selection moves, the page goes, or Strict
Mode re-enters, retires it **once**, and publishes the next only after that retirement succeeded; a
failed retirement shows the sanitized fatal state. The table opens and closes nothing: it receives
`ProjectRuntime`, and every "is this reader still on screen" guard it kept over its own refs is the
runtime's `isCurrent` now. Presence becomes project-owned and **resets on a switch** (section 3.6).

**Non-goals.**

- **Saved plans.** The shelf keeps its own keyed watch and has no feature facade; the lifetime map
  lists that facade as a prerequisite. Task 10 names saved plans, so task 10 is **not ticked**.
- **Task 11's own tests.** Route unmount through the router, Strict Mode re-entry through the page,
  and an example that opens the table's commit-to-effect window stay task 11's; the undo stack's
  `isCurrent` guard and the writer's `isActiveReader` are carried, not re-proved (section 3.8).
- **Tasks 6, 7, 12, 13**: the session runtime, Log out, module indexes and isolated type checks, the
  architecture checks. No `module.ts`, no module identifier, no `module-index` block.
- **A lifecycle-failure reporter for the project.** The page shows the slot's sanitized fault; it
  logs nothing (section 3.8).
- No dependency, `project.json`, `bun.lock` or pin changes.

**What a reader sees change**, and nothing else: the header's presence is reset by a switch; a
project whose retirement fails shows the sanitized fatal state in place of the page's main; and the
table appears once its runtime is live — a few microtasks after the pick rather than in the same
commit (one page test's synchronous query becomes a `waitFor`, section 3.7).

**The cut, and why three slices.** Measured, not assumed (section 4.2):

1. **The runtime and its owner**, plain TypeScript with node-tier tests and no React:
   `runtime/project-runtime.ts` (`installProjectRuntime`, `createProjectOwner`), `ProjectRuntime` in
   the project contract, the owner's model test and seven examples. Delivery changes by one type
   import. This slice carries the state machine and its ten model faults.
2. **Delivery**: the table takes `project: ProjectRuntime`; the page opens and leaves the runtime
   through `createProjectOwner`; the seventeen table suites draw through a test fixture,
   `WbsTableOverClient`, by a script (256 sites); four named test edits; two new page examples.
3. **Presence from the runtime**, reset by a switch; the READMEs, the lifetime map and task 10's
   dated note.

## 2. Read first

| File                                                                                   | Why                                                                                                                                 |
| -------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------- |
| `AGENTS.md`, `LLM_README.md`                                                           | Rules R1–R5 and the routing index.                                                                                                  |
| `docs/superpowers/plans/2026-09-19-batch-1/README.md`                                  | "Execution contract", "Standard blocks every packet uses" — the strict OpenSpec block and the fault form.                           |
| `docs/superpowers/plans/2026-09-21-batch-4/050-7-frontend-lifetime-map.md`             | "Project owner", "Replacement and cleanup policy" and the exact lifecycle tests 8–14: what this packet delivers and what it leaves. |
| `docs/superpowers/plans/2026-09-21-batch-6/050-7-h-project-api-ports.md`, sections 6–9 | The step-0, extraction and fault procedure this packet repeats.                                                                     |
| `apps/wbs/fe-01/src/runtime/lifetime-slot.ts`                                          | The one serialized owner every lifetime uses; the project owner is one slot plus identity.                                          |
| `apps/wbs/fe-01/src/runtime/application-runtime.ts`                                    | `acquireTransactionally` and the application runtime: the shape the project runtime repeats.                                        |
| `apps/wbs/fe-01/src/components/wbs/use-plan-read.ts`                                   | The feed effect, the markers and writer memos, `openProjectPorts` and the `activeServices` guards this packet moves.                |
| `apps/wbs/fe-01/src/components/wbs/wbs-table.tsx`, `project-page.tsx`                  | The table's commands memo and props; the page's client, presence store, stream factory and table render.                            |
| `apps/wbs/fe-01/src/modules/plan-writer/busy-store.model.test.ts`                      | The `fc.asyncModelRun` form the owner's model test follows.                                                                         |

## 3. Design

### 3.1 The state machine

This section is the record lesson 16 of the batch addendum asks for; the owner's model test executes
it and names it in its JSDoc, and the same rules are JSDoc on `createProjectOwner` and
`ProjectRuntime.isCurrent` (R3).

**The owner** is one `LifetimeSlot<ProjectRuntime>` per `ProjectPage` mount. Its states are the
slot's: `empty`, `constructing`, `live(r)`, `retiring`, `fatal(terminal)`. **A runtime** built by it
moves through `built → current → withdrawn → retired`, or `built → withdrawn → retired` when a newer
request overtook it after its factory ran, or `withdrawn → stuck` when its disposal fails or outruns
the budget (the owner becomes terminally fatal).

| From                      | Event                                                                | To                                                                                   |
| ------------------------- | -------------------------------------------------------------------- | ------------------------------------------------------------------------------------ |
| `empty`, `fatal` (not t.) | `open(p)`                                                            | `constructing`; the runtime for `p` is installed, then `live(r)` if still the newest |
| `live(r)`                 | `open(q)` or `leave()` — **synchronously**, before either returns    | `retiring`; `r` is withdrawn: `r.isCurrent()` is false from here on                  |
| `retiring`                | `r`'s disposal succeeded (feed closed, stream unsubscribed, once)    | `constructing` for an `open`, `empty` for a `leave`                                  |
| `retiring`                | `r`'s disposal rejected or outran the budget                         | `fatal`, terminal; every later `open` is refused with the same state                 |
| `constructing`            | the construction threw after opening the feed                        | the feed is released, then `fatal`, not terminal                                     |
| any                       | a newer request overtook this one                                    | it builds nothing, or gives back what it built; it settles quietly                   |
| withdrawn `r`             | a read answers, the stream frames, a reader rereads or adds a marker | nothing reaches anybody, and no request is sent                                      |

**Events** the model generates: `open(p1|p2)`, `leave`, one scheduled answer, all answers (`drain`),
a stream frame to any runtime ever built (`change`, `connect`, `disconnect`, `presence`), a captured
`reread` and a captured marker `add` from any runtime ever built; `reenter(p1|p2)` — an `open` issued
from **inside the owner's own next notification**, as a component re-rendered by the owner's store
would issue it — and `openBroken(p1|p2)`, an `open` whose installer opens the feed and then raises
**`PartialAcquisitionError`** because its commands cannot be built. Each runtime gets its own fake
client and stream, so every request, frame and close is attributed to the runtime that made it; each
runtime's close waits on one scheduled step before the real close runs, which is what opens the
interval between withdrawal and disposal in which late work can still arrive.

**Invariants**, each asserted by `project-runtime.model.test.ts` against its own records, never read
back out of the owner:

- **P1 — one current.** At every observation point at most one runtime answers `isCurrent()`, and it
  is the one the owner publishes `live`.
- **P2 — withdrawal is instant.** From the synchronous return of `open` and `leave`, no runtime
  answers `isCurrent()` until the next one is published.
- **P3 — nothing after withdrawal.** A withdrawn runtime's delivered plan and presence are the very
  objects they were at withdrawal, whatever answers, frames or gestures arrive afterwards; a runtime
  overtaken before it was ever published never changes from what it was built with.
- **P4 — nothing sent for a departed reader.** A reread or a marker gesture asked of a withdrawn
  runtime sends no request.
- **P5 — once.** When everything has settled, every runtime but the live one had its feed closed
  exactly once and its stream, if it opened one, unsubscribed exactly once; the live one neither;
  no runtime opened two streams; an unbuildable runtime's feed was given back once per time its
  installer ran.
- **P6 — the latest wins.** When everything has settled the owner is `live` with the last project
  opened; `fatal`, **not** terminal, when the last request could not be built; `empty` after a
  `leave` — or, in a run where some request could not be built, `empty` or non-terminal `fatal`,
  because a retirement asked of a slot a failed construction left `fatal` holds nothing and changes
  nothing, and which request built last is the scheduler's choice.
- **P7 — every transition settles.** No `open` or `leave` rejects: every refusal in the model comes
  from the owner's own runtimes or from supersession, and the owner classifies both as modelled
  outcomes (section 3.3). A rejection reaches the teardown and fails the property.

What the owner's model does **not** generate, and where it is covered instead: a disposal that
rejects or outruns its budget (the model's close is the real one behind one scheduled step and never
fails), and a request issued from inside the **installer** itself. Both are
`lifetime-slot.model.test.ts`'s (`disposal: 'rejects' | 'never'` under a 1 ms budget, `reentry:
'factory'`), and the owner's handling of a failed retirement is the example `o2`'s.

Interleavings counted over the pinned run and asserted non-zero: an answer landing after its runtime
was withdrawn; a frame to a withdrawn runtime; a reread and a marker gesture by a withdrawn runtime;
a `leave` with nothing current; reopening the project already asked for; a switch while live; a
stream opened; an `open` issued from inside a notification; an unbuildable installer run; a `leave`
in a run with an unbuildable request.

### 3.2 The runtime — `installProjectRuntime`

One DI Bag graph per selected project, built synchronously (the slot's `Acquire` is synchronous, and
DI Bag runs sync factories inline), returned through `acquireTransactionally` so a construction that
throws after the feed opened releases it. Registrations:

| Binding                                                     | Built from                                                                                                                                 |
| ----------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------ |
| `plan`, `busy`, `refusals`, `commandsIssued`, `presence`    | packet g's stores and channels, one each                                                                                                   |
| `feed` — **the one owned disposable**, `DiBag.withDisposal` | `services.planFeedFor({ projectId, subscribe: streamInto(presence), isActiveReader: isCurrent, plan, refusals })`; disposal `feed.close()` |
| `readRefreshOwner`                                          | `() => (isCurrent() ? feed.owner : null)`                                                                                                  |
| `reread`                                                    | reads only while `isCurrent()`                                                                                                             |
| `markers`, `writer`, `commands`                             | `services.calendarMarkersFor`, `createPlanWriter`, `services.planCommandsFor(projectId)`                                                   |

`streamInto(presence)` wraps the source's stream opener: `onConnectionChange` tells the presence
(only while current) and then the feed; `onPresence` tells the presence (only while current).

`ProjectRuntime` publishes `projectId`, `isCurrent`, `plan` (read side), `presence` (read side),
`busy`, `refusals`, `commandsIssued`, `reread`, `markers`, `writer`, `commands` — the example
`publishes the project’s feature and store surfaces, and nothing else` enumerates exactly these
eleven keys (fault `k1`). No bag, client, port, refresh owner or stream is reachable (rule K2).

### 3.3 The owner — `createProjectOwner`

`open(projectId, source)` is `slot.replace(() => install(...))`, `leave()` is `slot.retire()`. What
the owner adds to the slot is **identity** and **classification**.

- Identity: each runtime is handed `isCurrent = () => slot.snapshot() is live with this very
runtime`, so a runtime replaced by another project's is not current although the slot is live
  again (faults `m1`, `m9`).
- Classification, **by the refusal itself**: the owner wraps its installer and each runtime's close
  and records, by identity, every failure that leaves one of its own runtimes — a construction that
  throws (a `PartialAcquisitionError` is rewrapped so its release is recorded too), a release that
  rejects, a retirement that rejects. The slot publishes `fatal` for each of these before it
  rethrows it, so `settle` resolves for a recorded refusal (faults `o2` for a retirement, `o3` and
  `m10` for a construction, `o4` for a partial acquisition's release) and for
  `TransitionSupersededError` (fault `o1`), and rethrows anything else with its cause: a fault of the
  slot itself. It no longer reads `slot.snapshot()` after the rejection, which a request issued in
  between may already have moved from `fatal` to `constructing` (round-1 review, Important 2). The
  earlier snapshot-reading form was rehearsed against the model with `reenter` and `openBroken` and
  **passed** — the ordering accident the review traced holds under every generated interleaving —
  so the change is recorded as removing a dependence on ordering, not as fixing an observed failure.

The page therefore `void`s both methods. `install` and the budget are injectable for tests;
production passes neither.

The slot's own guarantees — synchronous withdrawal, one transition at a time, superseded requests
build nothing, a failed or expired retirement is terminal, a failed construction releases what it
acquired — are proved in `lifetime-slot.test.ts` and `lifetime-slot.model.test.ts` and are not
re-proved here; the project examples exercise two of them through the owner (a failed retirement,
a half-built runtime).

### 3.4 Delivery: who receives what

| Consumer                     | Before (base)                                                                                                            | After                                                                                                                                                                                                                   |
| ---------------------------- | ------------------------------------------------------------------------------------------------------------------------ | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `ProjectPage`                | `projectServicesOver(api)` in a memo, a page-level presence store, `<WbsTable key={selected} projectServices subscribe>` | the same memo; `useState(createProjectOwner)`; an effect `open(selected, { services, subscribe })` / cleanup `leave()`; the table drawn only while `live`, keyed by the runtime's project; `LifetimeFault` when `fatal` |
| `WbsTable` (`WbsTableProps`) | `projectId`, `projectServices`, `subscribe`; builds `commands` in a memo                                                 | `project: ProjectRuntime`; `projectId` and `commands` read off it                                                                                                                                                       |
| `usePlanReadState`           | `useState(openProjectPorts)`                                                                                             | selects from `project.plan`, `project.busy`; hands on `project.refusals`, `project.commandsIssued`                                                                                                                      |
| `usePlanRead`                | opens the feed in an effect; builds markers and writer in memos; five `activeServices` guards                            | `refreshOrMarkStale` is `project.reread`; `run` is `project.writer.run`; `markers` is `project.markers`; the undo stack reads `project.isCurrent`                                                                       |
| the seventeen table suites   | `<WbsTable projectId projectServices={projectServicesOf(X)} subscribe>`                                                  | `<WbsTableOverClient …>` — same props, a fixture that installs one runtime per project, services and stream in its effect (section 3.5)                                                                                 |

### 3.5 The suites' fixture — `src/testing/wbs-table-over-client.tsx`

The page's owner is asynchronous (the slot awaits between withdrawal and publication), and the
suites have always asserted the table synchronously after `render`. The fixture installs the runtime
with the production installer **synchronously in its effect** — inside Testing Library's `act`, so
the table is on screen when `render` returns — withdraws it in the effect's cleanup and closes it
after, and installs the next when `projectId`, `projectServices` or `subscribe` changes. It does
**not** gate the next runtime on the last one's retirement and never shows a fatal state; that is the
owner's, proved by the model test and the page's suite. It is a component, not a cache, because a
runtime must be given back and only an effect cleanup knows when.

### 3.6 Presence: the decision

Packet g kept one presence store per page mount, **not** reset by a switch, and left the decision to
the project runtime (its section 13, assumption 2). **Decided: presence is project-owned and resets.**
Each runtime owns its presence store; its stream writes into it only while it is current; the header
is handed the live runtime's presence, and a constant "nobody, disconnected" while no runtime is
published. Reasons: gw-01 scopes the roster by the project the socket subscribed to, so a previous
project's list under the next project's name is false; `presence-store.ts`'s own JSDoc already says
"never a previous project's list under a new project's name"; and a store that outlives the runtime
that fills it is exactly the ownership this change removes. Recorded in the delta spec (slice 3's
scenario "A project switch resets presence", and packet g's scenario "The header selects presence
from a store" amended to name the runtime's store).

### 3.7 Existing behaviour, and the tests that hold it

The twenty adopted files run whole in slices 2 and 3: **1215 → 1217 → 1218**, the additions being
this packet's three page examples. Four existing tests change, each a **named edit** (section 6,
slice 2 step 3), because what they asserted was the table owning its feed:

| Test                                                                                                      | Edit, and why                                                                                                                                                                                                                                                                                                                                                                                                                       |
| --------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `plan-read-and-write.test.tsx` › `refetches when the subscription reports a change`                       | `expect(unsubscribed).toBe(true)` after `view.unmount()` is awaited (`waitFor`): the stream is closed by the runtime's retirement, which DI Bag runs after `close()` returns, not inside React's unmount. The fact — the stream is unsubscribed once the table goes — is unchanged.                                                                                                                                                 |
| `plan-read-and-write.test.tsx` › `creates a live second owner after StrictMode cleans up its first setup` | `expect(closed).toBe(1)` after `view.unmount()` is awaited, for the same reason. `opened` stays exactly 1 and `closed` exactly 1.                                                                                                                                                                                                                                                                                                   |
| `plan-read-and-write.test.tsx` › `announces an arrangement after the same reader renews its subscription` | **Retitled** `drops an arrangement whose reader renewed its subscription, and leaves the new one idle`, and its toast expectation becomes `[]`. A new stream source is a new runtime — a new reader — exactly as a new client is, so the old gesture's success is not announced into it. The busy and enabled assertions are unchanged. Production's stream factory is memoised on `streamDeps` and never renews under one project. |
| `project-page.test.tsx` › `leaves the table out of the banner and in the page’s main`                     | the synchronous `querySelector('[data-grid]')` after the pick becomes a `waitFor`: the table is drawn once the runtime is live, a few microtasks after the pick.                                                                                                                                                                                                                                                                    |

Every other behaviour is held by unchanged tests, among them the stale-owner cases in
`plan-read-and-write.test.tsx` (`does not spend an old API success against its busy replacement`,
`does not toast an old API mutation refusal into its replacement`, `ignores an old API read that
settles by %s on the same project`), `plan-table.test.tsx` › `keeps an add burst and its refetch
inside the project where it started`, `project-page.test.tsx` › `recovers a persistent %s without
replacing the registered socket`, `starts a created project without the previous project’s row
anchors`, and g's `hands the presence slot who the project’s stream says is here, and its connection`.

### 3.8 What this packet does not claim

- **Task 10 is not done**: saved plans are not in the runtime. The box stays unchecked with a dated
  note; the owner task is task 10 itself, behind the lifetime map's saved-plans facade prerequisite.
- **One feed, one owner.** `createPlanReading` calls `openOwner()` exactly once per feed
  (`modules/plan-feed/plan-feed.resource.ts`, `const owner = openOwner();`), and a runtime has one
  feed, so a feed never renews its refresh owner and "the same reader renewing its coordinator" no
  longer exists: a new stream source is a new runtime. That is what makes the retitled test in
  section 3.7 honest, and it is the fact `plan-writer.feature.ts`'s stale note and task 11's
  follow-up should cite.
- **The undo stack's guard is simplified, not carried.** It was `owner !== null &&
feedRef.current?.owner === owner && activeProject.current === projectId &&
activeServices.current === projectServices`; it is `project.isCurrent`. The captured-owner half is
  dropped because it is equivalent under one owner per feed, and `readRefreshOwner` answers `null`
  once the runtime is withdrawn.
- **Carried, not proved.** The writer's `isActiveReader: isCurrent` inside the runtime: removing it
  was rehearsed against `does not spend an old API success against its busy replacement` and the
  test **passed** — busy stores are per runtime now, so an old gesture lowering its own runtime's busy
  changes nothing a reader sees, and `readRefreshOwner` already refuses its outcome (fault `m6`
  proves that one). The undo stack's `project.isCurrent` in `use-plan-read.ts`: made always-true and
  run against `plan-read-and-write`, `plan-keyboard`, `plan-toolbar` and `plan-table` (262 tests), no
  test failed — as for packet h's four guards, only a test that opens the window between a commit and
  its passive effect can reach it; task 11 owns that test. The table's `key`: with the owner, a
  switch normally draws nothing between two runtimes, which remounts the table by itself; removing
  the key no longer fails `starts a created project without the previous project’s row anchors`
  (rehearsed), so its old `Proof:` line — now false — is replaced by a comment saying why it stays.
- **Removed `Proof:` comments, and where their checks went.** Packet g's markers-memo note (`() =>
undefined` for `announceRefusal`) goes with the memo; the check is the runtime's markers wiring,
  proved by `w1`. Packet g's two presence notes in the page's stream factory go with those lines;
  the checks are the runtime's (`r1`, `r2`) and the page's pass-through (`x1`, `x2`). Packet h's
  executor writes two comments into regions this packet removes by script — `t1` above the table's
  commands memo, whose check no longer exists (commands are per runtime), and `t2` at the writer's
  `isActiveReader`, carried as above. `plan-writer.feature.ts`'s note that "replacing it with
  `isCurrent()` suppressed the valid toast after a same-reader subscription renewal" no longer
  describes an observable case (the renewal is a new runtime now); that file is out of lane and the
  note is left for task 11.
- **No lifecycle-failure reporter, and one fatal nobody sees.** On a switch a project fatal state is
  drawn, not logged. On **route unmount** and on **Strict Mode's cleanup** the page's effect cleanup
  calls `void projectOwner.leave()`; if that retirement fails, `settle` resolves (it is a modelled
  refusal), the page that would draw the fatal state is gone, and nothing logs it — the failure is
  invisible, which rule R5 does not accept. **No code change here, by choice:** the application
  bootstrap's console report (`showFatal` in `application-bootstrap.tsx`) is local to that function
  and reports the application slot's own fault; exporting a seam from it is a change to the
  application lifetime, not one line. Named residual, owned by task 7 (Log out) and task 11: route
  the project owner's terminal fault to the application's lifecycle report, or make the session's
  retirement join and report the project's (section 12).
- **`LifetimeFault`'s wording** ("Nothing here can put it back — reload") is exact for a failed
  retirement, which is terminal; for a failed construction, which is not terminal and which no
  production graph can produce today, picking another project would build again. Recorded, not
  changed.
- The window in which the header shows nobody — between withdrawal and the next runtime's
  publication — is microtasks long; the page test proves the reset (the next project never shows the
  old list), not the length of that window.
- `modules/project/composition.ts`'s JSDoc still says the project lifetime "turns this into the
  project runtime"; the runtime is built over it instead. Left: packet h's executor writes four
  comments into that file.

## 4. Verified facts

Every number is a **fresh observation from this packet's own rehearsal** on 2026-09-24, on
`a687bf38` — the batch-6 planning head `473d00db` with packet h's three rehearsal commits laid on it,
which carries packet g's real merged code — and on three rehearsal commits laid over it, one per
slice. None is a stop condition: each slice records its own baseline in step 0 and compares
relatively.

### 4.1 The code as it stands

| Fact                                                                                                                                                                                         | Where                                                        |
| -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------ |
| the table opens its feed in an effect, builds markers and writer in memos, and five guards compare `activeServices.current === projectServices`                                              | `use-plan-read.ts`, `usePlanRead`                            |
| the delivered plan, busy and the two channels are one `useState(openProjectPorts)` per table mount                                                                                           | `use-plan-read.ts`, `usePlanReadState`                       |
| the table builds `commands` in `useMemo(() => projectServices.planCommandsFor(projectId), [projectServices, projectId])`                                                                     | `wbs-table.tsx`, `WbsTable`                                  |
| the page holds one presence store per mount, written by its stream factory, not reset by a switch                                                                                            | `project-page.tsx`, `ProjectPage`                            |
| `LifetimeSlot` withdraws synchronously and notifies from a microtask; `acquireTransactionally` is exported for every later lifetime                                                          | `runtime/lifetime-slot.ts`, `runtime/application-runtime.ts` |
| DI Bag 0.4.0 runs disposers **after** `close()` returns (probed: `after close() returned \| dispose b \| dispose a \| awaited`) and rejects a throwing disposer with `DI_BAG_CLEANUP_FAILED` | `di-bag` 0.4.0, probed in this rehearsal                     |
| the suites draw the table at 256 JSX sites in 17 files, every one `<WbsTable` followed by whitespace; prose writes `<WbsTable>`                                                              | slice 2's script counts them and refuses any other total     |
| React **19.2.8**, Vitest **5.0.0**, fast-check **4.9.0**; `-t` is a regular expression and no proof title here holds a metacharacter but `’`, which matches itself                           | `node_modules/*/package.json`                                |

### 4.2 The measured blast radius

`git diff --stat a687bf38 <slice 3 rehearsal>`: **34 files, 2108 insertions, 583 deletions**; with
`verify.md`, which only the executor writes, the slices touch 35 distinct paths. Slice 1 owns 8 (3
new), slice 2 owns 26 (1 new, and `project-runtime.ts` for one `Proof:` comment), slice 3 owns 10.

| Tree            | Adopted set (20 files, serial) | Page and router | Sandbox node suite |
| --------------- | ------------------------------ | --------------- | ------------------ |
| base `a687bf38` | 20·1215                        | 2·78            | 51·687             |
| after slice 1   | 20·1215                        | 2·78            | 53·695             |
| after slice 2   | 20·1217                        | 2·80            | 53·695             |
| after slice 3   | 20·1218                        | 2·81            | 53·695             |

### 4.3 Planner observations on the base, not stop conditions

- Preferences suite 4·39; zoned (Auckland) 2·3; strict OpenSpec `{"items":114,"passed":114,"failed":0}`.
- The adopted set takes about six minutes serially; every slice that runs it says so, and preamble
  rule 19 applies — poll the log, it is still running.
- The owner's model test runs 300 generated sequences in under a second.

## 5. File plan

Paths under `apps/wbs/fe-01/` unless they start with `openspec/` or `docs/`.

| File                                                                                                    | Slice | Create/modify | Responsibility                                                                                                                    |
| ------------------------------------------------------------------------------------------------------- | ----- | ------------- | --------------------------------------------------------------------------------------------------------------------------------- |
| `openspec/changes/adopt-frontend-lifetimes/specs/adopt-frontend-lifetimes/spec.md`                      | 1–3   | modify        | the requirement (slice 1), then one scenario per slice, each before its code; g's scenario amended (3)                            |
| `openspec/changes/adopt-frontend-lifetimes/verify.md`                                                   | all   | modify        | one fresh entry per slice, appended                                                                                               |
| `src/runtime/project-runtime.ts`                                                                        | 1     | **create**    | section 3.2 and 3.3: `installProjectRuntime`, `createProjectOwner`                                                                |
| `src/runtime/project-runtime.model.test.ts`, `src/runtime/project-runtime.test.ts`                      | 1     | **create**    | the model test (section 3.1) and seven examples                                                                                   |
| `src/modules/project/contract.ts`                                                                       | 1, 2  | modify        | `ProjectRuntime`, `ProjectSource`, `ProjectStreamHandlers`, `OpenProjectStream`, `PlanRefusal` (1); `ProjectServices`'s JSDoc (2) |
| `src/components/wbs/use-plan-read.ts`                                                                   | 1, 2  | modify        | `PlanRefusal` imported from the contract (1); the table reads the runtime (2)                                                     |
| `vitest.node-suites.ts`                                                                                 | 1     | modify        | list the two DOM-free suites                                                                                                      |
| `src/testing/wbs-table-over-client.tsx`                                                                 | 2     | **create**    | section 3.5                                                                                                                       |
| the seventeen table suites listed in slice 2's hand-over                                                | 2     | modify        | the named fixture edit, by script; three named edits in `plan-read-and-write.test.tsx`                                            |
| `src/components/wbs/wbs-table.tsx`                                                                      | 2     | modify        | `project` prop; commands off the runtime                                                                                          |
| `src/components/wbs/project-page.tsx`, `src/components/wbs/project-page.test.tsx`                       | 2, 3  | modify        | the owner and the fatal state, two examples, one named edit (2); presence from the runtime, one example (3)                       |
| `src/modules/{plan-feed,calendar-markers,project}/README.md`, `src/modules/plan-feed/presence-store.ts` | 3     | modify        | who owns the feed, the markers and presence now                                                                                   |
| `docs/superpowers/plans/2026-09-21-batch-4/050-7-frontend-lifetime-map.md`                              | 3     | modify        | one dated update under "Project owner"                                                                                            |
| `openspec/changes/adopt-frontend-lifetimes/tasks.md`                                                    | 3     | modify        | task 10's dated note; the box stays unchecked                                                                                     |

Nothing else. Not `lifetime-slot.ts`, `application-runtime.ts`, the stores, the channel, the plan
feed, marker, writer or commands modules, `modules/project/composition.ts`,
`src/testing/project-services-of.ts`, `lib/*`, `project.json`, `bun.lock` or `package.json`.

### Why the slices are cut where they are

A test file that imports a module that does not exist yet stops compiling, and the commit hook lints
test files, so each slice lands its tests and its implementation together, the tests applied
**first** and a real red observed in between. Slice 1 is the whole lifecycle and its proofs, with no
consumer. Slice 2 cannot be smaller: once `WbsTableProps` takes a runtime, the page and every suite
that draws the table must hand it one. Slice 3 is the one decision (presence) with its own red, and
the documents. `project-runtime.ts` is final after slice 1 (slice 2 only adds a `Proof:` comment to
it); `project-page.tsx` is patched in slices 2 and 3, so every fault in it is slice 3's.

## 6. Slices

Each slice is one executor attempt and ends at a checkpoint: the executor stops and reports, and the
planner reviews and commits before the next slice is dispatched. Every block below is real `sh`, run
from the repository root unless it says `cd`. Every frontend command runs from `apps/wbs/fe-01`, one
at a time — never two Vitest runs at once, and every multi-file run with `--no-file-parallelism
--maxWorkers=1`, as the project's own `test` target runs.

### Step 0 — at the start of **every** slice

**0a. The starting state.**

Set `$reviewed` to the commit from the slice note and `$plan_checks` to the absolute directory
containing the [checkout gate](../checks/reviewed-checkout.sh).

```sh
bash "$plan_checks/reviewed-checkout.sh" "$reviewed"
```

**0b. Two helpers, the patches, the two scripts, the fault patches and the adopted list**, written
into `$TMPDIR` so that every later block — each its own shell — can use them.

```sh
set -euo pipefail
cp docs/superpowers/plans/checks/{run-check,expect-status}.sh "$TMPDIR/"
printf '%s\n' vitest > "$TMPDIR/check-summary"
packet=docs/superpowers/plans/2026-09-21-batch-6/050-7-j-project-runtime.md
test -f "$packet"
mkdir -p "$TMPDIR/patches" "$TMPDIR/mutations"
bash "$(dirname -- "$packet")/read-frontend-plan-patches.sh" "$packet" "$TMPDIR" patches
count=$(find "$TMPDIR/patches" -name '*.diff' | wc -l)
echo "patches=$count"
test "$count" -eq 9
bash "$(dirname -- "$packet")/read-frontend-plan-patches.sh" "$packet" "$TMPDIR" editors
echo "suites-over-client.ts lines=$(wc -l < "$TMPDIR/suites-over-client.ts")"
echo "table-regions.ts lines=$(wc -l < "$TMPDIR/table-regions.ts")"
test "$(wc -l < "$TMPDIR/suites-over-client.ts")" -eq 42
test "$(wc -l < "$TMPDIR/table-regions.ts")" -eq 87
bash "$(dirname -- "$packet")/read-frontend-plan-patches.sh" "$packet" "$TMPDIR" mutations
count=$(find "$TMPDIR/mutations" -name '*.diff' | wc -l)
echo "mutations=$count"
test "$count" -eq 23
# The twenty default-tier files that render the table or the page (packet f2's
# adopted set), relative to apps/wbs/fe-01, for the serial "adopted" runs.
printf '%s\n' src/app-router.test.tsx src/components/ui/page-shortcuts.test.tsx \
  src/components/wbs/gantt-panel.test.tsx src/components/wbs/optimization-integration.test.tsx \
  src/components/wbs/plan-cards.test.tsx src/components/wbs/plan-cells.test.tsx \
  src/components/wbs/plan-chart-seam.test.tsx src/components/wbs/plan-dependencies.test.tsx \
  src/components/wbs/plan-estimates.test.tsx src/components/wbs/plan-filter.test.tsx \
  src/components/wbs/plan-keyboard.test.tsx src/components/wbs/plan-layout.test.tsx \
  src/components/wbs/plan-read-and-write.test.tsx src/components/wbs/plan-row-dependencies.test.tsx \
  src/components/wbs/plan-row-render-cost.test.tsx src/components/wbs/plan-structure.test.tsx \
  src/components/wbs/plan-table.test.tsx src/components/wbs/plan-toolbar.test.tsx \
  src/components/wbs/project-page.test.tsx src/components/wbs/project-settings-modal.test.tsx \
  > "$TMPDIR/adopted.txt"
test "$(wc -l < "$TMPDIR/adopted.txt")" -eq 20
# The seventeen suites that draw the table on its own, relative to apps/wbs/fe-01.
printf '%s\n' src/components/ui/page-shortcuts.test.tsx src/components/wbs/gantt-panel.test.tsx \
  src/components/wbs/optimization-integration.test.tsx src/components/wbs/plan-cards.test.tsx \
  src/components/wbs/plan-cells.test.tsx src/components/wbs/plan-chart-seam.test.tsx \
  src/components/wbs/plan-dependencies.test.tsx src/components/wbs/plan-estimates.test.tsx \
  src/components/wbs/plan-filter.test.tsx src/components/wbs/plan-keyboard.test.tsx \
  src/components/wbs/plan-layout.test.tsx src/components/wbs/plan-read-and-write.test.tsx \
  src/components/wbs/plan-row-dependencies.test.tsx src/components/wbs/plan-row-render-cost.test.tsx \
  src/components/wbs/plan-structure.test.tsx src/components/wbs/plan-table.test.tsx \
  src/components/wbs/plan-toolbar.test.tsx > "$TMPDIR/suites.txt"
test "$(wc -l < "$TMPDIR/suites.txt")" -eq 17
```

Expected: `patches=9`, `suites-over-client.ts lines=42`, `table-regions.ts lines=87`,
`mutations=23`, exit 0. **Applying section 7.N** below always means exactly this, never a hand edit:

```sh
set -euo pipefail
git apply --check "$TMPDIR/patches/NN.diff"
git apply "$TMPDIR/patches/NN.diff"
```

`--check` and the apply are separate commands on purpose: joined with `&&` under `set -e`, a failed
check would not stop the shell. `git apply` without `--index` writes only the working tree, which the
read-only `.git` allows; the `index` lines in the diffs are informational. The nine diffs are
numbered in section order, skipping the two scripts: 7.1 is `01.diff`, 7.2 `02`, 7.3 `03`, 7.4 `04`,
7.6 `05`, 7.8 `06`, 7.9 `07`, 7.10 `08`, 7.11 `09`.

**0c. The baselines every slice records**, before any edit:

```sh
set -euo pipefail
cd apps/wbs/fe-01
bash "$TMPDIR/run-check.sh" base-preferences env TZ=UTC bunx vitest run src/modules/preferences
bash "$TMPDIR/run-check.sh" base-sandbox bunx vitest run --config vitest.node.config.ts \
  --exclude playwright-config.test.ts --exclude src/components/wbs/short-date.test.ts
bash "$TMPDIR/expect-status.sh" base-preferences 0
bash "$TMPDIR/expect-status.sh" base-sandbox 0
```

And the OpenSpec baseline with the README's strict block (section 9.2):

```sh
set -euo pipefail
report=$(mktemp "$TMPDIR/evidence/openspec-base.XXXXXX.json")
bash docs/superpowers/plans/checks/validate-openspec.sh "$report"
jq -c '.summary.totals' "$report"
```

**Record every number.** Every later count in a slice is that slice's own step-0 number plus or minus
what the slice itself adds, never an absolute. Rehearsed values are given beside each expectation for
orientation only (section 9.3 has them per slice).

In the sandbox the executor never runs `wbs-fe-01:test`, `wbs-fe-01:test:unit`, `wbs-fe-01:build`,
`wbs-fe-01:e2e` or `tool-devsync:test`; section 9.4 gives each to the planner with its expected
relative delta.

### Slice 1 — the project runtime and its owner, with the state machine's model test

Owns (8 paths): `spec.md`, `verify.md`, `apps/wbs/fe-01/vitest.node-suites.ts`, and under
`apps/wbs/fe-01/src/`: `modules/project/contract.ts`, `components/wbs/use-plan-read.ts`, and three
new files — `runtime/project-runtime.ts`, `runtime/project-runtime.model.test.ts`,
`runtime/project-runtime.test.ts`.

- [ ] 1. Step 0, then the read-and-write suite:

  ```sh
  set -euo pipefail
  cd apps/wbs/fe-01
  bash "$TMPDIR/run-check.sh" s1-base-read env TZ=UTC bunx vitest run \
    src/components/wbs/plan-read-and-write.test.tsx
  bash "$TMPDIR/expect-status.sh" s1-base-read 0
  ```

  Expected `status=0`. Rehearsed: 88 tests.

- [ ] 2. **The contract first (R4).** Apply section 7.1 (the new requirement and its first scenario)
      and rerun the strict block. Expected: exit 0, `passed` equal to step 0's number (rehearsed
      114 → 114).
- [ ] 3. Apply section 7.2: the two new suites. **Red checkpoint:**

  ```sh
  set -euo pipefail
  bash "$TMPDIR/run-check.sh" s1-red-typecheck env NX_DAEMON=false bunx nx run wbs-fe-01:typecheck
  cd apps/wbs/fe-01
  bash "$TMPDIR/run-check.sh" s1-red-vitest env TZ=UTC bunx vitest run --no-file-parallelism \
    --maxWorkers=1 src/runtime/project-runtime.model.test.ts src/runtime/project-runtime.test.ts
  bash "$TMPDIR/expect-status.sh" s1-red-typecheck 1
  bash "$TMPDIR/expect-status.sh" s1-red-vitest 1
  ```

  Expected, and rehearsed exactly: typecheck `status=1`, `Found 14 errors in 2 files.` — 8 in
  `project-runtime.model.test.ts` (3 × TS2305, 1 × TS2307, 4 × TS7006) and 6 in
  `project-runtime.test.ts` (2 × TS2305, 1 × TS2307, 3 × TS7006); the four that name the cause:

  ```text
  apps/wbs/fe-01/src/runtime/project-runtime.model.test.ts:8:3 - error TS2305: Module '"@/modules/project/contract"' has no exported member 'ProjectRuntime'.
  apps/wbs/fe-01/src/runtime/project-runtime.model.test.ts:15:78 - error TS2307: Cannot find module './project-runtime' or its corresponding type declarations.
  apps/wbs/fe-01/src/runtime/project-runtime.test.ts:6:3 - error TS2305: Module '"@/modules/project/contract"' has no exported member 'ProjectSource'.
  apps/wbs/fe-01/src/runtime/project-runtime.test.ts:11:59 - error TS2307: Cannot find module './project-runtime' or its corresponding type declarations.
  ```

  and Vitest `status=1`, `Test Files 2 failed (2)`, `Tests no tests`, both on `Failed to resolve
import "./project-runtime"`.

- [ ] 4. Apply section 7.3: the contract's new types, the runtime and its owner, the read hook's one
      import, and the two lines in `vitest.node-suites.ts`.
- [ ] 5. **Green checkpoint.**

  ```sh
  set -euo pipefail
  bash "$TMPDIR/run-check.sh" s1-green-typecheck env NX_DAEMON=false bunx nx run wbs-fe-01:typecheck
  cd apps/wbs/fe-01
  bash "$TMPDIR/run-check.sh" s1-green-runtime env TZ=UTC bunx vitest run --no-file-parallelism \
    --maxWorkers=1 src/runtime/project-runtime.model.test.ts src/runtime/project-runtime.test.ts
  bash "$TMPDIR/run-check.sh" s1-green-read env TZ=UTC bunx vitest run \
    src/components/wbs/plan-read-and-write.test.tsx
  bash "$TMPDIR/run-check.sh" s1-green-tiers env TZ=UTC bunx vitest run src/test-tiers.test.ts
  bash "$TMPDIR/run-check.sh" s1-green-sandbox bunx vitest run --config vitest.node.config.ts \
    --exclude playwright-config.test.ts --exclude src/components/wbs/short-date.test.ts
  for check in s1-green-typecheck s1-green-runtime s1-green-read s1-green-tiers s1-green-sandbox; do
    bash "$TMPDIR/expect-status.sh" "$check" 0
  done
  ```

  Expected `status=0` everywhere: runtime 2 files, 8 tests (one model test, seven examples);
  read-and-write unchanged from step 1 (88); tiers 5 tests; sandbox = step 0 **+ 2 files, + 8 tests**
  (rehearsed 51·687 → 53·695).

- [ ] 6. Durable lint, from the repository root:

  ```sh
  set -euo pipefail
  bash "$TMPDIR/run-check.sh" s1-lint env NX_DAEMON=false bunx nx run wbs-fe-01:lint
  bash "$TMPDIR/expect-status.sh" s1-lint 0
  ```

  An autofixable import-order or Prettier finding is fixed with `bunx eslint --fix <file>`, not
  reported as a stop (preamble rule 17).

- [ ] 7. The eighteen proofs of section 8.1 (`m1`–`m10` on the model, `k1`, `k2`, `r1`, `r2`,
      `o1`–`o4` on the examples), with section 8's procedure: every fault observed first, then the
      `Proof:` comments at the sites the table names.
- [ ] 8. Rerun the runtime pair (`s1-final-runtime`, step 5's command, 2 files, 8 tests) and step 0c's
      preferences and sandbox commands (`s1-final-*`): preferences unchanged, sandbox as step 5.
- [ ] 9. Append this slice's `verify.md` entry (shape below), then owned-file Prettier over the eight
      paths, `--write` then `--check`, from this list, which step 10 reuses; then rerun the strict
      OpenSpec block — **after** the evidence edit.

  ```sh
  set -euo pipefail
  printf '%s\n' \
    apps/wbs/fe-01/src/components/wbs/use-plan-read.ts \
    apps/wbs/fe-01/src/modules/project/contract.ts \
    apps/wbs/fe-01/src/runtime/project-runtime.model.test.ts \
    apps/wbs/fe-01/src/runtime/project-runtime.test.ts \
    apps/wbs/fe-01/src/runtime/project-runtime.ts \
    apps/wbs/fe-01/vitest.node-suites.ts \
    openspec/changes/adopt-frontend-lifetimes/specs/adopt-frontend-lifetimes/spec.md \
    openspec/changes/adopt-frontend-lifetimes/verify.md \
    > "$TMPDIR/owned.txt"
  test "$(wc -l < "$TMPDIR/owned.txt")" -eq 8
  # shellcheck disable=SC2046 # fixed repository paths without spaces
  GSETTINGS_BACKEND=memory bunx prettier --write $(cat "$TMPDIR/owned.txt")
  # shellcheck disable=SC2046
  GSETTINGS_BACKEND=memory bunx prettier --check $(cat "$TMPDIR/owned.txt")
  ```

  Expected: exit 0, and `All matched files use Prettier code style!` from the check.

- [ ] 10. Hand over — the working tree's changed paths compared with the owned list:

  ```sh
  set -euo pipefail
  git status --porcelain --untracked-files=all | tee "$TMPDIR/evidence/status-after.txt"
  cut -c4- "$TMPDIR/evidence/status-after.txt" | sort > "$TMPDIR/evidence/status-paths.txt"
  sort "$TMPDIR/owned.txt" > "$TMPDIR/evidence/owned-sorted.txt"
  diff "$TMPDIR/evidence/owned-sorted.txt" "$TMPDIR/evidence/status-paths.txt"
  ```

  Expected: the `diff` prints nothing and exits 0: ` M` for `spec.md`, `verify.md`,
  `vitest.node-suites.ts`, `contract.ts` and `use-plan-read.ts`, `??` for the three new files.

Planner commit subject: `feat(frontend): own the selected project's plan services in one project runtime`.

### Slice 2 — the table draws from the runtime, and the page owns it

Owns (26 paths): `spec.md`, `verify.md`, and under `apps/wbs/fe-01/src/`:
`modules/project/contract.ts`, `components/wbs/{use-plan-read.ts,wbs-table.tsx,project-page.tsx,
project-page.test.tsx}`, `runtime/project-runtime.ts` (only the `w1` `Proof:` comment of step 7),
`testing/wbs-table-over-client.tsx` (new), and the seventeen suites of `$TMPDIR/suites.txt`.

- [ ] 1. Step 0, then the adopted set, the zoned suite and the page pair:

  ```sh
  set -euo pipefail
  cd apps/wbs/fe-01
  # shellcheck disable=SC2046 # the list is twenty fixed paths without spaces
  bash "$TMPDIR/run-check.sh" s2-base-adopted env TZ=UTC bunx vitest run \
    --no-file-parallelism --maxWorkers=1 $(cat "$TMPDIR/adopted.txt")
  bash "$TMPDIR/run-check.sh" s2-base-zoned env TZ=Pacific/Auckland bunx vitest run \
    --config vitest.zoned.config.ts --no-file-parallelism --maxWorkers=1
  bash "$TMPDIR/run-check.sh" s2-base-page env TZ=UTC bunx vitest run --no-file-parallelism \
    --maxWorkers=1 src/components/wbs/project-page.test.tsx src/app-router.test.tsx
  for check in s2-base-adopted s2-base-zoned s2-base-page; do
    bash "$TMPDIR/expect-status.sh" "$check" 0
  done
  ```

  Expected `status=0` for all three. Rehearsed: adopted 20·1215 (about six minutes — poll the log,
  it is still running); zoned 2·3; page pair 2·78.

- [ ] 2. **The contract first.** Apply section 7.4 (the scenario "The page owns the runtime, and the
      table draws from it") and rerun the strict block: exit 0, `passed` unchanged.
- [ ] 3. **The test side**, in this order. First section 7.5, **the named fixture edit** of this
      slice, so it is not mistaken for drift — every `<WbsTable` JSX site in the seventeen suites
      becomes `<WbsTableOverClient` (256 sites, props unchanged), `WbsTableProps['subscribe']`
      becomes `WbsTableOverClientProps['subscribe']`, `WbsTable` leaves each suite's import from the
      table's module (the line goes when nothing is left) and one import of the fixture follows the
      last `@/testing/` import — then Prettier over the seventeen, which re-wraps the elements the
      longer name pushes past the line:

  ```sh
  set -euo pipefail
  cd apps/wbs/fe-01
  test -f "$TMPDIR/suites-over-client.ts"
  # shellcheck disable=SC2046 # seventeen fixed paths without spaces
  bun "$TMPDIR/suites-over-client.ts" $(cat "$TMPDIR/suites.txt") \
    | tee "$TMPDIR/evidence/s2-suites-script.txt"
  # shellcheck disable=SC2046
  GSETTINGS_BACKEND=memory bunx prettier --write $(cat "$TMPDIR/suites.txt") > /dev/null
  tail -n 1 "$TMPDIR/evidence/s2-suites-script.txt"
  ```

  Expected: eighteen lines, one per suite with its count, the last `suites=17 sites=256`, exit 0.
  Any other last line, or a non-zero exit, is a stop.

  Then apply section 7.6: the fixture, the page's two new examples, and **the four named test
  edits** of section 3.7 — three in `plan-read-and-write.test.tsx` (two awaited unsubscribes, the
  renewal case retitled with its toast expectation `[]`) and one in `project-page.test.tsx` (the
  grid awaited). No other `expect` line changes. **Red checkpoint:**

  ```sh
  set -euo pipefail
  bash "$TMPDIR/run-check.sh" s2-red-typecheck env NX_DAEMON=false bunx nx run wbs-fe-01:typecheck
  cd apps/wbs/fe-01
  bash "$TMPDIR/run-check.sh" s2-red-vitest env TZ=UTC bunx vitest run \
    src/components/wbs/plan-row-dependencies.test.tsx
  bash "$TMPDIR/expect-status.sh" s2-red-typecheck 1
  bash "$TMPDIR/expect-status.sh" s2-red-vitest 1
  ```

  Expected, and rehearsed exactly: typecheck `status=1`, `Found 4 errors in 2 files.` — the
  fixture's two diagnostics, reported once per build project that includes `src/testing`:

  ```text
  apps/wbs/fe-01/src/testing/wbs-table-over-client.tsx:12:18 - error TS2430: Interface 'WbsTableOverClientProps' incorrectly extends interface 'Omit<WbsTableProps, "project">'.
  apps/wbs/fe-01/src/testing/wbs-table-over-client.tsx:59:46 - error TS2322: Type '{ planImport?: PlanImportControl | undefined; toastApi?: ToastStackApi | undefined; projectName?: string | undefined; savedPlansShelf?: ReactNode; project: ProjectRuntime; }' is not assignable to type 'IntrinsicAttributes & WbsTableProps'.
  ```

  and Vitest `status=1`, `Tests 5 failed (5)`, every one on `TypeError: Cannot read properties of
undefined (reading 'planCommandsFor')` — the table, handed a runtime, still asks for services.

- [ ] 4. **The implementation**, in this order. First section 7.7, the regions script, which is a
      script rather than a diff because packet h's executor writes `Proof:` comments inside both
      regions (section 3.8) whose text no diff here can know:

  ```sh
  set -euo pipefail
  test -f "$TMPDIR/table-regions.ts"
  bun "$TMPDIR/table-regions.ts" apps/wbs/fe-01/src/components/wbs/use-plan-read.ts \
    apps/wbs/fe-01/src/components/wbs/wbs-table.tsx | tee "$TMPDIR/evidence/s2-regions.txt"
  ```

  Expected: two lines, `read hook: N lines replaced by 19` and `table: M lines replaced by 14`, exit
  0 — `N` and `M` are 108 and 18 on this packet's rehearsal base and grow by however many comment
  lines packet h's executor wrote at its `t2` and `t1` (record both). Then apply section 7.8: the
  contract's JSDoc, the rest of the read hook and the table, and the page.

- [ ] 5. **Green checkpoint:**

  ```sh
  set -euo pipefail
  bash "$TMPDIR/run-check.sh" s2-green-typecheck env NX_DAEMON=false bunx nx run wbs-fe-01:typecheck
  cd apps/wbs/fe-01
  # shellcheck disable=SC2046
  bash "$TMPDIR/run-check.sh" s2-green-adopted env TZ=UTC bunx vitest run \
    --no-file-parallelism --maxWorkers=1 $(cat "$TMPDIR/adopted.txt")
  bash "$TMPDIR/run-check.sh" s2-green-zoned env TZ=Pacific/Auckland bunx vitest run \
    --config vitest.zoned.config.ts --no-file-parallelism --maxWorkers=1
  bash "$TMPDIR/run-check.sh" s2-green-page env TZ=UTC bunx vitest run --no-file-parallelism \
    --maxWorkers=1 src/components/wbs/project-page.test.tsx src/app-router.test.tsx
  bash "$TMPDIR/run-check.sh" s2-green-sandbox bunx vitest run --config vitest.node.config.ts \
    --exclude playwright-config.test.ts --exclude src/components/wbs/short-date.test.ts
  for check in s2-green-typecheck s2-green-adopted s2-green-zoned s2-green-page s2-green-sandbox; do
    bash "$TMPDIR/expect-status.sh" "$check" 0
  done
  ```

  Expected `status=0` everywhere: adopted = step 1 **+ 2 tests** (rehearsed 1215 → 1217: the two
  new page examples; the four edited tests pass as edited); zoned unchanged; page pair = step 1
  **+ 2** (78 → 80); sandbox unchanged from step 0 (53·695).

  And the table no longer builds a project service:

  ```sh
  set -euo pipefail
  if git grep -nE "planFeedFor|calendarMarkersFor|planCommandsFor|createPlanWriter|openProjectPorts" \
    -- apps/wbs/fe-01/src/components > "$TMPDIR/evidence/s2-builders.txt"
  then echo "delivery still builds a project service" >&2; cat "$TMPDIR/evidence/s2-builders.txt" >&2; exit 1
  else rc=$?; test "$rc" -eq 1; fi
  ```

  Expected: nothing printed, exit 0 (on this slice's base the same `git grep` lists six lines in
  `use-plan-read.ts` and one in `wbs-table.tsx`).

- [ ] 6. Durable lint (`s2-lint`), expected `status=0`.
- [ ] 7. The one proof of section 8.2 (`w1`); the comment afterwards, in `project-runtime.ts`.
- [ ] 8. Rerun the page pair (`s2-final-page`) and step 0c's preferences and sandbox commands
      (`s2-final-*`): unchanged from step 5.
- [ ] 9. `verify.md` entry, then owned-file Prettier over the twenty-six paths from this list (step
      10 reuses it), then the strict OpenSpec block:

  ```sh
  set -euo pipefail
  {
    sed 's|^|apps/wbs/fe-01/|' "$TMPDIR/suites.txt"
    printf '%s\n' \
      apps/wbs/fe-01/src/components/wbs/project-page.test.tsx \
      apps/wbs/fe-01/src/components/wbs/project-page.tsx \
      apps/wbs/fe-01/src/components/wbs/use-plan-read.ts \
      apps/wbs/fe-01/src/components/wbs/wbs-table.tsx \
      apps/wbs/fe-01/src/modules/project/contract.ts \
      apps/wbs/fe-01/src/runtime/project-runtime.ts \
      apps/wbs/fe-01/src/testing/wbs-table-over-client.tsx \
      openspec/changes/adopt-frontend-lifetimes/specs/adopt-frontend-lifetimes/spec.md \
      openspec/changes/adopt-frontend-lifetimes/verify.md
  } > "$TMPDIR/owned.txt"
  test "$(wc -l < "$TMPDIR/owned.txt")" -eq 26
  # shellcheck disable=SC2046 # fixed repository paths without spaces
  GSETTINGS_BACKEND=memory bunx prettier --write $(cat "$TMPDIR/owned.txt")
  # shellcheck disable=SC2046
  GSETTINGS_BACKEND=memory bunx prettier --check $(cat "$TMPDIR/owned.txt")
  ```

  Expected: exit 0, and `All matched files use Prettier code style!` from the check.

- [ ] 10. Hand over, with slice 1 step 10's block unchanged. Expected: the `diff` prints nothing and
      exits 0 — twenty-five ` M` paths (`project-runtime.ts` among them, for its `w1` comment) and
      one `??` (`apps/wbs/fe-01/src/testing/wbs-table-over-client.tsx`).

Planner commit subject:
`refactor(frontend): draw the table from the selected project's runtime, owned by the page`.

### Slice 3 — presence from the runtime, reset by a switch, and the records

Owns (10 paths): `spec.md`, `verify.md`, `tasks.md` (all under
`openspec/changes/adopt-frontend-lifetimes/`), `docs/superpowers/plans/2026-09-21-batch-4/050-7-frontend-lifetime-map.md`,
and under `apps/wbs/fe-01/src/`: `components/wbs/{project-page.tsx,project-page.test.tsx}`,
`modules/{plan-feed,calendar-markers,project}/README.md`, `modules/plan-feed/presence-store.ts`.

- [ ] 1. Step 0, then the adopted set, the zoned suite and the page pair:

  ```sh
  set -euo pipefail
  cd apps/wbs/fe-01
  # shellcheck disable=SC2046 # the list is twenty fixed paths without spaces
  bash "$TMPDIR/run-check.sh" s3-base-adopted env TZ=UTC bunx vitest run \
    --no-file-parallelism --maxWorkers=1 $(cat "$TMPDIR/adopted.txt")
  bash "$TMPDIR/run-check.sh" s3-base-zoned env TZ=Pacific/Auckland bunx vitest run \
    --config vitest.zoned.config.ts --no-file-parallelism --maxWorkers=1
  bash "$TMPDIR/run-check.sh" s3-base-page env TZ=UTC bunx vitest run --no-file-parallelism \
    --maxWorkers=1 src/components/wbs/project-page.test.tsx src/app-router.test.tsx
  for check in s3-base-adopted s3-base-zoned s3-base-page; do
    bash "$TMPDIR/expect-status.sh" "$check" 0
  done
  ```

  Expected `status=0` for all three. Rehearsed: adopted 20·1217; zoned 2·3; page pair 2·80.

- [ ] 2. **The contract first.** Apply section 7.9 (the scenario "A project switch resets presence"
      and packet g's presence scenario amended to name the runtime's store) and rerun the strict
      block: exit 0, `passed` unchanged.
- [ ] 3. Apply section 7.10: one new example in `project-page.test.tsx`. **Red checkpoint:**

  ```sh
  set -euo pipefail
  cd apps/wbs/fe-01
  bash "$TMPDIR/run-check.sh" s3-red-vitest env TZ=UTC bunx vitest run \
    src/components/wbs/project-page.test.tsx \
    -t 'hands the presence slot nobody in the next project until its own stream says'
  bash "$TMPDIR/expect-status.sh" s3-red-vitest 1
  ```

  Expected, and rehearsed exactly: `Tests 1 failed | 75 skipped (76)`, on `AssertionError: expected
-1 to be greater than or equal to 0` — after the switch the header was never handed nobody: the
  page's one presence store kept p1's list. No typecheck red: the example uses nothing new.

- [ ] 4. Apply section 7.11 (the page, `presence-store.ts`'s JSDoc, the three READMEs, the lifetime
      map, `tasks.md`), then date the two notes by observation, never by copying a date from this
      packet:

  ```sh
  set -euo pipefail
  observed=$(date -u +%F)
  for note in openspec/changes/adopt-frontend-lifetimes/tasks.md \
    docs/superpowers/plans/2026-09-21-batch-4/050-7-frontend-lifetime-map.md; do
    test -f "$note"
    test "$(grep -c '<observed-date-j>' "$note")" -eq 1
    sed -i "s/<observed-date-j>/$observed/" "$note"
    grep -n "observed $observed" "$note"
    if grep -n '<observed-date-j>' "$note"; then echo "placeholder left in $note" >&2; exit 1; else rc=$?; test "$rc" -eq 1; fi
  done
  ```

  Expected: at least one line printed per file (packet h's note may carry the same date), exit 0;
  task 10's box is still `[ ]`.

- [ ] 5. **Green checkpoint:**

  ```sh
  set -euo pipefail
  bash "$TMPDIR/run-check.sh" s3-green-typecheck env NX_DAEMON=false bunx nx run wbs-fe-01:typecheck
  bash "$TMPDIR/run-check.sh" s3-format env NX_DAEMON=false bunx nx format:check --all
  cd apps/wbs/fe-01
  # shellcheck disable=SC2046
  bash "$TMPDIR/run-check.sh" s3-green-adopted env TZ=UTC bunx vitest run \
    --no-file-parallelism --maxWorkers=1 $(cat "$TMPDIR/adopted.txt")
  bash "$TMPDIR/run-check.sh" s3-green-zoned env TZ=Pacific/Auckland bunx vitest run \
    --config vitest.zoned.config.ts --no-file-parallelism --maxWorkers=1
  bash "$TMPDIR/run-check.sh" s3-green-page env TZ=UTC bunx vitest run --no-file-parallelism \
    --maxWorkers=1 src/components/wbs/project-page.test.tsx src/app-router.test.tsx
  bash "$TMPDIR/run-check.sh" s3-green-sandbox bunx vitest run --config vitest.node.config.ts \
    --exclude playwright-config.test.ts --exclude src/components/wbs/short-date.test.ts
  for check in s3-green-typecheck s3-format s3-green-adopted s3-green-zoned s3-green-page \
    s3-green-sandbox; do
    bash "$TMPDIR/expect-status.sh" "$check" 0
  done
  ```

  Expected `status=0` everywhere: adopted = step 1 **+ 1** (rehearsed 1217 → 1218: the new
  example); zoned unchanged; page pair = step 1 **+ 1** (80 → 81); sandbox unchanged (53·695).

- [ ] 6. Durable lint (`s3-lint`), expected `status=0`.
- [ ] 7. The four proofs of section 8.3 (`q1`, `q2`, `x1`, `x2`, all in `project-page.tsx`); every
      fault first, then the comments at the named sites.
- [ ] 8. Rerun the page pair (`s3-final-page`) and step 0c's preferences and sandbox commands
      (`s3-final-*`): unchanged from step 5.
- [ ] 9. `verify.md` entry. Then owned-file Prettier over the ten paths from this list (step 10 reuses
      it), `nx format:check --all` again (`s3-format-after`), and the strict OpenSpec block — all
      after the evidence edit. Never a repository-wide format **write**.

  ```sh
  set -euo pipefail
  printf '%s\n' \
    apps/wbs/fe-01/src/components/wbs/project-page.test.tsx \
    apps/wbs/fe-01/src/components/wbs/project-page.tsx \
    apps/wbs/fe-01/src/modules/calendar-markers/README.md \
    apps/wbs/fe-01/src/modules/plan-feed/README.md \
    apps/wbs/fe-01/src/modules/plan-feed/presence-store.ts \
    apps/wbs/fe-01/src/modules/project/README.md \
    docs/superpowers/plans/2026-09-21-batch-4/050-7-frontend-lifetime-map.md \
    openspec/changes/adopt-frontend-lifetimes/specs/adopt-frontend-lifetimes/spec.md \
    openspec/changes/adopt-frontend-lifetimes/tasks.md \
    openspec/changes/adopt-frontend-lifetimes/verify.md \
    > "$TMPDIR/owned.txt"
  test "$(wc -l < "$TMPDIR/owned.txt")" -eq 10
  # shellcheck disable=SC2046 # fixed repository paths without spaces
  GSETTINGS_BACKEND=memory bunx prettier --write $(cat "$TMPDIR/owned.txt")
  # shellcheck disable=SC2046
  GSETTINGS_BACKEND=memory bunx prettier --check $(cat "$TMPDIR/owned.txt")
  ```

  Expected: exit 0, and `All matched files use Prettier code style!` from the check.

- [ ] 10. Hand over, with slice 1 step 10's block unchanged. Expected: the `diff` prints nothing and
      exits 0 — exactly ten ` M` paths, the list above.

Planner commit subject:
`refactor(frontend): hand the header the selected project's presence, reset on a switch`.

### Verification record entries

Each slice appends one entry to `openspec/changes/adopt-frontend-lifetimes/verify.md`, headed
`## Packet 050.7j, slice N — <what the slice did>`, containing only its own observations: the attempt
id and starting hash; step 0's baselines as numbers; every command's status; the red checkpoint's own
diagnostics; the scripts' printed lines (slice 2); the green counts; every proof of that slice with
its observed message (for the model faults, run number and shrunk command sequence); and what stayed
**pending planner verification** — `wbs-fe-01:test`, `wbs-fe-01:test:unit`, `wbs-fe-01:build`,
`wbs-fe-01:e2e`, `tool-devsync:test` and the host gate. Evidence references are basenames relative to
that attempt's evidence directory, never absolute paths. Do not read, quote or restate an earlier
entry.

### Dispatch

One attempt per slice, from the reviewed packet, with no network, driven by a Claude subagent. The
base of slice 1 is the planning lineage that contains packet h's **real** slice-3 commit and this
packet — main after h's lane merged with this packet's branch. That base differs from the rehearsal
base this packet was cut against (`a687bf38`) by packet h's executor `Proof:` comments and its
`verify.md` entries: before the first dispatch the planner reruns section 9.1's script on it with
`git archive <base>` (section 9.1 also records the run against a copy with every one of h's comment
sites in the files this packet patches filled). This block holds the only absolute paths in this
document.

```sh
# Slice 1, from the reviewed base; H3 is packet h's slice-3 planner commit.
/home/df/wd/puni/puni-plan/exec/run-executor.sh \
  050-7-j-project-runtime 1 <reviewed-base-sha> \
  --driver claude \
  --batch batch-6 \
  --require-ancestor <H3> \
  --slice-note 'reviewed base <reviewed-base-sha>' \
  --preserve evidence

# Slices 2 and 3, each into the same clone once the previous slice is reviewed
# and committed; N is the slice, P the previous slice's planner commit.
/home/df/wd/puni/puni-plan/exec/run-executor.sh \
  050-7-j-project-runtime N P \
  --driver claude \
  --batch batch-6 \
  --require-ancestor <H3> \
  --resume --require-ancestor P \
  --slice-note 'reviewed base P' \
  --preserve evidence
```

No `--seed`: no slice reads another attempt's evidence. No `--network`: nothing reaches a host.
`--slice-note` is load-bearing: it is the only channel by which the reviewed SHA reaches the executor
without passing through the clone, and step 0a reads it. `--driver claude` writes the prompt and
stops; the Claude subagent runs the slice and the planner collects the attempt.

## 7. The code

[Packet fixtures](050-7-j-project-runtime-patches.tar.gz) supply the numbered patch files and both TypeScript editors.

Nine diffs and two TypeScript scripts, in slice order. Step 0b extracts the diffs as `01.diff`
… `09.diff` and the scripts as `suites-over-client.ts` and `table-regions.ts`, and section 9.1
records the run that applies all of them, in this order, to a tree extracted from the rehearsal base
and proves the result byte-identical to the rehearsal's final commit. No diff adds a `Proof:`
comment; section 3.8 lists the three the diffs remove and the two the regions script removes on the
real base.

### 7.1 `spec.md` — slice 1, the new requirement

`patches/01.diff`

### 7.2 `project-runtime.model.test.ts` and `project-runtime.test.ts` (**new**) — slice 1

The model test executes section 3.1: P1 and P2 after every `open` and `leave`, P1 and P3 after every
other command, P4 inside `reread` and `mark`, P5 and P6 at teardown. Its counters of commands run
and of the interleavings reached are asserted non-zero after the pinned run (`seed: 20260924`,
`numRuns: 300`, fast-check 4.9.0). Two commands exist for the classes the batch addendum's lesson
16 names: `reenter(p)` asks the owner to open a project from inside the owner's own next
notification, as a component re-rendered by its store would, and `openBroken(p)` opens a project
whose installer raises `PartialAcquisitionError` after its feed has opened.

`patches/02.diff`

### 7.3 `contract.ts`, `project-runtime.ts` (**new**), `use-plan-read.ts` and `vitest.node-suites.ts` — slice 1

`patches/03.diff`

### 7.4 `spec.md` — slice 2, the scenario for the page and the table

`patches/04.diff`

### 7.5 `suites-over-client.ts` — slice 2, the named fixture edit, a script

Run from `apps/wbs/fe-01` over the seventeen suites of `$TMPDIR/suites.txt`, then Prettier over the
same seventeen (slice 2, step 3). It refuses any total other than 256 sites and any suite without a
site or without the imports it rewrites, and writes a file only once that file's edit is complete.

`suites-over-client.ts`

### 7.6 `wbs-table-over-client.tsx` (**new**), `project-page.test.tsx` and `plan-read-and-write.test.tsx` — slice 2, the test side

Applied after 7.5 and Prettier, so its `plan-read-and-write.test.tsx` hunks are the four named edits'
three and nothing else, against the file the script left.

`patches/05.diff`

### 7.7 `table-regions.ts` — slice 2, the two regions packet h's executor writes into, a script

Replaces, by anchor lines, the read hook's feed effect, reread callback, markers memo and writer memo
(everything between `useSnapshotChanges(plan, settle);` and the undo stack's JSDoc), and the table's
signature through its commands memo. Both regions hold `Proof:` comments on the real base — packet
g's `m1` in the markers memo, packet h's `t2` at the writer's `isActiveReader` and `t1` above the
commands memo's dependencies — whose words no diff here can know; the script removes whatever lines
stand between the anchors and refuses a missing or repeated anchor.

`table-regions.ts`

### 7.8 `contract.ts`, `use-plan-read.ts`, `wbs-table.tsx` and `project-page.tsx` — slice 2, the implementation

Applied after 7.7; its `use-plan-read.ts` and `wbs-table.tsx` hunks lie outside the two regions.

`patches/06.diff`

### 7.9 `spec.md` — slice 3, presence

`patches/07.diff`

### 7.10 `project-page.test.tsx` — slice 3, one new example

`patches/08.diff`

### 7.11 `project-page.tsx`, `presence-store.ts`, the three READMEs, the lifetime map and `tasks.md` — slice 3

`patches/09.diff`

## 8. Proofs

Every fault below was injected for real in the planner's rehearsal on 2026-09-24, on the final
rehearsal commit (the files each fault touches are the same bytes there as after the slice that owns
it): its named test watched failing, the file restored and compared, the test rerun green, before the
next fault. The executor repeats each one and writes the adjacent `Proof:` comment **only after
observing its own failure**, dated with its own observed date (`date -u +%F`) — never 2026-09-24,
never before the observation. Each slice runs **all** of its faults first and writes its comments
afterwards, so every fault patch below still applies.

**Where the comments may go.** A comment is written only into a file no later slice's patch touches.
`project-runtime.ts` is final after slice 1: slice 1 writes its comments there (twelve sites for
eighteen faults) and slice 2 adds `w1`'s, whose context lies in the markers factory, away from
every slice-1 site (section 9.1 checks `w1` against a copy with all twelve slice-1 sites filled);
that is why slice 2 owns `project-runtime.ts`. `project-page.tsx` is patched in slices 2
and 3, so all four of its faults are slice 3's.

Select the slice and run its test filters before injecting faults. The check writes the verified records to `$TMPDIR/proofs.txt`.

```sh
packet=docs/superpowers/plans/2026-09-21-batch-6/050-7-j-project-runtime.md
section=8.1 # this slice's subsection: 8.1 for slice 1, 8.2 for slice 2, 8.3 for slice 3
python3 docs/superpowers/plans/checks/select-proof-tests.py "$packet" "$section"
```

**Then every fault, in order**, with the README's patch form — save the passing bytes, inject, write
the patch, run the named test, restore, compare, and only then assert; then rerun it green:

```sh
set -euo pipefail
while IFS= read -r id && IFS= read -r file && IFS= read -r suite && IFS= read -r title; do
  test -f "$file"
  cp "$file" "$TMPDIR/$id.passing"
  git apply --check "$TMPDIR/mutations/$id.diff" < /dev/null
  git apply "$TMPDIR/mutations/$id.diff" < /dev/null
  if diff -u "$TMPDIR/$id.passing" "$file" > "$TMPDIR/evidence/$id.patch"
  then echo "$id: nothing was injected" >&2; exit 1; else test $? -eq 1; fi
  if (cd apps/wbs/fe-01 && TZ=UTC bunx vitest run "$suite" -t "$title") \
    > "$TMPDIR/evidence/$id.log" 2>&1 < /dev/null
  then status=0; else status=$?; fi
  echo "status=$status" >> "$TMPDIR/evidence/$id.log"
  cp "$TMPDIR/$id.passing" "$file"
  cmp "$file" "$TMPDIR/$id.passing"
  test "$status" -eq 1
  if (cd apps/wbs/fe-01 && TZ=UTC bunx vitest run "$suite" -t "$title") \
    > "$TMPDIR/evidence/$id.green.log" 2>&1 < /dev/null
  then status=0; else status=$?; fi
  test "$status" -eq 0
  printf '%s | %s\n' "$id" "$(grep -E '^ +Tests ' "$TMPDIR/evidence/$id.log")"
done < "$TMPDIR/proofs.txt"
```

Expected: one line per fault with the `Tests …` line its table gives, and exit 0. The loop stops at
the first fault whose named test passes, **after** that file has been restored and compared — then
preamble rule 20 applies: re-read the table, redo that fault once by hand, and stop if it still
passes. Every command inside reads `/dev/null`, so nothing it runs can consume the records the loop
is reading. Extra failing tests are recorded, not a stop.

**The comment** names the injected fault and the observed failure, as a `//` line comment directly
above the line the table names, for example:

```ts
// Proof: on <observed date>, comparing only the slot's status here failed `keeps one runtime
// current, and nothing of a withdrawn one reaches anybody` after 1 run: r1 and r2 both current.
```

Faults that share a site share one comment block, one sentence each (`m1` and `m9`; `m4` and `m5`;
`m7` and `r2`; `m8` and `r1`; `k1` and `k2`; `m10` and `o3`). None of this packet's sites carries an existing `Proof:` comment.

**For the model faults**, the run number, the shrunk command sequence and the innermost cause the
table quotes are the evidence; they are seed-pinned and were identical in two rehearsal runs. A
different run number or sequence means the generator, seed or command set differs from what was
reviewed: record it, and stop only if the named test **passes**.

### 8.1 Slice 1 — the owner and the runtime (`apps/wbs/fe-01/src/runtime/project-runtime.ts`)

The records for `$TMPDIR/proofs.txt`:

```text
m1
apps/wbs/fe-01/src/runtime/project-runtime.ts
src/runtime/project-runtime.model.test.ts
keeps one runtime current, and nothing of a withdrawn one reaches anybody
m2
apps/wbs/fe-01/src/runtime/project-runtime.ts
src/runtime/project-runtime.model.test.ts
keeps one runtime current, and nothing of a withdrawn one reaches anybody
m3
apps/wbs/fe-01/src/runtime/project-runtime.ts
src/runtime/project-runtime.model.test.ts
keeps one runtime current, and nothing of a withdrawn one reaches anybody
m4
apps/wbs/fe-01/src/runtime/project-runtime.ts
src/runtime/project-runtime.model.test.ts
keeps one runtime current, and nothing of a withdrawn one reaches anybody
m5
apps/wbs/fe-01/src/runtime/project-runtime.ts
src/runtime/project-runtime.model.test.ts
keeps one runtime current, and nothing of a withdrawn one reaches anybody
m6
apps/wbs/fe-01/src/runtime/project-runtime.ts
src/runtime/project-runtime.model.test.ts
keeps one runtime current, and nothing of a withdrawn one reaches anybody
m7
apps/wbs/fe-01/src/runtime/project-runtime.ts
src/runtime/project-runtime.model.test.ts
keeps one runtime current, and nothing of a withdrawn one reaches anybody
m8
apps/wbs/fe-01/src/runtime/project-runtime.ts
src/runtime/project-runtime.model.test.ts
keeps one runtime current, and nothing of a withdrawn one reaches anybody
m9
apps/wbs/fe-01/src/runtime/project-runtime.ts
src/runtime/project-runtime.model.test.ts
keeps one runtime current, and nothing of a withdrawn one reaches anybody
m10
apps/wbs/fe-01/src/runtime/project-runtime.ts
src/runtime/project-runtime.model.test.ts
keeps one runtime current, and nothing of a withdrawn one reaches anybody
k1
apps/wbs/fe-01/src/runtime/project-runtime.ts
src/runtime/project-runtime.test.ts
publishes the project’s feature and store surfaces, and nothing else
k2
apps/wbs/fe-01/src/runtime/project-runtime.ts
src/runtime/project-runtime.test.ts
gives back the feed a half-built runtime had already opened
r1
apps/wbs/fe-01/src/runtime/project-runtime.ts
src/runtime/project-runtime.test.ts
tells the project’s presence who its stream says is here, and whether it is up
r2
apps/wbs/fe-01/src/runtime/project-runtime.ts
src/runtime/project-runtime.test.ts
tells the project’s presence who its stream says is here, and whether it is up
o1
apps/wbs/fe-01/src/runtime/project-runtime.ts
src/runtime/project-runtime.test.ts
settles a request a newer one overtook, and builds nothing for it
o2
apps/wbs/fe-01/src/runtime/project-runtime.ts
src/runtime/project-runtime.test.ts
shows a retirement that fails as the fatal state, and refuses the next project
o3
apps/wbs/fe-01/src/runtime/project-runtime.ts
src/runtime/project-runtime.test.ts
gives back the feed a half-built runtime had already opened
o4
apps/wbs/fe-01/src/runtime/project-runtime.ts
src/runtime/project-runtime.test.ts
is terminal, and still settles, when a half-built runtime cannot be released
```

Every model fault fails the model test, `Tests 1 failed (1)`, exit 1. Run, the shrunk command
sequence (after the scheduler's own record, which fast-check prints first) and the innermost cause,
as rehearsed twice on the r2 commits (the two new commands changed the generator, so every run
number differs from round 1's):

| Id    | Fault                                                                                      | Run | Shrunk sequence, times                                            | Innermost cause                                                                                                     | Comment above                                                             |
| ----- | ------------------------------------------------------------------------------------------ | --- | ----------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------- |
| `m1`  | a stale reader survives a switch: `isCurrent` compares the slot's status only              | 2   | `reenter(p1),open(p1),drain`, 2                                   | `drain: more than one runtime says it is current: expected [ 'r1', 'r2' ] to have a length of 1 but got 2`          | `return state.status === 'live' && state.services === built;`             |
| `m2`  | a late answer lands after retirement: the feed's reader test always yes                    | 2   | `open(p1),drain,leave,frame(0, change)`, 7                        | `teardown: r1's delivered plan changed after it was withdrawn: expected false to be true`                           | the feed factory's `isActiveReader: isCurrent,`                           |
| `m3`  | a withdrawn reader's reread reads                                                          | 6   | `reenter(p1),openBroken(p1),drain,open(p1),reread(0)`, 5          | `reread: withdrawn r2 sent a request: expected 1 to be +0`                                                          | `if (!isCurrent()) return;` in `reread`                                   |
| `m4`  | double retirement: the feed closed twice, by hand beside its disposal                      | 2   | `open(p1),leave,reenter(p1)`, 5                                   | `teardown: r1's feed closed 2 times, live=false: expected 2 to be 1`                                                | `feed.close();` in the feed's disposer                                    |
| `m5`  | a subscription leaks past retirement: the disposer closes nothing                          | 2   | `open(p1),leave,reenter(p1)`, 5                                   | `teardown: r1's feed closed 0 times, live=false: expected +0 to be 1`                                               | `feed.close();` in the feed's disposer (with `m4`)                        |
| `m6`  | a withdrawn reader's marker gesture writes: the owner handed out regardless                | 2   | `reenter(p1),open(p1),mark(0)`, 2                                 | `mark: withdrawn r1 sent a request: expected 1 to be +0`                                                            | `isCurrent() ? feed.owner : null,`                                        |
| `m7`  | a withdrawn project's connection still reaches its presence                                | 3   | `reenter(p1),openBroken(p1),drain,open(p1),frame(0, connect)`, 7  | `frame(r2, connect): r2's presence changed after it was withdrawn: expected false to be true`                       | `if (isCurrent()) presence.reportConnection(connected);`                  |
| `m8`  | a withdrawn project's roster still reaches its presence                                    | 6   | `reenter(p1),openBroken(p1),drain,open(p1),frame(0, presence)`, 5 | `frame(r2, presence): r2's presence changed after it was withdrawn: expected false to be true`                      | `if (isCurrent()) presence.reportUsers(users);`                           |
| `m9`  | `isCurrent` compares the project, not the runtime: the re-entrant reopen of one project    | 2   | `reenter(p1),open(p1),drain`, 1                                   | `drain: more than one runtime says it is current: expected [ 'r1', 'r2' ] to have a length of 1 but got 2`          | `return state.status === 'live' && state.services === built;` (with `m1`) |
| `m10` | a partial acquisition's refusal not recorded: the owner rethrows its own runtime's failure | 3   | `openBroken(p1),reread(0)`, 6                                     | `teardown refused: Error: a project transition was refused by the slot itself`, caused by `PartialAcquisitionError` | `refusedByRuntime.add(refusal);` in `installRecorded`                     |

`m9`'s counterexample runs through `reenter`: the notification that publishes `r1` asks for `p1`
again from inside it, and the sabotaged `isCurrent` answers yes for both runtimes of that project.
It is **not** re-entry-specific — the same sabotage fails on two plain `open(p1)` — and the shrinker
kept the re-entrant path because the generator reached it first; no `isCurrent` fault was found that
only re-entry exposes, because P2 checks withdrawal synchronously after every `open`, re-entrant or
not. `m10` is re-entry-free and is the partial-acquisition class's teeth.

The examples, each `Tests 1 failed \| 6 skipped (7)`, exit 1:

| Id   | Fault                                                                           | Suite › test                                                                                                 | Observed                                                                                                                                                                                                                 | Comment above                                                             |
| ---- | ------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ------------------------------------------------------------------------- |
| `k1` | the feed published beside the feature surfaces                                  | `project-runtime.test.ts` › `publishes the project’s feature and store surfaces, and nothing else`           | `expected [ 'busy', 'commands', …(10) ] to deeply equal [ 'busy', 'commands', …(9) ]`                                                                                                                                    | `return acquireTransactionally(bag, () => ({`                             |
| `k2` | the transaction's close gives nothing back                                      | `project-runtime.test.ts` › `gives back the feed a half-built runtime had already opened`                    | `expected +0 to be 1` — the half-built runtime's feed never closed                                                                                                                                                       | `return acquireTransactionally(bag, () => ({` (with `k1`)                 |
| `r1` | the stream's roster not told to the presence                                    | `project-runtime.test.ts` › `tells the project’s presence who its stream says is here, and whether it is up` | `expected { users: [], connected: true } to deeply equal { users: [ 'kat', 'lee' ], …(1) }`                                                                                                                              | `if (isCurrent()) presence.reportUsers(users);` (with `m8`)               |
| `r2` | the stream's connection not told to the presence                                | same                                                                                                         | `expected { users: [ 'kat', 'lee' ], …(1) } to deeply equal { users: [ 'kat', 'lee' ], …(1) }` — `connected` stayed `false`                                                                                              | `if (isCurrent()) presence.reportConnection(connected);` (with `m7`)      |
| `o1` | a superseded open rejects instead of settling                                   | `project-runtime.test.ts` › `settles a request a newer one overtook, and builds nothing for it`              | `promise rejected "Error: a project transition was refused b…" instead of resolving`, caused by `TransitionSupersededError: lifetime transition 1 was superseded by 2`                                                   | `if (refusal instanceof TransitionSupersededError) return;`               |
| `o2` | a refused retirement not recorded: the owner rethrows its own runtime's failure | `project-runtime.test.ts` › `shows a retirement that fails as the fatal state, and refuses the next project` | `promise rejected "Error: a project transition was refused b…" instead of resolving`, caused by `a project transition was refused by the slot itself` and `DI_BAG_CLEANUP_FAILED`                                        | `refusedByRuntime.add(refusal);` in `recorded`'s catch                    |
| `o3` | a partial acquisition's refusal not recorded (the `m10` fault)                  | `project-runtime.test.ts` › `gives back the feed a half-built runtime had already opened`                    | `Error: a project transition was refused by the slot itself`, caused by `PartialAcquisitionError`                                                                                                                        | `refusedByRuntime.add(refusal);` in `installRecorded` (with `m10`)        |
| `o4` | a partial acquisition's release refusal not recorded: the rewrap dropped        | `project-runtime.test.ts` › `is terminal, and still settles, when a half-built runtime cannot be released`   | `promise rejected "Error: a project transition was refused b…" instead of resolving`, caused by `a project transition was refused by the slot itself` and `DI_BAG_CLEANUP_FAILED` — the half-built feed's disposer threw | `? new PartialAcquisitionError(failure.cause, recorded(failure.release))` |

#### Proof m1 — a stale reader survives a switch: `isCurrent` compares the slot's status only

`mutations/m1.diff`

#### Proof m2 — a late answer lands after retirement: the feed's reader test always answers yes

`mutations/m2.diff`

#### Proof m3 — a withdrawn reader's reread reads

`mutations/m3.diff`

#### Proof m4 — double retirement: the feed closed twice, by hand beside its disposal

`mutations/m4.diff`

#### Proof m5 — a subscription leaks past retirement: the feed's disposer closes nothing

`mutations/m5.diff`

#### Proof m6 — a withdrawn reader's marker gesture writes: the refresh owner handed out regardless

`mutations/m6.diff`

#### Proof m7 — a withdrawn project's connection still reaches its presence

`mutations/m7.diff`

#### Proof m8 — a withdrawn project's roster still reaches its presence

`mutations/m8.diff`

#### Proof m9 — `isCurrent` compares the project, not the runtime

`mutations/m9.diff`

#### Proof m10 — a partial acquisition's refusal not recorded, seen by the model

`mutations/m10.diff`

#### Proof k1 — the feed published beside the feature surfaces

`mutations/k1.diff`

#### Proof k2 — the transaction's close gives nothing back

`mutations/k2.diff`

#### Proof r1 — the stream's roster not told to the presence

`mutations/r1.diff`

#### Proof r2 — the stream's connection not told to the presence

`mutations/r2.diff`

#### Proof o1 — a superseded open rejects instead of settling

`mutations/o1.diff`

#### Proof o2 — a refused retirement not recorded, so the owner rethrows its own runtime's failure

`mutations/o2.diff`

#### Proof o3 — a partial acquisition's refusal not recorded, seen by the half-built example

`mutations/o3.diff`

#### Proof o4 — a partial acquisition's release refusal not recorded: the rewrap dropped

`mutations/o4.diff`

### 8.2 Slice 2 — the runtime's marker wiring, through the real table

```text
w1
apps/wbs/fe-01/src/runtime/project-runtime.ts
src/components/wbs/plan-chart-seam.test.tsx
rereads a marker refused because a peer already deleted it
```

| Id   | Fault                            | Suite › test                                                                              | Observed                                                                                                                                                          | Comment above                                                                      |
| ---- | -------------------------------- | ----------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------- |
| `w1` | the markers' refusals go nowhere | `plan-chart-seam.test.tsx` › `rereads a marker refused because a peer already deleted it` | `1 failed \| 22 skipped (23)`; `the given combination of arguments (undefined and string) is invalid for this assertion` — no toast was there to hold `no longer` | the markers factory's `announceRefusal: refusals.publish,` in `project-runtime.ts` |

This is packet g's `m1` moved: the same fault, the same test, at the site the check now lives.

#### Proof w1 — the markers' refusals go nowhere

`mutations/w1.diff`

### 8.3 Slice 3 — the page (`apps/wbs/fe-01/src/components/wbs/project-page.tsx`)

```text
q1
apps/wbs/fe-01/src/components/wbs/project-page.tsx
src/components/wbs/project-page.test.tsx
shows the sanitized report when a project will not let go, and never draws the next
q2
apps/wbs/fe-01/src/components/wbs/project-page.tsx
src/components/wbs/project-page.test.tsx
closes the selected project’s stream once the page goes
x1
apps/wbs/fe-01/src/components/wbs/project-page.tsx
src/components/wbs/project-page.test.tsx
hands the presence slot who the project’s stream says is here, and its connection
x2
apps/wbs/fe-01/src/components/wbs/project-page.tsx
src/components/wbs/project-page.test.tsx
hands the presence slot who the project’s stream says is here, and its connection
```

| Id   | Fault                                             | Suite › test                                                                                                    | Observed (`1 failed \| 75 skipped (76)` each)                                                                       | Comment above                                                                             |
| ---- | ------------------------------------------------- | --------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------- |
| `q1` | a fatal project draws the page's main anyway      | `project-page.test.tsx` › `shows the sanitized report when a project will not let go, and never draws the next` | `expected null not to be null` — no `[data-lifetime-fault]`                                                         | `if (projectState.status === 'fatal') {`                                                  |
| `q2` | the owner's effect never leaves the project       | `project-page.test.tsx` › `closes the selected project’s stream once the page goes`                             | `expected +0 to be 1` — the socket was never closed                                                                 | the owner effect's `return () => {`, the line directly above `void projectOwner.leave();` |
| `x1` | the stream's roster never reaches the runtime     | `project-page.test.tsx` › `hands the presence slot who the project’s stream says is here, and its connection`   | `expected { users: [], connected: false } to deeply equal { users: [ 'kat', 'lee' ], …(1) }`                        | `onPresence: handlers.onPresence,`                                                        |
| `x2` | the stream's connection never reaches the runtime | same                                                                                                            | `expected { users: [ 'kat', 'lee' ], …(1) } to deeply equal { users: [ 'kat', 'lee' ], …(1) }` — still disconnected | `onConnectionChange: handlers.onConnectionChange,`                                        |

`x1` and `x2` are packet g's two page proofs moved to the lines that now carry the stream to the
runtime; the page's reset itself is proved by slice 3's red, not by a fault (section 3.8).

#### Proof q1 — a fatal project draws the page's main anyway

`mutations/q1.diff`

#### Proof q2 — the owner's effect never leaves the project

`mutations/q2.diff`

#### Proof x1 — the stream's roster never reaches the runtime

`mutations/x1.diff`

#### Proof x2 — the stream's connection never reaches the runtime

`mutations/x2.diff`

## 9. Verification

### 9.1 Every fenced diff and script applies, extracted from this document, in slice order

The patches and both scripts must apply in slice order and produce exactly the rehearsal's final tree.
Every fault patch must apply to that tree — on the rehearsal base, **and** on that base
with packet h's executor comment sites filled in the files this packet patches. `fill=1` inserts a
two-line `// Proof:` comment above each of those sites, anchored on the line packet h's section 8
names: `t1` in `wbs-table.tsx` (`[projectServices, projectId],`), `t2` in `use-plan-read.ts` (the
writer memo's `isActiveReader: () =>`, the third of three) and `q1` in `project-page.tsx` (`const
projectServices = useMemo(() => projectServicesOver(api), [api]);`) — three sites, six lines; then,
after every patch, it fills this packet's own twelve slice-1 comment sites in `project-runtime.ts`
and checks that slice 2's `w1` still applies. The scratch tree gets a `node_modules` link so the
suites script's Prettier pass resolves; `.gitignore` excludes it.

```sh
set -euo pipefail
packet=docs/superpowers/plans/2026-09-21-batch-6/050-7-j-project-runtime.md
base=a687bf3892e1cd06500564d671325817c997e505
final=62bcab3305893f1c9cff8a0fbda2ae86de640060
test -f "$packet"
test -d node_modules
modules=$(pwd)/node_modules
# Inserts a two-line comment above the Nth line (default 1) whose trimmed text is exactly $2.
fill_above() {
  file=$1
  anchor=$2
  nth=${3:-1}
  test -f "$file"
  awk -v a="$anchor" -v n="$nth" '
    { t = $0; sub(/^ +/, "", t) }
    t == a { seen++ }
    t == a && seen == n {
      match($0, /^ */); ind = substr($0, 1, RLENGTH)
      print ind "// Proof: simulated, standing where an executor writes one; the words are"
      print ind "// not knowable from here."
    }
    { print }
  ' "$file" > "$file.filled"
  mv "$file.filled" "$file"
}
for fill in 0 1; do
  work=$(mktemp -d "${TMPDIR:?}/extract-XXXXXX")
  mkdir -p "$work/patches" "$work/mutations" "$work/tree"
  bash "$(dirname -- "$packet")/read-frontend-plan-patches.sh" "$packet" "$work" patches
  count=$(find "$work/patches" -name '*.diff' | wc -l)
  echo "fill=$fill extracted=$count"
  test "$count" -eq 9
  bash "$(dirname -- "$packet")/read-frontend-plan-patches.sh" "$packet" "$work" editors
  bash "$(dirname -- "$packet")/read-frontend-plan-patches.sh" "$packet" "$work" mutations
  count=$(find "$work/mutations" -name '*.diff' | wc -l)
  echo "fill=$fill fault-patches=$count"
  test "$count" -eq 23
  # A real repository holding exactly the base tree, so --check has something to check against.
  git archive "$base" | tar -x -C "$work/tree"
  fe="$work/tree/apps/wbs/fe-01"
  if [ "$fill" -eq 1 ]; then
    fill_above "$fe/src/components/wbs/wbs-table.tsx" "[projectServices, projectId],"
    fill_above "$fe/src/components/wbs/use-plan-read.ts" "isActiveReader: () =>" 3
    fill_above "$fe/src/components/wbs/project-page.tsx" \
      "const projectServices = useMemo(() => projectServicesOver(api), [api]);"
    filled=$(cat "$fe/src/components/wbs/wbs-table.tsx" "$fe/src/components/wbs/use-plan-read.ts" \
      "$fe/src/components/wbs/project-page.tsx" | grep -c 'Proof: simulated')
    echo "fill=1 filled-sites=$filled"
    test "$filled" -eq 3
  fi
  git -C "$work/tree" init -q
  git -C "$work/tree" add -A
  git -C "$work/tree" -c user.email=x@example.invalid -c user.name=x commit -qm base
  ln -s "$modules" "$work/tree/node_modules"
  # --check and apply are SEPARATE commands: joined with && under set -e, a failed
  # check does not stop the shell and a later iteration can still reach the end.
  for n in 01 02 03 04; do
    git -C "$work/tree" apply --check "$work/patches/$n.diff"
    git -C "$work/tree" apply "$work/patches/$n.diff"
  done
  suites="src/components/ui/page-shortcuts.test.tsx"
  for name in gantt-panel optimization-integration plan-cards plan-cells plan-chart-seam \
    plan-dependencies plan-estimates plan-filter plan-keyboard plan-layout plan-read-and-write \
    plan-row-dependencies plan-row-render-cost plan-structure plan-table plan-toolbar; do
    suites="$suites src/components/wbs/$name.test.tsx"
  done
  # shellcheck disable=SC2086 # seventeen fixed paths without spaces
  (cd "$fe" && bun "$work/suites-over-client.ts" $suites | tail -n 1 \
    && GSETTINGS_BACKEND=memory bunx prettier --write $suites > /dev/null)
  git -C "$work/tree" apply --check "$work/patches/05.diff"
  git -C "$work/tree" apply "$work/patches/05.diff"
  (cd "$work/tree" && bun "$work/table-regions.ts" apps/wbs/fe-01/src/components/wbs/use-plan-read.ts \
    apps/wbs/fe-01/src/components/wbs/wbs-table.tsx)
  for n in 06 07 08 09; do
    git -C "$work/tree" apply --check "$work/patches/$n.diff"
    git -C "$work/tree" apply "$work/patches/$n.diff"
  done
  echo "fill=$fill all 9 applied, the suites script after 04 and the regions script after 05"
  for m in "$work"/mutations/*.diff; do
    git -C "$work/tree" apply --check "$m"
  done
  echo "fill=$fill all 23 fault patches check against the result"
  git -C "$work/tree" status --porcelain --untracked-files=all | wc -l
  if [ "$fill" -eq 0 ]; then
    mkdir "$work/final"
    git archive "$final" | tar -x -C "$work/final"
    diff -r --exclude=.git --exclude=node_modules "$work/tree" "$work/final"
    echo "fill=0 tree identical to $final"
  else
    runtime="$fe/src/runtime/project-runtime.ts"
    left=$(cat "$fe/src/components/wbs/wbs-table.tsx" "$fe/src/components/wbs/use-plan-read.ts" \
      "$fe/src/components/wbs/project-page.tsx" | grep -c 'Proof: simulated')
    echo "fill=1 simulated comments left=$left"
    test "$left" -eq 1
    for anchor in "return state.status === 'live' && state.services === built;" \
      "if (!isCurrent()) return;" "feed.close();" "isCurrent() ? feed.owner : null," \
      "if (isCurrent()) presence.reportConnection(connected);" \
      "if (isCurrent()) presence.reportUsers(users);" \
      "return acquireTransactionally(bag, () => ({" \
      "if (refusal instanceof TransitionSupersededError) return;"; do
      fill_above "$runtime" "$anchor"
    done
    fill_above "$runtime" "isActiveReader: isCurrent," 1
    # The two recorded refusals: `recorded`'s catch, then `installRecorded`'s.
    fill_above "$runtime" "refusedByRuntime.add(refusal);" 1
    fill_above "$runtime" "refusedByRuntime.add(refusal);" 2
    # The partial acquisition's rewrap, `o4`'s own site.
    fill_above "$runtime" "? new PartialAcquisitionError(failure.cause, recorded(failure.release))"
    test "$(grep -c 'Proof: simulated' "$runtime")" -eq 12
    git -C "$work/tree" apply --check "$work/mutations/w1.diff"
    echo "fill=1 w1 checks with all twelve slice-1 sites filled"
  fi
done
```

Observed on 2026-09-24, after the final Prettier `--check` of this document:

```text
fill=0 extracted=9
fill=0 fault-patches=23
suites=17 sites=256
read hook: 108 lines replaced by 19
table: 18 lines replaced by 14
fill=0 all 9 applied, the suites script after 04 and the regions script after 05
fill=0 all 23 fault patches check against the result
34
fill=0 tree identical to 62bcab3305893f1c9cff8a0fbda2ae86de640060
fill=1 extracted=9
fill=1 fault-patches=23
fill=1 filled-sites=3
suites=17 sites=256
read hook: 110 lines replaced by 19
table: 20 lines replaced by 14
fill=1 all 9 applied, the suites script after 04 and the regions script after 05
fill=1 all 23 fault patches check against the result
34
fill=1 simulated comments left=1
fill=1 w1 checks with all twelve slice-1 sites filled
```

`git apply --check` prints nothing on success, which is why the script's own `echo` lines are the
evidence and why every count is asserted rather than printed. The number printed after the fault
check is the paths changed against the base: thirty-four — every owned path of the three slices but
`verify.md`, which the executor writes. The `fill=0` tree is byte-identical to the rehearsal's final
commit (`diff -r` printed nothing), which holds the two `<observed-date-j>` placeholders slice 3
step 4 replaces. In the `fill=1` run the regions script replaced 110 and 20 lines — the base's 108
and 18 plus the two simulated comment lines in each region — the simulated `t2` and `t1` lines went
with their regions, `q1`'s survived in place, and every fault patch still checks.

**Replayed on the real packet h tree.** The round-1 reviewer ran this script's round-1 form on
`7a76f2f33` (packet h's lane merged, its real `Proof:` comments in place): all nine diffs applied in
order, the suites script printed `suites=17 sites=256`, the regions script printed `read hook: 111
lines replaced by 19` and `table: 21 lines replaced by 14` — h's real comments are three lines where
this script simulates two, and the anchors absorb either — and every fault patch checked. The round-2
reviewer replayed round 2's form on the dispatch base itself, `4f40a1ed7` (main after packet h's
PR 55, its tree identical to `7a76f2f33`): the same `111`/`21` region counts, all twenty-two fault
patches checked, 34 paths. Round 3 changes only one slice-1 test file, which h does not touch. The
planner still reruns it on the dispatch base before the first dispatch.

**A failed check stops the run**: the same two-line form as packets g and h, where the `&&` variant
was rehearsed printing its success line after `error: patch failed` and exiting 0.

Every **intermediate** tree typechecks: `wbs-fe-01:typecheck` exit 0 on each of the three rehearsal
commits, each committed with the hooks on. Exactly two trees do not: the red checkpoints of slices 1
and 2, each after that slice's contract and test side and before its implementation (section 6 gives
each one's diagnostics); slice 3's red is a runtime red only. A red is rebuilt only from the previous
slice's tree plus that slice's test side, never by reverse-applying patches on a later tree.

### 9.2 The strict OpenSpec block, reproduced

```sh
set -euo pipefail
mkdir -p "$TMPDIR/evidence"
report=$(mktemp "$TMPDIR/evidence/openspec-validation.XXXXXX.json")
bash docs/superpowers/plans/checks/validate-openspec.sh "$report"
```

The rehearsal command guard refused `rm -f`.
Rehearsed on the base and after every slice: `{"items":114,"passed":114,"failed":0}` each time — the
new requirement and its scenarios live in a document that already counted as one item.

### 9.3 Commands actually run, and what each reported

All on 2026-09-24, by this packet's author, on a rehearsal branch cut at `a687bf38` where each slice
was committed **with the hooks on** (lefthook passed for all three commits), not inside an executor
sandbox: `a70dab9e` (slice 1), `16a105ff` (slice 2) and `62bcab33` (slice 3), on the throwaway
branch `rehearse/050-7-j-r3` — round 2's slices (`fad97db2`, `d43101b9`, `49fae67f`, kept on
`rehearse/050-7-j-r2`) with round 2's review's seventh example added to slice 1; round 1's
(`0142dc1a`, `dc8b5706`, `fcb49202`) stay on `rehearse/050-7-j`. Each later slice differs from its
round-2 twin only by the one test file slice 1 carries forward. Each red was rebuilt from the previous slice's commit plus that slice's
contract and test side only; each fault was injected into the final commit, whose bytes in every
faulted file equal the owning slice's.

| Check                                   | Base `a687bf38` | Slice 1                      | Slice 2                      | Slice 3                       |
| --------------------------------------- | --------------- | ---------------------------- | ---------------------------- | ----------------------------- |
| sandbox node suite (files·tests)        | 51·687          | 53·695                       | 53·695                       | 53·695                        |
| preferences suite                       | 4·39            | 4·39                         | 4·39                         | 4·39                          |
| zoned (Auckland)                        | 2·3             | 2·3                          | 2·3                          | 2·3                           |
| runtime pair (slice 1's `s1-*-runtime`) | —               | 2·8                          | 2·8                          | 2·8                           |
| read-and-write suite                    | 88              | 88                           | 88                           | 88                            |
| page and router                         | 2·78            | 2·78                         | 2·80                         | 2·81                          |
| adopted set, serial                     | 20·1215         | 20·1215                      | 20·1217                      | 20·1218                       |
| red typecheck                           | —               | exit 1, 14 errors in 2 files | exit 1, 4 errors in 2 files  | none: a runtime red           |
| red Vitest                              | —               | 2 files failed, no tests     | `Tests 5 failed (5)`, 1 file | `1 failed \| 75 skipped (76)` |
| typecheck on the slice's commit         | 0               | 0                            | 0                            | 0                             |
| faults observed failing, file restored  | —               | 18 of 18                     | 1 of 1                       | 4 of 4                        |
| strict OpenSpec                         | 114 · 114 · 0   | 114 · 114 · 0                | 114 · 114 · 0                | 114 · 114 · 0                 |

(`51·687` is 51 files, 687 tests.) Every proof filter was run on the final tree first and matched
exactly one test — twenty-three faults over eleven distinct titles — and the twenty-three were then run
through section 8's own loop, each `status=1` with its table's `Tests` line, each restore
`cmp`-identical, each green rerun `status=0`. The ten model faults were run three times (r2 twice, r3 once), with identical
run numbers and shrunk sequences.

**What was tried and found unprovable** (section 3.8): the writer's `isActiveReader` inside the
runtime made `() => true` against `does not spend an old API success against its busy replacement`
— `1 passed \| 87 skipped (88)`; the undo stack's `project.isCurrent` made always-true against four
suites — `Tests 262 passed (262)`; the table's `key` removed against `starts a created project
without the previous project’s row anchors` — `1 passed \| 74 skipped (75)`; a header that keeps the
last runtime's presence while none is live against slice 3's new example — `1 passed`. None is
claimed.

On the final commit: `wbs-fe-01:lint` exit 0; `nx format:check --all` exit 0; `wbs-fe-01:typecheck`
exit 0; slice 2's builder `git grep` empty. Round 1's planner-only runs, on `fcb49202`: `wbs-fe-01:build` exit 0 (`✓ built in 891ms`); `tool-devsync:test` 366 pass, 0 fail; `wbs-fe-01:test:unit` 55 files, 717 tests and `wbs-fe-01:test` UTC 142 files, 3064 tests, zoned 2 · 3 — against the base's 53·710 and 140·3054, each exit 0 (section 9.4). Round 2 reran, on `49fae67f`: typecheck and lint exit 0, the adopted set 20·1218. Round 3 reran, on `62bcab33`: typecheck and lint exit 0, the sandbox node suite 53·695, the runtime pair 2·8. The whole targets, build and devsync were not rerun for rounds 2 and 3, which change slice 1's runtime files and add one example to an existing node-tier suite; each whole target is expected one test above round 1's.

### 9.4 Planner-only, with the expected relative delta

The sandbox cannot run these: three tests in two files spawn `bun` from Node, there is no browser, a
build writes outside the attempt's lane, and devsync writes Git objects.

| Check                                                                                                                                                                                            | Expected, relative to the base                                                                                                  | Planner's own rehearsal                                                                                                                              |
| ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------- |
| `NX_DAEMON=false env -u CLAUDECODE -u CLAUDE_CODE_ENTRYPOINT bunx nx run wbs-fe-01:test:unit`                                                                                                    | slice 1 **+ 2 files, + 8 tests**; slices 2 and 3 unchanged                                                                      | base 53 files, 710 tests; round 1 final 55 files, 717 tests; exit 0 both (round 3 expects 718; not rerun)                                            |
| `NX_DAEMON=false env -u CLAUDECODE -u CLAUDE_CODE_ENTRYPOINT bunx nx run wbs-fe-01:test`                                                                                                         | UTC: slice 1 **+ 2 files, + 8 tests**, slice 2 **+ 2 tests**, slice 3 **+ 1 test**. Auckland zoned unchanged                    | base UTC 140 files, 3054 tests, zoned 2 · 3; round 1 final UTC 142 files, 3064 tests, zoned 2 · 3; exit 0 both (round 3 expects 3065 UTC; not rerun) |
| `NX_DAEMON=false bunx nx run wbs-fe-01:build`                                                                                                                                                    | exit 0 after each slice                                                                                                         | exit 0 on round 1's final commit, `✓ built in 891ms` (not rerun for round 2)                                                                         |
| `NX_DAEMON=false env -u CLAUDECODE -u AGENT bunx nx run tool-devsync:test --skip-nx-cache`, with the slice committed or staged                                                                   | unchanged; no project target, no module index block, no pre-namespacing path in any owned document                              | 366 pass, 0 fail, exit 0 on round 1's final commit, the slices committed; the packet commit's own devsync, round 2, in §15's commit                  |
| `CI=1 E2E_PORT_SHIFT=<a multiple of 300 clear of every live run, checked with ss -ltn> NX_DAEMON=false env -u CLAUDECODE -u CLAUDE_CODE_ENTRYPOINT -u AGENT bunx nx run wbs-fe-01:e2e -- <spec>` | exit 0, unchanged, after slices 2 and 3 — every spec that opens a project, since the table now appears once its runtime is live | **Pending planner verification.** Not run in this rehearsal.                                                                                         |
| the same target **unfiltered**, on its own shift, on the final integration commit                                                                                                                | exit 0. The batch README's "Integration verification" requires the whole frontend browser suite once a frontend change lands    | **Pending planner verification.** Not run, not waived.                                                                                               |
| `bin/h2puni-gate.sh <sha>`                                                                                                                                                                       | exit 0 on the shared build host                                                                                                 | **Not run**; reported as pending, never as passed.                                                                                                   |

`env -u CLAUDECODE -u CLAUDE_CODE_ENTRYPOINT` is not decoration: `CLAUDECODE=1` changes Bun's test
output and fails thirteen unrelated tests in this repository.

### 9.5 What none of this proves

- No browser ran. The Chromium checks are the planner's and are pending, not waived.
- The table suites draw through a fixture that installs the runtime synchronously and does not gate
  on retirement; only `project-page.test.tsx`, `app-router.test.tsx` and the model test exercise the
  real owner.
- What the owner's model covers of lesson 16: a request re-entered from inside the owner's own
  notification (`reenter`) and a partial acquisition (`openBroken`), each with a sabotage red at a
  recorded run (`m9`, `m10`). What stays the slot model's alone: a disposal that rejects or outruns
  its budget (the owner's model closes through the real close behind one scheduled step and never
  fails), and a request issued from inside the installer. The owner's handling of a failed
  retirement is proved by the example `o2` only. No `isCurrent` fault was found that only
  re-entry exposes (§8.1, `m9`), and the snapshot-reading `settle` the review flagged survived the
  model (§3.3).
- The route-unmount and Strict Mode retirement failure is invisible: named residual (§3.8, §12).
- Four guards are carried, not proved (section 3.8): the writer's `isActiveReader` in the runtime,
  the undo stack's `isCurrent`, the table's `key`, and the header's "nobody" while no runtime is
  live.
- The `fill=1` run proves the patches and scripts survive comments **at** packet h's three named
  sites; the planner's rerun of section 9.1 on the real base is what proves the rest.

## 10. Stop conditions

Each is false on the real starting tree, checked on 2026-09-24.

1. Step 0a's status is not empty, or `base` differs from the slice note's SHA. Stop: the clone is not
   the tree this packet was reviewed against.
2. Step 0b extracts other than 9 patches, scripts of other than 42 and 87 lines, or other than 23
   fault patches. Stop: this document is not the one reviewed.
3. A patch fails `git apply --check`, the suites script prints any last line but `suites=17
sites=256` or exits non-zero, or the regions script prints anything but its two lines or exits
   non-zero. Stop and report the exact error; never hand-edit a file into shape.
4. A baseline (step 0c or a slice's step 1) exits non-zero. Stop, except for the known cases in 11.
5. A red checkpoint shows **no** failure, or different diagnostics than section 6 names. Either means
   the tests did not land as written.
6. An adopted-set green run differs from its step-1 number by anything but the slice's own additions
   (+2 in slice 2, +1 in slice 3). Stop.
7. A proof filter matches zero tests, or more than one. Stop.
8. A fault leaves its named test passing. Restore, re-read the table, redo once; if it still passes,
   stop — the check may not be where this packet says it is.
9. The strict OpenSpec block exits non-zero, or `passed` falls below step 0's number.
10. Slice 2's builder `git grep` prints anything. Stop: delivery still builds a project service.
11. **Known, not this packet's:** in `claims.db.test.ts`, `bounds terminal lock contention and
retries until a held write commits` failing; a single `Test timed out in 5000ms` in one of the
    twenty adopted files during a serial run on a loaded host; or a `DiBagCloseCancelledError`
    (`DI_BAG_CLOSE_TIMEOUT`) from the `live-application` fixture's own `afterEach` retirement. Record
    it, rerun **that file alone once**, and stop only if it fails again.
12. At hand-over, the status shows any path outside the slice's own list. Stop.
13. Anything asks for a `git` state change in the clone, a network call, a browser, or `--no-verify`.

## 11. Out of lane

- `runtime/lifetime-slot.ts`, `runtime/application-runtime.ts`, `runtime/application-*`: read only;
  `acquireTransactionally` is imported, not changed.
- Packet g's stores and channel (`modules/channel.ts`, `plan-writer/busy-store.ts`,
  `plan-feed/delivered-plan-store.ts`), their model tests, `use-channel-listener.ts`,
  `use-snapshot-changes.ts`; `presence-store.ts` only for its one JSDoc sentence.
- The plan feed, calendar markers, plan writer and plan commands modules' `.ts` files, and
  `modules/project/composition.ts` (packet h's executor writes into it), and
  `src/testing/project-services-of.ts`.
- `lib/*`, `app-router.tsx`, `components/chrome/*`, `saved-plans-panel.tsx`, every suite but the
  seventeen of slice 2 and `project-page.test.tsx`.
- `project.json`, the Vitest configs but `vitest.node-suites.ts`, `bun.lock`, `package.json`: no
  dependency is added, removed or bumped.

## 12. Hand-over to the next packet

- **Task 10's last outcome — saved plans.** The shelf (`saved-plans-panel.tsx`, `lib/saved-plan-*`)
  keeps its own `subscribeToProject` watch keyed by the selected project. A feature facade over its
  list, save, compare and watch, registered in `installProjectRuntime` beside the feed, with its
  watch given back by the runtime's close, is what ticks task 10. `ProjectRuntime` is the seam.
- **The fatal nobody sees (task 7 and task 11).** A project retirement that fails during route
  unmount or Strict Mode's cleanup resolves `leave()` as a modelled refusal, and no page is left to
  draw it and nothing logs it (§3.8). Route the project owner's terminal fault to the application's
  lifecycle report — a seam out of `application-bootstrap.tsx`'s `showFatal` — or have the session's
  retirement join the project's and report it, as the Log out requirement already wants for
  project-then-session retirement.
- **Task 11** inherits: the owner (`createProjectOwner`) and the page's effect, which already route
  switch, unmount and Strict Mode re-entry through one withdrawal; its tests should drive the page
  through the router for route unmount, wrap the page in `<StrictMode>`, and open the window between
  a commit and its passive effect so the undo stack's `isCurrent` and the table's `key` become
  provable (section 3.8). `plan-writer.feature.ts`'s note about a same-reader renewal wants
  rewording then, citing that `createPlanReading` opens its refresh owner exactly once per feed.
- **Task 7 (Log out)** can retire the project through the same owner before the session: the page's
  effect cleanup is the project half.
- **Task 13** can state "no delivery builds a project service" by symbol — `ProjectServices`'s
  members resolved from nowhere under `components/` — rather than slice 2's regex.

## 13. Assumptions recorded rather than asked

1. **Presence resets on a switch** (section 3.6). The brief left the decision to this packet.
2. **Task 10 stays unticked** because it names saved plans; the note records what moved. Ticking it
   with saved plans owed would be the dishonest reading.
3. **One slot per page mount**, built by `useState(createProjectOwner)`: the owner holds nothing
   until `open`, so Strict Mode's discarded initializer leaks nothing, and a page is the project's
   owner in the lifetime map.
4. **The runtime is not a sealed DI Bag module** with a label: it has no private binding worth
   sealing (every service but the feed's internals is published) and no host requirement a module
   label would name. Its graph is built by one installer, as the application's host graph is.
5. **The suites draw through a fixture** rather than through the page's owner: the owner is
   asynchronous by design and 256 sites assert synchronously after `render`; the fixture's
   difference — no gate, no fatal state — is stated in its JSDoc and in section 9.5.
6. **A new stream source is a new reader**, as a new client is; the one test that asserted the
   opposite is edited and retitled (section 3.7). Production never renews a stream under one
   project.
7. **Serial runs for the multi-file suites**, as the project's own `test` target runs them.

## 14. The brief, point by point

### 14.1 The non-negotiables of the commissioning brief

| Requirement                                                                                                                                                             | Where this packet meets it                                                                              |
| ----------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------- |
| a project runtime as a lifecycle with an owner, retirement and replacement on switch                                                                                    | §3.1–3.3: `createProjectOwner` over one slot; §3.4 the page's effect                                    |
| a written state machine (states, events, invariants)                                                                                                                    | §3.1                                                                                                    |
| `fc.asyncModelRun` model test; sabotages (stale reader after switch, late answer after retirement, double retirement, subscription leak) each failing at a recorded run | §8.1 `m1` (run 2), `m2` (2), `m4` (2), `m5` (2), plus `m3`, `m6`–`m10`; rehearsed twice, identical      |
| "Unknown is not OK"; production-path negatives with `Proof:` comments dated by the executor                                                                             | §8: twenty-three faults, each observed; §3.8 and §9.3 name what was tried and could not be proved       |
| no `any`, unchecked cast or `!` outside tests; names carry the domain; no product names in identifiers                                                                  | none in the production diffs; `createProjectOwner`, `installProjectRuntime`, `isCurrent`, `NOBODY_HERE` |
| module-identifier grammar                                                                                                                                               | N/A: no module identifier is added (§13.4)                                                              |
| presence decided, in the packet and the delta spec                                                                                                                      | §3.6; slice 3's scenario and the amended g scenario                                                     |
| task 10 honest                                                                                                                                                          | not ticked; dated note naming saved plans (§7.11)                                                       |
| rehearsal commits, one per slice, hooks on; reds observed on the previous slice plus the test side; faults run, restored, `cmp`                                         | §9.3                                                                                                    |
| exact planner commit subjects and shell-ready `owned.txt` blocks                                                                                                        | §6 each slice's step 9 and subject line                                                                 |
| relative counts; planner-only checks marked                                                                                                                             | §6 every expectation is step 0 ± the slice's own; §9.4                                                  |
| §9.1-style extraction proving each tree                                                                                                                                 | §9.1, `fill=0` identical to the final rehearsal commit; `fill=1` over h's sites                         |
| `legacy-root` exemption if a pre-namespacing path is cited                                                                                                              | none cited: every path is `apps/wbs/fe-01/…` or relative to it; devsync on the packet commit (§15)      |
| no absolute path outside Dispatch; `--driver claude` and `--require-ancestor <H3>` on every dispatch line                                                               | §6 Dispatch                                                                                             |

### 14.2 The batch-6 addendum's twenty points

| Point                       | Assessment                                                                                                                                                                                                                                                                                                                            |
| --------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 1. Reproduced red           | Met for all three slices: compiler and runtime reds (slices 1, 2) and a runtime red (slice 3), each rebuilt from the previous slice plus its test side, diagnostics pasted (§6).                                                                                                                                                      |
| 2. Typecheck and lint       | Met: both native per slice, exit 0 on each rehearsed commit, every slice committed with lefthook on (§9.3).                                                                                                                                                                                                                           |
| 3. Path counts              | Met: each hand-over lists the slice's exact paths (8, 26, 10); the planner's own commit adds only this document.                                                                                                                                                                                                                      |
| 4. Failure-visible commands | Met: every check records its own status and `expect-status.sh` asserts it; both scripts refuse on any unrecognised input.                                                                                                                                                                                                             |
| 5. HEAD-reading tests       | N/A: no project, target or CI path is renamed.                                                                                                                                                                                                                                                                                        |
| 6. Sandbox constraints      | Met: whole targets, build, devsync and Chromium are the planner's, with expected deltas (§9.4).                                                                                                                                                                                                                                       |
| 7. Known race               | Met: named, one rerun, no repair authority (§10.11).                                                                                                                                                                                                                                                                                  |
| 8. Names                    | Met: no product name in an identifier; no module id added.                                                                                                                                                                                                                                                                            |
| 9. Packet form and evidence | Met: three slices, each ending in a planner commit with its exact subject; relative baselines; production-path negatives with observed messages; the unprovable named, not skipped.                                                                                                                                                   |
| 10. Pins                    | Met: no pin touched.                                                                                                                                                                                                                                                                                                                  |
| 11. Pipeline exit handling  | Met: the fault `diff` form after one command; the filter count, the placeholder check and the builder check read single commands or captured output.                                                                                                                                                                                  |
| 12. Planner chaining        | Met: the extraction stops at the first failed check (§9.1).                                                                                                                                                                                                                                                                           |
| 13. Module index            | N/A with reason: no file is added to a module directory (`runtime/` and `testing/` are not modules), and the one `fe-01` module that carries a `module-index` block, `preferences`, is untouched.                                                                                                                                     |
| 14. Bun directory filters   | N/A: every suite runs through Vitest from `apps/wbs/fe-01`.                                                                                                                                                                                                                                                                           |
| 15. Interleaving property   | Met: the owner and its runtimes under `fc.scheduler`-ordered answers, frames, gestures and disposals (§3.1, §7.2).                                                                                                                                                                                                                    |
| 16. Model-based remedy      | Met, with its limit stated: `fc.asyncModelRun` against a reference model with re-entrant requests from inside the owner's notification and partial acquisitions among its commands, ten sabotages red at recorded runs (§8.1); a disposal that rejects or times out, and installer re-entry, are the slot model's alone (§3.1, §9.5). |
| 17. Seeded evidence         | N/A: no slice reads an earlier attempt's evidence.                                                                                                                                                                                                                                                                                    |
| 18. Symbol-based checks     | N/A: no code-shape checker is introduced; slice 2's `git grep` is a verification command, and task 13 owns the symbol-based rule (§12).                                                                                                                                                                                               |
| 19. Missing-file grep       | Met: every grep over a file follows a `test -f` or reads captured output.                                                                                                                                                                                                                                                             |
| 20. Honest limits           | Met: §3.8 and §9.5 — task 10 not ticked, four carried guards, the fixture's difference, what the owner's model does and does not generate, the invisible unmount-time fatal, the fill limits.                                                                                                                                         |

## 15. Ready to commit

| Slice | Paths                                                                                                                                                                                                                                                                                                                                                                               | Subject                                                                                     |
| ----- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------- |
| 1     | `spec.md`, `verify.md`, `apps/wbs/fe-01/vitest.node-suites.ts`, `apps/wbs/fe-01/src/{modules/project/contract.ts,components/wbs/use-plan-read.ts}` — **5 modified**; `apps/wbs/fe-01/src/runtime/{project-runtime.ts,project-runtime.model.test.ts,project-runtime.test.ts}` — **3 new**                                                                                            | `feat(frontend): own the selected project's plan services in one project runtime`           |
| 2     | `spec.md`, `verify.md`, `apps/wbs/fe-01/src/modules/project/contract.ts`, `apps/wbs/fe-01/src/components/wbs/{use-plan-read.ts,wbs-table.tsx,project-page.tsx,project-page.test.tsx}`, `apps/wbs/fe-01/src/runtime/project-runtime.ts` (the `w1` comment), the seventeen suites of §6 step 0b — **25 modified**; `apps/wbs/fe-01/src/testing/wbs-table-over-client.tsx` — **1 new** | `refactor(frontend): draw the table from the selected project's runtime, owned by the page` |
| 3     | `spec.md`, `verify.md`, `tasks.md`, `docs/superpowers/plans/2026-09-21-batch-4/050-7-frontend-lifetime-map.md`, `apps/wbs/fe-01/src/components/wbs/{project-page.tsx,project-page.test.tsx}`, `apps/wbs/fe-01/src/modules/{plan-feed,calendar-markers,project}/README.md`, `apps/wbs/fe-01/src/modules/plan-feed/presence-store.ts` — **10 modified**                               | `refactor(frontend): hand the header the selected project's presence, reset on a switch`    |

(`spec.md`, `verify.md` and `tasks.md` are under `openspec/changes/adopt-frontend-lifetimes/`.) After the
last commit the host gate runs on the shared build host with the committed hash, and its printed
running-hash line and exit status are recorded. Anywhere else it is reported as not run, with the
reason — never as passed. The Chromium runs of §9.4 are reported the same way until they have happened.

## 16. Round 1, disposed

| Finding                                                             | Disposal                                                                                                                                                                                                                                                                                                                                                                      |
| ------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Critical 1 — slice 2's owned list omits `project-runtime.ts`        | Fixed: slice 2 owns 26 paths; step 9's list holds it (`-eq 26`); step 10 expects twenty-five ` M` and one `??`; §4.2 and §15 follow.                                                                                                                                                                                                                                          |
| Important 1 — the owner's model has no re-entry, partial or timeout | The stronger option: `reenter(p)` (an `open` from inside the owner's own notification) and `openBroken(p)` (a `PartialAcquisitionError` after the feed opened) join the model, with `m9` and `m10` red at recorded runs; §3.1, §9.5 and §14.2 row 16 say what stays the slot model's (a failing or expiring disposal, installer re-entry).                                    |
| Important 2 — `settle` classifies by a later snapshot               | Fixed: the owner records, by identity, every refusal its own runtimes raise (construction, partial release, retirement) and `settle` classifies by the refusal; "impossible" is gone from `open`'s JSDoc. New negatives `o2` (moved to the retirement record) and `o3`/`m10` (the construction record). The old form survived the extended model and that is recorded (§3.3). |
| Important 3 — a failed retirement on unmount is invisible           | Named residual, no code change (§3.8, §12): the bootstrap's report is local to `bootstrapApplication`, and a seam out of it is task 7/11's.                                                                                                                                                                                                                                   |
| Important 4 — dispatch waits for h's merge                          | Unchanged: Dispatch already says the base is main after h's lane merged, and §9.1 is rerun on that merge.                                                                                                                                                                                                                                                                     |
| Minor 1 — `q2`'s anchor                                             | Fixed: the line directly above `void projectOwner.leave();`.                                                                                                                                                                                                                                                                                                                  |
| Minor 2 — why the renewal case is gone                              | Recorded in §3.8: `createPlanReading` opens its refresh owner once per feed; §12 carries it to task 11.                                                                                                                                                                                                                                                                       |
| Minor 3 — the undo stack's simplified guard                         | Named in §3.8.                                                                                                                                                                                                                                                                                                                                                                |
| Minor 4 — §14.2 row 13                                              | Fixed: `preferences/README.md` carries a `module-index` block and is untouched.                                                                                                                                                                                                                                                                                               |
| Minor 5 — the awaited unsubscribes                                  | No change, as the review says.                                                                                                                                                                                                                                                                                                                                                |

## 17. Round 2, disposed

| Finding                                                        | Disposal                                                                                                                                                                                                                                                                                                                                                                                                                        |
| -------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Important 1 — the partial acquisition's rewrap has no negative | Fixed: a seventh example, `is terminal, and still settles, when a half-built runtime cannot be released` (the feed's close throws and the commands cannot be built), and fault `o4` — the rewrap replaced by `? failure` — observed red, with its own comment site above the rewrap, filled by §9.1 (twelve sites). Counts rippled: runtime pair 2·8, sandbox +8 tests, the examples' `(7)`, 72 record lines, 23 fault patches. |
| Minor 1 — §14.2 row 3                                          | Fixed: `(8, 26, 10)`.                                                                                                                                                                                                                                                                                                                                                                                                           |
| Minor 2 — §14.1's duplicated phrase                            | Fixed.                                                                                                                                                                                                                                                                                                                                                                                                                          |
| Minor 3 — `m9` is `m1`'s twin                                  | No change, as the review allows; §8.1 already says so.                                                                                                                                                                                                                                                                                                                                                                          |
