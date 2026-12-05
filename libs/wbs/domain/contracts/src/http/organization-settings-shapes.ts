import { PERMISSIONS } from '@wbs/domain/access-role';
import { type } from 'arktype';

import { defineEndpointShape } from './endpoint-shape';
import { organizationContextRefusal, organizationRefusal } from './organization-refusal';
import { requestSchema, responseSchema } from './schema-shape';
import {
  factorEdit,
  markerEdit,
  settingsReply,
  timezoneEdit,
  weightsEdit,
} from './settings-shapes';

const common = [
  { status: 400, schema: responseSchema(type({ error: "'invalid_params' | 'invalid_query'" })) },
  { status: 401, schema: responseSchema(type({ error: "'unauthenticated'" })) },
  organizationRefusal,
  organizationContextRefusal,
  {
    status: 403,
    schema: responseSchema(
      type({
        error: "'forbidden'",
        permission: type.enumerated(...PERMISSIONS.map(({ id }) => id)),
      }),
    ),
  },
  { status: 404, schema: responseSchema(type({ error: "'not_found'" })) },
] as const;

/** Resolves the active Organization catalogue, including when it has no Projects. */
export const readOrganizationSettings = defineEndpointShape({
  method: 'GET',
  path: '/api/organization/settings',
  operationId: 'getApiOrganizationSettings',
  policies: [
    { kind: 'identity', require: 'signed-in' },
    { kind: 'organization-resource', operation: 'read' },
  ],
  responses: [{ kind: 'json', status: 200, schema: settingsReply }],
  refusals: [...common, { status: 400, schema: responseSchema(type({ error: "'invalid_body'" })) }],
  document: {
    summary: 'Read the active organization’s resolved catalogue settings and provenance.',
  },
});

/** Edits the active Organization's timezone override and its own calendar markers. */
export const patchOrganizationSettings = defineEndpointShape({
  method: 'PATCH',
  path: '/api/organization/settings',
  operationId: 'patchApiOrganizationSettings',
  policies: [
    { kind: 'origin', when: 'always-unsafe-with-session-cookie' },
    { kind: 'identity', require: 'write-scope' },
    { kind: 'organization-resource', operation: 'mutation' },
  ],
  body: requestSchema(
    type.or(
      type({
        timezone: timezoneEdit,
        'calendarMarkers?': markerEdit,
        'budgetFactor?': factorEdit,
        'pertWeights?': weightsEdit,
      }),
      type({
        'timezone?': timezoneEdit,
        calendarMarkers: markerEdit,
        'budgetFactor?': factorEdit,
        'pertWeights?': weightsEdit,
      }),
      type({
        'timezone?': timezoneEdit,
        'calendarMarkers?': markerEdit,
        budgetFactor: factorEdit,
        'pertWeights?': weightsEdit,
      }),
      type({
        'timezone?': timezoneEdit,
        'calendarMarkers?': markerEdit,
        'budgetFactor?': factorEdit,
        pertWeights: weightsEdit,
      }),
    ),
  ),
  bodyMedia: ['application/json', 'application/x-www-form-urlencoded', 'multipart/form-data'],
  responses: [{ kind: 'json', status: 200, schema: settingsReply }],
  refusals: [
    ...common,
    { status: 400, schema: responseSchema(type({ error: "'invalid_json'" })) },
    {
      status: 403,
      schema: responseSchema(type({ error: "'invalid_origin' | 'insufficient_scope'" })),
    },
    { status: 409, schema: responseSchema(type({ error: "'taken'" })) },
    {
      status: 409,
      schema: responseSchema(
        type({
          error: "'not_overridable_here'",
          key: "'timezone' | 'pertWeights' | 'allowedWorkItemTypes' | 'budgetFactor'",
          level: "'organization'",
        }),
      ),
    },
    { status: 422, schema: responseSchema(type({ error: "'invalid_body'" })) },
    {
      status: 422,
      schema: responseSchema(
        type({
          error: "'invalid_value'",
          key: "'timezone' | 'pertWeights' | 'allowedWorkItemTypes' | 'budgetFactor'",
        }),
      ),
    },
    {
      status: 422,
      schema: responseSchema(
        type({ error: "'malformed'", field: "'body' | 'markerId' | 'date' | 'name' | 'color'" }),
      ),
    },
    { status: 422, schema: responseSchema(type({ error: "'contrast'", field: "'color'" })) },
  ],
  document: {
    summary: 'Edit the active organization’s timezone and locally owned calendar markers.',
  },
});
