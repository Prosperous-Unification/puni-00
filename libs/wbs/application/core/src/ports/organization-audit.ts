import type { WriteStamp } from './write-stamp';

/**
 * Acts this release can write and interpret. The store admits explicit action/kind pairs;
 * its frozen legacy CHECK and additive vocabulary route preserve outgoing writers.
 */
export const ORGANIZATION_AUDIT_ACTIONS = [
  'restricted_work_package_recovery',
  'project_created',
  'project_renamed',
  'project_deleted',
  'work_package_moved',
  'sso_connection_created',
  'sso_connection_updated',
  'sso_connection_deleted',
  'sso_connection_proven',
  'sso_enforcement_changed',
  'provisioning_token_issued',
  'provisioning_token_rotated',
  'provisioning_token_revoked',
  'scim_user_provisioned',
  'scim_user_updated',
  'scim_user_deprovisioned',
  'pending_membership_activated',
  'session_policy_changed',
  'machine_credential_created',
  'machine_credential_rotated',
  'machine_credential_revoked',
  'trusted_issuer_registered',
  'trusted_issuer_removed',
  'organization_limits_changed',
  'compute_provider_registered',
  'compute_provider_updated',
  'compute_provider_removed',
  'machine_token_issued',
  'machine_token_issued_overflow',
  'agent_pool_created',
  'agent_pool_revoked',
  'agent_pool_rekeyed',
  'directory_capacity_changed',
  'access_granted',
  'access_revoked',
  'access_group_created',
  'access_group_renamed',
  'access_group_deleted',
  'access_group_member_added',
  'access_group_member_removed',
  'organization_member_removed',
] as const;

export type OrganizationAuditAction = (typeof ORGANIZATION_AUDIT_ACTIONS)[number];

/** Subject kinds this release can write and interpret; future reads remain explicitly opaque. */
export const ORGANIZATION_AUDIT_SUBJECT_KINDS = [
  'work_package',
  'project',
  'sso_connection',
  'provisioning_token',
  'scim_user',
  'session_policy',
  'machine_credential',
  'trusted_issuer',
  'organization_limits',
  'compute_provider',
  'agent_pool',
  'resource',
  'access_grant',
  'access_group',
  'organization_member',
] as const;

export type OrganizationAuditSubjectKind = (typeof ORGANIZATION_AUDIT_SUBJECT_KINDS)[number];

/**
 * The detail one audit row keeps: flat values only, so it is reviewable at a
 * glance. It never holds a token, a token digest or a full upstream subject;
 * the store refuses a detail that looks like one.
 */
export type OrganizationAuditDetail = Readonly<
  Record<string, string | number | boolean | null | readonly string[]>
>;

/**
 * One audited act's identity: when and by whom its rows are stamped, and the
 * id its single audit row takes. Built once per act by the caller, which holds
 * the injected clock (ADR 0012); stores have no clock.
 *
 * `actor` is what the audit row names: a super-admin's user id, the acting
 * user's id for an activation, or `scim:<token id>` for a SCIM act.
 */
export interface AuditedAct {
  readonly stamp: WriteStamp;
  readonly actor: string;
  readonly auditId: string;
}

/** Reads an organization's audit rows, newest last; for administration and tests. */
export interface OrganizationAuditLog {
  list(organizationId: string): Promise<readonly OrganizationAuditEntry[]>;
}

/**
 * Read evidence without pretending this release understands a future action or subject kind.
 * Opaque records retain identity and literal vocabulary, but do not expose uninterpreted detail.
 */
export type OrganizationAuditEntry =
  | { readonly kind: 'known'; readonly record: OrganizationAuditRecord }
  | {
      readonly kind: 'opaque';
      readonly record: Omit<OrganizationAuditRecord, 'action' | 'subjectKind' | 'detail'> & {
        readonly action: string;
        readonly subjectKind: string;
      };
    };

/** One known audit row; write vocabulary remains closed independently of forward-compatible reads. */
export interface OrganizationAuditRecord {
  readonly id: string;
  readonly organizationId: string;
  readonly actorId: string;
  readonly action: OrganizationAuditAction;
  readonly subjectKind: OrganizationAuditSubjectKind;
  readonly subjectId: string;
  readonly detail: OrganizationAuditDetail;
  readonly createdAt: number;
}

/**
 * A detail value that would leak what an audit row must never hold: a raw
 * provisioning token or API key, a 64-hex digest, or a full upstream subject
 * (two `|`).
 * A prefix such as `samlp|acme-saml|` is allowed; it is what the row names.
 * `appendOrganizationAudit` refuses such a detail as a programming fault, and
 * a route admitting free text that could reach a detail refuses it first.
 *
 * Proof: with the `wbs_mk_` prefix dropped, `refuses a detail carrying a
 * token, digest or full subject` stored an API-key-shaped detail; watched
 * 2026-10-22.
 */
export function isSecretShaped(value: string): boolean {
  return (
    value.startsWith('wbs_scim_') ||
    value.startsWith('wbs_mk_') ||
    /^[0-9a-f]{64}$/i.test(value) ||
    /^[^|]+\|[^|]+\|.+$/.test(value) ||
    /^[^|]+\|[^|]+$/.test(value)
  );
}
