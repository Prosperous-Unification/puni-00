import {
  type AuthenticatedUser,
  patchWorkPackageSettings,
  readWorkPackageSettings,
} from '@wbs/contracts';

import type { OrganizationAccess } from '../ports/organization-access';
import type { SettingWrite } from '../ports/setting-store';
import type {
  WorkPackageSettingsPurpose,
  WorkPackageSettingsReadOutcome,
} from '../service/work-package-settings';
import { checkMarkerEdit, markerBodyRefusal } from './calendar-marker.routes';
import { bind, type HttpReply } from './endpoint';
import { organizationRefusal } from './organization-refusal';

/** Resolves visible settings and admits package-owned changes on the same live writer. */
export function workPackageSettingsRoutes(
  settings: WorkPackageSettingsPurpose,
  organizations: OrganizationAccess,
) {
  async function callerOf(principal: AuthenticatedUser) {
    principal = structuredClone(principal);
    const resolved = await organizations.resolve(principal);
    if (!resolved.ok) return resolved;
    return {
      ok: true,
      caller: { kind: 'human', principal, expectedAccess: resolved.access },
    } as const;
  }

  function reply(observed: WorkPackageSettingsReadOutcome) {
    if (observed.ok) {
      const { calendarMarkers, ...nearest } = observed.settings;
      const settings = { ...nearest, calendarMarkers: [...calendarMarkers] };
      return { ok: true, status: 200, body: { settings } } as const;
    }
    if ('refusal' in observed) return organizationRefusal(observed);
    return observed.reason === 'not_found'
      ? ({ ok: false, status: 404, body: { error: 'not_found' } } as const)
      : ({
          ok: false,
          status: 403,
          body: { error: 'forbidden', permission: observed.permission },
        } as const);
  }

  return [
    bind(readWorkPackageSettings, async ({ params, principal }) => {
      const caller = await callerOf(principal);
      if (!caller.ok) return organizationRefusal(caller);
      return reply(await settings.apply(caller.caller, params.id));
    }),
    bind(
      patchWorkPackageSettings,
      async ({ params, principal, body }): Promise<HttpReply<typeof patchWorkPackageSettings>> => {
        const caller = await callerOf(principal);
        if (!caller.ok) return organizationRefusal(caller);
        const markers = checkMarkerEdit(body.calendarMarkers);
        if (markers != null && 'reason' in markers) return markerBodyRefusal(markers);
        const nearest: SettingWrite[] = [];
        if (body.timezone !== undefined) nearest.push({ key: 'timezone', value: body.timezone });
        if (body.pertWeights !== undefined)
          nearest.push({ key: 'pertWeights', value: body.pertWeights });
        if (body.allowedWorkItemTypes !== undefined)
          nearest.push({ key: 'allowedWorkItemTypes', value: body.allowedWorkItemTypes });
        if (body.budgetFactor !== undefined)
          nearest.push({ key: 'budgetFactor', value: body.budgetFactor });
        const edited = await settings.apply(caller.caller, params.id, {
          nearest,
          ...(markers === undefined ? {} : { calendarMarkers: markers }),
        });
        if (edited.ok || 'refusal' in edited) return reply(edited);
        switch (edited.reason) {
          case 'invalid_value':
            return { ok: false, status: 422, body: { error: edited.reason, key: edited.key } };
          case 'not_overridable_here':
            return {
              ok: false,
              status: 409,
              body: { error: edited.reason, key: edited.key, level: edited.level },
            };
          case 'insufficient_scope':
            return { ok: false, status: 403, body: { error: edited.reason } };
          case 'taken':
            return { ok: false, status: 409, body: { error: edited.reason } };
          default:
            return reply(edited);
        }
      },
      {
        classifyRequestFailure: ({ code }) => {
          switch (code) {
            case 'invalid_body':
              return { ok: false, status: 422, body: { error: code } };
            case 'invalid_json':
              return { ok: false, status: 400, body: { error: code } };
            default:
              return { ok: false, status: 400, body: { error: code } };
          }
        },
      },
    ),
  ];
}
