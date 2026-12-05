import { expect, test } from 'bun:test';

import { OrganizationHarness } from '../testing/organization-harness';
import { PACKAGE_STEP_SEED, withinPackageSteps } from '../testing/package-step-values-fixture';

test('resolves the empty Organization and writes its own timezone and calendar points', async () => {
  const harness = OrganizationHarness.openComposed();
  try {
    for (const username of ['admin-settings', 'viewer-settings']) await harness.register(username);
    const organizationId = 'org-settings';
    harness.organization(organizationId);
    harness.member(organizationId, 'admin-settings', 'admin', ['org-admin']);
    harness.member(organizationId, 'viewer-settings', 'viewer', ['org-viewer']);
    harness.bind('admin-settings', organizationId);
    harness.bind('viewer-settings', organizationId);
    harness.activate();
    expect(harness.sqlite.query('SELECT id FROM project').all()).toEqual([]);
    const path = '/api/organization/settings';
    expect(await harness.call('viewer-settings', 'GET', path)).toMatchObject({
      status: 200,
      body: {
        settings: {
          timezone: { value: 'UTC', provenance: { level: 'default' } },
          calendarMarkers: [],
          budgetFactor: { value: 1, provenance: { level: 'default' } },
        },
      },
    });
    const marker = {
      markerId: crypto.randomUUID(),
      date: '2026-12-08',
      name: 'Organization event',
    };
    const override = { timezone: 'Europe/Kyiv', calendarMarkers: { add: [marker] } };
    expect(await harness.call('viewer-settings', 'PATCH', path, override)).toEqual({
      status: 403,
      body: { error: 'forbidden', permission: 'organization.manage_settings' },
    });
    expect(await harness.call('admin-settings', 'PATCH', path, override)).toMatchObject({
      status: 200,
      body: {
        settings: {
          timezone: {
            value: 'Europe/Kyiv',
            provenance: { level: 'organization', id: organizationId },
          },
          calendarMarkers: [
            {
              marker: { id: marker.markerId },
              provenance: { level: 'organization', id: organizationId },
            },
          ],
        },
      },
    });
    expect(
      await harness.call('admin-settings', 'PATCH', path, {
        timezone: null,
        calendarMarkers: null,
      }),
    ).toMatchObject({
      status: 200,
      body: {
        settings: {
          timezone: { value: 'UTC', provenance: { level: 'default' } },
          calendarMarkers: [],
        },
      },
    });
  } finally {
    await harness.closeComposed();
  }
});

test('honors the exact Organization settings operation grant', async () => {
  const harness = OrganizationHarness.openComposedWith({
    onFanoutCapture: () => {
      throw new Error('fixed settings must refuse before schedule capture');
    },
  });
  try {
    const organizationId = 'org-settings-grant';
    const username = 'settings-only';
    await harness.register(username);
    harness.organization(organizationId);
    harness.member(organizationId, username, 'member');
    harness.grantPermissions(organizationId, username, ['organization.manage_settings']);
    harness.bind(username, organizationId);
    harness.activate();
    const path = '/api/organization/settings';
    expect(await harness.call(username, 'GET', path)).toEqual({
      status: 403,
      body: { error: 'forbidden', permission: 'organization.read' },
    });
    expect(
      await harness.call(username, 'PATCH', path, {
        calendarMarkers: { add: [{ date: '2026-12-08', name: 'Owned marker' }] },
      }),
    ).toMatchObject({ status: 200 });
    expect(
      await harness.call(username, 'PATCH', path, {
        pertWeights: { optimistic: 1, realistic: 3, pessimistic: 1 },
      }),
    ).toEqual({
      status: 409,
      body: { error: 'not_overridable_here', key: 'pertWeights', level: 'organization' },
    });
  } finally {
    await harness.closeComposed();
  }
});

test('propagates Organization settings only to its descendants and preserves local markers', async () => {
  await withinPackageSteps(async ({ harness }) => {
    const { workPackageId, siblingWorkPackageId, foreignWorkPackageId } = PACKAGE_STEP_SEED;
    const path = '/api/organization/settings';
    const ownSettings = '/api/work-packages/' + workPackageId + '/settings';
    const siblingSettings = '/api/work-packages/' + siblingWorkPackageId + '/settings';
    harness.grant('org-a', 'manager', 'org-admin');
    const local = {
      markerId: crypto.randomUUID(),
      date: '2026-12-09',
      name: 'Work Package workshop',
    };
    const inherited = {
      markerId: crypto.randomUUID(),
      date: '2026-12-08',
      name: 'Organization holiday',
    };
    expect(
      await harness.call('manager', 'PATCH', siblingSettings, {
        timezone: 'Europe/Berlin',
        calendarMarkers: { add: [local] },
      }),
    ).toMatchObject({ status: 200 });
    const foreign = () =>
      harness.sqlite
        .query('SELECT revision,updated_at FROM work_package WHERE id=?')
        .get(foreignWorkPackageId);
    const foreignBefore = foreign();
    expect(foreignBefore).not.toBeNull();
    const refreshes = () =>
      harness.sqlite
        .query<{ subscription: string }, []>(
          "SELECT subscription FROM event_log WHERE json_extract(message,'$.type')='work_package_settings_changed' ORDER BY id",
        )
        .all()
        .map(({ subscription }) => subscription);
    const earlier = refreshes().length;
    expect(
      await harness.call('manager', 'PATCH', path, {
        timezone: 'Europe/Kyiv',
        calendarMarkers: { add: [inherited] },
      }),
    ).toMatchObject({ status: 200 });
    expect(await harness.call('manager', 'GET', ownSettings)).toMatchObject({
      status: 200,
      body: {
        settings: {
          timezone: { value: 'Europe/Kyiv', provenance: { level: 'organization', id: 'org-a' } },
          calendarMarkers: [
            {
              marker: { id: inherited.markerId },
              provenance: { level: 'organization', id: 'org-a' },
            },
          ],
        },
      },
    });
    expect(await harness.call('manager', 'GET', siblingSettings)).toMatchObject({
      status: 200,
      body: {
        settings: {
          timezone: {
            value: 'Europe/Berlin',
            provenance: { level: 'work_package', id: siblingWorkPackageId },
          },
          calendarMarkers: [
            {
              marker: { id: inherited.markerId },
              provenance: { level: 'organization', id: 'org-a' },
            },
            {
              marker: { id: local.markerId },
              provenance: { level: 'work_package', id: siblingWorkPackageId },
            },
          ],
        },
      },
    });
    expect(
      await harness.call('manager', 'PATCH', path, { timezone: null, calendarMarkers: null }),
    ).toMatchObject({ status: 200 });
    expect(await harness.call('manager', 'GET', ownSettings)).toMatchObject({
      status: 200,
      body: {
        settings: {
          timezone: { value: 'UTC', provenance: { level: 'default' } },
          calendarMarkers: [],
        },
      },
    });
    expect(await harness.call('manager', 'GET', siblingSettings)).toMatchObject({
      status: 200,
      body: {
        settings: {
          timezone: {
            value: 'Europe/Berlin',
            provenance: { level: 'work_package', id: siblingWorkPackageId },
          },
          calendarMarkers: [{ marker: { id: local.markerId } }],
        },
      },
    });
    const subscriptions = [workPackageId, siblingWorkPackageId]
      .sort()
      .map((id) => 'work-package:' + id);
    expect(refreshes().slice(earlier)).toEqual([...subscriptions, ...subscriptions]);
    expect(foreign()).toEqual(foreignBefore);
  });
});

test('refuses an Organization settings write after the active organization changes in the queue', async () => {
  const resolved = Promise.withResolvers<undefined>();
  const harness = OrganizationHarness.openComposedWith({
    afterResolve: () => {
      resolved.resolve(undefined);
    },
  });
  try {
    const username = 'queued-settings';
    await harness.register(username);
    for (const organizationId of ['org-before', 'org-after']) {
      harness.organization(organizationId);
      harness.member(organizationId, username, 'admin', ['org-admin']);
    }
    harness.bind(username, 'org-before');
    harness.activate();
    const entered = Promise.withResolvers<undefined>();
    const release = Promise.withResolvers<undefined>();
    const held = harness.holdWriteTurn(release.promise, () => {
      entered.resolve(undefined);
    });
    await entered.promise;
    const writing = harness.call(username, 'PATCH', '/api/organization/settings', {
      calendarMarkers: { add: [{ date: '2026-12-08', name: 'Queued point' }] },
    });
    try {
      await resolved.promise;
      harness.bind(username, 'org-after');
    } finally {
      release.resolve(undefined);
      await held;
    }
    expect(await writing).toEqual({
      status: 409,
      body: { error: 'organization_context_changed' },
    });
    expect(harness.sqlite.query('SELECT * FROM calendar_marker').all()).toEqual([]);
    expect(harness.sqlite.query('SELECT * FROM setting_value').all()).toEqual([]);
  } finally {
    await harness.closeComposed();
  }
});
