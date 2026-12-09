# Assign existing product work to the personal and customer phases

Parent: [Structure Twilight for personal use and future customers](../map.md)

Labels: wayfinder:grilling

Type: grilling

Mode: HITL

Status: resolved

Assignee: Dany

Blocked by: 01, 03, 04, 06, 07

## Question

Given the accepted personal loop, selected controls and dependency evidence,
which existing M0–M4 work is required for personal use, which belongs to customer
readiness, and what amendments must be made to the one delivery plan?

The inputs were the [complete delivery loop](01-personal-delivery-acceptance.md), [quality obligations](04-personal-delivery-controls.md) and [staging decision](07-staging-and-branch-devs.md). Dany reviewed product tradeoffs. The agent owned task ordering and dependency analysis.

## Answer

2026-09-08 — The personal phase ends only when Dany can ask the secretary for a
software change, follow delegated work, inspect its sessions and evidence, see
frequent branch-dev updates, accept the current-main composition in production-like
staging, publish that exact candidate to main, observe dev-main, and explicitly
promote the same artifact to production with health and recovery evidence.

The route is: Tasks 1–8 establish the factory core; Task 11.1 supplies triggers and
notifications; Task 13 supplies branch dev, dev-main, staging and production; and
new assistant/work-view slices connect OpenClaw to that complete loop. Tasks 9–10
then replace the provisional planning port with Backlog-backed WBS before customer
onboarding. Task 12 grows the knowledge system. Task 14 proves clean installation,
upgrade and self-use. Phase 2 starts only after a named design partner and problem
are chosen; it gets its own OpenSpec changes for tenancy, packaging, support and
service commitments instead of guessing them here.

Technical M0–M4 labels remain dependency landmarks rather than audience phases.
The authoritative OpenSpec plan, design, execution profile and delta specs carry
the detailed ordering and acceptance behavior. Assumptions A51–A65 record the
provisional defaults that made this resolution possible and their revisit points.

Sources: [delivery plan](../../../openspec/changes/twilight-control-plane/tasks.md),
[installation operating model](../../../docs/twilight-structure/discovery.md#installation-operating-model),
[client repository contract](../../../docs/twilight-structure/client-repositories.md).
