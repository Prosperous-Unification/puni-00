---
name: openspec-verify-change
description: Check implementation against change artifacts before archive.
allowed-tools: Bash(openspec:*)
license: MIT
compatibility: Requires openspec CLI.
metadata:
  author: openspec
  version: '1.0'
  generatedBy: '1.12.0'
---

Verify a change against its tasks, delta specifications and design before archiving.

**Store selection:** For a named store or work in a registered standalone OpenSpec repo, find its ID with `openspec store list --json`. Keep the same `--store <id>` on every command whose `--help` lists it, including unscoped examples and printed follow-ups. Omit it on other commands. Without a selected store, use the nearest local `openspec/` root.

1. Use the named change, the one identified by the conversation, or the sole active change. If ambiguous, use `openspec list --json` and ask the user to choose among changes with task artifacts. Show the schema when available and mark unfinished changes “In Progress”. Announce the selection and how to override it with `/openspec-verify-change <other>`.
2. Run `openspec status --change "<name>" --json` for the schema, artifact locations and action scope. Keep the same working directory for the pipeline. If the reporter is in another checkout, give Bun its absolute path. For a selected store, append its flag to the OpenSpec command.

   ```bash
   set -o pipefail
   openspec instructions apply --change "<name>" --json | bun tools/tool-workflows/src/task-completion.ts
   ```

   Read the available artifacts at the returned `contextFiles`. Account for missing prerequisites and warnings in the report. Use the task report’s totals, unfinished descriptions and source locations. Count each unfinished task, including those without descriptions, as CRITICAL. Request the missing descriptions and completion evidence. Surface unreadable paths, reasons and unverified tracking. Treat a reporter failure as unavailable evidence.

   If only OpenSpec is available or permitted, use the same OpenSpec JSON directly. Show `progress.complete` of `progress.total`, list incomplete `tasks`, and use `progress.remaining` for the total unfinished count. Disabled tracking is inapplicable. With unavailable tracking files or no listed tasks under configured tracking, report completion as unverified. Include the CLI state and instruction.

3. Trace each delta requirement to implementation and each scenario to the code and tests that exercise it. Cite file and line. A missing implementation is CRITICAL. A divergence, uncovered scenario or design contradiction is a WARNING. Compare against the design’s actual decisions and limit SUGGESTIONs to meaningful departures from project conventions. Match severity to the evidence when uncertain.
4. Report a Markdown summary table for completeness, correctness and coherence. Group issues by severity and give a specific action for each. Identify skipped dimensions and the reason. Withhold archive readiness for critical issues or unverified task completion. With warnings alone, report readiness with the outstanding improvements. If everything checked passes, report readiness.
