CREATE INDEX step_workflow_attempt_node ON step_workflow_attempt (
  organization_id,
  work_package_id,
  person_id,
  json_extract(binding, '$.workItemId'),
  json_extract(binding, '$.stepId')
);
