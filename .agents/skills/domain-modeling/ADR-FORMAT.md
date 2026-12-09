# Architecture decisions

Offer an ADR when a decision is costly to reverse, would surprise a future reader, and involved a real choice. Explain the context, decision and reason in one to three sentences under a short title. Include rejected alternatives or downstream effects when a reader needs them. A revisited decision can record its status as proposed, accepted, deprecated or superseded by a named ADR.

Pass the finished Markdown on stdin to the skill's [ADR command](scripts/adr.py), using the selected context's decision directory. For example, from the repository root:

```sh
python3 .agents/skills/domain-modeling/scripts/adr.py new docs/adr shared-calendar < decision.md
```
