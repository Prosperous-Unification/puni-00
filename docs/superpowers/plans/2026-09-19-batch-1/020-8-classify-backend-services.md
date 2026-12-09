# 020.8 Classify backend services

The [kind inventory](/docs/code-organization/kinds.json) records the classifications. The [inventory tests](/tools/tool-devsync/src/service-kinds.test.ts) check coverage against the repository. Choosing the correct kind for each service still requires reading its responsibilities and callers.

The [batch results](RESULTS.md#what-landed) record delivery. The [original execution packet](https://github.com/Prosperous-Unification/puni-00/blob/646f8bdd175eeb6d70ae7931bf122c8c55404ec1/docs/superpowers/plans/2026-09-19-batch-1/020-8-classify-backend-services.md) contains the historical instructions and fault injections.

To recover the original rehearsal inputs, run these commands from the repository root.

```sh
python3 docs/superpowers/plans/read-rehearsal.py 020-8-classify-backend-services/282-service-kinds.test.ts
```
