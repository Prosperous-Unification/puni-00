---
name: improve-codebase-architecture
description: Review module boundaries, caller complexity and testability. Use for architecture reviews and refactoring candidates.
disable-model-invocation: true
---

# Review module boundaries

Start with a caller that is difficult to change or test. Follow it into the implementation and its tests. Use the relevant project glossary and ADRs. Use the [architecture terms](LANGUAGE.md#terms) when comparing module boundaries.

Apply the [deletion test](LANGUAGE.md#principles) and show what would change at the call sites. Name each candidate, the files involved, the change it localizes and the caller-visible test that would demonstrate the benefit. Flag an ADR worth reopening with the concrete reason. Let the user choose a candidate before designing its interface.

For the selected candidate, exercise behavior through the interface callers use. Test pure logic directly. Use a local substitute when it reproduces the relevant dependency behavior. For an owned remote service or a third party, identify which behavior belongs to the adapter and which requires an integration check. Retire old tests only after their distinct failure cases have coverage.

When the user requests alternative interfaces, give independent reviewers the same constraints and real call site. Seek a small interface, an easy common call and an extensible design. Get the response format with `bun tools/tool-devsync/src/design-options.ts --schema`. Collect their replies with the actual worker IDs and pipe the JSON array to `bun tools/tool-devsync/src/design-options.ts`. Compare what each caller must know, where changes land and what its tests can prove. Recommend the design that best fits the constraints.

Record agreed terms in the [domain glossary format](../domain-modeling/CONTEXT-FORMAT.md). A rejected option earns an [ADR](../domain-modeling/ADR-FORMAT.md) when the reason will matter to future maintainers.
