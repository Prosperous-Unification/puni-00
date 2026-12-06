import { PERMISSIONS } from '@wbs/domain/access-role';
import { type } from 'arktype';

import { organizationContextRefusal, organizationRefusal } from './organization-refusal';
import { requestSchema, responseSchema } from './schema-shape';

const settingProvenance = type({
  level: "'organization' | 'space' | 'project' | 'work_package'",
  id: 'string > 0',
}).or({ level: "'default'" });
export const settingsReply = responseSchema(
  type({
    settings: {
      timezone: { value: 'string', provenance: settingProvenance },
      pertWeights: {
        value: { optimistic: 'number >= 0', realistic: 'number >= 0', pessimistic: 'number >= 0' },
        provenance: settingProvenance,
      },
      allowedWorkItemTypes: { value: type('string').array(), provenance: settingProvenance },
      budgetFactor: { value: 'number > 0', provenance: settingProvenance },
      calendarMarkers: type({
        marker: {
          id: 'string > 0',
          date: 'string',
          name: 'string',
          color: 'string | null',
          createdAt: 'number.integer',
        },
        provenance: settingProvenance,
      }).array(),
    },
  }),
);

export const markerEdit = type({
  '+': 'reject',
  'add?': type({
    '+': 'reject',
    'markerId?': 'string',
    date: 'string',
    name: 'string',
    'color?': 'string | null',
  }).array(),
  'remove?': type('string').array(),
}).or('null');

export const timezoneEdit = type('string | null');
export const weightsEdit = type({
  optimistic: 'number',
  realistic: 'number',
  pessimistic: 'number',
}).or('null');
export const factorEdit = type('number | null');

const scopedSettingsCommon = [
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

export const readScopedSettingsRefusals = [
  ...scopedSettingsCommon,
  { status: 400, schema: responseSchema(type({ error: "'invalid_body'" })) },
] as const;

export const ancestorSettingsEdit = requestSchema(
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
);

export const ancestorSettingKey = type(
  "'timezone' | 'pertWeights' | 'allowedWorkItemTypes' | 'budgetFactor'",
);

export const writeAncestorSettingsRefusals = [
  ...scopedSettingsCommon,
  { status: 400, schema: responseSchema(type({ error: "'invalid_json'" })) },
  {
    status: 403,
    schema: responseSchema(type({ error: "'invalid_origin' | 'insufficient_scope'" })),
  },
  { status: 409, schema: responseSchema(type({ error: "'taken'" })) },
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
] as const;
