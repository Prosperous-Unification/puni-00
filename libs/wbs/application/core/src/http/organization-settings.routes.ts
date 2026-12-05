import { patchOrganizationSettings, readOrganizationSettings } from '@wbs/contracts';

import type { OrganizationAccess } from '../ports/organization-access';
import type {
  OrganizationSettingsEdit,
  OrganizationSettingsPurpose,
} from '../service/organization-settings';
import { checkMarkerEdit, markerBodyRefusal } from './calendar-marker.routes';
import { bind, type HttpReply } from './endpoint';
import { organizationRefusal } from './organization-refusal';
import {
  classifySettingsRequest,
  replySettingsRead,
  replySettingsWrite,
  resolveSettingsCaller,
} from './scoped-settings';

/** Requests carry settings values and current organization evidence, without a body-supplied target. */
export function organizationSettingsRoutes(
  settings: OrganizationSettingsPurpose,
  organizations: OrganizationAccess,
) {
  return [
    bind(readOrganizationSettings, async ({ principal }) => {
      const caller = await resolveSettingsCaller(organizations, principal);
      if (!caller.ok) return organizationRefusal(caller);
      return replySettingsRead(await settings.apply(caller.caller));
    }),
    bind(
      patchOrganizationSettings,
      async ({ principal, body }): Promise<HttpReply<typeof patchOrganizationSettings>> => {
        const caller = await resolveSettingsCaller(organizations, principal);
        if (!caller.ok) return organizationRefusal(caller);
        const markers = checkMarkerEdit(body.calendarMarkers);
        if (markers != null && 'reason' in markers) return markerBodyRefusal(markers);
        const nearest: OrganizationSettingsEdit['nearest'][number][] = [];
        if (body.timezone !== undefined) nearest.push({ key: 'timezone', value: body.timezone });
        if (body.pertWeights !== undefined)
          nearest.push({ key: 'pertWeights', value: body.pertWeights });
        if (body.budgetFactor !== undefined)
          nearest.push({ key: 'budgetFactor', value: body.budgetFactor });
        const edited = await settings.apply(caller.caller, {
          nearest,
          ...(markers === undefined ? {} : { calendarMarkers: markers }),
        });
        return replySettingsWrite(edited);
      },
      { classifyRequestFailure: classifySettingsRequest },
    ),
  ];
}
