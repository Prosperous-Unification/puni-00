# Additive organization audit bridge

## Storage and transaction owner

The new migration adds organization_audit_vocabulary, organization_audit_extension and organization_audit_entries. The vocabulary keys each action/subject-kind pair and fixes its destination (legacy or extension). It seeds the exact legacy cross-product, with no extension pairs. Rows cannot be replaced or updated; legacy pairs cannot be removed. Extension pairs can be removed only while unreferenced. Future forward migrations INSERT extension pairs, and their down scripts DELETE exactly those pairs; the guard refuses while evidence uses one.

organization_audit_entries unions both stores and orders at the reader by created_at then id. An INSTEAD OF INSERT trigger dispatches exactly one row according to the vocabulary. appendOrganizationAudit keeps its closed action/kind input, secret check and caller-owned transaction, using that view. Existing direct legacy writers, especially machine-token quota/deduplication, remain unchanged. No current pair can be reassigned, and no existing action is diverted. Cross-store id collisions fail in both directions; extension replacement, update and deletion fail. The schema's down script checks extension emptiness before dropping only new objects. Legacy rows written during overlap survive rollback.

## Read contract

OrganizationAuditRecord remains the closed known record used by writers and memory conformance fixtures. OrganizationAuditEntry is a separate discriminated read union: known evidence carries the existing record, and opaque evidence retains common identity and literal action/kind without interpreting or exposing its detail. JSON must still be an object even for an opaque row; malformed storage throws rather than silently disappearing. Known detail must satisfy its flat value contract. No authority is inferred from a future action.

## Release sequence and explicit limits

Release A adds the bridge and the empty extension vocabulary. Its actual writes are still visible to the pre-bridge reader. This is the only release implemented here. Later release B may add a new typed action and extension vocabulary only after every serving audit reader and rollback candidate is A-compatible. A's reader then represents B's new rows as opaque and its writers continue unchanged.

There is no operational reader-cohort admission owner in current deployment capability discovery; it only proves migration capture/restore support. The initially empty extension vocabulary is the production write gate in A, not evidence that B is safe to activate. No migration-presence inference, environment switch or automatic enabling is added. Until a deployment owner proves the A-compatible reader/rollback floor, B remains unsupported. The tests simulate the two releases on exclusively owned local stores and do not certify deployed readiness.

## Compatibility and integration

Update the real ordinary catalogue builder with the additive migration and adjust only ordinary current-ledger assertions. Historical/custody-specific predecessor lanes remain pinned. The Project administration fixture deliberately retains its Space/legacy-step epoch and overlays only the independent additive audit bridge, asserting that exact sparse ledger, because it invokes current audited writers. Known project conformance fixtures explicitly unwrap known read entries and reject unexpected opaque evidence. The public read contract changes deliberately; there is no current mounted audit-list consumer in the inspected source. No duplicate audit implementation is added.

## Assumptions

Action and subject-kind vocabulary is descriptive, not authority. Current legacy admission is the cross-product of its CHECK lists. The extension starts empty and no current machine-token issuance pair moves. Existing store writers continue to use the helper's secret check; this change does not promise that arbitrary direct SQL is a safe application writer. The new table retains organization ownership and evidence retention.
