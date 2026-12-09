# Archived OpenSpec changes and their current owners

The baseline has 664 archived Markdown files across 145 changes, with 44,405 spans. Of these, 28,542 spans across 657 files were initially unresolved. The archive also has 39 metadata and two plain-text files. [File origins](archive-origin-files.tsv.gz) · [Span origins and equivalents](archive-origin-spans.tsv.gz) · [Totals](archive-origin-summary.json)

## What actually reads the archive

In an OpenSpec 1.14.3 fixture, archiving moved the capability to the live specs and removed the change from the active list. Explicit archive validation accepted the completed checklist, then rejected a removed checkmark. [Pinned OpenSpec dependency](../../package.json) · [Executable reproduction](archive-origins.py)

Burokrat ignored archived deltas and refused conflicting active copies. The wiki requires links to archived module proposals. The retired-roots checker recognizes their former locations. [Specification selector](../../apps/twilight-structure/twilight-burokrat/cli/src/rules/spec-sources.ts) · [Positive and negative CLI cases](../../apps/twilight-structure/twilight-burokrat/cli/src/rules/specifications.test.ts) · [Archive index consumer](../../apps/twilight-structure/twilight-burokrat/cli/src/indexes/check-indexes.ts) · [Retired paths](../../tools/tool-devsync/src/retired-roots.test.ts)

## Historical provenance

| Predecessor  | Files | Exact U spans | U without match |
| ------------ | ----: | ------------: | --------------: |
| Same blob    |   612 |        22,663 |               0 |
| Changed blob |    37 |         3,697 |             267 |
| Unlocated    |    15 |             0 |           1,915 |
| Total        |   664 |        26,360 |           2,182 |

Of the 612 identical blobs, 608 kept the corresponding relative path. Four matched a uniquely deleted active file of the same role. For changed files, a match required aligned unchanged lines or a unique fragment of at least 40 bytes in the same predecessor. No nonarchive file at baseline was a full-blob twin. Some squashed introductions and restorations lacked a locatable predecessor.

Among the initial U spans, 2,749 start on retired checkboxes, 1,441 fall within historical normative passages, 25 already had receipts and 24,327 are other historical prose. These labels establish what the archive records. They leave past execution unverified.

## Equivalence with current material

- 213 archived U spans matched a current passage in the same capability at the same relative offsets, with identical requirement and scenario context. Removed or renamed requirements, fences and comment-only headings were excluded. Only 40 had a reviewed current owner and resolvable source line (36 M, three R, one J). The other 173 inherited no classification.
- 394 spans matched current like-named artifact templates with at least 24 bytes and four words. Only 71 had a matching archived schema declaration. The other 323 could be coincidental.
- 28,502 U spans received no current semantic classification. Provenance, templates and the 25 earlier receipts overlap.

## Removing the generated instruction from current specifications

A synthetic archive reproduced the generated “Update Purpose after archive” directive and its strict warning. Six live specs replaced it with a one-sentence purpose. Each requirement and scenario stayed byte-identical, all six passed default validation and the current main-spec tree had zero remaining instances. [Dev deploy](../../openspec/specs/dev-deploy/spec.md) · [Working-plan snapshot](../../openspec/specs/live-plan-snapshot/spec.md) · [Plan command registry](../../openspec/specs/plan-command-registry/spec.md) · [Plan import](../../openspec/specs/plan-import/spec.md) · [Saved plans](../../openspec/specs/saved-plans/spec.md) · [Scheduler optimization](../../openspec/specs/scheduler-optimization/spec.md)

The six originally failed strict validation on the placeholder. Dev deploy and live-plan snapshot now pass strict. Four retain unrelated long-requirement warnings (strict exit 1).

## Replay

Run `python3 experiments/instruction-audit/archive-origins.py /tmp/archive-origin-replay --check-purposes` and compare the three generated ledgers/summaries. It needs the pinned Git history, inventory and owner decisions. The optional CLI probe uses the installed dependency and a disposable fixture. The targeted Burokrat test passed 18 assertions and Prettier accepted the six edits.
