# Active proposals and intent records

The [file catalogue](proposal-files.tsv) records 322 canonical proposals, 26 companion proposal or intent records and four excluded nested evidence files. The [claim ledger](proposal-claims.tsv.gz) locates 11,486 spans. A proposal can establish intended behavior or an oracle. Deployment, external approval, historical measurements and private working copies need independent evidence. The 3,251 U rows retain these limits.

The review used source wording and surrounding requirements, with targeted manual checks. A glossary term, ADR link or shared vocabulary provides a lead. Eighteen ranges match an entire sibling span after whitespace normalization (minimum six words and 42 characters). Even that match needs a consumer check before deletion.

The earlier step-reference phase accepts padded input and proposes code-only output. The pinned resolver accepts that input but emits the later ordinal-first format. Node identity has its own decision. The migration retirement fixture checks preservation of old columns and dual writes. The two source suites passed 19 cases. [Resolver](../../libs/wbs/domain/domain/src/step-reference.ts) · [Node identity](../../docs/adr/0031-a-step-node-is-a-pair-not-a-work-item.md) · [Migration fixture](../../libs/wbs/adapters/store-sqlite/src/retired-schema-untouched.db.test.ts)

## Native change views

The bulk-archive command could read 292 of 323 active changes with delta files. The other 31 passed validation but failed `openspec show <change> --type change --deltas-only --json`. Their proposals used alternative headings or presented the motivation and outcome as paragraphs. Putting the existing content under the headings consumed by OpenSpec restored 139 operations and 327 scenarios. Each previously readable packet kept its ordered operation and scenario identities. CI runs the converter used by the pinned command on proposals with authored delta files. Drafts without a proposal remain outside this check. [CLI receipts](proposal-view-receipts.tsv.gz) · [Regression](../../tools/tool-devsync/src/projected-spec-links.test.ts)

Native intent instructions now carry a 578-byte proposal template under Lean, down from 1,633. The Plus proposal template fell from 1,473 to 371 bytes. Every heading and every other field of the native response matched for each schema. The headings needed by the change viewer now have a production-reader test. The trial supplied no separate quality estimate for template coaching. [Original ranges](proposal-view-ranges.tsv.gz)

## Material dropped by archive

Native validation accepted six paragraphs inside requirement operations that the archive parser discarded. Publishing four new Twilight capabilities now carries the named owning product into the Purpose field. Two Dash history notes moved to their proposal. Rebuilding all six specifications preserved each Requirements section byte for byte. The CI regression reads every active delta with the installed archive parser and fails on unapplied material inside a requirement operation. [Archive regression](../../tools/tool-devsync/src/projected-spec-links.test.ts)

## Copied authoring instructions

All 57 active proposals that repeated the 400-word cap now rely on CI. Thirty-eight lost the authoring comment, with equivalent link spellings where needed. The dependency-strip intent also records the later chip-visibility decision. Eighteen others now link concise summaries to their tests or dated scenarios. Their Why, non-goals, constraints and structured archive deltas are preserved. The toolchain proposal retains its dated interview. Native OpenSpec validated all 57 with 137 warnings. Seventeen copies incorrectly said discovery required the filename. Without a proposal, native list, status, validation and archive succeeded on the fixture. Showing the change returned the specific missing-proposal error. [Changed-intent guard](../../tools/tool-git-hooks/src/hooks/intent-cap.ts) · [Retained interview](../../openspec/changes/toolchain-2026-09/proposal.md)

The document checker found 88 links in 71 active proposals that depended on the current packet depth. A native archive copied the old link bytes unchanged and broke the link to an external test. A rooted external link and a relative link to a sibling both survived the move. The checker now resolves active proposals’ Markdown links, checks heading targets and catches either spelling that would strand a link after archiving. The eight overlength intents touched by these repairs now meet the CI cap. The scaffold’s legacy schema has a proposal without an intent cap. Native validation passed for the other 53 linked proposals with 307 warnings. [Document checker and fixture](../../tools/tool-devsync/src/current-documents.test.ts) · [Per-file changes](proposal-files.tsv)

The linked examples were exercised through 101 database and toolchain tests, 90 component tests, and five Chromium cases for pointer movement, placement and the dependency picker. The browser ran against three local servers and a disposable database after seeding its development configuration. These results cover the selected cases.

```sh
bun experiments/instruction-audit/verify-inventory.mjs
bun experiments/instruction-audit/verify-proposal-edits.mjs
bun experiments/instruction-audit/inspect-claims.mjs openspec/changes/accept-padded-step-reference-aliases/proposal.md
```

The inventory verifier rejected both a missing review row and an absent baseline evidence line.
