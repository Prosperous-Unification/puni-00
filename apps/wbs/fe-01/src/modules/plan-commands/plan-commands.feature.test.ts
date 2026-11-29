import { describe, expect, it } from 'vitest';

import {
  type PlanCommandRoutes,
  WORK_ITEM_COMMAND_ROUTES,
  WORK_PACKAGE_COMMAND_ROUTES,
} from './contract';
import { createPlanCommands } from './plan-commands.feature';

interface ProgressRoutes {
  setProgress(id: string, stepId: string, state: 'in_progress' | 'done'): Promise<void>;
  clearProgress(id: string, stepId: string): Promise<void>;
}

/**
 * The port, recording every call and answering each with a promise of its own
 * that never settles: what these tests are about happens when a command is
 * called, and whose promise comes back is asserted by identity.
 */
function recordingRoutes(): {
  readonly routes: PlanCommandRoutes & ProgressRoutes;
  readonly calls: unknown[][];
  readonly answers: Map<string, Promise<unknown>>;
} {
  const calls: unknown[][] = [];
  const answers = new Map<string, Promise<unknown>>();
  function answer<T>(route: string, args: readonly unknown[]): Promise<T> {
    calls.push([route, ...args]);
    const pending = new Promise<T>(() => undefined);
    answers.set(route, pending);
    return pending;
  }
  return {
    calls,
    answers,
    routes: {
      undo: (...args) => answer('undo', args),
      redo: (...args) => answer('redo', args),
      exportPlan: (...args) => answer('exportPlan', args),
      readClaimHistory: (...args) => answer('readClaimHistory', args),
      setEstimateMethod: (...args) => answer('setEstimateMethod', args),
      setEstimateArithmetic: (...args) => answer('setEstimateArithmetic', args),
      setDepReach: (...args) => answer('setDepReach', args),
      setOptimizationSettings: (...args) => answer('setOptimizationSettings', args),
      retryOptimization: (...args) => answer('retryOptimization', args),
      setStartDate: (...args) => answer('setStartDate', args),
      setTimezone: (...args) => answer('setTimezone', args),
      setTeamCapacity: (...args) => answer('setTeamCapacity', args),
      setPriorityBands: (...args) => answer('setPriorityBands', args),
      setStepAllowance: (...args) => answer('setStepAllowance', args),
      setStepUnit: (...args) => answer('setStepUnit', args),
      createWorkItem: (...args) => answer('createWorkItem', args),
      arrangeBySchedule: (...args) => answer('arrangeBySchedule', args),
      freezeWorkPackage: (...args) => answer('freezeWorkPackage', args),
      unfreezeWorkPackage: (...args) => answer('unfreezeWorkPackage', args),
      addTypedDependency: (...args) => answer('addTypedDependency', args),
      updateTypedDependency: (...args) => answer('updateTypedDependency', args),
      removeTypedDependency: (...args) => answer('removeTypedDependency', args),
      readResources: (...args) => answer('readResources', args),
      setDemands: (...args) => answer('setDemands', args),
      patchWorkItem: (...args) => answer('patchWorkItem', args),
      previewTypeChange: (...args) => answer('previewTypeChange', args),
      createTypeOnWorkItem: (...args) => answer('createTypeOnWorkItem', args),
      setStatus: (...args) => answer('setStatus', args),
      setProgress: (...args) => answer<undefined>('setProgress', args),
      clearProgress: (...args) => answer<undefined>('clearProgress', args),
      setStepBlocked: (...args) => answer('setStepBlocked', args),
      startAttempt: (...args) => answer('startAttempt', args),
      endAttempt: (...args) => answer('endAttempt', args),
      removeAttempt: (...args) => answer('removeAttempt', args),
      listTimezones: (...args) => answer('listTimezones', args),
      assignPerson: (...args) => answer('assignPerson', args),
      moveWorkItem: (...args) => answer('moveWorkItem', args),
      duplicateWorkItem: (...args) => answer('duplicateWorkItem', args),
      removeWorkItem: (...args) => answer('removeWorkItem', args),
      setEstimate: (...args) => answer('setEstimate', args),
      clearEstimate: (...args) => answer('clearEstimate', args),
      listMeasures: (...args) => answer('listMeasures', args),
      setMeasureEstimate: (...args) => answer('setMeasureEstimate', args),
      clearMeasureEstimate: (...args) => answer('clearMeasureEstimate', args),
      setMeasure: (...args) => answer('setMeasure', args),
      clearMeasure: (...args) => answer('clearMeasure', args),
      setBudget: (...args) => answer('setBudget', args),
      clearBudget: (...args) => answer('clearBudget', args),
      unfreezeWorkItem: (...args) => answer('unfreezeWorkItem', args),
      claimWorkItem: (...args) => answer('claimWorkItem', args),
      releaseWorkItem: (...args) => answer('releaseWorkItem', args),
      addDependency: (...args) => answer('addDependency', args),
      removeDependency: (...args) => answer('removeDependency', args),
      addTeam: (...args) => answer('addTeam', args),
      addService: (...args) => answer('addService', args),
      addWorkItemType: (...args) => answer('addWorkItemType', args),
      addTag: (...args) => answer('addTag', args),
      addPerson: (...args) => answer('addPerson', args),
    },
  };
}

describe('the plan commands of one work package', () => {
  it('sends every work package command to the work package it was bound to, with the rest as given', () => {
    const { routes, calls, answers } = recordingRoutes();
    const commands = createPlanCommands({ workPackageId: 'p1', routes });
    const sent = [
      commands.undo(),
      commands.redo(),
      commands.exportPlan(),
      commands.readClaimHistory(),
      commands.setEstimateMethod('realistic'),
      commands.setEstimateArithmetic({ estimateRounding: 'ceil' }),
      commands.setDepReach('anchor-slice'),
      commands.setOptimizationSettings({ optimizationEnabled: true }),
      commands.retryOptimization('time', 'hash-1'),
      commands.setStartDate('2026-10-05'),
      commands.setTimezone('Europe/Kyiv'),
      commands.setTeamCapacity('team-1', 3),
      commands.setPriorityBands([{ startsAt: 1, label: 'Critical', defaultValue: 10 }]),
      commands.setStepAllowance('step-1', 30),
      commands.setStepUnit('step-1', 'minutes'),
      commands.createWorkItem({ parentId: null, afterId: 'w0', name: 'Paint' }),
      commands.arrangeBySchedule(),
      commands.freezeWorkPackage(),
      commands.unfreezeWorkPackage(),
      commands.addTypedDependency(
        { scope: 'whole', workItemId: 'w1' },
        { scope: 'whole', workItemId: 'w2' },
        'SS',
      ),
      commands.updateTypedDependency(
        'd1',
        { scope: 'whole', workItemId: 'w1' },
        { scope: 'whole', workItemId: 'w2' },
        'FS',
      ),
      commands.removeTypedDependency('d1'),
      commands.readResources(),
      commands.setDemands([{ workItemId: 'w1', resourceId: 'r1', units: 4 }]),
    ];

    expect(calls).toStrictEqual([
      ['undo', 'p1'],
      ['redo', 'p1'],
      ['exportPlan', 'p1'],
      ['readClaimHistory', 'p1'],
      ['setEstimateMethod', 'p1', 'realistic'],
      ['setEstimateArithmetic', 'p1', { estimateRounding: 'ceil' }],
      ['setDepReach', 'p1', 'anchor-slice'],
      ['setOptimizationSettings', 'p1', { optimizationEnabled: true }],
      ['retryOptimization', 'p1', 'time', 'hash-1'],
      ['setStartDate', 'p1', '2026-10-05'],
      ['setTimezone', 'p1', 'Europe/Kyiv'],
      ['setTeamCapacity', 'p1', 'team-1', 3],
      ['setPriorityBands', 'p1', [{ startsAt: 1, label: 'Critical', defaultValue: 10 }]],
      ['setStepAllowance', 'p1', 'step-1', 30],
      ['setStepUnit', 'p1', 'step-1', 'minutes'],
      ['createWorkItem', 'p1', { parentId: null, afterId: 'w0', name: 'Paint' }],
      ['arrangeBySchedule', 'p1'],
      ['freezeWorkPackage', 'p1'],
      ['unfreezeWorkPackage', 'p1'],
      [
        'addTypedDependency',
        'p1',
        { scope: 'whole', workItemId: 'w1' },
        { scope: 'whole', workItemId: 'w2' },
        'SS',
      ],
      [
        'updateTypedDependency',
        'p1',
        'd1',
        { scope: 'whole', workItemId: 'w1' },
        { scope: 'whole', workItemId: 'w2' },
        'FS',
      ],
      ['removeTypedDependency', 'p1', 'd1'],
      ['readResources', 'p1'],
      ['setDemands', 'p1', [{ workItemId: 'w1', resourceId: 'r1', units: 4 }]],
    ]);
    // The route's own promise, not a wrapper: a refusal reaches the gesture as
    // the object be-01's client threw.
    WORK_PACKAGE_COMMAND_ROUTES.forEach((route, index) => {
      expect(sent[index], route).toBe(answers.get(route));
    });
  });

  it('passes every work-item command through unchanged, leaving out what the caller left out', () => {
    const { routes, calls, answers } = recordingRoutes();
    const commands = createPlanCommands({ workPackageId: 'p1', routes });
    const sent = [
      commands.patchWorkItem('w1', { name: 'Paint the fence' }),
      commands.previewTypeChange('w1', { typeId: null }),
      commands.createTypeOnWorkItem('w1', 'Experiment'),
      commands.setStatus('w1', 'done', '2026-09-24'),
      commands.setProgress('w1', 'step-1', 'done'),
      commands.clearProgress('w1', 'step-1'),
      commands.setStepBlocked('w1', 'step-1', true),
      commands.startAttempt('w1', 'step-1'),
      commands.endAttempt('w1', 'step-1', 'failed', 'PR #12'),
      commands.removeAttempt('w1', 'step-1', 2),
      commands.listTimezones(),
      commands.assignPerson('w1', 'step-1', null),
      commands.moveWorkItem('w1', null, 'w0'),
      commands.duplicateWorkItem('w1'),
      commands.removeWorkItem('w1'),
      commands.setEstimate('w1', 'step-1', { optimistic: 1, realistic: 2, pessimistic: 3 }),
      commands.clearEstimate('w1', 'step-1'),
      commands.listMeasures(),
      commands.setMeasureEstimate(
        'w1',
        'step-1',
        'cost',
        { optimistic: 1, realistic: 2, pessimistic: 3 },
        'card-a',
      ),
      commands.clearMeasureEstimate('w1', 'step-1', 'tokens'),
      commands.setMeasure('w1', 'step-1', 'tokens', 300),
      commands.clearMeasure('w1', 'step-1', 'tokens'),
      commands.setBudget('w1', 'tokens', { cap: 1000, policy: 'strict' }),
      commands.clearBudget('w1', 'tokens'),
      commands.unfreezeWorkItem('w1'),
      commands.claimWorkItem('w1', 'person-k'),
      commands.releaseWorkItem('w1', 'person-k'),
      commands.addDependency('w2', 'w1'),
      commands.removeDependency('w2', 'w1'),
      commands.addTeam('Platform'),
      commands.addService('Billing'),
      commands.addWorkItemType('Spike'),
      commands.addTag('urgent'),
      commands.addPerson('Kat', ['team-1']),
    ];

    expect(calls).toStrictEqual([
      ['patchWorkItem', 'w1', { name: 'Paint the fence' }],
      ['previewTypeChange', 'w1', { typeId: null }],
      ['createTypeOnWorkItem', 'w1', 'Experiment'],
      ['setStatus', 'w1', 'done', '2026-09-24'],
      ['setProgress', 'w1', 'step-1', 'done'],
      ['clearProgress', 'w1', 'step-1'],
      ['setStepBlocked', 'w1', 'step-1', true],
      ['startAttempt', 'w1', 'step-1'],
      ['endAttempt', 'w1', 'step-1', 'failed', 'PR #12'],
      ['removeAttempt', 'w1', 'step-1', 2],
      ['listTimezones'],
      ['assignPerson', 'w1', 'step-1', null],
      ['moveWorkItem', 'w1', null, 'w0'],
      ['duplicateWorkItem', 'w1'],
      ['removeWorkItem', 'w1'],
      ['setEstimate', 'w1', 'step-1', { optimistic: 1, realistic: 2, pessimistic: 3 }],
      ['clearEstimate', 'w1', 'step-1'],
      ['listMeasures'],
      [
        'setMeasureEstimate',
        'w1',
        'step-1',
        'cost',
        { optimistic: 1, realistic: 2, pessimistic: 3 },
        'card-a',
      ],
      ['clearMeasureEstimate', 'w1', 'step-1', 'tokens'],
      ['setMeasure', 'w1', 'step-1', 'tokens', 300],
      ['clearMeasure', 'w1', 'step-1', 'tokens'],
      ['setBudget', 'w1', 'tokens', { cap: 1000, policy: 'strict' }],
      ['clearBudget', 'w1', 'tokens'],
      ['unfreezeWorkItem', 'w1'],
      ['claimWorkItem', 'w1', 'person-k'],
      ['releaseWorkItem', 'w1', 'person-k'],
      ['addDependency', 'w2', 'w1'],
      ['removeDependency', 'w2', 'w1'],
      ['addTeam', 'Platform'],
      ['addService', 'Billing'],
      ['addWorkItemType', 'Spike'],
      ['addTag', 'urgent'],
      ['addPerson', 'Kat', ['team-1']],
    ]);
    WORK_ITEM_COMMAND_ROUTES.forEach((route, index) => {
      expect(sent[index], route).toBe(answers.get(route));
    });
  });

  it('reaches each route when it is called, not when the commands were built', () => {
    const { routes, calls } = recordingRoutes();
    const commands = createPlanCommands({ workPackageId: 'p1', routes });
    const later: string[] = [];
    routes.freezeWorkPackage = (workPackageId) => {
      later.push(`freeze:${workPackageId}`);
      return Promise.resolve();
    };
    routes.patchWorkItem = (id) => {
      later.push(`patch:${id}`);
      return Promise.resolve();
    };

    void commands.freezeWorkPackage();
    void commands.patchWorkItem('w1', { name: 'Paint' });

    expect(later).toEqual(['freeze:p1', 'patch:w1']);
    expect(calls).toEqual([]);
  });

  it('looks up setProgress at invocation and returns its rejected promise unchanged', async () => {
    const { routes, calls } = recordingRoutes();
    const commands = createPlanCommands({ workPackageId: 'p1', routes });
    expect(calls).toEqual([]);
    const seen: unknown[][] = [];
    const refusal = new Error('set refused');
    let routePromise: Promise<void> | undefined;
    routes.setProgress = (...args) => {
      seen.push(['setProgress', ...args]);
      routePromise = Promise.reject(refusal);
      return routePromise;
    };

    const forwarded = commands.setProgress('w1', 'step-1', 'in_progress');
    const refusalAssertion = expect(forwarded).rejects.toBe(refusal);
    expect(forwarded).toBe(routePromise);
    expect(seen).toEqual([['setProgress', 'w1', 'step-1', 'in_progress']]);
    expect(calls).toEqual([]);
    await refusalAssertion;
  });

  it('looks up clearProgress at invocation and returns its rejected promise unchanged', async () => {
    const { routes, calls } = recordingRoutes();
    const commands = createPlanCommands({ workPackageId: 'p1', routes });
    expect(calls).toEqual([]);
    const seen: unknown[][] = [];
    const refusal = new Error('clear refused');
    let routePromise: Promise<void> | undefined;
    routes.clearProgress = (...args) => {
      seen.push(['clearProgress', ...args]);
      routePromise = Promise.reject(refusal);
      return routePromise;
    };

    const forwarded = commands.clearProgress('w2', 'step-2');
    const refusalAssertion = expect(forwarded).rejects.toBe(refusal);
    expect(forwarded).toBe(routePromise);
    expect(seen).toEqual([['clearProgress', 'w2', 'step-2']]);
    expect(calls).toEqual([]);
    await refusalAssertion;
  });
});
