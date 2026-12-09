# 110.6 Retire the upstream sync machinery now that WBS is detached

The September batch retired the upstream sync and derived README coverage from the tracked application, library and tool paths. The handoff tests compare the reader's selection with an independent inventory and exercise an unmerged index. [Batch results](RESULTS.md#what-landed) · [Document reader](../../../../tools/tool-devsync/src/current-documents.ts) · [Handoff tests](../../../../tools/tool-devsync/src/repo-namespacing-handoff.test.ts)

### 3.5 The digest: a real guard, and not this packet's to retire

The review moved a reference from a comment into executable code without changing the occurrence count. [Original fault and observations](https://github.com/Prosperous-Unification/puni-00/blob/646f8bdd175eeb6d70ae7931bf122c8c55404ec1/docs/superpowers/plans/2026-09-20-batch-2/110-6-retire-upstream-sync.md?plain=1#L131-L155) · [Follow-up tasks](../../../../openspec/changes/derive-devsync-pins/tasks.md)

### 3.7 Editing Markdown cannot move the digest

The source selector excluded Markdown when computing the digest. [Original selection rule](https://github.com/Prosperous-Unification/puni-00/blob/646f8bdd175eeb6d70ae7931bf122c8c55404ec1/docs/superpowers/plans/2026-09-20-batch-2/110-6-retire-upstream-sync.md?plain=1#L162-L170)

### 3.9 The whole file is planner-only, including when run directly

The September test invoked the wiki index checker, which wrote Git objects even when the test file ran directly. [Original reproduction](https://github.com/Prosperous-Unification/puni-00/blob/646f8bdd175eeb6d70ae7931bf122c8c55404ec1/docs/superpowers/plans/2026-09-20-batch-2/110-6-retire-upstream-sync.md?plain=1#L194-L223)
