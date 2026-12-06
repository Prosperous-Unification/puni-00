import { applyWorkPackageCommands, validateSchema } from '@wbs/contracts';
import { workItemRow } from '@wbs/core/testing/work-item-fixture';
import { activateTestStepBlockages } from '@wbs/store-sqlite/testing/step-blockage-activation';
import { expect, it } from 'bun:test';

import { PACKAGE_STEP_SEED, withinPackageSteps } from '../testing/package-step-values-fixture';

for (const operation of ['cascade', 'promote', 'duplicate', 'copy'] as const) {
  const name = operation === 'copy' ? 'authored duplicate' : operation + ' replay';
  it(name + ' refuses an excluded type and can be retried after widening', async () => {
    await withinPackageSteps(async ({ harness, stamp, pushes }) => {
      activateTestStepBlockages(harness.databasePath());
      const path = '/api/work-packages/' + PACKAGE_STEP_SEED.workPackageId;
      const commands = path + '/commands';
      harness.grant('org-a', 'manager', 'org-admin');
      const created = await harness.call('manager', 'POST', commands, {
        commands: [
          { kind: 'createWorkItemType', name: 'Story', ref: 'allowed' },
          { kind: 'createWorkItemType', name: 'Spike', ref: 'excluded' },
          { kind: 'createWorkItem', ref: 'parent', name: 'Parent', parentId: null, afterId: null },
          {
            kind: 'createWorkItem',
            ref: 'child',
            name: 'Child',
            parentRef: 'parent',
            afterId: null,
          },
          {
            kind: 'patchWorkItem',
            workItemRef: operation === 'promote' ? 'parent' : 'child',
            patch: { typeRefs: ['excluded'] },
          },
        ],
      });
      expect(created.status).toBe(200);
      const decoded = await validateSchema(
        applyWorkPackageCommands.responses[0].schema,
        created.body,
      );
      if (decoded.issues !== undefined) throw new Error('Invalid subtree fixture reply');
      const { results } = decoded.value;
      function idOf(ref: string) {
        const id = results.find((entry) => entry.ref === ref)?.id;
        if (id === undefined) throw new Error('Missing subtree fixture ref ' + ref);
        return id;
      }
      const parentId = idOf('parent');
      const childId = idOf('child');
      const excluded = idOf('excluded');
      function assignedRows() {
        return harness.sqlite
          .query<{ work_item_id: string }, [string]>(
            'SELECT work_item_id FROM work_item_work_item_type WHERE type_id = ? ORDER BY work_item_id',
          )
          .all(excluded)
          .map(({ work_item_id }) => work_item_id);
      }
      let restoredId = operation === 'promote' ? parentId : childId;
      expect(assignedRows()).toEqual([restoredId]);
      if (operation === 'duplicate') {
        const copied = await harness.call('manager', 'POST', commands, {
          commands: [{ kind: 'duplicateWorkItem', workItemId: parentId }],
        });
        expect(copied.status).toBe(200);
        const copiedId = assignedRows().find((id) => id !== childId);
        if (copiedId === undefined) throw new Error('The duplicate lost its assigned type');
        restoredId = copiedId;
        expect((await harness.call('manager', 'POST', path + '/undo')).status).toBe(200);
        const cleared = await harness.call('contributor', 'POST', commands, {
          commands: [{ kind: 'patchWorkItem', workItemId: childId, patch: { typeIds: [] } }],
        });
        expect(cleared.status).toBe(200);
      } else if (operation !== 'copy') {
        const deleted = await harness.call('manager', 'POST', commands, {
          commands: [{ kind: 'deleteWorkItem', workItemId: parentId, strategy: operation }],
        });
        expect(deleted.status).toBe(200);
      }
      expect(assignedRows()).toEqual(operation === 'copy' ? [childId] : []);

      async function setTypes(value: string[]) {
        await harness.publicWrites().uow.run(async ({ stores }) => {
          const project = await stores.settings.readTarget(
            { level: 'project', id: 'current-http-project-a' },
            'org-a',
          );
          if (project === null) throw new Error('Missing fixture Project');
          expect(
            await stores.settings.write(project, { key: 'allowedWorkItemTypes', value }, stamp),
          ).toEqual({ ok: true });
          return { commit: true, value: undefined };
        });
      }

      await setTypes([idOf('allowed')]);
      const tables = [
        'work_item',
        'work_item_work_item_type',
        'work_package',
        'command_journal',
        'event_log',
      ];
      const snapshot = () =>
        tables.map((table) =>
          harness.sqlite.query('SELECT * FROM ' + table + ' ORDER BY rowid').all(),
        );
      const before = snapshot();
      const notifications = [...pushes];
      const replayPath = path + (operation === 'duplicate' ? '/redo' : '/undo');
      const write = () =>
        operation === 'copy'
          ? harness.call('manager', 'POST', commands, {
              commands: [{ kind: 'duplicateWorkItem', workItemId: parentId }],
            })
          : harness.call('manager', 'POST', replayPath);
      expect(await write()).toEqual({
        status: 409,
        body: {
          error: 'type_not_allowed_in_project',
          typeIds: [excluded],
          ...(operation === 'copy' ? { at: 0, kind: 'duplicateWorkItem' } : {}),
        },
      });
      expect(snapshot()).toEqual(before);
      expect(pushes).toEqual(notifications);

      await setTypes([]);
      expect((await write()).status).toBe(200);
      if (operation === 'copy') {
        expect(assignedRows()).toContain(childId);
        expect(assignedRows()).toHaveLength(2);
      } else {
        expect(assignedRows()).toEqual([restoredId]);
      }
    });
  });
}

it('rolls back borrowed subtree writes while allowing the outer transaction to commit', async () => {
  await withinPackageSteps(async ({ harness, stamp }) => {
    const { workPackageId } = PACKAGE_STEP_SEED;
    for (const typeId of ['type-allowed', 'type-z', 'type-a']) {
      harness.sqlite.run('INSERT INTO work_item_type(id,name) VALUES(?,?)', [typeId, typeId]);
      harness.sqlite.run(
        "INSERT INTO work_item_type_organization(resource_id,organization_id,name) VALUES(?,'org-a',?)",
        [typeId, typeId],
      );
    }
    const survivor = workItemRow({ id: 'unrelated', workPackageId, position: 10 });
    const parent = workItemRow({ id: 'copied-parent', workPackageId, position: 20 });
    const child = workItemRow({ id: 'copied-child', workPackageId, parentId: parent.id });
    const copy = {
      rows: [
        { ...parent, typeIds: ['type-z', 'type-a'] },
        { ...child, typeIds: ['type-z'] },
      ],
      respaced: [{ id: survivor.id, position: 30 }],
      reparented: [],
      estimates: [],
      actuals: [],
      progress: [],
      measures: [],
      assignments: [],
      demands: [],
      dependencies: [],
      removedEstimates: [],
      removedActuals: [],
      removedProgress: [],
      removedMeasures: [],
    };
    const committed = await harness.publicWrites().uow.run(async ({ stores }) => {
      const project = await stores.settings.readTarget(
        { level: 'project', id: 'current-http-project-a' },
        'org-a',
      );
      if (project === null) throw new Error('Missing fixture Project');
      const policy = await stores.settings.write(
        project,
        { key: 'allowedWorkItemTypes', value: ['type-allowed'] },
        stamp,
      );
      await stores.workItems.insert(survivor, [], stamp);
      const refused = await stores.subtrees.insertSubtree(copy, stamp);
      return { commit: true, value: { policy, refused } };
    });
    expect(committed).toEqual({
      policy: { ok: true },
      refused: {
        kind: 'type_not_allowed_in_project',
        workItemIds: [parent.id, child.id],
        typeIds: ['type-a', 'type-z'],
      },
    });
    function positions() {
      return harness.sqlite
        .query('SELECT id,position FROM work_item WHERE work_package_id=? ORDER BY id')
        .all(workPackageId);
    }
    function assignedTypes() {
      return harness.sqlite
        .query(
          'SELECT work_item_id,type_id FROM work_item_work_item_type ORDER BY work_item_id,type_id',
        )
        .all();
    }
    expect(positions()).toEqual([{ id: survivor.id, position: survivor.position }]);
    expect(assignedTypes()).toEqual([]);

    const retried = await harness.publicWrites().uow.run(async ({ stores }) => {
      const project = await stores.settings.readTarget(
        { level: 'project', id: 'current-http-project-a' },
        'org-a',
      );
      if (project === null) throw new Error('Missing fixture Project');
      const policy = await stores.settings.write(
        project,
        { key: 'allowedWorkItemTypes', value: [] },
        stamp,
      );
      const written = await stores.subtrees.insertSubtree(copy, stamp);
      return { commit: true, value: { policy, written } };
    });
    expect(retried).toEqual({ policy: { ok: true }, written: 'written' });
    expect(positions()).toEqual([
      { id: child.id, position: child.position },
      { id: parent.id, position: parent.position },
      { id: survivor.id, position: 30 },
    ]);
    expect(assignedTypes()).toEqual([
      { work_item_id: child.id, type_id: 'type-z' },
      { work_item_id: parent.id, type_id: 'type-a' },
      { work_item_id: parent.id, type_id: 'type-z' },
    ]);
  });
});
