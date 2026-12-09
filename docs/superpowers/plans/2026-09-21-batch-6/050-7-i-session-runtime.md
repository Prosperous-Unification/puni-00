# 050.7 i — the session runtime: one owner, keyed by user, for the directory and the project

|             |                                                                                                                                                                                                                                                |
| ----------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Work item   | 050.7 "Three lifetimes with DI Bag and the runtime owner: application, session, project" — **fourteenth packet**                                                                                                                               |
| Size class  | M — three slices, each one executor attempt                                                                                                                                                                                                    |
| Predecessor | 050.7j (`050-7-j-project-runtime.md`, beside this packet once it lands) — `createProjectOwner`, `installProjectRuntime` and `ProjectRuntime`, and its section 12, "Hand-over to the next packet"                                               |
| Advances    | OpenSpec task **6** of `adopt-frontend-lifetimes` — **ticked** in slice 3, every sentence met (section 3.8). Designed for task **7** (Log out, packet k): the session's retirement already retires its project first and fails when it cannot. |
| Revision    | Second: the round-1 review applied — two model commands (a sign-in from inside the owner's notification, an unbuildable sign-in), refusals classified by identity, the nested retirement budgets named, and a router identity probe.           |
| Schema      | OpenSpec change `adopt-frontend-lifetimes`, already `sdd-lean`. One new requirement with three scenarios, one per slice, inserted before "Log out stays a local exit"; task 6 ticked with a dated note.                                        |

## 1. Goal, non-goals, and the cut

**Goal.** The signed-in identity's services are **one DI Bag session runtime**, built outside React and
owned by **one session owner keyed by the user id**, which a new component, `SignedInApp` in
`app.tsx`, holds above the router. The runtime installs the **directory-management module** — now a
sealed, labelled DI Bag module whose `directory` resource is private — over a client cut from the
identity's credential, which is only that adapter's input; and it owns the session's **project
owner**, which `ProjectPage` receives through router context instead of building its own. An identity
for the user already opened replaces nothing, so the **router instance, the address and a mounted
route's state survive a same-session update**. Another user, or leaving, withdraws the session — and
its project in the same instant — synchronously; the session's retirement retires the project first
and fails when the project cannot be given back.

**Non-goals.**

- **Task 7, Log out.** `onSignOut` still calls `setSession(null)`; the session is now retired by
  `SignedInApp`'s unmount, after the signed-out form has rendered. Packet k makes Log out one awaited
  `leave()` of the session owner before the signed-out state renders (section 12).
- **The project catalog and the archival import.** `ProjectPage` still builds `httpProjectApi(token)`
  itself; the catalog has no feature facade (the lifetime map's prerequisite), and the header token
  still reaches the page through router context. Refusing it there is task 13's.
- **Tasks 10, 11, 12, 13**: saved plans, route and Strict Mode ownership tests, module indexes and
  isolated type checks, the architecture checks. No `module-index` block is added.
- **A lifecycle-failure reporter for the session.** Its fatal state is drawn, not logged.
- No dependency, `project.json`, `bun.lock` or pin changes.

**What a reader sees change**, and nothing else: the signed-in region appears a few microtasks after
the identity arrives rather than in the same commit ("Loading…" in between); a session that cannot be
built or given back shows the sanitized fatal state in place of the region; and the directory page,
left and entered again within one session, shows what the directory already held while its arrival
read runs, instead of an empty page.

**The cut, and why three slices.** Measured, not assumed (section 4.2):

1. **The runtime, its owner and the module**, plain TypeScript with node-tier tests and no React:
   `runtime/session-runtime.ts` (`installSessionRuntime`, `createSessionOwner`),
   `modules/directory-management/module.ts`, the directory resource's withdrawal guard, the owner's
   model test and seven examples, the module's five examples. Delivery does not change. This slice
   carries the state machine and its twelve model faults.
2. **The directory from the session**: `SignedInApp` owns the session owner; the router context
   carries the runtime; `DirectoryPage` takes `directory: DirectoryManagement`; the directory page's
   suite draws through a fixture, `DirectoryPageOverClient`; five app examples, one of them the
   router-survival proof.
3. **The project from the session**: `ProjectPage` takes `projectOwner`; its suites draw through
   `ProjectPageOverOwner`; one router example; the READMEs, the lifetime map, and task 6 ticked.

## 2. Read first

| File                                                                                                            | Why                                                                                                          |
| --------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------ |
| `AGENTS.md`, `LLM_README.md`                                                                                    | Rules R1–R5 and the routing index.                                                                           |
| `docs/superpowers/plans/2026-09-19-batch-1/README.md`                                                           | "Execution contract", "Standard blocks every packet uses" — the strict OpenSpec block and the fault form.    |
| `docs/superpowers/plans/2026-09-21-batch-4/050-7-frontend-lifetime-map.md`                                      | "Session owner", "Replacement and cleanup policy", exact lifecycle tests 5–7 and 13: what this delivers.     |
| `docs/superpowers/plans/2026-09-21-batch-6/050-7-j-project-runtime.md`, sections 3 and 6–9 (its third revision) | The project owner this session owns, and the step-0, extraction and fault procedure this packet repeats.     |
| `apps/wbs/fe-01/src/runtime/lifetime-slot.ts`, `project-runtime.ts`                                             | The one serialized owner every lifetime uses; `createProjectOwner` and its `install` seam.                   |
| `apps/wbs/fe-01/src/modules/preferences/module.ts`, `module.test.ts`                                            | The sealed-module form the directory-management module repeats.                                              |
| `apps/wbs/fe-01/src/app.tsx`, `app-router.tsx`, `components/directory/directory-page.tsx`                       | The identity's two sources, the router created once, the directory page's per-mount directory this replaces. |

## 3. Design

### 3.1 The state machine

This section is the record the batch addendum's lesson 16 asks for; the owner's model test executes it
and names it in its JSDoc, and the same rules are JSDoc on `createSessionOwner`, `SessionRuntime` and
`sessionProjects` (R3).

**The owner** is one `LifetimeSlot<SessionRuntime>` per `SignedInApp` mount, plus **the key**: the
identity the newest request asked for (`wanted`), and that request's settlement (`latest`). Its states
are the slot's: `empty`, `constructing`, `live(r)`, `retiring`, `fatal(terminal)`. **A session
runtime** moves through `built → current → withdrawn → retired`, or `built → withdrawn → retired` when
a newer request overtook it, or `withdrawn → stuck` when its disposal fails or outruns the budget.
**Each project runtime** it owns is current only while its own owner publishes it **and** its session
is current.

| From                      | Event                                                                                                      | To                                                                                                    |
| ------------------------- | ---------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------- |
| any                       | `open(u, c)` where `u` is `wanted`'s user                                                                  | nothing: the request joins `latest`; no runtime is built or withdrawn, whatever `c` is                |
| `empty`, `fatal` (not t.) | `open(u, c)`, another user                                                                                 | `constructing`; the runtime for `u` is installed over `clientFor(c)`, then `live(r)` if still newest  |
| `live(r)`                 | `open(v, c)` for another user, or `leave()` — **synchronously**                                            | `retiring`; `r` and every project runtime of `r` answer `isCurrent()` false from here on              |
| `retiring`                | `r`'s disposal: its project owner left, the project closed once, succeeded                                 | `constructing` for an `open`, `empty` for a `leave`                                                   |
| `retiring`                | `r`'s project could not be given back (`SessionProjectRetirementError`), or the disposal outran the budget | `fatal`, terminal; every later request is refused with the same state                                 |
| `constructing`            | the installation acquired and then threw a partial acquisition; its release succeeded                      | `fatal`, not terminal; the refusal was recorded, so the request settles; another user may build again |
| `constructing`            | that release rejected or outran the budget                                                                 | `fatal`, terminal; the release's refusal was recorded too                                             |
| any                       | a newer request overtook this one                                                                          | it builds nothing, or gives back what it built; it settles quietly                                    |
| any                       | a second `leave()`                                                                                         | queued behind the first; settles only after the retirement it joined has run                          |
| withdrawn `r`             | a directory answer lands, a reader reads or changes the directory, or opens a project                      | nothing reaches anybody, no request is sent, no project is built                                      |

**Events** the model generates: `signIn(u1|u2, ''|'t')`, `signOut`, `signInBroken(u1|u2)` — a sign-in
whose installation acquires the whole graph and then throws a `PartialAcquisitionError` whose release
(the real close) is counted — `reenter(u1|u2)` — a sign-in asked from inside the owner's own
notification, the first time it next says anything, as a component re-rendered by the owner's store
would — one scheduled answer, all answers (`drain`), a captured directory `read` and `gesture` (an added tag), and a captured `openProject(p1|p2)`
and `leaveProject` — each on any session runtime ever built, withdrawn or not. Each runtime gets its
own fake directory client whose people are named after its own user, so every request, answer and
close is attributed to the session that made it; each session's close waits on one scheduled step
before the real close runs, which opens the interval between withdrawal and disposal in which late
work can still arrive. Project runtimes are the real `installProjectRuntime`, reached through the
session's own wiring.

**Invariants**, each asserted by `session-runtime.model.test.ts` against its own records:

- **S1 — one current, keyed.** At most one session runtime answers `isCurrent()`, it is the one the
  owner publishes, and a published runtime is for the user last asked for.
- **S2 — withdrawal is instant, projects included.** From the synchronous return of an `open` for
  another user and of `leave`, no session runtime and no project runtime of any session answers
  `isCurrent()`.
- **S3 — nothing after withdrawal.** A withdrawn session's directory snapshot is the very object it
  was at withdrawal (or at construction, for one never published), whatever answers afterwards.
- **S4 — nothing sent for a departed reader.** A read or a change asked of a withdrawn session's
  directory sends no request.
- **S5 — no project outlives its session.** At every point, a project runtime is current only while
  its session is; when everything has settled, every retired session's project owner holds nothing
  and every project runtime it built was closed exactly once.
- **S6 — one retirement per session, and a trigger waits for it.** Every session but the live one was
  closed exactly once; a `leave()` settles only after every session built before it has finished
  closing.
- **S7 — the key.** No more sessions are built than there were requests naming a different user.
- **S8 — the latest wins.** When everything has settled the owner is `live` for the last user asked
  for, `fatal` and not terminal when that user's installation fails, or `empty` after a `leave`; a
  failed installation was released exactly once, and its request settled rather than rejected.

**What the model does not cover, and who does.** No **disposal** fails or outruns its budget in the
model: a rejecting retirement is the slot's own model's and the examples `fails the session’s
retirement when its project will not let go` (a rejecting project close) and `settles a half-built
session that cannot be released, …` (a rejecting release); a disposal that **expires** is the slot's
own model's (`lifetime-slot.model.test.ts`) and, for the session through a never-settling project,
packet k's (section 3.8).

Interleavings counted over the pinned run and asserted non-zero: an answer landing after its session
was withdrawn; a read, a gesture and a project open by a withdrawn session; a session withdrawn while
one of its projects was current; the same user signing in again; a switch while live; a `leave` with
nothing current; a sign-in from inside a notification; an unbuildable installation; a `leave` after
one.

### 3.2 The runtime — `installSessionRuntime`

One DI Bag graph per signed-in user, built synchronously and returned through
`acquireTransactionally`, exactly as the project runtime is:

| Binding                                                           | Built from                                                                                                                 |
| ----------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------- |
| `directoryManagement` (the module's one export)                   | `installModule(directoryManagementModule)`: private `directory` = `createDirectory(directoryApi, isActiveReader)`          |
| `directoryApi`, `isActiveReader` (the module's host requirements) | the client the owner cut from the credential; the runtime's own `isCurrent`                                                |
| `projects` — **the one owned disposable**, `DiBag.withDisposal`   | `sessionProjects(...)` over `createProjectOwner`; disposal: `await projects.leave()`, then throw if it is terminally fatal |

`sessionProjects` wraps `createProjectOwner` twice: its `install` hands each project runtime
`isCurrent: () => isCurrent() && dependencies.isCurrent()`, so withdrawing the session withdraws its
project in the same instant; and its `open` builds nothing once the session is withdrawn. A project
owner that is fatal **but not terminal** — a construction failed and was released — holds nothing, so
it does not fail the session's retirement.

`SessionRuntime` publishes `userId`, `isCurrent`, `directory` and `projects` — the example
`publishes the session’s directory and its projects, and nothing else` enumerates exactly these four
(fault `k1`). No bag, client, credential or directory resource is reachable (rule K2).

**The directory resource's withdrawal guard.** `createDirectory(client, isActiveReader)` now takes the
owner's answer: `show` changes nothing, `read` sends nothing and `runWrite` runs nothing once it says
no (faults `m3`, `m4`, `m5`). Its two direct callers outside the module pass `() => true`, the
directory no lifetime owns: its own suite and the page suite's fixture.

### 3.3 The owner — `createSessionOwner`

`open(identity)` is `slot.replace(() => install({ userId, directoryApi: clientFor(credential),
isCurrent, installProject, budgetMs }))` **unless** `identity.userId === wanted?.userId`, when it
returns `latest` (faults `m1`, `m2`). `leave()` clears `wanted` and is `slot.retire()`, always queued,
never short-circuited (fault `m6`). Each runtime's `isCurrent` answers yes only while the slot is
`live` with that very runtime (fault `m10`).

**Refusals are classified by identity, as packet j's third revision classifies the project's.**
Every installation goes through `installRecorded`, which records a construction's throw — rewrapping
a `PartialAcquisitionError` so that its release's own refusal is recorded too — and wraps the
runtime's close in `recorded`, which records a rejected retirement. `settle` then returns for
`TransitionSupersededError` and for a recorded refusal, and rethrows anything else as the slot's own
fault. It never reads the slot's state after the await, which a request asked from inside a
notification may already have moved on (faults `o1`, `o2`, `o3`, `m12`). `install`, `clientFor`, `installProject` and the budget are injectable for
tests; production passes none of them.

`sessionFor(state, userId)` is the one reader of the owner's state for delivery: the published
runtime when it is that user's, `null` otherwise (fault `g1`). Between the render that hands
`SignedInApp` a new identity and the effect that asks the owner for it, the owner still publishes the
previous user's runtime, and a route's own effects run before its parent's — a page drawn from it
then would act on the previous user's directory and project owner.

### 3.4 Delivery: who receives what

| Consumer                                      | Before (base)                                                                     | After                                                                                                                                                                                 |
| --------------------------------------------- | --------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `AppContent` (`app.tsx`)                      | renders the router, the hint layer and the account menu when a session exists     | renders `<SignedInApp session onSignOut>`; the startup check and the sign-in form are unchanged                                                                                       |
| `SignedInApp` (**new**, `app.tsx`)            | —                                                                                 | `useState(openOwner)`; an effect `open({ userId, credential })` on every identity; an unmount effect `leave()`; the region drawn only from `sessionFor`; `LifetimeFault` when `fatal` |
| `AppRouter`, `SignedInRegion`                 | `token`, `presence`, `account`, `projectApi?`, `directoryApi?`                    | `session: SessionRuntime` added; `directoryApi?` removed; the router is still created once, its context refreshed                                                                     |
| `DirectoryPage`                               | `token`, `api?`; `useDirectoryManagement(token, api)` built a directory per mount | `directory: DirectoryManagement`; `useDirectoryManagement(directory)` subscribes and reads on arrival                                                                                 |
| `ProjectPage`                                 | `useState(createProjectOwner)`                                                    | `projectOwner: ProjectOwner`, the session's, from the route                                                                                                                           |
| `modules/directory-management/composition.ts` | `directoryManagementOver`, `directoryManagementFor`                               | **deleted**: `module.ts` is the composition; the fixture builds its own                                                                                                               |

### 3.5 The suites' fixtures

- **`src/testing/directory-page-over-client.tsx`** — `DirectoryPageOverClient({ api, ...page })`
  builds one directory per mount over `api` with `() => true` for its reader, points it at a
  replacement client on a rerender, and draws `DirectoryPage` from it: what the page's own hook did
  before. Slice 2's **named fixture edit** turns every `<DirectoryPage token="t" api=` in
  `directory-page.test.tsx` (17 sites) into `<DirectoryPageOverClient api=`.
- **`src/testing/project-page-over-owner.tsx`** — `ProjectPageOverOwner(props)` builds one project
  owner per mount and draws `ProjectPage` with it: what the page itself did before. Slice 3's named
  fixture edit turns the 13 `<ProjectPage` sites of `project-page.test.tsx` and the one of
  `optimization-integration.test.tsx` into `<ProjectPageOverOwner`.

Neither withdraws anything; what a session adds is proved by the session runtime's suites, the app's
and the router's (section 9.5).

### 3.6 The decision: the project owner is the session's

The lifetime map puts the project "inside the current session" and requires "project retirement
always begins before session retirement". A project owner built by `ProjectPage` is retired by React's
unmount cleanup, in whatever order React runs it, and a session could let go while its project still
held a socket. **Decided: the session runtime owns the project owner** as its one owned disposable.
Three consequences, each with a fault: withdrawing the session withdraws its project in the same
instant (`m8`); the session's disposal leaves the project and awaits it (`m7`, `m11`) and fails when
it is terminally fatal (`d1`); a withdrawn session opens no project (`m9`). This is also the seam
packet k needs: Log out becomes `await sessionOwner.leave()` and a check that the owner is not
`fatal`, with no request and no second coordinator (section 12).

### 3.7 Existing behaviour, and the tests that hold it

The directory page's, the project page's, the optimization integration's and the router's suites
all run unchanged in substance: the only edits are the two named fixture edits, the router
suite's `regionAt` handing `AppRouter` a session (slice 2), and three imports. No `expect` line of an
existing test changes. The full `wbs-fe-01:test` target was run after slice 2 and on the final commit (section 9.3).

### 3.8 What this packet does and does not claim

- **Task 6 is met sentence by sentence**: keyed by user id (model S1, S7; faults `m1`, `m2`, `m10`;
  the example `keeps one runtime for one user whatever credential arrives, and replaces it for
another`); installs the directory module (`module.ts`, its suite, faults `l1`, `l2`; the runtime's
  surface, `k1`); the router instance and address survive a same-session update (the app example
  `keeps the router, the address and a draft for the same user, whatever credential arrives`, which
  records every router `createRouter` builds and asserts the one built first is still the only one
  after the same-user update — lifetime-map test 7's instance, asserted directly — and a second only
  for another user; fault `m2` injected on the final tree fails it — rehearsed, section 9.3). It is
  ticked in slice 3.
- **Double retirement** is prevented structurally by the slot's serialization (proved in
  `lifetime-slot.model.test.ts`); no line in this packet can close a session twice, so no fault can
  make the model's exactly-once close count fail without adding a second closer by hand. The fault the
  model can observe is the one that matters to packet k — a second trigger that does not wait for the
  retirement it joined (`m6`) — and S6 asserts both halves.
- **Nested equal budgets.** The session's disposer awaits `projects.leave()`, whose retirement runs
  under the project slot's `RETIREMENT_BUDGET_MS`, inside the session's own close under the same
  budget. A project that never settles therefore makes both `DiBagCloseCancelledError`s fire
  together: the session ends terminally fatal, correctly, but through the expired wait, not through
  `SessionProjectRetirementError` — fault `d1` covers only a **rejecting** project close. The timeout
  variant, lifetime-map test 14 through a never-settling socket, is packet k's.
- **Carried, not proved.** The directory route handing the page `session.directory` (a route that
  built its own directory would still pass every suite here: no suite swaps sessions under a mounted
  directory page); `SignedInApp`'s "Loading…" while no runtime is published.
- **Log out** is not coordinated yet: `setSession(null)` unmounts `SignedInApp`, whose cleanup starts
  the session's retirement after the form rendered. That is task 7's, packet k's.
- **The credential still reaches `ProjectPage`** as `token` for the catalog and the project services;
  the catalog facade is the map's prerequisite, and refusing a credential in delivery is task 13's.
- **`createProjectOwner`'s JSDoc** ("the owner of one page's selected project", "safe to build in a
  lazy state initializer") now describes the session's use; `project-runtime.ts` is packet j's and its
  executor writes its comments into it, so it is left for task 11 to reword.
- The directory page left and re-entered within one session now shows what the directory held while
  its arrival read runs; no test asserted the old empty page.

## 4. Verified facts

Every number is a **fresh observation from this packet's own rehearsal** on 2026-09-24, on `c9c99f0a`
— the authoring base `4756254d` (packet j's first rehearsal tree `fcb49202` merged with the planning
head `4eab0b38`) with packet j's **third-revision** runtime files (`project-runtime.ts`, its model test
and its examples, from `62bcab33`) laid on it, which is the only difference between j's first and third
rehearsal trees — and on three rehearsal commits over it, one per slice. The composition was checked
against j's third revision, not its first. None is a stop condition: each slice records its own baseline in step 0 and compares
relatively.

### 4.1 The code as it stands

| Fact                                                                                                                                                      | Where                                                           |
| --------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------- |
| the identity's only sources are `fetchMe` at startup (`token: ''`) and `AuthForm`'s login (`token` from the reply); nothing re-sends a same-user identity | `app.tsx`, `AppContent`; `components/auth/auth-form.tsx`        |
| `useDirectoryManagement(token, api)` builds a directory per page mount in a lazy state initializer and replaces its client in an effect                   | `modules/directory-management/view/use-directory-management.ts` |
| the header credential is sent as `x-wbs-token`, empty for a cookie-restored session                                                                       | `lib/wbs-api.ts`, `auth`                                        |
| `AppRouter` creates the router once in `useState` and refreshes its context every render                                                                  | `app-router.tsx`                                                |
| `ProjectPage` builds its project owner in `useState(createProjectOwner)` and opens and leaves it in one effect                                            | `components/wbs/project-page.tsx`                               |
| `createProjectOwner` accepts `install` and `budgetMs`; `ProjectRuntimeDependencies.isCurrent` is what the runtime publishes and every guard reads         | `runtime/project-runtime.ts`                                    |
| DI Bag 0.4.0 accepts an async disposer, runs it after `close()` returns, and rejects a throwing one with `DI_BAG_CLEANUP_FAILED`                          | `di-bag` `registration.d.ts`; example `o2`                      |
| React **19.2.8**, Vitest **5.0.0**, fast-check **4.9.0**; `-t` is a regular expression and no proof title here holds a metacharacter                      | `node_modules/*/package.json`                                   |

### 4.2 The measured blast radius

`git diff --stat c9c99f0a <slice 3 rehearsal>`: **29 files changed, 2017 insertions(+), 155 deletions(-)**; with `verify.md`, which only the executor
writes, the slices own 30 distinct paths. Slice 1 owns 14 (5 new), slice 2 owns 13 (1 new, 1 deleted), slice 3
owns 12 (1 new).

| Tree            | Sandbox node suite | Session set (3 files, serial) | Adopted set (20 files, serial) | Zoned |
| --------------- | ------------------ | ----------------------------- | ------------------------------ | ----- |
| base `c9c99f0a` | 53·695             | 3·59                          | 20·1218                        | 2·3   |
| after slice 1   | 56·708             | 3·59                          | 20·1218                        | 2·3   |
| after slice 2   | 56·709             | 3·64                          | 20·1218                        | 2·3   |
| after slice 3   | 56·709             | 3·65                          | 20·1219                        | 2·3   |

The **session set** is `src/app.test.tsx`, `src/app-router.test.tsx` and
`src/components/directory/directory-page.test.tsx`; the **adopted set** is packet f2's twenty files,
as packet j uses it (it includes `app-router.test.tsx`, so a router example counts in both).

### 4.3 Planner observations on the base, not stop conditions

- Preferences suite 4·39; strict OpenSpec `{"items":114,"passed":114,"failed":0}` on the base and after
  every slice — the new requirement lives in a document that already counted as one item.
- The adopted set takes about six minutes serially; every slice that runs it says so, and preamble
  rule 19 applies — poll the log, it is still running.
- The owner's model test runs 300 generated sequences in about 0.2 seconds.

## 5. File plan

Paths under `apps/wbs/fe-01/` unless they start with `openspec/` or `docs/`.

| File                                                                                                                        | Slice | Create/modify           | Responsibility                                                                          |
| --------------------------------------------------------------------------------------------------------------------------- | ----- | ----------------------- | --------------------------------------------------------------------------------------- |
| `openspec/changes/adopt-frontend-lifetimes/specs/adopt-frontend-lifetimes/spec.md`                                          | 1–3   | modify                  | the requirement (slice 1), then one scenario per slice, each before its code            |
| `openspec/changes/adopt-frontend-lifetimes/verify.md`                                                                       | all   | modify                  | one fresh entry per slice, appended                                                     |
| `src/runtime/session-runtime.ts`                                                                                            | 1, 2  | **create**              | sections 3.2 and 3.3 (1); `sessionFor` (2)                                              |
| `src/runtime/session-runtime.model.test.ts`, `src/runtime/session-runtime.test.ts`                                          | 1, 2  | **create**              | the model test (3.1) and seven examples (1); one example (2)                            |
| `src/modules/directory-management/module.ts`, `module.test.ts`                                                              | 1     | **create**              | the sealed module and its five examples                                                 |
| `src/modules/directory-management/contract.ts`                                                                              | 1     | modify                  | its requirements, label and module identifier                                           |
| `src/modules/directory/directory.resource.ts`, `contract.ts`                                                                | 1     | modify                  | the withdrawal guard and its JSDoc                                                      |
| `src/modules/directory/directory.resource.test.ts`, `src/modules/directory-management/directory-management.feature.test.ts` | 1     | modify                  | the new parameter, `() => true`, at every direct call (named edit, 12 sites)            |
| `src/modules/directory-management/composition.ts`                                                                           | 1, 2  | modify, then **delete** | the new parameter (1); gone, `module.ts` is the composition (2)                         |
| `vitest.node-suites.ts`                                                                                                     | 1     | modify                  | list the three DOM-free suites                                                          |
| `src/app.tsx`, `src/app.test.tsx`                                                                                           | 2     | modify                  | `SignedInApp`; five examples, the `login` mock and the router probe                     |
| `src/app-router.tsx`                                                                                                        | 2, 3  | modify                  | the session in router context, the directory from it (2); the project owner from it (3) |
| `src/app-router.test.tsx`                                                                                                   | 2, 3  | modify                  | `regionAt` hands a session (2); one example (3)                                         |
| `src/components/directory/directory-page.tsx`, `src/modules/directory-management/view/use-directory-management.ts`          | 2     | modify                  | the page takes the session's directory; the hook subscribes and reads on arrival        |
| `src/components/directory/directory-page.test.tsx`, `src/testing/directory-page-over-client.tsx`                            | 2     | modify, **create**      | the named fixture edit (17 sites) and its fixture                                       |
| `src/components/wbs/project-page.tsx`                                                                                       | 3     | modify                  | `projectOwner` from the session                                                         |
| `src/components/wbs/project-page.test.tsx`, `optimization-integration.test.tsx`, `src/testing/project-page-over-owner.tsx`  | 3     | modify, **create**      | the named fixture edit (14 sites) and its fixture                                       |
| `src/modules/{directory,directory-management}/README.md`                                                                    | 3     | modify                  | who builds and withdraws the directory now                                              |
| `docs/superpowers/plans/2026-09-21-batch-4/050-7-frontend-lifetime-map.md`                                                  | 3     | modify                  | one dated update under "Session owner"                                                  |
| `openspec/changes/adopt-frontend-lifetimes/tasks.md`                                                                        | 3     | modify                  | task 6 ticked, with a dated note                                                        |

Nothing else. Not `lifetime-slot.ts`, `application-runtime.ts`, `project-runtime.ts`, the project
modules, `wbs-table.tsx`, `use-plan-read.ts`, `lib/*`, `project.json`, `bun.lock` or `package.json`.

### Why the slices are cut where they are, and which hunks meet packet j's files

A test file that imports a module that does not exist yet stops compiling, and the commit hook lints
test files, so each slice lands its tests and its implementation together, the tests applied **first**
and a real red observed in between. Slice 1 is the whole lifecycle and its proofs, with no consumer.
Slice 2 cannot be smaller: once `DirectoryPage` takes the session's directory, the router must carry a
session and the app must own one. Slice 3 is the one decision with a delivery consequence (section 3.6)
and its records.

**Packet j's files** (the brief's `project-page.tsx`, `wbs-table.tsx`, `runtime/`, `modules/`):

- `project-page.tsx` — slice 3 only, four hunks: the `ProjectOwner` type import (line 30), the new
  `projectOwner` prop at the top of `ProjectPageProps`, the destructuring at the head of
  `ProjectPage`, and the owner's JSDoc and `useState(createProjectOwner)` line (~546–556), which it
  removes. None is within three lines of packet j's four comment sites (`q1` at
  `if (projectState.status === 'fatal') {`, `q2` at the owner effect's `return () => {`, `x1`/`x2` in the
  stream factory) or packet h's `q1` at `const projectServices = useMemo(...)`; section 9.1's `fill=1`
  run proves the hunks apply with all five filled.
- `project-page.test.tsx`, `optimization-integration.test.tsx` — slice 3's named fixture edit; the
  latter's import hunk sits beside packet j's `WbsTableOverClient` import.
- `runtime/` — only new files. `session-runtime.ts` imports `createProjectOwner`,
  `installProjectRuntime`, `ProjectOwner` and `ProjectRuntimeDependencies` from j's
  `project-runtime.ts`, which it does not change.
- `modules/` — `directory/` and `directory-management/` only, which no earlier 050.7 packet touches.
- `wbs-table.tsx` — not touched.

## 6. Slices

Each slice is one executor attempt and ends at a checkpoint: the executor stops and reports, and the
planner reviews and commits before the next slice is dispatched. Every block below is real `sh`, run
from the repository root unless it says `cd`. Every frontend command runs from `apps/wbs/fe-01`, one at
a time — never two Vitest runs at once, and every multi-file run with `--no-file-parallelism
--maxWorkers=1`, as the project's own `test` target runs.

### Step 0 — at the start of **every** slice

**0a. The starting state.**

Set `$reviewed` to the commit from the slice note and `$plan_checks` to the absolute directory
containing the [checkout gate](../checks/reviewed-checkout.sh).

```sh
bash "$plan_checks/reviewed-checkout.sh" "$reviewed"
```

**0b. Two helpers, the patches, the fault patches and the two lists**, written into `$TMPDIR` so that
every later block — each its own shell — can use them.

```sh
set -euo pipefail
cp docs/superpowers/plans/checks/{run-check,expect-status}.sh "$TMPDIR/"
printf '%s\n' vitest > "$TMPDIR/check-summary"
packet=docs/superpowers/plans/2026-09-21-batch-6/050-7-i-session-runtime.md
test -f "$packet"
mkdir -p "$TMPDIR/patches" "$TMPDIR/mutations"
bash "$(dirname -- "$packet")/read-frontend-plan-patches.sh" "$packet" "$TMPDIR" patches
count=$(find "$TMPDIR/patches" -name '*.diff' | wc -l)
echo "patches=$count"
test "$count" -eq 9
bash "$(dirname -- "$packet")/read-frontend-plan-patches.sh" "$packet" "$TMPDIR" mutations
count=$(find "$TMPDIR/mutations" -name '*.diff' | wc -l)
echo "mutations=$count"
test "$count" -eq 24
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
# The session set: the app, the router and the directory page, relative to apps/wbs/fe-01.
printf '%s\n' src/app.test.tsx src/app-router.test.tsx \
  src/components/directory/directory-page.test.tsx > "$TMPDIR/session.txt"
test "$(wc -l < "$TMPDIR/session.txt")" -eq 3
```

Expected: `patches=9`, `mutations=24`, exit 0. **Applying section 7.N** below always means exactly
this, never a hand edit:

```sh
set -euo pipefail
git apply --check "$TMPDIR/patches/NN.diff"
git apply "$TMPDIR/patches/NN.diff"
```

`--check` and the apply are separate commands on purpose: joined with `&&` under `set -e`, a failed
check would not stop the shell. `git apply` without `--index` writes only the working tree, which the
read-only `.git` allows — including slice 2's deletion of `composition.ts`; the `index` lines in the
diffs are informational. The nine diffs are numbered in section order: 7.1 is `01.diff`, 7.2 `02`,
and so on to 7.9 `09`.

**0c. The baselines every slice records**, before any edit:

```sh
set -euo pipefail
cd apps/wbs/fe-01
bash "$TMPDIR/run-check.sh" base-preferences env TZ=UTC bunx vitest run src/modules/preferences
bash "$TMPDIR/run-check.sh" base-sandbox bunx vitest run --config vitest.node.config.ts \
  --exclude playwright-config.test.ts --exclude src/components/wbs/short-date.test.ts
# shellcheck disable=SC2046 # three fixed paths without spaces
bash "$TMPDIR/run-check.sh" base-session env TZ=UTC bunx vitest run --no-file-parallelism \
  --maxWorkers=1 $(cat "$TMPDIR/session.txt")
bash "$TMPDIR/expect-status.sh" base-preferences 0
bash "$TMPDIR/expect-status.sh" base-sandbox 0
bash "$TMPDIR/expect-status.sh" base-session 0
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

### Slice 1 — the session runtime, its owner and the directory module, with the state machine's model test

Owns (14 paths): `spec.md`, `verify.md`, `apps/wbs/fe-01/vitest.node-suites.ts`, and under
`apps/wbs/fe-01/src/`: `modules/directory/{contract.ts,directory.resource.ts,directory.resource.test.ts}`,
`modules/directory-management/{composition.ts,contract.ts,directory-management.feature.test.ts}`, and
five new files — `modules/directory-management/{module.ts,module.test.ts}`,
`runtime/{session-runtime.ts,session-runtime.model.test.ts,session-runtime.test.ts}`.

- [ ] 1. Step 0. Expected: the session set passes (rehearsed 3·59).
- [ ] 2. **The contract first (R4).** Apply section 7.1 (the new requirement and its first scenario)
      and rerun the strict block. Expected: exit 0, `passed` equal to step 0's number (rehearsed
      114 → 114).
- [ ] 3. Apply section 7.2: the three new suites, and the named edit of the twelve direct
      `createDirectory(api)` calls in the resource's and the feature's suites to
      `createDirectory(api, () => true)`. **Red checkpoint:**

  ```sh
  set -euo pipefail
  bash "$TMPDIR/run-check.sh" s1-red-typecheck env NX_DAEMON=false bunx nx run wbs-fe-01:typecheck
  cd apps/wbs/fe-01
  bash "$TMPDIR/run-check.sh" s1-red-vitest env TZ=UTC bunx vitest run --no-file-parallelism \
    --maxWorkers=1 src/runtime/session-runtime.model.test.ts src/runtime/session-runtime.test.ts \
    src/modules/directory-management/module.test.ts
  bash "$TMPDIR/expect-status.sh" s1-red-typecheck 1
  bash "$TMPDIR/expect-status.sh" s1-red-vitest 1
  ```

  Expected, and rehearsed exactly: typecheck `status=1`, `Found 34 errors in 5 files.` — 15 in
  `module.test.ts` (its missing module and exports, and what follows from them), 11 × TS2554 in
  `directory.resource.test.ts` and 1 in `directory-management.feature.test.ts` (`Expected 1 arguments,
but got 2.`), 6 in `session-runtime.model.test.ts` (1 × TS2307, 5 × TS7006) and 1 in
  `session-runtime.test.ts`; the four that name the cause:

  ```text
  apps/wbs/fe-01/src/modules/directory-management/module.test.ts:7:43 - error TS2307: Cannot find module './module' or its corresponding type declarations.
  apps/wbs/fe-01/src/modules/directory/directory.resource.test.ts:12:42 - error TS2554: Expected 1 arguments, but got 2.
  apps/wbs/fe-01/src/runtime/session-runtime.model.test.ts:18:8 - error TS2307: Cannot find module './session-runtime' or its corresponding type declarations.
  apps/wbs/fe-01/src/runtime/session-runtime.test.ts:11:59 - error TS2307: Cannot find module './session-runtime' or its corresponding type declarations.
  ```

  and Vitest `status=1`, `Test Files 3 failed (3)`, `Tests no tests`, on `Failed to resolve import
"./session-runtime"` (twice) and `Failed to resolve import "./module"`.

- [ ] 4. Apply section 7.3: the resource's guard, the module and its contract, the runtime and its
      owner, `composition.ts`'s one call, and the three lines in `vitest.node-suites.ts`.
- [ ] 5. **Green checkpoint.**

  ```sh
  set -euo pipefail
  bash "$TMPDIR/run-check.sh" s1-green-typecheck env NX_DAEMON=false bunx nx run wbs-fe-01:typecheck
  cd apps/wbs/fe-01
  bash "$TMPDIR/run-check.sh" s1-green-runtime env TZ=UTC bunx vitest run --no-file-parallelism \
    --maxWorkers=1 src/runtime/session-runtime.model.test.ts src/runtime/session-runtime.test.ts \
    src/modules/directory-management src/modules/directory
  bash "$TMPDIR/run-check.sh" s1-green-tiers env TZ=UTC bunx vitest run src/test-tiers.test.ts
  bash "$TMPDIR/run-check.sh" s1-green-sandbox bunx vitest run --config vitest.node.config.ts \
    --exclude playwright-config.test.ts --exclude src/components/wbs/short-date.test.ts
  for check in s1-green-typecheck s1-green-runtime s1-green-tiers s1-green-sandbox; do
    bash "$TMPDIR/expect-status.sh" "$check" 0
  done
  ```

  Expected `status=0` everywhere: runtime 5 files, 37 tests (the model test, seven runtime examples, five module examples, and the two existing directory suites unchanged at 24); tiers 5 tests; sandbox = step 0 **+ 3 files,
  - 13 tests** (rehearsed 53·695 → 56·708).

- [ ] 6. Durable lint, from the repository root:

  ```sh
  set -euo pipefail
  bash "$TMPDIR/run-check.sh" s1-lint env NX_DAEMON=false bunx nx run wbs-fe-01:lint
  bash "$TMPDIR/expect-status.sh" s1-lint 0
  ```

  An autofixable import-order or Prettier finding is fixed with `bunx eslint --fix <file>`, not
  reported as a stop (preamble rule 17).

- [ ] 7. The nineteen proofs of section 8.1 (`m1`–`m12` on the model, `k1`, `o1`, `o2`, `o3`, `d1` on the
      runtime's examples, `l1`, `l2` on the module's), with section 8's procedure: every fault
      observed first, then the `Proof:` comments at the sites the tables name.
- [ ] 8. Rerun `s1-final-runtime` (step 5's runtime command) and step 0c's three commands
      (`s1-final-*`): preferences and session set unchanged from step 0, sandbox as step 5.
- [ ] 9. Append this slice's `verify.md` entry (shape below), then owned-file Prettier over the
      fourteen paths, `--write` then `--check`, from this list, which step 10 reuses; then rerun the
      strict OpenSpec block — **after** the evidence edit.

  ```sh
  set -euo pipefail
  printf '%s\n' \
    apps/wbs/fe-01/src/modules/directory-management/composition.ts \
    apps/wbs/fe-01/src/modules/directory-management/contract.ts \
    apps/wbs/fe-01/src/modules/directory-management/directory-management.feature.test.ts \
    apps/wbs/fe-01/src/modules/directory-management/module.test.ts \
    apps/wbs/fe-01/src/modules/directory-management/module.ts \
    apps/wbs/fe-01/src/modules/directory/contract.ts \
    apps/wbs/fe-01/src/modules/directory/directory.resource.test.ts \
    apps/wbs/fe-01/src/modules/directory/directory.resource.ts \
    apps/wbs/fe-01/src/runtime/session-runtime.model.test.ts \
    apps/wbs/fe-01/src/runtime/session-runtime.test.ts \
    apps/wbs/fe-01/src/runtime/session-runtime.ts \
    apps/wbs/fe-01/vitest.node-suites.ts \
    openspec/changes/adopt-frontend-lifetimes/specs/adopt-frontend-lifetimes/spec.md \
    openspec/changes/adopt-frontend-lifetimes/verify.md \
    > "$TMPDIR/owned.txt"
  test "$(wc -l < "$TMPDIR/owned.txt")" -eq 14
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

  Expected: the `diff` prints nothing and exits 0: nine ` M` paths and five `??`.

Planner commit subject:
`feat(frontend): own the signed-in user's directory and project in one session runtime`.

### Slice 2 — the directory from the signed-in user's session

Owns (13 paths): `spec.md`, `verify.md`, and under `apps/wbs/fe-01/src/`: `app.tsx`, `app.test.tsx`,
`app-router.tsx`, `app-router.test.tsx`, `components/directory/{directory-page.tsx,directory-page.test.tsx}`,
`modules/directory-management/view/use-directory-management.ts`,
`modules/directory-management/composition.ts` (**deleted**),
`runtime/{session-runtime.ts,session-runtime.test.ts}`, and `testing/directory-page-over-client.tsx`
(new).

- [ ] 1. Step 0, then the adopted set and the zoned suite:

  ```sh
  set -euo pipefail
  cd apps/wbs/fe-01
  # shellcheck disable=SC2046 # the list is twenty fixed paths without spaces
  bash "$TMPDIR/run-check.sh" s2-base-adopted env TZ=UTC bunx vitest run \
    --no-file-parallelism --maxWorkers=1 $(cat "$TMPDIR/adopted.txt")
  bash "$TMPDIR/run-check.sh" s2-base-zoned env TZ=Pacific/Auckland bunx vitest run \
    --config vitest.zoned.config.ts --no-file-parallelism --maxWorkers=1
  bash "$TMPDIR/expect-status.sh" s2-base-adopted 0
  bash "$TMPDIR/expect-status.sh" s2-base-zoned 0
  ```

  Expected `status=0` for both. Rehearsed: adopted 20·1218 (about six minutes — poll the log, it
  is still running); zoned 2·3; step 0's session set 3·59.

- [ ] 2. **The contract first.** Apply section 7.4 (the scenario "The same user keeps the session, the
      router and the address") and rerun the strict block: exit 0, `passed` unchanged.
- [ ] 3. Apply section 7.5, the test side: the fixture, **the named fixture edit** of this slice — the
      seventeen `<DirectoryPage token="t" api=` sites of `directory-page.test.tsx` become
      `<DirectoryPageOverClient api=`, with the import — the router suite's `regionAt` handing
      `AppRouter` a session, the app suite's `login` and router-recording mocks and five examples, and the runtime's one new
      example. No other `expect` line changes. **Red checkpoint:**

  ```sh
  set -euo pipefail
  bash "$TMPDIR/run-check.sh" s2-red-typecheck env NX_DAEMON=false bunx nx run wbs-fe-01:typecheck
  cd apps/wbs/fe-01
  bash "$TMPDIR/run-check.sh" s2-red-vitest env TZ=UTC bunx vitest run src/app.test.tsx
  bash "$TMPDIR/expect-status.sh" s2-red-typecheck 1
  bash "$TMPDIR/expect-status.sh" s2-red-vitest 1
  ```

  Expected, and rehearsed exactly: typecheck `status=1`, `Found 22 errors in 6 files.` — 17 × TS2741 in
  `directory-page.test.tsx` (`Property 'token' is missing in type … but required in type
'DirectoryPageOverClientProps'`, one per site: the fixture's props still carry the page's old
  `token`), the fixture's TS2322 reported once per build project that includes `src/testing`, one
  TS2322 in `app-router.test.tsx` (`session` is not a `SignedInRegion` prop yet), one TS2339 in `app.test.tsx`
  (`Property 'SignedInApp' does not exist`) and one TS2724 in `session-runtime.test.ts` (`'"./session-runtime"' has no exported member named
'sessionFor'`); and Vitest `status=1`, `Tests 3 failed | 9 passed (12)` — `keeps the router, the
address and a draft …`, `shows the sanitized report …` and `gives the session back …`, each on
  `Element type is invalid: … got: undefined` (there is no `SignedInApp` yet). The two credential
  examples pass on this base: the old page already built its client from the token, and their
  production-path proof is `g4`.

- [ ] 4. Apply section 7.6: `sessionFor`, `SignedInApp`, the router's context, the directory page and
      its hook, and the deletion of `composition.ts`. Then confirm the file is gone:

  ```sh
  set -euo pipefail
  if test -e apps/wbs/fe-01/src/modules/directory-management/composition.ts
  then echo "composition.ts is still there" >&2; exit 1; fi
  ```

- [ ] 5. **Green checkpoint:**

  ```sh
  set -euo pipefail
  bash "$TMPDIR/run-check.sh" s2-green-typecheck env NX_DAEMON=false bunx nx run wbs-fe-01:typecheck
  cd apps/wbs/fe-01
  # shellcheck disable=SC2046
  bash "$TMPDIR/run-check.sh" s2-green-session env TZ=UTC bunx vitest run --no-file-parallelism \
    --maxWorkers=1 $(cat "$TMPDIR/session.txt")
  # shellcheck disable=SC2046
  bash "$TMPDIR/run-check.sh" s2-green-adopted env TZ=UTC bunx vitest run \
    --no-file-parallelism --maxWorkers=1 $(cat "$TMPDIR/adopted.txt")
  bash "$TMPDIR/run-check.sh" s2-green-zoned env TZ=Pacific/Auckland bunx vitest run \
    --config vitest.zoned.config.ts --no-file-parallelism --maxWorkers=1
  bash "$TMPDIR/run-check.sh" s2-green-sandbox bunx vitest run --config vitest.node.config.ts \
    --exclude playwright-config.test.ts --exclude src/components/wbs/short-date.test.ts
  for check in s2-green-typecheck s2-green-session s2-green-adopted s2-green-zoned \
    s2-green-sandbox; do
    bash "$TMPDIR/expect-status.sh" "$check" 0
  done
  ```

  Expected `status=0` everywhere: session set = step 0 **+ 5 tests** (rehearsed 3·59 →
  3·64); adopted unchanged from step 1; zoned unchanged; sandbox = step 0 **+ 1 test**
  (56·708 → 56·709).

  And delivery no longer builds a directory:

  ```sh
  set -euo pipefail
  if git grep -nE "createDirectory\(|createDirectoryManagement\(|httpDirectoryApi\(" \
    -- apps/wbs/fe-01/src/components apps/wbs/fe-01/src/app.tsx apps/wbs/fe-01/src/app-router.tsx \
    apps/wbs/fe-01/src/modules/directory-management/view > "$TMPDIR/evidence/s2-builders.txt"
  then echo "delivery still builds a directory" >&2; cat "$TMPDIR/evidence/s2-builders.txt" >&2; exit 1
  else rc=$?; test "$rc" -eq 1; fi
  ```

  Expected: nothing printed, exit 0 (on this slice's base the same `git grep` lists two lines in
  `use-directory-management.ts`).

- [ ] 6. Durable lint (`s2-lint`), expected `status=0`.
- [ ] 7. The four proofs of section 8.2 (`g1` in `session-runtime.ts`, `g2`–`g4` in `app.tsx`).
- [ ] 8. Rerun the session set (`s2-final-session`) and step 0c's preferences and sandbox commands
      (`s2-final-*`): unchanged from step 5.
- [ ] 9. `verify.md` entry, then owned-file Prettier over the twelve paths that exist (the deleted
      `composition.ts` is in the owned list, not in the Prettier list), then the strict block:

  ```sh
  set -euo pipefail
  printf '%s\n' \
    apps/wbs/fe-01/src/app-router.test.tsx \
    apps/wbs/fe-01/src/app-router.tsx \
    apps/wbs/fe-01/src/app.test.tsx \
    apps/wbs/fe-01/src/app.tsx \
    apps/wbs/fe-01/src/components/directory/directory-page.test.tsx \
    apps/wbs/fe-01/src/components/directory/directory-page.tsx \
    apps/wbs/fe-01/src/modules/directory-management/view/use-directory-management.ts \
    apps/wbs/fe-01/src/runtime/session-runtime.test.ts \
    apps/wbs/fe-01/src/runtime/session-runtime.ts \
    apps/wbs/fe-01/src/testing/directory-page-over-client.tsx \
    openspec/changes/adopt-frontend-lifetimes/specs/adopt-frontend-lifetimes/spec.md \
    openspec/changes/adopt-frontend-lifetimes/verify.md \
    > "$TMPDIR/formatted.txt"
  test "$(wc -l < "$TMPDIR/formatted.txt")" -eq 12
  # shellcheck disable=SC2046 # fixed repository paths without spaces
  GSETTINGS_BACKEND=memory bunx prettier --write $(cat "$TMPDIR/formatted.txt")
  # shellcheck disable=SC2046
  GSETTINGS_BACKEND=memory bunx prettier --check $(cat "$TMPDIR/formatted.txt")
  { cat "$TMPDIR/formatted.txt"
    echo apps/wbs/fe-01/src/modules/directory-management/composition.ts; } > "$TMPDIR/owned.txt"
  test "$(wc -l < "$TMPDIR/owned.txt")" -eq 13
  ```

  Expected: exit 0, and `All matched files use Prettier code style!` from the check.

- [ ] 10. Hand over, with slice 1 step 10's block unchanged. Expected: the `diff` prints nothing and
      exits 0 — eleven ` M` paths, one ` D`
      (`apps/wbs/fe-01/src/modules/directory-management/composition.ts`) and one `??`
      (`apps/wbs/fe-01/src/testing/directory-page-over-client.tsx`).

Planner commit subject:
`refactor(frontend): draw the directory from the signed-in user's session, kept across a same-user update`.

### Slice 3 — the project from the signed-in user's session, and the records

Owns (12 paths): `spec.md`, `verify.md`, `tasks.md` (all under
`openspec/changes/adopt-frontend-lifetimes/`),
`docs/superpowers/plans/2026-09-21-batch-4/050-7-frontend-lifetime-map.md`, and under
`apps/wbs/fe-01/src/`: `app-router.tsx`, `app-router.test.tsx`,
`components/wbs/{project-page.tsx,project-page.test.tsx,optimization-integration.test.tsx}`,
`modules/{directory,directory-management}/README.md`, and `testing/project-page-over-owner.tsx` (new).

- [ ] 1. Step 0, then the adopted set and the zoned suite, with slice 2 step 1's block (the check
      names `s3-base-adopted`, `s3-base-zoned`). Expected `status=0`. Rehearsed: adopted
      20·1218; zoned 2·3; step 0's session set 3·64.
- [ ] 2. **The contract first.** Apply section 7.7 (the scenario "The project page opens its project
      through the session") and rerun the strict block: exit 0, `passed` unchanged.
- [ ] 3. Apply section 7.8, the test side: the fixture, **the named fixture edit** of this slice — the
      thirteen `<ProjectPage` sites of `project-page.test.tsx` and the one of
      `optimization-integration.test.tsx` become `<ProjectPageOverOwner`, with the imports — and one
      router example. **Red checkpoint:**

  ```sh
  set -euo pipefail
  bash "$TMPDIR/run-check.sh" s3-red-typecheck env NX_DAEMON=false bunx nx run wbs-fe-01:typecheck
  cd apps/wbs/fe-01
  bash "$TMPDIR/run-check.sh" s3-red-vitest env TZ=UTC bunx vitest run src/app-router.test.tsx
  bash "$TMPDIR/expect-status.sh" s3-red-typecheck 1
  bash "$TMPDIR/expect-status.sh" s3-red-vitest 1
  ```

  Expected, and rehearsed exactly: typecheck `status=1`, `Found 2 errors in 2 files.` — the fixture's one
  TS2322, reported once per build project that includes `src/testing` (`projectOwner` is not a
  `ProjectPageProps` prop yet):

  ```text
  apps/wbs/fe-01/src/testing/project-page-over-owner.tsx:22:23 - error TS2322: Type '{ token: string; api?: ProjectApi | undefined; …
  ```

  and Vitest `status=1`, `Tests 1 failed | 5 passed (6)`, on `AssertionError: expected 'empty' to be
'p1'` — the page opened its project through an owner of its own, and the session's stayed empty.

- [ ] 4. Apply section 7.9 (the page, the router, the two READMEs, the lifetime map, `tasks.md`),
      then date the two notes by observation, never by copying a date from this packet:

  ```sh
  set -euo pipefail
  observed=$(date -u +%F)
  for note in openspec/changes/adopt-frontend-lifetimes/tasks.md \
    docs/superpowers/plans/2026-09-21-batch-4/050-7-frontend-lifetime-map.md; do
    test -f "$note"
    test "$(grep -c '<observed-date-i>' "$note")" -eq 1
    sed -i "s/<observed-date-i>/$observed/" "$note"
    grep -n "observed $observed" "$note"
    if grep -n '<observed-date-i>' "$note"; then echo "placeholder left in $note" >&2; exit 1; else rc=$?; test "$rc" -eq 1; fi
  done
  ```

  Expected: at least one line printed per file (packets h and j's notes may carry the same date),
  exit 0; task 6's box is `[x]`.

- [ ] 5. **Green checkpoint:**

  ```sh
  set -euo pipefail
  bash "$TMPDIR/run-check.sh" s3-green-typecheck env NX_DAEMON=false bunx nx run wbs-fe-01:typecheck
  bash "$TMPDIR/run-check.sh" s3-format env NX_DAEMON=false bunx nx format:check --all
  cd apps/wbs/fe-01
  # shellcheck disable=SC2046
  bash "$TMPDIR/run-check.sh" s3-green-session env TZ=UTC bunx vitest run --no-file-parallelism \
    --maxWorkers=1 $(cat "$TMPDIR/session.txt")
  # shellcheck disable=SC2046
  bash "$TMPDIR/run-check.sh" s3-green-adopted env TZ=UTC bunx vitest run \
    --no-file-parallelism --maxWorkers=1 $(cat "$TMPDIR/adopted.txt")
  bash "$TMPDIR/run-check.sh" s3-green-zoned env TZ=Pacific/Auckland bunx vitest run \
    --config vitest.zoned.config.ts --no-file-parallelism --maxWorkers=1
  bash "$TMPDIR/run-check.sh" s3-green-sandbox bunx vitest run --config vitest.node.config.ts \
    --exclude playwright-config.test.ts --exclude src/components/wbs/short-date.test.ts
  for check in s3-green-typecheck s3-format s3-green-session s3-green-adopted s3-green-zoned \
    s3-green-sandbox; do
    bash "$TMPDIR/expect-status.sh" "$check" 0
  done
  ```

  Expected `status=0` everywhere: session set = step 0 **+ 1** (3·64 → 3·65: the router
  example); adopted = step 1 **+ 1** (20·1218 → 20·1219, the same example); zoned unchanged;
  sandbox unchanged (56·709).

- [ ] 6. Durable lint (`s3-lint`), expected `status=0`.
- [ ] 7. The one proof of section 8.3 (`r1`, in `app-router.tsx`); the fault first, then the comment.
- [ ] 8. Rerun the session set (`s3-final-session`) and step 0c's preferences and sandbox commands
      (`s3-final-*`): unchanged from step 5.
- [ ] 9. `verify.md` entry. Then owned-file Prettier over the twelve paths from this list (step 10
      reuses it), `nx format:check --all` again (`s3-format-after`), and the strict OpenSpec block —
      all after the evidence edit. Never a repository-wide format **write**.

  ```sh
  set -euo pipefail
  printf '%s\n' \
    apps/wbs/fe-01/src/app-router.test.tsx \
    apps/wbs/fe-01/src/app-router.tsx \
    apps/wbs/fe-01/src/components/wbs/optimization-integration.test.tsx \
    apps/wbs/fe-01/src/components/wbs/project-page.test.tsx \
    apps/wbs/fe-01/src/components/wbs/project-page.tsx \
    apps/wbs/fe-01/src/modules/directory-management/README.md \
    apps/wbs/fe-01/src/modules/directory/README.md \
    apps/wbs/fe-01/src/testing/project-page-over-owner.tsx \
    docs/superpowers/plans/2026-09-21-batch-4/050-7-frontend-lifetime-map.md \
    openspec/changes/adopt-frontend-lifetimes/specs/adopt-frontend-lifetimes/spec.md \
    openspec/changes/adopt-frontend-lifetimes/tasks.md \
    openspec/changes/adopt-frontend-lifetimes/verify.md \
    > "$TMPDIR/owned.txt"
  test "$(wc -l < "$TMPDIR/owned.txt")" -eq 12
  # shellcheck disable=SC2046 # fixed repository paths without spaces
  GSETTINGS_BACKEND=memory bunx prettier --write $(cat "$TMPDIR/owned.txt")
  # shellcheck disable=SC2046
  GSETTINGS_BACKEND=memory bunx prettier --check $(cat "$TMPDIR/owned.txt")
  ```

  Expected: exit 0, and `All matched files use Prettier code style!` from the check.

- [ ] 10. Hand over, with slice 1 step 10's block unchanged. Expected: the `diff` prints nothing and
      exits 0 — eleven ` M` paths and one `??` (`apps/wbs/fe-01/src/testing/project-page-over-owner.tsx`).

Planner commit subject:
`refactor(frontend): open the selected project through the signed-in session, and close task 6`.

### Verification record entries

Each slice appends one entry to `openspec/changes/adopt-frontend-lifetimes/verify.md`, headed
`## Packet 050.7i, slice N — <what the slice did>`, containing only its own observations: the attempt
id and starting hash; step 0's baselines as numbers; every command's status; the red checkpoint's own
diagnostics; the green counts; every proof of that slice with its observed message (for the model
faults, run number and shrunk command sequence); and what stayed **pending planner verification** —
`wbs-fe-01:test`, `wbs-fe-01:test:unit`, `wbs-fe-01:build`, `wbs-fe-01:e2e`, `tool-devsync:test` and
the host gate. Evidence references are basenames relative to that attempt's evidence directory, never
absolute paths. Do not read, quote or restate an earlier entry.

### Dispatch

One attempt per slice, from the reviewed packet, with no network, driven by a Claude subagent. The
base of slice 1 is the planning lineage that contains packet h's and packet j's **real** lanes and
this packet — planning after both lanes merged, with this packet's branch merged in. That base differs
from the rehearsal base this packet was cut against (`c9c99f0a`, which already carries packet j's
third-revision runtime) by packet h's and packet j's executor
`Proof:` comments, their `verify.md` entries, their dated notes, and whatever packet j's review
changes: before the first dispatch the planner reruns section 9.1's script with `base=` set to that
real base (section 9.1 also records the run against a copy with every one of their comment sites in
the files this packet patches filled). This block holds the only absolute paths in this document.

```sh
# Slice 1, from the reviewed base; J3 is packet j's slice-3 planner commit.
/home/df/wd/puni/puni-plan/exec/run-executor.sh \
  050-7-i-session-runtime 1 <reviewed-base-sha> \
  --driver claude \
  --batch batch-6 \
  --require-ancestor <J3> \
  --slice-note 'reviewed base <reviewed-base-sha>' \
  --preserve evidence

# Slices 2 and 3, each into the same clone once the previous slice is reviewed
# and committed; N is the slice, P the previous slice's planner commit.
/home/df/wd/puni/puni-plan/exec/run-executor.sh \
  050-7-i-session-runtime N P \
  --driver claude \
  --batch batch-6 \
  --require-ancestor <J3> \
  --resume --require-ancestor P \
  --slice-note 'reviewed base P' \
  --preserve evidence
```

No `--seed`: no slice reads another attempt's evidence. No `--network`: nothing reaches a host.
`--slice-note` is load-bearing: it is the only channel by which the reviewed SHA reaches the executor
without passing through the clone, and step 0a reads it. `--driver claude` writes the prompt and
stops; the Claude subagent runs the slice and the planner collects the attempt.

## 7. The code

[Patch fixtures](050-7-i-session-runtime-patches.tar.gz) supply sections 7 and 8. Step 0b replaces
each named patch on a retry.

Nine patches, in slice order. Step 0b extracts them as `01.diff` … `09.diff`, and section 9.1
records the run that applies all of them, in this order, to a tree extracted from the rehearsal base
and proves the result byte-identical to the rehearsal's final commit. No diff adds a `Proof:` comment,
and none removes one.

### 7.1 `spec.md` — slice 1, the new requirement

Inserted before "Log out stays a local exit", whose context no other packet in flight edits: the session precedes its exit.

`patches/01.diff`

### 7.2 `session-runtime.model.test.ts`, `session-runtime.test.ts`, `module.test.ts` (**new**) and the named edit of two suites — slice 1

The model test executes section 3.1: S1–S4 after every command, S2 after every withdrawal, S5 at every point and at teardown, S6–S8 at teardown and when a `signOut` settles. Its counters of commands run and of the interleavings reached are asserted non-zero after the pinned run (`seed: 20260924`, `numRuns: 300`, fast-check 4.9.0). The two existing suites change only by the new parameter, `() => true`, at their twelve direct `createDirectory(api)` calls.

`patches/02.diff`

### 7.3 the resource's guard, `module.ts` (**new**), the contract, `session-runtime.ts` (**new**), `composition.ts` and `vitest.node-suites.ts` — slice 1

`patches/03.diff`

### 7.4 `spec.md` — slice 2, the scenario for the router

`patches/04.diff`

### 7.5 the test side of slice 2: `directory-page-over-client.tsx` (**new**), the named fixture edit, `regionAt`, five app examples and one runtime example

The seventeen `<DirectoryPage token="t" api=` sites become `<DirectoryPageOverClient api=` and nothing else in `directory-page.test.tsx` changes but its import; `regionAt` hands `AppRouter` a session over a fake directory; the app suite mocks `login` beside `me`, and wraps `@tanstack/react-router`'s `createRouter` to record every router built, which the router-survival example compares by identity.

`patches/05.diff`

### 7.6 `sessionFor`, `SignedInApp`, the router, the directory page and its hook, and `composition.ts` deleted — slice 2

`patches/06.diff`

### 7.7 `spec.md` — slice 3, the scenario for the project page

`patches/07.diff`

### 7.8 the test side of slice 3: `project-page-over-owner.tsx` (**new**), the named fixture edit and one router example

The thirteen `<ProjectPage` sites of `project-page.test.tsx` and the one of `optimization-integration.test.tsx` become `<ProjectPageOverOwner`, with their imports; Prettier re-wrapped none of them.

`patches/08.diff`

### 7.9 `project-page.tsx`, `app-router.tsx`, the two READMEs, the lifetime map and `tasks.md` — slice 3

The two `<observed-date-i>` placeholders are replaced by slice 3 step 4, by observation.

`patches/09.diff`

## 8. Proofs

Every fault below was injected for real in the planner's rehearsal on 2026-09-24, on the rehearsal
commit of the slice that owns it: its named test watched failing, the file restored and compared, the
test rerun green, before the next fault. The executor repeats each one and writes the adjacent
`Proof:` comment **only after observing its own failure**, dated with its own observed date
(`date -u +%F`) — never 2026-09-24, never before the observation. Each slice runs **all** of its
faults first and writes its comments afterwards, so every fault patch below still applies.

**Where the comments may go.** Slice 1's comments go into `session-runtime.ts`,
`directory.resource.ts` and `module.ts`. Slice 2 patches `session-runtime.ts` again, but only to insert
`sessionFor` above the installer's dependencies, away from every slice-1 site; section 9.1 checks
slice 2's diffs and its `g1` against a copy with every slice-1 site filled. Slice 2's comments go into
`session-runtime.ts` (`g1`) and `app.tsx`; slice 3's one into `app-router.tsx`, which no later slice
touches.

Select the slice and run its test filters before injecting faults. The check writes the verified records to `$TMPDIR/proofs.txt`.

```sh
packet=docs/superpowers/plans/2026-09-21-batch-6/050-7-i-session-runtime.md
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

Expected: one line per fault with the `Tests …` line its table gives, and exit 0. The loop stops at the
first fault whose named test passes, **after** that file has been restored and compared — then
preamble rule 20 applies: re-read the table, redo that fault once by hand, and stop if it still
passes. Every command inside reads `/dev/null`, so nothing it runs can consume the records the loop is
reading. Extra failing tests are recorded, not a stop.

**The comment** names the injected fault and the observed failure, as a `//` line comment directly
above the line the table names, for example:

```ts
// Proof: on <observed date>, joining any request while a user was wanted failed `keys one runtime
// by user, …` after 3 runs: s1 was still current after u1's unbuildable sign-in.
```

Faults that share a site share one comment block, one sentence each (`m1` and `m2`; `m7` and `d1`;
`m11` and `k1`; `l1` and `l2`). `m12` and `o2` stand above two different
`refusedByRuntime.add(refusal);` lines — `installRecorded`'s and `recorded`'s — which the tables tell
apart. In JSX (`r1`) the comment is a `//` line inside the opening tag, above
the attribute. None of these sites carries an existing `Proof:` comment.

**For the model faults**, the run number, the shrunk command sequence and the innermost cause the table
quotes are the evidence; they are seed-pinned and were identical in two rehearsal runs. A different run
number or sequence means the generator, seed or command set differs from what was reviewed: record it,
and stop only if the named test **passes**.

### 8.1 Slice 1 — the owner, the runtime, the resource's guard and the module

The records for `$TMPDIR/proofs.txt`:

```text
m1
apps/wbs/fe-01/src/runtime/session-runtime.ts
src/runtime/session-runtime.model.test.ts
keys one runtime by user, and nothing of a withdrawn one — nor its project — reaches anybody
m2
apps/wbs/fe-01/src/runtime/session-runtime.ts
src/runtime/session-runtime.model.test.ts
keys one runtime by user, and nothing of a withdrawn one — nor its project — reaches anybody
m3
apps/wbs/fe-01/src/modules/directory/directory.resource.ts
src/runtime/session-runtime.model.test.ts
keys one runtime by user, and nothing of a withdrawn one — nor its project — reaches anybody
m4
apps/wbs/fe-01/src/modules/directory/directory.resource.ts
src/runtime/session-runtime.model.test.ts
keys one runtime by user, and nothing of a withdrawn one — nor its project — reaches anybody
m5
apps/wbs/fe-01/src/modules/directory/directory.resource.ts
src/runtime/session-runtime.model.test.ts
keys one runtime by user, and nothing of a withdrawn one — nor its project — reaches anybody
m6
apps/wbs/fe-01/src/runtime/session-runtime.ts
src/runtime/session-runtime.model.test.ts
keys one runtime by user, and nothing of a withdrawn one — nor its project — reaches anybody
m7
apps/wbs/fe-01/src/runtime/session-runtime.ts
src/runtime/session-runtime.model.test.ts
keys one runtime by user, and nothing of a withdrawn one — nor its project — reaches anybody
m8
apps/wbs/fe-01/src/runtime/session-runtime.ts
src/runtime/session-runtime.model.test.ts
keys one runtime by user, and nothing of a withdrawn one — nor its project — reaches anybody
m9
apps/wbs/fe-01/src/runtime/session-runtime.ts
src/runtime/session-runtime.model.test.ts
keys one runtime by user, and nothing of a withdrawn one — nor its project — reaches anybody
m10
apps/wbs/fe-01/src/runtime/session-runtime.ts
src/runtime/session-runtime.model.test.ts
keys one runtime by user, and nothing of a withdrawn one — nor its project — reaches anybody
m11
apps/wbs/fe-01/src/runtime/session-runtime.ts
src/runtime/session-runtime.model.test.ts
keys one runtime by user, and nothing of a withdrawn one — nor its project — reaches anybody
m12
apps/wbs/fe-01/src/runtime/session-runtime.ts
src/runtime/session-runtime.model.test.ts
keys one runtime by user, and nothing of a withdrawn one — nor its project — reaches anybody
k1
apps/wbs/fe-01/src/runtime/session-runtime.ts
src/runtime/session-runtime.test.ts
publishes the session’s directory and its projects, and nothing else
o1
apps/wbs/fe-01/src/runtime/session-runtime.ts
src/runtime/session-runtime.test.ts
settles a request a newer one overtook, and builds nothing for it
o2
apps/wbs/fe-01/src/runtime/session-runtime.ts
src/runtime/session-runtime.test.ts
fails the session’s retirement when its project will not let go
o3
apps/wbs/fe-01/src/runtime/session-runtime.ts
src/runtime/session-runtime.test.ts
settles a half-built session that cannot be released, and leaves the owner terminally fatal
d1
apps/wbs/fe-01/src/runtime/session-runtime.ts
src/runtime/session-runtime.test.ts
fails the session’s retirement when its project will not let go
l1
apps/wbs/fe-01/src/modules/directory-management/module.ts
src/modules/directory-management/module.test.ts
names itself when a host omits the client
l2
apps/wbs/fe-01/src/modules/directory-management/module.ts
src/modules/directory-management/module.test.ts
keeps its directory resource out of a host graph
```

Every model fault fails the model test, `Tests 1 failed (1)`, exit 1. Run, the shrunk command
sequence (after the scheduler's own record, which fast-check prints first) and the innermost cause, as
rehearsed twice:

| Id    | Fault                                                                                           | Run | Shrunk sequence, times                                               | Innermost cause                                                                                                         | Comment above                                                 |
| ----- | ----------------------------------------------------------------------------------------------- | --- | -------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------- |
| `m1`  | a directory read surviving a user switch: any signed-in user joins the request already made     | 3   | `signIn(u2, ''),signInBroken(u1)`, 2                                 | `signInBroken(u1): a session is still current after withdrawal: expected [ 's1' ] to deeply equal []`                   | `if (identity.userId === wanted?.userId) return latest;`      |
| `m2`  | the owner keyed on the credential as well as the user                                           | 10  | `signIn(u1, ''),signInBroken(u1),read(0)`, 6                         | `teardown: the last user asked for is not the one live: expected 'fatal' to be 'u1'`                                    | the same line (with `m1`)                                     |
| `m3`  | a late answer after retirement: `show` changes a withdrawn directory                            | 2   | `signIn(u2, ''),read(0),signIn(u1, ''),reenter(u1)`, 6               | `teardown: s1's directory changed after it was withdrawn: expected false to be true`                                    | the first `if (!isActiveReader()) return;`, in `show`         |
| `m4`  | a withdrawn session's read sends: the guard in `read` removed                                   | 1   | `signIn(u1, ''),signOut,read(0)`, 4                                  | `read: withdrawn s1 sent a request: expected 5 to be +0`                                                                | the second `if (!isActiveReader()) return;`, in `read`        |
| `m5`  | a withdrawn session's change sends: the guard in `runWrite` removed                             | 1   | `signIn(u1, ''),signIn(u2, ''),gesture(0)`, 5                        | `gesture: withdrawn s1 sent a request: expected 1 to be +0`                                                             | `if (!isActiveReader()) return Promise.resolve();`            |
| `m6`  | double retirement: a `leave` that arrives mid-transition is dropped instead of queued behind it | 1   | `signIn(u1, ''),signIn(u2, ''),signOut,drain`, 5                     | `drain: the published session is not the user last asked for: expected 'u2' to be null`                                 | `wanted = null;` in `leave`                                   |
| `m7`  | a project outliving its session: the disposal never leaves the project                          | 14  | `signIn(u1, ''),openProject(0, p1),signInBroken(u2),gesture(0)`, 7   | `teardown: s1 was retired while its project owner still held one: expected 'live' not to be 'live'`                     | `await projects.leave();`                                     |
| `m8`  | a project current under a withdrawn session: the session half of its reader test dropped        | 14  | `signIn(u1, ''),openProject(0, p1),signInBroken(u2)`, 5              | `signInBroken(u2): a project is still current after its session was withdrawn: expected [ 's1.p1' ] to deeply equal []` | `isCurrent: () => isCurrent() && dependencies.isCurrent(),`   |
| `m9`  | a withdrawn session opens a project                                                             | 3   | `signIn(u2, ''),signInBroken(u1),drain,openProject(0, p1),drain`, 11 | `teardown: s1 was retired while its project owner still held one: expected 'live' not to be 'live'`                     | `if (!isCurrent()) return;` in `sessionProjects`              |
| `m10` | a stale session survives a switch: `isCurrent` compares the slot's status only                  | 2   | `signIn(u2, ''),signIn(u1, ''),reenter(u1)`, 6                       | `teardown: more than one session says it is current: expected [ 's1', 's2' ] to have a length of 1 but got 2`           | `return state.status === 'live' && state.services === built;` |
| `m11` | the transaction's close gives nothing back, so the project outlives its session                 | 14  | `signIn(u1, ''),openProject(0, p1),signInBroken(u2),gesture(0)`, 7   | `teardown: s1 was retired while its project owner still held one: expected 'live' not to be 'live'`                     | `return acquireTransactionally(bag, () => ({`                 |
| `m12` | a failed construction's refusal not recorded: the owner rethrows its own runtime's failure      | 2   | `signInBroken(u1),reenter(u1)`, 4                                    | `teardown refused: Error: a session transition was refused by the slot itself`                                          | `refusedByRuntime.add(refusal);` in `installRecorded`         |

The examples, each exit 1:

| Id   | Fault                                                                           | Suite › test                                                                                                              | Observed                                                                                                                                                                                                                                                      | Comment above                                                                   |
| ---- | ------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------- |
| `k1` | the client published beside the session's services                              | `session-runtime.test.ts` › `publishes the session’s directory and its projects, and nothing else`                        | `1 failed \| 6 skipped (7)`; `expected [ 'directory', 'directoryApi', …(3) ] to deeply equal [ 'directory', 'isCurrent', …(2) ]`                                                                                                                              | `return acquireTransactionally(bag, () => ({` (with `m11`)                      |
| `o1` | a superseded open rejects instead of settling                                   | `session-runtime.test.ts` › `settles a request a newer one overtook, and builds nothing for it`                           | `1 failed \| 6 skipped (7)`; `promise rejected "Error: a session transition was refused b…" instead of resolving`, caused by `a session transition was refused by the slot itself` and `TransitionSupersededError: lifetime transition 1 was superseded by 2` | `if (refusal instanceof TransitionSupersededError) return;`                     |
| `o2` | a refused retirement not recorded: the owner rethrows its own runtime's failure | `session-runtime.test.ts` › `fails the session’s retirement when its project will not let go`                             | `1 failed \| 6 skipped (7)`; `promise rejected "Error: a session transition was refused b…" instead of resolving`, caused by `a session transition was refused by the slot itself` and `DI_BAG_CLEANUP_FAILED`                                                | `refusedByRuntime.add(refusal);` in `recorded`'s catch                          |
| `o3` | a partial acquisition's release refusal not recorded: the rewrap dropped        | `session-runtime.test.ts` › `settles a half-built session that cannot be released, and leaves the owner terminally fatal` | `1 failed \| 6 skipped (7)`; `promise rejected "Error: a session transition was refused b…" instead of resolving`, caused by `a session transition was refused by the slot itself` and `and what it took could not be given back`                             | `? new PartialAcquisitionError(failure.cause, recorded(failure.release))`       |
| `d1` | a project that will not let go does not fail its session                        | `session-runtime.test.ts` › `fails the session’s retirement when its project will not let go`                             | `1 failed \| 6 skipped (7)`; `expected false to be true` — the session was left `empty`, not terminally `fatal`                                                                                                                                               | `await projects.leave();` (with `m7`)                                           |
| `l1` | the module built without its label                                              | `module.test.ts` › `names itself when a host omits the client`                                                            | `1 failed \| 4 skipped (5)`; `expected [Function] to throw error including 'Cannot resolve "frontend.directory-ma…' but got 'DI_BAG_MISSING_DEPENDENCY: Cannot res…'` — no label in the message                                                               | `.buildModule(['directoryManagement'], { label: DIRECTORY_MANAGEMENT_LABEL });` |
| `l2` | the resource exported beside the feature                                        | `module.test.ts` › `keeps its directory resource out of a host graph`                                                     | `1 failed \| 4 skipped (5)`; `expected [Function] to throw an error` — the resource resolved from the host                                                                                                                                                    | the same line (with `l1`)                                                       |

#### Proof m1 — a directory read surviving a user switch: any signed-in user joins the request already made

`mutations/m1.diff`

#### Proof m2 — the owner keyed on the credential as well as the user

`mutations/m2.diff`

#### Proof m3 — a late answer after retirement: `show` changes a withdrawn directory

`mutations/m3.diff`

#### Proof m4 — a withdrawn session's read sends: the guard in `read` removed

`mutations/m4.diff`

#### Proof m5 — a withdrawn session's change sends: the guard in `runWrite` removed

`mutations/m5.diff`

#### Proof m6 — double retirement: a `leave` that arrives mid-transition is dropped instead of queued behind it

`mutations/m6.diff`

#### Proof m7 — a project outliving its session: the disposal never leaves the project

`mutations/m7.diff`

#### Proof m8 — a project current under a withdrawn session: the session half of its reader test dropped

`mutations/m8.diff`

#### Proof m9 — a withdrawn session opens a project

`mutations/m9.diff`

#### Proof m10 — a stale session survives a switch: `isCurrent` compares the slot's status only

`mutations/m10.diff`

#### Proof m11 — the transaction's close gives nothing back, so the project outlives its session

`mutations/m11.diff`

#### Proof m12 — a failed construction's refusal not recorded: the owner rethrows its own runtime's failure

`mutations/m12.diff`

#### Proof k1 — the client published beside the session's services

`mutations/k1.diff`

#### Proof o1 — a superseded open rejects instead of settling

`mutations/o1.diff`

#### Proof o2 — a refused retirement not recorded: the owner rethrows its own runtime's failure

`mutations/o2.diff`

#### Proof o3 — a partial acquisition's release refusal not recorded: the rewrap dropped

`mutations/o3.diff`

#### Proof d1 — a project that will not let go does not fail its session

`mutations/d1.diff`

#### Proof l1 — the module built without its label

`mutations/l1.diff`

#### Proof l2 — the resource exported beside the feature

`mutations/l2.diff`

### 8.2 Slice 2 — the region's reader and `SignedInApp`

```text
g1
apps/wbs/fe-01/src/runtime/session-runtime.ts
src/runtime/session-runtime.test.ts
hands a region drawn for one user nothing of another user’s session
g2
apps/wbs/fe-01/src/app.tsx
src/app.test.tsx
shows the sanitized report when the session cannot be built
g3
apps/wbs/fe-01/src/app.tsx
src/app.test.tsx
gives the session back when the signed-in region goes
g4
apps/wbs/fe-01/src/app.tsx
src/app.test.tsx
builds a password session’s directory from the credential the login answered
```

| Id   | Fault                                                        | Suite › test                                                                                      | Observed                                                                                               | Comment above                                                                                 |
| ---- | ------------------------------------------------------------ | ------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------ | --------------------------------------------------------------------------------------------- |
| `g1` | the region's reader hands out whatever is live, for any user | `session-runtime.test.ts` › `hands a region drawn for one user nothing of another user’s session` | `1 failed \| 7 skipped (8)`; `expected { userId: 'u1', …(3) } to be null`                              | `return state.status === 'live' && state.services.userId === userId ? state.services : null;` |
| `g2` | a fatal session draws the region anyway                      | `app.test.tsx` › `shows the sanitized report when the session cannot be built`                    | `1 failed \| 11 skipped (12)`; `Error: no fatal state yet` — no `[data-lifetime-fault]` was ever drawn | `if (sessionState.status === 'fatal') return <LifetimeFault fault={sessionState.fault} />;`   |
| `g3` | the region going never leaves the session                    | `app.test.tsx` › `gives the session back when the signed-in region goes`                          | `1 failed \| 11 skipped (12)`; `expected 'live' to be 'empty'` — the session was never given back      | `void sessionOwner.leave();`                                                                  |
| `g4` | the credential never reaches the directory's client          | `app.test.tsx` › `builds a password session’s directory from the credential the login answered`   | `1 failed \| 11 skipped (12)`; `expected [ '' ] to deeply equal [ 'tok' ]`                             | `void sessionOwner.open({ userId: session.user.id, credential: session.token });`             |

#### Proof g1 — the region's reader hands out whatever is live, for any user

`mutations/g1.diff`

#### Proof g2 — a fatal session draws the region anyway

`mutations/g2.diff`

#### Proof g3 — the region going never leaves the session

`mutations/g3.diff`

#### Proof g4 — the credential never reaches the directory's client

`mutations/g4.diff`

### 8.3 Slice 3 — the route hands the page the session's project owner

```text
r1
apps/wbs/fe-01/src/app-router.tsx
src/app-router.test.tsx
opens the selected project through the signed-in session’s own project owner
```

| Id   | Fault                                               | Suite › test                                                                                           | Observed                                                                                                  | Comment above                     |
| ---- | --------------------------------------------------- | ------------------------------------------------------------------------------------------------------ | --------------------------------------------------------------------------------------------------------- | --------------------------------- |
| `r1` | the route hands the page a project owner of its own | `app-router.test.tsx` › `opens the selected project through the signed-in session’s own project owner` | `1 failed \| 5 skipped (6)`; `expected 'empty' to be 'p1'` — the session's owner never opened the project | `projectOwner={session.projects}` |

#### Proof r1 — the route hands the page a project owner of its own

`mutations/r1.diff`

## 9. Verification

### 9.1 Every fenced diff applies, extracted from this document, in slice order

The original rehearsal read diff fences from the packet. This replay reads the same fixture bytes.
Apply the code patches in slice order and compare the result with the rehearsal's final tree.
Check each fault patch on its slice's tree, both on the rehearsal base and with the other
packets' executor output simulated. `fill=1` inserts a two-line
`// Proof:` comment above each of packet h's and packet j's five comment sites in `project-page.tsx`
(h's `q1` at `const projectServices = useMemo(() => projectServicesOver(api), [api]);`, j's `q1` at
`if (projectState.status === 'fatal') {`, `q2` at the page's second `return () => {`, `x1` and `x2` in
the stream factory) and dates their `<observed-date>` and `<observed-date-j>` notes in `tasks.md` and
the lifetime map; then, after slice 1's diffs and before slice 2's, it fills this packet's own
fifteen slice-1 comment sites, which slice 2 patches around. No script, no Prettier and no
`node_modules` are needed: every change is a diff.

```sh
set -euo pipefail
packet=docs/superpowers/plans/2026-09-21-batch-6/050-7-i-session-runtime.md
base=c9c99f0acce38c93ee70d15cf54563816b2c4a0b
final=4999d56cefa77e10c5307bb829d2c490a3f3d148
test -f "$packet"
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
# Checks every fault patch named on the command line against the tree.
check_faults() {
  for id in "$@"; do git -C "$work/tree" apply --check "$work/mutations/$id.diff"; done
}
for fill in 0 1; do
  work=$(mktemp -d "${TMPDIR:?}/extract-XXXXXX")
  mkdir -p "$work/patches" "$work/mutations" "$work/tree"
  bash "$(dirname -- "$packet")/read-frontend-plan-patches.sh" "$packet" "$work" patches
  count=$(find "$work/patches" -name '*.diff' | wc -l)
  echo "fill=$fill extracted=$count"
  test "$count" -eq 9
  bash "$(dirname -- "$packet")/read-frontend-plan-patches.sh" "$packet" "$work" mutations
  count=$(find "$work/mutations" -name '*.diff' | wc -l)
  echo "fill=$fill fault-patches=$count"
  test "$count" -eq 24
  # A real repository holding exactly the base tree, so --check has something to check against.
  git archive "$base" | tar -x -C "$work/tree"
  fe="$work/tree/apps/wbs/fe-01"
  page="$fe/src/components/wbs/project-page.tsx"
  if [ "$fill" -eq 1 ]; then
    # Packet h's q1 and packet j's q1, q2, x1 and x2, the five executor comment sites in
    # the one file of theirs this packet patches; q2 is the page's second `return () => {`.
    fill_above "$page" "const projectServices = useMemo(() => projectServicesOver(api), [api]);"
    fill_above "$page" "if (projectState.status === 'fatal') {"
    fill_above "$page" "return () => {" 2
    fill_above "$page" "onPresence: handlers.onPresence,"
    fill_above "$page" "onConnectionChange: handlers.onConnectionChange,"
    test "$(grep -c 'Proof: simulated' "$page")" -eq 5
    # Their dated notes, as their executors leave them.
    for note in "$work/tree/openspec/changes/adopt-frontend-lifetimes/tasks.md" \
      "$work/tree/docs/superpowers/plans/2026-09-21-batch-4/050-7-frontend-lifetime-map.md"; do
      sed -i 's/<observed-date>/2026-09-25/; s/<observed-date-j>/2026-09-25/' "$note"
    done
    echo "fill=1 filled-sites=5, dated notes filled"
  fi
  git -C "$work/tree" init -q
  git -C "$work/tree" add -A
  git -C "$work/tree" -c user.email=x@example.invalid -c user.name=x commit -qm base
  # --check and apply are SEPARATE commands: joined with && under set -e, a failed
  # check does not stop the shell and a later iteration can still reach the end.
  for n in 01 02 03; do
    git -C "$work/tree" apply --check "$work/patches/$n.diff"
    git -C "$work/tree" apply "$work/patches/$n.diff"
  done
  check_faults m1 m2 m3 m4 m5 m6 m7 m8 m9 m10 m11 m12 k1 o1 o2 o3 d1 l1 l2
  echo "fill=$fill slice 1 applied, its 19 fault patches check"
  if [ "$fill" -eq 1 ]; then
    runtime="$fe/src/runtime/session-runtime.ts"
    for anchor in "if (identity.userId === wanted?.userId) return latest;" "wanted = null;" \
      "await projects.leave();" "isCurrent: () => isCurrent() && dependencies.isCurrent()," \
      "if (!isCurrent()) return;" "return state.status === 'live' && state.services === built;" \
      "return acquireTransactionally(bag, () => ({" \
      "if (refusal instanceof TransitionSupersededError) return;" \
      "? new PartialAcquisitionError(failure.cause, recorded(failure.release))"; do
      fill_above "$runtime" "$anchor"
    done
    # `recorded`'s catch and `installRecorded`'s: the second filled first, so the first stays first.
    fill_above "$runtime" "refusedByRuntime.add(refusal);" 2
    fill_above "$runtime" "refusedByRuntime.add(refusal);" 1
    resource="$fe/src/modules/directory/directory.resource.ts"
    fill_above "$resource" "if (!isActiveReader()) return;" 1
    fill_above "$resource" "if (!isActiveReader()) return;" 2
    fill_above "$resource" "if (!isActiveReader()) return Promise.resolve();"
    fill_above "$fe/src/modules/directory-management/module.ts" \
      ".buildModule(['directoryManagement'], { label: DIRECTORY_MANAGEMENT_LABEL });"
    test "$(cat "$runtime" "$resource" "$fe/src/modules/directory-management/module.ts" \
      | grep -c 'Proof: simulated')" -eq 15
    echo "fill=1 fifteen slice-1 sites filled"
  fi
  for n in 04 05 06; do
    git -C "$work/tree" apply --check "$work/patches/$n.diff"
    git -C "$work/tree" apply "$work/patches/$n.diff"
  done
  check_faults g1 g2 g3 g4
  echo "fill=$fill slice 2 applied, its 4 fault patches check"
  for n in 07 08 09; do
    git -C "$work/tree" apply --check "$work/patches/$n.diff"
    git -C "$work/tree" apply "$work/patches/$n.diff"
  done
  check_faults r1
  echo "fill=$fill slice 3 applied, its 1 fault patch checks"
  git -C "$work/tree" status --porcelain --untracked-files=all | wc -l
  if [ "$fill" -eq 0 ]; then
    mkdir "$work/final"
    git archive "$final" | tar -x -C "$work/final"
    diff -r --exclude=.git "$work/tree" "$work/final"
    echo "fill=0 tree identical to $final"
  else
    echo "fill=1 simulated comments left in the page=$(grep -c 'Proof: simulated' "$page")"
    test "$(grep -c 'Proof: simulated' "$page")" -eq 5
  fi
done
```

Observed on 2026-09-24, after the final Prettier `--check` of this document:

```text
fill=0 extracted=9
fill=0 fault-patches=24
fill=0 slice 1 applied, its 19 fault patches check
fill=0 slice 2 applied, its 4 fault patches check
fill=0 slice 3 applied, its 1 fault patch checks
29
fill=0 tree identical to 4999d56cefa77e10c5307bb829d2c490a3f3d148
fill=1 extracted=9
fill=1 fault-patches=24
fill=1 filled-sites=5, dated notes filled
fill=1 slice 1 applied, its 19 fault patches check
fill=1 fifteen slice-1 sites filled
fill=1 slice 2 applied, its 4 fault patches check
fill=1 slice 3 applied, its 1 fault patch checks
29
fill=1 simulated comments left in the page=5
```

`git apply --check` prints nothing on success, which is why the script's own `echo` lines are the
evidence and why every count is asserted rather than printed. The number printed after slice 3 is the
paths changed against the base: twenty-nine — every owned path of the three slices but `verify.md`,
which the executor writes, counting the deleted `composition.ts`. The `fill=0` tree is byte-identical
to the rehearsal's final commit (`diff -r` printed nothing), which holds the two `<observed-date-i>`
placeholders slice 3 step 4 replaces. In the `fill=1` run all five simulated comments of packets h and
j in `project-page.tsx` survive in place, their dated notes did not disturb slice 3's hunks, and slice
2's diffs and faults apply around this packet's own fifteen filled slice-1 sites.

**A failed check stops the run**: the same two-line form as packets g, h and j.

Every **intermediate** tree typechecks: `wbs-fe-01:typecheck` exit 0 on each of the three rehearsal
commits, each committed with the hooks on. Exactly three trees do not: the red checkpoints, each the
previous slice's commit plus that slice's contract and test side (section 6 gives each one's
diagnostics). A red is rebuilt only that way, never by reverse-applying patches on a later tree.

### 9.2 The strict OpenSpec block, reproduced

```sh
set -euo pipefail
mkdir -p "$TMPDIR/evidence"
report=$(mktemp "$TMPDIR/evidence/openspec-validation.XXXXXX.json")
bash docs/superpowers/plans/checks/validate-openspec.sh "$report"
```

The rehearsal command guard refused `rm -f`.
Rehearsed on the base and after every slice: `{"items":114,"passed":114,"failed":0}` each time.

### 9.3 Commands actually run, and what each reported

All on 2026-09-24, by this packet's author, on a rehearsal branch cut at `c9c99f0a` where each slice was
committed **with the hooks on** (lefthook's format, lint, wiki and secrets checks passed for all three
commits), not inside an executor sandbox: `ccd978d2` (slice 1), `0370c69c` (slice 2) and `4999d56c` (slice 3), on
the throwaway branch `rehearse/050-7-i-r2` (its first commit, `c9c99f0a`, lays packet j's third-revision runtime files on the authoring base; the first revision's rehearsal, `rehearse/050-7-i`, is kept). Each red was rebuilt from the previous slice's commit plus
that slice's contract and test side only; each fault was injected into the commit of the slice that
owns it.

| Check                                  | Base `c9c99f0a` | Slice 1                      | Slice 2                      | Slice 3                     |
| -------------------------------------- | --------------- | ---------------------------- | ---------------------------- | --------------------------- |
| sandbox node suite (files·tests)       | 53·695          | 56·708                       | 56·709                       | 56·709                      |
| preferences suite                      | 4·39            | 4·39                         | 4·39                         | 4·39                        |
| session set, serial                    | 3·59            | 3·59                         | 3·64                         | 3·65                        |
| adopted set, serial                    | 20·1218         | 20·1218                      | 20·1218                      | 20·1219                     |
| zoned (Auckland)                       | 2·3             | 2·3                          | 2·3                          | 2·3                         |
| red typecheck                          | —               | exit 1, 34 errors in 5 files | exit 1, 22 errors in 6 files | exit 1, 2 errors in 2 files |
| red Vitest                             | —               | 3 files failed, no tests     | `3 failed \| 9 passed (12)`  | `1 failed \| 5 passed (6)`  |
| typecheck on the slice's commit        | 0               | 0                            | 0                            | 0                           |
| faults observed failing, file restored | —               | 19 of 19                     | 4 of 4                       | 1 of 1                      |
| strict OpenSpec                        | 114 · 114 · 0   | 114 · 114 · 0                | 114 · 114 · 0                | 114 · 114 · 0               |

(`53·694` is 53 files, 694 tests.) Every proof filter was run first and matched exactly one test, and
the twenty-four faults were then run through section 8's own loop on their slice's commit, each
`status=1` with its table's `Tests` line, each restore `cmp`-identical, each green rerun `status=0`.
The twelve model faults were run twice, with identical run numbers and shrunk sequences.

**Also observed**: `m2` injected on the final commit fails, beside the model test, the example `keeps
one runtime for one user whatever credential arrives, and replaces it for another` and the app example
`keeps the router, the address and a draft for the same user, whatever credential arrives`
(`expected '' to be 'legal'` — the router was rebuilt and the draft lost), which is the router-survival
sentence of task 6 failing through the production path.

**What was tried and found unprovable** (section 3.8): a directory route that builds its own
directory instead of taking `session.directory` — every suite here passes, because none replaces the
session under a mounted directory page; a session disposer that leaves its project twice — the
project's slot joins the second leave and nothing is observable. Neither is claimed.

On the final commit, as the planner: `wbs-fe-01:lint` exit 0; `nx format:check --all` exit 0;
`wbs-fe-01:typecheck` exit 0; slice 2's builder `git grep` empty; `wbs-fe-01:build` exit 0 (`✓ built in 816ms`); `tool-devsync:test` 366 pass, 0 fail on the committed rehearsal branch; `wbs-fe-01:test:unit` 58 files, 732 tests and `wbs-fe-01:test` UTC 145 files, 3085 tests, zoned 2 · 3, each exit 0 (section 9.4). The base figures there are derived — the final counts less this packet's own additions — not rerun on `c9c99f0a`.

### 9.4 Planner-only, with the expected relative delta

The sandbox cannot run these: three tests in two files spawn `bun` from Node, there is no browser, a
build writes outside the attempt's lane, and devsync writes Git objects.

| Check                                                                                                                                                                                            | Expected, relative to the base                                                                                                                                        | Planner's own rehearsal                                                                                                    |
| ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | --------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------- |
| `NX_DAEMON=false env -u CLAUDECODE -u CLAUDE_CODE_ENTRYPOINT bunx nx run wbs-fe-01:test:unit`                                                                                                    | slice 1 **+ 3 files, + 13 tests**; slice 2 **+ 1 test**; slice 3 unchanged                                                                                            | final commit 58 files, 732 tests, exit 0; base derived as 55 · 718 (final less + 3 files, + 14 tests)                      |
| `NX_DAEMON=false env -u CLAUDECODE -u CLAUDE_CODE_ENTRYPOINT bunx nx run wbs-fe-01:test`                                                                                                         | UTC: slice 1 **+ 3 files, + 13 tests**, slice 2 **+ 6 tests**, slice 3 **+ 1 test**. Auckland zoned unchanged                                                         | final commit UTC 145 files, 3085 tests, zoned 2 · 3, exit 0; base derived as 142 · 3065 (final less + 3 files, + 20 tests) |
| `NX_DAEMON=false bunx nx run wbs-fe-01:build`                                                                                                                                                    | exit 0 after each slice                                                                                                                                               | exit 0 on the final commit, `✓ built in 816ms`                                                                             |
| `NX_DAEMON=false env -u CLAUDECODE -u AGENT bunx nx run tool-devsync:test --skip-nx-cache`, with the slice committed or staged                                                                   | unchanged; no project target, no module index block, no pre-namespacing path in any owned document                                                                    | 366 pass, 0 fail, exit 0 on the final commit, the slices committed                                                         |
| `CI=1 E2E_PORT_SHIFT=<a multiple of 300 clear of every live run, checked with ss -ltn> NX_DAEMON=false env -u CLAUDECODE -u CLAUDE_CODE_ENTRYPOINT -u AGENT bunx nx run wbs-fe-01:e2e -- <spec>` | exit 0, unchanged, after slices 2 and 3 — the login specs and every spec that opens the directory or a project, since the region now appears once the session is live | **Pending planner verification.** Not run in this rehearsal.                                                               |
| the same target **unfiltered**, on its own shift, on the final integration commit                                                                                                                | exit 0. The batch README's "Integration verification" requires the whole frontend browser suite once a frontend change lands                                          | **Pending planner verification.** Not run, not waived.                                                                     |
| `bin/h2puni-gate.sh <sha>`                                                                                                                                                                       | exit 0 on the shared build host                                                                                                                                       | **Not run**; reported as pending, never as passed.                                                                         |

`env -u CLAUDECODE -u CLAUDE_CODE_ENTRYPOINT` is not decoration: `CLAUDECODE=1` changes Bun's test
output and fails thirteen unrelated tests in this repository.

### 9.5 What none of this proves

- No browser ran. The Chromium checks — the login flow above all, now that the region waits for the
  session — are the planner's and are pending, not waived.
- The directory page's and the project page's suites draw through fixtures that own their directory
  and project owner per mount and never withdraw them; only the session runtime's suites, the app's
  five examples and the router's example exercise the real session.
- The model's disposal is the real one behind one scheduled step; it never fails and never times out.
  Failure is the slot's own model's and the example `fails the session’s retirement when its project
will not let go` and `settles a half-built session that cannot be released, …`; expiry is the
  slot's model's, and the session's timeout variant — nested equal budgets, section 3.8 — is packet k's.
- **Absolute counts on the real base.** This rehearsal's base already carries packet j's third-revision
  runtime, so its sandbox base (53·695) is what the real base should show; the review of the first
  revision measured the real base one example higher than that revision's rehearsal. Every expectation
  in section 6 is relative, and the deltas are what hold.
- No production event sends a same-user identity today; the app example drives `SignedInApp` with one
  directly, which is the component the app renders.
- The `fill=1` run proves the patches survive comments **at** packet h's and packet j's five named
  sites in `project-page.tsx` and their dated notes; the planner's rerun of section 9.1 on the real
  base is what proves the rest, including packet j's review changes.

## 10. Stop conditions

Each is false on the rehearsal tree, checked on 2026-09-24.

1. Step 0a's status is not empty, or `base` differs from the slice note's SHA. Stop: the clone is not
   the tree this packet was reviewed against.
2. Step 0b extracts other than 9 patches or other than 24 fault patches. Stop: this document is not the
   one reviewed.
3. A patch fails `git apply --check`. Stop and report the exact error; never hand-edit a file into
   shape.
4. A baseline (step 0c or a slice's step 1) exits non-zero. Stop, except for the known cases in 11.
5. A red checkpoint shows **no** failure, or different diagnostics than section 6 names. Either means
   the tests did not land as written.
6. A session-set or adopted-set green run differs from its step-0 or step-1 number by anything but the
   slice's own additions. Stop.
7. A proof filter matches zero tests, or more than one. Stop.
8. A fault leaves its named test passing. Restore, re-read the table, redo once; if it still passes,
   stop — the check may not be where this packet says it is.
9. The strict OpenSpec block exits non-zero, or `passed` falls below step 0's number.
10. Slice 2's builder `git grep` prints anything, or `composition.ts` still exists after step 4. Stop.
11. **Known, not this packet's:** in `claims.db.test.ts`, `bounds terminal lock contention and
retries until a held write commits` failing; a single `Test timed out in 5000ms` in one of the
    adopted or session files during a serial run on a loaded host; or a `DiBagCloseCancelledError`
    (`DI_BAG_CLOSE_TIMEOUT`) from the `live-application` fixture's own `afterEach` retirement. Record
    it, rerun **that file alone once**, and stop only if it fails again.
12. At hand-over, the status shows any path outside the slice's own list. Stop.
13. Anything asks for a `git` state change in the clone, a network call, a browser, or `--no-verify`.

## 11. Out of lane

- `runtime/lifetime-slot.ts`, `runtime/application-*`, `runtime/project-runtime.ts`: read only;
  `acquireTransactionally`, `createProjectOwner` and `installProjectRuntime` are imported, not changed.
- The project modules (`modules/project`, `plan-feed`, `plan-writer`, `plan-commands`,
  `calendar-markers`), `modules/channel.ts`, `modules/store.ts`, `modules/preferences`.
- `lib/*`, `components/auth/*`, `components/chrome/*`, `wbs-table.tsx`, `use-plan-read.ts`,
  `saved-plans-panel.tsx`, `main.tsx`, every suite not named in section 5.
- `project.json`, the Vitest configs but `vitest.node-suites.ts`, `bun.lock`, `package.json`: no
  dependency is added, removed or bumped.

## 12. Hand-over to the next packet

- **Task 7, Log out (packet k).** `SignedInApp` holds the session owner. Log out becomes: the account
  menu's `onSignOut` calls `await sessionOwner.leave()` — which withdraws the session and its project
  at once, leaves the project, awaits its retirement, then retires the session, and settles only when
  that has run, however many triggers ask — and hands the signed-out state up **only if**
  `sessionOwner.snapshot().status !== 'fatal'`; otherwise `SignedInApp` already draws `LifetimeFault`.
  No request is sent anywhere on that path. The unmount cleanup's own `leave()` then joins the same
  retirement. What k must add: the ordering (retire before `setSession(null)`), its tests through the
  real account menu, and the failure variant through a project whose close rejects (the example
  `fails the session’s retirement when its project will not let go` is its node-tier twin).
- **Task 11** inherits the project owner as the session's: route unmount still leaves it through
  `ProjectPage`'s effect, and a Strict Mode test should wrap `SignedInApp`. `createProjectOwner`'s
  JSDoc wants rewording then (section 3.8).
- **Task 13** can refuse the header token in `SignedInRegion` once the catalog has a facade, and can
  state "no delivery builds a directory" by symbol rather than slice 2's regex.
- **Task 12** can give `modules/directory-management` its `module-index` block: `module.ts` and
  `DIRECTORY_MANAGEMENT_MODULE_ID` are in place.

## 13. Assumptions recorded rather than asked

1. **The project owner belongs to the session** (section 3.6). The brief asked for a session runtime k
   can retire project-then-session with; owning it is the only way the order is not left to React.
2. **"The directory module" is the directory-management module**, sealed with the `directory`
   resource private: the feature is the resource's only importer today, and the resource keeps its own
   module directory for the plan pickers the README expects.
3. **The key is the user id of the newest request**, not of the published runtime: a same-user request
   joins the newest one, even while it is still retiring or constructing, and after a failed
   construction the same user is not retried until the region remounts (the fatal page's reload).
4. **`SignedInApp` is exported from `app.tsx`** and takes an `openOwner` test seam, the same bargain
   `ProjectPage`'s `api` makes: production passes nothing.
5. **The directory survives a route change within one session.** Re-entering the directory page shows
   what it held and reads again, instead of starting empty.
6. **The model's clients are fakes with scheduled reads; its project runtimes are real.** A session's
   own wiring is what reaches them, so the project guards under test are production's.
7. **Serial runs for the multi-file suites**, as the project's own `test` target runs them.

## 14. The brief, point by point

### 14.1 The non-negotiables of the commissioning brief

| Requirement                                                                                                                                                                          | Where this packet meets it                                                                                                            |
| ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------- |
| the session runtime as a lifecycle keyed by user id, installing the directory module; router instance and address survive a same-session update                                      | §3.1–3.4; `createSessionOwner`, `directoryManagementModule`, `SignedInApp`; the app example of §9.3                                   |
| designed so packet k can retire project then session with no request                                                                                                                 | §3.6 and §12: one `leave()`                                                                                                           |
| a written state machine (states, events, invariants)                                                                                                                                 | §3.1                                                                                                                                  |
| `fc.asyncModelRun` model test; four sabotages at least: a directory read surviving a user switch, a late answer after retirement, double retirement, a project outliving its session | §8.1: `m1` (run 3), `m3` (2), `m6` (1, the double trigger; §3.8 on the double disposal), `m7` (14), plus eight more                   |
| "Unknown is not OK"; production-path negatives with `Proof:` comments dated by the executor                                                                                          | §8: twenty-four faults, each observed; §3.8 and §9.3 name what was tried and could not be proved                                      |
| no `any`, unchecked cast or `!` outside tests; verb-object names, predicate booleans; no product names in identifiers                                                                | none in the production diffs; `createSessionOwner`, `installSessionRuntime`, `sessionFor`, `isCurrent`, `isActiveReader`              |
| module-identifier grammar                                                                                                                                                            | `module.frontend.directory-management`, label `frontend.directory-management` (§7.3)                                                  |
| task 6 ticked only if every sentence is met; residuals with owners                                                                                                                   | §3.8; ticked in slice 3 with a dated note; residuals to tasks 7, 11, 12, 13                                                           |
| rehearsal commits, one per slice, hooks on; reds on the previous slice plus the test side; faults run, restored, `cmp`                                                               | §9.3                                                                                                                                  |
| exact planner commit subjects and `owned.txt` per slice; relative counts; planner-only list                                                                                          | §6 each slice's step 9 and subject; §9.4                                                                                              |
| §9.1-style extraction with a fill simulation for packets h's and j's comment sites                                                                                                   | §9.1, `fill=0` identical to the final rehearsal commit; `fill=1` over their five sites and dated notes, and this packet's own fifteen |
| `legacy-root` exemption only if a pre-namespacing path is cited                                                                                                                      | none cited: every path is `apps/wbs/fe-01/…` or relative to it                                                                        |
| no absolute path outside Dispatch; `--driver claude` and `--require-ancestor <J3>` on every dispatch line                                                                            | §6 Dispatch                                                                                                                           |
| which hunks touch packet j's files                                                                                                                                                   | §5, "Why the slices are cut where they are"                                                                                           |

### 14.2 The batch-6 addendum's twenty points

| Point                       | Assessment                                                                                                                                                                                                                                                                                                                                                                                                |
| --------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 1. Reproduced red           | Met for all three slices: compiler and runtime reds, each rebuilt from the previous slice plus its test side, diagnostics pasted (§6).                                                                                                                                                                                                                                                                    |
| 2. Typecheck and lint       | Met: both native per slice, exit 0 on each rehearsed commit, every slice committed with lefthook on (§9.3).                                                                                                                                                                                                                                                                                               |
| 3. Path counts              | Met: each hand-over lists the slice's exact paths (14, 13, 12); the planner's own commit adds only this document.                                                                                                                                                                                                                                                                                         |
| 4. Failure-visible commands | Met: every check records its own status and `expect-status.sh` asserts it.                                                                                                                                                                                                                                                                                                                                |
| 5. HEAD-reading tests       | N/A: no project, target or CI path is renamed.                                                                                                                                                                                                                                                                                                                                                            |
| 6. Sandbox constraints      | Met: whole targets, build, devsync and Chromium are the planner's, with expected deltas (§9.4).                                                                                                                                                                                                                                                                                                           |
| 7. Known race               | Met: named, one rerun, no repair authority (§10.11).                                                                                                                                                                                                                                                                                                                                                      |
| 8. Names                    | Met: no product name in an identifier; the module id follows the grammar.                                                                                                                                                                                                                                                                                                                                 |
| 9. Packet form and evidence | Met: three slices, each ending in a planner commit with its exact subject; relative baselines; production-path negatives with observed messages; the unprovable named, not skipped.                                                                                                                                                                                                                       |
| 10. Pins                    | Met: no pin touched.                                                                                                                                                                                                                                                                                                                                                                                      |
| 11. Pipeline exit handling  | Met: the fault `diff` form after one command; the filter count, the placeholder check and the builder check read single commands or captured output.                                                                                                                                                                                                                                                      |
| 12. Planner chaining        | Met: the extraction stops at the first failed check (§9.1).                                                                                                                                                                                                                                                                                                                                               |
| 13. Module index            | N/A with reason: no `fe-01` module carries a `module-index` block yet; task 12 adds them, and `module.ts` does not need one to be sealed.                                                                                                                                                                                                                                                                 |
| 14. Bun directory filters   | N/A: every suite runs through Vitest from `apps/wbs/fe-01`.                                                                                                                                                                                                                                                                                                                                               |
| 15. Interleaving property   | Met: the owner, its sessions and their projects under `fc.scheduler`-ordered answers, gestures, project opens, disposals, sign-ins from inside a notification and unbuildable sign-ins (§3.1, §7.2).                                                                                                                                                                                                      |
| 16. Model-based remedy      | Met: `fc.asyncModelRun` against a reference model, with re-entrant sign-ins from inside the owner's notification and partial acquisitions with a recorded release among its commands, and twelve sabotages at recorded runs (§8.1). A failing or expiring **disposal** is not a model command: it is the slot's own model's and two examples' here, and the session's timeout is packet k's (§3.1, §3.8). |
| 17. Seeded evidence         | N/A: no slice reads an earlier attempt's evidence.                                                                                                                                                                                                                                                                                                                                                        |
| 18. Symbol-based checks     | N/A: no code-shape checker is introduced; slice 2's `git grep` is a verification command, and task 13 owns the symbol-based rule (§12).                                                                                                                                                                                                                                                                   |
| 19. Missing-file grep       | Met: every grep over a file follows a `test -f` or reads captured output.                                                                                                                                                                                                                                                                                                                                 |
| 20. Honest limits           | Met: §3.8 and §9.5 — the fixtures, the unfailing model disposal, the absent same-user event, the double-disposal fault that cannot be observed, the fill limits.                                                                                                                                                                                                                                          |

## 15. Ready to commit

| Slice | Paths                                                                                                                                                                                                                                                                                                                                                                                                                                                                                 | Subject                                                                                                    |
| ----- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------- |
| 1     | `spec.md`, `verify.md`, `apps/wbs/fe-01/vitest.node-suites.ts`, `apps/wbs/fe-01/src/modules/directory/{contract.ts,directory.resource.ts,directory.resource.test.ts}`, `apps/wbs/fe-01/src/modules/directory-management/{composition.ts,contract.ts,directory-management.feature.test.ts}` — **9 modified**; `…/directory-management/{module.ts,module.test.ts}`, `apps/wbs/fe-01/src/runtime/{session-runtime.ts,session-runtime.model.test.ts,session-runtime.test.ts}` — **5 new** | `feat(frontend): own the signed-in user's directory and project in one session runtime`                    |
| 2     | `spec.md`, `verify.md`, `apps/wbs/fe-01/src/{app.tsx,app.test.tsx,app-router.tsx,app-router.test.tsx}`, `…/components/directory/{directory-page.tsx,directory-page.test.tsx}`, `…/directory-management/view/use-directory-management.ts`, `…/runtime/{session-runtime.ts,session-runtime.test.ts}` — **11 modified**; `…/directory-management/composition.ts` — **deleted**; `…/testing/directory-page-over-client.tsx` — **1 new**                                                   | `refactor(frontend): draw the directory from the signed-in user's session, kept across a same-user update` |
| 3     | `spec.md`, `verify.md`, `tasks.md`, `docs/superpowers/plans/2026-09-21-batch-4/050-7-frontend-lifetime-map.md`, `apps/wbs/fe-01/src/{app-router.tsx,app-router.test.tsx}`, `…/components/wbs/{project-page.tsx,project-page.test.tsx,optimization-integration.test.tsx}`, `…/modules/{directory,directory-management}/README.md` — **11 modified**; `…/testing/project-page-over-owner.tsx` — **1 new**                                                                               | `refactor(frontend): open the selected project through the signed-in session, and close task 6`            |

(`spec.md`, `verify.md` and `tasks.md` are under `openspec/changes/adopt-frontend-lifetimes/`; `…` is
`apps/wbs/fe-01/src`.) After the last commit the host gate runs on the shared build host with the
committed hash, and its printed running-hash line and exit status are recorded. Anywhere else it is
reported as not run, with the reason — never as passed. The Chromium runs of §9.4 are reported the same
way until they have happened.
