# Instruction inventory

At `646f8bdd175eeb6d70ae7931bf122c8c55404ec1`, 6,619 Markdown and plain-text paths occupy 82,710,581 bytes. The inventory segments 6,638 files, including skill configuration, workflow schemas, policy inputs and the website product prompt. The remaining tree has path and byte coverage only, including 3,345 logs. Cursor has no repository rules. Generated skills, commands and symlink aliases have separate rows because clients can load them independently. Stored bytes measure potential exposure. The trial records what workers actually received. [Population counts](inventory-summary.json) · [Trial and exposure](README.md)

## Looking up a claim

[File ledger](files.tsv) identifies the snapshot, path, mode, blob, bytes, symlink target and span count. The published inventory is rebuilt from the frozen Git tree. Workspace-only inputs, ignored files, private companion repos and external skills are outside this export.

[Claim ledger](claims.tsv.gz) keys are file ID and half-open UTF-8 byte range. Lines are inclusive and start at one. Run the inspector to see the actual wording, matched owners and focused reviews, including multiple statements on one line.

```sh
bun experiments/instruction-audit/inspect-claims.mjs AGENTS.md
bun experiments/instruction-audit/inspect-claims.mjs .agents/skills/grilling/SKILL.md
```

The 875,246 baseline spans are lookup units. Wrapping, punctuation, tables and lists can merge or split claims. The initial labels mean exact source-line match (R), possible mechanical check (M), possible judgment (J), unresolved (U) and ancillary (X). A test name, heading or example can still carry policy. Any deletion needs evidence for the entire claim and its consumers. The frozen counts remain available alongside subsequent decisions. [Counts and segmentation](inventory-summary.json) · [Root](root-claims.tsv) · [Index](index-claims.tsv) · [Skills and generated variants](skill-span-review.md)

The inspector reports complete identical source blobs in `identicalSourcePaths`. It verifies the historical commit, path and blob before reporting `historicalSource`. Equal bytes establish provenance, including 53 same-tree and 29 earlier-tree copies. A dated capture may still matter as evidence. [Historical copies](historical-source-copies.tsv)

A byte comparison also identified 64 source excerpts in 20 records and documents. The verifier reads both paths at the frozen commit and checks the stored offsets and digest. Executing a historical example requires separate evidence. [Source excerpts](source-excerpts.tsv) · [Verifier](source-excerpts.py)

The SQLite `pending_claims` view returns the exact wording and locations of the initially unresolved ranges outside the supplemental passes. The builder checks per-file row counts against the published ranking. Flipping a single membership bit failed the independent coverage replay. [Membership verifier](review-coverage.mjs) · [Remaining counts by file](pending-by-file.tsv.gz)

## Links in active change documents

Of 612 repaired destinations, 493 name repository files outside the change tree and 119 name files in another change. In the latter case the target can still move when its own change is archived. The ledger maps 535 literal destinations back to exact byte ranges in the original inventory. Others were added or rewritten during the audit. These are partial readings of a link, independent of what the surrounding prose claims. The CI fixture reproduced fifteen false passes across five document types. It also exercises a fenced example, a sibling file, another change and a fragment on a reference definition. [Link ledger](packet-links.tsv.gz) · [CI fixture](../../tools/tool-devsync/src/current-documents.test.ts) · [Native archive test](../../tools/tool-workflows/src/cli.integration.test.ts)

## Reproduction

```sh
bun experiments/instruction-audit/inventory.mjs /tmp/puni-audit-rebuild
bun experiments/instruction-audit/verify-inventory.mjs /tmp/puni-audit-rebuild
```

The rebuild uses only Git objects and the reviews beside the verifier. Its second positional argument selects another review directory for mutation tests. The baseline build reproduced all three published inventory artifacts byte-for-byte. Removing the first root span while decrementing the file count failed with `AGENTS.md uncovered content 0 15`. Arbitrary comments, strings in production code and opaque payloads received no semantic audit.

## Reviewed design guidance

The core and SaaS UI guides retain headings used by the UI catalogue and decisions on typography, contrast, actions and labels. Source owns token values, parts and exports. Removing the public `CardTitle` and `FIELD_LABEL_CLASS` exports and overriding both palettes still passed the six old prose checks. The replacement checks caught the missing exports and both overrides. The restored packages passed 36 tests. [Core guide](../../libs/shared/adapters/ui-core-01/DESIGN.md) · [SaaS guide](../../libs/shared/adapters/ui-saas-01/DESIGN.md)

All 173 original core and SaaS guide ranges have claim decisions. The old palette suite accepted a theme wrapped entirely in `@media print`. Local Chromium found no background token on screen in either palette, and found both under print emulation. The revised CSS reader rejected the print-only theme. A nested brand override also passed the former guard. The colour regression now pins all forty light and dark assignments from the historical WBS stylesheet. Changing the light card to magenta and the dark accent to lime passed the old suite and each failed the new check. Which colour best serves a product remains a design judgment. [Guide claim decisions](ui-guide-claims.tsv) · [Palette checks](../../libs/shared/adapters/ui-saas-01/src/theme.test.ts)

The WBS measures guide now distinguishes time, ordinary writable measures and derived agent minutes. The original wording also generalized one historical reader failure to several rollback cases. The revised guide links the separate recovery paths, including the non-default budget factor. Removing the derived-fact guard or three-point capability check in an isolated checkout failed the corresponding domain test. Eleven scoped domain, mounted HTTP and SQLite suites passed all 96 tests. Four migration and saved-reader suites passed another 42 tests. [45 span decisions](budget-guide-claims.tsv) · [Operator guide](../../docs/wbs/measures-and-budgets.md)

## Canonical route-design history

The route-auth design preserves four iterations. Git confirms the early two-binder fixture at `9e6ae5c5`, version-4 preflight at `f89ebf560`, 44 emitter lines and 23 guard calls. Version 2 pointed to line 12 for `AuthenticatedUser`, which was at 46. Two later session-header restatements were removed. The endpoint and shape suites passed ten tests. Historical remote runs and framework measurements remain unverified. [All 375 dispositions](route-design-claims.tsv) · [Response tests](../../apps/wbs/be-01/src/controller/auth-password-endpoints.test.ts)

## What the 5,394 exact source-line matches mean

All 3,129 Markdown matches occur in code blocks, 866 matching more than one implementation file. The remaining matches are in plain-text captures and the website prompt source. Each row gives context and the number of candidate owners. Removing a row failed verification. [Matches](source-line-context.tsv.gz) · [Reconstruction](source-line-context.mjs)

## Complete fenced source copies

The [97 complete matches](fence-dispositions.tsv) require a contiguous source body with relative indentation and internal blanks intact. Two design excerpts became links. The conversation DDL now points to the migration and rollback. The first edit pinned the scaffold formatter settings because the bootstrap plan requested verbatim settings. Its completed task sections were subsequently removed from the active plan. [Task-by-task replay](scaffold-plan.py) Together they saved 2,184 bytes. The initial pass set aside 95 dated plans, copy/proof instructions or pasteable operator settings. A follow-up replaced ten entire byte-identical source files across seven dated plans with owner links and their immutable original Git blobs, saving another 21,313 bytes. Three whole-file listings remain in positional shell fixtures that extract them. The verifier reconstructs both packet versions and every replaced listing. Substituting a wrong blob in the revised packet or its receipt separately failed replay. Four linked frontend suites passed 15 tests, and the domain ownership suite passed both tests. [Rehearsed listings](plan-source-listings.tsv) · [Exact reconstruction](plan-source-listings.py) Both OpenSpec changes passed ordinary validation and retained the baseline strict-mode warnings. The migration forward/rollback test passed. [CommonMark scanner](fenced-sources.mjs)

## Live OpenSpec contracts

The 20 live specs have 1,595 spans. The focused reviews treat prospective oracles, inspected tests and observed behavior separately. An assertion about every previously persisted production row lacks local evidence. Deleting the authentication review row failed at `17171:30:172`. [Live outcomes and limits](live-contract-review.md) · [Exact original U ranges](live-contract-claims.tsv)

The September decision reversed August’s Gantt assumption. Placed slices stay visible in both Detail states and the opening default follows each plan. The requirement title survives because deltas address it by name. A mismatched scenario key failed full validation. Reintroducing the old panel filter made the mounted Detail-off case lose the unestimated slice. All 11 selected cases passed on restoration. A separate three-status change still has archive prerequisites. [Decision](../../openspec/changes/detail-keeps-unestimated/proposal.md) · [Opening default](../../openspec/changes/ui-review-gantt-detail/proposal.md) · [Archive prerequisites](../../openspec/changes/add-work-item-statuses/verify.md)

Seven infrastructure guides link the November registry-staging notice to its operations owner, saving 3,003 bytes. Both Kubernetes schema-4 distinctions remain. Four local enrollment and managed-copy tests passed across the normal APIs, including missing, unreadable and malformed catalogs. The operator’s attended activation decision remains explicit. [Eight baseline passages and owners](registry-staging.tsv) · [Managed copy](../../tools/tool-fleet/src/platform-registry.test.ts) · [Selection](../../tools/tool-fleet/src/registry-selection.test.ts)

## Architecture decision records

The [78 decisions](decision-records.tsv) distinguish formal status, historical references and inspected implementation. ADR 0033 describes an older space model, 0057 proposes an SDK while accepting a recovery refinement, and 0064 accepts a parser while deferring migration. All 1,394 initially U spans have locators. H marks history, P proposals and combined codes preserve mixed claims. An M can name a future check. [Paragraphs](decision-paragraphs.tsv) · [Individual readings](decision-claims.tsv)

Three ADRs lost 12,408 bytes while preserving the tag regression, unconfirmed inheritance assumption, package-boundary rationale and rejected alternatives. Injecting tag override and child type inheritance each failed its domain test. Ring fixtures exercised allowed and forbidden imports. The clean document checker passed after removing two obsolete path exemptions. In the dirty tree it refused untracked diagnostic paths. [Tag](../../docs/adr/0008-tags-accumulate-down-the-tree.md) · [Work-item type](../../docs/adr/0009-a-work-item-type-does-not-inherit-at-all.md) · [Framework-free core](../../docs/adr/0014-ports-live-in-a-framework-free-core-lib.md)

## OpenSpec authoring templates

The stand-alone schemas retain the four delta operation shapes and full-replacement rule. The CLI’s `instructions specs` returned the exact revised templates for both schemas. Lean tasks also lost a route to an absent root heading. [Authoring evidence](skill-span-review.md)

## Plans and designs

The [repetition ledger](plan-exact.tsv) groups exact CommonMark blocks and sections of at least 100 bytes across 121 baseline plans. It excludes paraphrases and the untracked December plan. Reconstruct passages using their file IDs, Git blobs and half-open ranges. Run `bun experiments/instruction-audit/plan-repetitions.mjs --verify`. Shortening a range by one byte broke its hash. [Group readings](plan-exact-readings.tsv) · [Instruction decisions](plan-instructions.tsv)

Eight routed plans lost 3,342 bytes. They now point to existing packets or the locked executable and retain task-specific approval, order and evidence. Changing the revised taxonomy link to an absent file failed the document check. Dated worker attempts, explicit copy instructions and tested historical paths were retained. A reviewer’s workstation backup note has no verified portable target. ADR 0029 still awaits formal acceptance. [Batch protocol](../../docs/superpowers/plans/2026-09-19-batch-1/README.md) · [Historical-path test](../../tools/tool-devsync/src/retired-roots.test.ts) · [Active change designs](change-design-review.md)

## Captured text, source and test output

[Named declaration matches](declaration-copies.tsv.gz) compare compiler-printed types or declarations without comments. Imports can give identical syntax different meanings, and comments can add decisions. Two edits linked the actual `WriteStamp` and gateway subscription map, saving 1,683 bytes. Removing socket deletion from `removeAll` failed the public test. OpenSpec reported identical task identities, states and progress. [Edit ranges](declaration-edits.tsv) · [Compiler comparison](declaration-copies.mjs)

Across 3,094 plain-text records, [capture decisions](text-record-files.tsv.gz) and [exact claim IDs](text-record-claims.tsv.gz) identify structured JSON fields, parsed source syntax and literal runner output. A receipt digest establishes which bytes were captured. Free-text literals, titles, comments and mixed passages still need review. Manifest witnesses use a zero-based entry index or a README line. Markdown captures can contain policy even when their hashes verify. [Capture matches](captured-markdown-spans.tsv.gz) · [Custody record](../../evidence/cross-project-dependencies-original-custody/README.md)

Run `bun experiments/instruction-audit/text-records.mjs` to rebuild or append `--verify` for comparison. Changing one capture byte failed its digest and dropping one claim ID failed ledger comparison. Historical commands were not rerun.

## Markdown verification records

[Receipt decisions](markdown-receipts.tsv.gz) distinguish checked source hashes, reachable commits and literal runner output (X) from commands and results an author reported in a table (H). Of 163,295 initially unresolved evidence/archive spans, 390 met these rules. Prospective commands, mixed policy, bare success statements and behavioral language inside test names stay open. A changed checksum withdrew its witness. Prefixing a numerical test summary with “Expected:” withdrew all four lines. Run `bun experiments/instruction-audit/markdown-receipts.mjs --verify`. [Recognition rules](markdown-receipts.mjs)

## Coverage after focused reviews

The [coverage table](review-coverage.tsv) counts whole original ranges with review evidence. A reviewed claim may remain mixed, proposed or unverified. Run `bun experiments/instruction-audit/review-coverage.mjs --paths` for the remaining population by file. Counts for distinct passes can overlap. [Calculation](review-coverage.mjs) · [Delta contracts](delta-contract-review.md) · [Domain glossary](domain-review.md)

The public WBS testing archive preserves 49 ordered case IDs. On Chrome 152.0.7977.64, its calculator displayed $15.53 at the default, gave 15 distinct serving hints and updated visible KPIs for six sliders with external page requests blocked. Changing D15 to D16, the displayed price to $0.00 or disconnecting the tail slider each failed its check. The private originals were unavailable. Historical claims of byte equality and prior browser comparisons retain their attribution. Run `CHROME_BIN=/usr/bin/google-chrome bun experiments/instruction-audit/public-calculator.mjs` to repeat the public checks. [Publication claims](public-artifact-claims.tsv) · [Browser probe](public-calculator.mjs)

CommonMark source positions identify 4,651 originally unresolved spans containing only an ordered-list numeral, 221 containing only a section label and 393 containing only the label after a numbered heading prefix. The following instruction or list content is a separate span. A fenced numeral, a version number and a mixed numeral/instruction range all receive no structural credit. [Baseline byte ranges](markdown-structure.tsv.gz) · [Parser replay and controls](markdown-structure.mjs)

A separate pass reviewed 1,677 entire evidence ranges across 346 documents, including Git ancestry, tracked references, reported commands and historical task states. Seven recorded task states differ from their status in the later baseline. Six reports now link to their original capture conventions, saving 1,397 bytes. [Evidence review](evidence-breadth.md)

The OpenSpec upgrade note now keeps the upstream review decision and the distinction between skill and command forms. Its current maintenance section links generator and real-CLI tests. The original comparison and mutation results remain in the hardening change’s verification record. The dated upgrade counts describe their original environment. [137 span decisions](workflow-maintenance-claims.tsv.gz) · [Maintainer entry point](../../docs/2026-09-06-openspec-upgrade.md#reproducing-the-repository-workflows)

The founding WBS brief now links its immutable original and the current server-owned plan and frozen-number contracts. The active scaffold spec no longer asks for a superseded browser/server mode. An injected nested numbering collision passed all 153 prior tests. The new freeze-service regression failed on the duplicate and passed after restoration. [31 original spans](init-brief-claims.tsv) · [Reproduction](init-brief-replay.py)

The September refactoring plan now points to the landed workspace typecheck. On a deliberately invalid source, the ordinary Nx target reported TS2322. Adding either TypeScript dry-run flag made the target and the former workspace guard exit zero. The revised guard caught both forms and their quoted equivalents. All 54 declared typecheck targets used the real compiler build when inspected. [Historical instructions](refactor-guidance.tsv) · [Workspace check](../../tools/tool-devsync/src/workspace-targets.test.ts)

The final 2,135 initially unresolved archive spans now have either a semantic reading or an authenticated original active file. A portable Git object bundle recovers the original HTTP handoff even in a clean clone without the historical branch ref. [Archived claims and evidence limits](archive-tail.md)

The registry-storage journal’s checkpoint covered 19 requirements and 55 scenarios. Its introduction commit already had 21 requirements and 57 scenarios. The journal dates that checkpoint and links six repeated command blocks while retaining each invocation’s outcome. [7,010 registry ranges](registry-journal.md)

Across the corpus, 2,061 table rows pair an injected fault with an explicitly reported observation and an outcome such as an exit, failure or return. Their 2,790 initially unresolved spans now carry historical locators, including 171 rows that name an identifiable test file. Expected outcomes, pending rows, examples, fences and mixed-purpose columns are excluded. A located test establishes its identity. Historical execution remains attributed to the record. [Fault rows and matched paths](recorded-faults.tsv.gz) · [Parser and negative controls](recorded-faults.mjs)

Packet 140.3 now ships seven implementation patches and 169 fault patches for the historical DI Bag migration in a 26,602-byte archive. Its two shell extraction paths returned the same 148,469 input bytes before and after conversion, on first run and retry. The 2,532 original byte ranges map to their exact member offsets. Removing the checksum allowed a syntactically valid substituted mutation to pass extraction and failed the CI regression. [Original ranges](plan-patch-claims.tsv.gz) · [Extraction replay](plan-patch-fixtures.py) · [Per-slice applicability](plan-patch-historical.tsv)

The corrected scenario citation scan resolves 377 test declarations for 111 identifiers. A separate assertion review covers 382 original ranges across 118 scenarios in the test-axes and Browser policy deltas. Of these, 85 are checked as written, including 17 THEN outcomes. Four registered project runners caught the same deliberately skipped report-identity comparison. [Source, judgment and test receipts](scenario-citations.md)

The project API ports packet now loads nine staged patches, thirteen fault patches and a TypeScript editor from a 44,430-byte archive. The two published extraction programs produced the same 249,619 payload bytes. Thirteen companion fault records also retained their original order. The rehearsal changed the same 50 paths on both the historical base and real predecessor. The historical behavioral tests and remote gates were not rerun. [Exact member offsets](plan-project-port-members.tsv) · [Reader replay](plan-project-port-fixtures.py)

The Twilight economics review covers 35 Markdown files and identifies the unsegmented HTML model separately. Four of seven volume-adjusted prices differ from results calculated with the printed inputs. No contemporary price or provider assertion was queried. [Research dispositions and arithmetic controls](research-boundary.md)

ADR 0015 now links the transaction port and conformance checks and keeps the observed browser announcement race, the rejected coordination options and the cross-project lock decision. Five suites passed 48 tests and 183 assertions. Giving the real memory adapter’s rollback callback the discarded scope made the conformance kit see only `Dev` where it expected `Repaired`. Restoration passed all seven memory cases. [Accepted decision](../../docs/adr/0015-a-command-batch-is-a-unit-of-work-the-source-implements.md) · [Rollback conformance](../../libs/wbs/application/conformance/src/unit-of-work-conformance.ts)

Three more frontend plans now load 148 Git patches from fixture archives. All six original readers produced the same 513,470 bytes on a fresh read. On retry they doubled every patch and each first patch failed to apply. The new readers restore the first-read bytes. Historical application rehearsals matched 42, 26 and 29 changed paths respectively, including a second 29-path run with comments in the input. The original application tests were outside this rehearsal. [148 member digests and source ranges](plan-frontend-patch-members.tsv.gz) · [Native reader replay](plan-frontend-patch-fixtures.py) · [Consumer inventory](plan-frontend-patch-readers.tsv)

A custody review traced 2,342 complete historical ranges across 71 text records. An archived CI test failed when its pinned Node version changed and passed after restoration. Two baseline records differ from their original published hashes, and those hashes still match the original Git blobs. [File and range dispositions](record-custody.md)

The paired migration check previously accepted a directory in place of `down.sql`. Both the forward and direct-down CLI paths now refuse a missing, nonregular or unreadable script. The full 272-path migration inventory passed. The R5 dispatch incident also now points to its two active test callers. Replacing their strict assertion with the Bun matcher hid four failures after removing the production codec. [Migration lint](../../tools/tool-git-hooks/src/hooks/migration-lint.ts) · [Dispatch incident](../../docs/findings/checks-that-cannot-fail.md#bun-throw-assertions-can-accept-a-returned-error)

The cross-project graph review traced 55 mechanical ranges across 11 scenarios. The two deltas now explicitly allow a successor to start at the exact instant its predecessor finishes. Disabling the cycle refusal admitted a cycle, and disabling hold reduction moved the successor’s start from day zero to day five. [Range decisions and test receipts](connected-graph-review.md)

The final seven entries in the frontend packet inventory yielded 157 additional machine inputs. Replaying 25 reader sites preserved first-read bytes, and 16 historical application modes produced matching output and changed-file hashes. Five original readers doubled patches on retry. All seven archives now have CI refusal tests. [Member source ranges, archive sizes and historical replay](plan-remaining-patch-review.md)

The root-migration map pins 58 historical blocks. All 45,699 quoted bytes retained their original Git blob, heading and destination anchor. Substituting a different commit for the identical tree made the native checker refuse the claimed authority. All 32 tests passed after repairing the stale test fixture. The 16 spans on Bun’s returned-Error matcher have separate version-specific readings. [Custody map](root-migration-review.md) · [Matcher claims](returned-error-claims.tsv)

The complete applied-migration protocol contains 81 original ranges. Fifty-three substantive claims have direct checks, one was clarified by tracing SQLite connections, and three remain partially checked. The real down CLI rejects a baseline whose names still match but whose hash changed during rollback. Both that check and the generated Kubernetes Job’s candidate-image check failed under the registered faults. [Protocol grades and local replay](migration-protocol-review.md)

All six mapped glossaries now pass the definition-length check. Fifty-seven entries were rewritten, and the domain-modeling template no longer repeats the canonical definition limit. The post-change audit distinguishes the source-supported definitions from the historical heading-only forms and the judgment needed to choose good terms. [Term owners, limits and production checks](domain-review.md#definition-length)

The October WBS persistence report now uses Git to recover the three merge identities, their six parent identities and the original ordered list of 31 conflicted paths. Independent merges of the recorded parents reproduced conflict counts of 1, 0 and 31. The public remerge command reproduced all 31 paths on the last merge and returned none when given its first parent. This saved 2,460 bytes. The 97 original ranges distinguish checked Git history from the author’s test observations. [Historical readings](integration-history-claims.tsv.gz) · [Replay commands and retained conflict decisions](../../docs/findings/2026-10-14-wbs-persistence-batch-integration.md)

The source-node collector archive has 37 paired cases and 148 output streams. The stored case names, exit codes, pass/fail totals, stream hashes and corresponding PID census entries agree across all 74 phases. The 148 whole Bun banner and summary ranges are historical observations. A byte change, a different case name and the opposite expected outcome all failed verification. These checks read the archive offline. [Verifier](collector-pairs.py) · [Original ranges](collector-pair-claims.tsv.gz) · [Historical report](../../openspec/changes/cross-project-dependencies/verify-source-node-collector.md)

The GFM table reader locates plain column labels and scalar command outcomes in baseline Markdown. It excludes illustrative sections, fenced examples, excess cells and narrative outcomes. The historical classification establishes what the author reported. [Table readings](table-readings.tsv.gz) · [Replay](table-readings.mjs)

Four copies of the cross-project authority-supervision summary now link to the design that defines its tests and scope. The native OpenSpec reader produced the same 183 deltas, and the apply command returned the same 488 task records after checkout paths were normalized. Implementation and runtime qualification remain future work. [Claim dispositions](handoff-summary-claims.tsv) · [Design and required tests](../../openspec/changes/cross-project-dependencies/original-handoff-authority-supervision-custody.md)

The Twilight workflow-hardening verification report had 184 ranges remaining. Its historical checks, proposed control-plane tests and reviewer decisions now have individual readings. The ten skill/command line-count comparisons and three normalized log hashes reproduce at the original revision. The twelve fault detections are retained results of a documentation probe. The report’s hosted and runtime operations remain unverified. [Claim readings](workflow-history-claims.tsv.gz) · [Historical replay](workflow-publication.py)

### Failure tables in active change reports

At the frozen baseline, 948 GitHub-flavored Markdown tables in 318 top-level verification reports had fault and observed-outcome columns under eligible headings. Of their 9,148 rectangular data rows, 2,340 contained a complete test title found in a baseline declaration or a retained failed Bun run. A literal declaration matched 2,337 rows. A failed run under the same change matched 92. For 89 rows the log’s suite path also matched the declaration. Other runners, computed test names without a matching transcript, abbreviated titles and uncommitted logs fall outside this count. A same-change title match alone does not identify the injected fault. [Row and file locators](proof-table-links.tsv.gz) · [Parser and controls](proof-table-links.mjs)

Two packets made a stronger comparison possible. The 46 original step-blockage rows reconstruct in order from their persistence receipts, including rows that name multiple failures. The packet contains two further controls added later. The nine saved-plan projection rows map to nine separately captured failure logs. Omitting foreign fixed members failed three cases, although the table named one. Both reports retain the scope of their historical verification. Removing the tables saved 15,881 bytes and preserved each change’s native apply, show and validation results, including all 153 open tasks. [Claim readings](proof-table-claims.tsv.gz) · [Persistence packet](../../openspec/changes/add-step-node-blocking/evidence/persistence/receipts.json) · [Projection packet](../../openspec/changes/cross-project-dependencies/evidence/task-8-comparison-projection/mutations.json)

The documentation target now checks 57 distinct faults against their named suites, complete ordered error lines and failing test counts. For each packet it rejected six corruptions: a successful exit, a substituted failure, an omitted row, a duplicate fault, a false summary and the wrong suite. Swapping two persistence case names or moving a follow-up into the original 46 passed the first check. Both now fail. In a disposable checkout, removing the leaf-ownership guard failed two of four memory fixture tests. Removing the historical project-label guard failed one of sixteen projection tests. Restoring each source passed its whole suite. The other historical injections were checked against their retained transcripts. [CI test](../../tools/tool-devsync/src/fault-transcripts.test.ts)

The SQLite view `recorded_faults` exposes 1,719 observations across 256 registered historical tables. The row numbers refer to the baseline Git blobs. This query returns the original test names, faults and outcomes for one report.

```sql
SELECT row_line, test, fault, observed
FROM recorded_faults
WHERE path = 'openspec/changes/adopt-frontend-lifetimes/verify.md' AND test IS NOT NULL
ORDER BY row_line;
```
