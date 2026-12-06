CREATE TEMP TABLE _audit_extension_down_refusal(message TEXT NOT NULL);
--> statement-breakpoint
CREATE TEMP TRIGGER _audit_extension_down_refuse BEFORE INSERT ON _audit_extension_down_refusal BEGIN SELECT RAISE(ABORT,NEW.message); END;
--> statement-breakpoint
-- Proof: removing the extension-evidence refusal failed refuses-schema-rollback-before-effects, comparing the full physical state and ledger (2026-12-06).
INSERT INTO _audit_extension_down_refusal SELECT 'audit rollback refuses extension evidence' WHERE EXISTS(SELECT 1 FROM organization_audit_extension);
--> statement-breakpoint
DROP TABLE temp._audit_extension_down_refusal;
--> statement-breakpoint
DROP VIEW organization_audit_entries;
--> statement-breakpoint
DROP TRIGGER organization_audit_extension_identity;
--> statement-breakpoint
DROP TABLE organization_audit_extension;
--> statement-breakpoint
DROP TABLE organization_audit_vocabulary;
