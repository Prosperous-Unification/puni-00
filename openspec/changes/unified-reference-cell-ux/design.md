## Context

The directory-backed cells share one interaction while each retains its own values and
write path. Dependency rows keep their graph-specific rules. TASK-181 approved moving
Teams from scalar writes to full own-set writes.

## Goals / Non-Goals

**Goals:** one visible interaction grammar; full own-team set writes without
copying inheritance; multi-team scheduling with prior single-team identity;
pointer-reachable dependency overflow; exact DOM/Chromium proof; phone and theme
parity.

**Non-Goals:** a universal data source, table redesign, new migration, explicit
no-inheritance state, dependency creation, or making passive hover-card area
interactive.

## Decisions

### D1 — restore multi-team meaning before exposing the writer

Read and schedule the set before enabling its writer. The
[multi-team decision](/docs/adr/0006-multi-team-work-spends-every-named-team-pool.md)
records why every sized team contributes capacity. The
[capacity replay](/apps/wbs/be-01/src/service/capacity-migration-identity.db.test.ts)
checks the previous single-team behavior.

### D2 — `teamIds` is a full replacement; inheritance is never written

Inheritance is a read-time result. Copying it into a patch would turn inherited values into
owned values. Use the [repository's own-set write](/libs/wbs/adapters/store-sqlite/src/work-item.ts)
and [whole-membership undo](/apps/wbs/be-01/src/service/undo.db.test.ts). The legacy scalar serves
older callers during rollout, so activate the reader and writer before serving the new UI.

### D3 — share a reference-set editor, not one universal reference model

Share the [editor and sheet](/apps/wbs/fe-01/src/components/wbs/reference-set-field.tsx)
without unifying directory adapters or dependency graph validation. A common universal writer
would lose dependency cycle refusals and bulk number entry.

### D4 — one state transition table governs desktop and phone

Closing on an accepted write prevents a second submission when its covering read fails.
Removal stays in the sheet so the reader can remove another member. The
[commit outcome type](/apps/wbs/fe-01/src/components/wbs/live-editing.ts) and
[sheet tests](/apps/wbs/fe-01/src/components/wbs/reference-set-field.test.tsx) distinguish these cases.

### D5 — dependency card rows alone regain pointer events

Keep card padding passive so it cannot intercept the table beneath it. Use the
[state-only dependency bridge](/apps/wbs/fe-01/src/components/wbs/depends-card.tsx)
to maintain focus of the highlight as the pointer crosses from the owner to a row target.

### D6 — geometry, hit-testing and paint are separate proofs

Use the [bridge cases](/apps/wbs/fe-01/src/components/wbs/depends-card.test.tsx)
for transitions and [Chromium](/apps/wbs/fe-01/e2e/hover-cards.spec.ts)
for geometry, hit-testing and painted highlights.

## Risks / Trade-offs

- Porting the stale PR #67 engine may conflict with two weeks of schedule work;
  its behavior and fault corpus are reused, not its old head assumed current.
- Ordinary set PATCH is explicitly last-writer-wins, matching today's API;
  revisions guard undo/redo only. A two-client case proves the later whole
  replacement wins, while stale undo remains refused.
- Interactive child rows inside a passive parent are subtle across pointer
  transitions; the Chromium owner→third-row→owner→outside sequence is the gate.
- TASK-182 remains dev mode. Its measured whole-task Flash trial explicitly
  requires full h2puni/CI, exact-head Sol/Gemini and main-session review before
  merge; those gates do not change its delivery mode.
