import { expect, test } from 'bun:test';

import { PLAN_COMMAND_KINDS } from '../commands/definitions';
import {
  type PlanCommandsBody,
  planCommandsBody,
  type PlanCommandWire,
} from './plan-command-shapes';
import { validateSchema } from './schema-shape';

const commands: PlanCommandWire[] = [
  { kind: 'createWorkItem' },
  { kind: 'patchWorkItem', patch: {} },
  { kind: 'moveWorkItem' },
  { kind: 'duplicateWorkItem' },
  { kind: 'deleteWorkItem' },
  { kind: 'setEstimate', stepId: 's', days: { optimistic: 1, realistic: 2, pessimistic: 3 } },
  { kind: 'clearEstimate', stepId: 's' },
  { kind: 'setActual', stepId: 's', days: -1 },
  { kind: 'clearActual', stepId: 's' },
  { kind: 'setProgress', stepId: 's', state: 'done' },
  { kind: 'setStepBlocked', stepId: 's', isBlocked: true },
  { kind: 'clearProgress', stepId: 's' },
  { kind: 'startAttempt', stepNodeId: 'sn1.w.s', at: 1, reference: 'PR #12' },
  { kind: 'endAttempt', stepId: 's', outcome: 'failed', note: 'flaky' },
  { kind: 'removeAttempt', stepId: 's', attemptNumber: 2 },
  { kind: 'setStatus', status: 'done' },
  { kind: 'setMeasure', stepId: 's', metric: 'future', value: -1 },
  { kind: 'clearMeasure', stepId: 's', metric: 'future' },
  {
    kind: 'setMeasureEstimate',
    stepId: 's',
    measure: 'tokens',
    estimate: { optimistic: 1, realistic: 2, pessimistic: 3 },
  },
  { kind: 'clearMeasureEstimate', stepId: 's', measure: 'tokens' },
  { kind: 'setBudget', workItemId: 'w', measure: 'tokens', cap: 10, policy: 'strict' },
  { kind: 'clearBudget', workItemId: 'w', measure: 'tokens' },
  { kind: 'setAssignee', stepId: 's' },
  { kind: 'assignSubtree', stepId: 's', personId: null },
  { kind: 'claimWorkItem', workItemId: 'w', personId: 'p' },
  { kind: 'releaseWorkItem', workItemId: 'w', personId: 'p' },
  { kind: 'addDependency' },
  { kind: 'removeDependency' },
  {
    kind: 'addTypedDependency',
    predecessor: { scope: 'whole', workItemId: 'a' },
    successor: { scope: 'whole', workItemId: 'b' },
    type: 'FS',
  },
  {
    kind: 'updateTypedDependency',
    dependencyId: 'd',
    predecessor: { scope: 'whole', workItemId: 'a' },
    successor: { scope: 'whole', workItemId: 'b' },
    type: 'FS',
  },
  { kind: 'removeTypedDependency', dependencyId: 'd' },
  { kind: 'arrangeBySchedule' },
  { kind: 'freezeWorkPackage' },
  { kind: 'unfreezeWorkPackage' },
  { kind: 'unfreezeWorkItem' },
  { kind: 'setCapacity', size: null },
  { kind: 'setResourceCapacity', resourceId: 'r', units: null },
  { kind: 'setDirectoryCapacity', resourceId: 'r', units: 1 },
  { kind: 'setDemand', workItemId: 'w', resourceId: 'r', units: 1 },
  { kind: 'setStepAllowance', stepId: 's', allowancePercent: 30 },
  { kind: 'setPriorityBands', bands: [{ startsAt: -1, defaultValue: 2, label: ' ' }] },
  { kind: 'createTeam', name: ' ' },
  { kind: 'patchTeam', patch: {} },
  { kind: 'deleteTeam' },
  { kind: 'createPerson', name: ' ' },
  { kind: 'patchPerson', patch: { kind: 'future' } },
  { kind: 'deletePerson' },
  { kind: 'createTag', name: 'x' },
  { kind: 'patchTag', name: 'x' },
  { kind: 'deleteTag' },
  { kind: 'createService', name: 'x' },
  { kind: 'patchService', name: 'x' },
  { kind: 'deleteService' },
  { kind: 'createWorkItemType', name: 'x' },
  { kind: 'patchWorkItemType', name: 'x' },
  { kind: 'deleteWorkItemType' },
  { kind: 'createResource', name: 'GPU', resourceKind: 'exclusive', unitLabel: 'card' },
  { kind: 'patchResource', resourceId: 'r', patch: { unitLabel: 'cards' } },
  { kind: 'deleteResource', resourceId: 'r' },
  {
    kind: 'createMeasure',
    key: 'tokens',
    name: 'Tokens',
    unit: 'tokens',
    measureKind: 'count',
    scale: 'integer',
  },
  { kind: 'patchMeasure', measureId: 'm', patch: { threePoint: true } },
  { kind: 'deleteMeasure', measureId: 'm' },
];

test('validates all structural wire arms without applying semantic defaults or a batch cap', async () => {
  const sampledKinds = commands.map((command) => command.kind);
  expect(sampledKinds.sort()).toEqual([...PLAN_COMMAND_KINDS].sort());
  // Proof: a spurious required field on setStepAllowance passed the 46-example suite.
  for (const command of commands) {
    expect(await validateSchema(planCommandsBody, { commands: [command] })).toEqual({
      value: { commands: [command] },
    });
  }
  const batch = {
    commands: Array.from({ length: 201 }, () => ({ kind: 'freezeWorkPackage' as const })),
  };
  expect(await validateSchema(planCommandsBody, batch)).toEqual({ value: batch });
  expect(await validateSchema(planCommandsBody, { commands: [] })).toEqual({
    value: { commands: [] },
  });
});

test('preserves optional fields, nulls and unresolved references without normalization', async () => {
  const command: PlanCommandWire = {
    kind: 'patchWorkItem',
    workItemId: '',
    workItemRef: 'unresolved',
    patch: {
      name: ' ',
      notes: ' ',
      startNoEarlierThan: 'not-a-date',
      startNoEarlierThanReason: ' ',
      priority: null,
      serviceTeamId: null,
      maxParallel: -1,
      teamIds: ['x', 'x'],
      tagIds: [],
      serviceIds: [],
      typeIds: [],
      teamRefs: ['new'],
      tagRefs: [],
      serviceRefs: [],
      typeRefs: [],
      externalRefs: [{ systemId: 'unresolved', url: 'not-a-url' }],
    },
  };
  expect(await validateSchema(planCommandsBody, { commands: [command] })).toEqual({
    value: { commands: [command] },
  });
  for (const command of [
    {
      kind: 'createWorkItem',
      parentId: null,
      afterId: null,
      priority: null,
      ref: 'new',
      name: '',
      notes: '',
    },
    { kind: 'setAssignee', stepId: 's', personId: null, personRef: 'unresolved' },
    { kind: 'patchTeam', teamRef: 'new', patch: { name: '', serviceIds: ['x'] } },
    {
      kind: 'createPerson',
      ref: 'new',
      name: 'x',
      teamIds: [],
      teamRefs: ['new'],
      personKind: 'future',
    },
  ] satisfies PlanCommandWire[])
    expect(await validateSchema(planCommandsBody, { commands: [command] })).toEqual({
      value: { commands: [command] },
    });
});

// Proof: changing the production batch to commands:unknown[] admitted the invented kind here.
test('rejects malformed structures and nested extras including derived numbering', async () => {
  for (const command of [
    { kind: 'invented' },
    { kind: 'createPerson', name: 'x', personKind: 1 },
    { kind: 'setActual', stepId: 's', days: '1' },
    { kind: 'setProgress', stepId: 's', state: 'not_started' },
    { kind: 'setStepBlocked', stepId: 's' },
    { kind: 'setStepBlocked', stepId: 's', isBlocked: 'true' },
    { kind: 'deleteWorkItem', strategy: 'unknown' },
    { kind: 'createWorkItem', number: '001' },
    { kind: 'createWorkItem', frozenNumber: '001' },
    { kind: 'patchWorkItem', patch: { frozenNumber: '001' } },
    { kind: 'patchWorkItem', patch: [] },
    { kind: 'patchWorkItem', patch: { externalRefs: [{ systemId: 'x', url: 'x', extra: 1 }] } },
    { kind: 'patchWorkItem', patch: { extra: 1 } },
    {
      kind: 'setEstimate',
      stepId: 's',
      days: { optimistic: 1, realistic: 2, pessimistic: 3, extra: 1 },
    },
    { kind: 'setPriorityBands', bands: [{ startsAt: 1, defaultValue: 1, label: 'x', extra: 1 }] },
    { kind: 'patchTeam', patch: { extra: 1 } },
    { kind: 'patchPerson', patch: { kind: 42 } },
    { kind: 'deletePerson', cascade: 'true' },
    { kind: 'freezeWorkPackage', extra: 1 },
  ])
    expect((await validateSchema(planCommandsBody, { commands: [command] })).issues).toBeDefined();
  for (const body of [{ commands: 'bad' }, { commands: [], extra: 1 }, []])
    expect((await validateSchema(planCommandsBody, body)).issues).toBeDefined();
});

test('emits inline MCP-readable command branches with real nested patch and estimate properties', () => {
  interface Descriptor {
    description?: string;
    properties?: Record<string, Descriptor>;
    items?: Descriptor;
    anyOf?: Descriptor[];
    const?: string;
    required?: string[];
    type?: string;
  }
  const descriptor = planCommandsBody.jsonSchema as Descriptor;
  expect(JSON.stringify(descriptor)).not.toContain('"$ref"');
  const branches = descriptor.properties?.['commands']?.items?.anyOf;
  if (branches === undefined) throw new Error('Missing command alternatives');
  const emittedKinds = branches.map((branch) => branch.properties?.['kind']?.const);
  expect(emittedKinds.sort()).toEqual(commands.map((command) => command.kind).sort());
  const find = (kind: string) =>
    branches.find((branch) => branch.properties?.['kind']?.const === kind);
  // Proof: emptying the production createWorkItem description failed here with received "".
  expect(find('createWorkItem')?.description).toBe(
    'Add a work item. `ref` names it for the rest of this batch.',
  );
  expect(
    find('patchWorkItem')?.properties?.['patch']?.properties?.['externalRefs']?.items?.properties,
  ).toEqual({
    systemId: { type: 'string' },
    url: { type: 'string' },
    name: { type: 'string' },
  });
  // And `name` is the one of the three an MCP consumer may leave out: naming a
  // link is the reader's to do, and be-01 stores `''` for a ref stated without
  // one. Asserted rather than left to the shape's spelling, because `'name?'`
  // and `name` differ by one character in the source and by a required field on
  // the wire.
  expect(
    find('patchWorkItem')?.properties?.['patch']?.properties?.['externalRefs']?.items?.required,
  ).toEqual(['systemId', 'url']);
  // Proof: replacing the production unit wording with configured unit failed these assertions.
  expect(find('setEstimate')?.description).toContain('workdays');
  expect(find('setEstimate')?.description).toContain('whole minutes');
  expect(find('setEstimate')?.properties?.['days']?.required).toEqual([
    'optimistic',
    'pessimistic',
    'realistic',
  ]);
  expect(find('setAssignee')?.required).not.toContain('personId');
  expect(find('assignSubtree')?.required).toContain('stepId');
  expect(find('claimWorkItem')?.properties?.['assign']).toEqual({ type: 'boolean' });
  expect(find('deleteService')?.properties?.['cascade']).toEqual({ type: 'boolean' });
});

export function commandTypes(command: PlanCommandWire) {
  if (command.kind === 'setAssignee') {
    const _id: string | null | undefined = command.personId;
  }
  if (command.kind === 'patchWorkItem') {
    const _refs: { systemId: string; url: string }[] | undefined = command.patch.externalRefs;
    // @ts-expect-error Numbering is derived and never part of a writable patch.
    const _frozenNumber: unknown = command.patch.frozenNumber;
  }
  // @ts-expect-error Commands retain their finite discriminated vocabulary.
  const _invented: PlanCommandWire = { kind: 'invented' };
  const wrongEstimate = {
    kind: 'setEstimate' as const,
    stepId: 's',
    days: { optimistic: '1', realistic: 2, pessimistic: 3 },
  };
  // @ts-expect-error Estimate days retain the three numeric fields.
  const _estimate: PlanCommandWire = wrongEstimate;
  // @ts-expect-error The inferred batch keeps the command vocabulary rather than an unknown list.
  const _batch: PlanCommandsBody = { commands: [{ kind: 'invented' }] };
}

test('retains the nullable deadline wire field without taking over date semantics', async () => {
  for (const deadline of [null, '2026-09-07', 'not-a-date']) {
    const command = { kind: 'patchWorkItem', patch: { deadline } } as const;
    expect(await validateSchema(planCommandsBody, { commands: [command] })).toEqual({
      value: { commands: [command] },
    });
  }
});

test('retains explicitly scoped typed endpoints on the wire', async () => {
  const command = {
    kind: 'addTypedDependency',
    predecessor: { workPackageId: 'predecessor-work-package', scope: 'whole', workItemId: 'a' },
    successor: { workPackageId: 'owner', scope: 'node', stepNodeId: 'sn1.b.s' },
    type: 'FS',
  } as const;
  expect(await validateSchema(planCommandsBody, { commands: [command] })).toEqual({
    value: { commands: [command] },
  });
  expect(
    (
      await validateSchema(planCommandsBody, {
        commands: [
          {
            ...command,
            predecessor: { ...command.predecessor, workPackageId: 7 },
          },
        ],
      })
    ).issues,
  ).toBeDefined();
});

// Proof: the original standalone declaration made this real import compile twice instead of once.
test('compiles only the production command batch when the module is loaded', async () => {
  const module = new URL('./plan-command-shapes.ts', import.meta.url).pathname;
  const script = `
    const { Ajv2020 } = await import('ajv/dist/2020.js');
    const compile = Ajv2020.prototype.compile;
    let compilations = 0;
    let compiledSchema;
    Ajv2020.prototype.compile = function (...args) {
      compilations++;
      compiledSchema = args[0];
      return Reflect.apply(compile, this, args);
    };
    const { planCommandsBody } = await import(${JSON.stringify(module)});
    console.log(JSON.stringify({
      compilations,
      compiledBatch: JSON.stringify(compiledSchema) === JSON.stringify(planCommandsBody.jsonSchema),
    }));
  `;
  const child = Bun.spawn([process.execPath, '-e', script], {
    stdout: 'pipe',
    stderr: 'pipe',
    env: { ...process.env, NODE_ENV: 'production' },
  });
  const [out, err, code] = await Promise.all([
    new Response(child.stdout).text(),
    new Response(child.stderr).text(),
    child.exited,
  ]);
  if (code !== 0) throw new Error(`loading the command batch failed: ${err}`);
  expect(JSON.parse(out)).toEqual({ compilations: 1, compiledBatch: true });
});
