import { expect, test } from 'bun:test';

import { PACKAGE_STEP_SEED, withinPackageSteps } from '../testing/package-step-values-fixture';

test('Space settings follow readable project membership and stay inside the addressed scope', async () => {
  await withinPackageSteps(async ({ harness, stamp }) => {
    const { workPackageId } = PACKAGE_STEP_SEED;
    const organizationId = 'org-a';
    const spaceId = 'settings-scope-space';
    const projectId = 'current-http-project-a';
    harness.grant(organizationId, 'manager', 'org-admin');
    harness.grantPermissions(organizationId, 'viewer', ['organization.navigate']);
    harness.grant(organizationId, 'viewer', 'project-viewer', 'project', projectId);
    harness.grantPermissions(organizationId, 'contributor', ['organization.navigate']);
    harness.sqlite.run(
      'INSERT INTO space(id, organization_id, name, revision, created_at, created_by) VALUES(?,?,?,?,?,?)',
      [spaceId, organizationId, 'Settings scope', 0, stamp.at, stamp.by],
    );
    harness.sqlite.run('UPDATE project SET space_id=?, space_position=10 WHERE id=?', [
      spaceId,
      projectId,
    ]);
    const address = '/api/spaces/' + spaceId + '/settings';
    const inherited = {
      markerId: crypto.randomUUID(),
      date: '2026-12-08',
      name: 'Organization holiday',
    };
    const local = { markerId: crypto.randomUUID(), date: '2026-12-09', name: 'Space workshop' };
    expect(
      await harness.call('manager', 'PATCH', '/api/organization/settings', {
        timezone: 'Europe/Kyiv',
        calendarMarkers: { add: [inherited] },
      }),
    ).toMatchObject({ status: 200 });
    expect(await harness.call('contributor', 'GET', address)).toEqual({
      status: 404,
      body: { error: 'not_found' },
    });
    expect(await harness.call('viewer', 'GET', address)).toMatchObject({
      status: 200,
      body: {
        settings: {
          timezone: {
            value: 'Europe/Kyiv',
            provenance: { level: 'organization', id: organizationId },
          },
          calendarMarkers: [
            {
              marker: { id: inherited.markerId },
              provenance: { level: 'organization', id: organizationId },
            },
          ],
        },
      },
    });
    expect(await harness.call('viewer', 'PATCH', address, { timezone: 'Europe/Berlin' })).toEqual({
      status: 403,
      body: { error: 'forbidden', permission: 'organization.manage_spaces' },
    });
    expect(
      await harness.call('manager', 'PATCH', address, {
        timezone: 'Europe/Berlin',
        calendarMarkers: { add: [local] },
      }),
    ).toMatchObject({ status: 200 });
    const packagePath = '/api/work-packages/' + workPackageId + '/settings';
    expect(await harness.call('viewer', 'GET', packagePath)).toMatchObject({
      status: 200,
      body: {
        settings: {
          timezone: { value: 'Europe/Berlin', provenance: { level: 'space', id: spaceId } },
          calendarMarkers: [
            {
              marker: { id: inherited.markerId },
              provenance: { level: 'organization', id: organizationId },
            },
            { marker: { id: local.markerId }, provenance: { level: 'space', id: spaceId } },
          ],
        },
      },
    });
    expect(
      await harness.call('manager', 'PATCH', address, {
        calendarMarkers: { remove: [inherited.markerId] },
      }),
    ).toEqual({
      status: 404,
      body: { error: 'not_found' },
    });
    expect(
      await harness.call('manager', 'PATCH', address, { timezone: null, calendarMarkers: null }),
    ).toMatchObject({
      status: 200,
      body: {
        settings: {
          timezone: {
            value: 'Europe/Kyiv',
            provenance: { level: 'organization', id: organizationId },
          },
          calendarMarkers: [{ marker: { id: inherited.markerId } }],
        },
      },
    });
  });
});

test('opens a Space through an empty readable Project and hides package-only shells', async () => {
  await withinPackageSteps(async ({ harness, stamp }) => {
    const organization = 'org-a';
    const visible = 'space-with-readable-project';
    const hidden = 'space-with-package-shell';
    const foreign = 'space-with-foreign-owner';
    const viewer = 'viewer';
    harness.grant(organization, 'manager', 'org-admin');
    harness.grantPermissions(organization, viewer, ['organization.navigate']);
    for (const [id, owner] of [
      [visible, organization],
      [hidden, organization],
      [foreign, 'org-b'],
    ] as const) {
      harness.sqlite.run(
        'INSERT INTO space(id, organization_id, name, revision, created_at, created_by) VALUES(?,?,?,?,?,?)',
        [id, owner, id, 0, stamp.at, stamp.by],
      );
    }
    expect(
      await harness.call('manager', 'POST', '/api/projects', { name: 'Readable and empty' }),
    ).toMatchObject({ status: 201 });
    const project = harness.sqlite
      .query<{ id: string }, []>("SELECT id FROM project WHERE name='Readable and empty'")
      .get();
    if (project === null) throw new Error('Missing readable Project fixture');
    expect(
      harness.sqlite.query('SELECT id FROM work_package WHERE project_id=?').all(project.id),
    ).toEqual([]);
    harness.grant(organization, viewer, 'project-viewer', 'project', project.id);
    for (const [space, projectId] of [
      [visible, project.id],
      [hidden, 'current-http-project-a'],
    ] as const)
      harness.sqlite.run('UPDATE project SET space_id=?, space_position=10 WHERE id=?', [
        space,
        projectId,
      ]);
    expect(await harness.call(viewer, 'GET', '/api/spaces/' + visible + '/settings')).toMatchObject(
      {
        status: 200,
        body: { settings: { timezone: { value: 'UTC', provenance: { level: 'default' } } } },
      },
    );
    // Ordering is not a settings permission input, even if a hidden Project's rank is corrupt.
    harness.sqlite.run('UPDATE project SET space_position=9007199254740992 WHERE id=?', [
      'current-http-project-a',
    ]);
    harness.sqlite.run('DROP TRIGGER project_space_organization_update');
    harness.sqlite.run('UPDATE project SET space_id=?, space_position=20 WHERE id=?', [
      hidden,
      'current-http-project-foreign',
    ]);
    expect(
      await harness.publicWrites().uow.run(async ({ stores }) => {
        if (stores.spaces === undefined) throw new Error('Missing borrowed Space scope');
        return {
          commit: false,
          value: await stores.spaces.projectIdsFor({
            level: 'space',
            organizationId: organization,
            spaceId: hidden,
          }),
        };
      }),
    ).toEqual(['current-http-project-a']);
    // A concealed Space must not attempt to decode its unrelated private setting.
    harness.sqlite.run(
      "INSERT INTO setting_value(scope_kind,scope_id,key,value_json,revision,created_at,updated_at,created_by) VALUES('space',?,'timezone',?,0,?,?,?)",
      [hidden, JSON.stringify('invalid time zone'), stamp.at, stamp.at, stamp.by],
    );
    for (const id of [hidden, foreign, 'absent-space']) {
      expect(await harness.call(viewer, 'GET', '/api/spaces/' + id + '/settings')).toEqual({
        status: 404,
        body: { error: 'not_found' },
      });
    }
  });
});

test('rechecks the sole readable Project on the queued Space settings read', async () => {
  const resolved = Promise.withResolvers<undefined>();
  await withinPackageSteps(
    async ({ harness, stamp }) => {
      const spaceId = 'settings-queued-space';
      const projectId = 'current-http-project-a';
      harness.grant('org-a', 'viewer', 'project-viewer', 'project', projectId);
      harness.sqlite.run(
        'INSERT INTO space(id, organization_id, name, revision, created_at, created_by) VALUES(?,?,?,?,?,?)',
        [spaceId, 'org-a', spaceId, 0, stamp.at, stamp.by],
      );
      harness.sqlite.run('UPDATE project SET space_id=?, space_position=10 WHERE id=?', [
        spaceId,
        projectId,
      ]);
      const entered = Promise.withResolvers<undefined>();
      const release = Promise.withResolvers<undefined>();
      const held = harness.holdWriteTurn(release.promise, () => {
        entered.resolve(undefined);
      });
      await entered.promise;
      const reading = harness.call('viewer', 'GET', '/api/spaces/' + spaceId + '/settings');
      try {
        await resolved.promise;
        harness.sqlite.run('UPDATE project SET space_id=NULL, space_position=NULL WHERE id=?', [
          projectId,
        ]);
      } finally {
        release.resolve(undefined);
        await held;
      }
      expect(await reading).toEqual({ status: 404, body: { error: 'not_found' } });
    },
    {
      afterResolve: () => {
        resolved.resolve(undefined);
      },
    },
  );
});

test('Space managers read empty or hidden-Project settings and preserve fixed and foreign settings', async () => {
  await withinPackageSteps(async ({ harness, stamp }) => {
    const owner = 'org-a';
    const username = 'hidden';
    const spaceId = 'managed-empty-space';
    const foreignSpace = 'managed-foreign-space';
    for (const [id, organizationId] of [
      [spaceId, owner],
      [foreignSpace, 'org-b'],
    ] as const) {
      harness.sqlite.run(
        'INSERT INTO space(id, organization_id, name, revision, created_at, created_by) VALUES(?,?,?,?,?,?)',
        [id, organizationId, id, 0, stamp.at, stamp.by],
      );
    }
    const address = '/api/spaces/' + spaceId + '/settings';
    expect(await harness.call(username, 'GET', address)).toEqual({
      status: 404,
      body: { error: 'not_found' },
    });
    harness.grantPermissions(owner, username, ['organization.manage_spaces']);
    const marker = {
      markerId: crypto.randomUUID(),
      date: '2026-12-08',
      name: 'Empty Space marker',
    };
    expect(
      await harness.call(username, 'PATCH', address, {
        timezone: 'Europe/Kyiv',
        calendarMarkers: { add: [marker] },
      }),
    ).toMatchObject({
      status: 200,
      body: {
        settings: {
          timezone: { value: 'Europe/Kyiv', provenance: { level: 'space', id: spaceId } },
          calendarMarkers: [
            { marker: { id: marker.markerId }, provenance: { level: 'space', id: spaceId } },
          ],
        },
      },
    });
    expect(await harness.call('viewer', 'GET', address)).toEqual({
      status: 404,
      body: { error: 'not_found' },
    });
    const emptySettings = await harness.call(username, 'GET', address);
    expect(emptySettings).toMatchObject({
      status: 200,
      body: {
        settings: {
          timezone: { value: 'Europe/Kyiv', provenance: { level: 'space', id: spaceId } },
        },
      },
    });
    harness.sqlite.run('UPDATE project SET space_id=?, space_position=10 WHERE id=?', [
      spaceId,
      'current-http-project-a',
    ]);
    expect(await harness.call(username, 'GET', address)).toEqual(emptySettings);
    expect(await harness.call(username, 'GET', '/api/projects/current-http-project-a')).toEqual({
      status: 404,
      body: { error: 'not_found' },
    });
    for (const id of [foreignSpace, 'absent-space']) {
      expect(await harness.call(username, 'GET', '/api/spaces/' + id + '/settings')).toEqual({
        status: 404,
        body: { error: 'not_found' },
      });
    }
    const snapshot = () =>
      ['setting_value', 'calendar_marker', 'work_package', 'event_log'].map((table) =>
        harness.sqlite.query('SELECT * FROM ' + table + ' ORDER BY rowid').all(),
      );
    const before = snapshot();
    expect(
      await harness.call(username, 'PATCH', address, {
        timezone: 'Europe/Berlin',
        pertWeights: { optimistic: 1, realistic: 3, pessimistic: 1 },
        calendarMarkers: null,
      }),
    ).toEqual({
      status: 409,
      body: { error: 'not_overridable_here', key: 'pertWeights', level: 'space' },
    });
    for (const id of [foreignSpace, 'absent-space'])
      expect(
        await harness.call(username, 'PATCH', '/api/spaces/' + id + '/settings', {
          calendarMarkers: null,
        }),
      ).toEqual({ status: 404, body: { error: 'not_found' } });
    expect(snapshot()).toEqual(before);
  });
});
