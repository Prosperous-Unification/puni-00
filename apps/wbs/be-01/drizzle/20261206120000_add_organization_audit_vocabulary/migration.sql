CREATE TABLE organization_audit_vocabulary (
 -- Proof: omitting each vocabulary CHECK made the valid-vocabulary-identities negative fail (2026-12-06).
 action TEXT NOT NULL CHECK(typeof(action)='text' AND length(action)>0),
 subject_kind TEXT NOT NULL CHECK(typeof(subject_kind)='text' AND length(subject_kind)>0),
 storage TEXT NOT NULL CHECK(storage IN ('legacy','extension')),
 PRIMARY KEY(action,subject_kind)
);
--> statement-breakpoint
INSERT INTO organization_audit_vocabulary(action,subject_kind,storage)
SELECT actions.action,kinds.subject_kind,'legacy' FROM (
SELECT 'restricted_work_package_recovery' AS action
UNION ALL SELECT 'project_created'
UNION ALL SELECT 'project_renamed'
UNION ALL SELECT 'project_deleted'
UNION ALL SELECT 'work_package_moved'
UNION ALL SELECT 'sso_connection_created'
UNION ALL SELECT 'sso_connection_updated'
UNION ALL SELECT 'sso_connection_deleted'
UNION ALL SELECT 'sso_connection_proven'
UNION ALL SELECT 'sso_enforcement_changed'
UNION ALL SELECT 'provisioning_token_issued'
UNION ALL SELECT 'provisioning_token_rotated'
UNION ALL SELECT 'provisioning_token_revoked'
UNION ALL SELECT 'scim_user_provisioned'
UNION ALL SELECT 'scim_user_updated'
UNION ALL SELECT 'scim_user_deprovisioned'
UNION ALL SELECT 'pending_membership_activated'
UNION ALL SELECT 'session_policy_changed'
UNION ALL SELECT 'machine_credential_created'
UNION ALL SELECT 'machine_credential_rotated'
UNION ALL SELECT 'machine_credential_revoked'
UNION ALL SELECT 'trusted_issuer_registered'
UNION ALL SELECT 'trusted_issuer_removed'
UNION ALL SELECT 'organization_limits_changed'
UNION ALL SELECT 'compute_provider_registered'
UNION ALL SELECT 'compute_provider_updated'
UNION ALL SELECT 'compute_provider_removed'
UNION ALL SELECT 'machine_token_issued'
UNION ALL SELECT 'machine_token_issued_overflow'
UNION ALL SELECT 'agent_pool_created'
UNION ALL SELECT 'agent_pool_revoked'
UNION ALL SELECT 'agent_pool_rekeyed'
UNION ALL SELECT 'directory_capacity_changed'
UNION ALL SELECT 'access_granted'
UNION ALL SELECT 'access_revoked'
UNION ALL SELECT 'access_group_created'
UNION ALL SELECT 'access_group_renamed'
UNION ALL SELECT 'access_group_deleted'
UNION ALL SELECT 'access_group_member_added'
UNION ALL SELECT 'access_group_member_removed'
UNION ALL SELECT 'organization_member_removed'
) AS actions CROSS JOIN (
SELECT 'work_package' AS subject_kind
UNION ALL SELECT 'project'
UNION ALL SELECT 'sso_connection'
UNION ALL SELECT 'provisioning_token'
UNION ALL SELECT 'scim_user'
UNION ALL SELECT 'session_policy'
UNION ALL SELECT 'machine_credential'
UNION ALL SELECT 'trusted_issuer'
UNION ALL SELECT 'organization_limits'
UNION ALL SELECT 'compute_provider'
UNION ALL SELECT 'agent_pool'
UNION ALL SELECT 'resource'
UNION ALL SELECT 'access_grant'
UNION ALL SELECT 'access_group'
UNION ALL SELECT 'organization_member'
) AS kinds;
--> statement-breakpoint
CREATE TABLE organization_audit_extension (
 id TEXT PRIMARY KEY NOT NULL,
 -- Proof: omitting this FK admitted a foreign organization in retains-the-organization-foreign-key (2026-12-06).
 organization_id TEXT NOT NULL REFERENCES organization(id),
 actor_id TEXT NOT NULL,
 action TEXT NOT NULL,
 subject_kind TEXT NOT NULL,
 subject_id TEXT NOT NULL,
 detail TEXT NOT NULL,
 created_at INTEGER NOT NULL
);
--> statement-breakpoint
CREATE INDEX organization_audit_extension_organization_created ON organization_audit_extension(organization_id,created_at);
--> statement-breakpoint
-- Proof: separate legacy-route, machine-route and replacement guard omissions failed valid-vocabulary-identities / prevents-current-routing-substitution (2026-12-06).
CREATE TRIGGER organization_audit_vocabulary_insert BEFORE INSERT ON organization_audit_vocabulary
BEGIN
 SELECT CASE WHEN NEW.storage='legacy' THEN RAISE(ABORT,'legacy audit vocabulary is frozen') END;
 SELECT CASE WHEN NEW.action IN ('machine_token_issued','machine_token_issued_overflow') THEN RAISE(ABORT,'machine token audit remains in legacy storage') END;
 SELECT CASE WHEN EXISTS(SELECT 1 FROM organization_audit_vocabulary WHERE action=NEW.action AND subject_kind=NEW.subject_kind) THEN RAISE(ABORT,'audit vocabulary cannot be replaced') END;
END;
--> statement-breakpoint
-- Proof: omitting this refusal failed prevents-current-routing-substitution (2026-12-06).
CREATE TRIGGER organization_audit_vocabulary_update BEFORE UPDATE ON organization_audit_vocabulary
BEGIN SELECT RAISE(ABORT,'audit vocabulary cannot be updated'); END;
--> statement-breakpoint
-- Proof: separate legacy and referenced-pair guard omissions failed prevents-current-routing-substitution (2026-12-06).
CREATE TRIGGER organization_audit_vocabulary_delete BEFORE DELETE ON organization_audit_vocabulary
BEGIN
 SELECT CASE WHEN OLD.storage='legacy' THEN RAISE(ABORT,'legacy audit vocabulary is frozen') END;
 SELECT CASE WHEN EXISTS(SELECT 1 FROM organization_audit_extension WHERE action=OLD.action AND subject_kind=OLD.subject_kind) THEN RAISE(ABORT,'audit vocabulary still has extension evidence') END;
END;
--> statement-breakpoint
-- Proof: admission and identity guard omissions respectively failed refuses-unregistered-direct-extension and refuses-identity-collisions (2026-12-06).
CREATE TRIGGER organization_audit_extension_insert BEFORE INSERT ON organization_audit_extension
BEGIN
 SELECT CASE WHEN NOT EXISTS(SELECT 1 FROM organization_audit_vocabulary WHERE action=NEW.action AND subject_kind=NEW.subject_kind AND storage='extension') THEN RAISE(ABORT,'audit extension vocabulary is not admitted') END;
 SELECT CASE WHEN EXISTS(SELECT 1 FROM organization_audit WHERE id=NEW.id) OR EXISTS(SELECT 1 FROM organization_audit_extension WHERE id=NEW.id) THEN RAISE(ABORT,'audit identity already exists') END;
END;
--> statement-breakpoint
-- Proof: omitting this refusal failed refuses-unregistered-direct-extension (2026-12-06).
CREATE TRIGGER organization_audit_extension_update BEFORE UPDATE ON organization_audit_extension
BEGIN SELECT RAISE(ABORT,'organization audit extension is append-only'); END;
--> statement-breakpoint
-- Proof: omitting this refusal failed refuses-unregistered-direct-extension (2026-12-06).
CREATE TRIGGER organization_audit_extension_delete BEFORE DELETE ON organization_audit_extension
BEGIN SELECT RAISE(ABORT,'organization audit extension is append-only'); END;
--> statement-breakpoint
-- Proof: omitting this refusal failed refuses-identity-collisions in the legacy write direction (2026-12-06).
CREATE TRIGGER organization_audit_extension_identity BEFORE INSERT ON organization_audit
WHEN EXISTS(SELECT 1 FROM organization_audit_extension WHERE id=NEW.id)
BEGIN SELECT RAISE(ABORT,'audit identity already exists'); END;
--> statement-breakpoint
-- Proof: omitting the extension union failed routes-future-admitted-evidence (2026-12-06).
CREATE VIEW organization_audit_entries AS
SELECT id,organization_id,actor_id,action,subject_kind,subject_id,detail,created_at FROM organization_audit
UNION ALL
SELECT id,organization_id,actor_id,action,subject_kind,subject_id,detail,created_at FROM organization_audit_extension;
--> statement-breakpoint
-- Proof: separate identity/admission omissions failed rejects-replacement-through-the-unified-view / refuses-an-unregistered-write. Removing each dispatch INSERT failed its current/future writer assertion (2026-12-06).
CREATE TRIGGER organization_audit_entries_insert INSTEAD OF INSERT ON organization_audit_entries
BEGIN
 SELECT CASE WHEN EXISTS(SELECT 1 FROM organization_audit WHERE id=NEW.id) OR EXISTS(SELECT 1 FROM organization_audit_extension WHERE id=NEW.id) THEN RAISE(ABORT,'audit identity already exists') END;
 SELECT CASE WHEN NOT EXISTS(SELECT 1 FROM organization_audit_vocabulary WHERE action=NEW.action AND subject_kind=NEW.subject_kind) THEN RAISE(ABORT,'audit vocabulary is not admitted') END;
 INSERT INTO organization_audit(id,organization_id,actor_id,action,subject_kind,subject_id,detail,created_at) SELECT NEW.id,NEW.organization_id,NEW.actor_id,NEW.action,NEW.subject_kind,NEW.subject_id,NEW.detail,NEW.created_at WHERE EXISTS(SELECT 1 FROM organization_audit_vocabulary WHERE action=NEW.action AND subject_kind=NEW.subject_kind AND storage='legacy');
 INSERT INTO organization_audit_extension(id,organization_id,actor_id,action,subject_kind,subject_id,detail,created_at) SELECT NEW.id,NEW.organization_id,NEW.actor_id,NEW.action,NEW.subject_kind,NEW.subject_id,NEW.detail,NEW.created_at WHERE EXISTS(SELECT 1 FROM organization_audit_vocabulary WHERE action=NEW.action AND subject_kind=NEW.subject_kind AND storage='extension');
END;
