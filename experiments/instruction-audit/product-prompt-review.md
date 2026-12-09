# Website conversation prompt

All 164 initially unresolved spans occur in live system-message literals (sales v3 61, scoping v11 103). Eleven are headings or list numbers. The other 66 spans retain their original labels. [Byte ledger](product-prompt-claims.tsv.gz) · [Runtime prompt](../../apps/website/be-01/src/conversation/system-prompt.ts)

| Reading | Spans | Evidence                                             |
| ------- | ----: | ---------------------------------------------------- |
| JU      |   104 | Model instructions, examples and business facts      |
| JMU     |    22 | Partly backed by a host boundary                     |
| MU      |    12 | Testable output, compliance unknown                  |
| JM      |    11 | Schema, catalogue or application action backs a rule |
| M       |     4 | Application-owned effect                             |
| X       |    11 | Structural prompt text                               |

Each OpenSpec version review pins the SHA-256 of the delivered prompt. The test reads the expected digest from that review and hashes the runtime value. Stage hints, refusal wording and public material have separate tests. Model behavior and promised human services still need observation. [Reviewed text and composition tests](../../apps/website/be-01/src/conversation/system-prompt.test.ts)

The old sales table mixed scripted checks with judgments. For example, the Ukrainian fixture checks for Cyrillic characters in every reply. Whether the reply addresses the visitor fluently requires transcript review. [Original rows, checks and human criteria](website-conversation-claims.tsv)

The website specifications now distinguish the prompt version issued by each release from the version used by a new operation. Baseline and revised presentation agreed across 31,374 input combinations. Accepting a version prefix passed the old contract suite and failed the new contract and mounted replay tests. The evaluator’s direct entry refuses `--show`. Its bounded host records private transcripts. A synthetic priced reply exercised the private log and both shared output streams. [Presentation contract](../../libs/website/domain/contracts/src/scoping.ts) · [Mounted replay](../../apps/website/be-01/src/conversation/conversation.test.ts) · [Evaluation host tests](../../apps/website/be-01/src/conversation/eval-host.test.ts)

Two unchecked activation tasks previously instructed the operator to configure a $100 monthly cap. The bounded preflight rejects that amount. Both checklists now refer to the current activation procedure. Their operator tasks remain open. No provider settings or deployments were changed. [Key preflight tests](../../apps/website/be-01/src/conversation/eval-host.test.ts) · [Activation procedure](../../docs/website/build-runtime.md#anonymous-conversation-activation)

After admission, the server sends one system message and bounded history. Scoping version 1 uses v11, its catalogue and JSON schema. Legacy uses v3 plus a stage hint. The request registers zero tools. Proposal submission has a browser action and endpoint. Loopback uses simulated replies. [Mounted route](../../apps/website/be-01/src/server.ts) · [Request composition](../../apps/website/be-01/src/conversation/request.ts) · [Provider transport](../../apps/website/be-01/src/conversation/stream.ts) · [Proposal action](../../apps/website/fe-01/src/conversation-harness.tsx)

The parser checks exact keys, version, character lengths, question identity and mutual exclusivity with a brief. Both optional values may be null. The raw message requires text even when v11 hides an acknowledgement. Legacy accepts marked briefs and has an unmarked fallback. Tone, relevance and word limits require separate evaluation. [Response schema and parser](../../apps/website/be-01/src/conversation/scoping-reply.ts) · [Shared contract and visitor projection](../../libs/website/domain/contracts/src/scoping.ts) · [Legacy brief capture](../../libs/website/domain/contracts/src/brief.ts)

The model decides when to offer a brief, how to handle corrections and how to describe examples. Confidentiality, safety, language, commercial accuracy and visitor outcomes were outside the developer trials. The compiled server prompt module was byte-identical before and after removing the two copies. Both version checks rejected each of four injected faults: one changed UTF-8 byte, a wrong version heading, an absent digest and an extra conflicting digest.

The focused run passed 164 tests. A filtered run passed 14 and filtered out 306, including seven mounted API cases among the passes. These used a fixture provider and exercised outbound requests, turns, authority and saved briefs. [Mounted cases](../../apps/website/be-01/src/conversation/conversation.test.ts)

```sh
bun experiments/instruction-audit/inspect-claims.mjs apps/website/be-01/src/conversation/system-prompt.ts
```
