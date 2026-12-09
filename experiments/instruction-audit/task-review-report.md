# Active change tasks

OpenSpec 1.14.3 returned 4,935 tasks from 322 active top-level task files at `646f8bdd175eeb6d70ae7931bf122c8c55404ec1`. Every described task had a source line outside recognized Markdown fences. The receipt hashes the ordered CLI identities, descriptions, source lines and completion flags. A checked row records workflow status; it can also represent withdrawn work. [Per-file native receipt](task-review-native.tsv.gz)

## Two stale introductions

The scheduler and deadline plans still said nothing was implemented, despite established canonical scheduler inputs and deadline conversion. In particular, scheduler tasks 1.7 and 1.8 were checked **and withdrawn** to TASK-260. Removing the stale assertions and generic test guidance preserved both plans’ lines, ticket references and follow-up ownership. Apply returned identical complete JSON for all 186 task identities across both changes. The 43 earlier comment owners were untouched. [Scheduler tasks](../../openspec/changes/dual-optimized-scheduler/tasks.md) · [Deadline tasks](../../openspec/changes/work-item-deadline/tasks.md) · [Reconstructed byte ranges and outputs](task-review-native.py)

## Withdrawn scheduler work

The active scheduler checklist also carried 8,474 bytes from two withdrawn tasks. A 587-byte handoff now links the read-order change and its executable tests. All 131 native task identities, their source checkbox text and all 20 unfinished task bodies survived. Reopening either withdrawn checkbox in isolation raised the outstanding count to 21. Native show and validation agreed across the edit after excluding validation time. [Handoff](../../openspec/changes/dual-optimized-scheduler/tasks.md) · [44 original claim ranges](scheduler-withdrawal-claims.tsv)

In a disposable checkout, all four SQLite read-order cases passed. Removing the ordering clause from the work-item query still passed the three historical output assertions. The fourth case detected the missing SQL clause. Restoring it returned all four to green. The shipped index can supply the expected output incidentally, which explains why the older failure counts would mislead a worker today. [SQLite cases](../../libs/wbs/adapters/store-sqlite/src/work-item.db.test.ts) · [Successor's original observations](../../openspec/changes/work-item-read-order/verify.md)

## Semantic readings

The ledger reviews 150 whole spans across seven changes, covering 130 of 22,829 initially unknown spans. A separate path/title scan supplies leads across 179 task files. It recognizes literal JS/TS test declarations; unique basenames and matching test titles do not establish behavior, execution or whole-claim coverage. [Whole spans and limits](task-review-claims.tsv.gz) · [Reference locators](task-review-links.tsv.gz)

Substituting the wrong deadline conversion broke the weekend and before-project tests. Changing inherited precedence from minimum to maximum broke the precedence test. All three controls passed after restoration in the immutable source. Seven focused working-tree suites passed 171 tests; this working tree already contained a separate workday year repair. Three SQLite/CLI rollback tests passed, exercising an older migration introduced after capture. Hosted rollback, human calendar-policy choices and final release authorization remain separate. [Fault replay](task-review-proofs.py) · [Registry policy tests](../../tools/tool-fleet/src/registry-policy.test.ts) · [Rollback tests](../../libs/wbs/adapters/store-sqlite/src/migrate-down.db.test.ts) · [Calendar decisions](../../openspec/changes/wbs-calendar-ranges/tasks.md)

## Replay

Use Bun 1.4.4 and the installed OpenSpec 1.14.3. Omit `--check-edits` to replay the immutable plans independently of the working copies.

```sh
python3 experiments/instruction-audit/task-review-native.py --bun /path/to/bun --check-edits
python3 experiments/instruction-audit/task-review-links.py
python3 experiments/instruction-audit/task-review-proofs.py --bun /path/to/bun
```

The CLI lists one line of description per task. Matching the full output identities of all 4,935 tasks against the independent native receipt showed that 1,992 descriptions continue in the original Markdown paragraph, including 414 unfinished tasks. Those continuation lines occupy 1,141,487 bytes. For example, the pending standalone SVG export at line 1743 continues through line 1824 in the baseline Gantt marker packet. The apply result supplies the source path and line. A worker using only its JSON description would miss this detail. This measurement tracks CLI output and file content, independently of which files the trial workers opened. [Per-task byte and line map](task-description-exposure.tsv.gz) · [Replay and nested-checkbox control](task-description-exposure.mjs)
