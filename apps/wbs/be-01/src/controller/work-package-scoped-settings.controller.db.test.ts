import { expect, test } from 'bun:test';

import { PACKAGE_STEP_SEED, withinPackageSteps } from '../testing/package-step-values-fixture';

test('reads and mutates admitted Work Package settings with actual provenance', async () => {
  await withinPackageSteps(async ({ harness, stamp, pushes }) => {
    const { workPackageId } = PACKAGE_STEP_SEED;
    const projectId = 'current-http-project-a';
    const path = '/api/work-packages/' + workPackageId + '/settings';
    const project = '/api/projects/' + projectId + '/settings';
    const parentPoint = {
      markerId: crypto.randomUUID(),
      date: '2026-12-07',
      name: 'Inherited point',
    };
    const ownPoint = { markerId: crypto.randomUUID(), date: '2026-12-08', name: 'Own point' };
    harness.grant('org-a', 'manager', 'org-admin');
    harness.sqlite.run(
      "INSERT INTO setting_value(scope_kind,scope_id,key,value_json,revision,created_at,updated_at,created_by) VALUES('project',?,'timezone',?,0,?,?,?)",
      [projectId, JSON.stringify('Europe/Kyiv'), stamp.at, stamp.at, stamp.by],
    );
    expect(
      await harness.call('manager', 'PATCH', project, {
        budgetFactor: 2,
        calendarMarkers: { add: [parentPoint] },
      }),
    ).toMatchObject({ status: 200 });
    expect(await harness.call('viewer', 'GET', path)).toMatchObject({
      status: 200,
      body: {
        settings: {
          timezone: { value: 'Europe/Kyiv', provenance: { level: 'project', id: projectId } },
          budgetFactor: { value: 2, provenance: { level: 'project', id: projectId } },
          calendarMarkers: [
            {
              marker: { id: parentPoint.markerId },
              provenance: { level: 'project', id: projectId },
            },
          ],
        },
      },
    });
    const snapshot = () =>
      ['setting_value', 'calendar_marker', 'work_package', 'event_log'].map((table) =>
        harness.sqlite.query('SELECT * FROM ' + table + ' ORDER BY rowid').all(),
      );
    const before = snapshot();
    const notices = pushes.length;
    expect(await harness.call('viewer', 'PATCH', path, { timezone: 'Europe/Berlin' })).toEqual({
      status: 403,
      body: { error: 'forbidden', permission: 'package.manage_settings' },
    });
    expect(
      await harness.call('manager', 'PATCH', path, {
        timezone: 'Europe/Berlin',
        calendarMarkers: { remove: [parentPoint.markerId] },
      }),
    ).toEqual({ status: 404, body: { error: 'not_found' } });
    expect(
      await harness.call('manager', 'PATCH', path, {
        budgetFactor: 3,
        calendarMarkers: { add: [ownPoint] },
      }),
    ).toEqual({
      status: 409,
      body: { error: 'not_overridable_here', key: 'budgetFactor', level: 'work_package' },
    });
    expect(
      await harness.call('manager', 'PATCH', path, {
        timezone: 'Europe/Berlin',
        pertWeights: { optimistic: 0, realistic: 0, pessimistic: 0 },
      }),
    ).toEqual({ status: 422, body: { error: 'invalid_value', key: 'pertWeights' } });
    expect(
      await harness.call('manager', 'PATCH', path, {
        allowedWorkItemTypes: [],
        calendarMarkers: { add: [ownPoint] },
      }),
    ).toEqual({
      status: 409,
      body: { error: 'not_overridable_here', key: 'allowedWorkItemTypes', level: 'work_package' },
    });
    expect(await harness.call('manager', 'PATCH', path, {})).toEqual({
      status: 422,
      body: { error: 'invalid_body' },
    });
    expect(snapshot()).toEqual(before);
    expect(pushes).toHaveLength(notices);
    expect(
      await harness.call('manager', 'PATCH', path, {
        timezone: 'Europe/Berlin',
        pertWeights: { optimistic: 1, realistic: 2, pessimistic: 1 },
        calendarMarkers: { add: [ownPoint] },
      }),
    ).toMatchObject({
      status: 200,
      body: {
        settings: {
          timezone: {
            value: 'Europe/Berlin',
            provenance: { level: 'work_package', id: workPackageId },
          },
          pertWeights: {
            value: { optimistic: 1, realistic: 2, pessimistic: 1 },
            provenance: { level: 'work_package', id: workPackageId },
          },
          calendarMarkers: [
            {
              marker: { id: parentPoint.markerId },
              provenance: { level: 'project', id: projectId },
            },
            {
              marker: { id: ownPoint.markerId },
              provenance: { level: 'work_package', id: workPackageId },
            },
          ],
        },
      },
    });
    expect(
      await harness.call('manager', 'PATCH', path, {
        timezone: null,
        pertWeights: null,
        calendarMarkers: null,
      }),
    ).toMatchObject({
      status: 200,
      body: {
        settings: {
          timezone: { value: 'Europe/Kyiv', provenance: { level: 'project', id: projectId } },
          pertWeights: {
            value: { optimistic: 1, realistic: 4, pessimistic: 1 },
            provenance: { level: 'default' },
          },
          calendarMarkers: [
            {
              marker: { id: parentPoint.markerId },
              provenance: { level: 'project', id: projectId },
            },
          ],
        },
      },
    });
    expect(pushes).toHaveLength(notices + 2);
    for (const push of pushes.slice(notices)) {
      expect(JSON.stringify(push)).toContain('work_package_settings_changed');
      expect(JSON.stringify(push)).toContain(workPackageId);
    }
  });
});

test('conceals foreign and unreadable Work Package settings using the same absence reply', async () => {
  await withinPackageSteps(async ({ harness }) => {
    const { siblingWorkPackageId, foreignWorkPackageId } = PACKAGE_STEP_SEED;
    const absent = { status: 404, body: { error: 'not_found' } };
    for (const id of [siblingWorkPackageId, foreignWorkPackageId, 'absent-work-package']) {
      const path = '/api/work-packages/' + id + '/settings';
      expect(await harness.call('viewer', 'GET', path)).toEqual(absent);
      expect(await harness.call('viewer', 'PATCH', path, { timezone: 'Europe/Berlin' })).toEqual(
        absent,
      );
    }
  });
});

for (const fault of [
  'setting_write',
  'setting_clear',
  'event_abort',
  'event_suppressed',
] as const) {
  test('rolls back the complete Work Package settings edit on ' + fault, async () => {
    await withinPackageSteps(async ({ harness, pushes }) => {
      const { workPackageId } = PACKAGE_STEP_SEED;
      const path = '/api/work-packages/' + workPackageId + '/settings';
      harness.grant('org-a', 'manager', 'org-admin');
      expect(
        await harness.call('manager', 'PATCH', path, { timezone: 'Europe/Kyiv' }),
      ).toMatchObject({ status: 200 });
      const before = [
        'setting_value',
        'calendar_marker',
        'work_package',
        'event_log',
        'event_sequencer',
      ].map((table) => harness.sqlite.query('SELECT * FROM ' + table + ' ORDER BY rowid').all());
      const notices = pushes.length;
      switch (fault) {
        case 'setting_write':
          harness.sqlite.run(`CREATE TRIGGER suppress_settings BEFORE INSERT ON setting_value
            WHEN NEW.key = 'timezone' BEGIN SELECT RAISE(IGNORE); END`);
          break;
        case 'setting_clear':
          harness.sqlite.run(`CREATE TRIGGER suppress_settings BEFORE DELETE ON setting_value
            WHEN OLD.key = 'timezone' BEGIN SELECT RAISE(IGNORE); END`);
          break;
        case 'event_abort':
          harness.sqlite.run(`CREATE TRIGGER suppress_settings BEFORE INSERT ON event_log
            BEGIN SELECT RAISE(ABORT, 'fixture refused settings event'); END`);
          break;
        case 'event_suppressed':
          harness.sqlite.run(`CREATE TRIGGER suppress_settings BEFORE INSERT ON event_log
            BEGIN SELECT RAISE(IGNORE); END`);
          break;
      }
      expect(
        await harness.call('manager', 'PATCH', path, {
          timezone: fault === 'setting_clear' ? null : 'Europe/Berlin',
          calendarMarkers: { add: [{ date: '2026-12-07', name: 'Must roll back' }] },
        }),
      ).toMatchObject({ status: 500 });
      expect(
        ['setting_value', 'calendar_marker', 'work_package', 'event_log', 'event_sequencer'].map(
          (table) => harness.sqlite.query('SELECT * FROM ' + table + ' ORDER BY rowid').all(),
        ),
      ).toEqual(before);
      expect(pushes).toHaveLength(notices);
    });
  });
}
