---
name: openspec-continue-change
description: Create the next artifact for an existing change.
allowed-tools: Bash(openspec:*)
license: MIT
compatibility: Requires openspec CLI.
metadata:
  author: openspec
  version: '1.0'
  generatedBy: '1.12.0'
---

Continue working on a change by creating the next artifact.

**Store selection:** For a named store or work in a registered standalone OpenSpec repo, find its ID with `openspec store list --json`. Keep the same `--store <id>` on every command whose `--help` lists it, including unscoped examples and printed follow-ups. Omit it on other commands. Without a selected store, use the nearest local `openspec/` root.

1. **Select the change**

   Use the requested change, the one clearly identified by the conversation, or the sole active change. If ambiguous, use `openspec list --json` to offer the three or four most recently modified, with progress and modification time. Read each candidate’s `schemaName` from `openspec status --change "<name>" --json`. Recommend the most recent. Announce the selection and how to override it with `/openspec-continue-change <other>`.

2. **Check current status**

   Run `openspec status --change "<name>" --json` in the selected planning home. When `isPlanningComplete` (legacy `isComplete`) is true, report the schema and completion. Offer `/openspec-apply-change` for implementation and `/openspec-archive-change` once tracked work is complete. Stop there.

   Otherwise request the instructions named in `nextSteps`. For a CLI without that field, use `openspec instructions <artifact-id> --change "<name>" --json` for the first ready artifact. Report blocked prerequisites if none is ready.

3. **Create one artifact**

   Follow the returned schema instruction, including any delegated skill or command. Reread completed dependencies from disk. Honor skipped dependencies and artifacts, and surface their warnings. Use the template as the draft structure and apply context and rules as constraints. Keep those policy blocks out of the artifact. Write to `resolvedOutputPath`, choosing the concrete path for a glob from the schema and change context. Ask when the content requires a user decision.

   Verify the file exists. Run `openspec status --change "<name>"` and report the artifact created, schema, progress and newly unlocked work. Offer `/openspec-continue-change <name>` for the next artifact.
