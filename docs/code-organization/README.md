# Service kinds policy

Classify services from their callers, stores or ports. The [policy reader](../../tools/tool-devsync/src/service-kinds.ts)
resolves resource owners in the [WBS glossary](../../CONTEXT.md). The [inventory check](../../tools/tool-devsync/src/service-kinds.test.ts) compares [kinds.json](kinds.json) with their filenames. See the [dependency direction](../superpowers/specs/2026-09-19-code-organization-design.md).

## Rule policy

The [rule policy](rule-policy.json) defines the rollout modes and classification selectors.
Review new file kinds individually when extending its selectors.

`check` refuses a rule policy inside the candidate it judges, so select the policy from a trusted
revision and copy it out before checking:

```sh
policy="$(mktemp -d)/rule-policy.json"
git show origin/main:docs/code-organization/rule-policy.json > "$policy"
bun run apps/twilight-structure/twilight-burokrat/cli/src/cli.ts check committed . HEAD "$policy" --rule INV-CLASSIFY
```

Review this policy independently of the [wiki pilot policy](../wiki-policy/policy.json).
