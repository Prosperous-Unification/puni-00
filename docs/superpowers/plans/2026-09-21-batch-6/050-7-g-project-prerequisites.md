# 050.7 g — the project prerequisites: project-owned stores and narrow ports

|             |                                                                                                                                                                                                                                                                                  |
| ----------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Work item   | 050.7 "Three lifetimes with DI Bag and the runtime owner: application, session, project" — **eleventh packet**                                                                                                                                                                   |
| Size class  | L — five slices, each one executor attempt                                                                                                                                                                                                                                       |
| Predecessor | [050.7f2](050-7-f2-delivery-call-sites.md) — the call-time reader, the `live-application` fixture the table suites render through, and its model-test and proof discipline                                                                                                       |
| Closes      | OpenSpec task **8** of `adopt-frontend-lifetimes`, and item 1 and 2 of "Required implementation order" in the [frontend lifetime map](../2026-09-21-batch-4/050-7-frontend-lifetime-map.md): React supplies no state setter to the plan feed's or the plan writer's construction |
| Revision    | Second. Round 1 said READY AFTER FIXES; section 16 disposes of its seven findings.                                                                                                                                                                                               |
| Schema      | OpenSpec change `adopt-frontend-lifetimes`, already `sdd-lean`. One new requirement with five scenarios, one per slice; task 8 ticked with a dated note in slice 5.                                                                                                              |

## 1. Goal, non-goals, and the cut

**Goal.** Take every piece of project state the plan feed and the plan writer write through React
today — the plan snapshot (twenty `useState`s filled by one `publishPlan` callback), the socket's
connection, the header's roster, and the shared busy flag — and put it in **plain, project-owned
stores** that React selects from; and put the two announcements the writer and the feed make — "a
command was issued" and "this was refused" — behind **narrow ports** the table listens to. After this
packet, `PlanFeedForReader` and `PlanWriterHost` take stores and ports and no React setter, ref or
toast function, and what a reader sees does not change. Every new store and port is a written state
machine executed by a model-based test with at least four rehearsed sabotages.

**Non-goals.**

- **The project runtime (tasks 10 and 11).** Each store is still built by the mount that owned the
  state it replaces — the table's mount for the delivered plan, busy and the two channels, the page's
  mount for presence. Moving construction into a DI Bag project runtime, and deciding which lifetime
  resets presence on a project switch, is theirs. Presence is therefore **not** reset by a switch in
  this packet, exactly as the roster was not before (section 3.4, section 13 assumption 2).
- **The broad `ProjectApi` (task 9).** `PlanFeedForReader.api`, the refresh owner's factory and the
  writer's `readRefreshOwner` / `isActiveReader` reads (closures over the table's refs) stay. They are
  reads, not setters, and they go with the per-effect ownership task 10 replaces. Section 12 says what
  task 9 needs from this packet. Task 9 **is** separable from this one: nothing here needed the
  repository ports, and nothing here narrows `ProjectApi`.
- **Any reader-visible change.** The proposal of this change promises none beyond the fatal state.
  In particular busy keeps its exact rule — raised at a gesture's start, lowered at its end only while
  its reader is still on screen, one boolean shared by every gesture — although a count of holds was
  designed and rehearsed first; section 13 assumption 1 records why it was dropped.
- `calendar-markers` keeps its host contract: its call site hands it the refusal channel's `publish`
  instead of a toast closure, and nothing in the module changes.
- No new dependency, no `project.json`, no `bun.lock`, no module `module-index` block.

**The cut, and why five slices.** Measured, not assumed (section 4.2):

1. The channel and the busy store are the two primitives every later slice uses, and each is pure
   TypeScript with its own model test — slice 1, nothing wired.
2. The delivered plan and the presence store are the two record stores, each with its own fold and
   its own model test — slice 2, nothing wired.
3. The ports go in before the snapshot moves: the writer's and the feed's announcements and busy
   are three constructor members, one hook (`useChannelListener`) and the three callers of `setBusy`.
   A behaviour-neutral move measured against the twenty adopted table suites (1214 tests before,
   1214 after).
4. The snapshot moves: `publishPlan` and twenty setters become one `useSyncExternalStore` selection
   and one presentation hook (`useSnapshotChanges`). The largest diff, alone in its slice, again
   1214 before and after.
5. Presence moves in the page, the READMEs and task 8 close, and the production-path proofs of the
   ports run — last, because `use-plan-read.ts` is final only after slice 4 (section 8's opening).

## 2. Read first

| File                                                                                          | Why                                                                                                             |
| --------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------- |
| `AGENTS.md`, `LLM_README.md`                                                                  | Rules R1–R5 and the routing index.                                                                              |
| `docs/superpowers/plans/2026-09-19-batch-1/README.md`                                         | "Execution contract", "Standard blocks every packet uses" — the strict OpenSpec block and the fault form.       |
| `docs/superpowers/plans/2026-09-21-batch-4/050-7-frontend-lifetime-map.md`                    | "Required implementation order", "Project owner", "Exact lifecycle tests": what this packet delivers.           |
| `docs/superpowers/plans/2026-09-21-batch-6/050-7-f2-delivery-call-sites.md`, sections 6 and 8 | The step-0, extraction and fault procedure this packet repeats.                                                 |
| `apps/wbs/fe-01/src/modules/store.ts`                                                         | The one store contract (rule F2) every new store implements, and its stability rule.                            |
| `apps/wbs/fe-01/src/modules/plan-feed/{contract,composition,plan-feed.feature}.ts`            | `PlanFeedHost` (unchanged) and `PlanFeedForReader` (changed); the feed's `isLive` gate every write sits behind. |
| `apps/wbs/fe-01/src/modules/plan-writer/{contract,plan-writer.feature}.ts`                    | `PlanWriterHost`, and the three guards of `run`.                                                                |
| `apps/wbs/fe-01/src/components/wbs/use-plan-read.ts`                                          | `usePlanReadState`'s twenty states, `publishPlan`, the feed effect, the writer memo, `stepStack`.               |
| `apps/wbs/fe-01/src/components/wbs/wbs-table.tsx:614-980`, `use-plan-dependencies.ts:110-175` | The destructuring and the two other busy writers.                                                               |
| `apps/wbs/fe-01/src/components/wbs/project-page.tsx:494-534`                                  | The roster state and the stream factory that writes it.                                                         |
| `apps/wbs/fe-01/src/components/wbs/remembered-layout.model.test.ts`                           | The shape every model test here copies: its own oracle, a scheduler, counted coverage, reported teardown.       |
| `apps/wbs/fe-01/vitest.node-suites.ts`, `src/test-tiers.test.ts`                              | The four new model tests are DOM-free and must be listed, or the tier test refuses them.                        |

## 3. Design: the state machines

This section is the record lesson 16 of the batch addendum asks for. Each subsection is executed by
the model test it names, and after the packet the same text is JSDoc on the symbol (R3).

### 3.1 The channel — `modules/channel.ts`

A one-way line from something a project owns to whoever listens now: the event counterpart of
`Store`. A producer is handed `Publisher<T>` (`publish` only); delivery subscribes.

State: an ordered set of subscriptions (each its own object, so one function may subscribe twice), a
FIFO queue of events, and whether a delivery is running.

Events: `subscribe`; the returned unsubscribe (idempotent); `publish` from outside; `publish`,
`subscribe` and unsubscribe from **inside** a listener; a listener that throws.

Invariants, each asserted by `channel.model.test.ts` against its own reference loop (arrays, not a
set):

- **C1 — in order, once.** A publication from inside a listener is queued behind the one being
  delivered; every listener hears events in publication order.
- **C2 — no re-entry.** No listener is entered while any listener call is running.
- **C3 — fixed recipients.** An event's recipients are the listeners subscribed when **its**
  delivery starts, in subscription order; one subscribed during that delivery hears the next event
  and not this one; one unsubscribed before its turn is skipped.
- **C4 — nothing late.** Nothing reaches a listener after its unsubscribe has returned.
- **C5 — failures surface.** A listener's failure does not stop delivery to the others or the queue
  behind; then the outermost `publish` throws the one failure by identity, or an `AggregateError` of
  all of them in order. An inner `publish` returns at once and throws nothing.

Interleavings the commands generate, each counted and asserted non-zero over the pinned run: an echo
queued from inside a listener; a listener dropped before its turn; a listener joined during a
delivery; one failure; several failures; publications and unsubscriptions released in an order the
scheduler chooses.

### 3.2 Busy — `modules/plan-writer/busy-store.ts`

The boolean the toolbar and the cells read. **The rule is today's, moved, not changed:** a gesture
raises it when it starts and lowers it when it ends **only if its reader is still on screen** — the
gesture's own `isActiveReader()` / `isCurrent()` test, unchanged, at each of the three writers
(`plan-writer.feature.ts`, `stepStack`, `usePlanDependencies`). What the store owns is the value and
the telling.

States: `idle`, `busy`. Events: `raise`, `lower`, a listener raising or lowering from inside its own
notification, a listener leaving.

Invariants (`busy-store.model.test.ts`):

- **B1.** The snapshot is the last value raised or lowered.
- **B2.** A listener is told exactly once per change of the value — never for a raise that found it
  raised or a lower that found it lowered — and only after the change.
- **B3.** What a listener reads when told is the value at that instant, re-entrant changes included.
- **B4.** Nothing reaches a listener after it left; no call ever throws.

### 3.3 The delivered plan — `modules/plan-feed/delivered-plan-store.ts`

The sum of the feed's publications, which is what the table draws. The feed publishes **deltas**
(`PlanFeedDelivery`, null = unchanged); this store folds them.

Snapshot members and their update rules:

| Member           | Before any delivery | Replaced when                                                                                     |
| ---------------- | ------------------- | ------------------------------------------------------------------------------------------------- |
| `staleResources` | `[]`                | its content differs from the delivery's (the delivery may hand a new array with the same names)   |
| `treeFailure`    | `null`              | null ↔ not null, or the **cause** differs — `nextDelivery` wraps the same cause afresh every time |
| `directory`      | `null`              | the delivery carries one that is not the same object                                              |
| `tree`           | `null`              | likewise                                                                                          |
| `steps`          | `[]` (its own)      | the delivered list differs by id and name (`sameSteps`, moved here); stored as the store's copy   |
| `markers`        | `[]` (its own)      | the delivery carries one that is not the same object                                              |
| `connected`      | `true`              | `reportConnection` with the other value                                                           |

Invariants (`delivered-plan-store.model.test.ts`, whose fold keeps its own record of every member and
never reads the store):

- **D1.** Every member equals the model's fold, by identity where the table above says identity.
- **D2 — the stability rule of `Store`.** A write that changes no member leaves the snapshot the same
  object and tells nobody; one that changes any member replaces it once and tells each listener once,
  after the replacement; a member that did not change keeps its identity — the steps array above all,
  which the table's column memo depends on.
- **D3.** The steps array is never one the feed handed in.
- **D4.** A listener reads the model's value at the instant it is told, including a publication
  relayed from inside another listener; nothing reaches a listener after it left.

Interleavings counted: a publication that changes nothing; an equal step list in a new array; the
same cause in a new wrapper; a publication relayed from a listener; a read landing after a later one.

The store has no withdrawal of its own: whether a publication may still reach it is the feed's
`isLive` gate, which is unchanged and already proved (`plan-feed.feature.ts`, three `Proof:` notes).

### 3.4 Presence — `modules/plan-feed/presence-store.ts`

`{ users, connected }`, starting `{ [], false }` — the honest answer before a socket says anything.
`reportUsers` replaces the list when it is not the same object (every frame is a new list, and a
frame is a change); `reportConnection` when the value differs. Invariants P1–P3 are D1, D2 and D4
for these two members (`presence-store.model.test.ts`).

One store per `ProjectPage` mount, as the `useState` it replaces was one per mount; the stream factory
writes into it and the header selects from it. **Not reset on a project switch** (section 1).

### 3.5 Delivery: two hooks, and what React still owns

No store or channel call can throw a lifecycle refusal: none has a lifecycle (no withdrawal, no
close), and the feed's and the writer's own gates decide whether a write may happen at all. So no
delivery path needs a `catch`. The two hooks own the three timing questions the brief names.

`useChannelListener(channel, listener)` — `components/wbs/use-channel-listener.ts`:

| Question                                        | Answer                                                                                                                                                 | Example test (and its fault)                                                       |
| ----------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------ | ---------------------------------------------------------------------------------- |
| an event between the render and passive effects | subscribed in a **layout** effect, so an event a child's or sibling's mount `useEffect` publishes is heard — the feed's first read is started from one | `hears an event a child publishes from its own mount effect` (`l1`: `useEffect`)   |
| a superseded callback                           | the latest render's listener, through a ref written in a layout effect; no resubscription                                                              | `calls the listener of the latest render and never a superseded one` (`l2`)        |
| replacement while mounted                       | one subscription per channel: a replaced channel is left in the same commit                                                                            | `follows a channel replaced while it stays mounted, and leaves the old one` (`l3`) |
| withdrawal (unmount)                            | the subscription is left; a later publication reaches nothing and throws nothing                                                                       | `hears nothing once it is unmounted, and a publication then throws nothing` (`l4`) |
| a listener's own failure                        | not caught — it reaches the publisher by identity (channel rule C5)                                                                                    | `lets a listener’s own failure reach the publisher by identity` (`l5`)             |

`useSnapshotChanges(store, onChange)` — `components/wbs/use-snapshot-changes.ts` — calls
`onChange(next, previous)` once per change of a store's snapshot, inside the store's own
notification (the pass the change was made in). It is how the table settles the hover card and the
drafts that a delivery invalidates, which `publishPlan` did inline:

| Question                                         | Answer                                                                                      | Example test (and its fault)                                                     |
| ------------------------------------------------ | ------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------- |
| a change between the render and the subscription | the last snapshot handed on is kept across subscriptions, and a new subscription catches up | `catches up with a change made between its render and its subscription` (`u1`)   |
| a notification that changed nothing              | nothing is handed on twice                                                                  | `hands on nothing when told of a change that left the snapshot as it was` (`u2`) |
| a superseded callback                            | the latest render's `onChange`, through a ref                                               | `calls the callback of the latest render and never a superseded one` (`u3`)      |
| replacement while mounted                        | the old store is left; the replacement's snapshot is a change                               | `follows a store replaced while it stays mounted, and leaves the old one` (`u4`) |
| withdrawal (unmount)                             | the subscription is left                                                                    | `hands on nothing once it is unmounted` (`u5`)                                   |

Values are selected with `useSyncExternalStore`, which re-checks the snapshot after it subscribes, so
a render never shows a snapshot older than the store's.

Presentation stays component-owned, as the map requires: the focus intent (`FocusIntent`) and focus
requests stay in the table; the writer only says a command was issued, and the table's listener calls
`focusIntent.current.commandIssued()`. The toast stack stays the table's (or the page's, through the
existing `toastApi` prop): the refusal listener turns a cause into words with `refusalSentence`, as the
three callbacks it replaces did.

### 3.6 What moved, member by member

| Before (base `1f1264c1`)                                                                 | After                                                                                                  |
| ---------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------ |
| `PlanFeedForReader.publish` → `publishPlan` → twenty `setX` (`use-plan-read.ts:532-631`) | `PlanFeedForReader.plan.deliver`; the table selects `DeliveredPlan` and derives each value with a memo |
| `PlanFeedForReader.setConnected` → the table's `setConnected`                            | `plan.reportConnection`; `connected` is a member of the delivered plan                                 |
| `PlanFeedForReader.announceRefusal` → `pushToast` closure (`:649-653`)                   | `refusals: Publisher<PlanFeedRefusal>`; the table's `useChannelListener`                               |
| `PlanWriterHost.noteCommandIssued` → `focusIntent.current.commandIssued()` (`:722-724`)  | `commandsIssued: Publisher<undefined>`; the table's listener calls the focus intent                    |
| `PlanWriterHost.setBusy` / `stepStack` / `usePlanDependencies` → React `setBusy`         | `busy: BusyWrites` (`raise`, `lower`), each guard unchanged; the table selects `Busy`                  |
| `PlanWriterHost.announceRefusal` → `pushToast` closure (`:727-729`)                      | `refusals: Publisher<PlanWriteRefusal>`                                                                |
| `calendarMarkersForReader({ announceRefusal })` → `pushToast` closure (`:704-706`)       | `announceRefusal: refusals.publish`                                                                    |
| `ProjectPage`'s `const [roster, setRoster] = useState<Roster>` (`project-page.tsx:504`)  | `createPresence()` once per mount; the factory calls `reportConnection` / `reportUsers`                |
| hover-card settle, drafts settle, `treeReadProject` inside `publishPlan`                 | `useSnapshotChanges(plan, settle)`, keyed on the tree and the steps changing                           |

Five existing `Proof:` comments move with the expression they describe, text unchanged: the
bare-failure-code note (to the refusal listener), the slices note (to the `chartRead` memo), the
failure-text note (to the `treeFailureText` memo), the `estimateMethod` compile note, and the
hover-card-pair note (to `settle`). Three of those checks can still be broken at their new site, and
section 8 re-observes each (`t1`, `s5`, `s1`).

### 3.7 Existing behaviour, and the tests that already hold it

The map's "Exact lifecycle tests" that concern this packet, and the existing tests that are their
oracle. None is edited. The DOM tests among them are in the twenty adopted files, which slices 3, 4
and 5 run (slices 1 and 2 wire nothing into React and run only the node and preferences suites); the
module tests are in the focused suites. Each must stay green wherever it is run.

| Behaviour (map item)                        | Existing test(s)                                                                                                                                                                                                                                                                                                                 |
| ------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| StrictMode creates a live second owner (10) | `plan-read-and-write.test.tsx` › `creates a live second owner after StrictMode cleans up its first setup`                                                                                                                                                                                                                        |
| old completions cannot publish (11) — reads | `plan-read-and-write.test.tsx:1691`, one `it.each` over `resolve` and `reject`: `'ignores an old API read that settles by %s on the same project'`                                                                                                                                                                               |
| old completions — refusals                  | `does not toast an old API mutation refusal into its replacement`, `keeps an old dependency-list refusal out of its busy API replacement`                                                                                                                                                                                        |
| old completions — busy                      | `does not spend an old API success against its busy replacement`, `does not announce an old arrangement in its busy replacement`; `plan-writer.test.ts` › `leaves the project busy when its reader left before the answer arrived` (new, slice 3)                                                                                |
| stale owner                                 | `plan-writer.test.ts` › `refuses a completed gesture whose feed owner was replaced under it`; `plan-read-and-write.test.tsx:1968` › `does not announce an arrangement after its covering read changes API owner`; `plan-read-and-write.test.tsx:2031` › `announces an arrangement after the same reader renews its subscription` |
| busy                                        | `says the toolbar is busy, and marks the controls the wait holds back`                                                                                                                                                                                                                                                           |
| refusal                                     | `says a refused rename in a toast, and puts nothing above the table`, `names an unavailable optimizer and offers no export before a plan is installed`, `plan-chart-seam.test.tsx` › `rereads a marker refused because a peer already deleted it`                                                                                |
| roster                                      | `project-page.test.tsx` › `hands the presence slot the roster, and an empty one before any socket`; new in slice 5: `hands the presence slot who the project’s stream says is here, and its connection`                                                                                                                          |
| focus                                       | `plan-keyboard.test.tsx` › `Cmd+Enter on the last row makes one and lands in it`, `Ctrl+N works from an estimate cell, and sends what was in it first`                                                                                                                                                                           |
| connection                                  | `says so while the connection is down`                                                                                                                                                                                                                                                                                           |

Every one of these was observed green on each slice's rehearsed tree (section 9.3), and the ports'
and the snapshot's production-path faults (section 8.4, 8.5) are observed failing named ones.

### 3.8 What this packet does not claim

- The model tests explore each store and the channel; they do not explore React's scheduling. The
  hook tests are examples, one per timing question, each with its own fault.
- The coverage assertions prove the pinned run reached each interleaving, not that the space is
  exhausted.
- The ports carry no lifetime, so there is no "withdrawn" store to model; a project runtime that
  retires stores (task 10) will need its own record.
- `readRefreshOwner` and `isActiveReader` are still closures over the table's refs (section 1).

## 4. Verified facts

Every number is a **fresh observation from this packet's own rehearsal**, on `1f1264c1` (packet f2's
last slice, the head of this packet's planning branch), on 2026-09-24. None is a stop condition: each
slice records its own baseline in step 0 and compares relatively.

### 4.1 The code as it stands

| Fact                                                                                                                                                                                                                                                                               | Where                                                                                            |
| ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------ |
| `PlanFeedForReader` requires `publish`, `announceRefusal`, `setConnected`                                                                                                                                                                                                          | `modules/plan-feed/composition.ts:21-23`                                                         |
| `PlanWriterHost` requires `noteCommandIssued`, `setBusy`, `announceRefusal`                                                                                                                                                                                                        | `modules/plan-writer/contract.ts:50`, `:54`, `:56`                                               |
| `PlanFeedHost` (the feature's own host) is what `createPlanFeed` takes, and its suite builds it directly; it is **not** changed — only the composition's input is                                                                                                                  | `modules/plan-feed/contract.ts:126-145`, `plan-feed.feature.test.ts:72-101`                      |
| `usePlanReadState` holds 21 `useState`s — the twenty the feed fills plus `busy`                                                                                                                                                                                                    | `components/wbs/use-plan-read.ts:214-346`                                                        |
| `publishPlan` is the one writer of the twenty; it also settles the hover card, the drafts, and `treeReadProject`                                                                                                                                                                   | `use-plan-read.ts:532-631`                                                                       |
| every one of the twenty setters is used only through `publishPlan`: `wbs-table.tsx` destructures them at `:614-667` and passes them to `usePlanRead` at `:952-983`, and nothing else                                                                                               | `git grep -n "setWorkItems\|setChartRead\|…" 1f1264c1 -- apps/wbs/fe-01/src`                     |
| three writers of busy: the writer (`plan-writer.feature.ts:72`, `:138`), `stepStack` (`use-plan-read.ts:755`, `:791`), `usePlanDependencies` (`use-plan-dependencies.ts:124`, `:157`)                                                                                              | read                                                                                             |
| the three refusal callbacks close over the table's `pushToast`                                                                                                                                                                                                                     | `use-plan-read.ts:649-653`, `:704-706`, `:727-729`                                               |
| the roster is `useState` in `ProjectPage`, written only by the stream factory, never reset                                                                                                                                                                                         | `project-page.tsx:504-530`                                                                       |
| `sameSteps` is used only by `publishPlan`                                                                                                                                                                                                                                          | `git grep -n sameSteps 1f1264c1 -- apps/wbs/fe-01/src`: its definition, its call, a test comment |
| the table suites construct `WbsTable` with and without `projectId` changes on one mount (`plan-table.test.tsx:458`, `plan-filter.test.tsx:169`, `plan-layout.test.tsx:1318`), so a store per **project** would change what they see; a store per **mount** is what the states were | read                                                                                             |
| `fe-01` modules have no `module-index` block (only `preferences` has a README that says so), so adding a file to `plan-feed/` or `plan-writer/` owes no index entry                                                                                                                | `grep -l module-index apps/wbs/fe-01/src/modules/*/README.md`                                    |
| React **19.2.8**, fast-check **4.9.0**, Vitest **5.0.0**; `-t` is a **regular expression**, so a title with `+` is escaped in the proof records (`t2`)                                                                                                                             | `node_modules/*/package.json`; `t2` matched 0 tests unescaped, 1 escaped                         |
| `@typescript-eslint/no-unnecessary-condition` refuses an `=== undefined` check after `array[index]` here (no `noUncheckedIndexedAccess`), and `fc.Scheduler.waitAll` is deprecated (`no-deprecated`)                                                                               | each refused a first draft; the listings use `.at()` and `waitIdle()`                            |

### 4.2 The measured blast radius

`git grep -c "PlanFeedForReader\|PlanWriterHost\|planFeedForReader\|createPlanWriter\|noteCommandIssued" 1f1264c1 -- apps/wbs/fe-01/src`:
`use-plan-read.ts` 5, `plan-writer.feature.ts` 5, `plan-writer.test.ts` 7, `plan-feed/composition.ts`
3, `plan-writer/contract.ts` 3, and two JSDoc mentions (`plan-feed/contract.ts`,
`calendar-markers/contract.ts`). So the only test that constructs either changed type is
`plan-writer.test.ts` — its host fixture changes (section 6, slice 3 step 3 names the exact edit), no
assertion does.

Probes on the rehearsal, each a serial run of the twenty adopted files (the set f2 adopted the
runtime fixture in; section 6's `adopted.txt`):

| Tree                                  | Adopted set                         |
| ------------------------------------- | ----------------------------------- |
| base `1f1264c1`                       | 20 files, 1214 tests, exit 0, 350 s |
| after slice 3 (ports and busy wired)  | see section 9.3                     |
| after slice 4 (the snapshot selected) | see section 9.3                     |
| after slice 5 (presence)              | see section 9.3 — one more test     |

### 4.3 Planner observations on the base, not stop conditions

- Sandbox node suite (the README's command): 45 files, 674 tests. Preferences suite: 4 files, 39
  tests. Strict OpenSpec: `{"items":114,"passed":114,"failed":0}`.
- The focused module set this packet runs in several slices (`src/modules/plan-writer`,
  `src/modules/plan-feed`, `project-page.test.tsx`, `app-router.test.tsx`): 5 files, 102 tests.
- The adopted set takes about six minutes serially; every slice that runs it says so, and preamble
  rule 19 applies — poll the log, it is still running.

## 5. File plan

| File (under `apps/wbs/fe-01/` unless it starts with `openspec/`)                      | Slice | Create/modify | Responsibility                                                               |
| ------------------------------------------------------------------------------------- | ----- | ------------- | ---------------------------------------------------------------------------- |
| `openspec/changes/adopt-frontend-lifetimes/specs/adopt-frontend-lifetimes/spec.md`    | 1–5   | modify        | the requirement (slice 1), then one scenario per slice, each before its code |
| `openspec/changes/adopt-frontend-lifetimes/verify.md`                                 | all   | modify        | one fresh entry per slice, appended                                          |
| `src/modules/channel.ts`, `channel.model.test.ts`                                     | 1     | **create**    | section 3.1                                                                  |
| `src/modules/plan-writer/busy-store.ts`, `busy-store.model.test.ts`                   | 1     | **create**    | section 3.2                                                                  |
| `vitest.node-suites.ts`                                                               | 1, 2  | modify        | list the four DOM-free model tests                                           |
| `src/modules/plan-feed/delivered-plan-store.ts`, `delivered-plan-store.model.test.ts` | 2     | **create**    | section 3.3                                                                  |
| `src/modules/plan-feed/presence-store.ts`, `presence-store.model.test.ts`             | 2     | **create**    | section 3.4                                                                  |
| `src/modules/plan-writer/contract.ts`, `plan-writer.feature.ts`                       | 3     | modify        | `PlanWriterHost` takes `busy`, `commandsIssued`, `refusals`                  |
| `src/modules/plan-writer/plan-writer.test.ts`                                         | 3     | modify        | the host fixture (named edit) and two new examples                           |
| `src/modules/plan-feed/composition.ts`                                                | 3, 4  | modify        | `refusals` (slice 3); `plan` replaces `publish` and `setConnected` (slice 4) |
| `src/components/wbs/use-channel-listener.ts`, `.test.tsx`                             | 3     | **create**    | section 3.5, first table                                                     |
| `src/components/wbs/use-plan-read.ts`                                                 | 3, 4  | modify        | the ports and busy (slice 3); the delivered plan and `settle` (slice 4)      |
| `src/components/wbs/wbs-table.tsx`                                                    | 3, 4  | modify        | pass the ports (slice 3); drop the twenty setters (slice 4)                  |
| `src/components/wbs/use-plan-dependencies.ts`                                         | 3     | modify        | `busy: BusyWrites` instead of `setBusy`                                      |
| `src/components/wbs/use-snapshot-changes.ts`, `.test.tsx`                             | 4     | **create**    | section 3.5, second table                                                    |
| `src/components/wbs/project-page.tsx`, `project-page.test.tsx`                        | 5     | modify        | presence from a store; one new example                                       |
| `src/modules/plan-feed/README.md`, `src/modules/plan-writer/README.md`                | 5     | modify        | name the new files and what they own                                         |
| `openspec/changes/adopt-frontend-lifetimes/tasks.md`                                  | 5     | modify        | task 8 ticked, with a dated note                                             |

Nothing else. No `calendar-markers` file, no `plan-feed.feature.ts` or `contract.ts`, no
`project.json`, no `bun.lock`, no `package.json`.

### Why the slices are cut where they are

A test file that imports a module that does not exist yet stops compiling, and the commit hook lints
test files under `strictTypeChecked`; so each slice lands its tests and the implementation together,
with the tests applied **first** and a real red observed in between (slices 1–4). Slice 5's new test
characterises behaviour the page already has — it passes on the unchanged page, so slice 5 has **no
red**, and its teeth are the two faults `q1` and `q2`. Every file a later slice patches receives its
`Proof:` comments only in the last slice that patches it (section 8's opening says how that is
arranged).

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
bash "$plan_checks/reviewed-checkout.sh" "$reviewed" 4.9.0
```

**0b. Two helpers and the patches**, written into `$TMPDIR` so that every later block — each its own
shell — can use them.

```sh
set -euo pipefail
cp docs/superpowers/plans/checks/{run-check,expect-status}.sh "$TMPDIR/"
printf '%s\n' vitest > "$TMPDIR/check-summary"
packet=docs/superpowers/plans/2026-09-21-batch-6/050-7-g-project-prerequisites.md
test -f "$packet"
mkdir -p "$TMPDIR/patches" "$TMPDIR/mutations"
bash "$(dirname -- "$packet")/read-frontend-plan-patches.sh" "$packet" "$TMPDIR" patches
count=$(find "$TMPDIR/patches" -name '*.diff' | wc -l)
echo "patches=$count"
test "$count" -eq 17
bash "$(dirname -- "$packet")/read-frontend-plan-patches.sh" "$packet" "$TMPDIR" mutations
count=$(find "$TMPDIR/mutations" -name '*.diff' | wc -l)
echo "mutations=$count"
test "$count" -eq 43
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
```

Expected: `patches=17` and `mutations=43`, exit 0, and `adopted.txt` holding twenty paths.
**Applying section 7.N** below always means exactly this, never a hand edit:

```sh
set -euo pipefail
git apply --check "$TMPDIR/patches/NN.diff"
git apply "$TMPDIR/patches/NN.diff"
```

`--check` and the apply are separate commands on purpose: joined with `&&` under `set -e`, a failed
check would not stop the shell (section 9.1 records the rehearsal of that). `git apply` without
`--index` writes only the working tree, which the read-only `.git` allows.

**0c. The baselines every slice records**, before any edit. The slice's own extra baselines follow in
its step 1.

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
what the slice itself adds, never an absolute. Rehearsed values are given beside each expectation
for orientation only. (Rehearsed step-0 values per slice are in section 9.3.)

In the sandbox the executor never runs `wbs-fe-01:test`, `wbs-fe-01:test:unit`, `wbs-fe-01:build`,
`wbs-fe-01:e2e` or `tool-devsync:test`; section 9.4 gives each to the planner with its expected
relative delta.

### Slice 1 — the channel and the busy store, each with its model test

Owns (7 paths): `spec.md`, `verify.md`, `vitest.node-suites.ts`, and four new files:
`src/modules/channel.ts`, `src/modules/channel.model.test.ts`,
`src/modules/plan-writer/busy-store.ts`, `src/modules/plan-writer/busy-store.model.test.ts`.

- [ ] 1. Step 0. This slice has no extra baseline: its two suites do not exist yet.
- [ ] 2. **The contract first (R4).** Apply section 7.1 (the new requirement and its first two
      scenarios) and rerun the strict block. Expected: exit 0, `passed` equal to step 0's number
      (items are counted per document, not per requirement; rehearsed 114 → 114).
- [ ] 3. Apply section 7.2, the two model tests, with nothing to test yet. **Red checkpoint:**

  ```sh
  set -euo pipefail
  bash "$TMPDIR/run-check.sh" s1-red-typecheck env NX_DAEMON=false bunx nx run wbs-fe-01:typecheck
  cd apps/wbs/fe-01
  bash "$TMPDIR/run-check.sh" s1-red-vitest env TZ=UTC bunx vitest run \
    src/modules/channel.model.test.ts src/modules/plan-writer/busy-store.model.test.ts
  bash "$TMPDIR/expect-status.sh" s1-red-typecheck 1
  bash "$TMPDIR/expect-status.sh" s1-red-vitest 1
  ```

  Expected, and rehearsed exactly: typecheck `status=1`, `Found 3 errors in 2 files.`,

  ```text
  apps/wbs/fe-01/src/modules/channel.model.test.ts:4:45 - error TS2307: Cannot find module './channel' or its corresponding type declarations.
  apps/wbs/fe-01/src/modules/channel.model.test.ts:136:48 - error TS7006: Parameter 'event' implicitly has an 'any' type.
  apps/wbs/fe-01/src/modules/plan-writer/busy-store.model.test.ts:4:39 - error TS2307: Cannot find module './busy-store' or its corresponding type declarations.
  ```

  and Vitest `status=1`, `Test Files 2 failed (2)`, `Tests no tests`, on
  `Failed to resolve import "./channel"` and `Failed to resolve import "./busy-store"`.

- [ ] 4. Apply section 7.3: `channel.ts`, `busy-store.ts`, and the two lines in
      `vitest.node-suites.ts`.
- [ ] 5. **Green checkpoint.**

  ```sh
  set -euo pipefail
  bash "$TMPDIR/run-check.sh" s1-green-typecheck env NX_DAEMON=false bunx nx run wbs-fe-01:typecheck
  cd apps/wbs/fe-01
  bash "$TMPDIR/run-check.sh" s1-green-models env TZ=UTC bunx vitest run --no-file-parallelism \
    --maxWorkers=1 src/modules/channel.model.test.ts src/modules/plan-writer/busy-store.model.test.ts
  bash "$TMPDIR/run-check.sh" s1-green-tiers env TZ=UTC bunx vitest run src/test-tiers.test.ts
  bash "$TMPDIR/run-check.sh" s1-green-sandbox bunx vitest run --config vitest.node.config.ts \
    --exclude playwright-config.test.ts --exclude src/components/wbs/short-date.test.ts
  for check in s1-green-typecheck s1-green-models s1-green-tiers s1-green-sandbox; do
    bash "$TMPDIR/expect-status.sh" "$check" 0
  done
  ```

  Expected `status=0` everywhere: the two models `Test Files 2 passed (2)`, `Tests 2 passed (2)`
  (each about a second); tiers 5 tests; sandbox = step 0 **+ 2 files, + 2 tests** (rehearsed
  45·674 → 47·676).

- [ ] 6. Durable lint, from the repository root:

  ```sh
  set -euo pipefail
  bash "$TMPDIR/run-check.sh" s1-lint env NX_DAEMON=false bunx nx run wbs-fe-01:lint
  bash "$TMPDIR/expect-status.sh" s1-lint 0
  ```

  An autofixable import-order or Prettier finding is fixed with `bunx eslint --fix <file>`, not
  reported as a stop (preamble rule 17).

- [ ] 7. The ten proofs of section 8.1 (`c1`–`c6` on the channel, `b1`–`b4` on busy), with section
      8's procedure: every fault observed first, then the ten `Proof:` comments at the sites the
      table names.
- [ ] 8. Rerun the two models (`s1-final-models`) and the preferences and sandbox suites (step 0c's
      commands, `s1-final-*`). Expected: models 2 tests; preferences unchanged; sandbox as step 5.
- [ ] 9. Append this slice's `verify.md` entry (shape below), then owned-file Prettier over the seven
      paths, `--write` then `--check`, then rerun the strict OpenSpec block — **after** the evidence
      edit, so the document it just changed is what was checked.
- [ ] 10. Hand over:

  ```sh
  set -euo pipefail
  git status --porcelain --untracked-files=all | tee "$TMPDIR/evidence/status-after.txt"
  ```

  Expected: exactly the seven owned paths — ` M` for `spec.md`, `verify.md` and
  `vitest.node-suites.ts`, and `??` for the four new files — and nothing else.

Planner commit subject: `feat(frontend): add the project channel and busy store with their model tests`.

### Slice 2 — the delivered plan and presence stores, each with its model test

Owns (7 paths): `spec.md`, `verify.md`, `vitest.node-suites.ts`, and four new files:
`src/modules/plan-feed/delivered-plan-store.ts`, `delivered-plan-store.model.test.ts`,
`presence-store.ts`, `presence-store.model.test.ts` (all under `src/modules/plan-feed/`).

- [ ] 1. Step 0. No extra baseline.
- [ ] 2. **The contract first.** Apply section 7.4 (the scenario "A publication that says nothing
      new changes nothing") and rerun the strict block: exit 0, `passed` unchanged.
- [ ] 3. Apply section 7.5, the two model tests. **Red checkpoint:**

  ```sh
  set -euo pipefail
  bash "$TMPDIR/run-check.sh" s2-red-typecheck env NX_DAEMON=false bunx nx run wbs-fe-01:typecheck
  cd apps/wbs/fe-01
  bash "$TMPDIR/run-check.sh" s2-red-vitest env TZ=UTC bunx vitest run \
    src/modules/plan-feed/delivered-plan-store.model.test.ts \
    src/modules/plan-feed/presence-store.model.test.ts
  bash "$TMPDIR/expect-status.sh" s2-red-typecheck 1
  bash "$TMPDIR/expect-status.sh" s2-red-vitest 1
  ```

  Expected, and rehearsed exactly: typecheck `status=1`, `Found 2 errors in 2 files.`,

  ```text
  apps/wbs/fe-01/src/modules/plan-feed/delivered-plan-store.model.test.ts:13:8 - error TS2307: Cannot find module './delivered-plan-store' or its corresponding type declarations.
  apps/wbs/fe-01/src/modules/plan-feed/presence-store.model.test.ts:4:67 - error TS2307: Cannot find module './presence-store' or its corresponding type declarations.
  ```

  and Vitest `status=1`, `Test Files 2 failed (2)`, `Tests no tests`, on
  `Failed to resolve import "./delivered-plan-store"` and `Failed to resolve import "./presence-store"`.

- [ ] 4. Apply section 7.6: the two stores and the two lines in `vitest.node-suites.ts`.
- [ ] 5. **Green checkpoint:** slice 1 step 5's block with `s2-` names and these two model files.
      Expected `status=0` everywhere: models `Tests 2 passed (2)` (the delivered plan about 2 s);
      tiers 5; sandbox = step 0 **+ 2 files, + 2 tests** (rehearsed 47·676 → 49·678).
- [ ] 6. Durable lint (`s2-lint`), expected `status=0`.
- [ ] 7. The nine proofs of section 8.2 (`d1`–`d5`, `r1`–`r4`); comments afterwards, at the named
      sites.
- [ ] 8. Rerun the two models and the preferences and sandbox suites (`s2-final-*`): unchanged from
      step 5.
- [ ] 9. `verify.md` entry, owned-file Prettier over the seven paths, the strict OpenSpec block.
- [ ] 10. Hand over. Expected exactly ` M` for `spec.md`, `verify.md`, `vitest.node-suites.ts`, and
      `??` for the four new files.

Planner commit subject:
`feat(frontend): add the delivered plan and presence stores with their model tests`.

### Slice 3 — commands, refusals and busy through the project's ports

Owns (11 paths): `spec.md`, `verify.md`, `src/modules/plan-writer/contract.ts`,
`src/modules/plan-writer/plan-writer.feature.ts`, `src/modules/plan-writer/plan-writer.test.ts`,
`src/modules/plan-feed/composition.ts`, `src/components/wbs/use-plan-read.ts`,
`src/components/wbs/wbs-table.tsx`, `src/components/wbs/use-plan-dependencies.ts`, and two new files:
`src/components/wbs/use-channel-listener.ts`, `src/components/wbs/use-channel-listener.test.tsx`.

- [ ] 1. Step 0, then:

  ```sh
  set -euo pipefail
  cd apps/wbs/fe-01
  bash "$TMPDIR/run-check.sh" s3-base-writer env TZ=UTC bunx vitest run \
    src/modules/plan-writer/plan-writer.test.ts
  # shellcheck disable=SC2046 # the list is twenty fixed paths without spaces
  bash "$TMPDIR/run-check.sh" s3-base-adopted env TZ=UTC bunx vitest run \
    --no-file-parallelism --maxWorkers=1 $(cat "$TMPDIR/adopted.txt")
  ```

  Expected `status=0` for both. Rehearsed: writer 2 tests; adopted 20 files, 1214 tests (about six
  minutes — the run outlives a tool wait; poll the log, it is still running).

- [ ] 2. **The contract first.** Apply section 7.7 (the scenario "The writer and the feed announce
      through the project's ports") and rerun the strict block: exit 0, `passed` unchanged.
- [ ] 3. Apply section 7.8: the new `use-channel-listener.test.tsx` and `plan-writer.test.ts`. That
      patch contains the **one edit this packet makes to an existing test**, named here so it is not
      mistaken for drift: the two `PlanWriterHost` literals in `plan-writer.test.ts` (in
      `recordingHost` and in `refuses a completed gesture whose feed owner was replaced under it`)
      replace `noteCommandIssued`, `setBusy` and `announceRefusal` with `busy` (`raise` pushes
      `true`, `lower` pushes `false` onto the same `busyChanges`), `commandsIssued` and `refusals`
      (`publish` pushes onto the same `refusals`). No `expect` line changes. **Red checkpoint:**

  ```sh
  set -euo pipefail
  bash "$TMPDIR/run-check.sh" s3-red-typecheck env NX_DAEMON=false bunx nx run wbs-fe-01:typecheck
  cd apps/wbs/fe-01
  bash "$TMPDIR/run-check.sh" s3-red-vitest env TZ=UTC bunx vitest run \
    src/modules/plan-writer/plan-writer.test.ts src/components/wbs/use-channel-listener.test.tsx
  bash "$TMPDIR/expect-status.sh" s3-red-typecheck 1
  bash "$TMPDIR/expect-status.sh" s3-red-vitest 1
  ```

  Expected, and rehearsed exactly: typecheck `status=1`, `Found 6 errors in 2 files.`,

  ```text
  apps/wbs/fe-01/src/components/wbs/use-channel-listener.test.tsx:7:36 - error TS2307: Cannot find module './use-channel-listener' or its corresponding type declarations.
  apps/wbs/fe-01/src/modules/plan-writer/plan-writer.test.ts:52:7 - error TS2353: Object literal may only specify known properties, and 'busy' does not exist in type 'PlanWriterHost'.
  apps/wbs/fe-01/src/modules/plan-writer/plan-writer.test.ts:57:29 - error TS7006: Parameter 'refusal' implicitly has an 'any' type.
  apps/wbs/fe-01/src/modules/plan-writer/plan-writer.test.ts:92:7 - error TS2353: Object literal may only specify known properties, and 'busy' does not exist in type 'PlanWriterHost'.
  apps/wbs/fe-01/src/modules/plan-writer/plan-writer.test.ts:114:7 - error TS2561: Object literal may only specify known properties, but 'commandsIssued' does not exist in type 'PlanWriterHost'. Did you mean to write 'noteCommandIssued'?
  apps/wbs/fe-01/src/modules/plan-writer/plan-writer.test.ts:134:7 - error TS2353: Object literal may only specify known properties, and 'busy' does not exist in type 'PlanWriterHost'.
  ```

  and Vitest `status=1`, `Test Files 2 failed (2)`, `Tests 4 failed (4)`: every writer test —
  the two existing and the two new — on `TypeError: noteCommandIssued is not a function`, and the
  listener file on `Failed to resolve import "./use-channel-listener"`.

- [ ] 4. Apply section 7.9, one multi-file patch: `contract.ts`, `plan-writer.feature.ts`,
      `composition.ts`, `use-channel-listener.ts`, `use-plan-read.ts`, `wbs-table.tsx`,
      `use-plan-dependencies.ts`.
- [ ] 5. **Green checkpoint.**

  ```sh
  set -euo pipefail
  bash "$TMPDIR/run-check.sh" s3-green-typecheck env NX_DAEMON=false bunx nx run wbs-fe-01:typecheck
  cd apps/wbs/fe-01
  bash "$TMPDIR/run-check.sh" s3-green-focused env TZ=UTC bunx vitest run --no-file-parallelism \
    --maxWorkers=1 src/modules/plan-writer/plan-writer.test.ts \
    src/components/wbs/use-channel-listener.test.tsx
  # shellcheck disable=SC2046
  bash "$TMPDIR/run-check.sh" s3-green-adopted env TZ=UTC bunx vitest run \
    --no-file-parallelism --maxWorkers=1 $(cat "$TMPDIR/adopted.txt")
  bash "$TMPDIR/run-check.sh" s3-green-sandbox bunx vitest run --config vitest.node.config.ts \
    --exclude playwright-config.test.ts --exclude src/components/wbs/short-date.test.ts
  for check in s3-green-typecheck s3-green-focused s3-green-adopted s3-green-sandbox; do
    bash "$TMPDIR/expect-status.sh" "$check" 0
  done
  ```

  Expected `status=0` everywhere: focused `Test Files 2 passed (2)`, `Tests 9 passed (9)` (writer
  = step 1's number **+ 2**, listener 5); adopted **unchanged** from step 1 (rehearsed 1214 → 1214)
  — the move is behaviour-neutral; sandbox = step 0 **+ 0 files, + 2 tests** (rehearsed 49·678 →
  49·680: the writer suite is a node suite).

- [ ] 6. Durable lint (`s3-lint`), expected `status=0`.
- [ ] 7. The seven proofs of section 8.3 (`l1`–`l5` on the listener hook, `w1`–`w2` on the writer);
      comments afterwards, at the named sites. The ports' production-path proofs in
      `use-plan-read.ts` and `composition.ts` are **not** this slice's: slice 4 patches those files
      again, so they run in slices 4 and 5 (section 8's opening).
- [ ] 8. Rerun the focused pair and the preferences and sandbox suites (`s3-final-*`): unchanged from
      step 5.
- [ ] 9. `verify.md` entry, owned-file Prettier over the eleven paths, the strict OpenSpec block.
- [ ] 10. Hand over. Expected exactly nine ` M` paths (`spec.md`, `verify.md`, `contract.ts`,
      `plan-writer.feature.ts`, `plan-writer.test.ts`, `composition.ts`, `use-plan-read.ts`,
      `wbs-table.tsx`, `use-plan-dependencies.ts`) and `??` for `use-channel-listener.ts` and
      `use-channel-listener.test.tsx`.

Planner commit subject:
`feat(frontend): announce commands and refusals and hold busy through project ports`.

### Slice 4 — the table selects the delivered plan

Owns (7 paths): `spec.md`, `verify.md`, `src/modules/plan-feed/composition.ts`,
`src/components/wbs/use-plan-read.ts`, `src/components/wbs/wbs-table.tsx`, and two new files:
`src/components/wbs/use-snapshot-changes.ts`, `src/components/wbs/use-snapshot-changes.test.tsx`.

- [ ] 1. Step 0, then the adopted set (`s4-base-adopted`, slice 3 step 1's command). Expected
      `status=0`; rehearsed 1214.
- [ ] 2. **The contract first.** Apply section 7.10 (the scenario "The table selects the delivered
      plan and settles what changed") and rerun the strict block: exit 0, `passed` unchanged.
- [ ] 3. Apply section 7.11, the new hook test. **Red checkpoint:** typecheck (`s4-red-typecheck`) and
      Vitest on `src/components/wbs/use-snapshot-changes.test.tsx` (`s4-red-vitest`), both expected
      `status=1`. Rehearsed exactly: `Found 1 error in apps/wbs/fe-01/src/components/wbs/use-snapshot-changes.test.tsx:8`,

  ```text
  apps/wbs/fe-01/src/components/wbs/use-snapshot-changes.test.tsx:8:36 - error TS2307: Cannot find module './use-snapshot-changes' or its corresponding type declarations.
  ```

  and `Test Files 1 failed (1)`, `Tests no tests`, on `Failed to resolve import "./use-snapshot-changes"`.

- [ ] 4. Apply section 7.12, one multi-file patch: `use-snapshot-changes.ts`, `use-plan-read.ts`,
      `wbs-table.tsx`, `composition.ts`.
- [ ] 5. **Green checkpoint:** typecheck (`s4-green-typecheck`); the hook file (`s4-green-hook`); the
      adopted set (`s4-green-adopted`); the sandbox suite (`s4-green-sandbox`); each with slice 3
      step 5's form. Expected `status=0` everywhere: hook `Tests 6 passed (6)`; adopted
      **unchanged** from step 1 (rehearsed 1214 → 1214); sandbox unchanged from step 0 (49·680).
- [ ] 6. Durable lint (`s4-lint`), expected `status=0`.
- [ ] 7. The eleven proofs of section 8.4 (`u1`–`u5` on the hook, `s1`–`s5` and `f1` on the table's
      production path); every fault first, then the comments at the named sites.
- [ ] 8. Rerun the hook file and the preferences and sandbox suites (`s4-final-*`): unchanged from
      step 5.
- [ ] 9. `verify.md` entry, owned-file Prettier over the seven paths, the strict OpenSpec block.
- [ ] 10. Hand over. Expected exactly five ` M` paths (`spec.md`, `verify.md`, `composition.ts`,
      `use-plan-read.ts`, `wbs-table.tsx`) and `??` for the two new hook files.

Planner commit subject:
`feat(frontend): select the delivered plan from its store instead of twenty setters`.

### Slice 5 — presence from a store, the ports' production-path proofs, and task 8

Owns (8 paths): `spec.md`, `verify.md`, `tasks.md`, `src/components/wbs/project-page.tsx`,
`src/components/wbs/project-page.test.tsx`, `src/modules/plan-feed/README.md`,
`src/modules/plan-writer/README.md`, and `src/components/wbs/use-plan-read.ts` — for its four
`Proof:` comments only (section 8.5, `t1`–`t3` and `m1`).

- [ ] 1. Step 0, then the page and the router that renders it (`s5-base-page`,
      `TZ=UTC bunx vitest run --no-file-parallelism --maxWorkers=1 src/components/wbs/project-page.test.tsx src/app-router.test.tsx`)
      and the adopted set (`s5-base-adopted`). Expected `status=0`; rehearsed 2 files, 77 tests;
      adopted 1214.
- [ ] 2. **The contract first.** Apply section 7.13 (the scenario "The header selects presence from a
      store") and rerun the strict block: exit 0, `passed` unchanged.
- [ ] 3. Apply section 7.14, the new page example. **No red, by design:** it characterises what the
      page already does, so run it now and expect it to **pass** on the unchanged page — the check
      that it asserts real behaviour is its two faults, `q1` and `q2`:

  ```sh
  set -euo pipefail
  bash "$TMPDIR/run-check.sh" s5-before-typecheck env NX_DAEMON=false bunx nx run wbs-fe-01:typecheck
  cd apps/wbs/fe-01
  bash "$TMPDIR/run-check.sh" s5-before-page env TZ=UTC bunx vitest run \
    src/components/wbs/project-page.test.tsx
  bash "$TMPDIR/expect-status.sh" s5-before-typecheck 0
  bash "$TMPDIR/expect-status.sh" s5-before-page 0
  ```

  Expected: both `status=0`; the page file at its own step-1 number **+ 1** (rehearsed 72 → 73). Step 1
  runs two files together, so read the page file's own number from Vitest's per-file line in
  `s5-base-page.log` (`✓ src/components/wbs/project-page.test.tsx (72 tests)`), not the total.

- [ ] 4. Apply sections 7.15 (`project-page.tsx`), 7.16 (the two module READMEs) and 7.17
      (`tasks.md`), then date the note by observation, never by copying a date from this packet:

  ```sh
  set -euo pipefail
  tasks=openspec/changes/adopt-frontend-lifetimes/tasks.md
  test -f "$tasks"
  test "$(grep -c '<observed-date>' "$tasks")" -eq 1
  observed=$(date -u +%F)
  sed -i "s/<observed-date>/$observed/" "$tasks"
  grep -n "observed $observed:" "$tasks"
  if grep -n '<observed-date>' "$tasks"; then echo "placeholder left" >&2; exit 1; else rc=$?; test "$rc" -eq 1; fi
  ```

  Expected: one line printed, exit 0; task 8's box is `[x]`.

- [ ] 5. **Green checkpoint:** typecheck (`s5-green-typecheck`), the page and router pair
      (`s5-green-page`), the adopted set (`s5-green-adopted`), the sandbox suite (`s5-green-sandbox`),
      and the repository-wide format check:

  ```sh
  set -euo pipefail
  bash "$TMPDIR/run-check.sh" s5-format env NX_DAEMON=false bunx nx format:check --all
  bash "$TMPDIR/expect-status.sh" s5-format 0
  ```

  Expected `status=0` everywhere: page and router = step 1's **+ 1** (rehearsed 77 → 78); adopted
  = step 1's **+ 1** (rehearsed 1214 → 1215 — `project-page.test.tsx` is in the set); sandbox
  unchanged (49·680).

- [ ] 6. Durable lint (`s5-lint`), expected `status=0`.
- [ ] 7. The six proofs of section 8.5 (`t1`–`t3` and `m1` on the table's ports, `q1`–`q2` on the
      page); every fault first, then the comments at the named sites — four in `use-plan-read.ts`,
      which is why that file is in this slice's ownership, Prettier and hand-over lists.
- [ ] 8. Rerun the page pair and the preferences and sandbox suites (`s5-final-*`): unchanged from
      step 5.
- [ ] 9. `verify.md` entry. Then owned-file Prettier over the eight paths, `nx format:check --all`
      again (`s5-format-after`), and the strict OpenSpec block — all after the evidence edit.
      Never a repository-wide format **write**.
- [ ] 10. Hand over. Expected exactly eight ` M` paths: `spec.md`, `verify.md`, `tasks.md`,
      `project-page.tsx`, `project-page.test.tsx`, the two READMEs, `use-plan-read.ts`.

Planner commit subject:
`refactor(frontend): hand the header presence from a store and close task 8`.

### Verification record entries

Each slice appends one entry to `openspec/changes/adopt-frontend-lifetimes/verify.md`, headed
`## Packet 050.7g, slice N — <what the slice did>`, containing only its own observations: the attempt
id and starting hash; step 0's baselines as numbers; every command's status; the red checkpoint's own
diagnostics (or, for slice 5, the passing characterisation); the green counts; every proof of that
slice with its observed message (and, for the model faults, seed, run number and shrunk
counterexample); and what stayed **pending planner verification** — `wbs-fe-01:test`,
`wbs-fe-01:test:unit`, `wbs-fe-01:build`, `wbs-fe-01:e2e`, `tool-devsync:test` and the host gate.
Evidence references are basenames relative to that attempt's evidence directory, never absolute
paths. Do not read, quote or restate an earlier entry.

### Dispatch

One attempt per slice, from the reviewed packet, with no network. The base of slice 1 is the planning
lineage that contains packet f2's last slice `1f1264c162baddc250bb391557ad38ae5fa982de` **and** this
packet — main after f2's PR merged with this packet's branch, or this packet's planning head. If that
base is later than `1f1264c1`, section 9.1's script is rerun on it with `git archive <base>` first; the
`index` lines in the diffs are informational (`git apply` without `--index` or `--3way` ignores them).
This block holds the only absolute paths in this document.

```sh
# Slice 1, from the reviewed base.
/home/df/wd/puni/puni-plan/exec/run-executor.sh \
  050-7-g-project-prerequisites 1 <reviewed-base-sha> \
  --batch batch-6 \
  --require-ancestor 1f1264c162baddc250bb391557ad38ae5fa982de \
  --slice-note 'reviewed base <reviewed-base-sha>' \
  --preserve evidence

# Slices 2 to 5, each into the same clone once the previous slice is reviewed
# and committed; N is the slice, P the previous slice's planner commit.
/home/df/wd/puni/puni-plan/exec/run-executor.sh \
  050-7-g-project-prerequisites N P \
  --batch batch-6 \
  --require-ancestor 1f1264c162baddc250bb391557ad38ae5fa982de \
  --resume --require-ancestor P \
  --slice-note 'reviewed base P' \
  --preserve evidence
```

No `--seed`: no slice reads another attempt's evidence. No `--network`: nothing reaches a host.
`--slice-note` is load-bearing: it is the only channel by which the reviewed SHA reaches the executor
without passing through the clone, and step 0a reads it.

## 7. The code

[Patch fixtures](050-7-g-project-prerequisites-patches.tar.gz) supply sections 7 and 8. Step 0b replaces
each named patch on a retry.

Seventeen patches, in slice order; step 0b extracts them as `01.diff` … `17.diff` in this order,
and section 9.1 records the script that applies all seventeen to a copy of the base, with its output.
Each heading names the slice and the step that applies it. None carries a new `Proof:` comment: the
five `Proof:` comments inside 7.9 and 7.12 are existing ones moving with their expression (section
3.6).

### 7.1 `openspec/changes/adopt-frontend-lifetimes/specs/adopt-frontend-lifetimes/spec.md` — slice 1, the new requirement

`patches/01.diff`

### 7.2 `src/modules/channel.model.test.ts` and `src/modules/plan-writer/busy-store.model.test.ts` — slice 1, **new files**, the two model tests

`patches/02.diff`

### 7.3 `src/modules/channel.ts`, `src/modules/plan-writer/busy-store.ts` (**new**) and `vitest.node-suites.ts` — slice 1

`patches/03.diff`

### 7.4 `spec.md` — slice 2, the scenario for the record stores

`patches/04.diff`

### 7.5 `src/modules/plan-feed/delivered-plan-store.model.test.ts` and `presence-store.model.test.ts` — slice 2, **new files**

`patches/05.diff`

### 7.6 `src/modules/plan-feed/delivered-plan-store.ts`, `presence-store.ts` (**new**) and `vitest.node-suites.ts` — slice 2

`patches/06.diff`

### 7.7 `spec.md` — slice 3, the scenario for the ports

`patches/07.diff`

### 7.8 `src/modules/plan-writer/plan-writer.test.ts` (the named fixture edit and two examples) and `src/components/wbs/use-channel-listener.test.tsx` (**new**) — slice 3

`patches/08.diff`

### 7.9 `contract.ts`, `plan-writer.feature.ts`, `composition.ts`, `use-channel-listener.ts` (**new**), `use-plan-read.ts`, `wbs-table.tsx`, `use-plan-dependencies.ts` — slice 3

`patches/09.diff`

### 7.10 `spec.md` — slice 4, the scenario for the selected snapshot

`patches/10.diff`

### 7.11 `src/components/wbs/use-snapshot-changes.test.tsx` — slice 4, **new file**

`patches/11.diff`

### 7.12 `use-snapshot-changes.ts` (**new**), `use-plan-read.ts`, `wbs-table.tsx`, `composition.ts` — slice 4

`patches/12.diff`

### 7.13 `spec.md` — slice 5, the scenario for presence

`patches/13.diff`

### 7.14 `src/components/wbs/project-page.test.tsx` — slice 5, one new example

`patches/14.diff`

### 7.15 `src/components/wbs/project-page.tsx` — slice 5

`patches/15.diff`

### 7.16 `src/modules/plan-feed/README.md` and `src/modules/plan-writer/README.md` — slice 5

`patches/16.diff`

### 7.17 `openspec/changes/adopt-frontend-lifetimes/tasks.md` — slice 5, task 8 ticked

`patches/17.diff`

## 8. Proofs

Every fault below was injected for real in the planner's rehearsal on 2026-09-24, on that slice's own
committed tree (`s5`-group faults on the final tree): its named test watched failing, the file restored,
before the next fault. The executor repeats each one and writes the adjacent `Proof:` comment **only
after observing its own failure**, dated with its own observed date (`date -u +%F`) — never
2026-09-24, never before the observation. Each slice runs **all** of its faults first and writes its
comments afterwards, so every fault patch below still applies.

**Where the comments may go.** A comment is written only into a file no later slice's patch touches:
`use-plan-read.ts` and `composition.ts` are patched by slices 3 and 4, so none of slice 3's faults
sits in them — the ports' production-path faults run in slice 4 (`s1`–`s5`, `f1`) and slice 5 (`t1`–`t3`,
`m1`), when those files are final. Slice 5's four faults in `use-plan-read.ts` are rehearsed against
the file **without** slice 4's comments; their patches still apply after slice 4's comments are in,
because every slice-4 comment site (`treeFailureText`, `settle`) is more than twenty lines from every
slice-5 fault's context (the refusal and command listeners, the markers memo), and `git apply`
tolerates the line offset.

Select the slice and run its test filters before injecting faults. The check writes the verified records to `$TMPDIR/proofs.txt`.

```sh
packet=docs/superpowers/plans/2026-09-21-batch-6/050-7-g-project-prerequisites.md
section=8.1 # this slice's subsection: 8.1 for slice 1 … 8.5 for slice 5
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
the first fault whose named test passes (`test "$status" -eq 1`), **after** that file has been
restored and compared — then preamble rule 20 applies: re-read the table, redo that fault once by
hand, and stop if it still passes. Every command inside reads `/dev/null`, so nothing it runs can
consume the records the loop is reading. Extra failing tests are recorded, not a stop.

**The comment** names the injected fault and the observed failure, as a `//` line comment directly
above the line the table names, for example:

```ts
// Proof: on <observed date>, iterating the live subscription set here failed `delivers exactly
// what the model says, under generated interleavings` after 5 runs on `who heard 1, in what order`.
```

Two faults that share a site share one comment block, one sentence each. Where an existing `Proof:`
comment already sits at the site (`w2`, `s1`, `s5`, `t1`), the new sentence is added below it as its
own `// Proof:` line; the existing lines are not edited.

**For the model faults**, the run number, the shrunk counterexample and the `Caused by` line the
table quotes (it may be the second: the first can be the teardown aggregate, as in `r2`) are the
evidence; they are seed-pinned (`seed: 20260924`, `numRuns: 300`, fast-check 4.9.0) and were
identical in two rehearsal runs. A different run number or counterexample means the generator, seed
or command set differs from what was reviewed: record it, and stop only if the named test **passes**.

### 8.1 Slice 1 — the channel and busy (`src/modules/channel.ts`, `src/modules/plan-writer/busy-store.ts`)

The records for `$TMPDIR/proofs.txt`:

```text
c1
apps/wbs/fe-01/src/modules/channel.ts
src/modules/channel.model.test.ts
delivers exactly what the model says, under generated interleavings
c2
apps/wbs/fe-01/src/modules/channel.ts
src/modules/channel.model.test.ts
delivers exactly what the model says, under generated interleavings
c3
apps/wbs/fe-01/src/modules/channel.ts
src/modules/channel.model.test.ts
delivers exactly what the model says, under generated interleavings
c4
apps/wbs/fe-01/src/modules/channel.ts
src/modules/channel.model.test.ts
delivers exactly what the model says, under generated interleavings
c5
apps/wbs/fe-01/src/modules/channel.ts
src/modules/channel.model.test.ts
delivers exactly what the model says, under generated interleavings
c6
apps/wbs/fe-01/src/modules/channel.ts
src/modules/channel.model.test.ts
delivers exactly what the model says, under generated interleavings
b1
apps/wbs/fe-01/src/modules/plan-writer/busy-store.ts
src/modules/plan-writer/busy-store.model.test.ts
holds the last value raised or lowered, and says so once per change
b2
apps/wbs/fe-01/src/modules/plan-writer/busy-store.ts
src/modules/plan-writer/busy-store.model.test.ts
holds the last value raised or lowered, and says so once per change
b3
apps/wbs/fe-01/src/modules/plan-writer/busy-store.ts
src/modules/plan-writer/busy-store.model.test.ts
holds the last value raised or lowered, and says so once per change
b4
apps/wbs/fe-01/src/modules/plan-writer/busy-store.ts
src/modules/plan-writer/busy-store.model.test.ts
holds the last value raised or lowered, and says so once per change
```

Every fault fails the slice's model test, `Tests 1 failed (1)`, exit 1. Run, counterexample (⏎ marks the line break fast-check prints) and the innermost cause, as rehearsed:

| Id   | Fault                                                                          | Run | Counterexample, shrunk                                                                                                                                                        | Innermost cause                                                                                                                                                     | Comment above                                                                              |
| ---- | ------------------------------------------------------------------------------ | --- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------ |
| `c1` | recipients are the live set, not a copy taken when the event's delivery starts | 5   | ``[schedulerFor()`⏎-> [task${1}] promise::publish 1 resolved`,subscribe(join),publishLater(1) /*replayPath="BBf:F"*/]``, shrunk 5 times                                       | `Error: teardown refused: AssertionError: who heard 1, in what order: expected [ { listener: +0, event: 1 }, …(1) ] to deeply equal [ { listener: +0, event: 1 } ]` | `const recipients = [...subscriptions];`                                                   |
| `c2` | a listener unsubscribed before its turn is still called                        | 16  | ``[schedulerFor()`⏎-> [task${1}] promise::publish 1 resolved`,subscribe(dropNewest),publishLater(1),subscribe(record),settle /*replayPath="AAAAABGBS:VF"*/]``, shrunk 4 times | `AssertionError: publish(1) threw with no failing listener: expected AssertionError: listener 1 heard 1 after … { …(4) } to be null`                                | `if (!subscriptions.has(recipient)) continue;`                                             |
| `c3` | a publication from inside a listener is delivered at once, nested              | 17  | ``[schedulerFor()`⏎-> [task${1}] promise::publish 1 resolved`,publishLater(1),subscribe(echo),settle /*replayPath="CGC:F"*/]``, shrunk 1 time                                 | `AssertionError: listener 0 was entered re-entrantly: expected 2 to be 1`                                                                                           | `if (delivering) return;`                                                                  |
| `c4` | listener failures are collected and never rethrown                             | 5   | ``[schedulerFor()`⏎-> [task${1}] promise::publish 1 resolved`,subscribe(fail),publishLater(1) /*replayPath="BBf:F"*/]``, shrunk 5 times                                       | `Error: teardown refused: AssertionError: publish(1) did not rethrow the one failure by identity: expected null to be Error: listener 0 refused 1`                  | `if (failures.length === 1) throw failures[0];`                                            |
| `c5` | the first listener failure stops delivery to the rest                          | 5   | ``[schedulerFor()`⏎-> [task${1}] promise::publish 1 resolved`,subscribe(fail),subscribe(join),publishLater(1) /*replayPath="BBe:F"*/]``, shrunk 4 times                       | `Error: teardown refused: AssertionError: who heard 1, in what order: expected [ { listener: +0, event: 1 } ] to deeply equal [ { listener: +0, event: 1 }, …(1) ]` | `failures.push(failure);`                                                                  |
| `c6` | several listener failures rethrow only the first                               | 5   | ``[schedulerFor()`⏎-> [task${1}] promise::publish 1 resolved`,subscribe(fail),subscribe(fail),publishLater(1) /*replayPath="BBi:F"*/]``, shrunk 5 times                       | `Error: teardown refused: AssertionError: publish(1) did not aggregate its failures: expected Error: listener 0 refused 1 to be an instance of AggregateError`      | `if (failures.length > 1) throw new AggregateError(failures, 'channel listeners failed');` |
| `b1` | a raise or lower that changes nothing still tells every listener               | 1   | ``[schedulerFor()`⏎`,lower /*replayPath="AN:B"*/]``, shrunk 0 times                                                                                                           | `AssertionError: lower: changes heard by the listener that never leaves: expected 1 to be +0`                                                                       | `if (next === busy) return;`                                                               |
| `b2` | listeners are told before the value changes                                    | 1   | ``[schedulerFor()`⏎`,raise /*replayPath="DKA:F"*/]``, shrunk 1 time                                                                                                           | `AssertionError: raise: the last value the sentinel read: expected false to be true`                                                                                | `busy = next;`                                                                             |
| `b3` | `lower` does nothing                                                           | 1   | ``[schedulerFor()`⏎`,raise,lower /*replayPath="EJE:F"*/]``, shrunk 2 times                                                                                                    | `AssertionError: lower: busy: expected true to be false`                                                                                                            | `become(false);` inside `lower`                                                            |
| `b4` | `raise` toggles instead of raising                                             | 2   | ``[schedulerFor()`⏎-> [task${1}] promise::gesture 0 ends resolved`,gesture,raise /*replayPath="ACLB:K"*/]``, shrunk 1 time                                                    | `AssertionError: raise: busy: expected false to be true`                                                                                                            | `become(true);` inside `raise`                                                             |

#### Proof c1 — recipients are the live set, not a copy taken when the event's delivery starts

`mutations/c1.diff`

#### Proof c2 — a listener unsubscribed before its turn is still called

`mutations/c2.diff`

#### Proof c3 — a publication from inside a listener is delivered at once, nested

`mutations/c3.diff`

#### Proof c4 — listener failures are collected and never rethrown

`mutations/c4.diff`

#### Proof c5 — the first listener failure stops delivery to the rest

`mutations/c5.diff`

#### Proof c6 — several listener failures rethrow only the first

`mutations/c6.diff`

#### Proof b1 — a raise or lower that changes nothing still tells every listener

`mutations/b1.diff`

#### Proof b2 — listeners are told before the value changes

`mutations/b2.diff`

#### Proof b3 — `lower` does nothing

`mutations/b3.diff`

#### Proof b4 — `raise` toggles instead of raising

`mutations/b4.diff`

### 8.2 Slice 2 — the delivered plan and presence (`src/modules/plan-feed/`)

The records for `$TMPDIR/proofs.txt`:

```text
d1
apps/wbs/fe-01/src/modules/plan-feed/delivered-plan-store.ts
src/modules/plan-feed/delivered-plan-store.model.test.ts
folds every publication exactly as the model does, and changes only when it must
d2
apps/wbs/fe-01/src/modules/plan-feed/delivered-plan-store.ts
src/modules/plan-feed/delivered-plan-store.model.test.ts
folds every publication exactly as the model does, and changes only when it must
d3
apps/wbs/fe-01/src/modules/plan-feed/delivered-plan-store.ts
src/modules/plan-feed/delivered-plan-store.model.test.ts
folds every publication exactly as the model does, and changes only when it must
d4
apps/wbs/fe-01/src/modules/plan-feed/delivered-plan-store.ts
src/modules/plan-feed/delivered-plan-store.model.test.ts
folds every publication exactly as the model does, and changes only when it must
d5
apps/wbs/fe-01/src/modules/plan-feed/delivered-plan-store.ts
src/modules/plan-feed/delivered-plan-store.model.test.ts
folds every publication exactly as the model does, and changes only when it must
r1
apps/wbs/fe-01/src/modules/plan-feed/presence-store.ts
src/modules/plan-feed/presence-store.model.test.ts
shows exactly the last frame and connection, and changes only when they do
r2
apps/wbs/fe-01/src/modules/plan-feed/presence-store.ts
src/modules/plan-feed/presence-store.model.test.ts
shows exactly the last frame and connection, and changes only when they do
r3
apps/wbs/fe-01/src/modules/plan-feed/presence-store.ts
src/modules/plan-feed/presence-store.model.test.ts
shows exactly the last frame and connection, and changes only when they do
r4
apps/wbs/fe-01/src/modules/plan-feed/presence-store.ts
src/modules/plan-feed/presence-store.model.test.ts
shows exactly the last frame and connection, and changes only when they do
```

Every fault fails the slice's model test, `Tests 1 failed (1)`, exit 1. Run, counterexample (⏎ marks the line break fast-check prints) and the innermost cause, as rehearsed:

| Id   | Fault                                                            | Run | Counterexample, shrunk                                                                                                                                                                                                                                                                                              | Innermost cause                                                                                             | Comment above                                                             |
| ---- | ---------------------------------------------------------------- | --- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------- |
| `d1` | a step list equal to the one held replaces it anyway             | 1   | ``[schedulerFor()`⏎`,redeliver /*replayPath="AN:B"*/]``, shrunk 0 times                                                                                                                                                                                                                                             | `AssertionError: redeliver: a new snapshot exactly when something changed: expected true to be false`       | the `sameSteps(current.steps, delivery.steps)` conjunct                   |
| `d2` | a null tree ("unchanged") clears the held tree                   | 1   | ``[schedulerFor()`⏎-> [task${1}] promise::read 0 lands resolved`,deliverLater({"stale":[],"failure":null,"directory":null,"tree":0,"steps":null,"markers":null}),settle,deliverNow({"stale":[],"failure":null,"directory":null,"tree":null,"steps":null,"markers":null}) /*replayPath="IFp:F"*/]``, shrunk 13 times | `AssertionError: deliverNow: a new snapshot exactly when something changed: expected true to be false`      | `const tree = delivery.tree ?? current.tree;`                             |
| `d3` | listeners are told before the snapshot is replaced               | 1   | ``[schedulerFor()`⏎-> [task${1}] promise::read 0 lands resolved`,deliverLater({"stale":[],"failure":null,"directory":null,"tree":null,"steps":null,"markers":0}),subscribe(read),settle /*replayPath="GHq:F"*/]``, shrunk 14 times                                                                                  | `AssertionError: listener 0: markers: expected [] to be []`                                                 | `current = next;` inside `replace`                                        |
| `d4` | the tree failure is compared by its wrapper, not its cause       | 5   | ``[schedulerFor()`⏎`,reportConnection(false),subscribe(relay {"stale":[],"failure":0,"directory":null,"tree":null,"steps":null,"markers":null}),reportConnection(true),redeliver /*replayPath="MCx:F"*/]``, shrunk 10 times                                                                                         | `AssertionError: redeliver: a new snapshot exactly when something changed: expected true to be false`       | the `current.treeFailure.cause === delivery.treeFailure.cause` comparison |
| `d5` | the delivered step array is kept instead of the store's own copy | 1   | ``[schedulerFor()`⏎-> [task${1}] promise::read 0 lands resolved`,deliverLater({"stale":[],"failure":null,"directory":null,"tree":null,"steps":["Dev"],"markers":null}),settle /*replayPath="CLL:F"*/]``, shrunk 6 times                                                                                             | `AssertionError: deliverLater #0: steps are not the store’s own: expected true to be false`                 | `: [...delivery.steps];`                                                  |
| `r1` | a frame with the list already held is a change                   | 1   | ``[schedulerFor()`⏎`,users(["lee"]),users(["lee"]) /*replayPath="NAAABCF:VB"*/]``, shrunk 3 times                                                                                                                                                                                                                   | `AssertionError: users(["lee"]): a new snapshot exactly when something changed: expected true to be false`  | `if (users === current.users) return;`                                    |
| `r2` | a frame arriving while disconnected is dropped                   | 1   | ``[schedulerFor()`⏎-> [task${1}] promise::users([]) resolved`,later users([]),settle /*replayPath="CLD:F"*/]``, shrunk 2 times                                                                                                                                                                                      | `AssertionError: later users([]): a new snapshot exactly when something changed: expected false to be true` | the same line as `r1`                                                     |
| `r3` | listeners are told before the snapshot is replaced               | 1   | ``[schedulerFor()`⏎-> [task${1}] promise::users([]) resolved`,subscribe(read),later users([]),settle /*replayPath="CLF:F"*/]``, shrunk 2 times                                                                                                                                                                      | `AssertionError: listener 0: users: expected [] to be []`                                                   | `current = next;` inside `replace`                                        |
| `r4` | a connection change also clears the list                         | 1   | ``[schedulerFor()`⏎`,connection(true) /*replayPath="DKA:F"*/]``, shrunk 1 time                                                                                                                                                                                                                                      | `AssertionError: connection(true): users: expected [] to be []`                                             | `replace({ ...current, connected });`                                     |

#### Proof d1 — a step list equal to the one held replaces it anyway

`mutations/d1.diff`

#### Proof d2 — a null tree ("unchanged") clears the held tree

`mutations/d2.diff`

#### Proof d3 — listeners are told before the snapshot is replaced

`mutations/d3.diff`

#### Proof d4 — the tree failure is compared by its wrapper, not its cause

`mutations/d4.diff`

#### Proof d5 — the delivered step array is kept instead of the store's own copy

`mutations/d5.diff`

#### Proof r1 — a frame with the list already held is a change

`mutations/r1.diff`

#### Proof r2 — a frame arriving while disconnected is dropped

`mutations/r2.diff`

#### Proof r3 — listeners are told before the snapshot is replaced

`mutations/r3.diff`

#### Proof r4 — a connection change also clears the list

`mutations/r4.diff`

### 8.3 Slice 3 — the listener hook and the writer

The records for `$TMPDIR/proofs.txt`:

```text
l1
apps/wbs/fe-01/src/components/wbs/use-channel-listener.ts
src/components/wbs/use-channel-listener.test.tsx
hears an event a child publishes from its own mount effect
l2
apps/wbs/fe-01/src/components/wbs/use-channel-listener.ts
src/components/wbs/use-channel-listener.test.tsx
calls the listener of the latest render and never a superseded one
l3
apps/wbs/fe-01/src/components/wbs/use-channel-listener.ts
src/components/wbs/use-channel-listener.test.tsx
follows a channel replaced while it stays mounted, and leaves the old one
l4
apps/wbs/fe-01/src/components/wbs/use-channel-listener.ts
src/components/wbs/use-channel-listener.test.tsx
hears nothing once it is unmounted, and a publication then throws nothing
l5
apps/wbs/fe-01/src/components/wbs/use-channel-listener.ts
src/components/wbs/use-channel-listener.test.tsx
lets a listener’s own failure reach the publisher by identity
w1
apps/wbs/fe-01/src/modules/plan-writer/plan-writer.feature.ts
src/modules/plan-writer/plan-writer.test.ts
says a command was issued before it sends anything
w2
apps/wbs/fe-01/src/modules/plan-writer/plan-writer.feature.ts
src/modules/plan-writer/plan-writer.test.ts
leaves the project busy when its reader left before the answer arrived
```

| Id   | Fault                                                            | Suite › test                                                                                                  | Observed (`Tests` line)                                                                                                           | Comment above                                                                   |
| ---- | ---------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------- |
| `l1` | the subscription moves to a passive `useEffect`                  | `use-channel-listener.test.tsx` › `hears an event a child publishes from its own mount effect`                | `expected [] to deeply equal [ 'first read refused' ]`; `1 failed \| 4 skipped (5)`                                               | the second `useLayoutEffect(` (the subscription)                                |
| `l2` | the ref of the latest listener is never updated                  | `use-channel-listener.test.tsx` › `calls the listener of the latest render and never a superseded one`        | `expected [ 'after the re-render' ] to deeply equal []`; `1 failed \| 4 skipped (5)`                                              | the first `useLayoutEffect(` (the ref write)                                    |
| `l3` | the subscription does not follow the channel (`[]` dependencies) | `use-channel-listener.test.tsx` › `follows a channel replaced while it stays mounted, and leaves the old one` | `expected [ 'from the replaced channel' ] to deeply equal [ 'from the replacement' ]`; `1 failed \| 4 skipped (5)`                | `[channel],`                                                                    |
| `l4` | the subscription is never left (its unsubscribe dropped)         | `use-channel-listener.test.tsx` › `hears nothing once it is unmounted, and a publication then throws nothing` | `expected [ 'after the unmount' ] to deeply equal []`; `1 failed \| 4 skipped (5)`                                                | `channel.subscribe((event) => {`                                                |
| `l5` | the listener's failure is swallowed                              | `use-channel-listener.test.tsx` › `lets a listener’s own failure reach the publisher by identity`             | `expected null to be Error: the toast stack is gone`; `1 failed \| 4 skipped (5)`                                                 | `latest.current(event);`                                                        |
| `w1` | the command is announced after the request is sent               | `plan-writer.test.ts` › `says a command was issued before it sends anything`                                  | `expected [ 'request sent', 'command issued' ] to deeply equal [ 'command issued', 'request sent' ]`; `1 failed \| 3 skipped (4)` | `commandsIssued.publish(undefined);`                                            |
| `w2` | busy lowered even after the reader left                          | `plan-writer.test.ts` › `leaves the project busy when its reader left before the answer arrived`              | `expected false to be true`; `1 failed \| 3 skipped (4)`                                                                          | `if (isActiveReader()) busy.lower();` — below the existing `Proof:` lines there |

#### Proof l1 — the subscription moves to a passive `useEffect`

`mutations/l1.diff`

#### Proof l2 — the ref of the latest listener is never updated

`mutations/l2.diff`

#### Proof l3 — the subscription does not follow the channel (`[]` dependencies)

`mutations/l3.diff`

#### Proof l4 — the subscription is never left (its unsubscribe dropped)

`mutations/l4.diff`

#### Proof l5 — the listener's failure is swallowed

`mutations/l5.diff`

#### Proof w1 — the command is announced after the request is sent

`mutations/w1.diff`

#### Proof w2 — busy lowered even after the reader left

`mutations/w2.diff`

### 8.4 Slice 4 — the snapshot hook and the table's production path

The records for `$TMPDIR/proofs.txt`:

```text
u1
apps/wbs/fe-01/src/components/wbs/use-snapshot-changes.ts
src/components/wbs/use-snapshot-changes.test.tsx
catches up with a change made between its render and its subscription
u2
apps/wbs/fe-01/src/components/wbs/use-snapshot-changes.ts
src/components/wbs/use-snapshot-changes.test.tsx
hands on nothing when told of a change that left the snapshot as it was
u3
apps/wbs/fe-01/src/components/wbs/use-snapshot-changes.ts
src/components/wbs/use-snapshot-changes.test.tsx
calls the callback of the latest render and never a superseded one
u4
apps/wbs/fe-01/src/components/wbs/use-snapshot-changes.ts
src/components/wbs/use-snapshot-changes.test.tsx
follows a store replaced while it stays mounted, and leaves the old one
u5
apps/wbs/fe-01/src/components/wbs/use-snapshot-changes.ts
src/components/wbs/use-snapshot-changes.test.tsx
hands on nothing once it is unmounted
s1
apps/wbs/fe-01/src/components/wbs/use-plan-read.ts
src/components/wbs/plan-cells.test.tsx
closes the card when a peer moves the row it is anchored to
s2
apps/wbs/fe-01/src/components/wbs/use-plan-read.ts
src/components/wbs/plan-read-and-write.test.tsx
drops a half-typed figure for a step that has gone
s3
apps/wbs/fe-01/src/components/wbs/use-plan-read.ts
src/components/wbs/plan-layout.test.tsx
offers the reset only while there is a width to reset
s4
apps/wbs/fe-01/src/modules/plan-feed/composition.ts
src/components/wbs/plan-read-and-write.test.tsx
says so while the connection is down
s5
apps/wbs/fe-01/src/components/wbs/use-plan-read.ts
src/components/wbs/plan-read-and-write.test.tsx
keeps the installed plan and names an unavailable peer refetch
f1
apps/wbs/fe-01/src/modules/plan-feed/composition.ts
src/components/wbs/plan-read-and-write.test.tsx
names an unavailable optimizer and offers no export before a plan is installed
```

| Id   | Fault                                                          | Suite › test                                                                                                      | Observed (`Tests` line)                                                                                                                | Comment above                                                                      |
| ---- | -------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------- |
| `u1` | no catch-up when a subscription starts                         | `use-snapshot-changes.test.tsx` › `catches up with a change made between its render and its subscription`         | `expected [] to deeply equal [ [ 5, +0 ] ]`; `1 failed \| 5 skipped (6)`                                                               | `catchUp();` (the call after `subscribe`)                                          |
| `u2` | an unchanged snapshot is handed on again                       | `use-snapshot-changes.test.tsx` › `hands on nothing when told of a change that left the snapshot as it was`       | `expected [ [ +0, +0 ], [ +0, +0 ] ] to deeply equal []`; `1 failed \| 5 skipped (6)`                                                  | `if (next === previous) return;`                                                   |
| `u3` | the ref of the latest callback is never updated                | `use-snapshot-changes.test.tsx` › `calls the callback of the latest render and never a superseded one`            | `expected [ 1 ] to deeply equal []`; `1 failed \| 5 skipped (6)`                                                                       | the first `useLayoutEffect(` (the ref write)                                       |
| `u4` | the subscription does not follow the store (`[]` dependencies) | `use-snapshot-changes.test.tsx` › `follows a store replaced while it stays mounted, and leaves the old one`       | `expected [ [ 1, +0 ] ] to deeply equal [ [ 7, +0 ], [ 8, 7 ] ]`; `1 failed \| 5 skipped (6)`                                          | `}, [store]);`                                                                     |
| `u5` | the subscription is never left                                 | `use-snapshot-changes.test.tsx` › `hands on nothing once it is unmounted`                                         | `expected [ 1 ] to deeply equal []`; `1 failed \| 5 skipped (6)`                                                                       | `return unsubscribe;`                                                              |
| `s1` | the hover card is no longer settled against a new tree         | `plan-cells.test.tsx` › `closes the card when a peer moves the row it is anchored to`                             | `expected <div role="tooltip" …(2)>…(2)</div> to be null`; `1 failed \| 125 skipped (126)`                                             | `rowPlacements.current = placements;` in `settle` — below the moved `Proof:` lines |
| `s2` | the drafts are no longer settled against new steps             | `plan-read-and-write.test.tsx` › `drops a half-typed figure for a step that has gone`                             | `expected [ '010' ] to deeply equal []`; `1 failed \| 87 skipped (88)`                                                                 | `if (next.steps !== previous.steps) settleAgainstSteps(next.steps);`               |
| `s3` | whose tree it is is no longer recorded                         | `plan-layout.test.tsx` › `offers the reset only while there is a width to reset`                                  | `Unable to find an accessible element with the role "button" and name "Reset layout"`; `1 failed \| 77 skipped (78)`                   | `treeReadProject.current = projectId;` in `settle`                                 |
| `s4` | the feed's connection reports go nowhere                       | `plan-read-and-write.test.tsx` › `says so while the connection is down`                                           | `Unable to find an accessible element with the role "status"`; `1 failed \| 87 skipped (88)`                                           | `setConnected: plan.reportConnection,` in `composition.ts`                         |
| `s5` | the failure's words are never built                            | `plan-read-and-write.test.tsx` › `keeps the installed plan and names an unavailable peer refetch`                 | `expected 'This plan may be out of date — the la…' to contain 'Optimized scheduling is unavailable i…'`; `1 failed \| 87 skipped (88)` | the `treeFailureText` memo's function — below the moved `Proof:` lines             |
| `f1` | the feed's refusals go nowhere                                 | `plan-read-and-write.test.tsx` › `names an unavailable optimizer and offers no export before a plan is installed` | `expected [] to include 'Optimized scheduling is unavailable i…'`; `1 failed \| 87 skipped (88)`                                       | `announceRefusal: refusals.publish,` in `composition.ts`                           |

#### Proof u1 — no catch-up when a subscription starts

`mutations/u1.diff`

#### Proof u2 — an unchanged snapshot is handed on again

`mutations/u2.diff`

#### Proof u3 — the ref of the latest callback is never updated

`mutations/u3.diff`

#### Proof u4 — the subscription does not follow the store (`[]` dependencies)

`mutations/u4.diff`

#### Proof u5 — the subscription is never left

`mutations/u5.diff`

#### Proof s1 — the hover card is no longer settled against a new tree

`mutations/s1.diff`

#### Proof s2 — the drafts are no longer settled against new steps

`mutations/s2.diff`

#### Proof s3 — whose tree it is is no longer recorded

`mutations/s3.diff`

#### Proof s4 — the feed's connection reports go nowhere

`mutations/s4.diff`

#### Proof s5 — the failure's words are never built

`mutations/s5.diff`

#### Proof f1 — the feed's refusals go nowhere

`mutations/f1.diff`

### 8.5 Slice 5 — the table's ports and the page's presence

The records for `$TMPDIR/proofs.txt`:

```text
t1
apps/wbs/fe-01/src/components/wbs/use-plan-read.ts
src/components/wbs/plan-read-and-write.test.tsx
names an unavailable optimizer and offers no export before a plan is installed
t2
apps/wbs/fe-01/src/components/wbs/use-plan-read.ts
src/components/wbs/plan-keyboard.test.tsx
Cmd\+Enter on the last row makes one and lands in it
t3
apps/wbs/fe-01/src/components/wbs/use-plan-read.ts
src/components/wbs/plan-read-and-write.test.tsx
says a refused rename in a toast, and puts nothing above the table
m1
apps/wbs/fe-01/src/components/wbs/use-plan-read.ts
src/components/wbs/plan-chart-seam.test.tsx
rereads a marker refused because a peer already deleted it
q1
apps/wbs/fe-01/src/components/wbs/project-page.tsx
src/components/wbs/project-page.test.tsx
hands the presence slot who the project’s stream says is here, and its connection
q2
apps/wbs/fe-01/src/components/wbs/project-page.tsx
src/components/wbs/project-page.test.tsx
hands the presence slot who the project’s stream says is here, and its connection
```

| Id   | Fault                                                          | Suite › test                                                                                                      | Observed (`Tests` line)                                                                                                                                                           | Comment above                                                                    |
| ---- | -------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------- |
| `t1` | a cause becomes its bare `String`, not a sentence              | `plan-read-and-write.test.tsx` › `names an unavailable optimizer and offers no export before a plan is installed` | `expected [ Array(1) ] to include 'Optimized scheduling is unavailable i…'`; `1 failed \| 87 skipped (88)`                                                                        | the listener's `text:` line — below the moved `Proof:` lines                     |
| `t2` | the command listener no longer tells the focus intent          | `plan-keyboard.test.tsx` › `Cmd+Enter on the last row makes one and lands in it`                                  | `expected <textarea …(6)></textarea> to be <textarea …(6)></textarea>` — the focus stayed on the old row; `1 failed \| 95 skipped (96)`                                           | `focusIntent.current.commandIssued();`                                           |
| `t3` | the writer's refusals (the ones with a sentence) are not said  | `plan-read-and-write.test.tsx` › `says a refused rename in a toast, and puts nothing above the table`             | `expected [] to deeply equal [ Array(1) ]`; `1 failed \| 87 skipped (88)`                                                                                                         | `pushToast({` in the refusal listener                                            |
| `m1` | the markers' refusals go nowhere                               | `plan-chart-seam.test.tsx` › `rereads a marker refused because a peer already deleted it`                         | `the given combination of arguments (undefined and string) is invalid for this assertion` — there is no toast whose text could contain `no longer`; `1 failed \| 22 skipped (23)` | `announceRefusal: refusals.publish,` in the `markers` memo of `use-plan-read.ts` |
| `q1` | presence frames are not reported to the store                  | `project-page.test.tsx` › `hands the presence slot who the project’s stream says is here, and its connection`     | `expected { users: [], connected: false } to deeply equal { users: [ 'kat', 'lee' ], …(1) }`; `1 failed \| 72 skipped (73)`                                                       | `onPresence: projectPresence.reportUsers,`                                       |
| `q2` | the connection is reported to the table only, not to the store | `project-page.test.tsx` › `hands the presence slot who the project’s stream says is here, and its connection`     | `expected { users: [ 'kat', 'lee' ], …(1) } to deeply equal { users: [ 'kat', 'lee' ], …(1) }` — `connected` stayed `false`; `1 failed \| 72 skipped (73)`                        | `projectPresence.reportConnection(connected);`                                   |

#### Proof t1 — a cause becomes its bare `String`, not a sentence

`mutations/t1.diff`

#### Proof t2 — the command listener no longer tells the focus intent

`mutations/t2.diff`

#### Proof t3 — the writer's refusals (the ones with a sentence) are not said

`mutations/t3.diff`

#### Proof m1 — the markers' refusals go nowhere

`mutations/m1.diff`

#### Proof q1 — presence frames are not reported to the store

`mutations/q1.diff`

#### Proof q2 — the connection is reported to the table only, not to the store

`mutations/q2.diff`

## 9. Verification

### 9.1 Every fenced diff applies, extracted from this document, in slice order

The original rehearsal read diff fences from the packet. This replay reads the same fixture bytes.
Apply the code patches in slice order, then check every fault patch against the resulting tree.
The script below checks both; it was run after the final Prettier `--check` of this document.

```sh
set -euo pipefail
packet=docs/superpowers/plans/2026-09-21-batch-6/050-7-g-project-prerequisites.md
base=1f1264c162baddc250bb391557ad38ae5fa982de
work=$(mktemp -d "${TMPDIR:?}/extract-XXXXXX")
mkdir -p "$work/patches" "$work/mutations" "$work/tree"
bash "$(dirname -- "$packet")/read-frontend-plan-patches.sh" "$packet" "$work" patches
count=$(find "$work/patches" -name '*.diff' | wc -l)
echo "extracted=$count"
test "$count" -eq 17
bash "$(dirname -- "$packet")/read-frontend-plan-patches.sh" "$packet" "$work" mutations
count=$(find "$work/mutations" -name '*.diff' | wc -l)
echo "fault-patches=$count"
test "$count" -eq 43
# A real repository holding exactly the base tree, so --check has something to check against.
git archive "$base" | tar -x -C "$work/tree"
git -C "$work/tree" init -q
git -C "$work/tree" add -A
git -C "$work/tree" -c user.email=x@example.invalid -c user.name=x commit -qm base
# --check and apply are SEPARATE commands: joined with && under set -e, a failed
# check does not stop the shell and a later iteration can still reach the end.
for p in "$work"/patches/*.diff; do
  git -C "$work/tree" apply --check "$p"
  git -C "$work/tree" apply "$p"
done
echo "all 17 applied"
for m in "$work"/mutations/*.diff; do
  git -C "$work/tree" apply --check "$m"
done
echo "all 43 fault patches check against the result"
git -C "$work/tree" status --porcelain --untracked-files=all | wc -l
```

Observed on 2026-09-24, after the final Prettier `--check`:

```
extracted=17
fault-patches=43
all 17 applied
all 43 fault patches check against the result
26
```

`git apply --check` prints nothing on success, which is why the script's own `echo` lines are the
evidence and why both counts are asserted rather than printed: a run that extracted sixteen patches
would otherwise apply sixteen and still say it had applied them all. Prettier removes the single space
`git diff` writes on a blank context line inside these fences; `git apply` reads the empty line as a
blank context line, and the run above extracted every patch from the formatted document, so that is
exactly what it exercised. The last line is the number of paths the seventeen patches change against
the base: six in slice 1, four more in slice 2 (its spec and `vitest.node-suites.ts` are already
counted), nine more in slice 3, two in slice 4 and five in slice 5 — every owned path but `verify.md`,
which the executor writes. The applied tree was compared file by file with the rehearsal's final
commit: all twenty-six byte-identical except `tasks.md`, whose one `<observed-date>` slice 5 step 4
replaces.

**That success line is unreachable when a check fails, and that was rehearsed:** the context line
`export function createPlanWriter({` in 7.9 was rewritten to text the file does not contain, and both
loop forms were run on fresh base trees.

| Loop form                                                                | Observed on 2026-09-24                                                                                                                                                                   |
| ------------------------------------------------------------------------ | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `git apply --check "$p" && git apply "$p"`                               | printed `error: patch failed: apps/wbs/fe-01/src/modules/plan-writer/plan-writer.feature.ts:20` and three later files' errors, then `all 17 applied`, and **exited 0** — a false success |
| `git apply --check "$p"` then `git apply "$p"` on separate lines (above) | printed the first `error:` lines, **no** success line, and **exited 1**                                                                                                                  |

Every **intermediate** tree typechecks: `wbs-fe-01:typecheck` exit 0 on each of the five rehearsal
commits, before it was made. Exactly four trees do not: the red checkpoints of slices 1 to 4, each
after that slice's contract and test patches and before its implementation (section 6 gives each
one's diagnostics). A red is rebuilt only from the previous slice's tree plus that slice's test
patch, never by reverse-applying patches on a later tree: slice 4 rewrites `use-plan-read.ts` over
slice 3's version, so reverting slice 3's patch on the final tree does not apply.

### 9.2 The strict OpenSpec block, reproduced

```sh
set -euo pipefail
mkdir -p "$TMPDIR/evidence"
report=$(mktemp "$TMPDIR/evidence/openspec-validation.XXXXXX.json")
bash docs/superpowers/plans/checks/validate-openspec.sh "$report"
```

The rehearsal command guard refused `rm -f`.
Rehearsed on the base and after every slice: `{"items":114,"passed":114,"failed":0}` each time — the
new requirement and its five scenarios live in a document that already counted as one item.

### 9.3 Commands actually run, and what each reported

All on 2026-09-24, by this packet's author, on a rehearsal branch cut at `1f1264c1` where each slice
was laid down from exactly the files these patches produce and then committed **with the hooks on**
(lefthook's pre-commit and commit-msg hooks passed for all five commits), not inside an executor
sandbox. Each slice's red was rebuilt from the previous slice's commit plus that slice's test files
only; each fault was injected into the committed tree of the slice that owns it.

| Check                                              | Base `1f1264c1` | Slice 1                  | Slice 2                  | Slice 3                       | Slice 4                  | Slice 5                             |
| -------------------------------------------------- | --------------- | ------------------------ | ------------------------ | ----------------------------- | ------------------------ | ----------------------------------- |
| sandbox node suite (files·tests)                   | 45·674          | 47·676                   | 49·678                   | 49·680                        | 49·680                   | 49·680                              |
| preferences suite                                  | 4·39            | 4·39                     | 4·39                     | 4·39                          | 4·39                     | 4·39                                |
| focused set (plan-writer, plan-feed, page, router) | 5·102           | 6·103                    | 8·105                    | 8·107                         | 8·107                    | 8·108                               |
| adopted set, serial                                | 20·1214 (350 s) | —                        | —                        | 20·1214                       | 20·1214                  | 20·1215                             |
| zoned (Auckland)                                   | —               | —                        | —                        | 2·3                           | 2·3                      | 2·3                                 |
| red typecheck                                      | —               | exit 1, 3 errors         | exit 1, 2 errors         | exit 1, 6 errors              | exit 1, 1 error          | exit 0 (no red by design)           |
| red Vitest                                         | —               | `2 failed (2)`, no tests | `2 failed (2)`, no tests | `Tests 4 failed (4)`, 2 files | `1 failed (1)`, no tests | `73 passed (73)` — characterisation |
| typecheck on the slice's commit                    | 0               | 0                        | 0                        | 0                             | 0                        | 0                                   |
| faults observed failing, file restored             | —               | 10 of 10                 | 9 of 9                   | 7 of 7                        | 11 of 11                 | 6 of 6                              |
| strict OpenSpec                                    | 114 · 114 · 0   | 114 · 114 · 0            | 114 · 114 · 0            | 114 · 114 · 0                 | 114 · 114 · 0            | 114 · 114 · 0                       |

(`45·674` is 45 files, 674 tests.) On the final commit: `wbs-fe-01:lint` exit 0, `nx format:check
--all` exit 0, `wbs-fe-01:build` exit 0 (`✓ built in 883ms`). Every proof filter was run on the final
tree first and matched exactly one test — forty-three faults over twenty-six distinct patterns.

The forty-three faults were then run a **second** time through this document's own section 8 blocks —
the fault patches extracted from the formatted packet by section 9.1's script, the records extracted
per subsection, the filter check and the fault loop, all copied out of the packet — each subsection on
its slice's rehearsal commit (8.1 on slice 1's … 8.5 on slice 5's): every filter `1 matched`, every
fault `status=1` with its table's `Tests` line, every restore `cmp`-identical, every green rerun
`status=0`, and the working tree clean afterwards (`status-after=0` five times). The nineteen model
counterexamples — run number and replay path — came out byte-identical to the first run.

### 9.4 Planner-only, with the expected relative delta

The sandbox cannot run these: three tests in two files spawn `bun` from Node, there is no browser, a
build writes outside the attempt's lane, and devsync writes Git objects.

| Check                                                                                                                                                                                            | Expected, relative to the base                                                                                                                                                       | Planner's own rehearsal                                                                                       |
| ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------- |
| `NX_DAEMON=false env -u CLAUDECODE -u CLAUDE_CODE_ENTRYPOINT bunx nx run wbs-fe-01:test:unit`                                                                                                    | slice 1 **+ 2 files, + 2 tests**; slice 2 **+ 2, + 2**; slice 3 **+ 0, + 2**; slices 4 and 5 unchanged                                                                               | base 47 files, 697 tests; final commit 51 files, 703 tests; exit 0 both                                       |
| `NX_DAEMON=false env -u CLAUDECODE -u CLAUDE_CODE_ENTRYPOINT bunx nx run wbs-fe-01:test`                                                                                                         | UTC: slice 1 **+ 2 files, + 2**; slice 2 **+ 2, + 2**; slice 3 **+ 1, + 7**; slice 4 **+ 1, + 6**; slice 5 **+ 0, + 1**. Net **+ 6 files, + 18 tests**. Auckland zoned unchanged     | base UTC 132 files, 3029 tests, zoned 2 · 3; final commit UTC 138 files, 3047 tests, zoned 2 · 3; exit 0 both |
| `NX_DAEMON=false bunx nx run wbs-fe-01:build`                                                                                                                                                    | exit 0 after each slice                                                                                                                                                              | exit 0 on the final commit, `✓ built in 883ms`                                                                |
| `NX_DAEMON=false env -u CLAUDECODE -u AGENT bunx nx run tool-devsync:test --skip-nx-cache`, with the slice committed or staged                                                                   | unchanged; no project target, no module index block, and the new files are module sources, hooks and tests                                                                           | 366 pass, 0 fail, exit 0 on the final commit                                                                  |
| `CI=1 E2E_PORT_SHIFT=<a multiple of 300 clear of every live run, checked with ss -ltn> NX_DAEMON=false env -u CLAUDECODE -u CLAUDE_CODE_ENTRYPOINT -u AGENT bunx nx run wbs-fe-01:e2e -- <spec>` | exit 0, unchanged, after slices 3, 4 and 5 — every spec that edits a plan, since busy, refusals, focus and the whole delivered plan move; slices 1 and 2 wire nothing a browser sees | **Pending planner verification.** Not run in this rehearsal. The executor never launches a browser.           |
| the same target **unfiltered**, on its own shift, on the final integration commit                                                                                                                | exit 0. The batch README's "Integration verification" requires the whole frontend browser suite once a frontend change lands                                                         | **Pending planner verification.** Not run, not waived.                                                        |
| `bin/h2puni-gate.sh <sha>`                                                                                                                                                                       | exit 0 on the shared build host                                                                                                                                                      | **Not run**; reported as pending, never as passed.                                                            |

`env -u CLAUDECODE -u CLAUDE_CODE_ENTRYPOINT` is not decoration: `CLAUDECODE=1` changes Bun's test
output and fails thirteen unrelated tests in this repository.

### 9.5 What none of this proves

- No browser ran. The Chromium checks are the planner's and are pending, not waived.
- The model tests explore the stores and the channel, not React's scheduling; the hooks' timing is
  proved by one example per question (section 3.5), not by exploration.
- The coverage assertions prove the pinned runs reached each interleaving, not that the space is
  exhausted.
- Presence is not reset on a project switch (section 13, assumption 2); nothing here proves that is
  the right behaviour, only that it is today's.
- No store has a lifetime; a project runtime that retires them (task 10) needs its own record.

## 10. Stop conditions

Each is false on the real starting tree, checked on 2026-09-24.

1. Step 0a's status is not empty, or `base` differs from the slice note's SHA, or `fast-check` is not
   4.9.0. Stop: the clone is not the tree this packet was reviewed against, or the pinned
   counterexamples of sections 8.1 and 8.2 were recorded under another generator.
2. Step 0b extracts other than 17 patches or 43 fault patches. Stop: this document is not the one
   reviewed.
3. A patch fails `git apply --check`. Stop and report the exact error; never hand-edit a file into
   shape.
4. A baseline (step 0c or a slice's step 1) exits non-zero. Stop, except for the known cases in 11.
5. A red checkpoint shows **no** failure, or different diagnostics than section 6 names; or slice 5's
   characterisation (step 3) **fails**. Either means the tests did not land as written.
6. An adopted-set green run differs from its step-1 number by anything but the delta section 6 gives
   (0 in slices 3 and 4, + 1 in slice 5). Stop: a "behaviour-neutral" move changed behaviour.
7. A proof filter matches zero tests, or more than one. Stop.
8. A fault leaves its named test passing. Restore, re-read the table, redo once; if it still passes,
   stop — the check may not be where this packet says it is.
9. The strict OpenSpec block exits non-zero, or `passed` falls below step 0's number.
10. At hand-over, the status shows any path outside the slice's own list. Stop.
11. **Known, not this packet's:** `claims.db.test.ts` › `bounds terminal lock contention and retries
until a held write commits` failing; a single `Test timed out in 5000ms` in one of the twenty
    adopted files during a serial run on a loaded host; or a `DiBagCloseCancelledError`
    (`DI_BAG_CLOSE_TIMEOUT`) from the `live-application` fixture's own `afterEach` retirement. Record
    it, rerun **that file alone once**, and stop only if it fails again.
12. Anything asks for a `git` state change in the clone, a network call, a browser, or `--no-verify`.

## 11. Out of lane

- `modules/plan-feed/{contract,plan-feed.feature,plan-feed.resource}.ts` and their suites:
  `PlanFeedHost` does not change, and nothing in the feed's gates does.
- `modules/calendar-markers/*`: its call site in `use-plan-read.ts` changes; the module does not.
- `lib/project-stream.ts`, `live-editing.ts` (`FocusIntent`), `toasts.tsx`, `app-router.tsx`,
  `presence-panel.tsx`: read only.
- Every existing test file except `plan-writer.test.ts` (the named fixture edit, section 6 slice 3
  step 3) and `project-page.test.tsx` (one new example, no edit).
- `runtime/*`, `lib/remembered.ts`, the preferences module, `src/testing/*`: untouched.
- `project.json`, `vitest.config.ts`, `vitest.node.config.ts`, `vitest.zoned.config.ts`, `bun.lock`,
  `package.json`: untouched. No dependency is added, removed or bumped.

## 12. Hand-over to the next packet

- **Task 9 (the broad `ProjectApi` behind private repository ports)** is separable and needs nothing
  more from this packet. What it will find: `PlanFeedForReader` is now `{ projectId, api, subscribe,
isActiveReader, plan, refusals }` — `api` and the refresh owner's factory are its target; `PlanWriterHost`
  no longer carries anything React owns except the two reads `readRefreshOwner` / `isActiveReader`
  (closures over `feedRef` and the table's `activeProject`/`activeApi` refs) and `rereadResources`,
  which go when task 10 moves the feed's ownership; `stepStack` and `usePlanDependencies` still call
  `api.undo`/`redo`/`addDependency` directly, and the other command hooks still take `api`.
- **Task 10** builds, per selected project, what `openProjectPorts()` in `use-plan-read.ts` and
  `useState(createPresence)` in `project-page.tsx` build per mount today — the delivered plan, busy,
  the two channels, presence — and publishes their read halves through the project context. None has
  a lifetime to dispose of.
- **Task 11** decides whether presence resets on a project switch (it does not today, section 1) —
  a reader-visible choice with its own scenario.
- `useChannelListener` and `useSnapshotChanges` are general: a later service that announces events
  or wants per-change side effects uses them rather than a hook of its own.
- A **count-of-holds** busy rule (section 13, assumption 1) was designed and rehearsed green against
  the adopted set; it would change what a reader sees in two cases and needs its own OpenSpec change.

## 13. Assumptions recorded rather than asked

1. **Busy keeps its exact rule.** A count of holds — busy while any gesture is out, every gesture
   giving back only its own hold — was built first, passed its model test and the twenty adopted
   files, and removes the `isActiveReader()` guards. It was dropped: it changes what a reader sees
   when two gestures overlap (the progress cursor stays until the last one ends, where today the first
   to end clears it) and when a departed reader's gesture ends (busy clears then, where today it stays
   until the replacement's own gesture ends). The proposal promises no such change and the map asks
   that this ownership move, "do not weaken it". The rule stays in the gestures; the value and its
   telling move into the store.
2. **Presence is one store per page mount, not per project**, so a switch does not reset it — exactly
   as the `useState` it replaces. Resetting it is arguably right (the existing test's comment calls
   a stale list under a new project's name dishonest) but reader-visible, and task 11's.
3. **The stores are plain objects built by the mounts that owned the state**, through a lazy
   `useState` initializer. The map's warning about lazy initializers applies to services with
   disposal; these hold no resource, so StrictMode's discarded second initializer leaks nothing.
4. **One store per table mount, not per project id**, because the table suites rerender one mount
   with a new `projectId` (section 4.1) and see the previous project's rows until the new one's first
   delivery, as the `useState`s gave them. `treeReadProject` stays a ref set by `settle`, which is
   what keeps `hasSuccessfulTreeRead` false for a new `projectId` until its own tree lands.
5. **A channel rethrows listener failures after delivering to everyone**, rather than stopping at the
   first one or swallowing them (R5: nothing is dropped; the others are still told).
6. **Seed `20260924`, 300 runs, `size: 'max'`, at most 16 commands** for all four model tests: each
   finishes in one to three seconds and every coverage counter is non-zero. A future author who
   changes the commands, seed or version re-rehearses and re-pins.
7. **Serial runs for the multi-file suites** (`--no-file-parallelism --maxWorkers=1`), as the
   project's own `test` target runs them.
8. **`fc.scheduler()` without React's `act`** in the model tests: the stores and the channel have no
   React surface; the scheduler orders asynchronous producers and unsubscriptions.
9. **Five moved `Proof:` comments keep their text and dates** (section 3.6); the three whose checks
   can be broken at the new site are re-observed (`t1`, `s1`, `s5`) and get a dated sentence of their
   own beside the old one.

## 14. The brief, point by point

### 14.1 The non-negotiables of the commissioning brief

| Requirement                                                                                               | Where this packet meets it                                                                                                                           |
| --------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------- |
| project-owned plain stores for the plan snapshot, connection/roster and busy, with update rules           | §3.2–3.4, §7.3, §7.6; `PlanFeedForReader` and `PlanWriterHost` take no React setter (§3.6)                                                           |
| each store: state machine record, model test with its own oracle, scheduler, pinned seed and runs         | §3.1–3.4; four model tests (§7.2, §7.5), seed `20260924`, 300 runs, fast-check version asserted                                                      |
| at least four rehearsed sabotages per model test, shrunk counterexamples pasted                           | §8.1 (6 channel, 4 busy), §8.2 (5 delivered plan, 4 presence), each with run, counterexample and cause                                               |
| narrow ports for the command register and refusal publication; focus stays component-owned                | §3.1, §3.5, §3.6: `commandsIssued` and `refusals` channels; `FocusIntent` stays in the table                                                         |
| delivery through hooks, no catch-free path that can throw a lifecycle refusal into render or effect       | §3.5: no store or channel has a lifecycle; `useSyncExternalStore`, `useChannelListener`, `useSnapshotChanges`                                        |
| withdrawal between render and effect, superseded callbacks, replacement while mounted: example + mutation | §3.5 tables: `l1`–`l5`, `u1`–`u5`, each its own test and fault (§8.3, §8.4)                                                                          |
| existing stale-owner, busy, refusal, roster, focus behaviour preserved and cited; no assertion weakened   | §3.7; adopted set unchanged in slices 3 and 4 (1214 → 1214); the one fixture edit named (§6 slice 3 step 3)                                          |
| every fenced diff `git apply --check`s extracted in slice order; counts asserted; output pasted           | §9.1                                                                                                                                                 |
| intermediate trees typecheck; reds rebuilt from base + slice prefix                                       | §9.1 last paragraph; §6 red checkpoints                                                                                                              |
| fresh, relative counts; empty status at step 0; owned-path hand-over                                      | §6 step 0a–0c; every expectation is "step 0's number ± the slice's own"; §6 hand-over lists                                                          |
| real `sh`, `set -euo pipefail`, conditional status capture, durable wrappers, serial multi-file Vitest    | §6 `run-check.sh`, `expect-status.sh`; §8 procedure; every multi-file run serial                                                                     |
| exact proof filters, typographic apostrophes, checked to match exactly one; no `Proof:` in listings       | §8 filter block (the `+` escaped in `t2`); §7 carries only moved comments (§3.6)                                                                     |
| executor dates by observation; no private absolute paths except launcher lines; R2 names                  | §8 opening; slice 5 step 4; the Dispatch block is the only one                                                                                       |
| no `any`/`!`/unchecked casts without a boundary comment                                                   | none added outside tests; the tests use `!` nowhere and cast nothing                                                                                 |
| teardown: cleanup before awaited retirement, `try/finally`, identity-tracked rejections                   | hook tests' `afterEach(cleanup)`; every model test drains the scheduler in teardown and **reports** every teardown failure beside the property's own |
| task 8 ticked with a dated note; `verify.md` per slice                                                    | §7.17 and slice 5 step 4; §6 "Verification record entries"                                                                                           |

### 14.2 The batch-6 addendum's twenty points

| Point                       | Assessment                                                                                                                                                                           |
| --------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| 1. Reproduced red           | Met for slices 1–4: compiler and runtime reds rebuilt from base + slice prefix, diagnostics pasted (§6). Slice 5 has none by design and says so; its teeth are `q1`, `q2`.           |
| 2. Typecheck and lint       | Met: both native per slice, exit 0 on each rehearsed commit, every slice committed with lefthook on (§9.3).                                                                          |
| 3. Path counts              | Met: each hand-over lists the slice's exact paths, including the Proof-only `use-plan-read.ts` in slice 5; the planner's own commits add only this document.                         |
| 4. Failure-visible commands | Met: every check records its own status and `expect-status.sh` asserts it.                                                                                                           |
| 5. HEAD-reading tests       | N/A: no project, target or CI path is renamed.                                                                                                                                       |
| 6. Sandbox constraints      | Met: whole targets, build, devsync and Chromium are the planner's, with expected deltas (§9.4).                                                                                      |
| 7. Known race               | Met: named, one rerun, no repair authority (§10.11).                                                                                                                                 |
| 8. Names                    | Met: no product name in identifiers; no module id added or changed.                                                                                                                  |
| 9. Packet form and evidence | Met: five slices, each ending in a planner commit with its exact subject; per-slice relative baselines; production-path negatives with observed messages; nothing silently skipped.  |
| 10. Pins                    | Met: no pin touched; fast-check 4.9.0 checked at step 0 and asserted by each model test.                                                                                             |
| 11. Pipeline exit handling  | Met: the fault `diff` form after one command; the filter count and the placeholder check use `if …; else rc=$?; test "$rc" -eq 1; fi` on single commands.                            |
| 12. Planner chaining        | Met: the extraction script stops at the first failed check (§9.1), rehearsed with a broken patch.                                                                                    |
| 13. Module index            | N/A with reason: no `fe-01` module carries a `module-index` block (§4.1); devsync with the slices committed raised no unindexed-path refusal (§9.3).                                 |
| 14. Bun directory filters   | N/A: every suite runs through Vitest from `apps/wbs/fe-01`.                                                                                                                          |
| 15. Interleaving property   | Met for every store and the channel: scheduler-ordered producers and disposals, pinned seed and runs, counted coverage (§3.1–3.4, §7.2, §7.5).                                       |
| 16. Model-based remedy      | Met: written machines first (§3), four reference models with their own oracles, re-entrant commands from inside listeners, 19 rehearsed sabotages with counterexamples (§8.1, §8.2). |
| 17. Seeded evidence         | N/A: no slice reads an earlier attempt's evidence.                                                                                                                                   |
| 18. Symbol-based checks     | N/A: no code-shape checker is introduced.                                                                                                                                            |
| 19. Missing-file grep       | Met: every grep over a file follows a `test -f` or reads captured output.                                                                                                            |
| 20. Honest limits           | Met: §3.8 and §9.5 state what the models and the rehearsal do not establish; §13 records the two reader-visible choices left to tasks 10 and 11.                                     |

## 15. Ready to commit

| Slice | Paths                                                                                                                                                                                                                                                                                                                                                                                 | Subject                                                                              |
| ----- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------ |
| 1     | `spec.md`, `verify.md`, `apps/wbs/fe-01/vitest.node-suites.ts` — **3 modified**; `apps/wbs/fe-01/src/modules/{channel.ts,channel.model.test.ts}`, `apps/wbs/fe-01/src/modules/plan-writer/{busy-store.ts,busy-store.model.test.ts}` — **4 new**                                                                                                                                       | `feat(frontend): add the project channel and busy store with their model tests`      |
| 2     | `spec.md`, `verify.md`, `apps/wbs/fe-01/vitest.node-suites.ts` — **3 modified**; `apps/wbs/fe-01/src/modules/plan-feed/{delivered-plan-store,presence-store}{.ts,.model.test.ts}` — **4 new**                                                                                                                                                                                         | `feat(frontend): add the delivered plan and presence stores with their model tests`  |
| 3     | `spec.md`, `verify.md`, `apps/wbs/fe-01/src/modules/plan-writer/{contract.ts,plan-writer.feature.ts,plan-writer.test.ts}`, `apps/wbs/fe-01/src/modules/plan-feed/composition.ts`, `apps/wbs/fe-01/src/components/wbs/{use-plan-read.ts,wbs-table.tsx,use-plan-dependencies.ts}` — **9 modified**; `apps/wbs/fe-01/src/components/wbs/use-channel-listener{.ts,.test.tsx}` — **2 new** | `feat(frontend): announce commands and refusals and hold busy through project ports` |
| 4     | `spec.md`, `verify.md`, `apps/wbs/fe-01/src/modules/plan-feed/composition.ts`, `apps/wbs/fe-01/src/components/wbs/{use-plan-read.ts,wbs-table.tsx}` — **5 modified**; `apps/wbs/fe-01/src/components/wbs/use-snapshot-changes{.ts,.test.tsx}` — **2 new**                                                                                                                             | `feat(frontend): select the delivered plan from its store instead of twenty setters` |
| 5     | `spec.md`, `verify.md`, `tasks.md`, `apps/wbs/fe-01/src/components/wbs/{project-page.tsx,project-page.test.tsx,use-plan-read.ts}`, `apps/wbs/fe-01/src/modules/{plan-feed,plan-writer}/README.md` — **8 modified**                                                                                                                                                                    | `refactor(frontend): hand the header presence from a store and close task 8`         |

(`spec.md`, `verify.md` and `tasks.md` are under `openspec/changes/adopt-frontend-lifetimes/`.) After the
last commit the host gate runs on the shared build host with the committed hash, and its printed
running-hash line and exit status are recorded. Anywhere else it is reported as not run, with the
reason — never as passed. The Chromium runs of §9.4 are reported the same way until they have happened.

## 16. Disposition of review round 1

`puni-plan/reviews-batch-6/050-7-g-project-prerequisites.review1.md` — READY AFTER FIXES, no critical.
All seven are applied.

| #           | Finding                                                                           | Disposition                                                                                                                                                                                                                                                                          |
| ----------- | --------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Important 1 | §8.3–§8.5 rows split on an unescaped `\|` inside the `Tests` code span            | **Applied.** Every pipe in those cells is escaped; an `awk` cell count over every table row of §8 reports five cells per row in 8.3–8.5 and six in 8.1–8.2, equal to their headers.                                                                                                  |
| Minor 2     | §3.7 cited the covering-read and renewal cases and the old-read `it.each` wrongly | **Applied.** They are cited at `plan-read-and-write.test.tsx:1968`, `:2031` and `:1691` (the one `it.each`, its `%s` title quoted).                                                                                                                                                  |
| Minor 3     | step 0a's `reviewed=<…>` placeholder inside a real `sh` block                     | **Applied.** 0a now says to replace it with the 40-character hash from the slice note before running.                                                                                                                                                                                |
| Minor 4     | slice 5 step 3's "step 1's page count + 1" when step 1 runs two files             | **Applied.** Step 3 says to read the page file's own number from Vitest's per-file line (72 → 73).                                                                                                                                                                                   |
| Minor 5     | "the first `Caused by` line" is the second for `r2`                               | **Applied.** §8's opening says "the `Caused by` line the table quotes (it may be the second)".                                                                                                                                                                                       |
| Minor 6     | the channel's aggregate branch had no sabotage of its own                         | **Applied.** `c6` rethrows only the first of several failures; rehearsed, it fails after 5 runs on `publish(1) did not aggregate its failures: expected Error: listener 0 refused 1 to be an instance of AggregateError`. Records 36 → 40 lines, fault patches 42 → 43, §9.1 re-run. |
| Minor 7     | §3.7 said every slice runs the oracle tests                                       | **Applied.** It says the DOM oracles are in the adopted set slices 3–5 run; slices 1 and 2 run only the node and preferences suites.                                                                                                                                                 |
