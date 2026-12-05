import { patchWorkPackageSettings, readWorkPackageSettings } from '@wbs/contracts';

import type { OrganizationAccess } from '../ports/organization-access';
import type { SettingWrite } from '../ports/setting-store';
import type { WorkPackageSettingsPurpose } from '../service/work-package-settings';
import { checkMarkerEdit, markerBodyRefusal } from './calendar-marker.routes';
import { bind, type HttpReply } from './endpoint';
import { organizationRefusal } from './organization-refusal';
import {
  classifySettingsRequest,
  replySettingsRead,
  replySettingsWrite,
  resolveSettingsCaller,
} from './scoped-settings';

/** Resolves visible settings and admits package-owned changes on the same live writer. */
export function workPackageSettingsRoutes(
  settings: WorkPackageSettingsPurpose,
  organizations: OrganizationAccess,
) {
  return [
    bind(readWorkPackageSettings, async ({ params, principal }) => {
      const caller = await resolveSettingsCaller(organizations, principal);
      if (!caller.ok) return organizationRefusal(caller);
      return replySettingsRead(await settings.apply(caller.caller, params.id));
    }),
    bind(
      patchWorkPackageSettings,
      async ({ params, principal, body }): Promise<HttpReply<typeof patchWorkPackageSettings>> => {
        const caller = await resolveSettingsCaller(organizations, principal);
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
        return replySettingsWrite(edited);
      },
      { classifyRequestFailure: classifySettingsRequest },
    ),
  ];
}
