---
status: accepted
---

# Workflow IDs use JSON strings as private SQLite keys

Use canonical JSON strings for raw SQLite identity keys. Format4 could acknowledge a lone surrogate and store a replacement character in its key while the JSON record kept the original. Tightening public ID validation would strand accepted IDs. UTF-16 BLOBs would preserve them but require wider schema and reader changes. Digests and existing tuple keys keep their encodings. [Codec](/apps/twilight-structure/twilight-dash/cli/src/runs/sqlite/identity-key.ts)

Generate a UUID once per new workflow run and retain it across retries. Format5 keeps the predecessor tables for an unused downgrade. A semantic write makes those tables stale, so returning to an old binary after use would require a separate preserving transition. [Migration and rollback tests](/apps/twilight-structure/twilight-dash/cli/src/runs/sqlite/identity-migration.db.test.ts)

Operator-store migration and production remain outside this decision. [Approved import-policy work and verification, 2026-11-02](../../openspec/changes/runtime-write-delivery/verify.md#approved-import-policy-execution-2026-11-02).
