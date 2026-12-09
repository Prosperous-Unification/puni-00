## Commands

- `TOOL_WIKI_TRUSTED_NODE_MODULES=<repo>/node_modules env -u CLAUDECODE bun test --preload ../../../../tools/test/scratch/preload.ts src/rules/kind-inventory.test.ts` from `apps/twilight-structure/twilight-burokrat/cli`: 21 pass (2026-09-27).
- `bunx nx run twilight-burokrat:typecheck` and `twilight-burokrat:lint:fast`: pass.

## R5 proofs (2026-09-27, each fault injected alone and reverted)

[Recorded fault injections (7)](https://github.com/Prosperous-Unification/puni-00/blob/646f8bdd175eeb6d70ae7931bf122c8c55404ec1/openspec/changes/twilight-burokrat-kind-inventory/verify.md?plain=1#L8-L16)

The unreadable case deletes the committed blob's loose object, so `git cat-file` fails for the selected revision.
