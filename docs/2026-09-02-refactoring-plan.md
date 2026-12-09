# Refactoring plan — 2026-09-02

File-by-file review of `main` @ `3346bb15` for three kinds of refactoring — code reuse,
performance, and readability with DDD — ordered so that every step makes the repo cheaper
for an LLM agent to edit safely. Six read-only sweeps, one per area, each opening every
non-test file in scope; the sweeps' full ledgers are in
[`2026-09-02-refactoring-review/`](2026-09-02-refactoring-review/README.md). Nothing was
changed by the review.

This extends [`2026-08-30-sustainability-audit.md`](2026-08-30-sustainability-audit.md),
which is three days and 155 commits old. Where the audit's project-level findings still
hold they are cited by their audit id (R1–R6, D1–D7, C1–C7, L1–L8) rather than restated.
What is new here: the per-file ledgers, a performance axis the audit did not have, a
re-measurement of every number the audit gave, and an ordering built around three
agentic-workflow costs rather than around LOC.

Vocabulary: **module / interface / seam / adapter / depth / leverage / locality** as defined
in [the architecture glossary](../.agents/skills/improve-codebase-architecture/LANGUAGE.md#terms); domain nouns from
`CONTEXT.md`.

**Current follow-up, 2026-09-06:** [§67](#67--review-follow-up--2026-09-06) adds eleven
implementation findings as ten ordered slices, including two defects in W2-1's completed
optimizations. The five design findings are incorporated in the
[ports-and-adapters plan D24–D28](2026-09-05-ports-and-adapters-plan.md#1--decisions); the
review's disposition is in that plan's history file, §11.
Earlier measurements and completion entries below remain historical evidence, not proof
that these newly tested windows are covered. **Status 2026-09-07:** W4-4 and R1–R9 are on `main`
(squash `cbad68af`, PR #287); R10 is 2 of 17 tasks in; per-slice counts, the merged-state
evidence and the remaining queue are in [`refactoring/tasks.md`](refactoring/tasks.md), which
supersedes the 2026-09-02 handoff's queue section.

**Execution preparation, 2026-09-08:** R10 has since completed in PR #353 (`f66f73e8`);
the earlier 2/17 count above is historical.
[`refactoring/execution-readiness.md`](refactoring/execution-readiness.md) and the owning
OpenSpec packets linked from [`refactoring/tasks.md`](refactoring/tasks.md) supersede the
remaining implementation handoffs, file maps and dependency questions below. Historical
measurements, refusals and completed-work evidence remain history, not current gate output.
In particular, W4-3/§58's Elysia-export prerequisite is superseded by the existing shared
`SchemaShape` and the `plan-command-registry` packet; it is not a new probe for the implementer.
The separately linked Radical Modularity plan is additive scope, not permission to revive
rejected optimizations or simplify the accepted endpoint architecture.

## 0 · What the review is optimising for

Three costs decide whether an agent can change this repo without breaking it. Every item
below is placed by which of the three it lowers.

1. **The read set.** How many lines must be loaded to change one concept. Today: one column
   in the plan table is ~165k tokens (`wbs-table.tsx`, 12,183 lines) plus ~230k for its test
   (`wbs-table.test.tsx`, 16,855 lines); one store in be-01 is ≥3,773 lines of barrel before
   the file itself; one command kind is seven files that do not link to each other.
2. **The honest check.** Whether the command an agent runs after an edit can fail. Today
   **18 of 23 `typecheck` targets compile nothing** (solution-style tsconfig, the fault
   CLAUDE.md records as R5 #16/#17, still live for every lib and every tool); the canonical
   gate runs `--skip-nx-cache` so cache-input mistakes are masked; there is no sub-minute
   test tier for be-01 or fe-01; Playwright runs 229 cases on one worker.
3. **One place per rule.** Whether a rule is stated once and enforced, or restated in prose
   at N sites. Today the write vocabulary is written in seven places, the "columns may depend
   on three values" rule ten times, the 401 guard 23 times, the localStorage trio eleven
   times, `stampFor` seven times, and three comments in be-01 assert things the code no
   longer does.

Performance is a fourth axis with its own section, because the review found real
algorithmic and I/O costs the audit did not look for — but it ranks after the three above
where they compete, because a performance fix made against a gate that cannot fail is the
repo's own recorded failure mode.

## 1 · Numbers, re-measured

| Measure                                    | Audit (08-30)               | Now (09-02)                                        | Source                            |
| ------------------------------------------ | --------------------------- | -------------------------------------------------- | --------------------------------- |
| `wbs-table.tsx` file / `WbsTable` fn       | 11,265 / 8,820              | **12,183 / 9,418**                                 | sweep C §0, with the commit table |
| `wbs-table.test.tsx`                       | 15,570 LOC, 552 cases, 182s | **16,855 LOC, 585 cases**                          | sweep C                           |
| `repository/index.ts` / `schema.ts`        | 1,903 / 1,429               | **2,017 / 1,756**                                  | sweep A                           |
| `libs/domain` tests                        | 128 in 0.2s                 | 145 in **0.29s**                                   | sweep F, measured                 |
| `apps/be-01` tests                         | 1,203 in 26.6s              | 1,261 in **55.8s**                                 | sweep F, measured                 |
| eslint be-01 cold / `--cache` warm         | 41s / 2.5s                  | **14.7s / 2.4s**                                   | sweep F, measured                 |
| eslint libs/domain cold / warm             | 12s / —                     | **5.3s / 1.3s**                                    | sweep F, measured                 |
| `nx format:check --all` vs prettier direct | 44s vs 14s                  | **18.9s vs 17.7s** — the audit's win is withdrawn  | sweep F, measured                 |
| `typecheck` targets compiling nothing      | (be/gw fixed)               | **18 of 23**                                       | verified by hand, §3 W0-1         |
| Write-vocabulary copies                    | 5                           | **7** (`DIRECTORY_KINDS`, `compensating.COMMANDS`) | sweep B                           |
| localStorage trio copies                   | 9                           | **11**                                             | sweep D                           |
| `live.current` keys / read sites           | —                           | 82 / 159                                           | sweep C                           |
| `listByProject` call sites in one service  | —                           | 44                                                 | sweep B                           |
| Per-command queries in a 200-write batch   | —                           | ~1,200, ~400 full-project scans, inside the lock   | sweep B, traced                   |
| Requests per write or peer frame, fe-01    | —                           | **8** (tree + steps + 5 directory lists + people)  | verified by hand                  |
| Playwright                                 | —                           | 229 cases, `workers: 1`, ~15 min of a 25 min cap   | verified by hand                  |

Audit findings whose status changed: **D3 is closed** (`tags-accumulate` merged; ADR 0008
exists on `main`). **D6 mutated** — the two controllers are no longer registered, but the
files keep `.controller.ts` names, register no route, and three comments still describe
registering them. **C1, C2, C3, D7, R5 hold** unchanged (`openspec/specs` absent;
`config.yaml:31` still says "There is no CI"; `AGENTS.md` is 475 lines; `BatchResult` /
`ItemState` / `result` in nine outcome types; 23 `userFromHeaders` sites).

## 2 · Findings the audit did not have

Defects and dead paths found by reading every file. These are not refactorings; they are
the reason Wave 0 exists, and most are under an hour each.

| #   | Finding                                                                                                                                                                                                                                                                                                                                                                                                             | Where                                                                                   | Verified      |
| --- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------- | ------------- |
| N1  | A `.derive()` computes `requestIdentity` — a JWT verify plus a `users.findById` — on **every** request including `/health`, and nothing reads it. Writes pay authentication three times.                                                                                                                                                                                                                            | `apps/be-01/src/app.ts:171–173`                                                         | ✔ grep        |
| N2  | Three indexes exist in the database and not in `schema.ts` (`actual_by_step`, `step_measure_by_step`, `step_progress_by_step`); `step.ts` comments claim to read through them; the next `drizzle-kit generate` drops them. Four indexes the `WHERE` clauses want are absent everywhere.                                                                                                                             | `drizzle/20260831120000_rename_role_to_step/migration.sql:74–78`, `schema.ts`           | ✔ diff        |
| N3  | `toProject` spreads `...rest`, so `updated_at` and `created_by` (a user id) reach `GET`/`PATCH /api/projects/:id`; its JSDoc claims the opposite. Two more bare reads break the folder's own column-list convention.                                                                                                                                                                                                | `repository/project.ts:74–146, :373`; `work-item.ts:547`; `directory.ts:127`            | sweep A       |
| N4  | Three services publish a broadcast **inside** the write lock and the outer transaction, against the runner's own watched invariant; a directory rename touching K projects does K sequential gw-01 pushes with up to ~63s of retry each, lock held.                                                                                                                                                                 | `capacity.service.ts:96`, `priority-band.service.ts:84`, `directory.service.ts:662–666` | sweep B       |
| N5  | `announceWorkItem`, `withAncestors` and the `work_items_changed` event are unreachable in production (every mutator runs inside `collect()`); the one-item path computes a full schedule and discards it.                                                                                                                                                                                                           | `work-item.service.ts:3945–3956`, `broadcast.ts:7–13, :108–125`                         | sweep B       |
| N6  | `libs/realtime` has **zero importers** (one path string in devsync); the live client is `fe-01/src/lib/project-stream.ts`. `contracts/ws.ts` types `resume_denied.reason` as `'out_of_range'` while gw-01 sends `'unavailable'`. Four `WsFrame` declarations.                                                                                                                                                       | `libs/realtime/**`, `libs/contracts/src/ws.ts:23`, `gw-01/ws.controller.ts:103`         | ✔ grep        |
| N7  | `parseOrThrow` puts `JSON.stringify(input)` in its thrown message, so be-01/gw-01 boot failures print `JWT_SIGNING_KEY_CURRENT`; mcp-01 refuses `defineConfig` for exactly this and says so.                                                                                                                                                                                                                        | `libs/validation/src/core.ts:15`, `apps/mcp-01/src/config.ts:44–48`                     | sweep E       |
| N8  | mcp-01's OAuth transaction store re-implements `libs/auth`'s less safely: verbatim binding key vs a sha256 digest, `!==` vs `timingSafeEqual`. Its caller passes verified claims the callee's signature does not accept, so every request verifies twice.                                                                                                                                                           | `apps/mcp-01/src/oauth.ts:316, :345, :170`, `caller-auth.ts:32`                         | sweep E       |
| N9  | `step.service.ts`'s fast-path predicate has drifted from the authoritative one in the store (omits actuals, progress, measures); no test compares them.                                                                                                                                                                                                                                                             | `step.service.ts:212` vs `repository/step.ts:373–380`                                   | sweep B       |
| N10 | Seven Nx targets read `bin/*.sh` and `deploy/compose/*` and declare none as inputs; editing `bin/dev-deploy.sh` invalidates nothing. Masked, not fixed, by `--skip-nx-cache` in the gate.                                                                                                                                                                                                                           | `bin/h2puni-gate.sh:9`, seven `project.json`                                            | ✔ grep        |
| N11 | The presence panel opens a **second** WebSocket by hand with no reconnect; one drop and the roster reads `(closed)`.                                                                                                                                                                                                                                                                                                | `components/presence/presence-panel.tsx:14–47`                                          | sweep D       |
| N12 | Every `ws.send` in gw-01 discards Bun's return value — no backpressure signal at all, including on the fan-out the metrics claim to count. gw-01's OTel `/metrics` is always empty; it serves a second hand-rolled snapshot instead.                                                                                                                                                                                | `apps/gw-01/src/app.ts`, `presence.ts:121`, `gateway-metrics.ts:46`                     | sweep E       |
| N13 | Stale text an agent will trust: `hand-parsed-body.ts:13` names eight routes none of which exist; `app.ts:181–192` and `history.controller.ts:49` register controllers that are gone; `plan-command-schema.ts:19` ships "The step (step)" to MCP clients; `openapi-tools.ts:199` says 40 of 51 operations (30, 27 without prose); mcp-01 README says 20 tools, its test asserts 22; `LLM_README` lists table `role`. | as named                                                                                | sweep B/E     |
| N14 | Dead code that reads as live: `repository/example.ts`, `fe-01/src/db/config.ts`, `components/smoke/**` (the only `d3` importers), `libs/scripts` (0 consumers), `tool-dagger/src/{be-01,gw-01,fe-01}.ts` (~220 LOC describing a retired tarball format), two SSH builders, `observability/metrics.ts`, `contracts/errors.ts`, `validation/branded.ts`.                                                              | as named                                                                                | sweep A/D/E/F |

## 3 · The plan

Five waves. Each wave is safe to start when the one above it has landed; items inside a wave
are independent unless a **needs** column says otherwise. Effort is one agent's, verified
per the R5 rule (negative watched failing, `Proof:` written from the output). Every item
that changes observable behaviour is an OpenSpec change; most Wave 0 items are fixes that
restore an already-precise spec and need none.

### Wave 0 — make the gate honest, remove the defects (≈ 3 days)

The cheapest wave and the one every later wave depends on: nothing below can be verified
until the type checks compile files and the cache reads the right inputs.

| Id    | Change                                                                                                                                                                                                                                                                                   | Files                                                                | Effort | R5 negative                                                                                                          |
| ----- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------- | ------ | -------------------------------------------------------------------------------------------------------------------- |
| W0-1  | **Done, 2026-09-02** — see §6. `tsc --noEmit -p <solution>` → `tsc --build --force` in the 18 vacuous `typecheck` targets, and `libs/auth` unified onto the same form so all 23 read one way. 12 latent type errors fixed, `@types/node` bumped 18.16.9 → 22.18.0, one guard test added. | 19 `project.json`; 7 source files; `package.json`                    | 1h + ? | `const x: number = 'no'` in `tools/tool-remote-scripts/src/swap.ts`, watched red                                     |
| W0-2  | **Done, 2026-09-02** — see §7. Nine targets across six projects read files outside their own project and declared none. Declared precisely, per target. `--skip-nx-cache` **kept** in the release gate, deliberately; see §7.                                                            | `nx.json` or 7 `project.json`; `bin/h2puni-gate.sh`                  | 2h     | edit `bin/dev-deploy.sh`, assert the shellcheck target re-runs                                                       |
| W0-3  | **Done, 2026-09-02** — see §8. Deleted. The waste was larger than N1 said: a read route resolved the caller twice, not once.                                                                                                                                                             | `app.ts:171–173`                                                     | 15m    | a counter on `AuthService.authenticate` per `/health`: 1 → 0                                                         |
| W0-4  | **Done, 2026-09-02** — see §16. Seven indexes declared, four created by an additive migration, and a diff test that would have caught the drift.                                                                                                                                         | `schema.ts`, `drizzle/`, new `schema-indexes.test.ts`                | 4h     | remove one declared index, watch the diff test name it                                                               |
| W0-5  | **Done, 2026-09-02** — see §15. All three closed; the leak was measured on the wire first, and one column list now serves two readers.                                                                                                                                                   | `repository/project.ts`, `work-item.ts`, `directory.ts`, `schema.ts` | 6h     | `created_by` asserted absent from `GET /api/projects/:id` body                                                       |
| W0-6  | **Done, 2026-09-02** — see §17. One `DeferringBroadcaster` the runner holds; the negative it needed did not exist and now does.                                                                                                                                                          | `plan-commands.ts`, the three services                               | 1.5d   | extend "lets go of the write lock before the broadcast leaves" to a directory command; today it proves nothing there |
| W0-7  | **Done, 2026-09-02** — see §10. Ten call sites moved to the surviving shape; `announceWorkItem`, `withAncestors` and `work_items_changed` deleted.                                                                                                                                       | `work-item.service.ts`, `broadcast.ts`                               | 4h     | deletion test — grep confirms one non-test reference each                                                            |
| W0-8  | **Done, 2026-09-02** — see §12. `parseOrThrow` stops echoing the input; a new `parseSecretsOrThrow` names paths only and `defineConfig` uses it.                                                                                                                                         | `libs/validation/src/core.ts`                                        | 2h     | watched failing against today's `core.ts:15`                                                                         |
| W0-9  | **Done, 2026-09-02** — see §11. One exported `stepIsInUse`, both callers route through it, two negatives watched.                                                                                                                                                                        | `step.service.ts`, `repository/step.ts`                              | 2h     | a step holding only actuals refused by the fast path                                                                 |
| W0-10 | **Done, 2026-09-02** — see §14. Five sentences corrected from the code; the README's tool count is now a test, watched failing two ways.                                                                                                                                                 | as named in N13                                                      | 2h     | the README test fails when a tool is added                                                                           |
| W0-11 | **Mostly done, 2026-09-02** — see §13. Nine modules and one whole library deleted. Two of N14's entries are **not** dead and were kept, with reasons.                                                                                                                                    | as named in N14                                                      | 3h     | deletion tests pass by construction; `tsc --build` (post W0-1) names any survivor                                    |
| W0-12 | **Done, 2026-09-02** — see §9. Both renamed with their tests, every reference rewritten, the orphan comments deleted, and `middleware/validate.ts` inlined into its one caller.                                                                                                          | `apps/be-01/src/controller/`, `middleware/`                          | 1h     | `openapi-document.test.ts` already guards the route table                                                            |

### Wave 1 — the test infrastructure that makes every later wave verifiable in seconds (≈ 6 days)

The audit's L2/L3 with what the sweeps added. Zero production change in this wave.

| Id   | Change                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                | Files                                                    | Effort | Needs |
| ---- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------- | ------ | ----- |
| W1-1 | **Recorders done, the six fakes refused, 2026-09-02** — see §18 and §62. The rich fake is in `src/testing/` and typechecks, which found 11 divergences from `ProjectApi`. The record-and-delegate monkey patch — **45 copies across nine test files**, not the eight `watchX` the row counted — is one typed `recordCalls(api, method, of?)`, with the delegation's own negative. Folding the six other fakes into it is **refused with the files' own words**: each is that file's spec and says so. | new; 7 test files                                        | 1.5d   | —     |
| W1-2 | **Done, 2026-09-02** — see §22. Eleven files, all 585 cases; the fe-01 suite goes 180s → **69s**.                                                                                                                                                                                                                                                                                                                                                                                                     | `apps/fe-01/src/components/wbs/*.test.tsx`               | 0.5d   | W1-1  |
| W1-3 | **Done, 2026-09-02** — see §20 and §21. `inMemoryServices()` exists and **every in-memory suite** uses it, ~500 lines lighter. The audit's "24 files" was mostly T1 suites this harness cannot serve.                                                                                                                                                                                                                                                                                                 | new; 24 test files                                       | 2d     | —     |
| W1-4 | **Done, 2026-09-02** — see §23, §23.1 and §64. be-01 has guarded T0/T1 tiers and there is a root `test:unit` at 17s. fe-01's half is done **without the 55-file rename the row asked for**: `fe-01:test:unit` runs the DOM-free suites under `node` in **1.9s for 344 tests**, selected by a list that `src/test-tiers.test.ts` refuses to let drift. lefthook is still left alone, measured.                                                                                                         | every `project.json`, `vitest.config.ts`, `lefthook.yml` | 1d     | W1-2  |
| W1-5 | **Done, 2026-09-02** — see §19. A cached `lint:fast` on all 22 projects: 15.1s → 4.1s. The plan's lefthook half is **withdrawn**, measured worthless.                                                                                                                                                                                                                                                                                                                                                 | `project.json` ×N, `.gitignore`                          | 1h     | —     |
| W1-6 | **Investigated, not done, 2026-09-02** — see §24. The duplication is smaller than reported and the API-seeding idea conflicts with one spec's stated intent.                                                                                                                                                                                                                                                                                                                                          | `apps/fe-01/e2e/*`, `playwright.config.ts:165`           | 1.5d   | —     |

### Wave 2 — performance (≈ 10 days)

Ranked by cost removed per hour. Every item has a probe that can fail: a statement counter
through `db.ts`'s `logger` hook, a render-count spy in the shape `pointed-row-render-cost`
shipped, or a request counter on the fake API. **Inject the fault the check is about.**

| Id    | Change                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                             | Files                                                                                                  | Effort | Probe                                                                              |
| ----- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------ | ------ | ---------------------------------------------------------------------------------- |
| W2-1  | **Reopened, 2026-09-06 — §67 R1.** The deduplication (§25) and scope narrowing (§60) both shipped, but their overlap windows lose refreshes: a pre-edit GET is reused after a newer event, and a tree-only generation drops pending steps/directory. One invalidation coordinator fixes both before the generated client replaces this code.                                                                                                                                                                                                                                                                                                                                       | `lib/wbs-api.ts`, `lib/project-stream.ts:113`, `wbs-table.tsx:3671–3775`, `directory-page.tsx:256,342` | 1d     | "a peer edit costs 2 requests, not 8" — fails today                                |
| W2-2  | **Done, 2026-09-02** — see §28. All three memoised, with the label closures stabilised first, and a layout-count probe that took three attempts to stop being vacuous.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                             | `wbs-table.tsx:10233, :10519, :10617`                                                                  | 0.5d   | `layOutGantt` call count across a keystroke: unchanged                             |
| W2-3  | **Two thirds measured and refused, 2026-09-02 — see §35.** `Promise.all` over the nine `tree()` reads buys **nothing** (`bun:sqlite` is synchronous: 14.40 ms either way), and the duplicate `deriveNumbers` is ~5% for a widened interface. The snapshot is the real item and is **architecture**, so it needs an OpenSpec change. Original: `PlanCommandRunner.execute` opens a plan snapshot before the loop; `contextFor`, `holdsStep`, the four `storedX` read it; mutators update it in place; the forward guards become pure functions of the snapshot. Also `tree()`'s 13 sequential awaits → `Promise.all`, and `schedule()` stops calling `deriveNumbers` a second time. | `work-item.service.ts` (44 `listByProject` sites), `plan-commands.ts:118–166`, `schedule.ts:1967`      | 4d     | statement count for a 200-command batch: ~1,200 → ~20                              |
| W2-4  | **Done, 2026-09-02** — see §27, §29 and §33. `dependsOn` and `topological` are linear. `eventAt` is **measured and refused**. `projectOntoWorkItems` is two loops instead of fourteen array allocations: ~8% faster, its `RangeError` cliff measured out of reach, and three defaults that read a broken index as a legal plan are now throws with all three faults watched.                                                                                                                                                                                                                                                                                                       | `work-item.service.ts:1531`, `schedule.ts:377–409, :729–735, :2130–2212`                               | 1.5d   | differential unchanged; `eventsVisited` bound now also counts moves                |
| W2-5  | **Done, 2026-09-02** — see §26 and §34. A freeze is one statement instead of one per row; a subtree delete is one `DELETE` rather than one per row, because SQLite checks an immediate foreign key at the end of the **statement**; and `removeAllFor` takes the whole doomed set, which also fixed a bump landing on a row already on its way out. Roughly `3N + 1` statements across `N + 1` transactions became 5.                                                                                                                                                                                                                                                              | `repository/work-item.ts:713–762`, `dependency.ts:90–111`, `work-item.service.ts:2258, :3520`          | 0.5d   | "a freeze costs one statement" via `db.ts`'s logger, as `project.test.ts:259` does |
| W2-6  | **Done, 2026-09-02** — see §53. `open?.sliceId` and `fullScreen` out of the 23-entry list via a mirror ref, behind the D4 probe on the new gesture; one `drawn` index for the four "is this bar drawn?" readers (**3.9×**) and for an arrow's obstacles by row (**3.1×**).                                                                                                                                                                                                                                                                                                                                                                                                         |
| W2-7  | **Half done, 2026-09-02** — see §56. `depHover` and `depFocus` are out of `WbsTable`'s state and in `dep-light-store.ts`: each `<tr>` asks "am I lit", an open card asks which entry is emphasised, and moving one row's light re-renders one row instead of the table (**4 → 1** row-equivalents, watched). The `hoveredCell`/`focusedCell`/`openCard` half is **deferred into W4-4**: its two remaining reads are `<td>` attributes (`aria-describedby`, the popover `zIndex`), so it needs the per-cell shell W4-4's restructure introduces, not a store on its own. `dropHint`/`widthOverrides`/`ganttHeightPx` untouched.                                                     | `wbs-table.tsx:3038–3067, :3248, :3284, :3309, :2845, :2857`, seven writer cells                       | 2d     | `flexibleCellStyle` call count across a hover: 0 delta                             |
| W2-8  | **One done, three refused with measurements, 2026-09-02** — see §54. A chart scroll reads **no** rect (the content width is the observers' job). The other three are already efficient, unsafe to cache, or bounded — each measured rather than assumed.                                                                                                                                                                                                                                                                                                                                                                                                                           |
| W2-9  | **Done, 2026-09-02** — see §47 and §60. `addWorkdays` and `workdaysBetween` are closed form: **16.1× measured** at offset 250, behind a differential against the walk they replaced (3,500 exhaustive pairs plus 1,500 random). And `calendarScale` now remembers each whole workday's calendar offset for the life of one placement: **113 conversions became 12** on a 40-row plan, watched.                                                                                                                                                                                                                                                                                     |
| W2-10 | **Half done, 2026-09-02** — see §55. `/directory` and a vendor chunk are out of the first bundle: 796.82 kB became 511.85 + 269.37 + 15.43, with the `manualChunks` rule asserted both ways. `GanttPanel`/`PlanCards` are **refused** — a `lazy()` boundary there turns 2,063 synchronous assertions into `waitFor`s.                                                                                                                                                                                                                                                                                                                                                              |
| W2-11 | **Done bar a refusal, 2026-09-02** — see §57. The ⋯ menu's open id and the phone toolbar's open state are both out of the render path: opening `Plan actions` cost **5 card renders and now costs 0**, watched. The `PlanCard` shell itself is **refused with measurements**: at rest nothing else re-renders the list — a keystroke, a focus move and a field sheet are 0 renders each — and every prop the call site hands `PlanCards` is a fresh identity per render, so a `memo` shell would be a check that cannot fail until W4-4 stabilises them.                                                                                                                           | `plan-cards.tsx:1988–2557`                                                                             | 1.5d   | `cardTrioOf` spy delta when one menu opens                                         |
| W2-12 | **Original work done, 2026-09-02** — §24, §65, §66. **Follow-up, 2026-09-06: §67 R8.** The replay buffer's expiry fix stands, but its bounded-work claim is withdrawn: every record enumerates all subscription keys.                                                                                                                                                                                                                                                                                                                                                                                                                                                              | as named                                                                                               | 1d     | each a one-line spy or count                                                       |
| W2-13 | **Done, 2026-09-02** — see §48. The roster rides the plan's own stream; the panel opens nothing and is presentational. It also fixes the caveat that panel documented — a dropped connection used to freeze the roster until a reload.                                                                                                                                                                                                                                                                                                                                                                                                                                             |
| W2-14 | **Original work done, 2026-09-02** — §49. **Follow-up, 2026-09-06: §67 R7.** Project rosters are indexed and frame outcomes counted, but every membership change still sends to all connections. Target delivery to affected projects; keep the deploy's `/metrics/snapshot`.                                                                                                                                                                                                                                                                                                                                                                                                      |

### Wave 3 — reuse: one implementation behind N names (≈ 12 days)

Each collapse is a **deletion test that passes**: remove the copies, route the callers, and
nothing else in the repo changes. Where the copy carries a comment saying "line for line" or
"deliberately shaped as a copy of", the comment is the bug report.

| Id    | Change                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                       | Files                                                                                                                          | Effort | LOC out |
| ----- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------ | ------ | ------- |
| W3-1  | **Part done, part refused, 2026-09-02** — see §40. A satellite read is **one** statement (a join through `work_item`, where an id read plus `IN (…)` stood), and `rowsChanged` replaces five copies of `SELECT changes()` — one of which read `?? 0`. The one parameterised store is **refused**: three differences and a cast.                                                                                                                                                                                                                                                                              |
| W3-2  | **Done, 2026-09-02** — see §39. One `lib/remembered.ts` behind eleven copies, with `read`/`readAndDrop` and a **three-state** `Claim` (only one copy had the first, none had the second, and both are load-bearing). `rememberedText` for the one key stored as bare text; `project-page.tsx` deliberately not converted.                                                                                                                                                                                                                                                                                    |
| W3-3  | **Deferred to W4-4, 2026-09-02** — see §46. The four table columns it collapses are 263 of the lines W4-4 splits into `plan-columns/*`, and doing both means touching them twice. The adapter it would generalise (`ReferenceSetAdapter`) already exists and already holds the accumulate-vs-override rule.                                                                                                                                                                                                                                                                                                  |
| W3-4  | **Service half done, 2026-09-02** — see §41. Nine method bodies become one rule over a `NamedVocabulary<T>` descriptor; `directory-usage.ts`'s three lambdas become one. The store half is **refused** (a generic over a drizzle table needs a cast) and `plan-commands.ts`'s five triples wait for W4-3, as the plan itself says.                                                                                                                                                                                                                                                                           |
| W3-5  | **Done, 2026-09-02** — see §38. An Elysia macro `caller` resolving the identity once and handing the handler a non-null `user`; 23 five-line 401 blocks and the two scope checks are gone, the two cookie parsers are one, and `directory.controller.ts` is 69 → 40 lines. The injected fault found five of the six directory reads had **no** 401 negative; one case over all six now, watched.                                                                                                                                                                                                             |
| W3-6  | **Done, 2026-09-02** — see §42. `sentenceForRefusal` behind six fe-01 tables with the strings pinned first; one `FaultBoundary` where the class was written twice; `statusForRefusal(reason, otherwise)` behind be-01's five status tables — whose `unknown_ref` → 400 arm had **no test at all**.                                                                                                                                                                                                                                                                                                           |
| W3-7  | **Done, 2026-09-02** — see §37. One `Clock` with `stampFor`, built once in `services.ts`; the seven `private stampFor`, nine `now?` and six `newId?` are gone, `EventSequencer` is deleted, ADR 0012 gains its consequence line, and `clock.test.ts` guards the shape with both faults watched.                                                                                                                                                                                                                                                                                                              |
| W3-8  | **Done, 2026-09-02** — see §59. `@wbs/deploy-contract` carries `BUNDLE_FILES` and `bundleFilesFor(root)`, and the two copies it replaced disagreed about whether `remote` was absolute: the deploy checked dev's bundle and told the operator to run an installer that writes **prod's**. `install.ts` has `--env` (defaulting to `WBS_ENV`, so nothing that predates it moves), and both stale-bundle messages are built by `installCommandFor(host, layout)`, which names it. Three negatives watched. `sha256File`/`parseSha256sumOutput`/`assertCleanTree` are **left where they are**, with the reason. | `tools/tool-remote-scripts/src/lib/*`, `tools/tool-deploy/src/*`, `tool-dagger/src/lib/publish.ts`, `tool-smoke/src/health.ts` | 1d     | ~200    |
| W3-9  | **Done, 2026-09-02** — see §43. Fifteen hand-written frame literals become `ws-frames.ts`; the vocabulary was **wrong** in two places neither tier could see. The two socket clients no longer contradict each other about advancing the sequence. `tanstack-adapter.ts` deleted.                                                                                                                                                                                                                                                                                                                            |
| W3-10 | **Refused, 2026-09-02** — see §44. Adopting `InMemoryOidcTransactionStore` **changes two security behaviours** (a digested key, a timing-safe state compare), which is a hardening rather than a refactor, on the auth surface, with 24 capacity cases to move. It needs its own change with the negatives written first.                                                                                                                                                                                                                                                                                    |
| W3-11 | **Six done, two refused, 2026-09-02** — see §36. `isUniqueViolation` + `UNIQUE_INDEXES` with a pragma-and-live test the `role` rename would have failed, one `isWithin` where four copies stood, one `cleanName`, `STEP_COLUMNS` (whose "the type checks the list" comment could not fail and is now a test), one app fixture for the OpenAPI pair, one `forgetDraft`, a spread instead of 13 delegations, and `PlanRead` written once. Deleting `stepsOf` and `ProjectApi extends DirectoryApi` are **refused**, with reasons.                                                                              |

### Wave 4 — readability and DDD: knowledge lives with what it describes (≈ 18 days)

The structural moves. Each one turns a read set from "the file" into "the concept".

| Id   | Change                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                              | Files                                                                                                                                                     | Effort | Needs                        |
| ---- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------- | ------ | ---------------------------- |
| W4-1 | **Measured and mostly refused, 2026-09-02** — see §30. The barrel is 70% JSDoc and 68 of its 76 types are store-port vocabulary. Four needless public names removed; the split is not warranted.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                    | `repository/index.ts`, every store                                                                                                                        | 2d     | W0-11                        |
| W4-2 | **Done, 2026-09-02** — see §31, §31.1 and §32. `derive-numbers`, `place-sibling` and the **schedule engine** are in `libs/domain`, with eight of its nine suites. `assumed-assignee.ts` and `roll-up.ts` still take repository types and did not move; `compensating.ts` stays by design.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                           | `apps/be-01/src/service/{schedule,dependency,derive-numbers,place-sibling,assumed-assignee}.ts` → `libs/domain/src/`, `revision.ts`                       | 2d     | W4-1                         |
| W4-3 | **The derivation is done; the registry is refused for this wave, 2026-09-02** — see §58. `PLAN_COMMAND_KINDS` is now `Object.keys` of a record checked `satisfies Record<PlanCommandKind, true>`, so the union and the enumeration cannot drift in either direction, and the commands document is checked **by kind** rather than by count — the count was blind to a kind described twice while another was described never. The descriptor rewrite itself needs an OpenSpec change: it moves the command vocabulary into `libs/contracts`, changes mcp-01's tool surface, and depends on Elysia 1.4's Standard Schema → JSON Schema export being verified first.                                                                                                                                                                                                                                                  | `libs/contracts/`, `plan-command.ts`, `plan-command-schema.ts`, `work-item.controller.ts:564–778`, `plan-commands.ts`, `apps/mcp-01/src/openapi-tools.ts` | 5d     | W3-4                         |
| W4-4 | **`WbsTable` concept split** into the fourteen modules sweep C maps with line ranges (`remembered-layout`, `use-plan-layout`, `use-column-set`, `use-plan-read`, `use-plan-filter`, `plan-toolbar`, `plan-export-actions`, `use-plan-keyboard`, `use-plan-structure`, `use-estimate-drafts`, `use-reference-sets`, `plan-columns/*` one file per column family with `columns` a 40-line registry, `plan-cell-props`, `plan-chart-input`), leaving ~1,000 lines of composition. Three things stay exactly as they are: `live` (the cells' contract), `PlanRow` and the pointed store, and the `columns` dep list — every extracted hook returns values read through `live`, never closed over in a cell. Give `live` an exported type so the "three deps" rule restated ten times becomes one declaration. Also: the 82-key `live` literal written twice (`:7070–7236`) becomes one local — 15 minutes, do it first. | `wbs-table.tsx`, 14 new modules                                                                                                                           | 4d     | W1-2, W2-2, W2-7, W3-2, W3-3 |
| W4-5 | **Done, 2026-09-02** — see §50. `useSettingsSection` is the five things all four panels held, and the two a new panel gets wrong — the withdrawal on unmount, and `busy` counting as unfinished — are the hook's now, both watched.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                 |
| W4-6 | **Done, and the rest refused, 2026-09-02** — see §51. The detail gesture's four pieces were 3,500 lines apart and are one file. The other two gestures the plan names are **already** adjacent (`fullScreen` at `:2350–2453`) or in another file — measured, not assumed.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                           |
| W4-7 | **Done, 2026-09-02** — see §45. Nine outcome unions say `value`; `ItemState` → `WorkItemState`, `AuthResult` → `SignedIn`, and `BatchResult` → `AppliedCommand` because the plan's own suggestion **collides** with the existing `BatchOutcome`. `ProjectApi`'s eight bare verbs got their objects, compiler-driven, with the spec projects' pre-existing error counts as the evidence nothing else moved.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                          |
| W4-8 | **The defects done, the rest left where the plan says, 2026-09-02** — see §52. `Service team`'s `_Avoid_` list forbade a word that is now a table, a route and an entity; eight settled nouns written down. One premise wrong: `Write lock` **does** exist.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                         |
| W4-9 | **Done, 2026-09-02** — see §52. Eight stubs replaced. `libs/domain`'s noun → module map is **asserted** by `readme.test.ts`, both faults watched.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                   |

### Not in this plan, on purpose

- **JSON-RPC envelope, Biome, oxlint, tsgo** — audit §7's verdicts stand; nothing changed.
- **Prettier direct instead of `nx format:check --all`** — withdrawn; re-measured at 17.7s vs
  18.9s on a different file set.
- **Memoising rows or cells while they depend implicitly on `live.current`** — refused by
  `pointed-row-render-cost`; a `memo` becomes silently stale on the first missed key.
  §67 R10 may replace those dependencies explicitly before adding viewport rendering;
  inserting memoization into the present contract remains out.
- **Generalising `effective-tag`'s walk into one a type dimension could reuse** — ADR 0009's
  absence is load-bearing. `effective-tag.ts:215`'s O(depth²) rebuild is a real cost and a
  fix must keep the ADR 0008 order, provenance and per-tag `fromId` shape, and re-watch its
  five `Proof:`s; it is deferred until a plan deep enough to feel it exists.
- **The knowledge pipeline** (audit #1: `openspec/specs`, archive-as-ingest, doc lint, the
  `AGENTS.md` ledger out to a doc) — still right, still compounding rather than per-edit; it is
  its own change and the OpenSpec archive trap (`openspec/specs` absent, MODIFIED deltas
  refused) is the first thing it has to solve.

## 4 · Order and totals

| Wave | Days | What an agent gets when it lands                                                                           |
| ---- | ---- | ---------------------------------------------------------------------------------------------------------- |
| 0    | ~3   | `typecheck` compiles files; the gate reads the right inputs; six defects closed; the dead paths gone       |
| 1    | ~6   | a sub-second T0 in every project; `wbs-table` cases in four workers; a harness per app; e2e in ~5 min      |
| 2    | ~10  | a write is two requests and ~20 statements; a hover renders a card; the chart lays out on plan change only |
| 3    | ~12  | eleven rules stated once; ~3,700 LOC out; one envelope, one identity guard, one clock                      |
| 4    | ~18  | the read set for one concept is one module; the engine is a library; a command is one descriptor           |

Roughly fifty agent-days, in five PR-sized slices per wave. Waves 0 and 1 are the ones
whose absence has cost this repo the most — every entry in CLAUDE.md's ledger since
2026-08-09 was found by a browser, a screenshot, or running everything, because the gate
in front of it could not fail.

## 5 · Rules for agents that fall out of the review

The September 2 review found stale caller comments, unused entry points and UI contracts shared through DOM attributes and CSS variables. Check the actual caller or rendered consumer before relying on those historical descriptions. The per-file observations remain in the [review ledgers](2026-09-02-refactoring-review/README.md).

The temporary typecheck workaround ended with [W0-1](#6--verify--w0-1-2026-09-02). Use the project’s Nx typecheck target. The [workspace check](../tools/tool-devsync/src/workspace-targets.test.ts) exercises the configuration, and [root instructions](../AGENTS.md) describe fault proofs.

## Method

Six `Explore` sweeps on `main` @ `3346bb15`, each opening every non-test file in scope and
writing a per-file ledger (`file | LOC | role | reuse | performance | readability/DDD`)
with `file:line` anchors: A be-01 `repository/`; B be-01 `service/`, `controller/`, roots;
C the `WbsTable` cluster, section by section; D the rest of fe-01; E gw-01, mcp-01, every
lib; F tools, deploy, e2e, and the test infrastructure. Timings in §1 were measured by
sweep F on a Mac with the ESLint cache written to the scratchpad, never the repo. Claims
marked ✔ in §2 were re-checked by hand in the main session (grep or diff, output read);
the `startFloorByRow` render-body call, the eight-request `Promise.all`, the `<td>`
transition and the absence of `lazy()`/`manualChunks` were also confirmed by reading the
lines. Every other claim carries its sweep's `file:line` and was not independently re-read;
treat a ledger row as a lead with an address, not a verdict. Playwright and the fe-01
vitest suite were not run.

The following links open the September verification entries at the revision cited. Each entry records the measurements, decisions and limits observed for that work.

## [6 · Verify — W0-1, 2026-09-02](https://github.com/Prosperous-Unification/puni-00/blob/153c830a6ed13794836404f2a3eda914a2ec796a/docs/2026-09-02-refactoring-plan.md?plain=1#L286-L375)

## [7 · Verify — W0-2, 2026-09-02](https://github.com/Prosperous-Unification/puni-00/blob/153c830a6ed13794836404f2a3eda914a2ec796a/docs/2026-09-02-refactoring-plan.md?plain=1#L376-L438)

## [8 · Verify — W0-3, 2026-09-02](https://github.com/Prosperous-Unification/puni-00/blob/153c830a6ed13794836404f2a3eda914a2ec796a/docs/2026-09-02-refactoring-plan.md?plain=1#L439-L466)

## [9 · Verify — W0-12, 2026-09-02](https://github.com/Prosperous-Unification/puni-00/blob/153c830a6ed13794836404f2a3eda914a2ec796a/docs/2026-09-02-refactoring-plan.md?plain=1#L467-L500)

## [10 · Verify — W0-7, 2026-09-02](https://github.com/Prosperous-Unification/puni-00/blob/153c830a6ed13794836404f2a3eda914a2ec796a/docs/2026-09-02-refactoring-plan.md?plain=1#L501-L542)

## [11 · Verify — W0-9, 2026-09-02](https://github.com/Prosperous-Unification/puni-00/blob/153c830a6ed13794836404f2a3eda914a2ec796a/docs/2026-09-02-refactoring-plan.md?plain=1#L543-L573)

## [12 · Verify — W0-8, 2026-09-02](https://github.com/Prosperous-Unification/puni-00/blob/153c830a6ed13794836404f2a3eda914a2ec796a/docs/2026-09-02-refactoring-plan.md?plain=1#L574-L618)

## [13 · Verify — W0-11, 2026-09-02](https://github.com/Prosperous-Unification/puni-00/blob/153c830a6ed13794836404f2a3eda914a2ec796a/docs/2026-09-02-refactoring-plan.md?plain=1#L619-L666)

## [14 · Verify — W0-10, 2026-09-02](https://github.com/Prosperous-Unification/puni-00/blob/153c830a6ed13794836404f2a3eda914a2ec796a/docs/2026-09-02-refactoring-plan.md?plain=1#L667-L705)

## [15 · Verify — W0-5, 2026-09-02](https://github.com/Prosperous-Unification/puni-00/blob/153c830a6ed13794836404f2a3eda914a2ec796a/docs/2026-09-02-refactoring-plan.md?plain=1#L706-L756)

## [16 · Verify — W0-4, 2026-09-02](https://github.com/Prosperous-Unification/puni-00/blob/153c830a6ed13794836404f2a3eda914a2ec796a/docs/2026-09-02-refactoring-plan.md?plain=1#L757-L809)

## [17 · Verify — W0-6, 2026-09-02](https://github.com/Prosperous-Unification/puni-00/blob/153c830a6ed13794836404f2a3eda914a2ec796a/docs/2026-09-02-refactoring-plan.md?plain=1#L810-L857)

## [18 · Verify — W1-1 (first half), 2026-09-02](https://github.com/Prosperous-Unification/puni-00/blob/153c830a6ed13794836404f2a3eda914a2ec796a/docs/2026-09-02-refactoring-plan.md?plain=1#L858-L897)

## [19 · Verify — W1-5, 2026-09-02](https://github.com/Prosperous-Unification/puni-00/blob/153c830a6ed13794836404f2a3eda914a2ec796a/docs/2026-09-02-refactoring-plan.md?plain=1#L898-L936)

## [20 · Verify — W1-3 (started), 2026-09-02](https://github.com/Prosperous-Unification/puni-00/blob/153c830a6ed13794836404f2a3eda914a2ec796a/docs/2026-09-02-refactoring-plan.md?plain=1#L937-L976)

## [21 · Verify — W1-3 finished, and two corrections, 2026-09-02](https://github.com/Prosperous-Unification/puni-00/blob/153c830a6ed13794836404f2a3eda914a2ec796a/docs/2026-09-02-refactoring-plan.md?plain=1#L977-L1006)

## [22 · Verify — W1-2, 2026-09-02](https://github.com/Prosperous-Unification/puni-00/blob/153c830a6ed13794836404f2a3eda914a2ec796a/docs/2026-09-02-refactoring-plan.md?plain=1#L1007-L1046)

## [23 · Verify — W1-4 (be-01's half), 2026-09-02](https://github.com/Prosperous-Unification/puni-00/blob/153c830a6ed13794836404f2a3eda914a2ec796a/docs/2026-09-02-refactoring-plan.md?plain=1#L1047-L1103)

### [23.1 · The rest of W1-4, and two deviations](https://github.com/Prosperous-Unification/puni-00/blob/153c830a6ed13794836404f2a3eda914a2ec796a/docs/2026-09-02-refactoring-plan.md?plain=1#L1083-L1103)

## [24 · Verify — W1-6 investigated, and the first of W2-12, 2026-09-02](https://github.com/Prosperous-Unification/puni-00/blob/153c830a6ed13794836404f2a3eda914a2ec796a/docs/2026-09-02-refactoring-plan.md?plain=1#L1104-L1142)

## [25 · Verify — W2-1 (the transparent half), 2026-09-02](https://github.com/Prosperous-Unification/puni-00/blob/153c830a6ed13794836404f2a3eda914a2ec796a/docs/2026-09-02-refactoring-plan.md?plain=1#L1143-L1176)

## [26 · Verify — W2-5 (the freeze), 2026-09-02](https://github.com/Prosperous-Unification/puni-00/blob/153c830a6ed13794836404f2a3eda914a2ec796a/docs/2026-09-02-refactoring-plan.md?plain=1#L1177-L1205)

## [27 · Verify — W2-4 (two of four), 2026-09-02](https://github.com/Prosperous-Unification/puni-00/blob/153c830a6ed13794836404f2a3eda914a2ec796a/docs/2026-09-02-refactoring-plan.md?plain=1#L1206-L1235)

## [28 · Verify — W2-2, 2026-09-02](https://github.com/Prosperous-Unification/puni-00/blob/153c830a6ed13794836404f2a3eda914a2ec796a/docs/2026-09-02-refactoring-plan.md?plain=1#L1236-L1269)

## [29 · Measured and refused — `eventAt`, 2026-09-02](https://github.com/Prosperous-Unification/puni-00/blob/153c830a6ed13794836404f2a3eda914a2ec796a/docs/2026-09-02-refactoring-plan.md?plain=1#L1270-L1298)

## [30 · Measured and mostly refused — the repository barrel, 2026-09-02](https://github.com/Prosperous-Unification/puni-00/blob/153c830a6ed13794836404f2a3eda914a2ec796a/docs/2026-09-02-refactoring-plan.md?plain=1#L1299-L1339)

## [31 · Verify — W4-2 (the two that could move today), 2026-09-02](https://github.com/Prosperous-Unification/puni-00/blob/153c830a6ed13794836404f2a3eda914a2ec796a/docs/2026-09-02-refactoring-plan.md?plain=1#L1340-L1395)

### [31.1 · `schedule.ts` no longer imports storage](https://github.com/Prosperous-Unification/puni-00/blob/153c830a6ed13794836404f2a3eda914a2ec796a/docs/2026-09-02-refactoring-plan.md?plain=1#L1373-L1395)

## [32 · W4-2 — the schedule engine moves into `libs/domain`](https://github.com/Prosperous-Unification/puni-00/blob/153c830a6ed13794836404f2a3eda914a2ec796a/docs/2026-09-02-refactoring-plan.md?plain=1#L1396-L1470)

### [What made it a `git mv` rather than a design question](https://github.com/Prosperous-Unification/puni-00/blob/153c830a6ed13794836404f2a3eda914a2ec796a/docs/2026-09-02-refactoring-plan.md?plain=1#L1406-L1411)

### [The engine reads five fields, and the suites were claiming eleven](https://github.com/Prosperous-Unification/puni-00/blob/153c830a6ed13794836404f2a3eda914a2ec796a/docs/2026-09-02-refactoring-plan.md?plain=1#L1412-L1433)

### [What keeps the engine here](https://github.com/Prosperous-Unification/puni-00/blob/153c830a6ed13794836404f2a3eda914a2ec796a/docs/2026-09-02-refactoring-plan.md?plain=1#L1434-L1449)

### [Green](https://github.com/Prosperous-Unification/puni-00/blob/153c830a6ed13794836404f2a3eda914a2ec796a/docs/2026-09-02-refactoring-plan.md?plain=1#L1450-L1470)

## [33 · W2-4 — `projectOntoWorkItems`, and three defaults that hid a broken index](https://github.com/Prosperous-Unification/puni-00/blob/153c830a6ed13794836404f2a3eda914a2ec796a/docs/2026-09-02-refactoring-plan.md?plain=1#L1471-L1533)

### [The `RangeError` is real and out of reach](https://github.com/Prosperous-Unification/puni-00/blob/153c830a6ed13794836404f2a3eda914a2ec796a/docs/2026-09-02-refactoring-plan.md?plain=1#L1477-L1484)

### [The speed-up is about 8%, not a multiple](https://github.com/Prosperous-Unification/puni-00/blob/153c830a6ed13794836404f2a3eda914a2ec796a/docs/2026-09-02-refactoring-plan.md?plain=1#L1485-L1500)

### [What actually justified the change](https://github.com/Prosperous-Unification/puni-00/blob/153c830a6ed13794836404f2a3eda914a2ec796a/docs/2026-09-02-refactoring-plan.md?plain=1#L1501-L1533)

## [34 · W2-5 — the subtree delete, and a bump that landed on a doomed row](https://github.com/Prosperous-Unification/puni-00/blob/153c830a6ed13794836404f2a3eda914a2ec796a/docs/2026-09-02-refactoring-plan.md?plain=1#L1534-L1586)

### [The dependency N+1, and the wrongness inside it](https://github.com/Prosperous-Unification/puni-00/blob/153c830a6ed13794836404f2a3eda914a2ec796a/docs/2026-09-02-refactoring-plan.md?plain=1#L1539-L1565)

### [The per-row DELETE, and the constraint that was not one](https://github.com/Prosperous-Unification/puni-00/blob/153c830a6ed13794836404f2a3eda914a2ec796a/docs/2026-09-02-refactoring-plan.md?plain=1#L1566-L1586)

## [35 · W2-3 — two of its three parts measured and refused, the third needs an OpenSpec change](https://github.com/Prosperous-Unification/puni-00/blob/153c830a6ed13794836404f2a3eda914a2ec796a/docs/2026-09-02-refactoring-plan.md?plain=1#L1587-L1635)

### [`tree()`'s sequential awaits → `Promise.all` buys **nothing**](https://github.com/Prosperous-Unification/puni-00/blob/153c830a6ed13794836404f2a3eda914a2ec796a/docs/2026-09-02-refactoring-plan.md?plain=1#L1592-L1610)

### [The duplicate `deriveNumbers` is ~5%, and removing it costs the interface](https://github.com/Prosperous-Unification/puni-00/blob/153c830a6ed13794836404f2a3eda914a2ec796a/docs/2026-09-02-refactoring-plan.md?plain=1#L1611-L1624)

### [The plan snapshot is the real item, and it is architecture](https://github.com/Prosperous-Unification/puni-00/blob/153c830a6ed13794836404f2a3eda914a2ec796a/docs/2026-09-02-refactoring-plan.md?plain=1#L1625-L1635)

## [36 · W3-11 — the small collapses, and two of its premises refused](https://github.com/Prosperous-Unification/puni-00/blob/153c830a6ed13794836404f2a3eda914a2ec796a/docs/2026-09-02-refactoring-plan.md?plain=1#L1636-L1705)

## [37 · W3-7 — one clock behind seven identical stamps](https://github.com/Prosperous-Unification/puni-00/blob/153c830a6ed13794836404f2a3eda914a2ec796a/docs/2026-09-02-refactoring-plan.md?plain=1#L1706-L1735)

## [38 · W3-5 — one identity guard, and the guard nobody could see break](https://github.com/Prosperous-Unification/puni-00/blob/153c830a6ed13794836404f2a3eda914a2ec796a/docs/2026-09-02-refactoring-plan.md?plain=1#L1736-L1766)

## [39 · W3-2 — one `remembered`, and the two distinctions only one copy made](https://github.com/Prosperous-Unification/puni-00/blob/153c830a6ed13794836404f2a3eda914a2ec796a/docs/2026-09-02-refactoring-plan.md?plain=1#L1767-L1801)

## [40 · W3-1 — a satellite read in one statement, and a default for an unknown](https://github.com/Prosperous-Unification/puni-00/blob/153c830a6ed13794836404f2a3eda914a2ec796a/docs/2026-09-02-refactoring-plan.md?plain=1#L1802-L1827)

## [41 · W3-4 — nine bodies, one rule, and two halves left where they are](https://github.com/Prosperous-Unification/puni-00/blob/153c830a6ed13794836404f2a3eda914a2ec796a/docs/2026-09-02-refactoring-plan.md?plain=1#L1828-L1843)

## [42 · W3-6 — one refusal lookup, one boundary, and an arm with no test](https://github.com/Prosperous-Unification/puni-00/blob/153c830a6ed13794836404f2a3eda914a2ec796a/docs/2026-09-02-refactoring-plan.md?plain=1#L1844-L1871)

## [43 · W3-9 — one realtime envelope, and a vocabulary that was wrong](https://github.com/Prosperous-Unification/puni-00/blob/153c830a6ed13794836404f2a3eda914a2ec796a/docs/2026-09-02-refactoring-plan.md?plain=1#L1872-L1899)

## [44 · W3-10 — refused, because two of its three parts are hardenings](https://github.com/Prosperous-Unification/puni-00/blob/153c830a6ed13794836404f2a3eda914a2ec796a/docs/2026-09-02-refactoring-plan.md?plain=1#L1900-L1911)

## [45 · W4-7 — the nouns, and one the plan got wrong](https://github.com/Prosperous-Unification/puni-00/blob/153c830a6ed13794836404f2a3eda914a2ec796a/docs/2026-09-02-refactoring-plan.md?plain=1#L1912-L1934)

## [46 · W3-3 — deferred into W4-4, on purpose](https://github.com/Prosperous-Unification/puni-00/blob/153c830a6ed13794836404f2a3eda914a2ec796a/docs/2026-09-02-refactoring-plan.md?plain=1#L1935-L1943)

## [47 · W2-9 — `addWorkdays` is arithmetic, 16× measured](https://github.com/Prosperous-Unification/puni-00/blob/153c830a6ed13794836404f2a3eda914a2ec796a/docs/2026-09-02-refactoring-plan.md?plain=1#L1944-L1962)

## [48 · W2-13 — one socket per browser](https://github.com/Prosperous-Unification/puni-00/blob/153c830a6ed13794836404f2a3eda914a2ec796a/docs/2026-09-02-refactoring-plan.md?plain=1#L1963-L1975)

## [49 · W2-14 — the frame nobody checked, and a scan per socket event](https://github.com/Prosperous-Unification/puni-00/blob/153c830a6ed13794836404f2a3eda914a2ec796a/docs/2026-09-02-refactoring-plan.md?plain=1#L1976-L1998)

## [50 · W4-5 — the four panels' template](https://github.com/Prosperous-Unification/puni-00/blob/153c830a6ed13794836404f2a3eda914a2ec796a/docs/2026-09-02-refactoring-plan.md?plain=1#L1999-L2011)

## [51 · W4-6 — the detail switch, and the two gestures that did not need it](https://github.com/Prosperous-Unification/puni-00/blob/153c830a6ed13794836404f2a3eda914a2ec796a/docs/2026-09-02-refactoring-plan.md?plain=1#L2012-L2023)

## [52 · W4-8 and W4-9 — the glossary's defects, and eight READMEs](https://github.com/Prosperous-Unification/puni-00/blob/153c830a6ed13794836404f2a3eda914a2ec796a/docs/2026-09-02-refactoring-plan.md?plain=1#L2024-L2040)

## [53 · W2-6 — the marks stop re-rendering for things they do not draw](https://github.com/Prosperous-Unification/puni-00/blob/153c830a6ed13794836404f2a3eda914a2ec796a/docs/2026-09-02-refactoring-plan.md?plain=1#L2041-L2060)

## [54 · W2-8 — one storm, and three that measurement says are not](https://github.com/Prosperous-Unification/puni-00/blob/153c830a6ed13794836404f2a3eda914a2ec796a/docs/2026-09-02-refactoring-plan.md?plain=1#L2061-L2082)

## [55 · W2-10 — the first bundle, and the split that would cost the suite](https://github.com/Prosperous-Unification/puni-00/blob/153c830a6ed13794836404f2a3eda914a2ec796a/docs/2026-09-02-refactoring-plan.md?plain=1#L2083-L2100)

## [56 · W2-7 — the dependency light leaves React state](https://github.com/Prosperous-Unification/puni-00/blob/153c830a6ed13794836404f2a3eda914a2ec796a/docs/2026-09-02-refactoring-plan.md?plain=1#L2101-L2139)

## [57 · W2-11 — measured first, and most of it was already true](https://github.com/Prosperous-Unification/puni-00/blob/153c830a6ed13794836404f2a3eda914a2ec796a/docs/2026-09-02-refactoring-plan.md?plain=1#L2140-L2176)

## [58 · W4-3 — the two checks under it, and why the registry waits](https://github.com/Prosperous-Unification/puni-00/blob/153c830a6ed13794836404f2a3eda914a2ec796a/docs/2026-09-02-refactoring-plan.md?plain=1#L2177-L2210)

## [59 · W3-8 — the deploy contract, and the message that pointed at prod](https://github.com/Prosperous-Unification/puni-00/blob/153c830a6ed13794836404f2a3eda914a2ec796a/docs/2026-09-02-refactoring-plan.md?plain=1#L2211-L2250)

## [60 · W2-1 — the socket half, and the mapping's safety is be-01's](https://github.com/Prosperous-Unification/puni-00/blob/153c830a6ed13794836404f2a3eda914a2ec796a/docs/2026-09-02-refactoring-plan.md?plain=1#L2251-L2305)

## [61 · W2-9's other half — the calendar is asked once per day, not once per mark](https://github.com/Prosperous-Unification/puni-00/blob/153c830a6ed13794836404f2a3eda914a2ec796a/docs/2026-09-02-refactoring-plan.md?plain=1#L2306-L2333)

## [62 · W1-1's remainder — one recorder, and six fakes that are not copies](https://github.com/Prosperous-Unification/puni-00/blob/153c830a6ed13794836404f2a3eda914a2ec796a/docs/2026-09-02-refactoring-plan.md?plain=1#L2334-L2378)

## [63 · The spec projects are outside the typecheck gate — 218 errors nobody compiles](https://github.com/Prosperous-Unification/puni-00/blob/153c830a6ed13794836404f2a3eda914a2ec796a/docs/2026-09-02-refactoring-plan.md?plain=1#L2379-L2417)

## [64 · W1-4's fe-01 half — a list with a guard, not a rename of 55 files](https://github.com/Prosperous-Unification/puni-00/blob/153c830a6ed13794836404f2a3eda914a2ec796a/docs/2026-09-02-refactoring-plan.md?plain=1#L2418-L2471)

## [65 · W2-12, two more — and one of them was a leak, not a cost](https://github.com/Prosperous-Unification/puni-00/blob/153c830a6ed13794836404f2a3eda914a2ec796a/docs/2026-09-02-refactoring-plan.md?plain=1#L2472-L2505)

## [66 · W2-12's last five, and the two that were not there](https://github.com/Prosperous-Unification/puni-00/blob/153c830a6ed13794836404f2a3eda914a2ec796a/docs/2026-09-02-refactoring-plan.md?plain=1#L2506-L2551)

## 67 · Review follow-up — 2026-09-06

**Intent.** Correct inconsistencies exposed by overlapping requests and multi-team labels,
bound authentication/network work, and make plan reads and realtime delivery scale with the
project being used. Preserve focused edits, typed refusals, undo staleness and independent
saved-plan history. Package extraction does not by itself reduce query, rendering or traffic
costs. This update plans the fixes; it changes no runtime behavior and claims no new gate pass.

Review scope was current code at `main` `2c839252` plus the documentation branch at
`6dec1ec1`. The branch was documentation-only. Review IDs I1–I11 below identify implementation
findings; review D1–D5 identify design findings, distinct from the other plan's decision IDs.
The design findings are owned by that plan's D24–D28 and ADR 0014/0015 (disposition in its
history file, §11); they are not a
second implementation backlog here. Transient probe files are not prerequisites: the fault
arrangements and observed results needed to reproduce them are recorded below.

### Order, scope and proof discipline

1. R1 first, before replacing the frontend client. R2–R5 are independent correctness and
   admission fixes; land R2 before the store move and R3/R5 before the auth endpoint move.
2. R6–R9 remove global work and unbounded waits. Coordinate R6/R8/R9 with the other plan's
   Wave 2 so a seam has one owner. R4/R7 remain gateway-local; they do not add gw-01 to that
   plan's HTTP extraction.
3. R10 starts with a browser baseline and explicit row dependencies, after R1 and the
   relevant W4-4 extraction. Preserve W4-4's existing `live` contract during mechanical moves;
   changing it is R10's own observable architecture slice.
4. Each slice starts with its production-call-path negative, implements the fix, then injects
   the named fault and records the actual failure in its OpenSpec `verify.md` before writing
   `Proof:`. Requests that change behavior/contracts/architecture get their own OpenSpec
   change; only a fix restoring an already-precise spec may use R4's documented exception.
5. Run the touched suites and the workspace gate for each implementation change. Shared
   table/CSS work also runs the whole browser gate on ports verified to belong to this
   checkout. None of the checks below is claimed to have run against an implemented fix.

### Consistency slices — status in `refactoring/tasks.md` (2026-09-07: R1–R9 merged, R10 open)

**R1 · I1 + I2 · One plan-refresh module owns invalidations.** Needs: before
`http-endpoint-port` Wave 1.4; folds into W4-4's `use-plan-read`. Estimated implementation
effort: 1–2 days, including browser regression coverage.

Files: `apps/fe-01/src/lib/{wbs-api,project-stream}.ts`,
`apps/fe-01/src/components/wbs/wbs-table.tsx`, their existing tests; extract the coordinator
beside `project-stream.ts`. The interface accepts an invalidation's resource scope and event
sequence; it owns the running read, pending scope union and installed resource generations.
The table consumes installed snapshots and stale status, not transport-promise ownership.

First hold a tree GET whose response contains sequence A, commit/notify B, then resolve A.
Require a trailing read to install B without a third event. Sharing a URL alone must not
merge invalidations across generations. Next hold `step_renamed`'s steps response, deliver
`tree_replaced`, then resolve the renamed step: it must install even if the tree has a newer
generation. Repeat for directory and initial full-load scopes; superseded/failed reads cannot
clear stale status or advance the stream beyond installed state. Preserve teardown and
cross-project guards. Only then route mutations and socket callbacks through the module and
remove URL-only deduplication/resource cancellation from their old sites.

Negatives: restore path-only sharing of the pre-edit GET; separately restore one generation
that drops the earlier wider scope. Both must fail in their held-response windows. Existing
observations: dedup served `[1, 1]` from one request; the mounted table kept `Dev` after the
peer renamed it. Removing the competing tree event made the latter control pass.

**R2 · I3 · Team removal stamps every affected work item once.** Needs: before store-port
wrapping/moves. Estimated effort: 0.5 day.

Files: `apps/be-01/src/repository/{directory,work-item}.ts`,
`repository/directory.db.test.ts`, and `service/undo.db.test.ts`. Seed a row with two teams
where the removed team is not the legacy `serviceTeamId`; create an undo entry, remove that
team through the production directory path, and require changed revision/audit fields and
the appropriate stale-undo refusal. Derive the affected set from `work_item_team`, bump/stamp
each surviving work item exactly once, and clean the legacy column separately in the same
transaction. Also cover removing the first team and a no-op/not-found removal.

Negative: restore revision filtering by the legacy singleton. Observed current failure:
`['aaa', 'team'] → ['aaa']` while revision stayed `1`; the existing single-team case missed it.

**R3 · I4 · Account-store faults remain server failures.** Needs: before auth's Wave 1 move.
Estimated effort: 0.5 day.

Files: `apps/be-01/src/service/auth.service.ts`,
`controller/{auth.integration,oidc.integration}.test.ts`. Use one valid token, first with a
healthy user store and then with a thrown lookup/identity-resolution fault. Require the
healthy response, modeled invalid-token response for bad credentials, and propagated server
failure for storage faults. Catch only modeled verification/claim failures; account
resolution runs outside that catch in both password-session and OIDC paths.

Negative: put account resolution back inside the broad catch. Observed through `/api/auth/me`:
the same valid token changed from 200 to 401 `invalid_token` when the repository threw.

**R4 · I5 · Validate decoded WebSocket frames at ingress.** Gateway-local, independent of
the HTTP extraction. Estimated effort: 0.5 day.

Files: `apps/gw-01/src/controller/ws.controller.ts`, `apps/gw-01/src/app.ts`, their unit and
integration tests; shared frame declarations in `libs/contracts` where applicable. Define
the ArkType inbound union, including resume-point value types, and validate decoded input
once before record indexing or control dispatch. `null`, numbers, strings, arrays and
malformed controls return `invalid_payload`; valid frames keep their behavior. The real
socket remains usable for a subsequent ping after a refused frame.

Negative: restore the unchecked `JSON.parse` cast. Direct production-handler probes for
`null`, `42` and `"text"` threw `TypeError` and sent no error frame; the real-socket regression
is still to be written, so process termination is not claimed.

### Traffic and query slices — all not started

**R5 · I6 · Reserve login capacity before password verification.** Needs: before auth's
Wave 1 move. Estimated effort: 0.5–1 day.

Files: `apps/be-01/src/controller/auth.controller.ts`,
`service/login-throttle.ts`, their tests and boot configuration if a global limit is added.
Reserve per-account/IP in-flight capacity before the first verification `await`; release it
on every success, refusal or thrown error while preserving the existing failure-window
semantics. Add a positive, bounded global verification limit at composition, with a small
injected cap in tests. Avoid turning capacity exhaustion into a storage or auth failure.

Negative: move reservation after verification. Hold 20 verifications for one username/IP and
assert the admitted count **while pending**, before releasing any. The current controller
admitted all 20 despite its five-failure limit, and later answered 401 to all. Also test that
settled/thrown attempts release capacity and that different accounts share the global cap.

**R6 · I7 · Query assignments and assigned names within the requested project.** Needs:
before the store move; complements W2-3 without reviving its rejected `Promise.all` change.
Estimated effort: 0.5–1 day.

Files: `apps/be-01/src/repository/directory.ts`, `service/work-item.service.ts`, store ports
and their fakes/tests. Add a project-scoped assignment projection and an indexed bounded
lookup for single work items. Join only assigned people/name fields for `tree()`, instead of
calling global `listPeople()` and reading every membership. Update callers and fakes together;
the interface must express project/single-row scope instead of requiring an arbitrary large
`IN` list. Confirm index use against the real migrated schema.

Negative: restore the unfiltered assignment query or the global people read. Populate many
unrelated projects and use the existing DB logger/query-plan seam to assert that their rows
are not scanned/materialized by a tiny plan read or one assignment write. Observed query for
one work item: `select work_item_id, step_id, person_id from assignment`, with no predicate.

**R7 · I8 · Send presence changes only to affected projects.** Gateway-local follow-up to
W2-14; the existing project-content isolation tests stay. Estimated effort: 0.5–1 day.

Files: `apps/gw-01/src/service/presence.ts`, `app.ts`, `presence.test.ts` and fan-out/presence
integration tests. Have join/move/leave mutations identify affected projects; notify their
members, send a newcomer its own initial state, and preserve connection-to-project lookup
for disconnects. A move notifies both old and new projects. Multiple tabs still deduplicate
names while retaining separate connections; unchanged membership does not broadcast globally.

Negative: restore `broadcast()` over every connection. With 1,000 connections across 100
projects, adding one connection with no project currently sends 1,001 frames. Assert that
unrelated sockets receive zero frames at that instant, without a retrying absence matcher.
Replica deployment still requires shared fan-out/presence; it is a later capacity change,
not something the package split silently enables.

**R8 · I9 · Make replay-buffer sweep work bounded, not just its eviction count.** Needs:
one owner with Wave 2's broadcaster/source changes. Estimated effort: 0.5 day.

Files: `apps/be-01/src/service/replay-buffer.ts`, `replay-buffer.test.ts` and broadcaster
tests. Keep a persistent map iterator or explicit rotation queue; do not materialize/filter
all keys or search for the previous key on every record. Preserve rotation through deletions,
per-subscription expiry and replay coverage. Measure expiry bursts before replacing array
shifts with a deque; add a byte budget as a separate behavior slice if retained whole-plan
payloads exceed the measured memory budget, not an unmeasured default.

Negative: restore the key-array sweep. Instrument work through the production record path
at 100, 1,000 and 10,000 subscriptions; visits per sweep must be bounded independently of K.
The current implementation visited exactly K keys. One local run of 1,000 records took
3.16/29.52/226.44 ms at those counts; this is not a production latency guarantee. Retain the
existing expiration negatives so optimizing work cannot silently keep abandoned payloads.

**R9 · I10 · Give gateway requests an overall deadline and bounded attempts.** Needs: one
owner with Wave 2's runtime injection. Estimated effort: 1 day for deadline coverage;
durable background delivery is a separate change if latency measurements justify it.

Files: `apps/be-01/src/service/{push-client,gateway-broadcaster}.ts`,
`apps/gw-01/src/service/forward-client.ts`, `apps/gw-01/src/app.ts` resume path, their tests.
Inject attempt/overall budgets and cancellation through the transport; every attempt,
backoff and response-body read must fit the overall budget. Handle modeled transient network
failures within that budget. Keep database commit and the write lock independent of gateway
delivery: a delivery failure cannot report an already-committed edit as refused. Bound any
later delivery worker's concurrency/queue and use the durable event log, never an unbounded
fire-and-forget promise per edit.

Negatives: omit cancellation from a hung header response and, separately, a stalled body;
remove the overall deadline so individually bounded retries exceed it. Use an injected clock
and literal advances, require termination at the configured deadline and no later attempt.
The current push supplied no abort signal and remained pending with `maxRetries=0`; that
probe demonstrates a missing application deadline, not an OS/network timeout measurement.

### Frontend rendering slice — not started

**R10 · I11 · Bound mounted cells and isolate search work.** Needs: R1 and W4-4's relevant
row/filter extraction. Estimated effort: 2–4 days after the browser baseline.

Files: `apps/fe-01/src/components/wbs/wbs-table.tsx`, the extracted `use-plan-filter` and
row/cell modules, `pointed-row-render-cost` tests and the keyboard/hover/browser suites.
Start by recording Chromium cold/warm mount and input-to-paint measurements at 100/500/1,000
rows, two/eight steps and sparse/dense dependencies; record concrete budgets in the change's
intent before optimizing. The review's 100-row jsdom fixture mounted 1,500 cells and one
Find keystroke called the production cell-style function 1,515 times (94 ms search, 560 ms
mount); the larger fixtures were not completed and these are not browser benchmarks.

Make each row/cell's render dependencies explicit, retaining peer-edit and focus behavior;
then isolate/defer filtering and virtualize by viewport with overscan and a pinned active
editor. Mounted cells must depend on visible rows/columns plus the explicit editor allowance,
not the total project size. Keep selection, keyboard traversal, drag targets, accessible
row numbering, variable row heights and table/Gantt row alignment correct. This is a new
contract-changing slice, not a memo wrapper around today's mutable `live` reads.

Negatives: restore full row mounting while retaining the fixed viewport, and restore search
state in the all-cells parent; count actual mounted cells/render calls and measure in the
browser. Inject a missed row dependency and require the peer-edit/focus regression to fail.
Run the full browser gate, including shared CSS, rather than only the new cost tests.

### Coverage and verification state

All eleven implementation findings map to R1–R10 above. The five remaining findings map to
the other plan's D-table (history §11 has the disposition): repair deadlock → D28, announcement capture → D24, document capability
→ D25, missing reply statuses → D26, independent memory history → D27. That memory risk was
conditional on which tables the future source clones; no implemented memory-source data loss
was observed. Its fix makes that boundary explicit before the source is built.

Review evidence: 50 existing realtime tests passed (3,090 assertions), and 15 existing backend
tests passed (30 assertions); the new scoped-refresh reproduction failed and its control
passed. Repository/controller probes observed the revision, query, auth and login outcomes
above. Bun printed an internal `directory mismatch` diagnostic after the backend probes,
which completed with explicit output; the exit code alone was not used as proof. Full
workspace, browser, deployment and representative load gates were not run for that review.
This documentation update does not promote those observations into passing fix verifications.
