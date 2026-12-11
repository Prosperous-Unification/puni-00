---
name: domain-modeling
description: Define domain terms, align a project's language, or record an architectural decision.
disable-model-invocation: true
---

# Domain modeling

Use the relevant glossary in `CONTEXT-MAP.md`, or the root `CONTEXT.md` for a single context. Compare the user's terms with the glossary and the behavior of the code. When meanings conflict, ask which meaning applies. Probe an ambiguous relationship with a concrete edge case before proposing a canonical term.

Record each agreed term immediately in its context's glossary. Use [the glossary format](CONTEXT-FORMAT.md). Create a glossary when the first term is settled.

Use [the ADR criteria and command](ADR-FORMAT.md) for a design decision. Choose the context's `docs/adr/` for a local decision or the repository's for a shared one.
