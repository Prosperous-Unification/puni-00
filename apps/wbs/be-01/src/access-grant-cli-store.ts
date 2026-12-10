import type { AccessAct } from '@wbs/core';
import {
  AccessGrantRepository,
  directSuperAdminCount,
  operatorSubjectRefusal,
} from '@wbs/store-sqlite/access-grant';
import { openExistingConnection } from '@wbs/store-sqlite/db';
import { OPEN } from '@wbs/store-sqlite/gate';

/** The built-in role this CLI grants and revokes, and the only one. */
const SUPER_ADMIN_ROLE = 'org-super-admin';

export type StoreRefusal =
  | { readonly refusal: 'unknown_organization'; readonly organizationId: string }
  | {
      readonly refusal:
        | 'machine_credential'
        | 'not_a_member'
        | 'already_granted'
        | 'not_granted'
        | 'last_super_admin';
      readonly organizationId: string;
      readonly userId: string;
    };

/** The command a well-formed invocation names. */
export interface Command {
  readonly kind: 'grant-super-admin' | 'revoke-super-admin';
  readonly organizationId: string;
  readonly userId: string;
}

/** Writes the grant, or names why not. The organization and subject were read already. */
async function grantSuperAdmin(
  grants: AccessGrantRepository,
  command: Command,
  act: AccessAct,
): Promise<{ readonly grantId: string } | StoreRefusal> {
  const { organizationId, userId } = command;
  // The grant repository appends operator audit evidence in its existing owner.
  const outcome = await grants.grant(
    organizationId,
    {
      id: crypto.randomUUID(),
      scope: { kind: 'organization' },
      subject: { kind: 'user', userId },
      roleId: SUPER_ADMIN_ROLE,
      origin: 'operator',
    },
    act,
  );
  if (typeof outcome !== 'string') return { grantId: outcome.grant.id };
  switch (outcome) {
    // Proof: 2026-11-08, the store's membership check (`subjectRefusalOf`,
    // `access-grant.ts`) made to answer null failed `refuses a user who is
    // not a current member, writing nothing` (the outsider was granted), and
    // its duplicate read answering null failed `refuses a user who holds the
    // role directly already` (UNIQUE constraint thrown), both in
    // `access-grant-cli.db.test.ts`.
    case 'not_a_member':
    case 'already_granted':
      return { refusal: outcome, organizationId, userId };
    // An organization scope is `not_found` only when the organization is absent.
    case 'not_found':
      return { refusal: 'unknown_organization', organizationId };
    case 'unknown_role':
    case 'role_scope_mismatch':
    case 'unknown_group':
    case 'unknown_credential':
      throw new Error(
        `the store refused a built-in super-admin grant to a user as ${outcome}, which it cannot earn`,
      );
  }
}

/**
 * Deletes the user's direct organization-scope super-admin grant, or names
 * why not. CP14's count is the store's, inside the delete's transaction.
 */
async function revokeSuperAdmin(
  grants: AccessGrantRepository,
  command: Command,
  act: AccessAct,
): Promise<{ readonly grantId: string } | StoreRefusal> {
  const { organizationId, userId } = command;
  const held = await grants.list(organizationId, {
    scope: { kind: 'organization' },
    subject: { kind: 'user', userId },
  });
  // Proof: 2026-11-08 (#893 review F1), this filter replaced by `held[0]`
  // failed `refuses a user who holds no direct grant` (revoked ada's
  // `org-viewer` grant instead of refusing) and `revokes only the super-admin
  // grant of a user who also holds another organization role` (11 pass, 2
  // fail) in `access-grant-cli.db.test.ts`.
  const grant = held.find((candidate) => candidate.roleId === SUPER_ADMIN_ROLE);
  if (grant === undefined) return { refusal: 'not_granted', organizationId, userId };
  // The revoke repository appends operator audit evidence in this same write.
  const outcome = await grants.revoke(organizationId, grant.id, act);
  if (typeof outcome !== 'string') return { grantId: outcome.grant.id };
  // Proof: 2026-11-08, the store's CP14 count (`revoke`, `access-grant.ts`)
  // made `false &&` failed `refuses revoking the last direct human
  // super-admin, writing nothing` in `access-grant-cli.db.test.ts` (revoked,
  // none left).
  if (outcome === 'last_super_admin') return { refusal: outcome, organizationId, userId };
  // A concurrent revoke deleted the grant between the read and the delete.
  return { refusal: 'not_granted', organizationId, userId };
}

/** Applies the operator command and prints its receipt or reports a modeled refusal. */
export async function runCommand(
  command: Command,
  dbPath: string,
  login: string,
  refuse: (refusal: StoreRefusal) => void,
): Promise<void> {
  const connection = openExistingConnection(dbPath);
  try {
    const refusal = operatorSubjectRefusal(connection.db, command.organizationId, command.userId);
    // Proof: an injected close error lost the modeled refusal when output waited until after close.
    if (refusal === 'unknown_organization') {
      refuse({ refusal, organizationId: command.organizationId });
      return;
    }
    if (refusal !== null) {
      refuse({ refusal, organizationId: command.organizationId, userId: command.userId });
      return;
    }
    // `OPEN`: this process is the only writer it coordinates, and each
    // write takes SQLite's own write lock (`BEGIN IMMEDIATE`).
    const grants = new AccessGrantRepository(connection.db, OPEN);
    const act: AccessAct = {
      actor: { kind: 'operator', login },
      at: Date.now(),
      // Proof: operator-required-event: removing this boundary failed `grants a current member with origin operator and no creator, and prints the count`;
      // restored GREEN with the named diagnostic (task-4.1 guard-faults receipt, 2026-11-10).
      auditId: crypto.randomUUID(),
    };
    const outcome =
      command.kind === 'grant-super-admin'
        ? await grantSuperAdmin(grants, command, act)
        : await revokeSuperAdmin(grants, command, act);
    if ('refusal' in outcome) {
      refuse(outcome);
      return;
    }
    process.stdout.write(
      `${JSON.stringify({
        command: command.kind,
        organizationId: command.organizationId,
        userId: command.userId,
        grantId: outcome.grantId,
        roleId: SUPER_ADMIN_ROLE,
        origin: 'operator',
        actor: `operator:${login}`,
        audit: 'recorded',
        superAdminCount: directSuperAdminCount(connection.db, command.organizationId, {
          besides: null,
        }),
      })}\n`,
    );
  } finally {
    connection.close();
  }
}
