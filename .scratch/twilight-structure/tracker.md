# Twilight decision tracker

## Wayfinding operations

Run the [local tracker reader](../../tools/tool-devsync/src/wayfinder.ts) from the repository root. It checks the map, ticket metadata, dependencies and closed-ticket links, then prints the available tickets in number order.

```sh
bun tools/tool-devsync/src/wayfinder.ts .scratch/twilight-structure
```

Use [an existing child](issues/01-personal-delivery-acceptance.md) for the metadata and parent link. New tickets in `issues/NN-<slug>.md` start open and unassigned. Set `Status: claimed` and name the assignee before work. For research, also name the researcher. On resolution, date the answer under **Answer**, set `Status: resolved` and add a linked title with a gist to the map. Later discussion belongs in **Comments**. Close an out-of-scope ticket with its reason under **Out of scope**.

Research reports supply evidence for a decision. Record the inspected revision and which checks ran. OpenSpec owns the implementation plan.
