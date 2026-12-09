import { SETTABLE_STATUSES, STEP_STATES } from '@wbs/domain/progress';
import { type } from 'arktype';
import { expect, test } from 'bun:test';

import { planCommandsBody } from '../http/plan-command-shapes';
import {
  commandDefinitions,
  defineCommand,
  PLAN_COMMAND_KINDS,
  type PlanCommandKind,
  type PlanCommandWire,
} from './definitions';

const PINNED_COMMAND_KINDS = [
  'createWorkItem',
  'patchWorkItem',
  'moveWorkItem',
  'duplicateWorkItem',
  'deleteWorkItem',
  'setEstimate',
  'clearEstimate',
  'setActual',
  'clearActual',
  'setProgress',
  'setStepBlocked',
  'clearProgress',
  'startAttempt',
  'endAttempt',
  'removeAttempt',
  'setStatus',
  'setMeasure',
  'clearMeasure',
  'setMeasureEstimate',
  'clearMeasureEstimate',
  'setBudget',
  'clearBudget',
  'setAssignee',
  'assignSubtree',
  'claimWorkItem',
  'releaseWorkItem',
  'addDependency',
  'removeDependency',
  'addTypedDependency',
  'updateTypedDependency',
  'removeTypedDependency',
  'arrangeBySchedule',
  'freezeWorkPackage',
  'unfreezeWorkPackage',
  'unfreezeWorkItem',
  'setCapacity',
  'setResourceCapacity',
  'setDemand',
  'setDirectoryCapacity',
  'setStepAllowance',
  'setPriorityBands',
  'createTeam',
  'patchTeam',
  'deleteTeam',
  'createPerson',
  'patchPerson',
  'deletePerson',
  'createTag',
  'patchTag',
  'deleteTag',
  'createService',
  'patchService',
  'deleteService',
  'createWorkItemType',
  'patchWorkItemType',
  'deleteWorkItemType',
  'createResource',
  'patchResource',
  'deleteResource',
  'createMeasure',
  'patchMeasure',
  'deleteMeasure',
] as const satisfies readonly PlanCommandWire['kind'][];

interface CommandDescriptor {
  properties?: {
    kind?: { const?: string };
    status?: { enum?: string[] };
    state?: { enum?: string[] };
    commands?: { items?: { anyOf?: CommandDescriptor[] } };
  };
}

test('pins every current structural command kind independently of its declaration', () => {
  const descriptor = planCommandsBody.jsonSchema as CommandDescriptor;
  const branches = descriptor.properties?.commands?.items?.anyOf;
  if (branches === undefined) throw new Error('Missing command alternatives');
  const emittedKinds = branches.map((branch) => branch.properties?.kind?.const);

  // Proof: deleting the production clearMeasure arm failed this assertion with the expected
  // set containing "clearMeasure" and the received set omitting it.
  expect(new Set(emittedKinds)).toEqual(new Set(PINNED_COMMAND_KINDS));
  expect(emittedKinds).toHaveLength(PINNED_COMMAND_KINDS.length);
  expect(new Set<string>(PLAN_COMMAND_KINDS)).toEqual(new Set(PINNED_COMMAND_KINDS));
});

test('publishes the writable row statuses and step states on their respective commands', () => {
  const descriptor = planCommandsBody.jsonSchema as CommandDescriptor;
  const branches = descriptor.properties?.commands?.items?.anyOf;
  const fields = (kind: PlanCommandKind) =>
    branches?.find((branch) => branch.properties?.kind?.const === kind)?.properties;
  // Proof: dropping in_progress from the advertised command passed the old descriptor checks.
  expect(fields('setStatus')?.status?.enum).toEqual([...SETTABLE_STATUSES].sort());
  expect(fields('setProgress')?.state?.enum).toEqual([...STEP_STATES].sort());
});

test('definition key agrees with its discriminator', () => {
  for (const [kind, definition] of Object.entries(commandDefinitions)) {
    const descriptor = definition.schema.toJsonSchema() as CommandDescriptor;
    // Proof: renaming the production createWorkItem key to createWorkItemWrong failed here with received "createWorkItem".
    expect(descriptor.properties?.kind?.const).toBe(kind);
  }
});

export function definitionTypeCases() {
  // Proof: removing MatchingKind made this compile fixture fail with TS2578.
  // @ts-expect-error A definition key must agree with its schema discriminator.
  defineCommand('setMeasure', {
    schema: type({ kind: "'clearMeasure'", stepId: 'string', metric: 'string' }),
    scope: 'work_package',
    description: 'Wrongly binds clearMeasure under setMeasure.',
  });
  const kind: PlanCommandKind = 'clearMeasure';
  return kind;
}
