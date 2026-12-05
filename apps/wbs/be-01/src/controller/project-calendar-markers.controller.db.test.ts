import { expect, it } from 'bun:test';

import { PACKAGE_STEP_SEED, withinPackageSteps } from '../testing/package-step-values-fixture';

it('reads markers across four scopes and clears only the Project scope', async () => {
  await withinPackageSteps(async ({ harness, stamp }) => {
    const { workPackageId } = PACKAGE_STEP_SEED;
    const projectId = 'current-http-project-a';
    const spaceId = projectId;
    harness.grant('org-a', 'manager', 'org-admin');
    harness.grant('org-a', 'viewer', 'project-viewer', 'project', projectId);
    harness.sqlite.run(
      'INSERT INTO space(id,organization_id,name,revision,created_at,created_by) VALUES(?,?,?,?,?,?)',
      [spaceId, 'org-a', 'Marker space', 0, stamp.at, stamp.by],
    );
    harness.sqlite.run('UPDATE project SET space_id=?, space_position=10 WHERE id=?', [
      spaceId,
      projectId,
    ]);
    const markers = [
      {
        id: crypto.randomUUID(),
        level: 'organization',
        owner: 'org-a',
        date: '2026-12-01',
        name: 'Organization holiday',
      },
      {
        id: crypto.randomUUID(),
        level: 'space',
        owner: spaceId,
        date: '2026-12-02',
        name: 'Space offsite',
      },
      {
        id: crypto.randomUUID(),
        level: 'project',
        owner: projectId,
        date: '2026-12-03',
        name: 'Project workshop',
      },
      {
        id: crypto.randomUUID(),
        level: 'work_package',
        owner: workPackageId,
        date: '2026-12-04',
        name: 'Local demo',
      },
    ];
    for (const marker of markers) {
      harness.sqlite.run(
        'INSERT INTO calendar_marker(id,scope_kind,scope_id,date,name,created_at) VALUES(?,?,?,?,?,?)',
        [marker.id, marker.level, marker.owner, marker.date, marker.name, stamp.at],
      );
    }
    const siblingMarkerId = crypto.randomUUID();
    harness.sqlite.run(
      "INSERT INTO calendar_marker(id,scope_kind,scope_id,date,name,created_at) VALUES(?,'project','current-http-project-b','2026-12-08','Sibling marker',?)",
      [siblingMarkerId, stamp.at],
    );
    const project = '/api/projects/' + projectId + '/settings';
    const calendar = '/api/work-packages/' + workPackageId + '/calendar-markers';
    expect(await harness.call('manager', 'GET', calendar)).toMatchObject({
      status: 200,
      body: { markers: markers.map(({ id, name }) => ({ id, name })) },
    });
    expect(await harness.call('manager', 'GET', project)).toMatchObject({
      status: 200,
      body: {
        settings: {
          calendarMarkers: markers
            .slice(0, 3)
            .map(({ id, level, owner }) => ({ marker: { id }, provenance: { level, id: owner } })),
        },
      },
    });
    const projectMarker = markers[2];
    expect(
      await harness.call('manager', 'DELETE', calendar + '/' + projectMarker.id),
    ).toMatchObject({
      status: 404,
    });
    const snapshots = () =>
      ['calendar_marker', 'setting_value', 'work_package', 'event_log'].map((table) =>
        harness.sqlite.query('SELECT * FROM ' + table + ' ORDER BY rowid').all(),
      );
    const before = snapshots();
    expect(await harness.call('viewer', 'PATCH', project, { calendarMarkers: null })).toEqual({
      status: 403,
      body: { error: 'forbidden', permission: 'project.manage_settings' },
    });
    expect(snapshots()).toEqual(before);

    const replacement = {
      markerId: crypto.randomUUID(),
      date: '2026-12-05',
      name: 'Project handoff',
    };
    const inherited = markers[1];
    expect(
      await harness.call('manager', 'PATCH', project, {
        budgetFactor: 2,
        calendarMarkers: { add: [replacement], remove: [inherited.id] },
      }),
    ).toEqual({ status: 404, body: { error: 'not_found' } });
    expect(snapshots()).toEqual(before);

    expect(
      await harness.call('manager', 'PATCH', project, {
        calendarMarkers: { add: [{ ...replacement, markerId: inherited.id }] },
      }),
    ).toEqual({ status: 409, body: { error: 'taken' } });
    expect(snapshots()).toEqual(before);

    expect(
      await harness.call('manager', 'PATCH', project, {
        budgetFactor: 3,
        calendarMarkers: { add: [replacement], remove: [projectMarker.id] },
      }),
    ).toMatchObject({ status: 200, body: { settings: { budgetFactor: { value: 3 } } } });
    expect(await harness.call('manager', 'GET', calendar)).toMatchObject({
      status: 200,
      body: {
        markers: [
          ...markers.filter(({ id }) => id !== projectMarker.id).map(({ id }) => ({ id })),
          { id: replacement.markerId },
        ],
      },
    });
    expect(
      await harness.call('manager', 'PATCH', project, { calendarMarkers: null }),
    ).toMatchObject({
      status: 200,
    });
    expect(await harness.call('manager', 'GET', calendar)).toMatchObject({
      status: 200,
      body: {
        markers: markers.filter(({ level }) => level !== 'project').map(({ id }) => ({ id })),
      },
    });
    expect(
      harness.sqlite
        .query("SELECT id FROM calendar_marker WHERE scope_kind='project' AND scope_id=?")
        .all(projectId),
    ).toEqual([]);
    expect(
      harness.sqlite.query('SELECT scope_id FROM calendar_marker WHERE id=?').get(siblingMarkerId),
    ).toEqual({ scope_id: 'current-http-project-b' });
    expect(
      harness.sqlite.query("SELECT key FROM setting_value WHERE key='calendarMarkers'").all(),
    ).toEqual([]);
  });
});
