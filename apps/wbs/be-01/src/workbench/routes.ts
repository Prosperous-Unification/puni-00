import {
  type AuthenticatedUser,
  defineEndpointShape,
  organizationAccessRefusal,
  organizationContextRefusal,
  requestSchema,
  responseSchema,
} from '@wbs/contracts';
import { organizationRefusal } from '@wbs/core/http/organization-refusal';
import type { OrganizationAccess } from '@wbs/core/ports/organization-access';
import { canWriteInOrganization } from '@wbs/domain';
import { type } from 'arktype';

import { bind, type HttpReply } from '../http/endpoint';
import type { GitWorkbenchRecords } from './git-records';
import { answerInput, artifact, decision, identifier, objectId } from './records';

const decisionsPath = '/api/workbench/decisions';
const decisionPath = `${decisionsPath}/:id` as const;
const decisionParams = requestSchema(type({ id: identifier }));
const privateHeaders = [['Cache-Control', 'private, no-store']] as const;
const readPolicies = [
  { kind: 'identity', require: 'read-scope' },
  { kind: 'organization-resource', operation: 'read' },
] as const;
const forbidden = { status: 403, schema: responseSchema(type({ error: "'forbidden'" })) } as const;
const missing = { status: 404, schema: responseSchema(type({ error: "'not_found'" })) } as const;
const conflict = { status: 409, schema: responseSchema(type({ error: "'conflict'" })) } as const;
const invalid = { status: 400, schema: responseSchema(type({ error: "'invalid_body'" })) } as const;
const accessRefusals = [
  { status: 401, schema: responseSchema(type({ error: "'unauthenticated'" })) },
  { status: 403, schema: responseSchema(type({ error: "'insufficient_scope'" })) },
  { status: 400, schema: responseSchema(type({ error: "'invalid_params' | 'invalid_query'" })) },
  organizationAccessRefusal,
  organizationContextRefusal,
  forbidden,
] as const;

const listDecisions = defineEndpointShape({
  method: 'GET',
  path: decisionsPath,
  operationId: 'listWorkbenchDecisions',
  defaultResponseHeaders: privateHeaders,
  policies: readPolicies,
  responses: [
    { kind: 'json', status: 200, schema: responseSchema(type({ decisions: decision.array() })) },
  ],
  refusals: accessRefusals,
  document: { summary: 'List pending decisions assigned to the signed-in person.' },
});

const readDecision = defineEndpointShape({
  method: 'GET',
  path: decisionPath,
  operationId: 'readWorkbenchDecision',
  defaultResponseHeaders: privateHeaders,
  policies: readPolicies,
  params: decisionParams,
  responses: [{ kind: 'json', status: 200, schema: responseSchema(decision) }],
  refusals: [...accessRefusals, missing],
  document: { summary: 'Read an assigned decision and its pinned artifact references.' },
});

const readArtifact = defineEndpointShape({
  method: 'GET',
  path: `${decisionPath}/:requestVersion/artifacts/:artifactId`,
  operationId: 'readWorkbenchDecisionArtifact',
  defaultResponseHeaders: privateHeaders,
  policies: readPolicies,
  params: requestSchema(type({ id: identifier, requestVersion: objectId, artifactId: identifier })),
  responses: [
    {
      kind: 'json',
      status: 200,
      schema: responseSchema(artifact.pick('id', 'title', 'format').merge({ content: 'string' })),
    },
  ],
  refusals: [...accessRefusals, missing, conflict],
  document: { summary: 'Read the text of a pinned artifact from an assigned decision.' },
});

const answerDecision = defineEndpointShape({
  method: 'POST',
  path: `${decisionPath}/answer`,
  operationId: 'answerWorkbenchDecision',
  defaultResponseHeaders: privateHeaders,
  policies: [
    { kind: 'identity', require: 'write-scope' },
    { kind: 'organization-resource', operation: 'mutation' },
    { kind: 'origin', when: 'always-unsafe-with-session-cookie' },
  ],
  params: decisionParams,
  body: requestSchema(answerInput),
  responses: [{ kind: 'json', status: 200, schema: responseSchema(decision) }],
  refusals: [
    ...accessRefusals,
    { status: 400, schema: responseSchema(type({ error: "'invalid_json'" })) },
    { status: 403, schema: responseSchema(type({ error: "'invalid_origin'" })) },
    missing,
    conflict,
    invalid,
  ],
  document: { summary: 'Commit an answer for the exact decision version reviewed.' },
});

export function workbenchRoutes(records: GitWorkbenchRecords, organizations: OrganizationAccess) {
  async function actorOf(principal: AuthenticatedUser) {
    const resolved = await organizations.resolve(principal);
    if (!resolved.ok) return organizationRefusal(resolved);
    if (
      resolved.access.kind !== 'scoped' ||
      resolved.access.scope.delegated ||
      principal.delegation !== undefined ||
      principal.authentication?.kind === 'machine' ||
      principal.authentication?.kind === 'consent'
    ) {
      return { ok: false, status: 403, body: { error: 'forbidden' } } as const;
    }
    return {
      ok: true,
      actor: { accountId: principal.id, organizationId: resolved.access.scope.organizationId },
      role: resolved.access.scope.role,
    } as const;
  }

  const notFound = { ok: false, status: 404, body: { error: 'not_found' } } as const;
  const conflicted = { ok: false, status: 409, body: { error: 'conflict' } } as const;
  return [
    bind(listDecisions, async ({ principal }): Promise<HttpReply<typeof listDecisions>> => {
      const access = await actorOf(principal);
      if (!access.ok) return access;
      return { ok: true, status: 200, body: { decisions: await records.list(access.actor) } };
    }),
    bind(readDecision, async ({ principal, params }): Promise<HttpReply<typeof readDecision>> => {
      const access = await actorOf(principal);
      if (!access.ok) return access;
      const result = await records.read(access.actor, params.id);
      return result === null ? notFound : { ok: true, status: 200, body: result };
    }),
    bind(readArtifact, async ({ principal, params }): Promise<HttpReply<typeof readArtifact>> => {
      const access = await actorOf(principal);
      if (!access.ok) return access;
      const result = await records.readArtifact(
        access.actor,
        params.id,
        params.requestVersion,
        params.artifactId,
      );
      if (result === 'conflict') return conflicted;
      return result === null ? notFound : { ok: true, status: 200, body: result };
    }),
    bind(
      answerDecision,
      async ({ principal, params, body }): Promise<HttpReply<typeof answerDecision>> => {
        const access = await actorOf(principal);
        if (!access.ok) return access;
        if (!canWriteInOrganization(access.role))
          return { ok: false, status: 403, body: { error: 'forbidden' } };
        const result = await records.answer(access.actor, params.id, body);
        switch (result.kind) {
          case 'accepted':
            return { ok: true, status: 200, body: result.decision };
          case 'not_found':
            return notFound;
          case 'conflict':
            return conflicted;
          case 'invalid_body':
            return { ok: false, status: 400, body: { error: 'invalid_body' } };
        }
      },
    ),
  ];
}
