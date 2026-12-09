## Why

Round 5 of the WBS UI review (2026-10-16, main `3e06eb5a4`) left five findings on the plan toolbar and the Saved plans panel:

- F-100 (S2): after a second save or a delete, with no edit to the plan, the comparison said "This plan has changed since the comparison below was made." The panel compared the shelf's rows by identity, and the shelf re-reads on every `saved_plans_changed`.
- F-103: a named saved plan's meta line was cut mid-clause (`with it…`) at the panel's own width, with nothing to read it whole.
- F-104: Views and Saved plans have one anatomy but two rules: Views' Save was off while the name was empty, Saved plans' Save saved under a time name.
- F-106 and F-127: the Export / Import menu stayed open after every one-shot item: behind the Import with AI dialog, and after a copy or a download.
- F-099: the toolbar's end group was reported split at 960 px with the menu open.

## What Changes

Invalidate a comparison when a side changes or the shelf reconnects. Identify a deleted side. Wrap metadata between complete clauses. Allow unnamed saves, Enter to save in Views and same-name replacement. One-shot export/import actions close the menu and restore focus to its summary, including after Import with AI closes. The Mermaid lanes setting keeps the menu open. F-099 did not reproduce. Exercise the toolbar at 960 × 600 and with its menu open at widths of 960 and 1024. [Toolbar tests](/apps/wbs/fe-01/e2e/toolbar-panels.spec.ts)

## Non-goals

- The Views Save button's variant (outline, not primary) and the Saved plans name truncation.
- Comparing two saved plans' contents, which cannot change.
