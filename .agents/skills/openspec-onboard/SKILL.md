---
name: openspec-onboard
description: Guide a new user through an OpenSpec change.
allowed-tools: Bash(openspec:*)
license: MIT
compatibility: Requires openspec CLI.
metadata:
  author: openspec
  version: '1.0'
  generatedBy: '1.12.0'
---

Guide the user through their first complete OpenSpec workflow cycle. This is a teaching experience—you'll do real work in their codebase while explaining each step.

**Store selection:** For a named store or work in a registered standalone OpenSpec repo, find its ID with `openspec store list --json`. Keep the same `--store <id>` on every command whose `--help` lists it, including unscoped examples and printed follow-ups. Omit it on other commands. Without a selected store, use the nearest local `openspec/` root.

## Start the tutorial

Check the installed CLI and show its diagnostic if it fails. Install a missing CLI before proceeding.

```bash
openspec --version
```

Explain the cycle from choosing a small real task through exploration, schema-specific artifacts, implementation and archive. Scan the codebase for TODOs, swallowed errors, missing tests or input validation, unsafe types and leftover debug output. Recent commits can help:

```bash
git log --oneline -10
```

If the optional history read fails, report its diagnostic and continue from the code scan. Offer three or four candidates when available, with the actual location, scope and reason for each. Invite the learner to suggest their own, including when the scan yields none. For a large task, offer a smaller slice or a different task and respect their choice.

Demonstrate `/openspec-explore` by reading the relevant code for a minute or two. Explain what you found and sketch a diagram if it clarifies the decision. Wait for acknowledgment before creating anything.

## Create the Change

Explain that OpenSpec keeps the work in a change directory and the selected schema defines its artifacts. Create the change using its agreed kebab-case name and read its status:

```bash
openspec new change "<name>"
openspec status --change "<name>" --json
```

Show the learner the returned `schemaName` and `changeRoot`. Use `artifactPaths` to distinguish files that already exist from planned output paths.

## Prepare the Artifacts

Use the apply prerequisites identified by `/openspec-ff-change`, including their transitive dependencies. Teach one ready artifact at a time. Use its actual ID from `status.artifacts`; a filename such as `proposal.md` can have the ID `intent`. Read the instructions for that ID:

```bash
openspec instructions "<artifact-id>" --change "<name>" --json
```

Explain its purpose using the returned `instruction`. Read the listed dependencies. If the instruction calls for a skill or an interview, follow it with the learner. Show a draft using the returned `template` and the project’s actual task; pause for feedback before saving. Write to `resolvedOutputPath`, choosing a concrete file under the declared capability path for a specs glob. Refresh status, show what the draft unlocked, and repeat for the next ready prerequisite. Stop on a failed command or unresolved dependency.

Once the implementation prerequisites are complete, show the learner the actual tasks and ask whether to begin.

## Apply (Implementation)

With the learner’s agreement, follow `/openspec-apply-change <name>` for the selected change. Show the current task and its acceptance check, implement it, and report each completed task against the real checklist. If work is blocked, explain the blocker and keep its task open.

## Archive

Refresh status and complete applicable post-implementation artifacts, including verification evidence. Explain that archiving preserves the change record. When the learner is ready, follow `/openspec-archive-change <name>` and show the actual reported destination.

## Finish or pause

After archiving, pause and recap the chosen task, required artifacts, observed checks and reported archive location. Give the learner the next command they need. If they only want a reference, show the installed routes for exploration, creation, preparing one artifact or all prerequisites, implementation, verification and archive:

- `/openspec-explore`, `/openspec-new-change <name>`
- `/openspec-continue-change <name>`, `/openspec-ff-change <name>`
- `/openspec-apply-change <name>`, `/openspec-verify-change <name>`, `/openspec-archive-change <name>`

If the learner stops before creating a change, recap the discussion. Once a change exists, refresh its status, show its returned `changeRoot`, identify what was saved and point to the next ready artifact or implementation task. Mention any unsaved draft. When the continuation helper is unavailable, use the status and artifact instructions above.
