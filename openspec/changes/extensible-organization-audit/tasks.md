## 1. Forward-compatible reader

- [x] 1.1 Add actual SQLite reader negatives for future action/kind, malformed detail, ordering and organization isolation; watch the old reader fail.
- [x] 1.2 Add the separate known/opaque read union, preserve closed write records, adapt the concrete known-only conformance consumer and prove corruption guards by omission.

## 2. Additive writer foundation

- [x] 2.1 Test the paired migration with retained legacy rows, empty extension admission, real shared append and transaction rollback.
- [x] 2.2 Add vocabulary, extension table, unified view, dispatch and immutable routing; keep existing machine-token direct writes and counters in legacy storage.
- [x] 2.3 Prove unknown admission, ID collision, replacement/update/delete, vocabulary mutation and rollback guards on production SQL paths.
- [x] 2.4 Extend the real ordinary catalogue fixture and current ledger assertions without changing historical predecessor fixtures.

## 3. Verification and rollout limits

- [x] 3.1 Run affected reader/writer/fixture tests, types, lint, format, migration lint and OpenSpec validation; record all failures, omitted checks and R5 observations.
- [x] 3.2 Record the two-release sequence and absence of live cohort proof; leave operational activation unsupported until a deployment owner establishes it.
