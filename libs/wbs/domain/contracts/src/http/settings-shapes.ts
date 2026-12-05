import { type } from 'arktype';

import { responseSchema } from './schema-shape';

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
