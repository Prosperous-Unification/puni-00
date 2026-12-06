import { type } from 'arktype';

import { defineEndpointShape } from './endpoint-shape';
import { responseSchema } from './schema-shape';
import {
  ancestorSettingKey,
  ancestorSettingsEdit,
  readScopedSettingsRefusals,
  settingsReply,
  writeAncestorSettingsRefusals,
} from './settings-shapes';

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
  refusals: readScopedSettingsRefusals,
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
  body: ancestorSettingsEdit,
  bodyMedia: ['application/json', 'application/x-www-form-urlencoded', 'multipart/form-data'],
  responses: [{ kind: 'json', status: 200, schema: settingsReply }],
  refusals: [
    ...writeAncestorSettingsRefusals,
    {
      status: 409,
      schema: responseSchema(
        type({ error: "'not_overridable_here'", key: ancestorSettingKey, level: "'organization'" }),
      ),
    },
  ],
  document: {
    summary: 'Edit the active organization’s timezone and locally owned calendar markers.',
  },
});
