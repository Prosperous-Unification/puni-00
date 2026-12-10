# 050.7 h — the project API behind the plan modules' private repository ports

|             |                                                                                                                                                                                                                                                                             |
| ----------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Work item   | 050.7 "Three lifetimes with DI Bag and the runtime owner: application, session, project" — **twelfth packet**                                                                                                                                                               |
| Size class  | M — three slices, each one executor attempt                                                                                                                                                                                                                                 |
| Predecessor | [050.7g](050-7-g-project-prerequisites.md) — the project-owned stores, the two channels, `useChannelListener`, `useSnapshotChanges`, and `PlanFeedForReader` / `PlanWriterHost` without React setters                                                                       |
| Closes      | OpenSpec task **9** of `adopt-frontend-lifetimes`, and item 3 of "Required implementation order" in the [frontend lifetime map](../2026-09-21-batch-4/050-7-frontend-lifetime-map.md): the broad `ProjectApi` behind the plan and command modules' private repository ports |
| Revision    | First.                                                                                                                                                                                                                                                                      |
| Schema      | OpenSpec change `adopt-frontend-lifetimes`, already `sdd-lean`. One new requirement with three scenarios, one per slice; task 9 ticked with a dated note in slice 3.                                                                                                        |

## 1. Goal, non-goals, and the cut

**Goal.** No plan module, and nothing in the table, reaches the broad `ProjectApi` any more. Each of
the three plan modules is handed only its own **private repository port**, cut from the page's one
HTTP client by a **project composition root**: the plan feed reads through `PlanReadRoutes` (nine
read routes), the calendar markers write through the `CalendarMarkerRoutes` they already declare
(four), and a new `plan-commands` module writes through `PlanCommandRoutes` (thirty-four). The
table receives `ProjectServices` — factories of feature-services only — and its hooks, toolbar and
columns receive `PlanCommands`, the commands of one project with the project already bound. What a
reader sees does not change.

**Non-goals.**

- **The project runtime (tasks 10 and 11).** The table still opens its feed in an effect and builds
  its marker gestures, writer and commands in memos, per reader; the composition root is a plain
  function the page calls once per client. `readRefreshOwner`, `isActiveReader` and `rereadResources`
  stay closures over the table's refs, exactly as packet g left them.
- **The command services themselves.** The gesture policy — what each write dirties, which requests
  make one gesture, whether an answer still belongs to the reader — stays in the table's hooks and
  the plan writer. The design's eight command rows (fields, structure, dependencies, estimates,
  references, settings, scheduling, history) are extracted later, each over a port narrower than
  `PlanCommandRoutes`. `PlanCommands` is the K2 surface they will replace member by member.
- **The project catalog and the archival import.** `listProjects`, `createProject`, `openProject`,
  `renameProject` and `importPlan` are the session's catalog, not a plan module's; `ProjectPage` and
  `usePlanImport` keep calling them on the same client (section 3.1).
- **Any reader-visible change**, any new dependency, `project.json`, `bun.lock`, a DI Bag `module.ts`,
  or a module `module-index` block.
- **The architecture checks of task 13.** Nothing here adds a code-shape checker; the type system is
  what keeps `ProjectApi` out of the table (section 3.8).

**The cut, and why three slices.** Measured, not assumed (section 4.2):

1. The ports and the composition root are plain TypeScript with node-tier tests and no React: the
   new `plan-commands` module, the new `project` composition root, and the refresh owner reading
   through `PlanReadRoutes` instead of `ProjectApi` (the owner's one parameter renamed, its two
   suites' fixtures named). Nothing in the table changes but one property name.
2. Delivery below the table's props: every hook, the toolbar, the settings panels' closures and the
   two columns write through `PlanCommands`, and the read hook opens the feed and the markers through
   `ProjectServices`. The table still takes `api` and composes over it itself, so no test changes:
   a behaviour-neutral move measured against the twenty adopted table suites (1215 before, 1215
   after).
3. The table stops taking the client: `WbsTableProps.api` becomes `projectServices`, the page
   composes once per client, and the seventeen table suites draw the table over the same composition
   through one test helper — 256 prop sites, one named fixture edit, no assertion changed. The
   READMEs, the lifetime map's K2 note and task 9 close here.

## 2. Read first

| File                                                                                                 | Why                                                                                                             |
| ---------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------- |
| `AGENTS.md`, `LLM_README.md`                                                                         | Rules R1–R5 and the routing index.                                                                              |
| `docs/superpowers/plans/2026-09-19-batch-1/README.md`                                                | "Execution contract", "Standard blocks every packet uses" — the strict OpenSpec block and the fault form.       |
| `docs/superpowers/plans/2026-09-21-batch-4/050-7-frontend-lifetime-map.md`                           | "Required implementation order" item 3 and "Narrow context and K2 resolution": what this packet delivers.       |
| `docs/superpowers/plans/2026-09-21-batch-6/050-7-g-project-prerequisites.md`, sections 6 and 8       | The step-0, extraction and fault procedure this packet repeats.                                                 |
| `apps/wbs/fe-01/src/modules/calendar-markers/contract.ts`                                            | `CalendarMarkerRoutes`: the `Pick<ProjectApi, …>` port precedent every new port follows.                        |
| `apps/wbs/fe-01/src/lib/plan-refresh.ts:166-217`                                                     | The refresh owner's one `api` parameter and its nine reads.                                                     |
| `apps/wbs/fe-01/src/modules/plan-feed/composition.ts`                                                | `PlanFeedForReader.api`, which becomes `routes`.                                                                |
| `apps/wbs/fe-01/src/components/wbs/use-plan-read.ts:462-770`                                         | The feed effect, the markers memo, the writer memo, `stepStack`, and the `activeApi` guards.                    |
| `apps/wbs/fe-01/src/components/wbs/wbs-table.tsx:614-1280`, `:1440-1470`, `:1730-1770`, `:1910-1925` | Every place the table hands `api` down or calls it.                                                             |
| `apps/wbs/fe-01/src/components/wbs/project-page.tsx:470-490`, `:1210-1240`                           | The one client and the table's render.                                                                          |
| `apps/wbs/fe-01/src/testing/record-calls.ts`, `fake-project-api.ts`                                  | Why every port must reach the client at the moment of the call: suites replace and record methods after render. |
| `apps/wbs/fe-01/vitest.node-suites.ts`, `src/test-tiers.test.ts`                                     | The two new DOM-free suites must be listed, or the tier test refuses them.                                      |

## 3. Design

### 3.1 The measured surface: every route, by the module that owns it now

`ProjectApi` (`apps/wbs/fe-01/src/lib/wbs-api.ts:1363-1751`) has fifty-four methods. Every call
outside `lib/wbs-api.ts` and the tests, on the base, grouped by the module that owns the route after
this packet (`git grep -nE "\bapi\.[a-zA-Z]+\(" <base> -- apps/wbs/fe-01/src ':!*.test.*'`, plus the
two calls split over two lines, `project-page.tsx:703` and `wbs-table.tsx:1735`):

| Owner after this packet                                                | Routes                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                            | Callers on the base                                                                                                                                                                                                                                                                                                                                        |
| ---------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| plan feed — `PlanReadRoutes` (9)                                       | `tree`, `steps`, `listTeams`, `listTags`, `listServices`, `listWorkItemTypes`, `listExternalSystems`, `listPeople`, `listCalendarMarkers`                                                                                                                                                                                                                                                                                                                                                                                                                                                                         | `lib/plan-refresh.ts:186-214`, reached through `modules/plan-feed/composition.ts:43`                                                                                                                                                                                                                                                                       |
| calendar markers — `CalendarMarkerRoutes` (4)                          | `createCalendarMarker`, `renameCalendarMarker`, `recolorCalendarMarker`, `deleteCalendarMarker`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                   | `calendar-markers.resource.ts:32-46`; the port already exists (`contract.ts:34-37`), and the table passed it the whole client                                                                                                                                                                                                                              |
| plan commands — `PlanCommandRoutes` (34), 18 of them about the project | project: `undo`, `redo`, `exportPlan`, `setEstimateMethod`, `setEstimateArithmetic`, `setDepReach`, `setOptimizationSettings`, `retryOptimization`, `setStartDate`, `setTeamCapacity`, `setPriorityBands`, `addStep`, `renameStep`, `removeStep`, `createWorkItem`, `arrangeBySchedule`, `freezeProject`, `unfreezeProject`; work item or picker: `patchWorkItem`, `setStatus`, `assignPerson`, `moveWorkItem`, `duplicateWorkItem`, `removeWorkItem`, `setEstimate`, `clearEstimate`, `unfreezeWorkItem`, `addDependency`, `removeDependency`, `addTeam`, `addService`, `addWorkItemType`, `addTag`, `addPerson` | `use-plan-read.ts:731` (2), `wbs-table.tsx:1074`, `:1735`, `:2015`, `:2020`, `:2294`, `:2391`, `plan-toolbar.tsx` (11), `use-plan-structure.ts` (10), `use-plan-fields.ts` (10), `use-reference-sets.ts` (17), `use-estimate-drafts.ts` (4), `use-plan-dependencies.ts` (2), `plan-columns/actions.tsx:75`, `plan-columns/depends.tsx:464` — 64 call sites |
| stays with the page — the session's project catalog (5)                | `listProjects`, `createProject`, `openProject`, `renameProject`, `importPlan`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                     | `project-page.tsx:639`, `:670`, `:703`, `:741`; `use-plan-import.ts:129`                                                                                                                                                                                                                                                                                   |
| called by nothing in the frontend (2)                                  | `renameTag`, `removeTag`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                          | — (the directory page writes through `DirectoryApi`)                                                                                                                                                                                                                                                                                                       |

9 + 4 + 34 + 5 + 2 = 54. The table's tree reached the client through eleven props and parameters:
`WbsTableProps.api`, `usePlanRead`, `useAddWorkItem`, `usePlanStructure`, `usePlanDependencies`,
`useEstimateDrafts`, `usePlanFields`, `useReferenceSets`, `PlanLiveValues.api` (the two columns),
`PlanToolbar`'s `api`, and `PlanFeedForReader.api`.

### 3.2 The three private ports

Each port is a `Pick<ProjectApi, …>` named after its module, exactly as
`CalendarMarkerRoutes` already is (`calendar-markers/contract.ts:34-37`). A `Pick` rather than a
hand-copied interface, because every route's contract is `ProjectApi`'s JSDoc and a second copy would
drift from it (R3); the client satisfies each port by construction, so the composition root narrows
by type and not by building wrapper objects.

- **`PlanReadRoutes`** — declared beside `createPlanRefresh` in `lib/plan-refresh.ts`, its only
  reader. `createPlanRefresh({ projectId, routes })` replaces `{ projectId, api }`, and
  `PlanFeedForReader.routes` replaces `.api`. The owner already looks each route up when it reads
  (`() => api.tree(projectId)`), and still does.
- **`CalendarMarkerRoutes`** — unchanged; its module is untouched but for one JSDoc and one README
  sentence naming its new caller.
- **`PlanCommandRoutes`** — the new `modules/plan-commands/contract.ts`, from two `as const` lists,
  `PROJECT_COMMAND_ROUTES` (18) and `WORK_ITEM_COMMAND_ROUTES` (16), so a test can walk them.

A port is **private**: only its own module and the composition root name it. Delivery imports none
of the three (rule K2), which slice 3's `git grep` in section 9.3 shows.

### 3.3 `PlanCommands` — the feature delivery sees instead of the client

`createPlanCommands({ projectId, routes })` (`plan-commands.feature.ts`) returns one member per route.
Three rules, each with its own example test and fault (section 8.1):

| Rule                                                                                                                                                                                    | Test                                                                                     | Faults     |
| --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------- | ---------- |
| a project route is sent to the bound project, first, with the rest exactly as given, and the caller receives the route's own promise — a refusal arrives as the object the client threw | `sends every project command to the project it was bound to, with the rest as given`     | `p1`, `p4` |
| a work-item route is passed through unchanged, and an argument the caller left out stays out (`setStatus`'s optional `factStart`)                                                       | `passes every work-item command through unchanged, leaving out what the caller left out` | `p2`, `p5` |
| each member looks its route up when it is **called**, so a suite that replaces or records a client method after the table is drawn still sees every request                             | `reaches each route when it is called, not when the commands were built`                 | `p3`       |

The type is derived, not restated: `PlanCommands` maps each project route through `BoundToProject`
(the same function less its first parameter) and passes each work-item route's type through.
`plan-commands.feature.ts` carries `// @capability wbs-table-modules`, following the one precedent
(`calendar-markers.feature.ts` carries `// @capability plan-refresh`): `wbs-table-modules` is the
existing capability under `openspec/specs/` whose requirement "Concept modules preserve table
behavior" these commands serve. Keep it as written.

Binding the project is the one thing the module decides; the table no longer names the project in a
write, so a gesture cannot send to a project its commands were not built for.

### 3.4 The composition root — `modules/project/`

`projectServicesOver(client: ProjectApi): ProjectServices` is the one place in the frontend that
holds the client and cuts the three ports from it:

```ts
export interface ProjectServices {
  readonly planFeedFor: (reader: PlanFeedReader) => PlanFeed;
  readonly calendarMarkersFor: (reader: CalendarMarkersReader) => CalendarMarkers;
  readonly planCommandsFor: (projectId: string) => PlanCommands;
}
```

`PlanFeedReader` is `Omit<PlanFeedForReader, 'routes'>` and `CalendarMarkersReader` is
`Omit<CalendarMarkersHost, 'api'>`: a reader hands everything but the routes, and the root adds them.
**Factories, not instances**, because the table still owns when each service opens and closes; task
10's project runtime builds them once per selected project instead.

Its rules and tests (section 8.1):

| Rule                                                                                       | Test                                                                                | Fault |
| ------------------------------------------------------------------------------------------ | ----------------------------------------------------------------------------------- | ----- |
| the feed reads the reader's project through the one client, and composing reads nothing    | `reads the reader’s project through the one client, and nothing before it is asked` | `k3`  |
| the marker gestures write through the one client                                           | `writes the reader’s calendar markers through the one client`                       | `k4`  |
| each `planCommandsFor(projectId)` binds that project, over the same client                 | `binds each project’s commands to that project, over the same client`               | `k1`  |
| every port reaches the client at the moment of each call, never a copy taken when composed | `reaches the client at the moment of each call, not when it was composed`           | `k2`  |

**Identity is the load-bearing property.** Every stale-owner guard that compared the client
(`activeApi.current === api` in `use-plan-read.ts`, `activeApi.current === owner` in
`use-plan-dependencies.ts`) now compares the composition (`activeServices.current ===
projectServices`) or the commands built from it. That is behaviour-neutral **only** because one client
always yields one composition: the page composes in `useMemo(…, [api])` (fault `q1` proves the memo
is load-bearing), and the table suites draw through `projectServicesOf`, a per-client `WeakMap` cache
in `src/testing/`, so a rerender with the same fake keeps its services and a new fake — the suites'
"API replacement" — is a new reader.

**No model test, and why.** Lessons 15 and 16 of the batch addendum ask for one wherever a port owns
a lifecycle, a queue or an interleaving. None of these does: the ports are types over the client,
`PlanCommands` is a table of pass-through functions, and `projectServicesOver` returns three factories
and holds no state. The feed's lifecycle is `PlanFeed`'s and the refresh owner's, both unchanged and
already proved; the only interleaving this packet touches — a late answer after the client changed —
is the table's guards, whose operand changes from the client to the composition, and those are
proved by existing examples (`d1`, `t2`) and recorded where they cannot be (section 3.8).

### 3.5 Delivery: who receives what

| Consumer                                                                                                              | Before (base)                      | After                                                                                                                             |
| --------------------------------------------------------------------------------------------------------------------- | ---------------------------------- | --------------------------------------------------------------------------------------------------------------------------------- |
| `ProjectPage`                                                                                                         | `api` (catalog, import, the table) | `api` for the catalog and import; `projectServicesOver(api)` in a memo for the table                                              |
| `WbsTable` (`WbsTableProps`)                                                                                          | `api: ProjectApi`                  | `projectServices: ProjectServices`; builds `commands` per `[projectServices, projectId]`                                          |
| `usePlanRead`                                                                                                         | `api`, `activeApi` ref             | `projectServices`, `commands`; `activeServices` ref                                                                               |
| `useAddWorkItem`, `usePlanStructure`, `usePlanFields`, `useEstimateDrafts`, `useReferenceSets`, `usePlanDependencies` | `api` (and `projectId` for writes) | `commands`; `projectId` dropped from `usePlanStructure` and `useReferenceSets`, which used it only to name the project in a write |
| `PlanToolbar` and the settings panels' closures                                                                       | `api`, `projectId`                 | `commands` (`projectId` stays for the toolbar's own remembered views)                                                             |
| `PlanLiveValues` (the actions and depends columns)                                                                    | `api`                              | `commands`                                                                                                                        |

Nothing in `components/` imports `ProjectApi` afterwards but `project-page.tsx` and
`use-plan-import.ts`, both for the catalog (section 9.3 records the `git grep`).

### 3.6 What moved, member by member

| Before (base)                                                                          | After                                                                                    |
| -------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------- |
| `createPlanRefresh({ projectId, api: ProjectApi })`                                    | `createPlanRefresh({ projectId, routes: PlanReadRoutes })`                               |
| `PlanFeedForReader.api`                                                                | `PlanFeedForReader.routes`, supplied by `projectServicesOver`                            |
| `use-plan-read.ts` calls `planFeedForReader` and `calendarMarkersForReader` with `api` | `projectServices.planFeedFor(reader)`, `projectServices.calendarMarkersFor(reader)`      |
| `api.undo(projectId)` / `api.redo(projectId)` in `stepStack`                           | `commands.undo()` / `commands.redo()`                                                    |
| `api.<route>(projectId, …)` — eighteen project routes, in hooks, toolbar and table     | `commands.<route>(…)`                                                                    |
| `api.<route>(…)` — sixteen work-item and picker routes                                 | `commands.<route>(…)`, same arguments                                                    |
| `activeApi.current === api` (five guards in `use-plan-read.ts`)                        | `activeServices.current === projectServices`                                             |
| `activeApi.current === owner` with `owner = api` (`use-plan-dependencies.ts`)          | `activeCommands.current === owner` with `owner = commands`                               |
| `<WbsTable api={api} />` in the page and 256 suite sites                               | `<WbsTable projectServices={projectServices} />`; `projectServicesOf(api)` in the suites |

No existing `Proof:` comment is added, removed or edited by any of section 7's diffs:
`grep -nE '^[-+].*Proof'` over the nine extracted patches prints nothing. The ones beside edited
lines — `use-plan-dependencies.ts`'s "clearing without the API-owner guard", `wbs-table.tsx`'s two
JSON-download notes — describe checks this packet does not change.

### 3.7 Existing behaviour, and the tests that already hold it

Every one of these is in the twenty adopted files, which slices 2 and 3 run whole and expect
**unchanged** (1215 → 1215 → 1215 on the rehearsal). None is edited beyond slice 3's named prop edit.

| Behaviour                                   | Existing test(s)                                                                                                                                                                                                                                       |
| ------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| a write reaches the project the table shows | `plan-table.test.tsx` › `keeps an add burst and its refetch inside the project where it started` (one mount, `p1` then `p2`; fault `t1`)                                                                                                               |
| stale owner — an old client's success       | `plan-read-and-write.test.tsx` › `does not spend an old API success against its busy replacement`, `does not announce an old arrangement in its busy replacement`, `does not announce an arrangement after its covering read changes API owner` (`t2`) |
| stale owner — an old client's refusal       | `plan-read-and-write.test.tsx` › `does not toast an old API mutation refusal into its replacement`, `keeps an old dependency-list refusal out of its busy API replacement` (`d1`)                                                                      |
| stale owner — an old client's read          | `plan-read-and-write.test.tsx:1691`, the `it.each` `'ignores an old API read that settles by %s on the same project'`                                                                                                                                  |
| one feed and one socket per client          | `project-page.test.tsx:2503`, the `it.each` `'recovers a persistent %s without replacing the registered socket'` over `resume_ack` and `resume_denied` (`q1`)                                                                                          |
| StrictMode                                  | `plan-read-and-write.test.tsx` › `creates a live second owner after StrictMode cleans up its first setup`                                                                                                                                              |
| refusal, busy, focus                        | `says a refused rename in a toast, and puts nothing above the table`, `says the toolbar is busy, and marks the controls the wait holds back`, `plan-keyboard.test.tsx` › `Cmd+Enter on the last row makes one and lands in it`                         |
| markers                                     | `plan-chart-seam.test.tsx` › `rereads a marker refused because a peer already deleted it`                                                                                                                                                              |
| export                                      | `downloads JSON with collapsed and filtered-out rows`, `reports a rejected JSON download and creates no file`                                                                                                                                          |

### 3.8 What this packet does not claim

- **Four guards are carried, not re-proved.** The services comparison in the feed's
  `isActiveReader`, in `refreshResourcesOrMarkStale`, in the markers' `isActiveReader` and in
  `stepStack`'s `isCurrent` (`use-plan-read.ts`) replaces `activeApi.current === api` there, which
  had no `Proof:` on the base either. Removing the comparison at each of the four was rehearsed
  against all twenty adopted files and **no test failed** (section 9.3): each is reached only between
  a commit that installs new services and the passive effect that retires the old feed, a window
  React's synchronous test commits do not open. The same expression at the writer (`t2`) and the
  same identity at the dependency list (`d1`) are proved; task 11 ("a stale completion changes
  nothing") owns a test that opens that window.
- The composition root narrows by **type**: the object handed to each module is the client itself,
  typed as the port. Nothing but the compiler stops a cast; R5 forbids an unchecked cast, and task
  13's architecture checks are what will refuse one.
- `PlanCommands` owns no gesture policy; it is not the design's command services.
- `ProjectApi` is still the page's for the catalog and the import (section 3.1). A K2-clean catalog
  is its own prerequisite in the lifetime map.
- The table suites draw the table through `projectServicesOf`, a test cache, not through the page;
  `project-page.test.tsx` and `app-router.test.tsx` are what exercise the page's own composition.

## 4. Verified facts

Every number is a **fresh observation from this packet's own rehearsal** on 2026-09-24, on
`c79ec665` — the planning head `57f8c265` merged with packet g's final rehearsal tree `8e3aa727` —
and on three rehearsal commits laid over it, one per slice. None is a stop condition: each slice
records its own baseline in step 0 and compares relatively.

### 4.1 The code as it stands

| Fact                                                                                                                                                                                                                   | Where                                                                                          |
| ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------- |
| `ProjectApi` has 54 methods; section 3.1 places each                                                                                                                                                                   | `lib/wbs-api.ts:1363-1751`                                                                     |
| the one client is built by the page, memoised on the token and the test override                                                                                                                                       | `project-page.tsx:481`                                                                         |
| the page hands it to the table, keyed by the selected project                                                                                                                                                          | `project-page.tsx:1216-1235` (`key={selected}`, `api={api}`)                                   |
| the refresh owner takes `{ projectId, api: ProjectApi }` and reads nine routes, each looked up at the moment of the read                                                                                               | `lib/plan-refresh.ts:166-217`                                                                  |
| `PlanFeedForReader.api: ProjectApi`, used only for `createPlanRefresh`                                                                                                                                                 | `modules/plan-feed/composition.ts:13`, `:43`                                                   |
| `CalendarMarkerRoutes` is already a `Pick` of four routes; the table passes the whole client as it                                                                                                                     | `calendar-markers/contract.ts:34-43`; `use-plan-read.ts:667-677`                               |
| five guards in `use-plan-read.ts` compare `activeApi.current === api`: the feed's `isActiveReader`, `refreshResourcesOrMarkStale`, the markers' and the writer's `isActiveReader`, and `stepStack`'s `isCurrent`       | `use-plan-read.ts:622`, `:640`, `:673`, `:689`, `:726`                                         |
| the typed dependency list's guard compares the client alone: `owner = api`, `isCurrent = () => activeApi.current === owner`                                                                                            | `use-plan-dependencies.ts:45-46`, `:123-124`                                                   |
| nothing but `wbs-table.tsx` calls the six hooks, the toolbar or `PlanLiveValues`'s owner, so their signatures are free to change                                                                                       | `git grep -n "usePlanFields(\|usePlanStructure(\|…" -- apps/wbs/fe-01/src`                     |
| suites replace client methods after rendering (`api.tree = …`, `replacement.patchWorkItem = …`) and wrap them with `recordCalls`, so any port that copied a method when it was built would hide requests from them     | `plan-read-and-write.test.tsx:2490`, `:2515`; `testing/record-calls.ts`                        |
| the suites render `<WbsTable … api={…} />` at 256 sites in 17 files (the other `<WbsTable` matches are prose); `project-page.test.tsx` and `directory-page.test.tsx`'s `api=` props are the page's and the directory's | slice 3's red checkpoint counts them: `Found 256 errors in 17 files.`, one per site            |
| `fe-01` modules carry no `module-index` block, so the two new module directories owe no index entry; their READMEs follow the existing ones                                                                            | `grep -l module-index apps/wbs/fe-01/src/modules/*/README.md` (only `preferences` mentions it) |
| `devsync`'s README sweep pins no count (`the current-document sweep reaches every application, library and tool README` asserts coverage, not a number)                                                                | `tools/tool-devsync/src/repo-namespacing-handoff.test.ts:542-556`                              |
| React **19.2.8**, Vitest **5.0.0**; `-t` is a regular expression, and none of this packet's proof titles holds a metacharacter but `’`, which matches itself                                                           | `node_modules/*/package.json`                                                                  |

### 4.2 The measured blast radius

`git diff --stat c79ec665 <slice 3 rehearsal>`: **50 files, 1381 insertions, 467 deletions** — 9 new
files and 41 modified; with `verify.md`, which only the executor writes, the three slices own 51
paths. By slice: slice 1 owns 16 (8 new), slice 2 owns 13, slice 3 owns 29 (1 new) —
`use-plan-read.ts` is in all three, `wbs-table.tsx` in 2 and 3, `spec.md` and `verify.md` in every
one.

| Tree                            | Adopted set (20 files, serial) |
| ------------------------------- | ------------------------------ |
| base `c79ec665`                 | 20 files, 1215 tests, exit 0   |
| after slice 1 (ports and root)  | not run — nothing wired        |
| after slice 2 (hooks, commands) | 20 files, 1215 tests, exit 0   |
| after slice 3 (table's prop)    | 20 files, 1215 tests, exit 0   |

### 4.3 Planner observations on the base, not stop conditions

- Sandbox node suite (the README's command): 49 files, 680 tests. Preferences suite: 4 files, 39
  tests. Zoned (Auckland): 2 files, 3 tests. Strict OpenSpec: `{"items":114,"passed":114,"failed":0}`.
- The feed-and-markers set slice 1 runs (`src/modules/plan-feed`, `src/modules/calendar-markers`,
  `src/lib/plan-refresh.test.ts`, `src/lib/plan-refresh-stream.test.ts`): 8 files, 58 tests.
- The adopted set takes about six minutes serially; every slice that runs it says so, and preamble
  rule 19 applies — poll the log, it is still running.

## 5. File plan

Paths under `apps/wbs/fe-01/` unless they start with `openspec/` or `docs/`.

| File                                                                                                                                                                                                | Slice | Create/modify | Responsibility                                                                           |
| --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----- | ------------- | ---------------------------------------------------------------------------------------- |
| `openspec/changes/adopt-frontend-lifetimes/specs/adopt-frontend-lifetimes/spec.md`                                                                                                                  | 1–3   | modify        | the requirement (slice 1), then one scenario per slice, each before its code             |
| `openspec/changes/adopt-frontend-lifetimes/verify.md`                                                                                                                                               | all   | modify        | one fresh entry per slice, appended                                                      |
| `src/modules/plan-commands/{contract.ts,plan-commands.feature.ts,README.md}`                                                                                                                        | 1     | **create**    | section 3.3: the port and the feature                                                    |
| `src/modules/plan-commands/plan-commands.feature.test.ts`                                                                                                                                           | 1     | **create**    | three examples                                                                           |
| `src/modules/project/{contract.ts,composition.ts,README.md}`                                                                                                                                        | 1     | **create**    | section 3.4: the composition root                                                        |
| `src/modules/project/composition.test.ts`                                                                                                                                                           | 1     | **create**    | four examples                                                                            |
| `src/lib/plan-refresh.ts`                                                                                                                                                                           | 1     | modify        | `PlanReadRoutes`; `createPlanRefresh({ projectId, routes })`                             |
| `src/lib/plan-refresh.test.ts`, `src/lib/plan-refresh-stream.test.ts`                                                                                                                               | 1     | modify        | the named fixture edit: three `createPlanRefresh({ projectId: 'p1', api… })` → `routes`  |
| `src/modules/plan-feed/composition.ts`                                                                                                                                                              | 1     | modify        | `PlanFeedForReader.routes`                                                               |
| `vitest.node-suites.ts`                                                                                                                                                                             | 1     | modify        | list the two DOM-free suites                                                             |
| `src/components/wbs/use-plan-read.ts`                                                                                                                                                               | 1–3   | modify        | `routes: api` (1); services, commands, guards (2); `WbsTableProps` (3)                   |
| `src/components/wbs/wbs-table.tsx`                                                                                                                                                                  | 2, 3  | modify        | compose over `api` and pass `commands` (2); take `projectServices` (3)                   |
| `src/components/wbs/{use-plan-structure,use-plan-fields,use-estimate-drafts,use-reference-sets,use-plan-dependencies}.ts`, `plan-toolbar.tsx`, `plan-live.ts`, `plan-columns/{actions,depends}.tsx` | 2     | modify        | `commands` instead of `api`                                                              |
| `src/testing/project-services-of.ts`                                                                                                                                                                | 3     | **create**    | the suites' per-client composition cache                                                 |
| the 17 table suites listed in section 6, slice 3 step 3                                                                                                                                             | 3     | modify        | the named fixture edit: `api={X}` → `projectServices={projectServicesOf(X)}`, one import |
| `src/components/wbs/project-page.tsx`                                                                                                                                                               | 3     | modify        | compose once per client and hand the table the services                                  |
| `src/modules/{plan-feed,calendar-markers,plan-writer}/README.md`, `src/modules/calendar-markers/composition.ts`                                                                                     | 3     | modify        | name the composition root as the caller; JSDoc                                           |
| `docs/superpowers/plans/2026-09-21-batch-4/050-7-frontend-lifetime-map.md`                                                                                                                          | 3     | modify        | the K2 note that names the broad client, and one resolution line                         |
| `openspec/changes/adopt-frontend-lifetimes/tasks.md`                                                                                                                                                | 3     | modify        | task 9 ticked, with a dated note                                                         |

Nothing else. Not `calendar-markers/{contract,calendar-markers.feature,calendar-markers.resource}.ts`,
not `plan-feed/{contract,plan-feed.feature,plan-feed.resource}.ts` or packet g's stores and channel,
not `plan-writer/*.ts`, not `lib/wbs-api.ts`, not `project.json`, `bun.lock` or `package.json`.

### Why the slices are cut where they are

A test file that imports a module that does not exist yet stops compiling, and the commit hook lints
test files under `strictTypeChecked`, so each slice lands its tests and its implementation together,
the tests applied **first** and a real red observed in between (slices 1 and 3). Slice 2 changes no
test and adds none: it moves the client out of every hook while the table still composes over it,
so the twenty adopted suites are its oracle, unchanged, and its teeth are the fault `d1` on the one
guard whose operand it changes that an example can reach. Every file receives its `Proof:` comments
only in the last slice that patches it: `use-plan-read.ts` and `wbs-table.tsx` are patched again in
slice 3, so their faults (`t1`, `t2`) are slice 3's.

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

**0b. Two helpers, the patches, the one script and the adopted list**, written into `$TMPDIR` so
that every later block — each its own shell — can use them.

```sh
set -euo pipefail
cp docs/superpowers/plans/checks/{run-check,expect-status}.sh "$TMPDIR/"
printf '%s\n' vitest > "$TMPDIR/check-summary"
packet=docs/superpowers/plans/2026-09-21-batch-6/050-7-h-project-api-ports.md
test -f "$packet"
mkdir -p "$TMPDIR/patches" "$TMPDIR/mutations"
bash "$(dirname -- "$packet")/unpack-project-api-ports.sh" "$TMPDIR"
count=$(find "$TMPDIR/patches" -name '*.diff' | wc -l)
echo "patches=$count"
test "$count" -eq 9
lines=$(wc -l < "$TMPDIR/markers-memo.ts")
echo "markers-memo.ts lines=$lines"
test "$lines" -eq 27
count=$(find "$TMPDIR/mutations" -name '*.diff' | wc -l)
echo "mutations=$count"
test "$count" -eq 13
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

Expected: `patches=9`, `markers-memo.ts lines=27`, `mutations=13`, exit 0, and
`adopted.txt` holding twenty paths. **Applying section 7.N** below always means exactly this, never a
hand edit:

```sh
set -euo pipefail
git apply --check "$TMPDIR/patches/NN.diff"
git apply "$TMPDIR/patches/NN.diff"
```

`--check` and the apply are separate commands on purpose: joined with `&&` under `set -e`, a failed
check would not stop the shell (packet g's section 9.1 records that rehearsal). `git apply` without
`--index` writes only the working tree, which the read-only `.git` allows. The nine diffs are
numbered in section order, skipping 7.6, which is the script: 7.1 is `01.diff`, 7.2 `02`, 7.3 `03`,
7.4 `04`, 7.5 `05`, 7.7 `06`, 7.8 `07`, 7.9 `08`, 7.10 `09`.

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
what the slice itself adds, never an absolute. Rehearsed values are given beside each expectation for
orientation only (section 9.3 has them per slice).

In the sandbox the executor never runs `wbs-fe-01:test`, `wbs-fe-01:test:unit`, `wbs-fe-01:build`,
`wbs-fe-01:e2e` or `tool-devsync:test`; section 9.4 gives each to the planner with its expected
relative delta.

### Slice 1 — the ports, the plan commands and the composition root

Owns (16 paths): `spec.md`, `verify.md`, `apps/wbs/fe-01/vitest.node-suites.ts`, and under
`apps/wbs/fe-01/src/`: `lib/plan-refresh.ts`, `lib/plan-refresh.test.ts`,
`lib/plan-refresh-stream.test.ts`, `modules/plan-feed/composition.ts`,
`components/wbs/use-plan-read.ts`, and eight new files — `modules/plan-commands/{contract.ts,
plan-commands.feature.ts,plan-commands.feature.test.ts,README.md}` and `modules/project/{contract.ts,
composition.ts,composition.test.ts,README.md}`.

- [ ] 1. Step 0, then the feed-and-markers set and the read-and-write suite:

  ```sh
  set -euo pipefail
  cd apps/wbs/fe-01
  bash "$TMPDIR/run-check.sh" s1-base-feed env TZ=UTC bunx vitest run --no-file-parallelism \
    --maxWorkers=1 src/modules/plan-feed src/modules/calendar-markers \
    src/lib/plan-refresh.test.ts src/lib/plan-refresh-stream.test.ts
  bash "$TMPDIR/run-check.sh" s1-base-read env TZ=UTC bunx vitest run \
    src/components/wbs/plan-read-and-write.test.tsx
  bash "$TMPDIR/expect-status.sh" s1-base-feed 0
  bash "$TMPDIR/expect-status.sh" s1-base-read 0
  ```

  Expected `status=0` for both. Rehearsed: feed 8 files, 58 tests; read-and-write 88 tests.

- [ ] 2. **The contract first (R4).** Apply section 7.1 (the new requirement and its first scenario)
      and rerun the strict block. Expected: exit 0, `passed` equal to step 0's number (items are
      counted per document; rehearsed 114 → 114).
- [ ] 3. Apply section 7.2: the two new suites and the **one named fixture edit** of this slice, so
      it is not mistaken for drift — the three `createPlanRefresh({ projectId: 'p1', api… })` calls
      in `plan-refresh.test.ts` (lines 19 and 63) and `plan-refresh-stream.test.ts` (line 86) name
      their client `routes` instead of `api`. No `expect` line changes. **Red checkpoint:**

  ```sh
  set -euo pipefail
  bash "$TMPDIR/run-check.sh" s1-red-typecheck env NX_DAEMON=false bunx nx run wbs-fe-01:typecheck
  cd apps/wbs/fe-01
  bash "$TMPDIR/run-check.sh" s1-red-vitest env TZ=UTC bunx vitest run \
    src/modules/plan-commands/plan-commands.feature.test.ts src/modules/project/composition.test.ts \
    src/lib/plan-refresh.test.ts
  bash "$TMPDIR/expect-status.sh" s1-red-typecheck 1
  bash "$TMPDIR/expect-status.sh" s1-red-vitest 1
  ```

  Expected, and rehearsed exactly: typecheck `status=1`, `Found 47 errors in 4 files.` — per file and
  code: `plan-commands.feature.test.ts` 2 × TS2307, 6 × TS7006, 34 × TS7019 (the recording port's
  parameters, untyped while `PlanCommandRoutes` cannot be found); `project/composition.test.ts` 1 ×
  TS2307, 1 × TS7006; `plan-refresh.test.ts` 2 × TS2353; `plan-refresh-stream.test.ts` 1 × TS2353.
  The five that name the cause:

  ```text
  apps/wbs/fe-01/src/lib/plan-refresh-stream.test.ts:86:54 - error TS2353: Object literal may only specify known properties, and 'routes' does not exist in type '{ projectId: string; api: ProjectApi; }'.
  apps/wbs/fe-01/src/lib/plan-refresh.test.ts:19:54 - error TS2353: Object literal may only specify known properties, and 'routes' does not exist in type '{ projectId: string; api: ProjectApi; }'.
  apps/wbs/fe-01/src/modules/plan-commands/plan-commands.feature.test.ts:7:8 - error TS2307: Cannot find module './contract' or its corresponding type declarations.
  apps/wbs/fe-01/src/modules/plan-commands/plan-commands.feature.test.ts:8:36 - error TS2307: Cannot find module './plan-commands.feature' or its corresponding type declarations.
  apps/wbs/fe-01/src/modules/project/composition.test.ts:9:37 - error TS2307: Cannot find module './composition' or its corresponding type declarations.
  ```

  and Vitest `status=1`, `Test Files 3 failed (3)`, `Tests 14 failed (14)`: the two new files on
  `Failed to resolve import "./contract"` and `Failed to resolve import "./composition"`, and all
  fourteen tests of `plan-refresh.test.ts` on `expected 'failed' to be 'installed'` — the owner reads
  through an `api` it was never handed.

- [ ] 4. Apply section 7.3: the two modules, the two READMEs, `plan-refresh.ts`, the feed's
      composition, `use-plan-read.ts`'s one `routes: api`, and the two lines in `vitest.node-suites.ts`.
- [ ] 5. **Green checkpoint.**

  ```sh
  set -euo pipefail
  bash "$TMPDIR/run-check.sh" s1-green-typecheck env NX_DAEMON=false bunx nx run wbs-fe-01:typecheck
  cd apps/wbs/fe-01
  bash "$TMPDIR/run-check.sh" s1-green-feed env TZ=UTC bunx vitest run --no-file-parallelism \
    --maxWorkers=1 src/modules/plan-commands src/modules/project src/modules/plan-feed \
    src/modules/calendar-markers src/lib/plan-refresh.test.ts src/lib/plan-refresh-stream.test.ts
  bash "$TMPDIR/run-check.sh" s1-green-read env TZ=UTC bunx vitest run \
    src/components/wbs/plan-read-and-write.test.tsx
  bash "$TMPDIR/run-check.sh" s1-green-tiers env TZ=UTC bunx vitest run src/test-tiers.test.ts
  bash "$TMPDIR/run-check.sh" s1-green-sandbox bunx vitest run --config vitest.node.config.ts \
    --exclude playwright-config.test.ts --exclude src/components/wbs/short-date.test.ts
  for check in s1-green-typecheck s1-green-feed s1-green-read s1-green-tiers s1-green-sandbox; do
    bash "$TMPDIR/expect-status.sh" "$check" 0
  done
  ```

  Expected `status=0` everywhere: feed = step 1's **+ 2 files, + 7 tests** (rehearsed 8·58 → 10·65:
  three command examples, four composition examples); read-and-write unchanged from step 1 (88);
  tiers 5 tests; sandbox = step 0 **+ 2 files, + 7 tests** (rehearsed 49·680 → 51·687).

- [ ] 6. Durable lint, from the repository root:

  ```sh
  set -euo pipefail
  bash "$TMPDIR/run-check.sh" s1-lint env NX_DAEMON=false bunx nx run wbs-fe-01:lint
  bash "$TMPDIR/expect-status.sh" s1-lint 0
  ```

  An autofixable import-order or Prettier finding is fixed with `bunx eslint --fix <file>`, not
  reported as a stop (preamble rule 17).

- [ ] 7. The nine proofs of section 8.1 (`p1`–`p5` on the commands, `k1`–`k4` on the composition
      root), with section 8's procedure: every fault observed first, then the `Proof:` comments at
      the sites the table names.
- [ ] 8. Rerun the two new suites as `s1-final-modules` — step 5's feed command with only
      `src/modules/plan-commands` and `src/modules/project`, expected 2 files, 7 tests — and step
      0c's preferences and sandbox commands (`s1-final-*`): preferences unchanged, sandbox as step 5.
- [ ] 9. Append this slice's `verify.md` entry (shape below), then owned-file Prettier over the
      sixteen paths, `--write` then `--check`, from this list, which step 10 reuses; then rerun the
      strict OpenSpec block — **after** the evidence edit, so the document it just changed is what
      was checked.

  ```sh
  set -euo pipefail
  printf '%s\n' \
    apps/wbs/fe-01/src/components/wbs/use-plan-read.ts \
    apps/wbs/fe-01/src/lib/plan-refresh-stream.test.ts \
    apps/wbs/fe-01/src/lib/plan-refresh.test.ts \
    apps/wbs/fe-01/src/lib/plan-refresh.ts \
    apps/wbs/fe-01/src/modules/plan-commands/README.md \
    apps/wbs/fe-01/src/modules/plan-commands/contract.ts \
    apps/wbs/fe-01/src/modules/plan-commands/plan-commands.feature.test.ts \
    apps/wbs/fe-01/src/modules/plan-commands/plan-commands.feature.ts \
    apps/wbs/fe-01/src/modules/plan-feed/composition.ts \
    apps/wbs/fe-01/src/modules/project/README.md \
    apps/wbs/fe-01/src/modules/project/composition.test.ts \
    apps/wbs/fe-01/src/modules/project/composition.ts \
    apps/wbs/fe-01/src/modules/project/contract.ts \
    apps/wbs/fe-01/vitest.node-suites.ts \
    openspec/changes/adopt-frontend-lifetimes/specs/adopt-frontend-lifetimes/spec.md \
    openspec/changes/adopt-frontend-lifetimes/verify.md \
    > "$TMPDIR/owned.txt"
  test "$(wc -l < "$TMPDIR/owned.txt")" -eq 16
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

  Expected: the `diff` prints nothing and exits 0: exactly the sixteen owned paths — ` M` for `spec.md`, `verify.md`,
  `vitest.node-suites.ts`, `plan-refresh.ts`, `plan-refresh.test.ts`, `plan-refresh-stream.test.ts`,
  `plan-feed/composition.ts` and `use-plan-read.ts`, and `??` for the eight new files — and nothing
  else.

Planner commit subject: `feat(frontend): put the plan feed and the plan commands behind their own ports`.

### Slice 2 — the table's hooks, toolbar and columns write through the project's commands

Owns (13 paths): `spec.md`, `verify.md`, and under `apps/wbs/fe-01/src/components/wbs/`:
`use-plan-read.ts`, `wbs-table.tsx`, `use-plan-structure.ts`, `use-plan-fields.ts`,
`use-estimate-drafts.ts`, `use-reference-sets.ts`, `use-plan-dependencies.ts`, `plan-toolbar.tsx`,
`plan-live.ts`, `plan-columns/actions.tsx`, `plan-columns/depends.tsx`.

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

  Expected `status=0` for both. Rehearsed: adopted 20 files, 1215 tests (about six minutes — the run
  outlives a tool wait; poll the log, it is still running); zoned 2 files, 3 tests.

- [ ] 2. **The contract first.** Apply section 7.4 (the scenario "The table's gestures write through
      the project's commands") and rerun the strict block: exit 0, `passed` unchanged.
- [ ] 3. **No red, by design.** This slice adds and edits no test: the table still takes `api` and
      composes over it itself, so every existing suite draws the same table and must see the same
      thing. The adopted set is the oracle — unchanged, not + anything — and the slice's teeth are
      fault `d1` (section 8.2).
- [ ] 4. Apply section 7.5 (eleven files), then run section 7.6, the markers memo edit, which is a
      script rather than a diff because packet g's slice 5 writes a `Proof:` comment inside that
      memo whose text no diff here can know (section 7.6 says why):

  ```sh
  set -euo pipefail
  file=apps/wbs/fe-01/src/components/wbs/use-plan-read.ts
  test -f "$file"
  test -f "$TMPDIR/markers-memo.ts"
  bun "$TMPDIR/markers-memo.ts" "$file" | tee "$TMPDIR/evidence/s2-markers-memo.txt"
  ```

  Expected: one line, `markers memo rewritten, N comment lines kept`, exit 0 — `N` is however many
  `//` lines packet g left above that memo's `announceRefusal` (0 on this packet's rehearsal base;
  record the number). Any other output, or a non-zero exit, is a stop.

- [ ] 5. **Green checkpoint.**

  ```sh
  set -euo pipefail
  bash "$TMPDIR/run-check.sh" s2-green-typecheck env NX_DAEMON=false bunx nx run wbs-fe-01:typecheck
  cd apps/wbs/fe-01
  # shellcheck disable=SC2046
  bash "$TMPDIR/run-check.sh" s2-green-adopted env TZ=UTC bunx vitest run \
    --no-file-parallelism --maxWorkers=1 $(cat "$TMPDIR/adopted.txt")
  bash "$TMPDIR/run-check.sh" s2-green-zoned env TZ=Pacific/Auckland bunx vitest run \
    --config vitest.zoned.config.ts --no-file-parallelism --maxWorkers=1
  bash "$TMPDIR/run-check.sh" s2-green-sandbox bunx vitest run --config vitest.node.config.ts \
    --exclude playwright-config.test.ts --exclude src/components/wbs/short-date.test.ts
  for check in s2-green-typecheck s2-green-adopted s2-green-zoned s2-green-sandbox; do
    bash "$TMPDIR/expect-status.sh" "$check" 0
  done
  ```

  Expected `status=0` everywhere: adopted **unchanged** from step 1 (rehearsed 1215 → 1215) — the
  move is behaviour-neutral; zoned unchanged (2·3); sandbox unchanged from step 0 (51·687).

- [ ] 6. Durable lint (`s2-lint`), expected `status=0`.
- [ ] 7. The one proof of section 8.2 (`d1`); the comment afterwards, at the named site.
- [ ] 8. Rerun `plan-read-and-write.test.tsx` alone (`s2-final-read`, expected its step-1 share of the
      adopted set, rehearsed 88 tests) and step 0c's preferences and sandbox commands (`s2-final-*`):
      unchanged from step 5.
- [ ] 9. `verify.md` entry, then owned-file Prettier over the thirteen paths from this list (step 10
      reuses it), then the strict OpenSpec block:

  ```sh
  set -euo pipefail
  printf '%s\n' \
    apps/wbs/fe-01/src/components/wbs/plan-columns/actions.tsx \
    apps/wbs/fe-01/src/components/wbs/plan-columns/depends.tsx \
    apps/wbs/fe-01/src/components/wbs/plan-live.ts \
    apps/wbs/fe-01/src/components/wbs/plan-toolbar.tsx \
    apps/wbs/fe-01/src/components/wbs/use-estimate-drafts.ts \
    apps/wbs/fe-01/src/components/wbs/use-plan-dependencies.ts \
    apps/wbs/fe-01/src/components/wbs/use-plan-fields.ts \
    apps/wbs/fe-01/src/components/wbs/use-plan-read.ts \
    apps/wbs/fe-01/src/components/wbs/use-plan-structure.ts \
    apps/wbs/fe-01/src/components/wbs/use-reference-sets.ts \
    apps/wbs/fe-01/src/components/wbs/wbs-table.tsx \
    openspec/changes/adopt-frontend-lifetimes/specs/adopt-frontend-lifetimes/spec.md \
    openspec/changes/adopt-frontend-lifetimes/verify.md \
    > "$TMPDIR/owned.txt"
  test "$(wc -l < "$TMPDIR/owned.txt")" -eq 13
  # shellcheck disable=SC2046 # fixed repository paths without spaces
  GSETTINGS_BACKEND=memory bunx prettier --write $(cat "$TMPDIR/owned.txt")
  # shellcheck disable=SC2046
  GSETTINGS_BACKEND=memory bunx prettier --check $(cat "$TMPDIR/owned.txt")
  ```

  Expected: exit 0, and `All matched files use Prettier code style!` from the check.

- [ ] 10. Hand over, with slice 1 step 10's block unchanged (it reads this slice's `owned.txt`).
      Expected: the `diff` prints nothing and exits 0 — exactly thirteen ` M` paths, the list above,
      and nothing else.

Planner commit subject:
`refactor(frontend): hand the table's hooks the project's commands instead of the client`.

### Slice 3 — the table takes the project's services, the page composes them, and task 9 closes

Owns (29 paths): `spec.md`, `verify.md`, `tasks.md` (all three under
`openspec/changes/adopt-frontend-lifetimes/`), `docs/superpowers/plans/2026-09-21-batch-4/050-7-frontend-lifetime-map.md`,
and under `apps/wbs/fe-01/src/`: `testing/project-services-of.ts` (new),
`components/wbs/{use-plan-read.ts,wbs-table.tsx,project-page.tsx}`,
`modules/{plan-feed,calendar-markers,plan-writer}/README.md`, `modules/calendar-markers/composition.ts`,
and the seventeen table suites — `components/ui/page-shortcuts.test.tsx` and, under
`components/wbs/`, `gantt-panel`, `optimization-integration`, `plan-cards`, `plan-cells`,
`plan-chart-seam`, `plan-dependencies`, `plan-estimates`, `plan-filter`, `plan-keyboard`,
`plan-layout`, `plan-read-and-write`, `plan-row-dependencies`, `plan-row-render-cost`,
`plan-structure`, `plan-table` and `plan-toolbar` (each `.test.tsx`).

- [ ] 1. Step 0, then the adopted set, the zoned suite, and the page with the router that renders it:

  ```sh
  set -euo pipefail
  cd apps/wbs/fe-01
  # shellcheck disable=SC2046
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

  Expected `status=0` for all three. Rehearsed: adopted 1215; zoned 2·3; page and router 2 files, 78
  tests.

- [ ] 2. **The contract first.** Apply section 7.7 (the scenario "The page composes the table's
      services once per client") and rerun the strict block: exit 0, `passed` unchanged.
- [ ] 3. Apply section 7.8: the new `src/testing/project-services-of.ts` and **the one named fixture
      edit** of this slice, so it is not mistaken for drift — in each of the seventeen suites every
      `<WbsTable … api={X} … />` becomes `<WbsTable … projectServices={projectServicesOf(X)} … />`
      (256 sites; `X` is whatever expression was there, unchanged), and one import line,
      `import { projectServicesOf } from '@/testing/project-services-of';`, is added after the
      `@/testing/live-application` import. No `expect` line, no other prop and no other statement
      changes; Prettier re-wraps a few of the longer elements. **Red checkpoint:**

  ```sh
  set -euo pipefail
  bash "$TMPDIR/run-check.sh" s3-red-typecheck env NX_DAEMON=false bunx nx run wbs-fe-01:typecheck
  cd apps/wbs/fe-01
  bash "$TMPDIR/run-check.sh" s3-red-vitest env TZ=UTC bunx vitest run \
    src/components/wbs/plan-row-dependencies.test.tsx
  bash "$TMPDIR/expect-status.sh" s3-red-typecheck 1
  bash "$TMPDIR/expect-status.sh" s3-red-vitest 1
  ```

  Expected, and rehearsed exactly: typecheck `status=1`, `Found 256 errors in 17 files.`, every one
  `TS2322` at a `<WbsTable` site — 1 in `page-shortcuts`, 3 `gantt-panel`, 7
  `optimization-integration`, 56 `plan-cards`, 31 `plan-cells`, 4 `plan-chart-seam`, 9
  `plan-dependencies`, 6 `plan-estimates`, 15 `plan-filter`, 3 `plan-keyboard`, 23 `plan-layout`, 44
  `plan-read-and-write`, 1 `plan-row-dependencies`, 5 `plan-row-render-cost`, 8 `plan-structure`, 25
  `plan-table`, 15 `plan-toolbar` — the first of them:

  ```text
  apps/wbs/fe-01/src/components/ui/page-shortcuts.test.tsx:155:34 - error TS2322: Type '{ projectId: string; projectServices: ProjectServices; }' is not assignable to type 'IntrinsicAttributes & WbsTableProps'.
  ```

  and Vitest `status=1`, `Test Files 1 failed (1)`, `Tests 5 failed (5)`, all five on
  `Unable to find a label with the text of: Name of 010` — the table, handed no client, draws no
  plan.

- [ ] 4. Apply sections 7.9 (`use-plan-read.ts`'s `WbsTableProps`, `wbs-table.tsx`,
      `project-page.tsx`) and 7.10 (the three READMEs, the markers composition's JSDoc, the lifetime
      map, `tasks.md`), then date the two notes by observation, never by copying a date from this
      packet:

  ```sh
  set -euo pipefail
  observed=$(date -u +%F)
  for note in openspec/changes/adopt-frontend-lifetimes/tasks.md \
    docs/superpowers/plans/2026-09-21-batch-4/050-7-frontend-lifetime-map.md; do
    test -f "$note"
    test "$(grep -c '<observed-date>' "$note")" -eq 1
    sed -i "s/<observed-date>/$observed/" "$note"
    grep -n "observed $observed" "$note"
    if grep -n '<observed-date>' "$note"; then echo "placeholder left in $note" >&2; exit 1; else rc=$?; test "$rc" -eq 1; fi
  done
  ```

  Expected: one line printed per file, exit 0; task 9's box is `[x]`.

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

  Expected `status=0` everywhere: adopted **unchanged** from step 1 (rehearsed 1215 → 1215); zoned
  unchanged; page and router unchanged (78); sandbox unchanged from step 0 (51·687).

  And the client is gone from delivery:

  ```sh
  set -euo pipefail
  git grep -lE "type ProjectApi\b|: ProjectApi\b" -- apps/wbs/fe-01/src/components \
    ':!*.test.ts' ':!*.test.tsx' | tee "$TMPDIR/evidence/s3-client-holders.txt"
  expected=$(printf '%s\n%s' apps/wbs/fe-01/src/components/wbs/project-page.tsx \
    apps/wbs/fe-01/src/components/wbs/use-plan-import.ts)
  test "$(cat "$TMPDIR/evidence/s3-client-holders.txt")" = "$expected"
  ```

  Expected: exactly those two paths — the page's catalog and its import — exit 0. On this slice's
  base the same command also lists `use-plan-read.ts` (`WbsTableProps.api`), and on packet g's tree it
  listed ten files: those three, `plan-live.ts`, `plan-toolbar.tsx` and five hooks.

- [ ] 6. Durable lint (`s3-lint`), expected `status=0`.
- [ ] 7. The three proofs of section 8.3 (`t1`, `t2` on the table, `q1` on the page); every fault
      first, then the comments at the named sites.
- [ ] 8. Rerun the page pair (`s3-final-page`) and step 0c's preferences and sandbox commands
      (`s3-final-*`): unchanged from step 5.
- [ ] 9. `verify.md` entry. Then owned-file Prettier over the twenty-nine paths from this list (step 10
      reuses it), `nx format:check --all` again (`s3-format-after`), and the strict OpenSpec block —
      all after the evidence edit. Never a repository-wide format **write**.

  ```sh
  set -euo pipefail
  printf '%s\n' \
    apps/wbs/fe-01/src/components/ui/page-shortcuts.test.tsx \
    apps/wbs/fe-01/src/components/wbs/gantt-panel.test.tsx \
    apps/wbs/fe-01/src/components/wbs/optimization-integration.test.tsx \
    apps/wbs/fe-01/src/components/wbs/plan-cards.test.tsx \
    apps/wbs/fe-01/src/components/wbs/plan-cells.test.tsx \
    apps/wbs/fe-01/src/components/wbs/plan-chart-seam.test.tsx \
    apps/wbs/fe-01/src/components/wbs/plan-dependencies.test.tsx \
    apps/wbs/fe-01/src/components/wbs/plan-estimates.test.tsx \
    apps/wbs/fe-01/src/components/wbs/plan-filter.test.tsx \
    apps/wbs/fe-01/src/components/wbs/plan-keyboard.test.tsx \
    apps/wbs/fe-01/src/components/wbs/plan-layout.test.tsx \
    apps/wbs/fe-01/src/components/wbs/plan-read-and-write.test.tsx \
    apps/wbs/fe-01/src/components/wbs/plan-row-dependencies.test.tsx \
    apps/wbs/fe-01/src/components/wbs/plan-row-render-cost.test.tsx \
    apps/wbs/fe-01/src/components/wbs/plan-structure.test.tsx \
    apps/wbs/fe-01/src/components/wbs/plan-table.test.tsx \
    apps/wbs/fe-01/src/components/wbs/plan-toolbar.test.tsx \
    apps/wbs/fe-01/src/components/wbs/project-page.tsx \
    apps/wbs/fe-01/src/components/wbs/use-plan-read.ts \
    apps/wbs/fe-01/src/components/wbs/wbs-table.tsx \
    apps/wbs/fe-01/src/modules/calendar-markers/README.md \
    apps/wbs/fe-01/src/modules/calendar-markers/composition.ts \
    apps/wbs/fe-01/src/modules/plan-feed/README.md \
    apps/wbs/fe-01/src/modules/plan-writer/README.md \
    apps/wbs/fe-01/src/testing/project-services-of.ts \
    docs/superpowers/plans/2026-09-21-batch-4/050-7-frontend-lifetime-map.md \
    openspec/changes/adopt-frontend-lifetimes/specs/adopt-frontend-lifetimes/spec.md \
    openspec/changes/adopt-frontend-lifetimes/tasks.md \
    openspec/changes/adopt-frontend-lifetimes/verify.md \
    > "$TMPDIR/owned.txt"
  test "$(wc -l < "$TMPDIR/owned.txt")" -eq 29
  # shellcheck disable=SC2046 # fixed repository paths without spaces
  GSETTINGS_BACKEND=memory bunx prettier --write $(cat "$TMPDIR/owned.txt")
  # shellcheck disable=SC2046
  GSETTINGS_BACKEND=memory bunx prettier --check $(cat "$TMPDIR/owned.txt")
  ```

  Expected: exit 0, and `All matched files use Prettier code style!` from the check.

- [ ] 10. Hand over, with slice 1 step 10's block unchanged (it reads this slice's `owned.txt`).
      Expected: the `diff` prints nothing and exits 0 — exactly twenty-eight ` M` paths and one `??`
      (`apps/wbs/fe-01/src/testing/project-services-of.ts`), the list above, and nothing else.

Planner commit subject:
`refactor(frontend): hand the table the project's services, composed by the page, and close task 9`.

### Verification record entries

Each slice appends one entry to `openspec/changes/adopt-frontend-lifetimes/verify.md`, headed
`## Packet 050.7h, slice N — <what the slice did>`, containing only its own observations: the attempt
id and starting hash; step 0's baselines as numbers; every command's status; the red checkpoint's own
diagnostics (or, for slice 2, that it has none by design, and the markers script's printed line);
the green counts; every proof of that slice with its observed message; and what stayed **pending
planner verification** — `wbs-fe-01:test`, `wbs-fe-01:test:unit`, `wbs-fe-01:build`, `wbs-fe-01:e2e`,
`tool-devsync:test` and the host gate. Evidence references are basenames relative to that attempt's
evidence directory, never absolute paths. Do not read, quote or restate an earlier entry.

### Dispatch

One attempt per slice, from the reviewed packet, with no network. The base of slice 1 is the planning
lineage that contains packet g's last slice **and** this packet — main after g's PR merged with this
packet's branch. That base holds packet g's real commits, which differ from the rehearsal tree this
packet was cut against (`c79ec665`) by g's `Proof:` comments and verification record: before the first
dispatch the planner reruns section 9.1's script on it with `git archive <base>` (section 9.1 also
records the run against a copy with every one of g's comment sites filled), and the `index` lines in
the diffs are informational (`git apply` without `--index` or `--3way` ignores them). This block holds
the only absolute paths in this document.

```sh
# Slice 1, from the reviewed base; G5 is packet g's slice-5 planner commit.
/home/df/wd/puni/puni-plan/exec/run-executor.sh \
  050-7-h-project-api-ports 1 <reviewed-base-sha> \
  --batch batch-6 \
  --require-ancestor <G5> \
  --slice-note 'reviewed base <reviewed-base-sha>' \
  --preserve evidence

# Slices 2 and 3, each into the same clone once the previous slice is reviewed
# and committed; N is the slice, P the previous slice's planner commit.
/home/df/wd/puni/puni-plan/exec/run-executor.sh \
  050-7-h-project-api-ports N P \
  --batch batch-6 \
  --require-ancestor <G5> \
  --resume --require-ancestor P \
  --slice-note 'reviewed base P' \
  --preserve evidence
```

No `--seed`: no slice reads another attempt's evidence. No `--network`: nothing reaches a host.
`--slice-note` is load-bearing: it is the only channel by which the reviewed SHA reaches the executor
without passing through the clone, and step 0a reads it.

## 7. The code

The [packet fixtures](050-7-h-project-api-ports-fixtures.tar.gz) contain the nine code patches,
`markers-memo.ts` and thirteen fault patches. Step 0b unpacks them. Section 9.1 records the run
that applies the code patches and script in order on a copy of the base. None carries a `Proof:`
comment, and none edits one.

### 7.1 `spec.md` — slice 1, the new requirement

`patches/01.diff`

### 7.2 `plan-commands.feature.test.ts` and `composition.test.ts` (**new**), and the named fixture edit in `plan-refresh.test.ts` and `plan-refresh-stream.test.ts` — slice 1

The recording port answers every route with a promise of its own that never settles: what the
examples are about happens when a command is called, and whose promise comes back is asserted by
identity. The composition examples run the real feed over `fakeProjectApi()` and record the client
with `recordCalls`.

`patches/02.diff`

### 7.3 `modules/plan-commands/*`, `modules/project/*` (**new**), `plan-refresh.ts`, `plan-feed/composition.ts`, `use-plan-read.ts` and `vitest.node-suites.ts` — slice 1

`patches/03.diff`

### 7.4 `spec.md` — slice 2, the scenario for the table's gestures

`patches/04.diff`

### 7.5 `use-plan-read.ts`, `wbs-table.tsx`, the five hooks, `plan-toolbar.tsx`, `plan-live.ts` and the two columns — slice 2

`wbs-table.tsx` composes `projectServicesOver(api)` in a memo keyed on `api` and binds `commands` in
a memo keyed on `[projectServices, projectId]`; everything below receives one of the two. Every
dependency list that named `api` names `commands` or `projectServices` in its place, and `projectId`
leaves the lists (and the two hooks' parameters) whose callbacks no longer read it.

`patches/05.diff`

### 7.6 The markers memo in `use-plan-read.ts` — slice 2, a script

Packet g's slice 5 writes a `// Proof:` comment directly above this memo's `announceRefusal:
refusals.publish,` (its fault `m1`), dated and worded by its executor. This slice changes the lines on
both sides of it — the factory, the `api` member, the `isActiveReader` guard and the dependency list
— so no diff can carry context that matches both the rehearsal tree and the tree the executor gets.
The script matches the memo as slice 1 leaves it, with **any** run of `//` lines in that one position
captured and written back unchanged, requires exactly one match, and writes the result section 7.5's
diff was cut against. Section 9.1 runs it on the rehearsal base (0 comment lines) and on a copy with
g's comment sites filled (2 lines kept).

`markers-memo.ts`

### 7.7 `spec.md` — slice 3, the scenario for the page's composition

`patches/06.diff`

### 7.8 `src/testing/project-services-of.ts` (**new**) and the seventeen table suites — slice 3, the named fixture edit

`patches/07.diff`

### 7.9 `use-plan-read.ts` (`WbsTableProps`), `wbs-table.tsx` and `project-page.tsx` — slice 3

`patches/08.diff`

### 7.10 The three module READMEs, `calendar-markers/composition.ts`, the lifetime map and `tasks.md` — slice 3

`patches/09.diff`

## 8. Proofs

Every fault below was injected for real in the planner's rehearsal on 2026-09-24, on the final
rehearsal commit (the files each fault touches are the same bytes there as on the slice that owns
it): its named test watched failing, the file restored and compared, the test rerun green, before the
next fault. The executor repeats each one and writes the adjacent `Proof:` comment **only after
observing its own failure**, dated with its own observed date (`date -u +%F`) — never 2026-09-24,
never before the observation. Each slice runs **all** of its faults first and writes its comments
afterwards, so every fault patch below still applies.

**Where the comments may go.** A comment is written only into a file no later slice's patch touches:
`use-plan-read.ts` and `wbs-table.tsx` are patched again in slice 3, so their faults (`t1`, `t2`) are
slice 3's; `use-plan-dependencies.ts` (`d1`) is final after slice 2, and the two slice-1 modules
(`p1`–`p5`, `k1`–`k4`) after slice 1.

Select the slice and run its test filters before injecting faults. The check writes the verified records to `$TMPDIR/proofs.txt`.

```sh
packet=docs/superpowers/plans/2026-09-21-batch-6/050-7-h-project-api-ports.md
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
the first fault whose named test passes (`test "$status" -eq 1`), **after** that file has been
restored and compared — then preamble rule 20 applies: re-read the table, redo that fault once by
hand, and stop if it still passes. Every command inside reads `/dev/null`, so nothing it runs can
consume the records the loop is reading. Extra failing tests are recorded, not a stop.

**The comment** names the injected fault and the observed failure, as a `//` line comment directly
above the line the table names, for example:

```ts
// Proof: on <observed date>, sending `freezeProject` to `unfreezeProject` here failed `sends every
// project command to the project it was bound to, with the rest as given` on the route received.
```

Two faults that share a site share one comment block, one sentence each (`p1` and `p3`). Where an
existing `Proof:` comment sits at the site, the new sentence is added below it as its own `// Proof:`
line and the existing lines are not edited; none of this packet's thirteen sites has one.

### 8.1 Slice 1 — the commands (`modules/plan-commands/plan-commands.feature.ts`) and the composition root (`modules/project/composition.ts`)

The records for `$TMPDIR/proofs.txt`:

```text
p1
apps/wbs/fe-01/src/modules/plan-commands/plan-commands.feature.ts
src/modules/plan-commands/plan-commands.feature.test.ts
sends every project command to the project it was bound to, with the rest as given
p2
apps/wbs/fe-01/src/modules/plan-commands/plan-commands.feature.ts
src/modules/plan-commands/plan-commands.feature.test.ts
passes every work-item command through unchanged, leaving out what the caller left out
p3
apps/wbs/fe-01/src/modules/plan-commands/plan-commands.feature.ts
src/modules/plan-commands/plan-commands.feature.test.ts
reaches each route when it is called, not when the commands were built
p4
apps/wbs/fe-01/src/modules/plan-commands/plan-commands.feature.ts
src/modules/plan-commands/plan-commands.feature.test.ts
sends every project command to the project it was bound to, with the rest as given
p5
apps/wbs/fe-01/src/modules/plan-commands/plan-commands.feature.ts
src/modules/plan-commands/plan-commands.feature.test.ts
passes every work-item command through unchanged, leaving out what the caller left out
k1
apps/wbs/fe-01/src/modules/project/composition.ts
src/modules/project/composition.test.ts
binds each project’s commands to that project, over the same client
k2
apps/wbs/fe-01/src/modules/project/composition.ts
src/modules/project/composition.test.ts
reaches the client at the moment of each call, not when it was composed
k3
apps/wbs/fe-01/src/modules/project/composition.ts
src/modules/project/composition.test.ts
reads the reader’s project through the one client, and nothing before it is asked
k4
apps/wbs/fe-01/src/modules/project/composition.ts
src/modules/project/composition.test.ts
writes the reader’s calendar markers through the one client
```

Every fault fails its named test, exit 1. Observed, as rehearsed:

| Id   | Fault                                                                 | Suite › test                                                                                                               | Observed (`Tests` line, and the fact)                                                                                                                             | Comment above                                                                           |
| ---- | --------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------- |
| `p1` | `freezeProject` sent to the `unfreezeProject` route                   | `plan-commands.feature.test.ts` › `sends every project command to the project it was bound to, with the rest as given`     | `1 failed \| 2 skipped (3)`; `expected [ [ 'undo', 'p1' ], …(17) ] to strictly equal […]`, whose diff has `- "freezeProject"` / `+ "unfreezeProject"`             | `freezeProject: (...rest) => routes.freezeProject(projectId, ...rest),`                 |
| `p2` | a work-item route handed the project in place of the work item        | `plan-commands.feature.test.ts` › `passes every work-item command through unchanged, leaving out what the caller left out` | `1 failed \| 2 skipped (3)`; `expected [ …(16) ] to strictly equal [ …(16) ]`, diff `- "w1"` / `+ "p1"`                                                           | `patchWorkItem: (...args) => routes.patchWorkItem(...args),`                            |
| `p3` | the route bound when the commands are built                           | `plan-commands.feature.test.ts` › `reaches each route when it is called, not when the commands were built`                 | `1 failed \| 2 skipped (3)`; `expected [ 'patch:w1' ] to deeply equal [ 'freeze:p1', 'patch:w1' ]` — the replaced route never heard the call                      | `freezeProject: (...rest) => routes.freezeProject(projectId, ...rest),` (with `p1`)     |
| `p4` | the route's promise wrapped in another                                | `plan-commands.feature.test.ts` › `sends every project command to the project it was bound to, with the rest as given`     | `1 failed \| 2 skipped (3)`; `exportPlan: expected Promise{…} to be Promise{…}`                                                                                   | `exportPlan: (...rest) => routes.exportPlan(projectId, ...rest),`                       |
| `p5` | `setStatus` passes its optional `factStart` even when it was left out | `plan-commands.feature.test.ts` › `passes every work-item command through unchanged, leaving out what the caller left out` | `1 failed \| 2 skipped (3)`; `expected [ …(16) ] to strictly equal [ …(16) ]`, diff `+ undefined,`                                                                | `setStatus: (...args) => routes.setStatus(...args),`                                    |
| `k1` | the first project's commands handed out for every project             | `composition.test.ts` › `binds each project’s commands to that project, over the same client`                              | `1 failed \| 3 skipped (4)`; `expected [ 'p1', 'p1' ] to deeply equal [ 'p1', 'p2' ]`                                                                             | `planCommandsFor: (projectId) => createPlanCommands({ projectId, routes: client }),`    |
| `k2` | the ports cut as a copy of the client taken when composed             | `composition.test.ts` › `reaches the client at the moment of each call, not when it was composed`                          | `1 failed \| 3 skipped (4)`; `expected [] to deeply equal [ 'tree:p1', 'arrange:p1' ]`                                                                            | `return {` in `projectServicesOver`                                                     |
| `k3` | the feed read through a second client                                 | `composition.test.ts` › `reads the reader’s project through the one client, and nothing before it is asked`                | `1 failed \| 3 skipped (4)`; `expected null not to be null` — no tree ever arrived (the wait gives up after a second)                                             | `planFeedFor: (reader) => planFeedForReader({ ...reader, routes: client }),`            |
| `k4` | the marker gestures written through a second client                   | `composition.test.ts` › `writes the reader’s calendar markers through the one client`                                      | `1 failed \| 3 skipped (4)`; `Error: refused: WbsRequestError: Failed to parse URL from /api/projects/p1/calendar-markers` — the second client's request, refused | `calendarMarkersFor: (reader) => calendarMarkersForReader({ ...reader, api: client }),` |

#### Proof p1 — `freezeProject` sent to the `unfreezeProject` route

`mutations/p1.diff`

#### Proof p2 — a work-item route handed the project in place of the work item

`mutations/p2.diff`

#### Proof p3 — the route bound when the commands are built

`mutations/p3.diff`

#### Proof p4 — the route's promise wrapped in another

`mutations/p4.diff`

#### Proof p5 — `setStatus` passes its optional `factStart` even when it was left out

`mutations/p5.diff`

#### Proof k1 — the first project's commands handed out for every project

`mutations/k1.diff`

#### Proof k2 — the ports cut as a copy of the client taken when composed

`mutations/k2.diff`

#### Proof k3 — the feed read through a second client

`mutations/k3.diff`

#### Proof k4 — the marker gestures written through a second client

`mutations/k4.diff`

### 8.2 Slice 2 — the typed dependency list's guard (`components/wbs/use-plan-dependencies.ts`)

The records for `$TMPDIR/proofs.txt`:

```text
d1
apps/wbs/fe-01/src/components/wbs/use-plan-dependencies.ts
src/components/wbs/plan-read-and-write.test.tsx
keeps an old dependency-list refusal out of its busy API replacement
```

| Id   | Fault                                                     | Suite › test                                                                                            | Observed (`Tests` line, and the fact)                                                                                                                | Comment above                                                             |
| ---- | --------------------------------------------------------- | ------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------- |
| `d1` | the list's answer counted as current whoever holds it now | `plan-read-and-write.test.tsx` › `keeps an old dependency-list refusal out of its busy API replacement` | `1 failed \| 87 skipped (88)`; `expect(element).toHaveAttribute("aria-busy", "true")` — the old client's answer lowered the replacement's busy state | `const isCurrent = () => activeCommands.current === owner;` in `dependOn` |

#### Proof d1 — the list's answer counted as current whoever holds it now

`mutations/d1.diff`

### 8.3 Slice 3 — the table's commands and guard, and the page's composition

The records for `$TMPDIR/proofs.txt`:

```text
t1
apps/wbs/fe-01/src/components/wbs/wbs-table.tsx
src/components/wbs/plan-table.test.tsx
keeps an add burst and its refetch inside the project where it started
t2
apps/wbs/fe-01/src/components/wbs/use-plan-read.ts
src/components/wbs/plan-read-and-write.test.tsx
does not spend an old API success against its busy replacement
q1
apps/wbs/fe-01/src/components/wbs/project-page.tsx
src/components/wbs/project-page.test.tsx
recovers a persistent resume_ack without replacing the registered socket
```

| Id   | Fault                                                                | Suite › test                                                                                         | Observed (`Tests` line, and the fact)                                                                                                                          | Comment above                                                                                 |
| ---- | -------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------- |
| `t1` | the table's commands not rebound when its project changes            | `plan-table.test.tsx` › `keeps an add burst and its refetch inside the project where it started`     | `1 failed \| 46 skipped (47)`; `expected [ 'p1', 'p1' ] to deeply equal [ 'p1', 'p2' ]` — `p2`'s add went to `p1`                                              | `[projectServices, projectId],` in `WbsTable`'s `commands` memo                               |
| `t2` | the writer's reader test compares the project only, not the services | `plan-read-and-write.test.tsx` › `does not spend an old API success against its busy replacement`    | `1 failed \| 87 skipped (88)`; `expected 'false' to be 'true'` — the old client's success cleared the replacement's busy state                                 | the writer memo's `isActiveReader: () =>` (inside `createPlanWriter({`) in `use-plan-read.ts` |
| `q1` | the page composes on every render instead of once per client         | `project-page.test.tsx` › `recovers a persistent resume_ack without replacing the registered socket` | `1 failed \| 72 skipped (73)`; `expected 3 to be 2` — a third tree read: a render of the page composed new services, and the table opened a new feed over them | `const projectServices = useMemo(() => projectServicesOver(api), [api]);` in `ProjectPage`    |

#### Proof t1 — the table's commands not rebound when its project changes

`mutations/t1.diff`

#### Proof t2 — the writer's reader test compares the project only, not the services

`mutations/t2.diff`

#### Proof q1 — the page composes on every render instead of once per client

`mutations/q1.diff`

## 9. Verification

### 9.1 Every fenced diff applies, extracted from this document, in slice order

The original rehearsal extracted the diffs from this document. Its replay now loads the same
bytes from the packet fixtures. Apply the diffs and script in slice order and check each fault
patch against the result, both on the rehearsal base and with every comment site from packet g
already filled. The script below proves both; it was run
after the final Prettier `--check` of this document. `fill=1` inserts a two-line `// Proof:` comment
above each of those sites, anchored on the line packet g's section 8 names: in `use-plan-read.ts` its
`s5`, `s3`, `s1`, `s2`, `t3`, `t1`, `t2` and `m1`, in `plan-feed/composition.ts` its `f1` and `s4`, and
in `project-page.tsx` its `q1` and `q2` — twelve sites, twenty-four lines.

```sh
set -euo pipefail
packet=docs/superpowers/plans/2026-09-21-batch-6/050-7-h-project-api-ports.md
base=c79ec665995485dda82c9a5f517f5dd0ea483520
# Inserts a two-line comment above the first line whose trimmed text is exactly $2.
fill_above() {
  file=$1
  anchor=$2
  test -f "$file"
  awk -v a="$anchor" '
    { t = $0; sub(/^ +/, "", t) }
    !done && t == a {
      match($0, /^ */); ind = substr($0, 1, RLENGTH)
      print ind "// Proof: simulated, standing where packet g writes one; the words are"
      print ind "// not knowable from here."
      done = 1
    }
    { print }
  ' "$file" > "$file.filled"
  mv "$file.filled" "$file"
}
for fill in 0 1; do
  work=$(mktemp -d "${TMPDIR:?}/extract-XXXXXX")
  mkdir -p "$work/patches" "$work/mutations" "$work/tree"
  bash "$(dirname -- "$packet")/unpack-project-api-ports.sh" "$work"
  count=$(find "$work/patches" -name '*.diff' | wc -l)
  echo "fill=$fill extracted=$count"
  test "$count" -eq 9
  count=$(find "$work/mutations" -name '*.diff' | wc -l)
  echo "fill=$fill fault-patches=$count"
  test "$count" -eq 13
  # A real repository holding exactly the base tree, so --check has something to check against.
  git archive "$base" | tar -x -C "$work/tree"
  if [ "$fill" -eq 1 ]; then
    read_hook=apps/wbs/fe-01/src/components/wbs/use-plan-read.ts
    feed=apps/wbs/fe-01/src/modules/plan-feed/composition.ts
    page=apps/wbs/fe-01/src/components/wbs/project-page.tsx
    (
      cd "$work/tree"
      fill_above "$read_hook" "() => (treeFailure === null ? null : refusalSentence(treeFailure.cause)),"
      fill_above "$read_hook" "treeReadProject.current = projectId;"
      fill_above "$read_hook" "rowPlacements.current = placements;"
      fill_above "$read_hook" "if (next.steps !== previous.steps) settleAgainstSteps(next.steps);"
      fill_above "$read_hook" "pushToast({"
      fill_above "$read_hook" "text: 'sentence' in refusal ? refusal.sentence : refusalSentence(refusal.cause),"
      fill_above "$read_hook" "focusIntent.current.commandIssued();"
      fill_above "$read_hook" "announceRefusal: refusals.publish,"
      fill_above "$feed" "announceRefusal: refusals.publish,"
      fill_above "$feed" "setConnected: plan.reportConnection,"
      fill_above "$page" "onPresence: projectPresence.reportUsers,"
      fill_above "$page" "projectPresence.reportConnection(connected);"
      filled=$(cat "$read_hook" "$feed" "$page" | grep -c 'Proof: simulated')
      echo "fill=1 filled-sites=$filled"
      test "$filled" -eq 12
    )
  fi
  git -C "$work/tree" init -q
  git -C "$work/tree" add -A
  git -C "$work/tree" -c user.email=x@example.invalid -c user.name=x commit -qm base
  # --check and apply are SEPARATE commands: joined with && under set -e, a failed
  # check does not stop the shell and a later iteration can still reach the end.
  for n in 01 02 03 04 05; do
    git -C "$work/tree" apply --check "$work/patches/$n.diff"
    git -C "$work/tree" apply "$work/patches/$n.diff"
  done
  (cd "$work/tree" && bun "$work/markers-memo.ts" apps/wbs/fe-01/src/components/wbs/use-plan-read.ts)
  for n in 06 07 08 09; do
    git -C "$work/tree" apply --check "$work/patches/$n.diff"
    git -C "$work/tree" apply "$work/patches/$n.diff"
  done
  echo "fill=$fill all 9 applied, the script between 05 and 06"
  for m in "$work"/mutations/*.diff; do
    git -C "$work/tree" apply --check "$m"
  done
  echo "fill=$fill all 13 fault patches check against the result"
  git -C "$work/tree" status --porcelain --untracked-files=all | wc -l
done
```

Observed on 2026-09-24, after the final Prettier `--check`:

```text
fill=0 extracted=9
fill=0 fault-patches=13
markers memo rewritten, 0 comment lines kept
fill=0 all 9 applied, the script between 05 and 06
fill=0 all 13 fault patches check against the result
50
fill=1 extracted=9
fill=1 fault-patches=13
fill=1 filled-sites=12
markers memo rewritten, 2 comment lines kept
fill=1 all 9 applied, the script between 05 and 06
fill=1 all 13 fault patches check against the result
50
```

`git apply --check` prints nothing on success, which is why the script's own `echo` lines are the
evidence and why every count is asserted rather than printed. The last line of each run is the number
of paths the patches and the script change against the base: fifty — every owned path of the three
slices but `verify.md`, which the executor writes. The `fill=0` tree was then compared file by file
with the rehearsal's final commit: all fifty byte-identical (that commit holds the same two
`<observed-date>` placeholders, in `tasks.md` and the lifetime map, that slice 3 step 4 replaces). In
the `fill=1` run the script printed `2 comment lines kept`, the simulated lines survived every patch
in place — the markers memo reads `isActiveReader`, the two kept lines, then `announceRefusal` — and
the fault patches still check.

**Replayed on the real packet g tree.** The round-1 reviewer reran this script with
`base=03f81a6f` — packet g's real lane merged, its real `Proof:` comments at all twelve sites: all
nine patches applied in order, the script printed `markers memo rewritten, 3 comment lines kept`, all
thirteen fault patches checked clean, fifty paths; so the `fill=1` simulation's caveat (section 9.5)
is discharged for that tree. The planner still reruns it on the dispatch base itself.

**A failed check stops the run**: the same form is packet g's section 9.1, where the `&&` variant was
rehearsed printing its success line after `error: patch failed` and exiting 0, and the two-line form
exiting 1 before any success line.

Every **intermediate** tree typechecks: `wbs-fe-01:typecheck` exit 0 on each of the three rehearsal
commits, before it was made, and each was committed with the hooks on. Exactly two trees do not: the
red checkpoints of slices 1 and 3, each after that slice's contract and test patches and before its
implementation (section 6 gives each one's diagnostics). A red is rebuilt only from the previous
slice's tree plus that slice's test patch, never by reverse-applying patches on a later tree.

### 9.2 The strict OpenSpec block, reproduced

```sh
set -euo pipefail
mkdir -p "$TMPDIR/evidence"
report=$(mktemp "$TMPDIR/evidence/openspec-validation.XXXXXX.json")
bash docs/superpowers/plans/checks/validate-openspec.sh "$report"
```

The rehearsal command guard refused `rm -f`.
Rehearsed on the base and after every slice: `{"items":114,"passed":114,"failed":0}` each time — the
new requirement and its three scenarios live in a document that already counted as one item.

### 9.3 Commands actually run, and what each reported

All on 2026-09-24, by this packet's author, on a rehearsal branch cut at `c79ec665` where each slice
was laid down from exactly the files these patches produce and then committed **with the hooks on**
(lefthook passed for all three commits), not inside an executor sandbox: `1dc96558` (slice 1),
`c668a636` (slice 2) and `3d620a6b` (slice 3), on the throwaway branch `rehearse/050-7-h`. Each red was rebuilt from
the previous slice's commit plus that slice's contract and test patches only; each fault was injected
into the final commit, whose bytes in every faulted file equal the owning slice's.

| Check                                  | Base `c79ec665` | Slice 1                         | Slice 2        | Slice 3                        |
| -------------------------------------- | --------------- | ------------------------------- | -------------- | ------------------------------ |
| sandbox node suite (files·tests)       | 49·680          | 51·687                          | 51·687         | 51·687                         |
| preferences suite                      | 4·39            | 4·39                            | 4·39           | 4·39                           |
| zoned (Auckland)                       | 2·3             | 2·3                             | 2·3            | 2·3                            |
| feed set (slice 1's `s1-*-feed`)       | 8·58            | 10·65                           | 10·65          | 10·65                          |
| adopted set, serial                    | 20·1215         | —                               | 20·1215        | 20·1215                        |
| red typecheck                          | —               | exit 1, 47 errors in 4 files    | none by design | exit 1, 256 errors in 17 files |
| red Vitest                             | —               | `Tests 14 failed (14)`, 3 files | none by design | `Tests 5 failed (5)`, 1 file   |
| typecheck on the slice's commit        | 0               | 0                               | 0              | 0                              |
| faults observed failing, file restored | —               | 9 of 9                          | 1 of 1         | 3 of 3                         |
| strict OpenSpec                        | 114 · 114 · 0   | 114 · 114 · 0                   | 114 · 114 · 0  | 114 · 114 · 0                  |

(`49·680` is 49 files, 680 tests.) Every proof filter was run on the final tree first and matched
exactly one test — thirteen faults over eleven distinct titles — and the thirteen faults were then run
through section 8's own loop, extracted from this document, each `status=1` with its table's `Tests`
line, each restore `cmp`-identical, each green rerun `status=0`, the working tree clean afterwards.

**The four guards section 3.8 carries.** Each services comparison removed in turn — the feed's
`isActiveReader`, `refreshResourcesOrMarkStale`'s guard, `stepStack`'s `isCurrent`, and the markers'
`isActiveReader` — and the twenty adopted files run serially against each of the first three (the
fourth against `plan-chart-seam.test.tsx` and `gantt-panel.test.tsx`, the two suites that drive the
markers): `Tests 1215 passed (1215)` three times and `265 passed (265)` once. Not proved; recorded.

On the final commit: `git grep -lE "type ProjectApi\b|: ProjectApi\b" -- apps/wbs/fe-01/src/components
':!*.test.ts' ':!*.test.tsx'` lists `project-page.tsx` and `use-plan-import.ts` only (ten files on the
base); `wbs-fe-01:lint` exit 0; `nx format:check --all` exit 0; `wbs-fe-01:build` exit 0 (`✓ built in 885ms`); `tool-devsync:test` 366 pass, 0 fail; `wbs-fe-01:test:unit` 53 files, 710 tests and `wbs-fe-01:test` UTC 140 files, 3054 tests, zoned 2 · 3 — against the base's 51·703 and 138·3047, each exit 0 (section 9.4).

### 9.4 Planner-only, with the expected relative delta

The sandbox cannot run these: three tests in two files spawn `bun` from Node, there is no browser, a
build writes outside the attempt's lane, and devsync writes Git objects.

| Check                                                                                                                                                                                            | Expected, relative to the base                                                                                                                                  | Planner's own rehearsal                                                                                       |
| ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | --------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------- |
| `NX_DAEMON=false env -u CLAUDECODE -u CLAUDE_CODE_ENTRYPOINT bunx nx run wbs-fe-01:test:unit`                                                                                                    | slice 1 **+ 2 files, + 7 tests**; slices 2 and 3 unchanged                                                                                                      | base 51 files, 703 tests; final commit 53 files, 710 tests; exit 0 both                                       |
| `NX_DAEMON=false env -u CLAUDECODE -u CLAUDE_CODE_ENTRYPOINT bunx nx run wbs-fe-01:test`                                                                                                         | UTC: slice 1 **+ 2 files, + 7 tests**; slices 2 and 3 unchanged. Auckland zoned unchanged                                                                       | base UTC 138 files, 3047 tests, zoned 2 · 3; final commit UTC 140 files, 3054 tests, zoned 2 · 3; exit 0 both |
| `NX_DAEMON=false bunx nx run wbs-fe-01:build`                                                                                                                                                    | exit 0 after each slice                                                                                                                                         | exit 0 on the final commit, `✓ built in 885ms`                                                                |
| `NX_DAEMON=false env -u CLAUDECODE -u AGENT bunx nx run tool-devsync:test --skip-nx-cache`, with the slice committed or staged                                                                   | unchanged; no project target, no module index block; the two new module READMEs are swept as current documents, which pins coverage and no count                | 366 pass, 0 fail, exit 0 on the final commit, the slices committed                                            |
| `CI=1 E2E_PORT_SHIFT=<a multiple of 300 clear of every live run, checked with ss -ltn> NX_DAEMON=false env -u CLAUDECODE -u CLAUDE_CODE_ENTRYPOINT -u AGENT bunx nx run wbs-fe-01:e2e -- <spec>` | exit 0, unchanged, after slices 2 and 3 — every spec that edits a plan, since every write now goes through `PlanCommands`; slice 1 wires nothing a browser sees | **Pending planner verification.** Not run in this rehearsal.                                                  |
| the same target **unfiltered**, on its own shift, on the final integration commit                                                                                                                | exit 0. The batch README's "Integration verification" requires the whole frontend browser suite once a frontend change lands                                    | **Pending planner verification.** Not run, not waived.                                                        |
| `bin/h2puni-gate.sh <sha>`                                                                                                                                                                       | exit 0 on the shared build host                                                                                                                                 | **Not run**; reported as pending, never as passed.                                                            |

`env -u CLAUDECODE -u CLAUDE_CODE_ENTRYPOINT` is not decoration: `CLAUDECODE=1` changes Bun's test
output and fails thirteen unrelated tests in this repository.

### 9.5 What none of this proves

- No browser ran. The Chromium checks are the planner's and are pending, not waived.
- Four of the table's guards changed operand without a test that can reach their window (section
  3.8); the rehearsal shows no existing test notices their removal.
- The composition root narrows by type only; nothing at run time stops a module that casts its port
  back to the client (task 13's checks).
- The `fill=1` run proves the patches survive comments **at** packet g's twelve named sites; it cannot
  prove anything about a comment g's executor wrote somewhere else, or about a Prettier re-wrap of a
  line this packet uses as context. The planner's rerun of section 9.1 on the real base is what
  proves that.
- The table suites reach the composition through a test cache, not through the page; only the two
  page suites exercise the page's memo.

## 10. Stop conditions

Each is false on the real starting tree, checked on 2026-09-24.

1. Step 0a's status is not empty, or `base` differs from the slice note's SHA. Stop: the clone is not
   the tree this packet was reviewed against.
2. Step 0b extracts other than 9 patches, a `markers-memo.ts` of other than 27 lines, or other
   than 13 fault patches. Stop: this document is not the one reviewed.
3. A patch fails `git apply --check`, or section 7.6's script prints anything but its one line or
   exits non-zero. Stop and report the exact error; never hand-edit a file into shape.
4. A baseline (step 0c or a slice's step 1) exits non-zero. Stop, except for the known cases in 11.
5. A red checkpoint shows **no** failure, or different diagnostics than section 6 names. Either means
   the tests did not land as written.
6. An adopted-set green run differs from its step-1 number by anything at all, in slice 2 or 3. Stop:
   a "behaviour-neutral" move changed behaviour.
7. A proof filter matches zero tests, or more than one. Stop.
8. A fault leaves its named test passing. Restore, re-read the table, redo once; if it still passes,
   stop — the check may not be where this packet says it is.
9. The strict OpenSpec block exits non-zero, or `passed` falls below step 0's number.
10. Slice 3's client-holder check lists anything but its two paths. Stop: delivery still reaches the
    client somewhere.
11. **Known, not this packet's:** in `claims.db.test.ts`, the test
    `bounds terminal lock contention and retries until a held write commits` failing; a single
    `Test timed out in 5000ms` in one of the twenty
    adopted files during a serial run on a loaded host; or a `DiBagCloseCancelledError`
    (`DI_BAG_CLOSE_TIMEOUT`) from the `live-application` fixture's own `afterEach` retirement. Record
    it, rerun **that file alone once**, and stop only if it fails again.
12. At hand-over, the status shows any path outside the slice's own list. Stop.
13. Anything asks for a `git` state change in the clone, a network call, a browser, or `--no-verify`.

## 11. Out of lane

- Packet g's files and what it fixed: `modules/channel.ts`, `plan-writer/busy-store.ts`,
  `plan-feed/delivered-plan-store.ts`, `plan-feed/presence-store.ts`, their model tests,
  `use-channel-listener.ts`, `use-snapshot-changes.ts`, the store-and-port members of
  `PlanFeedForReader` (`plan`, `refusals`) and `PlanWriterHost` (`busy`, `commandsIssued`,
  `refusals`), packet g's rows of `vitest.node-suites.ts`, and its requirement in `spec.md`.
  `use-plan-read.ts` and `plan-feed/composition.ts` are edited here only where section 7 says, and
  every `Proof:` comment packet g wrote in them is left as it is — the reason section 7.6 is a script.
- `modules/plan-feed/{contract,plan-feed.feature,plan-feed.resource}.ts`,
  `modules/calendar-markers/{contract,calendar-markers.feature,calendar-markers.resource}.ts`,
  `modules/plan-writer/*.ts`, `modules/directory*/*`, `modules/preferences/*`: untouched.
- `lib/wbs-api.ts`, `lib/project-stream.ts`, `use-plan-import.ts`, `app-router.tsx`, `runtime/*`,
  `src/testing/*` but the one new file: read only.
- Every existing test file except the three of slice 1's named edit and the seventeen of slice 3's.
- `project.json`, `vitest.config.ts`, `vitest.node.config.ts`, `vitest.zoned.config.ts`, `bun.lock`,
  `package.json`: untouched. No dependency is added, removed or bumped.

## 12. Hand-over to the next packet

- **Task 10 (the project runtime)** builds, per selected project, what the table builds per reader
  today — the feed (`projectServices.planFeedFor`), the marker gestures
  (`projectServices.calendarMarkersFor`), the writer (`createPlanWriter`), the commands
  (`projectServices.planCommandsFor`) and packet g's stores and channels — over the ports
  `projectServicesOver` cuts, and publishes the features through the project context. What it
  inherits:
  - `ProjectServices` is the seam: a DI Bag project module can register the three factories' results
    instead of the factories, and `WbsTable` then receives instances rather than `projectServices`.
    Its identity rule (one composition per client) becomes "one runtime per selected project within
    one session generation".
  - The five `activeServices.current === projectServices` guards in `use-plan-read.ts` and the
    `activeCommands` guard in `use-plan-dependencies.ts` are where "the reader is still current"
    lives until the runtime's withdrawal replaces them; four of them are unproved (section 3.8) and
    its task 11 test should open their window.
  - `readRefreshOwner` and `isActiveReader` remain closures over the table's refs; `PlanFeed.owner`
    is still exposed for the writer's identity check and the markers' invalidation.
  - The catalog (`listProjects`, `createProject`, `openProject`, `renameProject`) and the import
    (`importPlan`) are the session's and still reach `ProjectApi` directly in `ProjectPage`; the
    lifetime map lists them as the project-catalog prerequisite.
- **The command services** (the design's eight rows) each take a slice of `PlanCommandRoutes` as their
  own port and replace the matching `PlanCommands` members in the hooks; `PlanCommands` shrinks as
  they land.
- **Task 13's architecture checks** can now state the rule by **symbol identity**: no module under
  `components/` but the page and its import resolves a reference to the `ProjectApi` symbol, whatever
  spelling reaches it (`Pick<ProjectApi, …>`, `ProjectApi[…]`, a namespace import). Slice 3's `git grep`
  is a regex verification command for this packet, not that rule (batch-6 addendum point 18).

## 13. Assumptions recorded rather than asked

1. **One `plan-commands` module, not the design's eight.** Splitting the thirty-four routes into the
   design table's eight command features is the command extraction, and it moves gesture policy,
   which task 9 does not ask for. One module with one port and one project-bound feature is the
   smallest K2-clean surface that takes the client out of the hooks.
2. **Ports are `Pick<ProjectApi, …>`**, as `CalendarMarkerRoutes` already is, rather than hand-written
   interfaces or runtime wrapper objects: one source of truth for every route's contract (R3), and the
   client satisfies each port without an adapter. Runtime narrowing would add objects that forward
   and nothing a cast-free codebase can observe.
3. **The project is bound in `PlanCommands`**, because it is the one decision the module can own
   today, and it is what lets a hook stop naming the project in a write. Work-item routes, which name
   no project, pass through with their arity preserved.
4. **The dependency list's guard now compares the commands**, which change with the project as well
   as the client; before, it compared the client alone. The two differ only when one table mount is
   handed another project and the same client — which production never does (`key={selected}`
   remounts the table) — and there the new guard is the stricter, consistent with every other guard
   in the table. The adopted set is unchanged.
5. **The composition root is a module directory (`modules/project/`)** named after the lifetime whose
   runtime will replace it, with a README like its neighbours'; it is not a feature or a resource and
   carries no kind suffix.
6. **The suites compose through a per-client `WeakMap` cache** rather than through a wrapper component
   (which would put a component of the suites' own between every suite and the table it asserts on) or through `projectServicesOver`
   directly (which would make every rerender a new reader). The prop edit is mechanical and each suite
   keeps its own `WbsTable` import.
7. **Section 7.6 is a script** because packet g's slice-5 comment sits between two lines this packet
   must change; every other hunk was checked against g's twelve comment sites (section 9.1, `fill=1`).
8. **Serial runs for the multi-file suites** (`--no-file-parallelism --maxWorkers=1`), as the
   project's own `test` target runs them.

## 14. The brief, point by point

### 14.1 The non-negotiables of the commissioning brief

| Requirement                                                                                                                         | Where this packet meets it                                                                                                                                |
| ----------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------- |
| measure every `api.` call by method and group by owning module                                                                      | §3.1: 54 methods, every call site on the base, five owners                                                                                                |
| narrow port interfaces, R2 names, no `any`                                                                                          | §3.2: `PlanReadRoutes`, `CalendarMarkerRoutes`, `PlanCommandRoutes`; `PlanCommands` derived by a mapped type; no `any`, `!` or cast in production code    |
| composition root supplies the ports from the one client; `WbsTable` and the hooks receive only feature/store interfaces             | §3.4, §3.5; slice 3's client-holder check (§6)                                                                                                            |
| `AuthenticatedUser` / identity handling unchanged                                                                                   | untouched: the page's token and its `httpProjectApi(token)` memo are unchanged (§4.1)                                                                     |
| test-first with real reds; every fake-`ProjectApi` fixture edit named; no assertion weakened                                        | §6 slices 1 and 3 (47 and 256 compiler errors, 14 and 5 failing tests); the two named edits (§6 slice 1 step 3, slice 3 step 3); `expect` lines untouched |
| stale-owner, refusal, busy, focus cited by title                                                                                    | §3.7                                                                                                                                                      |
| a model test for any port with lifecycle or interleaving, otherwise examples with independent mutations and exact `-t` filters      | §3.4 says why none of these ports has one; 13 faults over 11 distinct titles, each filter checked to match one test (§8, §9.3)                            |
| 3–5 slices, one attempt each, planner commit each; frontend serially; whole tiers, build, Chromium, devsync planner-only            | §6, §9.4                                                                                                                                                  |
| task 9 ticked with a dated note; `verify.md` per slice; the K2 note updated                                                         | §7.10 (`tasks.md`, the lifetime map's K2 note and resolution list), slice 3 step 4; §6 "Verification record entries"                                      |
| every fenced diff extracted and applied in slice order, separate check and apply under `set -e`, counts asserted, output pasted     | §9.1, on the base and on a copy with packet g's comment sites filled                                                                                      |
| intermediate trees typecheck; reds rebuilt from base + slice prefix                                                                 | §9.1 last paragraph; §6 red checkpoints                                                                                                                   |
| fresh counts, relative baselines, empty status at step 0, owned-path hand-over                                                      | §6 step 0a–0c; every expectation is "step 0's number ± the slice's own"; §6 hand-over lists                                                               |
| real `sh`, `set -euo pipefail`, conditional status capture, durable wrappers, escaped pipes in table code spans                     | §6 `run-check.sh`, `expect-status.sh`; §8 procedure; every `\|` inside a table cell escaped                                                               |
| proof filters exact and checked; no `Proof:` in listings; executor dates by observation; no private absolute paths but the launcher | §8; §7's diffs add no `Proof:`; slice 3 step 4 and §8's opening; the Dispatch block is the only one                                                       |
| teardown and slots                                                                                                                  | N/A: no slot, no owner and no retirement is introduced; the composition test closes every feed it opens                                                   |

### 14.2 The batch-6 addendum's twenty points

| Point                       | Assessment                                                                                                                                                                               |
| --------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 1. Reproduced red           | Met for slices 1 and 3: compiler and runtime reds rebuilt from the previous slice + its test patch, diagnostics pasted (§6). Slice 2 has none by design and says so; its teeth are `d1`. |
| 2. Typecheck and lint       | Met: both native per slice, exit 0 on each rehearsed commit, every slice committed with lefthook on (§9.3).                                                                              |
| 3. Path counts              | Met: each hand-over lists the slice's exact paths; the planner's own commits add only this document.                                                                                     |
| 4. Failure-visible commands | Met: every check records its own status and `expect-status.sh` asserts it.                                                                                                               |
| 5. HEAD-reading tests       | N/A: no project, target or CI path is renamed.                                                                                                                                           |
| 6. Sandbox constraints      | Met: whole targets, build, devsync and Chromium are the planner's, with expected deltas (§9.4).                                                                                          |
| 7. Known race               | Met: named, one rerun, no repair authority (§10.11).                                                                                                                                     |
| 8. Names                    | Met: no product name in an identifier; no module id added (no `module.ts`).                                                                                                              |
| 9. Packet form and evidence | Met: three slices, each ending in a planner commit with its exact subject; relative baselines; production-path negatives with observed messages; nothing silently skipped.               |
| 10. Pins                    | Met: no pin touched.                                                                                                                                                                     |
| 11. Pipeline exit handling  | Met: the fault `diff` form after one command; the filter count, the placeholder check and the client-holder check read single commands or captured output.                               |
| 12. Planner chaining        | Met: the extraction stops at the first failed check (§9.1).                                                                                                                              |
| 13. Module index            | N/A with reason: no `fe-01` module carries a `module-index` block (§4.1); devsync on the committed slices raised no unindexed-path refusal (§9.4).                                       |
| 14. Bun directory filters   | N/A: every suite runs through Vitest from `apps/wbs/fe-01`.                                                                                                                              |
| 15. Interleaving property   | N/A with reason (§3.4): no port here owns a lifecycle, a queue or a retry; the one interleaving touched — a late answer after the client changed — is proved by examples or recorded.    |
| 16. Model-based remedy      | N/A for the same reason; no review round has found a race here.                                                                                                                          |
| 17. Seeded evidence         | N/A: no slice reads an earlier attempt's evidence.                                                                                                                                       |
| 18. Symbol-based checks     | N/A: no code-shape checker is introduced; slice 3's `git grep` is a verification command, not a check the repository keeps, and task 13 owns the symbol-based rule.                      |
| 19. Missing-file grep       | Met: every grep over a file follows a `test -f` or reads captured output.                                                                                                                |
| 20. Honest limits           | Met: §3.8 and §9.5 state the four unproved guards, the type-only narrowing and the limits of the `fill=1` rehearsal.                                                                     |

## 15. Ready to commit

| Slice | Paths                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                             | Subject                                                                                             |
| ----- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------- |
| 1     | `spec.md`, `verify.md`, `apps/wbs/fe-01/vitest.node-suites.ts`, `apps/wbs/fe-01/src/lib/{plan-refresh.ts,plan-refresh.test.ts,plan-refresh-stream.test.ts}`, `apps/wbs/fe-01/src/modules/plan-feed/composition.ts`, `apps/wbs/fe-01/src/components/wbs/use-plan-read.ts` — **8 modified**; `apps/wbs/fe-01/src/modules/plan-commands/{contract.ts,plan-commands.feature.ts,plan-commands.feature.test.ts,README.md}`, `apps/wbs/fe-01/src/modules/project/{contract.ts,composition.ts,composition.test.ts,README.md}` — **8 new** | `feat(frontend): put the plan feed and the plan commands behind their own ports`                    |
| 2     | `spec.md`, `verify.md`, `apps/wbs/fe-01/src/components/wbs/{use-plan-read.ts,wbs-table.tsx,use-plan-structure.ts,use-plan-fields.ts,use-estimate-drafts.ts,use-reference-sets.ts,use-plan-dependencies.ts,plan-toolbar.tsx,plan-live.ts,plan-columns/actions.tsx,plan-columns/depends.tsx}` — **13 modified**                                                                                                                                                                                                                     | `refactor(frontend): hand the table's hooks the project's commands instead of the client`           |
| 3     | `spec.md`, `verify.md`, `tasks.md`, `docs/superpowers/plans/2026-09-21-batch-4/050-7-frontend-lifetime-map.md`, `apps/wbs/fe-01/src/components/wbs/{use-plan-read.ts,wbs-table.tsx,project-page.tsx}`, `apps/wbs/fe-01/src/modules/{plan-feed,calendar-markers,plan-writer}/README.md`, `apps/wbs/fe-01/src/modules/calendar-markers/composition.ts`, the seventeen suites of §6 slice 3 — **28 modified**; `apps/wbs/fe-01/src/testing/project-services-of.ts` — **1 new**                                                       | `refactor(frontend): hand the table the project's services, composed by the page, and close task 9` |

(`spec.md`, `verify.md` and `tasks.md` are under `openspec/changes/adopt-frontend-lifetimes/`.) After the
last commit the host gate runs on the shared build host with the committed hash, and its printed
running-hash line and exit status are recorded. Anywhere else it is reported as not run, with the
reason — never as passed. The Chromium runs of §9.4 are reported the same way until they have happened.
