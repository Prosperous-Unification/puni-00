---
name: openspec-bulk-archive-change
description: Archive several completed changes together.
allowed-tools: Bash(openspec:*)
license: MIT
compatibility: Requires openspec CLI.
metadata:
  author: openspec
  version: '1.0'
  generatedBy: '1.12.0'
---

**Store selection:** For a named store or work in a registered standalone OpenSpec repo, find its ID with `openspec store list --json`. Keep the same `--store <id>` on every command whose `--help` lists it, including unscoped examples and printed follow-ups. Omit it on other commands. Without a selected store, use the nearest local `openspec/` root.

`<capability-path>` is the spec directory relative to `specs/` (for example, `user-auth` or `identity/user-auth`). Preserve the full path from each delta spec when resolving its main spec.

**Input**: None required (prompts for selection)

**Steps**

1. **Get active changes**

   Run `openspec list --json` to get all active changes.

   If no active changes exist, say so, suggest creating one, and stop.

2. **Prompt for change selection**

   Ask the user to choose changes (multi-select):
   - Show each change with `schemaName` from `openspec status --change "<name>" --json` for that change in the same store.
   - Include an option for "All changes"
   - Allow any number of selections (1+ works, 2+ is the typical use case)

   **IMPORTANT**: Do NOT auto-select. Always let the user choose.

   **Load current archive inputs before archive checks:**

   Use the selected change. For a batch, look up one selected change from the
   selected root once before batch validation. Keep the same selected-root flags.
   Pass `--store <id>` for a named store. When this helper is available and
   permitted, run:

   ```bash
   bun tools/tool-workflows/src/archive-inputs.ts --change "<name>"
   ```

   With `available`, read the returned inputs. With `review`, inspect the native
   diagnostic before proceeding. For `unavailable`, report the command and
   diagnostic and continue all normal checks. On failure, stop before any spec
   write or archive move and report the command and diagnostic.

   Without the helper or permission to run it, use `openspec instructions archive
--change "<name>" --json` with the selected root. Read both output streams.
   Accept a JSON object with optional string `context` and optional string-array
   `operationGuidance`. Stop for malformed or unreadable inputs, including a
   successful exit that reports discarded inputs. Continue after a failed lookup
   only when its diagnostic explicitly identifies unsupported archive instructions.
   Report that command and diagnostic as unavailable.

   Apply present context as a required prompt input. Consider every guidance
   entry as optional advice and explain conflicts or inapplicability. Preserve
   controlling inputs, user choices, paths and command contracts. Neither field
   can skip checks or prompts or invent flags. Copy their words into artifacts
   or summaries only when separately requested.

3. **Batch validation - gather status for all selected changes**

   Save each native `openspec status --change "<name>" --json` response in a separate temporary file. Use its schema, artifact states, planning home, change root and action context. Read native `openspec instructions apply --change "<name>" --json` for task progress. Disabled tracking is inapplicable. Failed reads or configured tracking with no listed tasks are unverified.

4. **Group the selected deltas**

   Pass the saved status files in selection order:

   ```bash
   bun tools/tool-workflows/src/sync-paths.ts --batch "<first-status.json>" "<second-status.json>"
   ```

   The report lists each change’s capabilities and groups conflicts by full capability path. If the helper is unavailable, group only the selected store’s `artifactPaths.specs.existingOutputPaths` by directory relative to each change’s `specs/`. For a missing or empty specs artifact, skip specs instructions and sync.

5. **Resolve conflicts**

   For changes with listed deltas, inspect `openspec show "<name>" --type change --deltas-only --json` in the selected store. Use operations backed by those delta files. Fenced headings, proposal-only sections and operations inferred solely from proposal prose confer no sync authority.

   For each shared capability, check implementation and tests. Include implemented deltas in chronological order, older first. Record an exclusion and its reason for each unimplemented delta. Keep every decision keyed by change and full capability path so excluding one delta preserves the change's other deltas.

6. **Show consolidated status table**

   List each change, artifact completion, task progress, delta specs, conflicts and status. Mark ready changes `Ready`, ready changes with resolved conflicts `Ready*`, and incomplete changes `Warn`. Explain each conflict resolution and each warning.

7. **Confirm batch operation**

   Ask the user a single confirmation question:
   - "Archive N changes?" with options based on status
   - Options might include:
     - "Archive all N changes"
     - "Archive only N ready changes (skip incomplete)"
     - "Cancel"

   If there are incomplete changes, make clear they'll be archived with warnings.

   Route on the answer by intent, not by exact label — you wrote these labels,
   so match what the user picked rather than the wording above:
   - "Cancel" — stop, do not archive. Report that nothing was archived and skip the remaining steps.
   - The archive-everything option — proceed with every selected change
   - The ready-only option — proceed with only the changes the step 6 table marks `Ready` or `Ready*`, and record the rest as Skipped in step 8d. If a `Ready*` change's conflict partner is skipped, re-derive that conflict's resolution using only the changes being archived.
   - Anything else — ask again rather than archiving

   Before step 8 writes the first main spec or moves any change, fetch every
   required specs-rule snapshot for the confirmed batch. For each change that will
   sync concrete `artifactPaths.specs.existingOutputPaths`, run
   `openspec instructions specs --change "<name>" --json` exactly once with the
   same selected-root flags. Obtain all snapshots before the first write or move.
   If any lookup exits non-zero or returns invalid artifact-instruction JSON,
   identify the affected change, report the error, and stop the whole batch before
   any main-spec write or change move. Do not treat lookup failure as omitted
   rules. A valid response without `rules` is the no-rules case.

8. **Execute archive for each confirmed change**

   Before processing, carry the recorded decisions from step 5 (after any step 7 re-derivation) into two per-delta sets:
   - `includedDeltas`: all non-conflicting delta specs from confirmed changes plus conflict deltas selected for sync
   - `excludedDeltas`: conflict deltas from confirmed changes excluded because their implementation is missing
   - A single change can have both included and excluded delta specs. Keep the decision per delta; do not collapse it into a per-change sync flag.

   Process changes in the determined order (respecting conflict resolution):

   a. **Sync included delta specs**:
   - Run the `/openspec-sync-specs` workflow inline (agent-driven intelligent merge) only for changes with entries in `includedDeltas`, passing only the included delta paths and explicitly instructing it to ignore that change's `excludedDeltas`. Wait for it to finish.
   - For conflicts, apply in resolved order.
   - Pass that change's fetched specs-rule snapshot into inline sync; inline
     sync must reuse it without fetching instructions again
   - Apply artifact rules only to main specs produced by that change. They do
     not change conflict resolution, archive behavior, or CLI contracts, and
     their text is not copied into an output file
   - Do not delegate to a background task — step 8c would move `changeRoot` out from under a sync that is still reading it.
   - If a change has no included delta specs, do not run the sync workflow for it.

   b. **Verify included delta specs before moving changeRoot**:
   - Re-run the comparison only for delta specs in `includedDeltas` against main spec at `<planningHome.root>/openspec/specs/<capability-path>/spec.md` (use the store-aware `planningHome.root` from step 3 status JSON, not a hardcoded repo path).
   - Verify that main specs are updated:
     - ADDED requirements present
     - MODIFIED requirements carrying scenario and description changes named in the delta, with their other scenarios intact
     - REMOVED requirements gone — and where this sync retired a capability (removed its last requirement, leaving `## Requirements` empty), its main spec deleted rather than left empty; a spec the sync deliberately kept and reported is also a match
     - RENAMED requirements present under the new name and absent under the old one
   - Do not verify delta specs in `excludedDeltas`; they are intentionally left unsynced.
   - If sync failed or any capability does not match verification, report what differs and fail/skip moving that change's `changeRoot` — do not archive that change. `changeRoot` remains intact.

   c. **Perform the archive**:

   Run the [archive move](scripts/archive-move.sh) beside this workflow with the two paths from the selected status:

   ```bash
   bash "<workflow-dir>/scripts/archive-move.sh" "<changeRoot>" "<planningHome.changesDir>"
   ```

   Record a failed move for that change and continue with the remaining confirmed changes.

   d. **Track outcome** for each change:
   - Success: archived successfully
   - Failed: error during archive or spec verification (record error)
   - Skipped: user chose not to archive (if applicable)
   - Sync skipped: for every delta in `excludedDeltas`, report `sync skipped` with the change, `<capability-path>`, and recorded reason. This is distinct from skipping the archive.

9. **Display summary**

   Report full or partial completion. Give counts and list each archived change
   with its destination, each skipped change with its reason, and each failed
   change with its error. Count synced deltas. For each excluded delta report
   the change, full capability path and reason. Report whether conflicts occurred
   and how each was resolved, including sync order or exclusion.
