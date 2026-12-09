## Context

Read on 2026-10-23 on `main` at `e70166d28` and on `plan/wbs-claim-leases` at `485972419`:

| Need                              | Exists today                                                                                                   | Missing                                     |
| --------------------------------- | -------------------------------------------------------------------------------------------------------------- | ------------------------------------------- |
| Every claim of a project, at once | `ClaimStore.listStampedByProject`; startable `claimed` and `subtreeClaims` (complete only with no team filter) | a read that answers all of them             |
| A lease on the wire               | `leaseExpiresAt` on startable and person-work (leases L12); `lease_revoked_at` stored, never read              | the revocation instant on a read            |
| A client told a lease moved       | nothing: `POST /api/claims/renew` commits without an announcement; a batch renewal rides its tree              | an event                                    |
| A client told a claim went        | claim, release and the sweep (`releaseExpiredLeases`) all call `announceTree` → `tree_replaced`                | nothing                                     |
| Why a claim went                  | `plan_event` kinds `claim` and `release`; a reap's `after` is `remove_claims` with `reason`                    | a read that names holder, run, item, reason |
| Where fe-01 shows a step's person | the folded `${step}-final` cell's `ASSIGNEE_SLOT_PX` slot and the unfolded `by` column                         | the claim beside it                         |
| How fe-01 refreshes               | `plan-refresh` coordinator: resources tree, steps, directory, markers; `resourcesFor(event)`                   | a claims resource                           |
| A history view                    | none; fe-01 never calls `getApiProjectsByIdHistory`, which has no limit                                        | a bounded claim-only projection             |

The tree read (`getApiProjectsByIdWork-items`) is the whole plan, hundreds of KB on a large
project, documented to MCP as "for export only", refused `engine_unavailable` when the
optimized engine is down, and its `workItemTree` shape is also embedded in plan documents.

## Goals / Non-Goals

**Goals:** a person watching the table sees who holds each step and subtree, under which run,
and how long the lease has; a reaped or revoked claim reads **releasing** until it goes, and
the Claims sheet says why it went; a heartbeat moves what the screen says within one refresh;
an unclaimed plan looks and costs exactly what it does today.

**Non-Goals:** controls that claim or release; a general plan-history view; conditional GETs;
claims in the tree read or in the plan export; jumping from the sheet to a row.

## Decisions

All assumed on 2026-10-23 for Dany's review; each is overrulable by id.

**C1. A new complete claims read is the chip's source.** `GET /api/projects/:id/claims`
(`getApiProjectsByIdClaims`), policy as the tree read (an organization viewer reads it).
Weighed:

| Source                   | Payload per refresh          | Fresh on heartbeat                | MCP surface                        | Complete                                                                            |
| ------------------------ | ---------------------------- | --------------------------------- | ---------------------------------- | ----------------------------------------------------------------------------------- |
| Claims in the tree read  | whole tree (hundreds of KB)  | only by refetching the whole tree | none new; buried in an export read | yes                                                                                 |
| Startable read           | tree folds + fit per call    | same cost                         | exists                             | only with no team filter, at the cost of the full fold, fit and team reads per call |
| Person-work read         | small                        | one request per holder            | exists                             | per person only                                                                     |
| **Complete claims read** | one row per claim (a few KB) | cheap: refetch claims alone       | +1 tool, the "who holds what" read | yes                                                                                 |

Rejected the tree read for four reasons: a heartbeat (at most one per agent per minute) would
refetch the whole tree for every viewer; claims would go dark whenever the tree read is refused
`engine_unavailable`; agents would have to call an export read to see occupancy; and claims are
runtime occupancy, not plan, so they stay out of `workItemTree` and the export. The cost is a
second resource whose moment can differ from the tree's (C11). No ETag on either read: neither
has one today and the claims read is small (non-goal).

**C2. The claims read's rows.** The [HTTP descriptor](/libs/wbs/domain/contracts/src/http/work-package-claims-shapes.ts)
owns the wire fields. The [read tests](/libs/wbs/application/core/src/module/work-item/work-package-claims.test.ts)
check ordering, addresses, server time, lease revocation and missing holders.

**C3. Claims are a fifth plan-refresh resource.** The [refresh mapping](/apps/wbs/fe-01/src/lib/plan-refresh.ts)
owns invalidation. A heartbeat needs only claims; row deletion also invalidates occupancy.

**C4. The renew route publishes `claims_changed`.** After its turn commits, once for each
project in which it moved at least one lease; a type-only event, so the announcement collector
deduplicates it. A batch's own renewal rides the batch's `tree_replaced` in its own project and
announces the others (C19). A revocation is not
announced: the admin revoke asks the sweep for an immediate tick whose release announces the
tree; a consent revocation waits up to one 30 s tick, during which the chip reads its old
expiry (accepted). `OptimizerTriggerBroadcaster` SHALL NOT schedule optimization for it.
Rejected: polling the claims read on a timer (a minute of drift either way, and a second
refresh path the coordinator does not own).

**C19. A batch's renewal announces the projects it moved.** An agent's committed batch renews
its leases in every project, not only the batch's own. After the batch commits, each project
whose lease moved receives one `claims_changed` through the batch's announcement collector,
except the batch's own project when the batch changed a row: that batch announces the tree
(`tree_replaced`, or `plan_unavailable` under an unavailable optimized engine), and
`tree_replaced` refreshes the claims. A batch that changed no row (empty, directory-only)
announces no tree, so its own project receives `claims_changed` too. A refused or rolled-back
batch announces nothing, and a batch within the renewal resolution moves nothing and announces
nothing. Without it, a viewer of project B watches a live agent's lease count down to releasing
while the agent works in A. Rejected: announcing the batch's own project always (a second
refresh of claims the tree event already causes). Residual: a dirty batch whose tree answers
`plan_unavailable` refreshes the tree only; its own project's claims wait for the next
heartbeat or tree change.

**C21. Lease heartbeats are transient.** The next claims snapshot covers the gap. Logging each
heartbeat would evict durable changes even if coalesced to one entry per project every 30 seconds.
The [broadcaster](/libs/wbs/application/core/src/module/realtime/gateway-broadcaster.ts) owns
delivery and push failures. The [project stream](/apps/wbs/fe-01/src/lib/work-package-stream.ts)
routes `claims_changed` to subscribers that request it. Durable events require a sequence.
The [page regression](/apps/wbs/fe-01/src/components/wbs/work-package-page.test.tsx) exercises the
covering read on both accepted and refused resumes.

**C5. fe-01 learns `claims_changed` before be-01 says it.** An fe-01 that does not know the
event treats it as unknown and refreshes every resource, which at swarm scale is one full plan
read per heartbeat per viewer. The slice that narrows it lands and deploys before the slice
that publishes it. Under C21 an fe-01 that predates slice 2 drops the unsequenced
frame (its stream reads only sequenced frames) instead of refreshing everything; the order
stands so that viewers get the refresh at all. gw-01 must also deploy before be-01 sends it,
since an older gw-01 refuses a push without `seq` (400, reported and swallowed by be-01).

**C6. The lease clock is the server's.** The [lease calculation](/apps/wbs/fe-01/src/components/wbs/claim-lease-view.ts)
uses elapsed monotonic time. One visible-plan ticker advances drawn leases every 15 seconds.

**C7. The step chip sits beside the assignee.** The folded cell spends its remaining width on
the figure and assignee. Reserve a chip slot only in columns with a drawn claim. The
[table cases](/apps/wbs/fe-01/src/components/wbs/plan-claims.test.tsx) cover placement, text and access.

**C8. A subtree claim shows on its own row.** Put it before the Name cell's marker lane.
The sheet keeps hidden rows discoverable without aggregating chips on collapsed parents.

**C9. The card says it in full.** The card and chip share the claim description so a
screen reader can identify the holder and any delegation without opening a card.

**C10. Three lease states.** The [lease view](/apps/wbs/fe-01/src/components/wbs/claim-lease-view.ts)
defines the variants and their text. A muted dashed edge distinguishes a releasing claim
while its removal is pending.

**C11. Moment skew is drawn as absence.** The claims read and tree install independently.
The sheet can identify a claim before the table can place it.

**C12. A failed claims read is a rendered state.** Keep the last occupancy while the plan
remains editable. The [table](/apps/wbs/fe-01/src/components/wbs/plan-claims.test.tsx) and
[sheet](/apps/wbs/fe-01/src/components/wbs/claims-sheet.test.tsx) exercise local failure and retry.

**C13. Release history is a projection, not a history view.** `GET
/api/projects/:id/claim-history?limit=` (`getApiProjectsByIdClaim-history`) answers the
project's `claim` and `release` plan events newest first, `limit` 1 to 100, default 50, no
cursor. The Claims sheet shows it under the claims held now. A claim or release run beside other commands in
one batch is one `batch` plan event; the store keeps such a batch when its stored command holds
`add_claims` or `remove_claims` at any depth (`PlanEventFilter.batchesHolding`, `json_tree` on
SQLite, no migration), and each such step is listed as its own entry with the batch's `eventId`
and an `act` index (review of #706, S1-1). Rejected: fe-01 reading the raw
history (its `after` is opaque, it has no limit, and a claim's label does not name the holder);
deferring it (a reaped chip would vanish with no reason anywhere on screen, the gap leases 2.1
was meant to close).

**C14. A history row's shape.** The [HTTP descriptor](/libs/wbs/domain/contracts/src/http/claim-history-shapes.ts)
owns the wire format. History outlives people and items. The [journal projection](/libs/wbs/application/core/src/module/work-item/claim-history.ts)
preserves their identities and refuses undecodable history.

**C15. No control in the Claims sheet.** Amended 2026-10-27 by C23: the row menu claims and
releases for the signed-in account's own person. The sheet stays a reading surface, and nobody
releases another holder's claim from fe-01; the admin bypass of `wbs-team-claims` D5 stays an MCP
or batch command.

**C22. Distinct marks, per plan.** Only names printed by the plan compete for initials. Using the
whole directory changed Walter White's mark when a namesake joined another project. The
[allocator](/apps/wbs/fe-01/src/components/wbs/initials.ts) owns precedence and fallbacks.
Two capitals fit the assignee and claim slots. Numeric overflow and case expansion still
violate that width; the [width probe](/experiments/instruction-audit/claim-mark-width.ts) reproduces both.
Gantt bars keep ordinary initials.

**C23. Claim from the row menu.** The account is `session.userId`; its person is the one directory
person of kind `person` whose `accountId` names it (the people read already carries the
binding; no new read). Agents bound to the account are not the account. The ⋯ offers `Claim`
right after the status entries, or `Release my claim` where that person holds a step or subtree
claim drawn on the row; on a parent whose subtree claim has claims delegated under it, `Release
my claim and N under it` and the success toast `Released your claim and N under it.`, N counted
over the claims read at any depth, because be-01 releases them with it (`wbs-team-claims` D8,
review of PR #763 S2). Claim sends `claimWorkItem { workItemId, personId }` (every step not
done; the subtree on a parent) and Release `releaseWorkItem` for the same person; both reread
tree and claims. A session claim carries no lease (`claimLeaseExpiry` leases only an agent's own
credential), so the chip shows no time (C10). Refusals are the writer's toast: `already_claimed`,
`inside_subtree_claim` and `overlaps_subtree_claim` name their holders and runs, and
`resources_exhausted` names each short resource with asked, free and holders, from the body.
`ProjectPage` requires the account id; a table drawn without one offers no claim item.

**C24. A Claim that cannot be taken says why.** No bound person, several bound persons, or a
person row without `accountId` draws `Claim` refused (`aria-disabled`, its reason as the item's
fact) pointing at the Directory binding an organization admin makes (C25); a done row reads
`Done — there is nothing left to claim`. Never hidden.

**C25. Binding in the Directory.** The Directory owns binding accounts to people. Members can
identify their own binding without listing organization members. The
[binding tests](/apps/wbs/fe-01/src/components/organization/person-binding.test.tsx) cover
selection, change-only submission, null to unbind, read-only display and failed member reads.
The unbound claim action points here.

**C16. Where the sheet opens.** A `Claims` toolbar button with the held count (no count at
zero), and an entry in the phone `Plan actions` sheet. Held claims are grouped by holder, then
run, each row with number, name, step or "subtree", lease text and since; recent history below.
Amended in slice 9 (review of #710): the button is drawn once a claims read in this table has
listed a claim since the project was opened, and while the sheet is open. A never-claimed plan's
toolbar is therefore what it was (Goals; `project-settings.spec.ts` pins a fresh project's 1280px
toolbar with no margin left), and a plan whose last claim was reaped keeps a count-less button,
so the reason it went stays reachable (C13). Not offered: a project opened after its last claim
went, whose history is then read through MCP.

**C17. Phone cards carry the same chips**, beside a card's step assignee and in its header for
a subtree claim.

**C18. Supersession.** This change builds `wbs-team-claims` 1.7 and `wbs-claim-leases` 2.1;
both are marked superseded there when their branches settle.

**C20. Claims never hold the stream acknowledgment.** A sequenced event's claims obligation is
not recorded against its sequence: the event is acknowledged once its other resources are
covered. A claims read is a complete snapshot, so any later one covers whatever an acknowledged
event changed, and a failed one stays visible as claims' own stale state (C12). This matches
the baseline, which anchors without claims. Rejected: holding acknowledgment as markers do, which
pins every reconnect to the baseline for as long as an older be-01 lacks the read.

## Risks / Trade-offs

- **Page load costs two claims reads.** The second covers heartbeats missed between the
  opening read and socket registration. If a live push fails while the connection stays up,
  lease times can stay stale until the next successful read.
- **A consent revocation is up to one tick stale** on screen (C4).
- **Two moments on one screen** (C11): a chip may lag its row by one read.
- **An undone claim stays in the history list** as claimed (C14); the held list is the truth.
- **Pixel budget**: C7's slot is an assumption the eye review may move (`ui-work-acceptance`).
