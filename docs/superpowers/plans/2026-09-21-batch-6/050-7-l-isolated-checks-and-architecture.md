# 050.7 l — isolated module checks, wiki indexes, and the architecture checks

|             |                                                                                                                                                                                                                                                                                                                                                                                                                                                     |
| ----------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Work item   | 050.7 "Three lifetimes with DI Bag and the runtime owner: application, session, project" — **sixteenth packet**                                                                                                                                                                                                                                                                                                                                     |
| Size class  | M — three slices, each one executor attempt                                                                                                                                                                                                                                                                                                                                                                                                         |
| Predecessor | 050.7k (`050-7-k-log-out.md`), itself after 050.7i (`050-7-i-session-runtime.md`). Both lanes are reviewed and landed on the batch-6 integration branch (packet i also on planning); both touch files this packet only reads, and section 9.1's `real` mode proves this packet on them.                                                                                                                                                             |
| Advances    | OpenSpec tasks **12** and **13** of `adopt-frontend-lifetimes` — each moved, **neither ticked** (section 3.5 names the sentence each still owes and its owner) — and task **3**, **ticked** in slice 2: its last open sentence, the preferences module's wiki index, is closed here.                                                                                                                                                                |
| Revision    | Fourth, the last spelling round: the dispatch review applied — a whole module reached by `import()` or `typeof` is judged, a key constrained by a type parameter is read by its constraint (three new negatives), stop 2 and two comment sites corrected; every spelling not caught is a stated limit. Third: namespace objects escaping whole, call results (round 2). Second: keys by their type, `export *`, the digest's keying rule (round 1). |
| Schema      | OpenSpec change `adopt-frontend-lifetimes`, already `sdd-lean`. Three requirements appended to its delta spec, one per slice; tasks 3, 12 and 13 get dated notes; one dated update to the lifetime map.                                                                                                                                                                                                                                             |

## 1. Goal, non-goals, and the cut

**Goal.** Three checks the frontend lifetimes change promised and does not have yet, each built to
fail loudly and each watched failing:

1. **Every frontend module type-checks on its own** (task 12's first sentence). Each directory under
   `apps/wbs/fe-01/src/modules` gets a `tsconfig.json` extending one shared
   `modules/tsconfig.module.json`, a **composite** configuration: a composite program refuses, with
   TS6307, every file it reaches that its configuration does not list, so a module that imports a
   sibling module's private file or a component fails **its own** check while the application's
   type check still passes. A new `typecheck:module` target runs every module directory's check —
   a directory with no configuration fails it — and `typecheck` depends on it, so the host gate runs
   it.
2. **Every frontend module is a registered wiki module** (task 12's index sentence, and task 3's last
   one). Each module README gets a `module-index` block declaring `module.frontend.<name>` and every
   non-README file, and each module is registered in the content-review pilot exactly as the backend
   modules are: a `docs/wiki-policy/modules.json` row, a `policy.json` boundary bound to the
   pre-namespacing file it was extracted from at the pilot's frozen `sourceRevision`, and a
   `relationships.json` fact for its applicable check. No existing row changes. The pilot suite's
   `pilotPaths` and the legacy-occurrence pin are re-pinned, each after its observed red.
3. **Delivery reaches no infrastructure but the routes still owed** (task 13).
   `apps/wbs/fe-01/src/delivery-boundaries.test.ts` builds the application program with the
   TypeScript checker and judges every identifier, module specifier, string-keyed element access and
   destructured property of delivery by the **declarations it resolves to**, never its spelling, and
   the four types a context, a route or a runtime hands delivery by their members' types. It refuses
   a bag, a broad HTTP client, a repository or its port, a resource-service, a composition root, a
   socket and browser storage — except twenty-one routes recorded as still owed, each naming its owner,
   and a recorded route that has gone fails it too, so the record only shrinks.

**Non-goals.**

- **The catalog facade, and with it the header token.** `ProjectPage` still builds
  `httpProjectApi(token)` for the project catalog and the archival import, and still builds the
  project runtime's source — the socket factory and `projectServicesOver`. Moving both into the
  session runtime is the lifetime map's "project catalog" prerequisite, a change of `ProjectPage`'s
  props and of the twenty files that draw it; it is task 13's remainder, recorded route by route in
  the check's ledger (section 3.5), not done here.
- **Sealing the six unsealed modules** (`calendar-markers`, `directory`, `plan-commands`,
  `plan-feed`, `plan-writer`, `project`) as DI Bag modules. They have no graph of their own to check
  until they are; task 12 stays unticked for that one outcome (section 3.5).
- **Frontend label agreement** (WBS `021844c4`, "Frontend label agreement check over
  apps/wbs/fe-01/src/modules"). `tools/tool-devsync/src/module-labels.test.ts` requires every module
  directory under a root to seal a private binding under its label; six of the eight frontend
  directories have no `module.ts`, so a third `MODULE_ROOTS` row would refuse them. It stays its WBS
  item's, which now has the index blocks it was waiting for (section 12).
- **The backend twin** (WBS `6316cf1a`, task 7.3 of `adopt-di-composition`). Mirrored in shape,
  not done.
- **Task 11** (stale readers on switch, unmount and Strict Mode) and every residual packets i, j and
  k handed it.
- No dependency, `bun.lock` or `package.json` change, and no fe-01 source file changes. The one
  production module touched is the repository tool `tools/tool-devsync/workspace-inventory.mjs`
  (section 3.1).

**What a reader sees change:** nothing. Every change is a configuration, an index, a registration, a
test or a record.

**The cut, and why three slices.** Each slice is one kind of check with its own runner:

1. **The isolated type check**: nine new `tsconfig` files, one target, and the inventory module that
   must now see nested configurations — `tsc` and one devsync suite.
2. **The wiki registration**: eight README blocks, three policy files, two pins — the pilot suite and
   the legacy pin, both Bun.
3. **The architecture check**: one new Vitest suite and the records — Vitest only.

## 2. Read first

| File                                                                                                                                            | Why                                                                                                  |
| ----------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------- |
| `AGENTS.md`, `LLM_README.md`                                                                                                                    | Rules R1–R5 and the routing index.                                                                   |
| `docs/superpowers/plans/2026-09-19-batch-1/README.md`                                                                                           | "Execution contract", "Standard blocks every packet uses".                                           |
| `docs/superpowers/specs/2026-09-19-code-organization-design.md`, "Modules" and "Import matrix"                                                  | The module layout (`tsconfig.json … for the isolated type check`), K2, and what delivery may import. |
| `docs/superpowers/plans/2026-09-21-batch-4/050-7-frontend-lifetime-map.md`, "Narrow context and K2 resolution" and exact lifecycle test 15      | What task 13 refuses, and the catalog facade it waits for.                                           |
| `apps/wbs/be-01/src/module-boundaries.test.ts`                                                                                                  | The backend's symbol-identity route check; slice 3's shape.                                          |
| `libs/wbs/application/core/src/module/plan-history/README.md`, `docs/wiki-policy/{modules.json,policy.json,relationships.json}`                 | The backend registration slice 2 mirrors.                                                            |
| `apps/wiki/cli/src/policy/pilot-policy.test.ts`, `tools/tool-devsync/src/repo-namespacing-handoff.test.ts` (`every legacy source occurrence …`) | The two pins slice 2 moves.                                                                          |
| `apps/wbs/fe-01/src/modules/*/README.md`, `apps/wbs/fe-01/project.json`, `apps/wbs/fe-01/tsconfig*.json`                                        | What slices 1 and 2 change.                                                                          |

## 3. Design

### 3.1 The isolated type check

`modules/tsconfig.module.json` extends `apps/wbs/fe-01/tsconfig.spec.json` (so a module's own tests
type-check too, with Vitest's globals) and sets `composite`. Its `include` is
`${configDir}/**/*.ts` and `.tsx` — `${configDir}` is the **extending** configuration's directory,
so each module's `tsconfig.json` can be the one line `{ "extends": "../tsconfig.module.json" }` —
plus the outside world every module may reach: `modules/channel.ts`, `modules/store.ts`, the HTTP
client with its refusal words and the refresh routes (`lib/{http,refusal,wbs-api,plan-refresh}.ts`),
and the domain and contracts libraries. A module that reaches more names exactly what in its own
`files`, with a comment saying why:

| Module                                             | Names beyond the shared list                                                                                                                                                                                  |
| -------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `calendar-markers`, `plan-commands`, `preferences` | nothing                                                                                                                                                                                                       |
| `directory`                                        | `components/wbs/plan-refusal.ts` — a module reaching delivery for its refusal words, kept visible                                                                                                             |
| `directory-management`                             | the directory resource it seals as its private binding, its contract and its fake client; `plan-refusal.ts` through it                                                                                        |
| `plan-feed`                                        | the stream adapter `lib/project-stream.ts` and `lib/api.ts`; three test-support files under `src/testing`                                                                                                     |
| `plan-writer`                                      | `lib/local-write.ts`, which takes its outcome type from `components/wbs/live-editing.ts` (and so `cell-navigation.ts`, `editable-grid.ts`) — a `lib/` file reaching delivery, kept visible; `plan-refusal.ts` |
| `project`                                          | the composition root: the four plan modules' factories and stores, and what they reach; three test-support files                                                                                              |

Each list was taken from the program `tsc --listFilesOnly` builds for that module, and nothing was
added that the module does not reach today. `emitDeclarationOnly` and an `outDir` under
`dist/out-tsc/fe-01-modules` exist only because a composite project may not disable declaration
emit (TS6304); the target passes `--noEmit`, and even so `tsc` writes one
`tsconfig.tsbuildinfo` per module under `dist/out-tsc/fe-01-modules/` (gitignored, observed). The `libs` test files are excluded by three explicit
globs rather than one `libs/**` glob: `libs/**` is a "current recursive selector" to the legacy
occurrence pin, and would move it in slice 1.

**The configuration inventory.** `tools/tool-devsync/workspace-inventory.mjs`'s
`readDepthSensitiveConfigPaths` lists every parent-relative string in a project's configuration, the
facts a namespace move must rewrite; its suite compares that list with an oracle that walks every
`project.json` and `tsconfig*.json` under `apps/` and `libs/`. Until now every such file sat at a
project root, and the production reader read only the root. The nine new files sit below one, so the
oracle gains 59 rows the reader lacks and the suite goes red; the reader now walks each project's
directories the way the oracle does (skipping `node_modules`, `dist` and dot-directories), once per
file. Its only caller is its own suite. Observed load-bearing: reading the root alone again is `t7`.

**A side effect on lint.** `eslint.config.js` sets `parserOptions.projectService: true`, so
typescript-eslint now types every file under `src/modules/<m>/` against the nearest `tsconfig.json`
— the module's composite program on the spec chain (Vitest, jest-dom and Node types) — instead of
`tsconfig.app.json`. `wbs-fe-01:lint` passes unchanged on every rehearsed tree, so nothing changes
today; but a module file that reaches outside its list now lints inside a program carrying TS6307
errors, which eslint does not report — `typecheck:module` does.

`typecheck:module`:

```text
status=0; for module in apps/wbs/fe-01/src/modules/*/; do echo "typecheck:module $module"; bunx tsc -p "$module"tsconfig.json --noEmit || status=1; done; exit $status
```

It reports every failing module rather than the first, and a module directory without a
`tsconfig.json` fails it (TS5058) instead of being skipped. `typecheck` gains
`"dependsOn": ["typecheck:module"]`, which is what puts it under the host gate's `typecheck` step.

**What it proves, observed** (section 8.1): a type error inside a module (`t1`); a sibling's private
file (`t2`), which the application's own `tsc --build` still accepts (`t2b`) and which `typecheck`
now refuses through its dependency (`t2c`); a component (`t3`); a missing configuration (`t5`). And
that the two load-bearing parts are load-bearing: without `composite` the sibling import passes the
module check (`t4`), and without `dependsOn` it passes `typecheck` (`t6`). And the inventory reading the project root alone misses
the nested configurations again (`t7`).

### 3.2 The wiki registration

Mirrors the backend modules, field for field:

- **The block**, one line after each README's title:
  `moduleId` `module.frontend.<directory>`; `memberships` every file of the directory but the README,
  including `tsconfig.json` and `view/…`; `applicableChecks` `["check.fe-01.typecheck-module"]`;
  `inapplicableSections` for `relationships` (no extractor points here) and, for all but
  `preferences`, `invariants` (each module's invariants are on its symbols; `preferences` has an
  Invariants section); `externalConsumers` every production file outside the module that imports it,
  found on the planning date, with the knowledge limit that tests and `src/testing` are not tracked.
- **The fact** `check.fe-01.typecheck-module` in `relationships.json`: an `nx-target` fact for
  `wbs-fe-01:typecheck:module`, its expected configuration exactly what `nx show project` resolves.
- **The row and the boundary**: `modules.json` `module.frontend.<name>`, one `directory-prefix`
  membership, the same consumers; `policy.json` `boundary.frontend.<name>` selecting the directory,
  its `sourceSelector` and one `baselineEntries` tuple naming the file it was extracted from as it
  stood at the frozen `sourceRevision` `7851161bf96312750d07b933ca5d42b75ce575c7`, when fe-01 still
  lived at `apps/fe-01`:

| Module                 | Predecessor at the frozen revision                       | Why that file                                             |
| ---------------------- | -------------------------------------------------------- | --------------------------------------------------------- |
| `calendar-markers`     | `apps/fe-01/src/components/wbs/wbs-table.tsx`            | the four marker gestures were the table's                 |
| `directory`            | `apps/fe-01/src/components/directory/directory-page.tsx` | the newest-read rule and the write runner were the page's |
| `directory-management` | `apps/fe-01/src/components/directory/directory-page.tsx` | so were the gestures                                      |
| `plan-commands`        | `apps/fe-01/src/lib/wbs-api.ts`                          | its port is the client's routes                           |
| `plan-feed`            | `apps/fe-01/src/lib/plan-refresh.ts`                     | the refresh owner                                         |
| `plan-writer`          | `apps/fe-01/src/components/wbs/use-plan-read.ts`         | "added beside the plan read hook"                         |
| `preferences`          | `apps/fe-01/src/lib/remembered.ts`                       | the stores it replaced                                    |
| `project`              | `apps/fe-01/src/components/wbs/project-page.tsx`         | where the page composed the table's services              |

Two boundaries sharing a predecessor is allowed: `trust.ts` asks only that a boundary's baseline be
non-empty, unique within it, and inside its own source selector.

**What the pilot catches, observed** (section 8.2): a module file its index leaves out (`w1`); a
module whose mapping row is dropped (`w2`); a boundary bound to a file that did not exist at the frozen
revision (`w3`). **What it does not**, rehearsed: dropping a module's row **and** its boundary
together leaves the pilot green — coverage is `selected-boundaries-only`, and nothing requires every
frontend module to be registered. The backend closes that with `module-labels.test.ts`'s "registers
every module in the pilot under that identifier, or is known not to"; the frontend's is WBS
`021844c4`'s (section 12).

**The two pins.** `pilotPaths` lists the eight READMEs, so the suite's candidate — a clone of `HEAD`
with `pilotPaths` overlaid from the working tree — carries the indexes before they are committed.
The legacy pin in `repo-namespacing-handoff.test.ts` counts sixteen new
`historical policy selector or baseline` occurrences, eight `sourceSelector`s and eight baseline
paths under `apps/fe-01/`: `71 → 87`, `289 → 305`, and a new digest,
`68a1e15da4a66840c53c9a57c43583e1b303f2115504abc09e8bbe08d7294e02` — observed on the authoring base
and, by the round-1 review, on the real dispatch base. The digest keys each counted context as
`${path}:${root}:${category}:${line.trim()}` and **never by line number**, so a comment written above
a counted line moves nothing. What does move it is a new line that spells a pre-namespacing root:
a `Proof:` comment in `pilot-policy.test.ts` quoting `w3`'s observed path adds one
`test fixture or proof` occurrence (observed `106 → 107`, `305 → 306`, another digest). Slice 2
step 7 therefore forbids spelling such a path in its comments, and step 8 expects the pin unchanged.

**The pilot reads committed `HEAD`.** The `pins …` candidate is a clone of committed `HEAD` with only
`pilotPaths` overlaid, so slice 2 needs slice 1's nine configurations **committed**: an uncommitted
slice 1 fails the pins test with `membership target absent: …/calendar-markers/tsconfig.json`
(observed by the round-1 review). In dispatch slice 2 starts from slice 1's planner commit, so it is.

### 3.3 The architecture check

`delivery-boundaries.test.ts` runs in the jsdom tier (it names `WebSocket` and `localStorage`, which
`src/test-tiers.test.ts` reads as DOM evidence) and needs no DOM. What it calls delivery:
every production file under `src/components`, `src/app-router.tsx`, and each module's `view/`.
Composition roots — `main.tsx`, `app.tsx`, `src/runtime`, each `composition.ts` — may see
everything, and `src/lib` mixes adapters with hooks; neither is delivery here (section 3.6).

**The forbidden symbols**, each named once and then compared by identity:

| What                | Named by                                                                                                                                            |
| ------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------- |
| a broad HTTP client | `ProjectApi`, `DirectoryApi`, `httpProjectApi`, `httpDirectoryApi` (`lib/wbs-api.ts`); `SavedPlanApi`, `httpSavedPlanApi` (`lib/saved-plan-api.ts`) |
| a repository port   | `PlanReadRoutes`, `CalendarMarkerRoutes`, `PlanCommandRoutes`, and the port bundles `PlanReadingPorts`, `CalendarMarkerPorts`, `PlanCommandPorts`   |
| a repository        | `BrowserStorage`, `RevocableBrowserStorage`; any declaration in a module's `*.repository.ts`                                                        |
| a resource-service  | `Preferences`, `DirectoryResource`; any declaration in a module's `*.resource.ts`                                                                   |
| a composition root  | `projectServicesOver`; any declaration in a module's `composition.ts`                                                                               |
| a socket            | any declaration in `lib/project-stream.ts`; the DOM's `WebSocket`                                                                                   |
| storage             | the DOM's `localStorage`, `sessionStorage`, `indexedDB`, `Storage`, `IDBFactory`, `WindowLocalStorage`, `WindowSessionStorage`                      |
| a bag               | any declaration under `node_modules/di-bag/`                                                                                                        |

A symbol is infrastructure when any symbol of its alias chain is forbidden, is declared in a
forbidden file, or is a member of a forbidden interface, class or type literal — which is how
`localStorage.getItem` and `window.sessionStorage` are caught without naming them. Each delivery file
is walked for eight kinds of node — nine clauses, since an identifier has two — each with its own
observed negative (section 8.3).
Every key is read by its **literal type**, not its spelling — `'x'`, a `const` holding `'x'` and a
union of literals all name the same members — and a route is labelled by the name the key resolved
to:

| Clause                                                            | Catches                                                                                            | Negative                           |
| ----------------------------------------------------------------- | -------------------------------------------------------------------------------------------------- | ---------------------------------- |
| a module specifier (import, export, `import()`, `import(…)` type) | a forbidden **file** reached by path: a resource, a bag                                            | `d9`, `d10`                        |
| an identifier                                                     | named, renamed, type-only-namespace, global and member uses                                        | `d1`, `d2`, `d4`, `d6`, `d7`, `d8` |
| an identifier naming a namespace object that escapes whole        | `export { wbs }`, `export default wbs`, `Object.values(wbs)`, `typeof wbs`: every export is judged | `d16`, `d17`, `d20`                |
| an `import()` call or a qualifier-less `import(…)` type           | `() => import('@/lib/wbs-api')`, `typeof import('@/lib/wbs-api')`: every export is judged          | `d19`                              |
| a call, by the type it returns                                    | `Reflect.get(window, 'localStorage')`, a generic getter, `Reflect.get(wbs, …)`                     | `d18`                              |
| an element access, by its key's type or its key's constraint      | `wbs['httpDirectoryApi']`, `wbs[key]`, `window[key]` with a `const` or constrained key             | `d3`, `d11`, `d12`, `d21`          |
| an indexed-access type, by its key's type                         | `(typeof import('@/lib/wbs-api'))['httpDirectoryApi']`                                             | `d14`                              |
| a destructured property, by its name or its computed key's type   | `const { localStorage } = window`, `const { [key]: kept } = window`                                | `d5`, `d13`                        |
| `export * from …` or `export * as ns from …`, by every export     | a delivery file re-exporting the whole client module                                               | `d15`                              |

The key-typed clauses are load-bearing: the first version of this check read only a literal key's
spelling, and `d11` to `d15` each **passed** it with `wbs-fe-01:typecheck` and `lint` green (the
round-1 review's bypasses, and observed again here); with the element-access clause removed `d3`
passes, and with the binding clause removed `d5` passes (section 9.3). The **context types** —
`ApplicationServices`, `SessionRuntime`, `ProjectRuntime`, `SignedInRegion` — are judged by each
member's declared type and its union members (`c1`). The **ledger** `OWED` is compared as a whole,
so a route that goes away fails the check until it is struck (`o1`).

The round-2 review found the namespace object escaping whole — `export * as`, `export { wbs }`,
`export default wbs`, `Object.entries(wbs)` — and a key typed by a type parameter or reached through
`Reflect.get` passing the second version with typecheck and lint green. `d16` to `d18` each
**passed** that version (observed here). The namespace clause skips an identifier that is only the
object of a property or element access, a qualified name, a namespace import or a `typeof` query,
where the member reached is judged by its own clause. The call clause judges the symbol of every
union part of a call's type; it records one more owed route, `project-page.tsx`'s
`subscribeToProject(…)` result, `ProjectStream`, beside the page's other socket routes. Removing the
call clause lets `d18` through; removing both the namespace clause and the `export * as` widening
lets `d16` through, and the namespace clause alone is what catches `d17`. The widening is redundant
with the namespace clause, which catches `d16` by itself, so `d16`'s proof sits at the namespace
clause.

The dispatch review found a whole module escaping through a dynamic `import()` or a type-level
`typeof ns`, and an uncalled generic getter whose key is only a constrained type parameter, all
passing the third version. **This was the last spelling round, by planner decision.** The namespace
clause no longer skips an identifier under a `typeof` query (`typeof wbs.x` stays skipped as a
qualified name); an `import()` call or a qualifier-less `import(…)` type now judges every export of
the module it names; and a key's type parameter is read by its base constraint. `d19` to `d21` each
**passed** the third version and fail this one; removing the `import()` clause lets `d19` through,
restoring the `typeof` skip lets `d20` through, and reading no constraint lets `d21` through. Every
spelling the reviews tried is now caught but two, both through `any`: `Object.entries(window)` and
`Object.getOwnPropertyDescriptor(window, 'localStorage')?.value` (section 9.5).

### 3.4 Decisions

1. **Composite, not a lint rule, for isolation.** The design asks for a type check that "includes
   only this directory"; a composite program is the only `tsc` mode that refuses what it reaches but
   does not list. The price is a closed list per module, which is the point: each list is the
   module's outside world, reviewed.
2. **`typecheck` depends on `typecheck:module`.** A new target the gate does not run is a check that
   cannot fail where it matters; the dependency is observed load-bearing (`t6`).
3. **The frozen-revision binding for every module**, including the two whose predecessor is the same
   page, because a boundary without a source selector would need a baseline at the frozen revision,
   and `apps/wbs/fe-01/src/modules` did not exist then.
4. **A ledger, not a tick.** Task 13's check lands refusing everything its requirement refuses, with
   the twenty-one routes that exist today written down by owner; the alternative — a check that waits for
   the catalog facade — is a check nobody runs until then.
5. **Teach the inventory to read nested configurations**, rather than move the module
   configurations to the project root: the design puts `tsconfig.json` in the module directory, and a
   namespace move must rewrite a nested configuration's `../` paths as surely as a root one's.
6. **Leave label agreement to its item.** Landing it here means sealing six modules or weakening the
   check's "seals every module" clause for one root.

### 3.5 What this packet does and does not claim

- **Task 3 is met, and ticked in slice 2.** Its one open sentence was the preferences module's wiki
  index; the earlier ones are recorded as closed by 050.7f1 and f2 in its own note. The README now
  carries `module.frontend.preferences` and all twelve of its other files.
- **Task 12 moves, and stays open for one outcome.** Met: every module directory has an isolated
  type check (slice 1), a validated wiki index and a `contract.ts` (all eight already had one), the
  `preferences` resource is recorded as accepted debt with its one caller,
  `src/lib/remembered.ts`, named — in the module's README, and in slice 3's ledger — and no existing
  pilot row changes (section 9.3 compares them). **Open:** "its graph check" for the six modules that
  are not sealed DI Bag modules. `preferences` and `directory-management` verify theirs in
  `module.test.ts`; the other six have no `module.ts`, so there is no graph of their own to check,
  only the runtime that installs them. Owner: the change that seals them, which is also what WBS
  `021844c4` needs.
- **Task 13 moves, and stays open for its routes.** Met: the check exists, judges by symbol identity,
  refuses every category the task names but the credential itself (next point), and has a watched
  negative per route clause. **Open**, as the ledger records: the catalog and the import on
  `ProjectApi` in `ProjectPage`, `usePlanImport` and `SignedInRegion`, and the header token
  `httpProjectApi` is built from; the project runtime's source `ProjectPage` still builds — the
  socket and `projectServicesOver`. Owner: task 13's remainder, the catalog facade the lifetime map
  names as a prerequisite, which moves all of it into the session runtime. The saved-plan shelf's
  client is **task 10's**; `ApplicationServices.preferences` is **task 12's** accepted debt.
- **The credential is a string.** No symbol identity follows a string from `session.token` into
  `SignedInRegion.token` and `ProjectPageProps.token`; the check refuses the factories that consume a
  credential, not the string. Stated in the task note; a branded credential type would close it, and
  it belongs to the catalog facade's change.
- **Not claimed:** that delivery reaches nothing through `src/lib` hooks, which are not classified, or
  through a value typed `any` or loaded with `require(…)` (typecheck and lint refuse those, section
  9.5);
  that a context member is judged below its own declared type — the context clause is one member
  deep, so a member typed `Pick<ProjectApi, …>`, `Readonly<ProjectApi>`, `() => ProjectApi`,
  `Promise<ProjectApi>`, `readonly ProjectApi[]` or `{ readonly client: ProjectApi }` is **not**
  reported (the round-1 review's `c2`–`c7`); a delivery file that _uses_ a member of such a type is,
  by the identifier clause, since the member keeps `ProjectApi`'s declaration; and that every
  sealed-module graph resolves (the DI checks separately prove that).

### 3.6 What delivery is, and why `src/lib` is not in it

`src/lib` holds the HTTP client and the stream (adapters), the refresh owner (a resource), and
`theme.ts` and `remembered.ts` (delivery hooks), side by side. Calling the whole directory delivery
would record the adapters as violations of themselves; calling none of it delivery leaves the two
hooks unchecked. The check classifies by directory and says so; moving the hooks next to their
components is the kind rules' work, not this packet's.

## 4. Verified facts

Every number is a fresh observation from this packet's rehearsal on 2026-09-24, on the authoring base
`59cfe22a4` — packet k's rehearsal tip: k's authoring base `2e237e20e` (batch-6 integration
`52876ae12`, which is main with packets h, G, H and I and packet j's real lane, plus packet i's
rehearsed diffs) and k's two rehearsal commits and one amendment — and on three rehearsal commits over
it. That base is **never dispatched**: the dispatch base is planning after packets i's and k's real
lanes have landed, which differs from it by their executors' `Proof:` comments, dated notes and
`verify.md` entries (section 9.1 simulates all three and checks a stand-in for the real one).

### 4.1 The code as it stands

| Fact                                                                                                                                                                      | Where                                                                           |
| ------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------- |
| Eight module directories, every one with a `contract.ts` and a README, none with a `module-index` block; only `preferences` and `directory-management` have a `module.ts` | `apps/wbs/fe-01/src/modules/*`                                                  |
| `typecheck` is `bunx tsc --build --force apps/wbs/fe-01/tsconfig.json`, with no dependency; no `typecheck:module` target exists                                           | `apps/wbs/fe-01/project.json`                                                   |
| `tsc` is TypeScript 7.0.2 (native); the `typescript` package the tests import is 6.0.2                                                                                    | `node_modules/.bin/tsc`, `node_modules/typescript`                              |
| A composite program refuses an unlisted reached file with TS6307 and may not set `noEmit` (TS6304); `${configDir}` resolves to the extending configuration's directory    | rehearsed, section 9.3                                                          |
| At `7851161bf…` fe-01 was `apps/fe-01`, with no `src/modules`; each predecessor in section 3.2 exists there                                                               | `git ls-tree -r 7851161bf96312750d07b933ca5d42b75ce575c7`                       |
| The pilot mapping has 22 rows and 22 boundaries; `relationships.json` has no fe-01 fact                                                                                   | `docs/wiki-policy/*.json`                                                       |
| Delivery reaches infrastructure by twenty-one routes today (section 3.5)                                                                                                  | slice 3's red, section 6                                                        |
| `readDepthSensitiveConfigPaths` reads configuration files at each project's root only; its oracle walks every directory                                                   | `tools/tool-devsync/workspace-inventory.mjs`, `src/workspace-inventory.test.ts` |

### 4.2 The measured blast radius

`git diff --stat 59cfe22a4 f72c27edf`: **28 files changed, 1141 insertions(+), 29 deletions(-)** — 10
new — and `verify.md`, which only the executor writes, makes 29 distinct owned paths: slice 1 owns 13
(9 new), slice 2 owns 16, slice 3 owns 5 (1 new).

| Tree             | Sandbox node suite | `typecheck:module` | Pilot `pins …` test | Legacy pin   | `delivery-boundaries` | fe-01 `test`, UTC (planner) |
| ---------------- | ------------------ | ------------------ | ------------------- | ------------ | --------------------- | --------------------------- |
| base `59cfe22a4` | 57·713             | no such target     | 1 pass              | 1 pass (289) | —                     | 146·3094                    |
| after slice 1    | 57·713             | 0, eight modules   | 1 pass              | 1 pass (289) | —                     | —                           |
| after slice 2    | 57·713             | 0                  | 1 pass              | 1 pass (305) | —                     | —                           |
| after slice 3    | 57·713             | 0                  | 1 pass              | 1 pass (305) | 1·1                   | 147·3095                    |

### 4.3 Planner observations on the base, not stop conditions

- Strict OpenSpec `{"items":114,"passed":114,"failed":0}` on the base and after every step that
  touches `spec.md`.
- The whole pilot suite takes about 400 seconds; its `pins …` test alone about 50.
- On a loaded host, `wbs-fe-01:test:unit`'s `playwright-config.test.ts` › `lets a shifted browser
login reach authentication …` timed out spawning `bun` once (`spawnSync bun ETIMEDOUT`), and
  `wbs-fe-01:test` failed `plan-keyboard.test.tsx` › `Alt+N is the same chord …` once; the file passed
  alone (96 tests). Neither file is touched here.

## 5. File plan

Paths under `apps/wbs/fe-01/` unless they start with `openspec/`, `docs/`, `apps/wiki/` or `tools/`.

| File                                                                               | Slice   | Create/modify | Responsibility                                                    |
| ---------------------------------------------------------------------------------- | ------- | ------------- | ----------------------------------------------------------------- |
| `openspec/changes/adopt-frontend-lifetimes/specs/adopt-frontend-lifetimes/spec.md` | 1, 2, 3 | modify        | one requirement per slice, appended                               |
| `openspec/changes/adopt-frontend-lifetimes/verify.md`                              | 1, 2, 3 | modify        | one fresh entry per slice, appended                               |
| `tools/tool-devsync/workspace-inventory.mjs`                                       | 1       | modify        | the inventory reads nested configurations                         |
| `project.json`                                                                     | 1       | modify        | `typecheck:module`; `typecheck` depends on it                     |
| `src/modules/tsconfig.module.json`                                                 | 1       | **create**    | the shared composite base                                         |
| `src/modules/<each of eight>/tsconfig.json`                                        | 1       | **create** ×8 | each module's check                                               |
| `src/modules/<each of eight>/README.md`                                            | 2       | modify ×8     | the index block; the Checks paragraph; preferences' Accepted debt |
| `apps/wiki/cli/src/policy/pilot-policy.test.ts`                                    | 2       | modify        | `pilotPaths` gains the eight READMEs                              |
| `docs/wiki-policy/modules.json`, `policy.json`, `relationships.json`               | 2       | modify        | eight rows, eight boundaries, one fact — appended                 |
| `tools/tool-devsync/src/repo-namespacing-handoff.test.ts`                          | 2       | modify        | the legacy pin's three numbers                                    |
| `openspec/changes/adopt-frontend-lifetimes/tasks.md`                               | 2, 3    | modify        | task 3 ticked; tasks 12 and 13 moved                              |
| `src/delivery-boundaries.test.ts`                                                  | 3       | **create**    | the architecture check                                            |
| `docs/superpowers/plans/2026-09-21-batch-4/050-7-frontend-lifetime-map.md`         | 3       | modify        | one dated update, after 050.7h's under "Narrow context …"         |

Nothing else. Not `src/runtime/*`, `app.tsx`, `app-router.tsx`, `src/components/*`, `src/lib/*`,
any module's source or test, `vitest.node-suites.ts`, `tools/tool-devsync/src/module-labels.test.ts`,
`bun.lock` or `package.json`.

### Which hunks meet packets i's and k's files, and why they apply after their executors

Packets i's and k's executors write `// Proof:` comments into `src/runtime/session-runtime.ts` and
`src/app.tsx` — twenty-two sites between them — and date `<observed-date-i>` and `<observed-date-k>`
in `tasks.md` and the lifetime map. This packet touches neither source file. Its `tasks.md` hunks sit
at tasks 3, 12 and 13, and its lifetime-map hunk after packet h's update; none holds a line either
packet dates within its three lines of context. Section 9.1's `fill=1` run proves all of it against a
copy with all twenty-two sites filled and every note dated, and its `fill=real` run against a
stand-in built from packet i's real lane.

## 6. Slices

Each slice is one executor attempt and ends at a checkpoint: the executor stops and reports, and the
planner reviews and commits before the next slice is dispatched. Every block below is real `sh`, run
from the repository root unless it says `cd`, one command at a time — never two Vitest, Bun test or
Nx runs at once.

### Step 0 — at the start of **every** slice

**0a. The starting state.**

Set `$reviewed` to the commit from the slice note and `$plan_checks` to the absolute directory
containing the [checkout gate](../checks/reviewed-checkout.sh).

```sh
bash "$plan_checks/reviewed-checkout.sh" "$reviewed"
```

**0b. Three helpers, the patches and the fault patches**, written into `$TMPDIR` so that every later
block — each its own shell — can use them.

```sh
set -euo pipefail
cp docs/superpowers/plans/checks/{run-check,expect-status}.sh "$TMPDIR/"
printf '%s\n' vitest-nx > "$TMPDIR/check-summary"
cat > "$TMPDIR/run-fault.sh" <<'EOF'
#!/usr/bin/env bash
# Usage: run-fault.sh <id> <runner> <expected status: 0, 1 or nz> <expected text or ->
# Saves every file the fault patch names, injects it, runs the runner, restores and
# compares the bytes, and only then judges the status and the text.
set -uo pipefail
id=$1 runner=$2 want=$3 text=$4
patch="$TMPDIR/mutations/$id.diff"
case "$id" in t2b|t2c) patch="$TMPDIR/mutations/t2.diff" ;; esac
test -f "$patch" || { echo "$id: no patch $patch" >&2; exit 2; }
saved="$TMPDIR/passing/$id"
mkdir -p "$saved"
mapfile -t files < <(grep -E '^(\+\+\+ b/|--- a/)' "$patch" | sed -E 's#^(\+\+\+ b/|--- a/)##' | sort -u)
for f in "${files[@]}"; do mkdir -p "$saved/$(dirname "$f")"; cp "$f" "$saved/$f"; done
git apply --unidiff-zero --check "$patch" < /dev/null || exit 2
git apply --unidiff-zero "$patch" < /dev/null || exit 2
cp "$patch" "$TMPDIR/evidence/$id.patch"
log="$TMPDIR/evidence/$id.log"
case "$runner" in
  module) NX_DAEMON=false bunx nx run wbs-fe-01:typecheck:module --skip-nx-cache ;;
  gate) NX_DAEMON=false bunx nx run wbs-fe-01:typecheck --skip-nx-cache ;;
  app) bunx tsc --build --force apps/wbs/fe-01/tsconfig.json ;;
  pins) (cd apps/wiki/cli && TOOL_WIKI_TRUSTED_NODE_MODULES=$PWD/../../../node_modules timeout 900 \
    bun test --preload ../../../tools/test/scratch/preload.ts src/policy/pilot-policy.test.ts \
    -t 'pins exact pre-index tuples and passes observe lint from external trust') ;;
  delivery) (cd apps/wbs/fe-01 && TZ=UTC bunx vitest run src/delivery-boundaries.test.ts) ;;
  inventory) bun test ./tools/tool-devsync/src/workspace-inventory.test.ts \
    -t 'pins the complete moved depth-sensitive configuration inventory' ;;
  *) echo "unknown runner $runner" >&2; exit 2 ;;
esac > "$log" 2>&1 < /dev/null
status=$?
echo "status=$status" >> "$log"
for f in "${files[@]}"; do cp "$saved/$f" "$f"; cmp "$f" "$saved/$f" || exit 3; done
case "$want" in
  nz) test "$status" -ne 0 ;;
  *) test "$status" -eq "$want" ;;
esac || { echo "$id: status $status, expected $want" >&2; exit 1; }
if [ "$text" != - ]; then
  sed 's/\x1b\[[0-9;]*m//g' "$log" > "$log.plain"
  grep -aqF -- "$text" "$log.plain" || { echo "$id: expected text not seen: $text" >&2; exit 1; }
fi
echo "$id | status=$status | ${text}"
EOF
packet=docs/superpowers/plans/2026-09-21-batch-6/050-7-l-isolated-checks-and-architecture.md
test -f "$packet"
mkdir -p "$TMPDIR/patches" "$TMPDIR/mutations"
bash "$(dirname -- "$packet")/read-frontend-plan-patches.sh" "$packet" "$TMPDIR" patches
count=$(find "$TMPDIR/patches" -name '*.diff' | wc -l)
echo "patches=$count"
test "$count" -eq 11
bash "$(dirname -- "$packet")/read-frontend-plan-patches.sh" "$packet" "$TMPDIR" mutations
count=$(find "$TMPDIR/mutations" -name '*.diff' | wc -l)
echo "mutations=$count"
test "$count" -eq 33
```

Expected: `patches=11`, `mutations=33`, exit 0. **Applying section 7.N** below always means exactly
this, never a hand edit:

```sh
set -euo pipefail
git apply --check "$TMPDIR/patches/NN.diff"
git apply "$TMPDIR/patches/NN.diff"
```

`--check` and the apply are separate commands on purpose: joined with `&&` under `set -e`, a failed
check would not stop the shell. The eleven diffs are numbered in section order: 7.1 is `01.diff` and so
on to 7.11, `11.diff`. A diff that creates or deletes a file does so in the working tree only.

**0c. The baselines**, before any edit. Every slice records these three; slice 2 adds the pilot's
`pins …` test and slice 3 nothing more.

```sh
set -euo pipefail
bash "$TMPDIR/run-check.sh" base-typecheck env NX_DAEMON=false bunx nx run wbs-fe-01:typecheck --skip-nx-cache
bash "$TMPDIR/run-check.sh" base-legacy bun test ./tools/tool-devsync/src/repo-namespacing-handoff.test.ts \
  -t "every legacy source occurrence"
cd apps/wbs/fe-01
bash "$TMPDIR/run-check.sh" base-sandbox bunx vitest run --config vitest.node.config.ts \
  --exclude playwright-config.test.ts --exclude src/components/wbs/short-date.test.ts
for check in base-typecheck base-legacy base-sandbox; do bash "$TMPDIR/expect-status.sh" "$check" 0; done
```

`bun test ./tools/…` with the `./`: without it the argument is a filter, not a path, and collects
compiled copies under `dist/out-tsc` once any typecheck has run. And the OpenSpec baseline with the
strict block (section 9.2); record `passed`.

**Record every number.** Every later count in a slice is that slice's own step-0 number plus or minus
what the slice itself adds, never an absolute. Rehearsed values are given beside each expectation for
orientation only (section 9.3).

In the sandbox the executor never runs `wbs-fe-01:test`, `wbs-fe-01:test:unit`, `wbs-fe-01:build`,
`wbs-fe-01:e2e`, `tool-devsync:test`, the whole pilot suite or `check-indexes`; section 9.4 gives each
to the planner with its expected relative delta.

**The fault procedure, for every slice.** Each slice's faults are records of four lines — id, runner,
expected status, expected text — in the first `text` block of that slice's subsection of section 8.
Extract them rather than retyping them, then run them all, in order, **before** writing any `Proof:`
comment, so every fault patch still applies:

````sh
set -euo pipefail
packet=docs/superpowers/plans/2026-09-21-batch-6/050-7-l-isolated-checks-and-architecture.md
section=8.1 # this slice's subsection: 8.1, 8.2 or 8.3
test -f "$packet"
awk -v want="### $section " '
  index($0, want) == 1 { s=1; next }
  s && /^```text$/ { c=1; next }
  c && /^```$/ { exit }
  c { print }
' "$packet" > "$TMPDIR/proofs.txt"
test -s "$TMPDIR/proofs.txt"
test $(( $(wc -l < "$TMPDIR/proofs.txt") % 4 )) -eq 0
wc -l < "$TMPDIR/proofs.txt"
while IFS= read -r id && IFS= read -r runner && IFS= read -r want && IFS= read -r text; do
  bash "$TMPDIR/run-fault.sh" "$id" "$runner" "$want" "$text" < /dev/null
done < "$TMPDIR/proofs.txt"
git status --porcelain --untracked-files=all > "$TMPDIR/evidence/after-faults.txt"
diff "$TMPDIR/evidence/after-green.txt" "$TMPDIR/evidence/after-faults.txt"
````

Expected: 36 lines for slice 1, 12 for slice 2, 92 for slice 3; then one line per fault, each
`<id> | status=<n> | <text>` as the slice's table gives it, and exit 0; the final `diff` prints
nothing — every injected file was restored byte for byte. (`after-green.txt` is written by the
slice's green checkpoint.) The loop stops at the first fault that does not behave as recorded,
**after** that fault's files were restored and compared — then preamble rule 20 applies: re-read the
row, redo that fault once by hand, and stop if it still differs about the fact. A fault that also
fails other tests is not a stop. Every command inside reads `/dev/null`, so nothing it runs can
consume the records the loop is reading.

**The comment** names the injected fault and the observed failure, as `//` line comments at the site
the slice's table names, dated with the executor's own `date -u +%F`, written only after the loop
above has passed. In a `tsconfig` file a `//` comment is valid JSONC; in the tests it is ordinary.

### Slice 1 — every module type-checks on its own

Owns (13 paths): `spec.md`, `verify.md`, `apps/wbs/fe-01/project.json`,
`tools/tool-devsync/workspace-inventory.mjs`, and nine new files under
`apps/wbs/fe-01/src/modules/`: `tsconfig.module.json` and `tsconfig.json` in each of
`calendar-markers`, `directory`, `directory-management`, `plan-commands`, `plan-feed`,
`plan-writer`, `preferences` and `project`.

- [ ] 1. Step 0. Expected: typecheck 0, legacy pin `1 pass`, sandbox rehearsed 57·713.
- [ ] 2. **The contract first (R4).** Apply section 7.1 (the requirement "Each frontend module
      type-checks on its own") and rerun the strict block. Expected: exit 0, `passed` equal to step
      0's number (rehearsed 114 → 114).
- [ ] 3. Apply section 7.2: the target, before any configuration. **Red checkpoint:**

  ```sh
  set -euo pipefail
  bash "$TMPDIR/run-check.sh" s1-red-module env NX_DAEMON=false bunx nx run wbs-fe-01:typecheck:module --skip-nx-cache
  bash "$TMPDIR/expect-status.sh" s1-red-module 1
  sed 's/\x1b\[[0-9;]*m//g' "$TMPDIR/evidence/s1-red-module.log" > "$TMPDIR/evidence/s1-red-module.plain"
  grep -c "TS5058: The specified path does not exist" "$TMPDIR/evidence/s1-red-module.plain"
  test "$(grep -c "TS5058: The specified path does not exist" "$TMPDIR/evidence/s1-red-module.plain")" -eq 8
  ```

  Expected, and rehearsed exactly: `status=1`, and `8` — one
  `error TS5058: The specified path does not exist: '…/src/modules/<name>/tsconfig.json'.` per module
  directory, `directory-management` before `directory` (shell glob order). The target reported every
  module rather than stopping at the first.

- [ ] 4. Apply section 7.3: the base configuration and the eight module configurations. The module
      check now passes, and the repository's depth-sensitive configuration inventory goes **red**:
      its oracle walks every configuration file under `apps/` and `libs/`, the production inventory
      only each project's root, and the new configurations carry parent-relative paths.

  ```sh
  set -euo pipefail
  bash "$TMPDIR/run-check.sh" s1-red-inventory bun test ./tools/tool-devsync/src/workspace-inventory.test.ts \
    -t "pins the complete moved depth-sensitive configuration inventory"
  bash "$TMPDIR/expect-status.sh" s1-red-inventory 1
  test "$(grep -ac '^-   "apps/wbs/fe-01/src/modules/' "$TMPDIR/evidence/s1-red-inventory.log")" -eq 59
  ```

  Expected, and rehearsed exactly: `status=1`, `@@ -3,69 +3,10 @@`, and `59` oracle rows absent from
  the production inventory, every one a `src/modules/…/tsconfig…json` row (`-a`: the rows carry NUL
  separators).

- [ ] 5. Apply section 7.4: `readDepthSensitiveConfigPaths` walks each project's directories for
      configuration files, as its oracle does. **Green checkpoint:**

  ```sh
  set -euo pipefail
  bash "$TMPDIR/run-check.sh" s1-green-module env NX_DAEMON=false bunx nx run wbs-fe-01:typecheck:module --skip-nx-cache
  bash "$TMPDIR/run-check.sh" s1-green-typecheck env NX_DAEMON=false bunx nx run wbs-fe-01:typecheck --skip-nx-cache
  bash "$TMPDIR/run-check.sh" s1-green-legacy bun test ./tools/tool-devsync/src/repo-namespacing-handoff.test.ts \
    -t "every legacy source occurrence"
  bash "$TMPDIR/run-check.sh" s1-green-inventory bun test ./tools/tool-devsync/src/workspace-inventory.test.ts
  bash "$TMPDIR/run-check.sh" s1-lint env NX_DAEMON=false bunx nx run wbs-fe-01:lint --skip-nx-cache
  bash "$TMPDIR/run-check.sh" s1-lint-devsync env NX_DAEMON=false bunx nx run tool-devsync:lint --skip-nx-cache
  bash "$TMPDIR/run-check.sh" s1-typecheck-devsync env NX_DAEMON=false bunx nx run tool-devsync:typecheck --skip-nx-cache
  (cd apps/wbs/fe-01 && bash "$TMPDIR/run-check.sh" s1-green-sandbox bunx vitest run \
    --config vitest.node.config.ts --exclude playwright-config.test.ts \
    --exclude src/components/wbs/short-date.test.ts)
  for check in s1-green-module s1-green-typecheck s1-green-legacy s1-green-inventory s1-lint \
    s1-lint-devsync s1-typecheck-devsync s1-green-sandbox; do
    bash "$TMPDIR/expect-status.sh" "$check" 0
  done
  test "$(grep -c '^typecheck:module apps/wbs/fe-01/src/modules/' "$TMPDIR/evidence/s1-green-module.log")" -eq 8
  git status --porcelain --untracked-files=all > "$TMPDIR/evidence/after-green.txt"
  ```

  Expected `status=0` everywhere, eight modules checked, the inventory suite `4 pass`, the legacy pin
  unchanged (`1 pass`; its
  count did not move, because no configuration names a `libs/**` or `apps/**` glob), and the sandbox
  suite equal to step 0 (rehearsed 57·713): the configurations change what Vitest reads for nothing
  it runs.

- [ ] 6. The nine faults of section 8.1 with the fault procedure (`section=8.1`), then the `Proof:`
      comments at the sites its table names: two in `src/modules/tsconfig.module.json`, one in
      `tools/tool-devsync/workspace-inventory.mjs`.
- [ ] 7. Rerun `s1-final-module`, `s1-final-typecheck`, `s1-final-inventory` and `s1-final-sandbox`
      (step 5's commands): unchanged from step 5. The comments changed no count.
- [ ] 8. Append this slice's `verify.md` entry (shape below), then owned-file Prettier over the
      thirteen paths, `--write` then `--check`, from this list, which step 9 reuses; then rerun the
      strict OpenSpec block — **after** the evidence edit.

  ```sh
  set -euo pipefail
  {
    printf '%s\n' apps/wbs/fe-01/project.json apps/wbs/fe-01/src/modules/tsconfig.module.json
    for m in calendar-markers directory directory-management plan-commands plan-feed plan-writer preferences project; do
      printf '%s\n' "apps/wbs/fe-01/src/modules/$m/tsconfig.json"
    done
    printf '%s\n' openspec/changes/adopt-frontend-lifetimes/specs/adopt-frontend-lifetimes/spec.md \
      openspec/changes/adopt-frontend-lifetimes/verify.md tools/tool-devsync/workspace-inventory.mjs
  } > "$TMPDIR/owned.txt"
  test "$(wc -l < "$TMPDIR/owned.txt")" -eq 13
  # shellcheck disable=SC2046 # fixed repository paths without spaces
  GSETTINGS_BACKEND=memory bunx prettier --write $(cat "$TMPDIR/owned.txt")
  # shellcheck disable=SC2046
  GSETTINGS_BACKEND=memory bunx prettier --check $(cat "$TMPDIR/owned.txt")
  ```

  Expected: exit 0, and `All matched files use Prettier code style!` from the check.

- [ ] 9. Hand over — the working tree's changed paths compared with the owned list:

  ```sh
  set -euo pipefail
  git status --porcelain --untracked-files=all | tee "$TMPDIR/evidence/status-after.txt"
  cut -c4- "$TMPDIR/evidence/status-after.txt" | sort > "$TMPDIR/evidence/status-paths.txt"
  sort "$TMPDIR/owned.txt" > "$TMPDIR/evidence/owned-sorted.txt"
  diff "$TMPDIR/evidence/owned-sorted.txt" "$TMPDIR/evidence/status-paths.txt"
  ```

  Expected: the `diff` prints nothing and exits 0: four ` M` paths and nine `??`.

Planner commit subject: `feat(frontend): give every frontend module a type check of its own`.

### Slice 2 — every module indexed and registered, and task 3 closed

Owns (16 paths): `spec.md`, `verify.md`, `tasks.md` (under `openspec/changes/adopt-frontend-lifetimes/`),
the eight `apps/wbs/fe-01/src/modules/*/README.md`, `apps/wiki/cli/src/policy/pilot-policy.test.ts`,
`docs/wiki-policy/{modules.json,policy.json,relationships.json}` and
`tools/tool-devsync/src/repo-namespacing-handoff.test.ts`.

- [ ] 1. Step 0, and the pilot's `pins …` test:

  ```sh
  set -euo pipefail
  bash "$TMPDIR/run-check.sh" base-pins env bash -c 'cd apps/wiki/cli && TOOL_WIKI_TRUSTED_NODE_MODULES=$PWD/../../../node_modules timeout 900 bun test --preload ../../../tools/test/scratch/preload.ts src/policy/pilot-policy.test.ts -t "pins exact pre-index tuples and passes observe lint from external trust"'
  bash "$TMPDIR/expect-status.sh" base-pins 0
  ```

  Expected: `1 pass`, `0 fail` (about 50 seconds). The suite clones committed `HEAD` into its own
  temporary directory and overlays only `pilotPaths` from the working tree, so this slice needs slice
  1's configurations committed — which the slice note's base, slice 1's planner commit, guarantees
  (section 3.2).

- [ ] 2. **The contract first.** Apply section 7.5 ("Every frontend module is a registered wiki
      module") and rerun the strict block: exit 0, `passed` unchanged.
- [ ] 3. Apply section 7.6: the eight index blocks and README paragraphs, and `pilotPaths`. **Red
      checkpoint** — indexes the pilot does not yet declare a check for:

  ```sh
  set -euo pipefail
  bash "$TMPDIR/run-check.sh" s2-red-pins env bash -c 'cd apps/wiki/cli && TOOL_WIKI_TRUSTED_NODE_MODULES=$PWD/../../../node_modules timeout 900 bun test --preload ../../../tools/test/scratch/preload.ts src/policy/pilot-policy.test.ts -t "pins exact pre-index tuples and passes observe lint from external trust"'
  bash "$TMPDIR/expect-status.sh" s2-red-pins 1
  grep -F "unknown applicable check in apps/wbs/fe-01/src/modules/calendar-markers/README.md: check.fe-01.typecheck-module" \
    "$TMPDIR/evidence/s2-red-pins.log"
  ```

  Expected, and rehearsed exactly: `status=1`, `0 pass`, `1 fail`, at the lint's `toBe(0)` with
  `error: unknown applicable check in apps/wbs/fe-01/src/modules/calendar-markers/README.md:
check.fe-01.typecheck-module` — the first README in path order, naming a fact nothing declares.

- [ ] 4. Apply section 7.7 — the fact, the eight rows and boundaries, and `tasks.md` — then date the
      two notes by observation, never by copying a date from this packet:

  ```sh
  set -euo pipefail
  observed=$(date -u +%F)
  note=openspec/changes/adopt-frontend-lifetimes/tasks.md
  test -f "$note"
  test "$(grep -c '<observed-date-l>' "$note")" -eq 2
  sed -i "s/<observed-date-l>/$observed/g" "$note"
  grep -n "050-7-l, observed $observed" "$note"
  if grep -n '<observed-date-l>' "$note"; then echo "placeholder left in $note" >&2; exit 1; else rc=$?; test "$rc" -eq 1; fi
  ```

  Expected: two lines printed, exit 0; task 3's box is `[x]`.

- [ ] 5. **Green checkpoint, and the legacy pin's red:**

  ```sh
  set -euo pipefail
  bash "$TMPDIR/run-check.sh" s2-green-pins env bash -c 'cd apps/wiki/cli && TOOL_WIKI_TRUSTED_NODE_MODULES=$PWD/../../../node_modules timeout 900 bun test --preload ../../../tools/test/scratch/preload.ts src/policy/pilot-policy.test.ts -t "pins exact pre-index tuples and passes observe lint from external trust"'
  bash "$TMPDIR/expect-status.sh" s2-green-pins 0
  bash "$TMPDIR/run-check.sh" s2-red-legacy bun test ./tools/tool-devsync/src/repo-namespacing-handoff.test.ts \
    -t "every legacy source occurrence"
  bash "$TMPDIR/expect-status.sh" s2-red-legacy 1
  ```

  Expected: the `pins …` test `1 pass`; the legacy pin `status=1`, `Expected - 3`, `Received + 3`:
  `"historical policy selector or baseline": 71` → `87`, `"occurrences": 289` → `305`, and the digest
  `8d9667b7d195746954849db31d5e6e106858109737d058581c5d33b4e7097d2e` →
  `68a1e15da4a66840c53c9a57c43583e1b303f2115504abc09e8bbe08d7294e02`, no unclassified entry — the
  same digest on the authoring base and on the real dispatch base (section 3.2). Contexts are keyed by
  their trimmed text, not their line, so a different digest means a counted line elsewhere differs
  from the reviewed tree: record it, use the observed one in step 6, and report it.

- [ ] 6. Apply section 7.8 (the pin's three numbers). If step 5 recorded a different digest, then —
      and only then — replace the digest in that one line with the observed one (a named edit). Rerun
      `s2-green-legacy` (step 5's legacy command): `1 pass`. Then:

  ```sh
  set -euo pipefail
  bash "$TMPDIR/run-check.sh" s2-typecheck env NX_DAEMON=false bunx nx run-many -t typecheck -p tool-devsync,twilight-burokrat --skip-nx-cache
  bash "$TMPDIR/run-check.sh" s2-lint-wiki env NX_DAEMON=false bunx nx run twilight-burokrat:lint:source --skip-nx-cache
  bash "$TMPDIR/run-check.sh" s2-lint-devsync env NX_DAEMON=false bunx nx run tool-devsync:lint --skip-nx-cache
  bash "$TMPDIR/run-check.sh" s2-module env NX_DAEMON=false bunx nx run wbs-fe-01:typecheck:module --skip-nx-cache
  for check in s2-green-legacy s2-typecheck s2-lint-wiki s2-lint-devsync s2-module; do
    bash "$TMPDIR/expect-status.sh" "$check" 0
  done
  git status --porcelain --untracked-files=all > "$TMPDIR/evidence/after-green.txt"
  ```

  Expected `status=0` everywhere.

- [ ] 7. The three faults of section 8.2 with the fault procedure (`section=8.2`), then the `Proof:`
      comments in `pilot-policy.test.ts` at the site its table names. **The comments must not spell a
      pre-namespacing root** (`apps/fe-01/…`, `libs/core/…`): a `.test.ts` line spelling one is a
      counted `test fixture or proof` occurrence. For `w3` write "the frozen `sourceRevision` path of
      `remembered.ts`", not the path itself.
- [ ] 8. Rerun the legacy pin (`s2-comments-legacy`, step 5's command). Expected: `1 pass` — the
      comments moved nothing, because contexts are keyed by their text, not their line (section 3.2).
      If a comment line did spell a legacy root, the pin fails with `test fixture or proof` and
      `occurrences` each one higher per such line, and a new digest: then re-pin all three numbers to
      the observed ones (the named edit of this step) and say so in `verify.md`. Either way, then
      write the pin's own `Proof:` comment above the digest line (section 8.2's last row) and rerun:
      `1 pass`. `repo-namespacing-handoff.test.ts` does not count its own lines.
- [ ] 9. Rerun `s2-final-pins`, `s2-final-legacy` (both `1 pass`) and step 0c's three commands
      (`s2-final-*`): unchanged from step 0.
- [ ] 10. `verify.md` entry. Then owned-file Prettier over the sixteen paths from this list (step 11
      reuses it), `nx format:check --all` (`s2-format`), and the strict OpenSpec block — all after
      the evidence edit. Never a repository-wide format **write**.

  ```sh
  set -euo pipefail
  {
    for m in calendar-markers directory directory-management plan-commands plan-feed plan-writer preferences project; do
      printf '%s\n' "apps/wbs/fe-01/src/modules/$m/README.md"
    done
    printf '%s\n' apps/wiki/cli/src/policy/pilot-policy.test.ts docs/wiki-policy/modules.json \
      docs/wiki-policy/policy.json docs/wiki-policy/relationships.json \
      openspec/changes/adopt-frontend-lifetimes/specs/adopt-frontend-lifetimes/spec.md \
      openspec/changes/adopt-frontend-lifetimes/tasks.md \
      openspec/changes/adopt-frontend-lifetimes/verify.md \
      tools/tool-devsync/src/repo-namespacing-handoff.test.ts
  } > "$TMPDIR/owned.txt"
  test "$(wc -l < "$TMPDIR/owned.txt")" -eq 16
  # shellcheck disable=SC2046 # fixed repository paths without spaces
  GSETTINGS_BACKEND=memory bunx prettier --write $(cat "$TMPDIR/owned.txt")
  # shellcheck disable=SC2046
  GSETTINGS_BACKEND=memory bunx prettier --check $(cat "$TMPDIR/owned.txt")
  bash "$TMPDIR/run-check.sh" s2-format env NX_DAEMON=false bunx nx format:check --all
  bash "$TMPDIR/expect-status.sh" s2-format 0
  ```

  Expected: exit 0 throughout. Prettier leaves each README's one-line index block on one line.

- [ ] 11. Hand over, with slice 1 step 9's block unchanged. Expected: the `diff` prints nothing — sixteen
      ` M` paths.

Planner commit subject:
`feat(frontend): index and register every frontend module in the wiki pilot, and close task 3`.

### Slice 3 — delivery reaches no infrastructure but the routes still owed

Owns (5 paths): `spec.md`, `verify.md`, `tasks.md`,
`docs/superpowers/plans/2026-09-21-batch-4/050-7-frontend-lifetime-map.md`, and one new file,
`apps/wbs/fe-01/src/delivery-boundaries.test.ts`.

- [ ] 1. Step 0. Expected as slice 2's step 0c.
- [ ] 2. **The contract first.** Apply section 7.9 ("Delivery reaches no infrastructure but the routes
      still owed") and rerun the strict block: exit 0, `passed` unchanged.
- [ ] 3. Apply section 7.10: the check, with an **empty** ledger — what the requirement asks of
      delivery. **Red checkpoint:**

  ```sh
  set -euo pipefail
  cd apps/wbs/fe-01
  bash "$TMPDIR/run-check.sh" s3-red env TZ=UTC bunx vitest run src/delivery-boundaries.test.ts
  bash "$TMPDIR/expect-status.sh" s3-red 1
  grep -F "expected [ …(21) ] to deeply equal []" "$TMPDIR/evidence/s3-red.log"
  ```

  Expected, and rehearsed exactly: `status=1`, `Tests 1 failed (1)`, `AssertionError: expected [ …(21)
] to deeply equal []`, and the twenty-one received lines are exactly section 7.11's ledger entries — ten
  broad-client routes of the catalog and import, six of the project runtime's source, four of the
  saved-plan shelf, and `ApplicationServices.preferences is a resource-service`. Compare them line by
  line; a different set is a stop.

- [ ] 4. Apply section 7.11 (the ledger, the task 13 note, the lifetime map's update), then date the two
      notes:

  ```sh
  set -euo pipefail
  observed=$(date -u +%F)
  for note in openspec/changes/adopt-frontend-lifetimes/tasks.md \
    docs/superpowers/plans/2026-09-21-batch-4/050-7-frontend-lifetime-map.md; do
    test -f "$note"
    test "$(grep -c '<observed-date-l>' "$note")" -eq 1
    sed -i "s/<observed-date-l>/$observed/" "$note"
    grep -n "observed $observed" "$note"
    if grep -n '<observed-date-l>' "$note"; then echo "placeholder left in $note" >&2; exit 1; else rc=$?; test "$rc" -eq 1; fi
  done
  ```

  Expected: at least one line printed per file, exit 0.

- [ ] 5. **Green checkpoint:**

  ```sh
  set -euo pipefail
  bash "$TMPDIR/run-check.sh" s3-typecheck env NX_DAEMON=false bunx nx run wbs-fe-01:typecheck --skip-nx-cache
  bash "$TMPDIR/run-check.sh" s3-lint env NX_DAEMON=false bunx nx run wbs-fe-01:lint --skip-nx-cache
  cd apps/wbs/fe-01
  bash "$TMPDIR/run-check.sh" s3-green env TZ=UTC bunx vitest run --no-file-parallelism --maxWorkers=1 \
    src/delivery-boundaries.test.ts src/test-tiers.test.ts
  bash "$TMPDIR/run-check.sh" s3-green-sandbox bunx vitest run --config vitest.node.config.ts \
    --exclude playwright-config.test.ts --exclude src/components/wbs/short-date.test.ts
  for check in s3-typecheck s3-lint s3-green s3-green-sandbox; do bash "$TMPDIR/expect-status.sh" "$check" 0; done
  cd ../../..
  git status --porcelain --untracked-files=all > "$TMPDIR/evidence/after-green.txt"
  ```

  Expected `status=0` everywhere: 2 files, 6 tests (the check and the tier guard's five, which keeps
  the new suite out of the node tier: it names `WebSocket`); sandbox unchanged from step 0.

- [ ] 6. The twenty-three faults of section 8.3 with the fault procedure (`section=8.3`), then the `Proof:`
      comments in `delivery-boundaries.test.ts` at the sites its table names.
- [ ] 7. Rerun `s3-final-green` (step 5's Vitest command) and the sandbox: unchanged.
- [ ] 8. `verify.md` entry. Then owned-file Prettier over the five paths, `nx format:check --all`
      (`s3-format`) and the strict OpenSpec block, all after the evidence edit:

  ```sh
  set -euo pipefail
  printf '%s\n' apps/wbs/fe-01/src/delivery-boundaries.test.ts \
    docs/superpowers/plans/2026-09-21-batch-4/050-7-frontend-lifetime-map.md \
    openspec/changes/adopt-frontend-lifetimes/specs/adopt-frontend-lifetimes/spec.md \
    openspec/changes/adopt-frontend-lifetimes/tasks.md \
    openspec/changes/adopt-frontend-lifetimes/verify.md > "$TMPDIR/owned.txt"
  test "$(wc -l < "$TMPDIR/owned.txt")" -eq 5
  # shellcheck disable=SC2046 # fixed repository paths without spaces
  GSETTINGS_BACKEND=memory bunx prettier --write $(cat "$TMPDIR/owned.txt")
  # shellcheck disable=SC2046
  GSETTINGS_BACKEND=memory bunx prettier --check $(cat "$TMPDIR/owned.txt")
  bash "$TMPDIR/run-check.sh" s3-format env NX_DAEMON=false bunx nx format:check --all
  bash "$TMPDIR/expect-status.sh" s3-format 0
  ```

- [ ] 9. Hand over, with slice 1 step 9's block unchanged. Expected: four ` M` paths and one `??`.

Planner commit subject:
`test(frontend): refuse infrastructure in delivery by symbol identity, the routes still owed recorded`.

### Verification record entries

Each slice appends one entry to `openspec/changes/adopt-frontend-lifetimes/verify.md`, headed
`## Packet 050.7l, slice N — <what the slice did>`, containing only its own observations: the attempt
id and starting hash; step 0's baselines as numbers; every command's status; the red checkpoint's own
diagnostics; the green counts; every fault with its status and observed line; for slice 2 the legacy
pin's digests as observed; and what stayed **pending planner verification** — `wbs-fe-01:test`,
`wbs-fe-01:test:unit`, `wbs-fe-01:build`, the whole pilot suite, `check-indexes committed`,
`tool-devsync:test` and the host gate. Evidence references are basenames relative to that attempt's
evidence directory, never absolute paths. Do not read, quote or restate an earlier entry.

### Dispatch

One attempt per slice, from the reviewed packet, with no network, driven by a Claude subagent. The
base of slice 1 is planning after packets i's and k's real lanes have landed, plus this packet's
commit **cherry-picked** — two paths, this document and one entry in
`docs/findings/current-document-check-exemptions.json`. Never merge the plan branch: its parent is
the undispatched authoring base. Before the first dispatch the planner runs section 9.1's script with
`REAL_BASE=<reviewed-base-sha>`; its `fill=real` output is the dispatch evidence. This block holds the
only absolute paths in this document.

```sh
# Slice 1, from the reviewed base; K2 is packet k's slice-2 planner commit.
/home/df/wd/puni/puni-plan/exec/run-executor.sh \
  050-7-l-isolated-checks-and-architecture 1 <reviewed-base-sha> \
  --driver claude \
  --batch batch-6 \
  --require-ancestor <K2> \
  --slice-note 'reviewed base <reviewed-base-sha>' \
  --preserve evidence

# Slice 2, into the same clone once slice 1 is reviewed and committed; P1 is
# slice 1's planner commit.
/home/df/wd/puni/puni-plan/exec/run-executor.sh \
  050-7-l-isolated-checks-and-architecture 2 P1 \
  --driver claude \
  --batch batch-6 \
  --require-ancestor <K2> \
  --resume --require-ancestor P1 \
  --slice-note 'reviewed base P1' \
  --preserve evidence

# Slice 3, likewise; P2 is slice 2's planner commit.
/home/df/wd/puni/puni-plan/exec/run-executor.sh \
  050-7-l-isolated-checks-and-architecture 3 P2 \
  --driver claude \
  --batch batch-6 \
  --require-ancestor <K2> \
  --resume --require-ancestor P2 \
  --slice-note 'reviewed base P2' \
  --preserve evidence
```

**Lanes with packet m — l dispatches first.** Packet m's rehearsal also modifies `spec.md`,
`tasks.md` and the lifetime map, which this packet's 7.1, 7.5, 7.7, 7.9 and 7.11 patch by context, and
since m's current rehearsal appends its task 14 directly after task 13 in `tasks.md`, 7.11's
`tasks.md` hunk does not apply on it (`patch failed: …tasks.md:162`, the round-2 review). The planner
decided the order: **this packet lands before m**, so its hunks stay as they are against the real
base, and m's packet rebases its task-14 append onto this packet's real lane — m appends by script
after the file's last line, so task 14 follows this packet's task-13 note. Before m's dispatch, m's
section 9.1 `real` mode runs on this packet's real lane.

No `--seed`: no slice reads another attempt's evidence. No `--network`: nothing reaches a host; the
pilot suite clones the local repository only. `--slice-note` is the only channel by which the
reviewed SHA reaches the executor without passing through the clone, and step 0a reads it.
`--driver claude` writes the prompt and stops; the Claude subagent runs the slice and the planner
collects the attempt.

## 7. The code

[Packet fixtures](050-7-l-isolated-checks-and-architecture-patches.tar.gz) supply the numbered patch files.

Eleven patches, in slice order. Step 0b extracts them as `01.diff` … `11.diff`, and section 9.1
records the run that applies all of them, in this order, to a tree extracted from the authoring base
and proves the result byte-identical to the rehearsal's final commit. No diff adds a `Proof:`
comment, and none removes one.

### 7.1 `spec.md` — slice 1, the isolated type check's requirement

`patches/01.diff`

### 7.2 `project.json` — slice 1, the target first

`typecheck:module` loops over the module directories so a new one is checked without editing the
target, and `typecheck` depends on it.

`patches/02.diff`

### 7.3 The nine configurations — slice 1

`patches/03.diff`

### 7.4 `workspace-inventory.mjs` — slice 1, the inventory reads nested configurations

`patches/04.diff`

### 7.5 `spec.md` — slice 2, the registration's requirement

`patches/05.diff`

### 7.6 The eight index blocks, the README paragraphs, and `pilotPaths` — slice 2, the red side

Each block is one line, generated from the directory's files and its production importers on the
planning date; `directory-management` and `preferences` lose the sentence that said the block was
owed, and `preferences` gains "Accepted debt".

`patches/06.diff`

### 7.7 The fact, the rows, the boundaries, and tasks 3 and 12 — slice 2, the green side

Appended after each file's last entry; no existing row changes (section 9.3 compares them).

`patches/07.diff`

### 7.8 The legacy pin's three numbers — slice 2

The digest is the rehearsal's; slice 2 steps 5, 6 and 8 say when the observed one replaces it.

`patches/08.diff`

### 7.9 `spec.md` — slice 3, the architecture check's requirement

`patches/09.diff`

### 7.10 `delivery-boundaries.test.ts` (**new**) — slice 3, with an empty ledger

`patches/10.diff`

### 7.11 The ledger, task 13's note and the lifetime map — slice 3

`patches/11.diff`

## 8. Proofs

Every fault below was injected for real in the planner's rehearsal on 2026-09-24, on the rehearsal
commit of the slice that owns it, through the same `run-fault.sh`: its runner watched with the status
and text its record gives, the files restored and compared, before the next fault. The executor
repeats each one and writes the adjacent `Proof:` comment **only after observing its own result**,
dated with its own observed date — never copied from this document, never before the observation.
Faults that share a site share one comment block, one sentence each.

Two faults per slice kind are **positive** observations — the fault removes the protective part and
the check then lets the bad route through (`t4`, `t6`, and `t2b`, which shows the application's own
check does not see what `t2` sees). For those, status `0` is the observed fact.

**A planner note, not an executor task.** `typecheck:module` has no `targetDefaults` entry and no
`inputs`, so Nx never caches it: every `typecheck`, and so the host gate's step, reruns the eight
`tsc` invocations (about a second on this host). Giving it `inputs` and `cache: true` is an `nx.json`
change, out of this packet's lane.

### 8.1 Slice 1 — the isolated type check (`apps/wbs/fe-01/src/modules/tsconfig.module.json`, `tools/tool-devsync/workspace-inventory.mjs`)

The records for `$TMPDIR/proofs.txt` (`t2b` and `t2c` reuse `t2`'s patch):

```text
t1
module
1
TS2554: Expected 1 arguments, but got 0.
t2
module
1
plan-feed/plan-feed.resource.ts' is not listed within the file list of project
t2b
app
0
-
t2c
gate
nz
Tasks not run because their dependencies failed
t3
module
1
components/ui/button.tsx' is not listed within the file list of project
t4
module
0
Successfully ran target typecheck:module for project wbs-fe-01
t5
module
1
TS5058: The specified path does not exist
t6
gate
0
Successfully ran target typecheck for project wbs-fe-01
t7
inventory
1
-   "apps/wbs/fe-01/src/modules/calendar-markers/tsconfig.json
```

| Id    | Fault                                                                               | Observed (rehearsed)                                                                                                                                                                | Comment above                                                                                                  |
| ----- | ----------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------- |
| `t1`  | a module breaks its own types: `undo` loses its bound project                       | `status=1`; `plan-commands.feature.ts:14:31 - error TS2554: Expected 1 arguments, but got 0.`                                                                                       | `"extends": …` (the target)                                                                                    |
| `t2`  | `plan-commands` imports a sibling's private file, `../plan-feed/plan-feed.resource` | `status=1`; four TS6307, among them `File '…/plan-feed/plan-feed.resource.ts' is not listed within the file list of project '…/plan-commands/tsconfig.json'`                        | `"composite": true,`                                                                                           |
| `t2b` | the same import, against the application's own `tsc --build`                        | `status=0` — the application's check does not see it                                                                                                                                | `"composite": true,` (with `t2`)                                                                               |
| `t2c` | the same import, against `wbs-fe-01:typecheck`                                      | `status=130`; `Tasks not run because their dependencies failed`, `Failed tasks: - wbs-fe-01:typecheck:module`                                                                       | `"extends": …` (with `t1`)                                                                                     |
| `t3`  | `preferences` imports a component, `@/components/ui/button`                         | `status=1`; five TS6307, the first naming `components/ui/button.tsx`                                                                                                                | `"composite": true,` (with `t2`)                                                                               |
| `t4`  | `composite` removed from the base, with `t2`'s import                               | `status=0`; `Successfully ran target typecheck:module` — without `composite` the check sees nothing                                                                                 | `"composite": true,` (with `t2`)                                                                               |
| `t5`  | `preferences/tsconfig.json` deleted                                                 | `status=1`; `error TS5058: The specified path does not exist: '…/preferences/tsconfig.json'.`                                                                                       | `"extends": …` (with `t1`)                                                                                     |
| `t6`  | `typecheck`'s `dependsOn` removed, with `t2`'s import                               | `status=0`; `Successfully ran target typecheck for project wbs-fe-01` — without the dependency the gate's step misses it                                                            | `"extends": …` (with `t1`)                                                                                     |
| `t7`  | the inventory reads each project's root alone again: a directory is skipped         | `status=1`; `@@ -3,69 +3,10 @@`, the first missing row `-   "apps/wbs/fe-01/src/modules/calendar-markers/tsconfig.json␀extends␀../tsconfig.module.json",` (`␀` is a NUL in the log) | `if (entry.isDirectory()) found.push(...(await projectConfigFiles(root, path)));` in `workspace-inventory.mjs` |

"`"extends": …`" is the line `"extends": "../../tsconfig.spec.json",` of `tsconfig.module.json`; the
comment goes directly above it, below the file's opening comment block. `t2c`'s status `130` is how
this Nx reports a task skipped because its dependency failed; any nonzero status is the fact.

#### Proof t1 — a module breaks its own types

`mutations/t1.diff`

#### Proof t2 — a module imports a sibling's private file

`mutations/t2.diff`

#### Proof t3 — a module imports a component

`mutations/t3.diff`

#### Proof t4 — the base without `composite`

`mutations/t4.diff`

#### Proof t5 — a module directory without its configuration

`mutations/t5.diff`

#### Proof t6 — `typecheck` without its dependency

`mutations/t6.diff`

#### Proof t7 — the inventory blind below a project's root

`mutations/t7.diff`

### 8.2 Slice 2 — the registration (`apps/wiki/cli/src/policy/pilot-policy.test.ts`)

The records for `$TMPDIR/proofs.txt`:

```text
w1
pins
1
unindexed candidate path in apps/wbs/fe-01/src/modules/preferences/README.md: apps/wbs/fe-01/src/modules/preferences/tsconfig.json
w2
pins
1
expect(modules.length).toBe(policy.boundaries.length);
w3
pins
1
"path": "apps/fe-01/src/lib/remembered.ts",
```

| Id   | Fault                                                                                                          | Observed (rehearsed)                                                                                                                                                        | Comment above                                                                                                                                       |
| ---- | -------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------- |
| `w1` | `tsconfig.json` left out of the preferences index                                                              | `status=1`, `0 pass`, `1 fail`; `error: unindexed candidate path in apps/wbs/fe-01/src/modules/preferences/README.md: apps/wbs/fe-01/src/modules/preferences/tsconfig.json` | `'apps/wbs/fe-01/src/modules/calendar-markers/README.md',` in `pilotPaths`                                                                          |
| `w2` | the preferences row dropped from `modules.json`, its boundary kept                                             | `status=1`; at `expect(modules.length).toBe(policy.boundaries.length);`, `Expected: 30`, `Received: 29`                                                                     | the same                                                                                                                                            |
| `w3` | the preferences boundary's source selector re-pointed at the namespaced `apps/wbs/fe-01/src/lib/remembered.ts` | `status=1`; the frozen-revision comparison received `[{ "blob": "7ec3f1f0…", "mode": "100644", "path": "apps/fe-01/src/lib/remembered.ts" }]` against `[]`                  | the same                                                                                                                                            |
| pin  | (slice 2 step 8, not a fault patch) the legacy pin before and after the registration                           | `71 → 87`, `289 → 305`, digest `8d9667b7…` → `68a1e15d…`; unchanged by slice 2's comments (step 8)                                                                          | the digest line of `every legacy source occurrence …`, in `repo-namespacing-handoff.test.ts`, below the Optimization and Solver supervisor sentence |

The `w2` counts are this base's (22 existing rows, eight added); the fact is that the two counts
differ by the one dropped row. **Rehearsed and not a fault:** dropping the row **and** its boundary
together left the `pins …` test green (section 3.2).

#### Proof w1 — a module file its index leaves out

`mutations/w1.diff`

#### Proof w2 — a module's mapping row dropped

`mutations/w2.diff`

#### Proof w3 — a boundary bound to a file the frozen revision does not hold

`mutations/w3.diff`

### 8.3 Slice 3 — the architecture check (`apps/wbs/fe-01/src/delivery-boundaries.test.ts`)

Every fault but `c1` and `o1` appends three lines at most to `src/components/chrome/page-nav.tsx`, a
delivery file neither packet i nor k touches; `c1` adds a member to `ProjectRuntime` in
`src/modules/project/contract.ts`; `o1` narrows `SignedInRegion.projectApi` in `src/app-router.tsx`.
None needs to type-check: Vitest transpiles and the check reads the program the checker builds.

```text
d1
delivery
1
"src/components/chrome/page-nav.tsx: httpDirectoryApi is a broad HTTP client",
d2
delivery
1
"src/components/chrome/page-nav.tsx: connect is a broad HTTP client",
d3
delivery
1
"src/components/chrome/page-nav.tsx: httpDirectoryApi is a broad HTTP client",
d4
delivery
1
"src/components/chrome/page-nav.tsx: DirectoryApi is a broad HTTP client",
d5
delivery
1
"src/components/chrome/page-nav.tsx: localStorage is storage",
d6
delivery
1
"src/components/chrome/page-nav.tsx: getItem is storage",
d7
delivery
1
"src/components/chrome/page-nav.tsx: sessionStorage is storage",
d8
delivery
1
"src/components/chrome/page-nav.tsx: WebSocket is a socket",
d9
delivery
1
"src/components/chrome/page-nav.tsx: 'di-bag' is a bag",
d10
delivery
1
"src/components/chrome/page-nav.tsx: createDirectory is a resource-service",
c1
delivery
1
"ProjectRuntime.client is a broad HTTP client",
o1
delivery
1
"SignedInRegion.projectApi is a broad HTTP client",
d11
delivery
1
"src/components/chrome/page-nav.tsx: httpDirectoryApi is a broad HTTP client",
d12
delivery
1
"src/components/chrome/page-nav.tsx: localStorage is storage",
d13
delivery
1
"src/components/chrome/page-nav.tsx: localStorage is storage",
d14
delivery
1
"src/components/chrome/page-nav.tsx: httpDirectoryApi is a broad HTTP client",
d15
delivery
1
"src/components/chrome/page-nav.tsx: httpProjectApi is a broad HTTP client",
d16
delivery
1
"src/components/chrome/page-nav.tsx: httpProjectApi is a broad HTTP client",
d17
delivery
1
"src/components/chrome/page-nav.tsx: httpProjectApi is a broad HTTP client",
d18
delivery
1
"src/components/chrome/page-nav.tsx: Storage is storage",
d19
delivery
1
"src/components/chrome/page-nav.tsx: httpProjectApi is a broad HTTP client",
d20
delivery
1
"src/components/chrome/page-nav.tsx: httpProjectApi is a broad HTTP client",
d21
delivery
1
"src/components/chrome/page-nav.tsx: sessionStorage is storage",
```

Each is `status=1`, `Tests 1 failed (1)`, the received list gaining (or, for `o1`, losing) the lines
below:

| Id    | Bypass class                                                                                           | Observed lines                                                                                                      | Comment above                                                                                  |
| ----- | ------------------------------------------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------- |
| `d1`  | named import of a client factory                                                                       | `+ …: httpDirectoryApi is a broad HTTP client`                                                                      | `file: 'src/lib/wbs-api.ts',`                                                                  |
| `d2`  | renamed import, `httpDirectoryApi as connect`                                                          | `+ …: connect is …`, `+ …: httpDirectoryApi is …`                                                                   | the same                                                                                       |
| `d3`  | namespace import, string-keyed `wbs['httpDirectoryApi']`                                               | `+ …: httpDirectoryApi is a broad HTTP client`                                                                      | `if (ts.isElementAccessExpression(node)) {`                                                    |
| `d4`  | `import type * as wbs`, `wbs.DirectoryApi`                                                             | `+ …: DirectoryApi is a broad HTTP client`                                                                          | `file: 'src/lib/wbs-api.ts',` (with `d1`)                                                      |
| `d5`  | shorthand destructuring, `const { localStorage } = window`                                             | `+ …: localStorage is storage`                                                                                      | `if (ts.isBindingElement(node) && ts.isObjectBindingPattern(node.parent)) {`                   |
| `d6`  | the global, `localStorage.getItem('kept')`                                                             | `+ …: getItem is storage`, `+ …: localStorage is storage`                                                           | `'localStorage',` in `FORBIDDEN_GLOBALS`                                                       |
| `d7`  | a window property, `window.sessionStorage`                                                             | `+ …: sessionStorage is storage` — a member of `WindowSessionStorage`                                               | `'WindowSessionStorage',`                                                                      |
| `d8`  | `new WebSocket(…)`                                                                                     | `+ …: WebSocket is a socket`                                                                                        | `{ names: ['WebSocket'], is: 'a socket' },`                                                    |
| `d9`  | `import { DiBag } from 'di-bag'`                                                                       | `+ …: 'di-bag' is a bag`, `+ …: DiBag is a bag`, `+ …: createBuilder is a bag`                                      | `if (/(^\|\/)node_modules\/di-bag\//.test(path)) return 'a bag';`                              |
| `d10` | a resource file by path                                                                                | `+ …: '@/modules/directory/directory.resource' is a resource-service`, `+ …: createDirectory is a resource-service` | `if (/^apps\/wbs\/fe-01\/src\/modules\/[^/]+\/[^/]+\.resource\.ts$/.test(path)) {`             |
| `c1`  | `ProjectRuntime` gains `readonly client: ProjectApi;`                                                  | `+ "ProjectRuntime.client is a broad HTTP client"`                                                                  | `{ file: 'src/modules/project/contract.ts', name: 'ProjectRuntime' },`                         |
| `o1`  | a route paid off: `projectApi?: undefined;`                                                            | `- "SignedInRegion.projectApi is a broad HTTP client"` — and the ledger fails until it is struck                    | `const OWED: readonly string[] = [`                                                            |
| `d11` | `const key = 'httpDirectoryApi'`, then `wbs[key]` on a namespace import                                | `+ …: httpDirectoryApi is a broad HTTP client`                                                                      | `if (ts.isElementAccessExpression(node)) {` (with `d3`)                                        |
| `d12` | `const key = 'localStorage'`, then `window[key]`                                                       | `+ …: localStorage is storage`                                                                                      | the same (with `d3`, `d11`)                                                                    |
| `d13` | a computed destructuring, `const { [key]: kept } = window`                                             | `+ …: localStorage is storage`                                                                                      | `if (ts.isBindingElement(node) && ts.isObjectBindingPattern(node.parent)) {` (with `d5`)       |
| `d14` | an indexed-access type, `(typeof import('@/lib/wbs-api'))['httpDirectoryApi']`                         | `+ …: httpDirectoryApi is a broad HTTP client`                                                                      | `if (ts.isIndexedAccessTypeNode(node)) {`                                                      |
| `d15` | `export * from '@/lib/wbs-api'` in a delivery file                                                     | `+ …: DirectoryApi is …`, `+ …: ProjectApi is …`, `+ …: httpDirectoryApi is …`, `+ …: httpProjectApi is …`          | `ts.isExportDeclaration(node) &&` (the line above `(node.exportClause === undefined \|\| …)`)  |
| `d16` | `export * as wbs from '@/lib/wbs-api'`                                                                 | `+ …: DirectoryApi is …`, `+ …: ProjectApi is …`, `+ …: httpDirectoryApi is …`, `+ …: httpProjectApi is …`          | `!accessed &&` (with `d17`; the `export * as` widening is redundant with the namespace clause) |
| `d17` | `import * as wbs …; export { wbs };` — the namespace object escaping whole                             | the same four lines                                                                                                 | `!accessed &&`                                                                                 |
| `d18` | `Reflect.get(window, 'localStorage')` — a value named by no symbol, typed by the call                  | `+ …: Storage is storage`                                                                                           | `if (ts.isCallExpression(node)) {`                                                             |
| `d19` | `export const load = () => import('@/lib/wbs-api');` — the whole module through `import()`             | the same four lines as `d15`                                                                                        | `if (wholeSymbol !== undefined) {`                                                             |
| `d20` | `import type * as wbs …; export type Api = typeof wbs;` — the whole module as a type                   | the same four lines                                                                                                 | `!accessed &&` (with `d16`, `d17`)                                                             |
| `d21` | `export const pick = <K extends 'localStorage' \| 'sessionStorage'>(k: K) => window[k];`, never called | `+ …: localStorage is storage`, `+ …: sessionStorage is storage`                                                    | `(type.flags & ts.TypeFlags.TypeParameter) === 0` in `literalKeys`                             |

`d11` to `d15` each **passed** the first version of this check, `d16` to `d18` the second and `d19` to `d21` the third; the first read a key's spelling (observed
here and by the round-1 review, `status=0` with typecheck and lint green); each is a bypass class the
key-typed clauses close.

**`d15`, `d16`, `d17`, `d19` and `d20` share one fault text**, `…: httpProjectApi is a broad HTTP
client`, because each re-exports or reaches the whole client module. The records cannot tell their
clauses apart: the planner reads each fault's log for the four added lines — `DirectoryApi`,
`ProjectApi`, `httpDirectoryApi`, `httpProjectApi` — and the sites above say which clause is proved.
`d16` is caught by two clauses, so removing either one alone lets nothing through. Its `Proof:`
comment is accepted only when it says so, naming `d17` and `d20` beside it at `!accessed &&`.

(`…` stands for `"src/components/chrome/page-nav.tsx`. In the `d9` row the `\|` is the table's
escape for `|`; the line in the file has none.)

#### Proof d1 — a client factory by a named import

`mutations/d1.diff`

#### Proof d2 — a client factory by a renamed import

`mutations/d2.diff`

#### Proof d3 — a client factory by a string key through a namespace

`mutations/d3.diff`

#### Proof d4 — a client type through a type-only namespace

`mutations/d4.diff`

#### Proof d5 — storage by shorthand destructuring

`mutations/d5.diff`

#### Proof d6 — storage by the global

`mutations/d6.diff`

#### Proof d7 — storage by a window property

`mutations/d7.diff`

#### Proof d8 — a socket

`mutations/d8.diff`

#### Proof d9 — the DI container

`mutations/d9.diff`

#### Proof d10 — a resource-service file

`mutations/d10.diff`

#### Proof c1 — a context type handing delivery a client

`mutations/c1.diff`

#### Proof o1 — a route still owed, paid off

`mutations/o1.diff`

#### Proof d11 — a client factory by a const key through a namespace

`mutations/d11.diff`

#### Proof d12 — storage by a const key on the window

`mutations/d12.diff`

#### Proof d13 — storage by a computed destructuring

`mutations/d13.diff`

#### Proof d14 — a client factory through an indexed-access type

`mutations/d14.diff`

#### Proof d15 — a client module re-exported whole

`mutations/d15.diff`

#### Proof d16 — a client module re-exported as a namespace

`mutations/d16.diff`

#### Proof d17 — a namespace object escaping whole

`mutations/d17.diff`

#### Proof d18 — storage named by no symbol, returned by `Reflect.get`

`mutations/d18.diff`

#### Proof d19 — a client module through a dynamic `import()`

`mutations/d19.diff`

#### Proof d20 — a client module as a type, `typeof wbs`

`mutations/d20.diff`

#### Proof d21 — storage by an uncalled getter with a constrained key

`mutations/d21.diff`

## 9. Verification

### 9.1 Every fenced diff applies, extracted from this document, in slice order

The fixture patches must apply in slice order and produce exactly the rehearsal's final tree. Every fault patch must apply to the tree its slice leaves — on the authoring base, on that base with packets i's and k's
executor output simulated, **and on the real dispatch base**. The script has three modes:

- `fill=0` — the authoring base; the result must be byte-identical to the rehearsal's final commit.
- `fill=1` — the authoring base with a two-line `// Proof:` comment inserted above each of the
  twenty-two comment sites packets i and k name — packet i's twelve in `session-runtime.ts` and three
  in `app.tsx`, packet k's four more in `session-runtime.ts` and three in `app.tsx` — and every
  `<observed-date-i>` and `<observed-date-k>` note dated; between slices 2 and 3 this packet's own
  slice-2 notes are dated too, as its executor does.
- `fill=real` — the base named by `REAL_BASE`: planning after packets i's and k's real lanes, plus
  this packet's commit cherry-picked (section 6, Dispatch). Nothing is filled. The result must change
  exactly the twenty-eight owned paths; every one of them but `tasks.md` and the lifetime map must
  equal the rehearsal's final bytes, and those two must equal them once every `observed <date>` is
  normalised. **This mode's output is the dispatch evidence**: the planner runs it with
  `REAL_BASE=<the reviewed base SHA>` before the first dispatch and records it beside the review.
  Unset, the mode prints that it was skipped and proves nothing.

No script, no Prettier and no `node_modules` are needed: every change is a diff.

```sh
set -euo pipefail
packet=docs/superpowers/plans/2026-09-21-batch-6/050-7-l-isolated-checks-and-architecture.md
base=59cfe22a42c5471fa1f3aa714a722faabce9e8d5
final=f72c27edf590afd162439ff7edde59db5e2aab98
real_base=${REAL_BASE:-}
test -f "$packet"
# Inserts a two-line comment above the Nth line (default 1) whose trimmed text is exactly $2.
fill_above() {
  file=$1
  anchor=$2
  nth=${3:-1}
  test -f "$file"
  test "$(awk -v a="$anchor" '{ t = $0; sub(/^ +/, "", t) } t == a { n++ } END { print n + 0 }' "$file")" -ge "$nth"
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
  for id in "$@"; do git -C "$work/tree" apply --unidiff-zero --check "$work/mutations/$id.diff"; done
}
# Applies the numbered patches named on the command line, each checked first.
apply_patches() {
  for n in "$@"; do
    git -C "$work/tree" apply --check "$work/patches/$n.diff"
    git -C "$work/tree" apply "$work/patches/$n.diff"
  done
}
# A note with every "observed <date>" normalised, placeholder or date.
dates_of() { sed -E 's/observed (<observed-date-[a-z]+>|[0-9]{4}-[0-9]{2}-[0-9]{2})/observed D/g' "$1"; }
notes="openspec/changes/adopt-frontend-lifetimes/tasks.md docs/superpowers/plans/2026-09-21-batch-4/050-7-frontend-lifetime-map.md"
for fill in 0 1 real; do
  from=$base
  if [ "$fill" = real ]; then
    if [ -z "$real_base" ]; then echo "fill=real skipped: REAL_BASE unset, not dispatch evidence"; continue; fi
    from=$real_base
  fi
  work=$(mktemp -d "${TMPDIR:?}/extract-XXXXXX")
  mkdir -p "$work/patches" "$work/mutations" "$work/tree"
  bash "$(dirname -- "$packet")/read-frontend-plan-patches.sh" "$packet" "$work" patches
  count=$(find "$work/patches" -name '*.diff' | wc -l)
  echo "fill=$fill extracted=$count"
  test "$count" -eq 11
  bash "$(dirname -- "$packet")/read-frontend-plan-patches.sh" "$packet" "$work" mutations
  count=$(find "$work/mutations" -name '*.diff' | wc -l)
  echo "fill=$fill fault-patches=$count"
  test "$count" -eq 33
  git archive "$from" | tar -x -C "$work/tree"
  fe="$work/tree/apps/wbs/fe-01"
  if [ "$fill" = 1 ]; then
    runtime="$fe/src/runtime/session-runtime.ts"
    # Packet i's eleven slice-1 runtime sites, as its own section 9.1 fills them, and g1;
    # then packet k's four: x1/x5, x4/e2, x6/e3 and x7 (x2/e1 and x3 are packet i's lines).
    for anchor in "if (identity.userId === wanted?.userId) return latest;" "wanted = null;" \
      "await projects.leave();" "isCurrent: () => isCurrent() && dependencies.isCurrent()," \
      "if (!isCurrent()) return;" "return state.status === 'live' && state.services === built;" \
      "return acquireTransactionally(bag, () => ({" \
      "if (refusal instanceof TransitionSupersededError) return;" \
      "? new PartialAcquisitionError(failure.cause, recorded(failure.release))" \
      "return state.status === 'live' && state.services.userId === userId ? state.services : null;" \
      "await owner.leave();" "const slot = createLifetimeSlot<SessionRuntime>(budgetMs);" \
      "if (slot.snapshot().status === 'fatal') return 'fatal';" \
      "return wanted === null ? 'signed-out' : 'overtaken';"; do
      fill_above "$runtime" "$anchor"
    done
    fill_above "$runtime" "refusedByRuntime.add(refusal);" 2
    fill_above "$runtime" "refusedByRuntime.add(refusal);" 1
    test "$(grep -c 'Proof: simulated' "$runtime")" -eq 16
    app="$fe/src/app.tsx"
    # Packet i's g2 to g4, then packet k's a1, a2 and p1.
    for anchor in "if (sessionState.status === 'fatal') return <LifetimeFault fault={sessionState.fault} />;" \
      "void sessionOwner.leave();" \
      "void sessionOwner.open({ userId: session.user.id, credential: session.token });" \
      "account={<ThemedAccountMenu username={session.user.username} onSignOut={signOut} />}" \
      "if (exit === 'signed-out') onSignedOut();" \
      "if (projectState.status === 'fatal' && projectState.terminal)"; do
      fill_above "$app" "$anchor"
    done
    test "$(grep -c 'Proof: simulated' "$app")" -eq 6
    for note in $notes; do
      sed -i -E 's/<observed-date-[ik]>/2026-09-25/g' "$work/tree/$note"
      if grep -n '<observed-date-[ik]>' "$work/tree/$note"; then exit 1; else rc=$?; test "$rc" -eq 1; fi
    done
    echo "fill=1 filled-sites=22, packets i's and k's notes dated"
  fi
  git -C "$work/tree" init -q
  git -C "$work/tree" add -A --force
  git -C "$work/tree" -c user.email=x@example.invalid -c user.name=x commit -qm base
  apply_patches 01 02 03 04
  check_faults t1 t2 t3 t4 t5 t6 t7
  echo "fill=$fill slice 1 applied, its 7 fault patches check"
  apply_patches 05 06 07 08
  check_faults w1 w2 w3
  echo "fill=$fill slice 2 applied, its 3 fault patches check"
  if [ "$fill" = 1 ]; then
    sed -i 's/<observed-date-l>/2026-09-26/g' "$work/tree/openspec/changes/adopt-frontend-lifetimes/tasks.md"
    echo "fill=1 slice 2's two notes dated"
  fi
  apply_patches 09 10 11
  check_faults d1 d2 d3 d4 d5 d6 d7 d8 d9 d10 c1 o1 d11 d12 d13 d14 d15 d16 d17 d18 d19 d20 d21
  echo "fill=$fill slice 3 applied, its 23 fault patches check"
  git -C "$work/tree" status --porcelain --untracked-files=all | wc -l
  mkdir "$work/final"
  git archive "$final" | tar -x -C "$work/final"
  if [ "$fill" = 0 ]; then
    diff -r --exclude=.git "$work/tree" "$work/final"
    echo "fill=0 tree identical to $final"
  elif [ "$fill" = 1 ]; then
    echo "fill=1 simulated comments left: $(cat "$fe/src/runtime/session-runtime.ts" "$fe/src/app.tsx" | grep -c 'Proof: simulated')"
  else
    git -C "$work/tree" status --porcelain --untracked-files=all | cut -c4- | sort > "$work/changed.txt"
    git diff --name-only "$base" "$final" | sort > "$work/owned.txt"
    diff "$work/owned.txt" "$work/changed.txt"
    echo "fill=real changed exactly the $(wc -l < "$work/owned.txt") owned paths"
    while IFS= read -r f; do
      case " $notes " in
        *" $f "*) diff <(dates_of "$work/tree/$f") <(dates_of "$work/final/$f") ;;
        *) cmp "$work/tree/$f" "$work/final/$f" ;;
      esac
    done < "$work/owned.txt"
    echo "fill=real every owned path equals the rehearsal's, the two notes but for dates"
  fi
done
```

Observed on 2026-09-25, after the final Prettier `--check` of this revision, in a scratch clone with
`REAL_BASE=fbbe5eee4` — the real dispatch base as it stands: batch-6 integration `58c338072` (main
with packets i's and k's real lanes merged), this packet's first three commits `b43e8a3b8`,
`5750f395f` and `4a75478fa` cherry-picked, and this revision laid over them as one scratch commit
(on no branch):

```text
fill=0 extracted=11
fill=0 fault-patches=33
fill=0 slice 1 applied, its 7 fault patches check
fill=0 slice 2 applied, its 3 fault patches check
fill=0 slice 3 applied, its 23 fault patches check
28
fill=0 tree identical to f72c27edf590afd162439ff7edde59db5e2aab98
fill=1 extracted=11
fill=1 fault-patches=33
fill=1 filled-sites=22, packets i's and k's notes dated
fill=1 slice 1 applied, its 7 fault patches check
fill=1 slice 2 applied, its 3 fault patches check
fill=1 slice 2's two notes dated
fill=1 slice 3 applied, its 23 fault patches check
28
fill=1 simulated comments left: 22
fill=real extracted=11
fill=real fault-patches=33
fill=real slice 1 applied, its 7 fault patches check
fill=real slice 2 applied, its 3 fault patches check
fill=real slice 3 applied, its 23 fault patches check
28
fill=real changed exactly the 28 owned paths
fill=real every owned path equals the rehearsal's, the two notes but for dates
```

On that base slice 2's legacy red was `71 → 87`, `289 → 305` and the digest
`68a1e15da4a66840c53c9a57c43583e1b303f2115504abc09e8bbe08d7294e02`, exactly section 7.8's, which
then passed unedited. Packet m's lane is not in it: this packet dispatches first (section 6,
Dispatch).

`git apply --check` prints nothing on success, which is why the script's own `echo` lines are the
evidence and why every count is asserted rather than printed. The number printed after slice 3 is
the paths changed against the base: twenty-eight — every owned path of the three slices but
`verify.md`, which the executor writes. **A failed check stops the run.**

Every **intermediate** tree typechecks: `wbs-fe-01:typecheck` exit 0 on all three rehearsal commits,
each committed with the hooks on. Exactly three trees do not pass their slice's check: the red
checkpoints, each the previous slice's commit plus that slice's contract and test side (section 6
gives each one's diagnostics).

### 9.2 The strict OpenSpec block, reproduced

```sh
set -euo pipefail
mkdir -p "$TMPDIR/evidence"
report=$(mktemp "$TMPDIR/evidence/openspec-validation.XXXXXX.json")
bash docs/superpowers/plans/checks/validate-openspec.sh "$report"
```

Rehearsed on the base and after every contract step:
`{"items":114,"passed":114,"failed":0}`.

### 9.3 Commands actually run, and what each reported

All on 2026-09-24, by this packet's author, on the throwaway branch `rehearse/050-7-l` cut at the
authoring base `59cfe22a`, each slice committed **with the hooks on** (lefthook's wiki, secrets,
format and lint checks passed for all three): `b316bdcb` (slice 1), `0bd1bd3e` (slice 2) and
`f72c27ed` (slice 3), the final tree section 9.1 compares against. This is the fourth rehearsal,
`rehearse/050-7-l-r4`, cut on 2026-09-25 after the dispatch review from the third's slice 2
(the third, `rehearse/050-7-l-r3` with slice 3 `7d782cc5`, kept, added what its round-2 review asked); its
slices 1 and 2 are the first rehearsal's (`rehearse/050-7-l`, `02b1d077`, `993a7ba3`, `dbc63953`,
kept) byte for byte; the second rehearsal (`rehearse/050-7-l-r2`, slice 3 `be181225`, kept) added
the key-typed clauses, the port bundles and the lifetime map's credential sentence; this one adds
the namespace-escape and call-result clauses, `export * as`, and the twenty-first owed route; this
one the `import()` clause, the `typeof` namespace and the key's constraint. Each red was observed on the
previous slice's commit plus that slice's contract and test side only; each fault was run through
`run-fault.sh` on the final tree, where each file it touches is as its slice left it.

| Check                                                       | Base `59cfe22a` | Slice 1                            | Slice 2                                          | Slice 3                        |
| ----------------------------------------------------------- | --------------- | ---------------------------------- | ------------------------------------------------ | ------------------------------ |
| sandbox node suite (files·tests)                            | 57·713          | 57·713                             | 57·713                                           | 57·713                         |
| `wbs-fe-01:typecheck`, `wbs-fe-01:lint`                     | 0, 0            | 0, 0                               | 0, —                                             | 0, 0                           |
| `wbs-fe-01:typecheck:module`                                | no target       | red: 8 × TS5058; green: 0          | 0                                                | 0                              |
| depth-sensitive inventory suite                             | 4 pass          | red: 59 rows absent; green: 4 pass | 4 pass                                           | 4 pass                         |
| pilot `pins …` test                                         | 1 pass          | 1 pass                             | red: `unknown applicable check …`; green: 1 pass | 1 pass                         |
| whole pilot suite                                           | —               | —                                  | 21 pass, 0 fail (398 s)                          | —                              |
| legacy pin                                                  | 1 pass (289)    | 1 pass (289)                       | red `71→87`, `289→305`; green 1 pass             | 1 pass                         |
| `typecheck` tool-devsync + twilight-burokrat; `lint:source` | —               | —                                  | 0; 0                                             | —                              |
| `delivery-boundaries` + tier guard                          | —               | —                                  | —                                                | red `…(21)` vs `[]`; green 2·6 |
| faults observed, files restored and compared                | —               | 9 of 9                             | 3 of 3                                           | 23 of 23                       |
| strict OpenSpec                                             | 114 · 114 · 0   | 114 · 114 · 0                      | 114 · 114 · 0                                    | 114 · 114 · 0                  |

On the final tree the planner-only runs of section 9.4 gave: `tool-devsync:test` `371 pass`, `0 fail` (26 files);
`wbs-fe-01:test` UTC `147` files, `3095` tests and Auckland `2`·`3`, all passing — `146`·`3094` on the base (one
earlier whole run failed `plan-keyboard.test.tsx` once under load; the file passed alone). On an earlier draft of slice 1 whose base configuration excluded `libs`
tests by one `libs/**` glob, `tool-devsync:test` failed only `every legacy source occurrence …`, on
one more `current recursive selector` — why the exclusion is three explicit globs now.

**Also rehearsed, and not faults:**

- With the element-access clause removed from the check, `d3` **passed**; with the binding clause
  removed, `d5` **passed**; with it back, a renamed destructuring (`const { localStorage: kept } =
window`) is caught by the identifier clause alone. Both clauses are the only witnesses of their
  bypass class.
- Dropping the preferences row **and** its boundary left the `pins …` test green (section 3.2).
- The whole pilot suite, run with the indexes present but `modules.json`, `policy.json` and
  `relationships.json` as on the base, failed three tests — the `pins …` lint, `refuses prose facts
…` and `refuses a selected pilot index omitted …` — each on the first frontend README in path order;
  with the registration, 21 pass. `refuses prose facts …`'s pinned first offender stays
  `apps/wbs/be-01/src/module/optimization/README.md`: `apps/wbs/be-01` sorts before `apps/wbs/fe-01`.
- Faults `t1` to `t6` ran against the slice-1 tree before slice 2 existed, and again on the final
  tree through `run-fault.sh`, with the same statuses and lines.
- This document's own step 0b and fault procedure, extracted from the committed text, reran all
  thirty-five observations on the final tree of the fourth rehearsal: every one as its record says,
  and `git status` identical before and after.
- `d19` to `d21` against the third rehearsal's check (`7d782cc5`'s): each `status=0`. With the
  `import()` clause disabled `d19` passes; with the `typeof` skip restored `d20` passes; with no
  constraint read `d21` passes; with the call clause removed `d18` no longer names `Storage`.
- Every probe the dispatch review ran (`n2b`–`n9c`, `q1`–`q17`, both `Reflect.get` forms), against
  this check: all caught but `q8` and `q12`, both reached through `any` (section 9.5).
- `d16` to `d18` against the second rehearsal's check (`be181225`'s `delivery-boundaries.test.ts`):
  each `status=0`. With the call clause removed `d18` no longer names `httpDirectoryApi`; with the
  namespace clause removed `d17` passes; with that clause and the `export * as` widening both removed
  `d16` passes.
- `d11` to `d15` against the first rehearsal's check (`dbc63953`'s `delivery-boundaries.test.ts`):
  each `status=0` — the bypasses the round-1 review found, reproduced before the fix.
- The round-1 review also observed, on its own scratch tree, that `import('@/lib/wbs-api').then(m =>
m.httpDirectoryApi)`, a destructured `await import(…)`, re-exports through `src/lib/api.ts`,
  `import('@/lib/wbs-api').DirectoryApi`, `globalThis.localStorage` and `self.sessionStorage` are all
  caught; and that laundering a client through a non-delivery wrapper in `src/lib` is not (section
  3.5).
- `wbs-fe-01:build` on the second rehearsal's final tree: exit 0 (the round-1 review also observed exit 0 on the first rehearsal's).

### 9.4 Planner-only, with the expected relative delta

| Check                                                                                                                                                                                               | Expected, relative to the base                                                                                   | Planner's own rehearsal                                      |
| --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------ |
| `NX_DAEMON=false env -u CLAUDECODE -u CLAUDE_CODE_ENTRYPOINT bunx nx run wbs-fe-01:test:unit`                                                                                                       | unchanged by every slice                                                                                         | 59·736 on the final tree, one known host-load timeout (4.3)  |
| `NX_DAEMON=false env -u CLAUDECODE -u CLAUDE_CODE_ENTRYPOINT bunx nx run wbs-fe-01:test`                                                                                                            | UTC: slice 3 **+ 1 file, + 1 test**; Auckland zoned unchanged                                                    | UTC 147·3095 and zoned 2·3 on the final tree (base 146·3094) |
| `NX_DAEMON=false bunx nx run wbs-fe-01:build`                                                                                                                                                       | exit 0 after each slice; no module configuration is read by Vite's build beyond its compiler options             | exit 0 on the final tree (9.3)                               |
| `(cd apps/wiki/cli && TOOL_WIKI_TRUSTED_NODE_MODULES=$PWD/../../../node_modules bun test --preload ../../../tools/test/scratch/preload.ts src/policy/pilot-policy.test.ts)`, after slice 2's commit | 21 pass, 0 fail — unchanged                                                                                      | 21 pass on slice 2's tree (9.3)                              |
| `bun run apps/wiki/cli/src/cli.ts check-indexes committed . <slice-2 commit>`                                                                                                                       | exit 0; eight `module.frontend.*` indexes                                                                        | `check-indexes working` exit 0 with the eight                |
| `NX_DAEMON=false env -u CLAUDECODE -u AGENT bunx nx run tool-devsync:test --skip-nx-cache`, with each slice committed or staged                                                                     | unchanged; the legacy pin as slice 2 re-pinned it                                                                | 371 pass, 0 fail on the final tree                           |
| `CI=1 E2E_PORT_SHIFT=<…> … bunx nx run wbs-fe-01:e2e`, **unfiltered**, on the final integration commit                                                                                              | exit 0. No reader-visible change; the batch README requires the whole browser suite once a frontend change lands | **Pending planner verification.** Not run, not waived.       |
| `bin/h2puni-gate.sh <sha>`                                                                                                                                                                          | exit 0 on the shared build host — its `typecheck` step now runs `typecheck:module` first                         | **Not run**; reported as pending, never as passed.           |

`env -u CLAUDECODE -u CLAUDE_CODE_ENTRYPOINT` is not decoration: `CLAUDECODE=1` changes Bun's test
output and fails thirteen unrelated tests in this repository.

### 9.5 What none of this proves

- **Isolation is per list, not per rule.** A module may reach anything in the shared list and its own
  `files`; the lists were cut from what each module reaches today and are reviewed, not derived from
  the K-rules. `plan-writer` and `project` reach delivery through `lib/local-write.ts`, and
  `directory`, `directory-management` and `plan-writer` through `plan-refusal.ts`: recorded in their
  configurations, not refused.
- **The pilot does not require registration.** A module dropped from both `modules.json` and
  `policy.json` goes unnoticed (section 3.2) until WBS `021844c4`'s check.
- **The architecture check does not follow a string** (the credential), does not classify `src/lib`,
  and judges context types one member deep. A value reached through `Reflect.get` or a generic
  getter is caught where a call returns it (the call clause, `d18`), because the library types
  `Reflect.get` precisely, and a key constrained by a type parameter is read by its constraint
  (`d21`). **This is the last spelling round, by planner decision, and these are the stated limits**:
  a value whose type names no forbidden symbol — a client laundered through an unforbidden wrapper
  type in `src/lib`, or anything typed `any`, such as `Object.entries(window)` or
  `Object.getOwnPropertyDescriptor(window, 'localStorage')?.value` (the dispatch review's `q12` and
  `q8`, both passing) — is not caught, and no further spelling class is hunted. A `require(…)` is not seen either;
  `wbs-fe-01:typecheck` (TS2591) and `lint` (`no-require-imports`, `no-unsafe-*`) refuse it instead,
  observed by the round-1 review.
  The second dispatch review added three passing spellings, accepted as stated limits too: `p16`,
  Vite's `import.meta.glob('/src/lib/wbs-api.ts', { eager: true })`, whose argument is a string
  and not a module specifier (the typed form `import.meta.glob<typeof import('@/lib/wbs-api')>` is
  caught); `p34`, `import(spec)` with a non-literal specifier, which resolves to no module; and
  `p40`, `Reflect.get(globalThis, 'WebSocket')`, a constructor value whose type is not the
  forbidden `WebSocket` symbol (`Reflect.get(window, 'localStorage')` is caught).
- **Lint types module files against the module's composite program** (section 3.1): eslint ignores
  the TS6307 errors that program carries; `typecheck:module` is what reports them.
- **No browser ran**: nothing reader-visible changed, and the planner's unfiltered Chromium run is
  pending, not waived.
- The authoring base carries packets i's and k's **rehearsed** diffs; section 9.1's `fill=real` run on
  the real base after both lanes land is what proves the rest.

## 10. Stop conditions

Each is false on the rehearsal tree, checked on 2026-09-24.

1. Step 0a's status is not empty, or `base` differs from the slice note's SHA.
2. Step 0b extracts other than 11 patches or other than 33 fault patches.
3. A patch fails `git apply --check`. Stop and report the exact error; never hand-edit a file into
   shape.
4. A baseline (step 0c, or slice 2's `base-pins`) exits non-zero. Stop, except for the known cases in 11.
5. A red checkpoint shows **no** failure, or different diagnostics than section 6 names — for slice
   3, a received list other than section 7.11's twenty-one entries.
6. A green run differs from its step-0 number by anything but the slice's own additions.
7. A fault's runner does not end as its record says, after the one redo preamble rule 20 allows.
8. The strict OpenSpec block exits non-zero, or `passed` falls below step 0's number.
9. Slice 2 step 5's legacy red shows counts other than `87` and `305`, or any unclassified entry. A
   different **digest** alone is not a stop there (step 5 says what to do); step 8's counts are
   governed by step 8.
10. The pilot `pins …` test cannot clone the repository in the sandbox (a Git permission or
    cross-device error, not a test failure): record it, mark every slice-2 pilot observation pending
    planner verification, and stop after step 6 — do not guess at the faults.
11. **Known, not this packet's:** `spawnSync bun ETIMEDOUT` in `playwright-config.test.ts`, or a single
    Vitest timeout in a suite this packet does not touch, on a loaded host. Record it, rerun **that
    file alone once**, and stop only if it fails again.
12. At hand-over, the status shows any path outside the slice's own list.
13. Anything asks for a `git` state change in the clone, a network call, a browser, or `--no-verify`.

## 11. Out of lane

- Every production source file of fe-01: `src/components`, `src/runtime`, `src/lib`, `app.tsx`,
  `app-router.tsx`, `main.tsx`, every module's source and tests. The faults inject into
  `page-nav.tsx`, `project/contract.ts`, `app-router.tsx`, `plan-commands.feature.ts` and
  `preference-keys.ts` and restore them byte for byte; none is committed.
- `tools/tool-devsync/src/module-labels.test.ts` (frontend label agreement is WBS `021844c4`'s),
  `tools/tool-devsync/src/workspace-inventory.test.ts` (its oracle is the reference slice 1 meets),
  `docs/code-organization/kinds.json`, the backend modules.
- `bun.lock`, `package.json`, `nx.json`, every Vitest configuration and `vitest.node-suites.ts`.

## 12. Hand-over to the next packet

- **Task 13's remainder — the catalog facade.** A session-owned `ProjectCatalog` feature (list,
  create, open, rename, import) over a port cut from a `ProjectApi` the session runtime builds from
  its credential, beside the directory's; the project runtime's source (the client, the socket
  factory, `projectServicesOver`) built by the session and handed to its project owner; `ProjectPage`
  then takes the catalog and the owner and neither `token` nor `api`, and `SignedInRegion` loses
  `token` and `projectApi`. Each of those strikes ledger lines in `delivery-boundaries.test.ts`, which
  fails until they are struck. `testing/project-page-over-owner.tsx` can keep its `api` prop and build
  the catalog and the services from it, so the page's suites need not change. A branded credential
  type would let the check follow the token as well.
- **Task 10** strikes the four saved-plan lines when the shelf gets its feature facade.
- **Task 12's graph checks**: sealing the six unsealed modules gives each a graph and a `check.ts`;
  then WBS `021844c4` can add `{ root: 'apps/wbs/fe-01/src/modules', segment: 'frontend' }` to
  `MODULE_ROOTS`, whose "registers every module in the pilot" clause closes section 3.2's gap. The
  `preferences` resource's ledger line goes when the per-project layout stores get a feature.
- **WBS `6316cf1a`**, the backend twin: this packet's `tsconfig.module.json` shape — composite, one
  shared base with `${configDir}`, `files` per module, a looping target that a `typecheck` depends on
  — carries over; the backend's lists will be longer.
- **Task 11** is untouched and keeps every residual packets i, j and k gave it.

## 13. Assumptions recorded rather than asked

1. **"Isolated" means refuses what it reaches but does not list** (section 3.4, decision 1), the only
   reading under which the backend follow-up's watched negative — "a module importing a sibling's
   private file fails its own target" — can be observed.
2. **The predecessors of section 3.2** are the files each module's code left, read from the module
   READMEs and the commits that created them; two modules share one.
3. **What delivery is** (section 3.6): `src/components`, `app-router.tsx` and `view/`. `app.tsx` is the
   signed-in region's composition root — it builds the session owner and hands it the credential.
4. **Twenty-one routes recorded, not removed**, each with an owner, rather than a check held back until
   the catalog facade exists.
5. **Task 12 stays unticked** over the six unsealed modules' graph checks: "each module has … its
   graph check" cannot honestly be read as met by the runtime that installs them.
6. **The legacy pin's digest is prescribed** (section 7.8), observed identical on the authoring and
   the real dispatch base; it moves only if a counted line's text differs, which slices 2 step 5 and
   step 8 handle.

## 14. The brief, point by point

### 14.1 The non-negotiables of the commissioning brief

| Requirement                                                                                                                                                                     | Where this packet meets it                                                                                                          |
| ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------- |
| every new check has a production-path negative rehearsed red with a `Proof:` comment                                                                                            | section 8: thirty-five observations over thirty-three fault patches, each with its comment site                                     |
| checks resolve by symbol identity, never by import-string regex                                                                                                                 | section 3.3; the only path tests are on **declaration files** the checker resolved to, never on specifier text                      |
| the wiki registration follows the backend pilot: a block naming every non-README file, rows and boundaries, `check-indexes committed` clean, pins re-pinned after observed reds | section 3.2; slice 2's reds (`pins …`, legacy); `check-indexes committed` is the planner's (9.4)                                    |
| if the frontend cannot be registered without a structural change, say what blocks it                                                                                            | nothing blocks it: each module has a frozen-revision predecessor (section 3.2)                                                      |
| the isolated type check is a per-module tsconfig and a `typecheck:module` target with its own failing proof, mirroring `6316cf1a`                                               | section 3.1; `t1`–`t6`                                                                                                              |
| no `any`, unchecked cast or `!` outside tests; module-identifier grammar `module.frontend.<name>`; no product names; Twilight Burokrat spelling                                 | no production code; `module.frontend.<name>` and `boundary.frontend.<name>`; no product name                                        |
| tick 12 and 13 only if every sentence is met; tick 3 only if the preferences index was its only open sentence                                                                   | 3 ticked; 12 and 13 moved, each open sentence and owner named (section 3.5)                                                         |
| label agreement `021844c4`: land it or leave it, and say so                                                                                                                     | left, with the reason (section 1) and the hand-over (section 12)                                                                    |
| task 11 not ours; name what is left to it                                                                                                                                       | section 12                                                                                                                          |
| rehearsal on `rehearse/050-7-l`, one commit per slice, hooks on; reds observed; faults run, restored, `cmp`                                                                     | section 9.3                                                                                                                         |
| exact planner commit subjects and `owned.txt` per slice; relative counts; planner-only list                                                                                     | section 6; sections 4.2, 9.3, 9.4                                                                                                   |
| three-mode section 9.1 (`fill=0`, `fill=1` over packets i's and k's sites, `real` driven by `REAL_BASE`)                                                                        | section 9.1                                                                                                                         |
| no `/home` or `/tmp` path outside the Dispatch block; `--driver claude` and `--require-ancestor <K2>` on every dispatch line                                                    | section 6, Dispatch                                                                                                                 |
| a `legacy-root` exemption only if the packet cites a pre-namespacing path                                                                                                       | it does (section 3.2's predecessors, section 7.6's boundaries): one entry in `docs/findings/current-document-check-exemptions.json` |

### 14.2 The batch-6 addendum's twenty points

| Point                       | Assessment                                                                                                                                                                                                                                                                                                                                                                    |
| --------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 1. Reproduced red           | Met for all three slices, each rebuilt from the previous slice plus its test side, diagnostics pasted (section 6).                                                                                                                                                                                                                                                            |
| 2. Typecheck and lint       | Met: native per slice, exit 0 on each rehearsed commit, every slice committed with lefthook on.                                                                                                                                                                                                                                                                               |
| 3. Path counts              | Met: each hand-over lists its exact paths (13, 16, 5); the planner's own commit adds this document and one exemption entry.                                                                                                                                                                                                                                                   |
| 4. Failure-visible commands | Met: every check records its own status; the fault harness judges status and text after restoring.                                                                                                                                                                                                                                                                            |
| 5. HEAD-reading tests       | Met: the pilot suite clones `HEAD` and overlays `pilotPaths`, which is why the READMEs join it before they are committed; the whole suite and `check-indexes committed` run after the planner's commit.                                                                                                                                                                       |
| 6. Sandbox constraints      | Met: whole targets, build, devsync, the whole pilot suite, `check-indexes` and Chromium are the planner's (section 9.4).                                                                                                                                                                                                                                                      |
| 7. Known race               | Met: the host-load timeouts named, one rerun, no repair authority (section 10.11).                                                                                                                                                                                                                                                                                            |
| 8. Names                    | Met: `module.frontend.<name>`, `boundary.frontend.<name>`, `check.fe-01.typecheck-module`; no product name.                                                                                                                                                                                                                                                                   |
| 9. Packet form and evidence | Met: three slices, each ending in a planner commit with its exact subject; relative baselines; production-path negatives with observed lines; the unprovable named.                                                                                                                                                                                                           |
| 10. Pins                    | Met: no dependency pin touched; the two test pins moved only after their observed reds.                                                                                                                                                                                                                                                                                       |
| 11. Pipeline exit handling  | Met: every `\|\| test $? -eq 1` follows one command.                                                                                                                                                                                                                                                                                                                          |
| 12. Planner chaining        | Met: section 9.1 stops at the first failed check.                                                                                                                                                                                                                                                                                                                             |
| 13. Module index            | Met: every file of every module directory is in its index, `tsconfig.json` included; `w1` proves a missing one is refused.                                                                                                                                                                                                                                                    |
| 14. Bun directory filters   | Met: `bun test ./tools/…` with `./`; the pilot runs from `apps/wiki/cli` on a named file.                                                                                                                                                                                                                                                                                     |
| 15. Interleaving property   | N/A: no concurrent or lifecycle code changes.                                                                                                                                                                                                                                                                                                                                 |
| 16. Model-based remedy      | N/A: likewise.                                                                                                                                                                                                                                                                                                                                                                |
| 17. Seeded evidence         | N/A: no slice reads an earlier attempt's evidence.                                                                                                                                                                                                                                                                                                                            |
| 18. Symbol-based checks     | Met: `TypeChecker` identity (`getSymbolAtLocation`, `getAliasedSymbol`, `getExportsOfModule`) to the declaring symbol or file; one watched negative per clause and bypass class (`d1`–`d21`, `c1`, `o1`), `export * as ns`, `import()` and `typeof ns` among them; keys read by their literal type or constraint, call results by their type; each clause shown load-bearing. |
| 19. Missing-file grep       | Met: every grep over a file follows a `test -f`, reads a log the same block wrote, or is inside the harness after a status check.                                                                                                                                                                                                                                             |
| 20. Honest limits           | Met: sections 3.5 and 9.5 — the credential, `src/lib` and its wrappers, one-member context types, anything typed `any` (`Object.entries(window)`, `getOwnPropertyDescriptor(…).value`), `require`, per-list isolation, the unrequired registration; the spec names only the spellings the check keeps, and the spelling chase ends here by planner decision.                  |

## 15. Ready to commit

| Slice | Paths                                                                                                                                                                                                                                                                    | Subject                                                                                                |
| ----- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------ |
| 1     | `spec.md`, `verify.md`, `apps/wbs/fe-01/project.json`, `tools/tool-devsync/workspace-inventory.mjs` — **4 modified**; `apps/wbs/fe-01/src/modules/tsconfig.module.json` and eight `apps/wbs/fe-01/src/modules/*/tsconfig.json` — **9 new**                               | `feat(frontend): give every frontend module a type check of its own`                                   |
| 2     | `spec.md`, `verify.md`, `tasks.md`, eight `apps/wbs/fe-01/src/modules/*/README.md`, `apps/wiki/cli/src/policy/pilot-policy.test.ts`, `docs/wiki-policy/{modules,policy,relationships}.json`, `tools/tool-devsync/src/repo-namespacing-handoff.test.ts` — **16 modified** | `feat(frontend): index and register every frontend module in the wiki pilot, and close task 3`         |
| 3     | `spec.md`, `verify.md`, `tasks.md`, `docs/superpowers/plans/2026-09-21-batch-4/050-7-frontend-lifetime-map.md` — **4 modified**; `apps/wbs/fe-01/src/delivery-boundaries.test.ts` — **1 new**                                                                            | `test(frontend): refuse infrastructure in delivery by symbol identity, the routes still owed recorded` |

(`spec.md`, `verify.md` and `tasks.md` are under `openspec/changes/adopt-frontend-lifetimes/`.) After
the last commit the host gate runs on the shared build host with the committed hash, and its printed
running-hash line and exit status are recorded. Anywhere else it is reported as not run, with the
reason — never as passed.
