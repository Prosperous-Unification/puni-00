## Status and scheduling

A planner records readiness or a hold on a leaf. The plan derives its reported status from leaf facts, step progress and dependencies. Keeping a hold separate from progress lets the planner resume a leaf without reconstructing the step history. A held leaf leaves the schedule. A blocked leaf remains visible to the scheduler. [Decision](/docs/adr/0032-a-hold-leaves-the-plan-blocked-is-a-reading.md) · [Domain types and folds](/libs/wbs/domain/domain/src/progress.ts)

A step-node graph can be acyclic while its projected work-item graph contains a cycle. Proxy propagation must terminate on both. [Dependency tests](/libs/wbs/domain/domain/src/blocked-by-proxy.test.ts) · [Generated graph tests](/libs/wbs/domain/domain/src/blocked-by-proxy.property.test.ts)

## Writes and reads

Hold and readiness belong to leaves. Undoing a move must first restore the row to leaf status before restoring its statements. The command tests cover parent and leaf transitions, refusals, no-ops, undo and stale replay. The HTTP tests also read the resulting tree after each writable status. [Command tests](/libs/wbs/application/core/src/service/work-item-status-command.test.ts) · [HTTP routes](/apps/wbs/be-01/src/controller/work-item.controller.test.ts)

A row omits its own status from the menu even when repeating the command would affect a descendant. [Menu decisions](/apps/wbs/fe-01/src/components/wbs/status-offers.test.ts)

## Storage and rollout

The migration and rollback operator own the stored vocabulary transition. The post-stop check can still refuse after routing has moved. The historical verification records that sequencing constraint and the original visual readings. [Migration](/apps/wbs/be-01/drizzle/20260928200000_add_work_item_status_facts/migration.sql) · [Rollback](/apps/wbs/be-01/src/work-item-status-facts-rollback-cli.ts) · [Verification](verify.md)
