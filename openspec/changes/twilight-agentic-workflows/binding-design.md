# Workflow binding validation and selection

The October 22 supplement covers parent tasks 1.1–1.2. See the
[workflow-binding contract](specs/twilight/workflow-binding/spec.md) and the
[original implementation slices](binding-tasks.md).

## Version 1 values

The [binding schema and decoder](../../../apps/twilight-structure/twilight-burokrat/cli/src/contracts/workflow-binding.ts)
define the five executor variants and their fields. Harness modes and ACP tool lists
describe requested policy. Tool commands and ACP agents resolve through runtime registries.

## Shape and coverage before acceptance

The [coverage and selection API](../../../apps/twilight-structure/twilight-burokrat/cli/src/contracts/validate-workflow-binding.ts)
checks the supplied project steps. WBS type catalogue coverage is a separate concern.

## Acceptance from exact prompt bytes

The API owns prompt verification and the acceptance digest. Retained runs reconstruct
acceptance from stored bytes under the [retention contract](specs/twilight/workflow-binding/spec.md#requirement-runs-retain-immutable-execution-binding-manifests).
Test correspondence between original bytes, decoded text and digests. The synchronous
staging copy is an implementation choice.

## Filesystem/YAML and CLI boundary

The [loader and command](../../../apps/twilight-structure/twilight-burokrat/cli/src/workflow-binding.ts)
accept observed file bytes. A caller that needs an atomic revision must provide a stable
source snapshot.

## Named failures

The [schema and selection tests](../../../apps/twilight-structure/twilight-burokrat/cli/src/contracts/workflow-binding.test.ts)
and [filesystem and command tests](../../../apps/twilight-structure/twilight-burokrat/cli/src/workflow-binding.test.ts)
exercise the refusal codes, paths and ordering.

## Governance remainder and sample limits

I1 approval and run budgets belong to the [control-plane contract](../twilight-control-plane/specs/twilight/control-plane/spec.md).
The sample human `integrate` class models a decision wait. A6 owns guarded merge after that
decision. I1.01 covers sandbox kind, tool working directory, retry policy and the complete
retained revision. I1.05 covers first-attempt and retry context. The runtime coordinator
owns these policies before dispatch or retry.
