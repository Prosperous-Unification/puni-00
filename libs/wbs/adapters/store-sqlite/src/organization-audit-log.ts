import {
  isSecretShaped,
  ORGANIZATION_AUDIT_ACTIONS,
  ORGANIZATION_AUDIT_SUBJECT_KINDS,
  type OrganizationAuditAction,
  type OrganizationAuditDetail,
  type OrganizationAuditEntry,
  type OrganizationAuditLog,
  type OrganizationAuditSubjectKind,
} from '@wbs/core';
import { asc, eq, sql } from 'drizzle-orm';
import type { SQLiteBunDatabase } from 'drizzle-orm/bun-sqlite';

import type { Drizzle } from './db';
import { organizationAuditEntries } from './schema';

/**
 * Appends one row to `tx`, so it commits or rolls back with the act it
 * records. The unified view dispatches by immutable vocabulary, retaining current acts in
 * the legacy table and refusing unregistered extensions. Both stores are append-only.
 * {@link OrganizationAuditLog} reads both; rollout sequencing is recorded in ADR 0088.
 *
 * Proof: skipping the secret check made `refuses a detail carrying a token,
 * digest or full subject` in `enterprise-sso-stores.db.test.ts` store the row;
 * watched 2026-10-12.
 *
 * @throws when the detail carries a token, a digest or a full subject; that
 * is a programming fault, and the act rolls back with it.
 */
export function appendOrganizationAudit(
  tx: Pick<Drizzle, 'run'>,
  row: {
    readonly id: string;
    readonly organizationId: string;
    readonly actorId: string;
    readonly action: OrganizationAuditAction;
    readonly subjectKind: OrganizationAuditSubjectKind;
    readonly subjectId: string;
    readonly detail: OrganizationAuditDetail;
    readonly at: number;
  },
): void {
  assertAuditDetailHoldsNoSecret(row.action, row.detail);
  tx.run(sql`INSERT INTO organization_audit_entries
    (id,organization_id,actor_id,action,subject_kind,subject_id,detail,created_at)
    VALUES (${row.id},${row.organizationId},${row.actorId},${row.action},${row.subjectKind},${row.subjectId},${JSON.stringify(row.detail)},${row.at})`);
}

/**
 * Refuses an audit detail any of whose values looks like a token, a digest or
 * a full subject ({@link isSecretShaped}).
 *
 * @throws naming the action: a programming fault, and the act rolls back.
 */
export function assertAuditDetailHoldsNoSecret(
  action: OrganizationAuditAction,
  detail: OrganizationAuditDetail,
): void {
  for (const value of Object.values(detail)) {
    const strings = typeof value === 'string' ? [value] : Array.isArray(value) ? value : [];
    if (strings.some((text: string) => isSecretShaped(text)))
      throw new Error(`audit detail for ${action} would carry a secret or a full subject`);
  }
}

/** {@link OrganizationAuditLog} over the shared database. */
export class SqliteOrganizationAuditLog implements OrganizationAuditLog {
  constructor(private readonly db: SQLiteBunDatabase) {}

  /**
   * Unknown vocabulary is opaque evidence, not corrupt evidence. Malformed JSON or a
   * malformed common detail envelope still throws; neither variant is silently omitted.
   */
  async list(organizationId: string): Promise<readonly OrganizationAuditEntry[]> {
    await Promise.resolve();
    const rows = this.db
      .select()
      .from(organizationAuditEntries)
      // Proof: scope and order omissions each failed keeps-both-known-and-opaque (2026-12-06).
      .where(eq(organizationAuditEntries.organizationId, organizationId))
      .orderBy(asc(organizationAuditEntries.createdAt), asc(organizationAuditEntries.id))
      .all();
    return rows.map((row) => {
      // Proof: omitting this check failed refuses-malformed-common-identity (2026-12-06).
      if (!hasAuditEnvelope(row))
        throw new Error(`organization audit row ${row.id} has a malformed envelope`);
      // Proof: bypassing JSON parsing failed refuses-malformed; bypassing the object check failed future-created malformed-detail cases (2026-12-06).
      const detail: unknown = JSON.parse(row.detail);
      if (typeof detail !== 'object' || detail === null || Array.isArray(detail))
        throw new Error(`organization audit row ${row.id} has a malformed detail`);
      const { detail: _detail, ...identity } = row;
      const actions: readonly string[] = ORGANIZATION_AUDIT_ACTIONS;
      const kinds: readonly string[] = ORGANIZATION_AUDIT_SUBJECT_KINDS;
      // Proof: exposing opaque detail failed as-opaque-without-exposing; omitting known flat validation failed refuses-a-known-record-with-non-flat (2026-12-06).
      if (!actions.includes(row.action) || !kinds.includes(row.subjectKind))
        return { kind: 'opaque', record: identity };
      if (!isAuditDetail(detail))
        throw new Error(`organization audit row ${row.id} has a malformed detail`);
      return {
        kind: 'known',
        record: {
          ...identity,
          // The vocabulary checks above narrow both values at the storage boundary.
          action: row.action as OrganizationAuditAction,
          subjectKind: row.subjectKind as OrganizationAuditSubjectKind,
          detail,
        },
      };
    });
  }
}

function isAuditDetail(detail: object): detail is OrganizationAuditDetail {
  return Object.values(detail).every(
    (value: unknown) =>
      value === null ||
      typeof value === 'string' ||
      typeof value === 'boolean' ||
      (typeof value === 'number' && Number.isFinite(value)) ||
      (Array.isArray(value) && value.every((entry: unknown) => typeof entry === 'string')),
  );
}

function hasAuditEnvelope(row: Readonly<Record<string, unknown>>): boolean {
  return (
    ['id', 'organizationId', 'actorId', 'action', 'subjectKind', 'subjectId'].every(
      (key) => typeof row[key] === 'string' && row[key].length > 0,
    ) &&
    typeof row['detail'] === 'string' &&
    Number.isSafeInteger(row['createdAt'])
  );
}
