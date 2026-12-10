# Store selection in OpenSpec workflows

Nine workflows share the new-change skill’s selection paragraph across ordinary skills, explicit commands and generated Claude copies. Apply retains its command-specific guidance. The revision removed 18,612 bytes across 36 on-demand files. Replacing each revised paragraph with its immutable baseline interval reconstructs every pre-edit file, including provider-specific instructions. Selection judgment and retaining scope across calls still belong to the agent. [Owner](../../.agents/skills/openspec-new-change/SKILL.md) · [Exact ranges](store-selection-ranges.tsv) · [Generator ownership](../../docs/2026-09-06-openspec-upgrade.md#the-skill-and-the-command-are-different-documents)

## Checks

OpenSpec 1.14.3 resolved identically named changes in the nearest local root and in a registered standalone store selected by flag. Eleven commands advertised store scope; registry listing refused it. A missing-change hint retained `--store empty`. The generator test initially failed to propagate an owner edit. After the change both invocation forms propagated, missing headings failed before writes, and a second generation left the provider tree byte-identical. The focused suite passed 37 tests. [Generator regression](../../tools/tool-workflows/src/workflows.test.ts)

Offline native Claude discovery counted 24 ordinary entries, zero per scoped repair, then 24 on return. Codex listed the same 26 explicit skills before and after. The tested clients retained manual-wrapper invocation restrictions. Neither measurement observed model adherence. [Native receipt](repair-profile/native-inventory.json) · [Claude replay](repair-profile/replay.sh)

`python3 experiments/instruction-audit/store-selection.py --bun /path/to/bun` checks the ranges, pre-edit manifests and registered-store behavior with Bun 1.4.4 and installed dependencies. [Replay](store-selection.py)
