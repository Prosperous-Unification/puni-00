# Domain glossary review

The six glossaries named by the context map and the map itself contain 1,278 initially unresolved spans at revision `646f8bdd175eeb6d70ae7931bf122c8c55404ec1`. Each has a supplemental reading keyed by its original file ID and half-open byte interval. The original annotations are preserved. [Supplemental ledger](domain-claims.tsv.gz) · [Baseline paths and blob IDs](files.tsv)

| Baseline file                                | Spans reviewed |
| -------------------------------------------- | -------------: |
| `CONTEXT.md`                                 |            944 |
| `docs/twilight-structure/CONTEXT.md`         |            214 |
| `docs/website/CONTEXT.md`                    |             61 |
| `CONTEXT-MAP.md`                             |             32 |
| `docs/infra/CONTEXT.md`                      |             12 |
| `libs/shared/adapters/ui-core-01/CONTEXT.md` |             10 |
| `docs/assistant/CONTEXT.md`                  |              5 |

`J` records a vocabulary choice or domain distinction. `M` records an observable condition. `P` identifies proposed, deferred or conditional behavior. `S` identifies a source restatement. `U` preserves an outstanding evidentiary question. Labels can coexist on a single span. Across all rows, 1,124 carry J, 556 carry M, 48 carry P, 20 carry S and 851 carry U. Of the 556 mechanical readings, 530 include U. Twenty-six have an inspected contract, source or test covering the cited point. The method and owner columns distinguish those cases. A contract locator describes a requirement and supplies no deployment receipt.

The static pass identified what each passage names and what observation could settle its additional claims. It retains technical detail without implementation evidence under U. Five definition bodies also match baseline owner text after normalizing markup, punctuation, case and whitespace. Those matches omit the emphasized term declaration and its list of discouraged synonyms. A shared spelling across contexts can still represent different things. For example, a worker in the assistant glossary has a recurring identity, while an execution worker in Twilight is an isolated process. [Assistant vocabulary](../../docs/assistant/CONTEXT.md) · [Twilight execution vocabulary](../../docs/twilight-structure/CONTEXT.md#execution)

Use the existing lookup to recover the original passage and the supplemental reading together. [Claim lookup](inspect-claims.mjs)

```sh
bun experiments/instruction-audit/inspect-claims.mjs CONTEXT.md
bun experiments/instruction-audit/inspect-claims.mjs docs/twilight-structure/CONTEXT.md
```

## Findings

- **Accepted outcome.** Dash counts a first-parent merge into `main` even when the subject names no PR. The ledger test expects PR numbers `[10, 11, null]`. Delivery acceptance separately depends on the required activity dispositions and the terminal stage of the selected floor. Both definitions now share one glossary entry. [Accounting case](../../apps/twilight-structure/twilight-dash/cli/src/ledger/accepted-outcomes.test.ts) · [Floor requirement](../../openspec/changes/twilight-control-plane/specs/twilight/control-plane/spec.md#requirement-versioned-inspectable-workflow-configuration)
- **Step code.** The current SQLite index enforces uniqueness within a project. The proposed step catalogue specifies organization-wide uniqueness. Its design choices are recorded and its implementation tasks remain open. The WBS entries now distinguish those scopes. [Current database case](../../libs/wbs/adapters/store-sqlite/src/step-code-migration.db.test.ts) · [Catalogue work](../../openspec/changes/wbs-step-catalogue/tasks.md)
- **Row line and assumed span.** An unestimated slice has a dashed, translucent bar with its own hover surface and a `no estimate` label when space permits. Its row also has an invisible pointer surface. The WBS definitions now agree with the rendered behavior. [Gantt tests](../../apps/wbs/fe-01/src/components/wbs/gantt-panel.test.tsx)
- **Scheduling divergence.** The live WBS scheduling requirement still assigns two workdays to an unestimated slice. The active delta requires zero schedule time, and the scheduler regression exercises a zero-duration unestimated successor. The ledger retains the conflict. Deciding whether to archive the delta or change the scheduler is a separate product decision. [Live requirement](../../openspec/specs/wbs-domain/spec.md#requirement-an-unestimated-slice-takes-an-assumed-duration-in-the-schedule) · [Active delta](../../openspec/changes/unestimated-steps-take-no-schedule-time/specs/wbs-domain/spec.md) · [Scheduler test](../../libs/wbs/domain/domain/src/schedule-weighted.test.ts)

## Definition length

The documents CLI now checks the two-sentence bound for canonical bold term entries in all six mapped glossaries. It counts English sentence segments across ordinary Markdown paragraphs and stops at alias lists, examples, headings and the next entry. Short citation labels and inline code contribute no sentence punctuation. Two historical heading-only terms remain outside the declaration parser. Definition quality still needs review. [Checker](../../tools/tool-devsync/src/glossary.ts) · [CLI regression](../../tools/tool-devsync/src/current-documents.test.ts)

We revised 57 entries and retained their names and aliases. The documentation CLI used to accept a third sentence in a later paragraph. The new CLI rejects it while accepting decimal values, a code span, a citation and an alias list. An untracked glossary named by the context map was already refused by the existing checks. Nine WBS suites passed 162 cases and 1,426 assertions, with five additional passing claim-read cases. Separate domain and solver runs passed 108 and 23 cases. The assumed-duration definition now cites the active drawing-only correction, and the input-hash entry links to the canonicalizer as its field list had changed. Each is a correction to a specific term. [24 earlier entries](glossary-early-owners.tsv) · [33 later entries](glossary-late-owners.tsv.gz)
