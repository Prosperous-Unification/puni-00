---
name: openspec-ff-change
description: Prepare all artifacts needed for implementation.
allowed-tools: Bash(openspec:*)
license: MIT
compatibility: Requires openspec CLI.
metadata:
  author: openspec
  version: '1.0'
  generatedBy: '1.12.0'
---

Fast-forward through artifact creation - generate everything needed to start implementation in one go.

**Store selection:** For a named store or work in a registered standalone OpenSpec repo, find its ID with `openspec store list --json`. Keep the same `--store <id>` on every command whose `--help` lists it, including unscoped examples and printed follow-ups. Omit it on other commands. Without a selected store, use the nearest local `openspec/` root.

**Input**: The user's request should include a change name (kebab-case) OR a description of what they want to build.

1. Start from the requested change and a clear description. If the request is vague, ask what to build or fix and derive a kebab-case name. If the name already exists, ask whether to continue it or create another change.
2. For a new change, run `openspec new change "<name>"` in the selected planning home.
3. Identify the implementation project, which can be separate from that planning home. Inspect its relevant code, tests, configuration or available documents read-only. For greenfield work, use the available structure. Surface conflicts with existing specs and ask when missing access or context materially affects the plan.

4. **Create every artifact in the required set**

   From the same directory and store used to select the change, run the status pipeline after each write. Use the reporter’s absolute path if it lives in a different checkout. Append a selected store flag to OpenSpec.

   ```bash
   set -o pipefail
   openspec status --change "<name>" --json | bun tools/tool-workflows/src/required-artifacts.ts
   ```

   `requiredArtifacts` contains only the apply prerequisites, in dependency order. Work through `pendingArtifacts`. If only OpenSpec is available or permitted, read the native status JSON and follow each `applyRequires` ID’s `requires` recursively, including the edges of an artifact already marked done. Keep native planning paths and action scope. If status or the projection fails, stop and report the diagnostic.

   For a ready artifact, run `openspec instructions <artifact-id> --change "<name>" --json`. Reread its completed dependencies from disk. Use the returned context and rules as drafting constraints and follow the template, schema instructions and any delegated skill. Keep policy text out of the artifact. Write to `resolvedOutputPath`, choosing a concrete path from the instructions for a glob. Verify the file exists and report what you created. Ask for missing user decisions before writing.

   Honor native `skipped` status or a `skipped` instruction and its warning. Omit a conditional artifact only when its own instructions authorize omission for this change. Report the reason once and remember that decision. A spec can be omitted only when OpenSpec marks it skipped. Before writing a blocked artifact, check its missing dependencies. Proceed only when all of them were deliberately omitted under their own instructions. Stop when every required artifact is done, natively skipped or deliberately omitted. Leave artifacts outside that set alone.

5. **Show final status**

   Run `openspec status --change "<name>"`. Report the change name and location, what you created, any conditional omissions and why, and whether the required artifacts are ready. When ready, point the user to `/openspec-apply-change` for implementation.
