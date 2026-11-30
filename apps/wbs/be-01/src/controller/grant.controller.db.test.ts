import { authorize } from '@wbs/core';
import { AccessDecisionRepository } from '@wbs/store-sqlite/access-decisions';
import { openConnection } from '@wbs/store-sqlite/db';
import { WriteCoordinator } from '@wbs/store-sqlite/gate';
import { GrantAdministrationRepository } from '@wbs/store-sqlite/grant-administration';
import { afterEach, beforeEach, describe, expect, it } from 'bun:test';

import { LaneProcess } from '../testing/lane-process';
import {
  addAgentPerson,
  grantCredential,
  issueApiKey,
  revokeMachineCredential,
} from '../testing/machine-credential-fixture';
import { OrganizationHarness } from '../testing/organization-harness';

let h: OrganizationHarness;
/** Project P with package W, project Q with package X, all in `org`; WB is `other`'s. */
let ids: {
  P: string;
  W: string;
  Q: string;
  X: string;
  WB: string;
  K: string;
  key: string;
};

function projectOf(packageId: string): string {
  const row = h.sqlite
    .query<{ project_id: string }, [string]>('SELECT project_id FROM work_package WHERE id = ?')
    .get(packageId);
  if (row === null) throw new Error('fixture package absent: ' + packageId);
  return row.project_id;
}

function grantRows(): unknown[] {
  return h.sqlite.query('SELECT * FROM access_grant ORDER BY id').all();
}

/** Audit rows written after the fixture's own project creations. */
function auditRows(): { action: string; actor_id: string; subject_id: string; detail: string }[] {
  return h.sqlite
    .query<{ action: string; actor_id: string; subject_id: string; detail: string }, [number]>(
      'SELECT action, actor_id, subject_id, detail FROM organization_audit WHERE rowid > ? ORDER BY rowid',
    )
    .all(auditBaseline);
}
let auditBaseline = 0;

beforeEach(async () => {
  h = OrganizationHarness.openComposed();
  for (const username of ['owner', 'admin', 'manager', 'plain', 'viewer'])
    await h.register(username);
  h.organization('org');
  h.organization('other');
  h.member('org', 'owner', 'member', ['org-super-admin']);
  h.member('org', 'admin', 'member', ['org-admin']);
  h.member('org', 'manager', 'member');
  h.member('org', 'plain', 'member');
  h.member('org', 'viewer', 'member', ['org-viewer']);
  h.member('other', 'owner', 'member', ['org-super-admin']);
  h.activate();
  h.bind('owner', 'other');
  const WB = await h.createProjectPackage('owner', 'WB');
  for (const username of ['owner', 'admin', 'manager', 'plain', 'viewer']) h.bind(username, 'org');
  const W = await h.createProjectPackage('admin', 'W');
  const X = await h.createProjectPackage('admin', 'X');
  const P = projectOf(W);
  h.grant('org', 'manager', 'project-manager', 'project', P);
  addAgentPerson(h.sqlite, 'manager-agent', 'org', h.userId('manager'));
  const credential = await issueApiKey(h.sqlite, {
    organizationId: 'org',
    personId: 'manager-agent',
    issuedBy: h.userId('manager'),
  });
  ids = { P, W, Q: projectOf(X), X, WB, K: credential.id, key: credential.key };
  auditBaseline =
    h.sqlite
      .query<{ last: number | null }, []>('SELECT max(rowid) AS last FROM organization_audit')
      .get()?.last ?? 0;
});
afterEach(async () => {
  await LaneProcess.stopAll();
  h.close();
});

function grantBody(
  scopeKind: 'organization' | 'project' | 'work_package',
  scopeId: string,
  subjectKind: 'user' | 'group' | 'organization_members' | 'machine_credential',
  subjectId: string,
  roleId: string,
) {
  return { scopeKind, scopeId, subjectKind, subjectId, roleId };
}

describe('the grant scenarios of wbs-permissions', () => {
  it('an org-admin grants project roles and not organization roles', async () => {
    const granted = await h.call(
      'admin',
      'POST',
      '/api/organization/grants',
      grantBody('project', ids.P, 'user', h.userId('plain'), 'project-manager'),
    );
    expect(granted.status).toBe(201);
    const grant = (granted.body as { grant: { id: string; createdAt: number } }).grant;
    expect(granted.body).toEqual({
      grant: {
        id: grant.id,
        scopeKind: 'project',
        scopeId: ids.P,
        subjectKind: 'user',
        subjectId: h.userId('plain'),
        roleId: 'project-manager',
        origin: 'route',
        createdAt: grant.createdAt,
        createdBy: h.userId('admin'),
      },
    });
    const audits = auditRows();
    expect(
      audits.map(({ action, actor_id, subject_id }) => [action, actor_id, subject_id]),
    ).toEqual([['access_granted', h.userId('admin'), grant.id]]);
    expect(JSON.parse(audits[0]?.detail ?? 'null')).toMatchObject({
      roleId: 'project-manager',
      scopeKind: 'project',
      scopeId: ids.P,
      subjectKind: 'user',
      subjectId: h.userId('plain'),
      origin: 'route',
    });
    const before = grantRows();
    expect(
      await h.call(
        'admin',
        'POST',
        '/api/organization/grants',
        grantBody('organization', 'org', 'user', h.userId('plain'), 'org-admin'),
      ),
    ).toEqual({
      status: 403,
      body: { error: 'forbidden', permission: 'organization.manage_organization_roles' },
    });
    expect(grantRows()).toEqual(before);
    expect(auditRows()).toHaveLength(1);
  });

  it('a project-manager grants inside its project only', async () => {
    expect(
      (
        await h.call(
          'manager',
          'POST',
          '/api/organization/grants',
          grantBody('work_package', ids.W, 'user', h.userId('plain'), 'package-contributor'),
        )
      ).status,
    ).toBe(201);
    expect(
      await h.call(
        'manager',
        'POST',
        '/api/organization/grants',
        grantBody('work_package', ids.X, 'user', h.userId('plain'), 'package-viewer'),
      ),
    ).toEqual({ status: 404, body: { error: 'not_found' } });
  });

  it('no escalation: a package-manager is refused a project role', async () => {
    h.grant('org', 'plain', 'package-manager', 'work_package', ids.W);
    const before = grantRows();
    expect(
      await h.call(
        'plain',
        'POST',
        '/api/organization/grants',
        grantBody('project', ids.P, 'user', h.userId('viewer'), 'project-manager'),
      ),
    ).toEqual({
      status: 403,
      body: { error: 'forbidden', permission: 'organization.manage_access' },
    });
    expect(grantRows()).toEqual(before);
  });

  it('no escalation: a holder of manage_access alone grants no project-manager', async () => {
    // The grant permission without the set: a package-manager of W whose only
    // organization authority is manage_access and the reads that make P visible.
    h.grant('org', 'plain', 'package-manager', 'work_package', ids.W);
    h.grantPermissions('org', 'plain', [
      'organization.manage_access',
      'organization.navigate',
      'project.read',
      'package.read',
    ]);
    const before = grantRows();
    expect(
      await h.call(
        'plain',
        'POST',
        '/api/organization/grants',
        grantBody('project', ids.P, 'user', h.userId('viewer'), 'project-manager'),
      ),
    ).toEqual({
      status: 403,
      body: { error: 'forbidden', permission: 'project.manage_settings' },
    });
    expect(grantRows()).toEqual(before);
  });

  it('the members subject needs the organization-role permission whatever the role', async () => {
    const body = grantBody('project', ids.P, 'organization_members', 'org', 'project-viewer');
    expect(await h.call('admin', 'POST', '/api/organization/grants', body)).toEqual({
      status: 403,
      body: { error: 'forbidden', permission: 'organization.manage_organization_roles' },
    });
    expect((await h.call('owner', 'POST', '/api/organization/grants', body)).status).toBe(201);
  });

  it('answers not_found for another organization’s scope or members subject', async () => {
    const before = grantRows();
    for (const body of [
      grantBody('work_package', ids.WB, 'user', h.userId('plain'), 'package-viewer'),
      grantBody('organization', 'other', 'user', h.userId('plain'), 'project-viewer'),
      grantBody('project', ids.P, 'organization_members', 'other', 'project-viewer'),
    ])
      expect(await h.call('owner', 'POST', '/api/organization/grants', body)).toEqual({
        status: 404,
        body: { error: 'not_found' },
      });
    expect(grantRows()).toEqual(before);
  });

  it('answers the store’s refusals, writing nothing', async () => {
    revokeMachineCredential(h.sqlite, ids.K, 5);
    h.sqlite.run(
      "INSERT INTO access_group(id,organization_id,name,created_at) VALUES('foreign-group','other','Foreign',1)",
    );
    const before = grantRows();
    for (const [body, status, error] of [
      [
        grantBody('project', ids.P, 'user', h.userId('plain'), 'org-admin'),
        409,
        'role_scope_mismatch',
      ],
      [
        grantBody('project', ids.P, 'user', 'no-such-member', 'project-viewer'),
        409,
        'not_a_member',
      ],
      [
        grantBody('project', ids.P, 'group', 'foreign-group', 'project-viewer'),
        404,
        'unknown_group',
      ],
      [
        grantBody('project', ids.P, 'machine_credential', ids.K, 'project-viewer'),
        404,
        'unknown_credential',
      ],
      [grantBody('project', ids.P, 'user', h.userId('plain'), 'no-such-role'), 404, 'unknown_role'],
      [
        grantBody('project', ids.P, 'user', h.userId('manager'), 'project-manager'),
        409,
        'already_granted',
      ],
    ] as const)
      expect(await h.call('owner', 'POST', '/api/organization/grants', body)).toEqual({
        status,
        body: { error },
      });
    expect(grantRows()).toEqual(before);
    expect(auditRows()).toEqual([]);
  });

  it('the last super-admin: revoking the only direct holder is refused, then handed over', async () => {
    const own = h.sqlite
      .query<{ id: string }, [string]>(
        "SELECT id FROM access_grant WHERE subject_id = ? AND role_id = 'org-super-admin'",
      )
      .get(h.userId('owner'));
    if (own === null) throw new Error('fixture super-admin grant absent');
    expect(await h.call('owner', 'DELETE', '/api/organization/grants/' + own.id)).toEqual({
      status: 409,
      body: { error: 'last_super_admin' },
    });
    expect(auditRows()).toEqual([]);
    expect(
      (
        await h.call(
          'owner',
          'POST',
          '/api/organization/grants',
          grantBody('organization', 'org', 'user', h.userId('admin'), 'org-super-admin'),
        )
      ).status,
    ).toBe(201);
    expect(await h.call('owner', 'DELETE', '/api/organization/grants/' + own.id)).toEqual({
      status: 204,
      body: null,
    });
    expect(auditRows().map(({ action }) => action)).toEqual(['access_granted', 'access_revoked']);
  });

  it('revokes under the permission granting needs, and hides another project’s grant', async () => {
    const granted = await h.call(
      'admin',
      'POST',
      '/api/organization/grants',
      grantBody('work_package', ids.X, 'machine_credential', ids.K, 'package-viewer'),
    );
    const { id } = (granted.body as { grant: { id: string } }).grant;
    expect(await h.call('manager', 'DELETE', '/api/organization/grants/' + id)).toEqual({
      status: 404,
      body: { error: 'not_found' },
    });
    expect(await h.call('plain', 'DELETE', '/api/organization/grants/' + id)).toEqual({
      status: 404,
      body: { error: 'not_found' },
    });
    expect(await h.call('viewer', 'DELETE', '/api/organization/grants/' + id)).toEqual({
      status: 403,
      body: { error: 'forbidden', permission: 'project.grant' },
    });
    expect(await h.call('admin', 'DELETE', '/api/organization/grants/' + id)).toEqual({
      status: 204,
      body: null,
    });
    expect(await h.call('admin', 'DELETE', '/api/organization/grants/' + id)).toEqual({
      status: 404,
      body: { error: 'not_found' },
    });
  });

  it('audit cannot be written: the grant rolls back and the caller receives a server error', async () => {
    h.sqlite.run(
      "CREATE TRIGGER refuse_grant_audit BEFORE INSERT ON organization_audit WHEN NEW.action='access_granted' BEGIN SELECT RAISE(ABORT,'grant audit unavailable'); END",
    );
    const before = grantRows();
    expect(
      (
        await h.call(
          'admin',
          'POST',
          '/api/organization/grants',
          grantBody('project', ids.P, 'user', h.userId('plain'), 'project-viewer'),
        )
      ).status,
    ).toBe(500);
    expect(grantRows()).toEqual(before);
    expect(auditRows()).toEqual([]);
  });
});

describe('a machine credential subject (P17)', () => {
  it('takes a person’s permission: a project-manager cannot grant its agent an organization-scope role', async () => {
    const before = grantRows();
    expect(
      await h.call(
        'manager',
        'POST',
        '/api/organization/grants',
        grantBody('organization', 'org', 'machine_credential', ids.K, 'project-contributor'),
      ),
    ).toEqual({
      status: 403,
      body: { error: 'forbidden', permission: 'organization.manage_access' },
    });
    expect(grantRows()).toEqual(before);
  });

  it('no escalation for a credential subject either: the organization-role permission alone grants it no org-admin', async () => {
    h.grantPermissions('org', 'manager', ['organization.manage_organization_roles']);
    const before = grantRows();
    expect(
      await h.call(
        'manager',
        'POST',
        '/api/organization/grants',
        grantBody('organization', 'org', 'machine_credential', ids.K, 'org-admin'),
      ),
    ).toEqual({
      status: 403,
      body: { error: 'forbidden', permission: 'organization.navigate' },
    });
    expect(grantRows()).toEqual(before);
  });

  it('a project-manager grants its agent write on one package, which the agent then holds alone', async () => {
    const granted = await h.call(
      'manager',
      'POST',
      '/api/organization/grants',
      grantBody('work_package', ids.W, 'machine_credential', ids.K, 'package-contributor'),
    );
    expect(granted.status).toBe(201);
    expect(granted.body).toMatchObject({
      grant: { subjectKind: 'machine_credential', subjectId: ids.K, roleId: 'package-contributor' },
    });
    expect(auditRows().map(({ action, actor_id }) => [action, actor_id])).toEqual([
      ['access_granted', h.userId('manager')],
    ]);
    const connection = openConnection(h.databasePath());
    try {
      const decisions = new AccessDecisionRepository(connection.db);
      const agent = {
        id: h.userId('manager'),
        authentication: {
          kind: 'machine' as const,
          credentialId: ids.K,
          personId: 'manager-agent',
        },
      };
      const on = async (packageId: string) => {
        const target = await decisions.packageTargetOf(packageId, 'org');
        if (target === null) throw new Error('fixture package target absent');
        return await authorize(decisions, agent, target, 'package.write');
      };
      expect((await on(ids.W)).ok).toBe(true);
      expect(await on(ids.X)).toEqual({ ok: false, reason: 'not_found' });
    } finally {
      connection.close();
    }
  });

  it('refuses a machine principal before any grant row is read, writing nothing', async () => {
    h.grant('org', 'manager', 'org-super-admin');
    // A corrupt role row the agent's own grant reaches: any read of its grants throws.
    grantCredential(h.sqlite, 'org', ids.K, 'project-contributor', 'organization', 'org');
    h.sqlite.run('PRAGMA ignore_check_constraints=ON');
    h.sqlite.run(
      "INSERT INTO access_role_permission(role_id,permission) VALUES('project-contributor','unknown.permission')",
    );
    const connection = openConnection(h.databasePath());
    try {
      const repository = new GrantAdministrationRepository(connection.db, new WriteCoordinator());
      const id = h.userId('manager');
      const outcome = await repository.grant(
        'org',
        { id, authentication: { kind: 'machine', credentialId: ids.K, personId: 'manager-agent' } },
        {
          id: 'machine-written',
          scope: { kind: 'project', projectId: ids.P },
          subject: { kind: 'user', userId: h.userId('plain') },
          roleId: 'project-viewer',
        },
        { actor: { kind: 'user', userId: id }, at: 10, auditId: 'machine-grant' },
      );
      expect(outcome).toEqual({
        ok: false,
        refusal: 'forbidden',
        permission: 'organization.manage_access',
      });
      expect(
        h.sqlite.query("SELECT count(*) AS n FROM access_grant WHERE id = 'machine-written'").get(),
      ).toEqual({ n: 0 });
      expect(auditRows()).toEqual([]);
    } finally {
      connection.close();
    }
  });
});

describe('listing grants', () => {
  it('lists grants under organization.read and refuses a plain member, who still lists their own', async () => {
    expect(await h.call('plain', 'GET', '/api/organization/grants')).toEqual({
      status: 403,
      body: { error: 'forbidden', permission: 'organization.read' },
    });
    expect(await h.call('plain', 'GET', '/api/organization/grants?subject=me')).toEqual({
      status: 200,
      body: { grants: [] },
    });
    await h.call(
      'admin',
      'POST',
      '/api/organization/grants',
      grantBody('project', ids.P, 'user', h.userId('plain'), 'project-viewer'),
    );
    const mine = await h.call('plain', 'GET', '/api/organization/grants?subject=me');
    expect(
      (mine.body as { grants: { scopeId: string; roleId: string }[] }).grants.map(
        ({ scopeId, roleId }) => [scopeId, roleId],
      ),
    ).toEqual([[ids.P, 'project-viewer']]);
    const all = await h.call('viewer', 'GET', '/api/organization/grants?scope=project:' + ids.P);
    expect(all.status).toBe(200);
    expect(
      (all.body as { grants: { subjectId: string; roleId: string }[] }).grants
        .map(({ subjectId, roleId }) => [subjectId, roleId])
        .sort(),
    ).toEqual(
      [
        [h.userId('admin'), 'project-manager'],
        [h.userId('manager'), 'project-manager'],
        [h.userId('plain'), 'project-viewer'],
      ].sort(),
    );
  });

  it('omits grants on a work package the caller cannot read', async () => {
    h.sqlite.run('UPDATE work_package SET restricted = 1 WHERE id = ?', [ids.X]);
    const listed = await h.call(
      'viewer',
      'GET',
      '/api/organization/grants?scope=work_package:' + ids.X,
    );
    expect(listed).toEqual({ status: 200, body: { grants: [] } });
    const admin = await h.call(
      'admin',
      'GET',
      '/api/organization/grants?scope=work_package:' + ids.X,
    );
    expect((admin.body as { grants: unknown[] }).grants).toHaveLength(1);
  });
});
