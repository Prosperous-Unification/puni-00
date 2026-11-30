import {
  type AccessAct,
  type AccessGrantRecord,
  accessSubjectOf,
  type AccessTarget,
  authorize,
  capOf,
  type GrantAdministration,
  type GrantAdministrationRefusal,
  type GrantListFilter,
  type GrantRequest,
  type GrantScope,
  type GrantSubject,
  retainAccessAct,
  retainSecurityPrincipal,
  type SecurityPrincipal,
} from '@wbs/core';
import {
  ACCESS_OBJECT_KINDS,
  type AccessObjectKind,
  grantPermissionOf,
  isPermission,
  type Permission,
  PermissionKindRow,
  PERMISSIONS,
  roleFitsScope,
  roleMayHold,
  UnknownPermissionRow,
} from '@wbs/domain';
import { and, eq, sql } from 'drizzle-orm';

import { appendGrantAudit } from './access-audit';
import { AccessDecisionRepository, readGrantComparisonAtIn } from './access-decisions';
import { findGrantIn, listGrantsIn, writeGrantIn } from './access-grant';
import type { Drizzle } from './db';
import type { Gate } from './gate';
import { accessGrant, accessGroupMember, organizationMembership } from './schema';
import { runSecurityTransaction } from './security-transaction';
import { readSettingTargetIn } from './settings';
import { LastSuperAdmin, requireSuperAdminIn } from './super-admin';

const callerNotAMember = { ok: false, refusal: 'caller_not_a_member' } as const;
const notFound = { ok: false, refusal: 'not_found' } as const;

function forbidden(permission: Permission) {
  return { ok: false, refusal: 'forbidden', permission } as const;
}

/** A catalogue role as P11 compares it: its kind and its full validated set. */
interface CatalogueRole {
  readonly objectKind: AccessObjectKind;
  readonly permissions: ReadonlySet<Permission>;
}

/**
 * The SQLite {@link GrantAdministration}: each act is one security
 * transaction in this process's write turn, so the caller's membership, P11's
 * permission and escalation comparison, the store's refusals, the write and
 * its audit row all read the state the act commits against.
 */
export class GrantAdministrationRepository implements GrantAdministration {
  constructor(
    private readonly db: Drizzle,
    private readonly gate: Gate,
  ) {}

  list(
    organizationId: string,
    principal: SecurityPrincipal,
    filter: GrantListFilter,
  ): Promise<
    | { readonly ok: true; readonly grants: readonly AccessGrantRecord[] }
    | GrantAdministrationRefusal
  > {
    principal = retainSecurityPrincipal(principal);
    filter = structuredClone(filter);
    return runSecurityTransaction(this.db, this.gate, async (tx) => {
      if (!isMemberIn(tx, organizationId, principal.id)) return callerNotAMember;
      const decisions = new AccessDecisionRepository(tx);
      if (filter.subject?.kind !== 'me') {
        const decision = await authorize(
          decisions,
          principal,
          { kind: 'organization', organizationId },
          'organization.read',
        );
        // Proof: with this refusal removed, `lists grants under organization.read
        // and refuses a plain member, who still lists their own` in
        // `grant.controller.db.test.ts` failed; watched 2026-11-30.
        if (principal.delegation !== undefined || !decision.ok)
          return forbidden('organization.read');
      }
      const subjects =
        filter.subject === undefined
          ? undefined
          : filter.subject.kind === 'me'
            ? reachingSubjectsIn(tx, organizationId, principal)
            : [filter.subject];
      const grants = listGrantsIn(tx, organizationId, filter.scope, subjects);
      const packages = await decisions.readablePackageIds(principal, organizationId);
      const projects = await decisions.readableProjectIds(principal, organizationId);
      return {
        ok: true,
        // Proof: with the predicate made `true ||`, `omits grants on a work
        // package the caller cannot read` in `grant.controller.db.test.ts` listed
        // the restricted package's grant to an org-viewer; watched 2026-11-30.
        grants: grants.filter(
          ({ scope }) =>
            scope.kind === 'organization' ||
            (scope.kind === 'project'
              ? projects.has(scope.projectId)
              : packages.has(scope.workPackageId)),
        ),
      } as const;
    });
  }

  grant(
    organizationId: string,
    principal: SecurityPrincipal,
    request: GrantRequest,
    act: AccessAct,
  ): Promise<
    { readonly ok: true; readonly grant: AccessGrantRecord } | GrantAdministrationRefusal
  > {
    act = retainAccessAct(act);
    principal = retainSecurityPrincipal(principal, userActorOf(act));
    request = structuredClone(request);
    return runSecurityTransaction(this.db, this.gate, async (tx) => {
      if (!isMemberIn(tx, organizationId, principal.id)) return callerNotAMember;
      const role = readRoleIn(tx, organizationId, request.roleId);
      if (role === null) return { ok: false, refusal: 'unknown_role' } as const;
      if (!roleFitsScope(role.objectKind, request.scope.kind))
        return { ok: false, refusal: 'role_scope_mismatch' } as const;
      const refusal = await administrationRefusalIn(
        tx,
        organizationId,
        principal,
        role,
        request.scope,
        request.subject,
      );
      if (refusal !== null) return refusal;
      const written = writeGrantIn(tx, organizationId, { ...request, origin: 'route' }, act);
      if (typeof written === 'string') return { ok: false, refusal: written } as const;
      appendGrantAudit(tx, {
        grant: written.grant,
        action: 'access_granted',
        auditId: act.auditId,
        actorId: principal.id,
        at: act.at,
        origin: 'route',
      });
      return { ok: true, grant: written.grant } as const;
    });
  }

  revoke(
    organizationId: string,
    principal: SecurityPrincipal,
    grantId: string,
    act: AccessAct,
  ): Promise<
    { readonly ok: true; readonly grant: AccessGrantRecord } | GrantAdministrationRefusal
  > {
    act = retainAccessAct(act);
    principal = retainSecurityPrincipal(principal, userActorOf(act));
    return runSecurityTransaction(
      this.db,
      this.gate,
      async (
        tx,
      ): Promise<
        { readonly ok: true; readonly grant: AccessGrantRecord } | GrantAdministrationRefusal
      > => {
        if (!isMemberIn(tx, organizationId, principal.id)) return callerNotAMember;
        const grant = findGrantIn(tx, organizationId, grantId);
        if (grant === undefined) return notFound;
        const role = readRoleIn(tx, organizationId, grant.roleId);
        if (role === null)
          throw new Error('access grant ' + grant.id + ' names absent access role ' + grant.roleId);
        const refusal = await administrationRefusalIn(
          tx,
          organizationId,
          principal,
          role,
          grant.scope,
          grant.subject,
        );
        if (refusal !== null) return refusal;
        tx.delete(accessGrant)
          .where(and(eq(accessGrant.id, grant.id), eq(accessGrant.organizationId, organizationId)))
          .run();
        requireSuperAdminIn(tx, organizationId);
        appendGrantAudit(tx, {
          grant,
          action: 'access_revoked',
          auditId: act.auditId,
          actorId: principal.id,
          at: act.at,
          origin: 'route',
        });
        return { ok: true, grant };
      },
    ).catch((failure: unknown) => {
      if (failure instanceof LastSuperAdmin)
        return { ok: false, refusal: 'last_super_admin' } as const;
      throw failure;
    });
  }
}

/** The member account a route act names; an operator never acts through a route. */
function userActorOf(act: AccessAct): string {
  if (act.actor.kind !== 'user') throw new Error('a grant route act names no member');
  return act.actor.userId;
}

/**
 * Why `principal` may not grant or revoke `role` at `scope` for `subject`, or
 * null (`wbs-permissions` P10, P11, P12, P17), in this order:
 * 1. a delegation or a machine principal is refused naming the grant
 *    permission before any grant row is read (no grant permission is in the cap);
 * 2. an organization-kind grant permission of {@link grantPermissionOf} at the
 *    organization, always a 403 because the organization is always visible (P10);
 * 3. a project or work package scope that is absent, another organization's or
 *    unreadable to the caller is `not_found`; then `project.grant` at the
 *    scope's project, or `organization.manage_access`, admits a package role;
 * 4. no escalation: every permission of the role is in the caller's
 *    grant-comparison set at the scope ({@link readGrantComparisonAtIn}), else
 *    the first missing one in catalogue order is named.
 *
 * A machine credential subject takes exactly a person's rule.
 */
async function administrationRefusalIn(
  tx: Drizzle,
  organizationId: string,
  principal: SecurityPrincipal,
  role: CatalogueRole,
  scope: GrantScope,
  subject: GrantSubject,
): Promise<GrantAdministrationRefusal | null> {
  const permission = grantPermissionOf(role.objectKind, scope.kind, subject.kind);
  const cap = capOf(accessSubjectOf(principal));
  // Proof: with this refusal removed, `refuses a machine principal before any
  // grant row is read, writing nothing` in `grant.controller.db.test.ts` failed:
  // the later reads met the agent's corrupt role row; watched 2026-11-30.
  if (principal.delegation !== undefined || (cap !== null && !cap.has(permission)))
    return forbidden(permission);
  const decisions = new AccessDecisionRepository(tx);
  const organization = { kind: 'organization', organizationId } as const;
  if (permission !== 'project.grant') {
    const decision = await authorize(decisions, principal, organization, permission);
    // Proof: with this refusal removed, `an org-admin grants project roles and
    // not organization roles` and three other cases of `grant.controller.db.test.ts`
    // failed; watched 2026-11-30.
    if (!decision.ok) return forbidden(permission);
  }
  const target = targetOf(tx, organizationId, scope);
  if (target === null) return notFound;
  // Proof: with this check removed, `a project-manager grants inside its
  // project only` and `revokes under the permission granting needs, and hides
  // another project’s grant` in `grant.controller.db.test.ts` failed; watched
  // 2026-11-30.
  if (
    target.kind !== 'organization' &&
    (await decisions.effectiveRoleAt(principal, target)) === null
  )
    return notFound;
  if (permission === 'project.grant') {
    if (target.kind === 'organization')
      throw new Error('a package role at organization scope asked project.grant');
    const project = readSettingTargetIn(
      tx,
      { level: 'project', id: target.chain.projectId },
      organizationId,
    );
    if (project === null)
      throw new Error('work package scope names absent project ' + target.chain.projectId);
    const atProject = await authorize(decisions, principal, project, 'project.grant');
    const atOrganization = await authorize(
      decisions,
      principal,
      organization,
      'organization.manage_access',
    );
    if (!atProject.ok && !atOrganization.ok) return forbidden(permission);
  }
  const held = readGrantComparisonAtIn(tx, principal, target);
  const missing = PERMISSIONS.find(({ id }) => role.permissions.has(id) && !held.has(id));
  // Proof: answering null here failed `no escalation: a holder of manage_access
  // alone grants no project-manager` and `no escalation for a credential subject
  // either` in `grant.controller.db.test.ts`; answering null for a
  // `machine_credential` subject alone failed the second; watched 2026-11-30.
  return missing === undefined ? null : forbidden(missing.id);
}

/** The scope as an access target, or null when it is absent or another organization's. */
function targetOf(tx: Drizzle, organizationId: string, scope: GrantScope): AccessTarget | null {
  switch (scope.kind) {
    case 'organization':
      return { kind: 'organization', organizationId };
    case 'project':
      return readSettingTargetIn(tx, { level: 'project', id: scope.projectId }, organizationId);
    case 'work_package':
      return readSettingTargetIn(
        tx,
        { level: 'work_package', id: scope.workPackageId },
        organizationId,
      );
  }
}

/** Whether `userId` is a current member of `organizationId`, read in the act's transaction. */
function isMemberIn(tx: Drizzle, organizationId: string, userId: string): boolean {
  return (
    tx
      .select({ userId: organizationMembership.userId })
      .from(organizationMembership)
      .where(
        and(
          eq(organizationMembership.organizationId, organizationId),
          eq(organizationMembership.userId, userId),
        ),
      )
      .get() !== undefined
  );
}

/**
 * Every subject whose grants reach `principal` (`wbs-permissions` P17): a
 * machine principal's credential alone; otherwise the account, its access
 * groups in the organization and the organization-members subject.
 */
function reachingSubjectsIn(
  tx: Drizzle,
  organizationId: string,
  principal: SecurityPrincipal,
): GrantSubject[] {
  const subject = accessSubjectOf(principal);
  if (subject.kind === 'credential')
    return [{ kind: 'machine_credential', credentialId: subject.credentialId }];
  const groups = tx
    .select({ groupId: accessGroupMember.groupId })
    .from(accessGroupMember)
    .where(
      and(
        eq(accessGroupMember.organizationId, organizationId),
        eq(accessGroupMember.userId, subject.accountId),
      ),
    )
    .all();
  return [
    { kind: 'user', userId: subject.accountId },
    ...groups.map(({ groupId }) => ({ kind: 'group', groupId }) as const),
    { kind: 'organization_members' },
  ];
}

/**
 * A built-in role or a custom role of `organizationId` with its full set, or
 * null when no such role exists.
 *
 * @throws when a stored kind or permission row is corrupt, or the role holds
 * no permission: trusted catalogue state is never skipped (CP9).
 */
function readRoleIn(
  tx: Pick<Drizzle, 'all'>,
  organizationId: string,
  roleId: string,
): CatalogueRole | null {
  const rows = tx.all<{ object_kind: string; permission: string | null }>(
    sql`SELECT r.object_kind, p.permission FROM access_role r
      LEFT JOIN access_role_permission p ON p.role_id = r.id
      WHERE r.id = ${roleId} AND (r.organization_id IS NULL OR r.organization_id = ${organizationId})
      ORDER BY p.permission`,
  );
  const first = rows.at(0);
  if (first === undefined) return null;
  const objectKind = ACCESS_OBJECT_KINDS.find((kind) => kind === first.object_kind);
  if (objectKind === undefined)
    throw new Error('access role ' + roleId + ' has kind ' + first.object_kind);
  const permissions = new Set<Permission>();
  for (const { permission } of rows) {
    if (permission === null) throw new Error('access role ' + roleId + ' holds no permission');
    if (!isPermission(permission)) throw new UnknownPermissionRow(roleId, permission);
    if (!roleMayHold(objectKind, permission))
      throw new PermissionKindRow(roleId, objectKind, permission);
    permissions.add(permission);
  }
  return { objectKind, permissions };
}
