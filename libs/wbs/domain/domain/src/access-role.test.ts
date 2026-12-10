import { readFileSync } from 'node:fs';

import { describe, expect, it } from 'bun:test';
import fc from 'fast-check';

import {
  ACCESS_OBJECT_KINDS,
  BUILT_IN_ROLES,
  combineGrants,
  CONTRIBUTOR_CAP,
  type EffectiveRole,
  grantPermissionOf,
  type GrantSubjectKind,
  type GrantTarget,
  kindOfPermission,
  may,
  type Permission,
  type PermissionKind,
  PERMISSIONS,
  permissionsOnTarget,
  type ReachingGrant,
  reachingGrantsOf,
  READ_ONLY,
  roleMayHold,
} from './access-role';
import { parsePermissionMatrix } from './permission-matrix';

const CHANGE = new URL('../../../../../openspec/changes/wbs-permissions/', import.meta.url);
const MATRIX = parsePermissionMatrix(readFileSync(new URL('permission-matrix.md', CHANGE), 'utf8'));

const PERMISSION_IDS: readonly Permission[] = PERMISSIONS.map(({ id }) => id);
const role = (id: string) => {
  const found = BUILT_IN_ROLES.find((candidate) => candidate.id === id);
  if (found === undefined) throw new Error(`no built-in ${id}`);
  return found;
};

function grantOf(
  roleId: string,
  overrides: Partial<ReachingGrant> = {},
  subjectKind: GrantSubjectKind = 'user',
): ReachingGrant {
  return {
    scopeKind: 'organization',
    scopeId: 'org-a',
    subjectKind,
    subjectId: subjectKind === 'organization_members' ? 'org-a' : 'dany',
    roleId,
    reachesRestricted: role(roleId).reachesRestricted,
    permissions: new Set(role(roleId).permissions),
    ...overrides,
  };
}

const RESTRICTED: GrantTarget = { kind: 'work_package', restricted: true };
const OPEN: GrantTarget = { kind: 'work_package', restricted: false };

describe('the catalogue against permission-matrix.md', () => {
  it('names the vocabulary of the matrix, ids compared, never a count', () => {
    expect([...PERMISSION_IDS].sort()).toEqual([...MATRIX.permissions].sort());
    expect(BUILT_IN_ROLES.map(({ id }) => id)).toEqual([...MATRIX.roles.keys()]);
  });

  // Proof: flipping one cell of the matrix (`package-contributor` ×
  // `package.write` emptied) failed this case on that cell alone; watched
  // 2026-10-25, the file restored after.
  it('seeds every built-in role with exactly its matrix column, cell by cell', () => {
    for (const [roleId, held] of MATRIX.roles)
      for (const permission of PERMISSION_IDS)
        expect({
          roleId,
          permission,
          held: new Set(role(roleId).permissions).has(permission),
        }).toEqual({ roleId, permission, held: held.has(permission) });
  });

  // Proof: assigning organization.manage_settings to the project scope failed its public kind assertion.
  it('evaluates each published permission at its specified scope', () => {
    const evaluationKinds = {
      'organization.navigate': 'any',
      'organization.read': 'organization',
      'organization.manage_members': 'organization',
      'organization.manage_directory': 'organization',
      'organization.manage_spaces': 'organization',
      'organization.create_project': 'organization',
      'organization.manage_access': 'organization',
      'organization.manage_organization_roles': 'organization',
      'organization.manage_security': 'organization',
      'organization.manage_capacity_mode': 'organization',
      'organization.recover_restricted': 'organization',
      'project.read': 'project',
      'project.manage_settings': 'project',
      'project.manage_budgets': 'project',
      'project.manage_dependencies': 'project',
      'project.manage_packages': 'project',
      'project.grant': 'project',
      'package.read': 'work_package',
      'package.write': 'work_package',
      'package.manage_settings': 'work_package',
      'package.claim_for_others': 'work_package',
      'organization.manage_settings': 'organization',
    } satisfies Record<Permission, PermissionKind>;
    for (const permission of PERMISSION_IDS)
      expect({ permission, kind: kindOfPermission(permission) }).toEqual({
        permission,
        kind: evaluationKinds[permission],
      });
  });

  // One case per permission: the roles holding it, read from the matrix.
  for (const permission of PERMISSIONS.map(({ id }) => id))
    it(`seeds ${permission} into exactly the roles of its matrix row`, () => {
      const holders = BUILT_IN_ROLES.filter((candidate) =>
        new Set<Permission>(candidate.permissions).has(permission),
      ).map(({ id }) => id);
      const expected = [...MATRIX.roles]
        .filter(([, held]) => held.has(permission))
        .map(([id]) => id);
      expect(holders).toEqual(expected);
      expect(may({ permissions: new Set([permission]), via: [] }, permission)).toBe(true);
    });
});

describe('parsePermissionMatrix', () => {
  const table = (header: string, row: string) =>
    `## Roles and the permissions they imply\n\n${header}\n| --- | --- |\n${row}\n\nafter\n`;

  it('refuses an unknown permission, an unknown role and an unknown cell rather than skip it', () => {
    expect(() =>
      parsePermissionMatrix(table('| Permission | org-admin |', '| `package.launch` | yes |')),
    ).toThrow('unknown permission');
    expect(() =>
      parsePermissionMatrix(table('| Permission | org-owner |', '| `package.read` | yes |')),
    ).toThrow('unknown role org-owner');
    expect(() =>
      parsePermissionMatrix(table('| Permission | org-admin |', '| `package.read` | maybe |')),
    ).toThrow('reads "maybe"');
    expect(() => parsePermissionMatrix('# nothing here\n')).toThrow('no "## Roles');
  });

  it('reads "shell only" as no row and a suffix after the id as the id', () => {
    const matrix = parsePermissionMatrix(
      table(
        '| Permission | package-viewer |',
        '| `project.read` | shell only (P3) |\n| `project.manage_dependencies` (reserved) | yes |',
      ),
    );
    expect(matrix.permissions).toEqual(['project.read', 'project.manage_dependencies']);
    expect([...(matrix.roles.get('package-viewer') ?? [])]).toEqual([
      'project.manage_dependencies',
    ]);
  });
});

describe('roleMayHold', () => {
  it('every seeded row satisfies roleMayHold', () => {
    for (const builtIn of BUILT_IN_ROLES)
      for (const permission of builtIn.permissions)
        expect({
          role: builtIn.id,
          permission,
          holds: roleMayHold(builtIn.objectKind, permission),
        }).toEqual({ role: builtIn.id, permission, holds: true });
  });

  it('never lets a project role hold an organization permission, nor a package role a project one', () => {
    for (const permission of PERMISSION_IDS) {
      const kind = kindOfPermission(permission);
      expect(roleMayHold('project', permission)).toBe(kind !== 'organization');
      expect(roleMayHold('work_package', permission)).toBe(
        kind === 'any' || kind === 'work_package',
      );
      expect(roleMayHold('organization', permission)).toBe(true);
    }
  });

  it('allows navigation in every kind, so a copy of package-manager is a valid package role', () => {
    for (const objectKind of ACCESS_OBJECT_KINDS)
      expect(roleMayHold(objectKind, 'organization.navigate')).toBe(true);
    expect(role('package-manager').permissions.every((p) => roleMayHold('work_package', p))).toBe(
      true,
    );
  });
});

describe('may and the cap', () => {
  it('is set membership, and null is invisible', () => {
    fc.assert(
      fc.property(
        fc.subarray([...PERMISSION_IDS]),
        fc.constantFrom(...PERMISSION_IDS),
        (held, asked) => {
          const effective: EffectiveRole = { permissions: new Set(held), via: [] };
          expect(may(effective, asked)).toBe(held.includes(asked));
          expect(may(null, asked)).toBe(false);
        },
      ),
    );
  });

  it('caps at the union of the two contributor sets, excluding every grant and manage permission', () => {
    expect([...CONTRIBUTOR_CAP].sort()).toEqual([
      'organization.navigate',
      'package.read',
      'package.write',
      'project.read',
    ]);
    for (const permission of PERMISSION_IDS)
      if (/manage|grant|claim_for_others/.test(permission))
        expect({ permission, capped: CONTRIBUTOR_CAP.has(permission) }).toEqual({
          permission,
          capped: false,
        });
  });

  it('a machine principal never manages budgets, whatever its grant', () => {
    for (const roleId of ['org-super-admin', 'org-admin', 'project-manager']) {
      const effective = combineGrants([grantOf(roleId)], OPEN, CONTRIBUTOR_CAP);
      expect(may(effective, 'project.manage_budgets')).toBe(false);
      expect(may(effective, 'package.write')).toBe(true);
    }
    const custom = grantOf('project-manager', {
      roleId: '01JCUSTOMBUDGETS',
      reachesRestricted: false,
      permissions: new Set<Permission>(['project.read', 'project.manage_budgets']),
    });
    expect(may(combineGrants([custom], OPEN, CONTRIBUTOR_CAP), 'project.manage_budgets')).toBe(
      false,
    );
    expect(may(combineGrants([custom], OPEN, null), 'project.manage_budgets')).toBe(true);
  });

  it('a machine principal never claims for others, whatever its grant', () => {
    for (const roleId of [
      'package-manager',
      'package-contributor',
      'project-manager',
      'org-admin',
    ]) {
      const effective = combineGrants(
        [grantOf(roleId, { scopeKind: 'work_package', scopeId: 'wp' })],
        OPEN,
        CONTRIBUTOR_CAP,
      );
      expect({ roleId, claims: may(effective, 'package.claim_for_others') }).toEqual({
        roleId,
        claims: false,
      });
    }
  });

  it('never widens a capped set beyond the cap, for any grants', () => {
    const anyGrant = fc.record({
      roleId: fc.constantFrom(...BUILT_IN_ROLES.map(({ id }) => id)),
      scopeKind: fc.constantFrom(...ACCESS_OBJECT_KINDS),
    });
    fc.assert(
      fc.property(fc.array(anyGrant, { maxLength: 6 }), fc.boolean(), (grants, restricted) => {
        const effective = combineGrants(
          grants.map(({ roleId, scopeKind }) => grantOf(roleId, { scopeKind })),
          { kind: 'work_package', restricted },
          CONTRIBUTOR_CAP,
        );
        for (const permission of effective.permissions)
          expect(CONTRIBUTOR_CAP.has(permission)).toBe(true);
      }),
    );
  });
});

describe('permissionsOnTarget (P5 in sets, CP18)', () => {
  it('leaves every grant unchanged on an unrestricted package, a project and the organization', () => {
    for (const target of [OPEN, { kind: 'project' }, { kind: 'organization' }] as const)
      for (const roleId of ['org-viewer', 'org-admin', 'project-contributor'])
        expect(permissionsOnTarget(grantOf(roleId), target)).toEqual({
          outcome: 'unchanged',
          permissions: new Set(role(roleId).permissions),
        });
  });

  it('leaves a grant naming the package or its project unchanged on a restricted package', () => {
    for (const scopeKind of ['project', 'work_package'] as const)
      expect(permissionsOnTarget(grantOf('package-manager', { scopeKind }), RESTRICTED)).toEqual({
        outcome: 'unchanged',
        permissions: new Set(role('package-manager').permissions),
      });
  });

  it('an org-admin reads a restricted work package and never writes it', () => {
    for (const roleId of ['org-admin', 'org-super-admin'])
      for (const subjectKind of ['user', 'group', 'machine_credential'] as const) {
        expect(permissionsOnTarget(grantOf(roleId, {}, subjectKind), RESTRICTED)).toEqual({
          outcome: 'read_only',
          permissions: READ_ONLY,
        });
        const effective = combineGrants([grantOf(roleId, {}, subjectKind)], RESTRICTED, null);
        expect(may(effective, 'package.read')).toBe(true);
        expect(may(effective, 'package.write')).toBe(false);
        expect(may(effective, 'package.manage_settings')).toBe(false);
      }
  });

  it('skips every other organization-scope grant on a restricted package', () => {
    for (const roleId of ['org-viewer', 'project-manager', 'project-contributor', 'package-viewer'])
      expect(permissionsOnTarget(grantOf(roleId), RESTRICTED)).toEqual({ outcome: 'skipped' });
    expect(
      permissionsOnTarget(grantOf('org-admin', {}, 'organization_members'), RESTRICTED),
    ).toEqual({ outcome: 'skipped' });
    const effective = combineGrants([grantOf('org-viewer')], RESTRICTED, null);
    expect(effective).toEqual({ permissions: new Set(), via: [] });
    expect(may(effective, 'package.read')).toBe(false);
  });

  it('a custom organization role equal to org-admin reads no restricted work package', () => {
    const custom = grantOf('org-admin', { roleId: '01JCUSTOMADMIN', reachesRestricted: false });
    expect(permissionsOnTarget(custom, RESTRICTED)).toEqual({ outcome: 'skipped' });
    expect(may(combineGrants([custom], RESTRICTED, null), 'package.read')).toBe(false);
    expect(may(combineGrants([custom], OPEN, null), 'package.write')).toBe(true);
  });

  it('a custom organization role that opts in reads a restricted work package and never writes it', () => {
    const optedIn = grantOf('org-viewer', {
      roleId: '01JCUSTOMAUDITORS',
      reachesRestricted: true,
      permissions: new Set<Permission>(['organization.navigate', 'package.read', 'package.write']),
    });
    expect(permissionsOnTarget(optedIn, RESTRICTED)).toEqual({
      outcome: 'read_only',
      permissions: new Set<Permission>(['organization.navigate', 'package.read']),
    });
    const effective = combineGrants([optedIn], RESTRICTED, null);
    expect(may(effective, 'package.read')).toBe(true);
    expect(may(effective, 'package.write')).toBe(false);
    expect(
      permissionsOnTarget({ ...optedIn, subjectKind: 'organization_members' }, RESTRICTED),
    ).toEqual({ outcome: 'skipped' });
  });

  it('seeds the restricted-target read for org-admin and org-super-admin only', () => {
    expect(
      BUILT_IN_ROLES.filter(({ reachesRestricted }) => reachesRestricted)
        .map(({ id }) => id)
        .sort(),
    ).toEqual(['org-admin', 'org-super-admin']);
  });

  it('unions the reaching grants and reports only the ones that contributed', () => {
    const effective = combineGrants(
      [
        grantOf('org-viewer'),
        grantOf('package-contributor', { scopeKind: 'work_package', scopeId: 'wp' }),
      ],
      RESTRICTED,
      null,
    );
    expect([...effective.permissions].sort()).toEqual([
      'organization.navigate',
      'package.read',
      'package.write',
    ]);
    expect(effective.via).toEqual([
      {
        scopeKind: 'work_package',
        scopeId: 'wp',
        subjectKind: 'user',
        subjectId: 'dany',
        roleId: 'package-contributor',
      },
    ]);
  });
});

describe('reachingGrantsOf', () => {
  // Unreachable through SQLite (`access_grant.id` is the key and `role_id` one
  // column), so the guard is proven on the pure function. Proof: with the
  // check removed this case did not throw; watched 2026-11-08.
  it('refuses one grant read with two roles', () => {
    const row = {
      grantId: 'grant-1',
      scopeKind: 'work_package',
      scopeId: 'wp-1',
      subjectKind: 'user',
      subjectId: 'ada',
      roleId: 'package-viewer',
      objectKind: 'work_package',
      reachesRestricted: false,
      permission: 'package.read',
    };
    expect(() => reachingGrantsOf([row, { ...row, roleId: 'package-manager' }])).toThrow(
      'grant grant-1 was read with two roles',
    );
  });
});

it('rejects recognized raw role/scope pairs that the grant writer prohibits', () => {
  const base = {
    grantId: 'bad-scope-grant',
    scopeId: 'scope-a',
    subjectKind: 'user',
    subjectId: 'ada',
    reachesRestricted: false,
    permission: 'package.read',
  };
  for (const [objectKind, scopeKind, roleId] of [
    ['project', 'work_package', 'project-contributor'],
    ['organization', 'project', 'org-admin'],
  ] as const) {
    expect(() => reachingGrantsOf([{ ...base, objectKind, scopeKind, roleId }])).toThrow(
      'bad-scope-grant',
    );
  }
});
it('preserves project and package contributor roles at organization scope in the raw decoder', () => {
  const base = {
    scopeKind: 'organization',
    scopeId: 'org-a',
    subjectKind: 'user',
    subjectId: 'ada',
    reachesRestricted: false,
    permission: 'package.read',
  };
  const decoded = reachingGrantsOf([
    { ...base, grantId: 'project-at-org', objectKind: 'project', roleId: 'project-contributor' },
    {
      ...base,
      grantId: 'package-at-org',
      objectKind: 'work_package',
      roleId: 'package-contributor',
    },
  ]);
  expect(decoded.map((grant) => grant.roleId)).toEqual([
    'project-contributor',
    'package-contributor',
  ]);
});

describe('grantPermissionOf (P11, CP13, P17)', () => {
  it('names the grant permission by role kind, scope and subject, a credential as a person', () => {
    for (const subjectKind of ['user', 'group', 'machine_credential'] as const) {
      expect(grantPermissionOf('organization', 'organization', subjectKind)).toBe(
        'organization.manage_organization_roles',
      );
      for (const scopeKind of ACCESS_OBJECT_KINDS.filter((kind) => kind !== 'work_package'))
        expect(grantPermissionOf('project', scopeKind, subjectKind)).toBe(
          'organization.manage_access',
        );
      expect(grantPermissionOf('work_package', 'organization', subjectKind)).toBe(
        'organization.manage_access',
      );
      expect(grantPermissionOf('work_package', 'project', subjectKind)).toBe('project.grant');
      expect(grantPermissionOf('work_package', 'work_package', subjectKind)).toBe('project.grant');
    }
  });

  it('asks the organization-role permission for every grant to every member', () => {
    for (const roleKind of ACCESS_OBJECT_KINDS)
      expect(grantPermissionOf(roleKind, 'work_package', 'organization_members')).toBe(
        'organization.manage_organization_roles',
      );
  });
});
