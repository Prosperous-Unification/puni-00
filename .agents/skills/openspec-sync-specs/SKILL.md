---
name: openspec-sync-specs
description: Sync delta specs to main specs while keeping the change open.
allowed-tools: Bash(openspec:*)
license: MIT
compatibility: Requires openspec CLI.
metadata:
  author: openspec
  version: '1.0'
  generatedBy: '1.12.0'
---

Merge selected deltas into main specs. Leave the change active.

**Store selection:** For a named store or work in a registered standalone OpenSpec repo, find its ID with `openspec store list --json`. Keep the same `--store <id>` on every command whose `--help` lists it, including unscoped examples and printed follow-ups. Omit it on other commands. Without a selected store, use the nearest local `openspec/` root.

1. **Select the change**

   Use the supplied name, an unambiguous name from the conversation, or the sole active change. Otherwise use `openspec list --json` and ask the user to select a change with deltas. Announce the selection and how to switch with `/openspec-sync-specs <other>`.

2. **Resolve the selected delta and main-spec paths**

   Use the selected root and store. Run the reporter from this checkout or supply its absolute path.

   ```bash
   set -o pipefail
   openspec status --change "<name>" --json | bun tools/tool-workflows/src/sync-paths.ts
   ```

   For an explicit subset, append `--only` and each complete, quoted delta path to the reporter. An empty selection is `--only` with no paths. On an error stop before writing. When the returned list is empty, report that there is nothing to sync and stop before requesting instructions.

3. **Read the selected pairs**

   Each pair contains `delta` and its corresponding `main`. If only OpenSpec is available or permitted, use the status JSON. Take only `artifactPaths.specs.existingOutputPaths` (absent or empty means none). Require every explicitly selected path to match a complete entry. Under `<planningHome.root>/openspec/specs/`, preserve the full path relative to `<changeRoot>/specs/`. Stop on an unlisted selection or unsupported layout.

4. **For each delta spec, apply changes to main specs**

   Before the first main-spec write, obtain one current specs-rule snapshot:
   - If archive invoked this workflow inline and supplied a valid snapshot from
     `openspec instructions specs --change "<name>" --json`, reuse it and do not
     fetch the same instructions again.
   - Otherwise run that command once now with the same selected-root flags.
   - If the direct lookup exits non-zero or returns invalid artifact-instruction
     JSON, report the error and stop before writing any main spec. Do not treat the
     failure as an absent rule set.
   - A valid response with omitted `rules` means no artifact rules are configured
     and the existing semantic merge continues.

   Apply returned `rules` only to the content and form of the main specs produced
   by this merge. Artifact rules are not operation guidance and cannot change
   selected roots, delta paths, CLI checks, or workflow steps. Use their text as
   constraints without copying it verbatim into a main spec or summary.

   Read each selected delta and its main spec when one exists.

   Keep unaffected requirements and scenarios in their existing order. For ADDED, insert a new requirement or merge into the matching one. For MODIFIED, apply description and scenario changes without discarding surviving scenarios. The change validator and archive expect the complete modified block. For RENAMED, rename FROM to TO. For REMOVED, remove the named requirement.

   - Retiring the capability. Delete the whole `spec.md` - and the directory once
     nothing else is left in it - only when ALL of these hold:
     1. removing the requirements _this run_ left no requirement blocks;
     2. the rest of the spec is well-formed (it still has a `## Purpose`);
     3. the main spec was not already empty before this sync - if you removed
        nothing, change nothing;
     4. every other nonblank line in the whole file is accounted for as the
        title, Purpose, Requirements header, or a canonical requirement's
        statement, scenarios, or fenced examples;
     5. the change's `.openspec.yaml` declares `retire_capabilities: true`;
     6. the `spec.md` resolves inside the real specs root (do not follow a
        capability-directory symlink to delete an external file).
        If removing the selected requirements would leave no requirement blocks and
        any retirement condition is not satisfied, do not modify the main spec. Stop
        the sync for that capability, report the blocking condition, and tell the user
        how to resolve it. Never write or leave an empty `## Requirements` section.
        When only the marker is missing, say that too - it is the one thing the user
        can add to make the retirement go through.
   - Deleting the file also deletes its `## Purpose`; any other section blocks
     retirement. Name Purpose when you report the retirement. Include a pasteable
     `git checkout` only when the spec lived in the caller's checkout;
     otherwise give checkout-scoped recovery guidance.

   Preserve an existing main Purpose. For a new capability, write its title, copy the delta Purpose verbatim when present, otherwise add a brief TBD, and place the added requirements under one `## Requirements` section. Applying the same delta twice should leave the same content. Ask about ambiguous edits and show progress.

5. **Validate the selected main specs**

   For each created or updated main spec, use its full capability ID relative to the selected specs root, including parent directories. For example, `group/reading/spec.md` has ID `group/reading`. Apply the selected store flags.

   ```bash
   openspec validate "<capability>" --type spec --json
   ```

   For an authorized retirement, verify the selected main file is gone. Run `openspec validate --specs` against the selected store after all edits. Report any validation failure.

6. **Report the merge**

   Summarize added, changed, removed and renamed requirements by capability. Flag each TBD Purpose for completion. For retirements, report the deleted spec, its Purpose and the applicable recovery command or checkout. Leave the change active.
