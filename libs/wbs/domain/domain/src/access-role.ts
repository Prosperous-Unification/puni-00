/** What a role or a grant scope is attached to, broadest first (`wbs-permissions` P1, P8). */
export const ACCESS_OBJECT_KINDS = ['organization', 'project', 'work_package'] as const;

export type AccessObjectKind = (typeof ACCESS_OBJECT_KINDS)[number];

/**
 * A permission's evaluation kind (`wbs-custom-permissions` CP16): an object kind,
 * or `any` for navigation, which every role of every kind may hold.
 */
export type PermissionKind = AccessObjectKind | 'any';

/**
 * The permission vocabulary with its kind metadata: `wbs-permissions`
 * "Permission vocabulary" and the rows of `permission-matrix.md`. Role
 * validation reads `kind`, never the id's prefix (CP16), so `organization.navigate`
 * is `any` despite its name. Tests compare these ids with the matrix's, never
 * a count (CP4); a new permission is a new entry plus its built-in seed rows.
 */
export const PERMISSIONS = [
  { id: 'organization.navigate', kind: 'any' },
  { id: 'organization.read', kind: 'organization' },
  { id: 'organization.manage_members', kind: 'organization' },
  { id: 'organization.manage_directory', kind: 'organization' },
  { id: 'organization.manage_spaces', kind: 'organization' },
  { id: 'organization.create_project', kind: 'organization' },
  { id: 'organization.manage_access', kind: 'organization' },
  { id: 'organization.manage_organization_roles', kind: 'organization' },
  { id: 'organization.manage_security', kind: 'organization' },
  { id: 'organization.manage_capacity_mode', kind: 'organization' },
  { id: 'organization.recover_restricted', kind: 'organization' },
  { id: 'organization.manage_settings', kind: 'organization' },
  { id: 'project.read', kind: 'project' },
  { id: 'project.manage_settings', kind: 'project' },
  { id: 'project.manage_budgets', kind: 'project' },
  { id: 'project.manage_dependencies', kind: 'project' },
  { id: 'project.manage_packages', kind: 'project' },
  { id: 'project.grant', kind: 'project' },
  { id: 'package.read', kind: 'work_package' },
  { id: 'package.write', kind: 'work_package' },
  { id: 'package.manage_settings', kind: 'work_package' },
  { id: 'package.claim_for_others', kind: 'work_package' },
] as const satisfies readonly { readonly id: string; readonly kind: PermissionKind }[];

export type Permission = (typeof PERMISSIONS)[number]['id'];

const KIND_OF_PERMISSION: ReadonlyMap<string, PermissionKind> = new Map(
  PERMISSIONS.map(({ id, kind }) => [id, kind]),
);

/** Whether a string read from storage or a request names a permission of {@link PERMISSIONS}. */
export function isPermission(candidate: string): candidate is Permission {
  return KIND_OF_PERMISSION.has(candidate);
}

/** The {@link PERMISSIONS} entry's kind; the vocabulary is closed, so every id has one. */
export function kindOfPermission(permission: Permission): PermissionKind {
  const kind = KIND_OF_PERMISSION.get(permission);
  if (kind === undefined) throw new Error(`permission ${permission} has no kind metadata`);
  return kind;
}

const BREADTH: Readonly<Record<AccessObjectKind, number>> = {
  organization: 3,
  project: 2,
  work_package: 1,
};

/**
 * Whether a role declared on `objectKind` may hold `permission` (CP7, CP16):
 * the permission's metadata kind is `any`, the role's kind or a kind beneath it,
 * so a project role may hold `package.*` and never an organization permission.
 * Read from {@link PERMISSIONS}' metadata, never the id's prefix.
 *
 * Proof: reading the kind from the id's prefix instead (so
 * `organization.navigate` counts as organization-kind) failed `every seeded
 * row satisfies roleMayHold` in `access-role.test.ts` on `package-manager`;
 * watched 2026-10-25.
 */
export function roleMayHold(objectKind: AccessObjectKind, permission: Permission): boolean {
  const kind = kindOfPermission(permission);
  return kind === 'any' || BREADTH[kind] <= BREADTH[objectKind];
}

/**
 * Whether a role declared on `roleKind` may be granted at a scope of
 * `scopeKind` (`wbs-permissions` "Tables"): the role's kind is the scope's kind
 * or a kind beneath it, so `package-viewer` at organization scope is allowed
 * and `org-admin` at project scope is not (`role_scope_mismatch`).
 */
export function roleFitsScope(roleKind: AccessObjectKind, scopeKind: AccessObjectKind): boolean {
  return BREADTH[roleKind] <= BREADTH[scopeKind];
}

/**
 * The nine built-in roles and their sets, the seed `add_access_grants` writes
 * into `access_role` and `access_role_permission` (`wbs-permissions` E7,
 * `wbs-custom-permissions` CP7). `level` is display order only (CP1); no
 * decision reads it. `reachesRestricted` is `access_role.reaches_restricted`
 * (CP18): set for `org-admin` and `org-super-admin` only. `access-role.test.ts` and `access-grant-migration.db.test.ts`
 * hold this list and the migration's rows equal to `permission-matrix.md` cell by cell.
 */
export const BUILT_IN_ROLES = [
  {
    id: 'org-super-admin',
    objectKind: 'organization',
    level: 5,
    reachesRestricted: true,
    permissions: [
      'organization.navigate',
      'organization.read',
      'organization.manage_members',
      'organization.manage_directory',
      'organization.manage_spaces',
      'organization.create_project',
      'organization.manage_access',
      'organization.manage_organization_roles',
      'organization.manage_security',
      'organization.manage_capacity_mode',
      'organization.recover_restricted',
      'organization.manage_settings',
      'project.read',
      'project.manage_settings',
      'project.manage_budgets',
      'project.manage_dependencies',
      'project.manage_packages',
      'project.grant',
      'package.read',
      'package.write',
      'package.manage_settings',
      'package.claim_for_others',
    ],
  },
  {
    id: 'org-admin',
    objectKind: 'organization',
    level: 4,
    reachesRestricted: true,
    permissions: [
      'organization.navigate',
      'organization.read',
      'organization.manage_members',
      'organization.manage_directory',
      'organization.manage_spaces',
      'organization.create_project',
      'organization.manage_access',
      'organization.manage_settings',
      'project.read',
      'project.manage_settings',
      'project.manage_budgets',
      'project.manage_dependencies',
      'project.manage_packages',
      'project.grant',
      'package.read',
      'package.write',
      'package.manage_settings',
      'package.claim_for_others',
    ],
  },
  {
    id: 'org-viewer',
    objectKind: 'organization',
    level: 1,
    reachesRestricted: false,
    permissions: ['organization.navigate', 'organization.read', 'project.read', 'package.read'],
  },
  {
    id: 'project-manager',
    objectKind: 'project',
    level: 3,
    reachesRestricted: false,
    permissions: [
      'organization.navigate',
      'project.read',
      'project.manage_settings',
      'project.manage_budgets',
      'project.manage_dependencies',
      'project.manage_packages',
      'project.grant',
      'package.read',
      'package.write',
      'package.manage_settings',
      'package.claim_for_others',
    ],
  },
  {
    id: 'project-contributor',
    objectKind: 'project',
    level: 2,
    reachesRestricted: false,
    permissions: ['organization.navigate', 'project.read', 'package.read', 'package.write'],
  },
  {
    id: 'project-viewer',
    objectKind: 'project',
    level: 1,
    reachesRestricted: false,
    permissions: ['organization.navigate', 'project.read', 'package.read'],
  },
  {
    id: 'package-manager',
    objectKind: 'work_package',
    level: 3,
    reachesRestricted: false,
    permissions: [
      'organization.navigate',
      'package.read',
      'package.write',
      'package.manage_settings',
      'package.claim_for_others',
    ],
  },
  {
    id: 'package-contributor',
    objectKind: 'work_package',
    level: 2,
    reachesRestricted: false,
    permissions: ['organization.navigate', 'package.read', 'package.write'],
  },
  {
    id: 'package-viewer',
    objectKind: 'work_package',
    level: 1,
    reachesRestricted: false,
    permissions: ['organization.navigate', 'package.read'],
  },
] as const satisfies readonly {
  readonly id: string;
  readonly objectKind: AccessObjectKind;
  readonly level: 1 | 2 | 3 | 4 | 5;
  readonly reachesRestricted: boolean;
  readonly permissions: readonly Permission[];
}[];

export type BuiltInRoleId = (typeof BUILT_IN_ROLES)[number]['id'];

function permissionsOfBuiltIn(id: BuiltInRoleId): readonly Permission[] {
  const role = BUILT_IN_ROLES.find((candidate) => candidate.id === id);
  if (role === undefined) throw new Error(`built-in role ${id} is not seeded`);
  return role.permissions;
}

/**
 * The machine boundary (`wbs-permissions` P12, `wbs-custom-permissions` CP8):
 * the union of the seeded `project-contributor` and `package-contributor` sets.
 * A `machine` or `consent` principal's effective set is intersected with it, so
 * no grant, manage or claim-for-others permission ever reaches an agent.
 *
 * Proof: adding `project.manage_budgets` to this union failed `a machine
 * principal never manages budgets, whatever its grant` in `access-role.test.ts`;
 * adding `package.claim_for_others` to `package-contributor`'s seed above failed
 * `a machine principal never claims for others, whatever its grant` and the
 * matrix cases; both watched 2026-10-25. Adding `package.manage_settings`
 * made `a person is uncapped; a credential holding org-admin reads as
 * contributor` (`access-decisions.db.test.ts`) read it; watched 2026-11-08.
 */
export const CONTRIBUTOR_CAP: ReadonlySet<Permission> = new Set([
  ...permissionsOfBuiltIn('project-contributor'),
  ...permissionsOfBuiltIn('package-contributor'),
]);

/**
 * What an organization-scope `org-admin` or `org-super-admin` keeps on a
 * restricted work package (`wbs-custom-permissions` CP18): it reads, never writes.
 */
export const READ_ONLY: ReadonlySet<Permission> = new Set<Permission>([
  'organization.navigate',
  'project.read',
  'package.read',
]);

/** Who a grant names (`wbs-permissions` E7, P17). */
export const GRANT_SUBJECT_KINDS = [
  'user',
  'group',
  'organization_members',
  'machine_credential',
] as const;

export type GrantSubjectKind = (typeof GRANT_SUBJECT_KINDS)[number];

/**
 * The permission granting or revoking a role of `roleKind` at a scope of
 * `scopeKind` to a subject of `subjectKind` needs (`wbs-permissions` P11,
 * CP13): an organization role, or any grant to the organization-members
 * subject, `organization.manage_organization_roles`; a project role, or a
 * package role at organization scope, `organization.manage_access`; a package
 * role at a project or work package, `project.grant` at that project, which
 * `organization.manage_access` also satisfies. A machine credential subject
 * needs what a person needs (P17). The escalation comparison is the caller's,
 * beside this.
 */
export function grantPermissionOf(
  roleKind: AccessObjectKind,
  scopeKind: AccessObjectKind,
  subjectKind: GrantSubjectKind,
): 'organization.manage_organization_roles' | 'organization.manage_access' | 'project.grant' {
  if (roleKind === 'organization' || subjectKind === 'organization_members')
    return 'organization.manage_organization_roles';
  if (roleKind === 'project' || scopeKind === 'organization') return 'organization.manage_access';
  return 'project.grant';
}

/**
 * What wrote a grant: the `add_access_grants` backfill, a grant route, an
 * invitation's initial grant, a creation (P6), or the host operator's
 * `access-grant-cli` (P21). Only `backfill` rows let that migration roll back.
 */
export const GRANT_ORIGINS = ['backfill', 'route', 'invitation', 'creation', 'operator'] as const;

export type GrantOrigin = (typeof GRANT_ORIGINS)[number];

/** One grant's identity as every effective-set read reports it (`wbs-permissions` P14). */
export interface GrantProvenance {
  readonly scopeKind: AccessObjectKind;
  readonly scopeId: string;
  readonly subjectKind: GrantSubjectKind;
  readonly subjectId: string;
  readonly roleId: string;
}

/**
 * One reaching grant with its role's set, already validated against
 * {@link PERMISSIONS} and {@link roleMayHold} (CP9). `reachesRestricted` is
 * the role's `access_role.reaches_restricted` (CP18): only a role with the flag
 * earns the restricted-target admin read, whatever its name or set.
 */
export interface ReachingGrant extends GrantProvenance {
  readonly reachesRestricted: boolean;
  readonly permissions: ReadonlySet<Permission>;
}

/** The target a decision is about, as far as the transformation needs it. */
export type GrantTarget =
  | { readonly kind: 'organization' }
  | { readonly kind: 'project' }
  | { readonly kind: 'work_package'; readonly restricted: boolean };

/** The three outcomes of {@link permissionsOnTarget}. */
export type GrantOnTarget =
  | { readonly outcome: 'unchanged'; readonly permissions: ReadonlySet<Permission> }
  | { readonly outcome: 'read_only'; readonly permissions: ReadonlySet<Permission> }
  | { readonly outcome: 'skipped' };

/**
 * P5 in sets (`wbs-custom-permissions` CP18). On a restricted work package an
 * organization-scope grant of a role whose `reachesRestricted` is set (the
 * built-in `org-admin` and `org-super-admin`, or a custom organization role
 * that opted in) held by anyone but the organization-members subject is
 * intersected with {@link READ_ONLY}; every other organization-scope grant is
 * skipped, custom organization roles without the flag included even when their
 * set equals `org-admin`'s. A grant naming the project or the package, and
 * every grant on an unrestricted target, is unchanged. Runs after row
 * validation and before the cap.
 *
 * Proof: returning the built-in admin's set unchanged on a restricted target
 * failed `an org-admin reads a restricted work package and never writes it`;
 * admitting a role holding `organization.manage_access` without
 * the flag failed `a custom organization role equal to org-admin reads no
 * restricted work package`, and reading the two built-in ids instead of the
 * flag failed `a custom organization role that opts in reads a restricted work
 * package and never writes it`; all three in `access-role.test.ts`, watched
 * 2026-11-03. On stored rows (`access-decisions.db.test.ts`, 2026-11-08):
 * answering `unchanged` instead of `skipped` let an `org-viewer` read a
 * restricted package (`org-viewer, project and package roles at organization
 * scope and the members subject are skipped`), and the unchanged admin set
 * made `org-admin and org-super-admin read a restricted package and never
 * write it` receive every organization permission.
 */
export function permissionsOnTarget(grant: ReachingGrant, target: GrantTarget): GrantOnTarget {
  if (target.kind !== 'work_package' || !target.restricted || grant.scopeKind !== 'organization')
    return { outcome: 'unchanged', permissions: grant.permissions };
  const readsAsAdmin = grant.reachesRestricted && grant.subjectKind !== 'organization_members';
  if (!readsAsAdmin) return { outcome: 'skipped' };
  return {
    outcome: 'read_only',
    permissions: new Set([...grant.permissions].filter((permission) => READ_ONLY.has(permission))),
  };
}

/**
 * One principal's permissions on one target (`wbs-custom-permissions` CP1):
 * the union of the reaching grants' sets after {@link permissionsOnTarget},
 * intersected with the cap, and the grants that contributed.
 */
export interface EffectiveRole {
  readonly permissions: ReadonlySet<Permission>;
  readonly via: readonly GrantProvenance[];
}

/**
 * Combines validated reaching grants into an {@link EffectiveRole}: each grant
 * transformed for the target, skipped ones dropped from `via`, the union
 * intersected with `cap` when the principal is a `machine` or `consent`
 * principal ({@link CONTRIBUTOR_CAP}); `cap` null means a person, uncapped (P12).
 */
export function combineGrants(
  grants: readonly ReachingGrant[],
  target: GrantTarget,
  cap: ReadonlySet<Permission> | null,
): EffectiveRole {
  const permissions = new Set<Permission>();
  const via: GrantProvenance[] = [];
  for (const grant of grants) {
    const onTarget = permissionsOnTarget(grant, target);
    if (onTarget.outcome === 'skipped') continue;
    const { scopeKind, scopeId, subjectKind, subjectId, roleId } = grant;
    via.push({ scopeKind, scopeId, subjectKind, subjectId, roleId });
    for (const permission of onTarget.permissions)
      if (cap === null || cap.has(permission)) permissions.add(permission);
  }
  return { permissions, via };
}

/**
 * The one decision every call site makes (`wbs-custom-permissions` CP1): set
 * membership. Null is "no grant reaches the target" (invisible), never a set.
 */
export function may(effective: EffectiveRole | null, permission: Permission): boolean {
  return effective?.permissions.has(permission) === true;
}

/**
 * Where a decision or a setting resolves, discriminated by level and ending at
 * the target's own level (`wbs-permissions` P13, P14; shared with
 * `wbs-work-packages`' `resolveSetting`). A project sits in one space or none.
 */
export type ScopeChain = OrganizationChain | SpaceChain | ProjectChain | WorkPackageChain;

export interface OrganizationChain {
  readonly level: 'organization';
  readonly organizationId: string;
}

export interface SpaceChain {
  readonly level: 'space';
  readonly organizationId: string;
  readonly spaceId: string;
}

export interface ProjectChain {
  readonly level: 'project';
  readonly organizationId: string;
  /** Null: an organization-level project (P14). */
  readonly spaceId: string | null;
  readonly projectId: string;
}

export interface WorkPackageChain {
  readonly level: 'work_package';
  readonly organizationId: string;
  readonly spaceId: string | null;
  readonly projectId: string;
  readonly workPackageId: string;
}

/**
 * A work package before the project entity exists (`wbs-permissions` P13):
 * until `wbs-work-packages` slice 2 a package is addressed by its organization
 * and its own id only. Task 3.4 removes it.
 */
export interface InterimPackageChain {
  readonly level: 'work_package';
  readonly organizationId: string;
  readonly workPackageId: string;
}

/**
 * One raw row of an effective-set read, before validation
 * (`wbs-custom-permissions` "Effective set"): one permission of one reaching
 * grant, with `permission` null when the grant's role has no row (the `LEFT
 * JOIN` keeps it so {@link reachingGrantsOf} can throw {@link EmptyRoleSet}).
 * Kinds are the stored strings; the migration's CHECKs bound them and
 * {@link reachingGrantsOf} still refuses one outside its vocabulary.
 */
export interface StoredGrantRow {
  readonly grantId: string;
  readonly scopeKind: string;
  readonly scopeId: string;
  readonly subjectKind: string;
  readonly subjectId: string;
  readonly roleId: string;
  readonly objectKind: string;
  readonly reachesRestricted: boolean;
  readonly permission: string | null;
}

/** A stored permission row outside {@link PERMISSIONS} (CP9): corrupt state, never skipped. */
export class UnknownPermissionRow extends Error {
  override name = 'UnknownPermissionRow' as const;
  constructor(roleId: string, permission: string) {
    super(`access role ${roleId} holds ${permission}, which is not in the permission vocabulary`);
  }
}

/** A stored permission row its role's kind may not hold ({@link roleMayHold}, CP7): corrupt state. */
export class PermissionKindRow extends Error {
  override name = 'PermissionKindRow' as const;
  constructor(roleId: string, objectKind: AccessObjectKind, permission: Permission) {
    super(
      `access role ${roleId} of kind ${objectKind} holds ${permission}, which that kind may not hold`,
    );
  }
}

/** A reaching grant whose role has no permission row (CP9): a stored role is never empty. */
export class EmptyRoleSet extends Error {
  override name = 'EmptyRoleSet' as const;
  constructor(grantId: string, roleId: string) {
    super(`grant ${grantId} names access role ${roleId}, which holds no permission`);
  }
}

function checkedMember<T extends string>(
  vocabulary: readonly T[],
  value: string,
  column: string,
): T {
  const member = vocabulary.find((candidate) => candidate === value);
  // Proof: returning the value unchecked made `throws on a grant scope kind
  // outside its vocabulary, on both statements` (access-decisions.db.test.ts)
  // resolve; watched 2026-11-08.
  if (member === undefined) throw new Error(`stored ${column} ${value} is outside its vocabulary`);
  return member;
}

/**
 * Validates every raw row of every reaching grant before any transformation,
 * kind rule or cap (`wbs-custom-permissions` CP9) and groups them per grant,
 * in first-seen order. Never filters: one corrupt row fails the whole read.
 *
 * @throws {UnknownPermissionRow} for a permission outside {@link PERMISSIONS}.
 * @throws {PermissionKindRow} for a permission the role's kind may not hold.
 * @throws {EmptyRoleSet} for a grant whose role has no row.
 * @throws Error for a scope, subject or object kind outside its vocabulary, or
 * an incompatible role/scope pair, or one grant read with two different identities.
 *
 * Proof, each alone in `access-decisions.db.test.ts`, watched 2026-11-08:
 * skipping an unknown row instead of throwing made `throws
 * UnknownPermissionRow on both statements` resolve; dropping the
 * {@link roleMayHold} check made `throws PermissionKindRow on both
 * statements` resolve; seeding `project.manage_settings` into
 * `package-manager` made `a package role at organization scope satisfies no
 * project permission` throw `PermissionKindRow` instead of answering.
 */
export function reachingGrantsOf(rows: readonly StoredGrantRow[]): ReachingGrant[] {
  const grants = new Map<
    string,
    { readonly grant: Omit<ReachingGrant, 'permissions'>; readonly permissions: Set<Permission> }
  >();
  for (const row of rows) {
    const objectKind = checkedMember(
      ACCESS_OBJECT_KINDS,
      row.objectKind,
      'access_role.object_kind',
    );
    const scopeKind = checkedMember(ACCESS_OBJECT_KINDS, row.scopeKind, 'access_grant.scope_kind');
    // Proof: raw-role-scope-compatibility removed only this check.
    // `throws on a misbound raw role before actual resource registration despite valid authority`
    // and `throws on a misbound nonorganization target grant before member summary filtering`
    // returned successful HTTP replies; all four `throws for an incompatible role scope through`
    // native cases and `rejects recognized raw role/scope pairs that the grant writer prohibits`
    // also failed. Restored all eight cases, including the valid broad-scope control.
    if (!roleFitsScope(objectKind, scopeKind))
      throw new Error(
        `grant ${row.grantId} role ${row.roleId} of ${objectKind} kind cannot be held at ${scopeKind} scope`,
      );
    let entry = grants.get(row.grantId);
    if (entry === undefined) {
      entry = {
        grant: {
          scopeKind,
          scopeId: row.scopeId,
          subjectKind: checkedMember(
            GRANT_SUBJECT_KINDS,
            row.subjectKind,
            'access_grant.subject_kind',
          ),
          subjectId: row.subjectId,
          roleId: row.roleId,
          reachesRestricted: row.reachesRestricted,
        },
        permissions: new Set(),
      };
      grants.set(row.grantId, entry);
    } else if (entry.grant.roleId !== row.roleId) {
      throw new Error(`grant ${row.grantId} was read with two roles`);
    }
    if (row.permission === null) throw new EmptyRoleSet(row.grantId, row.roleId);
    if (!isPermission(row.permission)) throw new UnknownPermissionRow(row.roleId, row.permission);
    if (!roleMayHold(objectKind, row.permission))
      throw new PermissionKindRow(row.roleId, objectKind, row.permission);
    entry.permissions.add(row.permission);
  }
  return [...grants.values()].map(({ grant, permissions }) => ({ ...grant, permissions }));
}

const NAVIGATION: ReadonlySet<Permission> = new Set<Permission>(['organization.navigate']);

/**
 * The read permission that makes a target visible (`wbs-custom-permissions`
 * CP17); the organization has none because it is always visible to its
 * members (`wbs-permissions` P10).
 */
const READ_PERMISSION_OF: Readonly<Record<'project' | 'work_package', Permission>> = {
  project: 'project.read',
  work_package: 'package.read',
};

/**
 * One principal's {@link EffectiveRole} on one target from its validated
 * reaching grants ({@link reachingGrantsOf}): {@link combineGrants} with the
 * cap, then the visibility rule. A project or work package target answers
 * null when its read permission is not in the set (CP17), never merely when
 * the set is empty or no grant reaches it. The organization target is never
 * null (P10: membership is `resolve`'s question) and evaluates navigation in
 * the `any` mode (CP16, CP20): every reaching grant implies
 * `organization.navigate`; a grant at a project or work package contributes
 * only that there, an organization-scope grant its whole set besides.
 *
 * Proof: answering the set whenever a grant reached the target made `an
 * organization role without package.read lists nothing and every detail is
 * invisible` in `access-decisions.db.test.ts` answer `[project.manage_budgets]`;
 * watched 2026-11-08.
 */
export function effectiveRoleOn(
  grants: readonly ReachingGrant[],
  target: GrantTarget,
  cap: ReadonlySet<Permission> | null,
): EffectiveRole | null {
  // Proof: passing an organization-scope grant's set through without the
  // navigation union made `an organization role without package.read lists
  // nothing and every detail is invisible` (access-decisions.db.test.ts) lose
  // `organization.navigate` at the organization; watched 2026-11-08.
  if (target.kind === 'organization')
    return combineGrants(
      grants.map((grant) => ({
        ...grant,
        permissions:
          grant.scopeKind === 'organization'
            ? new Set([...grant.permissions, ...NAVIGATION])
            : NAVIGATION,
      })),
      target,
      cap,
    );
  const effective = combineGrants(grants, target, cap);
  return effective.permissions.has(READ_PERMISSION_OF[target.kind]) ? effective : null;
}

/** The P11 catalogue roles a personal invitation or join approval may offer at organization scope. */
export const INITIAL_ACCESS_ROLES = [
  'org-admin',
  'org-viewer',
  'project-contributor',
  'project-viewer',
] as const;
export type InitialAccessRole = (typeof INITIAL_ACCESS_ROLES)[number];

/** Initial access is an explicit catalogue role or none, separate from membership. */
export type InitialAccess =
  { readonly kind: 'none' } | { readonly kind: 'role'; readonly roleId: InitialAccessRole };

/** Normalizes the HTTP boundary's optional nullable selection into a fresh internal value. */
export function selectInitialAccess(roleId: InitialAccessRole | null): InitialAccess {
  return roleId === null ? { kind: 'none' } : { kind: 'role', roleId };
}
