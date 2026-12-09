# Twilight Burokrat review hardening

The [review scope](proposal.md) covers repository workflow repairs and proposed control-plane contracts.

## Runtime and planning contract ownership

The control-plane design owns [restore, approval and effect execution](/openspec/changes/twilight-control-plane/design.md#durable-execution-and-effect-ownership).
The [planning contract](/openspec/changes/twilight-control-plane/specs/twilight/repository-planning/spec.md) owns the accepted planning revision and change-keyed references. Its storage spike and runtime fault experiments belong to the [delivery tasks](/openspec/changes/twilight-control-plane/tasks.md).

## Repository workflow

Twilight requires a design artifact before task planning. An applicability statement
is sufficient when the change needs no technical design. The [schema](/openspec/schemas/twilight-v1/schema.yaml)
and [native CLI cases](/tools/tool-workflows/src/cli.integration.test.ts) cover planning, apply and archive.

The [archive input reader](/tools/tool-workflows/src/archive-inputs.ts) distinguishes optional
absence, an unavailable archive command and errors. Review upstream workflow changes in the
canonical sources before running the [provider generator](/tools/tool-workflows/src/generate.ts).

## Evidence

The proposed [execution profile](/openspec/schemas/twilight-v1/execution.yaml) defines defaults for the [stage and resource design](/openspec/changes/twilight-control-plane/design.md#stages-activities-and-the-execution-profile).
The [verification record](verify.md) and [generator regressions](/tools/tool-workflows/src/workflows.test.ts) cover the repository tooling. Browser, runtime and deployment qualification belong to the delivery tasks.
