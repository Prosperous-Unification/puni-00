import { formatStepNodeId } from '@wbs/domain';
import { inMemoryPlanEvents } from '@wbs/store-memory/history-fixture';
import { describe, expect, it } from 'bun:test';
import { DiBag } from 'di-bag';

import { type PlanEvent, projectPlanEvents } from '../../ports/plan-event-values';
import { installPlanEvent } from './check';
import { PLAN_EVENT_LABEL } from './contract';
import { planEventModule } from './module';

const completeHost = () =>
  DiBag.createBuilder()
    .withInstalledModules([planEventModule])
    .withServices({
      planEventStore: DiBag.createProvider(() => inMemoryPlanEvents(), {
        factoryReturnKind: 'sync-value',
      }),
    })
    .buildContainer();

describe('the Plan event module', () => {
  it('keeps the repository ordering and prunes by age', async () => {
    const events = inMemoryPlanEvents([
      {
        id: 'old',
        workPackageId: 'work-package-1',
        userId: 'owner',
        kind: 'edit',
        label: 'old',
        workItemId: null,
        stepId: null,
        before: null,
        after: null,
        createdAt: 0,
      },
      {
        id: 'recent',
        workPackageId: 'work-package-1',
        userId: 'owner',
        kind: 'edit',
        label: 'recent',
        workItemId: null,
        stepId: null,
        before: null,
        after: null,
        createdAt: 36 * 60 * 60 * 1_000,
      },
      {
        id: 'new',
        workPackageId: 'work-package-1',
        userId: 'owner',
        kind: 'edit',
        label: 'new',
        workItemId: null,
        stepId: null,
        before: null,
        after: null,
        createdAt: 2 * 24 * 60 * 60 * 1_000,
      },
    ]);
    const { planEvents } = installPlanEvent({ events });
    expect((await planEvents.readHistory('work-package-1', {})).map((event) => event.id)).toEqual([
      'new',
      'recent',
      'old',
    ]);
    expect(await planEvents.pruneHistory(2 * 24 * 60 * 60 * 1_000, 1)).toBe(1);
    expect((await planEvents.readHistory('work-package-1', {})).map((event) => event.id)).toEqual([
      'new',
      'recent',
    ]);
  });

  it('exports only the resource', () => {
    const exposed: object = installPlanEvent({ events: inMemoryPlanEvents() });
    expect(Object.keys(exposed)).toEqual(['planEvents']);
    expect(
      Object.values(exposed).every((value) => !(value instanceof Object && 'resolve' in value)),
    ).toBe(true);
  });

  it('keeps the private binding out of the host graph', () => {
    const host = completeHost();
    expect(() =>
      (host as unknown as { resolve: (key: string) => unknown }).resolve('planEventSettings'),
    ).toThrow('DI_BAG_UNKNOWN_SERVICE_KEY: Service "planEventSettings" is not registered.');
  });

  it('labels the private binding', () => {
    expect(
      completeHost()
        .graphSnapshot()
        .bindings.map((binding) => binding.bindingLabel),
    ).toContain(`${PLAN_EVENT_LABEL}/planEventSettings`);
  });

  it('names the missing requirement', () => {
    const partial = DiBag.createBuilder().withInstalledModules([planEventModule]) as unknown as {
      buildContainer: () => { resolve: (key: string) => unknown };
    };
    expect(() => partial.buildContainer().resolve('planEvents')).toThrow(
      `Cannot resolve "${PLAN_EVENT_LABEL}/planEventSettings": dependency "planEventStore" is not registered. Resolution path: planEvents -> ${PLAN_EVENT_LABEL}/planEventSettings -> planEventStore.`,
    );
  });
});

describe('historical Plan Event Step identities', () => {
  const captured = '14c4fe35-85e2-492e-935b-7ae793ed79ad';
  const survivor = '84de071d-60ad-4141-962e-b5d5f08c9529';
  const leaf = '29d87f51-7d66-4a8c-afcc-96f86a6c1074';
  const aliases = [{ oldStepId: captured, stepId: survivor }];

  function recorded(before: unknown, after: unknown = null): PlanEvent {
    return {
      id: 'event',
      workPackageId: 'package',
      userId: 'owner',
      kind: 'archived-kind',
      label: captured,
      workItemId: leaf,
      stepId: captured,
      before,
      after,
      createdAt: 42,
    };
  }

  const pointCommands = [
    'set_estimate',
    'clear_estimate',
    'set_actual',
    'clear_actual',
    'set_measure',
    'clear_measure',
    'set_measure_estimate',
    'clear_measure_estimate',
    'set_progress',
    'clear_progress',
    'replace_blockage',
    'assign',
    'remove_attempt',
    'set_step_allowance',
  ] as const;
  for (const command of pointCommands)
    it(`projects the recorded Step in ${command}`, () => {
      const body = { do: command, stepId: captured, note: captured };
      expect(projectPlanEvents([recorded(body)], aliases)).toEqual([
        { ...recorded({ ...body, stepId: survivor }), stepId: survivor },
      ]);
    });

  function facts(stepId: string) {
    const fact = { workItemId: leaf, stepId, note: captured };
    const deletionState = {
      blockages: [fact],
      handedBlockages: [fact],
      parentBlockages: [fact],
      restoredParentProgress: [fact],
    };
    const dependency = {
      id: captured,
      projectId: 'recorded-project',
      predecessor: { ...fact, scope: 'node', projectId: 'recorded-project' },
      successor: { ...fact, scope: 'descendant-step' },
    };
    const whole = {
      ...dependency,
      successor: { scope: 'whole', workItemId: leaf, stepId: captured },
    };
    const claim = { ...fact, id: captured, personId: captured };
    return {
      do: 'batch',
      note: captured,
      steps: [
        { do: 'restore_attempt', attempt: fact },
        { do: 'add_claims', claims: [claim, { ...claim, stepId: null }], stated: [fact] },
        { do: 'remove_claims', claims: [claim], cleared: [fact], reason: 'lease_expired' },
        { do: 'move_claims', claims: [claim] },
        { do: 'move', expectedProgress: [fact] },
        {
          do: 'delete_subtree',
          setEstimates: [fact],
          setActuals: [fact],
          setProgress: [fact],
          setMeasures: [fact],
          setAttempts: [fact],
          setMeasureEstimates: [fact],
          deletionState,
        },
        {
          do: 'restore_subtree',
          estimates: [fact],
          actuals: [fact],
          progress: [fact],
          measures: [fact],
          attempts: [fact],
          issuedAttemptNumbers: [fact],
          assignments: [fact],
          removedEstimates: [fact],
          removedActuals: [fact],
          removedProgress: [fact],
          removedMeasures: [fact],
          removedAttempts: [fact],
          measureEstimates: [fact],
          removedMeasureEstimates: [fact],
          stepNodeMapping: [
            {
              from: formatStepNodeId({ workItemId: leaf, stepId }),
              to: formatStepNodeId({ workItemId: 'ee51b0ef-4ce7-418b-babf-592b869a64d8', stepId }),
            },
          ],
          deletionState,
        },
        {
          do: 'transition_first_child',
          record: { version: 2, stepIds: [stepId], blockages: [fact] },
          localDependencies: [dependency],
        },
        { do: 'add_typed_dependency', dependency: whole },
        { do: 'remove_typed_dependency', dependency },
        { do: 'update_typed_dependency', from: dependency, to: whole },
        {
          do: 'transition_incident_nodes',
          projectId: 'recorded-project',
          structural: { do: 'batch', steps: [{ do: 'set_step_allowance', stepId }] },
          receipts: [
            {
              from: { dependency, createdAt: 1 },
              to: { dependency: whole, createdAt: 1 },
            },
          ],
        },
        { do: 'future_command', stepId: captured },
        { do: 'patch', patch: { stepId: captured } },
      ],
    };
  }

  it('projects typed historical fact and relationship sites without rewriting opaque fields', () => {
    const body = facts(captured);
    const original = recorded(body, body);
    const expected = facts(survivor);
    expect(projectPlanEvents([original], aliases)).toEqual([
      { ...recorded(expected, expected), stepId: survivor },
    ]);
    expect(original).toEqual(recorded(facts(captured), facts(captured)));
  });

  it('reads local and cross-package dependency snapshots in either recorded package spelling', () => {
    const relationships = (stepId: string) => {
      const from = { scope: 'node', workItemId: leaf, stepId };
      const to = { scope: 'descendant-step', workItemId: 'parent', stepId };
      return {
        do: 'batch',
        steps: [
          {
            do: 'add_typed_dependency',
            dependency: {
              id: 'local',
              projectId: 'owner',
              type: 'FS',
              predecessor: from,
              successor: to,
            },
          },
          {
            do: 'remove_typed_dependency',
            dependency: {
              id: 'connected',
              projectId: 'owner',
              type: 'SS',
              predecessor: { ...from, projectId: 'neighbor' },
              successor: { ...to, projectId: 'owner' },
            },
          },
          {
            do: 'add_typed_dependency',
            dependency: {
              id: 'current-owner',
              workPackageId: 'owner',
              type: 'FF',
              predecessor: { ...from, workPackageId: 'neighbor' },
              successor: { scope: 'whole', workItemId: 'parent', workPackageId: 'owner' },
            },
          },
        ],
      };
    };
    expect(projectPlanEvents([recorded(relationships(captured))], aliases)).toEqual([
      { ...recorded(relationships(survivor)), stepId: survivor },
    ]);
  });

  it('projects the role-era spelling and leaves collections introduced later absent', () => {
    const history = (roleId: string) => ({
      do: 'batch',
      steps: [
        { do: 'set_estimate', roleId },
        { do: 'assign', roleId },
        { do: 'delete_subtree', setEstimates: [{ workItemId: leaf, roleId }] },
        {
          do: 'restore_subtree',
          estimates: [{ workItemId: leaf, roleId }],
          assignments: [{ workItemId: leaf, roleId }],
          removedEstimates: [{ workItemId: leaf, roleId }],
        },
        { do: 'set_progress', stepId: roleId, roleId: captured },
      ],
    });
    expect(projectPlanEvents([recorded(history(captured))], aliases)).toEqual([
      { ...recorded(history(survivor)), stepId: survivor },
    ]);
  });

  it('keeps opaque JSON and leaves optional fields absent', () => {
    const before = { type: 'estimate', stepId: captured };
    const after = { do: 'move', label: captured };
    expect(projectPlanEvents([recorded(before, after)], aliases)).toEqual([
      { ...recorded(before, after), stepId: survivor },
    ]);
  });
});
