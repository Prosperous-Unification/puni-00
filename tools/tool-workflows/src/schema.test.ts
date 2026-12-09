import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

import { type } from 'arktype';
import { expect, test } from 'bun:test';

test('the twilight schema orders design before tasks and verification after them', () => {
  const schema = Bun.YAML.parse(
    readFileSync(
      resolve(import.meta.dir, '../../../openspec/schemas/twilight-v1/schema.yaml'),
      'utf8',
    ),
  ) as {
    artifacts: { id: string; requires: string[]; instruction: string }[];
    apply: { requires: string[] };
  };
  const requires = new Map(schema.artifacts.map((entry) => [entry.id, entry.requires]));
  expect(requires.get('tasks')).toEqual(['intent', 'specs', 'design']);
  expect(requires.get('verify')).toEqual(['tasks']);
  expect(schema.apply.requires).toEqual(['intent', 'specs', 'tasks']);
});

test('the scheduled development sweep resolves a human allowance and a distinct budget for each occurrence', () => {
  const profile = type({
    scheduledSweeps: { workflow: 'string', enabledByFloor: 'string' },
    triggerWorkflows: { '[string]': 'unknown' },
    triggerEnvelopes: { '[string]': 'unknown' },
    repositoryFloor: { revisions: { '[string]': 'unknown' } },
    profiles: { '[string]': 'unknown' },
  }).assert(
    Bun.YAML.parse(
      readFileSync(
        resolve(import.meta.dir, '../../../openspec/schemas/twilight-v1/execution.yaml'),
        'utf8',
      ),
    ),
  );
  const sweep = profile.scheduledSweeps;
  expect(sweep.workflow).toBe('dev-sweep');
  expect(sweep.enabledByFloor).toBe('personal-delivery');
  const workflow = type({
    enabledByFloor: 'string',
    admission: { envelope: 'string', budgetAccount: 'string' },
  }).assert(profile.triggerWorkflows[sweep.workflow]);
  expect(workflow.enabledByFloor).toBe(sweep.enabledByFloor);
  expect(Object.hasOwn(profile.repositoryFloor.revisions, sweep.enabledByFloor)).toBe(true);
  // Proof: substituting same-run in the shipped YAML failed this assertion.
  expect(workflow.admission.budgetAccount).toBe('per-occurrence');
  const envelope = type({
    decidedBy: 'string',
    profile: 'string',
    allowance: { tokens: 'number' },
  }).assert(profile.triggerEnvelopes[workflow.admission.envelope]);
  expect(envelope.decidedBy).toBe('human');
  expect(profile.profiles[envelope.profile]).toBeObject();
  expect(envelope.allowance.tokens).toBeGreaterThan(0);
});
