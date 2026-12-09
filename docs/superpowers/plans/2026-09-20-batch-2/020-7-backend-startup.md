# 020.7 Backend startup ownership with DI Bag: start, rollback, ordered close

The [backend boot function](/apps/wbs/be-01/src/boot.ts) owns startup and shutdown. Its [SQLite-backed tests](/apps/wbs/be-01/src/boot.db.test.ts) exercise readiness, failed startup and disposal. The [startup contract](/openspec/changes/backend-startup-ownership/specs/backend-startup-ownership/spec.md) and [verification record](/openspec/changes/backend-startup-ownership/verify.md) track this change. The original handoff also records questions about optimizer startup injection, gateway and MCP signal handling, and port reuse during deployment.

The [batch results](RESULTS.md#what-landed) record delivery. The [original execution packet](https://github.com/Prosperous-Unification/puni-00/blob/646f8bdd175eeb6d70ae7931bf122c8c55404ec1/docs/superpowers/plans/2026-09-20-batch-2/020-7-backend-startup.md) retains the historical commands, faults and review decisions.

The following commands print the original rehearsal inputs.

```sh
python3 docs/superpowers/plans/read-rehearsal.py 020-7-backend-startup/366-boot.db.test.ts
```

```sh
python3 docs/superpowers/plans/read-rehearsal.py 020-7-backend-startup/782-boot.ts
```
