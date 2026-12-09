## 1. Characterization and contracts

- [x] 1.1 Pin the structural command vocabulary and characterize the mounted route.
- [x] 1.2 Derive the wire types and refusal kinds from the [command definitions](/libs/wbs/domain/contracts/src/commands/definitions.ts).
- [x] 1.3 Verify every input branch and its description through the [MCP tool generator](/apps/wbs/mcp-01/src/openapi-tools.test.ts).

## 2. Semantic normalization and execution

- [x] 2.1 Derive the normalized command union and preserve [priority and assignee defaults](/libs/wbs/application/core/src/service/command-normalizers.test.ts).
- [x] 2.2 Correlate each normalizer with its wire type and check semantic refusals before the batch cap.
- [x] 2.3 Move kind-specific execution to bindings and keep reference resolution, ordering and commit in the [runner](/libs/wbs/application/core/src/module/plan-commands/plan-commands.test.ts).
- [x] 2.4 Check binding completeness and input/output correlation with the [compiler fixtures](/libs/wbs/application/core/src/module/plan-commands/command-bindings.test.ts).
- [x] 2.5 Share compatible directory operations and preserve type-specific store effects.

## 3. Handoff and gates

- [x] 3.1 Remove duplicate unions and enforce the contracts dependency boundary.
- [x] 3.2 Record gate results, injected faults and outstanding checks in the [verification record](verify.md).

The original per-task fault recipes are available in `git show e13d884b21cf62996c8aa24414a0819c564b1768:openspec/changes/plan-command-registry/tasks.md`.
