import { type } from 'arktype';

import { defineEndpointShape } from './endpoint-shape';
import { forbiddenRefusal } from './forbidden-refusal';
import { organizationContextRefusal, organizationRefusal } from './organization-refusal';
import { requestSchema, responseSchema } from './schema-shape';

const scopeKind = "'organization' | 'project' | 'work_package'";
const subjectKind = "'user' | 'group' | 'organization_members' | 'machine_credential'";

/**
 * One access grant as the wire carries it (`wbs-permissions` "Tables"). An
 * organization scope's `scopeId`, and the organization-members subject's
 * `subjectId`, is the organization's own id. `createdBy` is null for
 * backfilled and operator-written grants.
 */
export const accessGrantSummary = type({
  id: 'string',
  scopeKind,
  scopeId: 'string',
  subjectKind,
  subjectId: 'string',
  roleId: 'string',
  origin: "'backfill' | 'route' | 'invitation' | 'creation' | 'operator'",
  createdAt: 'number',
  createdBy: 'string | null',
});

const readPolicy = [{ kind: 'identity', require: 'signed-in' }] as const;
const writePolicy = [
  { kind: 'origin', when: 'always-unsafe-with-session-cookie' },
  { kind: 'identity', require: 'write-scope' },
] as const;
const common = [
  {
    status: 400,
    schema: responseSchema(
      type({ error: "'invalid_json' | 'invalid_body' | 'invalid_params' | 'invalid_query'" }),
    ),
  },
  { status: 401, schema: responseSchema(type({ error: "'unauthenticated'" })) },
  organizationRefusal,
  organizationContextRefusal,
  // A delegation, an MCP session or a machine credential never administers grants.
  {
    status: 403,
    schema: responseSchema(type({ error: "'invalid_origin' | 'insufficient_scope'" })),
  },
  forbiddenRefusal,
] as const;
/** The scope or the grant is absent, another organization's or unreadable to the caller (P10). */
const notFound = { status: 404, schema: responseSchema(type({ error: "'not_found'" })) } as const;

/**
 * Lists the active organization's grants under `organization.read`, oldest
 * first. `scope` narrows to `organization`, `project:<id>` or
 * `work_package:<id>`; `subject` to `user:<id>`, `group:<id>`,
 * `organization_members` or `machine_credential:<id>`. `subject=me` lists the
 * grants that reach the caller (their account's, their access groups' and the
 * organization members subject's) and needs membership only. Grants on a
 * project or work package the caller cannot read are absent (P10).
 */
export const listGrants = defineEndpointShape({
  method: 'GET',
  path: '/api/organization/grants',
  operationId: 'getApiOrganizationGrants',
  policies: [...readPolicy, { kind: 'organization-resource', operation: 'read' }],
  query: requestSchema(
    type({
      'scope?': /^(organization|(project|work_package):.+)$/,
      'subject?': /^(me|organization_members|(user|group|machine_credential):.+)$/,
    }),
  ),
  responses: [
    {
      kind: 'json',
      status: 200,
      schema: responseSchema(type({ grants: accessGrantSummary.array() })),
    },
  ],
  refusals: common,
  document: { summary: 'List the access grants of the active organization.' },
});

/**
 * Grants `roleId` at a scope of the active organization to a member, an access
 * group, every member or a machine credential (`wbs-permissions` P11, P17).
 * An organization role, or any grant to `organization_members`, needs
 * `organization.manage_organization_roles`; a project role, or a package role
 * at organization scope, `organization.manage_access`; a package role at a
 * project or work package, `project.grant` at its project or
 * `organization.manage_access`. A credential subject takes the same permission
 * as a person. The role's permissions must all be in the granter's own grants
 * at that scope and its ancestors (no escalation), or the first missing one is
 * named. Written with one `access_granted` audit row in the same transaction.
 */
export const grantRole = defineEndpointShape({
  method: 'POST',
  path: '/api/organization/grants',
  operationId: 'postApiOrganizationGrants',
  policies: [...writePolicy, { kind: 'organization-resource', operation: 'mutation' }],
  body: requestSchema(
    type({
      scopeKind,
      scopeId: 'string > 0',
      subjectKind,
      subjectId: 'string > 0',
      roleId: 'string > 0',
    }),
  ),
  responses: [
    { kind: 'json', status: 201, schema: responseSchema(type({ grant: accessGrantSummary })) },
  ],
  refusals: [
    ...common,
    notFound,
    // `unknown_role`: no built-in or organization role has the id; `unknown_group`
    // and `unknown_credential`: no such group, or no unrevoked credential, here.
    {
      status: 404,
      schema: responseSchema(
        type({ error: "'unknown_role' | 'unknown_group' | 'unknown_credential'" }),
      ),
    },
    // `role_scope_mismatch`: the role's kind is above the scope's, as `org-admin` at a project.
    {
      status: 409,
      schema: responseSchema(
        type({ error: "'role_scope_mismatch' | 'not_a_member' | 'already_granted'" }),
      ),
    },
  ],
  document: { summary: 'Grant an access role in the active organization.' },
});

/**
 * Revokes one grant of the active organization under the permission granting
 * it needs, its role's permissions within the caller's own (as
 * {@link grantRole}). `last_super_admin` when no current member would keep a
 * direct `org-super-admin` grant. Writes one `access_revoked` audit row.
 */
export const revokeRole = defineEndpointShape({
  method: 'DELETE',
  path: '/api/organization/grants/:id',
  operationId: 'deleteApiOrganizationGrantsById',
  policies: [...writePolicy, { kind: 'organization-resource', operation: 'mutation' }],
  params: requestSchema(type({ id: 'string' })),
  responses: [{ kind: 'empty', status: 204 }],
  refusals: [
    ...common,
    notFound,
    { status: 409, schema: responseSchema(type({ error: "'last_super_admin'" })) },
  ],
  document: { summary: 'Revoke an access grant in the active organization.' },
});
