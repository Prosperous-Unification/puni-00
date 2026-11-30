import { PERMISSIONS } from '@wbs/domain/access-role';
import { type } from 'arktype';

import { responseSchema } from './schema-shape';

/**
 * A visible object, or the organization itself, refused for want of one
 * permission (`wbs-permissions` P10): `{ error: 'forbidden', permission }`,
 * naming the first missing permission. `permission` is one enumeration of the
 * whole catalogue, compiled once for every shape that reuses this constant,
 * never a per-route literal subset: repeating the enumeration per declaration
 * is the load cost `contracts-boot-memory.test.ts` bounds (`wbs-measure-budgets`
 * D47). `forbidden-refusal.test.ts` holds every 403 declaration to it.
 */
export const forbiddenRefusal = {
  status: 403,
  schema: responseSchema(
    type({ error: "'forbidden'", permission: type.enumerated(...PERMISSIONS.map(({ id }) => id)) }),
  ),
} as const;
