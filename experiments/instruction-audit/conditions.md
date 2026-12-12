# Instruction conditions

The corrected experiment used parentless commits built from Git objects at `646f8bdd175eeb6d70ae7931bf122c8c55404ec1`. A has that exact tree. All 15,405 common entries in the strict comparison match in mode, object and path. [Strict manifest](strict-conditions.json)

## Selection rule

A exposes the full original root and skills. B supplies six glossaries, the context map and 17 live product and runtime specs. Its excluded current specs are `core-lib-extraction`, `wbs-table-modules` and `dev-deploy`. Some B links therefore refer to unavailable documents. C supplies only the 53-byte root. All arms preserve executable inputs, including a Markdown application prompt. Workers could not open that prompt or instruction-bearing common YAML. The two root aliases resolve to their arm's root. Some skill-directory aliases in B and C have no remaining skill body. [Tree constructor and selection rules](conditions.ts)

## Reproduction

Use new paths. The staged checkout has one ref, no remote, alternates or dependency symlink. The shared digest covers NUL-separated Git tree records. For the original checkout construction, use `generate` in place of `generate-strict` and compare against `conditions.json`.

```sh
bun experiments/instruction-audit/conditions.ts generate-strict . /tmp/puni-strict-templates
cmp experiments/instruction-audit/strict-conditions.json /tmp/puni-strict-templates/conditions.json
bun experiments/instruction-audit/conditions.ts stage /tmp/puni-strict-templates/B /tmp/puni-worker-104
```

All three original templates passed full Git object integrity and reachability checks. Looking up either the source commit or A's experimental commit from a fresh C participant returned exit 128.

## Strict repeat

The first construction omitted eight symlinks and twelve configuration or metadata entries from B and C. It had 15,385 common entries. We registered the correction, kept the original A observations and reran both smaller conditions with all twenty entries preserved. Only regular Markdown and archived Markdown text varied. [Original manifest](conditions.json) · [Exact twenty paths](strict-conditions.json) · [Correction and reuse rule](strict/registration.json)

The original local filesystem records place the three registration files’ last writes 70, 27 and 179 seconds before creation of the first new worker transcript in their respective runs, at one-second precision. The corrected calendar comparison counts only the six new sessions here. This chronology depends on the local host clock and retained private files. [File timestamps and registration digests](registration-timing.tsv)

## Native skill discovery after pruning

On Codex 0.173.0, the native prompt catalog went from ten duplicate `source-command-opsx-` descriptions to zero, and ten canonical `openspec-` skills remained. All ten wrappers were still enabled in the app server's explicit `skills/list`. Re-enabling implicit invocation on a generated wrapper made the generator check exit 1 naming the file. The study's 36 manually injected descriptions and the native Claude catalog are measured separately. [Native Claude replay](repair-profile/README.md) · [Generator regressions](../../tools/tool-workflows/src/workflows.test.ts)

In Codex 0.177.1, the native baseline advertised ten repository workflow descriptions. With the generated explicit-only policies, ordinary startup advertised zero. Explicitly naming `$openspec-apply-change` still delivered the skill and body markers without advertising a catalog. The fixture used the actual tracked root and skill bytes and a deterministic loopback endpoint. [Native Codex receipt](repair-profile/native-codex-catalog.json)

## Portable exposure replay

`bun experiments/instruction-audit/portable-exposure.mjs verify` rebuilds both condition sets and reproduces the calendar exposure ledgers offline. Its 15 distinct transcripts represent two nine-run comparisons that share the three A sessions. Published records preserve controller hashes and injection counts, advertised capabilities, tool arguments, returned source ranges and success flags. They omit private reasoning, account identifiers and final answers. [Portable receipt](portable-exposure.json.gz) · [Replay](portable-exposure.mjs)

Calendar workers had Read and Glob. Three paths were explicitly denied. Other file boundaries were instructions audited against returned bytes. The native client reported its filesystem sandbox off, five built-in plugins, zero spawned agents and no registered skills or MCP servers. The transcripts cannot establish absence of an unlogged automatic read. [Worker configuration](worker.ts) · [Checker access enforcement](skill-links-trial/worker.mjs)

## Measured worker input

The Claude client emitted uncached, cache-creation and cache-read input counts. We summed the three counters once per distinct assistant message ID. Every sum across messages matches the terminal totals in the exact 18 graded transcripts. The initial request precedes document reads. The peak measures the largest individual request. Cumulative input includes revisiting cached context on later requests. Worker behavior after the initial request can influence both peak and cumulative input. [Per-session counters](context-usage.tsv) · [Ordered per-message input](context-messages.tsv.gz) · [Hash and roster verifier](context-usage.py)

| Task     | Condition | Median initial tokens | Median peak tokens | Median cumulative input |
| -------- | --------- | --------------------: | -----------------: | ----------------------: |
| Calendar | Full      |                 7,215 |             28,733 |                  35,948 |
| Calendar | Domain    |                 2,306 |             23,824 |                  26,130 |
| Calendar | Minimal   |                 2,274 |             23,800 |                  26,074 |
| Checker  | Full      |                 6,969 |             26,931 |                 326,395 |
| Checker  | Domain    |                 2,058 |             19,905 |                 158,142 |
| Checker  | Minimal   |                 2,026 |             21,022 |                 242,457 |
