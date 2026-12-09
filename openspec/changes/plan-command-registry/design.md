## Context

The original design consolidated repeated structural declarations and kept the two batch endpoints. The [requirement](specs/plan-command-registry/spec.md) records the transport contract.

## Goals / Non-Goals

Contracts own wire shapes. Application code owns normalization and execution. [ADR 0014](/docs/adr/0014-ports-live-in-a-framework-free-core-lib.md)

## Decisions

The [registry](/libs/wbs/domain/contracts/src/commands/definitions.ts) declares each command. The [wire tests](/libs/wbs/domain/contracts/src/http/plan-command-shapes.test.ts) submit an independent example for each kind and check the generated schema. The [MCP tests](/apps/wbs/mcp-01/src/openapi-tools.test.ts) check the tool visible to agents.

Keep semantic validation in the [normalizers](/libs/wbs/application/core/src/service/command-normalizers.ts). A late invalid command must retain its index and refusal even when a batch exceeds the cap. The [mounted route test](/apps/wbs/be-01/src/http/elysia/work-item.test.ts) submits this case.

The [bindings](/libs/wbs/application/core/src/module/plan-commands/command-bindings.ts) narrow grouped command variants by intersection. An exact-discriminator `Extract` would discard grouped variants. The [compiler fixtures](/libs/wbs/application/core/src/module/plan-commands/command-bindings.test.ts) exercise missing bindings, swapped inputs and swapped replies.

## Migration Plan

The [verification record](verify.md) covers the move to the shared registry.

## Risks / Trade-offs

The wire boundary preserves omitted fields and nulls. The [normalizer cases](/libs/wbs/application/core/src/service/command-normalizers.test.ts) show where the two inputs have different effects.
