import { grantRole, listGrants, revokeRole } from '@wbs/contracts';

import type { AccessGrantRecord, GrantScope, GrantSubject } from '../ports/access-grants';
import type { Clock } from '../ports/clock';
import type {
  GrantAdministration,
  GrantAdministrationRefusal,
  GrantListSubject,
} from '../ports/grant-administration';
import type { OrganizationAccess } from '../ports/organization-access';
import { retainSecurityPrincipal } from '../ports/security-principal';
import { bind, EMPTY, type HttpReply } from './endpoint';
import { sessionOrganizationOf } from './machine-credential.routes';
import { organizationRefusal } from './organization-refusal';

const notFound = { ok: false, status: 404, body: { error: 'not_found' } } as const;

/** A stored grant as the wire carries it: organization ids stand for the organization's scope and members. */
function grantSummaryOf(grant: AccessGrantRecord) {
  return {
    id: grant.id,
    scopeKind: grant.scope.kind,
    scopeId:
      grant.scope.kind === 'organization'
        ? grant.organizationId
        : grant.scope.kind === 'project'
          ? grant.scope.projectId
          : grant.scope.workPackageId,
    subjectKind: grant.subject.kind,
    subjectId:
      grant.subject.kind === 'user'
        ? grant.subject.userId
        : grant.subject.kind === 'group'
          ? grant.subject.groupId
          : grant.subject.kind === 'machine_credential'
            ? grant.subject.credentialId
            : grant.organizationId,
    roleId: grant.roleId,
    origin: grant.origin,
    createdAt: grant.createdAt,
    createdBy: grant.createdBy,
  };
}

/** The scope a request names, or null when an organization scope names another organization. */
function scopeOf(kind: GrantScope['kind'], id: string, organizationId: string): GrantScope | null {
  switch (kind) {
    case 'organization':
      return id === organizationId ? { kind } : null;
    case 'project':
      return { kind, projectId: id };
    case 'work_package':
      return { kind, workPackageId: id };
  }
}

/** The subject a request names, or null when the members subject names another organization. */
function subjectOf(
  kind: GrantSubject['kind'],
  id: string,
  organizationId: string,
): GrantSubject | null {
  switch (kind) {
    case 'user':
      return { kind, userId: id };
    case 'group':
      return { kind, groupId: id };
    case 'organization_members':
      return id === organizationId ? { kind } : null;
    case 'machine_credential':
      return { kind, credentialId: id };
  }
}

/** Splits a `kind:id` query value the shape admitted at its first colon. */
function kindAndId(value: string): readonly [string, string] {
  const colon = value.indexOf(':');
  return colon === -1 ? [value, ''] : [value.slice(0, colon), value.slice(colon + 1)];
}

/** A `scope` query value (`organization`, `project:<id>`, `work_package:<id>`) as a filter. */
function scopeFilterOf(value: string): GrantScope {
  const [kind, id] = kindAndId(value);
  if (kind === 'organization') return { kind };
  if (kind === 'project') return { kind, projectId: id };
  if (kind === 'work_package') return { kind, workPackageId: id };
  throw new Error('grant scope filter outside its declared shape: ' + kind);
}

/** A `subject` query value (`me`, `organization_members`, `<kind>:<id>`) as a filter. */
function subjectFilterOf(value: string): GrantListSubject {
  const [kind, id] = kindAndId(value);
  switch (kind) {
    case 'me':
    case 'organization_members':
      return { kind };
    case 'user':
      return { kind, userId: id };
    case 'group':
      return { kind, groupId: id };
    case 'machine_credential':
      return { kind, credentialId: id };
    default:
      throw new Error('grant subject filter outside its declared shape: ' + kind);
  }
}

/** The refusals every grant route answers alike, or null for one the act names itself. */
function sharedRefusal(outcome: GrantAdministrationRefusal) {
  switch (outcome.refusal) {
    case 'inactive':
      return organizationRefusal('no_active_organization');
    case 'caller_not_a_member':
      return organizationRefusal('not_a_member');
    case 'forbidden':
      return {
        ok: false,
        status: 403,
        body: { error: 'forbidden', permission: outcome.permission },
      } as const;
    default:
      return null;
  }
}

/** A refusal the store answered that the act cannot produce: a composition fault. */
function unexpectedRefusal(act: string, outcome: GrantAdministrationRefusal): never {
  throw new Error('grant ' + act + ' answered refusal ' + outcome.refusal);
}

/**
 * Grant administration in the caller's active organization (`wbs-permissions`
 * "Grant administration", P10, P11, P17). The organization comes only from the
 * resolved session; a delegation, an MCP session or a machine credential is
 * `insufficient_scope`, as on every administration route. The store decides
 * permission, escalation and its own refusals in the act's transaction, so the
 * route only names the organization, the scope and the subject.
 */
export function grantRoutes(
  organizations: OrganizationAccess,
  grants: GrantAdministration,
  clock: Pick<Clock, 'now'>,
) {
  const act = (actorId: string) => ({
    actor: { kind: 'user', userId: actorId } as const,
    at: clock.now(),
    auditId: crypto.randomUUID(),
  });
  return [
    bind(listGrants, async ({ principal, query }): Promise<HttpReply<typeof listGrants>> => {
      const actor = retainSecurityPrincipal(principal);
      const organizationId = await sessionOrganizationOf(organizations, principal);
      if (typeof organizationId !== 'string') return organizationId;
      const listed = await grants.list(organizationId, actor, {
        ...(query.scope === undefined ? {} : { scope: scopeFilterOf(query.scope) }),
        ...(query.subject === undefined ? {} : { subject: subjectFilterOf(query.subject) }),
      });
      if (!listed.ok) return sharedRefusal(listed) ?? unexpectedRefusal('list', listed);
      return { ok: true, status: 200, body: { grants: listed.grants.map(grantSummaryOf) } };
    }),
    bind(grantRole, async ({ principal, body }): Promise<HttpReply<typeof grantRole>> => {
      const actor = retainSecurityPrincipal(principal);
      const organizationId = await sessionOrganizationOf(organizations, principal);
      if (typeof organizationId !== 'string') return organizationId;
      const scope = scopeOf(body.scopeKind, body.scopeId, organizationId);
      const subject = subjectOf(body.subjectKind, body.subjectId, organizationId);
      // Proof: with this refusal removed, `answers not_found for another
      // organization’s scope or members subject` in `grant.controller.db.test.ts`
      // failed; watched 2026-11-30.
      if (scope === null || subject === null) return notFound;
      const outcome = await grants.grant(
        organizationId,
        actor,
        { id: crypto.randomUUID(), scope, subject, roleId: body.roleId },
        act(actor.id),
      );
      if (!outcome.ok) {
        switch (outcome.refusal) {
          case 'not_found':
            return notFound;
          case 'unknown_role':
          case 'unknown_group':
          case 'unknown_credential':
            return { ok: false, status: 404, body: { error: outcome.refusal } };
          case 'role_scope_mismatch':
          case 'not_a_member':
          case 'already_granted':
            return { ok: false, status: 409, body: { error: outcome.refusal } };
          case 'last_super_admin':
            return unexpectedRefusal('write', outcome);
          default:
            return sharedRefusal(outcome) ?? unexpectedRefusal('write', outcome);
        }
      }
      return { ok: true, status: 201, body: { grant: grantSummaryOf(outcome.grant) } };
    }),
    bind(revokeRole, async ({ principal, params }): Promise<HttpReply<typeof revokeRole>> => {
      const actor = retainSecurityPrincipal(principal);
      const organizationId = await sessionOrganizationOf(organizations, principal);
      if (typeof organizationId !== 'string') return organizationId;
      const outcome = await grants.revoke(organizationId, actor, params.id, act(actor.id));
      if (!outcome.ok) {
        switch (outcome.refusal) {
          case 'not_found':
            return notFound;
          case 'last_super_admin':
            return { ok: false, status: 409, body: { error: 'last_super_admin' } };
          default:
            return sharedRefusal(outcome) ?? unexpectedRefusal('revoke', outcome);
        }
      }
      return { ok: true, status: 204, body: EMPTY };
    }),
  ] as const;
}
