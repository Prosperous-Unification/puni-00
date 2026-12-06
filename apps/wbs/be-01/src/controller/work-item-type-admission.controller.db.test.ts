import { applyWorkPackageCommands, validateSchema } from '@wbs/contracts';
import { expect, it } from 'bun:test';

import { PACKAGE_STEP_SEED, withinPackageSteps } from '../testing/package-step-values-fixture';

it('refuses a disallowed Work Item type and rolls back a typed creation batch', async () => {
  await withinPackageSteps(async ({ harness, pushes, stamp }) => {
    const { workPackageId } = PACKAGE_STEP_SEED;
    const path = '/api/work-packages/' + workPackageId + '/commands';
    harness.grant('org-a', 'manager', 'org-admin');
    const created = await harness.call('manager', 'POST', path, {
      commands: [
        { kind: 'createWorkItemType', name: 'Story', ref: 'allowed' },
        { kind: 'createWorkItemType', name: 'Spike', ref: 'outside' },
        {
          kind: 'createWorkItem',
          ref: 'existing',
          name: 'Existing',
          parentId: null,
          afterId: null,
        },
      ],
    });
    expect(created.status).toBe(200);
    const decoded = await validateSchema(
      applyWorkPackageCommands.responses[0].schema,
      created.body,
    );
    if (decoded.issues !== undefined) throw new Error('Invalid Work Item type fixture reply');
    const { results } = decoded.value;
    function idOf(ref: string) {
      const id = results.find((entry) => entry.ref === ref)?.id;
      if (id === undefined) throw new Error('Missing fixture ref ' + ref);
      return id;
    }
    const allowed = idOf('allowed');
    const outside = idOf('outside');
    const existing = idOf('existing');
    await harness.publicWrites().uow.run(async ({ stores }) => {
      const organization = await stores.settings.readTarget(
        { level: 'organization', id: 'org-a' },
        'org-a',
      );
      if (organization === null) throw new Error('Missing fixture organization');
      expect(
        await stores.settings.write(
          organization,
          { key: 'allowedWorkItemTypes', value: [allowed] },
          stamp,
        ),
      ).toEqual({ ok: true });
      return { commit: true, value: undefined };
    });
    function snapshot() {
      return [
        'work_item',
        'work_item_work_item_type',
        'work_package',
        'command_journal',
        'event_log',
      ].map((table) => harness.sqlite.query('SELECT * FROM ' + table + ' ORDER BY rowid').all());
    }
    const before = snapshot();
    const priorPushes = [...pushes];
    const conflict = {
      error: 'type_not_allowed_in_project',
      kind: 'patchWorkItem',
      typeIds: [outside],
    };
    expect(
      await harness.call('manager', 'POST', path, {
        commands: [{ kind: 'patchWorkItem', workItemId: existing, patch: { typeIds: [outside] } }],
      }),
    ).toEqual({ status: 409, body: { ...conflict, at: 0 } });
    expect(
      await harness.call('manager', 'POST', path, {
        commands: [
          { kind: 'createWorkItem', ref: 'new', name: 'New', parentId: null, afterId: null },
          { kind: 'patchWorkItem', workItemRef: 'new', patch: { typeIds: [outside] } },
        ],
      }),
    ).toEqual({ status: 409, body: { ...conflict, at: 1 } });
    expect(snapshot()).toEqual(before);
    expect(pushes).toEqual(priorPushes);
    expect(
      await harness.call('manager', 'POST', path, {
        commands: [{ kind: 'patchWorkItem', workItemId: existing, patch: { typeIds: [allowed] } }],
      }),
    ).toMatchObject({ status: 200 });

    async function setProjectTypes(value: string[] | null) {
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
    async function assignTypes(typeIds: string[]) {
      return harness.call('manager', 'POST', path, {
        commands: [{ kind: 'patchWorkItem', workItemId: existing, patch: { typeIds } }],
      });
    }
    await setProjectTypes([]);
    expect(await assignTypes([outside])).toMatchObject({ status: 200 });
    expect(await assignTypes([])).toMatchObject({ status: 200 });
    await setProjectTypes(null);
    const beforeUndo = snapshot();
    const beforeUndoPushes = [...pushes];
    const undo = '/api/work-packages/' + workPackageId + '/undo';
    expect(await harness.call('manager', 'POST', undo)).toEqual({
      status: 409,
      body: { error: 'type_not_allowed_in_project', typeIds: [outside] },
    });
    expect(snapshot()).toEqual(beforeUndo);
    expect(pushes).toEqual(beforeUndoPushes);
    await setProjectTypes([]);
    expect(await harness.call('manager', 'POST', undo)).toMatchObject({ status: 200 });
    expect(
      harness.sqlite
        .query('SELECT type_id FROM work_item_work_item_type WHERE work_item_id = ?')
        .all(existing),
    ).toEqual([{ type_id: outside }]);
  });
});
