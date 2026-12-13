CREATE TABLE step_workflow (
  organization_id TEXT NOT NULL,
  work_package_id TEXT NOT NULL,
  work_item_id TEXT NOT NULL,
  step_id TEXT NOT NULL,
  binding TEXT NOT NULL CHECK (json_valid(binding)),
  PRIMARY KEY (organization_id, work_package_id, work_item_id, step_id)
);
--> statement-breakpoint
CREATE TABLE step_workflow_attempt (
  organization_id TEXT NOT NULL,
  work_package_id TEXT NOT NULL,
  person_id TEXT NOT NULL,
  claim_id TEXT NOT NULL,
  binding TEXT NOT NULL CHECK (json_valid(binding)),
  completion TEXT CHECK (completion IS NULL OR json_valid(completion)),
  PRIMARY KEY (organization_id, work_package_id, person_id, claim_id),
  FOREIGN KEY (organization_id, work_package_id, person_id, claim_id)
    REFERENCES runtime_claim_binding(organization_id, work_package_id, person_id, claim_id)
);
--> statement-breakpoint
CREATE TRIGGER step_workflow_attempt_no_delete BEFORE DELETE ON step_workflow_attempt
BEGIN
  SELECT RAISE(ABORT, 'workflow attempt history is immutable');
END;
--> statement-breakpoint
CREATE TRIGGER step_workflow_attempt_completion_once BEFORE UPDATE ON step_workflow_attempt
WHEN NEW.organization_id IS NOT OLD.organization_id
  OR NEW.work_package_id IS NOT OLD.work_package_id
  OR NEW.person_id IS NOT OLD.person_id
  OR NEW.claim_id IS NOT OLD.claim_id
  OR NEW.binding IS NOT OLD.binding
  OR OLD.completion IS NOT NULL
  OR NEW.completion IS NULL
BEGIN
  SELECT RAISE(ABORT, 'workflow attempt history is immutable');
END;
