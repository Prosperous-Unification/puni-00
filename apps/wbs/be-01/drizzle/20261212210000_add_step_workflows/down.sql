CREATE TABLE step_workflow_down_guard (checked INTEGER NOT NULL);
--> statement-breakpoint
CREATE TRIGGER step_workflow_down_refusal BEFORE INSERT ON step_workflow_down_guard
WHEN EXISTS (SELECT 1 FROM step_workflow) OR EXISTS (SELECT 1 FROM step_workflow_attempt)
BEGIN
  SELECT RAISE(ABORT, 'workflow bindings and attempt history require current schema');
END;
--> statement-breakpoint
INSERT INTO step_workflow_down_guard VALUES (1);
--> statement-breakpoint
DROP TRIGGER step_workflow_down_refusal;
--> statement-breakpoint
DROP TABLE step_workflow_down_guard;
--> statement-breakpoint
DROP TRIGGER step_workflow_attempt_completion_once;
--> statement-breakpoint
DROP TRIGGER step_workflow_attempt_no_delete;
--> statement-breakpoint
DROP TABLE step_workflow_attempt;
--> statement-breakpoint
DROP TABLE step_workflow;
