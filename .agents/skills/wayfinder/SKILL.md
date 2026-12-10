---
name: wayfinder
description: Use when planning an effort that spans sessions and depends on decisions that people or research still need to resolve.
disable-model-invocation: true
---

## Chart the map

Use grilling and domain-modeling to agree on the destination, then survey the open questions across the effort. For a route that already fits one session, agree on the handoff with the user. Otherwise create a map with the `wayfinder:map` label. Its Notes record who the effort serves, standing preferences, skills to consult and any explicit agreement to include implementation.

Create a child ticket when you can state a question precisely, even if its answer depends on another ticket. Keep less precise questions under **Not yet specified**. Wire blockers after the tickets have IDs. Use the configured tracker’s native child, dependency and assignment operations. For this repository’s local Markdown tracker, follow the [tracker operations](../../../.scratch/twilight-structure/tracker.md).

## Ticket types

- **Grilling** uses grilling and domain-modeling. The person who owns the decision supplies the answer.
- **Prototype** uses a small artifact and the person’s reaction to resolve a design question. Link the artifact from the ticket.
- **Research** investigates a fact the decision depends on. Dispatch independent research tickets in parallel using the research skill. Keep each report on its research branch and link it from the ticket.
- **Task** does the prerequisite work a decision needs. An agent can do it independently or give the person who has access a precise checklist.

Charting ends after creating and connecting the tickets and dispatching research.

## Work through the map

Read the map and its Notes first. Use the named ticket if supplied, otherwise take the first available ticket. Claim it before work. On the local tracker, run this command from the repository root to validate the map and list open, unassigned, unblocked children in number order.

```sh
bun tools/tool-devsync/src/wayfinder.ts .scratch/twilight-structure
```

Read linked tickets as needed. Resolve one ticket per session, with research as the exception. For grilling and prototype tickets, wait for the person’s actual response. Record the answer and asset links on the ticket, close it, then add a linked title and a one-line gist to **Decisions so far**. Refer to tickets by their linked titles when writing for people.

Move newly precise questions into tickets and update affected dependencies. Close a ticket that falls outside the destination and link it with the reason under **Out of scope**. When the remaining route is clear, hand off the decisions for implementation.
