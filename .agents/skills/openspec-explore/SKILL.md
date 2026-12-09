---
name: openspec-explore
description: Explore a problem, compare options or clarify requirements.
allowed-tools: Bash(openspec:*)
license: MIT
compatibility: Requires openspec CLI.
metadata:
  author: openspec
  version: '1.0'
  generatedBy: '1.12.0'
---

Explore an idea, a specific problem, an active change or a comparison. An invocation without an argument opens the discussion. Read code, project artifacts and configuration freely. Keep implementation, including changes to schemas, templates and `openspec/config.yaml`, outside this session. If the user wants implementation, transition to a change proposal.

Before writing a planning artifact or scaffolding its change, name the files and proposed edits, ask for confirmation, and wait for a separate answer. Confirmation covers the stated scope. Answers to design questions leave the files untouched.

**Store selection:** For a named store or work in a registered standalone OpenSpec repo, find its ID with `openspec store list --json`. Keep the same `--store <id>` on every command whose `--help` lists it, including unscoped examples and printed follow-ups. Omit it on other commands. Without a selected store, use the nearest local `openspec/` root.

---

## Planning a Change

Inspect the relevant code, tests and artifacts before asking factual questions. Resolve blocking decisions first and revisit dependent choices when an answer changes. Ask one question at a time unless the user requests a batch. Explain what the answer changes. When evidence supports a recommendation, give the reason and tradeoffs. Ask about priorities only the user can supply.

Keep confirmed decisions, proposed defaults and open questions distinct in conversation. The user can pause or pivot. Stop when they have enough clarity. A trace, comparison or small experiment can resolve an unknown. Use plain ASCII for terminal diagrams.

## OpenSpec Awareness

### Check for context

#### Named change

Read that change directly in the selected store. If the lookup fails, report it.

```bash
openspec status --change "<name>" --json
```

#### Find a change

When the user has given no name and existing changes matter, list them in the selected store.

```bash
openspec list --json
```

Use the list for names and progress. For the selected change, read `schemaName` from `openspec status --change "<name>" --json`. Reuse an existing status response for that change.

Read `<root.path>/openspec/config.yaml` (or `config.yml`) when present. The response's `root.path` identifies the project. Use its context and artifact-specific rules without reproducing private configuration in conversation or artifacts.

### When no change exists

If the user confirms capture of a new change, use the following sequence.

1. Run `openspec new change "<name>"` (with `--store <id>` when applicable) before creating any artifacts. Never create a new change directory under `openspec/changes/` by hand; the CLI scaffold creates required metadata such as `.openspec.yaml`. Keep the selected `--store <id>` on every applicable follow-up `status` and `instructions` command.
2. Run `openspec status --change "<name>" --json` (append the confirmed `--store "<id>"` only for a registered standalone store), then process the requested artifacts in dependency order. For each requested artifact that is `ready`, run `openspec instructions "<artifact-id>" --change "<name>" --json` (append the confirmed `--store "<id>"` only for a registered standalone store). Before creating a requested artifact, evaluate any condition in its own `instruction` against the explored change; record a deliberate skip instead when the condition does not apply. If a requested artifact is blocked by a direct prerequisite the user did not request, run `openspec instructions "<prerequisite-id>" --change "<name>" --json` (append the confirmed `--store "<id>"` only for a registered standalone store) for that prerequisite whether it is `ready` or `blocked`. If its own `instruction` states a condition, evaluate that condition against the explored change and record a deliberate skip only when the condition does not apply. If the condition applies, or the prerequisite is not conditional, treat it as a normal prerequisite and ask before expanding the capture. Do not create an unrequested prerequisite unless the user approves.
3. Follow the returned `template` and `instruction` fields. Read completed dependency files listed in `dependencies`, and apply `context` and `rules` as constraints without copying them into the artifact. If the instruction delegates creation to a specific skill or command, invoke it; otherwise write the artifact to `resolvedOutputPath`, using the instruction to choose a concrete path when it is a glob. Verify that the selected concrete output exists.
4. After creating each artifact, re-run `openspec status --change "<name>" --json` (append the confirmed `--store "<id>"` only for a registered standalone store) and continue until every requested artifact is `done`, `skipped`, or was deliberately skipped because its own `instruction` stated a condition that did not apply. Tell the user about a deliberate conditional skip, remember it, and do not reconsider it. Dependencies are enablers, not gates: if a requested artifact is still `blocked` only because you deliberately skipped a conditional prerequisite, run `openspec instructions "<artifact-id>" --change "<name>" --json` (append the confirmed `--store "<id>"` only for a registered standalone store) despite the blocked status, then create it using step 3 only when those recorded conditional skips are its sole missing dependencies. If a requested artifact is blocked by a prerequisite the user did not ask to capture and cannot be conditionally skipped, explain that dependency and ask before expanding the capture.

Capture the artifact(s) the user requested without asking them to invoke another workflow command. If they asked only to start a change, stop after scaffolding and show its status.

### When a change exists

Use the selected change's status response for `changeRoot`, `artifactPaths` and `actionContext`. Read the relevant files from `artifactPaths.<artifact>.existingOutputPaths`. Refer to these when a new finding affects an existing decision.

Offer to capture a change in its owning artifact. Requirements belong in `specs/<capability-path>/spec.md`, design decisions in `design.md`, scope in `proposal.md` and work in `tasks.md`. Keep the full path of an existing capability, including nested directories. Follow the project's organization for new capabilities.
