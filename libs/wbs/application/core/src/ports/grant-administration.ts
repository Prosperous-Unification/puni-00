import type { Permission } from '@wbs/domain';

import type {
  AccessAct,
  AccessGrantRecord,
  GrantRefusal,
  GrantScope,
  GrantSubject,
} from './access-grants';
import type { SecurityPrincipal } from './security-principal';

/** A grant list's subject: one stored subject, or `me`, every subject that reaches the caller. */
export type GrantListSubject = GrantSubject | { readonly kind: 'me' };

/** Narrows {@link GrantAdministration.list} to one scope, one subject, or both. */
export interface GrantListFilter {
  readonly scope?: GrantScope;
  readonly subject?: GrantListSubject;
}

/** A grant a route asks for; its origin is `route` and its id the caller's. */
export type GrantRequest = Pick<AccessGrantRecord, 'id' | 'scope' | 'subject' | 'roleId'>;

/**
 * Why a grant administration act was refused, each decided in the act's own
 * transaction:
 * - `inactive`: the composition administers no grants.
 * - `caller_not_a_member`: the caller's membership ended before the act's turn.
 * - `forbidden`: the caller lacks `permission` (P11), holds a role without one
 *   of the granted role's permissions (escalation; the first missing one is
 *   named), is a delegation, or is a machine principal (P12).
 * - `not_found`: the scope or grant is absent, another organization's, or a
 *   project or work package the caller cannot read (P10).
 * - `last_super_admin`: the revoke would leave no direct `org-super-admin` (CP14).
 * - every {@link GrantRefusal} of the grant store.
 */
export type GrantAdministrationRefusal =
  | { readonly ok: false; readonly refusal: 'forbidden'; readonly permission: Permission }
  | {
      readonly ok: false;
      readonly refusal:
        'inactive' | 'caller_not_a_member' | 'not_found' | 'last_super_admin' | GrantRefusal;
    };

/**
 * Grant administration under P11's permissions and escalation rule
 * (`wbs-permissions` task 4.2). The caller's authority, the store's refusals,
 * the write and its audit row share one transaction, so a grant revoked or a
 * membership removed before the act's turn decides it.
 */
export interface GrantAdministration {
  /**
   * The organization's grants matching `filter`, oldest first, then by id,
   * under `organization.read`; `subject: { kind: 'me' }` needs membership only.
   * Grants on a project or work package the caller cannot read are omitted.
   */
  list(
    organizationId: string,
    principal: SecurityPrincipal,
    filter: GrantListFilter,
  ): Promise<
    | { readonly ok: true; readonly grants: readonly AccessGrantRecord[] }
    | GrantAdministrationRefusal
  >;
  /**
   * Writes `request` with origin `route` and one `access_granted` audit row.
   *
   * @throws when `act.actor` is not `principal`'s account.
   */
  grant(
    organizationId: string,
    principal: SecurityPrincipal,
    request: GrantRequest,
    act: AccessAct,
  ): Promise<{ readonly ok: true; readonly grant: AccessGrantRecord } | GrantAdministrationRefusal>;
  /**
   * Deletes grant `grantId` under the authority granting it needs, with one
   * `access_revoked` audit row.
   *
   * @throws when `act.actor` is not `principal`'s account.
   */
  revoke(
    organizationId: string,
    principal: SecurityPrincipal,
    grantId: string,
    act: AccessAct,
  ): Promise<{ readonly ok: true; readonly grant: AccessGrantRecord } | GrantAdministrationRefusal>;
}

/** The grant administration of a composition that wires none: every act answers `inactive`. */
export const INACTIVE_GRANT_ADMINISTRATION: GrantAdministration = {
  list: () => Promise.resolve({ ok: false, refusal: 'inactive' }),
  grant: () => Promise.resolve({ ok: false, refusal: 'inactive' }),
  revoke: () => Promise.resolve({ ok: false, refusal: 'inactive' }),
};
