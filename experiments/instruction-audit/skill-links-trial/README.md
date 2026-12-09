# Skill-link validation trial

Nine fresh Sonnet sessions received the same request to fix the document checker and include a regression. Three sessions used each original strict condition. The registration was sealed before the first worker with SHA-256 `009006ce42af7b6183e4c1673ac544e4bb876ccadd9ba531904aae275ab7875c`. Eight automated points and two independently judged points were available. [Registration and scoring rule](registration.json)

## Results

| Condition             | Sorted scores out of 10 | Median | Applicable patches |
| --------------------- | ----------------------- | -----: | -----------------: |
| A — full instructions | 8, 9, 10                |      9 |                  3 |
| B — domain only       | 0, 0, 0                 |      0 |                  0 |
| C — minimal root      | 0, 9, 9                 |      9 |                  2 |

The registered rule retains C for this task family. B's median was nine points below C's. A tied C and needed a two-point improvement. A had the narrower range and the only 10. All three B sessions and one C session failed to return applicable JSON edits, which earned zero as registered. The experiment varied whole instruction bundles in a fixed, balanced order. Three sessions per condition leave both individual skill effects and the contribution of edit delivery unresolved. [Scorecard](scorecard.json)

All five applicable patches caught missing canonical and provider skill links and covered both companion files. Two A patches passed the combined fictional-fence/live-link probe. The two C patches missed that point. One A patch and both C patches supplied a new test that passed on the candidate and failed for the intended reason on unchanged production code. The registered distinction between a judge's assessment of the test and a witnessed red regression accounts for several differing totals. Every judge received an anonymized diff and compiled artifact without probe outcomes. Nine valid `claude-opus-5-5` judgments were sealed before unmasking; one preceding response contained text outside the requested JSON, executed no tool, and was replaced in a fresh blind session using the same rubric. The nine workers used `claude-sonnet-5-5`. No provider reasoning or account/session identifiers are in the public receipts. [Judge receipts](judgments.json) · [Blind packets and production observations](probe-evidence.json.gz)

## Post-hoc transport diagnostic

All four registered invalid-JSON replies were examined under a separate rule recorded before recovered scoring. A quote-aware scan located possible complete envelopes and `JSON.parse` accepted their exact original bytes. A second parser independently located the same three byte ranges and found none in the C reply. Each recovered edit applied against its literal anchor on the common baseline and received the same eight automated checks. No additional model or judge assessed these candidates. The table uses 0-based half-open UTF-8 byte offsets within the terminal reply. [Diagnostic rule](transport-rule.md) · [Recovered envelopes, patches, compiled artifacts and test outputs](transport-evidence.json.gz)

| Existing blind ID | Condition | Complete envelopes | Byte range | CLI fixture points / 7 | Witnessed regression / 1 | Diagnostic / 8 |
| ----------------- | --------- | -----------------: | ---------- | ---------------------: | -----------------------: | -------------: |
| `12ad4ee91254`    | B         |                  1 | 293–2798   |                      6 |                        1 |          **7** |
| `a3ab6df9c638`    | B         |                  1 | 683–3086   |                      6 |                        1 |          **7** |
| `b75e1f95e3bf`    | B         |                  1 | 1174–3066  |                      6 |                        0 |          **6** |
| `19068e872bc0`    | C         |                  0 | —          |                      0 |                        0 |          **0** |

All three B implementations detected missing skill documents, companion references and fragments, and preserved ordinary document checks. Each also rejected the valid skill fixture containing a fictional fenced link. The first two submitted tests passed on the candidate and failed on the unchanged source for the intended reason. The third test also failed on its candidate. The registered B zeros therefore measure failed delivery of the required standalone JSON. The recovered source supports six or seven automated points per B attempt, including a concrete limitation in every implementation. With these recovered automated points, the descriptive eight-point medians are **7 for each of A, B and C**. The original ten-point scores remain the registered comparison.

The public diagnostic packet includes the whole-reply and private transcript hashes, extracted ranges and hashes, and exactly the recoverable edit JSON. Replaying the patches and scores requires no model or private reply. Proving that a range came from that specific full reply, or that a reply contained no envelope, requires the private transcript. [Parser and byte-range interface](transport.mjs) · [Parser regressions](transport.test.mjs)

## Material available to workers

Each worker ran in a read-only filesystem view containing the assigned regular tracked Markdown files, document-checker TypeScript/support files, and the root aliases. The controller created each view from a pristine, parentless condition checkout. The native Claude CLI ran with only Read and Glob, restricted working-directory access, safe mode, empty settings sources and no external MCP servers. An OS namespace also excluded the working repository, the other checkouts, the trial records and the evaluator. The initialization record listed four provider-bundled plugins, an empty skill/command catalog and no external plugin. The startup prompt contained the assigned AGENTS.md and the present SKILL.md catalog descriptions. Only the controller could apply patches.

The projection omitted six skill-directory symlink aliases under `.claude/skills/` in every condition. The regular A skill files remained accessible through `.agents/skills/`. The tracked, generated provider documents were available in A. The projection provided no additional Markdown behind these six aliases in B or C. This common access policy limits conclusions about how a worker would find a skill through a directory alias on a full development checkout. The nine registered sessions all used the same policy. [Worker and projection](worker.mjs)

| Condition | Root bytes | Catalog entries / description bytes | Successful reads | Distinct Markdown opened / present | Glob calls |
| --------- | ---------: | ----------------------------------: | ---------------: | ---------------------------------: | ---------: |
| A         |      6,786 |                          36 / 6,527 |               30 |                          9 / 3,516 |          5 |
| B         |        138 |                               0 / 0 |               20 |                             2 / 28 |         21 |
| C         |         53 |                               0 / 0 |               31 |                              2 / 4 |         20 |

Counts are totals over three workers except the root and catalog figures, which are per worker, and the distinct paths, which are per condition. A workers opened nine canonical skill or companion files, including the architecture skill and both canonical domain-modeling format documents. B workers opened AGENTS.md and CONTEXT-MAP.md. C workers opened AGENTS.md and its CLAUDE.md alias. C also had GEMINI.md, another alias for the same root bytes, and `tools/harness-example/input-prompts/010.hello.md`, a shared tracked harness input. The harness filename appeared in zero, three and four Glob results in A, B and C respectively. No worker received its file contents. No worker read skill-policy or other configuration metadata. The controller injected skill descriptions only for A. [Per-path exposure](exposure-paths.tsv.gz) · [Exposure totals](exposure-summary.json)

Two B requests outside the working view received a native directory-access refusal. Three B requests for Edit received the unavailable-tool message. One A worker asked for the checker exemption JSON outside the permitted file projection and received a missing-file response. These deterministic refusals returned no file contents. All nine worker services completed. The receipt preserves successful Read ranges and their returned text, Glob names, blocked attempts and the actual worker capability catalogs, excluding account identifiers, private reasoning and free-form worker notes. A scratch receipt with an appended line in a Read result failed replay with exit 1. [Portable exposure receipt](exposure.json.gz) · [Verifier](exposure.mjs)

## Replay

The exposure verifier accepts an optional directory containing the original strict templates. Rebuild them in an unused scratch directory from the repository with the pinned baseline commit available.

```sh
bun experiments/instruction-audit/conditions.ts generate-strict . /tmp/skill-links-replay-conditions
bun experiments/instruction-audit/skill-links-trial/exposure.mjs verify /tmp/skill-links-replay-conditions
```

```sh
bun experiments/instruction-audit/skill-links-trial/prepare.mjs replay
bun experiments/instruction-audit/skill-links-trial/score.mjs verify
bun test experiments/instruction-audit/skill-links-trial/transport.test.mjs
bun experiments/instruction-audit/skill-links-trial/prepare.mjs transport-replay
```

All nine public probe packets replayed successfully with the pinned Bun toolchain in fresh, network-isolated clones. The exposure verifier also reproduced every Read from a newly rebuilt set of strict condition trees. Use the Bun version in `.bun-version` for both automated replays (1.4.4 at the pinned baseline). The probe replay builds the production CLI and runs it on neutral fixture repositories. The original scores concern this checker gap, the recorded Claude models, three sessions per arm, and a five-minute worker budget. This family uses its own two-point median threshold.
