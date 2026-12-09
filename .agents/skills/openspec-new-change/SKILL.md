---
name: openspec-new-change
description: Start a change and show its first artifact template.
allowed-tools: Bash(openspec:*)
license: MIT
compatibility: Requires openspec CLI.
metadata:
  author: openspec
  version: '1.0'
  generatedBy: '1.12.0'
---

Start a new change using the experimental artifact-driven approach.

**Store selection:** For a named store or work in a registered standalone OpenSpec repo, find its ID with `openspec store list --json`. Keep the same `--store <id>` on every command whose `--help` lists it, including unscoped examples and printed follow-ups. Omit it on other commands. Without a selected store, use the nearest local `openspec/` root.

Take the change name from the request or derive a kebab-case name from the user's description. Ask what they want to build if the outcome is unclear. When asked to choose a workflow, offer the options from `openspec schemas --json`.

1. Run `openspec new change "<name>"`, adding `--schema <name>` only for an explicitly selected schema. If the name is invalid, ask for a valid one. If it already exists, offer `/openspec-continue-change <name>`.
2. Run `openspec status --change "<name>" --json`. Use the location, schema, progress and artifact sequence it reports. Request the first artifact's instructions using the OpenSpec command named in `nextSteps`.
3. Present the change, its location, the workflow sequence and the first artifact template. Wait for direction before drafting it. The user can resume with `/openspec-continue-change <name>`.
