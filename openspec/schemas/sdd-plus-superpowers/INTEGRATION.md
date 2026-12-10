# Working on a Superpowers change

Choose this workflow using the [repository change criteria](../../../README.md#working-on-this-repo) and the [schema guide](README.md).

For an existing change, get the next artifact and its instructions.

```sh
openspec status --change example-change --json
openspec instructions brainstorm --change example-change --json
```

Use the ready artifact's ID in the second command. Its response includes the output path, template and dependencies. Brainstorming needs the author's agreement. Write a separate design when a technical choice needs explaining.

```sh
openspec instructions apply --change example-change --json
```

The ready apply response supplies the executor instructions. Once the plan exists, OpenSpec can also offer verification. Verify after implementing and testing the change: artifact readiness describes files on disk, while the reviewer decides whether the implementation satisfies the spec. [Schema](schema.yaml) · [Verification workflow](../../../.agents/skills/openspec-verify-change/SKILL.md)
