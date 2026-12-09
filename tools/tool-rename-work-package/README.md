# tool-rename-work-package

Run `bun tools/tool-rename-work-package/src/cli.ts` with `report` to inventory the current
tree, `check` to list residuals, or `apply <path>...` to rename selected tracked files.
Use `--root <dir>` to select another Git checkout.

From the review checkout, run `bash tools/tool-rename-work-package/verify-commit.sh <commit> <path>...`
with the original scopes. It replays the parent tool and compares the complete Git trees.
[Rename design](../../openspec/changes/wbs-work-packages/design.md)
