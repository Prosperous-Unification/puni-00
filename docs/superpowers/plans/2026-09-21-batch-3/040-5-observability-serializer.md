# Diagnostic log serialization

The [serializer](/libs/wbs/adapters/observability/src/serializers.ts) emits the diagnostic report or a reporting loss. Its [tests](/libs/wbs/adapters/observability/src/serializers.test.ts) cover redaction, cause chains, occurrence identity and reuse of a registered result. [Change verification](/openspec/changes/log-failure-records/verify.md)

The [batch results](RESULTS.md#integration-verification) record the integrated checks. The [original execution packet](https://github.com/Prosperous-Unification/puni-00/blob/646f8bdd175eeb6d70ae7931bf122c8c55404ec1/docs/superpowers/plans/2026-09-21-batch-3/040-5-observability-serializer.md) retains the delivery procedure.

## Historical source listings

```sh
python3 docs/superpowers/plans/read-rehearsal.py 040-5-observability-serializer/574-serializers.ts
```

```sh
python3 docs/superpowers/plans/read-rehearsal.py 040-5-observability-serializer/707-logger.ts
```

[Lines 3–15 of log-schema.ts](../../../../libs/wbs/adapters/observability/src/log-schema.ts) at Git blob `aedbbe8e37d21905132b4ad907955ae9c3c0dc0a`.

```sh
python3 docs/superpowers/plans/read-rehearsal.py 040-5-observability-serializer/795-serializers.test.ts
```

```sh
python3 docs/superpowers/plans/read-rehearsal.py 040-5-observability-serializer/962-logger.test.ts
```

```sh
python3 docs/superpowers/plans/read-rehearsal.py --document 29524cbad13f4aa1072f8eff11de9ad6e7fe6e6c:openspec/changes/log-failure-records/proposal.md
```

```sh
python3 docs/superpowers/plans/read-rehearsal.py --document 646f8bdd175eeb6d70ae7931bf122c8c55404ec1:openspec/changes/log-failure-records/specs/failure-log-records/spec.md
```

```sh
python3 docs/superpowers/plans/read-rehearsal.py --document 29524cbad13f4aa1072f8eff11de9ad6e7fe6e6c:openspec/changes/log-failure-records/tasks.md
```

```sh
python3 docs/superpowers/plans/read-rehearsal.py 040-5-observability-serializer/1568-serializers.ts
```
