# sdd-plus-superpowers

Choose this schema when a change needs an agreed design and a separate implementation plan. The project default is in [config.yaml](../../config.yaml). Select the schema when creating the change:

```sh
openspec new change example-change --schema sdd-plus-superpowers
openspec status --change example-change --json
```

If a planning skill is unavailable, write the agreed brainstorm or plan directly in its change artifact. `tasks.md` tracks coarse deliverables so progress stays comparable when the executor revises its detailed `plan.md`. A project-local schema lets each change select this workflow and keeps skill upgrades independent of repository edits.

Use the [integration guide](INTEGRATION.md) for execution and verification.
