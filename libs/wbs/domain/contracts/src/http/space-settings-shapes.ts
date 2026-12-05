import { type } from 'arktype';

import { defineEndpointShape } from './endpoint-shape';
import { requestSchema, responseSchema } from './schema-shape';
import {
  ancestorSettingKey,
  ancestorSettingsEdit,
  readScopedSettingsRefusals,
  settingsReply,
  writeAncestorSettingsRefusals,
} from './settings-shapes';

const params = requestSchema(type({ id: 'string > 0' }));

/** Reads settings on the admitted Space and its Organization ancestor. */
export const readSpaceSettings = defineEndpointShape({
  method: 'GET',
  path: '/api/spaces/:id/settings',
  operationId: 'getApiSpacesByIdSettings',
  policies: [
    { kind: 'identity', require: 'signed-in' },
    { kind: 'organization-resource', operation: 'read' },
  ],
  params,
  responses: [{ kind: 'json', status: 200, schema: settingsReply }],
  refusals: readScopedSettingsRefusals,
  document: { summary: 'Read resolved Space catalogue settings and their provenance.' },
});

/** Updates the addressed Space's timezone override or point markers. */
export const patchSpaceSettings = defineEndpointShape({
  method: 'PATCH',
  path: '/api/spaces/:id/settings',
  operationId: 'patchApiSpacesByIdSettings',
  policies: [
    { kind: 'origin', when: 'always-unsafe-with-session-cookie' },
    { kind: 'identity', require: 'write-scope' },
    { kind: 'organization-resource', operation: 'mutation' },
  ],
  params,
  body: ancestorSettingsEdit,
  bodyMedia: ['application/json', 'application/x-www-form-urlencoded', 'multipart/form-data'],
  responses: [{ kind: 'json', status: 200, schema: settingsReply }],
  refusals: [
    ...writeAncestorSettingsRefusals,
    {
      status: 409,
      schema: responseSchema(
        type({ error: "'not_overridable_here'", key: ancestorSettingKey, level: "'space'" }),
      ),
    },
  ],
  document: {
    summary: 'Edit the Space’s timezone and locally owned calendar markers.',
    description:
      'Re-read affected Projects and Work Packages for their resolved settings and calendar markers.',
  },
});
