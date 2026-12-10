---
name: openspec-apply-change
description: Implement pending OpenSpec tasks.
allowed-tools: Bash(openspec:*)
license: MIT
compatibility: Requires openspec CLI.
metadata:
  author: openspec
  version: '1.0'
  generatedBy: '1.12.0'
---

1. For a named or registered standalone store, find its ID with `openspec store list --json`. Keep the same `--store <id>` on list, status and instructions commands and follow-ups. Otherwise use the nearest local OpenSpec root.
2. Use the requested change or the sole clear candidate. If ambiguous, run `openspec list --json` and ask. Announce the selection and the override `/openspec-apply-change <other>`.
3. Run `openspec status --change "<name>" --json`. Follow its `actionContext` for planning and edit roots. Ask before editing another repository or when the implementation root is unclear. From that same working directory, obtain the pending tasks and the native instruction. Use an absolute reporter path if it lives in another checkout.

   ```bash
   set -o pipefail
   openspec instructions apply --change "<name>" --json | bun tools/tool-workflows/src/task-completion.ts --pending
   ```

   If only OpenSpec is available or permitted, run the OpenSpec side directly and select unfinished tasks. Report command failures and unreadable tracking files. Follow the returned state and instruction.

   - If blocked, report why. For missing artifacts use `/openspec-continue-change` or `openspec instructions <artifact-id> --change "<name>" --json`.
   - If `all_done`, report progress and suggest review before `/openspec-archive-change`. When ready, read every path in `contextFiles` before editing. Schemas can disable task tracking.

4. Apply relevant project `context`. Consider each advisory `operationGuidance` entry, explain omissions and surface conflicts. Respect the user’s decision, native state and built-in instruction. Copy guidance into files only on request.
5. Show the schema, progress and pending work. Mark each task in its source file when its behavior works. Continue until complete, blocked or interrupted. Clarify unclear requirements, design revisions and scope changes before proceeding.
6. Report completed work, overall progress, and any blocker or decision needed.
