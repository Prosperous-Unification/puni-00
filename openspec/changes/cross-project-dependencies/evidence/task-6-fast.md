# Pure core connected Fast/calendar handoff

Worktree: `/tmp/puni-cross-fast-calendar`; branch supplied by root: `feat/cross-project-fast-calendar`; base: `2f40cd06d`. No commits, Git metadata writes, pushes, WBS writes, runtime edits, shared barrels or ports were made by this lane.

## Implemented scope

- Required three-argument `deriveConnectedPlan(capture, scheduler, scheduleFast)`; real synchronous placement callback, no optional capability or local scheduling fallback.
- Shared canonical preparation extracts real project arithmetic/capacity/hold/calendar work. Saved capture delegates to it. `unreducedInput` preserves real slices before hold reduction for authored graph inspection; `input` is the held-reduced canonical placement tuple.
- Strict scoped relationship owner, endpoint project, local evidence equality, project identity, rank and row-ownership checks; approved domain graph resolver supplies strict scoped selectors/ownership.
- One reduced connected graph and one real combined Fast pass, per-project steps/reach/settings/widths, injective local team/resource keys, mode-specific person identity. Public slices restore actual IDs; separate ownership evidence explains foreign blocker slice keys.
- Workday ordinal origin/own shifts, translated signed fractional numeric floors/deadlines, every active project start floor, own-axis project projection and per-project wait counts. `eventsVisited` remains explicitly the component computation count.
- Missing calendar retains complete authored graph/capture. All-held empty component has null origin and empty schedules. Every required optimized member is inspected; installed local optimizer remains explicitly unsupported for connected optimization. Enabled Fast comparison stays real Fast, without invented optimization metadata/cache identity.
- Target selection validates membership before returning any placement/refusal. Only known cycle/calendar-range scheduling failures are modeled; unexpected failures rethrow.

## Integration contract

Root must integrate the helper/saved wrapper and `/tmp/puni-connected-fast-live-wrapper.patch` together. The patch replaces the complete existing canonical preparation body with the same helper; `git apply --check` passed. It was deliberately not applied in this lane.

The helper uses the existing exported `slicesOf` and `NO_DEADLINES` from work-item.resource.ts. Applying the live wrapper introduces an ordinary function-binding module cycle. Root should run the mounted live/captured equivalence tests after applying it; this worker did not modify or test the live wrapper integration itself. Its import may need normal import sorting/unused import cleanup in root’s owned resource file.

The encoded resolved input immediately before `scheduleFast` is the future optimization integration seam. Select stages there before restoring IDs and own-axis output offsets. Do not reconstruct prepared inputs from output schedules.

`ResolvedScheduleInput.order.projectIdByWorkItem` is exactly reduced rows, including retained parents, from the reduced connected graph. Rank metadata covers every captured project, including reduced-empty members. Authored ownership is separate and retains held rows. Successful placement exposes that authored ownership in `identities` for blocker explanation.

The requested graph-model JSDoc clarification is outside this lane’s allowed domain edits: `ConnectedProjectGraph` currently says “unreduced” although the approved resolver also accepts reduced prepared local graph contexts. Root should update that JSDoc without weakening the explicit unreduced guard contract.

No runtime `readResolvedFast`, snapshot lifetime wrapper, LivePlanRead switch, admission/readiness producer, actual selected live consumer, optimization cache/admission, historical connected export, activation, or release integration is claimed. 6.1/6.2 production delivery is not complete on this helper alone.

## Fresh verification

The [focused](task-6-fast-proofs/connected-fast-focused.log), [core](task-6-fast-proofs/connected-fast-core.log), [domain](task-6-fast-proofs/connected-fast-domain.log) and [calendar](task-6-fast-proofs/connected-fast-calendar-regressions.log) logs retain the test counts and assertions. The [module and core typechecks](task-6-fast-proofs/connected-fast-nx-typecheck-final.log) ran uncached. Scoped ESLint, [formatting](task-6-fast-proofs/connected-fast-format.log), `git diff --check` and `git apply --check` on the temporary wrapper patch passed. Nx generated the project graph and the lint run exercised module boundaries.

Nx reported a restricted-socket warning and explicitly ran plugins in the main process; graph creation, module boundaries, lint and typecheck ran successfully. No required tool was absent. Full host gate, build, installed runtime, snapshot lifetime/live route integration, release and deployment checks were not run by this lane (root-owned/integration scope).

## R5 observations

21 separately injected production faults each returned exit 1 with a named assertion failure; originals were restored after each run and focused suites returned green. Script: `/tmp/puni-connected-fast-mutations.py`; machine record: `/tmp/puni-connected-fast-mutations.json`; individual outputs: `/tmp/connected-fast-proof-<fault>.log`.

The absent-prepared-calendar and uncaptured-project explicit checks are diagnostic redundancies: removing them still refused downstream but changed the asserted context. Rank and target checks were initially masked by downstream refusals; unavailable-path tests now independently fail when those checks are removed. Null-origin and internal preparation/shift lookups are explicitly marked invariant diagnostics; no claim of an independently reachable safety mutation is made for those redundant invariants.

The [initial mutation roster](task-6-fast-proofs/puni-connected-fast-mutations.json) and [independent replay](task-6-fast-proofs/puni-connected-fast-review-mutations.json) link the same 21 fault IDs to their named failures. The proof directory retains a separate Bun log for each run.

## Frozen manifest

[Frozen source manifest](task-6-fast-proofs/puni-connected-fast-calendar-manifest.json) records the exact file hashes. Six source entries match the foundation commit. The temporary live-wrapper patch is recorded by hash. Its bytes are unavailable. Root owns later review and integration edits.

## Durable artifacts

Referenced reports/proof outputs are retained in [task-6-fast-proofs](task-6-fast-proofs/). Probe/driver source is stored as text, not discovered tests. Log trailing whitespace alone was normalized. Initial failing, diagnostic-only and superseded observations remain classified in these reports.
